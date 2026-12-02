"""Bundle setup inputs for recipient notebooks; no GitHub token is required in Fabric."""

import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    expression = (ROOT / "powerbi" / "RetailMerchandising.SemanticModel" /
                  "definition" / "expressions.tmdl").read_text()
    if "{{WORKSPACE_ID}}/{{LAKEHOUSE_ID}}" not in expression:
        raise RuntimeError("Create the setup bundle from an unconfigured checkout, before configure_demo.py. Do not bundle another workspace's model connection.")
    parts = json.loads((ROOT / "assets" / "model-manifest.json").read_text())
    paths = [
        "assets/schema.json", "assets/model-manifest.json",
        "data/manifest.json", "data/retail-sample-data.zip",
        *parts,
    ]
    output = ROOT / "retail-setup-bundle.zip"
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
        for path in paths:
            bundle.write(ROOT / path, path)
    print(f"Created {output}")
    print("Upload to Files/retail-demo in your own attached Lakehouse before running notebooks.")
    print("The bundle contains synthetic data and model metadata, not passwords or tokens.")


if __name__ == "__main__":
    main()
