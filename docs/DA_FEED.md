# Department of Agriculture price feed

The dashboard imports daily prices from the DA's [Price Monitoring page](https://www.da.gov.ph/price-monitoring/). The page publishes PDF reports rather than a browser-readable price API, so the site uses a scheduled Python job to download and extract the report data into `data/da-live-feed.json`.

## What the dashboard shows

- The source is the DA Agribusiness and Marketing Assistance Service's *Prevailing Retail Price of Selected Agri-fishery Commodities per Market* report.
- This report's per-market tables are for NCR, so the official feed currently offers Metro Manila only. Other region choices appear only when using the illustrative demo data.
- The Metro Manila values are unweighted averages of the available prices reported by individual NCR markets. The number of available market observations can vary by item and date.
- The feed keeps up to 90 days of observations. The model requires at least 14 report dates for the selected commodity and market area.
- Reports are published by DA on its own schedule. The site refreshes the generated feed once daily; it is not a real-time market stream.
- Forecasts are experimental estimates from the site's baseline model, not forecasts issued or endorsed by DA.

## Run a refresh locally

From the project root:

```powershell
python -m pip install -r requirements.txt
python scripts/update_da_feed.py
python -m http.server 8000 --bind 127.0.0.1
```

Open `http://127.0.0.1:8000/`. The page must be served over HTTP for its browser `fetch()` request to load the JSON file.

## Enable automatic updates after publishing

The workflow in `.github/workflows/update-da-feed.yml` runs daily and can also be started manually from the repository's **Actions** tab. It commits `data/da-live-feed.json` only when new or changed observations are found, then deploys the static site and feed. For this to work, enable GitHub Actions, allow the workflow token to write repository contents, and set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**.

If the DA endpoint times out or extraction fails because the report layout changed, the workflow reports the refresh failure and still deploys the last committed feed. It does not replace the feed with partial data.
