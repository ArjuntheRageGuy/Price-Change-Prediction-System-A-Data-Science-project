# Presyo — Market Price Outlook

A static, browser-based Philippine market price dashboard with CSV history upload, forecasting, and model evaluation. The website has no JavaScript package installation or build step. The optional DA-feed updater uses the Python dependency in `requirements.txt`.

## Run locally

From the project root, run:

```powershell
python -m http.server 8000 --bind 127.0.0.1
```

Open `http://127.0.0.1:8000/` in a browser and keep the terminal running. Press `Ctrl+C` to stop the server.

## Project structure

```text
data/       Sample and synchronized DA price data
docs/       CSV format and feed notes
models/     Forecasting implementation
reports/    Place for saved analysis artifacts
scripts/    DA report download and extraction
src/        Page styles and interface behavior
.github/    Scheduled DA feed update workflow
index.html  Static site entry point
```

The dashboard loads `data/da-live-feed.json`, generated from the latest Department of Agriculture Daily Retail Price Range reports. The source publishes dated PDFs rather than a browser-readable API, so the feed is refreshed daily by GitHub Actions. If the feed file is missing or cannot be read, the site labels the illustrative demo values instead of presenting them as official prices.

## Publish on GitHub Pages

1. Publish this project to a GitHub repository. Make it public if you want anyone to view both the source and the website.
2. In the repository, open **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.
3. Open **Actions → Update DA price feed → Run workflow** to start the first feed update and website deployment. Later updates run daily automatically.
4. Once the workflow succeeds, open **Settings → Pages** to find the public website URL. It is usually `https://<username>.github.io/<repository>/`.

The workflow packages only the files needed by the site before deployment. See [docs/DA_FEED.md](docs/DA_FEED.md) for feed setup and data details.

The feed contains the daily unweighted average of available NCR market observations for each commodity. It is not a real-time quote, and forecasts are experimental model estimates, not DA forecasts.

## Testing if the "Upload CSV" thing works
You download one of the CSV files in the "data" folder and see if something happens, where there's a line for the price range with a midpoint in it, or a line graph if using a CSV file that follows the template that's given in the site when clicking "CSV template" in there.

## The functional site in question based on all of these
https://arjuntherageguy.github.io/Price-Change-Prediction-System-A-Data-Science-project/
