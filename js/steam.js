function escapeCsvField(value) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function hoursForCsv(hours) {
  return Number(hours).toFixed(6).replace(/\.?0+$/, "");
}

/** Serialize Steam games into the same title-and-hours format used by uploads. */
export function steamGamesToCsv(games) {
  if (!Array.isArray(games) || games.length === 0) {
    throw new TypeError("At least one Steam game is required to create a CSV.");
  }

  const rows = ["Game,Playtime (Hours)"];
  for (const game of games) {
    const title = typeof game?.title === "string" ? game.title.trim() : "";
    const hours = Number(game?.hours);
    if (!title || !Number.isFinite(hours) || hours < 0) continue;
    rows.push(`${escapeCsvField(title)},${hoursForCsv(hours)}`);
  }
  if (rows.length === 1) throw new TypeError("Steam returned no games with recorded playtime.");
  return `${rows.join("\r\n")}\r\n`;
}

export function steamCsvFileName(steamId) {
  const safeId = String(steamId).replace(/[^\da-z_-]/gi, "_");
  return `steam_playtime_${safeId}.csv`;
}
