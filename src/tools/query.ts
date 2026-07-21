/**
 * gsc_query_performance — The power tool.
 * Direct access to searchAnalytics.query with full filter, sort, pagination,
 * and file-output control.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { resolveDateRange } from "../constants.js";
import { executeQuery, getSiteUrl, buildFilters, sortRows, formatCtr, formatPosition } from "../gsc.js";
import { renderResult } from "../output.js";
import {
  siteUrlField, startDateField, endDateField, daysField, dimensionsField,
  pageFilterField, pageFilterOperatorField, queryFilterField, queryFilterOperatorField,
  deviceField, countryField, rowLimitField, startRowField, fetchAllField,
  sortByField, sortOrderField, dataStateField, responseFormatField,
  outputFormatField, outputPathField,
} from "../schema.js";

export function registerQueryPerformance(server: McpServer): void {
  server.registerTool(
    "gsc_query_performance",
    {
      title: "GSC Query Performance",
      description: `Query Google Search Console performance data with full control.

This is the most flexible GSC tool — raw custom queries with dimensions, filters, sorting, pagination, and file output. All other GSC tools are convenience wrappers over this same API.

Defaults & limits: row_limit defaults to 1000 (max 25000). Date range defaults to the last 28 days ending ~3 days ago. Sort defaults to clicks desc. Large results (or any call with output_path) are written to a file and previewed inline rather than truncated.

Key params:
  - days (number): lookback window, e.g. 90. Not capped. Or use start_date/end_date.
  - dimensions (string[] or string): query, page, device, country, date, searchAppearance.
  - sort_by / sort_order: rank by impressions, clicks, ctr, or position (client-side).
  - page_filter + page_filter_operator (equals for exact URL match), query_filter + query_filter_operator (notContains for non-branded).
  - fetch_all (bool): retrieve sets larger than 25000 rows via auto-pagination.
  - data_state: "all" includes fresh, incomplete last 2-3 days.
  - output_format / output_path: write full set to markdown/json/csv.

Returns rows with dimension keys, clicks, impressions, CTR, and average position.`,
      inputSchema: {
        site_url: siteUrlField,
        start_date: startDateField,
        end_date: endDateField,
        days: daysField,
        dimensions: dimensionsField,
        page_filter: pageFilterField,
        page_filter_operator: pageFilterOperatorField,
        query_filter: queryFilterField,
        query_filter_operator: queryFilterOperatorField,
        device: deviceField,
        country: countryField,
        row_limit: rowLimitField,
        start_row: startRowField,
        fetch_all: fetchAllField,
        sort_by: sortByField,
        sort_order: sortOrderField,
        data_state: dataStateField,
        response_format: responseFormatField,
        output_format: outputFormatField,
        output_path: outputPathField,
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (params) => {
      try {
        const siteUrl = getSiteUrl(params.site_url);
        const { startDate, endDate } = resolveDateRange({
          days: params.days,
          startDate: params.start_date,
          endDate: params.end_date,
        });

        const rows = await executeQuery({
          siteUrl,
          startDate,
          endDate,
          dimensions: params.dimensions,
          dimensionFilterGroups: buildFilters({
            pageFilter: params.page_filter,
            pageOperator: params.page_filter_operator,
            queryFilter: params.query_filter,
            queryOperator: params.query_filter_operator,
            device: params.device,
            country: params.country,
          }),
          rowLimit: params.row_limit,
          startRow: params.start_row,
          fetchAll: params.fetch_all,
          dataState: params.data_state,
        });

        const sorted = sortRows(rows, params.sort_by, params.sort_order);

        const dims = params.dimensions ?? [];
        const headers = [...dims, "Clicks", "Impressions", "CTR", "Position"];
        const tableRows = sorted.map((row) => [
          ...row.keys,
          String(row.clicks),
          String(row.impressions),
          formatCtr(row.ctr),
          formatPosition(row.position),
        ]);
        const jsonRows = sorted.map((row) => ({
          keys: row.keys,
          clicks: row.clicks,
          impressions: row.impressions,
          ctr: row.ctr,
          position: row.position,
        }));

        return renderResult({
          toolName: "gsc_query_performance",
          title: `Query Performance (${startDate} to ${endDate})`,
          summaryLines: [
            `**${sorted.length} rows** · sorted by ${params.sort_by} ${params.sort_order}` +
              (params.fetch_all ? " · fetch_all" : ""),
          ],
          headers,
          rows: tableRows,
          jsonRows,
          jsonMeta: { startDate, endDate, sortBy: params.sort_by, sortOrder: params.sort_order },
          responseFormat: params.response_format,
          outputFormat: params.output_format,
          outputPath: params.output_path,
          emptyMessage: "No data found for the specified query and date range.",
        });
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}
