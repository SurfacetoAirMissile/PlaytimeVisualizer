import test from "node:test";
import assert from "node:assert/strict";
import { colorForTitle, createBubbleLayout, createBubbleLayoutView } from "../js/charts.js";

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
  assert.equal(largest.extent, 52);
  assert.equal(smaller.extent, 26);
});

test("bubble layouts ignore zero-hour titles", () => {
  const layout = createBubbleLayout({
    games: [{ title: "Zero", hours: 0 }],
  }, 0);

  assert.deepEqual(layout.bubbles, []);
  assert.equal(layout.extent, 0);
});

test("bubble layout views reuse cached positions for a visible prefix", () => {
  const games = [
    { title: "Largest", hours: 16 },
    { title: "Middle", hours: 9 },
    { title: "Smallest", hours: 4 },
  ];
  const layout = createBubbleLayout({ games }, 16);
  const visible = createBubbleLayoutView(layout, games.slice(0, 2).map((game) => ({ ...game })));

  assert.deepEqual(visible.bubbles.map((game) => game.title), ["Largest", "Middle"]);
  visible.bubbles.forEach((game) => {
    const original = layout.bubbles.find((bubble) => bubble.title === game.title);
    assert.equal(game.x, original.x);
    assert.equal(game.y, original.y);
    assert.equal(game.radius, original.radius);
  });
});

test("bubble layout views resize a clipped final game without repacking", () => {
  const games = [
    { title: "Largest", hours: 16 },
    { title: "Next", hours: 9 },
  ];
  const layout = createBubbleLayout({ games }, 16);
  const clipped = { ...games[0], hours: 4, originalHours: 16 };
  const view = createBubbleLayoutView(layout, [clipped]);

  assert.equal(view.bubbles.length, 1);
  assert.equal(view.bubbles[0].hours, 4);
  assert.equal(view.bubbles[0].radius, 26);
  assert.equal(view.bubbles[0].x, layout.bubbles[0].x);
  assert.equal(view.bubbles[0].y, layout.bubbles[0].y);
});
