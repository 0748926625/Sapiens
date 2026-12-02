import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (import.meta.env.DEV && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => {
      for (const reg of registrations) {
        void reg.unregister();
      }
    })
    .catch(() => {
      // ignore
    });
} else if (import.meta.env.PROD) {
  registerSW({ immediate: true });
}

interface RootErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class RootErrorBoundary extends Component<{ children: ReactNode }, RootErrorBoundaryState> {
  state: RootErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): RootErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Erreur inattendue',
    };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('RootErrorBoundary caught error:', error, info);
  }

  private handleHardReload = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // ignore
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-[#0B1120] text-[#F8FAFC] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-[#111827] border border-[#334155] p-6 space-y-4 text-center shadow-2xl">
            <h1 className="text-lg font-bold text-[#F8FAFC]">
              Une erreur d&apos;affichage est survenue
            </h1>
            <p className="text-xs text-[#94A3B8] break-words">
              {this.state.message || 'Impossible d’afficher la page.'}
            </p>
            <button
              type="button"
              onClick={() => void this.handleHardReload()}
              className="px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-sm font-semibold text-white cursor-pointer"
            >
              Recharger l&apos;application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </StrictMode>,
);
