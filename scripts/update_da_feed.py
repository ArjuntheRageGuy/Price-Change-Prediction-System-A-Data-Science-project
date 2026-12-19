import calendar
import json
import re
import statistics
import sys
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from io import BytesIO
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urlparse
from urllib.request import Request, urlopen

from pypdf import PdfReader


ROOT = Path(__file__).resolve().parents[1]
FEED_PATH = ROOT / "data" / "da-live-feed.json"
DA_PAGE_API = (
    "https://www.da.gov.ph/wp-json/wp/v2/pages"
    "?slug=price-monitoring&_fields=content"
)
DA_PAGE_URL = "https://www.da.gov.ph/price-monitoring/"
SOURCE_NAME = "DA Agribusiness and Marketing Assistance Service"
REGION = "Metro Manila"
HISTORY_DAYS = 14
MAX_LOOKBACK_DAYS = 45
RETENTION_DAYS = 90
USER_AGENT = "PresyoPriceMonitor/1.0 (scheduled public-data sync)"

PAGE_COMMODITIES = (
    (
        "Premium Rice (Imported)",
        "Well-milled Rice (Imported)",
        "Premium Rice (Local)",
        "Well-milled Rice (Local)",
        "Regular Milled (Local)",
        "Bangus",
        "Tilapia",
        "Galunggong (Local)",
        "Egg (Medium)",
        "Ampalaya",
    ),
    (
        "Eggplant",
        "Tomato",
        "Cabbage",
        "Carrots (Local)",
        "Chayote",
        "Pechay Baguio",
        "White Potato (Local)",
        "Red Onion (Local)",
        "White Onion (Local)",
    ),
    (
        "Chili (Green)",
        "Red Chili (Local)",
        "Calamansi",
        "Sugar (Refined)",
        "Fresh Pork (Kasim) (Local)",
        "Fresh Pork (Kasim) (Imported)",
        "Fresh Pork Liempo (Local)",
        "Fresh Pork Liempo (Imported)",
        "Fresh Whole Chicken",
    ),
)
PRICE_PATTERN = re.compile(r"\d+(?:,\d{3})*(?:\.\d{2})?")
REPORT_DATE_PATTERN = re.compile(
    r"Price-Monitoring-([A-Za-z]+)-(\d{1,2})-(\d{4})\.pdf$",
    re.IGNORECASE,
)


class ReportLinkParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() != "a":
            return
        href = dict(attrs).get("href", "")
        if "Price-Monitoring-" in href and href.lower().endswith(".pdf"):
            self.links.append(href)


def request_bytes(url):
    request = Request(url, headers={"User-Agent": USER_AGENT})
    with urlopen(request, timeout=60) as response:
        return response.read()


def discover_reports():
    payload = json.loads(request_bytes(DA_PAGE_API).decode("utf-8"))
    if not payload or not payload[0].get("content", {}).get("rendered"):
        raise RuntimeError("The DA price-monitoring page returned no report listing.")

    parser = ReportLinkParser()
    parser.feed(payload[0]["content"]["rendered"])
    reports = {}
    for link in parser.links:
        url = unquote(link)
        filename = Path(urlparse(url).path).name
        match = REPORT_DATE_PATTERN.search(filename)
        if not match:
            continue
        try:
            report_date = datetime.strptime(
                "-".join(match.groups()), "%B-%d-%Y"
            ).date()
        except ValueError:
            continue
        reports[report_date] = url
    if not reports:
        raise RuntimeError(
            "Could not find a Daily Retail Price Range PDF on the DA page."
        )
    return reports


def report_url(report_date):
    month = calendar.month_name[report_date.month]
    return (
        "https://www.da.gov.ph/wp-content/uploads/"
        f"{report_date:%Y/%m}/Price-Monitoring-{month}-"
        f"{report_date.day}-{report_date.year}.pdf"
    )


def parse_report(pdf_bytes, report_date, source_url):
    reader = PdfReader(BytesIO(pdf_bytes))
    if len(reader.pages) < len(PAGE_COMMODITIES):
        raise ValueError(f"{source_url} has fewer than three market-data pages.")

    month = calendar.month_name[report_date.month]
    expected_dates = (
        f"{month} {report_date.day}, {report_date.year}",
        f"{report_date.day} {month} {report_date.year}",
    )
    first_page = reader.pages[0].extract_text(extraction_mode="layout") or ""
    if not any(expected_date in first_page for expected_date in expected_dates):
        raise ValueError(
            f"{source_url} does not contain the expected date "
            f"{report_date.isoformat()}."
        )

    prices = defaultdict(list)
    market_sets = []
    for page_index, commodities in enumerate(PAGE_COMMODITIES):
        text = reader.pages[page_index].extract_text(extraction_mode="layout") or ""
        markets = set()
        for line in text.splitlines():
            cells = re.split(r"\s{2,}", line.strip())
            if len(cells) != len(commodities) + 1 or not cells[0]:
                continue
            values = cells[1:]
            if not all(
                value == "NOT AVAILABLE" or PRICE_PATTERN.fullmatch(value)
                for value in values
            ):
                continue
            market = cells[0].strip()
            markets.add(market)
            for commodity, value in zip(commodities, values):
                if value == "NOT AVAILABLE":
                    continue
                price = float(value.replace(",", ""))
                if price > 0:
                    prices[commodity].append(price)
        if len(markets) < 15:
            raise ValueError(
                f"Page {page_index + 1} of {source_url} yielded only "
                f"{len(markets)} market rows; expected at least 15."
            )
        market_sets.append(markets)

    records = []
    for commodity, observations in prices.items():
        unit = "piece" if commodity == "Egg (Medium)" else "kg"
        records.append(
            {
                "date": report_date.isoformat(),
                "commodity": commodity,
                "price": round(statistics.mean(observations), 2),
                "unit": unit,
                "region": REGION,
                "market_count": len(observations),
            }
        )
    if len(records) < 20:
        raise ValueError(
            f"{source_url} yielded only {len(records)} commodities; "
            "the report layout may have changed."
        )

    return {
        "records": records,
        "report": {
            "date": report_date.isoformat(),
            "url": source_url,
            "market_count": min(map(len, market_sets)),
            "commodity_count": len(records),
        },
    }


def fetch_report(report_date, source_url):
    try:
        pdf_bytes = request_bytes(source_url)
    except HTTPError as error:
        if error.code in (404, 410):
            return None
        raise
    except URLError:
        raise
    return parse_report(pdf_bytes, report_date, source_url)


def load_existing_feed():
    if not FEED_PATH.exists():
        return None
    with FEED_PATH.open(encoding="utf-8") as file:
        feed = json.load(file)
    if feed.get("schema_version") != 1:
        raise ValueError(f"Unsupported DA feed schema in {FEED_PATH}.")
    return feed


def main():
    report_links = discover_reports()
    latest_date = max(report_links)
    existing = load_existing_feed()
    records_by_key = {}
    reports_by_date = {}

    if existing:
        for record in existing.get("records", []):
            records_by_key[(record["date"], record["commodity"])] = record
        for report in existing.get("reports", []):
            reports_by_date[report["date"]] = report
        last_stored_date = max(
            (date.fromisoformat(report_date) for report_date in reports_by_date),
            default=None,
        )
        if last_stored_date:
            dates_to_fetch = [
                latest_date - timedelta(days=offset)
                for offset in range((latest_date - last_stored_date).days + 1)
            ]
            dates_to_fetch = [
                report_date
                for report_date in dates_to_fetch
                if report_date > last_stored_date
            ]
            if latest_date <= last_stored_date:
                dates_to_fetch = [latest_date]
        else:
            dates_to_fetch = []
    else:
        dates_to_fetch = []
        current_date = latest_date
        while current_date >= latest_date - timedelta(days=MAX_LOOKBACK_DAYS - 1):
            dates_to_fetch.append(current_date)
            current_date -= timedelta(days=1)

    for report_date in dates_to_fetch:
        source_url = report_links.get(report_date, report_url(report_date))
        parsed = fetch_report(report_date, source_url)
        if parsed is None:
            continue
        for record in parsed["records"]:
            records_by_key[(record["date"], record["commodity"])] = record
        reports_by_date[report_date.isoformat()] = parsed["report"]
        print(
            f"Read DA report {report_date.isoformat()}: "
            f"{len(parsed['records'])} commodities"
        )
        if not existing and len(reports_by_date) >= HISTORY_DAYS:
            break

    if not reports_by_date:
        raise RuntimeError("No valid DA price reports were extracted.")

    cutoff_date = latest_date - timedelta(days=RETENTION_DAYS - 1)
    reports_by_date = {
        report_date: report
        for report_date, report in reports_by_date.items()
        if date.fromisoformat(report_date) >= cutoff_date
    }
    records_by_key = {
        key: record
        for key, record in records_by_key.items()
        if date.fromisoformat(record["date"]) >= cutoff_date
    }
    reports = sorted(reports_by_date.values(), key=lambda report: report["date"])
    records = sorted(
        records_by_key.values(),
        key=lambda record: (record["date"], record["commodity"]),
    )
    newest_report = reports[-1]
    updated_at = datetime.now(timezone.utc).isoformat(timespec="seconds").replace(
        "+00:00", "Z"
    )
    feed = {
        "schema_version": 1,
        "source": SOURCE_NAME,
        "source_page": DA_PAGE_URL,
        "source_date": newest_report["date"],
        "source_url": newest_report["url"],
        "updated_at": updated_at,
        "reports": reports,
        "records": records,
    }

    if existing:
        comparable_keys = ("source", "source_page", "source_date", "source_url", "reports", "records")
        unchanged = all(existing.get(key) == feed.get(key) for key in comparable_keys)
        if unchanged:
            print("DA feed is already up to date.")
            return

    FEED_PATH.parent.mkdir(parents=True, exist_ok=True)
    with FEED_PATH.open("w", encoding="utf-8", newline="\n") as file:
        json.dump(feed, file, ensure_ascii=False, indent=2)
        file.write("\n")
    print(
        f"Wrote {len(records)} daily price observations from "
        f"{len(reports)} DA reports to {FEED_PATH}."
    )
    if len(reports) < HISTORY_DAYS:
        print(
            f"Only {len(reports)} reports are available; forecasts need "
            f"{HISTORY_DAYS} dates per commodity."
        )


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"DA feed update failed: {error}", file=sys.stderr)
        raise
