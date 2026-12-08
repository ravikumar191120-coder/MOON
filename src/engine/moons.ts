import { clamp, fbm2D, lerp, mulberry32, smoothstep } from './math';
import { MOON_FRACTURE } from './timeline';

export interface LunarTextures {
  size: number;
  moon93: HTMLCanvasElement;
  moon04: HTMLCanvasElement;
  fullMoon: HTMLCanvasElement;
  kintsugiVeins: HTMLCanvasElement;
}

interface Crater3D {
  x: number;
  y: number;
  z: number;
  r: number;
  depth: number;
  rimHeight: number;
}

function generateCraters(seed = 20080704): Crater3D[] {
  const rand = mulberry32(seed);
  const craters: Crater3D[] = [];
  const count = 58;
  for (let i = 0; i < count; i++) {
    // Distribute mostly on the front hemisphere (z > -0.15)
    const u = rand() * 2 - 1;
    const theta = rand() * Math.PI * 2;
    const z = Math.max(-0.1, rand() * 1.1 - 0.08);
    const xyR = Math.sqrt(Math.max(0, 1 - z * z));
    const x = Math.cos(theta) * xyR;
    const y = Math.sin(theta) * xyR;
    // Power-law size distribution (few large basins, many crisp medium/small craters)
    const sizeRoll = Math.pow(rand(), 2.3);
    const r = 0.04 + sizeRoll * 0.19;
    craters.push({
      x,
      y,
      z: Math.sqrt(Math.max(0.01, 1 - x * x - y * y)) * (u > -0.85 ? 1 : 0.7),
      r,
      depth: 0.18 + rand() * 0.22,
      rimHeight: 0.14 + rand() * 0.18,
    });
  }
  return craters;
}

interface SphereRenderOptions {
  size: number;
  sunDir: [number, number, number];
  earthshineStrength: number;
  earthshineTint: [number, number, number];
  litTint: [number, number, number];
  rimTint: [number, number, number];
  rimStrength: number;
  terminatorSoftness: number;
  craters: Crater3D[];
}

/**
 * Per-pixel 3D spherical volumetric lunar renderer:
 * Renders multi-octave basaltic maria, bump-mapped 3D impact craters,
 * Lommel-Seeliger phase illumination, realistic bluish Earthshine on the unlit
 * hemisphere, and atmospheric Fresnel rim-lighting onto an offscreen canvas.
 */
function bakeVolumetricMoon(opts: SphereRenderOptions): HTMLCanvasElement {
  const { size, craters } = opts;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const half = size * 0.5;
  const radiusPx = size * 0.46; // Leave 4% breathing margin for anti-aliased limb glow

  // Normalize sun vector
  const sunLen = Math.hypot(opts.sunDir[0], opts.sunDir[1], opts.sunDir[2]) || 1;
  const lx = opts.sunDir[0] / sunLen;
  const ly = opts.sunDir[1] / sunLen;
  const lz = opts.sunDir[2] / sunLen;

  for (let py = 0; py < size; py++) {
    const nyRaw = (py - half) / radiusPx;
    const ny2 = nyRaw * nyRaw;
    for (let px = 0; px < size; px++) {
      const nxRaw = (px - half) / radiusPx;
      const dist2 = nxRaw * nxRaw + ny2;
      if (dist2 > 1.04) continue;

      const dist = Math.sqrt(dist2);
      const edgeAlpha = 1 - smoothstep(0.985, 1.012, dist);
      if (edgeAlpha <= 0.001) continue;

      const nx = nxRaw / Math.max(1, dist);
      const ny = nyRaw / Math.max(1, dist);
      const nz = Math.sqrt(Math.max(0.0001, 1 - Math.min(0.9999, dist2)));

      // Spherical texture coordinates with slight 3D foreshortening
      const u = Math.atan2(nx, nz) * 1.45;
      const v = Math.asin(clamp(ny, -1, 1)) * 1.45;

      // Multi-octave lunar surface: dark basaltic maria + bright highlands + micro-regolith
      const mariaNoise = fbm2D(u * 1.35 + 3.1, v * 1.35 - 1.7, 4, 2008);
      const detailNoise = fbm2D(u * 5.2 - 2.4, v * 5.2 + 4.3, 4, 9304);
      const microNoise = fbm2D(u * 14.0 + 7.1, v * 14.0 + 1.9, 2, 704);

      const mariaMask = smoothstep(0.37, 0.63, mariaNoise);
      let albedo = lerp(0.5, 0.95, mariaMask);
      albedo *= 0.88 + detailNoise * 0.22 + (microNoise - 0.5) * 0.1;

      // Evaluate 3D impact craters for photorealistic soft relief lighting & subtle ejecta
      let bumpX = (detailNoise - 0.5) * 0.16;
      let bumpY = (microNoise - 0.5) * 0.14;
      let ejecta = 0;

      for (let i = 0; i < craters.length; i++) {
        const c = craters[i];
        const dx = nx - c.x;
        const dy = ny - c.y;
        const dz = nz - c.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        const r2 = c.r * c.r;
        if (d2 < r2 * 1.85) {
          const d = Math.sqrt(d2) / c.r;
          if (d < 1.0) {
            const slope = d * c.depth * (1 - d * 0.42);
            bumpX -= (dx / c.r) * slope * 0.82;
            bumpY -= (dy / c.r) * slope * 0.82;
            albedo *= lerp(0.9, 1.0, d);
          } else if (d < 1.35) {
            const rimT = 1 - (d - 1.0) / 0.35;
            const rimSlope = rimT * rimT * c.rimHeight;
            bumpX += (dx / c.r) * rimSlope * 0.78;
            bumpY += (dy / c.r) * rimSlope * 0.78;
            ejecta += rimT * 0.11;
          }
        }
      }

      albedo = clamp(albedo + ejecta, 0.32, 1.06);

      // Perturbed normal for crisp photographic relief lighting
      let pnx = nx + bumpX;
      let pny = ny + bumpY;
      let pnz = nz;
      const plen = Math.hypot(pnx, pny, pnz) || 1;
      pnx /= plen;
      pny /= plen;
      pnz /= plen;

      // True sphere dot & perturbed bump dot
      const rawDot = nx * lx + ny * ly + nz * lz;
      const bumpDot = pnx * lx + pny * ly + pnz * lz;

      // Soft lunar terminator transition + Lommel-Seeliger diffuse response
      const phaseMask = smoothstep(-opts.terminatorSoftness, opts.terminatorSoftness * 1.65, rawDot);
      const diffuse = Math.pow(clamp(bumpDot, 0, 1), 0.7) * phaseMask;
      // Subtle spherical limb shading so sphere reads unmistakably 3D
      const limbDepth = 0.78 + 0.22 * Math.pow(nz, 0.42);

      const litFactor = diffuse * limbDepth * albedo;

      // Atmospheric Fresnel rim-lighting
      const fresnel = Math.pow(1 - nz, 2.5);
      const litRim = fresnel * smoothstep(-0.18, 0.38, rawDot) * opts.rimStrength;
      const darkRim = fresnel * (1 - phaseMask) * opts.earthshineStrength * 0.76;

      // Earthshine on the unlit portion (realistic faint bluish-grey glow showing full sphere)
      const earthshine =
        (1 - phaseMask * 0.86) *
        opts.earthshineStrength *
        (0.58 + 0.52 * albedo) *
        (0.76 + 0.24 * nz);

      const r =
        litFactor * opts.litTint[0] +
        earthshine * opts.earthshineTint[0] +
        litRim * opts.rimTint[0] +
        darkRim * opts.earthshineTint[0] * 1.35;
      const g =
        litFactor * opts.litTint[1] +
        earthshine * opts.earthshineTint[1] +
        litRim * opts.rimTint[1] +
        darkRim * opts.earthshineTint[1] * 1.35;
      const b =
        litFactor * opts.litTint[2] +
        earthshine * opts.earthshineTint[2] +
        litRim * opts.rimTint[2] +
        darkRim * opts.earthshineTint[2] * 1.45;

      const idx = (py * size + px) * 4;
      data[idx] = clamp(Math.round(r * 255), 0, 255);
      data[idx + 1] = clamp(Math.round(g * 255), 0, 255);
      data[idx + 2] = clamp(Math.round(b * 255), 0, 255);
      data[idx + 3] = clamp(Math.round(edgeAlpha * 255), 0, 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Bakes the glowing molten-gold Kintsugi veins layer aligned 1:1
 * with the 8 fracture seams and secondary branches.
 */
function bakeKintsugiVeins(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const half = size * 0.5;
  const r = size * 0.46;

  ctx.save();
  // Clip strictly to lunar sphere silhouette
  ctx.beginPath();
  ctx.arc(half, half, r * 0.995, 0, Math.PI * 2);
  ctx.clip();

  const strokePaths = (
    paths: { x: number; y: number }[][],
    color: string,
    width: number,
    blur: number,
    shadowColor: string
  ) => {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.shadowBlur = blur;
    ctx.shadowColor = shadowColor;
    for (const path of paths) {
      if (path.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(half + path[0].x * r, half + path[0].y * r);
      for (let i = 1; i < path.length; i++) {
        ctx.lineTo(half + path[i].x * r, half + path[i].y * r);
      }
      ctx.stroke();
    }
    ctx.restore();
  };

  // Multi-layered delicate artisan molten gold lacquer veins
  strokePaths(MOON_FRACTURE.seamPaths, 'rgba(217, 119, 6, 0.56)', size * 0.019, 13, 'rgba(245, 158, 11, 0.9)');
  strokePaths(MOON_FRACTURE.secondaryVeins, 'rgba(217, 119, 6, 0.42)', size * 0.011, 8, 'rgba(245, 158, 11, 0.72)');

  strokePaths(MOON_FRACTURE.seamPaths, '#f59e0b', size * 0.0095, 5, 'rgba(251, 191, 36, 0.92)');
  strokePaths(MOON_FRACTURE.secondaryVeins, '#fbbf24', size * 0.0052, 4, 'rgba(251, 191, 36, 0.78)');

  strokePaths(MOON_FRACTURE.seamPaths, '#fef9c3', size * 0.0038, 2.5, '#ffffff');
  strokePaths(MOON_FRACTURE.secondaryVeins, '#fef3c7', size * 0.0022, 1.5, '#fef08a');

  // Delicate molten gold epicenter weld jewel
  const ex = half + MOON_FRACTURE.epicenter.x * r;
  const ey = half + MOON_FRACTURE.epicenter.y * r;
  const weld = ctx.createRadialGradient(ex, ey, 0, ex, ey, size * 0.052);
  weld.addColorStop(0, 'rgba(255, 252, 232, 0.96)');
  weld.addColorStop(0.32, 'rgba(251, 191, 36, 0.82)');
  weld.addColorStop(0.68, 'rgba(217, 119, 6, 0.28)');
  weld.addColorStop(1, 'rgba(217, 119, 6, 0)');
  ctx.fillStyle = weld;
  ctx.beginPath();
  ctx.arc(ex, ey, size * 0.052, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  return canvas;
}

/**
 * Generates all 3D volumetric lunar textures once at boot (~35ms total).
 */
export function createLunarTextures(size = 384): LunarTextures {
  const craters = generateCraters(20080704);

  // 18 Feb 2008 — 93% Waxing Gibbous (late winter silver-blue radiance)
  const moon93 = bakeVolumetricMoon({
    size,
    sunDir: [0.46, -0.1, 0.88],
    earthshineStrength: 0.22,
    earthshineTint: [0.3, 0.44, 0.68],
    litTint: [0.97, 0.99, 1.04],
    rimTint: [0.74, 0.88, 1.0],
    rimStrength: 0.46,
    terminatorSoftness: 0.14,
    craters,
  });

  // 4 July 2008 — 4% Waxing Crescent (razor-delicate luminous 4% golden-ivory sliver + poetic Earthshine)
  const moon04 = bakeVolumetricMoon({
    size,
    sunDir: [0.46, -0.05, -0.885],
    earthshineStrength: 0.34,
    earthshineTint: [0.34, 0.48, 0.72],
    litTint: [1.18, 1.04, 0.86],
    rimTint: [1.0, 0.88, 0.58],
    rimStrength: 1.05,
    terminatorSoftness: 0.052,
    craters,
  });

  // 100% Radiant Full Moon (luminous ivory-pearl with refined photographic crater relief)
  const fullMoon = bakeVolumetricMoon({
    size,
    sunDir: [0.16, -0.12, 0.98],
    earthshineStrength: 0.12,
    earthshineTint: [0.45, 0.55, 0.72],
    litTint: [1.04, 1.01, 0.96],
    rimTint: [1.0, 0.91, 0.72],
    rimStrength: 0.56,
    terminatorSoftness: 0.2,
    craters,
  });

  const kintsugiVeins = bakeKintsugiVeins(size);

  return {
    size,
    moon93,
    moon04,
    fullMoon,
    kintsugiVeins,
  };
}
