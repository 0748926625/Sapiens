import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Film, Link2, Upload, X, Youtube } from 'lucide-react';
import { formatBytesFr } from '../utils/imageCompress';
import { apiUrl } from '../utils/serverUrl';

interface VideoBoardPickerModalProps {
  open: boolean;
  roomCode: string;
  teacherMediaToken: string | null;
  onClose: () => void;
  onPublishUploadedVideo: (videoId: string, title: string) => void;
  onPublishLinkVideo: (url: string, title: string, kind: 'youtube' | 'external') => void;
}

const MAX_UPLOAD_BYTES = 120 * 1024 * 1024;

const extractYoutubeId = (rawUrl: string): string | null => {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
      const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (
      host === 'youtube.com' ||
      host.endsWith('.youtube.com') ||
      host === 'youtube-nocookie.com' ||
      host.endsWith('.youtube-nocookie.com')
    ) {
      const v = parsed.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') &&
        /^[A-Za-z0-9_-]{11}$/.test(parts[1])
      ) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }
  return null;
};

const isSafeHttpsUrl = (rawUrl: string): boolean => {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

export const VideoBoardPickerModal: React.FC<VideoBoardPickerModalProps> = ({
  open,
  roomCode,
  teacherMediaToken,
  onClose,
  onPublishUploadedVideo,
  onPublishLinkVideo,
}) => {
  const [sourceTab, setSourceTab] = useState<'file' | 'link'>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [titleInput, setTitleInput] = useState('');
  const [linkInput, setLinkInput] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadedBytes, setUploadedBytes] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);

  const detectedYoutubeId = useMemo(() => extractYoutubeId(linkInput), [linkInput]);
  const linkValid = useMemo(() => {
    if (!linkInput.trim()) return false;
    return Boolean(detectedYoutubeId) || isSafeHttpsUrl(linkInput);
  }, [detectedYoutubeId, linkInput]);

  if (!open) return null;

  const handleClose = () => {
    if (xhrRef.current) {
      try {
        xhrRef.current.abort();
      } catch {
        // ignore
      }
      xhrRef.current = null;
    }
    setUploading(false);
    setUploadProgress(0);
    setErrorMsg(null);
    onClose();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size <= 0) {
      setErrorMsg('Ce fichier vidéo est vide.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorMsg(
        `Vidéo trop lourde (${formatBytesFr(file.size)}). Limite maximale : 120 Mo.`
      );
      return;
    }

    const looksLikeVideo =
      file.type.startsWith('video/') ||
      /\.(mp4|webm|mov|m4v|ogv|ogg|mkv)$/i.test(file.name);
    if (!looksLikeVideo) {
      setErrorMsg('Format non reconnu. Choisis un fichier MP4, WebM, MOV ou OGG.');
      return;
    }

    setSelectedFile(file);
    if (!titleInput.trim()) {
      const cleanedName = file.name.replace(/\.[^.]+$/, '').slice(0, 80);
      setTitleInput(cleanedName);
    }
  };

  const handleUploadAndPublish = () => {
    if (!selectedFile || uploading) return;
    setErrorMsg(null);
    setUploading(true);
    setUploadProgress(0);
    setUploadedBytes(0);

    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    const endpoint = apiUrl(`/api/classroom/video?roomCode=${encodeURIComponent(roomCode)}`);
    xhr.open('POST', endpoint, true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    if (teacherMediaToken) {
      xhr.setRequestHeader('X-Teacher-Media-Token', teacherMediaToken);
    }
    xhr.setRequestHeader('Content-Type', selectedFile.type || 'video/mp4');

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        setUploadedBytes(ev.loaded);
        setUploadProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      xhrRef.current = null;
      setUploading(false);
      let parsed: { ok?: boolean; videoId?: string; error?: string } | null = null;
      try {
        parsed = JSON.parse(xhr.responseText) as {
          ok?: boolean;
          videoId?: string;
          error?: string;
        };
      } catch {
        parsed = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && parsed?.ok && parsed.videoId) {
        const finalTitle =
          titleInput.trim() || selectedFile.name.replace(/\.[^.]+$/, '') || 'Vidéo du cours';
        onPublishUploadedVideo(parsed.videoId, finalTitle);
        setSelectedFile(null);
        setTitleInput('');
        setUploadProgress(0);
        onClose();
        return;
      }
      setErrorMsg(
        parsed?.error || `Échec de l’envoi vidéo (code ${xhr.status || 'réseau'}).`
      );
    };

    xhr.onerror = () => {
      xhrRef.current = null;
      setUploading(false);
      setErrorMsg('Connexion interrompue pendant l’envoi de la vidéo.');
    };

    xhr.send(selectedFile);
  };

  const handlePublishLink = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmed = linkInput.trim();
    if (!linkValid) {
      setErrorMsg('Saisis un lien YouTube valide ou une adresse vidéo https:// directe (.mp4, .webm).');
      return;
    }
    const kind = detectedYoutubeId ? 'youtube' : 'external';
    const finalTitle =
      titleInput.trim() || (kind === 'youtube' ? 'Vidéo YouTube' : 'Vidéo en ligne');
    onPublishLinkVideo(trimmed, finalTitle, kind);
    setLinkInput('');
    setTitleInput('');
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="video-board-picker-title"
      data-no-board-swipe="true"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#131C31] border border-[#26334D] shadow-2xl p-5 sm:p-6 space-y-4 text-[#F8FAFC]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#26334D]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0284C7]/20 border border-[#38BDF8]/40 flex items-center justify-center text-[#38BDF8] shrink-0">
              <Film className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="video-board-picker-title" className="text-base font-bold text-white truncate">
                Charger une vidéo au tableau
              </h3>
              <p className="text-xs text-[#94A3B8]">
                Lecture synchronisée avec toute la classe · Capture d’image instantanée
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fermer"
            className="p-1.5 rounded-lg bg-[#1E293B] hover:bg-[#334155] text-[#94A3B8] hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source tabs */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#0B1120] border border-[#26334D]">
          <button
            type="button"
            disabled={uploading}
            onClick={() => {
              setSourceTab('file');
              setErrorMsg(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
              sourceTab === 'file'
                ? 'bg-[#0284C7] text-white'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            <Upload className="w-3.5 h-3.5 shrink-0" />
            <span>Fichier vidéo (PC / Mobile)</span>
          </button>
          <button
            type="button"
            disabled={uploading}
            onClick={() => {
              setSourceTab('link');
              setErrorMsg(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
              sourceTab === 'link'
                ? 'bg-[#0284C7] text-white'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span>Lien YouTube / Web</span>
          </button>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="board-video-title-input"
            className="block text-xs font-semibold text-[#CBD5E1]"
          >
            Titre affiché au tableau (optionnel)
          </label>
          <input
            id="board-video-title-input"
            type="text"
            maxLength={100}
            disabled={uploading}
            value={titleInput}
            onChange={(e) => setTitleInput(e.target.value)}
            placeholder="Ex. : Démonstration Thalès · Correction vidéo"
            className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm text-white placeholder:text-[#64748B]"
          />
        </div>

        {sourceTab === 'file' ? (
          <div className="space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/ogg,.mp4,.webm,.mov,.ogv,.m4v"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="w-full rounded-xl border-2 border-dashed border-[#334155] hover:border-[#38BDF8] bg-[#0B1120]/80 px-4 py-6 text-center space-y-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              <Upload className="w-7 h-7 text-[#38BDF8] mx-auto" />
              {selectedFile ? (
                <div className="space-y-0.5">
                  <p className="text-xs sm:text-sm font-bold text-white truncate max-w-full px-2">
                    {selectedFile.name}
                  </p>
                  <p className="text-[11px] text-[#34D399] font-medium tabular-nums">
                    {formatBytesFr(selectedFile.size)} · Prêt à diffuser
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <p className="text-xs sm:text-sm font-bold text-[#E2E8F0]">
                    Choisir une vidéo sur votre appareil
                  </p>
                  <p className="text-[11px] text-[#94A3B8]">
                    MP4, WebM, MOV ou OGG · Jusqu’à 120 Mo
                  </p>
                </div>
              )}
            </button>

            {uploading && (
              <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#CBD5E1] font-medium">Envoi vers le tableau…</span>
                  <span className="font-bold text-[#38BDF8] tabular-nums">
                    {uploadProgress}%
                    {selectedFile
                      ? ` (${formatBytesFr(uploadedBytes)} / ${formatBytesFr(selectedFile.size)})`
                      : ''}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#1E293B] overflow-hidden">
                  <div
                    className="h-full bg-[#0EA5E9] transition-all duration-150"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-xl bg-[#7F1D1D]/30 border border-[#EF4444]/40 px-3 py-2 text-xs text-[#FECACA]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#F87171]" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-xl bg-[#1E293B] hover:bg-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={!selectedFile || uploading}
                onClick={handleUploadAndPublish}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] disabled:opacity-50 text-xs font-bold text-white whitespace-nowrap cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{uploading ? 'Chargement…' : 'Afficher au tableau'}</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handlePublishLink} className="space-y-3">
            <div className="space-y-1.5">
              <label
                htmlFor="board-video-url-input"
                className="block text-xs font-semibold text-[#CBD5E1]"
              >
                Adresse YouTube ou fichier vidéo (.mp4 / .webm)
              </label>
              <input
                id="board-video-url-input"
                type="url"
                value={linkInput}
                onChange={(e) => {
                  setLinkInput(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder="https://www.youtube.com/watch?v=... ou https://.../cours.mp4"
                className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm text-white placeholder:text-[#64748B]"
              />
            </div>

            {detectedYoutubeId && (
              <div className="flex items-center gap-2 rounded-xl bg-[#0C4A6E]/30 border border-[#38BDF8]/40 px-3 py-2 text-xs text-[#BAE6FD]">
                <Youtube className="w-4 h-4 text-[#F87171] shrink-0" />
                <span>Vidéo YouTube détectée · Lecteur intégré prêt</span>
              </div>
            )}

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-xl bg-[#7F1D1D]/30 border border-[#EF4444]/40 px-3 py-2 text-xs text-[#FECACA]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#F87171]" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-xl bg-[#1E293B] hover:bg-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={!linkValid}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] disabled:opacity-50 text-xs font-bold text-white whitespace-nowrap cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>Partager au tableau</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
