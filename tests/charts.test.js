import test from "node:test";
import assert from "node:assert/strict";
import { centerPieLabelRows, colorForTitle, createBubbleLayout, createBubbleScene, fitBubbleTitle, MINIMUM_CHART_FONT_SIZE, selectBarLabelCandidates, selectSameColorSeparatorBoundaries, spacePieLabelRows, truncatePieTitle } from "../js/charts.js";

test("Jakobs chart colors stay in its wood, silver, and brass palette", () => {
  const originalDocument = globalThis.document;
  const hadDocument = Object.hasOwn(globalThis, "document");
  const palette = new Set(["#c88b42", "#d4d0c5", "#ad7048", "#b4b1a8", "#e0ad55", "#906343", "#9b7955", "#e4d7ba"]);

  globalThis.document = { documentElement: { dataset: { theme: "jakobs" } } };
  try {
    const color = colorForTitle("Jakobs test title");
    assert.ok(palette.has(color));
    assert.equal(colorForTitle("Jakobs test title"), color);
  } finally {
    if (hadDocument) globalThis.document = originalDocument;
    else delete globalThis.document;
  }
});

test("manufacturer themes use their own chart palettes", () => {
  const originalDocument = globalThis.document;
  const hadDocument = Object.hasOwn(globalThis, "document");
  const palettes = {
    dahl: ["#9eac5c", "#687445", "#bba46b", "#48583a", "#839075", "#a1a074", "#59664c", "#c2b78a"],
    maliwan: ["#55d8ed", "#8e91ff", "#f28b62", "#b4edf2", "#6caddc", "#f3bb72", "#9e7ad9", "#d0f7f5"],
    tediore: ["#d7c6a9", "#f29a58", "#a8b1ad", "#e9dfcc", "#c57743", "#84918e", "#c6b99f", "#f0b879"],
    torgue: ["#f0c62f", "#d64c32", "#c9c4b5", "#98a65a", "#ed8c32", "#f2df9b", "#899092", "#bd4036"],
    vladof: ["#d84b4b", "#c7c9c5", "#8e9ba3", "#f07a63", "#657986", "#e0d8c9", "#a72f36", "#adb8b9"],
  };

  try {
    for (const [theme, colors] of Object.entries(palettes)) {
      globalThis.document = { documentElement: { dataset: { theme } } };
      const color = colorForTitle("Manufacturer palette check");
      assert.ok(colors.includes(color), `${theme} should use its manufacturer palette`);
      assert.equal(colorForTitle("Manufacturer palette check"), color);
    }
  } finally {
    if (hadDocument) globalThis.document = originalDocument;
    else delete globalThis.document;
  }
});

test("bar labels prioritize large segments and can extend beyond their own segment", () => {
  const segments = [
    { game: { title: "A label wider than this segment" }, width: 20 },
    { game: { title: "Largest game title" }, width: 240 },
    { game: { title: "Middle" }, width: 120 },
    { game: { title: "Tiny" }, width: 13 },
  ];

  assert.deepEqual(selectBarLabelCandidates(segments).map(({ game }) => game.title), [
    "Largest game title",
    "Middle",
    "A label wider than this segment",
  ]);
});

test("bar labels show up to 25 candidates and stop at very small segments", () => {
  const segments = [
    ...Array.from({ length: 30 }, (_, index) => ({ game: { title: `Game ${index}` }, width: 40 - index })),
  ];

  assert.equal(selectBarLabelCandidates(segments).length, 25);
  assert.equal(selectBarLabelCandidates(segments, 30).length, 27);
  assert.deepEqual(selectBarLabelCandidates([
    { game: { title: "Large" }, width: 45 },
    { game: { title: "Too small" }, width: 13 },
    { game: { title: "Even smaller" }, width: 8 },
  ]).map(({ game }) => game.title), ["Large"]);
});

test("same-color separators require adjacent points to each exceed 0.5% share", () => {
  const segments = [
    { color: "red", share: 0.02 },
    { color: "red", share: 0.005 },
    { color: "blue", share: 0.02 },
    { color: "blue", share: 0.006 },
    { color: "green", share: 0.01 },
  ];

  assert.deepEqual(selectSameColorSeparatorBoundaries(segments), [2]);
  assert.deepEqual(selectSameColorSeparatorBoundaries([
    { color: "red", share: 0.02 },
    { color: "blue", share: 0.02 },
    { color: "red", share: 0.01 },
  ]), []);
  assert.deepEqual(selectSameColorSeparatorBoundaries([
    { color: "red", share: 0.02 },
    { color: "blue", share: 0.02 },
    { color: "red", share: 0.01 },
  ], true), [2]);
  assert.deepEqual(selectSameColorSeparatorBoundaries([{ color: "red", share: 1 }], true), []);
});

test("pie labels stay on one line and truncate at 50 characters", () => {
  const title = "A game title that is deliberately much longer than fifty characters to test truncation";

  assert.equal(truncatePieTitle("A short title"), "A short title");
  assert.equal(truncatePieTitle("x".repeat(50)), "x".repeat(50));
  assert.equal(truncatePieTitle(title), `${Array.from(title).slice(0, 49).join("")}…`);
  assert.equal(Array.from(truncatePieTitle(title)).length, 50);
  assert.equal(truncatePieTitle("🎮".repeat(60)), `${"🎮".repeat(49)}…`);
});

test("pie leader-label groups are vertically centered while keeping readable row spacing", () => {
  const labels = Array.from({ length: 5 }, (_, index) => ({ targetY: index * 40 }));
  const rows = centerPieLabelRows(labels, 200, 20, 380, 18);

  assert.deepEqual(rows.map(({ y }) => y), [164, 182, 200, 218, 236]);
  assert.equal((rows[0].y + rows.at(-1).y) / 2, 200);
  assert.ok(rows.every((row, index) => index === 0 || row.y - rows[index - 1].y === 18));
});

test("pie leader-label groups stay within the chart and shrink row spacing when needed", () => {
  const labels = Array.from({ length: 6 }, () => ({}));
  const rows = centerPieLabelRows(labels, 50, 10, 90, 20);

  assert.equal(rows[0].y, 10);
  assert.equal(rows.at(-1).y, 90);
  assert.ok(rows.every((row, index) => index === 0 || row.y > rows[index - 1].y));
});

test("pie leader labels stay close to their slice positions when space allows", () => {
  const labels = [{ targetY: 40 }, { targetY: 100 }, { targetY: 200 }];

  assert.deepEqual(spacePieLabelRows(labels, 20, 380, 18).map(({ y }) => y), [40, 100, 200]);
});

test("pie leader labels separate overlaps and compress only when the chart is crowded", () => {
  const labels = [{ targetY: 50 }, { targetY: 52 }, { targetY: 54 }];
  const spaced = spacePieLabelRows(labels, 20, 380, 18);
  const crowded = spacePieLabelRows(labels, 20, 52, 18);

  assert.deepEqual(spaced.map(({ y }) => y), [50, 68, 86]);
  assert.deepEqual(crowded.map(({ y }) => y), [20, 36, 52]);
});

test("bubble labels either fit at the 12px minimum or are omitted", () => {
  assert.equal(MINIMUM_CHART_FONT_SIZE, 12);
  assert.equal(fitBubbleTitle("Tiny", 3, 1, 1), null);
  assert.equal(fitBubbleTitle("A readable bubble", 52, 1, 1)?.fontSize, 12);
  assert.equal(fitBubbleTitle("A readable bubble", 52, 0.1, 0.1), null);
});

test("bubble layouts use the same hours-to-radius scale across datasets", () => {
  const maxHours = 16;
  const largest = createBubbleLayout({
    games: [{ title: "Largest", hours: 16 }],
  }, maxHours);
  const smaller = createBubbleLayout({
    games: [{ title: "Smaller", hours: 4 }],
  }, maxHours);

  assert.equal(largest.bubbles[0].radius, 52);
  assert.equal(smaller.bubbles[0].radius, 26);
});

test("bubble layouts ignore zero-hour titles and order bubbles by hours", () => {
  const empty = createBubbleLayout({ games: [{ title: "Zero", hours: 0 }] }, 0);
  assert.deepEqual(empty.bubbles, []);

  const layout = createBubbleLayout({
    games: [{ title: "Small", hours: 4 }, { title: "Large", hours: 16 }, { title: "Zero", hours: 0 }],
  }, 16);
  assert.deepEqual(layout.bubbles.map((bubble) => bubble.title), ["Large", "Small"]);
});

test("bubble layouts size a clipped final game by its clipped hours", () => {
  const layout = createBubbleLayout({
    games: [{ title: "Clipped", hours: 4, originalHours: 16 }],
  }, 16);

  assert.equal(layout.bubbles[0].radius, 26);
});

test("bubble scenes place every dataset in one shared box at one scale", () => {
  const big = createBubbleLayout({
    games: Array.from({ length: 20 }, (_, index) => ({ title: `Big ${index}`, hours: 100 - index * 3 })),
  }, 100);
  const small = createBubbleLayout({ games: [{ title: "Only", hours: 25 }] }, 100);
  const scene = createBubbleScene([big, small]);

  const first = scene.place(0, 1.5);
  const second = scene.place(1, 1.5);
  assert.equal(first.width, second.width);
  assert.equal(first.height, second.height);
  assert.ok(Math.abs(first.width / first.height - 1.5) < 1e-9);
  assert.equal(first.positions.length, big.bubbles.length);
  assert.equal(second.positions.length, 1);
  assert.ok(Math.abs(second.positions[0].x - second.width / 2) < 1e-9);
  assert.ok(Math.abs(second.positions[0].y - second.height / 2) < 1e-9);
});
