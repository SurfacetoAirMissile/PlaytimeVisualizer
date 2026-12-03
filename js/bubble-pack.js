// Packs fixed-size circles into the smallest box of a given aspect ratio.
//
// The solver treats the box as fixed and the circle scale as the unknown. It grows the circles, relaxing
// overlaps after every step, and bisects on the scale. Every candidate is certified by measuring the
// largest uniform scale its positions really support, so a result never overlaps even when relaxation
// stops early.

const MIN_ASPECT = 0.2;
const MAX_ASPECT = 5;
const ASPECT_STEP = 0.05;
const TOLERANCE = 0.002;
const MAX_STEPS = 40;
const STALL_WINDOW = 60;
const STALL_PROGRESS = 0.0005;
const GRAVITY_STRENGTH = 0.001;
const MIN_SETTLE_SCALE = 0.97;
const CACHE_LIMIT = 64;
const HEX_DENSITY = Math.PI / Math.sqrt(12);
const packCache = new Map();

/** Snap an aspect ratio (width / height) to a coarse grid so near-identical panels share one packing. */
export function normalizeAspect(aspect) {
  const value = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const clamped = Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, value));
  return Number((Math.round(clamped / ASPECT_STEP) * ASPECT_STEP).toFixed(2));
}

/**
 * Pack circles with the given radii into a tight box whose width / height is the aspect ratio.
 * Returns centers in input order, with the box spanning [0, width] x [0, height] at the input scale.
 */
export function packCirclesInAspect(radii, aspect = 1) {
  const ratio = normalizeAspect(aspect);
  if (radii.length === 0) return { positions: [], width: 0, height: 0 };

  const key = `${ratio}|${radii.map((radius) => radius.toFixed(4)).join(",")}`;
  const cached = packCache.get(key);
  if (cached) return cached;

  const packing = computePacking(radii, ratio);
  packCache.set(key, packing);
  if (packCache.size > CACHE_LIMIT) packCache.delete(packCache.keys().next().value);
  return packing;
}

/**
 * Pack several datasets into one shared box. Radii keep their absolute size, so the box is the largest
 * one any dataset needs and the smaller datasets are centered inside it.
 */
export function packBubbleScene(radiiSets, aspect) {
  const ratio = normalizeAspect(aspect);
  const packings = radiiSets.map((radii) => packCirclesInAspect(radii, ratio));
  const height = packings.reduce((max, packing) => Math.max(max, packing.height), 0);
  const width = height * ratio;
  return {
    width,
    height,
    placements: packings.map((packing) => packing.positions.map(({ x, y }) => ({
      x: x + (width - packing.width) / 2,
      y: y + (height - packing.height) / 2,
    }))),
  };
}

function computePacking(radii, ratio) {
  if (radii.length === 1) {
    const diameter = radii[0] * 2;
    const height = Math.max(diameter, diameter / ratio);
    const width = height * ratio;
    return { positions: [{ x: width / 2, y: height / 2 }], width, height };
  }

  const attempts = radii.length <= 40 ? 6 : radii.length <= 100 ? 3 : radii.length <= 250 ? 2 : 1;
  let best = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const candidate = packAttempt(radii, ratio, 0x9e3779b1 + attempt * 7919);
    const packing = settleBubblePacking(radii, fitToAspect(radii, candidate.x, candidate.y, ratio));
    if (!best || packing.height < best.height) best = packing;
  }
  return best;
}

function packAttempt(radii, ratio, seed) {
  const n = radii.length;
  const area = radii.reduce((sum, radius) => sum + Math.PI * radius * radius, 0);
  const largest = Math.max(...radii);
  const height = Math.sqrt(area / (0.6 * ratio));
  const width = height * ratio;
  const maxScale = Math.min(
    Math.min(width, height) / (2 * largest),
    Math.sqrt(HEX_DENSITY * width * height / area),
  );

  const random = createRandom(seed);
  const state = {
    n,
    r: Float64Array.from(radii),
    x: new Float64Array(n),
    y: new Float64Array(n),
    width,
    height,
    order: Int32Array.from({ length: n }, (_, index) => index),
    left: new Float64Array(n),
  };
  for (let index = 0; index < n; index += 1) {
    state.x[index] = random() * width;
    state.y[index] = random() * height;
  }

  const sweeps = Math.round(Math.min(1000, Math.max(300, 400000 / n)));
  const best = { scale: 0, x: new Float64Array(n), y: new Float64Array(n) };
  let low = 0;
  let high = Infinity;
  let target = maxScale * 0.5;

  for (let step = 0; step < MAX_STEPS; step += 1) {
    const achieved = relax(state, target, sweeps);
    if (achieved > best.scale) {
      best.scale = achieved;
      best.x.set(state.x);
      best.y.set(state.y);
    }

    if (achieved >= target * (1 - TOLERANCE)) low = Math.max(low, achieved);
    else high = target;

    if (high === Infinity) {
      if (low >= maxScale * (1 - TOLERANCE)) break;
      target = Math.min(maxScale, low * 1.25);
    } else {
      if (high <= low * (1 + TOLERANCE * 1.5)) break;
      target = (low + high) / 2;
    }
  }

  if (!(best.scale > 0)) return rowLayout(radii);
  const inverse = 1 / best.scale;
  return { x: best.x.map((value) => value * inverse), y: best.y.map((value) => value * inverse) };
}

/** Always-valid fallback: circles side by side. */
function rowLayout(radii) {
  const x = new Float64Array(radii.length);
  const y = new Float64Array(radii.length);
  let cursor = 0;
  radii.forEach((radius, index) => {
    x[index] = cursor + radius;
    y[index] = 0;
    cursor += radius * 2;
  });
  return { x, y };
}

/** Push overlapping circles apart at the target scale. Returns the largest scale the result supports. */
function relax(state, target, maxSweeps) {
  let checkpoint = -Infinity;
  for (let sweep = 0; sweep < maxSweeps; sweep += 1) {
    const worst = relaxSweep(state, target);
    if (worst >= target * (1 - TOLERANCE * 2)) {
      const certified = certifiedScale(state, target);
      if (certified >= target * (1 - TOLERANCE)) return certified;
    }
    // Overlaps that stop shrinking mean this scale is jammed; give up instead of spending the whole budget.
    if (sweep % STALL_WINDOW === STALL_WINDOW - 1) {
      if (worst < checkpoint + target * STALL_PROGRESS) break;
      checkpoint = worst;
    }
  }
  return certifiedScale(state, target);
}

function sortByLeftEdge(state, scale) {
  const { n, x, r, order, left } = state;
  for (let index = 0; index < n; index += 1) left[index] = x[index] - r[index] * scale;
  for (let index = 1; index < n; index += 1) {
    const item = order[index];
    const key = left[item];
    let cursor = index - 1;
    while (cursor >= 0 && left[order[cursor]] > key) {
      order[cursor + 1] = order[cursor];
      cursor -= 1;
    }
    order[cursor + 1] = item;
  }
}

function relaxSweep(state, scale) {
  sortByLeftEdge(state, scale);
  const { n, r, x, y, order, left, width, height } = state;
  let worst = Infinity;

  for (let a = 0; a < n; a += 1) {
    const i = order[a];
    for (let b = a + 1; b < n; b += 1) {
      const j = order[b];
      if (left[j] >= x[i] + r[i] * scale) break;
      const dx = x[j] - x[i];
      const dy = y[j] - y[i];
      const reach = (r[i] + r[j]) * scale;
      const distanceSquared = dx * dx + dy * dy;
      if (distanceSquared >= reach * reach) continue;

      const distance = Math.sqrt(distanceSquared);
      worst = Math.min(worst, distance / (r[i] + r[j]));
      const nx = distance > 1e-9 ? dx / distance : 1;
      const ny = distance > 1e-9 ? dy / distance : 0;
      const overlap = reach - distance;
      // Larger circles are heavier, so small ones are the ones squeezed into the gaps.
      const weightI = 1 / r[i];
      const weightJ = 1 / r[j];
      const share = overlap / (weightI + weightJ);
      x[i] -= nx * share * weightI;
      y[i] -= ny * share * weightI;
      x[j] += nx * share * weightJ;
      y[j] += ny * share * weightJ;
    }
  }

  for (let index = 0; index < n; index += 1) {
    const radius = r[index] * scale;
    worst = Math.min(
      worst,
      x[index] / r[index] < scale ? x[index] / r[index] : Infinity,
      (width - x[index]) / r[index] < scale ? (width - x[index]) / r[index] : Infinity,
      y[index] / r[index] < scale ? y[index] / r[index] : Infinity,
      (height - y[index]) / r[index] < scale ? (height - y[index]) / r[index] : Infinity,
    );
    x[index] = Math.min(width - radius, Math.max(radius, x[index]));
    y[index] = Math.min(height - radius, Math.max(radius, y[index]));
  }
  return worst;
}

/** The largest uniform scale at which the current centers have no overlaps and stay inside the box. */
function certifiedScale(state, scale) {
  const limit = scale * 1.05;
  sortByLeftEdge(state, limit);
  const { n, r, x, y, order, left, width, height } = state;
  let certified = limit;

  for (let a = 0; a < n; a += 1) {
    const i = order[a];
    certified = Math.min(
      certified,
      x[i] / r[i],
      (width - x[i]) / r[i],
      y[i] / r[i],
      (height - y[i]) / r[i],
    );
    for (let b = a + 1; b < n; b += 1) {
      const j = order[b];
      if (left[j] >= x[i] + r[i] * limit) break;
      const distance = Math.hypot(x[j] - x[i], y[j] - y[i]);
      certified = Math.min(certified, distance / (r[i] + r[j]));
    }
  }
  return Math.max(0, certified);
}

/** Trim the box to the circles and grow it just enough to match the aspect ratio. */
function fitToAspect(radii, xs, ys, ratio) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  radii.forEach((radius, index) => {
    minX = Math.min(minX, xs[index] - radius);
    maxX = Math.max(maxX, xs[index] + radius);
    minY = Math.min(minY, ys[index] - radius);
    maxY = Math.max(maxY, ys[index] + radius);
  });

  const contentWidth = maxX - minX;
  const contentHeight = maxY - minY;
  const height = Math.max(contentHeight, contentWidth / ratio);
  const width = height * ratio;
  const offsetX = (width - contentWidth) / 2 - minX;
  const offsetY = (height - contentHeight) / 2 - minY;
  return {
    positions: radii.map((_, index) => ({ x: xs[index] + offsetX, y: ys[index] + offsetY })),
    width,
    height,
  };
}

/** Settle a valid maximum-size packing under gentle gravity without changing its box or bubble scale. */
function settleBubblePacking(radii, packing) {
  if (radii.length < 2) return packing;
  const state = {
    n: radii.length,
    r: Float64Array.from(radii),
    x: Float64Array.from(packing.positions, ({ x }) => x),
    y: Float64Array.from(packing.positions, ({ y }) => y),
    width: packing.width,
    height: packing.height,
    order: Int32Array.from({ length: radii.length }, (_, index) => index),
    left: new Float64Array(radii.length),
  };
  const steps = Math.max(90, Math.min(300, Math.round(20000 / radii.length)));

  for (let step = 0; step < steps; step += 1) {
    const centerX = state.width / 2;
    const centerY = state.height / 2;
    for (let index = 0; index < state.n; index += 1) {
      state.x[index] += (centerX - state.x[index]) * GRAVITY_STRENGTH;
      state.y[index] += (centerY - state.y[index]) * GRAVITY_STRENGTH;
    }
    relaxSweep(state, 1);
  }

  // Finish with collision-only projections; gravity is removed here so the final layout can settle
  // without overlaps instead of being pushed into the next one on every pass.
  let supportedScale = 0;
  for (let sweep = 0; sweep < 300; sweep += 1) {
    relaxSweep(state, 1);
    if (sweep % 10 === 9) {
      supportedScale = certifiedScale(state, 1);
      if (supportedScale >= 1 - 1e-8) break;
    }
  }
  if (supportedScale === 0) supportedScale = certifiedScale(state, 1);
  // Keep the original valid layout if this local settle cannot preserve nearly all of the shared scale.
  if (supportedScale < MIN_SETTLE_SCALE) return packing;
  const boxScale = supportedScale < 1 ? 1 / supportedScale : 1;

  return {
    width: packing.width * boxScale,
    height: packing.height * boxScale,
    positions: radii.map((_, index) => ({ x: state.x[index] * boxScale, y: state.y[index] * boxScale })),
  };
}

function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
