import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { createCatalogApi } from "./catalog-api.mjs";
import { seedPublicCatalog } from "./catalog-seed.mjs";
import { openDatabase } from "./database.mjs";
import { openPostgresDatabase } from "./postgres-database.mjs";
import { createMatchApi } from "./match-api.mjs";
import { createAuthApi } from "./auth-api.mjs";
import { createWorkspaceApi } from "./workspace-api.mjs";

const host = process.env.POCKET_HOST || "127.0.0.1";
const port = Number(process.env.PORT ?? 4173);
const openAdmin = process.argv.includes("--open-admin");
const openOnStart = openAdmin || process.argv.includes("--open");
const configuredToken = process.env.POCKET_ADMIN_TOKEN?.trim() ?? "";
const loopback = ["127.0.0.1", "localhost", "::1"].includes(host);
const localToken = openOnStart && loopback && (openAdmin || !configuredToken) ? randomBytes(24).toString("base64url") : "";
const launchTicket = openAdmin && loopback ? randomBytes(24).toString("base64url") : "";
const appOrigin = process.env.POCKET_APP_ORIGIN?.trim() || process.env.RENDER_EXTERNAL_URL?.trim() || "";
const addressHost = host === "0.0.0.0" ? "127.0.0.1" : host.includes(":") ? `[${host}]` : host;
const legacyCatalogPath = process.env.POCKET_CATALOG_PATH || fileURLToPath(new URL(".data/catalog.json", import.meta.url));
const databasePath = process.env.POCKET_DATABASE_PATH || fileURLToPath(new URL(".data/pocket-tactician.sqlite", import.meta.url));
const databaseUrl = process.env.DATABASE_URL?.trim() || "";
const hostedOnRender = process.env.RENDER === "true" || Boolean(process.env.RENDER_EXTERNAL_URL?.trim());
const aiKey = process.env.GEMINI_API_KEY?.trim();
const aiModel = process.env.POCKET_AI_MODEL?.trim();
const ollamaModel = process.env.POCKET_OLLAMA_MODEL?.trim();
let catalogApi;
let matchApi;
let auth;
let workspaceApi;
const publicFiles = new Set([
  "index.html",
  "styles.css",
  "report.css",
  "custom-form.css",
  "matchcast.css",
  "admin.css",
  "app.mjs",
  "ui.mjs",
  "builder.mjs",
  "player-profiles.mjs",
  "custom-player.mjs",
  "custom-form.mjs",
  "squads.mjs",
  "team-workspace.mjs",
  "tactics-note.mjs",
  "simulation.mjs",
  "report.mjs",
  "matchcast.mjs",
  "match-pitch.mjs",
  "admin.mjs",
  "roster-import.mjs",
  "views.mjs",
  "manifest.webmanifest",
  "sw.js",
  "assets/icon-192.png",
  "assets/icon-512.png",
  "assets/stadium.jpg",
]);
const contentTypes = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  webmanifest: "application/manifest+json; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
};

function sendStatus(response, code, message) {
  response.writeHead(code, { "Content-Type": "text/plain; charset=utf-8" });
  response.end(message);
}

const server = createServer({ headersTimeout: 10000, requestTimeout: 30000 }, async (request, response) => {
  const path = (request.url ?? "").split("?", 1)[0];
  if (path.startsWith("/api/")) {
    if (await auth.handle(request, response, path) || await workspaceApi(request, response, path)
        || await matchApi(request, response, path) || await catalogApi(request, response, path)) return;
    sendStatus(response, 404, "Not found");
    return;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    response.setHeader("Allow", "GET, HEAD");
    sendStatus(response, 405, "Method not allowed");
    return;
  }

  if (path === "/healthz") {
    response.setHeader("Cache-Control", "no-store");
    sendStatus(response, 200, "OK");
    return;
  }

  // Match only explicit public paths. Source files, local settings, and paths
  // that would require normalization all return 404.
  const file = path === "/" ? "index.html" : path.substring(1);
  if (!path.startsWith("/") || !publicFiles.has(file)) {
    sendStatus(response, 404, "Not found");
    return;
  }

  try {
    const contents = await readFile(new URL(file, import.meta.url));
    const extension = file.split(".").at(-1);
    response.writeHead(200, {
      "Content-Type": contentTypes[extension],
      "Content-Length": contents.length,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(request.method === "HEAD" ? undefined : contents);
  } catch (error) {
    if (error.code === "ENOENT") {
      sendStatus(response, 404, "Not found");
      return;
    }
    console.error(error.message);
    sendStatus(response, 500, "Could not read the requested file");
  }
});

server.on("error", (error) => {
  console.error(error.code === "EADDRINUSE"
    ? openAdmin
      ? `Port ${port} is already in use. If Pocket Tactician is running, close its old server window and try start-admin.cmd again.`
      : `Port ${port} is already in use. Set PORT to use another port.`
    : error.message);
  process.exitCode = 1;
});

async function start() {
  const database = databaseUrl ? await openPostgresDatabase({ connectionString: databaseUrl })
    : openDatabase({ path: databasePath, legacyCatalogPath });
  if (databaseUrl && hostedOnRender && !openAdmin) {
    try {
      await seedPublicCatalog(database.catalog);
    } catch (error) {
      await database.close();
      throw error;
    }
  }
  const effectiveOrigin = openAdmin ? "" : appOrigin;
  auth = createAuthApi({ accounts: database.accounts,
    appOrigin: effectiveOrigin || (loopback && port ? `http://${addressHost}:${port}` : ""),
    googleClientId: process.env.GOOGLE_CLIENT_ID?.trim(), googleClientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim(),
  });
  workspaceApi = createWorkspaceApi({ workspaces: database.workspaces, userFor: auth.userFor, appOrigin: effectiveOrigin });
  catalogApi = createCatalogApi({
    store: database.catalog, adminToken: configuredToken || localToken,
    ...(auth.configured && configuredToken ? { catalogOwner: database.catalogOwner, adminSessionFor: auth.sessionFor } : {}),
    appOrigin: effectiveOrigin,
    localLaunch: launchTicket ? { ticket: launchTicket, token: localToken, expiresAt: Date.now() + 3 * 60_000 } : undefined,
    footballKey: process.env.FOOTBALL_DATA_API_KEY?.trim(), aiKey, aiModel,
  });
  matchApi = createMatchApi({ matches: database.matches, readCatalog: database.catalog.read,
    ollamaModel, aiKey, aiModel, appOrigin: effectiveOrigin, userFor: auth.userFor });
  const closeDatabase = () => Promise.resolve().then(database.close).catch(() => {
    console.error("Could not close the database connection cleanly.");
  });
  server.once("close", closeDatabase);
  server.once("error", closeDatabase);
  server.listen(port, host, () => {
    const address = `http://${addressHost}:${server.address().port}`;
    console.log(`Pocket Tactician is running at ${openOnStart ? address : appOrigin || address}`);
    if (localToken && !openAdmin) console.log(`Local administrator code (valid until server stops): ${localToken}`);
    if (process.platform === "win32" && openOnStart) {
      const browserAddress = openAdmin ? `${address}/#admin-launch=${launchTicket}` : address;
      execFile("rundll32.exe", ["url.dll,FileProtocolHandler", browserAddress], { windowsHide: true }, (error) => {
        if (!error) return;
        console.error(openAdmin
          ? "Could not open the administrator screen. Close this window and try start-admin.cmd again."
          : `Open ${address} in your browser.`);
      });
    }
  });
}

if (openAdmin && !loopback) {
  console.error("start-admin.cmd can run only on this PC. Use a loopback POCKET_HOST (127.0.0.1, localhost, or ::1).");
  process.exitCode = 1;
} else if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error("PORT must be an integer between 0 and 65535.");
  process.exitCode = 1;
} else if (configuredToken && !/^[\x21-\x7e]{24,512}$/.test(configuredToken)) {
  console.error("POCKET_ADMIN_TOKEN must contain 24 to 512 printable characters without spaces.");
  process.exitCode = 1;
} else if (appOrigin && !/^https?:\/\/[^/]+$/.test(appOrigin)) {
  console.error("POCKET_APP_ORIGIN must be an HTTP or HTTPS origin without a path.");
  process.exitCode = 1;
} else if (hostedOnRender && !databaseUrl) {
  console.error("Set DATABASE_URL to your Neon PostgreSQL connection string before deploying to Render.");
  process.exitCode = 1;
} else {
  try {
    await start();
  } catch (error) {
    console.error(databaseUrl
      ? "Could not initialize PostgreSQL. Check DATABASE_URL, TLS settings, and database schema permissions."
      : "Could not initialize the local SQLite database.", error.code ?? error.name);
    process.exitCode = 1;
  }
}
