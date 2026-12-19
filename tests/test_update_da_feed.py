import unittest
from datetime import date
from unittest.mock import patch

from scripts import update_da_feed


class FakePage:
    def __init__(self, text):
        self.text = text

    def extract_text(self, extraction_mode=None):
        return self.text


class FakeReader:
    def __init__(self, pages):
        self.pages = pages


class ParseReportTests(unittest.TestCase):
    def test_averages_market_prices_and_preserves_units(self):
        report_date = date(2026, 12, 18)
        pages = []
        for page_index, commodities in enumerate(update_da_feed.PAGE_COMMODITIES):
            lines = []
            if page_index == 0:
                lines.append("Friday, December 18, 2026")
            for market_index in range(25):
                values = []
                for commodity_index, _ in enumerate(commodities):
                    if page_index == 0 and commodity_index == 0 and market_index == 0:
                        values.append("NOT AVAILABLE")
                    else:
                        values.append(f"{commodity_index + market_index + 1:.2f}")
                lines.append(f"Market {market_index + 1}  " + "  ".join(values))
            pages.append(FakePage("\n".join(lines)))

        with patch.object(update_da_feed, "PdfReader", return_value=FakeReader(pages)):
            parsed = update_da_feed.parse_report(
                b"pdf", report_date, "https://www.da.gov.ph/wp-content/uploads/sample.pdf"
            )

        observations = {record["commodity"]: record for record in parsed["records"]}
        first_commodity = update_da_feed.PAGE_COMMODITIES[0][0]
        self.assertEqual(len(parsed["records"]), 28)
        self.assertEqual(observations[first_commodity]["market_count"], 24)
        self.assertEqual(observations[first_commodity]["price"], 13.5)
        self.assertEqual(observations["Egg (Medium)"]["unit"], "piece")
        self.assertEqual(parsed["report"]["market_count"], 25)

    def test_rejects_report_with_wrong_published_date(self):
        pages = [FakePage("Monday, December 17, 2026")] * 3
        with patch.object(update_da_feed, "PdfReader", return_value=FakeReader(pages)):
            with self.assertRaisesRegex(ValueError, "expected date 2026-12-18"):
                update_da_feed.parse_report(
                    b"pdf", date(2026, 12, 18), "https://www.da.gov.ph/report.pdf"
                )


if __name__ == "__main__":
    unittest.main()
