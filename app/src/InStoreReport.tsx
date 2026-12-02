import { useCallback, useEffect, useMemo, useState } from "react";
import {
    Boxes,
    Building2,
    ChevronRight,
    CircleDollarSign,
    Filter,
    MapPin,
    PackageSearch,
    RefreshCw,
    Search,
    SlidersHorizontal,
    Target,
    Truck,
} from "lucide-react";

import { getRayfinClient } from "./lib/rayfin-client";
import {
    asNumber,
    formatDateKey,
    requireSuccess,
    toRecords,
} from "./lib/semantic-model";

const REGIONS_QUERY = `
EVALUATE
SELECTCOLUMNS(
    'dim_region',
    "Region Key", 'dim_region'[region_key],
    "Region Name", 'dim_region'[region_name],
    "Market Type", 'dim_region'[market_type]
)
ORDER BY [Region Name] ASC
`;

const STORES_QUERY = `
EVALUATE
SELECTCOLUMNS(
    'dim_store',
    "Store Key", 'dim_store'[store_key],
    "Store ID", 'dim_store'[store_id],
    "Store Name", 'dim_store'[store_name],
    "Region Key", 'dim_store'[region_key],
    "City", 'dim_store'[city],
    "State", 'dim_store'[state],
    "Format", 'dim_store'[store_format]
)
ORDER BY [Store Name] ASC
`;

const PRODUCTS_QUERY = `
EVALUATE
SELECTCOLUMNS(
    'dim_product',
    "Product Key", 'dim_product'[product_key],
    "SKU", 'dim_product'[sku],
    "Product Name", 'dim_product'[product_name],
    "Category", 'dim_product'[category],
    "Brand", 'dim_product'[brand],
    "Vendor Key", 'dim_product'[vendor_key]
)
ORDER BY [Product Name] ASC
`;

const VENDORS_QUERY = `
EVALUATE
SELECTCOLUMNS(
    'dim_vendor',
    "Vendor Key", 'dim_vendor'[vendor_key],
    "Vendor Name", 'dim_vendor'[vendor_name],
    "Vendor Tier", 'dim_vendor'[vendor_tier]
)
ORDER BY [Vendor Name] ASC
`;

interface RegionOption {
    key: number;
    name: string;
    marketType: string;
}

interface StoreOption {
    key: number;
    id: string;
    name: string;
    regionKey: number;
    city: string;
    state: string;
    format: string;
}

interface ProductOption {
    key: number;
    sku: string;
    name: string;
    category: string;
    brand: string;
    vendorKey: number;
}

interface VendorOption {
    key: number;
    name: string;
    tier: string;
}

interface FilterState {
    regionKey: string;
    storeKey: string;
    vendorKey: string;
    category: string;
    productKey: string;
}

interface InventoryTrend {
    dateKey: number;
    baseInStock: number;
    onHandUnits: number;
    inventoryValue: number;
    daysOfSupply: number;
}

interface InventoryDetail {
    productKey: number;
    storeCount: number;
    onHandUnits: number;
    baseInStock: number;
    inventoryValue: number;
}

const EMPTY_FILTERS: FilterState = {
    regionKey: "",
    storeKey: "",
    vendorKey: "",
    category: "",
    productKey: "",
};

function readFiltersFromUrl(): FilterState {
    const query = window.location.hash.split("?")[1] ?? "";
    const params = new URLSearchParams(query);
    return {
        regionKey: params.get("region") ?? "",
        storeKey: params.get("store") ?? "",
        vendorKey: params.get("vendor") ?? "",
        category: params.get("category") ?? "",
        productKey: params.get("product") ?? "",
    };
}

function writeFiltersToUrl(filters: FilterState) {
    const params = new URLSearchParams();
    if (filters.regionKey) params.set("region", filters.regionKey);
    if (filters.storeKey) params.set("store", filters.storeKey);
    if (filters.vendorKey) params.set("vendor", filters.vendorKey);
    if (filters.category) params.set("category", filters.category);
    if (filters.productKey) params.set("product", filters.productKey);
    const query = params.toString();
    window.history.replaceState(null, "", `#/in-store${query ? `?${query}` : ""}`);
}

function daxText(value: string): string {
    return value.replaceAll('"', '""');
}

function buildFilterDefinitions(filters: FilterState): string {
    const productFilters: string[] = [];
    if (filters.vendorKey) {
        productFilters.push(`'dim_product'[vendor_key] = ${Number(filters.vendorKey)}`);
    }
    if (filters.category) {
        productFilters.push(`'dim_product'[category] = "${daxText(filters.category)}"`);
    }
    if (filters.productKey) {
        productFilters.push(`'dim_product'[product_key] = ${Number(filters.productKey)}`);
    }

    const storeFilters: string[] = [];
    if (filters.regionKey) {
        storeFilters.push(`'dim_store'[region_key] = ${Number(filters.regionKey)}`);
    }
    if (filters.storeKey) {
        storeFilters.push(`'dim_store'[store_key] = ${Number(filters.storeKey)}`);
    }

    return `
DEFINE
VAR __ProductKeys =
    CALCULATETABLE(
        VALUES('dim_product'[product_key])
        ${productFilters.map((filter) => `,\n        ${filter}`).join("")}
    )
VAR __StoreKeys =
    CALCULATETABLE(
        VALUES('dim_store'[store_key])
        ${storeFilters.map((filter) => `,\n        ${filter}`).join("")}
    )
`;
}

function buildTrendQuery(filters: FilterState): string {
    return `${buildFilterDefinitions(filters)}
EVALUATE
TOPN(
    13,
    SUMMARIZECOLUMNS(
        'fact_inventory_weekly'[snapshot_date_key],
        TREATAS(__ProductKeys, 'fact_inventory_weekly'[product_key]),
        TREATAS(__StoreKeys, 'fact_inventory_weekly'[store_key]),
        "Base In Stock", 1 - DIVIDE(
            CALCULATE(
                COUNTROWS('fact_inventory_weekly'),
                'fact_inventory_weekly'[out_of_stock_flag] = TRUE()
            ),
            CALCULATE(COUNTROWS('fact_inventory_weekly'))
        ),
        "On Hand Units", SUM('fact_inventory_weekly'[on_hand_units]),
        "Inventory Value", SUM('fact_inventory_weekly'[inventory_value_amount]),
        "Days of Supply", AVERAGE('fact_inventory_weekly'[days_of_supply])
    ),
    'fact_inventory_weekly'[snapshot_date_key], DESC
)
ORDER BY 'fact_inventory_weekly'[snapshot_date_key] ASC
`;
}

function buildDetailQuery(filters: FilterState): string {
    return `${buildFilterDefinitions(filters)}
EVALUATE
TOPN(
    50,
    SUMMARIZECOLUMNS(
        'fact_inventory_weekly'[product_key],
        TREATAS(__ProductKeys, 'fact_inventory_weekly'[product_key]),
        TREATAS(__StoreKeys, 'fact_inventory_weekly'[store_key]),
        "Store Count", DISTINCTCOUNT('fact_inventory_weekly'[store_key]),
        "On Hand Units", SUM('fact_inventory_weekly'[on_hand_units]),
        "Base In Stock", 1 - DIVIDE(
            CALCULATE(
                COUNTROWS('fact_inventory_weekly'),
                'fact_inventory_weekly'[out_of_stock_flag] = TRUE()
            ),
            CALCULATE(COUNTROWS('fact_inventory_weekly'))
        ),
        "Inventory Value", SUM('fact_inventory_weekly'[inventory_value_amount])
    ),
    [On Hand Units], DESC
)
ORDER BY [On Hand Units] DESC
`;
}

function formatCurrency(value: number): string {
    return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        notation: "compact",
        maximumFractionDigits: 1,
    }).format(value);
}

function formatNumber(value: number): string {
    return new Intl.NumberFormat("en-US").format(Math.round(value));
}

function InStockChart({ points }: { points: InventoryTrend[] }) {
    const width = 900;
    const height = 280;
    const paddingX = 44;
    const paddingY = 26;
    const minimum = Math.min(0.95, ...points.map((point) => point.baseInStock - 0.005));
    const maximum = 1;
    const range = maximum - minimum;
    const coordinates = points.map((point, index) => ({
        x: paddingX + (index / Math.max(points.length - 1, 1)) * (width - paddingX * 2),
        y:
            paddingY +
            ((maximum - point.baseInStock) / range) * (height - paddingY * 2),
    }));
    const line = coordinates.map(({ x, y }) => `${x},${y}`).join(" ");
    const area = `${paddingX},${height - paddingY} ${line} ${width - paddingX},${height - paddingY}`;
    const targetY =
        paddingY + ((maximum - 0.98) / range) * (height - paddingY * 2);

    return (
        <div className="mt-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="font-heading text-500 font-extrabold text-[#62002e] text-balance">
                        Base In-Stock Trend
                    </h2>
                    <p className="mt-1 text-200 text-[#666]">
                        Weekly availability across the selected assortment
                    </p>
                </div>
                <div className="flex items-center gap-4 text-200 text-[#555]">
                    <span className="inline-flex items-center gap-2">
                        <span className="size-2.5 rounded-full bg-[#e62600]" aria-hidden="true" />
                        Actual
                    </span>
                    <span className="inline-flex items-center gap-2">
                        <span className="h-0 w-5 border-t-2 border-dashed border-[#7c8799]" aria-hidden="true" />
                        98% target
                    </span>
                </div>
            </div>
            <svg
                role="img"
                aria-label="Weekly base in-stock percentage trend"
                className="h-auto w-full"
                viewBox={`0 0 ${width} ${height}`}
            >
                <defs>
                    <linearGradient id="instock-area" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="#e62600" stopOpacity="0.22" />
                        <stop offset="100%" stopColor="#e62600" stopOpacity="0.01" />
                    </linearGradient>
                </defs>
                {[0, 0.5, 1].map((position) => {
                    const y = paddingY + position * (height - paddingY * 2);
                    const value = maximum - position * range;
                    return (
                        <g key={position}>
                            <line
                                x1={paddingX}
                                x2={width - paddingX}
                                y1={y}
                                y2={y}
                                stroke="#e5e7eb"
                            />
                            <text x="2" y={y + 4} fill="#6b7280" fontSize="12">
                                {(value * 100).toFixed(0)}%
                            </text>
                        </g>
                    );
                })}
                <line
                    x1={paddingX}
                    x2={width - paddingX}
                    y1={targetY}
                    y2={targetY}
                    stroke="#7c8799"
                    strokeDasharray="8 7"
                    strokeWidth="2"
                />
                <polygon points={area} fill="url(#instock-area)" />
                <polyline
                    points={line}
                    fill="none"
                    stroke="#e62600"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="4"
                />
                {coordinates.map(({ x, y }, index) => (
                    <circle
                        key={points[index].dateKey}
                        cx={x}
                        cy={y}
                        fill="#fff"
                        r="4"
                        stroke="#e62600"
                        strokeWidth="3"
                    />
                ))}
            </svg>
            <div className="mt-1 flex justify-between px-10 text-200 text-[#6b7280]">
                <span>{formatDateKey(points[0]?.dateKey ?? 0)}</span>
                <span>{formatDateKey(points[Math.floor(points.length / 2)]?.dateKey ?? 0)}</span>
                <span>{formatDateKey(points.at(-1)?.dateKey ?? 0)}</span>
            </div>
        </div>
    );
}

interface FilterPanelProps {
    filters: FilterState;
    regions: RegionOption[];
    stores: StoreOption[];
    vendors: VendorOption[];
    products: ProductOption[];
    isApplying: boolean;
    onChange: (filters: FilterState) => void;
    onApply: () => void;
    onReset: () => void;
}

function FilterPanel({
    filters,
    regions,
    stores,
    vendors,
    products,
    isApplying,
    onChange,
    onApply,
    onReset,
}: FilterPanelProps) {
    const availableStores = filters.regionKey
        ? stores.filter((store) => store.regionKey === Number(filters.regionKey))
        : stores;
    const availableProducts = products.filter(
        (product) =>
            (!filters.vendorKey || product.vendorKey === Number(filters.vendorKey)) &&
            (!filters.category || product.category === filters.category),
    );
    const categories = [...new Set(
        products
            .filter(
                (product) =>
                    !filters.vendorKey || product.vendorKey === Number(filters.vendorKey),
            )
            .map((product) => product.category)
            .filter(Boolean),
    )].sort((a, b) => a.localeCompare(b));

    const selectClass =
        "mt-1.5 w-full rounded-xl border border-[#cfc8c3] bg-white px-3 py-2.5 text-300 text-black shadow-sm focus-visible:border-[#62002e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#62002e]/20 disabled:cursor-not-allowed disabled:bg-[#f4f2ef] disabled:text-[#6b6663]";

    return (
        <aside className="self-start rounded-3xl border border-[#ded9d5] bg-white shadow-[0_8px_0_rgba(98,0,46,0.09)] lg:sticky lg:top-5">
            <div className="flex items-center justify-between border-b border-[#e7e1dd] px-5 py-4">
                <div className="flex items-center gap-2">
                    <span className="rounded-xl bg-[#f5d3cf] p-2 text-[#62002e]">
                        <SlidersHorizontal className="size-4" aria-hidden="true" />
                    </span>
                    <div>
                        <h2 className="font-heading text-400 font-extrabold text-[#62002e]">Report Filters</h2>
                        <p className="text-100 text-[#747984]">Narrow from market to item</p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={onReset}
                    className="rounded-lg px-2 py-1 text-200 font-semibold text-[#5f5a58] hover:bg-[#f5d3cf] hover:text-[#62002e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#62002e]"
                >
                    Reset
                </button>
            </div>

            <div className="p-5">
                <div className="mb-6">
                    <div className="mb-3 flex items-center gap-2 text-200 font-bold uppercase tracking-[0.14em] text-[#6a707b]">
                        <MapPin className="size-4 text-[#e62600]" aria-hidden="true" />
                        Location Hierarchy
                    </div>
                    <label className="block text-200 font-semibold text-[#464b54]" htmlFor="region-filter">
                        1. Region
                    </label>
                    <select
                        id="region-filter"
                        name="region"
                        value={filters.regionKey}
                        onChange={(event) =>
                            onChange({
                                ...filters,
                                regionKey: event.target.value,
                                storeKey: "",
                            })
                        }
                        className={selectClass}
                    >
                        <option value="">All regions</option>
                        {regions.map((region) => (
                            <option key={region.key} value={region.key}>
                                {region.name} · {region.marketType}
                            </option>
                        ))}
                    </select>

                    <div className="ml-4 border-l-2 border-[#f5d3cf] pl-3 pt-3">
                        <label className="block text-200 font-semibold text-[#464b54]" htmlFor="store-filter">
                            2. Store
                        </label>
                        <select
                            id="store-filter"
                            name="store"
                            value={filters.storeKey}
                            onChange={(event) =>
                                onChange({ ...filters, storeKey: event.target.value })
                            }
                            className={selectClass}
                        >
                            <option value="">All stores</option>
                            {availableStores.map((store) => (
                                <option key={store.key} value={store.key}>
                                    {store.name} · {store.city}, {store.state}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                <div>
                    <div className="mb-3 flex items-center gap-2 text-200 font-bold uppercase tracking-[0.14em] text-[#6a707b]">
                        <PackageSearch className="size-4 text-[#e62600]" aria-hidden="true" />
                        Product Hierarchy
                    </div>
                    <label className="block text-200 font-semibold text-[#464b54]" htmlFor="vendor-filter">
                        1. Vendor
                    </label>
                    <select
                        id="vendor-filter"
                        name="vendor"
                        value={filters.vendorKey}
                        onChange={(event) =>
                            onChange({
                                ...filters,
                                vendorKey: event.target.value,
                                category: "",
                                productKey: "",
                            })
                        }
                        className={selectClass}
                    >
                        <option value="">All vendors</option>
                        {vendors.map((vendor) => (
                            <option key={vendor.key} value={vendor.key}>
                                {vendor.name} · {vendor.tier}
                            </option>
                        ))}
                    </select>

                    <div className="ml-4 border-l-2 border-[#f5d3cf] pl-3 pt-3">
                        <label className="block text-200 font-semibold text-[#464b54]" htmlFor="category-filter">
                            2. Category
                        </label>
                        <select
                            id="category-filter"
                            name="category"
                            value={filters.category}
                            onChange={(event) =>
                                onChange({
                                    ...filters,
                                    category: event.target.value,
                                    productKey: "",
                                })
                            }
                            className={selectClass}
                        >
                            <option value="">All categories</option>
                            {categories.map((category) => (
                                <option key={category} value={category}>
                                    {category}
                                </option>
                            ))}
                        </select>

                        <div className="ml-4 border-l-2 border-[#f5d3cf] pl-3 pt-3">
                            <label className="block text-200 font-semibold text-[#464b54]" htmlFor="product-filter">
                                3. Product
                            </label>
                            <select
                                id="product-filter"
                                name="product"
                                value={filters.productKey}
                                onChange={(event) =>
                                    onChange({ ...filters, productKey: event.target.value })
                                }
                                className={selectClass}
                            >
                                <option value="">All products</option>
                                {availableProducts.map((product) => (
                                    <option key={product.key} value={product.key}>
                                        {product.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={onApply}
                    disabled={isApplying}
                    className="mt-6 inline-flex w-full touch-manipulation items-center justify-center gap-2 rounded-xl bg-[#e62600] px-4 py-3 text-300 font-extrabold text-white shadow-[0_5px_0_#62002e] transition hover:-translate-y-0.5 hover:bg-[#cf2200] hover:shadow-[0_7px_0_#62002e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#62002e] focus-visible:ring-offset-2 active:translate-y-0.5 active:shadow-[0_3px_0_#62002e] disabled:cursor-wait disabled:opacity-65"
                >
                    {isApplying ? (
                        <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    ) : (
                        <Filter className="size-4" aria-hidden="true" />
                    )}
                    {isApplying ? "Applying Filters…" : "Apply Filters"}
                </button>
            </div>
        </aside>
    );
}

export function InStoreReport() {
    const initialFilters = useMemo(() => readFiltersFromUrl(), []);
    const [filters, setFilters] = useState<FilterState>(initialFilters);
    const [appliedFilters, setAppliedFilters] = useState<FilterState>(initialFilters);
    const [regions, setRegions] = useState<RegionOption[]>([]);
    const [stores, setStores] = useState<StoreOption[]>([]);
    const [products, setProducts] = useState<ProductOption[]>([]);
    const [vendors, setVendors] = useState<VendorOption[]>([]);
    const [trend, setTrend] = useState<InventoryTrend[]>([]);
    const [details, setDetails] = useState<InventoryDetail[]>([]);
    const [isLoadingReference, setIsLoadingReference] = useState(true);
    const [isApplying, setIsApplying] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

    const loadReferenceData = useCallback(async () => {
        const connector = getRayfinClient().connectors.retailmerchandizing;
        const [regionResult, storeResult, productResult, vendorResult] = await Promise.all([
            connector.executeQuery({ query: REGIONS_QUERY, resultSetRowCountLimit: 100 }),
            connector.executeQuery({ query: STORES_QUERY, resultSetRowCountLimit: 500 }),
            connector.executeQuery({ query: PRODUCTS_QUERY, resultSetRowCountLimit: 2000 }),
            connector.executeQuery({ query: VENDORS_QUERY, resultSetRowCountLimit: 500 }),
        ]);

        setRegions(
            toRecords(requireSuccess(regionResult)).map((row) => ({
                key: asNumber(row["[Region Key]"]),
                name: String(row["[Region Name]"] ?? ""),
                marketType: String(row["[Market Type]"] ?? ""),
            })),
        );
        setStores(
            toRecords(requireSuccess(storeResult)).map((row) => ({
                key: asNumber(row["[Store Key]"]),
                id: String(row["[Store ID]"] ?? ""),
                name: String(row["[Store Name]"] ?? ""),
                regionKey: asNumber(row["[Region Key]"]),
                city: String(row["[City]"] ?? ""),
                state: String(row["[State]"] ?? ""),
                format: String(row["[Format]"] ?? ""),
            })),
        );
        setProducts(
            toRecords(requireSuccess(productResult)).map((row) => ({
                key: asNumber(row["[Product Key]"]),
                sku: String(row["[SKU]"] ?? ""),
                name: String(row["[Product Name]"] ?? ""),
                category: String(row["[Category]"] ?? ""),
                brand: String(row["[Brand]"] ?? ""),
                vendorKey: asNumber(row["[Vendor Key]"]),
            })),
        );
        setVendors(
            toRecords(requireSuccess(vendorResult)).map((row) => ({
                key: asNumber(row["[Vendor Key]"]),
                name: String(row["[Vendor Name]"] ?? ""),
                tier: String(row["[Vendor Tier]"] ?? ""),
            })),
        );
    }, []);

    const loadReport = useCallback(async (nextFilters: FilterState) => {
        setIsApplying(true);
        setError(null);
        try {
            const connector = getRayfinClient().connectors.retailmerchandizing;
            const [trendResult, detailResult] = await Promise.all([
                connector.executeQuery({
                    query: buildTrendQuery(nextFilters),
                    resultSetRowCountLimit: 20,
                }),
                connector.executeQuery({
                    query: buildDetailQuery(nextFilters),
                    resultSetRowCountLimit: 50,
                }),
            ]);
            setTrend(
                toRecords(requireSuccess(trendResult)).map((row) => ({
                    dateKey: asNumber(row["fact_inventory_weekly[snapshot_date_key]"]),
                    baseInStock: asNumber(row["[Base In Stock]"]),
                    onHandUnits: asNumber(row["[On Hand Units]"]),
                    inventoryValue: asNumber(row["[Inventory Value]"]),
                    daysOfSupply: asNumber(row["[Days of Supply]"]),
                })),
            );
            setDetails(
                toRecords(requireSuccess(detailResult)).map((row) => ({
                    productKey: asNumber(row["fact_inventory_weekly[product_key]"]),
                    storeCount: asNumber(row["[Store Count]"]),
                    onHandUnits: asNumber(row["[On Hand Units]"]),
                    baseInStock: asNumber(row["[Base In Stock]"]),
                    inventoryValue: asNumber(row["[Inventory Value]"]),
                })),
            );
            setLastUpdated(new Date());
        } catch (loadError) {
            setError(loadError instanceof Error ? loadError.message : String(loadError));
        } finally {
            setIsApplying(false);
        }
    }, []);

    useEffect(() => {
        const timeout = window.setTimeout(() => {
            void (async () => {
                try {
                    setIsLoadingReference(true);
                    await loadReferenceData();
                    await loadReport(initialFilters);
                } catch (loadError) {
                    setError(loadError instanceof Error ? loadError.message : String(loadError));
                } finally {
                    setIsLoadingReference(false);
                }
            })();
        }, 0);
        return () => window.clearTimeout(timeout);
    }, [initialFilters, loadReferenceData, loadReport]);

    const applyFilters = () => {
        setAppliedFilters(filters);
        writeFiltersToUrl(filters);
        void loadReport(filters);
    };

    const resetFilters = () => {
        setFilters(EMPTY_FILTERS);
        setAppliedFilters(EMPTY_FILTERS);
        writeFiltersToUrl(EMPTY_FILTERS);
        void loadReport(EMPTY_FILTERS);
    };

    const latest = trend.at(-1);
    const prior = trend.at(-2);
    const productByKey = useMemo(
        () => new Map(products.map((product) => [product.key, product])),
        [products],
    );
    const vendorByKey = useMemo(
        () => new Map(vendors.map((vendor) => [vendor.key, vendor])),
        [vendors],
    );
    const appliedLabels = useMemo(() => {
        const labels: string[] = [];
        const region = regions.find((item) => String(item.key) === appliedFilters.regionKey);
        const store = stores.find((item) => String(item.key) === appliedFilters.storeKey);
        const vendor = vendors.find((item) => String(item.key) === appliedFilters.vendorKey);
        const product = products.find((item) => String(item.key) === appliedFilters.productKey);
        if (region) labels.push(region.name);
        if (store) labels.push(store.name);
        if (vendor) labels.push(vendor.name);
        if (appliedFilters.category) labels.push(appliedFilters.category);
        if (product) labels.push(product.name);
        return labels;
    }, [appliedFilters, products, regions, stores, vendors]);

    return (
        <main id="main-content" className="min-h-screen bg-[#f4f2ef] text-black">
            <div className="border-b border-[#ded9d5] bg-white">
                <div className="mx-auto max-w-[1600px] px-5 py-7 sm:px-8 lg:px-10">
                    <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
                        <div>
                            <div className="mb-3 flex flex-wrap items-center gap-2 text-200 font-semibold text-[#727782]">
                                <span>Retail Operations</span>
                                <ChevronRight className="size-3.5" aria-hidden="true" />
                                <span className="text-[#e62600]">Inventory</span>
                            </div>
                            <h1 className="font-heading text-hero-800 font-extrabold tracking-tight text-[#62002e] text-balance">
                                In-Store Availability
                            </h1>
                            <p className="mt-2 max-w-3xl text-300 leading-500 text-[#666] text-pretty">
                                Monitor base in-stock performance, inventory position, and item-level availability across the Retail network.
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                            <span className="inline-flex items-center gap-2 rounded-full border border-[#dfe3e8] bg-[#fafbfc] px-3 py-1.5 text-200 font-semibold text-[#5b616b]">
                                <span className="size-2 rounded-full bg-[#1f9d55]" aria-hidden="true" />
                                Live Fabric data
                            </span>
                            {lastUpdated && (
                                <span className="text-200 text-[#747984]">
                                    Updated{" "}
                                    {new Intl.DateTimeFormat("en-US", {
                                        hour: "numeric",
                                        minute: "2-digit",
                                    }).format(lastUpdated)}
                                </span>
                            )}
                        </div>
                    </div>
                    {appliedLabels.length > 0 && (
                        <div className="mt-5 flex flex-wrap items-center gap-2" aria-label="Applied filters">
                            <span className="text-200 font-semibold text-[#666]">Viewing:</span>
                            {appliedLabels.map((label) => (
                                <span
                                    key={label}
                                    className="max-w-64 truncate rounded-full bg-[#f5d3cf] px-3 py-1 text-200 font-semibold text-[#62002e]"
                                >
                                    {label}
                                </span>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            <div className="mx-auto grid max-w-[1600px] gap-5 px-5 py-6 sm:px-8 lg:grid-cols-[300px_minmax(0,1fr)] lg:px-10">
                <FilterPanel
                    filters={filters}
                    regions={regions}
                    stores={stores}
                    vendors={vendors}
                    products={products}
                    isApplying={isApplying || isLoadingReference}
                    onChange={setFilters}
                    onApply={applyFilters}
                    onReset={resetFilters}
                />

                <div className="min-w-0">
                    {error && (
                        <div
                            role="alert"
                            className="mb-5 rounded-2xl border border-[#e62600]/25 bg-[#f5d3cf]/50 p-5"
                        >
                            <p className="font-bold text-[#62002e]">Report data could not load</p>
                            <p className="mt-1 break-words text-300 text-[#666]">
                                {error} Refresh the report or adjust the selected filters.
                            </p>
                        </div>
                    )}

                    <section aria-label="Inventory summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                        {[
                            {
                                label: "Base In Stock",
                                value: latest ? `${(latest.baseInStock * 100).toFixed(2)}%` : "—",
                                detail:
                                    latest && prior
                                        ? `${latest.baseInStock >= prior.baseInStock ? "+" : ""}${((latest.baseInStock - prior.baseInStock) * 100).toFixed(2)} pts vs. prior week`
                                        : "Latest weekly snapshot",
                                icon: Target,
                            },
                            {
                                label: "On-Hand Units",
                                value: latest ? formatNumber(latest.onHandUnits) : "—",
                                detail: "Available inventory units",
                                icon: Boxes,
                            },
                            {
                                label: "Inventory Value",
                                value: latest ? formatCurrency(latest.inventoryValue) : "—",
                                detail: "Current retail inventory",
                                icon: CircleDollarSign,
                            },
                            {
                                label: "Days of Supply",
                                value: latest ? latest.daysOfSupply.toFixed(1) : "—",
                                detail: "Average coverage",
                                icon: Truck,
                            },
                        ].map(({ label, value, detail, icon: Icon }) => (
                            <article
                                key={label}
                                className="rounded-2xl border border-[#ded9d5] bg-white p-5 shadow-[0_7px_0_rgba(98,0,46,0.08)]"
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <p className="text-200 font-bold uppercase tracking-[0.1em] text-[#727782]">
                                        {label}
                                    </p>
                                    <span className="rounded-xl bg-[#f5d3cf] p-2 text-[#62002e]">
                                        <Icon className="size-5" aria-hidden="true" />
                                    </span>
                                </div>
                                <p className="mt-4 font-numeric text-hero-700 font-bold tracking-tight text-black tabular-nums">
                                    {isApplying && !latest ? "Loading…" : value}
                                </p>
                                <p className="mt-2 text-200 text-[#747984]">{detail}</p>
                            </article>
                        ))}
                    </section>

                    {trend.length > 0 ? (
                        <section className="mt-5 rounded-3xl border border-[#ded9d5] bg-white p-6 shadow-[0_8px_0_rgba(98,0,46,0.08)]">
                            <InStockChart points={trend} />
                        </section>
                    ) : (
                        !isApplying && (
                            <section className="mt-5 rounded-3xl border border-dashed border-[#cfd4dc] bg-white p-12 text-center">
                                <Search className="mx-auto size-8 text-[#9aa0aa]" aria-hidden="true" />
                                <h2 className="mt-3 text-400 font-bold">No Inventory Matches</h2>
                                <p className="mt-1 text-300 text-[#747984]">
                                    Reset one or more filters to broaden the report.
                                </p>
                            </section>
                        )
                    )}

                    <section className="mt-5 overflow-hidden rounded-3xl border border-[#ded9d5] bg-white shadow-[0_8px_0_rgba(98,0,46,0.08)]">
                        <div className="flex flex-col justify-between gap-3 border-b border-[#e8eaee] px-6 py-5 sm:flex-row sm:items-center">
                            <div>
                                <div className="flex items-center gap-2 text-200 font-bold uppercase tracking-[0.14em] text-[#e62600]">
                                    <Building2 className="size-4" aria-hidden="true" />
                                    Item Detail
                                </div>
                                <h2 className="mt-1 font-heading text-500 font-extrabold text-[#62002e] text-balance">
                                    Assortment Availability
                                </h2>
                            </div>
                            <span className="text-200 font-semibold text-[#747984]">
                                {details.length} products shown
                            </span>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[980px] text-left">
                                <thead className="bg-[#f7f8fa] text-200 uppercase tracking-[0.08em] text-[#6a707b]">
                                    <tr>
                                        <th className="px-5 py-3.5 font-bold">Product</th>
                                        <th className="px-5 py-3.5 font-bold">Vendor</th>
                                        <th className="px-5 py-3.5 font-bold">Category</th>
                                        <th className="px-5 py-3.5 text-right font-bold">Stores</th>
                                        <th className="px-5 py-3.5 text-right font-bold">Base In Stock</th>
                                        <th className="px-5 py-3.5 text-right font-bold">On Hand</th>
                                        <th className="px-5 py-3.5 text-right font-bold">Inventory Value</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {details.map((detail) => {
                                        const product = productByKey.get(detail.productKey);
                                        const vendor = product
                                            ? vendorByKey.get(product.vendorKey)
                                            : undefined;
                                        return (
                                            <tr
                                                key={detail.productKey}
                                                className="border-t border-[#eceef2] hover:bg-[#f5d3cf]/35"
                                            >
                                                <td className="max-w-80 px-5 py-4">
                                                    <p className="truncate text-300 font-bold text-[#30343b]">
                                                        {product?.name ?? `Product ${detail.productKey}`}
                                                    </p>
                                                    <p className="mt-0.5 text-200 text-[#7a808a]">
                                                        SKU {product?.sku || detail.productKey}
                                                    </p>
                                                </td>
                                                <td className="max-w-56 truncate px-5 py-4 text-300 text-[#555b65]">
                                                    {vendor?.name ?? "—"}
                                                </td>
                                                <td className="px-5 py-4 text-300 text-[#555b65]">
                                                    {product?.category ?? "—"}
                                                </td>
                                                <td className="px-5 py-4 text-right font-numeric text-300 tabular-nums">
                                                    {formatNumber(detail.storeCount)}
                                                </td>
                                                <td className="px-5 py-4 text-right font-numeric text-300 font-bold tabular-nums">
                                                    <span
                                                        className={
                                                            detail.baseInStock >= 0.98
                                                                ? "text-[#18864b]"
                                                                : "text-[#c77700]"
                                                        }
                                                    >
                                                        {(detail.baseInStock * 100).toFixed(2)}%
                                                    </span>
                                                </td>
                                                <td className="px-5 py-4 text-right font-numeric text-300 tabular-nums">
                                                    {formatNumber(detail.onHandUnits)}
                                                </td>
                                                <td className="px-5 py-4 text-right font-numeric text-300 tabular-nums">
                                                    {formatCurrency(detail.inventoryValue)}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </section>
                </div>
            </div>
        </main>
    );
}
