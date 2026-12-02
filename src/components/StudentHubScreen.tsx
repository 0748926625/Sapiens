import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calculator,
  CalendarClock,
  ChevronDown,
  GraduationCap,
  Hourglass,
  Lightbulb,
  Menu,
  ShieldCheck,
  WifiOff,
  Youtube,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import type { OpenClassroomSummary } from '../types/classroom';
import {
  formatCountdownMs,
  formatCourseDuration,
  formatCourseStartLabel,
} from '../utils/scheduleFormat';
import { apiUrl } from '../utils/serverUrl';

interface StudentHubScreenProps {
  isOnline: boolean;
  openFormationRequestsCount?: number;
  onSelectPractice: () => void;
  onSelectCourse: () => void;
  onBackToPortal: () => void;
  onOpenMemo: () => void;
  onOpenAdmin: () => void;
  onOpenTrainerProfiles: (trainerId?: string | null) => void;
  onOpenFormationRequests: () => void;
}

export function StudentHubScreen({
  isOnline,
  openFormationRequestsCount = 0,
  onSelectPractice,
  onSelectCourse,
  onBackToPortal,
  onOpenMemo,
  onOpenAdmin,
  onOpenTrainerProfiles,
  onOpenFormationRequests,
}: StudentHubScreenProps) {
  const [openCourses, setOpenCourses] = useState<OpenClassroomSummary[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!isOnline) {
      setOpenCourses([]);
      return;
    }
    let cancelled = false;
    const loadOpen = () => {
      fetch(apiUrl('/api/classrooms/open'))
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { classrooms?: OpenClassroomSummary[] } | null) => {
          if (!cancelled && Array.isArray(data?.classrooms)) {
            setOpenCourses(data.classrooms);
          }
        })
        .catch(() => {});
    };
    loadOpen();
    const poll = window.setInterval(loadOpen, 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, [isOnline]);

  useEffect(() => {
    if (!openCourses.some((c) => c.scheduledStartAt && c.scheduledStartAt > Date.now())) return;
    setNowMs(Date.now());
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [openCourses]);

  const highlightedCourse = openCourses[0] ?? null;
  const isUpcoming = Boolean(
    highlightedCourse?.scheduledStartAt && highlightedCourse.scheduledStartAt > nowMs
  );

  return (
    <div className="min-h-screen w-full flex flex-col bg-[#0B1120] text-[#F8FAFC]">
      <header className="bg-[#111827] border-b border-[#1E293B] shrink-0 relative z-30">
        <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <span className="text-lg font-display font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0">
              SAPIENS
            </span>
            <button
              type="button"
              onClick={onBackToPortal}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#26334D] bg-[#131C31] hover:border-[#38BDF8] text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#94A3B8]" />
              <span className="hidden sm:inline">Changer d&apos;espace</span>
              <span className="sm:hidden">Accueil</span>
            </button>
          </div>

          {/* Desktop header actions */}
          <div className="hidden sm:flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onOpenTrainerProfiles(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#334155] bg-[#131C31] hover:border-[#38BDF8] hover:text-[#BAE6FD] text-xs font-semibold text-[#E2E8F0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Youtube className="w-4 h-4 text-[#EF4444]" />
              <span>Formateurs &amp; vidéos</span>
            </button>
            <PWAInstallButton />
            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#334155] bg-[#131C31] hover:border-[#F59E0B] hover:text-[#FDE68A] text-xs font-semibold text-[#E2E8F0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-[#FBBF24]" />
              <span>Admin</span>
            </button>
            <button
              type="button"
              onClick={onOpenMemo}
              className="px-3 py-1.5 text-xs font-semibold text-[#0F172A] bg-[#38BDF8] hover:bg-[#7DD3FC] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Mémo formules
            </button>
          </div>

          {/* Mobile compact dropdown */}
          <div className="sm:hidden relative shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label="Ouvrir le menu élève"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border border-[#334155] bg-[#131C31] hover:border-[#38BDF8] text-xs font-semibold text-[#F8FAFC] cursor-pointer"
            >
              <Menu className="w-4 h-4 text-[#38BDF8]" />
              <span>Menu</span>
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
                      onOpenMemo();
                    }}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl text-left text-xs font-bold text-[#0F172A] bg-[#38BDF8] hover:bg-[#7DD3FC] flex items-center gap-2.5 cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4 shrink-0" />
                    <span>Mémo des formules</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenTrainerProfiles(null);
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
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#E2E8F0] hover:bg-[#1E293B] flex items-center gap-2.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4 text-[#FBBF24] shrink-0" />
                    <span>Administration</span>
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
              Espace Élève
            </h1>
            <p className="text-sm sm:text-base text-[#94A3B8]">
              Choisissez ce que vous voulez faire maintenant.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
            {/* Suivre un cours */}
            <div className="rounded-2xl bg-gradient-to-br from-[#191636] to-[#0E1426] border border-[#3B2E6E] hover:border-[#A78BFA]/70 p-6 sm:p-7 flex flex-col justify-between gap-6 shadow-xl shadow-black/25 transition-colors">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="w-14 h-14 rounded-2xl bg-[#4C1D95]/70 border border-[#A78BFA]/45 flex items-center justify-center">
                    <GraduationCap className="w-7 h-7 text-[#C4B5FD]" />
                  </div>
                  {openCourses.length > 0 && (
                    <span className="text-xs font-semibold text-[#A7F3D0] bg-[#064E3B]/60 border border-[#34D399]/40 px-2.5 py-1 rounded-lg">
                      {openCourses.length} cours ouvert{openCourses.length > 1 ? 's' : ''}
                    </span>
                  )}
                </div>

                <div className="space-y-2">
                  <h2 className="text-2xl font-display font-bold text-[#F8FAFC]">
                    Suivre un cours
                  </h2>
                  <p className="text-sm text-[#CBD5E1] leading-relaxed">
                    Rejoignez la classe virtuelle de votre formateur pour suivre le tableau, envoyer votre copie et participer.
                  </p>
                </div>

                <ul className="space-y-1.5 text-xs text-[#94A3B8]">
                  <li>Connexion avec un code classe ou un salon ouvert</li>
                  <li>Exercices adaptés à votre groupe de niveau</li>
                  <li>Envoi de copie photo, main levée et micro</li>
                </ul>

                {highlightedCourse && (
                  <div className="rounded-xl bg-[#0B1120]/80 border border-[#2D3E5E] p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#F8FAFC] truncate">
                        {highlightedCourse.title}
                      </span>
                      {highlightedCourse.plannedDurationMin && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#DDD6FE] shrink-0">
                          <Hourglass className="w-3 h-3" />
                          {formatCourseDuration(highlightedCourse.plannedDurationMin)}
                        </span>
                      )}
                    </div>
                    {isUpcoming && highlightedCourse.scheduledStartAt ? (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1 text-[#FDE68A]">
                          <CalendarClock className="w-3.5 h-3.5 text-[#FBBF24]" />
                          {formatCourseStartLabel(highlightedCourse.scheduledStartAt)}
                        </span>
                        <span className="font-mono font-bold text-[#FBBF24] tabular-nums">
                          Dans {formatCountdownMs(highlightedCourse.scheduledStartAt - nowMs)}
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#34D399]">
                        <span>{highlightedCourse.teacherName} · Cours ouvert en direct</span>
                        {highlightedCourse.teacherCodeId && (
                          <button
                            type="button"
                            onClick={() => onOpenTrainerProfiles(highlightedCourse.teacherCodeId ?? null)}
                            className="text-[#38BDF8] hover:underline cursor-pointer"
                          >
                            Voir profil &amp; vidéos
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {!isOnline && (
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#FBBF24]">
                    <WifiOff className="w-3.5 h-3.5 shrink-0" />
                    <span>Hors connexion · La classe virtuelle nécessite internet.</span>
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={onSelectCourse}
                className="w-full min-h-[60px] px-6 py-4 rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#6D28D9] hover:from-[#8B5CF6] hover:to-[#7C3AED] text-white text-lg font-bold shadow-lg shadow-[#7C3AED]/30 inline-flex items-center justify-center gap-2.5 transition-all whitespace-nowrap cursor-pointer"
              >
                <span>Suivre un cours</span>
                <ArrowRight className="w-5 h-5" />
              </button>
            </div>

            {/* S'exercer */}
            <div className="rounded-2xl bg-gradient-to-br from-[#131E36] to-[#0E1629] border border-[#2A3B5E] hover:border-[#38BDF8]/60 p-6 sm:p-7 flex flex-col justify-between gap-6 shadow-xl shadow-black/25 transition-colors">
              <div className="space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-[#0C4A6E]/80 border border-[#38BDF8]/40 flex items-center justify-center">
                  <Calculator className="w-7 h-7 text-[#38BDF8]" />
                </div>

                <div className="space-y-2">
                  <h2 className="text-2xl font-display font-bold text-[#F8FAFC]">
                    S&apos;exercer
                  </h2>
                  <p className="text-sm text-[#CBD5E1] leading-relaxed">
                    Entraînez-vous à votre rythme sur les niveaux progressifs ou lancez un duel en temps réel.
                  </p>
                </div>

                <ul className="space-y-1.5 text-xs text-[#94A3B8]">
                  <li>Parcours Solo progressif (8 niveaux)</li>
                  <li>Défis et Duels multijoueurs</li>
                  <li>Mémo des formules et astuces</li>
                </ul>
              </div>

              <button
                type="button"
                onClick={onSelectPractice}
                className="w-full min-h-[60px] px-6 py-4 rounded-2xl bg-gradient-to-r from-[#0284C7] to-[#2563EB] hover:from-[#0EA5E9] hover:to-[#3B82F6] text-white text-lg font-bold shadow-lg shadow-[#0284C7]/25 inline-flex items-center justify-center gap-2.5 transition-all whitespace-nowrap cursor-pointer"
              >
                <span>S&apos;exercer</span>
                <ArrowRight className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Student Formation Requests Callout */}
          <div className="rounded-2xl bg-[#131C31]/90 border border-[#26334D] hover:border-[#38BDF8]/55 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg shadow-black/20 transition-colors">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-[#0C4A6E]/80 border border-[#38BDF8]/40 flex items-center justify-center shrink-0">
                <Lightbulb className="w-5 h-5 text-[#38BDF8]" />
              </div>
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-display font-bold text-[#F8FAFC]">
                    Demander une formation sur une leçon
                  </h2>
                  {openFormationRequestsCount > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-[#0C4A6E] border border-[#38BDF8]/40 text-[11px] font-bold text-[#BAE6FD] tabular-nums">
                      {openFormationRequestsCount} en attente
                    </span>
                  )}
                </div>
                <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
                  Un chapitre à revoir (ex. Mathématiques : propriété de Thalès) ? Proposez une séance aux formateurs ou soutenez les demandes des autres élèves.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenFormationRequests}
              className="shrink-0 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Demander une formation</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
