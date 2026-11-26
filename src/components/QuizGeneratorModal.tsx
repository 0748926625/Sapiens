import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Eye,
  FileText,
  Layers,
  Loader2,
  Lock,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { parseExternalQuizText } from '../utils/parseExternalQuiz';
import { apiUrl } from '../utils/serverUrl';
import type {
  BoardVisibility,
  ClassroomGroup,
  ClassroomParticipant,
  QuizQuestion,
  QuizQuestionType,
} from '../types/classroom';

export interface PublishQuizPayload {
  title: string;
  sourceDocName?: string;
  visibility: BoardVisibility;
  targetGroupId?: string;
  targetStudentId?: string;
  immediateFeedback: boolean;
  questions: QuizQuestion[];
}

interface QuizGeneratorModalProps {
  open: boolean;
  trainerAuthToken: string | null;
  groups: ClassroomGroup[];
  students: ClassroomParticipant[];
  defaultVisibility?: BoardVisibility;
  defaultGroupId?: string;
  defaultStudentId?: string;
  onClose: () => void;
  onPublish: (payload: PublishQuizPayload) => void;
}

const QUESTION_TYPE_LABELS: Record<QuizQuestionType, string> = {
  qcm: 'QCM (1 choix)',
  true_false: 'Vrai / Faux',
  multiple_select: 'Choix multiples',
  fill_click: 'Compléter par clic',
};

const MAX_FILE_BYTES = 10 * 1024 * 1024;

const readFileAsBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Impossible de lire ce fichier.'));
      }
    };
    reader.onerror = () => reject(new Error('Erreur de lecture du fichier.'));
    reader.readAsDataURL(file);
  });

const createEmptyQuestion = (type: QuizQuestionType = 'qcm'): QuizQuestion => ({
  id: `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
  type,
  prompt: type === 'fill_click' ? 'Complétez : Le résultat de [___] est...' : '',
  options: type === 'true_false' ? ['Vrai', 'Faux'] : ['Option A', 'Option B', 'Option C', 'Option D'],
  correctIndices: [0],
  explanation: '',
  points: 1,
});

export const QuizGeneratorModal: React.FC<QuizGeneratorModalProps> = ({
  open,
  trainerAuthToken,
  groups,
  students,
  defaultVisibility = 'public',
  defaultGroupId = '',
  defaultStudentId = '',
  onClose,
  onPublish,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const externalFileInputRef = useRef<HTMLInputElement | null>(null);

  // Source mode ('external' | 'prompt' | 'document') & config
  const [sourceMode, setSourceMode] = useState<'external' | 'prompt' | 'document'>('external');
  const [externalQuizText, setExternalQuizText] = useState('');
  const [externalSourceName, setExternalSourceName] = useState<string | undefined>(undefined);
  const [showPromptHelper, setShowPromptHelper] = useState(true);
  const [extTheme, setExtTheme] = useState('');
  const [extCount, setExtCount] = useState<number>(20);
  const [extLevel, setExtLevel] = useState<'accessible' | 'intermédiaire' | 'approfondi'>('intermédiaire');
  const [promptCopied, setPromptCopied] = useState(false);
  const [parseSummary, setParseSummary] = useState<{
    count: number;
    matched: number;
    warnings: string[];
  } | null>(null);
  const [topicPrompt, setTopicPrompt] = useState('');
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    mimeType: string;
    size: number;
    base64: string;
  } | null>(null);
  const [rawText, setRawText] = useState('');
  const [questionFormat, setQuestionFormat] = useState<'mixed' | QuizQuestionType>('mixed');
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [instructions, setInstructions] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Editable quiz draft
  const [quizTitle, setQuizTitle] = useState('');
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [visibility, setVisibility] = useState<BoardVisibility>(defaultVisibility);
  const [targetGroupId, setTargetGroupId] = useState<string>(defaultGroupId || groups[0]?.id || '');
  const [targetStudentId, setTargetStudentId] = useState<string>(defaultStudentId);
  const [immediateFeedback, setImmediateFeedback] = useState<boolean>(true);

  useEffect(() => {
    if (!open) return;
    setVisibility(defaultVisibility);
    setTargetGroupId(defaultGroupId || groups[0]?.id || '');
    setTargetStudentId(defaultStudentId);
  }, [open, defaultVisibility, defaultGroupId, defaultStudentId, groups]);

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);

    if (file.size > MAX_FILE_BYTES) {
      setError('Le document est trop volumineux (10 Mo maximum).');
      return;
    }

    try {
      const base64 = await readFileAsBase64(file);
      setSelectedFile({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        base64,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement du document.');
    }
  };

  const applyExternalQuizParse = (textToParse: string, docName?: string) => {
    setError(null);
    const trimmed = textToParse.trim();
    if (!trimmed) {
      setError(
        'Collez votre QCM (avec les questions, les choix A/B/C/D et le corrigé) ou importez un fichier texte / Word.'
      );
      return;
    }
    const parsed = parseExternalQuizText(trimmed);
    if (parsed.questions.length === 0) {
      setParseSummary(null);
      setError(
        'Aucune question exploitable détectée. Vérifiez que chaque question comporte au moins 2 options (ex. : A) …, B) …).'
      );
      return;
    }
    setQuizTitle(parsed.title);
    setQuestions(parsed.questions);
    setExternalSourceName(docName);
    setParseSummary({
      count: parsed.questions.length,
      matched: parsed.matchedAnswersCount,
      warnings: parsed.warnings,
    });
  };

  const handleExternalFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);

    if (file.size > MAX_FILE_BYTES) {
      setError('Le fichier est trop volumineux (10 Mo maximum).');
      return;
    }

    const lower = file.name.toLowerCase();
    try {
      let text = '';
      if (lower.endsWith('.docx')) {
        setGenerating(true);
        const base64 = await readFileAsBase64(file);
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (trainerAuthToken) headers.Authorization = `Bearer ${trainerAuthToken}`;
        const res = await fetch(apiUrl('/api/classroom/extract-docx-text'), {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({ fileBase64: base64 }),
        });
        const data = (await res.json()) as { ok?: boolean; text?: string; error?: string };
        if (!res.ok || !data.ok || !data.text) {
          throw new Error(data.error || 'Impossible de lire ce fichier .docx.');
        }
        text = data.text;
      } else {
        text = await file.text();
      }
      setExternalQuizText(text);
      applyExternalQuizParse(text, file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la lecture du fichier.');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerate = async () => {
    if (sourceMode === 'prompt') {
      if (topicPrompt.trim().length < 3) {
        setError('Décrivez le sujet ou collez votre prompt (au moins 3 caractères).');
        return;
      }
    } else if (!selectedFile && !rawText.trim()) {
      setError('Chargez un document (PDF, DOCX, TXT, image) ou collez un texte de cours.');
      return;
    }

    setGenerating(true);
    setError(null);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (trainerAuthToken) {
        headers.Authorization = `Bearer ${trainerAuthToken}`;
      }
      const payload =
        sourceMode === 'prompt'
          ? {
              topicPrompt: topicPrompt.trim(),
              questionCount,
              questionFormat,
              difficulty,
              instructions: instructions.trim() || undefined,
            }
          : {
              fileName: selectedFile?.name,
              mimeType: selectedFile?.mimeType,
              fileBase64: selectedFile?.base64,
              rawText: rawText.trim() || undefined,
              questionCount,
              questionFormat,
              difficulty,
              instructions: instructions.trim() || undefined,
            };

      const res = await fetch(apiUrl('/api/classroom/generate-quiz'), {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        quiz?: { title: string; questions: QuizQuestion[] };
      };

      if (!res.ok || !data.ok || !data.quiz) {
        throw new Error(data.error || 'Impossible de générer le test.');
      }

      setQuizTitle(data.quiz.title);
      setQuestions(data.quiz.questions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la génération.');
    } finally {
      setGenerating(false);
    }
  };

  const handleStartManual = () => {
    setError(null);
    if (!quizTitle.trim()) {
      setQuizTitle('Quiz de cours');
    }
    setQuestions((prev) => (prev.length > 0 ? prev : [createEmptyQuestion('qcm')]));
  };

  const updateQuestion = (idx: number, patch: Partial<QuizQuestion>) => {
    setQuestions((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, ...patch } : q))
    );
  };

  const handleChangeQuestionType = (idx: number, nextType: QuizQuestionType) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== idx) return q;
        let nextOptions = [...q.options];
        let nextCorrect = [...(q.correctIndices || [0])];
        if (nextType === 'true_false') {
          nextOptions = ['Vrai', 'Faux'];
          nextCorrect = [nextCorrect[0] === 1 ? 1 : 0];
        } else if (q.type === 'true_false') {
          nextOptions = ['Option A', 'Option B', 'Option C', 'Option D'];
          nextCorrect = [0];
        }
        if (nextType !== 'multiple_select') {
          nextCorrect = [nextCorrect[0] ?? 0];
        }
        return {
          ...q,
          type: nextType,
          options: nextOptions,
          correctIndices: nextCorrect,
        };
      })
    );
  };

  const toggleCorrectIndex = (qIdx: number, optIdx: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        if (q.type !== 'multiple_select') {
          return { ...q, correctIndices: [optIdx] };
        }
        const current = q.correctIndices || [];
        const exists = current.includes(optIdx);
        const next = exists
          ? current.filter((x) => x !== optIdx)
          : [...current, optIdx].sort((a, b) => a - b);
        return { ...q, correctIndices: next.length > 0 ? next : [optIdx] };
      })
    );
  };

  const handleOptionChange = (qIdx: number, optIdx: number, val: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOptions = q.options.map((o, oi) => (oi === optIdx ? val : o));
        return { ...q, options: nextOptions };
      })
    );
  };

  const handleAddOption = (qIdx: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx || q.options.length >= 6 || q.type === 'true_false') return q;
        return {
          ...q,
          options: [...q.options, `Option ${String.fromCharCode(65 + q.options.length)}`],
        };
      })
    );
  };

  const handleRemoveOption = (qIdx: number, optIdx: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx || q.options.length <= 2 || q.type === 'true_false') return q;
        const nextOptions = q.options.filter((_, oi) => oi !== optIdx);
        const nextCorrect = (q.correctIndices || [0])
          .filter((c) => c !== optIdx)
          .map((c) => (c > optIdx ? c - 1 : c));
        return {
          ...q,
          options: nextOptions,
          correctIndices: nextCorrect.length > 0 ? nextCorrect : [0],
        };
      })
    );
  };

  const handlePublish = () => {
    setError(null);
    if (questions.length === 0) {
      setError('Générez ou ajoutez au moins une question avant de publier.');
      return;
    }
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (!q.prompt.trim()) {
        setError(`La question ${i + 1} doit avoir un énoncé.`);
        return;
      }
      if (q.options.some((o) => !o.trim())) {
        setError(`Toutes les options de la question ${i + 1} doivent être remplies.`);
        return;
      }
    }
    if (visibility === 'group' && !targetGroupId) {
      setError('Sélectionnez un sous-groupe destinataire.');
      return;
    }
    if (visibility === 'private' && !targetStudentId) {
      setError('Sélectionnez un élève destinataire.');
      return;
    }

    onPublish({
      title: quizTitle.trim() || 'Test objectif interactif',
      sourceDocName:
        sourceMode === 'document'
          ? selectedFile?.name
          : sourceMode === 'external'
            ? externalSourceName
            : undefined,
      visibility,
      targetGroupId: visibility === 'group' ? targetGroupId : undefined,
      targetStudentId: visibility === 'private' ? targetStudentId : undefined,
      immediateFeedback,
      questions,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Générer un QCM ou test objectif depuis un prompt ou un document"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
    >
      <div className="w-full max-w-4xl max-h-[92dvh] rounded-2xl bg-[#131C31] border border-[#26334D] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#26334D] bg-[#162038] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0C4A6E]/70 border border-[#38BDF8]/50 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-[#38BDF8]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-display font-bold text-[#F8FAFC] truncate">
                Importer ou créer un QCM / Test objectif
              </h2>
              <p className="text-[11px] sm:text-xs text-[#94A3B8] truncate">
                Importez un QCM externe (0 quota IA) ou générez par prompt / document · Affichage question par question
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-xl bg-[#1E293B] hover:bg-[#334155] text-[#CBD5E1] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-5">
          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#450A0A]/85 border border-[#EF4444]/70 text-[#FECACA] text-xs sm:text-sm"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-[#F87171]" />
              <span>{error}</span>
            </div>
          )}

          {/* Step 1: Source Mode (External vs Prompt AI vs Document AI) */}
          <div className="rounded-2xl bg-[#0B1120] border border-[#26334D] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-display font-bold text-[#F8FAFC]">
                1. Source du QCM / Test
              </span>
              <button
                type="button"
                onClick={handleStartManual}
                className="text-xs font-semibold text-[#38BDF8] hover:underline cursor-pointer"
              >
                + Créer manuellement question par question
              </button>
            </div>

            {/* 3-Tab Mode Switcher */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#131C31] border border-[#26334D]">
              <button
                type="button"
                onClick={() => {
                  setSourceMode('external');
                  setError(null);
                }}
                className={`inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                  sourceMode === 'external'
                    ? 'bg-gradient-to-r from-[#059669] to-[#0D9488] text-white shadow'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                <ClipboardPaste className="w-4 h-4" />
                <span>QCM externe (Sans IA)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceMode('prompt');
                  setError(null);
                }}
                className={`inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                  sourceMode === 'prompt'
                    ? 'bg-gradient-to-r from-[#0284C7] to-[#7C3AED] text-white shadow'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                <Wand2 className="w-4 h-4" />
                <span>Par prompt (IA)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceMode('document');
                  setError(null);
                }}
                className={`inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                  sourceMode === 'document'
                    ? 'bg-gradient-to-r from-[#0284C7] to-[#2563EB] text-white shadow'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>Document (IA)</span>
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.md,.csv,.json,image/png,image/jpeg,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
            <input
              ref={externalFileInputRef}
              type="file"
              accept=".txt,.md,.csv,.docx,text/plain,text/markdown"
              onChange={handleExternalFileChange}
              className="hidden"
            />

            {sourceMode === 'external' ? (
              <div className="space-y-3">
                {/* External Prompt Helper */}
                <div className="rounded-xl bg-[#131C31] border border-[#26334D] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowPromptHelper((p) => !p)}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#162038] transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-bold text-[#7DD3FC]">
                      <Wand2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Prompt à copier pour générer un QCM au bon format (ChatGPT, Claude, Gemini…)</span>
                    </span>
                    {showPromptHelper ? (
                      <ChevronUp className="w-4 h-4 text-[#94A3B8] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#94A3B8] shrink-0" />
                    )}
                  </button>

                  {showPromptHelper && (() => {
                    const themeLabel = extTheme.trim() || '[VOTRE THÈME]';
                    const externalPromptText = [
                      `Génère un QCM de ${extCount} questions en français sur le thème : « ${themeLabel} » (niveau ${extLevel}).`,
                      '',
                      'Respecte STRICTEMENT ce format exact sans rien modifier :',
                      '',
                      '======================================================================',
                      `QCM : ${extTheme.trim() ? extTheme.trim().toUpperCase() : '[TITRE DU THÈME EN MAJUSCULES]'} (${extCount} QUESTIONS)`,
                      'Instructions : Choisissez la bonne réponse (A, B, C ou D) pour chaque question.',
                      'Vous trouverez le corrigé complet à la fin du document.',
                      'QUESTIONS',
                      'Question 1 : [Énoncé clair de la question]',
                      'A) [Choix A]',
                      'B) [Choix B]',
                      'C) [Choix C]',
                      'D) [Choix D]',
                      'Question 2 : [Énoncé clair de la question]',
                      '...',
                      `(jusqu'à Question ${extCount})`,
                      '======================================================================',
                      'CORRIGÉ',
                      '1. Réponse [Lettre A, B, C ou D] : [Courte explication pédagogique de 1 phrase]',
                      '2. Réponse [Lettre] : [Courte explication]',
                      '...',
                      `(jusqu'à ${extCount})`,
                      '',
                      'Contraintes :',
                      '- Exactement 4 choix (A, B, C, D) et 1 seule bonne réponse par question.',
                      '- Aucun gras, aucune puce ni mise en forme Markdown autour des lettres ou numéros.',
                      '- Questions factuelles, précises et sans ambiguïté, avec des distracteurs plausibles.',
                    ].join('\n');

                    const handleCopyPrompt = async () => {
                      try {
                        await navigator.clipboard.writeText(externalPromptText);
                        setPromptCopied(true);
                        window.setTimeout(() => setPromptCopied(false), 2000);
                      } catch {
                        // Ignore clipboard error
                      }
                    };

                    return (
                      <div className="px-3.5 pb-3.5 pt-1 border-t border-[#26334D] space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                          <input
                            type="text"
                            maxLength={120}
                            value={extTheme}
                            onChange={(e) => setExtTheme(e.target.value)}
                            placeholder="Thème du QCM (ex. : Les grands philosophes, Fractions 4e…)"
                            className="sm:col-span-6 px-3 py-1.5 rounded-lg bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs text-[#F8FAFC] placeholder:text-[#64748B]"
                          />
                          <select
                            value={extCount}
                            onChange={(e) => setExtCount(Number(e.target.value))}
                            aria-label="Nombre de questions du prompt externe"
                            className="sm:col-span-3 px-2.5 py-1.5 rounded-lg bg-[#0B1120] border border-[#334155] text-xs font-semibold text-[#E2E8F0] outline-none"
                          >
                            {[5, 10, 15, 20, 30].map((n) => (
                              <option key={n} value={n}>
                                {n} questions
                              </option>
                            ))}
                          </select>
                          <select
                            value={extLevel}
                            onChange={(e) =>
                              setExtLevel(
                                e.target.value as 'accessible' | 'intermédiaire' | 'approfondi'
                              )
                            }
                            aria-label="Niveau du prompt externe"
                            className="sm:col-span-3 px-2.5 py-1.5 rounded-lg bg-[#0B1120] border border-[#334155] text-xs font-semibold text-[#E2E8F0] outline-none"
                          >
                            <option value="accessible">Facile</option>
                            <option value="intermédiaire">Moyen</option>
                            <option value="approfondi">Avancé</option>
                          </select>
                        </div>

                        <pre className="p-2.5 rounded-lg bg-[#0B1120] border border-[#1E293B] text-[11px] font-mono text-[#CBD5E1] whitespace-pre-wrap max-h-36 overflow-y-auto select-all">
                          {externalPromptText}
                        </pre>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-[#94A3B8]">
                            Copiez ce prompt dans votre outil externe, puis collez le résultat juste ci-dessous.
                          </span>
                          <button
                            type="button"
                            onClick={handleCopyPrompt}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                              promptCopied
                                ? 'bg-[#059669] text-white'
                                : 'bg-[#0284C7] hover:bg-[#0EA5E9] text-white'
                            }`}
                          >
                            {promptCopied ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Prompt copié ✓</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copier le prompt</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="external-quiz-textarea"
                    className="text-xs font-semibold text-[#CBD5E1]"
                  >
                    Collez votre QCM généré en externe (Questions A/B/C/D + Corrigé à la fin) :
                  </label>
                  <button
                    type="button"
                    onClick={() => externalFileInputRef.current?.click()}
                    disabled={generating}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs font-semibold text-[#A7F3D0] cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#34D399]" />
                    <span>Importer un fichier (.txt, .md, .docx)</span>
                  </button>
                </div>

                <textarea
                  id="external-quiz-textarea"
                  rows={7}
                  value={externalQuizText}
                  onChange={(e) => {
                    setExternalQuizText(e.target.value);
                    if (parseSummary) setParseSummary(null);
                  }}
                  placeholder={`Exemple pris en charge automatiquement :\nQCM : LES GRANDS PHILOSOPHES\nQuestion 1 : Dans le Gorgias, quelle thèse Socrate oppose-t-il ?\nA) ...\nB) Subir l'injustice vaut mieux que la commettre\nC) ...\nD) ...\nCORRIGÉ\n1. Réponse B : Subir l'injustice vaut mieux que la commettre (Socrate - Gorgias)`}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#131C31] border border-[#334155] focus:border-[#34D399] outline-none font-mono text-xs text-[#F8FAFC] placeholder:text-[#64748B] resize-y"
                />

                {parseSummary && (
                  <div className="rounded-xl bg-[#064E3B]/45 border border-[#10B981]/60 px-3.5 py-2.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#A7F3D0]">
                      <span>
                        {parseSummary.count} question{parseSummary.count > 1 ? 's' : ''} importée
                        {parseSummary.count > 1 ? 's' : ''} · {parseSummary.matched}/{parseSummary.count} réponse
                        {parseSummary.matched > 1 ? 's' : ''} associée
                        {parseSummary.matched > 1 ? 's' : ''} depuis le corrigé
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-[#059669]/40 border border-[#34D399]/40 text-[11px]">
                        0 quota IA utilisé
                      </span>
                    </div>
                    {parseSummary.warnings.length > 0 && (
                      <ul className="text-[11px] text-[#FDE68A] list-disc list-inside space-y-0.5">
                        {parseSummary.warnings.slice(0, 4).map((w, idx) => (
                          <li key={idx}>{w}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[#94A3B8]">
                    Formats acceptés : « Question 1 : … », « 1. … », choix « A) … » à « F) … », et section « CORRIGÉ » (« 1. Réponse B : explication »).
                  </span>
                  <button
                    type="button"
                    disabled={generating}
                    onClick={() => applyExternalQuizParse(externalQuizText, externalSourceName)}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#059669] to-[#0D9488] hover:from-[#10B981] hover:to-[#14B8A6] disabled:opacity-55 text-white text-xs sm:text-sm font-bold shadow-lg cursor-pointer shrink-0"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {questions.length > 0 ? 'Réanalyser le QCM externe' : 'Analyser & charger le QCM'}
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {sourceMode === 'prompt' ? (
                  <div className="space-y-2.5">
                    <label
                      htmlFor="quiz-topic-prompt"
                      className="text-xs font-semibold text-[#CBD5E1] block"
                    >
                      Décrivez le thème, le niveau et les notions à tester :
                    </label>
                    <textarea
                      id="quiz-topic-prompt"
                      rows={4}
                      maxLength={2000}
                      value={topicPrompt}
                      onChange={(e) => setTopicPrompt(e.target.value)}
                      placeholder="Ex. : QCM de niveau 3e sur la factorisation et les identités remarquables, avec des pièges classiques de signes…"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#131C31] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm text-[#F8FAFC] placeholder:text-[#64748B] resize-y"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-[#94A3B8]">Idées rapides :</span>
                      {[
                        'Identités remarquables et factorisation (3e)',
                        'Théorème de Pythagore et réciproque',
                        'Esprit critique : repérer les biais cognitifs',
                        'Lois de Newton et mécanique (Lycée)',
                      ].map((sample) => (
                        <button
                          key={sample}
                          type="button"
                          onClick={() => setTopicPrompt(sample)}
                          className="px-2.5 py-1 rounded-lg bg-[#131C31] hover:bg-[#1E293B] border border-[#26334D] text-[11px] text-[#BAE6FD] cursor-pointer"
                        >
                          {sample}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* File Drop / Picker */}
                    <div className="rounded-xl border border-dashed border-[#334155] bg-[#131C31]/70 p-3.5 flex flex-col justify-between gap-2.5">
                      <div className="flex items-start gap-2.5">
                        <FileText className="w-5 h-5 text-[#38BDF8] shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          {selectedFile ? (
                            <>
                              <div className="text-xs font-bold text-[#A7F3D0] truncate">
                                {selectedFile.name}
                              </div>
                              <div className="text-[11px] text-[#94A3B8]">
                                {(selectedFile.size / 1024).toFixed(0)} Ko · Prêt pour l&apos;analyse
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="text-xs font-semibold text-[#E2E8F0]">
                                Charger un document de cours
                              </div>
                              <div className="text-[11px] text-[#94A3B8]">
                                PDF, Word (.docx), TXT, Markdown, CSV ou photo de feuille (max 10 Mo)
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs font-bold text-[#F8FAFC] cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5 text-[#38BDF8]" />
                          <span>{selectedFile ? 'Changer de fichier' : 'Choisir un document'}</span>
                        </button>
                        {selectedFile && (
                          <button
                            type="button"
                            onClick={() => setSelectedFile(null)}
                            aria-label="Retirer le fichier"
                            className="p-2 rounded-xl bg-[#450A0A]/70 hover:bg-[#7F1D1D] text-[#FECACA] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Paste Text Area */}
                    <div className="space-y-1.5">
                      <label
                        htmlFor="quiz-raw-text"
                        className="text-xs font-semibold text-[#CBD5E1] block"
                      >
                        Ou coller un extrait de cours / notes :
                      </label>
                      <textarea
                        id="quiz-raw-text"
                        rows={4}
                        value={rawText}
                        onChange={(e) => setRawText(e.target.value)}
                        placeholder="Collez ici un chapitre, une leçon, des définitions ou un énoncé…"
                        className="w-full px-3 py-2 rounded-xl bg-[#131C31] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs text-[#F8FAFC] placeholder:text-[#64748B] resize-y"
                      />
                    </div>
                  </div>
                )}

                {/* AI Config Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <span className="text-[11px] font-semibold text-[#94A3B8] block">
                      Format des questions :
                    </span>
                    <select
                      value={questionFormat}
                      onChange={(e) =>
                        setQuestionFormat(e.target.value as 'mixed' | QuizQuestionType)
                      }
                      className="w-full px-3 py-2 rounded-xl bg-[#131C31] border border-[#334155] text-xs font-semibold text-[#F8FAFC] outline-none"
                    >
                      <option value="mixed">Mixte (QCM, Vrai/Faux, Compléter)</option>
                      <option value="qcm">QCM classique (1 choix)</option>
                      <option value="multiple_select">QCM à choix multiples</option>
                      <option value="true_false">Vrai / Faux uniquement</option>
                      <option value="fill_click">Texte à compléter par clic</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[11px] font-semibold text-[#94A3B8] block">
                      Nombre de questions :
                    </span>
                    <div className="grid grid-cols-4 gap-1">
                      {[3, 5, 8, 10].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setQuestionCount(n)}
                          className={`py-2 rounded-xl border text-xs font-mono font-bold cursor-pointer ${
                            questionCount === n
                              ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                              : 'bg-[#131C31] border-[#334155] text-[#CBD5E1]'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[11px] font-semibold text-[#94A3B8] block">
                      Niveau d&apos;exigence :
                    </span>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          ['easy', 'Facile'],
                          ['medium', 'Moyen'],
                          ['hard', 'Avancé'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setDifficulty(val)}
                          className={`py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                            difficulty === val
                              ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                              : 'bg-[#131C31] border-[#334155] text-[#CBD5E1]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    maxLength={300}
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    placeholder="Consigne optionnelle (ex. : Cibler le chapitre 2, éviter les calculs longs…)"
                    className="flex-1 px-3 py-2 rounded-xl bg-[#131C31] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs text-[#F8FAFC] placeholder:text-[#64748B]"
                  />
                  <button
                    type="button"
                    disabled={generating}
                    onClick={handleGenerate}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#0284C7] to-[#7C3AED] hover:from-[#0EA5E9] hover:to-[#8B5CF6] disabled:opacity-55 text-white text-xs sm:text-sm font-bold shadow-lg cursor-pointer shrink-0"
                  >
                    {generating ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Analyse &amp; génération…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>
                          {questions.length > 0 ? 'Régénérer par IA' : 'Générer par IA'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Step 2: Review & Edit Generated / Manual Questions */}
          {questions.length > 0 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs sm:text-sm font-display font-bold text-[#F8FAFC]">
                  2. Aperçu &amp; ajustement ({questions.length} question
                  {questions.length > 1 ? 's' : ''})
                </span>
                <button
                  type="button"
                  onClick={() => setQuestions((prev) => [...prev, createEmptyQuestion('qcm')])}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs font-bold text-[#38BDF8] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ajouter une question</span>
                </button>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="quiz-title-edit" className="text-xs font-semibold text-[#CBD5E1]">
                  Titre du test affiché aux élèves :
                </label>
                <input
                  id="quiz-title-edit"
                  type="text"
                  maxLength={120}
                  value={quizTitle}
                  onChange={(e) => setQuizTitle(e.target.value)}
                  placeholder="Ex. : Quiz de vérification — Chapitre 3"
                  className="w-full px-3.5 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-sm font-semibold text-[#F8FAFC]"
                />
              </div>

              <div className="space-y-3">
                {questions.map((q, qIdx) => (
                  <div
                    key={q.id}
                    className="rounded-2xl bg-[#0B1120] border border-[#26334D] p-3.5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-lg bg-[#0C4A6E]/70 border border-[#38BDF8]/40 font-mono text-xs font-bold text-[#E0F2FE]">
                          Q{qIdx + 1}
                        </span>
                        <select
                          value={q.type}
                          onChange={(e) =>
                            handleChangeQuestionType(qIdx, e.target.value as QuizQuestionType)
                          }
                          className="px-2.5 py-1 rounded-lg bg-[#131C31] border border-[#334155] text-xs font-semibold text-[#CBD5E1] outline-none"
                        >
                          {(Object.keys(QUESTION_TYPE_LABELS) as QuizQuestionType[]).map((t) => (
                            <option key={t} value={t}>
                              {QUESTION_TYPE_LABELS[t]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-center gap-2">
                        <label className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8]">
                          <span>Pts :</span>
                          <input
                            type="number"
                            min={1}
                            max={10}
                            value={q.points}
                            onChange={(e) =>
                              updateQuestion(qIdx, {
                                points: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                              })
                            }
                            className="w-12 px-1.5 py-0.5 rounded-md bg-[#131C31] border border-[#334155] font-mono text-xs text-center text-[#F8FAFC]"
                          />
                        </label>
                        {questions.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setQuestions((prev) => prev.filter((_, i) => i !== qIdx))
                            }
                            title="Supprimer cette question"
                            className="p-1.5 rounded-lg bg-[#450A0A]/70 hover:bg-[#7F1D1D] text-[#FCA5A5] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <textarea
                      rows={2}
                      maxLength={500}
                      value={q.prompt}
                      onChange={(e) => updateQuestion(qIdx, { prompt: e.target.value })}
                      placeholder={
                        q.type === 'fill_click'
                          ? 'Énoncé avec [___] à l’endroit du mot manquant…'
                          : 'Énoncé de la question…'
                      }
                      className="w-full px-3 py-2 rounded-xl bg-[#131C31] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm text-[#F8FAFC]"
                    />

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
                        <span>
                          Cliquez sur la coche à gauche pour indiquer{' '}
                          {q.type === 'multiple_select'
                            ? 'les bonnes réponses'
                            : 'la bonne réponse'}{' '}
                          :
                        </span>
                        {q.type !== 'true_false' && q.options.length < 6 && (
                          <button
                            type="button"
                            onClick={() => handleAddOption(qIdx)}
                            className="text-[#38BDF8] font-semibold hover:underline cursor-pointer"
                          >
                            + Option
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {q.options.map((opt, optIdx) => {
                          const isCorrect = (q.correctIndices || []).includes(optIdx);
                          return (
                            <div
                              key={optIdx}
                              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border ${
                                isCorrect
                                  ? 'bg-[#064E3B]/45 border-[#10B981]'
                                  : 'bg-[#131C31] border-[#26334D]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => toggleCorrectIndex(qIdx, optIdx)}
                                title={
                                  isCorrect ? 'Bonne réponse' : 'Marquer comme bonne réponse'
                                }
                                className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 cursor-pointer ${
                                  isCorrect
                                    ? 'bg-[#10B981] text-[#052E16]'
                                    : 'bg-[#0B1120] border border-[#334155] text-[#64748B] hover:border-[#34D399]'
                                }`}
                              >
                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                              </button>
                              <input
                                type="text"
                                maxLength={220}
                                readOnly={q.type === 'true_false'}
                                value={opt}
                                onChange={(e) =>
                                  handleOptionChange(qIdx, optIdx, e.target.value)
                                }
                                className="flex-1 min-w-0 bg-transparent outline-none text-xs text-[#F8FAFC]"
                              />
                              {q.type !== 'true_false' && q.options.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveOption(qIdx, optIdx)}
                                  aria-label="Supprimer l'option"
                                  className="text-[#94A3B8] hover:text-[#FCA5A5] cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <input
                      type="text"
                      maxLength={400}
                      value={q.explanation || ''}
                      onChange={(e) => updateQuestion(qIdx, { explanation: e.target.value })}
                      placeholder="Explication pédagogique affichée au corrigé (optionnel)…"
                      className="w-full px-3 py-1.5 rounded-lg bg-[#131C31]/70 border border-[#26334D] focus:border-[#38BDF8] outline-none text-[11px] text-[#CBD5E1]"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer: Target Visibility + Publish */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-[#26334D] bg-[#162038] flex flex-col gap-3 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setVisibility('public')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                  visibility === 'public'
                    ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                    : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Toute la classe
              </button>
              <button
                type="button"
                onClick={() => setVisibility('group')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                  visibility === 'group'
                    ? 'bg-[#059669] border-[#34D399] text-white'
                    : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                Sous-groupe ({groups.length})
              </button>
              <button
                type="button"
                onClick={() => setVisibility('private')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                  visibility === 'private'
                    ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                    : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                1 élève
              </button>

              {visibility === 'group' && (
                <select
                  value={targetGroupId}
                  onChange={(e) => setTargetGroupId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0B1120] border border-[#10B981] text-xs text-[#F8FAFC] outline-none"
                >
                  {groups.length === 0 ? (
                    <option value="">Aucun sous-groupe créé</option>
                  ) : (
                    groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))
                  )}
                </select>
              )}

              {visibility === 'private' && (
                <select
                  value={targetStudentId}
                  onChange={(e) => setTargetStudentId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0B1120] border border-[#7C3AED] text-xs text-[#F8FAFC] outline-none"
                >
                  <option value="">Choisir un élève…</option>
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={immediateFeedback}
                onChange={(e) => setImmediateFeedback(e.target.checked)}
                className="rounded border-[#475569]"
              />
              <span>Afficher la note &amp; correction dès que l&apos;élève clique sur Envoyer</span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={questions.length === 0}
              onClick={handlePublish}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#059669] hover:bg-[#10B981] disabled:opacity-45 text-white text-xs sm:text-sm font-bold cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Publier le test en direct</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
