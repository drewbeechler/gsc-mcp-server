/**
 * gsc_page_queries — What queries bring people to a specific page?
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

export function registerPageQueries(server: McpServer): void {
  server.registerTool(
    "gsc_page_queries",
    {
      title: "GSC Page Queries",
      description: `Find what search queries bring traffic to a specific page URL.

Use case: "What is alloypartners.com/articles/venture-studio ranking for?"

By default page_url is a CONTAINS match — set match: "equals" for an exact single-URL match so spoke URLs containing the same string are excluded (fixes over-counting).

Defaults & limits: row_limit defaults to 1000 (max 25000). Date range defaults to the last 28 days. Sort defaults to clicks desc.

Returns queries driving traffic to the page, with clicks, impressions, CTR, and position.`,
      inputSchema: {
        page_url: z.string().describe("Page URL to analyze. Match mode set by `match` (default contains)."),
        match: z.enum(["equals", "contains", "notContains", "includingRegex", "excludingRegex"])
          .default("contains").describe("How page_url matches. Use `equals` for an exact single-URL match."),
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
          dimensions: ["query"],
          dimensionFilterGroups: buildFilters({ pageFilter: params.page_url, pageOperator: params.match }),
          rowLimit: params.row_limit,
          dataState: params.data_state,
        });

        const sorted = sortRows(rows, params.sort_by, params.sort_order);

        const headers = ["#", "Query", "Clicks", "Impressions", "CTR", "Position"];
        const tableRows = sorted.map((row, i) => [
          String(i + 1), row.keys[0], String(row.clicks), String(row.impressions),
          formatCtr(row.ctr), formatPosition(row.position),
        ]);
        const jsonRows = sorted.map((r) => ({
          query: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position,
        }));

        return renderResult({
          toolName: "gsc_page_queries",
          title: `Queries for: ${params.page_url} (${params.match})`,
          summaryLines: [`*${startDate} to ${endDate}* · **${sorted.length} queries** · sorted by ${params.sort_by} ${params.sort_order}`],
          headers, rows: tableRows, jsonRows,
          jsonMeta: { page: params.page_url, match: params.match, startDate, endDate },
          responseFormat: params.response_format,
          outputFormat: params.output_format,
          outputPath: params.output_path,
          emptyMessage: `No query data found for page: ${params.page_url}`,
        });
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}
