/**
 * gsc_list_sites — List all GSC properties the authenticated account can access.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ResponseFormat, truncateResponse } from "../constants.js";
import { listSites, formatMarkdownTable } from "../gsc.js";

export function registerListSites(server: McpServer): void {
  server.registerTool(
    "gsc_list_sites",
    {
      title: "GSC List Sites",
      description: `List all Google Search Console properties your account has access to.

Use this to confirm which sites are available before querying, especially useful for portfolio companies or multi-site setups.

Args:
  - response_format (string, optional): "markdown" or "json". Default: "markdown".

Returns:
  Site URLs with permission levels (siteOwner, siteFullUser, siteRestrictedUser, siteUnverifiedUser).`,
      inputSchema: {
        response_format: z.nativeEnum(ResponseFormat).default(ResponseFormat.MARKDOWN).describe("Output format"),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params) => {
      try {
        const sites = await listSites();

        if (sites.length === 0) {
          return { content: [{ type: "text", text: "No Search Console properties found for this account." }] };
        }

        if (params.response_format === ResponseFormat.JSON) {
          const text = truncateResponse(JSON.stringify({ sites, total: sites.length }, null, 2));
          return { content: [{ type: "text", text }] };
        }

        let text = `# Search Console Properties\n\n`;
        text += `**${sites.length} sites** accessible\n\n`;

        const headers = ["Site URL", "Permission"];
        const tableRows = sites.map((s) => [s.siteUrl, s.permissionLevel]);
        text += formatMarkdownTable(headers, tableRows);

        return { content: [{ type: "text", text }] };
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    }
  );
}
