import {
  clamp,
  easeInCubic,
  easeInOutCubic,
  easeInOutSine,
  easeOutBack,
  easeOutCubic,
  easeOutExpo,
  generateMoonFractureGeometry,
  invLerp,
  lerp,
  MoonFractureGeometry,
  mulberry32,
  smootherstep,
  smoothstep,
  Vec2,
} from './math';

export type PhaseName =
  | 'locked'
  | 'constellations'
  | 'orbit'
  | 'storm'
  | 'kintsugi'
  | 'eternal';

export interface MoonTransform {
  x: number; // Normalized offset from center (-0.5..0.5 of min/width)
  y: number; // Normalized offset from moon-center Y
  scale: number;
  opacity: number;
  glow: number;
}

export interface ShardFrameState {
  id: number;
  offsetX: number; // In moon radii
  offsetY: number; // In moon radii
  rotation: number; // Radians
  goldTetherProgress: number; // 0..1 tendril reaching from core to shard
  snapFlash: number; // 0..1 brief flash right when piece locks home
  seamGlow: number; // 0..1 molten gold seam intensity
}

export interface ScheduledMeteor {
  id: number;
  wave: 'storm' | 'shield';
  spawnTime: number;
  impactTime: number;
  angle: number; // Approach angle around moon
  speed: number;
  size: number;
  isComet: boolean;
}

export interface NebulaMood {
  indigo: number;
  teal: number;
  magenta: number;
  gold: number;
  crimson: number;
  brightness: number;
}

export type CaptionId =
  | 'none'
  | 'phase1_dual'
  | 'phase2_fusion'
  | 'phase3_storm'
  | 'phase4_kintsugi'
  | 'phase5_eternal';

export interface ChapterDefinition {
  id: 1 | 2 | 3 | 4 | 5;
  roman: string;
  label: string;
  startTime: number;
}

export const CHAPTER_DEFINITIONS: ChapterDefinition[] = [
  { id: 1, roman: 'I', label: 'Two Skies', startTime: 0.4 },
  { id: 2, roman: 'II', label: 'Gravity', startTime: 9.2 },
  { id: 3, roman: 'III', label: 'Fracture', startTime: 20.2 },
  { id: 4, roman: 'IV', label: 'Molten Gold', startTime: 27.1 },
  { id: 5, roman: 'V', label: 'Forever', startTime: 33.4 },
];

export interface ActTitleState {
  roman: string;
  title: string;
  opacity: number;
}

export interface TimelineSnapshot {
  t: number;
  phase: 0 | 1 | 2 | 3 | 4 | 5;
  phaseName: PhaseName;
  constellationProgress: number;
  constellationOpacity: number;
  gravityWaveIntensity: number;
  moon1: MoonTransform;
  moon2: MoonTransform;
  orbitHelixActive: boolean;
  orbitProgress: number;
  slowMoFactor: number;
  fusionFlash: number;
  shockwaveProgress: number;
  fullMoonVisible: boolean;
  fullMoonOpacity: number;
  fullMoonScale: number;
  fullMoonRadiance: number;
  stormIntensity: number;
  isShattered: boolean;
  shatterProgress: number;
  shards: ShardFrameState[];
  goldenCoreIntensity: number;
  kintsugiGlow: number;
  shieldProgress: number;
  shieldOpacity: number;
  infinityStarProgress: number;
  nebulaMood: NebulaMood;
  captionId: CaptionId;
  sandboxActive: boolean;
  // 10/10 Cinematic Upgrade Curves
  actTitle: ActTitleState | null;
  microWhisper: string | null;
  microWhisperOpacity: number;
  cameraZoom: number;
  letterboxProgress: number;
  diamondRingFlash: number;
  godRayIntensity: number;
  auroraIntensity: number;
}

export const TIMELINE_MARKERS = {
  PHASE1_END: 9.0,
  FUSION_TIME: 16.5,
  PHASE2_END: 20.0,
  SHATTER_TIME: 24.0,
  PHASE3_END: 27.0,
  PHASE4_END: 33.0,
  SANDBOX_START: 40.0,
} as const;

export const MOON_FRACTURE: MoonFractureGeometry = generateMoonFractureGeometry(2008);

/** Deterministic meteor schedules for Phase 3 storm and Phase 5 shield bloom */
export function buildMeteorSchedule(): ScheduledMeteor[] {
  const rand = mulberry32(18042008);
  const list: ScheduledMeteor[] = [];
  let id = 1;

  // Phase 3: 11 blazing meteors (20.3s -> 23.4s) + 1 colossal shattering comet at 24.0s
  const stormAngles = [
    -2.55, -0.58, 2.38, 0.42, -1.95, 1.05, -2.85, -0.22, 2.68, -1.32, 0.78,
  ];
  for (let i = 0; i < stormAngles.length; i++) {
    const impactTime = 20.45 + i * 0.275 + (rand() - 0.5) * 0.06;
    const travel = 0.72 + rand() * 0.24;
    list.push({
      id: id++,
      wave: 'storm',
      spawnTime: impactTime - travel,
      impactTime,
      angle: stormAngles[i] + (rand() - 0.5) * 0.18,
      speed: 1 / travel,
      size: 0.75 + rand() * 0.55,
      isComet: false,
    });
  }

  // Massive shattering comet arriving right at 24.0s from upper-left
  list.push({
    id: id++,
    wave: 'storm',
    spawnTime: 22.85,
    impactTime: TIMELINE_MARKERS.SHATTER_TIME,
    angle: -2.42,
    speed: 1 / 1.15,
    size: 2.35,
    isComet: true,
  });

  // Phase 5: Second wave of 10 meteors (34.4s -> 39.4s) dissolving on the golden shield
  const shieldAngles = [
    -2.6, -0.48, -1.85, -0.95, 2.55, 0.35, -2.25, -0.18, -1.42, 2.15,
  ];
  for (let i = 0; i < shieldAngles.length; i++) {
    const impactTime = 34.45 + i * 0.52;
    const travel = 0.92 + rand() * 0.2;
    list.push({
      id: id++,
      wave: 'shield',
      spawnTime: impactTime - travel,
      impactTime,
      angle: shieldAngles[i],
      speed: 1 / travel,
      size: 0.9 + rand() * 0.45,
      isComet: false,
    });
  }

  return list;
}

export const METEOR_SCHEDULE: ScheduledMeteor[] = buildMeteorSchedule();

/**
 * Pure deterministic evaluation of the entire 40-second cinematic timeline.
 * `t < 0` represents Phase 0 (The Lock Screen).
 */
export function evaluateTimeline(t: number, isPortrait = false): TimelineSnapshot {
  if (t < 0) {
    return {
      t,
      phase: 0,
      phaseName: 'locked',
      constellationProgress: 0,
      constellationOpacity: 0,
      gravityWaveIntensity: 0,
      moon1: { x: -0.28, y: 0, scale: 0.7, opacity: 0, glow: 0 },
      moon2: { x: 0.28, y: 0, scale: 0.7, opacity: 0, glow: 0 },
      orbitHelixActive: false,
      orbitProgress: 0,
      slowMoFactor: 1,
      fusionFlash: 0,
      shockwaveProgress: 0,
      fullMoonVisible: false,
      fullMoonOpacity: 0,
      fullMoonScale: 1,
      fullMoonRadiance: 0,
      stormIntensity: 0,
      isShattered: false,
      shatterProgress: 0,
      shards: MOON_FRACTURE.shards.map((s) => ({
        id: s.id,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
        goldTetherProgress: 0,
        snapFlash: 0,
        seamGlow: 0,
      })),
      goldenCoreIntensity: 0,
      kintsugiGlow: 0,
      shieldProgress: 0,
      shieldOpacity: 0,
      infinityStarProgress: 0,
      nebulaMood: {
        indigo: 1,
        teal: 0.75,
        magenta: 0.35,
        gold: 0.25,
        crimson: 0,
        brightness: 0.72,
      },
      captionId: 'none',
      sandboxActive: false,
      actTitle: null,
      microWhisper: null,
      microWhisperOpacity: 0,
      cameraZoom: 1,
      letterboxProgress: 0,
      diamondRingFlash: 0,
      godRayIntensity: 0,
      auroraIntensity: 0.55,
    };
  }

  // Determine phase
  let phase: 1 | 2 | 3 | 4 | 5 = 1;
  let phaseName: PhaseName = 'constellations';
  if (t < TIMELINE_MARKERS.PHASE1_END) {
    phase = 1;
    phaseName = 'constellations';
  } else if (t < TIMELINE_MARKERS.PHASE2_END) {
    phase = 2;
    phaseName = 'orbit';
  } else if (t < TIMELINE_MARKERS.PHASE3_END) {
    phase = 3;
    phaseName = 'storm';
  } else if (t < TIMELINE_MARKERS.PHASE4_END) {
    phase = 4;
    phaseName = 'kintsugi';
  } else {
    phase = 5;
    phaseName = 'eternal';
  }

  // Slow-motion cinematic beats:
  // 1) 0.5s slow-mo right before fusion (16.05s..16.55s)
  // 2) Dramatic slow-mo right after shatter (24.0s..25.6s)
  let slowMoFactor = 1.0;
  if (t >= 16.0 && t <= 16.65) {
    const center = 1 - Math.abs(t - 16.32) / 0.33;
    slowMoFactor = lerp(1, 0.22, smoothstep(0, 1, center));
  } else if (t >= 24.0 && t <= 26.2) {
    slowMoFactor = lerp(0.32, 0.85, smoothstep(24.0, 26.2, t));
  }

  // Phase 1: Constellation drawing (1.1s -> 6.2s), fade out by 9.8s
  const constellationProgress = smootherstep(1.1, 6.0, t);
  const constellationOpacity =
    smoothstep(0.6, 1.8, t) * (1 - smoothstep(8.4, 9.9, t));

  // Gravitational waves between the two moons (3.5s -> 15.8s)
  const gravityWaveIntensity =
    smoothstep(3.2, 5.2, t) * (1 - smoothstep(15.2, 16.3, t));

  // Two Moons kinematics (Phase 1 static breathing -> Phase 2 Fibonacci spiral orbit -> 16.5s fusion)
  const baseSpreadX = isPortrait ? 0.255 : 0.275;
  const baseYOffset = isPortrait ? -0.02 : 0.0;
  const moonFadeIn = easeOutCubic(invLerp(0.15, 2.2, t));

  let moon1: MoonTransform;
  let moon2: MoonTransform;
  let orbitProgress = 0;
  let orbitHelixActive = false;

  if (t < TIMELINE_MARKERS.PHASE1_END) {
    const float1 = Math.sin(t * 0.9) * 0.008;
    const float2 = Math.cos(t * 0.85 + 0.7) * 0.008;
    moon1 = {
      x: -baseSpreadX,
      y: baseYOffset + float1,
      scale: lerp(0.86, 1.0, moonFadeIn),
      opacity: moonFadeIn,
      glow: 0.7 + 0.15 * Math.sin(t * 1.4),
    };
    moon2 = {
      x: baseSpreadX,
      y: baseYOffset + float2,
      scale: lerp(0.86, 1.0, moonFadeIn),
      opacity: moonFadeIn,
      glow: 0.7 + 0.15 * Math.cos(t * 1.3),
    };
  } else if (t < TIMELINE_MARKERS.FUSION_TIME) {
    // Fibonacci / golden-ratio accelerating binary star spiral
    const rawP = invLerp(TIMELINE_MARKERS.PHASE1_END, TIMELINE_MARKERS.FUSION_TIME, t);
    orbitProgress = rawP;
    orbitHelixActive = true;

    // Apply brief 0.5s slow-motion dilation right before impact (rawP 0.90..1.0)
    const warpedP =
      rawP < 0.88
        ? rawP
        : 0.88 + smoothstep(0.88, 1.0, rawP) * 0.12;

    // Golden-ratio spiral radius decay: r(p) = R0 * (1 - p^1.38)
    const radiusFactor = Math.max(0, 1 - Math.pow(warpedP, 1.45));
    // Accelerating angular velocity (2.75 full half-turns = ~5.5*PI radians total)
    const phi = 1.61803398875;
    const totalAngle = Math.PI * (3.5 * phi); // ~5.66 * PI rad
    const angle = Math.pow(warpedP, 1.62) * totalAngle;

    const rx = baseSpreadX * radiusFactor;
    const ry = baseSpreadX * (isPortrait ? 0.58 : 0.44) * radiusFactor;

    const dx = -Math.cos(angle) * rx;
    const dy = -Math.sin(angle) * ry;

    const scaleBoost = lerp(1.0, 1.18, easeInCubic(warpedP));
    const glowBoost = lerp(0.85, 1.8, easeInCubic(warpedP));

    moon1 = {
      x: dx,
      y: baseYOffset + dy,
      scale: scaleBoost,
      opacity: 1,
      glow: glowBoost,
    };
    moon2 = {
      x: -dx,
      y: baseYOffset - dy,
      scale: scaleBoost,
      opacity: 1,
      glow: glowBoost,
    };
  } else {
    moon1 = { x: 0, y: baseYOffset, scale: 0.5, opacity: 0, glow: 0 };
    moon2 = { x: 0, y: baseYOffset, scale: 0.5, opacity: 0, glow: 0 };
    orbitProgress = 1;
  }

  // Supernova Fusion Flash & Shockwave at 16.5s
  const timeSinceFusion = t - TIMELINE_MARKERS.FUSION_TIME;
  let fusionFlash = 0;
  let shockwaveProgress = 0;
  if (timeSinceFusion >= -0.18 && timeSinceFusion < 2.8) {
    if (timeSinceFusion < 0) {
      fusionFlash = smoothstep(-0.18, 0, timeSinceFusion) * 0.7;
    } else {
      fusionFlash = Math.exp(-timeSinceFusion * 2.25);
    }
  }
  if (timeSinceFusion >= 0 && timeSinceFusion < 3.2) {
    shockwaveProgress = easeOutExpo(invLerp(0, 3.0, timeSinceFusion));
  }

  // Full Moon presence (16.5s+)
  const fullMoonVisible = t >= TIMELINE_MARKERS.FUSION_TIME;
  const fullMoonOpacity = fullMoonVisible
    ? smoothstep(TIMELINE_MARKERS.FUSION_TIME, TIMELINE_MARKERS.FUSION_TIME + 0.45, t)
    : 0;
  const fullMoonScale = fullMoonVisible
    ? lerp(0.82, 1.0, easeOutBack(invLerp(TIMELINE_MARKERS.FUSION_TIME, TIMELINE_MARKERS.FUSION_TIME + 0.9, t)))
    : 0;
  const fullMoonRadiance = fullMoonVisible
    ? lerp(1.0, 0.55, smoothstep(20.0, 23.8, t)) +
      smoothstep(27.5, 34.0, t) * 0.85
    : 0;

  // Phase 3: Cosmic Storm intensity (20.0s -> 27.0s)
  const stormIntensity =
    smoothstep(19.8, 21.1, t) * (1 - smoothstep(26.6, 28.4, t));

  // Shattering & 8-Fragment Kintsugi Dynamics (24.0s -> 33.0s)
  const isShattered = t >= TIMELINE_MARKERS.SHATTER_TIME && t < 32.9;
  const shatterExpand = easeOutExpo(invLerp(TIMELINE_MARKERS.SHATTER_TIME, 26.8, t));

  // Golden Core ignites at 27.0s and softens once seams are sealed at 33.4s
  const goldenCoreIntensity =
    smoothstep(26.9, 28.1, t) * (1 - smoothstep(32.2, 34.0, t));

  const shards: ShardFrameState[] = MOON_FRACTURE.shards.map((shard) => {
    if (t < TIMELINE_MARKERS.SHATTER_TIME) {
      return {
        id: shard.id,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
        goldTetherProgress: 0,
        snapFlash: 0,
        seamGlow: 0,
      };
    }

    // Float outward with subtle zero-gravity drift after 24s
    const floatBreath = Math.sin(t * 1.4 + shard.id * 1.1) * 0.04;
    const returnP = easeInOutCubic(invLerp(shard.returnStart, shard.returnEnd, t));
    const currentDist = shard.driftDistance * shatterExpand * (1 - returnP);

    // Liquid gold tether whips out from core starting 0.65s before shard pulls back
    const tetherOut = easeOutCubic(invLerp(shard.returnStart - 0.65, shard.returnStart + 0.15, t));
    const tetherFade = 1 - smoothstep(shard.returnEnd - 0.18, shard.returnEnd + 0.2, t);
    const goldTetherProgress = tetherOut * tetherFade;

    // Bright molten flash right when shard locks home
    const dtSnap = t - shard.returnEnd;
    const snapFlash =
      dtSnap >= -0.08 && dtSnap <= 0.75
        ? Math.exp(-Math.max(0, dtSnap) * 5.2) * smoothstep(-0.08, 0.02, dtSnap)
        : 0;

    const seamGlow = smoothstep(shard.returnEnd - 0.3, shard.returnEnd + 0.35, t);

    return {
      id: shard.id,
      offsetX: shard.driftDir.x * (currentDist + floatBreath * (1 - returnP)),
      offsetY: shard.driftDir.y * (currentDist + floatBreath * (1 - returnP)),
      rotation: shard.driftRotation * shatterExpand * (1 - returnP),
      goldTetherProgress,
      snapFlash,
      seamGlow,
    };
  });

  // Overall Kintsugi molten gold vein intensity (ramps as pieces snap back, stays radiant forever)
  const kintsugiGlow = clamp(
    smoothstep(29.0, 32.8, t) * (0.92 + 0.08 * Math.sin(t * 2.1)),
    0,
    1.15
  );

  // Phase 5: Hexagonal/Aurora Golden Forcefield Shield (33.0s+)
  const shieldProgress = easeOutExpo(invLerp(TIMELINE_MARKERS.PHASE4_END, 34.4, t));
  const shieldOpacity = smoothstep(TIMELINE_MARKERS.PHASE4_END, 34.2, t);

  // Background stars drift into ∞ Infinity Symbol behind the moon (33.2s -> 39.2s)
  const infinityStarProgress = easeInOutSine(invLerp(33.2, 39.0, t));

  // Nebula atmospheric palette shifts across chapters
  const fusionWarmth = smoothstep(16.2, 17.2, t) * (1 - smoothstep(19.8, 21.0, t));
  const eternalGold = smoothstep(27.5, 34.5, t);
  const nebulaMood: NebulaMood = {
    indigo: lerp(1.0, 0.55, stormIntensity),
    teal: lerp(0.85, 0.12, stormIntensity),
    magenta: lerp(0.45, 0.78, stormIntensity),
    gold: clamp(0.32 + fusionWarmth * 0.65 + eternalGold * 0.72 - stormIntensity * 0.25, 0.05, 1.15),
    crimson: stormIntensity,
    brightness: clamp(
      0.85 + fusionWarmth * 0.45 - stormIntensity * 0.28 + eternalGold * 0.28,
      0.45,
      1.45
    ),
  };

  // Poetic Caption Schedule (zero overlaps, breathing room between phrases)
  let captionId: CaptionId = 'none';
  if (t >= 1.2 && t < 8.8) {
    captionId = 'phase1_dual';
  } else if (t >= 17.0 && t < 19.95) {
    captionId = 'phase2_fusion';
  } else if (t >= 21.4 && t < 26.85) {
    captionId = 'phase3_storm';
  } else if (t >= 27.6 && t < 32.95) {
    captionId = 'phase4_kintsugi';
  } else if (t >= 34.6) {
    captionId = 'phase5_eternal';
  }

  // 10/10 Cinematic Upgrade Curves
  // 1) Fleeting Act Title Cards (brief whisper-clean titles at each chapter threshold)
  const actWindows: { start: number; end: number; roman: string; title: string }[] = [
    { start: 0.25, end: 2.55, roman: 'ACT I', title: 'Two Skies' },
    { start: 9.0, end: 11.4, roman: 'ACT II', title: 'Gravity' },
    { start: 20.0, end: 22.1, roman: 'ACT III', title: 'Fracture' },
    { start: 27.0, end: 29.2, roman: 'ACT IV', title: 'Molten Gold' },
    { start: 33.1, end: 35.6, roman: 'ACT V', title: 'Forever' },
  ];
  let actTitle: ActTitleState | null = null;
  for (const w of actWindows) {
    if (t >= w.start && t <= w.end) {
      const fadeIn = smoothstep(w.start, w.start + 0.55, t);
      const fadeOut = 1 - smoothstep(w.end - 0.65, w.end, t);
      const opacity = clamp(fadeIn * fadeOut, 0, 1);
      if (opacity > 0.01) {
        actTitle = { roman: w.roman, title: w.title, opacity };
      }
      break;
    }
  }

  // 2) Whisper-Short Lyrical Micro-Beats at emotional peaks
  const whisperWindows: { start: number; end: number; text: string }[] = [
    { start: 11.9, end: 15.6, text: 'Two orbits. One gravity.' },
    { start: 15.85, end: 16.95, text: 'One breath before eternity.' },
    { start: 24.45, end: 26.85, text: 'Still beating in the dark.' },
    { start: 31.3, end: 33.15, text: 'Sealed in liquid gold.' },
  ];
  let microWhisper: string | null = null;
  let microWhisperOpacity = 0;
  for (const mw of whisperWindows) {
    if (t >= mw.start && t <= mw.end) {
      const fi = smoothstep(mw.start, mw.start + 0.4, t);
      const fo = 1 - smoothstep(mw.end - 0.45, mw.end, t);
      const op = clamp(fi * fo, 0, 1);
      if (op > 0.01) {
        microWhisper = mw.text;
        microWhisperOpacity = op;
      }
      break;
    }
  }

  // 3) Dynamic Cinema Camera Choreography (dolly-in, fusion spring, shatter pullback, heartbeat micro-pulse)
  let cameraZoom = 1.0;
  if (t < TIMELINE_MARKERS.PHASE1_END) {
    cameraZoom = lerp(1.0, 1.03, easeInOutSine(invLerp(0, TIMELINE_MARKERS.PHASE1_END, t)));
  } else if (t < TIMELINE_MARKERS.FUSION_TIME) {
    cameraZoom = lerp(1.03, 1.135, easeInCubic(invLerp(TIMELINE_MARKERS.PHASE1_END, TIMELINE_MARKERS.FUSION_TIME, t)));
  } else if (t < TIMELINE_MARKERS.PHASE2_END) {
    cameraZoom = lerp(1.135, 1.02, easeOutExpo(invLerp(TIMELINE_MARKERS.FUSION_TIME, 18.6, t)));
  } else if (t < TIMELINE_MARKERS.SHATTER_TIME) {
    cameraZoom = lerp(1.02, 1.06, invLerp(TIMELINE_MARKERS.PHASE2_END, TIMELINE_MARKERS.SHATTER_TIME, t));
  } else if (t < TIMELINE_MARKERS.PHASE3_END) {
    const pullback = lerp(1.06, 0.945, easeOutExpo(invLerp(TIMELINE_MARKERS.SHATTER_TIME, 25.4, t)));
    // Rhythmic heartbeat camera micro-pulse synced to quiet broken drift
    const beatCycle = ((t - 24.35) % 0.92 + 0.92) % 0.92;
    const hb =
      t >= 24.35
        ? Math.exp(-beatCycle * 14) * 0.014 +
          (beatCycle > 0.22 ? Math.exp(-(beatCycle - 0.22) * 18) * 0.008 : 0)
        : 0;
    cameraZoom = pullback + hb;
  } else if (t < TIMELINE_MARKERS.PHASE4_END) {
    cameraZoom = lerp(0.945, 1.025, easeInOutCubic(invLerp(TIMELINE_MARKERS.PHASE3_END, TIMELINE_MARKERS.PHASE4_END, t)));
  } else {
    const settle = lerp(1.025, 1.0, easeOutCubic(invLerp(TIMELINE_MARKERS.PHASE4_END, 36.0, t)));
    cameraZoom = settle + Math.sin(t * 0.45) * 0.007;
  }

  // 4) Widescreen 2.39:1 Letterbox Aperture (glides in on start, retracts gracefully into boundless finale)
  const letterboxProgress =
    smoothstep(0.0, 1.15, t) * (1 - smoothstep(37.8, 39.8, t));

  // 5) Eclipse Diamond-Ring Flare right as the 93% & 4% rims kiss before supernova (16.15s..16.95s)
  const diamondRingFlash =
    t >= 16.1 && t <= 17.05
      ? smoothstep(16.1, 16.46, t) * (1 - smoothstep(16.52, 17.05, t))
      : 0;

  // 6) Volumetric Golden God-Rays radiating behind Full Moon, Kintsugi Core & Eternal Moon
  const fusionRays = smoothstep(16.45, 16.95, t) * (1 - smoothstep(19.6, 20.6, t)) * 0.85;
  const kintsugiRays = smoothstep(27.0, 29.0, t) * 0.78;
  const godRayIntensity = clamp(fusionRays + kintsugiRays, 0, 1);

  // 7) Aurora Borealis Curtain Intensity
  const auroraIntensity = clamp(
    0.62 +
      smoothstep(1.5, 6.0, t) * 0.18 +
      fusionWarmth * 0.25 +
      stormIntensity * 0.22 +
      eternalGold * 0.3,
    0.45,
    1.0
  );

  return {
    t,
    phase,
    phaseName,
    constellationProgress,
    constellationOpacity,
    gravityWaveIntensity,
    moon1,
    moon2,
    orbitHelixActive,
    orbitProgress,
    slowMoFactor,
    fusionFlash,
    shockwaveProgress,
    fullMoonVisible,
    fullMoonOpacity,
    fullMoonScale,
    fullMoonRadiance,
    stormIntensity,
    isShattered,
    shatterProgress: shatterExpand,
    shards,
    goldenCoreIntensity,
    kintsugiGlow,
    shieldProgress,
    shieldOpacity,
    infinityStarProgress,
    nebulaMood,
    captionId,
    sandboxActive: t >= TIMELINE_MARKERS.SANDBOX_START,
    actTitle,
    microWhisper,
    microWhisperOpacity,
    cameraZoom,
    letterboxProgress,
    diamondRingFlash,
    godRayIntensity,
    auroraIntensity,
  };
}
