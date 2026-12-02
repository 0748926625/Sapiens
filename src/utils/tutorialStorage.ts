import type { GeometryDocument } from './geometryFigures';

export type TutorialBoardTheme = 'slate' | 'chalk-green' | 'light';
export type TutorialGridType = 'none' | 'grid' | 'lined' | 'axes';

export type TutorialStrokeKind =
  | 'pen'
  | 'highlighter'
  | 'circle'
  | 'rect'
  | 'arrow'
  | 'line'
  | 'dashed'
  | 'triangle'
  | 'right-angle';

export interface TutorialStroke {
  id: string;
  kind: TutorialStrokeKind;
  /** Normalized coordinates (0..100%) on the 1280x720 stage */
  points: Array<{ x: number; y: number }>;
  color: string;
  width: number;
}

export interface TutorialItem {
  id: string;
  kind: 'text' | 'latex' | 'geometry';
  content: string;
  /** Normalized top-left position (0..100%) on the 1280x720 stage */
  x: number;
  y: number;
  /** Normalized width (12..95%) */
  width: number;
  color: string;
  fontSize: number;
  geometry?: GeometryDocument;
}

export interface TutorialSlide {
  id: string;
  title: string;
  theme: TutorialBoardTheme;
  grid: TutorialGridType;
  backgroundImage?: string | null;
  strokes: TutorialStroke[];
  items: TutorialItem[];
}

export interface TutorialProject {
  id: string;
  title: string;
  author: string;
  createdAt: number;
  updatedAt: number;
  slides: TutorialSlide[];
}

const DB_NAME = 'sapiens_tutorials_db';
const DB_VERSION = 1;
const STORE_NAME = 'projects';
const LS_FALLBACK_KEY = 'sapiens_tutorials_fallback_v1';

export function createBlankSlide(
  index = 1,
  theme: TutorialBoardTheme = 'slate',
  grid: TutorialGridType = 'none'
): TutorialSlide {
  return {
    id: `sl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: `Diapo ${index}`,
    theme,
    grid,
    backgroundImage: null,
    strokes: [],
    items: [],
  };
}

export function createDefaultTutorialProject(author = 'Formateur'): TutorialProject {
  const now = Date.now();
  return {
    id: `tut-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: 'Calcul littéral — Tutoriel',
    author,
    createdAt: now,
    updatedAt: now,
    slides: [
      {
        id: `sl-init-${now.toString(36)}`,
        title: 'Introduction',
        theme: 'slate',
        grid: 'grid',
        backgroundImage: null,
        strokes: [],
        items: [
          {
            id: `it-title-${now.toString(36)}`,
            kind: 'text',
            content: 'Calcul littéral : développer et réduire',
            x: 7,
            y: 9,
            width: 82,
            color: '#F8FAFC',
            fontSize: 34,
          },
          {
            id: `it-formula-${now.toString(36)}`,
            kind: 'latex',
            content: '(a + b)^2 = a^2 + 2ab + b^2',
            x: 12,
            y: 34,
            width: 76,
            color: '#38BDF8',
            fontSize: 38,
          },
        ],
      },
    ],
  };
}

function openTutorialDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponible'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Erreur IndexedDB'));
  });
}

function readLocalStorageFallback(): TutorialProject[] {
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TutorialProject[]) : [];
  } catch {
    return [];
  }
}

function writeLocalStorageFallback(projects: TutorialProject[]) {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(projects.slice(0, 20)));
  } catch {
    // ignore quota exceeded
  }
}

export async function listTutorialProjects(): Promise<TutorialProject[]> {
  try {
    const db = await openTutorialDb();
    return await new Promise<TutorialProject[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as TutorialProject[]) : [];
        rows.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return readLocalStorageFallback().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }
}

export async function saveTutorialProject(project: TutorialProject): Promise<TutorialProject> {
  const updated: TutorialProject = {
    ...project,
    updatedAt: Date.now(),
  };
  try {
    const db = await openTutorialDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(updated);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    const existing = readLocalStorageFallback().filter((p) => p.id !== updated.id);
    writeLocalStorageFallback([updated, ...existing]);
  }
  return updated;
}

export async function deleteTutorialProject(id: string): Promise<void> {
  try {
    const db = await openTutorialDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    const existing = readLocalStorageFallback().filter((p) => p.id !== id);
    writeLocalStorageFallback(existing);
  }
}
