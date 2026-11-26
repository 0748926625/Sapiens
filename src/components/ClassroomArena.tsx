import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  BellRing,
  CalendarClock,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDot,
  Clock,
  Copy,
  Download,
  Eraser,
  Eye,
  FileCheck2,
  Globe,
  GraduationCap,
  Hand,
  Hourglass,
  ImagePlus,
  KeyRound,
  Layers,
  Link2,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Pause,
  PenTool,
  Play,
  Plus,
  Power,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Video,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  Youtube,
  ZoomIn,
} from 'lucide-react';
import type {
  BoardVisibility,
  ClassroomGroup,
  ClassroomParticipant,
  ClassroomQuiz,
  ClassroomRole,
  ClassroomState,
  ClassServerMessage,
  CorrectionStatus,
  GroupColor,
  MessageVisibility,
  OpenClassroomSummary,
  RtcSignalPayload,
  ScreenStatus,
  StudentSubmission,
} from '../types/classroom';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useClassroomAudio } from '../hooks/useClassroomAudio';
import { useClassroomPresence } from '../hooks/useClassroomPresence';
import {
  useClassroomRecorder,
  type BoardVideoSnapshot,
} from '../hooks/useClassroomRecorder';
import { compressImageFile, formatBytesFr } from '../utils/imageCompress';
import {
  formatCountdownMs,
  formatCourseDuration,
  formatCourseStartLabel,
  toDateTimeLocalValue,
} from '../utils/scheduleFormat';
import {
  isSoundEnabled,
  playHandRaiseSound,
  playNeedsWorkSound,
  playNotifySound,
  playSuccessBadgeSound,
  playTimerEndSound,
  setSoundEnabled,
} from '../utils/soundEffects';
import { CameraCaptureModal } from './CameraCaptureModal';
import { ImageEditorModal } from './ImageEditorModal';
import { QuizGeneratorModal, type PublishQuizPayload } from './QuizGeneratorModal';
import { StudentQuizPanel, TeacherQuizMonitor } from './ClassroomQuizPanel';
import { TeacherDraftPad } from './TeacherDraftPad';
import { VoiceNoteControls, VoiceNotePlayer } from './VoiceNoteControls';
import { apiUrl, getPublicAppOrigin, wsUrl } from '../utils/serverUrl';
import type { PortalRole } from '../types/auth';

interface ClassroomArenaProps {
  portalRole: PortalRole;
  trainerAuthToken: string | null;
  onRequireTrainerAuth?: () => void;
  onOpenTrainerProfiles?: (opts?: { mode?: 'directory' | 'editor'; trainerId?: string | null }) => void;
  onBackToSolo: () => void;
}

const PSEUDO_KEY = 'calcul_litteral_pseudo_v1';
const PARTICIPANT_ID_KEY = 'calcul_litteral_class_pid_v1';

const getOrCreateParticipantId = (): string => {
  try {
    const existing = sessionStorage.getItem(PARTICIPANT_ID_KEY);
    if (existing) return existing;
    const created = `u-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(PARTICIPANT_ID_KEY, created);
    return created;
  } catch {
    return `u-${Math.random().toString(36).slice(2, 10)}`;
  }
};

const formatTimeShort = (ts: number): string => {
  try {
    return new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

const formatClock = (totalSec: number): string => {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

const GROUP_COLOR_STYLES: Record<
  GroupColor,
  {
    surface: string;
    border: string;
    text: string;
    activeBtn: string;
    dot: string;
    label: string;
  }
> = {
  sky: {
    surface: 'bg-[#0C4A6E]/35',
    border: 'border-[#38BDF8]/60',
    text: 'text-[#BAE6FD]',
    activeBtn: 'bg-[#0284C7] border-[#38BDF8] text-white',
    dot: 'bg-[#38BDF8]',
    label: 'Bleu',
  },
  emerald: {
    surface: 'bg-[#064E3B]/35',
    border: 'border-[#34D399]/60',
    text: 'text-[#A7F3D0]',
    activeBtn: 'bg-[#059669] border-[#34D399] text-white',
    dot: 'bg-[#34D399]',
    label: 'Vert',
  },
  amber: {
    surface: 'bg-[#451A03]/45',
    border: 'border-[#F59E0B]/60',
    text: 'text-[#FDE68A]',
    activeBtn: 'bg-[#D97706] border-[#FBBF24] text-white',
    dot: 'bg-[#FBBF24]',
    label: 'Ambre',
  },
  violet: {
    surface: 'bg-[#2E1065]/40',
    border: 'border-[#A78BFA]/60',
    text: 'text-[#DDD6FE]',
    activeBtn: 'bg-[#7C3AED] border-[#A78BFA] text-white',
    dot: 'bg-[#A78BFA]',
    label: 'Violet',
  },
  rose: {
    surface: 'bg-[#4C0519]/40',
    border: 'border-[#FB7185]/60',
    text: 'text-[#FECDD3]',
    activeBtn: 'bg-[#E11D48] border-[#FB7185] text-white',
    dot: 'bg-[#FB7185]',
    label: 'Rose',
  },
};

export const ClassroomArena: React.FC<ClassroomArenaProps> = ({
  portalRole,
  trainerAuthToken,
  onRequireTrainerAuth,
  onOpenTrainerProfiles,
  onBackToSolo,
}) => {
  const isOnline = useOnlineStatus();
  const [participantId, setParticipantId] = useState<string>(() => getOrCreateParticipantId());
  const participantIdRef = useRef(participantId);
  participantIdRef.current = participantId;
  const [userName, setUserName] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(PSEUDO_KEY) || '';
      return saved.trim().toLowerCase() === 'élève' ? '' : saved;
    } catch {
      return '';
    }
  });
  const [nameRequiredHighlight, setNameRequiredHighlight] = useState(false);

  // Entry & Resume form state
  const [classTitle, setClassTitle] = useState('Séance SAPIENS');
  const [createOpenClass, setCreateOpenClass] = useState(false);
  const [scheduleMode, setScheduleMode] = useState<'now' | 'offset' | 'custom'>('now');
  const [scheduleOffsetMin, setScheduleOffsetMin] = useState<number>(15);
  const [scheduleCustomValue, setScheduleCustomValue] = useState<string>(() =>
    toDateTimeLocalValue(Date.now() + 30 * 60 * 1000)
  );
  const [plannedDurationMin, setPlannedDurationMin] = useState<number | null>(60);
  const [customDurationInput, setCustomDurationInput] = useState<string>('60');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [editingSchedule, setEditingSchedule] = useState(false);
  const [editScheduleMode, setEditScheduleMode] = useState<'now' | 'offset' | 'custom'>('now');
  const [editScheduleOffsetMin, setEditScheduleOffsetMin] = useState<number>(15);
  const [editScheduleCustomValue, setEditScheduleCustomValue] = useState<string>('');
  const [editDurationMin, setEditDurationMin] = useState<number | null>(60);
  const [editDurationInput, setEditDurationInput] = useState<string>('60');

  const [openClassrooms, setOpenClassrooms] = useState<OpenClassroomSummary[]>([]);
  const [joinCode, setJoinCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('class') || '').toUpperCase().slice(0, 4);
  });
  const [resumeOpen, setResumeOpen] = useState(false);
  const [resumeCode, setResumeCode] = useState('');
  const [resumePin, setResumePin] = useState('');

  // WebSocket & room state
  const wsRef = useRef<WebSocket | null>(null);
  const activeRoomCodeRef = useRef<string | null>(null);
  const roleRef = useRef<ClassroomRole | null>(null);
  const prevHandsCountRef = useRef<number>(0);
  const prevSubmissionsCountRef = useRef<number>(0);
  const prevMessagesCountRef = useRef<number>(0);
  const prevMyGradeTimestampRef = useRef<number | null>(null);
  const audioSignalHandlerRef = useRef<
    ((fromId: string, signal: RtcSignalPayload) => void) | null
  >(null);
  const audioPeerResetHandlerRef = useRef<((peerId: string) => void) | null>(null);

  const [wsConnected, setWsConnected] = useState(false);
  const [room, setRoom] = useState<ClassroomState | null>(null);
  const [myRole, setMyRole] = useState<ClassroomRole | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'danger' | 'success' } | null>(
    null
  );
  const [soundOn, setSoundOn] = useState(isSoundEnabled());
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [confirmCloseClass, setConfirmCloseClass] = useState(false);
  const [classMenuOpen, setClassMenuOpen] = useState(false);

  // Mobile pane & teacher sub-tabs
  const [mobilePane, setMobilePane] = useState<'board' | 'work'>('board');
  const [teacherBoardView, setTeacherBoardView] = useState<'board' | 'draft'>('board');
  const boardSwipeRef = useRef<{ x: number; y: number } | null>(null);
  const [teacherTab, setTeacherTab] = useState<'submissions' | 'quiz' | 'groups' | 'qa'>(
    'submissions'
  );
  const [quizModalOpen, setQuizModalOpen] = useState(false);
  const [floorQueueCollapsed, setFloorQueueCollapsed] = useState(false);
  const [handQuestionOpen, setHandQuestionOpen] = useState(false);
  const [quickVoiceOpen, setQuickVoiceOpen] = useState(false);

  // Exercise upload, sub-group & private board targeting (teacher)
  const [exerciseTitleInput, setExerciseTitleInput] = useState('');
  const [boardTargetVisibility, setBoardTargetVisibility] = useState<BoardVisibility>('public');
  const [boardTargetGroupId, setBoardTargetGroupId] = useState<string>('');
  const [boardTargetStudentId, setBoardTargetStudentId] = useState<string>('');
  const [submissionGroupFilter, setSubmissionGroupFilter] = useState<string>('all');
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupLevel, setNewGroupLevel] = useState('');
  const [newGroupColor, setNewGroupColor] = useState<GroupColor>('sky');
  const [compressingBoard, setCompressingBoard] = useState(false);
  const [compressingAnswer, setCompressingAnswer] = useState(false);

  // Camera & Image Editor modals
  const [cameraModalTarget, setCameraModalTarget] = useState<'board' | 'answer' | null>(null);
  const [editorState, setEditorState] = useState<{
    mode: 'board' | 'answer' | 'annotate';
    src: string;
    studentId?: string;
    studentName?: string;
  } | null>(null);

  // Lightbox image zoom state
  const [zoomImage, setZoomImage] = useState<{ src: string; caption: string } | null>(null);

  // Teacher grading inspector state
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [gradeStatus, setGradeStatus] = useState<CorrectionStatus>('correct');
  const [gradeText, setGradeText] = useState('');
  const [remarkText, setRemarkText] = useState('');

  // Visual celebration pulse for students on validation / timer end
  const [celebrationFlash, setCelebrationFlash] = useState<'correct' | 'needs_work' | null>(null);
  const [displaySeconds, setDisplaySeconds] = useState<number>(180);
  const [timerExpiredNotice, setTimerExpiredNotice] = useState(false);
  const [customMinutes, setCustomMinutes] = useState('3');
  const prevTimerRunningRef = useRef(false);

  // Q&A / Hand-raise state
  const [handQuestionInput, setHandQuestionInput] = useState('');
  const [studentMsgText, setStudentMsgText] = useState('');
  const [studentMsgVisibility, setStudentMsgVisibility] = useState<MessageVisibility>('private');
  const [teacherReplyText, setTeacherReplyText] = useState('');
  const [teacherReplyVisibility, setTeacherReplyVisibility] =
    useState<MessageVisibility>('public');
  const [teacherReplyTargetId, setTeacherReplyTargetId] = useState<string>('');
  const [lowerHandOnReply, setLowerHandOnReply] = useState<boolean>(true);

  const toastTimerRef = useRef<number | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const boardCameraInputRef = useRef<HTMLInputElement | null>(null);
  const boardGalleryInputRef = useRef<HTMLInputElement | null>(null);
  const answerCameraInputRef = useRef<HTMLInputElement | null>(null);
  const answerGalleryInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(PSEUDO_KEY, userName);
    } catch {
      // Ignore storage error
    }
  }, [userName]);

  const showToast = (text: string, tone: 'info' | 'danger' | 'success' = 'info') => {
    setToast({ text, tone });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const sendWs = (payload: Record<string, unknown>) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setErrorBanner('Connexion au serveur en cours… réessaie dans un instant.');
      return false;
    }
    setErrorBanner(null);
    wsRef.current.send(JSON.stringify(payload));
    return true;
  };

  const me = useMemo(
    () => room?.participants.find((p) => p.id === participantId),
    [room, participantId]
  );

  const {
    micActive,
    speakerMuted,
    setSpeakerMuted,
    playbackBlocked,
    unlockPlayback,
    micError,
    setMicError,
    connectedPeerIds,
    receivingAudioPeerIds,
    speakingPeerIds,
    toggleMic,
    resetAudioPeers,
    getMixedRecordingStream,
    releaseMixedRecordingStream,
    handleIncomingSignal,
    handlePeerReset,
    stopAllAudio,
  } = useClassroomAudio({
    roomCode: room?.code ?? null,
    myId: participantId,
    canSpeak: myRole === 'teacher' || Boolean(me?.canSpeak),
    directPeerId: myRole === 'student' ? (room?.teacherId ?? null) : null,
    participants: room?.participants ?? [],
    sendWs,
  });

  const handlePresenceStatusChange = React.useCallback((status: ScreenStatus) => {
    const code = activeRoomCodeRef.current;
    if (!code || roleRef.current !== 'student') return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'class:presence_state',
          roomCode: code,
          status,
        })
      );
    }
  }, []);

  useClassroomPresence({
    enabled: Boolean(room && myRole === 'student' && wsConnected),
    roomCode: room?.code ?? null,
    onStatusChange: handlePresenceStatusChange,
  });

  const boardSnapshotRef = useRef<BoardVideoSnapshot>({
    roomTitle: 'Séance SAPIENS',
    roomCode: '',
    teacherName: 'Formateur',
    timerLabel: '00:00',
    activeSpeakers: [],
  });

  const {
    recordingState,
    recordingMode,
    elapsedSec: recElapsedSec,
    recordError,
    lastDownloadedFile,
    supportsRecording,
    supportsDisplayCapture,
    supportsVideoCapture,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopAndDownload,
    clearRecordNotice,
  } = useClassroomRecorder({
    roomCode: room?.code ?? null,
    getMixedAudioStream: getMixedRecordingStream,
    releaseMixedAudioStream: releaseMixedRecordingStream,
    getBoardSnapshot: () => boardSnapshotRef.current,
  });

  const micActiveSyncRef = useRef(micActive);
  micActiveSyncRef.current = micActive;

  audioSignalHandlerRef.current = handleIncomingSignal;
  audioPeerResetHandlerRef.current = handlePeerReset;

  // Connect & maintain WebSocket connection + check HttpOnly cookie session on startup
  useEffect(() => {
    if (!isOnline) {
      wsRef.current?.close();
      wsRef.current = null;
      setWsConnected(false);
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (cancelled) return;
      const socket = new WebSocket(wsUrl('/ws'));
      wsRef.current = socket;

      socket.onopen = async () => {
        if (cancelled) return;
        setWsConnected(true);
        setErrorBanner(null);

        if (activeRoomCodeRef.current) {
          socket.send(
            JSON.stringify({
              type: 'class:rejoin',
              roomCode: activeRoomCodeRef.current,
              participantId,
              name: userName.trim() || undefined,
            })
          );
          return;
        }

        // Auto-resume active classroom via HttpOnly cookie if user accidentally left/reloaded
        try {
          const res = await fetch(apiUrl('/api/classroom/session'), { credentials: 'include' });
          if (res.ok) {
            const data = (await res.json()) as {
              active?: boolean;
              roomCode?: string;
              participantId?: string;
            };
            if (!cancelled && data.active && data.roomCode && socket.readyState === WebSocket.OPEN) {
              socket.send(
                JSON.stringify({
                  type: 'class:rejoin',
                  roomCode: data.roomCode,
                  participantId: data.participantId || participantId,
                  name: userName.trim() || undefined,
                })
              );
            }
          }
        } catch {
          // Ignore session lookup error
        }
      };

      socket.onmessage = (event) => {
        let msg: ClassServerMessage;
        try {
          msg = JSON.parse(event.data as string) as ClassServerMessage;
        } catch {
          return;
        }
        if (!msg.type || !msg.type.startsWith('class:')) return;

        if (msg.type === 'class:open_list') {
          setOpenClassrooms(msg.classrooms);
          return;
        }

        if (msg.type === 'class:joined') {
          activeRoomCodeRef.current = msg.roomCode;
          roleRef.current = msg.role;
          setMyRole(msg.role);
          setErrorBanner(null);
          if (msg.participantId && msg.participantId !== participantIdRef.current) {
            participantIdRef.current = msg.participantId;
            setParticipantId(msg.participantId);
            try {
              sessionStorage.setItem(PARTICIPANT_ID_KEY, msg.participantId);
            } catch {
              // ignore
            }
          }
          if (micActiveSyncRef.current && socket.readyState === WebSocket.OPEN) {
            socket.send(
              JSON.stringify({
                type: 'class:set_audio_state',
                roomCode: msg.roomCode,
                micActive: true,
              })
            );
          }

          if (msg.claimTicket) {
            fetch(apiUrl('/api/classroom/cookie'), {
              method: 'POST',
              credentials: 'include',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
              },
              body: JSON.stringify({ ticket: msg.claimTicket }),
            }).catch(() => {});
          }
          return;
        }

        if (msg.type === 'class:closed') {
          activeRoomCodeRef.current = null;
          roleRef.current = null;
          setMyRole(null);
          setRoom(null);
          stopAllAudio();
          showToast(msg.message, 'info');
          fetch(apiUrl('/api/classroom/logout'), {
            method: 'POST',
            credentials: 'include',
            headers: { 'X-Requested-With': 'XMLHttpRequest' },
          }).catch(() => {});
          return;
        }

        if (msg.type === 'class:rtc_signal') {
          audioSignalHandlerRef.current?.(msg.fromId, msg.signal);
          return;
        }

        if (msg.type === 'class:rtc_reset') {
          audioPeerResetHandlerRef.current?.(msg.participantId);
          return;
        }

        if (msg.type === 'class:error') {
          setErrorBanner(msg.message);
          if (msg.message.includes('terminée') || msg.message.includes('Aucune classe')) {
            activeRoomCodeRef.current = null;
          }
          if (msg.message.includes('Accès formateur requis')) {
            onRequireTrainerAuth?.();
          }
          return;
        }

        if (msg.type === 'class:toast') {
          showToast(msg.message, msg.tone ?? 'info');
          if (msg.tone === 'success') playSuccessBadgeSound();
          else playNotifySound();
          return;
        }

        if (msg.type === 'class:state') {
          const nextRoom = msg.room;
          const handsCount = nextRoom.participants.filter((p) => p.handRaised).length;
          const subsCount = nextRoom.submissions.length;
          const msgsCount = nextRoom.messages.length;

          if (roleRef.current === 'teacher') {
            if (handsCount > prevHandsCountRef.current) playHandRaiseSound();
            else if (subsCount > prevSubmissionsCountRef.current) playNotifySound();
          } else if (roleRef.current === 'student') {
            if (msgsCount > prevMessagesCountRef.current) playNotifySound();
            const mySub = nextRoom.submissions.find(
              (s) => s.studentId === participantIdRef.current
            );
            if (
              mySub?.correctedAt &&
              mySub.correctedAt !== prevMyGradeTimestampRef.current
            ) {
              prevMyGradeTimestampRef.current = mySub.correctedAt;
              if (mySub.status === 'correct') {
                playSuccessBadgeSound();
                setCelebrationFlash('correct');
                window.setTimeout(() => setCelebrationFlash(null), 3000);
              } else if (mySub.status === 'needs_work') {
                playNeedsWorkSound();
                setCelebrationFlash('needs_work');
                window.setTimeout(() => setCelebrationFlash(null), 2600);
              }
            }
          }

          prevHandsCountRef.current = handsCount;
          prevSubmissionsCountRef.current = subsCount;
          prevMessagesCountRef.current = msgsCount;
          setRoom(nextRoom);
        }
      };

      socket.onclose = () => {
        if (cancelled) return;
        setWsConnected(false);
        reconnectTimer = window.setTimeout(connect, 1800);
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [isOnline, stopAllAudio]);

  // Live synchronized Chrono ticker
  useEffect(() => {
    if (!room) return;
    const timer = room.timer;

    const updateClock = () => {
      if (timer.running && timer.endsAt) {
        const left = Math.max(0, Math.ceil((timer.endsAt - Date.now()) / 1000));
        setDisplaySeconds(left);
        if (left === 0 && prevTimerRunningRef.current) {
          prevTimerRunningRef.current = false;
          setTimerExpiredNotice(true);
          playTimerEndSound();
          window.setTimeout(() => setTimerExpiredNotice(false), 4000);
        }
      } else {
        setDisplaySeconds(timer.remainingSec);
      }
    };

    prevTimerRunningRef.current = timer.running;
    updateClock();

    if (!timer.running) return;
    const interval = window.setInterval(updateClock, 500);
    return () => window.clearInterval(interval);
  }, [room]);

  // Live 1-second ticker for scheduled course countdowns, presence check, and away durations
  useEffect(() => {
    const hasScheduledOpen = openClassrooms.some((c) => Boolean(c.scheduledStartAt));
    const hasRoomSchedule = Boolean(room?.scheduledStartAt);
    const hasFormSchedule = !room && scheduleMode !== 'now';
    const hasPresenceCheck = Boolean(room?.presenceCheck);
    const hasAwayStudents = Boolean(
      myRole === 'teacher' && room?.participants.some((p) => p.role === 'student' && p.connected && p.screenStatus === 'away')
    );
    if (!hasScheduledOpen && !hasRoomSchedule && !hasFormSchedule && !hasPresenceCheck && !hasAwayStudents) {
      return;
    }

    setNowMs(Date.now());
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [openClassrooms, room, myRole, scheduleMode]);

  const students = useMemo(
    () => (room ? room.participants.filter((p) => p.role === 'student') : []),
    [room]
  );

  const groups = useMemo(() => room?.groups ?? [], [room]);

  const groupById = useMemo(() => {
    const map = new Map<string, ClassroomGroup>();
    for (const g of groups) map.set(g.id, g);
    return map;
  }, [groups]);

  const myGroup = useMemo(
    () => (me?.groupId ? groupById.get(me.groupId) ?? null : null),
    [me?.groupId, groupById]
  );

  const filteredSubmissions = useMemo(() => {
    if (!room) return [];
    if (submissionGroupFilter === 'all') return room.submissions;
    if (submissionGroupFilter === 'none') {
      return room.submissions.filter((s) => {
        const currentGroupId =
          room.participants.find((p) => p.id === s.studentId)?.groupId ?? s.groupId ?? null;
        return !currentGroupId;
      });
    }
    return room.submissions.filter((s) => {
      const currentGroupId =
        room.participants.find((p) => p.id === s.studentId)?.groupId ?? s.groupId ?? null;
      return currentGroupId === submissionGroupFilter;
    });
  }, [room, submissionGroupFilter]);

  const raisedHands = useMemo(
    () =>
      students
        .filter((p) => p.handRaised)
        .sort((a, b) => (a.handRaisedAt ?? 0) - (b.handRaisedAt ?? 0)),
    [students]
  );

  const activeAudioSpeakers = useMemo(
    () => (room ? room.participants.filter((p) => p.micActive) : []),
    [room]
  );

  const floorQueueStudents = useMemo(
    () =>
      students
        .filter((p) => p.handRaised || p.canSpeak)
        .sort((a, b) => {
          if (a.micActive !== b.micActive) return a.micActive ? -1 : 1;
          if (a.canSpeak !== b.canSpeak) return a.canSpeak ? -1 : 1;
          return (a.handRaisedAt ?? 0) - (b.handRaisedAt ?? 0);
        }),
    [students]
  );

  const mySubmission = useMemo(
    () => room?.submissions.find((s) => s.studentId === participantId),
    [room, participantId]
  );

  const selectedSubmission: StudentSubmission | undefined = useMemo(() => {
    if (!room || !selectedStudentId) return undefined;
    return filteredSubmissions.find((s) => s.studentId === selectedStudentId);
  }, [room, filteredSubmissions, selectedStudentId]);

  useEffect(() => {
    if (!selectedSubmission) return;
    setGradeStatus(selectedSubmission.status === 'pending' ? 'correct' : selectedSubmission.status);
    setGradeText(selectedSubmission.grade || '');
    setRemarkText(selectedSubmission.remark || '');
  }, [selectedSubmission?.studentId, selectedSubmission?.submittedAt]);

  useEffect(() => {
    if (!room || myRole !== 'teacher') return;
    if (selectedStudentId && filteredSubmissions.some((s) => s.studentId === selectedStudentId)) {
      return;
    }
    if (filteredSubmissions.length > 0) {
      setSelectedStudentId(filteredSubmissions[0].studentId);
    } else {
      setSelectedStudentId(null);
    }
  }, [room, myRole, selectedStudentId, filteredSubmissions]);

  useEffect(() => {
    if (groups.length === 0) {
      if (boardTargetGroupId) setBoardTargetGroupId('');
      if (submissionGroupFilter !== 'all') setSubmissionGroupFilter('all');
      return;
    }
    if (!boardTargetGroupId || !groups.some((g) => g.id === boardTargetGroupId)) {
      setBoardTargetGroupId(groups[0].id);
    }
  }, [groups, boardTargetGroupId, submissionGroupFilter]);

  const handleCreateClass = (e: React.FormEvent) => {
    e.preventDefault();
    if (portalRole !== 'trainer' || !trainerAuthToken) {
      setErrorBanner('Accès formateur requis pour créer une classe virtuelle.');
      onRequireTrainerAuth?.();
      return;
    }
    let scheduledStartAt: number | null = null;
    if (scheduleMode === 'offset') {
      scheduledStartAt = Date.now() + scheduleOffsetMin * 60 * 1000;
    } else if (scheduleMode === 'custom') {
      const parsed = new Date(scheduleCustomValue).getTime();
      if (Number.isNaN(parsed) || parsed < Date.now() - 60_000) {
        setErrorBanner('Choisis une heure de début valide (dans le futur).');
        return;
      }
      scheduledStartAt = parsed;
    }

    const safeDuration =
      plannedDurationMin !== null && plannedDurationMin >= 5 && plannedDurationMin <= 360
        ? Math.round(plannedDurationMin)
        : null;

    const cleanName = userName.trim() || 'Professeur';
    if (!userName.trim()) setUserName(cleanName);
    sendWs({
      type: 'class:create',
      participantId,
      name: cleanName,
      title: classTitle.trim() || 'Séance SAPIENS',
      isOpen: createOpenClass,
      scheduledStartAt,
      plannedDurationMin: safeDuration,
      authToken: trainerAuthToken,
    });
  };

  const handleOpenScheduleEditor = () => {
    if (!room) return;
    if (room.scheduledStartAt && room.scheduledStartAt > Date.now()) {
      setEditScheduleMode('custom');
      setEditScheduleCustomValue(toDateTimeLocalValue(room.scheduledStartAt));
    } else {
      setEditScheduleMode('now');
      setEditScheduleCustomValue(toDateTimeLocalValue(Date.now() + 15 * 60 * 1000));
    }
    const dur = room.plannedDurationMin ?? null;
    setEditDurationMin(dur);
    setEditDurationInput(dur ? String(dur) : '');
    setEditingSchedule((p) => !p);
  };

  const handleSaveScheduleUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!room) return;
    let scheduledStartAt: number | null = null;
    if (editScheduleMode === 'offset') {
      scheduledStartAt = Date.now() + editScheduleOffsetMin * 60 * 1000;
    } else if (editScheduleMode === 'custom') {
      const parsed = new Date(editScheduleCustomValue).getTime();
      if (Number.isNaN(parsed) || parsed < Date.now() - 60_000) {
        setErrorBanner('Choisis une heure de début valide (dans le futur).');
        return;
      }
      scheduledStartAt = parsed;
    }

    const safeDuration =
      editDurationMin !== null && editDurationMin >= 5 && editDurationMin <= 360
        ? Math.round(editDurationMin)
        : null;

    sendWs({
      type: 'class:update_schedule',
      roomCode: room.code,
      scheduledStartAt,
      plannedDurationMin: safeDuration,
    });
    setEditingSchedule(false);
  };

  const validateParticipantName = (): string | null => {
    const clean = userName.trim();
    if (clean.length < 2 || clean.toLowerCase() === 'élève') {
      setErrorBanner('Indique d’abord ton nom ou prénom (2 caractères minimum) avant d’entrer dans le cours.');
      setNameRequiredHighlight(true);
      nameInputRef.current?.focus();
      nameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return null;
    }
    setNameRequiredHighlight(false);
    return clean;
  };

  const handleJoinOpenClass = (code: string) => {
    const validName = validateParticipantName();
    if (!validName) return;
    sendWs({
      type: 'class:join',
      roomCode: code,
      participantId,
      name: validName,
    });
  };

  const handleJoinClass = (e: React.FormEvent) => {
    e.preventDefault();
    const validName = validateParticipantName();
    if (!validName) return;
    const cleanCode = joinCode.trim().toUpperCase();
    if (cleanCode.length < 4) {
      setErrorBanner('Saisis le code à 4 caractères donné par ton professeur.');
      return;
    }
    sendWs({
      type: 'class:join',
      roomCode: cleanCode,
      participantId,
      name: validName,
    });
  };

  const handleResumeTeacher = (e: React.FormEvent) => {
    e.preventDefault();
    if (portalRole !== 'trainer' || !trainerAuthToken) {
      setErrorBanner('Accès formateur requis pour reprendre une classe.');
      onRequireTrainerAuth?.();
      return;
    }
    const cleanCode = resumeCode.trim().toUpperCase();
    const cleanPin = resumePin.trim();
    if (cleanCode.length < 4 || cleanPin.length < 4) {
      setErrorBanner('Indique le code classe (4 caractères) et ton PIN professeur (4 chiffres).');
      return;
    }
    sendWs({
      type: 'class:resume_teacher',
      roomCode: cleanCode,
      teacherPin: cleanPin,
      name: userName.trim() || undefined,
      authToken: trainerAuthToken,
    });
  };

  // Leave view temporarily without stopping class (or clear cookie for students)
  const handleLeaveView = () => {
    if (room) {
      sendWs({ type: 'class:leave', roomCode: room.code });
    }
    activeRoomCodeRef.current = null;
    roleRef.current = null;
    setMyRole(null);
    setRoom(null);
    setSelectedStudentId(null);
    setClassMenuOpen(false);
    setTeacherBoardView('board');
    stopAllAudio();
    if (myRole !== 'teacher') {
      fetch(apiUrl('/api/classroom/logout'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      }).catch(() => {});
    }
    sendWs({ type: 'class:list_open' });
  };

  // Teacher explicitly terminates the classroom session
  const handleCloseClass = () => {
    if (!room) return;
    sendWs({ type: 'class:close', roomCode: room.code });
    setConfirmCloseClass(false);
    setClassMenuOpen(false);
    setTeacherBoardView('board');
    activeRoomCodeRef.current = null;
    roleRef.current = null;
    setMyRole(null);
    setRoom(null);
    stopAllAudio();
    fetch(apiUrl('/api/classroom/logout'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    }).catch(() => {});
  };

  const handleCopy = async (kind: 'code' | 'link') => {
    if (!room) return;
    const text =
      kind === 'code'
        ? room.code
        : `${getPublicAppOrigin()}/?class=${encodeURIComponent(room.code)}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(kind);
      window.setTimeout(() => setCopiedType(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const publishBoardImage = (imageData: string, defaultTitle = 'Exercice au tableau') => {
    if (!room) return;
    if (boardTargetVisibility === 'group' && !boardTargetGroupId) {
      setErrorBanner('Crée ou choisis un sous-groupe destinataire pour cet exercice.');
      return;
    }
    if (boardTargetVisibility === 'private' && !boardTargetStudentId) {
      setErrorBanner('Choisis l’élève destinataire du tableau privé.');
      return;
    }
    sendWs({
      type: 'class:set_exercise',
      roomCode: room.code,
      title: exerciseTitleInput.trim() || defaultTitle,
      imageData,
      visibility: boardTargetVisibility,
      targetGroupId: boardTargetVisibility === 'group' ? boardTargetGroupId : undefined,
      targetStudentId: boardTargetVisibility === 'private' ? boardTargetStudentId : undefined,
    });
  };

  const handleCreateGroup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!room) return;
    const cleanName = newGroupName.trim();
    if (!cleanName) {
      setErrorBanner('Indique un nom pour le sous-groupe (ex. : Groupe 1).');
      return;
    }
    const ok = sendWs({
      type: 'class:create_group',
      roomCode: room.code,
      name: cleanName,
      levelLabel: newGroupLevel.trim(),
      color: newGroupColor,
    });
    if (ok) {
      setNewGroupName('');
      setNewGroupLevel('');
    }
  };

  const handleCreatePresetGroups = () => {
    if (!room) return;
    sendWs({
      type: 'class:create_preset_groups',
      roomCode: room.code,
    });
  };

  const handleDeleteGroup = (groupId: string) => {
    if (!room) return;
    sendWs({
      type: 'class:delete_group',
      roomCode: room.code,
      groupId,
    });
  };

  const handleAssignStudentGroup = (studentId: string, groupId: string | null) => {
    if (!room) return;
    sendWs({
      type: 'class:assign_group',
      roomCode: room.code,
      studentId,
      groupId,
    });
  };

  const submitAnswerImage = (imageData: string) => {
    if (!room) return;
    const sent = sendWs({
      type: 'class:submit_answer',
      roomCode: room.code,
      imageData,
    });
    if (sent) {
      showToast('Ta photo a été envoyée au professeur !', 'success');
    }
  };

  const handleFileInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'board' | 'answer'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (target === 'board') setCompressingBoard(true);
    else setCompressingAnswer(true);

    try {
      const compressed = await compressImageFile(file, {
        maxDimension: target === 'board' ? 1400 : 1280,
        quality: 0.82,
      });
      setEditorState({ mode: target, src: compressed });
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Impossible de charger cette image.'
      );
    } finally {
      if (target === 'board') setCompressingBoard(false);
      else setCompressingAnswer(false);
    }
  };

  const handleSaveGrade = (e: React.FormEvent) => {
    e.preventDefault();
    if (!room || !selectedSubmission) return;
    const ok = sendWs({
      type: 'class:grade',
      roomCode: room.code,
      studentId: selectedSubmission.studentId,
      status: gradeStatus,
      grade: gradeText.trim(),
      remark: remarkText.trim(),
    });
    if (ok) {
      showToast(`Correction envoyée à ${selectedSubmission.studentName}.`, 'success');
    }
  };

  const handleDeletePhoto = (studentId: string) => {
    if (!room) return;
    sendWs({
      type: 'class:delete_photo',
      roomCode: room.code,
      studentId,
    });
  };

  const handlePurgePhotos = (scope: 'corrected' | 'all') => {
    if (!room) return;
    sendWs({
      type: 'class:purge_photos',
      roomCode: room.code,
      scope,
    });
  };

  const handleToggleRaiseHand = () => {
    if (!room || !me) return;
    const nextRaised = !me.handRaised;
    sendWs({
      type: 'class:raise_hand',
      roomCode: room.code,
      raised: nextRaised,
      question: nextRaised ? handQuestionInput.trim() : '',
    });
    if (!nextRaised) {
      setHandQuestionInput('');
    } else {
      playHandRaiseSound();
    }
  };

  const handleSendStudentQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!room || !studentMsgText.trim()) return;
    const ok = sendWs({
      type: 'class:ask_question',
      roomCode: room.code,
      text: studentMsgText.trim(),
      visibility: studentMsgVisibility,
    });
    if (ok) setStudentMsgText('');
  };

  const handleSendStudentVoiceNote = (
    audioData: string,
    audioDurationSec: number,
    visibilityOverride?: MessageVisibility
  ) => {
    if (!room) return false;
    const ok = sendWs({
      type: 'class:ask_question',
      roomCode: room.code,
      text: studentMsgText.trim(),
      audioData,
      audioDurationSec,
      visibility: visibilityOverride ?? studentMsgVisibility,
    });
    if (ok) {
      setStudentMsgText('');
      setToast({ text: 'Note vocale envoyée !', tone: 'success' });
    }
    return ok;
  };

  const handlePrepareReply = (
    student: ClassroomParticipant,
    visibility: MessageVisibility
  ) => {
    setTeacherTab('qa');
    setMobilePane('work');
    setTeacherReplyVisibility(visibility);
    setTeacherReplyTargetId(student.id);
  };

  const handleSetStudentMic = (studentId: string, canSpeak: boolean, alsoLowerHand = false) => {
    if (!room) return;
    sendWs({
      type: 'class:grant_mic',
      roomCode: room.code,
      studentId,
      canSpeak,
      exclusive: true,
    });
    if (alsoLowerHand) {
      sendWs({
        type: 'class:lower_hand',
        roomCode: room.code,
        studentId,
      });
    }
  };

  const handleSetAllStudentMics = (canSpeak: boolean) => {
    if (!room) return;
    sendWs({
      type: 'class:grant_all_mics',
      roomCode: room.code,
      canSpeak,
    });
  };

  const handleSendTeacherReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!room || !teacherReplyText.trim()) return;
    if (teacherReplyVisibility === 'private' && !teacherReplyTargetId) {
      setErrorBanner('Choisis un élève pour envoyer une réponse privée.');
      return;
    }
    const ok = sendWs({
      type: 'class:reply',
      roomCode: room.code,
      text: teacherReplyText.trim(),
      visibility: teacherReplyVisibility,
      targetStudentId: teacherReplyTargetId || undefined,
      lowerHand: Boolean(teacherReplyTargetId && lowerHandOnReply),
    });
    if (ok) setTeacherReplyText('');
  };

  const handleSendTeacherVoiceNote = (audioData: string, audioDurationSec: number) => {
    if (!room) return false;
    if (teacherReplyVisibility === 'private' && !teacherReplyTargetId) {
      setErrorBanner('Choisis un élève pour envoyer une note vocale privée.');
      return false;
    }
    const ok = sendWs({
      type: 'class:reply',
      roomCode: room.code,
      text: teacherReplyText.trim(),
      audioData,
      audioDurationSec,
      visibility: teacherReplyVisibility,
      targetStudentId: teacherReplyTargetId || undefined,
      lowerHand: Boolean(teacherReplyTargetId && lowerHandOnReply),
    });
    if (ok) {
      setTeacherReplyText('');
      setToast({ text: 'Note vocale envoyée !', tone: 'success' });
    }
    return ok;
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundEnabled(next);
    setSoundOn(next);
    if (next) playNotifySound();
  };

  // OFFLINE GUARD
  if (!isOnline) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl bg-[#131C31] border border-[#26334D] p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#451A03]/70 border border-[#B45309]/60 flex items-center justify-center mx-auto">
            <WifiOff className="w-6 h-6 text-[#FBBF24]" />
          </div>
          <h2 className="text-lg font-display font-bold text-[#F8FAFC]">
            Connexion requise pour la Classe à distance
          </h2>
          <p className="text-sm text-[#CBD5E1] leading-relaxed">
            La salle virtuelle nécessite une connexion Internet. Le mode <strong>Solo</strong> reste disponible hors ligne.
          </p>
          <button
            type="button"
            onClick={onBackToSolo}
            className="w-full py-2.5 px-4 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            Retour au mode Solo
          </button>
        </div>
      </div>
    );
  }

  // ENTRY SCREEN (CREATE / JOIN / RESUME TEACHER CLASS)
  if (!room) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-6 flex items-center justify-center">
        <div className="w-full max-w-4xl space-y-4 my-auto">
          <div className="text-center space-y-1.5">
            <h1 className="text-xl sm:text-2xl font-display font-bold text-[#F8FAFC]">
              Classe virtuelle · Tableau, Copies &amp; Audio en direct
            </h1>
            <p className="text-xs sm:text-sm text-[#94A3B8]">
              Rognage, soulignage, gomme, tableaux privés différenciés, chrono et audio en direct — la classe reste active tant que le professeur ne la clôture pas.
            </p>
          </div>

          {errorBanner && (
            <div
              role="alert"
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#450A0A]/80 border border-[#DC2626]/60 text-[#FECACA] text-sm"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-[#F87171]" />
              <span>{errorBanner}</span>
            </div>
          )}

          {toast && (
            <div
              role="status"
              className="px-4 py-2 rounded-xl bg-[#0C4A6E]/80 border border-[#38BDF8]/50 text-[#E0F2FE] text-sm text-center"
            >
              {toast.text}
            </div>
          )}

          {/* User Name */}
          <div
            className={`rounded-2xl bg-[#131C31] border p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 transition-all ${
              nameRequiredHighlight
                ? 'border-[#F59E0B] ring-2 ring-[#F59E0B]/40'
                : 'border-[#26334D]'
            }`}
          >
            <label htmlFor="class-name-input" className="text-sm font-semibold text-[#E2E8F0] whitespace-nowrap">
              Ton nom / prénom <span className="text-[#F59E0B]">*</span> :
            </label>
            <input
              ref={nameInputRef}
              id="class-name-input"
              type="text"
              required
              maxLength={24}
              value={userName}
              onChange={(e) => {
                setUserName(e.target.value);
                if (nameRequiredHighlight && e.target.value.trim().length >= 2) {
                  setNameRequiredHighlight(false);
                }
              }}
              placeholder="Obligatoire (ex. : Léo, Sarah, Mme Martin…)"
              className="flex-1 px-3.5 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-sm text-[#F8FAFC] placeholder:text-[#64748B]"
            />
            <span className="text-xs text-[#94A3B8] whitespace-nowrap">
              {wsConnected ? 'Serveur prêt' : 'Connexion…'}
            </span>
          </div>

          <div className={`grid grid-cols-1 ${portalRole === 'trainer' ? 'md:grid-cols-2' : ''} gap-4`}>
            {/* Teacher Create — hidden for students */}
            {portalRole === 'trainer' && (
            <form
              onSubmit={handleCreateClass}
              className="rounded-2xl bg-[#131C31] border border-[#26334D] p-5 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3.5">
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-xl bg-[#0C4A6E]/60 border border-[#38BDF8]/40 flex items-center justify-center">
                    <GraduationCap className="w-5 h-5 text-[#38BDF8]" />
                  </div>
                  <div>
                    <h2 className="text-base font-display font-bold text-[#F8FAFC]">
                      Espace Professeur
                    </h2>
                    <p className="text-xs text-[#94A3B8]">
                      Tableaux public &amp; privés, chrono, annotations &amp; audio
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="class-title-input" className="text-xs font-semibold text-[#CBD5E1]">
                    Intitulé de la séance :
                  </label>
                  <input
                    id="class-title-input"
                    type="text"
                    maxLength={60}
                    value={classTitle}
                    onChange={(e) => setClassTitle(e.target.value)}
                    placeholder="Ex. : Exercices sur les identités remarquables"
                    className="w-full px-3.5 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-sm text-[#F8FAFC]"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-[#CBD5E1]">
                    Accès à la classe :
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0B1120] border border-[#334155]">
                    <button
                      type="button"
                      onClick={() => setCreateOpenClass(false)}
                      className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        !createOpenClass
                          ? 'bg-[#1E293B] text-[#F8FAFC]'
                          : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Avec code</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreateOpenClass(true)}
                      className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        createOpenClass
                          ? 'bg-[#059669] text-white'
                          : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>Salon ouvert</span>
                    </button>
                  </div>
                </div>

                {/* Scheduled Start Time (Countdown) */}
                <div className="space-y-1.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#CBD5E1]">
                    <CalendarClock className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Heure de début (compte à rebours) :</span>
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setScheduleMode('now')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        scheduleMode === 'now'
                          ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                          : 'bg-[#0B1120] border-[#334155] text-[#CBD5E1] hover:border-[#38BDF8]'
                      }`}
                    >
                      Maintenant
                    </button>
                    {[15, 30, 60].map((min) => (
                      <button
                        key={min}
                        type="button"
                        onClick={() => {
                          setScheduleMode('offset');
                          setScheduleOffsetMin(min);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          scheduleMode === 'offset' && scheduleOffsetMin === min
                            ? 'bg-[#D97706] border-[#FBBF24] text-white'
                            : 'bg-[#0B1120] border-[#334155] text-[#CBD5E1] hover:border-[#F59E0B]'
                        }`}
                      >
                        +{min === 60 ? '1 h' : `${min} min`}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setScheduleMode('custom');
                        if (!scheduleCustomValue) {
                          setScheduleCustomValue(toDateTimeLocalValue(Date.now() + 30 * 60 * 1000));
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        scheduleMode === 'custom'
                          ? 'bg-[#D97706] border-[#FBBF24] text-white'
                          : 'bg-[#0B1120] border-[#334155] text-[#CBD5E1] hover:border-[#F59E0B]'
                      }`}
                    >
                      Heure précise
                    </button>
                  </div>

                  {scheduleMode === 'custom' && (
                    <input
                      type="datetime-local"
                      value={scheduleCustomValue}
                      min={toDateTimeLocalValue(nowMs)}
                      onChange={(e) => setScheduleCustomValue(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#F59E0B] outline-none text-xs font-mono text-[#F8FAFC] [color-scheme:dark]"
                    />
                  )}

                  {scheduleMode !== 'now' && (
                    <div className="text-[11px] font-medium text-[#FDE68A] bg-[#451A03]/60 border border-[#F59E0B]/40 rounded-lg px-2.5 py-1.5">
                      {scheduleMode === 'offset'
                        ? `Début prévu ${formatCourseStartLabel(
                            nowMs + scheduleOffsetMin * 60 * 1000
                          )} · Compte à rebours : ${scheduleOffsetMin} min`
                        : !Number.isNaN(new Date(scheduleCustomValue).getTime())
                          ? `Début prévu ${formatCourseStartLabel(
                              new Date(scheduleCustomValue).getTime()
                            )} · Compte à rebours : ${formatCountdownMs(
                              Math.max(0, new Date(scheduleCustomValue).getTime() - nowMs)
                            )}`
                          : 'Choisis une date et une heure'}
                    </div>
                  )}
                </div>

                {/* Planned Course Duration */}
                <div className="space-y-1.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#CBD5E1]">
                    <Hourglass className="w-3.5 h-3.5 text-[#A78BFA]" />
                    <span>Durée prévue du cours :</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPlannedDurationMin(null);
                        setCustomDurationInput('');
                      }}
                      className={`px-2 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        plannedDurationMin === null
                          ? 'bg-[#4C1D95] border-[#A78BFA] text-white'
                          : 'bg-[#0B1120] border-[#334155] text-[#94A3B8] hover:border-[#A78BFA]'
                      }`}
                    >
                      Libre
                    </button>
                    {[30, 45, 60, 90, 120].map((min) => (
                      <button
                        key={min}
                        type="button"
                        onClick={() => {
                          setPlannedDurationMin(min);
                          setCustomDurationInput(String(min));
                        }}
                        className={`px-2 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          plannedDurationMin === min
                            ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                            : 'bg-[#0B1120] border-[#334155] text-[#CBD5E1] hover:border-[#A78BFA]'
                        }`}
                      >
                        {formatCourseDuration(min)}
                      </button>
                    ))}
                    <div className="inline-flex items-center gap-1 ml-auto">
                      <input
                        type="number"
                        min={5}
                        max={360}
                        value={customDurationInput}
                        onChange={(e) => {
                          setCustomDurationInput(e.target.value);
                          const val = Number(e.target.value);
                          setPlannedDurationMin(
                            Number.isFinite(val) && val >= 5 && val <= 360 ? Math.round(val) : null
                          );
                        }}
                        placeholder="min"
                        aria-label="Durée prévue en minutes"
                        className="w-14 px-2 py-1 rounded-lg bg-[#0B1120] border border-[#334155] text-xs font-mono text-center text-[#F8FAFC]"
                      />
                      <span className="text-[11px] text-[#94A3B8]">min</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <button
                  type="submit"
                  disabled={!wsConnected}
                  className="w-full min-h-[54px] py-3.5 px-5 rounded-xl bg-gradient-to-r from-[#0284C7] to-[#2563EB] hover:from-[#0EA5E9] hover:to-[#3B82F6] disabled:opacity-50 text-white text-base font-bold shadow-lg shadow-[#0284C7]/25 inline-flex items-center justify-center gap-2.5 transition-all cursor-pointer"
                >
                  <span>
                    {scheduleMode !== 'now'
                      ? 'Planifier & ouvrir le cours'
                      : createOpenClass
                        ? 'Ouvrir un cours sans code'
                        : 'Créer le cours'}
                  </span>
                  <ArrowRight className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setResumeOpen((p) => !p)}
                  className="w-full py-2 px-3 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#26334D] text-xs font-semibold text-[#38BDF8] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Reprendre une classe déjà ouverte (Code + PIN)</span>
                </button>
                {onOpenTrainerProfiles && (
                  <button
                    type="button"
                    onClick={() => onOpenTrainerProfiles({ mode: 'editor' })}
                    className="w-full py-2 px-3 rounded-xl bg-[#2E1065]/40 hover:bg-[#4C1D95]/60 border border-[#A78BFA]/45 text-xs font-semibold text-[#DDD6FE] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Youtube className="w-3.5 h-3.5 text-[#EF4444]" />
                    <span>Mon profil formateur &amp; aperçus YouTube</span>
                  </button>
                )}
              </div>
            </form>
            )}

            {/* Student Join */}
            <form
              onSubmit={handleJoinClass}
              className="rounded-2xl bg-[#131C31] border border-[#26334D] p-5 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-xl bg-[#064E3B]/60 border border-[#34D399]/40 flex items-center justify-center">
                    <Camera className="w-5 h-5 text-[#34D399]" />
                  </div>
                  <div>
                    <h2 className="text-base font-display font-bold text-[#F8FAFC]">
                      Espace Élève (Participant)
                    </h2>
                    <p className="text-xs text-[#94A3B8]">
                      Rogner sa copie, recevoir les remarques &amp; écouter le prof
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="class-code-input" className="text-xs font-semibold text-[#CBD5E1]">
                    Code de la classe :
                  </label>
                  <input
                    id="class-code-input"
                    type="text"
                    maxLength={4}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="EX. : K4M9"
                    className="w-full px-4 py-3.5 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#34D399] outline-none font-mono text-2xl font-bold tracking-[0.25em] text-center text-[#F8FAFC] uppercase placeholder:text-[#475569] placeholder:tracking-normal placeholder:text-base"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={!wsConnected}
                className="w-full min-h-[54px] py-3.5 px-5 rounded-xl bg-gradient-to-r from-[#059669] to-[#10B981] hover:from-[#10B981] hover:to-[#34D399] disabled:opacity-50 text-white text-base font-bold shadow-lg shadow-[#059669]/25 inline-flex items-center justify-center gap-2.5 transition-all cursor-pointer"
              >
                <span>Accéder au cours avec le code</span>
                <ArrowRight className="w-5 h-5" />
              </button>
            </form>
          </div>

          {/* Open Classrooms Directory (No Access Code Required) */}
          <div className="rounded-2xl bg-[#131C31] border border-[#26334D] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#34D399]" />
                <h2 className="text-base font-display font-bold text-[#F8FAFC]">
                  Prochains cours &amp; salons ouverts (sans code)
                </h2>
              </div>
              <div className="flex items-center gap-2">
                {onOpenTrainerProfiles && (
                  <button
                    type="button"
                    onClick={() => onOpenTrainerProfiles({ mode: 'directory', trainerId: null })}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] hover:border-[#38BDF8] text-xs font-semibold text-[#E2E8F0] cursor-pointer"
                  >
                    <Youtube className="w-3.5 h-3.5 text-[#EF4444]" />
                    <span>Profils formateurs &amp; vidéos</span>
                  </button>
                )}
                <span className="text-xs text-[#94A3B8] tabular-nums">
                  {openClassrooms.length} cours
                </span>
              </div>
            </div>

            {openClassrooms.length > 0 && userName.trim().length < 2 && (
              <div className="rounded-xl bg-[#451A03]/55 border border-[#F59E0B]/50 px-3 py-2 text-xs font-medium text-[#FDE68A]">
                Indique d&apos;abord ton nom ou prénom en haut de la page pour pouvoir entrer dans un cours ouvert.
              </div>
            )}

            {openClassrooms.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">
                Aucun cours ouvert sans code pour le moment. Un professeur peut activer « Salon ouvert » lors de la création.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {openClassrooms.map((cls) => {
                  const isUpcoming = Boolean(cls.scheduledStartAt && cls.scheduledStartAt > nowMs);
                  return (
                    <div
                      key={cls.code}
                      className="rounded-2xl bg-gradient-to-br from-[#0F1B33] to-[#0B1120] border border-[#2D3E5E] hover:border-[#34D399]/70 p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-lg shadow-black/25 transition-colors"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-base sm:text-lg font-display font-bold text-[#F8FAFC] leading-snug">
                              {cls.title}
                            </div>
                            <div className="text-xs text-[#94A3B8] mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span>
                                {cls.teacherName} · {cls.studentCount} élève
                                {cls.studentCount > 1 ? 's' : ''} inscrit
                                {cls.studentCount > 1 ? 's' : ''}
                              </span>
                              {onOpenTrainerProfiles && cls.teacherCodeId && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenTrainerProfiles({
                                      mode: 'directory',
                                      trainerId: cls.teacherCodeId ?? null,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#38BDF8] hover:underline cursor-pointer"
                                >
                                  <Youtube className="w-3 h-3 text-[#EF4444]" />
                                  <span>Profil &amp; vidéos</span>
                                </button>
                              )}
                            </div>
                          </div>
                          {cls.plannedDurationMin && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#4C1D95]/50 border border-[#A78BFA]/40 text-xs font-semibold text-[#DDD6FE] whitespace-nowrap shrink-0">
                              <Hourglass className="w-3.5 h-3.5" />
                              {formatCourseDuration(cls.plannedDurationMin)}
                            </span>
                          )}
                        </div>

                        {isUpcoming && cls.scheduledStartAt ? (
                          <div className="rounded-xl bg-[#451A03]/70 border border-[#F59E0B]/60 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FDE68A]">
                              <CalendarClock className="w-4 h-4 text-[#FBBF24] shrink-0" />
                              {formatCourseStartLabel(cls.scheduledStartAt)}
                            </span>
                            <span className="font-mono text-sm font-bold text-[#FBBF24] tabular-nums">
                              Dans {formatCountdownMs(cls.scheduledStartAt - nowMs)}
                            </span>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#34D399]">
                            <Clock className="w-3.5 h-3.5" />
                            <span>
                              {cls.scheduledStartAt
                                ? `Cours commencé (${formatCourseStartLabel(cls.scheduledStartAt)})`
                                : 'Cours ouvert en direct'}
                            </span>
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={!wsConnected}
                        onClick={() => handleJoinOpenClass(cls.code)}
                        className="w-full min-h-[52px] px-5 py-3 rounded-xl bg-gradient-to-r from-[#059669] to-[#10B981] hover:from-[#10B981] hover:to-[#34D399] disabled:opacity-50 text-white text-sm sm:text-base font-bold shadow-md shadow-[#059669]/25 inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
                      >
                        <span>
                          {isUpcoming ? 'Accéder au cours (salle d’attente)' : 'Accéder au cours'}
                        </span>
                        <ArrowRight className="w-5 h-5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Resume Teacher Class Panel */}
          {portalRole === 'trainer' && resumeOpen && (
            <form
              onSubmit={handleResumeTeacher}
              className="rounded-2xl bg-[#131C31] border border-[#38BDF8]/50 p-4 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
            >
              <div className="flex-1 space-y-1">
                <label htmlFor="resume-code" className="text-xs font-semibold text-[#CBD5E1]">
                  Code classe :
                </label>
                <input
                  id="resume-code"
                  type="text"
                  maxLength={4}
                  value={resumeCode}
                  onChange={(e) => setResumeCode(e.target.value.toUpperCase())}
                  placeholder="K4M9"
                  className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] font-mono text-sm uppercase text-[#F8FAFC]"
                />
              </div>
              <div className="flex-1 space-y-1">
                <label htmlFor="resume-pin" className="text-xs font-semibold text-[#CBD5E1]">
                  Code PIN professeur :
                </label>
                <input
                  id="resume-pin"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={resumePin}
                  onChange={(e) => setResumePin(e.target.value)}
                  placeholder="4 chiffres"
                  className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] font-mono text-sm text-[#F8FAFC]"
                />
              </div>
              <button
                type="submit"
                disabled={!wsConnected}
                className="px-5 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-sm font-bold cursor-pointer"
              >
                Reprendre ma classe
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const isTeacher = myRole === 'teacher';
  const groupBoardsList = Object.values(room.groupExercises || {});
  const privateBoardsList = Object.values(room.privateExercises || {});
  const allTeacherQuizzes: ClassroomQuiz[] = [
    ...(room.quiz ? [room.quiz] : []),
    ...Object.values(room.groupQuizzes || {}),
    ...Object.values(room.privateQuizzes || {}),
  ];
  const studentVisibleQuizzes: ClassroomQuiz[] = !isTeacher
    ? [
        ...(room.privateQuiz ? [room.privateQuiz] : []),
        ...(room.groupQuiz ? [room.groupQuiz] : []),
        ...(room.quiz ? [room.quiz] : []),
      ]
    : [];
  const studentDisplayExercise = !isTeacher
    ? room.privateExercise || room.groupExercise || room.exercise
    : room.exercise;
  const timerUrgent = room.timer.running && displaySeconds <= 10;
  const timerWarn = room.timer.running && displaySeconds > 10 && displaySeconds <= 30;
  const connectedStudents = students.filter((s) => s.connected);
  const activeOnScreenCount = connectedStudents.filter(
    (s) => (s.screenStatus ?? 'active') === 'active'
  ).length;
  const awayStudents = connectedStudents.filter((s) => s.screenStatus === 'away');
  const canRecordHere = isTeacher || room.allowStudentRecording !== false;
  const activePresenceCheck = room.presenceCheck ?? null;
  const presenceCheckLeftSec = activePresenceCheck
    ? Math.max(0, Math.ceil((activePresenceCheck.expiresAt - nowMs) / 1000))
    : 0;
  const iConfirmedPresence = Boolean(
    activePresenceCheck && activePresenceCheck.confirmedIds.includes(participantId)
  );

  boardSnapshotRef.current = {
    roomTitle: room.title || 'Séance SAPIENS',
    roomCode: room.code,
    teacherName: room.teacherName,
    timerLabel: formatClock(displaySeconds),
    exerciseTitle: studentDisplayExercise?.title ?? null,
    exerciseImageData: studentDisplayExercise?.imageData ?? null,
    activeSpeakers: activeAudioSpeakers.map((sp) => sp.name),
    activeQuizTitle:
      (isTeacher ? allTeacherQuizzes[0]?.title : studentVisibleQuizzes[0]?.title) ?? null,
  };

  return (
    <div className="flex-1 lg:min-h-0 flex flex-col w-full min-w-0 gap-2">
      {/* Hidden native file inputs for fast mobile camera & gallery */}
      <input
        ref={boardCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => handleFileInputChange(e, 'board')}
      />
      <input
        ref={boardGalleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => handleFileInputChange(e, 'board')}
      />
      <input
        ref={answerCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => handleFileInputChange(e, 'answer')}
      />
      <input
        ref={answerGalleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => handleFileInputChange(e, 'answer')}
      />

      {/* Classroom Top Bar */}
      <div className="w-full min-w-0 rounded-2xl bg-[#131C31] border border-[#26334D] px-2.5 sm:px-4 py-2 shrink-0 relative z-20">
        {/* MOBILE & COMPACT TABLET TOP BAR (< lg): consolidated into 2 tight rows + Options dropdown */}
        <div className="lg:hidden w-full min-w-0 flex flex-col gap-2">
          {/* Row 1: Identity, Code, Chrono, Count + Options Dropdown & Leave/Close */}
          <div className="flex items-center justify-between gap-1.5 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
              <span
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold border min-w-0 ${
                  isTeacher
                    ? 'bg-[#0C4A6E]/60 border-[#38BDF8]/50 text-[#E0F2FE]'
                    : 'bg-[#064E3B]/60 border-[#34D399]/50 text-[#D1FAE5]'
                }`}
              >
                {isTeacher ? (
                  <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Users className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate max-w-[82px] sm:max-w-[150px]">
                  {isTeacher
                    ? 'Prof'
                    : myGroup
                      ? `${me?.name} · ${myGroup.name}`
                      : me?.name}
                </span>
              </span>

              <button
                type="button"
                onClick={() => handleCopy('code')}
                title="Copier le code de la classe"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0B1120] border border-[#334155] hover:border-[#38BDF8] font-mono text-[11px] font-bold text-[#38BDF8] cursor-pointer shrink-0"
              >
                <span>{room.code}</span>
                {copiedType === 'code' ? (
                  <Check className="w-3 h-3 text-[#34D399]" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
              </button>

              <div
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border font-mono text-[11px] font-bold tabular-nums shrink-0 ${
                  timerExpiredNotice || (room.timer.remainingSec === 0 && !room.timer.running)
                    ? 'bg-[#450A0A]/80 border-[#EF4444] text-[#FECACA]'
                    : timerUrgent
                      ? 'bg-[#450A0A]/80 border-[#F87171] text-[#FCA5A5] animate-pulse'
                      : timerWarn
                        ? 'bg-[#451A03]/80 border-[#F59E0B] text-[#FDE68A]'
                        : room.timer.running
                          ? 'bg-[#064E3B]/70 border-[#10B981] text-[#A7F3D0]'
                          : 'bg-[#0B1120] border-[#334155] text-[#CBD5E1]'
                }`}
              >
                <Clock className="w-3 h-3" />
                <span>{formatClock(displaySeconds)}</span>
              </div>

              <span className="hidden xs:inline-flex sm:inline-flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#0B1120] border border-[#26334D] text-[11px] text-[#CBD5E1] font-mono tabular-nums shrink-0">
                <Users className="w-3 h-3 text-[#38BDF8]" />
                {connectedStudents.length}/{students.length}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setClassMenuOpen((v) => !v)}
                  aria-expanded={classMenuOpen}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#334155] bg-[#1E293B] hover:bg-[#293548] text-xs font-semibold text-[#F8FAFC] cursor-pointer"
                >
                  <Menu className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span>Options</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[#94A3B8] transition-transform ${
                      classMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {classMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setClassMenuOpen(false)}
                      aria-hidden="true"
                    />
                    <div className="absolute right-0 top-full mt-1.5 w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-[#131C31] border border-[#334155] shadow-2xl p-2 space-y-1 z-50">
                      {/* Session metadata summary */}
                      <div className="px-2.5 py-2 rounded-xl bg-[#0B1120] border border-[#26334D] space-y-1 text-[11px]">
                        <div className="flex items-center justify-between gap-2 text-[#CBD5E1]">
                          <span>Participants connectés</span>
                          <span className="font-mono font-bold text-[#38BDF8] tabular-nums">
                            {connectedStudents.length}/{students.length}
                          </span>
                        </div>
                        {room.isOpen && (
                          <div className="flex items-center gap-1.5 text-[#A7F3D0] font-semibold">
                            <Globe className="w-3 h-3" />
                            <span>Salon ouvert (sans code)</span>
                          </div>
                        )}
                        {isTeacher && room.teacherPin && (
                          <div className="flex items-center justify-between gap-2 text-[#FBBF24] font-mono">
                            <span className="inline-flex items-center gap-1">
                              <KeyRound className="w-3 h-3" />
                              PIN Professeur
                            </span>
                            <span className="font-bold">{room.teacherPin}</span>
                          </div>
                        )}
                        {room.plannedDurationMin && (
                          <div className="flex items-center justify-between gap-2 text-[#DDD6FE]">
                            <span className="inline-flex items-center gap-1">
                              <Hourglass className="w-3 h-3" />
                              Durée prévue
                            </span>
                            <span className="font-semibold">
                              {formatCourseDuration(room.plannedDurationMin)}
                            </span>
                          </div>
                        )}
                        {isTeacher && (
                          <div className="flex items-center justify-between gap-2 text-[#94A3B8] font-mono">
                            <span>Copies photo</span>
                            <span>
                              {room.totalPhotoCount} · {formatBytesFr(room.totalPhotoBytes)}
                            </span>
                          </div>
                        )}
                      </div>

                      {isTeacher && (
                        <button
                          type="button"
                          onClick={() => {
                            void handleCopy('link');
                            setClassMenuOpen(false);
                          }}
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs font-medium text-[#E2E8F0] hover:bg-[#1E293B] cursor-pointer"
                        >
                          {copiedType === 'link' ? (
                            <Check className="w-4 h-4 text-[#34D399] shrink-0" />
                          ) : (
                            <Link2 className="w-4 h-4 text-[#38BDF8] shrink-0" />
                          )}
                          <span>
                            {copiedType === 'link'
                              ? 'Lien d’invitation copié !'
                              : 'Copier le lien d’invitation'}
                          </span>
                        </button>
                      )}

                      {isTeacher && (
                        <button
                          type="button"
                          onClick={() => {
                            handleOpenScheduleEditor();
                            setClassMenuOpen(false);
                          }}
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs font-medium text-[#FDE68A] hover:bg-[#1E293B] cursor-pointer"
                        >
                          <CalendarClock className="w-4 h-4 text-[#FBBF24] shrink-0" />
                          <span>Modifier l’horaire et la durée</span>
                        </button>
                      )}

                      {supportsRecording && canRecordHere && recordingState === 'idle' && (
                        <>
                          {supportsVideoCapture && (
                            <button
                              type="button"
                              onClick={() => {
                                setClassMenuOpen(false);
                                void startRecording('video');
                              }}
                              className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs font-medium text-[#F8FAFC] hover:bg-[#1E293B] cursor-pointer"
                            >
                              <CircleDot className="w-4 h-4 text-[#EF4444] shrink-0" />
                              <span>
                                {supportsDisplayCapture
                                  ? 'Enregistrer la vidéo (Écran + Voix)'
                                  : 'Enregistrer la vidéo (Tableau + Voix)'}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setClassMenuOpen(false);
                              void startRecording('audio');
                            }}
                            className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs font-medium text-[#CBD5E1] hover:bg-[#1E293B] cursor-pointer"
                          >
                            <Download className="w-4 h-4 text-[#38BDF8] shrink-0" />
                            <span>Enregistrer l’audio seul</span>
                          </button>
                        </>
                      )}

                      {isTeacher && (
                        <button
                          type="button"
                          onClick={() => {
                            sendWs({
                              type: 'class:set_recording_policy',
                              roomCode: room.code,
                              allowStudentRecording: room.allowStudentRecording === false,
                            });
                          }}
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-left text-xs font-medium text-[#BAE6FD] hover:bg-[#1E293B] cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2.5">
                            <Download className="w-4 h-4 text-[#38BDF8] shrink-0" />
                            <span>Enregistrement élèves</span>
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                              room.allowStudentRecording === false
                                ? 'bg-[#334155] text-[#CBD5E1]'
                                : 'bg-[#064E3B] text-[#6EE7B7]'
                            }`}
                          >
                            {room.allowStudentRecording === false ? 'Bloqué' : 'Autorisé'}
                          </span>
                        </button>
                      )}

                      {onOpenTrainerProfiles && (
                        <button
                          type="button"
                          onClick={() => {
                            setClassMenuOpen(false);
                            onOpenTrainerProfiles({
                              mode: isTeacher ? 'editor' : 'directory',
                            });
                          }}
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs font-medium text-[#DDD6FE] hover:bg-[#1E293B] cursor-pointer"
                        >
                          <Youtube className="w-4 h-4 text-[#EF4444] shrink-0" />
                          <span>
                            {isTeacher
                              ? 'Mon profil & vidéos YouTube'
                              : 'Profils formateurs & vidéos'}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={toggleSound}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-left text-xs font-medium text-[#E2E8F0] hover:bg-[#1E293B] cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          {soundOn ? (
                            <Sparkles className="w-4 h-4 text-[#38BDF8] shrink-0" />
                          ) : (
                            <VolumeX className="w-4 h-4 text-[#94A3B8] shrink-0" />
                          )}
                          <span>Alertes sonores</span>
                        </span>
                        <span className="text-[11px] font-semibold text-[#94A3B8]">
                          {soundOn ? 'Activées' : 'Coupées'}
                        </span>
                      </button>
                    </div>
                  </>
                )}
              </div>

              {isTeacher ? (
                <button
                  type="button"
                  onClick={() => setConfirmCloseClass(true)}
                  title="Terminer la classe"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DC2626]/70 bg-[#450A0A]/80 hover:bg-[#7F1D1D]/80 text-xs font-bold text-[#FECACA] cursor-pointer"
                >
                  <Power className="w-3.5 h-3.5" />
                  <span className="hidden xs:inline sm:inline">Fin</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleLeaveView}
                  title="Quitter la classe"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#334155] bg-[#1E293B] hover:bg-[#293548] text-xs font-medium text-[#CBD5E1] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden xs:inline sm:inline">Quitter</span>
                </button>
              )}
            </div>
          </div>

          {/* Row 2: Essential Live Actions (Mic/Hand, Speaker, Presence, Raised Hands, Active Recording) */}
          <div className="flex flex-wrap items-center gap-1.5 w-full min-w-0">
            {isTeacher ? (
              <button
                type="button"
                onClick={toggleMic}
                title="Activer/couper votre micro en direct"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                  micActive
                    ? 'bg-[#DC2626] border-[#F87171] text-white'
                    : 'bg-[#1E293B] hover:bg-[#293548] border-[#334155] text-[#E2E8F0]'
                }`}
              >
                {micActive ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                <span>{micActive ? 'Micro ON' : 'Micro'}</span>
              </button>
            ) : me?.canSpeak || micActive ? (
              <button
                type="button"
                onClick={toggleMic}
                title="Activer ou couper votre micro"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                  micActive
                    ? 'bg-[#DC2626] border-[#F87171] text-white'
                    : 'bg-[#059669] hover:bg-[#10B981] border-[#34D399] text-white'
                }`}
              >
                {micActive ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                <span>{micActive ? 'Couper micro' : 'Micro'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleToggleRaiseHand}
                title={me?.handRaised ? 'Baisser ma main' : 'Lever la main pour demander la parole'}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                  me?.handRaised
                    ? 'bg-[#78350F]/85 border-[#F59E0B] text-[#FDE68A]'
                    : 'bg-[#1E293B] hover:bg-[#293548] border-[#334155] text-[#E2E8F0]'
                }`}
              >
                <Hand className="w-3.5 h-3.5 text-[#FBBF24]" />
                <span>{me?.handRaised ? 'Main levée' : 'Lever la main'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (speakerMuted) {
                  setSpeakerMuted(false);
                  void unlockPlayback();
                } else if (playbackBlocked) {
                  void unlockPlayback();
                } else {
                  setSpeakerMuted(true);
                }
              }}
              title={
                speakerMuted
                  ? 'Activer l’écoute audio'
                  : playbackBlocked
                    ? 'Cliquer pour débloquer le son'
                    : 'Couper l’écoute audio'
              }
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-medium cursor-pointer ${
                playbackBlocked && !speakerMuted
                  ? 'bg-[#78350F] border-[#F59E0B] text-[#FDE68A]'
                  : !speakerMuted
                    ? 'bg-[#0C4A6E]/50 border-[#38BDF8]/60 text-[#E0F2FE]'
                    : 'bg-[#1E293B] border-[#334155] text-[#94A3B8]'
              }`}
            >
              {!speakerMuted ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{speakerMuted ? 'Muet' : 'Écoute'}</span>
            </button>

            <button
              type="button"
              onClick={() => setQuickVoiceOpen((prev) => !prev)}
              title="Envoyer un message vocal (note vocale)"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                quickVoiceOpen
                  ? 'bg-[#0284C7] border-[#7DD3FC] text-white'
                  : 'bg-[#0C4A6E]/65 hover:bg-[#0284C7] border-[#38BDF8]/60 text-[#E0F2FE]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 text-[#7DD3FC]" />
              <span>Note vocale</span>
            </button>

            {isTeacher && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setTeacherTab('qa');
                    setMobilePane('work');
                  }}
                  title="Élèves actuellement actifs sur l'écran du cours"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-semibold tabular-nums cursor-pointer ${
                    awayStudents.length > 0
                      ? 'bg-[#451A03]/85 border-[#F59E0B] text-[#FDE68A]'
                      : 'bg-[#064E3B]/55 border-[#10B981]/50 text-[#A7F3D0]'
                  }`}
                >
                  {awayStudents.length > 0 ? (
                    <MonitorOff className="w-3.5 h-3.5 text-[#FBBF24]" />
                  ) : (
                    <Monitor className="w-3.5 h-3.5 text-[#34D399]" />
                  )}
                  <span>
                    Écran {activeOnScreenCount}/{connectedStudents.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    sendWs({
                      type: 'class:trigger_presence_check',
                      roomCode: room.code,
                    })
                  }
                  title="Lancer un appel rapide (25s)"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                    activePresenceCheck
                      ? 'bg-[#D97706] border-[#FBBF24] text-white'
                      : 'bg-[#1E293B] hover:bg-[#293548] border-[#334155] text-[#FDE68A]'
                  }`}
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>Appel</span>
                </button>

                {raisedHands.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTeacherTab('qa');
                      setMobilePane('work');
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#451A03]/90 hover:bg-[#78350F]/90 border border-[#F59E0B] text-xs font-bold text-[#FDE68A] cursor-pointer"
                  >
                    <Hand className="w-3.5 h-3.5 text-[#FBBF24]" />
                    <span className="tabular-nums">{raisedHands.length}</span>
                  </button>
                )}
              </>
            )}

            {supportsRecording && canRecordHere && recordingState !== 'idle' && (
              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#450A0A]/90 border border-[#EF4444] text-xs">
                <span
                  className={`w-2 h-2 rounded-full ${
                    recordingState === 'recording' ? 'bg-[#EF4444] animate-pulse' : 'bg-[#FBBF24]'
                  }`}
                />
                <span className="font-mono font-bold text-[#FECACA] tabular-nums">
                  {recordingMode === 'video' ? 'REC' : 'AUD'} {formatClock(recElapsedSec)}
                </span>
                {recordingState === 'recording' ? (
                  <button
                    type="button"
                    onClick={pauseRecording}
                    title="Mettre en pause"
                    className="p-1 rounded hover:bg-[#7F1D1D] text-[#FDE68A] cursor-pointer"
                  >
                    <Pause className="w-3 h-3" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={resumeRecording}
                    title="Reprendre"
                    className="p-1 rounded hover:bg-[#7F1D1D] text-[#6EE7B7] cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={stopAndDownload}
                  title="Terminer et télécharger"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#059669] hover:bg-[#10B981] text-white text-[11px] font-bold cursor-pointer"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>Sauver</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* DESKTOP TOP BAR (>= lg): full toolbar */}
        <div className="hidden lg:flex w-full min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${
                isTeacher
                  ? 'bg-[#0C4A6E]/60 border-[#38BDF8]/50 text-[#E0F2FE]'
                  : 'bg-[#064E3B]/60 border-[#34D399]/50 text-[#D1FAE5]'
              }`}
            >
              {isTeacher ? (
                <GraduationCap className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Users className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate max-w-[200px]">
                {isTeacher
                  ? 'Professeur'
                  : myGroup
                    ? `${me?.name} · ${myGroup.name}`
                    : me?.name}
              </span>
            </span>

            <button
              type="button"
              onClick={() => handleCopy('code')}
              title="Copier le code de la classe"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0B1120] border border-[#334155] hover:border-[#38BDF8] font-mono text-xs font-bold text-[#38BDF8] cursor-pointer"
            >
              <span>{room.code}</span>
              {copiedType === 'code' ? (
                <Check className="w-3.5 h-3.5 text-[#34D399]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>

            {room.isOpen && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#064E3B]/50 border border-[#34D399]/50 text-[11px] font-semibold text-[#A7F3D0]">
                <Globe className="w-3 h-3" />
                Salon ouvert
              </span>
            )}

            {isTeacher && room.teacherPin && (
              <span
                title="Code PIN pour reprendre la classe en cas de fermeture accidentelle"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0B1120] border border-[#334155] font-mono text-[11px] text-[#FBBF24]"
              >
                <KeyRound className="w-3 h-3" />
                PIN : {room.teacherPin}
              </span>
            )}

            {isTeacher && (
              <button
                type="button"
                onClick={() => handleCopy('link')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs font-medium text-[#CBD5E1] cursor-pointer"
              >
                {copiedType === 'link' ? (
                  <Check className="w-3.5 h-3.5 text-[#34D399]" />
                ) : (
                  <Link2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                )}
                <span>{copiedType === 'link' ? 'Lien copié !' : 'Lien'}</span>
              </button>
            )}

            {room.plannedDurationMin && (
              <span
                title="Durée prévue du cours"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#4C1D95]/40 border border-[#A78BFA]/40 text-[11px] font-semibold text-[#DDD6FE]"
              >
                <Hourglass className="w-3 h-3" />
                <span>{formatCourseDuration(room.plannedDurationMin)}</span>
              </span>
            )}

            {isTeacher && (
              <button
                type="button"
                onClick={handleOpenScheduleEditor}
                title="Définir ou modifier l’heure de début et la durée prévue"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                  editingSchedule
                    ? 'bg-[#D97706] border-[#FBBF24] text-white'
                    : 'bg-[#1E293B] hover:bg-[#293548] border-[#334155] text-[#FDE68A]'
                }`}
              >
                <CalendarClock className="w-3.5 h-3.5" />
                <span>Horaire</span>
              </button>
            )}
          </div>

          {/* Live Chrono + Audio + Session Controls */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Synchronized Timer Pill */}
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-xs font-bold tabular-nums ${
                timerExpiredNotice || (room.timer.remainingSec === 0 && !room.timer.running)
                  ? 'bg-[#450A0A]/80 border-[#EF4444] text-[#FECACA]'
                  : timerUrgent
                    ? 'bg-[#450A0A]/80 border-[#F87171] text-[#FCA5A5] animate-pulse'
                    : timerWarn
                      ? 'bg-[#451A03]/80 border-[#F59E0B] text-[#FDE68A]'
                      : room.timer.running
                        ? 'bg-[#064E3B]/70 border-[#10B981] text-[#A7F3D0]'
                        : 'bg-[#0B1120] border-[#334155] text-[#CBD5E1]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{formatClock(displaySeconds)}</span>
            </div>

            {/* Live Audio Mic / Student Quick Raise Hand & Speaker */}
            {isTeacher ? (
              <button
                type="button"
                onClick={toggleMic}
                title="Activer/couper votre micro en direct"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                  micActive
                    ? 'bg-[#DC2626] border-[#F87171] text-white'
                    : 'bg-[#1E293B] hover:bg-[#293548] border-[#334155] text-[#E2E8F0]'
                }`}
              >
                {micActive ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                <span>{micActive ? 'Micro ON (En direct)' : 'Micro Formateur'}</span>
              </button>
            ) : me?.canSpeak || micActive ? (
              <button
                type="button"
                onClick={toggleMic}
                title="Activer ou couper votre micro"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                  micActive
                    ? 'bg-[#DC2626] border-[#F87171] text-white'
                    : 'bg-[#059669] hover:bg-[#10B981] border-[#34D399] text-white'
                }`}
              >
                {micActive ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                <span>{micActive ? 'Couper micro' : 'Activer micro'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleToggleRaiseHand}
                title={me?.handRaised ? 'Baisser ma main' : 'Lever la main pour demander la parole'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                  me?.handRaised
                    ? 'bg-[#78350F]/85 border-[#F59E0B] text-[#FDE68A]'
                    : 'bg-[#1E293B] hover:bg-[#293548] border-[#334155] text-[#E2E8F0]'
                }`}
              >
                <Hand className="w-3.5 h-3.5 text-[#FBBF24]" />
                <span>{me?.handRaised ? 'Main levée' : 'Lever la main'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (speakerMuted) {
                  setSpeakerMuted(false);
                  void unlockPlayback();
                } else if (playbackBlocked) {
                  void unlockPlayback();
                } else {
                  setSpeakerMuted(true);
                }
              }}
              title={
                speakerMuted
                  ? 'Activer l’écoute audio'
                  : playbackBlocked
                    ? 'Cliquer pour débloquer le son'
                    : 'Couper l’écoute audio'
              }
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-medium cursor-pointer ${
                playbackBlocked && !speakerMuted
                  ? 'bg-[#78350F] border-[#F59E0B] text-[#FDE68A]'
                  : !speakerMuted
                    ? 'bg-[#0C4A6E]/50 border-[#38BDF8]/60 text-[#E0F2FE]'
                    : 'bg-[#1E293B] border-[#334155] text-[#94A3B8]'
              }`}
            >
              {!speakerMuted ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => setQuickVoiceOpen((prev) => !prev)}
              title="Envoyer un message vocal (note vocale)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                quickVoiceOpen
                  ? 'bg-[#0284C7] border-[#7DD3FC] text-white'
                  : 'bg-[#0C4A6E]/65 hover:bg-[#0284C7] border-[#38BDF8]/60 text-[#E0F2FE]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 text-[#7DD3FC]" />
              <span>Note vocale</span>
            </button>

            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0B1120] border border-[#26334D] text-xs text-[#CBD5E1] font-mono tabular-nums">
              <Users className="w-3.5 h-3.5 text-[#38BDF8]" />
              {connectedStudents.length}/{students.length}
            </span>

            {/* Teacher: Attention & Appel rapide controls */}
            {isTeacher && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setTeacherTab('qa');
                    setMobilePane('work');
                  }}
                  title="Élèves actuellement actifs sur l'écran du cours"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-semibold tabular-nums cursor-pointer ${
                    awayStudents.length > 0
                      ? 'bg-[#451A03]/85 border-[#F59E0B] text-[#FDE68A]'
                      : 'bg-[#064E3B]/55 border-[#10B981]/50 text-[#A7F3D0]'
                  }`}
                >
                  {awayStudents.length > 0 ? (
                    <MonitorOff className="w-3.5 h-3.5 text-[#FBBF24]" />
                  ) : (
                    <Monitor className="w-3.5 h-3.5 text-[#34D399]" />
                  )}
                  <span>
                    Écran {activeOnScreenCount}/{connectedStudents.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    sendWs({
                      type: 'class:trigger_presence_check',
                      roomCode: room.code,
                    })
                  }
                  title="Lancer un appel rapide (25s) : chaque élève confirme sa présence en 1 clic"
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                    activePresenceCheck
                      ? 'bg-[#D97706] border-[#FBBF24] text-white'
                      : 'bg-[#1E293B] hover:bg-[#293548] border-[#334155] text-[#FDE68A]'
                  }`}
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>Appel rapide</span>
                </button>
              </div>
            )}

            {/* Local Browser Recording Controls (Video+Audio or Audio-only) */}
            {supportsRecording && canRecordHere && (
              <div className="flex items-center gap-1">
                {recordingState === 'idle' ? (
                  <>
                    {supportsVideoCapture ? (
                      <button
                        type="button"
                        onClick={() => void startRecording('video')}
                        title={
                          supportsDisplayCapture
                            ? 'Enregistrer le cours en vidéo (écran/onglet + voix de la classe) sur votre ordinateur'
                            : 'Enregistrer le cours en vidéo (tableau du cours + voix de la classe)'
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#334155] bg-[#1E293B] hover:bg-[#293548] hover:border-[#F87171] text-xs font-semibold text-[#F8FAFC] cursor-pointer"
                      >
                        <CircleDot className="w-3.5 h-3.5 text-[#EF4444]" />
                        <span>Enregistrer vidéo</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void startRecording('audio')}
                      title="Enregistrer uniquement l'audio du cours sur votre appareil"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#334155] bg-[#0B1120] hover:bg-[#1E293B] text-xs font-medium text-[#CBD5E1] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span className="hidden xl:inline">
                        {supportsVideoCapture ? 'Audio' : 'Enreg. audio'}
                      </span>
                    </button>
                  </>
                ) : (
                  <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#450A0A]/90 border border-[#EF4444] text-xs">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        recordingState === 'recording' ? 'bg-[#EF4444] animate-pulse' : 'bg-[#FBBF24]'
                      }`}
                    />
                    <span className="font-mono font-bold text-[#FECACA] tabular-nums">
                      {recordingMode === 'video' ? 'REC' : 'AUD'} {formatClock(recElapsedSec)}
                    </span>
                    {recordingState === 'recording' ? (
                      <button
                        type="button"
                        onClick={pauseRecording}
                        title="Mettre l'enregistrement en pause (pratique pour capturer un extrait)"
                        className="p-1 rounded hover:bg-[#7F1D1D] text-[#FDE68A] cursor-pointer"
                      >
                        <Pause className="w-3 h-3" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={resumeRecording}
                        title="Reprendre l'enregistrement"
                        className="p-1 rounded hover:bg-[#7F1D1D] text-[#6EE7B7] cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={stopAndDownload}
                      title="Terminer et télécharger le fichier sur votre appareil"
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#059669] hover:bg-[#10B981] text-white text-[11px] font-bold cursor-pointer"
                    >
                      <Square className="w-2.5 h-2.5 fill-current" />
                      <span>Télécharger</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Teacher Policy: allow/block student recording */}
            {isTeacher && (
              <button
                type="button"
                onClick={() =>
                  sendWs({
                    type: 'class:set_recording_policy',
                    roomCode: room.code,
                    allowStudentRecording: room.allowStudentRecording === false,
                  })
                }
                title={
                  room.allowStudentRecording === false
                    ? 'Les élèves ne peuvent pas enregistrer. Cliquer pour autoriser.'
                    : 'Les élèves peuvent enregistrer localement. Cliquer pour restreindre.'
                }
                className={`hidden xl:inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                  room.allowStudentRecording === false
                    ? 'bg-[#1E293B] border-[#475569] text-[#94A3B8]'
                    : 'bg-[#0C4A6E]/45 border-[#38BDF8]/50 text-[#BAE6FD]'
                }`}
              >
                <Download className="w-3 h-3" />
                <span>{room.allowStudentRecording === false ? 'Enreg. prof seul' : 'Enreg. élèves OK'}</span>
              </button>
            )}

            {isTeacher && onOpenTrainerProfiles && (
              <button
                type="button"
                onClick={() => onOpenTrainerProfiles({ mode: 'editor' })}
                title="Mon profil formateur et vidéos YouTube"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#4C1D95]/70 bg-[#2E1065]/50 hover:bg-[#4C1D95]/70 text-xs font-semibold text-[#DDD6FE] cursor-pointer"
              >
                <Youtube className="w-3.5 h-3.5 text-[#EF4444]" />
                <span>Profil</span>
              </button>
            )}

            {isTeacher && raisedHands.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setTeacherTab('qa');
                  setMobilePane('work');
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#451A03]/90 hover:bg-[#78350F]/90 border border-[#F59E0B] text-xs font-bold text-[#FDE68A] cursor-pointer"
              >
                <Hand className="w-3.5 h-3.5 text-[#FBBF24]" />
                <span className="tabular-nums">
                  {raisedHands.length} main{raisedHands.length > 1 ? 's' : ''} levée{raisedHands.length > 1 ? 's' : ''}
                </span>
              </button>
            )}

            {isTeacher && (
              <span
                title="Mémoire occupée par les photos de réponses"
                className="hidden 2xl:inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0B1120] border border-[#26334D] text-xs text-[#94A3B8] font-mono tabular-nums"
              >
                {room.totalPhotoCount} photo{room.totalPhotoCount > 1 ? 's' : ''} ·{' '}
                {formatBytesFr(room.totalPhotoBytes)}
              </span>
            )}

            <button
              type="button"
              onClick={toggleSound}
              aria-label={soundOn ? 'Couper les alertes sonores' : 'Activer les alertes sonores'}
              className={`p-1.5 rounded-lg border cursor-pointer ${
                soundOn
                  ? 'bg-[#0C4A6E]/40 border-[#0284C7]/60 text-[#38BDF8]'
                  : 'bg-[#1E293B] border-[#334155] text-[#94A3B8]'
              }`}
            >
              {soundOn ? <Sparkles className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>

            {isTeacher ? (
              <button
                type="button"
                onClick={() => setConfirmCloseClass(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DC2626]/70 bg-[#450A0A]/80 hover:bg-[#7F1D1D]/80 text-xs font-bold text-[#FECACA] cursor-pointer"
              >
                <Power className="w-3.5 h-3.5" />
                <span>Terminer la classe</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleLeaveView}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#334155] bg-[#1E293B] hover:bg-[#293548] text-xs font-medium text-[#CBD5E1] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Quitter</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Live Course Start Countdown Banner */}
      {room.scheduledStartAt && room.scheduledStartAt > nowMs && (
        <div className="rounded-xl bg-gradient-to-r from-[#451A03]/90 to-[#1E1B4B]/90 border border-[#F59E0B]/70 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
            <CalendarClock className="w-4 h-4 text-[#FBBF24] shrink-0" />
            <span className="font-bold text-[#FDE68A]">
              Prochain cours : « {room.title} »
            </span>
            <span className="text-[#CBD5E1]">
              · Début {formatCourseStartLabel(room.scheduledStartAt)}
            </span>
            {room.plannedDurationMin && (
              <span className="text-[#DDD6FE]">
                · Durée prévue : {formatCourseDuration(room.plannedDurationMin)}
              </span>
            )}
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-[#0B1120]/80 border border-[#F59E0B]/60">
            <span className="text-[11px] font-semibold text-[#FDE68A]">Début dans</span>
            <span className="font-mono text-base font-bold text-[#FBBF24] tabular-nums">
              {formatCountdownMs(room.scheduledStartAt - nowMs)}
            </span>
          </div>
        </div>
      )}

      {/* Teacher Inline Schedule Editor */}
      {isTeacher && editingSchedule && (
        <form
          onSubmit={handleSaveScheduleUpdate}
          className="rounded-xl bg-[#131C31] border border-[#F59E0B]/60 px-4 py-3 flex flex-col lg:flex-row lg:items-end justify-between gap-3 shrink-0"
        >
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <span className="text-xs font-semibold text-[#FDE68A] block">
                Heure de début (compte à rebours) :
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditScheduleMode('now')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                    editScheduleMode === 'now'
                      ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                      : 'bg-[#0B1120] border-[#334155] text-[#CBD5E1]'
                  }`}
                >
                  Démarré maintenant
                </button>
                {[10, 15, 30, 60].map((min) => (
                  <button
                    key={min}
                    type="button"
                    onClick={() => {
                      setEditScheduleMode('offset');
                      setEditScheduleOffsetMin(min);
                    }}
                    className={`px-2 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                      editScheduleMode === 'offset' && editScheduleOffsetMin === min
                        ? 'bg-[#D97706] border-[#FBBF24] text-white'
                        : 'bg-[#0B1120] border-[#334155] text-[#CBD5E1]'
                    }`}
                  >
                    +{min === 60 ? '1 h' : `${min}m`}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setEditScheduleMode('custom')}
                  className={`px-2 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                    editScheduleMode === 'custom'
                      ? 'bg-[#D97706] border-[#FBBF24] text-white'
                      : 'bg-[#0B1120] border-[#334155] text-[#CBD5E1]'
                  }`}
                >
                  Heure précise
                </button>
              </div>
            </div>

            {editScheduleMode === 'custom' && (
              <input
                type="datetime-local"
                value={editScheduleCustomValue}
                min={toDateTimeLocalValue(nowMs)}
                onChange={(e) => setEditScheduleCustomValue(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[#0B1120] border border-[#334155] font-mono text-xs text-[#F8FAFC] [color-scheme:dark]"
              />
            )}

            <div className="space-y-1">
              <span className="text-xs font-semibold text-[#DDD6FE] block">
                Durée prévue :
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditDurationMin(null);
                    setEditDurationInput('');
                  }}
                  className={`px-2 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                    editDurationMin === null
                      ? 'bg-[#4C1D95] border-[#A78BFA] text-white'
                      : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                  }`}
                >
                  Libre
                </button>
                {[30, 45, 60, 90].map((min) => (
                  <button
                    key={min}
                    type="button"
                    onClick={() => {
                      setEditDurationMin(min);
                      setEditDurationInput(String(min));
                    }}
                    className={`px-2 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                      editDurationMin === min
                        ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                        : 'bg-[#0B1120] border-[#334155] text-[#CBD5E1]'
                    }`}
                  >
                    {formatCourseDuration(min)}
                  </button>
                ))}
                <input
                  type="number"
                  min={5}
                  max={360}
                  value={editDurationInput}
                  onChange={(e) => {
                    setEditDurationInput(e.target.value);
                    const val = Number(e.target.value);
                    setEditDurationMin(
                      Number.isFinite(val) && val >= 5 && val <= 360 ? Math.round(val) : null
                    );
                  }}
                  placeholder="min"
                  aria-label="Durée prévue en minutes"
                  className="w-14 px-2 py-1 rounded-lg bg-[#0B1120] border border-[#334155] font-mono text-xs text-center text-[#F8FAFC]"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setEditingSchedule(false)}
              className="px-3 py-1.5 rounded-lg bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-[#059669] hover:bg-[#10B981] text-xs font-bold text-white cursor-pointer"
            >
              Enregistrer
            </button>
          </div>
        </form>
      )}

      {/* Quick Voice Note Strip (accessible from top bar for both Teacher & Students) */}
      {quickVoiceOpen && (
        <div className="rounded-xl bg-[#0F172A] border border-[#38BDF8]/70 px-3.5 py-2.5 space-y-2 shrink-0 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-display font-bold text-[#7DD3FC] flex items-center gap-1.5">
                <Mic className="w-3.5 h-3.5" />
                Envoyer un message vocal
              </span>
              {isTeacher ? (
                <>
                  <button
                    type="button"
                    onClick={() => setTeacherReplyVisibility('public')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      teacherReplyVisibility === 'public'
                        ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                        : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    Toute la classe
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeacherReplyVisibility('private')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      teacherReplyVisibility === 'private'
                        ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                        : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                    }`}
                  >
                    <Lock className="w-3 h-3" />
                    1 élève (privé)
                  </button>
                  {teacherReplyVisibility === 'private' && (
                    <select
                      value={teacherReplyTargetId}
                      onChange={(e) => setTeacherReplyTargetId(e.target.value)}
                      aria-label="Élève destinataire de la note vocale"
                      className="px-2 py-0.5 rounded-lg bg-[#0B1120] border border-[#334155] text-xs text-[#F8FAFC] outline-none"
                    >
                      <option value="">Choisir un élève…</option>
                      {students.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setStudentMsgVisibility('private')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      studentMsgVisibility === 'private'
                        ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                        : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                    }`}
                  >
                    <Lock className="w-3 h-3" />
                    Au prof (privé)
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudentMsgVisibility('public')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      studentMsgVisibility === 'public'
                        ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                        : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    Public (classe)
                  </button>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setQuickVoiceOpen(false)}
              aria-label="Fermer l’envoi vocal"
              className="p-1 rounded-lg bg-[#1E293B] hover:bg-[#334155] text-[#CBD5E1] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <VoiceNoteControls
            buttonLabel="Démarrer le message vocal"
            onSendVoiceNote={(audioData, dur) => {
              const ok = isTeacher
                ? handleSendTeacherVoiceNote(audioData, dur)
                : handleSendStudentVoiceNote(audioData, dur);
              if (ok) {
                setQuickVoiceOpen(false);
                if (isTeacher) {
                  setTeacherTab('qa');
                }
                setMobilePane('work');
              }
              return ok;
            }}
          />
        </div>
      )}

      {/* Confirm Close Classroom Banner (Teacher) */}
      {confirmCloseClass && (
        <div className="rounded-xl bg-[#450A0A]/90 border border-[#EF4444] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-xs sm:text-sm font-semibold text-[#FECACA]">
            Clôturer définitivement la classe {room.code} pour tous les élèves ? (Fermer l’onglet garde la classe ouverte.)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmCloseClass(false)}
              className="px-3 py-1 rounded-lg bg-[#1E293B] text-xs font-semibold text-[#E2E8F0] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={handleCloseClass}
              className="px-3 py-1 rounded-lg bg-[#DC2626] hover:bg-[#EF4444] text-xs font-bold text-white cursor-pointer"
            >
              Oui, terminer la classe
            </button>
          </div>
        </div>
      )}

      {/* Teacher Chrono Controls + Live Speakers Strip */}
      {(isTeacher ||
        activeAudioSpeakers.length > 0 ||
        timerExpiredNotice ||
        micError ||
        playbackBlocked) && (
        <div className="rounded-xl bg-[#131C31] border border-[#26334D] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
          {isTeacher ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-[#94A3B8] mr-1">Chrono :</span>
              {[1, 2, 3, 5, 10].map((min) => (
                <button
                  key={min}
                  type="button"
                  onClick={() => {
                    setCustomMinutes(String(min));
                    sendWs({
                      type: 'class:timer',
                      roomCode: room.code,
                      action: 'start',
                      durationSec: min * 60,
                    });
                  }}
                  className="px-2 py-0.5 rounded-md bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-[11px] font-mono text-[#CBD5E1] cursor-pointer"
                >
                  {min}m
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={60}
                value={customMinutes}
                onChange={(e) => setCustomMinutes(e.target.value)}
                aria-label="Durée en minutes"
                className="w-12 px-1.5 py-0.5 rounded-md bg-[#0B1120] border border-[#334155] font-mono text-xs text-center text-[#F8FAFC]"
              />
              {room.timer.running ? (
                <button
                  type="button"
                  onClick={() =>
                    sendWs({ type: 'class:timer', roomCode: room.code, action: 'pause' })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#B45309] hover:bg-[#D97706] text-white text-xs font-bold cursor-pointer"
                >
                  <Pause className="w-3 h-3" />
                  Pause
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const mins = Math.max(1, Math.min(60, Number(customMinutes) || 3));
                    sendWs({
                      type: 'class:timer',
                      roomCode: room.code,
                      action: 'start',
                      durationSec:
                        room.timer.remainingSec > 0 &&
                        room.timer.remainingSec < room.timer.durationSec
                          ? undefined
                          : mins * 60,
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#059669] hover:bg-[#10B981] text-white text-xs font-bold cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  Démarrer
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const mins = Math.max(1, Math.min(60, Number(customMinutes) || 3));
                  sendWs({
                    type: 'class:timer',
                    roomCode: room.code,
                    action: 'reset',
                    durationSec: mins * 60,
                  });
                }}
                title="Réinitialiser le chrono"
                className="p-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-[#CBD5E1] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="text-xs text-[#CBD5E1]">
              {timerExpiredNotice ? (
                <span className="font-bold text-[#F87171]">⏰ Temps écoulé ! Envoie ta photo.</span>
              ) : (
                <span>
                  {room.timer.running ? 'Chrono en cours…' : 'En attente du chrono'}
                </span>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {activeAudioSpeakers.map((sp) => {
              const isSelf = sp.id === participantId;
              const isReceiving = isSelf || receivingAudioPeerIds.includes(sp.id);
              const isTalkingNow = !isSelf && speakingPeerIds.includes(sp.id);
              return (
                <span
                  key={sp.id}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border font-semibold ${
                    isTalkingNow
                      ? 'bg-[#065F46]/90 border-[#34D399] text-white'
                      : isReceiving
                        ? 'bg-[#064E3B]/70 border-[#10B981]/60 text-[#A7F3D0]'
                        : 'bg-[#451A03]/70 border-[#F59E0B]/60 text-[#FDE68A]'
                  }`}
                >
                  <Mic className={`w-3 h-3 ${isTalkingNow ? 'animate-pulse text-[#6EE7B7]' : ''}`} />
                  <span>
                    {sp.name} {isSelf ? '(toi)' : isTalkingNow ? 'parle' : isReceiving ? 'connecté' : 'connexion…'}
                  </span>
                </span>
              );
            })}
            {(activeAudioSpeakers.some((sp) => sp.id !== participantId) || micActive) && (() => {
              const remoteSpeakers = activeAudioSpeakers.filter((sp) => sp.id !== participantId);
              const receivedRemoteCount = remoteSpeakers.filter((sp) =>
                receivingAudioPeerIds.includes(sp.id)
              ).length;
              return (
                <button
                  type="button"
                  onClick={resetAudioPeers}
                  title="Relancer la connexion audio si tu n'entends pas un participant"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#1E293B] hover:bg-[#334155] border border-[#334155] text-[11px] font-medium text-[#CBD5E1] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3 text-[#38BDF8]" />
                  <span>
                    {remoteSpeakers.length > 0
                      ? `Audio ${receivedRemoteCount}/${remoteSpeakers.length}`
                      : connectedPeerIds.length > 0
                        ? `Audio OK (${connectedPeerIds.length})`
                        : 'Relancer audio'}
                  </span>
                </button>
              );
            })()}
          </div>
        </div>
      )}

      {/* Prominent Mobile/Safari Audio Autoplay Unlock & Mic Error Alert */}
      {playbackBlocked && !speakerMuted && (
        <button
          type="button"
          onClick={() => void unlockPlayback()}
          className="w-full rounded-xl bg-[#D97706] hover:bg-[#F59E0B] border border-[#FCD34D] px-4 py-2.5 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-lg shrink-0 cursor-pointer"
        >
          <Volume2 className="w-4 h-4 shrink-0" />
          <span>Son bloqué par cet appareil · Toucher ici pour entendre la classe</span>
        </button>
      )}

      {micError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#450A0A]/90 border border-[#EF4444]/70 text-[#FECACA] text-xs sm:text-sm shrink-0"
        >
          <span className="flex items-center gap-2">
            <MicOff className="w-4 h-4 shrink-0 text-[#F87171]" />
            <span>{micError}</span>
          </span>
          <button
            type="button"
            onClick={() => setMicError(null)}
            aria-label="Fermer l’alerte micro"
            className="p-0.5 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Active Appel Rapide (Presence Check) Banner */}
      {activePresenceCheck && (
        isTeacher ? (
          <div className="rounded-xl bg-gradient-to-r from-[#451A03]/90 to-[#1E1B4B]/90 border border-[#F59E0B] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-bold text-[#FDE68A]">
                <BellRing className="w-4 h-4 text-[#FBBF24] shrink-0" />
                <span>
                  Appel rapide en cours ·{' '}
                  {
                    connectedStudents.filter((s) =>
                      activePresenceCheck.confirmedIds.includes(s.id)
                    ).length
                  }
                  /{connectedStudents.length} confirmé
                  {connectedStudents.length > 1 ? 's' : ''}
                </span>
                <span className="font-mono text-xs px-2 py-0.5 rounded bg-[#0B1120]/80 border border-[#F59E0B]/50 tabular-nums">
                  {presenceCheckLeftSec > 0 ? `${presenceCheckLeftSec}s` : 'Terminé'}
                </span>
              </div>
              {(() => {
                const pending = connectedStudents.filter(
                  (s) => !activePresenceCheck.confirmedIds.includes(s.id)
                );
                return pending.length > 0 ? (
                  <div className="text-[11px] text-[#CBD5E1] truncate">
                    En attente : {pending.map((s) => s.name).join(', ')}
                  </div>
                ) : (
                  <div className="text-[11px] font-semibold text-[#6EE7B7]">
                    Tous les élèves connectés ont confirmé leur présence !
                  </div>
                );
              })()}
            </div>
            <button
              type="button"
              onClick={() =>
                sendWs({
                  type: 'class:dismiss_presence_check',
                  roomCode: room.code,
                })
              }
              className="px-3 py-1 rounded-lg bg-[#1E293B] hover:bg-[#334155] border border-[#334155] text-xs font-semibold text-[#E2E8F0] cursor-pointer shrink-0"
            >
              Fermer l&apos;appel
            </button>
          </div>
        ) : (
          <div
            className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0 ${
              iConfirmedPresence
                ? 'bg-[#064E3B]/80 border-[#10B981] text-[#A7F3D0]'
                : 'bg-[#451A03]/95 border-[#F59E0B] text-[#FEF3C7]'
            }`}
          >
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold">
              {iConfirmedPresence ? (
                <>
                  <UserCheck className="w-4 h-4 text-[#34D399] shrink-0" />
                  <span>Présence confirmée pour cet appel !</span>
                </>
              ) : (
                <>
                  <BellRing className="w-4 h-4 text-[#FBBF24] animate-bounce shrink-0" />
                  <span>
                    Appel du formateur · Confirme que tu es bien sur le cours (
                    {presenceCheckLeftSec}s)
                  </span>
                </>
              )}
            </div>
            {!iConfirmedPresence && (
              <button
                type="button"
                onClick={() =>
                  sendWs({
                    type: 'class:confirm_presence_check',
                    roomCode: room.code,
                    checkId: activePresenceCheck.id,
                  })
                }
                className="px-4 py-1.5 rounded-xl bg-[#059669] hover:bg-[#10B981] text-white text-xs sm:text-sm font-bold cursor-pointer shadow-md shrink-0"
              >
                Je suis là !
              </button>
            )}
          </div>
        )
      )}

      {/* Teacher Alert Strip when students switch away from the course screen */}
      {isTeacher && awayStudents.length > 0 && !activePresenceCheck && (
        <div className="rounded-xl bg-[#451A03]/70 border border-[#F59E0B]/60 px-3.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#FDE68A] shrink-0">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <MonitorOff className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" />
            <span>
              Hors écran ({awayStudents.length}) :{' '}
              {awayStudents
                .map((s) => {
                  const awaySec = s.screenChangedAt
                    ? Math.max(1, Math.floor((nowMs - s.screenChangedAt) / 1000))
                    : 0;
                  return `${s.name} (${awaySec}s)`;
                })
                .join(', ')}
            </span>
          </span>
          <button
            type="button"
            onClick={() => {
              setTeacherTab('qa');
              setMobilePane('work');
            }}
            className="text-[11px] font-bold text-[#38BDF8] hover:underline cursor-pointer"
          >
            Voir détails
          </button>
        </div>
      )}

      {/* Local Recording Feedback / Download Banner */}
      {(recordError || lastDownloadedFile) && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl border text-xs sm:text-sm shrink-0 ${
            recordError
              ? 'bg-[#450A0A]/90 border-[#EF4444]/70 text-[#FECACA]'
              : 'bg-[#064E3B]/85 border-[#10B981]/70 text-[#A7F3D0]'
          }`}
        >
          <span className="flex items-center gap-2 truncate">
            <Download className="w-4 h-4 shrink-0" />
            <span className="truncate">
              {recordError
                ? recordError
                : `Enregistrement téléchargé : ${lastDownloadedFile}`}
            </span>
          </span>
          <button
            type="button"
            onClick={clearRecordNotice}
            aria-label="Fermer la notification d'enregistrement"
            className="p-0.5 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Error & Toast feedback */}
      {errorBanner && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#450A0A]/85 border border-[#DC2626]/60 text-[#FECACA] text-xs sm:text-sm shrink-0"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#F87171]" />
            {errorBanner}
          </span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="p-0.5 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            role="status"
            className={`px-3.5 py-1.5 rounded-xl border text-xs sm:text-sm font-semibold shrink-0 text-center ${
              toast.tone === 'danger'
                ? 'bg-[#450A0A]/90 border-[#EF4444]/70 text-[#FECACA]'
                : toast.tone === 'success'
                  ? 'bg-[#064E3B]/90 border-[#10B981]/70 text-[#A7F3D0]'
                  : 'bg-[#0C4A6E]/90 border-[#38BDF8]/70 text-[#E0F2FE]'
            }`}
          >
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Teacher Live Speech & Raised Hands Banner (collapsible & scrollable so board stays visible on phones) */}
      {isTeacher && floorQueueStudents.length > 0 && (
        <div className="rounded-xl bg-[#131C31] border border-[#F59E0B]/60 px-3 py-2 space-y-2 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setFloorQueueCollapsed((p) => !p)}
              className="text-xs font-bold text-[#FDE68A] flex items-center gap-1.5 cursor-pointer"
            >
              <Hand className="w-4 h-4 text-[#FBBF24]" />
              <span>Demandes de parole &amp; micros ({floorQueueStudents.length})</span>
              <span className="text-[11px] font-medium text-[#94A3B8] underline ml-1">
                {floorQueueCollapsed ? 'Afficher' : 'Réduire'}
              </span>
            </button>
            <div className="flex flex-wrap items-center gap-3">
              {students.some((s) => s.connected && !s.canSpeak) && (
                <button
                  type="button"
                  onClick={() => handleSetAllStudentMics(true)}
                  className="text-[11px] font-semibold text-[#6EE7B7] hover:underline cursor-pointer"
                >
                  Autoriser tous les micros
                </button>
              )}
              {students.some((s) => s.canSpeak) && (
                <button
                  type="button"
                  onClick={() => handleSetAllStudentMics(false)}
                  className="text-[11px] font-semibold text-[#FCA5A5] hover:underline cursor-pointer"
                >
                  Couper tous les micros
                </button>
              )}
            </div>
          </div>

          {!floorQueueCollapsed && (
            <div className="flex flex-wrap gap-1.5 max-h-32 sm:max-h-40 overflow-y-auto pr-0.5">
              {floorQueueStudents.map((st) => {
                const stGroup = st.groupId ? groupById.get(st.groupId) : undefined;
                const statusLabel = st.micActive
                  ? 'En direct'
                  : st.canSpeak
                    ? 'Autorisé'
                    : 'Main levée';
                return (
                  <div
                    key={st.id}
                    className="rounded-lg bg-[#0B1120] border border-[#26334D] px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 flex-1 min-w-[210px]"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-[#F8FAFC]">
                        <span className="truncate max-w-[120px]">{st.name}</span>
                        {stGroup && (
                          <span className="text-[11px] font-medium text-[#94A3B8]">
                            · {stGroup.name}
                          </span>
                        )}
                        <span className="text-[#475569]">·</span>
                        <span
                          className={`text-[11px] font-semibold ${
                            st.micActive
                              ? 'text-[#34D399]'
                              : st.canSpeak
                                ? 'text-[#38BDF8]'
                                : 'text-[#FBBF24]'
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </div>
                      {st.handQuestion && (
                        <div className="text-[11px] text-[#CBD5E1] truncate max-w-[220px]">
                          « {st.handQuestion} »
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!st.canSpeak ? (
                        <button
                          type="button"
                          onClick={() => handleSetStudentMic(st.id, true, false)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#059669] hover:bg-[#10B981] text-white text-[11px] font-bold cursor-pointer"
                        >
                          <Mic className="w-3 h-3" />
                          <span>Micro</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSetStudentMic(st.id, false, st.handRaised)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#DC2626] hover:bg-[#EF4444] text-white text-[11px] font-bold cursor-pointer"
                        >
                          <MicOff className="w-3 h-3" />
                          <span>Couper</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handlePrepareReply(st, 'private')}
                        title="Répondre en privé"
                        className="p-1.5 rounded-md bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-[#38BDF8] cursor-pointer"
                      >
                        <MessageSquare className="w-3 h-3" />
                      </button>
                      {st.handRaised && (
                        <button
                          type="button"
                          onClick={() =>
                            sendWs({
                              type: 'class:lower_hand',
                              roomCode: room.code,
                              studentId: st.id,
                            })
                          }
                          title="Baisser la main"
                          aria-label={`Baisser la main de ${st.name}`}
                          className="p-1 rounded-md bg-[#1E293B] hover:bg-[#334155] text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Mobile Pane Switcher */}
      <div className="lg:hidden grid grid-cols-2 gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => setMobilePane('board')}
          className={`py-2 px-3 rounded-xl border text-xs font-bold cursor-pointer ${
            mobilePane === 'board'
              ? 'bg-[#0284C7] border-[#38BDF8] text-white'
              : 'bg-[#131C31] border-[#26334D] text-[#94A3B8]'
          }`}
        >
          {isTeacher
            ? 'Tableaux & QCM'
            : studentVisibleQuizzes.length > 0
              ? `QCM (${studentVisibleQuizzes.length}) & Tableau`
              : 'Tableau & Ma photo'}
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('work')}
          className={`py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
            mobilePane === 'work'
              ? 'bg-[#059669] border-[#34D399] text-white'
              : 'bg-[#131C31] border-[#26334D] text-[#94A3B8]'
          }`}
        >
          <span>
            {isTeacher
              ? `Copies (${room.submissions.length}) · QCM (${allTeacherQuizzes.length})`
              : `Messages (${room.messages.length})`}
          </span>
        </button>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="flex-1 lg:min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* LEFT COLUMN: BOARD EXERCISE(S) + (FOR STUDENT) PAPER PHOTO UPLOAD & GRADE */}
        <section
          className={`${
            mobilePane === 'board' ? 'flex' : 'hidden lg:flex'
          } lg:col-span-6 flex-col lg:min-h-0 gap-2.5 lg:overflow-y-auto lg:pr-0.5`}
        >
          {/* Student Direct Speech & Raise Hand Bar directly on the Board (compact on mobile so board is immediately visible) */}
          {!isTeacher && (
            <div
              className={`rounded-2xl border px-3 py-2.5 space-y-2 shrink-0 ${
                me?.canSpeak
                  ? 'bg-[#064E3B]/45 border-[#34D399]'
                  : me?.handRaised
                    ? 'bg-[#451A03]/45 border-[#F59E0B]'
                    : 'bg-[#131C31] border-[#26334D]'
              }`}
            >
              {me?.canSpeak ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#A7F3D0] flex items-center gap-1.5">
                    <Mic className="w-4 h-4 text-[#34D399] shrink-0" />
                    <span>
                      {micActive
                        ? 'Micro ouvert — tu parles en direct'
                        : 'Parole accordée par le formateur !'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={toggleMic}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white cursor-pointer ${
                        micActive
                          ? 'bg-[#DC2626] hover:bg-[#EF4444]'
                          : 'bg-[#059669] hover:bg-[#10B981]'
                      }`}
                    >
                      {micActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      <span>{micActive ? 'Couper micro' : 'Activer micro'}</span>
                    </button>
                    {me.handRaised && (
                      <button
                        type="button"
                        onClick={handleToggleRaiseHand}
                        className="px-2.5 py-1.5 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#E2E8F0] cursor-pointer"
                      >
                        Baisser main
                      </button>
                    )}
                  </div>
                </div>
              ) : me?.handRaised ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#FDE68A] flex items-center gap-1.5">
                      <Hand className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" />
                      <span>Main levée · Formateur prévenu</span>
                    </div>
                    {me.handQuestion && (
                      <p className="text-[11px] text-[#FDE68A]/85 truncate">
                        « {me.handQuestion} »
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleRaiseHand}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#78350F] hover:bg-[#92400E] border border-[#F59E0B] text-xs font-bold text-[#FEF3C7] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Hand className="w-3.5 h-3.5" />
                    <span>Baisser ma main</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setHandQuestionOpen((p) => !p)}
                      className="text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span>{handQuestionOpen ? 'Masquer motif' : 'Motif écrit (optionnel)'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleRaiseHand}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#D97706] hover:bg-[#F59E0B] text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Hand className="w-3.5 h-3.5" />
                      <span>Lever la main</span>
                    </button>
                  </div>
                  {handQuestionOpen && (
                    <input
                      type="text"
                      maxLength={220}
                      autoFocus
                      value={handQuestionInput}
                      onChange={(e) => setHandQuestionInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleToggleRaiseHand();
                        }
                      }}
                      placeholder="Question courte pour le formateur…"
                      className="w-full px-3 py-1.5 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#FBBF24] outline-none text-xs text-[#F8FAFC] placeholder:text-[#64748B]"
                    />
                  )}
                </div>
              )}

              <div className="pt-1.5 border-t border-[#26334D]/80 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#94A3B8]">
                  Envoyer une question en message vocal (au prof) :
                </span>
                <VoiceNoteControls
                  compact
                  buttonLabel="Message vocal"
                  onSendVoiceNote={(audioData, dur) =>
                    handleSendStudentVoiceNote(audioData, dur, 'private')
                  }
                />
              </div>
            </div>
          )}

          {/* Student Interactive Clickable Quizzes (QCM, Vrai/Faux, Choix multiples, Compléter par clic) */}
          {!isTeacher && studentVisibleQuizzes.length > 0 && (
            <StudentQuizPanel
              quizzes={studentVisibleQuizzes}
              myAttempts={room.quizAttempts || []}
              onSubmitQuiz={(quizId, answers) => {
                const ok = sendWs({
                  type: 'class:submit_quiz',
                  roomCode: room.code,
                  quizId,
                  answers,
                });
                if (ok) {
                  showToast('Tes réponses au QCM ont été envoyées !', 'success');
                }
              }}
            />
          )}

          {/* Student Private Personalized Board (if assigned) */}
          {!isTeacher && room.privateExercise && (
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="rounded-2xl bg-[#2E1065]/40 border-2 border-[#8B5CF6] p-4 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#DDD6FE]">
                  <Lock className="w-3.5 h-3.5 text-[#A78BFA]" />
                  Ton tableau privé · Exercice individuel
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setZoomImage({
                      src: room.privateExercise!.imageData,
                      caption: room.privateExercise!.title,
                    })
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0B1120] border border-[#7C3AED] text-xs text-[#EDE9FE] cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                  Agrandir
                </button>
              </div>
              <div className="text-xs sm:text-sm font-bold text-white">
                {room.privateExercise.title}
              </div>
              <button
                type="button"
                onClick={() =>
                  setZoomImage({
                    src: room.privateExercise!.imageData,
                    caption: room.privateExercise!.title,
                  })
                }
                className="w-full rounded-xl overflow-hidden bg-[#0B1120] border border-[#7C3AED]/60 cursor-zoom-in flex items-center justify-center max-h-64"
              >
                <img
                  src={room.privateExercise.imageData}
                  alt={room.privateExercise.title}
                  className="max-h-64 w-full object-contain"
                />
              </button>
            </motion.div>
          )}

          {/* Student Sub-group Adapted Board (full card only when a group exercise is active; compact 1-line strip otherwise so public board stays visible on mobile) */}
          {!isTeacher && myGroup && room.groupExercise && (
            <motion.div
              initial={{ scale: 0.97, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className={`rounded-2xl border-2 p-4 space-y-2.5 ${GROUP_COLOR_STYLES[myGroup.color].surface} ${GROUP_COLOR_STYLES[myGroup.color].border}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-bold ${GROUP_COLOR_STYLES[myGroup.color].text}`}
                >
                  <Layers className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Sous-groupe : {myGroup.name}
                    {myGroup.levelLabel ? ` · ${myGroup.levelLabel}` : ''}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setZoomImage({
                      src: room.groupExercise!.imageData,
                      caption: `${myGroup.name} · ${room.groupExercise!.title}`,
                    })
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0B1120] border border-[#334155] text-xs text-[#F8FAFC] cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                  Agrandir
                </button>
              </div>

              <div className="text-xs sm:text-sm font-bold text-white">
                {room.groupExercise.title}
              </div>
              <button
                type="button"
                onClick={() =>
                  setZoomImage({
                    src: room.groupExercise!.imageData,
                    caption: `${myGroup.name} · ${room.groupExercise!.title}`,
                  })
                }
                className="w-full rounded-xl overflow-hidden bg-[#0B1120] border border-[#334155] cursor-zoom-in flex items-center justify-center max-h-64"
              >
                <img
                  src={room.groupExercise.imageData}
                  alt={room.groupExercise.title}
                  className="max-h-64 w-full object-contain"
                />
              </button>
            </motion.div>
          )}

          {!isTeacher && myGroup && !room.groupExercise && (
            <div
              className={`rounded-xl border px-3 py-1.5 flex items-center justify-between gap-2 text-xs shrink-0 ${GROUP_COLOR_STYLES[myGroup.color].surface} ${GROUP_COLOR_STYLES[myGroup.color].border}`}
            >
              <span className={`inline-flex items-center gap-1.5 font-semibold ${GROUP_COLOR_STYLES[myGroup.color].text}`}>
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {myGroup.name}
                  {myGroup.levelLabel ? ` · ${myGroup.levelLabel}` : ''}
                </span>
              </span>
              <span className="text-[11px] text-[#CBD5E1] truncate">Tableau général actif</span>
            </div>
          )}

          {/* Main Public Board Card (Teacher & students can swipe left or tap Brouillon for a private scratchpad) */}
          <div
            onTouchStart={(e) => {
              if (teacherBoardView !== 'board') return;
              const t = e.touches[0];
              if (t) boardSwipeRef.current = { x: t.clientX, y: t.clientY };
            }}
            onTouchEnd={(e) => {
              if (teacherBoardView !== 'board') return;
              const start = boardSwipeRef.current;
              boardSwipeRef.current = null;
              const t = e.changedTouches[0];
              if (!start || !t) return;
              const dx = t.clientX - start.x;
              const dy = t.clientY - start.y;
              if (dx < -55 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                setTeacherBoardView('draft');
              }
            }}
            onMouseDown={(e) => {
              if (teacherBoardView !== 'board' || e.button !== 0) return;
              boardSwipeRef.current = { x: e.clientX, y: e.clientY };
            }}
            onMouseUp={(e) => {
              if (teacherBoardView !== 'board') return;
              const start = boardSwipeRef.current;
              boardSwipeRef.current = null;
              if (!start) return;
              const dx = e.clientX - start.x;
              const dy = e.clientY - start.y;
              if (dx < -80 && Math.abs(dx) > Math.abs(dy) * 1.5) {
                setTeacherBoardView('draft');
              }
            }}
            className="rounded-2xl bg-[#131C31] border border-[#26334D] p-3.5 sm:p-4 flex flex-col gap-3 overflow-hidden"
          >
            {teacherBoardView === 'draft' ? (
              <motion.div
                key="draft-panel"
                initial={{ opacity: 0, x: 40 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.2 }}
              >
                <TeacherDraftPad
                  roomCode={room.code}
                  role={isTeacher ? 'teacher' : 'student'}
                  participantId={participantId}
                  canPublishToClass={isTeacher || Boolean(studentDisplayExercise)}
                  onPublishToBoard={(imgData, defTitle) => {
                    if (isTeacher) {
                      publishBoardImage(imgData, defTitle);
                    } else {
                      submitAnswerImage(imgData);
                    }
                  }}
                  onBackToBoard={() => setTeacherBoardView('board')}
                />
              </motion.div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="text-sm sm:text-base font-display font-bold text-[#F8FAFC] truncate">
                      Tableau de la classe · Exercice
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTeacherBoardView('draft')}
                      title="Glisser le tableau vers la gauche ou cliquer pour ouvrir votre brouillon"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#451A03]/70 hover:bg-[#78350F]/80 border border-[#F59E0B]/60 text-xs font-bold text-[#FDE68A] cursor-pointer"
                    >
                      <PenTool className="w-3.5 h-3.5 text-[#FBBF24]" />
                      <span>Brouillon</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                    {isTeacher && room.exercise && (
                      <button
                        type="button"
                        onClick={() =>
                          sendWs({
                            type: 'class:clear_exercise',
                            roomCode: room.code,
                            visibility: 'public',
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs font-medium text-[#CBD5E1] cursor-pointer"
                      >
                        <Eraser className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Effacer le tableau</span>
                        <span className="sm:hidden">Effacer</span>
                      </button>
                    )}
                  </div>
                </div>

                {room.exercise ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs text-[#38BDF8] font-semibold">
                      <span className="truncate">{room.exercise.title}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setZoomImage({
                            src: room.exercise!.imageData,
                            caption: room.exercise!.title,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0B1120] border border-[#334155] hover:border-[#38BDF8] text-[#CBD5E1] cursor-pointer shrink-0"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                        Agrandir
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setZoomImage({
                          src: room.exercise!.imageData,
                          caption: room.exercise!.title,
                        })
                      }
                      className="w-full rounded-xl overflow-hidden bg-[#0B1120] border border-[#26334D] hover:border-[#38BDF8]/70 transition-colors cursor-zoom-in flex items-center justify-center max-h-72 sm:max-h-80"
                    >
                      <img
                        src={room.exercise.imageData}
                        alt={room.exercise.title}
                        className="max-h-72 sm:max-h-80 w-full object-contain"
                      />
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-[#334155] bg-[#0B1120]/60 p-5 sm:p-6 text-center text-xs sm:text-sm text-[#94A3B8] space-y-1">
                    <p>
                      {isTeacher
                        ? 'Aucun exercice affiché au tableau public. Choisis un cliché, rogne/annote si besoin et publie !'
                        : room.privateExercise
                          ? 'Le tableau public est vide, consulte ton tableau privé ci-dessus.'
                          : `En attente de l’exercice au tableau de ${room.teacherName}…`}
                    </p>
                    <p className="text-[11px] text-[#FDE68A]/80">
                      Astuce : glisse ce tableau vers la gauche pour écrire sur ton brouillon privé.
                    </p>
                  </div>
                )}
              </>
            )}

            {/* Teacher Board Publisher Controls (Public, Sub-group OR Private student board) */}
            {isTeacher && teacherBoardView === 'board' && (
              <div className="pt-2 border-t border-[#26334D] space-y-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBoardTargetVisibility('public')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                      boardTargetVisibility === 'public'
                        ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                        : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Toute la classe
                  </button>
                  <button
                    type="button"
                    onClick={() => setBoardTargetVisibility('group')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                      boardTargetVisibility === 'group'
                        ? 'bg-[#059669] border-[#34D399] text-white'
                        : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Sous-groupe ({groups.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBoardTargetVisibility('private')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                      boardTargetVisibility === 'private'
                        ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                        : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    1 élève (privé)
                  </button>

                  {boardTargetVisibility === 'group' && (
                    groups.length > 0 ? (
                      <select
                        value={boardTargetGroupId}
                        onChange={(e) => setBoardTargetGroupId(e.target.value)}
                        aria-label="Sous-groupe destinataire"
                        className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg bg-[#0B1120] border border-[#10B981] text-xs text-[#F8FAFC] outline-none"
                      >
                        {groups.map((grp) => {
                          const memberCount = students.filter((s) => s.groupId === grp.id).length;
                          return (
                            <option key={grp.id} value={grp.id}>
                              {grp.name}
                              {grp.levelLabel ? ` · ${grp.levelLabel}` : ''} ({memberCount})
                            </option>
                          );
                        })}
                      </select>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleCreatePresetGroups}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#064E3B] hover:bg-[#047857] border border-[#34D399]/60 text-xs font-semibold text-[#D1FAE5] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Créer 3 groupes de niveau
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTeacherTab('groups');
                            setMobilePane('work');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#1E293B] border border-[#334155] text-xs text-[#CBD5E1] cursor-pointer"
                        >
                          Configurer
                        </button>
                      </div>
                    )
                  )}

                  {boardTargetVisibility === 'private' && (
                    <select
                      value={boardTargetStudentId}
                      onChange={(e) => setBoardTargetStudentId(e.target.value)}
                      aria-label="Élève pour le tableau privé"
                      className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg bg-[#0B1120] border border-[#7C3AED] text-xs text-[#F8FAFC] outline-none"
                    >
                      <option value="">Choisir un élève…</option>
                      {students.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <input
                  type="text"
                  maxLength={120}
                  value={exerciseTitleInput}
                  onChange={(e) => setExerciseTitleInput(e.target.value)}
                  placeholder="Consigne courte (ex. : Développe et réduis sur ta feuille)"
                  className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm text-[#F8FAFC] placeholder:text-[#64748B]"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={compressingBoard}
                    onClick={() => boardCameraInputRef.current?.click()}
                    className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>{compressingBoard ? 'Traitement…' : 'Photo + Rogner'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={compressingBoard}
                    onClick={() => setCameraModalTarget('board')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-[#E2E8F0] text-xs font-semibold cursor-pointer"
                  >
                    <Video className="w-4 h-4 text-[#38BDF8]" />
                    <span>Caméra PC</span>
                  </button>
                  <button
                    type="button"
                    disabled={compressingBoard}
                    onClick={() => boardGalleryInputRef.current?.click()}
                    className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-[#E2E8F0] text-xs font-semibold cursor-pointer"
                  >
                    <ImagePlus className="w-4 h-4 text-[#34D399]" />
                    <span>Importer + Rogner</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setQuizModalOpen(true)}
                  className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-[#0284C7] to-[#7C3AED] hover:from-[#0EA5E9] hover:to-[#8B5CF6] text-white text-xs sm:text-sm font-bold shadow-md cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Importer un QCM externe ou générer (IA)</span>
                </button>

                {/* Active Sub-group Boards Summary */}
                {groupBoardsList.length > 0 && (
                  <div className="pt-2 space-y-1.5">
                    <div className="text-[11px] font-bold text-[#A7F3D0]">
                      Tableaux par sous-groupe ({groupBoardsList.length}) :
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {groupBoardsList.map((gb) => {
                        const grp = gb.targetGroupId ? groupById.get(gb.targetGroupId) : undefined;
                        const style = grp ? GROUP_COLOR_STYLES[grp.color] : GROUP_COLOR_STYLES.emerald;
                        return (
                          <div
                            key={gb.id}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs ${style.surface} ${style.border} ${style.text}`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setZoomImage({
                                  src: gb.imageData,
                                  caption: `${gb.targetGroupName || 'Sous-groupe'} · ${gb.title}`,
                                })
                              }
                              className="font-semibold hover:underline cursor-pointer"
                            >
                              {gb.targetGroupName} · {gb.title}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                sendWs({
                                  type: 'class:clear_exercise',
                                  roomCode: room.code,
                                  visibility: 'group',
                                  targetGroupId: gb.targetGroupId,
                                })
                              }
                              title="Effacer ce tableau de groupe"
                              className="text-[#FCA5A5] hover:text-white cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Active Private Boards Summary */}
                {privateBoardsList.length > 0 && (
                  <div className="pt-2 space-y-1.5">
                    <div className="text-[11px] font-bold text-[#C4B5FD]">
                      Tableaux privés actifs ({privateBoardsList.length}) :
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {privateBoardsList.map((pb) => (
                        <div
                          key={pb.id}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#2E1065]/55 border border-[#8B5CF6]/50 text-xs text-[#EDE9FE]"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setZoomImage({
                                src: pb.imageData,
                                caption: `Tableau privé de ${pb.targetStudentName} : ${pb.title}`,
                              })
                            }
                            className="font-semibold hover:underline cursor-pointer"
                          >
                            {pb.targetStudentName} · {pb.title}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              sendWs({
                                type: 'class:clear_exercise',
                                roomCode: room.code,
                                visibility: 'private',
                                targetStudentId: pb.targetStudentId,
                              })
                            }
                            title="Effacer ce tableau privé"
                            className="text-[#FCA5A5] hover:text-white cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Student Answer Card (Photo of Paper + Crop/Annotate + Teacher Correction with Visual Effect) */}
          {!isTeacher && (
            <motion.div
              animate={
                celebrationFlash === 'correct'
                  ? { scale: [1, 1.03, 1], borderColor: '#34D399' }
                  : celebrationFlash === 'needs_work'
                    ? { x: [0, -5, 5, 0], borderColor: '#F59E0B' }
                    : {}
              }
              transition={{ duration: 0.55 }}
              className={`rounded-2xl bg-[#131C31] border-2 p-4 space-y-3 ${
                celebrationFlash === 'correct'
                  ? 'border-[#34D399] shadow-[0_0_25px_rgba(52,211,153,0.35)]'
                  : celebrationFlash === 'needs_work'
                    ? 'border-[#F59E0B] shadow-[0_0_20px_rgba(245,158,11,0.25)]'
                    : 'border-[#26334D]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm sm:text-base font-display font-bold text-[#F8FAFC]">
                    Ma réponse sur papier (Photo &amp; Rognage)
                  </h2>
                  {studentDisplayExercise && (
                    <p className="text-[11px] text-[#94A3B8]">
                      Exercice ciblé : {studentDisplayExercise.title}
                    </p>
                  )}
                </div>
                {mySubmission && (
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-bold border ${
                      mySubmission.status === 'correct'
                        ? 'bg-[#064E3B]/70 border-[#10B981] text-[#A7F3D0]'
                        : mySubmission.status === 'needs_work'
                          ? 'bg-[#451A03]/80 border-[#F59E0B] text-[#FDE68A]'
                          : 'bg-[#0C4A6E]/60 border-[#38BDF8]/60 text-[#E0F2FE]'
                    }`}
                  >
                    {mySubmission.status === 'correct'
                      ? 'Validé ✓'
                      : mySubmission.status === 'needs_work'
                        ? 'À revoir'
                        : 'Envoyée · En attente'}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!studentDisplayExercise || compressingAnswer}
                  onClick={() => answerCameraInputRef.current?.click()}
                  className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#059669] hover:bg-[#10B981] disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>{compressingAnswer ? 'Envoi…' : 'Photo feuille'}</span>
                </button>
                <button
                  type="button"
                  disabled={!studentDisplayExercise || compressingAnswer}
                  onClick={() => setCameraModalTarget('answer')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#1E293B] hover:bg-[#293548] disabled:opacity-45 border border-[#334155] text-[#E2E8F0] text-xs font-semibold cursor-pointer"
                >
                  <Video className="w-4 h-4 text-[#34D399]" />
                  <span>Caméra PC</span>
                </button>
                <button
                  type="button"
                  disabled={!studentDisplayExercise || compressingAnswer}
                  onClick={() => answerGalleryInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#1E293B] hover:bg-[#293548] disabled:opacity-45 border border-[#334155] text-[#E2E8F0] text-xs font-semibold cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-[#38BDF8]" />
                  <span>Importer</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTeacherBoardView('draft')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#451A03]/70 hover:bg-[#78350F]/80 border border-[#F59E0B]/60 text-[#FDE68A] text-xs font-bold cursor-pointer"
                >
                  <PenTool className="w-4 h-4 text-[#FBBF24]" />
                  <span>Brouillon</span>
                </button>
              </div>

              {mySubmission && (
                <div className="space-y-2.5 pt-1">
                  {mySubmission.imageData && !mySubmission.photoDeleted ? (
                    <div className="space-y-1">
                      {mySubmission.annotatedByTeacher && (
                        <div className="text-[11px] font-bold text-[#38BDF8] flex items-center gap-1">
                          <PenTool className="w-3 h-3" />
                          Copie annotée par le professeur (clique pour agrandir)
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setZoomImage({
                            src: mySubmission.imageData!,
                            caption: mySubmission.annotatedByTeacher
                              ? 'Ma copie annotée par le professeur'
                              : 'Ma copie envoyée',
                          })
                        }
                        className="w-full rounded-xl overflow-hidden bg-[#0B1120] border border-[#26334D] hover:border-[#34D399]/70 max-h-52 flex items-center justify-center cursor-zoom-in"
                      >
                        <img
                          src={mySubmission.imageData}
                          alt="Ma réponse sur papier"
                          className="max-h-52 w-full object-contain"
                        />
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-[#0B1120]/70 border border-[#26334D] px-3 py-2 text-xs text-[#94A3B8]">
                      Ta photo a été supprimée par le professeur après correction pour libérer la mémoire.
                    </div>
                  )}

                  {(mySubmission.grade || mySubmission.remark || mySubmission.correctedAt) && (
                    <div className="rounded-xl bg-[#0B1120] border border-[#38BDF8]/40 p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#38BDF8]">
                          Correction &amp; Remarques du professeur
                        </span>
                        {mySubmission.grade && (
                          <span className="px-2 py-0.5 rounded-md bg-[#1E293B] font-mono text-xs font-bold text-[#FBBF24]">
                            {mySubmission.grade}
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-[#F8FAFC] whitespace-pre-wrap">
                        {mySubmission.remark || 'Copie corrigée.'}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </section>

        {/* RIGHT COLUMN: TEACHER SUBMISSIONS/ANNOTATION/GRADING + RAISED HANDS & PUBLIC/PRIVATE Q&A */}
        <section
          className={`${
            mobilePane === 'work' ? 'flex' : 'hidden lg:flex'
          } lg:col-span-6 flex-col lg:min-h-0 rounded-2xl bg-[#131C31] border border-[#26334D] lg:overflow-hidden`}
        >
          {isTeacher ? (
            <>
              {/* Teacher Right Pane Tabs */}
              <div className="px-2.5 sm:px-3 py-2 border-b border-[#26334D] bg-[#162038] flex flex-wrap items-center justify-between gap-2 shrink-0 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setTeacherTab('submissions')}
                    className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      teacherTab === 'submissions'
                        ? 'bg-[#0284C7] text-white'
                        : 'bg-[#1E293B] text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    Copies ({room.submissions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeacherTab('quiz')}
                    className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      teacherTab === 'quiz'
                        ? 'bg-gradient-to-r from-[#0284C7] to-[#7C3AED] text-white'
                        : 'bg-[#1E293B] text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    <FileCheck2 className="w-3.5 h-3.5" />
                    <span>QCM ({allTeacherQuizzes.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeacherTab('groups')}
                    className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      teacherTab === 'groups'
                        ? 'bg-[#7C3AED] text-white'
                        : 'bg-[#1E293B] text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>Groupes ({groups.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTeacherTab('qa')}
                    className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      teacherTab === 'qa'
                        ? 'bg-[#059669] text-white'
                        : 'bg-[#1E293B] text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    <span>Parole &amp; Q/R</span>
                    {raisedHands.length > 0 && (
                      <span className="px-1.5 py-0.2 rounded-md bg-[#F59E0B] text-[#0B1120] font-mono text-[11px] tabular-nums">
                        {raisedHands.length}
                      </span>
                    )}
                  </button>
                </div>

                {/* Memory Cleanup Actions */}
                {room.totalPhotoCount > 0 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handlePurgePhotos('corrected')}
                      title="Supprimer les photos déjà corrigées (conserve notes et remarques)"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#451A03]/70 hover:bg-[#78350F]/70 border border-[#B45309]/60 text-[11px] font-semibold text-[#FDE68A] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Purger corrigées</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePurgePhotos('all')}
                      title="Supprimer toutes les photos de réponses pour libérer la mémoire"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#450A0A]/70 hover:bg-[#7F1D1D]/70 border border-[#DC2626]/60 text-[11px] font-semibold text-[#FECACA] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Tout vider</span>
                    </button>
                  </div>
                )}
              </div>

              {teacherTab === 'submissions' ? (
                <div className="flex-1 min-h-0 flex flex-col overflow-y-auto p-3 sm:p-4 gap-3">
                  {groups.length > 0 && room.submissions.length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSubmissionGroupFilter('all')}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                          submissionGroupFilter === 'all'
                            ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                            : 'bg-[#0B1120] border-[#26334D] text-[#94A3B8]'
                        }`}
                      >
                        Toutes ({room.submissions.length})
                      </button>
                      {groups.map((grp) => {
                        const count = room.submissions.filter((s) => {
                          const gid =
                            room.participants.find((p) => p.id === s.studentId)?.groupId ??
                            s.groupId ??
                            null;
                          return gid === grp.id;
                        }).length;
                        return (
                          <button
                            key={grp.id}
                            type="button"
                            onClick={() => setSubmissionGroupFilter(grp.id)}
                            className={`px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                              submissionGroupFilter === grp.id
                                ? GROUP_COLOR_STYLES[grp.color].activeBtn
                                : 'bg-[#0B1120] border-[#26334D] text-[#CBD5E1]'
                            }`}
                          >
                            {grp.name} ({count})
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setSubmissionGroupFilter('none')}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                          submissionGroupFilter === 'none'
                            ? 'bg-[#334155] border-[#64748B] text-white'
                            : 'bg-[#0B1120] border-[#26334D] text-[#94A3B8]'
                        }`}
                      >
                        Sans groupe
                      </button>
                    </div>
                  )}

                  {filteredSubmissions.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#334155] bg-[#0B1120]/50 p-6 text-center text-xs sm:text-sm text-[#94A3B8] my-auto">
                      {room.submissions.length === 0 ? (
                        <>
                          Aucune photo de réponse reçue pour le moment.
                          <br />
                          Dès qu’un élève prend sa feuille en photo, sa copie apparaît ici.
                        </>
                      ) : (
                        'Aucune copie reçue pour ce sous-groupe.'
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 shrink-0">
                        {filteredSubmissions.map((sub) => {
                          const isSelected = sub.studentId === selectedStudentId;
                          const studentCurrentGroupId =
                            room.participants.find((p) => p.id === sub.studentId)?.groupId ??
                            sub.groupId ??
                            null;
                          const studentGrp = studentCurrentGroupId
                            ? groupById.get(studentCurrentGroupId)
                            : undefined;
                          return (
                            <button
                              key={sub.studentId}
                              type="button"
                              onClick={() => setSelectedStudentId(sub.studentId)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                                isSelected
                                  ? 'bg-[#0C4A6E]/70 border-[#38BDF8] text-white'
                                  : 'bg-[#0B1120] border-[#26334D] text-[#CBD5E1] hover:border-[#475569]'
                              }`}
                            >
                              <span>{sub.studentName}</span>
                              {studentGrp && (
                                <span className={`text-[11px] font-normal ${GROUP_COLOR_STYLES[studentGrp.color].text}`}>
                                  · {studentGrp.name}
                                </span>
                              )}
                              {sub.status === 'correct' && (
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399]" />
                              )}
                              {sub.status === 'needs_work' && (
                                <RotateCcw className="w-3.5 h-3.5 text-[#FBBF24]" />
                              )}
                              {sub.photoDeleted && (
                                <Trash2 className="w-3 h-3 text-[#64748B]" />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {selectedSubmission && (
                        <div className="flex-1 flex flex-col gap-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs sm:text-sm font-bold text-[#F8FAFC]">
                                Copie de {selectedSubmission.studentName}
                                <span className="ml-2 text-xs font-normal text-[#94A3B8]">
                                  {(() => {
                                    const gid =
                                      room.participants.find(
                                        (p) => p.id === selectedSubmission.studentId
                                      )?.groupId ?? selectedSubmission.groupId;
                                    const grp = gid ? groupById.get(gid) : undefined;
                                    return grp ? `${grp.name} · ` : '';
                                  })()}
                                  {formatTimeShort(selectedSubmission.submittedAt)}
                                  {selectedSubmission.imageBytes > 0
                                    ? ` · ${formatBytesFr(selectedSubmission.imageBytes)}`
                                    : ''}
                                </span>
                              </div>
                              {selectedSubmission.exerciseTitle && (
                                <div className="text-[11px] text-[#38BDF8] truncate">
                                  Exercice : {selectedSubmission.exerciseTitle}
                                </div>
                              )}
                            </div>

                            {selectedSubmission.imageData && !selectedSubmission.photoDeleted && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditorState({
                                      mode: 'annotate',
                                      src: selectedSubmission.imageData!,
                                      studentId: selectedSubmission.studentId,
                                      studentName: selectedSubmission.studentName,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#059669] hover:bg-[#10B981] text-white text-xs font-bold cursor-pointer"
                                >
                                  <PenTool className="w-3.5 h-3.5" />
                                  Souligner / Annoter
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setZoomImage({
                                      src: selectedSubmission.imageData!,
                                      caption: `Copie de ${selectedSubmission.studentName}`,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs text-[#E2E8F0] cursor-pointer"
                                >
                                  <ZoomIn className="w-3.5 h-3.5 text-[#38BDF8]" />
                                  Zoom
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeletePhoto(selectedSubmission.studentId)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#450A0A]/80 hover:bg-[#7F1D1D]/80 border border-[#DC2626]/60 text-xs font-semibold text-[#FECACA] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Supprimer
                                </button>
                              </div>
                            )}
                          </div>

                          {selectedSubmission.imageData && !selectedSubmission.photoDeleted ? (
                            <button
                              type="button"
                              onClick={() =>
                                setZoomImage({
                                  src: selectedSubmission.imageData!,
                                  caption: `Copie de ${selectedSubmission.studentName}`,
                                })
                              }
                              className="w-full rounded-xl overflow-hidden bg-[#0B1120] border border-[#26334D] hover:border-[#38BDF8] max-h-60 flex items-center justify-center cursor-zoom-in"
                            >
                              <img
                                src={selectedSubmission.imageData}
                                alt={`Copie de ${selectedSubmission.studentName}`}
                                className="max-h-60 w-full object-contain"
                              />
                            </button>
                          ) : (
                            <div className="rounded-xl bg-[#0B1120]/70 border border-[#26334D] px-4 py-3 text-xs text-[#94A3B8] text-center">
                              Photo supprimée pour libérer la mémoire (note et remarques conservées).
                            </div>
                          )}

                          <form onSubmit={handleSaveGrade} className="space-y-2.5">
                            <div className="grid grid-cols-3 gap-2">
                              <button
                                type="button"
                                onClick={() => setGradeStatus('correct')}
                                className={`py-1.5 px-2 rounded-lg border text-xs font-bold cursor-pointer ${
                                  gradeStatus === 'correct'
                                    ? 'bg-[#064E3B]/80 border-[#10B981] text-[#A7F3D0]'
                                    : 'bg-[#0B1120] border-[#26334D] text-[#94A3B8]'
                                }`}
                              >
                                Validé ✓
                              </button>
                              <button
                                type="button"
                                onClick={() => setGradeStatus('needs_work')}
                                className={`py-1.5 px-2 rounded-lg border text-xs font-bold cursor-pointer ${
                                  gradeStatus === 'needs_work'
                                    ? 'bg-[#451A03]/80 border-[#F59E0B] text-[#FDE68A]'
                                    : 'bg-[#0B1120] border-[#26334D] text-[#94A3B8]'
                                }`}
                              >
                                À revoir
                              </button>
                              <button
                                type="button"
                                onClick={() => setGradeStatus('pending')}
                                className={`py-1.5 px-2 rounded-lg border text-xs font-bold cursor-pointer ${
                                  gradeStatus === 'pending'
                                    ? 'bg-[#0C4A6E]/70 border-[#38BDF8] text-[#E0F2FE]'
                                    : 'bg-[#0B1120] border-[#26334D] text-[#94A3B8]'
                                }`}
                              >
                                En attente
                              </button>
                            </div>

                            <input
                              type="text"
                              maxLength={24}
                              value={gradeText}
                              onChange={(e) => setGradeText(e.target.value)}
                              placeholder="Note ou appréciation rapide (ex. : 17/20, Très bien)"
                              className="w-full px-3 py-1.5 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm text-[#F8FAFC]"
                            />

                            <textarea
                              rows={2}
                              maxLength={500}
                              value={remarkText}
                              onChange={(e) => setRemarkText(e.target.value)}
                              placeholder="Remarque détaillée pour l’élève…"
                              className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm text-[#F8FAFC] resize-none"
                            />

                            <button
                              type="submit"
                              className="w-full py-2 px-4 rounded-xl bg-[#059669] hover:bg-[#10B981] text-white text-xs sm:text-sm font-bold cursor-pointer"
                            >
                              Enregistrer et envoyer la correction
                            </button>
                          </form>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : teacherTab === 'quiz' ? (
                <TeacherQuizMonitor
                  quizzes={allTeacherQuizzes}
                  attempts={room.quizAttempts || []}
                  students={students}
                  onOpenGenerator={() => setQuizModalOpen(true)}
                  onRevealToggle={(quizId, status) =>
                    sendWs({
                      type: 'class:reveal_quiz',
                      roomCode: room.code,
                      quizId,
                      status,
                    })
                  }
                  onClearQuiz={(qz) =>
                    sendWs({
                      type: 'class:clear_quiz',
                      roomCode: room.code,
                      visibility: qz.visibility,
                      targetGroupId: qz.targetGroupId,
                      targetStudentId: qz.targetStudentId,
                    })
                  }
                />
              ) : teacherTab === 'groups' ? (
                /* Teacher Sub-groups by Level & Student Assignment */
                <div className="flex-1 min-h-0 flex flex-col overflow-y-auto p-3 sm:p-4 gap-4">
                  {/* Create Sub-group Form + 1-click Presets */}
                  <div className="space-y-2.5 pb-3 border-b border-[#26334D]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-display font-bold text-[#F8FAFC]">
                          Créer des sous-groupes de niveau
                        </h3>
                        <p className="text-xs text-[#94A3B8]">
                          Publie ensuite un exercice adapté directement sur le tableau de chaque groupe.
                        </p>
                      </div>
                      {groups.length < 3 && (
                        <button
                          type="button"
                          onClick={handleCreatePresetGroups}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#059669] hover:bg-[#10B981] text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>3 groupes types (Niveaux 1·2·3)</span>
                        </button>
                      )}
                    </div>

                    <form onSubmit={handleCreateGroup} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="text"
                        maxLength={32}
                        value={newGroupName}
                        onChange={(e) => setNewGroupName(e.target.value)}
                        placeholder="Nom (ex. : Groupe A)"
                        className="sm:col-span-4 px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs text-[#F8FAFC]"
                      />
                      <input
                        type="text"
                        maxLength={40}
                        value={newGroupLevel}
                        onChange={(e) => setNewGroupLevel(e.target.value)}
                        placeholder="Niveau (ex. : Soutien, Avancé)"
                        className="sm:col-span-4 px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs text-[#F8FAFC]"
                      />
                      <div className="sm:col-span-4 flex items-center gap-1.5">
                        <div className="flex items-center gap-1 px-2 py-1.5 rounded-xl bg-[#0B1120] border border-[#334155]">
                          {(['sky', 'emerald', 'amber', 'violet', 'rose'] as GroupColor[]).map(
                            (col) => (
                              <button
                                key={col}
                                type="button"
                                onClick={() => setNewGroupColor(col)}
                                aria-label={`Couleur ${GROUP_COLOR_STYLES[col].label}`}
                                className={`w-5 h-5 rounded-md cursor-pointer transition-transform ${
                                  GROUP_COLOR_STYLES[col].dot
                                } ${
                                  newGroupColor === col
                                    ? 'ring-2 ring-white scale-110'
                                    : 'opacity-65 hover:opacity-100'
                                }`}
                              />
                            )
                          )}
                        </div>
                        <button
                          type="submit"
                          className="flex-1 py-2 px-3 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          + Ajouter
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* Active Sub-groups List */}
                  {groups.length > 0 && (
                    <div className="space-y-2 pb-3 border-b border-[#26334D]">
                      <div className="text-xs font-bold text-[#CBD5E1]">
                        Sous-groupes actifs ({groups.length})
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {groups.map((grp) => {
                          const style = GROUP_COLOR_STYLES[grp.color];
                          const members = students.filter((s) => s.groupId === grp.id);
                          const grpBoard = room.groupExercises?.[grp.id];
                          return (
                            <div
                              key={grp.id}
                              className={`rounded-xl border p-3 space-y-2 ${style.surface} ${style.border}`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-xs sm:text-sm font-bold text-[#F8FAFC] truncate">
                                    {grp.name}
                                  </div>
                                  <div className={`text-[11px] ${style.text}`}>
                                    {grp.levelLabel || 'Niveau libre'} · {members.length} élève
                                    {members.length > 1 ? 's' : ''}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteGroup(grp.id)}
                                  title={`Supprimer ${grp.name}`}
                                  className="p-1 rounded-lg bg-[#0B1120]/70 hover:bg-[#450A0A] text-[#94A3B8] hover:text-[#FCA5A5] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                <span className="text-[11px] text-[#CBD5E1] truncate max-w-[180px]">
                                  {grpBoard
                                    ? `Tableau : ${grpBoard.title}`
                                    : 'Aucun exercice spécifique'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBoardTargetVisibility('group');
                                    setBoardTargetGroupId(grp.id);
                                    setMobilePane('board');
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-[11px] font-bold text-[#F8FAFC] whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  Publier un exercice
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Student Assignment List */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#CBD5E1]">
                        Répartir les élèves ({students.length})
                      </span>
                      <span className="text-[11px] text-[#94A3B8]">
                        {students.filter((s) => !s.groupId).length} sans groupe
                      </span>
                    </div>

                    {students.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#334155] bg-[#0B1120]/50 p-5 text-center text-xs text-[#94A3B8]">
                        Aucun élève connecté pour l’instant. Dès qu’ils rejoignent avec le code{' '}
                        <span className="font-mono font-bold text-[#38BDF8]">{room.code}</span>, tu pourras les placer dans un sous-groupe ici.
                      </div>
                    ) : groups.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#334155] bg-[#0B1120]/50 p-4 text-center text-xs text-[#94A3B8]">
                        Crée d’abord au moins un sous-groupe ci-dessus pour y répartir tes {students.length} élève
                        {students.length > 1 ? 's' : ''}.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {students.map((st) => {
                          const assignedGroup = st.groupId ? groupById.get(st.groupId) : undefined;
                          return (
                            <div
                              key={st.id}
                              className="rounded-xl bg-[#0B1120] border border-[#26334D] p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-[#F8FAFC] truncate">
                                  {st.name}
                                  <span className="ml-2 text-[11px] font-normal text-[#94A3B8]">
                                    {st.connected ? 'En ligne' : 'Hors ligne'}
                                    {assignedGroup ? ` · ${assignedGroup.name}` : ' · Sans groupe'}
                                  </span>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleAssignStudentGroup(st.id, null)}
                                  className={`px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                                    !st.groupId
                                      ? 'bg-[#334155] border-[#64748B] text-white'
                                      : 'bg-[#131C31] border-[#26334D] text-[#94A3B8] hover:text-[#F8FAFC]'
                                  }`}
                                >
                                  Aucun
                                </button>
                                {groups.map((grp) => {
                                  const active = st.groupId === grp.id;
                                  return (
                                    <button
                                      key={grp.id}
                                      type="button"
                                      onClick={() => handleAssignStudentGroup(st.id, grp.id)}
                                      className={`px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                                        active
                                          ? GROUP_COLOR_STYLES[grp.color].activeBtn
                                          : 'bg-[#131C31] border-[#26334D] text-[#CBD5E1] hover:border-[#475569]'
                                      }`}
                                    >
                                      {grp.name}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* Teacher Q&A, Raised Hands & Live Mic Permissions Tab */
                <div className="flex-1 min-h-0 flex flex-col">
                  {/* Unified Live Speech & Connected Students Panel */}
                  <div className="p-3 border-b border-[#26334D] bg-[#0F172A] space-y-3 max-h-60 overflow-y-auto shrink-0">
                    {raisedHands.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-bold text-[#FBBF24] flex items-center gap-1.5">
                          <Hand className="w-3.5 h-3.5" />
                          <span>Mains levées ({raisedHands.length})</span>
                        </div>
                        <div className="space-y-1.5">
                          {raisedHands.map((st) => (
                            <div
                              key={st.id}
                              className="rounded-xl bg-[#0B1120] border border-[#B45309]/60 p-2.5 flex flex-wrap items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-[#FDE68A] flex items-center gap-1.5">
                                  <span>{st.name}</span>
                                  {st.micActive && (
                                    <span className="text-[11px] font-semibold text-[#34D399]">
                                      · En direct
                                    </span>
                                  )}
                                  {st.canSpeak && !st.micActive && (
                                    <span className="text-[11px] font-semibold text-[#38BDF8]">
                                      · Micro autorisé
                                    </span>
                                  )}
                                </div>
                                {st.handQuestion && (
                                  <div className="text-xs text-[#CBD5E1] truncate max-w-xs">
                                    « {st.handQuestion} »
                                  </div>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleSetStudentMic(st.id, !st.canSpeak, false)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                    st.canSpeak
                                      ? 'bg-[#DC2626] hover:bg-[#EF4444] text-white'
                                      : 'bg-[#059669] hover:bg-[#10B981] text-white'
                                  }`}
                                >
                                  {st.canSpeak ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                                  <span>{st.canSpeak ? 'Couper micro' : 'Donner micro'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handlePrepareReply(st, 'public')}
                                  className="px-2 py-1 rounded-lg bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  Public
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handlePrepareReply(st, 'private')}
                                  className="px-2 py-1 rounded-lg bg-[#7C3AED] hover:bg-[#8B5CF6] text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  Privé
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    sendWs({
                                      type: 'class:lower_hand',
                                      roomCode: room.code,
                                      studentId: st.id,
                                    })
                                  }
                                  title="Baisser la main"
                                  className="p-1 rounded-lg bg-[#1E293B] hover:bg-[#334155] text-[#94A3B8] cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-semibold text-[#CBD5E1]">
                            Parole 1-à-1 : Prof ↔ Élève ({students.length})
                          </span>
                          <p className="text-[11px] text-[#94A3B8]">
                            Autoriser un élève coupe automatiquement le précédent.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {students.some((s) => s.canSpeak) && (
                            <button
                              type="button"
                              onClick={() => handleSetAllStudentMics(false)}
                              className="px-2 py-0.5 rounded-md bg-[#450A0A]/70 hover:bg-[#DC2626] border border-[#EF4444]/60 text-[11px] font-bold text-[#FECACA] hover:text-white cursor-pointer"
                            >
                              Couper micro actif
                            </button>
                          )}
                        </div>
                      </div>
                      {students.length === 0 ? (
                        <p className="text-xs text-[#94A3B8]">
                          Aucun élève connecté pour le moment.
                        </p>
                      ) : (
                      <div className="space-y-1.5 max-h-48 lg:max-h-none overflow-y-auto pr-0.5">
                        {students.map((st) => {
                          const isReceiving = receivingAudioPeerIds.includes(st.id);
                          const isTalking = speakingPeerIds.includes(st.id);
                          const screenState = st.screenStatus ?? 'active';
                          const awaySeconds =
                            screenState === 'away' && st.screenChangedAt
                              ? Math.max(1, Math.floor((nowMs - st.screenChangedAt) / 1000))
                              : 0;
                          const awayCount = st.screenAwayCount ?? 0;
                          const confirmedCall = Boolean(
                            activePresenceCheck && activePresenceCheck.confirmedIds.includes(st.id)
                          );
                          return (
                            <div
                              key={st.id}
                              className="rounded-lg bg-[#131C31] border border-[#26334D] px-2.5 py-1.5 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="text-xs font-semibold text-[#F8FAFC] truncate flex flex-wrap items-center gap-1.5">
                                  <span className="truncate">{st.name}</span>
                                  {st.micActive && isTalking && (
                                    <span className="inline-block w-2 h-2 rounded-full bg-[#34D399] animate-pulse shrink-0" />
                                  )}
                                  {!st.connected ? (
                                    <span className="text-[10px] font-medium text-[#94A3B8]">
                                      · Hors ligne
                                    </span>
                                  ) : screenState === 'away' ? (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#451A03]/90 border border-[#F59E0B]/60 text-[10px] font-semibold text-[#FDE68A]">
                                      <MonitorOff className="w-2.5 h-2.5 text-[#FBBF24]" />
                                      Hors écran · {awaySeconds}s
                                      {awayCount > 0 ? ` (${awayCount} sorties)` : ''}
                                    </span>
                                  ) : screenState === 'idle' ? (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1E293B] border border-[#475569] text-[10px] font-semibold text-[#CBD5E1]">
                                      <Clock className="w-2.5 h-2.5 text-[#94A3B8]" />
                                      Inactif{awayCount > 0 ? ` (${awayCount} sorties)` : ''}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#064E3B]/60 border border-[#10B981]/50 text-[10px] font-semibold text-[#A7F3D0]">
                                      <Monitor className="w-2.5 h-2.5 text-[#34D399]" />
                                      Sur le cours
                                      {awayCount > 0 ? ` (${awayCount} sorties)` : ''}
                                    </span>
                                  )}
                                  {activePresenceCheck && confirmedCall && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#34D399]">
                                      <Check className="w-3 h-3" />
                                      Présent
                                    </span>
                                  )}
                                </div>
                                <div
                                  className={`text-[11px] ${
                                    st.micActive
                                      ? isReceiving
                                        ? 'text-[#34D399]'
                                        : 'text-[#FBBF24]'
                                      : st.canSpeak
                                        ? 'text-[#38BDF8]'
                                        : 'text-[#94A3B8]'
                                  }`}
                                >
                                  {st.micActive
                                    ? isTalking
                                      ? 'Parle (son reçu)'
                                      : isReceiving
                                        ? 'Micro actif (flux reçu)'
                                        : 'Connexion audio…'
                                    : st.canSpeak
                                      ? 'Micro autorisé'
                                      : 'Micro coupé'}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleSetStudentMic(st.id, !st.canSpeak, false)}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                                  st.canSpeak
                                    ? 'bg-[#DC2626] hover:bg-[#EF4444] text-white'
                                    : 'bg-[#1E293B] hover:bg-[#059669] border border-[#334155] text-[#E2E8F0] hover:text-white'
                                }`}
                              >
                                {st.canSpeak ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                                <span>{st.canSpeak ? 'Couper' : 'Autoriser'}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                      )}
                    </div>
                  </div>

                  {/* Messages Feed */}
                  <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
                    {room.messages.length === 0 ? (
                      <p className="text-xs text-[#94A3B8] text-center py-6">
                        Aucune question ou remarque envoyée pour l’instant.
                      </p>
                    ) : (
                      room.messages.map((m) => (
                        <div
                          key={m.id}
                          className={`rounded-xl px-3 py-2 border text-xs space-y-1 ${
                            m.visibility === 'private'
                              ? 'bg-[#2E1065]/45 border-[#8B5CF6]/50 text-[#EDE9FE]'
                              : m.senderRole === 'teacher'
                                ? 'bg-[#0C4A6E]/45 border-[#38BDF8]/40 text-[#E0F2FE]'
                                : 'bg-[#0B1120] border-[#26334D] text-[#E2E8F0]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold">
                              {m.senderName}
                              {m.targetStudentName ? ` → ${m.targetStudentName}` : ''}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] opacity-85">
                              {m.visibility === 'private' ? (
                                <>
                                  <Lock className="w-3 h-3 text-[#C4B5FD]" />
                                  Privé
                                </>
                              ) : (
                                <>
                                  <Eye className="w-3 h-3 text-[#38BDF8]" />
                                  Public
                                </>
                              )}
                              <span>· {formatTimeShort(m.createdAt)}</span>
                            </span>
                          </div>
                          {m.text && <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>}
                          <VoiceNotePlayer audioData={m.audioData} durationSec={m.audioDurationSec} />
                        </div>
                      ))
                    )}
                  </div>

                  {/* Teacher Reply Composer */}
                  <form
                    onSubmit={handleSendTeacherReply}
                    className="p-3 border-t border-[#26334D] bg-[#162038] space-y-2 shrink-0"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setTeacherReplyVisibility('public')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                          teacherReplyVisibility === 'public'
                            ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                            : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        En public
                      </button>
                      <button
                        type="button"
                        onClick={() => setTeacherReplyVisibility('private')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                          teacherReplyVisibility === 'private'
                            ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                            : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                        }`}
                      >
                        <Lock className="w-3.5 h-3.5" />
                        En privé (1 élève)
                      </button>

                      {teacherReplyVisibility === 'private' && (
                        <select
                          value={teacherReplyTargetId}
                          onChange={(e) => setTeacherReplyTargetId(e.target.value)}
                          aria-label="Élève destinataire"
                          className="flex-1 min-w-[130px] px-2.5 py-1 rounded-lg bg-[#0B1120] border border-[#334155] text-xs text-[#F8FAFC] outline-none"
                        >
                          <option value="">Choisir un élève…</option>
                          {students.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {teacherReplyTargetId && (
                      <label className="flex items-center gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={lowerHandOnReply}
                          onChange={(e) => setLowerHandOnReply(e.target.checked)}
                          className="rounded border-[#475569]"
                        />
                        Baisser automatiquement la main de cet élève après réponse
                      </label>
                    )}

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        maxLength={500}
                        value={teacherReplyText}
                        onChange={(e) => setTeacherReplyText(e.target.value)}
                        placeholder={
                          teacherReplyVisibility === 'private'
                            ? 'Réponse privée à l’élève…'
                            : 'Réponse ou explication publique pour la classe…'
                        }
                        className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm text-[#F8FAFC]"
                      />
                      <button
                        type="submit"
                        className="px-3 py-2 rounded-xl bg-[#059669] hover:bg-[#10B981] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Envoyer</span>
                      </button>
                    </div>
                    <VoiceNoteControls
                      compact
                      buttonLabel="Répondre par note vocale"
                      onSendVoiceNote={handleSendTeacherVoiceNote}
                    />
                  </form>
                </div>
              )}
            </>
          ) : (
            /* STUDENT RIGHT COLUMN: RAISE HAND + LIVE AUDIO FLOOR + PUBLIC/PRIVATE FEED */
            <div className="flex-1 min-h-0 flex flex-col">
              {/* Raise Hand Box */}
              <div className="p-3.5 border-b border-[#26334D] bg-[#162038] space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-display font-bold text-[#F8FAFC] flex items-center gap-1.5">
                    <Hand className="w-4 h-4 text-[#FBBF24]" />
                    Interroger le professeur
                  </span>
                  {me?.canSpeak && (
                    <span className="text-[11px] font-bold text-[#34D399] flex items-center gap-1">
                      <Mic className="w-3 h-3" />
                      Parole accordée !
                    </span>
                  )}
                  {me?.handRaised && !me.canSpeak && (
                    <span className="text-[11px] font-bold text-[#FBBF24]">
                      Main levée ✓
                    </span>
                  )}
                </div>

                {!me?.handRaised && (
                  <input
                    type="text"
                    maxLength={220}
                    value={handQuestionInput}
                    onChange={(e) => setHandQuestionInput(e.target.value)}
                    placeholder="Motif / question courte (optionnel)…"
                    className="w-full px-3 py-1.5 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#FBBF24] outline-none text-xs text-[#F8FAFC]"
                  />
                )}

                <button
                  type="button"
                  onClick={handleToggleRaiseHand}
                  className={`w-full py-2 px-3 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    me?.handRaised
                      ? 'bg-[#451A03]/85 border-[#F59E0B] text-[#FDE68A] hover:bg-[#78350F]/80'
                      : 'bg-[#0284C7] border-[#38BDF8] text-white hover:bg-[#0EA5E9]'
                  }`}
                >
                  <Hand className="w-4 h-4" />
                  <span>{me?.handRaised ? 'Baisser ma main' : 'Lever la main'}</span>
                </button>
              </div>

              {/* Public & Private Messages Feed */}
              <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
                {room.messages.length === 0 ? (
                  <div className="text-center py-6 text-xs text-[#94A3B8] space-y-1">
                    <MessageSquare className="w-5 h-5 mx-auto opacity-60" />
                    <p>
                      Les réponses du professeur (publiques ou privées) apparaîtront ici.
                    </p>
                  </div>
                ) : (
                  room.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-xl px-3 py-2 border text-xs space-y-1 ${
                        m.visibility === 'private'
                          ? 'bg-[#2E1065]/50 border-[#8B5CF6]/60 text-[#EDE9FE]'
                          : m.senderRole === 'teacher'
                            ? 'bg-[#0C4A6E]/45 border-[#38BDF8]/40 text-[#E0F2FE]'
                            : 'bg-[#0B1120] border-[#26334D] text-[#E2E8F0]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">{m.senderName}</span>
                        <span className="inline-flex items-center gap-1 text-[11px] opacity-85">
                          {m.visibility === 'private' ? (
                            <>
                              <Lock className="w-3 h-3 text-[#C4B5FD]" />
                              Privé
                            </>
                          ) : (
                            <>
                              <Eye className="w-3 h-3 text-[#38BDF8]" />
                              Public
                            </>
                          )}
                          <span>· {formatTimeShort(m.createdAt)}</span>
                        </span>
                      </div>
                      {m.text && <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>}
                      <VoiceNotePlayer audioData={m.audioData} durationSec={m.audioDurationSec} />
                    </div>
                  ))
                )}
              </div>

              {/* Student Question Composer */}
              <form
                onSubmit={handleSendStudentQuestion}
                className="p-3 border-t border-[#26334D] bg-[#162038] space-y-2 shrink-0"
              >
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStudentMsgVisibility('private')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      studentMsgVisibility === 'private'
                        ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                        : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                    }`}
                  >
                    <Lock className="w-3 h-3" />
                    Au prof (privé)
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudentMsgVisibility('public')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      studentMsgVisibility === 'public'
                        ? 'bg-[#0284C7] border-[#38BDF8] text-white'
                        : 'bg-[#0B1120] border-[#334155] text-[#94A3B8]'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    Public (classe)
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={350}
                    value={studentMsgText}
                    onChange={(e) => setStudentMsgText(e.target.value)}
                    placeholder="Écrire une question au professeur…"
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm text-[#F8FAFC]"
                  />
                  <button
                    type="submit"
                    className="px-3 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Envoyer</span>
                  </button>
                </div>
                <VoiceNoteControls
                  compact
                  buttonLabel="Poser ma question en note vocale"
                  onSendVoiceNote={(audioData, dur) => handleSendStudentVoiceNote(audioData, dur)}
                />
              </form>
            </div>
          )}
        </section>
      </div>

      {/* Live Camera Capture Modal (chains directly into ImageEditorModal for crop & underline) */}
      <CameraCaptureModal
        open={cameraModalTarget !== null}
        title={
          cameraModalTarget === 'board'
            ? 'Photographier l’exercice pour le tableau'
            : 'Photographier ma feuille de réponse'
        }
        onClose={() => setCameraModalTarget(null)}
        onCapture={(dataUrl) => {
          if (cameraModalTarget === 'board') {
            setEditorState({ mode: 'board', src: dataUrl });
          } else if (cameraModalTarget === 'answer') {
            setEditorState({ mode: 'answer', src: dataUrl });
          }
        }}
      />

      {/* Image Crop / Rotate / Underline / Pen / Eraser Modal */}
      <ImageEditorModal
        open={editorState !== null}
        imageSrc={editorState?.src ?? null}
        title={
          editorState?.mode === 'annotate'
            ? `Annoter / souligner la copie de ${editorState.studentName ?? 'l’élève'}`
            : editorState?.mode === 'board'
              ? 'Rogner ou souligner l’exercice avant affichage'
              : 'Rogner ou annoter ma feuille avant envoi'
        }
        confirmLabel={
          editorState?.mode === 'annotate'
            ? 'Enregistrer les annotations'
            : editorState?.mode === 'board'
              ? 'Publier au tableau'
              : 'Envoyer ma copie'
        }
        initialTool={editorState?.mode === 'annotate' ? 'underline' : 'crop'}
        onClose={() => setEditorState(null)}
        onConfirm={(editedUrl) => {
          if (!editorState) return;
          if (editorState.mode === 'board') {
            publishBoardImage(editedUrl);
          } else if (editorState.mode === 'answer') {
            submitAnswerImage(editedUrl);
          } else if (editorState.mode === 'annotate' && editorState.studentId && room) {
            const ok = sendWs({
              type: 'class:annotate_submission',
              roomCode: room.code,
              studentId: editorState.studentId,
              imageData: editedUrl,
            });
            if (ok) {
              showToast(`Copie de ${editorState.studentName} annotée !`, 'success');
            }
          }
        }}
      />

      {/* Zoom Lightbox Modal */}
      {zoomImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={zoomImage.caption}
          onClick={() => setZoomImage(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-3 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl flex items-center justify-between gap-3 mb-2 text-white"
          >
            <span className="text-sm font-semibold truncate">{zoomImage.caption}</span>
            <button
              type="button"
              onClick={() => setZoomImage(null)}
              aria-label="Fermer l’aperçu"
              className="p-2 rounded-xl bg-[#1E293B] hover:bg-[#334155] text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <img
            src={zoomImage.src}
            alt={zoomImage.caption}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] max-w-full rounded-xl object-contain border border-[#334155]"
          />
        </div>
      )}
      {/* AI Document Quiz Generator Modal */}
      {isTeacher && (
        <QuizGeneratorModal
          open={quizModalOpen}
          trainerAuthToken={trainerAuthToken}
          groups={groups}
          students={students}
          defaultVisibility={boardTargetVisibility}
          defaultGroupId={boardTargetGroupId}
          defaultStudentId={boardTargetStudentId}
          onClose={() => setQuizModalOpen(false)}
          onPublish={(payload: PublishQuizPayload) => {
            const ok = sendWs({
              type: 'class:publish_quiz',
              roomCode: room.code,
              ...payload,
            });
            if (ok) {
              setTeacherTab('quiz');
              setMobilePane('work');
              showToast(`Test « ${payload.title} » publié aux élèves !`, 'success');
            }
          }}
        />
      )}
    </div>
  );
};
