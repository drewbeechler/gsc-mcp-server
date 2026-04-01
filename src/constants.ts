/**
 * Shared constants and date helpers for the GSC MCP server.
 */

// Max characters in a tool response before truncation
export const CHARACTER_LIMIT = 25000;

// Default number of rows returned by tools
export const DEFAULT_ROW_LIMIT = 25;

// Max rows the GSC API allows in a single request
export const MAX_ROW_LIMIT = 25000;

// GSC data typically lags 2-3 days behind
export const DATA_LAG_DAYS = 3;

export enum ResponseFormat {
  MARKDOWN = "markdown",
  JSON = "json",
}

export type DatePreset = "last_7_days" | "last_28_days" | "last_90_days" | "last_16_months";

/**
 * Convert a date preset or custom range into { startDate, endDate } strings (YYYY-MM-DD).
 * GSC data lags ~3 days, so "yesterday" here means 3 days ago to be safe.
 */
export function getDateRange(
  preset?: DatePreset,
  customStart?: string,
  customEnd?: string
): { startDate: string; endDate: string } {
  // If both custom dates provided, use them directly
  if (customStart && customEnd) {
    return { startDate: customStart, endDate: customEnd };
  }

  const now = new Date();
  // End date: 3 days ago (GSC data lag)
  const end = new Date(now);
  end.setDate(end.getDate() - DATA_LAG_DAYS);

  const start = new Date(end);

  switch (preset ?? "last_28_days") {
    case "last_7_days":
      start.setDate(start.getDate() - 7);
      break;
    case "last_28_days":
      start.setDate(start.getDate() - 28);
      break;
    case "last_90_days":
      start.setDate(start.getDate() - 90);
      break;
    case "last_16_months":
      start.setMonth(start.getMonth() - 16);
      break;
  }

  return {
    startDate: formatDate(start),
    endDate: formatDate(end),
  };
}

/** Format a Date as YYYY-MM-DD */
export function formatDate(date: Date): string {
  return date.toISOString().split("T")[0];
}

/**
 * Truncate a string response if it exceeds CHARACTER_LIMIT.
 * Returns the (possibly truncated) string with a warning appended.
 */
export function truncateResponse(text: string): string {
  if (text.length <= CHARACTER_LIMIT) return text;
  const truncated = text.slice(0, CHARACTER_LIMIT);
  return truncated + "\n\n⚠️ Response truncated. Use filters or reduce row_limit to see complete data.";
}
