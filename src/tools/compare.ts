/**
 * gsc_compare_performance — First-class period-over-period comparison (R6)
 * and rolling-baseline analysis (R7).
 *
 * Modes (auto-selected):
 *   1. Explicit comparison: pass compare_start + compare_end.
 *   2. Rolling baseline: pass baseline_periods: N (averages the N prior equal-length windows).
 *   3. Default: compares the current window against the immediately-preceding equal-length window.
 *
 * Returns per-dimension rows with current vs prior (or baseline-average)
 * impressions, clicks, CTR, position, and the deltas — sorted by the chosen
 * metric's change. Missing keys on either side count as zero (new / lost).
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { resolveDateRange, formatDate } from "../constants.js";
import { executeQuery, getSiteUrl, buildFilters, formatCtr, formatPosition } from "../gsc.js";
import { renderResult } from "../output.js";
import {
  siteUrlField, daysField, dimensionsField,
  pageFilterField, pageFilterOperatorField, queryFilterField, queryFilterOperatorField,
  deviceField, countryField, rowLimitField, fetchAllField, sortByField, sortOrderField,
  dataStateField, responseFormatField, outputFormatField, outputPathField,
} from "../schema.js";
import type { SearchAnalyticsRow, SortMetric } from "../types.js";

const MS_PER_DAY = 86_400_000;
// Delimiter for composite dimension keys — a control char that won't appear in queries/URLs.
const KEY_SEP = "";

export function registerComparePerformance(server: McpServer): void {
  server.registerTool(
    "gsc_compare_performance",
    {
      title: "GSC Compare Performance",
      description: `Compare Search Console performance between two periods, or against a rolling baseline.

The single best tool for "what changed?" — week-over-week, vs last month, or vs a multi-week average.

Modes (auto-selected):
  - Explicit: set compare_start + compare_end for the prior window.
  - Rolling baseline: set baseline_periods: N to average the N preceding equal-length windows.
  - Default: current window vs the immediately-preceding equal-length window.

The current window is set by days (default 28) or current_start/current_end.

Sorting: sort_by picks the metric (impressions/clicks/ctr/position); rows are ranked by that metric's signed change. sort_order desc = biggest gains first, asc = biggest drops first (use asc to diagnose declines).

Defaults & limits: row_limit 1000 (max 25000); use fetch_all for very large sets. Large results write to a file.

Returns per-dimension current, prior (or baseline avg), and deltas for impressions, clicks, CTR, and position.`,
      inputSchema: {
        site_url: siteUrlField,
        dimensions: dimensionsField,
        current_start: z.string().optional().describe("Current window start YYYY-MM-DD. Overrides days."),
        current_end: z.string().optional().describe("Current window end YYYY-MM-DD. Defaults to ~3 days ago."),
        days: daysField,
        compare_start: z.string().optional().describe("Prior window start YYYY-MM-DD (explicit comparison mode)."),
        compare_end: z.string().optional().describe("Prior window end YYYY-MM-DD (explicit comparison mode)."),
        baseline_periods: z.number().int().min(1).optional()
          .describe("Rolling-baseline mode: average this many preceding equal-length windows (e.g. 6 for a 6-week average)."),
        page_filter: pageFilterField,
        page_filter_operator: pageFilterOperatorField,
        query_filter: queryFilterField,
        query_filter_operator: queryFilterOperatorField,
        device: deviceField,
        country: countryField,
        sort_by: sortByField,
        sort_order: sortOrderField,
        row_limit: rowLimitField,
        fetch_all: fetchAllField,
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
        const dimensions = params.dimensions ?? ["query"];

        // Current window.
        const current = resolveDateRange({
          days: params.days, startDate: params.current_start, endDate: params.current_end,
        });
        const windowLen =
          Math.round((Date.parse(current.endDate) - Date.parse(current.startDate)) / MS_PER_DAY) + 1;

        // Determine the prior window(s) and the mode label.
        let priorWindows: Array<{ startDate: string; endDate: string }>;
        let modeLabel: string;
        if (params.compare_start && params.compare_end) {
          priorWindows = [{ startDate: params.compare_start, endDate: params.compare_end }];
          modeLabel = `vs ${params.compare_start}…${params.compare_end}`;
        } else if (params.baseline_periods && params.baseline_periods > 0) {
          priorWindows = precedingWindows(current.startDate, windowLen, params.baseline_periods);
          modeLabel = `vs ${params.baseline_periods}-period rolling average (${windowLen}d each)`;
        } else {
          priorWindows = precedingWindows(current.startDate, windowLen, 1);
          modeLabel = `vs prior ${windowLen}d (${priorWindows[0].startDate}…${priorWindows[0].endDate})`;
        }

        const filters = buildFilters({
          pageFilter: params.page_filter, pageOperator: params.page_filter_operator,
          queryFilter: params.query_filter, queryOperator: params.query_filter_operator,
          device: params.device, country: params.country,
        });

        const fetchWindow = (w: { startDate: string; endDate: string }) =>
          executeQuery({
            siteUrl, startDate: w.startDate, endDate: w.endDate,
            dimensions, dimensionFilterGroups: filters,
            rowLimit: params.row_limit, fetchAll: params.fetch_all, dataState: params.data_state,
          });

        // Fetch current + all prior windows concurrently.
        const [currentRows, ...priorRowsPerPeriod] = await Promise.all([
          fetchWindow(current), ...priorWindows.map(fetchWindow),
        ]);

        const keyOf = (r: SearchAnalyticsRow) => r.keys.join(KEY_SEP);
        const currentMap = new Map(currentRows.map((r) => [keyOf(r), r]));

        // Aggregate the prior side per key: mean volume across periods (0 when
        // absent), impression-weighted CTR, and mean position over present periods.
        const nPeriods = priorWindows.length;
        const priorAgg = aggregatePrior(priorRowsPerPeriod, keyOf, nPeriods);

        // Union of all keys seen on either side.
        const allKeys = new Set<string>([...currentMap.keys(), ...priorAgg.keys()]);

        const sortBy = params.sort_by as SortMetric;
        const rowsData = [...allKeys].map((key) => {
          const cur = currentMap.get(key);
          const prior = priorAgg.get(key);
          const keys = (cur?.keys ?? prior?.keys ?? key.split(KEY_SEP));
          const c = {
            clicks: cur?.clicks ?? 0, impressions: cur?.impressions ?? 0,
            ctr: cur?.ctr ?? 0, position: cur?.position ?? null as number | null,
          };
          const p = {
            clicks: prior?.clicks ?? 0, impressions: prior?.impressions ?? 0,
            ctr: prior?.ctr ?? 0, position: prior?.position ?? null,
          };
          return {
            keys,
            clicks: c.clicks, priorClicks: p.clicks, deltaClicks: c.clicks - p.clicks,
            impressions: c.impressions, priorImpressions: p.impressions, deltaImpressions: c.impressions - p.impressions,
            ctr: c.ctr, priorCtr: p.ctr, deltaCtr: c.ctr - p.ctr,
            position: c.position, priorPosition: p.position,
            deltaPosition: c.position !== null && p.position !== null ? c.position - p.position : null,
          };
        });

        // Sort by the chosen metric's signed delta.
        const deltaFor = (r: (typeof rowsData)[number]): number => {
          switch (sortBy) {
            case "clicks": return r.deltaClicks;
            case "ctr": return r.deltaCtr;
            case "position": return r.deltaPosition ?? 0;
            case "impressions":
            default: return r.deltaImpressions;
          }
        };
        rowsData.sort((a, b) => deltaFor(a) - deltaFor(b));
        if (params.sort_order === "desc") rowsData.reverse();
        const sorted = rowsData.slice(0, params.row_limit);

        const priorLabel = nPeriods > 1 ? "avg" : "prior";
        const dimHeaders = dimensions.map((d) => d.charAt(0).toUpperCase() + d.slice(1));
        const headers = [
          ...dimHeaders,
          "Impr", `Impr (${priorLabel})`, "Δ Impr", "Δ Impr %",
          "Clicks", `Clicks (${priorLabel})`, "Δ Clicks",
          "CTR", `CTR (${priorLabel})`,
          "Pos", `Pos (${priorLabel})`, "Δ Pos",
        ];
        const tableRows = sorted.map((r) => [
          ...r.keys,
          String(r.impressions), String(Math.round(r.priorImpressions)), signed(Math.round(r.deltaImpressions)),
          pct(r.impressions, r.priorImpressions),
          String(r.clicks), String(Math.round(r.priorClicks)), signed(Math.round(r.deltaClicks)),
          formatCtr(r.ctr), formatCtr(r.priorCtr),
          r.position !== null ? formatPosition(r.position) : "—",
          r.priorPosition !== null ? formatPosition(r.priorPosition) : "—",
          r.deltaPosition !== null ? signed(Number(r.deltaPosition.toFixed(1))) : "—",
        ]);

        return renderResult({
          toolName: "gsc_compare_performance",
          title: `Performance Comparison: ${current.startDate}…${current.endDate} ${modeLabel}`,
          summaryLines: [
            `**${sorted.length} rows** (of ${allKeys.size}) · dimension: ${dimensions.join(", ")} · sorted by Δ ${sortBy} ${params.sort_order}`,
            nPeriods > 1 ? `Prior columns are the average across ${nPeriods} periods.` : "",
          ].filter(Boolean),
          headers, rows: tableRows, jsonRows: sorted,
          jsonMeta: {
            currentPeriod: current,
            priorPeriods: priorWindows,
            baselinePeriods: nPeriods,
            dimensions, sortBy, sortOrder: params.sort_order,
          },
          responseFormat: params.response_format,
          outputFormat: params.output_format,
          outputPath: params.output_path,
          emptyMessage: "No data found for the specified periods.",
        });
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}

/** Build N equal-length windows immediately preceding `startDateStr`, back to back. */
function precedingWindows(
  startDateStr: string,
  lengthDays: number,
  count: number
): Array<{ startDate: string; endDate: string }> {
  const windows: Array<{ startDate: string; endDate: string }> = [];
  let cursorStart = startDateStr;
  for (let i = 0; i < count; i++) {
    const end = new Date(cursorStart);
    end.setDate(end.getDate() - 1);
    const start = new Date(end);
    start.setDate(start.getDate() - (lengthDays - 1));
    const w = { startDate: formatDate(start), endDate: formatDate(end) };
    windows.push(w);
    cursorStart = w.startDate;
  }
  return windows;
}

interface PriorAggEntry {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number | null;
}

/**
 * Aggregate the prior side across N periods:
 *  - clicks/impressions: mean over N (absent period counts as 0)
 *  - ctr: impression-weighted (Σclicks / Σimpressions)
 *  - position: mean over the periods where the key was present
 */
function aggregatePrior(
  periods: SearchAnalyticsRow[][],
  keyOf: (r: SearchAnalyticsRow) => string,
  n: number
): Map<string, PriorAggEntry> {
  const sums = new Map<
    string,
    { keys: string[]; clicks: number; impressions: number; posSum: number; posCount: number }
  >();
  for (const period of periods) {
    for (const r of period) {
      const k = keyOf(r);
      const entry = sums.get(k) ?? { keys: r.keys, clicks: 0, impressions: 0, posSum: 0, posCount: 0 };
      entry.clicks += r.clicks;
      entry.impressions += r.impressions;
      if (r.position > 0) {
        entry.posSum += r.position;
        entry.posCount += 1;
      }
      sums.set(k, entry);
    }
  }
  const out = new Map<string, PriorAggEntry>();
  for (const [k, e] of sums) {
    out.set(k, {
      keys: e.keys,
      clicks: e.clicks / n,
      impressions: e.impressions / n,
      ctr: e.impressions > 0 ? e.clicks / e.impressions : 0,
      position: e.posCount > 0 ? e.posSum / e.posCount : null,
    });
  }
  return out;
}

/** Signed number string: +5, -3, 0. */
function signed(n: number): string {
  return (n > 0 ? "+" : "") + n;
}

/** Percent-change string vs a prior value. */
function pct(current: number, prior: number): string {
  if (prior === 0) return current > 0 ? "new" : "—";
  const p = ((current - prior) / prior) * 100;
  return (p > 0 ? "+" : "") + p.toFixed(1) + "%";
}
