import zlib from 'node:zlib';
import { GoogleGenAI, Type } from '@google/genai';
import type { QuizQuestion, QuizQuestionType } from '../src/types/classroom.ts';

export interface QuizGenerationInput {
  fileName?: string;
  mimeType?: string;
  fileBase64?: string;
  rawText?: string;
  topicPrompt?: string;
  questionCount: number;
  questionFormat: 'mixed' | QuizQuestionType;
  difficulty: 'easy' | 'medium' | 'hard';
  instructions?: string;
}

export interface GeneratedQuizPayload {
  title: string;
  questions: QuizQuestion[];
}

const MAX_DOC_BYTES = 10 * 1024 * 1024; // 10 MB decoded cap
const MAX_TEXT_CHARS = 80_000;

const ALLOWED_INLINE_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

const TEXT_MIMES = new Set([
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'text/html',
  'application/xml',
  'text/xml',
]);

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const decodeXmlEntities = (xml: string): string =>
  xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<w:tab\/>/g, ' ')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/**
 * Lightweight, dependency-free extractor for .docx (ZIP containing word/document.xml)
 * with strict size bounds against zip bombs.
 */
export const extractTextFromDocxBuffer = (buf: Buffer): string => {
  const MAX_UNCOMPRESSED_XML = 4 * 1024 * 1024;
  let offset = 0;
  const chunks: string[] = [];

  while (offset + 30 <= buf.length) {
    // Local file header signature: 0x04034b50
    if (buf.readUInt32LE(offset) !== 0x04034b50) break;

    const flags = buf.readUInt16LE(offset + 6);
    const method = buf.readUInt16LE(offset + 8);
    const compressedSize = buf.readUInt32LE(offset + 18);
    const uncompressedSize = buf.readUInt32LE(offset + 22);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);

    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    if (dataStart > buf.length) break;

    const entryName = buf.subarray(nameStart, nameStart + nameLen).toString('utf8');

    // If data descriptor bit (bit 3) is set and compressedSize is 0, find next PK signature
    let entryCompressedSize = compressedSize;
    if ((flags & 0x08) !== 0 && entryCompressedSize === 0) {
      const nextSig = buf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), dataStart);
      const centralSig = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), dataStart);
      const endPos =
        nextSig !== -1 && (centralSig === -1 || nextSig < centralSig)
          ? nextSig
          : centralSig !== -1
            ? centralSig
            : buf.length;
      // Subtract optional 12-16 byte data descriptor if present
      entryCompressedSize = Math.max(0, endPos - dataStart);
    }

    const dataEnd = Math.min(buf.length, dataStart + entryCompressedSize);

    if (
      entryName === 'word/document.xml' ||
      entryName.startsWith('word/header') ||
      entryName.startsWith('word/footer')
    ) {
      if (uncompressedSize > MAX_UNCOMPRESSED_XML) {
        throw new Error('Le document Word est trop volumineux pour être analysé.');
      }
      const rawEntry = buf.subarray(dataStart, dataEnd);
      let xmlStr = '';
      if (method === 0) {
        xmlStr = rawEntry.subarray(0, MAX_UNCOMPRESSED_XML).toString('utf8');
      } else if (method === 8) {
        const inflated = zlib.inflateRawSync(rawEntry, {
          maxOutputLength: MAX_UNCOMPRESSED_XML,
        });
        xmlStr = inflated.toString('utf8');
      }
      const cleaned = decodeXmlEntities(xmlStr);
      if (cleaned) chunks.push(cleaned);
    }

    offset = dataEnd;
  }

  return chunks.join('\n\n').slice(0, MAX_TEXT_CHARS);
};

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

const sanitizeGeneratedQuiz = (
  raw: unknown,
  fallbackTitle: string
): GeneratedQuizPayload => {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim().slice(0, 120)
      : fallbackTitle;

  const rawQuestions = Array.isArray(obj.questions) ? obj.questions : [];
  const questions: QuizQuestion[] = [];

  for (let i = 0; i < rawQuestions.length && questions.length < 15; i++) {
    const q = rawQuestions[i] as Record<string, unknown> | undefined;
    if (!q || typeof q !== 'object') continue;

    const rawType = typeof q.type === 'string' ? q.type : 'qcm';
    const type: QuizQuestionType =
      rawType === 'true_false' ||
      rawType === 'multiple_select' ||
      rawType === 'fill_click'
        ? rawType
        : 'qcm';

    const prompt = typeof q.prompt === 'string' ? q.prompt.trim().slice(0, 500) : '';
    if (!prompt) continue;

    let options: string[] = Array.isArray(q.options)
      ? q.options
          .filter((o): o is string => typeof o === 'string')
          .map((o) => o.trim().slice(0, 220))
          .filter(Boolean)
      : [];

    if (type === 'true_false' && options.length !== 2) {
      options = ['Vrai', 'Faux'];
    }
    if (options.length < 2) continue;
    options = options.slice(0, 6);

    const rawCorrect = Array.isArray(q.correctIndices)
      ? q.correctIndices
          .filter((idx): idx is number => typeof idx === 'number' && Number.isInteger(idx))
          .filter((idx) => idx >= 0 && idx < options.length)
      : [];

    const uniqueCorrect = Array.from(new Set(rawCorrect));
    if (uniqueCorrect.length === 0) {
      uniqueCorrect.push(0);
    }

    const correctIndices =
      type === 'multiple_select' ? uniqueCorrect : [uniqueCorrect[0]];

    const explanation =
      typeof q.explanation === 'string' && q.explanation.trim()
        ? q.explanation.trim().slice(0, 400)
        : undefined;

    questions.push({
      id: `q-${Date.now().toString(36)}-${i + 1}`,
      type,
      prompt,
      options,
      correctIndices,
      explanation,
      points: 1,
    });
  }

  if (questions.length === 0) {
    throw new Error("L'IA n'a pas pu générer de questions exploitables pour cette demande.");
  }

  return { title, questions };
};

export const generateObjectiveTestFromDocument = async (
  input: QuizGenerationInput
): Promise<GeneratedQuizPayload> => {
  const ai = getAiClient();

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  const fileName = (input.fileName || '').trim().slice(0, 140);
  const lowerName = fileName.toLowerCase();
  const mime = (input.mimeType || '').trim().toLowerCase();

  let hasDocumentSource = false;

  if (input.fileBase64) {
    const cleanBase64 = input.fileBase64.includes(',')
      ? input.fileBase64.split(',', 2)[1]
      : input.fileBase64;
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0) {
      throw Object.assign(new Error('Le fichier envoyé est vide.'), { statusCode: 400 });
    }
    if (buffer.length > MAX_DOC_BYTES) {
      throw Object.assign(new Error('Le document dépasse la limite autorisée de 10 Mo.'), {
        statusCode: 400,
      });
    }

    if (ALLOWED_INLINE_MIMES.has(mime)) {
      const normalizedMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
      parts.push({
        inlineData: {
          mimeType: normalizedMime,
          data: buffer.toString('base64'),
        },
      });
      hasDocumentSource = true;
    } else if (mime === DOCX_MIME || lowerName.endsWith('.docx')) {
      const extracted = extractTextFromDocxBuffer(buffer);
      if (!extracted.trim()) {
        throw Object.assign(
          new Error('Impossible de lire le texte de ce fichier .docx. Essayez en PDF ou TXT.'),
          { statusCode: 400 }
        );
      }
      parts.push({
        text: `CONTENU DU DOCUMENT (${fileName || 'document.docx'}) :\n\n${extracted}`,
      });
      hasDocumentSource = true;
    } else if (
      TEXT_MIMES.has(mime) ||
      lowerName.endsWith('.txt') ||
      lowerName.endsWith('.md') ||
      lowerName.endsWith('.csv') ||
      lowerName.endsWith('.json')
    ) {
      const textContent = buffer.toString('utf8').slice(0, MAX_TEXT_CHARS).trim();
      if (!textContent) {
        throw Object.assign(new Error('Le document texte est vide.'), { statusCode: 400 });
      }
      parts.push({
        text: `CONTENU DU DOCUMENT (${fileName || 'document.txt'}) :\n\n${textContent}`,
      });
      hasDocumentSource = true;
    } else {
      throw Object.assign(
        new Error(
          'Format de document non supporté. Utilisez PDF, Word (.docx), TXT, Markdown, CSV ou une image (PNG/JPG/WebP).'
        ),
        { statusCode: 400 }
      );
    }
  }

  const rawText = typeof input.rawText === 'string' ? input.rawText.trim().slice(0, MAX_TEXT_CHARS) : '';
  if (rawText) {
    parts.push({ text: `TEXTE / EXTRAIT DE COURS FOURNI :\n\n${rawText}` });
    hasDocumentSource = true;
  }

  const topicPrompt =
    typeof input.topicPrompt === 'string' ? input.topicPrompt.trim().slice(0, 2000) : '';
  const hasPromptSource = topicPrompt.length >= 3;

  if (!hasDocumentSource && !hasPromptSource) {
    throw Object.assign(
      new Error(
        'Saisissez un prompt / sujet (au moins 3 caractères), ou chargez un document (PDF, DOCX, TXT, image).'
      ),
      { statusCode: 400 }
    );
  }

  if (hasPromptSource) {
    parts.push({
      text: `SUJET / PROMPT PÉDAGOGIQUE DU FORMATEUR :\n\n${topicPrompt}`,
    });
  }

  const count = Math.min(15, Math.max(1, Math.round(input.questionCount || 5)));

  const formatInstruction =
    input.questionFormat === 'qcm'
      ? 'Génère uniquement des QCM à choix unique (type "qcm", 4 propositions, exactement 1 bonne réponse).'
      : input.questionFormat === 'true_false'
        ? 'Génère uniquement des questions Vrai / Faux (type "true_false", options exactement ["Vrai", "Faux"], 1 bonne réponse).'
        : input.questionFormat === 'multiple_select'
          ? 'Génère uniquement des QCM à choix multiples (type "multiple_select", 4 propositions, 2 ou 3 bonnes réponses).'
          : input.questionFormat === 'fill_click'
            ? 'Génère uniquement des phrases à compléter par clic (type "fill_click", mets "[___]" dans prompt à l’endroit du mot manquant, 4 propositions courtes, 1 bonne réponse).'
            : 'Varie intelligemment les formats objectifs : majorité de QCM à choix unique ("qcm" avec 4 options), quelques "true_false" (options ["Vrai", "Faux"]), éventuellement "multiple_select" (plusieurs bonnes réponses) ou "fill_click" (phrase avec "[___]" à compléter en cliquant).';

  const difficultyLabel =
    input.difficulty === 'easy'
      ? 'Niveau accessible / découverte (vérification directe des notions clés).'
      : input.difficulty === 'hard'
        ? 'Niveau approfondi / exigeant (compréhension fine, pièges plausibles, mise en application).'
        : 'Niveau intermédiaire (compréhension et application claire des concepts).';

  const customInstructions = (input.instructions || '').trim().slice(0, 400);

  const sourceDirective = hasDocumentSource
    ? hasPromptSource
      ? `À partir EXCLUSIVEMENT du document ou texte fourni, en ciblant prioritairement le prompt demandé par le formateur, crée un test objectif interactif en français de ${count} question${count > 1 ? 's' : ''} pour des élèves qui répondent en cliquant.`
      : `À partir EXCLUSIVEMENT du document ou texte fourni, crée un test objectif interactif en français de ${count} question${count > 1 ? 's' : ''} pour des élèves qui répondent en cliquant.`
    : `À partir du prompt / sujet pédagogique fourni par le formateur, crée un test objectif interactif en français de ${count} question${count > 1 ? 's' : ''} pour des élèves qui répondent en cliquant.`;

  const promptText = [
    `Tu es un assistant pédagogique expert. ${sourceDirective}`,
    formatInstruction,
    difficultyLabel,
    customInstructions ? `Consigne spécifique du formateur : ${customInstructions}` : '',
    `Règles strictes :`,
    hasDocumentSource
      ? `- Chaque question doit être autonome, claire, sans ambiguïté et directement vérifiable à partir du contenu du document.`
      : `- Chaque question doit être autonome, factuellement exacte, claire, sans ambiguïté et directement en lien avec le sujet demandé.`,
    `- Les distracteurs (mauvaises réponses) doivent être plausibles et pédagogiques.`,
    `- Indique toujours les indices corrects (0-based) dans correctIndices.`,
    `- Fournis une explication courte et utile (1 à 2 phrases) dans explanation pour la correction.`,
    `- Propose un titre concis et clair pour ce test.`,
  ]
    .filter(Boolean)
    .join('\n');

  parts.push({ text: promptText });

  const schema = {
    type: Type.OBJECT,
    properties: {
      title: {
        type: Type.STRING,
        description: 'Titre court et clair du test basé sur le document.',
      },
      questions: {
        type: Type.ARRAY,
        description: 'Liste des questions objectives cliquables.',
        items: {
          type: Type.OBJECT,
          properties: {
            type: {
              type: Type.STRING,
              description:
                'Uniquement l’une de ces valeurs : "qcm", "true_false", "multiple_select", "fill_click".',
            },
            prompt: {
              type: Type.STRING,
              description:
                'L’énoncé de la question (utiliser [___] pour un trou si type="fill_click").',
            },
            options: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description:
                'Propositions cliquables (["Vrai", "Faux"] pour true_false, 4 choix pour les autres).',
            },
            correctIndices: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
              description: 'Indices (à partir de 0) des bonnes réponses dans options.',
            },
            explanation: {
              type: Type.STRING,
              description: 'Courte explication pédagogique affichée lors de la correction.',
            },
          },
          required: ['type', 'prompt', 'options', 'correctIndices', 'explanation'],
        },
      },
    },
    required: ['title', 'questions'],
  };

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction:
            'Tu conçois des QCM et tests objectifs rigoureux en français à partir de documents ou de consignes pédagogiques. Réponds uniquement au format JSON demandé.',
          responseMimeType: 'application/json',
          responseSchema: schema,
        },
      });

      const jsonStr = (response.text ?? '{}').trim();
      const parsed = JSON.parse(jsonStr);
      const fallbackTitle = fileName
        ? `Test · ${fileName.replace(/\.[^.]+$/, '').slice(0, 50)}`
        : hasPromptSource
          ? `Test · ${topicPrompt.slice(0, 48)}${topicPrompt.length > 48 ? '…' : ''}`
          : 'Test objectif interactif';

      return sanitizeGeneratedQuiz(parsed, fallbackTitle);
    } catch (err) {
      lastError = err;
      const errMsg = err instanceof Error ? err.message : String(err);
      const isTransient =
        errMsg.includes('429') ||
        errMsg.includes('503') ||
        errMsg.includes('RESOURCE_EXHAUSTED') ||
        errMsg.includes('UNAVAILABLE');
      if (isTransient && attempt < 2) {
        await sleep(800 * Math.pow(2, attempt));
        continue;
      }
      break;
    }
  }

  const msg = lastError instanceof Error ? lastError.message : 'Erreur lors de la génération.';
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
