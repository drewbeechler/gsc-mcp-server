#!/usr/bin/env node
/**
 * GSC MCP Server — Google Search Console data access for Claude.
 *
 * Read-only MCP server providing SEO performance data: rankings, clicks,
 * impressions, CTR analysis, position tracking, and URL inspection.
 *
 * Uses stdio transport for local Claude Code / Claude Desktop integration.
 */

import "dotenv/config";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

// Tool registrations
import { registerQueryPerformance } from "./tools/query.js";
import { registerTopPages } from "./tools/top-pages.js";
import { registerTopQueries } from "./tools/top-queries.js";
import { registerPageQueries } from "./tools/page-queries.js";
import { registerQueryPages } from "./tools/query-pages.js";
import { registerPositionTracker } from "./tools/position-tracker.js";
import { registerComparePerformance } from "./tools/compare.js";
import { registerCtrAnalysis } from "./tools/ctr-analysis.js";
import { registerListSites } from "./tools/sites.js";
import { registerInspectUrl } from "./tools/url-inspect.js";

const server = new McpServer({
  name: "gsc-mcp-server",
  version: "1.0.0",
});

// Register all tools
registerQueryPerformance(server);
registerTopPages(server);
registerTopQueries(server);
registerPageQueries(server);
registerQueryPages(server);
registerPositionTracker(server);
registerComparePerformance(server);
registerCtrAnalysis(server);
registerListSites(server);
registerInspectUrl(server);

// Start server with stdio transport
async function main(): Promise<void> {
  // Validate required env var exists (warn, don't crash — auth will fail with a clear message later)
  if (!process.env.GSC_OAUTH_SECRETS_FILE) {
    console.error(
      "WARNING: GSC_OAUTH_SECRETS_FILE environment variable is not set. " +
      "Authentication will fail until you set it to the path of your OAuth client_secrets.json."
    );
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("GSC MCP Server running via stdio");
}

main().catch((error) => {
  console.error("Fatal error starting GSC MCP Server:", error);
  process.exit(1);
});
