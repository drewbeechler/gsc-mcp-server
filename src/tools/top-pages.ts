/**
 * gsc_top_pages — Top performing pages by clicks, impressions, CTR, or position.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { resolveDateRange, MAX_ROW_LIMIT } from "../constants.js";
import { executeQuery, getSiteUrl, buildFilters, sortRows, formatCtr, formatPosition } from "../gsc.js";
import { renderResult } from "../output.js";
import {
  siteUrlField, startDateField, endDateField, daysField,
  sortByField, sortOrderField, rowLimitField, fetchAllField,
  deviceField, countryField, dataStateField, responseFormatField,
  outputFormatField, outputPathField,
} from "../schema.js";

export function registerTopPages(server: McpServer): void {
  server.registerTool(
    "gsc_top_pages",
    {
      title: "GSC Top Pages",
      description: `Get top performing pages by clicks, impressions, CTR, or position.

Defaults & limits: row_limit defaults to 1000 (max 25000). Date range defaults to the last 28 days. Sort defaults to clicks desc.

When sort_by is not "clicks", the full candidate set is fetched before ranking so high-impression / zero-click / low-position pages are not missed (the API only pre-sorts by clicks). Use fetch_all for sites with more than 25000 pages.

Args include: days, sort_by, sort_order, device, country, data_state, output_format, output_path.

Returns a ranked list of pages with clicks, impressions, CTR, and average position.`,
      inputSchema: {
        site_url: siteUrlField,
        start_date: startDateField,
        end_date: endDateField,
        days: daysField,
        sort_by: sortByField,
        sort_order: sortOrderField,
        row_limit: rowLimitField,
        fetch_all: fetchAllField,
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

        // Ranking by a non-clicks metric needs the full pool; clicks is pre-sorted by the API.
        const needsFullPool = params.sort_by !== "clicks";
        const rows = await executeQuery({
          siteUrl, startDate, endDate,
          dimensions: ["page"],
          dimensionFilterGroups: buildFilters({ device: params.device, country: params.country }),
          rowLimit: needsFullPool ? MAX_ROW_LIMIT : params.row_limit,
          fetchAll: params.fetch_all,
          dataState: params.data_state,
        });

        const sorted = sortRows(rows, params.sort_by, params.sort_order).slice(0, params.row_limit);

        const headers = ["#", "Page", "Clicks", "Impressions", "CTR", "Position"];
        const tableRows = sorted.map((row, i) => [
          String(i + 1), row.keys[0], String(row.clicks), String(row.impressions),
          formatCtr(row.ctr), formatPosition(row.position),
        ]);
        const jsonRows = sorted.map((r) => ({
          page: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position,
        }));

        return renderResult({
          toolName: "gsc_top_pages",
          title: `Top Pages by ${params.sort_by} ${params.sort_order} (${startDate} to ${endDate})`,
          summaryLines: [`**${sorted.length} pages** (of ${rows.length} matched)`],
          headers, rows: tableRows, jsonRows,
          jsonMeta: { startDate, endDate, sortBy: params.sort_by, sortOrder: params.sort_order },
          responseFormat: params.response_format,
          outputFormat: params.output_format,
          outputPath: params.output_path,
          emptyMessage: "No page data found for the specified date range.",
        });
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}
