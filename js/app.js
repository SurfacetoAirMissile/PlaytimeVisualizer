import {
  parsePlaytimeCsv,
  calculateHourDistributionRatio,
  hourDistributionRatioScalePosition,
} from "./csv.js";
import { steamCsvFileName, steamGamesToCsv } from "./steam.js";
import { createBrowserDatasetStore } from "./dataset-store.js";
import {
  createShareOutput,
  decodeShareToken,
  encodeShareToken,
  getShareTokenFromHash,
  removeShareTokenFromUrl,
} from "./share.js";
import { selectFirstHours, selectGamesByHoursRange, selectTopGames } from "./game-filter.js";
import {
  collectAvailableSources,
  collectSharedGameCoverage,
  filterDatasetsBySources,
} from "./compare.js";
import { extractOcrGameRows, validateReviewRows } from "./review.js";
import {
  formatHours,
  formatPercent,
  renderBarChart,
  renderBubbleChart,
  renderPieChart,
  renderDatasetTotalPieChart,
  renderGamePlaytimePieChart,
  colorForTitle,
  createBubbleLayout,
  createBubbleScene,
} from "./charts.js";

// Keep the OCR implementation available for future work, but don't expose it in this UI yet.
const OCR_IMPORT_ENABLED = false;
const COMBINED_COMPARISON_KEY = "combined";
const AVAILABLE_THEMES = new Set(["default", "black-white", "hyperion", "jakobs", "dahl", "maliwan", "tediore", "torgue", "vladof"]);
const store = createBrowserDatasetStore();
const fileInput = document.querySelector("#file-input");
const dropzone = document.querySelector("#dropzone");
const feedback = document.querySelector("#upload-feedback");
const privacyNote = document.querySelector("#privacy-note-text");
const steamForm = document.querySelector("#steam-import-form");
const steamImportSection = document.querySelector("#steam-import");
const steamProfileInput = document.querySelector("#steam-profile");
const steamImportButton = document.querySelector("#steam-import-button");
const steamFeedback = document.querySelector("#steam-feedback");
const importReview = document.querySelector("#import-review");
const reviewQueue = document.querySelector("#review-queue");
const reviewCount = document.querySelector("#review-count");
const reviewSummary = document.querySelector("#review-summary");
const datasetsSection = document.querySelector("#datasets-section");
const datasetsContainer = document.querySelector("#datasets");
const datasetCount = document.querySelector("#dataset-count");
const gameLimitInput = document.querySelector("#game-limit");
const hoursLimitInput = document.querySelector("#hours-limit");
const hoursRangeControl = document.querySelector("#hours-range-control");
const hoursMinLimitInput = document.querySelector("#hours-min-limit");
const hoursMaxLimitInput = document.querySelector("#hours-max-limit");
const gameLimitControl = document.querySelector(".game-limit-control");
const gameLimitValue = document.querySelector("#game-limit-value");
const gameLimitHint = document.querySelector("#game-limit-hint");
const displayLimitModeInput = document.querySelector("#display-limit-mode");
const emptyState = document.querySelector("#empty-state");
const shareDialog = document.querySelector("#share-dialog");
const shareDatasetList = document.querySelector("#share-dataset-list");
const shareFeedback = document.querySelector("#share-feedback");
const shareOutput = document.querySelector("#share-output");
const shareOutputHeading = document.querySelector("#share-output-heading");
const shareOutputHint = document.querySelector("#share-output-hint");
const shareOutputValue = document.querySelector("#share-output-value");
const shareOutputStatus = document.querySelector("#share-output-status");
const copyShareOutputButton = document.querySelector("#copy-share-output");
const loadShareForm = document.querySelector("#load-share-form");
const shareCodeInput = document.querySelector("#share-code-input");
const sharedViewBanner = document.querySelector("#shared-view-banner");
const exitSharedViewButton = document.querySelector("#exit-shared-view");
const openShareDialogButton = document.querySelector("#open-share-dialog");
const themeSelect = document.querySelector("#theme-select");
const displayList = document.querySelector("#display-list");
const chartDisplayLists = {
  bar: document.querySelector("#bar-displays"),
  pie: document.querySelector("#pie-displays"),
  bubble: document.querySelector("#bubble-displays"),
};
const chartLabelToggles = {
  bar: document.querySelector("#bar-label-toggle"),
  pie: document.querySelector("#pie-label-toggle"),
  bubble: document.querySelector("#bubble-label-toggle"),
};
const gameBreakdowns = document.querySelector("#game-breakdowns");
const sharedGameCount = document.querySelector("#shared-game-count");
const sharedGameStatus = document.querySelector("#shared-game-status");
const gameOverlapCount = document.querySelector("#game-overlap-count");
const gameOverlapList = document.querySelector("#game-overlap-list");
const gamePicker = document.querySelector("#game-picker");
const gamePickerTrigger = document.querySelector("#game-picker-trigger");
const gamePickerValue = document.querySelector("#game-picker-value");
const gamePickerMeta = document.querySelector("#game-picker-meta");
const gamePickerListbox = document.querySelector("#game-picker-listbox");
const sourceFilter = document.querySelector("#source-filter");
const sourceFilterTrigger = document.querySelector("#source-filter-trigger");
const sourceFilterValue = document.querySelector("#source-filter-value");
const sourceFilterList = document.querySelector("#source-filter-list");
const sourceFilterSelectAll = document.querySelector("#source-filter-select-all");
const sourceFilterOptions = document.querySelector("#source-filter-options");
const selectedGamePie = document.querySelector("#selected-game-pie");
const selectedGameLegend = document.querySelector("#selected-game-legend");
let gameLimit = null;
let displayLimitMode = "games";
let hoursLimit = null;
let hoursMinLimit = 0;
let hoursMaxLimit = null;
let pendingImports = [];
let ocrWorkerPromise = null;
let sharedView = null;
let currentComparisonDatasets = [];
let currentComparisonOptions = [];
let currentSourceOptions = [];
let selectedSourceKeys = null;
let selectedGameKey = COMBINED_COMPARISON_KEY;
let activeGameOptionIndex = 0;
let pendingLimitRenderFrame = null;
let latestDatasetRenderRequest = 0;

initializeTheme();
themeSelect.addEventListener("change", () => {
  applyTheme(themeSelect.value, { persist: true });
  void renderDatasets();
});

configureSteamImport();
if (!store.persistent) {
  privacyNote.textContent = "This browser can’t save data; imported rows last only until this page is reloaded or closed.";
}
void initializeDatasets().catch((error) => {
  showFeedback(error.message || "Could not load datasets from this browser.", "error");
});

function initializeTheme() {
  let savedTheme = "default";
  try {
    const preference = window.localStorage.getItem("playtime-visualizer-theme");
    if (AVAILABLE_THEMES.has(preference)) savedTheme = preference;
  } catch {
    // Theme selection still works for this page when browser storage is unavailable.
  }
  applyTheme(savedTheme, { persist: false });
}

function applyTheme(theme, { persist = false } = {}) {
  const selectedTheme = AVAILABLE_THEMES.has(theme) ? theme : "default";
  document.documentElement.dataset.theme = selectedTheme;
  themeSelect.value = selectedTheme;
  if (!persist) return;
  try {
    window.localStorage.setItem("playtime-visualizer-theme", selectedTheme);
  } catch {
    // The selection remains active until the page is closed.
  }
}

async function initializeDatasets() {
  const token = getShareTokenFromHash(window.location.hash);
  if (token) {
    try {
      const snapshot = await decodeShareToken(token);
      enterSharedView(snapshot, { fromUrl: true });
      showFeedback(`Loaded ${snapshot.datasets.length} shared ${snapshot.datasets.length === 1 ? "dataset" : "datasets"}.`, "success");
    } catch (error) {
      showFeedback(error.message || "Could not load the shared data in this link.", "error");
    }
  }
  await renderDatasets();
}

fileInput.addEventListener("change", async () => {
  await addFiles(fileInput.files);
  fileInput.value = "";
});

reviewQueue.addEventListener("input", (event) => {
  const card = event.target.closest("[data-review-id]");
  if (!card) return;
  const item = pendingImports.find((candidate) => candidate.id === card.dataset.reviewId);
  if (item) captureReviewCard(card, item);
});

reviewQueue.addEventListener("click", async (event) => {
  const actionButton = event.target.closest("[data-review-action]");
  if (!actionButton) return;
  const card = actionButton.closest("[data-review-id]");
  const item = pendingImports.find((candidate) => candidate.id === card?.dataset.reviewId);
  if (!card || !item) return;

  const action = actionButton.dataset.reviewAction;
  if (action === "add-row") {
    captureReviewCard(card, item);
    item.games.push({ title: "", hours: "", confidence: null });
    renderReviewQueue();
    const updatedCard = Array.from(reviewQueue.querySelectorAll("[data-review-id]"))
      .find((candidate) => candidate.dataset.reviewId === item.id);
    updatedCard?.querySelector(".review-table tbody tr:last-child .review-input-title")?.focus();
    return;
  }

  if (action === "remove-row") {
    captureReviewCard(card, item);
    item.games.splice(Number(actionButton.dataset.rowIndex), 1);
    renderReviewQueue();
    return;
  }

  if (action === "discard") {
    discardReviewItem(item.id);
    renderReviewQueue();
    return;
  }

  if (action === "import") {
    captureReviewCard(card, item);
    actionButton.disabled = true;
    try {
      const { games, csvTotal } = validateReviewRows(item.games);
      const displayName = item.displayName.trim();
      if (!displayName) throw new Error("Give this dataset a display name.");
      const dataset = {
        id: makeId(),
        sourceFileName: item.sourceFileName,
        displayName,
        games,
        csvTotal,
        saveToBrowser: false,
      };
      if (sharedView) sharedView.datasets.push(dataset);
      else await store.add(dataset);
      if (item.downloadOnImport) downloadCsv(steamGamesToCsv(games), item.sourceFileName);
      discardReviewItem(item.id);
      renderReviewQueue();
      await renderDatasets();
      showFeedback(`Imported ${games.length} games from ${item.sourceFileName}. Use “Save to browser” to keep it on this device.`, "success");
    } catch (error) {
      actionButton.disabled = false;
      showReviewError(card, error.message || "Please check the reviewed rows.");
    }
  }
});

window.addEventListener("pagehide", () => {
  pendingImports.forEach((item) => {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
  });
  if (ocrWorkerPromise) {
    void ocrWorkerPromise.then((worker) => worker.terminate()).catch(() => {});
  }
});

gameLimitInput.addEventListener("input", () => {
  const selectedLimit = Number(gameLimitInput.value);
  if (displayLimitMode === "hours") {
    hoursLimit = selectedLimit >= Number(gameLimitInput.max) ? null : selectedLimit;
  } else {
    gameLimit = selectedLimit >= Number(gameLimitInput.max) ? null : selectedLimit;
  }
  syncSharedLimitSettings();
  scheduleLimitRender();
});

hoursLimitInput.addEventListener("change", () => {
  const selectedLimit = Number(hoursLimitInput.value);
  if (!Number.isSafeInteger(selectedLimit) || selectedLimit < 1) {
    hoursLimitInput.value = String(hoursLimit ?? hoursLimitInput.max);
    return;
  }
  hoursLimit = selectedLimit >= Number(hoursLimitInput.max) ? null : selectedLimit;
  syncSharedLimitSettings();
  scheduleLimitRender();
});

hoursMinLimitInput.addEventListener("input", () => {
  hoursMinLimit = Math.min(Number(hoursMinLimitInput.value), Number(hoursMaxLimitInput.value));
  hoursMinLimitInput.value = String(hoursMinLimit);
  syncSharedLimitSettings();
  scheduleLimitRender();
});

hoursMaxLimitInput.addEventListener("input", () => {
  hoursMaxLimit = Math.max(Number(hoursMaxLimitInput.value), Number(hoursMinLimitInput.value));
  hoursMaxLimitInput.value = String(hoursMaxLimit);
  syncSharedLimitSettings();
  scheduleLimitRender();
});

function bringHoursRangeHandleForward(input, otherInput) {
  input.style.zIndex = "4";
  otherInput.style.zIndex = "3";
}

hoursMinLimitInput.addEventListener("focus", () => bringHoursRangeHandleForward(hoursMinLimitInput, hoursMaxLimitInput));
hoursMinLimitInput.addEventListener("pointerdown", () => bringHoursRangeHandleForward(hoursMinLimitInput, hoursMaxLimitInput));
hoursMaxLimitInput.addEventListener("focus", () => bringHoursRangeHandleForward(hoursMaxLimitInput, hoursMinLimitInput));
hoursMaxLimitInput.addEventListener("pointerdown", () => bringHoursRangeHandleForward(hoursMaxLimitInput, hoursMinLimitInput));

function syncSharedLimitSettings() {
  if (sharedView) {
    sharedView.gameLimit = gameLimit;
    sharedView.hoursLimit = hoursLimit;
    sharedView.hoursMinLimit = hoursMinLimit;
    sharedView.hoursMaxLimit = hoursMaxLimit;
    sharedView.displayLimitMode = displayLimitMode;
  }
}

function scheduleLimitRender() {
  if (pendingLimitRenderFrame !== null) return;
  pendingLimitRenderFrame = window.requestAnimationFrame(() => {
    pendingLimitRenderFrame = null;
    void renderDatasets({ limitOnly: true });
  });
}

displayLimitModeInput.addEventListener("change", () => {
  displayLimitMode = ["hours", "hours-range"].includes(displayLimitModeInput.value)
    ? displayLimitModeInput.value
    : "games";
  if (sharedView) sharedView.displayLimitMode = displayLimitMode;
  scheduleLimitRender();
});

Object.entries(chartLabelToggles).forEach(([kind, toggle]) => {
  toggle.addEventListener("change", () => {
    void renderDatasets({
      limitOnly: true,
      animateBarLabels: kind === "bar" && toggle.checked,
    });
  });
});

gamePickerTrigger.addEventListener("click", () => {
  setGamePickerOpen(gamePickerListbox.hidden);
});

gamePickerTrigger.addEventListener("keydown", handleGamePickerKeydown);

gamePickerListbox.addEventListener("click", (event) => {
  const option = event.target.closest('[role="option"][data-comparison-key]');
  if (option) selectComparisonGame(option.dataset.comparisonKey);
});

gamePickerListbox.addEventListener("pointerover", (event) => {
  const option = event.target.closest('[role="option"][data-option-index]');
  if (option) setActiveGameOption(Number(option.dataset.optionIndex));
});

sourceFilterTrigger.addEventListener("click", () => {
  setSourceFilterOpen(sourceFilterList.hidden);
});

sourceFilterList.addEventListener("change", (event) => {
  const isSelectAll = event.target === sourceFilterSelectAll;
  const changedSourceKey = event.target.dataset.sourceKey;
  if (isSelectAll) {
    selectedSourceKeys = sourceFilterSelectAll.checked
      ? null
      : new Set();
  } else if (event.target.matches("[data-source-key]")) {
    const checkedKeys = new Set(Array.from(
      sourceFilterOptions.querySelectorAll("input[data-source-key]:checked"),
      (checkbox) => checkbox.dataset.sourceKey,
    ));
    selectedSourceKeys = checkedKeys.size === currentSourceOptions.length ? null : checkedKeys;
  } else {
    return;
  }
  void renderDatasets().then(() => {
    const focusTarget = isSelectAll
      ? sourceFilterSelectAll
      : Array.from(sourceFilterOptions.querySelectorAll("input[data-source-key]"))
        .find((checkbox) => checkbox.dataset.sourceKey === changedSourceKey);
    focusTarget?.focus();
  });
});

sourceFilterList.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  setSourceFilterOpen(false);
  sourceFilterTrigger.focus();
});

document.addEventListener("pointerdown", (event) => {
  if (!gamePicker.contains(event.target)) setGamePickerOpen(false);
  if (!sourceFilter.contains(event.target)) setSourceFilterOpen(false);
});

openShareDialogButton.addEventListener("click", () => {
  void openShareDialog();
});

shareDatasetList.addEventListener("change", () => {
  shareOutput.hidden = true;
  shareOutputValue.value = "";
  shareOutputStatus.textContent = "";
  setShareFeedback("Selection changed. Create a new share to include these choices.");
});

document.querySelector("#close-share-dialog").addEventListener("click", () => {
  if (typeof shareDialog.close === "function") shareDialog.close();
  else shareDialog.removeAttribute("open");
});

document.querySelector("#generate-share").addEventListener("click", () => {
  void generateShareOutput();
});

copyShareOutputButton.addEventListener("click", () => {
  void copyGeneratedShare();
});

exitSharedViewButton.addEventListener("click", () => {
  void exitSharedView();
});

loadShareForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const snapshot = await decodeShareToken(shareCodeInput.value);
    enterSharedView(snapshot, { fromUrl: false });
    await renderDatasets();
    shareCodeInput.value = "";
    showFeedback(`Loaded ${snapshot.datasets.length} shared ${snapshot.datasets.length === 1 ? "dataset" : "datasets"}. Your saved data is unchanged.`, "success");
  } catch (error) {
    showFeedback(error.message || "Could not load that share string.", "error");
  }
});

steamForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const profile = steamProfileInput.value.trim();
  if (!profile || steamImportButton.disabled) return;

  steamImportButton.disabled = true;
  steamImportButton.textContent = "Fetching…";
  steamForm.setAttribute("aria-busy", "true");
  showSteamFeedback("Connecting to Steam and preparing your CSV…", "loading");

  try {
    let response;
    try {
      response = await fetch("/api/steam-games", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile }),
      });
    } catch {
      throw new Error("Could not reach the Steam import server. Run this app with npm start and configure STEAM_API_KEY.");
    }

    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error("The Steam import backend is unavailable. Run this app with npm start and configure STEAM_API_KEY.");
    }
    if (!response.ok) throw new Error(result.error || "Steam import failed. Please try again.");

    const csv = steamGamesToCsv(result.games);
    const { games } = parsePlaytimeCsv(csv);
    const fileName = steamCsvFileName(result.steamId);
    const displayName = `Steam ${result.steamId}`;
    const reviewItem = createReviewItem({ name: fileName }, { games, sourceType: "steam" });
    reviewItem.displayName = displayName;
    reviewItem.downloadOnImport = true;
    pendingImports.push(reviewItem);
    renderReviewQueue();
    showSteamFeedback(`Fetched ${games.length} games. Review them below; ${fileName} downloads after you import.`, "success");
  } catch (error) {
    showSteamFeedback(error.message || "Steam import failed. Please try again.", "error");
  } finally {
    steamImportButton.disabled = false;
    steamImportButton.textContent = "Fetch & review";
    steamForm.removeAttribute("aria-busy");
  }
});

dropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropzone.classList.add("is-dragging");
});

dropzone.addEventListener("dragleave", (event) => {
  if (!dropzone.contains(event.relatedTarget)) dropzone.classList.remove("is-dragging");
});

dropzone.addEventListener("drop", async (event) => {
  event.preventDefault();
  dropzone.classList.remove("is-dragging");
  await addFiles(event.dataTransfer?.files);
});

datasetsContainer.addEventListener("click", async (event) => {
  const removeButton = event.target.closest('[data-action="remove"]');
  if (!removeButton) return;
  const card = removeButton.closest("[data-dataset-id]");
  if (!card) return;
  const datasetId = card.dataset.datasetId;
  if (sharedView) {
    const current = sharedView.datasets.find((dataset) => dataset.id === datasetId);
    if (current?.saveToBrowser) await store.remove(datasetId);
    sharedView.datasets = sharedView.datasets.filter((dataset) => dataset.id !== datasetId);
  } else {
    await store.remove(datasetId);
  }
  clearFeedback();
  await renderDatasets();
});

datasetsContainer.addEventListener("change", async (event) => {
  const card = event.target.closest("[data-dataset-id]");
  if (!card) return;
  const current = (await getActiveDatasets()).find((dataset) => dataset.id === card.dataset.datasetId);
  if (!current) return;

  if (event.target.matches('[data-field="enabled"]')) {
    const enabled = event.target.checked;
    event.target.disabled = true;
    try {
      if (sharedView) {
        if (current.saveToBrowser) await store.update(current.id, { enabled });
        current.enabled = enabled;
      } else {
        await store.update(current.id, { enabled });
      }
      clearFeedback();
      await renderDatasets();
    } catch (error) {
      event.target.checked = current.enabled !== false;
      event.target.disabled = false;
      showFeedback(error.message || "Could not update this dataset’s display setting.", "error");
    }
    return;
  }

  if (event.target.matches('[data-field="save-to-browser"]')) {
    const saveToBrowser = event.target.checked;
    event.target.disabled = true;
    try {
      if (sharedView) {
        if (saveToBrowser) {
          const saved = await store.add({ ...current, saveToBrowser: true });
          current.saveToBrowser = saved.saveToBrowser === true;
        } else {
          await store.remove(current.id);
          current.saveToBrowser = false;
        }
      } else {
        await store.setSaved(current.id, saveToBrowser);
      }
      await renderDatasets();
      showFeedback((sharedView ? current.saveToBrowser : saveToBrowser)
        ? "This dataset is saved only in this browser on this device."
        : sharedView
          ? "This dataset is not saved and will be lost if you leave this shared view."
          : "This dataset is not saved and will be lost if you reload or close this page.", "success");
    } catch (error) {
      event.target.checked = current.saveToBrowser === true;
      event.target.disabled = false;
      showFeedback(error.message || "Could not update this dataset’s browser storage setting.", "error");
    }
    return;
  }

  if (event.target.matches('[data-field="display-name"]')) {
    const displayName = event.target.value.trim();
    if (!displayName) {
      event.target.value = current.displayName;
      showFeedback("A display name can’t be blank.", "error");
      return;
    }
    if (sharedView) {
      current.displayName = displayName;
      if (current.saveToBrowser) await store.update(current.id, { displayName });
    } else {
      await store.update(current.id, { displayName });
    }
    clearFeedback();
    await renderDatasets();
  }

});

async function addFiles(fileList) {
  const files = Array.from(fileList ?? []);
  if (files.length === 0) return;

  const readyToReview = [];
  const errors = [];
  for (const file of files) {
    try {
      if (isCsvFile(file)) {
        const { games } = parsePlaytimeCsv(await file.text());
        readyToReview.push(createReviewItem(file, { games, sourceType: "csv" }));
      } else if (OCR_IMPORT_ENABLED && isSupportedImage(file)) {
        showFeedback(`Reading ${file.name || "image"} with Tesseract.js…`, "loading");
        const result = await recognizeImage(file);
        const lines = result.data.lines?.map((line) => ({
          text: line.text,
          confidence: line.confidence,
        })) ?? result.data.text;
        const games = extractOcrGameRows(lines);
        readyToReview.push(createReviewItem(file, {
          games,
          sourceType: "image",
          rawText: result.data.text,
          previewUrl: URL.createObjectURL(file),
        }));
      } else if (isSupportedImage(file)) {
        errors.push(`${file.name || "Image"}: image OCR imports are currently disabled. Choose a .csv file instead.`);
      } else {
        errors.push(`${file.name || "Unnamed file"}: choose a .csv file.`);
      }
    } catch (error) {
      errors.push(`${file.name || "Unnamed file"}: ${error.message}`);
    }
  }

  if (readyToReview.length > 0) {
    pendingImports.push(...readyToReview);
    renderReviewQueue();
  }

  if (readyToReview.length > 0 && errors.length === 0) {
    showFeedback(`${readyToReview.length} ${readyToReview.length === 1 ? "file is" : "files are"} ready to review. Nothing is imported until you confirm it.`, "success");
  } else if (readyToReview.length > 0) {
    showFeedback(`${readyToReview.length} ${readyToReview.length === 1 ? "file is" : "files are"} ready to review; ${errors.length} ${errors.length === 1 ? "file couldn’t be read" : "files couldn’t be read"}.`, "error", errors);
  } else {
    showFeedback(`${errors.length === 1 ? "This file" : "These files"} couldn’t be added.`, "error", errors);
  }
}

function isCsvFile(file) {
  return file.name?.toLocaleLowerCase().endsWith(".csv") || file.type === "text/csv";
}

function isSupportedImage(file) {
  return ["image/png", "image/jpeg", "image/webp"].includes(file.type)
    || /\.(?:png|jpe?g|webp)$/i.test(file.name ?? "");
}

function createReviewItem(file, { games, sourceType, rawText = "", previewUrl = "" }) {
  const sourceFileName = file.name || (sourceType === "image" ? "Uploaded image" : "Uploaded CSV");
  const displayName = sourceFileName.replace(/\.[^.]+$/, "") || sourceFileName || "Untitled dataset";
  return {
    id: makeId(),
    sourceFileName,
    displayName,
    sourceType,
    games: games.map((game) => ({
      title: game.title,
      hours: String(game.hours),
      confidence: Number.isFinite(game.confidence) ? game.confidence : null,
      ...(Array.isArray(game.sourceHours)
        ? { sourceHours: game.sourceHours.map((item) => ({ ...item })) }
        : {}),
    })),
    hasSourceData: games.some((game) => Array.isArray(game.sourceHours)),
    rawText,
    previewUrl,
  };
}

async function recognizeImage(file) {
  const worker = await getOcrWorker();
  return worker.recognize(file);
}

async function getOcrWorker() {
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = import("https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.esm.min.js")
      .then((module) => (module.createWorker ?? module.default?.createWorker)("eng", 1, {
        workerPath: "https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/worker.min.js",
        langPath: "https://tessdata.projectnaptha.com/4.0.0",
        logger: ({ status, progress }) => {
          const progressText = Number.isFinite(progress) ? ` ${Math.round(progress * 100)}%` : "";
          showFeedback(`Tesseract.js: ${status}${progressText}`, "loading");
        },
      }))
      .catch((error) => {
        ocrWorkerPromise = null;
        throw new Error(`Couldn’t load the OCR engine. Check your internet connection and try again. ${error.message}`);
      });
  }
  return ocrWorkerPromise;
}

function renderReviewQueue() {
  const fragment = document.createDocumentFragment();
  pendingImports.forEach((item) => fragment.append(renderReviewCard(item)));
  reviewQueue.replaceChildren(fragment);
  reviewCount.textContent = String(pendingImports.length);
  reviewSummary.textContent = pendingImports.length === 0
    ? ""
    : "Edit titles and hours, then import each file into your reports.";
  importReview.hidden = pendingImports.length === 0;
}

function renderReviewCard(item) {
  const card = document.createElement("article");
  card.className = "review-card";
  card.dataset.reviewId = item.id;

  const header = document.createElement("div");
  header.className = "review-card-header";
  const heading = document.createElement("div");
  heading.className = "review-card-heading";
  const fileName = document.createElement("h3");
  fileName.textContent = item.sourceFileName;
  const meta = document.createElement("p");
  meta.className = "review-card-meta";
  meta.textContent = item.sourceType === "image"
    ? `${item.games.length} possible rows from image OCR${item.games.length > 0 ? " · orange rows have lower OCR confidence" : " · no rows detected; add rows below"}`
    : item.sourceType === "steam"
      ? `${item.games.length} rows fetched from Steam · review before importing and downloading CSV`
      : `${item.games.length} rows from CSV · every row can be edited before import`;
  heading.append(fileName, meta);

  const nameWrap = document.createElement("div");
  nameWrap.className = "review-name-wrap";
  const nameId = `review-name-${item.id}`;
  const nameLabel = document.createElement("label");
  nameLabel.className = "field-caption";
  nameLabel.htmlFor = nameId;
  nameLabel.textContent = "DISPLAY NAME";
  const nameInput = document.createElement("input");
  nameInput.id = nameId;
  nameInput.type = "text";
  nameInput.maxLength = 80;
  nameInput.autocomplete = "off";
  nameInput.dataset.reviewField = "display-name";
  nameInput.value = item.displayName;
  nameWrap.append(nameLabel, nameInput);
  header.append(heading, nameWrap);

  const tableWrap = document.createElement("div");
  tableWrap.className = "review-table-wrap";
  const table = document.createElement("table");
  table.className = "review-table";
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  const reviewHeaders = ["GAME TITLE", "PLAYTIME HOURS"];
  if (item.hasSourceData) reviewHeaders.push("SOURCE");
  reviewHeaders.push("");
  reviewHeaders.forEach((label, index) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    if (index === 1) th.className = "review-hours-column";
    if (item.hasSourceData && index === 2) th.className = "review-source-column";
    if (index === reviewHeaders.length - 1) th.className = "review-remove-column";
    headerRow.append(th);
  });
  thead.append(headerRow);
  const tbody = document.createElement("tbody");
  item.games.forEach((game, index) => tbody.append(renderReviewRow(game, index, item.hasSourceData)));
  if (item.games.length === 0) {
    const emptyRow = document.createElement("tr");
    const emptyCell = document.createElement("td");
    emptyCell.colSpan = reviewHeaders.length;
    emptyCell.textContent = "No game rows were detected. Add rows manually or use the OCR text below as a reference.";
    emptyRow.append(emptyCell);
    tbody.append(emptyRow);
  }
  table.append(thead, tbody);
  tableWrap.append(table);

  const footer = document.createElement("div");
  footer.className = "review-card-footer";
  const hint = document.createElement("p");
  hint.className = "review-row-hint";
  hint.textContent = "Blank rows are ignored. Duplicate titles are combined when imported.";
  const actions = document.createElement("div");
  actions.className = "review-card-actions";
  actions.append(
    createReviewButton("Add row", "add-row", "button-quiet"),
    createReviewButton("Discard", "discard", "button-quiet"),
    createReviewButton("Import dataset", "import", "button-primary"),
  );
  footer.append(hint, actions);

  card.append(header, tableWrap);
  if (item.previewUrl) card.append(renderImagePreview(item));
  if (item.rawText) card.append(renderOcrTranscript(item.rawText));
  card.append(footer);
  return card;
}

function renderReviewRow(game, index, hasSourceData = false) {
  const row = document.createElement("tr");
  row.dataset.rowIndex = String(index);
  row.dataset.confidence = Number.isFinite(game.confidence) ? String(game.confidence) : "";
  if (Number.isFinite(game.confidence) && game.confidence < 70) {
    row.className = "review-row-low-confidence";
    row.title = `OCR confidence ${Math.round(game.confidence)}%; check this row against the source image.`;
  }

  const titleCell = document.createElement("td");
  const titleInput = document.createElement("input");
  titleInput.className = "review-input review-input-title";
  titleInput.type = "text";
  titleInput.maxLength = 160;
  titleInput.autocomplete = "off";
  titleInput.dataset.reviewField = "title";
  titleInput.value = game.title;
  titleInput.setAttribute("aria-label", `Game title, row ${index + 1}`);
  titleCell.append(titleInput);

  const hoursCell = document.createElement("td");
  const hoursInput = document.createElement("input");
  hoursInput.className = "review-input review-input-hours";
  hoursInput.type = "number";
  hoursInput.min = "0";
  hoursInput.step = "any";
  hoursInput.inputMode = "decimal";
  hoursInput.dataset.reviewField = "hours";
  hoursInput.value = game.hours;
  hoursInput.setAttribute("aria-label", `Playtime hours, row ${index + 1}`);
  hoursCell.append(hoursInput);

  let sourceCell;
  if (hasSourceData) {
    sourceCell = document.createElement("td");
    const sources = Array.isArray(game.sourceHours)
      ? [...new Set(game.sourceHours.map((item) => String(item.source ?? "").trim() || "No source"))]
      : ["No source"];
    sourceCell.textContent = sources.join(", ");
    sourceCell.title = sourceCell.textContent;
    sourceCell.className = "review-source-value";
  }

  const removeCell = document.createElement("td");
  const removeButton = createReviewButton("×", "remove-row", "review-remove-row");
  removeButton.dataset.rowIndex = String(index);
  removeButton.setAttribute("aria-label", `Remove row ${index + 1}`);
  removeCell.append(removeButton);
  row.append(titleCell, hoursCell);
  if (sourceCell) row.append(sourceCell);
  row.append(removeCell);
  return row;
}

function createReviewButton(label, action, className) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `button ${className}`;
  button.dataset.reviewAction = action;
  button.textContent = label;
  return button;
}

function renderImagePreview(item) {
  const details = document.createElement("details");
  details.className = "ocr-transcript";
  const summary = document.createElement("summary");
  summary.textContent = "Show source image";
  const image = document.createElement("img");
  image.className = "review-source-image";
  image.src = item.previewUrl;
  image.alt = `Source image: ${item.sourceFileName}`;
  image.loading = "lazy";
  details.append(summary, image);
  return details;
}

function renderOcrTranscript(rawText) {
  const details = document.createElement("details");
  details.className = "ocr-transcript";
  const summary = document.createElement("summary");
  summary.textContent = "Show full OCR text";
  const transcript = document.createElement("pre");
  transcript.textContent = rawText;
  details.append(summary, transcript);
  return details;
}

function captureReviewCard(card, item) {
  item.displayName = card.querySelector('[data-review-field="display-name"]').value;
  item.games = Array.from(card.querySelectorAll(".review-table tbody tr[data-row-index]"), (row) => {
    const confidence = Number(row.dataset.confidence);
    const original = item.games[Number(row.dataset.rowIndex)];
    return {
      title: row.querySelector('[data-review-field="title"]').value,
      hours: row.querySelector('[data-review-field="hours"]').value,
      confidence: Number.isFinite(confidence) && row.dataset.confidence !== "" ? confidence : null,
      ...(Array.isArray(original?.sourceHours)
        ? { sourceHours: original.sourceHours.map((sourceHour) => ({ ...sourceHour })) }
        : {}),
    };
  });
}

function showReviewError(card, message) {
  let error = card.querySelector(".review-error");
  if (!error) {
    error = document.createElement("p");
    error.className = "review-error";
    error.setAttribute("role", "alert");
    card.append(error);
  }
  error.textContent = message;
}

function discardReviewItem(id) {
  const item = pendingImports.find((candidate) => candidate.id === id);
  if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
  pendingImports = pendingImports.filter((candidate) => candidate.id !== id);
}

async function renderDatasets({ limitOnly = false, animateBarLabels = false } = {}) {
  const renderRequest = ++latestDatasetRenderRequest;
  if (!limitOnly && pendingLimitRenderFrame !== null) {
    window.cancelAnimationFrame(pendingLimitRenderFrame);
    pendingLimitRenderFrame = null;
  }
  const datasets = await getActiveDatasets();
  if (renderRequest !== latestDatasetRenderRequest) return;
  const openBreakdownIds = new Set(Array.from(
    gameBreakdowns.querySelectorAll("details[open][data-dataset-id]"),
    (details) => details.dataset.datasetId,
  ));
  const enabledDatasets = datasets.filter((dataset) => dataset.enabled !== false);
  const maxGameCount = datasets.reduce((max, dataset) => Math.max(max, dataset.games.length), 0);
  if (gameLimit !== null && maxGameCount > 0 && gameLimit > maxGameCount) gameLimit = maxGameCount;
  const maxDatasetHours = datasets.reduce((max, dataset) => Math.max(
    max,
    dataset.games.reduce((total, game) => total + game.hours, 0),
  ), 0);
  const hoursSliderMax = Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, Math.ceil(maxDatasetHours)));
  const maxGameHours = datasets.reduce((max, dataset) => Math.max(
    max,
    dataset.games.reduce((datasetMax, game) => Math.max(datasetMax, game.hours), 0),
  ), 0);
  const hoursRangeSliderMax = Math.max(0.1, Math.min(Number.MAX_SAFE_INTEGER, maxGameHours));
  if (hoursLimit !== null && hoursLimit > hoursSliderMax) hoursLimit = hoursSliderMax;
  if (hoursMinLimit > maxGameHours) hoursMinLimit = maxGameHours;
  if (hoursMaxLimit !== null && hoursMaxLimit > maxGameHours) hoursMaxLimit = maxGameHours;
  if (hoursMaxLimit !== null && hoursMinLimit > hoursMaxLimit) hoursMinLimit = hoursMaxLimit;
  const selectedMinHours = hoursMinLimit;
  const selectedMaxHours = hoursMaxLimit ?? maxGameHours;
  if (sharedView) {
    sharedView.gameLimit = gameLimit;
    sharedView.hoursLimit = hoursLimit;
    sharedView.hoursMinLimit = hoursMinLimit;
    sharedView.hoursMaxLimit = hoursMaxLimit;
    sharedView.displayLimitMode = displayLimitMode;
  }
  const sliderMax = displayLimitMode === "hours" ? hoursSliderMax : Math.max(1, maxGameCount);
  const selectedLimit = displayLimitMode === "hours"
    ? hoursLimit
    : gameLimit;
  displayLimitModeInput.value = displayLimitMode;
  gameLimitControl.classList.toggle("is-hours-range", displayLimitMode === "hours-range");
  gameLimitInput.hidden = displayLimitMode === "hours-range";
  hoursRangeControl.hidden = displayLimitMode !== "hours-range";
  hoursLimitInput.hidden = displayLimitMode !== "hours";
  const sliderMin = 1;
  const sliderStep = "1";
  const sliderValue = String(selectedLimit ?? sliderMax);
  if (gameLimitInput.min !== String(sliderMin)) gameLimitInput.min = String(sliderMin);
  if (gameLimitInput.max !== String(sliderMax)) gameLimitInput.max = String(sliderMax);
  if (gameLimitInput.step !== sliderStep) gameLimitInput.step = sliderStep;
  if (gameLimitInput.value !== sliderValue) gameLimitInput.value = sliderValue;
  hoursLimitInput.min = "1";
  hoursLimitInput.step = "1";
  hoursLimitInput.max = String(hoursSliderMax);
  hoursLimitInput.value = String(hoursLimit ?? hoursSliderMax);
  hoursLimitInput.setAttribute("aria-label", "First X hours");
  hoursMinLimitInput.min = "0";
  hoursMinLimitInput.max = String(hoursRangeSliderMax);
  hoursMinLimitInput.step = "any";
  hoursMinLimitInput.value = String(selectedMinHours);
  hoursMaxLimitInput.min = "0";
  hoursMaxLimitInput.max = String(hoursRangeSliderMax);
  hoursMaxLimitInput.step = "any";
  hoursMaxLimitInput.value = String(selectedMaxHours);
  const rangeStart = Math.max(0, Math.min(100, (selectedMinHours / hoursRangeSliderMax) * 100));
  const rangeEnd = Math.max(rangeStart, Math.min(100, (selectedMaxHours / hoursRangeSliderMax) * 100));
  hoursRangeControl.style.setProperty("--range-start", `${rangeStart}%`);
  hoursRangeControl.style.setProperty("--range-end", `${rangeEnd}%`);
  gameLimitInput.setAttribute("aria-label", displayLimitMode === "hours"
    ? "First X hours slider"
    : "Games per display");
  gameLimitValue.style.width = displayLimitMode !== "games"
    ? "auto"
    : `calc(${String(sliderMax).length * 2}ch + 1.5em)`;
  gameLimitValue.textContent = displayLimitMode === "hours"
    ? "h cap"
    : displayLimitMode === "hours-range"
      ? `${formatHours(selectedMinHours)}–${formatHours(selectedMaxHours)} h`
      : `${selectedLimit ?? maxGameCount} / ${maxGameCount}`;
  gameLimitValue.title = displayLimitMode === "hours-range"
    ? `Showing games from ${formatHours(selectedMinHours)} to ${formatHours(selectedMaxHours)} hours`
    : "";
  gameLimitHint.textContent = displayLimitMode === "hours"
    ? "Sort each file by playtime; the final game is clipped to fit the shared hours cap."
    : displayLimitMode === "hours-range"
      ? "Only show games within the selected minimum and maximum playtime, inclusive."
      : "Set a shared cap on the most-played titles in each file.";

  const displayDatasets = datasets.map((dataset) => {
    const games = displayLimitMode === "hours"
      ? selectFirstHours(dataset.games, hoursLimit ?? Infinity)
      : displayLimitMode === "hours-range"
        ? selectGamesByHoursRange(dataset.games, selectedMinHours, selectedMaxHours)
        : selectTopGames(dataset.games, gameLimit ?? Infinity);
    return {
      ...dataset,
      games,
      fullCsvTotal: dataset.games.reduce((sum, game) => sum + game.hours, 0),
      csvTotal: games.reduce((sum, game) => sum + game.hours, 0),
    };
  });
  const enabledDisplayDatasets = displayDatasets.filter((dataset) => dataset.enabled !== false);
  if (!limitOnly) renderDatasetComparison(enabledDatasets);
  const maxCsvTotal = enabledDisplayDatasets.reduce((max, dataset) => Math.max(max, dataset.csvTotal), 0);
  const maxBubbleHours = enabledDatasets.reduce((max, dataset) => dataset.games.reduce(
    (datasetMax, game) => Math.max(datasetMax, game.hours), max,
  ), 0);
  // Every dataset shares one hours-to-size scale; the scene packs them into the same panel-shaped box.
  const bubbleLayouts = enabledDisplayDatasets.map((dataset) => createBubbleLayout(dataset, maxBubbleHours));
  const bubbleScene = createBubbleScene(bubbleLayouts);
  const displays = document.createDocumentFragment();
  const chartDisplays = {
    bar: document.createDocumentFragment(),
    pie: document.createDocumentFragment(),
    bubble: document.createDocumentFragment(),
  };
  const breakdowns = document.createDocumentFragment();

  datasets.forEach((dataset, index) => {
    displays.append(renderDisplaySettings(dataset, displayDatasets[index], index));
  });

  enabledDatasets.forEach((dataset, index) => {
    const displayDataset = enabledDisplayDatasets[index];
    chartDisplays.bar.append(renderChartDisplay(displayDataset, "bar", renderBarChart, {
      maxTotalHours: maxCsvTotal,
      showLabels: chartLabelToggles.bar.checked,
      animateLabels: animateBarLabels,
    }));
    chartDisplays.pie.append(renderChartDisplay(displayDataset, "pie", renderPieChart, {
      showLabels: chartLabelToggles.pie.checked,
    }));
    chartDisplays.bubble.append(renderChartDisplay(displayDataset, "bubble", renderBubbleChart, {
      layout: bubbleLayouts[index],
      scene: bubbleScene,
      sceneIndex: index,
      showLabels: chartLabelToggles.bubble.checked,
    }));
    breakdowns.append(renderGameBreakdown(displayDataset, dataset.games.length, {
      open: openBreakdownIds.has(dataset.id),
    }));
  });

  if (enabledDatasets.length === 0 && datasets.length > 0) {
    Object.values(chartDisplays).forEach((fragment) => fragment.append(createNoEnabledDatasetsMessage()));
    breakdowns.append(createNoEnabledDatasetsMessage());
  }

  displayList.replaceChildren(displays);
  Object.entries(chartDisplays).forEach(([kind, fragment]) => chartDisplayLists[kind].replaceChildren(fragment));
  gameBreakdowns.replaceChildren(breakdowns);
  Object.values(chartDisplayLists).forEach((container) => {
    container.querySelectorAll(".display-chart-panel").forEach((figure) => figure._renderChart?.());
  });
  datasetCount.textContent = String(datasets.length);
  datasetsSection.hidden = datasets.length === 0;
  emptyState.hidden = datasets.length > 0;
  sharedViewBanner.hidden = !sharedView;
  openShareDialogButton.textContent = sharedView ? "Share this view" : "Share data";
}

function renderDatasetComparison(datasets) {
  currentSourceOptions = collectAvailableSources(datasets);
  if (currentSourceOptions.length === 0) {
    selectedSourceKeys = null;
  } else if (selectedSourceKeys !== null) {
    const availableKeys = new Set(currentSourceOptions.map((source) => source.key));
    selectedSourceKeys = new Set(Array.from(selectedSourceKeys).filter((key) => availableKeys.has(key)));
  }
  renderSourceFilter();

  const comparisonDatasets = filterDatasetsBySources(datasets, selectedSourceKeys);
  const sharedGames = collectSharedGameCoverage(comparisonDatasets);
  const totalDatasetCount = datasets.length;
  currentComparisonDatasets = comparisonDatasets;
  currentComparisonOptions = totalDatasetCount === 0
    ? []
    : [
      { key: COMBINED_COMPARISON_KEY, type: "combined", title: "Combined playtime" },
      ...sharedGames.map((game) => ({
        key: `game:${comparisonGameKey(game.title)}`,
        type: "game",
        title: game.title,
        game,
      })),
    ];
  sharedGameCount.textContent = sharedGames.length.toLocaleString();
  const filterSummary = selectedSourceKeys === null
    ? ""
    : ` Source filter: ${selectedSourceKeys.size.toLocaleString()} selected.`;
  sharedGameStatus.textContent = totalDatasetCount === 0
    ? "Turn on at least two datasets to compare shared titles."
    : `Only titles present in 2 or more of ${totalDatasetCount.toLocaleString()} enabled datasets are listed. The games-per-display limit does not apply.${filterSummary}`;
  gameOverlapCount.textContent = `${sharedGames.length.toLocaleString()} ${sharedGames.length === 1 ? "title" : "titles"}`;

  renderGamePicker(currentComparisonOptions, comparisonDatasets);
  renderGameOverlapTable(gameOverlapList, sharedGames, comparisonDatasets);
}

function renderSourceFilter() {
  const isOpen = !sourceFilterList.hidden;
  sourceFilter.hidden = currentSourceOptions.length === 0;
  sourceFilterOptions.replaceChildren();
  if (currentSourceOptions.length === 0) {
    setSourceFilterOpen(false);
    return;
  }

  const allSelected = selectedSourceKeys === null || selectedSourceKeys.size === currentSourceOptions.length;
  currentSourceOptions.forEach((source) => {
    const label = document.createElement("label");
    label.className = "source-filter-option";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.dataset.sourceKey = source.key;
    checkbox.checked = selectedSourceKeys === null || selectedSourceKeys.has(source.key);
    const text = document.createElement("span");
    text.textContent = source.label;
    label.append(checkbox, text);
    sourceFilterOptions.append(label);
  });
  sourceFilterSelectAll.checked = allSelected;
  sourceFilterSelectAll.indeterminate = !allSelected && (selectedSourceKeys?.size ?? 0) > 0;
  sourceFilterValue.textContent = allSelected
    ? "All sources"
    : `${selectedSourceKeys.size} of ${currentSourceOptions.length} selected`;
  setSourceFilterOpen(isOpen);
}

function setSourceFilterOpen(open) {
  const isOpen = open && currentSourceOptions.length > 0;
  sourceFilterList.hidden = !isOpen;
  sourceFilterTrigger.setAttribute("aria-expanded", String(isOpen));
}

function renderGamePicker(options, datasets) {
  const selectedOption = options.find((option) => option.key === selectedGameKey) ?? options[0] ?? null;
  selectedGameKey = selectedOption?.key ?? null;
  const selectedIndex = selectedOption ? options.indexOf(selectedOption) : -1;
  activeGameOptionIndex = Math.max(0, selectedIndex);
  gamePickerValue.textContent = selectedOption?.title ?? "No comparison available";
  const combinedHours = datasets.reduce((total, dataset) => (
    total + dataset.games.reduce((sum, game) => sum + game.hours, 0)
  ), 0);
  gamePickerMeta.textContent = selectedOption?.type === "game"
    ? `${selectedOption.game.datasetCount} of ${datasets.length} datasets · ${formatHours(selectedOption.game.totalHours)} h total`
    : `${datasets.length} datasets · ${formatHours(combinedHours)} h total`;
  gamePickerTrigger.disabled = !selectedOption;
  gamePickerTrigger.setAttribute("aria-valuetext", gamePickerMeta.textContent);

  const optionElements = document.createDocumentFragment();
  options.forEach((comparisonOption, index) => {
    const option = document.createElement("div");
    option.id = `game-picker-option-${index}`;
    option.className = `game-picker-option${comparisonOption.type === "combined" ? " game-picker-option-combined" : ""}`;
    option.dataset.optionIndex = String(index);
    option.dataset.comparisonKey = comparisonOption.key;
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", String(comparisonOption.key === selectedGameKey));

    const copy = document.createElement("span");
    copy.className = "game-picker-option-copy";
    const title = document.createElement("strong");
    title.textContent = comparisonOption.title;
    const meta = document.createElement("small");
    meta.textContent = comparisonOption.type === "game"
      ? `${comparisonOption.game.datasetCount} / ${datasets.length} datasets · ${formatHours(comparisonOption.game.totalHours)} h`
      : `${datasets.length} datasets · ${formatHours(combinedHours)} h · all titles`;
    copy.append(title, meta);
    const marker = document.createElement("span");
    marker.className = "game-picker-option-marker";
    marker.setAttribute("aria-hidden", "true");
    marker.textContent = comparisonOption.key === selectedGameKey ? "✓" : "";
    option.append(copy, marker);
    optionElements.append(option);
  });
  gamePickerListbox.replaceChildren(optionElements);
  setGamePickerOpen(false);
  renderSelectedComparison(selectedOption, datasets);
}

function renderSelectedComparison(option, datasets) {
  if (!option) {
    selectedGamePie.replaceChildren();
    selectedGameLegend.replaceChildren();
    return;
  }

  if (option.type === "combined") {
    renderDatasetTotalPieChart(selectedGamePie, datasets);
    renderDatasetTotalLegend(selectedGameLegend, datasets);
    return;
  }

  const game = option.game;
  renderGamePlaytimePieChart(selectedGamePie, game, datasets);
  const totalHours = game.totalHours;
  const legend = document.createDocumentFragment();
  datasets.forEach((dataset, index) => {
    const hours = game.datasetHours[index];
    const item = document.createElement("li");
    const swatch = document.createElement("i");
    swatch.className = "dataset-total-swatch";
    swatch.style.backgroundColor = colorForTitle(dataset.id || dataset.displayName);
    swatch.setAttribute("aria-hidden", "true");
    const details = document.createElement("span");
    details.className = "dataset-total-contributor";
    const name = document.createElement("strong");
    name.textContent = dataset.displayName;
    const stats = document.createElement("small");
    stats.textContent = hours === null
      ? "Not in dataset"
      : `${formatHours(hours)} h · ${formatPercent(totalHours > 0 ? hours / totalHours : 0)}`;
    details.append(name, stats);
    item.append(swatch, details);
    legend.append(item);
  });
  selectedGameLegend.replaceChildren(legend);
}

function comparisonGameKey(title) {
  return title.trim().toLocaleLowerCase();
}

function setGamePickerOpen(open) {
  const isOpen = open && !gamePickerTrigger.disabled;
  gamePickerListbox.hidden = !isOpen;
  gamePickerTrigger.setAttribute("aria-expanded", String(isOpen));
  if (isOpen) {
    const selectedIndex = currentComparisonOptions.findIndex((option) => option.key === selectedGameKey);
    setActiveGameOption(selectedIndex >= 0 ? selectedIndex : 0);
  } else {
    gamePickerTrigger.removeAttribute("aria-activedescendant");
    gamePickerListbox.querySelector(".is-active")?.classList.remove("is-active");
  }
}

function setActiveGameOption(index) {
  const options = Array.from(gamePickerListbox.querySelectorAll('[role="option"]'));
  if (options.length === 0) return;
  activeGameOptionIndex = (index + options.length) % options.length;
  gamePickerListbox.querySelector(".is-active")?.classList.remove("is-active");
  const option = options[activeGameOptionIndex];
  option.classList.add("is-active");
  gamePickerTrigger.setAttribute("aria-activedescendant", option.id);
  option.scrollIntoView?.({ block: "nearest" });
}

function handleGamePickerKeydown(event) {
  const isOpen = !gamePickerListbox.hidden;
  const optionCount = currentComparisonOptions.length;
  if (optionCount === 0) return;

  if (event.key === "Tab" && isOpen) {
    setGamePickerOpen(false);
    return;
  }

  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (!isOpen) {
      setGamePickerOpen(true);
      return;
    }
    setActiveGameOption(activeGameOptionIndex + (event.key === "ArrowDown" ? 1 : -1));
    return;
  }

  if (event.key === "Home" || event.key === "End") {
    if (!isOpen) return;
    event.preventDefault();
    setActiveGameOption(event.key === "Home" ? 0 : optionCount - 1);
    return;
  }

  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    if (!isOpen) setGamePickerOpen(true);
    else selectComparisonGame(activeGameOptionIndex);
    return;
  }

  if (event.key === "Escape" && isOpen) {
    event.preventDefault();
    setGamePickerOpen(false);
  }
}

function selectComparisonGame(key) {
  const selected = currentComparisonOptions.find((option) => option.key === key);
  if (!selected) return;
  selectedGameKey = selected.key;
  renderGamePicker(currentComparisonOptions, currentComparisonDatasets);
  gamePickerTrigger.focus();
}

function renderDatasetTotalLegend(container, datasets) {
  const totals = datasets.map((dataset) => ({
    ...dataset,
    totalHours: dataset.games.reduce((sum, game) => sum + game.hours, 0),
  }));
  const combinedHours = totals.reduce((sum, dataset) => sum + dataset.totalHours, 0);
  const fragment = document.createDocumentFragment();
  totals.forEach((dataset) => {
    const item = document.createElement("li");
    const swatch = document.createElement("i");
    swatch.className = "dataset-total-swatch";
    swatch.style.backgroundColor = colorForTitle(dataset.id || dataset.displayName);
    swatch.setAttribute("aria-hidden", "true");
    const details = document.createElement("span");
    details.className = "dataset-total-contributor";
    const name = document.createElement("strong");
    name.textContent = dataset.displayName;
    const stats = document.createElement("small");
    const share = combinedHours > 0 ? dataset.totalHours / combinedHours : 0;
    stats.textContent = `${formatHours(dataset.totalHours)} h · ${formatPercent(share)}`;
    details.append(name, stats);
    item.append(swatch, details);
    fragment.append(item);
  });
  container.replaceChildren(fragment);
}

function renderGameOverlapTable(container, games, datasets) {
  if (games.length === 0) {
    const empty = document.createElement("p");
    empty.className = "game-overlap-empty";
    empty.textContent = "No game titles are present in multiple datasets yet.";
    container.replaceChildren(empty);
    return;
  }

  const table = document.createElement("table");
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  ["GAME", "DATASETS", ...datasets.map((dataset) => `${dataset.displayName} · HOURS`)].forEach((text, index) => {
    const header = document.createElement("th");
    header.scope = "col";
    if (index > 0) header.className = "numeric";
    header.textContent = text;
    if (index > 1) header.title = `${datasets[index - 2].displayName} playtime in hours`;
    headerRow.append(header);
  });
  thead.append(headerRow);

  const tbody = document.createElement("tbody");
  games.forEach((game) => {
    const row = document.createElement("tr");
    const nameCell = document.createElement("td");
    const name = document.createElement("span");
    name.className = "game-cell";
    const swatch = document.createElement("span");
    swatch.className = "game-swatch";
    swatch.style.backgroundColor = colorForTitle(game.title);
    swatch.setAttribute("aria-hidden", "true");
    const title = document.createElement("span");
    title.textContent = game.title;
    const sources = [...new Set((game.datasetSourceHours ?? [])
      .flatMap((sourceHours) => Array.isArray(sourceHours) ? sourceHours : [])
      .map((item) => String(item.source ?? "").trim() || "No source"))];
    if (sources.length > 0) title.title = `Sources: ${sources.join(", ")}`;
    name.append(swatch, title);
    nameCell.append(name);

    const coverageCell = numericCell(`${game.datasetCount} / ${datasets.length}`);
    row.append(nameCell, coverageCell);
    game.datasetHours.forEach((hours) => {
      row.append(numericCell(hours === null ? "—" : `${formatHours(hours)} h`));
    });
    tbody.append(row);
  });
  table.append(thead, tbody);
  container.replaceChildren(table);
}

async function getActiveDatasets() {
  return sharedView ? sharedView.datasets : store.list();
}

function getLimitSettings() {
  return { displayLimitMode, gameLimit, hoursLimit, hoursMinLimit, hoursMaxLimit };
}

function enterSharedView(snapshot, { fromUrl = false } = {}) {
  const previousLimitSettings = sharedView ? sharedView.previousLimitSettings : getLimitSettings();
  if (!fromUrl && getShareTokenFromHash(window.location.hash)) {
    window.history.replaceState(null, "", removeShareTokenFromUrl(window.location.href));
  }
  sharedView = {
    datasets: snapshot.datasets.map((dataset) => ({
      id: makeId(),
      sourceFileName: "shared-data.csv",
      displayName: dataset.displayName,
      games: dataset.games.map((game) => ({ ...game })),
      csvTotal: dataset.games.reduce((sum, game) => sum + game.hours, 0),
      saveToBrowser: false,
    })),
    gameLimit: snapshot.gameLimit,
    displayLimitMode: snapshot.displayLimitMode,
    hoursLimit: snapshot.hoursLimit,
    hoursMinLimit: snapshot.hoursMinLimit,
    hoursMaxLimit: snapshot.hoursMaxLimit,
    previousLimitSettings,
    fromUrl,
  };
  gameLimit = snapshot.gameLimit;
  displayLimitMode = snapshot.displayLimitMode;
  hoursLimit = snapshot.hoursLimit;
  hoursMinLimit = snapshot.hoursMinLimit;
  hoursMaxLimit = snapshot.hoursMaxLimit;
}

async function exitSharedView() {
  if (!sharedView) return;
  const previousView = sharedView;
  sharedView = null;
  ({ gameLimit, displayLimitMode, hoursLimit, hoursMinLimit, hoursMaxLimit } = previousView.previousLimitSettings);
  if (previousView.fromUrl) {
    window.history.replaceState(null, "", removeShareTokenFromUrl(window.location.href));
  }
  await renderDatasets();
  showFeedback("Returned to your datasets. Any shared data you saved remains in this browser.", "success");
}

async function openShareDialog() {
  const datasets = await getActiveDatasets();
  if (datasets.length === 0) return;

  const fragment = document.createDocumentFragment();
  datasets.forEach((dataset) => {
    const label = document.createElement("label");
    label.className = "share-dataset-option";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = true;
    checkbox.dataset.shareDatasetId = dataset.id;
    const copy = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = dataset.displayName;
    const count = document.createElement("small");
    count.textContent = `${dataset.games.length.toLocaleString()} ${dataset.games.length === 1 ? "game" : "games"}`;
    copy.append(name, count);
    label.append(checkbox, copy);
    fragment.append(label);
  });
  shareDatasetList.replaceChildren(fragment);
  shareOutput.hidden = true;
  shareOutputValue.value = "";
  shareOutputStatus.textContent = "";
  setShareFeedback("All datasets are selected. Uncheck any you want to leave out.");
  if (typeof shareDialog.showModal === "function") shareDialog.showModal();
  else shareDialog.setAttribute("open", "");
}

async function generateShareOutput() {
  try {
    const selectedIds = new Set(Array.from(
      shareDatasetList.querySelectorAll("input[data-share-dataset-id]:checked"),
      (checkbox) => checkbox.dataset.shareDatasetId,
    ));
    const selected = (await getActiveDatasets()).filter((dataset) => selectedIds.has(dataset.id));
    if (selected.length === 0) {
      setShareFeedback("Select at least one dataset to share.", "error");
      shareOutput.hidden = true;
      return;
    }

    const token = await encodeShareToken({
      version: 1,
      gameLimit,
      displayLimitMode,
      hoursLimit,
      hoursMinLimit,
      hoursMaxLimit,
      datasets: selected,
    });
    const output = createShareOutput(token, window.location.href);
    shareOutputValue.value = output.value;
    shareOutputHeading.textContent = output.kind === "url" ? "Share link" : "Share string";
    shareOutputHint.textContent = output.kind === "url"
      ? "Your mate can open this link to load the selected datasets. The snapshot is stored in the URL, not on a server."
      : "The link would be over the 2,000-character limit. Send this string separately; your mate visits the site and pastes it into “Load a shared data string.”";
    copyShareOutputButton.textContent = output.kind === "url" ? "Copy link" : "Copy share string";
    shareOutput.dataset.kind = output.kind;
    shareOutputStatus.textContent = "";
    shareOutput.hidden = false;
    setShareFeedback(output.kind === "url"
      ? `Link length: ${output.urlLength.toLocaleString()} characters.`
      : `The link would be ${output.urlLength.toLocaleString()} characters, so use the pasteable share string below.`, "success");
  } catch (error) {
    shareOutput.hidden = true;
    setShareFeedback(error.message || "Could not create a share for this selection.", "error");
  }
}

async function copyGeneratedShare() {
  const value = shareOutputValue.value;
  if (!value) return;
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard access isn’t available.");
    await navigator.clipboard.writeText(value);
    shareOutputStatus.textContent = shareOutput.dataset.kind === "url" ? "Link copied." : "Share string copied.";
  } catch {
    shareOutputValue.focus();
    shareOutputValue.select();
    shareOutputStatus.textContent = "Clipboard access is unavailable. The text is selected so you can copy it manually.";
  }
}

function setShareFeedback(message, kind = "") {
  shareFeedback.textContent = message;
  if (kind) shareFeedback.dataset.kind = kind;
  else delete shareFeedback.dataset.kind;
}

function renderDisplaySettings(dataset, displayDataset, index) {
  const card = document.createElement("article");
  card.className = "display-setting-card";
  if (dataset.enabled === false) card.classList.add("is-disabled");
  card.dataset.datasetId = dataset.id;

  const header = document.createElement("div");
  header.className = "display-setting-header";
  const identity = document.createElement("div");
  identity.className = "display-identity";
  const indexBadge = document.createElement("span");
  indexBadge.className = "dataset-index";
  indexBadge.setAttribute("aria-hidden", "true");
  indexBadge.textContent = String(index + 1).padStart(2, "0");

  const nameWrap = document.createElement("div");
  nameWrap.className = "dataset-name-wrap";
  const nameId = `display-name-${index}`;
  const nameLabel = document.createElement("label");
  nameLabel.className = "field-caption";
  nameLabel.htmlFor = nameId;
  nameLabel.textContent = "DISPLAY NAME";
  const nameInput = document.createElement("input");
  nameInput.id = nameId;
  nameInput.className = "dataset-name";
  nameInput.type = "text";
  nameInput.maxLength = 80;
  nameInput.autocomplete = "off";
  nameInput.dataset.field = "display-name";
  nameInput.setAttribute("aria-label", `Display name ${index + 1}`);
  nameInput.value = dataset.displayName;

  const saveControl = document.createElement("div");
  saveControl.className = "dataset-save-control";
  const saveLabel = document.createElement("label");
  saveLabel.className = "dataset-save-label";
  const saveCheckbox = document.createElement("input");
  saveCheckbox.type = "checkbox";
  saveCheckbox.checked = dataset.saveToBrowser === true;
  saveCheckbox.disabled = !store.persistent;
  saveCheckbox.dataset.field = "save-to-browser";
  saveCheckbox.setAttribute("aria-label", `Save ${dataset.displayName} to this browser`);
  const saveText = document.createElement("span");
  saveText.textContent = "Save to browser";
  saveLabel.append(saveCheckbox, saveText);
  const saveInfo = document.createElement("span");
  saveInfo.className = "save-info";
  saveInfo.textContent = "i";
  saveInfo.title = "When checked, this dataset is stored only on this PC in this browser. It is not uploaded to a server. Clearing this site’s browser data removes it.";
  saveInfo.tabIndex = 0;
  saveInfo.setAttribute("role", "img");
  saveInfo.setAttribute("aria-label", saveInfo.title);
  saveControl.append(saveLabel, saveInfo);
  nameWrap.append(nameLabel, nameInput, saveControl);
  identity.append(indexBadge, nameWrap);

  const removeButton = document.createElement("button");
  removeButton.className = "button button-quiet remove-button";
  removeButton.type = "button";
  removeButton.dataset.action = "remove";
  removeButton.setAttribute("aria-label", `Remove ${dataset.displayName}`);
  removeButton.textContent = "Remove";

  const headerActions = document.createElement("div");
  headerActions.className = "display-header-actions";
  const enabledLabel = document.createElement("label");
  enabledLabel.className = "dataset-toggle";
  const enabledInput = document.createElement("input");
  enabledInput.type = "checkbox";
  enabledInput.role = "switch";
  enabledInput.checked = dataset.enabled !== false;
  enabledInput.dataset.field = "enabled";
  enabledInput.setAttribute("aria-label", `Show ${dataset.displayName} in reports`);
  const toggleTrack = document.createElement("span");
  toggleTrack.className = "dataset-toggle-track";
  toggleTrack.setAttribute("aria-hidden", "true");
  const toggleState = document.createElement("span");
  toggleState.className = "dataset-toggle-state";
  toggleState.textContent = enabledInput.checked ? "On" : "Off";
  enabledLabel.append(enabledInput, toggleTrack, toggleState);
  headerActions.append(enabledLabel, removeButton);
  header.append(identity, headerActions);

  const metrics = document.createElement("div");
  metrics.className = "display-metrics";
  metrics.append(
    renderMetric("PLAYTIME SHOWN", formatHours(displayDataset.csvTotal), "hours in selection"),
    renderMetric("GAMES SHOWN", new Intl.NumberFormat().format(displayDataset.games.length), `of ${dataset.games.length} titles`),
    renderHourDistributionMetric(displayDataset.games),
  );
  card.append(header, metrics);
  return card;
}

function createNoEnabledDatasetsMessage() {
  const message = document.createElement("p");
  message.className = "no-enabled-datasets";
  message.textContent = "Turn on a dataset above to show reports.";
  return message;
}

function renderMetric(labelText, valueText, unitText) {
  const metric = document.createElement("div");
  metric.className = "metric-card";
  const label = document.createElement("span");
  label.className = "metric-label";
  label.textContent = labelText;
  const value = document.createElement("strong");
  value.textContent = valueText;
  const unit = document.createElement("span");
  unit.className = "metric-unit";
  unit.textContent = unitText;
  metric.append(label, value, unit);
  return metric;
}

function renderHourDistributionMetric(games) {
  const ratio = calculateHourDistributionRatio(games);
  const position = hourDistributionRatioScalePosition(ratio);
  const metric = document.createElement("div");
  metric.className = "metric-card metric-score";
  const label = document.createElement("span");
  label.className = "metric-label";
  label.textContent = "HOUR DISTRIBUTION RATIO";
  const info = document.createElement("span");
  info.className = "info-mark";
  info.title = "Scale position: 0 is an even distribution, 50 is a ratio of 0.1, and 100 is concentrated in one title. Hover the bar for the raw ratio.";
  info.textContent = "i";
  label.append(info);

  const value = document.createElement("strong");
  value.dataset.field = "hour-distribution-ratio";
  value.textContent = String(Math.round(position));
  const unit = document.createElement("span");
  unit.className = "metric-unit";
  unit.append(document.createTextNode("0 even"));

  const track = document.createElement("span");
  track.className = "metric-track";
  track.title = `Raw hour distribution ratio: ${ratio}`;
  track.setAttribute("role", "img");
  track.setAttribute("aria-label", `Hour distribution ratio raw value ${ratio}; scale position ${Math.round(position)} out of 100`);
  const fill = document.createElement("i");
  fill.style.width = `${position}%`;
  const baseline = document.createElement("b");
  baseline.setAttribute("aria-hidden", "true");
  track.append(fill, baseline);
  unit.append(track, document.createTextNode("1 concentrated"));
  metric.append(label, value, unit);
  return metric;
}

function renderChartDisplay(dataset, kind, renderChart, chartOptions = {}) {
  const figure = document.createElement("figure");
  figure.className = `display-chart-panel display-chart-panel-${kind}`;
  const caption = document.createElement("figcaption");
  const name = document.createElement("span");
  name.className = "chart-caption-name";
  name.textContent = dataset.displayName;
  name.title = dataset.displayName;
  caption.append(name);
  const content = document.createElement("div");
  content.className = `chart-content chart-content-${kind}`;
  content.dataset.chart = kind;
  const footer = document.createElement("div");
  footer.className = "chart-summary";
  const datasetShare = document.createElement("div");
  datasetShare.className = "chart-summary-metric chart-summary-share";
  const shareValue = document.createElement("strong");
  shareValue.textContent = formatPercent(dataset.fullCsvTotal > 0 ? dataset.csvTotal / dataset.fullCsvTotal : 0);
  const shareLabel = document.createElement("small");
  shareLabel.textContent = "OF TOTAL IN DATASET";
  datasetShare.append(shareValue, shareLabel);
  const gameCount = document.createElement("div");
  gameCount.className = "chart-summary-metric chart-summary-count";
  const gameCountValue = document.createElement("strong");
  gameCountValue.textContent = dataset.games.length.toLocaleString();
  const gameCountLabel = document.createElement("small");
  gameCountLabel.textContent = "GAMES SHOWN";
  gameCount.append(gameCountValue, gameCountLabel);
  if (kind === "pie") {
    caption.append(datasetShare);
    footer.append(gameCount);
  } else {
    footer.append(datasetShare, gameCount);
  }
  figure.append(caption);
  if (kind === "bar") figure.append(footer, content);
  else figure.append(content, footer);
  const animateLabelExpansion = kind === "bar"
    && chartOptions.showLabels
    && chartOptions.animateLabels;
  if (kind === "bar" && chartOptions.showLabels) {
    figure.classList.add(animateLabelExpansion ? "is-label-transitioning" : "is-label-expanded");
  }
  figure._renderChart = () => {
    renderChart(content, dataset, chartOptions);
    if (!animateLabelExpansion) return;

    let labelsRevealed = false;
    const revealLabels = () => {
      if (labelsRevealed) return;
      labelsRevealed = true;
      if (figure.isConnected) renderChart(content, dataset, chartOptions);
      figure.classList.remove("is-label-transitioning");
    };
    content.addEventListener("transitionend", (event) => {
      if (event.target === content && event.propertyName === "height") revealLabels();
    });
    window.requestAnimationFrame(() => {
      if (!figure.isConnected) return;
      window.requestAnimationFrame(() => {
        if (!figure.isConnected) return;
        figure.classList.add("is-label-expanded");
        const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        window.setTimeout(revealLabels, reducedMotion ? 30 : 560);
      });
    });
  };
  return figure;
}

function renderGameBreakdown(dataset, totalGameCount, { open = false } = {}) {
  const details = document.createElement("details");
  details.className = "game-list";
  details.dataset.datasetId = dataset.id;
  const summary = document.createElement("summary");
  const name = document.createElement("span");
  name.textContent = dataset.displayName;
  const count = document.createElement("span");
  count.className = "table-count";
  count.textContent = `${dataset.games.length} of ${totalGameCount} titles`;
  const chevron = document.createElement("span");
  chevron.className = "details-chevron";
  chevron.setAttribute("aria-hidden", "true");
  chevron.textContent = "⌄";
  summary.append(name, count, chevron);

  const tableWrap = document.createElement("div");
  tableWrap.className = "table-wrap";
  const table = document.createElement("table");
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  ["GAME", "HOURS", "SHARE OF CSV"].forEach((text, index) => {
    const header = document.createElement("th");
    header.scope = "col";
    if (index > 0) header.className = "numeric";
    header.textContent = text;
    headerRow.append(header);
  });
  thead.append(headerRow);
  const tbody = document.createElement("tbody");
  table.append(thead, tbody);
  tableWrap.append(table);
  details.append(summary, tableWrap);

  let tableLoaded = false;
  const loadTable = () => {
    if (!details.open || tableLoaded) return;
    renderGameTable(tbody, dataset);
    tableLoaded = true;
  };
  details.addEventListener("toggle", loadTable);
  if (open) {
    details.open = true;
    loadTable();
  }
  return details;
}

function renderGameTable(tbody, dataset) {
  const fragment = document.createDocumentFragment();
  dataset.games.forEach((game) => {
    const row = document.createElement("tr");
    const nameCell = document.createElement("td");
    const name = document.createElement("span");
    name.className = "game-cell";
    const swatch = document.createElement("span");
    swatch.className = "game-swatch";
    swatch.style.backgroundColor = colorForTitle(game.title);
    swatch.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.textContent = game.title;
    const tooltipParts = [];
    if (Number.isFinite(game.originalHours)) {
      tooltipParts.push(`Included as ${formatHours(game.hours)} of ${formatHours(game.originalHours)} recorded hours to fit the first-hours limit.`);
    }
    const sourceTooltip = sourceTooltipText(game.sourceHours);
    if (sourceTooltip) tooltipParts.push(sourceTooltip);
    if (tooltipParts.length > 0) label.title = tooltipParts.join(" ");
    name.append(swatch, label);
    nameCell.append(name);

    const hoursCell = numericCell(formatHours(game.hours));
    const csvShareCell = numericCell(formatPercent(game.hours / dataset.csvTotal));
    row.append(nameCell, hoursCell, csvShareCell);
    fragment.append(row);
  });

  tbody.replaceChildren(fragment);
}

function numericCell(text) {
  const cell = document.createElement("td");
  cell.className = "numeric";
  cell.textContent = text;
  return cell;
}

function sourceTooltipText(sourceHours) {
  if (!Array.isArray(sourceHours)) return "";
  const sources = [...new Set(sourceHours.map((item) => String(item?.source ?? "").trim() || "No source"))];
  return sources.length > 0 ? `Sources: ${sources.join(", ")}` : "";
}

function showFeedback(message, kind, errors = []) {
  feedback.replaceChildren();
  feedback.dataset.kind = kind;
  feedback.hidden = false;
  const summary = document.createElement("span");
  summary.textContent = message;
  feedback.append(summary);
  if (errors.length > 0) {
    const list = document.createElement("ul");
    errors.forEach((error) => {
      const item = document.createElement("li");
      item.textContent = error;
      list.append(item);
    });
    feedback.append(list);
  }
}

function showSteamFeedback(message, kind) {
  steamFeedback.textContent = message;
  steamFeedback.dataset.kind = kind;
  steamFeedback.hidden = false;
}

function downloadCsv(csv, fileName) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function clearFeedback() {
  feedback.hidden = true;
  feedback.replaceChildren();
  delete feedback.dataset.kind;
}

async function configureSteamImport() {
  try {
    const response = await fetch("/api/config");
    if (!response.ok) return;
    const config = await response.json();
    steamImportSection.hidden = config.steamImportEnabled !== true;
  } catch {
    // Static hosts and servers without a config endpoint keep API features hidden.
  }
}

function makeId() {
  return globalThis.crypto?.randomUUID?.() ?? `dataset-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
