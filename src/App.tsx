import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Flame,
  MailOpen,
  RotateCcw,
  Send,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ChapterTimelineBar } from './components/ChapterTimelineBar';
import { KeepsakeNoteModal } from './components/KeepsakeNoteModal';
import { CelestialAudioEngine } from './engine/audio';
import { CosmicEngine, EngineTelemetry } from './engine/renderer';
import { CHAPTER_DEFINITIONS } from './engine/timeline';

const HOLD_DURATION_MS = 1500;
const RING_RADIUS = 62;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const INITIAL_TELEMETRY: EngineTelemetry = {
  phase: 0,
  phaseName: 'locked',
  captionId: 'none',
  t: 0,
  progressFraction: 0,
  sandboxActive: false,
  lanternCount: 0,
  wishLanternCount: 0,
  sandboxShotsFired: 0,
  isPaused: false,
  actTitle: null,
  microWhisper: null,
  microWhisperOpacity: 0,
  letterboxProgress: 0,
  moon1Screen: { x: 380, y: 380 },
  moon2Screen: { x: 1060, y: 380 },
  moonRadius: 100,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<CosmicEngine | null>(null);
  const audioRef = useRef<CelestialAudioEngine | null>(null);
  const wishInputRef = useRef<HTMLInputElement | null>(null);

  const [telemetry, setTelemetry] = useState<EngineTelemetry>(INITIAL_TELEMETRY);
  const [holdProgress, setHoldProgress] = useState(0);
  const [isHolding, setIsHolding] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [wishComposerOpen, setWishComposerOpen] = useState(false);
  const [wishDraft, setWishDraft] = useState('');
  const [keepsakeOpen, setKeepsakeOpen] = useState(false);

  const holdActiveRef = useRef(false);
  const holdStartRef = useRef(0);
  const holdRafRef = useRef<number | null>(null);

  // Mount canvas & 60fps physics engine strictly once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const audio = new CelestialAudioEngine();
    audioRef.current = audio;

    const engine = new CosmicEngine(canvas, audio, (next) => {
      setTelemetry(next);
    });
    engineRef.current = engine;
    engine.start();

    const handleResize = () => engine.resize();
    window.addEventListener('resize', handleResize);

    // Support ?autostart=1 and optional &t=<seconds> for deterministic testing
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      const startSec = Number.parseFloat(params.get('t') || '0');
      const safeStart = Number.isFinite(startSec) && startSec >= 0 ? startSec : 0;
      engine.unlockAndPlay(safeStart);
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      if (holdRafRef.current !== null) cancelAnimationFrame(holdRafRef.current);
      engine.stop();
      audio.dispose();
    };
  }, []);

  // Keyboard shortcuts for cinema playback & quick act navigation
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (telemetry.phase === 0) return;

      if (e.key === ' ' && !keepsakeOpen && !wishComposerOpen) {
        e.preventDefault();
        engineRef.current?.togglePaused();
      } else if (e.key.toLowerCase() === 'c' && !keepsakeOpen && !wishComposerOpen) {
        setCinemaMode((prev) => !prev);
      } else if (e.key >= '1' && e.key <= '5' && !keepsakeOpen && !wishComposerOpen) {
        const idx = Number.parseInt(e.key, 10) - 1;
        const ch = CHAPTER_DEFINITIONS[idx];
        if (ch) engineRef.current?.seekTo(ch.startTime);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [telemetry.phase, keepsakeOpen, wishComposerOpen]);

  // Focus wish input cleanly when composer opens
  useEffect(() => {
    if (wishComposerOpen) {
      const id = window.setTimeout(() => wishInputRef.current?.focus(), 60);
      return () => clearTimeout(id);
    }
  }, [wishComposerOpen]);

  // Hold-to-Align 1.5s golden ring progression
  const cancelHold = useCallback(() => {
    holdActiveRef.current = false;
    setIsHolding(false);
    if (holdRafRef.current !== null) {
      cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
    setHoldProgress(0);
    engineRef.current?.setHoldProgress(0);
  }, []);

  const startHold = useCallback(() => {
    if (telemetry.phase !== 0 || holdActiveRef.current) return;
    audioRef.current?.init();
    holdActiveRef.current = true;
    setIsHolding(true);
    holdStartRef.current = performance.now();

    const tick = (now: number) => {
      if (!holdActiveRef.current) return;
      const elapsed = now - holdStartRef.current;
      const p = Math.min(1, elapsed / HOLD_DURATION_MS);
      setHoldProgress(p);
      engineRef.current?.setHoldProgress(p);

      if (p >= 1) {
        holdActiveRef.current = false;
        setIsHolding(false);
        setHoldProgress(0);
        holdRafRef.current = null;
        engineRef.current?.unlockAndPlay(0);
        return;
      }
      holdRafRef.current = requestAnimationFrame(tick);
    };

    holdRafRef.current = requestAnimationFrame(tick);
  }, [telemetry.phase]);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    engineRef.current?.handlePointerMove(e.clientX, e.clientY);
  }, []);

  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement;
      if (target.closest('button, input, nav, [role="dialog"], form')) return;
      engineRef.current?.handlePointerMove(e.clientX, e.clientY);

      // Tapping directly on the radiant Kintsugi Moon Core in Phase 5 unfurls the Secret Keepsake Note
      if (
        telemetry.sandboxActive &&
        !keepsakeOpen &&
        !wishComposerOpen &&
        engineRef.current?.isPointInsideKintsugiMoon(e.clientX, e.clientY)
      ) {
        setKeepsakeOpen(true);
        return;
      }

      if (telemetry.sandboxActive && !keepsakeOpen) {
        engineRef.current?.launchSandboxStar(e.clientX, e.clientY);
      }
    },
    [telemetry.sandboxActive, keepsakeOpen, wishComposerOpen]
  );

  const handleToggleMute = useCallback(() => {
    audioRef.current?.init();
    const muted = audioRef.current?.toggleMute() ?? false;
    setIsMuted(muted);
  }, []);

  const handleReplay = useCallback(() => {
    setWishComposerOpen(false);
    setKeepsakeOpen(false);
    engineRef.current?.replay();
  }, []);

  const handleSeek = useCallback((seconds: number) => {
    engineRef.current?.seekTo(seconds);
  }, []);

  const handleTogglePause = useCallback(() => {
    engineRef.current?.togglePaused();
  }, []);

  const handleWishSubmit = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!wishDraft.trim()) return;
      const launched = engineRef.current?.launchWishLantern(wishDraft);
      if (launched) {
        setWishDraft('');
        setWishComposerOpen(false);
      }
    },
    [wishDraft]
  );

  const handleHoldKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
        e.preventDefault();
        startHold();
      }
    },
    [startHold]
  );

  const handleHoldKeyUp = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        cancelHold();
      }
    },
    [cancelHold]
  );

  const ringOffset = RING_CIRCUMFERENCE * (1 - holdProgress);
  const isLocked = telemetry.phase === 0;
  const showPhase1Dual = telemetry.captionId === 'phase1_dual';
  const showPhase2Fusion = telemetry.captionId === 'phase2_fusion';
  const showPhase3Storm = telemetry.captionId === 'phase3_storm';
  const showPhase4Kintsugi = telemetry.captionId === 'phase4_kintsugi';
  const showPhase5Eternal = telemetry.captionId === 'phase5_eternal';

  return (
    <main
      className="relative w-screen h-screen overflow-hidden bg-[#03050d] select-none"
      data-testid="cosmic-stage"
      data-phase={telemetry.phaseName}
      data-time={telemetry.t.toFixed(1)}
      data-sandbox={telemetry.sandboxActive ? 'true' : 'false'}
      data-lantern-count={String(telemetry.lanternCount)}
      data-wish-count={String(telemetry.wishLanternCount)}
      data-shots-fired={String(telemetry.sandboxShotsFired)}
      data-paused={telemetry.isPaused ? 'true' : 'false'}
      data-cinema-mode={cinemaMode ? 'true' : 'false'}
      data-keepsake-open={keepsakeOpen ? 'true' : 'false'}
      onPointerMove={handlePointerMove}
      onPointerDown={handleStagePointerDown}
    >
      {/* Full-bleed 60fps HTML5 Cosmic Canvas */}
      <canvas
        ref={canvasRef}
        data-testid="cosmic-canvas"
        aria-label="Interactive celestial sky animation"
        className={`block w-full h-full ${telemetry.sandboxActive ? 'cursor-crosshair' : 'cursor-default'}`}
      />

      {/* Widescreen 2.39:1 Cinema Letterbox Bars (engage smoothly during film, retract for sandbox finale) */}
      <div
        aria-hidden="true"
        className="fixed inset-x-0 top-0 h-5 sm:h-8 bg-[#020308] pointer-events-none z-10 origin-top transition-transform duration-300"
        style={{ transform: `scaleY(${telemetry.letterboxProgress})` }}
      />
      <div
        aria-hidden="true"
        className="fixed inset-x-0 bottom-0 h-5 sm:h-8 bg-[#020308] pointer-events-none z-10 origin-bottom transition-transform duration-300"
        style={{ transform: `scaleY(${telemetry.letterboxProgress})` }}
      />

      {/* Adaptive 4-in-1 Constellation Chapter Timeline Bar */}
      <ChapterTimelineBar
        visible={!isLocked}
        cinemaMode={cinemaMode}
        t={telemetry.t}
        progressFraction={telemetry.progressFraction}
        currentPhase={telemetry.phase}
        isPaused={telemetry.isPaused}
        sandboxActive={telemetry.sandboxActive}
        onSeek={handleSeek}
        onTogglePause={handleTogglePause}
      />

      {/* Minimal Top-Right Controls: Pure Cinema Toggle & Audio Control */}
      <div className="fixed top-3.5 right-3 sm:top-5 sm:right-6 z-40 flex items-center gap-1.5 sm:gap-2">
        {!isLocked && (
          <button
            type="button"
            onClick={() => setCinemaMode((prev) => !prev)}
            aria-label={cinemaMode ? 'Show controls' : 'Pure cinema mode'}
            title={cinemaMode ? 'Show controls (C)' : 'Pure cinema mode (C)'}
            className={`flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-full border border-amber-100/20 bg-[#060a18]/78 text-amber-100/80 hover:text-amber-100 hover:border-amber-200/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 transition-all cursor-pointer ${
              cinemaMode ? 'opacity-25 hover:opacity-100' : 'opacity-100'
            }`}
          >
            {cinemaMode ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          </button>
        )}

        <button
          type="button"
          onClick={handleToggleMute}
          aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
          className={`flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-full border border-amber-100/20 bg-[#060a18]/78 text-amber-100/80 hover:text-amber-100 hover:border-amber-200/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 transition-all cursor-pointer ${
            cinemaMode ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
      </div>

      {/* ================================================================= */}
      {/* FLEETING ACT TITLE CARDS & WHISPER-SHORT EMOTIONAL MICRO-BEATS    */}
      {/* ================================================================= */}
      <div
        aria-live="polite"
        className="fixed inset-x-0 top-[10.5%] sm:top-[11.5%] z-10 pointer-events-none px-6 flex flex-col items-center text-center"
      >
        {telemetry.actTitle && (
          <div
            style={{ opacity: telemetry.actTitle.opacity }}
            className="transition-opacity duration-300"
          >
            <p className="font-ui text-[10px] sm:text-[11px] tracking-[0.28em] text-amber-200/75">
              {telemetry.actTitle.roman}
            </p>
            <p className="mt-1 font-celestial text-sm sm:text-lg tracking-[0.2em] text-amber-50/92 text-glow-gold">
              {telemetry.actTitle.title}
            </p>
          </div>
        )}

        {!telemetry.actTitle && telemetry.microWhisper && (
          <p
            style={{ opacity: telemetry.microWhisperOpacity }}
            className="font-poetic italic text-lg sm:text-2xl tracking-wide text-amber-100/90 text-glow-gold transition-opacity duration-300"
          >
            “{telemetry.microWhisper}”
          </p>
        )}
      </div>

      {/* ================================================================= */}
      {/* PHASE 0: THE LOCK SCREEN — INTERACTIVE PRESS & HOLD STAR RING     */}
      {/* ================================================================= */}
      <section
        aria-label="Start experience"
        aria-hidden={!isLocked}
        className={`fixed inset-0 z-20 flex flex-col items-center justify-center px-6 transition-all duration-1000 ${
          isLocked ? 'opacity-100 visible pointer-events-auto' : 'opacity-0 invisible pointer-events-none scale-105'
        }`}
      >
        <div className="flex flex-col items-center mt-48 sm:mt-56">
          {/* Interactive Golden Progress Ring + Glassmorphic Hold Trigger */}
          <div className="relative flex items-center justify-center">
            <svg
              className="w-36 h-36 -rotate-90 pointer-events-none"
              viewBox="0 0 140 140"
              aria-hidden="true"
            >
              <circle
                cx="70"
                cy="70"
                r={RING_RADIUS}
                fill="none"
                stroke="rgba(253, 224, 130, 0.22)"
                strokeWidth="1.5"
              />
              <circle
                cx="70"
                cy="70"
                r={RING_RADIUS}
                fill="none"
                stroke="url(#goldRingGrad)"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={ringOffset}
              />
              <defs>
                <linearGradient id="goldRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#93c5fd" />
                  <stop offset="50%" stopColor="#fde68a" />
                  <stop offset="100%" stopColor="#f59e0b" />
                </linearGradient>
              </defs>
            </svg>

            <button
              type="button"
              onPointerDown={startHold}
              onPointerUp={cancelHold}
              onPointerLeave={cancelHold}
              onPointerCancel={cancelHold}
              onKeyDown={handleHoldKeyDown}
              onKeyUp={handleHoldKeyUp}
              aria-label="Press and hold to align the 2008 sky"
              className={`absolute inset-3 rounded-full flex flex-col items-center justify-center text-center px-3 border transition-transform duration-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-300 ${
                isHolding
                  ? 'scale-95 border-amber-300/75 bg-[#1b150c]/80 shadow-[0_0_36px_rgba(251,191,36,0.32)]'
                  : 'scale-100 border-amber-100/25 bg-[#080d22]/75 hover:border-amber-200/45 hover:bg-[#0d1534]/80 shadow-[inset_0_1px_1px_rgba(255,255,255,0.12)]'
              }`}
            >
              <span className="font-celestial text-[11px] tracking-[0.22em] text-amber-100/95">
                {isHolding ? `${Math.round(holdProgress * 100)}%` : 'HOLD'}
              </span>
              <span className="font-poetic italic text-xs text-slate-200/80 mt-0.5">
                MMVIII
              </span>
            </button>
          </div>

          <p className="mt-6 font-poetic italic text-lg sm:text-xl text-amber-50/90 text-center text-glow-gold tracking-wide max-w-xs sm:max-w-md">
            Press &amp; Hold to Align the 2008 Sky ✨
          </p>
          <p className="mt-2 font-ui text-xs text-slate-300/65 tracking-wider">
            Hold for 1.5 seconds · Best experienced with sound
          </p>
        </div>
      </section>

      {/* ================================================================= */}
      {/* PHASE 1: ASTRONOMICAL CRYPTOGRAPHY & DUAL MOON SUBTITLES (0-9s)   */}
      {/* ================================================================= */}
      <div
        aria-live="polite"
        className={`fixed inset-x-0 bottom-[15%] sm:bottom-[17%] z-10 pointer-events-none px-4 sm:px-10 md:px-16 celestial-fade ${
          showPhase1Dual ? 'celestial-visible' : 'celestial-hidden'
        }`}
      >
        <div className="mx-auto max-w-6xl grid grid-cols-2 gap-4 sm:gap-12 items-start">
          {/* 18 Feb 2008 — 93% Waxing Gibbous (Aquarius) */}
          <div className="flex flex-col items-center text-center px-1 sm:px-4">
            <h2 className="font-celestial text-xs sm:text-base md:text-lg tracking-[0.18em] text-sky-100 text-glow-silver whitespace-nowrap">
              [ 18 • II • MMVIII ]
            </h2>
            <p className="mt-1 font-ui text-[10px] sm:text-xs tracking-[0.14em] text-sky-200/75">
              49th Night of the Year
            </p>
            <p className="mt-2 sm:mt-3 font-poetic italic text-sm sm:text-xl md:text-2xl leading-snug text-slate-100/95 text-glow-silver max-w-[16rem] sm:max-w-sm">
              “A late winter soul, born 93% luminous...”
            </p>
          </div>

          {/* 4 July 2008 — 4% Waxing Crescent (Cancer) */}
          <div className="flex flex-col items-center text-center px-1 sm:px-4">
            <h2 className="font-celestial text-xs sm:text-base md:text-lg tracking-[0.18em] text-amber-100 text-glow-gold whitespace-nowrap">
              [ 4 • VII • MMVIII ]
            </h2>
            <p className="mt-1 font-ui text-[10px] sm:text-xs tracking-[0.14em] text-amber-200/75">
              186th Evening of the Year
            </p>
            <p className="mt-2 sm:mt-3 font-poetic italic text-sm sm:text-xl md:text-2xl leading-snug text-amber-50/95 text-glow-gold max-w-[16rem] sm:max-w-sm">
              “...and a monsoon whisper, holding the missing 4% spark.”
            </p>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* PHASES 2, 3, 4: SINGLE-CENTER CINEMATIC POETIC CAPTIONS           */}
      {/* ================================================================= */}
      <div className="fixed inset-x-0 bottom-[16%] sm:bottom-[17%] z-10 pointer-events-none px-6 flex justify-center">
        <div className="relative w-full max-w-2xl min-h-[4.5rem] flex items-center justify-center text-center">
          {/* Phase 2 Fusion Caption */}
          <p
            className={`absolute inset-x-0 font-poetic italic text-xl sm:text-2xl md:text-3xl leading-relaxed text-amber-50 text-glow-gold text-balance celestial-fade ${
              showPhase2Fusion ? 'celestial-visible' : 'celestial-hidden'
            }`}
          >
            “Two incomplete phases... merged into one eternal Full Moon.”
          </p>

          {/* Phase 3 Storm Caption */}
          <p
            className={`absolute inset-x-0 font-poetic italic text-xl sm:text-2xl md:text-3xl leading-relaxed text-rose-100 text-glow-silver text-balance celestial-fade ${
              showPhase3Storm ? 'celestial-visible' : 'celestial-hidden'
            }`}
          >
            “Even when the universe hurls its darkest storms to break it apart...”
          </p>

          {/* Phase 4 Kintsugi Caption */}
          <p
            className={`absolute inset-x-0 font-poetic italic text-xl sm:text-2xl md:text-3xl leading-relaxed text-amber-100 text-glow-gold text-balance celestial-fade ${
              showPhase4Kintsugi ? 'celestial-visible' : 'celestial-hidden'
            }`}
          >
            “...every broken piece returns home, sealed in unbreakable gold.”
          </p>
        </div>
      </div>

      {/* ================================================================= */}
      {/* PHASE 5: ETERNAL POETIC OVERLAY & INTERACTIVE SANDBOX CONTROLS    */}
      {/* ================================================================= */}
      <section
        aria-label="Eternal finale"
        className={`fixed inset-x-0 bottom-0 pt-10 pb-5 sm:pt-12 sm:pb-7 z-20 flex flex-col items-center text-center px-5 pointer-events-none bg-gradient-to-t from-[#02040b]/88 via-[#030612]/52 to-transparent celestial-fade ${
          showPhase5Eternal ? 'celestial-visible' : 'celestial-hidden'
        }`}
      >
        <div className="max-w-2xl w-full flex flex-col items-center">
          <h1 className="font-celestial text-lg sm:text-2xl md:text-[1.75rem] tracking-[0.09em] text-amber-100 text-glow-gold text-balance">
            93% + 4% = Our Infinite Full Moon.
          </h1>
          <p className="mt-1.5 font-poetic italic text-base sm:text-xl md:text-2xl text-amber-50/90 text-glow-gold text-balance">
            Broken by storms, healed in gold. Now and forever, unbreakable.
          </p>

          {/* Interactive Sandbox Controls (fade smoothly in at 40s, hidden cleanly in Pure Cinema) */}
          <div
            className={`mt-3.5 sm:mt-4 w-full flex flex-col items-center gap-2.5 celestial-fade ${
              telemetry.sandboxActive && !cinemaMode
                ? 'celestial-visible pointer-events-auto'
                : 'celestial-hidden pointer-events-none'
            }`}
          >
            {/* Inline Wish Lantern Composer */}
            {wishComposerOpen ? (
              <form
                onSubmit={handleWishSubmit}
                className="w-full max-w-md flex items-center gap-2 px-3 py-1.5 rounded-full border border-amber-200/40 bg-[#060b1c]/90 shadow-[0_8px_28px_rgba(0,0,0,0.65)]"
              >
                <input
                  ref={wishInputRef}
                  type="text"
                  maxLength={48}
                  value={wishDraft}
                  onChange={(e) => setWishDraft(e.target.value)}
                  placeholder="Write a wish to release into the sky..."
                  aria-label="Wish lantern message"
                  className="flex-1 bg-transparent px-2 py-1.5 font-poetic italic text-base sm:text-lg text-amber-50 placeholder:text-slate-400/75 focus:outline-none select-text"
                />
                <button
                  type="submit"
                  disabled={!wishDraft.trim()}
                  aria-label="Release wish lantern"
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-full bg-amber-300/20 border border-amber-300/45 font-ui text-xs tracking-wider text-amber-100 hover:bg-amber-300/30 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Release</span>
                  <Send className="w-3 h-3" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setWishComposerOpen(false)}
                  aria-label="Cancel wish"
                  className="flex items-center justify-center w-9 h-9 rounded-full text-slate-300/75 hover:text-amber-100 transition-colors shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </form>
            ) : (
              <p className="font-ui text-[11px] sm:text-xs tracking-[0.12em] text-amber-200/80">
                Tap sky for shooting stars · Tap the gold moon for keepsake
              </p>
            )}

            {/* Single-Line Interactive Action Row */}
            <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2.5">
              <button
                type="button"
                onClick={() => setWishComposerOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3 sm:px-4 py-2 rounded-full border border-amber-300/40 bg-amber-300/12 font-ui text-[11px] sm:text-sm tracking-[0.06em] sm:tracking-[0.08em] text-amber-100 hover:border-amber-200/75 hover:bg-amber-300/22 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Flame className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                <span>Release a Wish</span>
              </button>

              <button
                type="button"
                onClick={() => setKeepsakeOpen(true)}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3 sm:px-4 py-2 rounded-full border border-amber-100/25 bg-[#070c1c]/82 font-ui text-[11px] sm:text-sm tracking-[0.06em] sm:tracking-[0.08em] text-amber-100/95 hover:border-amber-200/60 hover:bg-amber-300/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MailOpen className="w-3.5 h-3.5 text-amber-200/90" aria-hidden="true" />
                <span>Keepsake</span>
              </button>

              <button
                type="button"
                onClick={handleReplay}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3 sm:px-4 py-2 rounded-full border border-amber-100/25 bg-[#070c1c]/82 font-ui text-[11px] sm:text-sm tracking-[0.06em] sm:tracking-[0.08em] text-amber-100/95 hover:border-amber-200/60 hover:bg-amber-300/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Replay</span>
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Ceremonial Dark-Velvet & Gold-Foil Secret Keepsake Note */}
      <KeepsakeNoteModal open={keepsakeOpen} onClose={() => setKeepsakeOpen(false)} />
    </main>
  );
}
