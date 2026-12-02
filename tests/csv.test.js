import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import {
  calculateHourDistributionRatio,
  parsePlaytimeCsv,
  hourDistributionRatioScalePosition,
} from "../js/csv.js";

test("parses recognized headers and combines duplicate titles case-insensitively", () => {
  const result = parsePlaytimeCsv("Game,Playtime (Hours)\nFactorio,12.5\nfactorio,2.5\nTerraria,4");
  assert.deepEqual(result.games, [
    { title: "Factorio", hours: 15 },
    { title: "Terraria", hours: 4 },
  ]);
  assert.equal(result.csvTotal, 19);
});

test("supports a BOM, quoted delimiters, escaped quotes, and embedded newlines", () => {
  const result = parsePlaytimeCsv('\uFEFF"Game name",Hours\r\n"Game, with comma",3\r\n"A ""quoted""\ngame",2');
  assert.deepEqual(result.games, [
    { title: "Game, with comma", hours: 3 },
    { title: 'A "quoted"\ngame', hours: 2 },
  ]);
});

test("supports semicolon, tab, and pipe separated files", () => {
  assert.equal(parsePlaytimeCsv("Game;Hours\nOne;2\nTwo;3").csvTotal, 5);
  assert.equal(parsePlaytimeCsv("Game\tHours\nOne\t2\nTwo\t3").csvTotal, 5);
  assert.equal(parsePlaytimeCsv("Game|Hours\nOne|2\nTwo|3").csvTotal, 5);
});

test("accepts headerless two-column CSVs", () => {
  const result = parsePlaytimeCsv('"A Game";1,000\nSecond Game;2');
  assert.deepEqual(result.games, [
    { title: "A Game", hours: 1000 },
    { title: "Second Game", hours: 2 },
  ]);
});

test("parses an optional third source column and preserves source totals across duplicate titles", () => {
  const result = parsePlaytimeCsv('Game,Hours,Source\nStardew Valley,2,Steam\nstardew valley,3,"Friend, shared"\nUnlabeled,1,');
  assert.deepEqual(result.games, [
    {
      title: "Stardew Valley",
      hours: 5,
      sourceHours: [
        { source: "Steam", hours: 2 },
        { source: "Friend, shared", hours: 3 },
      ],
    },
    { title: "Unlabeled", hours: 1, sourceHours: [{ source: "", hours: 1 }] },
  ]);
  assert.equal(result.csvTotal, 6);
  assert.deepEqual(parsePlaytimeCsv("One;2;Manual\nTwo;3;Steam").games[1].sourceHours, [
    { source: "Steam", hours: 3 },
  ]);
});

test("reports invalid headers, row values, and unclosed quotes", () => {
  assert.throws(() => parsePlaytimeCsv("Only one column\nNo data"), /game\/title column/);
  assert.throws(() => parsePlaytimeCsv("Game,Hours\nOne,-2"), /row 2.*non-negative/);
  assert.throws(() => parsePlaytimeCsv("Game,Hours\nOne,NaN"), /row 2.*non-negative/);
  assert.throws(() => parsePlaytimeCsv('Game,Hours\n"Never closed,2'), /never closed/);
});

test("requires a positive total and calculates the normalized hour distribution ratio", () => {
  assert.throws(() => parsePlaytimeCsv("Game,Hours\nOne,0"), /greater than zero/);
  assert.equal(calculateHourDistributionRatio([{ title: "One", hours: 2 }, { title: "Two", hours: 2 }]), 0);
  assert.equal(calculateHourDistributionRatio([{ title: "One", hours: 4 }, { title: "Two", hours: 0 }]), 1);
});

test("maps hour distribution ratios to a 0–100 scale with 0.1 at its midpoint", () => {
  assert.equal(hourDistributionRatioScalePosition(0), 0);
  assert.equal(hourDistributionRatioScalePosition(0.1), 50);
  assert.equal(hourDistributionRatioScalePosition(1), 100);
  assert.equal(
    hourDistributionRatioScalePosition(0.05),
    50 * Math.expm1(1) / Math.expm1(2),
  );
  assert.ok(hourDistributionRatioScalePosition(0.05) < 50);
  assert.ok(hourDistributionRatioScalePosition(0.55) > 50);
  assert.ok(hourDistributionRatioScalePosition(0.05) < hourDistributionRatioScalePosition(0.1));
  assert.ok(hourDistributionRatioScalePosition(0.55) < hourDistributionRatioScalePosition(1));
  assert.equal(Math.round(hourDistributionRatioScalePosition(0.153)), 56);
  assert.equal(Math.round(hourDistributionRatioScalePosition(0.165)), 58);
});

test("parses every checked-in playtime CSV example", async () => {
  const examplesDirectory = new URL("../playtime/", import.meta.url);
  const names = (await readdir(examplesDirectory)).filter((name) => name.toLowerCase().endsWith(".csv"));
  assert.ok(names.length > 0, "expected at least one example CSV");

  for (const name of names) {
    const text = await readFile(new URL(name, examplesDirectory), "utf8");
    const result = parsePlaytimeCsv(text);
    assert.ok(result.games.length > 0, `${name} should include games`);
    assert.ok(result.csvTotal > 0, `${name} should include positive playtime`);
  }
});
