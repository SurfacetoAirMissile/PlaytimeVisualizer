import test from "node:test";
import assert from "node:assert/strict";
import { createPlaytimeServer } from "../server.js";

test("serves the app, keeps server files private, and reports missing Steam configuration", async () => {
  const server = createPlaytimeServer({ apiKey: "", fetchImpl: async () => { throw new Error("unexpected API call"); } });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const page = await fetch(baseUrl);
    assert.equal(page.status, 200);
    const pageHtml = await page.text();
    assert.match(pageHtml, /id="steam-import"[^>]*hidden/);
    assert.match(pageHtml, /steam-import-form/);

    const configResponse = await fetch(`${baseUrl}/api/config`);
    assert.equal(configResponse.status, 200);
    assert.deepEqual(await configResponse.json(), { steamImportEnabled: false });

    const privateFile = await fetch(`${baseUrl}/server.js`);
    assert.equal(privateFile.status, 404);

    const importResponse = await fetch(`${baseUrl}/api/steam-games`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: "76561198000000000" }),
    });
    assert.equal(importResponse.status, 503);
    assert.match((await importResponse.json()).error, /Set STEAM_API_KEY/);

    const simpleCrossSiteRequest = await fetch(`${baseUrl}/api/steam-games`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ profile: "76561198000000000" }),
    });
    assert.equal(simpleCrossSiteRequest.status, 415);

    const crossOriginRequest = await fetch(`${baseUrl}/api/steam-games`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://example.com" },
      body: JSON.stringify({ profile: "76561198000000000" }),
    });
    assert.equal(crossOriginRequest.status, 403);

    const wrongMethod = await fetch(`${baseUrl}/api/steam-games`);
    assert.equal(wrongMethod.status, 405);
  } finally {
    const closed = new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    server.closeAllConnections?.();
    await closed;
  }
});

test("reports Steam import as enabled only when the server has an API key", async () => {
  const server = createPlaytimeServer({ apiKey: "  server-secret  " });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/config`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { steamImportEnabled: true });
  } finally {
    const closed = new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    server.closeAllConnections?.();
    await closed;
  }
});
