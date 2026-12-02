import React from 'react';
import { Mic, Send, Square, Trash2, Volume2 } from 'lucide-react';
import { useVoiceNoteRecorder } from '../hooks/useVoiceNoteRecorder';

const formatSec = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
};

interface VoiceNoteTriggerProps {
  onSendVoiceNote: (audioData: string, durationSec: number) => boolean | void;
  buttonLabel?: string;
  compact?: boolean;
  disabled?: boolean;
}

export const VoiceNoteControls: React.FC<VoiceNoteTriggerProps> = ({
  onSendVoiceNote,
  buttonLabel = 'Note vocale',
  compact = false,
  disabled = false,
}) => {
  const {
    isSupported,
    status,
    elapsedSec,
    maxDurationSec,
    previewData,
    error,
    setError,
    startRecording,
    stopForPreview,
    finalizeForSend,
    discardRecording,
  } = useVoiceNoteRecorder();

  const handleDirectSend = async () => {
    const res = await finalizeForSend();
    if (!res) return;
    onSendVoiceNote(res.audioData, res.durationSec);
  };

  return (
    <div className="space-y-1.5">
      {status === 'idle' && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => void startRecording()}
          title="Enregistrer une question ou réponse en note vocale (sans appel direct)"
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#38BDF8]/50 bg-[#0C4A6E]/55 hover:bg-[#0284C7] text-[#E0F2FE] hover:text-white font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 ${
            compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs'
          }`}
        >
          <Mic className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
          <span>{buttonLabel}</span>
        </button>
      )}

      {status === 'recording' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#450A0A]/80 border border-[#EF4444]/80 px-2.5 py-1.5 text-xs">
          <div className="flex items-center gap-2 text-[#FECACA] font-bold">
            <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444] animate-pulse shrink-0" />
            <span className="font-mono tabular-nums">
              {formatSec(elapsedSec)} / {formatSec(maxDurationSec)}
            </span>
            <span
              title="Filtre studio actif : passe-haut, anti-boue, présence vocale, dé-esseur et compresseur dynamique"
              className="text-[9px] uppercase tracking-wider font-extrabold text-[#38BDF8] bg-[#0369A1]/40 border border-[#38BDF8]/40 px-1.5 py-0.5 rounded"
            >
              Podcast HD
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={stopForPreview}
              title="Arrêter pour écouter avant d’envoyer"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#1E293B] hover:bg-[#334155] border border-[#475569] text-[#E2E8F0] text-[11px] font-bold cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Écouter</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDirectSend()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#059669] hover:bg-[#10B981] text-white text-[11px] font-bold cursor-pointer"
            >
              <Send className="w-3 h-3" />
              <span>Envoyer</span>
            </button>
            <button
              type="button"
              onClick={discardRecording}
              title="Annuler la note vocale"
              aria-label="Annuler la note vocale"
              className="p-1 rounded-lg bg-[#0B1120] hover:bg-[#1E293B] text-[#FCA5A5] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {status === 'preview' && previewData && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#0F172A] border border-[#38BDF8]/60 px-2.5 py-2 text-xs">
          <audio
            controls
            preload="metadata"
            src={previewData.audioData}
            className="h-8 flex-1 min-w-[160px]"
          />
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleDirectSend()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#059669] hover:bg-[#10B981] text-white text-[11px] font-bold cursor-pointer"
            >
              <Send className="w-3 h-3" />
              <span>Envoyer ({previewData.durationSec}s)</span>
            </button>
            <button
              type="button"
              onClick={discardRecording}
              title="Supprimer cette note vocale"
              aria-label="Supprimer cette note vocale"
              className="p-1.5 rounded-lg bg-[#1E293B] hover:bg-[#DC2626] text-[#CBD5E1] hover:text-white cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-[#450A0A]/80 border border-[#EF4444]/60 px-2.5 py-1 text-[11px] text-[#FECACA]">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-[#FCA5A5] hover:text-white font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
};

interface VoiceNotePlayerProps {
  audioData?: string;
  durationSec?: number;
}

export const VoiceNotePlayer: React.FC<VoiceNotePlayerProps> = ({ audioData, durationSec }) => {
  if (!audioData || !audioData.startsWith('data:audio/')) {
    return null;
  }

  return (
    <div className="mt-1.5 rounded-lg bg-[#0B1120]/75 border border-[#334155] p-1.5 space-y-1">
      <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[#7DD3FC]">
        <Volume2 className="w-3 h-3 shrink-0" />
        <span>
          Note vocale{typeof durationSec === 'number' && durationSec > 0 ? ` · ${durationSec}s` : ''}
        </span>
      </div>
      <audio controls preload="metadata" src={audioData} className="w-full h-8" />
    </div>
  );
};
