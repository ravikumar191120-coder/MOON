export interface Vec2 {
  x: number;
  y: number;
}

export interface MoonShardGeometry {
  id: number;
  polygon: Vec2[];
  rayA: Vec2[];
  rayB: Vec2[];
  centroid: Vec2;
  driftDir: Vec2;
  driftDistance: number;
  driftRotation: number;
  returnStart: number;
  returnEnd: number;
}

export interface MoonFractureGeometry {
  epicenter: Vec2;
  shards: MoonShardGeometry[];
  seamPaths: Vec2[][];
  secondaryVeins: Vec2[][];
}

export interface ConstellationStar {
  x: number;
  y: number;
  mag: number;
}

export interface ConstellationDef {
  name: string;
  stars: ConstellationStar[];
  edges: [number, number][];
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function invLerp(a: number, b: number, v: number): number {
  if (a === b) return 0;
  return clamp((v - a) / (b - a), 0, 1);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function easeInCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * c;
}

export function easeOutCubic(t: number): number {
  const c = 1 - clamp(t, 0, 1);
  return 1 - c * c * c;
}

export function easeInOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function easeOutExpo(t: number): number {
  const c = clamp(t, 0, 1);
  return c === 1 ? 1 : 1 - Math.pow(2, -10 * c);
}

export function easeOutBack(t: number): number {
  const c = clamp(t, 0, 1);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

export function easeInOutSine(t: number): number {
  const c = clamp(t, 0, 1);
  return -(Math.cos(Math.PI * c) - 1) / 2;
}

/** Deterministic PRNG (Mulberry32) */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Smooth 2D value noise in [0, 1] */
export function valueNoise2D(x: number, y: number, seed = 1337): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;

  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);

  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);

  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

/** Multi-octave Fractal Brownian Motion in [0, 1] */
export function fbm2D(x: number, y: number, octaves = 5, seed = 1337): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, y * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return sum / norm;
}

/** Lemniscate of Bernoulli parametric point for the ∞ Infinity starfield */
export function lemniscatePoint(theta: number, rx: number, ry: number): Vec2 {
  const s = Math.sin(theta);
  const c = Math.cos(theta);
  const denom = 1 + s * s;
  return {
    x: (rx * c) / denom,
    y: (ry * s * c * 1.48) / denom,
  };
}

/**
 * Generates 8 non-overlapping, organic jagged polygonal lunar fragments
 * that cleanly partition the unit moon circle so reassembly seams match
 * the glowing molten-gold Kintsugi veins 1:1.
 */
export function generateMoonFractureGeometry(seed = 2008): MoonFractureGeometry {
  const rand = mulberry32(seed);
  const shardCount = 8;
  const epicenter: Vec2 = { x: 0.055, y: -0.045 };
  const outerRadius = 1.005;

  // 8 slightly irregular base angles around the circle
  const angles: number[] = [];
  const baseOffset = -Math.PI * 0.88;
  for (let i = 0; i < shardCount; i++) {
    const step = (Math.PI * 2) / shardCount;
    const jitter = (rand() - 0.5) * 0.24;
    angles.push(baseOffset + i * step + jitter);
  }

  // Build 8 jagged fracture rays from epicenter to exact lunar perimeter
  const seamPaths: Vec2[][] = [];
  for (let i = 0; i < shardCount; i++) {
    const angle = angles[i];
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);
    const perpX = -dirY;
    const perpY = dirX;
    const steps = 6;
    const path: Vec2[] = [{ ...epicenter }];
    let lateral = 0;

    for (let s = 1; s <= steps; s++) {
      const frac = s / steps;
      if (s < steps) {
        lateral = lateral * 0.45 + (rand() - 0.5) * 0.14 * Math.sin(frac * Math.PI);
        const dist = frac * outerRadius;
        const px = epicenter.x + dirX * dist + perpX * lateral;
        const py = epicenter.y + dirY * dist + perpY * lateral;
        path.push({ x: px, y: py });
      } else {
        // Snap final ray vertex right onto the exact circular perimeter
        const endAngle = Math.atan2(
          epicenter.y + dirY * outerRadius + perpY * lateral * 0.35,
          epicenter.x + dirX * outerRadius + perpX * lateral * 0.35
        );
        path.push({
          x: Math.cos(endAngle) * outerRadius,
          y: Math.sin(endAngle) * outerRadius,
        });
      }
    }
    seamPaths.push(path);
  }

  // Secondary delicate Kintsugi hairline branch veins inside shards
  const secondaryVeins: Vec2[][] = [];
  for (let i = 0; i < shardCount; i++) {
    const path = seamPaths[i];
    const branchStart = path[2 + (i % 2)];
    const nextAngle = angles[(i + 1) % shardCount];
    const midAngle = angles[i] + ((nextAngle - angles[i] + Math.PI * 2) % (Math.PI * 2)) * 0.48;
    const len = 0.28 + rand() * 0.2;
    const midPt = {
      x: branchStart.x + Math.cos(midAngle + 0.14) * len * 0.55,
      y: branchStart.y + Math.sin(midAngle + 0.14) * len * 0.55,
    };
    const endPt = {
      x: branchStart.x + Math.cos(midAngle - 0.08) * len,
      y: branchStart.y + Math.sin(midAngle - 0.08) * len,
    };
    secondaryVeins.push([branchStart, midPt, endPt]);
  }

  // Build the 8 closed shard polygons
  const returnOrder = [0, 4, 2, 6, 1, 5, 3, 7];
  const shards: MoonShardGeometry[] = [];

  for (let i = 0; i < shardCount; i++) {
    const rayA = seamPaths[i];
    const rayB = seamPaths[(i + 1) % shardCount];

    const endA = rayA[rayA.length - 1];
    const endB = rayB[rayB.length - 1];
    const angA = Math.atan2(endA.y, endA.x);
    let angB = Math.atan2(endB.y, endB.x);
    if (angB <= angA) angB += Math.PI * 2;

    const poly: Vec2[] = [];
    for (const pt of rayA) {
      poly.push({ ...pt });
    }

    // Smooth circular outer arc along exact moon rim
    const arcSteps = 12;
    for (let k = 1; k < arcSteps; k++) {
      const a = lerp(angA, angB, k / arcSteps);
      poly.push({
        x: Math.cos(a) * (outerRadius + 0.008),
        y: Math.sin(a) * (outerRadius + 0.008),
      });
    }

    // Walk back down rayB to epicenter
    for (let k = rayB.length - 1; k >= 1; k--) {
      poly.push({ ...rayB[k] });
    }

    // Compute centroid
    let cx = 0;
    let cy = 0;
    for (const p of poly) {
      cx += p.x;
      cy += p.y;
    }
    cx /= poly.length;
    cy /= poly.length;

    const len = Math.hypot(cx - epicenter.x, cy - epicenter.y) || 1;
    const driftDir = {
      x: (cx - epicenter.x) / len,
      y: (cy - epicenter.y) / len,
    };

    const orderIdx = returnOrder.indexOf(i);
    // Staggered Kintsugi return inside Phase 4 (27.6s -> 32.6s)
    const returnStart = 27.65 + orderIdx * 0.38;
    const returnEnd = returnStart + 2.05;

    shards.push({
      id: i,
      polygon: poly,
      rayA,
      rayB,
      centroid: { x: cx, y: cy },
      driftDir,
      driftDistance: 0.56 + rand() * 0.32,
      driftRotation: (i % 2 === 0 ? 1 : -1) * (0.24 + rand() * 0.36),
      returnStart,
      returnEnd,
    });
  }

  return {
    epicenter,
    shards,
    seamPaths,
    secondaryVeins,
  };
}

/**
 * Aquarius water-bearer twin-wave constellation (18 Feb 2008)
 * Normalized coordinates in [-1, 1] x [-0.55, 0.55]
 */
export const AQUARIUS_CONSTELLATION: ConstellationDef = {
  name: 'Aquarius',
  stars: [
    // Upper water wave
    { x: -0.92, y: -0.14, mag: 0.78 },
    { x: -0.56, y: -0.44, mag: 1.0 },
    { x: -0.2, y: -0.12, mag: 0.85 },
    { x: 0.16, y: -0.44, mag: 0.96 },
    { x: 0.52, y: -0.12, mag: 0.82 },
    { x: 0.88, y: -0.42, mag: 0.9 },
    // Lower water wave
    { x: -0.86, y: 0.34, mag: 0.76 },
    { x: -0.5, y: 0.04, mag: 0.92 },
    { x: -0.14, y: 0.36, mag: 0.84 },
    { x: 0.22, y: 0.05, mag: 0.95 },
    { x: 0.58, y: 0.36, mag: 0.82 },
    { x: 0.92, y: 0.06, mag: 0.88 },
  ],
  edges: [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5],
    [6, 7],
    [7, 8],
    [8, 9],
    [9, 10],
    [10, 11],
  ],
};

/**
 * Cancer zodiac glyph constellation (4 July 2008)
 * Graceful celestial twin-spiral crab-claw glyph (♋) in stars
 */
export const CANCER_CONSTELLATION: ConstellationDef = {
  name: 'Cancer',
  stars: [
    // Upper spiral orb & sweeping tail rightward
    { x: -0.62, y: -0.18, mag: 1.0 },
    { x: -0.44, y: -0.36, mag: 0.82 },
    { x: -0.24, y: -0.2, mag: 0.86 },
    { x: -0.44, y: -0.02, mag: 0.78 },
    { x: 0.08, y: -0.34, mag: 0.92 },
    { x: 0.44, y: -0.36, mag: 0.86 },
    { x: 0.78, y: -0.16, mag: 0.8 },
    // Lower spiral orb & sweeping tail leftward
    { x: 0.62, y: 0.18, mag: 1.0 },
    { x: 0.44, y: 0.36, mag: 0.82 },
    { x: 0.24, y: 0.2, mag: 0.86 },
    { x: 0.44, y: 0.02, mag: 0.78 },
    { x: -0.08, y: 0.34, mag: 0.92 },
    { x: -0.44, y: 0.36, mag: 0.86 },
    { x: -0.78, y: 0.16, mag: 0.8 },
  ],
  edges: [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
    [1, 4],
    [4, 5],
    [5, 6],
    [7, 8],
    [8, 9],
    [9, 10],
    [10, 7],
    [8, 11],
    [11, 12],
    [12, 13],
  ],
};
