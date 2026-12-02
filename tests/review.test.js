import test from "node:test";
import assert from "node:assert/strict";
import { extractOcrGameRows, validateReviewRows } from "../js/review.js";

test("extracts title and hour rows from common Steam-style OCR text", () => {
  const rows = extractOcrGameRows([
    { text: "Game title", confidence: 99 },
    { text: "Hollow Knight - 120.5 hrs on record", confidence: 92 },
    { text: "Stardew Valley 1,234.25 hours", confidence: 87 },
    { text: "Untitled", confidence: 75 },
  ]);

  assert.deepEqual(rows, [
    { title: "Hollow Knight", hours: 120.5, confidence: 92 },
    { title: "Stardew Valley", hours: 1234.25, confidence: 87 },
  ]);
});

test("supports minute durations and bare numeric columns when a playtime header is present", () => {
  assert.deepEqual(extractOcrGameRows([
    "Playtime",
    "Celeste 90 minutes",
    "Portal 2 12.5",
  ]), [
    { title: "Celeste", hours: 1.5, confidence: null },
    { title: "Portal 2", hours: 12.5, confidence: null },
  ]);
});

test("validates edits, skips blank rows, and combines duplicate titles", () => {
  assert.deepEqual(validateReviewRows([
    { title: "Hades", hours: "10" },
    { title: "", hours: "" },
    { title: "hades", hours: "2.5" },
  ]), {
    games: [{ title: "Hades", hours: 12.5 }],
    csvTotal: 12.5,
  });
});

test("keeps source-tagged hour contributions when review rows are edited or combined", () => {
  const result = validateReviewRows([
    { title: "A Game", hours: "6", sourceHours: [{ source: "Steam", hours: 2 }, { source: "Friend", hours: 2 }] },
    { title: "a game", hours: "3", sourceHours: [{ source: "Steam", hours: 3 }] },
  ]);
  assert.deepEqual(result.games, [{
    title: "A Game",
    hours: 9,
    sourceHours: [{ source: "Steam", hours: 6 }, { source: "Friend", hours: 3 }],
  }]);
  assert.equal(result.csvTotal, 9);
});

test("reports invalid or empty reviewed rows", () => {
  assert.throws(() => validateReviewRows([]), /at least one game/);
  assert.throws(() => validateReviewRows([{ title: "Game", hours: "" }]), /needs playtime/);
  assert.throws(() => validateReviewRows([{ title: "Game", hours: "-1" }]), /non-negative/);
  assert.throws(() => validateReviewRows([{ title: "Game", hours: "0" }]), /greater than zero/);
});
