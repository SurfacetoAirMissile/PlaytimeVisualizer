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

export function renderBarChart(container, dataset, { maxTotalHours = dataset.csvTotal } = {}) {
  const svg = createSvg(container, "0 0 900 57", "bar-chart", `${dataset.displayName}: playtime bar chart`);
  const scaleTotal = Math.max(maxTotalHours, dataset.csvTotal);
  const barX = 105;
  const barWidth = 675;
  const barHeight = 24;
  const y = 10;
  appendText(svg, 0, y + 16, "CSV", "row-label");

  const track = svgElement("rect", { x: barX, y, width: barWidth, height: barHeight, class: "bar-outline" });
  svg.append(track);

  let cursor = 0;
  dataset.games.forEach((game) => {
    const segmentWidth = (game.hours / scaleTotal) * barWidth;
    if (segmentWidth > 0) {
      const rect = svgElement("rect", {
        x: barX + cursor,
        y,
        width: segmentWidth,
        height: barHeight,
        fill: colorForTitle(game.title),
      });
      makeInteractivePoint(rect, game, game.hours / dataset.csvTotal);
      svg.append(rect);
    }
    cursor += segmentWidth;
  });

  const totalX = barX + (dataset.csvTotal / scaleTotal) * barWidth;
  const totalTick = svgElement("line", {
    x1: totalX,
    x2: totalX,
    y1: y - 4,
    y2: y + barHeight + 4,
    class: "bar-total-tick",
  });
  svg.append(totalTick);
  appendText(svg, 797, y + 16, `${formatHours(dataset.csvTotal)} h`, "row-total");
  bindChartTooltip(svg);
}

export function renderPieChart(container, dataset) {
  const svg = createSvg(container, "0 0 360 360", "pie-chart",
    `${dataset.displayName}: pie chart showing playtime share by game`);
  const cx = 180;
  const cy = 180;
  const radius = 160;
  const segments = dataset.games
    .filter((game) => game.hours > 0)
    .map((game) => ({ ...game, color: colorForTitle(game.title) }));

  const total = segments.reduce((sum, segment) => sum + segment.hours, 0);
  if (segments.length === 1) {
    const circle = svgElement("circle", { cx, cy, r: radius, fill: segments[0].color, stroke: "var(--surface)", "stroke-width": 1 });
    makeInteractivePoint(circle, segments[0], segments[0].hours / total);
    svg.append(circle);
    bindChartTooltip(svg);
    return;
  }

  let angle = -Math.PI / 2;
  segments.forEach((segment) => {
    const nextAngle = angle + (segment.hours / total) * Math.PI * 2;
    const path = svgElement("path", {
      d: pieSegmentPath(cx, cy, radius, angle, nextAngle),
      fill: segment.color,
      stroke: "var(--surface)",
      "stroke-width": 1,
    });
    makeInteractivePoint(path, segment, segment.hours / total);
    svg.append(path);
    angle = nextAngle;
  });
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

  const svg = createSvg(container, "0 0 240 240", "pie-chart comparison-pie-chart",
    accessibleLabel);
  const cx = 120;
  const cy = 120;
  const radius = 106;
  if (positiveSegments.length === 1) {
    const circle = svgElement("circle", {
      cx,
      cy,
      r: radius,
      fill: positiveSegments[0].color,
      stroke: "var(--surface)",
      "stroke-width": 1,
    });
    makeInteractivePoint(circle, positiveSegments[0], positiveSegments[0].hours / total);
    svg.append(circle);
    bindChartTooltip(svg);
    return;
  }

  let angle = -Math.PI / 2;
  positiveSegments.forEach((segment) => {
    const nextAngle = angle + (segment.hours / total) * Math.PI * 2;
    const path = svgElement("path", {
      d: pieSegmentPath(cx, cy, radius, angle, nextAngle),
      fill: segment.color,
      stroke: "var(--surface)",
      "stroke-width": 1,
    });
    makeInteractivePoint(path, segment, segment.hours / total);
    svg.append(path);
    angle = nextAngle;
  });
  bindChartTooltip(svg);
}

export function createBubbleLayout(dataset, maxHours) {
  const bubbles = dataset.games
    .filter((game) => game.hours > 0)
    .map((game) => ({
      ...game,
      color: colorForTitle(game.title),
      layoutKey: bubbleLayoutKey(game.title, game.hours),
    }))
    .sort((left, right) => right.hours - left.hours);

  if (bubbles.length === 0) {
    return { bubbles, center: { x: 0, y: 0 }, extent: 0, maxHours: 0, bubblesByKey: new Map() };
  }

  const scaleHours = maxHours || bubbles[0].hours;
  packBubbleCluster(bubbles, scaleHours);
  const center = bubbleCenterOfMass(bubbles);
  const bubblesByKey = new Map();
  bubbles.forEach((bubble) => {
    const matches = bubblesByKey.get(bubble.layoutKey) ?? [];
    matches.push(bubble);
    bubblesByKey.set(bubble.layoutKey, matches);
  });
  return { bubbles, center, extent: bubbleExtentFromCenter(bubbles, center), maxHours: scaleHours, bubblesByKey };
}

/** Derive a visible prefix from a cached full layout without running bubble packing again. */
export function createBubbleLayoutView(layout, games) {
  if (!layout.bubbles.length || !games.length) {
    return { bubbles: [], center: { x: 0, y: 0 }, extent: 0 };
  }

  const matchOffsets = new Map();
  const bubbles = [];
  games.forEach((game) => {
    if (game.hours <= 0) return;
    const sourceHours = Number.isFinite(game.originalHours) ? game.originalHours : game.hours;
    const key = bubbleLayoutKey(game.title, sourceHours);
    const matches = layout.bubblesByKey.get(key);
    const offset = matchOffsets.get(key) ?? 0;
    const source = matches?.[offset];
    if (!source) return;
    matchOffsets.set(key, offset + 1);

    const radius = game.hours === source.hours
      ? source.radius
      : Math.max(3, Math.sqrt(game.hours / layout.maxHours) * 52);
    bubbles.push({ ...source, ...game, color: source.color, radius, x: source.x, y: source.y });
  });

  if (bubbles.length === 0) return { bubbles, center: { x: 0, y: 0 }, extent: 0 };
  const center = bubbleCenterOfMass(bubbles);
  return { bubbles, center, extent: bubbleExtentFromCenter(bubbles, center) };
}

export function renderBubbleChart(container, dataset, { layout, maxExtent = 0 } = {}) {
  const svg = createSvg(container, "0 0 1 1", "bubble-chart",
    `${dataset.displayName}: bubble chart; circle area represents hours on a shared scale`);

  const bubbleLayout = layout ?? createBubbleLayout(dataset);
  const { bubbles, center, extent } = bubbleLayout;
  const totalHours = dataset.games.reduce((sum, game) => sum + game.hours, 0);
  const viewSize = (Math.max(extent, maxExtent) + 8) * 2;
  const viewCenter = viewSize / 2;
  svg.setAttribute("viewBox", `0 0 ${viewSize} ${viewSize}`);
  if (bubbles.length === 0) return;

  bubbles.forEach((game) => {
    const cx = viewCenter + game.x - center.x;
    const cy = viewCenter + game.y - center.y;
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

    if (radius >= 18) {
      const fontSize = Math.min(12, Math.max(8, radius / 4.5));
      const label = svgElement("text", {
        x: cx,
        y: cy + 3,
        "text-anchor": "middle",
        "font-size": fontSize,
        class: "bubble-label",
      });
      const lines = wrapBubbleTitle(game.title, Math.max(5, Math.floor(radius / 4)));
      const lineHeight = fontSize * 1.05;
      const firstBaseline = cy + 3 - (lines.length - 1) * lineHeight / 2;
      lines.forEach((line, index) => {
        const span = svgElement("tspan", { x: cx, y: firstBaseline + index * lineHeight });
        span.textContent = line;
        label.append(span);
      });
      svg.append(label);
    }
  });
  bindChartTooltip(svg);
}

function packBubbleCluster(bubbles, maxHours) {
  bubbles.forEach((bubble) => {
    bubble.radius = Math.max(3, Math.sqrt(bubble.hours / maxHours) * 52);
    bubble.x = 0;
    bubble.y = 0;
  });

  bubbles[0].x = 0;
  bubbles[0].y = 0;
  if (bubbles.length > 1) {
    bubbles[1].x = bubbles[0].radius + bubbles[1].radius;
    bubbles[1].y = 0;
  }
  if (bubbles.length > 2) {
    bubbles[2].x = 0;
    bubbles[2].y = -(bubbles[0].radius + bubbles[2].radius);
    placeBubbleTangent(bubbles[1], bubbles[0], bubbles[2]);
  }

  for (let index = 3; index < bubbles.length; index += 1) {
    const candidate = bubbles[index];
    const placed = bubbles.slice(0, index);
    let bestPosition = null;
    let bestScore = Infinity;
    const pairs = [];

    for (let firstIndex = 0; firstIndex < placed.length; firstIndex += 1) {
      for (let secondIndex = firstIndex + 1; secondIndex < placed.length; secondIndex += 1) {
        const first = placed[firstIndex];
        const second = placed[secondIndex];
        const dx = second.x - first.x;
        const dy = second.y - first.y;
        pairs.push({ distanceSquared: dx * dx + dy * dy, first, second });
      }
    }

    pairs.sort((left, right) => left.distanceSquared - right.distanceSquared);
    pairs.slice(0, 120).forEach(({ first, second }) => {
      placeBubbleTangent(first, second, candidate);
      const positions = [[candidate.x, candidate.y]];
      const dx = second.x - first.x;
      const dy = second.y - first.y;
      const distance = Math.hypot(dx, dy);
      if (distance > 1e-12) {
        const firstDistance = first.radius + candidate.radius;
        const secondDistance = second.radius + candidate.radius;
        const along = (firstDistance ** 2 + distance ** 2 - secondDistance ** 2) / (2 * distance);
        const height = Math.sqrt(Math.max(0, firstDistance ** 2 - along ** 2));
        const baseX = first.x + along * dx / distance;
        const baseY = first.y + along * dy / distance;
        positions.push(
          [baseX + height * dy / distance, baseY - height * dx / distance],
        );
      }

      positions.forEach(([x, y]) => {
        candidate.x = x;
        candidate.y = y;
        if (bubbleOverlaps(candidate, placed)) return;
        const score = bubblePackingScore(candidate, placed);
        if (score < bestScore) {
          bestScore = score;
          bestPosition = [x, y];
        }
      });
    });

    if (!bestPosition) {
      const center = bubbleCenterOfMass(placed);
      const step = Math.max(candidate.radius * 0.55, 1);
      for (let ring = 1; ring < 200 && !bestPosition; ring += 1) {
        const searchRadius = ring * step;
        for (let angleIndex = 0; angleIndex < 72; angleIndex += 1) {
          const angle = angleIndex * Math.PI * 2 / 72;
          candidate.x = center.x + Math.cos(angle) * searchRadius;
          candidate.y = center.y + Math.sin(angle) * searchRadius;
          if (bubbleOverlaps(candidate, placed)) continue;
          const score = bubblePackingScore(candidate, placed);
          if (score < bestScore) {
            bestScore = score;
            bestPosition = [candidate.x, candidate.y];
          }
        }
      }
    }

    if (!bestPosition) throw new Error("Could not find a non-overlapping bubble position.");
    [candidate.x, candidate.y] = bestPosition;
  }
}

function placeBubbleTangent(first, second, candidate) {
  const dx = second.x - first.x;
  const dy = second.y - first.y;
  const distanceSquared = dx * dx + dy * dy;
  if (distanceSquared <= 1e-12) {
    candidate.x = first.x + first.radius + candidate.radius;
    candidate.y = first.y;
    return;
  }

  const firstDistance = first.radius + candidate.radius;
  const secondDistance = second.radius + candidate.radius;
  const along = (firstDistance ** 2 + distanceSquared - secondDistance ** 2) / (2 * distanceSquared);
  const height = Math.sqrt(Math.max(0, firstDistance ** 2 / distanceSquared - along ** 2));
  candidate.x = first.x + along * dx - height * dy;
  candidate.y = first.y + along * dy + height * dx;
}

function bubbleOverlaps(candidate, placed) {
  return placed.some((other) => {
    const minimumDistance = candidate.radius + other.radius - 1e-6;
    const dx = candidate.x - other.x;
    const dy = candidate.y - other.y;
    return dx * dx + dy * dy < minimumDistance * minimumDistance;
  });
}

function bubblePackingScore(candidate, placed) {
  const center = bubbleCenterOfMass([...placed, candidate]);
  return bubbleExtentFromCenter([...placed, candidate], center) ** 2;
}

function bubbleCenterOfMass(bubbles) {
  const totalHours = bubbles.reduce((sum, bubble) => sum + bubble.hours, 0);
  return {
    x: bubbles.reduce((sum, bubble) => sum + bubble.x * bubble.hours, 0) / totalHours,
    y: bubbles.reduce((sum, bubble) => sum + bubble.y * bubble.hours, 0) / totalHours,
  };
}

function bubbleExtentFromCenter(bubbles, center) {
  return bubbles.reduce((extent, bubble) => Math.max(
    extent,
    Math.hypot(bubble.x - center.x, bubble.y - center.y) + bubble.radius,
  ), 0);
}

export function formatHours(value) {
  return HOURS_FORMATTER.format(value);
}

export function formatPercent(value) {
  return PERCENT_FORMATTER.format(value);
}

function bubbleLayoutKey(title, hours) {
  return `${title}\u0000${hours}`;
}

function createSvg(container, viewBox, className, label) {
  hideChartTooltip();
  const svg = svgElement("svg", { viewBox, class: className, role: "group", "aria-label": label });
  container.replaceChildren(svg);
  return svg;
}

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(SVG_NS, name);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
  return element;
}

function appendText(svg, x, y, text, className) {
  const element = svgElement("text", { x, y, class: className });
  element.textContent = text;
  svg.append(element);
}

function pieSegmentPath(cx, cy, radius, startAngle, endAngle) {
  const startX = cx + Math.cos(startAngle) * radius;
  const startY = cy + Math.sin(startAngle) * radius;
  const endX = cx + Math.cos(endAngle) * radius;
  const endY = cy + Math.sin(endAngle) * radius;
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${startX} ${startY} A ${radius} ${radius} 0 ${largeArc} 1 ${endX} ${endY} Z`;
}

function wrapBubbleTitle(title, maxLength) {
  const lines = [];
  let current = "";
  const shorten = (word) => word.length <= maxLength ? word : `${word.slice(0, maxLength - 1)}…`;

  title.split(/\s+/).forEach((word) => {
    const next = shorten(word);
    if (current && `${current} ${next}`.length > maxLength) {
      lines.push(current);
      current = next;
    } else {
      current = current ? `${current} ${next}` : next;
    }
  });
  if (current) lines.push(current);
  if (lines.length > 2) {
    lines.length = 2;
    lines[1] = `${lines[1].slice(0, Math.max(1, maxLength - 1))}…`;
  }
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
