import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fetchSteamGames, SteamApiError } from "./steam-api.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MAX_BODY_BYTES = 4096;
const CONTENT_TYPES = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".svg", "image/svg+xml"],
]);

class RequestError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.statusCode = statusCode;
  }
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  response.end(JSON.stringify(payload));
}

async function readJsonBody(request) {
  const contentType = String(request.headers["content-type"] ?? "")
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (contentType !== "application/json") {
    throw new RequestError("Content-Type must be application/json.", 415);
  }

  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) throw new RequestError("Request body is too large.", 413);
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RequestError("Send a JSON body containing a profile field.", 400);
  }
}

function staticFilePath(pathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  const relativePath = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
  const isAllowedFile = ["index.html", "styles.css", "favicon.svg"].includes(relativePath)
    || (/^js\/[a-zA-Z0-9_-]+\.js$/.test(relativePath));
  if (!isAllowedFile) return null;

  const absolutePath = path.resolve(ROOT, relativePath);
  return absolutePath.startsWith(`${ROOT}${path.sep}`) ? absolutePath : null;
}

async function serveStatic(request, response, pathname) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD", "X-Content-Type-Options": "nosniff" });
    response.end();
    return;
  }

  const filePath = staticFilePath(pathname);
  if (!filePath) {
    response.writeHead(404, { "X-Content-Type-Options": "nosniff" });
    response.end("Not found");
    return;
  }

  try {
    const body = await readFile(filePath);
    response.writeHead(200, {
      "Content-Type": CONTENT_TYPES.get(path.extname(filePath)) ?? "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
    });
    response.end(request.method === "HEAD" ? undefined : body);
  } catch {
    response.writeHead(404, { "X-Content-Type-Options": "nosniff" });
    response.end("Not found");
  }
}

/** Create the local web app server; dependency options allow API behavior to be tested. */
export function createPlaytimeServer({
  apiKey = process.env.STEAM_API_KEY,
  fetchImpl = globalThis.fetch,
} = {}) {
  const steamImportEnabled = typeof apiKey === "string" && apiKey.trim().length > 0;

  return createServer(async (request, response) => {
    const requestUrl = new URL(request.url ?? "/", "http://localhost");
    if (requestUrl.pathname === "/api/config") {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "Use GET to read app configuration." });
        return;
      }

      sendJson(response, 200, { steamImportEnabled });
      return;
    }

    if (requestUrl.pathname === "/api/steam-games") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Use POST to fetch Steam games." });
        return;
      }

      const origin = request.headers.origin;
      if (origin) {
        let originHost;
        try {
          originHost = new URL(origin).host;
        } catch {
          sendJson(response, 403, { error: "Steam imports must come from this app." });
          return;
        }
        if (originHost.toLowerCase() !== String(request.headers.host ?? "").toLowerCase()) {
          sendJson(response, 403, { error: "Steam imports must come from this app." });
          return;
        }
      }

      try {
        const body = await readJsonBody(request);
        const result = await fetchSteamGames(body?.profile, { apiKey, fetchImpl });
        sendJson(response, 200, result);
      } catch (error) {
        const statusCode = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
        const message = error instanceof SteamApiError || error instanceof RequestError
          ? error.message
          : "Steam import failed. Please try again.";
        sendJson(response, statusCode, { error: message });
      }
      return;
    }

    await serveStatic(request, response, requestUrl.pathname);
  });
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === invokedPath) {
  const port = Number(process.env.PORT ?? 8000);
  const host = process.env.HOST ?? "127.0.0.1";
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  const server = createPlaytimeServer();
  server.listen(port, host, () => {
    console.log(`Playtime Visualizer running at http://${host}:${port}`);
    if (!process.env.STEAM_API_KEY) {
      console.log("Steam import needs STEAM_API_KEY. CSV uploads still work without it.");
    }
  });
}
