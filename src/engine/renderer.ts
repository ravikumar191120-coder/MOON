import { CelestialAudioEngine } from './audio';
import {
  AQUARIUS_CONSTELLATION,
  CANCER_CONSTELLATION,
  clamp,
  ConstellationDef,
  easeOutCubic,
  lemniscatePoint,
  lerp,
  mulberry32,
  smoothstep,
  Vec2,
} from './math';
import { createLunarTextures, LunarTextures } from './moons';
import {
  evaluateTimeline,
  METEOR_SCHEDULE,
  MOON_FRACTURE,
  ScheduledMeteor,
  TIMELINE_MARKERS,
  TimelineSnapshot,
} from './timeline';

interface Star {
  homeX: number;
  homeY: number;
  z: number;
  size: number;
  color: string;
  phase: number;
  twinkleSpeed: number;
  hasSpike: boolean;
  infinityIdx: number; // -1 if not part of ∞ symbol
}

interface AmbientFirefly {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  hue: 'gold' | 'silver';
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: 'stardust' | 'burst' | 'debris' | 'goldSpark' | 'orbitFirefly' | 'lantern' | 'heart';
  orbitAngle?: number;
  orbitRadius?: number;
  orbitSpeed?: number;
  wobblePhase?: number;
  rotation?: number;
  rotSpeed?: number;
}

interface ShieldRipple {
  x: number;
  y: number;
  angle: number;
  age: number;
  maxAge: number;
}

interface SandboxShootingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  hitAngle: number;
  trail: Vec2[];
  done: boolean;
}

interface MountainPeak {
  x: number;
  h: number;
}

interface PineTree {
  x: number;
  height: number;
  width: number;
  layer: 0 | 1;
}

interface WishLantern {
  x: number;
  y: number;
  vx: number;
  vy: number;
  text: string;
  age: number;
  maxAge: number;
  phase: number;
  size: number;
}

interface OceanRipple {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  maxRx: number;
}

export interface EngineTelemetry {
  phase: 0 | 1 | 2 | 3 | 4 | 5;
  phaseName: TimelineSnapshot['phaseName'];
  captionId: TimelineSnapshot['captionId'];
  t: number;
  progressFraction: number;
  sandboxActive: boolean;
  lanternCount: number;
  wishLanternCount: number;
  sandboxShotsFired: number;
  isPaused: boolean;
  actTitle: TimelineSnapshot['actTitle'];
  microWhisper: string | null;
  microWhisperOpacity: number;
  letterboxProgress: number;
  moon1Screen: Vec2;
  moon2Screen: Vec2;
  moonRadius: number;
}

export class CosmicEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private audio: CelestialAudioEngine;
  private onTelemetry: (telemetry: EngineTelemetry) => void;

  private width = 1440;
  private height = 900;
  private dpr = 1;
  private isPortrait = false;
  private reducedMotion = false;

  private textures: LunarTextures;
  private nebulaLayers: HTMLCanvasElement[] = [];
  private milkyWaySprite!: HTMLCanvasElement;
  private hexShieldSprite!: HTMLCanvasElement;
  private glowSprites!: {
    gold: HTMLCanvasElement;
    silver: HTMLCanvasElement;
    white: HTMLCanvasElement;
    pink: HTMLCanvasElement;
    amber: HTMLCanvasElement;
  };
  private stars: Star[] = [];
  private ambientFireflies: AmbientFirefly[] = [];
  private particles: Particle[] = [];
  private shieldRipples: ShieldRipple[] = [];
  private sandboxStars: SandboxShootingStar[] = [];
  private wishLanterns: WishLantern[] = [];
  private oceanRipples: OceanRipple[] = [];
  private helixTrail1: Vec2[] = [];
  private helixTrail2: Vec2[] = [];

  private farMountains: MountainPeak[] = [];
  private nearMountains: MountainPeak[] = [];
  private pineTrees: PineTree[] = [];

  // Runtime state
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private elapsedWall = 0;
  private timelineT = -1; // < 0 means Phase 0 Lock Screen
  private isRunningTimeline = false;
  private isPaused = false;
  private holdProgress = 0;

  // Trigger deduplication across timeline
  private triggeredEvents = new Set<string>();
  private firedMeteors = new Set<number>();
  private snappedShards = new Set<number>();

  // Camera parallax & juice
  private targetPointerX = 0;
  private targetPointerY = 0;
  private camX = 0;
  private camY = 0;
  private shakeIntensity = 0;
  private chromaticAberration = 0;
  private lastCursorSpawn = 0;
  private lastOceanRippleSpawn = 0;

  // Counters for testing/telemetry
  private sandboxShotsFired = 0;
  private lastTelemetryPush = 0;
  private lastPhaseEmitted = '';
  private lastCaptionEmitted = '';
  private lastActTitleEmitted = '';
  private lastWhisperEmitted = '';
  private lastPausedEmitted = false;
  private lastWishCountEmitted = 0;

  private isSoftwareGpu = false;

  private static detectSoftwareGpu(): boolean {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
      if (!gl) return true;
      const dbg = (gl as WebGLRenderingContext).getExtension('WEBGL_debug_renderer_info');
      if (!dbg) return false;
      const renderer = String((gl as WebGLRenderingContext).getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      return /swiftshader|llvmpipe|software|mesa offscreen|angle.*swiftshader/i.test(renderer);
    } catch {
      return false;
    }
  }

  constructor(
    canvas: HTMLCanvasElement,
    audio: CelestialAudioEngine,
    onTelemetry: (telemetry: EngineTelemetry) => void
  ) {
    this.canvas = canvas;
    this.isSoftwareGpu = CosmicEngine.detectSoftwareGpu();
    this.reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ctx = canvas.getContext('2d', {
      alpha: false,
      willReadFrequently: this.isSoftwareGpu,
    });
    if (!ctx) throw new Error('Could not acquire 2D canvas context');
    this.ctx = ctx;
    this.audio = audio;
    this.onTelemetry = onTelemetry;

    this.textures = createLunarTextures(384);
    this.bakeGlowSprites();
    this.bakeMilkyWayTexture();
    this.bakeHexShieldSprite();
    this.bakeNebulaLayers();
    this.initStarfield();
    this.initLandscape();
    this.resize();
  }

  private bakeHexShieldSprite(): void {
    const size = 420;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    if (!g) {
      this.hexShieldSprite = c;
      return;
    }

    const half = size * 0.5;
    const r = size * 0.48;

    g.save();
    g.beginPath();
    g.arc(half, half, r, 0, Math.PI * 2);
    g.clip();

    // Soft aurora Fresnel dome fill
    const dome = g.createRadialGradient(half, half, r * 0.62, half, half, r);
    dome.addColorStop(0, 'rgba(251, 191, 36, 0)');
    dome.addColorStop(0.7, 'rgba(251, 191, 36, 0.04)');
    dome.addColorStop(0.92, 'rgba(253, 224, 130, 0.18)');
    dome.addColorStop(1, 'rgba(254, 249, 195, 0.45)');
    g.fillStyle = dome;
    g.fillRect(0, 0, size, size);

    // Pre-baked anti-aliased hexagonal geodesic lattice
    const hexR = 24;
    const hexW = hexR * Math.sqrt(3);
    const hexH = hexR * 1.5;
    const cols = Math.ceil((r * 2) / hexW) + 2;
    const rows = Math.ceil((r * 2) / hexH) + 2;

    g.lineWidth = 1.05;
    for (let row = -rows; row <= rows; row++) {
      for (let col = -cols; col <= cols; col++) {
        const hx = half + col * hexW + (row % 2 !== 0 ? hexW * 0.5 : 0);
        const hy = half + row * hexH;
        const d = Math.hypot(hx - half, hy - half) / r;
        if (d > 1.12 || d < 0.44) continue;
        const edgeWeight = smoothstep(0.44, 0.96, d);
        const cellAlpha = clamp(edgeWeight * 0.32, 0.02, 0.42);
        g.strokeStyle = `rgba(253, 224, 130, ${cellAlpha})`;
        g.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (Math.PI / 3) * k + Math.PI / 6;
          const vx = hx + Math.cos(a) * (hexR - 1);
          const vy = hy + Math.sin(a) * (hexR - 1);
          if (k === 0) g.moveTo(vx, vy);
          else g.lineTo(vx, vy);
        }
        g.closePath();
        g.stroke();
      }
    }

    // Fine golden perimeter ring
    g.strokeStyle = 'rgba(254, 243, 199, 0.52)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(half, half, r - 1, 0, Math.PI * 2);
    g.stroke();

    g.restore();
    this.hexShieldSprite = c;
  }

  private bakeGlowSprites(): void {
    const makeGlow = (core: string, mid: string, outer: string): HTMLCanvasElement => {
      const s = 64;
      const c = document.createElement('canvas');
      c.width = s;
      c.height = s;
      const g = c.getContext('2d')!;
      const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      grad.addColorStop(0, core);
      grad.addColorStop(0.32, mid);
      grad.addColorStop(0.7, outer);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
      return c;
    };

    this.glowSprites = {
      gold: makeGlow('#ffffff', 'rgba(254, 240, 138, 0.9)', 'rgba(245, 158, 11, 0.28)'),
      silver: makeGlow('#ffffff', 'rgba(224, 242, 254, 0.88)', 'rgba(147, 197, 253, 0.26)'),
      white: makeGlow('#ffffff', 'rgba(255, 255, 255, 0.85)', 'rgba(226, 232, 240, 0.2)'),
      pink: makeGlow('#ffffff', 'rgba(251, 207, 232, 0.85)', 'rgba(244, 114, 182, 0.22)'),
      amber: makeGlow('#fffbeb', 'rgba(251, 191, 36, 0.85)', 'rgba(217, 119, 6, 0.25)'),
    };
  }

  /** Pre-bakes a sweeping diagonal Milky Way star-dust band once at boot */
  private bakeMilkyWayTexture(): void {
    const w = 384;
    const h = 256;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (!g) {
      this.milkyWaySprite = c;
      return;
    }

    const rand = mulberry32(20080718);
    g.save();
    g.translate(w * 0.5, h * 0.5);
    g.rotate(-0.34);

    // Soft layered galactic dust clouds along diagonal band
    for (let i = 0; i < 34; i++) {
      const lx = (rand() - 0.5) * w * 1.15;
      const ly = (rand() - 0.5) * h * 0.26;
      const rx = 28 + rand() * 58;
      const grad = g.createRadialGradient(lx, ly, 2, lx, ly, rx);
      const isWarm = rand() > 0.58;
      grad.addColorStop(
        0,
        isWarm ? 'rgba(226, 205, 178, 0.14)' : 'rgba(148, 182, 255, 0.15)'
      );
      grad.addColorStop(
        0.5,
        isWarm ? 'rgba(124, 96, 152, 0.06)' : 'rgba(64, 92, 168, 0.07)'
      );
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(lx, ly, rx, 0, Math.PI * 2);
      g.fill();
    }

    // Fine distant star-dust speckles concentrated along the galactic ridge
    for (let i = 0; i < 240; i++) {
      const sx = (rand() - 0.5) * w * 1.15;
      const spread = (rand() + rand() - 1) * h * 0.22;
      const r = 0.35 + rand() * 0.9;
      g.fillStyle =
        rand() > 0.35
          ? `rgba(224, 238, 255, ${0.14 + rand() * 0.32})`
          : `rgba(254, 236, 198, ${0.14 + rand() * 0.28})`;
      g.beginPath();
      g.arc(sx, spread, r, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    this.milkyWaySprite = c;
  }

  private yieldTimerId: number | null = null;

  public start(): void {
    if (this.rafId !== null || this.yieldTimerId !== null) return;
    this.lastFrameMs = performance.now();
    const loop = (now: number) => {
      this.rafId = null;
      const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameMs) / 1000));
      this.lastFrameMs = now;
      this.update(rawDt);
      this.render();
      if (this.isSoftwareGpu) {
        this.yieldTimerId = window.setTimeout(() => {
          this.yieldTimerId = null;
          this.rafId = requestAnimationFrame(loop);
        }, 100);
      } else {
        this.rafId = requestAnimationFrame(loop);
      }
    };
    this.rafId = requestAnimationFrame(loop);
  }

  public stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.yieldTimerId !== null) {
      clearTimeout(this.yieldTimerId);
      this.yieldTimerId = null;
    }
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(320, rect.width || window.innerWidth);
    this.height = Math.max(480, rect.height || window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.isPortrait = this.height > this.width * 1.05;

    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  public setHoldProgress(progress: number): void {
    this.holdProgress = clamp(progress, 0, 1);
    this.audio.updateHoldShimmer(this.holdProgress);
  }

  public unlockAndPlay(startAtSeconds = 0): void {
    this.holdProgress = 0;
    this.isRunningTimeline = true;
    this.timelineT = Math.max(0, startAtSeconds);
    this.triggeredEvents.clear();
    this.firedMeteors.clear();
    this.snappedShards.clear();
    this.particles = [];
    this.shieldRipples = [];
    this.sandboxStars = [];
    this.helixTrail1 = [];
    this.helixTrail2 = [];
    this.shakeIntensity = 0;
    this.chromaticAberration = 0;

    // Pre-mark past one-shot events when jumping via query param ?t=
    if (startAtSeconds > 0) {
      if (startAtSeconds >= TIMELINE_MARKERS.FUSION_TIME) {
        this.triggeredEvents.add('fusion');
      }
      if (startAtSeconds >= 27.0) {
        this.triggeredEvents.add('kintsugi_swell');
      }
      for (const m of METEOR_SCHEDULE) {
        if (m.impactTime < startAtSeconds) {
          this.firedMeteors.add(m.id);
        }
      }
      for (const s of MOON_FRACTURE.shards) {
        if (s.returnEnd < startAtSeconds) {
          this.snappedShards.add(s.id);
        }
      }
      // Seed peaceful lanterns & orbiting fireflies when jumping straight to Phase 5
      if (startAtSeconds >= 36.0) {
        const center = this.getMoonCenter();
        const r = this.getBaseMoonRadius();
        const seedCount = this.isSoftwareGpu ? 4 : 6;
        for (let i = 0; i < seedCount; i++) {
          const ang = (i / seedCount) * Math.PI * 2 + 0.3;
          this.spawnShieldBloom(
            center.x + Math.cos(ang) * r * 1.62,
            center.y + Math.sin(ang) * r * 1.62,
            ang,
            true
          );
        }
      }
    } else {
      this.audio.playUniverseBloom();
    }

    this.pushTelemetry(true);
  }

  public replay(): void {
    this.isPaused = false;
    this.audio.init();
    this.unlockAndPlay(0);
  }

  public seekTo(seconds: number): void {
    const safeSec = clamp(seconds, 0, 41.5);
    const keepWishes = this.wishLanterns;
    this.unlockAndPlay(safeSec);
    this.wishLanterns = keepWishes;
    this.pushTelemetry(true);
  }

  public setPaused(paused: boolean): void {
    this.isPaused = paused;
    this.pushTelemetry(true);
  }

  public togglePaused(): boolean {
    this.isPaused = !this.isPaused;
    this.pushTelemetry(true);
    return this.isPaused;
  }

  /** Hit-tests the radiant Kintsugi Moon Core in Phase 5 to open the Secret Keepsake Note */
  public isPointInsideKintsugiMoon(clientX: number, clientY: number): boolean {
    if (!this.isRunningTimeline || this.timelineT < TIMELINE_MARKERS.PHASE4_END) {
      return false;
    }
    const center = this.getMoonCenter();
    const moonX = center.x + this.camX * 0.35;
    const moonY = center.y + this.camY * 0.35;
    const moonR = this.getBaseMoonRadius() * 1.24;
    return Math.hypot(clientX - moonX, clientY - moonY) <= moonR;
  }

  /** Releases a personalized glowing Wish Lantern rising serenely from the ocean horizon */
  public launchWishLantern(rawText: string): boolean {
    const text = rawText.trim().slice(0, 48);
    if (!text) return false;

    const startX = this.width * (0.24 + Math.random() * 0.52);
    const startY = this.height * 0.84;
    this.wishLanterns.push({
      x: startX,
      y: startY,
      vx: (Math.random() - 0.5) * 14,
      vy: -26 - Math.random() * 12,
      text,
      age: 0,
      maxAge: 24,
      phase: Math.random() * Math.PI * 2,
      size: 13.5 + Math.random() * 3.5,
    });

    // Spawn warm golden ascent sparks around the newly released lantern
    for (let i = 0; i < 14; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 25 + Math.random() * 75;
      this.particles.push({
        x: startX,
        y: startY,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 20,
        life: 0,
        maxLife: 1.1 + Math.random() * 0.7,
        size: 1.4 + Math.random() * 1.9,
        color: '#fde68a',
        kind: 'goldSpark',
      });
    }

    this.audio.init();
    this.audio.playWishLanternChime();
    this.pushTelemetry(true);
    return true;
  }

  public handlePointerMove(clientX: number, clientY: number): void {
    const nx = (clientX / this.width - 0.5) * 2;
    const ny = (clientY / this.height - 0.5) * 2;
    this.targetPointerX = clamp(nx, -1, 1);
    this.targetPointerY = clamp(ny, -1, 1);

    const now = performance.now();
    const horizonY = this.height * 0.87;

    // Gliding across the mirror ocean triggers soft elliptical moonlight ripples & delicate harp notes
    if (clientY >= horizonY - 4 && now - this.lastOceanRippleSpawn > 190) {
      this.lastOceanRippleSpawn = now;
      this.oceanRipples.push({
        x: clientX,
        y: clamp(clientY, horizonY + 4, this.height - 6),
        age: 0,
        maxAge: 1.75,
        maxRx: 52 + Math.random() * 34,
      });
      if (this.oceanRipples.length > 14) this.oceanRipples.shift();
      this.audio.playOceanRippleChime(clamp(clientX / this.width, 0, 1));
    }

    if (now - this.lastCursorSpawn > 24 && this.particles.length < 520) {
      this.lastCursorSpawn = now;
      for (let i = 0; i < 2; i++) {
        this.particles.push({
          x: clientX + (Math.random() - 0.5) * 8,
          y: clientY + (Math.random() - 0.5) * 8,
          vx: (Math.random() - 0.5) * 24,
          vy: -10 - Math.random() * 24,
          life: 0,
          maxLife: 0.75 + Math.random() * 0.65,
          size: 1.2 + Math.random() * 2.1,
          color: Math.random() > 0.35 ? '#fcd34d' : '#fef3c7',
          kind: 'stardust',
        });
      }
    }
  }

  /** Interactive Sandbox Ending: tap anywhere to launch a harmless shooting star at the golden shield */
  public launchSandboxStar(clientX: number, clientY: number): boolean {
    if (!this.isRunningTimeline || this.timelineT < TIMELINE_MARKERS.SANDBOX_START) {
      return false;
    }

    const center = this.getMoonCenter();
    const shieldR = this.getBaseMoonRadius() * 1.62;
    let dx = clientX - center.x;
    let dy = clientY - center.y;
    const dist = Math.hypot(dx, dy);

    // If user tapped inside the shield, originate the shooting star from the outer sky edge in that direction
    let startX = clientX;
    let startY = clientY;
    if (dist < shieldR * 1.28) {
      const ang = dist < 5 ? -Math.PI * 0.25 + (Math.random() - 0.5) * 1.6 : Math.atan2(dy, dx);
      const spawnDist = Math.max(this.width, this.height) * 0.45;
      startX = center.x + Math.cos(ang) * spawnDist;
      startY = center.y + Math.sin(ang) * spawnDist;
      dx = startX - center.x;
      dy = startY - center.y;
    }

    const hitAngle = Math.atan2(dy, dx);
    const targetX = center.x + Math.cos(hitAngle) * shieldR;
    const targetY = center.y + Math.sin(hitAngle) * shieldR;

    const toTargetX = targetX - startX;
    const toTargetY = targetY - startY;
    const travelDist = Math.hypot(toTargetX, toTargetY) || 1;
    const speed = Math.max(580, travelDist / 0.52);

    this.sandboxStars.push({
      x: startX,
      y: startY,
      vx: (toTargetX / travelDist) * speed,
      vy: (toTargetY / travelDist) * speed,
      targetX,
      targetY,
      hitAngle,
      trail: [{ x: startX, y: startY }],
      done: false,
    });

    this.sandboxShotsFired++;
    this.audio.init();
    this.pushTelemetry(true);
    return true;
  }

  private getMoonCenter(): Vec2 {
    return {
      x: this.width * 0.5,
      y: this.height * (this.isPortrait ? 0.41 : 0.43),
    };
  }

  private getBaseMoonRadius(): number {
    if (this.isPortrait) {
      return clamp(this.width * 0.175, 56, 84);
    }
    return clamp(Math.min(this.width, this.height) * 0.135, 76, 126);
  }

  private bakeNebulaLayers(): void {
    // 5 lush procedural cloud textures: deep indigo, midnight teal, soft magenta, celestial gold, crimson storm
    const palettes: [string, string, string][] = [
      ['rgba(36, 54, 148, 0.62)', 'rgba(18, 28, 86, 0.34)', 'rgba(5, 8, 22, 0)'],
      ['rgba(16, 108, 134, 0.52)', 'rgba(10, 56, 82, 0.26)', 'rgba(4, 10, 24, 0)'],
      ['rgba(146, 48, 142, 0.44)', 'rgba(78, 24, 104, 0.22)', 'rgba(6, 5, 18, 0)'],
      ['rgba(218, 152, 52, 0.42)', 'rgba(136, 82, 28, 0.18)', 'rgba(8, 6, 14, 0)'],
      ['rgba(182, 26, 66, 0.64)', 'rgba(102, 16, 56, 0.34)', 'rgba(12, 4, 14, 0)'],
    ];

    this.nebulaLayers = palettes.map((stops, idx) => {
      const size = 256;
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const g = c.getContext('2d');
      if (!g) return c;
      const rand = mulberry32(4100 + idx * 317);

      // Paint 16 overlapping soft drifting diagonal nebula wisps
      for (let i = 0; i < 16; i++) {
        const cx = size * (0.16 + rand() * 0.68);
        const cy = size * (0.16 + rand() * 0.68);
        const r = size * (0.18 + rand() * 0.28);
        const grad = g.createRadialGradient(cx, cy, r * 0.04, cx, cy, r);
        grad.addColorStop(0, stops[0]);
        grad.addColorStop(0.5, stops[1]);
        grad.addColorStop(1, stops[2]);
        g.fillStyle = grad;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.fill();
      }
      return c;
    });
  }

  private initStarfield(): void {
    const rand = mulberry32(20080218);
    // Planck blackbody stellar color palette
    const starColors = [
      '#c7e0ff', // O/B blue-white
      '#e4f0ff', // A blue-white
      '#ffffff', // A pure white
      '#fff7e6', // F warm white
      '#ffebd0', // G solar cream
      '#ffd4a3', // K soft amber
      '#e5d9ff', // subtle violet-white
    ];

    const totalStars = 380;
    const infinityStarCount = 96;
    this.stars = [];

    for (let i = 0; i < totalStars; i++) {
      const z = 0.16 + Math.pow(rand(), 1.35) * 0.84;
      const size = 0.55 + Math.pow(rand(), 2.6) * 2.15 * z;
      this.stars.push({
        homeX: rand(),
        homeY: rand() * 0.88, // Keep above ocean horizon
        z,
        size,
        color: starColors[Math.floor(rand() * starColors.length)],
        phase: rand() * Math.PI * 2,
        twinkleSpeed: 0.9 + rand() * 2.6,
        hasSpike: size > 1.85 && rand() > 0.35,
        infinityIdx: i < infinityStarCount ? i : -1,
      });
    }

    // 44 floating firefly-like ambient stardust particles
    this.ambientFireflies = [];
    for (let i = 0; i < 44; i++) {
      this.ambientFireflies.push({
        x: rand(),
        y: rand() * 0.86,
        vx: (rand() - 0.5) * 0.008,
        vy: -0.003 - rand() * 0.007,
        size: 1.0 + rand() * 1.9,
        phase: rand() * Math.PI * 2,
        hue: rand() > 0.42 ? 'gold' : 'silver',
      });
    }
  }

  private initLandscape(): void {
    const rand = mulberry32(9908);
    // Distant alpine ridge
    this.farMountains = [];
    const farCount = 26;
    for (let i = 0; i <= farCount; i++) {
      const x = i / farCount;
      // Dip slightly in the center so ocean moonlight reflection gleams cleanly!
      const edgeWeight = 0.45 + 0.55 * Math.pow(Math.abs(x - 0.5) * 2, 1.2);
      const ridge = (0.022 + rand() * 0.052) * edgeWeight;
      this.farMountains.push({ x, h: ridge });
    }

    // Foreground dark ridge on left and right flanks
    this.nearMountains = [];
    const nearCount = 34;
    for (let i = 0; i <= nearCount; i++) {
      const x = i / nearCount;
      const centerDip = smoothstep(0.14, 0.42, Math.abs(x - 0.5));
      const h = (0.008 + rand() * 0.036) * (0.28 + 0.72 * centerDip);
      this.nearMountains.push({ x, h });
    }

    // Distant pine tree silhouettes flanking the horizon
    this.pineTrees = [];
    for (let i = 0; i < 72; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const offset = 0.24 + Math.pow(rand(), 0.85) * 0.27;
      const x = 0.5 + side * offset;
      this.pineTrees.push({
        x: clamp(x, 0.005, 0.995),
        height: 11 + rand() * 24,
        width: 4.5 + rand() * 6.5,
        layer: rand() > 0.45 ? 1 : 0,
      });
    }
  }

  private update(dt: number): void {
    this.elapsedWall += dt;

    // Smooth camera parallax
    const parallaxSpan = this.isPortrait ? 14 : 26;
    this.camX = lerp(this.camX, this.targetPointerX * parallaxSpan, Math.min(1, dt * 4.5));
    this.camY = lerp(this.camY, this.targetPointerY * parallaxSpan * 0.7, Math.min(1, dt * 4.5));

    // Decay screen shake & chromatic aberration
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 26);
    this.chromaticAberration = Math.max(0, this.chromaticAberration - dt * 2.8);

    // Advance timeline (unless paused)
    if (this.isRunningTimeline && !this.isPaused) {
      this.timelineT += dt;
    }

    const snap = evaluateTimeline(this.timelineT, this.isPortrait);
    const center = this.getMoonCenter();
    const moonR = this.getBaseMoonRadius();

    // Audio music sequencer
    const inShatterHeartbeat =
      this.isRunningTimeline &&
      !this.isPaused &&
      this.timelineT >= TIMELINE_MARKERS.SHATTER_TIME + 0.35 &&
      this.timelineT < 27.0;
    this.audio.tickMusic(this.isPaused ? 0 : dt, this.timelineT, inShatterHeartbeat, snap.orbitProgress);

    // Phase 0 Lock Screen charging stardust
    if (this.timelineT < 0 && this.holdProgress > 0.02 && this.particles.length < 360) {
      const ang = this.elapsedWall * 5.2 + Math.random() * Math.PI * 2;
      const rad = 46 + (1 - this.holdProgress) * 32;
      this.particles.push({
        x: center.x + Math.cos(ang) * rad,
        y: center.y + Math.sin(ang) * rad,
        vx: -Math.cos(ang) * (40 + this.holdProgress * 80),
        vy: -Math.sin(ang) * (40 + this.holdProgress * 80),
        life: 0,
        maxLife: 0.65,
        size: 1.5 + Math.random() * 1.8,
        color: Math.random() > 0.4 ? '#fde68a' : '#c7e2ff',
        kind: 'stardust',
      });
    }

    // Phase 2: Binary orbit double-helix stardust trails
    if (snap.orbitHelixActive) {
      const m1 = this.moonTransformToScreen(snap.moon1, center);
      const m2 = this.moonTransformToScreen(snap.moon2, center);
      this.helixTrail1.push(m1);
      this.helixTrail2.push(m2);
      if (this.helixTrail1.length > 72) this.helixTrail1.shift();
      if (this.helixTrail2.length > 72) this.helixTrail2.shift();

      if (this.particles.length < 480) {
        for (let i = 0; i < 2; i++) {
          this.particles.push({
            x: m1.x + (Math.random() - 0.5) * 14,
            y: m1.y + (Math.random() - 0.5) * 14,
            vx: (Math.random() - 0.5) * 34,
            vy: (Math.random() - 0.5) * 34,
            life: 0,
            maxLife: 1.05 + Math.random() * 0.65,
            size: 1.2 + Math.random() * 2.2,
            color: '#c7e4ff',
            kind: 'stardust',
          });
          this.particles.push({
            x: m2.x + (Math.random() - 0.5) * 14,
            y: m2.y + (Math.random() - 0.5) * 14,
            vx: (Math.random() - 0.5) * 34,
            vy: (Math.random() - 0.5) * 34,
            life: 0,
            maxLife: 1.05 + Math.random() * 0.65,
            size: 1.2 + Math.random() * 2.2,
            color: '#fcd34d',
            kind: 'stardust',
          });
        }
      }
    } else if (this.helixTrail1.length > 0 && this.timelineT > TIMELINE_MARKERS.FUSION_TIME + 0.6) {
      this.helixTrail1.shift();
      this.helixTrail2.shift();
    }

    // Eclipse Diamond-Ring crystalline shimmer right before 16.5s fusion
    if (
      this.isRunningTimeline &&
      !this.isPaused &&
      this.timelineT >= 16.25 &&
      !this.triggeredEvents.has('diamond_ring')
    ) {
      this.triggeredEvents.add('diamond_ring');
      this.audio.playDiamondRingShimmer();
    }

    // Supernova Fusion Burst at 16.5s (220+ glowing particles + audio drop)
    if (
      this.isRunningTimeline &&
      !this.isPaused &&
      this.timelineT >= TIMELINE_MARKERS.FUSION_TIME &&
      !this.triggeredEvents.has('fusion')
    ) {
      this.triggeredEvents.add('fusion');
      this.audio.playFusionDrop();
      this.shakeIntensity = 12;
      this.spawnSupernovaBurst(center.x, center.y);
    }

    // Scheduled Meteor Impacts (Phase 3 Storm + Phase 5 Shield Transformation)
    if (this.isRunningTimeline) {
      for (const m of METEOR_SCHEDULE) {
        if (this.timelineT >= m.impactTime && !this.firedMeteors.has(m.id)) {
          this.firedMeteors.add(m.id);
          if (m.wave === 'storm') {
            this.handleStormImpact(m, center, moonR);
          } else {
            const shieldR = moonR * 1.62;
            const hitX = center.x + Math.cos(m.angle) * shieldR;
            const hitY = center.y + Math.sin(m.angle) * shieldR;
            this.spawnShieldBloom(hitX, hitY, m.angle, false);
          }
        }
      }
    }

    // Phase 4: Kintsugi Golden Core Reverse-Reverb Swell at 27.0s
    if (
      this.isRunningTimeline &&
      this.timelineT >= 27.0 &&
      !this.triggeredEvents.has('kintsugi_swell')
    ) {
      this.triggeredEvents.add('kintsugi_swell');
      this.audio.playKintsugiSwell();
    }

    // Phase 4: Magnetic Shard Snap Chimes & Golden Spark Bursts
    if (this.isRunningTimeline && this.timelineT >= 28.0 && this.timelineT <= 34.0) {
      for (const shard of MOON_FRACTURE.shards) {
        if (this.timelineT >= shard.returnEnd && !this.snappedShards.has(shard.id)) {
          this.snappedShards.add(shard.id);
          this.audio.playGoldSnap(shard.id);
          this.shakeIntensity = Math.max(this.shakeIntensity, 4.5);
          this.spawnGoldSnapSparks(
            center.x + shard.centroid.x * moonR * 0.55,
            center.y + shard.centroid.y * moonR * 0.55
          );
        }
      }
    }

    // Update sandbox shooting stars
    const shieldR = moonR * 1.62;
    for (const s of this.sandboxStars) {
      if (s.done) continue;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.trail.push({ x: s.x, y: s.y });
      if (s.trail.length > 18) s.trail.shift();

      const distToCenter = Math.hypot(s.x - center.x, s.y - center.y);
      if (distToCenter <= shieldR + 6) {
        s.done = true;
        const hitAng = Math.atan2(s.y - center.y, s.x - center.x);
        this.spawnShieldBloom(
          center.x + Math.cos(hitAng) * shieldR,
          center.y + Math.sin(hitAng) * shieldR,
          hitAng,
          false
        );
      }
    }
    this.sandboxStars = this.sandboxStars.filter((s) => !s.done);

    // Update ambient fireflies
    for (const f of this.ambientFireflies) {
      f.x += f.vx * dt + Math.sin(this.elapsedWall * 0.6 + f.phase) * 0.002 * dt;
      f.y += f.vy * dt;
      if (f.y < -0.02) {
        f.y = 0.86;
        f.x = Math.random();
      }
      if (f.x < -0.02) f.x = 1.02;
      if (f.x > 1.02) f.x = -0.02;
    }

    // Update shield ripples
    for (const r of this.shieldRipples) {
      r.age += dt;
    }
    this.shieldRipples = this.shieldRipples.filter((r) => r.age < r.maxAge);

    // Update interactive ocean ripples
    for (const r of this.oceanRipples) {
      r.age += dt;
    }
    this.oceanRipples = this.oceanRipples.filter((r) => r.age < r.maxAge);

    // Update personalized Wish Lanterns
    for (const wl of this.wishLanterns) {
      wl.age += dt;
      wl.x += (wl.vx + Math.sin(this.elapsedWall * 0.9 + wl.phase) * 14) * dt;
      wl.y += wl.vy * dt;
      wl.vx *= 0.992;
    }
    this.wishLanterns = this.wishLanterns.filter((wl) => wl.age < wl.maxAge && wl.y > -80);

    // Update all dynamic particles
    const nextParticles: Particle[] = [];
    for (const p of this.particles) {
      p.life += dt;
      if (p.life >= p.maxLife) continue;

      if (p.kind === 'orbitFirefly' && p.orbitAngle !== undefined && p.orbitRadius !== undefined) {
        p.orbitAngle += (p.orbitSpeed || 0.7) * dt;
        const wobble = Math.sin(this.elapsedWall * 2.4 + (p.wobblePhase || 0)) * 12;
        p.x = center.x + Math.cos(p.orbitAngle) * (p.orbitRadius + wobble);
        p.y = center.y + Math.sin(p.orbitAngle) * (p.orbitRadius * 0.86 + wobble * 0.6);
      } else if (p.kind === 'lantern') {
        p.x += (p.vx + Math.sin(this.elapsedWall * 1.4 + (p.wobblePhase || 0)) * 14) * dt;
        p.y += p.vy * dt;
        p.vx *= 0.988;
      } else if (p.kind === 'heart') {
        p.x += (p.vx + Math.sin(this.elapsedWall * 2.1 + (p.wobblePhase || 0)) * 18) * dt;
        p.y += p.vy * dt;
        p.vx *= 0.96;
      } else if (p.kind === 'burst' || p.kind === 'goldSpark') {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= Math.pow(0.28, dt);
        p.vy *= Math.pow(0.28, dt);
      } else if (p.kind === 'debris') {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 45 * dt;
        p.rotation = (p.rotation || 0) + (p.rotSpeed || 0) * dt;
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.96;
        p.vy *= 0.96;
      }

      nextParticles.push(p);
    }
    this.particles = nextParticles;
    this.pushTelemetry(false, snap);
  }

  private lastSandboxEmitted = false;
  private lastShotsEmitted = 0;
  private lastLanternEmitted = 0;

  private pushTelemetry(force: boolean, existingSnap?: TimelineSnapshot): void {
    const snap = existingSnap || evaluateTimeline(this.timelineT, this.isPortrait);
    const lanternCount = this.particles.reduce(
      (acc, p) => acc + (p.kind === 'lantern' ? 1 : 0),
      0
    );
    const wishLanternCount = this.wishLanterns.length;
    const actKey = snap.actTitle ? `${snap.actTitle.roman}:${snap.actTitle.title}` : '';
    const whisperKey = snap.microWhisper || '';

    const now = performance.now();
    const periodicTick =
      this.isRunningTimeline &&
      !this.isPaused &&
      this.timelineT <= TIMELINE_MARKERS.SANDBOX_START + 0.5 &&
      now - this.lastTelemetryPush >= (this.isSoftwareGpu ? 420 : 180);

    const changed =
      snap.phaseName !== this.lastPhaseEmitted ||
      snap.captionId !== this.lastCaptionEmitted ||
      snap.sandboxActive !== this.lastSandboxEmitted ||
      this.sandboxShotsFired !== this.lastShotsEmitted ||
      lanternCount !== this.lastLanternEmitted ||
      wishLanternCount !== this.lastWishCountEmitted ||
      actKey !== this.lastActTitleEmitted ||
      whisperKey !== this.lastWhisperEmitted ||
      this.isPaused !== this.lastPausedEmitted;

    if (!force && !changed && !periodicTick) {
      return;
    }

    this.lastTelemetryPush = now;
    this.lastPhaseEmitted = snap.phaseName;
    this.lastCaptionEmitted = snap.captionId;
    this.lastSandboxEmitted = snap.sandboxActive;
    this.lastShotsEmitted = this.sandboxShotsFired;
    this.lastLanternEmitted = lanternCount;
    this.lastWishCountEmitted = wishLanternCount;
    this.lastActTitleEmitted = actKey;
    this.lastWhisperEmitted = whisperKey;
    this.lastPausedEmitted = this.isPaused;

    const center = this.getMoonCenter();
    this.onTelemetry({
      phase: snap.phase,
      phaseName: snap.phaseName,
      captionId: snap.captionId,
      t: Math.max(0, this.timelineT),
      progressFraction: clamp(Math.max(0, this.timelineT) / TIMELINE_MARKERS.SANDBOX_START, 0, 1),
      sandboxActive: snap.sandboxActive,
      lanternCount,
      wishLanternCount,
      sandboxShotsFired: this.sandboxShotsFired,
      isPaused: this.isPaused,
      actTitle: snap.actTitle,
      microWhisper: snap.microWhisper,
      microWhisperOpacity: snap.microWhisperOpacity,
      letterboxProgress: snap.letterboxProgress,
      moon1Screen: this.moonTransformToScreen(snap.moon1, center),
      moon2Screen: this.moonTransformToScreen(snap.moon2, center),
      moonRadius: this.getBaseMoonRadius(),
    });
  }

  private spawnSupernovaBurst(cx: number, cy: number): void {
    const count = 230;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const speed = 70 + Math.pow(Math.random(), 0.72) * 520;
      const roll = Math.random();
      const color =
        roll > 0.62 ? '#fef3c7' : roll > 0.3 ? '#fbbf24' : '#bfdbfe';
      this.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        life: 0,
        maxLife: 1.5 + Math.random() * 1.9,
        size: 1.2 + Math.random() * 2.8,
        color,
        kind: 'burst',
      });
    }
  }

  private handleStormImpact(m: ScheduledMeteor, center: Vec2, moonR: number): void {
    const hitX = center.x + Math.cos(m.angle) * moonR * 0.85;
    const hitY = center.y + Math.sin(m.angle) * moonR * 0.85;

    this.audio.playMeteorImpact(m.isComet);
    this.shakeIntensity = m.isComet ? 24 : 9 + m.size * 4;
    this.chromaticAberration = m.isComet ? 1.55 : 0.72;

    const debrisCount = m.isComet ? 68 : 20;
    for (let i = 0; i < debrisCount; i++) {
      const spread = m.angle + Math.PI + (Math.random() - 0.5) * (m.isComet ? Math.PI * 2 : 1.7);
      const speed = (m.isComet ? 95 : 70) + Math.random() * (m.isComet ? 320 : 210);
      this.particles.push({
        x: hitX,
        y: hitY,
        vx: Math.cos(spread) * speed,
        vy: Math.sin(spread) * speed,
        life: 0,
        maxLife: (m.isComet ? 1.8 : 0.95) + Math.random() * 0.8,
        size: m.isComet ? 2 + Math.random() * 4.5 : 1.5 + Math.random() * 2.8,
        color: Math.random() > 0.35 ? '#fb923c' : '#e2e8f0',
        kind: 'debris',
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 7,
      });
    }
  }

  private spawnGoldSnapSparks(x: number, y: number): void {
    for (let i = 0; i < 24; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * 195;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0,
        maxLife: 0.75 + Math.random() * 0.85,
        size: 1.4 + Math.random() * 2.4,
        color: Math.random() > 0.35 ? '#fde047' : '#f59e0b',
        kind: 'goldSpark',
      });
    }
  }

  /** Transforms a meteor or user shooting star striking the Golden Shield into fireflies, floating sky lanterns & heart starlight */
  private spawnShieldBloom(hitX: number, hitY: number, hitAngle: number, silent: boolean): void {
    if (!silent) {
      this.audio.playShieldChime();
      this.shieldRipples.push({
        x: hitX,
        y: hitY,
        angle: hitAngle,
        age: 0,
        maxAge: 1.45,
      });
    }

    const moonR = this.getBaseMoonRadius();

    // 1) Orbiting golden fireflies
    const fireflyCount = 12;
    for (let i = 0; i < fireflyCount; i++) {
      const dir = Math.random() > 0.5 ? 1 : -1;
      this.particles.push({
        x: hitX,
        y: hitY,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 8.5 + Math.random() * 6.5,
        size: 1.6 + Math.random() * 2.1,
        color: Math.random() > 0.3 ? '#fde68a' : '#fbbf24',
        kind: 'orbitFirefly',
        orbitAngle: hitAngle + (Math.random() - 0.5) * 0.65,
        orbitRadius: moonR * (1.58 + Math.random() * 0.75),
        orbitSpeed: dir * (0.28 + Math.random() * 0.42),
        wobblePhase: Math.random() * Math.PI * 2,
      });
    }

    // 2) Floating warm sky lanterns drifting serenely upward
    const lanternCount = 3;
    for (let i = 0; i < lanternCount; i++) {
      this.particles.push({
        x: hitX + (Math.random() - 0.5) * 24,
        y: hitY + (Math.random() - 0.5) * 18,
        vx: Math.cos(hitAngle) * (24 + Math.random() * 28) + (Math.random() - 0.5) * 22,
        vy: -28 - Math.random() * 34,
        life: 0,
        maxLife: 9.0 + Math.random() * 5.0,
        size: 6.5 + Math.random() * 3.8,
        color: '#fbbf24',
        kind: 'lantern',
        wobblePhase: Math.random() * Math.PI * 2,
      });
    }

    // 3) Soft heart-shaped starlight motes
    const heartCount = 4;
    for (let i = 0; i < heartCount; i++) {
      const spread = hitAngle + (Math.random() - 0.5) * 1.4;
      this.particles.push({
        x: hitX,
        y: hitY,
        vx: Math.cos(spread) * (32 + Math.random() * 48),
        vy: Math.sin(spread) * 24 - 22 - Math.random() * 28,
        life: 0,
        maxLife: 3.4 + Math.random() * 2.2,
        size: 4.5 + Math.random() * 3.0,
        color: Math.random() > 0.4 ? '#fde68a' : '#fbcfe8',
        kind: 'heart',
        wobblePhase: Math.random() * Math.PI * 2,
      });
    }

    // 4) Soft golden sparkle scatter
    for (let i = 0; i < 16; i++) {
      const ang = hitAngle + (Math.random() - 0.5) * 2.1;
      const spd = 40 + Math.random() * 140;
      this.particles.push({
        x: hitX,
        y: hitY,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0,
        maxLife: 1.0 + Math.random() * 0.9,
        size: 1.2 + Math.random() * 1.8,
        color: '#fef9c3',
        kind: 'goldSpark',
      });
    }
  }

  private moonTransformToScreen(m: { x: number; y: number }, center: Vec2): Vec2 {
    const spanX = this.width;
    const spanY = this.height;
    return {
      x: center.x + m.x * spanX + this.camX * 0.42,
      y: center.y + m.y * spanY + this.camY * 0.42,
    };
  }

  private render(): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const snap = evaluateTimeline(this.timelineT, this.isPortrait);
    const center = this.getMoonCenter();
    const moonR = this.getBaseMoonRadius();
    const horizonY = h * 0.87;

    // Apply micro screen shake & subtle cinema virtual camera zoom centered on the celestial focal anchor
    const shakeX = this.shakeIntensity > 0.1 ? (Math.random() - 0.5) * this.shakeIntensity : 0;
    const shakeY = this.shakeIntensity > 0.1 ? (Math.random() - 0.5) * this.shakeIntensity : 0;
    const zoom = this.reducedMotion ? 1 : snap.cameraZoom;

    ctx.save();
    ctx.translate(center.x + shakeX, center.y + shakeY);
    if (Math.abs(zoom - 1) > 0.0005) {
      ctx.scale(zoom, zoom);
    }
    ctx.translate(-center.x, -center.y);

    // =========================================================================
    // LAYER 1: DEEP COSMIC VOID, MILKY WAY BAND, NEBULA CLOUDS & AURORA SILK
    // =========================================================================
    const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
    if (snap.stormIntensity > 0.05) {
      const s = snap.stormIntensity;
      skyGrad.addColorStop(0, `rgb(${Math.round(lerp(4, 24, s))}, ${Math.round(lerp(7, 5, s))}, ${Math.round(lerp(20, 22, s))})`);
      skyGrad.addColorStop(0.55, `rgb(${Math.round(lerp(8, 42, s))}, ${Math.round(lerp(13, 10, s))}, ${Math.round(lerp(36, 38, s))})`);
      skyGrad.addColorStop(1, `rgb(${Math.round(lerp(12, 32, s))}, ${Math.round(lerp(20, 12, s))}, ${Math.round(lerp(44, 30, s))})`);
    } else {
      skyGrad.addColorStop(0, '#03050f');
      skyGrad.addColorStop(0.5, '#070d24');
      skyGrad.addColorStop(1, '#0b1830');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-120, -120, w + 240, h + 240);

    // Diagonal Milky Way galactic dust river
    this.renderMilkyWayBand(ctx, snap, w, horizonY);

    // Slowly drifting procedural nebula clouds
    this.renderNebula(ctx, snap, w, horizonY);

    // Undulating Aurora Borealis silk curtains above the alpine skyline
    this.renderAuroraBorealis(ctx, snap, w, horizonY);

    // =========================================================================
    // LAYER 2: 380+ TWINKLING STARS, INFINITY SYMBOL (∞) & FLOATING FIREFLIES
    // =========================================================================
    this.renderStarsAndInfinity(ctx, snap, center, moonR, w, horizonY);
    this.renderAmbientFireflies(ctx, w, horizonY);

    // =========================================================================
    // PHASE 0: LOCK SCREEN CELESTIAL STAR-DOTS
    // =========================================================================
    if (snap.phase === 0) {
      this.renderLockScreenStars(ctx, center);
    }

    // =========================================================================
    // PHASE 1 & 2: GRAVITATIONAL WAVES, CONSTELLATIONS & TWO MOONS
    // =========================================================================
    if (snap.gravityWaveIntensity > 0.01) {
      this.renderGravitationalWaves(ctx, center, snap);
    }

    if (snap.constellationOpacity > 0.01) {
      const m1Pos = this.moonTransformToScreen(snap.moon1, center);
      const m2Pos = this.moonTransformToScreen(snap.moon2, center);
      const cScale = this.isPortrait ? Math.min(w * 0.16, 68) : Math.min(w * 0.082, 112);
      const offsetAbove = moonR * (this.isPortrait ? 1.52 : 1.55);

      this.renderConstellation(
        ctx,
        AQUARIUS_CONSTELLATION,
        m1Pos.x,
        m1Pos.y - offsetAbove,
        cScale,
        snap.constellationProgress,
        snap.constellationOpacity,
        '#93c5fd',
        '#e0f2fe'
      );

      this.renderConstellation(
        ctx,
        CANCER_CONSTELLATION,
        m2Pos.x,
        m2Pos.y - offsetAbove,
        cScale,
        snap.constellationProgress,
        snap.constellationOpacity,
        '#fcd34d',
        '#fef3c7'
      );
    }

    // Double-helix orbital stardust ribbons
    if (this.helixTrail1.length > 2) {
      this.renderHelixRibbon(ctx, this.helixTrail1, 'rgba(147, 197, 253, 0.55)', '#e0f2fe');
      this.renderHelixRibbon(ctx, this.helixTrail2, 'rgba(251, 191, 36, 0.55)', '#fef3c7');
    }

    // Render Two Volumetric Moons (Phase 1 -> 16.5s)
    if (snap.moon1.opacity > 0.01) {
      const m1 = this.moonTransformToScreen(snap.moon1, center);
      const r1 = moonR * 0.88 * snap.moon1.scale;
      this.renderMoonSprite(
        ctx,
        this.textures.moon93,
        m1.x,
        m1.y,
        r1,
        snap.moon1.opacity,
        snap.moon1.glow,
        'rgba(147, 197, 253, 0.32)'
      );
    }
    if (snap.moon2.opacity > 0.01) {
      const m2 = this.moonTransformToScreen(snap.moon2, center);
      const r2 = moonR * 0.88 * snap.moon2.scale;
      this.renderMoonSprite(
        ctx,
        this.textures.moon04,
        m2.x,
        m2.y,
        r2,
        snap.moon2.opacity,
        snap.moon2.glow,
        'rgba(251, 191, 36, 0.24)'
      );
    }

    // =========================================================================
    // PHASE 2..5: VOLUMETRIC GOD-RAYS, FULL MOON, SHARDS & KINTSUGI GOLD
    // =========================================================================
    const fullCenter = {
      x: center.x + this.camX * 0.35,
      y: center.y + this.camY * 0.35,
    };

    if (snap.godRayIntensity > 0.01) {
      this.renderVolumetricGodRays(ctx, fullCenter, moonR, snap.godRayIntensity);
    }

    if (snap.fullMoonVisible) {
      this.renderFullAndKintsugiMoon(ctx, snap, fullCenter, moonR * 1.16 * snap.fullMoonScale);
    }

    // Eclipse Diamond-Ring Flare & Horizontal Anamorphic Lens Streak (16.1s..17.0s)
    if (snap.diamondRingFlash > 0.01) {
      this.renderDiamondRingFlare(ctx, fullCenter, moonR, snap.diamondRingFlash, w);
    }

    // Supernova Shockwave Ring & Fusion Flash at 16.5s
    if (snap.shockwaveProgress > 0.001 && snap.shockwaveProgress < 0.999) {
      this.renderSupernovaShockwave(ctx, fullCenter, snap.shockwaveProgress);
    }

    // =========================================================================
    // PHASE 5: HEXAGONAL / AURORA GOLDEN FORCEFIELD SHIELD
    // =========================================================================
    if (snap.shieldOpacity > 0.01) {
      this.renderGoldenShield(ctx, fullCenter, moonR * 1.62 * snap.shieldProgress, snap.shieldOpacity);
    }

    // =========================================================================
    // ACTIVE METEORS (PHASE 3 STORM + PHASE 5 SHIELD WAVE) & SANDBOX STARS
    // =========================================================================
    this.renderScheduledMeteors(ctx, snap, fullCenter, moonR);
    this.renderSandboxShootingStars(ctx);

    // =========================================================================
    // ALL DYNAMIC PARTICLES & PERSONALIZED CALLIGRAPHIC WISH LANTERNS
    // =========================================================================
    this.renderParticles(ctx);
    if (this.wishLanterns.length > 0) {
      this.renderWishLanterns(ctx);
    }

    // =========================================================================
    // CHROMATIC ABERRATION (RGB SPLIT GLITCH ON METEOR IMPACTS)
    // =========================================================================
    if (this.chromaticAberration > 0.04) {
      this.renderChromaticGlitch(ctx, fullCenter, moonR * 1.2, w, h);
    }

    // Supernova fusion white-gold radiance wash
    if (snap.fusionFlash > 0.01) {
      ctx.save();
      const flashGrad = ctx.createRadialGradient(
        fullCenter.x,
        fullCenter.y,
        0,
        fullCenter.x,
        fullCenter.y,
        Math.max(w, h) * 0.78
      );
      flashGrad.addColorStop(0, `rgba(255, 252, 235, ${clamp(snap.fusionFlash * 0.92, 0, 0.95)})`);
      flashGrad.addColorStop(0.35, `rgba(253, 224, 130, ${clamp(snap.fusionFlash * 0.55, 0, 0.65)})`);
      flashGrad.addColorStop(1, 'rgba(253, 224, 130, 0)');
      ctx.fillStyle = flashGrad;
      ctx.fillRect(-120, -120, w + 240, h + 240);
      ctx.restore();
    }

    // =========================================================================
    // LAYER 3: COSMIC MIRROR OCEAN REFLECTION + DISTANT MOUNTAINS & PINE TREES
    // =========================================================================
    this.renderCosmicOceanAndLandscape(ctx, snap, fullCenter, moonR, w, h, horizonY);

    ctx.restore();
  }

  /** Subtle sweeping diagonal Milky Way star-dust band */
  private renderMilkyWayBand(
    ctx: CanvasRenderingContext2D,
    snap: TimelineSnapshot,
    w: number,
    horizonY: number
  ): void {
    const alpha = clamp((1 - snap.stormIntensity * 0.65) * 0.62, 0.14, 0.72);
    ctx.save();
    ctx.globalAlpha = alpha;
    const dx = this.camX * 0.08;
    const dy = this.camY * 0.06;
    ctx.drawImage(this.milkyWaySprite, -w * 0.08 + dx, -horizonY * 0.08 + dy, w * 1.16, horizonY * 1.12);
    ctx.restore();
  }

  /** Silky undulating Aurora Borealis curtains shimmering above the mountain skyline */
  private renderAuroraBorealis(
    ctx: CanvasRenderingContext2D,
    snap: TimelineSnapshot,
    w: number,
    horizonY: number
  ): void {
    if (snap.auroraIntensity <= 0.02) return;
    const t = this.elapsedWall;
    const steps = this.isSoftwareGpu ? 14 : 26;
    const s = snap.stormIntensity;
    const g = snap.kintsugiGlow;

    // Color mood blending: Emerald-Teal celestial -> Crimson-Violet storm -> Golden-Emerald eternal
    const topColor =
      s > 0.35
        ? `rgba(225, 29, 72, ${(0.18 * snap.auroraIntensity).toFixed(3)})`
        : g > 0.35
          ? `rgba(251, 191, 36, ${(0.16 * snap.auroraIntensity).toFixed(3)})`
          : `rgba(52, 211, 153, ${(0.16 * snap.auroraIntensity).toFixed(3)})`;
    const midColor =
      s > 0.35
        ? `rgba(147, 51, 234, ${(0.12 * snap.auroraIntensity).toFixed(3)})`
        : g > 0.35
          ? `rgba(45, 212, 191, ${(0.14 * snap.auroraIntensity).toFixed(3)})`
          : `rgba(56, 189, 248, ${(0.11 * snap.auroraIntensity).toFixed(3)})`;

    ctx.save();
    for (let ribbon = 0; ribbon < 2; ribbon++) {
      const baseY = horizonY * (ribbon === 0 ? 0.56 : 0.68);
      const curtainH = horizonY * (ribbon === 0 ? 0.34 : 0.26);
      const speed = ribbon === 0 ? 0.36 : 0.25;
      const phaseShift = ribbon * 2.4;

      const grad = ctx.createLinearGradient(0, baseY - curtainH, 0, baseY + curtainH * 0.45);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.38, ribbon === 0 ? topColor : midColor);
      grad.addColorStop(0.75, ribbon === 0 ? midColor : topColor);
      grad.addColorStop(1, 'rgba(0,0,0,0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const frac = i / steps;
        const px = -40 + frac * (w + 80) + this.camX * (0.16 + ribbon * 0.06);
        const wave =
          Math.sin(frac * 5.2 + t * speed + phaseShift) * 28 +
          Math.cos(frac * 9.5 - t * speed * 1.3 + phaseShift) * 14;
        const topY = baseY - curtainH + wave;
        if (i === 0) ctx.moveTo(px, topY);
        else ctx.lineTo(px, topY);
      }
      for (let i = steps; i >= 0; i--) {
        const frac = i / steps;
        const px = -40 + frac * (w + 80) + this.camX * (0.16 + ribbon * 0.06);
        const wave =
          Math.sin(frac * 4.6 + t * speed * 0.9 + phaseShift + 0.7) * 22;
        const botY = baseY + curtainH * 0.38 + wave;
        ctx.lineTo(px, botY);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /** Soft rotating volumetric golden god-rays radiating behind Full Moon & Kintsugi Moon */
  private renderVolumetricGodRays(
    ctx: CanvasRenderingContext2D,
    center: Vec2,
    moonR: number,
    intensity: number
  ): void {
    const t = this.elapsedWall;
    const rayCount = this.isSoftwareGpu ? 8 : 12;
    const maxLen = moonR * (this.isPortrait ? 3.2 : 3.9);

    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < rayCount; i++) {
      const ang = (i / rayCount) * Math.PI * 2 + t * 0.055 * (i % 2 === 0 ? 1 : -0.7);
      const pulse = 0.55 + 0.45 * Math.sin(t * 0.9 + i * 1.7);
      const halfSpread = 0.045 + (i % 3) * 0.018;
      const len = maxLen * (0.76 + (i % 3) * 0.14);

      const grad = ctx.createRadialGradient(0, 0, moonR * 0.85, 0, 0, len);
      grad.addColorStop(0, `rgba(254, 240, 138, ${(0.12 * intensity * pulse).toFixed(3)})`);
      grad.addColorStop(0.45, `rgba(251, 191, 36, ${(0.055 * intensity * pulse).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(251, 191, 36, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, len, ang - halfSpread, ang + halfSpread);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /** Eclipse Diamond-Ring Flare & Horizontal Anamorphic Lens Streak at the 16.5s contact beat */
  private renderDiamondRingFlare(
    ctx: CanvasRenderingContext2D,
    center: Vec2,
    moonR: number,
    flash: number,
    w: number
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // 1) Crisp incandescent eclipse ring corona
    ctx.strokeStyle = `rgba(255, 250, 228, ${(flash * 0.85).toFixed(3)})`;
    ctx.lineWidth = 2.6 + flash * 3;
    ctx.beginPath();
    ctx.arc(center.x, center.y, moonR * 1.06, 0, Math.PI * 2);
    ctx.stroke();

    // 2) Horizontal cinema anamorphic lens flare streak across the cosmos
    const streakW = Math.min(w * 0.88, moonR * 8.2);
    const streakGrad = ctx.createLinearGradient(
      center.x - streakW * 0.5,
      center.y,
      center.x + streakW * 0.5,
      center.y
    );
    streakGrad.addColorStop(0, 'rgba(147, 197, 253, 0)');
    streakGrad.addColorStop(0.28, `rgba(186, 230, 253, ${(flash * 0.34).toFixed(3)})`);
    streakGrad.addColorStop(0.5, `rgba(255, 252, 235, ${(flash * 0.95).toFixed(3)})`);
    streakGrad.addColorStop(0.72, `rgba(253, 224, 130, ${(flash * 0.38).toFixed(3)})`);
    streakGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = streakGrad;
    ctx.fillRect(center.x - streakW * 0.5, center.y - 3.5, streakW, 7);

    // 3) Dazzling Baily's-bead diamond jewel burst on upper-right rim
    const bx = center.x + moonR * 0.76;
    const by = center.y - moonR * 0.72;
    const beadR = moonR * (0.65 + flash * 0.55);
    ctx.globalAlpha = clamp(flash, 0, 1);
    ctx.drawImage(this.glowSprites.gold, bx - beadR, by - beadR, beadR * 2, beadR * 2);

    // Fine 4-point diffraction star spikes on the diamond bead
    ctx.strokeStyle = `rgba(255, 255, 255, ${(flash * 0.92).toFixed(3)})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(bx - beadR * 1.25, by);
    ctx.lineTo(bx + beadR * 1.25, by);
    ctx.moveTo(bx, by - beadR * 0.95);
    ctx.lineTo(bx, by + beadR * 0.95);
    ctx.stroke();

    ctx.restore();
  }

  /** Personalized floating Wish Lanterns carrying glowing calligraphic whispers */
  private renderWishLanterns(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = 'italic 500 15px "Cormorant Garamond", Georgia, serif';

    for (const wl of this.wishLanterns) {
      const fadeIn = smoothstep(0, 1.0, wl.age);
      const fadeOut = 1 - smoothstep(wl.maxAge - 3.5, wl.maxAge, wl.age);
      const alpha = clamp(fadeIn * fadeOut, 0, 1);
      if (alpha <= 0.02) continue;

      this.drawSkyLantern(ctx, wl.x, wl.y, wl.size, alpha, wl.phase);

      // Subtle calligraphic whisper floating softly beneath the lantern
      ctx.save();
      ctx.globalAlpha = alpha * 0.92;
      ctx.fillStyle = 'rgba(3, 5, 13, 0.55)';
      ctx.fillText(wl.text, wl.x + 1, wl.y + wl.size * 0.95 + 1);
      ctx.fillStyle = '#fef3c7';
      ctx.fillText(wl.text, wl.x, wl.y + wl.size * 0.95);
      ctx.restore();
    }
    ctx.restore();
  }

  private renderNebula(
    ctx: CanvasRenderingContext2D,
    snap: TimelineSnapshot,
    w: number,
    horizonY: number
  ): void {
    const mood = snap.nebulaMood;
    const weights = [mood.indigo, mood.teal, mood.magenta, mood.gold, mood.crimson];
    const t = this.elapsedWall;

    ctx.save();
    for (let i = 0; i < this.nebulaLayers.length; i++) {
      const alpha = weights[i] * 0.65 * mood.brightness;
      if (alpha <= 0.02) continue;

      const driftX = Math.sin(t * (0.045 + i * 0.012) + i * 1.7) * w * 0.08 + this.camX * (0.14 + i * 0.03);
      const driftY = Math.cos(t * (0.038 + i * 0.01) + i * 2.1) * horizonY * 0.06 + this.camY * (0.12 + i * 0.02);
      const scale = Math.max(w, horizonY) * (0.95 + (i % 2) * 0.25);

      ctx.globalAlpha = clamp(alpha, 0, 0.9);
      const x = w * (0.12 + (i % 3) * 0.36) - scale * 0.5 + driftX;
      const y = horizonY * (0.28 + (i % 2) * 0.34) - scale * 0.5 + driftY;
      ctx.drawImage(this.nebulaLayers[i], x, y, scale, scale);
    }

    ctx.restore();
  }

  private renderStarsAndInfinity(
    ctx: CanvasRenderingContext2D,
    snap: TimelineSnapshot,
    center: Vec2,
    moonR: number,
    w: number,
    horizonY: number
  ): void {
    const t = this.elapsedWall;
    const infP = snap.infinityStarProgress;
    const infRx = Math.min(w * 0.42, moonR * (this.isPortrait ? 2.55 : 3.7));
    const infRy = Math.min(horizonY * 0.34, moonR * (this.isPortrait ? 1.55 : 1.95));

    // Subtle luminous ethereal infinity aura filament once stars settle into ∞
    if (infP > 0.28) {
      const filamentAlpha = smoothstep(0.28, 0.95, infP) * 0.26;
      ctx.save();
      ctx.beginPath();
      const segs = 96;
      for (let i = 0; i <= segs; i++) {
        const theta = (i / segs) * Math.PI * 2;
        const pt = lemniscatePoint(theta, infRx, infRy);
        const sx = center.x + pt.x + this.camX * 0.25;
        const sy = center.y + pt.y + this.camY * 0.25;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      ctx.strokeStyle = `rgba(251, 191, 36, ${filamentAlpha * 0.45})`;
      ctx.lineWidth = 10;
      ctx.stroke();
      ctx.strokeStyle = `rgba(253, 224, 130, ${filamentAlpha})`;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }

    // Draw all 380 stars
    ctx.save();
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i];
      let sx = s.homeX * w + this.camX * s.z * 0.55;
      let sy = s.homeY * horizonY + this.camY * s.z * 0.55;

      // Wrap slightly for parallax
      if (sx < -10) sx += w + 20;
      if (sx > w + 10) sx -= w + 20;

      let extraBrightness = 0;
      if (s.infinityIdx >= 0 && infP > 0.001) {
        const theta = (s.infinityIdx / 96) * Math.PI * 2 + t * 0.08;
        const target = lemniscatePoint(theta, infRx, infRy);
        const tx = center.x + target.x + this.camX * 0.25;
        const ty = center.y + target.y + this.camY * 0.25;
        sx = lerp(sx, tx, infP);
        sy = lerp(sy, ty, infP);
        extraBrightness = infP * 0.45;
      }

      const twinkle = 0.52 + 0.48 * Math.sin(t * s.twinkleSpeed + s.phase);
      const alpha = clamp(twinkle * (0.45 + s.z * 0.55) + extraBrightness, 0.15, 1);

      ctx.globalAlpha = alpha;
      ctx.fillStyle = s.infinityIdx >= 0 && infP > 0.5 ? '#fef3c7' : s.color;
      ctx.beginPath();
      ctx.arc(sx, sy, s.size * (1 + extraBrightness * 0.35), 0, Math.PI * 2);
      ctx.fill();

      // Subtle 4-point astronomical diffraction spike on brightest stars
      if (s.hasSpike || (s.infinityIdx >= 0 && s.infinityIdx % 8 === 0 && infP > 0.6)) {
        const spikeLen = s.size * (3.2 + twinkle * 1.8);
        ctx.strokeStyle = s.infinityIdx >= 0 && infP > 0.5 ? '#fde68a' : s.color;
        ctx.globalAlpha = alpha * 0.42;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(sx - spikeLen, sy);
        ctx.lineTo(sx + spikeLen, sy);
        ctx.moveTo(sx, sy - spikeLen);
        ctx.lineTo(sx, sy + spikeLen);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private renderAmbientFireflies(ctx: CanvasRenderingContext2D, w: number, horizonY: number): void {
    const t = this.elapsedWall;
    ctx.save();
    for (const f of this.ambientFireflies) {
      const fx = f.x * w + this.camX * 0.85;
      const fy = f.y * horizonY + this.camY * 0.85;
      const pulse = 0.28 + 0.72 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.9 + f.phase), 2);
      const r = f.size * 4.2;
      const sprite = f.hue === 'gold' ? this.glowSprites.gold : this.glowSprites.silver;
      ctx.globalAlpha = pulse * 0.88;
      ctx.drawImage(sprite, fx - r, fy - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  private renderLockScreenStars(ctx: CanvasRenderingContext2D, center: Vec2): void {
    const t = this.elapsedWall;
    const sep = lerp(this.isPortrait ? 46 : 64, 8, easeOutCubic(this.holdProgress));
    const orbit = t * (0.42 + this.holdProgress * 2.8);

    const p1 = {
      x: center.x - Math.cos(orbit) * sep + this.camX * 0.35,
      y: center.y - Math.sin(orbit) * sep * 0.35 + this.camY * 0.35,
    };
    const p2 = {
      x: center.x + Math.cos(orbit) * sep + this.camX * 0.35,
      y: center.y + Math.sin(orbit) * sep * 0.35 + this.camY * 0.35,
    };

    // Delicate luminous thread connecting the two star-dots
    ctx.save();
    const lineGrad = ctx.createLinearGradient(p1.x, p1.y, p2.x, p2.y);
    lineGrad.addColorStop(0, `rgba(147, 197, 253, ${0.22 + this.holdProgress * 0.55})`);
    lineGrad.addColorStop(0.5, `rgba(253, 224, 130, ${0.3 + this.holdProgress * 0.65})`);
    lineGrad.addColorStop(1, `rgba(251, 191, 36, ${0.22 + this.holdProgress * 0.55})`);
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 1 + this.holdProgress * 1.4;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();

    const drawDot = (pt: Vec2, outer: string, core: string) => {
      const r = 18 + this.holdProgress * 18 + Math.sin(t * 2.6) * 3;
      const g = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, r);
      g.addColorStop(0, core);
      g.addColorStop(0.32, outer);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fill();
    };

    drawDot(p1, 'rgba(147, 197, 253, 0.55)', '#ffffff');
    drawDot(p2, 'rgba(251, 191, 36, 0.58)', '#fffbeb');
    ctx.restore();
  }

  private renderGravitationalWaves(
    ctx: CanvasRenderingContext2D,
    center: Vec2,
    snap: TimelineSnapshot
  ): void {
    const m1 = this.moonTransformToScreen(snap.moon1, center);
    const m2 = this.moonTransformToScreen(snap.moon2, center);
    const midX = (m1.x + m2.x) * 0.5;
    const midY = (m1.y + m2.y) * 0.5;
    const dist = Math.hypot(m2.x - m1.x, m2.y - m1.y);

    ctx.save();
    const ringCount = 5;
    for (let i = 0; i < ringCount; i++) {
      const cycle = ((this.elapsedWall * 0.45 + i / ringCount) % 1);
      const radius = 36 + cycle * Math.max(dist * 0.92, 220);
      const alpha = Math.sin(cycle * Math.PI) * 0.14 * snap.gravityWaveIntensity;
      ctx.strokeStyle = `rgba(186, 214, 255, ${alpha})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(midX, midY, radius, radius * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderConstellation(
    ctx: CanvasRenderingContext2D,
    def: ConstellationDef,
    cx: number,
    cy: number,
    scale: number,
    drawProgress: number,
    opacity: number,
    lineColor: string,
    starColor: string
  ): void {
    if (opacity <= 0.01 || drawProgress <= 0.001) return;

    ctx.save();
    ctx.globalAlpha = opacity;
    const totalEdges = def.edges.length;
    const edgeFloat = drawProgress * totalEdges;

    // Draw glowing astronomical filaments line-by-line (fast double-pass glow)
    ctx.lineCap = 'round';
    for (let i = 0; i < totalEdges; i++) {
      const segP = clamp(edgeFloat - i, 0, 1);
      if (segP <= 0) break;
      const [aIdx, bIdx] = def.edges[i];
      const a = def.stars[aIdx];
      const b = def.stars[bIdx];
      const ax = cx + a.x * scale;
      const ay = cy + a.y * scale;
      const bx = cx + b.x * scale;
      const by = cy + b.y * scale;
      const ex = lerp(ax, bx, segP);
      const ey = lerp(ay, by, segP);

      ctx.strokeStyle = lineColor;
      ctx.globalAlpha = opacity * 0.24;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      ctx.strokeStyle = starColor;
      ctx.globalAlpha = opacity * 0.88;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }

    // Draw delicate jewel-like star vertices using pre-baked glow sprites
    const starSprite = lineColor.startsWith('#fc') ? this.glowSprites.gold : this.glowSprites.silver;
    const litStars = Math.ceil(drawProgress * def.stars.length);
    for (let i = 0; i < Math.min(litStars, def.stars.length); i++) {
      const st = def.stars[i];
      const sx = cx + st.x * scale;
      const sy = cy + st.y * scale;
      const starP = clamp(drawProgress * def.stars.length - i, 0, 1);
      const r = (1.9 + st.mag * 1.55) * starP * 2.2;

      ctx.globalAlpha = opacity * 0.95;
      ctx.drawImage(starSprite, sx - r, sy - r, r * 2, r * 2);
    }

    ctx.restore();
  }

  private renderHelixRibbon(
    ctx: CanvasRenderingContext2D,
    pts: Vec2[],
    glowColor: string,
    coreColor: string
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 1; i < pts.length; i++) {
      const frac = i / pts.length;
      ctx.strokeStyle = glowColor;
      ctx.globalAlpha = frac * frac * 0.68;
      ctx.lineWidth = 1.5 + frac * 5.2;
      ctx.beginPath();
      ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
      ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();

      ctx.strokeStyle = coreColor;
      ctx.globalAlpha = frac * frac * 0.85;
      ctx.lineWidth = 0.8 + frac * 1.6;
      ctx.beginPath();
      ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
      ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderMoonSprite(
    ctx: CanvasRenderingContext2D,
    sprite: HTMLCanvasElement,
    x: number,
    y: number,
    radius: number,
    opacity: number,
    glowStrength: number,
    haloColor: string
  ): void {
    ctx.save();
    ctx.globalAlpha = opacity;

    // Atmospheric corona halo
    const haloR = radius * (2.05 + glowStrength * 0.35);
    const halo = ctx.createRadialGradient(x, y, radius * 0.72, x, y, haloR);
    halo.addColorStop(0, haloColor);
    halo.addColorStop(0.55, haloColor.replace(/[\d.]+\)$/, '0.09)'));
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, haloR, 0, Math.PI * 2);
    ctx.fill();

    // Draw pre-baked 3D volumetric sphere (radiusPx = 0.46 of sprite size)
    const drawSize = radius / 0.46;
    ctx.drawImage(sprite, x - drawSize * 0.5, y - drawSize * 0.5, drawSize, drawSize);
    ctx.restore();
  }

  private renderFullAndKintsugiMoon(
    ctx: CanvasRenderingContext2D,
    snap: TimelineSnapshot,
    center: Vec2,
    radius: number
  ): void {
    const drawSize = radius / 0.46;

    // Outer celestial corona behind Full Moon / Kintsugi Moon
    ctx.save();
    const isGolden = snap.kintsugiGlow > 0.15;
    const auraR = radius * (2.5 + snap.fullMoonRadiance * 0.55);
    const aura = ctx.createRadialGradient(center.x, center.y, radius * 0.65, center.x, center.y, auraR);
    if (snap.stormIntensity > 0.3 && !isGolden) {
      aura.addColorStop(0, `rgba(255, 195, 175, ${0.28 * snap.fullMoonOpacity})`);
      aura.addColorStop(0.45, `rgba(180, 48, 86, ${0.18 * snap.fullMoonOpacity})`);
      aura.addColorStop(1, 'rgba(0,0,0,0)');
    } else if (isGolden) {
      aura.addColorStop(0, `rgba(254, 240, 138, ${0.42 * snap.fullMoonOpacity})`);
      aura.addColorStop(0.4, `rgba(245, 158, 11, ${0.22 * snap.fullMoonOpacity})`);
      aura.addColorStop(1, 'rgba(245, 158, 11, 0)');
    } else {
      aura.addColorStop(0, `rgba(248, 244, 232, ${0.38 * snap.fullMoonOpacity})`);
      aura.addColorStop(0.42, `rgba(186, 214, 255, ${0.16 * snap.fullMoonOpacity})`);
      aura.addColorStop(1, 'rgba(0,0,0,0)');
    }
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(center.x, center.y, auraR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Case A: Intact Full Moon (before 24s OR after full Kintsugi reassembly >= 32.9s)
    if (!snap.isShattered) {
      ctx.save();
      ctx.globalAlpha = snap.fullMoonOpacity;
      ctx.drawImage(
        this.textures.fullMoon,
        center.x - drawSize * 0.5,
        center.y - drawSize * 0.5,
        drawSize,
        drawSize
      );

      // Molten Gold Kintsugi Veins Overlay + Living Traveling Gold Pulses
      if (snap.kintsugiGlow > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = clamp(snap.kintsugiGlow, 0, 1);
        ctx.drawImage(
          this.textures.kintsugiVeins,
          center.x - drawSize * 0.5,
          center.y - drawSize * 0.5,
          drawSize,
          drawSize
        );
        this.renderLiveKintsugiPulses(ctx, center, radius, snap.kintsugiGlow);
        ctx.restore();
      }
      ctx.restore();
      return;
    }

    // Case B: Shattered into 8 Polygonal Fragments + Phase 4 Golden Core & Liquid Gold Threads
    // 1) Golden Core igniting at center during Phase 4
    if (snap.goldenCoreIntensity > 0.01) {
      const coreR = radius * (0.45 + snap.goldenCoreIntensity * 0.42 + Math.sin(this.elapsedWall * 4.5) * 0.05);
      ctx.save();
      const coreGrad = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, coreR);
      coreGrad.addColorStop(0, `rgba(255, 253, 238, ${0.98 * snap.goldenCoreIntensity})`);
      coreGrad.addColorStop(0.28, `rgba(253, 224, 71, ${0.85 * snap.goldenCoreIntensity})`);
      coreGrad.addColorStop(0.62, `rgba(245, 158, 11, ${0.38 * snap.goldenCoreIntensity})`);
      coreGrad.addColorStop(1, 'rgba(217, 119, 6, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(center.x, center.y, coreR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2) Liquid Gold Kintsugi Threads lashing out to grab every floating fragment
    for (let i = 0; i < MOON_FRACTURE.shards.length; i++) {
      const geom = MOON_FRACTURE.shards[i];
      const st = snap.shards[i];
      if (st.goldTetherProgress <= 0.02) continue;

      const targetX = center.x + (geom.centroid.x + st.offsetX) * radius;
      const targetY = center.y + (geom.centroid.y + st.offsetY) * radius;
      const tipX = lerp(center.x, targetX, st.goldTetherProgress);
      const tipY = lerp(center.y, targetY, st.goldTetherProgress);

      // Organic sinuous Bezier control point
      const midX = (center.x + tipX) * 0.5;
      const midY = (center.y + tipY) * 0.5;
      const perpX = -(tipY - center.y) * 0.22 * Math.sin(this.elapsedWall * 4.2 + i * 1.3);
      const perpY = (tipX - center.x) * 0.22 * Math.sin(this.elapsedWall * 4.2 + i * 1.3);

      ctx.save();
      ctx.lineCap = 'round';

      // Soft outer molten halo
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.34)';
      ctx.lineWidth = 10.5 * st.goldTetherProgress;
      ctx.beginPath();
      ctx.moveTo(center.x, center.y);
      ctx.quadraticCurveTo(midX + perpX, midY + perpY, tipX, tipY);
      ctx.stroke();

      // Rich molten gold ribbon
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.92)';
      ctx.lineWidth = 4.2 * st.goldTetherProgress;
      ctx.beginPath();
      ctx.moveTo(center.x, center.y);
      ctx.quadraticCurveTo(midX + perpX, midY + perpY, tipX, tipY);
      ctx.stroke();

      // White-gold liquid core thread
      ctx.strokeStyle = '#fef9c3';
      ctx.lineWidth = 1.6 * st.goldTetherProgress;
      ctx.beginPath();
      ctx.moveTo(center.x, center.y);
      ctx.quadraticCurveTo(midX + perpX, midY + perpY, tipX, tipY);
      ctx.stroke();
      ctx.restore();
    }

    // 3) Render each of the 8 clipped 3D polygonal lunar shards
    for (let i = 0; i < MOON_FRACTURE.shards.length; i++) {
      const geom = MOON_FRACTURE.shards[i];
      const st = snap.shards[i];
      const pivotX = geom.centroid.x * radius;
      const pivotY = geom.centroid.y * radius;

      ctx.save();
      ctx.translate(center.x + st.offsetX * radius + pivotX, center.y + st.offsetY * radius + pivotY);
      ctx.rotate(st.rotation);
      ctx.translate(-pivotX, -pivotY);

      // Clip to exact shard polygon
      ctx.beginPath();
      const poly = geom.polygon;
      ctx.moveTo(poly[0].x * radius, poly[0].y * radius);
      for (let k = 1; k < poly.length; k++) {
        ctx.lineTo(poly[k].x * radius, poly[k].y * radius);
      }
      ctx.closePath();

      ctx.save();
      ctx.clip();
      ctx.drawImage(this.textures.fullMoon, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);

      // Stroke ONLY the inner jagged fracture seams (never the outer circular lunar rim!)
      const traceFractureRays = () => {
        ctx.beginPath();
        ctx.moveTo(geom.rayA[0].x * radius, geom.rayA[0].y * radius);
        for (let k = 1; k < geom.rayA.length; k++) {
          ctx.lineTo(geom.rayA[k].x * radius, geom.rayA[k].y * radius);
        }
        ctx.moveTo(geom.rayB[0].x * radius, geom.rayB[0].y * radius);
        for (let k = 1; k < geom.rayB.length; k++) {
          ctx.lineTo(geom.rayB[k].x * radius, geom.rayB[k].y * radius);
        }
      };

      const edgeHeat = clamp(st.goldTetherProgress * 0.85 + st.seamGlow + st.snapFlash, 0, 1.2);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (edgeHeat > 0.05) {
        traceFractureRays();
        ctx.strokeStyle = `rgba(245, 158, 11, ${clamp(edgeHeat * 0.52, 0, 0.78)})`;
        ctx.lineWidth = 9 + st.snapFlash * 6;
        ctx.stroke();
        traceFractureRays();
        ctx.strokeStyle = `rgba(254, 243, 199, ${clamp(edgeHeat * 0.96, 0, 1)})`;
        ctx.lineWidth = 2.8 + st.snapFlash * 3;
        ctx.stroke();
      } else {
        traceFractureRays();
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      ctx.restore();
      ctx.restore();
    }

    // As pieces snap home late in Phase 4, softly crossfade the unified molten gold Kintsugi veins
    if (snap.kintsugiGlow > 0.05) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = clamp(snap.kintsugiGlow * 0.85, 0, 0.9);
      ctx.drawImage(
        this.textures.kintsugiVeins,
        center.x - drawSize * 0.5,
        center.y - drawSize * 0.5,
        drawSize,
        drawSize
      );
      ctx.restore();
    }
  }

  /** Animated traveling sparks of molten light flowing along the Kintsugi gold seams */
  private renderLiveKintsugiPulses(
    ctx: CanvasRenderingContext2D,
    center: Vec2,
    radius: number,
    intensity: number
  ): void {
    const t = this.elapsedWall;
    ctx.globalAlpha = clamp(intensity * 0.95, 0, 1);
    for (let s = 0; s < MOON_FRACTURE.seamPaths.length; s++) {
      const path = MOON_FRACTURE.seamPaths[s];
      const progress = (t * 0.38 + s * 0.19) % 1;
      const fIdx = progress * (path.length - 1);
      const idx0 = Math.floor(fIdx);
      const idx1 = Math.min(path.length - 1, idx0 + 1);
      const frac = fIdx - idx0;

      const px = center.x + lerp(path[idx0].x, path[idx1].x, frac) * radius;
      const py = center.y + lerp(path[idx0].y, path[idx1].y, frac) * radius;

      const r = radius * 0.13;
      ctx.drawImage(this.glowSprites.gold, px - r, py - r, r * 2, r * 2);
    }
  }

  private renderSupernovaShockwave(
    ctx: CanvasRenderingContext2D,
    center: Vec2,
    progress: number
  ): void {
    const maxR = Math.hypot(this.width, this.height) * 0.65;
    const r = 24 + progress * maxR;
    const alpha = Math.pow(1 - progress, 1.45);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Wide molten bloom ring
    ctx.strokeStyle = `rgba(245, 158, 11, ${alpha * 0.38})`;
    ctx.lineWidth = Math.max(4, (1 - progress) * 34);
    ctx.beginPath();
    ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp iridescent gold core ring
    ctx.strokeStyle = `rgba(254, 243, 199, ${alpha * 0.92})`;
    ctx.lineWidth = Math.max(1.5, (1 - progress) * 14);
    ctx.beginPath();
    ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
    ctx.stroke();

    // Inner silver-blue harmonic ring
    ctx.strokeStyle = `rgba(191, 219, 254, ${alpha * 0.65})`;
    ctx.lineWidth = Math.max(1, (1 - progress) * 7);
    ctx.beginPath();
    ctx.arc(center.x, center.y, r * 0.92, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** Shimmering Hexagonal / Aurora Golden Forcefield Shield (Phase 5) */
  private renderGoldenShield(
    ctx: CanvasRenderingContext2D,
    center: Vec2,
    radius: number,
    opacity: number
  ): void {
    if (radius < 10) return;
    const t = this.elapsedWall;

    ctx.save();
    ctx.globalAlpha = opacity;

    // 1) Pre-baked anti-aliased hexagonal golden geodesic dome (gently rotating)
    const drawSize = radius / 0.48;
    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.rotate(t * 0.045);
    ctx.drawImage(this.hexShieldSprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
    ctx.restore();

    // 2) Rotating golden aurora boundary arcs (double-pass luminous glow)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const startA = t * (0.28 + i * 0.14) * (i % 2 === 0 ? 1 : -1) + i * 2.1;
      const span = Math.PI * (0.68 + 0.18 * Math.sin(t + i));
      const arcR = radius + (i - 1) * 2.5;

      ctx.strokeStyle = i === 1 ? 'rgba(186, 230, 253, 0.18)' : 'rgba(245, 158, 11, 0.28)';
      ctx.lineWidth = i === 0 ? 8 : 5;
      ctx.beginPath();
      ctx.arc(center.x, center.y, arcR, startA, startA + span);
      ctx.stroke();

      ctx.strokeStyle = i === 1 ? 'rgba(186, 230, 253, 0.46)' : 'rgba(254, 240, 138, 0.78)';
      ctx.lineWidth = i === 0 ? 2.2 : 1.3;
      ctx.beginPath();
      ctx.arc(center.x, center.y, arcR, startA, startA + span);
      ctx.stroke();
    }

    // 3) Impact shield ripple bursts
    for (const rip of this.shieldRipples) {
      const p = rip.age / rip.maxAge;
      const rr = 8 + easeOutCubic(p) * radius * 0.48;
      ctx.strokeStyle = `rgba(253, 224, 130, ${(1 - p) * 0.72})`;
      ctx.lineWidth = 2.2 * (1 - p);
      ctx.beginPath();
      ctx.arc(rip.x, rip.y, rr, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
    ctx.restore();
  }

  private renderScheduledMeteors(
    ctx: CanvasRenderingContext2D,
    snap: TimelineSnapshot,
    center: Vec2,
    moonR: number
  ): void {
    const t = snap.t;
    if (t < 19.5) return;

    const spawnDist = Math.hypot(this.width, this.height) * 0.66;

    for (const m of METEOR_SCHEDULE) {
      if (t < m.spawnTime || t > m.impactTime) continue;

      const p = clamp((t - m.spawnTime) / (m.impactTime - m.spawnTime), 0, 1);
      const targetR = m.wave === 'storm' ? moonR * 0.85 : moonR * 1.62;
      const dist = lerp(spawnDist, targetR, Math.pow(p, 1.12));

      const hx = center.x + Math.cos(m.angle) * dist;
      const hy = center.y + Math.sin(m.angle) * dist;
      const tailLen = (m.isComet ? 240 : 120) * m.size;
      const tx = center.x + Math.cos(m.angle) * (dist + tailLen);
      const ty = center.y + Math.sin(m.angle) * (dist + tailLen);

      this.drawMeteorStreak(ctx, hx, hy, tx, ty, m.size, m.isComet, m.wave === 'shield');
    }
  }

  private renderSandboxShootingStars(ctx: CanvasRenderingContext2D): void {
    for (const s of this.sandboxStars) {
      if (s.trail.length < 2) continue;
      const head = s.trail[s.trail.length - 1];
      const tail = s.trail[0];
      this.drawMeteorStreak(ctx, head.x, head.y, tail.x, tail.y, 1.05, false, true);
    }
  }

  private drawMeteorStreak(
    ctx: CanvasRenderingContext2D,
    hx: number,
    hy: number,
    tx: number,
    ty: number,
    size: number,
    isComet: boolean,
    isGoldenHint: boolean
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const grad = ctx.createLinearGradient(hx, hy, tx, ty);
    if (isComet) {
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      grad.addColorStop(0.18, 'rgba(254, 215, 170, 0.92)');
      grad.addColorStop(0.55, 'rgba(239, 68, 68, 0.55)');
      grad.addColorStop(1, 'rgba(127, 29, 29, 0)');
    } else if (isGoldenHint) {
      grad.addColorStop(0, 'rgba(255, 252, 235, 0.98)');
      grad.addColorStop(0.25, 'rgba(253, 224, 130, 0.78)');
      grad.addColorStop(0.65, 'rgba(249, 115, 22, 0.35)');
      grad.addColorStop(1, 'rgba(249, 115, 22, 0)');
    } else {
      grad.addColorStop(0, 'rgba(255, 250, 240, 0.98)');
      grad.addColorStop(0.25, 'rgba(251, 146, 60, 0.82)');
      grad.addColorStop(0.68, 'rgba(220, 38, 38, 0.36)');
      grad.addColorStop(1, 'rgba(153, 27, 27, 0)');
    }

    ctx.strokeStyle = grad;
    ctx.lineCap = 'round';
    ctx.lineWidth = (isComet ? 11 : 4.2) * size;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    // Glowing blazing head coma
    const headR = (isComet ? 26 : 11) * size;
    const coma = ctx.createRadialGradient(hx, hy, 0, hx, hy, headR);
    coma.addColorStop(0, '#ffffff');
    coma.addColorStop(0.35, isGoldenHint ? 'rgba(253, 224, 71, 0.85)' : 'rgba(251, 146, 60, 0.85)');
    coma.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = coma;
    ctx.beginPath();
    ctx.arc(hx, hy, headR, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private renderParticles(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const p of this.particles) {
      const ratio = 1 - p.life / p.maxLife;
      const fadeIn = smoothstep(0, 0.14, p.life / p.maxLife);
      const alpha = clamp(ratio * fadeIn, 0, 1);
      if (alpha <= 0.01) continue;

      if (p.kind === 'lantern') {
        this.drawSkyLantern(ctx, p.x, p.y, p.size, alpha, p.wobblePhase || 0);
      } else if (p.kind === 'heart') {
        this.drawHeartStarlight(ctx, p.x, p.y, p.size, p.color, alpha);
      } else if (p.kind === 'debris') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation || 0);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(-p.size, -p.size * 0.5);
        ctx.lineTo(p.size * 0.9, -p.size * 0.7);
        ctx.lineTo(p.size * 0.6, p.size * 0.8);
        ctx.lineTo(-p.size * 0.8, p.size * 0.4);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        const r = p.size * (p.kind === 'orbitFirefly' ? 3.5 : 2.8);
        const sprite =
          p.color === '#c7e4ff' || p.color === '#bfdbfe'
            ? this.glowSprites.silver
            : p.color === '#f59e0b'
              ? this.glowSprites.amber
              : this.glowSprites.gold;
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprite, p.x - r, p.y - r, r * 2, r * 2);
      }
    }
    ctx.restore();
  }

  private drawSkyLantern(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    alpha: number,
    phase: number
  ): void {
    const flicker = 0.85 + 0.15 * Math.sin(this.elapsedWall * 7.5 + phase);
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = alpha;

    // Warm outer lantern glow via pre-baked amber glow sprite
    const haloR = size * 2.9;
    ctx.globalAlpha = alpha * 0.78 * flicker;
    ctx.drawImage(this.glowSprites.amber, -haloR, -haloR, haloR * 2, haloR * 2);
    ctx.globalAlpha = alpha;

    // Glowing paper lantern trapezoid silhouette
    const wTop = size * 0.62;
    const wBot = size * 0.4;
    const h = size * 0.95;
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(-wTop, -h * 0.45);
    ctx.quadraticCurveTo(0, -h * 0.65, wTop, -h * 0.45);
    ctx.lineTo(wBot, h * 0.48);
    ctx.lineTo(-wBot, h * 0.48);
    ctx.closePath();
    ctx.fill();

    // Inner bright flame dot
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, h * 0.22, size * 0.19 * flicker, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawHeartStarlight(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    color: string,
    alpha: number
  ): void {
    ctx.save();
    ctx.translate(x, y);

    const haloR = size * 2.1;
    ctx.globalAlpha = alpha * 0.55;
    ctx.drawImage(
      color === '#fbcfe8' ? this.glowSprites.pink : this.glowSprites.gold,
      -haloR,
      -haloR,
      haloR * 2,
      haloR * 2
    );

    ctx.globalAlpha = alpha * 0.94;
    ctx.fillStyle = color;
    const s = size * 0.55;
    ctx.beginPath();
    ctx.moveTo(0, s * 0.9);
    ctx.bezierCurveTo(-s * 1.5, -s * 0.1, -s * 1.4, -s * 1.45, 0, -s * 0.55);
    ctx.bezierCurveTo(s * 1.4, -s * 1.45, s * 1.5, -s * 0.1, 0, s * 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private renderChromaticGlitch(
    ctx: CanvasRenderingContext2D,
    center: Vec2,
    radius: number,
    w: number,
    h: number
  ): void {
    const power = clamp(this.chromaticAberration, 0, 1.5);
    const shift = power * 14;

    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // Red-shifted lunar chromatic split ghost
    ctx.globalAlpha = 0.28 * power;
    ctx.fillStyle = 'rgba(255, 40, 80, 0.7)';
    ctx.beginPath();
    ctx.arc(center.x - shift, center.y, radius * 1.04, 0, Math.PI * 2);
    ctx.fill();

    // Cyan-shifted lunar chromatic split ghost
    ctx.fillStyle = 'rgba(40, 220, 255, 0.7)';
    ctx.beginPath();
    ctx.arc(center.x + shift, center.y, radius * 1.04, 0, Math.PI * 2);
    ctx.fill();

    // Brief horizontal RGB glitch slices
    ctx.globalAlpha = 0.18 * power;
    for (let i = 0; i < 6; i++) {
      const gy = (Math.sin(this.elapsedWall * 90 + i * 3.1) * 0.5 + 0.5) * h;
      const gh = 2 + (i % 3) * 3;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 60, 90, 0.7)' : 'rgba(60, 230, 255, 0.7)';
      ctx.fillRect(0, gy, w, gh);
    }

    ctx.restore();
  }

  /** Layer 3: Dreamy dark mirror-like cosmic ocean + distant mountain peaks & pine silhouettes */
  private renderCosmicOceanAndLandscape(
    ctx: CanvasRenderingContext2D,
    snap: TimelineSnapshot,
    fullCenter: Vec2,
    moonR: number,
    w: number,
    h: number,
    horizonY: number
  ): void {
    const oceanH = h - horizonY;
    const t = this.elapsedWall;

    // 1) Mirror Ocean Base
    const waterGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    if (snap.stormIntensity > 0.2) {
      const s = snap.stormIntensity;
      waterGrad.addColorStop(0, `rgb(${Math.round(lerp(10, 36, s))}, ${Math.round(lerp(18, 11, s))}, ${Math.round(lerp(38, 28, s))})`);
      waterGrad.addColorStop(1, '#02040a');
    } else {
      waterGrad.addColorStop(0, '#091529');
      waterGrad.addColorStop(0.4, '#050b18');
      waterGrad.addColorStop(1, '#02040a');
    }
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, horizonY, w, oceanH + 20);

    // 2) Painterly Shimmering Moonlight Reflection Columns on Mirror Ocean
    const drawWaterReflection = (rx: number, widthScale: number, color: string, strength: number) => {
      if (strength <= 0.02) return;
      ctx.save();

      // Soft vertical reflected moonlight glow column
      const colW = moonR * widthScale;
      const bloom = ctx.createRadialGradient(rx, horizonY + oceanH * 0.08, 4, rx, horizonY + oceanH * 0.28, colW * 2.35);
      bloom.addColorStop(0, color.replace('ALPHA', (0.38 * strength).toFixed(3)));
      bloom.addColorStop(0.45, color.replace('ALPHA', (0.16 * strength).toFixed(3)));
      bloom.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bloom;
      ctx.fillRect(rx - colW * 2.6, horizonY, colW * 5.2, oceanH);

      // Feathered horizontal water wave glints (tapered at ends)
      const rows = this.isSoftwareGpu ? 10 : 18;
      for (let i = 0; i < rows; i++) {
        const frac = i / rows;
        const ry = horizonY + 3 + Math.pow(frac, 1.15) * (oceanH - 6);
        const wave = Math.sin(t * 1.9 + i * 1.35) * (5 + frac * 15);
        const barW = colW * (1.18 - frac * 0.35) * (0.55 + 0.45 * Math.sin(t * 1.4 + i * 1.7));
        const alpha = (1 - frac * 0.8) * 0.36 * strength;
        const x0 = rx - barW * 0.5 + wave;
        const x1 = rx + barW * 0.5 + wave;
        const lineGrad = ctx.createLinearGradient(x0, ry, x1, ry);
        lineGrad.addColorStop(0, 'rgba(0,0,0,0)');
        lineGrad.addColorStop(0.5, color.replace('ALPHA', alpha.toFixed(3)));
        lineGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = lineGrad;
        ctx.fillRect(x0, ry, barW, 1.4 + frac * 1.5);
      }
      ctx.restore();
    };

    const center = this.getMoonCenter();
    if (snap.fullMoonVisible) {
      const refColor =
        snap.kintsugiGlow > 0.2
          ? 'rgba(253, 224, 130, ALPHA)'
          : snap.stormIntensity > 0.3
            ? 'rgba(251, 146, 130, ALPHA)'
            : 'rgba(244, 238, 220, ALPHA)';
      drawWaterReflection(
        fullCenter.x,
        1.55,
        refColor,
        clamp(snap.fullMoonOpacity * (0.85 + snap.kintsugiGlow * 0.4 + snap.fusionFlash * 0.8), 0, 1.5)
      );
    } else if (snap.phase === 1 || snap.phase === 2) {
      const m1 = this.moonTransformToScreen(snap.moon1, center);
      const m2 = this.moonTransformToScreen(snap.moon2, center);
      drawWaterReflection(m1.x, 1.15, 'rgba(186, 220, 255, ALPHA)', snap.moon1.opacity * 0.85);
      drawWaterReflection(m2.x, 0.9, 'rgba(253, 214, 132, ALPHA)', snap.moon2.opacity * 0.65);
    } else {
      drawWaterReflection(center.x, 0.9, 'rgba(200, 218, 255, ALPHA)', 0.35 + this.holdProgress * 0.5);
    }

    // 3) Subtle Horizon Mist Glow
    ctx.save();
    const mist = ctx.createLinearGradient(0, horizonY - 22, 0, horizonY + 18);
    mist.addColorStop(0, 'rgba(147, 197, 253, 0)');
    mist.addColorStop(0.5, snap.kintsugiGlow > 0.3 ? 'rgba(253, 224, 130, 0.14)' : 'rgba(147, 197, 253, 0.11)');
    mist.addColorStop(1, 'rgba(5, 10, 24, 0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, horizonY - 22, w, 40);
    ctx.restore();

    // 4) Distant Mountain Peaks Silhouette (Bottom ~5% scale)
    const drawMountainLayer = (peaks: MountainPeak[], fill: string, parallaxMult: number, baseY: number) => {
      ctx.save();
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(-40, baseY + 4);
      for (const pk of peaks) {
        const px = pk.x * (w + 80) - 40 + this.camX * parallaxMult;
        const py = baseY - pk.h * h;
        ctx.lineTo(px, py);
      }
      ctx.lineTo(w + 40, baseY + 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    drawMountainLayer(this.farMountains, '#060c1b', 0.25, horizonY + 2);
    drawMountainLayer(this.nearMountains, '#03060f', 0.52, horizonY + 4);

    // 5) Distant Pine Tree Silhouettes flanking the shores
    ctx.save();
    for (const tree of this.pineTrees) {
      const tx = tree.x * w + this.camX * (tree.layer === 1 ? 0.62 : 0.42);
      const baseY = horizonY + 4;
      const th = tree.height * (this.isPortrait ? 0.78 : 1);
      const tw = tree.width * (this.isPortrait ? 0.8 : 1);

      ctx.fillStyle = tree.layer === 1 ? '#02040a' : '#050915';
      // 3-tier crisp pine silhouette
      for (let tier = 0; tier < 3; tier++) {
        const tierTop = baseY - th + tier * th * 0.24;
        const tierBot = baseY - th * (0.45 - tier * 0.22);
        const halfW = tw * (0.48 + tier * 0.34);
        ctx.beginPath();
        ctx.moveTo(tx, tierTop);
        ctx.lineTo(tx - halfW, tierBot);
        ctx.lineTo(tx + halfW, tierBot);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillRect(tx - 0.8, baseY - th * 0.16, 1.6, th * 0.18);
    }
    ctx.restore();

    // 5b) Soft Aurora sheen + Interactive Elliptical Moonlight Ocean Ripples
    if (snap.auroraIntensity > 0.1) {
      ctx.save();
      const auroraReflect = ctx.createLinearGradient(0, horizonY, 0, horizonY + oceanH * 0.65);
      const arCol =
        snap.stormIntensity > 0.35
          ? 'rgba(225, 29, 72, 0.07)'
          : snap.kintsugiGlow > 0.35
            ? 'rgba(251, 191, 36, 0.08)'
            : 'rgba(52, 211, 153, 0.07)';
      auroraReflect.addColorStop(0, arCol);
      auroraReflect.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = auroraReflect;
      ctx.fillRect(0, horizonY, w, oceanH * 0.65);
      ctx.restore();
    }

    if (this.oceanRipples.length > 0) {
      ctx.save();
      for (const rip of this.oceanRipples) {
        const p = rip.age / rip.maxAge;
        const alpha = (1 - p) * 0.45;
        const rx = 8 + easeOutCubic(p) * rip.maxRx;
        const ry = rx * 0.22;
        ctx.strokeStyle = `rgba(253, 224, 130, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.25 * (1 - p * 0.6);
        ctx.beginPath();
        ctx.ellipse(rip.x, rip.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Subtle crisp horizon waterline
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(0, horizonY, w, 1);
  }
}
