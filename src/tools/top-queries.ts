/**
 * gsc_top_queries — Top queries driving traffic.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ResponseFormat, getDateRange, DEFAULT_ROW_LIMIT, truncateResponse } from "../constants.js";
import { executeQuery, getSiteUrl, buildFilters, formatMarkdownTable, formatCtr, formatPosition } from "../gsc.js";

export function registerTopQueries(server: McpServer): void {
  server.registerTool(
    "gsc_top_queries",
    {
      title: "GSC Top Queries",
      description: `Get top search queries driving traffic to your site.

Args:
  - site_url (string, optional): GSC property URL. Defaults to GSC_SITE_URL env var.
  - start_date / end_date (string, optional): Date range YYYY-MM-DD. Default: last 28 days.
  - sort_by (string, optional): Sort by "clicks", "impressions", or "position". Default: "clicks".
  - row_limit (number, optional): Max queries to return. Default: 25.
  - page_filter (string, optional): Scope to a specific page URL.
  - device (string, optional): Filter by device type.
  - response_format (string, optional): "markdown" or "json". Default: "markdown".

Returns:
  Queries with clicks, impressions, CTR, and average position.`,
      inputSchema: {
        site_url: z.string().optional().describe("GSC property URL"),
        start_date: z.string().optional().describe("Start date YYYY-MM-DD"),
        end_date: z.string().optional().describe("End date YYYY-MM-DD"),
        sort_by: z.enum(["clicks", "impressions", "position"]).default("clicks").describe("Sort metric"),
        row_limit: z.number().int().min(1).max(1000).default(DEFAULT_ROW_LIMIT).describe("Max queries to return"),
        page_filter: z.string().optional().describe("Scope to URLs containing this string"),
        device: z.enum(["desktop", "mobile", "tablet"]).optional().describe("Filter by device type"),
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
          dimensionFilterGroups: buildFilters({ pageFilter: params.page_filter, device: params.device }),
          rowLimit: params.row_limit,
        });

        const sorted = [...rows].sort((a, b) => {
          if (params.sort_by === "position") return a.position - b.position;
          const key = params.sort_by as keyof typeof a;
          return (b[key] as number) - (a[key] as number);
        });

        if (sorted.length === 0) {
          return { content: [{ type: "text", text: "No query data found for the specified date range." }] };
        }

        if (params.response_format === ResponseFormat.JSON) {
          const text = truncateResponse(JSON.stringify({ queries: sorted.map((r) => ({
            query: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position,
          })), startDate, endDate, sortedBy: params.sort_by }, null, 2));
          return { content: [{ type: "text", text }] };
        }

        const headers = ["#", "Query", "Clicks", "Impressions", "CTR", "Position"];
        const tableRows = sorted.map((row, i) => [
          String(i + 1),
          row.keys[0],
          String(row.clicks),
          String(row.impressions),
          formatCtr(row.ctr),
          formatPosition(row.position),
        ]);

        let text = `# Top Queries by ${params.sort_by} (${startDate} to ${endDate})\n\n`;
        text += formatMarkdownTable(headers, tableRows);

        return { content: [{ type: "text", text: truncateResponse(text) }] };
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}
