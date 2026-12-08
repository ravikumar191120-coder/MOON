import React, { useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { CHAPTER_DEFINITIONS } from '../engine/timeline';

interface ChapterTimelineBarProps {
  visible: boolean;
  cinemaMode: boolean;
  t: number;
  progressFraction: number;
  currentPhase: 0 | 1 | 2 | 3 | 4 | 5;
  isPaused: boolean;
  sandboxActive: boolean;
  onSeek: (seconds: number) => void;
  onTogglePause: () => void;
}

function formatTime(sec: number): string {
  const clamped = Math.max(0, Math.min(40, Math.floor(sec)));
  const s = clamped < 10 ? `0${clamped}` : `${clamped}`;
  return `00:${s}`;
}

export const ChapterTimelineBar: React.FC<ChapterTimelineBarProps> = ({
  visible,
  cinemaMode,
  t,
  progressFraction,
  currentPhase,
  isPaused,
  sandboxActive,
  onSeek,
  onTogglePause,
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const [isPinnedOpen, setIsPinnedOpen] = useState(false);

  if (!visible) return null;

  // Adaptive 4-in-1 behavior:
  // - Pure Cinema hides all chrome
  // - During active playback (0-40s): whisper-thin hairline top progress thread; expands smoothly on hover/tap
  // - In Finale (40s+): unlocks cleanly so users can jump to any act or scrub effortlessly
  const expanded = !cinemaMode && (isHovered || isPinnedOpen || sandboxActive || isPaused);

  return (
    <nav
      aria-label="Chapter timeline"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`fixed inset-x-0 top-0 z-30 transition-opacity duration-500 ${
        cinemaMode ? 'opacity-0 pointer-events-none' : 'opacity-100 pointer-events-auto'
      }`}
    >
      {/* Whisper-thin hairline constellation thread at very top edge (always visible when not in Pure Cinema) */}
      <div
        onClick={() => setIsPinnedOpen((prev) => !prev)}
        className="relative w-full h-3 flex items-start cursor-pointer group"
        title="Show or hide chapter timeline"
      >
        <div className="w-full h-[2px] bg-amber-100/12 relative overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-sky-300/80 via-amber-200 to-amber-400 origin-left transition-transform duration-200"
            style={{ transform: `scaleX(${progressFraction})` }}
          />
        </div>
        {/* 5 tiny glowing star-dots along the hairline marking each chapter */}
        {CHAPTER_DEFINITIONS.map((ch) => {
          const leftPct = (ch.startTime / 40) * 100;
          const reached = t >= ch.startTime - 0.1;
          return (
            <span
              key={ch.id}
              aria-hidden="true"
              style={{ left: `${leftPct}%` }}
              className={`absolute top-0 -translate-x-1/2 -translate-y-[1px] w-1.5 h-1.5 rounded-full transition-colors ${
                reached ? 'bg-amber-200 shadow-[0_0_8px_rgba(253,224,130,0.9)]' : 'bg-slate-400/40'
              }`}
            />
          );
        })}
      </div>

      {/* Expandable Sleek Glassmorphic Constellation Chapter Bar */}
      <div
        className={`mx-auto max-w-3xl pl-3 pr-[6.75rem] sm:pl-6 sm:pr-32 lg:px-6 transition-all duration-300 ${
          expanded
            ? 'opacity-100 translate-y-1 pointer-events-auto'
            : 'opacity-0 -translate-y-2 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-1.5 sm:gap-3 px-2 sm:px-4 py-1.5 rounded-full border border-amber-100/18 bg-[#050918]/82 shadow-[0_10px_32px_rgba(0,0,0,0.55)]">
          {/* Play / Pause */}
          <button
            type="button"
            onClick={onTogglePause}
            aria-label={isPaused ? 'Resume story' : 'Pause story'}
            className="flex items-center justify-center w-8 h-8 sm:w-10 sm:h-10 rounded-full text-amber-100/90 hover:text-amber-50 hover:bg-amber-200/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 transition-colors shrink-0 cursor-pointer"
          >
            {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
          </button>

          {/* 5 Interactive Chapter Star-Nodes + Subtle Scrubber */}
          <div className="flex-1 flex flex-col gap-1 min-w-0">
            <div className="flex items-center justify-between gap-0.5 sm:gap-1">
              {CHAPTER_DEFINITIONS.map((ch) => {
                const isActive = currentPhase === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => onSeek(ch.startTime)}
                    aria-current={isActive ? 'step' : undefined}
                    className={`flex items-center justify-center gap-1.5 px-1.5 sm:px-2 py-1 rounded-full text-[11px] sm:text-xs font-ui tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-300 ${
                      isActive
                        ? 'text-amber-100 bg-amber-300/15'
                        : 'text-slate-300/75 hover:text-amber-100'
                    }`}
                  >
                    <span className="font-celestial text-[10px] text-amber-300/90">{ch.roman}</span>
                    <span className="hidden md:inline">{ch.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Fine Interactive Scrubber Rail */}
            <input
              type="range"
              aria-label="Scrub celestial timeline"
              min={0}
              max={40.2}
              step={0.1}
              value={Math.min(40.2, t)}
              onChange={(e) => onSeek(Number.parseFloat(e.target.value))}
              className="celestial-scrubber w-full h-1.5 cursor-pointer"
            />
          </div>

          {/* Quiet Tabular Timestamp */}
          <span className="hidden sm:inline font-ui tabular-nums text-[11px] text-slate-300/80 whitespace-nowrap shrink-0 pr-1">
            {formatTime(t)} / 00:40
          </span>
        </div>
      </div>
    </nav>
  );
};
