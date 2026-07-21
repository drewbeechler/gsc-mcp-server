/**
 * Result rendering: inline response vs. file output (R5).
 *
 * One helper, renderResult(), used by every query tool. It serializes a full
 * result set and decides whether to return it inline or write it to a file:
 *
 *  - Writes a file when an explicit output_path is given, OR when the inline
 *    render would exceed INLINE_CHAR_BUDGET.
 *  - When it writes a file, it returns a short summary + a preview of the first
 *    PREVIEW_ROWS rows + the absolute file path + the total row count.
 *  - It NEVER truncates silently — the full set always ends up somewhere
 *    retrievable (inline or on disk).
 *
 * File location (when output_path is not absolute):
 *  - GSC_OUTPUT_DIR env var if set, else ./gsc-exports/ under the server's CWD.
 */

import * as fs from "fs";
import * as path from "path";
import { INLINE_CHAR_BUDGET, PREVIEW_ROWS, ResponseFormat } from "./constants.js";
import { formatMarkdownTable } from "./gsc.js";
import type { OutputFormat } from "./types.js";

export interface RenderOptions {
  /** Tool name, used for auto-generated filenames (e.g. "gsc_query_performance"). */
  toolName: string;
  /** Plain title text (no leading "#"). */
  title: string;
  /** Markdown summary lines rendered under the title. */
  summaryLines?: string[];
  /** Column headers for the table / CSV. */
  headers: string[];
  /** Full result set as pre-formatted string cells. */
  rows: string[][];
  /** Full result set as structured objects (for JSON output). */
  jsonRows: unknown[];
  /** Extra metadata merged into JSON output (dates, dimension, etc.). */
  jsonMeta?: Record<string, unknown>;
  /** Inline response shape. */
  responseFormat: ResponseFormat;
  /** File shape when writing to disk. Default: csv. */
  outputFormat?: OutputFormat;
  /** Explicit file path. Absolute is used as-is; relative resolves against CWD. */
  outputPath?: string;
  /** Message returned when there are zero rows. */
  emptyMessage: string;
}

type ToolResult = { content: Array<{ type: "text"; text: string }> };

export function renderResult(opts: RenderOptions): ToolResult {
  if (opts.rows.length === 0) {
    return text(opts.emptyMessage);
  }

  const inline =
    opts.responseFormat === ResponseFormat.JSON
      ? buildJson(opts, opts.rows.length)
      : buildMarkdown(opts.title, opts.summaryLines, opts.headers, opts.rows);

  const mustWriteFile = Boolean(opts.outputPath) || inline.length > INLINE_CHAR_BUDGET;
  if (!mustWriteFile) {
    return text(inline);
  }

  // Write the full set to disk, return a preview + pointer.
  const ext = opts.outputFormat ?? "csv";
  const filePath = resolveOutputPath(opts.toolName, opts.outputPath, ext);
  const fileContent = serialize(ext, opts);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, fileContent, "utf-8");

  const previewRows = opts.rows.slice(0, PREVIEW_ROWS);
  const preview = buildMarkdown(opts.title, opts.summaryLines, opts.headers, previewRows);
  const note =
    `\n\n---\n\n📄 **Full result set (${opts.rows.length} rows) written to file:**\n` +
    `\`${filePath}\`\n\n` +
    `Format: ${ext}. Showing the first ${previewRows.length} of ${opts.rows.length} rows above — ` +
    `read the file for the complete set.`;

  return text(preview + note);
}

/** Build the inline/preview markdown document. */
function buildMarkdown(
  title: string,
  summaryLines: string[] | undefined,
  headers: string[],
  rows: string[][]
): string {
  let doc = `# ${title}\n\n`;
  if (summaryLines && summaryLines.length > 0) {
    doc += summaryLines.join("\n") + "\n\n";
  }
  doc += formatMarkdownTable(headers, rows);
  return doc;
}

/** Build the inline JSON document. */
function buildJson(opts: RenderOptions, total: number): string {
  return JSON.stringify({ ...opts.jsonMeta, total, rows: opts.jsonRows }, null, 2);
}

/** Serialize the full result set for a file write. */
function serialize(ext: OutputFormat, opts: RenderOptions): string {
  switch (ext) {
    case "json":
      return buildJson(opts, opts.rows.length);
    case "markdown":
      return buildMarkdown(opts.title, opts.summaryLines, opts.headers, opts.rows);
    case "csv":
    default:
      return toCsv(opts.headers, opts.rows);
  }
}

/** RFC-4180-ish CSV: quote cells containing quotes, commas, or newlines. */
function toCsv(headers: string[], rows: string[][]): string {
  const escape = (cell: string): string =>
    /[",\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
  const lines = [headers, ...rows].map((row) => row.map(escape).join(","));
  return lines.join("\n");
}

/** Resolve the output file path, creating a timestamped name if none was given. */
function resolveOutputPath(
  toolName: string,
  outputPath: string | undefined,
  ext: OutputFormat
): string {
  if (outputPath) {
    return path.isAbsolute(outputPath) ? outputPath : path.resolve(process.cwd(), outputPath);
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").replace("T", "_").slice(0, 19);
  return path.join(baseDir(), `${toolName}-${stamp}.${ext}`);
}

function baseDir(): string {
  return process.env.GSC_OUTPUT_DIR || path.join(process.cwd(), "gsc-exports");
}

function text(t: string): ToolResult {
  return { content: [{ type: "text", text: t }] };
}
