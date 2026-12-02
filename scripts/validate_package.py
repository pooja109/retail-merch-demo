"""Offline checks for the unconfigured, publicly shareable Retail package."""

import ast
import csv
import hashlib
import io
import json
import math
import re
import zipfile
from datetime import datetime
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def validate():
    schema = json.loads((ROOT / "assets" / "schema.json").read_text())
    manifest = json.loads((ROOT / "data" / "manifest.json").read_text())
    require(len(schema) == 13 and schema.keys() == manifest["tables"].keys(), "Expected thirteen tables")
    archive_path = ROOT / "data" / "retail-sample-data.zip"
    require(hashlib.sha256(archive_path.read_bytes()).hexdigest() == manifest["archive_sha256"],
            "Archive checksum mismatch")
    tables = {}
    with zipfile.ZipFile(archive_path) as archive:
        require(archive.testzip() is None, "Corrupt ZIP")
        require(set(archive.namelist()) == {v["file"] for v in manifest["tables"].values()},
                "Unexpected ZIP entries")
        for table, columns in schema.items():
            spec = manifest["tables"][table]
            raw = archive.read(spec["file"])
            require(hashlib.sha256(raw).hexdigest() == spec["sha256"], f"{table}: CSV checksum")
            check_text(raw.decode(), spec["file"])
            reader = csv.DictReader(io.StringIO(raw.decode()))
            require(reader.fieldnames == [c["name"] for c in columns], f"{table}: CSV columns")
            rows = list(reader)
            require(len(rows) == spec["rows"], f"{table}: CSV count")
            for row in rows:
                for column in columns:
                    value, kind = row[column["name"]], column["type"]
                    if kind == "int64":
                        int(value)
                    elif kind == "double":
                        require(math.isfinite(float(value)), f"{table}: nonfinite number")
                    elif kind == "boolean":
                        require(value in ("True", "False"), f"{table}: invalid Boolean")
                    elif kind == "dateTime":
                        datetime.fromisoformat(value)
                    else:
                        require(kind == "string", f"{table}: unknown type {kind}")
            tables[table] = rows
    for table, rows in tables.items():
        if table.startswith("dim_"):
            key = schema[table][0]["name"]
            require(len({r[key] for r in rows}) == len(rows), f"{table}: duplicate key")
    relationship_text = (ROOT / "powerbi" / "RetailMerchandising.SemanticModel" /
                         "definition" / "relationships.tmdl").read_text()
    relationships = re.findall(
        r"fromColumn:\s+([\w]+)\.([\w]+)\s+toColumn:\s+([\w]+)\.([\w]+)",
        relationship_text,
    )
    require(len(relationships) == 16, f"Expected sixteen relationships; found {len(relationships)}")
    for child, child_key, parent, parent_key in relationships:
        parent_values = {row[parent_key] for row in tables[parent]}
        require(all(row[child_key] in parent_values for row in tables[child]),
                f"Foreign key failure: {child}.{child_key} -> {parent}.{parent_key}")
    for row in tables["fact_sales_daily"]:
        values = {k: Decimal(row[k]) for k in ("gross_sales_amount", "discount_amount", "net_sales_amount", "cost_amount", "gross_margin_amount")}
        require(values["net_sales_amount"] == values["gross_sales_amount"] - values["discount_amount"],
                "Sales arithmetic: net != gross - discount")
        require(values["gross_margin_amount"] == values["net_sales_amount"] - values["cost_amount"],
                "Sales arithmetic: margin != net - cost")
    inventory = tables["fact_inventory_weekly"]
    for row in inventory:
        require((int(row["on_hand_units"]) == 0) == (row["out_of_stock_flag"] == "True"),
                "Inventory stock flag mismatch")
    for path in ROOT.rglob("*"):
        if not path.is_file():
            continue
        relative = path.relative_to(ROOT)
        if relative.parts[0] == ".git":
            continue
        require(not set(relative.parts) & {".git", ".pbi", "node_modules", "dist", "__pycache__", ".playwright", ".agents"},
                f"Local state must not be published: {relative}")
        require(not path.name.startswith(".env") or path.name == ".env.example",
                f"Environment file must not be published: {relative}")
        require(path.name not in (".project.json", ".deployments.json", ".lockfile.json", ".retail-config.json"),
                f"Deployment state must not be published: {relative}")
        raw = path.read_bytes()
        if path.suffix not in (".png", ".zip", ".ico", ".jpg", ".jpeg", ".woff2"):
            text = raw.decode("utf-8-sig")
            check_text(text, str(relative))
            if path.suffix in (".json", ".pbir", ".pbism", ".pbip", ".ipynb"):
                document = json.loads(text)
                if path.suffix == ".ipynb":
                    require(document["nbformat"] == 4, f"{relative}: notebook version")
                    for cell in document["cells"]:
                        require(not cell.get("outputs"), f"{relative}: saved notebook outputs")
                        if cell["cell_type"] == "code":
                            ast.parse("".join(cell["source"]), filename=str(relative))
            elif path.suffix == ".py":
                ast.parse(text, filename=str(relative))
    for part in json.loads((ROOT / "assets" / "model-manifest.json").read_text()):
        require((ROOT / part).is_file(), f"Missing model part: {part}")
    report = ROOT / "powerbi" / "RetailVendorDetails.Report"
    binding = json.loads((report / "definition.pbir").read_text())
    require(binding["datasetReference"]["byPath"]["path"] == "../RetailMerchandising.SemanticModel",
            "Report must reference the shared model")
    expression = (ROOT / "powerbi" / "RetailMerchandising.SemanticModel" /
                  "definition" / "expressions.tmdl").read_text()
    require("{{WORKSPACE_ID}}/{{LAKEHOUSE_ID}}" in expression, "Model source must be portable")
    config = (ROOT / "app" / "rayfin" / "rayfin.yml").read_text()
    require("{{WORKSPACE_ID}}" in config and "{{SEMANTIC_MODEL_ID}}" in config,
            "App source must use recipient placeholders")
    total = sum(len(rows) for rows in tables.values())
    require(total == 65215, f"Unexpected total sample rows: {total}")
    print(f"PASS: 13 tables, {total:,} rows, 16 foreign keys, financial/stock consistency, "
          "checksums, JSON/Python/notebooks, shared bindings, and publication hygiene.")


def check_text(text, name):
    require(("wal" + "greens") not in text.lower(), f"Non-Retail branding in {name}")
    require(not re.search(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|"
                          r"\bgh[pousr]_[A-Za-z0-9]{20,}|"
                          r"\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}", text),
            f"Possible credential material in {name}")


if __name__ == "__main__":
    validate()
