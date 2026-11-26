// Web Audio API synthesizer for responsive tactile & Candy-Crush-style feedback

let audioCtx: AudioContext | null = null;
let soundEnabled = true;
let cardVoiceEnabled = true;

export const isSoundEnabled = () => soundEnabled;

export const setSoundEnabled = (enabled: boolean) => {
  soundEnabled = enabled;
};

export const isCardVoiceEnabled = () => cardVoiceEnabled;

export const setCardVoiceEnabled = (enabled: boolean) => {
  cardVoiceEnabled = enabled;
  if (!enabled) {
    stopSpeech();
  }
};

const getAudioContext = (): AudioContext | null => {
  if (typeof window === 'undefined' || !soundEnabled) return null;
  if (!audioCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
};

const playTone = (
  ctx: AudioContext,
  freq: number,
  startTime: number,
  duration: number,
  type: OscillatorType = 'sine',
  peakGain = 0.14
) => {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
};

export const playSelectSound = () => {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playTone(ctx, 520, now, 0.08, 'triangle', 0.08);
};

export const playMatchSound = (combo = 1) => {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  // Pitch steps up slightly per consecutive combo (pentatonic lift)
  const semitoneBoost = Math.min(combo - 1, 6);
  const multiplier = Math.pow(2, semitoneBoost / 12);

  const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
  notes.forEach((baseFreq, i) => {
    playTone(ctx, baseFreq * multiplier, now + i * 0.055, 0.22, 'sine', 0.11);
  });
};

export const playMismatchSound = () => {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playTone(ctx, 260, now, 0.14, 'triangle', 0.1);
  playTone(ctx, 196, now + 0.1, 0.2, 'triangle', 0.1);
};

export const playVictorySound = () => {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const fanfare = [523.25, 659.25, 783.99, 1046.5, 1318.5];
  fanfare.forEach((freq, i) => {
    playTone(ctx, freq, now + i * 0.075, 0.34, 'sine', 0.12);
  });
};

export const playNotifySound = () => {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playTone(ctx, 659.25, now, 0.12, 'sine', 0.08);
  playTone(ctx, 880, now + 0.09, 0.18, 'sine', 0.08);
};

export const playHandRaiseSound = () => {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playTone(ctx, 587.33, now, 0.1, 'triangle', 0.09);
  playTone(ctx, 783.99, now + 0.08, 0.16, 'triangle', 0.1);
};

export const playSuccessBadgeSound = () => {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
    playTone(ctx, freq, now + i * 0.06, 0.24, 'sine', 0.11);
  });
};

export const playNeedsWorkSound = () => {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playTone(ctx, 440, now, 0.14, 'triangle', 0.09);
  playTone(ctx, 392, now + 0.12, 0.22, 'triangle', 0.09);
};

export const playTimerEndSound = () => {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  [880, 659.25, 880, 1046.5].forEach((freq, i) => {
    playTone(ctx, freq, now + i * 0.16, 0.22, 'sine', 0.13);
  });
};

export const playQuizClickSound = () => {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playTone(ctx, 640, now, 0.055, 'sine', 0.09);
  playTone(ctx, 880, now + 0.035, 0.065, 'triangle', 0.07);
};

export const playQuizNextSound = () => {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playTone(ctx, 523.25, now, 0.08, 'sine', 0.075);
  playTone(ctx, 783.99, now + 0.06, 0.14, 'sine', 0.085);
};

export const playQuizCompleteSound = (scoreRatio?: number) => {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  if (typeof scoreRatio === 'number' && scoreRatio < 0.5) {
    [440, 523.25, 587.33].forEach((freq, i) => {
      playTone(ctx, freq, now + i * 0.09, 0.2, 'triangle', 0.1);
    });
    return;
  }
  [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
    playTone(ctx, freq, now + i * 0.065, 0.28, 'sine', 0.115);
  });
};

let cachedFrenchVoice: SpeechSynthesisVoice | null = null;

const selectFrenchVoice = (): SpeechSynthesisVoice | null => {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return cachedFrenchVoice;

  const exactFr = voices.filter((v) => v.lang.toLowerCase().replace('_', '-') === 'fr-fr');
  const anyFr = voices.filter((v) => v.lang.toLowerCase().startsWith('fr'));
  const pool = exactFr.length > 0 ? exactFr : anyFr;
  if (!pool.length) return null;

  const preferred =
    pool.find((v) =>
      /google|thomas|am[eé]lie|hortense|denise|henri|julie|paul|natural|premium/i.test(v.name)
    ) ??
    pool.find((v) => v.localService) ??
    pool[0];

  cachedFrenchVoice = preferred;
  return preferred;
};

export const warmUpFrenchVoice = () => {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  selectFrenchVoice();
  window.speechSynthesis.onvoiceschanged = () => {
    selectFrenchVoice();
  };
};

export const stopSpeech = () => {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
};

export const canSpeakFrench = (): boolean =>
  soundEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window;

const formatExponentFrench = (rawExp: string): string => {
  const exp = rawExp.trim();
  if (exp === '2') return 'au carré';
  if (exp === '3') return 'au cube';
  return `exposant ${speakPlainMathChunk(exp)}`;
};

const speakPlainMathChunk = (chunk: string): string => {
  let s = chunk;
  // Separate implicit multiplication tokens like 36x, 2ab, ka, ac
  s = s.replace(/([0-9])([a-zA-Z])/g, '$1 $2');
  s = s.replace(/([a-zA-Z])(?=[a-zA-Z])/g, '$1 ');
  s = s.replace(/\s*\+\s*/g, ' plus ');
  s = s.replace(/\s*[−-]\s*/g, ' moins ');
  s = s.replace(/\s*×\s*/g, ' fois ');
  s = s.replace(/\s*÷\s*/g, ' divisé par ');
  s = s.replace(/\s*=\s*/g, ' égale ');
  return s.replace(/\s+/g, ' ').trim();
};

const parseMathSpeechInner = (expr: string): string => {
  let i = 0;
  let out = '';

  const flushPlain = (raw: string) => {
    if (!raw) return;
    out += ` ${speakPlainMathChunk(raw)} `;
  };

  let plainStart = 0;

  while (i < expr.length) {
    // 1. Fraction [[num|den]] (optionally followed by ^{exp})
    if (expr[i] === '[' && expr[i + 1] === '[') {
      flushPlain(expr.slice(plainStart, i));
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
        out += ` ${parseMathSpeechInner(num)} sur ${parseMathSpeechInner(den)} `;
        i = j + 2;
        plainStart = i;
        continue;
      }
    }

    // 2. Square root √{...}
    if (expr[i] === '√' && expr[i + 1] === '{') {
      flushPlain(expr.slice(plainStart, i));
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
      out += ` racine carrée de ${parseMathSpeechInner(inner)} `;
      i = j + 1;
      plainStart = i;
      continue;
    }

    // 3. Parenthesized group (...) with optional ^exp or adjacent group/factor
    if (expr[i] === '(') {
      const before = expr.slice(plainStart, i);
      const trimmedBefore = before.trimEnd();
      const lastChar = trimmedBefore[trimmedBefore.length - 1];

      let depth = 0;
      let j = i;
      while (j < expr.length) {
        if (expr[j] === '(') depth++;
        else if (expr[j] === ')') {
          depth--;
          if (depth === 0) break;
        }
        j++;
      }

      if (j < expr.length) {
        const inner = expr.slice(i + 1, j);
        const afterParen = expr.slice(j + 1);
        const expMatch = /^\^(\{[^}]+\}|[A-Za-z0-9]+)/.exec(afterParen);

        if (lastChar === '−' || lastChar === '-') {
          flushPlain(before.slice(0, before.lastIndexOf(lastChar)));
          out += ' moins, entre parenthèses, ';
        } else if (lastChar && /[a-zA-Z0-9)]/.test(lastChar)) {
          flushPlain(before);
          out += ' facteur de ';
        } else {
          flushPlain(before);
        }

        out += ` ${parseMathSpeechInner(inner)} `;

        if (expMatch) {
          const rawExp = expMatch[1];
          const cleanExp =
            rawExp.startsWith('{') && rawExp.endsWith('}') ? rawExp.slice(1, -1) : rawExp;
          out += `, le tout ${formatExponentFrench(cleanExp)} `;
          i = j + 1 + expMatch[0].length;
        } else {
          if (expr[j + 1] === '(') {
            out += ', facteur de ';
          }
          i = j + 1;
        }
        plainStart = i;
        continue;
      }
    }

    // 4. Bare exponent ^{...} or ^x
    if (expr[i] === '^') {
      flushPlain(expr.slice(plainStart, i));
      const rest = expr.slice(i);
      const expMatch = /^\^(\{[^}]+\}|[A-Za-z0-9]+)/.exec(rest);
      if (expMatch) {
        const rawExp = expMatch[1];
        const cleanExp =
          rawExp.startsWith('{') && rawExp.endsWith('}') ? rawExp.slice(1, -1) : rawExp;
        out += ` ${formatExponentFrench(cleanExp)} `;
        i += expMatch[0].length;
        plainStart = i;
        continue;
      }
    }

    i++;
  }

  flushPlain(expr.slice(plainStart));
  return out.replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim();
};

export const mathToFrenchSpeech = (label: string): string => {
  const normalized = label.replace(/²/g, '^2');
  return parseMathSpeechInner(normalized);
};

const createFrenchUtterance = (text: string, rate = 0.88): SpeechSynthesisUtterance => {
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'fr-FR';
  utterance.rate = rate;
  utterance.pitch = 1.0;
  const frVoice = selectFrenchVoice();
  if (frVoice) {
    utterance.voice = frVoice;
  }
  return utterance;
};

export const speakCardSelection = (label: string) => {
  if (!cardVoiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(createFrenchUtterance(mathToFrenchSpeech(label), 0.88));
  } catch {
    // Ignore speech synthesis errors
  }
};

export const speakCardMatch = (firstLabel: string, secondLabel: string) => {
  if (!cardVoiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const secondText = mathToFrenchSpeech(secondLabel);
    if (window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
      const fullText = `${mathToFrenchSpeech(firstLabel)}, égale ${secondText}`;
      window.speechSynthesis.speak(createFrenchUtterance(fullText, 0.88));
    } else {
      window.speechSynthesis.speak(createFrenchUtterance(`égale ${secondText}`, 0.88));
    }
  } catch {
    // Ignore speech synthesis errors
  }
};

export const speakCardMismatch = () => {
  if (!cardVoiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(createFrenchUtterance('incorrect', 0.9));
  } catch {
    // Ignore speech synthesis errors
  }
};

export const speakFrenchFact = (
  spokenText: string,
  callbacks: { onStart?: () => void; onEnd?: () => void } = {}
): (() => void) => {
  if (!canSpeakFrench()) {
    callbacks.onEnd?.();
    return () => {};
  }

  let finished = false;
  let fallbackTimer: number | null = null;

  const finishOnce = () => {
    if (finished) return;
    finished = true;
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    callbacks.onEnd?.();
  };

  try {
    window.speechSynthesis.cancel();
    const utterance = createFrenchUtterance(spokenText, 0.9);

    utterance.onstart = () => {
      if (!finished) callbacks.onStart?.();
    };
    utterance.onend = () => finishOnce();
    utterance.onerror = () => finishOnce();

    // Safety fallback in case a browser environment never fires onend
    const estimatedMs = Math.min(16000, Math.max(6000, spokenText.length * 95));
    fallbackTimer = window.setTimeout(() => {
      finishOnce();
    }, estimatedMs);

    callbacks.onStart?.();
    window.speechSynthesis.speak(utterance);
  } catch {
    finishOnce();
  }

  return () => {
    finished = true;
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    stopSpeech();
  };
};
