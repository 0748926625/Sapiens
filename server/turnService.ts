export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface ClassroomIceResult {
  iceServers: IceServerEntry[];
  provider: 'cloudflare' | 'stun-only';
  ttlSec: number;
}

const FALLBACK_STUN_SERVERS: IceServerEntry[] = [
  {
    urls: [
      'stun:stun.cloudflare.com:3478',
      'stun:stun.l.google.com:19302',
      'stun:stun1.l.google.com:19302',
    ],
  },
];

const SAFE_CF_KEY_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const DEFAULT_TTL_SEC = 14_400; // 4 hours
const CACHE_TTL_MS = 60 * 60 * 1000; // Refresh cached credentials every 60 minutes

let cachedEntry: {
  keyId: string;
  expiresAt: number;
  iceServers: IceServerEntry[];
} | null = null;

let inflightPromise: Promise<ClassroomIceResult> | null = null;

const getCloudflareTurnConfig = (): { keyId: string; apiToken: string } | null => {
  const keyId = (process.env.CLOUDFLARE_TURN_KEY_ID || '').trim();
  const apiToken = (process.env.CLOUDFLARE_TURN_API_TOKEN || '').trim();
  if (!keyId || !apiToken) return null;
  if (!SAFE_CF_KEY_ID_RE.test(keyId)) return null;
  return { keyId, apiToken };
};

export const isCloudflareTurnConfigured = (): boolean => Boolean(getCloudflareTurnConfig());

export const getClassroomIceServers = async (): Promise<ClassroomIceResult> => {
  const cfg = getCloudflareTurnConfig();
  if (!cfg) {
    return {
      iceServers: FALLBACK_STUN_SERVERS,
      provider: 'stun-only',
      ttlSec: 300,
    };
  }

  const now = Date.now();
  if (cachedEntry && cachedEntry.keyId === cfg.keyId && cachedEntry.expiresAt > now) {
    return {
      iceServers: cachedEntry.iceServers,
      provider: 'cloudflare',
      ttlSec: DEFAULT_TTL_SEC,
    };
  }

  if (inflightPromise) {
    return inflightPromise;
  }

  inflightPromise = (async (): Promise<ClassroomIceResult> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const endpoint = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(
        cfg.keyId
      )}/credentials/generate-ice-servers`;

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: DEFAULT_TTL_SEC }),
        signal: controller.signal,
      });

      if (!response.ok) {
        return {
          iceServers: FALLBACK_STUN_SERVERS,
          provider: 'stun-only',
          ttlSec: 300,
        };
      }

      const data = (await response.json()) as { iceServers?: unknown };
      const rawList = Array.isArray(data?.iceServers) ? data.iceServers : [];
      const sanitized: IceServerEntry[] = [];

      for (const item of rawList) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const urls =
          typeof rec.urls === 'string'
            ? rec.urls
            : Array.isArray(rec.urls)
              ? rec.urls.filter((u): u is string => typeof u === 'string' && u.length > 0)
              : null;
        if (!urls || (Array.isArray(urls) && urls.length === 0)) continue;

        const entry: IceServerEntry = { urls };
        if (typeof rec.username === 'string' && rec.username) {
          entry.username = rec.username;
        }
        if (typeof rec.credential === 'string' && rec.credential) {
          entry.credential = rec.credential;
        }
        sanitized.push(entry);
      }

      if (sanitized.length === 0) {
        return {
          iceServers: FALLBACK_STUN_SERVERS,
          provider: 'stun-only',
          ttlSec: 300,
        };
      }

      const merged = [
        ...sanitized,
        { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
      ];

      cachedEntry = {
        keyId: cfg.keyId,
        expiresAt: Date.now() + CACHE_TTL_MS,
        iceServers: merged,
      };

      return {
        iceServers: merged,
        provider: 'cloudflare',
        ttlSec: DEFAULT_TTL_SEC,
      };
    } catch {
      return {
        iceServers: FALLBACK_STUN_SERVERS,
        provider: 'stun-only',
        ttlSec: 300,
      };
    } finally {
      clearTimeout(timer);
      inflightPromise = null;
    }
  })();

  return inflightPromise;
};
