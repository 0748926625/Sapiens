import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';
import type { Request, Response } from 'express';
import type { WebSocket } from 'ws';
import { upsertTrainingSessionFromRoom, verifyAuthToken } from './authStore.ts';
import type {
  BoardDrawingPoint,
  BoardDrawingStroke,
  BoardExercise,
  BoardLatexBlock,
  BoardPage,
  BoardVideoState,
  BoardVisibility,
  ClassroomGroup,
  ClassroomMessage,
  ClassroomParticipant,
  ClassroomPresenceCheck,
  ClassroomRole,
  ClassroomState,
  ClassroomTimer,
  ClassServerMessage,
  CorrectionStatus,
  GroupColor,
  MessageVisibility,
  OpenClassroomSummary,
  RtcSignalPayload,
  ScreenStatus,
  StudentSubmission,
} from '../src/types/classroom.ts';

interface InternalClassroom {
  code: string;
  title: string;
  isOpen: boolean;
  scheduledStartAt: number | null;
  plannedDurationMin: number | null;
  createdAt: number;
  teacherId: string;
  teacherName: string;
  teacherCodeId: string | null;
  teacherToken: string;
  teacherPin: string;
  allowStudentRecording: boolean;
  freeMic: boolean;
  presenceCheck: ClassroomPresenceCheck | null;
  groups: ClassroomGroup[];
  exercise: BoardExercise | null;
  groupExercises: Record<string, BoardExercise>;
  privateExercises: Record<string, BoardExercise>;
  boardLatexBlocks: BoardLatexBlock[];
  boardVideo: BoardVideoState | null;
  timer: ClassroomTimer;
  participants: ClassroomParticipant[];
  submissions: StudentSubmission[];
  messages: ClassroomMessage[];
  lastActivityAt: number;
  sockets: Map<string, WebSocket>;
}

interface PendingTicket {
  roomCode: string;
  participantId: string;
  role: ClassroomRole;
  teacherToken?: string;
  expiresAt: number;
}

export interface CookieSessionPayload {
  roomCode: string;
  participantId: string;
  role: ClassroomRole;
  teacherToken?: string;
  exp: number;
}

const classrooms = new Map<string, InternalClassroom>();
const pendingTickets = new Map<string, PendingTicket>();
const classLobbySockets = new Set<WebSocket>();

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_IMAGE_DATA_URL_LENGTH = 1_400_000;
const MAX_VOICE_NOTE_CHARS = 900_000;
const MAX_VOICE_NOTES_PER_ROOM = 30;
const MAX_CLASS_PARTICIPANTS = 45;
const MAX_MESSAGES_PER_ROOM = 150;
const SAFE_IMAGE_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const SAFE_AUDIO_RE =
  /^data:audio\/(?:webm|mp4|aac|ogg|mpeg|wav)(?:;[a-z0-9=._-]+)*;base64,[A-Za-z0-9+/=]+$/i;
const COOKIE_NAME = 'calc_class_sess';
const SNAPSHOT_PATH = path.resolve('/tmp/calcul-litteral-classrooms.json');
const VIDEO_STORAGE_DIR = path.resolve('/tmp/calcul-litteral-videos');

try {
  fs.mkdirSync(VIDEO_STORAGE_DIR, { recursive: true });
} catch {
  // Ignore directory creation failure
}

export interface StoredClassroomVideo {
  roomCode: string;
  videoId: string;
  filePath: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
}

const uploadedVideos = new Map<string, StoredClassroomVideo>();

const videoMapKey = (roomCode: string, videoId: string) =>
  `${roomCode.trim().toUpperCase()}:${videoId.trim()}`;

export const cleanupClassroomVideos = (roomCode: string) => {
  const prefix = `${roomCode.trim().toUpperCase()}:`;
  for (const [k, entry] of uploadedVideos.entries()) {
    if (k.startsWith(prefix)) {
      uploadedVideos.delete(k);
      try {
        if (fs.existsSync(entry.filePath)) fs.unlinkSync(entry.filePath);
      } catch {
        // Ignore cleanup failure
      }
    }
  }
};

export const registerUploadedClassroomVideo = (
  roomCode: string,
  videoId: string,
  filePath: string,
  mimeType: string,
  sizeBytes: number
): StoredClassroomVideo => {
  const cleanCode = roomCode.trim().toUpperCase();
  // Remove previous uploaded videos in this room to keep disk usage bounded
  cleanupClassroomVideos(cleanCode);
  const rec: StoredClassroomVideo = {
    roomCode: cleanCode,
    videoId,
    filePath,
    mimeType,
    sizeBytes,
    createdAt: Date.now(),
  };
  uploadedVideos.set(videoMapKey(cleanCode, videoId), rec);
  return rec;
};

export const getUploadedClassroomVideo = (
  roomCode: string,
  videoId: string
): StoredClassroomVideo | null => {
  if (!roomCode || !videoId) return null;
  const entry = uploadedVideos.get(videoMapKey(roomCode, videoId));
  if (!entry) return null;
  if (!fs.existsSync(entry.filePath)) {
    uploadedVideos.delete(videoMapKey(roomCode, videoId));
    return null;
  }
  return entry;
};

export const getVideoStorageDir = (): string => VIDEO_STORAGE_DIR;

export const isAuthorizedTeacherMediaRequest = (
  req: Request,
  roomCode: string
): boolean => {
  const cleanCode = roomCode.trim().toUpperCase();
  const room = classrooms.get(cleanCode);
  if (!room) return false;
  const headerToken = req.headers['x-teacher-media-token'];
  if (typeof headerToken === 'string' && safeTokenEqual(headerToken.trim(), room.teacherToken)) {
    return true;
  }
  const session = extractVerifiedSessionFromReq(req);
  if (
    session &&
    session.role === 'teacher' &&
    session.roomCode === cleanCode &&
    safeTokenEqual(session.teacherToken, room.teacherToken)
  ) {
    return true;
  }
  return false;
};

export const isVideoStreamAuthorizedForRequest = (
  req: Request,
  roomCode: string
): boolean => {
  const cleanCode = roomCode.trim().toUpperCase();
  const room = classrooms.get(cleanCode);
  if (!room) return false;
  const headerToken = req.headers['x-teacher-media-token'];
  if (typeof headerToken === 'string' && safeTokenEqual(headerToken.trim(), room.teacherToken)) {
    return true;
  }
  const session = extractVerifiedSessionFromReq(req);
  if (session && session.roomCode === cleanCode) return true;
  const pid = typeof req.query?.pid === 'string' ? req.query.pid.trim() : '';
  if (pid && room.participants.some((p) => p.id === pid)) {
    return true;
  }
  return false;
};

const extractYoutubeIdFromUrl = (rawUrl: string): string | null => {
  const trimmed = rawUrl.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'm.youtube.com') {
      const vParam = parsed.searchParams.get('v') || '';
      if (/^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') && parts[1]) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
};

const isSafeExternalVideoUrl = (rawUrl: string): string | null => {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString().slice(0, 600);
  } catch {
    return null;
  }
};

const parseVoiceNotePayload = (
  rawAudio: unknown,
  rawDuration: unknown
): { ok: true; audioData?: string; audioDurationSec?: number } | { ok: false; error: string } => {
  if (rawAudio === undefined || rawAudio === null || rawAudio === '') {
    return { ok: true };
  }
  if (typeof rawAudio !== 'string') {
    return { ok: false, error: 'Format de note vocale invalide.' };
  }
  if (rawAudio.length > MAX_VOICE_NOTE_CHARS) {
    return {
      ok: false,
      error: 'Note vocale trop volumineuse (max 60 secondes).',
    };
  }
  if (!SAFE_AUDIO_RE.test(rawAudio)) {
    return { ok: false, error: 'Format audio non supporté pour la note vocale.' };
  }
  const durNum = typeof rawDuration === 'number' ? rawDuration : Number(rawDuration);
  const audioDurationSec =
    Number.isFinite(durNum) && durNum > 0 ? Math.max(1, Math.min(90, Math.round(durNum))) : 1;
  return { ok: true, audioData: rawAudio, audioDurationSec };
};

const pruneRoomVoiceNotes = (room: InternalClassroom) => {
  let audioCount = 0;
  for (let i = room.messages.length - 1; i >= 0; i -= 1) {
    const m = room.messages[i];
    if (m.audioData) {
      audioCount += 1;
      if (audioCount > MAX_VOICE_NOTES_PER_ROOM) {
        delete m.audioData;
        if (!m.text) {
          m.text = '[Note vocale expirée]';
        }
      }
    }
  }
};

const SESSION_HMAC_SECRET =
  process.env.CLASSROOM_SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const signSessionCookie = (payload: CookieSessionPayload): string => {
  const json = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_HMAC_SECRET).update(json).digest('base64url');
  return `${json}.${sig}`;
};

const verifySessionCookie = (rawToken: string | undefined): CookieSessionPayload | null => {
  if (!rawToken || !rawToken.includes('.')) return null;
  const [json, sig] = rawToken.split('.', 2);
  if (!json || !sig) return null;
  const expected = crypto
    .createHmac('sha256', SESSION_HMAC_SECRET)
    .update(json)
    .digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(json, 'base64url').toString('utf8')) as CookieSessionPayload;
    if (!parsed || typeof parsed.roomCode !== 'string' || typeof parsed.participantId !== 'string') {
      return null;
    }
    if (typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
};

export interface RatingTicketPayload {
  roomCode: string;
  participantId: string;
  studentName: string;
  courseTitle: string;
  teacherCodeId: string | null;
  teacherName: string;
  exp: number;
}

const signRatingTicket = (payload: RatingTicketPayload): string => {
  const json = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_HMAC_SECRET).update(`rate:${json}`).digest('base64url');
  return `${json}.${sig}`;
};

export const verifyRatingTicket = (rawToken: unknown): RatingTicketPayload | null => {
  if (typeof rawToken !== 'string' || !rawToken.includes('.')) return null;
  const [json, sig] = rawToken.split('.', 2);
  if (!json || !sig) return null;
  const expected = crypto
    .createHmac('sha256', SESSION_HMAC_SECRET)
    .update(`rate:${json}`)
    .digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(json, 'base64url').toString('utf8')) as RatingTicketPayload;
    if (
      !parsed ||
      typeof parsed.roomCode !== 'string' ||
      typeof parsed.participantId !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

const issueRoomRatingTicketFor = (
  room: InternalClassroom,
  participantId: string,
  studentName: string
): string =>
  signRatingTicket({
    roomCode: room.code,
    participantId,
    studentName: studentName.trim().slice(0, 40) || 'Élève',
    courseTitle: room.title || 'Séance de cours',
    teacherCodeId: room.teacherCodeId ?? null,
    teacherName: room.teacherName || 'Professeur',
    exp: Date.now() + 48 * 60 * 60 * 1000,
  });

export const parseCookiesFromHeader = (cookieHeader: string | undefined): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
};

export const extractVerifiedSessionFromReq = (
  req: IncomingMessage | Request
): CookieSessionPayload | null => {
  const cookies = parseCookiesFromHeader(req.headers.cookie);
  return verifySessionCookie(cookies[COOKIE_NAME]);
};

const CAPACITOR_ORIGINS = new Set([
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
]);

const isOriginSafe = (req: Request): boolean => {
  const origin = req.headers.origin;
  const xrw = req.headers['x-requested-with'];
  if (xrw === 'XMLHttpRequest') {
    if (!origin || CAPACITOR_ORIGINS.has(origin)) return true;
  }
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host;
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)
      ?.split(',')[0]
      .trim();
    const host = req.headers.host;
    return originHost === forwardedHost || originHost === host;
  } catch {
    return false;
  }
};

const buildCookieAttributes = (req: Request, maxAgeSec: number): string => {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    (typeof req.headers.origin === 'string' && req.headers.origin.startsWith('https://'));

  if (isHttps) {
    return `Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`;
  }
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
};

export const handleClassroomSessionGet = (req: Request, res: Response) => {
  const session = extractVerifiedSessionFromReq(req);
  if (!session) {
    res.json({ active: false });
    return;
  }
  const room = classrooms.get(session.roomCode);
  if (!room) {
    res.json({ active: false });
    return;
  }
  const participant = room.participants.find((p) => p.id === session.participantId);
  if (!participant) {
    res.json({ active: false });
    return;
  }
  if (session.role === 'teacher' && !safeTokenEqual(session.teacherToken, room.teacherToken)) {
    res.json({ active: false });
    return;
  }
  res.json({
    active: true,
    roomCode: room.code,
    title: room.title,
    participantId: participant.id,
    name: participant.name,
    role: participant.role,
  });
};

export const isVerifiedTeacherRequest = (req: Request): boolean => {
  const session = extractVerifiedSessionFromReq(req);
  if (!session || session.role !== 'teacher') return false;
  const room = classrooms.get(session.roomCode);
  if (!room) return false;
  return safeTokenEqual(session.teacherToken, room.teacherToken);
};

export const handleClassroomCookiePost = (req: Request, res: Response) => {
  if (!isOriginSafe(req)) {
    res.status(403).json({ error: 'Origine non autorisée.' });
    return;
  }
  const ticketId = typeof req.body?.ticket === 'string' ? req.body.ticket : '';
  const ticket = pendingTickets.get(ticketId);
  if (!ticket || ticket.expiresAt < Date.now()) {
    pendingTickets.delete(ticketId);
    res.status(400).json({ error: 'Ticket de session invalide ou expiré.' });
    return;
  }
  pendingTickets.delete(ticketId);

  const signed = signSessionCookie({
    roomCode: ticket.roomCode,
    participantId: ticket.participantId,
    role: ticket.role,
    teacherToken: ticket.teacherToken,
    exp: Date.now() + 12 * 60 * 60 * 1000,
  });
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${encodeURIComponent(signed)}; ${buildCookieAttributes(req, 12 * 60 * 60)}`
  );
  res.json({ ok: true });
};

export const handleClassroomLogoutPost = (req: Request, res: Response) => {
  if (!isOriginSafe(req)) {
    res.status(403).json({ error: 'Origine non autorisée.' });
    return;
  }
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; ${buildCookieAttributes(req, 0)}`);
  res.json({ ok: true });
};

let saveTimer: ReturnType<typeof setTimeout> | null = null;
const scheduleSnapshotSave = () => {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const serializable = Array.from(classrooms.values()).map((r) => ({
        code: r.code,
        title: r.title,
        isOpen: r.isOpen,
        scheduledStartAt: r.scheduledStartAt,
        plannedDurationMin: r.plannedDurationMin,
        createdAt: r.createdAt,
        teacherId: r.teacherId,
        teacherName: r.teacherName,
        teacherCodeId: r.teacherCodeId ?? null,
        teacherToken: r.teacherToken,
        teacherPin: r.teacherPin,
        allowStudentRecording: r.allowStudentRecording,
        freeMic: r.freeMic,
        presenceCheck: null,
        groups: r.groups,
        exercise: r.exercise,
        groupExercises: r.groupExercises,
        privateExercises: r.privateExercises,
        boardLatexBlocks: r.boardLatexBlocks,
        timer: r.timer,
        participants: r.participants.map((p) => ({ ...p, connected: false, micActive: false })),
        submissions: r.submissions,
        messages: r.messages,
        lastActivityAt: r.lastActivityAt,
      }));
      fs.writeFileSync(SNAPSHOT_PATH, JSON.stringify(serializable), 'utf8');
    } catch {
      // Ignore snapshot disk errors
    }
  }, 800);
};

// Restore active classrooms on startup so accidental server restarts don't kill ongoing classes
try {
  if (fs.existsSync(SNAPSHOT_PATH)) {
    const raw = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8')) as Array<
      Omit<InternalClassroom, 'sockets'>
    >;
    const cutoff = Date.now() - 12 * 60 * 60 * 1000;
    for (const item of raw) {
      const anchor = Math.max(item?.lastActivityAt ?? 0, item?.scheduledStartAt ?? 0);
      if (!item?.code || anchor < cutoff) continue;
      classrooms.set(item.code, {
        ...item,
        isOpen: Boolean(item.isOpen),
        scheduledStartAt:
          typeof item.scheduledStartAt === 'number' && Number.isFinite(item.scheduledStartAt)
            ? item.scheduledStartAt
            : null,
        plannedDurationMin:
          typeof item.plannedDurationMin === 'number' && Number.isFinite(item.plannedDurationMin)
            ? item.plannedDurationMin
            : null,
        createdAt: item.createdAt ?? item.lastActivityAt ?? Date.now(),
        teacherCodeId: item.teacherCodeId ?? null,
        allowStudentRecording: item.allowStudentRecording !== false,
        freeMic: Boolean(item.freeMic),
        presenceCheck: null,
        groups: Array.isArray(item.groups) ? item.groups : [],
        groupExercises: item.groupExercises ?? {},
        privateExercises: item.privateExercises ?? {},
        boardLatexBlocks: Array.isArray((item as { boardLatexBlocks?: unknown }).boardLatexBlocks)
          ? ((item as { boardLatexBlocks: unknown[] }).boardLatexBlocks
              .filter(
                (b): b is BoardLatexBlock =>
                  Boolean(b) &&
                  typeof b === 'object' &&
                  typeof (b as BoardLatexBlock).id === 'string' &&
                  typeof (b as BoardLatexBlock).latex === 'string'
              )
              .slice(-40)
              .map((b) => ({
                id: b.id.slice(0, 64),
                latex: b.latex.slice(0, 4000),
                updatedAt: typeof b.updatedAt === 'number' ? b.updatedAt : Date.now(),
                drawings: sanitizeBoardDrawings((b as { drawings?: unknown }).drawings),
              })))
          : [],
        boardVideo:
          (item as { boardVideo?: BoardVideoState | null }).boardVideo &&
          (item as { boardVideo?: BoardVideoState | null }).boardVideo?.kind !== 'camera'
            ? (item as { boardVideo?: BoardVideoState | null }).boardVideo ?? null
            : null,
        timer: item.timer ?? {
          durationSec: 180,
          remainingSec: 180,
          running: false,
          endsAt: null,
          updatedAt: Date.now(),
        },
        sockets: new Map(),
      });
    }
  }
} catch {
  // Ignore malformed snapshot
}

const parseScheduledStartAt = (raw: unknown): number | null => {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const now = Date.now();
  // Allow from 5 min ago up to 30 days ahead
  if (raw < now - 5 * 60 * 1000 || raw > now + 30 * 24 * 60 * 60 * 1000) return null;
  return Math.round(raw);
};

const parsePlannedDurationMin = (raw: unknown): number | null => {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const rounded = Math.round(raw);
  if (rounded < 5 || rounded > 360) return null;
  return rounded;
};

const estimateBase64Bytes = (dataUrl: string): number => {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  return Math.floor(((dataUrl.length - commaIdx - 1) * 3) / 4);
};

const validateSafeImageDataUrl = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  if (raw.length === 0 || raw.length > MAX_IMAGE_DATA_URL_LENGTH) return null;
  if (!SAFE_IMAGE_RE.test(raw)) return null;
  return raw;
};

const sanitizeBoardDrawings = (raw: unknown): BoardDrawingStroke[] => {
  if (!Array.isArray(raw)) return [];
  const clampPct = (v: unknown): number => {
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isFinite(n)) return 50;
    return Math.max(0, Math.min(100, Math.round(n * 100) / 100));
  };
  const out: BoardDrawingStroke[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (!Array.isArray(obj.points) || obj.points.length === 0) continue;
    const points: BoardDrawingPoint[] = [];
    for (const pt of obj.points) {
      if (!pt || typeof pt !== 'object') continue;
      const pObj = pt as Record<string, unknown>;
      points.push({
        x: clampPct(pObj.x),
        y: clampPct(pObj.y),
      });
      if (points.length >= 400) break;
    }
    if (points.length === 0) continue;
    const color =
      typeof obj.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.color)
        ? obj.color
        : '#38BDF8';
    const rawWidth = typeof obj.width === 'number' ? obj.width : Number(obj.width);
    const width = Number.isFinite(rawWidth)
      ? Math.max(1.5, Math.min(8, Math.round(rawWidth * 10) / 10))
      : 3;
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
        : `dr-${Date.now().toString(36)}-${out.length}`;
    const kindRaw = typeof obj.kind === 'string' ? obj.kind : '';
    const kind: BoardDrawingStroke['kind'] =
      kindRaw === 'line' ||
      kindRaw === 'arrow' ||
      kindRaw === 'rect' ||
      kindRaw === 'circle' ||
      kindRaw === 'triangle'
        ? kindRaw
        : undefined;
    out.push(kind ? { id, kind, points, color, width } : { id, points, color, width });
    if (out.length >= 60) break;
  }
  return out;
};

const safeTokenEqual = (provided: unknown, expected: string): boolean => {
  if (typeof provided !== 'string' || provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
};

const sendClassMsg = (ws: WebSocket | undefined, payload: ClassServerMessage) => {
  if (!ws || ws.readyState !== 1) return;
  ws.send(JSON.stringify(payload));
};

const computeTimerSnapshot = (timer: ClassroomTimer): ClassroomTimer => {
  if (!timer.running || !timer.endsAt) return timer;
  const remainingSec = Math.max(0, Math.ceil((timer.endsAt - Date.now()) / 1000));
  if (remainingSec === 0) {
    return {
      ...timer,
      remainingSec: 0,
      running: false,
      endsAt: null,
      updatedAt: Date.now(),
    };
  }
  return {
    ...timer,
    remainingSec,
  };
};

const serializeClassRoomFor = (
  room: InternalClassroom,
  recipientId: string,
  isTeacher: boolean
): ClassroomState => {
  let totalPhotoBytes = 0;
  let totalPhotoCount = 0;
  for (const sub of room.submissions) {
    if (sub.imageData && !sub.photoDeleted) {
      totalPhotoCount += 1;
      totalPhotoBytes += sub.imageBytes;
    }
  }

  const participants = room.participants.map((p) => ({
    ...p,
    handQuestion: isTeacher || p.id === recipientId ? p.handQuestion : '',
  }));

  const submissions = isTeacher
    ? room.submissions
    : room.submissions.filter((s) => s.studentId === recipientId);

  const messages = isTeacher
    ? room.messages
    : room.messages.filter(
        (m) =>
          m.visibility === 'public' ||
          m.senderId === recipientId ||
          m.targetStudentId === recipientId
      );

  const timer = computeTimerSnapshot(room.timer);
  room.timer = timer;

  const recipient = room.participants.find((p) => p.id === recipientId);
  const recipientGroupId = recipient?.groupId ?? null;

  return {
    code: room.code,
    title: room.title,
    isOpen: room.isOpen,
    scheduledStartAt: room.scheduledStartAt ?? null,
    plannedDurationMin: room.plannedDurationMin ?? null,
    createdAt: room.createdAt,
    teacherId: room.teacherId,
    teacherName: room.teacherName,
    teacherCodeId: room.teacherCodeId ?? null,
    teacherPin: isTeacher ? room.teacherPin : undefined,
    allowStudentRecording: room.allowStudentRecording,
    freeMic: room.freeMic,
    presenceCheck: room.presenceCheck,
    groups: room.groups,
    exercise: room.exercise,
    groupExercise:
      isTeacher || !recipientGroupId ? null : room.groupExercises[recipientGroupId] ?? null,
    groupExercises: isTeacher ? room.groupExercises : {},
    privateExercise: isTeacher ? null : room.privateExercises[recipientId] ?? null,
    privateExercises: isTeacher ? room.privateExercises : {},
    boardLatexBlocks: room.boardLatexBlocks,
    boardVideo: room.boardVideo,
    timer,
    participants,
    submissions,
    messages,
    totalPhotoBytes,
    totalPhotoCount,
  };
};

const syncRoomToTrainingHistory = (
  room: InternalClassroom,
  status: 'live' | 'completed' = 'live',
  endedAt?: number
) => {
  upsertTrainingSessionFromRoom({
    roomCode: room.code,
    courseTitle: room.title,
    teacherName: room.teacherName,
    teacherCodeId: room.teacherCodeId ?? null,
    isOpen: room.isOpen,
    startedAt: room.createdAt,
    endedAt: endedAt ?? null,
    status,
    plannedDurationMin: room.plannedDurationMin ?? null,
    groups: room.groups,
    participants: room.participants,
    submissions: room.submissions,
    messages: room.messages,
  });
};

const broadcastClassRoom = (
  room: InternalClassroom,
  options: {
    teacherToast?: { message: string; tone?: 'info' | 'success' | 'danger' };
    classToast?: { message: string; tone?: 'info' | 'success' | 'danger' };
    groupToast?: { groupId: string; message: string; tone?: 'info' | 'success' | 'danger' };
    targetToast?: { studentId: string; message: string; tone?: 'info' | 'success' | 'danger' };
  } = {}
) => {
  scheduleSnapshotSave();
  syncRoomToTrainingHistory(room, 'live');
  room.sockets.forEach((ws, recipientId) => {
    const isTeacher = recipientId === room.teacherId;
    const recipient = room.participants.find((p) => p.id === recipientId);
    sendClassMsg(ws, {
      type: 'class:state',
      room: serializeClassRoomFor(room, recipientId, isTeacher),
    });

    if (options.classToast) {
      sendClassMsg(ws, {
        type: 'class:toast',
        message: options.classToast.message,
        tone: options.classToast.tone,
      });
    }
    if (options.teacherToast && isTeacher) {
      sendClassMsg(ws, {
        type: 'class:toast',
        message: options.teacherToast.message,
        tone: options.teacherToast.tone,
      });
    }
    if (
      options.groupToast &&
      !isTeacher &&
      recipient?.groupId === options.groupToast.groupId
    ) {
      sendClassMsg(ws, {
        type: 'class:toast',
        message: options.groupToast.message,
        tone: options.groupToast.tone,
      });
    }
    if (options.targetToast && recipientId === options.targetToast.studentId) {
      sendClassMsg(ws, {
        type: 'class:toast',
        message: options.targetToast.message,
        tone: options.targetToast.tone,
      });
    }
  });
};

const generateClassCode = (isCodeTaken: (code: string) => boolean): string => {
  for (let attempt = 0; attempt < 40; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!classrooms.has(code) && !isCodeTaken(code)) return code;
  }
  return `C${Date.now().toString().slice(-3)}`;
};

const issueClaimTicket = (
  roomCode: string,
  participantId: string,
  role: ClassroomRole,
  teacherToken?: string
): string => {
  const id = crypto.randomBytes(16).toString('hex');
  pendingTickets.set(id, {
    roomCode,
    participantId,
    role,
    teacherToken,
    expiresAt: Date.now() + 60_000,
  });
  return id;
};

export const isClassRoomCodeTaken = (code: string): boolean => classrooms.has(code);

export const isActiveClassroomParticipant = (
  roomCode: string,
  participantId: string
): boolean => {
  if (!roomCode || !participantId) return false;
  const room = classrooms.get(roomCode.trim().toUpperCase());
  if (!room) return false;
  return room.participants.some((p) => p.id === participantId.trim());
};

export const isSafeClassroomRequestOrigin = (req: Request): boolean => isOriginSafe(req);

export const getClassRoomCount = (): number => classrooms.size;

const broadcastRtcReset = (room: InternalClassroom, participantId: string) => {
  const payload: ClassServerMessage = {
    type: 'class:rtc_reset',
    participantId,
  };
  room.sockets.forEach((clientWs, pid) => {
    if (pid !== participantId && clientWs.readyState === 1) {
      sendClassMsg(clientWs, payload);
    }
  });
};

// Purge expired tickets and only very stale rooms (> 12h idle without explicit close)
setInterval(() => {
  const now = Date.now();
  pendingTickets.forEach((t, key) => {
    if (t.expiresAt < now) pendingTickets.delete(key);
  });
  const cutoff = now - 12 * 60 * 60 * 1000;
  let deleted = false;
  classrooms.forEach((room, code) => {
    const anchor = Math.max(room.lastActivityAt, room.scheduledStartAt ?? 0);
    if (anchor < cutoff) {
      syncRoomToTrainingHistory(room, 'completed', room.lastActivityAt || now);
      cleanupClassroomVideos(code);
      classrooms.delete(code);
      deleted = true;
    }
  });
  if (deleted) scheduleSnapshotSave();
}, 10 * 60 * 1000);

export interface SocketClassBinding {
  roomCode: string | null;
  participantId: string | null;
  isTeacherVerified: boolean;
  cookieSession: CookieSessionPayload | null;
}

export const getOpenClassrooms = (): OpenClassroomSummary[] => {
  const list: OpenClassroomSummary[] = [];
  classrooms.forEach((r) => {
    if (!r.isOpen) return;
    const students = r.participants.filter((p) => p.role === 'student');
    list.push({
      code: r.code,
      title: r.title,
      teacherName: r.teacherName,
      teacherCodeId: r.teacherCodeId ?? null,
      studentCount: students.length,
      connectedCount: students.filter((p) => p.connected).length,
      createdAt: r.createdAt,
      scheduledStartAt: r.scheduledStartAt ?? null,
      plannedDurationMin: r.plannedDurationMin ?? null,
    });
  });
  return list.sort((a, b) => b.createdAt - a.createdAt);
};

export const handleOpenClassroomsGet = (_req: Request, res: Response) => {
  res.json({ classrooms: getOpenClassrooms() });
};

export const registerClassLobbySocket = (ws: WebSocket) => {
  classLobbySockets.add(ws);
  sendClassMsg(ws, { type: 'class:open_list', classrooms: getOpenClassrooms() });
};

const broadcastOpenClassrooms = () => {
  const payload: ClassServerMessage = {
    type: 'class:open_list',
    classrooms: getOpenClassrooms(),
  };
  classLobbySockets.forEach((clientWs) => {
    if (clientWs.readyState === 1) {
      sendClassMsg(clientWs, payload);
    } else {
      classLobbySockets.delete(clientWs);
    }
  });
};

export const handleClassDisconnect = (ws: WebSocket, binding: SocketClassBinding) => {
  classLobbySockets.delete(ws);
  if (!binding.roomCode || !binding.participantId) return;
  const room = classrooms.get(binding.roomCode);
  if (!room) return;
  if (room.sockets.get(binding.participantId) === ws) {
    room.sockets.delete(binding.participantId);
    const participant = room.participants.find((p) => p.id === binding.participantId);
    if (participant) {
      participant.connected = false;
      participant.micActive = false;
      participant.lastSeenAt = Date.now();
      if (binding.participantId === room.teacherId && room.boardVideo?.kind === 'camera') {
        room.boardVideo = null;
      }
      // IMPORTANT: Never delete the classroom on disconnect; only explicit class:close stops it
      broadcastClassRoom(room);
      if (room.isOpen) broadcastOpenClassrooms();
    }
  }
};

export const handleClassroomMessage = (
  ws: WebSocket,
  msg: Record<string, unknown>,
  binding: SocketClassBinding,
  isOtherRoomCodeTaken: (code: string) => boolean
): boolean => {
  const type = typeof msg.type === 'string' ? msg.type : '';
  if (!type.startsWith('class:')) return false;

  if (type === 'class:list_open') {
    sendClassMsg(ws, { type: 'class:open_list', classrooms: getOpenClassrooms() });
    return true;
  }

  if (type === 'class:create') {
    const auth = verifyAuthToken(typeof msg.authToken === 'string' ? msg.authToken : null, 'trainer');
    if (!auth) {
      sendClassMsg(ws, {
        type: 'class:error',
        message: 'Accès formateur requis : veuillez valider votre code formateur.',
      });
      return true;
    }

    const participantId = typeof msg.participantId === 'string' ? msg.participantId.trim() : '';
    const rawName = typeof msg.name === 'string' ? msg.name.trim() : '';
    const teacherName = rawName.slice(0, 24) || 'Professeur';
    const rawTitle = typeof msg.title === 'string' ? msg.title.trim() : '';
    const title = rawTitle.slice(0, 60) || 'Classe virtuelle · Tableau & Copies';
    const isOpen = Boolean(msg.isOpen);
    const scheduledStartAt = parseScheduledStartAt(msg.scheduledStartAt);
    const plannedDurationMin = parsePlannedDurationMin(msg.plannedDurationMin);

    if (!participantId) {
      sendClassMsg(ws, { type: 'class:error', message: 'Identifiant utilisateur manquant.' });
      return true;
    }

    const code = generateClassCode(isOtherRoomCodeTaken);
    const teacherToken = crypto.randomBytes(18).toString('hex');
    const teacherPin = String(1000 + crypto.randomInt(9000));

    const teacherParticipant: ClassroomParticipant = {
      id: participantId,
      name: teacherName,
      role: 'teacher',
      groupId: null,
      connected: true,
      handRaised: false,
      handQuestion: '',
      handRaisedAt: null,
      micActive: false,
      canSpeak: true,
      joinedAt: Date.now(),
      screenStatus: 'active',
      screenChangedAt: Date.now(),
      screenAwayCount: 0,
      lastPresenceAckAt: null,
    };

    const room: InternalClassroom = {
      code,
      title,
      isOpen,
      scheduledStartAt,
      plannedDurationMin,
      createdAt: Date.now(),
      teacherId: participantId,
      teacherName,
      teacherCodeId: auth.codeId || (auth.role === 'admin' ? 'admin-trainer' : null),
      teacherToken,
      teacherPin,
      allowStudentRecording: true,
      freeMic: false,
      presenceCheck: null,
      groups: [],
      exercise: null,
      groupExercises: {},
      privateExercises: {},
      boardLatexBlocks: [],
      boardVideo: null,
      timer: {
        durationSec: 180,
        remainingSec: 180,
        running: false,
        endsAt: null,
        updatedAt: Date.now(),
      },
      participants: [teacherParticipant],
      submissions: [],
      messages: [],
      lastActivityAt: Date.now(),
      sockets: new Map([[participantId, ws]]),
    };

    classrooms.set(code, room);
    binding.roomCode = code;
    binding.participantId = participantId;
    binding.isTeacherVerified = true;

    const claimTicket = issueClaimTicket(code, participantId, 'teacher', teacherToken);
    sendClassMsg(ws, {
      type: 'class:joined',
      roomCode: code,
      participantId,
      role: 'teacher',
      claimTicket,
      teacherMediaToken: teacherToken,
    });
    broadcastClassRoom(room);
    if (room.isOpen) broadcastOpenClassrooms();
    return true;
  }

  // Resume as teacher from another browser/incognito tab using roomCode + teacherPin
  if (type === 'class:resume_teacher') {
    const auth = verifyAuthToken(typeof msg.authToken === 'string' ? msg.authToken : null, 'trainer');
    if (!auth) {
      sendClassMsg(ws, {
        type: 'class:error',
        message: 'Accès formateur requis : veuillez valider votre code formateur.',
      });
      return true;
    }

    const roomCode = typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
    const pin = typeof msg.teacherPin === 'string' ? msg.teacherPin.trim() : '';
    const rawName = typeof msg.name === 'string' ? msg.name.trim() : '';

    const room = classrooms.get(roomCode);
    if (!room) {
      sendClassMsg(ws, {
        type: 'class:error',
        message: `Aucune classe active avec le code « ${roomCode} ».`,
      });
      return true;
    }
    if (!safeTokenEqual(pin, room.teacherPin)) {
      sendClassMsg(ws, {
        type: 'class:error',
        message: 'Code PIN professeur incorrect.',
      });
      return true;
    }

    const teacher = room.participants.find((p) => p.id === room.teacherId);
    if (teacher) {
      teacher.connected = true;
      teacher.micActive = false;
      if (rawName) {
        teacher.name = rawName.slice(0, 24);
        room.teacherName = teacher.name;
      }
    }
    room.lastActivityAt = Date.now();
    room.sockets.set(room.teacherId, ws);
    binding.roomCode = roomCode;
    binding.participantId = room.teacherId;
    binding.isTeacherVerified = true;

    const claimTicket = issueClaimTicket(roomCode, room.teacherId, 'teacher', room.teacherToken);
    sendClassMsg(ws, {
      type: 'class:joined',
      roomCode,
      participantId: room.teacherId,
      role: 'teacher',
      claimTicket,
      teacherMediaToken: room.teacherToken,
    });
    broadcastRtcReset(room, room.teacherId);
    broadcastClassRoom(room);
    return true;
  }

  if (type === 'class:join' || type === 'class:rejoin') {
    const cookie = binding.cookieSession;
    const roomCode =
      (typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '') ||
      (type === 'class:rejoin' && cookie ? cookie.roomCode : '');
    const participantId =
      (typeof msg.participantId === 'string' ? msg.participantId.trim() : '') ||
      (type === 'class:rejoin' && cookie ? cookie.participantId : '');
    const rawName = typeof msg.name === 'string' ? msg.name.trim() : '';

    if (
      type === 'class:join' &&
      (rawName.length < 2 || rawName.toLowerCase() === 'élève')
    ) {
      sendClassMsg(ws, {
        type: 'class:error',
        message: 'Indique ton nom ou prénom (2 caractères minimum) pour entrer dans le cours.',
      });
      return true;
    }

    const name = rawName.slice(0, 24) || 'Élève';

    const room = classrooms.get(roomCode);
    if (!room) {
      sendClassMsg(ws, {
        type: 'class:error',
        message: `Aucune classe active avec le code « ${roomCode} ».`,
      });
      return true;
    }
    if (!participantId) {
      sendClassMsg(ws, { type: 'class:error', message: 'Identifiant manquant.' });
      return true;
    }

    room.lastActivityAt = Date.now();
    const effectiveId =
      type === 'class:rejoin' &&
      cookie &&
      cookie.roomCode === roomCode &&
      cookie.role === 'teacher' &&
      cookie.teacherToken &&
      safeTokenEqual(cookie.teacherToken, room.teacherToken)
        ? room.teacherId
        : participantId;

    const existing = room.participants.find((p) => p.id === effectiveId);

    if (existing) {
      const wantsTeacher = existing.role === 'teacher';
      const cookieMatchesTeacher =
        Boolean(cookie?.teacherToken) &&
        cookie?.roomCode === roomCode &&
        safeTokenEqual(cookie?.teacherToken, room.teacherToken);

      if (wantsTeacher && !cookieMatchesTeacher) {
        sendClassMsg(ws, {
          type: 'class:error',
          message:
            'Utilise « Reprendre ma classe (PIN) » avec ton code PIN professeur pour te reconnecter.',
        });
        return true;
      }

      existing.connected = true;
      existing.micActive = false;
      existing.screenStatus = 'active';
      existing.screenChangedAt = Date.now();
      if (rawName) {
        existing.name = name;
        if (wantsTeacher) room.teacherName = name;
      }
      room.sockets.set(effectiveId, ws);
      binding.roomCode = roomCode;
      binding.participantId = effectiveId;
      binding.isTeacherVerified = wantsTeacher;

      sendClassMsg(ws, {
        type: 'class:joined',
        roomCode,
        participantId: effectiveId,
        role: existing.role,
        ...(wantsTeacher ? { teacherMediaToken: room.teacherToken } : {}),
        ...(existing.role === 'student'
          ? {
              ratingTicket: issueRoomRatingTicketFor(room, effectiveId, existing.name),
              courseTitle: room.title,
              teacherName: room.teacherName,
              teacherCodeId: room.teacherCodeId ?? null,
            }
          : {}),
      });
      broadcastRtcReset(room, effectiveId);
      broadcastClassRoom(room);
      return true;
    }

    if (type === 'class:rejoin') {
      sendClassMsg(ws, {
        type: 'class:error',
        message: 'Session de classe terminée ou expirée.',
      });
      return true;
    }

    if (room.participants.length >= MAX_CLASS_PARTICIPANTS) {
      sendClassMsg(ws, {
        type: 'class:error',
        message: `Cette classe a atteint la limite de ${MAX_CLASS_PARTICIPANTS} participants.`,
      });
      return true;
    }

    const newStudent: ClassroomParticipant = {
      id: participantId,
      name,
      role: 'student',
      groupId: null,
      connected: true,
      handRaised: false,
      handQuestion: '',
      handRaisedAt: null,
      micActive: false,
      canSpeak: room.freeMic,
      joinedAt: Date.now(),
      screenStatus: 'active',
      screenChangedAt: Date.now(),
      screenAwayCount: 0,
      lastPresenceAckAt: null,
    };

    room.participants.push(newStudent);
    room.sockets.set(participantId, ws);
    binding.roomCode = roomCode;
    binding.participantId = participantId;
    binding.isTeacherVerified = false;

    const claimTicket = issueClaimTicket(roomCode, participantId, 'student');
    const ratingTicket = issueRoomRatingTicketFor(room, participantId, name);
    sendClassMsg(ws, {
      type: 'class:joined',
      roomCode,
      participantId,
      role: 'student',
      claimTicket,
      ratingTicket,
      courseTitle: room.title,
      teacherName: room.teacherName,
      teacherCodeId: room.teacherCodeId ?? null,
    });
    broadcastClassRoom(room, {
      teacherToast: { message: `${name} a rejoint la classe.`, tone: 'info' },
    });
    if (room.isOpen) broadcastOpenClassrooms();
    return true;
  }

  // All remaining actions require an active bound room
  const roomCode = typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
  const room = classrooms.get(roomCode);
  if (!room || binding.roomCode !== roomCode || !binding.participantId) {
    sendClassMsg(ws, {
      type: 'class:error',
      message: 'Tu n’es pas connecté à ce salon de classe.',
    });
    return true;
  }

  const senderId = binding.participantId;
  const sender = room.participants.find((p) => p.id === senderId);
  if (!sender) return true;

  const isAuthorizedTeacher = binding.isTeacherVerified && senderId === room.teacherId;
  room.lastActivityAt = Date.now();

  if (type === 'class:close') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const wasOpen = room.isOpen;
    room.sockets.forEach((clientWs, pid) => {
      const p = room.participants.find((item) => item.id === pid);
      const isStudentClient = Boolean(p && p.role === 'student');
      sendClassMsg(clientWs, {
        type: 'class:closed',
        message: 'Le professeur a clôturé la séance de classe.',
        roomCode: room.code,
        courseTitle: room.title,
        teacherName: room.teacherName,
        teacherCodeId: room.teacherCodeId ?? null,
        ...(isStudentClient && p
          ? { ratingTicket: issueRoomRatingTicketFor(room, pid, p.name) }
          : {}),
      });
    });
    syncRoomToTrainingHistory(room, 'completed', Date.now());
    cleanupClassroomVideos(roomCode);
    classrooms.delete(roomCode);
    scheduleSnapshotSave();
    if (wasOpen) broadcastOpenClassrooms();
    binding.roomCode = null;
    binding.participantId = null;
    binding.isTeacherVerified = false;
    return true;
  }

  if (type === 'class:create_group') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    if (room.groups.length >= 12) {
      sendClassMsg(ws, {
        type: 'class:error',
        message: 'Limite de 12 sous-groupes atteinte pour cette classe.',
      });
      return true;
    }
    const rawName = typeof msg.name === 'string' ? msg.name.trim() : '';
    const name = rawName.slice(0, 32);
    if (!name) {
      sendClassMsg(ws, {
        type: 'class:error',
        message: 'Indique un nom pour le sous-groupe.',
      });
      return true;
    }
    const levelLabel =
      typeof msg.levelLabel === 'string' ? msg.levelLabel.trim().slice(0, 40) : '';
    const allowedColors: GroupColor[] = ['sky', 'emerald', 'amber', 'violet', 'rose'];
    const requestedColor = msg.color as GroupColor;
    const color: GroupColor = allowedColors.includes(requestedColor)
      ? requestedColor
      : allowedColors[room.groups.length % allowedColors.length];

    const newGroup: ClassroomGroup = {
      id: `grp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name,
      levelLabel,
      color,
      createdAt: Date.now(),
    };
    room.groups.push(newGroup);
    broadcastClassRoom(room, {
      teacherToast: { message: `Sous-groupe « ${name} » créé.`, tone: 'success' },
    });
    return true;
  }

  if (type === 'class:create_preset_groups') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const presets: Array<{ name: string; levelLabel: string; color: GroupColor }> = [
      { name: 'Groupe 1', levelLabel: 'Consolidation', color: 'amber' },
      { name: 'Groupe 2', levelLabel: 'Intermédiaire', color: 'sky' },
      { name: 'Groupe 3', levelLabel: 'Approfondissement', color: 'emerald' },
    ];
    let added = 0;
    for (const p of presets) {
      if (room.groups.length >= 12) break;
      if (room.groups.some((g) => g.name.toLowerCase() === p.name.toLowerCase())) continue;
      room.groups.push({
        id: `grp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}-${added}`,
        name: p.name,
        levelLabel: p.levelLabel,
        color: p.color,
        createdAt: Date.now(),
      });
      added += 1;
    }
    broadcastClassRoom(room, {
      teacherToast: {
        message:
          added > 0
            ? `${added} sous-groupes de niveau créés.`
            : 'Ces sous-groupes existent déjà.',
        tone: added > 0 ? 'success' : 'info',
      },
    });
    return true;
  }

  if (type === 'class:delete_group') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const groupId = typeof msg.groupId === 'string' ? msg.groupId : '';
    const idx = room.groups.findIndex((g) => g.id === groupId);
    if (idx === -1) return true;
    const removedName = room.groups[idx].name;
    room.groups.splice(idx, 1);
    delete room.groupExercises[groupId];
    for (const p of room.participants) {
      if (p.groupId === groupId) p.groupId = null;
    }
    broadcastClassRoom(room, {
      teacherToast: { message: `Sous-groupe « ${removedName} » supprimé.`, tone: 'info' },
    });
    return true;
  }

  if (type === 'class:assign_group') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const groupId =
      typeof msg.groupId === 'string' && msg.groupId.trim() ? msg.groupId.trim() : null;
    const targetGroup = groupId ? room.groups.find((g) => g.id === groupId) : null;
    if (groupId && !targetGroup) {
      sendClassMsg(ws, { type: 'class:error', message: 'Sous-groupe introuvable.' });
      return true;
    }

    const studentIds: string[] = Array.isArray(msg.studentIds)
      ? msg.studentIds.filter((id): id is string => typeof id === 'string')
      : typeof msg.studentId === 'string'
        ? [msg.studentId]
        : [];

    if (studentIds.length === 0) return true;

    let updatedCount = 0;
    let lastUpdatedStudentId: string | null = null;
    for (const sid of studentIds) {
      const student = room.participants.find((p) => p.id === sid && p.role === 'student');
      if (student) {
        student.groupId = groupId;
        updatedCount += 1;
        lastUpdatedStudentId = student.id;
      }
    }
    if (updatedCount === 0) return true;

    broadcastClassRoom(room, {
      targetToast:
        updatedCount === 1 && lastUpdatedStudentId
          ? {
              studentId: lastUpdatedStudentId,
              message: targetGroup
                ? `Tu fais maintenant partie du sous-groupe « ${targetGroup.name} »${
                    targetGroup.levelLabel ? ` (${targetGroup.levelLabel})` : ''
                  }.`
                : 'Tu as été retiré(e) du sous-groupe.',
              tone: 'info',
            }
          : undefined,
    });
    return true;
  }

  if (type === 'class:set_exercise') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const imageData = validateSafeImageDataUrl(msg.imageData);
    if (!imageData) {
      sendClassMsg(ws, {
        type: 'class:error',
        message: 'Image invalide ou trop volumineuse (formats JPEG/PNG/WebP, max 1 Mo).',
      });
      return true;
    }
    const MAX_BOARD_PAGES = 15;
    const append = Boolean(msg.append);
    const rawTitle = typeof msg.title === 'string' ? msg.title.trim() : '';
    const visibility: BoardVisibility =
      msg.visibility === 'private'
        ? 'private'
        : msg.visibility === 'group'
          ? 'group'
          : 'public';

    const buildMergedExercise = (
      existing: BoardExercise | null | undefined,
      idPrefix: string,
      extraFields: Partial<BoardExercise>
    ): { ok: true; exercise: BoardExercise; pageNumber: number; wasAppended: boolean } | { ok: false; error: string } => {
      const now = Date.now();
      const pageId = `pg-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      if (append && existing) {
        const prevPages: BoardPage[] =
          Array.isArray(existing.pages) && existing.pages.length > 0
            ? existing.pages
            : [
                {
                  id: existing.id,
                  title: existing.title,
                  imageData: existing.imageData,
                  postedAt: existing.postedAt,
                },
              ];
        if (prevPages.length >= MAX_BOARD_PAGES) {
          return {
            ok: false,
            error: `Limite de ${MAX_BOARD_PAGES} pages atteinte pour ce tableau.`,
          };
        }
        const pageNum = prevPages.length + 1;
        const pageTitle = rawTitle.slice(0, 120) || `Page ${pageNum}`;
        const nextPages: BoardPage[] = [
          ...prevPages,
          { id: pageId, title: pageTitle, imageData, postedAt: now },
        ];
        const activeIdx = nextPages.length - 1;
        return {
          ok: true,
          pageNumber: pageNum,
          wasAppended: true,
          exercise: {
            ...existing,
            ...extraFields,
            title: pageTitle,
            imageData,
            postedAt: now,
            pages: nextPages,
            activePageIndex: activeIdx,
          },
        };
      }
      const title = rawTitle.slice(0, 120) || 'Exercice au tableau';
      return {
        ok: true,
        pageNumber: 1,
        wasAppended: false,
        exercise: {
          id: `${idPrefix}-${now.toString(36)}`,
          title,
          imageData,
          postedAt: now,
          pages: [{ id: pageId, title, imageData, postedAt: now }],
          activePageIndex: 0,
          ...extraFields,
        },
      };
    };

    if (visibility === 'group') {
      const targetGroupId = typeof msg.targetGroupId === 'string' ? msg.targetGroupId : '';
      const group = room.groups.find((g) => g.id === targetGroupId);
      if (!group) {
        sendClassMsg(ws, {
          type: 'class:error',
          message: 'Sélectionne un sous-groupe pour publier cet exercice.',
        });
        return true;
      }
      const merged = buildMergedExercise(room.groupExercises[group.id], 'gex', {
        visibility: 'group',
        targetGroupId: group.id,
        targetGroupName: group.name,
      });
      if (!merged.ok) {
        sendClassMsg(ws, { type: 'class:error', message: merged.error });
        return true;
      }
      room.groupExercises[group.id] = merged.exercise;
      broadcastClassRoom(room, {
        groupToast: {
          groupId: group.id,
          message: merged.wasAppended
            ? `Page ${merged.pageNumber} ajoutée au tableau « ${group.name} » : ${merged.exercise.title}`
            : `Nouvel exercice pour ton groupe « ${group.name} » : ${merged.exercise.title}`,
          tone: 'info',
        },
        teacherToast: {
          message: merged.wasAppended
            ? `Page ${merged.pageNumber} ajoutée pour « ${group.name} ».`
            : `Exercice publié pour le sous-groupe « ${group.name} ».`,
          tone: 'success',
        },
      });
      return true;
    }

    if (visibility === 'private') {
      const targetId = typeof msg.targetStudentId === 'string' ? msg.targetStudentId : '';
      const target = room.participants.find((p) => p.id === targetId && p.role === 'student');
      if (!target) {
        sendClassMsg(ws, {
          type: 'class:error',
          message: 'Sélectionne un élève pour envoyer un tableau privé.',
        });
        return true;
      }
      const merged = buildMergedExercise(room.privateExercises[target.id], 'pex', {
        visibility: 'private',
        targetStudentId: target.id,
        targetStudentName: target.name,
      });
      if (!merged.ok) {
        sendClassMsg(ws, { type: 'class:error', message: merged.error });
        return true;
      }
      room.privateExercises[target.id] = merged.exercise;
      broadcastClassRoom(room, {
        targetToast: {
          studentId: target.id,
          message: merged.wasAppended
            ? `Page ${merged.pageNumber} ajoutée à ton tableau privé : ${merged.exercise.title}`
            : `Nouvel exercice adapté sur ton tableau privé : ${merged.exercise.title}`,
          tone: 'info',
        },
        teacherToast: {
          message: merged.wasAppended
            ? `Page ${merged.pageNumber} ajoutée pour ${target.name}.`
            : `Tableau privé envoyé à ${target.name}.`,
          tone: 'success',
        },
      });
      return true;
    }

    const merged = buildMergedExercise(room.exercise, 'ex', { visibility: 'public' });
    if (!merged.ok) {
      sendClassMsg(ws, { type: 'class:error', message: merged.error });
      return true;
    }
    room.exercise = merged.exercise;

    broadcastClassRoom(room, {
      classToast: {
        message: merged.wasAppended
          ? `Page ${merged.pageNumber} ajoutée au tableau : ${merged.exercise.title}`
          : `Nouvel exercice au tableau : ${merged.exercise.title}`,
        tone: 'info',
      },
    });
    return true;
  }

  if (type === 'class:set_board_page') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    let targetEx: BoardExercise | null | undefined = room.exercise;
    if (msg.visibility === 'group' && typeof msg.targetGroupId === 'string') {
      targetEx = room.groupExercises[msg.targetGroupId];
    } else if (msg.visibility === 'private' && typeof msg.targetStudentId === 'string') {
      targetEx = room.privateExercises[msg.targetStudentId];
    }
    if (!targetEx) return true;

    const pages: BoardPage[] =
      Array.isArray(targetEx.pages) && targetEx.pages.length > 0
        ? targetEx.pages
        : [
            {
              id: targetEx.id,
              title: targetEx.title,
              imageData: targetEx.imageData,
              postedAt: targetEx.postedAt,
            },
          ];
    if (pages.length === 0) return true;

    const requestedIdx =
      typeof msg.pageIndex === 'number' && Number.isFinite(msg.pageIndex)
        ? Math.max(0, Math.min(pages.length - 1, Math.round(msg.pageIndex)))
        : 0;
    const chosen = pages[requestedIdx];
    targetEx.pages = pages;
    targetEx.activePageIndex = requestedIdx;
    targetEx.imageData = chosen.imageData;
    targetEx.title = chosen.title;
    broadcastClassRoom(room);
    return true;
  }

  if (type === 'class:remove_board_page') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const vis =
      msg.visibility === 'group' && typeof msg.targetGroupId === 'string'
        ? 'group'
        : msg.visibility === 'private' && typeof msg.targetStudentId === 'string'
          ? 'private'
          : 'public';
    const targetGroupId = typeof msg.targetGroupId === 'string' ? msg.targetGroupId : '';
    const targetStudentId = typeof msg.targetStudentId === 'string' ? msg.targetStudentId : '';

    const targetEx =
      vis === 'group'
        ? room.groupExercises[targetGroupId]
        : vis === 'private'
          ? room.privateExercises[targetStudentId]
          : room.exercise;
    if (!targetEx) return true;

    const pages: BoardPage[] =
      Array.isArray(targetEx.pages) && targetEx.pages.length > 0
        ? [...targetEx.pages]
        : [
            {
              id: targetEx.id,
              title: targetEx.title,
              imageData: targetEx.imageData,
              postedAt: targetEx.postedAt,
            },
          ];
    const removeIdx =
      typeof msg.pageIndex === 'number' && Number.isFinite(msg.pageIndex)
        ? Math.max(0, Math.min(pages.length - 1, Math.round(msg.pageIndex)))
        : typeof msg.pageId === 'string'
          ? pages.findIndex((p) => p.id === msg.pageId)
          : -1;
    if (removeIdx < 0 || removeIdx >= pages.length) return true;

    pages.splice(removeIdx, 1);
    if (pages.length === 0) {
      if (vis === 'group') delete room.groupExercises[targetGroupId];
      else if (vis === 'private') delete room.privateExercises[targetStudentId];
      else room.exercise = null;
      broadcastClassRoom(room);
      return true;
    }

    const currentActive =
      typeof targetEx.activePageIndex === 'number' ? targetEx.activePageIndex : 0;
    const nextActive = Math.max(0, Math.min(pages.length - 1, currentActive > removeIdx ? currentActive - 1 : currentActive));
    const chosen = pages[nextActive];
    targetEx.pages = pages;
    targetEx.activePageIndex = nextActive;
    targetEx.imageData = chosen.imageData;
    targetEx.title = chosen.title;
    broadcastClassRoom(room);
    return true;
  }

  if (type === 'class:clear_exercise') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    if (msg.visibility === 'group' && typeof msg.targetGroupId === 'string') {
      delete room.groupExercises[msg.targetGroupId];
    } else if (msg.visibility === 'private' && typeof msg.targetStudentId === 'string') {
      delete room.privateExercises[msg.targetStudentId];
    } else {
      room.exercise = null;
    }
    broadcastClassRoom(room);
    return true;
  }

  if (type === 'class:timer') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const action = typeof msg.action === 'string' ? msg.action : '';
    const now = Date.now();
    const current = computeTimerSnapshot(room.timer);

    if (action === 'start') {
      const requestedDuration =
        typeof msg.durationSec === 'number' && Number.isFinite(msg.durationSec)
          ? Math.min(3600, Math.max(10, Math.round(msg.durationSec)))
          : current.remainingSec > 0
            ? current.remainingSec
            : current.durationSec;

      const baseDuration =
        typeof msg.durationSec === 'number' && Number.isFinite(msg.durationSec)
          ? requestedDuration
          : current.durationSec;

      room.timer = {
        durationSec: baseDuration,
        remainingSec: requestedDuration,
        running: true,
        endsAt: now + requestedDuration * 1000,
        updatedAt: now,
      };
      broadcastClassRoom(room, {
        classToast: {
          message: `Chrono lancé : ${Math.floor(requestedDuration / 60)} min ${String(
            requestedDuration % 60
          ).padStart(2, '0')} s`,
          tone: 'info',
        },
      });
    } else if (action === 'pause') {
      room.timer = {
        ...current,
        running: false,
        endsAt: null,
        updatedAt: now,
      };
      broadcastClassRoom(room);
    } else if (action === 'reset') {
      const nextDuration =
        typeof msg.durationSec === 'number' && Number.isFinite(msg.durationSec)
          ? Math.min(3600, Math.max(10, Math.round(msg.durationSec)))
          : current.durationSec;
      room.timer = {
        durationSec: nextDuration,
        remainingSec: nextDuration,
        running: false,
        endsAt: null,
        updatedAt: now,
      };
      broadcastClassRoom(room);
    }
    return true;
  }

  if (type === 'class:submit_answer') {
    if (sender.role !== 'student') {
      sendClassMsg(ws, { type: 'class:error', message: 'Seuls les élèves envoient une copie.' });
      return true;
    }
    const studentGroup = sender.groupId
      ? room.groups.find((g) => g.id === sender.groupId)
      : undefined;
    const activeExercise =
      room.privateExercises[sender.id] ||
      (sender.groupId ? room.groupExercises[sender.groupId] : null) ||
      room.exercise;
    const hasLatexBoard = Array.isArray(room.boardLatexBlocks) && room.boardLatexBlocks.length > 0;
    if (!activeExercise && !hasLatexBoard) {
      sendClassMsg(ws, {
        type: 'class:error',
        message: 'Attends que le professeur affiche un exercice au tableau.',
      });
      return true;
    }
    const imageData = validateSafeImageDataUrl(msg.imageData);
    if (!imageData) {
      sendClassMsg(ws, {
        type: 'class:error',
        message: 'Photo invalide ou trop volumineuse (max 1 Mo).',
      });
      return true;
    }

    const imageBytes = estimateBase64Bytes(imageData);
    const existingIdx = room.submissions.findIndex((s) => s.studentId === sender.id);
    const nextSubmission: StudentSubmission = {
      studentId: sender.id,
      studentName: sender.name,
      exerciseId: activeExercise?.id || room.boardLatexBlocks[0]?.id || 'latex-board',
      exerciseTitle: activeExercise?.title || 'Expression au tableau',
      groupId: studentGroup?.id ?? null,
      groupName: studentGroup?.name ?? null,
      imageData,
      imageBytes,
      photoDeleted: false,
      annotatedByTeacher: false,
      submittedAt: Date.now(),
      status: 'pending',
      grade: '',
      remark: '',
      correctedAt: null,
    };

    if (existingIdx >= 0) {
      room.submissions[existingIdx] = nextSubmission;
    } else {
      room.submissions.push(nextSubmission);
    }

    broadcastClassRoom(room, {
      teacherToast: { message: `${sender.name} a envoyé sa photo de copie.`, tone: 'success' },
    });
    return true;
  }

  if (type === 'class:annotate_submission') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const studentId = typeof msg.studentId === 'string' ? msg.studentId : '';
    const submission = room.submissions.find((s) => s.studentId === studentId);
    if (!submission) {
      sendClassMsg(ws, { type: 'class:error', message: 'Copie introuvable.' });
      return true;
    }
    const imageData = validateSafeImageDataUrl(msg.imageData);
    if (!imageData) {
      sendClassMsg(ws, {
        type: 'class:error',
        message: 'Annotation invalide ou trop volumineuse.',
      });
      return true;
    }
    submission.imageData = imageData;
    submission.imageBytes = estimateBase64Bytes(imageData);
    submission.photoDeleted = false;
    submission.annotatedByTeacher = true;

    broadcastClassRoom(room, {
      targetToast: {
        studentId,
        message: 'Le professeur a annoté ta copie directement sur la photo !',
        tone: 'info',
      },
    });
    return true;
  }

  if (type === 'class:grade') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const studentId = typeof msg.studentId === 'string' ? msg.studentId : '';
    const statusRaw = typeof msg.status === 'string' ? msg.status : 'pending';
    const status: CorrectionStatus =
      statusRaw === 'correct' || statusRaw === 'needs_work' ? statusRaw : 'pending';
    const grade = typeof msg.grade === 'string' ? msg.grade.trim().slice(0, 24) : '';
    const remark = typeof msg.remark === 'string' ? msg.remark.trim().slice(0, 500) : '';

    const submission = room.submissions.find((s) => s.studentId === studentId);
    if (!submission) {
      sendClassMsg(ws, { type: 'class:error', message: 'Copie introuvable pour cet élève.' });
      return true;
    }

    submission.status = status;
    submission.grade = grade;
    submission.remark = remark;
    submission.correctedAt = Date.now();

    broadcastClassRoom(room, {
      targetToast: {
        studentId,
        message:
          status === 'correct'
            ? 'Bravo ! Le professeur a validé ta copie !'
            : status === 'needs_work'
              ? 'Le professeur a ajouté une remarque sur ta copie.'
              : 'Correction mise à jour par le professeur.',
        tone: status === 'correct' ? 'success' : 'info',
      },
    });
    return true;
  }

  if (type === 'class:delete_photo') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const studentId = typeof msg.studentId === 'string' ? msg.studentId : '';
    const submission = room.submissions.find((s) => s.studentId === studentId);
    if (!submission) return true;

    submission.imageData = null;
    submission.imageBytes = 0;
    submission.photoDeleted = true;

    broadcastClassRoom(room, {
      teacherToast: {
        message: `Photo de ${submission.studentName} supprimée de la mémoire.`,
        tone: 'info',
      },
    });
    return true;
  }

  if (type === 'class:purge_photos') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const scope = msg.scope === 'corrected' ? 'corrected' : 'all';
    let removedCount = 0;

    for (const sub of room.submissions) {
      if (!sub.imageData || sub.photoDeleted) continue;
      if (scope === 'corrected' && sub.status === 'pending') continue;
      sub.imageData = null;
      sub.imageBytes = 0;
      sub.photoDeleted = true;
      removedCount += 1;
    }

    broadcastClassRoom(room, {
      teacherToast: {
        message:
          removedCount > 0
            ? `${removedCount} photo${removedCount > 1 ? 's' : ''} supprimée${removedCount > 1 ? 's' : ''} de la mémoire.`
            : 'Aucune photo à supprimer pour ce filtre.',
        tone: 'info',
      },
    });
    return true;
  }

  if (type === 'class:raise_hand') {
    if (sender.role !== 'student') return true;
    const raised = Boolean(msg.raised);
    const question =
      typeof msg.question === 'string' ? msg.question.trim().slice(0, 220) : '';

    sender.handRaised = raised;
    sender.handQuestion = raised ? question : '';
    sender.handRaisedAt = raised ? Date.now() : null;
    sender.lastSeenAt = Date.now();
    if (raised) {
      sender.handRaisedCount = (sender.handRaisedCount ?? 0) + 1;
      if (question) {
        const hist = Array.isArray(sender.handQuestionsHistory) ? sender.handQuestionsHistory : [];
        if (!hist.includes(question)) {
          sender.handQuestionsHistory = [...hist.slice(-9), question];
        }
      }
    }

    broadcastClassRoom(room, {
      teacherToast: raised
        ? {
            message: question
              ? `${sender.name} lève la main : « ${question} »`
              : `${sender.name} lève la main !`,
            tone: 'info',
          }
        : undefined,
    });
    return true;
  }

  if (type === 'class:lower_hand') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const studentId = typeof msg.studentId === 'string' ? msg.studentId : '';
    const student = room.participants.find((p) => p.id === studentId && p.role === 'student');
    if (student) {
      student.handRaised = false;
      student.handQuestion = '';
      student.handRaisedAt = null;
      broadcastClassRoom(room);
    }
    return true;
  }

  if (type === 'class:ask_question') {
    if (sender.role !== 'student') return true;
    const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 350) : '';
    const parsedVoice = parseVoiceNotePayload(msg.audioData, msg.audioDurationSec);
    if (!parsedVoice.ok) {
      sendClassMsg(ws, { type: 'class:error', message: parsedVoice.error });
      return true;
    }
    if (!text && !parsedVoice.audioData) return true;

    const visibility: MessageVisibility = msg.visibility === 'public' ? 'public' : 'private';
    const message: ClassroomMessage = {
      id: `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: sender.id,
      senderName: sender.name,
      senderRole: 'student',
      visibility,
      targetStudentId: visibility === 'private' ? room.teacherId : null,
      targetStudentName: visibility === 'private' ? room.teacherName : null,
      text,
      ...(parsedVoice.audioData
        ? {
            audioData: parsedVoice.audioData,
            audioDurationSec: parsedVoice.audioDurationSec,
          }
        : {}),
      createdAt: Date.now(),
    };

    room.messages.push(message);
    if (room.messages.length > MAX_MESSAGES_PER_ROOM) {
      room.messages = room.messages.slice(-MAX_MESSAGES_PER_ROOM);
    }
    pruneRoomVoiceNotes(room);

    broadcastClassRoom(room, {
      teacherToast: {
        message: parsedVoice.audioData
          ? `Note vocale de ${sender.name} (${visibility === 'private' ? 'privé' : 'public'}).`
          : `Question de ${sender.name} (${visibility === 'private' ? 'privé' : 'public'}).`,
        tone: 'info',
      },
    });
    return true;
  }

  if (type === 'class:reply') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 500) : '';
    const parsedVoice = parseVoiceNotePayload(msg.audioData, msg.audioDurationSec);
    if (!parsedVoice.ok) {
      sendClassMsg(ws, { type: 'class:error', message: parsedVoice.error });
      return true;
    }
    if (!text && !parsedVoice.audioData) return true;

    const visibility: MessageVisibility = msg.visibility === 'private' ? 'private' : 'public';
    let targetStudentId: string | null = null;
    let targetStudentName: string | null = null;

    if (visibility === 'private') {
      const requestedTarget = typeof msg.targetStudentId === 'string' ? msg.targetStudentId : '';
      const target = room.participants.find(
        (p) => p.id === requestedTarget && p.role === 'student'
      );
      if (!target) {
        sendClassMsg(ws, {
          type: 'class:error',
          message: 'Sélectionne un élève pour envoyer une réponse privée.',
        });
        return true;
      }
      targetStudentId = target.id;
      targetStudentName = target.name;
    } else if (typeof msg.targetStudentId === 'string' && msg.targetStudentId) {
      const target = room.participants.find(
        (p) => p.id === msg.targetStudentId && p.role === 'student'
      );
      if (target) {
        targetStudentId = target.id;
        targetStudentName = target.name;
      }
    }

    if (msg.lowerHand && targetStudentId) {
      const target = room.participants.find((p) => p.id === targetStudentId);
      if (target) {
        target.handRaised = false;
        target.handQuestion = '';
        target.handRaisedAt = null;
      }
    }

    const message: ClassroomMessage = {
      id: `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: room.teacherId,
      senderName: room.teacherName,
      senderRole: 'teacher',
      visibility,
      targetStudentId,
      targetStudentName,
      text,
      ...(parsedVoice.audioData
        ? {
            audioData: parsedVoice.audioData,
            audioDurationSec: parsedVoice.audioDurationSec,
          }
        : {}),
      createdAt: Date.now(),
    };

    room.messages.push(message);
    if (room.messages.length > MAX_MESSAGES_PER_ROOM) {
      room.messages = room.messages.slice(-MAX_MESSAGES_PER_ROOM);
    }
    pruneRoomVoiceNotes(room);

    const previewLabel = parsedVoice.audioData
      ? `Note vocale (${parsedVoice.audioDurationSec ?? 1}s)`
      : `« ${text.slice(0, 60)}${text.length > 60 ? '…' : ''} »`;

    if (visibility === 'private' && targetStudentId) {
      broadcastClassRoom(room, {
        targetToast: {
          studentId: targetStudentId,
          message: `Réponse privée du professeur : ${previewLabel}`,
          tone: 'info',
        },
      });
    } else {
      broadcastClassRoom(room, {
        classToast: {
          message: targetStudentName
            ? `Réponse publique du professeur à ${targetStudentName}`
            : parsedVoice.audioData
              ? 'Note vocale du professeur pour toute la classe'
              : 'Message du professeur à toute la classe',
          tone: 'info',
        },
      });
    }
    return true;
  }

  if (type === 'class:grant_mic') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const studentId = typeof msg.studentId === 'string' ? msg.studentId : '';
    const canSpeak = Boolean(msg.canSpeak);
    const exclusive = msg.exclusive !== false;
    const student = room.participants.find((p) => p.id === studentId && p.role === 'student');
    if (student) {
      if (canSpeak && exclusive) {
        for (const other of room.participants) {
          if (other.role === 'student' && other.id !== studentId && (other.canSpeak || other.micActive)) {
            other.canSpeak = false;
            other.micActive = false;
            const otherSocket = room.sockets.get(other.id);
            if (otherSocket) {
              sendClassMsg(otherSocket, {
                type: 'class:toast',
                message: `La parole vient de passer à ${student.name}.`,
                tone: 'info',
              });
            }
          }
        }
      }
      student.canSpeak = canSpeak;
      if (!canSpeak) student.micActive = false;
      broadcastClassRoom(room, {
        targetToast: {
          studentId,
          message: canSpeak
            ? 'Le professeur te donne la parole ! Tu peux activer ton micro.'
            : 'Le professeur a coupé ton autorisation micro.',
          tone: canSpeak ? 'success' : 'info',
        },
      });
    }
    return true;
  }

  if (type === 'class:grant_all_mics') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const canSpeak = Boolean(msg.canSpeak);
    if (!canSpeak) {
      room.freeMic = false;
    }
    for (const p of room.participants) {
      if (p.role === 'student') {
        p.canSpeak = canSpeak;
        if (!canSpeak) p.micActive = false;
      }
    }
    broadcastClassRoom(room, {
      classToast: {
        message: canSpeak
          ? 'Le professeur autorise les micros : tu peux activer le tien pour parler.'
          : 'Le professeur a coupé tous les micros élèves.',
        tone: canSpeak ? 'success' : 'info',
      },
    });
    return true;
  }

  if (type === 'class:set_free_mic') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const enabled = Boolean(msg.enabled);
    room.freeMic = enabled;
    for (const p of room.participants) {
      if (p.role === 'student') {
        p.canSpeak = enabled;
        if (!enabled) p.micActive = false;
      }
    }
    broadcastClassRoom(room, {
      classToast: {
        message: enabled
          ? 'Free Micro activé : tout le monde peut parler et s’entendre librement (appel groupé).'
          : 'Free Micro désactivé : retour au mode classe normal.',
        tone: enabled ? 'success' : 'info',
      },
    });
    return true;
  }

  if (type === 'class:upsert_board_latex') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const rawId = typeof msg.blockId === 'string' ? msg.blockId.trim() : '';
    const blockId =
      rawId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) ||
      `lx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const rawLatex = typeof msg.latex === 'string' ? msg.latex : '';
    const cleanLatex = rawLatex
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .trim()
      .slice(0, 4000);

    const idx = room.boardLatexBlocks.findIndex((b) => b.id === blockId);
    if (!cleanLatex) {
      if (idx >= 0) {
        room.boardLatexBlocks.splice(idx, 1);
        broadcastClassRoom(room);
      }
      return true;
    }

    if (idx >= 0) {
      room.boardLatexBlocks[idx] = {
        id: blockId,
        latex: cleanLatex,
        updatedAt: Date.now(),
        drawings: room.boardLatexBlocks[idx].drawings,
      };
    } else {
      room.boardLatexBlocks.push({
        id: blockId,
        latex: cleanLatex,
        updatedAt: Date.now(),
        drawings: [],
      });
      if (room.boardLatexBlocks.length > 40) {
        room.boardLatexBlocks.splice(0, room.boardLatexBlocks.length - 40);
      }
    }

    broadcastClassRoom(room);
    return true;
  }

  if (type === 'class:set_board_drawings') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const drawings = sanitizeBoardDrawings(msg.drawings);
    const targetKind = msg.targetKind === 'page' ? 'page' : 'latex';

    if (targetKind === 'latex') {
      const blockId = typeof msg.blockId === 'string' ? msg.blockId.trim() : '';
      const block = room.boardLatexBlocks.find((b) => b.id === blockId);
      if (!block) return true;
      block.drawings = drawings;
      block.updatedAt = Date.now();
      broadcastClassRoom(room);
      return true;
    }

    let targetEx: BoardExercise | null | undefined = room.exercise;
    if (msg.visibility === 'group' && typeof msg.targetGroupId === 'string') {
      targetEx = room.groupExercises[msg.targetGroupId];
    } else if (msg.visibility === 'private' && typeof msg.targetStudentId === 'string') {
      targetEx = room.privateExercises[msg.targetStudentId];
    }
    if (!targetEx) return true;

    const pages: BoardPage[] =
      Array.isArray(targetEx.pages) && targetEx.pages.length > 0
        ? targetEx.pages
        : [
            {
              id: targetEx.id,
              title: targetEx.title,
              imageData: targetEx.imageData,
              postedAt: targetEx.postedAt,
            },
          ];
    const pageIdx =
      typeof msg.pageIndex === 'number' && Number.isFinite(msg.pageIndex)
        ? Math.max(0, Math.min(pages.length - 1, Math.round(msg.pageIndex)))
        : typeof targetEx.activePageIndex === 'number'
          ? Math.max(0, Math.min(pages.length - 1, targetEx.activePageIndex))
          : 0;
    if (!pages[pageIdx]) return true;
    pages[pageIdx] = { ...pages[pageIdx], drawings };
    targetEx.pages = pages;
    broadcastClassRoom(room);
    return true;
  }

  if (type === 'class:delete_board_latex') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const blockId = typeof msg.blockId === 'string' ? msg.blockId.trim() : '';
    if (blockId === 'ALL') {
      room.boardLatexBlocks = [];
    } else if (blockId) {
      room.boardLatexBlocks = room.boardLatexBlocks.filter((b) => b.id !== blockId);
    }
    broadcastClassRoom(room);
    return true;
  }

  if (type === 'class:set_audio_state') {
    const requestedMic = Boolean(msg.micActive);
    sender.micActive = requestedMic && (isAuthorizedTeacher || sender.canSpeak);
    sender.lastSeenAt = Date.now();
    if (sender.micActive) {
      sender.spokeInClass = true;
    }
    broadcastClassRoom(room);
    return true;
  }

  if (type === 'class:presence_state') {
    if (sender.role !== 'student') return true;
    const rawStatus = typeof msg.status === 'string' ? msg.status : 'active';
    const nextStatus: ScreenStatus =
      rawStatus === 'away' || rawStatus === 'idle' ? rawStatus : 'active';
    if (sender.screenStatus === nextStatus) return true;
    const prevStatus = sender.screenStatus ?? 'active';
    sender.screenStatus = nextStatus;
    sender.screenChangedAt = Date.now();
    if (nextStatus === 'away' && prevStatus !== 'away') {
      sender.screenAwayCount = (sender.screenAwayCount ?? 0) + 1;
    }
    broadcastClassRoom(room);
    return true;
  }

  if (type === 'class:trigger_presence_check') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const now = Date.now();
    room.presenceCheck = {
      id: `chk-${now.toString(36)}`,
      startedAt: now,
      expiresAt: now + 25_000,
      confirmedIds: [],
    };
    broadcastClassRoom(room, {
      classToast: {
        message: 'Appel rapide du professeur : confirme ta présence à l’écran !',
        tone: 'info',
      },
    });
    return true;
  }

  if (type === 'class:confirm_presence_check') {
    if (sender.role !== 'student' || !room.presenceCheck) return true;
    const checkId = typeof msg.checkId === 'string' ? msg.checkId : '';
    if (checkId && checkId !== room.presenceCheck.id) return true;
    if (Date.now() <= room.presenceCheck.expiresAt + 3000) {
      if (!room.presenceCheck.confirmedIds.includes(sender.id)) {
        room.presenceCheck.confirmedIds.push(sender.id);
      }
      sender.lastPresenceAckAt = Date.now();
      sender.screenStatus = 'active';
      sender.screenChangedAt = Date.now();
      broadcastClassRoom(room);
    }
    return true;
  }

  if (type === 'class:dismiss_presence_check') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    room.presenceCheck = null;
    broadcastClassRoom(room);
    return true;
  }

  if (type === 'class:set_recording_policy') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    room.allowStudentRecording = Boolean(msg.allow);
    broadcastClassRoom(room, {
      classToast: {
        message: room.allowStudentRecording
          ? 'Le professeur autorise l’enregistrement local du cours.'
          : 'Le professeur a désactivé l’enregistrement pour les élèves.',
        tone: 'info',
      },
    });
    return true;
  }

  if (type === 'class:rtc_signal') {
    const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
    const signalRaw = msg.signal as RtcSignalPayload | undefined;
    if (!targetId || !signalRaw || typeof signalRaw !== 'object') return true;
    if (
      signalRaw.kind !== 'offer' &&
      signalRaw.kind !== 'answer' &&
      signalRaw.kind !== 'ice' &&
      signalRaw.kind !== 'request_offer'
    ) {
      return true;
    }
    if (typeof signalRaw.sdp === 'string' && signalRaw.sdp.length > 32768) return true;

    const targetSocket = room.sockets.get(targetId);
    if (!targetSocket) return true;
    sendClassMsg(targetSocket, {
      type: 'class:rtc_signal',
      fromId: sender.id,
      fromName: sender.name,
      signal: signalRaw,
    });
    return true;
  }

  if (type === 'class:audio_pcm') {
    if (!isAuthorizedTeacher && !sender.canSpeak) return true;
    const pcmBase64 = typeof msg.pcmBase64 === 'string' ? msg.pcmBase64 : '';
    if (!pcmBase64 || pcmBase64.length > 48000 || !/^[A-Za-z0-9+/=]+$/.test(pcmBase64)) {
      return true;
    }
    const rawRate = typeof msg.sampleRate === 'number' ? msg.sampleRate : Number(msg.sampleRate);
    const sampleRate =
      Number.isFinite(rawRate) && rawRate >= 8000 && rawRate <= 48000
        ? Math.round(rawRate)
        : 16000;

    const restrictToTeacher = !room.freeMic && sender.role === 'student';
    const rawTargets = Array.isArray(msg.targetIds)
      ? msg.targetIds.filter((id): id is string => typeof id === 'string')
      : null;

    const payload: ClassServerMessage = {
      type: 'class:audio_pcm',
      fromId: sender.id,
      fromName: sender.name,
      sampleRate,
      pcmBase64,
    };

    if (rawTargets) {
      for (const targetId of rawTargets) {
        if (targetId === sender.id) continue;
        if (restrictToTeacher && targetId !== room.teacherId) continue;
        const targetWs = room.sockets.get(targetId);
        if (targetWs) {
          sendClassMsg(targetWs, payload);
        }
      }
    } else {
      room.sockets.forEach((targetWs, pid) => {
        if (pid === sender.id) return;
        if (restrictToTeacher && pid !== room.teacherId) return;
        sendClassMsg(targetWs, payload);
      });
    }
    return true;
  }

  if (type === 'class:set_board_video') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const kind = typeof msg.kind === 'string' ? msg.kind : '';
    const titleRaw = typeof msg.title === 'string' ? msg.title.trim().slice(0, 120) : '';
    const now = Date.now();

    if (kind === 'camera') {
      cleanupClassroomVideos(room.code);
      const facingMode = msg.facingMode === 'environment' ? 'environment' : 'user';
      const mirrored = Boolean(msg.mirrored);
      room.boardVideo = {
        id: `cam-${now.toString(36)}`,
        kind: 'camera',
        title: titleRaw || `Caméra en direct · ${room.teacherName}`,
        playing: true,
        currentTime: 0,
        updatedAt: now,
        facingMode,
        mirrored,
      };
      broadcastClassRoom(room, {
        classToast: {
          message: `${room.teacherName} a ouvert sa caméra en direct au tableau.`,
          tone: 'info',
        },
      });
      return true;
    }

    if (kind === 'uploaded') {
      const videoId = typeof msg.videoId === 'string' ? msg.videoId.trim() : '';
      const stored = getUploadedClassroomVideo(room.code, videoId);
      if (!stored) {
        sendClassMsg(ws, {
          type: 'class:error',
          message: 'Vidéo introuvable ou expirée sur le serveur.',
        });
        return true;
      }
      room.boardVideo = {
        id: stored.videoId,
        kind: 'uploaded',
        title: titleRaw || 'Vidéo du cours',
        url: `/api/classroom/video/${encodeURIComponent(room.code)}/${encodeURIComponent(stored.videoId)}`,
        playing: Boolean(msg.playing),
        currentTime: 0,
        playbackRate: 1,
        updatedAt: now,
      };
      broadcastClassRoom(room, {
        classToast: {
          message: `Vidéo « ${room.boardVideo.title} » affichée au tableau.`,
          tone: 'success',
        },
      });
      return true;
    }

    if (kind === 'youtube' || kind === 'external') {
      const rawUrl = typeof msg.url === 'string' ? msg.url.trim() : '';
      const ytId = extractYoutubeIdFromUrl(rawUrl);
      if (ytId) {
        cleanupClassroomVideos(room.code);
        room.boardVideo = {
          id: `yt-${now.toString(36)}`,
          kind: 'youtube',
          title: titleRaw || 'Vidéo YouTube',
          youtubeId: ytId,
          url: `https://www.youtube.com/watch?v=${ytId}`,
          playing: false,
          currentTime: 0,
          updatedAt: now,
        };
        broadcastClassRoom(room, {
          classToast: {
            message: `Vidéo « ${room.boardVideo.title} » partagée au tableau.`,
            tone: 'success',
          },
        });
        return true;
      }
      const safeUrl = isSafeExternalVideoUrl(rawUrl);
      if (!safeUrl || kind === 'youtube') {
        sendClassMsg(ws, {
          type: 'class:error',
          message: 'Lien vidéo invalide. Utilise un lien YouTube ou une adresse https:// directe (.mp4, .webm).',
        });
        return true;
      }
      cleanupClassroomVideos(room.code);
      room.boardVideo = {
        id: `ext-${now.toString(36)}`,
        kind: 'external',
        title: titleRaw || 'Vidéo en ligne',
        url: safeUrl,
        playing: false,
        currentTime: 0,
        playbackRate: 1,
        updatedAt: now,
      };
      broadcastClassRoom(room, {
        classToast: {
          message: `Vidéo « ${room.boardVideo.title} » affichée au tableau.`,
          tone: 'success',
        },
      });
      return true;
    }

    return true;
  }

  if (type === 'class:control_board_video') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    if (!room.boardVideo) return true;
    const now = Date.now();
    const cur = room.boardVideo;
    const playing =
      typeof msg.playing === 'boolean' ? msg.playing : cur.playing;
    const rawTime = typeof msg.currentTime === 'number' ? msg.currentTime : Number(msg.currentTime);
    const currentTime =
      Number.isFinite(rawTime) && rawTime >= 0
        ? Math.min(86_400, Math.round(rawTime * 100) / 100)
        : cur.currentTime;
    const rawRate = typeof msg.playbackRate === 'number' ? msg.playbackRate : Number(msg.playbackRate);
    const playbackRate =
      Number.isFinite(rawRate) && rawRate >= 0.25 && rawRate <= 3
        ? Math.round(rawRate * 100) / 100
        : cur.playbackRate ?? 1;

    room.boardVideo = {
      ...cur,
      playing,
      currentTime,
      playbackRate,
      updatedAt: now,
      ...(msg.facingMode === 'environment' || msg.facingMode === 'user'
        ? { facingMode: msg.facingMode }
        : {}),
      ...(typeof msg.mirrored === 'boolean' ? { mirrored: msg.mirrored } : {}),
    };
    broadcastClassRoom(room);
    return true;
  }

  if (type === 'class:clear_board_video') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    const wasCam = room.boardVideo?.kind === 'camera';
    room.boardVideo = null;
    cleanupClassroomVideos(room.code);
    broadcastClassRoom(room, {
      classToast: wasCam
        ? { message: 'Le professeur a fermé sa caméra.', tone: 'info' }
        : undefined,
    });
    return true;
  }

  if (type === 'class:video_signal') {
    const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
    const signalRaw = msg.signal as RtcSignalPayload | undefined;
    if (!targetId || !signalRaw || typeof signalRaw !== 'object') return true;
    if (
      signalRaw.kind !== 'offer' &&
      signalRaw.kind !== 'answer' &&
      signalRaw.kind !== 'ice' &&
      signalRaw.kind !== 'request_offer'
    ) {
      return true;
    }
    if (typeof signalRaw.sdp === 'string' && signalRaw.sdp.length > 48_000) return true;
    const targetSocket = room.sockets.get(targetId);
    if (!targetSocket) return true;
    sendClassMsg(targetSocket, {
      type: 'class:video_signal',
      fromId: sender.id,
      fromName: sender.name,
      signal: signalRaw,
    });
    return true;
  }

  if (type === 'class:camera_frame') {
    if (!isAuthorizedTeacher || room.boardVideo?.kind !== 'camera') return true;
    const frameData = typeof msg.frameData === 'string' ? msg.frameData : '';
    if (
      frameData.length === 0 ||
      frameData.length > 180_000 ||
      !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(frameData)
    ) {
      return true;
    }
    const rawTargets = Array.isArray(msg.targetIds)
      ? msg.targetIds.filter((id): id is string => typeof id === 'string')
      : null;
    const payload: ClassServerMessage = {
      type: 'class:camera_frame',
      fromId: sender.id,
      frameData,
    };
    if (rawTargets) {
      for (const tid of rawTargets) {
        if (tid === sender.id) continue;
        const targetWs = room.sockets.get(tid);
        if (targetWs) sendClassMsg(targetWs, payload);
      }
    } else {
      room.sockets.forEach((targetWs, pid) => {
        if (pid === sender.id) return;
        sendClassMsg(targetWs, payload);
      });
    }
    return true;
  }

  if (type === 'class:update_schedule') {
    if (!isAuthorizedTeacher) {
      sendClassMsg(ws, { type: 'class:error', message: 'Action réservée au professeur.' });
      return true;
    }
    room.scheduledStartAt =
      msg.scheduledStartAt === null ? null : parseScheduledStartAt(msg.scheduledStartAt);
    room.plannedDurationMin =
      msg.plannedDurationMin === null ? null : parsePlannedDurationMin(msg.plannedDurationMin);
    broadcastClassRoom(room, {
      classToast: {
        message: 'Horaire et durée du cours mis à jour par le professeur.',
        tone: 'info',
      },
    });
    if (room.isOpen) broadcastOpenClassrooms();
    return true;
  }

  if (type === 'class:leave') {
    room.sockets.delete(senderId);
    sender.connected = false;
    sender.micActive = false;
    sender.lastSeenAt = Date.now();
    if (sender.role === 'student') {
      sender.handRaised = false;
    }
    if (senderId === room.teacherId && room.boardVideo?.kind === 'camera') {
      room.boardVideo = null;
    }
    binding.roomCode = null;
    binding.participantId = null;
    binding.isTeacherVerified = false;
    // IMPORTANT: Keep classroom alive! Only class:close destroys the classroom.
    broadcastClassRoom(room);
    if (room.isOpen) broadcastOpenClassrooms();
    return true;
  }

  return true;
};
