import { useCallback, useEffect, useRef, useState } from 'react';

export type VoiceNoteStatus = 'idle' | 'recording' | 'preview';

export interface VoiceNoteResult {
  audioData: string;
  durationSec: number;
}

const MAX_VOICE_DURATION_SEC = 60;
const MAX_VOICE_NOTE_CHARS = 880_000;

const isIosDevice = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
};

const pickVoiceMimeType = (): string => {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = isIosDevice()
    ? [
        'audio/mp4',
        'audio/aac',
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
      ]
    : [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
        'audio/ogg',
      ];
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime)) ?? '';
};

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:audio/')) {
        resolve(reader.result);
      } else {
        reject(new Error('Format audio invalide.'));
      }
    };
    reader.onerror = () => reject(new Error('Lecture audio impossible.'));
    reader.readAsDataURL(blob);
  });

const getVoiceMicErrorMessage = (err: unknown): string => {
  const name = (err as { name?: string } | null)?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Autorisation micro refusée : autorise le microphone dans ton navigateur.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Aucun microphone détecté sur cet appareil.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Microphone occupé par une autre application.';
  }
  if (name === 'SecurityError') {
    return 'Le micro nécessite une connexion sécurisée (HTTPS).';
  }
  return 'Impossible d’enregistrer une note vocale sur cet appareil.';
};

export const useVoiceNoteRecorder = () => {
  const [status, setStatus] = useState<VoiceNoteStatus>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [previewData, setPreviewData] = useState<VoiceNoteResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const pendingActionRef = useRef<'preview' | 'send' | 'discard'>('preview');
  const pendingResolveRef = useRef<((res: VoiceNoteResult | null) => void) | null>(null);

  const isSupported =
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  const cleanupMedia = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
    chunksRef.current = [];
  }, []);

  const discardRecording = useCallback(() => {
    pendingActionRef.current = 'discard';
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        cleanupMedia();
      }
    } else {
      cleanupMedia();
    }
    if (pendingResolveRef.current) {
      pendingResolveRef.current(null);
      pendingResolveRef.current = null;
    }
    setStatus('idle');
    setElapsedSec(0);
    setPreviewData(null);
    setError(null);
  }, [cleanupMedia]);

  useEffect(() => {
    return () => {
      cleanupMedia();
    };
  }, [cleanupMedia]);

  const startRecording = useCallback(async () => {
    if (!isSupported) {
      setError('L’enregistrement vocal n’est pas supporté par ce navigateur.');
      return false;
    }

    setError(null);
    setPreviewData(null);
    cleanupMedia();

    let stream: MediaStream;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
      } catch (err) {
        const name = (err as { name?: string } | null)?.name || '';
        if (
          name === 'NotAllowedError' ||
          name === 'PermissionDeniedError' ||
          name === 'SecurityError' ||
          name === 'NotFoundError' ||
          name === 'DevicesNotFoundError'
        ) {
          throw err;
        }
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      }
    } catch (err) {
      setError(getVoiceMicErrorMessage(err));
      return false;
    }

    try {
      const mimeType = pickVoiceMimeType();
      const options: MediaRecorderOptions = { audioBitsPerSecond: 32_000 };
      if (mimeType) options.mimeType = mimeType;

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, options);
      } catch {
        recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      }

      streamRef.current = stream;
      recorderRef.current = recorder;
      chunksRef.current = [];
      pendingActionRef.current = 'preview';
      startedAtRef.current = Date.now();
      setElapsedSec(0);
      setStatus('recording');

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onerror = () => {
        cleanupMedia();
        setStatus('idle');
        setError('Erreur pendant l’enregistrement de la note vocale.');
        if (pendingResolveRef.current) {
          pendingResolveRef.current(null);
          pendingResolveRef.current = null;
        }
      };

      recorder.onstop = async () => {
        const action = pendingActionRef.current;
        const durationSec = Math.max(
          1,
          Math.min(MAX_VOICE_DURATION_SEC, Math.round((Date.now() - startedAtRef.current) / 1000))
        );
        const blobType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: blobType });
        cleanupMedia();

        if (action === 'discard') {
          setStatus('idle');
          setPreviewData(null);
          if (pendingResolveRef.current) {
            pendingResolveRef.current(null);
            pendingResolveRef.current = null;
          }
          return;
        }

        if (blob.size < 250) {
          setStatus('idle');
          setError('Note vocale trop courte : maintiens un peu plus longtemps.');
          if (pendingResolveRef.current) {
            pendingResolveRef.current(null);
            pendingResolveRef.current = null;
          }
          return;
        }

        try {
          const dataUrl = await blobToDataUrl(blob);
          if (dataUrl.length > MAX_VOICE_NOTE_CHARS) {
            setStatus('idle');
            setError('Note vocale trop lourde : essaie un message plus court (max 45-60s).');
            if (pendingResolveRef.current) {
              pendingResolveRef.current(null);
              pendingResolveRef.current = null;
            }
            return;
          }

          const result: VoiceNoteResult = { audioData: dataUrl, durationSec };
          if (action === 'send' && pendingResolveRef.current) {
            const resolver = pendingResolveRef.current;
            pendingResolveRef.current = null;
            setStatus('idle');
            setElapsedSec(0);
            setPreviewData(null);
            resolver(result);
            return;
          }

          setPreviewData(result);
          setStatus('preview');
          if (pendingResolveRef.current) {
            const resolver = pendingResolveRef.current;
            pendingResolveRef.current = null;
            resolver(result);
          }
        } catch {
          setStatus('idle');
          setError('Impossible de préparer la note vocale.');
          if (pendingResolveRef.current) {
            pendingResolveRef.current(null);
            pendingResolveRef.current = null;
          }
        }
      };

      recorder.start(250);
      timerRef.current = window.setInterval(() => {
        const secs = Math.floor((Date.now() - startedAtRef.current) / 1000);
        setElapsedSec(secs);
        if (secs >= MAX_VOICE_DURATION_SEC && recorder.state === 'recording') {
          pendingActionRef.current = 'preview';
          try {
            recorder.stop();
          } catch {
            cleanupMedia();
          }
        }
      }, 250);

      return true;
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      cleanupMedia();
      setStatus('idle');
      setError('Impossible de démarrer la note vocale sur ce navigateur.');
      return false;
    }
  }, [cleanupMedia, isSupported]);

  const stopForPreview = useCallback(() => {
    const rec = recorderRef.current;
    if (!rec || rec.state !== 'recording') return;
    pendingActionRef.current = 'preview';
    try {
      rec.stop();
    } catch {
      cleanupMedia();
      setStatus('idle');
    }
  }, [cleanupMedia]);

  const finalizeForSend = useCallback(async (): Promise<VoiceNoteResult | null> => {
    if (previewData) {
      const res = previewData;
      setPreviewData(null);
      setStatus('idle');
      setElapsedSec(0);
      return res;
    }
    const rec = recorderRef.current;
    if (!rec || rec.state !== 'recording') return null;
    pendingActionRef.current = 'send';
    return new Promise<VoiceNoteResult | null>((resolve) => {
      pendingResolveRef.current = resolve;
      try {
        rec.stop();
      } catch {
        pendingResolveRef.current = null;
        cleanupMedia();
        setStatus('idle');
        resolve(null);
      }
    });
  }, [cleanupMedia, previewData]);

  return {
    isSupported,
    status,
    elapsedSec,
    maxDurationSec: MAX_VOICE_DURATION_SEC,
    previewData,
    error,
    setError,
    startRecording,
    stopForPreview,
    finalizeForSend,
    discardRecording,
  };
};
