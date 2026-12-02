import test from "node:test";
import assert from "node:assert/strict";
import { fetchSteamGames, parseSteamProfileInput } from "../steam-api.js";
import { steamCsvFileName, steamGamesToCsv } from "../js/steam.js";

test("parses SteamID64, custom IDs, and Steam Community profile URLs", () => {
  assert.deepEqual(parseSteamProfileInput("76561198000000000"), {
    type: "steamid64",
    value: "76561198000000000",
  });
  assert.deepEqual(parseSteamProfileInput("my-custom_id"), { type: "vanity", value: "my-custom_id" });
  assert.deepEqual(parseSteamProfileInput("https://steamcommunity.com/id/my-custom_id/?tab=games"), {
    type: "vanity",
    value: "my-custom_id",
  });
  assert.deepEqual(parseSteamProfileInput("http://www.steamcommunity.com/profiles/76561198000000000/"), {
    type: "steamid64",
    value: "76561198000000000",
  });
  assert.deepEqual(parseSteamProfileInput("steamcommunity.com/id/my-custom_id"), {
    type: "vanity",
    value: "my-custom_id",
  });
});

test("rejects unrelated URLs and malformed profile identifiers", () => {
  for (const value of ["", "not a profile", "https://example.com/id/person", "https://steamcommunity.com/id/one/two", "https://steamcommunity.com/profiles/not-an-id"]) {
    assert.throws(() => parseSteamProfileInput(value), /Steam|profile|custom ID/i);
  }
});

test("resolves a custom ID and returns only games with recorded playtime", async () => {
  const requests = [];
  const fetchImpl = async (url) => {
    requests.push(new URL(url));
    if (String(url).includes("ResolveVanityURL")) {
      return Response.json({ response: { success: 1, steamid: "76561198000000000" } });
    }
    return Response.json({ response: { game_count: 3, games: [
      { appid: 10, name: "Played game", playtime_forever: 90 },
      { appid: 11, name: "Not played", playtime_forever: 0 },
      { appid: 12, name: "Also played", playtime_forever: 30 },
    ] } });
  };

  const result = await fetchSteamGames("custom_name", { apiKey: "server-secret", fetchImpl });
  assert.equal(result.steamId, "76561198000000000");
  assert.deepEqual(result.games, [
    { title: "Played game", playtimeMinutes: 90, hours: 1.5 },
    { title: "Also played", playtimeMinutes: 30, hours: 0.5 },
  ]);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].searchParams.get("vanityurl"), "custom_name");
  assert.equal(requests[1].searchParams.get("steamid"), "76561198000000000");
  assert.equal(requests[1].searchParams.get("include_appinfo"), "1");
  assert.equal(requests[1].searchParams.get("key"), "server-secret");
});

test("reports missing API configuration and unresolved custom IDs clearly", async () => {
  await assert.rejects(() => fetchSteamGames("custom_name", { apiKey: "" }), /Set STEAM_API_KEY/);
  await assert.rejects(() => fetchSteamGames("custom_name", {
    apiKey: "test",
    fetchImpl: async () => Response.json({ response: { success: 42, message: "No match" } }),
  }), /could not be found/);
});

test("serializes Steam games as escaped hour-based CSV and creates a safe filename", () => {
  const csv = steamGamesToCsv([
    { title: 'Game, "Deluxe"', hours: 1.5 },
    { title: "A game\nwith a line break", hours: 1 / 60 },
    { title: "Zero after review", hours: 0 },
  ]);
  assert.equal(csv, 'Game,Playtime (Hours)\r\n"Game, ""Deluxe""",1.5\r\n"A game\nwith a line break",0.016667\r\nZero after review,0\r\n');
  assert.equal(steamCsvFileName("76561198000000000"), "steam_playtime_76561198000000000.csv");
  assert.equal(steamCsvFileName("../steam/id"), "steam_playtime____steam_id.csv");
});
