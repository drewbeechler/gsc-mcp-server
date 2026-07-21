/**
 * gsc_top_queries — Top search queries driving traffic (or impressions).
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { resolveDateRange, MAX_ROW_LIMIT } from "../constants.js";
import { executeQuery, getSiteUrl, buildFilters, sortRows, formatCtr, formatPosition } from "../gsc.js";
import { renderResult } from "../output.js";
import {
  siteUrlField, startDateField, endDateField, daysField,
  sortByField, sortOrderField, rowLimitField, fetchAllField,
  pageFilterField, pageFilterOperatorField, deviceField, countryField,
  dataStateField, responseFormatField, outputFormatField, outputPathField,
} from "../schema.js";

export function registerTopQueries(server: McpServer): void {
  server.registerTool(
    "gsc_top_queries",
    {
      title: "GSC Top Queries",
      description: `Get top search queries by clicks, impressions, CTR, or position.

Defaults & limits: row_limit defaults to 1000 (max 25000). Date range defaults to the last 28 days. Sort defaults to clicks desc, and zero-click queries ARE included.

For an impressions investigation, set sort_by: impressions (or metric: impressions) — the tool fetches the full query set before ranking so high-impression / zero-click terms are not buried. Use fetch_all for more than 25000 queries.

Args include: days, sort_by (alias: metric), sort_order, page_filter (+operator), device, country, data_state, output_format, output_path.

Returns queries with clicks, impressions, CTR, and average position.`,
      inputSchema: {
        site_url: siteUrlField,
        start_date: startDateField,
        end_date: endDateField,
        days: daysField,
        sort_by: sortByField,
        metric: z.enum(["clicks", "impressions", "ctr", "position"]).optional()
          .describe("Alias for sort_by. When set, overrides sort_by."),
        sort_order: sortOrderField,
        row_limit: rowLimitField,
        fetch_all: fetchAllField,
        page_filter: pageFilterField,
        page_filter_operator: pageFilterOperatorField,
        device: deviceField,
        country: countryField,
        data_state: dataStateField,
        response_format: responseFormatField,
        output_format: outputFormatField,
        output_path: outputPathField,
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params) => {
      try {
        const siteUrl = getSiteUrl(params.site_url);
        const { startDate, endDate } = resolveDateRange({
          days: params.days, startDate: params.start_date, endDate: params.end_date,
        });

        const sortBy = params.metric ?? params.sort_by;
        const needsFullPool = sortBy !== "clicks";

        const rows = await executeQuery({
          siteUrl, startDate, endDate,
          dimensions: ["query"],
          dimensionFilterGroups: buildFilters({
            pageFilter: params.page_filter,
            pageOperator: params.page_filter_operator,
            device: params.device,
            country: params.country,
          }),
          rowLimit: needsFullPool ? MAX_ROW_LIMIT : params.row_limit,
          fetchAll: params.fetch_all,
          dataState: params.data_state,
        });

        const sorted = sortRows(rows, sortBy, params.sort_order).slice(0, params.row_limit);

        const headers = ["#", "Query", "Clicks", "Impressions", "CTR", "Position"];
        const tableRows = sorted.map((row, i) => [
          String(i + 1), row.keys[0], String(row.clicks), String(row.impressions),
          formatCtr(row.ctr), formatPosition(row.position),
        ]);
        const jsonRows = sorted.map((r) => ({
          query: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position,
        }));

        return renderResult({
          toolName: "gsc_top_queries",
          title: `Top Queries by ${sortBy} ${params.sort_order} (${startDate} to ${endDate})`,
          summaryLines: [`**${sorted.length} queries** (of ${rows.length} matched)`],
          headers, rows: tableRows, jsonRows,
          jsonMeta: { startDate, endDate, sortBy, sortOrder: params.sort_order },
          responseFormat: params.response_format,
          outputFormat: params.output_format,
          outputPath: params.output_path,
          emptyMessage: "No query data found for the specified date range.",
        });
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}
