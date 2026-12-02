import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignJustify,
  ArrowLeft,
  ArrowUpRight,
  Check,
  Circle,
  Copy,
  CornerDownRight,
  Crosshair,
  Download,
  Eraser,
  FileText,
  FolderOpen,
  Grid,
  Highlighter,
  ImagePlus,
  Mic,
  MicOff,
  Minus,
  MousePointer,
  Pause,
  PenTool,
  Play,
  Plus,
  Redo2,
  Save,
  Shapes,
  Sparkles,
  Square,
  Trash2,
  Triangle,
  Type,
  Undo2,
  Video,
  X,
} from 'lucide-react';
import { renderLatexBoxOnCanvas } from '../utils/canvasMathRenderer';
import { compressImageFile } from '../utils/imageCompress';
import { normalizeMathLatex } from '../utils/mathLatexDisambiguation';
import {
  acquirePodcastMicrophone,
  createPodcastAudioProcessor,
  type PodcastAudioProcessor,
} from '../utils/podcastAudioFilter';
import {
  cloneGeometryDocument,
  GEOMETRY_PRESETS,
  GEOMETRY_STAGE_H,
  GEOMETRY_STAGE_W,
  renderGeometryDocument,
  type GeometryDocument,
} from '../utils/geometryFigures';
import {
  createBlankSlide,
  createDefaultTutorialProject,
  deleteTutorialProject,
  listTutorialProjects,
  saveTutorialProject,
  type TutorialBoardTheme,
  type TutorialGridType,
  type TutorialItem,
  type TutorialProject,
  type TutorialSlide,
  type TutorialStroke,
  type TutorialStrokeKind,
} from '../utils/tutorialStorage';
import { GeometryStudioModal } from './GeometryStudioModal';
import { TutorialComposerPanel, type ComposerDraft } from './TutorialComposerPanel';
import type { RenderedPdfBoardPage } from './PdfPagePickerModal';

const PdfPagePickerModal = React.lazy(() =>
  import('./PdfPagePickerModal').then((m) => ({ default: m.PdfPagePickerModal }))
);

interface TutorialGeneratorStudioProps {
  authorName?: string;
  isOnline: boolean;
  trainerAuthToken?: string | null;
  onExit: () => void;
}

type StudioTool =
  | 'select'
  | 'laser'
  | 'pen'
  | 'highlighter'
  | 'circle'
  | 'rect'
  | 'triangle'
  | 'arrow'
  | 'line'
  | 'dashed'
  | 'right-angle'
  | 'eraser';

interface LaserTrailPoint {
  x: number;
  y: number;
  t: number;
}

const STAGE_W = 1280;
const STAGE_H = 720;

const STROKE_COLORS = [
  { hex: '#38BDF8', label: 'Cyan' },
  { hex: '#F43F5E', label: 'Corail' },
  { hex: '#34D399', label: 'Émeraude' },
  { hex: '#FBBF24', label: 'Ambre' },
  { hex: '#C084FC', label: 'Violet' },
  { hex: '#F8FAFC', label: 'Blanc' },
  { hex: '#0F172A', label: 'Encre' },
];

const QUICK_MATH_SNIPPETS: Array<{ label: string; insert: string }> = [
  { label: 'a/b', insert: '\\frac{a}{b}' },
  { label: '√x', insert: '\\sqrt{x}' },
  { label: 'x²', insert: '^2' },
  { label: '×', insert: '\\times ' },
  { label: '→', insert: '\\rightarrow ' },
  { label: '⇒', insert: '\\Rightarrow ' },
  { label: 'π', insert: '\\pi ' },
  { label: '≤', insert: '\\leq ' },
  { label: '≥', insert: '\\geq ' },
  { label: '≠', insert: '\\neq ' },
  { label: '{cas}', insert: '\\begin{cases} x + y = 5 \\\\ x - y = 1 \\end{cases}' },
];

function formatRecClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function pickTutorialVideoMime(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined') return { mimeType: '', ext: 'webm' };
  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    if (
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(c.mimeType)
    ) {
      return c;
    }
  }
  return { mimeType: '', ext: 'webm' };
}

function wrapCanvasTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const out: string[] = [];
  const rawParas = text.split('\n');
  const pushBrokenWord = (word: string) => {
    let chunk = '';
    for (const ch of word) {
      const next = `${chunk}${ch}`;
      if (chunk && ctx.measureText(next).width > maxWidth) {
        out.push(chunk);
        chunk = ch;
      } else {
        chunk = next;
      }
    }
    return chunk;
  };

  for (const para of rawParas) {
    const words = para.split(/\s+/).filter((w) => w.length > 0);
    if (words.length === 0) {
      out.push('');
      continue;
    }
    let line =
      ctx.measureText(words[0]).width > maxWidth ? pushBrokenWord(words[0]) : words[0];
    for (let i = 1; i < words.length; i++) {
      const w = words[i];
      const candidate = `${line} ${w}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
      } else {
        out.push(line);
        line = ctx.measureText(w).width > maxWidth ? pushBrokenWord(w) : w;
      }
    }
    out.push(line);
  }
  return out.length > 0 ? out : [''];
}

function drawTutorialStrokeOnStage(
  ctx: CanvasRenderingContext2D,
  stroke: TutorialStroke
) {
  if (stroke.points.length === 0) return;
  const pts = stroke.points.map((p) => ({
    x: (p.x / 100) * STAGE_W,
    y: (p.y / 100) * STAGE_H,
  }));

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.kind === 'highlighter') {
    ctx.globalAlpha = 0.36;
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width * 3.8;
    ctx.beginPath();
    if (pts.length === 1) {
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[0].x + 0.5, pts[0].y + 0.5);
    } else {
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (stroke.kind === 'pen') {
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width;
    ctx.beginPath();
    if (pts.length === 1) {
      ctx.arc(pts[0].x, pts[0].y, Math.max(1.5, stroke.width * 0.55), 0, Math.PI * 2);
      ctx.fillStyle = stroke.color;
      ctx.fill();
    } else {
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  const p0 = pts[0];
  const p1 = pts[pts.length - 1];
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = stroke.width;

  if (stroke.kind === 'line') {
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  } else if (stroke.kind === 'dashed') {
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  } else if (stroke.kind === 'rect') {
    const rx = Math.min(p0.x, p1.x);
    const ry = Math.min(p0.y, p1.y);
    const rw = Math.abs(p1.x - p0.x);
    const rh = Math.abs(p1.y - p0.y);
    ctx.strokeRect(rx, ry, rw, rh);
  } else if (stroke.kind === 'triangle') {
    const minX = Math.min(p0.x, p1.x);
    const maxX = Math.max(p0.x, p1.x);
    const topY = Math.min(p0.y, p1.y);
    const botY = Math.max(p0.y, p1.y);
    const apexX = (minX + maxX) / 2;
    ctx.beginPath();
    ctx.moveTo(apexX, topY);
    ctx.lineTo(maxX, botY);
    ctx.lineTo(minX, botY);
    ctx.closePath();
    ctx.stroke();
  } else if (stroke.kind === 'right-angle') {
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const sx = dx >= 0 ? 1 : -1;
    const sy = dy >= 0 ? 1 : -1;
    const armX = Math.max(36, Math.abs(dx)) * sx;
    const armY = Math.max(36, Math.abs(dy)) * sy;
    const sq = Math.min(26, Math.max(14, Math.min(Math.abs(armX), Math.abs(armY)) * 0.42));
    ctx.beginPath();
    ctx.moveTo(p0.x + armX, p0.y);
    ctx.lineTo(p0.x, p0.y);
    ctx.lineTo(p0.x, p0.y + armY);
    ctx.stroke();
    ctx.beginPath();
    ctx.lineWidth = Math.max(1.8, stroke.width * 0.72);
    ctx.moveTo(p0.x + sq * sx, p0.y);
    ctx.lineTo(p0.x + sq * sx, p0.y + sq * sy);
    ctx.lineTo(p0.x, p0.y + sq * sy);
    ctx.stroke();
  } else if (stroke.kind === 'circle') {
    const cx = (p0.x + p1.x) / 2;
    const cy = (p0.y + p1.y) / 2;
    const rx = Math.max(4, Math.abs(p1.x - p0.x) / 2);
    const ry = Math.max(4, Math.abs(p1.y - p0.y) / 2);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (stroke.kind === 'arrow') {
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
    if (len >= 12) {
      const angle = Math.atan2(dy, dx);
      const headLen = Math.min(26, Math.max(12, stroke.width * 3.4));
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(
        p1.x - headLen * Math.cos(angle - Math.PI / 6),
        p1.y - headLen * Math.sin(angle - Math.PI / 6)
      );
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(
        p1.x - headLen * Math.cos(angle + Math.PI / 6),
        p1.y - headLen * Math.sin(angle + Math.PI / 6)
      );
      ctx.stroke();
    }
  }
  ctx.restore();
}

function pointToSegDist(
  nx: number,
  ny: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.01) return Math.hypot(nx - ax, ny - ay);
  const t = Math.max(0, Math.min(1, ((nx - ax) * dx + (ny - ay) * dy) / lenSq));
  return Math.hypot(nx - (ax + t * dx), ny - (ay + t * dy));
}

function hitTestTutorialStroke(
  stroke: TutorialStroke,
  nx: number,
  ny: number,
  thresholdPct = 2.6
): boolean {
  if (stroke.kind === 'rect') {
    const p0 = stroke.points[0];
    const p1 = stroke.points[stroke.points.length - 1];
    if (!p0 || !p1) return false;
    const minX = Math.min(p0.x, p1.x) - thresholdPct;
    const maxX = Math.max(p0.x, p1.x) + thresholdPct;
    const minY = Math.min(p0.y, p1.y) - thresholdPct;
    const maxY = Math.max(p0.y, p1.y) + thresholdPct;
    const onHoriz =
      nx >= minX &&
      nx <= maxX &&
      (Math.abs(ny - p0.y) <= thresholdPct || Math.abs(ny - p1.y) <= thresholdPct);
    const onVert =
      ny >= minY &&
      ny <= maxY &&
      (Math.abs(nx - p0.x) <= thresholdPct || Math.abs(nx - p1.x) <= thresholdPct);
    return onHoriz || onVert;
  }
  if (stroke.kind === 'triangle') {
    const p0 = stroke.points[0];
    const p1 = stroke.points[stroke.points.length - 1];
    if (!p0 || !p1) return false;
    const minX = Math.min(p0.x, p1.x);
    const maxX = Math.max(p0.x, p1.x);
    const topY = Math.min(p0.y, p1.y);
    const botY = Math.max(p0.y, p1.y);
    const apexX = (minX + maxX) / 2;
    return (
      pointToSegDist(nx, ny, apexX, topY, maxX, botY) <= thresholdPct ||
      pointToSegDist(nx, ny, maxX, botY, minX, botY) <= thresholdPct ||
      pointToSegDist(nx, ny, minX, botY, apexX, topY) <= thresholdPct
    );
  }
  if (stroke.kind === 'right-angle') {
    const p0 = stroke.points[0];
    const p1 = stroke.points[stroke.points.length - 1];
    if (!p0 || !p1) return false;
    return (
      pointToSegDist(nx, ny, p0.x, p0.y, p1.x, p0.y) <= thresholdPct + 1 ||
      pointToSegDist(nx, ny, p0.x, p0.y, p0.x, p1.y) <= thresholdPct + 1
    );
  }
  if (stroke.kind === 'circle') {
    const p0 = stroke.points[0];
    const p1 = stroke.points[stroke.points.length - 1];
    if (!p0 || !p1) return false;
    const cx = (p0.x + p1.x) / 2;
    const cy = (p0.y + p1.y) / 2;
    const rx = Math.max(1.5, Math.abs(p1.x - p0.x) / 2);
    const ry = Math.max(1.5, Math.abs(p1.y - p0.y) / 2);
    const norm = ((nx - cx) / rx) ** 2 + ((ny - cy) / ry) ** 2;
    return norm >= 0.65 && norm <= 1.45;
  }
  if (stroke.kind === 'line' || stroke.kind === 'dashed' || stroke.kind === 'arrow') {
    const p0 = stroke.points[0];
    const p1 = stroke.points[stroke.points.length - 1];
    if (!p0 || !p1) return false;
    return pointToSegDist(nx, ny, p0.x, p0.y, p1.x, p1.y) <= thresholdPct;
  }
  for (const pt of stroke.points) {
    if (Math.hypot(nx - pt.x, ny - pt.y) <= thresholdPct) return true;
  }
  return false;
}

export const TutorialGeneratorStudio: React.FC<TutorialGeneratorStudioProps> = ({
  authorName = 'Formateur',
  isOnline,
  trainerAuthToken = null,
  onExit,
}) => {
  const [project, setProject] = useState<TutorialProject>(() =>
    createDefaultTutorialProject(authorName)
  );
  const [savedProjects, setSavedProjects] = useState<TutorialProject[]>([]);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  // Drawing tools state
  const [tool, setTool] = useState<StudioTool>('pen');
  const [strokeColor, setStrokeColor] = useState<string>('#38BDF8');
  const [strokeWidth, setStrokeWidth] = useState<number>(4);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  // Per-slide undo/redo history stacks (stores stroke+item snapshots)
  const undoStacksRef = useRef<Map<string, Array<{ strokes: TutorialStroke[]; items: TutorialItem[] }>>>(
    new Map()
  );
  const redoStacksRef = useRef<Map<string, Array<{ strokes: TutorialStroke[]; items: TutorialItem[] }>>>(
    new Map()
  );
  const [historyVersion, setHistoryVersion] = useState(0);

  // Composer modal/bar state for adding/editing Text or LaTeX items
  const [composer, setComposer] = useState<ComposerDraft | null>(null);
  const [geometryModalState, setGeometryModalState] = useState<
    | { mode: 'add'; initialDoc: GeometryDocument }
    | { mode: 'edit'; itemId: string; initialDoc: GeometryDocument }
    | null
  >(null);

  // Slide inline rename state
  const [renamingSlideIdx, setRenamingSlideIdx] = useState<number | null>(null);
  const [renameSlideDraft, setRenameSlideDraft] = useState('');

  // PDF picker (100% offline bundled worker)
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfPickerOpen, setPdfPickerOpen] = useState(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  // Stage canvas & active drawing state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageCacheRef = useRef<Map<string, { img: HTMLImageElement; ready: boolean }>>(new Map());
  const itemBoundsRef = useRef<
    Map<string, { xPct: number; yPct: number; wPct: number; hPct: number }>
  >(new Map());
  const draftStrokeRef = useRef<TutorialStroke | null>(null);
  const dragItemStateRef = useRef<{
    itemId: string;
    startNx: number;
    startNy: number;
    origX: number;
    origY: number;
  } | null>(null);
  const laserTrailRef = useRef<LaserTrailPoint[]>([]);
  const isPointerDownRef = useRef(false);

  // Audio (mic) + Video MediaRecorder state
  const [micActive, setMicActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [recState, setRecState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [recSec, setRecSec] = useState(0);
  const [recError, setRecError] = useState<string | null>(null);
  const [recordedPreview, setRecordedPreview] = useState<{
    url: string;
    blob: Blob;
    ext: string;
    fileName: string;
    durationSec: number;
  } | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const mixDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const micProcessorRef = useRef<PodcastAudioProcessor | null>(null);
  const micRawStreamRef = useRef<MediaStream | null>(null);
  const micSourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const micSilentHoldGainRef = useRef<GainNode | null>(null);
  const micMeterRafRef = useRef<number | null>(null);
  const micWatchdogRef = useRef<number | null>(null);
  const togglingMicRef = useRef(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const recorderChunksRef = useRef<BlobPart[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const canvasStreamRef = useRef<MediaStream | null>(null);
  const recExtRef = useRef<string>('webm');
  const recMimeRef = useRef<string>('video/webm');
  const recDurationSnapshotRef = useRef(0);

  const safeSlideIdx = Math.max(0, Math.min(project.slides.length - 1, activeSlideIdx));
  const currentSlide: TutorialSlide = project.slides[safeSlideIdx] || project.slides[0];

  // Keep latest state accessible for rAF render loop
  const renderStateRef = useRef({
    slide: currentSlide,
    slideIdx: safeSlideIdx,
    totalSlides: project.slides.length,
    selectedItemId,
    recState,
    micActive,
  });
  renderStateRef.current = {
    slide: currentSlide,
    slideIdx: safeSlideIdx,
    totalSlides: project.slides.length,
    selectedItemId,
    recState,
    micActive,
  };

  // Load saved offline projects on mount
  useEffect(() => {
    void listTutorialProjects()
      .then((rows) => {
        setSavedProjects(rows);
        if (rows.length > 0) {
          setProject(rows[0]);
          setActiveSlideIdx(0);
        }
      })
      .catch(() => {});
  }, []);

  // Auto-save project locally to IndexedDB (debounced 1.2s)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void saveTutorialProject(project)
        .then((saved) => {
          setSavedProjects((prev) => {
            const others = prev.filter((p) => p.id !== saved.id);
            return [saved, ...others];
          });
        })
        .catch(() => {});
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [project]);

  const handleManualSave = async () => {
    const saved = await saveTutorialProject(project);
    setSavedProjects((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
    setSaveNotice('Enregistré hors ligne');
    window.setTimeout(() => setSaveNotice(null), 2200);
  };

  const pushHistoryForSlide = useCallback((slide: TutorialSlide) => {
    const stack = undoStacksRef.current.get(slide.id) ?? [];
    stack.push({
      strokes: slide.strokes.map((s) => ({ ...s, points: [...s.points] })),
      items: slide.items.map((it) => ({
        ...it,
        geometry: it.geometry ? cloneGeometryDocument(it.geometry) : undefined,
      })),
    });
    if (stack.length > 40) stack.shift();
    undoStacksRef.current.set(slide.id, stack);
    redoStacksRef.current.set(slide.id, []);
    setHistoryVersion((v) => v + 1);
  }, []);

  const updateCurrentSlide = useCallback(
    (updater: (slide: TutorialSlide) => TutorialSlide, recordHistory = true) => {
      setProject((prev) => {
        const idx = Math.max(0, Math.min(prev.slides.length - 1, activeSlideIdx));
        const target = prev.slides[idx];
        if (!target) return prev;
        if (recordHistory) {
          pushHistoryForSlide(target);
        }
        const nextSlide = updater(target);
        const nextSlides = prev.slides.slice();
        nextSlides[idx] = nextSlide;
        return { ...prev, slides: nextSlides, updatedAt: Date.now() };
      });
    },
    [activeSlideIdx, pushHistoryForSlide]
  );

  const handleUndo = useCallback(() => {
    const slide = renderStateRef.current.slide;
    const undoStack = undoStacksRef.current.get(slide.id);
    if (!undoStack || undoStack.length === 0) return;
    const prevSnapshot = undoStack.pop()!;
    const redoStack = redoStacksRef.current.get(slide.id) ?? [];
    redoStack.push({
      strokes: slide.strokes.map((s) => ({ ...s, points: [...s.points] })),
      items: slide.items.map((it) => ({
        ...it,
        geometry: it.geometry ? cloneGeometryDocument(it.geometry) : undefined,
      })),
    });
    redoStacksRef.current.set(slide.id, redoStack);
    updateCurrentSlide(
      (sl) => ({ ...sl, strokes: prevSnapshot.strokes, items: prevSnapshot.items }),
      false
    );
    setHistoryVersion((v) => v + 1);
  }, [updateCurrentSlide]);

  const handleRedo = useCallback(() => {
    const slide = renderStateRef.current.slide;
    const redoStack = redoStacksRef.current.get(slide.id);
    if (!redoStack || redoStack.length === 0) return;
    const nextSnapshot = redoStack.pop()!;
    const undoStack = undoStacksRef.current.get(slide.id) ?? [];
    undoStack.push({
      strokes: slide.strokes.map((s) => ({ ...s, points: [...s.points] })),
      items: slide.items.map((it) => ({
        ...it,
        geometry: it.geometry ? cloneGeometryDocument(it.geometry) : undefined,
      })),
    });
    undoStacksRef.current.set(slide.id, undoStack);
    updateCurrentSlide(
      (sl) => ({ ...sl, strokes: nextSnapshot.strokes, items: nextSnapshot.items }),
      false
    );
    setHistoryVersion((v) => v + 1);
  }, [updateCurrentSlide]);

  const canUndo = useMemo(
    () => (undoStacksRef.current.get(currentSlide.id)?.length ?? 0) > 0,
    [currentSlide.id, historyVersion]
  );
  const canRedo = useMemo(
    () => (redoStacksRef.current.get(currentSlide.id)?.length ?? 0) > 0,
    [currentSlide.id, historyVersion]
  );

  // Render the 1280x720 stage frame onto canvas
  const drawStageFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { slide, slideIdx, totalSlides, selectedItemId: selId, recState: currentRec } =
      renderStateRef.current;
    const isLight = slide.theme === 'light';

    // 1. Base background
    if (slide.theme === 'chalk-green') {
      ctx.fillStyle = '#0D3329';
    } else if (slide.theme === 'light') {
      ctx.fillStyle = '#F8FAFC';
    } else {
      ctx.fillStyle = '#0B1120';
    }
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);

    // 2. Grid / Lined / Axes overlay
    if (slide.grid === 'grid') {
      ctx.save();
      ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.11)';
      ctx.lineWidth = 1;
      const step = 40;
      for (let gx = step; gx < STAGE_W; gx += step) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, STAGE_H);
        ctx.stroke();
      }
      for (let gy = step; gy < STAGE_H; gy += step) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(STAGE_W, gy);
        ctx.stroke();
      }
      ctx.restore();
    } else if (slide.grid === 'lined') {
      ctx.save();
      ctx.strokeStyle = isLight ? 'rgba(37, 99, 235, 0.15)' : 'rgba(56, 189, 248, 0.13)';
      ctx.lineWidth = 1.2;
      for (let gy = 56; gy < STAGE_H; gy += 48) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(STAGE_W, gy);
        ctx.stroke();
      }
      // Margin line
      ctx.strokeStyle = isLight ? 'rgba(225, 29, 72, 0.25)' : 'rgba(244, 63, 94, 0.28)';
      ctx.beginPath();
      ctx.moveTo(92, 0);
      ctx.lineTo(92, STAGE_H);
      ctx.stroke();
      ctx.restore();
    } else if (slide.grid === 'axes') {
      ctx.save();
      ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.07)' : 'rgba(148, 163, 184, 0.09)';
      ctx.lineWidth = 1;
      for (let gx = 40; gx < STAGE_W; gx += 40) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, STAGE_H);
        ctx.stroke();
      }
      for (let gy = 40; gy < STAGE_H; gy += 40) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(STAGE_W, gy);
        ctx.stroke();
      }
      const ox = STAGE_W / 2;
      const oy = STAGE_H / 2;
      ctx.strokeStyle = isLight ? '#334155' : '#94A3B8';
      ctx.fillStyle = isLight ? '#334155' : '#CBD5E1';
      ctx.lineWidth = 2.2;
      // X axis
      ctx.beginPath();
      ctx.moveTo(48, oy);
      ctx.lineTo(STAGE_W - 48, oy);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(STAGE_W - 48, oy);
      ctx.lineTo(STAGE_W - 60, oy - 7);
      ctx.lineTo(STAGE_W - 60, oy + 7);
      ctx.closePath();
      ctx.fill();
      // Y axis
      ctx.beginPath();
      ctx.moveTo(ox, STAGE_H - 36);
      ctx.lineTo(ox, 36);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ox, 36);
      ctx.lineTo(ox - 7, 48);
      ctx.lineTo(ox + 7, 48);
      ctx.closePath();
      ctx.fill();
      // Unit ticks
      for (let t = -14; t <= 14; t++) {
        if (t === 0) continue;
        const tx = ox + t * 40;
        ctx.beginPath();
        ctx.moveTo(tx, oy - 5);
        ctx.lineTo(tx, oy + 5);
        ctx.stroke();
      }
      for (let t = -8; t <= 8; t++) {
        if (t === 0) continue;
        const ty = oy + t * 40;
        ctx.beginPath();
        ctx.moveTo(ox - 5, ty);
        ctx.lineTo(ox + 5, ty);
        ctx.stroke();
      }
      ctx.font = 'italic 600 18px Georgia, serif';
      ctx.fillText('O', ox - 20, oy + 22);
      ctx.fillText('x', STAGE_W - 42, oy + 24);
      ctx.fillText('y', ox + 14, 46);
      ctx.restore();
    }

    // 3. Background image if present
    if (slide.backgroundImage) {
      let cached = imageCacheRef.current.get(slide.backgroundImage);
      if (!cached) {
        const img = new Image();
        const entry = { img, ready: false };
        imageCacheRef.current.set(slide.backgroundImage, entry);
        img.onload = () => {
          entry.ready = true;
        };
        img.src = slide.backgroundImage;
        cached = entry;
      }
      if (cached.ready && cached.img.naturalWidth > 0 && cached.img.naturalHeight > 0) {
        const pad = 26;
        const availW = STAGE_W - pad * 2;
        const availH = STAGE_H - pad * 2;
        const scale = Math.min(availW / cached.img.naturalWidth, availH / cached.img.naturalHeight);
        const dw = cached.img.naturalWidth * scale;
        const dh = cached.img.naturalHeight * scale;
        ctx.drawImage(cached.img, (STAGE_W - dw) / 2, (STAGE_H - dh) / 2, dw, dh);
      }
    }

    // 4. Text & LaTeX items
    itemBoundsRef.current.clear();
    for (const item of slide.items) {
      const ix = (item.x / 100) * STAGE_W;
      const iy = (item.y / 100) * STAGE_H;
      const iw = (item.width / 100) * STAGE_W;
      const effectiveColor =
        isLight && item.color.toUpperCase() === '#F8FAFC'
          ? '#0F172A'
          : !isLight && item.color.toUpperCase() === '#0F172A'
            ? '#F8FAFC'
            : item.color;

      let itemH = item.fontSize * 1.8;
      if (item.kind === 'geometry' && item.geometry) {
        itemH = iw * (GEOMETRY_STAGE_H / GEOMETRY_STAGE_W);
        ctx.save();
        if (item.geometry.background !== 'transparent') {
          ctx.beginPath();
          ctx.roundRect(ix, iy, iw, itemH, 10);
          ctx.clip();
        }
        ctx.translate(ix, iy);
        ctx.scale(iw / GEOMETRY_STAGE_W, itemH / GEOMETRY_STAGE_H);
        renderGeometryDocument(ctx, item.geometry, {
          hideTitleBanner: true,
          isLightThemeOverride: isLight,
        });
        ctx.restore();
        if (item.geometry.background !== 'transparent') {
          ctx.save();
          ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.18)' : 'rgba(148, 163, 184, 0.28)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(ix, iy, iw, itemH, 10);
          ctx.stroke();
          ctx.restore();
        }
      } else if (item.kind === 'latex') {
        const metrics = renderLatexBoxOnCanvas(ctx, {
          latex: item.content,
          x: ix,
          y: iy,
          width: iw,
          height: item.fontSize * 1.8,
          fontSize: item.fontSize,
          color: effectiveColor,
        });
        itemH = Math.max(item.fontSize * 1.4, metrics.usedHeight + 14);
      } else {
        ctx.save();
        ctx.fillStyle = effectiveColor;
        ctx.font = `700 ${item.fontSize}px system-ui, -apple-system, sans-serif`;
        ctx.textBaseline = 'top';
        const lines = wrapCanvasTextLines(ctx, item.content, iw);
        const lineH = item.fontSize * 1.25;
        lines.forEach((ln, lineIdx) => {
          ctx.fillText(ln, ix, iy + lineIdx * lineH);
        });
        itemH = Math.max(lineH, lines.length * lineH);
        ctx.restore();
      }

      itemBoundsRef.current.set(item.id, {
        xPct: item.x,
        yPct: item.y,
        wPct: item.width,
        hPct: (itemH / STAGE_H) * 100,
      });

      // Show dashed bounding box only while NOT actively recording so output video stays clean
      if (currentRec === 'idle' && selId === item.id) {
        ctx.save();
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 2;
        ctx.setLineDash([7, 5]);
        ctx.strokeRect(ix - 8, iy - 6, iw + 16, itemH + 12);
        ctx.restore();
      }
    }

    // 5. Committed strokes + active in-progress stroke
    for (const stroke of slide.strokes) {
      drawTutorialStrokeOnStage(ctx, stroke);
    }
    if (draftStrokeRef.current) {
      drawTutorialStrokeOnStage(ctx, draftStrokeRef.current);
    }

    // 6. Live laser pointer trail (visible directly inside rendered video!)
    const now = performance.now();
    laserTrailRef.current = laserTrailRef.current.filter((p) => now - p.t < 650);
    if (laserTrailRef.current.length > 0) {
      ctx.save();
      const trail = laserTrailRef.current;
      for (let i = 1; i < trail.length; i++) {
        const age = (now - trail[i].t) / 650;
        const alpha = Math.max(0, 1 - age) * 0.72;
        ctx.strokeStyle = `rgba(244, 63, 94, ${alpha.toFixed(3)})`;
        ctx.lineWidth = Math.max(2, 10 * (1 - age));
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo((trail[i - 1].x / 100) * STAGE_W, (trail[i - 1].y / 100) * STAGE_H);
        ctx.lineTo((trail[i].x / 100) * STAGE_W, (trail[i].y / 100) * STAGE_H);
        ctx.stroke();
      }
      const head = trail[trail.length - 1];
      const hx = (head.x / 100) * STAGE_W;
      const hy = (head.y / 100) * STAGE_H;
      const grad = ctx.createRadialGradient(hx, hy, 2, hx, hy, 24);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      grad.addColorStop(0.28, 'rgba(244, 63, 94, 0.92)');
      grad.addColorStop(1, 'rgba(244, 63, 94, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(hx, hy, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 7. Subtle slide counter badge in bottom-right corner
    if (totalSlides > 1) {
      ctx.save();
      ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(15, 23, 42, 0.72)';
      ctx.beginPath();
      ctx.roundRect(STAGE_W - 118, STAGE_H - 42, 98, 28, 8);
      ctx.fill();
      ctx.fillStyle = isLight ? '#334155' : '#CBD5E1';
      ctx.font = '600 14px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`Diapo ${slideIdx + 1}/${totalSlides}`, STAGE_W - 69, STAGE_H - 28);
      ctx.restore();
    }
  }, []);

  // Continuous 30fps loop while recording or laser trail active; redraw immediately on edits
  useEffect(() => {
    let rafId = 0;
    let alive = true;
    const tick = () => {
      if (!alive) return;
      drawStageFrame();
      if (recState !== 'idle' || laserTrailRef.current.length > 0 || isPointerDownRef.current) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    drawStageFrame();
    if (recState !== 'idle') {
      rafId = window.requestAnimationFrame(tick);
    }
    return () => {
      alive = false;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [drawStageFrame, recState, currentSlide, selectedItemId]);

  const toStagePercent = (clientX: number, clientY: number): { x: number; y: number } => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 50, y: 50 };
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, ((clientX - rect.left) / Math.max(1, rect.width)) * 100));
    const y = Math.max(0, Math.min(100, ((clientY - rect.top) / Math.max(1, rect.height)) * 100));
    return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
  };

  const findItemAtPercent = (nx: number, ny: number): TutorialItem | null => {
    for (let i = currentSlide.items.length - 1; i >= 0; i--) {
      const it = currentSlide.items[i];
      const measured = itemBoundsRef.current.get(it.id);
      const bx = measured?.xPct ?? it.x;
      const by = measured?.yPct ?? it.y;
      const bw = measured?.wPct ?? it.width;
      const bh = measured?.hPct ?? Math.max(12, (it.fontSize / STAGE_H) * 180);
      if (nx >= bx - 2 && nx <= bx + bw + 2 && ny >= by - 2 && ny <= by + bh + 3) {
        return it;
      }
    }
    return null;
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    isPointerDownRef.current = true;
    const pt = toStagePercent(e.clientX, e.clientY);

    if (tool === 'select') {
      const hit = findItemAtPercent(pt.x, pt.y);
      setSelectedItemId(hit ? hit.id : null);
      if (hit) {
        pushHistoryForSlide(currentSlide);
        dragItemStateRef.current = {
          itemId: hit.id,
          startNx: pt.x,
          startNy: pt.y,
          origX: hit.x,
          origY: hit.y,
        };
      }
      return;
    }

    setSelectedItemId(null);

    if (tool === 'laser') {
      laserTrailRef.current.push({ x: pt.x, y: pt.y, t: performance.now() });
      drawStageFrame();
      return;
    }

    if (tool === 'eraser') {
      const hitIdx = [...currentSlide.strokes]
        .reverse()
        .findIndex((st) => hitTestTutorialStroke(st, pt.x, pt.y));
      if (hitIdx !== -1) {
        const actualIdx = currentSlide.strokes.length - 1 - hitIdx;
        updateCurrentSlide((sl) => ({
          ...sl,
          strokes: sl.strokes.filter((_, i) => i !== actualIdx),
        }));
      }
      return;
    }

    const strokeKind: TutorialStrokeKind = tool;
    draftStrokeRef.current = {
      id: `st-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      kind: strokeKind,
      points: [pt],
      color: strokeColor,
      width: strokeWidth,
    };
    drawStageFrame();
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toStagePercent(e.clientX, e.clientY);

    if (tool === 'laser' && (isPointerDownRef.current || e.buttons > 0)) {
      laserTrailRef.current.push({ x: pt.x, y: pt.y, t: performance.now() });
      drawStageFrame();
      return;
    }

    if (!isPointerDownRef.current) return;

    if (tool === 'select' && dragItemStateRef.current) {
      const drag = dragItemStateRef.current;
      const dx = pt.x - drag.startNx;
      const dy = pt.y - drag.startNy;
      const nextX = Math.max(0, Math.min(92, Math.round((drag.origX + dx) * 10) / 10));
      const nextY = Math.max(0, Math.min(94, Math.round((drag.origY + dy) * 10) / 10));
      updateCurrentSlide(
        (sl) => ({
          ...sl,
          items: sl.items.map((it) => (it.id === drag.itemId ? { ...it, x: nextX, y: nextY } : it)),
        }),
        false
      );
      return;
    }

    if (tool === 'eraser') {
      const remaining = currentSlide.strokes.filter((st) => !hitTestTutorialStroke(st, pt.x, pt.y));
      if (remaining.length !== currentSlide.strokes.length) {
        updateCurrentSlide((sl) => ({ ...sl, strokes: remaining }), false);
      }
      return;
    }

    if (draftStrokeRef.current) {
      const draft = draftStrokeRef.current;
      if (draft.kind === 'pen' || draft.kind === 'highlighter') {
        const last = draft.points[draft.points.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.35) {
          draft.points.push(pt);
        }
      } else {
        // Shape preview keeps start and end anchor
        draft.points = [draft.points[0], pt];
      }
      drawStageFrame();
    }
  };

  const handleStagePointerUp = () => {
    isPointerDownRef.current = false;
    dragItemStateRef.current = null;
    if (draftStrokeRef.current) {
      const committed = draftStrokeRef.current;
      draftStrokeRef.current = null;
      if (committed.points.length >= 1) {
        updateCurrentSlide((sl) => ({
          ...sl,
          strokes: [...sl.strokes, committed],
        }));
      }
    }
  };

  const handleStageDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = toStagePercent(e.clientX, e.clientY);
    const hit = findItemAtPercent(pt.x, pt.y);
    if (!hit) return;
    setSelectedItemId(hit.id);
    if (hit.kind === 'geometry' && hit.geometry) {
      setComposer(null);
      setGeometryModalState({
        mode: 'edit',
        itemId: hit.id,
        initialDoc: cloneGeometryDocument(hit.geometry),
      });
      return;
    }
    if (hit.kind === 'geometry') return;
    setComposer({
      mode: 'edit',
      kind: hit.kind,
      itemId: hit.id,
      content: hit.content,
      color: hit.color,
      fontSize: hit.fontSize,
      width: hit.width,
      initialInputTab: 'keyboard',
      autoStartDictation: false,
    });
  };

  // Ensure Web Audio mixer graph for recording + mic monitoring
  const ensureStudioAudioContext = useCallback((): {
    ctx: AudioContext;
    mixDest: MediaStreamAudioDestinationNode;
  } | null => {
    if (typeof window === 'undefined') return null;
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;

    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      const ctx = new Ctx({ latencyHint: 'interactive' });
      const mixDest = ctx.createMediaStreamDestination();
      // Gentle silent carrier keeps mixDest active even while mic is muted or toggled mid-recording
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      const osc = ctx.createOscillator();
      osc.frequency.value = 440;
      osc.connect(silentGain);
      silentGain.connect(mixDest);
      osc.start();
      audioCtxRef.current = ctx;
      mixDestRef.current = mixDest;
      micSilentHoldGainRef.current = silentGain;
    }

    if (audioCtxRef.current && mixDestRef.current) {
      return { ctx: audioCtxRef.current, mixDest: mixDestRef.current };
    }
    return null;
  }, []);

  const stopMicrophone = useCallback(() => {
    if (micWatchdogRef.current !== null) {
      window.clearTimeout(micWatchdogRef.current);
      micWatchdogRef.current = null;
    }
    if (micMeterRafRef.current !== null) {
      window.cancelAnimationFrame(micMeterRafRef.current);
      micMeterRafRef.current = null;
    }
    if (micSourceNodeRef.current) {
      try {
        micSourceNodeRef.current.disconnect();
      } catch {
        // ignore
      }
      micSourceNodeRef.current = null;
    }
    if (micAnalyserRef.current) {
      try {
        micAnalyserRef.current.disconnect();
      } catch {
        // ignore
      }
      micAnalyserRef.current = null;
    }
    if (micProcessorRef.current) {
      micProcessorRef.current.cleanup();
      micProcessorRef.current = null;
    }
    if (micRawStreamRef.current) {
      micRawStreamRef.current.getTracks().forEach((t) => t.stop());
      micRawStreamRef.current = null;
    }
    setMicActive(false);
    setMicLevel(0);
  }, []);

  const connectMicStreamToMix = useCallback(
    (stream: MediaStream, ctx: AudioContext, mixDest: MediaStreamAudioDestinationNode) => {
      if (micSourceNodeRef.current) {
        try {
          micSourceNodeRef.current.disconnect();
        } catch {
          // ignore
        }
      }
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      analyser.connect(mixDest);
      micSourceNodeRef.current = src;
      micAnalyserRef.current = analyser;

      const buf = new Uint8Array(analyser.fftSize);
      const updateMeter = () => {
        if (!micAnalyserRef.current) return;
        micAnalyserRef.current.getByteTimeDomainData(buf);
        let peak = 0;
        for (let i = 0; i < buf.length; i += 2) {
          const d = Math.abs(buf[i] - 128);
          if (d > peak) peak = d;
        }
        setMicLevel(Math.min(100, Math.round((peak / 64) * 100)));
        micMeterRafRef.current = window.requestAnimationFrame(updateMeter);
      };
      if (micMeterRafRef.current !== null) window.cancelAnimationFrame(micMeterRafRef.current);
      micMeterRafRef.current = window.requestAnimationFrame(updateMeter);
    },
    []
  );

  const handleToggleMic = useCallback(async () => {
    if (togglingMicRef.current) return;
    togglingMicRef.current = true;
    setMicError(null);
    try {
      if (micActive) {
        stopMicrophone();
        return;
      }
      const studioAudio = ensureStudioAudioContext();
      if (!studioAudio) {
        setMicError('Audio Web non pris en charge par ce navigateur.');
        return;
      }
      if (studioAudio.ctx.state === 'suspended') {
        void studioAudio.ctx.resume().catch(() => {});
      }

      const rawStream = await acquirePodcastMicrophone();
      micRawStreamRef.current = rawStream;

      const processor = createPodcastAudioProcessor(rawStream, {
        audioContext: studioAudio.ctx,
      });
      micProcessorRef.current = processor;

      if (processor.audioContext?.state === 'suspended') {
        await processor.audioContext.resume().catch(() => {});
      }

      const canUseProcessed =
        !processor.usingRawFallback &&
        Boolean(processor.outputTrack) &&
        processor.outputTrack?.readyState === 'live' &&
        processor.audioContext?.state === 'running';

      const chosenStream = canUseProcessed ? processor.outputStream : rawStream;
      connectMicStreamToMix(chosenStream, studioAudio.ctx, studioAudio.mixDest);
      setMicActive(true);

      if (canUseProcessed) {
        micWatchdogRef.current = window.setTimeout(() => {
          micWatchdogRef.current = null;
          const pTrack = processor.outputStream.getAudioTracks()[0];
          const rawTrack = rawStream.getAudioTracks()[0];
          if (
            rawTrack &&
            rawTrack.readyState === 'live' &&
            (processor.audioContext?.state !== 'running' || !pTrack || pTrack.readyState !== 'live')
          ) {
            connectMicStreamToMix(rawStream, studioAudio.ctx, studioAudio.mixDest);
          }
        }, 600);
      }
    } catch (err) {
      const name = (err as { name?: string } | null)?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setMicError('Autorisation micro refusée.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setMicError('Aucun micro détecté.');
      } else {
        setMicError('Impossible d’activer le microphone.');
      }
    } finally {
      togglingMicRef.current = false;
    }
  }, [connectMicStreamToMix, ensureStudioAudioContext, micActive, stopMicrophone]);

  const stopRecTimer = () => {
    if (recTimerRef.current !== null) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
  };

  const handleStartRecording = async () => {
    if (typeof MediaRecorder === 'undefined') {
      setRecError('Enregistrement vidéo non supporté sur ce navigateur.');
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas || typeof canvas.captureStream !== 'function') {
      setRecError('Capture canvas indisponible sur cet appareil.');
      return;
    }
    setRecError(null);
    if (recordedPreview) {
      URL.revokeObjectURL(recordedPreview.url);
      setRecordedPreview(null);
    }

    const studioAudio = ensureStudioAudioContext();
    if (studioAudio && studioAudio.ctx.state === 'suspended') {
      await studioAudio.ctx.resume().catch(() => {});
    }

    drawStageFrame();
    const videoStream = canvas.captureStream(30);
    canvasStreamRef.current = videoStream;

    const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
    if (studioAudio) {
      tracks.push(...studioAudio.mixDest.stream.getAudioTracks());
    }

    const combined = new MediaStream(tracks);
    const { mimeType, ext } = pickTutorialVideoMime();
    recExtRef.current = ext;
    recMimeRef.current = mimeType || 'video/webm';

    let recorder: MediaRecorder;
    try {
      recorder = mimeType
        ? new MediaRecorder(combined, {
            mimeType,
            videoBitsPerSecond: 3_200_000,
            audioBitsPerSecond: 128_000,
          })
        : new MediaRecorder(combined, { videoBitsPerSecond: 3_200_000 });
    } catch {
      recorder = mimeType ? new MediaRecorder(combined, { mimeType }) : new MediaRecorder(combined);
    }

    recorderChunksRef.current = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        recorderChunksRef.current.push(ev.data);
      }
    };
    recorder.onstop = () => {
      stopRecTimer();
      const chunks = recorderChunksRef.current;
      recorderChunksRef.current = [];
      if (canvasStreamRef.current) {
        canvasStreamRef.current.getTracks().forEach((t) => t.stop());
        canvasStreamRef.current = null;
      }
      const duration = recDurationSnapshotRef.current;
      setRecState('idle');
      setRecSec(0);
      if (chunks.length > 0) {
        const blob = new Blob(chunks, { type: recorder.mimeType || recMimeRef.current });
        const url = URL.createObjectURL(blob);
        const safeTitle = (project.title || 'tuto-sapiens')
          .toLowerCase()
          .replace(/[^a-z0-9]+/gi, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 40);
        const fileName = `${safeTitle || 'tuto-sapiens'}.${recExtRef.current}`;
        setRecordedPreview({ url, blob, ext: recExtRef.current, fileName, durationSec: duration });
      }
    };

    recorderRef.current = recorder;
    recDurationSnapshotRef.current = 0;
    setRecSec(0);
    recorder.start(800);
    setRecState('recording');
    stopRecTimer();
    recTimerRef.current = window.setInterval(() => {
      recDurationSnapshotRef.current += 1;
      setRecSec((s) => s + 1);
    }, 1000);
  };

  const handlePauseOrResumeRec = () => {
    const r = recorderRef.current;
    if (!r) return;
    if (r.state === 'recording') {
      r.pause();
      stopRecTimer();
      setRecState('paused');
    } else if (r.state === 'paused') {
      r.resume();
      setRecState('recording');
      recTimerRef.current = window.setInterval(() => {
        recDurationSnapshotRef.current += 1;
        setRecSec((s) => s + 1);
      }, 1000);
    }
  };

  const handleStopRecording = () => {
    const r = recorderRef.current;
    if (r && r.state !== 'inactive') {
      r.stop();
    }
  };

  const triggerDownloadPreview = () => {
    if (!recordedPreview) return;
    const a = document.createElement('a');
    a.href = recordedPreview.url;
    a.download = recordedPreview.fileName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => document.body.removeChild(a), 800);
  };

  // Keyboard shortcuts (Ctrl+Z Undo, Ctrl+Y Redo, Delete selected item)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedItemId) {
        e.preventDefault();
        updateCurrentSlide((sl) => ({
          ...sl,
          items: sl.items.filter((it) => it.id !== selectedItemId),
        }));
        setSelectedItemId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleRedo, handleUndo, selectedItemId, updateCurrentSlide]);

  // Cleanup resources on unmount
  useEffect(() => {
    return () => {
      stopRecTimer();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopMicrophone();
      if (canvasStreamRef.current) {
        canvasStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [stopMicrophone]);

  const handleSlideImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file);
      updateCurrentSlide((sl) => ({ ...sl, backgroundImage: dataUrl }));
    } catch {
      setRecError("Impossible de charger l'image locale.");
    }
  };

  const handlePdfPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPdfFile(file);
    setPdfPickerOpen(true);
  };

  const handleConfirmPdfPages = (pages: RenderedPdfBoardPage[], append: boolean) => {
    setPdfPickerOpen(false);
    setPdfFile(null);
    if (pages.length === 0) return;
    const newSlides: TutorialSlide[] = pages.map((pg, idx) => ({
      id: `sl-pdf-${Date.now().toString(36)}-${idx}`,
      title: pg.title || `Page ${pg.pageNumber}`,
      theme: currentSlide.theme,
      grid: 'none',
      backgroundImage: pg.imageData,
      strokes: [],
      items: [],
    }));
    setProject((prev) => {
      const nextSlides = append ? [...prev.slides, ...newSlides] : newSlides;
      return { ...prev, slides: nextSlides, updatedAt: Date.now() };
    });
    if (!append) {
      setActiveSlideIdx(0);
    } else {
      setActiveSlideIdx(project.slides.length);
    }
  };

  const handleComposerSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!composer) return;
    const raw = composer.content.trim();
    if (!raw) {
      setComposer(null);
      return;
    }
    const content = composer.kind === 'latex' ? normalizeMathLatex(raw) : raw;
    if (composer.mode === 'add') {
      const id = `it-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const offset = (currentSlide.items.length % 5) * 8;
      const newItem: TutorialItem = {
        id,
        kind: composer.kind,
        content,
        x: 8,
        y: Math.min(72, 14 + offset),
        width: composer.width,
        color: composer.color,
        fontSize: composer.fontSize,
      };
      updateCurrentSlide((sl) => ({ ...sl, items: [...sl.items, newItem] }));
      setSelectedItemId(id);
      setTool('select');
    } else if (composer.itemId) {
      const targetId = composer.itemId;
      updateCurrentSlide((sl) => ({
        ...sl,
        items: sl.items.map((it) =>
          it.id === targetId
            ? {
                ...it,
                content,
                color: composer.color,
                fontSize: composer.fontSize,
                width: composer.width,
              }
            : it
        ),
      }));
    }
    setComposer(null);
  };

  const selectedItem = currentSlide.items.find((it) => it.id === selectedItemId) ?? null;

  const toolButtons: Array<{ id: StudioTool; label: string; icon: React.ReactNode }> = [
    { id: 'select', label: 'Déplacer', icon: <MousePointer className="w-4 h-4" /> },
    { id: 'laser', label: 'Laser', icon: <Crosshair className="w-4 h-4 text-[#FB7185]" /> },
    { id: 'pen', label: 'Crayon', icon: <PenTool className="w-4 h-4" /> },
    { id: 'highlighter', label: 'Surligner', icon: <Highlighter className="w-4 h-4" /> },
    { id: 'circle', label: 'Cercle', icon: <Circle className="w-4 h-4" /> },
    { id: 'rect', label: 'Rectangle', icon: <Square className="w-4 h-4" /> },
    { id: 'triangle', label: 'Triangle', icon: <Triangle className="w-4 h-4" /> },
    { id: 'right-angle', label: 'Angle droit', icon: <CornerDownRight className="w-4 h-4" /> },
    { id: 'arrow', label: 'Flèche', icon: <ArrowUpRight className="w-4 h-4" /> },
    { id: 'line', label: 'Segment', icon: <Minus className="w-4 h-4" /> },
    {
      id: 'dashed',
      label: 'Pointillés',
      icon: <Minus className="w-4 h-4 stroke-[2] opacity-75" style={{ strokeDasharray: '3 3' }} />,
    },
    { id: 'eraser', label: 'Gomme', icon: <Eraser className="w-4 h-4" /> },
  ];

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 w-full">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleSlideImageUpload}
      />
      <input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={handlePdfPick}
      />

      {/* Top Studio Header Bar */}
      <div className="rounded-2xl bg-[#131C31] border border-[#26334D] px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Retour</span>
          </button>

          <input
            type="text"
            maxLength={64}
            value={project.title}
            onChange={(e) =>
              setProject((prev) => ({ ...prev, title: e.target.value, updatedAt: Date.now() }))
            }
            aria-label="Titre du tutoriel"
            placeholder="Titre du tutoriel vidéo"
            className="min-w-[140px] flex-1 max-w-xs px-3 py-1.5 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm font-bold text-[#F8FAFC]"
          />

          <button
            type="button"
            onClick={() => void handleManualSave()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] shrink-0 cursor-pointer"
            title="Sauvegarder localement (hors ligne)"
          >
            {saveNotice ? (
              <Check className="w-3.5 h-3.5 text-[#34D399]" />
            ) : (
              <Save className="w-3.5 h-3.5 text-[#38BDF8]" />
            )}
            <span className="hidden md:inline">{saveNotice || 'Enregistrer'}</span>
          </button>

          <button
            type="button"
            onClick={() => setProjectsOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] shrink-0 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#FBBF24]" />
            <span className="hidden md:inline">Projets ({savedProjects.length})</span>
            <span className="md:hidden font-mono tabular-nums">{savedProjects.length}</span>
          </button>

          {!isOnline && (
            <span className="hidden xl:inline text-[11px] font-medium text-[#34D399] whitespace-nowrap">
              Studio 100% hors connexion prêt
            </span>
          )}
        </div>

        {/* Mic + Video Capture Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleToggleMic()}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
              micActive
                ? 'bg-[#064E3B] border-[#34D399] text-[#A7F3D0]'
                : 'bg-[#0B1120] hover:bg-[#1E293B] border-[#334155] text-[#CBD5E1]'
            }`}
            title={micActive ? 'Couper le microphone' : 'Activer le microphone (filtre voix studio)'}
          >
            {micActive ? (
              <Mic className="w-3.5 h-3.5 text-[#34D399]" />
            ) : (
              <MicOff className="w-3.5 h-3.5 text-[#94A3B8]" />
            )}
            <span>{micActive ? 'Micro ON' : 'Micro OFF'}</span>
            {micActive && (
              <span className="w-8 h-1.5 rounded-full bg-[#022C22] overflow-hidden inline-block">
                <span
                  className="block h-full bg-[#34D399] transition-all duration-75"
                  style={{ width: `${Math.max(10, micLevel)}%` }}
                />
              </span>
            )}
          </button>

          {recState === 'idle' ? (
            <button
              type="button"
              onClick={() => void handleStartRecording()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs sm:text-sm font-bold shadow cursor-pointer"
            >
              <Video className="w-4 h-4" />
              <span>Enregistrer le tuto</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5 p-1 rounded-xl bg-[#0B1120] border border-[#DC2626]/70">
              <span className="px-2 font-mono text-xs font-bold text-[#FCA5A5] tabular-nums">
                {recState === 'paused' ? 'PAUSE' : 'REC'} {formatRecClock(recSec)}
              </span>
              <button
                type="button"
                onClick={handlePauseOrResumeRec}
                className="p-1.5 rounded-lg bg-[#1E293B] hover:bg-[#334155] text-[#F8FAFC] cursor-pointer"
                title={recState === 'paused' ? 'Reprendre' : 'Mettre en pause'}
              >
                {recState === 'paused' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={handleStopRecording}
                className="px-2.5 py-1 rounded-lg bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-bold cursor-pointer"
              >
                Terminer
              </button>
            </div>
          )}
        </div>
      </div>

      {(micError || recError) && (
        <div
          role="alert"
          className="px-3 py-2 rounded-xl bg-[#450A0A]/80 border border-[#DC2626]/60 text-xs text-[#FECACA] flex items-center justify-between gap-2 shrink-0"
        >
          <span>{micError || recError}</span>
          <button
            type="button"
            onClick={() => {
              setMicError(null);
              setRecError(null);
            }}
            className="text-[#FCA5A5] hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Compact Tool & Content Ribbon */}
      <div className="rounded-2xl bg-[#131C31] border border-[#26334D] px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Drawing tools */}
        <div className="flex flex-wrap items-center gap-1">
          {toolButtons.map((t) => {
            const active = tool === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTool(t.id)}
                title={t.label}
                className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0284C7] text-white shadow-sm'
                    : 'bg-[#0B1120] text-[#CBD5E1] hover:bg-[#1E293B]'
                }`}
              >
                {t.icon}
                <span className="hidden lg:inline">{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Color & Width */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-[#0B1120] border border-[#26334D] rounded-lg p-1">
            {STROKE_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => setStrokeColor(c.hex)}
                aria-label={`Couleur ${c.label}`}
                title={c.label}
                className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
                  strokeColor === c.hex
                    ? 'scale-110 border-white ring-2 ring-[#38BDF8]/60'
                    : 'border-[#475569]'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>

          <div className="flex items-center gap-0.5 bg-[#0B1120] border border-[#26334D] rounded-lg p-0.5">
            {[
              { w: 2.5, label: 'Fin' },
              { w: 4, label: 'Moy.' },
              { w: 7.5, label: 'Épais' },
            ].map((sz) => (
              <button
                key={sz.w}
                type="button"
                onClick={() => setStrokeWidth(sz.w)}
                className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                  strokeWidth === sz.w ? 'bg-[#1E293B] text-white' : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                {sz.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={!canUndo}
              onClick={handleUndo}
              title="Annuler (Ctrl+Z)"
              className="p-1.5 rounded-lg bg-[#0B1120] border border-[#334155] text-[#CBD5E1] hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={handleRedo}
              title="Rétablir (Ctrl+Y)"
              className="p-1.5 rounded-lg bg-[#0B1120] border border-[#334155] text-[#CBD5E1] hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={currentSlide.strokes.length === 0}
              onClick={() => updateCurrentSlide((sl) => ({ ...sl, strokes: [] }))}
              title="Effacer les tracés de cette diapo"
              className="px-2 py-1.5 rounded-lg bg-[#0B1120] border border-[#334155] text-[#FCA5A5] hover:bg-[#450A0A]/50 disabled:opacity-35 text-xs font-semibold cursor-pointer"
            >
              Effacer tracés
            </button>
          </div>
        </div>

        {/* Add Elements & Slide Style */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setComposer({
                mode: 'add',
                kind: 'latex',
                content: '',
                color: currentSlide.theme === 'light' ? '#0F172A' : '#38BDF8',
                fontSize: 44,
                width: 82,
                initialInputTab: 'keyboard',
                autoStartDictation: false,
              })
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#4C1D95]/65 hover:bg-[#6D28D9] border border-[#A78BFA]/50 text-xs font-bold text-[#EDE9FE] cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>+ LaTeX</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setComposer({
                mode: 'add',
                kind: 'latex',
                content: '',
                color: currentSlide.theme === 'light' ? '#0F172A' : '#38BDF8',
                fontSize: 44,
                width: 82,
                initialInputTab: 'handwriting',
                autoStartDictation: false,
              })
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#5B21B6]/70 hover:bg-[#7C3AED] border border-[#C4B5FD]/50 text-xs font-bold text-white cursor-pointer"
            title="Écrire une formule mathématique au doigt ou au stylet"
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>Tactile</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setComposer({
                mode: 'add',
                kind: 'latex',
                content: '',
                color: currentSlide.theme === 'light' ? '#0F172A' : '#34D399',
                fontSize: 40,
                width: 84,
                initialInputTab: 'keyboard',
                autoStartDictation: true,
              })
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#064E3B]/75 hover:bg-[#059669] border border-[#34D399]/55 text-xs font-bold text-[#D1FAE5] cursor-pointer"
            title="Micro spécial pour dicter une formule LaTeX ou du texte"
          >
            <Mic className="w-3.5 h-3.5" />
            <span>Dictée</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setComposer({
                mode: 'add',
                kind: 'text',
                content: '',
                color: currentSlide.theme === 'light' ? '#0F172A' : '#F8FAFC',
                fontSize: 36,
                width: 82,
                initialInputTab: 'keyboard',
                autoStartDictation: false,
              })
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0C4A6E]/65 hover:bg-[#0284C7] border border-[#38BDF8]/45 text-xs font-bold text-[#E0F2FE] cursor-pointer"
          >
            <Type className="w-3.5 h-3.5" />
            <span>+ Texte</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setComposer(null);
              const defaultBg = currentSlide.grid === 'none' ? 'grid' : 'transparent';
              setGeometryModalState({
                mode: 'add',
                initialDoc: GEOMETRY_PRESETS[0].build(defaultBg),
              });
            }}
            title="Ouvrir l'atelier géométrie (triangles, cercles, codages, repères, médiatrices) — 100% hors connexion"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0F766E]/75 hover:bg-[#0D9488] border border-[#2DD4BF]/50 text-xs font-bold text-[#CCFBF1] cursor-pointer"
          >
            <Shapes className="w-3.5 h-3.5" />
            <span>+ Géométrie</span>
          </button>
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
          >
            <ImagePlus className="w-3.5 h-3.5 text-[#34D399]" />
            <span>Image</span>
          </button>
          <button
            type="button"
            onClick={() => pdfInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-[#FBBF24]" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* Main 16:9 Stage + Quick Side Inspector / Composer */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2.5 overflow-hidden">
        <div className="flex-1 min-h-0 flex items-center justify-center rounded-2xl bg-[#060B18] border border-[#1E293B] p-2 relative overflow-hidden">
          <canvas
            ref={canvasRef}
            width={STAGE_W}
            height={STAGE_H}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={handleStagePointerUp}
            onDoubleClick={handleStageDoubleClick}
            className="max-w-full max-h-full aspect-video rounded-xl border border-[#26334D] shadow-2xl touch-none select-none"
            style={{
              cursor:
                tool === 'select'
                  ? 'move'
                  : tool === 'eraser'
                    ? 'cell'
                    : tool === 'laser'
                      ? 'crosshair'
                      : 'crosshair',
            }}
          />
        </div>

        {/* Contextual Slide Style / Selected Block / LaTeX & Dictation Composer Side Panel */}
        <aside
          className={`w-full shrink-0 rounded-2xl bg-[#131C31] border border-[#26334D] p-3 flex flex-col gap-3 overflow-y-auto ${
            composer ? 'lg:w-[340px] xl:w-[370px]' : 'lg:w-72'
          }`}
        >
          {composer ? (
            <TutorialComposerPanel
              draft={composer}
              isOnline={isOnline}
              trainerAuthToken={trainerAuthToken}
              strokeColors={STROKE_COLORS}
              quickMathSnippets={QUICK_MATH_SNIPPETS}
              onChange={(updater) =>
                setComposer((prev) => (prev ? updater(prev) : null))
              }
              onSubmit={handleComposerSave}
              onClose={() => setComposer(null)}
            />
          ) : selectedItem ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#38BDF8]">
                  Élément sélectionné (
                  {selectedItem.kind === 'geometry'
                    ? 'Géométrie'
                    : selectedItem.kind === 'latex'
                      ? 'LaTeX'
                      : 'Texte'}
                  )
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedItemId(null)}
                  className="p-1 text-[#94A3B8] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-xs text-[#CBD5E1] bg-[#0B1120] border border-[#26334D] rounded-lg p-2 break-words">
                {selectedItem.kind === 'geometry'
                  ? selectedItem.geometry?.title || selectedItem.content || 'Figure géométrique'
                  : selectedItem.content}
              </p>

              {selectedItem.kind === 'geometry' ? (
                <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-2 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#CBD5E1] font-semibold">Largeur figure</span>
                    <span className="font-mono text-[#2DD4BF] font-bold tabular-nums">
                      {Math.round(selectedItem.width)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={28}
                    max={96}
                    step={2}
                    value={selectedItem.width}
                    onChange={(e) => {
                      const nextW = Number(e.target.value);
                      updateCurrentSlide(
                        (sl) => ({
                          ...sl,
                          items: sl.items.map((it) =>
                            it.id === selectedItem.id ? { ...it, width: nextW } : it
                          ),
                        }),
                        false
                      );
                    }}
                    className="w-full accent-[#2DD4BF]"
                  />
                </div>
              ) : (
                <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-2 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#CBD5E1] font-semibold">Taille police</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          updateCurrentSlide(
                            (sl) => ({
                              ...sl,
                              items: sl.items.map((it) =>
                                it.id === selectedItem.id
                                  ? { ...it, fontSize: Math.max(16, it.fontSize - 6) }
                                  : it
                              ),
                            }),
                            false
                          )
                        }
                        className="p-1 rounded bg-[#131C31] border border-[#334155] text-[#CBD5E1] cursor-pointer"
                        aria-label="Réduire la taille"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="font-mono text-[#38BDF8] font-bold w-12 text-center tabular-nums">
                        {selectedItem.fontSize}px
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateCurrentSlide(
                            (sl) => ({
                              ...sl,
                              items: sl.items.map((it) =>
                                it.id === selectedItem.id
                                  ? { ...it, fontSize: Math.min(160, it.fontSize + 6) }
                                  : it
                              ),
                            }),
                            false
                          )
                        }
                        className="p-1 rounded bg-[#131C31] border border-[#334155] text-[#CBD5E1] cursor-pointer"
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
                    value={selectedItem.fontSize}
                    onChange={(e) => {
                      const nextSz = Number(e.target.value);
                      updateCurrentSlide(
                        (sl) => ({
                          ...sl,
                          items: sl.items.map((it) =>
                            it.id === selectedItem.id ? { ...it, fontSize: nextSz } : it
                          ),
                        }),
                        false
                      );
                    }}
                    className="w-full accent-[#38BDF8]"
                  />
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (selectedItem.kind === 'geometry' && selectedItem.geometry) {
                      setGeometryModalState({
                        mode: 'edit',
                        itemId: selectedItem.id,
                        initialDoc: cloneGeometryDocument(selectedItem.geometry),
                      });
                    } else if (selectedItem.kind !== 'geometry') {
                      setComposer({
                        mode: 'edit',
                        kind: selectedItem.kind,
                        itemId: selectedItem.id,
                        content: selectedItem.content,
                        color: selectedItem.color,
                        fontSize: selectedItem.fontSize,
                        width: selectedItem.width,
                        initialInputTab: 'keyboard',
                        autoStartDictation: false,
                      });
                    }
                  }}
                  className="flex-1 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-xs font-semibold cursor-pointer"
                >
                  {selectedItem.kind === 'geometry' ? 'Éditer la figure' : 'Modifier / Dicter'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateCurrentSlide((sl) => ({
                      ...sl,
                      items: sl.items.filter((it) => it.id !== selectedItem.id),
                    }));
                    setSelectedItemId(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#7F1D1D]/70 hover:bg-[#991B1B] text-[#FECACA] text-xs font-semibold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-[11px] text-[#94A3B8]">
                Glissez l&apos;élément directement sur le tableau ou double-cliquez pour l&apos;éditer.
              </p>
            </div>
          ) : null}

          {/* Slide Style Controls */}
          <div className="space-y-2 border-t border-[#1E293B] pt-2 first:border-t-0 first:pt-0">
            <div className="text-xs font-bold text-[#CBD5E1]">Fond du tableau</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'slate', label: 'Nuit' },
                  { id: 'chalk-green', label: 'Craie' },
                  { id: 'light', label: 'Blanc' },
                ] as Array<{ id: TutorialBoardTheme; label: string }>
              ).map((th) => (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => updateCurrentSlide((sl) => ({ ...sl, theme: th.id }), false)}
                  className={`py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    currentSlide.theme === th.id
                      ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                      : 'bg-[#0B1120] border-[#334155] text-[#CBD5E1]'
                  }`}
                >
                  {th.label}
                </button>
              ))}
            </div>

            <div className="text-xs font-bold text-[#CBD5E1] pt-1">Quadrillage &amp; repères</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'none', label: 'Uni', icon: null },
                  { id: 'grid', label: 'Carreaux', icon: <Grid className="w-3 h-3" /> },
                  { id: 'lined', label: 'Lignes', icon: <AlignJustify className="w-3 h-3" /> },
                  { id: 'axes', label: 'Repère O,x,y', icon: <Crosshair className="w-3 h-3" /> },
                ] as Array<{ id: TutorialGridType; label: string; icon: React.ReactNode }>
              ).map((gr) => (
                <button
                  key={gr.id}
                  type="button"
                  onClick={() => updateCurrentSlide((sl) => ({ ...sl, grid: gr.id }), false)}
                  className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                    currentSlide.grid === gr.id
                      ? 'bg-[#059669] border-[#34D399] text-white'
                      : 'bg-[#0B1120] border-[#334155] text-[#CBD5E1]'
                  }`}
                >
                  {gr.icon}
                  <span>{gr.label}</span>
                </button>
              ))}
            </div>

            {currentSlide.backgroundImage && (
              <button
                type="button"
                onClick={() => updateCurrentSlide((sl) => ({ ...sl, backgroundImage: null }))}
                className="w-full py-1.5 rounded-lg bg-[#0B1120] border border-[#334155] hover:border-[#F43F5E] text-xs font-semibold text-[#FCA5A5] cursor-pointer"
              >
                Retirer l&apos;image de fond
              </button>
            )}
          </div>

          <div className="mt-auto text-[11px] text-[#94A3B8] leading-relaxed border-t border-[#1E293B] pt-2">
            Astuce : passez d&apos;une diapo à l&apos;autre pendant l&apos;enregistrement, puis exportez votre vidéo localement sans connexion.
          </div>
        </aside>
      </div>

      {/* Bottom Slide Deck Strip */}
      <div className="rounded-2xl bg-[#131C31] border border-[#26334D] px-3 py-2 flex items-center gap-2 overflow-x-auto shrink-0">
        {project.slides.map((sl, idx) => {
          const active = idx === safeSlideIdx;
          return (
            <div
              key={sl.id}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border shrink-0 transition-colors ${
                active
                  ? 'bg-[#0C4A6E]/70 border-[#38BDF8] text-white'
                  : 'bg-[#0B1120] border-[#26334D] text-[#CBD5E1] hover:border-[#475569]'
              }`}
            >
              {renamingSlideIdx === idx ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const clean = renameSlideDraft.trim() || `Diapo ${idx + 1}`;
                    setProject((prev) => {
                      const next = prev.slides.slice();
                      next[idx] = { ...next[idx], title: clean };
                      return { ...prev, slides: next };
                    });
                    setRenamingSlideIdx(null);
                  }}
                >
                  <input
                    type="text"
                    autoFocus
                    maxLength={28}
                    value={renameSlideDraft}
                    onBlur={() => setRenamingSlideIdx(null)}
                    onChange={(e) => setRenameSlideDraft(e.target.value)}
                    className="w-24 px-1.5 py-0.5 rounded bg-[#0B1120] border border-[#38BDF8] text-xs text-white outline-none"
                  />
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setActiveSlideIdx(idx);
                    setSelectedItemId(null);
                  }}
                  onDoubleClick={() => {
                    setRenamingSlideIdx(idx);
                    setRenameSlideDraft(sl.title);
                  }}
                  className="text-xs font-semibold whitespace-nowrap cursor-pointer"
                  title="Cliquer pour ouvrir · Double-cliquer pour renommer"
                >
                  {idx + 1}. {sl.title}
                </button>
              )}

              {project.slides.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setProject((prev) => {
                      const filtered = prev.slides.filter((_, i) => i !== idx);
                      return { ...prev, slides: filtered };
                    });
                    if (activeSlideIdx >= project.slides.length - 1) {
                      setActiveSlideIdx(Math.max(0, project.slides.length - 2));
                    }
                  }}
                  aria-label={`Supprimer ${sl.title}`}
                  className="p-0.5 rounded text-[#94A3B8] hover:text-[#FCA5A5] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => {
            const nextSl = createBlankSlide(
              project.slides.length + 1,
              currentSlide.theme,
              currentSlide.grid
            );
            setProject((prev) => ({
              ...prev,
              slides: [...prev.slides, nextSl],
              updatedAt: Date.now(),
            }));
            setActiveSlideIdx(project.slides.length);
            setSelectedItemId(null);
          }}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-xs font-bold shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nouvelle diapo</span>
        </button>

        <button
          type="button"
          onClick={() => {
            const dup: TutorialSlide = {
              ...currentSlide,
              id: `sl-dup-${Date.now().toString(36)}`,
              title: `${currentSlide.title} (suite)`,
              strokes: currentSlide.strokes.map((s) => ({ ...s, points: [...s.points] })),
              items: currentSlide.items.map((it) => ({
                ...it,
                geometry: it.geometry ? cloneGeometryDocument(it.geometry) : undefined,
              })),
            };
            setProject((prev) => {
              const next = prev.slides.slice();
              next.splice(safeSlideIdx + 1, 0, dup);
              return { ...prev, slides: next, updatedAt: Date.now() };
            });
            setActiveSlideIdx(safeSlideIdx + 1);
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] shrink-0 cursor-pointer"
          title="Dupliquer cette diapo pour expliquer l'étape suivante"
        >
          <Copy className="w-3.5 h-3.5" />
          <span>Dupliquer</span>
        </button>
      </div>

      {/* Post-Recording Video Preview Modal */}
      {recordedPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Aperçu du tutoriel vidéo"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-3xl rounded-2xl bg-[#131C31] border border-[#334155] p-4 sm:p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-display font-bold text-[#F8FAFC]">
                  Tutoriel vidéo prêt ({formatRecClock(recordedPreview.durationSec)})
                </h2>
                <p className="text-xs text-[#94A3B8]">
                  Fichier : {recordedPreview.fileName} · {(recordedPreview.blob.size / (1024 * 1024)).toFixed(1)} Mo
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(recordedPreview.url);
                  setRecordedPreview(null);
                }}
                className="p-1.5 rounded-lg bg-[#0B1120] text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <video
              controls
              autoPlay
              playsInline
              src={recordedPreview.url}
              className="w-full max-h-[60vh] rounded-xl bg-black border border-[#26334D]"
            />

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(recordedPreview.url);
                  setRecordedPreview(null);
                }}
                className="px-4 py-2 rounded-xl bg-[#0B1120] border border-[#334155] text-xs sm:text-sm font-semibold text-[#CBD5E1] cursor-pointer"
              >
                Fermer
              </button>
              <button
                type="button"
                onClick={triggerDownloadPreview}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#10B981] text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Télécharger la vidéo</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Offline Projects Library Drawer/Modal */}
      {projectsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mes tutoriels enregistrés hors ligne"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xl max-h-[85vh] flex flex-col rounded-2xl bg-[#131C31] border border-[#334155] p-4 sm:p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-display font-bold text-[#F8FAFC]">
                Projets tutoriels hors ligne ({savedProjects.length})
              </h2>
              <button
                type="button"
                onClick={() => setProjectsOpen(false)}
                className="p-1.5 rounded-lg bg-[#0B1120] text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                const fresh = createDefaultTutorialProject(authorName);
                setProject(fresh);
                setActiveSlideIdx(0);
                setProjectsOpen(false);
              }}
              className="w-full py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nouveau tutoriel vierge</span>
            </button>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {savedProjects.length === 0 ? (
                <p className="text-xs text-[#94A3B8] text-center py-6">
                  Aucun projet sauvegardé pour l&apos;instant.
                </p>
              ) : (
                savedProjects.map((pr) => (
                  <div
                    key={pr.id}
                    className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${
                      pr.id === project.id
                        ? 'bg-[#0C4A6E]/45 border-[#38BDF8]'
                        : 'bg-[#0B1120] border-[#26334D]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setProject(pr);
                        setActiveSlideIdx(0);
                        setProjectsOpen(false);
                      }}
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <div className="text-xs sm:text-sm font-bold text-[#F8FAFC] truncate">
                        {pr.title || 'Sans titre'}
                      </div>
                      <div className="text-[11px] text-[#94A3B8]">
                        {pr.slides.length} diapo{pr.slides.length > 1 ? 's' : ''} · Modifié le{' '}
                        {new Date(pr.updatedAt).toLocaleDateString('fr-FR')}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteTutorialProject(pr.id);
                        setSavedProjects((prev) => prev.filter((item) => item.id !== pr.id));
                      }}
                      aria-label={`Supprimer ${pr.title}`}
                      className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#FCA5A5] hover:bg-[#450A0A]/50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {pdfPickerOpen && (
        <Suspense fallback={null}>
          <PdfPagePickerModal
            open={pdfPickerOpen}
            file={pdfFile}
            baseTitle={project.title || 'Page PDF'}
            existingBoardPageCount={project.slides.length}
            defaultAppend={true}
            onClose={() => {
              setPdfPickerOpen(false);
              setPdfFile(null);
            }}
            onConfirmPages={handleConfirmPdfPages}
          />
        </Suspense>
      )}

      {geometryModalState && (
        <GeometryStudioModal
          open={true}
          initialDocument={geometryModalState.initialDoc}
          confirmLabel={
            geometryModalState.mode === 'edit' ? 'Mettre à jour la figure' : 'Placer sur la diapo'
          }
          allowTransparentBackground={true}
          onClose={() => setGeometryModalState(null)}
          onConfirm={(doc) => {
            const cloned = cloneGeometryDocument(doc);
            if (geometryModalState.mode === 'add') {
              const id = `it-geo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
              const newItem: TutorialItem = {
                id,
                kind: 'geometry',
                content: cloned.title.trim() || 'Figure géométrique',
                geometry: cloned,
                x: 12,
                y: 12,
                width: 72,
                color: '#38BDF8',
                fontSize: 32,
              };
              updateCurrentSlide((sl) => ({ ...sl, items: [...sl.items, newItem] }));
              setSelectedItemId(id);
              setTool('select');
            } else {
              const targetId = geometryModalState.itemId;
              updateCurrentSlide((sl) => ({
                ...sl,
                items: sl.items.map((it) =>
                  it.id === targetId
                    ? {
                        ...it,
                        content: cloned.title.trim() || 'Figure géométrique',
                        geometry: cloned,
                      }
                    : it
                ),
              }));
            }
            setGeometryModalState(null);
          }}
        />
      )}
    </div>
  );
};
