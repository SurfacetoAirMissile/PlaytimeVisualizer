import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MINIMUM_CHART_FONT_SIZE } from "../js/charts.js";

const stylesheet = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

test("the chart typography floor is 12 CSS pixels", () => {
  assert.equal(MINIMUM_CHART_FONT_SIZE, 12);
});

test("CSS font sizes and shorthands do not set text below 12 pixels", () => {
  const undersizedDeclarations = [];
  const declarations = stylesheet.matchAll(/\b(font-size|font)\s*:\s*([^;{}]+);/g);

  for (const [, property, value] of declarations) {
    const size = property === "font-size"
      ? /^\s*(\d+(?:\.\d+)?)px(?:\s|\/|$)/i.exec(value)
      : /^\s*(?:(?:normal|italic|oblique|bold|bolder|lighter|[1-9]\d{2})\s+)*(\d+(?:\.\d+)?)px(?=\/|\s|$)/i.exec(value);
    if (size && Number(size[1]) < 12) undersizedDeclarations.push(`${property}: ${value.trim()}`);
  }

  assert.deepEqual(undersizedDeclarations, []);
});
