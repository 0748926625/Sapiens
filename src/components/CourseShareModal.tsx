import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  Link2,
  Lock,
  Mail,
  MessageCircle,
  Send,
  Share2,
  X,
} from 'lucide-react';
import {
  formatCourseDuration,
  formatCourseStartLabel,
} from '../utils/scheduleFormat';

interface CourseShareModalProps {
  open: boolean;
  roomCode: string;
  roomTitle: string;
  teacherName: string;
  isOpenClass: boolean;
  scheduledStartAt?: number | null;
  plannedDurationMin?: number | null;
  shareUrl: string;
  onClose: () => void;
}

export const CourseShareModal: React.FC<CourseShareModalProps> = ({
  open,
  roomCode,
  roomTitle,
  teacherName,
  isOpenClass,
  scheduledStartAt,
  plannedDurationMin,
  shareUrl,
  onClose,
}) => {
  const [copiedPart, setCopiedPart] = useState<'link' | 'message' | 'code' | null>(null);
  const [includeCodeInMsg, setIncludeCodeInMsg] = useState(!isOpenClass);
  const [customNote, setCustomNote] = useState('');

  useEffect(() => {
    setIncludeCodeInMsg(!isOpenClass);
  }, [isOpenClass, roomCode]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const shareMessage = useMemo(() => {
    const parts: string[] = [];
    parts.push(`Cours en direct avec ${teacherName} : « ${roomTitle} »`);

    const meta: string[] = [];
    if (scheduledStartAt && scheduledStartAt > Date.now()) {
      meta.push(`Début : ${formatCourseStartLabel(scheduledStartAt)}`);
    }
    if (plannedDurationMin) {
      meta.push(`Durée : ${formatCourseDuration(plannedDurationMin)}`);
    }
    meta.push(
      isOpenClass
        ? 'Accès libre sans code'
        : includeCodeInMsg
          ? `Code classe : ${roomCode}`
          : 'Accès via lien direct'
    );
    parts.push(meta.join(' · '));

    const trimmedNote = customNote.trim();
    if (trimmedNote) {
      parts.push(trimmedNote);
    }

    parts.push(`Rejoindre le cours : ${shareUrl}`);
    return parts.join('\n');
  }, [
    teacherName,
    roomTitle,
    scheduledStartAt,
    plannedDurationMin,
    isOpenClass,
    includeCodeInMsg,
    roomCode,
    customNote,
    shareUrl,
  ]);

  if (!open) return null;

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const copyText = async (text: string, part: 'link' | 'message' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPart(part);
      window.setTimeout(() => setCopiedPart(null), 2000);
    } catch {
      // Fallback: ignore if clipboard blocked
    }
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    try {
      await navigator.share({
        title: `${roomTitle} · SAPIENS`,
        text: shareMessage,
        url: shareUrl,
      });
    } catch {
      // User cancelled native share sheet
    }
  };

  const encodedMsg = encodeURIComponent(shareMessage);
  const encodedUrl = encodeURIComponent(shareUrl);
  const encodedSubject = encodeURIComponent(`Invitation au cours : ${roomTitle}`);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="course-share-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[90dvh] rounded-2xl bg-[#131C31] border border-[#26334D] shadow-2xl flex flex-col overflow-hidden text-[#F8FAFC]"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 bg-[#162038] border-b border-[#26334D] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#0C4A6E]/70 border border-[#38BDF8]/45 flex items-center justify-center shrink-0">
              <Share2 className="w-5 h-5 text-[#38BDF8]" />
            </div>
            <div className="min-w-0">
              <h2
                id="course-share-modal-title"
                className="text-base sm:text-lg font-display font-bold text-[#F8FAFC] truncate"
              >
                Partager l&apos;accès direct au cours
              </h2>
              <p className="text-xs text-[#94A3B8] truncate">
                {roomTitle} · {isOpenClass ? 'Salon ouvert' : `Code ${roomCode}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-2 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-[#CBD5E1] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Direct Link Box */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="direct-course-share-url"
                className="text-xs font-bold text-[#E2E8F0] inline-flex items-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>Lien direct d&apos;accès élève</span>
              </label>
              <span className="text-[11px] text-[#94A3B8] inline-flex items-center gap-1">
                {isOpenClass ? (
                  <>
                    <Globe className="w-3 h-3 text-[#34D399]" />
                    <span>Salon ouvert</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3 h-3 text-[#FBBF24]" />
                    <span>Code pré-rempli ({roomCode})</span>
                  </>
                )}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="direct-course-share-url"
                type="text"
                readOnly
                value={shareUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none font-mono text-xs text-[#38BDF8] select-all"
              />
              <button
                type="button"
                onClick={() => void copyText(shareUrl, 'link')}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                {copiedPart === 'link' ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Lien copié !</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copier le lien</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Ready-to-share message */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#E2E8F0]">
                Message prêt à partager (réseaux &amp; messageries)
              </span>
              {!isOpenClass && (
                <button
                  type="button"
                  onClick={() => setIncludeCodeInMsg((p) => !p)}
                  className="text-[11px] font-semibold text-[#38BDF8] hover:underline cursor-pointer"
                >
                  {includeCodeInMsg ? 'Masquer le code écrit' : 'Afficher le code écrit'}
                </button>
              )}
            </div>

            <input
              type="text"
              maxLength={140}
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="Ajouter un mot (optionnel, ex. : Prenez votre cahier et stylo)"
              className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs text-[#F8FAFC] placeholder:text-[#64748B]"
            />

            <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3 text-xs text-[#CBD5E1] whitespace-pre-wrap leading-relaxed select-all">
              {shareMessage}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void copyText(shareMessage, 'message')}
                className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs font-bold text-[#F8FAFC] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedPart === 'message' ? (
                  <>
                    <Check className="w-4 h-4 text-[#34D399]" />
                    <span>Message copié !</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-[#38BDF8]" />
                    <span>Copier le message + lien</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => void copyText(roomCode, 'code')}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-mono font-bold text-[#FBBF24] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedPart === 'code' ? (
                  <Check className="w-3.5 h-3.5 text-[#34D399]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>Code : {roomCode}</span>
              </button>
            </div>
          </div>

          {/* Direct Share Targets */}
          <div className="space-y-2.5 pt-1 border-t border-[#26334D]">
            <span className="block text-xs font-bold text-[#94A3B8]">
              Partager en un clic sur :
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <a
                href={`https://wa.me/?text=${encodedMsg}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-3 py-2 rounded-xl bg-[#064E3B]/65 hover:bg-[#059669] border border-[#10B981]/50 text-xs font-bold text-[#ECFDF5] inline-flex items-center justify-center gap-2 transition-colors"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>WhatsApp</span>
              </a>
              <a
                href={`https://t.me/share/url?url=${encodedUrl}&text=${encodeURIComponent(
                  `Cours en direct : « ${roomTitle} » (${isOpenClass ? 'sans code' : `code ${roomCode}`})`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-3 py-2 rounded-xl bg-[#0C4A6E]/65 hover:bg-[#0284C7] border border-[#38BDF8]/50 text-xs font-bold text-[#E0F2FE] inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Send className="w-4 h-4 shrink-0" />
                <span>Telegram</span>
              </a>
              <a
                href={`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-3 py-2 rounded-xl bg-[#1E3A8A]/65 hover:bg-[#2563EB] border border-[#60A5FA]/45 text-xs font-bold text-[#DBEAFE] inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Globe className="w-4 h-4 shrink-0" />
                <span>Facebook</span>
              </a>
              <a
                href={`https://twitter.com/intent/tweet?text=${encodedMsg}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-3 py-2 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-bold text-[#F8FAFC] inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Share2 className="w-4 h-4 shrink-0 text-[#94A3B8]" />
                <span>X / Twitter</span>
              </a>
              <a
                href={`mailto:?subject=${encodedSubject}&body=${encodedMsg}`}
                className="min-h-[42px] px-3 py-2 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-bold text-[#F8FAFC] inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Mail className="w-4 h-4 shrink-0 text-[#38BDF8]" />
                <span>E-mail</span>
              </a>
              {canNativeShare && (
                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="min-h-[42px] px-3 py-2 rounded-xl bg-[#4C1D95]/70 hover:bg-[#7C3AED] border border-[#A78BFA]/50 text-xs font-bold text-white inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Share2 className="w-4 h-4 shrink-0" />
                  <span>Autres applis…</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
