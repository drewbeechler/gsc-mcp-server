/**
 * gsc_query_pages — Given a query, which pages rank for it?
 * Use case: detect keyword cannibalization.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { resolveDateRange } from "../constants.js";
import { executeQuery, getSiteUrl, buildFilters, sortRows, formatCtr, formatPosition } from "../gsc.js";
import { renderResult } from "../output.js";
import {
  siteUrlField, startDateField, endDateField, daysField,
  sortByField, sortOrderField, rowLimitField, dataStateField,
  responseFormatField, outputFormatField, outputPathField,
} from "../schema.js";

export function registerQueryPages(server: McpServer): void {
  server.registerTool(
    "gsc_query_pages",
    {
      title: "GSC Query Pages",
      description: `Find which of your pages rank for a specific search query.

Use case: detect keyword cannibalization — multiple pages competing for the same query.

By default query is a CONTAINS match — set match: "equals" for an exact-query match.

Defaults & limits: row_limit defaults to 1000 (max 25000). Date range defaults to the last 28 days. Sort defaults to clicks desc.

Returns pages ranking for the query with position, clicks, impressions, and CTR.`,
      inputSchema: {
        query: z.string().describe("Search query to look up. Match mode set by `match` (default contains)."),
        match: z.enum(["equals", "contains", "notContains", "includingRegex", "excludingRegex"])
          .default("contains").describe("How query matches. Use `equals` for an exact-query match."),
        site_url: siteUrlField,
        start_date: startDateField,
        end_date: endDateField,
        days: daysField,
        sort_by: sortByField,
        sort_order: sortOrderField,
        row_limit: rowLimitField,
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

        const rows = await executeQuery({
          siteUrl, startDate, endDate,
          dimensions: ["page"],
          dimensionFilterGroups: buildFilters({ queryFilter: params.query, queryOperator: params.match }),
          rowLimit: params.row_limit,
          dataState: params.data_state,
        });

        const sorted = sortRows(rows, params.sort_by, params.sort_order);

        const headers = ["#", "Page", "Clicks", "Impressions", "CTR", "Position"];
        const tableRows = sorted.map((row, i) => [
          String(i + 1), row.keys[0], String(row.clicks), String(row.impressions),
          formatCtr(row.ctr), formatPosition(row.position),
        ]);
        const jsonRows = sorted.map((r) => ({
          page: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position,
        }));

        const cannibalNote = sorted.length > 1
          ? [`⚠️ **${sorted.length} pages** rank for this query — potential keyword cannibalization.`]
          : [];

        return renderResult({
          toolName: "gsc_query_pages",
          title: `Pages ranking for: "${params.query}" (${params.match})`,
          summaryLines: [`*${startDate} to ${endDate}*`, ...cannibalNote],
          headers, rows: tableRows, jsonRows,
          jsonMeta: { query: params.query, match: params.match, startDate, endDate },
          responseFormat: params.response_format,
          outputFormat: params.output_format,
          outputPath: params.output_path,
          emptyMessage: `No pages found ranking for query: "${params.query}"`,
        });
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}
