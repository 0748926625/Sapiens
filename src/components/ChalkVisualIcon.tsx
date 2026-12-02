import React from 'react';
import type { VisualSymbolId } from '../types/classroom';

export const VISUAL_SYMBOL_META: Record<
  VisualSymbolId,
  { label: string; fill: string; stroke: string; accent: string }
> = {
  'house-blue': { label: 'Maison bleue', fill: '#38BDF8', stroke: '#BAE6FD', accent: '#0C4A6E' },
  'house-red': { label: 'Maison rouge', fill: '#EF4444', stroke: '#FCA5A5', accent: '#7F1D1D' },
  'house-yellow': { label: 'Maison jaune', fill: '#FACC15', stroke: '#FEF08A', accent: '#713F12' },
  'house-purple': { label: 'Maison violette', fill: '#A855F7', stroke: '#E9D5FF', accent: '#581C87' },
  'house-green': { label: 'Maison verte', fill: '#22C55E', stroke: '#BBF7D0', accent: '#14532D' },
  'house-orange': { label: 'Maison orange', fill: '#F97316', stroke: '#FED7AA', accent: '#7C2D12' },
  'star-gold': { label: 'Étoile dorée', fill: '#FBBF24', stroke: '#FEF3C7', accent: '#78350F' },
  'circle-sky': { label: 'Disque bleu', fill: '#38BDF8', stroke: '#E0F2FE', accent: '#075985' },
  'square-emerald': { label: 'Carré vert', fill: '#34D399', stroke: '#D1FAE5', accent: '#065F46' },
  'triangle-rose': { label: 'Triangle rose', fill: '#FB7185', stroke: '#FFE4E6', accent: '#881337' },
  'apple-red': { label: 'Pomme rouge', fill: '#F87171', stroke: '#FEE2E2', accent: '#16A34A' },
  'diamond-violet': { label: 'Losange violet', fill: '#C084FC', stroke: '#F3E8FF', accent: '#581C87' },
  'book-teal': { label: 'Livre turquoise', fill: '#2DD4BF', stroke: '#CCFBF1', accent: '#115E59' },
  'heart-pink': { label: 'Cœur rose', fill: '#F472B6', stroke: '#FCE7F3', accent: '#9D174D' },
  'sun-amber': { label: 'Soleil ambre', fill: '#FBBF24', stroke: '#FEF3C7', accent: '#B45309' },
  'cube-indigo': { label: 'Cube indigo', fill: '#818CF8', stroke: '#E0E7FF', accent: '#312E81' },
};

export const ALL_VISUAL_SYMBOL_IDS = Object.keys(VISUAL_SYMBOL_META) as VisualSymbolId[];

interface ChalkVisualIconProps {
  symbol: VisualSymbolId;
  className?: string;
}

export const ChalkVisualIcon: React.FC<ChalkVisualIconProps> = ({
  symbol,
  className = 'w-10 h-10 sm:w-12 sm:h-12',
}) => {
  const meta = VISUAL_SYMBOL_META[symbol] ?? VISUAL_SYMBOL_META['house-blue'];

  if (symbol.startsWith('house-')) {
    return (
      <svg
        viewBox="0 0 64 64"
        aria-label={meta.label}
        className={`${className} drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)] shrink-0`}
      >
        <rect x="42" y="13" width="7" height="12" rx="1" fill={meta.fill} stroke={meta.stroke} strokeWidth="2" />
        <polygon
          points="32,8 6,31 58,31"
          fill={meta.fill}
          stroke={meta.stroke}
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <rect
          x="12"
          y="30"
          width="40"
          height="26"
          rx="2.5"
          fill={meta.fill}
          stroke={meta.stroke}
          strokeWidth="2.4"
        />
        <rect x="19" y="39" width="9" height="17" rx="1.5" fill={meta.accent} stroke={meta.stroke} strokeWidth="1.5" />
        <rect x="35" y="36" width="10" height="10" rx="1.5" fill={meta.accent} stroke={meta.stroke} strokeWidth="1.5" />
        <line x1="40" y1="36" x2="40" y2="46" stroke={meta.stroke} strokeWidth="1.2" />
        <line x1="35" y1="41" x2="45" y2="41" stroke={meta.stroke} strokeWidth="1.2" />
      </svg>
    );
  }

  if (symbol === 'star-gold') {
    return (
      <svg viewBox="0 0 64 64" aria-label={meta.label} className={`${className} shrink-0`}>
        <polygon
          points="32,7 39.5,23 57,25.5 44,38 47.5,55.5 32,47 16.5,55.5 20,38 7,25.5 24.5,23"
          fill={meta.fill}
          stroke={meta.stroke}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (symbol === 'circle-sky') {
    return (
      <svg viewBox="0 0 64 64" aria-label={meta.label} className={`${className} shrink-0`}>
        <circle cx="32" cy="32" r="22" fill={meta.fill} stroke={meta.stroke} strokeWidth="2.5" />
        <circle cx="25" cy="25" r="5" fill="rgba(255,255,255,0.3)" />
      </svg>
    );
  }

  if (symbol === 'square-emerald') {
    return (
      <svg viewBox="0 0 64 64" aria-label={meta.label} className={`${className} shrink-0`}>
        <rect x="11" y="11" width="42" height="42" rx="6" fill={meta.fill} stroke={meta.stroke} strokeWidth="2.5" />
      </svg>
    );
  }

  if (symbol === 'triangle-rose') {
    return (
      <svg viewBox="0 0 64 64" aria-label={meta.label} className={`${className} shrink-0`}>
        <polygon
          points="32,10 56,53 8,53"
          fill={meta.fill}
          stroke={meta.stroke}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (symbol === 'apple-red') {
    return (
      <svg viewBox="0 0 64 64" aria-label={meta.label} className={`${className} shrink-0`}>
        <path d="M32 18 C32 10 38 7 42 8" fill="none" stroke="#BBF7D0" strokeWidth="3" strokeLinecap="round" />
        <ellipse cx="38" cy="13" rx="6" ry="3.2" fill={meta.accent} transform="rotate(-20 38 13)" />
        <path
          d="M32 22 C24 16 12 20 12 34 C12 47 21 56 27 56 C30 56 31 54 32 54 C33 54 34 56 37 56 C43 56 52 47 52 34 C52 20 40 16 32 22 Z"
          fill={meta.fill}
          stroke={meta.stroke}
          strokeWidth="2.2"
        />
      </svg>
    );
  }

  if (symbol === 'book-teal') {
    return (
      <svg viewBox="0 0 64 64" aria-label={meta.label} className={`${className} shrink-0`}>
        <rect x="12" y="10" width="40" height="44" rx="4" fill={meta.fill} stroke={meta.stroke} strokeWidth="2.3" />
        <rect x="12" y="10" width="9" height="44" rx="2" fill={meta.accent} stroke={meta.stroke} strokeWidth="1.8" />
        <line x1="27" y1="22" x2="44" y2="22" stroke={meta.stroke} strokeWidth="2.2" strokeLinecap="round" />
        <line x1="27" y1="30" x2="42" y2="30" stroke={meta.stroke} strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }

  if (symbol === 'heart-pink') {
    return (
      <svg viewBox="0 0 64 64" aria-label={meta.label} className={`${className} shrink-0`}>
        <path
          d="M32 54 C14 41 8 30 8 21 C8 13 14 8 21 8 C26 8 30 11 32 15 C34 11 38 8 43 8 C50 8 56 13 56 21 C56 30 50 41 32 54 Z"
          fill={meta.fill}
          stroke={meta.stroke}
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (symbol === 'sun-amber') {
    return (
      <svg viewBox="0 0 64 64" aria-label={meta.label} className={`${className} shrink-0`}>
        <circle cx="32" cy="32" r="14" fill={meta.fill} stroke={meta.stroke} strokeWidth="2.4" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
          const rad = (deg * Math.PI) / 180;
          const x1 = 32 + Math.cos(rad) * 19;
          const y1 = 32 + Math.sin(rad) * 19;
          const x2 = 32 + Math.cos(rad) * 26;
          const y2 = 32 + Math.sin(rad) * 26;
          return (
            <line
              key={deg}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={meta.stroke}
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          );
        })}
      </svg>
    );
  }

  if (symbol === 'cube-indigo') {
    return (
      <svg viewBox="0 0 64 64" aria-label={meta.label} className={`${className} shrink-0`}>
        <polygon points="32,8 54,20 32,32 10,20" fill={meta.stroke} stroke={meta.stroke} strokeWidth="2" strokeLinejoin="round" />
        <polygon points="10,20 32,32 32,56 10,44" fill={meta.fill} stroke={meta.stroke} strokeWidth="2" strokeLinejoin="round" />
        <polygon points="54,20 32,32 32,56 54,44" fill={meta.accent} stroke={meta.stroke} strokeWidth="2" strokeLinejoin="round" />
      </svg>
    );
  }

  // diamond-violet
  return (
    <svg viewBox="0 0 64 64" aria-label={meta.label} className={`${className} shrink-0`}>
      <polygon
        points="32,7 56,32 32,57 8,32"
        fill={meta.fill}
        stroke={meta.stroke}
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
    </svg>
  );
};
