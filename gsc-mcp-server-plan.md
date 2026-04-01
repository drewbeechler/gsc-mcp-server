# GSC MCP Server — Implementation Plan

**For:** Alloy Partners — SEO & Content Analysis
**Stack:** TypeScript + Node.js (stdio transport)
**Auth:** OAuth 2.0 (desktop app flow, token cached locally)
**Primary site:** `sc-domain:alloypartners.com`
**Multi-site:** Supported via env config for future portfolio use
**Scope:** Read-only. No indexing, no site management writes.

---

## Why TypeScript (not Python)

The MCP skill guide recommends TypeScript as the primary language for MCP servers — better SDK support, static typing, and wider Claude Code compatibility. The original Suganthan repo used the same stack. We're borrowing zero code from it, but the dependency list is nearly identical because it's the right stack for this job:

- `@modelcontextprotocol/sdk` — official Anthropic MCP SDK
- `googleapis` — Google's official Node.js client (handles OAuth + all API calls)
- `zod` — schema validation
- `open` — opens browser for initial OAuth flow (desktop-only, first run)

---

## Project Structure

```
gsc-mcp-server/
├── package.json
├── tsconfig.json
├── README.md
├── .env.example
├── src/
│   ├── index.ts          # Server init, tool registration, stdio transport
│   ├── auth.ts           # OAuth flow, token cache, client singleton
│   ├── gsc.ts            # Shared GSC API client wrapper
│   ├── types.ts          # TypeScript interfaces for all GSC data shapes
│   ├── constants.ts      # API base URL, CHARACTER_LIMIT, date helpers
│   └── tools/
│       ├── query.ts          # Core query_performance tool
│       ├── top-pages.ts      # top_pages tool
│       ├── top-queries.ts    # top_queries tool
│       ├── page-queries.ts   # page_queries tool
│       ├── query-pages.ts    # query_pages tool
│       ├── position-tracker.ts  # position_tracker tool
│       ├── ctr-analysis.ts   # ctr_analysis tool (quick wins)
│       ├── sites.ts          # list_sites tool
│       └── url-inspect.ts    # inspect_url tool
└── dist/                 # Built output
```

---

## Authentication Design

### OAuth Flow (`src/auth.ts`)

1. On first run, read `GSC_OAUTH_SECRETS_FILE` env var for path to `client_secrets.json`
2. Check for cached token at `~/.gsc-mcp/token.json`
3. If no cached token: use `googleapis` OAuth2 client + `open` to launch browser, complete consent flow, cache token
4. On subsequent runs: load cached token, refresh automatically via `googleapis` built-in refresh
5. Return authenticated `google.auth.OAuth2` client — passed as singleton to all tools

### Environment Variables

```
GSC_OAUTH_SECRETS_FILE   Path to OAuth client_secrets.json (required)
GSC_SITE_URL             Default site (e.g., sc-domain:alloypartners.com)
GSC_SITE_URLS            Optional comma-separated list for multi-site (future)
```

### Google Cloud Setup (one-time, documented in README)

1. Create project in Google Cloud Console
2. Enable "Google Search Console API"
3. Create OAuth 2.0 credentials (type: Desktop App)
4. Download `client_secrets.json`
5. Set `GSC_OAUTH_SECRETS_FILE` to point to it
6. Run server once — browser opens, authorize, token cached

> **Service account note:** OAuth is better for a single user on a desktop. Service accounts require granting the SA email access in GSC UI and involve more setup. Switch later if you want headless/scheduled access.

---

## Tool Specifications

All tools are read-only. All support `response_format: "markdown" | "json"` (default: markdown). All support `site_url` param with fallback to `GSC_SITE_URL` env — this enables multi-site use without reconfiguring.

### Core date handling

GSC data lags 2–3 days. All tools default to `last_28_days` if no date range given. Helper in `constants.ts` converts human-readable ranges (`last_7_days`, `last_28_days`, `last_90_days`, `custom`) to `YYYY-MM-DD`.

---

### 1. `gsc_query_performance`
**The power tool.** Direct access to `searchAnalytics.query` with full filter control.

**Inputs:**
```typescript
{
  site_url?: string           // defaults to GSC_SITE_URL
  start_date?: string         // YYYY-MM-DD, default: 28 days ago
  end_date?: string           // YYYY-MM-DD, default: yesterday
  dimensions?: string[]       // ["query", "page", "device", "country", "date"]
  page_filter?: string        // filter to specific URL (contains match)
  query_filter?: string       // filter to specific query (contains match)
  device?: "desktop" | "mobile" | "tablet"
  country?: string            // 3-letter ISO (e.g., "usa")
  row_limit?: number          // 1–25000, default: 100
  start_row?: number          // pagination offset, default: 0
  response_format?: "markdown" | "json"
}
```

**Returns:** rows with keys (dimension values), clicks, impressions, ctr, position

**Use when:** You need raw, flexible queries — Claude can compose complex analyses from this.

---

### 2. `gsc_top_pages`
**Top performing pages by clicks or impressions over a date range.**

**Inputs:**
```typescript
{
  site_url?: string
  start_date?: string
  end_date?: string
  sort_by?: "clicks" | "impressions" | "ctr" | "position"  // default: clicks
  row_limit?: number   // default: 25
  device?: "desktop" | "mobile" | "tablet"
  response_format?: "markdown" | "json"
}
```

**Returns:** Ranked list of pages with clicks, impressions, CTR, avg position

---

### 3. `gsc_top_queries`
**Top queries driving traffic. Identify what you rank for.**

**Inputs:**
```typescript
{
  site_url?: string
  start_date?: string
  end_date?: string
  sort_by?: "clicks" | "impressions" | "position"  // default: clicks
  row_limit?: number   // default: 25
  page_filter?: string   // scope to a specific page
  device?: "desktop" | "mobile" | "tablet"
  response_format?: "markdown" | "json"
}
```

**Returns:** Queries with clicks, impressions, CTR, avg position

---

### 4. `gsc_page_queries`
**Given a specific URL — what queries bring people to it? What does this page rank for?**

**Inputs:**
```typescript
{
  page_url: string    // required — exact or partial URL match
  site_url?: string
  start_date?: string
  end_date?: string
  row_limit?: number   // default: 25
  response_format?: "markdown" | "json"
}
```

**Returns:** Queries driving traffic to that specific page, with ranking data

**Use case:** "What is alloypartners.com/blog/venture-builder ranking for?"

---

### 5. `gsc_query_pages`
**Given a query — which of your pages rank for it?**

**Inputs:**
```typescript
{
  query: string       // required — exact or contains match
  site_url?: string
  start_date?: string
  end_date?: string
  response_format?: "markdown" | "json"
}
```

**Returns:** Pages ranking for that query with position, clicks, impressions

**Use case:** Detect keyword cannibalization — multiple pages competing for same query.

---

### 6. `gsc_position_tracker`
**Track position changes for specific pages and/or queries. Compare two date ranges.**

**Inputs:**
```typescript
{
  site_url?: string
  page_filter?: string    // scope to URL
  query_filter?: string   // scope to query
  current_start?: string  // default: 28 days ago
  current_end?: string    // default: yesterday
  prior_start?: string    // default: 56 days ago
  prior_end?: string      // default: 29 days ago
  row_limit?: number      // default: 25
  response_format?: "markdown" | "json"
}
```

**Returns:** Current vs prior position, delta, click/impression changes, flagged movers (±5 positions)

**Use case:** "What rankings changed significantly last month?"

---

### 7. `gsc_ctr_analysis`
**Find quick wins — pages with high impressions but low CTR. These are your title/meta optimization targets.**

**Inputs:**
```typescript
{
  site_url?: string
  start_date?: string
  end_date?: string
  min_impressions?: number   // default: 100 (filter out noise)
  max_ctr?: number           // default: 0.05 (5%) — flag below this
  row_limit?: number         // default: 25
  response_format?: "markdown" | "json"
}
```

**Returns:** Pages sorted by impression volume with CTR flagged, estimated click opportunity if CTR improved to 5% / 10%

**Use case:** "Where can we improve titles/meta descriptions for quick traffic gains?"

---

### 8. `gsc_list_sites`
**List all GSC properties the authenticated account has access to.**

**Inputs:**
```typescript
{
  response_format?: "markdown" | "json"
}
```

**Returns:** Site URLs with permission levels

**Use case:** Portfolio companies — confirm which sites are accessible before querying.

---

### 9. `gsc_inspect_url`
**Check Google's index status for a specific URL.**

**Inputs:**
```typescript
{
  url: string         // required — full URL to inspect
  site_url?: string   // the GSC property it belongs to
  response_format?: "markdown" | "json"
}
```

**Returns:** Coverage state (indexed/not indexed), crawl status, last crawl date, AMP/mobile-friendly status, any issues

---

## Shared Infrastructure

### `src/gsc.ts` — API client wrapper
- Singleton `googleapis` search console client
- Shared `executeQuery()` function that handles pagination, auth, and error normalization
- All tools import from this — no duplicated axios/fetch calls

### `src/constants.ts`
- `CHARACTER_LIMIT = 25000` — truncate large responses with message
- `DEFAULT_ROW_LIMIT = 25`
- `date helpers` — `getDateRange(preset)` returns `{ start_date, end_date }`
- `GSC API base URLs` for both webmasters v3 and searchconsole v1

### `src/types.ts`
- `SearchAnalyticsRow` interface
- `GSCQueryParams` interface
- `PerformanceData` — normalized output shape used across all tools
- `SiteEntry`, `UrlInspectionResult` interfaces

### Error handling
All tools catch and normalize:
- `401` / `403` — auth errors with token refresh guidance
- `429` — rate limit with retry suggestion
- `404` — site not found (common when `site_url` is wrong format)
- `400` — invalid date range or dimension combo

---

## Claude Desktop Config

After building, add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "gsc": {
      "command": "node",
      "args": ["/path/to/gsc-mcp-server/dist/index.js"],
      "env": {
        "GSC_OAUTH_SECRETS_FILE": "/path/to/client_secrets.json",
        "GSC_SITE_URL": "sc-domain:alloypartners.com"
      }
    }
  }
}
```

---

## Build & Test

```bash
npm install
npm run build        # tsc → dist/
node dist/index.js   # first run triggers OAuth browser flow
npx @modelcontextprotocol/inspector dist/index.js   # test tools interactively
```

---

## What's Intentionally Excluded

| Feature | Reason |
|---|---|
| Indexing API (submit URLs) | Not needed now, easy to add later |
| Sitemaps management | Not part of core use case |
| Multi-site dashboard | Future — `gsc_list_sites` + `site_url` param on every tool already scaffolds this |
| Hallucination guardrail wrapper | Keep it simple — Claude's tool use is reliable enough; the `gsc_query_performance` raw tool serves as self-verification |
| Scheduled reporting | Separate concern — can pipe tool output into a scheduled job later |

---

## Handoff Notes for Claude Code (or new session)

**Context to load:**
- This plan document
- `https://developers.google.com/webmaster-tools/v1/searchanalytics/query` — full API reference
- `https://developers.google.com/webmaster-tools/v1/api_reference_index` — all endpoints
- The mcp-builder skill at `/mnt/.claude/skills/mcp-builder/SKILL.md` and its reference files

**Key decisions already made:**
- TypeScript, stdio transport, read-only scope
- OAuth with `googleapis` library (handles token refresh natively — no custom refresh logic needed)
- `site_url` param on every tool (defaults to env var) — this is the multi-site hook
- No wrapper metadata layer — clean tool outputs only
- `gsc_query_performance` is the raw power tool; all other tools are convenience wrappers over the same `searchAnalytics.query` endpoint

**Build this in order:**
1. `auth.ts` — get OAuth working and token caching solid first
2. `gsc.ts` — shared query executor
3. `types.ts` + `constants.ts`
4. `gsc_query_performance` tool — test end-to-end before building the rest
5. Remaining tools in order listed above (each is a thin wrapper)
6. `index.ts` — wire everything together
7. Build + test with MCP Inspector
8. Write README with setup steps

**Estimated complexity:** Medium-low. The `googleapis` library handles 80% of the hard stuff. Most tools are 30–50 lines each. Auth is the one part that needs careful testing on first run.
