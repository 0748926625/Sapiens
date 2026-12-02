import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AdminStatus,
  TrainerAccessRequestRecord,
  TrainerCodeRecord,
} from '../types/auth';
import {
  type AdminTrainerFullInfo,
  listAllTrainersAdmin,
  sendTrainerMessageAdmin,
  setTrainerBlockedAdmin,
} from '../services/firebaseTrainerService';
import {
  apiUrl,
  clearCustomServerUrl,
  getBackendHttpBase,
  getCustomServerUrl,
  isNativeCapacitorApp,
  setCustomServerUrl,
} from '../utils/serverUrl';
import { TrainingParticipantsPanel } from './TrainingParticipantsPanel';

const parseJsonSafe = async <T,>(res: Response): Promise<T | null> => {
  try {
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      const text = await res.text();
      if (!text.trim().startsWith('{') && !text.trim().startsWith('[')) {
        return null;
      }
      return JSON.parse(text) as T;
    }
    return (await res.json()) as T;
  } catch {
    return null;
  }
};

interface AdminModalProps {
  open: boolean;
  adminToken: string | null;
  onClose: () => void;
  onAdminAuthenticated: (token: string) => void;
  onAdminLogout: () => void;
  onEnterTrainerAsAdmin: () => void;
  onPendingCountChange?: (count: number) => void;
}

export function AdminModal({
  open,
  adminToken,
  onClose,
  onAdminAuthenticated,
  onAdminLogout,
  onEnterTrainerAsAdmin,
  onPendingCountChange,
}: AdminModalProps) {
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  // Login / Claim state
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmInput, setConfirmInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Admin panel navigation
  const [activeTab, setActiveTab] = useState<'requests' | 'codes' | 'trainers' | 'sessions'>('requests');
  const [trainingSessionCount, setTrainingSessionCount] = useState<number | null>(null);

  // Trainer codes management
  const [codes, setCodes] = useState<TrainerCodeRecord[]>([]);
  const [loadingCodes, setLoadingCodes] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newCustomCode, setNewCustomCode] = useState('');
  const [showCustomField, setShowCustomField] = useState(false);
  const [creatingCode, setCreatingCode] = useState(false);
  const [latestPlain, setLatestPlain] = useState<{ label: string; password: string } | null>(null);
  const [copiedLatest, setCopiedLatest] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);

  // Trainer formation proposals management
  const [requests, setRequests] = useState<TrainerAccessRequestRecord[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState('');

  // Registered trainers management
  const [trainers, setTrainers] = useState<AdminTrainerFullInfo[]>([]);
  const [loadingTrainers, setLoadingTrainers] = useState(false);
  const [messagingTrainer, setMessagingTrainer] = useState<AdminTrainerFullInfo | null>(null);
  const [messageText, setMessageText] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [messageFeedback, setMessageFeedback] = useState<string | null>(null);

  // Change admin password
  const [pwFormOpen, setPwFormOpen] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [nextPw, setNextPw] = useState('');
  const [confirmNextPw, setConfirmNextPw] = useState('');
  const [showChangePw, setShowChangePw] = useState(false);
  const [pwFeedback, setPwFeedback] = useState<{ text: string; ok: boolean } | null>(null);

  // Native APK server URL diagnostic & override
  const isNativeApk = isNativeCapacitorApp();
  const [serverReachable, setServerReachable] = useState<'checking' | 'ok' | 'error'>('checking');
  const [serverHttpError, setServerHttpError] = useState<string | null>(null);
  const [serverConfigOpen, setServerConfigOpen] = useState(false);
  const [serverUrlDraft, setServerUrlDraft] = useState(() => getBackendHttpBase());
  const [serverUrlMsg, setServerUrlMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const fetchStatus = useCallback(async () => {
    setLoadingStatus(true);
    setServerReachable('checking');
    setServerHttpError(null);
    try {
      const res = await fetch(apiUrl('/api/auth/admin/status'));
      const data = await parseJsonSafe<AdminStatus>(res);
      if (res.ok && data) {
        setStatus(data);
        setServerReachable('ok');
        if (typeof data.pendingRequestsCount === 'number') {
          onPendingCountChange?.(data.pendingRequestsCount);
        }
      } else {
        setServerReachable('error');
        setServerHttpError(
          res.status === 404
            ? 'Serveur distant non publié ou introuvable (HTTP 404).'
            : `Réponse inattendue du serveur (HTTP ${res.status}).`
        );
      }
    } catch {
      setServerReachable('error');
      setServerHttpError('Impossible de joindre le serveur.');
    } finally {
      setLoadingStatus(false);
    }
  }, [onPendingCountChange]);

  const fetchCodes = useCallback(async (token: string) => {
    setLoadingCodes(true);
    setPanelError(null);
    try {
      const res = await fetch(apiUrl('/api/admin/trainer-codes'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onAdminLogout();
        return;
      }
      const data = (await res.json()) as { codes?: TrainerCodeRecord[]; error?: string };
      if (!res.ok) {
        setPanelError(data.error || 'Impossible de charger les codes.');
        return;
      }
      setCodes(data.codes || []);
    } catch {
      setPanelError('Erreur réseau lors du chargement.');
    } finally {
      setLoadingCodes(false);
    }
  }, [onAdminLogout]);

  const fetchRequests = useCallback(
    async (token: string, autoPickTab = false) => {
      setLoadingRequests(true);
      setPanelError(null);
      try {
        const res = await fetch(apiUrl('/api/admin/trainer-requests'), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          onAdminLogout();
          return;
        }
        const data = (await res.json()) as {
          requests?: TrainerAccessRequestRecord[];
          error?: string;
        };
        if (!res.ok) {
          setPanelError(data.error || 'Impossible de charger les demandes.');
          return;
        }
        const list = data.requests || [];
        setRequests(list);
        const pendingCount = list.filter((r) => r.status === 'pending').length;
        onPendingCountChange?.(pendingCount);
        if (autoPickTab) {
          setActiveTab(pendingCount > 0 ? 'requests' : 'codes');
        }
      } catch {
        setPanelError('Erreur réseau lors du chargement des demandes.');
      } finally {
        setLoadingRequests(false);
      }
    },
    [onAdminLogout, onPendingCountChange]
  );

  const fetchTrainers = useCallback(async () => {
    setLoadingTrainers(true);
    try {
      const list = await listAllTrainersAdmin();
      setTrainers(list || []);
    } catch {
      setPanelError('Impossible de charger la liste des formateurs.');
    } finally {
      setLoadingTrainers(false);
    }
  }, []);

  const handleToggleBlockTrainer = async (trainer: AdminTrainerFullInfo) => {
    const nextBlocked = !trainer.blocked;
    try {
      await setTrainerBlockedAdmin(trainer.uid, nextBlocked);
      setTrainers((prev) =>
        prev.map((t) => (t.uid === trainer.uid ? { ...t, blocked: nextBlocked } : t))
      );
    } catch {
      setPanelError('Impossible de modifier le statut du formateur.');
    }
  };

  const handleSendTrainerMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!messagingTrainer || !messageText.trim()) return;
    setSendingMessage(true);
    setMessageFeedback(null);
    try {
      await sendTrainerMessageAdmin(messagingTrainer.uid, messageText.trim());
      setMessageFeedback('Message envoyé au formateur avec succès.');
      setTimeout(() => {
        setMessagingTrainer(null);
        setMessageText('');
        setMessageFeedback(null);
      }, 1500);
    } catch {
      setMessageFeedback('Erreur lors de l’envoi du message.');
    } finally {
      setSendingMessage(false);
    }
  };

  const fetchTrainingSessionCount = useCallback(async (token: string) => {
    try {
      const res = await fetch(apiUrl('/api/admin/training-sessions'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as { sessions?: unknown[] };
      if (Array.isArray(data.sessions)) {
        setTrainingSessionCount(data.sessions.length);
      }
    } catch {
      // Ignore count prefetch error
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setAuthError(null);
    setPanelError(null);
    setRejectingId(null);
    setRejectReasonInput('');
    fetchStatus();
    if (adminToken) {
      fetchCodes(adminToken);
      fetchRequests(adminToken, true);
      void fetchTrainers();
      void fetchTrainingSessionCount(adminToken);
    }
  }, [open, adminToken, fetchStatus, fetchCodes, fetchRequests, fetchTrainers, fetchTrainingSessionCount]);

  if (!open) return null;

  const handleClaim = async (e: FormEvent) => {
    e.preventDefault();
    const clean = passwordInput.trim();
    if (clean.length < 6) {
      setAuthError('Le mot de passe doit contenir au moins 6 caractères.');
      return;
    }
    if (clean !== confirmInput.trim()) {
      setAuthError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await fetch(apiUrl('/api/auth/admin/claim'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: clean }),
      });
      const data = await parseJsonSafe<{ token?: string; error?: string }>(res);
      if (!data) {
        setAuthError(
          res.status === 404
            ? 'Serveur distant introuvable (HTTP 404). Publiez l’application ou vérifiez l’URL du serveur.'
            : `Réponse serveur invalide (HTTP ${res.status}).`
        );
        return;
      }
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Configuration impossible.');
        void fetchStatus();
        return;
      }
      setPasswordInput('');
      setConfirmInput('');
      setStatus((prev) => ({
        configured: true,
        viaEnv: false,
        turnActive: prev?.turnActive,
      }));
      onAdminAuthenticated(data.token);
    } catch {
      setAuthError('Serveur inaccessible. Vérifiez la connexion internet ou l’URL du serveur.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    const cleanPw = passwordInput.trim();
    if (!cleanPw) {
      setAuthError('Saisissez le mot de passe administrateur.');
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await fetch(apiUrl('/api/auth/admin/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: cleanPw }),
      });
      const data = await parseJsonSafe<{ token?: string; error?: string }>(res);
      if (!data) {
        setAuthError(
          res.status === 404
            ? 'Serveur distant introuvable (HTTP 404). Publiez l’application (Partager / Déployer) ou configurez l’URL du serveur ci-dessous.'
            : `Serveur indisponible (HTTP ${res.status}).`
        );
        if (isNativeApk) setServerConfigOpen(true);
        return;
      }
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Mot de passe incorrect.');
        return;
      }
      setPasswordInput('');
      onAdminAuthenticated(data.token);
    } catch {
      setAuthError('Serveur inaccessible. Vérifiez votre connexion ou l’URL du serveur.');
      if (isNativeApk) setServerConfigOpen(true);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSaveServerUrl = () => {
    const res = setCustomServerUrl(serverUrlDraft);
    if (!res.ok) {
      setServerUrlMsg({ text: res.error, ok: false });
      return;
    }
    setServerUrlDraft(res.url);
    setServerUrlMsg({ text: 'URL enregistrée. Test de connexion en cours…', ok: true });
    void fetchStatus();
  };

  const handleResetServerUrl = () => {
    clearCustomServerUrl();
    const def = getBackendHttpBase();
    setServerUrlDraft(def);
    setServerUrlMsg({ text: 'URL par défaut restaurée.', ok: true });
    void fetchStatus();
  };

  const handleGenerateCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setCreatingCode(true);
    setPanelError(null);
    setCopiedLatest(false);
    try {
      const res = await fetch(apiUrl('/api/admin/trainer-codes'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          label: newLabel.trim() || undefined,
          customCode: showCustomField && newCustomCode.trim() ? newCustomCode.trim() : undefined,
        }),
      });
      if (res.status === 401) {
        onAdminLogout();
        return;
      }
      const data = (await res.json()) as {
        record?: TrainerCodeRecord;
        plainPassword?: string;
        error?: string;
      };
      if (!res.ok || !data.record || !data.plainPassword) {
        setPanelError(data.error || 'Impossible de générer le mot de passe.');
        return;
      }
      setCodes((prev) => [data.record!, ...prev]);
      setLatestPlain({ label: data.record.label, password: data.plainPassword });
      setNewLabel('');
      setNewCustomCode('');
    } catch {
      setPanelError('Erreur réseau.');
    } finally {
      setCreatingCode(false);
    }
  };

  const handleToggleActive = async (item: TrainerCodeRecord) => {
    if (!adminToken) return;
    setPanelError(null);
    try {
      const res = await fetch(apiUrl(`/api/admin/trainer-codes/${encodeURIComponent(item.id)}`), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ active: !item.active }),
      });
      if (res.status === 401) {
        onAdminLogout();
        return;
      }
      const data = (await res.json()) as { record?: TrainerCodeRecord; error?: string };
      if (!res.ok || !data.record) {
        setPanelError(data.error || 'Mise à jour impossible.');
        return;
      }
      setCodes((prev) => prev.map((c) => (c.id === item.id ? data.record! : c)));
    } catch {
      setPanelError('Erreur réseau.');
    }
  };

  const handleRegenerate = async (item: TrainerCodeRecord) => {
    if (!adminToken) return;
    setPanelError(null);
    setCopiedLatest(false);
    try {
      const res = await fetch(
        apiUrl(`/api/admin/trainer-codes/${encodeURIComponent(item.id)}/regenerate`),
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      if (res.status === 401) {
        onAdminLogout();
        return;
      }
      const data = (await res.json()) as {
        record?: TrainerCodeRecord;
        plainPassword?: string;
        error?: string;
      };
      if (!res.ok || !data.record || !data.plainPassword) {
        setPanelError(data.error || 'Régénération impossible.');
        return;
      }
      setCodes((prev) => prev.map((c) => (c.id === item.id ? data.record! : c)));
      setLatestPlain({ label: data.record.label, password: data.plainPassword });
    } catch {
      setPanelError('Erreur réseau.');
    }
  };

  const handleDelete = async (item: TrainerCodeRecord) => {
    if (!adminToken) return;
    setPanelError(null);
    try {
      const res = await fetch(apiUrl(`/api/admin/trainer-codes/${encodeURIComponent(item.id)}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onAdminLogout();
        return;
      }
      if (!res.ok) {
        setPanelError('Suppression impossible.');
        return;
      }
      setCodes((prev) => prev.filter((c) => c.id !== item.id));
    } catch {
      setPanelError('Erreur réseau.');
    }
  };

  const handleUpdateAdminPw = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setPwFeedback(null);
    const cleanNext = nextPw.trim();
    if (cleanNext.length < 6) {
      setPwFeedback({
        text: 'Le nouveau mot de passe doit contenir au moins 6 caractères.',
        ok: false,
      });
      return;
    }
    if (cleanNext !== confirmNextPw.trim()) {
      setPwFeedback({
        text: 'La confirmation ne correspond pas au nouveau mot de passe.',
        ok: false,
      });
      return;
    }
    try {
      const res = await fetch(apiUrl('/api/auth/admin/password'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ currentPassword: curPw, newPassword: cleanNext }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setPwFeedback({ text: data.error || 'Modification refusée.', ok: false });
        return;
      }
      setCurPw('');
      setNextPw('');
      setConfirmNextPw('');
      setPwFeedback({ text: 'Mot de passe administrateur mis à jour.', ok: true });
      void fetchStatus();
    } catch {
      setPwFeedback({ text: 'Erreur réseau.', ok: false });
    }
  };

  const handleCopyPlain = async () => {
    if (!latestPlain) return;
    try {
      await navigator.clipboard.writeText(latestPlain.password);
      setCopiedLatest(true);
      setTimeout(() => setCopiedLatest(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleApproveRequest = async (reqItem: TrainerAccessRequestRecord) => {
    if (!adminToken) return;
    setBusyRequestId(reqItem.id);
    setPanelError(null);
    try {
      const res = await fetch(
        apiUrl(`/api/admin/trainer-requests/${encodeURIComponent(reqItem.id)}/approve`),
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      if (res.status === 401) {
        onAdminLogout();
        return;
      }
      const data = (await res.json()) as {
        request?: TrainerAccessRequestRecord;
        codeRecord?: TrainerCodeRecord;
        error?: string;
      };
      if (!res.ok || !data.request) {
        setPanelError(data.error || 'Validation impossible.');
        return;
      }
      setRequests((prev) => {
        const next = prev.map((r) => (r.id === reqItem.id ? data.request! : r));
        onPendingCountChange?.(next.filter((r) => r.status === 'pending').length);
        return next;
      });
      if (data.codeRecord) {
        setCodes((prev) => [
          data.codeRecord!,
          ...prev.filter((c) => c.id !== data.codeRecord!.id),
        ]);
      }
    } catch {
      setPanelError('Erreur réseau.');
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleRejectRequest = async (reqItem: TrainerAccessRequestRecord) => {
    if (!adminToken) return;
    setBusyRequestId(reqItem.id);
    setPanelError(null);
    try {
      const res = await fetch(
        apiUrl(`/api/admin/trainer-requests/${encodeURIComponent(reqItem.id)}/reject`),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ reason: rejectReasonInput.trim() || undefined }),
        }
      );
      if (res.status === 401) {
        onAdminLogout();
        return;
      }
      const data = (await res.json()) as {
        request?: TrainerAccessRequestRecord;
        error?: string;
      };
      if (!res.ok || !data.request) {
        setPanelError(data.error || 'Refus impossible.');
        return;
      }
      setRequests((prev) => {
        const next = prev.map((r) => (r.id === reqItem.id ? data.request! : r));
        onPendingCountChange?.(next.filter((r) => r.status === 'pending').length);
        return next;
      });
      setRejectingId(null);
      setRejectReasonInput('');
    } catch {
      setPanelError('Erreur réseau.');
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleDeleteRequest = async (reqItem: TrainerAccessRequestRecord) => {
    if (!adminToken) return;
    setBusyRequestId(reqItem.id);
    setPanelError(null);
    try {
      const res = await fetch(
        apiUrl(`/api/admin/trainer-requests/${encodeURIComponent(reqItem.id)}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onAdminLogout();
        return;
      }
      if (!res.ok) {
        setPanelError('Suppression impossible.');
        return;
      }
      setRequests((prev) => {
        const next = prev.filter((r) => r.id !== reqItem.id);
        onPendingCountChange?.(next.filter((r) => r.status === 'pending').length);
        return next;
      });
    } catch {
      setPanelError('Erreur réseau.');
    } finally {
      setBusyRequestId(null);
    }
  };

  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-6"
    >
      <div
        className={`w-full ${
          activeTab === 'sessions' ? 'max-w-4xl' : 'max-w-2xl'
        } max-h-[90vh] flex flex-col rounded-2xl bg-[#131C31] border border-[#26334D] text-[#F8FAFC] overflow-hidden transition-all`}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#1E293B] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-5 h-5 text-[#FBBF24] shrink-0" />
            <h2 id="admin-modal-title" className="text-base sm:text-lg font-display font-bold truncate">
              Administration · Codes Formateurs
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E293B] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {!adminToken ? (
            loadingStatus && !status ? (
              <p className="text-sm text-[#94A3B8]">Vérification de l&apos;accès administrateur…</p>
            ) : status && !status.configured ? (
              <form onSubmit={handleClaim} className="space-y-4">
                <div className="space-y-1">
                  <h3 className="text-base font-display font-bold text-[#F8FAFC]">
                    Initialiser le mot de passe Admin
                  </h3>
                  <p className="text-xs sm:text-sm text-[#CBD5E1] leading-relaxed">
                    Aucun mot de passe administrateur n&apos;est encore enregistré sur ce serveur. Définissez votre mot de passe maintenant (il sera chiffré côté serveur) pour gérer les codes formateurs.
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="space-y-1">
                    <label htmlFor="admin-claim-pw" className="block text-xs font-semibold text-[#E2E8F0]">
                      Mot de passe administrateur (6 caractères min.) :
                    </label>
                    <div className="relative">
                      <input
                        id="admin-claim-pw"
                        type={showPassword ? 'text' : 'password'}
                        autoFocus
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        placeholder="Définissez votre mot de passe"
                        className="w-full pr-10 pl-3.5 py-2.5 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#FBBF24] outline-none text-sm text-[#F8FAFC]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((p) => !p)}
                        aria-label={showPassword ? 'Masquer' : 'Afficher'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="admin-claim-confirm" className="block text-xs font-semibold text-[#E2E8F0]">
                      Confirmer le mot de passe :
                    </label>
                    <input
                      id="admin-claim-confirm"
                      type={showPassword ? 'text' : 'password'}
                      value={confirmInput}
                      onChange={(e) => setConfirmInput(e.target.value)}
                      placeholder="Saisissez à nouveau le mot de passe"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#FBBF24] outline-none text-sm text-[#F8FAFC]"
                    />
                  </div>
                </div>

                {authError && (
                  <p role="alert" className="text-xs font-medium text-[#FCA5A5]">
                    {authError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#D97706] hover:bg-[#F59E0B] disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  {authBusy ? 'Enregistrement…' : 'Activer l’espace Admin'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-4">
                <div className="space-y-1">
                  <h3 className="text-base font-display font-bold text-[#F8FAFC]">
                    Connexion Administrateur
                  </h3>
                  <p className="text-xs text-[#94A3B8]">
                    Saisissez votre mot de passe pour générer et gérer les codes d&apos;accès formateur.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="admin-login-pw" className="block text-xs font-semibold text-[#E2E8F0]">
                    Mot de passe Admin :
                  </label>
                  <div className="relative">
                    <input
                      id="admin-login-pw"
                      type={showPassword ? 'text' : 'password'}
                      autoFocus
                      value={passwordInput}
                      onChange={(e) => {
                        setPasswordInput(e.target.value);
                        if (authError) setAuthError(null);
                      }}
                      placeholder={
                        status?.isDefaultPassword
                          ? 'Par défaut : 000000'
                          : 'Mot de passe administrateur'
                      }
                      className="w-full pr-10 pl-3.5 py-2.5 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#FBBF24] outline-none text-sm text-[#F8FAFC]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={showPassword ? 'Masquer' : 'Afficher'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {status?.isDefaultPassword && (
                    <p className="text-[11px] text-[#FDE68A]">
                      Mot de passe par défaut : <code className="font-mono font-bold">000000</code> (modifiable après connexion).
                    </p>
                  )}
                </div>

                {authError && (
                  <p role="alert" className="text-xs font-medium text-[#FCA5A5]">
                    {authError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#D97706] hover:bg-[#F59E0B] disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  {authBusy ? 'Connexion…' : 'Se connecter'}
                </button>

                {isNativeApk && (
                  <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#CBD5E1]">
                        <Server className="w-3.5 h-3.5 text-[#38BDF8]" />
                        <span>
                          Serveur APK :{' '}
                          <span
                            className={
                              serverReachable === 'ok'
                                ? 'text-[#34D399]'
                                : serverReachable === 'error'
                                  ? 'text-[#FCA5A5]'
                                  : 'text-[#FDE68A]'
                            }
                          >
                            {serverReachable === 'ok'
                              ? 'Connecté'
                              : serverReachable === 'error'
                                ? 'Inaccessible'
                                : 'Vérification…'}
                          </span>
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setServerConfigOpen((prev) => !prev)}
                        className="text-xs font-semibold text-[#38BDF8] hover:underline cursor-pointer"
                      >
                        {serverConfigOpen ? 'Masquer' : 'Configurer l’URL'}
                      </button>
                    </div>

                    {serverHttpError && (
                      <p className="text-[11px] text-[#FCA5A5] leading-relaxed">
                        {serverHttpError} Assurez-vous que l’application est bien publiée/partagée ou renseignez l’URL HTTPS du serveur.
                      </p>
                    )}

                    {serverConfigOpen && (
                      <div className="space-y-2 pt-1">
                        <input
                          type="url"
                          value={serverUrlDraft}
                          onChange={(e) => setServerUrlDraft(e.target.value)}
                          placeholder="https://votre-serveur.run.app"
                          className="w-full px-3 py-2 rounded-lg bg-[#131C31] border border-[#334155] text-xs font-mono text-[#F8FAFC]"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={handleSaveServerUrl}
                            className="px-3 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-xs font-semibold cursor-pointer"
                          >
                            Tester &amp; enregistrer
                          </button>
                          {getCustomServerUrl() && (
                            <button
                              type="button"
                              onClick={handleResetServerUrl}
                              className="px-3 py-1.5 rounded-lg bg-[#131C31] border border-[#334155] text-xs text-[#CBD5E1] cursor-pointer"
                            >
                              URL par défaut
                            </button>
                          )}
                        </div>
                        {serverUrlMsg && (
                          <p
                            className={`text-[11px] font-medium ${
                              serverUrlMsg.ok ? 'text-[#34D399]' : 'text-[#FCA5A5]'
                            }`}
                          >
                            {serverUrlMsg.text}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </form>
            )
          ) : (
            <>
              {/* Quick bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1E293B]">
                <button
                  type="button"
                  onClick={() => {
                    onEnterTrainerAsAdmin();
                    onClose();
                  }}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#8B5CF6] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <GraduationCap className="w-4 h-4" />
                  <span>Ouvrir l&apos;espace Formateur</span>
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  {!status?.viaEnv && (
                    <button
                      type="button"
                      onClick={() => {
                        setPwFormOpen((p) => !p);
                        setPwFeedback(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                        status?.isDefaultPassword
                          ? 'bg-[#451A03]/75 hover:bg-[#78350F]/80 border-[#F59E0B] text-[#FDE68A]'
                          : 'bg-[#0B1120] hover:bg-[#1E293B] border-[#334155] text-[#CBD5E1]'
                      }`}
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#FBBF24]" />
                      <span>
                        {status?.isDefaultPassword
                          ? 'Modifier le mot de passe'
                          : 'Mot de passe Admin'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onAdminLogout}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#FCA5A5] cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Déconnexion</span>
                  </button>
                </div>
              </div>

              <div
                className={`rounded-xl border px-3.5 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                  status?.turnActive
                    ? 'bg-[#064E3B]/45 border-[#10B981]/50 text-[#A7F3D0]'
                    : 'bg-[#0B1120] border-[#26334D] text-[#CBD5E1]'
                }`}
              >
                <span>
                  Relais audio WebRTC (Cloudflare TURN) :{' '}
                  <strong className={status?.turnActive ? 'text-[#34D399]' : 'text-[#FBBF24]'}>
                    {status?.turnActive ? 'Actif (4G/Wi-Fi fiabilisés)' : 'STUN seul (non configuré)'}
                  </strong>
                </span>
                {!status?.turnActive && (
                  <span className="text-[11px] text-[#94A3B8]">
                    Ajoutez CLOUDFLARE_TURN_KEY_ID et CLOUDFLARE_TURN_API_TOKEN dans Secrets.
                  </span>
                )}
              </div>

              {status?.isDefaultPassword && !status?.viaEnv && !pwFormOpen && (
                <div className="rounded-xl bg-[#451A03]/60 border border-[#F59E0B]/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#FDE68A]">
                  <span>
                    Vous utilisez actuellement le mot de passe par défaut (<code className="font-mono font-bold">000000</code>). Pensez à le personnaliser.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPwFormOpen(true);
                      setPwFeedback(null);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#D97706] hover:bg-[#F59E0B] text-white font-semibold cursor-pointer"
                  >
                    Changer maintenant
                  </button>
                </div>
              )}

              {/* Optional Change Admin Password */}
              {pwFormOpen && !status?.viaEnv && (
                <form
                  onSubmit={handleUpdateAdminPw}
                  className="rounded-xl bg-[#0B1120] border border-[#26334D] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-[#F8FAFC]">
                      Modifier le mot de passe Admin
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowChangePw((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                    >
                      {showChangePw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{showChangePw ? 'Masquer' : 'Afficher'}</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type={showChangePw ? 'text' : 'password'}
                      value={curPw}
                      onChange={(e) => setCurPw(e.target.value)}
                      placeholder={
                        status?.isDefaultPassword
                          ? 'Actuel (000000)'
                          : 'Mot de passe actuel'
                      }
                      className="px-3 py-2 rounded-lg bg-[#131C31] border border-[#334155] text-xs text-[#F8FAFC]"
                    />
                    <input
                      type={showChangePw ? 'text' : 'password'}
                      value={nextPw}
                      onChange={(e) => setNextPw(e.target.value)}
                      placeholder="Nouveau (6+ car.)"
                      className="px-3 py-2 rounded-lg bg-[#131C31] border border-[#334155] text-xs text-[#F8FAFC]"
                    />
                    <input
                      type={showChangePw ? 'text' : 'password'}
                      value={confirmNextPw}
                      onChange={(e) => setConfirmNextPw(e.target.value)}
                      placeholder="Confirmer le nouveau"
                      className="px-3 py-2 rounded-lg bg-[#131C31] border border-[#334155] text-xs text-[#F8FAFC]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`text-xs font-medium ${
                        pwFeedback?.ok ? 'text-[#34D399]' : 'text-[#FCA5A5]'
                      }`}
                    >
                      {pwFeedback?.text || ''}
                    </span>
                    <button
                      type="submit"
                      className="px-3.5 py-1.5 rounded-lg bg-[#D97706] hover:bg-[#F59E0B] text-white text-xs font-semibold cursor-pointer"
                    >
                      Mettre à jour
                    </button>
                  </div>
                </form>
              )}

              {/* Tabs */}
              <div
                role="tablist"
                aria-label="Sections d'administration"
                className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-1 rounded-xl bg-[#0B1120] border border-[#26334D]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'requests'}
                  onClick={() => setActiveTab('requests')}
                  className={`min-h-[38px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'requests'
                      ? 'bg-[#7C3AED] text-white'
                      : 'text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  Demandes reçues{pendingCount > 0 ? ` (${pendingCount})` : ''}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'codes'}
                  onClick={() => setActiveTab('codes')}
                  className={`min-h-[38px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'codes'
                      ? 'bg-[#0284C7] text-white'
                      : 'text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  Codes formateurs ({codes.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'trainers'}
                  onClick={() => setActiveTab('trainers')}
                  className={`min-h-[38px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'trainers'
                      ? 'bg-[#059669] text-white'
                      : 'text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  Formateurs inscrits ({trainers.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'sessions'}
                  onClick={() => setActiveTab('sessions')}
                  className={`min-h-[38px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'sessions'
                      ? 'bg-[#D97706] text-white'
                      : 'text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  Suivi &amp; Participants{trainingSessionCount !== null ? ` (${trainingSessionCount})` : ''}
                </button>
              </div>

              {panelError && (
                <p role="alert" className="text-xs font-medium text-[#FCA5A5]">
                  {panelError}
                </p>
              )}

              {activeTab === 'requests' ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#94A3B8]">
                    <span className="font-semibold text-[#E2E8F0]">
                      Propositions de formations &amp; demandes d&apos;accès
                    </span>
                    <button
                      type="button"
                      onClick={() => adminToken && void fetchRequests(adminToken)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingRequests ? 'animate-spin' : ''}`} />
                      <span>Actualiser</span>
                    </button>
                  </div>

                  {loadingRequests && requests.length === 0 ? (
                    <p className="text-xs text-[#94A3B8]">Chargement des demandes…</p>
                  ) : requests.length === 0 ? (
                    <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-4 text-xs text-[#94A3B8] leading-relaxed">
                      Aucune proposition de formation reçue pour l&apos;instant. Lorsqu&apos;un formateur soumet une demande depuis l&apos;accueil, elle apparaît ici pour validation en un clic.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#1E293B] rounded-xl bg-[#0B1120] border border-[#26334D]">
                      {requests.map((reqItem) => {
                        const isPending = reqItem.status === 'pending';
                        const isBusy = busyRequestId === reqItem.id;
                        const isRejecting = rejectingId === reqItem.id;
                        const createdDate = new Date(reqItem.createdAt).toLocaleString('fr-FR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        });

                        return (
                          <div key={reqItem.id} className="p-4 space-y-2.5">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 space-y-0.5">
                                <div className="text-sm font-bold text-[#F8FAFC] break-words">
                                  {reqItem.formationTitle}
                                </div>
                                <div className="text-xs text-[#CBD5E1]">
                                  Par <span className="font-semibold text-white">{reqItem.name}</span>
                                  {reqItem.contact ? ` · ${reqItem.contact}` : ''}
                                  <span className="text-[#64748B]"> · {createdDate}</span>
                                </div>
                              </div>

                              <span
                                className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${
                                  reqItem.status === 'approved'
                                    ? 'text-[#34D399]'
                                    : reqItem.status === 'rejected'
                                      ? 'text-[#FCA5A5]'
                                      : 'text-[#FBBF24]'
                                }`}
                              >
                                {reqItem.status === 'approved' ? (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Validée</span>
                                  </>
                                ) : reqItem.status === 'rejected' ? (
                                  <>
                                    <XCircle className="w-3.5 h-3.5" />
                                    <span>Refusée</span>
                                  </>
                                ) : (
                                  <>
                                    <Clock className="w-3.5 h-3.5" />
                                    <span>En attente</span>
                                  </>
                                )}
                              </span>
                            </div>

                            {reqItem.message && (
                              <p className="text-xs text-[#94A3B8] bg-[#131C31] border border-[#1E293B] rounded-lg px-3 py-2 break-words">
                                {reqItem.message}
                              </p>
                            )}

                            {reqItem.status === 'rejected' && reqItem.rejectionReason && (
                              <p className="text-xs text-[#FCA5A5]">
                                Motif : {reqItem.rejectionReason}
                              </p>
                            )}

                            {isPending && !isRejecting && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleApproveRequest(reqItem)}
                                  className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#059669] hover:bg-[#10B981] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>{isBusy ? 'Validation…' : 'Valider l’accès'}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setRejectingId(reqItem.id);
                                    setRejectReasonInput('');
                                  }}
                                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#131C31] hover:bg-[#450A0A] border border-[#334155] text-xs font-semibold text-[#FCA5A5] cursor-pointer"
                                >
                                  Refuser
                                </button>
                              </div>
                            )}

                            {isPending && isRejecting && (
                              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                                <input
                                  type="text"
                                  maxLength={160}
                                  autoFocus
                                  value={rejectReasonInput}
                                  onChange={(e) => setRejectReasonInput(e.target.value)}
                                  placeholder="Motif du refus (optionnel)"
                                  className="flex-1 px-3 py-1.5 rounded-lg bg-[#131C31] border border-[#334155] text-xs text-[#F8FAFC] placeholder:text-[#64748B]"
                                />
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleRejectRequest(reqItem)}
                                    className="px-3 py-1.5 rounded-lg bg-[#B91C1C] hover:bg-[#DC2626] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                                  >
                                    Confirmer le refus
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRejectingId(null);
                                      setRejectReasonInput('');
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#131C31] border border-[#334155] text-xs text-[#CBD5E1] cursor-pointer"
                                  >
                                    Annuler
                                  </button>
                                </div>
                              </div>
                            )}

                            {!isPending && (
                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleDeleteRequest(reqItem)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#131C31] hover:bg-[#450A0A] border border-[#26334D] text-xs text-[#FCA5A5] cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Supprimer</span>
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : activeTab === 'codes' ? (
                <>
                  {/* Create Trainer Password */}
                  <form onSubmit={handleGenerateCode} className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-display font-bold text-[#F8FAFC]">
                        Générer un mot de passe formateur
                      </h3>
                      <button
                        type="button"
                        onClick={() => setShowCustomField((p) => !p)}
                        className="text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer"
                      >
                        {showCustomField ? 'Génération automatique' : 'Saisir un code personnalisé'}
                      </button>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        type="text"
                        maxLength={40}
                        value={newLabel}
                        onChange={(e) => setNewLabel(e.target.value)}
                        placeholder="Nom du formateur (ex. Mme Martin)"
                        className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-sm text-[#F8FAFC] placeholder:text-[#64748B]"
                      />
                      {showCustomField && (
                        <input
                          type="text"
                          maxLength={64}
                          value={newCustomCode}
                          onChange={(e) => setNewCustomCode(e.target.value)}
                          placeholder="Code perso (6+ car.)"
                          className="sm:w-48 px-3.5 py-2.5 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none font-mono text-sm text-[#F8FAFC]"
                        />
                      )}
                      <button
                        type="submit"
                        disabled={creatingCode}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{creatingCode ? 'Création…' : 'Générer'}</span>
                      </button>
                    </div>
                  </form>

                  {/* Newly Generated Password Reveal */}
                  {latestPlain && (
                    <div className="rounded-xl bg-[#064E3B]/50 border border-[#34D399]/50 p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#A7F3D0]">
                          Nouveau mot de passe généré pour {latestPlain.label} :
                        </span>
                        <button
                          type="button"
                          onClick={() => setLatestPlain(null)}
                          className="text-xs text-[#A7F3D0] hover:text-white cursor-pointer"
                        >
                          Masquer
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <code className="font-mono text-lg sm:text-xl font-bold tracking-wider text-white select-all">
                          {latestPlain.password}
                        </code>
                        <button
                          type="button"
                          onClick={handleCopyPlain}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#059669] hover:bg-[#10B981] text-white text-xs font-semibold cursor-pointer"
                        >
                          {copiedLatest ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedLatest ? 'Copié' : 'Copier'}</span>
                        </button>
                      </div>
                      <p className="text-xs text-[#D1FAE5]/90">
                        Transmettez ce code au formateur maintenant : seul son empreinte chiffrée est conservée.
                      </p>
                    </div>
                  )}

                  {/* Existing Trainer Codes List */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                      <span className="font-semibold text-[#E2E8F0]">
                        Codes formateurs enregistrés
                      </span>
                      <span className="tabular-nums">
                        {codes.length} {codes.length > 1 ? 'codes' : 'code'}
                      </span>
                    </div>

                    {loadingCodes ? (
                      <p className="text-xs text-[#94A3B8]">Chargement…</p>
                    ) : codes.length === 0 ? (
                      <p className="text-xs text-[#94A3B8] py-3">
                        Aucun mot de passe formateur créé pour le moment. Utilisez le bouton « Générer » ci-dessus.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#1E293B] rounded-xl bg-[#0B1120] border border-[#26334D]">
                        {codes.map((item) => (
                          <div
                            key={item.id}
                            className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                                <span className="truncate">{item.label}</span>
                                <span className="text-[#475569]">·</span>
                                <span
                                  className={`text-xs font-medium ${
                                    item.active ? 'text-[#34D399]' : 'text-[#FCA5A5]'
                                  }`}
                                >
                                  {item.active ? 'Actif' : 'Révoqué'}
                                </span>
                              </div>
                              {item.formationTitle && (
                                <div className="text-xs text-[#C4B5FD] truncate">
                                  Formation : {item.formationTitle}
                                </div>
                              )}
                              <div className="text-xs text-[#94A3B8] font-mono tabular-nums">
                                {item.hint} · {item.useCount} connexion{item.useCount > 1 ? 's' : ''}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleRegenerate(item)}
                                title="Régénérer un nouveau mot de passe"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#131C31] hover:bg-[#1E293B] border border-[#26334D] text-xs font-medium text-[#38BDF8] cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                <span>Régénérer</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleActive(item)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#131C31] hover:bg-[#1E293B] border border-[#26334D] text-xs font-medium text-[#CBD5E1] cursor-pointer"
                              >
                                {item.active ? 'Révoquer' : 'Activer'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(item)}
                                title="Supprimer ce code"
                                aria-label={`Supprimer ${item.label}`}
                                className="p-1.5 rounded-lg bg-[#131C31] hover:bg-[#450A0A] border border-[#26334D] text-[#FCA5A5] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : activeTab === 'sessions' ? (
                <TrainingParticipantsPanel
                  mode="admin"
                  authToken={adminToken}
                  onSessionCountChange={setTrainingSessionCount}
                  onAuthExpired={onAdminLogout}
                />
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#94A3B8]">
                    <span className="font-semibold text-[#E2E8F0]">
                      Formateurs Google et comptes enregistrés ({trainers.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => void fetchTrainers()}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingTrainers ? 'animate-spin' : ''}`} />
                      <span>Actualiser</span>
                    </button>
                  </div>

                  {loadingTrainers && trainers.length === 0 ? (
                    <p className="text-xs text-[#94A3B8]">Chargement des formateurs inscrits…</p>
                  ) : trainers.length === 0 ? (
                    <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-4 text-xs text-[#94A3B8] leading-relaxed">
                      Aucun formateur n&apos;est encore inscrit dans la base Firestore.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#1E293B] rounded-xl bg-[#0B1120] border border-[#26334D]">
                      {trainers.map((t) => (
                        <div key={t.uid} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                              <span className="truncate">{t.displayName}</span>
                              <span className="text-[#475569]">·</span>
                              <span className="font-mono text-xs text-[#38BDF8] truncate">{t.email}</span>
                              <span
                                className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                                  t.blocked
                                    ? 'bg-[#450A0A] text-[#FCA5A5] border border-[#DC2626]/50'
                                    : 'bg-[#064E3B] text-[#34D399] border border-[#10B981]/50'
                                }`}
                              >
                                {t.blocked ? 'Bloqué' : 'Actif'}
                              </span>
                            </div>
                            <div className="text-xs text-[#94A3B8] truncate">
                              {t.headline || 'Formateur SAPIENS'} {t.subjects.length > 0 ? `· ${t.subjects.join(', ')}` : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setMessagingTrainer(t);
                                setMessageText('');
                                setMessageFeedback(null);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0C4A6E]/60 hover:bg-[#0284C7] border border-[#38BDF8]/40 text-xs font-semibold text-[#BAE6FD] hover:text-white cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5 text-[#38BDF8]" />
                              <span>Message</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleBlockTrainer(t)}
                              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                                t.blocked
                                  ? 'bg-[#064E3B]/70 hover:bg-[#059669] border-[#34D399]/50 text-white'
                                  : 'bg-[#450A0A]/70 hover:bg-[#7F1D1D] border-[#DC2626]/50 text-[#FECACA]'
                              }`}
                            >
                              {t.blocked ? (
                                <>
                                  <Unlock className="w-3.5 h-3.5 text-[#34D399]" />
                                  <span>Débloquer</span>
                                </>
                              ) : (
                                <>
                                  <Lock className="w-3.5 h-3.5 text-[#F87171]" />
                                  <span>Bloquer</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {messagingTrainer && (
                    <div className="rounded-xl bg-[#131C31] border border-[#38BDF8]/50 p-4 space-y-3 mt-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#F8FAFC] inline-flex items-center gap-1.5">
                          <Mail className="w-4 h-4 text-[#38BDF8]" />
                          <span>Envoyer un message à {messagingTrainer.displayName} ({messagingTrainer.email})</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setMessagingTrainer(null)}
                          className="p-1 rounded hover:bg-[#1E293B] text-[#94A3B8] hover:text-white"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <form onSubmit={handleSendTrainerMessage} className="space-y-2.5">
                        <textarea
                          rows={3}
                          maxLength={500}
                          required
                          value={messageText}
                          onChange={(e) => setMessageText(e.target.value)}
                          placeholder="Écrivez votre message ou consigne administrative ici..."
                          className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs text-[#F8FAFC] resize-none"
                        />
                        {messageFeedback && (
                          <div className="text-xs font-semibold text-[#34D399]">
                            {messageFeedback}
                          </div>
                        )}
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setMessagingTrainer(null)}
                            className="px-3 py-1.5 rounded-lg bg-[#0B1120] border border-[#334155] text-xs text-[#CBD5E1]"
                          >
                            Annuler
                          </button>
                          <button
                            type="submit"
                            disabled={sendingMessage || !messageText.trim()}
                            className="px-4 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0EA5E9] disabled:opacity-50 text-white text-xs font-bold"
                          >
                            {sendingMessage ? 'Envoi...' : 'Envoyer le message'}
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
