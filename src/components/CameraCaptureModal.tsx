import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw, RotateCcw, X } from 'lucide-react';
import { compressVideoFrame } from '../utils/imageCompress';

interface CameraCaptureModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  onCapture: (imageDataUrl: string) => void;
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  open,
  title,
  onClose,
  onCapture,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    if (!open) {
      stopStream();
      setPreviewUrl(null);
      setCameraError(null);
      return;
    }

    if (previewUrl) {
      stopStream();
      return;
    }

    let cancelled = false;
    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          'La caméra en direct n’est pas accessible sur ce navigateur. Utilise le bouton « Prendre / Importer ».'
        );
        return;
      }
      setStarting(true);
      setCameraError(null);
      stopStream();

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        if (!cancelled) {
          setCameraError(
            'Autorisation caméra refusée ou aucune caméra détectée. Utilise « Importer une image » ou l’appareil photo du téléphone.'
          );
        }
      } finally {
        if (!cancelled) setStarting(false);
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, facingMode, previewUrl]);

  if (!open) return null;

  const handleSnap = () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;
    try {
      const dataUrl = compressVideoFrame(video, { maxDimension: 1360, quality: 0.8 });
      setPreviewUrl(dataUrl);
      stopStream();
    } catch {
      setCameraError('Impossible de capturer l’image.');
    }
  };

  const handleConfirm = () => {
    if (!previewUrl) return;
    const captured = previewUrl;
    setPreviewUrl(null);
    stopStream();
    onCapture(captured);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
    >
      <div className="w-full max-w-xl rounded-2xl bg-[#131C31] border border-[#26334D] overflow-hidden shadow-2xl flex flex-col">
        <div className="px-4 py-3 border-b border-[#26334D] bg-[#162038] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[#38BDF8]" />
            <h2 className="text-sm sm:text-base font-display font-bold text-[#F8FAFC]">{title}</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            aria-label="Fermer la caméra"
            className="p-1.5 rounded-lg bg-[#1E293B] hover:bg-[#334155] text-[#CBD5E1] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {cameraError ? (
            <div className="rounded-xl bg-[#450A0A]/70 border border-[#DC2626]/60 p-4 text-xs sm:text-sm text-[#FECACA] text-center">
              {cameraError}
            </div>
          ) : previewUrl ? (
            <div className="rounded-xl overflow-hidden bg-[#0B1120] border border-[#26334D] max-h-[60vh] flex items-center justify-center">
              <img
                src={previewUrl}
                alt="Aperçu de la photo prise"
                className="max-h-[60vh] w-auto object-contain"
              />
            </div>
          ) : (
            <div className="relative rounded-xl overflow-hidden bg-[#0B1120] border border-[#26334D] aspect-[4/3] flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="w-full h-full object-contain"
              />
              {starting && (
                <span className="absolute text-xs text-[#94A3B8] bg-[#0B1120]/80 px-3 py-1.5 rounded-lg">
                  Activation de la caméra…
                </span>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            {!previewUrl ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Changer caméra
                </button>
                <button
                  type="button"
                  disabled={Boolean(cameraError) || starting}
                  onClick={handleSnap}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] disabled:opacity-45 text-white text-sm font-bold cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  Capturer la photo
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setPreviewUrl(null)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reprendre
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#059669] hover:bg-[#10B981] text-white text-sm font-bold cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  Utiliser cette photo
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
