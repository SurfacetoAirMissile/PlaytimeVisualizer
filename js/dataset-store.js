const DATABASE_NAME = "playtime-studio";
const DATABASE_VERSION = 1;
const DATASET_STORE = "datasets";

/** Use durable, same-origin browser storage only for datasets the user opts in. */
export function createBrowserDatasetStore({ indexedDB = globalThis.indexedDB } = {}) {
  if (!indexedDB) return createMemoryDatasetStore();

  const savedStore = createIndexedDbDatasetStore({ indexedDB });
  const sessionStore = createMemoryDatasetStore();
  return {
    persistent: true,

    async list() {
      const [saved, sessionOnly] = await Promise.all([savedStore.list(), sessionStore.list()]);
      return [...saved, ...sessionOnly];
    },

    async add(dataset) {
      return dataset?.saveToBrowser === true
        ? savedStore.add(dataset)
        : sessionStore.add(dataset);
    },

    async update(id, changes) {
      const sessionOnly = (await sessionStore.list()).some((dataset) => dataset.id === id);
      return (sessionOnly ? sessionStore : savedStore).update(id, changes);
    },

    async remove(id) {
      const sessionOnly = (await sessionStore.list()).some((dataset) => dataset.id === id);
      return (sessionOnly ? sessionStore : savedStore).remove(id);
    },

    async setSaved(id, saveToBrowser) {
      const [saved, sessionOnly] = await Promise.all([savedStore.list(), sessionStore.list()]);
      const current = [...saved, ...sessionOnly].find((dataset) => dataset.id === id);
      if (!current) throw new Error("That dataset is no longer available.");
      if (current.saveToBrowser === saveToBrowser) return current;

      if (saveToBrowser) {
        const saved = await savedStore.add({ ...current, saveToBrowser: true });
        await sessionStore.remove(id);
        return saved;
      }

      await savedStore.remove(id);
      return sessionStore.add({ ...current, saveToBrowser: false });
    },
  };
}

/** IndexedDB keeps imported datasets across reloads without sending them to a server. */
export function createIndexedDbDatasetStore({
  indexedDB = globalThis.indexedDB,
  databaseName = DATABASE_NAME,
} = {}) {
  if (!indexedDB?.open) throw new Error("This browser does not support IndexedDB.");

  let databasePromise;
  function openDatabase() {
    if (!databasePromise) {
      databasePromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(databaseName, DATABASE_VERSION);
        request.onupgradeneeded = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains(DATASET_STORE)) {
            database.createObjectStore(DATASET_STORE, { keyPath: "id" });
          }
        };
        request.onsuccess = () => {
          const database = request.result;
          database.onversionchange = () => database.close();
          resolve(database);
        };
        request.onerror = () => reject(request.error || new Error("Could not open browser storage."));
        request.onblocked = () => reject(new Error("Browser storage is busy. Close other Playtime Visualizer tabs and try again."));
      }).catch((error) => {
        databasePromise = null;
        throw error;
      });
    }
    return databasePromise;
  }

  function transact(mode, action) {
    return openDatabase().then((database) => new Promise((resolve, reject) => {
      const transaction = database.transaction(DATASET_STORE, mode);
      let result;
      let operationError;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(operationError || transaction.error || new Error("Browser storage operation failed."));

      const fail = (error) => {
        operationError = error;
        try {
          transaction.abort();
        } catch {
          reject(error);
        }
      };

      try {
        action(transaction.objectStore(DATASET_STORE), (value) => { result = value; }, fail);
      } catch (error) {
        fail(error);
      }
    }));
  }

  return {
    persistent: true,

    list() {
      return transact("readonly", (datasets, setResult) => {
        const request = datasets.getAll();
        request.onsuccess = () => setResult(request.result.map((dataset) => ({
          ...cloneDataset(dataset),
          saveToBrowser: true,
        })));
      });
    },

    async add(dataset) {
      if (!dataset?.id) throw new Error("A dataset needs an id.");
      const copy = { ...cloneDataset(dataset), saveToBrowser: true };
      await transact("readwrite", (datasets, setResult) => {
        const request = datasets.put(copy);
        request.onsuccess = () => setResult(cloneDataset(copy));
      });
      return cloneDataset(copy);
    },

    update(id, changes) {
      return transact("readwrite", (datasets, setResult, fail) => {
        const request = datasets.get(id);
        request.onsuccess = () => {
          if (!request.result) {
            fail(new Error("That dataset is no longer available."));
            return;
          }
          const current = request.result;
          const updated = { ...current, ...changes, id: current.id, saveToBrowser: true };
          const updateRequest = datasets.put(updated);
          updateRequest.onsuccess = () => setResult(cloneDataset(updated));
        };
      });
    },

    remove(id) {
      return transact("readwrite", (datasets, setResult) => {
        const request = datasets.get(id);
        request.onsuccess = () => {
          if (!request.result) {
            setResult(false);
            return;
          }
          const deleteRequest = datasets.delete(id);
          deleteRequest.onsuccess = () => setResult(true);
        };
      });
    },
  };
}

/** In-memory adapter used when browser storage is unavailable and in tests. */
export function createMemoryDatasetStore() {
  const datasets = new Map();

  return {
    persistent: false,

    async list() {
      return Array.from(datasets.values(), (dataset) => ({
        ...cloneDataset(dataset),
        saveToBrowser: false,
      }));
    },

    async add(dataset) {
      if (!dataset?.id) throw new Error("A dataset needs an id.");
      const copy = { ...cloneDataset(dataset), saveToBrowser: false };
      datasets.set(dataset.id, copy);
      return cloneDataset(copy);
    },

    async update(id, changes) {
      const current = datasets.get(id);
      if (!current) throw new Error("That dataset is no longer available.");
      const updated = { ...current, ...changes, id: current.id, saveToBrowser: false };
      datasets.set(id, updated);
      return cloneDataset(updated);
    },

    async remove(id) {
      return datasets.delete(id);
    },
  };
}

function cloneDataset(dataset) {
  return {
    ...dataset,
    games: dataset.games.map((game) => ({
      ...game,
      ...(Array.isArray(game.sourceHours)
        ? { sourceHours: game.sourceHours.map((sourceHour) => ({ ...sourceHour })) }
        : {}),
    })),
  };
}
