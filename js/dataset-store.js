/**
 * Small repository contract for datasets. The app depends on these async
 * methods, so a server-backed adapter can replace this in-memory store later.
 */
export function createMemoryDatasetStore() {
  const datasets = new Map();

  return {
    async list() {
      return Array.from(datasets.values(), cloneDataset);
    },

    async add(dataset) {
      if (!dataset?.id) throw new Error("A dataset needs an id.");
      datasets.set(dataset.id, cloneDataset(dataset));
      return cloneDataset(dataset);
    },

    async update(id, changes) {
      const current = datasets.get(id);
      if (!current) throw new Error("That dataset is no longer available.");
      const updated = { ...current, ...changes, id: current.id };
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
    games: dataset.games.map((game) => ({ ...game })),
  };
}
