"""Create a NEW report in a recipient workspace using the official PBIR packer."""

import argparse
import json
import shutil
import subprocess
import tempfile
import time
import uuid
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
API = "https://api.fabric.microsoft.com/v1/"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", type=uuid.UUID, required=True)
    parser.add_argument("--model", type=uuid.UUID, required=True)
    parser.add_argument("--name", default="Retail Merchandising - Vendor and Item Details")
    args = parser.parse_args()
    az = shutil.which("az")
    packer = shutil.which("powerbi-report-author")
    if not az or not packer:
        raise RuntimeError("Install Azure CLI and @microsoft/powerbi-report-authoring-cli, then run az login. Node.js 24+ is required.")
    token = subprocess.run(
        [az, "account", "get-access-token", "--resource", "https://api.fabric.microsoft.com",
         "--query", "accessToken", "--output", "tsv"],
        check=True, capture_output=True, text=True,
    ).stdout.strip()
    if not token:
        raise RuntimeError("Azure CLI did not return a Fabric access token.")

    def request(method, path, body=None):
        req = Request(API + path, method=method, headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json",
            "x-ms-fabric-skill": "powerbi-report-cli",
        }, data=None if body is None else json.dumps(body).encode())
        try:
            with urlopen(req, timeout=120) as response:
                content = response.read()
                return response.status, dict(response.headers), json.loads(content) if content else None
        except HTTPError as exc:
            raise RuntimeError(f"Fabric HTTP {exc.code}: {exc.read().decode()}") from exc

    request("GET", f"workspaces/{args.workspace}/semanticModels/{args.model}")
    next_path = f"workspaces/{args.workspace}/items?type=Report"
    while next_path:
        _, _, listing = request("GET", next_path)
        if any(item["displayName"] == args.name for item in listing["value"]):
            raise RuntimeError(f"Report {args.name!r} already exists. Refusing to overwrite; choose a different --name.")
        continuation = listing.get("continuationUri")
        next_path = continuation.removeprefix(API) if continuation else None
    with tempfile.TemporaryDirectory(prefix="retail-report-") as directory:
        report = Path(directory) / "RetailVendorDetails.Report"
        shutil.copytree(ROOT / "powerbi" / report.name, report,
                        ignore=shutil.ignore_patterns(".pbi"))
        (report / "definition.pbir").write_text(json.dumps({
            "version": "4.0",
            "datasetReference": {"byConnection": {"connectionString": f"semanticmodelid={args.model}"}},
        }))
        packed = subprocess.run(
            [packer, "pack", str(report), "--mode", "create", "--display-name", args.name, "--raw"],
            check=True, capture_output=True, text=True,
        )
        payload = json.loads(packed.stdout)
    status, headers, result = request("POST", f"workspaces/{args.workspace}/reports", payload)
    if status == 202:
        operation = next((v for k, v in headers.items() if k.lower() == "x-ms-operation-id"), None)
        if not operation:
            raise RuntimeError("Create was accepted without an operation ID. Inspect the workspace before retrying.")
        print("Accepted report operation:", operation)
        deadline = time.monotonic() + 900
        while time.monotonic() < deadline:
            time.sleep(20)
            _, _, progress = request("GET", f"operations/{operation}")
            if progress["status"] == "Succeeded":
                result = request("GET", f"operations/{operation}/result")[2]
                break
            if progress["status"] in ("Failed", "Cancelled"):
                raise RuntimeError(json.dumps(progress))
        else:
            raise TimeoutError(f"Inspect operation {operation} before retrying. No duplicate create was submitted.")
    if not result or "id" not in result:
        raise RuntimeError(f"Report creation did not return an ID: {result}")
    report_id = str(uuid.UUID(result["id"]))
    request("GET", f"workspaces/{args.workspace}/reports/{report_id}")
    print(f"Created and verified report: https://app.powerbi.com/groups/{args.workspace}/reports/{report_id}")
    print("Open both report pages in the service to verify visuals, filters, and Azure Maps in your tenant.")


if __name__ == "__main__":
    main()
