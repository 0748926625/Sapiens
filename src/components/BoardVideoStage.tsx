import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Film,
  Maximize2,
  Minimize2,
  RefreshCw,
  Trash2,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Youtube,
} from 'lucide-react';
import type { BoardVideoState } from '../types/classroom';
import { compressVideoFrame } from '../utils/imageCompress';
import { apiUrl } from '../utils/serverUrl';

interface BoardVideoStageProps {
  boardVideo: BoardVideoState;
  isTeacher: boolean;
  participantId: string;
  teacherName: string;
  localCameraStream: MediaStream | null;
  remoteCameraStream: MediaStream | null;
  fallbackCameraFrame: string | null;
  localCameraMirrored: boolean;
  hasMultipleCameras: boolean;
  onTeacherControlVideo: (patch: {
    playing?: boolean;
    currentTime?: number;
    playbackRate?: number;
  }) => void;
  onTeacherClearVideo: () => void;
  onTeacherSwitchCamera: () => void;
  onTeacherToggleMirror: () => void;
  onTeacherCaptureFrameToBoard: (imageDataUrl: string, defaultTitle: string) => void;
  onNotify?: (message: string, tone?: 'info' | 'danger' | 'success') => void;
}

const formatClock = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

export const BoardVideoStage: React.FC<BoardVideoStageProps> = ({
  boardVideo,
  isTeacher,
  participantId,
  teacherName,
  localCameraStream,
  remoteCameraStream,
  fallbackCameraFrame,
  localCameraMirrored,
  hasMultipleCameras,
  onTeacherControlVideo,
  onTeacherClearVideo,
  onTeacherSwitchCamera,
  onTeacherToggleMirror,
  onTeacherCaptureFrameToBoard,
  onNotify,
}) => {
  const [fullscreen, setFullscreen] = useState(false);
  const [studentAutoplayMuted, setStudentAutoplayMuted] = useState(false);
  const [videoLoadError, setVideoLoadError] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState<number>(0);

  const stageVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const lastSyncEmitAtRef = useRef<number>(0);

  const resolvedVideoUrl = useMemo(() => {
    if (!boardVideo.url) return '';
    if (boardVideo.kind === 'uploaded') {
      const base = apiUrl(boardVideo.url);
      const sep = base.includes('?') ? '&' : '?';
      return `${base}${sep}pid=${encodeURIComponent(participantId)}`;
    }
    return boardVideo.url;
  }, [boardVideo.kind, boardVideo.url, participantId]);

  const activeCameraStream = isTeacher ? localCameraStream : remoteCameraStream;
  const effectiveMirrored = isTeacher ? localCameraMirrored : Boolean(boardVideo.mirrored);

  // Bind live WebRTC / local camera stream to <video>
  useEffect(() => {
    const el = cameraVideoRef.current;
    if (!el || boardVideo.kind !== 'camera') return;
    if (activeCameraStream) {
      if (el.srcObject !== activeCameraStream) {
        el.srcObject = activeCameraStream;
      }
      void el.play().catch(() => {});
    } else if (el.srcObject) {
      el.srcObject = null;
    }
  }, [activeCameraStream, boardVideo.kind, fullscreen]);

  // Reset error & audio flags when video switches
  useEffect(() => {
    setVideoLoadError(null);
    setStudentAutoplayMuted(false);
    setDurationSec(0);
  }, [boardVideo.id]);

  // Student playback synchronization for uploaded/external <video>
  useEffect(() => {
    if (isTeacher) return;
    if (boardVideo.kind !== 'uploaded' && boardVideo.kind !== 'external') return;
    const vid = stageVideoRef.current;
    if (!vid) return;

    const rate = boardVideo.playbackRate ?? 1;
    if (Math.abs(vid.playbackRate - rate) > 0.05) {
      vid.playbackRate = rate;
    }

    const elapsedSinceUpdate = boardVideo.playing
      ? Math.max(0, (Date.now() - boardVideo.updatedAt) / 1000) * rate
      : 0;
    const targetTime = Math.max(0, (boardVideo.currentTime || 0) + elapsedSinceUpdate);

    if (vid.readyState >= 1 && Math.abs(vid.currentTime - targetTime) > 1.25) {
      try {
        vid.currentTime = targetTime;
      } catch {
        // ignore seek before metadata
      }
    }

    if (boardVideo.playing) {
      if (vid.paused) {
        void vid.play().catch(() => {
          // Browser blocked unmuted autoplay: mute and play cleanly with unmute button
          vid.muted = true;
          setStudentAutoplayMuted(true);
          void vid.play().catch(() => {});
        });
      }
    } else if (!vid.paused) {
      vid.pause();
    }
  }, [
    boardVideo.currentTime,
    boardVideo.id,
    boardVideo.kind,
    boardVideo.playbackRate,
    boardVideo.playing,
    boardVideo.updatedAt,
    isTeacher,
  ]);

  const emitTeacherSync = (force = false) => {
    if (!isTeacher) return;
    const vid = stageVideoRef.current;
    if (!vid) return;
    const now = Date.now();
    if (!force && now - lastSyncEmitAtRef.current < 300) return;
    lastSyncEmitAtRef.current = now;
    onTeacherControlVideo({
      playing: !vid.paused,
      currentTime: vid.currentTime || 0,
      playbackRate: vid.playbackRate || 1,
    });
  };

  const handleCaptureToBoard = () => {
    if (!isTeacher) return;
    if (boardVideo.kind === 'camera') {
      const vid = cameraVideoRef.current;
      if (!vid || vid.readyState < 2 || vid.videoWidth <= 0) {
        onNotify?.('La caméra est en cours de chargement… réessaie dans un instant.', 'info');
        return;
      }
      try {
        const snapshot = compressVideoFrame(vid, { maxDimension: 1360, quality: 0.84 });
        onTeacherCaptureFrameToBoard(snapshot, `Capture caméra · ${teacherName}`);
      } catch {
        onNotify?.('Impossible de capturer l’image de la caméra.', 'danger');
      }
      return;
    }

    const vid = stageVideoRef.current;
    if (!vid || vid.readyState < 2 || vid.videoWidth <= 0) {
      onNotify?.('Attends que la vidéo soit chargée pour capturer une image.', 'info');
      return;
    }
    try {
      const snapshot = compressVideoFrame(vid, { maxDimension: 1360, quality: 0.84 });
      onTeacherCaptureFrameToBoard(
        snapshot,
        `${boardVideo.title || 'Capture vidéo'} (${formatClock(vid.currentTime)})`
      );
    } catch {
      onNotify?.(
        'Ce site vidéo externe interdit la capture directe par sécurité navigateur.',
        'info'
      );
    }
  };

  const renderMediaContent = (isExpanded: boolean) => {
    if (boardVideo.kind === 'camera') {
      return (
        <div
          className={`relative w-full overflow-hidden rounded-xl bg-[#070B14] border border-[#26334D] flex items-center justify-center ${
            isExpanded ? 'flex-1 min-h-0' : 'aspect-video max-h-[380px]'
          }`}
        >
          {activeCameraStream ? (
            <video
              ref={cameraVideoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-contain ${
                effectiveMirrored ? 'scale-x-[-1]' : ''
              }`}
            />
          ) : fallbackCameraFrame && !isTeacher ? (
            <img
              src={fallbackCameraFrame}
              alt={`Caméra en direct de ${teacherName}`}
              className={`w-full h-full object-contain ${
                effectiveMirrored ? 'scale-x-[-1]' : ''
              }`}
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 p-6 text-center text-xs text-[#94A3B8]">
              <Video className="w-8 h-8 text-[#38BDF8] animate-pulse" />
              <span>
                {isTeacher
                  ? 'Initialisation de votre caméra…'
                  : `Connexion au flux caméra de ${teacherName}…`}
              </span>
            </div>
          )}

          <div className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-md bg-[#0B1120]/85 border border-[#EF4444]/60 px-2 py-0.5 text-[11px] font-bold text-white">
            <span className="w-2 h-2 rounded-full bg-[#EF4444] animate-pulse" />
            <span>CAMÉRA EN DIRECT</span>
          </div>
        </div>
      );
    }

    if (boardVideo.kind === 'youtube' && boardVideo.youtubeId) {
      return (
        <div
          className={`relative w-full overflow-hidden rounded-xl bg-black border border-[#26334D] ${
            isExpanded ? 'flex-1 min-h-0' : 'aspect-video max-h-[400px]'
          }`}
        >
          <iframe
            title={boardVideo.title || 'Vidéo YouTube au tableau'}
            src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(
              boardVideo.youtubeId
            )}?rel=0&modestbranding=1`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
            className="w-full h-full border-0"
          />
        </div>
      );
    }

    return (
      <div
        className={`relative w-full overflow-hidden rounded-xl bg-black border border-[#26334D] flex items-center justify-center ${
          isExpanded ? 'flex-1 min-h-0' : 'max-h-[400px]'
        }`}
      >
        <video
          ref={stageVideoRef}
          src={resolvedVideoUrl}
          crossOrigin={boardVideo.kind === 'uploaded' ? 'anonymous' : undefined}
          controls={isTeacher || studentAutoplayMuted}
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => {
            const vid = e.currentTarget;
            if (Number.isFinite(vid.duration)) setDurationSec(vid.duration);
            if (!isTeacher && boardVideo.currentTime > 0) {
              try {
                vid.currentTime = boardVideo.currentTime;
              } catch {
                // ignore
              }
            }
          }}
          onPlay={() => emitTeacherSync(true)}
          onPause={() => emitTeacherSync(true)}
          onSeeked={() => emitTeacherSync(true)}
          onRateChange={() => emitTeacherSync(true)}
          onError={() => {
            setVideoLoadError(
              'Impossible de lire cette vidéo sur cet appareil (format ou lien incompatible).'
            );
          }}
          className={`w-full ${isExpanded ? 'h-full max-h-full' : 'max-h-[380px]'} object-contain`}
        />

        {videoLoadError && (
          <div className="absolute inset-0 bg-[#0B1120]/90 flex items-center justify-center p-4 text-center text-xs text-[#FCA5A5]">
            {videoLoadError}
          </div>
        )}

        {!isTeacher && !videoLoadError && (
          <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5">
            {studentAutoplayMuted ? (
              <button
                type="button"
                onClick={() => {
                  const vid = stageVideoRef.current;
                  if (!vid) return;
                  vid.muted = false;
                  setStudentAutoplayMuted(false);
                  void vid.play().catch(() => {});
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0EA5E9] text-xs font-bold text-white shadow-lg cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Activer le son</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const vid = stageVideoRef.current;
                  if (!vid) return;
                  vid.muted = !vid.muted;
                  setStudentAutoplayMuted(vid.muted);
                }}
                title={studentAutoplayMuted ? 'Activer le son' : 'Couper le son local'}
                className="p-1.5 rounded-lg bg-[#0B1120]/80 hover:bg-[#1E293B] border border-[#334155] text-white cursor-pointer"
              >
                {studentAutoplayMuted ? (
                  <VolumeX className="w-3.5 h-3.5 text-[#FCA5A5]" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                )}
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderHeader = (isExpanded: boolean) => (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0">
        {boardVideo.kind === 'camera' ? (
          <Video className="w-4 h-4 text-[#EF4444] shrink-0" />
        ) : boardVideo.kind === 'youtube' ? (
          <Youtube className="w-4 h-4 text-[#F87171] shrink-0" />
        ) : (
          <Film className="w-4 h-4 text-[#38BDF8] shrink-0" />
        )}
        <span className="text-xs sm:text-sm font-bold text-white truncate">
          {boardVideo.title || 'Vidéo au tableau'}
        </span>
        {(boardVideo.kind === 'uploaded' || boardVideo.kind === 'external') && (
          <span className="text-[11px] text-[#94A3B8] tabular-nums shrink-0">
            · {boardVideo.playing ? 'Lecture en direct' : 'En pause'}
            {durationSec > 0 ? ` · ${formatClock(durationSec)}` : ''}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {isTeacher && boardVideo.kind === 'camera' && (
          <>
            {hasMultipleCameras && (
              <button
                type="button"
                onClick={onTeacherSwitchCamera}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-[11px] font-semibold text-[#E2E8F0] whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className="w-3 h-3 text-[#38BDF8]" />
                <span>Changer caméra</span>
              </button>
            )}
            <button
              type="button"
              onClick={onTeacherToggleMirror}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                effectiveMirrored
                  ? 'bg-[#0C4A6E]/60 border-[#38BDF8]/60 text-[#E0F2FE]'
                  : 'bg-[#1E293B] border-[#334155] text-[#CBD5E1]'
              }`}
            >
              <span>Miroir</span>
            </button>
          </>
        )}

        {isTeacher && boardVideo.kind !== 'youtube' && (
          <button
            type="button"
            onClick={handleCaptureToBoard}
            title="Figer l’image actuelle et l’envoyer sur le tableau pour l’annoter"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#059669] hover:bg-[#047857] text-[11px] font-bold text-white whitespace-nowrap cursor-pointer"
          >
            <Camera className="w-3 h-3" />
            <span>Capturer au tableau</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setFullscreen((prev) => !prev)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-[11px] font-semibold text-[#CBD5E1] whitespace-nowrap cursor-pointer"
        >
          {isExpanded ? (
            <>
              <Minimize2 className="w-3 h-3 text-[#38BDF8]" />
              <span>Réduire</span>
            </>
          ) : (
            <>
              <Maximize2 className="w-3 h-3 text-[#38BDF8]" />
              <span>Plein écran</span>
            </>
          )}
        </button>

        {isTeacher && (
          <button
            type="button"
            onClick={() => {
              setFullscreen(false);
              onTeacherClearVideo();
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#7F1D1D]/70 hover:bg-[#991B1B] border border-[#EF4444]/50 text-[11px] font-bold text-[#FECACA] whitespace-nowrap cursor-pointer"
          >
            {boardVideo.kind === 'camera' ? (
              <>
                <VideoOff className="w-3 h-3" />
                <span>Fermer caméra</span>
              </>
            ) : (
              <>
                <Trash2 className="w-3 h-3" />
                <span>Retirer</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div
        data-no-board-swipe="true"
        className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3 space-y-2.5"
      >
        {renderHeader(false)}
        {!fullscreen && renderMediaContent(false)}
      </div>

      {fullscreen && (
        <div
          role="dialog"
          aria-modal="true"
          data-no-board-swipe="true"
          className="fixed inset-0 z-50 bg-[#070B14]/95 backdrop-blur-md flex flex-col p-3 sm:p-5 gap-3"
        >
          <div className="pb-2 border-b border-[#26334D] shrink-0">
            {renderHeader(true)}
          </div>
          <div className="flex-1 min-h-0 flex flex-col">{renderMediaContent(true)}</div>
        </div>
      )}
    </>
  );
};
