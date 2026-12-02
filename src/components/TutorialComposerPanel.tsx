import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Eraser,
  Keyboard,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  PenTool,
  Plus,
  Sparkles,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { LatexMathRenderer } from './LatexMathRenderer';
import { apiUrl } from '../utils/serverUrl';
import { normalizeMathLatex } from '../utils/mathLatexDisambiguation';
import {
  exportHandwritingStrokesToJpeg,
  recognizeMathStrokesOffline,
  type HandwritingPoint,
  type HandwritingStroke,
} from '../utils/offlineMathHandwriting';
import {
  frenchSpeechToLatex,
  frenchSpeechToText,
  getSpeechRecognitionConstructor,
  type SpeechRecognitionLike,
} from '../utils/speechMathParser';

export interface ComposerDraft {
  mode: 'add' | 'edit';
  kind: 'latex' | 'text';
  itemId?: string;
  content: string;
  color: string;
  fontSize: number;
  width: number;
  initialInputTab?: 'keyboard' | 'handwriting';
  autoStartDictation?: boolean;
}

interface TutorialComposerPanelProps {
  draft: ComposerDraft;
  isOnline: boolean;
  trainerAuthToken?: string | null;
  strokeColors: Array<{ hex: string; label: string }>;
  quickMathSnippets: Array<{ label: string; insert: string }>;
  onChange: (updater: (prev: ComposerDraft) => ComposerDraft) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

const FONT_SIZE_PRESETS = [24, 38, 56, 80, 112, 144];

export const TutorialComposerPanel: React.FC<TutorialComposerPanelProps> = ({
  draft,
  isOnline,
  trainerAuthToken = null,
  strokeColors,
  quickMathSnippets,
  onChange,
  onSubmit,
  onClose,
}) => {
  const [inputTab, setInputTab] = useState<'keyboard' | 'handwriting'>(() =>
    draft.kind === 'latex' && draft.initialInputTab === 'handwriting' ? 'handwriting' : 'keyboard'
  );
  const [isPadFullscreen, setIsPadFullscreen] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);

  // If draft transitions to text mode, force keyboard tab & close fullscreen pad
  useEffect(() => {
    if (draft.kind === 'text') {
      if (inputTab === 'handwriting') setInputTab('keyboard');
      setIsPadFullscreen(false);
    }
  }, [draft.kind, inputTab]);

  // Reset tab if initialInputTab changes explicitly
  useEffect(() => {
    if (draft.kind === 'latex' && draft.initialInputTab) {
      setInputTab(draft.initialInputTab);
    }
  }, [draft.initialInputTab, draft.kind]);

  useEffect(() => {
    if (inputTab !== 'handwriting') {
      setIsPadFullscreen(false);
    }
  }, [inputTab]);

  useEffect(() => {
    if (!isPadFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setIsPadFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isPadFullscreen]);

  // --- Dedicated Dictation Mic (Web Speech API, fr-FR) ---
  const [dictating, setDictating] = useState(false);
  const [interimSpoken, setInterimSpoken] = useState('');
  const [dictationNotice, setDictationNotice] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseTextBeforeDictationRef = useRef<string>('');
  const committedDictationSegmentsRef = useRef<string[]>([]);
  const latestDraftRef = useRef(draft);
  latestDraftRef.current = draft;

  const stopDictation = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors
      }
      recognitionRef.current = null;
    }
    setDictating(false);
    setInterimSpoken('');
  }, []);

  const applyDictationText = useCallback(
    (finalSegments: string[], interimText: string) => {
      const spokenAll = [...finalSegments, interimText].join(' ').trim();
      const currentKind = latestDraftRef.current.kind;
      const converted =
        currentKind === 'latex'
          ? frenchSpeechToLatex(spokenAll)
          : frenchSpeechToText(spokenAll);
      const base = baseTextBeforeDictationRef.current.trim();
      const separator = base && converted ? (currentKind === 'latex' ? ' ' : '\n') : '';
      const combined = base ? (converted ? `${base}${separator}${converted}` : base) : converted;
      onChange((prev) => ({ ...prev, content: combined }));
    },
    [onChange]
  );

  const startDictation = useCallback(() => {
    const Ctor = getSpeechRecognitionConstructor();
    if (!Ctor) {
      setDictationNotice(
        'Dictée vocale non disponible sur ce navigateur (utilisez Chrome, Edge ou Safari récent).'
      );
      return;
    }
    stopDictation();
    setDictationNotice(null);
    baseTextBeforeDictationRef.current = latestDraftRef.current.content;
    committedDictationSegmentsRef.current = [];
    setInterimSpoken('');

    try {
      const rec = new Ctor();
      rec.lang = 'fr-FR';
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onresult = (ev) => {
        const finals: string[] = [...committedDictationSegmentsRef.current];
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const res = ev.results[i];
          const transcript = res[0]?.transcript || '';
          if (res.isFinal) {
            if (transcript.trim()) finals.push(transcript.trim());
          } else {
            interim += `${transcript} `;
          }
        }
        committedDictationSegmentsRef.current = finals;
        const cleanInterim = interim.trim();
        setInterimSpoken(cleanInterim);
        applyDictationText(finals, cleanInterim);
      };

      rec.onerror = (ev) => {
        const code = ev.error;
        if (code === 'aborted') return;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setDictationNotice('Autorisation microphone refusée pour la dictée.');
        } else if (code === 'audio-capture') {
          setDictationNotice(
            'Micro occupé ou indisponible. Vérifiez vos périphériques audio.'
          );
        } else if (code === 'network') {
          setDictationNotice(
            'Service de reconnaissance vocale hors ligne indisponible sur ce navigateur.'
          );
        } else if (code === 'no-speech') {
          setDictationNotice('Aucune parole détectée. Parlez près du micro.');
        } else {
          setDictationNotice('Erreur de dictée vocale.');
        }
        stopDictation();
      };

      rec.onend = () => {
        recognitionRef.current = null;
        setDictating(false);
        setInterimSpoken('');
      };

      recognitionRef.current = rec;
      rec.start();
      setDictating(true);
    } catch {
      setDictationNotice('Impossible de démarrer le micro de dictée.');
      stopDictation();
    }
  }, [applyDictationText, stopDictation]);

  const toggleDictation = () => {
    if (dictating) stopDictation();
    else startDictation();
  };

  useEffect(() => {
    if (draft.autoStartDictation) {
      startDictation();
    }
    return () => {
      stopDictation();
    };
    // Run when modal opens/closes or autoStart flag triggers
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.autoStartDictation]);

  // --- Tactile / Stylus Handwriting Pad -> LaTeX ---
  const padCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const padDimsRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const strokesRef = useRef<HandwritingStroke[]>([]);
  const activeStrokeRef = useRef<HandwritingStroke | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [padStrokeCount, setPadStrokeCount] = useState(0);
  const [isRecognizingPad, setIsRecognizingPad] = useState(false);
  const [padStatusNote, setPadStatusNote] = useState<string | null>(null);

  const redrawPad = useCallback(() => {
    const canvas = padCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return;

    // Rescale existing strokes proportionally without aspect distortion across compact <-> fullscreen switches
    const prevW = padDimsRef.current.w;
    const prevH = padDimsRef.current.h;
    if (
      prevW > 0 &&
      prevH > 0 &&
      (Math.abs(prevW - w) > 2 || Math.abs(prevH - h) > 2)
    ) {
      if (strokesRef.current.length > 0) {
        const scale = Math.min(w / prevW, h / prevH);
        const dx = (w - prevW * scale) / 2;
        const dy = (h - prevH * scale) / 2;
        strokesRef.current = strokesRef.current.map((s) => ({
          ...s,
          points: s.points.map((p) => ({
            x: p.x * scale + dx,
            y: p.y * scale + dy,
          })),
        }));
      }
    }
    padDimsRef.current = { w, h };

    const tw = Math.round(w * dpr);
    const th = Math.round(h * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Subtle baseline grid inside pad
    const lineStep = h > 260 ? 52 : 36;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.lineWidth = 1;
    for (let y = lineStep; y < h; y += lineStep) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const strokeLineWidth = h > 260 ? 4.2 : 3.4;
    const drawStroke = (st: HandwritingStroke) => {
      if (st.points.length === 0) return;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#38BDF8';
      ctx.fillStyle = '#38BDF8';
      ctx.lineWidth = strokeLineWidth;
      if (st.points.length === 1) {
        ctx.beginPath();
        ctx.arc(st.points[0].x, st.points[0].y, strokeLineWidth * 0.55, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      ctx.beginPath();
      ctx.moveTo(st.points[0].x, st.points[0].y);
      for (let i = 1; i < st.points.length - 1; i++) {
        const mx = (st.points[i].x + st.points[i + 1].x) / 2;
        const my = (st.points[i].y + st.points[i + 1].y) / 2;
        ctx.quadraticCurveTo(st.points[i].x, st.points[i].y, mx, my);
      }
      const last = st.points[st.points.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
    };

    for (const s of strokesRef.current) drawStroke(s);
    if (activeStrokeRef.current) drawStroke(activeStrokeRef.current);
    ctx.restore();
  }, []);

  useEffect(() => {
    if (inputTab !== 'handwriting') return;
    const rafId = window.requestAnimationFrame(() => redrawPad());
    const onResize = () => redrawPad();
    window.addEventListener('resize', onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && padCanvasRef.current) {
      ro = new ResizeObserver(() => redrawPad());
      ro.observe(padCanvasRef.current);
    }
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, [inputTab, isPadFullscreen, redrawPad]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);
      abortControllerRef.current?.abort();
    };
  }, []);

  const recognizePadStrokes = useCallback(
    async (appendToExisting = false) => {
      const currentStrokes = strokesRef.current;
      if (currentStrokes.length === 0) return;

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsRecognizingPad(true);
      setPadStatusNote(null);

      const applyResult = (latex: string, sourceLabel: string) => {
        const normalized = normalizeMathLatex(latex.trim());
        if (!normalized) return;
        onChange((prev) => ({
          ...prev,
          content:
            appendToExisting && prev.content.trim()
              ? `${prev.content.trim()} ${normalized}`
              : normalized,
        }));
        setPadStatusNote(sourceLabel);
      };

      try {
        if (isOnline) {
          const imageBase64 = exportHandwritingStrokesToJpeg(currentStrokes);
          if (imageBase64) {
            const primaryEndpoint = trainerAuthToken
              ? '/api/classroom/handwriting-to-latex'
              : '/api/tutorial/handwriting-to-latex';
            const headers: Record<string, string> = {
              'Content-Type': 'application/json',
            };
            if (trainerAuthToken) {
              headers.Authorization = `Bearer ${trainerAuthToken}`;
            }

            let res = await fetch(apiUrl(primaryEndpoint), {
              method: 'POST',
              credentials: 'include',
              signal: controller.signal,
              headers,
              body: JSON.stringify({ imageBase64, courseTitle: 'Tutoriel vidéo' }),
            });

            if (
              (res.status === 401 || res.status === 403) &&
              primaryEndpoint !== '/api/tutorial/handwriting-to-latex'
            ) {
              res = await fetch(apiUrl('/api/tutorial/handwriting-to-latex'), {
                method: 'POST',
                credentials: 'include',
                signal: controller.signal,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ imageBase64, courseTitle: 'Tutoriel vidéo' }),
              });
            }

            if (res.ok) {
              const data = (await res.json().catch(() => ({}))) as { latex?: string };
              if (typeof data.latex === 'string' && data.latex.trim()) {
                applyResult(data.latex, 'Reconnaissance tactile IA');
                return;
              }
            }
          }
        }
        // Offline or server error fallback
        const offlineLatex = recognizeMathStrokesOffline(currentStrokes);
        if (offlineLatex) {
          applyResult(
            offlineLatex,
            isOnline ? 'Reconnaissance locale (repli)' : 'Reconnaissance tactile hors ligne'
          );
        } else {
          setPadStatusNote('Écrivez plus lisiblement ou ajustez la formule ci-dessous.');
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        const offlineLatex = recognizeMathStrokesOffline(currentStrokes);
        if (offlineLatex) {
          applyResult(offlineLatex, 'Reconnaissance locale hors ligne');
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          setIsRecognizingPad(false);
        }
      }
    },
    [isOnline, onChange, trainerAuthToken]
  );

  const schedulePadAutoRecognize = useCallback(() => {
    if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);
    const delayMs = isPadFullscreen ? 900 : 700;
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void recognizePadStrokes(false);
    }, delayMs);
  }, [isPadFullscreen, recognizePadStrokes]);

  const getPadPoint = (e: React.PointerEvent<HTMLCanvasElement>): HandwritingPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePadPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    activePointerIdRef.current = e.pointerId;
    activeStrokeRef.current = { points: [getPadPoint(e)], width: 3.5 };
    redrawPad();
  };

  const handlePadPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    e.preventDefault();
    const pt = getPadPoint(e);
    const pts = activeStrokeRef.current.points;
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.5) {
      pts.push(pt);
      redrawPad();
    }
  };

  const handlePadPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    activePointerIdRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    strokesRef.current.push(activeStrokeRef.current);
    activeStrokeRef.current = null;
    setPadStrokeCount(strokesRef.current.length);
    redrawPad();
    schedulePadAutoRecognize();
  };

  const handleUndoPadStroke = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (strokesRef.current.length === 0) return;
    strokesRef.current.pop();
    setPadStrokeCount(strokesRef.current.length);
    redrawPad();
    if (strokesRef.current.length > 0) {
      schedulePadAutoRecognize();
    } else {
      setPadStatusNote(null);
    }
  };

  const handleClearPad = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsRecognizingPad(false);
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setPadStrokeCount(0);
    setPadStatusNote(null);
    redrawPad();
  };

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-[#38BDF8]">
          {draft.mode === 'add' ? 'Ajouter' : 'Modifier'}{' '}
          {draft.kind === 'latex' ? 'une formule LaTeX' : 'un bloc texte'}
        </span>
        <button
          type="button"
          onClick={() => {
            stopDictation();
            onClose();
          }}
          className="p-1 rounded text-[#94A3B8] hover:text-white cursor-pointer"
          aria-label="Fermer l'éditeur"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Mode Switch (Texte <-> LaTeX when adding) */}
      {draft.mode === 'add' && (
        <div className="grid grid-cols-2 gap-1 bg-[#0B1120] p-1 rounded-xl border border-[#26334D]">
          <button
            type="button"
            onClick={() => onChange((prev) => ({ ...prev, kind: 'latex' }))}
            className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              draft.kind === 'latex'
                ? 'bg-[#6D28D9] text-white'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>LaTeX</span>
          </button>
          <button
            type="button"
            onClick={() => onChange((prev) => ({ ...prev, kind: 'text' }))}
            className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              draft.kind === 'text'
                ? 'bg-[#0284C7] text-white'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            <Type className="w-3.5 h-3.5" />
            <span>Texte</span>
          </button>
        </div>
      )}

      {/* LaTeX Input Method Switch + Dedicated Dictation Mic */}
      <div className="flex flex-wrap items-center gap-1.5">
        {draft.kind === 'latex' && (
          <div className="flex items-center gap-1 bg-[#0B1120] p-0.5 rounded-lg border border-[#26334D]">
            <button
              type="button"
              onClick={() => setInputTab('keyboard')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                inputTab === 'keyboard'
                  ? 'bg-[#1E293B] text-[#F8FAFC]'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <Keyboard className="w-3 h-3" />
              <span>Clavier</span>
            </button>
            <button
              type="button"
              onClick={() => setInputTab('handwriting')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                inputTab === 'handwriting'
                  ? 'bg-[#6D28D9] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <PenTool className="w-3 h-3" />
              <span>Tactile</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={toggleDictation}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
            dictating
              ? 'bg-[#DC2626] border-[#FCA5A5] text-white animate-pulse'
              : 'bg-[#064E3B]/70 hover:bg-[#047857] border-[#34D399]/60 text-[#D1FAE5]'
          }`}
          title={
            draft.kind === 'latex'
              ? 'Dicter une formule mathématique convertie automatiquement en LaTeX'
              : 'Dicter directement du texte avec la voix'
          }
        >
          {dictating ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          <span>
            {dictating
              ? 'Arrêter dictée'
              : draft.kind === 'latex'
                ? 'Dicter LaTeX'
                : 'Dicter Texte'}
          </span>
        </button>
      </div>

      {dictating && (
        <div className="px-2.5 py-1.5 rounded-lg bg-[#0B1120] border border-[#34D399]/50 text-[11px] text-[#A7F3D0]">
          {interimSpoken ? (
            <span>Entendu : « {interimSpoken} »</span>
          ) : (
            <span>
              {draft.kind === 'latex'
                ? 'Parlez (ex. « x au carré plus deux x égale zéro », « fraction a sur b »)…'
                : 'Parlez clairement en français (dites « virgule », « point », « à la ligne »)…'}
            </span>
          )}
        </div>
      )}

      {dictationNotice && (
        <div className="px-2.5 py-1.5 rounded-lg bg-[#451A03]/80 border border-[#D97706]/60 text-[11px] text-[#FDE68A]">
          {dictationNotice}
        </div>
      )}

      {/* Tactile Handwriting Pad for LaTeX (Compact view when not fullscreen) */}
      {draft.kind === 'latex' && inputTab === 'handwriting' && !isPadFullscreen && (
        <div className="space-y-1.5">
          <div className="relative rounded-xl bg-[#070C18] border border-[#4C1D95] overflow-hidden">
            <canvas
              ref={padCanvasRef}
              onPointerDown={handlePadPointerDown}
              onPointerMove={handlePadPointerMove}
              onPointerUp={handlePadPointerUp}
              onPointerCancel={handlePadPointerUp}
              className="w-full h-40 block touch-none select-none cursor-crosshair"
            />
            <button
              type="button"
              onClick={() => setIsPadFullscreen(true)}
              className="absolute top-1.5 left-1.5 z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#131C31]/92 hover:bg-[#1E293B] border border-[#38BDF8]/50 text-[11px] font-semibold text-[#BAE6FD] shadow cursor-pointer"
              title="Afficher la zone d'écriture manuscrite en plein écran"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Plein écran</span>
            </button>
            {padStrokeCount === 0 && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] text-[#64748B] px-4 text-center">
                Écrivez votre formule au doigt, au stylet ou à la souris…
              </div>
            )}
            {isRecognizingPad && (
              <div className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0B1120]/90 text-[10px] text-[#38BDF8]">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Conversion…</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={padStrokeCount === 0}
                onClick={handleUndoPadStroke}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0B1120] border border-[#334155] text-[11px] text-[#CBD5E1] hover:text-white disabled:opacity-40 cursor-pointer"
                title="Annuler le dernier trait"
              >
                <Undo2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                disabled={padStrokeCount === 0}
                onClick={handleClearPad}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0B1120] border border-[#334155] text-[11px] text-[#FCA5A5] disabled:opacity-40 cursor-pointer"
                title="Effacer la zone tactile"
              >
                <Eraser className="w-3 h-3" />
                <span>Effacer</span>
              </button>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setIsPadFullscreen(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0B1120] hover:bg-[#1E293B] border border-[#38BDF8]/40 text-[11px] font-semibold text-[#BAE6FD] cursor-pointer"
                title="Agrandir la zone tactile en plein écran"
              >
                <Maximize2 className="w-3 h-3" />
                <span>Agrandir</span>
              </button>
              <button
                type="button"
                disabled={padStrokeCount === 0 || isRecognizingPad}
                onClick={() => void recognizePadStrokes(false)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] disabled:opacity-40 text-[11px] font-bold text-white cursor-pointer"
              >
                <Check className="w-3 h-3" />
                <span>Convertir LaTeX</span>
              </button>
            </div>
          </div>
          {padStatusNote && (
            <div className="text-[10px] text-[#94A3B8]">{padStatusNote}</div>
          )}
        </div>
      )}

      {/* Fullscreen Tactile Handwriting Modal */}
      {isPadFullscreen &&
        draft.kind === 'latex' &&
        inputTab === 'handwriting' &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Zone d'écriture manuscrite LaTeX en plein écran"
            className="fixed inset-0 z-50 bg-[#070C18]/95 backdrop-blur-sm flex flex-col p-3 sm:p-5 gap-3"
          >
            {/* Fullscreen Top Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#131C31] border border-[#26334D] px-3 sm:px-4 py-2.5 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex items-center gap-2 text-sm sm:text-base font-bold text-[#F8FAFC] whitespace-nowrap">
                  <PenTool className="w-4 h-4 text-[#A78BFA] shrink-0" />
                  <span>Écriture manuscrite LaTeX</span>
                </div>
                {isRecognizingPad ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#38BDF8] whitespace-nowrap">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Conversion en cours…</span>
                  </span>
                ) : padStatusNote ? (
                  <span className="hidden md:inline text-xs text-[#94A3B8] truncate">
                    {padStatusNote}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={padStrokeCount === 0}
                  onClick={handleUndoPadStroke}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#E2E8F0] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  <Undo2 className="w-4 h-4" />
                  <span>Annuler</span>
                </button>
                <button
                  type="button"
                  disabled={padStrokeCount === 0}
                  onClick={handleClearPad}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0B1120] hover:bg-[#450A0A]/60 border border-[#334155] text-xs font-semibold text-[#FCA5A5] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  <Eraser className="w-4 h-4" />
                  <span>Effacer</span>
                </button>
                <button
                  type="button"
                  disabled={padStrokeCount === 0 || isRecognizingPad}
                  onClick={() => void recognizePadStrokes(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] disabled:opacity-40 text-xs font-bold text-white cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-4 h-4" />
                  <span>Convertir LaTeX</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsPadFullscreen(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1E293B] hover:bg-[#334155] border border-[#475569] text-xs font-bold text-[#F8FAFC] cursor-pointer whitespace-nowrap"
                >
                  <Minimize2 className="w-4 h-4 text-[#38BDF8]" />
                  <span>Réduire</span>
                </button>
              </div>
            </div>

            {/* Large Full-Viewport Handwriting Canvas */}
            <div className="flex-1 min-h-0 relative rounded-2xl bg-[#0B1120] border border-[#4C1D95] overflow-hidden shadow-2xl">
              <canvas
                ref={padCanvasRef}
                onPointerDown={handlePadPointerDown}
                onPointerMove={handlePadPointerMove}
                onPointerUp={handlePadPointerUp}
                onPointerCancel={handlePadPointerUp}
                className="w-full h-full block touch-none select-none cursor-crosshair"
              />
              {padStrokeCount === 0 && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm sm:text-base text-[#64748B] px-6 text-center">
                  Écrivez librement vos fractions, racines, systèmes ou équations au doigt, au stylet ou à la souris…
                </div>
              )}
            </div>

            {/* Bottom Live Preview, LaTeX Tweaks & Confirm Bar */}
            <div className="rounded-2xl bg-[#131C31] border border-[#26334D] p-3 flex flex-col lg:flex-row items-stretch lg:items-center gap-3 shrink-0">
              <div className="flex-1 min-w-0 flex flex-col sm:flex-row items-stretch gap-2.5">
                <input
                  type="text"
                  value={draft.content}
                  onChange={(e) =>
                    onChange((prev) => ({ ...prev, content: e.target.value }))
                  }
                  placeholder="Formule LaTeX reconnue (modifiable directement)…"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm font-mono text-[#F8FAFC]"
                />
                <div className="sm:w-72 md:w-80 rounded-xl bg-[#0B1120] border border-[#26334D] px-3 py-1.5 min-h-[42px] flex items-center justify-center overflow-x-auto">
                  {draft.content.trim() ? (
                    <LatexMathRenderer latex={draft.content} className="text-base text-center" />
                  ) : (
                    <span className="text-xs text-[#64748B]">Aperçu LaTeX</span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsPadFullscreen(false)}
                  className="px-4 py-2 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs sm:text-sm font-semibold text-[#CBD5E1] cursor-pointer whitespace-nowrap"
                >
                  Fermer plein écran
                </button>
                <button
                  type="button"
                  disabled={!draft.content.trim()}
                  onClick={() => {
                    stopDictation();
                    setIsPadFullscreen(false);
                    formRef.current?.requestSubmit();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] disabled:opacity-45 text-xs sm:text-sm font-bold text-white cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-4 h-4" />
                  <span>{draft.mode === 'add' ? 'Placer sur le tableau' : 'Appliquer'}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Editable LaTeX / Text area */}
      <textarea
        rows={draft.kind === 'text' ? 3 : 2}
        autoFocus={inputTab === 'keyboard' && !draft.autoStartDictation}
        value={draft.content}
        onChange={(e) =>
          onChange((prev) => ({ ...prev, content: e.target.value }))
        }
        placeholder={
          draft.kind === 'latex'
            ? 'Ex. : (2x + 3)^2 = 4x^2 + 12x + 9'
            : 'Ex. : Étape 1 : développer les parenthèses'
        }
        className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs font-mono text-[#F8FAFC] resize-y"
      />

      {/* Live KaTeX Preview for LaTeX */}
      {draft.kind === 'latex' && draft.content.trim() && (
        <div className="rounded-xl bg-[#0B1120] border border-[#26334D] px-2.5 py-2 min-h-[42px] overflow-x-auto">
          <LatexMathRenderer
            latex={draft.content}
            className="text-sm text-center"
          />
        </div>
      )}

      {draft.kind === 'latex' && (
        <div className="flex flex-wrap gap-1">
          {quickMathSnippets.map((sn) => (
            <button
              key={sn.label}
              type="button"
              onClick={() =>
                onChange((prev) => ({ ...prev, content: `${prev.content}${sn.insert}` }))
              }
              className="px-2 py-1 rounded bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-[11px] font-mono text-[#BAE6FD] cursor-pointer"
            >
              {sn.label}
            </button>
          ))}
        </div>
      )}

      {/* Expanded Font Size Controls (16px to 160px) */}
      <div className="space-y-1.5 rounded-xl bg-[#0B1120] border border-[#26334D] p-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-[#CBD5E1] font-semibold">Taille police</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                onChange((prev) => ({
                  ...prev,
                  fontSize: Math.max(16, prev.fontSize - 6),
                }))
              }
              className="p-1 rounded bg-[#131C31] hover:bg-[#1E293B] border border-[#334155] text-[#CBD5E1] cursor-pointer"
              aria-label="Diminuer la taille"
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="font-mono text-[#38BDF8] font-bold w-12 text-center tabular-nums">
              {draft.fontSize}px
            </span>
            <button
              type="button"
              onClick={() =>
                onChange((prev) => ({
                  ...prev,
                  fontSize: Math.min(160, prev.fontSize + 6),
                }))
              }
              className="p-1 rounded bg-[#131C31] hover:bg-[#1E293B] border border-[#334155] text-[#CBD5E1] cursor-pointer"
              aria-label="Augmenter la taille"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        </div>

        <input
          type="range"
          min={16}
          max={160}
          step={2}
          value={draft.fontSize}
          onChange={(e) =>
            onChange((prev) => ({ ...prev, fontSize: Number(e.target.value) }))
          }
          className="w-full accent-[#38BDF8]"
        />

        <div className="grid grid-cols-6 gap-1">
          {FONT_SIZE_PRESETS.map((sz) => (
            <button
              key={sz}
              type="button"
              onClick={() => onChange((prev) => ({ ...prev, fontSize: sz }))}
              className={`py-0.5 rounded text-[10px] font-mono tabular-nums cursor-pointer border ${
                draft.fontSize === sz
                  ? 'bg-[#0284C7] border-[#38BDF8] text-white font-bold'
                  : 'bg-[#131C31] border-[#26334D] text-[#94A3B8] hover:text-white'
              }`}
            >
              {sz}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] pt-1 border-t border-[#1E293B]">
          <span className="text-[#94A3B8]">Largeur bloc</span>
          <input
            type="range"
            min={30}
            max={92}
            step={2}
            value={draft.width}
            onChange={(e) =>
              onChange((prev) => ({ ...prev, width: Number(e.target.value) }))
            }
            className="flex-1 accent-[#34D399]"
          />
          <span className="font-mono text-[#CBD5E1] w-9 text-right tabular-nums">
            {draft.width}%
          </span>
        </div>
      </div>

      {/* Colors */}
      <div className="flex items-center gap-1.5">
        {strokeColors.map((c) => (
          <button
            key={c.hex}
            type="button"
            onClick={() => onChange((prev) => ({ ...prev, color: c.hex }))}
            aria-label={`Couleur ${c.label}`}
            className={`w-5 h-5 rounded-full border cursor-pointer ${
              draft.color === c.hex ? 'border-white ring-2 ring-[#38BDF8]' : 'border-[#475569]'
            }`}
            style={{ backgroundColor: c.hex }}
          />
        ))}
      </div>

      <button
        type="submit"
        onClick={() => stopDictation()}
        className="w-full py-2 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-xs font-bold cursor-pointer"
      >
        {draft.mode === 'add' ? 'Placer sur le tableau' : 'Appliquer'}
      </button>
    </form>
  );
};
