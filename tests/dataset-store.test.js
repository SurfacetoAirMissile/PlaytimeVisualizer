import test from "node:test";
import assert from "node:assert/strict";
import {
  createBrowserDatasetStore,
  createMemoryDatasetStore,
} from "../js/dataset-store.js";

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
  assert.deepEqual(await store.list(), [{ ...dataset, displayName: "Renamed", saveToBrowser: false }]);
  assert.equal(await store.remove(dataset.id), true);
  assert.deepEqual(await store.list(), []);
});

test("the in-memory repository returns copies rather than exposing stored records", async () => {
  const store = createMemoryDatasetStore();
  await store.add({
    id: "dataset-2",
    games: [{ title: "Game", hours: 3, sourceHours: [{ source: "Steam", hours: 3 }] }],
  });

  const listed = await store.list();
  listed[0].games[0].hours = 99;
  listed[0].games[0].sourceHours[0].hours = 99;
  const result = await store.list();
  assert.equal(result[0].games[0].hours, 3);
  assert.equal(result[0].games[0].sourceHours[0].hours, 3);
});

test("the browser repository persists only datasets the user opts in", async () => {
  const indexedDB = createFakeIndexedDB();
  const store = createBrowserDatasetStore({ indexedDB });
  const dataset = {
    id: "dataset-browser",
    sourceFileName: "steam.csv",
    displayName: "Steam library",
    games: [{ title: "Game", hours: 10 }],
    csvTotal: 10,
  };

  assert.equal(store.persistent, true);
  await store.add(dataset);
  dataset.games[0].hours = 99;
  assert.deepEqual(await store.list(), [{
    ...dataset,
    games: [{ title: "Game", hours: 10 }],
    saveToBrowser: false,
  }]);

  let reopenedStore = createBrowserDatasetStore({ indexedDB });
  assert.deepEqual(await reopenedStore.list(), []);

  await store.setSaved(dataset.id, true);
  reopenedStore = createBrowserDatasetStore({ indexedDB });
  assert.deepEqual(await reopenedStore.list(), [{
    ...dataset,
    games: [{ title: "Game", hours: 10 }],
    saveToBrowser: true,
  }]);

  await store.update(dataset.id, { displayName: "My library" });
  assert.deepEqual(await reopenedStore.list(), [{
    ...dataset,
    displayName: "My library",
    games: [{ title: "Game", hours: 10 }],
    saveToBrowser: true,
  }]);

  await store.setSaved(dataset.id, false);
  assert.deepEqual(await reopenedStore.list(), []);
  assert.deepEqual(await store.list(), [{
    ...dataset,
    displayName: "My library",
    games: [{ title: "Game", hours: 10 }],
    saveToBrowser: false,
  }]);

  await store.setSaved(dataset.id, true);
  const savedAgainStore = createBrowserDatasetStore({ indexedDB });
  assert.equal(await savedAgainStore.remove(dataset.id), true);
  assert.equal(await savedAgainStore.remove(dataset.id), false);
});

test("the browser repository falls back to memory when IndexedDB is unavailable", () => {
  const store = createBrowserDatasetStore({ indexedDB: undefined });
  assert.equal(store.persistent, false);
});

function createFakeIndexedDB() {
  const databases = new Map();

  return {
    open(name) {
      const request = {};
      queueMicrotask(() => {
        let database = databases.get(name);
        if (!database) {
          database = createFakeDatabase();
          databases.set(name, database);
          request.result = database;
          request.onupgradeneeded?.();
        } else {
          request.result = database;
        }
        request.onsuccess?.();
      });
      return request;
    },
  };
}

function createFakeDatabase() {
  const stores = new Map();
  const database = {
    objectStoreNames: { contains: (name) => stores.has(name) },
    createObjectStore(name) {
      stores.set(name, new Map());
    },
    transaction(name) {
      let pendingRequests = 0;
      let completionScheduled = false;
      const transaction = {
        error: null,
        aborted: false,
        abort() {
          if (transaction.aborted) return;
          transaction.aborted = true;
          queueMicrotask(() => transaction.onabort?.());
        },
        objectStore() {
          const records = stores.get(name);
          const makeRequest = (operation) => {
            const request = {};
            pendingRequests += 1;
            queueMicrotask(() => {
              if (!transaction.aborted) {
                try {
                  request.result = operation();
                  request.onsuccess?.();
                } catch (error) {
                  transaction.error = error;
                  transaction.abort();
                }
              }
              pendingRequests -= 1;
              scheduleCompletion();
            });
            return request;
          };
          return {
            getAll: () => makeRequest(() => Array.from(records.values(), (record) => structuredClone(record))),
            get: (id) => makeRequest(() => structuredClone(records.get(id))),
            put: (record) => makeRequest(() => {
              records.set(record.id, structuredClone(record));
              return record.id;
            }),
            delete: (id) => makeRequest(() => records.delete(id)),
          };
        },
      };

      function scheduleCompletion() {
        if (pendingRequests !== 0 || completionScheduled || transaction.aborted) return;
        completionScheduled = true;
        queueMicrotask(() => {
          completionScheduled = false;
          if (pendingRequests === 0 && !transaction.aborted) transaction.oncomplete?.();
        });
      }

      return transaction;
    },
    close() {},
  };
  return database;
}
