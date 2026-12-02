import { useCallback, useEffect, useMemo, useState } from "react";
import {
    Boxes,
    Database,
    DollarSign,
    Percent,
    RefreshCw,
    Store,
    TrendingUp,
} from "lucide-react";

import { getRayfinClient } from "./lib/rayfin-client";
import {
    asNumber,
    formatDateKey,
    requireSuccess,
    toRecords,
} from "./lib/semantic-model";

const SUMMARY_QUERY = `
EVALUATE
ROW(
    "Net Sales", [Total Net Sales],
    "Gross Margin", [Total Gross Margin],
    "Units Sold", [Total Units Sold],
    "Return Units", [Total Return Units]
)
`;

const TREND_QUERY = `
EVALUATE
TOPN(
    30,
    SUMMARIZECOLUMNS(
        'fact_sales_daily'[date_key],
        "Net Sales", [Total Net Sales],
        "Gross Margin", [Total Gross Margin],
        "Units Sold", [Total Units Sold]
    ),
    'fact_sales_daily'[date_key], DESC
)
ORDER BY 'fact_sales_daily'[date_key] ASC
`;

const STORE_QUERY = `
EVALUATE
TOPN(
    8,
    SUMMARIZECOLUMNS(
        'fact_sales_daily'[store_key],
        "Net Sales", [Total Net Sales],
        "Gross Margin", [Total Gross Margin],
        "Units Sold", [Total Units Sold]
    ),
    [Net Sales], DESC
)
ORDER BY [Net Sales] DESC
`;

interface Summary {
    netSales: number;
    grossMargin: number;
    unitsSold: number;
    returnUnits: number;
}

interface TrendPoint {
    dateKey: number;
    netSales: number;
    grossMargin: number;
    unitsSold: number;
}

interface StorePerformance {
    storeKey: number;
    netSales: number;
    grossMargin: number;
    unitsSold: number;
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
    return new Intl.NumberFormat("en-US", {
        notation: "compact",
        maximumFractionDigits: 1,
    }).format(value);
}

function SalesChart({ points }: { points: TrendPoint[] }) {
    const width = 900;
    const height = 250;
    const padding = 24;
    const values = points.map((point) => point.netSales);
    const minimum = Math.min(...values);
    const maximum = Math.max(...values);
    const range = Math.max(maximum - minimum, 1);
    const coordinates = points.map((point, index) => {
        const x = padding + (index / Math.max(points.length - 1, 1)) * (width - padding * 2);
        const y = padding + ((maximum - point.netSales) / range) * (height - padding * 2);
        return { x, y };
    });
    const line = coordinates.map(({ x, y }) => `${x},${y}`).join(" ");
    const area = `${padding},${height - padding} ${line} ${width - padding},${height - padding}`;

    return (
        <div className="overflow-hidden rounded-3xl border border-border bg-card p-6 shadow-[0_8px_0_rgba(98,0,46,0.08)]">
            <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                    <p className="text-200 font-semibold uppercase tracking-[0.16em] text-primary">
                        Daily performance
                    </p>
                    <h2 className="mt-1 font-heading text-500 font-extrabold">Net sales momentum</h2>
                </div>
                <span className="rounded-full bg-success/10 px-3 py-1 text-200 font-semibold text-success">
                    Latest 30 days
                </span>
            </div>
            <svg
                role="img"
                aria-label="Net sales trend for the latest 30 days"
                className="h-auto w-full"
                viewBox={`0 0 ${width} ${height}`}
            >
                <defs>
                    <linearGradient id="sales-area" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="#e62600" stopOpacity="0.24" />
                        <stop offset="100%" stopColor="#e62600" stopOpacity="0.02" />
                    </linearGradient>
                </defs>
                <line
                    x1={padding}
                    x2={width - padding}
                    y1={height - padding}
                    y2={height - padding}
                    stroke="currentColor"
                    className="text-border"
                />
                <polygon points={area} fill="url(#sales-area)" />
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
                        fill="#ffffff"
                        r="4"
                        stroke="#e62600"
                        strokeWidth="3"
                    />
                ))}
            </svg>
            <div className="mt-2 flex justify-between text-200 text-muted-foreground">
                <span>{formatDateKey(points[0]?.dateKey ?? 0)}</span>
                <span>{formatDateKey(points[Math.floor(points.length / 2)]?.dateKey ?? 0)}</span>
                <span>{formatDateKey(points.at(-1)?.dateKey ?? 0)}</span>
            </div>
        </div>
    );
}

export function RetailDashboard() {
    const [summary, setSummary] = useState<Summary | null>(null);
    const [trend, setTrend] = useState<TrendPoint[]>([]);
    const [stores, setStores] = useState<StorePerformance[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

    const loadDashboard = useCallback(async () => {
        setIsLoading(true);
        setError(null);

        try {
            const connector = getRayfinClient().connectors.retailmerchandizing;
            const [summaryResult, trendResult, storeResult] = await Promise.all([
                connector.executeQuery({ query: SUMMARY_QUERY, resultSetRowCountLimit: 1 }),
                connector.executeQuery({ query: TREND_QUERY, resultSetRowCountLimit: 30 }),
                connector.executeQuery({ query: STORE_QUERY, resultSetRowCountLimit: 8 }),
            ]);

            const summaryRow = toRecords(requireSuccess(summaryResult))[0] ?? {};
            const trendRows = toRecords(requireSuccess(trendResult));
            const storeRows = toRecords(requireSuccess(storeResult));

            setSummary({
                netSales: asNumber(summaryRow["[Net Sales]"]),
                grossMargin: asNumber(summaryRow["[Gross Margin]"]),
                unitsSold: asNumber(summaryRow["[Units Sold]"]),
                returnUnits: asNumber(summaryRow["[Return Units]"]),
            });
            setTrend(
                trendRows.map((row) => ({
                    dateKey: asNumber(row["fact_sales_daily[date_key]"]),
                    netSales: asNumber(row["[Net Sales]"]),
                    grossMargin: asNumber(row["[Gross Margin]"]),
                    unitsSold: asNumber(row["[Units Sold]"]),
                })),
            );
            setStores(
                storeRows.map((row) => ({
                    storeKey: asNumber(row["fact_sales_daily[store_key]"]),
                    netSales: asNumber(row["[Net Sales]"]),
                    grossMargin: asNumber(row["[Gross Margin]"]),
                    unitsSold: asNumber(row["[Units Sold]"]),
                })),
            );
            setLastUpdated(new Date());
        } catch (loadError) {
            setError(loadError instanceof Error ? loadError.message : String(loadError));
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        const timeout = window.setTimeout(() => void loadDashboard(), 0);
        return () => window.clearTimeout(timeout);
    }, [loadDashboard]);

    const marginRate = summary?.netSales
        ? (summary.grossMargin / summary.netSales) * 100
        : 0;
    const latestChange = useMemo(() => {
        if (trend.length < 2) return 0;
        const previous = trend[trend.length - 2].netSales;
        return previous ? ((trend.at(-1)!.netSales - previous) / previous) * 100 : 0;
    }, [trend]);

    return (
        <main id="main-content" className="min-h-screen bg-[#f4f2ef] text-foreground">
            <div className="mx-auto max-w-[1500px] px-5 py-6 sm:px-8 lg:px-10">
                <header className="mb-7 flex flex-col justify-between gap-5 md:flex-row md:items-end">
                    <div>
                        <div className="mb-3 flex items-center gap-2 text-200 font-semibold uppercase tracking-[0.16em] text-primary">
                            <Database className="size-4" />
                            Retail Merchandizing Semantic Model
                        </div>
                        <h1 className="font-heading text-hero-800 font-extrabold tracking-tight text-[#62002e]">
                            Retail performance pulse
                        </h1>
                        <p className="mt-2 max-w-2xl text-300 text-muted-foreground">
                            A live view of sales, margin, units, and store performance from Microsoft Fabric.
                        </p>
                    </div>
                    <div className="flex items-center gap-3">
                        {lastUpdated && (
                            <span className="hidden text-200 text-muted-foreground sm:inline">
                                Updated {lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </span>
                        )}
                        <button
                            type="button"
                            onClick={() => void loadDashboard()}
                            disabled={isLoading}
                            className="inline-flex items-center gap-2 rounded-xl bg-[#e62600] px-4 py-2.5 text-300 font-extrabold text-white shadow-[0_5px_0_#62002e] transition hover:-translate-y-0.5 hover:bg-[#cf2200] hover:shadow-[0_7px_0_#62002e] active:translate-y-0.5 active:shadow-[0_3px_0_#62002e] disabled:cursor-wait disabled:opacity-60"
                        >
                            <RefreshCw className={`size-4 ${isLoading ? "animate-spin" : ""}`} />
                            Refresh
                        </button>
                    </div>
                </header>

                {error && (
                    <div role="alert" className="mb-6 rounded-2xl border border-destructive/30 bg-destructive/5 p-5">
                        <p className="font-semibold text-destructive">The semantic model query failed</p>
                        <p className="mt-1 text-300 text-muted-foreground">{error}</p>
                    </div>
                )}

                <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {[
                        {
                            label: "Net sales",
                            value: summary ? formatCurrency(summary.netSales) : "—",
                            detail: `${latestChange >= 0 ? "+" : ""}${latestChange.toFixed(1)}% latest day`,
                            icon: DollarSign,
                        },
                        {
                            label: "Gross margin",
                            value: summary ? formatCurrency(summary.grossMargin) : "—",
                            detail: "Cumulative model total",
                            icon: TrendingUp,
                        },
                        {
                            label: "Margin rate",
                            value: summary ? `${marginRate.toFixed(1)}%` : "—",
                            detail: "Gross margin / net sales",
                            icon: Percent,
                        },
                        {
                            label: "Units sold",
                            value: summary ? formatNumber(summary.unitsSold) : "—",
                            detail: summary ? `${formatNumber(summary.returnUnits)} returned` : "—",
                            icon: Boxes,
                        },
                    ].map(({ label, value, detail, icon: Icon }) => (
                        <article key={label} className="rounded-3xl border border-border bg-card p-5 shadow-[0_7px_0_rgba(98,0,46,0.08)]">
                            <div className="flex items-start justify-between">
                                <p className="text-300 font-medium text-muted-foreground">{label}</p>
                                <span className="rounded-xl bg-primary/10 p-2 text-primary">
                                    <Icon className="size-5" />
                                </span>
                            </div>
                            <p className="mt-4 font-numeric text-hero-700 font-bold tracking-tight text-black">
                                {isLoading && !summary ? "Loading…" : value}
                            </p>
                            <p className="mt-2 text-200 text-muted-foreground">{detail}</p>
                        </article>
                    ))}
                </section>

                {trend.length > 0 && (
                    <section className="mt-5 grid gap-5 xl:grid-cols-[1.7fr_1fr]">
                        <SalesChart points={trend} />
                        <div className="rounded-3xl border border-border bg-card p-6 shadow-[0_8px_0_rgba(98,0,46,0.08)]">
                            <div className="mb-5 flex items-center justify-between">
                                <div>
                                    <p className="text-200 font-semibold uppercase tracking-[0.16em] text-primary">
                                        Store leaderboard
                                    </p>
                                    <h2 className="mt-1 font-heading text-500 font-extrabold">Top stores by sales</h2>
                                </div>
                                <Store className="size-5 text-primary" />
                            </div>
                            <div className="space-y-4">
                                {stores.map((store, index) => {
                                    const maximum = stores[0]?.netSales || 1;
                                    return (
                                        <div key={store.storeKey}>
                                            <div className="mb-1.5 flex items-center justify-between text-300">
                                                <span className="font-semibold text-black">
                                                    {index + 1}. Store {store.storeKey}
                                                </span>
                                                <span className="font-numeric">{formatCurrency(store.netSales)}</span>
                                            </div>
                                            <div className="h-2 overflow-hidden rounded-full bg-muted">
                                                <div
                                                    className="h-full rounded-full bg-primary"
                                                    style={{ width: `${(store.netSales / maximum) * 100}%` }}
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </section>
                )}

                {trend.length > 0 && (
                    <section className="mt-5 overflow-hidden rounded-3xl border border-border bg-card shadow-[0_8px_0_rgba(98,0,46,0.08)]">
                        <div className="flex items-center justify-between border-b border-border px-6 py-5">
                            <div>
                                <p className="text-200 font-semibold uppercase tracking-[0.16em] text-primary">
                                    Recent detail
                                </p>
                                <h2 className="mt-1 text-500 font-semibold">Daily sales snapshot</h2>
                            </div>
                            <span className="rounded-full border border-border px-3 py-1 text-200 text-muted-foreground">
                                {trend.length} days
                            </span>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[700px] text-left">
                                <thead className="bg-secondary text-200 uppercase tracking-wider text-muted-foreground">
                                    <tr>
                                        <th className="px-6 py-3 font-semibold">Date</th>
                                        <th className="px-6 py-3 text-right font-semibold">Net sales</th>
                                        <th className="px-6 py-3 text-right font-semibold">Gross margin</th>
                                        <th className="px-6 py-3 text-right font-semibold">Units sold</th>
                                        <th className="px-6 py-3 text-right font-semibold">Margin rate</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {[...trend].reverse().slice(0, 10).map((point) => (
                                        <tr key={point.dateKey} className="border-t border-border/70 hover:bg-accent">
                                            <td className="px-6 py-3.5 text-300 font-semibold">
                                                {formatDateKey(point.dateKey)}
                                            </td>
                                            <td className="px-6 py-3.5 text-right font-numeric text-300">
                                                {formatCurrency(point.netSales)}
                                            </td>
                                            <td className="px-6 py-3.5 text-right font-numeric text-300">
                                                {formatCurrency(point.grossMargin)}
                                            </td>
                                            <td className="px-6 py-3.5 text-right font-numeric text-300">
                                                {formatNumber(point.unitsSold)}
                                            </td>
                                            <td className="px-6 py-3.5 text-right font-numeric text-300 font-semibold text-success">
                                                {point.netSales
                                                    ? `${((point.grossMargin / point.netSales) * 100).toFixed(1)}%`
                                                    : "—"}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </section>
                )}
            </div>
        </main>
    );
}
