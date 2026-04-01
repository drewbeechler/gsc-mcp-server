/**
 * gsc_top_pages — Top performing pages by clicks, impressions, CTR, or position.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ResponseFormat, getDateRange, DEFAULT_ROW_LIMIT, truncateResponse } from "../constants.js";
import { executeQuery, getSiteUrl, buildFilters, formatMarkdownTable, formatCtr, formatPosition } from "../gsc.js";

export function registerTopPages(server: McpServer): void {
  server.registerTool(
    "gsc_top_pages",
    {
      title: "GSC Top Pages",
      description: `Get top performing pages by clicks, impressions, CTR, or position.

Args:
  - site_url (string, optional): GSC property URL. Defaults to GSC_SITE_URL env var.
  - start_date / end_date (string, optional): Date range YYYY-MM-DD. Default: last 28 days.
  - sort_by (string, optional): Sort metric — "clicks", "impressions", "ctr", or "position". Default: "clicks".
  - row_limit (number, optional): Max pages to return. Default: 25.
  - device (string, optional): Filter by device type.
  - response_format (string, optional): "markdown" or "json". Default: "markdown".

Returns:
  Ranked list of pages with clicks, impressions, CTR, and average position.`,
      inputSchema: {
        site_url: z.string().optional().describe("GSC property URL"),
        start_date: z.string().optional().describe("Start date YYYY-MM-DD"),
        end_date: z.string().optional().describe("End date YYYY-MM-DD"),
        sort_by: z.enum(["clicks", "impressions", "ctr", "position"]).default("clicks").describe("Sort metric"),
        row_limit: z.number().int().min(1).max(1000).default(DEFAULT_ROW_LIMIT).describe("Max pages to return"),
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
          dimensions: ["page"],
          dimensionFilterGroups: buildFilters({ device: params.device }),
          rowLimit: params.row_limit,
        });

        // Sort by requested metric
        const sorted = [...rows].sort((a, b) => {
          if (params.sort_by === "position") return a.position - b.position;
          const key = params.sort_by as keyof typeof a;
          return (b[key] as number) - (a[key] as number);
        });

        if (sorted.length === 0) {
          return { content: [{ type: "text", text: "No page data found for the specified date range." }] };
        }

        if (params.response_format === ResponseFormat.JSON) {
          const text = truncateResponse(JSON.stringify({ pages: sorted.map((r) => ({
            page: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position,
          })), startDate, endDate, sortedBy: params.sort_by }, null, 2));
          return { content: [{ type: "text", text }] };
        }

        const headers = ["#", "Page", "Clicks", "Impressions", "CTR", "Position"];
        const tableRows = sorted.map((row, i) => [
          String(i + 1),
          row.keys[0],
          String(row.clicks),
          String(row.impressions),
          formatCtr(row.ctr),
          formatPosition(row.position),
        ]);

        let text = `# Top Pages by ${params.sort_by} (${startDate} to ${endDate})\n\n`;
        text += formatMarkdownTable(headers, tableRows);

        return { content: [{ type: "text", text: truncateResponse(text) }] };
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}
