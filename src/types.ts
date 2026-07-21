/**
 * TypeScript interfaces for GSC API data shapes.
 */

/** A single row from searchAnalytics.query response */
export interface SearchAnalyticsRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

/** Parameters for a searchAnalytics.query request */
export interface GSCQueryParams {
  siteUrl: string;
  startDate: string;
  endDate: string;
  dimensions?: string[];
  dimensionFilterGroups?: DimensionFilterGroup[];
  rowLimit?: number;
  startRow?: number;
  type?: "web" | "image" | "video" | "news" | "discover" | "googleNews";
  dataState?: "all" | "final";
  /** When true, page through in MAX_ROW_LIMIT batches and return the full set. */
  fetchAll?: boolean;
}

export interface DimensionFilterGroup {
  groupType?: "and";
  filters: DimensionFilter[];
}

/** Operators supported by GSC dimensionFilterGroups. */
export type FilterOperator =
  | "equals"
  | "contains"
  | "notContains"
  | "includingRegex"
  | "excludingRegex";

export interface DimensionFilter {
  dimension: string;
  operator: "contains" | "equals" | "notContains" | "notEquals" | "includingRegex" | "excludingRegex";
  expression: string;
}

/** Metric a result set can be sorted by (client-side). */
export type SortMetric = "clicks" | "impressions" | "ctr" | "position";
export type SortOrder = "asc" | "desc";

/** Output format for file writes (R5). */
export type OutputFormat = "markdown" | "json" | "csv";

/** A GSC property (site) entry */
export interface SiteEntry {
  siteUrl: string;
  permissionLevel: string;
}

/** URL Inspection result */
export interface UrlInspectionResult {
  inspectionResult: {
    inspectionResultLink?: string;
    indexStatusResult?: {
      verdict?: string;
      coverageState?: string;
      robotsTxtState?: string;
      indexingState?: string;
      lastCrawlTime?: string;
      pageFetchState?: string;
      googleCanonical?: string;
      userCanonical?: string;
      referringUrls?: string[];
      crawledAs?: string;
    };
    mobileUsabilityResult?: {
      verdict?: string;
      issues?: Array<{
        issueType?: string;
        severity?: string;
        message?: string;
      }>;
    };
    richResultsResult?: {
      verdict?: string;
      detectedItems?: Array<{
        richResultType?: string;
        items?: Array<{
          name?: string;
          issues?: Array<{
            issueMessage?: string;
            severity?: string;
          }>;
        }>;
      }>;
    };
  };
}
