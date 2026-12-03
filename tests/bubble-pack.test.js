import test from "node:test";
import assert from "node:assert/strict";
import { normalizeAspect, packBubbleScene, packCirclesInAspect } from "../js/bubble-pack.js";

function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Playtime-like radii: a few huge titles and a long tail of small ones. */
function sampleRadii(count, seed) {
  const random = createRandom(seed);
  const hours = Array.from({ length: count }, () => Math.pow(1 - random(), -0.8) * 5)
    .sort((left, right) => right - left);
  return hours.map((value) => Math.max(3, Math.sqrt(value / hours[0]) * 52));
}

function assertValidPacking(radii, packing) {
  assert.equal(packing.positions.length, radii.length);
  const epsilon = 1e-6;
  radii.forEach((radius, index) => {
    const { x, y } = packing.positions[index];
    assert.ok(x - radius >= -epsilon && x + radius <= packing.width + epsilon, `circle ${index} inside the box horizontally`);
    assert.ok(y - radius >= -epsilon && y + radius <= packing.height + epsilon, `circle ${index} inside the box vertically`);
    for (let other = index + 1; other < radii.length; other += 1) {
      const distance = Math.hypot(x - packing.positions[other].x, y - packing.positions[other].y);
      assert.ok(distance >= radius + radii[other] - epsilon, `circles ${index} and ${other} do not overlap`);
    }
  });
}

test("aspect ratios snap to a coarse grid and fall back to a square", () => {
  assert.equal(normalizeAspect(1.52), 1.5);
  assert.equal(normalizeAspect(1.58), 1.6);
  assert.equal(normalizeAspect(Number.NaN), 1);
  assert.equal(normalizeAspect(-2), 1);
  assert.equal(normalizeAspect(100), 5);
  assert.equal(normalizeAspect(0.001), 0.2);
});

test("an empty input packs to nothing and a single circle fills its box", () => {
  assert.deepEqual(packCirclesInAspect([], 1.5), { positions: [], width: 0, height: 0 });

  const wide = packCirclesInAspect([10], 2);
  assert.equal(wide.height, 20);
  assert.equal(wide.width, 40);
  assert.deepEqual(wide.positions, [{ x: 20, y: 10 }]);

  const tall = packCirclesInAspect([10], 0.5);
  assert.equal(tall.width, 20);
  assert.equal(tall.height, 40);
});

test("packings never overlap and stay inside a box with the requested aspect", () => {
  for (const count of [2, 3, 12, 40, 90]) {
    for (const aspect of [0.7, 1, 1.5, 2.5]) {
      const radii = sampleRadii(count, count * 31);
      const packing = packCirclesInAspect(radii, aspect);
      assert.ok(Math.abs(packing.width / packing.height - normalizeAspect(aspect)) < 1e-9);
      assertValidPacking(radii, packing);
    }
  }
});

test("packings are dense rather than a loose ring of circles", () => {
  const radii = sampleRadii(70, 5);
  const area = radii.reduce((sum, radius) => sum + Math.PI * radius * radius, 0);
  for (const aspect of [1, 1.5]) {
    const packing = packCirclesInAspect(radii, aspect);
    assert.ok(area / (packing.width * packing.height) > 0.68, `density at aspect ${aspect}`);
  }
});

test("packing is deterministic for the same radii and aspect", async () => {
  const radii = sampleRadii(50, 11);
  const first = packCirclesInAspect(radii, 1.5);
  // A separate module instance has its own cache, so this recomputes the packing from scratch.
  const fresh = await import("../js/bubble-pack.js?independent-run");
  const second = fresh.packCirclesInAspect([...radii], 1.52);
  assert.notEqual(first, second);
  assert.deepEqual(first.positions, second.positions);
});

test("identical circles are still packed without overlaps", () => {
  const radii = Array.from({ length: 30 }, () => 10);
  assertValidPacking(radii, packCirclesInAspect(radii, 1.5));
});

test("scenes share one box sized by the busiest dataset", () => {
  const busy = sampleRadii(60, 3);
  const sparse = busy.slice(0, 4);
  const scene = packBubbleScene([busy, sparse], 1.5);

  assert.ok(Math.abs(scene.width / scene.height - 1.5) < 1e-9);
  assert.equal(scene.height, Math.max(packCirclesInAspect(busy, 1.5).height, packCirclesInAspect(sparse, 1.5).height));
  [busy, sparse].forEach((radii, index) => {
    assertValidPacking(radii, {
      positions: scene.placements[index],
      width: scene.width,
      height: scene.height,
    });
  });
});
