import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { isNativeCapacitorApp } from '../utils/serverUrl';

interface PWAInstallButtonProps {
  variant?: 'button' | 'menu-item';
  onAfterClick?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'button',
  onAfterClick,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled || isNativeCapacitorApp()) {
    return null;
  }

  const handleInstallClick = () => {
    onAfterClick?.();
    install();
  };

  const handleGuideClick = () => {
    onAfterClick?.();
    setShowGuide(true);
  };

  if (isInstallable) {
    if (variant === 'menu-item') {
      return (
        <button
          type="button"
          onClick={handleInstallClick}
          className="w-full min-h-[42px] px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#ECFDF5] bg-[#059669]/80 hover:bg-[#059669] flex items-center gap-2.5 transition-colors cursor-pointer"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>Installer l’application</span>
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#ECFDF5] bg-[#059669] hover:bg-[#10B981] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Installer l’app</span>
        <span className="sm:hidden">Installer</span>
      </button>
    );
  }

  return (
    <>
      {variant === 'menu-item' ? (
        <button
          type="button"
          onClick={handleGuideClick}
          className="w-full min-h-[42px] px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#E2E8F0] hover:bg-[#1E293B] flex items-center gap-2.5 transition-colors cursor-pointer"
        >
          <Smartphone className="w-4 h-4 text-[#34D399] shrink-0" />
          <span>Installer hors ligne</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#CBD5E1] bg-[#1E293B] hover:bg-[#293548] border border-[#334155] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Smartphone className="w-3.5 h-3.5 text-[#34D399]" />
          <span className="hidden sm:inline">Installer hors ligne</span>
          <span className="sm:hidden">Installer</span>
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#020617]/75 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#131C31] border border-[#26334D] p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-display font-bold text-[#F8FAFC]">
                Installer l’application hors ligne
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E293B] cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-sm text-[#CBD5E1] space-y-2 list-decimal list-inside">
                <li>
                  Touchez le bouton <strong className="text-[#F8FAFC]">Partager</strong> dans la barre Safari.
                </li>
                <li>
                  Faites défiler et sélectionnez{' '}
                  <strong className="text-[#38BDF8]">Sur l’écran d’accueil</strong>.
                </li>
                <li>
                  Confirmez pour utiliser les 8 tableaux et le{' '}
                  <strong className="text-[#34D399]">Générateur de Tuto</strong> hors connexion.
                </li>
              </ol>
            ) : (
              <div className="text-sm text-[#CBD5E1] space-y-2">
                <p>
                  Sur Chrome, Edge ou Android, ouvrez l’application dans un onglet dédié puis cliquez sur l’icône{' '}
                  <strong className="text-[#38BDF8]">Installer</strong> dans la barre d’adresse (ou dans le menu du navigateur).
                </p>
                <p className="text-xs text-[#94A3B8]">
                  Une fois installée, toute la progression Solo (8 tableaux) et le Générateur de Tuto vidéo formateur fonctionnent sans connexion internet. Seuls les modes Duel et Classe en direct nécessitent le réseau.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Compris
            </button>
          </div>
        </div>
      )}
    </>
  );
};
