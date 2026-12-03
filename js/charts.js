import { normalizeAspect, packBubbleScene } from "./bubble-pack.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const BLACK_WHITE_CHART_PALETTE = ["#f5f5f5", "#c9c9c9", "#a4a4a4", "#e2e2e2", "#b5b5b5", "#8f8f8f", "#d4d4d4", "#ededed"];
const HYPERION_CHART_PALETTE = ["#d1ad4a", "#e4d7a8", "#a9872f", "#b8aa78", "#bd654b", "#8b7b4b", "#a7a08a", "#b94642"];
const JAKOBS_CHART_PALETTE = ["#c88b42", "#d4d0c5", "#ad7048", "#b4b1a8", "#e0ad55", "#906343", "#9b7955", "#e4d7ba"];
const DAHL_CHART_PALETTE = ["#9eac5c", "#687445", "#bba46b", "#48583a", "#839075", "#a1a074", "#59664c", "#c2b78a"];
const MALIWAN_CHART_PALETTE = ["#55d8ed", "#8e91ff", "#f28b62", "#b4edf2", "#6caddc", "#f3bb72", "#9e7ad9", "#d0f7f5"];
const TEDIORE_CHART_PALETTE = ["#d7c6a9", "#f29a58", "#a8b1ad", "#e9dfcc", "#c57743", "#84918e", "#c6b99f", "#f0b879"];
const TORGUE_CHART_PALETTE = ["#f0c62f", "#d64c32", "#c9c4b5", "#98a65a", "#ed8c32", "#f2df9b", "#899092", "#bd4036"];
const VLADOF_CHART_PALETTE = ["#d84b4b", "#c7c9c5", "#8e9ba3", "#f07a63", "#657986", "#e0d8c9", "#a72f36", "#adb8b9"];
const HOURS_FORMATTER = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const PERCENT_FORMATTER = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 2 });
export const MINIMUM_CHART_FONT_SIZE = 12;

export function colorForTitle(title) {
  const normalized = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/\b(vi|iv|v|iii|ii)\b/g, (value) => ({ ii: "2", iii: "3", iv: "4", v: "5", vi: "6" })[value])
    .replace(/\bi\s*$/g, "1")
    .replace(/[^a-z0-9]/g, "") || title.toLocaleLowerCase();

  let hash = 2166136261;
  for (let index = 0; index < normalized.length; index += 1) {
    hash = Math.imul(hash ^ normalized.charCodeAt(index), 16777619);
  }
  const theme = globalThis.document?.documentElement?.dataset?.theme;
  if (theme === "hyperion") return HYPERION_CHART_PALETTE[(hash >>> 0) % HYPERION_CHART_PALETTE.length];
  if (theme === "jakobs") return JAKOBS_CHART_PALETTE[(hash >>> 0) % JAKOBS_CHART_PALETTE.length];
  if (theme === "dahl") return DAHL_CHART_PALETTE[(hash >>> 0) % DAHL_CHART_PALETTE.length];
  if (theme === "maliwan") return MALIWAN_CHART_PALETTE[(hash >>> 0) % MALIWAN_CHART_PALETTE.length];
  if (theme === "tediore") return TEDIORE_CHART_PALETTE[(hash >>> 0) % TEDIORE_CHART_PALETTE.length];
  if (theme === "torgue") return TORGUE_CHART_PALETTE[(hash >>> 0) % TORGUE_CHART_PALETTE.length];
  if (theme === "vladof") return VLADOF_CHART_PALETTE[(hash >>> 0) % VLADOF_CHART_PALETTE.length];
  if (theme === "black-white") return BLACK_WHITE_CHART_PALETTE[(hash >>> 0) % BLACK_WHITE_CHART_PALETTE.length];
  return `hsl(${(hash >>> 0) % 360} 61% 68%)`;
}

export function renderBarChart(container, dataset, options = {}) {
  const { maxTotalHours = dataset.csvTotal, showLabels = false, _connectionPass = false } = options;
  const svg = createSvg(container, showLabels ? "0 0 900 280" : "0 0 900 100", "bar-chart",
    `${dataset.displayName}: playtime bar chart`);
  const screenScale = getSvgScreenScale(svg);
  const scaleTotal = Math.max(maxTotalHours, dataset.csvTotal, 1);
  const barX = 12;
  const barWidth = 876;
  const barHeight = 24;
  const y = showLabels ? 128 : 55;

  const track = svgElement("rect", { x: barX, y, width: barWidth, height: barHeight, class: "bar-outline" });
  svg.append(track);
  svg.setAttribute("preserveAspectRatio", "none");

  let cursor = 0;
  const segments = [];
  dataset.games.forEach((game) => {
    const segmentWidth = (game.hours / scaleTotal) * barWidth;
    if (segmentWidth > 0) {
      const segmentX = barX + cursor;
      const color = colorForTitle(game.title);
      const share = dataset.csvTotal > 0 ? game.hours / dataset.csvTotal : 0;
      const rect = svgElement("rect", {
        x: segmentX,
        y,
        width: segmentWidth,
        height: barHeight,
        fill: color,
      });
      makeInteractivePoint(rect, game, share);
      svg.append(rect);
      segments.push({
        game,
        color,
        share,
        endX: segmentX + segmentWidth,
        centerX: segmentX + segmentWidth / 2,
        width: segmentWidth,
      });
    }
    cursor += segmentWidth;
  });

  selectSameColorSeparatorBoundaries(segments).forEach((index) => {
    appendChartSeparator(svg, segments[index].endX, y, segments[index].endX, y + barHeight);
  });

  if (showLabels) {
    const leaders = [];
    const labels = [];
    const candidates = selectBarLabelCandidates(segments)
      .sort((left, right) => left.centerX - right.centerX);
    const labelAngle = 35;
    for (const [index, segment] of candidates.entries()) {
      const above = index % 2 === 0;
      const labelGap = MINIMUM_CHART_FONT_SIZE * 1.2 / screenScale.y;
      const labelY = above ? y - labelGap : y + barHeight + labelGap;
      leaders.push(svgElement("line", {
        x1: segment.centerX,
        x2: segment.centerX,
        y1: above ? y : y + barHeight,
        y2: labelY,
        class: "bar-label-leader",
      }));
      const label = svgElement("text", {
        x: segment.centerX,
        y: labelY,
        "text-anchor": above ? "start" : "end",
        "font-size": MINIMUM_CHART_FONT_SIZE,
        class: "bar-game-label",
      });
      registerScreenSizedText(label, segment.centerX, labelY, -labelAngle);
      label.textContent = segment.game.title;
      labels.push(label);
    }
    leaders.forEach((leader) => svg.append(leader));
    labels.forEach((label) => svg.append(label));
  }

  const totalX = barX + (dataset.csvTotal / scaleTotal) * barWidth;
  const totalTick = svgElement("line", {
    x1: totalX,
    x2: totalX,
    y1: y - 4,
    y2: y + barHeight + 4,
    class: "bar-total-tick",
  });
  svg.append(totalTick);
  appendText(svg, 888, y - 18, `${formatHours(dataset.csvTotal)} h`, "row-total", "end");
  observeScreenSizedText(svg, _connectionPass ? null : () => renderBarChart(
    container, dataset, { ...options, _connectionPass: true },
  ));
  bindChartTooltip(svg);
}

/** Choose up to 25 of the largest segments, stopping once they are too small to call out. */
export function selectBarLabelCandidates(segments, limit = 25) {
  if (limit <= 0) return [];
  const largestFirst = [...segments]
    .sort((left, right) => right.width - left.width);
  const selected = [];
  for (const segment of largestFirst) {
    if (segment.width < 14) break;
    selected.push(segment);
    if (selected.length >= limit) break;
  }
  return selected;
}

/** Return boundaries between adjacent same-color points whose shares are both above 0.5%. */
export function selectSameColorSeparatorBoundaries(segments, circular = false) {
  if (segments.length < 2) return [];
  const boundaryCount = circular ? segments.length : segments.length - 1;
  const boundaries = [];
  for (let index = 0; index < boundaryCount; index += 1) {
    const nextIndex = (index + 1) % segments.length;
    const current = segments[index];
    const next = segments[nextIndex];
    if (current.color === next.color && current.share > 0.005 && next.share > 0.005) {
      boundaries.push(index);
    }
  }
  return boundaries;
}

export function renderPieChart(container, dataset, options = {}) {
  const { showLabels = false, _connectionPass = false } = options;
  const svg = createSvg(container, "0 0 800 500", "pie-chart",
    `${dataset.displayName}: pie chart showing playtime share by game`);
  const cx = 400;
  const cy = 230;
  const radius = 170;
  const positiveSegments = dataset.games
    .filter((game) => game.hours > 0)
    .map((game) => ({ ...game, color: colorForTitle(game.title) }));

  const total = positiveSegments.reduce((sum, segment) => sum + segment.hours, 0);
  const segments = positiveSegments.map((segment) => ({
    ...segment,
    share: segment.hours / total,
  }));
  if (segments.length === 1) {
    const circle = svgElement("circle", { cx, cy, r: radius, fill: segments[0].color, stroke: "var(--surface)", "stroke-width": 1 });
    makeInteractivePoint(circle, segments[0], segments[0].share);
    svg.append(circle);
    if (showLabels) {
      const outsideLabels = [];
      appendPieLabel(segments[0], 1, -Math.PI, Math.PI, cx, cy, radius, outsideLabels);
      renderOutsidePieLabels(svg, outsideLabels, cx, cy, radius);
    }
    observeScreenSizedText(svg, _connectionPass ? null : () => renderPieChart(
      container, dataset, { ...options, _connectionPass: true },
    ));
    bindChartTooltip(svg);
    return;
  }

  let angle = -Math.PI / 2;
  const outsideLabels = [];
  const separatorIndexes = new Set(selectSameColorSeparatorBoundaries(segments, true));
  const separatorAngles = [];
  segments.forEach((segment, index) => {
    const nextAngle = angle + segment.share * Math.PI * 2;
    const path = svgElement("path", {
      d: pieSegmentPath(cx, cy, radius, angle, nextAngle),
      fill: segment.color,
    });
    makeInteractivePoint(path, segment, segment.share);
    svg.append(path);
    if (showLabels) appendPieLabel(segment, segment.share, angle, nextAngle, cx, cy, radius, outsideLabels);
    if (separatorIndexes.has(index)) separatorAngles.push(nextAngle);
    angle = nextAngle;
  });
  appendPieSeparators(svg, separatorAngles, cx, cy, radius);
  if (showLabels) renderOutsidePieLabels(svg, outsideLabels, cx, cy, radius);
  observeScreenSizedText(svg, _connectionPass ? null : () => renderPieChart(
    container, dataset, { ...options, _connectionPass: true },
  ));
  bindChartTooltip(svg);
}

export function renderDatasetTotalPieChart(container, datasets) {
  const segments = datasets
    .map((dataset) => {
      const hours = dataset.games.reduce((sum, game) => sum + game.hours, 0);
      const segment = {
        title: dataset.displayName,
        hours,
        color: colorForTitle(dataset.id || dataset.displayName),
        detailsLabel: "DATASET DETAILS",
        shareDescription: "of combined playtime across all datasets",
        shareLabel: "TOTAL SHARE",
      };
      const sourceHours = aggregateSourceHours(dataset.games);
      if (sourceHours) segment.sourceHours = sourceHours;
      return segment;
    });
  renderDatasetPie(container, segments, "Combined playtime split by dataset across all titles");
}

export function renderGamePlaytimePieChart(container, game, datasets) {
  const segments = datasets.map((dataset, index) => ({
    title: dataset.displayName,
    hours: game.datasetHours[index] ?? 0,
    color: colorForTitle(dataset.id || dataset.displayName),
    detailsLabel: "DATASET DETAILS",
    ...(game.datasetSourceHours?.[index]
      ? { sourceHours: game.datasetSourceHours[index] }
      : {}),
    shareDescription: `of recorded playtime for ${game.title}`,
    shareLabel: "GAME SHARE",
  }));
  renderDatasetPie(container, segments, `${game.title}: playtime split by dataset`);
}

function renderDatasetPie(container, segments, accessibleLabel) {
  const positiveSegments = segments.filter((dataset) => dataset.hours > 0);
  const total = positiveSegments.reduce((sum, segment) => sum + segment.hours, 0);
  if (total <= 0) {
    const empty = document.createElement("p");
    empty.className = "comparison-pie-empty";
    empty.textContent = "No recorded playtime";
    container.replaceChildren(empty);
    return;
  }
  const normalizedSegments = positiveSegments.map((segment) => ({
    ...segment,
    share: segment.hours / total,
  }));

  const svg = createSvg(container, "0 0 240 240", "pie-chart comparison-pie-chart",
    accessibleLabel);
  const cx = 120;
  const cy = 120;
  const radius = 106;
  if (normalizedSegments.length === 1) {
    const circle = svgElement("circle", {
      cx,
      cy,
      r: radius,
      fill: normalizedSegments[0].color,
      stroke: "var(--surface)",
      "stroke-width": 1,
    });
    makeInteractivePoint(circle, normalizedSegments[0], normalizedSegments[0].share);
    svg.append(circle);
    bindChartTooltip(svg);
    return;
  }

  let angle = -Math.PI / 2;
  const separatorIndexes = new Set(selectSameColorSeparatorBoundaries(normalizedSegments, true));
  const separatorAngles = [];
  normalizedSegments.forEach((segment, index) => {
    const nextAngle = angle + segment.share * Math.PI * 2;
    const path = svgElement("path", {
      d: pieSegmentPath(cx, cy, radius, angle, nextAngle),
      fill: segment.color,
    });
    makeInteractivePoint(path, segment, segment.share);
    svg.append(path);
    if (separatorIndexes.has(index)) separatorAngles.push(nextAngle);
    angle = nextAngle;
  });
  appendPieSeparators(svg, separatorAngles, cx, cy, radius);
  bindChartTooltip(svg);
}

const BUBBLE_REFERENCE_RADIUS = 52;
const MINIMUM_BUBBLE_RADIUS = 3;
const BUBBLE_VIEW_PADDING = 3;
const DEFAULT_BUBBLE_ASPECT = 1.5;

/** Size every bubble from its hours; positions are chosen at render time to fit the panel. */
export function createBubbleLayout(dataset, maxHours) {
  const bubbles = dataset.games
    .filter((game) => game.hours > 0)
    .map((game) => ({ ...game, color: colorForTitle(game.title) }))
    .sort((left, right) => right.hours - left.hours);

  const scaleHours = maxHours || bubbles[0]?.hours || 0;
  bubbles.forEach((bubble) => {
    bubble.radius = Math.max(MINIMUM_BUBBLE_RADIUS, Math.sqrt(bubble.hours / scaleHours) * BUBBLE_REFERENCE_RADIUS);
  });
  return { bubbles, maxHours: scaleHours };
}

/**
 * Pack several bubble layouts into one shared box per panel aspect ratio. Radii keep one hours-to-size
 * scale, so every chart is drawn at the same scale and the box is as small as the busiest dataset needs.
 */
export function createBubbleScene(layouts) {
  const radiiSets = layouts.map((layout) => layout.bubbles.map((bubble) => bubble.radius));
  const packings = new Map();
  return {
    place(index, aspect) {
      const key = normalizeAspect(aspect);
      if (!packings.has(key)) packings.set(key, packBubbleScene(radiiSets, key));
      const { width, height, placements } = packings.get(key);
      return { width, height, positions: placements[index] ?? [] };
    },
  };
}

export function renderBubbleChart(container, dataset, options = {}) {
  const { layout, scene, sceneIndex = 0, showLabels = false } = options;
  const svg = createSvg(container, "0 0 1 1", "bubble-chart",
    `${dataset.displayName}: bubble chart; circle area represents hours on a shared scale`);

  const bubbleLayout = layout ?? createBubbleLayout(dataset);
  const { bubbles } = bubbleLayout;
  if (bubbles.length === 0) return;

  const rerender = () => renderBubbleChart(container, dataset, options);
  const bounds = svg.getBoundingClientRect();
  const measured = bounds.width > 0 && bounds.height > 0;
  if (!measured && typeof ResizeObserver !== "undefined") {
    // The panel has no size until it is attached; draw once the observer reports one.
    observeBubbleChartSize(svg, Number.NaN, rerender);
    return;
  }

  const aspect = normalizeAspect(measured ? bounds.width / bounds.height : DEFAULT_BUBBLE_ASPECT);
  const plot = (scene ?? createBubbleScene([bubbleLayout])).place(scene ? sceneIndex : 0, aspect);
  const padding = BUBBLE_VIEW_PADDING;
  svg.setAttribute("viewBox", `${-padding} ${-padding} ${plot.width + padding * 2} ${plot.height + padding * 2}`);
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");

  const totalHours = dataset.games.reduce((sum, game) => sum + game.hours, 0);
  const screenScale = getSvgScreenScale(svg);
  const labels = [];
  bubbles.forEach((game, index) => {
    const { x: cx, y: cy } = plot.positions[index];
    const radius = game.radius;
    const circle = svgElement("circle", {
      cx,
      cy,
      r: radius,
      fill: game.color,
      stroke: "var(--chart-outline)",
      "stroke-width": 1,
    });
    makeInteractivePoint(circle, game, game.hours / totalHours);
    svg.append(circle);

    if (showLabels) {
      const textLayout = fitBubbleTitle(game.title, radius, screenScale.x, screenScale.y);
      if (!textLayout) return;
      const { fontSize, lines } = textLayout;
      const label = svgElement("text", {
        x: cx,
        y: cy + 3,
        "text-anchor": "middle",
        "font-size": fontSize,
        class: "bubble-label",
      });
      label.setAttribute("data-fit-radius", radius);
      label.setAttribute("data-fit-required", Math.max(
        lines.length * fontSize * 1.05,
        ...lines.map((line) => line.length * fontSize * 0.56),
      ));
      registerScreenSizedText(label, cx, cy + 3);
      const lineHeight = fontSize * 1.05;
      const firstBaseline = cy + 3 - (lines.length - 1) * lineHeight / 2;
      lines.forEach((line, lineIndex) => {
        const textWidth = Math.min(textLayout.maxTextExtent, line.length * fontSize * 0.56);
        const span = svgElement("tspan", {
          x: cx,
          y: firstBaseline + lineIndex * lineHeight,
          "textLength": textWidth,
          "lengthAdjust": "spacingAndGlyphs",
        });
        span.textContent = line;
        label.append(span);
      });
      labels.push(label);
    }
  });
  labels.forEach((label) => svg.append(label));
  observeScreenSizedText(svg);
  observeBubbleChartSize(svg, aspect, rerender);
  bindChartTooltip(svg);
}
export function formatHours(value) {
  return HOURS_FORMATTER.format(value);
}

export function formatPercent(value) {
  return PERCENT_FORMATTER.format(value);
}

function createSvg(container, viewBox, className, label) {
  hideChartTooltip();
  const previousSvg = container.querySelector("svg");
  previousSvg?._screenSizedTextObserver?.disconnect();
  previousSvg?._bubbleChartSizeObserver?.disconnect();
  const svg = svgElement("svg", { viewBox, class: className, role: "group", "aria-label": label });
  container.replaceChildren(svg);
  return svg;
}

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(SVG_NS, name);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
  return element;
}

function appendText(svg, x, y, text, className, textAnchor = "start") {
  const element = svgElement("text", { x, y, class: className, "text-anchor": textAnchor });
  registerScreenSizedText(element, x, y);
  element.textContent = text;
  svg.append(element);
}

function registerScreenSizedText(element, x, y, rotation = 0) {
  element.setAttribute("data-screen-sized-text", "true");
  element.setAttribute("data-screen-x", x);
  element.setAttribute("data-screen-y", y);
  element.setAttribute("data-screen-rotation", rotation);
}

function getSvgScreenScale(svg) {
  const matrix = svg.getScreenCTM?.();
  if (!matrix) return { x: 1, y: 1 };
  return {
    x: Math.hypot(matrix.a, matrix.b) || 1,
    y: Math.hypot(matrix.c, matrix.d) || 1,
  };
}

function observeScreenSizedText(svg, rerenderWhenConnected = null) {
  if (svg.querySelectorAll("[data-screen-sized-text]").length === 0) return;

  const updateTransforms = () => {
    const scale = getSvgScreenScale(svg);
    svg.querySelectorAll("[data-fit-width], [data-fit-height], [data-fit-radius]").forEach((element) => {
      const fitWidth = Number(element.getAttribute("data-fit-width"));
      const fitWidthPixels = Number(element.getAttribute("data-fit-width-pixels"));
      const fitHeight = Number(element.getAttribute("data-fit-height"));
      const fitHeightPixels = Number(element.getAttribute("data-fit-height-pixels"));
      const fitRadius = Number(element.getAttribute("data-fit-radius"));
      const fitRequired = Number(element.getAttribute("data-fit-required"));
      const fitsWidth = !fitWidth || fitWidth * scale.x >= fitWidthPixels;
      const fitsHeight = !fitHeight || fitHeight * scale.y >= fitHeightPixels;
      const fitsBubble = !fitRadius || Math.min(fitRadius * scale.x, fitRadius * scale.y) * 1.65 >= fitRequired;
      element.setAttribute("visibility", fitsWidth && fitsHeight && fitsBubble ? "visible" : "hidden");
    });
    svg.querySelectorAll("[data-screen-sized-text]").forEach((element) => {
      const x = Number(element.getAttribute("data-screen-x"));
      const y = Number(element.getAttribute("data-screen-y"));
      const rotation = Number(element.getAttribute("data-screen-rotation")) || 0;
      const transforms = [
        `translate(${x} ${y})`,
        `scale(${1 / scale.x} ${1 / scale.y})`,
      ];
      if (rotation) transforms.push(`rotate(${rotation})`);
      transforms.push(`translate(${-x} ${-y})`);
      element.setAttribute("transform", transforms.join(" "));
    });
  };

  updateTransforms();
  if (!svg.isConnected && typeof requestAnimationFrame === "function" && rerenderWhenConnected) {
    requestAnimationFrame(() => {
      if (svg.isConnected && svg.parentElement?.contains(svg)) rerenderWhenConnected();
    });
  }
  if (typeof ResizeObserver === "undefined") return;
  const observer = new ResizeObserver(updateTransforms);
  observer.observe(svg);
  svg._screenSizedTextObserver = observer;
}

function observeBubbleChartSize(svg, renderedAspect, rerender) {
  const updateLayout = () => {
    if (!svg.isConnected) return;
    const bounds = svg.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    if (normalizeAspect(bounds.width / bounds.height) !== renderedAspect) rerender();
  };

  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(updateLayout);
    observer.observe(svg);
    svg._bubbleChartSizeObserver = observer;
  } else if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(updateLayout);
  }
}

function pieSegmentPath(cx, cy, radius, startAngle, endAngle) {
  const startX = cx + Math.cos(startAngle) * radius;
  const startY = cy + Math.sin(startAngle) * radius;
  const endX = cx + Math.cos(endAngle) * radius;
  const endY = cy + Math.sin(endAngle) * radius;
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${startX} ${startY} A ${radius} ${radius} 0 ${largeArc} 1 ${endX} ${endY} Z`;
}

function appendChartSeparator(svg, x1, y1, x2, y2) {
  svg.append(svgElement("line", {
    x1,
    y1,
    x2,
    y2,
    class: "chart-segment-separator",
    "aria-hidden": "true",
  }));
}

function appendPieSeparators(svg, angles, cx, cy, radius) {
  angles.forEach((angle) => {
    appendChartSeparator(
      svg,
      cx,
      cy,
      cx + Math.cos(angle) * radius,
      cy + Math.sin(angle) * radius,
    );
  });
}

function appendPieLabel(segment, share, startAngle, endAngle, cx, cy, radius, outsideLabels) {
  if (share < 0.01) return;
  const span = endAngle - startAngle;
  const midAngle = startAngle + span / 2;
  outsideLabels.push({ title: segment.title, share, midAngle, targetY: cy + Math.sin(midAngle) * (radius + 22) });
}

function renderOutsidePieLabels(svg, labels, cx, cy, radius) {
  const groups = { left: [], right: [] };
  labels.forEach((item) => groups[Math.cos(item.midAngle) < 0 ? "left" : "right"].push(item));
  const screenScale = getSvgScreenScale(svg);
  const viewBox = svg.getAttribute("viewBox").split(/\s+/).map(Number);
  const viewWidth = viewBox[2] || 800;
  const viewHeight = viewBox[3] || 500;
  const paddingPixels = MINIMUM_CHART_FONT_SIZE;
  const rowStepPixels = MINIMUM_CHART_FONT_SIZE * 1.35;
  const maxRows = Math.max(1, Math.floor((viewHeight * screenScale.y - paddingPixels * 2) / rowStepPixels));

  Object.entries(groups).forEach(([side, items]) => {
    const visibleItems = [...items]
      .sort((left, right) => right.share - left.share)
      .slice(0, maxRows)
      .sort((left, right) => left.targetY - right.targetY);
    const firstBaseline = (paddingPixels + MINIMUM_CHART_FONT_SIZE) / screenScale.y;
    const lastBaseline = (viewHeight * screenScale.y - paddingPixels) / screenScale.y;
    const rowStep = rowStepPixels / screenScale.y;
    const spacedItems = spacePieLabelRows(visibleItems, firstBaseline, lastBaseline, rowStep);

    spacedItems.forEach((item) => {
      const direction = side === "right" ? 1 : -1;
      const labelX = cx + direction * (radius + 18);
      const availableLabelWidth = side === "right" ? viewWidth - 4 - labelX : labelX - 4;
      const availableLabelWidthPixels = availableLabelWidth * screenScale.x;
      const labelFontSize = MINIMUM_CHART_FONT_SIZE;
      const maxLabelLength = Math.min(50, Math.max(1, Math.floor(availableLabelWidthPixels / (labelFontSize * 0.6))));
      const edgeX = cx + Math.cos(item.midAngle) * (radius - 2);
      const edgeY = cy + Math.sin(item.midAngle) * (radius - 2);
      const outerX = cx + Math.cos(item.midAngle) * (radius + 12);
      const outerY = cy + Math.sin(item.midAngle) * (radius + 12);
      const routeX = labelX - direction * 8;
      const connector = svgElement("polyline", {
        points: `${edgeX},${edgeY} ${outerX},${outerY} ${routeX},${outerY} ${routeX},${item.y} ${labelX},${item.y}`,
        fill: "none",
        class: "pie-label-connector",
      });
      const labelTitle = truncatePieTitle(item.title, maxLabelLength);
      connector.setAttribute("data-fit-width", availableLabelWidth);
      connector.setAttribute("data-fit-width-pixels", labelTitle.length * labelFontSize * 0.6);
      const label = svgElement("text", {
        x: labelX,
        y: item.y,
        "text-anchor": direction > 0 ? "start" : "end",
        "font-size": labelFontSize,
        class: "pie-segment-label pie-segment-label-outside",
      });
      label.setAttribute("data-fit-width", availableLabelWidth);
      label.setAttribute("data-fit-width-pixels", labelTitle.length * labelFontSize * 0.6);
      registerScreenSizedText(label, labelX, item.y);
      label.append(createPieLabelLine(labelTitle, labelX, item.y));
      svg.append(connector, label);
    });
  });
}

export function centerPieLabelRows(labels, centerY, firstBaseline, lastBaseline, rowStep) {
  if (labels.length === 0) return [];
  const maxStep = labels.length > 1 ? (lastBaseline - firstBaseline) / (labels.length - 1) : rowStep;
  const step = Math.min(rowStep, maxStep);
  const groupHeight = (labels.length - 1) * step;
  const firstY = Math.max(firstBaseline, Math.min(centerY - groupHeight / 2, lastBaseline - groupHeight));
  return labels.map((label, index) => ({ ...label, y: firstY + index * step }));
}

/** Keep pie labels close to their slice positions, separating only rows that would overlap. */
export function spacePieLabelRows(labels, firstBaseline, lastBaseline, preferredRowStep) {
  if (labels.length === 0) return [];
  const ordered = [...labels].sort((left, right) => left.targetY - right.targetY);
  const availableHeight = Math.max(0, lastBaseline - firstBaseline);
  const rowStep = ordered.length > 1
    ? Math.min(preferredRowStep, availableHeight / (ordered.length - 1))
    : 0;
  const rows = [];

  ordered.forEach((label, index) => {
    const desiredY = Math.max(firstBaseline, Math.min(label.targetY, lastBaseline));
    const minimumY = index === 0 ? firstBaseline : rows[index - 1].y + rowStep;
    rows.push({ ...label, y: Math.max(desiredY, minimumY) });
  });

  const overflow = rows.at(-1).y - lastBaseline;
  if (overflow > 0) rows.forEach((row) => { row.y -= overflow; });
  return rows;
}

export function truncatePieTitle(title, maxLength = 50) {
  const characters = Array.from(String(title));
  const limit = Math.max(1, Math.floor(maxLength));
  if (characters.length <= limit) return characters.join("");
  return `${characters.slice(0, limit - 1).join("")}…`;
}

function createPieLabelLine(text, x, y, className = "") {
  const line = svgElement("tspan", { x, y, ...(className ? { class: className } : {}) });
  line.textContent = text;
  return line;
}

export function fitBubbleTitle(title, radius, scaleX, scaleY) {
  const fontSize = MINIMUM_CHART_FONT_SIZE;
  const maxTextExtent = Math.min(radius * scaleX, radius * scaleY) * 1.65;
  if (maxTextExtent < fontSize * 1.05) return null;

  const maxLength = Math.floor(maxTextExtent / (fontSize * 0.56));
  const lines = wrapBubbleWords(title, maxLength);
  if (!lines || lines.length * fontSize * 1.05 > maxTextExtent) return null;
  return { fontSize, lines, maxTextExtent };
}

function wrapBubbleWords(title, maxLength) {
  const lines = [];
  let current = "";
  for (const word of title.split(/\s+/).filter(Boolean)) {
    if (word.length > maxLength) return null;
    if (current && `${current} ${word}`.length > maxLength) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

let chartTooltip;
let activeDataPoint;

function makeInteractivePoint(element, game, share) {
  const color = game.color ?? colorForTitle(game.title);
  const shareDescription = game.shareDescription ?? "of listed playtime";
  const sources = Array.isArray(game.sourceHours)
    ? [...new Set(game.sourceHours.map((item) => String(item?.source ?? "").trim() || "No source"))]
    : [];
  const sourceDescription = sources.length > 0 ? `, source: ${sources.join(", ")}` : "";
  const playtimeDescription = Number.isFinite(game.originalHours)
    ? `${formatHours(game.hours)} hours shown from ${formatHours(game.originalHours)} recorded`
    : `${formatHours(game.hours)} hours`;
  const details = `${game.title}: ${playtimeDescription}, ${formatPercent(share)} ${shareDescription}${sourceDescription}`;
  element.classList.add("chart-data-point");
  element.dataset.gameTitle = game.title;
  element.dataset.gameHours = String(game.hours);
  if (Number.isFinite(game.originalHours)) element.dataset.gameOriginalHours = String(game.originalHours);
  element.dataset.gameShare = String(share);
  element.dataset.gameColor = color;
  element.dataset.gameShareLabel = game.shareLabel ?? "SHARE";
  element.dataset.gameDetailsLabel = game.detailsLabel ?? "GAME DETAILS";
  if (sources.length > 0) element.dataset.gameSources = JSON.stringify(sources);
  element.setAttribute("role", "img");
  element.setAttribute("tabindex", "-1");
  element.setAttribute("aria-label", details);
}

function bindChartTooltip(svg) {
  const tooltip = getChartTooltip();
  const points = Array.from(svg.querySelectorAll(".chart-data-point"));
  points.forEach((point, index) => { point.tabIndex = index === 0 ? 0 : -1; });
  const pointFromTarget = (target) => target instanceof Element
    ? target.closest(".chart-data-point")
    : null;

  svg.addEventListener("pointerover", (event) => {
    const point = pointFromTarget(event.target);
    if (point) showChartTooltip(point, tooltip, event.clientX, event.clientY);
  });
  svg.addEventListener("pointermove", (event) => {
    if (activeDataPoint && svg.contains(activeDataPoint)) {
      positionChartTooltip(tooltip, event.clientX, event.clientY);
    }
  });
  svg.addEventListener("pointerout", (event) => {
    if (pointFromTarget(event.relatedTarget)) return;
    if (activeDataPoint !== document.activeElement) hideChartTooltip();
  });
  svg.addEventListener("focusin", (event) => {
    const point = pointFromTarget(event.target);
    if (!point) return;
    const bounds = point.getBoundingClientRect();
    showChartTooltip(point, tooltip, bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
  });
  svg.addEventListener("focusout", (event) => {
    if (!svg.contains(event.relatedTarget)) hideChartTooltip();
  });
  svg.addEventListener("keydown", (event) => {
    const point = pointFromTarget(event.target);
    if (!point) return;
    const index = points.indexOf(point);
    let nextIndex;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (index + 1) % points.length;
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (index - 1 + points.length) % points.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = points.length - 1;
    if (nextIndex === undefined || nextIndex === index) return;
    event.preventDefault();
    points[nextIndex].focus();
  });
}

function getChartTooltip() {
  if (chartTooltip) return chartTooltip;

  chartTooltip = document.createElement("div");
  chartTooltip.className = "chart-tooltip";
  chartTooltip.hidden = true;
  chartTooltip.setAttribute("role", "tooltip");
  chartTooltip.setAttribute("aria-hidden", "true");

  const eyebrow = document.createElement("span");
  eyebrow.className = "chart-tooltip-eyebrow";
  eyebrow.textContent = "GAME DETAILS";
  const title = document.createElement("strong");
  title.className = "chart-tooltip-title";
  const stats = document.createElement("div");
  stats.className = "chart-tooltip-stats";
  const hours = createTooltipStat("PLAYTIME");
  const share = createTooltipStat("SHARE");
  const source = createTooltipStat("SOURCE");
  source.row.classList.add("chart-tooltip-source");
  stats.append(hours.row, share.row, source.row);
  chartTooltip.append(eyebrow, title, stats);
  chartTooltip._eyebrow = eyebrow;
  chartTooltip._title = title;
  chartTooltip._swatch = hours.swatch;
  chartTooltip._hours = hours.value;
  chartTooltip._share = share.value;
  chartTooltip._shareLabel = share.row.querySelector(".chart-tooltip-label");
  chartTooltip._source = source.value;
  chartTooltip._sourceRow = source.row;
  document.body.append(chartTooltip);
  return chartTooltip;
}

function createTooltipStat(labelText) {
  const row = document.createElement("div");
  row.className = "chart-tooltip-stat";
  const label = document.createElement("span");
  label.className = "chart-tooltip-label";
  label.textContent = labelText;
  const value = document.createElement("strong");
  row.append(label, value);
  if (labelText === "PLAYTIME") {
    const swatch = document.createElement("i");
    swatch.className = "chart-tooltip-swatch";
    row.prepend(swatch);
    return { row, value, swatch };
  }
  return { row, value };
}

function showChartTooltip(point, tooltip, x, y) {
  if (activeDataPoint !== point) {
    activeDataPoint?.classList.remove("is-active");
    activeDataPoint = point;
    activeDataPoint.classList.add("is-active");
  }

  tooltip._title.textContent = point.dataset.gameTitle;
  tooltip._eyebrow.textContent = point.dataset.gameDetailsLabel || "GAME DETAILS";
  const hours = Number(point.dataset.gameHours);
  const originalHours = Number(point.dataset.gameOriginalHours);
  tooltip._hours.textContent = Number.isFinite(originalHours)
    ? `${formatHours(hours)} h (of ${formatHours(originalHours)} h)`
    : `${formatHours(hours)} h`;
  tooltip._share.textContent = formatPercent(Number(point.dataset.gameShare));
  tooltip._shareLabel.textContent = point.dataset.gameShareLabel || "SHARE";
  tooltip._swatch.style.backgroundColor = point.dataset.gameColor;
  let sources = [];
  try {
    sources = JSON.parse(point.dataset.gameSources || "[]");
  } catch {
    sources = [];
  }
  tooltip._source.textContent = sources.join(", ");
  tooltip._sourceRow.hidden = sources.length === 0;
  tooltip.hidden = false;
  tooltip.setAttribute("aria-hidden", "false");
  positionChartTooltip(tooltip, x, y);
}

function positionChartTooltip(tooltip, x, y) {
  const margin = 10;
  const offset = 14;
  const bounds = tooltip.getBoundingClientRect();
  let left = x + offset;
  let top = y + offset;
  if (left + bounds.width > window.innerWidth - margin) left = x - bounds.width - offset;
  if (top + bounds.height > window.innerHeight - margin) top = y - bounds.height - offset;
  left = Math.max(margin, Math.min(left, window.innerWidth - bounds.width - margin));
  top = Math.max(margin, Math.min(top, window.innerHeight - bounds.height - margin));
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

function hideChartTooltip() {
  activeDataPoint?.classList.remove("is-active");
  activeDataPoint = null;
  if (!chartTooltip) return;
  chartTooltip.hidden = true;
  chartTooltip.setAttribute("aria-hidden", "true");
}

function aggregateSourceHours(games) {
  if (!games.some((game) => Array.isArray(game.sourceHours))) return null;
  const sourceHours = [];
  games.forEach((game) => {
    const contributions = Array.isArray(game.sourceHours)
      ? game.sourceHours
      : [{ source: "", hours: game.hours }];
    contributions.forEach((item) => {
      const source = String(item?.source ?? "").trim();
      const key = source.toLocaleLowerCase();
      const existing = sourceHours.find((candidate) => candidate.source.toLocaleLowerCase() === key);
      if (existing) existing.hours += Number(item.hours);
      else sourceHours.push({ source, hours: Number(item.hours) });
    });
  });
  return sourceHours;
}
