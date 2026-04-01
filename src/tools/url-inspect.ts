/**
 * gsc_inspect_url — Check Google's index status for a specific URL.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ResponseFormat, truncateResponse } from "../constants.js";
import { inspectUrl, getSiteUrl } from "../gsc.js";

export function registerInspectUrl(server: McpServer): void {
  server.registerTool(
    "gsc_inspect_url",
    {
      title: "GSC Inspect URL",
      description: `Check Google's index status for a specific URL.

Returns coverage state, crawl info, mobile usability, and rich results status.

Args:
  - url (string, required): The full URL to inspect (e.g., https://alloypartners.com/blog/venture-builder).
  - site_url (string, optional): The GSC property it belongs to. Defaults to GSC_SITE_URL env var.
  - response_format (string, optional): "markdown" or "json". Default: "markdown".

Returns:
  Index status (indexed/not indexed), crawl state, last crawl date, mobile usability, rich results, and any issues.`,
      inputSchema: {
        url: z.string().url().describe("Full URL to inspect"),
        site_url: z.string().optional().describe("GSC property URL this page belongs to"),
        response_format: z.nativeEnum(ResponseFormat).default(ResponseFormat.MARKDOWN).describe("Output format"),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params) => {
      try {
        const siteUrl = getSiteUrl(params.site_url);
        const result = await inspectUrl(params.url, siteUrl);

        if (params.response_format === ResponseFormat.JSON) {
          const text = truncateResponse(JSON.stringify(result, null, 2));
          return { content: [{ type: "text", text }] };
        }

        // Parse the nested result structure for markdown
        const inspection = result.inspectionResult as Record<string, unknown> | undefined;
        if (!inspection) {
          return { content: [{ type: "text", text: "No inspection result returned for this URL." }] };
        }

        const indexStatus = inspection.indexStatusResult as Record<string, unknown> | undefined;
        const mobileUsability = inspection.mobileUsabilityResult as Record<string, unknown> | undefined;
        const richResults = inspection.richResultsResult as Record<string, unknown> | undefined;

        let text = `# URL Inspection: ${params.url}\n\n`;

        // Index Status
        text += `## Index Status\n`;
        if (indexStatus) {
          text += `- **Verdict:** ${indexStatus.verdict ?? "unknown"}\n`;
          text += `- **Coverage State:** ${indexStatus.coverageState ?? "unknown"}\n`;
          text += `- **Indexing State:** ${indexStatus.indexingState ?? "unknown"}\n`;
          text += `- **Page Fetch State:** ${indexStatus.pageFetchState ?? "unknown"}\n`;
          text += `- **Robots.txt State:** ${indexStatus.robotsTxtState ?? "unknown"}\n`;
          if (indexStatus.lastCrawlTime) text += `- **Last Crawl:** ${indexStatus.lastCrawlTime}\n`;
          if (indexStatus.crawledAs) text += `- **Crawled As:** ${indexStatus.crawledAs}\n`;
          if (indexStatus.googleCanonical) text += `- **Google Canonical:** ${indexStatus.googleCanonical}\n`;
          if (indexStatus.userCanonical) text += `- **User Canonical:** ${indexStatus.userCanonical}\n`;
        } else {
          text += `No index status data available.\n`;
        }

        // Mobile Usability
        text += `\n## Mobile Usability\n`;
        if (mobileUsability) {
          text += `- **Verdict:** ${mobileUsability.verdict ?? "unknown"}\n`;
          const issues = mobileUsability.issues as Array<Record<string, unknown>> | undefined;
          if (issues && issues.length > 0) {
            text += `- **Issues:**\n`;
            for (const issue of issues) {
              text += `  - ${issue.issueType}: ${issue.message} (${issue.severity})\n`;
            }
          }
        } else {
          text += `No mobile usability data available.\n`;
        }

        // Rich Results
        if (richResults) {
          text += `\n## Rich Results\n`;
          text += `- **Verdict:** ${richResults.verdict ?? "unknown"}\n`;
          const detected = richResults.detectedItems as Array<Record<string, unknown>> | undefined;
          if (detected && detected.length > 0) {
            for (const item of detected) {
              text += `- **${item.richResultType}**\n`;
            }
          }
        }

        return { content: [{ type: "text", text: truncateResponse(text) }] };
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}
