import test from "node:test";
import assert from "node:assert/strict";
import {
  collectAvailableSources,
  collectGameCoverage,
  collectSharedGameCoverage,
  filterDatasetsBySources,
} from "../js/compare.js";

test("collects all titles and orders them by dataset coverage", () => {
  const games = collectGameCoverage([
    {
      games: [
        { title: "Deep Rock Galactic", hours: 10 },
        { title: "Hades", hours: 4 },
        { title: "Only First", hours: 8 },
      ],
    },
    {
      games: [
        { title: "deep rock galactic", hours: 6 },
        { title: "Hades", hours: 9 },
        { title: "Only Second", hours: 3 },
      ],
    },
    {
      games: [
        { title: "DEEP ROCK GALACTIC", hours: 3 },
        { title: "Hades", hours: 2 },
      ],
    },
  ]);

  assert.deepEqual(games, [
    {
      title: "Deep Rock Galactic",
      datasetCount: 3,
      totalHours: 19,
      datasetHours: [10, 6, 3],
    },
    {
      title: "Hades",
      datasetCount: 3,
      totalHours: 15,
      datasetHours: [4, 9, 2],
    },
    {
      title: "Only First",
      datasetCount: 1,
      totalHours: 8,
      datasetHours: [8, null, null],
    },
    {
      title: "Only Second",
      datasetCount: 1,
      totalHours: 3,
      datasetHours: [null, 3, null],
    },
  ]);
});

test("combines duplicate titles and keeps zero-hour rows", () => {
  assert.deepEqual(collectGameCoverage([
    { games: [{ title: " Game ", hours: 2 }, { title: "game", hours: 3 }] },
    { games: [{ title: "GAME", hours: 0 }] },
  ]), [{
    title: "Game",
    datasetCount: 2,
    totalHours: 5,
    datasetHours: [5, 0],
  }]);
});

test("orders games with equal coverage by descending total hours", () => {
  const games = collectGameCoverage([
    { games: [{ title: "Alpha", hours: 2 }, { title: "Zulu", hours: 6 }] },
    { games: [{ title: "Alpha", hours: 3 }, { title: "Zulu", hours: 5 }] },
  ]);

  assert.deepEqual(games.map((game) => game.title), ["Zulu", "Alpha"]);
});

test("shared coverage excludes titles present in only one dataset", () => {
  const games = collectSharedGameCoverage([
    { games: [{ title: "Shared", hours: 2 }, { title: "Solo", hours: 8 }] },
    { games: [{ title: "shared", hours: 3 }] },
  ]);

  assert.deepEqual(games.map((game) => game.title), ["Shared"]);
});

test("returns an empty list for invalid or empty input", () => {
  assert.deepEqual(collectGameCoverage(null), []);
  assert.deepEqual(collectGameCoverage([]), []);
  assert.deepEqual(collectGameCoverage([{ games: [] }]), []);
});

test("filters merged title totals by each source tag", () => {
  const datasets = [
    {
      games: [
        { title: "Shared", hours: 5, sourceHours: [{ source: "Steam", hours: 2 }, { source: "Manual", hours: 3 }] },
        { title: "Manual only", hours: 4, sourceHours: [{ source: "Manual", hours: 4 }] },
      ],
    },
    {
      games: [
        { title: "Shared", hours: 6, sourceHours: [{ source: "Steam", hours: 6 }] },
        { title: "Manual only", hours: 7, sourceHours: [{ source: "Manual", hours: 7 }] },
      ],
    },
  ];
  const sources = collectAvailableSources(datasets);
  assert.deepEqual(sources.map((source) => source.label), ["Manual", "Steam"]);

  const manual = filterDatasetsBySources(datasets, new Set([sources[0].key]));
  assert.deepEqual(manual.map((dataset) => dataset.games.map((game) => [game.title, game.hours])), [
    [["Shared", 3], ["Manual only", 4]],
    [["Manual only", 7]],
  ]);
  assert.deepEqual(collectSharedGameCoverage(manual).map((game) => game.title), ["Manual only"]);
  assert.deepEqual(collectSharedGameCoverage(manual)[0].datasetSourceHours, [
    [{ source: "Manual", hours: 4 }],
    [{ source: "Manual", hours: 7 }],
  ]);
  assert.deepEqual(datasets[0].games[0].sourceHours, [
    { source: "Steam", hours: 2 },
    { source: "Manual", hours: 3 },
  ]);
});

test("offers an untagged source when source-aware and legacy rows are mixed", () => {
  const sources = collectAvailableSources([
    { games: [{ title: "Tagged", hours: 2, sourceHours: [{ source: "Import", hours: 2 }] }] },
    { games: [{ title: "Legacy", hours: 3 }] },
  ]);
  assert.deepEqual(sources.map((source) => source.label), ["No source", "Import"]);
  const noSource = filterDatasetsBySources([
    { games: [{ title: "Tagged", hours: 2, sourceHours: [{ source: "Import", hours: 2 }] }] },
    { games: [{ title: "Legacy", hours: 3 }] },
  ], new Set([sources[0].key]));
  assert.deepEqual(noSource.map((dataset) => dataset.games.map((game) => game.title)), [[], ["Legacy"]]);
});
