import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Circle,
  Minus,
  PenTool,
  Square,
  Trash2,
  Triangle,
  Undo2,
} from 'lucide-react';
import type { BoardDrawingKind, BoardDrawingPoint, BoardDrawingStroke } from '../types/classroom';

export const BOARD_DRAWING_COLORS = [
  { id: 'red', label: 'Rouge', value: '#EF4444' },
  { id: 'sky', label: 'Bleu', value: '#38BDF8' },
  { id: 'amber', label: 'Jaune', value: '#FACC15' },
  { id: 'emerald', label: 'Vert', value: '#34D399' },
  { id: 'pink', label: 'Rose', value: '#F472B6' },
  { id: 'white', label: 'Blanc', value: '#F8FAFC' },
];

interface BoardDrawingControlsProps {
  color: string;
  width: number;
  strokeCount: number;
  tool?: BoardDrawingKind;
  onChangeTool?: (tool: BoardDrawingKind) => void;
  onChangeColor: (color: string) => void;
  onChangeWidth: (width: number) => void;
  onUndo: () => void;
  onClear: () => void;
}

const BOARD_TOOL_ITEMS: Array<{ id: BoardDrawingKind; label: string; icon: React.ReactNode }> = [
  { id: 'freehand', label: 'Crayon', icon: <PenTool className="w-3.5 h-3.5" /> },
  { id: 'line', label: 'Segment', icon: <Minus className="w-3.5 h-3.5" /> },
  { id: 'arrow', label: 'Flèche', icon: <ArrowUpRight className="w-3.5 h-3.5" /> },
  { id: 'rect', label: 'Rectangle', icon: <Square className="w-3.5 h-3.5" /> },
  { id: 'circle', label: 'Cercle', icon: <Circle className="w-3.5 h-3.5" /> },
  { id: 'triangle', label: 'Triangle', icon: <Triangle className="w-3.5 h-3.5" /> },
];

export const BoardDrawingControls: React.FC<BoardDrawingControlsProps> = ({
  color,
  width,
  strokeCount,
  tool = 'freehand',
  onChangeTool,
  onChangeColor,
  onChangeWidth,
  onUndo,
  onClear,
}) => {
  return (
    <div
      data-no-board-swipe="true"
      className="flex flex-wrap items-center gap-1.5 text-xs"
    >
      {onChangeTool && (
        <>
          <div className="flex flex-wrap items-center gap-1">
            {BOARD_TOOL_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeTool(item.id)}
                title={item.label}
                aria-label={item.label}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                  tool === item.id
                    ? 'bg-[#0284C7] text-white'
                    : 'bg-[#1E293B] hover:bg-[#293548] text-[#CBD5E1]'
                }`}
              >
                {item.icon}
                <span className="hidden md:inline">{item.label}</span>
              </button>
            ))}
          </div>
          <span className="h-4 w-px bg-[#334155]" />
        </>
      )}

      <div className="flex items-center gap-1 px-1">
        {BOARD_DRAWING_COLORS.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => onChangeColor(c.value)}
            title={c.label}
            aria-label={`Couleur ${c.label}`}
            className={`w-5 h-5 rounded-full border-2 cursor-pointer transition-transform ${
              color === c.value ? 'border-white scale-110' : 'border-transparent opacity-75 hover:opacity-100'
            }`}
            style={{ backgroundColor: c.value }}
          />
        ))}
      </div>

      <span className="h-4 w-px bg-[#334155]" />

      <button
        type="button"
        onClick={() => onChangeWidth(width <= 2.8 ? 4 : width <= 4.5 ? 6 : 2.5)}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] text-[11px] font-semibold text-[#E2E8F0] cursor-pointer"
        title="Changer l’épaisseur du tracé"
      >
        <PenTool className="w-3 h-3" />
        <span>{width <= 2.8 ? 'Fin' : width <= 4.5 ? 'Moyen' : 'Épais'}</span>
      </button>

      <button
        type="button"
        disabled={strokeCount === 0}
        onClick={onUndo}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] disabled:opacity-40 text-[11px] font-semibold text-[#E2E8F0] cursor-pointer disabled:cursor-not-allowed"
        title="Annuler le dernier tracé"
      >
        <Undo2 className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Annuler</span>
      </button>

      <button
        type="button"
        disabled={strokeCount === 0}
        onClick={onClear}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#1E293B] hover:bg-[#7F1D1D]/70 disabled:opacity-40 text-[11px] font-semibold text-[#FCA5A5] cursor-pointer disabled:cursor-not-allowed"
        title="Effacer toutes les annotations"
      >
        <Trash2 className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Effacer</span>
      </button>
    </div>
  );
};

export interface BoardDrawingOverlayHandle {
  flushPendingStrokes: () => BoardDrawingStroke[];
}

interface BoardDrawingOverlayProps {
  drawings: BoardDrawingStroke[];
  interactive: boolean;
  activeTool?: BoardDrawingKind;
  activeColor?: string;
  activeWidth?: number;
  onChangeDrawings?: (nextDrawings: BoardDrawingStroke[]) => void;
  className?: string;
  children: React.ReactNode;
}

const buildStrokePathD = (
  stroke: BoardDrawingStroke,
  w: number,
  h: number,
  strokeWidthPx: number
): string => {
  const pts = stroke.points;
  if (pts.length === 0) return '';
  const px = (pt: BoardDrawingPoint) => ({
    x: (pt.x / 100) * w,
    y: (pt.y / 100) * h,
  });

  const p0 = px(pts[0]);
  if (pts.length === 1) {
    return `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} L ${(p0.x + 0.1).toFixed(1)} ${(p0.y + 0.1).toFixed(1)}`;
  }

  const lastPt = px(pts[pts.length - 1]);
  const kind = stroke.kind || 'freehand';

  if (kind === 'line') {
    return `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} L ${lastPt.x.toFixed(1)} ${lastPt.y.toFixed(1)}`;
  }

  if (kind === 'arrow') {
    const dx = lastPt.x - p0.x;
    const dy = lastPt.y - p0.y;
    const len = Math.hypot(dx, dy);
    let d = `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} L ${lastPt.x.toFixed(1)} ${lastPt.y.toFixed(1)}`;
    if (len >= 10) {
      const ang = Math.atan2(dy, dx);
      const head = Math.min(24, Math.max(10, strokeWidthPx * 3.2));
      const a1x = lastPt.x - head * Math.cos(ang - Math.PI / 6);
      const a1y = lastPt.y - head * Math.sin(ang - Math.PI / 6);
      const a2x = lastPt.x - head * Math.cos(ang + Math.PI / 6);
      const a2y = lastPt.y - head * Math.sin(ang + Math.PI / 6);
      d += ` M ${a1x.toFixed(1)} ${a1y.toFixed(1)} L ${lastPt.x.toFixed(1)} ${lastPt.y.toFixed(1)} L ${a2x.toFixed(1)} ${a2y.toFixed(1)}`;
    }
    return d;
  }

  if (kind === 'rect') {
    const x1 = Math.min(p0.x, lastPt.x);
    const y1 = Math.min(p0.y, lastPt.y);
    const x2 = Math.max(p0.x, lastPt.x);
    const y2 = Math.max(p0.y, lastPt.y);
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} L ${x1.toFixed(1)} ${y2.toFixed(1)} Z`;
  }

  if (kind === 'circle') {
    const cx = (p0.x + lastPt.x) / 2;
    const cy = (p0.y + lastPt.y) / 2;
    const rx = Math.max(2, Math.abs(lastPt.x - p0.x) / 2);
    const ry = Math.max(2, Math.abs(lastPt.y - p0.y) / 2);
    return `M ${(cx - rx).toFixed(1)} ${cy.toFixed(1)} A ${rx.toFixed(1)} ${ry.toFixed(1)} 0 1 0 ${(cx + rx).toFixed(1)} ${cy.toFixed(1)} A ${rx.toFixed(1)} ${ry.toFixed(1)} 0 1 0 ${(cx - rx).toFixed(1)} ${cy.toFixed(1)} Z`;
  }

  if (kind === 'triangle') {
    const minX = Math.min(p0.x, lastPt.x);
    const maxX = Math.max(p0.x, lastPt.x);
    const topY = Math.min(p0.y, lastPt.y);
    const botY = Math.max(p0.y, lastPt.y);
    const apexX = (minX + maxX) / 2;
    return `M ${apexX.toFixed(1)} ${topY.toFixed(1)} L ${maxX.toFixed(1)} ${botY.toFixed(1)} L ${minX.toFixed(1)} ${botY.toFixed(1)} Z`;
  }

  if (pts.length === 2) {
    return `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} L ${lastPt.x.toFixed(1)} ${lastPt.y.toFixed(1)}`;
  }

  let d = `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const cur = px(pts[i]);
    const nxt = px(pts[i + 1]);
    const midX = (cur.x + nxt.x) / 2;
    const midY = (cur.y + nxt.y) / 2;
    d += ` Q ${cur.x.toFixed(1)} ${cur.y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  d += ` L ${lastPt.x.toFixed(1)} ${lastPt.y.toFixed(1)}`;
  return d;
};

export const BoardDrawingOverlay = forwardRef<BoardDrawingOverlayHandle, BoardDrawingOverlayProps>(({
  drawings,
  interactive,
  activeTool = 'freehand',
  activeColor = '#38BDF8',
  activeWidth = 3.5,
  onChangeDrawings,
  className = '',
  children,
}, ref) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 480, h: 160 });
  const [draftStroke, setDraftStroke] = useState<BoardDrawingStroke | null>(null);
  const draftRef = useRef<BoardDrawingStroke | null>(null);
  const dragPtrRef = useRef<number | null>(null);
  const latestDrawingsRef = useRef<BoardDrawingStroke[]>(drawings);
  latestDrawingsRef.current = drawings;
  const latestOnChangeRef = useRef(onChangeDrawings);
  latestOnChangeRef.current = onChangeDrawings;
  const latestSizeRef = useRef(size);
  latestSizeRef.current = size;

  const updateContainerSize = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 10 && rect.height > 10) {
      setSize((prev) =>
        Math.abs(prev.w - rect.width) < 0.5 && Math.abs(prev.h - rect.height) < 0.5
          ? prev
          : { w: rect.width, h: rect.height }
      );
    }
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    updateContainerSize();
    const ro = new ResizeObserver(updateContainerSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [updateContainerSize]);

  // Prevent browser touch scrolling/pinch-zoom gestures from interrupting drawing strokes on mobile/tablet
  useEffect(() => {
    const el = svgRef.current;
    if (!interactive || !el) return;
    const blockTouch = (e: TouchEvent) => {
      e.preventDefault();
    };
    el.addEventListener('touchstart', blockTouch, { passive: false });
    el.addEventListener('touchmove', blockTouch, { passive: false });
    return () => {
      el.removeEventListener('touchstart', blockTouch);
      el.removeEventListener('touchmove', blockTouch);
    };
  }, [interactive]);

  const toPct = useCallback((clientX: number, clientY: number): BoardDrawingPoint => {
    const el = containerRef.current;
    if (!el) return { x: 50, y: 50 };
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, ((clientX - rect.left) / Math.max(1, rect.width)) * 100));
    const y = Math.max(0, Math.min(100, ((clientY - rect.top) / Math.max(1, rect.height)) * 100));
    return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
  }, []);

  const commitDraftStroke = useCallback((endPoint?: BoardDrawingPoint): BoardDrawingStroke[] => {
    dragPtrRef.current = null;
    const finalized = draftRef.current;
    draftRef.current = null;
    setDraftStroke(null);
    if (!finalized || finalized.points.length === 0) {
      return latestDrawingsRef.current;
    }
    let finalPoints = finalized.points;
    const strokeKind = finalized.kind || 'freehand';
    if (endPoint) {
      if (strokeKind !== 'freehand') {
        finalPoints = [finalPoints[0], endPoint];
      } else if (finalPoints.length < 380) {
        const last = finalPoints[finalPoints.length - 1];
        const dxPx = last ? ((endPoint.x - last.x) / 100) * latestSizeRef.current.w : 99;
        const dyPx = last ? ((endPoint.y - last.y) / 100) * latestSizeRef.current.h : 99;
        if (Math.hypot(dxPx, dyPx) >= 0.5) {
          finalPoints = [...finalPoints, endPoint];
        }
      }
    }
    const committed: BoardDrawingStroke = { ...finalized, points: finalPoints };
    const base = latestDrawingsRef.current;
    const next = base.some((d) => d.id === committed.id)
      ? base
      : [...base, committed].slice(-60);
    latestDrawingsRef.current = next;
    latestOnChangeRef.current?.(next);
    return next;
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      flushPendingStrokes: () => commitDraftStroke(),
    }),
    [commitDraftStroke]
  );

  // Global window listeners ensure a stroke ALWAYS commits even if the pointer leaves the SVG or loses capture
  useEffect(() => {
    if (!interactive) return;

    const handleWinMove = (e: PointerEvent) => {
      if (dragPtrRef.current !== e.pointerId || !draftRef.current) return;
      const pt = toPct(e.clientX, e.clientY);
      const pts = draftRef.current.points;
      const strokeKind = draftRef.current.kind || 'freehand';
      if (strokeKind !== 'freehand') {
        const nextStroke: BoardDrawingStroke = {
          ...draftRef.current,
          points: [pts[0], pt],
        };
        draftRef.current = nextStroke;
        setDraftStroke(nextStroke);
        return;
      }
      const last = pts[pts.length - 1];
      const dxPx = last ? ((pt.x - last.x) / 100) * latestSizeRef.current.w : 99;
      const dyPx = last ? ((pt.y - last.y) / 100) * latestSizeRef.current.h : 99;
      if (Math.hypot(dxPx, dyPx) >= 2.0 && pts.length < 380) {
        const nextStroke: BoardDrawingStroke = {
          ...draftRef.current,
          points: [...pts, pt],
        };
        draftRef.current = nextStroke;
        setDraftStroke(nextStroke);
      }
    };

    const handleWinEnd = (e: PointerEvent) => {
      if (dragPtrRef.current !== e.pointerId || !draftRef.current) return;
      const svg = svgRef.current;
      try {
        if (svg && svg.hasPointerCapture(e.pointerId)) {
          svg.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      commitDraftStroke(toPct(e.clientX, e.clientY));
    };

    const handleWinBlur = () => {
      if (draftRef.current) {
        commitDraftStroke();
      }
    };

    window.addEventListener('pointermove', handleWinMove);
    window.addEventListener('pointerup', handleWinEnd);
    window.addEventListener('pointercancel', handleWinEnd);
    window.addEventListener('blur', handleWinBlur);
    return () => {
      window.removeEventListener('pointermove', handleWinMove);
      window.removeEventListener('pointerup', handleWinEnd);
      window.removeEventListener('pointercancel', handleWinEnd);
      window.removeEventListener('blur', handleWinBlur);
    };
  }, [interactive, toPct, commitDraftStroke]);

  // If drawing mode gets toggled off mid-stroke, commit whatever was drawn instead of discarding it
  useEffect(() => {
    if (!interactive && draftRef.current) {
      commitDraftStroke();
    }
  }, [interactive, commitDraftStroke]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!interactive) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    if (draftRef.current) {
      commitDraftStroke();
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    dragPtrRef.current = e.pointerId;
    const pt = toPct(e.clientX, e.clientY);
    const created: BoardDrawingStroke = {
      id: `dr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      ...(activeTool !== 'freehand' ? { kind: activeTool } : {}),
      points: [pt],
      color: activeColor,
      width: activeWidth,
    };
    draftRef.current = created;
    setDraftStroke(created);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!interactive || dragPtrRef.current !== e.pointerId || !draftRef.current) return;
    e.preventDefault();
    const pt = toPct(e.clientX, e.clientY);
    const pts = draftRef.current.points;
    const strokeKind = draftRef.current.kind || 'freehand';
    if (strokeKind !== 'freehand') {
      const nextStroke: BoardDrawingStroke = {
        ...draftRef.current,
        points: [pts[0], pt],
      };
      draftRef.current = nextStroke;
      setDraftStroke(nextStroke);
      return;
    }
    const last = pts[pts.length - 1];
    const dxPx = last ? ((pt.x - last.x) / 100) * size.w : 99;
    const dyPx = last ? ((pt.y - last.y) / 100) * size.h : 99;
    if (Math.hypot(dxPx, dyPx) >= 2.0 && pts.length < 380) {
      const nextStroke: BoardDrawingStroke = {
        ...draftRef.current,
        points: [...pts, pt],
      };
      draftRef.current = nextStroke;
      setDraftStroke(nextStroke);
    }
  };

  const finishStroke = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!interactive || dragPtrRef.current !== e.pointerId || !draftRef.current) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    commitDraftStroke(toPct(e.clientX, e.clientY));
  };

  const allStrokes = draftStroke ? [...drawings, draftStroke] : drawings;
  const strokeScale = Math.max(0.55, Math.min(1.25, size.w / 540));

  return (
    <div
      ref={containerRef}
      onLoadCapture={updateContainerSize}
      className={`relative ${className}`}
    >
      {children}

      {(allStrokes.length > 0 || interactive) && (
        <svg
          ref={svgRef}
          viewBox={`0 0 ${Math.max(1, size.w)} ${Math.max(1, size.h)}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onLostPointerCapture={finishStroke}
          data-no-board-swipe={interactive ? 'true' : undefined}
          className={`absolute inset-0 w-full h-full overflow-visible ${
            interactive ? 'pointer-events-auto touch-none cursor-crosshair z-20' : 'pointer-events-none z-10'
          }`}
        >
          {allStrokes.map((stroke) => {
            const sw = Math.max(1.5, stroke.width * strokeScale);
            const d = buildStrokePathD(stroke, size.w, size.h, sw);
            if (!d) return null;
            return (
              <g key={stroke.id}>
                <path
                  d={d}
                  fill="none"
                  stroke="#060C1A"
                  strokeOpacity={0.5}
                  strokeWidth={sw + 2.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={d}
                  fill="none"
                  stroke={stroke.color}
                  strokeWidth={sw}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
});

BoardDrawingOverlay.displayName = 'BoardDrawingOverlay';

