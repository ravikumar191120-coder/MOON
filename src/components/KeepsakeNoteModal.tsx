import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface KeepsakeNoteModalProps {
  open: boolean;
  onClose: () => void;
}

export const KeepsakeNoteModal: React.FC<KeepsakeNoteModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="keepsake-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-[#02040b]/78"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md rounded-2xl border border-amber-200/30 bg-gradient-to-b from-[#0b1128]/96 to-[#050814]/98 px-7 py-8 sm:px-9 sm:py-10 text-center shadow-[0_24px_80px_rgba(0,0,0,0.75)]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close keepsake note"
          className="absolute top-3.5 right-3.5 flex items-center justify-center w-10 h-10 rounded-full text-amber-100/70 hover:text-amber-100 hover:bg-amber-200/10 focus-visible:outline-2 focus-visible:outline-amber-300 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Gold-foil lunar seal emblem */}
        <div className="mx-auto mb-5 flex items-center justify-center w-14 h-14 rounded-full border border-amber-300/40 bg-amber-300/8">
          <svg
            viewBox="0 0 48 48"
            className="w-8 h-8 text-amber-200"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="24" cy="24" r="16" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.65" />
            <path
              d="M27.5 11.5A12.5 12.5 0 1 0 36.5 31A10.2 10.2 0 1 1 27.5 11.5Z"
              fill="currentColor"
              fillOpacity="0.88"
            />
            <path
              d="M14 24L24 22L34 25M24 12L23 24L26 36"
              stroke="#fef08a"
              strokeWidth="1.1"
              strokeLinecap="round"
              strokeOpacity="0.8"
            />
          </svg>
        </div>

        <p className="font-ui text-[11px] tracking-[0.2em] text-amber-200/75">
          [ 18 • II • MMVIII ] · [ 4 • VII • MMVIII ]
        </p>

        <h2
          id="keepsake-title"
          className="mt-3 font-celestial text-xl sm:text-2xl tracking-[0.08em] text-amber-100 text-glow-gold text-balance"
        >
          Written in Gold Light
        </h2>

        <div className="mx-auto my-5 w-16 h-px bg-gradient-to-r from-transparent via-amber-300/55 to-transparent" />

        <div className="space-y-3.5 font-poetic italic text-lg sm:text-xl leading-relaxed text-amber-50/92">
          <p>Ninety-three percent brilliance. Four percent quiet spark.</p>
          <p>
            Every storm that tried to shatter us only taught the gold where to
            shine.
          </p>
          <p className="text-amber-200/95">
            One sky. One gravity. Forever whole.
          </p>
        </div>

        <p className="mt-7 font-ui text-xs tracking-[0.14em] text-slate-300/70">
          49th Night · 186th Evening · Eternal Full Moon
        </p>
      </div>
    </div>
  );
};
