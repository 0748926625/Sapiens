import React from 'react';

/**
 * Distingue typographiquement la variable mathématique 'x' (italique serif courbé)
 * du signe de multiplication '×' (droit sans empattement) pour éviter toute confusion visuelle.
 */
const renderMathTextSpan = (text: string, keyPrefix: string): React.ReactNode => {
  if (!text || (!text.includes('x') && !text.includes('×'))) {
    return text;
  }

  const parts: React.ReactNode[] = [];
  // Variable 'x' isolée (hors mots alphabétiques) ou signe '×'
  const tokenRe = /((?<![A-Za-zÀ-ÿ])x(?![A-Za-zÀ-ÿ])|×)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <React.Fragment key={`${keyPrefix}-p-${lastIndex}`}>
          {text.slice(lastIndex, match.index)}
        </React.Fragment>
      );
    }
    const token = match[1];
    if (token === 'x') {
      parts.push(
        <span
          key={`${keyPrefix}-x-${match.index}`}
          style={{ fontFamily: 'Georgia, "Times New Roman", serif', fontStyle: 'italic' }}
          className="font-semibold px-[0.04em]"
        >
          x
        </span>
      );
    } else {
      parts.push(
        <span
          key={`${keyPrefix}-mul-${match.index}`}
          style={{ fontStyle: 'normal' }}
          className="font-sans px-[0.04em]"
        >
          ×
        </span>
      );
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(
      <React.Fragment key={`${keyPrefix}-pe-${lastIndex}`}>
        {text.slice(lastIndex)}
      </React.Fragment>
    );
  }

  return parts.length > 0 ? parts : text;
};

/**
 * Renders exponents via ^{exp} or ^char (e.g., a^{m+n}, x^2, a^{-n})
 */
const renderExponents = (expr: string, keyPrefix: string): React.ReactNode => {
  const parts: React.ReactNode[] = [];
  const regex = /\^(\{[^}]+\}|[A-Za-z0-9]+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(expr)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <React.Fragment key={`${keyPrefix}-t-${lastIndex}`}>
          {renderMathTextSpan(expr.slice(lastIndex, match.index), `${keyPrefix}-mt-${lastIndex}`)}
        </React.Fragment>
      );
    }
    const rawExp = match[1];
    const cleanExp =
      rawExp.startsWith('{') && rawExp.endsWith('}') ? rawExp.slice(1, -1) : rawExp;

    parts.push(
      <sup
        key={`${keyPrefix}-e-${match.index}`}
        className="text-[0.68em] font-semibold -top-[0.42em] relative ml-[0.5px]"
      >
        {renderMathTextSpan(cleanExp, `${keyPrefix}-me-${match.index}`)}
      </sup>
    );
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < expr.length) {
    parts.push(
      <React.Fragment key={`${keyPrefix}-end`}>
        {renderMathTextSpan(expr.slice(lastIndex), `${keyPrefix}-mend`)}
      </React.Fragment>
    );
  }

  return parts.length > 0 ? parts : renderMathTextSpan(expr, `${keyPrefix}-mraw`);
};

/**
 * Splits a string at the matching closing brace for √{...}
 */
const parseSquareRoots = (expr: string, keyPrefix: string): React.ReactNode => {
  const nodes: React.ReactNode[] = [];
  let i = 0;
  let textStart = 0;

  while (i < expr.length) {
    if (expr[i] === '√' && expr[i + 1] === '{') {
      if (i > textStart) {
        nodes.push(
          <React.Fragment key={`${keyPrefix}-txt-${textStart}`}>
            {renderExponents(expr.slice(textStart, i), `${keyPrefix}-ex-${textStart}`)}
          </React.Fragment>
        );
      }

      // Find matching closing brace
      let depth = 0;
      let j = i + 1;
      while (j < expr.length) {
        if (expr[j] === '{') depth++;
        else if (expr[j] === '}') {
          depth--;
          if (depth === 0) break;
        }
        j++;
      }

      const inner = expr.slice(i + 2, j);
      nodes.push(
        <span
          key={`${keyPrefix}-sqrt-${i}`}
          className="inline-flex items-stretch align-middle mx-0.5"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 28"
            preserveAspectRatio="none"
            className="w-[0.78em] self-stretch shrink-0 overflow-visible translate-y-[0.9px]"
          >
            <path
              d="M 1 16 L 4.2 14.2 L 8.2 26 L 15.8 0 L 16.5 0"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <span className="border-t-[1.8px] border-current px-1.5 pt-[2px] inline-flex items-center">
            {formatMathInner(inner, `${keyPrefix}-in-${i}`)}
          </span>
        </span>
      );

      i = j + 1;
      textStart = i;
    } else {
      i++;
    }
  }

  if (textStart < expr.length) {
    nodes.push(
      <React.Fragment key={`${keyPrefix}-tail`}>
        {renderExponents(expr.slice(textStart), `${keyPrefix}-tail-ex`)}
      </React.Fragment>
    );
  }

  return nodes.length > 0 ? nodes : expr;
};

/**
 * Finds top-level [[num|den]] fractions (respecting nested braces)
 */
const formatMathInner = (expr: string, keyPrefix: string): React.ReactNode => {
  const segments: React.ReactNode[] = [];
  let i = 0;
  let textStart = 0;

  while (i < expr.length) {
    if (expr[i] === '[' && expr[i + 1] === '[') {
      if (i > textStart) {
        segments.push(
          <React.Fragment key={`${keyPrefix}-seg-${textStart}`}>
            {parseSquareRoots(expr.slice(textStart, i), `${keyPrefix}-sr-${textStart}`)}
          </React.Fragment>
        );
      }

      // Find matching ]] and top-level |
      let bracketDepth = 0;
      let splitPos = -1;
      let j = i;
      while (j < expr.length - 1) {
        if (expr[j] === '[' && expr[j + 1] === '[') {
          bracketDepth++;
          j += 2;
          continue;
        }
        if (expr[j] === ']' && expr[j + 1] === ']') {
          bracketDepth--;
          if (bracketDepth === 0) break;
          j += 2;
          continue;
        }
        if (expr[j] === '|' && bracketDepth === 1 && splitPos === -1) {
          splitPos = j;
        }
        j++;
      }

      if (splitPos !== -1 && j < expr.length) {
        const num = expr.slice(i + 2, splitPos);
        const den = expr.slice(splitPos + 1, j);
        segments.push(
          <span
            key={`${keyPrefix}-frac-${i}`}
            className="inline-flex flex-col items-center justify-center align-middle mx-0.5 leading-none text-[0.8em]"
          >
            <span className="border-b-[1.5px] border-current px-1.5 pb-0.5 inline-flex items-center">
              {formatMathInner(num, `${keyPrefix}-num-${i}`)}
            </span>
            <span className="px-1.5 pt-0.5 inline-flex items-center">
              {formatMathInner(den, `${keyPrefix}-den-${i}`)}
            </span>
          </span>
        );
        i = j + 2;
        textStart = i;
        continue;
      }
    }
    i++;
  }

  if (textStart < expr.length) {
    segments.push(
      <React.Fragment key={`${keyPrefix}-end`}>
        {parseSquareRoots(expr.slice(textStart), `${keyPrefix}-end-sr`)}
      </React.Fragment>
    );
  }

  return <span className="inline-flex items-center">{segments}</span>;
};

export const formatMathLabel = (label: string): React.ReactNode => {
  const normalized = label.replace(/²/g, '^2');
  return formatMathInner(normalized, 'root');
};
