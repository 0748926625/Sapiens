import { Capacitor } from '@capacitor/core';

const DEFAULT_REMOTE_SERVER_URL =
  'https://ais-pre-nw6fqjsvb46ms56ktpucpc-666368493349.europe-west3.run.app';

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

export const getBackendHttpBase = (): string => {
  const configured = (import.meta.env.VITE_SERVER_URL || '').trim();
  if (configured) {
    return trimTrailingSlash(configured);
  }
  if (isNativeCapacitorApp()) {
    return DEFAULT_REMOTE_SERVER_URL;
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
