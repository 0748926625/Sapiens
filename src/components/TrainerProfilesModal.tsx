import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Film,
  GraduationCap,
  ImagePlus,
  Mail,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  X,
  Youtube,
} from 'lucide-react';
import type { TrainerProfile, TrainerVideoPreview } from '../types/auth';
import { compressImageFile } from '../utils/imageCompress';
import { apiUrl } from '../utils/serverUrl';

interface TrainerProfilesModalProps {
  open: boolean;
  mode: 'directory' | 'editor';
  trainerAuthToken: string | null;
  initialTrainerId?: string | null;
  onClose: () => void;
  onProfileSaved?: (profile: TrainerProfile) => void;
}

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function extractYoutubeIdClient(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (YOUTUBE_ID_RE.test(trimmed)) return trimmed;
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const u = new URL(withProto);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'youtu.be') {
      const seg = u.pathname.split('/').filter(Boolean)[0] ?? '';
      return YOUTUBE_ID_RE.test(seg) ? seg : null;
    }
    if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      const vParam = u.searchParams.get('v') ?? '';
      if (YOUTUBE_ID_RE.test(vParam)) return vParam;
      const parts = u.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') &&
        YOUTUBE_ID_RE.test(parts[1])
      ) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

const getInitials = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'F';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
};

export const TrainerProfilesModal: React.FC<TrainerProfilesModalProps> = ({
  open,
  mode,
  trainerAuthToken,
  initialTrainerId,
  onClose,
  onProfileSaved,
}) => {
  const [activeTab, setActiveTab] = useState<'directory' | 'editor'>(mode);
  const [profiles, setProfiles] = useState<TrainerProfile[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [selectedTrainerId, setSelectedTrainerId] = useState<string | null>(initialTrainerId ?? null);
  const [searchQuery, setSearchQuery] = useState('');
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null);

  // Editor form state
  const [loadingMine, setLoadingMine] = useState(false);
  const [savingMine, setSavingMine] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [editorSuccess, setEditorSuccess] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState('');
  const [headline, setHeadline] = useState('');
  const [subjects, setSubjects] = useState<string[]>([]);
  const [subjectDraft, setSubjectDraft] = useState('');
  const [bio, setBio] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(null);
  const [videos, setVideos] = useState<TrainerVideoPreview[]>([]);
  const [newVideoTitle, setNewVideoTitle] = useState('');
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [compressingAvatar, setCompressingAvatar] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setActiveTab(mode === 'editor' && trainerAuthToken ? 'editor' : 'directory');
    setPlayingVideoId(null);
    setEditorError(null);
    setEditorSuccess(null);
  }, [open, mode, trainerAuthToken]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const loadDirectory = useCallback(async () => {
    setLoadingDirectory(true);
    setDirectoryError(null);
    try {
      const res = await fetch(apiUrl('/api/trainers/profiles'));
      const data = (await res.json()) as { profiles?: TrainerProfile[]; error?: string };
      if (!res.ok || !Array.isArray(data.profiles)) {
        setDirectoryError(data.error || 'Impossible de charger les profils formateurs.');
        return;
      }
      setProfiles(data.profiles);
      setSelectedTrainerId((prev) => {
        if (initialTrainerId && data.profiles!.some((p) => p.trainerId === initialTrainerId)) {
          return initialTrainerId;
        }
        if (prev && data.profiles!.some((p) => p.trainerId === prev)) {
          return prev;
        }
        return data.profiles![0]?.trainerId ?? null;
      });
    } catch {
      setDirectoryError('Connexion au serveur impossible.');
    } finally {
      setLoadingDirectory(false);
    }
  }, [initialTrainerId]);

  const loadMyProfile = useCallback(async () => {
    if (!trainerAuthToken) return;
    setLoadingMine(true);
    setEditorError(null);
    try {
      const res = await fetch(apiUrl('/api/trainer/profile/me'), {
        headers: {
          Authorization: `Bearer ${trainerAuthToken}`,
        },
      });
      const data = (await res.json()) as { profile?: TrainerProfile; error?: string };
      if (!res.ok || !data.profile) {
        setEditorError(data.error || 'Impossible de charger votre profil.');
        return;
      }
      const p = data.profile;
      setDisplayName(p.displayName || '');
      setHeadline(p.headline || '');
      setSubjects(Array.isArray(p.subjects) ? p.subjects : []);
      setBio(p.bio || '');
      setContactInfo(p.contactInfo || '');
      setAvatarDataUrl(p.avatarDataUrl ?? null);
      setVideos(Array.isArray(p.videos) ? p.videos : []);
    } catch {
      setEditorError('Impossible de charger votre profil formateur.');
    } finally {
      setLoadingMine(false);
    }
  }, [trainerAuthToken]);

  useEffect(() => {
    if (!open) return;
    void loadDirectory();
    if (trainerAuthToken) {
      void loadMyProfile();
    }
  }, [open, trainerAuthToken, loadDirectory, loadMyProfile]);

  const filteredProfiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter((p) => {
      const hay = [
        p.displayName,
        p.headline,
        p.formationTitle || '',
        p.bio,
        ...p.subjects,
        ...p.videos.map((v) => v.title),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [profiles, searchQuery]);

  const selectedProfile = useMemo(() => {
    return (
      filteredProfiles.find((p) => p.trainerId === selectedTrainerId) ??
      filteredProfiles[0] ??
      null
    );
  }, [filteredProfiles, selectedTrainerId]);

  if (!open) return null;

  const handleAddSubject = () => {
    const clean = subjectDraft.trim();
    if (!clean) return;
    if (subjects.length >= 6) {
      setEditorError('Maximum 6 matières ou spécialités.');
      return;
    }
    if (!subjects.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setSubjects((prev) => [...prev, clean.slice(0, 32)]);
    }
    setSubjectDraft('');
    setEditorError(null);
  };

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCompressingAvatar(true);
    setEditorError(null);
    try {
      const compressed = await compressImageFile(file, {
        maxDimension: 360,
        quality: 0.78,
      });
      setAvatarDataUrl(compressed);
    } catch (err) {
      setEditorError(err instanceof Error ? err.message : 'Image non valide.');
    } finally {
      setCompressingAvatar(false);
    }
  };

  const handleAddYoutubeVideo = () => {
    setEditorError(null);
    if (videos.length >= 8) {
      setEditorError('Maximum 8 aperçus vidéo YouTube par profil.');
      return;
    }
    const ytId = extractYoutubeIdClient(newVideoUrl);
    if (!ytId) {
      setEditorError(
        'Lien YouTube invalide. Colle une URL youtube.com/watch?v=..., youtu.be/... ou un identifiant à 11 caractères.'
      );
      return;
    }
    if (videos.some((v) => v.youtubeId === ytId)) {
      setEditorError('Cette vidéo YouTube est déjà ajoutée à votre profil.');
      return;
    }
    const cleanTitle = newVideoTitle.trim() || `Aperçu de cours (${videos.length + 1})`;
    const item: TrainerVideoPreview = {
      id: `yt-${ytId}`,
      title: cleanTitle.slice(0, 80),
      youtubeId: ytId,
      url: `https://www.youtube.com/watch?v=${ytId}`,
      addedAt: Date.now(),
    };
    setVideos((prev) => [...prev, item]);
    setNewVideoTitle('');
    setNewVideoUrl('');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trainerAuthToken) return;
    const cleanName = displayName.trim();
    if (cleanName.length < 2) {
      setEditorError('Indiquez votre nom de formateur (2 caractères minimum).');
      return;
    }

    setSavingMine(true);
    setEditorError(null);
    setEditorSuccess(null);
    try {
      const res = await fetch(apiUrl('/api/trainer/profile/me'), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${trainerAuthToken}`,
        },
        body: JSON.stringify({
          displayName: cleanName,
          headline: headline.trim(),
          subjects,
          bio: bio.trim(),
          contactInfo: contactInfo.trim(),
          avatarDataUrl,
          videos: videos.map((v) => ({
            title: v.title,
            url: v.url,
            youtubeId: v.youtubeId,
          })),
        }),
      });
      const data = (await res.json()) as { profile?: TrainerProfile; error?: string };
      if (!res.ok || !data.profile) {
        setEditorError(data.error || 'Échec de l’enregistrement du profil.');
        return;
      }
      setEditorSuccess('Profil et aperçus vidéo enregistrés !');
      onProfileSaved?.(data.profile);
      await loadDirectory();
      setSelectedTrainerId(data.profile.trainerId);
    } catch {
      setEditorError('Impossible de joindre le serveur pour enregistrer le profil.');
    } finally {
      setSavingMine(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Profils des formateurs et aperçus vidéo"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[90dvh] rounded-2xl bg-[#131C31] border border-[#26334D] shadow-2xl flex flex-col overflow-hidden text-[#F8FAFC]"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 bg-[#162038] border-b border-[#26334D] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#4C1D95]/70 border border-[#A78BFA]/45 flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5 text-[#C4B5FD]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-display font-bold text-[#F8FAFC] truncate">
                Formateurs &amp; Aperçus de cours YouTube
              </h2>
              <p className="text-xs text-[#94A3B8] truncate">
                Découvrez les formateurs et visionnez leurs extraits de cours publiés sur YouTube.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {trainerAuthToken && (
              <div className="inline-flex items-center p-0.5 rounded-xl bg-[#0B1120] border border-[#26334D]">
                <button
                  type="button"
                  onClick={() => setActiveTab('directory')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    activeTab === 'directory'
                      ? 'bg-[#0284C7] text-white'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  Répertoire ({profiles.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('editor')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    activeTab === 'editor'
                      ? 'bg-[#7C3AED] text-white'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  Mon profil &amp; vidéos
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer la fenêtre"
              className="p-2 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-[#CBD5E1] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {activeTab === 'directory' ? (
          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
            {/* Left Sidebar List */}
            <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-[#26334D] bg-[#0F172A] flex flex-col min-h-0 max-h-56 md:max-h-none">
              <div className="p-3 border-b border-[#1E293B] shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Rechercher un prof ou une matière…"
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs text-[#F8FAFC] placeholder:text-[#64748B]"
                  />
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2">
                {loadingDirectory ? (
                  <p className="text-xs text-[#94A3B8] text-center py-6">Chargement des profils…</p>
                ) : directoryError ? (
                  <p className="text-xs text-[#FCA5A5] text-center py-6">{directoryError}</p>
                ) : filteredProfiles.length === 0 ? (
                  <p className="text-xs text-[#94A3B8] text-center py-6">
                    Aucun formateur enregistré pour le moment.
                  </p>
                ) : (
                  filteredProfiles.map((prof) => {
                    const active = selectedProfile?.trainerId === prof.trainerId;
                    return (
                      <button
                        key={prof.trainerId}
                        type="button"
                        onClick={() => {
                          setSelectedTrainerId(prof.trainerId);
                          setPlayingVideoId(null);
                        }}
                        className={`w-full text-left rounded-xl p-2.5 border transition-colors flex items-center gap-2.5 cursor-pointer ${
                          active
                            ? 'bg-[#0C4A6E]/55 border-[#38BDF8] text-white'
                            : 'bg-[#131C31] border-[#26334D] hover:border-[#475569] text-[#E2E8F0]'
                        }`}
                      >
                        {prof.avatarDataUrl ? (
                          <img
                            src={prof.avatarDataUrl}
                            alt={prof.displayName}
                            className="w-10 h-10 rounded-xl object-cover border border-[#334155] shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-xl bg-[#4C1D95]/70 border border-[#A78BFA]/50 flex items-center justify-center font-display font-bold text-xs text-[#EDE9FE] shrink-0">
                            {getInitials(prof.displayName)}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-sm font-bold truncate">
                            {prof.displayName}
                          </div>
                          <div className="text-[11px] text-[#94A3B8] truncate">
                            {prof.headline || prof.formationTitle || 'Formateur SAPIENS'}
                          </div>
                          {prof.videos.length > 0 && (
                            <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#FCA5A5] mt-0.5">
                              <Youtube className="w-3 h-3" />
                              <span>
                                {prof.videos.length} aperçu{prof.videos.length > 1 ? 's' : ''} vidéo
                              </span>
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Detail Panel */}
            <div className="md:col-span-8 overflow-y-auto p-4 sm:p-6 space-y-5">
              {selectedProfile ? (
                <>
                  {/* Identity Banner */}
                  <div className="rounded-2xl bg-[#0B1120] border border-[#26334D] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      {selectedProfile.avatarDataUrl ? (
                        <img
                          src={selectedProfile.avatarDataUrl}
                          alt={selectedProfile.displayName}
                          className="w-16 h-16 rounded-2xl object-cover border border-[#38BDF8]/40 shrink-0"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#4C1D95] to-[#0C4A6E] border border-[#A78BFA]/45 flex items-center justify-center font-display font-bold text-xl text-white shrink-0">
                          {getInitials(selectedProfile.displayName)}
                        </div>
                      )}
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-lg sm:text-xl font-display font-bold text-[#F8FAFC] truncate">
                            {selectedProfile.displayName}
                          </h3>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#064E3B]/70 border border-[#10B981]/50 text-[11px] font-semibold text-[#A7F3D0]">
                            <UserCheck className="w-3 h-3" />
                            Vérifié
                          </span>
                        </div>
                        {(selectedProfile.headline || selectedProfile.formationTitle) && (
                          <p className="text-xs sm:text-sm text-[#38BDF8] font-medium">
                            {selectedProfile.headline || selectedProfile.formationTitle}
                          </p>
                        )}
                        {selectedProfile.contactInfo && (
                          <p className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8]">
                            <Mail className="w-3.5 h-3.5 text-[#A78BFA]" />
                            <span>{selectedProfile.contactInfo}</span>
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Subjects */}
                  {selectedProfile.subjects.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedProfile.subjects.map((sub) => (
                        <span
                          key={sub}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#E2E8F0]"
                        >
                          <BookOpen className="w-3 h-3 text-[#38BDF8]" />
                          {sub}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Bio */}
                  <div className="rounded-xl bg-[#0B1120]/80 border border-[#26334D] p-4 space-y-1.5">
                    <div className="text-xs font-bold uppercase tracking-wider text-[#94A3B8]">
                      Présentation
                    </div>
                    <p className="text-xs sm:text-sm text-[#CBD5E1] whitespace-pre-wrap leading-relaxed">
                      {selectedProfile.bio ||
                        'Ce formateur anime des cours en direct sur SAPIENS avec tableau partagé, exercices interactifs et correction personnalisée.'}
                    </p>
                  </div>

                  {/* YouTube Previews */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-display font-bold text-[#F8FAFC] flex items-center gap-2">
                        <Youtube className="w-4 h-4 text-[#EF4444]" />
                        <span>
                          Aperçus de cours sur YouTube ({selectedProfile.videos.length})
                        </span>
                      </h4>
                      <span className="text-[11px] text-[#94A3B8]">
                        Lecture intégrée sans quitter la plateforme
                      </span>
                    </div>

                    {selectedProfile.videos.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#334155] bg-[#0B1120]/50 p-5 text-center text-xs text-[#94A3B8]">
                        Aucun extrait vidéo YouTube ajouté pour le moment sur ce profil.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        {selectedProfile.videos.map((vid) => {
                          const isPlaying = playingVideoId === vid.id;
                          return (
                            <div
                              key={vid.id}
                              className="rounded-xl bg-[#0B1120] border border-[#26334D] overflow-hidden flex flex-col"
                            >
                              <div className="aspect-video bg-black relative">
                                {isPlaying ? (
                                  <iframe
                                    src={`https://www.youtube-nocookie.com/embed/${vid.youtubeId}?autoplay=1&rel=0`}
                                    title={vid.title}
                                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                    allowFullScreen
                                    className="w-full h-full border-0"
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setPlayingVideoId(vid.id)}
                                    className="w-full h-full relative group cursor-pointer"
                                  >
                                    <img
                                      src={`https://i.ytimg.com/vi/${vid.youtubeId}/hqdefault.jpg`}
                                      alt={vid.title}
                                      className="w-full h-full object-cover opacity-85 group-hover:opacity-100 transition-opacity"
                                    />
                                    <div className="absolute inset-0 bg-black/35 group-hover:bg-black/20 flex items-center justify-center transition-colors">
                                      <span className="w-12 h-12 rounded-full bg-[#DC2626] group-hover:bg-[#EF4444] text-white flex items-center justify-center shadow-lg">
                                        <Play className="w-5 h-5 ml-0.5 fill-current" />
                                      </span>
                                    </div>
                                  </button>
                                )}
                              </div>
                              <div className="p-2.5 flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-[#F8FAFC] truncate">
                                  {vid.title}
                                </span>
                                {isPlaying && (
                                  <button
                                    type="button"
                                    onClick={() => setPlayingVideoId(null)}
                                    className="text-[11px] font-semibold text-[#94A3B8] hover:text-white shrink-0 cursor-pointer"
                                  >
                                    Fermer
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="text-center py-12 text-sm text-[#94A3B8]">
                  Sélectionnez un formateur dans la liste pour voir son profil et ses vidéos.
                </div>
              )}
            </div>
          </div>
        ) : (
          /* TRAINER PROFILE EDITOR */
          <form onSubmit={handleSaveProfile} className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-5">
            {loadingMine && (
              <div className="text-xs text-[#94A3B8]">Chargement de votre profil…</div>
            )}

            {editorError && (
              <div
                role="alert"
                className="rounded-xl bg-[#450A0A]/85 border border-[#DC2626]/60 px-3.5 py-2 text-xs text-[#FECACA]"
              >
                {editorError}
              </div>
            )}

            {editorSuccess && (
              <div
                role="status"
                className="rounded-xl bg-[#064E3B]/80 border border-[#10B981]/60 px-3.5 py-2 text-xs font-semibold text-[#A7F3D0] flex items-center gap-2"
              >
                <Check className="w-4 h-4" />
                <span>{editorSuccess}</span>
              </div>
            )}

            {/* Avatar + Basic Info */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
              <div className="md:col-span-4 rounded-xl bg-[#0B1120] border border-[#26334D] p-4 flex flex-col items-center gap-3">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleAvatarSelected}
                />
                {avatarDataUrl ? (
                  <img
                    src={avatarDataUrl}
                    alt={displayName || 'Avatar'}
                    className="w-24 h-24 rounded-2xl object-cover border-2 border-[#38BDF8]/60"
                  />
                ) : (
                  <div className="w-24 h-24 rounded-2xl bg-gradient-to-br from-[#4C1D95] to-[#0C4A6E] border border-[#A78BFA]/50 flex items-center justify-center font-display font-bold text-2xl text-white">
                    {getInitials(displayName || 'Formateur')}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={compressingAvatar}
                    onClick={() => avatarInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs font-semibold text-[#E2E8F0] cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>{compressingAvatar ? 'Traitement…' : 'Photo de profil'}</span>
                  </button>
                  {avatarDataUrl && (
                    <button
                      type="button"
                      onClick={() => setAvatarDataUrl(null)}
                      className="px-2.5 py-1.5 rounded-lg bg-[#450A0A]/70 hover:bg-[#7F1D1D] text-xs font-semibold text-[#FECACA] cursor-pointer"
                    >
                      Retirer
                    </button>
                  )}
                </div>
              </div>

              <div className="md:col-span-8 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="prof-display-name" className="text-xs font-semibold text-[#CBD5E1]">
                      Nom public de formateur *
                    </label>
                    <input
                      id="prof-display-name"
                      type="text"
                      maxLength={50}
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Ex. : Prof. Diallo"
                      className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#A78BFA] outline-none text-sm text-[#F8FAFC]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="prof-contact" className="text-xs font-semibold text-[#CBD5E1]">
                      Contact / réseau (optionnel)
                    </label>
                    <input
                      id="prof-contact"
                      type="text"
                      maxLength={100}
                      value={contactInfo}
                      onChange={(e) => setContactInfo(e.target.value)}
                      placeholder="Email ou lien de contact"
                      className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#A78BFA] outline-none text-sm text-[#F8FAFC]"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="prof-headline" className="text-xs font-semibold text-[#CBD5E1]">
                    Titre / spécialité principale
                  </label>
                  <input
                    id="prof-headline"
                    type="text"
                    maxLength={100}
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    placeholder="Ex. : Mathématiques Collège & Lycée · Prépa Brevet / Bac"
                    className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#A78BFA] outline-none text-sm text-[#F8FAFC]"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="prof-bio" className="text-xs font-semibold text-[#CBD5E1]">
                    Présentation &amp; méthode pédagogique
                  </label>
                  <textarea
                    id="prof-bio"
                    rows={3}
                    maxLength={800}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Décrivez votre parcours, le format de vos séances et vos objectifs pour les élèves…"
                    className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#A78BFA] outline-none text-xs sm:text-sm text-[#F8FAFC] resize-none"
                  />
                </div>
              </div>
            </div>

            {/* Subjects */}
            <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#CBD5E1]">
                  Matières / Thèmes enseignés ({subjects.length}/6)
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {subjects.map((sub) => (
                  <span
                    key={sub}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#E2E8F0]"
                  >
                    <span>{sub}</span>
                    <button
                      type="button"
                      onClick={() => setSubjects((prev) => prev.filter((item) => item !== sub))}
                      aria-label={`Retirer ${sub}`}
                      className="text-[#94A3B8] hover:text-[#FCA5A5] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={32}
                  value={subjectDraft}
                  onChange={(e) => setSubjectDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSubject();
                    }
                  }}
                  placeholder="Ajouter un thème (ex. : Calcul littéral, Philosophie…)"
                  className="flex-1 px-3 py-2 rounded-xl bg-[#131C31] border border-[#334155] text-xs text-[#F8FAFC]"
                />
                <button
                  type="button"
                  onClick={handleAddSubject}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#1E293B] hover:bg-[#334155] border border-[#334155] text-xs font-bold text-[#F8FAFC] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ajouter</span>
                </button>
              </div>
            </div>

            {/* YouTube Previews */}
            <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Film className="w-4 h-4 text-[#EF4444]" />
                  <span className="text-xs sm:text-sm font-bold text-[#F8FAFC]">
                    Aperçus de cours YouTube ({videos.length}/8)
                  </span>
                </div>
                <span className="text-[11px] text-[#94A3B8]">
                  Enregistrez un extrait de cours, publiez-le sur YouTube puis collez son lien ici.
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  maxLength={80}
                  value={newVideoTitle}
                  onChange={(e) => setNewVideoTitle(e.target.value)}
                  placeholder="Titre de l’extrait (ex. : Factoriser en 3 min)"
                  className="sm:col-span-5 px-3 py-2 rounded-xl bg-[#131C31] border border-[#334155] text-xs text-[#F8FAFC]"
                />
                <input
                  type="text"
                  maxLength={200}
                  value={newVideoUrl}
                  onChange={(e) => setNewVideoUrl(e.target.value)}
                  placeholder="Lien YouTube (https://youtu.be/... ou youtube.com/watch?v=...)"
                  className="sm:col-span-5 px-3 py-2 rounded-xl bg-[#131C31] border border-[#334155] text-xs text-[#F8FAFC]"
                />
                <button
                  type="button"
                  onClick={handleAddYoutubeVideo}
                  className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ajouter</span>
                </button>
              </div>

              {videos.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {videos.map((vid) => (
                    <div
                      key={vid.id}
                      className="rounded-xl bg-[#131C31] border border-[#26334D] p-2 flex items-center gap-2.5"
                    >
                      <img
                        src={`https://i.ytimg.com/vi/${vid.youtubeId}/hqdefault.jpg`}
                        alt={vid.title}
                        className="w-20 h-12 rounded-lg object-cover bg-black shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-[#F8FAFC] truncate">{vid.title}</div>
                        <div className="text-[10px] font-mono text-[#94A3B8] truncate">
                          ID : {vid.youtubeId}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setVideos((prev) => prev.filter((item) => item.id !== vid.id))}
                        aria-label={`Supprimer ${vid.title}`}
                        className="p-1.5 rounded-lg bg-[#450A0A]/70 hover:bg-[#7F1D1D] text-[#FECACA] cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
              >
                Fermer
              </button>
              <button
                type="submit"
                disabled={savingMine}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#8B5CF6] disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>{savingMine ? 'Enregistrement…' : 'Enregistrer mon profil'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
