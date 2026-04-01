/**
 * gsc_query_performance — The power tool.
 * Direct access to searchAnalytics.query with full filter control.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ResponseFormat, getDateRange, DEFAULT_ROW_LIMIT, MAX_ROW_LIMIT, truncateResponse } from "../constants.js";
import { executeQuery, getSiteUrl, buildFilters, formatMarkdownTable, formatCtr, formatPosition } from "../gsc.js";

export function registerQueryPerformance(server: McpServer): void {
  server.registerTool(
    "gsc_query_performance",
    {
      title: "GSC Query Performance",
      description: `Query Google Search Console performance data with full filter control.

This is the most flexible GSC tool — use it when you need raw, custom queries with specific dimensions, filters, and date ranges. All other GSC tools are convenience wrappers over this same API.

Args:
  - site_url (string, optional): GSC property URL. Defaults to GSC_SITE_URL env var.
  - start_date (string, optional): Start date YYYY-MM-DD. Default: 28 days ago.
  - end_date (string, optional): End date YYYY-MM-DD. Default: ~3 days ago (data lag).
  - dimensions (string[], optional): Group by these dimensions. Options: "query", "page", "device", "country", "date".
  - page_filter (string, optional): Filter to URLs containing this string.
  - query_filter (string, optional): Filter to queries containing this string.
  - device (string, optional): Filter by device: "desktop", "mobile", or "tablet".
  - country (string, optional): Filter by 3-letter country code (e.g., "usa").
  - row_limit (number, optional): Max rows 1-25000. Default: 100.
  - start_row (number, optional): Pagination offset. Default: 0.
  - response_format (string, optional): "markdown" or "json". Default: "markdown".

Returns:
  Rows with dimension keys, clicks, impressions, CTR, and average position.`,
      inputSchema: {
        site_url: z.string().optional().describe("GSC property URL (e.g., sc-domain:example.com)"),
        start_date: z.string().optional().describe("Start date YYYY-MM-DD"),
        end_date: z.string().optional().describe("End date YYYY-MM-DD"),
        dimensions: z.array(z.enum(["query", "page", "device", "country", "date"]))
          .optional()
          .describe("Dimensions to group by"),
        page_filter: z.string().optional().describe("Filter to URLs containing this string"),
        query_filter: z.string().optional().describe("Filter to queries containing this string"),
        device: z.enum(["desktop", "mobile", "tablet"]).optional().describe("Filter by device type"),
        country: z.string().optional().describe("3-letter country code (e.g., usa)"),
        row_limit: z.number().int().min(1).max(MAX_ROW_LIMIT).default(100).describe("Max rows to return"),
        start_row: z.number().int().min(0).default(0).describe("Pagination offset"),
        response_format: z.nativeEnum(ResponseFormat).default(ResponseFormat.MARKDOWN).describe("Output format"),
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
        const { startDate, endDate } = getDateRange(undefined, params.start_date, params.end_date);

        const rows = await executeQuery({
          siteUrl,
          startDate,
          endDate,
          dimensions: params.dimensions,
          dimensionFilterGroups: buildFilters({
            pageFilter: params.page_filter,
            queryFilter: params.query_filter,
            device: params.device,
            country: params.country,
          }),
          rowLimit: params.row_limit,
          startRow: params.start_row,
        });

        if (rows.length === 0) {
          return { content: [{ type: "text", text: "No data found for the specified query and date range." }] };
        }

        if (params.response_format === ResponseFormat.JSON) {
          const text = truncateResponse(JSON.stringify({ rows, total: rows.length, startDate, endDate }, null, 2));
          return { content: [{ type: "text", text }] };
        }

        // Markdown format
        const dims = params.dimensions ?? [];
        const headers = [...dims, "Clicks", "Impressions", "CTR", "Position"];
        const tableRows = rows.map((row) => [
          ...row.keys,
          String(row.clicks),
          String(row.impressions),
          formatCtr(row.ctr),
          formatPosition(row.position),
        ]);

        let text = `# Query Performance (${startDate} to ${endDate})\n\n`;
        text += `**${rows.length} rows** returned\n\n`;
        text += formatMarkdownTable(headers, tableRows);

        return { content: [{ type: "text", text: truncateResponse(text) }] };
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}
