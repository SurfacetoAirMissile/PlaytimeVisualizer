const STEAM_API_ROOT = "https://api.steampowered.com";
const STEAM_ID64_PATTERN = /^\d{17}$/;
const VANITY_ID_PATTERN = /^[a-zA-Z0-9_-]{2,32}$/;

export class SteamApiError extends Error {
  constructor(message, statusCode = 502) {
    super(message);
    this.name = "SteamApiError";
    this.statusCode = statusCode;
  }
}

/** Accept a Steam Community profile URL, a SteamID64, or a vanity/custom ID. */
export function parseSteamProfileInput(input) {
  if (typeof input !== "string" || !input.trim()) {
    throw new SteamApiError("Enter a Steam profile URL, Steam ID64, or custom ID.", 400);
  }

  const value = input.trim();
  if (STEAM_ID64_PATTERN.test(value)) return { type: "steamid64", value };

  const looksLikeUrl = /^[a-z][a-z\d+.-]*:\/\//i.test(value)
    || /^steamcommunity\.com(?:\/|$)/i.test(value)
    || /^www\.steamcommunity\.com(?:\/|$)/i.test(value);

  if (looksLikeUrl) {
    let url;
    try {
      url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`);
    } catch {
      throw new SteamApiError("That Steam profile URL is not valid.", 400);
    }

    if (!['steamcommunity.com', 'www.steamcommunity.com'].includes(url.hostname.toLowerCase())
      || !["http:", "https:"].includes(url.protocol)
      || url.username
      || url.password) {
      throw new SteamApiError("Use a steamcommunity.com profile URL.", 400);
    }

    let segments;
    try {
      segments = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    } catch {
      throw new SteamApiError("That Steam profile URL contains an invalid path.", 400);
    }

    if (segments.length !== 2) {
      throw new SteamApiError("Use a /id/custom-name or /profiles/SteamID64 profile URL.", 400);
    }
    if (segments[0] === "profiles" && STEAM_ID64_PATTERN.test(segments[1])) {
      return { type: "steamid64", value: segments[1] };
    }
    if (segments[0] === "id" && VANITY_ID_PATTERN.test(segments[1])) {
      return { type: "vanity", value: segments[1] };
    }
    throw new SteamApiError("Use a /id/custom-name or /profiles/SteamID64 profile URL.", 400);
  }

  if (VANITY_ID_PATTERN.test(value)) return { type: "vanity", value };
  throw new SteamApiError("Custom IDs must be 2–32 letters, numbers, underscores, or hyphens.", 400);
}

async function requestSteamJson(url, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw new SteamApiError("Steam took too long to respond. Please try again.", 504);
    }
    throw new SteamApiError("Could not reach Steam. Check your connection and try again.", 502);
  }

  if (!response.ok) {
    throw new SteamApiError(`Steam’s Web API returned an error (${response.status}).`, 502);
  }

  try {
    return await response.json();
  } catch {
    throw new SteamApiError("Steam returned an unreadable response. Please try again.", 502);
  }
}

async function resolveVanityId(vanityId, apiKey, fetchImpl) {
  const url = new URL(`${STEAM_API_ROOT}/ISteamUser/ResolveVanityURL/v1/`);
  url.search = new URLSearchParams({ key: apiKey, vanityurl: vanityId }).toString();
  const payload = await requestSteamJson(url, fetchImpl);
  const response = payload?.response;
  if (response?.success !== 1 || !STEAM_ID64_PATTERN.test(String(response.steamid ?? ""))) {
    throw new SteamApiError(`Steam custom ID “${vanityId}” could not be found.`, 404);
  }
  return String(response.steamid);
}

/** Fetch public owned-game data, keeping the Steam API key server-side. */
export async function fetchSteamGames(profileInput, {
  apiKey = process.env.STEAM_API_KEY,
  fetchImpl = globalThis.fetch,
} = {}) {
  const profile = parseSteamProfileInput(profileInput);
  if (typeof apiKey !== "string" || !apiKey.trim()) {
    throw new SteamApiError("Steam API is not configured. Set STEAM_API_KEY on the server.", 503);
  }

  const cleanApiKey = apiKey.trim();
  const steamId = profile.type === "steamid64"
    ? profile.value
    : await resolveVanityId(profile.value, cleanApiKey, fetchImpl);
  const url = new URL(`${STEAM_API_ROOT}/IPlayerService/GetOwnedGames/v1/`);
  url.search = new URLSearchParams({
    key: cleanApiKey,
    steamid: steamId,
    include_appinfo: "1",
    include_played_free_games: "1",
  }).toString();
  const payload = await requestSteamJson(url, fetchImpl);
  const rawGames = payload?.response?.games;
  if (!Array.isArray(rawGames)) {
    throw new SteamApiError("Steam did not return a game list. Check the API key and profile settings.", 502);
  }

  const games = rawGames.flatMap((game) => {
    const title = typeof game?.name === "string" ? game.name.trim() : "";
    const playtimeMinutes = Number(game?.playtime_forever);
    if (!title || !Number.isSafeInteger(playtimeMinutes) || playtimeMinutes <= 0) return [];
    return [{ title, playtimeMinutes, hours: playtimeMinutes / 60 }];
  });

  if (games.length === 0) {
    throw new SteamApiError(
      "No played games were returned. Make sure Game details are public and the account has recorded playtime.",
      422,
    );
  }

  return { steamId, games };
}
