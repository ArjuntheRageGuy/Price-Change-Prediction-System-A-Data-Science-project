# Historical price CSV format

The upload accepts a CSV with a header row and these columns:

- `date` — observation date
- `commodity` — exact item name
- `price` — positive numeric price; `average_price` and `daily_average_php` are also accepted. Alternatively, provide `price_low` and `price_high`.
- `region` — optional market/region; `market_area` is also accepted
- `unit`, `category`, and `source` — optional descriptive fields

Rows without a valid date, commodity, or positive price are skipped. Duplicate rows for the same item, region, and date are averaged for modeling.

A forecast requires at least 14 unique dates for the same commodity and, when provided, the same region. A file containing one date is displayed as a price-guide snapshot instead of being treated as history.
