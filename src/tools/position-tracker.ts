/**
 * gsc_position_tracker — Compare two date ranges to track ranking changes.
 * Flags significant movers (±5 positions).
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ResponseFormat, formatDate, DATA_LAG_DAYS } from "../constants.js";
import { executeQuery, getSiteUrl, buildFilters, formatMarkdownTable, formatPosition } from "../gsc.js";
import { rowLimitField } from "../schema.js";
import type { SearchAnalyticsRow } from "../types.js";

export function registerPositionTracker(server: McpServer): void {
  server.registerTool(
    "gsc_position_tracker",
    {
      title: "GSC Position Tracker",
      description: `Track ranking position changes by comparing two date ranges.

Flags significant movers with ±5 or more position changes. Great for monitoring SEO impact after content or technical changes.

Args:
  - site_url (string, optional): GSC property URL. Defaults to GSC_SITE_URL env var.
  - page_filter (string, optional): Scope to URLs containing this string.
  - query_filter (string, optional): Scope to queries containing this string.
  - current_start / current_end (string, optional): Current period. Default: last N days (see days).
  - prior_start / prior_end (string, optional): Prior period. Default: the N days immediately before the current period.
  - days (number, optional): Window length for each period when dates aren't given. Default: 28.
  - row_limit (number, optional): Max rows. Default: 1000 (max 25000).
  - response_format (string, optional): "markdown" or "json". Default: "markdown".

Note: for richer per-metric deltas (impressions/clicks/CTR + %change) and rolling baselines, prefer gsc_compare_performance.

Returns:
  Current vs prior position, delta, click/impression changes. Significant movers (±5 positions) are flagged.`,
      inputSchema: {
        site_url: z.string().optional().describe("GSC property URL"),
        page_filter: z.string().optional().describe("Scope to URLs containing this string"),
        query_filter: z.string().optional().describe("Scope to queries containing this string"),
        current_start: z.string().optional().describe("Current period start YYYY-MM-DD"),
        current_end: z.string().optional().describe("Current period end YYYY-MM-DD"),
        prior_start: z.string().optional().describe("Prior period start YYYY-MM-DD"),
        prior_end: z.string().optional().describe("Prior period end YYYY-MM-DD"),
        days: z.number().int().min(1).default(28).describe("Window length in days for each period when dates aren't given. Default 28."),
        row_limit: rowLimitField,
        response_format: z.nativeEnum(ResponseFormat).default(ResponseFormat.MARKDOWN).describe("Output format"),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params) => {
      try {
        const siteUrl = getSiteUrl(params.site_url);

        // Calculate date ranges
        const now = new Date();
        const lagEnd = new Date(now);
        lagEnd.setDate(lagEnd.getDate() - DATA_LAG_DAYS);

        const windowDays = params.days;
        const currentEnd = params.current_end ?? formatDate(lagEnd);
        const currentStartDate = new Date(currentEnd);
        currentStartDate.setDate(currentStartDate.getDate() - (windowDays - 1));
        const currentStart = params.current_start ?? formatDate(currentStartDate);

        const priorEndDate = new Date(currentStart);
        priorEndDate.setDate(priorEndDate.getDate() - 1);
        const priorEnd = params.prior_end ?? formatDate(priorEndDate);
        const priorStartDate = new Date(priorEnd);
        priorStartDate.setDate(priorStartDate.getDate() - (windowDays - 1));
        const priorStart = params.prior_start ?? formatDate(priorStartDate);

        const filters = buildFilters({
          pageFilter: params.page_filter,
          queryFilter: params.query_filter,
        });

        // Determine dimension based on filters provided
        const dimension = params.page_filter ? "query" : "page";

        // Fetch both periods in parallel
        const [currentRows, priorRows] = await Promise.all([
          executeQuery({
            siteUrl, startDate: currentStart, endDate: currentEnd,
            dimensions: [dimension], dimensionFilterGroups: filters, rowLimit: params.row_limit,
          }),
          executeQuery({
            siteUrl, startDate: priorStart, endDate: priorEnd,
            dimensions: [dimension], dimensionFilterGroups: filters, rowLimit: params.row_limit,
          }),
        ]);

        // Build a map of prior data for comparison
        const priorMap = new Map<string, SearchAnalyticsRow>();
        for (const row of priorRows) {
          priorMap.set(row.keys[0], row);
        }

        // Compute deltas
        const comparisons = currentRows.map((current) => {
          const key = current.keys[0];
          const prior = priorMap.get(key);
          const positionDelta = prior ? prior.position - current.position : 0; // positive = improved
          const clicksDelta = prior ? current.clicks - prior.clicks : current.clicks;
          const impressionsDelta = prior ? current.impressions - prior.impressions : current.impressions;
          return {
            key,
            currentPosition: current.position,
            priorPosition: prior?.position ?? null,
            positionDelta,
            currentClicks: current.clicks,
            clicksDelta,
            currentImpressions: current.impressions,
            impressionsDelta,
            ctr: current.ctr,
            isSignificant: Math.abs(positionDelta) >= 5,
          };
        });

        if (comparisons.length === 0) {
          return { content: [{ type: "text", text: "No data found for the specified periods." }] };
        }

        if (params.response_format === ResponseFormat.JSON) {
          const text = JSON.stringify({
            currentPeriod: { start: currentStart, end: currentEnd },
            priorPeriod: { start: priorStart, end: priorEnd },
            dimension,
            comparisons,
          }, null, 2);
          return { content: [{ type: "text", text }] };
        }

        // Markdown
        let text = `# Position Tracker\n`;
        text += `**Current:** ${currentStart} to ${currentEnd} | **Prior:** ${priorStart} to ${priorEnd}\n\n`;

        const significantMovers = comparisons.filter((c) => c.isSignificant);
        if (significantMovers.length > 0) {
          text += `## 🔥 Significant Movers (±5 positions)\n\n`;
          const headers = [dimension === "page" ? "Page" : "Query", "Position", "Change", "Clicks Δ"];
          const movedRows = significantMovers
            .sort((a, b) => Math.abs(b.positionDelta) - Math.abs(a.positionDelta))
            .map((c) => [
              c.key,
              formatPosition(c.currentPosition),
              (c.positionDelta > 0 ? "↑" : "↓") + Math.abs(c.positionDelta).toFixed(1),
              (c.clicksDelta >= 0 ? "+" : "") + c.clicksDelta,
            ]);
          text += formatMarkdownTable(headers, movedRows);
          text += "\n\n";
        }

        text += `## All Results\n\n`;
        const headers = [dimension === "page" ? "Page" : "Query", "Pos (now)", "Pos (prior)", "Δ", "Clicks", "Clicks Δ"];
        const tableRows = comparisons.map((c) => [
          c.key,
          formatPosition(c.currentPosition),
          c.priorPosition !== null ? formatPosition(c.priorPosition) : "new",
          c.positionDelta !== 0 ? ((c.positionDelta > 0 ? "+" : "") + c.positionDelta.toFixed(1)) : "—",
          String(c.currentClicks),
          (c.clicksDelta >= 0 ? "+" : "") + c.clicksDelta,
        ]);
        text += formatMarkdownTable(headers, tableRows);

        return { content: [{ type: "text", text }] };
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}
