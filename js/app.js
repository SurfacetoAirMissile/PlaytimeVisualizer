import { parsePlaytimeCsv, calculateSimilarityScore } from "./csv.js";
import { createMemoryDatasetStore } from "./dataset-store.js";
import { formatHours, formatPercent, renderBarChart, renderBubbleChart, renderPieChart, colorForTitle } from "./charts.js";

const store = createMemoryDatasetStore();
const fileInput = document.querySelector("#file-input");
const dropzone = document.querySelector("#dropzone");
const feedback = document.querySelector("#upload-feedback");
const datasetsSection = document.querySelector("#datasets-section");
const datasetsContainer = document.querySelector("#datasets");
const datasetCount = document.querySelector("#dataset-count");
const emptyState = document.querySelector("#empty-state");
const template = document.querySelector("#dataset-template");

fileInput.addEventListener("change", async () => {
  await addFiles(fileInput.files);
  fileInput.value = "";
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
  await store.remove(card.dataset.datasetId);
  clearFeedback();
  await renderDatasets();
});

datasetsContainer.addEventListener("change", async (event) => {
  const card = event.target.closest("[data-dataset-id]");
  if (!card) return;
  const current = (await store.list()).find((dataset) => dataset.id === card.dataset.datasetId);
  if (!current) return;

  if (event.target.matches('[data-field="display-name"]')) {
    const displayName = event.target.value.trim();
    if (!displayName) {
      event.target.value = current.displayName;
      showFeedback("A display name can’t be blank.", "error");
      return;
    }
    await store.update(current.id, { displayName });
    clearFeedback();
    await renderDatasets();
  }

});

async function addFiles(fileList) {
  const files = Array.from(fileList ?? []);
  if (files.length === 0) return;

  const addedNames = [];
  const errors = [];
  for (const file of files) {
    try {
      const { games, csvTotal } = parsePlaytimeCsv(await file.text());
      const displayName = file.name.replace(/\.[^.]+$/, "") || file.name || "Untitled dataset";
      await store.add({
        id: makeId(),
        sourceFileName: file.name || "Uploaded CSV",
        displayName,
        games,
        csvTotal,
      });
      addedNames.push(displayName);
    } catch (error) {
      errors.push(`${file.name || "Unnamed file"}: ${error.message}`);
    }
  }

  await renderDatasets();
  if (addedNames.length > 0 && errors.length === 0) {
    showFeedback(`Added ${addedNames.length} ${addedNames.length === 1 ? "dataset" : "datasets"}. Your files and display names remain in this tab only.`, "success");
  } else if (addedNames.length > 0) {
    showFeedback(`Added ${addedNames.length} ${addedNames.length === 1 ? "dataset" : "datasets"}; ${errors.length} ${errors.length === 1 ? "file couldn’t be read" : "files couldn’t be read"}.`, "error", errors);
  } else {
    showFeedback(`${errors.length === 1 ? "This file" : "These files"} couldn’t be added.`, "error", errors);
  }
}

async function renderDatasets() {
  const datasets = await store.list();
  const fragment = document.createDocumentFragment();
  datasets.forEach((dataset, index) => fragment.append(renderDataset(dataset, index)));
  datasetsContainer.replaceChildren(fragment);
  datasetCount.textContent = String(datasets.length);
  datasetsSection.hidden = datasets.length === 0;
  emptyState.hidden = datasets.length > 0;
}

function renderDataset(dataset, index) {
  const card = template.content.firstElementChild.cloneNode(true);
  card.dataset.datasetId = dataset.id;
  field(card, "index").textContent = String(index + 1).padStart(2, "0");
  field(card, "display-name").value = dataset.displayName;
  field(card, "display-name").setAttribute("aria-label", `Display name for ${dataset.sourceFileName}`);
  field(card, "source-name").textContent = `SOURCE FILE · ${dataset.sourceFileName}`;
  field(card, "csv-total").textContent = formatHours(dataset.csvTotal);
  field(card, "game-count").textContent = new Intl.NumberFormat().format(dataset.games.length);

  const score = calculateSimilarityScore(dataset.games);
  field(card, "similarity").textContent = score.toFixed(3);
  card.querySelector(".metric-track i").style.width = `${score * 100}%`;
  field(card, "table-count").textContent = `${dataset.games.length} ${dataset.games.length === 1 ? "title" : "titles"}`;

  renderBarChart(chart(card, "bar"), dataset);
  renderPieChart(chart(card, "pie"), dataset);
  renderBubbleChart(chart(card, "bubble"), dataset);
  renderGameTable(field(card, "game-rows"), dataset);
  return card;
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

function field(root, name) {
  return root.querySelector(`[data-field="${name}"]`);
}

function chart(root, name) {
  return root.querySelector(`[data-chart="${name}"]`);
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

function clearFeedback() {
  feedback.hidden = true;
  feedback.replaceChildren();
  delete feedback.dataset.kind;
}

function makeId() {
  return globalThis.crypto?.randomUUID?.() ?? `dataset-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
