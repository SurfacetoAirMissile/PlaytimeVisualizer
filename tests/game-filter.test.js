import test from "node:test";
import assert from "node:assert/strict";
import { selectFirstHours, selectGamesByHoursRange, selectTopGames } from "../js/game-filter.js";

test("selectTopGames keeps the most-played titles without mutating the source games", () => {
  const games = [
    { title: "First in file", hours: 2 },
    { title: "Most played", hours: 20 },
    { title: "Second most played", hours: 8 },
    { title: "Tie in file order", hours: 8 },
  ];

  assert.deepEqual(selectTopGames(games, 3), [
    { title: "Most played", hours: 20 },
    { title: "Second most played", hours: 8 },
    { title: "Tie in file order", hours: 8 },
  ]);
  assert.deepEqual(games.map((game) => game.title), [
    "First in file",
    "Most played",
    "Second most played",
    "Tie in file order",
  ]);
});

test("selectTopGames returns every game when the limit is unbounded or covers the dataset", () => {
  const games = [{ title: "One", hours: 1 }, { title: "Two", hours: 2 }];

  assert.equal(selectTopGames(games), games);
  assert.equal(selectTopGames(games, Infinity), games);
  assert.equal(selectTopGames(games, 2), games);
});

test("selectFirstHours sorts by playtime and clips the final game to the remaining hours", () => {
  const games = [
    { title: "Forty hours", hours: 40 },
    { title: "Thirty-nine hours", hours: 39 },
    { title: "Forty-one hours", hours: 41 },
  ];

  assert.deepEqual(selectFirstHours(games, 50), [
    { title: "Forty-one hours", hours: 41 },
    { title: "Forty hours", hours: 9, originalHours: 40 },
  ]);
  assert.deepEqual(games.map((game) => game.hours), [40, 39, 41]);
});

test("selectFirstHours clips source breakdowns proportionally and leaves unbounded datasets alone", () => {
  const games = [
    { title: "A", hours: 6, sourceHours: [{ source: "Steam", hours: 4 }, { source: "Other", hours: 2 }] },
    { title: "B", hours: 4, sourceHours: [{ source: "Steam", hours: 2 }, { source: "Other", hours: 2 }] },
  ];

  assert.deepEqual(selectFirstHours(games, 8), [
    { title: "A", hours: 6, sourceHours: [{ source: "Steam", hours: 4 }, { source: "Other", hours: 2 }] },
    {
      title: "B",
      hours: 2,
      originalHours: 4,
      sourceHours: [{ source: "Steam", hours: 1 }, { source: "Other", hours: 1 }],
    },
  ]);
  assert.equal(selectFirstHours(games, 10), games);
  assert.deepEqual(selectFirstHours(games, 0), []);
});

test("selectGamesByHoursRange includes both bounds and keeps the source order untouched", () => {
  const games = [
    { title: "At minimum", hours: 3 },
    { title: "Below", hours: 2.9 },
    { title: "Middle", hours: 8 },
    { title: "At maximum", hours: 12 },
    { title: "Above", hours: 12.1 },
  ];

  assert.deepEqual(selectGamesByHoursRange(games, 3, 12), [
    { title: "At maximum", hours: 12 },
    { title: "Middle", hours: 8 },
    { title: "At minimum", hours: 3 },
  ]);
  assert.equal(selectGamesByHoursRange(games).length, games.length);
  assert.deepEqual(games.map((game) => game.title), ["At minimum", "Below", "Middle", "At maximum", "Above"]);
});
