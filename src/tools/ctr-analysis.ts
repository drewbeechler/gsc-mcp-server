/**
 * gsc_ctr_analysis — Find quick wins: pages with high impressions but low CTR.
 * These are title/meta description optimization targets.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ResponseFormat, getDateRange, DEFAULT_ROW_LIMIT, truncateResponse } from "../constants.js";
import { executeQuery, getSiteUrl, formatMarkdownTable, formatCtr, formatPosition } from "../gsc.js";

export function registerCtrAnalysis(server: McpServer): void {
  server.registerTool(
    "gsc_ctr_analysis",
    {
      title: "GSC CTR Analysis",
      description: `Find quick-win SEO opportunities: pages with high impressions but low CTR.

These are your best title tag and meta description optimization targets — pages that Google already shows to users, but don't get clicked.

Args:
  - site_url (string, optional): GSC property URL. Defaults to GSC_SITE_URL env var.
  - start_date / end_date (string, optional): Date range YYYY-MM-DD. Default: last 28 days.
  - min_impressions (number, optional): Minimum impressions to include. Default: 100 (filters noise).
  - max_ctr (number, optional): Flag pages below this CTR. Default: 0.05 (5%).
  - row_limit (number, optional): Max pages. Default: 25.
  - response_format (string, optional): "markdown" or "json". Default: "markdown".

Returns:
  Pages sorted by impression volume with CTR flagged, and estimated click opportunity if CTR improved to 5% or 10%.`,
      inputSchema: {
        site_url: z.string().optional().describe("GSC property URL"),
        start_date: z.string().optional().describe("Start date YYYY-MM-DD"),
        end_date: z.string().optional().describe("End date YYYY-MM-DD"),
        min_impressions: z.number().int().min(0).default(100).describe("Minimum impressions threshold"),
        max_ctr: z.number().min(0).max(1).default(0.05).describe("Flag pages below this CTR (decimal, e.g. 0.05 = 5%)"),
        row_limit: z.number().int().min(1).max(1000).default(DEFAULT_ROW_LIMIT).describe("Max pages to return"),
        response_format: z.nativeEnum(ResponseFormat).default(ResponseFormat.MARKDOWN).describe("Output format"),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params) => {
      try {
        const siteUrl = getSiteUrl(params.site_url);
        const { startDate, endDate } = getDateRange(undefined, params.start_date, params.end_date);

        // Fetch more rows than requested to filter client-side
        const rows = await executeQuery({
          siteUrl,
          startDate,
          endDate,
          dimensions: ["page"],
          rowLimit: Math.min(params.row_limit * 4, 5000),
        });

        // Filter: high impressions, low CTR
        const opportunities = rows
          .filter((r) => r.impressions >= params.min_impressions && r.ctr < params.max_ctr)
          .sort((a, b) => b.impressions - a.impressions)
          .slice(0, params.row_limit);

        if (opportunities.length === 0) {
          return { content: [{ type: "text", text: "No low-CTR opportunities found matching your criteria. Try lowering min_impressions or raising max_ctr." }] };
        }

        // Calculate click opportunity estimates
        const enriched = opportunities.map((r) => {
          const currentClicks = r.clicks;
          const clicksAt5Pct = Math.round(r.impressions * 0.05);
          const clicksAt10Pct = Math.round(r.impressions * 0.10);
          return {
            page: r.keys[0],
            clicks: r.clicks,
            impressions: r.impressions,
            ctr: r.ctr,
            position: r.position,
            potentialClicksAt5Pct: clicksAt5Pct,
            potentialClicksAt10Pct: clicksAt10Pct,
            additionalClicksAt5Pct: Math.max(0, clicksAt5Pct - currentClicks),
            additionalClicksAt10Pct: Math.max(0, clicksAt10Pct - currentClicks),
          };
        });

        if (params.response_format === ResponseFormat.JSON) {
          const totalAdditional5 = enriched.reduce((sum, r) => sum + r.additionalClicksAt5Pct, 0);
          const totalAdditional10 = enriched.reduce((sum, r) => sum + r.additionalClicksAt10Pct, 0);
          const text = truncateResponse(JSON.stringify({
            opportunities: enriched,
            summary: { totalOpportunities: enriched.length, totalAdditionalClicksAt5Pct: totalAdditional5, totalAdditionalClicksAt10Pct: totalAdditional10 },
            startDate, endDate,
          }, null, 2));
          return { content: [{ type: "text", text }] };
        }

        // Markdown
        const totalAdditional5 = enriched.reduce((sum, r) => sum + r.additionalClicksAt5Pct, 0);
        const totalAdditional10 = enriched.reduce((sum, r) => sum + r.additionalClicksAt10Pct, 0);

        let text = `# CTR Quick Wins (${startDate} to ${endDate})\n\n`;
        text += `**${enriched.length} pages** with ${params.min_impressions}+ impressions and CTR below ${(params.max_ctr * 100).toFixed(0)}%\n\n`;
        text += `**Estimated opportunity:** +${totalAdditional5} clicks at 5% CTR, +${totalAdditional10} clicks at 10% CTR\n\n`;

        const headers = ["Page", "Impressions", "Clicks", "CTR", "Pos", "+Clicks @5%", "+Clicks @10%"];
        const tableRows = enriched.map((r) => [
          r.page,
          String(r.impressions),
          String(r.clicks),
          formatCtr(r.ctr),
          formatPosition(r.position),
          "+" + r.additionalClicksAt5Pct,
          "+" + r.additionalClicksAt10Pct,
        ]);
        text += formatMarkdownTable(headers, tableRows);

        return { content: [{ type: "text", text: truncateResponse(text) }] };
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}
