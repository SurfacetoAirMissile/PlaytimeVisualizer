import test from "node:test";
import assert from "node:assert/strict";
import {
  createShareOutput,
  decodeShareToken,
  encodeShareToken,
  getShareTokenFromHash,
  removeShareTokenFromUrl,
  SHARE_URL_LIMIT,
} from "../js/share.js";

const snapshot = {
  version: 1,
  gameLimit: 2,
  datasets: [
    {
      id: "local-only-id",
      sourceFileName: "private-filename.csv",
      displayName: "Library A",
      games: [
        { title: " Game One ", hours: 10 },
        { title: "Game Two", hours: 4.5 },
      ],
    },
  ],
};

test("share tokens round-trip selected dataset rows and the games-per-display setting", async () => {
  const token = await encodeShareToken(snapshot);
  assert.match(token, /^PS1\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(await decodeShareToken(token), {
    version: 1,
    gameLimit: 2,
    displayLimitMode: "games",
    hoursLimit: null,
    hoursMinLimit: 0,
    hoursMaxLimit: null,
    datasets: [{
      displayName: "Library A",
      games: [
        { title: "Game One", hours: 10 },
        { title: "Game Two", hours: 4.5 },
      ],
    }],
  });
  assert.equal(token.includes("local-only-id"), false);
  assert.equal(token.includes("private-filename.csv"), false);
});

test("share tokens preserve first-hours display settings", async () => {
  const token = await encodeShareToken({
    version: 1,
    gameLimit: 2,
    displayLimitMode: "hours",
    hoursLimit: 50,
    datasets: snapshot.datasets,
  });
  const decoded = await decodeShareToken(token);
  assert.equal(decoded.displayLimitMode, "hours");
  assert.equal(decoded.hoursLimit, 50);
  assert.equal(decoded.gameLimit, 2);
});

test("share tokens preserve both hours-range bounds", async () => {
  const token = await encodeShareToken({
    version: 1,
    gameLimit: 2,
    displayLimitMode: "hours-range",
    hoursMinLimit: 4.5,
    hoursMaxLimit: 25.5,
    datasets: snapshot.datasets,
  });
  const decoded = await decodeShareToken(token);
  assert.equal(decoded.displayLimitMode, "hours-range");
  assert.equal(decoded.hoursMinLimit, 4.5);
  assert.equal(decoded.hoursMaxLimit, 25.5);
});

test("older share snapshots default to games mode and an unset hours cap", async () => {
  const token = await encodeShareToken({ version: 1, gameLimit: null, datasets: snapshot.datasets });
  const decoded = await decodeShareToken(token);
  assert.equal(decoded.displayLimitMode, "games");
  assert.equal(decoded.hoursLimit, null);
  assert.equal(decoded.hoursMinLimit, 0);
  assert.equal(decoded.hoursMaxLimit, null);
});

test("older hours-threshold shares normalize to a range", async () => {
  const token = await encodeShareToken({
    version: 1,
    gameLimit: null,
    displayLimitMode: "under-hours",
    underHoursLimit: 12.5,
    datasets: snapshot.datasets,
  });
  const decoded = await decodeShareToken(token);
  assert.equal(decoded.displayLimitMode, "hours-range");
  assert.equal(decoded.hoursMinLimit, 0);
  assert.equal(decoded.hoursMaxLimit, 12.5);
});

test("older over-hours snapshots remain loadable", async () => {
  const token = await encodeShareToken({
    version: 1,
    gameLimit: null,
    displayLimitMode: "over-hours",
    overHoursLimit: 12.5,
    datasets: snapshot.datasets,
  });
  const decoded = await decodeShareToken(token);
  assert.equal(decoded.displayLimitMode, "hours-range");
  assert.equal(decoded.hoursMinLimit, 0);
  assert.equal(decoded.hoursMaxLimit, 12.5);
});

test("share tokens preserve optional per-source playtime", async () => {
  const token = await encodeShareToken({
    version: 1,
    gameLimit: null,
    datasets: [{
      displayName: "Tagged library",
      games: [{
        title: "A Game",
        hours: 5,
        sourceHours: [{ source: "Steam", hours: 2 }, { source: "Friend", hours: 3 }],
      }],
    }],
  });
  const decoded = await decodeShareToken(token);
  assert.deepEqual(decoded.datasets[0].games[0].sourceHours, [
    { source: "Steam", hours: 2 },
    { source: "Friend", hours: 3 },
  ]);
});

test("share links stay in the URL fragment and switch to a pasteable string over the limit", () => {
  const url = "https://example.test/playtime/?theme=dark#old-route";
  const linkOutput = createShareOutput("PS1.abc_123", url, 200);
  assert.equal(linkOutput.kind, "url");
  assert.equal(linkOutput.urlLength, linkOutput.value.length);
  assert.equal(new URL(linkOutput.value).hash, "#share=PS1.abc_123");
  assert.equal(createShareOutput("PS1.abc_123", url, 5).kind, "code");
  assert.equal(createShareOutput(`PS1.${"a".repeat(2_100)}`, url).kind, "code");
  assert.equal(SHARE_URL_LIMIT, 2_000);
});

test("share hash helpers read and remove the share value without losing other fragment parameters", () => {
  assert.equal(getShareTokenFromHash("#share=PS1.abc&tab=pie"), "PS1.abc");
  assert.equal(getShareTokenFromHash("#tab=pie"), null);
  const cleaned = new URL(removeShareTokenFromUrl("https://example.test/#share=PS1.abc&tab=pie"));
  assert.equal(cleaned.hash, "#tab=pie");
});

test("share codec rejects invalid, empty, and out-of-range data", async () => {
  await assert.rejects(() => decodeShareToken("not-a-share"), /doesn’t look like/);
  await assert.rejects(() => decodeShareToken("PS1.not-base64!"), /invalid encoding/);
  await assert.rejects(() => encodeShareToken({
    version: 1,
    gameLimit: null,
    datasets: [{ displayName: "Bad row", games: [{ title: "Game", hours: -1 }] }],
  }), /invalid title or hours/);
  await assert.rejects(() => encodeShareToken({
    version: 1,
    gameLimit: null,
    datasets: [{ displayName: "Zero hours", games: [{ title: "Game", hours: 0 }] }],
  }), /recorded playtime/);
  await assert.rejects(() => encodeShareToken({
    version: 1,
    gameLimit: null,
    displayLimitMode: "days",
    datasets: snapshot.datasets,
  }), /invalid display-limit mode/);
  await assert.rejects(() => encodeShareToken({
    version: 1,
    gameLimit: null,
    hoursLimit: 0,
    datasets: snapshot.datasets,
  }), /invalid first-hours setting/);
  await assert.rejects(() => encodeShareToken({
    version: 1,
    gameLimit: null,
    displayLimitMode: "hours-range",
    hoursMinLimit: 12,
    hoursMaxLimit: 10,
    datasets: snapshot.datasets,
  }), /invalid hours-range bounds/);
});
