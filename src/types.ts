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
}

export interface DimensionFilterGroup {
  groupType?: "and";
  filters: DimensionFilter[];
}

export interface DimensionFilter {
  dimension: string;
  operator: "contains" | "equals" | "notContains" | "notEquals" | "includingRegex" | "excludingRegex";
  expression: string;
}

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
