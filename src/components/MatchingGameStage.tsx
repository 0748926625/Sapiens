import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  RotateCcw,
  Lightbulb,
  Shuffle,
  Volume2,
  VolumeX,
  Sparkles,
} from 'lucide-react';
import { MatchingBoard, MatchingCard } from '../types/curriculum';
import { formatMathLabel } from '../utils/mathFormat';
import {
  isSoundEnabled,
  setSoundEnabled,
  playSelectSound,
  playMatchSound,
  playMismatchSound,
  playVictorySound,
  warmUpFrenchVoice,
  speakFrenchFact,
  stopSpeech,
  canSpeakFrench,
  isCardVoiceEnabled,
  setCardVoiceEnabled,
  speakCardSelection,
  speakCardMatch,
  speakCardMismatch,
} from '../utils/soundEffects';

interface MatchingGameStageProps {
  board: MatchingBoard;
  boardIndex: number;
  totalBoards: number;
  showFactOnComplete: boolean;
  isFullscreen?: boolean;
  onComplete: () => void;
  onNext: () => void;
}

const SPARKLE_STARS = [
  { top: '-6px', left: '12%', delay: 0, color: '#FBBF24' },
  { top: '14%', right: '-6px', delay: 0.25, color: '#34D399' },
  { bottom: '-6px', left: '25%', delay: 0.45, color: '#38BDF8' },
  { bottom: '18%', right: '14%', delay: 0.15, color: '#FBBF24' },
  { top: '45%', left: '-5px', delay: 0.35, color: '#34D399' },
];

const getComboText = (combo: number) => {
  if (combo >= 5) return `Phénoménal ×${combo} !`;
  if (combo === 4) return 'Incroyable ×4 !';
  if (combo === 3) return 'Super ×3 !';
  if (combo === 2) return 'Combo ×2 !';
  return 'Paire trouvée !';
};

export const MatchingGameStage: React.FC<MatchingGameStageProps> = ({
  board,
  boardIndex,
  totalBoards,
  showFactOnComplete,
  isFullscreen = false,
  onComplete,
  onNext,
}) => {
  const [cards, setCards] = useState<MatchingCard[]>(board.cards);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sparklingPairIds, setSparklingPairIds] = useState<string[]>([]);
  const [matchedPairIds, setMatchedPairIds] = useState<string[]>([]);
  const [mismatchIds, setMismatchIds] = useState<string[]>([]);
  const [attempts, setAttempts] = useState<number>(0);
  const [combo, setCombo] = useState<number>(0);
  const [callout, setCallout] = useState<{ id: number; text: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [soundOn, setSoundOn] = useState(isSoundEnabled());
  const [cardVoiceOn, setCardVoiceOn] = useState(isCardVoiceEnabled());
  const [isSpeakingFact, setIsSpeakingFact] = useState(false);
  const [willShowFact] = useState(() => showFactOnComplete);
  const timeoutsRef = useRef<number[]>([]);
  const speechCleanupRef = useRef<(() => void) | null>(null);
  const advanceTimerRef = useRef<number | null>(null);

  const clearTimers = () => {
    timeoutsRef.current.forEach((t) => window.clearTimeout(t));
    timeoutsRef.current = [];
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    speechCleanupRef.current?.();
    speechCleanupRef.current = null;
    stopSpeech();
  };

  useEffect(() => {
    warmUpFrenchVoice();
    return () => {
      clearTimers();
    };
  }, []);

  useEffect(() => {
    clearTimers();
    setCards(board.cards);
    setSelectedId(null);
    setSparklingPairIds([]);
    setMatchedPairIds([]);
    setMismatchIds([]);
    setAttempts(0);
    setCombo(0);
    setCallout(null);
    setErrorMsg(null);
    setShowHint(false);
    setIsSpeakingFact(false);
    return () => clearTimers();
  }, [board]);

  const onCompleteRef = useRef(onComplete);
  const onNextRef = useRef(onNext);
  onCompleteRef.current = onComplete;
  onNextRef.current = onNext;

  const totalPairs = board.cards.length / 2;
  const solvedCount = matchedPairIds.length;
  const isBoardSolved = solvedCount === totalPairs;
  const hasNextBoard = boardIndex + 1 < totalBoards;

  const scheduleAdvance = (delayMs: number) => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
    }
    advanceTimerRef.current = window.setTimeout(() => {
      advanceTimerRef.current = null;
      onNextRef.current();
    }, delayMs);
  };

  useEffect(() => {
    if (!isBoardSolved || totalPairs === 0) return;
    onCompleteRef.current();

    if (willShowFact) {
      if (canSpeakFrench()) {
        const startSpeechTimer = window.setTimeout(() => {
          speechCleanupRef.current = speakFrenchFact(board.fact.spokenText, {
            onStart: () => setIsSpeakingFact(true),
            onEnd: () => {
              setIsSpeakingFact(false);
              if (hasNextBoard) {
                scheduleAdvance(1100);
              }
            },
          });
        }, 320);

        return () => {
          window.clearTimeout(startSpeechTimer);
          speechCleanupRef.current?.();
          speechCleanupRef.current = null;
          if (advanceTimerRef.current !== null) {
            window.clearTimeout(advanceTimerRef.current);
            advanceTimerRef.current = null;
          }
        };
      }

      if (hasNextBoard) {
        scheduleAdvance(5000);
        return () => {
          if (advanceTimerRef.current !== null) {
            window.clearTimeout(advanceTimerRef.current);
            advanceTimerRef.current = null;
          }
        };
      }
      return;
    }

    if (hasNextBoard) {
      scheduleAdvance(1600);
      return () => {
        if (advanceTimerRef.current !== null) {
          window.clearTimeout(advanceTimerRef.current);
          advanceTimerRef.current = null;
        }
      };
    }
  }, [isBoardSolved, hasNextBoard, totalPairs, willShowFact, board.fact.spokenText]);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundEnabled(next);
    setSoundOn(next);
    if (next) {
      warmUpFrenchVoice();
      playSelectSound();
    } else {
      speechCleanupRef.current?.();
      speechCleanupRef.current = null;
      stopSpeech();
      setIsSpeakingFact(false);
      if (isBoardSolved && hasNextBoard) {
        scheduleAdvance(1400);
      }
    }
  };

  const toggleCardVoice = () => {
    const next = !cardVoiceOn;
    setCardVoiceEnabled(next);
    setCardVoiceOn(next);
    if (next) {
      warmUpFrenchVoice();
      playSelectSound();
    }
  };

  const handleShuffle = () => {
    clearTimers();
    const copy = [...cards];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    setCards(copy);
    setSelectedId(null);
    setSparklingPairIds([]);
    setMatchedPairIds([]);
    setMismatchIds([]);
    setAttempts(0);
    setCombo(0);
    setCallout(null);
    setErrorMsg(null);
    playSelectSound();
  };

  const handleReset = () => {
    clearTimers();
    setSelectedId(null);
    setSparklingPairIds([]);
    setMatchedPairIds([]);
    setMismatchIds([]);
    setAttempts(0);
    setCombo(0);
    setCallout(null);
    setErrorMsg(null);
    playSelectSound();
  };

  const handleCardClick = (card: MatchingCard) => {
    if (
      matchedPairIds.includes(card.pairId) ||
      sparklingPairIds.includes(card.pairId) ||
      mismatchIds.includes(card.id) ||
      isBoardSolved
    ) {
      return;
    }

    if (selectedId === card.id) {
      setSelectedId(null);
      return;
    }

    if (!selectedId) {
      setSelectedId(card.id);
      setErrorMsg(null);
      playSelectSound();
      speakCardSelection(card.label);
      return;
    }

    const firstCard = cards.find((c) => c.id === selectedId);
    if (!firstCard) return;

    setAttempts((prev) => prev + 1);

    if (firstCard.pairId === card.pairId) {
      const nextCombo = combo + 1;
      setCombo(nextCombo);
      setSelectedId(null);
      setErrorMsg(null);
      setSparklingPairIds((prev) => [...prev, card.pairId]);
      setCallout({ id: Date.now(), text: getComboText(nextCombo) });

      const willCompleteBoard =
        matchedPairIds.length + sparklingPairIds.length + 1 === totalPairs;
      if (willCompleteBoard) {
        playVictorySound();
      } else {
        playMatchSound(nextCombo);
      }
      speakCardMatch(firstCard.label, card.label);

      // Sparkle for 2 full seconds (2000ms) before disappearing
      const sparkleTimer = window.setTimeout(() => {
        setSparklingPairIds((prev) => prev.filter((id) => id !== card.pairId));
        setMatchedPairIds((prev) =>
          prev.includes(card.pairId) ? prev : [...prev, card.pairId]
        );
      }, 2000);
      timeoutsRef.current.push(sparkleTimer);

      const calloutTimer = window.setTimeout(() => {
        setCallout(null);
      }, 1500);
      timeoutsRef.current.push(calloutTimer);
    } else {
      setCombo(0);
      setMismatchIds([firstCard.id, card.id]);
      setSelectedId(null);
      playMismatchSound();
      speakCardMismatch();
      setErrorMsg('mismatch');
      const mismatchTimer = window.setTimeout(() => {
        setMismatchIds([]);
      }, 550);
      timeoutsRef.current.push(mismatchTimer);
    }
  };

  const visibleEqualitiesIds = [...new Set([...matchedPairIds, ...sparklingPairIds])];
  const foundEqualities = visibleEqualitiesIds
    .map((pid) => board.cards.find((c) => c.pairId === pid)?.equalityText)
    .filter((txt): txt is string => Boolean(txt));

  const gridColsClass =
    cards.length <= 6
      ? 'grid-cols-2 sm:grid-cols-3 max-w-4xl'
      : cards.length === 8
        ? 'grid-cols-2 sm:grid-cols-4 max-w-5xl'
        : cards.length === 10
          ? 'grid-cols-2 sm:grid-cols-5 max-w-6xl'
          : cards.length === 12
            ? 'grid-cols-3 sm:grid-cols-4 max-w-5xl'
            : cards.length === 14
              ? 'grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 max-w-7xl'
              : cards.length === 16
                ? 'grid-cols-2 sm:grid-cols-4 max-w-5xl'
                : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 max-w-6xl';

  return (
    <div className="flex-1 min-h-0 flex flex-col w-full">
      <div
        className={`flex-1 min-h-0 flex flex-col bg-[#131C31] overflow-hidden ${
          isFullscreen ? 'rounded-none border-0' : 'rounded-2xl border border-[#26334D]'
        }`}
      >
        {/* Slim Stage Header */}
        {!isFullscreen && (
        <div className="px-4 py-2.5 border-b border-[#26334D] flex flex-wrap items-center justify-between gap-2 bg-[#162038] shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-sm sm:text-base font-display font-bold text-[#F8FAFC]">
              {board.title}
            </h1>
            <span className="text-xs font-mono tabular-nums text-[#38BDF8] font-semibold pl-2.5 border-l border-[#334155]">
              {visibleEqualitiesIds.length}/{totalPairs} paires · {attempts} essais
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={toggleCardVoice}
              aria-label={cardVoiceOn ? 'Couper la voix des cartes' : 'Activer la voix des cartes'}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                cardVoiceOn
                  ? 'text-[#34D399] bg-[#064E3B]/50 border-[#10B981]/60'
                  : 'text-[#94A3B8] bg-[#1E293B] border-[#334155]'
              }`}
            >
              {cardVoiceOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{cardVoiceOn ? 'Voix cartes' : 'Voix coupée'}</span>
            </button>
            <button
              type="button"
              onClick={toggleSound}
              aria-label={soundOn ? 'Couper les effets sonores' : 'Activer les effets sonores'}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                soundOn
                  ? 'text-[#38BDF8] bg-[#0C4A6E]/40 border-[#0284C7]/60'
                  : 'text-[#94A3B8] bg-[#1E293B] border-[#334155]'
              }`}
            >
              {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{soundOn ? 'Effets' : 'Muet'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowHint((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#FDE68A] bg-[#451A03]/60 border border-[#B45309]/60 rounded-lg hover:bg-[#78350F]/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Lightbulb className="w-3.5 h-3.5 text-[#FBBF24]" />
              Indice
            </button>
            <button
              type="button"
              onClick={handleShuffle}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#CBD5E1] bg-[#1E293B] border border-[#334155] rounded-lg hover:bg-[#293548] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Mélanger</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#CBD5E1] bg-[#1E293B] border border-[#334155] rounded-lg hover:bg-[#293548] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Recommencer</span>
            </button>
          </div>
        </div>
        )}

        {/* Full-Height Playable Arena */}
        <div
          className={`relative flex-1 min-h-0 math-stage-grid flex flex-col items-center justify-center overflow-y-auto ${
            isFullscreen ? 'p-2.5 sm:p-5 gap-2' : 'p-4 sm:p-6 gap-4'
          }`}
        >
          {!isFullscreen && (
            <div className="relative flex items-center justify-center w-full shrink-0">
              <p className="text-center text-xs sm:text-sm font-medium text-[#CBD5E1] bg-[#131C31]/90 px-4 py-1.5 rounded-xl border border-[#26334D]">
                {board.instruction}
              </p>

              <AnimatePresence>
                {callout && (
                  <motion.div
                    key={callout.id}
                    initial={{ opacity: 0, y: 12, scale: 0.7 }}
                    animate={{ opacity: 1, y: -10, scale: 1.06 }}
                    exit={{ opacity: 0, y: -24, scale: 0.9 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 20 }}
                    className="pointer-events-none absolute -top-3 right-2 sm:right-8 z-30 px-3.5 py-1.5 rounded-xl bg-[#059669] text-white font-display font-bold text-sm shadow-lg border border-[#34D399]/50"
                  >
                    {callout.text}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {!isFullscreen && showHint && (
            <p className="text-xs sm:text-sm text-[#FDE68A] bg-[#451A03]/50 border border-[#B45309]/60 rounded-xl px-4 py-2 max-w-xl text-center shrink-0">
              {board.hint}
            </p>
          )}

          {/* Grid Table of Equalities filling available screen space */}
          {!isBoardSolved && (
            <div
              role="grid"
              aria-label="Tableau de correspondance des termes égaux"
              className={`grid ${gridColsClass} ${isFullscreen ? 'gap-2 sm:gap-4' : 'gap-3 sm:gap-4'} w-full my-auto`}
            >
              {cards.map((card) => {
                const isGone = matchedPairIds.includes(card.pairId);
                const isSparkling = sparklingPairIds.includes(card.pairId);
                const isSelected = selectedId === card.id;
                const isMismatch = mismatchIds.includes(card.id);

                const plainLength = card.label.replace(/[\{\}\[\]\|]/g, '').length;
                const cardTextClass =
                  plainLength >= 10
                    ? 'text-xs sm:text-sm lg:text-base'
                    : plainLength >= 7
                      ? 'text-sm sm:text-base lg:text-lg'
                      : 'text-base sm:text-xl lg:text-2xl';
                const cardHeightClass = isFullscreen
                  ? cards.length >= 12
                    ? 'h-16 sm:h-24 lg:h-30'
                    : 'h-22 sm:h-28 lg:h-32'
                  : 'h-22 sm:h-26 lg:h-30';

                return (
                  <div key={card.id} className={`relative ${cardHeightClass}`}>
                    <AnimatePresence mode="wait">
                      {!isGone ? (
                        <motion.button
                          key={`card-${card.id}`}
                          type="button"
                          onClick={() => handleCardClick(card)}
                          initial={{ scale: 0.92, opacity: 0 }}
                          animate={
                            isSparkling
                              ? {
                                  scale: [1, 1.07, 1.02, 1.07, 1.02],
                                  opacity: 1,
                                }
                              : isMismatch
                                ? {
                                    x: [0, -8, 8, -5, 5, 0],
                                    scale: 1,
                                    opacity: 1,
                                  }
                                : isSelected
                                  ? { scale: 1.04, y: -3, opacity: 1 }
                                  : { scale: 1, y: 0, x: 0, opacity: 1 }
                          }
                          exit={{
                            scale: 0,
                            opacity: 0,
                            transition: { duration: 0.28, ease: 'easeIn' },
                          }}
                          transition={{
                            duration: isSparkling ? 1.8 : isMismatch ? 0.35 : 0.16,
                            repeat: isSparkling ? Infinity : 0,
                            ease: 'easeInOut',
                          }}
                          whileTap={{ scale: 0.96 }}
                          className={`relative overflow-visible w-full h-full px-2 rounded-xl border-2 font-mono ${cardTextClass} font-semibold flex items-center justify-center select-none whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8] ${
                            isSparkling
                              ? 'border-[#34D399] bg-[#064E3B]/80 text-[#ECFDF5] shadow-[0_0_26px_rgba(52,211,153,0.45)] ring-2 ring-[#FBBF24]/60'
                              : isMismatch
                                ? 'border-[#F87171] bg-[#450A0A]/80 text-[#FECACA]'
                                : isSelected
                                  ? 'border-[#38BDF8] bg-[#0C4A6E]/70 text-[#F0F9FF] shadow-[0_0_18px_rgba(56,189,248,0.3)]'
                                  : 'border-[#334155] bg-[#1E293B] text-[#F8FAFC] hover:border-[#38BDF8] hover:bg-[#243247]'
                          }`}
                        >
                          {isSparkling && (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 overflow-hidden rounded-[10px]"
                            >
                              <span className="animate-card-shimmer block w-1/2 h-full bg-gradient-to-r from-transparent via-white/35 to-transparent" />
                            </span>
                          )}

                          <span className="relative z-10">{formatMathLabel(card.label)}</span>

                          {isSparkling &&
                            SPARKLE_STARS.map((star, idx) => (
                              <motion.span
                                key={idx}
                                aria-hidden="true"
                                style={{
                                  top: star.top,
                                  left: star.left,
                                  right: star.right,
                                  bottom: star.bottom,
                                }}
                                initial={{ scale: 0, opacity: 0, rotate: 0 }}
                                animate={{
                                  scale: [0, 1.3, 0.4, 1.2, 0],
                                  opacity: [0, 1, 0.7, 1, 0],
                                  rotate: [0, 90, 180],
                                }}
                                transition={{
                                  duration: 1.0,
                                  delay: star.delay,
                                  repeat: Infinity,
                                  ease: 'easeInOut',
                                }}
                                className="pointer-events-none absolute z-20"
                              >
                                <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                                  <path
                                    d="M8 0L9.8 6.2L16 8L9.8 9.8L8 16L6.2 9.8L0 8L6.2 6.2L8 0Z"
                                    fill={star.color}
                                  />
                                </svg>
                              </motion.span>
                            ))}
                        </motion.button>
                      ) : (
                        <div
                          aria-hidden="true"
                          className="w-full h-full rounded-xl border border-dashed border-[#26334D] bg-[#0B1120]/40"
                        />
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          )}

          {!isFullscreen && errorMsg && (
            <div
              role="alert"
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[#450A0A]/80 border border-[#DC2626]/60 text-[#FECACA] text-xs sm:text-sm shrink-0"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-[#F87171]" />
              <span>Ces deux expressions ne sont pas égales. Essaie une autre paire !</span>
            </div>
          )}

          {!isFullscreen && foundEqualities.length > 0 && (
            <div className="w-full max-w-5xl bg-[#131C31]/90 rounded-xl border border-[#26334D] px-3.5 py-2.5 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#94A3B8] mr-1">
                  Formules trouvées :
                </span>
                {foundEqualities.map((eq) => (
                  <motion.span
                    key={eq}
                    initial={{ scale: 0.85, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 360, damping: 22 }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#064E3B]/60 border border-[#10B981]/50 font-mono text-xs sm:text-sm font-semibold text-[#A7F3D0]"
                  >
                    {formatMathLabel(eq)} ✓
                  </motion.span>
                ))}
              </div>
            </div>
          )}

          {isBoardSolved && (
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 300, damping: 22 }}
              className="flex flex-col gap-3.5 px-5 py-4 rounded-2xl bg-[#064E3B]/75 border border-[#10B981]/60 text-[#ECFDF5] max-w-2xl w-full my-auto shadow-xl"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 text-sm sm:text-base font-semibold">
                  <CheckCircle2 className="w-6 h-6 shrink-0 text-[#34D399]" />
                  <span>
                    {hasNextBoard
                      ? `Tableau réussi en ${attempts} essais !`
                      : `Félicitations ! Tous les tableaux sont terminés (dernier en ${attempts} essais).`}
                  </span>
                </div>

                {willShowFact && soundOn && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border ${
                      isSpeakingFact
                        ? 'bg-[#0C4A6E]/70 border-[#38BDF8]/60 text-[#E0F2FE]'
                        : 'bg-[#065F46]/60 border-[#34D399]/40 text-[#A7F3D0]'
                    }`}
                  >
                    <Volume2 className={`w-3.5 h-3.5 ${isSpeakingFact ? 'animate-pulse text-[#38BDF8]' : ''}`} />
                    {isSpeakingFact ? 'Lecture vocale FR…' : 'Voix FR'}
                  </span>
                )}
              </div>

              {willShowFact && (
                <div className="rounded-xl bg-[#0F172A]/85 border border-[#38BDF8]/35 px-4 py-3 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#38BDF8]">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Le savais-tu ? · {board.fact.title}</span>
                  </div>
                  <p className="text-sm sm:text-base text-[#F8FAFC] leading-relaxed">
                    {board.fact.text}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-[#A7F3D0]">
                  {hasNextBoard
                    ? willShowFact && isSpeakingFact
                      ? 'Passage automatique au tableau suivant dès la fin de la lecture…'
                      : 'Passage automatique au tableau suivant…'
                    : 'Tu as maîtrisé tous les tableaux du calcul littéral !'}
                </span>

                {!hasNextBoard && (
                  <div className="flex items-center gap-2">
                    {willShowFact && soundOn && !isSpeakingFact && (
                      <button
                        type="button"
                        onClick={() => {
                          speechCleanupRef.current?.();
                          speechCleanupRef.current = speakFrenchFact(board.fact.spokenText, {
                            onStart: () => setIsSpeakingFact(true),
                            onEnd: () => setIsSpeakingFact(false),
                          });
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-[#E2E8F0] text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                        Réécouter
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onNext}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#059669] hover:bg-[#10B981] text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Rejouer depuis le début
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {hasNextBoard && !(willShowFact && isSpeakingFact) && (
                <div className="h-1.5 w-full rounded-full bg-[#064E3B] overflow-hidden">
                  <motion.div
                    initial={{ width: '0%' }}
                    animate={{ width: '100%' }}
                    transition={{
                      duration: willShowFact ? (soundOn ? 1.05 : 4.95) : 1.55,
                      ease: 'linear',
                    }}
                    className="h-full bg-[#34D399] rounded-full"
                  />
                </div>
              )}
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
};
