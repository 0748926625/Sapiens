import React, { useState, useRef, useEffect } from 'react';
import { CheckCircle2, AlertCircle, ArrowRight, RotateCcw, Lightbulb } from 'lucide-react';
import { Level0Exercise } from '../types/curriculum';
import { TokenChip } from './TokenChip';
import {
  playSelectSound,
  playMismatchSound,
  playVictorySound,
} from '../utils/soundEffects';

interface Level0StageProps {
  exercise: Level0Exercise;
  exerciseIndex: number;
  totalExercises: number;
  onComplete: () => void;
  onNext: () => void;
}

export const Level0Stage: React.FC<Level0StageProps> = ({
  exercise,
  exerciseIndex,
  totalExercises,
  onComplete,
  onNext,
}) => {
  const [selectedTerms, setSelectedTerms] = useState<number[]>([]);
  const [selectedTokenIds, setSelectedTokenIds] = useState<string[]>([]);
  const [selectedNature, setSelectedNature] = useState<'somme' | 'produit' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [isSolved, setIsSolved] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragTrail, setDragTrail] = useState<{ x: number; y: number }[]>([]);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedTerms([]);
    setSelectedTokenIds([]);
    setSelectedNature(null);
    setErrorMsg(null);
    setShowHint(false);
    setIsSolved(false);
    setIsDragging(false);
    setDragTrail([]);
  }, [exercise.id]);

  const checkSolved = (
    nextTerms: number[],
    nextTokens: string[],
    nextNature: 'somme' | 'produit' | null
  ) => {
    if (exercise.kind === 'select-terms' && exercise.targetTermIndices) {
      const allFound = exercise.targetTermIndices.every((idx) => nextTerms.includes(idx));
      if (allFound) {
        setIsSolved(true);
        setErrorMsg(null);
        playVictorySound();
        onComplete();
      } else {
        playSelectSound();
      }
    } else if (
      (exercise.kind === 'select-factors' || exercise.kind === 'select-group') &&
      exercise.targetTokenIds
    ) {
      const allFound = exercise.targetTokenIds.every((id) => nextTokens.includes(id));
      if (allFound) {
        setIsSolved(true);
        setErrorMsg(null);
        playVictorySound();
        onComplete();
      } else {
        playSelectSound();
      }
    } else if (exercise.kind === 'identify-nature' && nextNature) {
      if (nextNature === exercise.natureAnswer) {
        setIsSolved(true);
        setErrorMsg(null);
        playVictorySound();
        onComplete();
      } else {
        playMismatchSound();
        setErrorMsg(
          'Pas tout à fait : regarde le signe × entre les deux parenthèses.'
        );
      }
    }
  };

  const handleTokenActivate = (tokenId: string) => {
    if (isSolved) return;
    const token = exercise.tokens.find((t) => t.id === tokenId);
    if (!token) return;

    if (exercise.kind === 'select-terms') {
      if (token.termIndex === undefined) {
        playMismatchSound();
        setErrorMsg('Ceci est un signe + ou − qui sépare les termes. Clique sur un bloc.');
        return;
      }
      if (!selectedTerms.includes(token.termIndex)) {
        const next = [...selectedTerms, token.termIndex];
        setSelectedTerms(next);
        setErrorMsg(null);
        checkSolved(next, selectedTokenIds, selectedNature);
      }
    } else if (exercise.kind === 'select-factors') {
      if (token.kind === 'operator') return;
      if (token.isFactorTarget && !selectedTokenIds.includes(token.id)) {
        const next = [...selectedTokenIds, token.id];
        setSelectedTokenIds(next);
        setErrorMsg(null);
        checkSolved(selectedTerms, next, selectedNature);
      }
    } else if (exercise.kind === 'select-group') {
      if (token.kind === 'operator') return;
      if (token.isGroupTarget) {
        const next = [token.id];
        setSelectedTokenIds(next);
        setErrorMsg(null);
        checkSolved(selectedTerms, next, selectedNature);
      } else {
        playMismatchSound();
        setErrorMsg('Cherche plutôt le bloc entouré de parenthèses !');
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (isSolved || exercise.kind === 'identify-nature') return;
    setIsDragging(true);
    const rect = stageRef.current?.getBoundingClientRect();
    if (rect) {
      setDragTrail([{ x: e.clientX - rect.left, y: e.clientY - rect.top }]);
    }
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-token-id]');
    const tokenId = el?.getAttribute('data-token-id');
    if (tokenId) handleTokenActivate(tokenId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || isSolved) return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (rect) {
      setDragTrail((prev) => [
        ...prev.slice(-24),
        { x: e.clientX - rect.left, y: e.clientY - rect.top },
      ]);
    }
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-token-id]');
    const tokenId = el?.getAttribute('data-token-id');
    if (tokenId) handleTokenActivate(tokenId);
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    setDragTrail([]);
  };

  const handleReset = () => {
    setSelectedTerms([]);
    setSelectedTokenIds([]);
    setSelectedNature(null);
    setErrorMsg(null);
    setIsSolved(false);
  };

  const renderTokens = () => {
    if (exercise.kind === 'select-terms') {
      const blocks: { key: string; termIndex?: number; items: typeof exercise.tokens }[] = [];
      exercise.tokens.forEach((tok) => {
        const last = blocks[blocks.length - 1];
        if (tok.termIndex !== undefined && last && last.termIndex === tok.termIndex) {
          last.items.push(tok);
        } else {
          blocks.push({ key: tok.id, termIndex: tok.termIndex, items: [tok] });
        }
      });

      return blocks.map((block) => {
        if (block.termIndex === undefined) {
          const op = block.items[0];
          return (
            <span
              key={block.key}
              className="text-lg sm:text-xl font-mono font-bold text-[#94A3B8] px-1 select-none shrink-0"
            >
              {op.label}
            </span>
          );
        }
        const isSelected = selectedTerms.includes(block.termIndex);
        return (
          <button
            key={block.key}
            type="button"
            data-token-id={block.items[0].id}
            onClick={() => handleTokenActivate(block.items[0].id)}
            className={`group inline-flex flex-col items-center px-2.5 py-1.5 rounded-lg border-[1.5px] transition-all duration-150 cursor-pointer select-none shrink-0 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#38BDF8] ${
              isSelected
                ? 'border-[#38BDF8] bg-[#0C4A6E]/80 shadow-[0_0_14px_rgba(56,189,248,0.25)]'
                : 'border-dashed border-[#475569] bg-[#1E293B] hover:border-[#38BDF8]'
            }`}
          >
            <div className="flex items-center gap-1">
              {block.items.map((item) =>
                item.kind === 'operator' ? (
                  <span key={item.id} className="text-base font-mono font-semibold text-[#94A3B8]">
                    {item.label}
                  </span>
                ) : (
                  <span key={item.id} className="text-base sm:text-lg font-mono font-semibold text-[#F8FAFC]">
                    {item.label}
                  </span>
                )
              )}
            </div>
            <span
              className={`text-[11px] font-medium mt-0.5 ${
                isSelected ? 'text-[#38BDF8]' : 'text-[#94A3B8] group-hover:text-[#38BDF8]'
              }`}
            >
              {isSelected ? `Terme ${(block.termIndex ?? 0) + 1} ✓` : 'Terme ?'}
            </span>
          </button>
        );
      });
    }

    return exercise.tokens.map((tok) => {
      if (tok.kind === 'operator') {
        const highlightMain = exercise.kind === 'identify-nature' && tok.isMainOperator;
        return (
          <span
            key={tok.id}
            className={`text-lg sm:text-xl font-mono font-bold px-1.5 select-none shrink-0 ${
              highlightMain
                ? 'text-[#FBBF24] bg-[#451A03]/80 rounded-md py-0.5 border border-[#D97706]/60'
                : 'text-[#94A3B8]'
            }`}
          >
            {tok.label}
          </span>
        );
      }

      return (
        <TokenChip
          key={tok.id}
          kind={tok.kind}
          label={tok.label}
          animalKey={tok.animalKey}
          underlined={selectedTokenIds.includes(tok.id)}
          interactive={exercise.kind !== 'identify-nature' && !isSolved}
          dataTokenId={tok.id}
          onClick={() => handleTokenActivate(tok.id)}
        />
      );
    });
  };

  return (
    <div className="flex-1 flex flex-col w-full gap-4">
      <div className="flex-1 flex flex-col bg-[#131C31] rounded-2xl border border-[#26334D] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#26334D] flex flex-wrap items-center justify-between gap-3 bg-[#162038]">
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono font-semibold text-[#94A3B8] tabular-nums">
              {exerciseIndex + 1}/{totalExercises}
            </span>
            <h2 className="text-base sm:text-lg font-display font-bold text-[#F8FAFC]">
              {exercise.prompt}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowHint((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FDE68A] bg-[#451A03]/60 border border-[#B45309]/60 rounded-lg hover:bg-[#78350F]/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Lightbulb className="w-3.5 h-3.5 text-[#FBBF24]" />
              Indice
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#CBD5E1] bg-[#1E293B] border border-[#334155] rounded-lg hover:bg-[#293548] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Recommencer
            </button>
          </div>
        </div>

        <div
          ref={stageRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className="relative flex-1 min-h-[280px] p-5 sm:p-8 math-stage-grid flex flex-col items-center justify-center gap-6 touch-none"
        >
          {dragTrail.length > 1 && (
            <svg className="pointer-events-none absolute inset-0 w-full h-full z-20" aria-hidden="true">
              <polyline
                fill="none"
                stroke="#38BDF8"
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeOpacity="0.6"
                points={dragTrail.map((p) => `${p.x},${p.y}`).join(' ')}
              />
            </svg>
          )}

          <p className="text-center text-sm sm:text-base font-medium text-[#E2E8F0] bg-[#131C31]/90 px-4 py-2 rounded-xl border border-[#26334D]">
            {exercise.instruction}
          </p>

          <div className="w-full overflow-x-auto flex justify-center py-1 z-10">
            <div className="inline-flex flex-nowrap items-center gap-1.5 sm:gap-2 px-2">
              {renderTokens()}
            </div>
          </div>

          {showHint && (
            <p className="text-xs sm:text-sm text-[#FDE68A] bg-[#451A03]/50 border border-[#B45309]/60 rounded-xl px-4 py-2.5 max-w-lg text-center z-10">
              {exercise.hint}
            </p>
          )}

          {exercise.kind === 'identify-nature' && !isSolved && (
            <div className="flex flex-wrap items-center justify-center gap-3 z-10">
              <button
                type="button"
                onClick={() => {
                  setSelectedNature('somme');
                  checkSolved(selectedTerms, selectedTokenIds, 'somme');
                }}
                className={`px-4 py-2.5 rounded-xl border-[1.5px] text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  selectedNature === 'somme'
                    ? 'border-[#F87171] bg-[#450A0A]/80 text-[#FECACA]'
                    : 'border-[#334155] bg-[#1E293B] text-[#F8FAFC] hover:border-[#38BDF8]'
                }`}
              >
                Somme de termes
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedNature('produit');
                  checkSolved(selectedTerms, selectedTokenIds, 'produit');
                }}
                className="px-4 py-2.5 rounded-xl border-[1.5px] border-[#334155] bg-[#1E293B] text-[#F8FAFC] hover:border-[#38BDF8] text-sm font-semibold transition-all cursor-pointer whitespace-nowrap"
              >
                Produit de facteurs
              </button>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#450A0A]/80 border border-[#DC2626]/60 text-[#FECACA] text-xs sm:text-sm max-w-lg z-10"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-[#F87171]" />
              <span>{errorMsg}</span>
            </div>
          )}

          {isSolved && (
            <div className="flex flex-col sm:flex-row items-center gap-4 px-5 py-3.5 rounded-xl bg-[#064E3B]/70 border border-[#10B981]/60 text-[#ECFDF5] max-w-2xl w-full justify-between z-10">
              <div className="flex items-start gap-2.5 text-sm">
                <CheckCircle2 className="w-5 h-5 shrink-0 text-[#34D399] mt-0.5" />
                <span>{exercise.explanation}</span>
              </div>
              <button
                type="button"
                onClick={onNext}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#059669] hover:bg-[#10B981] text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {exerciseIndex + 1 < totalExercises ? 'Suivant' : 'Passer au Niveau 1'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Compact 3-column inline reminder */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-[#94A3B8]">
        <div className="px-3.5 py-2.5 rounded-xl bg-[#131C31] border border-[#26334D]">
          <strong className="text-[#F8FAFC]">Terme :</strong> bloc séparé par{' '}
          <span className="font-mono font-bold text-[#38BDF8]">+</span> ou{' '}
          <span className="font-mono font-bold text-[#38BDF8]">−</span>
        </div>
        <div className="px-3.5 py-2.5 rounded-xl bg-[#131C31] border border-[#26334D]">
          <strong className="text-[#F8FAFC]">Facteur :</strong> élément multiplié (
          <span className="font-mono font-bold text-[#38BDF8]">×</span>)
        </div>
        <div className="px-3.5 py-2.5 rounded-xl bg-[#131C31] border border-[#26334D]">
          <strong className="text-[#F8FAFC]">Groupe de termes :</strong> bloc entre parenthèses{' '}
          <span className="font-mono text-[#E2E8F0]">(x + 3)</span>
        </div>
      </div>
    </div>
  );
};
