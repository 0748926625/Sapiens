import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Crop,
  Eraser,
  Highlighter,
  Maximize,
  Minus,
  Pen,
  RotateCw,
  SquareDashedMousePointer,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';

type EditorTool = 'crop' | 'underline' | 'pen' | 'highlight' | 'erase';

interface CropRect {
  x: number; // normalized 0..1
  y: number;
  w: number;
  h: number;
}

type DragHandle =
  | 'move'
  | 'draw-new'
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w'
  | null;

interface ImageEditorModalProps {
  open: boolean;
  imageSrc: string | null;
  title: string;
  confirmLabel?: string;
  initialTool?: EditorTool;
  onClose: () => void;
  onConfirm: (editedDataUrl: string) => void;
}

const COLORS = [
  { id: 'red', hex: '#EF4444', label: 'Rouge' },
  { id: 'green', hex: '#10B981', label: 'Vert' },
  { id: 'yellow', hex: '#FACC15', label: 'Jaune' },
  { id: 'blue', hex: '#38BDF8', label: 'Bleu' },
  { id: 'dark', hex: '#0F172A', label: 'Noir' },
];

const FULL_CROP: CropRect = { x: 0, y: 0, w: 1, h: 1 };
const DEFAULT_CROP: CropRect = { x: 0.05, y: 0.05, w: 0.9, h: 0.9 };

export const ImageEditorModal: React.FC<ImageEditorModalProps> = ({
  open,
  imageSrc,
  title,
  confirmLabel = 'Valider et envoyer',
  initialTool = 'crop',
  onClose,
  onConfirm,
}) => {
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const cropContainerRef = useRef<HTMLDivElement | null>(null);

  const [workingSrc, setWorkingSrc] = useState<string | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 800, h: 600 });
  const [displaySize, setDisplaySize] = useState<{ w: number; h: number }>({ w: 560, h: 420 });
  const [tool, setTool] = useState<EditorTool>(initialTool);
  const [drawNewCropMode, setDrawNewCropMode] = useState(false);
  const [color, setColor] = useState<string>('#EF4444');
  const [cropRect, setCropRect] = useState<CropRect>(DEFAULT_CROP);
  const [history, setHistory] = useState<ImageData[]>([]);
  const [busy, setBusy] = useState(false);

  // Pointer tracking refs
  const activeHandleRef = useRef<DragHandle>(null);
  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    normX: number;
    normY: number;
    rect: CropRect;
  } | null>(null);
  const isDrawingRef = useRef(false);
  const lineStartRef = useRef<{ x: number; y: number } | null>(null);

  // Lock body scroll & rubber-band overscroll while modal is open
  useEffect(() => {
    if (!open) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverscroll = document.documentElement.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overscrollBehavior = 'none';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overscrollBehavior = prevHtmlOverscroll;
    };
  }, [open]);

  // Prevent browser native touch scrolling/zooming inside the interactive canvas stage
  useEffect(() => {
    const el = cropContainerRef.current;
    if (!open || !el) return;
    const blockTouchScroll = (e: TouchEvent) => {
      e.preventDefault();
    };
    el.addEventListener('touchstart', blockTouchScroll, { passive: false });
    el.addEventListener('touchmove', blockTouchScroll, { passive: false });
    return () => {
      el.removeEventListener('touchstart', blockTouchScroll);
      el.removeEventListener('touchmove', blockTouchScroll);
    };
  }, [open, imageSrc]);

  // Fit canvas precisely inside available workspace without scrollbars
  useEffect(() => {
    if (!open) return;
    const ws = workspaceRef.current;
    if (!ws) return;

    const recomputeDisplaySize = () => {
      const rect = ws.getBoundingClientRect();
      const pad = 20;
      const availW = Math.max(220, rect.width - pad);
      const availH = Math.max(180, rect.height - pad);
      const ratio = Math.min(availW / Math.max(1, canvasSize.w), availH / Math.max(1, canvasSize.h));
      setDisplaySize({
        w: Math.max(160, Math.floor(canvasSize.w * ratio)),
        h: Math.max(120, Math.floor(canvasSize.h * ratio)),
      });
    };

    recomputeDisplaySize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(recomputeDisplaySize) : null;
    ro?.observe(ws);
    window.addEventListener('resize', recomputeDisplaySize);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', recomputeDisplaySize);
    };
  }, [open, imageSrc, canvasSize.w, canvasSize.h]);

  useEffect(() => {
    if (!open || !imageSrc) {
      setWorkingSrc(null);
      setHistory([]);
      setDrawNewCropMode(false);
      return;
    }
    setWorkingSrc(imageSrc);
    setTool(initialTool);
    setDrawNewCropMode(false);
    setCropRect(DEFAULT_CROP);
    setHistory([]);
  }, [open, imageSrc, initialTool]);

  // Load workingSrc onto baseCanvas and reset draw/preview canvases
  useEffect(() => {
    if (!open || !workingSrc) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const maxDim = 1280;
      const srcW = img.naturalWidth || img.width || 800;
      const srcH = img.naturalHeight || img.height || 600;
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH, 1));
      const w = Math.max(1, Math.round(srcW * scale));
      const h = Math.max(1, Math.round(srcH * scale));
      setCanvasSize({ w, h });

      requestAnimationFrame(() => {
        const base = baseCanvasRef.current;
        const draw = drawCanvasRef.current;
        const prev = previewCanvasRef.current;
        if (!base || !draw || !prev) return;
        base.width = w;
        base.height = h;
        draw.width = w;
        draw.height = h;
        prev.width = w;
        prev.height = h;

        const bCtx = base.getContext('2d');
        if (bCtx) {
          bCtx.fillStyle = '#FFFFFF';
          bCtx.fillRect(0, 0, w, h);
          bCtx.drawImage(img, 0, 0, w, h);
        }
        draw.getContext('2d')?.clearRect(0, 0, w, h);
        prev.getContext('2d')?.clearRect(0, 0, w, h);
        setHistory([]);
      });
    };
    img.onerror = () => {
      if (!cancelled) setBusy(false);
    };
    img.src = workingSrc;
    return () => {
      cancelled = true;
    };
  }, [open, workingSrc]);

  if (!open || !imageSrc) return null;

  const pushHistorySnapshot = () => {
    const draw = drawCanvasRef.current;
    if (!draw || draw.width === 0 || draw.height === 0) return;
    const ctx = draw.getContext('2d');
    if (!ctx) return;
    try {
      const snap = ctx.getImageData(0, 0, draw.width, draw.height);
      setHistory((prev) => [...prev.slice(-9), snap]);
    } catch {
      // Ignore memory limits on constrained devices
    }
  };

  const handleUndo = () => {
    const draw = drawCanvasRef.current;
    if (!draw || history.length === 0) return;
    const ctx = draw.getContext('2d');
    if (!ctx) return;
    const last = history[history.length - 1];
    ctx.putImageData(last, 0, 0);
    setHistory((prev) => prev.slice(0, -1));
  };

  const handleClearDrawings = () => {
    const draw = drawCanvasRef.current;
    if (!draw) return;
    pushHistorySnapshot();
    draw.getContext('2d')?.clearRect(0, 0, draw.width, draw.height);
  };

  const mergeToDataUrl = (applyPendingCrop: boolean): string => {
    const base = baseCanvasRef.current;
    const draw = drawCanvasRef.current;
    if (!base || base.width === 0 || base.height === 0) return workingSrc || imageSrc;

    const shouldCrop =
      applyPendingCrop &&
      (cropRect.x > 0.005 ||
        cropRect.y > 0.005 ||
        cropRect.w < 0.99 ||
        cropRect.h < 0.99);

    const sx = shouldCrop ? Math.max(0, Math.round(cropRect.x * base.width)) : 0;
    const sy = shouldCrop ? Math.max(0, Math.round(cropRect.y * base.height)) : 0;
    const sw = shouldCrop
      ? Math.max(24, Math.min(base.width - sx, Math.round(cropRect.w * base.width)))
      : base.width;
    const sh = shouldCrop
      ? Math.max(24, Math.min(base.height - sy, Math.round(cropRect.h * base.height)))
      : base.height;

    const out = document.createElement('canvas');
    out.width = sw;
    out.height = sh;
    const ctx = out.getContext('2d');
    if (!ctx) return workingSrc || imageSrc;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, sw, sh);
    ctx.drawImage(base, sx, sy, sw, sh, 0, 0, sw, sh);
    if (draw) ctx.drawImage(draw, sx, sy, sw, sh, 0, 0, sw, sh);
    return out.toDataURL('image/jpeg', 0.82);
  };

  const handleRotate90 = () => {
    const base = baseCanvasRef.current;
    const draw = drawCanvasRef.current;
    if (!base) return;
    setBusy(true);
    try {
      const merged = document.createElement('canvas');
      merged.width = base.width;
      merged.height = base.height;
      const mCtx = merged.getContext('2d');
      if (mCtx) {
        mCtx.drawImage(base, 0, 0);
        if (draw) mCtx.drawImage(draw, 0, 0);
      }

      const rotated = document.createElement('canvas');
      rotated.width = base.height;
      rotated.height = base.width;
      const rCtx = rotated.getContext('2d');
      if (rCtx) {
        rCtx.translate(rotated.width / 2, rotated.height / 2);
        rCtx.rotate(Math.PI / 2);
        rCtx.drawImage(merged, -merged.width / 2, -merged.height / 2);
      }
      setWorkingSrc(rotated.toDataURL('image/jpeg', 0.86));
      setCropRect(DEFAULT_CROP);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCrop = () => {
    const base = baseCanvasRef.current;
    const draw = drawCanvasRef.current;
    if (!base) return;

    const sx = Math.max(0, Math.round(cropRect.x * base.width));
    const sy = Math.max(0, Math.round(cropRect.y * base.height));
    const sw = Math.max(24, Math.min(base.width - sx, Math.round(cropRect.w * base.width)));
    const sh = Math.max(24, Math.min(base.height - sy, Math.round(cropRect.h * base.height)));

    const cropped = document.createElement('canvas');
    cropped.width = sw;
    cropped.height = sh;
    const cCtx = cropped.getContext('2d');
    if (!cCtx) return;

    cCtx.fillStyle = '#FFFFFF';
    cCtx.fillRect(0, 0, sw, sh);
    cCtx.drawImage(base, sx, sy, sw, sh, 0, 0, sw, sh);
    if (draw) {
      cCtx.drawImage(draw, sx, sy, sw, sh, 0, 0, sw, sh);
    }

    setWorkingSrc(cropped.toDataURL('image/jpeg', 0.86));
    setCropRect(FULL_CROP);
    setDrawNewCropMode(false);
    setTool('underline');
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  const strokeStyleForTool = (ctx: CanvasRenderingContext2D, currentTool: EditorTool) => {
    const baseScale = Math.max(1, canvasSize.w / 640);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (currentTool === 'erase') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(0,0,0,1)';
      ctx.lineWidth = 22 * baseScale;
    } else if (currentTool === 'highlight') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.36;
      ctx.strokeStyle = color;
      ctx.lineWidth = 18 * baseScale;
    } else if (currentTool === 'underline') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = color;
      ctx.lineWidth = 4.5 * baseScale;
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = color;
      ctx.lineWidth = 4 * baseScale;
    }
  };

  const handleDrawPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool === 'crop') return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
    const pt = getCanvasPoint(e);
    pushHistorySnapshot();
    isDrawingRef.current = true;
    lineStartRef.current = pt;

    if (tool === 'pen' || tool === 'highlight' || tool === 'erase') {
      const draw = drawCanvasRef.current;
      const ctx = draw?.getContext('2d');
      if (!ctx) return;
      strokeStyleForTool(ctx, tool);
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y);
      ctx.lineTo(pt.x + 0.1, pt.y + 0.1);
      ctx.stroke();
    }
  };

  const handleDrawPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || tool === 'crop') return;
    e.preventDefault();
    const pt = getCanvasPoint(e);

    if (tool === 'underline') {
      const prev = previewCanvasRef.current;
      const start = lineStartRef.current;
      if (!prev || !start) return;
      const ctx = prev.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, prev.width, prev.height);
      strokeStyleForTool(ctx, 'underline');
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      return;
    }

    const draw = drawCanvasRef.current;
    const ctx = draw?.getContext('2d');
    if (!ctx) return;
    strokeStyleForTool(ctx, tool);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handleDrawPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;

    if (tool === 'underline') {
      const pt = getCanvasPoint(e);
      const start = lineStartRef.current;
      const prev = previewCanvasRef.current;
      const draw = drawCanvasRef.current;
      prev?.getContext('2d')?.clearRect(0, 0, prev.width, prev.height);
      const ctx = draw?.getContext('2d');
      if (ctx && start) {
        strokeStyleForTool(ctx, 'underline');
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
      }
    }

    const drawCtx = drawCanvasRef.current?.getContext('2d');
    if (drawCtx) {
      drawCtx.globalCompositeOperation = 'source-over';
      drawCtx.globalAlpha = 1;
    }
    lineStartRef.current = null;
  };

  // Crop overlay pointer handlers — supports 8 handles, move, and dragging anywhere outside to draw a fresh selection
  const startCropInteraction = (
    e: React.PointerEvent<HTMLDivElement>,
    handle: DragHandle
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const containerEl = cropContainerRef.current;
    if (!containerEl) return;
    try {
      containerEl.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
    const bounds = containerEl.getBoundingClientRect();
    const normX = Math.max(0, Math.min(1, (e.clientX - bounds.left) / Math.max(1, bounds.width)));
    const normY = Math.max(0, Math.min(1, (e.clientY - bounds.top) / Math.max(1, bounds.height)));

    activeHandleRef.current = handle;
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      normX,
      normY,
      rect: { ...cropRect },
    };

    if (handle === 'draw-new') {
      setCropRect({ x: normX, y: normY, w: 0.04, h: 0.04 });
    }
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const handle = activeHandleRef.current;
    const start = dragStartRef.current;
    const containerEl = cropContainerRef.current;
    if (!handle || !start || !containerEl) return;
    e.preventDefault();

    const bounds = containerEl.getBoundingClientRect();
    const minSize = 0.06;

    if (handle === 'draw-new') {
      const curX = Math.max(0, Math.min(1, (e.clientX - bounds.left) / Math.max(1, bounds.width)));
      const curY = Math.max(0, Math.min(1, (e.clientY - bounds.top) / Math.max(1, bounds.height)));
      const x = Math.min(start.normX, curX);
      const y = Math.min(start.normY, curY);
      const w = Math.max(minSize, Math.abs(curX - start.normX));
      const h = Math.max(minSize, Math.abs(curY - start.normY));
      setCropRect({
        x: Math.min(x, 1 - minSize),
        y: Math.min(y, 1 - minSize),
        w: Math.min(w, 1 - x),
        h: Math.min(h, 1 - y),
      });
      return;
    }

    const dx = (e.clientX - start.clientX) / Math.max(1, bounds.width);
    const dy = (e.clientY - start.clientY) / Math.max(1, bounds.height);
    const r = start.rect;

    if (handle === 'move') {
      const nx = Math.max(0, Math.min(1 - r.w, r.x + dx));
      const ny = Math.max(0, Math.min(1 - r.h, r.y + dy));
      setCropRect({ ...r, x: nx, y: ny });
      return;
    }

    let left = r.x;
    let top = r.y;
    let right = r.x + r.w;
    let bottom = r.y + r.h;

    if (handle === 'nw' || handle === 'sw' || handle === 'w') {
      left = Math.max(0, Math.min(right - minSize, r.x + dx));
    }
    if (handle === 'ne' || handle === 'se' || handle === 'e') {
      right = Math.min(1, Math.max(left + minSize, r.x + r.w + dx));
    }
    if (handle === 'nw' || handle === 'ne' || handle === 'n') {
      top = Math.max(0, Math.min(bottom - minSize, r.y + dy));
    }
    if (handle === 'sw' || handle === 'se' || handle === 's') {
      bottom = Math.min(1, Math.max(top + minSize, r.y + r.h + dy));
    }

    setCropRect({ x: left, y: top, w: right - left, h: bottom - top });
  };

  const handleCropPointerUp = () => {
    if (activeHandleRef.current === 'draw-new') {
      setDrawNewCropMode(false);
    }
    activeHandleRef.current = null;
    dragStartRef.current = null;
  };

  const handleSave = () => {
    setBusy(true);
    try {
      // If user adjusted the crop frame and clicked validate directly, apply that crop automatically
      const finalUrl = mergeToDataUrl(tool === 'crop');
      onConfirm(finalUrl);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const cropWidthPx = Math.max(1, Math.round(cropRect.w * canvasSize.w));
  const cropHeightPx = Math.max(1, Math.round(cropRect.h * canvasSize.h));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-1.5 sm:p-4 overflow-hidden overscroll-none"
    >
      <div className="w-full max-w-4xl h-[94vh] max-h-[94vh] rounded-2xl bg-[#131C31] border border-[#26334D] overflow-hidden shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-4 py-2.5 border-b border-[#26334D] bg-[#162038] flex items-center justify-between gap-2 shrink-0">
          <h2 className="text-sm sm:text-base font-display font-bold text-[#F8FAFC] truncate">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer l’éditeur"
            className="p-1.5 rounded-lg bg-[#1E293B] hover:bg-[#334155] text-[#CBD5E1] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="px-3 py-2 border-b border-[#26334D] bg-[#0F172A] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setTool('crop');
                setDrawNewCropMode(false);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                tool === 'crop'
                  ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                  : 'bg-[#1E293B] border-[#334155] text-[#CBD5E1]'
              }`}
            >
              <Crop className="w-3.5 h-3.5" />
              <span>Rogner</span>
            </button>
            <button
              type="button"
              onClick={handleRotate90}
              disabled={busy}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border bg-[#1E293B] hover:bg-[#293548] border-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span className="hidden sm:inline">Pivoter 90°</span>
            </button>

            <span className="h-5 w-px bg-[#26334D] mx-0.5" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setTool('underline')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                tool === 'underline'
                  ? 'bg-[#059669] border-[#34D399] text-white'
                  : 'bg-[#1E293B] border-[#334155] text-[#CBD5E1]'
              }`}
            >
              <Minus className="w-3.5 h-3.5" />
              <span>Souligner</span>
            </button>
            <button
              type="button"
              onClick={() => setTool('pen')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                tool === 'pen'
                  ? 'bg-[#059669] border-[#34D399] text-white'
                  : 'bg-[#1E293B] border-[#334155] text-[#CBD5E1]'
              }`}
            >
              <Pen className="w-3.5 h-3.5" />
              <span>Stylo</span>
            </button>
            <button
              type="button"
              onClick={() => setTool('highlight')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                tool === 'highlight'
                  ? 'bg-[#059669] border-[#34D399] text-white'
                  : 'bg-[#1E293B] border-[#334155] text-[#CBD5E1]'
              }`}
            >
              <Highlighter className="w-3.5 h-3.5" />
              <span>Surligner</span>
            </button>
            <button
              type="button"
              onClick={() => setTool('erase')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                tool === 'erase'
                  ? 'bg-[#DC2626] border-[#F87171] text-white'
                  : 'bg-[#1E293B] border-[#334155] text-[#CBD5E1]'
              }`}
            >
              <Eraser className="w-3.5 h-3.5" />
              <span>Gommer</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {/* Color Dots */}
            {tool !== 'crop' && tool !== 'erase' && (
              <div className="flex items-center gap-1" role="group" aria-label="Couleur du tracé">
                {COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-label={c.label}
                    onClick={() => setColor(c.hex)}
                    style={{ backgroundColor: c.hex }}
                    className={`w-5 h-5 rounded-full border-2 cursor-pointer transition-transform ${
                      color === c.hex ? 'border-white scale-115' : 'border-[#334155]'
                    }`}
                  />
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={handleUndo}
              disabled={history.length === 0}
              title="Annuler le dernier tracé"
              className="p-1.5 rounded-lg bg-[#1E293B] hover:bg-[#293548] disabled:opacity-40 border border-[#334155] text-[#CBD5E1] cursor-pointer"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleClearDrawings}
              title="Effacer tous les tracés"
              className="p-1.5 rounded-lg bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-[#FCA5A5] cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Fixed, non-scrolling Canvas Workspace (zero float/bounce on mobile & tablet) */}
        <div
          ref={workspaceRef}
          className="flex-1 min-h-0 bg-[#0B1120] p-2.5 flex items-center justify-center overflow-hidden overscroll-none touch-none select-none"
        >
          <div
            ref={cropContainerRef}
            onPointerDown={(e) => {
              if (tool === 'crop') {
                startCropInteraction(e, 'draw-new');
              }
            }}
            onPointerMove={handleCropPointerMove}
            onPointerUp={handleCropPointerUp}
            onPointerCancel={handleCropPointerUp}
            className={`relative select-none touch-none overscroll-none shadow-xl border border-[#334155] rounded-lg overflow-hidden ${
              tool === 'crop' && drawNewCropMode ? 'cursor-crosshair' : ''
            }`}
            style={{
              width: `${displaySize.w}px`,
              height: `${displaySize.h}px`,
              touchAction: 'none',
            }}
          >
            <canvas ref={baseCanvasRef} className="block w-full h-full pointer-events-none" />
            <canvas
              ref={drawCanvasRef}
              className="absolute inset-0 w-full h-full pointer-events-none"
            />
            <canvas
              ref={previewCanvasRef}
              onPointerDown={handleDrawPointerDown}
              onPointerMove={handleDrawPointerMove}
              onPointerUp={handleDrawPointerUp}
              onPointerCancel={handleDrawPointerUp}
              style={{ touchAction: 'none' }}
              className={`absolute inset-0 w-full h-full ${
                tool === 'crop' ? 'pointer-events-none' : 'cursor-crosshair touch-none'
              }`}
            />

            {/* Interactive Crop Box with large touch-friendly handles + rule-of-thirds */}
            {tool === 'crop' && (
              <div className="absolute inset-0 pointer-events-none">
                <div
                  style={{
                    left: `${cropRect.x * 100}%`,
                    top: `${cropRect.y * 100}%`,
                    width: `${cropRect.w * 100}%`,
                    height: `${cropRect.h * 100}%`,
                    boxShadow: '0 0 0 9999px rgba(11, 17, 32, 0.65)',
                    touchAction: 'none',
                  }}
                  onPointerDown={(e) =>
                    startCropInteraction(e, drawNewCropMode ? 'draw-new' : 'move')
                  }
                  className={`absolute border-2 border-[#38BDF8] touch-none ${
                    drawNewCropMode ? 'pointer-events-none' : 'pointer-events-auto cursor-move'
                  }`}
                >
                  {/* Subtle Rule-of-Thirds guides */}
                  <div className="absolute inset-x-0 top-1/3 border-t border-white/25 pointer-events-none" />
                  <div className="absolute inset-x-0 top-2/3 border-t border-white/25 pointer-events-none" />
                  <div className="absolute inset-y-0 left-1/3 border-l border-white/25 pointer-events-none" />
                  <div className="absolute inset-y-0 left-2/3 border-l border-white/25 pointer-events-none" />

                  {/* Live crop size tag */}
                  <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#0F172A]/85 text-[10px] font-mono text-[#7DD3FC] pointer-events-none">
                    {cropWidthPx}×{cropHeightPx}
                  </div>

                  {/* 4 Corner Handles with wide 40x40 invisible hitboxes */}
                  {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                    <div
                      key={corner}
                      onPointerDown={(e) => startCropInteraction(e, corner)}
                      style={{ touchAction: 'none' }}
                      className={`absolute w-10 h-10 flex items-center justify-center touch-none ${
                        corner === 'nw'
                          ? '-top-5 -left-5 cursor-nwse-resize'
                          : corner === 'ne'
                            ? '-top-5 -right-5 cursor-nesw-resize'
                            : corner === 'sw'
                              ? '-bottom-5 -left-5 cursor-nesw-resize'
                              : '-bottom-5 -right-5 cursor-nwse-resize'
                      }`}
                    >
                      <span className="w-4 h-4 rounded-sm bg-[#38BDF8] border-2 border-white shadow" />
                    </div>
                  ))}

                  {/* 4 Edge Handles (top, bottom, left, right) for single-side trimming */}
                  <div
                    onPointerDown={(e) => startCropInteraction(e, 'n')}
                    style={{ touchAction: 'none' }}
                    className="absolute -top-4 left-6 right-6 h-8 flex items-center justify-center cursor-ns-resize touch-none"
                  >
                    <span className="w-10 h-1.5 rounded-full bg-[#38BDF8] border border-white shadow" />
                  </div>
                  <div
                    onPointerDown={(e) => startCropInteraction(e, 's')}
                    style={{ touchAction: 'none' }}
                    className="absolute -bottom-4 left-6 right-6 h-8 flex items-center justify-center cursor-ns-resize touch-none"
                  >
                    <span className="w-10 h-1.5 rounded-full bg-[#38BDF8] border border-white shadow" />
                  </div>
                  <div
                    onPointerDown={(e) => startCropInteraction(e, 'w')}
                    style={{ touchAction: 'none' }}
                    className="absolute -left-4 top-6 bottom-6 w-8 flex items-center justify-center cursor-ew-resize touch-none"
                  >
                    <span className="h-10 w-1.5 rounded-full bg-[#38BDF8] border border-white shadow" />
                  </div>
                  <div
                    onPointerDown={(e) => startCropInteraction(e, 'e')}
                    style={{ touchAction: 'none' }}
                    className="absolute -right-4 top-6 bottom-6 w-8 flex items-center justify-center cursor-ew-resize touch-none"
                  >
                    <span className="h-10 w-1.5 rounded-full bg-[#38BDF8] border border-white shadow" />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-3 sm:px-4 py-2.5 border-t border-[#26334D] bg-[#162038] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {tool === 'crop' ? (
              <>
                <button
                  type="button"
                  onClick={handleApplyCrop}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-xs sm:text-sm font-bold cursor-pointer"
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span>Appliquer le rognage</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDrawNewCropMode((prev) => !prev)}
                  title="Glisser directement sur l’image pour entourer le bout voulu"
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                    drawNewCropMode
                      ? 'bg-[#0369A1] border-[#38BDF8] text-white'
                      : 'bg-[#1E293B] hover:bg-[#293548] border-[#334155] text-[#CBD5E1]'
                  }`}
                >
                  <SquareDashedMousePointer className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span>{drawNewCropMode ? 'Glisse sur un bout…' : 'Tracer une zone'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCropRect(FULL_CROP);
                    setDrawNewCropMode(false);
                  }}
                  title="Sélectionner toute l’image"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
                >
                  <Maximize className="w-3.5 h-3.5 text-[#94A3B8]" />
                  <span>Tout</span>
                </button>
              </>
            ) : (
              <span className="text-xs text-[#94A3B8]">
                {tool === 'underline'
                  ? 'Glisse sur l’image pour tracer un trait droit.'
                  : tool === 'erase'
                    ? 'Passe la gomme pour effacer tes annotations.'
                    : 'Dessine librement sur l’image (écran verrouillé).'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-xl bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs sm:text-sm font-semibold text-[#CBD5E1] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#059669] hover:bg-[#10B981] disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{confirmLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
