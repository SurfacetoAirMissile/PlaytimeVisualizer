export const SHARE_URL_LIMIT = 2_000;

const SHARE_TOKEN_PREFIX = "PS1.";
const MAX_SHARE_TOKEN_LENGTH = 2_000_000;
const MAX_UNCOMPRESSED_BYTES = 8 * 1024 * 1024;
const MAX_DATASETS = 100;
const MAX_GAMES_PER_DATASET = 25_000;
const MAX_TOTAL_GAMES = 100_000;
const MAX_TITLE_LENGTH = 2_000;
const MAX_SOURCE_LENGTH = 2_000;
const MAX_SOURCES_PER_GAME = 500;
const MAX_DISPLAY_NAME_LENGTH = 200;

/** Compress a selected dataset snapshot into a portable, URL-safe share token. */
export async function encodeShareToken(snapshot) {
  const normalized = normalizeSnapshot(snapshot);
  const json = JSON.stringify(normalized);
  const uncompressed = new TextEncoder().encode(json);
  if (uncompressed.byteLength > MAX_UNCOMPRESSED_BYTES) {
    throw new Error("This selection is too large to encode as a share string. Try sharing fewer datasets.");
  }

  const compressed = await transformBytes(uncompressed, globalThis.CompressionStream);
  const token = `${SHARE_TOKEN_PREFIX}${bytesToBase64Url(compressed)}`;
  if (token.length > MAX_SHARE_TOKEN_LENGTH) {
    throw new Error("This selection is too large to encode as a share string. Try sharing fewer datasets.");
  }
  return token;
}

/** Decode and validate a share token before any of its data reaches the report UI. */
export async function decodeShareToken(value) {
  const token = typeof value === "string" ? value.trim() : "";
  if (token.length > MAX_SHARE_TOKEN_LENGTH) {
    throw new Error("That share string is too large to load.");
  }
  if (!token.startsWith(SHARE_TOKEN_PREFIX)) {
    throw new Error("That doesn’t look like a Playtime Visualizer share string.");
  }

  const base64 = token.slice(SHARE_TOKEN_PREFIX.length);
  const compressed = base64UrlToBytes(base64);
  let json;
  try {
    const bytes = await transformBytes(compressed, globalThis.DecompressionStream, MAX_UNCOMPRESSED_BYTES);
    json = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (error) {
    if (error instanceof RangeError) throw error;
    throw new Error("That share string is damaged or isn’t supported by this browser.");
  }

  let snapshot;
  try {
    snapshot = JSON.parse(json);
  } catch {
    throw new Error("That share string doesn’t contain a valid dataset.");
  }
  return normalizeSnapshot(snapshot);
}

/** Return a URL when it fits the agreed limit, otherwise return the pasteable token. */
export function createShareOutput(token, currentUrl, urlLimit = SHARE_URL_LIMIT) {
  const url = new URL(currentUrl);
  url.hash = `share=${token}`;
  const link = url.href;
  return link.length <= urlLimit
    ? { kind: "url", value: link, urlLength: link.length }
    : { kind: "code", value: token, urlLength: link.length };
}

export function getShareTokenFromHash(hash) {
  const fragment = typeof hash === "string" ? hash.replace(/^#/, "") : "";
  return new URLSearchParams(fragment).get("share");
}

/** Strip the share key while preserving any unrelated fragment parameters. */
export function removeShareTokenFromUrl(currentUrl) {
  const url = new URL(currentUrl);
  const params = new URLSearchParams(url.hash.replace(/^#/, ""));
  params.delete("share");
  const remaining = params.toString();
  url.hash = remaining ? `#${remaining}` : "";
  return url.href;
}

function normalizeSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || snapshot.version !== 1) {
    throw new Error("This share string uses an unsupported format.");
  }
  if (!Array.isArray(snapshot.datasets) || snapshot.datasets.length === 0 || snapshot.datasets.length > MAX_DATASETS) {
    throw new Error(`A share must contain between 1 and ${MAX_DATASETS} datasets.`);
  }

  let totalGames = 0;
  const datasets = snapshot.datasets.map((dataset, datasetIndex) => {
    if (!dataset || typeof dataset !== "object") {
      throw new Error(`Dataset ${datasetIndex + 1} is invalid.`);
    }
    const displayName = typeof dataset.displayName === "string" ? dataset.displayName.trim() : "";
    if (!displayName || displayName.length > MAX_DISPLAY_NAME_LENGTH) {
      throw new Error(`Dataset ${datasetIndex + 1} needs a display name of ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`);
    }
    if (!Array.isArray(dataset.games) || dataset.games.length === 0 || dataset.games.length > MAX_GAMES_PER_DATASET) {
      throw new Error(`Dataset ${datasetIndex + 1} has an invalid number of game rows.`);
    }

    totalGames += dataset.games.length;
    if (totalGames > MAX_TOTAL_GAMES) {
      throw new Error("This share contains too many game rows to load safely.");
    }

    let totalHours = 0;
    const games = dataset.games.map((game, gameIndex) => {
      const title = typeof game?.title === "string" ? game.title.trim() : "";
      const hours = game?.hours;
      if (!title || title.length > MAX_TITLE_LENGTH || !Number.isFinite(hours) || hours < 0) {
        throw new Error(`Dataset ${datasetIndex + 1}, game ${gameIndex + 1} has invalid title or hours.`);
      }
      const sourceHours = normalizeSourceHours(game.sourceHours, hours, datasetIndex, gameIndex);
      totalHours += hours;
      if (!Number.isFinite(totalHours)) {
        throw new Error(`Dataset ${datasetIndex + 1} has a playtime total that is too large.`);
      }
      return { title, hours, ...(sourceHours ? { sourceHours } : {}) };
    });
    if (totalHours <= 0) {
      throw new Error(`Dataset ${datasetIndex + 1} must have some recorded playtime.`);
    }
    return { displayName, games };
  });

  const gameLimit = snapshot.gameLimit;
  if (gameLimit !== null && (!Number.isInteger(gameLimit) || gameLimit < 1 || gameLimit > MAX_GAMES_PER_DATASET)) {
    throw new Error("The share contains an invalid games-per-display setting.");
  }

  const savedDisplayLimitMode = snapshot.displayLimitMode ?? "games";
  const isLegacyHoursThreshold = savedDisplayLimitMode === "under-hours" || savedDisplayLimitMode === "over-hours";
  const displayLimitMode = isLegacyHoursThreshold ? "hours-range" : savedDisplayLimitMode;
  if (!new Set(["games", "hours", "hours-range"]).has(displayLimitMode)) {
    throw new Error("The share contains an invalid display-limit mode.");
  }
  const hoursLimit = snapshot.hoursLimit ?? null;
  if (hoursLimit !== null && (!Number.isSafeInteger(hoursLimit) || hoursLimit < 1)) {
    throw new Error("The share contains an invalid first-hours setting.");
  }
  const hoursMinLimit = isLegacyHoursThreshold ? 0 : snapshot.hoursMinLimit ?? 0;
  const hoursMaxLimit = snapshot.hoursMaxLimit
    ?? (savedDisplayLimitMode === "under-hours"
      ? snapshot.underHoursLimit ?? null
      : savedDisplayLimitMode === "over-hours"
        ? snapshot.overHoursLimit ?? snapshot.underHoursLimit ?? 1
        : null);
  if (!Number.isFinite(hoursMinLimit) || hoursMinLimit < 0
    || (hoursMaxLimit !== null && (!Number.isFinite(hoursMaxLimit) || hoursMaxLimit < 0))) {
    throw new Error("The share contains invalid hours-range bounds.");
  }
  if (hoursMaxLimit !== null && hoursMinLimit > hoursMaxLimit) {
    throw new Error("The share contains invalid hours-range bounds.");
  }

  return { version: 1, gameLimit, displayLimitMode, hoursLimit, hoursMinLimit, hoursMaxLimit, datasets };
}

function normalizeSourceHours(sourceHours, expectedHours, datasetIndex, gameIndex) {
  if (sourceHours === undefined) return null;
  if (!Array.isArray(sourceHours) || sourceHours.length === 0 || sourceHours.length > MAX_SOURCES_PER_GAME) {
    throw new Error(`Dataset ${datasetIndex + 1}, game ${gameIndex + 1} has invalid source tags.`);
  }

  const normalized = [];
  let total = 0;
  sourceHours.forEach((item) => {
    const source = typeof item?.source === "string" ? item.source.trim() : "";
    const hours = item?.hours;
    if (source.length > MAX_SOURCE_LENGTH || !Number.isFinite(hours) || hours < 0) {
      throw new Error(`Dataset ${datasetIndex + 1}, game ${gameIndex + 1} has invalid source tags.`);
    }
    total += hours;
    if (!Number.isFinite(total)) {
      throw new Error(`Dataset ${datasetIndex + 1}, game ${gameIndex + 1} has source totals that are too large.`);
    }
    const key = source.toLocaleLowerCase();
    const existing = normalized.find((entry) => entry.source.toLocaleLowerCase() === key);
    if (existing) existing.hours += hours;
    else normalized.push({ source, hours });
  });
  if (Math.abs(total - expectedHours) > Math.max(1, expectedHours) * 1e-8) {
    throw new Error(`Dataset ${datasetIndex + 1}, game ${gameIndex + 1} has source totals that do not match its playtime.`);
  }
  return normalized;
}

async function transformBytes(bytes, Transformer, maxOutputBytes = Infinity) {
  if (typeof Transformer !== "function") {
    throw new Error("This browser doesn’t support compressed share data. Try a current version of Chrome, Firefox, Safari, or Edge.");
  }
  const format = "gzip";
  const transform = new Transformer(format);
  const stream = new Blob([bytes]).stream().pipeThrough(transform);
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxOutputBytes) {
        await reader.cancel();
        throw new RangeError("The expanded share data is too large to load safely.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const result = new Uint8Array(total);
  let offset = 0;
  chunks.forEach((chunk) => {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  });
  return result;
}

function bytesToBase64Url(bytes) {
  const chunks = [];
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
  }
  return btoa(chunks.join("")).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64UrlToBytes(value) {
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("That share string has an invalid encoding.");
  }
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  let binary;
  try {
    binary = atob(padded);
  } catch {
    throw new Error("That share string has an invalid encoding.");
  }
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
