import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Circle,
  Compass,
  CornerDownRight,
  Crosshair,
  Download,
  Eraser,
  FilePlus2,
  Grid,
  Minus,
  MousePointer,
  PenTool,
  Plus,
  Redo2,
  RotateCcw,
  Ruler,
  Shapes,
  Square,
  Trash2,
  Triangle,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import {
  buildCircumcircle,
  buildPerpendicularBisector,
  buildPolygonDiagonals,
  buildTriangleAltitude,
  cloneGeometryDocument,
  computeInteriorAngleDeg,
  createEmptyGeometryDocument,
  distBetween,
  exportGeometryDocumentToImage,
  findNearestSnapVertex,
  formatLengthCm,
  GEOMETRY_PRESETS,
  GEOMETRY_STAGE_H,
  GEOMETRY_STAGE_W,
  hitTestGeometryShape,
  makeGeoId,
  makeGeoPoint,
  nextAlphabetLabel,
  renderGeometryDocument,
  snapPointToGrid,
  type GeometryBackground,
  type GeometryDocument,
  type GeometryPoint,
  type GeometrySegmentCoding,
  type GeometryShape,
} from '../utils/geometryFigures';

export type GeometryStudioTool =
  | 'select'
  | 'point'
  | 'segment'
  | 'line'
  | 'vector'
  | 'triangle'
  | 'rect'
  | 'circle'
  | 'right_angle'
  | 'angle_arc'
  | 'label'
  | 'eraser';

interface GeometryStudioModalProps {
  open: boolean;
  initialDocument?: GeometryDocument | null;
  confirmLabel?: string;
  targetSummaryLabel?: string;
  hasExistingBoard?: boolean;
  allowTransparentBackground?: boolean;
  onClose: () => void;
  onConfirm: (doc: GeometryDocument, imageDataUrl: string, append: boolean) => void;
}

const GEO_COLORS = [
  { hex: '#38BDF8', label: 'Bleu' },
  { hex: '#34D399', label: 'Vert' },
  { hex: '#FBBF24', label: 'Jaune' },
  { hex: '#F472B6', label: 'Rose' },
  { hex: '#C084FC', label: 'Violet' },
  { hex: '#F8FAFC', label: 'Blanc / Noir' },
];

const CODING_CYCLE: GeometrySegmentCoding[] = ['none', 'tick1', 'tick2', 'tick3'];
const CODING_LABELS: Record<GeometrySegmentCoding, string> = {
  none: 'Sans',
  tick1: '/',
  tick2: '//',
  tick3: '///',
};

export const GeometryStudioModal: React.FC<GeometryStudioModalProps> = ({
  open,
  initialDocument = null,
  confirmLabel = 'Publier au tableau',
  targetSummaryLabel,
  hasExistingBoard = false,
  allowTransparentBackground = false,
  onClose,
  onConfirm,
}) => {
  const [doc, setDoc] = useState<GeometryDocument>(() =>
    initialDocument ? cloneGeometryDocument(initialDocument) : GEOMETRY_PRESETS[0].build('grid')
  );
  const [tool, setTool] = useState<GeometryStudioTool>('select');
  const [activeColor, setActiveColor] = useState<string>('#38BDF8');
  const [activeWidth, setActiveWidth] = useState<number>(3.5);
  const [activeDashed, setActiveDashed] = useState<boolean>(false);
  const [activeFilled, setActiveFilled] = useState<boolean>(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pendingLabelPrompt, setPendingLabelPrompt] = useState<{ x: number; y: number } | null>(null);
  const [labelInputDraft, setLabelInputDraft] = useState('');
  const [hudMeasureText, setHudMeasureText] = useState<string | null>(null);

  const [undoStack, setUndoStack] = useState<GeometryDocument[]>([]);
  const [redoStack, setRedoStack] = useState<GeometryDocument[]>([]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const docRef = useRef(doc);
  docRef.current = doc;

  // Multi-point click placement (for triangle / right_angle / angle_arc)
  const pendingPointsRef = useRef<GeometryPoint[]>([]);
  const pointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const activeSnapIdRef = useRef<string | null>(null);

  // Two-point drag state OR vertex/shape dragging
  const dragActionRef = useRef<
    | { kind: 'create_two_pt'; tool: GeometryStudioTool; p0: GeometryPoint; p1: GeometryPoint }
    | { kind: 'move_vertex'; shapeId: string; pointIdx: number; snapshotTaken: boolean }
    | {
        kind: 'move_shape';
        shapeId: string;
        startX: number;
        startY: number;
        origPoints: GeometryPoint[];
        snapshotTaken: boolean;
      }
    | null
  >(null);

  // Re-initialize document whenever modal opens
  useEffect(() => {
    if (!open) return;
    setDoc(
      initialDocument
        ? cloneGeometryDocument(initialDocument)
        : GEOMETRY_PRESETS[0].build('grid')
    );
    setSelectedId(null);
    setUndoStack([]);
    setRedoStack([]);
    setPendingLabelPrompt(null);
    pendingPointsRef.current = [];
    dragActionRef.current = null;
    setHudMeasureText(null);
  }, [open, initialDocument]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingPointsRef.current.length > 0 || pendingLabelPrompt) {
          pendingPointsRef.current = [];
          setPendingLabelPrompt(null);
          setHudMeasureText(null);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, pendingLabelPrompt]);

  const commitDocWithHistory = useCallback(
    (updater: (prev: GeometryDocument) => GeometryDocument) => {
      setDoc((prev) => {
        setUndoStack((u) => [...u.slice(-29), cloneGeometryDocument(prev)]);
        setRedoStack([]);
        return updater(prev);
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prevUndo) => {
      if (prevUndo.length === 0) return prevUndo;
      const last = prevUndo[prevUndo.length - 1];
      setRedoStack((r) => [...r, cloneGeometryDocument(docRef.current)]);
      setDoc(last);
      return prevUndo.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((prevRedo) => {
      if (prevRedo.length === 0) return prevRedo;
      const nxt = prevRedo[prevRedo.length - 1];
      setUndoStack((u) => [...u, cloneGeometryDocument(docRef.current)]);
      setDoc(nxt);
      return prevRedo.slice(0, -1);
    });
  }, []);

  const redrawStage = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, GEOMETRY_STAGE_W, GEOMETRY_STAGE_H);
    // For transparent background preview inside the dark modal, paint subtle checkerboard dark base
    if (doc.background === 'transparent') {
      ctx.save();
      ctx.fillStyle = '#091020';
      ctx.fillRect(0, 0, GEOMETRY_STAGE_W, GEOMETRY_STAGE_H);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      for (let gx = 40; gx < GEOMETRY_STAGE_W; gx += 40) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, GEOMETRY_STAGE_H);
        ctx.stroke();
      }
      for (let gy = 40; gy < GEOMETRY_STAGE_H; gy += 40) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(GEOMETRY_STAGE_W, gy);
        ctx.stroke();
      }
      ctx.restore();
    }

    renderGeometryDocument(ctx, doc, {
      selectedShapeId: selectedId,
      activeSnapVertexId: activeSnapIdRef.current,
    });

    // Draw interactive creation rubber-band preview
    const drag = dragActionRef.current;
    if (drag && drag.kind === 'create_two_pt') {
      const { p0, p1, tool: dTool } = drag;
      const previewDoc: GeometryDocument = {
        ...doc,
        background: 'transparent',
        shapes: [],
      };
      if (dTool === 'rect') {
        previewDoc.shapes.push({
          id: 'preview-rect',
          kind: 'polygon',
          points: [
            p0,
            makeGeoPoint(p1.x, p0.y),
            p1,
            makeGeoPoint(p0.x, p1.y),
          ],
          color: activeColor,
          strokeWidth: activeWidth,
          dashed: activeDashed,
          fillColor: activeFilled ? activeColor : null,
          rightAnglesAt: [0, 1, 2, 3],
          showVertices: true,
        });
      } else if (dTool === 'circle') {
        previewDoc.shapes.push({
          id: 'preview-circle',
          kind: 'circle',
          points: [p0, p1],
          color: activeColor,
          strokeWidth: activeWidth,
          dashed: activeDashed,
          fillColor: activeFilled ? activeColor : null,
          showVertices: true,
          showMeasures: true,
        });
      } else if (dTool === 'segment' || dTool === 'line' || dTool === 'vector') {
        previewDoc.shapes.push({
          id: 'preview-line',
          kind: dTool,
          points: [p0, p1],
          color: activeColor,
          strokeWidth: activeWidth,
          dashed: activeDashed,
          showVertices: true,
          showMeasures: dTool === 'segment',
        });
      }
      renderGeometryDocument(ctx, previewDoc, { hideTitleBanner: true });
    }

    // Draw multi-click construction preview (triangle / angles)
    const pending = pendingPointsRef.current;
    const cursor = pointerPosRef.current;
    if (pending.length > 0) {
      ctx.save();
      ctx.strokeStyle = activeColor;
      ctx.fillStyle = activeColor;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(pending[0].x, pending[0].y);
      for (let i = 1; i < pending.length; i++) {
        ctx.lineTo(pending[i].x, pending[i].y);
      }
      if (cursor) {
        ctx.lineTo(cursor.x, cursor.y);
        if (tool === 'triangle' && pending.length === 2) {
          ctx.lineTo(pending[0].x, pending[0].y);
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);
      for (const p of pending) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }, [activeColor, activeDashed, activeFilled, activeWidth, doc, selectedId, tool]);

  useEffect(() => {
    if (!open) return;
    redrawStage();
  }, [open, redrawStage]);

  const toStageCoords = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rawX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * GEOMETRY_STAGE_W;
    const rawY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * GEOMETRY_STAGE_H;
    return {
      x: Math.max(8, Math.min(GEOMETRY_STAGE_W - 8, rawX)),
      y: Math.max(8, Math.min(GEOMETRY_STAGE_H - 8, rawY)),
    };
  };

  const resolveSnappedCoords = (
    rawX: number,
    rawY: number,
    excludePointIds?: Set<string>
  ): { x: number; y: number; snappedVertex: GeometryPoint | null } => {
    const nearVertex = findNearestSnapVertex(docRef.current, rawX, rawY, 18, excludePointIds);
    if (nearVertex) {
      activeSnapIdRef.current = nearVertex.id;
      return { x: nearVertex.x, y: nearVertex.y, snappedVertex: nearVertex };
    }
    activeSnapIdRef.current = null;
    const gridPt = snapPointToGrid(rawX, rawY, docRef.current.snapToGrid);
    return { x: gridPt.x, y: gridPt.y, snappedVertex: null };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    const raw = toStageCoords(e);

    if (tool === 'eraser') {
      const hitIdx = [...doc.shapes]
        .reverse()
        .findIndex((sh) => hitTestGeometryShape(sh, raw.x, raw.y, 18));
      if (hitIdx !== -1) {
        const target = doc.shapes[doc.shapes.length - 1 - hitIdx];
        commitDocWithHistory((prev) => ({
          ...prev,
          shapes: prev.shapes.filter((s) => s.id !== target.id),
        }));
        if (selectedId === target.id) setSelectedId(null);
      }
      return;
    }

    if (tool === 'label') {
      setPendingLabelPrompt({ x: raw.x, y: raw.y });
      setLabelInputDraft('');
      return;
    }

    if (tool === 'select') {
      // First check if pointer hits any editable vertex handle of a shape
      for (let si = doc.shapes.length - 1; si >= 0; si--) {
        const sh = doc.shapes[si];
        for (let pi = 0; pi < sh.points.length; pi++) {
          const pt = sh.points[pi];
          if (Math.hypot(pt.x - raw.x, pt.y - raw.y) <= 18) {
            setSelectedId(sh.id);
            dragActionRef.current = {
              kind: 'move_vertex',
              shapeId: sh.id,
              pointIdx: pi,
              snapshotTaken: false,
            };
            return;
          }
        }
      }
      // Otherwise hit-test full shape body
      const hit = [...doc.shapes]
        .reverse()
        .find((sh) => hitTestGeometryShape(sh, raw.x, raw.y, 16));
      if (hit) {
        setSelectedId(hit.id);
        dragActionRef.current = {
          kind: 'move_shape',
          shapeId: hit.id,
          startX: raw.x,
          startY: raw.y,
          origPoints: hit.points.map((p) => ({ ...p })),
          snapshotTaken: false,
        };
      } else {
        setSelectedId(null);
      }
      return;
    }

    const snapped = resolveSnappedCoords(raw.x, raw.y);

    if (tool === 'point') {
      const lbl = nextAlphabetLabel(docRef.current);
      const created: GeometryShape = {
        id: makeGeoId('ptsh'),
        kind: 'point',
        points: [makeGeoPoint(snapped.x, snapped.y, lbl)],
        color: activeColor,
        strokeWidth: activeWidth,
        showVertices: true,
      };
      commitDocWithHistory((prev) => ({ ...prev, shapes: [...prev.shapes, created] }));
      setSelectedId(created.id);
      return;
    }

    if (tool === 'triangle' || tool === 'right_angle' || tool === 'angle_arc') {
      const pts = pendingPointsRef.current;
      const newPt = makeGeoPoint(
        snapped.x,
        snapped.y,
        tool === 'triangle'
          ? snapped.snappedVertex?.label ||
            (['A', 'B', 'C'][pts.length] ?? nextAlphabetLabel(docRef.current))
          : undefined
      );
      const nextPts = [...pts, newPt];
      if (nextPts.length < 3) {
        pendingPointsRef.current = nextPts;
        setHudMeasureText(
          tool === 'triangle'
            ? `Sommet ${nextPts.length}/3 placé — touchez le sommet suivant`
            : nextPts.length === 1
              ? 'Point 1/3 placé — touchez maintenant le SOMMET de l’angle'
              : 'Sommet placé (2/3) — touchez le second côté'
        );
        redrawStage();
      } else {
        pendingPointsRef.current = [];
        setHudMeasureText(null);
        if (tool === 'triangle') {
          const tri: GeometryShape = {
            id: makeGeoId('tri'),
            kind: 'polygon',
            points: nextPts,
            color: activeColor,
            strokeWidth: activeWidth,
            dashed: activeDashed,
            fillColor: activeFilled ? activeColor : null,
            fillOpacity: 0.1,
            showVertices: true,
          };
          commitDocWithHistory((prev) => ({ ...prev, shapes: [...prev.shapes, tri] }));
          setSelectedId(tri.id);
        } else if (tool === 'right_angle') {
          const ra: GeometryShape = {
            id: makeGeoId('ra'),
            kind: 'right_angle',
            points: nextPts,
            color: activeColor,
            strokeWidth: 2.5,
          };
          commitDocWithHistory((prev) => ({ ...prev, shapes: [...prev.shapes, ra] }));
          setSelectedId(ra.id);
        } else {
          const deg = computeInteriorAngleDeg(nextPts[0], nextPts[1], nextPts[2]);
          const arc: GeometryShape = {
            id: makeGeoId('ang'),
            kind: 'angle_arc',
            points: nextPts,
            color: activeColor,
            strokeWidth: 2.5,
            arcCount: 1,
            text: `${deg}°`,
            showMeasures: true,
          };
          commitDocWithHistory((prev) => ({ ...prev, shapes: [...prev.shapes, arc] }));
          setSelectedId(arc.id);
        }
      }
      return;
    }

    // Two-point drag tools: segment, line, vector, rect, circle
    const lblA =
      snapped.snappedVertex?.label ||
      (tool === 'circle' ? 'O' : tool === 'rect' ? 'A' : nextAlphabetLabel(docRef.current));
    const p0 = makeGeoPoint(snapped.x, snapped.y, lblA);
    dragActionRef.current = {
      kind: 'create_two_pt',
      tool,
      p0,
      p1: { ...p0, id: makeGeoId('pt'), label: undefined },
    };
    redrawStage();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const raw = toStageCoords(e);
    pointerPosRef.current = raw;

    const drag = dragActionRef.current;
    if (!drag) {
      if (pendingPointsRef.current.length > 0) {
        resolveSnappedCoords(raw.x, raw.y);
        redrawStage();
      }
      return;
    }

    if (drag.kind === 'create_two_pt') {
      const exclude = new Set([drag.p0.id]);
      const snapped = resolveSnappedCoords(raw.x, raw.y, exclude);
      drag.p1 = makeGeoPoint(snapped.x, snapped.y);
      const dist = distBetween(drag.p0, drag.p1);
      if (drag.tool === 'circle') {
        setHudMeasureText(`Rayon R = ${formatLengthCm(dist)}`);
      } else if (drag.tool === 'rect') {
        const w = Math.abs(drag.p1.x - drag.p0.x);
        const h = Math.abs(drag.p1.y - drag.p0.y);
        setHudMeasureText(`${formatLengthCm(w)} × ${formatLengthCm(h)}`);
      } else {
        setHudMeasureText(`Longueur = ${formatLengthCm(dist)}`);
      }
      redrawStage();
      return;
    }

    if (drag.kind === 'move_vertex') {
      const targetShape = docRef.current.shapes.find((s) => s.id === drag.shapeId);
      const targetPt = targetShape?.points[drag.pointIdx];
      const exclude = new Set<string>(targetPt ? [targetPt.id] : []);
      const snapped = resolveSnappedCoords(raw.x, raw.y, exclude);

      if (!drag.snapshotTaken) {
        drag.snapshotTaken = true;
        setUndoStack((u) => [...u.slice(-29), cloneGeometryDocument(docRef.current)]);
        setRedoStack([]);
      }
      setDoc((prev) => ({
        ...prev,
        shapes: prev.shapes.map((sh) => {
          if (sh.id !== drag.shapeId) return sh;
          const nextPts = sh.points.slice();
          nextPts[drag.pointIdx] = { ...nextPts[drag.pointIdx], x: snapped.x, y: snapped.y };
          return { ...sh, points: nextPts };
        }),
      }));
      return;
    }

    if (drag.kind === 'move_shape') {
      const dx = raw.x - drag.startX;
      const dy = raw.y - drag.startY;
      if (!drag.snapshotTaken && Math.hypot(dx, dy) > 2) {
        drag.snapshotTaken = true;
        setUndoStack((u) => [...u.slice(-29), cloneGeometryDocument(docRef.current)]);
        setRedoStack([]);
      }
      setDoc((prev) => ({
        ...prev,
        shapes: prev.shapes.map((sh) => {
          if (sh.id !== drag.shapeId) return sh;
          const nextPts = drag.origPoints.map((op) => ({
            ...op,
            x: Math.round((op.x + dx) * 10) / 10,
            y: Math.round((op.y + dy) * 10) / 10,
          }));
          return { ...sh, points: nextPts };
        }),
      }));
    }
  };

  const handlePointerUp = () => {
    activeSnapIdRef.current = null;
    const drag = dragActionRef.current;
    dragActionRef.current = null;
    if (!drag) return;

    if (drag.kind === 'create_two_pt') {
      setHudMeasureText(null);
      const { p0, p1, tool: dTool } = drag;
      const len = distBetween(p0, p1);
      if (len < 16) {
        redrawStage();
        return;
      }

      if (dTool === 'rect') {
        const minX = Math.min(p0.x, p1.x);
        const maxX = Math.max(p0.x, p1.x);
        const minY = Math.min(p0.y, p1.y);
        const maxY = Math.max(p0.y, p1.y);
        if (maxX - minX < 18 || maxY - minY < 18) {
          redrawStage();
          return;
        }
        const rectShape: GeometryShape = {
          id: makeGeoId('rect'),
          kind: 'polygon',
          points: [
            makeGeoPoint(minX, minY, 'A'),
            makeGeoPoint(maxX, minY, 'B'),
            makeGeoPoint(maxX, maxY, 'C'),
            makeGeoPoint(minX, maxY, 'D'),
          ],
          color: activeColor,
          strokeWidth: activeWidth,
          dashed: activeDashed,
          fillColor: activeFilled ? activeColor : null,
          fillOpacity: 0.1,
          showVertices: true,
          rightAnglesAt: [0, 1, 2, 3],
        };
        commitDocWithHistory((prev) => ({ ...prev, shapes: [...prev.shapes, rectShape] }));
        setSelectedId(rectShape.id);
      } else if (dTool === 'circle') {
        const circ: GeometryShape = {
          id: makeGeoId('circ'),
          kind: 'circle',
          points: [p0, { ...p1, label: 'M' }],
          color: activeColor,
          strokeWidth: activeWidth,
          dashed: activeDashed,
          fillColor: activeFilled ? activeColor : null,
          fillOpacity: 0.08,
          showVertices: true,
        };
        commitDocWithHistory((prev) => ({ ...prev, shapes: [...prev.shapes, circ] }));
        setSelectedId(circ.id);
      } else if (dTool === 'segment' || dTool === 'line' || dTool === 'vector') {
        const existingLbls = new Set(
          docRef.current.shapes.flatMap((s) => s.points.map((pt) => pt.label || ''))
        );
        existingLbls.add(p0.label || '');
        const bLbl =
          'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
            .split('')
            .find((ch) => !existingLbls.has(ch)) || 'B';
        const seg: GeometryShape = {
          id: makeGeoId(dTool),
          kind: dTool,
          points: [p0, { ...p1, label: bLbl }],
          color: activeColor,
          strokeWidth: activeWidth,
          dashed: activeDashed,
          showVertices: true,
        };
        commitDocWithHistory((prev) => ({ ...prev, shapes: [...prev.shapes, seg] }));
        setSelectedId(seg.id);
      }
    }
  };

  const selectedShape = useMemo(
    () => doc.shapes.find((s) => s.id === selectedId) ?? null,
    [doc.shapes, selectedId]
  );

  const updateSelectedShape = (updater: (sh: GeometryShape) => GeometryShape) => {
    if (!selectedId) return;
    commitDocWithHistory((prev) => ({
      ...prev,
      shapes: prev.shapes.map((sh) => (sh.id === selectedId ? updater(sh) : sh)),
    }));
  };

  const applyPreset = (presetId: string) => {
    const preset = GEOMETRY_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const built = preset.build(doc.background);
    commitDocWithHistory(() => built);
    setSelectedId(built.shapes[0]?.id ?? null);
    setTool('select');
  };

  const handleConfirmSubmit = (append: boolean) => {
    const cleanDoc = cloneGeometryDocument(doc);
    const imgUrl = exportGeometryDocumentToImage(cleanDoc, 'image/jpeg');
    if (!imgUrl) return;
    onConfirm(cleanDoc, imgUrl, append);
    onClose();
  };

  const handleDownloadPng = () => {
    const pngUrl = exportGeometryDocumentToImage(doc, 'image/png');
    if (!pngUrl) return;
    const a = document.createElement('a');
    a.href = pngUrl;
    a.download = `${(doc.title || 'figure-geometrique').toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  if (!open) return null;

  const toolItems: Array<{ id: GeometryStudioTool; label: string; icon: React.ReactNode }> = [
    { id: 'select', label: 'Déplacer', icon: <MousePointer className="w-3.5 h-3.5" /> },
    { id: 'point', label: 'Point', icon: <Crosshair className="w-3.5 h-3.5" /> },
    { id: 'segment', label: 'Segment', icon: <Minus className="w-3.5 h-3.5" /> },
    { id: 'line', label: 'Droite', icon: <Ruler className="w-3.5 h-3.5" /> },
    { id: 'vector', label: 'Vecteur', icon: <ArrowUpRight className="w-3.5 h-3.5" /> },
    { id: 'triangle', label: 'Triangle', icon: <Triangle className="w-3.5 h-3.5" /> },
    { id: 'rect', label: 'Rectangle', icon: <Square className="w-3.5 h-3.5" /> },
    { id: 'circle', label: 'Cercle', icon: <Circle className="w-3.5 h-3.5" /> },
    { id: 'right_angle', label: 'Angle 90°', icon: <CornerDownRight className="w-3.5 h-3.5" /> },
    { id: 'angle_arc', label: 'Angle', icon: <Compass className="w-3.5 h-3.5" /> },
    { id: 'label', label: 'Texte', icon: <Type className="w-3.5 h-3.5" /> },
    { id: 'eraser', label: 'Gomme', icon: <Eraser className="w-3.5 h-3.5" /> },
  ];

  const bgChoices: Array<{ id: GeometryBackground; label: string }> = [
    { id: 'grid', label: 'Quadrillé' },
    { id: 'axes', label: 'Repère O,x,y' },
    { id: 'slate', label: 'Sombre' },
    { id: 'light', label: 'Blanc' },
    ...(allowTransparentBackground ? [{ id: 'transparent' as const, label: 'Transparent' }] : []),
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Atelier de construction de figures géométriques"
      onClick={onClose}
      className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-7xl max-h-[95dvh] rounded-2xl bg-[#131C31] border border-[#26334D] shadow-2xl flex flex-col overflow-hidden text-[#F8FAFC]"
      >
        {/* Top Studio Bar */}
        <div className="px-3.5 sm:px-5 py-2.5 bg-[#162038] border-b border-[#26334D] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-[#0C4A6E]/70 border border-[#38BDF8]/45 flex items-center justify-center shrink-0">
              <Shapes className="w-5 h-5 text-[#38BDF8]" />
            </div>
            <div className="min-w-0 flex-1 max-w-md">
              <input
                type="text"
                maxLength={80}
                value={doc.title}
                onChange={(e) => setDoc((prev) => ({ ...prev, title: e.target.value }))}
                placeholder="Titre de la figure géométrique…"
                aria-label="Titre de la figure"
                className="w-full px-2.5 py-1 rounded-lg bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm font-bold text-[#F8FAFC]"
              />
              {targetSummaryLabel && (
                <p className="text-[11px] text-[#94A3B8] truncate mt-0.5">{targetSummaryLabel}</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="Annuler"
              className="p-2 rounded-lg bg-[#0B1120] border border-[#334155] text-[#CBD5E1] hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="Rétablir"
              className="p-2 rounded-lg bg-[#0B1120] border border-[#334155] text-[#CBD5E1] hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <Redo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleDownloadPng}
              title="Télécharger la figure en PNG"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span className="hidden sm:inline">PNG</span>
            </button>
            <button
              type="button"
              onClick={() =>
                commitDocWithHistory((prev) =>
                  createEmptyGeometryDocument(prev.title, prev.background)
                )
              }
              title="Tout effacer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0B1120] hover:bg-[#450A0A]/70 border border-[#334155] text-xs font-semibold text-[#FCA5A5] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Vider</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer l’atelier géométrie"
              className="p-2 rounded-lg bg-[#1E293B] hover:bg-[#334155] text-[#CBD5E1] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Construction Tools Ribbon */}
        <div className="px-3.5 py-2 bg-[#0F172A] border-b border-[#26334D] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1">
            {toolItems.map((it) => {
              const active = tool === it.id;
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => {
                    pendingPointsRef.current = [];
                    setHudMeasureText(null);
                    setTool(it.id);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0284C7] text-white shadow'
                      : 'bg-[#131C31] hover:bg-[#1E293B] text-[#CBD5E1] border border-[#26334D]'
                  }`}
                >
                  {it.icon}
                  <span>{it.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Colors */}
            <div className="flex items-center gap-1 bg-[#131C31] border border-[#26334D] rounded-lg p-1">
              {GEO_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  title={c.label}
                  aria-label={c.label}
                  onClick={() => {
                    setActiveColor(c.hex);
                    if (selectedShape) {
                      updateSelectedShape((sh) => ({
                        ...sh,
                        color: c.hex,
                        fillColor: sh.fillColor ? c.hex : null,
                      }));
                    }
                  }}
                  className={`w-5 h-5 rounded-full border cursor-pointer transition-transform ${
                    (selectedShape?.color || activeColor) === c.hex
                      ? 'border-white scale-110 ring-2 ring-[#38BDF8]/60'
                      : 'border-[#475569]'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                const nextDashed = !(selectedShape ? Boolean(selectedShape.dashed) : activeDashed);
                setActiveDashed(nextDashed);
                if (selectedShape) {
                  updateSelectedShape((sh) => ({ ...sh, dashed: nextDashed }));
                }
              }}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                (selectedShape ? selectedShape.dashed : activeDashed)
                  ? 'bg-[#0C4A6E] border-[#38BDF8] text-white'
                  : 'bg-[#131C31] border-[#334155] text-[#CBD5E1]'
              }`}
            >
              Pointillés
            </button>

            <button
              type="button"
              onClick={() =>
                setDoc((prev) => ({ ...prev, snapToGrid: !prev.snapToGrid }))
              }
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                doc.snapToGrid
                  ? 'bg-[#064E3B] border-[#34D399] text-[#A7F3D0]'
                  : 'bg-[#131C31] border-[#334155] text-[#94A3B8]'
              }`}
              title="Aimanter les points aux nœuds de la grille et aux sommets existants"
            >
              <Grid className="w-3.5 h-3.5" />
              <span>Aimant</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setDoc((prev) => ({ ...prev, showAutoMeasures: !prev.showAutoMeasures }))
              }
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                doc.showAutoMeasures
                  ? 'bg-[#4C1D95] border-[#A78BFA] text-[#EDE9FE]'
                  : 'bg-[#131C31] border-[#334155] text-[#94A3B8]'
              }`}
              title="Afficher automatiquement les longueurs et mesures sur toute la figure"
            >
              <Ruler className="w-3.5 h-3.5" />
              <span>Mesures</span>
            </button>
          </div>
        </div>

        {/* Main Two-Zone Workspace */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left: Interactive 16:9 Canvas */}
          <div className="flex-1 min-h-0 bg-[#060B18] p-2 sm:p-3 flex flex-col items-center justify-center relative overflow-hidden">
            <canvas
              ref={canvasRef}
              width={GEOMETRY_STAGE_W}
              height={GEOMETRY_STAGE_H}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="max-w-full max-h-full aspect-video rounded-xl border border-[#26334D] shadow-2xl touch-none select-none cursor-crosshair"
              style={{
                cursor:
                  tool === 'select'
                    ? 'default'
                    : tool === 'eraser'
                      ? 'cell'
                      : 'crosshair',
              }}
            />

            {hudMeasureText && (
              <div className="pointer-events-none absolute top-5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-lg bg-[#0F172A]/95 border border-[#38BDF8]/60 text-xs font-mono font-bold text-[#E0F2FE] shadow-lg tabular-nums">
                {hudMeasureText}
              </div>
            )}

            {pendingLabelPrompt && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = labelInputDraft.trim();
                  if (clean) {
                    const lblShape: GeometryShape = {
                      id: makeGeoId('lbl'),
                      kind: 'label',
                      points: [makeGeoPoint(pendingLabelPrompt.x, pendingLabelPrompt.y)],
                      color: activeColor,
                      strokeWidth: 2,
                      text: clean,
                      fontSize: 26,
                    };
                    commitDocWithHistory((prev) => ({
                      ...prev,
                      shapes: [...prev.shapes, lblShape],
                    }));
                    setSelectedId(lblShape.id);
                  }
                  setPendingLabelPrompt(null);
                  setLabelInputDraft('');
                }}
                className="absolute bottom-5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-xl bg-[#0F172A] border border-[#38BDF8] px-3 py-2 shadow-2xl"
              >
                <input
                  type="text"
                  autoFocus
                  maxLength={40}
                  value={labelInputDraft}
                  onChange={(e) => setLabelInputDraft(e.target.value)}
                  placeholder="Ex : 5 cm, (d), x + 3…"
                  className="px-2.5 py-1 rounded-lg bg-[#0B1120] border border-[#334155] text-xs text-white outline-none w-48"
                />
                <button
                  type="submit"
                  className="px-3 py-1 rounded-lg bg-[#0284C7] hover:bg-[#0EA5E9] text-xs font-bold text-white cursor-pointer"
                >
                  Placer
                </button>
                <button
                  type="button"
                  onClick={() => setPendingLabelPrompt(null)}
                  className="p-1 text-[#94A3B8] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </form>
            )}
          </div>

          {/* Right: Presets + Selected Element Inspector */}
          <aside className="w-full lg:w-80 xl:w-96 shrink-0 bg-[#131C31] border-t lg:border-t-0 lg:border-l border-[#26334D] p-3 overflow-y-auto space-y-4 max-h-[38vh] lg:max-h-none">
            {/* Background & Grid Mode */}
            <div className="space-y-1.5">
              <span className="text-xs font-bold text-[#CBD5E1]">Fond du plan</span>
              <div className="flex flex-wrap gap-1">
                {bgChoices.map((bg) => (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() => setDoc((prev) => ({ ...prev, background: bg.id }))}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                      doc.background === bg.id
                        ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                        : 'bg-[#0B1120] border-[#334155] text-[#CBD5E1]'
                    }`}
                  >
                    {bg.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Selected Element Inspector */}
            {selectedShape ? (
              <div className="rounded-xl bg-[#0B1120] border border-[#38BDF8]/50 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#38BDF8]">
                    Élément sélectionné
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      commitDocWithHistory((prev) => ({
                        ...prev,
                        shapes: prev.shapes.filter((s) => s.id !== selectedShape.id),
                      }));
                      setSelectedId(null);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#7F1D1D]/70 hover:bg-[#991B1B] text-[11px] font-bold text-[#FECACA] cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Supprimer</span>
                  </button>
                </div>

                {/* Polygon & Segment Options */}
                {(selectedShape.kind === 'polygon' || selectedShape.kind === 'circle') && (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateSelectedShape((sh) => ({
                          ...sh,
                          fillColor: sh.fillColor ? null : sh.color,
                        }))
                      }
                      className={`px-2 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                        selectedShape.fillColor
                          ? 'bg-[#0284C7]/30 border-[#38BDF8] text-[#BAE6FD]'
                          : 'bg-[#131C31] border-[#334155] text-[#94A3B8]'
                      }`}
                    >
                      Remplissage
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateSelectedShape((sh) => ({
                          ...sh,
                          showMeasures: !sh.showMeasures,
                        }))
                      }
                      className={`px-2 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                        selectedShape.showMeasures
                          ? 'bg-[#059669]/30 border-[#34D399] text-[#A7F3D0]'
                          : 'bg-[#131C31] border-[#334155] text-[#94A3B8]'
                      }`}
                    >
                      Longueurs
                    </button>
                    {selectedShape.kind === 'polygon' && (
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedShape((sh) => ({
                            ...sh,
                            showAngles: !sh.showAngles,
                          }))
                        }
                        className={`px-2 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                          selectedShape.showAngles
                            ? 'bg-[#7C3AED]/30 border-[#A78BFA] text-[#DDD6FE]'
                            : 'bg-[#131C31] border-[#334155] text-[#94A3B8]'
                        }`}
                      >
                        Angles (°)
                      </button>
                    )}
                  </div>
                )}

                {/* Coding ticks for segment / polygon */}
                {(selectedShape.kind === 'segment' || selectedShape.kind === 'polygon') && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-[#94A3B8]">
                      Codage d&apos;égalité des côtés :
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {selectedShape.kind === 'segment' ? (
                        CODING_CYCLE.map((code) => (
                          <button
                            key={code}
                            type="button"
                            onClick={() =>
                              updateSelectedShape((sh) => ({ ...sh, codings: [code] }))
                            }
                            className={`px-2 py-1 rounded border text-[11px] font-bold cursor-pointer ${
                              (selectedShape.codings?.[0] || 'none') === code
                                ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                                : 'bg-[#131C31] border-[#334155] text-[#CBD5E1]'
                            }`}
                          >
                            {CODING_LABELS[code]}
                          </button>
                        ))
                      ) : (
                        selectedShape.points.map((pt, idx) => {
                          const nextPt =
                            selectedShape.points[(idx + 1) % selectedShape.points.length];
                          const curCode = selectedShape.codings?.[idx] || 'none';
                          return (
                            <button
                              key={pt.id}
                              type="button"
                              onClick={() => {
                                const nextCode =
                                  CODING_CYCLE[
                                    (CODING_CYCLE.indexOf(curCode) + 1) % CODING_CYCLE.length
                                  ];
                                updateSelectedShape((sh) => {
                                  const arr = sh.points.map((_, i) => sh.codings?.[i] || 'none');
                                  arr[idx] = nextCode;
                                  return { ...sh, codings: arr };
                                });
                              }}
                              className="px-2 py-1 rounded bg-[#131C31] border border-[#334155] hover:border-[#38BDF8] text-[11px] font-semibold text-[#E2E8F0] cursor-pointer"
                            >
                              [{pt.label || `S${idx + 1}`}
                              {nextPt.label || `S${((idx + 1) % selectedShape.points.length) + 1}`}] :{' '}
                              <span className="text-[#38BDF8]">{CODING_LABELS[curCode]}</span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {/* Right angle toggles on polygon vertices */}
                {selectedShape.kind === 'polygon' && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-[#94A3B8]">
                      Symbole angle droit (┐) :
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {selectedShape.points.map((pt, idx) => {
                        const active = selectedShape.rightAnglesAt?.includes(idx) ?? false;
                        return (
                          <button
                            key={pt.id}
                            type="button"
                            onClick={() =>
                              updateSelectedShape((sh) => {
                                const cur = new Set(sh.rightAnglesAt ?? []);
                                if (cur.has(idx)) cur.delete(idx);
                                else cur.add(idx);
                                return { ...sh, rightAnglesAt: [...cur] };
                              })
                            }
                            className={`px-2 py-0.5 rounded border text-[11px] font-bold cursor-pointer ${
                              active
                                ? 'bg-[#059669] border-[#34D399] text-white'
                                : 'bg-[#131C31] border-[#334155] text-[#CBD5E1]'
                            }`}
                          >
                            {pt.label || `S${idx + 1}`} ┐
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Vertex Label Rename */}
                {selectedShape.kind !== 'right_angle' && selectedShape.points.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-[#94A3B8]">
                      Noms des points / texte :
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedShape.kind === 'label' ||
                      selectedShape.kind === 'segment' ||
                      selectedShape.kind === 'line' ||
                      selectedShape.kind === 'angle_arc' ? (
                        <input
                          type="text"
                          maxLength={32}
                          value={selectedShape.text ?? ''}
                          onChange={(e) =>
                            updateSelectedShape((sh) => ({ ...sh, text: e.target.value }))
                          }
                          placeholder={
                            selectedShape.kind === 'segment'
                              ? 'Mesure libre (ex: 5 cm)'
                              : 'Texte / notation…'
                          }
                          className="w-full px-2 py-1 rounded bg-[#131C31] border border-[#334155] text-xs text-white outline-none"
                        />
                      ) : null}

                      {selectedShape.kind !== 'label' &&
                        selectedShape.points.map((pt, idx) => (
                          <input
                            key={pt.id}
                            type="text"
                            maxLength={5}
                            value={pt.label ?? ''}
                            onChange={(e) =>
                              updateSelectedShape((sh) => {
                                const nextPts = sh.points.slice();
                                nextPts[idx] = { ...nextPts[idx], label: e.target.value };
                                return { ...sh, points: nextPts };
                              })
                            }
                            aria-label={`Nom point ${idx + 1}`}
                            placeholder={`P${idx + 1}`}
                            className="w-11 px-1.5 py-1 rounded bg-[#131C31] border border-[#334155] focus:border-[#38BDF8] text-center text-xs font-bold text-[#F8FAFC] outline-none"
                          />
                        ))}
                    </div>
                  </div>
                )}

                {/* 1-Click Classroom Geometry Constructions */}
                {(selectedShape.kind === 'segment' || selectedShape.kind === 'polygon') && (
                  <div className="pt-1 border-t border-[#1E293B] space-y-1">
                    <div className="text-[11px] font-semibold text-[#FBBF24]">
                      Constructions rapides :
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedShape.kind === 'segment' && (
                        <button
                          type="button"
                          onClick={() => {
                            const added = buildPerpendicularBisector(selectedShape);
                            if (added.length > 0) {
                              commitDocWithHistory((prev) => ({
                                ...prev,
                                shapes: [...prev.shapes, ...added],
                              }));
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#78350F]/60 hover:bg-[#92400E] border border-[#FBBF24]/50 text-[11px] font-bold text-[#FEF3C7] cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Médiatrice</span>
                        </button>
                      )}
                      {selectedShape.kind === 'polygon' && selectedShape.points.length === 3 && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              const added = buildTriangleAltitude(selectedShape);
                              if (added.length > 0) {
                                commitDocWithHistory((prev) => ({
                                  ...prev,
                                  shapes: [...prev.shapes, ...added],
                                }));
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#064E3B]/70 hover:bg-[#047857] border border-[#34D399]/50 text-[11px] font-bold text-[#D1FAE5] cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Hauteur (A)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const cc = buildCircumcircle(selectedShape);
                              if (cc) {
                                commitDocWithHistory((prev) => ({
                                  ...prev,
                                  shapes: [...prev.shapes, cc],
                                }));
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#4C1D95]/70 hover:bg-[#6D28D9] border border-[#C084FC]/50 text-[11px] font-bold text-[#EDE9FE] cursor-pointer"
                          >
                            <Circle className="w-3 h-3" />
                            <span>Cercle circonscrit</span>
                          </button>
                        </>
                      )}
                      {selectedShape.kind === 'polygon' && selectedShape.points.length >= 4 && (
                        <button
                          type="button"
                          onClick={() => {
                            const diags = buildPolygonDiagonals(selectedShape);
                            if (diags.length > 0) {
                              commitDocWithHistory((prev) => ({
                                ...prev,
                                shapes: [...prev.shapes, ...diags],
                              }));
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#78350F]/60 hover:bg-[#92400E] border border-[#FBBF24]/50 text-[11px] font-bold text-[#FEF3C7] cursor-pointer"
                        >
                          <PenTool className="w-3 h-3" />
                          <span>Diagonales</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl bg-[#0B1120] border border-[#1E293B] p-2.5 text-[11px] text-[#94A3B8] leading-relaxed">
                Glissez directement les sommets (A, B, C…) pour ajuster une figure ou choisissez un modèle ci-dessous.
              </div>
            )}

            {/* Presets Gallery */}
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-[#CBD5E1]">Figures prêtes à l&apos;emploi</div>
              <div className="grid grid-cols-2 gap-1.5">
                {GEOMETRY_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.id)}
                    className="text-left rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#26334D] hover:border-[#38BDF8]/60 px-2.5 py-2 transition-colors cursor-pointer"
                  >
                    <div className="text-[11px] font-bold text-[#F8FAFC] truncate">
                      {preset.label}
                    </div>
                    <div className="text-[10px] text-[#94A3B8] truncate">{preset.subtitle}</div>
                  </button>
                ))}
              </div>
            </div>
          </aside>
        </div>

        {/* Footer Action Bar */}
        <div className="px-4 py-2.5 bg-[#162038] border-t border-[#26334D] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-[#94A3B8]">
            {doc.shapes.length} élément{doc.shapes.length > 1 ? 's' : ''} sur la figure · Rendu vectoriel net
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-[#0B1120] border border-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
            >
              Annuler
            </button>
            {hasExistingBoard ? (
              <>
                <button
                  type="button"
                  onClick={() => handleConfirmSubmit(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1E293B] hover:bg-[#334155] border border-[#475569] text-xs font-bold text-white cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Remplacer le tableau</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirmSubmit(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#10B981] text-xs font-bold text-white shadow cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>Ajouter une page</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => handleConfirmSubmit(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#10B981] text-xs sm:text-sm font-bold text-white shadow cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{confirmLabel}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
