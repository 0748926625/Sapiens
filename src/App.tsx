import { useState, useEffect } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Calculator,
  Check,
  ChevronDown,
  GraduationCap,
  Lightbulb,
  Maximize2,
  Menu,
  Minimize2,
  RotateCcw,
  ShieldCheck,
  Swords,
  User,
  Video,
  WifiOff,
  Youtube,
} from 'lucide-react';
import { MATCHING_BOARDS } from './data/curriculum';
import { MatchingGameStage } from './components/MatchingGameStage';
import { FormulaMemoModal } from './components/FormulaMemoModal';
import { MultiplayerArena } from './components/MultiplayerArena';
import { ClassroomArena } from './components/ClassroomArena';
import { TutorialGeneratorStudio } from './components/TutorialGeneratorStudio';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RolePortalScreen } from './components/RolePortalScreen';
import { StudentHubScreen } from './components/StudentHubScreen';
import { AdminModal } from './components/AdminModal';
import { TrainerProfilesModal } from './components/TrainerProfilesModal';
import { StudentFormationRequestsModal } from './components/StudentFormationRequestsModal';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { apiUrl } from './utils/serverUrl';
import type { PortalRole, StudentFormationRequestRecord } from './types/auth';
import {
  ensureTrainerProfileInFirestore,
  signOutTrainerGoogle,
  subscribeTrainerAuth,
} from './services/firebaseTrainerService';

const STORAGE_KEY = 'calcul_litteral_paires_v1';

export default function App() {
  const isOnline = useOnlineStatus();
  const [portalRole, setPortalRole] = useState<PortalRole | null>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('class') || params.get('room')) return 'student';
    return null;
  });
  const [studentSection, setStudentSection] = useState<'practice' | 'course' | null>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('class')) return 'course';
    if (params.get('room')) return 'practice';
    return null;
  });
  const [trainerToken, setTrainerToken] = useState<string | null>(null);
  const [trainerLabel, setTrainerLabel] = useState<string | null>(null);
  const [isGoogleTrainer, setIsGoogleTrainer] = useState(false);
  const [googleUserEmail, setGoogleUserEmail] = useState<string | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [formationRequestsOpen, setFormationRequestsOpen] = useState(false);
  const [openFormationRequestsCount, setOpenFormationRequestsCount] = useState(0);
  const [prefillCourseRequest, setPrefillCourseRequest] =
    useState<StudentFormationRequestRecord | null>(null);
  const [prefillJoinCode, setPrefillJoinCode] = useState<string | null>(null);
  const [profilesModal, setProfilesModal] = useState<{
    open: boolean;
    mode: 'directory' | 'editor';
    trainerId?: string | null;
  }>({ open: false, mode: 'directory', trainerId: null });

  const [mode, setMode] = useState<'solo' | 'challenge' | 'classroom' | 'tutorial'>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('class')) return 'classroom';
    if (params.get('room')) return 'challenge';
    return 'solo';
  });
  const [boardIdx, setBoardIdx] = useState<number>(0);
  const [completedIds, setCompletedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [memoOpen, setMemoOpen] = useState(false);
  const [mobileHeaderMenuOpen, setMobileHeaderMenuOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [sessionSolvedCount, setSessionSolvedCount] = useState(0);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(completedIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [completedIds]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeTrainerAuth((user) => {
      if (!active) return;
      if (!user) {
        setIsGoogleTrainer(false);
        setGoogleUserEmail(null);
        return;
      }
      if (!user.emailVerified) {
        return;
      }
      setIsGoogleTrainer(true);
      setGoogleUserEmail(user.email ?? null);
      void ensureTrainerProfileInFirestore(user)
        .then((prof) => {
          if (active && prof.displayName) {
            setTrainerLabel((prev) => prev || prof.displayName);
          }
        })
        .catch(() => {
          // Firestore profile creation retried when opening profile modal
        });

      void user
        .getIdToken()
        .then((idToken) =>
          fetch(apiUrl('/api/auth/trainer/google'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken }),
          })
        )
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { token?: string; label?: string | null } | null) => {
          if (!active || !data?.token) return;
          setTrainerToken(data.token);
          setTrainerLabel(data.label || user.displayName || user.email || 'Formateur Google');
        })
        .catch(() => {
          // Offline or transient error
        });
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('room') || params.get('class')) return;
    let cancelled = false;
    fetch(apiUrl('/api/classroom/session'), { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { active?: boolean; role?: string } | null) => {
        if (!cancelled && data?.active) {
          const role = data.role === 'teacher' ? 'trainer' : 'student';
          setPortalRole(role);
          if (role === 'student') {
            setStudentSection('course');
          }
          setMode('classroom');
        }
      })
      .catch(() => {
        // Offline or server unavailable — remain on role portal
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshFormationRequestsCount = () => {
    fetch(apiUrl('/api/student-formation-requests'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { requests?: StudentFormationRequestRecord[] } | null) => {
        if (Array.isArray(data?.requests)) {
          setOpenFormationRequestsCount(
            data.requests.filter((r) => r.status === 'pending').length
          );
        }
      })
      .catch(() => {
        // ignore network errors
      });
  };

  useEffect(() => {
    let cancelled = false;
    const refreshPendingCount = () => {
      fetch(apiUrl('/api/auth/admin/status'))
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { pendingRequestsCount?: number } | null) => {
          if (!cancelled && typeof data?.pendingRequestsCount === 'number') {
            setPendingRequestsCount(data.pendingRequestsCount);
          }
        })
        .catch(() => {
          // ignore network errors
        });
      fetch(apiUrl('/api/student-formation-requests'))
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { requests?: StudentFormationRequestRecord[] } | null) => {
          if (!cancelled && Array.isArray(data?.requests)) {
            setOpenFormationRequestsCount(
              data.requests.filter((r) => r.status === 'pending').length
            );
          }
        })
        .catch(() => {
          // ignore network errors
        });
    };
    refreshPendingCount();
    const timer = window.setInterval(refreshPendingCount, 30000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      setIsFullscreen((prev) => !prev);
    }
  };

  const effectiveTrainerToken = trainerToken || adminToken;
  const safeIdx = Math.min(boardIdx, Math.max(0, MATCHING_BOARDS.length - 1));
  const currentBoard = MATCHING_BOARDS[safeIdx];

  const markCompleted = (id: string) => {
    setCompletedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setSessionSolvedCount((prev) => prev + 1);
  };

  const handleNext = () => {
    if (safeIdx + 1 < MATCHING_BOARDS.length) {
      setBoardIdx(safeIdx + 1);
    } else {
      setBoardIdx(0);
    }
  };

  const handleReturnToPortal = () => {
    if (portalRole === 'trainer' && !isGoogleTrainer) {
      setTrainerToken(null);
      setTrainerLabel(null);
    }
    setStudentSection(null);
    setPortalRole(null);
  };

  const handleTrainerLogout = () => {
    if (isGoogleTrainer) {
      void signOutTrainerGoogle().catch(() => undefined);
    }
    setIsGoogleTrainer(false);
    setGoogleUserEmail(null);
    setTrainerToken(null);
    setTrainerLabel(null);
  };

  return (
    <>
      {portalRole === null ? (
        <RolePortalScreen
          hasTrainerAccess={Boolean(effectiveTrainerToken)}
          trainerLabel={trainerLabel || (adminToken ? 'Admin' : null)}
          isGoogleTrainer={isGoogleTrainer}
          googleUserEmail={googleUserEmail}
          pendingRequestsCount={pendingRequestsCount}
          onSelectStudent={() => {
            setPortalRole('student');
            setStudentSection(null);
            setMode('solo');
          }}
          onTrainerAuthenticated={(token, label) => {
            setTrainerToken(token);
            setTrainerLabel(label);
            setStudentSection(null);
            setPortalRole('trainer');
            setMode('classroom');
          }}
          onTrainerLogout={effectiveTrainerToken ? handleTrainerLogout : undefined}
          onEnterTrainerDirect={() => {
            setStudentSection(null);
            setPortalRole('trainer');
            setMode('classroom');
          }}
          onOpenAdmin={() => setAdminModalOpen(true)}
          onOpenTrainerProfiles={() =>
            setProfilesModal({ open: true, mode: 'directory', trainerId: null })
          }
          onOpenTutorialStudio={() => {
            setStudentSection(null);
            setPortalRole('trainer');
            setMode('tutorial');
          }}
        />
      ) : portalRole === 'student' && studentSection === null ? (
        <StudentHubScreen
          isOnline={isOnline}
          openFormationRequestsCount={openFormationRequestsCount}
          onSelectPractice={() => {
            setStudentSection('practice');
            setMode('solo');
          }}
          onSelectCourse={() => {
            setStudentSection('course');
            setMode('classroom');
          }}
          onBackToPortal={handleReturnToPortal}
          onOpenMemo={() => setMemoOpen(true)}
          onOpenAdmin={() => setAdminModalOpen(true)}
          onOpenTrainerProfiles={(trainerId) =>
            setProfilesModal({
              open: true,
              mode: 'directory',
              trainerId: trainerId ?? null,
            })
          }
          onOpenFormationRequests={() => setFormationRequestsOpen(true)}
        />
      ) : (
        <div
          className={`w-full flex flex-col bg-[#0B1120] text-[#F8FAFC] relative ${
            mode === 'classroom'
              ? 'min-h-dvh lg:h-dvh overflow-y-auto lg:overflow-hidden'
              : 'h-dvh overflow-hidden'
          }`}
        >
          {isFullscreen && (
            <button
              type="button"
              onClick={toggleFullscreen}
              title="Quitter le plein écran"
              aria-label="Quitter le plein écran"
              className="fixed top-2 right-2 z-50 p-1.5 rounded-lg bg-[#0F172A]/80 hover:bg-[#1E293B] border border-[#334155]/80 text-[#94A3B8] hover:text-[#F8FAFC] backdrop-blur-sm transition-colors cursor-pointer"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
          )}

          {/* Compact 3-Zone Top Navigation Bar */}
          {!isFullscreen && (
            <header className="bg-[#111827] border-b border-[#1E293B] shrink-0 relative z-30">
              <div className="w-full px-2.5 sm:px-6 h-12 sm:h-11 flex items-center justify-between gap-2 sm:gap-6">
                <div className="flex items-center gap-2 sm:gap-4 min-w-0 flex-1">
                  <a
                    href="#jeu"
                    onClick={(e) => {
                      e.preventDefault();
                      setMobileHeaderMenuOpen(false);
                      if (portalRole === 'student') {
                        setStudentSection(null);
                      } else {
                        setMode('classroom');
                        setBoardIdx(0);
                      }
                    }}
                    title={portalRole === 'student' ? 'Retour au menu Élève' : 'SAPIENS'}
                    className="text-sm sm:text-base font-display font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0"
                  >
                    SAPIENS
                  </a>

                  {portalRole === 'student' ? (
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                      {studentSection === 'practice' ? (
                        <>
                          <div
                            role="group"
                            aria-label="Modes pour s'exercer"
                            className="inline-flex items-center p-0.5 rounded-lg bg-[#0B1120] border border-[#26334D] shrink-0"
                          >
                            <button
                              type="button"
                              onClick={() => setMode('solo')}
                              className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-md text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                mode === 'solo'
                                  ? 'bg-[#0284C7] text-white'
                                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                              }`}
                            >
                              <User className="w-3.5 h-3.5" />
                              <span>Solo</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setMode('challenge')}
                              className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-md text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                mode === 'challenge'
                                  ? 'bg-[#059669] text-white'
                                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                              }`}
                            >
                              <Swords className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Défi &amp; Duel</span>
                              <span className="sm:hidden">Défi</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setStudentSection('course');
                              setMode('classroom');
                            }}
                            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#6D28D9]/70 bg-[#4C1D95]/40 hover:bg-[#6D28D9] text-xs font-semibold text-[#EDE9FE] transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <GraduationCap className="w-3.5 h-3.5" />
                            <span>Suivre un cours</span>
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setStudentSection('practice');
                              setMode('solo');
                            }}
                            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg border border-[#0369A1]/70 bg-[#0C4A6E]/40 hover:bg-[#0284C7] text-[11px] sm:text-xs font-semibold text-[#E0F2FE] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Calculator className="w-3.5 h-3.5" />
                            <span>S&apos;exercer</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setMode('classroom')}
                            aria-current="page"
                            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg bg-[#7C3AED] text-[11px] sm:text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-default"
                          >
                            <GraduationCap className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Suivre un cours</span>
                            <span className="sm:hidden">Cours</span>
                          </button>
                        </>
                      )}
                    </div>
                  ) : (
                    <div
                      role="group"
                      aria-label="Mode de jeu"
                      className="inline-flex items-center p-0.5 rounded-lg bg-[#0B1120] border border-[#26334D] shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() => setMode('solo')}
                        className={`inline-flex items-center gap-1 px-1.5 sm:px-2.5 py-1 rounded-md text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          mode === 'solo'
                            ? 'bg-[#0284C7] text-white'
                            : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                      >
                        <User className="w-3.5 h-3.5" />
                        <span>Solo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode('challenge')}
                        className={`inline-flex items-center gap-1 px-1.5 sm:px-2.5 py-1 rounded-md text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          mode === 'challenge'
                            ? 'bg-[#059669] text-white'
                            : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                      >
                        <Swords className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Défi &amp; Duel</span>
                        <span className="sm:hidden">Défi</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode('classroom')}
                        className={`inline-flex items-center gap-1 px-1.5 sm:px-2.5 py-1 rounded-md text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          mode === 'classroom'
                            ? 'bg-[#7C3AED] text-white'
                            : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                      >
                        <GraduationCap className="w-3.5 h-3.5" />
                        <span>Classe</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode('tutorial')}
                        className={`inline-flex items-center gap-1 px-1.5 sm:px-2.5 py-1 rounded-md text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          mode === 'tutorial'
                            ? 'bg-[#D97706] text-white'
                            : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>Tuto</span>
                      </button>
                    </div>
                  )}
                </div>

                {mode === 'solo' ? (
                  <nav
                    aria-label="Accès rapide aux thèmes"
                    className="hidden lg:flex items-center gap-5 text-xs font-medium text-[#94A3B8]"
                  >
                    <button
                      type="button"
                      onClick={() => setBoardIdx(0)}
                      className={`hover:text-[#F8FAFC] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        safeIdx === 0 || safeIdx === 1 ? 'text-[#38BDF8] font-semibold' : ''
                      }`}
                    >
                      Carrés &amp; 2ab
                    </button>
                    <button
                      type="button"
                      onClick={() => setBoardIdx(2)}
                      className={`hover:text-[#F8FAFC] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        safeIdx === 2 || safeIdx === 3 ? 'text-[#38BDF8] font-semibold' : ''
                      }`}
                    >
                      Puissances
                    </button>
                    <button
                      type="button"
                      onClick={() => setBoardIdx(4)}
                      className={`hover:text-[#F8FAFC] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        safeIdx === 4 || safeIdx === 5 ? 'text-[#38BDF8] font-semibold' : ''
                      }`}
                    >
                      Distributivité &amp; Identités
                    </button>
                    <button
                      type="button"
                      onClick={() => setBoardIdx(6)}
                      className={`hover:text-[#F8FAFC] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        safeIdx === 6 || safeIdx === 7 ? 'text-[#38BDF8] font-semibold' : ''
                      }`}
                    >
                      Racines &amp; Fractions
                    </button>
                  </nav>
                ) : (
                  <div className="hidden xl:flex items-center text-xs font-medium text-[#94A3B8] whitespace-nowrap">
                    {!isOnline ? (
                      <span className="text-[#FBBF24]">
                        {mode === 'tutorial'
                          ? 'Hors connexion · Studio Générateur de Tuto actif'
                          : 'Hors connexion · Mode Solo & Studio Tuto disponibles'}
                      </span>
                    ) : mode === 'tutorial' ? (
                      <span>Mode Générateur de Tuto · Vidéos explicatives &amp; enregistrement local</span>
                    ) : mode === 'classroom' ? (
                      <span>
                        {portalRole === 'trainer'
                          ? 'Espace Formateur · Création & animation de classe'
                          : 'Espace Élève · Rejoindre une classe & envoyer sa copie'}
                      </span>
                    ) : (
                      <span>Mode multijoueur en temps réel · Élimination par erreurs</span>
                    )}
                  </div>
                )}

                {/* Desktop right actions */}
                <div className="hidden md:flex items-center gap-2 shrink-0">
                  <PWAInstallButton />
                  <button
                    type="button"
                    onClick={handleReturnToPortal}
                    title="Changer d'espace (Élève / Formateur)"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#26334D] bg-[#131C31] hover:border-[#38BDF8] text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 text-[#94A3B8]" />
                    <span>{portalRole === 'trainer' ? 'Formateur' : 'Élève'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdminModalOpen(true)}
                    title="Administration des codes formateurs"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#26334D] bg-[#131C31] hover:border-[#F59E0B] text-xs font-medium text-[#E2E8F0] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-[#FBBF24]" />
                    <span>
                      Admin{pendingRequestsCount > 0 ? ` (${pendingRequestsCount})` : ''}
                    </span>
                  </button>
                  {mode === 'challenge' && (
                    <button
                      type="button"
                      onClick={toggleFullscreen}
                      title={isFullscreen ? 'Quitter le plein écran' : 'Plein écran'}
                      aria-label={isFullscreen ? 'Quitter le plein écran' : 'Plein écran'}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#26334D] bg-[#131C31] hover:border-[#38BDF8] text-xs font-medium text-[#E2E8F0] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {isFullscreen ? (
                        <Minimize2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                      ) : (
                        <Maximize2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMemoOpen(true)}
                    className="px-3 py-1 text-xs font-semibold text-[#0F172A] bg-[#38BDF8] hover:bg-[#7DD3FC] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Mémo formules
                  </button>
                </div>

                {/* Mobile & compact tablet dropdown menu */}
                <div className="md:hidden flex items-center gap-1.5 relative shrink-0">
                  {mode === 'challenge' && (
                    <button
                      type="button"
                      onClick={toggleFullscreen}
                      title={isFullscreen ? 'Quitter le plein écran' : 'Plein écran'}
                      aria-label={isFullscreen ? 'Quitter le plein écran' : 'Plein écran'}
                      className="p-2 rounded-lg border border-[#26334D] bg-[#131C31] text-[#38BDF8] cursor-pointer"
                    >
                      {isFullscreen ? (
                        <Minimize2 className="w-4 h-4" />
                      ) : (
                        <Maximize2 className="w-4 h-4" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMobileHeaderMenuOpen((prev) => !prev)}
                    aria-expanded={mobileHeaderMenuOpen}
                    aria-label="Ouvrir le menu"
                    className="inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 rounded-lg border border-[#334155] bg-[#131C31] hover:border-[#38BDF8] text-xs font-semibold text-[#F8FAFC] whitespace-nowrap cursor-pointer"
                  >
                    <Menu className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Menu</span>
                    {pendingRequestsCount > 0 && (
                      <span className="px-1 py-0.2 rounded bg-[#F59E0B] text-[#0B1120] font-mono text-[10px] font-bold tabular-nums">
                        {pendingRequestsCount}
                      </span>
                    )}
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        mobileHeaderMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {mobileHeaderMenuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setMobileHeaderMenuOpen(false)}
                      />
                      <div className="absolute right-0 top-full mt-2 w-64 max-w-[calc(100vw-1rem)] rounded-2xl bg-[#131C31] border border-[#334155] shadow-2xl p-2 space-y-1 z-50">
                        <button
                          type="button"
                          onClick={() => {
                            setMobileHeaderMenuOpen(false);
                            setMemoOpen(true);
                          }}
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl text-left text-xs font-bold text-[#0F172A] bg-[#38BDF8] hover:bg-[#7DD3FC] flex items-center gap-2.5 cursor-pointer"
                        >
                          <BookOpen className="w-4 h-4 shrink-0" />
                          <span>Mémo des formules</span>
                        </button>

                        {portalRole === 'student' && studentSection === 'practice' && (
                          <button
                            type="button"
                            onClick={() => {
                              setMobileHeaderMenuOpen(false);
                              setStudentSection('course');
                              setMode('classroom');
                            }}
                            className="w-full min-h-[42px] px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#EDE9FE] bg-[#4C1D95]/60 hover:bg-[#6D28D9] flex items-center gap-2.5 cursor-pointer"
                          >
                            <GraduationCap className="w-4 h-4 shrink-0" />
                            <span>Suivre un cours en direct</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setMobileHeaderMenuOpen(false);
                            setProfilesModal({
                              open: true,
                              mode: portalRole === 'trainer' && effectiveTrainerToken ? 'editor' : 'directory',
                              trainerId: null,
                            });
                          }}
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#E2E8F0] hover:bg-[#1E293B] flex items-center gap-2.5 cursor-pointer"
                        >
                          <Youtube className="w-4 h-4 text-[#EF4444] shrink-0" />
                          <span>
                            {portalRole === 'trainer'
                              ? 'Mon profil & vidéos YouTube'
                              : 'Formateurs & vidéos YouTube'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setMobileHeaderMenuOpen(false);
                            setFormationRequestsOpen(true);
                          }}
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#BAE6FD] hover:bg-[#1E293B] flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2.5">
                            <Lightbulb className="w-4 h-4 text-[#38BDF8] shrink-0" />
                            <span>Demandes de formations</span>
                          </span>
                          {openFormationRequestsCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-[#0284C7] text-white font-mono text-[11px] font-bold tabular-nums">
                              {openFormationRequestsCount}
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setMobileHeaderMenuOpen(false);
                            handleReturnToPortal();
                          }}
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#E2E8F0] hover:bg-[#1E293B] flex items-center gap-2.5 cursor-pointer"
                        >
                          <ArrowLeftRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                          <span>
                            Changer d&apos;espace ({portalRole === 'trainer' ? 'Formateur' : 'Élève'})
                          </span>
                        </button>

                        <PWAInstallButton
                          variant="menu-item"
                          onAfterClick={() => setMobileHeaderMenuOpen(false)}
                        />

                        <button
                          type="button"
                          onClick={() => {
                            setMobileHeaderMenuOpen(false);
                            setAdminModalOpen(true);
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
          )}

          {/* Ultra-slim 1-line Progression & Fullscreen Bar (Solo only) */}
          {!isFullscreen && mode === 'solo' && (
            <div className="w-full px-3 sm:px-6 pt-2 pb-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div
                aria-label="Sélection du tableau"
                className="flex items-center gap-1 overflow-x-auto"
              >
                {MATCHING_BOARDS.map((b, idx) => {
                  const isActive = idx === safeIdx;
                  const isDone = completedIds.includes(b.id);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBoardIdx(idx)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                        isActive
                          ? 'bg-[#0284C7] border-[#38BDF8]/50 text-white font-semibold'
                          : isDone
                            ? 'bg-[#064E3B]/40 border-[#10B981]/40 text-[#A7F3D0] hover:border-[#34D399]'
                            : 'bg-[#131C31] border-[#26334D] text-[#CBD5E1] hover:border-[#38BDF8]'
                      }`}
                    >
                      <span>Niv. {idx + 1}</span>
                      <span className="font-mono text-[11px] opacity-80 tabular-nums">
                        ({b.cards.length})
                      </span>
                      {isDone && <Check className="w-3 h-3 stroke-[3]" />}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-[#94A3B8] font-mono tabular-nums whitespace-nowrap">
                  {completedIds.length}/{MATCHING_BOARDS.length}
                </span>
                {completedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCompletedIds([]);
                      setSessionSolvedCount(0);
                      setBoardIdx(0);
                    }}
                    title="Réinitialiser la progression"
                    aria-label="Réinitialiser la progression"
                    className="p-1.5 rounded-lg border border-[#26334D] bg-[#131C31] hover:border-[#38BDF8] text-[#94A3B8] hover:text-[#F8FAFC] transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#26334D] bg-[#131C31] hover:border-[#38BDF8] text-xs font-medium text-[#E2E8F0] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {isFullscreen ? (
                    <>
                      <Minimize2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span className="hidden sm:inline">Réduire</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span className="hidden sm:inline">Plein écran</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Main Play Area occupying ~90% (or 100% in fullscreen) of the screen */}
          <main
            id="jeu"
            className={`flex-1 w-full flex flex-col ${
              mode === 'classroom' ? 'lg:min-h-0' : 'min-h-0'
            } ${
              isFullscreen
                ? 'p-0'
                : `px-3 sm:px-6 pb-3 sm:pb-5 ${mode !== 'solo' ? 'pt-2 sm:pt-3' : ''}`
            }`}
          >
            {mode === 'solo' ? (
              <MatchingGameStage
                key={currentBoard.id}
                board={currentBoard}
                boardIndex={safeIdx}
                totalBoards={MATCHING_BOARDS.length}
                showFactOnComplete={(sessionSolvedCount + 1) % 3 === 0}
                isFullscreen={isFullscreen}
                onComplete={() => markCompleted(currentBoard.id)}
                onNext={handleNext}
              />
            ) : mode === 'challenge' ? (
              <MultiplayerArena
                isFullscreen={isFullscreen}
                onBackToSolo={() => setMode('solo')}
              />
            ) : mode === 'tutorial' ? (
              <TutorialGeneratorStudio
                authorName={trainerLabel || 'Formateur'}
                isOnline={isOnline}
                trainerAuthToken={effectiveTrainerToken}
                onExit={() => setMode(isOnline ? 'classroom' : 'solo')}
              />
            ) : (
              <ClassroomArena
                portalRole={portalRole}
                trainerAuthToken={effectiveTrainerToken}
                prefillCourseRequest={prefillCourseRequest}
                onClearPrefillCourseRequest={() => setPrefillCourseRequest(null)}
                prefillJoinCode={prefillJoinCode}
                onClearPrefillJoinCode={() => setPrefillJoinCode(null)}
                openFormationRequestsCount={openFormationRequestsCount}
                onOpenFormationRequests={() => setFormationRequestsOpen(true)}
                onFormationRequestUpdated={refreshFormationRequestsCount}
                onRequireTrainerAuth={() => {
                  if (!isGoogleTrainer) {
                    setTrainerToken(null);
                    setTrainerLabel(null);
                  }
                  setStudentSection(null);
                  setPortalRole(null);
                }}
                onOpenTrainerProfiles={(opts) =>
                  setProfilesModal({
                    open: true,
                    mode: opts?.mode ?? 'directory',
                    trainerId: opts?.trainerId ?? null,
                  })
                }
                onOpenTutorialStudio={() => setMode('tutorial')}
                onBackToSolo={() => {
                  if (portalRole === 'student') {
                    setStudentSection('practice');
                  }
                  setMode('solo');
                }}
              />
            )}
          </main>

          {!isFullscreen && !isOnline && mode === 'solo' && (
            <div
              role="status"
              className="fixed bottom-3 left-3 z-40 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#451A03]/95 border border-[#B45309]/70 text-[#FDE68A] text-xs font-medium shadow-lg"
            >
              <WifiOff className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" />
              <span>Mode hors connexion · Entraînement Solo disponible (Défis désactivés)</span>
            </div>
          )}
        </div>
      )}

      <FormulaMemoModal open={memoOpen} onClose={() => setMemoOpen(false)} />

      <AdminModal
        open={adminModalOpen}
        adminToken={adminToken}
        onClose={() => setAdminModalOpen(false)}
        onAdminAuthenticated={(token) => setAdminToken(token)}
        onAdminLogout={() => setAdminToken(null)}
        onEnterTrainerAsAdmin={() => {
          setStudentSection(null);
          setPortalRole('trainer');
          setMode('classroom');
        }}
        onPendingCountChange={setPendingRequestsCount}
      />

      <TrainerProfilesModal
        open={profilesModal.open}
        mode={profilesModal.mode}
        trainerAuthToken={effectiveTrainerToken}
        initialTrainerId={profilesModal.trainerId}
        onClose={() => setProfilesModal((prev) => ({ ...prev, open: false }))}
        onProfileSaved={(profile) => {
          if (trainerToken) {
            setTrainerLabel(profile.displayName);
          }
        }}
      />

      <StudentFormationRequestsModal
        open={formationRequestsOpen}
        viewerRole={portalRole === 'trainer' ? 'trainer' : 'student'}
        trainerAuthToken={effectiveTrainerToken}
        adminToken={adminToken}
        onClose={() => setFormationRequestsOpen(false)}
        onOpenCountChange={setOpenFormationRequestsCount}
        onCreateCourseFromRequest={(reqItem) => {
          setPrefillCourseRequest(reqItem);
          setStudentSection(null);
          setPortalRole('trainer');
          setMode('classroom');
        }}
        onJoinClassCode={(code) => {
          setPrefillJoinCode(code);
          setPortalRole('student');
          setStudentSection('course');
          setMode('classroom');
        }}
      />
    </>
  );
}

