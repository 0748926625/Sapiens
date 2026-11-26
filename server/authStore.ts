import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request } from 'express';
import type {
  AdminStatus,
  TrainerAccessRequestRecord,
  TrainerCodeRecord,
  TrainerProfile,
  TrainerRequestStatus,
  TrainerVideoPreview,
} from '../src/types/auth.ts';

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

interface PersistedAuthStore {
  version: number;
  adminCred: StoredAdminCredential | null;
  trainerCodes: StoredTrainerCode[];
  trainerRequests: StoredTrainerRequest[];
  trainerProfiles: Record<string, TrainerProfile>;
}

export interface VerifiedAuthToken {
  role: 'admin' | 'trainer';
  codeId?: string;
  label?: string;
  iat: number;
  exp: number;
}

const AUTH_STORE_PATH = path.resolve('/tmp/calcul-litteral-auth.json');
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
    };
  } catch {
    return {
      version: 1,
      adminCred: null,
      trainerCodes: [],
      trainerRequests: [],
      trainerProfiles: {},
    };
  }
};

const store: PersistedAuthStore = loadStore();

const saveStore = () => {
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
  if (envPass.length > 0) {
    return {
      configured: true,
      viaEnv: true,
      isDefaultPassword: false,
      pendingRequestsCount,
    };
  }
  return {
    configured: Boolean(store.adminCred),
    viaEnv: false,
    isDefaultPassword: Boolean(store.adminCred?.isDefault),
    pendingRequestsCount,
  };
};

export const verifyAdminPassword = (candidate: string): boolean => {
  if (typeof candidate !== 'string' || !candidate) return false;
  const envPass = getEnvAdminPasscode();
  if (envPass.length > 0) {
    return timingSafeStringEqual(candidate, envPass);
  }
  if (!store.adminCred) return false;
  return verifyScryptHash(candidate, store.adminCred.salt, store.adminCred.hash);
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
      const codeEntry = store.trainerCodes.find((c) => c.id === parsed.codeId);
      if (!codeEntry || !codeEntry.active) return null;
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

export const getMyTrainerProfile = (verified: VerifiedAuthToken): TrainerProfile => {
  const trainerId = verified.role === 'trainer' && verified.codeId ? verified.codeId : 'admin-trainer';
  const codeRecord =
    verified.role === 'trainer' && verified.codeId
      ? store.trainerCodes.find((c) => c.id === verified.codeId)
      : undefined;

  const existing = store.trainerProfiles[trainerId];
  if (existing) {
    return {
      ...existing,
      formationTitle: existing.formationTitle ?? codeRecord?.formationTitle ?? null,
    };
  }
  return buildDefaultProfileFor(
    trainerId,
    codeRecord?.label ?? verified.label ?? 'Formateur',
    codeRecord?.formationTitle ?? null
  );
};

export const upsertMyTrainerProfile = (
  verified: VerifiedAuthToken,
  input: Record<string, unknown>
): { ok: true; profile: TrainerProfile } | { ok: false; status: number; error: string } => {
  const trainerId = verified.role === 'trainer' && verified.codeId ? verified.codeId : 'admin-trainer';
  const codeRecord =
    verified.role === 'trainer' && verified.codeId
      ? store.trainerCodes.find((c) => c.id === verified.codeId && c.active)
      : undefined;

  if (verified.role === 'trainer' && !codeRecord) {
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
  return { ok: true, profile };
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
    });
  }

  return out.sort((a, b) => b.updatedAt - a.updatedAt);
};
