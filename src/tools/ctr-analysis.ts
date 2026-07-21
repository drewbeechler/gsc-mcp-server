/**
 * gsc_ctr_analysis — Find quick wins: pages with high impressions but low CTR.
 * These are title/meta description optimization targets.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { resolveDateRange, MAX_ROW_LIMIT } from "../constants.js";
import { executeQuery, getSiteUrl, formatCtr, formatPosition } from "../gsc.js";
import { renderResult } from "../output.js";
import {
  siteUrlField, startDateField, endDateField, daysField, rowLimitField,
  dataStateField, responseFormatField, outputFormatField, outputPathField,
} from "../schema.js";

export function registerCtrAnalysis(server: McpServer): void {
  server.registerTool(
    "gsc_ctr_analysis",
    {
      title: "GSC CTR Analysis",
      description: `Find quick-win SEO opportunities: pages with high impressions but low CTR.

These are your best title tag and meta description targets — pages Google already shows but that don't get clicked.

Defaults & limits: row_limit defaults to 1000 (max 25000). Date range defaults to the last 28 days. Results are sorted by impressions desc. The full page set is scanned before filtering so no high-impression page is missed.

Args include: days, min_impressions (default 100), max_ctr (default 0.05), data_state, output_format, output_path.

Returns pages with CTR flagged plus estimated click opportunity at 5% and 10% CTR.`,
      inputSchema: {
        site_url: siteUrlField,
        start_date: startDateField,
        end_date: endDateField,
        days: daysField,
        min_impressions: z.number().int().min(0).default(100).describe("Minimum impressions threshold. Default 100."),
        max_ctr: z.number().min(0).max(1).default(0.05).describe("Flag pages below this CTR (decimal; 0.05 = 5%). Default 0.05."),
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

        // Scan the full page set (one API call) so no high-impression page is missed.
        const rows = await executeQuery({
          siteUrl, startDate, endDate,
          dimensions: ["page"],
          rowLimit: MAX_ROW_LIMIT,
          dataState: params.data_state,
        });

        const opportunities = rows
          .filter((r) => r.impressions >= params.min_impressions && r.ctr < params.max_ctr)
          .sort((a, b) => b.impressions - a.impressions)
          .slice(0, params.row_limit);

        const enriched = opportunities.map((r) => {
          const clicksAt5 = Math.round(r.impressions * 0.05);
          const clicksAt10 = Math.round(r.impressions * 0.1);
          return {
            page: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position,
            additionalClicksAt5Pct: Math.max(0, clicksAt5 - r.clicks),
            additionalClicksAt10Pct: Math.max(0, clicksAt10 - r.clicks),
          };
        });

        const totalAdd5 = enriched.reduce((s, r) => s + r.additionalClicksAt5Pct, 0);
        const totalAdd10 = enriched.reduce((s, r) => s + r.additionalClicksAt10Pct, 0);

        const headers = ["Page", "Impressions", "Clicks", "CTR", "Pos", "+Clicks @5%", "+Clicks @10%"];
        const tableRows = enriched.map((r) => [
          r.page, String(r.impressions), String(r.clicks), formatCtr(r.ctr), formatPosition(r.position),
          "+" + r.additionalClicksAt5Pct, "+" + r.additionalClicksAt10Pct,
        ]);

        return renderResult({
          toolName: "gsc_ctr_analysis",
          title: `CTR Quick Wins (${startDate} to ${endDate})`,
          summaryLines: [
            `**${enriched.length} pages** with ${params.min_impressions}+ impressions and CTR below ${(params.max_ctr * 100).toFixed(0)}%`,
            `**Estimated opportunity:** +${totalAdd5} clicks at 5% CTR, +${totalAdd10} clicks at 10% CTR`,
          ],
          headers, rows: tableRows, jsonRows: enriched,
          jsonMeta: {
            startDate, endDate,
            summary: { totalOpportunities: enriched.length, totalAdditionalClicksAt5Pct: totalAdd5, totalAdditionalClicksAt10Pct: totalAdd10 },
          },
          responseFormat: params.response_format,
          outputFormat: params.output_format,
          outputPath: params.output_path,
          emptyMessage: "No low-CTR opportunities found. Try lowering min_impressions or raising max_ctr.",
        });
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}
