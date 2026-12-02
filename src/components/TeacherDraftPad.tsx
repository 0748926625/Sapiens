import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Circle,
  Download,
  Eraser,
  Grid3X3,
  Minus,
  PenTool,
  Send,
  Square,
  Trash2,
  Triangle,
  Type,
  Undo2,
} from 'lucide-react';

type DraftTool = 'pen' | 'line' | 'arrow' | 'rect' | 'circle' | 'triangle' | 'text' | 'eraser';
type PaperTheme = 'grid' | 'white' | 'slate';

interface TeacherDraftPadProps {
  roomCode: string;
  role?: 'teacher' | 'student';
  participantId?: string;
  canPublishToClass?: boolean;
  onPublishToBoard: (imageData: string, defaultTitle: string) => void;
  onBackToBoard: () => void;
}

const CANVAS_W = 1200;
const CANVAS_H = 720;

const INK_COLORS = [
  {
    id: 'primary',
    lightHex: '#0F172A',
    darkHex: '#F8FAFC',
    lightClass: 'bg-[#0F172A]',
    darkClass: 'bg-[#F8FAFC]',
    label: 'Encre principale',
  },
  {
    id: 'blue',
    lightHex: '#0284C7',
    darkHex: '#38BDF8',
    lightClass: 'bg-[#0284C7]',
    darkClass: 'bg-[#38BDF8]',
    label: 'Bleu',
  },
  {
    id: 'red',
    lightHex: '#DC2626',
    darkHex: '#F87171',
    lightClass: 'bg-[#DC2626]',
    darkClass: 'bg-[#F87171]',
    label: 'Rouge',
  },
  {
    id: 'green',
    lightHex: '#059669',
    darkHex: '#34D399',
    lightClass: 'bg-[#059669]',
    darkClass: 'bg-[#34D399]',
    label: 'Vert',
  },
];

export const TeacherDraftPad: React.FC<TeacherDraftPadProps> = ({
  roomCode,
  role = 'teacher',
  participantId,
  canPublishToClass = true,
  onPublishToBoard,
  onBackToBoard,
}) => {
  const isTeacher = role === 'teacher';
  const storageKey = isTeacher
    ? `sapiens_teacher_draft_v1_${roomCode}`
    : `sapiens_student_draft_v1_${roomCode}_${participantId || 'local'}`;
  const paperCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const headerSwipeRef = useRef<{ x: number; y: number } | null>(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const shapeStartRef = useRef<{ x: number; y: number } | null>(null);
  const shapeBaseSnapRef = useRef<ImageData | null>(null);

  const [tool, setTool] = useState<DraftTool>('pen');
  const [paper, setPaper] = useState<PaperTheme>('grid');
  const [colorId, setColorId] = useState<string>('primary');
  const [thickStroke, setThickStroke] = useState(false);
  const [history, setHistory] = useState<ImageData[]>([]);
  const [hasInk, setHasInk] = useState(false);

  // Quick text insertion state
  const [textDraft, setTextDraft] = useState('');
  const [pendingTextPos, setPendingTextPos] = useState<{ x: number; y: number } | null>(null);
  const [nextAutoLineY, setNextAutoLineY] = useState(84);

  const resolveInkHex = useCallback(
    (id: string, theme: PaperTheme) => {
      const found = INK_COLORS.find((c) => c.id === id) || INK_COLORS[0];
      return theme === 'slate' ? found.darkHex : found.lightHex;
    },
    []
  );

  // Paint paper background (and optional text-placement marker) onto background canvas
  useEffect(() => {
    const bg = paperCanvasRef.current;
    if (!bg) return;
    const ctx = bg.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = paper === 'slate' ? '#0B1120' : '#F8FAFC';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    if (paper === 'grid') {
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      for (let x = 40; x < CANVAS_W; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, CANVAS_H);
        ctx.stroke();
      }
      for (let y = 40; y < CANVAS_H; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(CANVAS_W, y);
        ctx.stroke();
      }
    }

    if (tool === 'text' && pendingTextPos) {
      ctx.save();
      ctx.fillStyle = 'rgba(124, 58, 237, 0.25)';
      ctx.beginPath();
      ctx.arc(pendingTextPos.x, pendingTextPos.y, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#7C3AED';
      ctx.beginPath();
      ctx.arc(pendingTextPos.x, pendingTextPos.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }, [paper, tool, pendingTextPos]);

  const saveInkToStorage = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const dataUrl = canvas.toDataURL('image/png');
      localStorage.setItem(storageKey, dataUrl);
    } catch {
      // Ignore storage quota restrictions
    }
  }, [storageKey]);

  // Restore saved ink when opening/mounting for this room
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    setHistory([]);

    try {
      const saved = localStorage.getItem(storageKey);
      if (saved && saved.startsWith('data:image/')) {
        const img = new Image();
        img.onload = () => {
          const curCtx = canvasRef.current?.getContext('2d');
          if (!curCtx) return;
          curCtx.clearRect(0, 0, CANVAS_W, CANVAS_H);
          curCtx.drawImage(img, 0, 0, CANVAS_W, CANVAS_H);
          setHasInk(true);
        };
        img.src = saved;
      } else {
        setHasInk(false);
      }
    } catch {
      setHasInk(false);
    }
  }, [storageKey]);

  // Prevent browser touch scrolling while writing on the draft canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const preventScroll = (e: TouchEvent) => {
      e.preventDefault();
    };
    canvas.addEventListener('touchstart', preventScroll, { passive: false });
    canvas.addEventListener('touchmove', preventScroll, { passive: false });
    return () => {
      canvas.removeEventListener('touchstart', preventScroll);
      canvas.removeEventListener('touchmove', preventScroll);
    };
  }, []);

  const pushSnapshot = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    try {
      const snap = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
      setHistory((prev) => [...prev.slice(-14), snap]);
    } catch {
      // Ignore memory constraints
    }
  }, []);

  const handleUndo = () => {
    const canvas = canvasRef.current;
    if (!canvas || history.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const last = history[history.length - 1];
    ctx.putImageData(last, 0, 0);
    setHistory((prev) => prev.slice(0, -1));
    saveInkToStorage();
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    pushSnapshot();
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    setHasInk(false);
    setNextAutoLineY(84);
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  };

  const getCanvasPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = CANVAS_W / Math.max(1, rect.width);
    const scaleY = CANVAS_H / Math.max(1, rect.height);
    return {
      x: Math.max(0, Math.min(CANVAS_W, (clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(CANVAS_H, (clientY - rect.top) * scaleY)),
    };
  };

  const drawDraftShape = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      shapeTool: DraftTool,
      p0: { x: number; y: number },
      p1: { x: number; y: number }
    ) => {
      const sw = thickStroke ? 6 : 3.5;
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = resolveInkHex(colorId, paper);
      ctx.lineWidth = sw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (shapeTool === 'line') {
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      } else if (shapeTool === 'arrow') {
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        if (len >= 12) {
          const ang = Math.atan2(dy, dx);
          const head = Math.max(14, sw * 3.5);
          ctx.moveTo(p1.x - head * Math.cos(ang - Math.PI / 6), p1.y - head * Math.sin(ang - Math.PI / 6));
          ctx.lineTo(p1.x, p1.y);
          ctx.lineTo(p1.x - head * Math.cos(ang + Math.PI / 6), p1.y - head * Math.sin(ang + Math.PI / 6));
        }
        ctx.stroke();
      } else if (shapeTool === 'rect') {
        ctx.strokeRect(
          Math.min(p0.x, p1.x),
          Math.min(p0.y, p1.y),
          Math.abs(p1.x - p0.x),
          Math.abs(p1.y - p0.y)
        );
      } else if (shapeTool === 'circle') {
        const cx = (p0.x + p1.x) / 2;
        const cy = (p0.y + p1.y) / 2;
        const rx = Math.max(3, Math.abs(p1.x - p0.x) / 2);
        const ry = Math.max(3, Math.abs(p1.y - p0.y) / 2);
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (shapeTool === 'triangle') {
        const minX = Math.min(p0.x, p1.x);
        const maxX = Math.max(p0.x, p1.x);
        const topY = Math.min(p0.y, p1.y);
        const botY = Math.max(p0.y, p1.y);
        ctx.beginPath();
        ctx.moveTo((minX + maxX) / 2, topY);
        ctx.lineTo(maxX, botY);
        ctx.lineTo(minX, botY);
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    },
    [colorId, paper, resolveInkHex, thickStroke]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const pt = getCanvasPoint(e.clientX, e.clientY);

    if (tool === 'text') {
      setPendingTextPos(pt);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    pushSnapshot();
    isDrawingRef.current = true;
    lastPointRef.current = pt;

    if (tool !== 'pen' && tool !== 'eraser') {
      try {
        shapeBaseSnapRef.current = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
      } catch {
        shapeBaseSnapRef.current = null;
      }
      shapeStartRef.current = pt;
      setHasInk(true);
      return;
    }

    ctx.save();
    if (tool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
      ctx.lineWidth = thickStroke ? 34 : 22;
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = resolveInkHex(colorId, paper);
      ctx.lineWidth = thickStroke ? 7 : 3.5;
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(pt.x + 0.01, pt.y + 0.01);
    ctx.stroke();
    ctx.restore();
    setHasInk(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !lastPointRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pt = getCanvasPoint(e.clientX, e.clientY);

    if (tool !== 'pen' && tool !== 'eraser' && shapeStartRef.current) {
      if (shapeBaseSnapRef.current) {
        ctx.putImageData(shapeBaseSnapRef.current, 0, 0);
      }
      drawDraftShape(ctx, tool, shapeStartRef.current, pt);
      lastPointRef.current = pt;
      return;
    }

    const prev = lastPointRef.current;

    ctx.save();
    if (tool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
      ctx.lineWidth = thickStroke ? 34 : 22;
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = resolveInkHex(colorId, paper);
      ctx.lineWidth = thickStroke ? 7 : 3.5;
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    ctx.restore();

    lastPointRef.current = pt;
  };

  const finishStroke = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPointRef.current = null;
    shapeStartRef.current = null;
    shapeBaseSnapRef.current = null;
    saveInkToStorage();
  };

  const handlePlaceText = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = textDraft.trim();
    if (!clean) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    pushSnapshot();
    const pos = pendingTextPos ?? { x: 48, y: nextAutoLineY };
    const fontSize = thickStroke ? 34 : 26;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = resolveInkHex(colorId, paper);
    ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;

    const maxWidth = CANVAS_W - pos.x - 36;
    const words = clean.split(/\s+/);
    let line = '';
    let y = Math.max(fontSize + 8, pos.y);
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width > maxWidth && line) {
        ctx.fillText(line, pos.x, y);
        line = word;
        y += fontSize + 10;
      } else {
        line = candidate;
      }
    }
    if (line) {
      ctx.fillText(line, pos.x, y);
      y += fontSize + 12;
    }
    ctx.restore();

    setHasInk(true);
    setTextDraft('');
    setPendingTextPos(null);
    setNextAutoLineY(y > CANVAS_H - 48 ? 84 : y);
    saveInkToStorage();
  };

  const exportMergedImage = (mime: 'image/jpeg' | 'image/png' = 'image/jpeg'): string | null => {
    const inkCanvas = canvasRef.current;
    if (!inkCanvas) return null;
    const out = document.createElement('canvas');
    out.width = CANVAS_W;
    out.height = CANVAS_H;
    const ctx = out.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = paper === 'slate' ? '#0B1120' : '#F8FAFC';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    if (paper === 'grid') {
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      for (let x = 40; x < CANVAS_W; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, CANVAS_H);
        ctx.stroke();
      }
      for (let y = 40; y < CANVAS_H; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(CANVAS_W, y);
        ctx.stroke();
      }
    }

    ctx.drawImage(inkCanvas, 0, 0);
    return mime === 'image/png'
      ? out.toDataURL('image/png')
      : out.toDataURL('image/jpeg', 0.9);
  };

  const handleDownloadDraft = () => {
    const url = exportMergedImage('image/png');
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `brouillon-${roomCode || 'cours'}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handlePublish = () => {
    if (!canPublishToClass) return;
    const url = exportMergedImage('image/jpeg');
    if (!url) return;
    onPublishToBoard(url, isTeacher ? 'Brouillon du formateur' : 'Brouillon élève');
    onBackToBoard();
  };

  return (
    <div className="flex flex-col gap-2.5">
      {/* Header bar — supports swiping right to go back to the Tableau */}
      <div
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (t) headerSwipeRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          const start = headerSwipeRef.current;
          headerSwipeRef.current = null;
          const t = e.changedTouches[0];
          if (!start || !t) return;
          const dx = t.clientX - start.x;
          const dy = t.clientY - start.y;
          if (dx > 55 && Math.abs(dx) > Math.abs(dy) * 1.2) {
            onBackToBoard();
          }
        }}
        className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-[#26334D] select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBackToBoard}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs font-semibold text-[#E2E8F0] cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>Tableau</span>
          </button>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-display font-bold text-[#FDE68A] truncate">
              {isTeacher ? 'Brouillon privé' : 'Mon brouillon'}
            </h2>
          </div>
        </div>

        {/* Paper background selector */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setPaper('grid')}
            title="Feuille quadrillée"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
              paper === 'grid'
                ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
            }`}
          >
            <Grid3X3 className="w-3 h-3" />
            <span className="hidden sm:inline">Quadrillé</span>
          </button>
          <button
            type="button"
            onClick={() => setPaper('white')}
            title="Feuille blanche"
            className={`px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
              paper === 'white'
                ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
            }`}
          >
            Blanc
          </button>
          <button
            type="button"
            onClick={() => setPaper('slate')}
            title="Ardoise sombre"
            className={`px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
              paper === 'slate'
                ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
            }`}
          >
            Ardoise
          </button>
        </div>
      </div>

      {/* Drawing & Writing Tools Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 bg-[#0B1120] border border-[#26334D] rounded-xl px-2.5 py-1.5">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setTool('pen');
              setPendingTextPos(null);
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
              tool === 'pen'
                ? 'bg-[#0284C7] text-white'
                : 'bg-[#131C31] text-[#CBD5E1] hover:text-white'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>Stylo</span>
          </button>
          {(
            [
              { id: 'line', label: 'Segment', icon: <Minus className="w-3.5 h-3.5" /> },
              { id: 'arrow', label: 'Flèche', icon: <ArrowUpRight className="w-3.5 h-3.5" /> },
              { id: 'rect', label: 'Rect.', icon: <Square className="w-3.5 h-3.5" /> },
              { id: 'circle', label: 'Cercle', icon: <Circle className="w-3.5 h-3.5" /> },
              { id: 'triangle', label: 'Triangle', icon: <Triangle className="w-3.5 h-3.5" /> },
            ] as Array<{ id: DraftTool; label: string; icon: React.ReactNode }>
          ).map((gt) => (
            <button
              key={gt.id}
              type="button"
              onClick={() => {
                setTool(gt.id);
                setPendingTextPos(null);
              }}
              title={gt.label}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                tool === gt.id
                  ? 'bg-[#0284C7] text-white'
                  : 'bg-[#131C31] text-[#CBD5E1] hover:text-white'
              }`}
            >
              {gt.icon}
              <span className="hidden sm:inline">{gt.label}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setTool('text')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
              tool === 'text'
                ? 'bg-[#7C3AED] text-white'
                : 'bg-[#131C31] text-[#CBD5E1] hover:text-white'
            }`}
          >
            <Type className="w-3.5 h-3.5" />
            <span>Texte</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTool('eraser');
              setPendingTextPos(null);
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
              tool === 'eraser'
                ? 'bg-[#D97706] text-white'
                : 'bg-[#131C31] text-[#CBD5E1] hover:text-white'
            }`}
          >
            <Eraser className="w-3.5 h-3.5" />
            <span>Gomme</span>
          </button>

          <span className="h-4 w-px bg-[#26334D] mx-0.5" />

          {/* Ink Colors */}
          <div className="flex items-center gap-1">
            {INK_COLORS.map((c) => {
              const colorClass = paper === 'slate' ? c.darkClass : c.lightClass;
              const selected = colorId === c.id && tool !== 'eraser';
              return (
                <button
                  key={c.id}
                  type="button"
                  title={c.label}
                  aria-label={c.label}
                  onClick={() => {
                    setColorId(c.id);
                    if (tool === 'eraser') setTool('pen');
                  }}
                  className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform ${colorClass} ${
                    selected ? 'border-[#FBBF24] scale-110' : 'border-[#475569]'
                  }`}
                />
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setThickStroke((v) => !v)}
            title="Changer l'épaisseur du trait"
            className="ml-1 px-2 py-1 rounded-lg bg-[#131C31] border border-[#334155] text-[11px] font-semibold text-[#CBD5E1] cursor-pointer"
          >
            {thickStroke ? 'Trait épais' : 'Trait fin'}
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleUndo}
            disabled={history.length === 0}
            title="Annuler le dernier trait"
            className="p-1.5 rounded-lg bg-[#131C31] border border-[#334155] text-[#CBD5E1] disabled:opacity-40 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleClear}
            title="Effacer tout le brouillon"
            className="p-1.5 rounded-lg bg-[#450A0A]/70 border border-[#DC2626]/50 text-[#FECACA] hover:bg-[#7F1D1D] cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Quick Text Input Bar when Text tool is active */}
      {tool === 'text' && (
        <form onSubmit={handlePlaceText} className="flex items-center gap-1.5">
          <input
            type="text"
            value={textDraft}
            onChange={(e) => setTextDraft(e.target.value)}
            placeholder={
              pendingTextPos
                ? 'Écrire ici puis valider (ou touchez un autre endroit)…'
                : 'Touchez le brouillon ou écrivez directement ici…'
            }
            className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[#0B1120] border border-[#7C3AED] text-xs text-[#F8FAFC] outline-none"
          />
          <button
            type="submit"
            disabled={!textDraft.trim()}
            className="px-3 py-1.5 rounded-lg bg-[#7C3AED] hover:bg-[#8B5CF6] disabled:opacity-40 text-white text-xs font-bold cursor-pointer shrink-0"
          >
            Écrire
          </button>
        </form>
      )}

      {/* Interactive Draft Canvas Stage */}
      <div
        className={`relative w-full aspect-[5/3] rounded-xl overflow-hidden border ${
          paper === 'slate' ? 'border-[#334155]' : 'border-[#CBD5E1]'
        }`}
      >
        <canvas
          ref={paperCanvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          aria-hidden="true"
          className="absolute inset-0 w-full h-full block pointer-events-none"
        />
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className={`relative z-10 w-full h-full block touch-none select-none ${
            tool === 'eraser'
              ? 'cursor-cell'
              : tool === 'text'
                ? 'cursor-text'
                : 'cursor-crosshair'
          }`}
        />

        {!hasInk && (
          <div
            className={`pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-4 text-center text-xs ${
              paper === 'slate' ? 'text-[#64748B]' : 'text-[#94A3B8]'
            }`}
          >
            {isTeacher
              ? 'Écrivez ou dessinez librement ici au doigt, au stylet ou à la souris (invisible pour les élèves).'
              : 'Écris tes calculs ou schémas librement ici au doigt, au stylet ou à la souris (brouillon privé).'}
          </div>
        )}
      </div>

      {/* Bottom Actions: Download or Publish/Send */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-[11px] text-[#94A3B8]">
          Brouillon local · Glissez l&apos;en-tête vers la droite pour revenir au tableau
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleDownloadDraft}
            title="Télécharger ce brouillon en image PNG"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>Sauver</span>
          </button>
          <button
            type="button"
            disabled={!canPublishToClass}
            onClick={handlePublish}
            title={
              !canPublishToClass
                ? 'Attends un exercice au tableau pour envoyer ta réponse'
                : isTeacher
                  ? 'Publier ce brouillon sur le tableau de la classe'
                  : 'Envoyer ce brouillon comme réponse au professeur'
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#059669] hover:bg-[#10B981] disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isTeacher ? 'Envoyer au tableau' : 'Envoyer comme réponse'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
