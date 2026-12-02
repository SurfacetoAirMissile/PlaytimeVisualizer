/** Return the most-played games up to a limit without changing the source order. */
export function selectTopGames(games, limit = Infinity) {
  if (!Number.isFinite(limit) || limit >= games.length) return games;

  const count = Math.max(0, Math.floor(limit));
  return [...games]
    .sort((left, right) => right.hours - left.hours)
    .slice(0, count);
}
