import { useCallback, useEffect, useRef, useState } from 'react';
import type { BoardDrawingStroke, BoardLatexBlock } from '../types/classroom';
import { drawBoardStrokesOnCanvas, renderLatexPanelOnCanvas } from '../utils/canvasMathRenderer';

export type RecordingMode = 'video' | 'audio';
export type RecordingState = 'idle' | 'recording' | 'paused';
export type VideoCaptureSource = 'display' | 'board';

export interface BoardVideoSnapshot {
  roomTitle: string;
  roomCode: string;
  teacherName: string;
  timerLabel: string;
  exerciseTitle?: string | null;
  exerciseImageData?: string | null;
  exerciseDrawings?: BoardDrawingStroke[];
  activeSpeakers: string[];
  latexBlocks?: BoardLatexBlock[];
}

interface UseClassroomRecorderOptions {
  roomCode: string | null;
  getMixedAudioStream: () => Promise<MediaStream | null>;
  releaseMixedAudioStream: () => void;
  getBoardSnapshot?: () => BoardVideoSnapshot;
}

function pickSupportedMimeType(mode: RecordingMode): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', ext: 'webm' };
  }

  const candidates =
    mode === 'video'
      ? [
          { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
          { mimeType: 'video/mp4', ext: 'mp4' },
          { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
          { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
          { mimeType: 'video/webm', ext: 'webm' },
        ]
      : [
          { mimeType: 'audio/mp4', ext: 'm4a' },
          { mimeType: 'audio/webm;codecs=opus', ext: 'webm' },
          { mimeType: 'audio/webm', ext: 'webm' },
          { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg' },
        ];

  for (const candidate of candidates) {
    if (
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(candidate.mimeType)
    ) {
      return candidate;
    }
  }
  return { mimeType: '', ext: 'webm' };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function useClassroomRecorder({
  roomCode,
  getMixedAudioStream,
  releaseMixedAudioStream,
  getBoardSnapshot,
}: UseClassroomRecorderOptions) {
  const [recordingState, setRecordingState] = useState<RecordingState>('idle');
  const [recordingMode, setRecordingMode] = useState<RecordingMode>('video');
  const [videoCaptureSource, setVideoCaptureSource] = useState<VideoCaptureSource>('display');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [lastDownloadedFile, setLastDownloadedFile] = useState<string | null>(null);

  const supportsRecording = typeof MediaRecorder !== 'undefined';
  const supportsDisplayCapture =
    supportsRecording &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getDisplayMedia);
  const supportsCanvasCapture =
    supportsRecording &&
    typeof document !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function';
  const supportsVideoCapture = supportsDisplayCapture || supportsCanvasCapture;

  const recorderRef = useRef<MediaRecorder | null>(null);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const boardStreamRef = useRef<MediaStream | null>(null);
  const boardDrawTimerRef = useRef<number | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const extensionRef = useRef<string>('webm');
  const mimeTypeRef = useRef<string>('video/webm');
  const roomCodeRef = useRef<string | null>(roomCode);
  roomCodeRef.current = roomCode;
  const getBoardSnapshotRef = useRef(getBoardSnapshot);
  getBoardSnapshotRef.current = getBoardSnapshot;

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startTimer = useCallback(() => {
    stopTimer();
    timerRef.current = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
  }, [stopTimer]);

  const cleanupStreams = useCallback(() => {
    stopTimer();
    if (boardDrawTimerRef.current !== null) {
      window.clearInterval(boardDrawTimerRef.current);
      boardDrawTimerRef.current = null;
    }
    if (displayStreamRef.current) {
      displayStreamRef.current.getTracks().forEach((track) => track.stop());
      displayStreamRef.current = null;
    }
    if (boardStreamRef.current) {
      boardStreamRef.current.getTracks().forEach((track) => track.stop());
      boardStreamRef.current = null;
    }
    releaseMixedAudioStream();
  }, [releaseMixedAudioStream, stopTimer]);

  const createBoardCanvasStream = useCallback((): MediaStream | null => {
    if (!supportsCanvasCapture) return null;
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    let cachedSrc: string | null = null;
    let cachedImg: HTMLImageElement | null = null;
    let cachedReady = false;

    const renderFrame = () => {
      const snap: BoardVideoSnapshot = getBoardSnapshotRef.current?.() ?? {
        roomTitle: 'Classe SAPIENS',
        roomCode: roomCodeRef.current || '',
        teacherName: 'Formateur',
        timerLabel: '--:--',
        activeSpeakers: [],
      };

      const targetSrc = snap.exerciseImageData || null;
      if (targetSrc !== cachedSrc) {
        cachedSrc = targetSrc;
        cachedReady = false;
        if (targetSrc) {
          const img = new Image();
          img.onload = () => {
            if (cachedSrc === targetSrc) {
              cachedReady = true;
            }
          };
          img.src = targetSrc;
          cachedImg = img;
        } else {
          cachedImg = null;
        }
      }

      // Background
      ctx.fillStyle = '#0B1120';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Top bar
      ctx.fillStyle = '#131C31';
      drawRoundedRect(ctx, 24, 20, canvas.width - 48, 64, 16);
      ctx.fill();
      ctx.strokeStyle = '#26334D';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Title
      ctx.fillStyle = '#F8FAFC';
      ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
      const headerTitle = `${snap.roomTitle || 'Séance SAPIENS'}${snap.roomCode ? ` · ${snap.roomCode}` : ''}`;
      ctx.fillText(headerTitle.slice(0, 56), 46, 59);

      // Timer badge on top right
      ctx.fillStyle = '#064E3B';
      drawRoundedRect(ctx, canvas.width - 180, 32, 134, 40, 10);
      ctx.fill();
      ctx.fillStyle = '#A7F3D0';
      ctx.font = 'bold 20px ui-monospace, monospace';
      ctx.fillText(snap.timerLabel || '00:00', canvas.width - 154, 59);

      // Main board surface (and LaTeX panel if latexBlocks present)
      const latexBlocks = snap.latexBlocks || [];
      const hasLatex = latexBlocks.length > 0;
      const hasImageBoard = Boolean(snap.exerciseImageData);
      const totalInnerW = canvas.width - 48;
      const boardX = 24;
      const boardY = 100;
      const boardH = canvas.height - 176;

      if (!hasLatex || hasImageBoard) {
        const boardW = hasLatex ? Math.round(totalInnerW * 0.49) : totalInnerW;

        // Board container
        ctx.fillStyle = '#131C31';
        drawRoundedRect(ctx, boardX, boardY, boardW, boardH, 20);
        ctx.fill();
        ctx.strokeStyle = '#26334D';
        ctx.lineWidth = 2;
        ctx.stroke();

        if (snap.exerciseTitle) {
          ctx.fillStyle = '#38BDF8';
          ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
          ctx.fillText(`Tableau : ${snap.exerciseTitle}`.slice(0, 50), boardX + 20, boardY + 34);
        }

        if (cachedImg && cachedReady && cachedImg.naturalWidth > 0 && cachedImg.naturalHeight > 0) {
          const padTop = snap.exerciseTitle ? 50 : 20;
          const padSide = 20;
          const availW = boardW - padSide * 2;
          const availH = boardH - padTop - 20;
          const scale = Math.min(availW / cachedImg.naturalWidth, availH / cachedImg.naturalHeight);
          const drawW = cachedImg.naturalWidth * scale;
          const drawH = cachedImg.naturalHeight * scale;
          const drawX = boardX + (boardW - drawW) / 2;
          const drawY = boardY + padTop + (availH - drawH) / 2;
          ctx.drawImage(cachedImg, drawX, drawY, drawW, drawH);
          if (snap.exerciseDrawings && snap.exerciseDrawings.length > 0) {
            drawBoardStrokesOnCanvas(ctx, snap.exerciseDrawings, drawX, drawY, drawW, drawH);
          }
        } else {
          ctx.fillStyle = '#94A3B8';
          ctx.font = '600 22px system-ui, -apple-system, sans-serif';
          ctx.textAlign = 'center';
          const centerText = `Cours : ${snap.roomTitle}`;
          ctx.fillText(centerText.slice(0, 48), boardX + boardW / 2, boardY + boardH / 2 - 12);
          ctx.fillStyle = '#64748B';
          ctx.font = '16px system-ui, -apple-system, sans-serif';
          ctx.fillText(
            snap.exerciseImageData ? 'Chargement du tableau…' : 'Tableau synchronisé',
            boardX + boardW / 2,
            boardY + boardH / 2 + 20
          );
          ctx.textAlign = 'left';
        }
      }

      // LaTeX panel (full width when no image board, or right 50% alongside image board)
      if (hasLatex) {
        const latexIsFull = !hasImageBoard;
        const leftBoardW = latexIsFull ? 0 : Math.round(totalInnerW * 0.49);
        const latexX = latexIsFull ? boardX : boardX + leftBoardW + 16;
        const latexW = latexIsFull ? totalInnerW : totalInnerW - leftBoardW - 16;

        ctx.fillStyle = '#131C31';
        drawRoundedRect(ctx, latexX, boardY, latexW, boardH, 20);
        ctx.fill();
        ctx.strokeStyle = '#26334D';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#38BDF8';
        ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
        ctx.fillText('Tableau Mathématiques & LaTeX en direct', latexX + 20, boardY + 32);

        renderLatexPanelOnCanvas(ctx, {
          x: latexX,
          y: boardY,
          width: latexW,
          height: boardH,
          blocks: latexBlocks,
          isFullWidth: latexIsFull,
        });
      }

      // Bottom speaker strip
      ctx.fillStyle = '#131C31';
      drawRoundedRect(ctx, 24, canvas.height - 62, canvas.width - 48, 44, 12);
      ctx.fill();
      ctx.strokeStyle = '#26334D';
      ctx.stroke();

      ctx.fillStyle = snap.activeSpeakers.length > 0 ? '#34D399' : '#94A3B8';
      ctx.font = '600 17px system-ui, -apple-system, sans-serif';
      const speakersText =
        snap.activeSpeakers.length > 0
          ? `Micro actif : ${snap.activeSpeakers.join(', ')}`
          : 'Enregistrement vidéo du cours (Tableau + Voix)';
      ctx.fillText(speakersText.slice(0, 92), 44, canvas.height - 34);
    };

    renderFrame();
    boardDrawTimerRef.current = window.setInterval(renderFrame, 100);
    const stream = canvas.captureStream(15);
    boardStreamRef.current = stream;
    return stream;
  }, [supportsCanvasCapture]);

  const triggerDownload = useCallback((blob: Blob, ext: string) => {
    if (blob.size === 0) return;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}h${pad(now.getMinutes())}`;
    const safeRoom = (roomCodeRef.current || 'cours').replace(/[^A-Za-z0-9_-]/g, '');
    const fileName = `sapiens-cours-${safeRoom}-${stamp}.${ext}`;

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    window.setTimeout(() => {
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
    }, 1000);
    setLastDownloadedFile(fileName);
  }, []);

  const stopAndDownload = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      cleanupStreams();
      setRecordingState('idle');
      return;
    }
    try {
      recorder.stop();
    } catch {
      cleanupStreams();
      setRecordingState('idle');
    }
  }, [cleanupStreams]);

  const startRecording = useCallback(
    async (mode: RecordingMode, preferredSource: 'auto' | VideoCaptureSource = 'auto') => {
      if (!supportsRecording) {
        setRecordError("L'enregistrement local n'est pas supporté sur ce navigateur.");
        return;
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        return;
      }

      setRecordError(null);
      setLastDownloadedFile(null);

      try {
        let displayStream: MediaStream | null = null;
        let boardStream: MediaStream | null = null;
        let usedSource: VideoCaptureSource = 'display';

        if (mode === 'video') {
          const wantDisplay = preferredSource !== 'board' && supportsDisplayCapture;
          if (wantDisplay && navigator.mediaDevices?.getDisplayMedia) {
            try {
              displayStream = await navigator.mediaDevices.getDisplayMedia({
                video: {
                  frameRate: { ideal: 24, max: 30 },
                },
                audio: false,
              });
              displayStreamRef.current = displayStream;
              usedSource = 'display';
            } catch (displayErr) {
              const errName = (displayErr as { name?: string } | null)?.name || '';
              const errMsg = (displayErr as { message?: string } | null)?.message?.toLowerCase() || '';
              const userCancelled =
                errName === 'AbortError' ||
                (errName === 'NotAllowedError' && !errMsg.includes('permissions policy') && !errMsg.includes('disallowed'));

              if (!userCancelled && supportsCanvasCapture) {
                boardStream = createBoardCanvasStream();
                usedSource = 'board';
              } else if (userCancelled) {
                throw displayErr;
              } else {
                throw displayErr;
              }
            }
          } else if (supportsCanvasCapture) {
            boardStream = createBoardCanvasStream();
            usedSource = 'board';
          }

          if (!displayStream && !boardStream) {
            setRecordError(
              "La capture vidéo n'est pas supportée sur ce navigateur. Utilisez l'enregistrement audio."
            );
            return;
          }
        }

        const mixedAudioStream = await getMixedAudioStream();
        const combinedTracks: MediaStreamTrack[] = [];

        if (displayStream) {
          combinedTracks.push(...displayStream.getVideoTracks());
        } else if (boardStream) {
          combinedTracks.push(...boardStream.getVideoTracks());
        }
        if (mixedAudioStream) {
          combinedTracks.push(...mixedAudioStream.getAudioTracks());
        }

        if (combinedTracks.length === 0) {
          cleanupStreams();
          setRecordError('Aucune piste vidéo ou audio disponible pour démarrer l’enregistrement.');
          return;
        }

        const combinedStream = new MediaStream(combinedTracks);
        const { mimeType, ext } = pickSupportedMimeType(mode);
        extensionRef.current = ext;
        mimeTypeRef.current = mimeType || (mode === 'video' ? 'video/webm' : 'audio/webm');

        const recorderOptions: MediaRecorderOptions = {
          audioBitsPerSecond: 128_000,
        };
        if (mimeType) {
          recorderOptions.mimeType = mimeType;
        }
        if (mode === 'video') {
          recorderOptions.videoBitsPerSecond = 2_500_000;
        }

        let recorder: MediaRecorder;
        try {
          recorder = new MediaRecorder(combinedStream, recorderOptions);
        } catch {
          recorder = mimeType
            ? new MediaRecorder(combinedStream, { mimeType })
            : new MediaRecorder(combinedStream);
        }

        chunksRef.current = [];
        recorder.ondataavailable = (event: BlobEvent) => {
          if (event.data && event.data.size > 0) {
            chunksRef.current.push(event.data);
          }
        };

        recorder.onerror = () => {
          setRecordError("Une erreur est survenue pendant l'enregistrement.");
          cleanupStreams();
          recorderRef.current = null;
          setRecordingState('idle');
        };

        recorder.onstop = () => {
          const chunks = chunksRef.current;
          chunksRef.current = [];
          const finalType = recorder.mimeType || mimeTypeRef.current;
          cleanupStreams();
          recorderRef.current = null;
          setRecordingState('idle');
          setElapsedSec(0);
          if (chunks.length > 0) {
            const blob = new Blob(chunks, { type: finalType });
            triggerDownload(blob, extensionRef.current);
          }
        };

        if (displayStream) {
          const [videoTrack] = displayStream.getVideoTracks();
          if (videoTrack) {
            videoTrack.onended = () => {
              if (recorderRef.current && recorderRef.current.state !== 'inactive') {
                try {
                  recorderRef.current.stop();
                } catch {
                  // Ignore if already stopped
                }
              }
            };
          }
        }

        recorderRef.current = recorder;
        setRecordingMode(mode);
        setVideoCaptureSource(usedSource);
        setElapsedSec(0);
        recorder.start(1000);
        setRecordingState('recording');
        startTimer();
      } catch (err) {
        cleanupStreams();
        recorderRef.current = null;
        setRecordingState('idle');
        const message = err instanceof Error ? err.message : '';
        if (
          message.toLowerCase().includes('permission') ||
          message.toLowerCase().includes('denied') ||
          message.toLowerCase().includes('cancel')
        ) {
          setRecordError('Capture annulée.');
        } else {
          setRecordError("Impossible de démarrer l'enregistrement sur cet appareil.");
        }
      }
    },
    [
      cleanupStreams,
      createBoardCanvasStream,
      getMixedAudioStream,
      startTimer,
      supportsCanvasCapture,
      supportsDisplayCapture,
      supportsRecording,
      triggerDownload,
    ]
  );

  const pauseRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== 'recording') return;
    try {
      recorder.pause();
      stopTimer();
      setRecordingState('paused');
    } catch {
      // Ignore unsupported pause
    }
  }, [stopTimer]);

  const resumeRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== 'paused') return;
    try {
      recorder.resume();
      startTimer();
      setRecordingState('recording');
    } catch {
      // Ignore unsupported resume
    }
  }, [startTimer]);

  // Clean up cleanly if the user leaves the classroom or unmounts
  useEffect(() => {
    if (!roomCode && recorderRef.current && recorderRef.current.state !== 'inactive') {
      stopAndDownload();
    }
  }, [roomCode, stopAndDownload]);

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          cleanupStreams();
        }
      } else {
        cleanupStreams();
      }
    };
  }, [cleanupStreams]);

  return {
    recordingState,
    recordingMode,
    videoCaptureSource,
    elapsedSec,
    recordError,
    lastDownloadedFile,
    supportsRecording,
    supportsDisplayCapture,
    supportsCanvasCapture,
    supportsVideoCapture,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopAndDownload,
    clearRecordNotice: () => {
      setRecordError(null);
      setLastDownloadedFile(null);
    },
  };
}
