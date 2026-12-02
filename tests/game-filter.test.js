import test from "node:test";
import assert from "node:assert/strict";
import { selectTopGames } from "../js/game-filter.js";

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
