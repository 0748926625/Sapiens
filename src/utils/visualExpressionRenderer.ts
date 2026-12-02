import { VISUAL_SYMBOL_META } from '../components/ChalkVisualIcon';
import type {
  VisualBoardTheme,
  VisualExpressionFactor,
  VisualExpressionTerm,
  VisualExpressionToken,
  VisualSymbolId,
} from '../types/classroom';

export interface VisualExpressionPreset {
  id: string;
  label: string;
  title: string;
  subtitle: string;
  terms: VisualExpressionTerm[];
}

let seqCounter = 1;
export const nextVisualId = (prefix = 'v'): string => {
  seqCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${seqCounter}`;
};

export const symTok = (symbol: VisualSymbolId): VisualExpressionToken => ({
  id: nextVisualId('tok'),
  kind: 'symbol',
  symbol,
});

export const mathTok = (text: string): VisualExpressionToken => ({
  id: nextVisualId('tok'),
  kind: 'math',
  text,
});

export const buildVisualPresets = (): VisualExpressionPreset[] => [
  {
    id: 'houses-classic',
    label: 'Maisons (Modèle tableau)',
    title: 'Expression avec maisons colorées',
    subtitle: 'Identifier les termes, les facteurs de chaque terme et les éléments communs.',
    terms: [
      {
        id: nextVisualId('t'),
        sign: '+',
        factors: [
          {
            id: nextVisualId('f'),
            wrappedInParens: true,
            showTimesBefore: false,
            innerOp: 'none',
            items: [symTok('house-blue'), symTok('house-red')],
          },
          {
            id: nextVisualId('f'),
            wrappedInParens: true,
            showTimesBefore: true,
            innerOp: 'none',
            items: [symTok('house-yellow'), symTok('house-red'), symTok('house-yellow')],
          },
        ],
      },
      {
        id: nextVisualId('t'),
        sign: '+',
        factors: [
          {
            id: nextVisualId('f'),
            wrappedInParens: false,
            showTimesBefore: false,
            innerOp: 'none',
            items: [
              symTok('house-purple'),
              symTok('house-red'),
              symTok('house-purple'),
              symTok('house-purple'),
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'houses-factor-common',
    label: 'Facteur commun (Maisons + x)',
    title: 'Repérer un facteur commun visuel',
    subtitle: 'Observe chaque terme et repère ce qui est identique dans les deux produits.',
    terms: [
      {
        id: nextVisualId('t'),
        sign: '+',
        factors: [
          {
            id: nextVisualId('f'),
            wrappedInParens: false,
            showTimesBefore: false,
            innerOp: 'none',
            items: [symTok('house-blue')],
          },
          {
            id: nextVisualId('f'),
            wrappedInParens: true,
            showTimesBefore: true,
            innerOp: '+',
            items: [mathTok('x'), mathTok('3')],
          },
        ],
      },
      {
        id: nextVisualId('t'),
        sign: '-',
        factors: [
          {
            id: nextVisualId('f'),
            wrappedInParens: false,
            showTimesBefore: false,
            innerOp: 'none',
            items: [symTok('house-green')],
          },
          {
            id: nextVisualId('f'),
            wrappedInParens: true,
            showTimesBefore: true,
            innerOp: '+',
            items: [mathTok('x'), mathTok('3')],
          },
        ],
      },
    ],
  },
  {
    id: 'shapes-product-sum',
    label: 'Objets & Parenthèses',
    title: 'Décomposer en termes et facteurs',
    subtitle: 'Combien y a-t-il de termes ? Quels sont les facteurs de chaque terme ?',
    terms: [
      {
        id: nextVisualId('t'),
        sign: '+',
        factors: [
          {
            id: nextVisualId('f'),
            wrappedInParens: true,
            showTimesBefore: false,
            innerOp: '+',
            items: [symTok('star-gold'), symTok('apple-red')],
          },
          {
            id: nextVisualId('f'),
            wrappedInParens: false,
            showTimesBefore: true,
            innerOp: 'none',
            items: [symTok('circle-sky')],
          },
        ],
      },
      {
        id: nextVisualId('t'),
        sign: '-',
        factors: [
          {
            id: nextVisualId('f'),
            wrappedInParens: false,
            showTimesBefore: false,
            innerOp: 'none',
            items: [mathTok('2')],
          },
          {
            id: nextVisualId('f'),
            wrappedInParens: true,
            showTimesBefore: true,
            innerOp: '+',
            items: [symTok('diamond-violet'), symTok('star-gold')],
          },
        ],
      },
    ],
  },
  {
    id: 'houses-three-terms',
    label: '3 Termes (Maisons & Étoiles)',
    title: 'Expression à trois termes',
    subtitle: 'Repère les signes + et − qui séparent les termes.',
    terms: [
      {
        id: nextVisualId('t'),
        sign: '+',
        factors: [
          {
            id: nextVisualId('f'),
            wrappedInParens: false,
            showTimesBefore: false,
            innerOp: 'none',
            items: [symTok('house-orange'), symTok('star-gold')],
          },
        ],
      },
      {
        id: nextVisualId('t'),
        sign: '+',
        factors: [
          {
            id: nextVisualId('f'),
            wrappedInParens: true,
            showTimesBefore: false,
            innerOp: '-',
            items: [symTok('house-blue'), symTok('house-red')],
          },
          {
            id: nextVisualId('f'),
            wrappedInParens: false,
            showTimesBefore: true,
            innerOp: 'none',
            items: [mathTok('x')],
          },
        ],
      },
      {
        id: nextVisualId('t'),
        sign: '-',
        factors: [
          {
            id: nextVisualId('f'),
            wrappedInParens: false,
            showTimesBefore: false,
            innerOp: 'none',
            items: [symTok('house-green'), symTok('house-green')],
          },
        ],
      },
    ],
  },
];

function drawSymbolOnCanvas(
  ctx: CanvasRenderingContext2D,
  symbol: VisualSymbolId,
  cx: number,
  cy: number,
  size: number
) {
  const meta = VISUAL_SYMBOL_META[symbol] ?? VISUAL_SYMBOL_META['house-blue'];
  const s = size / 64;

  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Subtle chalk-dust / soft shadow
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 2;

  if (symbol.startsWith('house-')) {
    // Chimney
    ctx.fillStyle = meta.fill;
    ctx.strokeStyle = meta.stroke;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(42, 13, 7, 12, 1.5);
    ctx.fill();
    ctx.stroke();

    // Roof
    ctx.beginPath();
    ctx.moveTo(32, 8);
    ctx.lineTo(6, 31);
    ctx.lineTo(58, 31);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Body
    ctx.beginPath();
    ctx.roundRect(12, 30, 40, 26, 2.5);
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Door
    ctx.fillStyle = meta.accent;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(19, 39, 9, 17, 1.5);
    ctx.fill();
    ctx.stroke();

    // Window
    ctx.beginPath();
    ctx.roundRect(35, 36, 10, 10, 1.5);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(40, 36);
    ctx.lineTo(40, 46);
    ctx.moveTo(35, 41);
    ctx.lineTo(45, 41);
    ctx.stroke();
  } else if (symbol === 'star-gold') {
    const pts = [
      [32, 7],
      [39.5, 23],
      [57, 25.5],
      [44, 38],
      [47.5, 55.5],
      [32, 47],
      [16.5, 55.5],
      [20, 38],
      [7, 25.5],
      [24.5, 23],
    ];
    ctx.fillStyle = meta.fill;
    ctx.strokeStyle = meta.stroke;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (symbol === 'circle-sky') {
    ctx.fillStyle = meta.fill;
    ctx.strokeStyle = meta.stroke;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(32, 32, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    ctx.beginPath();
    ctx.arc(25, 25, 5, 0, Math.PI * 2);
    ctx.fill();
  } else if (symbol === 'square-emerald') {
    ctx.fillStyle = meta.fill;
    ctx.strokeStyle = meta.stroke;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(11, 11, 42, 42, 6);
    ctx.fill();
    ctx.stroke();
  } else if (symbol === 'triangle-rose') {
    ctx.fillStyle = meta.fill;
    ctx.strokeStyle = meta.stroke;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(32, 10);
    ctx.lineTo(56, 53);
    ctx.lineTo(8, 53);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (symbol === 'apple-red') {
    ctx.strokeStyle = '#BBF7D0';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(32, 18);
    ctx.quadraticCurveTo(34, 9, 42, 8);
    ctx.stroke();

    ctx.fillStyle = meta.accent;
    ctx.beginPath();
    ctx.ellipse(38, 13, 6, 3.2, (-20 * Math.PI) / 180, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = meta.fill;
    ctx.strokeStyle = meta.stroke;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(32, 22);
    ctx.bezierCurveTo(24, 16, 12, 20, 12, 34);
    ctx.bezierCurveTo(12, 47, 21, 56, 27, 56);
    ctx.bezierCurveTo(30, 56, 31, 54, 32, 54);
    ctx.bezierCurveTo(33, 54, 34, 56, 37, 56);
    ctx.bezierCurveTo(43, 56, 52, 47, 52, 34);
    ctx.bezierCurveTo(52, 20, 40, 16, 32, 22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (symbol === 'book-teal') {
    ctx.fillStyle = meta.fill;
    ctx.strokeStyle = meta.stroke;
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    ctx.roundRect(12, 10, 40, 44, 4);
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = meta.accent;
    ctx.beginPath();
    ctx.roundRect(12, 10, 9, 44, 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(27, 22);
    ctx.lineTo(44, 22);
    ctx.moveTo(27, 30);
    ctx.lineTo(42, 30);
    ctx.stroke();
  } else if (symbol === 'heart-pink') {
    ctx.fillStyle = meta.fill;
    ctx.strokeStyle = meta.stroke;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(32, 54);
    ctx.bezierCurveTo(14, 41, 8, 30, 8, 21);
    ctx.bezierCurveTo(8, 13, 14, 8, 21, 8);
    ctx.bezierCurveTo(26, 8, 30, 11, 32, 15);
    ctx.bezierCurveTo(34, 11, 38, 8, 43, 8);
    ctx.bezierCurveTo(50, 8, 56, 13, 56, 21);
    ctx.bezierCurveTo(56, 30, 50, 41, 32, 54);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (symbol === 'sun-amber') {
    ctx.fillStyle = meta.fill;
    ctx.strokeStyle = meta.stroke;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(32, 32, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 2.8;
    for (let deg = 0; deg < 360; deg += 45) {
      const rad = (deg * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(32 + Math.cos(rad) * 19, 32 + Math.sin(rad) * 19);
      ctx.lineTo(32 + Math.cos(rad) * 26, 32 + Math.sin(rad) * 26);
      ctx.stroke();
    }
  } else if (symbol === 'cube-indigo') {
    ctx.strokeStyle = meta.stroke;
    ctx.lineWidth = 2;
    ctx.fillStyle = meta.stroke;
    ctx.beginPath();
    ctx.moveTo(32, 8);
    ctx.lineTo(54, 20);
    ctx.lineTo(32, 32);
    ctx.lineTo(10, 20);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = meta.fill;
    ctx.beginPath();
    ctx.moveTo(10, 20);
    ctx.lineTo(32, 32);
    ctx.lineTo(32, 56);
    ctx.lineTo(10, 44);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = meta.accent;
    ctx.beginPath();
    ctx.moveTo(54, 20);
    ctx.lineTo(32, 32);
    ctx.lineTo(32, 56);
    ctx.lineTo(54, 44);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // diamond-violet
    ctx.fillStyle = meta.fill;
    ctx.strokeStyle = meta.stroke;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(32, 7);
    ctx.lineTo(56, 32);
    ctx.lineTo(32, 57);
    ctx.lineTo(8, 32);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

type RenderNode =
  | { kind: 'op'; text: string; width: number }
  | { kind: 'paren'; char: '(' | ')'; width: number }
  | { kind: 'symbol'; symbol: VisualSymbolId; width: number }
  | { kind: 'math'; text: string; italic: boolean; width: number };

const isVariableToken = (txt: string): boolean => /^[a-zA-Z]+$/.test(txt.trim());

export function renderVisualExpressionToDataUrl(params: {
  title: string;
  subtitle?: string;
  terms: VisualExpressionTerm[];
  theme?: VisualBoardTheme;
}): string {
  const width = 1600;
  const height = 900;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const theme = params.theme ?? 'slate';
  const palette =
    theme === 'chalk-green'
      ? {
          bgTop: '#133728',
          bgBottom: '#0B241A',
          border: '#2B5B45',
          title: '#F8FAFC',
          subtitle: '#CBD5E1',
          ink: '#F8FAFC',
          opInk: '#FDE68A',
          mathInk: '#BAE6FD',
        }
      : theme === 'light'
        ? {
            bgTop: '#FFFFFF',
            bgBottom: '#F1F5F9',
            border: '#CBD5E1',
            title: '#0F172A',
            subtitle: '#475569',
            ink: '#0F172A',
            opInk: '#0369A1',
            mathInk: '#4338CA',
          }
        : {
            bgTop: '#181C24',
            bgBottom: '#0D1119',
            border: '#2A3447',
            title: '#F8FAFC',
            subtitle: '#CBD5E1',
            ink: '#F8FAFC',
            opInk: '#F8FAFC',
            mathInk: '#BAE6FD',
          };

  // Board gradient background
  const grad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.45,
    120,
    width * 0.5,
    height * 0.5,
    width * 0.65
  );
  grad.addColorStop(0, palette.bgTop);
  grad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle chalk smudge / texture spots for dark boards
  if (theme !== 'light') {
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.02)';
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.ellipse(
        180 + ((i * 193) % 1240),
        160 + ((i * 137) % 580),
        140,
        42,
        ((i * 23) % 180) * (Math.PI / 180),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    ctx.restore();
  }

  // Board inner frame
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(24, 24, width - 48, height - 48, 24);
  ctx.stroke();

  // Header title
  const cleanTitle = params.title.trim();
  if (cleanTitle) {
    ctx.fillStyle = palette.title;
    ctx.font = '700 36px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(cleanTitle.slice(0, 72), width / 2, 66);
  }

  // Flatten expression into renderable nodes
  const rawNodes: Array<
    | { kind: 'op'; text: string }
    | { kind: 'paren'; char: '(' | ')' }
    | { kind: 'symbol'; symbol: VisualSymbolId }
    | { kind: 'math'; text: string; italic: boolean }
  > = [];

  params.terms.forEach((term, tIdx) => {
    if (tIdx > 0 || term.sign === '-') {
      rawNodes.push({ kind: 'op', text: term.sign === '-' ? '−' : '+' });
    }
    term.factors.forEach((factor, fIdx) => {
      if (fIdx > 0 && factor.showTimesBefore !== false) {
        rawNodes.push({ kind: 'op', text: '×' });
      }
      if (factor.wrappedInParens) {
        rawNodes.push({ kind: 'paren', char: '(' });
      }
      factor.items.forEach((tok, iIdx) => {
        if (iIdx > 0 && factor.innerOp && factor.innerOp !== 'none') {
          rawNodes.push({
            kind: 'op',
            text: factor.innerOp === '-' ? '−' : factor.innerOp,
          });
        }
        if (tok.kind === 'symbol' && tok.symbol) {
          rawNodes.push({ kind: 'symbol', symbol: tok.symbol });
        } else if (tok.text?.trim()) {
          const clean = tok.text.trim();
          rawNodes.push({ kind: 'math', text: clean, italic: isVariableToken(clean) });
        }
      });
      if (factor.wrappedInParens) {
        rawNodes.push({ kind: 'paren', char: ')' });
      }
    });
  });

  // Compute scale so even long expressions fit cleanly inside width
  const countWeight = rawNodes.reduce((acc, n) => {
    if (n.kind === 'symbol') return acc + 1.15;
    if (n.kind === 'op') return acc + 0.72;
    if (n.kind === 'paren') return acc + 0.45;
    return acc + Math.max(0.65, n.text.length * 0.42);
  }, 0);

  const scale = Math.max(0.54, Math.min(1.12, 12.2 / Math.max(4, countWeight)));
  const symbolSize = Math.round(112 * scale);
  const gap = Math.round(14 * scale);
  const parenFontSize = Math.round(148 * scale);
  const opFontSize = Math.round(88 * scale);
  const mathFontSize = Math.round(84 * scale);

  const measured: RenderNode[] = rawNodes.map((n) => {
    if (n.kind === 'symbol') {
      return { ...n, width: symbolSize };
    }
    if (n.kind === 'op') {
      ctx.font = `700 ${opFontSize}px system-ui, -apple-system, sans-serif`;
      return { ...n, width: Math.max(Math.round(52 * scale), ctx.measureText(n.text).width + 8) };
    }
    if (n.kind === 'paren') {
      ctx.font = `300 ${parenFontSize}px system-ui, -apple-system, sans-serif`;
      return { ...n, width: Math.max(Math.round(34 * scale), ctx.measureText(n.char).width) };
    }
    ctx.font = n.italic
      ? `italic 700 ${mathFontSize}px Georgia, "Times New Roman", serif`
      : `700 ${mathFontSize}px system-ui, -apple-system, sans-serif`;
    return { ...n, width: Math.max(Math.round(44 * scale), ctx.measureText(n.text).width + 12) };
  });

  // Wrap into 1 or 2 centered lines if needed
  const maxLineWidth = width - 160;
  const lines: RenderNode[][] = [];
  let currentLine: RenderNode[] = [];
  let currentLineWidth = 0;

  for (const node of measured) {
    const extra = currentLine.length > 0 ? gap + node.width : node.width;
    if (currentLine.length > 0 && currentLineWidth + extra > maxLineWidth) {
      lines.push(currentLine);
      currentLine = [node];
      currentLineWidth = node.width;
    } else {
      currentLine.push(node);
      currentLineWidth += extra;
    }
  }
  if (currentLine.length > 0) {
    lines.push(currentLine);
  }

  const cleanSubtitle = (params.subtitle || '').trim();
  const centerAreaTop = cleanTitle ? 140 : 80;
  const centerAreaBottom = cleanSubtitle ? height - 150 : height - 80;
  const lineHeight = Math.round(145 * scale);
  const totalBlockH = lines.length * lineHeight + Math.max(0, lines.length - 1) * 26;
  const startY = centerAreaTop + Math.max(0, (centerAreaBottom - centerAreaTop - totalBlockH) / 2);

  lines.forEach((line, lineIdx) => {
    const lineW =
      line.reduce((sum, n) => sum + n.width, 0) + Math.max(0, line.length - 1) * gap;
    let cursorX = (width - lineW) / 2;
    const cy = startY + lineIdx * (lineHeight + 26) + lineHeight / 2;

    line.forEach((node) => {
      const nodeCenterX = cursorX + node.width / 2;
      if (node.kind === 'symbol') {
        drawSymbolOnCanvas(ctx, node.symbol, nodeCenterX, cy, symbolSize);
      } else if (node.kind === 'op') {
        ctx.fillStyle = palette.opInk;
        ctx.font = `700 ${opFontSize}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(node.text, nodeCenterX, cy + 2);
      } else if (node.kind === 'paren') {
        ctx.fillStyle = palette.ink;
        ctx.font = `300 ${parenFontSize}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(node.char, nodeCenterX, cy - 4);
      } else {
        ctx.fillStyle = palette.mathInk;
        ctx.font = node.italic
          ? `italic 700 ${mathFontSize}px Georgia, "Times New Roman", serif`
          : `700 ${mathFontSize}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(node.text, nodeCenterX, cy + 2);
      }
      cursorX += node.width + gap;
    });
  });

  // Footer instruction / question
  if (cleanSubtitle) {
    ctx.fillStyle = palette.subtitle;
    ctx.font = '600 28px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(cleanSubtitle.slice(0, 105), width / 2, height - 62);
  }

  return canvas.toDataURL('image/png');
}
