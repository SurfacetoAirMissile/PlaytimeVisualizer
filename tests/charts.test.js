import test from "node:test";
import assert from "node:assert/strict";
import { colorForTitle, createBubbleLayout } from "../js/charts.js";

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
