import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Award,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileCheck2,
  Layers,
  Lock,
  Send,
  Sparkles,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import {
  playNeedsWorkSound,
  playQuizClickSound,
  playQuizCompleteSound,
  playQuizNextSound,
  playSuccessBadgeSound,
} from '../utils/soundEffects';
import type {
  ClassroomParticipant,
  ClassroomQuiz,
  QuizAttempt,
  QuizQuestion,
} from '../types/classroom';

interface StudentQuizPanelProps {
  quizzes: ClassroomQuiz[];
  myAttempts: QuizAttempt[];
  onSubmitQuiz: (quizId: string, answers: Record<string, number[]>) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const QUESTION_BADGE_LABELS: Record<QuizQuestion['type'], string> = {
  qcm: 'QCM · 1 choix',
  true_false: 'Vrai / Faux',
  multiple_select: 'Choix multiples',
  fill_click: 'Compléter par clic',
};

const SingleStudentQuizCard: React.FC<{
  quiz: ClassroomQuiz;
  attempt?: QuizAttempt;
  onSubmit: (quizId: string, answers: Record<string, number[]>) => void;
}> = ({ quiz, attempt, onSubmit }) => {
  const [draftAnswers, setDraftAnswers] = useState<Record<string, number[]>>(() =>
    attempt?.answers ? { ...attempt.answers } : {}
  );
  const [editingAgain, setEditingAgain] = useState(false);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const [clickPulse, setClickPulse] = useState<{ qId: string; optIdx: number; ts: number } | null>(
    null
  );
  const [celebratePulse, setCelebratePulse] = useState(false);
  const autoAdvanceRef = useRef<number | null>(null);
  const prevCorrectionShownRef = useRef<boolean>(false);

  const clearPendingAdvance = () => {
    if (autoAdvanceRef.current !== null) {
      window.clearTimeout(autoAdvanceRef.current);
      autoAdvanceRef.current = null;
    }
  };

  useEffect(() => {
    clearPendingAdvance();
    setCurrentIdx(0);
    setSlideDir(1);
    prevCorrectionShownRef.current = false;
  }, [quiz.id]);

  useEffect(() => {
    if (attempt?.answers) {
      setDraftAnswers(attempt.answers);
      setEditingAgain(false);
    } else {
      setDraftAnswers({});
      setEditingAgain(false);
    }
  }, [quiz.id, attempt?.submittedAt]);

  useEffect(() => {
    return () => clearPendingAdvance();
  }, []);

  const totalQuestions = quiz.questions.length;
  const safeIdx = Math.min(currentIdx, Math.max(0, totalQuestions - 1));
  const currentQuestion = quiz.questions[safeIdx];

  const isRevealed = quiz.status === 'revealed';
  const showCorrection = isRevealed || (quiz.immediateFeedback && Boolean(attempt));
  const isLocked = Boolean(attempt) && (isRevealed || !editingAgain);

  // Sound + celebratory highlight when correction first appears
  useEffect(() => {
    if (showCorrection && attempt && !prevCorrectionShownRef.current) {
      prevCorrectionShownRef.current = true;
      setCelebratePulse(true);
      const ratio = attempt.maxScore > 0 ? attempt.score / attempt.maxScore : 1;
      if (ratio >= 0.5) {
        playSuccessBadgeSound();
      } else {
        playNeedsWorkSound();
      }
      const timer = window.setTimeout(() => setCelebratePulse(false), 1800);
      return () => window.clearTimeout(timer);
    }
    if (!showCorrection) {
      prevCorrectionShownRef.current = false;
    }
  }, [showCorrection, attempt]);

  const answeredCount = quiz.questions.filter(
    (q) => (draftAnswers[q.id]?.length ?? 0) > 0
  ).length;
  const allAnswered = answeredCount === totalQuestions && totalQuestions > 0;
  const firstUnansweredIdx = quiz.questions.findIndex(
    (q) => (draftAnswers[q.id]?.length ?? 0) === 0
  );

  const goToQuestion = (nextIdx: number, playSound = true) => {
    clearPendingAdvance();
    const clamped = Math.max(0, Math.min(totalQuestions - 1, nextIdx));
    if (clamped === safeIdx) return;
    setSlideDir(clamped > safeIdx ? 1 : -1);
    setCurrentIdx(clamped);
    if (playSound) playQuizNextSound();
  };

  const handleClickOption = (q: QuizQuestion, optIdx: number) => {
    if (isLocked) return;
    clearPendingAdvance();
    playQuizClickSound();
    setClickPulse({ qId: q.id, optIdx, ts: Date.now() });

    setDraftAnswers((prev) => {
      const current = prev[q.id] || [];
      if (q.type === 'multiple_select') {
        const exists = current.includes(optIdx);
        const next = exists
          ? current.filter((x) => x !== optIdx)
          : [...current, optIdx].sort((a, b) => a - b);
        return { ...prev, [q.id]: next };
      }
      return { ...prev, [q.id]: [optIdx] };
    });

    // Smooth auto-advance on single-choice questions so questions flow one after another
    if (q.type !== 'multiple_select' && safeIdx < totalQuestions - 1) {
      autoAdvanceRef.current = window.setTimeout(() => {
        autoAdvanceRef.current = null;
        setSlideDir(1);
        setCurrentIdx((prevIdx) => Math.min(totalQuestions - 1, prevIdx + 1));
        playQuizNextSound();
      }, 420);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!allAnswered || isLocked) return;
    clearPendingAdvance();
    if (!quiz.immediateFeedback) {
      playQuizCompleteSound();
    }
    setCelebratePulse(true);
    window.setTimeout(() => setCelebratePulse(false), 1600);
    onSubmit(quiz.id, draftAnswers);
    setEditingAgain(false);
  };

  const scopeBadge =
    quiz.visibility === 'private'
      ? { label: 'Test privé', cls: 'bg-[#4C1D95]/70 border-[#A78BFA]/60 text-[#EDE9FE]' }
      : quiz.visibility === 'group'
        ? {
            label: `Groupe · ${quiz.targetGroupName || 'Sous-groupe'}`,
            cls: 'bg-[#064E3B]/70 border-[#34D399]/60 text-[#D1FAE5]',
          }
        : { label: 'QCM en direct', cls: 'bg-[#0C4A6E]/70 border-[#38BDF8]/60 text-[#E0F2FE]' };

  const progressPct =
    totalQuestions > 0 ? Math.round(((safeIdx + 1) / totalQuestions) * 100) : 0;

  return (
    <motion.form
      onSubmit={handleSubmit}
      initial={{ opacity: 0, y: 8, scale: 0.99 }}
      animate={{
        opacity: 1,
        y: 0,
        scale: celebratePulse ? [1, 1.01, 1] : 1,
      }}
      transition={{ duration: 0.25 }}
      className={`rounded-2xl bg-[#131C31] border-2 p-4 space-y-4 shadow-lg transition-colors ${
        celebratePulse
          ? 'border-[#34D399] shadow-[#10B981]/25'
          : 'border-[#38BDF8]/45 shadow-black/20'
      }`}
    >
      {/* Quiz Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold ${scopeBadge.cls}`}
            >
              <Sparkles className="w-3 h-3" />
              {scopeBadge.label}
            </span>
            {quiz.sourceDocName && (
              <span className="text-[11px] text-[#94A3B8] truncate max-w-[200px]">
                Source : {quiz.sourceDocName}
              </span>
            )}
          </div>
          <h3 className="text-sm sm:text-base font-display font-bold text-[#F8FAFC]">
            {quiz.title}
          </h3>
        </div>

        {attempt ? (
          <div className="flex items-center gap-2 shrink-0">
            {showCorrection ? (
              <motion.span
                initial={{ scale: 0.85, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#064E3B]/80 border border-[#10B981] text-xs font-mono font-bold text-[#A7F3D0]"
              >
                <Award className="w-3.5 h-3.5 text-[#34D399]" />
                {attempt.score} / {attempt.maxScore}
              </motion.span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#0C4A6E]/70 border border-[#38BDF8]/60 text-xs font-bold text-[#E0F2FE]">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                Réponses envoyées
              </span>
            )}
          </div>
        ) : (
          <span className="px-2.5 py-1 rounded-lg bg-[#0B1120] border border-[#26334D] font-mono text-xs text-[#38BDF8] tabular-nums shrink-0">
            Question {safeIdx + 1}/{totalQuestions}
          </span>
        )}
      </div>

      {/* Progress Bar & Step Indicators */}
      <div className="space-y-2">
        <div className="h-1.5 w-full rounded-full bg-[#0B1120] overflow-hidden border border-[#1E293B]">
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-[#38BDF8] via-[#818CF8] to-[#34D399]"
            initial={false}
            animate={{ width: `${progressPct}%` }}
            transition={{ type: 'spring', stiffness: 260, damping: 26 }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {quiz.questions.map((q, idx) => {
            const isCurrent = idx === safeIdx;
            const hasAnswer = (draftAnswers[q.id]?.length ?? 0) > 0;
            const qOk = attempt?.questionResults?.[q.id];

            let pillCls = 'bg-[#0B1120] border-[#26334D] text-[#94A3B8] hover:border-[#38BDF8]';
            if (showCorrection && attempt) {
              pillCls = qOk
                ? isCurrent
                  ? 'bg-[#059669] border-[#6EE7B7] text-white'
                  : 'bg-[#064E3B]/60 border-[#10B981]/60 text-[#A7F3D0]'
                : isCurrent
                  ? 'bg-[#DC2626] border-[#FCA5A5] text-white'
                  : 'bg-[#450A0A]/60 border-[#EF4444]/60 text-[#FECACA]';
            } else if (isCurrent) {
              pillCls = 'bg-[#0284C7] border-[#7DD3FC] text-white shadow-sm shadow-[#0284C7]/40';
            } else if (hasAnswer) {
              pillCls = 'bg-[#0C4A6E]/55 border-[#38BDF8]/60 text-[#BAE6FD]';
            }

            return (
              <button
                key={q.id}
                type="button"
                onClick={() => goToQuestion(idx)}
                className={`min-w-[32px] h-7 px-2 rounded-lg border font-mono text-[11px] font-bold transition-all cursor-pointer shrink-0 ${pillCls}`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sequential Single Question Stage */}
      {currentQuestion && (() => {
        const q = currentQuestion;
        const selected = draftAnswers[q.id] || [];
        const correctSet = new Set(q.correctIndices || []);
        const questionOk = attempt?.questionResults?.[q.id];

        const renderPrompt = () => {
          if (q.type !== 'fill_click' || !q.prompt.includes('[___]')) {
            return (
              <p className="text-sm sm:text-base font-semibold text-[#F8FAFC] leading-snug">
                {q.prompt}
              </p>
            );
          }
          const parts = q.prompt.split('[___]');
          const chosenWord = selected.length > 0 ? q.options[selected[0]] : null;
          return (
            <p className="text-sm sm:text-base font-semibold text-[#F8FAFC] leading-relaxed">
              {parts.map((part, idx) => (
                <React.Fragment key={idx}>
                  {part}
                  {idx < parts.length - 1 && (
                    <motion.span
                      key={chosenWord || 'empty'}
                      initial={{ scale: 0.9 }}
                      animate={{ scale: 1 }}
                      className={`inline-block mx-1 px-2.5 py-0.5 rounded-lg border font-bold ${
                        chosenWord
                          ? 'bg-[#0C4A6E] border-[#38BDF8] text-[#E0F2FE]'
                          : 'bg-[#0B1120] border-dashed border-[#64748B] text-[#94A3B8]'
                      }`}
                    >
                      {chosenWord || '______'}
                    </motion.span>
                  )}
                </React.Fragment>
              ))}
            </p>
          );
        };

        return (
          <div className="overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={q.id}
                initial={{ opacity: 0, x: slideDir * 36, scale: 0.985 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: slideDir * -36, scale: 0.985 }}
                transition={{ duration: 0.22, ease: 'easeOut' }}
                className={`rounded-xl border p-3.5 sm:p-4 space-y-3 ${
                  showCorrection && attempt
                    ? questionOk
                      ? 'bg-[#064E3B]/20 border-[#10B981]/60'
                      : 'bg-[#450A0A]/20 border-[#EF4444]/60'
                    : 'bg-[#0B1120] border-[#26334D]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-[#1E293B] font-mono text-xs font-bold text-[#38BDF8]">
                      Question {safeIdx + 1} / {totalQuestions}
                    </span>
                    <span className="text-[11px] text-[#94A3B8]">
                      {QUESTION_BADGE_LABELS[q.type]} · {q.points} pt{q.points > 1 ? 's' : ''}
                    </span>
                  </div>
                  {showCorrection && attempt && (
                    <motion.span
                      initial={{ scale: 0.85, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className={`inline-flex items-center gap-1 text-xs font-bold ${
                        questionOk ? 'text-[#34D399]' : 'text-[#FCA5A5]'
                      }`}
                    >
                      {questionOk ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          Correct
                        </>
                      ) : (
                        <>
                          <XCircle className="w-4 h-4" />
                          Incorrect
                        </>
                      )}
                    </motion.span>
                  )}
                </div>

                {renderPrompt()}

                <div
                  className={`grid gap-2.5 ${
                    q.type === 'true_false'
                      ? 'grid-cols-2'
                      : q.type === 'fill_click'
                        ? 'grid-cols-2 sm:grid-cols-4'
                        : 'grid-cols-1 sm:grid-cols-2'
                  }`}
                >
                  {q.options.map((opt, optIdx) => {
                    const isSelected = selected.includes(optIdx);
                    const isExpected = correctSet.has(optIdx);
                    const isJustClicked =
                      clickPulse?.qId === q.id && clickPulse?.optIdx === optIdx;

                    let btnCls =
                      'bg-[#131C31] border-[#26334D] text-[#E2E8F0] hover:border-[#38BDF8] hover:bg-[#162038]';
                    if (showCorrection) {
                      if (isExpected && isSelected) {
                        btnCls =
                          'bg-[#064E3B]/85 border-[#10B981] text-[#A7F3D0] shadow-md shadow-[#10B981]/20';
                      } else if (isExpected && !isSelected) {
                        btnCls = 'bg-[#064E3B]/35 border-[#34D399] border-dashed text-[#A7F3D0]';
                      } else if (!isExpected && isSelected) {
                        btnCls = 'bg-[#450A0A]/80 border-[#EF4444] text-[#FECACA]';
                      } else {
                        btnCls = 'bg-[#0F172A] border-[#1E293B] text-[#64748B]';
                      }
                    } else if (isSelected) {
                      btnCls =
                        'bg-[#0284C7] border-[#7DD3FC] text-white shadow-lg shadow-[#0284C7]/35 ring-2 ring-[#38BDF8]/40';
                    }

                    return (
                      <motion.button
                        key={optIdx}
                        type="button"
                        disabled={isLocked}
                        whileHover={isLocked ? undefined : { scale: 1.015 }}
                        whileTap={isLocked ? undefined : { scale: 0.97 }}
                        animate={
                          isJustClicked
                            ? { scale: [0.97, 1.03, 1] }
                            : { scale: 1 }
                        }
                        transition={{ duration: 0.18 }}
                        onClick={() => handleClickOption(q, optIdx)}
                        className={`px-3.5 py-3 rounded-xl border text-left text-xs sm:text-sm font-medium transition-colors flex items-center gap-2.5 ${
                          isLocked ? 'cursor-default' : 'cursor-pointer'
                        } ${btnCls}`}
                      >
                        {q.type !== 'true_false' && q.type !== 'fill_click' && (
                          <span
                            className={`w-6 h-6 rounded-lg flex items-center justify-center font-mono text-xs font-bold shrink-0 ${
                              isSelected
                                ? 'bg-white/25 text-white'
                                : 'bg-[#0B1120] border border-[#334155] text-[#94A3B8]'
                            }`}
                          >
                            {q.type === 'multiple_select' && isSelected ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              OPTION_LETTERS[optIdx] || optIdx + 1
                            )}
                          </span>
                        )}
                        <span className="flex-1 leading-snug">{opt}</span>
                      </motion.button>
                    );
                  })}
                </div>

                {showCorrection && q.explanation && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-lg bg-[#0C4A6E]/35 border border-[#38BDF8]/30 px-3 py-2 text-xs text-[#E0F2FE]"
                  >
                    <strong className="text-[#38BDF8]">Explication : </strong>
                    {q.explanation}
                  </motion.div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        );
      })()}

      {/* Step Navigation + Final Submit */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safeIdx === 0}
            onClick={() => goToQuestion(safeIdx - 1)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] disabled:opacity-40 text-xs font-semibold text-[#CBD5E1] cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Précédent</span>
          </button>

          {safeIdx < totalQuestions - 1 && (
            <button
              type="button"
              onClick={() => goToQuestion(safeIdx + 1)}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#0C4A6E]/70 hover:bg-[#0284C7] border border-[#38BDF8]/50 text-xs font-bold text-[#E0F2FE] cursor-pointer"
            >
              <span>Suivante</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 ml-auto">
          {!attempt || editingAgain ? (
            <>
              {!allAnswered && safeIdx === totalQuestions - 1 && firstUnansweredIdx !== -1 && (
                <button
                  type="button"
                  onClick={() => goToQuestion(firstUnansweredIdx)}
                  className="px-3 py-2 rounded-xl bg-[#451A03]/70 hover:bg-[#78350F] border border-[#F59E0B]/60 text-xs font-semibold text-[#FDE68A] cursor-pointer"
                >
                  Aller à Q{firstUnansweredIdx + 1} ({answeredCount}/{totalQuestions})
                </button>
              )}
              <motion.button
                type="submit"
                disabled={!allAnswered}
                animate={
                  allAnswered
                    ? { scale: [1, 1.03, 1] }
                    : { scale: 1 }
                }
                transition={{ duration: 0.4 }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#059669] hover:bg-[#10B981] disabled:opacity-45 text-white text-xs sm:text-sm font-bold shadow-lg shadow-[#059669]/25 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>
                  Valider mes réponses ({answeredCount}/{totalQuestions})
                </span>
              </motion.button>
            </>
          ) : (
            <>
              <span className="text-xs text-[#CBD5E1]">
                {showCorrection
                  ? `Score : ${attempt.score} / ${attempt.maxScore}`
                  : 'En attente du corrigé'}
              </span>
              {!isRevealed && !quiz.immediateFeedback && (
                <button
                  type="button"
                  onClick={() => setEditingAgain(true)}
                  className="px-3 py-1.5 rounded-xl bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs font-semibold text-[#38BDF8] cursor-pointer"
                >
                  Modifier mes clics
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </motion.form>
  );
};

export const StudentQuizPanel: React.FC<StudentQuizPanelProps> = ({
  quizzes,
  myAttempts,
  onSubmitQuiz,
}) => {
  if (quizzes.length === 0) return null;

  return (
    <div className="space-y-3">
      {quizzes.map((quiz) => (
        <SingleStudentQuizCard
          key={quiz.id}
          quiz={quiz}
          attempt={myAttempts.find((a) => a.quizId === quiz.id)}
          onSubmit={onSubmitQuiz}
        />
      ))}
    </div>
  );
};

interface TeacherQuizMonitorProps {
  quizzes: ClassroomQuiz[];
  attempts: QuizAttempt[];
  students: ClassroomParticipant[];
  onOpenGenerator: () => void;
  onRevealToggle: (quizId: string, status: 'active' | 'revealed') => void;
  onClearQuiz: (quiz: ClassroomQuiz) => void;
}

export const TeacherQuizMonitor: React.FC<TeacherQuizMonitorProps> = ({
  quizzes,
  attempts,
  students,
  onOpenGenerator,
  onRevealToggle,
  onClearQuiz,
}) => {
  const [selectedQuizId, setSelectedQuizId] = useState<string>(quizzes[0]?.id || '');

  useEffect(() => {
    if (quizzes.length === 0) {
      setSelectedQuizId('');
      return;
    }
    if (!quizzes.some((q) => q.id === selectedQuizId)) {
      setSelectedQuizId(quizzes[0].id);
    }
  }, [quizzes, selectedQuizId]);

  const activeQuiz = useMemo(
    () => quizzes.find((q) => q.id === selectedQuizId) || quizzes[0] || null,
    [quizzes, selectedQuizId]
  );

  const quizAttempts = useMemo(() => {
    if (!activeQuiz) return [];
    return attempts
      .filter((a) => a.quizId === activeQuiz.id)
      .sort((a, b) => b.submittedAt - a.submittedAt);
  }, [attempts, activeQuiz]);

  const targetStudentsCount = useMemo(() => {
    if (!activeQuiz) return 0;
    if (activeQuiz.visibility === 'private') return 1;
    if (activeQuiz.visibility === 'group' && activeQuiz.targetGroupId) {
      return students.filter((s) => s.groupId === activeQuiz.targetGroupId).length;
    }
    return students.length;
  }, [activeQuiz, students]);

  const avgScore = useMemo(() => {
    if (quizAttempts.length === 0) return null;
    const total = quizAttempts.reduce((acc, a) => acc + a.score, 0);
    const max = quizAttempts[0].maxScore || 1;
    return {
      avg: (total / quizAttempts.length).toFixed(1),
      max,
    };
  }, [quizAttempts]);

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-y-auto p-3 sm:p-4 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div>
          <h3 className="text-xs sm:text-sm font-display font-bold text-[#F8FAFC]">
            Tests objectifs &amp; QCM en direct
          </h3>
          <p className="text-[11px] text-[#94A3B8]">
            Importez un QCM externe (0 quota IA) ou générez par prompt/document et suivez les clics en temps réel.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenGenerator}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-[#059669] to-[#0284C7] hover:from-[#10B981] hover:to-[#0EA5E9] text-white text-xs font-bold cursor-pointer shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Nouveau QCM / Test</span>
        </button>
      </div>

      {quizzes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#334155] bg-[#0B1120]/50 p-6 text-center space-y-3 my-auto">
          <FileCheck2 className="w-8 h-8 text-[#38BDF8] mx-auto opacity-80" />
          <div className="space-y-1">
            <p className="text-xs sm:text-sm font-semibold text-[#E2E8F0]">
              Aucun QCM ou test actif pour cette séance
            </p>
            <p className="text-xs text-[#94A3B8]">
              Collez un QCM externe avec son corrigé (sans quota IA), ou générez-en un par prompt ou document.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenGenerator}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#10B981] text-white text-xs font-bold cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Importer un QCM externe ou générer</span>
          </button>
        </div>
      ) : (
        activeQuiz && (
          <>
            {/* Quiz Selector if multiple active (public/group/private) */}
            {quizzes.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 shrink-0">
                {quizzes.map((qz) => (
                  <button
                    key={qz.id}
                    type="button"
                    onClick={() => setSelectedQuizId(qz.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                      activeQuiz.id === qz.id
                        ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                        : 'bg-[#0B1120] border-[#26334D] text-[#CBD5E1]'
                    }`}
                  >
                    {qz.visibility === 'private' ? (
                      <Lock className="w-3 h-3" />
                    ) : qz.visibility === 'group' ? (
                      <Layers className="w-3 h-3" />
                    ) : (
                      <Eye className="w-3 h-3" />
                    )}
                    <span>
                      {qz.visibility === 'private'
                        ? qz.targetStudentName
                        : qz.visibility === 'group'
                          ? qz.targetGroupName
                          : 'Classe'}
                      {' · '}
                      {qz.title}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Active Quiz Header & Controls */}
            <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3 space-y-2.5 shrink-0">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-[#F8FAFC] truncate">
                    {activeQuiz.title}
                  </div>
                  <div className="text-[11px] text-[#94A3B8]">
                    {activeQuiz.questions.length} question{activeQuiz.questions.length > 1 ? 's' : ''}
                    {activeQuiz.sourceDocName ? ` · ${activeQuiz.sourceDocName}` : ''}
                    {' · '}
                    {activeQuiz.visibility === 'private'
                      ? `Privé (${activeQuiz.targetStudentName})`
                      : activeQuiz.visibility === 'group'
                        ? `Groupe ${activeQuiz.targetGroupName}`
                        : 'Toute la classe'}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onRevealToggle(
                        activeQuiz.id,
                        activeQuiz.status === 'revealed' ? 'active' : 'revealed'
                      )
                    }
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      activeQuiz.status === 'revealed'
                        ? 'bg-[#064E3B] border border-[#10B981] text-[#A7F3D0]'
                        : 'bg-[#D97706] hover:bg-[#F59E0B] text-white'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>
                      {activeQuiz.status === 'revealed'
                        ? 'Corrigé affiché ✓'
                        : 'Afficher le corrigé'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onClearQuiz(activeQuiz)}
                    title="Fermer et retirer ce test"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#450A0A]/80 hover:bg-[#7F1D1D] border border-[#DC2626]/60 text-xs font-semibold text-[#FECACA] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Fermer</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-[#131C31] border border-[#26334D] px-3 py-2 flex items-center justify-between">
                  <span className="text-[11px] text-[#94A3B8] inline-flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-[#38BDF8]" />
                    Participation
                  </span>
                  <span className="font-mono text-xs font-bold text-[#F8FAFC] tabular-nums">
                    {quizAttempts.length} / {Math.max(targetStudentsCount, quizAttempts.length)}
                  </span>
                </div>
                <div className="rounded-lg bg-[#131C31] border border-[#26334D] px-3 py-2 flex items-center justify-between">
                  <span className="text-[11px] text-[#94A3B8] inline-flex items-center gap-1">
                    <Award className="w-3.5 h-3.5 text-[#34D399]" />
                    Score moyen
                  </span>
                  <span className="font-mono text-xs font-bold text-[#A7F3D0] tabular-nums">
                    {avgScore ? `${avgScore.avg} / ${avgScore.max}` : '—'}
                  </span>
                </div>
              </div>
            </div>

            {/* Per-Student Results */}
            {quizAttempts.length > 0 && (
              <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3 space-y-2 shrink-0">
                <div className="text-xs font-bold text-[#CBD5E1]">
                  Réponses reçues ({quizAttempts.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {quizAttempts.map((att) => {
                    const pct = att.maxScore > 0 ? att.score / att.maxScore : 0;
                    return (
                      <div
                        key={att.studentId}
                        className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs ${
                          pct >= 0.7
                            ? 'bg-[#064E3B]/45 border-[#10B981]/60 text-[#D1FAE5]'
                            : pct >= 0.4
                              ? 'bg-[#451A03]/45 border-[#F59E0B]/60 text-[#FDE68A]'
                              : 'bg-[#450A0A]/45 border-[#EF4444]/60 text-[#FECACA]'
                        }`}
                      >
                        <span className="font-bold">{att.studentName}</span>
                        <span className="font-mono font-bold tabular-nums">
                          {att.score}/{att.maxScore}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Question-by-Question Click Distribution */}
            <div className="space-y-2.5">
              {activeQuiz.questions.map((q, qIdx) => {
                const correctSet = new Set(q.correctIndices || []);
                const totalResponses = quizAttempts.length;
                return (
                  <div
                    key={q.id}
                    className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-[#F8FAFC]">
                        <span className="text-[#38BDF8] font-mono mr-1.5">Q{qIdx + 1}.</span>
                        {q.prompt}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {q.options.map((opt, optIdx) => {
                        const isCorrect = correctSet.has(optIdx);
                        const clicks = quizAttempts.filter((a) =>
                          (a.answers[q.id] || []).includes(optIdx)
                        ).length;
                        const pct =
                          totalResponses > 0 ? Math.round((clicks / totalResponses) * 100) : 0;
                        return (
                          <div key={optIdx} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span
                                className={`inline-flex items-center gap-1.5 truncate ${
                                  isCorrect ? 'font-bold text-[#34D399]' : 'text-[#CBD5E1]'
                                }`}
                              >
                                {isCorrect && <Check className="w-3 h-3 shrink-0" />}
                                <span className="truncate">{opt}</span>
                              </span>
                              <span className="font-mono text-[#94A3B8] tabular-nums shrink-0">
                                {clicks} ({pct}%)
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-[#131C31] overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  isCorrect ? 'bg-[#10B981]' : 'bg-[#38BDF8]'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )
      )}
    </div>
  );
};
