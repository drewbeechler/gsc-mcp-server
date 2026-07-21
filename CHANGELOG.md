# Changelog

## Unreleased

Major capability upgrade driven by a real analysis session where wrapper
defaults and missing params blocked the work. The underlying GSC API was never
the limiter — these changes expose what it already supports.

### ⚠️ Breaking changes

- **Default `row_limit` raised from 100/25 to 1000** across all query tools. Max
  is now the GSC ceiling of 25000 everywhere (was capped at 1000 on several
  tools). Pass an explicit `row_limit` to restore the old behavior.
- **Silent truncation removed.** Large responses are no longer cut off mid-text.
  Instead, when a rendered response exceeds the inline budget (~50k chars) — or
  whenever `output_path` is set — the full result set is written to a file and
  the response returns a preview plus the file path and row count.

### Added

- **`gsc_compare_performance`** — first-class period-over-period comparison and
  rolling-baseline analysis. Returns per-dimension current vs. prior (or
  N-period average) impressions, clicks, CTR, position, and signed deltas /
  %change. Three modes: explicit (`compare_start`/`compare_end`), rolling
  (`baseline_periods: N`), or default (vs. the immediately-preceding equal
  window). Sort by any metric's change; `sort_order: asc` surfaces the biggest
  drops.
- **`days` param** on all query tools — arbitrary lookback (e.g. `days: 90`),
  never capped. Coexists with `start_date`/`end_date` (explicit dates win).
- **`sort_by` + `sort_order`** on `gsc_query_performance` and consistent across
  the "top" tools. Sorting by a non-clicks metric fetches the full candidate set
  first, so high-impression / zero-click / low-position rows are no longer
  buried by the click-sorted default.
- **`start_row` + `fetch_all`** — pagination offset and auto-pagination through
  25000-row batches to retrieve result sets larger than the API's per-request max.
- **Dimension filter operators** — `page_filter`/`query_filter` now take
  `page_filter_operator`/`query_filter_operator` (`equals`, `contains`,
  `notContains`, `includingRegex`, `excludingRegex`). `gsc_page_queries` and
  `gsc_query_pages` gained a `match` param. Enables exact single-URL matches
  (no more spoke-URL over-counting) and branded/non-branded splits.
- **File output** — `output_format` (`markdown`/`json`/`csv`, default `csv`) and
  `output_path` on all query tools. Default export directory is `./gsc-exports/`,
  overridable via the `GSC_OUTPUT_DIR` env var.
- **`data_state`** (`final`/`all`) — now actually sent to the API (previously
  declared but dropped). `all` includes the freshest, still-incomplete 2–3 days.
- **`metric`** alias on `gsc_top_queries` for ranking by impressions.

### Changed

- `gsc_top_queries` / `gsc_top_pages` honor sorting over the complete result set
  and include zero-click rows.
- `gsc_inspect_url` now accepts `page_url` (with `url` kept as a back-compat
  alias) for consistency with the other tools.
- `dimensions` accepts a bare string (e.g. `"query"`) and coerces it to a
  single-element array instead of erroring.
- `gsc_position_tracker` gained a `days` window param. For richer per-metric
  deltas and rolling baselines, prefer `gsc_compare_performance`.
- Tool descriptions now document default `row_limit`, max, sort default, and
  date-range behavior.
- `type` (search type) is now passed through to the API.
