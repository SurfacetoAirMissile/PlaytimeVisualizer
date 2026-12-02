const SVG_NS = "http://www.w3.org/2000/svg";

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
  const hue = (hash >>> 0) % 360;
  return `hsl(${hue} 61% 68%)`;
}

export function renderBarChart(container, dataset) {
  const svg = createSvg(container, "0 0 900 57", "bar-chart", `${dataset.displayName}: playtime bar chart`);
  const maxHours = dataset.csvTotal;
  const barX = 105;
  const barWidth = 675;
  const barHeight = 24;
  const y = 10;
  appendText(svg, 0, y + 16, "CSV", "row-label");
  let cursor = 0;
  dataset.games.forEach((game) => {
    const segmentWidth = (game.hours / maxHours) * barWidth;
    if (segmentWidth > 0) {
      const rect = svgElement("rect", {
        x: barX + cursor,
        y,
        width: segmentWidth,
        height: barHeight,
        fill: colorForTitle(game.title),
      });
      appendTitle(rect, `${game.title}: ${formatHours(game.hours)} hours`);
      svg.append(rect);
    }
    cursor += segmentWidth;
  });

  const outline = svgElement("rect", { x: barX, y, width: barWidth, height: barHeight, class: "bar-outline" });
  svg.append(outline);
  appendText(svg, 797, y + 16, `${formatHours(dataset.csvTotal)} h`, "row-total");
}

export function renderPieChart(container, dataset) {
  const svg = createSvg(container, "0 0 260 220", "pie-chart",
    `${dataset.displayName}: pie chart showing playtime share by game`);
  const cx = 130;
  const cy = 108;
  const radius = 83;
  const segments = dataset.games
    .filter((game) => game.hours > 0)
    .map((game) => ({ ...game, color: colorForTitle(game.title) }));

  const total = segments.reduce((sum, segment) => sum + segment.hours, 0);
  if (segments.length === 1) {
    const circle = svgElement("circle", { cx, cy, r: radius, fill: segments[0].color, stroke: "#151b16", "stroke-width": 1 });
    appendTitle(circle, `${segments[0].title}: ${formatHours(segments[0].hours)} hours`);
    svg.append(circle);
    return;
  }

  let angle = -Math.PI / 2;
  segments.forEach((segment) => {
    const nextAngle = angle + (segment.hours / total) * Math.PI * 2;
    const path = svgElement("path", {
      d: pieSegmentPath(cx, cy, radius, angle, nextAngle),
      fill: segment.color,
      stroke: "#151b16",
      "stroke-width": 1,
    });
    appendTitle(path, `${segment.title}: ${formatHours(segment.hours)} hours (${formatPercent(segment.hours / total)})`);
    svg.append(path);
    angle = nextAngle;
  });
}

export function renderBubbleChart(container, dataset) {
  const svg = createSvg(container, "0 0 760 150", "bubble-chart",
    `${dataset.displayName}: bubble chart; circle area represents playtime`);
  const bubbles = dataset.games
    .filter((game) => game.hours > 0)
    .map((game) => ({ ...game, color: colorForTitle(game.title) }))
    .sort((left, right) => right.hours - left.hours);

  if (bubbles.length === 0) return;

  const maxHours = bubbles[0].hours;
  const maxRadius = 56;
  const maxWidth = 740;
  let x = 10;
  let rowY = 8;
  let rowMaxRadius = 0;
  let rowIsEmpty = true;
  let contentHeight = 0;

  bubbles.forEach((game) => {
    const radius = Math.max(4, Math.sqrt(game.hours / maxHours) * maxRadius);
    if (!rowIsEmpty && x + radius * 2 > maxWidth) {
      rowY += rowMaxRadius * 2 + 14;
      x = 10;
      rowMaxRadius = 0;
      rowIsEmpty = true;
    }

    rowMaxRadius = Math.max(rowMaxRadius, radius);
    const cx = x + radius;
    const cy = rowY + rowMaxRadius;
    const circle = svgElement("circle", {
      cx,
      cy,
      r: radius,
      fill: game.color,
      stroke: "rgba(238, 241, 232, .36)",
      "stroke-width": 1,
    });
    appendTitle(circle, `${game.title}: ${formatHours(game.hours)} hours`);
    svg.append(circle);

    if (radius >= 20) {
      const label = svgElement("text", {
        x: cx,
        y: cy + 3,
        "text-anchor": "middle",
        "font-size": Math.min(12, Math.max(9, radius / 4.5)),
        class: "bubble-label",
      });
      label.textContent = truncate(game.title, Math.max(5, Math.floor(radius / 3.4)));
      svg.append(label);
    }

    x += radius * 2 + 8;
    contentHeight = Math.max(contentHeight, cy + radius + 8);
    rowIsEmpty = false;
  });

  svg.setAttribute("viewBox", `0 0 760 ${Math.max(150, contentHeight)}`);
}

export function formatHours(value) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
}

export function formatPercent(value) {
  return new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 2 }).format(value);
}

function createSvg(container, viewBox, className, label) {
  const svg = svgElement("svg", { viewBox, class: className, role: "img", "aria-label": label });
  const title = svgElement("title");
  title.textContent = label;
  svg.append(title);
  container.replaceChildren(svg);
  return svg;
}

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(SVG_NS, name);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
  return element;
}

function appendTitle(element, text) {
  const title = svgElement("title");
  title.textContent = text;
  element.append(title);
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

function truncate(value, maxLength) {
  return value.length <= maxLength ? value : `${value.slice(0, Math.max(1, maxLength - 1))}…`;
}
