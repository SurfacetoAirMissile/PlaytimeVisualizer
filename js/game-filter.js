/** Return the most-played games up to a limit without changing the source order. */
export function selectTopGames(games, limit = Infinity) {
  if (!Number.isFinite(limit) || limit >= games.length) return games;

  const count = Math.max(0, Math.floor(limit));
  return [...games]
    .sort((left, right) => right.hours - left.hours)
    .slice(0, count);
}

/** Return the most-played games up to an hours budget, clipping the last game to fit. */
export function selectFirstHours(games, limit = Infinity) {
  const totalHours = games.reduce((sum, game) => sum + game.hours, 0);
  if (!Number.isFinite(limit) || limit >= totalHours) return games;

  let remainingHours = Math.max(0, limit);
  const selected = [];
  const sortedGames = [...games].sort((left, right) => right.hours - left.hours);
  for (const game of sortedGames) {
    if (remainingHours <= 0) break;
    if (game.hours <= remainingHours) {
      selected.push(game);
      remainingHours -= game.hours;
      continue;
    }

    const sourceHours = Array.isArray(game.sourceHours) && game.hours > 0
      ? game.sourceHours.map((item) => ({ ...item, hours: item.hours * (remainingHours / game.hours) }))
      : game.sourceHours;
    selected.push({ ...game, hours: remainingHours, originalHours: game.hours, ...(sourceHours ? { sourceHours } : {}) });
    remainingHours = 0;
  }
  return selected;
}

/** Return games inside an inclusive hours range, ordered from most to least played. */
export function selectGamesByHoursRange(games, minimum = 0, maximum = Infinity) {
  return games
    .filter((game) => game.hours >= minimum && game.hours <= maximum)
    .sort((left, right) => right.hours - left.hours);
}
