import { Capacitor } from '@capacitor/core';

const DEFAULT_REMOTE_SERVER_URL =
  'https://ais-pre-nw6fqjsvb46ms56ktpucpc-666368493349.europe-west3.run.app';
const CUSTOM_SERVER_STORAGE_KEY = 'sapiens_custom_server_url_v1';

const trimTrailingSlash = (url: string): string => url.replace(/\/+$/, '');

export const isNativeCapacitorApp = (): boolean => {
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    const origin = window.location.origin;
    if (origin === 'capacitor://localhost') return true;
  }
  return false;
};

export const getDefaultRemoteServerUrl = (): string => {
  const configured = (import.meta.env.VITE_SERVER_URL || '').trim();
  return configured ? trimTrailingSlash(configured) : DEFAULT_REMOTE_SERVER_URL;
};

export const validateHttpsServerUrl = (
  raw: string
): { ok: true; url: string } | { ok: false; error: string } => {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Saisissez une adresse HTTPS valide.' };
  }
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'Seules les adresses sécurisées HTTPS sont autorisées.' };
    }
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') {
      return { ok: false, error: 'Utilisez l’adresse HTTPS publique de votre serveur.' };
    }
    return { ok: true, url: trimTrailingSlash(parsed.origin) };
  } catch {
    return { ok: false, error: 'Adresse serveur invalide.' };
  }
};

export const getCustomServerUrl = (): string | null => {
  if (!isNativeCapacitorApp() || typeof window === 'undefined') return null;
  try {
    const stored = (window.localStorage.getItem(CUSTOM_SERVER_STORAGE_KEY) || '').trim();
    if (!stored) return null;
    const checked = validateHttpsServerUrl(stored);
    return checked.ok ? checked.url : null;
  } catch {
    return null;
  }
};

export const setCustomServerUrl = (
  raw: string
): { ok: true; url: string } | { ok: false; error: string } => {
  const checked = validateHttpsServerUrl(raw);
  if (!checked.ok) return checked;
  try {
    window.localStorage.setItem(CUSTOM_SERVER_STORAGE_KEY, checked.url);
  } catch {
    // ignore storage errors
  }
  return checked;
};

export const clearCustomServerUrl = (): void => {
  try {
    window.localStorage.removeItem(CUSTOM_SERVER_STORAGE_KEY);
  } catch {
    // ignore
  }
};

export const getBackendHttpBase = (): string => {
  if (isNativeCapacitorApp()) {
    const custom = getCustomServerUrl();
    if (custom) return custom;
    return getDefaultRemoteServerUrl();
  }
  const configured = (import.meta.env.VITE_SERVER_URL || '').trim();
  if (configured) {
    return trimTrailingSlash(configured);
  }
  return '';
};

export const apiUrl = (path: string): string => {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const base = getBackendHttpBase();
  return base ? `${base}${normalized}` : normalized;
};

export const wsUrl = (path = '/ws'): string => {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const base = getBackendHttpBase();
  if (base) {
    const wsBase = base.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
    return `${wsBase}${normalized}`;
  }
  if (typeof window !== 'undefined') {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}${normalized}`;
  }
  return normalized;
};

export const getPublicAppOrigin = (): string => {
  const base = getBackendHttpBase();
  if (base) return base;
  if (typeof window !== 'undefined') return window.location.origin;
  return DEFAULT_REMOTE_SERVER_URL;
};
