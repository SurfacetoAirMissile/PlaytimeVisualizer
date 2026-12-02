import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryDatasetStore } from "../js/dataset-store.js";

test("the in-memory repository supports list, add, update, and remove", async () => {
  const store = createMemoryDatasetStore();
  const dataset = {
    id: "dataset-1",
    sourceFileName: "odd-name.csv",
    displayName: "First name",
    games: [{ title: "Game", hours: 10 }],
    csvTotal: 10,
  };

  assert.deepEqual(await store.list(), []);
  await store.add(dataset);
  await store.update(dataset.id, { displayName: "Renamed" });
  assert.deepEqual(await store.list(), [{ ...dataset, displayName: "Renamed" }]);
  assert.equal(await store.remove(dataset.id), true);
  assert.deepEqual(await store.list(), []);
});

test("the in-memory repository returns copies rather than exposing stored records", async () => {
  const store = createMemoryDatasetStore();
  await store.add({ id: "dataset-2", games: [{ title: "Game", hours: 3 }] });

  const listed = await store.list();
  listed[0].games[0].hours = 99;
  const result = await store.list();
  assert.equal(result[0].games[0].hours, 3);
});
