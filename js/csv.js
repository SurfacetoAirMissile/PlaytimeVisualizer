const TITLE_HEADERS = new Set([
  "game", "games", "gamename", "gametitle", "title", "name", "app", "appname", "product",
]);

const HOURS_HEADERS = new Set([
  "hours", "hour", "playtime", "playtimehours", "playtimeinhours", "hoursplayed", "totalhours", "totalplaytimehours",
]);

const DELIMITERS = [",", ";", "\t", "|"];
export const HOUR_DISTRIBUTION_RATIO_BASELINE = 0.1;
const EXPONENTIAL_SCALE_STRENGTH = 2;
// Reverse the curve above the baseline so nearby higher ratios use more of the scale.
const UPPER_EXPONENTIAL_SCALE_STRENGTH = -2;

function normalizedHeader(value) {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
}

function detectDelimiter(text) {
  const counts = new Map(DELIMITERS.map((delimiter) => [delimiter, 0]));
  let inQuotes = false;
  const sampleLength = Math.min(text.length, 32_768);

  for (let index = 0; index < sampleLength; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (inQuotes && text[index + 1] === '"') {
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && counts.has(character)) {
      counts.set(character, counts.get(character) + 1);
    }
  }

  return DELIMITERS.reduce((best, delimiter) => (
    counts.get(delimiter) > counts.get(best) ? delimiter : best
  ), DELIMITERS[0]);
}

function parseRows(text, delimiter) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (inQuotes) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"' && field.trim() === "") {
      field = "";
      inQuotes = true;
    } else if (character === delimiter) {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      if (character === "\r" && text[index + 1] === "\n") index += 1;
    } else {
      field += character;
    }
  }

  if (inQuotes) {
    throw new Error("The CSV contains a quoted field that was never closed.");
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((values) => values.some((value) => value.trim() !== ""));
}

function parseHours(value, rowNumber) {
  const cleaned = value.trim().replaceAll(",", "");
  const result = Number(cleaned);
  if (cleaned === "" || !Number.isFinite(result) || result < 0) {
    throw new Error(`Playtime on row ${rowNumber} must be a finite, non-negative number.`);
  }
  return result;
}

function isHoursValue(value) {
  const cleaned = value.trim().replaceAll(",", "");
  return cleaned !== "" && Number.isFinite(Number(cleaned)) && Number(cleaned) >= 0;
}

function normalizedSource(value) {
  return String(value ?? "").trim();
}

function addSourceHours(sourceHours, source, hours) {
  const label = normalizedSource(source);
  const key = label.toLocaleLowerCase();
  const existing = sourceHours.find((item) => item.source.toLocaleLowerCase() === key);
  if (existing) existing.hours += hours;
  else sourceHours.push({ source: label, hours });
}

/** Parse a playtime CSV into normalized game rows, combining duplicate titles. */
export function parsePlaytimeCsv(sourceText) {
  if (typeof sourceText !== "string") {
    throw new TypeError("CSV content must be text.");
  }

  const text = sourceText.replace(/^\uFEFF/, "");
  if (!text.trim()) throw new Error("The CSV file is empty.");

  const rows = parseRows(text, detectDelimiter(text));
  if (rows.length === 0) throw new Error("The CSV file is empty.");

  const headers = rows[0].map(normalizedHeader);
  let titleIndex = headers.findIndex((header) => TITLE_HEADERS.has(header));
  let hoursIndex = headers.findIndex((header) => HOURS_HEADERS.has(header));
  let dataRows;
  let firstDataRowNumber;
  let hasSourceColumn;

  if (titleIndex >= 0 && hoursIndex >= 0) {
    hasSourceColumn = rows[0].length >= 3;
    dataRows = rows.slice(1);
    firstDataRowNumber = 2;
  } else if (rows[0].length >= 2 && isHoursValue(rows[0][1])) {
    titleIndex = 0;
    hoursIndex = 1;
    hasSourceColumn = rows[0].length >= 3;
    dataRows = rows;
    firstDataRowNumber = 1;
  } else if (rows[0].length >= 2) {
    titleIndex = 0;
    hoursIndex = 1;
    hasSourceColumn = rows[0].length >= 3;
    dataRows = rows.slice(1);
    firstDataRowNumber = 2;
  } else {
    throw new Error("CSV needs a game/title column and a playtime-hours column.");
  }

  const gamesByTitle = new Map();
  for (let index = 0; index < dataRows.length; index += 1) {
    const row = dataRows[index];
    const rowNumber = firstDataRowNumber + index;
    if (Math.max(titleIndex, hoursIndex) >= row.length) {
      throw new Error(`CSV row ${rowNumber} does not contain the expected columns.`);
    }

    const title = row[titleIndex].trim();
    if (!title) continue;

    const hours = parseHours(row[hoursIndex], rowNumber);
    const key = title.toLocaleLowerCase();
    const existing = gamesByTitle.get(key);
    if (existing) {
      existing.hours += hours;
      if (hasSourceColumn) addSourceHours(existing.sourceHours, row[2], hours);
      if (!Number.isFinite(existing.hours)) {
        throw new Error("The total playtime in the CSV is too large to calculate safely.");
      }
    } else {
      const game = { title, hours };
      if (hasSourceColumn) {
        game.sourceHours = [];
        addSourceHours(game.sourceHours, row[2], hours);
      }
      gamesByTitle.set(key, game);
    }
  }

  const games = Array.from(gamesByTitle.values());
  if (games.length === 0) throw new Error("No game titles with playtime were found in the CSV.");

  const csvTotal = games.reduce((sum, game) => sum + game.hours, 0);
  if (!Number.isFinite(csvTotal)) {
    throw new Error("The total playtime in the CSV is too large to calculate safely.");
  }
  if (csvTotal <= 0) throw new Error("The total playtime in the CSV must be greater than zero.");

  return { games, csvTotal };
}

export function calculateHourDistributionRatio(games) {
  const positiveHours = games.map((game) => game.hours).filter((hours) => hours > 0);
  if (positiveHours.length <= 1) return 1;

  const total = positiveHours.reduce((sum, hours) => sum + hours, 0);
  const concentration = positiveHours.reduce((sum, hours) => sum + (hours / total) ** 2, 0);
  const evenSplit = 1 / positiveHours.length;
  return Math.min(1, Math.max(0, (concentration - evenSplit) / (1 - evenSplit)));
}

/** Map the hour distribution ratio onto a 0–100 exponential scale with 0.1 at its midpoint. */
export function hourDistributionRatioScalePosition(ratio) {
  const boundedRatio = Math.min(1, Math.max(0, ratio));
  const exponentialProgress = (value, strength) => (
    Math.expm1(strength * value) / Math.expm1(strength)
  );

  if (boundedRatio <= HOUR_DISTRIBUTION_RATIO_BASELINE) {
    return 50 * exponentialProgress(
      boundedRatio / HOUR_DISTRIBUTION_RATIO_BASELINE,
      EXPONENTIAL_SCALE_STRENGTH,
    );
  }
  return 50 + 50 * exponentialProgress(
    (boundedRatio - HOUR_DISTRIBUTION_RATIO_BASELINE) / (1 - HOUR_DISTRIBUTION_RATIO_BASELINE),
    UPPER_EXPONENTIAL_SCALE_STRENGTH,
  );
}
