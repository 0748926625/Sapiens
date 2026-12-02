import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  GraduationCap,
  Lightbulb,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import type {
  StudentFormationRequestRecord,
  StudentFormationStatus,
} from '../types/auth';
import { apiUrl } from '../utils/serverUrl';

const VOTER_ID_KEY = 'sapiens_voter_id_v1';
const SUPPORTED_IDS_KEY = 'sapiens_supported_requests_v1';
const PSEUDO_KEY = 'calcul_litteral_pseudo_v1';

const SUBJECT_PRESETS = [
  'Mathématiques',
  'Physique-Chimie',
  'Français',
  'SVT',
  'Anglais',
  'Histoire-Géo',
  'Informatique',
  'Autre',
];

const LEVEL_PRESETS = ['Collège / 3e', 'Seconde', 'Première', 'Terminale', 'Supérieur'];

const getOrCreateVoterId = (): string => {
  try {
    const existing = localStorage.getItem(VOTER_ID_KEY);
    if (existing && existing.length >= 6) return existing;
    const generated = `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(VOTER_ID_KEY, generated);
    return generated;
  } catch {
    return `v-${Math.random().toString(36).slice(2, 12)}`;
  }
};

const loadSupportedIds = (): string[] => {
  try {
    const raw = localStorage.getItem(SUPPORTED_IDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

const saveSupportedIds = (ids: string[]) => {
  try {
    localStorage.setItem(SUPPORTED_IDS_KEY, JSON.stringify(ids.slice(-200)));
  } catch {
    // ignore quota errors
  }
};

const parseJsonSafe = async <T,>(res: Response): Promise<T | null> => {
  try {
    const text = await res.text();
    if (!text.trim().startsWith('{') && !text.trim().startsWith('[')) {
      return null;
    }
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
};

interface StudentFormationRequestsModalProps {
  open: boolean;
  viewerRole: 'student' | 'trainer';
  trainerAuthToken?: string | null;
  adminToken?: string | null;
  defaultStudentName?: string;
  onClose: () => void;
  onCreateCourseFromRequest?: (req: StudentFormationRequestRecord) => void;
  onJoinClassCode?: (code: string) => void;
  onOpenCountChange?: (openCount: number) => void;
}

export function StudentFormationRequestsModal({
  open,
  viewerRole,
  trainerAuthToken,
  adminToken,
  defaultStudentName,
  onClose,
  onCreateCourseFromRequest,
  onJoinClassCode,
  onOpenCountChange,
}: StudentFormationRequestsModalProps) {
  const [requests, setRequests] = useState<StudentFormationRequestRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  const [filterStatus, setFilterStatus] = useState<'all' | 'pending' | 'scheduled'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(viewerRole === 'student');

  // Create form fields
  const [subject, setSubject] = useState('Mathématiques');
  const [customSubject, setCustomSubject] = useState('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [level, setLevel] = useState('');
  const [details, setDetails] = useState('');
  const [studentName, setStudentName] = useState(() => {
    if (defaultStudentName && defaultStudentName.trim()) return defaultStudentName.trim();
    try {
      const saved = localStorage.getItem(PSEUDO_KEY) || '';
      return saved.trim().toLowerCase() === 'élève' ? '' : saved;
    } catch {
      return '';
    }
  });
  const [submitting, setSubmitting] = useState(false);

  // Upvote state
  const [voterId] = useState<string>(() => getOrCreateVoterId());
  const [supportedIds, setSupportedIds] = useState<string[]>(() => loadSupportedIds());
  const [supportingId, setSupportingId] = useState<string | null>(null);

  // Trainer inline response state
  const [editingResponseId, setEditingResponseId] = useState<string | null>(null);
  const [respStatus, setRespStatus] = useState<StudentFormationStatus>('scheduled');
  const [respNote, setRespNote] = useState('');
  const [respRoomCode, setRespRoomCode] = useState('');
  const [savingResponseId, setSavingResponseId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const canRespondAsTrainer = Boolean(trainerAuthToken || adminToken);

  const syncOpenCount = useCallback(
    (list: StudentFormationRequestRecord[]) => {
      const openCount = list.filter((r) => r.status === 'pending').length;
      onOpenCountChange?.(openCount);
    },
    [onOpenCountChange]
  );

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(apiUrl('/api/student-formation-requests'));
      const data = await parseJsonSafe<{
        requests?: StudentFormationRequestRecord[];
        error?: string;
      }>(res);
      if (!res.ok || !data || !Array.isArray(data.requests)) {
        setErrorMsg(data?.error || 'Impossible de charger les demandes de formations.');
        return;
      }
      setRequests(data.requests);
      syncOpenCount(data.requests);
    } catch {
      setErrorMsg('Serveur inaccessible pour charger les demandes.');
    } finally {
      setLoading(false);
    }
  }, [syncOpenCount]);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setStatusFeedback(null);
    setEditingResponseId(null);
    setShowCreateForm(viewerRole === 'student');
    void fetchRequests();
  }, [open, viewerRole, fetchRequests]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((r) => {
      if (filterStatus === 'pending' && r.status !== 'pending') return false;
      if (filterStatus === 'scheduled' && r.status !== 'scheduled' && r.status !== 'completed') {
        return false;
      }
      if (!q) return true;
      return (
        r.subject.toLowerCase().includes(q) ||
        r.lessonTitle.toLowerCase().includes(q) ||
        r.level.toLowerCase().includes(q) ||
        r.details.toLowerCase().includes(q) ||
        r.studentName.toLowerCase().includes(q)
      );
    });
  }, [requests, filterStatus, searchQuery]);

  if (!open) return null;

  const effectiveSubject = subject === 'Autre' ? customSubject.trim() : subject.trim();

  const handleSubmitCreate = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusFeedback(null);

    if (effectiveSubject.length < 2) {
      setErrorMsg('Indiquez la matière souhaitée (ex. Mathématiques).');
      return;
    }
    if (lessonTitle.trim().length < 3) {
      setErrorMsg('Précisez la leçon demandée (ex. Propriété de Thalès).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(apiUrl('/api/student-formation-requests'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: studentName.trim(),
          subject: effectiveSubject,
          lessonTitle: lessonTitle.trim(),
          level: level.trim(),
          details: details.trim(),
          voterId,
        }),
      });
      const data = await parseJsonSafe<{
        request?: StudentFormationRequestRecord;
        error?: string;
      }>(res);
      if (!res.ok || !data?.request) {
        setErrorMsg(data?.error || 'Impossible d’enregistrer votre demande.');
        return;
      }

      const nextList = [data.request, ...requests];
      setRequests(nextList);
      syncOpenCount(nextList);
      const nextSupported = Array.from(new Set([...supportedIds, data.request.id]));
      setSupportedIds(nextSupported);
      saveSupportedIds(nextSupported);

      if (studentName.trim().length >= 2) {
        try {
          localStorage.setItem(PSEUDO_KEY, studentName.trim());
        } catch {
          // ignore
        }
      }

      setLessonTitle('');
      setDetails('');
      setShowCreateForm(false);
      setFilterStatus('all');
      setStatusFeedback(
        `Demande publiée : « ${data.request.subject} — ${data.request.lessonTitle} ». Les formateurs peuvent maintenant la consulter !`
      );
    } catch {
      setErrorMsg('Erreur réseau lors de l’envoi de la demande.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSupport = async (reqItem: StudentFormationRequestRecord) => {
    setSupportingId(reqItem.id);
    setErrorMsg(null);
    try {
      const res = await fetch(
        apiUrl(`/api/student-formation-requests/${encodeURIComponent(reqItem.id)}/support`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ voterId }),
        }
      );
      const data = await parseJsonSafe<{
        request?: StudentFormationRequestRecord;
        alreadySupported?: boolean;
        error?: string;
      }>(res);
      if (!res.ok || !data?.request) {
        setErrorMsg(data?.error || 'Impossible d’enregistrer votre soutien.');
        return;
      }
      const nextList = requests.map((item) => (item.id === reqItem.id ? data.request! : item));
      setRequests(nextList);
      const nextSupported = Array.from(new Set([...supportedIds, reqItem.id]));
      setSupportedIds(nextSupported);
      saveSupportedIds(nextSupported);
      if (data.alreadySupported) {
        setStatusFeedback(`Vous soutenez déjà la demande « ${reqItem.lessonTitle} ».`);
      }
    } catch {
      setErrorMsg('Erreur réseau lors du soutien.');
    } finally {
      setSupportingId(null);
    }
  };

  const openResponseEditor = (reqItem: StudentFormationRequestRecord) => {
    setEditingResponseId(reqItem.id);
    setRespStatus(reqItem.status === 'pending' ? 'scheduled' : reqItem.status);
    setRespNote(reqItem.trainerNote || '');
    setRespRoomCode(reqItem.roomCode || '');
  };

  const handleSaveTrainerResponse = async (reqItem: StudentFormationRequestRecord) => {
    const authToken = trainerAuthToken || adminToken;
    if (!authToken) return;
    setSavingResponseId(reqItem.id);
    setErrorMsg(null);
    try {
      const res = await fetch(
        apiUrl(`/api/trainer/formation-requests/${encodeURIComponent(reqItem.id)}/respond`),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            status: respStatus,
            trainerNote: respNote.trim(),
            roomCode: respRoomCode.trim().toUpperCase(),
          }),
        }
      );
      const data = await parseJsonSafe<{
        request?: StudentFormationRequestRecord;
        error?: string;
      }>(res);
      if (!res.ok || !data?.request) {
        setErrorMsg(data?.error || 'Impossible de mettre à jour cette demande.');
        return;
      }
      const nextList = requests.map((item) => (item.id === reqItem.id ? data.request! : item));
      setRequests(nextList);
      syncOpenCount(nextList);
      setEditingResponseId(null);
      setStatusFeedback(`Réponse enregistrée pour « ${reqItem.lessonTitle} ».`);
    } catch {
      setErrorMsg('Erreur réseau lors de la mise à jour.');
    } finally {
      setSavingResponseId(null);
    }
  };

  const handleDeleteAsAdmin = async (reqItem: StudentFormationRequestRecord) => {
    if (!adminToken) return;
    setDeletingId(reqItem.id);
    setErrorMsg(null);
    try {
      const res = await fetch(
        apiUrl(`/api/admin/formation-requests/${encodeURIComponent(reqItem.id)}`),
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      if (!res.ok) {
        const data = await parseJsonSafe<{ error?: string }>(res);
        setErrorMsg(data?.error || 'Suppression impossible.');
        return;
      }
      const nextList = requests.filter((item) => item.id !== reqItem.id);
      setRequests(nextList);
      syncOpenCount(nextList);
    } catch {
      setErrorMsg('Erreur réseau lors de la suppression.');
    } finally {
      setDeletingId(null);
    }
  };

  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-formations-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-6"
    >
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl bg-[#131C31] border border-[#26334D] text-[#F8FAFC] overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#1E293B] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0C4A6E]/70 border border-[#38BDF8]/40 flex items-center justify-center shrink-0">
              <Lightbulb className="w-5 h-5 text-[#38BDF8]" />
            </div>
            <div className="min-w-0">
              <h2
                id="student-formations-title"
                className="text-base sm:text-lg font-display font-bold truncate"
              >
                Demandes de formations des élèves
              </h2>
              <p className="text-xs text-[#94A3B8] truncate">
                {viewerRole === 'trainer'
                  ? 'Consultez les leçons demandées et ouvrez une classe en un clic'
                  : 'Proposez une leçon souhaitée (ex. Propriété de Thalès) ou soutenez une demande'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void fetchRequests()}
              title="Actualiser la liste"
              className="p-2 rounded-lg text-[#94A3B8] hover:text-[#38BDF8] hover:bg-[#1E293B] transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E293B] transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl bg-[#450A0A]/80 border border-[#DC2626]/60 px-3.5 py-2.5 text-xs text-[#FECACA]"
            >
              {errorMsg}
            </div>
          )}

          {statusFeedback && (
            <div
              role="status"
              className="rounded-xl bg-[#064E3B]/60 border border-[#10B981]/50 px-3.5 py-2.5 text-xs text-[#A7F3D0]"
            >
              {statusFeedback}
            </div>
          )}

          {/* Action bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() => setShowCreateForm((prev) => !prev)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                showCreateForm
                  ? 'bg-[#1E293B] border border-[#334155] text-[#CBD5E1] hover:text-white'
                  : 'bg-gradient-to-r from-[#0284C7] to-[#2563EB] hover:from-[#0EA5E9] hover:to-[#3B82F6] text-white shadow-md shadow-[#0284C7]/25'
              }`}
            >
              {showCreateForm ? (
                <>
                  <X className="w-4 h-4" />
                  <span>Fermer le formulaire</span>
                </>
              ) : (
                <>
                  <MessageSquarePlus className="w-4 h-4" />
                  <span>Initier une demande de formation</span>
                </>
              )}
            </button>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-[#0B1120] border border-[#26334D] text-[#FDE68A] font-semibold tabular-nums">
                {pendingCount} en attente
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[#0B1120] border border-[#26334D] text-[#94A3B8] tabular-nums">
                {requests.length} au total
              </span>
            </div>
          </div>

          {/* Create Form */}
          {showCreateForm && (
            <form
              onSubmit={handleSubmitCreate}
              className="rounded-2xl bg-[#0B1120] border border-[#2D3E5E] p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-center gap-2 text-sm font-display font-bold text-[#F8FAFC]">
                <Sparkles className="w-4 h-4 text-[#38BDF8]" />
                <span>Quelle leçon aimerais-tu travailler avec un formateur ?</span>
              </div>

              {/* Subject chips */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#CBD5E1]">
                  1. Matière <span className="text-[#F59E0B]">*</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {SUBJECT_PRESETS.map((subj) => {
                    const active = subject === subj;
                    return (
                      <button
                        key={subj}
                        type="button"
                        onClick={() => setSubject(subj)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                            : 'bg-[#131C31] border-[#334155] text-[#CBD5E1] hover:border-[#38BDF8]'
                        }`}
                      >
                        {subj}
                      </button>
                    );
                  })}
                </div>
                {subject === 'Autre' && (
                  <input
                    type="text"
                    maxLength={50}
                    value={customSubject}
                    onChange={(e) => setCustomSubject(e.target.value)}
                    placeholder="Précisez la matière (ex. Économie, Philosophie…)"
                    className="mt-2 w-full px-3.5 py-2 rounded-xl bg-[#131C31] border border-[#334155] focus:border-[#38BDF8] outline-none text-sm text-[#F8FAFC] placeholder:text-[#64748B]"
                  />
                )}
              </div>

              {/* Lesson Title & Level */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1.5">
                  <label
                    htmlFor="sfr-lesson-input"
                    className="block text-xs font-semibold text-[#CBD5E1]"
                  >
                    2. Leçon ou thème précis <span className="text-[#F59E0B]">*</span>
                  </label>
                  <input
                    id="sfr-lesson-input"
                    type="text"
                    required
                    maxLength={90}
                    value={lessonTitle}
                    onChange={(e) => setLessonTitle(e.target.value)}
                    placeholder="Ex. : Propriété de Thalès, équations, trigonométrie…"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#131C31] border border-[#334155] focus:border-[#38BDF8] outline-none text-sm text-[#F8FAFC] placeholder:text-[#64748B]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="sfr-name-input"
                    className="block text-xs font-semibold text-[#CBD5E1]"
                  >
                    Votre prénom
                  </label>
                  <input
                    id="sfr-name-input"
                    type="text"
                    maxLength={40}
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="Ex. : Léo, Sarah…"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#131C31] border border-[#334155] focus:border-[#38BDF8] outline-none text-sm text-[#F8FAFC] placeholder:text-[#64748B]"
                  />
                </div>
              </div>

              {/* Level chips */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#CBD5E1]">
                  Niveau / Classe (optionnel)
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {LEVEL_PRESETS.map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setLevel((prev) => (prev === lvl ? '' : lvl))}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        level === lvl
                          ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                          : 'bg-[#131C31] border-[#334155] text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                  <input
                    type="text"
                    maxLength={40}
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                    placeholder="Ou saisir (ex. 4e, Bac Pro…)"
                    className="flex-1 min-w-[160px] px-3 py-1 rounded-lg bg-[#131C31] border border-[#334155] focus:border-[#A78BFA] outline-none text-xs text-[#F8FAFC] placeholder:text-[#64748B]"
                  />
                </div>
              </div>

              {/* Details */}
              <div className="space-y-1.5">
                <label
                  htmlFor="sfr-details-input"
                  className="block text-xs font-semibold text-[#CBD5E1]"
                >
                  Précisions sur vos difficultés ou exercices souhaités (optionnel)
                </label>
                <textarea
                  id="sfr-details-input"
                  rows={2}
                  maxLength={400}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder="Ex. : J’ai du mal à identifier les triangles semblables et à poser les rapports de longueurs…"
                  className="w-full px-3.5 py-2 rounded-xl bg-[#131C31] border border-[#334155] focus:border-[#38BDF8] outline-none text-sm text-[#F8FAFC] placeholder:text-[#64748B] resize-y"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-gradient-to-r from-[#0284C7] to-[#2563EB] hover:from-[#0EA5E9] hover:to-[#3B82F6] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{submitting ? 'Publication…' : 'Publier ma demande'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Filter & Search */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="inline-flex items-center p-1 rounded-xl bg-[#0B1120] border border-[#26334D]">
              {(
                [
                  { id: 'all', label: 'Toutes' },
                  { id: 'pending', label: 'En attente' },
                  { id: 'scheduled', label: 'Prises en charge' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterStatus(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    filterStatus === tab.id
                      ? 'bg-[#1E293B] text-[#F8FAFC]'
                      : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative flex-1 sm:max-w-xs">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filtrer (Thalès, Maths, 3e…)"
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[#0B1120] border border-[#26334D] focus:border-[#38BDF8] outline-none text-xs text-[#F8FAFC] placeholder:text-[#64748B]"
              />
            </div>
          </div>

          {/* Requests List */}
          {loading && requests.length === 0 ? (
            <p className="text-sm text-[#94A3B8] py-4 text-center">
              Chargement des demandes de formations…
            </p>
          ) : filteredRequests.length === 0 ? (
            <div className="rounded-2xl bg-[#0B1120] border border-[#26334D] p-6 text-center space-y-2">
              <BookOpen className="w-7 h-7 text-[#64748B] mx-auto" />
              <p className="text-sm font-semibold text-[#E2E8F0]">
                {requests.length === 0
                  ? 'Aucune demande de formation publiée pour le moment.'
                  : 'Aucune demande ne correspond à ce filtre.'}
              </p>
              <p className="text-xs text-[#94A3B8]">
                Sois le premier à demander une séance sur un chapitre précis (ex. Mathématiques : propriété de Thalès).
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredRequests.map((reqItem) => {
                const isSupported = supportedIds.includes(reqItem.id);
                const isEditing = editingResponseId === reqItem.id;
                const dateLabel = new Date(reqItem.createdAt).toLocaleDateString('fr-FR', {
                  day: '2-digit',
                  month: 'short',
                });

                return (
                  <div
                    key={reqItem.id}
                    className="rounded-2xl bg-[#0B1120] border border-[#26334D] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-md bg-[#0C4A6E]/70 border border-[#38BDF8]/40 text-[11px] font-bold text-[#BAE6FD]">
                            {reqItem.subject}
                          </span>
                          {reqItem.level && (
                            <span className="px-2 py-0.5 rounded-md bg-[#2E1065]/70 border border-[#A78BFA]/40 text-[11px] font-semibold text-[#DDD6FE]">
                              {reqItem.level}
                            </span>
                          )}
                          {reqItem.status === 'pending' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#451A03]/75 border border-[#F59E0B]/40 text-[11px] font-semibold text-[#FDE68A]">
                              <Clock className="w-3 h-3" />
                              En attente d&apos;un formateur
                            </span>
                          ) : reqItem.status === 'scheduled' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#064E3B]/75 border border-[#34D399]/40 text-[11px] font-semibold text-[#A7F3D0]">
                              <CheckCircle2 className="w-3 h-3" />
                              Prise en charge
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#1E293B] border border-[#475569] text-[11px] font-semibold text-[#CBD5E1]">
                              <CheckCircle2 className="w-3 h-3 text-[#34D399]" />
                              Séance réalisée
                            </span>
                          )}
                        </div>

                        <h3 className="text-sm sm:text-base font-display font-bold text-[#F8FAFC] break-words">
                          {reqItem.lessonTitle}
                        </h3>

                        {reqItem.details && (
                          <p className="text-xs text-[#CBD5E1] leading-relaxed break-words">
                            {reqItem.details}
                          </p>
                        )}

                        <div className="text-[11px] text-[#94A3B8]">
                          Demandé par <span className="font-semibold text-[#E2E8F0]">{reqItem.studentName}</span> · {dateLabel}
                        </div>
                      </div>

                      {/* Support button */}
                      <button
                        type="button"
                        disabled={supportingId === reqItem.id}
                        onClick={() => void handleSupport(reqItem)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors shrink-0 cursor-pointer ${
                          isSupported
                            ? 'bg-[#0C4A6E]/80 border-[#38BDF8] text-[#BAE6FD]'
                            : 'bg-[#131C31] border-[#334155] hover:border-[#38BDF8] text-[#E2E8F0]'
                        }`}
                        title="Soutenir cette demande (« Moi aussi je veux ce cours »)"
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                        <span>Moi aussi</span>
                        <span className="px-1.5 py-0.5 rounded bg-[#0B1120] font-mono tabular-nums text-[11px]">
                          {reqItem.supporterCount}
                        </span>
                      </button>
                    </div>

                    {/* Trainer response block */}
                    {(reqItem.trainerName || reqItem.trainerNote || reqItem.roomCode) && (
                      <div className="rounded-xl bg-[#131C31] border border-[#2D3E5E] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="text-xs font-semibold text-[#A7F3D0]">
                            Formateur : {reqItem.trainerName || 'Équipe SAPIENS'}
                            {reqItem.roomCode ? ` · Code classe : ${reqItem.roomCode}` : ''}
                          </div>
                          {reqItem.trainerNote && (
                            <p className="text-xs text-[#CBD5E1] break-words">
                              {reqItem.trainerNote}
                            </p>
                          )}
                        </div>
                        {reqItem.roomCode && onJoinClassCode && (
                          <button
                            type="button"
                            onClick={() => {
                              onJoinClassCode(reqItem.roomCode!);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#059669] hover:bg-[#10B981] text-white text-xs font-bold shrink-0 cursor-pointer"
                          >
                            <span>Rejoindre ({reqItem.roomCode})</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}

                    {/* Trainer / Admin controls */}
                    {(canRespondAsTrainer || adminToken) && (
                      <div className="pt-1 flex flex-wrap items-center gap-2 border-t border-[#1E293B]">
                        {canRespondAsTrainer && onCreateCourseFromRequest && (
                          <button
                            type="button"
                            onClick={() => {
                              onCreateCourseFromRequest(reqItem);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#7C3AED] hover:bg-[#8B5CF6] text-white text-xs font-semibold cursor-pointer"
                          >
                            <GraduationCap className="w-3.5 h-3.5" />
                            <span>Créer ce cours maintenant</span>
                          </button>
                        )}
                        {canRespondAsTrainer && (
                          <button
                            type="button"
                            onClick={() =>
                              isEditing ? setEditingResponseId(null) : openResponseEditor(reqItem)
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#131C31] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
                          >
                            {isEditing ? 'Annuler' : 'Répondre / Statut'}
                          </button>
                        )}
                        {adminToken && (
                          <button
                            type="button"
                            disabled={deletingId === reqItem.id}
                            onClick={() => void handleDeleteAsAdmin(reqItem)}
                            className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#131C31] hover:bg-[#450A0A] border border-[#26334D] text-xs text-[#FCA5A5] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Supprimer</span>
                          </button>
                        )}
                      </div>
                    )}

                    {/* Inline Trainer Response Editor */}
                    {isEditing && canRespondAsTrainer && (
                      <div className="rounded-xl bg-[#131C31] border border-[#334155] p-3 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label className="block text-[11px] font-semibold text-[#94A3B8]">
                              Statut de la demande
                            </label>
                            <select
                              value={respStatus}
                              onChange={(e) =>
                                setRespStatus(e.target.value as StudentFormationStatus)
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B1120] border border-[#334155] text-xs text-[#F8FAFC]"
                            >
                              <option value="pending">En attente</option>
                              <option value="scheduled">Prise en charge / Planifiée</option>
                              <option value="completed">Séance réalisée</option>
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[11px] font-semibold text-[#94A3B8]">
                              Code de classe associé (optionnel, 4 car.)
                            </label>
                            <input
                              type="text"
                              maxLength={4}
                              value={respRoomCode}
                              onChange={(e) => setRespRoomCode(e.target.value.toUpperCase())}
                              placeholder="Ex. : K4M9"
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B1120] border border-[#334155] font-mono text-xs text-[#F8FAFC] uppercase"
                            />
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label className="block text-[11px] font-semibold text-[#94A3B8]">
                            Message aux élèves (horaire, précisions…)
                          </label>
                          <input
                            type="text"
                            maxLength={250}
                            value={respNote}
                            onChange={(e) => setRespNote(e.target.value)}
                            placeholder="Ex. : Je prépare une séance sur Thalès ce soir à 18h !"
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B1120] border border-[#334155] text-xs text-[#F8FAFC]"
                          />
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={savingResponseId === reqItem.id}
                            onClick={() => void handleSaveTrainerResponse(reqItem)}
                            className="px-3.5 py-1.5 rounded-lg bg-[#059669] hover:bg-[#10B981] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                          >
                            {savingResponseId === reqItem.id
                              ? 'Enregistrement…'
                              : 'Enregistrer la réponse'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
