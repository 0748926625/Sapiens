import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FileCheck2,
  Hand,
  MessageSquare,
  Mic,
  RefreshCw,
  Search,
  Star,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import type { TrainingAttendeeRecord, TrainingSessionRecord } from '../types/auth';
import {
  listMyFirestoreTrainingSessions,
  syncTrainingSessionToFirestore,
} from '../services/firebaseTrainerService';
import { auth } from '../firebase';
import { apiUrl } from '../utils/serverUrl';

interface TrainingParticipantsPanelProps {
  mode: 'admin' | 'trainer';
  authToken: string | null;
  onSessionCountChange?: (count: number) => void;
  onAuthExpired?: () => void;
}

const formatDateTimeFr = (ts: number | null | undefined): string => {
  if (!ts || !Number.isFinite(ts)) return '—';
  try {
    return new Date(ts).toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
};

const formatTimeFr = (ts: number | null | undefined): string => {
  if (!ts || !Number.isFinite(ts)) return '—';
  try {
    return new Date(ts).toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
};

const submissionBadge = (status: TrainingAttendeeRecord['submissionStatus']) => {
  if (status === 'correct') {
    return {
      label: 'Validée',
      cls: 'bg-[#064E3B]/75 border-[#10B981]/60 text-[#A7F3D0]',
    };
  }
  if (status === 'needs_work') {
    return {
      label: 'À revoir',
      cls: 'bg-[#451A03]/80 border-[#F59E0B]/60 text-[#FDE68A]',
    };
  }
  if (status === 'pending') {
    return {
      label: 'Envoyée (en attente)',
      cls: 'bg-[#0C4A6E]/75 border-[#38BDF8]/60 text-[#BAE6FD]',
    };
  }
  return {
    label: 'Aucune copie',
    cls: 'bg-[#1E293B] border-[#334155] text-[#94A3B8]',
  };
};

const sessionKeyOf = (s: TrainingSessionRecord): string =>
  `${s.roomCode}-${s.startedAt}`;

const mergeSessions = (
  serverList: TrainingSessionRecord[],
  cloudList: TrainingSessionRecord[]
): TrainingSessionRecord[] => {
  const mergedList: TrainingSessionRecord[] = cloudList.map((c) => ({ ...c }));

  for (const srv of serverList) {
    const matchIdx = mergedList.findIndex(
      (c) => c.roomCode === srv.roomCode && Math.abs(c.startedAt - srv.startedAt) < 15_000
    );
    if (matchIdx === -1) {
      mergedList.push(srv);
      continue;
    }
    const existing = mergedList[matchIdx];
    const attMap = new Map<string, TrainingAttendeeRecord>();
    for (const a of existing.attendees) {
      attMap.set(a.participantId, a);
    }
    for (const a of srv.attendees) {
      const prev = attMap.get(a.participantId);
      if (!prev) {
        attMap.set(a.participantId, a);
      } else {
        attMap.set(a.participantId, {
          ...prev,
          ...a,
          rating: a.rating ?? prev.rating,
          ratingComment: a.ratingComment || prev.ratingComment,
          questions: Array.from(new Set([...prev.questions, ...a.questions])).slice(0, 15),
        });
      }
    }
    mergedList[matchIdx] = {
      ...existing,
      ...srv,
      status: srv.status === 'completed' || existing.status === 'completed' ? 'completed' : 'live',
      endedAt: srv.endedAt ?? existing.endedAt ?? null,
      attendees: Array.from(attMap.values()).sort((a, b) => a.joinedAt - b.joinedAt),
    };
  }
  return mergedList.sort((a, b) => b.startedAt - a.startedAt);
};

const escapeCsvField = (val: unknown): string => {
  const raw = val === null || val === undefined ? '' : String(val);
  const cleaned = raw.replace(/\r?\n/g, ' ');
  if (cleaned.includes(';') || cleaned.includes('"')) {
    return `"${cleaned.replace(/"/g, '""')}"`;
  }
  return cleaned;
};

export function TrainingParticipantsPanel({
  mode,
  authToken,
  onSessionCountChange,
  onAuthExpired,
}: TrainingParticipantsPanelProps) {
  const [sessions, setSessions] = useState<TrainingSessionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'sessions' | 'learners'>('sessions');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedSessionKey, setExpandedSessionKey] = useState<string | null>(null);
  const [expandedAttendeeKey, setExpandedAttendeeKey] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      let serverSessions: TrainingSessionRecord[] = [];
      if (authToken) {
        const endpoint =
          mode === 'admin'
            ? '/api/admin/training-sessions'
            : '/api/trainer/training-sessions';
        const res = await fetch(apiUrl(endpoint), {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (res.status === 401) {
          onAuthExpired?.();
          setLoading(false);
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as { sessions?: TrainingSessionRecord[] };
          serverSessions = Array.isArray(data.sessions) ? data.sessions : [];
        } else {
          setErrorMsg('Impossible de charger le suivi des séances.');
        }
      }

      let cloudSessions: TrainingSessionRecord[] = [];
      if (mode === 'trainer' && auth.currentUser?.emailVerified) {
        try {
          cloudSessions = await listMyFirestoreTrainingSessions();
        } catch {
          // Ignore cloud read failure if server succeeded
        }
      }

      const merged = mergeSessions(serverSessions, cloudSessions);
      setSessions(merged);
      onSessionCountChange?.(merged.length);

      setExpandedSessionKey((prev) => {
        if (prev && merged.some((s) => sessionKeyOf(s) === prev)) return prev;
        return merged[0] ? sessionKeyOf(merged[0]) : null;
      });

      if (mode === 'trainer' && auth.currentUser?.emailVerified) {
        for (const s of serverSessions.slice(0, 5)) {
          void syncTrainingSessionToFirestore(s).catch(() => {});
        }
      }
    } catch {
      setErrorMsg('Erreur réseau lors du chargement des formations.');
    } finally {
      setLoading(false);
    }
  }, [authToken, mode, onAuthExpired, onSessionCountChange]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredSessions = useMemo(() => {
    if (!normalizedQuery) return sessions;
    return sessions.filter((s) => {
      const sessionMatch =
        s.courseTitle.toLowerCase().includes(normalizedQuery) ||
        s.teacherName.toLowerCase().includes(normalizedQuery) ||
        s.roomCode.toLowerCase().includes(normalizedQuery);
      if (sessionMatch) return true;
      return s.attendees.some(
        (a) =>
          a.studentName.toLowerCase().includes(normalizedQuery) ||
          (a.groupName || '').toLowerCase().includes(normalizedQuery) ||
          a.remark.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [sessions, normalizedQuery]);

  const flattenedAttendees = useMemo(() => {
    const rows: Array<{ session: TrainingSessionRecord; attendee: TrainingAttendeeRecord }> = [];
    for (const s of sessions) {
      for (const a of s.attendees) {
        if (normalizedQuery) {
          const hay = `${a.studentName} ${a.groupName || ''} ${s.courseTitle} ${s.teacherName} ${s.roomCode}`.toLowerCase();
          if (!hay.includes(normalizedQuery)) continue;
        }
        rows.push({ session: s, attendee: a });
      }
    }
    return rows;
  }, [sessions, normalizedQuery]);

  const stats = useMemo(() => {
    let totalParticipations = 0;
    let totalCopies = 0;
    let validatedCopies = 0;
    let ratingSum = 0;
    let ratingCount = 0;
    let liveCount = 0;

    for (const s of sessions) {
      if (s.status === 'live') liveCount += 1;
      totalParticipations += s.attendees.length;
      for (const a of s.attendees) {
        if (a.submittedCopy) totalCopies += 1;
        if (a.submissionStatus === 'correct') validatedCopies += 1;
        if (typeof a.rating === 'number' && a.rating >= 1 && a.rating <= 5) {
          ratingSum += a.rating;
          ratingCount += 1;
        }
      }
    }
    const avgRating = ratingCount > 0 ? Math.round((ratingSum / ratingCount) * 10) / 10 : null;
    return {
      sessionCount: sessions.length,
      liveCount,
      totalParticipations,
      totalCopies,
      validatedCopies,
      avgRating,
      ratingCount,
    };
  }, [sessions]);

  const handleExportCsv = () => {
    const header = [
      'Séance',
      'Code salon',
      'Statut séance',
      'Formateur',
      'Début séance',
      'Fin séance',
      'Apprenant',
      'Sous-groupe',
      'Arrivée',
      'Dernière activité',
      'Durée (min)',
      'Présence confirmée',
      'Sorties écran',
      'Mains levées',
      'Parlé au micro',
      'Questions posées',
      'Copie envoyée',
      'Statut copie',
      'Note / Appréciation',
      'Remarque formateur',
      'Évaluation élève (/5)',
      'Avis élève',
    ];
    const lines = [header.map(escapeCsvField).join(';')];
    for (const s of filteredSessions) {
      if (s.attendees.length === 0) {
        lines.push(
          [
            s.courseTitle,
            s.roomCode,
            s.status === 'live' ? 'En cours' : 'Clôturée',
            s.teacherName,
            formatDateTimeFr(s.startedAt),
            formatDateTimeFr(s.endedAt),
            '(Aucun participant)',
          ]
            .map(escapeCsvField)
            .join(';')
        );
        continue;
      }
      for (const a of s.attendees) {
        lines.push(
          [
            s.courseTitle,
            s.roomCode,
            s.status === 'live' ? 'En cours' : 'Clôturée',
            s.teacherName,
            formatDateTimeFr(s.startedAt),
            formatDateTimeFr(s.endedAt),
            a.studentName,
            a.groupName || '',
            formatTimeFr(a.joinedAt),
            formatTimeFr(a.lastSeenAt),
            a.durationMinutes,
            a.presenceConfirmed ? 'Oui' : 'Non',
            a.screenAwayCount,
            a.handRaisedCount,
            a.spokeInClass ? 'Oui' : 'Non',
            a.questions.join(' | '),
            a.submittedCopy ? 'Oui' : 'Non',
            submissionBadge(a.submissionStatus).label,
            a.grade,
            a.remark,
            a.rating ?? '',
            a.ratingComment,
          ]
            .map(escapeCsvField)
            .join(';')
        );
      }
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateTag = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `suivi-formations-${dateTag}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDeleteSession = async (session: TrainingSessionRecord) => {
    if (!authToken || mode !== 'admin') return;
    const key = sessionKeyOf(session);
    setDeletingKey(key);
    try {
      const res = await fetch(
        apiUrl(
          `/api/admin/training-sessions/${encodeURIComponent(session.roomCode)}?startedAt=${session.startedAt}`
        ),
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${authToken}` },
        }
      );
      if (res.status === 401) {
        onAuthExpired?.();
        return;
      }
      if (res.ok) {
        setSessions((prev) => {
          const next = prev.filter((item) => sessionKeyOf(item) !== key);
          onSessionCountChange?.(next.length);
          return next;
        });
        setConfirmDeleteKey(null);
      } else {
        setErrorMsg('Impossible de supprimer cette séance.');
      }
    } catch {
      setErrorMsg('Erreur réseau lors de la suppression.');
    } finally {
      setDeletingKey(null);
    }
  };

  const renderAttendeeDetailCard = (
    session: TrainingSessionRecord,
    att: TrainingAttendeeRecord,
    showSessionMeta: boolean
  ) => {
    const key = `${sessionKeyOf(session)}::${att.participantId}`;
    const isExpanded = expandedAttendeeKey === key;
    const sub = submissionBadge(att.submissionStatus);

    return (
      <div
        key={key}
        className="rounded-xl bg-[#0B1120] border border-[#26334D] overflow-hidden"
      >
        <button
          type="button"
          onClick={() => setExpandedAttendeeKey((prev) => (prev === key ? null : key))}
          className="w-full px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[#131C31]/75 transition-colors cursor-pointer"
        >
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#0C4A6E]/60 border border-[#38BDF8]/40 flex items-center justify-center text-xs font-bold text-[#7DD3FC] shrink-0">
              {att.studentName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-bold text-[#F8FAFC] truncate">
                  {att.studentName}
                </span>
                {att.groupName && (
                  <span className="px-1.5 py-0.5 rounded bg-[#1E293B] border border-[#334155] text-[10px] font-semibold text-[#BAE6FD]">
                    {att.groupName}
                  </span>
                )}
                {att.presenceConfirmed && (
                  <span
                    title="Présence confirmée à l’appel rapide"
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#064E3B]/70 border border-[#10B981]/50 text-[10px] font-semibold text-[#6EE7B7]"
                  >
                    <UserCheck className="w-2.5 h-2.5" />
                    <span>Présent</span>
                  </span>
                )}
                {att.screenAwayCount > 0 && (
                  <span
                    title="Nombre de sorties d'écran pendant le cours"
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#451A03]/70 border border-[#F59E0B]/50 text-[10px] font-semibold text-[#FDE68A] tabular-nums"
                  >
                    <AlertTriangle className="w-2.5 h-2.5" />
                    <span>{att.screenAwayCount} sortie{att.screenAwayCount > 1 ? 's' : ''}</span>
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[#94A3B8] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {showSessionMeta && (
                  <span className="text-[#CBD5E1] font-medium">
                    {session.courseTitle} ({session.roomCode}) · {session.teacherName}
                  </span>
                )}
                <span className="tabular-nums">
                  {formatTimeFr(att.joinedAt)} → {formatTimeFr(att.lastSeenAt)} ({att.durationMinutes} min)
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${sub.cls}`}>
              {sub.label}
              {att.grade ? ` · ${att.grade}` : ''}
            </span>
            {att.rating !== null && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[#451A03]/70 border border-[#F59E0B]/50 text-[11px] font-bold text-[#FBBF24] tabular-nums">
                <Star className="w-3 h-3 fill-[#FBBF24]" />
                <span>{att.rating}</span>
              </span>
            )}
            {isExpanded ? (
              <ChevronUp className="w-4 h-4 text-[#94A3B8]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#94A3B8]" />
            )}
          </div>
        </button>

        {isExpanded && (
          <div className="px-3.5 pb-3.5 pt-2 border-t border-[#1E293B] bg-[#080D1A]/80 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">
                Assiduité &amp; participation
              </div>
              <div className="rounded-lg bg-[#131C31] border border-[#26334D] p-2.5 space-y-1 text-[#CBD5E1]">
                <div className="flex justify-between gap-2">
                  <span className="text-[#94A3B8]">Arrivée / Dernière activité :</span>
                  <span className="font-mono font-semibold text-white tabular-nums">
                    {formatTimeFr(att.joinedAt)} → {formatTimeFr(att.lastSeenAt)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#94A3B8]">Durée suivie :</span>
                  <span className="font-semibold text-[#38BDF8] tabular-nums">
                    {att.durationMinutes} min
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#94A3B8]">Appel rapide :</span>
                  <span className={att.presenceConfirmed ? 'text-[#34D399] font-semibold' : 'text-[#94A3B8]'}>
                    {att.presenceConfirmed
                      ? `Confirmé${att.lastPresenceAckAt ? ` à ${formatTimeFr(att.lastPresenceAckAt)}` : ''}`
                      : 'Non confirmé'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#94A3B8]">Sorties de l&apos;écran :</span>
                  <span className={att.screenAwayCount > 0 ? 'text-[#FBBF24] font-semibold tabular-nums' : 'text-[#34D399] tabular-nums'}>
                    {att.screenAwayCount}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#94A3B8]">Mains levées / Prise de parole :</span>
                  <span className="inline-flex items-center gap-2 text-white">
                    <span className="inline-flex items-center gap-0.5 tabular-nums">
                      <Hand className="w-3 h-3 text-[#FBBF24]" />
                      {att.handRaisedCount}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <Mic className={`w-3 h-3 ${att.spokeInClass ? 'text-[#34D399]' : 'text-[#64748B]'}`} />
                      {att.spokeInClass ? 'A parlé' : 'Écoute seule'}
                    </span>
                  </span>
                </div>
              </div>

              {att.questions.length > 0 && (
                <div className="rounded-lg bg-[#131C31] border border-[#26334D] p-2.5 space-y-1">
                  <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#BAE6FD]">
                    <MessageSquare className="w-3 h-3" />
                    <span>Questions / messages ({att.questions.length}) :</span>
                  </div>
                  <ul className="space-y-1 pl-3 list-disc text-[#E2E8F0]">
                    {att.questions.map((q, idx) => (
                      <li key={idx} className="break-words">
                        {q}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">
                Travail remis &amp; avis de l&apos;apprenant
              </div>
              <div className="rounded-lg bg-[#131C31] border border-[#26334D] p-2.5 space-y-1.5 text-[#CBD5E1]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#94A3B8]">Copie / tableau annoté :</span>
                  <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${sub.cls}`}>
                    {sub.label}
                  </span>
                </div>
                {att.grade && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#94A3B8]">Note / Appréciation :</span>
                    <span className="font-bold text-[#FDE68A]">{att.grade}</span>
                  </div>
                )}
                {att.remark && (
                  <div className="rounded bg-[#0B1120] border border-[#1E293B] px-2.5 py-1.5 text-[#E2E8F0] break-words">
                    <span className="text-[#94A3B8]">Remarque formateur : </span>
                    {att.remark}
                  </div>
                )}
                <div className="pt-1 border-t border-[#1E293B] space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#94A3B8]">Évaluation du cours :</span>
                    {att.rating !== null ? (
                      <span className="inline-flex items-center gap-1 font-bold text-[#FBBF24]">
                        <Star className="w-3.5 h-3.5 fill-[#FBBF24]" />
                        <span>{att.rating}/5</span>
                      </span>
                    ) : (
                      <span className="text-[#64748B]">Pas encore noté</span>
                    )}
                  </div>
                  {att.ratingComment && (
                    <p className="rounded bg-[#0B1120] border border-[#1E293B] px-2.5 py-1.5 text-[#FDE68A] italic break-words">
                      « {att.ratingComment} »
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3.5">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3">
          <div className="text-[11px] text-[#94A3B8]">Séances enregistrées</div>
          <div className="text-lg font-display font-bold text-[#F8FAFC] tabular-nums mt-0.5">
            {stats.sessionCount}
            {stats.liveCount > 0 && (
              <span className="ml-1.5 text-[11px] font-semibold text-[#34D399]">
                ({stats.liveCount} en cours)
              </span>
            )}
          </div>
        </div>
        <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3">
          <div className="text-[11px] text-[#94A3B8]">Participants suivis</div>
          <div className="text-lg font-display font-bold text-[#38BDF8] tabular-nums mt-0.5">
            {stats.totalParticipations}
          </div>
        </div>
        <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3">
          <div className="text-[11px] text-[#94A3B8]">Copies remises / validées</div>
          <div className="text-lg font-display font-bold text-[#34D399] tabular-nums mt-0.5">
            {stats.totalCopies}
            <span className="text-xs font-medium text-[#94A3B8] ml-1">
              ({stats.validatedCopies} validée{stats.validatedCopies > 1 ? 's' : ''})
            </span>
          </div>
        </div>
        <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3">
          <div className="text-[11px] text-[#94A3B8]">Satisfaction moyenne</div>
          <div className="text-lg font-display font-bold text-[#FBBF24] tabular-nums mt-0.5 inline-flex items-center gap-1">
            {stats.avgRating !== null ? (
              <>
                <Star className="w-4 h-4 fill-[#FBBF24]" />
                <span>{stats.avgRating}/5</span>
                <span className="text-[11px] font-normal text-[#94A3B8]">
                  ({stats.ratingCount})
                </span>
              </>
            ) : (
              <span className="text-sm text-[#64748B]">Aucun avis</span>
            )}
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Rechercher un apprenant, une séance, un code..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm text-[#F8FAFC] placeholder:text-[#64748B]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <div className="inline-flex p-0.5 rounded-lg bg-[#0B1120] border border-[#26334D]">
            <button
              type="button"
              onClick={() => setViewMode('sessions')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                viewMode === 'sessions'
                  ? 'bg-[#0284C7] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              Par séance
            </button>
            <button
              type="button"
              onClick={() => setViewMode('learners')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                viewMode === 'learners'
                  ? 'bg-[#0284C7] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              Tous les participants
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredSessions.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#064E3B]/70 hover:bg-[#059669] disabled:opacity-40 border border-[#34D399]/50 text-xs font-semibold text-[#D1FAE5] hover:text-white cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={() => void loadSessions()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-medium text-[#38BDF8] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualiser</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="text-xs font-medium text-[#FCA5A5]">
          {errorMsg}
        </div>
      )}

      {loading && sessions.length === 0 ? (
        <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-5 text-center text-xs text-[#94A3B8]">
          Chargement du suivi des formations…
        </div>
      ) : sessions.length === 0 ? (
        <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-5 text-xs text-[#94A3B8] leading-relaxed">
          Aucune séance enregistrée pour le moment. Dès qu&apos;une classe est créée et que des apprenants la rejoignent, leur présence, participation, copies et évaluations restent consultables ici même après la clôture du cours.
        </div>
      ) : viewMode === 'sessions' ? (
        filteredSessions.length === 0 ? (
          <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-4 text-xs text-[#94A3B8]">
            Aucune séance ne correspond à votre recherche.
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredSessions.map((s) => {
              const sKey = sessionKeyOf(s);
              const isOpenCard = expandedSessionKey === sKey;
              const ratedAttendees = s.attendees.filter((a) => typeof a.rating === 'number');
              const sessionAvg =
                ratedAttendees.length > 0
                  ? Math.round(
                      (ratedAttendees.reduce((acc, a) => acc + (a.rating || 0), 0) /
                        ratedAttendees.length) *
                        10
                    ) / 10
                  : null;
              const visibleAttendees = normalizedQuery
                ? s.attendees.filter(
                    (a) =>
                      a.studentName.toLowerCase().includes(normalizedQuery) ||
                      (a.groupName || '').toLowerCase().includes(normalizedQuery) ||
                      a.remark.toLowerCase().includes(normalizedQuery) ||
                      s.courseTitle.toLowerCase().includes(normalizedQuery) ||
                      s.teacherName.toLowerCase().includes(normalizedQuery) ||
                      s.roomCode.toLowerCase().includes(normalizedQuery)
                  )
                : s.attendees;

              return (
                <div
                  key={sKey}
                  className="rounded-xl bg-[#131C31] border border-[#26334D] overflow-hidden"
                >
                  <div className="p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                    <button
                      type="button"
                      onClick={() => setExpandedSessionKey((prev) => (prev === sKey ? null : sKey))}
                      className="flex-1 min-w-0 flex items-start gap-2.5 text-left cursor-pointer"
                    >
                      <div className="mt-0.5 text-[#38BDF8] shrink-0">
                        {isOpenCard ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-display font-bold text-[#F8FAFC] break-words">
                            {s.courseTitle}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-[#0B1120] border border-[#334155] font-mono text-[11px] font-bold text-[#38BDF8]">
                            {s.roomCode}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              s.status === 'live'
                                ? 'bg-[#064E3B] border-[#10B981]/60 text-[#6EE7B7]'
                                : 'bg-[#1E293B] border-[#334155] text-[#CBD5E1]'
                            }`}
                          >
                            {s.status === 'live' ? 'En cours' : 'Clôturée'}
                          </span>
                        </div>
                        <div className="text-xs text-[#94A3B8] flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <span>Formateur : {s.teacherName}</span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="w-3 h-3" />
                            {formatDateTimeFr(s.startedAt)}
                            {s.endedAt ? ` → ${formatTimeFr(s.endedAt)}` : ''}
                          </span>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0B1120] border border-[#26334D] text-xs font-semibold text-[#E2E8F0] tabular-nums">
                        <Users className="w-3.5 h-3.5 text-[#38BDF8]" />
                        <span>
                          {s.attendees.length} participant{s.attendees.length > 1 ? 's' : ''}
                        </span>
                      </span>
                      {sessionAvg !== null && (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#451A03]/70 border border-[#F59E0B]/50 text-xs font-bold text-[#FBBF24] tabular-nums">
                          <Star className="w-3.5 h-3.5 fill-[#FBBF24]" />
                          <span>{sessionAvg}</span>
                        </span>
                      )}

                      {mode === 'admin' && (
                        confirmDeleteKey === sKey ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingKey === sKey}
                              onClick={() => void handleDeleteSession(s)}
                              className="px-2 py-1 rounded-lg bg-[#B91C1C] hover:bg-[#DC2626] text-[11px] font-bold text-white cursor-pointer"
                            >
                              {deletingKey === sKey ? '…' : 'Confirmer'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="px-2 py-1 rounded-lg bg-[#0B1120] border border-[#334155] text-[11px] text-[#CBD5E1] cursor-pointer"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(sKey)}
                            title="Supprimer cet historique de séance"
                            aria-label={`Supprimer la séance ${s.courseTitle}`}
                            className="p-1.5 rounded-lg bg-[#0B1120] hover:bg-[#450A0A] border border-[#26334D] text-[#FCA5A5] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {isOpenCard && (
                    <div className="px-3.5 pb-3.5 pt-2 border-t border-[#1E293B] space-y-2 bg-[#0F172A]/60">
                      {visibleAttendees.length === 0 ? (
                        <p className="text-xs text-[#94A3B8] py-2">
                          Aucun apprenant enregistré sur cette séance.
                        </p>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
                            <span className="inline-flex items-center gap-1 font-semibold text-[#CBD5E1]">
                              <FileCheck2 className="w-3.5 h-3.5 text-[#34D399]" />
                              <span>Cliquez sur un apprenant pour consulter ses détails complets</span>
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Award className="w-3.5 h-3.5 text-[#FBBF24]" />
                              <span>
                                {s.attendees.filter((a) => a.presenceConfirmed).length}/{s.attendees.length} présence(s) confirmée(s)
                              </span>
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            {visibleAttendees.map((att) =>
                              renderAttendeeDetailCard(s, att, false)
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : flattenedAttendees.length === 0 ? (
        <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-4 text-xs text-[#94A3B8]">
          Aucun participant ne correspond à votre recherche.
        </div>
      ) : (
        <div className="space-y-1.5">
          {flattenedAttendees.map(({ session, attendee }) =>
            renderAttendeeDetailCard(session, attendee, true)
          )}
        </div>
      )}
    </div>
  );
}
