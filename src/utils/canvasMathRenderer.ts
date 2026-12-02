import type { BoardDrawingStroke, BoardLatexBlock } from '../types/classroom';
import { normalizeMathLatex } from './mathLatexDisambiguation';

type TextStyleKind = 'var' | 'op' | 'num' | 'plain';

type MathNode =
  | { kind: 'text'; text: string; style: TextStyleKind }
  | { kind: 'frac'; num: MathNode[]; den: MathNode[] }
  | { kind: 'sqrt'; index?: MathNode[]; inner: MathNode[] }
  | { kind: 'vec'; inner: MathNode[] }
  | { kind: 'script'; base: MathNode; sup?: MathNode[]; sub?: MathNode[] }
  | { kind: 'space'; widthEm: number };

interface BoxMetrics {
  width: number;
  ascent: number;
  descent: number;
}

const KNOWN_MATH_FUNCTIONS = new Set([
  'sin',
  'cos',
  'tan',
  'cot',
  'sec',
  'csc',
  'arcsin',
  'arccos',
  'arctan',
  'sinh',
  'cosh',
  'tanh',
  'ln',
  'log',
  'exp',
  'sqrt',
  'lim',
  'det',
  'dim',
  'deg',
  'max',
  'min',
  'sup',
  'inf',
  'arg',
  'mod',
  'pgcd',
  'ppcm',
]);

const LATEX_COMMAND_MAP: Record<string, { text: string; style: TextStyleKind }> = {
  times: { text: ' × ', style: 'op' },
  cdot: { text: ' · ', style: 'op' },
  div: { text: ' ÷ ', style: 'op' },
  pm: { text: ' ± ', style: 'op' },
  mp: { text: ' ∓ ', style: 'op' },
  leq: { text: ' ≤ ', style: 'op' },
  le: { text: ' ≤ ', style: 'op' },
  geq: { text: ' ≥ ', style: 'op' },
  ge: { text: ' ≥ ', style: 'op' },
  neq: { text: ' ≠ ', style: 'op' },
  ne: { text: ' ≠ ', style: 'op' },
  approx: { text: ' ≈ ', style: 'op' },
  equiv: { text: ' ≡ ', style: 'op' },
  sim: { text: ' ∼ ', style: 'op' },
  to: { text: ' → ', style: 'op' },
  rightarrow: { text: ' → ', style: 'op' },
  leftarrow: { text: ' ← ', style: 'op' },
  leftrightarrow: { text: ' ↔ ', style: 'op' },
  Rightarrow: { text: ' ⇒ ', style: 'op' },
  Leftarrow: { text: ' ⇐ ', style: 'op' },
  Leftrightarrow: { text: ' ⇔ ', style: 'op' },
  iff: { text: ' ⇔ ', style: 'op' },
  implies: { text: ' ⇒ ', style: 'op' },
  in: { text: ' ∈ ', style: 'op' },
  notin: { text: ' ∉ ', style: 'op' },
  subset: { text: ' ⊂ ', style: 'op' },
  subseteq: { text: ' ⊆ ', style: 'op' },
  cup: { text: ' ∪ ', style: 'op' },
  cap: { text: ' ∩ ', style: 'op' },
  emptyset: { text: '∅', style: 'op' },
  varnothing: { text: '∅', style: 'op' },
  forall: { text: '∀', style: 'op' },
  exists: { text: '∃', style: 'op' },
  infty: { text: '∞', style: 'op' },
  partial: { text: '∂', style: 'op' },
  nabla: { text: '∇', style: 'op' },
  sum: { text: '∑', style: 'op' },
  prod: { text: '∏', style: 'op' },
  int: { text: '∫', style: 'op' },
  pi: { text: 'π', style: 'var' },
  alpha: { text: 'α', style: 'var' },
  beta: { text: 'β', style: 'var' },
  gamma: { text: 'γ', style: 'var' },
  delta: { text: 'δ', style: 'var' },
  Delta: { text: 'Δ', style: 'op' },
  epsilon: { text: 'ε', style: 'var' },
  varepsilon: { text: 'ε', style: 'var' },
  theta: { text: 'θ', style: 'var' },
  lambda: { text: 'λ', style: 'var' },
  mu: { text: 'μ', style: 'var' },
  sigma: { text: 'σ', style: 'var' },
  Sigma: { text: 'Σ', style: 'op' },
  phi: { text: 'φ', style: 'var' },
  varphi: { text: 'φ', style: 'var' },
  omega: { text: 'ω', style: 'var' },
  Omega: { text: 'Ω', style: 'op' },
  degree: { text: '°', style: 'op' },
  circ: { text: '∘', style: 'op' },
  dots: { text: '…', style: 'op' },
  ldots: { text: '…', style: 'op' },
  cdots: { text: '⋯', style: 'op' },
  langle: { text: '⟨', style: 'op' },
  rangle: { text: '⟩', style: 'op' },
  lfloor: { text: '⌊', style: 'op' },
  rfloor: { text: '⌋', style: 'op' },
  lceil: { text: '⌈', style: 'op' },
  rceil: { text: '⌉', style: 'op' },
};

const BLACKBOARD_MAP: Record<string, string> = {
  R: 'ℝ',
  N: 'ℕ',
  Z: 'ℤ',
  Q: 'ℚ',
  C: 'ℂ',
};

function readBracedGroup(src: string, idx: number): { content: string; nextIdx: number } {
  while (idx < src.length && src[idx] === ' ') idx++;
  if (idx >= src.length) return { content: '', nextIdx: idx };
  if (src[idx] !== '{') {
    if (src[idx] === '\\') {
      const m = /^\\[a-zA-Z]+/.exec(src.slice(idx));
      if (m) return { content: m[0], nextIdx: idx + m[0].length };
    }
    return { content: src[idx], nextIdx: idx + 1 };
  }
  let depth = 0;
  const start = idx + 1;
  let i = idx;
  while (i < src.length) {
    if (src[i] === '\\' && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) {
        return { content: src.slice(start, i), nextIdx: i + 1 };
      }
    }
    i++;
  }
  return { content: src.slice(start), nextIdx: src.length };
}

function readBracketGroup(src: string, idx: number): { content: string; nextIdx: number } | null {
  while (idx < src.length && src[idx] === ' ') idx++;
  if (src[idx] !== '[') return null;
  let depth = 0;
  const start = idx + 1;
  let i = idx;
  while (i < src.length) {
    if (src[i] === '[') depth++;
    else if (src[i] === ']') {
      depth--;
      if (depth === 0) return { content: src.slice(start, i), nextIdx: i + 1 };
    }
    i++;
  }
  return null;
}

function parseMathLine(input: string): MathNode[] {
  const nodes: MathNode[] = [];
  let i = 0;
  const s = input.trim();

  const attachScript = (base: MathNode, curIdx: number): { node: MathNode; nextIdx: number } => {
    let idx = curIdx;
    let sup: MathNode[] | undefined;
    let sub: MathNode[] | undefined;
    while (idx < s.length) {
      while (idx < s.length && s[idx] === ' ') idx++;
      if (s[idx] === '^' && !sup) {
        const grp = readBracedGroup(s, idx + 1);
        sup = parseMathLine(grp.content);
        idx = grp.nextIdx;
      } else if (s[idx] === '_' && !sub) {
        const grp = readBracedGroup(s, idx + 1);
        sub = parseMathLine(grp.content);
        idx = grp.nextIdx;
      } else {
        break;
      }
    }
    if (!sup && !sub) return { node: base, nextIdx: curIdx };
    return { node: { kind: 'script', base, sup, sub }, nextIdx: idx };
  };

  while (i < s.length) {
    const ch = s[i];

    // Whitespace
    if (ch === ' ' || ch === '\t') {
      while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i++;
      if (nodes.length > 0 && nodes[nodes.length - 1].kind !== 'space') {
        nodes.push({ kind: 'space', widthEm: 0.24 });
      }
      continue;
    }

    // Group {...}
    if (ch === '{') {
      const grp = readBracedGroup(s, i);
      const inner = parseMathLine(grp.content);
      i = grp.nextIdx;
      if (inner.length > 0) {
        const last = inner[inner.length - 1];
        const attached = attachScript(last, i);
        if (attached.nextIdx !== i) {
          inner[inner.length - 1] = attached.node;
          i = attached.nextIdx;
        }
        nodes.push(...inner);
      }
      continue;
    }

    // Backslash command
    if (ch === '\\') {
      // Escaped spacing / symbols
      const nextCh = s[i + 1];
      if (nextCh === ',' || nextCh === ';' || nextCh === ':' || nextCh === ' ') {
        nodes.push({ kind: 'space', widthEm: nextCh === ';' ? 0.35 : 0.2 });
        i += 2;
        continue;
      }
      if (nextCh === '!') {
        i += 2;
        continue;
      }
      if (nextCh === '{' || nextCh === '}' || nextCh === '%' || nextCh === '$') {
        const base: MathNode = { kind: 'text', text: nextCh, style: 'op' };
        const attached = attachScript(base, i + 2);
        nodes.push(attached.node);
        i = attached.nextIdx;
        continue;
      }

      const cmdMatch = /^\\([a-zA-Z]+)/.exec(s.slice(i));
      if (!cmdMatch) {
        i++;
        continue;
      }
      const cmd = cmdMatch[1];
      i += cmdMatch[0].length;

      if (cmd === 'left' || cmd === 'right' || cmd === 'big' || cmd === 'Big' || cmd === 'displaystyle') {
        continue;
      }
      if (cmd === 'quad' || cmd === 'qquad') {
        nodes.push({ kind: 'space', widthEm: cmd === 'qquad' ? 1.0 : 0.55 });
        continue;
      }

      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
        const numGrp = readBracedGroup(s, i);
        const denGrp = readBracedGroup(s, numGrp.nextIdx);
        i = denGrp.nextIdx;
        const fracNode: MathNode = {
          kind: 'frac',
          num: parseMathLine(numGrp.content),
          den: parseMathLine(denGrp.content),
        };
        const attached = attachScript(fracNode, i);
        nodes.push(attached.node);
        i = attached.nextIdx;
        continue;
      }

      if (cmd === 'sqrt') {
        const optIdx = readBracketGroup(s, i);
        const afterOpt = optIdx ? optIdx.nextIdx : i;
        const bodyGrp = readBracedGroup(s, afterOpt);
        i = bodyGrp.nextIdx;
        const sqrtNode: MathNode = {
          kind: 'sqrt',
          index: optIdx ? parseMathLine(optIdx.content) : undefined,
          inner: parseMathLine(bodyGrp.content),
        };
        const attached = attachScript(sqrtNode, i);
        nodes.push(attached.node);
        i = attached.nextIdx;
        continue;
      }

      if (cmd === 'overrightarrow' || cmd === 'vec') {
        const bodyGrp = readBracedGroup(s, i);
        i = bodyGrp.nextIdx;
        const vecNode: MathNode = {
          kind: 'vec',
          inner: parseMathLine(bodyGrp.content),
        };
        const attached = attachScript(vecNode, i);
        nodes.push(attached.node);
        i = attached.nextIdx;
        continue;
      }

      if (cmd === 'text' || cmd === 'mathrm' || cmd === 'textbf' || cmd === 'operatorname') {
        const bodyGrp = readBracedGroup(s, i);
        i = bodyGrp.nextIdx;
        const txtNode: MathNode = { kind: 'text', text: bodyGrp.content, style: 'plain' };
        const attached = attachScript(txtNode, i);
        nodes.push(attached.node);
        i = attached.nextIdx;
        continue;
      }

      if (cmd === 'mathbb') {
        const bodyGrp = readBracedGroup(s, i);
        i = bodyGrp.nextIdx;
        const mapped = BLACKBOARD_MAP[bodyGrp.content.trim()] || bodyGrp.content;
        const bbNode: MathNode = { kind: 'text', text: mapped, style: 'op' };
        const attached = attachScript(bbNode, i);
        nodes.push(attached.node);
        i = attached.nextIdx;
        continue;
      }

      if (KNOWN_MATH_FUNCTIONS.has(cmd)) {
        const fnNode: MathNode = { kind: 'text', text: cmd, style: 'plain' };
        const attached = attachScript(fnNode, i);
        nodes.push(attached.node);
        i = attached.nextIdx;
        continue;
      }

      const mapped = LATEX_COMMAND_MAP[cmd];
      if (mapped) {
        const symNode: MathNode = { kind: 'text', text: mapped.text, style: mapped.style };
        const attached = attachScript(symNode, i);
        nodes.push(attached.node);
        i = attached.nextIdx;
        continue;
      }

      // Fallback: unknown command text
      const fallbackNode: MathNode = { kind: 'text', text: cmd, style: 'plain' };
      const attached = attachScript(fallbackNode, i);
      nodes.push(attached.node);
      i = attached.nextIdx;
      continue;
    }

    // Standalone ^ or _ without explicit base
    if (ch === '^' || ch === '_') {
      const dummy: MathNode = { kind: 'text', text: '', style: 'plain' };
      const attached = attachScript(dummy, i);
      nodes.push(attached.node);
      i = attached.nextIdx;
      continue;
    }

    // Numbers (digits + optional decimal)
    if (/[0-9]/.test(ch)) {
      const numMatch = /^[0-9]+(?:[.,][0-9]+)?/.exec(s.slice(i));
      const numText = numMatch ? numMatch[0] : ch;
      i += numText.length;
      const numNode: MathNode = { kind: 'text', text: numText, style: 'num' };
      const attached = attachScript(numNode, i);
      nodes.push(attached.node);
      i = attached.nextIdx;
      continue;
    }

    // Letters -> check if known function word or math variable
    if (/[a-zA-Z]/.test(ch)) {
      const wordMatch = /^[a-zA-Z]+/.exec(s.slice(i));
      const word = wordMatch ? wordMatch[0] : ch;
      if (word.length > 1 && KNOWN_MATH_FUNCTIONS.has(word.toLowerCase())) {
        i += word.length;
        const fnNode: MathNode = { kind: 'text', text: word, style: 'plain' };
        const attached = attachScript(fnNode, i);
        nodes.push(attached.node);
        i = attached.nextIdx;
        continue;
      }
      // Single variable letter at a time so each gets italic serif styling & proper superscript
      i += 1;
      const varNode: MathNode = { kind: 'text', text: ch, style: 'var' };
      const attached = attachScript(varNode, i);
      nodes.push(attached.node);
      i = attached.nextIdx;
      continue;
    }

    // Unicode operators & punctuation
    let opText = ch;
    if (ch === '-') opText = '−';
    else if (ch === '*') opText = '·';

    // Pad binary operators nicely
    const isBinaryOp = ['+', '−', '=', '<', '>', '≤', '≥', '≠', '×', '÷'].includes(opText);
    i += 1;
    const opNode: MathNode = {
      kind: 'text',
      text: isBinaryOp ? ` ${opText} ` : opText,
      style: 'op',
    };
    const attached = attachScript(opNode, i);
    nodes.push(attached.node);
    i = attached.nextIdx;
  }

  // Collapse double spaces
  return nodes;
}

interface ParsedBlockLines {
  isCases: boolean;
  lines: MathNode[][];
}

function parseLatexIntoLines(rawLatex: string): ParsedBlockLines {
  let clean = normalizeMathLatex(rawLatex)
    .replace(/^\$\$|\$\$$/g, '')
    .replace(/^\\\[|\\\]$/g, '')
    .replace(/^\\\(|\\\)$/g, '')
    .replace(/^\$|\$$/g, '')
    .trim();

  const isCases = /\\begin\{cases\}/.test(clean);
  clean = clean
    .replace(/\\begin\{(?:cases|aligned|align\*?|gather\*?)\}/g, '')
    .replace(/\\end\{(?:cases|aligned|align\*?|gather\*?)\}/g, '')
    .replace(/&/g, ' ')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3');

  const rawLines = clean
    .split(/\\\\|\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (rawLines.length === 0) {
    return { isCases: false, lines: [[{ kind: 'text', text: rawLatex.trim(), style: 'plain' }]] };
  }

  return {
    isCases,
    lines: rawLines.map(parseMathLine),
  };
}

function getFontForStyle(style: TextStyleKind, fontSize: number): string {
  const px = Math.max(10, Math.round(fontSize));
  if (style === 'var') {
    return `italic 600 ${px}px Georgia, "Times New Roman", serif`;
  }
  if (style === 'num') {
    return `700 ${px}px system-ui, -apple-system, sans-serif`;
  }
  if (style === 'op') {
    return `600 ${px}px system-ui, -apple-system, sans-serif`;
  }
  return `600 ${px}px system-ui, -apple-system, sans-serif`;
}

function measureNode(ctx: CanvasRenderingContext2D, node: MathNode, fontSize: number): BoxMetrics {
  switch (node.kind) {
    case 'space':
      return {
        width: fontSize * node.widthEm,
        ascent: fontSize * 0.75,
        descent: fontSize * 0.25,
      };
    case 'text': {
      ctx.font = getFontForStyle(node.style, fontSize);
      const w = ctx.measureText(node.text).width;
      const padR = node.style === 'var' ? fontSize * 0.08 : 0;
      return {
        width: w + padR,
        ascent: fontSize * 0.78,
        descent: fontSize * 0.24,
      };
    }
    case 'frac': {
      const subSize = Math.max(11, fontSize * 0.78);
      const numM = measureNodes(ctx, node.num, subSize);
      const denM = measureNodes(ctx, node.den, subSize);
      const barPad = fontSize * 0.22;
      const gap = Math.max(4, fontSize * 0.16);
      return {
        width: Math.max(numM.width, denM.width) + barPad * 2,
        ascent: numM.ascent + numM.descent + gap + fontSize * 0.28,
        descent: denM.ascent + denM.descent + gap - fontSize * 0.12,
      };
    }
    case 'sqrt': {
      const innerM = measureNodes(ctx, node.inner, fontSize);
      const idxM = node.index
        ? measureNodes(ctx, node.index, Math.max(10, fontSize * 0.56))
        : { width: 0, ascent: 0, descent: 0 };
      const hookW = Math.max(fontSize * 0.56, idxM.width + fontSize * 0.35);
      return {
        width: hookW + innerM.width + fontSize * 0.18,
        ascent: Math.max(innerM.ascent + fontSize * 0.22, idxM.ascent + fontSize * 0.25),
        descent: Math.max(innerM.descent, fontSize * 0.22),
      };
    }
    case 'vec': {
      const innerM = measureNodes(ctx, node.inner, fontSize);
      return {
        width: Math.max(innerM.width, fontSize * 0.6),
        ascent: innerM.ascent + fontSize * 0.36,
        descent: innerM.descent,
      };
    }
    case 'script': {
      const baseM = measureNode(ctx, node.base, fontSize);
      const sSize = Math.max(10, fontSize * 0.64);
      const supM = node.sup ? measureNodes(ctx, node.sup, sSize) : null;
      const subM = node.sub ? measureNodes(ctx, node.sub, sSize) : null;
      const scriptW = Math.max(supM?.width ?? 0, subM?.width ?? 0);
      const supTop = supM ? fontSize * 0.42 + supM.ascent : 0;
      const subBot = subM ? fontSize * 0.24 + subM.descent : 0;
      return {
        width: baseM.width + scriptW + fontSize * 0.04,
        ascent: Math.max(baseM.ascent, supTop),
        descent: Math.max(baseM.descent, subBot),
      };
    }
  }
}

function measureNodes(ctx: CanvasRenderingContext2D, nodes: MathNode[], fontSize: number): BoxMetrics {
  let width = 0;
  let ascent = fontSize * 0.75;
  let descent = fontSize * 0.24;
  for (const n of nodes) {
    const m = measureNode(ctx, n, fontSize);
    width += m.width;
    if (m.ascent > ascent) ascent = m.ascent;
    if (m.descent > descent) descent = m.descent;
  }
  return { width, ascent, descent };
}

function drawNode(
  ctx: CanvasRenderingContext2D,
  node: MathNode,
  x: number,
  baselineY: number,
  fontSize: number,
  color: string
): number {
  const m = measureNode(ctx, node, fontSize);
  switch (node.kind) {
    case 'space':
      return m.width;
    case 'text': {
      ctx.font = getFontForStyle(node.style, fontSize);
      ctx.fillStyle = node.style === 'var' ? '#7DD3FC' : color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(node.text, x, baselineY);
      return m.width;
    }
    case 'frac': {
      const subSize = Math.max(11, fontSize * 0.78);
      const numM = measureNodes(ctx, node.num, subSize);
      const denM = measureNodes(ctx, node.den, subSize);
      const barY = baselineY - fontSize * 0.28;
      const gap = Math.max(4, fontSize * 0.16);

      // Numerator centered
      const numStartX = x + (m.width - numM.width) / 2;
      const numBaselineY = barY - gap - numM.descent;
      drawNodes(ctx, node.num, numStartX, numBaselineY, subSize, color);

      // Horizontal fraction bar
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.8, fontSize * 0.075);
      ctx.beginPath();
      ctx.moveTo(x + fontSize * 0.08, barY);
      ctx.lineTo(x + m.width - fontSize * 0.08, barY);
      ctx.stroke();
      ctx.restore();

      // Denominator centered
      const denStartX = x + (m.width - denM.width) / 2;
      const denBaselineY = barY + gap + denM.ascent;
      drawNodes(ctx, node.den, denStartX, denBaselineY, subSize, color);
      return m.width;
    }
    case 'sqrt': {
      const innerM = measureNodes(ctx, node.inner, fontSize);
      const idxM = node.index
        ? measureNodes(ctx, node.index, Math.max(10, fontSize * 0.56))
        : { width: 0, ascent: 0, descent: 0 };
      const hookW = Math.max(fontSize * 0.56, idxM.width + fontSize * 0.35);
      const topY = baselineY - innerM.ascent - fontSize * 0.14;
      const botY = baselineY + Math.max(innerM.descent * 0.7, fontSize * 0.15);

      if (node.index) {
        const idxSize = Math.max(10, fontSize * 0.56);
        drawNodes(ctx, node.index, x + 2, baselineY - fontSize * 0.38, idxSize, color);
      }

      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.8, fontSize * 0.075);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + hookW * 0.12, baselineY - fontSize * 0.25);
      ctx.lineTo(x + hookW * 0.38, baselineY - fontSize * 0.28);
      ctx.lineTo(x + hookW * 0.62, botY);
      ctx.lineTo(x + hookW * 0.94, topY);
      ctx.lineTo(x + hookW + innerM.width + fontSize * 0.12, topY);
      ctx.stroke();
      ctx.restore();

      drawNodes(ctx, node.inner, x + hookW + fontSize * 0.04, baselineY, fontSize, color);
      return m.width;
    }
    case 'vec': {
      const innerM = measureNodes(ctx, node.inner, fontSize);
      const startX = x + (m.width - innerM.width) / 2;
      drawNodes(ctx, node.inner, startX, baselineY, fontSize, color);

      const arrowY = baselineY - innerM.ascent - fontSize * 0.18;
      ctx.save();
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = Math.max(1.6, fontSize * 0.07);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + 2, arrowY);
      ctx.lineTo(x + m.width - 2, arrowY);
      ctx.moveTo(x + m.width - fontSize * 0.24, arrowY - fontSize * 0.13);
      ctx.lineTo(x + m.width - 2, arrowY);
      ctx.lineTo(x + m.width - fontSize * 0.24, arrowY + fontSize * 0.13);
      ctx.stroke();
      ctx.restore();
      return m.width;
    }
    case 'script': {
      const baseW = drawNode(ctx, node.base, x, baselineY, fontSize, color);
      const sSize = Math.max(10, fontSize * 0.64);
      if (node.sup) {
        drawNodes(ctx, node.sup, x + baseW, baselineY - fontSize * 0.42, sSize, color);
      }
      if (node.sub) {
        drawNodes(ctx, node.sub, x + baseW, baselineY + fontSize * 0.24, sSize, color);
      }
      return m.width;
    }
  }
}

function drawNodes(
  ctx: CanvasRenderingContext2D,
  nodes: MathNode[],
  startX: number,
  baselineY: number,
  fontSize: number,
  color: string
) {
  let cursorX = startX;
  for (const n of nodes) {
    cursorX += drawNode(ctx, n, cursorX, baselineY, fontSize, color);
  }
}

function wrapMathNodes(
  ctx: CanvasRenderingContext2D,
  nodes: MathNode[],
  maxWidth: number,
  fontSize: number
): MathNode[][] {
  const lines: MathNode[][] = [];
  let current: MathNode[] = [];
  let currentW = 0;

  for (const node of nodes) {
    const nm = measureNode(ctx, node, fontSize);
    if (current.length > 0 && currentW + nm.width > maxWidth) {
      lines.push(current);
      if (node.kind === 'space') {
        current = [];
        currentW = 0;
        continue;
      }
      current = [node];
      currentW = nm.width;
    } else {
      current.push(node);
      currentW += nm.width;
    }
  }
  if (current.length > 0) {
    lines.push(current);
  }
  return lines.length > 0 ? lines : [nodes];
}

export function drawBoardStrokesOnCanvas(
  ctx: CanvasRenderingContext2D,
  drawings: BoardDrawingStroke[] | undefined,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
) {
  if (!drawings || drawings.length === 0 || boxW <= 0 || boxH <= 0) return;
  const strokeScale = Math.max(0.65, Math.min(1.35, boxW / 540));
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const stroke of drawings) {
    if (!stroke.points || stroke.points.length === 0) continue;
    const sw = Math.max(1.8, (stroke.width || 3.5) * strokeScale);
    const pts = stroke.points.map((p) => ({
      x: boxX + (p.x / 100) * boxW,
      y: boxY + (p.y / 100) * boxH,
    }));

    const tracePath = () => {
      ctx.beginPath();
      if (pts.length === 1) {
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[0].x + 0.1, pts[0].y + 0.1);
        return;
      }
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
    };

    // Subtle dark halo for legibility over formulas and bright images (matches BoardDrawingOverlay)
    ctx.strokeStyle = 'rgba(6, 12, 26, 0.55)';
    ctx.lineWidth = sw + 2.2;
    tracePath();
    ctx.stroke();

    ctx.strokeStyle = stroke.color || '#38BDF8';
    ctx.lineWidth = sw;
    tracePath();
    ctx.stroke();
  }
  ctx.restore();
}

function drawRoundedCardRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

// Ratios matching DOM HandwritingLatexOverlay BoardDrawingOverlay (px-[1.8em] py-[2.6em])
// relative to KaTeX's internal 1.21em math scaling:
const OVERLAY_PAD_X_RATIO = 1.8 / 1.21;
const OVERLAY_PAD_Y_RATIO = 2.6 / 1.21;

interface BlockLayout {
  block: BoardLatexBlock;
  isCases: boolean;
  wrappedLines: Array<{ nodes: MathNode[]; metrics: BoxMetrics }>;
  contentHeight: number;
  visualHeight: number;
  maxMathWidth: number;
  cardHeight: number;
}

export function renderLatexPanelOnCanvas(
  ctx: CanvasRenderingContext2D,
  params: {
    x: number;
    y: number;
    width: number;
    height: number;
    blocks: BoardLatexBlock[];
    isFullWidth: boolean;
  }
) {
  const { x, y, width, height, blocks, isFullWidth } = params;
  if (blocks.length === 0) return;

  const padX = 18;
  const headerH = 44;
  const availH = height - headerH - 18;
  const cardW = width - padX * 2;
  const mathAreaOffsetX = 44;
  const mathAreaW = Math.max(80, cardW - 56);

  // Pick largest readable font size that fits all blocks including annotation padding
  const startFontSize = isFullWidth
    ? blocks.length <= 2
      ? 34
      : 30
    : blocks.length <= 2
      ? 28
      : 25;

  let chosenFontSize = 16;
  let chosenLayouts: BlockLayout[] = [];

  for (let fs = startFontSize; fs >= 14; fs -= 2) {
    const layouts: BlockLayout[] = [];
    let totalH = 0;
    const lineGap = fs * 0.35;

    for (const block of blocks) {
      const hasDrawings = Boolean(block.drawings && block.drawings.length > 0);
      const parsed = parseLatexIntoLines(block.latex);
      const wrappedLines: Array<{ nodes: MathNode[]; metrics: BoxMetrics }> = [];
      const wrapLimit = Math.max(
        60,
        mathAreaW - (parsed.isCases ? 24 : 0) - (hasDrawings ? fs * OVERLAY_PAD_X_RATIO * 1.6 : 8)
      );
      let contentH = 0;
      let maxMathW = fs * 0.8;
      for (const lineNodes of parsed.lines) {
        const subLines = wrapMathNodes(ctx, lineNodes, wrapLimit, fs);
        for (const sl of subLines) {
          const m = measureNodes(ctx, sl, fs);
          wrappedLines.push({ nodes: sl, metrics: m });
          if (m.width > maxMathW) maxMathW = m.width;
          contentH += m.ascent + m.descent + lineGap;
        }
      }
      if (parsed.isCases) maxMathW += 22;
      const visualHeight = Math.max(fs * 1.15, contentH - lineGap);
      const cardPadY = hasDrawings ? Math.round(fs * OVERLAY_PAD_Y_RATIO) + 6 : 16;
      const cardHeight = Math.max(fs * 2.1, visualHeight + cardPadY * 2);
      layouts.push({
        block,
        isCases: parsed.isCases,
        wrappedLines,
        contentHeight: contentH,
        visualHeight,
        maxMathWidth: maxMathW,
        cardHeight,
      });
      totalH += cardHeight + 12;
    }

    chosenFontSize = fs;
    chosenLayouts = layouts;
    if (totalH <= availH) {
      break;
    }
  }

  let curY = y + headerH + 6;
  const lineGap = chosenFontSize * 0.35;

  for (let i = 0; i < chosenLayouts.length; i++) {
    const layout = chosenLayouts[i];
    if (curY + 42 > y + height - 10) break;

    const cardX = x + padX;
    const cardH = Math.min(layout.cardHeight, y + height - 12 - curY);

    ctx.fillStyle = '#0F172A';
    drawRoundedCardRect(ctx, cardX, curY, cardW, cardH, 14);
    ctx.fill();
    ctx.strokeStyle = '#2B3B5E';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Block index badge on top-left
    ctx.fillStyle = '#1E293B';
    drawRoundedCardRect(ctx, cardX + 10, curY + 10, 30, 24, 6);
    ctx.fill();
    ctx.fillStyle = '#38BDF8';
    ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${i + 1}`, cardX + 25, curY + 22);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    // Vertically center around the visual math height
    const mathAreaX = cardX + mathAreaOffsetX;
    const firstLineTopY = curY + Math.max(10, (cardH - layout.visualHeight) / 2);
    let lineTopY = firstLineTopY;

    // Draw left brace if \begin{cases}
    if (layout.isCases && layout.wrappedLines.length > 1) {
      const maxLineW = Math.max(...layout.wrappedLines.map((l) => l.metrics.width));
      const braceX = Math.max(mathAreaX + 8, mathAreaX + (mathAreaW - maxLineW) / 2 - 18);
      const topB = firstLineTopY + 4;
      const botB = firstLineTopY + layout.visualHeight - 4;
      const midB = (topB + botB) / 2;
      ctx.save();
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(braceX + 8, topB);
      ctx.quadraticCurveTo(braceX + 2, topB, braceX + 2, topB + 10);
      ctx.lineTo(braceX + 2, midB - 6);
      ctx.lineTo(braceX - 4, midB);
      ctx.lineTo(braceX + 2, midB + 6);
      ctx.lineTo(braceX + 2, botB - 10);
      ctx.quadraticCurveTo(braceX + 2, botB, braceX + 8, botB);
      ctx.stroke();
      ctx.restore();
    }

    for (const line of layout.wrappedLines) {
      const baselineY = lineTopY + line.metrics.ascent;
      const startX = mathAreaX + Math.max(0, (mathAreaW - line.metrics.width) / 2);
      drawNodes(ctx, line.nodes, startX, baselineY, chosenFontSize, '#F8FAFC');
      lineTopY += line.metrics.ascent + line.metrics.descent + lineGap;
    }

    // Draw freehand annotations in the exact proportional box matching DOM BoardDrawingOverlay
    if (layout.block.drawings && layout.block.drawings.length > 0) {
      const overlayPadX = chosenFontSize * OVERLAY_PAD_X_RATIO;
      const overlayPadY = chosenFontSize * OVERLAY_PAD_Y_RATIO;
      const rawOverlayW = layout.maxMathWidth + overlayPadX * 2;
      const rawOverlayH = layout.visualHeight + overlayPadY * 2;
      const overlayW = Math.min(cardW - 12, rawOverlayW);
      const overlayH = Math.min(cardH - 4, rawOverlayH);
      const mathCenterX = mathAreaX + mathAreaW / 2;
      const mathCenterY = firstLineTopY + layout.visualHeight / 2;
      const overlayX = Math.max(cardX + 4, Math.min(cardX + cardW - overlayW - 4, mathCenterX - overlayW / 2));
      const overlayY = Math.max(curY + 2, Math.min(curY + cardH - overlayH - 2, mathCenterY - overlayH / 2));
      drawBoardStrokesOnCanvas(ctx, layout.block.drawings, overlayX, overlayY, overlayW, overlayH);
    }

    curY += cardH + 12;
  }
}

export function renderLatexBoxOnCanvas(
  ctx: CanvasRenderingContext2D,
  params: {
    latex: string;
    x: number;
    y: number;
    width: number;
    height: number;
    fontSize?: number;
    color?: string;
    varColor?: string;
  }
): { usedWidth: number; usedHeight: number } {
  const { latex, x, y, width, height, fontSize = 32, color = '#F8FAFC' } = params;
  const parsed = parseLatexIntoLines(latex);
  const lineGap = fontSize * 0.36;
  const wrappedLines: Array<{ nodes: MathNode[]; metrics: BoxMetrics }> = [];
  let contentH = 0;
  let maxW = 0;

  for (const lineNodes of parsed.lines) {
    const subLines = wrapMathNodes(ctx, lineNodes, Math.max(60, width - (parsed.isCases ? 28 : 0)), fontSize);
    for (const sl of subLines) {
      const m = measureNodes(ctx, sl, fontSize);
      wrappedLines.push({ nodes: sl, metrics: m });
      if (m.width > maxW) maxW = m.width;
      contentH += m.ascent + m.descent + lineGap;
    }
  }
  const visualH = Math.max(fontSize * 1.15, contentH - lineGap);
  const firstLineTopY = y + Math.max(0, (height - visualH) / 2);
  let lineTopY = firstLineTopY;

  if (parsed.isCases && wrappedLines.length > 1) {
    const braceX = Math.max(x + 6, x + (width - maxW) / 2 - 20);
    const topB = firstLineTopY + 4;
    const botB = firstLineTopY + visualH - 4;
    const midB = (topB + botB) / 2;
    ctx.save();
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(braceX + 8, topB);
    ctx.quadraticCurveTo(braceX + 2, topB, braceX + 2, topB + 10);
    ctx.lineTo(braceX + 2, midB - 6);
    ctx.lineTo(braceX - 4, midB);
    ctx.lineTo(braceX + 2, midB + 6);
    ctx.lineTo(braceX + 2, botB - 10);
    ctx.quadraticCurveTo(braceX + 2, botB, braceX + 8, botB);
    ctx.stroke();
    ctx.restore();
  }

  for (const line of wrappedLines) {
    const baselineY = lineTopY + line.metrics.ascent;
    const startX = x + Math.max(0, (width - line.metrics.width) / 2);
    drawNodes(ctx, line.nodes, startX, baselineY, fontSize, color);
    lineTopY += line.metrics.ascent + line.metrics.descent + lineGap;
  }

  return { usedWidth: maxW + (parsed.isCases ? 24 : 0), usedHeight: visualH };
}

export function renderLatexBlockToImageDataUrl(block: BoardLatexBlock): string {
  const fontSize = 38;
  const maxContentW = 960;

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = 1120;
  measureCanvas.height = 400;
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return '';

  const parsed = parseLatexIntoLines(block.latex);
  const lineGap = fontSize * 0.36;
  const wrappedLines: Array<{ nodes: MathNode[]; metrics: BoxMetrics }> = [];
  let contentH = 0;
  let maxMathW = fontSize * 0.8;

  for (const lineNodes of parsed.lines) {
    const subLines = wrapMathNodes(
      mCtx,
      lineNodes,
      maxContentW - (parsed.isCases ? 28 : 0),
      fontSize
    );
    for (const sl of subLines) {
      const m = measureNodes(mCtx, sl, fontSize);
      wrappedLines.push({ nodes: sl, metrics: m });
      if (m.width > maxMathW) maxMathW = m.width;
      contentH += m.ascent + m.descent + lineGap;
    }
  }
  if (parsed.isCases) maxMathW += 24;

  const visualH = Math.max(fontSize * 1.2, contentH - lineGap);
  const padX = Math.round(fontSize * OVERLAY_PAD_X_RATIO);
  const padY = Math.round(fontSize * OVERLAY_PAD_Y_RATIO);
  const width = Math.max(360, Math.min(1120, Math.ceil(maxMathW + padX * 2)));
  const height = Math.max(240, Math.ceil(visualH + padY * 2));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = '#2B3B5E';
  ctx.lineWidth = 2.5;
  drawRoundedCardRect(ctx, 8, 8, width - 16, height - 16, 18);
  ctx.stroke();

  const mathAreaX = padX;
  const mathAreaW = width - padX * 2;
  const firstLineTopY = Math.max(16, (height - visualH) / 2);
  let lineTopY = firstLineTopY;

  if (parsed.isCases && wrappedLines.length > 1) {
    const maxLineW = Math.max(...wrappedLines.map((l) => l.metrics.width));
    const braceX = Math.max(mathAreaX + 8, mathAreaX + (mathAreaW - maxLineW) / 2 - 22);
    const topB = firstLineTopY + 4;
    const botB = firstLineTopY + visualH - 4;
    const midB = (topB + botB) / 2;
    ctx.save();
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(braceX + 10, topB);
    ctx.quadraticCurveTo(braceX + 2, topB, braceX + 2, topB + 12);
    ctx.lineTo(braceX + 2, midB - 8);
    ctx.lineTo(braceX - 5, midB);
    ctx.lineTo(braceX + 2, midB + 8);
    ctx.lineTo(braceX + 2, botB - 12);
    ctx.quadraticCurveTo(braceX + 2, botB, braceX + 10, botB);
    ctx.stroke();
    ctx.restore();
  }

  for (const line of wrappedLines) {
    const baselineY = lineTopY + line.metrics.ascent;
    const startX = mathAreaX + Math.max(0, (mathAreaW - line.metrics.width) / 2);
    drawNodes(ctx, line.nodes, startX, baselineY, fontSize, '#F8FAFC');
    lineTopY += line.metrics.ascent + line.metrics.descent + lineGap;
  }

  return canvas.toDataURL('image/png');
}
