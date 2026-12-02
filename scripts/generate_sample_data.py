"""Generate deterministic, entirely fictional data for the shared Retail model."""

import csv
import hashlib
import io
import json
import random
import zipfile
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = json.loads((ROOT / "assets" / "schema.json").read_text())


def date_key(value):
    return int(value.strftime("%Y%m%d"))


def generate():
    rng = random.Random(20261027)
    tables = {name: [] for name in SCHEMA}

    def add(table, *values):
        names = [column["name"] for column in SCHEMA[table]]
        if len(values) != len(names):
            raise ValueError(f"{table}: expected {len(names)} columns, got {len(values)}")
        tables[table].append(dict(zip(names, values)))

    states = (
        "Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|"
        "Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|"
        "Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|"
        "Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|"
        "North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|"
        "South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|"
        "Wisconsin|Wyoming"
    ).split("|")
    capitals = (
        "Montgomery|Juneau|Phoenix|Little Rock|Sacramento|Denver|Hartford|Dover|"
        "Tallahassee|Atlanta|Honolulu|Boise|Springfield|Indianapolis|Des Moines|"
        "Topeka|Frankfort|Baton Rouge|Augusta|Annapolis|Boston|Lansing|Saint Paul|"
        "Jackson|Jefferson City|Helena|Lincoln|Carson City|Concord|Trenton|Santa Fe|"
        "Albany|Raleigh|Bismarck|Columbus|Oklahoma City|Salem|Harrisburg|Providence|"
        "Columbia|Pierre|Nashville|Austin|Salt Lake City|Montpelier|Richmond|Olympia|"
        "Charleston|Madison|Cheyenne"
    ).split("|")
    for key in range(1, 5):
        add("dim_region", key, f"R{key}", f"Retail Region {key}",
            f"Retail Market {key}", "Mixed")
        add("security_store_access", f"demo.region{key}@example.com",
            f"Retail Region {key}", "Viewer")
    for key, (state, city) in enumerate(zip(states, capitals), 1):
        region = (key - 1) % 4 + 1
        group = f"Retail Region {region}"
        add("dim_property", key, f"PROP-{key:03}", region,
            f"Retail Property {key:03}", "Neighborhood", 12000 + key * 100,
            "2020-01-01", "Demo Wave 1", group)
        add("dim_store", key, f"RET-{key:03}", key, region,
            f"Retail {city} {key:03}", state, city, "Neighborhood", "Open",
            "2020-01-01", f"manager{key:03}@example.com", group)
    for key in range(1, 7):
        add("dim_vendor", key, f"V{key:03}", f"Retail Supply Partner {key}",
            "Strategic" if key < 4 else "Standard", 30)
    categories = ("Health & Wellness", "Personal Care", "Household")
    items = ("Vitamins", "First Aid", "Body Wash", "Shampoo", "Paper Towels", "Cleaner")
    for key in range(1, 19):
        price = round(3.0 + key * 1.15, 2)
        add("dim_product", key, f"RET-SKU-{key:04}", f"Retail {items[(key-1)%6]} {key:02}",
            categories[((key-1) % 6) // 2], items[(key-1) % 6],
            f"Retail Brand {(key-1)%3+1}", (key-1) % 6 + 1, "1 pack",
            round(price * 0.58, 2), price, key % 3 == 0, True)
        add("fact_promotions", key, f"PROMO-{key:03}", key,
            f"Retail Autumn Offer {key}", "2026-07-01", "2026-10-31",
            10, "In-Store", "Retail Demo Fund")
    start = date(2026, 1, 1)
    for offset in range(365):
        day = start + timedelta(days=offset)
        add("dim_calendar", date_key(day), day.isoformat(), day.year, day.month,
            day.strftime("%B"), day.isocalendar().week, day.strftime("%A"),
            day.weekday() > 4, "FY2026", f"Q{(day.month-1)//3+1}")
    monthly = defaultdict(lambda: [0.0, 0, 0.0])
    for offset in range(123):
        day = date(2026, 7, 1) + timedelta(days=offset)
        for store in tables["dim_store"]:
            key = store["store_key"]
            transactions = 0
            for slot in range(6):
                product = tables["dim_product"][(offset + key + slot * 3) % 18]
                units = rng.randint(2, 22)
                gross = round(units * product["list_price"], 2)
                promotion = product["product_key"]
                discount = round(gross * 0.10, 2)
                net = round(gross - discount, 2)
                cost = round(units * product["standard_cost"], 2)
                margin = round(net - cost, 2)
                add("fact_sales_daily", f"S-{date_key(day)}-{key:03}-{slot}",
                    date_key(day), key, product["product_key"], promotion,
                    "Retail Synthetic POS", units, gross, discount, net, cost, margin,
                    rng.choice((0, 0, 0, 1)), "retail-synthetic-v1")
                bucket = monthly[(day.replace(day=1), key)]
                bucket[0] += net
                bucket[1] += units
                bucket[2] += margin
                transactions += max(1, units // 3)
            add("fact_store_visits_daily", date_key(day), key,
                transactions * 3, transactions, round(rng.uniform(0.5, 5), 2),
                transactions // 4)
            add("fact_merchandising_compliance", date_key(day), key,
                round(rng.uniform(0.80, 1), 4), round(rng.uniform(0.75, 1), 4),
                round(rng.uniform(0.95, 1), 4), rng.random() > 0.1, rng.randint(0, 4))
            if day.weekday() == 0:
                for product in tables["dim_product"]:
                    units = 0 if rng.random() < 0.12 else rng.randint(4, 90)
                    add("fact_inventory_weekly", date_key(day), key,
                        product["product_key"], units, rng.randint(0, 40), 15,
                        round(units / 5, 2), units == 0,
                        round(units * product["standard_cost"], 2))
    for (month, store), (sales, units, margin) in sorted(monthly.items()):
        sales = round(sales, 2)
        plan = round(sales * 1.03, 2)
        add("fact_kpi_scorecard_monthly", f"KPI-{month:%Y%m}-{store:03}",
            date_key(month), store, sales, plan, round((sales-plan)/plan, 5),
            units, round(margin/sales, 5), 4.5, 0.12, 0.94, 0.08, "Retail Demo")
    return tables


def write_data():
    tables = generate()
    destination = ROOT / "data"
    destination.mkdir(exist_ok=True)
    manifest = {
        "description": "Entirely synthetic Retail demonstration data; not actual customer or company data.",
        "seed": 20261027,
        "sales_date_range": ["2026-07-01", "2026-10-31"],
        "tables": {},
    }
    archive_path = destination / "retail-sample-data.zip"
    with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for table, rows in tables.items():
            stream = io.StringIO(newline="")
            writer = csv.DictWriter(stream, fieldnames=[c["name"] for c in SCHEMA[table]],
                                    lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
            content = stream.getvalue().encode()
            filename = f"{table}.csv"
            entry = zipfile.ZipInfo(filename, date_time=(2026, 10, 27, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(entry, content)
            manifest["tables"][table] = {
                "file": filename, "rows": len(rows),
                "sha256": hashlib.sha256(content).hexdigest(),
            }
    manifest["archive_sha256"] = hashlib.sha256(archive_path.read_bytes()).hexdigest()
    (destination / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"Generated {len(tables)} tables / {sum(map(len, tables.values())):,} fictional rows.")


if __name__ == "__main__":
    write_data()
