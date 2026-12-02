# Retail Merchandising Demo

One reusable starter for **Power BI and a Fabric app over the same semantic model**.
Packaged for team demos, enablement, and prototypes by Pooja Chadha.

**Repository access:** this repository is public. Anyone can clone the demo; running it
requires your own Fabric workspace and the permissions listed below. No repository
permissions are changed by the setup scripts.

```text
Synthetic CSV data -> Fabric Lakehouse (13 Delta tables)
                           |
                   Shared Direct Lake model
                       /           \
             Power BI report     Fabric app
```

## What's included

- **Power BI:** Vendor Details - Weekly Availability and Item Level Details - State Sales.
- **Fabric app:** Retail Overview and In-Store experiences, with semantic-model queries.
- **One shared semantic model:** 13 tables, 16 relationships, and 17 measures in editable TMDL.
- **Share-safe sample data:** 65,215 entirely fictional rows, 50 US stores, 18 products, and six supply partners.
- **Three recipient-run notebooks:** load Delta tables, create the model, and validate model row counts.
- Portable configuration, a new-report publishing helper, and offline/CI checks.

The sample uses Retail branding throughout. It contains **no real retail transactions,
customer data, employee accounts, source workspace connections, or authentication tokens**.
Geographic names are public US state/capital names; stores and email aliases are fictional.

This package does not clone unrelated tenant monitoring, agents, UDFs, or reports using
other semantic models. The Fabric app builds on Microsoft's MIT-licensed app template;
the original license and copyright notices are retained.

## Prerequisites

- Your own Microsoft Fabric workspace on an active Fabric capacity, with permission to
  create Lakehouses, notebooks, semantic models, reports, and (where available) Fabric apps.
- A **schema-enabled Lakehouse** in that same workspace, attached as each notebook's default.
  The model expects `dbo` tables and Direct Lake on OneLake.
- Permission to read the Lakehouse and Build permission on the semantic model.
- Python 3.10+ and Git locally. For the app/report tools: **Node.js 24+**, npm, and Azure CLI.
- Fabric Apps/Rayfin availability and the required app/delegated-query permissions in your tenant.
  Availability and SDK access may vary by tenant or preview enrollment.
- For notebook 03, the Power BI **Dataset Execute Queries REST API** tenant setting must be
  enabled for your user. This package never changes tenant settings.

This is **not** a standalone offline Import-mode PBIX. The included PBIP/TMDL source
requires the recipient's Fabric Lakehouse/model configuration.

## Setup in your own environment

### 1. Clone once

Clone the public repository; no GitHub sign-in is required to download it.

```powershell
git clone https://github.com/pooja109/retail-merch-demo.git
Set-Location retail-merch-demo
```

Keep both front ends in this clone; do not create a second model for the app.
Prepare the notebook input bundle locally:

```powershell
python scripts\create_setup_bundle.py
```

### 2. Create and load your Lakehouse

Create a new, empty, **schema-enabled** Lakehouse in your workspace. Import the three
files from [notebooks](notebooks/) into Fabric and attach this Lakehouse as the default
on all three.

In that Lakehouse, create `Files/retail-demo` and upload the generated
`retail-setup-bundle.zip` there. The notebooks read this local Lakehouse bundle by
default, so **no GitHub password or token is needed in Fabric**.

Run [01_Load_Retail_Sample_Data.ipynb](notebooks/01_Load_Retail_Sample_Data.ipynb).
Review the printed workspace/Lakehouse IDs, set `CONFIRM_EMPTY_DEMO_LAKEHOUSE = True`,
and run the remaining cells. The notebook verifies CSV hashes, types, and counts before
creating tables. It refuses to overwrite an existing demo table.

For repeatable runs, use a bundle generated from the same commit of your clone on all
three notebooks. To download directly from this public repository instead, set
`SOURCE_BUNDLE_PATH = ""` and replace `main` in `BASE_URL` with the same pinned commit
in all three notebooks. Never paste an access token into a notebook or commit one into
the repository.

### 3. Create and validate the shared model

Run [02_Create_Shared_Semantic_Model.ipynb](notebooks/02_Create_Shared_Semantic_Model.ipynb).
It creates a **new** model bound to your workspace and Lakehouse and prints three IDs.
Existing same-named models are not overwritten or deleted. If a create was accepted but
timed out, inspect the printed operation and workspace before retrying.

Open the model in Fabric and configure its OneLake connection credentials/permissions
if requested. Complete an initial refresh/framing in the service if necessary.
Credential errors require fixing that connection, not repeatedly creating models.

Set `SEMANTIC_MODEL_ID` in
[03_Validate_Shared_Model.ipynb](notebooks/03_Validate_Shared_Model.ipynb) to the printed
model ID and run it. It checks all thirteen table counts and positive Net Sales using
a read-only DAX query.

### 4. Configure your clone

Replace the example IDs with the three IDs printed by notebook 02:

```powershell
python scripts\configure_demo.py --workspace "<your-workspace-id>" --lakehouse "<your-lakehouse-id>" --model "<your-model-id>"
```

This changes **only your local copy**: the model's OneLake source, the app's semantic-model
connector, and an ignored local configuration file. It does not deploy anything.
Do not commit recipient connection IDs back into this public starter.

### 5. Publish the Power BI report

```powershell
npm install -g @microsoft/powerbi-report-authoring-cli
az login
python scripts\publish_report.py --workspace "<your-workspace-id>" --model "<your-model-id>"
```

The helper uses the official report CLI `pack` command, binds a temporary report copy
to **your existing shared model**, creates one new report, polls its operation, and
verifies that report exists. It never overwrites a same-named report.
It does not publish a second model.

Editable report/model source is also available through
[RetailVendorDetails.pbip](powerbi/RetailVendorDetails.pbip). Do not use a Desktop
publish flow that accidentally creates a duplicate model.

### 6. Run/deploy the Fabric app

```powershell
Set-Location app
npm ci
npx rayfin --help
npx rayfin up --workspace-uri "https://app.fabric.microsoft.com/groups/<your-workspace-id>/list"
npm run dev
```

Follow Rayfin's interactive sign-in/provisioning prompts for **your** workspace.
`npm run dev` uses the CLI's `predev` environment setup and starts Vite.
Do not copy another user's `.env.local` or Rayfin deployment state.
The existing connector name `retailmerchandizing` is retained to preserve generated
types and query bindings; its workspace and model IDs are configured in step 4.

For source-only build/test checks, without deployment:

```powershell
npm run build --ignore-scripts
npm test
```

The app's [rayfin configuration](app/rayfin/rayfin.yml) intentionally starts with
recipient placeholders. Its queries run against the same model used by the report;
there is no embedded production data or automatic fake-live-data fallback.

## Data and dates

[data/retail-sample-data.zip](data/retail-sample-data.zip) contains thirteen CSVs.
[data/manifest.json](data/manifest.json) records row counts and SHA-256 checksums.
[assets/schema.json](assets/schema.json) defines the exact columns/types.

The calendar covers 2026; sales cover **July 1-October 31, 2026**. The report's initial
July 6-October 5 range is inside that data. Use those dates when demonstrating visuals.
Time-relative app filters may need a matching historical date selection.
The example `security_store_access` aliases do not grant any real user access.
Configure real access policies through your own organization's normal administration.

Regenerate the deterministic sample with:

```powershell
python scripts\generate_sample_data.py
```

## Validation and known limitations

```powershell
python scripts\validate_package.py
```

Run this on an **unconfigured** checkout. It checks archive/file integrity, all table
schemas/counts, sixteen foreign keys, sales arithmetic, stock consistency, notebook
Python syntax, JSON, shared bindings, portable placeholders, and publication hygiene.
The checkout's root `.git` metadata is excluded from publication checks.
The GitHub workflow separately installs, typechecks/builds, and unit-tests the app.

**Publication check status:** offline package/data checks, mocked execution of all three
notebooks, recipient-clone configuration checks, and official Power BI report schema
validation passed in the source package. Its first GitHub Actions attempt was blocked before any steps ran:
**hosted runners are disabled by enterprise policy**. Consequently, a fresh standalone
app dependency install, typecheck/build, and unit-test run are **not yet verified**.
An enterprise administrator must authorize suitable runners, or a recipient can run
the documented build/test commands in their own approved development environment.
Those source-enterprise restrictions do not establish runner availability for this public
copy; consult this repository's Actions results. This starter does not modify runner or
enterprise policies.

**No recipient Fabric deployment is performed by CI.** Packaging does not change the
source author's live workspace, reports, semantic model, tenant settings, or original
app projects. The new synthetic-data deployment path must still be verified in the
recipient's tenant by running the notebooks and checking both front ends.

The report uses **Azure Maps**. A blank map can reflect recipient tenant settings,
cross-geography processing policies, browser WebGL support, or blocked
`atlas.microsoft.com` access. Maps rendering is not certified by the offline checks.
Do not weaken organizational policies to make a demo render.

If a table load fails partway, some new tables may remain. The notebook deliberately
does not delete or overwrite them; use a fresh empty demo Lakehouse or resolve the
partial load explicitly. If a model/report creation is accepted, inspect the operation
before rerunning to avoid duplicates.

## Repository layout

| Folder | Purpose |
|---|---|
| [powerbi](powerbi/) | Shared semantic model and two-page PBIR report |
| [app](app/) | Retail Fabric app source and connector |
| [data](data/) | Synthetic sample ZIP and provenance/count/hash manifest |
| [notebooks](notebooks/) | Recipient-run data/model/validation setup |
| [scripts](scripts/) | Generate, configure, validate, and publish helpers |
| [assets](assets/) | Schema and semantic-model part manifest |

## License

[MIT](LICENSE). See also the retained [app license](app/LICENSE).
Contributions and feedback are welcome. This is a demo starter, not a production
security, governance, or performance certification.
