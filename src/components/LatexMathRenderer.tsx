import React, { useEffect, useMemo, useRef } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

import { normalizeMathLatex } from '../utils/mathLatexDisambiguation';

interface KatexNodeProps {
  math: string;
  displayMode: boolean;
}

const KatexNode: React.FC<KatexNodeProps> = ({ math, displayMode }) => {
  const ref = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    katex.render(math, el, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  }, [math, displayMode]);

  return (
    <span
      ref={ref}
      className={
        displayMode
          ? 'block my-1.5 overflow-x-auto max-w-full text-center'
          : 'inline-block align-middle max-w-full overflow-x-auto'
      }
    />
  );
};

type Segment =
  | { kind: 'text'; value: string }
  | { kind: 'inline'; value: string }
  | { kind: 'display'; value: string };

const MATH_TOKEN_RE =
  /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?:\\.|[^$\n])+?\$)/g;

export const looksLikePureLatex = (raw: string): boolean => {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  // Commandes et symboles LaTeX explicites
  if (/\\[a-zA-Z]+/.test(trimmed)) return true;
  if (/[\^_{}=<>±×÷≠≤≥≈√∑∫∞·~|]/.test(trimmed)) return true;
  // Détection des expressions algébriques avec la variable x ou lettres mathématiques :
  // ex: 2x, 3x, -x, 2x+1, x-4, (x+1), f(x)
  if (/\b\d+[a-zA-Z]\b/.test(trimmed)) return true;
  if (/\b[a-zA-Z]\s*[+\-*/·]\s*[a-zA-Z0-9]/.test(trimmed)) return true;
  if (/\b[a-zA-Z0-9]\s*[+\-*/·]\s*[a-zA-Z]/.test(trimmed)) return true;
  if (/\b[fghPQRSuvw]\s*\([a-zA-Z0-9, ]+\)/.test(trimmed)) return true;
  if (/\([a-zA-Z0-9+\-*/ ]+\)/.test(trimmed)) return true;
  if (/^[a-zA-Z](?:_[a-zA-Z0-9]+)?$/.test(trimmed)) return true;
  return false;
};

const parseMixedLatex = (raw: string, preferDisplay: boolean): Segment[] => {
  const normalized = normalizeMathLatex(raw);
  const trimmed = normalized.trim();
  if (!trimmed) return [];

  const matches = Array.from(trimmed.matchAll(MATH_TOKEN_RE));
  if (matches.length === 0) {
    if (looksLikePureLatex(trimmed)) {
      if (trimmed.includes('\n') && !/\\begin\{/.test(trimmed)) {
        const lines = trimmed
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
        if (lines.length > 1) {
          return lines.map((line) => ({
            kind: preferDisplay ? 'display' : 'inline',
            value: line,
          }));
        }
      }
      return [{ kind: preferDisplay ? 'display' : 'inline', value: trimmed }];
    }
    return [{ kind: 'text', value: trimmed }];
  }

  const segments: Segment[] = [];
  let cursor = 0;

  for (const m of matches) {
    const start = m.index ?? 0;
    const token = m[0];
    if (start > cursor) {
      segments.push({ kind: 'text', value: trimmed.slice(cursor, start) });
    }
    if (token.startsWith('$$') && token.endsWith('$$')) {
      segments.push({ kind: 'display', value: token.slice(2, -2).trim() });
    } else if (token.startsWith('\\[') && token.endsWith('\\]')) {
      segments.push({ kind: 'display', value: token.slice(2, -2).trim() });
    } else if (token.startsWith('\\(') && token.endsWith('\\)')) {
      segments.push({ kind: 'inline', value: token.slice(2, -2).trim() });
    } else if (token.startsWith('$') && token.endsWith('$')) {
      segments.push({ kind: 'inline', value: token.slice(1, -1).trim() });
    }
    cursor = start + token.length;
  }

  if (cursor < trimmed.length) {
    segments.push({ kind: 'text', value: trimmed.slice(cursor) });
  }

  return segments.filter((seg) => seg.value.length > 0);
};

interface LatexMathRendererProps {
  latex: string;
  inline?: boolean;
  className?: string;
}

const renderPlainTextWithMathX = (text: string): React.ReactNode => {
  if (!text || (!text.includes('x') && !text.includes('×'))) return text;
  const parts: React.ReactNode[] = [];
  const re = /((?<![A-Za-zÀ-ÿ])x(?![A-Za-zÀ-ÿ])|×)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      parts.push(text.slice(last, m.index));
    }
    if (m[1] === 'x') {
      parts.push(
        <span
          key={`tx-${m.index}`}
          style={{ fontFamily: 'Georgia, "Times New Roman", serif', fontStyle: 'italic' }}
          className="font-semibold px-[0.04em]"
        >
          x
        </span>
      );
    } else {
      parts.push(
        <span key={`tm-${m.index}`} style={{ fontStyle: 'normal' }} className="font-sans px-[0.04em]">
          ×
        </span>
      );
    }
    last = re.lastIndex;
  }
  if (last < text.length) {
    parts.push(text.slice(last));
  }
  return parts.length > 0 ? parts : text;
};

export const LatexMathRenderer: React.FC<LatexMathRendererProps> = ({
  latex,
  inline = false,
  className = '',
}) => {
  const segments = useMemo(() => parseMixedLatex(latex, !inline), [latex, inline]);

  if (segments.length === 0) return null;

  return (
    <div
      className={`text-[#F8FAFC] leading-relaxed break-words [&_.katex]:text-[#F8FAFC] [&_.katex-display]:my-1.5 [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden ${className}`}
    >
      {segments.map((seg, idx) => {
        if (seg.kind === 'display') {
          return <KatexNode key={idx} math={seg.value} displayMode />;
        }
        if (seg.kind === 'inline') {
          return <KatexNode key={idx} math={seg.value} displayMode={false} />;
        }
        return (
          <span key={idx} className="whitespace-pre-wrap">
            {renderPlainTextWithMathX(seg.value)}
          </span>
        );
      })}
    </div>
  );
};
