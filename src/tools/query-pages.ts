/**
 * gsc_query_pages — Given a query, which pages rank for it?
 * Use case: detect keyword cannibalization.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ResponseFormat, getDateRange, DEFAULT_ROW_LIMIT, truncateResponse } from "../constants.js";
import { executeQuery, getSiteUrl, buildFilters, formatMarkdownTable, formatCtr, formatPosition } from "../gsc.js";

export function registerQueryPages(server: McpServer): void {
  server.registerTool(
    "gsc_query_pages",
    {
      title: "GSC Query Pages",
      description: `Find which of your pages rank for a specific search query.

Use case: Detect keyword cannibalization — multiple pages competing for the same query.

Args:
  - query (string, required): The search query to look up (contains match).
  - site_url (string, optional): GSC property URL. Defaults to GSC_SITE_URL env var.
  - start_date / end_date (string, optional): Date range YYYY-MM-DD. Default: last 28 days.
  - response_format (string, optional): "markdown" or "json". Default: "markdown".

Returns:
  Pages ranking for that query with position, clicks, impressions, and CTR.`,
      inputSchema: {
        query: z.string().describe("Search query to look up (contains match)"),
        site_url: z.string().optional().describe("GSC property URL"),
        start_date: z.string().optional().describe("Start date YYYY-MM-DD"),
        end_date: z.string().optional().describe("End date YYYY-MM-DD"),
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
          dimensionFilterGroups: buildFilters({ queryFilter: params.query }),
          rowLimit: DEFAULT_ROW_LIMIT,
        });

        if (rows.length === 0) {
          return { content: [{ type: "text", text: `No pages found ranking for query: "${params.query}"` }] };
        }

        if (params.response_format === ResponseFormat.JSON) {
          const text = truncateResponse(JSON.stringify({ query: params.query, pages: rows.map((r) => ({
            page: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position,
          })), startDate, endDate }, null, 2));
          return { content: [{ type: "text", text }] };
        }

        const headers = ["#", "Page", "Clicks", "Impressions", "CTR", "Position"];
        const tableRows = rows.map((row, i) => [
          String(i + 1),
          row.keys[0],
          String(row.clicks),
          String(row.impressions),
          formatCtr(row.ctr),
          formatPosition(row.position),
        ]);

        let text = `# Pages ranking for: "${params.query}"\n`;
        text += `*${startDate} to ${endDate}*\n\n`;
        if (rows.length > 1) {
          text += `⚠️ **${rows.length} pages** rank for this query — potential keyword cannibalization.\n\n`;
        }
        text += formatMarkdownTable(headers, tableRows);

        return { content: [{ type: "text", text: truncateResponse(text) }] };
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}
