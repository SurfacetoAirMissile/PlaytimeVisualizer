import test from "node:test";
import assert from "node:assert/strict";
import { createBubbleLayout } from "../js/charts.js";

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
