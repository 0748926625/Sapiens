import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eye,
  EyeOff,
  FilePlus2,
  GraduationCap,
  KeyRound,
  Lock,
  LogOut,
  Menu,
  RefreshCw,
  ShieldCheck,
  User,
  Video,
  XCircle,
  Youtube,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import type { TrainerAccessRequestRecord, TrainerRequestStatus } from '../types/auth';
import { apiUrl } from '../utils/serverUrl';
import { signInTrainerWithGoogle } from '../services/firebaseTrainerService';

interface RolePortalScreenProps {
  hasTrainerAccess: boolean;
  trainerLabel: string | null;
  isGoogleTrainer?: boolean;
  googleUserEmail?: string | null;
  pendingRequestsCount?: number;
  onSelectStudent: () => void;
  onTrainerAuthenticated: (token: string, label: string | null) => void;
  onTrainerLogout?: () => void;
  onEnterTrainerDirect: () => void;
  onOpenAdmin: () => void;
  onOpenTrainerProfiles: () => void;
  onOpenTutorialStudio?: () => void;
}

type TrainerPanelMode = 'idle' | 'login' | 'proposal';

interface SubmittedProposalState {
  request: TrainerAccessRequestRecord;
  trackingToken: string;
  chosenPassword: string;
  rejectionReason: string | null;
}

export function RolePortalScreen({
  hasTrainerAccess,
  trainerLabel,
  isGoogleTrainer = false,
  googleUserEmail = null,
  pendingRequestsCount = 0,
  onSelectStudent,
  onTrainerAuthenticated,
  onTrainerLogout,
  onEnterTrainerDirect,
  onOpenAdmin,
  onOpenTrainerProfiles,
  onOpenTutorialStudio,
}: RolePortalScreenProps) {
  const [panelMode, setPanelMode] = useState<TrainerPanelMode>('idle');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Google Sign-In state
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);

  // Existing trainer login state
  const [codeInput, setCodeInput] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Formation proposal / access request state
  const [propName, setPropName] = useState('');
  const [propFormation, setPropFormation] = useState('');
  const [propContact, setPropContact] = useState('');
  const [propMessage, setPropMessage] = useState('');
  const [propPassword, setPropPassword] = useState('');
  const [showPropPassword, setShowPropPassword] = useState(false);
  const [propBusy, setPropBusy] = useState(false);
  const [propError, setPropError] = useState<string | null>(null);
  const [submittedProposal, setSubmittedProposal] = useState<SubmittedProposalState | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [enteringApproved, setEnteringApproved] = useState(false);

  const authenticateWithCode = useCallback(
    async (rawCode: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      try {
        const res = await fetch(apiUrl('/api/auth/trainer/login'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: rawCode }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          token?: string;
          label?: string | null;
          error?: string;
        };
        if (!res.ok || !data.token) {
          return { ok: false, error: data.error || 'Code formateur invalide.' };
        }
        onTrainerAuthenticated(data.token, data.label ?? null);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Impossible de joindre le serveur.' };
      }
    },
    [onTrainerAuthenticated]
  );

  const handleGoogleSignIn = async () => {
    setGoogleBusy(true);
    setGoogleError(null);
    setErrorMsg(null);
    try {
      const { user, idToken } = await signInTrainerWithGoogle();
      const res = await fetch(apiUrl('/api/auth/trainer/google'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        label?: string | null;
        error?: string;
      };
      if (!res.ok || !data.token) {
        setGoogleError(data.error || 'Connexion Google refusée par le serveur.');
        return;
      }
      onTrainerAuthenticated(data.token, data.label ?? user.displayName ?? null);
      setPanelMode('idle');
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setGoogleError('Connexion Google annulée.');
      } else if (code === 'auth/popup-blocked') {
        setGoogleError(
          'La fenêtre Google a été bloquée par votre navigateur. Autorisez les popups puis réessayez.'
        );
      } else {
        setGoogleError(
          err instanceof Error && err.message
            ? err.message
            : 'Impossible de se connecter avec Google.'
        );
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleTrainerSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = codeInput.trim();
    if (!trimmed) {
      setErrorMsg('Saisissez votre code formateur.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    const result = await authenticateWithCode(trimmed);
    setSubmitting(false);
    if (!result.ok) {
      setErrorMsg(result.error);
      return;
    }
    setCodeInput('');
    setPanelMode('idle');
  };

  const handleProposalSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const name = propName.trim();
    const formationTitle = propFormation.trim();
    const password = propPassword.trim();

    if (name.length < 2) {
      setPropError('Indiquez votre nom ou prénom (2 caractères min.).');
      return;
    }
    if (formationTitle.length < 3) {
      setPropError('Indiquez l’intitulé de la formation proposée (3 caractères min.).');
      return;
    }
    if (password.length < 6) {
      setPropError('Choisissez un mot de passe d’accès d’au moins 6 caractères.');
      return;
    }

    setPropBusy(true);
    setPropError(null);
    try {
      const res = await fetch(apiUrl('/api/trainer-requests'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          formationTitle,
          contact: propContact.trim(),
          message: propMessage.trim(),
          password,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        request?: TrainerAccessRequestRecord;
        trackingToken?: string;
        error?: string;
      };
      if (!res.ok || !data.request || !data.trackingToken) {
        setPropError(data.error || 'Impossible d’enregistrer la demande.');
        return;
      }
      setSubmittedProposal({
        request: data.request,
        trackingToken: data.trackingToken,
        chosenPassword: password,
        rejectionReason: null,
      });
      setPropPassword('');
    } catch {
      setPropError('Impossible de joindre le serveur.');
    } finally {
      setPropBusy(false);
    }
  };

  const refreshProposalStatus = useCallback(async () => {
    if (!submittedProposal) return;
    setCheckingStatus(true);
    try {
      const res = await fetch(
        apiUrl(`/api/trainer-requests/status?id=${encodeURIComponent(submittedProposal.request.id)}`),
        {
          headers: {
            'X-Tracking-Token': submittedProposal.trackingToken,
          },
        }
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        status?: TrainerRequestStatus;
        reviewedAt?: number | null;
        rejectionReason?: string | null;
      };
      if (!data.status) return;
      setSubmittedProposal((prev) =>
        prev
          ? {
              ...prev,
              request: {
                ...prev.request,
                status: data.status!,
                reviewedAt: data.reviewedAt ?? prev.request.reviewedAt,
              },
              rejectionReason: data.rejectionReason ?? null,
            }
          : null
      );
    } catch {
      // ignore transient polling errors
    } finally {
      setCheckingStatus(false);
    }
  }, [submittedProposal]);

  useEffect(() => {
    if (!submittedProposal || submittedProposal.request.status !== 'pending') return;
    const timer = window.setInterval(() => {
      void refreshProposalStatus();
    }, 8000);
    return () => window.clearInterval(timer);
  }, [submittedProposal, refreshProposalStatus]);

  const handleEnterAfterApproval = async () => {
    if (!submittedProposal) return;
    setEnteringApproved(true);
    setPropError(null);
    const result = await authenticateWithCode(submittedProposal.chosenPassword);
    setEnteringApproved(false);
    if (!result.ok) {
      setPropError(result.error);
      return;
    }
    setSubmittedProposal(null);
    setPanelMode('idle');
  };

  return (
    <div className="min-h-screen w-full flex flex-col bg-[#0B1120] text-[#F8FAFC]">
      <header className="bg-[#111827] border-b border-[#1E293B] shrink-0 relative z-30">
        <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <span className="text-lg font-display font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0">
              SAPIENS
            </span>
            <span className="hidden sm:inline text-xs font-medium text-[#94A3B8] truncate">
              Plateforme de cours &amp; formations
            </span>
          </div>

          {/* Desktop / Tablet header buttons */}
          <div className="hidden sm:flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenTrainerProfiles}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#334155] bg-[#131C31] hover:border-[#38BDF8] hover:text-[#BAE6FD] text-xs font-semibold text-[#E2E8F0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Youtube className="w-4 h-4 text-[#EF4444]" />
              <span>Formateurs &amp; vidéos</span>
            </button>
            <PWAInstallButton />
            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#334155] bg-[#131C31] hover:border-[#F59E0B] hover:text-[#FDE68A] text-xs font-semibold text-[#E2E8F0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-[#FBBF24]" />
              <span>
                Admin{pendingRequestsCount > 0 ? ` (${pendingRequestsCount})` : ''}
              </span>
            </button>
          </div>

          {/* Mobile compact dropdown trigger */}
          <div className="sm:hidden relative shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label="Ouvrir le menu"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border border-[#334155] bg-[#131C31] hover:border-[#38BDF8] text-xs font-semibold text-[#F8FAFC] cursor-pointer"
            >
              <Menu className="w-4 h-4 text-[#38BDF8]" />
              <span>Menu</span>
              {pendingRequestsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-[#F59E0B] text-[#0B1120] font-mono text-[10px] font-bold tabular-nums">
                  {pendingRequestsCount}
                </span>
              )}
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${mobileMenuOpen ? 'rotate-180' : ''}`} />
            </button>

            {mobileMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setMobileMenuOpen(false)}
                />
                <div className="absolute right-0 top-full mt-2 w-60 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-[#131C31] border border-[#334155] shadow-2xl p-2 space-y-1 z-50">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenTrainerProfiles();
                    }}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#E2E8F0] hover:bg-[#1E293B] flex items-center gap-2.5 cursor-pointer"
                  >
                    <Youtube className="w-4 h-4 text-[#EF4444] shrink-0" />
                    <span>Formateurs &amp; vidéos</span>
                  </button>
                  <PWAInstallButton
                    variant="menu-item"
                    onAfterClick={() => setMobileMenuOpen(false)}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenAdmin();
                    }}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#E2E8F0] hover:bg-[#1E293B] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-[#FBBF24] shrink-0" />
                      <span>Administration</span>
                    </span>
                    {pendingRequestsCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-[#F59E0B] text-[#0B1120] font-mono text-[11px] font-bold tabular-nums">
                        {pendingRequestsCount}
                      </span>
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-8 sm:py-12">
        <div className="w-full max-w-4xl space-y-8">
          <div className="text-center space-y-2.5 max-w-2xl mx-auto">
            <h1 className="text-3xl sm:text-4xl font-display font-bold tracking-tight text-[#F8FAFC] [text-wrap:balance]">
              Choisissez votre espace
            </h1>
            <p className="text-sm sm:text-base text-[#94A3B8]">
              Plateforme de cours &amp; formations : classes virtuelles en direct, exercices interactifs et défis en temps réel.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
            {/* Espace Élève */}
            <div className="rounded-2xl bg-[#131C31] border border-[#26334D] p-6 sm:p-7 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <div className="w-12 h-12 rounded-xl bg-[#0C4A6E]/70 border border-[#38BDF8]/40 flex items-center justify-center">
                  <User className="w-6 h-6 text-[#38BDF8]" />
                </div>

                <div className="space-y-2">
                  <h2 className="text-2xl font-display font-bold text-[#F8FAFC]">
                    Élève
                  </h2>
                  <p className="text-sm text-[#CBD5E1] leading-relaxed">
                    Accédez aux exercices d&apos;entraînement, affrontez vos camarades en duel ou rejoignez la classe de votre professeur.
                  </p>
                </div>

                <ul className="space-y-1.5 text-xs text-[#94A3B8]">
                  <li>Mode Solo progressif et mémo des formules</li>
                  <li>Défis et Duels multijoueurs</li>
                  <li>Rejoindre une classe avec un code ou un salon ouvert</li>
                </ul>
              </div>

              <button
                type="button"
                onClick={onSelectStudent}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-base font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>Entrer comme Élève</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {/* Espace Formateur */}
            <div className="rounded-2xl bg-[#131C31] border border-[#26334D] p-6 sm:p-7 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="w-12 h-12 rounded-xl bg-[#4C1D95]/60 border border-[#A78BFA]/40 flex items-center justify-center">
                    <GraduationCap className="w-6 h-6 text-[#C4B5FD]" />
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#CBD5E1]">
                    <Lock className="w-3.5 h-3.5 text-[#A78BFA]" />
                    <span>
                      {hasTrainerAccess
                        ? isGoogleTrainer
                          ? 'Google connecté'
                          : 'Session active'
                        : 'Compte Google ou Code'}
                    </span>
                  </span>
                </div>

                <div className="space-y-2">
                  <h2 className="text-2xl font-display font-bold text-[#F8FAFC]">
                    Formateur
                  </h2>
                  <p className="text-sm text-[#CBD5E1] leading-relaxed">
                    Créez une classe virtuelle, publiez des expressions visuelles ou mathématiques au tableau, corrigez les copies et échangez à la voix.
                  </p>
                </div>

                {panelMode === 'idle' && (
                  <ul className="space-y-1.5 text-xs text-[#94A3B8]">
                    <li>Connexion rapide avec votre compte Google et profil permanent</li>
                    <li>Création de classe (avec code ou salon ouvert)</li>
                    <li>Tableaux publics, par groupe de niveau et privés</li>
                  </ul>
                )}

                {panelMode === 'login' && !hasTrainerAccess && (
                  <form onSubmit={handleTrainerSubmit} className="space-y-3 pt-1">
                    <button
                      type="button"
                      disabled={googleBusy}
                      onClick={() => void handleGoogleSignIn()}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-[#F1F5F9] disabled:opacity-60 text-[#0F172A] text-sm font-bold inline-flex items-center justify-center gap-2.5 shadow-sm transition-colors cursor-pointer"
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                        />
                      </svg>
                      <span>{googleBusy ? 'Connexion Google…' : 'Se connecter avec Google'}</span>
                    </button>

                    {googleError && (
                      <p role="alert" className="text-xs font-medium text-[#FCA5A5]">
                        {googleError}
                      </p>
                    )}

                    <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
                      <div className="h-px flex-1 bg-[#26334D]" />
                      <span>ou avec un code formateur</span>
                      <div className="h-px flex-1 bg-[#26334D]" />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="trainer-access-code"
                        className="block text-xs font-semibold text-[#E2E8F0]"
                      >
                        Code ou mot de passe formateur :
                      </label>
                      <div className="relative">
                        <input
                          id="trainer-access-code"
                          type={showCode ? 'text' : 'password'}
                          autoFocus
                          value={codeInput}
                          onChange={(e) => {
                            setCodeInput(e.target.value);
                            if (errorMsg) setErrorMsg(null);
                          }}
                          placeholder="Code fourni ou choisi lors de la demande"
                          className="w-full pr-10 pl-3.5 py-2.5 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#A78BFA] outline-none font-mono text-sm text-[#F8FAFC] placeholder:text-[#64748B]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCode((p) => !p)}
                          aria-label={showCode ? 'Masquer le code' : 'Afficher le code'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                        >
                          {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {errorMsg && (
                      <p role="alert" className="text-xs font-medium text-[#FCA5A5]">
                        {errorMsg}
                      </p>
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#7C3AED] hover:bg-[#8B5CF6] disabled:opacity-50 text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {submitting ? 'Vérification…' : 'Valider le code'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPanelMode('idle');
                          setErrorMsg(null);
                        }}
                        className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] transition-colors cursor-pointer"
                      >
                        Retour
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setPanelMode('proposal');
                      }}
                      className="text-xs font-medium text-[#C4B5FD] hover:underline cursor-pointer"
                    >
                      Pas encore de code ? Proposer une formation
                    </button>
                  </form>
                )}

                {panelMode === 'proposal' && !hasTrainerAccess && (
                  submittedProposal ? (
                    <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="text-xs font-semibold text-[#94A3B8]">
                            Formation proposée
                          </div>
                          <div className="text-sm font-bold text-[#F8FAFC] break-words">
                            {submittedProposal.request.formationTitle}
                          </div>
                        </div>
                        {submittedProposal.request.status === 'approved' ? (
                          <CheckCircle2 className="w-5 h-5 text-[#34D399] shrink-0" />
                        ) : submittedProposal.request.status === 'rejected' ? (
                          <XCircle className="w-5 h-5 text-[#FCA5A5] shrink-0" />
                        ) : (
                          <Clock className="w-5 h-5 text-[#FBBF24] shrink-0" />
                        )}
                      </div>

                      {submittedProposal.request.status === 'pending' && (
                        <p className="text-xs text-[#CBD5E1] leading-relaxed">
                          Demande transmise au super admin. Dès qu&apos;il la valide, vous pourrez accéder à votre espace formateur avec le mot de passe choisi.
                        </p>
                      )}

                      {submittedProposal.request.status === 'approved' && (
                        <p className="text-xs font-medium text-[#6EE7B7] leading-relaxed">
                          Validé par le super admin ! Votre accès Formateur est désormais actif.
                        </p>
                      )}

                      {submittedProposal.request.status === 'rejected' && (
                        <div className="text-xs text-[#FCA5A5] space-y-1">
                          <p className="font-semibold">Demande non retenue par le super admin.</p>
                          {submittedProposal.rejectionReason && (
                            <p className="text-[#CBD5E1]">
                              Motif : {submittedProposal.rejectionReason}
                            </p>
                          )}
                        </div>
                      )}

                      {propError && (
                        <p role="alert" className="text-xs font-medium text-[#FCA5A5]">
                          {propError}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {submittedProposal.request.status === 'approved' ? (
                          <button
                            type="button"
                            disabled={enteringApproved}
                            onClick={handleEnterAfterApproval}
                            className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#10B981] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                          >
                            <span>
                              {enteringApproved ? 'Connexion…' : 'Entrer dans l’espace Formateur'}
                            </span>
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        ) : submittedProposal.request.status === 'rejected' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSubmittedProposal(null);
                              setPropError(null);
                            }}
                            className="flex-1 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#8B5CF6] text-white text-xs font-semibold transition-colors cursor-pointer"
                          >
                            Envoyer une nouvelle demande
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={checkingStatus}
                            onClick={() => void refreshProposalStatus()}
                            className="flex-1 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#1E293B] hover:bg-[#334155] border border-[#334155] text-xs font-semibold text-[#E2E8F0] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                            <span>Vérifier la validation</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setPanelMode('idle');
                            setPropError(null);
                          }}
                          className="min-h-[40px] px-3 py-2 rounded-xl bg-[#131C31] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] transition-colors cursor-pointer"
                        >
                          Fermer
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleProposalSubmit} className="space-y-2.5 pt-1">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <label htmlFor="prop-name" className="block text-xs font-semibold text-[#E2E8F0]">
                            Votre nom *
                          </label>
                          <input
                            id="prop-name"
                            type="text"
                            maxLength={50}
                            autoFocus
                            value={propName}
                            onChange={(e) => {
                              setPropName(e.target.value);
                              if (propError) setPropError(null);
                            }}
                            placeholder="Ex. : M. Diallo"
                            className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#A78BFA] outline-none text-sm text-[#F8FAFC] placeholder:text-[#64748B]"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="prop-contact" className="block text-xs font-semibold text-[#E2E8F0]">
                            Contact (optionnel)
                          </label>
                          <input
                            id="prop-contact"
                            type="text"
                            maxLength={100}
                            value={propContact}
                            onChange={(e) => setPropContact(e.target.value)}
                            placeholder="Email ou téléphone"
                            className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#A78BFA] outline-none text-sm text-[#F8FAFC] placeholder:text-[#64748B]"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="prop-formation" className="block text-xs font-semibold text-[#E2E8F0]">
                          Formation proposée *
                        </label>
                        <input
                          id="prop-formation"
                          type="text"
                          maxLength={100}
                          value={propFormation}
                          onChange={(e) => {
                            setPropFormation(e.target.value);
                            if (propError) setPropError(null);
                          }}
                          placeholder="Ex. : Identités remarquables & factorisation (3e)"
                          className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#A78BFA] outline-none text-sm text-[#F8FAFC] placeholder:text-[#64748B]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="prop-password" className="block text-xs font-semibold text-[#E2E8F0]">
                          Mot de passe souhaité * (6+ caractères)
                        </label>
                        <div className="relative">
                          <input
                            id="prop-password"
                            type={showPropPassword ? 'text' : 'password'}
                            maxLength={64}
                            value={propPassword}
                            onChange={(e) => {
                              setPropPassword(e.target.value);
                              if (propError) setPropError(null);
                            }}
                            placeholder="Vous servira à vous connecter dès validation"
                            className="w-full pr-10 pl-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#A78BFA] outline-none font-mono text-sm text-[#F8FAFC] placeholder:text-[#64748B] placeholder:font-sans"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPropPassword((p) => !p)}
                            aria-label={showPropPassword ? 'Masquer' : 'Afficher'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                          >
                            {showPropPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="prop-message" className="block text-xs font-semibold text-[#E2E8F0]">
                          Précisions / créneaux (optionnel)
                        </label>
                        <textarea
                          id="prop-message"
                          rows={2}
                          maxLength={300}
                          value={propMessage}
                          onChange={(e) => setPropMessage(e.target.value)}
                          placeholder="Public visé, horaires souhaités…"
                          className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#A78BFA] outline-none text-xs text-[#F8FAFC] placeholder:text-[#64748B] resize-none"
                        />
                      </div>

                      {propError && (
                        <p role="alert" className="text-xs font-medium text-[#FCA5A5]">
                          {propError}
                        </p>
                      )}

                      <div className="flex items-center gap-2 pt-0.5">
                        <button
                          type="submit"
                          disabled={propBusy}
                          className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#8B5CF6] disabled:opacity-50 text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {propBusy ? 'Envoi…' : 'Envoyer la demande'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPanelMode('idle');
                            setPropError(null);
                          }}
                          className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] transition-colors cursor-pointer"
                        >
                          Retour
                        </button>
                      </div>
                    </form>
                  )
                )}
              </div>

              {hasTrainerAccess ? (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={onEnterTrainerDirect}
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#7C3AED] hover:bg-[#8B5CF6] text-white text-base font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <span>
                      {trainerLabel ? `Continuer (${trainerLabel})` : 'Accéder à l’espace Formateur'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  {googleUserEmail && (
                    <p className="text-[11px] text-[#94A3B8] text-center truncate">
                      Connecté avec Google · {googleUserEmail}
                    </p>
                  )}
                  {onTrainerLogout && (
                    <button
                      type="button"
                      onClick={onTrainerLogout}
                      className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5 text-[#94A3B8]" />
                      <span>
                        {isGoogleTrainer ? 'Déconnexion Google' : 'Changer de compte formateur'}
                      </span>
                    </button>
                  )}
                </div>
              ) : (
                panelMode === 'idle' && (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled={googleBusy}
                      onClick={() => void handleGoogleSignIn()}
                      className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-white hover:bg-[#F1F5F9] disabled:opacity-60 text-[#0F172A] text-sm sm:text-base font-bold inline-flex items-center justify-center gap-2.5 shadow-sm transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                        />
                      </svg>
                      <span>{googleBusy ? 'Connexion Google…' : 'Se connecter avec Google'}</span>
                    </button>

                    {googleError && (
                      <p role="alert" className="text-xs font-medium text-[#FCA5A5]">
                        {googleError}
                      </p>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setPanelMode('login');
                        setErrorMsg(null);
                        setGoogleError(null);
                      }}
                      className="w-full min-h-[44px] px-5 py-2.5 rounded-xl bg-[#7C3AED] hover:bg-[#8B5CF6] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <KeyRound className="w-4 h-4" />
                      <span>Entrer avec un code formateur</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPanelMode('proposal');
                        setPropError(null);
                        setGoogleError(null);
                      }}
                      className="w-full min-h-[42px] px-4 py-2.5 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#4C1D95]/70 hover:border-[#A78BFA] text-sm font-semibold text-[#DDD6FE] inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <FilePlus2 className="w-4 h-4 text-[#A78BFA]" />
                      <span>
                        {submittedProposal
                          ? 'Suivre ma demande d’accès'
                          : 'Proposer une formation / Demander un accès'}
                      </span>
                    </button>
                  </div>
                )
              )}

              {onOpenTutorialStudio && panelMode === 'idle' && (
                <button
                  type="button"
                  onClick={onOpenTutorialStudio}
                  className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#1E1B4B]/70 hover:bg-[#312E81]/85 border border-[#818CF8]/45 text-xs sm:text-sm font-semibold text-[#E0E7FF] inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Video className="w-4 h-4 text-[#A5B4FC]" />
                  <span>Générateur de Tuto Vidéo (hors ligne)</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

