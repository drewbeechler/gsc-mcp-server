/**
 * Shared GSC API client wrapper.
 *
 * All tools import from here — no duplicated API calls.
 * Handles authentication, query execution, and error normalization.
 */

import { google, searchconsole_v1, webmasters_v3 } from "googleapis";
import { getAuthClient } from "./auth.js";
import { MAX_ROW_LIMIT } from "./constants.js";
import type {
  GSCQueryParams,
  SearchAnalyticsRow,
  SiteEntry,
  FilterOperator,
  SortMetric,
  SortOrder,
} from "./types.js";

let webmastersClient: webmasters_v3.Webmasters | null = null;
let searchConsoleClient: searchconsole_v1.Searchconsole | null = null;

/** Get the Webmasters v3 client (for searchAnalytics.query and sites.list) */
export async function getWebmastersClient(): Promise<webmasters_v3.Webmasters> {
  if (webmastersClient) return webmastersClient;
  const auth = await getAuthClient();
  webmastersClient = google.webmasters({ version: "v3", auth });
  return webmastersClient;
}

/** Get the Search Console v1 client (for URL inspection) */
export async function getSearchConsoleClient(): Promise<searchconsole_v1.Searchconsole> {
  if (searchConsoleClient) return searchConsoleClient;
  const auth = await getAuthClient();
  searchConsoleClient = google.searchconsole({ version: "v1", auth });
  return searchConsoleClient;
}

/**
 * Resolve site URL: use the explicitly provided value, fall back to env var.
 * Throws if neither is available.
 */
export function getSiteUrl(siteUrl?: string): string {
  const resolved = siteUrl ?? process.env.GSC_SITE_URL;
  if (!resolved) {
    throw new Error(
      "No site URL provided. Either pass site_url or set the GSC_SITE_URL environment variable. " +
      "Use gsc_list_sites to see available properties."
    );
  }
  return resolved;
}

/**
 * Execute a searchAnalytics.query request and return normalized rows.
 *
 * Honors dataState and type (previously declared but never sent). When
 * `fetchAll` is set, pages through in MAX_ROW_LIMIT batches until the API
 * returns a short batch, concatenating everything into one result set.
 */
export async function executeQuery(params: GSCQueryParams): Promise<SearchAnalyticsRow[]> {
  const client = await getWebmastersClient();

  const baseBody = {
    startDate: params.startDate,
    endDate: params.endDate,
    dimensions: params.dimensions,
    dimensionFilterGroups: params.dimensionFilterGroups,
    type: params.type,
    dataState: params.dataState,
  };

  try {
    if (params.fetchAll) {
      const all: SearchAnalyticsRow[] = [];
      let startRow = params.startRow ?? 0;
      // Page until a batch comes back short of the max — that's the last page.
      for (;;) {
        const response = await client.searchanalytics.query({
          siteUrl: params.siteUrl,
          requestBody: { ...baseBody, rowLimit: MAX_ROW_LIMIT, startRow },
        });
        const batch = normalizeRows(response.data?.rows);
        all.push(...batch);
        if (batch.length < MAX_ROW_LIMIT) break;
        startRow += MAX_ROW_LIMIT;
      }
      return all;
    }

    const response = await client.searchanalytics.query({
      siteUrl: params.siteUrl,
      requestBody: {
        ...baseBody,
        rowLimit: params.rowLimit,
        startRow: params.startRow,
      },
    });
    return normalizeRows(response.data?.rows);
  } catch (error) {
    throw normalizeGscError(error);
  }
}

/** Normalize raw API rows into our SearchAnalyticsRow shape. */
function normalizeRows(
  rows: webmasters_v3.Schema$ApiDataRow[] | undefined
): SearchAnalyticsRow[] {
  return (rows ?? []).map((row) => ({
    keys: row.keys ?? [],
    clicks: row.clicks ?? 0,
    impressions: row.impressions ?? 0,
    ctr: row.ctr ?? 0,
    position: row.position ?? 0,
  }));
}

/**
 * Sort rows client-side by a metric. The GSC API does not sort beyond its
 * default (clicks desc), so any impression/CTR/position ordering happens here.
 *
 * Note: sorting only reorders the rows that were fetched. To rank the full set
 * by a non-clicks metric, fetch a large enough window (high row_limit or
 * fetch_all) so the rows that matter are present before sorting.
 */
export function sortRows(
  rows: SearchAnalyticsRow[],
  sortBy: SortMetric = "clicks",
  order: SortOrder = "desc"
): SearchAnalyticsRow[] {
  const sorted = [...rows].sort((a, b) => a[sortBy] - b[sortBy]); // ascending
  return order === "asc" ? sorted : sorted.reverse();
}

/**
 * List all GSC sites/properties the authenticated user can access.
 */
export async function listSites(): Promise<SiteEntry[]> {
  const client = await getWebmastersClient();

  try {
    const response = await client.sites.list();
    const entries = response.data.siteEntry ?? [];
    return entries.map((entry) => ({
      siteUrl: entry.siteUrl ?? "",
      permissionLevel: entry.permissionLevel ?? "unknown",
    }));
  } catch (error) {
    throw normalizeGscError(error);
  }
}

/**
 * Inspect a URL's index status via the Search Console v1 API.
 */
export async function inspectUrl(
  inspectionUrl: string,
  siteUrl: string
): Promise<Record<string, unknown>> {
  const client = await getSearchConsoleClient();

  try {
    const response = await client.urlInspection.index.inspect({
      requestBody: {
        inspectionUrl,
        siteUrl,
      },
    });
    return response.data as Record<string, unknown>;
  } catch (error) {
    throw normalizeGscError(error);
  }
}

/**
 * Build dimension filter groups from common filter params.
 * Page and query filters accept an operator (default "contains"), so callers
 * can do exact matches (equals), exclusions (notContains), or regex.
 * Returns undefined if no filters are active.
 */
export function buildFilters(options: {
  pageFilter?: string;
  pageOperator?: FilterOperator;
  queryFilter?: string;
  queryOperator?: FilterOperator;
  device?: string;
  country?: string;
}): GSCQueryParams["dimensionFilterGroups"] | undefined {
  const filters: DimensionFilterInput[] = [];

  if (options.pageFilter) {
    filters.push({
      dimension: "page",
      operator: options.pageOperator ?? "contains",
      expression: options.pageFilter,
    });
  }
  if (options.queryFilter) {
    filters.push({
      dimension: "query",
      operator: options.queryOperator ?? "contains",
      expression: options.queryFilter,
    });
  }
  if (options.device) {
    filters.push({ dimension: "device", operator: "equals", expression: options.device.toUpperCase() });
  }
  if (options.country) {
    filters.push({ dimension: "country", operator: "equals", expression: options.country.toLowerCase() });
  }

  if (filters.length === 0) return undefined;

  return [{ groupType: "and", filters }];
}

interface DimensionFilterInput {
  dimension: string;
  operator: FilterOperator;
  expression: string;
}

/**
 * Normalize Google API errors into clear, actionable messages.
 */
function normalizeGscError(error: unknown): Error {
  if (error instanceof Error && "response" in error) {
    const apiError = error as Error & { response?: { status?: number; data?: { error?: { message?: string } } } };
    const status = apiError.response?.status;
    const message = apiError.response?.data?.error?.message ?? apiError.message;

    switch (status) {
      case 401:
        return new Error(
          `Authentication failed (401): ${message}. ` +
          "Try deleting ~/.gsc-mcp/token.json and restarting to re-authenticate."
        );
      case 403:
        return new Error(
          `Access denied (403): ${message}. ` +
          "Make sure your Google account has access to this Search Console property."
        );
      case 404:
        return new Error(
          `Site not found (404): ${message}. ` +
          "Check the site_url format — domain properties use 'sc-domain:example.com', " +
          "URL-prefix properties use the full URL. Use gsc_list_sites to see available properties."
        );
      case 429:
        return new Error(
          `Rate limited (429): ${message}. Wait a moment and try again with a smaller row_limit.`
        );
      case 400:
        return new Error(
          `Bad request (400): ${message}. ` +
          "Check date format (YYYY-MM-DD), dimension names, and filter values."
        );
      default:
        return new Error(`GSC API error (${status ?? "unknown"}): ${message}`);
    }
  }

  if (error instanceof Error) return error;
  return new Error(`Unexpected error: ${String(error)}`);
}

/**
 * Format rows as a markdown table.
 * `columns` defines the column headers and how to extract values from each row.
 */
export function formatMarkdownTable(
  headers: string[],
  rows: string[][]
): string {
  if (rows.length === 0) return "No data found.";

  const lines: string[] = [];
  lines.push("| " + headers.join(" | ") + " |");
  lines.push("| " + headers.map(() => "---").join(" | ") + " |");
  for (const row of rows) {
    lines.push("| " + row.join(" | ") + " |");
  }
  return lines.join("\n");
}

/** Format CTR as a percentage string */
export function formatCtr(ctr: number): string {
  return (ctr * 100).toFixed(2) + "%";
}

/** Format position to 1 decimal */
export function formatPosition(position: number): string {
  return position.toFixed(1);
}
