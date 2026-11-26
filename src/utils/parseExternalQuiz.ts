import type { QuizQuestion, QuizQuestionType } from '../types/classroom';

export interface ParsedExternalQuiz {
  title: string;
  questions: QuizQuestion[];
  matchedAnswersCount: number;
  warnings: string[];
}

const OPTION_LINE_RE = /^(?:[*\-•✓✔\[\]xX\s]*)?(?:\(?([A-Fa-f])\)?[).:\-\s]+)(.+)$/;
const QUESTION_HEADER_RE =
  /^(?:#{1,4}\s*)?(?:\*{1,2})?(?:Question|Quest\.?|Q)\s*(\d{1,3})(?:\*{1,2})?\s*[:.)\-–—]\s*(.*)$/i;
const NUMBERED_QUESTION_RE = /^(?:\*{1,2})?(\d{1,3})\s*[).:\-]\s+(.+)$/;
const SECTION_QUESTIONS_RE = /^(?:#{1,4}\s*)?(?:\*{1,2})?QUESTIONS(?:\*{1,2})?\s*:?\s*$/i;
const SECTION_ANSWER_KEY_RE =
  /^(?:#{1,4}\s*)?(?:\*{1,2})?(?:CORRIG[EÉ]S?|CORRECTION|R[EÉ]PONSES?(?:\s+ET\s+EXPLICATIONS?)?|CL[EÉ]\s+DES\s+R[EÉ]PONSES|SOLUTIONS?|ANSWER\s+KEY)(?:\*{1,2})?\s*:?\s*$/i;
const INLINE_ANSWER_RE =
  /^(?:\*{1,2})?(?:Bonne\s+r[eé]ponse|R[eé]ponse\s+correcte|R[eé]ponse|Solution|Corrig[eé])(?:\*{1,2})?\s*[:\-–—]\s*(.+)$/i;
const INLINE_EXPLANATION_RE =
  /^(?:\*{1,2})?(?:Explication|Justification|Commentaire)(?:\*{1,2})?\s*[:\-–—]\s*(.+)$/i;

const DECORATIVE_LINE_RE = /^[=\-*_~#\s]{4,}$/;

const stripMarkdownWrappers = (text: string): string =>
  text
    .replace(/^\*{1,2}([^*]+)\*{1,2}$/, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .trim();

const extractLettersFromAnswerToken = (rawToken: string, maxOptions: number): number[] => {
  const cleaned = stripMarkdownWrappers(rawToken).trim();
  if (!cleaned) return [];

  // Handle Vrai / Faux direct text
  if (/^vrai\b/i.test(cleaned) && maxOptions === 2) return [0];
  if (/^faux\b/i.test(cleaned) && maxOptions === 2) return [1];

  // Look for patterns like "Réponse B", "B", "A, C", "A et D", "B)"
  const prefixTrimmed = cleaned
    .replace(/^(?:R[eé]ponses?|Rep\.?|Choix|Lettre)\s*[:\-]?\s*/i, '')
    .trim();

  // Extract standalone option letters before any ":" or "—" explanation separator
  const beforeSep = prefixTrimmed.split(/\s*[:\-–—(]\s*/)[0] || prefixTrimmed;
  const lettersMatches = beforeSep.match(/\b([A-Fa-f])\b/g) || [];

  const indices: number[] = [];
  for (const letter of lettersMatches) {
    const idx = letter.toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < maxOptions && !indices.includes(idx)) {
      indices.push(idx);
    }
  }

  // Fallback: single leading letter right at start like "B)" or "B."
  if (indices.length === 0) {
    const leadMatch = /^([A-Fa-f])(?:[).,\s]|$)/.exec(prefixTrimmed);
    if (leadMatch) {
      const idx = leadMatch[1].toUpperCase().charCodeAt(0) - 65;
      if (idx >= 0 && idx < maxOptions) indices.push(idx);
    }
  }

  return indices;
};

interface AnswerKeyEntry {
  rawAnswerPart: string;
  explanation?: string;
}

const parseAnswerKeySection = (lines: string[]): Map<number, AnswerKeyEntry> => {
  const map = new Map<number, AnswerKeyEntry>();
  let lastNum: number | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || DECORATIVE_LINE_RE.test(line)) continue;

    // Match:
    // "1. Réponse B : Subir l'injustice..."
    // "Question 1 : B — explication"
    // "1) B"
    // "Q1. A, C : explication"
    const m =
      /^(?:Question|Quest\.?|Q)?\s*(\d{1,3})\s*[).:\-–—]\s*(.+)$/i.exec(line);
    if (m) {
      const qNum = Number(m[1]);
      const rest = m[2].trim();
      lastNum = qNum;

      // Separate answer token from explanation after ":" or "—" or "-"
      const sepMatch = /^(.+?)\s*(?:[:—–]|\s-\s)\s*(.+)$/.exec(rest);
      if (sepMatch) {
        const left = sepMatch[1].trim();
        const right = sepMatch[2].trim();
        map.set(qNum, {
          rawAnswerPart: left,
          explanation: right || undefined,
        });
      } else {
        map.set(qNum, { rawAnswerPart: rest });
      }
      continue;
    }

    // Continuation line for explanation of previous answer
    if (lastNum !== null && map.has(lastNum)) {
      const prev = map.get(lastNum)!;
      const cleanLine = stripMarkdownWrappers(line);
      prev.explanation = prev.explanation
        ? `${prev.explanation} ${cleanLine}`
        : cleanLine;
    }
  }

  return map;
};

interface DraftQuestion {
  number: number;
  prompt: string;
  options: string[];
  inlineCorrectIndices: number[];
  inlineExplanation?: string;
}

export const parseExternalQuizText = (rawText: string): ParsedExternalQuiz => {
  const normalized = rawText.replace(/\r\n?/g, '\n');
  const allLines = normalized.split('\n');

  // Locate answer-key section (usually at the bottom)
  let answerKeyIdx = -1;
  for (let i = 0; i < allLines.length; i++) {
    if (SECTION_ANSWER_KEY_RE.test(allLines[i].trim())) {
      answerKeyIdx = i;
      break;
    }
  }

  const questionLines = answerKeyIdx !== -1 ? allLines.slice(0, answerKeyIdx) : allLines;
  const answerLines = answerKeyIdx !== -1 ? allLines.slice(answerKeyIdx + 1) : [];
  const answerMap = parseAnswerKeySection(answerLines);

  // Extract title from header lines before first question or QUESTIONS marker
  let extractedTitle = '';
  let startIdx = 0;
  for (let i = 0; i < questionLines.length; i++) {
    const line = questionLines[i].trim();
    if (!line || DECORATIVE_LINE_RE.test(line)) continue;
    if (SECTION_QUESTIONS_RE.test(line)) {
      startIdx = i + 1;
      break;
    }
    if (QUESTION_HEADER_RE.test(line) || NUMBERED_QUESTION_RE.test(line)) {
      startIdx = i;
      break;
    }
    if (
      !extractedTitle &&
      !/^(?:Instructions?|Consignes?|Vous trouverez|Dur[eé]e|Bar[eè]me)\b/i.test(line)
    ) {
      extractedTitle = stripMarkdownWrappers(line.replace(/^#+\s*/, '')).slice(0, 120);
    }
  }

  const drafts: DraftQuestion[] = [];
  let current: DraftQuestion | null = null;

  const flushCurrent = () => {
    if (!current) return;
    current.prompt = current.prompt.trim();
    if (current.prompt && current.options.length >= 2) {
      drafts.push(current);
    }
    current = null;
  };

  for (let i = startIdx; i < questionLines.length; i++) {
    const rawLine = questionLines[i];
    const line = rawLine.trim();
    if (!line || DECORATIVE_LINE_RE.test(line)) continue;
    if (SECTION_QUESTIONS_RE.test(line)) continue;

    // 1. Check explicit "Question N : ..."
    const qHeaderMatch = QUESTION_HEADER_RE.exec(line);
    if (qHeaderMatch) {
      flushCurrent();
      current = {
        number: Number(qHeaderMatch[1]),
        prompt: stripMarkdownWrappers(qHeaderMatch[2] || ''),
        options: [],
        inlineCorrectIndices: [],
      };
      continue;
    }

    // 2. Check inline answer / explanation if we are inside a question
    if (current) {
      const inlineAnsMatch = INLINE_ANSWER_RE.exec(line);
      if (inlineAnsMatch) {
        const ansBody = inlineAnsMatch[1].trim();
        const sepMatch = /^(.+?)\s*(?:[:—–]|\s-\s)\s*(.+)$/.exec(ansBody);
        const tokenPart = sepMatch ? sepMatch[1] : ansBody;
        const explPart = sepMatch ? sepMatch[2].trim() : undefined;
        const indices = extractLettersFromAnswerToken(
          tokenPart,
          Math.max(current.options.length, 6)
        );
        if (indices.length > 0) {
          current.inlineCorrectIndices = indices;
        }
        if (explPart && !current.inlineExplanation) {
          current.inlineExplanation = explPart;
        }
        continue;
      }

      const inlineExplMatch = INLINE_EXPLANATION_RE.exec(line);
      if (inlineExplMatch) {
        current.inlineExplanation = stripMarkdownWrappers(inlineExplMatch[1]);
        continue;
      }
    }

    // 3. Check option line: A) ..., B. ..., (C) ...
    const optMatch = OPTION_LINE_RE.exec(line);
    if (current && optMatch) {
      const letterIdx = optMatch[1].toUpperCase().charCodeAt(0) - 65;
      if (letterIdx >= 0 && letterIdx < 6 && current.options.length < 6) {
        const optionText = stripMarkdownWrappers(optMatch[2]);
        const markedCorrect =
          /^\[[xX]\]|^[✓✔*]/.test(line) || /\(bonne r[eé]ponse\)|\[correct\]/i.test(optionText);
        const cleanOption = optionText
          .replace(/\(bonne r[eé]ponse\)|\[correct\]/gi, '')
          .trim()
          .slice(0, 220);

        const actualIdx = current.options.length;
        current.options.push(cleanOption);
        if (markedCorrect && !current.inlineCorrectIndices.includes(actualIdx)) {
          current.inlineCorrectIndices.push(actualIdx);
        }
        continue;
      }
    }

    // 4. Check numbered question "1. Enoncé..." when not inside options or after >=2 options collected
    const numQMatch = NUMBERED_QUESTION_RE.exec(line);
    if (numQMatch && (!current || current.options.length >= 2)) {
      flushCurrent();
      current = {
        number: Number(numQMatch[1]),
        prompt: stripMarkdownWrappers(numQMatch[2]),
        options: [],
        inlineCorrectIndices: [],
      };
      continue;
    }

    // 5. Continuation line for prompt (if no options yet) or last option
    if (current) {
      const cleanCont = stripMarkdownWrappers(line);
      if (current.options.length === 0) {
        current.prompt = current.prompt ? `${current.prompt} ${cleanCont}` : cleanCont;
      } else {
        const lastOptIdx = current.options.length - 1;
        current.options[lastOptIdx] = `${current.options[lastOptIdx]} ${cleanCont}`.slice(0, 220);
      }
    }
  }
  flushCurrent();

  const warnings: string[] = [];
  let matchedAnswersCount = 0;
  const nowSlug = Date.now().toString(36);

  const questions: QuizQuestion[] = drafts.slice(0, 50).map((d, idx) => {
    const answerEntry = answerMap.get(d.number) || answerMap.get(idx + 1);
    let correctIndices: number[] = [];

    if (answerEntry) {
      correctIndices = extractLettersFromAnswerToken(
        answerEntry.rawAnswerPart,
        d.options.length
      );
    }
    if (correctIndices.length === 0 && d.inlineCorrectIndices.length > 0) {
      correctIndices = d.inlineCorrectIndices.filter((i) => i >= 0 && i < d.options.length);
    }

    if (correctIndices.length > 0) {
      matchedAnswersCount++;
    } else {
      correctIndices = [0];
      warnings.push(`Question ${d.number} : bonne réponse non détectée (A sélectionnée par défaut).`);
    }

    const isTrueFalse =
      d.options.length === 2 &&
      /^vrai$/i.test(d.options[0]) &&
      /^faux$/i.test(d.options[1]);
    const isFillClick = d.prompt.includes('[___]') || /_{3,}/.test(d.prompt);
    const normalizedPrompt = isFillClick
      ? d.prompt.replace(/_{3,}/g, '[___]').slice(0, 500)
      : d.prompt.slice(0, 500);

    const type: QuizQuestionType =
      correctIndices.length > 1
        ? 'multiple_select'
        : isTrueFalse
          ? 'true_false'
          : isFillClick
            ? 'fill_click'
            : 'qcm';

    const explanation = (answerEntry?.explanation || d.inlineExplanation || '')
      .trim()
      .slice(0, 400);

    return {
      id: `q-ext-${nowSlug}-${idx + 1}`,
      type,
      prompt: normalizedPrompt,
      options: d.options,
      correctIndices,
      explanation: explanation || undefined,
      points: 1,
    };
  });

  if (drafts.length > 50) {
    warnings.push(
      `${drafts.length} questions détectées : les 50 premières ont été importées.`
    );
  }

  return {
    title: extractedTitle || 'QCM importé',
    questions,
    matchedAnswersCount,
    warnings,
  };
};
