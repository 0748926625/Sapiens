import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { normalizeMathLatex } from '../src/utils/mathLatexDisambiguation.ts';

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

const getAiClient = (): GoogleGenAI => {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw Object.assign(
      new Error(
        'Clé GEMINI_API_KEY manquante sur le serveur. Configurez-la dans Settings > Secrets.'
      ),
      { statusCode: 500 }
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const stripMarkdownLatexFences = (raw: string): string => {
  let s = raw.trim();
  if (s.startsWith('```')) {
    s = s.replace(/^```(?:latex|tex|math)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }
  return s;
};

export const transcribeHandwritingToLatex = async (input: {
  imageBase64: string;
  courseTitle?: string;
}): Promise<{ latex: string }> => {
  const rawInput = typeof input.imageBase64 === 'string' ? input.imageBase64.trim() : '';
  if (!rawInput) {
    return { latex: '' };
  }

  let mimeType = 'image/png';
  let b64Data = rawInput;
  const dataUrlMatch = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(rawInput);
  if (dataUrlMatch) {
    const parsedMime =
      dataUrlMatch[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : dataUrlMatch[1].toLowerCase();
    mimeType = ALLOWED_IMAGE_MIMES.has(parsedMime) ? parsedMime : 'image/png';
    b64Data = dataUrlMatch[2];
  } else if (rawInput.includes(',')) {
    b64Data = rawInput.split(',', 2)[1];
  }

  const buf = Buffer.from(b64Data, 'base64');
  if (buf.length === 0 || buf.length > 3 * 1024 * 1024) {
    throw Object.assign(new Error('Image manuscrite vide ou supérieure à 3 Mo.'), {
      statusCode: 400,
    });
  }

  const ai = getAiClient();
  const titleHint = input.courseTitle ? `Contexte : ${input.courseTitle.slice(0, 80)}.` : '';

  const prompt = [
    'Tu es un professeur expert en transcription d’écriture mathématique manuscrite vers LaTeX KaTeX direct.',
    titleHint,
    'DIRECTIVE CRUCIALE POUR DISTINGUER LA VARIABLE "x" DU SIGNE DE MULTIPLICATION :',
    '1. TOUTE lettre x manuscrite (qu’elle soit tracée en écriture cursive française avec deux courbes adossées style ")(", avec boucles, ou sous forme de croix) représentant une variable, une inconnue, un paramètre ou une fonction DOIT OBLIGATOIREMENT être transcrite comme la lettre minuscule standard "x".',
    '   - Exemples obligatoires :',
    '     * "2x + 1" -> transcrire "2x + 1" (JAMAIS "2 \\times + 1" ni "2 \\times 1")',
    '     * "x^2 - 4x + 4 = 0" -> transcrire "x^2 - 4x + 4 = 0" (JAMAIS "\\times^2...")',
    '     * "f(x)" -> transcrire "f(x)" (JAMAIS "f(\\times)")',
    '     * "(x - 1)(x + 2)" -> transcrire "(x - 1)(x + 2)"',
    '     * "x = 5", "x \\in \\mathbb{R}", "ax + b", "\\frac{x}{2}", "e^x", "\\ln(x)" -> toujours la lettre "x"',
    '   - INTERDICTION STRICTE d’utiliser "\\times" pour désigner une variable.',
    '2. Le symbole "\\times" (ou "\\cdot") ne doit être utilisé QUE pour une opération de multiplication explicite entre constantes numériques (ex: "3 \\times 4 = 12", "5 \\times 10^3", "2 \\cdot 3"). En algèbre, la multiplication entre coefficients et variables est implicite ("2x", "3a", "ab").',
    '3. En cas de moindre doute dans une expression algébrique, c’est TOUJOURS la lettre variable "x" et JAMAIS "\\times".',
    'Utilise \\frac, \\sqrt, x^2, \\overrightarrow{AB}, \\begin{cases}...\\end{cases}, \\begin{aligned}...\\end{aligned}, \\text{...} pour les mots français.',
    'Réponds UNIQUEMENT par le code LaTeX brut sans balises markdown ni guillemets ni commentaire.',
    'Si l’image est vide ou sans écriture lisible, réponds VIDE.',
  ]
    .filter(Boolean)
    .join(' ');

  const attempts: Array<{ model: string; level: ThinkingLevel }> = [
    { model: 'gemini-4-hydrogen', level: ThinkingLevel.LOW },
    { model: 'gemini-3.1-flash-lite', level: ThinkingLevel.MINIMAL },
  ];

  let lastError: unknown;
  for (const cfg of attempts) {
    try {
      const response = await ai.models.generateContent({
        model: cfg.model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: buf.toString('base64'),
              },
            },
            { text: prompt },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: cfg.level },
          systemInstruction:
            'OCR mathématique manuscrit vers LaTeX KaTeX ultra-précis. RÈGLE STRICTE : Distinguer impérativement la variable algébrique "x" (lettre standard x, cursive française adossée ")(", ou croix) du signe de multiplication (\\times réservé aux nombres). Renvoyer uniquement le LaTeX direct ou VIDE.',
        },
      });

      let rawText = (response.text ?? '').trim();
      if (rawText.startsWith('{') && rawText.endsWith('}')) {
        try {
          const parsed = JSON.parse(rawText) as { latex?: unknown };
          if (typeof parsed.latex === 'string') {
            rawText = parsed.latex.trim();
          }
        } catch {
          // keep rawText
        }
      }
      rawText = stripMarkdownLatexFences(rawText);
      if (/^vide$/i.test(rawText) || /^empty$/i.test(rawText) || rawText === '""') {
        return { latex: '' };
      }
      const cleaned = normalizeMathLatex(rawText);
      return { latex: cleaned.slice(0, 4000) };
    } catch (err) {
      lastError = err;
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.includes('API_KEY_INVALID') || errMsg.includes('PERMISSION_DENIED')) {
        break;
      }
      await sleep(250);
    }
  }

  const msg = lastError instanceof Error ? lastError.message : 'Erreur lors de la reconnaissance LaTeX.';
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
    throw Object.assign(
      new Error(
        'Clé API Gemini invalide ou refusée. Vérifiez GEMINI_API_KEY dans Settings > Secrets.'
      ),
      { statusCode: 403 }
    );
  }
  throw Object.assign(new Error(msg), { statusCode: 502 });
};
