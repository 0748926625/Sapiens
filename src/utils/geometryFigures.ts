export type GeometryBackground = 'slate' | 'light' | 'grid' | 'axes' | 'transparent';

export type GeometrySegmentCoding = 'none' | 'tick1' | 'tick2' | 'tick3';

export type GeometryShapeKind =
  | 'point'
  | 'segment'
  | 'line'
  | 'ray'
  | 'vector'
  | 'polygon'
  | 'circle'
  | 'right_angle'
  | 'angle_arc'
  | 'label';

export interface GeometryPoint {
  id: string;
  x: number; // Stage coordinate 0..1280
  y: number; // Stage coordinate 0..720
  label?: string;
}

export interface GeometryShape {
  id: string;
  kind: GeometryShapeKind;
  points: GeometryPoint[];
  color: string;
  strokeWidth: number;
  dashed?: boolean;
  fillColor?: string | null;
  fillOpacity?: number;
  showVertices?: boolean;
  showMeasures?: boolean;
  showAngles?: boolean;
  codings?: GeometrySegmentCoding[];
  rightAnglesAt?: number[];
  arcCount?: 1 | 2;
  text?: string;
  fontSize?: number;
}

export interface GeometryDocument {
  title: string;
  background: GeometryBackground;
  snapToGrid: boolean;
  showAutoMeasures: boolean;
  shapes: GeometryShape[];
}

export const GEOMETRY_STAGE_W = 1280;
export const GEOMETRY_STAGE_H = 720;
export const GEOMETRY_GRID_STEP = 40;
export const GEOMETRY_SNAP_STEP = 20;

export const makeGeoId = (prefix = 'g'): string =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export const makeGeoPoint = (x: number, y: number, label?: string): GeometryPoint => ({
  id: makeGeoId('pt'),
  x: Math.round(x * 10) / 10,
  y: Math.round(y * 10) / 10,
  label,
});

export const cloneGeometryDocument = (doc: GeometryDocument): GeometryDocument => ({
  ...doc,
  shapes: doc.shapes.map((sh) => ({
    ...sh,
    points: sh.points.map((p) => ({ ...p })),
    codings: sh.codings ? [...sh.codings] : undefined,
    rightAnglesAt: sh.rightAnglesAt ? [...sh.rightAnglesAt] : undefined,
  })),
});

export function createEmptyGeometryDocument(
  title = 'Figure géométrique',
  background: GeometryBackground = 'grid'
): GeometryDocument {
  return {
    title,
    background,
    snapToGrid: true,
    showAutoMeasures: false,
    shapes: [],
  };
}

export function distBetween(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** 80 px = 1 cm (2 grid squares of 40px) for school-friendly measurements */
export function formatLengthCm(px: number): string {
  const cm = px / 80;
  const rounded = Math.round(cm * 10) / 10;
  return `${String(rounded).replace('.', ',')} cm`;
}

export function computeInteriorAngleDeg(
  a: { x: number; y: number },
  v: { x: number; y: number },
  b: { x: number; y: number }
): number {
  const v1x = a.x - v.x;
  const v1y = a.y - v.y;
  const v2x = b.x - v.x;
  const v2y = b.y - v.y;
  const len1 = Math.hypot(v1x, v1y);
  const len2 = Math.hypot(v2x, v2y);
  if (len1 < 1e-3 || len2 < 1e-3) return 0;
  const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (len1 * len2)));
  return Math.round((Math.acos(cos) * 180) / Math.PI);
}

const VERTEX_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function nextAlphabetLabel(doc: GeometryDocument): string {
  const used = new Set<string>();
  for (const sh of doc.shapes) {
    for (const pt of sh.points) {
      if (pt.label && pt.label.trim()) used.add(pt.label.trim());
    }
  }
  for (let i = 0; i < VERTEX_LETTERS.length; i++) {
    const ch = VERTEX_LETTERS[i];
    if (!used.has(ch)) return ch;
  }
  for (let i = 0; i < VERTEX_LETTERS.length; i++) {
    const ch = `${VERTEX_LETTERS[i]}'`;
    if (!used.has(ch)) return ch;
  }
  return `P${used.size + 1}`;
}

export function snapPointToGrid(x: number, y: number, enabled: boolean): { x: number; y: number } {
  if (!enabled) return { x, y };
  return {
    x: Math.round(x / GEOMETRY_SNAP_STEP) * GEOMETRY_SNAP_STEP,
    y: Math.round(y / GEOMETRY_SNAP_STEP) * GEOMETRY_SNAP_STEP,
  };
}

export function findNearestSnapVertex(
  doc: GeometryDocument,
  x: number,
  y: number,
  maxDistPx = 16,
  excludePointIds?: Set<string>
): GeometryPoint | null {
  let best: GeometryPoint | null = null;
  let bestDist = maxDistPx;
  for (const sh of doc.shapes) {
    if (sh.kind === 'label' || sh.kind === 'right_angle' || sh.kind === 'angle_arc') continue;
    for (const pt of sh.points) {
      if (excludePointIds?.has(pt.id)) continue;
      const d = Math.hypot(pt.x - x, pt.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = pt;
      }
    }
  }
  return best;
}

export function pointToSegmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-4) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function pointToInfiniteLineDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return Math.hypot(px - ax, py - ay);
  return Math.abs(dy * (px - ax) - dx * (py - ay)) / len;
}

export function hitTestGeometryShape(
  sh: GeometryShape,
  x: number,
  y: number,
  tolerance = 16
): boolean {
  for (const pt of sh.points) {
    if (Math.hypot(pt.x - x, pt.y - y) <= tolerance + 4) return true;
  }
  if (sh.kind === 'circle' && sh.points.length >= 2) {
    const r = distBetween(sh.points[0], sh.points[1]);
    const d = distBetween(sh.points[0], { x, y });
    if (Math.abs(d - r) <= tolerance) return true;
    if (sh.fillColor && d <= r) return true;
    return false;
  }
  if (sh.kind === 'line' && sh.points.length >= 2) {
    return (
      pointToInfiniteLineDistance(
        x,
        y,
        sh.points[0].x,
        sh.points[0].y,
        sh.points[1].x,
        sh.points[1].y
      ) <= tolerance
    );
  }
  if ((sh.kind === 'segment' || sh.kind === 'ray' || sh.kind === 'vector') && sh.points.length >= 2) {
    return (
      pointToSegmentDistance(
        x,
        y,
        sh.points[0].x,
        sh.points[0].y,
        sh.points[1].x,
        sh.points[1].y
      ) <= tolerance
    );
  }
  if (sh.kind === 'polygon' && sh.points.length >= 3) {
    for (let i = 0; i < sh.points.length; i++) {
      const a = sh.points[i];
      const b = sh.points[(i + 1) % sh.points.length];
      if (pointToSegmentDistance(x, y, a.x, a.y, b.x, b.y) <= tolerance) return true;
    }
    // Check inside polygon using ray casting
    let inside = false;
    for (let i = 0, j = sh.points.length - 1; i < sh.points.length; j = i++) {
      const xi = sh.points[i].x;
      const yi = sh.points[i].y;
      const xj = sh.points[j].x;
      const yj = sh.points[j].y;
      const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }
  if (sh.kind === 'label' && sh.points.length >= 1) {
    const p = sh.points[0];
    return Math.abs(x - p.x) <= 80 && Math.abs(y - p.y) <= 26;
  }
  return false;
}

// --- Geometric Construction Helpers (1-click classroom utilities) ---

export function buildPerpendicularBisector(
  segmentShape: GeometryShape
): GeometryShape[] {
  if (segmentShape.points.length < 2) return [];
  const a = segmentShape.points[0];
  const b = segmentShape.points[1];
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 10) return [];
  const nx = -dy / len;
  const ny = dx / len;
  const ux = dx / len;
  const uy = dy / len;

  const midPt = makeGeoPoint(mx, my, 'I');
  const p2 = makeGeoPoint(mx + nx * 160, my + ny * 160);
  const arm1 = makeGeoPoint(mx + ux * 60, my + uy * 60);
  const arm2 = makeGeoPoint(mx + nx * 60, my + ny * 60);

  return [
    {
      id: makeGeoId('line'),
      kind: 'line',
      points: [midPt, p2],
      color: '#FBBF24',
      strokeWidth: 3,
      dashed: true,
      showVertices: false,
      text: '(d)',
    },
    {
      id: makeGeoId('ra'),
      kind: 'right_angle',
      points: [arm1, { ...midPt, id: makeGeoId('pt') }, arm2],
      color: '#FBBF24',
      strokeWidth: 2.5,
    },
    {
      id: makeGeoId('ptmid'),
      kind: 'point',
      points: [makeGeoPoint(mx, my, 'I')],
      color: '#FBBF24',
      strokeWidth: 3,
      showVertices: true,
    },
  ];
}

export function buildTriangleAltitude(triangleShape: GeometryShape): GeometryShape[] {
  if (triangleShape.kind !== 'polygon' || triangleShape.points.length !== 3) return [];
  const [A, B, C] = triangleShape.points;
  const dx = C.x - B.x;
  const dy = C.y - B.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-3) return [];
  const t = ((A.x - B.x) * dx + (A.y - B.y) * dy) / lenSq;
  const hx = B.x + t * dx;
  const hy = B.y + t * dy;

  const footPt = makeGeoPoint(hx, hy, 'H');
  const armDir = Math.hypot(C.x - hx, C.y - hy) >= 24 ? C : B;
  const shapes: GeometryShape[] = [
    {
      id: makeGeoId('alt'),
      kind: 'segment',
      points: [makeGeoPoint(A.x, A.y), footPt],
      color: '#34D399',
      strokeWidth: 3,
      dashed: true,
      showVertices: true,
    },
    {
      id: makeGeoId('ra'),
      kind: 'right_angle',
      points: [
        makeGeoPoint(armDir.x, armDir.y),
        makeGeoPoint(hx, hy),
        makeGeoPoint(A.x, A.y),
      ],
      color: '#34D399',
      strokeWidth: 2.5,
    },
  ];
  if (t < 0 || t > 1) {
    const anchor = t < 0 ? B : C;
    shapes.push({
      id: makeGeoId('ext'),
      kind: 'segment',
      points: [makeGeoPoint(anchor.x, anchor.y), makeGeoPoint(hx, hy)],
      color: triangleShape.color,
      strokeWidth: 2,
      dashed: true,
      showVertices: false,
    });
  }
  return shapes;
}

export function buildPolygonDiagonals(polyShape: GeometryShape): GeometryShape[] {
  if (polyShape.kind !== 'polygon' || polyShape.points.length < 4) return [];
  const out: GeometryShape[] = [];
  const n = polyShape.points.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      out.push({
        id: makeGeoId('diag'),
        kind: 'segment',
        points: [
          makeGeoPoint(polyShape.points[i].x, polyShape.points[i].y),
          makeGeoPoint(polyShape.points[j].x, polyShape.points[j].y),
        ],
        color: '#FBBF24',
        strokeWidth: 2.5,
        dashed: true,
        showVertices: false,
      });
    }
  }
  return out;
}

export function buildCircumcircle(triangleShape: GeometryShape): GeometryShape | null {
  if (triangleShape.kind !== 'polygon' || triangleShape.points.length !== 3) return null;
  const [A, B, C] = triangleShape.points;
  const d = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y));
  if (Math.abs(d) < 1e-2) return null;
  const aSq = A.x * A.x + A.y * A.y;
  const bSq = B.x * B.x + B.y * B.y;
  const cSq = C.x * C.x + C.y * C.y;
  const ux = (aSq * (B.y - C.y) + bSq * (C.y - A.y) + cSq * (A.y - B.y)) / d;
  const uy = (aSq * (C.x - B.x) + bSq * (A.x - C.x) + cSq * (B.x - A.x)) / d;
  if (!Number.isFinite(ux) || !Number.isFinite(uy) || Math.hypot(ux - A.x, uy - A.y) > 1800) {
    return null;
  }
  return {
    id: makeGeoId('cc'),
    kind: 'circle',
    points: [makeGeoPoint(ux, uy, 'O'), makeGeoPoint(A.x, A.y)],
    color: '#C084FC',
    strokeWidth: 2.8,
    dashed: true,
    showVertices: true,
  };
}

// --- Classroom Presets ---

export interface GeometryPreset {
  id: string;
  label: string;
  subtitle: string;
  build: (background?: GeometryBackground) => GeometryDocument;
}

export const GEOMETRY_PRESETS: GeometryPreset[] = [
  {
    id: 'triangle-right',
    label: 'Triangle rectangle',
    subtitle: 'Angle droit en A',
    build: (background = 'grid') => ({
      title: 'Triangle rectangle ABC',
      background,
      snapToGrid: true,
      showAutoMeasures: true,
      shapes: [
        {
          id: makeGeoId('poly'),
          kind: 'polygon',
          points: [
            makeGeoPoint(360, 520, 'A'),
            makeGeoPoint(360, 200, 'B'),
            makeGeoPoint(920, 520, 'C'),
          ],
          color: '#38BDF8',
          strokeWidth: 4,
          fillColor: '#38BDF8',
          fillOpacity: 0.1,
          showVertices: true,
          showMeasures: true,
          rightAnglesAt: [0],
        },
      ],
    }),
  },
  {
    id: 'triangle-isosceles',
    label: 'Triangle isocèle',
    subtitle: 'AB = AC avec codage',
    build: (background = 'grid') => ({
      title: 'Triangle isocèle ABC',
      background,
      snapToGrid: true,
      showAutoMeasures: false,
      shapes: [
        {
          id: makeGeoId('poly'),
          kind: 'polygon',
          points: [
            makeGeoPoint(640, 140, 'A'),
            makeGeoPoint(400, 560, 'B'),
            makeGeoPoint(880, 560, 'C'),
          ],
          color: '#34D399',
          strokeWidth: 4,
          fillColor: '#34D399',
          fillOpacity: 0.1,
          showVertices: true,
          codings: ['tick2', 'none', 'tick2'],
        },
      ],
    }),
  },
  {
    id: 'triangle-equilateral',
    label: 'Triangle équilatéral',
    subtitle: '3 côtés égaux',
    build: (background = 'grid') => ({
      title: 'Triangle équilatéral ABC',
      background,
      snapToGrid: true,
      showAutoMeasures: false,
      shapes: [
        {
          id: makeGeoId('poly'),
          kind: 'polygon',
          points: [
            makeGeoPoint(640, 150, 'A'),
            makeGeoPoint(404, 560, 'B'),
            makeGeoPoint(876, 560, 'C'),
          ],
          color: '#FBBF24',
          strokeWidth: 4,
          fillColor: '#FBBF24',
          fillOpacity: 0.1,
          showVertices: true,
          codings: ['tick1', 'tick1', 'tick1'],
          showAngles: true,
        },
      ],
    }),
  },
  {
    id: 'triangle-any',
    label: 'Triangle quelconque',
    subtitle: '3 sommets libres',
    build: (background = 'grid') => ({
      title: 'Triangle ABC',
      background,
      snapToGrid: true,
      showAutoMeasures: false,
      shapes: [
        {
          id: makeGeoId('poly'),
          kind: 'polygon',
          points: [
            makeGeoPoint(520, 160, 'A'),
            makeGeoPoint(320, 540, 'B'),
            makeGeoPoint(940, 540, 'C'),
          ],
          color: '#38BDF8',
          strokeWidth: 4,
          fillColor: '#38BDF8',
          fillOpacity: 0.08,
          showVertices: true,
        },
      ],
    }),
  },
  {
    id: 'square',
    label: 'Carré',
    subtitle: '4 angles droits & côtés égaux',
    build: (background = 'grid') => ({
      title: 'Carré ABCD',
      background,
      snapToGrid: true,
      showAutoMeasures: false,
      shapes: [
        {
          id: makeGeoId('poly'),
          kind: 'polygon',
          points: [
            makeGeoPoint(440, 160, 'A'),
            makeGeoPoint(840, 160, 'B'),
            makeGeoPoint(840, 560, 'C'),
            makeGeoPoint(440, 560, 'D'),
          ],
          color: '#38BDF8',
          strokeWidth: 4,
          fillColor: '#38BDF8',
          fillOpacity: 0.1,
          showVertices: true,
          codings: ['tick1', 'tick1', 'tick1', 'tick1'],
          rightAnglesAt: [0, 1, 2, 3],
        },
      ],
    }),
  },
  {
    id: 'rectangle',
    label: 'Rectangle',
    subtitle: '4 angles droits & côtés //',
    build: (background = 'grid') => ({
      title: 'Rectangle ABCD',
      background,
      snapToGrid: true,
      showAutoMeasures: true,
      shapes: [
        {
          id: makeGeoId('poly'),
          kind: 'polygon',
          points: [
            makeGeoPoint(320, 180, 'A'),
            makeGeoPoint(960, 180, 'B'),
            makeGeoPoint(960, 520, 'C'),
            makeGeoPoint(320, 520, 'D'),
          ],
          color: '#34D399',
          strokeWidth: 4,
          fillColor: '#34D399',
          fillOpacity: 0.09,
          showVertices: true,
          showMeasures: true,
          codings: ['tick2', 'tick1', 'tick2', 'tick1'],
          rightAnglesAt: [0, 1, 2, 3],
        },
      ],
    }),
  },
  {
    id: 'parallelogram',
    label: 'Parallélogramme',
    subtitle: 'Côtés opposés égaux',
    build: (background = 'grid') => ({
      title: 'Parallélogramme ABCD',
      background,
      snapToGrid: true,
      showAutoMeasures: false,
      shapes: [
        {
          id: makeGeoId('poly'),
          kind: 'polygon',
          points: [
            makeGeoPoint(420, 200, 'A'),
            makeGeoPoint(960, 200, 'B'),
            makeGeoPoint(840, 520, 'C'),
            makeGeoPoint(300, 520, 'D'),
          ],
          color: '#C084FC',
          strokeWidth: 4,
          fillColor: '#C084FC',
          fillOpacity: 0.1,
          showVertices: true,
          codings: ['tick2', 'tick1', 'tick2', 'tick1'],
        },
      ],
    }),
  },
  {
    id: 'rhombus',
    label: 'Losange',
    subtitle: '4 côtés égaux & diagonales ⊥',
    build: (background = 'grid') => ({
      title: 'Losange ABCD',
      background,
      snapToGrid: true,
      showAutoMeasures: false,
      shapes: [
        {
          id: makeGeoId('poly'),
          kind: 'polygon',
          points: [
            makeGeoPoint(640, 140, 'A'),
            makeGeoPoint(940, 360, 'B'),
            makeGeoPoint(640, 580, 'C'),
            makeGeoPoint(340, 360, 'D'),
          ],
          color: '#F472B6',
          strokeWidth: 4,
          fillColor: '#F472B6',
          fillOpacity: 0.1,
          showVertices: true,
          codings: ['tick1', 'tick1', 'tick1', 'tick1'],
        },
        {
          id: makeGeoId('d1'),
          kind: 'segment',
          points: [makeGeoPoint(640, 140), makeGeoPoint(640, 580)],
          color: '#FBBF24',
          strokeWidth: 2.5,
          dashed: true,
          showVertices: false,
        },
        {
          id: makeGeoId('d2'),
          kind: 'segment',
          points: [makeGeoPoint(340, 360), makeGeoPoint(940, 360)],
          color: '#FBBF24',
          strokeWidth: 2.5,
          dashed: true,
          showVertices: false,
        },
        {
          id: makeGeoId('ra'),
          kind: 'right_angle',
          points: [makeGeoPoint(940, 360), makeGeoPoint(640, 360), makeGeoPoint(640, 140)],
          color: '#FBBF24',
          strokeWidth: 2.5,
        },
        {
          id: makeGeoId('o'),
          kind: 'point',
          points: [makeGeoPoint(640, 360, 'O')],
          color: '#FBBF24',
          strokeWidth: 3,
          showVertices: true,
        },
      ],
    }),
  },
  {
    id: 'trapezoid',
    label: 'Trapèze',
    subtitle: 'Bases parallèles',
    build: (background = 'grid') => ({
      title: 'Trapèze ABCD',
      background,
      snapToGrid: true,
      showAutoMeasures: false,
      shapes: [
        {
          id: makeGeoId('poly'),
          kind: 'polygon',
          points: [
            makeGeoPoint(480, 200, 'A'),
            makeGeoPoint(800, 200, 'B'),
            makeGeoPoint(960, 520, 'C'),
            makeGeoPoint(320, 520, 'D'),
          ],
          color: '#38BDF8',
          strokeWidth: 4,
          fillColor: '#38BDF8',
          fillOpacity: 0.09,
          showVertices: true,
        },
      ],
    }),
  },
  {
    id: 'thales',
    label: 'Config. de Thalès',
    subtitle: '(MN) parallèle à (BC)',
    build: (background = 'grid') => ({
      title: 'Configuration de Thalès · (MN) // (BC)',
      background,
      snapToGrid: true,
      showAutoMeasures: false,
      shapes: [
        {
          id: makeGeoId('poly'),
          kind: 'polygon',
          points: [
            makeGeoPoint(600, 120, 'A'),
            makeGeoPoint(340, 580, 'B'),
            makeGeoPoint(960, 580, 'C'),
          ],
          color: '#38BDF8',
          strokeWidth: 4,
          fillColor: '#38BDF8',
          fillOpacity: 0.08,
          showVertices: true,
        },
        {
          id: makeGeoId('mn'),
          kind: 'segment',
          points: [makeGeoPoint(470, 350, 'M'), makeGeoPoint(780, 350, 'N')],
          color: '#FBBF24',
          strokeWidth: 3.5,
          showVertices: true,
        },
        {
          id: makeGeoId('lbl'),
          kind: 'label',
          points: [makeGeoPoint(820, 290)],
          color: '#FBBF24',
          strokeWidth: 2,
          text: '(MN) // (BC)',
          fontSize: 24,
        },
      ],
    }),
  },
  {
    id: 'circle-radius',
    label: 'Cercle & Rayon',
    subtitle: 'Centre O, rayon & diamètre',
    build: (background = 'grid') => ({
      title: 'Cercle de centre O',
      background,
      snapToGrid: true,
      showAutoMeasures: false,
      shapes: [
        {
          id: makeGeoId('circ'),
          kind: 'circle',
          points: [makeGeoPoint(640, 360, 'O'), makeGeoPoint(860, 360, 'A')],
          color: '#38BDF8',
          strokeWidth: 4,
          fillColor: '#38BDF8',
          fillOpacity: 0.08,
          showVertices: true,
        },
        {
          id: makeGeoId('diam'),
          kind: 'segment',
          points: [makeGeoPoint(420, 360, 'B'), makeGeoPoint(860, 360)],
          color: '#FBBF24',
          strokeWidth: 3,
          dashed: true,
          showVertices: true,
        },
        {
          id: makeGeoId('rad'),
          kind: 'segment',
          points: [makeGeoPoint(640, 360), makeGeoPoint(796, 204, 'M')],
          color: '#34D399',
          strokeWidth: 3.5,
          showVertices: true,
          text: 'R',
        },
      ],
    }),
  },
  {
    id: 'perpendicular-bisector',
    label: 'Médiatrice',
    subtitle: 'Milieu I & droite (d) ⊥ (AB)',
    build: (background = 'grid') => ({
      title: 'Médiatrice du segment [AB]',
      background,
      snapToGrid: true,
      showAutoMeasures: false,
      shapes: [
        {
          id: makeGeoId('seg'),
          kind: 'segment',
          points: [makeGeoPoint(360, 420, 'A'), makeGeoPoint(920, 420, 'B')],
          color: '#38BDF8',
          strokeWidth: 4,
          showVertices: true,
        },
        {
          id: makeGeoId('s1'),
          kind: 'segment',
          points: [makeGeoPoint(360, 420), makeGeoPoint(640, 420)],
          color: '#38BDF8',
          strokeWidth: 3.5,
          codings: ['tick2'],
          showVertices: false,
        },
        {
          id: makeGeoId('s2'),
          kind: 'segment',
          points: [makeGeoPoint(640, 420), makeGeoPoint(920, 420)],
          color: '#38BDF8',
          strokeWidth: 3.5,
          codings: ['tick2'],
          showVertices: false,
        },
        {
          id: makeGeoId('med'),
          kind: 'line',
          points: [makeGeoPoint(640, 420, 'I'), makeGeoPoint(640, 160)],
          color: '#FBBF24',
          strokeWidth: 3,
          dashed: true,
          showVertices: true,
          text: '(d)',
        },
        {
          id: makeGeoId('ra'),
          kind: 'right_angle',
          points: [makeGeoPoint(920, 420), makeGeoPoint(640, 420), makeGeoPoint(640, 160)],
          color: '#FBBF24',
          strokeWidth: 2.5,
        },
      ],
    }),
  },
];

// --- Pure Canvas2D Vector Renderer ---

function drawStageBackground(
  ctx: CanvasRenderingContext2D,
  bg: GeometryBackground,
  isLightOverride = false
): { isLight: boolean } {
  const isLight = bg === 'light' || (bg === 'transparent' && isLightOverride);
  if (bg === 'transparent') {
    return { isLight };
  }
  ctx.fillStyle = isLight ? '#F8FAFC' : '#0B1120';
  ctx.fillRect(0, 0, GEOMETRY_STAGE_W, GEOMETRY_STAGE_H);

  if (bg === 'grid' || bg === 'axes') {
    ctx.save();
    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.09)' : 'rgba(148, 163, 184, 0.13)';
    ctx.lineWidth = 1;
    for (let x = GEOMETRY_GRID_STEP; x < GEOMETRY_STAGE_W; x += GEOMETRY_GRID_STEP) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, GEOMETRY_STAGE_H);
      ctx.stroke();
    }
    for (let y = GEOMETRY_GRID_STEP; y < GEOMETRY_STAGE_H; y += GEOMETRY_GRID_STEP) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(GEOMETRY_STAGE_W, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (bg === 'axes') {
    ctx.save();
    const ox = GEOMETRY_STAGE_W / 2;
    const oy = GEOMETRY_STAGE_H / 2;
    ctx.strokeStyle = '#94A3B8';
    ctx.fillStyle = '#CBD5E1';
    ctx.lineWidth = 2.2;
    // X axis
    ctx.beginPath();
    ctx.moveTo(40, oy);
    ctx.lineTo(GEOMETRY_STAGE_W - 40, oy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(GEOMETRY_STAGE_W - 40, oy);
    ctx.lineTo(GEOMETRY_STAGE_W - 54, oy - 7);
    ctx.lineTo(GEOMETRY_STAGE_W - 54, oy + 7);
    ctx.closePath();
    ctx.fill();
    // Y axis
    ctx.beginPath();
    ctx.moveTo(ox, GEOMETRY_STAGE_H - 32);
    ctx.lineTo(ox, 32);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ox, 32);
    ctx.lineTo(ox - 7, 46);
    ctx.lineTo(ox + 7, 46);
    ctx.closePath();
    ctx.fill();

    for (let t = -15; t <= 15; t++) {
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
    ctx.font = 'italic 700 20px Georgia, serif';
    ctx.fillText('O', ox - 24, oy + 24);
    ctx.fillText('x', GEOMETRY_STAGE_W - 32, oy + 24);
    ctx.fillText('y', ox + 14, 42);
    ctx.restore();
  }

  return { isLight };
}

function resolveColorContrast(color: string, isLight: boolean): string {
  const upper = color.toUpperCase();
  if (isLight && upper === '#F8FAFC') return '#0F172A';
  if (!isLight && upper === '#0F172A') return '#F8FAFC';
  if (isLight && upper === '#38BDF8') return '#0284C7';
  if (isLight && upper === '#FBBF24') return '#D97706';
  if (isLight && upper === '#34D399') return '#059669';
  return color;
}

function drawTickCoding(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  coding: GeometrySegmentCoding | undefined,
  color: string
) {
  if (!coding || coding === 'none') return;
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 24) return;
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const count = coding === 'tick1' ? 1 : coding === 'tick2' ? 2 : 3;
  const spacing = 7;
  const tickHalf = 9;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.6;
  ctx.setLineDash([]);
  ctx.lineCap = 'round';
  const startOffset = -((count - 1) * spacing) / 2;
  for (let i = 0; i < count; i++) {
    const off = startOffset + i * spacing;
    const cx = mx + ux * off;
    const cy = my + uy * off;
    ctx.beginPath();
    ctx.moveTo(cx - nx * tickHalf + ux * 2.5, cy - ny * tickHalf + uy * 2.5);
    ctx.lineTo(cx + nx * tickHalf - ux * 2.5, cy + ny * tickHalf - uy * 2.5);
    ctx.stroke();
  }
  ctx.restore();
}

function drawRightAngleSquare(
  ctx: CanvasRenderingContext2D,
  arm1: { x: number; y: number },
  vertex: { x: number; y: number },
  arm2: { x: number; y: number },
  color: string,
  size = 20
) {
  const d1 = distBetween(vertex, arm1);
  const d2 = distBetween(vertex, arm2);
  if (d1 < 8 || d2 < 8) return;
  const u1x = ((arm1.x - vertex.x) / d1) * size;
  const u1y = ((arm1.y - vertex.y) / d1) * size;
  const u2x = ((arm2.x - vertex.x) / d2) * size;
  const u2y = ((arm2.y - vertex.y) / d2) * size;

  ctx.save();
  ctx.setLineDash([]);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.18;
  ctx.beginPath();
  ctx.moveTo(vertex.x, vertex.y);
  ctx.lineTo(vertex.x + u1x, vertex.y + u1y);
  ctx.lineTo(vertex.x + u1x + u2x, vertex.y + u1y + u2y);
  ctx.lineTo(vertex.x + u2x, vertex.y + u2y);
  ctx.closePath();
  ctx.fill();

  ctx.globalAlpha = 0.95;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(vertex.x + u1x, vertex.y + u1y);
  ctx.lineTo(vertex.x + u1x + u2x, vertex.y + u1y + u2y);
  ctx.lineTo(vertex.x + u2x, vertex.y + u2y);
  ctx.stroke();
  ctx.restore();
}

function drawAngleArcMarker(
  ctx: CanvasRenderingContext2D,
  arm1: { x: number; y: number },
  vertex: { x: number; y: number },
  arm2: { x: number; y: number },
  color: string,
  arcCount: 1 | 2 = 1,
  labelText?: string,
  isLight = false
) {
  const a1 = Math.atan2(arm1.y - vertex.y, arm1.x - vertex.x);
  const a2 = Math.atan2(arm2.y - vertex.y, arm2.x - vertex.x);
  let diff = a2 - a1;
  while (diff <= -Math.PI) diff += Math.PI * 2;
  while (diff > Math.PI) diff -= Math.PI * 2;
  const anticlockwise = diff < 0;
  const r = 30;

  ctx.save();
  ctx.setLineDash([]);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(vertex.x, vertex.y, r, a1, a2, anticlockwise);
  ctx.stroke();
  if (arcCount === 2) {
    ctx.beginPath();
    ctx.arc(vertex.x, vertex.y, r + 6, a1, a2, anticlockwise);
    ctx.stroke();
  }
  if (labelText) {
    const midAngle = a1 + diff / 2;
    const tx = vertex.x + Math.cos(midAngle) * (r + 22);
    const ty = vertex.y + Math.sin(midAngle) * (r + 22);
    ctx.font = '700 18px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isLight ? '#0F172A' : '#F8FAFC';
    ctx.fillText(labelText, tx, ty);
  }
  ctx.restore();
}

function drawOutwardLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  px: number,
  py: number,
  outDx: number,
  outDy: number,
  color: string,
  isLight: boolean,
  offset = 24
) {
  const len = Math.hypot(outDx, outDy);
  const ux = len > 0.01 ? outDx / len : 0.7;
  const uy = len > 0.01 ? outDy / len : -0.7;
  const lx = px + ux * offset;
  const ly = py + uy * offset;

  ctx.save();
  ctx.font = '700 22px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 5;
  ctx.strokeStyle = isLight ? 'rgba(248, 250, 252, 0.92)' : 'rgba(11, 17, 32, 0.92)';
  ctx.strokeText(text, lx, ly);
  ctx.fillStyle = color;
  ctx.fillText(text, lx, ly);
  ctx.restore();
}

function drawMeasurePill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  isLight: boolean
) {
  ctx.save();
  ctx.font = '700 17px ui-monospace, SFMono-Regular, monospace';
  const metrics = ctx.measureText(text);
  const pw = metrics.width + 14;
  const ph = 24;
  ctx.fillStyle = isLight ? 'rgba(255, 255, 255, 0.92)' : 'rgba(15, 23, 42, 0.9)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(x - pw / 2, y - ph / 2, pw, ph, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = isLight ? '#0F172A' : '#F8FAFC';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
  ctx.restore();
}

export interface GeometryRenderOptions {
  selectedShapeId?: string | null;
  activeSnapVertexId?: string | null;
  showGridOverride?: boolean;
  hideTitleBanner?: boolean;
  isLightThemeOverride?: boolean;
}

export function renderGeometryDocument(
  ctx: CanvasRenderingContext2D,
  doc: GeometryDocument,
  options: GeometryRenderOptions = {}
) {
  const { isLight } = drawStageBackground(ctx, doc.background, Boolean(options.isLightThemeOverride));

  // Subtle title header if non-transparent and present
  if (!options.hideTitleBanner && doc.title.trim() && doc.background !== 'transparent') {
    ctx.save();
    ctx.font = '700 22px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.85)' : 'rgba(248, 250, 252, 0.9)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(doc.title.trim(), 28, 20);
    ctx.restore();
  }

  for (const sh of doc.shapes) {
    const col = resolveColorContrast(sh.color || '#38BDF8', isLight);
    const isSelected = options.selectedShapeId === sh.id;
    const sw = sh.strokeWidth || 3.5;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (sh.dashed) {
      ctx.setLineDash([12, 8]);
    } else {
      ctx.setLineDash([]);
    }

    // Selected soft halo
    const drawHaloIfSelected = (drawPath: () => void) => {
      if (!isSelected) return;
      ctx.save();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
      ctx.lineWidth = sw + 8;
      drawPath();
      ctx.stroke();
      ctx.restore();
    };

    if (sh.kind === 'polygon' && sh.points.length >= 3) {
      const pathFn = () => {
        ctx.beginPath();
        ctx.moveTo(sh.points[0].x, sh.points[0].y);
        for (let i = 1; i < sh.points.length; i++) {
          ctx.lineTo(sh.points[i].x, sh.points[i].y);
        }
        ctx.closePath();
      };
      if (sh.fillColor) {
        ctx.save();
        ctx.fillStyle = resolveColorContrast(sh.fillColor, isLight);
        ctx.globalAlpha = sh.fillOpacity ?? 0.1;
        pathFn();
        ctx.fill();
        ctx.restore();
      }
      drawHaloIfSelected(pathFn);
      ctx.strokeStyle = col;
      ctx.lineWidth = sw;
      pathFn();
      ctx.stroke();

      // Right angles inside polygon
      if (sh.rightAnglesAt && sh.rightAnglesAt.length > 0) {
        const n = sh.points.length;
        for (const vIdx of sh.rightAnglesAt) {
          if (vIdx < 0 || vIdx >= n) continue;
          const prev = sh.points[(vIdx - 1 + n) % n];
          const curr = sh.points[vIdx];
          const next = sh.points[(vIdx + 1) % n];
          drawRightAngleSquare(ctx, prev, curr, next, col, 20);
        }
      }

      // Interior angles display if requested
      if (sh.showAngles) {
        const n = sh.points.length;
        for (let i = 0; i < n; i++) {
          if (sh.rightAnglesAt?.includes(i)) continue;
          const prev = sh.points[(i - 1 + n) % n];
          const curr = sh.points[i];
          const next = sh.points[(i + 1) % n];
          const deg = computeInteriorAngleDeg(prev, curr, next);
          drawAngleArcMarker(ctx, prev, curr, next, col, 1, `${deg}°`, isLight);
        }
      }

      // Edge tick codings & measures
      const cx = sh.points.reduce((acc, p) => acc + p.x, 0) / sh.points.length;
      const cy = sh.points.reduce((acc, p) => acc + p.y, 0) / sh.points.length;
      for (let i = 0; i < sh.points.length; i++) {
        const a = sh.points[i];
        const b = sh.points[(i + 1) % sh.points.length];
        drawTickCoding(ctx, a.x, a.y, b.x, b.y, sh.codings?.[i], col);
        if (sh.showMeasures || doc.showAutoMeasures) {
          const d = distBetween(a, b);
          if (d >= 45) {
            const mx = (a.x + b.x) / 2;
            const my = (a.y + b.y) / 2;
            const outX = mx - cx;
            const outY = my - cy;
            const lenOut = Math.hypot(outX, outY) || 1;
            drawMeasurePill(
              ctx,
              formatLengthCm(d),
              mx + (outX / lenOut) * 24,
              my + (outY / lenOut) * 24,
              col,
              isLight
            );
          }
        }
      }

      // Vertices & outward labels
      if (sh.showVertices !== false) {
        for (const p of sh.points) {
          ctx.save();
          ctx.setLineDash([]);
          ctx.fillStyle = isLight ? '#FFFFFF' : '#0B1120';
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
          if (p.label) {
            drawOutwardLabel(ctx, p.label, p.x, p.y, p.x - cx, p.y - cy, col, isLight, 26);
          }
        }
      }
    } else if (sh.kind === 'circle' && sh.points.length >= 2) {
      const center = sh.points[0];
      const edge = sh.points[1];
      const r = Math.max(8, distBetween(center, edge));
      const pathFn = () => {
        ctx.beginPath();
        ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
      };
      if (sh.fillColor) {
        ctx.save();
        ctx.fillStyle = resolveColorContrast(sh.fillColor, isLight);
        ctx.globalAlpha = sh.fillOpacity ?? 0.08;
        pathFn();
        ctx.fill();
        ctx.restore();
      }
      drawHaloIfSelected(pathFn);
      ctx.strokeStyle = col;
      ctx.lineWidth = sw;
      pathFn();
      ctx.stroke();

      // Center cross + dot
      ctx.save();
      ctx.setLineDash([]);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(center.x - 6, center.y - 6);
      ctx.lineTo(center.x + 6, center.y + 6);
      ctx.moveTo(center.x + 6, center.y - 6);
      ctx.lineTo(center.x - 6, center.y + 6);
      ctx.stroke();
      if (center.label) {
        drawOutwardLabel(ctx, center.label, center.x, center.y, -1, 1, col, isLight, 22);
      }
      if (sh.showVertices !== false) {
        ctx.fillStyle = isLight ? '#FFFFFF' : '#0B1120';
        ctx.beginPath();
        ctx.arc(edge.x, edge.y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (edge.label) {
          drawOutwardLabel(
            ctx,
            edge.label,
            edge.x,
            edge.y,
            edge.x - center.x,
            edge.y - center.y,
            col,
            isLight,
            24
          );
        }
      }
      if (sh.showMeasures || doc.showAutoMeasures) {
        drawMeasurePill(
          ctx,
          `R = ${formatLengthCm(r)}`,
          center.x,
          center.y + r + 22,
          col,
          isLight
        );
      }
      ctx.restore();
    } else if (
      (sh.kind === 'segment' || sh.kind === 'line' || sh.kind === 'ray' || sh.kind === 'vector') &&
      sh.points.length >= 2
    ) {
      const a = sh.points[0];
      const b = sh.points[1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      let sx = a.x;
      let sy = a.y;
      let ex = b.x;
      let ey = b.y;
      if (len >= 1) {
        const ux = dx / len;
        const uy = dy / len;
        if (sh.kind === 'line') {
          sx = a.x - ux * 1800;
          sy = a.y - uy * 1800;
          ex = b.x + ux * 1800;
          ey = b.y + uy * 1800;
        } else if (sh.kind === 'ray') {
          ex = a.x + ux * 1800;
          ey = a.y + uy * 1800;
        }
      }
      const pathFn = () => {
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
      };
      drawHaloIfSelected(pathFn);
      ctx.strokeStyle = col;
      ctx.lineWidth = sw;
      pathFn();
      ctx.stroke();

      if (sh.kind === 'vector' && len >= 14) {
        const ang = Math.atan2(dy, dx);
        const head = Math.max(14, sw * 3.8);
        ctx.save();
        ctx.setLineDash([]);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - head * Math.cos(ang - Math.PI / 6), b.y - head * Math.sin(ang - Math.PI / 6));
        ctx.lineTo(b.x - head * Math.cos(ang + Math.PI / 6), b.y - head * Math.sin(ang + Math.PI / 6));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      if (sh.kind === 'segment') {
        drawTickCoding(ctx, a.x, a.y, b.x, b.y, sh.codings?.[0], col);
      }

      if ((sh.showMeasures || doc.showAutoMeasures) && sh.kind === 'segment' && len >= 30) {
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const nx = -dy / len;
        const ny = dx / len;
        drawMeasurePill(
          ctx,
          sh.text || formatLengthCm(len),
          mx + nx * 24,
          my + ny * 24,
          col,
          isLight
        );
      } else if (sh.text) {
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        drawOutwardLabel(ctx, sh.text, mx, my, -dy, dx, col, isLight, 24);
      }

      if (sh.showVertices !== false) {
        for (const [idx, p] of sh.points.entries()) {
          ctx.save();
          ctx.setLineDash([]);
          ctx.fillStyle = isLight ? '#FFFFFF' : '#0B1120';
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
          if (p.label) {
            const other = idx === 0 ? b : a;
            drawOutwardLabel(ctx, p.label, p.x, p.y, p.x - other.x - 10, p.y - other.y - 10, col, isLight, 24);
          }
        }
      }
    } else if (sh.kind === 'point' && sh.points.length >= 1) {
      const p = sh.points[0];
      ctx.save();
      ctx.setLineDash([]);
      if (isSelected) {
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(p.x - 8, p.y - 8);
      ctx.lineTo(p.x + 8, p.y + 8);
      ctx.moveTo(p.x + 8, p.y - 8);
      ctx.lineTo(p.x - 8, p.y + 8);
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (p.label) {
        drawOutwardLabel(ctx, p.label, p.x, p.y, 0.7, -0.8, col, isLight, 22);
      }
      ctx.restore();
    } else if (sh.kind === 'right_angle' && sh.points.length >= 3) {
      drawRightAngleSquare(ctx, sh.points[0], sh.points[1], sh.points[2], col, 22);
    } else if (sh.kind === 'angle_arc' && sh.points.length >= 3) {
      const deg = computeInteriorAngleDeg(sh.points[0], sh.points[1], sh.points[2]);
      const label = sh.text ?? (sh.showMeasures || doc.showAutoMeasures ? `${deg}°` : undefined);
      drawAngleArcMarker(
        ctx,
        sh.points[0],
        sh.points[1],
        sh.points[2],
        col,
        sh.arcCount ?? 1,
        label,
        isLight
      );
    } else if (sh.kind === 'label' && sh.points.length >= 1 && sh.text) {
      const p = sh.points[0];
      const fs = sh.fontSize || 24;
      ctx.save();
      ctx.font = `700 ${fs}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      if (isSelected) {
        const w = ctx.measureText(sh.text).width;
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(p.x - 8, p.y - fs * 0.75, w + 16, fs * 1.5);
        ctx.setLineDash([]);
      }
      ctx.lineWidth = 5;
      ctx.strokeStyle = isLight ? 'rgba(248, 250, 252, 0.92)' : 'rgba(11, 17, 32, 0.92)';
      ctx.strokeText(sh.text, p.x, p.y);
      ctx.fillStyle = col;
      ctx.fillText(sh.text, p.x, p.y);
      ctx.restore();
    }

    ctx.restore();
  }

  // Highlight active vertex snap ring while drawing/dragging
  if (options.activeSnapVertexId) {
    for (const sh of doc.shapes) {
      for (const pt of sh.points) {
        if (pt.id === options.activeSnapVertexId) {
          ctx.save();
          ctx.strokeStyle = '#34D399';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 12, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }
}

export function exportGeometryDocumentToImage(
  doc: GeometryDocument,
  mime: 'image/jpeg' | 'image/png' = 'image/jpeg'
): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = GEOMETRY_STAGE_W;
  canvas.height = GEOMETRY_STAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  renderGeometryDocument(ctx, doc);
  return mime === 'image/png'
    ? canvas.toDataURL('image/png')
    : canvas.toDataURL('image/jpeg', 0.92);
}
