"""Configure this recipient's clone; never uploads, deploys, or stores tokens."""

import argparse
import json
import re
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("workspace", "lakehouse", "model"):
        parser.add_argument(f"--{name}", type=uuid.UUID, required=True)
    args = parser.parse_args()
    values = {
        "WORKSPACE_ID": str(args.workspace),
        "LAKEHOUSE_ID": str(args.lakehouse),
        "SEMANTIC_MODEL_ID": str(args.model),
    }
    config = ROOT / "app" / "rayfin" / "rayfin.yml"
    text = config.read_text()
    text = re.sub(r'workspaceId: .*', f'workspaceId: "{args.workspace}"', text)
    text = re.sub(r'itemId: .*', f'itemId: "{args.model}"', text)
    config.write_text(text)
    expression = (
        ROOT / "powerbi" / "RetailMerchandising.SemanticModel" /
        "definition" / "expressions.tmdl"
    )
    text = expression.read_text()
    text = re.sub(
        r'https://onelake\.dfs\.fabric\.microsoft\.com/[^"\s]+',
        f"https://onelake.dfs.fabric.microsoft.com/{args.workspace}/{args.lakehouse}",
        text,
    )
    expression.write_text(text)
    for key, value in values.items():
        if not value:
            raise ValueError(f"Missing {key}")
    output = ROOT / ".retail-config.json"
    output.write_text(json.dumps({
        "workspace_id": str(args.workspace), "lakehouse_id": str(args.lakehouse),
        "semantic_model_id": str(args.model),
    }, indent=2) + "\n")
    print("Configured your local clone. No service changes were made.")


if __name__ == "__main__":
    main()
