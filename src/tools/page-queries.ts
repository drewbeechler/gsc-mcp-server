/**
 * gsc_page_queries — What queries bring people to a specific page?
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ResponseFormat, getDateRange, DEFAULT_ROW_LIMIT, truncateResponse } from "../constants.js";
import { executeQuery, getSiteUrl, buildFilters, formatMarkdownTable, formatCtr, formatPosition } from "../gsc.js";

export function registerPageQueries(server: McpServer): void {
  server.registerTool(
    "gsc_page_queries",
    {
      title: "GSC Page Queries",
      description: `Find what search queries bring traffic to a specific page URL.

Use case: "What is alloypartners.com/blog/venture-builder ranking for?"

Args:
  - page_url (string, required): The page URL or partial URL to analyze.
  - site_url (string, optional): GSC property URL. Defaults to GSC_SITE_URL env var.
  - start_date / end_date (string, optional): Date range YYYY-MM-DD. Default: last 28 days.
  - row_limit (number, optional): Max queries to return. Default: 25.
  - response_format (string, optional): "markdown" or "json". Default: "markdown".

Returns:
  Queries driving traffic to the specified page, with clicks, impressions, CTR, and position.`,
      inputSchema: {
        page_url: z.string().describe("Page URL or partial URL to analyze (contains match)"),
        site_url: z.string().optional().describe("GSC property URL"),
        start_date: z.string().optional().describe("Start date YYYY-MM-DD"),
        end_date: z.string().optional().describe("End date YYYY-MM-DD"),
        row_limit: z.number().int().min(1).max(1000).default(DEFAULT_ROW_LIMIT).describe("Max queries to return"),
        response_format: z.nativeEnum(ResponseFormat).default(ResponseFormat.MARKDOWN).describe("Output format"),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params) => {
      try {
        const siteUrl = getSiteUrl(params.site_url);
        const { startDate, endDate } = getDateRange(undefined, params.start_date, params.end_date);

        const rows = await executeQuery({
          siteUrl,
          startDate,
          endDate,
          dimensions: ["query"],
          dimensionFilterGroups: buildFilters({ pageFilter: params.page_url }),
          rowLimit: params.row_limit,
        });

        if (rows.length === 0) {
          return { content: [{ type: "text", text: `No query data found for page: ${params.page_url}` }] };
        }

        if (params.response_format === ResponseFormat.JSON) {
          const text = truncateResponse(JSON.stringify({ page: params.page_url, queries: rows.map((r) => ({
            query: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position,
          })), startDate, endDate }, null, 2));
          return { content: [{ type: "text", text }] };
        }

        const headers = ["#", "Query", "Clicks", "Impressions", "CTR", "Position"];
        const tableRows = rows.map((row, i) => [
          String(i + 1),
          row.keys[0],
          String(row.clicks),
          String(row.impressions),
          formatCtr(row.ctr),
          formatPosition(row.position),
        ]);

        let text = `# Queries for: ${params.page_url}\n`;
        text += `*${startDate} to ${endDate}*\n\n`;
        text += formatMarkdownTable(headers, tableRows);

        return { content: [{ type: "text", text: truncateResponse(text) }] };
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}
