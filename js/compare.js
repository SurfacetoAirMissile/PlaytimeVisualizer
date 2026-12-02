/** Combine all game titles and report each dataset's playtime and coverage. */
export function collectGameCoverage(datasets) {
  if (!Array.isArray(datasets)) return [];

  const gamesByDataset = datasets.map((dataset) => {
    const games = new Map();
    (Array.isArray(dataset?.games) ? dataset.games : []).forEach((game) => {
      const title = String(game?.title ?? "").trim();
      const hours = Number(game?.hours);
      if (!title || !Number.isFinite(hours) || hours < 0) return;

      const key = title.toLocaleLowerCase();
      const existing = games.get(key);
      if (existing) existing.hours += hours;
      else games.set(key, { title, hours });
    });
    return games;
  });

  const allGames = new Map();
  gamesByDataset.forEach((datasetGames, datasetIndex) => {
    datasetGames.forEach((game, key) => {
      let entry = allGames.get(key);
      if (!entry) {
        entry = {
          title: game.title,
          datasetCount: 0,
          totalHours: 0,
          datasetHours: Array(datasets.length).fill(null),
        };
        allGames.set(key, entry);
      }
      entry.datasetCount += 1;
      entry.totalHours += game.hours;
      entry.datasetHours[datasetIndex] = game.hours;
    });
  });

  return Array.from(allGames.values())
    .sort((left, right) => right.datasetCount - left.datasetCount
      || right.totalHours - left.totalHours
      || left.title.localeCompare(right.title));
}

/** Return only titles that occur in at least two datasets. */
export function collectSharedGameCoverage(datasets) {
  return collectGameCoverage(datasets).filter((game) => game.datasetCount > 1);
}
