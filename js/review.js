const DURATION_PATTERN = /(\d[\d,]*(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/gi;
const DURATION_CONTEXT_PATTERN = /(\d[\d,]*(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i;
const HEADER_LINES = new Set([
  "all games",
  "game",
  "games",
  "game title",
  "title",
  "name",
  "hours",
  "hours played",
  "playtime",
  "recently played",
  "last played",
  "sort by",
  "library",
  "home",
  "store",
  "community",
]);

function parseNumber(value) {
  const number = Number(value.replaceAll(",", ""));
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function isHeaderLine(text) {
  const normalized = text.toLocaleLowerCase().replace(/[:.]+$/, "").trim();
  return HEADER_LINES.has(normalized);
}

function cleanTitle(value) {
  return value
    .replace(/\s+(?:on\s+record|last\s+played|played|total)\s*$/i, "")
    .replace(/[\s:|–—-]+$/, "")
    .trim();
}

function parseDurationLine(text, confidence, allowBareNumbers) {
  const matches = Array.from(text.matchAll(DURATION_PATTERN));
  const match = matches.at(-1);
  let title;
  let hours;

  if (match) {
    title = cleanTitle(text.slice(0, match.index));
    const value = parseNumber(match[1]);
    if (value === null) return null;
    hours = /^m(?:in)?/i.test(match[2]) ? value / 60 : value;
  } else if (allowBareNumbers) {
    const bareNumber = text.match(/^(.*?)\s+(\d[\d,]*(?:\.\d+)?)\s*$/);
    if (!bareNumber) return null;
    title = cleanTitle(bareNumber[1]);
    hours = parseNumber(bareNumber[2]);
  } else {
    return null;
  }

  if (hours === null || !title || !/[\p{L}\p{N}]/u.test(title) || isHeaderLine(title)) return null;
  return { title, hours, confidence };
}

function normalizedSourceHours(sourceHours, totalHours) {
  if (!Array.isArray(sourceHours) || sourceHours.length === 0) return null;
  const valid = sourceHours.map((item) => ({
    source: String(item?.source ?? "").trim(),
    hours: Number(item?.hours),
  }));
  if (valid.some((item) => !Number.isFinite(item.hours) || item.hours < 0)) return null;
  const sourceTotal = valid.reduce((sum, item) => sum + item.hours, 0);
  if (!Number.isFinite(sourceTotal)) return null;
  if (sourceTotal === 0) return valid.map((item, index) => ({ ...item, hours: index === 0 ? totalHours : 0 }));
  return valid.map((item) => ({ ...item, hours: item.hours / sourceTotal * totalHours }));
}

function addSourceHours(target, sourceHours) {
  sourceHours.forEach((item) => {
    const key = item.source.toLocaleLowerCase();
    const existing = target.find((candidate) => candidate.source.toLocaleLowerCase() === key);
    if (existing) existing.hours += item.hours;
    else target.push({ ...item });
  });
}

/** Convert OCR line output into likely title/playtime rows for human review. */
export function extractOcrGameRows(ocrLines) {
  const lines = (Array.isArray(ocrLines) ? ocrLines : String(ocrLines ?? "").split(/\r?\n/))
    .map((line) => (typeof line === "string"
      ? { text: line, confidence: null }
      : { text: String(line?.text ?? ""), confidence: Number.isFinite(line?.confidence) ? line.confidence : null }))
    .map((line) => ({
      ...line,
      text: line.text.replace(/[\u00a0\t]+/g, " ").replace(/\s+/g, " ").trim(),
    }))
    .filter((line) => line.text.length > 0);

  const hasDurationContext = lines.some((line) => DURATION_CONTEXT_PATTERN.test(line.text)
    || /\b(?:hours?|playtime|played|on\s+record)\b/i.test(line.text));

  return lines
    .map((line) => parseDurationLine(line.text, line.confidence, hasDurationContext))
    .filter(Boolean);
}

/** Validate editable review rows, merge duplicate titles, and compute their total. */
export function validateReviewRows(rows) {
  const gamesByTitle = new Map();

  rows.forEach((row, index) => {
    const title = String(row?.title ?? "").trim();
    const hoursText = String(row?.hours ?? "").trim();
    if (!title && !hoursText) return;
    if (!title) throw new Error(`Row ${index + 1} needs a game title.`);
    if (!hoursText) throw new Error(`Row ${index + 1} needs playtime hours.`);

    const hours = Number(hoursText.replaceAll(",", ""));
    if (!Number.isFinite(hours) || hours < 0) {
      throw new Error(`Playtime on row ${index + 1} must be a finite, non-negative number.`);
    }

    const key = title.toLocaleLowerCase();
    const existing = gamesByTitle.get(key);
    const sourceHours = normalizedSourceHours(row?.sourceHours, hours);
    if (existing) {
      if (existing.sourceHours || sourceHours) {
        existing.sourceHours ??= [{ source: "", hours: existing.hours }];
        addSourceHours(existing.sourceHours, sourceHours ?? [{ source: "", hours }]);
      }
      existing.hours += hours;
      if (!Number.isFinite(existing.hours)) {
        throw new Error("The total playtime is too large to calculate safely.");
      }
    } else {
      gamesByTitle.set(key, {
        title,
        hours,
        ...(sourceHours ? { sourceHours } : {}),
      });
    }
  });

  const games = Array.from(gamesByTitle.values());
  if (games.length === 0) throw new Error("Add at least one game before importing.");

  const csvTotal = games.reduce((sum, game) => sum + game.hours, 0);
  if (!Number.isFinite(csvTotal)) throw new Error("The total playtime is too large to calculate safely.");
  if (csvTotal <= 0) throw new Error("The total playtime must be greater than zero.");
  return { games, csvTotal };
}
