import { normalizeMathLatex } from './mathLatexDisambiguation';

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

export interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

export interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionConstructor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionConstructor() !== null;
}

export function frenchSpeechToText(rawTranscript: string): string {
  if (!rawTranscript || !rawTranscript.trim()) return '';
  let text = ` ${rawTranscript.trim()} `;

  const punctuationReplacements: Array<[RegExp, string]> = [
    [/\b(?:retour\s+à\s+la\s+ligne|à\s+la\s+ligne|nouvelle\s+ligne)\b/gi, '\n'],
    [/\bpoint\s+d['’]interrogation\b/gi, '?'],
    [/\bpoint\s+d['’]exclamation\b/gi, '!'],
    [/\bpoints\s+de\s+suspension\b/gi, '...'],
    [/\bdeux\s+points\b/gi, ':'],
    [/\bpoint[\s-]+virgule\b/gi, ';'],
    [/\bvirgule\b/gi, ','],
    [/\b(?:ouvrez\s+la\s+parenthèse|parenthèse\s+ouvrante)\b/gi, '('],
    [/\b(?:fermez\s+la\s+parenthèse|parenthèse\s+fermante)\b/gi, ')'],
    [/\bguillemet\s+ouvrant\b/gi, '« '],
    [/\bguillemet\s+fermant\b/gi, ' »'],
    [/\bpoint\b/gi, '.'],
  ];

  for (const [re, rep] of punctuationReplacements) {
    text = text.replace(re, rep);
  }

  // Clean whitespace around punctuation
  text = text
    .replace(/\s+([.,;:?!])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/[ \t]+\n[ \t]*/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  // Capitalize first letter and after line breaks / sentence punctuation
  text = text.replace(/(^|[.!?\n]\s*)([a-zàâçéèêëîïôûùüÿœ])/g, (_, prefix, ch) => {
    return `${prefix}${ch.toUpperCase()}`;
  });

  return text;
}

const FRENCH_NUMBER_WORDS: Record<string, string> = {
  zéro: '0',
  zero: '0',
  deux: '2',
  trois: '3',
  quatre: '4',
  cinq: '5',
  six: '6',
  sept: '7',
  huit: '8',
  neuf: '9',
  dix: '10',
  onze: '11',
  douze: '12',
  treize: '13',
  quatorze: '14',
  quinze: '15',
  seize: '16',
  vingt: '20',
  trente: '30',
  quarante: '40',
  cinquante: '50',
  soixante: '60',
  cent: '100',
  mille: '1000',
};

function findMatchingOpenParen(str: string, closeIdx: number): number {
  let depth = 0;
  for (let i = closeIdx; i >= 0; i--) {
    if (str[i] === ')') depth++;
    else if (str[i] === '(') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findMatchingCloseParen(str: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === '(') depth++;
    else if (str[i] === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function stripOuterParens(expr: string): string {
  const t = expr.trim();
  if (t.startsWith('(') && t.endsWith(')')) {
    if (findMatchingCloseParen(t, 0) === t.length - 1) {
      return t.slice(1, -1).trim();
    }
  }
  return t;
}

function extractLeftOperandForFraction(before: string): { rest: string; operand: string } {
  const trimmedEnd = before.replace(/\s+$/, '');
  if (!trimmedEnd) return { rest: '', operand: '' };

  if (trimmedEnd.endsWith(')')) {
    const openIdx = findMatchingOpenParen(trimmedEnd, trimmedEnd.length - 1);
    if (openIdx !== -1) {
      return {
        rest: trimmedEnd.slice(0, openIdx).replace(/\s+$/, ''),
        operand: stripOuterParens(trimmedEnd.slice(openIdx)),
      };
    }
  }

  // Stop at strong boundary operators (=, +, -, <, >, ;, \n, \Rightarrow, \Leftrightarrow, etc.)
  const boundaryMatch = /^(.*(?:[=<>+\-\n]|\\Rightarrow|\\Leftrightarrow|\\leq|\\geq|\\neq|\\approx|\\to|\\in))\s*(.+)$/s.exec(
    trimmedEnd
  );
  if (boundaryMatch) {
    return {
      rest: boundaryMatch[1],
      operand: boundaryMatch[2].trim(),
    };
  }

  // Entire left segment if no boundary operator
  return { rest: '', operand: trimmedEnd };
}

function extractRightOperandForFraction(after: string): { operand: string; rest: string } {
  const trimmedStart = after.replace(/^\s+/, '');
  if (!trimmedStart) return { operand: '', rest: '' };

  if (trimmedStart.startsWith('(')) {
    const closeIdx = findMatchingCloseParen(trimmedStart, 0);
    if (closeIdx !== -1) {
      return {
        operand: stripOuterParens(trimmedStart.slice(0, closeIdx + 1)),
        rest: trimmedStart.slice(closeIdx + 1),
      };
    }
  }

  const boundaryMatch = /^(.+?)(\s*(?:[=<>+\-\n]|\\Rightarrow|\\Leftrightarrow|\\leq|\\geq|\\neq|\\approx|\\to|\\in).*)$/s.exec(
    trimmedStart
  );
  if (boundaryMatch) {
    return {
      operand: boundaryMatch[1].trim(),
      rest: boundaryMatch[2],
    };
  }

  return { operand: trimmedStart, rest: '' };
}

export function frenchSpeechToLatex(rawTranscript: string): string {
  if (!rawTranscript || !rawTranscript.trim()) return '';
  let s = ` ${rawTranscript.trim().toLowerCase()} `;

  // Line breaks & step separators
  s = s.replace(/\b(?:à\s+la\s+ligne|nouvelle\s+ligne|étape\s+suivante)\b/gi, ' \n ');

  // Spoken fractions like "un demi", "trois quarts", "deux tiers"
  s = s.replace(/\bun\s+demi\b/gi, ' \\frac{1}{2} ');
  s = s.replace(/\bdeux\s+demis\b/gi, ' \\frac{2}{2} ');
  s = s.replace(/\bun\s+tiers\b/gi, ' \\frac{1}{3} ');
  s = s.replace(/\bdeux\s+tiers\b/gi, ' \\frac{2}{3} ');
  s = s.replace(/\bun\s+quart\b/gi, ' \\frac{1}{4} ');
  s = s.replace(/\btrois\s+quarts?\b/gi, ' \\frac{3}{4} ');

  // Convert French number words before operators/variables
  s = s.replace(
    /\b(zéro|zero|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingt|trente|quarante|cinquante|soixante|cent|mille)\b/gi,
    (m) => FRENCH_NUMBER_WORDS[m.toLowerCase()] ?? m
  );
  // "un" / "une" specifically in mathematical contexts
  s = s.replace(/\bune?\s+(?=(?:plus|moins|fois|sur|égal|égale|\+|-|=|\^|x\b|y\b|a\b|b\b))/gi, '1 ');
  s = s.replace(/((?:plus|moins|fois|sur|égal|égale|exposant|puissance|indice|\+|-|=|\^)\s+)une?\b/gi, '$11');

  // Decimals ("trois virgule cinq" -> "3.5" or "3,5")
  s = s.replace(/(\d+)\s+virgule\s+(\d+)/gi, '$1,$2');

  // Relations & logic
  const replacements: Array<[RegExp, string]> = [
    [/\b(?:inférieur\s+ou\s+égal\s+à?|plus\s+petit\s+ou\s+égal\s+à?)\b/gi, ' \\leq '],
    [/\b(?:supérieur\s+ou\s+égal\s+à?|plus\s+grand\s+ou\s+égal\s+à?)\b/gi, ' \\geq '],
    [/\b(?:strictement\s+inférieur\s+à?|inférieur\s+à|plus\s+petit\s+que)\b/gi, ' < '],
    [/\b(?:strictement\s+supérieur\s+à?|supérieur\s+à|plus\s+grand\s+que)\b/gi, ' > '],
    [/\b(?:différent\s+de|n['’]est\s+pas\s+égal\s+à|pas\s+égal\s+à)\b/gi, ' \\neq '],
    [/\b(?:environ\s+égal\s+à?|à\s+peu\s+près\s+égal\s+à?|environ)\b/gi, ' \\approx '],
    [/\b(?:équivaut\s+à|équivalent\s+à|si\s+et\s+seulement\s+si)\b/gi, ' \\Leftrightarrow '],
    [/\b(?:implique\s+que|implique|entraîne|donc)\b/gi, ' \\Rightarrow '],
    [/\b(?:tend\s+vers|flèche\s+vers\s+la\s+droite|flèche)\b/gi, ' \\to '],
    [/\b(?:n['’]appartient\s+pas\s+à)\b/gi, ' \\notin '],
    [/\b(?:appartient\s+à)\b/gi, ' \\in '],
    [/\b(?:pour\s+tout)\b/gi, ' \\forall '],
    [/\b(?:il\s+existe)\b/gi, ' \\exists '],
    [/\b(?:ensemble\s+vide)\b/gi, ' \\emptyset '],
    [/\b(?:plus\s+ou\s+moins)\b/gi, ' \\pm '],
    [/\b(?:l['’])?infini\b/gi, ' \\infty '],
    [/\b(?:est\s+)?égal\s+à\b/gi, ' = '],
    [/\b(?:égale|égal)\b/gi, ' = '],
    [/\bplus\b/gi, ' + '],
    [/\bmoins\b/gi, ' - '],
    [/\b(?:multiplié\s+par|fois)\b/gi, ' \\times '],
    [/\bdivisé\s+par\b/gi, ' \\div '],

    // Sets
    [/\b(?:ensemble\s+)?grand\s+r\b/gi, ' \\mathbb{R} '],
    [/\b(?:ensemble\s+)?grand\s+n\b/gi, ' \\mathbb{N} '],
    [/\b(?:ensemble\s+)?grand\s+z\b/gi, ' \\mathbb{Z} '],
    [/\b(?:ensemble\s+)?grand\s+q\b/gi, ' \\mathbb{Q} '],
    [/\b(?:ensemble\s+)?grand\s+c\b/gi, ' \\mathbb{C} '],
    [/\b(?:\\in\s+)r\b/gi, '\\in \\mathbb{R}'],
    [/\b(?:\\in\s+)n\b/gi, '\\in \\mathbb{N}'],
    [/\b(?:\\in\s+)z\b/gi, '\\in \\mathbb{Z}'],

    // Greek letters
    [/\balpha\b/gi, ' \\alpha '],
    [/\bb[êe]ta\b/gi, ' \\beta '],
    [/\bgamma\b/gi, ' \\gamma '],
    [/\b(?:grand\s+delta|delta)\b/gi, ' \\Delta '],
    [/\b(?:epsilon)\b/gi, ' \\epsilon '],
    [/\bth[êe]ta\b/gi, ' \\theta '],
    [/\blambda\b/gi, ' \\lambda '],
    [/\bmu\b/gi, ' \\mu '],
    [/\bpi\b/gi, ' \\pi '],
    [/\bsigma\b/gi, ' \\sigma '],
    [/\bphi\b/gi, ' \\phi '],
    [/\bom[ée]ga\b/gi, ' \\omega '],

    // Parentheses & brackets
    [/\b(?:ouvrez\s+la\s+parenthèse|parenthèse\s+ouvrante)\b/gi, ' ( '],
    [/\b(?:fermez\s+la\s+parenthèse|parenthèse\s+fermante)\b/gi, ' ) '],
    [/\b(?:crochet\s+ouvrant)\b/gi, ' [ '],
    [/\b(?:crochet\s+fermant)\b/gi, ' ] '],
    [/\bfacteur\s+de\s+/gi, ' ('],

    // Functions
    [/\bsinus\s+(?:de\s+)?/gi, ' \\sin '],
    [/\bcosinus\s+(?:de\s+)?/gi, ' \\cos '],
    [/\btangente\s+(?:de\s+)?/gi, ' \\tan '],
    [/\blogarithme\s+(?:népérien\s+)?(?:de\s+)?/gi, ' \\ln '],
    [/\bln\s+(?:de\s+)?/gi, ' \\ln '],
    [/\blog\s+(?:de\s+)?/gi, ' \\log '],
  ];

  for (const [re, rep] of replacements) {
    s = s.replace(re, rep);
  }

  // Powers & subscripts: "au carré", "au cube", "exposant ...", "puissance ...", "indice ..."
  s = s.replace(/\s+au\s+carr[ée]\b/gi, '^2');
  s = s.replace(/\s+carr[ée]\b/gi, '^2');
  s = s.replace(/\s+au\s+cube\b/gi, '^3');
  s = s.replace(
    /\s+(?:exposant|à\s+la\s+puissance|puissance)\s+(-?[a-z0-9]+|\([^)]+\))/gi,
    (_, exp) => `^{${stripOuterParens(exp)}}`
  );
  s = s.replace(
    /\s+indice\s+([a-z0-9]+|\([^)]+\))/gi,
    (_, sub) => `_{${stripOuterParens(sub)}}`
  );

  // Square root: "racine carrée de (...)" or "racine de X"
  s = s.replace(
    /\bracine\s+(?:carr[ée]e\s+)?de\s+\(([^)]+)\)/gi,
    (_, inner) => `\\sqrt{${inner.trim()}}`
  );
  s = s.replace(
    /\bracine\s+(?:carr[ée]e\s+)?de\s+([a-z0-9\\]+(?:\^\{?[a-z0-9]+\}?)?)/gi,
    (_, inner) => `\\sqrt{${inner.trim()}}`
  );

  // Explicit "fraction A sur B" or inline "A sur B"
  s = s.replace(/\bfraction\s+(?:de\s+)?/gi, '');
  let safety = 0;
  while (/\bsur\b/i.test(s) && safety < 8) {
    safety += 1;
    const m = /\bsur\b/i.exec(s);
    if (!m || m.index === undefined) break;
    const before = s.slice(0, m.index);
    const after = s.slice(m.index + m[0].length);
    const left = extractLeftOperandForFraction(before);
    const right = extractRightOperandForFraction(after);
    if (!left.operand || !right.operand) break;
    s = `${left.rest} \\frac{${left.operand}}{${right.operand}} ${right.rest}`;
  }

  // Clean spacing around operators & implicit multiplication like "2 x" -> "2x"
  s = s
    .replace(/\b(\d+)\s+([xyabcnkt])\b/g, '$1$2')
    .replace(/\b(\d+)\s+(\\(?:pi|alpha|beta|gamma|Delta|theta|sqrt|frac))/g, '$1$2')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s+\^/g, '^')
    .replace(/\s+_/g, '_')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .trim();

  return normalizeMathLatex(s);
}
