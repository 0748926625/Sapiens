import React from 'react';
import { Check } from 'lucide-react';
import { AnimalKey, TokenKind } from '../types/curriculum';
import { AnimalIllustration } from './AnimalIllustration';

interface TokenChipProps {
  kind: Exclude<TokenKind, 'operator'>;
  label: string;
  animalKey?: AnimalKey;
  selected?: boolean;
  underlined?: boolean;
  errorFlash?: boolean;
  dimmed?: boolean;
  interactive?: boolean;
  size?: 'sm' | 'md';
  dataTokenId?: string;
  onClick?: () => void;
}

const NAME_PALETTE: Record<string, { bg: string; text: string }> = {
  Nanou: { bg: 'bg-[#0284C7]', text: 'text-white' },
  Guy: { bg: 'bg-[#0D9488]', text: 'text-white' },
  Rachel: { bg: 'bg-[#D97706]', text: 'text-white' },
  Léo: { bg: 'bg-[#2563EB]', text: 'text-white' },
  Maya: { bg: 'bg-[#059669]', text: 'text-white' },
  Tom: { bg: 'bg-[#EA580C]', text: 'text-white' },
  Zoé: { bg: 'bg-[#4F46E5]', text: 'text-white' },
  Sami: { bg: 'bg-[#0891B2]', text: 'text-white' },
  Hugo: { bg: 'bg-[#CA8A04]', text: 'text-white' },
  Inès: { bg: 'bg-[#0284C7]', text: 'text-white' },
};

import { formatMathLabel } from '../utils/mathFormat';
export { formatMathLabel };

export const TokenChip: React.FC<TokenChipProps> = ({
  kind,
  label,
  animalKey,
  selected = false,
  underlined = false,
  errorFlash = false,
  dimmed = false,
  interactive = false,
  size = 'md',
  dataTokenId,
  onClick,
}) => {
  const isMath = kind === 'variable' || kind === 'number' || kind === 'group';
  const nameColors = NAME_PALETTE[label] ?? { bg: 'bg-[#334155]', text: 'text-white' };

  const baseBorder = errorFlash
    ? 'border-[#F87171] bg-[#450A0A]/80 text-[#FECACA]'
    : selected || underlined
      ? 'border-[#38BDF8] bg-[#0C4A6E]/80 text-[#F0F9FF] shadow-[0_0_14px_rgba(56,189,248,0.28)]'
      : 'border-[#334155] bg-[#1E293B] text-[#F8FAFC]';

  const interactiveClasses = interactive
    ? 'cursor-pointer hover:border-[#38BDF8] hover:bg-[#243247] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-150 select-none'
    : 'select-none';

  const sizeClasses =
    size === 'md'
      ? 'px-2.5 py-1.5 min-h-[38px] text-sm sm:text-base'
      : 'px-2 py-1 min-h-[32px] text-xs sm:text-sm';

  return (
    <div className="relative inline-flex flex-col items-center shrink-0">
      <button
        type="button"
        data-token-id={dataTokenId}
        disabled={!interactive}
        onClick={onClick}
        className={`relative inline-flex items-center gap-1.5 rounded-lg border-[1.5px] font-semibold whitespace-nowrap shrink-0 ${sizeClasses} ${baseBorder} ${interactiveClasses} ${
          dimmed ? 'opacity-35' : 'opacity-100'
        } focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]`}
      >
        {kind === 'name' && (
          <span
            className={`inline-flex items-center justify-center rounded font-display font-bold shrink-0 w-5 h-5 text-[11px] ${nameColors.bg} ${nameColors.text}`}
          >
            {label.charAt(0)}
          </span>
        )}

        {kind === 'animal' && animalKey && (
          <AnimalIllustration animal={animalKey} className="w-5 h-5 shrink-0" />
        )}

        <span
          className={
            isMath
              ? 'font-mono tabular-nums tracking-tight font-semibold'
              : 'font-display tracking-tight'
          }
        >
          {formatMathLabel(label)}
        </span>

        {underlined && (
          <span
            aria-hidden="true"
            className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-[#38BDF8] text-[#0F172A]"
          >
            <Check className="w-2.5 h-2.5 stroke-[3]" />
          </span>
        )}
      </button>

      <div
        className={`mt-1 h-1 rounded-full transition-all duration-150 ${
          underlined ? 'w-full bg-[#38BDF8] opacity-100' : 'w-0 bg-transparent opacity-0'
        }`}
      />
    </div>
  );
};
