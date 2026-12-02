import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Eraser,
  Loader2,
  Pencil,
  PenTool,
  Plus,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { LatexMathRenderer } from './LatexMathRenderer';
import { BoardDrawingControls, BoardDrawingOverlay } from './BoardDrawingOverlay';
import type { BoardDrawingStroke, BoardLatexBlock } from '../types/classroom';
import { apiUrl } from '../utils/serverUrl';
import {
  normalizeMathLatex,
  toggleVariableOrTimes,
  QUICK_MATH_SYMBOLS,
} from '../utils/mathLatexDisambiguation';

interface StrokePoint {
  x: number;
  y: number;
}

interface CanvasStroke {
  points: StrokePoint[];
  color: string;
  width: number;
}

interface HandwritingLatexOverlayProps {
  courseTitle?: string;
  trainerAuthToken: string | null;
  existingBlockCount: number;
  initialBlock?: BoardLatexBlock | null;
  initialTool?: 'write' | 'draw';
  onUpsertBlock: (blockId: string, latex: string) => void;
  onSetBlockDrawings: (blockId: string, drawings: BoardDrawingStroke[]) => void;
  onClose: () => void;
}

const PEN_COLORS = [
  { id: 'white', label: 'Blanc', value: '#F8FAFC' },
  { id: 'sky', label: 'Bleu', value: '#38BDF8' },
  { id: 'amber', label: 'Jaune', value: '#FACC15' },
  { id: 'emerald', label: 'Vert', value: '#34D399' },
];

const createBlockId = (): string =>
  `lx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export const HandwritingLatexOverlay: React.FC<HandwritingLatexOverlayProps> = ({
  courseTitle,
  trainerAuthToken,
  existingBlockCount,
  initialBlock = null,
  initialTool = 'write',
  onUpsertBlock,
  onSetBlockDrawings,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<CanvasStroke[]>([]);
  const activeStrokeRef = useRef<CanvasStroke | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const [toolMode, setToolMode] = useState<'write' | 'draw'>(initialTool);
  const [strokeCount, setStrokeCount] = useState(0);
  const [penColor, setPenColor] = useState('#F8FAFC');
  const [penWidth, setPenWidth] = useState<number>(3.5);
  const [blockId, setBlockId] = useState<string>(() => initialBlock?.id || createBlockId());
  const blockIdRef = useRef(blockId);
  blockIdRef.current = blockId;

  const [recognizedLatex, setRecognizedLatex] = useState(() => initialBlock?.latex || '');
  const [blockDrawings, setBlockDrawings] = useState<BoardDrawingStroke[]>(
    () => initialBlock?.drawings ?? []
  );
  const [drawColor, setDrawColor] = useState('#38BDF8');
  const [drawWidth, setDrawWidth] = useState<number>(3.5);

  const [editingRaw, setEditingRaw] = useState(false);
  const [rawDraft, setRawDraft] = useState(() => initialBlock?.latex || '');
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(() =>
    initialBlock ? initialBlock.updatedAt : null
  );
  const [committedCount, setCommittedCount] = useState(0);

  const debounceTimerRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      abortControllerRef.current?.abort();
    };
  }, []);

  const drawSingleStroke = (ctx: CanvasRenderingContext2D, stroke: CanvasStroke) => {
    if (stroke.points.length === 0) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.width;

    if (stroke.points.length === 1) {
      const p = stroke.points[0];
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1.5, stroke.width / 2), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length - 1; i += 1) {
      const midX = (stroke.points[i].x + stroke.points[i + 1].x) / 2;
      const midY = (stroke.points[i].y + stroke.points[i + 1].y) / 2;
      ctx.quadraticCurveTo(stroke.points[i].x, stroke.points[i].y, midX, midY);
    }
    const last = stroke.points[stroke.points.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
    ctx.restore();
  };

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;

    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    for (const stroke of strokesRef.current) {
      drawSingleStroke(ctx, stroke);
    }
    if (activeStrokeRef.current) {
      drawSingleStroke(ctx, activeStrokeRef.current);
    }
    ctx.restore();
  }, []);

  useEffect(() => {
    redrawCanvas();
    const handleResize = () => redrawCanvas();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [redrawCanvas, toolMode]);

  const exportStrokesAsHighContrastJpeg = (): string | null => {
    const strokes = strokesRef.current;
    if (strokes.length === 0) return null;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const s of strokes) {
      for (const p of s.points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;

    const pad = 36;
    const rawW = Math.max(200, maxX - minX + pad * 2);
    const rawH = Math.max(100, maxY - minY + pad * 2);
    const maxDim = 860;
    const scale = Math.min(1.5, maxDim / Math.max(rawW, rawH));

    const offscreen = document.createElement('canvas');
    offscreen.width = Math.max(1, Math.round(rawW * scale));
    offscreen.height = Math.max(1, Math.round(rawH * scale));
    const ctx = offscreen.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, offscreen.width, offscreen.height);

    const offsetX = minX - pad - Math.max(0, (200 - (maxX - minX + pad * 2)) / 2);
    const offsetY = minY - pad - Math.max(0, (100 - (maxY - minY + pad * 2)) / 2);

    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(-offsetX, -offsetY);
    for (const s of strokes) {
      drawSingleStroke(ctx, {
        points: s.points,
        color: '#0F172A',
        width: Math.max(3, s.width * 1.15),
      });
    }
    ctx.restore();

    return offscreen.toDataURL('image/jpeg', 0.85);
  };

  const runTranscription = useCallback(async () => {
    if (strokesRef.current.length === 0) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      if (!initialBlock) {
        setRecognizedLatex('');
        setRawDraft('');
        onUpsertBlock(blockIdRef.current, '');
      }
      return;
    }

    const imageBase64 = exportStrokesAsHighContrastJpeg();
    if (!imageBase64) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const targetBlockId = blockIdRef.current;
    setIsRecognizing(true);
    setSyncError(null);

    try {
      const res = await fetch(apiUrl('/api/classroom/handwriting-to-latex'), {
        method: 'POST',
        credentials: 'include',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(trainerAuthToken ? { Authorization: `Bearer ${trainerAuthToken}` } : {}),
        },
        body: JSON.stringify({
          imageBase64,
          courseTitle,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        latex?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Reconnaissance LaTeX indisponible.');
      }

      if (!mountedRef.current || controller.signal.aborted) return;
      const rawText = typeof data.latex === 'string' ? data.latex.trim() : '';
      const latex = normalizeMathLatex(rawText);
      if (targetBlockId === blockIdRef.current) {
        setRecognizedLatex(latex);
        setRawDraft(latex);
      }
      if (latex) {
        onUpsertBlock(targetBlockId, latex);
        setLastSyncedAt(Date.now());
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      if (mountedRef.current) {
        setSyncError(
          err instanceof Error ? err.message : 'Erreur lors de la transcription LaTeX.'
        );
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        if (mountedRef.current) {
          setIsRecognizing(false);
        }
      }
    }
  }, [courseTitle, initialBlock, onUpsertBlock, trainerAuthToken]);

  const scheduleAutoTranscribe = useCallback(
    (delayMs = 650) => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void runTranscription();
      }, delayMs);
    },
    [runTranscription]
  );

  const getLocalPoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (toolMode !== 'write') return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on synthetic events
    }
    activePointerIdRef.current = e.pointerId;
    const pt = getLocalPoint(e);
    activeStrokeRef.current = {
      points: [pt],
      color: penColor,
      width: penWidth,
    };
    redrawCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (toolMode !== 'write') return;
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    e.preventDefault();
    const pt = getLocalPoint(e);
    const pts = activeStrokeRef.current.points;
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.5) {
      pts.push(pt);
      redrawCanvas();
    }
  };

  const syncHandwritingStrokesToDrawings = () => {
    const converted: BoardDrawingStroke[] = strokesRef.current.map((s, idx) => ({
      id: `hw-stroke-${idx}`,
      points: s.points.map((p) => ({ x: p.x, y: p.y })),
      color: s.color,
      width: s.width,
    }));
    setBlockDrawings(converted);
    onSetBlockDrawings(blockIdRef.current, converted);
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    activePointerIdRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    strokesRef.current.push(activeStrokeRef.current);
    activeStrokeRef.current = null;
    setStrokeCount(strokesRef.current.length);
    redrawCanvas();
    syncHandwritingStrokesToDrawings();
    scheduleAutoTranscribe(650);
  };

  const handleUndoWrite = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (strokesRef.current.length === 0) return;
    strokesRef.current.pop();
    setStrokeCount(strokesRef.current.length);
    redrawCanvas();
    if (strokesRef.current.length === 0) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      setIsRecognizing(false);
      setRecognizedLatex('');
      setRawDraft('');
      setBlockDrawings([]);
      onSetBlockDrawings(blockIdRef.current, []);
      onUpsertBlock(blockIdRef.current, '');
    } else {
      syncHandwritingStrokesToDrawings();
      scheduleAutoTranscribe(450);
    }
  };

  const handleClearCurrent = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsRecognizing(false);
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    setRecognizedLatex('');
    setRawDraft('');
    setBlockDrawings([]);
    setSyncError(null);
    onSetBlockDrawings(blockIdRef.current, []);
    onUpsertBlock(blockIdRef.current, '');
    redrawCanvas();
  };

  const handleNextLine = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (strokesRef.current.length > 0 && !recognizedLatex) {
      void runTranscription();
    }
    if (recognizedLatex.trim()) {
      onUpsertBlock(blockIdRef.current, recognizedLatex.trim());
      if (blockDrawings.length > 0) {
        onSetBlockDrawings(blockIdRef.current, blockDrawings);
      }
      setCommittedCount((c) => c + 1);
    }
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    setRecognizedLatex('');
    setRawDraft('');
    setBlockDrawings([]);
    setToolMode('write');
    setEditingRaw(false);
    setSyncError(null);
    const nextId = createBlockId();
    blockIdRef.current = nextId;
    setBlockId(nextId);
    redrawCanvas();
  };

  const updateOverlayDrawings = (nextDrawings: BoardDrawingStroke[]) => {
    setBlockDrawings(nextDrawings);
    if (recognizedLatex.trim()) {
      onSetBlockDrawings(blockIdRef.current, nextDrawings);
      setLastSyncedAt(Date.now());
    }
  };

  const handleSaveRawEdit = () => {
    const clean = normalizeMathLatex(rawDraft);
    setRecognizedLatex(clean);
    setRawDraft(clean);
    onUpsertBlock(blockIdRef.current, clean);
    setLastSyncedAt(Date.now());
    setEditingRaw(false);
  };

  const handleInsertQuickSymbol = (snippet: string) => {
    if (editingRaw) {
      setRawDraft((prev) => {
        const needsSpace = prev && !prev.endsWith(' ') && !snippet.startsWith(' ');
        return `${prev}${needsSpace ? ' ' : ''}${snippet}`;
      });
    } else {
      const base = recognizedLatex || '';
      const needsSpace = base && !base.endsWith(' ') && !snippet.startsWith(' ');
      const combined = `${base}${needsSpace ? ' ' : ''}${snippet}`;
      const updated = normalizeMathLatex(combined);
      setRecognizedLatex(updated);
      setRawDraft(updated);
      onUpsertBlock(blockIdRef.current, updated);
      setLastSyncedAt(Date.now());
    }
  };

  const handleFixTimesToX = () => {
    const current = (editingRaw ? rawDraft : recognizedLatex) || '';
    if (!current) return;
    const fixed = normalizeMathLatex(current.replace(/\\times/g, 'x'));
    setRecognizedLatex(fixed);
    setRawDraft(fixed);
    onUpsertBlock(blockIdRef.current, fixed);
    setLastSyncedAt(Date.now());
  };

  const handleToggleXTimes = () => {
    const current = (editingRaw ? rawDraft : recognizedLatex) || '';
    if (!current) return;
    const toggled = normalizeMathLatex(toggleVariableOrTimes(current));
    setRecognizedLatex(toggled);
    setRawDraft(toggled);
    onUpsertBlock(blockIdRef.current, toggled);
    setLastSyncedAt(Date.now());
  };

  return (
    <div
      data-no-board-swipe="true"
      className="fixed inset-0 z-50 flex flex-col bg-[#060C1A] select-none overflow-hidden"
      style={{
        backgroundImage:
          'radial-gradient(circle at 1px 1px, rgba(148, 163, 184, 0.14) 1px, transparent 0)',
        backgroundSize: '28px 28px',
      }}
    >
      {/* Full-screen handwriting canvas (active in write mode) */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        className={`absolute inset-0 w-full h-full touch-none cursor-crosshair ${
          toolMode === 'write' ? 'block' : 'hidden'
        }`}
      />

      {/* Empty state watermark in write mode when blank */}
      {toolMode === 'write' && strokeCount === 0 && !recognizedLatex && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          <div className="rounded-2xl border border-dashed border-[#38BDF8]/30 bg-[#0B1120]/50 px-6 py-5 max-w-md backdrop-blur-[2px]">
            <p className="text-sm sm:text-base font-display font-bold text-[#E0F2FE]">
              Tout l’écran est prêt pour votre écriture manuscrite
            </p>
            <p className="text-xs text-[#94A3B8] mt-1.5 leading-relaxed">
              Écrivez librement : la lettre variable <span className="text-[#38BDF8] font-bold">x</span> (cursive style <span className="font-mono text-[#7DD3FC]">)(</span> ou en croix) et le signe de multiplication <span className="text-[#FACC15] font-bold">×</span> sont automatiquement distingués.
            </p>
            <p className="text-[11px] text-[#64748B] mt-1.5">
              Passez ensuite en <span className="text-[#BAE6FD] font-semibold">Annotations dessin</span> pour tracer vos flèches directement autour de la formule.
            </p>
          </div>
        </div>
      )}

      {/* Floating top toolbar */}
      <div className="relative z-20 pointer-events-none p-2.5 sm:p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-xl bg-[#0F172A]/92 border border-[#334155] p-1.5 backdrop-blur-md shadow-lg">
          {/* Primary mode switch: Écriture LaTeX vs Annotations dessin */}
          <div className="inline-flex items-center rounded-lg bg-[#0B1120] p-0.5 border border-[#26334D]">
            <button
              type="button"
              onClick={() => setToolMode('write')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                toolMode === 'write'
                  ? 'bg-[#0284C7] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
              title="Écrire à la main pour transcrire en LaTeX"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Écriture LaTeX</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingRaw(false);
                setToolMode('draw');
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                toolMode === 'draw'
                  ? 'bg-[#059669] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
              title="Dessiner des flèches ou annotations à main levée en plein écran"
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>
                Annotations dessin{blockDrawings.length > 0 ? ` (${blockDrawings.length})` : ''}
              </span>
            </button>
          </div>

          <div className="hidden sm:block leading-tight pr-1.5">
            <p className="text-[11px] text-[#94A3B8]">
              {isRecognizing ? (
                <span className="inline-flex items-center gap-1 text-[#38BDF8]">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Reconnaissance LaTeX…
                </span>
              ) : lastSyncedAt && recognizedLatex ? (
                <span className="inline-flex items-center gap-1 text-[#34D399]">
                  <Check className="w-3 h-3" />
                  Synchronisé au tableau
                  {existingBlockCount > 0 ? ` (${existingBlockCount} bloc${existingBlockCount > 1 ? 's' : ''})` : ''}
                </span>
              ) : (
                `Bloc ${committedCount + 1}`
              )}
            </p>
          </div>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-xl bg-[#0F172A]/92 border border-[#334155] p-1.5 backdrop-blur-md shadow-lg">
          {toolMode === 'write' ? (
            <>
              <div className="flex items-center gap-1 px-1">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setPenColor(c.value)}
                    title={c.label}
                    aria-label={`Couleur ${c.label}`}
                    className={`w-6 h-6 rounded-full border-2 transition-transform cursor-pointer ${
                      penColor === c.value ? 'border-[#38BDF8] scale-110' : 'border-transparent opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c.value }}
                  />
                ))}
              </div>

              <span className="h-5 w-px bg-[#334155]" />

              <button
                type="button"
                onClick={() => setPenWidth((w) => (w <= 3 ? 4.5 : 2.5))}
                className="px-2 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] text-[11px] font-semibold text-[#E2E8F0] cursor-pointer"
                title="Changer l’épaisseur du trait"
              >
                {penWidth <= 3 ? 'Trait fin' : 'Trait moyen'}
              </button>

              <button
                type="button"
                onClick={handleUndoWrite}
                disabled={strokeCount === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] disabled:opacity-40 text-xs font-semibold text-[#E2E8F0] cursor-pointer disabled:cursor-not-allowed"
                title="Annuler le dernier trait"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Annuler</span>
              </button>

              <button
                type="button"
                onClick={handleClearCurrent}
                disabled={strokeCount === 0 && !recognizedLatex}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-[#7F1D1D]/70 disabled:opacity-40 text-xs font-semibold text-[#FCA5A5] cursor-pointer disabled:cursor-not-allowed"
                title="Effacer l’écran et cette ligne"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Effacer</span>
              </button>
            </>
          ) : (
            <BoardDrawingControls
              color={drawColor}
              width={drawWidth}
              strokeCount={blockDrawings.length}
              onChangeColor={setDrawColor}
              onChangeWidth={setDrawWidth}
              onUndo={() => updateOverlayDrawings(blockDrawings.slice(0, -1))}
              onClear={() => updateOverlayDrawings([])}
            />
          )}

          <span className="h-5 w-px bg-[#334155]" />

          <button
            type="button"
            onClick={handleNextLine}
            disabled={strokeCount === 0 && !recognizedLatex}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-40 text-xs font-bold text-white cursor-pointer disabled:cursor-not-allowed"
            title="Garder ce bloc au tableau et passer à la ligne suivante"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Ligne suivante</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#334155] hover:bg-[#475569] text-xs font-bold text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Fermer</span>
          </button>
        </div>
      </div>

      {/* Full-screen Freehand Drawing Annotation Stage (when toolMode === 'draw') */}
      {toolMode === 'draw' && (
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center p-3 sm:p-6 overflow-auto">
          {recognizedLatex ? (
            <div className="max-w-full overflow-x-auto flex justify-center">
              <BoardDrawingOverlay
                drawings={blockDrawings}
                interactive
                activeColor={drawColor}
                activeWidth={drawWidth}
                onChangeDrawings={updateOverlayDrawings}
                className="inline-block shrink-0 text-xl sm:text-3xl px-[1.8em] py-[2.6em] rounded-3xl bg-[#0B1120]/85 border-2 border-[#38BDF8]/40 shadow-2xl"
              >
                <LatexMathRenderer latex={recognizedLatex} />
              </BoardDrawingOverlay>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-[#334155] bg-[#0B1120]/75 p-6 text-center max-w-md space-y-3">
              <p className="text-sm font-bold text-[#E2E8F0]">
                Aucune formule LaTeX sur ce bloc pour l’instant
              </p>
              <p className="text-xs text-[#94A3B8]">
                Écrivez d’abord votre formule (par ex. (a+b)(c+d)) en mode Écriture LaTeX, puis
                revenez ici pour dessiner vos flèches directement autour en plein écran.
              </p>
              <button
                type="button"
                onClick={() => setToolMode('write')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-xs font-bold text-white cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Passer en Écriture LaTeX</span>
              </button>
            </div>
          )}

          {recognizedLatex && (
            <p className="mt-3 text-xs text-[#94A3B8] text-center max-w-lg">
              Dessinez vos flèches à main levée directement autour de la formule : elles apparaissent
              en temps réel au tableau des élèves.
            </p>
          )}
        </div>
      )}

      {/* Bottom live LaTeX preview bar (shown in write mode) */}
      {toolMode === 'write' && (recognizedLatex || isRecognizing || syncError || strokeCount > 0) && (
        <div className="relative z-10 mt-auto pointer-events-none p-2.5 sm:p-3 flex justify-center">
          <div className="pointer-events-auto w-full max-w-3xl rounded-2xl bg-[#0F172A]/92 border border-[#334155] px-4 py-2.5 backdrop-blur-md shadow-xl space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#38BDF8]">
                  Aperçu LaTeX en direct au tableau
                </span>
                <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-md bg-[#0284C7]/15 text-[10px] font-semibold text-[#7DD3FC] border border-[#0284C7]/30">
                  Variable x &amp; × distincts
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void runTranscription()}
                  disabled={isRecognizing || strokeCount === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] disabled:opacity-40 text-[11px] font-semibold text-[#BAE6FD] cursor-pointer"
                >
                  {isRecognizing ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  <span>Transcrire</span>
                </button>
                {recognizedLatex && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRaw(false);
                        setToolMode('draw');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#059669]/85 hover:bg-[#059669] text-[11px] font-bold text-white cursor-pointer"
                      title="Dessiner des flèches et annotations à main levée en plein écran"
                    >
                      <PenTool className="w-3 h-3" />
                      <span>
                        Dessiner flèches{blockDrawings.length > 0 ? ` (${blockDrawings.length})` : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRawDraft(recognizedLatex);
                        setEditingRaw((prev) => !prev);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] text-[11px] font-semibold text-[#CBD5E1] cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>{editingRaw ? 'Aperçu' : 'LaTeX brut'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Quick Math Symbols and Disambiguation Bar */}
            <div className="flex items-center gap-1 overflow-x-auto pb-1 pt-0.5 text-[11px] no-scrollbar">
              <span className="text-[10px] font-bold text-[#64748B] shrink-0 mr-0.5 uppercase tracking-wider">
                Symboles :
              </span>
              {QUICK_MATH_SYMBOLS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => handleInsertQuickSymbol(s.insert)}
                  style={
                    s.kind === 'var'
                      ? { fontFamily: 'Georgia, "Times New Roman", serif', fontStyle: 'italic' }
                      : undefined
                  }
                  className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded-md border cursor-pointer shrink-0 transition-colors font-bold ${
                    s.kind === 'var'
                      ? 'bg-[#0369A1]/25 hover:bg-[#0369A1]/40 border-[#38BDF8]/40 text-[#7DD3FC] text-sm'
                      : 'bg-[#1E293B] hover:bg-[#334155] border-[#334155]/60 text-white font-sans'
                  }`}
                  title={s.title}
                >
                  {s.label}
                </button>
              ))}

              {/* Quick Disambiguation Action Chips */}
              {(editingRaw ? rawDraft : recognizedLatex).includes('\\times') && (
                <button
                  type="button"
                  onClick={handleFixTimesToX}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F59E0B]/20 hover:bg-[#F59E0B]/30 border border-[#F59E0B]/50 text-[#FDE68A] font-semibold cursor-pointer shrink-0"
                  title="Remplacer le symbole × par la variable algébrique x"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Corriger × en x</span>
                </button>
              )}

              {((editingRaw ? rawDraft : recognizedLatex).includes('x') ||
                (editingRaw ? rawDraft : recognizedLatex).includes('\\times')) && (
                <button
                  type="button"
                  onClick={handleToggleXTimes}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0284C7]/20 hover:bg-[#0284C7]/30 border border-[#38BDF8]/40 text-[#BAE6FD] font-semibold cursor-pointer shrink-0"
                  title="Basculer entre la variable x et le signe multiplication ×"
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  <span>x ↔ ×</span>
                </button>
              )}
            </div>

            {syncError && (
              <p className="text-xs text-[#FCA5A5]">{syncError}</p>
            )}

            {editingRaw ? (
              <div className="flex flex-col sm:flex-row gap-2">
                <textarea
                  value={rawDraft}
                  onChange={(e) => setRawDraft(e.target.value)}
                  rows={2}
                  className="flex-1 rounded-xl bg-[#0B1120] border border-[#334155] px-3 py-2 text-xs font-mono text-[#E2E8F0] focus:outline-none focus:border-[#38BDF8]"
                  placeholder="Code LaTeX (ex: 2x + 3 = 0, 3 \times 4)..."
                />
                <button
                  type="button"
                  onClick={handleSaveRawEdit}
                  className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] text-xs font-bold text-white cursor-pointer shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Appliquer</span>
                </button>
              </div>
            ) : recognizedLatex ? (
              <div className="rounded-xl bg-[#0B1120]/90 border border-[#1E293B] px-3 max-h-40 overflow-auto flex justify-center">
                <BoardDrawingOverlay
                  drawings={blockDrawings}
                  interactive={false}
                  className={`inline-block shrink-0 text-sm sm:text-base ${
                    blockDrawings.length > 0 ? 'px-[1.8em] py-[2.6em]' : 'py-2'
                  }`}
                >
                  <LatexMathRenderer latex={recognizedLatex} />
                </BoardDrawingOverlay>
              </div>
            ) : (
              <p className="text-xs text-[#94A3B8] flex items-center gap-2">
                <Eraser className="w-3.5 h-3.5 text-[#38BDF8]" />
                {isRecognizing
                  ? 'Transcription rapide en cours vers le tableau…'
                  : 'Arrêtez d’écrire un bref instant pour retranscrire au tableau.'}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
