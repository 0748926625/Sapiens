import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request } from 'express';
import type {
  AdminStatus,
  CourseRatingRecord,
  StudentFormationRequestRecord,
  StudentFormationStatus,
  TrainerAccessRequestRecord,
  TrainerCodeRecord,
  TrainerProfile,
  TrainerRatingSummary,
  TrainerRequestStatus,
  TrainerVideoPreview,
  TrainingAttendeeRecord,
  TrainingSessionRecord,
  TrainingSessionStatus,
  TrainingSubmissionStatus,
} from '../src/types/auth.ts';
import type {
  ClassroomGroup,
  ClassroomMessage,
  ClassroomParticipant,
  StudentSubmission,
} from '../src/types/classroom.ts';
import { isCloudflareTurnConfigured } from './turnService.ts';

interface StoredAdminCredential {
  salt: string;
  hash: string;
  updatedAt: number;
  isDefault?: boolean;
}

interface StoredTrainerCode extends TrainerCodeRecord {
  salt: string;
  hash: string;
}

interface StoredTrainerRequest extends TrainerAccessRequestRecord {
  salt: string;
  hash: string;
  passwordHint: string;
  trackingTokenHash: string;
}

interface StoredCourseRating extends CourseRatingRecord {
  participantHash: string;
}

interface StoredStudentFormationRequest extends StudentFormationRequestRecord {
  voterHashes: string[];
}

interface PersistedAuthStore {
  version: number;
  adminCred: StoredAdminCredential | null;
  trainerCodes: StoredTrainerCode[];
  trainerRequests: StoredTrainerRequest[];
  trainerProfiles: Record<string, TrainerProfile>;
  courseRatings: StoredCourseRating[];
  studentFormationRequests: StoredStudentFormationRequest[];
  trainingSessions: TrainingSessionRecord[];
}

export interface VerifiedAuthToken {
  role: 'admin' | 'trainer';
  codeId?: string;
  label?: string;
  iat: number;
  exp: number;
}

const LEGACY_TMP_STORE_PATH = path.resolve('/tmp/calcul-litteral-auth.json');
const resolveAuthStorePath = (): string => {
  const customDir = (process.env.AUTH_STORE_DIR || '').trim();
  const preferredDir = customDir ? path.resolve(customDir) : path.resolve(process.cwd(), '.data');
  try {
    fs.mkdirSync(preferredDir, { recursive: true, mode: 0o700 });
    const target = path.join(preferredDir, 'sapiens-auth.json');
    if (!fs.existsSync(target) && fs.existsSync(LEGACY_TMP_STORE_PATH)) {
      fs.copyFileSync(LEGACY_TMP_STORE_PATH, target);
    }
    return target;
  } catch {
    return LEGACY_TMP_STORE_PATH;
  }
};
const AUTH_STORE_PATH = resolveAuthStorePath();
const AUTH_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const TRAINER_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const AUTH_SIGNING_KEY =
  (process.env.AUTH_SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export const checkAuthRateLimit = (
  req: Request,
  maxAttempts = 20,
  windowMs = 5 * 60 * 1000,
  bucketPrefix = 'auth'
): boolean => {
  const forwarded = req.headers['x-forwarded-for'];
  const ip =
    (typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : '') ||
    req.socket.remoteAddress ||
    'unknown';
  const key = `${bucketPrefix}:${ip}`;
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxAttempts) {
    return false;
  }
  bucket.count += 1;
  return true;
};

setInterval(() => {
  const now = Date.now();
  rateBuckets.forEach((b, k) => {
    if (b.resetAt <= now) rateBuckets.delete(k);
  });
}, 10 * 60 * 1000);

const loadStore = (): PersistedAuthStore => {
  try {
    if (!fs.existsSync(AUTH_STORE_PATH)) {
      return {
        version: 1,
        adminCred: null,
        trainerCodes: [],
        trainerRequests: [],
        trainerProfiles: {},
        courseRatings: [],
        studentFormationRequests: [],
        trainingSessions: [],
      };
    }
    const raw = fs.readFileSync(AUTH_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedAuthStore>;
    const rawProfiles =
      parsed.trainerProfiles && typeof parsed.trainerProfiles === 'object'
        ? parsed.trainerProfiles
        : {};
    return {
      version: 1,
      adminCred:
        parsed.adminCred &&
        typeof parsed.adminCred.salt === 'string' &&
        typeof parsed.adminCred.hash === 'string'
          ? {
              salt: parsed.adminCred.salt,
              hash: parsed.adminCred.hash,
              updatedAt:
                typeof parsed.adminCred.updatedAt === 'number'
                  ? parsed.adminCred.updatedAt
                  : Date.now(),
              isDefault: Boolean(parsed.adminCred.isDefault),
            }
          : null,
      trainerCodes: Array.isArray(parsed.trainerCodes)
        ? parsed.trainerCodes.filter(
            (c) =>
              c &&
              typeof c.id === 'string' &&
              typeof c.salt === 'string' &&
              typeof c.hash === 'string'
          )
        : [],
      trainerRequests: Array.isArray(parsed.trainerRequests)
        ? parsed.trainerRequests.filter(
            (r) =>
              r &&
              typeof r.id === 'string' &&
              typeof r.salt === 'string' &&
              typeof r.hash === 'string' &&
              typeof r.trackingTokenHash === 'string'
          )
        : [],
      trainerProfiles: rawProfiles,
      courseRatings: Array.isArray(parsed.courseRatings)
        ? parsed.courseRatings.filter(
            (cr) =>
              cr &&
              typeof cr.id === 'string' &&
              typeof cr.roomCode === 'string' &&
              typeof cr.rating === 'number' &&
              cr.rating >= 1 &&
              cr.rating <= 5 &&
              typeof cr.participantHash === 'string'
          )
        : [],
      studentFormationRequests: Array.isArray(parsed.studentFormationRequests)
        ? parsed.studentFormationRequests.filter(
            (sfr) =>
              sfr &&
              typeof sfr.id === 'string' &&
              typeof sfr.subject === 'string' &&
              typeof sfr.lessonTitle === 'string' &&
              Array.isArray(sfr.voterHashes)
          )
        : [],
      trainingSessions: Array.isArray(parsed.trainingSessions)
        ? parsed.trainingSessions.filter(
            (ts) =>
              ts &&
              typeof ts.roomCode === 'string' &&
              typeof ts.startedAt === 'number' &&
              Array.isArray(ts.attendees)
          )
        : [],
    };
  } catch {
    return {
      version: 1,
      adminCred: null,
      trainerCodes: [],
      trainerRequests: [],
      trainerProfiles: {},
      courseRatings: [],
      studentFormationRequests: [],
      trainingSessions: [],
    };
  }
};

const store: PersistedAuthStore = loadStore();

const saveStore = () => {
  const dir = path.dirname(AUTH_STORE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const tmpPath = `${AUTH_STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, AUTH_STORE_PATH);
};

const hashSecret = (secret: string, salt?: string): { salt: string; hash: string } => {
  const useSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, useSalt, 64).toString('hex');
  return { salt: useSalt, hash: derived };
};

// Initialize default admin credential (hashed with scrypt) if none has been saved yet
if (!store.adminCred) {
  const initialAdminCode = (process.env.DEFAULT_ADMIN_PASSCODE || '').trim() || '000000';
  const { salt, hash } = hashSecret(initialAdminCode);
  store.adminCred = { salt, hash, updatedAt: Date.now(), isDefault: true };
  try {
    saveStore();
  } catch {
    // Ignore read-only filesystem error during startup; in-memory credential remains active
  }
}

const verifyScryptHash = (candidate: string, salt: string, expectedHexHash: string): boolean => {
  try {
    const derived = crypto.scryptSync(candidate, salt, 64);
    const expected = Buffer.from(expectedHexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
};

const timingSafeStringEqual = (a: string, b: string): boolean => {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
};

const getEnvAdminPasscode = (): string => (process.env.ADMIN_PASSCODE || '').trim();

export const getAdminStatus = (): AdminStatus => {
  const envPass = getEnvAdminPasscode();
  const pendingRequestsCount = store.trainerRequests.filter((r) => r.status === 'pending').length;
  const turnActive = isCloudflareTurnConfigured();
  if (envPass.length > 0) {
    return {
      configured: true,
      viaEnv: true,
      isDefaultPassword: false,
      pendingRequestsCount,
      turnActive,
    };
  }
  return {
    configured: Boolean(store.adminCred),
    viaEnv: false,
    isDefaultPassword: Boolean(store.adminCred?.isDefault),
    pendingRequestsCount,
    turnActive,
  };
};

export const verifyAdminPassword = (candidate: string): boolean => {
  if (typeof candidate !== 'string' || !candidate) return false;
  const trimmed = candidate.trim();
  if (!trimmed) return false;
  const envPass = getEnvAdminPasscode();
  if (envPass.length > 0) {
    return timingSafeStringEqual(candidate, envPass) || timingSafeStringEqual(trimmed, envPass);
  }
  if (!store.adminCred) return false;
  return (
    verifyScryptHash(candidate, store.adminCred.salt, store.adminCred.hash) ||
    (trimmed !== candidate &&
      verifyScryptHash(trimmed, store.adminCred.salt, store.adminCred.hash))
  );
};

export const claimAdminPassword = (
  password: string
): { ok: true } | { ok: false; status: number; error: string } => {
  if (getEnvAdminPasscode().length > 0 || store.adminCred) {
    return {
      ok: false,
      status: 409,
      error: 'Un mot de passe administrateur est déjà configuré.',
    };
  }
  const clean = typeof password === 'string' ? password.trim() : '';
  if (clean.length < 6 || clean.length > 128) {
    return {
      ok: false,
      status: 400,
      error: 'Le mot de passe administrateur doit contenir entre 6 et 128 caractères.',
    };
  }
  const { salt, hash } = hashSecret(clean);
  store.adminCred = { salt, hash, updatedAt: Date.now(), isDefault: false };
  saveStore();
  return { ok: true };
};

export const updateAdminPassword = (
  currentPassword: string,
  newPassword: string
): { ok: true } | { ok: false; status: number; error: string } => {
  if (getEnvAdminPasscode().length > 0) {
    return {
      ok: false,
      status: 400,
      error: 'Le mot de passe Admin est défini par la variable serveur ADMIN_PASSCODE.',
    };
  }
  if (!verifyAdminPassword(currentPassword)) {
    return { ok: false, status: 401, error: 'Mot de passe actuel incorrect.' };
  }
  const cleanNew = typeof newPassword === 'string' ? newPassword.trim() : '';
  if (cleanNew.length < 6 || cleanNew.length > 128) {
    return {
      ok: false,
      status: 400,
      error: 'Le nouveau mot de passe doit contenir entre 6 et 128 caractères.',
    };
  }
  const { salt, hash } = hashSecret(cleanNew);
  store.adminCred = { salt, hash, updatedAt: Date.now(), isDefault: false };
  saveStore();
  return { ok: true };
};

const generateReadableTrainerPassword = (): string => {
  const segment = (len: number) => {
    let out = '';
    for (let i = 0; i < len; i++) {
      out += TRAINER_CODE_CHARS[crypto.randomInt(TRAINER_CODE_CHARS.length)];
    }
    return out;
  };
  return `FORM-${segment(4)}-${segment(4)}`;
};

const buildCodeHint = (plain: string): string => {
  const clean = plain.trim();
  if (clean.length <= 4) return '••••';
  if (clean.startsWith('FORM-') && clean.length >= 14) {
    return `FORM-••••-${clean.slice(-4)}`;
  }
  return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
};

const toPublicTrainerRecord = (c: StoredTrainerCode): TrainerCodeRecord => ({
  id: c.id,
  label: c.label,
  formationTitle: c.formationTitle ?? null,
  hint: c.hint,
  active: c.active,
  createdAt: c.createdAt,
  lastUsedAt: c.lastUsedAt,
  useCount: c.useCount,
});

const toPublicTrainerRequest = (r: StoredTrainerRequest): TrainerAccessRequestRecord => ({
  id: r.id,
  name: r.name,
  contact: r.contact,
  formationTitle: r.formationTitle,
  message: r.message,
  status: r.status,
  createdAt: r.createdAt,
  reviewedAt: r.reviewedAt,
  rejectionReason: r.rejectionReason ?? null,
  trainerCodeId: r.trainerCodeId ?? null,
});

export const listTrainerCodes = (): TrainerCodeRecord[] =>
  [...store.trainerCodes]
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(toPublicTrainerRecord);

export const createTrainerCode = (
  rawLabel?: string,
  rawCustomCode?: string
): { ok: true; record: TrainerCodeRecord; plainPassword: string } | { ok: false; error: string } => {
  if (store.trainerCodes.length >= 100) {
    return { ok: false, error: 'Limite de 100 codes formateurs atteinte.' };
  }
  const cleanCustom = typeof rawCustomCode === 'string' ? rawCustomCode.trim() : '';
  if (cleanCustom && (cleanCustom.length < 6 || cleanCustom.length > 64)) {
    return {
      ok: false,
      error: 'Le mot de passe personnalisé doit contenir entre 6 et 64 caractères.',
    };
  }

  const plainPassword = cleanCustom || generateReadableTrainerPassword();
  const nextIndex = store.trainerCodes.length + 1;
  const label = (typeof rawLabel === 'string' ? rawLabel.trim() : '').slice(0, 40) || `Formateur ${nextIndex}`;
  const { salt, hash } = hashSecret(plainPassword);
  const entry: StoredTrainerCode = {
    id: crypto.randomBytes(8).toString('hex'),
    label,
    hint: buildCodeHint(plainPassword),
    salt,
    hash,
    active: true,
    createdAt: Date.now(),
    lastUsedAt: null,
    useCount: 0,
  };
  store.trainerCodes.push(entry);
  saveStore();
  return { ok: true, record: toPublicTrainerRecord(entry), plainPassword };
};

export const updateTrainerCode = (
  id: string,
  patch: { active?: boolean; label?: string }
): TrainerCodeRecord | null => {
  const entry = store.trainerCodes.find((c) => c.id === id);
  if (!entry) return null;
  if (typeof patch.active === 'boolean') {
    entry.active = patch.active;
  }
  if (typeof patch.label === 'string' && patch.label.trim()) {
    entry.label = patch.label.trim().slice(0, 40);
  }
  saveStore();
  return toPublicTrainerRecord(entry);
};

export const regenerateTrainerCode = (
  id: string
): { record: TrainerCodeRecord; plainPassword: string } | null => {
  const entry = store.trainerCodes.find((c) => c.id === id);
  if (!entry) return null;
  const plainPassword = generateReadableTrainerPassword();
  const { salt, hash } = hashSecret(plainPassword);
  entry.salt = salt;
  entry.hash = hash;
  entry.hint = buildCodeHint(plainPassword);
  entry.active = true;
  saveStore();
  return { record: toPublicTrainerRecord(entry), plainPassword };
};

export const deleteTrainerCode = (id: string): boolean => {
  const idx = store.trainerCodes.findIndex((c) => c.id === id);
  if (idx === -1) return false;
  store.trainerCodes.splice(idx, 1);
  delete store.trainerProfiles[id];
  saveStore();
  return true;
};

export const verifyTrainerPassword = (
  candidate: string
): { ok: true; record: TrainerCodeRecord } | { ok: false } => {
  const clean = typeof candidate === 'string' ? candidate.trim() : '';
  if (!clean) return { ok: false };
  if (verifyAdminPassword(clean) || verifyAdminPassword(candidate)) {
    return {
      ok: true,
      record: {
        id: 'admin-master',
        label: 'Administrateur Principal',
        formationTitle: 'Formation Administrative',
        hint: 'Admin',
        active: true,
        createdAt: Date.now(),
        lastUsedAt: Date.now(),
        useCount: 1,
      },
    };
  }
  for (const entry of store.trainerCodes) {
    if (!entry.active) continue;
    if (
      verifyScryptHash(clean, entry.salt, entry.hash) ||
      (clean.toUpperCase() !== clean && verifyScryptHash(clean.toUpperCase(), entry.salt, entry.hash))
    ) {
      entry.lastUsedAt = Date.now();
      entry.useCount += 1;
      saveStore();
      return { ok: true, record: toPublicTrainerRecord(entry) };
    }
  }
  return { ok: false };
};

const sha256Hex = (val: string): string =>
  crypto.createHash('sha256').update(val).digest('hex');

export const submitTrainerAccessRequest = (input: {
  name?: unknown;
  contact?: unknown;
  formationTitle?: unknown;
  message?: unknown;
  password?: unknown;
}):
  | { ok: true; request: TrainerAccessRequestRecord; trackingToken: string }
  | { ok: false; status: number; error: string } => {
  const name = (typeof input.name === 'string' ? input.name.trim() : '').slice(0, 50);
  const contact = (typeof input.contact === 'string' ? input.contact.trim() : '').slice(0, 100);
  const formationTitle = (
    typeof input.formationTitle === 'string' ? input.formationTitle.trim() : ''
  ).slice(0, 100);
  const message = (typeof input.message === 'string' ? input.message.trim() : '').slice(0, 300);
  const password = typeof input.password === 'string' ? input.password.trim() : '';

  if (name.length < 2) {
    return { ok: false, status: 400, error: 'Indiquez votre nom ou prénom (2 caractères min.).' };
  }
  if (formationTitle.length < 3) {
    return {
      ok: false,
      status: 400,
      error: 'Indiquez l’intitulé de la formation proposée (3 caractères min.).',
    };
  }
  if (password.length < 6 || password.length > 64) {
    return {
      ok: false,
      status: 400,
      error: 'Choisissez un mot de passe entre 6 et 64 caractères pour votre accès.',
    };
  }

  const pendingCount = store.trainerRequests.filter((r) => r.status === 'pending').length;
  if (pendingCount >= 50) {
    return {
      ok: false,
      status: 429,
      error: 'Trop de demandes sont déjà en attente de validation. Réessayez plus tard.',
    };
  }

  if (store.trainerRequests.length >= 100) {
    const resolvedIdx = store.trainerRequests.findIndex((r) => r.status !== 'pending');
    if (resolvedIdx !== -1) {
      store.trainerRequests.splice(resolvedIdx, 1);
    }
  }

  const { salt, hash } = hashSecret(password);
  const trackingToken = crypto.randomBytes(24).toString('hex');

  const entry: StoredTrainerRequest = {
    id: crypto.randomBytes(8).toString('hex'),
    name,
    contact,
    formationTitle,
    message,
    status: 'pending',
    createdAt: Date.now(),
    reviewedAt: null,
    rejectionReason: null,
    trainerCodeId: null,
    salt,
    hash,
    passwordHint: buildCodeHint(password),
    trackingTokenHash: sha256Hex(trackingToken),
  };

  store.trainerRequests.push(entry);
  saveStore();
  return { ok: true, request: toPublicTrainerRequest(entry), trackingToken };
};

export const getTrainerRequestStatus = (
  id: string,
  trackingToken: string
):
  | {
      ok: true;
      status: TrainerRequestStatus;
      formationTitle: string;
      reviewedAt: number | null;
      rejectionReason: string | null;
    }
  | { ok: false } => {
  if (!id || !trackingToken) return { ok: false };
  const entry = store.trainerRequests.find((r) => r.id === id);
  if (!entry) return { ok: false };
  if (!timingSafeStringEqual(sha256Hex(trackingToken), entry.trackingTokenHash)) {
    return { ok: false };
  }
  return {
    ok: true,
    status: entry.status,
    formationTitle: entry.formationTitle,
    reviewedAt: entry.reviewedAt,
    rejectionReason: entry.rejectionReason ?? null,
  };
};

export const listTrainerAccessRequests = (): TrainerAccessRequestRecord[] =>
  [...store.trainerRequests]
    .sort((a, b) => {
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (a.status !== 'pending' && b.status === 'pending') return 1;
      return (b.reviewedAt ?? b.createdAt) - (a.reviewedAt ?? a.createdAt);
    })
    .map(toPublicTrainerRequest);

export const approveTrainerAccessRequest = (
  id: string
):
  | { ok: true; request: TrainerAccessRequestRecord; codeRecord: TrainerCodeRecord }
  | { ok: false; status: number; error: string } => {
  const entry = store.trainerRequests.find((r) => r.id === id);
  if (!entry) {
    return { ok: false, status: 404, error: 'Demande introuvable.' };
  }
  if (entry.status !== 'pending') {
    return { ok: false, status: 409, error: 'Cette demande a déjà été traitée.' };
  }
  if (store.trainerCodes.length >= 100) {
    return { ok: false, status: 400, error: 'Limite de 100 accès formateurs atteinte.' };
  }

  const codeEntry: StoredTrainerCode = {
    id: crypto.randomBytes(8).toString('hex'),
    label: entry.name.slice(0, 40),
    formationTitle: entry.formationTitle,
    hint: entry.passwordHint,
    salt: entry.salt,
    hash: entry.hash,
    active: true,
    createdAt: Date.now(),
    lastUsedAt: null,
    useCount: 0,
  };
  store.trainerCodes.push(codeEntry);

  entry.status = 'approved';
  entry.reviewedAt = Date.now();
  entry.rejectionReason = null;
  entry.trainerCodeId = codeEntry.id;

  saveStore();
  return {
    ok: true,
    request: toPublicTrainerRequest(entry),
    codeRecord: toPublicTrainerRecord(codeEntry),
  };
};

export const rejectTrainerAccessRequest = (
  id: string,
  reason?: unknown
):
  | { ok: true; request: TrainerAccessRequestRecord }
  | { ok: false; status: number; error: string } => {
  const entry = store.trainerRequests.find((r) => r.id === id);
  if (!entry) {
    return { ok: false, status: 404, error: 'Demande introuvable.' };
  }
  if (entry.status !== 'pending') {
    return { ok: false, status: 409, error: 'Cette demande a déjà été traitée.' };
  }
  const cleanReason =
    typeof reason === 'string' ? reason.trim().slice(0, 160) : '';
  entry.status = 'rejected';
  entry.reviewedAt = Date.now();
  entry.rejectionReason = cleanReason || null;
  saveStore();
  return { ok: true, request: toPublicTrainerRequest(entry) };
};

export const deleteTrainerAccessRequest = (id: string): boolean => {
  const idx = store.trainerRequests.findIndex((r) => r.id === id);
  if (idx === -1) return false;
  store.trainerRequests.splice(idx, 1);
  saveStore();
  return true;
};

export const issueAuthToken = (
  role: 'admin' | 'trainer',
  codeId?: string,
  label?: string
): string => {
  const now = Date.now();
  const payload: VerifiedAuthToken = {
    role,
    codeId,
    label,
    iat: now,
    exp: now + AUTH_TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', AUTH_SIGNING_KEY)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
};

export const verifyAuthToken = (
  rawToken: string | undefined | null,
  requiredRole?: 'admin' | 'trainer'
): VerifiedAuthToken | null => {
  if (!rawToken || typeof rawToken !== 'string' || !rawToken.includes('.')) return null;
  const [encoded, sig] = rawToken.split('.', 2);
  if (!encoded || !sig) return null;
  const expected = crypto
    .createHmac('sha256', AUTH_SIGNING_KEY)
    .update(encoded)
    .digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as VerifiedAuthToken;
    if (!parsed || (parsed.role !== 'admin' && parsed.role !== 'trainer')) return null;
    if (typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;

    if (parsed.role === 'trainer') {
      if (!parsed.codeId) return null;
      if (!parsed.codeId.startsWith('fb-')) {
        const codeEntry = store.trainerCodes.find((c) => c.id === parsed.codeId);
        if (!codeEntry || !codeEntry.active) return null;
      }
    }

    if (requiredRole === 'admin' && parsed.role !== 'admin') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

export const extractBearerToken = (req: Request): string | null => {
  const auth = req.headers.authorization;
  if (!auth || typeof auth !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return match ? match[1].trim() : null;
};

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const SAFE_AVATAR_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_LENGTH = 480_000;

export const extractYoutubeVideoId = (rawInput: string): string | null => {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  if (YOUTUBE_ID_RE.test(trimmed)) return trimmed;

  try {
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(normalized);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');

    if (host === 'youtu.be') {
      const candidate = url.pathname.split('/').filter(Boolean)[0] || '';
      return YOUTUBE_ID_RE.test(candidate) ? candidate : null;
    }

    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const vParam = url.searchParams.get('v') || '';
      if (YOUTUBE_ID_RE.test(vParam)) return vParam;
      const parts = url.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') &&
        YOUTUBE_ID_RE.test(parts[1])
      ) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }
  return null;
};

const buildDefaultProfileFor = (trainerId: string, label?: string, formationTitle?: string | null): TrainerProfile => ({
  trainerId,
  displayName: label || 'Formateur SAPIENS',
  headline: formationTitle || 'Formateur · Cours & accompagnement en direct',
  formationTitle: formationTitle ?? null,
  subjects: [],
  bio: '',
  contactInfo: '',
  avatarDataUrl: null,
  videos: [],
  updatedAt: 0,
});

const toPublicCourseRating = (r: StoredCourseRating): CourseRatingRecord => ({
  id: r.id,
  roomCode: r.roomCode,
  courseTitle: r.courseTitle,
  teacherCodeId: r.teacherCodeId ?? null,
  teacherName: r.teacherName,
  studentName: r.studentName,
  rating: r.rating,
  comment: r.comment,
  createdAt: r.createdAt,
});

export const getRatingSummaryForTeacher = (
  trainerId: string | null | undefined
): TrainerRatingSummary => {
  const targetId = trainerId || 'admin-trainer';
  const matching = store.courseRatings
    .filter((r) => (r.teacherCodeId || 'admin-trainer') === targetId)
    .sort((a, b) => b.createdAt - a.createdAt);
  if (matching.length === 0) {
    return { average: 0, count: 0, recentRatings: [] };
  }
  const sum = matching.reduce((acc, item) => acc + item.rating, 0);
  const average = Math.round((sum / matching.length) * 10) / 10;
  return {
    average,
    count: matching.length,
    recentRatings: matching.slice(0, 15).map(toPublicCourseRating),
  };
};

export const recordCourseRating = (params: {
  roomCode: string;
  participantId: string;
  courseTitle: string;
  teacherCodeId: string | null;
  teacherName: string;
  studentName: string;
  rating: number;
  comment: string;
}): { ok: true; rating: CourseRatingRecord } | { ok: false; status: number; error: string } => {
  const cleanRoom = params.roomCode.trim().toUpperCase().slice(0, 12);
  const cleanPid = params.participantId.trim();
  if (!cleanRoom || !cleanPid) {
    return { ok: false, status: 400, error: 'Session de cours invalide pour la notation.' };
  }
  const score = Math.round(Number(params.rating));
  if (!Number.isInteger(score) || score < 1 || score > 5) {
    return { ok: false, status: 400, error: 'Veuillez choisir une note entre 1 et 5 étoiles.' };
  }

  const sanitizeText = (raw: string, maxLen: number): string =>
    raw.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);

  const courseTitle = sanitizeText(params.courseTitle || '', 80) || 'Séance de cours';
  const teacherName = sanitizeText(params.teacherName || '', 40) || 'Professeur';
  const studentName = sanitizeText(params.studentName || '', 40) || 'Élève';
  const comment = sanitizeText(params.comment || '', 350);
  const teacherCodeId =
    typeof params.teacherCodeId === 'string' && params.teacherCodeId.trim()
      ? params.teacherCodeId.trim().slice(0, 64)
      : 'admin-trainer';

  const participantHash = crypto
    .createHash('sha256')
    .update(`${cleanRoom}:${cleanPid}`)
    .digest('hex')
    .slice(0, 32);

  const existingIdx = store.courseRatings.findIndex(
    (r) => r.roomCode === cleanRoom && r.participantHash === participantHash
  );

  const entry: StoredCourseRating = {
    id:
      existingIdx >= 0
        ? store.courseRatings[existingIdx].id
        : `rate-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
    roomCode: cleanRoom,
    courseTitle,
    teacherCodeId,
    teacherName,
    studentName,
    rating: score,
    comment,
    createdAt: Date.now(),
    participantHash,
  };

  if (existingIdx >= 0) {
    store.courseRatings[existingIdx] = entry;
  } else {
    store.courseRatings.push(entry);
    if (store.courseRatings.length > 500) {
      store.courseRatings = store.courseRatings.slice(-500);
    }
  }

  attachRatingToTrainingSession(cleanRoom, cleanPid, score, comment);
  saveStore();
  return { ok: true, rating: toPublicCourseRating(entry) };
};

export const listCourseRatings = (
  teacherCodeId?: string | null,
  limit = 30
): { ratings: CourseRatingRecord[]; average: number; count: number } => {
  const safeLimit = Math.max(1, Math.min(100, Math.round(limit)));
  const filtered = teacherCodeId
    ? store.courseRatings.filter((r) => (r.teacherCodeId || 'admin-trainer') === teacherCodeId)
    : store.courseRatings;
  const sorted = [...filtered].sort((a, b) => b.createdAt - a.createdAt);
  const count = sorted.length;
  const average =
    count > 0
      ? Math.round((sorted.reduce((sum, item) => sum + item.rating, 0) / count) * 10) / 10
      : 0;
  return {
    ratings: sorted.slice(0, safeLimit).map(toPublicCourseRating),
    average,
    count,
  };
};

export const getMyTrainerProfile = (verified: VerifiedAuthToken): TrainerProfile => {
  const trainerId = verified.role === 'trainer' && verified.codeId ? verified.codeId : 'admin-trainer';
  const codeRecord =
    verified.role === 'trainer' && verified.codeId
      ? store.trainerCodes.find((c) => c.id === verified.codeId)
      : undefined;

  const existing = store.trainerProfiles[trainerId];
  const ratingSummary = getRatingSummaryForTeacher(trainerId);
  if (existing) {
    return {
      ...existing,
      formationTitle: existing.formationTitle ?? codeRecord?.formationTitle ?? null,
      ratingSummary,
    };
  }
  return {
    ...buildDefaultProfileFor(
      trainerId,
      codeRecord?.label ?? verified.label ?? 'Formateur',
      codeRecord?.formationTitle ?? null
    ),
    ratingSummary,
  };
};

export const upsertMyTrainerProfile = (
  verified: VerifiedAuthToken,
  input: Record<string, unknown>
): { ok: true; profile: TrainerProfile } | { ok: false; status: number; error: string } => {
  const trainerId = verified.role === 'trainer' && verified.codeId ? verified.codeId : 'admin-trainer';
  const isFirebaseTrainer = Boolean(
    verified.role === 'trainer' && verified.codeId?.startsWith('fb-')
  );
  const codeRecord =
    verified.role === 'trainer' && verified.codeId && !isFirebaseTrainer
      ? store.trainerCodes.find((c) => c.id === verified.codeId && c.active)
      : undefined;

  if (verified.role === 'trainer' && !isFirebaseTrainer && !codeRecord) {
    return { ok: false, status: 403, error: 'Code formateur introuvable ou désactivé.' };
  }

  const displayName =
    typeof input.displayName === 'string' ? input.displayName.trim().slice(0, 50) : '';
  if (displayName.length < 2) {
    return {
      ok: false,
      status: 400,
      error: 'Indiquez votre nom de profil (2 caractères minimum).',
    };
  }

  const headline =
    typeof input.headline === 'string' ? input.headline.trim().slice(0, 120) : '';
  const bio = typeof input.bio === 'string' ? input.bio.trim().slice(0, 800) : '';
  const contactInfo =
    typeof input.contactInfo === 'string' ? input.contactInfo.trim().slice(0, 140) : '';

  const rawSubjects = Array.isArray(input.subjects) ? input.subjects : [];
  const subjects = Array.from(
    new Set(
      rawSubjects
        .filter((s): s is string => typeof s === 'string')
        .map((s) => s.trim().slice(0, 36))
        .filter(Boolean)
    )
  ).slice(0, 6);

  let avatarDataUrl: string | null = null;
  if (typeof input.avatarDataUrl === 'string' && input.avatarDataUrl.trim()) {
    const trimmedAvatar = input.avatarDataUrl.trim();
    if (trimmedAvatar.length > MAX_AVATAR_LENGTH || !SAFE_AVATAR_RE.test(trimmedAvatar)) {
      return {
        ok: false,
        status: 400,
        error: 'Photo de profil invalide ou trop lourde (JPEG/PNG/WebP < 350 Ko).',
      };
    }
    avatarDataUrl = trimmedAvatar;
  }

  const rawVideos = Array.isArray(input.videos) ? input.videos : [];
  const videos: TrainerVideoPreview[] = [];
  const seenYtIds = new Set<string>();

  for (let i = 0; i < rawVideos.length && videos.length < 8; i++) {
    const item = rawVideos[i] as Record<string, unknown> | undefined;
    if (!item || typeof item !== 'object') continue;
    const rawUrl = typeof item.url === 'string' ? item.url.trim() : '';
    const rawId = typeof item.youtubeId === 'string' ? item.youtubeId.trim() : '';
    const ytId = extractYoutubeVideoId(rawUrl || rawId);
    if (!ytId) {
      return {
        ok: false,
        status: 400,
        error: `Lien YouTube invalide pour la vidéo #${i + 1}. Utilisez un lien youtube.com ou youtu.be valide.`,
      };
    }
    if (seenYtIds.has(ytId)) continue;
    seenYtIds.add(ytId);
    const title =
      (typeof item.title === 'string' ? item.title.trim().slice(0, 100) : '') ||
      `Aperçu de cours #${videos.length + 1}`;
    videos.push({
      id:
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 32)
          : `yt-${ytId}`,
      title,
      youtubeId: ytId,
      url: `https://www.youtube.com/watch?v=${ytId}`,
      addedAt:
        typeof item.addedAt === 'number' && Number.isFinite(item.addedAt)
          ? item.addedAt
          : Date.now(),
    });
  }

  const profile: TrainerProfile = {
    trainerId,
    displayName,
    headline,
    formationTitle: codeRecord?.formationTitle ?? store.trainerProfiles[trainerId]?.formationTitle ?? null,
    subjects,
    bio,
    contactInfo,
    avatarDataUrl,
    videos,
    updatedAt: Date.now(),
  };

  store.trainerProfiles[trainerId] = profile;
  if (codeRecord) {
    codeRecord.label = displayName.slice(0, 40);
  }
  saveStore();
  return {
    ok: true,
    profile: {
      ...profile,
      ratingSummary: getRatingSummaryForTeacher(trainerId),
    },
  };
};

export const listPublicTrainerProfiles = (): TrainerProfile[] => {
  const activeTrainerIds = new Set(store.trainerCodes.filter((c) => c.active).map((c) => c.id));
  const out: TrainerProfile[] = [];

  for (const [id, profile] of Object.entries(store.trainerProfiles)) {
    if (id !== 'admin-trainer' && !activeTrainerIds.has(id)) continue;
    const codeRec = store.trainerCodes.find((c) => c.id === id);
    out.push({
      ...profile,
      formationTitle: profile.formationTitle ?? codeRec?.formationTitle ?? null,
      ratingSummary: getRatingSummaryForTeacher(id),
    });
  }

  return out.sort((a, b) => b.updatedAt - a.updatedAt);
};

const sanitizePlainText = (raw: unknown, maxLen: number): string => {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
};

const toPublicStudentFormationRequest = (
  r: StoredStudentFormationRequest
): StudentFormationRequestRecord => ({
  id: r.id,
  studentName: r.studentName,
  subject: r.subject,
  lessonTitle: r.lessonTitle,
  level: r.level,
  details: r.details,
  status: r.status,
  supporterCount: r.supporterCount,
  trainerName: r.trainerName ?? null,
  trainerCodeId: r.trainerCodeId ?? null,
  trainerNote: r.trainerNote ?? null,
  roomCode: r.roomCode ?? null,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});

const STATUS_SORT_ORDER: Record<StudentFormationStatus, number> = {
  pending: 0,
  scheduled: 1,
  completed: 2,
};

export const listStudentFormationRequests = (): StudentFormationRequestRecord[] =>
  [...store.studentFormationRequests]
    .sort((a, b) => {
      const rankDiff = STATUS_SORT_ORDER[a.status] - STATUS_SORT_ORDER[b.status];
      if (rankDiff !== 0) return rankDiff;
      if (b.supporterCount !== a.supporterCount) return b.supporterCount - a.supporterCount;
      return b.createdAt - a.createdAt;
    })
    .map(toPublicStudentFormationRequest);

export const createStudentFormationRequest = (input: {
  studentName?: unknown;
  subject?: unknown;
  lessonTitle?: unknown;
  level?: unknown;
  details?: unknown;
  voterKey?: string;
}):
  | { ok: true; request: StudentFormationRequestRecord }
  | { ok: false; status: number; error: string } => {
  const subject = sanitizePlainText(input.subject, 50);
  const lessonTitle = sanitizePlainText(input.lessonTitle, 90);
  const rawName = sanitizePlainText(input.studentName, 40);
  const studentName = rawName.length >= 2 ? rawName : 'Un élève';
  const level = sanitizePlainText(input.level, 40);
  const details = sanitizePlainText(input.details, 400);

  if (subject.length < 2) {
    return {
      ok: false,
      status: 400,
      error: 'Indiquez la matière concernée (ex. Mathématiques, Physique…).',
    };
  }
  if (lessonTitle.length < 3) {
    return {
      ok: false,
      status: 400,
      error: 'Précisez la leçon ou le thème demandé (3 caractères min., ex. Propriété de Thalès).',
    };
  }

  if (store.studentFormationRequests.length >= 200) {
    const completedIdx = store.studentFormationRequests.findIndex((r) => r.status === 'completed');
    if (completedIdx !== -1) {
      store.studentFormationRequests.splice(completedIdx, 1);
    } else {
      store.studentFormationRequests.shift();
    }
  }

  const now = Date.now();
  const voterHash = input.voterKey ? sha256Hex(input.voterKey).slice(0, 24) : '';
  const entry: StoredStudentFormationRequest = {
    id: `sfr-${now.toString(36)}-${crypto.randomBytes(4).toString('hex')}`,
    studentName,
    subject,
    lessonTitle,
    level,
    details,
    status: 'pending',
    supporterCount: 1,
    trainerName: null,
    trainerCodeId: null,
    trainerNote: null,
    roomCode: null,
    createdAt: now,
    updatedAt: now,
    voterHashes: voterHash ? [voterHash] : [],
  };

  store.studentFormationRequests.push(entry);
  saveStore();
  return { ok: true, request: toPublicStudentFormationRequest(entry) };
};

export const upvoteStudentFormationRequest = (
  id: string,
  voterKey: string
):
  | { ok: true; request: StudentFormationRequestRecord; alreadySupported: boolean }
  | { ok: false; status: number; error: string } => {
  const entry = store.studentFormationRequests.find((r) => r.id === id);
  if (!entry) {
    return { ok: false, status: 404, error: 'Demande de formation introuvable.' };
  }
  const voterHash = sha256Hex(voterKey || 'anon').slice(0, 24);
  if (entry.voterHashes.includes(voterHash)) {
    return {
      ok: true,
      request: toPublicStudentFormationRequest(entry),
      alreadySupported: true,
    };
  }
  if (entry.voterHashes.length < 500) {
    entry.voterHashes.push(voterHash);
  }
  entry.supporterCount += 1;
  entry.updatedAt = Date.now();
  saveStore();
  return {
    ok: true,
    request: toPublicStudentFormationRequest(entry),
    alreadySupported: false,
  };
};

export const respondToStudentFormationRequest = (
  id: string,
  verified: VerifiedAuthToken,
  input: { status?: unknown; trainerNote?: unknown; roomCode?: unknown }
):
  | { ok: true; request: StudentFormationRequestRecord }
  | { ok: false; status: number; error: string } => {
  const entry = store.studentFormationRequests.find((r) => r.id === id);
  if (!entry) {
    return { ok: false, status: 404, error: 'Demande de formation introuvable.' };
  }

  const rawStatus = typeof input.status === 'string' ? input.status.trim() : 'scheduled';
  const nextStatus: StudentFormationStatus =
    rawStatus === 'pending' || rawStatus === 'completed' ? rawStatus : 'scheduled';

  const trainerId =
    verified.role === 'trainer' && verified.codeId ? verified.codeId : 'admin-trainer';
  const codeRec =
    verified.role === 'trainer' && verified.codeId
      ? store.trainerCodes.find((c) => c.id === verified.codeId)
      : undefined;
  const profile = store.trainerProfiles[trainerId];
  const trainerName = sanitizePlainText(
    profile?.displayName || codeRec?.label || verified.label || 'Formateur',
    40
  );

  const trainerNote = sanitizePlainText(input.trainerNote, 250);
  const rawRoomCode =
    typeof input.roomCode === 'string' ? input.roomCode.trim().toUpperCase() : '';
  const validRoomCode = /^[A-Z0-9]{4}$/.test(rawRoomCode) ? rawRoomCode : null;

  entry.status = nextStatus;
  if (nextStatus === 'pending') {
    entry.trainerName = null;
    entry.trainerCodeId = null;
    entry.trainerNote = trainerNote || null;
    entry.roomCode = null;
  } else {
    entry.trainerName = trainerName || 'Formateur';
    entry.trainerCodeId = trainerId;
    entry.trainerNote = trainerNote || entry.trainerNote || null;
    if (rawRoomCode === '') {
      // Keep existing roomCode if caller did not explicitly clear or change unless specified
      if (input.roomCode === '') entry.roomCode = null;
    } else if (validRoomCode) {
      entry.roomCode = validRoomCode;
    }
  }
  entry.updatedAt = Date.now();
  saveStore();
  return { ok: true, request: toPublicStudentFormationRequest(entry) };
};

export const deleteStudentFormationRequest = (id: string): boolean => {
  const idx = store.studentFormationRequests.findIndex((r) => r.id === id);
  if (idx === -1) return false;
  store.studentFormationRequests.splice(idx, 1);
  saveStore();
  return true;
};

let trainingSaveTimer: ReturnType<typeof setTimeout> | null = null;
const scheduleTrainingSave = () => {
  if (trainingSaveTimer) return;
  trainingSaveTimer = setTimeout(() => {
    trainingSaveTimer = null;
    try {
      saveStore();
    } catch {
      // Ignore write error
    }
  }, 500);
};

const computeParticipantHash = (roomCode: string, participantId: string): string =>
  crypto
    .createHash('sha256')
    .update(`${roomCode.trim().toUpperCase()}:${participantId.trim()}`)
    .digest('hex')
    .slice(0, 32);

const attachRatingToTrainingSession = (
  roomCode: string,
  participantId: string,
  rating: number,
  comment: string
) => {
  const cleanRoom = roomCode.trim().toUpperCase();
  const candidates = store.trainingSessions
    .filter((s) => s.roomCode === cleanRoom)
    .sort((a, b) => b.startedAt - a.startedAt);
  for (const session of candidates) {
    const attendee = session.attendees.find((a) => a.participantId === participantId);
    if (attendee) {
      attendee.rating = rating;
      attendee.ratingComment = comment;
      return;
    }
  }
};

export interface UpsertTrainingSessionInput {
  roomCode: string;
  courseTitle: string;
  teacherName: string;
  teacherCodeId: string | null;
  isOpen: boolean;
  startedAt: number;
  endedAt?: number | null;
  status: TrainingSessionStatus;
  plannedDurationMin: number | null;
  groups: ClassroomGroup[];
  participants: ClassroomParticipant[];
  submissions: StudentSubmission[];
  messages: ClassroomMessage[];
}

export const upsertTrainingSessionFromRoom = (input: UpsertTrainingSessionInput): void => {
  const cleanRoom = input.roomCode.trim().toUpperCase().slice(0, 12);
  if (!cleanRoom) return;
  const now = Date.now();
  const startedAt = Number.isFinite(input.startedAt) ? input.startedAt : now;

  let existingIdx = store.trainingSessions.findIndex(
    (s) => s.roomCode === cleanRoom && Math.abs(s.startedAt - startedAt) < 5000
  );
  if (existingIdx === -1) {
    existingIdx = store.trainingSessions.findIndex(
      (s) => s.roomCode === cleanRoom && s.status === 'live'
    );
  }
  const existingSession = existingIdx >= 0 ? store.trainingSessions[existingIdx] : null;
  const prevAttendeeMap = new Map<string, TrainingAttendeeRecord>();
  if (existingSession) {
    for (const att of existingSession.attendees) {
      prevAttendeeMap.set(att.participantId, att);
    }
  }

  const groupMap = new Map<string, string>();
  for (const g of input.groups) {
    groupMap.set(g.id, g.name);
  }

  const subMap = new Map<string, StudentSubmission>();
  for (const sub of input.submissions) {
    subMap.set(sub.studentId, sub);
  }

  const msgQuestionsByStudent = new Map<string, string[]>();
  for (const m of input.messages) {
    if (m.senderRole !== 'student') continue;
    const cleanText = sanitizePlainText(m.text, 220);
    if (!cleanText) continue;
    const list = msgQuestionsByStudent.get(m.senderId) || [];
    if (!list.includes(cleanText)) {
      list.push(cleanText);
      msgQuestionsByStudent.set(m.senderId, list);
    }
  }

  const attendeesMap = new Map<string, TrainingAttendeeRecord>(prevAttendeeMap);

  for (const p of input.participants) {
    if (p.role !== 'student') continue;
    const prev = prevAttendeeMap.get(p.id);
    const joinedAt = p.joinedAt || prev?.joinedAt || startedAt;
    const endAnchor = input.status === 'completed' ? (input.endedAt ?? now) : now;
    const lastSeenAt = p.connected
      ? endAnchor
      : Math.max(
          p.lastSeenAt ?? 0,
          p.screenChangedAt ?? 0,
          prev?.lastSeenAt ?? 0,
          joinedAt
        );
    const clampedLastSeen = Math.max(joinedAt, Math.min(endAnchor, lastSeenAt));
    const durationMinutes = Math.max(
      1,
      Math.round((clampedLastSeen - joinedAt) / 60_000)
    );

    const mergedQuestions: string[] = [...(prev?.questions ?? [])];
    const handHistory = Array.isArray(p.handQuestionsHistory) ? p.handQuestionsHistory : [];
    for (const q of [...handHistory, p.handQuestion, ...(msgQuestionsByStudent.get(p.id) ?? [])]) {
      const cleanQ = sanitizePlainText(q, 220);
      if (cleanQ && !mergedQuestions.includes(cleanQ)) {
        mergedQuestions.push(cleanQ);
      }
    }

    const sub = subMap.get(p.id);
    const submissionStatus: TrainingSubmissionStatus = sub
      ? sub.status
      : prev?.submissionStatus ?? 'none';

    const pHash = computeParticipantHash(cleanRoom, p.id);
    const ratingRec = store.courseRatings.find(
      (r) => r.roomCode === cleanRoom && r.participantHash === pHash
    );

    const attendee: TrainingAttendeeRecord = {
      participantId: p.id,
      studentName: sanitizePlainText(p.name, 50) || prev?.studentName || 'Élève',
      groupName: (p.groupId ? groupMap.get(p.groupId) : null) ?? sub?.groupName ?? prev?.groupName ?? null,
      joinedAt,
      lastSeenAt: clampedLastSeen,
      durationMinutes,
      presenceConfirmed: Boolean(p.lastPresenceAckAt || prev?.presenceConfirmed),
      lastPresenceAckAt: p.lastPresenceAckAt ?? prev?.lastPresenceAckAt ?? null,
      screenAwayCount: Math.max(p.screenAwayCount ?? 0, prev?.screenAwayCount ?? 0),
      handRaisedCount: Math.max(
        p.handRaisedCount ?? (p.handRaised ? 1 : 0),
        prev?.handRaisedCount ?? 0
      ),
      questions: mergedQuestions.slice(0, 15),
      spokeInClass: Boolean(p.spokeInClass || p.micActive || prev?.spokeInClass),
      submittedCopy: Boolean(sub || prev?.submittedCopy),
      submissionStatus,
      grade: sub ? sanitizePlainText(sub.grade, 32) : prev?.grade ?? '',
      remark: sub ? sanitizePlainText(sub.remark, 500) : prev?.remark ?? '',
      rating: ratingRec ? ratingRec.rating : prev?.rating ?? null,
      ratingComment: ratingRec ? ratingRec.comment : prev?.ratingComment ?? '',
    };
    attendeesMap.set(p.id, attendee);
  }

  const record: TrainingSessionRecord = {
    roomCode: cleanRoom,
    courseTitle: sanitizePlainText(input.courseTitle, 80) || 'Calcul littéral',
    teacherName: sanitizePlainText(input.teacherName, 40) || 'Formateur',
    teacherCodeId: input.teacherCodeId ?? existingSession?.teacherCodeId ?? null,
    isOpen: Boolean(input.isOpen),
    startedAt: existingSession?.startedAt ?? startedAt,
    endedAt:
      input.status === 'completed'
        ? (input.endedAt ?? existingSession?.endedAt ?? now)
        : null,
    status: input.status,
    plannedDurationMin: input.plannedDurationMin ?? null,
    attendees: Array.from(attendeesMap.values())
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .slice(0, 100),
  };

  if (existingIdx >= 0) {
    store.trainingSessions[existingIdx] = record;
  } else {
    store.trainingSessions.push(record);
    if (store.trainingSessions.length > 200) {
      const oldestCompletedIdx = store.trainingSessions.findIndex((s) => s.status === 'completed');
      if (oldestCompletedIdx >= 0) {
        store.trainingSessions.splice(oldestCompletedIdx, 1);
      } else {
        store.trainingSessions.shift();
      }
    }
  }

  if (input.status === 'completed') {
    if (trainingSaveTimer) {
      clearTimeout(trainingSaveTimer);
      trainingSaveTimer = null;
    }
    try {
      saveStore();
    } catch {
      // Ignore write error
    }
  } else {
    scheduleTrainingSave();
  }
};

export const listTrainingSessionsForAdmin = (): TrainingSessionRecord[] =>
  [...store.trainingSessions].sort((a, b) => b.startedAt - a.startedAt);

export const listTrainingSessionsForTrainer = (
  verified: VerifiedAuthToken
): TrainingSessionRecord[] => {
  if (verified.role === 'admin') {
    return listTrainingSessionsForAdmin();
  }
  const targetId = verified.codeId || null;
  if (!targetId) return [];
  return store.trainingSessions
    .filter((s) => s.teacherCodeId === targetId)
    .sort((a, b) => b.startedAt - a.startedAt);
};

export const deleteTrainingSession = (roomCode: string, startedAt?: number): boolean => {
  const cleanRoom = roomCode.trim().toUpperCase();
  const idx = store.trainingSessions.findIndex((s) => {
    if (s.roomCode !== cleanRoom) return false;
    if (typeof startedAt === 'number' && Number.isFinite(startedAt)) {
      return Math.abs(s.startedAt - startedAt) < 5000;
    }
    return true;
  });
  if (idx === -1) return false;
  store.trainingSessions.splice(idx, 1);
  saveStore();
  return true;
};


