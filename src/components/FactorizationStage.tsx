import React, { useState, useEffect, useRef } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  RotateCcw,
  Lightbulb,
  Check,
  Eye,
} from 'lucide-react';
import {
  FactorizationExercise,
  FactorizationMethod,
  FactorItem,
} from '../types/curriculum';
import { TokenChip, formatMathLabel } from './TokenChip';
import { AnimalIllustration } from './AnimalIllustration';
import {
  playSelectSound,
  playMatchSound,
  playMismatchSound,
  playVictorySound,
} from '../utils/soundEffects';

interface FactorizationStageProps {
  exercise: FactorizationExercise;
  exerciseIndex: number;
  totalExercises: number;
  isLastLevel: boolean;
  onComplete: () => void;
  onNext: () => void;
}

type StepPhase =
  | 'choose-method'
  | 'decompose'
  | 'underline-common'
  | 'build-common'
  | 'select-squares'
  | 'identify-ab'
  | 'build-identity'
  | 'solved';

export const FactorizationStage: React.FC<FactorizationStageProps> = ({
  exercise,
  exerciseIndex,
  totalExercises,
  isLastLevel,
  onComplete,
  onNext,
}) => {
  const skipMethodStep = exercise.level <= 2;

  const getInitialStep = (): StepPhase => {
    if (skipMethodStep) return 'underline-common';
    return 'choose-method';
  };

  const [step, setStep] = useState<StepPhase>(getInitialStep);
  const [decomposedIds, setDecomposedIds] = useState<string[]>([]);
  const [activeDecomposeTermId, setActiveDecomposeTermId] = useState<string | null>(
    exercise.needsDecompose ? exercise.termGroups[0]?.id ?? null : null
  );
  const [underlinedFactorIds, setUnderlinedFactorIds] = useState<string[]>([]);
  const [filledInsideIds, setFilledInsideIds] = useState<string[]>([]);
  const [selectedSquareTermIds, setSelectedSquareTermIds] = useState<string[]>([]);
  const [chosenA, setChosenA] = useState<string | null>(null);
  const [chosenB, setChosenB] = useState<string | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [showExpansion, setShowExpansion] = useState(false);

  const [isDragging, setIsDragging] = useState(false);
  const [dragTrail, setDragTrail] = useState<{ x: number; y: number }[]>([]);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setStep(exercise.level <= 2 ? 'underline-common' : 'choose-method');
    setDecomposedIds([]);
    setActiveDecomposeTermId(
      exercise.needsDecompose ? exercise.termGroups[0]?.id ?? null : null
    );
    setUnderlinedFactorIds([]);
    setFilledInsideIds([]);
    setSelectedSquareTermIds([]);
    setChosenA(null);
    setChosenB(null);
    setErrorMsg(null);
    setShowHint(false);
    setShowExpansion(false);
    setIsDragging(false);
    setDragTrail([]);
  }, [exercise]);

  const handleReset = () => {
    setStep(skipMethodStep ? 'underline-common' : 'choose-method');
    setDecomposedIds([]);
    setActiveDecomposeTermId(
      exercise.needsDecompose ? exercise.termGroups[0]?.id ?? null : null
    );
    setUnderlinedFactorIds([]);
    setFilledInsideIds([]);
    setSelectedSquareTermIds([]);
    setChosenA(null);
    setChosenB(null);
    setErrorMsg(null);
    setShowExpansion(false);
  };

  const handleSelectMethod = (chosen: FactorizationMethod) => {
    if (chosen === exercise.method) {
      playMatchSound(1);
      setErrorMsg(null);
      if (chosen === 'common-factor') {
        if (exercise.needsDecompose) {
          setStep('decompose');
          setActiveDecomposeTermId(exercise.termGroups[0]?.id ?? null);
        } else {
          setStep('underline-common');
        }
      } else {
        setStep('select-squares');
      }
    } else {
      playMismatchSound();
      if (exercise.method === 'common-factor') {
        setErrorMsg(
          'Pas d’identité remarquable ici : cherche plutôt le facteur commun partagé par chaque terme.'
        );
      } else if (exercise.method === 'identity-squares') {
        setErrorMsg(
          'Il n’y a que deux carrés séparés par un moins (−) : c’est a² − b².'
        );
      } else if (exercise.method === 'identity-sum') {
        setErrorMsg(
          'Il y a 3 termes avec uniquement des signes + : regarde vers (a + b)².'
        );
      } else {
        setErrorMsg(
          'Il y a 3 termes avec un signe − devant le terme du milieu : regarde vers (a − b)².'
        );
      }
    }
  };

  const handleDecomposeChoice = (termId: string, isCorrect: boolean) => {
    if (isCorrect) {
      playMatchSound(1);
      setErrorMsg(null);
      const next = [...decomposedIds, termId];
      setDecomposedIds(next);
      const remaining = exercise.termGroups.find((tg) => !next.includes(tg.id));
      if (remaining) {
        setActiveDecomposeTermId(remaining.id);
      } else {
        setActiveDecomposeTermId(null);
        setStep('underline-common');
      }
    } else {
      playMismatchSound();
      setErrorMsg(
        'Cette écriture ne fait pas apparaître le même facteur dans les deux termes. Essaie un autre choix.'
      );
    }
  };

  const requiredCommonFactorIds = exercise.termGroups.flatMap((tg) =>
    tg.factors.filter((f) => f.isCommon).map((f) => f.id)
  );

  const handleFactorActivate = (factor: FactorItem) => {
    if (step !== 'underline-common') return;
    if (factor.isCommon) {
      if (!underlinedFactorIds.includes(factor.id)) {
        const next = [...underlinedFactorIds, factor.id];
        setUnderlinedFactorIds(next);
        setErrorMsg(null);
        if (requiredCommonFactorIds.every((id) => next.includes(id))) {
          playMatchSound(2);
          setStep('build-common');
        } else {
          playSelectSound();
        }
      }
    } else {
      playMismatchSound();
      setErrorMsg(`« ${factor.label} » n’est pas présent dans tous les termes.`);
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (step !== 'underline-common') return;
    setIsDragging(true);
    const rect = stageRef.current?.getBoundingClientRect();
    if (rect) {
      setDragTrail([{ x: e.clientX - rect.left, y: e.clientY - rect.top }]);
    }
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-token-id]');
    const tokenId = el?.getAttribute('data-token-id');
    if (tokenId) {
      const f = exercise.termGroups.flatMap((tg) => tg.factors).find((x) => x.id === tokenId);
      if (f) handleFactorActivate(f);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || step !== 'underline-common') return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (rect) {
      setDragTrail((prev) => [
        ...prev.slice(-24),
        { x: e.clientX - rect.left, y: e.clientY - rect.top },
      ]);
    }
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-token-id]');
    const tokenId = el?.getAttribute('data-token-id');
    if (tokenId) {
      const f = exercise.termGroups.flatMap((tg) => tg.factors).find((x) => x.id === tokenId);
      if (f) handleFactorActivate(f);
    }
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    setDragTrail([]);
  };

  const handlePickInsideItem = (itemId: string, isDistractor: boolean) => {
    if (step !== 'build-common') return;
    if (isDistractor) {
      playMismatchSound();
      setErrorMsg('Le facteur commun est déjà sorti devant la parenthèse !');
      return;
    }
    const expected = exercise.expectedInsideTerms ?? [];
    if (!filledInsideIds.includes(itemId)) {
      const next = [...filledInsideIds, itemId];
      setFilledInsideIds(next);
      setErrorMsg(null);
      if (next.length === expected.length) {
        playVictorySound();
        setStep('solved');
        onComplete();
      } else {
        playSelectSound();
      }
    }
  };

  const handleSelectSquareTerm = (termId: string) => {
    if (step !== 'select-squares' || !exercise.identityConfig) return;
    const { aTermId, bTermId } = exercise.identityConfig;
    if (termId === aTermId || termId === bTermId) {
      if (!selectedSquareTermIds.includes(termId)) {
        const next = [...selectedSquareTermIds, termId];
        setSelectedSquareTermIds(next);
        setErrorMsg(null);
        if (next.includes(aTermId) && next.includes(bTermId)) {
          playMatchSound(2);
          setStep('identify-ab');
        } else {
          playSelectSound();
        }
      }
    } else {
      playMismatchSound();
      setErrorMsg('Ce terme du milieu est le double produit (2ab), pas un carré.');
    }
  };

  const handleChooseA = (val: string) => {
    if (!exercise.identityConfig) return;
    if (val === exercise.identityConfig.aValue) {
      setChosenA(val);
      setErrorMsg(null);
      if (chosenB) {
        playMatchSound(2);
        setStep('build-identity');
      } else {
        playSelectSound();
      }
    } else {
      playMismatchSound();
      setErrorMsg(`(${val})² ne donne pas le premier terme.`);
    }
  };

  const handleChooseB = (val: string) => {
    if (!exercise.identityConfig) return;
    if (val === exercise.identityConfig.bValue) {
      setChosenB(val);
      setErrorMsg(null);
      if (chosenA) {
        playMatchSound(2);
        setStep('build-identity');
      } else {
        playSelectSound();
      }
    } else {
      playMismatchSound();
      setErrorMsg(`(${val})² ne donne pas le second carré.`);
    }
  };

  const handleChooseIdentityResult = (isCorrect: boolean) => {
    if (isCorrect) {
      playVictorySound();
      setErrorMsg(null);
      setStep('solved');
      onComplete();
    } else {
      playMismatchSound();
      setErrorMsg('Vérifie bien les signes (+ ou −) de la formule.');
    }
  };

  const stepsSummary =
    exercise.method === 'common-factor'
      ? [
          ...(!skipMethodStep ? [{ id: 'choose-method', label: 'Méthode' }] : []),
          ...(exercise.needsDecompose ? [{ id: 'decompose', label: 'Décomposer' }] : []),
          { id: 'underline-common', label: 'Souligner' },
          { id: 'build-common', label: 'Factoriser' },
        ]
      : [
          { id: 'choose-method', label: 'Méthode' },
          { id: 'select-squares', label: 'Carrés' },
          { id: 'identify-ab', label: 'a et b' },
          { id: 'build-identity', label: 'Factoriser' },
        ];

  const currentStepIdx =
    step === 'solved'
      ? stepsSummary.length
      : stepsSummary.findIndex((s) => s.id === step);

  const methodOptions: {
    id: FactorizationMethod;
    title: string;
    formula: string;
  }[] =
    exercise.level < 5
      ? [
          {
            id: 'common-factor',
            title: 'Facteur commun',
            formula: 'k·a + k·b = k(a + b)',
          },
          {
            id: 'identity-squares',
            title: 'Identité remarquable',
            formula: 'a² − b² ou (a ± b)²',
          },
        ]
      : [
          {
            id: 'common-factor',
            title: 'Facteur commun',
            formula: 'k·a + k·b = k(a + b)',
          },
          {
            id: 'identity-sum',
            title: 'Carré d’une somme',
            formula: 'a² + 2ab + b² = (a + b)²',
          },
          {
            id: 'identity-diff',
            title: 'Carré d’une différence',
            formula: 'a² − 2ab + b² = (a − b)²',
          },
          {
            id: 'identity-squares',
            title: 'Différence de carrés',
            formula: 'a² − b² = (a − b)(a + b)',
          },
        ];

  const insideBank = [
    ...(exercise.expectedInsideTerms ?? []).map((item) => ({
      ...item,
      isDistractor: false,
    })),
    ...(exercise.builderDistractors ?? []).map((item) => ({
      ...item,
      sign: '' as const,
      isDistractor: true,
    })),
  ].sort((a, b) => a.label.localeCompare(b.label));

  return (
    <div className="flex-1 flex flex-col w-full">
      <div className="flex-1 flex flex-col bg-[#131C31] rounded-2xl border border-[#26334D] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#26334D] flex flex-wrap items-center justify-between gap-3 bg-[#162038]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-mono font-semibold text-[#94A3B8] tabular-nums">
              {exerciseIndex + 1}/{totalExercises}
            </span>
            <h2 className="text-base sm:text-lg font-display font-bold text-[#F8FAFC]">
              {exercise.title}
            </h2>
            <div className="hidden sm:flex items-center gap-1.5 text-xs text-[#64748B] pl-2 border-l border-[#334155]">
              {stepsSummary.map((s, idx) => {
                const isDone = idx < currentStepIdx;
                const isCurrent = idx === currentStepIdx;
                return (
                  <React.Fragment key={s.id}>
                    {idx > 0 && <span aria-hidden="true">→</span>}
                    <span
                      className={
                        isDone
                          ? 'text-[#34D399] font-semibold'
                          : isCurrent
                            ? 'text-[#38BDF8] font-semibold'
                            : 'text-[#64748B]'
                      }
                    >
                      {s.label}
                      {isDone ? ' ✓' : ''}
                    </span>
                  </React.Fragment>
                );
              })}
            </div>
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

        {/* Stage Body */}
        <div
          ref={stageRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className={`relative flex-1 min-h-[300px] p-5 sm:p-8 math-stage-grid flex flex-col items-center justify-center gap-6 ${
            step === 'underline-common' ? 'touch-none' : ''
          }`}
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
            {step === 'choose-method' && 'Quelle méthode utiliser pour factoriser cette expression ?'}
            {step === 'decompose' && 'Décompose chaque terme pour faire apparaître le facteur commun.'}
            {step === 'underline-common' &&
              'Glisse ton doigt (ou clique) sur le facteur commun dans chaque groupe.'}
            {step === 'build-common' &&
              'Le facteur commun est placé devant ! Clique sur les éléments restants pour remplir la parenthèse.'}
            {step === 'select-squares' &&
              'Clique sur les deux termes qui sont des carrés (a² et b²).'}
            {step === 'identify-ab' && 'Choisis les valeurs de a et b.'}
            {step === 'build-identity' && 'Sélectionne la forme factorisée finale.'}
            {step === 'solved' && 'Bravo ! L’expression est factorisée.'}
          </p>

          {/* SINGLE-LINE EXPRESSION DISPLAY */}
          <div className="w-full overflow-x-auto flex justify-center py-1 z-10">
            <div className="inline-flex flex-nowrap items-center gap-1.5 sm:gap-2 px-2">
              {exercise.termGroups.map((tg) => {
                const isDecomposed = tg.decomposed || decomposedIds.includes(tg.id);
                const isActiveDecompose =
                  step === 'decompose' && activeDecomposeTermId === tg.id && !isDecomposed;
                const isSquareSelected = selectedSquareTermIds.includes(tg.id);

                return (
                  <React.Fragment key={tg.id}>
                    {tg.signBefore && (
                      <span className="text-lg sm:text-xl font-mono font-bold text-[#94A3B8] px-1 select-none shrink-0">
                        {tg.signBefore === '-' ? '−' : '+'}
                      </span>
                    )}

                    {!isDecomposed ? (
                      <button
                        type="button"
                        disabled={step !== 'decompose' && step !== 'select-squares'}
                        onClick={() => {
                          if (step === 'decompose') setActiveDecomposeTermId(tg.id);
                          else if (step === 'select-squares') handleSelectSquareTerm(tg.id);
                        }}
                        className={`px-3 py-1.5 rounded-lg border-[1.5px] font-mono text-base sm:text-lg font-semibold whitespace-nowrap shrink-0 transition-all select-none ${
                          isActiveDecompose
                            ? 'border-[#38BDF8] bg-[#0C4A6E]/80 text-[#F0F9FF] ring-2 ring-[#38BDF8]/25 cursor-pointer'
                            : isSquareSelected
                              ? 'border-[#FBBF24] bg-[#451A03]/80 text-[#FEF3C7]'
                              : step === 'decompose' || step === 'select-squares'
                                ? 'border-[#334155] bg-[#1E293B] text-[#F8FAFC] hover:border-[#38BDF8] cursor-pointer'
                                : 'border-[#26334D] bg-[#1E293B] text-[#F8FAFC]'
                        }`}
                      >
                        {formatMathLabel(tg.rawLabel)}
                        {isSquareSelected && (
                          <span className="ml-1.5 text-xs font-sans font-bold text-[#FBBF24]">
                            {tg.id === exercise.identityConfig?.aTermId ? 'a²' : 'b²'}
                          </span>
                        )}
                      </button>
                    ) : (
                      <div className="inline-flex flex-nowrap items-center gap-1 sm:gap-1.5 shrink-0">
                        {tg.factors.map((factor, fIdx) => {
                          const isUnderlined = underlinedFactorIds.includes(factor.id);
                          const isDimmedInBuild =
                            (step === 'build-common' || step === 'solved') && factor.isCommon;

                          return (
                            <React.Fragment key={factor.id}>
                              {fIdx > 0 && (
                                <span className="text-base sm:text-lg font-mono font-bold text-[#64748B] select-none shrink-0">
                                  ×
                                </span>
                              )}
                              <TokenChip
                                kind={factor.kind}
                                label={factor.label}
                                animalKey={factor.animalKey}
                                underlined={isUnderlined}
                                dimmed={isDimmedInBuild}
                                interactive={step === 'underline-common'}
                                dataTokenId={factor.id}
                                onClick={() => handleFactorActivate(factor)}
                              />
                            </React.Fragment>
                          );
                        })}
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          {showHint && (
            <p className="text-xs sm:text-sm text-[#FDE68A] bg-[#451A03]/50 border border-[#B45309]/60 rounded-xl px-4 py-2.5 max-w-lg text-center z-10">
              {exercise.hint}
            </p>
          )}

          {/* STEP PANELS */}
          {step === 'choose-method' && (
            <div
              className={`grid grid-cols-1 ${
                methodOptions.length === 2 ? 'sm:grid-cols-2 max-w-lg' : 'sm:grid-cols-2 max-w-2xl'
              } gap-3 w-full z-10`}
            >
              {methodOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectMethod(opt.id)}
                  className="flex flex-col items-start text-left px-4 py-3 rounded-xl border-[1.5px] border-[#334155] bg-[#1E293B] hover:border-[#38BDF8] hover:bg-[#0C4A6E]/40 transition-all cursor-pointer group"
                >
                  <span className="text-sm font-bold text-[#F8FAFC] group-hover:text-[#38BDF8]">
                    {opt.title}
                  </span>
                  <span className="text-xs font-mono text-[#94A3B8] mt-0.5">
                    {opt.formula}
                  </span>
                </button>
              ))}
            </div>
          )}

          {step === 'decompose' && activeDecomposeTermId && (
            <div className="bg-[#131C31] px-5 py-3.5 rounded-xl border border-[#334155] flex flex-wrap items-center justify-center gap-3 z-10">
              {(() => {
                const tg = exercise.termGroups.find((t) => t.id === activeDecomposeTermId);
                if (!tg || !tg.decomposeChoices) return null;
                return (
                  <>
                    <span className="text-sm font-semibold text-[#F8FAFC]">
                      Réécrire{' '}
                      <span className="font-mono text-[#38BDF8]">
                        {formatMathLabel(tg.rawLabel)}
                      </span>{' '}
                      :
                    </span>
                    {tg.decomposeChoices.map((choice) => (
                      <button
                        key={choice.id}
                        type="button"
                        onClick={() => handleDecomposeChoice(tg.id, choice.isCorrect)}
                        className="px-3.5 py-1.5 rounded-lg border-[1.5px] border-[#334155] bg-[#1E293B] hover:border-[#38BDF8] hover:bg-[#0C4A6E]/50 font-mono text-sm sm:text-base font-semibold text-[#F8FAFC] transition-all cursor-pointer"
                      >
                        {formatMathLabel(choice.label)}
                      </button>
                    ))}
                  </>
                );
              })()}
            </div>
          )}

          {step === 'build-common' && exercise.commonFactor && exercise.expectedInsideTerms && (
            <div className="w-full max-w-xl bg-[#131C31] p-4 rounded-xl border border-[#334155] space-y-4 z-10">
              <div className="flex flex-nowrap overflow-x-auto items-center justify-center gap-1.5 p-2.5 rounded-lg bg-[#0B1120] border border-[#26334D]">
                <TokenChip
                  kind={exercise.commonFactor.kind}
                  label={exercise.commonFactor.label}
                  animalKey={exercise.commonFactor.animalKey}
                  underlined
                  size="sm"
                />
                <span className="text-xl font-mono font-bold text-[#94A3B8]">(</span>
                {exercise.expectedInsideTerms.map((slot) => {
                  const isFilled = filledInsideIds.includes(slot.id);
                  return (
                    <React.Fragment key={slot.id}>
                      {slot.sign && (
                        <span className="text-lg font-mono font-bold text-[#94A3B8] px-0.5">
                          {slot.sign === '-' ? '−' : '+'}
                        </span>
                      )}
                      {isFilled ? (
                        <TokenChip
                          kind={slot.kind}
                          label={slot.label}
                          animalKey={slot.animalKey}
                          size="sm"
                        />
                      ) : (
                        <div className="w-16 h-8 rounded-md border-[1.5px] border-dashed border-[#38BDF8] bg-[#0C4A6E]/35 flex items-center justify-center text-xs font-mono font-semibold text-[#38BDF8] shrink-0">
                          ?
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
                <span className="text-xl font-mono font-bold text-[#94A3B8]">)</span>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2">
                {insideBank.map((item) => {
                  if (filledInsideIds.includes(item.id)) return null;
                  return (
                    <TokenChip
                      key={item.id}
                      kind={item.kind}
                      label={item.label}
                      animalKey={item.animalKey}
                      interactive
                      size="sm"
                      onClick={() => handlePickInsideItem(item.id, item.isDistractor)}
                    />
                  );
                })}
              </div>
            </div>
          )}

          {step === 'identify-ab' && exercise.identityConfig && (
            <div className="w-full max-w-xl bg-[#131C31] p-4 rounded-xl border border-[#334155] grid grid-cols-1 sm:grid-cols-2 gap-3 z-10">
              <div className="p-3 rounded-lg bg-[#0B1120] border border-[#26334D] space-y-2">
                <p className="text-xs font-semibold text-[#94A3B8]">
                  a² = {formatMathLabel(exercise.termGroups[0].rawLabel)} → a =
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {exercise.identityConfig.aChoices.map((choice) => (
                    <button
                      key={choice}
                      type="button"
                      onClick={() => handleChooseA(choice)}
                      className={`px-3 py-1.5 rounded-lg border-[1.5px] font-mono text-sm font-semibold transition-all cursor-pointer ${
                        chosenA === choice
                          ? 'border-[#34D399] bg-[#064E3B]/70 text-[#A7F3D0]'
                          : 'border-[#334155] bg-[#1E293B] hover:border-[#38BDF8] text-[#F8FAFC]'
                      }`}
                    >
                      {choice}
                      {chosenA === choice && <Check className="inline w-3.5 h-3.5 ml-1" />}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded-lg bg-[#0B1120] border border-[#26334D] space-y-2">
                <p className="text-xs font-semibold text-[#94A3B8]">
                  b² = {formatMathLabel(exercise.termGroups[exercise.termGroups.length - 1].rawLabel)}{' '}
                  → b =
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {exercise.identityConfig.bChoices.map((choice) => (
                    <button
                      key={choice}
                      type="button"
                      onClick={() => handleChooseB(choice)}
                      className={`px-3 py-1.5 rounded-lg border-[1.5px] font-mono text-sm font-semibold transition-all cursor-pointer ${
                        chosenB === choice
                          ? 'border-[#34D399] bg-[#064E3B]/70 text-[#A7F3D0]'
                          : 'border-[#334155] bg-[#1E293B] hover:border-[#38BDF8] text-[#F8FAFC]'
                      }`}
                    >
                      {choice}
                      {chosenB === choice && <Check className="inline w-3.5 h-3.5 ml-1" />}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 'build-identity' && exercise.identityConfig && (
            <div className="w-full max-w-xl bg-[#131C31] p-4 rounded-xl border border-[#334155] space-y-3 z-10 text-center">
              {exercise.identityConfig.doubleProductLabel && (
                <p className="text-xs font-mono font-semibold text-[#A7F3D0] bg-[#064E3B]/60 border border-[#10B981]/50 rounded-lg py-1.5 px-3 inline-block">
                  Double produit vérifié : {exercise.identityConfig.doubleProductLabel} ✓
                </p>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {exercise.identityConfig.signChoices.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => handleChooseIdentityResult(sc.isCorrect)}
                    className="px-4 py-2 rounded-xl border-[1.5px] border-[#334155] bg-[#1E293B] hover:border-[#38BDF8] hover:bg-[#0C4A6E]/50 font-mono text-sm sm:text-base font-semibold text-[#F8FAFC] transition-all cursor-pointer"
                  >
                    {formatMathLabel(sc.label)}
                  </button>
                ))}
              </div>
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

          {step === 'solved' && (
            <div className="w-full max-w-2xl rounded-xl bg-[#064E3B]/70 border border-[#10B981]/60 p-4 space-y-3 z-10">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-[#34D399] shrink-0" />
                  <div className="flex flex-wrap items-center gap-1.5 text-sm sm:text-base font-semibold text-[#F8FAFC]">
                    {exercise.commonFactor?.animalKey && (
                      <AnimalIllustration
                        animal={exercise.commonFactor.animalKey}
                        className="w-5 h-5"
                      />
                    )}
                    <span className="font-mono">
                      {formatMathLabel(exercise.expressionText)} ={' '}
                      <span className="text-[#34D399] font-bold">
                        {formatMathLabel(exercise.expectedResult)}
                      </span>
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onNext}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#059669] hover:bg-[#10B981] text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {exerciseIndex + 1 < totalExercises
                    ? 'Suivant'
                    : isLastLevel
                      ? 'Rejouer'
                      : 'Niveau suivant'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <div className="pt-2 border-t border-[#10B981]/30 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowExpansion((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A7F3D0] hover:text-[#ECFDF5] cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  {showExpansion ? 'Masquer la vérification' : 'Vérifier en développant'}
                </button>
                {showExpansion && (
                  <span className="text-xs font-mono font-medium text-[#ECFDF5] bg-[#0B1120]/70 px-2.5 py-1 rounded-md border border-[#10B981]/40">
                    {formatMathLabel(exercise.expectedResult)} ={' '}
                    {formatMathLabel(exercise.expandedVerification)}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
