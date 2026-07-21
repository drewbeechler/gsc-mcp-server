/**
 * Reusable Zod field definitions shared across tools.
 *
 * Centralizing these keeps parameter names, defaults, and descriptions
 * consistent everywhere (R11, R12) — a tool composes the fields it needs by
 * spreading them into its inputSchema.
 */

import { z } from "zod";
import { DEFAULT_ROW_LIMIT, MAX_ROW_LIMIT, ResponseFormat } from "./constants.js";

export const siteUrlField = z
  .string()
  .optional()
  .describe("GSC property URL, e.g. sc-domain:example.com. Defaults to the GSC_SITE_URL env var.");

export const startDateField = z
  .string()
  .optional()
  .describe("Start date YYYY-MM-DD. When both start_date and end_date are set they win over `days`.");

export const endDateField = z
  .string()
  .optional()
  .describe("End date YYYY-MM-DD. Defaults to ~3 days ago (GSC data lag).");

export const daysField = z
  .number()
  .int()
  .min(1)
  .optional()
  .describe(
    "Lookback window in days ending at the data-lag date (e.g. 90 → last ~90 days). " +
      "Any positive integer; never capped. Ignored when both start_date and end_date are given. " +
      "Default window is 28 days when neither days nor explicit dates are provided."
  );

export const rowLimitField = z
  .number()
  .int()
  .min(1)
  .max(MAX_ROW_LIMIT)
  .default(DEFAULT_ROW_LIMIT)
  .describe(`Max rows to fetch, 1–${MAX_ROW_LIMIT} (GSC max). Default ${DEFAULT_ROW_LIMIT}.`);

export const startRowField = z
  .number()
  .int()
  .min(0)
  .default(0)
  .describe("Pagination offset — maps to GSC startRow. Default 0.");

export const fetchAllField = z
  .boolean()
  .default(false)
  .describe(
    `Page through in ${MAX_ROW_LIMIT}-row batches and return the complete set (overrides row_limit). ` +
      `Use for result sets larger than ${MAX_ROW_LIMIT} rows.`
  );

export const sortByField = z
  .enum(["clicks", "impressions", "ctr", "position"])
  .default("clicks")
  .describe("Client-side sort metric: clicks, impressions, ctr, or position. Default clicks.");

export const sortOrderField = z
  .enum(["asc", "desc"])
  .default("desc")
  .describe("Sort direction: asc or desc. Default desc. (For position, asc = best rank first.)");

export const pageFilterField = z
  .string()
  .optional()
  .describe("Filter by page URL. Match mode is set by page_filter_operator (default contains).");

export const pageFilterOperatorField = z
  .enum(["equals", "contains", "notContains", "includingRegex", "excludingRegex"])
  .default("contains")
  .describe("How page_filter matches. Use `equals` for an exact single-URL match (avoids matching spoke URLs).");

export const queryFilterField = z
  .string()
  .optional()
  .describe("Filter by search query. Match mode is set by query_filter_operator (default contains).");

export const queryFilterOperatorField = z
  .enum(["equals", "contains", "notContains", "includingRegex", "excludingRegex"])
  .default("contains")
  .describe("How query_filter matches. e.g. notContains 'brandname' for non-branded terms.");

export const deviceField = z
  .enum(["desktop", "mobile", "tablet"])
  .optional()
  .describe("Filter by device type.");

export const countryField = z
  .string()
  .optional()
  .describe("Filter by 3-letter country code, e.g. usa.");

export const dataStateField = z
  .enum(["final", "all"])
  .default("final")
  .describe(
    "`final` = only finalized data. `all` includes the freshest 2–3 days, which are incomplete and " +
      "revise upward. Default final."
  );

export const responseFormatField = z
  .nativeEnum(ResponseFormat)
  .default(ResponseFormat.MARKDOWN)
  .describe("Inline response format: markdown or json. Default markdown.");

export const outputFormatField = z
  .enum(["markdown", "json", "csv"])
  .default("csv")
  .describe("Format when results are written to a file: markdown, json, or csv. Default csv.");

export const outputPathField = z
  .string()
  .optional()
  .describe(
    "Write the full result set to this path (absolute, or relative to the server's working dir). " +
      "Large results auto-write to ./gsc-exports/ (or GSC_OUTPUT_DIR) even when this is unset."
  );

/**
 * `dimensions` with string→array coercion (R11): a bare string like "query"
 * is accepted and wrapped into ["query"] instead of throwing.
 */
export const dimensionsField = z
  .preprocess(
    (v) => (typeof v === "string" ? [v] : v),
    z.array(z.enum(["query", "page", "device", "country", "date", "searchAppearance"])).optional()
  )
  .describe('Dimensions to group by: query, page, device, country, date, searchAppearance. A bare string is accepted.');
