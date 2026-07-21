/**
 * Shared constants and date helpers for the GSC MCP server.
 */

// Above this rendered size (characters), the full result set is written to a
// file and only a preview is returned inline. Tune here if you want more/less
// data inline. ~50k chars is roughly 700-800 query rows.
export const INLINE_CHAR_BUDGET = 50_000;

// Number of rows shown inline as a preview when the full set is written to file.
export const PREVIEW_ROWS = 100;

// Default number of rows returned by query tools when row_limit is omitted.
export const DEFAULT_ROW_LIMIT = 1000;

// Max rows the GSC API allows in a single request.
export const MAX_ROW_LIMIT = 25000;

// GSC data typically lags 2-3 days behind. We end ranges here to avoid
// returning partial/empty most-recent days.
export const DATA_LAG_DAYS = 3;

export enum ResponseFormat {
  MARKDOWN = "markdown",
  JSON = "json",
}

/**
 * Resolve a date range from the flexible inputs the tools accept.
 *
 * Precedence:
 *  - Explicit start_date AND end_date  → used verbatim (never capped).
 *  - `days` (with optional end_date)   → end = end_date or (today − lag),
 *                                         start = end − (days − 1) inclusive.
 *  - Neither                           → default 28-day window ending at the lag date.
 *
 * A requested `days` is NEVER silently capped — pass days: 90 and you get ~90 days
 * (subject to GSC's ~16-month retention, which the API enforces).
 */
export function resolveDateRange(opts: {
  days?: number;
  startDate?: string;
  endDate?: string;
}): { startDate: string; endDate: string } {
  // Both explicit dates win outright.
  if (opts.startDate && opts.endDate) {
    return { startDate: opts.startDate, endDate: opts.endDate };
  }

  // End anchor: explicit end_date, else today minus the data-lag buffer.
  const lagEnd = new Date();
  lagEnd.setDate(lagEnd.getDate() - DATA_LAG_DAYS);
  const end = opts.endDate ? new Date(opts.endDate) : lagEnd;

  // If an explicit start_date was given (but no end), keep it and use the anchor end.
  if (opts.startDate) {
    return { startDate: opts.startDate, endDate: formatDate(end) };
  }

  const days = opts.days ?? 28;
  const start = new Date(end);
  start.setDate(start.getDate() - (days - 1)); // inclusive of both endpoints

  return { startDate: formatDate(start), endDate: formatDate(end) };
}

/** Format a Date as YYYY-MM-DD */
export function formatDate(date: Date): string {
  return date.toISOString().split("T")[0];
}
