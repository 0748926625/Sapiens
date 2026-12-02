import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  name: string;
  picture: string | null;
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

const getFirebaseProjectId = (): string => {
  const fromEnv = (process.env.FIREBASE_PROJECT_ID || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
      return parsed.projectId.trim();
    }
  } catch {
    // ignore
  }
  return '';
};

const fetchGooglePublicCerts = async (forceRefresh = false): Promise<Record<string, string>> => {
  const now = Date.now();
  if (!forceRefresh && certsExpiresAt > now && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error('Impossible de récupérer les certificats Google Auth.');
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  const certs = (await res.json()) as Record<string, string>;

  cachedCerts = certs;
  certsExpiresAt = now + Math.max(60, maxAgeSec) * 1000;
  return cachedCerts;
};

const decodeBase64UrlJson = <T>(segment: string): T => {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const buf = Buffer.from(padded, 'base64');
  return JSON.parse(buf.toString('utf8')) as T;
};

export const verifyFirebaseIdToken = async (idToken: string): Promise<VerifiedFirebaseUser> => {
  if (typeof idToken !== 'string' || idToken.length < 40 || idToken.length > 8192) {
    throw new Error('Jeton Google invalide.');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Format de jeton Firebase invalide.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Algorithme ou identifiant de clé invalide.');
  }

  let certs = await fetchGooglePublicCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await fetchGooglePublicCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new Error('Certificat de signature Google introuvable.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = Buffer.from(signatureB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const signatureOk = verifier.verify(pem, sigBuf);
  if (!signatureOk) {
    throw new Error('Signature du jeton Google invalide.');
  }

  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
  }>(payloadB64);

  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error('Projet Firebase non configuré côté serveur.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('La session Google a expiré. Reconnectez-vous.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Horodatage du jeton invalide.');
  }
  if (payload.aud !== projectId) {
    throw new Error('Audience Firebase invalide.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Émetteur Firebase invalide.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    throw new Error('Identifiant utilisateur Firebase invalide.');
  }
  if (payload.email_verified !== true || typeof payload.email !== 'string' || !payload.email) {
    throw new Error('Votre adresse e-mail Google doit être vérifiée.');
  }

  const cleanName =
    (typeof payload.name === 'string' && payload.name.trim()) ||
    payload.email.split('@')[0] ||
    'Formateur';

  return {
    uid: payload.sub,
    email: payload.email.trim().slice(0, 160),
    name: cleanName.slice(0, 50),
    picture:
      typeof payload.picture === 'string' && payload.picture.startsWith('https://')
        ? payload.picture.slice(0, 1024)
        : null,
  };
};
