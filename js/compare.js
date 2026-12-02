/** Combine all game titles and report each dataset's playtime and coverage. */
export function collectGameCoverage(datasets) {
  if (!Array.isArray(datasets)) return [];

  const gamesByDataset = datasets.map((dataset) => {
    const sourceDataAvailable = (Array.isArray(dataset?.games) ? dataset.games : [])
      .some((game) => Array.isArray(game?.sourceHours));
    const games = new Map();
    (Array.isArray(dataset?.games) ? dataset.games : []).forEach((game) => {
      const title = String(game?.title ?? "").trim();
      const hours = Number(game?.hours);
      if (!title || !Number.isFinite(hours) || hours < 0) return;

      const key = title.toLocaleLowerCase();
      const existing = games.get(key);
      if (existing) {
        existing.hours += hours;
        if (sourceDataAvailable) {
          existing.sourceHours ??= [{ source: "", hours: existing.hours - hours }];
          addSourceHours(existing.sourceHours, gameSourceHours(game, hours));
        }
      } else {
        const entry = { title, hours };
        if (sourceDataAvailable) {
          entry.sourceHours = mergeSourceHours(gameSourceHours(game, hours));
        }
        games.set(key, entry);
      }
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
      if (game.sourceHours) {
        entry.datasetSourceHours ??= Array(datasets.length).fill(null);
        entry.datasetSourceHours[datasetIndex] = game.sourceHours.map((item) => ({ ...item }));
      }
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

/** Return the distinct source labels found in the datasets, including untagged rows when mixed in. */
export function collectAvailableSources(datasets) {
  if (!Array.isArray(datasets)) return [];
  let hasSourceData = false;
  let hasUnspecifiedRows = false;
  const sources = new Map();

  datasets.forEach((dataset) => {
    const games = Array.isArray(dataset?.games) ? dataset.games : [];
    games.forEach((game) => {
      if (!Array.isArray(game?.sourceHours)) {
        hasUnspecifiedRows = true;
        return;
      }
      hasSourceData = true;
      if (game.sourceHours.length === 0) hasUnspecifiedRows = true;
      game.sourceHours.forEach((item) => {
        const source = String(item?.source ?? "").trim();
        const key = sourceKey(source);
        if (source === "") hasUnspecifiedRows = true;
        else if (!sources.has(key)) sources.set(key, { key, label: source });
      });
    });
  });

  if (!hasSourceData) return [];
  if (hasUnspecifiedRows) {
    const key = sourceKey("");
    sources.set(key, { key, label: "No source" });
  }
  return Array.from(sources.values()).sort((left, right) => {
    if (left.key === sourceKey("")) return -1;
    if (right.key === sourceKey("")) return 1;
    return left.label.localeCompare(right.label);
  });
}

/** Filter comparison datasets by the selected source tags without changing their stored rows. */
export function filterDatasetsBySources(datasets, selectedSourceKeys = null) {
  if (!Array.isArray(datasets) || selectedSourceKeys === null) return datasets;
  const selected = selectedSourceKeys instanceof Set ? selectedSourceKeys : new Set(selectedSourceKeys);

  return datasets.map((dataset) => {
    const games = (Array.isArray(dataset?.games) ? dataset.games : []).flatMap((game) => {
      const sourceHours = gameSourceHours(game, Number(game?.hours));
      const matchingSources = sourceHours.filter((item) => selected.has(sourceKey(item?.source)));
      if (matchingSources.length === 0) return [];
      const hours = matchingSources.reduce((sum, item) => sum + Number(item.hours), 0);
      return [{
        ...game,
        hours,
        sourceHours: mergeSourceHours(matchingSources),
      }];
    });
    return {
      ...dataset,
      games,
      csvTotal: games.reduce((sum, game) => sum + game.hours, 0),
    };
  });
}

function sourceKey(source) {
  const label = String(source ?? "").trim();
  return label === "" ? "source:" : `source:${label.toLocaleLowerCase()}`;
}

function gameSourceHours(game, hours) {
  return Array.isArray(game?.sourceHours) && game.sourceHours.length > 0
    ? game.sourceHours
    : [{ source: "", hours }];
}

function mergeSourceHours(sourceHours) {
  const result = [];
  sourceHours.forEach((item) => addSourceHours(result, [item]));
  return result;
}

function addSourceHours(sourceHours, items) {
  items.forEach((item) => {
    const source = String(item?.source ?? "").trim();
    const hours = Number(item?.hours);
    const key = sourceKey(source);
    const existing = sourceHours.find((entry) => sourceKey(entry.source) === key);
    if (existing) existing.hours += hours;
    else sourceHours.push({ source, hours });
  });
}
