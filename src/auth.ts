/**
 * OAuth 2.0 authentication for Google Search Console.
 *
 * Flow:
 * 1. Read client secrets from GSC_OAUTH_SECRETS_FILE
 * 2. Check for cached token at ~/.gsc-mcp/token.json
 * 3. If no cached token: open browser for consent, run local callback server
 * 4. Cache token for subsequent runs; googleapis handles refresh automatically
 */

import { google } from "googleapis";
import { OAuth2Client } from "google-auth-library";
import * as fs from "fs";
import * as path from "path";
import * as http from "http";
import * as url from "url";

const TOKEN_DIR = path.join(
  process.env.HOME ?? process.env.USERPROFILE ?? "~",
  ".gsc-mcp"
);
const TOKEN_PATH = path.join(TOKEN_DIR, "token.json");

// GSC read-only scope
const SCOPES = [
  "https://www.googleapis.com/auth/webmasters.readonly",
];

// Singleton — initialized once, reused across all tool calls
let cachedClient: OAuth2Client | null = null;

/**
 * Get an authenticated OAuth2 client. On first call it goes through
 * the full OAuth flow (or loads cached token). Subsequent calls return
 * the cached client.
 */
export async function getAuthClient(): Promise<OAuth2Client> {
  if (cachedClient) return cachedClient;

  const secretsFile = process.env.GSC_OAUTH_SECRETS_FILE;
  if (!secretsFile) {
    throw new Error(
      "GSC_OAUTH_SECRETS_FILE environment variable is required. " +
      "Set it to the path of your OAuth client_secrets.json from Google Cloud Console."
    );
  }

  if (!fs.existsSync(secretsFile)) {
    throw new Error(
      `OAuth secrets file not found at: ${secretsFile}. ` +
      "Download client_secrets.json from Google Cloud Console > APIs & Services > Credentials."
    );
  }

  const secrets = JSON.parse(fs.readFileSync(secretsFile, "utf-8"));
  // Google's downloaded JSON wraps credentials under "installed" or "web"
  const creds = secrets.installed ?? secrets.web;
  if (!creds) {
    throw new Error(
      "Invalid client_secrets.json format. Expected 'installed' or 'web' key. " +
      "Make sure you downloaded the correct OAuth 2.0 Client ID (Desktop app type)."
    );
  }

  const oauth2Client = new google.auth.OAuth2(
    creds.client_id,
    creds.client_secret,
    "http://localhost:3847/oauth2callback" // fixed redirect for desktop flow
  );

  // Try loading cached token
  if (fs.existsSync(TOKEN_PATH)) {
    const tokenData = JSON.parse(fs.readFileSync(TOKEN_PATH, "utf-8"));
    oauth2Client.setCredentials(tokenData);

    // googleapis will auto-refresh if the access token is expired
    // Listen for new tokens and cache them
    oauth2Client.on("tokens", (tokens) => {
      const existing = JSON.parse(fs.readFileSync(TOKEN_PATH, "utf-8"));
      const merged = { ...existing, ...tokens };
      fs.writeFileSync(TOKEN_PATH, JSON.stringify(merged, null, 2));
    });

    cachedClient = oauth2Client;
    return oauth2Client;
  }

  // No cached token — run interactive OAuth flow
  const code = await runOAuthFlow(oauth2Client);
  const { tokens } = await oauth2Client.getToken(code);
  oauth2Client.setCredentials(tokens);

  // Cache the token
  if (!fs.existsSync(TOKEN_DIR)) {
    fs.mkdirSync(TOKEN_DIR, { recursive: true });
  }
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2));

  // Listen for future token refreshes
  oauth2Client.on("tokens", (newTokens) => {
    const existing = JSON.parse(fs.readFileSync(TOKEN_PATH, "utf-8"));
    const merged = { ...existing, ...newTokens };
    fs.writeFileSync(TOKEN_PATH, JSON.stringify(merged, null, 2));
  });

  cachedClient = oauth2Client;
  return oauth2Client;
}

/**
 * Open browser for OAuth consent and wait for the callback with the auth code.
 * Spins up a temporary local HTTP server on port 3847.
 */
async function runOAuthFlow(oauth2Client: OAuth2Client): Promise<string> {
  const authUrl = oauth2Client.generateAuthUrl({
    access_type: "offline",
    scope: SCOPES,
    prompt: "consent", // force consent to always get refresh_token
  });

  // Dynamic import for ESM-only `open` package
  const open = (await import("open")).default;

  return new Promise<string>((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const parsedUrl = url.parse(req.url ?? "", true);
        if (parsedUrl.pathname !== "/oauth2callback") return;

        const code = parsedUrl.query.code as string | undefined;
        const error = parsedUrl.query.error as string | undefined;

        if (error) {
          res.writeHead(400, { "Content-Type": "text/html" });
          res.end(`<h1>Authorization failed</h1><p>${error}</p><p>You can close this tab.</p>`);
          server.close();
          reject(new Error(`OAuth authorization failed: ${error}`));
          return;
        }

        if (!code) {
          res.writeHead(400, { "Content-Type": "text/html" });
          res.end("<h1>No authorization code received</h1><p>You can close this tab.</p>");
          server.close();
          reject(new Error("No authorization code received from Google"));
          return;
        }

        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(
          "<h1>✅ Authorization successful!</h1>" +
          "<p>You can close this tab and return to your terminal.</p>" +
          "<script>setTimeout(() => window.close(), 2000)</script>"
        );
        server.close();
        resolve(code);
      } catch (err) {
        reject(err);
      }
    });

    server.listen(3847, () => {
      console.error("Opening browser for Google authorization...");
      console.error(`If the browser doesn't open, visit: ${authUrl}`);
      open(authUrl).catch(() => {
        // If open fails (headless env), user can manually visit the URL
        console.error("Could not open browser automatically. Please visit the URL above.");
      });
    });

    // Timeout after 5 minutes
    setTimeout(() => {
      server.close();
      reject(new Error("OAuth flow timed out after 5 minutes. Please try again."));
    }, 5 * 60 * 1000);
  });
}
