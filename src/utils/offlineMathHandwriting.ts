import { normalizeMathLatex } from './mathLatexDisambiguation';

export interface HandwritingPoint {
  x: number;
  y: number;
}

export interface HandwritingStroke {
  points: HandwritingPoint[];
  color?: string;
  width?: number;
}

interface StrokeBox {
  strokeIdx: number;
  stroke: HandwritingStroke;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  isHorizBar: boolean;
  isVertBar: boolean;
  isDot: boolean;
}

interface GlyphCluster {
  strokes: HandwritingStroke[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

function measureStrokeBox(stroke: HandwritingStroke, idx: number): StrokeBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of stroke.points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const isDot = w <= 10 && h <= 10 && stroke.points.length <= 6;
  const isHorizBar = w >= 14 && h <= Math.max(14, w * 0.28);
  const isVertBar = h >= 14 && w <= Math.max(14, h * 0.28);
  return {
    strokeIdx: idx,
    stroke,
    minX,
    minY,
    maxX,
    maxY,
    w,
    h,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    isHorizBar,
    isVertBar,
    isDot,
  };
}

export function exportHandwritingStrokesToJpeg(strokes: HandwritingStroke[]): string | null {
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
  const maxDim = 1120;
  const scale = Math.min(1.6, maxDim / Math.max(rawW, rawH));

  const offscreen = document.createElement('canvas');
  offscreen.width = Math.max(1, Math.round(rawW * scale));
  offscreen.height = Math.max(1, Math.round(rawH * scale));
  const ctx = offscreen.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, offscreen.width, offscreen.height);

  const offsetX = minX - pad - Math.max(0, (200 - (maxX - minX + pad * 2)) / 2);
  const offsetY = minY - pad - Math.max(0, (100 - (maxY - minY + pad * 2)) / 2);

  const dynamicWidth = Math.max(3.8, Math.min(8, rawW / 160));

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-offsetX, -offsetY);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#0F172A';
  ctx.fillStyle = '#0F172A';
  for (const s of strokes) {
    const pts = s.points;
    if (pts.length === 0) continue;
    const lw = Math.max(dynamicWidth, (s.width || 3.5) * 1.25);
    ctx.lineWidth = lw;
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, lw / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
      ctx.stroke();
    }
  }
  ctx.restore();

  return offscreen.toDataURL('image/jpeg', 0.9);
}

const GRID = 28;

function rasterizeStrokesToGrid(strokes: HandwritingStroke[]): Float32Array {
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

  const grid = new Float32Array(GRID * GRID);
  if (!Number.isFinite(minX)) return grid;

  const w = Math.max(4, maxX - minX);
  const h = Math.max(4, maxY - minY);
  const dim = Math.max(w, h);
  const pad = 3;
  const usable = GRID - pad * 2;
  const scale = usable / dim;
  const offX = pad + (usable - w * scale) / 2;
  const offY = pad + (usable - h * scale) / 2;

  const paintPoint = (gx: number, gy: number) => {
    const ix = Math.round(gx);
    const iy = Math.round(gy);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = ix + dx;
        const ny = iy + dy;
        if (nx >= 0 && nx < GRID && ny >= 0 && ny < GRID) {
          const dist = Math.hypot(dx, dy);
          const val = dist <= 0.5 ? 1.0 : dist <= 1.5 ? 0.58 : dist <= 2.3 ? 0.22 : 0;
          if (val > 0) {
            const idx = ny * GRID + nx;
            if (val > grid[idx]) grid[idx] = val;
          }
        }
      }
    }
  };

  for (const s of strokes) {
    const pts = s.points;
    if (pts.length === 0) continue;
    for (let i = 0; i < pts.length; i++) {
      const gx1 = offX + (pts[i].x - minX) * scale;
      const gy1 = offY + (pts[i].y - minY) * scale;
      if (i === pts.length - 1) {
        paintPoint(gx1, gy1);
        break;
      }
      const gx2 = offX + (pts[i + 1].x - minX) * scale;
      const gy2 = offY + (pts[i + 1].y - minY) * scale;
      const steps = Math.max(1, Math.ceil(Math.hypot(gx2 - gx1, gy2 - gy1) * 1.8));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        paintPoint(gx1 + (gx2 - gx1) * t, gy1 + (gy2 - gy1) * t);
      }
    }
  }
  return grid;
}

interface GlyphTemplate {
  symbol: string;
  aspectMin: number;
  aspectMax: number;
  grids: Float32Array[];
}

function buildPolyStrokes(polys: Array<Array<[number, number]>>): HandwritingStroke[] {
  return polys.map((poly) => ({
    points: poly.map(([x, y]) => ({ x: x * 100, y: y * 100 })),
  }));
}

let cachedTemplates: GlyphTemplate[] | null = null;

function getGlyphTemplates(): GlyphTemplate[] {
  if (cachedTemplates) return cachedTemplates;

  const specs: Array<{
    symbol: string;
    aspectMin: number;
    aspectMax: number;
    variants: Array<Array<Array<[number, number]>>>;
  }> = [
    {
      symbol: '0',
      aspectMin: 0.42,
      aspectMax: 1.25,
      variants: [
        [[[0.5, 0.05], [0.2, 0.2], [0.14, 0.5], [0.22, 0.85], [0.5, 0.95], [0.78, 0.85], [0.86, 0.5], [0.8, 0.2], [0.5, 0.05]]],
        [[[0.52, 0.06], [0.16, 0.45], [0.24, 0.86], [0.56, 0.94], [0.86, 0.52], [0.78, 0.14], [0.52, 0.06]]],
      ],
    },
    {
      symbol: '1',
      aspectMin: 0.06,
      aspectMax: 0.68,
      variants: [
        [[[0.5, 0.05], [0.5, 0.95]]],
        [[[0.25, 0.28], [0.55, 0.05], [0.55, 0.95]]],
        [[[0.25, 0.28], [0.5, 0.05], [0.5, 0.95]], [[0.2, 0.95], [0.8, 0.95]]],
      ],
    },
    {
      symbol: '2',
      aspectMin: 0.34,
      aspectMax: 1.35,
      variants: [
        [[[0.2, 0.25], [0.4, 0.06], [0.72, 0.08], [0.82, 0.3], [0.65, 0.55], [0.18, 0.92], [0.88, 0.92]]],
        [[[0.22, 0.22], [0.5, 0.06], [0.76, 0.22], [0.54, 0.62], [0.16, 0.9], [0.36, 0.94], [0.88, 0.88]]],
        [[[0.28, 0.2], [0.52, 0.05], [0.66, 0.26], [0.35, 0.68], [0.2, 0.92], [0.86, 0.92]]],
      ],
    },
    {
      symbol: '3',
      aspectMin: 0.38,
      aspectMax: 1.25,
      variants: [
        [[[0.2, 0.12], [0.65, 0.06], [0.82, 0.24], [0.65, 0.44], [0.35, 0.48], [0.72, 0.55], [0.85, 0.76], [0.62, 0.94], [0.2, 0.88]]],
        [[[0.16, 0.14], [0.76, 0.14], [0.44, 0.46], [0.78, 0.62], [0.76, 0.86], [0.45, 0.94], [0.18, 0.84]]],
      ],
    },
    {
      symbol: '4',
      aspectMin: 0.42,
      aspectMax: 1.3,
      variants: [
        [[[0.7, 0.06], [0.15, 0.64], [0.88, 0.64]], [[0.7, 0.06], [0.7, 0.95]]],
        [[[0.22, 0.06], [0.22, 0.58], [0.88, 0.58]], [[0.72, 0.2], [0.72, 0.95]]],
        [[[0.64, 0.06], [0.14, 0.62], [0.88, 0.62]], [[0.68, 0.38], [0.68, 0.95]]],
      ],
    },
    {
      symbol: '5',
      aspectMin: 0.42,
      aspectMax: 1.35,
      variants: [
        [[[0.82, 0.08], [0.22, 0.08], [0.2, 0.46], [0.65, 0.44], [0.84, 0.66], [0.66, 0.92], [0.2, 0.88]]],
        [[[0.22, 0.08], [0.2, 0.46], [0.68, 0.44], [0.84, 0.68], [0.64, 0.92], [0.2, 0.88]], [[0.22, 0.08], [0.85, 0.08]]],
        [[[0.86, 0.12], [0.28, 0.12], [0.24, 0.46], [0.72, 0.48], [0.8, 0.74], [0.48, 0.92], [0.16, 0.84]]],
      ],
    },
    {
      symbol: '6',
      aspectMin: 0.38,
      aspectMax: 1.15,
      variants: [
        [[[0.7, 0.06], [0.3, 0.32], [0.18, 0.66], [0.32, 0.92], [0.7, 0.92], [0.84, 0.72], [0.68, 0.52], [0.25, 0.56]]],
      ],
    },
    {
      symbol: '7',
      aspectMin: 0.38,
      aspectMax: 1.25,
      variants: [
        [[[0.18, 0.1], [0.84, 0.1], [0.42, 0.94]]],
        [[[0.18, 0.1], [0.84, 0.1], [0.42, 0.94]], [[0.32, 0.52], [0.74, 0.52]]],
      ],
    },
    {
      symbol: '8',
      aspectMin: 0.38,
      aspectMax: 1.15,
      variants: [
        [[[0.5, 0.48], [0.22, 0.28], [0.34, 0.08], [0.66, 0.08], [0.78, 0.28], [0.5, 0.48], [0.2, 0.72], [0.34, 0.94], [0.68, 0.94], [0.8, 0.72], [0.5, 0.48]]],
      ],
    },
    {
      symbol: '9',
      aspectMin: 0.38,
      aspectMax: 1.15,
      variants: [
        [[[0.78, 0.36], [0.56, 0.52], [0.24, 0.42], [0.22, 0.16], [0.54, 0.06], [0.78, 0.22], [0.74, 0.65], [0.56, 0.94]]],
      ],
    },
    {
      symbol: 'x',
      aspectMin: 0.58,
      aspectMax: 1.85,
      variants: [
        [[[0.16, 0.14], [0.84, 0.86]], [[0.84, 0.14], [0.16, 0.86]]],
        [[[0.12, 0.18], [0.44, 0.5], [0.14, 0.86]], [[0.86, 0.18], [0.54, 0.5], [0.86, 0.86]]],
        [[[0.12, 0.28], [0.42, 0.2], [0.5, 0.52], [0.36, 0.86], [0.14, 0.8]], [[0.86, 0.22], [0.56, 0.48], [0.64, 0.84], [0.9, 0.84]]],
        [[[0.12, 0.32], [0.38, 0.18], [0.56, 0.68], [0.82, 0.82], [0.9, 0.58]], [[0.82, 0.18], [0.52, 0.52], [0.18, 0.86]]],
      ],
    },
    {
      symbol: 'y',
      aspectMin: 0.4,
      aspectMax: 1.25,
      variants: [
        [[[0.18, 0.1], [0.48, 0.56]], [[0.82, 0.1], [0.26, 0.94]]],
        [[[0.2, 0.12], [0.25, 0.52], [0.52, 0.56], [0.78, 0.12], [0.72, 0.8], [0.45, 0.95], [0.2, 0.86]]],
      ],
    },
    {
      symbol: 'a',
      aspectMin: 0.55,
      aspectMax: 1.4,
      variants: [
        [[[0.74, 0.32], [0.44, 0.16], [0.18, 0.38], [0.22, 0.76], [0.52, 0.86], [0.76, 0.62], [0.78, 0.22], [0.82, 0.86]]],
      ],
    },
    {
      symbol: 'b',
      aspectMin: 0.4,
      aspectMax: 1.15,
      variants: [
        [[[0.22, 0.06], [0.22, 0.92], [0.64, 0.88], [0.8, 0.66], [0.64, 0.46], [0.22, 0.52]]],
      ],
    },
    {
      symbol: 'c',
      aspectMin: 0.42,
      aspectMax: 1.25,
      variants: [
        [[[0.8, 0.24], [0.52, 0.1], [0.2, 0.32], [0.2, 0.68], [0.52, 0.9], [0.8, 0.76]]],
      ],
    },
    {
      symbol: 'n',
      aspectMin: 0.55,
      aspectMax: 1.45,
      variants: [
        [[[0.2, 0.88], [0.2, 0.2], [0.52, 0.14], [0.78, 0.32], [0.8, 0.88]]],
      ],
    },
    {
      symbol: '+',
      aspectMin: 0.6,
      aspectMax: 1.6,
      variants: [
        [[[0.5, 0.1], [0.5, 0.9]], [[0.1, 0.5], [0.9, 0.5]]],
      ],
    },
    {
      symbol: '(',
      aspectMin: 0.1,
      aspectMax: 0.55,
      variants: [
        [[[0.78, 0.05], [0.36, 0.28], [0.26, 0.5], [0.36, 0.72], [0.78, 0.95]]],
      ],
    },
    {
      symbol: ')',
      aspectMin: 0.1,
      aspectMax: 0.55,
      variants: [
        [[[0.22, 0.05], [0.64, 0.28], [0.74, 0.5], [0.64, 0.72], [0.22, 0.95]]],
      ],
    },
    {
      symbol: '<',
      aspectMin: 0.4,
      aspectMax: 1.35,
      variants: [
        [[[0.82, 0.14], [0.18, 0.5], [0.82, 0.86]]],
      ],
    },
    {
      symbol: '>',
      aspectMin: 0.4,
      aspectMax: 1.35,
      variants: [
        [[[0.18, 0.14], [0.82, 0.5], [0.18, 0.86]]],
      ],
    },
  ];

  cachedTemplates = specs.map((sp) => ({
    symbol: sp.symbol,
    aspectMin: sp.aspectMin,
    aspectMax: sp.aspectMax,
    grids: sp.variants.map((v) => rasterizeStrokesToGrid(buildPolyStrokes(v))),
  }));
  return cachedTemplates;
}

function cosineSim(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / Math.sqrt(na * nb);
}

function classifyGlyphCluster(cluster: GlyphCluster, boxes: StrokeBox[]): string {
  const aspect = cluster.w / cluster.h;

  // 2 horizontal parallel bars => '='
  if (boxes.length === 2 && boxes[0].isHorizBar && boxes[1].isHorizBar) {
    return ' = ';
  }
  // 1 isolated horizontal bar => '-'
  if (boxes.length === 1 && boxes[0].isHorizBar && cluster.w >= 12 && aspect >= 2.1) {
    return ' - ';
  }
  // 2 crossing strokes => '+' vs 'x'
  if (boxes.length === 2) {
    const b0 = boxes[0];
    const b1 = boxes[1];
    const horizAndVert =
      (b0.isHorizBar && b1.isVertBar) || (b1.isHorizBar && b0.isVertBar);
    if (horizAndVert) {
      return ' + ';
    }
    if (
      (b0.isDot && b1.isVertBar && b0.cy < b1.minY) ||
      (b1.isDot && b0.isVertBar && b1.cy < b0.minY)
    ) {
      return 'i';
    }
  }
  // Single tall vertical bar => '1'
  if (boxes.length === 1 && boxes[0].isVertBar && aspect <= 0.26) {
    return '1';
  }

  // Tall single curved arc => '(' or ')'
  if (boxes.length === 1 && aspect <= 0.48 && cluster.h >= 24) {
    const pts = boxes[0].stroke.points;
    if (pts.length >= 4) {
      const startX = (pts[0].x - cluster.minX) / cluster.w;
      const endX = (pts[pts.length - 1].x - cluster.minX) / cluster.w;
      let midXSum = 0;
      let midCount = 0;
      for (const p of pts) {
        const ny = (p.y - cluster.minY) / cluster.h;
        if (ny >= 0.3 && ny <= 0.7) {
          midXSum += (p.x - cluster.minX) / cluster.w;
          midCount += 1;
        }
      }
      if (midCount > 0) {
        const midX = midXSum / midCount;
        const endAvgX = (startX + endX) / 2;
        if (endAvgX - midX > 0.25) return '(';
        if (midX - endAvgX > 0.25) return ')';
      }
    }
  }

  // Single diagonal slash
  if (boxes.length === 1 && boxes[0].stroke.points.length <= 16) {
    const pts = boxes[0].stroke.points;
    const dx = pts[pts.length - 1].x - pts[0].x;
    const dy = pts[pts.length - 1].y - pts[0].y;
    if (Math.abs(dx) > 10 && Math.abs(dy) > 10 && Math.abs(dx / dy) > 0.35 && Math.abs(dx / dy) < 1.8) {
      let maxDev = 0;
      const len = Math.hypot(dx, dy);
      for (const p of pts) {
        const dev =
          Math.abs(dy * (p.x - pts[0].x) - dx * (p.y - pts[0].y)) / Math.max(1, len);
        if (dev > maxDev) maxDev = dev;
      }
      if (maxDev < Math.max(5, len * 0.08)) {
        if ((dx > 0 && dy < 0) || (dx < 0 && dy > 0)) {
          return '/';
        }
      }
    }
  }

  const grid = rasterizeStrokesToGrid(cluster.strokes);
  const templates = getGlyphTemplates();
  let bestSym = 'x';
  let bestScore = -1;

  for (const tpl of templates) {
    if (aspect < tpl.aspectMin * 0.65 || aspect > tpl.aspectMax * 1.45) continue;
    for (const tGrid of tpl.grids) {
      let score = cosineSim(grid, tGrid);
      if (aspect >= tpl.aspectMin && aspect <= tpl.aspectMax) {
        score += 0.03;
      }
      if (tpl.symbol === '+' && boxes.length === 2) {
        const hasOrth = boxes.some((b) => b.isHorizBar || b.isVertBar);
        if (hasOrth) score += 0.14;
      }
      if (tpl.symbol === 'x' && boxes.length === 2) {
        const bothNonBar = boxes.every((b) => !b.isHorizBar && !b.isVertBar);
        if (bothNonBar) score += 0.12;
      }
      if (score > bestScore) {
        bestScore = score;
        bestSym = tpl.symbol;
      }
    }
  }

  if (bestSym === '+' || bestSym === '<' || bestSym === '>') {
    return ` ${bestSym} `;
  }
  return bestSym;
}

function isConvexRightArc(box: StrokeBox): boolean {
  const pts = box.stroke.points;
  if (pts.length < 3 || box.isHorizBar) return false;
  const endsAvgX = (pts[0].x + pts[pts.length - 1].x) / 2;
  const midX = pts[Math.floor(pts.length / 2)].x;
  return midX > endsAvgX + box.w * 0.15;
}

function isConvexLeftArc(box: StrokeBox): boolean {
  const pts = box.stroke.points;
  if (pts.length < 3 || box.isHorizBar) return false;
  const endsAvgX = (pts[0].x + pts[pts.length - 1].x) / 2;
  const midX = pts[Math.floor(pts.length / 2)].x;
  return midX < endsAvgX - box.w * 0.15;
}

function clusterStrokes(boxes: StrokeBox[]): Array<{ cluster: GlyphCluster; boxes: StrokeBox[] }> {
  if (boxes.length === 0) return [];
  const sorted = [...boxes].sort((a, b) => a.minX - b.minX);
  const groups: StrokeBox[][] = [];

  for (const box of sorted) {
    let attached = false;
    for (let i = groups.length - 1; i >= 0; i--) {
      const grp = groups[i];
      const gMinX = Math.min(...grp.map((b) => b.minX));
      const gMaxX = Math.max(...grp.map((b) => b.maxX));
      const gMinY = Math.min(...grp.map((b) => b.minY));
      const gMaxY = Math.max(...grp.map((b) => b.maxY));
      const gW = Math.max(8, gMaxX - gMinX);
      const gH = Math.max(8, gMaxY - gMinY);

      const xOverlap = Math.min(box.maxX, gMaxX) - Math.max(box.minX, gMinX);
      const yOverlap = Math.min(box.maxY, gMaxY) - Math.max(box.minY, gMinY);
      const horizClose = Math.abs(box.cx - (gMinX + gMaxX) / 2) <= Math.max(gW, box.w) * 0.72;
      const vertStackedEquals =
        box.isHorizBar &&
        grp.length === 1 &&
        grp[0].isHorizBar &&
        xOverlap > Math.min(box.w, grp[0].w) * 0.45 &&
        Math.abs(box.cy - grp[0].cy) <= Math.max(box.w, grp[0].w) * 0.85;
      const twoStrokeCapOnDigit =
        (box.isHorizBar || grp.some((b) => b.isHorizBar)) &&
        grp.length === 1 &&
        box.isHorizBar !== grp[0].isHorizBar &&
        xOverlap > Math.min(box.w, gW) * 0.25 &&
        yOverlap > -Math.max(gH, box.h) * 0.25;
      const cursiveXPair =
        grp.length === 1 &&
        !box.isHorizBar &&
        !grp[0].isHorizBar &&
        yOverlap >= Math.min(box.h, gH) * 0.55 &&
        xOverlap >= -Math.max(box.h, gH) * 0.22 &&
        isConvexRightArc(grp[0]) &&
        isConvexLeftArc(box);
      const stackedDot =
        (box.isDot || grp.some((b) => b.isDot)) &&
        xOverlap > -10 &&
        Math.abs(box.cy - (gMinY + gMaxY) / 2) <= Math.max(gH, box.h) * 1.4;

      if (
        vertStackedEquals ||
        twoStrokeCapOnDigit ||
        cursiveXPair ||
        stackedDot ||
        (xOverlap >= Math.min(box.w, gW) * 0.35 &&
          (yOverlap > -Math.max(box.h, gH) * 0.3 || horizClose))
      ) {
        grp.push(box);
        attached = true;
        break;
      }
    }
    if (!attached) {
      groups.push([box]);
    }
  }

  return groups
    .map((grp) => {
      const minX = Math.min(...grp.map((b) => b.minX));
      const minY = Math.min(...grp.map((b) => b.minY));
      const maxX = Math.max(...grp.map((b) => b.maxX));
      const maxY = Math.max(...grp.map((b) => b.maxY));
      return {
        boxes: grp,
        cluster: {
          strokes: grp.map((b) => b.stroke),
          minX,
          minY,
          maxX,
          maxY,
          w: Math.max(1, maxX - minX),
          h: Math.max(1, maxY - minY),
          cx: (minX + maxX) / 2,
          cy: (minY + maxY) / 2,
        },
      };
    })
    .sort((a, b) => a.cluster.cx - b.cluster.cx);
}

function recognizeLinearSequence(boxes: StrokeBox[]): string {
  if (boxes.length === 0) return '';

  // Detect square-root radical covering inner strokes
  for (let i = 0; i < boxes.length; i++) {
    const rad = boxes[i];
    if (rad.w > 34 && rad.h > 22) {
      const inside = boxes.filter(
        (b, idx) =>
          idx !== i &&
          b.minX >= rad.minX + rad.w * 0.16 &&
          b.maxX <= rad.maxX + 12 &&
          b.minY >= rad.minY - 6 &&
          b.maxY <= rad.maxY + 14
      );
      if (inside.length >= 1) {
        const pts = rad.stroke.points;
        const hasTopRoof = pts.some(
          (p) => p.y <= rad.minY + rad.h * 0.25 && p.x >= rad.minX + rad.w * 0.45
        );
        const hasDip = pts.some(
          (p) => p.y >= rad.maxY - rad.h * 0.2 && p.x <= rad.minX + rad.w * 0.55
        );
        if (hasTopRoof && hasDip) {
          const before = boxes.filter((b) => b.maxX < rad.minX + 6);
          const after = boxes.filter((b) => b.minX > rad.maxX + 6);
          const innerStr = recognizeLinearSequence(inside);
          const beforeStr = recognizeLinearSequence(before);
          const afterStr = recognizeLinearSequence(after);
          return `${beforeStr}\\sqrt{${innerStr || 'x'}}${afterStr}`;
        }
      }
    }
  }

  // Detect wide fraction bar with strokes strictly above AND strictly below
  for (let i = 0; i < boxes.length; i++) {
    const bar = boxes[i];
    if (!bar.isHorizBar || bar.w < 26) continue;
    const above = boxes.filter(
      (b, idx) =>
        idx !== i &&
        b.maxY <= bar.minY + 10 &&
        b.cx >= bar.minX - 10 &&
        b.cx <= bar.maxX + 10
    );
    const below = boxes.filter(
      (b, idx) =>
        idx !== i &&
        b.minY >= bar.maxY - 10 &&
        b.cx >= bar.minX - 10 &&
        b.cx <= bar.maxX + 10
    );
    if (above.length >= 1 && below.length >= 1) {
      const usedSet = new Set([
        bar.strokeIdx,
        ...above.map((b) => b.strokeIdx),
        ...below.map((b) => b.strokeIdx),
      ]);
      const leftSide = boxes.filter((b) => !usedSet.has(b.strokeIdx) && b.cx < bar.minX);
      const rightSide = boxes.filter((b) => !usedSet.has(b.strokeIdx) && b.cx > bar.maxX);
      const numStr = recognizeLinearSequence(above);
      const denStr = recognizeLinearSequence(below);
      return `${recognizeLinearSequence(leftSide)}\\frac{${numStr || 'a'}}{${denStr || 'b'}}${recognizeLinearSequence(rightSide)}`;
    }
  }

  const items = clusterStrokes(boxes);
  const tokens: Array<{ sym: string; cluster: GlyphCluster }> = items.map((it) => ({
    sym: classifyGlyphCluster(it.cluster, it.boxes),
    cluster: it.cluster,
  }));

  let out = '';
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    const prev = i > 0 ? tokens[i - 1] : null;
    const curIsOperator = /^\s*[+\-=<>()]\s*$/.test(cur.sym);
    const prevIsOperator = prev ? /^\s*[+\-=<>()]\s*$/.test(prev.sym) : true;
    const isElevatedSuperscript =
      prev &&
      !curIsOperator &&
      !prevIsOperator &&
      cur.cluster.cy < prev.cluster.minY + prev.cluster.h * 0.45 &&
      cur.cluster.maxY < prev.cluster.cy + prev.cluster.h * 0.25;

    if (isElevatedSuperscript) {
      out += `^{${cur.sym.trim()}}`;
    } else {
      out += cur.sym;
    }
  }
  return out;
}

export function recognizeMathStrokesOffline(strokes: HandwritingStroke[]): string {
  if (strokes.length === 0) return '';
  const boxes = strokes
    .map((s, idx) => measureStrokeBox(s, idx))
    .filter((b) => b.stroke.points.length > 0);
  if (boxes.length === 0) return '';

  const sortedY = [...boxes].sort((a, b) => a.minY - b.minY);
  const rows: StrokeBox[][] = [[sortedY[0]]];
  for (let i = 1; i < sortedY.length; i++) {
    const b = sortedY[i];
    const prevRow = rows[rows.length - 1];
    const prevRowMaxY = Math.max(...prevRow.map((r) => r.maxY));
    const avgRowH =
      prevRow.reduce((acc, r) => acc + r.h, 0) / Math.max(1, prevRow.length);
    if (b.minY > prevRowMaxY + Math.max(24, avgRowH * 0.75)) {
      rows.push([b]);
    } else {
      prevRow.push(b);
    }
  }

  const lines = rows.map((r) => recognizeLinearSequence(r).trim()).filter(Boolean);
  return normalizeMathLatex(lines.join('\n'));
}
