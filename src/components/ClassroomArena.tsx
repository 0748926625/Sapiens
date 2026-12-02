import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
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
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Clock,
  Copy,
  Download,
  Eraser,
  Eye,
  FileText,
  Film,
  Globe,
  GraduationCap,
  Hand,
  Home,
  Hourglass,
  ImagePlus,
  KeyRound,
  Layers,
  Lightbulb,
  Link2,
  Lock,
  LogOut,
  Maximize2,
  Menu,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  MonitorOff,
  Pause,
  Pencil,
  PenTool,
  Play,
  Plus,
  Power,
  Radio,
  RotateCcw,
  Send,
  Shapes,
  Share2,
  Sparkles,
  Square,
  Star,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  Youtube,
  ZoomIn,
} from 'lucide-react';
import type {
  BoardDrawingKind,
  BoardDrawingStroke,
  BoardLatexBlock,
  BoardPage,
  BoardVisibility,
  ClassroomGroup,
  ClassroomParticipant,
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
import { useClassroomVideoBroadcast } from '../hooks/useClassroomVideoBroadcast';
import { useClassroomPresence } from '../hooks/useClassroomPresence';
import {
  useClassroomRecorder,
  type BoardVideoSnapshot,
} from '../hooks/useClassroomRecorder';
import {
  compositeAnnotatedImage,
  compressImageFile,
  formatBytesFr,
} from '../utils/imageCompress';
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
import { VisualExpressionBoardModal } from './VisualExpressionBoardModal';
import { GeometryStudioModal } from './GeometryStudioModal';
import type { GeometryDocument } from '../utils/geometryFigures';
import { CourseShareModal } from './CourseShareModal';
import { TeacherDraftPad } from './TeacherDraftPad';
import { HandwritingLatexOverlay } from './HandwritingLatexOverlay';
import { LatexMathRenderer } from './LatexMathRenderer';
import { renderLatexBlockToImageDataUrl } from '../utils/canvasMathRenderer';
import { normalizeMathLatex } from '../utils/mathLatexDisambiguation';
import { BoardMultiPageViewer, getNormalizedBoardPages } from './BoardMultiPageViewer';
import { BoardVideoStage } from './BoardVideoStage';
import { VideoBoardPickerModal } from './VideoBoardPickerModal';
import {
  BoardDrawingControls,
  BoardDrawingOverlay,
  type BoardDrawingOverlayHandle,
} from './BoardDrawingOverlay';
import type { RenderedPdfBoardPage } from './PdfPagePickerModal';

const PdfPagePickerModal = React.lazy(() =>
  import('./PdfPagePickerModal').then((m) => ({ default: m.PdfPagePickerModal }))
);
import { VoiceNoteControls, VoiceNotePlayer } from './VoiceNoteControls';
import { TrainingParticipantsPanel } from './TrainingParticipantsPanel';
import { syncTrainingSessionToFirestore } from '../services/firebaseTrainerService';
import { auth } from '../firebase';
import { apiUrl, getPublicAppOrigin, wsUrl } from '../utils/serverUrl';
import type {
  PortalRole,
  StudentFormationRequestRecord,
  TrainingSessionRecord,
} from '../types/auth';

interface ClassroomArenaProps {
  portalRole: PortalRole;
  trainerAuthToken: string | null;
  prefillCourseRequest?: StudentFormationRequestRecord | null;
  onClearPrefillCourseRequest?: () => void;
  prefillJoinCode?: string | null;
  onClearPrefillJoinCode?: () => void;
  openFormationRequestsCount?: number;
  onOpenFormationRequests?: () => void;
  onFormationRequestUpdated?: () => void;
  onRequireTrainerAuth?: () => void;
  onOpenTrainerProfiles?: (opts?: { mode?: 'directory' | 'editor'; trainerId?: string | null }) => void;
  onOpenTutorialStudio?: () => void;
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
  prefillCourseRequest,
  onClearPrefillCourseRequest,
  prefillJoinCode,
  onClearPrefillJoinCode,
  openFormationRequestsCount = 0,
  onOpenFormationRequests,
  onFormationRequestUpdated,
  onRequireTrainerAuth,
  onOpenTrainerProfiles,
  onOpenTutorialStudio,
  onBackToSolo,
}) => {
  const isOnline = useOnlineStatus();
  const [participantId, setParticipantId] = useState<string>(() => getOrCreateParticipantId());
  const participantIdRef = useRef(participantId);
  participantIdRef.current = participantId;
  const trainerAuthTokenRef = useRef<string | null>(trainerAuthToken);
  trainerAuthTokenRef.current = trainerAuthToken;
  const linkedFormationRequestIdRef = useRef<string | null>(null);
  const onFormationRequestUpdatedRef = useRef(onFormationRequestUpdated);
  onFormationRequestUpdatedRef.current = onFormationRequestUpdated;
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
  const [classTitle, setClassTitle] = useState('Calcul littéral');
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
  const [invitedClassCode, setInvitedClassCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('class') || '').toUpperCase().slice(0, 4);
  });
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
  const audioPcmHandlerRef = useRef<
    ((fromId: string, sampleRate: number, pcmBase64: string) => void) | null
  >(null);
  const audioPeerResetHandlerRef = useRef<((peerId: string) => void) | null>(null);
  const videoSignalHandlerRef = useRef<
    ((fromId: string, signal: RtcSignalPayload) => void) | null
  >(null);
  const cameraFrameHandlerRef = useRef<
    ((fromId: string, frameData: string) => void) | null
  >(null);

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
  const [trainerAttendanceOpen, setTrainerAttendanceOpen] = useState(false);

  // Post-session student course rating state
  const activeStudentRatingReceiptRef = useRef<{
    ratingTicket: string;
    roomCode: string;
    courseTitle: string;
    teacherName: string;
    teacherCodeId: string | null;
  } | null>(null);
  const ratedRoomCodesRef = useRef<Set<string>>(new Set());
  const [pendingRatingSession, setPendingRatingSession] = useState<{
    ratingTicket: string;
    roomCode: string;
    courseTitle: string;
    teacherName: string;
    teacherCodeId: string | null;
  } | null>(() => {
    try {
      const saved = sessionStorage.getItem('sapiens_pending_rating_v1');
      if (!saved) return null;
      const parsed = JSON.parse(saved) as {
        ratingTicket?: string;
        roomCode?: string;
        courseTitle?: string;
        teacherName?: string;
        teacherCodeId?: string | null;
      };
      if (parsed?.ratingTicket && parsed?.roomCode) {
        return {
          ratingTicket: parsed.ratingTicket,
          roomCode: parsed.roomCode,
          courseTitle: parsed.courseTitle || 'Calcul littéral',
          teacherName: parsed.teacherName || 'Professeur',
          teacherCodeId: parsed.teacherCodeId ?? null,
        };
      }
    } catch {
      // ignore
    }
    return null;
  });
  const [ratingModalOpen, setRatingModalOpen] = useState(false);
  const [ratingStars, setRatingStars] = useState<number>(5);
  const [ratingComment, setRatingComment] = useState('');
  const [ratingSubmitting, setRatingSubmitting] = useState(false);
  const [ratingError, setRatingError] = useState<string | null>(null);

  // Mobile pane & teacher sub-tabs
  const [mobilePane, setMobilePane] = useState<'board' | 'work'>('board');
  const [teacherBoardView, setTeacherBoardView] = useState<'board' | 'draft'>('board');
  const boardSwipeRef = useRef<{ x: number; y: number } | null>(null);
  const [teacherTab, setTeacherTab] = useState<'submissions' | 'groups' | 'qa'>(
    'submissions'
  );
  const [visualExprModalOpen, setVisualExprModalOpen] = useState(false);
  const [geometryModalOpen, setGeometryModalOpen] = useState(false);
  const [savedGeometryDoc, setSavedGeometryDoc] = useState<GeometryDocument | null>(null);
  const [videoPickerModalOpen, setVideoPickerModalOpen] = useState(false);
  const [teacherMediaToken, setTeacherMediaToken] = useState<string | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [showHandwritingLatex, setShowHandwritingLatex] = useState(false);
  const [handwritingLaunchTarget, setHandwritingLaunchTarget] = useState<{
    block: BoardLatexBlock;
    tool: 'write' | 'draw';
  } | null>(null);
  const [editingLatexBlockId, setEditingLatexBlockId] = useState<string | null>(null);
  const [editingLatexDraft, setEditingLatexDraft] = useState('');
  const [copiedLatexId, setCopiedLatexId] = useState<string | null>(null);
  const [zoomDrawTool, setZoomDrawTool] = useState<BoardDrawingKind>('freehand');
  const [zoomDrawColor, setZoomDrawColor] = useState('#38BDF8');
  const [zoomDrawWidth, setZoomDrawWidth] = useState<number>(3.5);
  const [floorQueueCollapsed, setFloorQueueCollapsed] = useState(false);
  const [handQuestionOpen, setHandQuestionOpen] = useState(false);
  const [quickVoiceOpen, setQuickVoiceOpen] = useState(false);

  // Exercise upload, sub-group & private board targeting (teacher)
  const [exerciseTitleInput, setExerciseTitleInput] = useState('');
  const [boardTargetVisibility, setBoardTargetVisibility] = useState<BoardVisibility>('public');
  const [boardTargetGroupId, setBoardTargetGroupId] = useState<string>('');
  const [boardTargetStudentId, setBoardTargetStudentId] = useState<string>('');
  const [boardAppendMode, setBoardAppendMode] = useState<boolean>(false);
  const boardAppendOverrideRef = useRef<boolean | null>(null);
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

  // Lightbox image zoom state (supports multi-page flipping + teacher full-screen drawing annotations)
  const [zoomImage, setZoomImage] = useState<{
    src: string;
    caption: string;
    pages?: BoardPage[];
    index?: number;
    captionPrefix?: string;
    drawMode?: boolean;
    editContext?: {
      visibility: BoardVisibility;
      targetGroupId?: string;
      targetStudentId?: string;
    };
  } | null>(null);
  const [studentZoomDrawings, setStudentZoomDrawings] = useState<Record<string, BoardDrawingStroke[]>>({});
  const [submittingZoomAnnotation, setSubmittingZoomAnnotation] = useState(false);
  const lightboxDrawingRef = useRef<BoardDrawingOverlayHandle | null>(null);

  useEffect(() => {
    setStudentZoomDrawings({});
  }, [room?.code]);

  const submitCompositeAnnotatedBoard = async (
    baseSrc: string,
    drawingsToComposite: BoardDrawingStroke[],
    studentStrokeCount: number
  ): Promise<boolean> => {
    if (submittingZoomAnnotation) return false;
    if (studentStrokeCount <= 0) {
      showToast(
        'Entoure ou souligne d’abord une partie du tableau avant d’envoyer au professeur.',
        'info'
      );
      return false;
    }
    setSubmittingZoomAnnotation(true);
    try {
      const finalImageData = await compositeAnnotatedImage(baseSrc, drawingsToComposite);
      submitAnswerImage(finalImageData, 'Copie annotée envoyée au professeur !');
      return true;
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Impossible d’enregistrer les annotations pour l’envoi.',
        'danger'
      );
      return false;
    } finally {
      setSubmittingZoomAnnotation(false);
    }
  };

  const openZoomForPages = (
    pages: BoardPage[],
    index: number,
    captionPrefix?: string,
    startInDrawMode = false,
    editContext?: {
      visibility: BoardVisibility;
      targetGroupId?: string;
      targetStudentId?: string;
    }
  ) => {
    const safeIdx = Math.max(0, Math.min(pages.length - 1, index));
    const pg = pages[safeIdx];
    if (!pg) return;
    try {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch {
      // ignore
    }
    setZoomImage({
      src: pg.imageData,
      caption: captionPrefix ? `${captionPrefix} · ${pg.title}` : pg.title,
      pages,
      index: safeIdx,
      captionPrefix,
      drawMode: startInDrawMode,
      editContext,
    });
  };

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
  const boardPdfInputRef = useRef<HTMLInputElement | null>(null);
  const [pdfPickerState, setPdfPickerState] = useState<{
    file: File;
    defaultAppend: boolean;
  } | null>(null);
  const answerCameraInputRef = useRef<HTMLInputElement | null>(null);
  const answerGalleryInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(PSEUDO_KEY, userName);
    } catch {
      // Ignore storage error
    }
  }, [userName]);

  useEffect(() => {
    if (!prefillCourseRequest) return;
    const title = `${prefillCourseRequest.subject} : ${prefillCourseRequest.lessonTitle}`.slice(0, 60);
    setClassTitle(title);
    setCreateOpenClass(true);
    linkedFormationRequestIdRef.current = prefillCourseRequest.id;
    setToast({
      text: `Séance pré-remplie pour « ${prefillCourseRequest.lessonTitle} ». Cliquez sur Ouvrir un cours pour la lancer !`,
      tone: 'success',
    });
    onClearPrefillCourseRequest?.();
  }, [prefillCourseRequest, onClearPrefillCourseRequest]);

  useEffect(() => {
    if (!prefillJoinCode) return;
    const clean = prefillJoinCode.trim().toUpperCase().slice(0, 4);
    if (clean) {
      setJoinCode(clean);
      setInvitedClassCode(clean);
      setToast({
        text: `Code de classe ${clean} prêt ! Entrez votre nom et cliquez sur Accéder au cours.`,
        tone: 'info',
      });
    }
    onClearPrefillJoinCode?.();
  }, [prefillJoinCode, onClearPrefillJoinCode]);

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
    turnProvider,
    forceTurnRelay,
    toggleForceTurnRelay,
    toggleMic,
    resetAudioPeers,
    getMixedRecordingStream,
    releaseMixedRecordingStream,
    handleIncomingSignal,
    handleIncomingAudioPcm,
    handlePeerReset,
    stopAllAudio,
  } = useClassroomAudio({
    roomCode: room?.code ?? null,
    myId: participantId,
    canSpeak: myRole === 'teacher' || Boolean(me?.canSpeak),
    directPeerId: myRole === 'student' && !room?.freeMic ? (room?.teacherId ?? null) : null,
    participants: room?.participants ?? [],
    sendWs,
  });

  const {
    localCameraStream,
    remoteCameraStream,
    fallbackCameraFrame,
    cameraStarting,
    cameraError,
    setCameraError,
    mirrored: localCameraMirrored,
    hasMultipleCameras,
    startCamera,
    stopCamera,
    switchCamera,
    toggleMirrored,
    handleIncomingVideoSignal,
    handleIncomingCameraFrame,
    stopAllVideo,
  } = useClassroomVideoBroadcast({
    roomCode: room?.code ?? null,
    myId: participantId,
    isTeacher: myRole === 'teacher',
    teacherId: room?.teacherId ?? null,
    boardVideo: room?.boardVideo ?? null,
    participants: room?.participants ?? [],
    sendWs,
  });

  useEffect(() => {
    if (!cameraError) return;
    setErrorBanner(cameraError);
    setCameraError(null);
  }, [cameraError, setCameraError]);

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
    roomTitle: 'Calcul littéral',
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

  const [latexFullscreenOpen, setLatexFullscreenOpen] = useState(false);
  const [latexZoomLevel, setLatexZoomLevel] = useState<'normal' | 'large' | 'xlarge'>('large');
  const [recordingModalOpen, setRecordingModalOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (latexFullscreenOpen) setLatexFullscreenOpen(false);
        if (recordingModalOpen) setRecordingModalOpen(false);
        if (trainerAttendanceOpen) setTrainerAttendanceOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [latexFullscreenOpen, recordingModalOpen, trainerAttendanceOpen]);

  audioSignalHandlerRef.current = handleIncomingSignal;
  audioPcmHandlerRef.current = handleIncomingAudioPcm;
  audioPeerResetHandlerRef.current = handlePeerReset;
  videoSignalHandlerRef.current = handleIncomingVideoSignal;
  cameraFrameHandlerRef.current = handleIncomingCameraFrame;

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

          if (msg.role === 'student' && msg.ratingTicket) {
            setTeacherMediaToken(null);
            const receipt = {
              ratingTicket: msg.ratingTicket,
              roomCode: msg.roomCode,
              courseTitle: msg.courseTitle || 'Calcul littéral',
              teacherName: msg.teacherName || 'Professeur',
              teacherCodeId: msg.teacherCodeId ?? null,
            };
            activeStudentRatingReceiptRef.current = receipt;
          } else if (msg.role === 'teacher') {
            if (msg.teacherMediaToken) {
              setTeacherMediaToken(msg.teacherMediaToken);
            }
            activeStudentRatingReceiptRef.current = null;
            const linkedReqId = linkedFormationRequestIdRef.current;
            const authTok = trainerAuthTokenRef.current;
            if (linkedReqId && authTok) {
              linkedFormationRequestIdRef.current = null;
              fetch(apiUrl(`/api/trainer/formation-requests/${encodeURIComponent(linkedReqId)}/respond`), {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${authTok}`,
                },
                body: JSON.stringify({
                  status: 'scheduled',
                  roomCode: msg.roomCode,
                }),
              })
                .then(() => {
                  onFormationRequestUpdatedRef.current?.();
                })
                .catch(() => {
                  // Ignore network failure while updating request badge
                });
            }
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
          const closedWasStudent = roleRef.current === 'student';
          const fallbackReceipt = activeStudentRatingReceiptRef.current;
          const closedTicket = msg.ratingTicket || fallbackReceipt?.ratingTicket || null;
          const closedCode = msg.roomCode || fallbackReceipt?.roomCode || null;
          if (
            closedWasStudent &&
            closedTicket &&
            closedCode &&
            !ratedRoomCodesRef.current.has(closedCode)
          ) {
            const nextPending = {
              ratingTicket: closedTicket,
              roomCode: closedCode,
              courseTitle: msg.courseTitle || fallbackReceipt?.courseTitle || 'Calcul littéral',
              teacherName: msg.teacherName || fallbackReceipt?.teacherName || 'Professeur',
              teacherCodeId: msg.teacherCodeId ?? fallbackReceipt?.teacherCodeId ?? null,
            };
            setPendingRatingSession(nextPending);
            try {
              sessionStorage.setItem('sapiens_pending_rating_v1', JSON.stringify(nextPending));
            } catch {
              // ignore
            }
            setRatingStars(5);
            setRatingComment('');
            setRatingError(null);
            setRatingModalOpen(true);
          }
          activeStudentRatingReceiptRef.current = null;
          activeRoomCodeRef.current = null;
          roleRef.current = null;
          setMyRole(null);
          setTeacherMediaToken(null);
          setVideoPickerModalOpen(false);
          setRoom(null);
          stopAllAudio();
          stopAllVideo();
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

        if (msg.type === 'class:audio_pcm') {
          audioPcmHandlerRef.current?.(msg.fromId, msg.sampleRate, msg.pcmBase64);
          return;
        }

        if (msg.type === 'class:rtc_reset') {
          audioPeerResetHandlerRef.current?.(msg.participantId);
          return;
        }

        if (msg.type === 'class:video_signal') {
          videoSignalHandlerRef.current?.(msg.fromId, msg.signal);
          return;
        }

        if (msg.type === 'class:camera_frame') {
          cameraFrameHandlerRef.current?.(msg.fromId, msg.frameData);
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
          if (
            activeStudentRatingReceiptRef.current &&
            activeStudentRatingReceiptRef.current.roomCode === nextRoom.code
          ) {
            activeStudentRatingReceiptRef.current = {
              ...activeStudentRatingReceiptRef.current,
              courseTitle: nextRoom.title || activeStudentRatingReceiptRef.current.courseTitle,
              teacherName: nextRoom.teacherName || activeStudentRatingReceiptRef.current.teacherName,
            };
          }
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

    void unlockPlayback();
    const cleanName = userName.trim() || 'Professeur';
    if (!userName.trim()) setUserName(cleanName);
    sendWs({
      type: 'class:create',
      participantId,
      name: cleanName,
      title: classTitle.trim() || 'Calcul littéral',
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
    void unlockPlayback();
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
    void unlockPlayback();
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
    void unlockPlayback();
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
    const leavingRole = myRole;
    const receipt = activeStudentRatingReceiptRef.current;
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
    setTeacherMediaToken(null);
    setVideoPickerModalOpen(false);
    stopAllAudio();
    stopAllVideo();
    if (leavingRole !== 'teacher') {
      fetch(apiUrl('/api/classroom/logout'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      }).catch(() => {});
      if (receipt && !ratedRoomCodesRef.current.has(receipt.roomCode)) {
        setPendingRatingSession(receipt);
        try {
          sessionStorage.setItem('sapiens_pending_rating_v1', JSON.stringify(receipt));
        } catch {
          // ignore
        }
        setRatingStars(5);
        setRatingComment('');
        setRatingError(null);
        setRatingModalOpen(true);
      }
    }
    activeStudentRatingReceiptRef.current = null;
    sendWs({ type: 'class:list_open' });
  };

  const handleSubmitCourseRating = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingRatingSession) return;
    setRatingSubmitting(true);
    setRatingError(null);
    try {
      const res = await fetch(apiUrl('/api/classroom/ratings'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          ratingTicket: pendingRatingSession.ratingTicket,
          rating: ratingStars,
          comment: ratingComment.trim(),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setRatingError(data.error || 'Impossible d’enregistrer la note pour le moment.');
        setRatingSubmitting(false);
        return;
      }
      ratedRoomCodesRef.current.add(pendingRatingSession.roomCode);
      setPendingRatingSession(null);
      try {
        sessionStorage.removeItem('sapiens_pending_rating_v1');
      } catch {
        // ignore
      }
      setRatingModalOpen(false);
      setRatingComment('');
      showToast('Merci ! Votre note de cours a bien été enregistrée.', 'success');
    } catch {
      setRatingError('Connexion au serveur impossible pour enregistrer la note.');
    } finally {
      setRatingSubmitting(false);
    }
  };

  // Teacher explicitly terminates the classroom session
  const handleCloseClass = () => {
    if (!room) return;
    if (auth.currentUser?.emailVerified && room.teacherCodeId?.startsWith('fb-')) {
      const now = Date.now();
      const groupNameById = new Map((room.groups || []).map((g) => [g.id, g.name]));
      const subByStudent = new Map((room.submissions || []).map((s) => [s.studentId, s]));
      const snapshot: TrainingSessionRecord = {
        roomCode: room.code,
        courseTitle: room.title || 'Calcul littéral',
        teacherName: room.teacherName || 'Formateur',
        teacherCodeId: room.teacherCodeId ?? null,
        isOpen: Boolean(room.isOpen),
        startedAt: room.createdAt ?? room.participants[0]?.joinedAt ?? now,
        endedAt: now,
        status: 'completed',
        plannedDurationMin: room.plannedDurationMin ?? null,
        attendees: room.participants
          .filter((p) => p.role === 'student')
          .map((p) => {
            const sub = subByStudent.get(p.id);
            const joinedAt = p.joinedAt || now;
            const lastSeenAt = Math.max(joinedAt, p.lastSeenAt ?? now);
            const msgQuestions = (room.messages || [])
              .filter((m) => m.senderId === p.id && m.senderRole === 'student' && m.text.trim())
              .map((m) => m.text.trim());
            const allQuestions = Array.from(
              new Set([...(p.handQuestionsHistory || []), p.handQuestion, ...msgQuestions].filter(Boolean))
            ).slice(0, 15);
            return {
              participantId: p.id,
              studentName: p.name || 'Élève',
              groupName: (p.groupId ? groupNameById.get(p.groupId) : null) ?? sub?.groupName ?? null,
              joinedAt,
              lastSeenAt,
              durationMinutes: Math.max(1, Math.round((lastSeenAt - joinedAt) / 60_000)),
              presenceConfirmed: Boolean(p.lastPresenceAckAt),
              lastPresenceAckAt: p.lastPresenceAckAt ?? null,
              screenAwayCount: p.screenAwayCount ?? 0,
              handRaisedCount: p.handRaisedCount ?? (p.handRaised ? 1 : 0),
              questions: allQuestions,
              spokeInClass: Boolean(p.spokeInClass || p.micActive),
              submittedCopy: Boolean(sub),
              submissionStatus: sub ? sub.status : 'none',
              grade: sub ? sub.grade : '',
              remark: sub ? sub.remark : '',
              rating: null,
              ratingComment: '',
            };
          }),
      };
      void syncTrainingSessionToFirestore(snapshot).catch(() => {});
    }
    sendWs({ type: 'class:close', roomCode: room.code });
    setConfirmCloseClass(false);
    setClassMenuOpen(false);
    setTeacherBoardView('board');
    activeRoomCodeRef.current = null;
    roleRef.current = null;
    setMyRole(null);
    setTeacherMediaToken(null);
    setVideoPickerModalOpen(false);
    setRoom(null);
    stopAllAudio();
    stopAllVideo();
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

  const publishBoardImage = (
    imageData: string,
    defaultTitle = 'Exercice au tableau',
    forceAppend?: boolean
  ) => {
    if (!room) return;
    if (boardTargetVisibility === 'group' && !boardTargetGroupId) {
      setErrorBanner('Crée ou choisis un sous-groupe destinataire pour cet exercice.');
      return;
    }
    if (boardTargetVisibility === 'private' && !boardTargetStudentId) {
      setErrorBanner('Choisis l’élève destinataire du tableau privé.');
      return;
    }
    const existingTarget =
      boardTargetVisibility === 'group'
        ? room.groupExercises?.[boardTargetGroupId]
        : boardTargetVisibility === 'private'
          ? room.privateExercises?.[boardTargetStudentId]
          : room.exercise;
    const override = boardAppendOverrideRef.current;
    boardAppendOverrideRef.current = null;
    const shouldAppend =
      typeof forceAppend === 'boolean'
        ? forceAppend
        : override !== null
          ? override
          : boardAppendMode && Boolean(existingTarget);

    sendWs({
      type: 'class:set_exercise',
      roomCode: room.code,
      title: exerciseTitleInput.trim() || defaultTitle,
      imageData,
      append: shouldAppend,
      visibility: boardTargetVisibility,
      targetGroupId: boardTargetVisibility === 'group' ? boardTargetGroupId : undefined,
      targetStudentId: boardTargetVisibility === 'private' ? boardTargetStudentId : undefined,
    });
  };

  const handleToggleLiveCamera = async () => {
    if (!room || myRole !== 'teacher') return;
    if (room.boardVideo?.kind === 'camera') {
      sendWs({ type: 'class:clear_board_video', roomCode: room.code });
      stopCamera();
      return;
    }
    const res = await startCamera();
    if (!res.ok) return;
    sendWs({
      type: 'class:set_board_video',
      roomCode: room.code,
      kind: 'camera',
      facingMode: res.facingMode,
      mirrored: res.mirrored,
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

  const submitAnswerImage = (imageData: string, toastMessage = 'Ta photo a été envoyée au professeur !') => {
    if (!room) return;
    const sent = sendWs({
      type: 'class:submit_answer',
      roomCode: room.code,
      imageData,
    });
    if (sent) {
      showToast(toastMessage, 'success');
    }
  };

  const handleFileInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'board' | 'answer'
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) {
      if (target === 'board') boardAppendOverrideRef.current = null;
      return;
    }

    if (target === 'board') {
      const pdfFile = files.find(
        (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
      );
      if (pdfFile) {
        if (!room) {
          boardAppendOverrideRef.current = null;
          return;
        }
        if (boardTargetVisibility === 'group' && !boardTargetGroupId) {
          boardAppendOverrideRef.current = null;
          setErrorBanner('Crée ou choisis un sous-groupe destinataire avant d’importer un PDF.');
          return;
        }
        if (boardTargetVisibility === 'private' && !boardTargetStudentId) {
          boardAppendOverrideRef.current = null;
          setErrorBanner('Choisis l’élève destinataire avant d’importer un PDF.');
          return;
        }
        const existingTarget =
          boardTargetVisibility === 'group'
            ? room.groupExercises?.[boardTargetGroupId]
            : boardTargetVisibility === 'private'
              ? room.privateExercises?.[boardTargetStudentId]
              : room.exercise;
        const override = boardAppendOverrideRef.current;
        boardAppendOverrideRef.current = null;
        const shouldAppend =
          override !== null ? override : boardAppendMode && Boolean(existingTarget);
        setPdfPickerState({ file: pdfFile, defaultAppend: shouldAppend });
        return;
      }
    }

    if (target === 'board' && files.length > 1) {
      if (!room) return;
      if (boardTargetVisibility === 'group' && !boardTargetGroupId) {
        boardAppendOverrideRef.current = null;
        setErrorBanner('Crée ou choisis un sous-groupe destinataire avant d’importer plusieurs pages.');
        return;
      }
      if (boardTargetVisibility === 'private' && !boardTargetStudentId) {
        boardAppendOverrideRef.current = null;
        setErrorBanner('Choisis l’élève destinataire avant d’importer plusieurs pages.');
        return;
      }
      setCompressingBoard(true);
      try {
        const selectedFiles = files.slice(0, 15);
        const existingTarget =
          boardTargetVisibility === 'group'
            ? room.groupExercises?.[boardTargetGroupId]
            : boardTargetVisibility === 'private'
              ? room.privateExercises?.[boardTargetStudentId]
              : room.exercise;
        const firstOverride = boardAppendOverrideRef.current;
        boardAppendOverrideRef.current = null;
        const firstAppend =
          firstOverride !== null ? firstOverride : boardAppendMode && Boolean(existingTarget);
        const baseTitle = exerciseTitleInput.trim();
        let uploadedCount = 0;

        for (let i = 0; i < selectedFiles.length; i += 1) {
          const compressed = await compressImageFile(selectedFiles[i], {
            maxDimension: 1400,
            quality: 0.82,
          });
          const pageTitle = baseTitle
            ? `${baseTitle} (${i + 1})`
            : `Page ${i + 1}`;
          sendWs({
            type: 'class:set_exercise',
            roomCode: room.code,
            title: pageTitle,
            imageData: compressed,
            append: i === 0 ? firstAppend : true,
            visibility: boardTargetVisibility,
            targetGroupId: boardTargetVisibility === 'group' ? boardTargetGroupId : undefined,
            targetStudentId: boardTargetVisibility === 'private' ? boardTargetStudentId : undefined,
          });
          uploadedCount += 1;
        }
        if (uploadedCount > 0) {
          showToast(`${uploadedCount} pages ajoutées au tableau !`, 'success');
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : 'Impossible de charger ces images.'
        );
      } finally {
        setCompressingBoard(false);
      }
      return;
    }

    const file = files[0];
    if (target === 'board') setCompressingBoard(true);
    else setCompressingAnswer(true);

    try {
      const compressed = await compressImageFile(file, {
        maxDimension: target === 'board' ? 1400 : 1280,
        quality: 0.82,
      });
      setEditorState({ mode: target, src: compressed });
    } catch (err) {
      if (target === 'board') boardAppendOverrideRef.current = null;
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

  const handleToggleFreeMic = () => {
    if (!room) return;
    sendWs({
      type: 'class:set_free_mic',
      roomCode: room.code,
      enabled: !room.freeMic,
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

  const trainerAttendanceModal =
    portalRole === 'trainer' && trainerAttendanceOpen ? (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trainer-attendance-modal-title"
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-6"
      >
        <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-[#131C31] border border-[#26334D] text-[#F8FAFC] overflow-hidden shadow-2xl">
          <div className="px-5 py-4 border-b border-[#1E293B] flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <UserCheck className="w-5 h-5 text-[#34D399] shrink-0" />
              <div className="min-w-0">
                <h2
                  id="trainer-attendance-modal-title"
                  className="text-base sm:text-lg font-display font-bold truncate"
                >
                  Suivi des formations &amp; participants
                </h2>
                <p className="text-xs text-[#94A3B8] truncate">
                  Liste des apprenants ayant suivi vos cours, assiduité, copies, remarques et évaluations
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTrainerAttendanceOpen(false)}
              aria-label="Fermer"
              className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E293B] transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="p-4 sm:p-5 overflow-y-auto">
            <TrainingParticipantsPanel mode="trainer" authToken={trainerAuthToken} />
          </div>
        </div>
      </div>
    ) : null;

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
            {portalRole === 'trainer' && onOpenTutorialStudio
              ? 'La salle en direct nécessite Internet. Vous pouvez créer des vidéos explicatives hors ligne avec le Générateur de Tuto.'
              : 'La salle virtuelle nécessite une connexion Internet. Le mode Solo reste disponible hors ligne.'}
          </p>
          <div className="space-y-2.5">
            {portalRole === 'trainer' && onOpenTutorialStudio && (
              <button
                type="button"
                onClick={onOpenTutorialStudio}
                className="w-full py-2.5 px-4 rounded-xl bg-[#7C3AED] hover:bg-[#8B5CF6] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Video className="w-4 h-4" />
                <span>Ouvrir le Générateur de Tuto (hors ligne)</span>
              </button>
            )}
            <button
              type="button"
              onClick={onBackToSolo}
              className="w-full py-2.5 px-4 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Retour au mode Solo
            </button>
          </div>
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

          {portalRole !== 'trainer' && pendingRatingSession && !ratingModalOpen && (
            <div className="rounded-2xl bg-[#451A03]/45 border border-[#F59E0B]/55 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Star className="w-5 h-5 text-[#FBBF24] fill-[#FBBF24] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-[#FEF3C7] truncate">
                    Comment était le cours « {pendingRatingSession.courseTitle} » ?
                  </div>
                  <div className="text-[11px] text-[#FDE68A]/85 truncate">
                    Avec {pendingRatingSession.teacherName} · Ajoutez une note en 5 secondes
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setRatingError(null);
                    setRatingModalOpen(true);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#D97706] hover:bg-[#F59E0B] text-white text-xs font-bold cursor-pointer"
                >
                  Noter le cours
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingRatingSession(null);
                    try {
                      sessionStorage.removeItem('sapiens_pending_rating_v1');
                    } catch {
                      // ignore
                    }
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-[#0B1120] border border-[#334155] text-[#94A3B8] hover:text-white text-xs cursor-pointer"
                >
                  Fermer
                </button>
              </div>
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

          {/* Teacher Create (visible only to trainers) */}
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
                      Tableaux public &amp; privés, chrono, annotations, audio &amp; lien de partage direct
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
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => setResumeOpen((p) => !p)}
                    className="py-2 px-3 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#26334D] text-xs font-semibold text-[#38BDF8] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span>Reprendre (Code + PIN)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrainerAttendanceOpen(true)}
                    className="py-2 px-3 rounded-xl bg-[#064E3B]/45 hover:bg-[#065F46]/70 border border-[#34D399]/45 text-xs font-semibold text-[#A7F3D0] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                    <span>Suivi &amp; Participants</span>
                  </button>
                  {onOpenTrainerProfiles && (
                    <button
                      type="button"
                      onClick={() => onOpenTrainerProfiles({ mode: 'editor' })}
                      className="py-2 px-3 rounded-xl bg-[#2E1065]/40 hover:bg-[#4C1D95]/60 border border-[#A78BFA]/45 text-xs font-semibold text-[#DDD6FE] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Youtube className="w-3.5 h-3.5 text-[#EF4444] shrink-0" />
                      <span>Mon profil &amp; vidéos</span>
                    </button>
                  )}
                  {onOpenFormationRequests && (
                    <button
                      type="button"
                      onClick={onOpenFormationRequests}
                      className="py-2 px-3 rounded-xl bg-[#0C4A6E]/45 hover:bg-[#0C4A6E]/75 border border-[#38BDF8]/45 text-xs font-semibold text-[#BAE6FD] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Lightbulb className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                      <span>
                        Demandes élèves
                        {openFormationRequestsCount > 0 ? ` (${openFormationRequestsCount})` : ''}
                      </span>
                    </button>
                  )}
                </div>
                {onOpenTutorialStudio && (
                  <button
                    type="button"
                    onClick={onOpenTutorialStudio}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#1E1B4B]/70 hover:bg-[#312E81]/80 border border-[#818CF8]/45 text-xs sm:text-sm font-bold text-[#E0E7FF] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Video className="w-4 h-4 text-[#A5B4FC] shrink-0" />
                    <span>Générateur de Tuto Vidéo (fonctionne aussi hors ligne)</span>
                  </button>
                )}
              </div>
            </form>
          )}

          {/* Direct Invite Link Banner (when arriving via /?class=CODE) */}
          {portalRole !== 'trainer' && invitedClassCode.length >= 4 && (
            <div className="rounded-2xl bg-[#0C4A6E]/45 border border-[#38BDF8]/65 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#0284C7] text-white flex items-center justify-center shrink-0">
                  <Link2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-[#F8FAFC]">
                    Invitation directe au cours <span className="font-mono text-[#38BDF8]">{invitedClassCode}</span>
                  </div>
                  <div className="text-xs text-[#BAE6FD] truncate">
                    Entrez votre prénom ci-dessus puis cliquez pour entrer immédiatement.
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={!wsConnected}
                onClick={() => handleJoinOpenClass(invitedClassCode)}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#059669] hover:bg-[#10B981] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Accéder au cours</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Featured Open Classrooms Directory (No Access Code Required) */}
          <div className="rounded-2xl bg-[#131C31] border-2 border-[#10B981]/45 p-5 sm:p-6 space-y-4 shadow-xl shadow-black/25">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#064E3B]/75 border border-[#34D399]/50 flex items-center justify-center shrink-0">
                  <Globe className="w-5 h-5 text-[#34D399]" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-display font-bold text-[#F8FAFC]">
                    Accéder au cours (cours ouverts sans code)
                  </h2>
                  <p className="text-xs text-[#94A3B8]">
                    Rejoignez un cours en direct en un clic · {openClassrooms.length} cours disponible{openClassrooms.length > 1 ? 's' : ''}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onOpenFormationRequests && portalRole !== 'trainer' && (
                  <button
                    type="button"
                    onClick={onOpenFormationRequests}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0C4A6E]/60 hover:bg-[#0284C7] border border-[#38BDF8]/45 text-xs font-semibold text-[#BAE6FD] hover:text-white cursor-pointer"
                  >
                    <Lightbulb className="w-3.5 h-3.5" />
                    <span>
                      Demander une formation
                      {openFormationRequestsCount > 0 ? ` (${openFormationRequestsCount})` : ''}
                    </span>
                  </button>
                )}
                {onOpenTrainerProfiles && (
                  <button
                    type="button"
                    onClick={() => onOpenTrainerProfiles({ mode: 'directory', trainerId: null })}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] hover:border-[#38BDF8] text-xs font-semibold text-[#E2E8F0] cursor-pointer"
                  >
                    <Youtube className="w-3.5 h-3.5 text-[#EF4444]" />
                    <span>Profils formateurs &amp; vidéos</span>
                  </button>
                )}
              </div>
            </div>

            {openClassrooms.length > 0 && userName.trim().length < 2 && (
              <div className="rounded-xl bg-[#451A03]/55 border border-[#F59E0B]/50 px-3.5 py-2 text-xs font-medium text-[#FDE68A]">
                Indique d&apos;abord ton nom ou prénom en haut de la page pour pouvoir entrer dans un cours ouvert.
              </div>
            )}

            {openClassrooms.length === 0 ? (
              <div className="rounded-xl bg-[#0B1120]/70 border border-[#26334D] p-5 text-center space-y-1.5">
                <p className="text-sm font-semibold text-[#CBD5E1]">
                  Aucun cours ouvert sans code pour le moment.
                </p>
                <p className="text-xs text-[#94A3B8]">
                  Dès qu&apos;un formateur ouvre un cours public, il apparaît ici automatiquement.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {openClassrooms.map((cls) => {
                  const isUpcoming = Boolean(cls.scheduledStartAt && cls.scheduledStartAt > nowMs);
                  return (
                    <div
                      key={cls.code}
                      className="rounded-2xl bg-gradient-to-br from-[#0F1B33] to-[#0B1120] border border-[#2D3E5E] hover:border-[#34D399]/75 p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-lg shadow-black/25 transition-colors"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-base sm:text-lg font-display font-bold text-[#F8FAFC] leading-snug">
                              {cls.title}
                            </div>
                            <div className="text-xs text-[#94A3B8] mt-1 flex flex-wrap items-center gap-1.5">
                              <span>{cls.teacherName}</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                {cls.studentCount} élève{cls.studentCount > 1 ? 's' : ''}
                              </span>
                              {cls.plannedDurationMin && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{formatCourseDuration(cls.plannedDurationMin)}</span>
                                </>
                              )}
                              {onOpenTrainerProfiles && cls.teacherCodeId && (
                                <>
                                  <span aria-hidden="true">·</span>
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
                                </>
                              )}
                            </div>
                          </div>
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

          {/* Compact Join with Code Card at the bottom */}
          <form
            onSubmit={handleJoinClass}
            className="rounded-xl bg-[#131C31]/80 border border-[#26334D] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <KeyRound className="w-4 h-4 text-[#94A3B8] shrink-0" />
              <div className="min-w-0">
                <label
                  htmlFor="class-code-input"
                  className="block text-xs font-semibold text-[#E2E8F0]"
                >
                  Accéder au cours avec un code privé
                </label>
                <p className="text-[11px] text-[#94A3B8] truncate">
                  Si votre professeur vous a transmis un code à 4 caractères
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                id="class-code-input"
                type="text"
                maxLength={4}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="K4M9"
                className="w-28 px-3 py-2 rounded-lg bg-[#0B1120] border border-[#334155] focus:border-[#34D399] outline-none font-mono text-sm font-bold tracking-[0.2em] text-center text-[#F8FAFC] uppercase placeholder:text-[#475569] placeholder:tracking-normal"
              />
              <button
                type="submit"
                disabled={!wsConnected}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-[#1E293B] hover:bg-[#059669] border border-[#334155] hover:border-[#34D399] disabled:opacity-50 text-xs sm:text-sm font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <span>Accéder avec le code</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>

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

        {/* Post-Session Student Course Rating Modal */}
        {ratingModalOpen && pendingRatingSession && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="course-rating-modal-title"
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <form
              onSubmit={handleSubmitCourseRating}
              className="w-full max-w-md rounded-2xl bg-[#131C31] border border-[#334155] shadow-2xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#FBBF24]">
                    <Star className="w-3.5 h-3.5 fill-[#FBBF24]" />
                    <span>Évaluation de la séance</span>
                  </span>
                  <h2
                    id="course-rating-modal-title"
                    className="text-lg font-display font-bold text-[#F8FAFC] mt-0.5"
                  >
                    {pendingRatingSession.courseTitle}
                  </h2>
                  <p className="text-xs text-[#94A3B8]">
                    Formateur : {pendingRatingSession.teacherName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRatingModalOpen(false)}
                  aria-label="Fermer"
                  className="p-1.5 rounded-lg bg-[#0B1120] border border-[#334155] text-[#94A3B8] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3.5 space-y-2 text-center">
                <div className="text-xs font-semibold text-[#CBD5E1]">
                  Quelle note donnez-vous à ce cours ?
                </div>
                <div className="flex items-center justify-center gap-2">
                  {[1, 2, 3, 4, 5].map((value) => {
                    const active = value <= ratingStars;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setRatingStars(value)}
                        aria-label={`${value} étoile${value > 1 ? 's' : ''}`}
                        className="p-1.5 rounded-lg hover:bg-[#1E293B] transition-transform active:scale-95 cursor-pointer"
                      >
                        <Star
                          className={`w-8 h-8 transition-colors ${
                            active
                              ? 'text-[#FBBF24] fill-[#FBBF24]'
                              : 'text-[#475569]'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
                <div className="text-xs font-bold text-[#FDE68A]">
                  {ratingStars === 5
                    ? '5/5 · Excellent cours !'
                    : ratingStars === 4
                      ? '4/5 · Très bien'
                      : ratingStars === 3
                        ? '3/5 · Bien'
                        : ratingStars === 2
                          ? '2/5 · Passable'
                          : '1/5 · À améliorer'}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="course-rating-comment"
                  className="text-xs font-semibold text-[#CBD5E1]"
                >
                  Votre avis (optionnel) :
                </label>
                <textarea
                  id="course-rating-comment"
                  rows={3}
                  maxLength={350}
                  value={ratingComment}
                  onChange={(e) => setRatingComment(e.target.value)}
                  placeholder="Explications claires, rythme, exercices…"
                  className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-xs sm:text-sm text-[#F8FAFC] resize-none"
                />
                <div className="text-[10px] text-[#64748B] text-right tabular-nums">
                  {ratingComment.length}/350
                </div>
              </div>

              {ratingError && (
                <div className="px-3 py-2 rounded-xl bg-[#450A0A]/80 border border-[#DC2626]/60 text-xs text-[#FECACA]">
                  {ratingError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRatingModalOpen(false)}
                  className="px-3.5 py-2 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
                >
                  Plus tard
                </button>
                <button
                  type="submit"
                  disabled={ratingSubmitting}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#D97706] to-[#F59E0B] hover:from-[#F59E0B] hover:to-[#FBBF24] disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Star className="w-3.5 h-3.5 fill-current" />
                  <span>{ratingSubmitting ? 'Envoi…' : 'Envoyer ma note'}</span>
                </button>
              </div>
            </form>
          </div>
        )}
        {trainerAttendanceModal}
      </div>
    );
  }

  const isTeacher = myRole === 'teacher';
  const groupBoardsList = Object.values(room.groupExercises || {});
  const privateBoardsList = Object.values(room.privateExercises || {});
  const studentDisplayExercise = !isTeacher
    ? room.privateExercise || room.groupExercise || room.exercise
    : room.exercise;
  const boardLatexBlocks: BoardLatexBlock[] = room.boardLatexBlocks ?? [];
  const upsertBoardLatexBlock = (blockId: string, latex: string) => {
    if (!isTeacher) return;
    const normalized = normalizeMathLatex(latex);
    sendWs({
      type: 'class:upsert_board_latex',
      roomCode: room.code,
      blockId,
      latex: normalized,
    });
  };
  const deleteBoardLatexBlock = (blockId: string) => {
    if (!isTeacher) return;
    sendWs({
      type: 'class:delete_board_latex',
      roomCode: room.code,
      blockId,
    });
  };
  const setBoardLatexDrawings = (blockId: string, drawings: BoardDrawingStroke[]) => {
    if (!isTeacher) return;
    sendWs({
      type: 'class:set_board_drawings',
      roomCode: room.code,
      targetKind: 'latex',
      blockId,
      drawings,
    });
  };
  const setBoardPageDrawings = (
    visibility: BoardVisibility,
    pageIndex: number,
    drawings: BoardDrawingStroke[],
    targetGroupId?: string,
    targetStudentId?: string
  ) => {
    if (!isTeacher) return;
    sendWs({
      type: 'class:set_board_drawings',
      roomCode: room.code,
      targetKind: 'page',
      visibility,
      pageIndex,
      drawings,
      ...(targetGroupId ? { targetGroupId } : {}),
      ...(targetStudentId ? { targetStudentId } : {}),
    });
  };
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

  const snapshotPages = studentDisplayExercise
    ? getNormalizedBoardPages(studentDisplayExercise)
    : [];
  const snapshotPageIdx = studentDisplayExercise
    ? Math.max(
        0,
        Math.min(
          snapshotPages.length - 1,
          typeof studentDisplayExercise.activePageIndex === 'number'
            ? studentDisplayExercise.activePageIndex
            : 0
        )
      )
    : 0;
  const snapshotActivePage = snapshotPages[snapshotPageIdx];
  const snapshotTeacherDrawings = snapshotActivePage?.drawings ?? [];
  const snapshotStudentOwnDrawings =
    !isTeacher && snapshotActivePage
      ? studentZoomDrawings[`${snapshotActivePage.id}-${snapshotPageIdx}`] ?? []
      : [];
  const snapshotCombinedDrawings =
    snapshotStudentOwnDrawings.length > 0
      ? [...snapshotTeacherDrawings, ...snapshotStudentOwnDrawings]
      : snapshotTeacherDrawings;

  boardSnapshotRef.current = {
    roomTitle: room.title || 'Calcul littéral',
    roomCode: room.code,
    teacherName: room.teacherName,
    timerLabel: formatClock(displaySeconds),
    exerciseTitle: snapshotActivePage?.title ?? studentDisplayExercise?.title ?? null,
    exerciseImageData: snapshotActivePage?.imageData ?? studentDisplayExercise?.imageData ?? null,
    exerciseDrawings: snapshotCombinedDrawings,
    activeSpeakers: activeAudioSpeakers.map((sp) => sp.name),
    latexBlocks: room.boardLatexBlocks || [],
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
        accept="image/*,application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={(e) => handleFileInputChange(e, 'board')}
      />
      <input
        ref={boardPdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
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
                            setClassMenuOpen(false);
                            setShareModalOpen(true);
                          }}
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs font-semibold text-[#BAE6FD] hover:bg-[#1E293B] cursor-pointer"
                        >
                          <Share2 className="w-4 h-4 text-[#38BDF8] shrink-0" />
                          <span>Partager le lien direct du cours…</span>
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
                          <button
                            type="button"
                            onClick={() => {
                              setClassMenuOpen(false);
                              if (supportsDisplayCapture) {
                                void startRecording('video', 'display');
                              } else {
                                setRecordingModalOpen(true);
                              }
                            }}
                            className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-left text-xs font-medium text-[#BAE6FD] hover:bg-[#1E293B] cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-2.5">
                              <Monitor className="w-4 h-4 text-[#38BDF8] shrink-0" />
                              <span>Enregistrer Tout l&apos;écran</span>
                            </span>
                            {!supportsDisplayCapture && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#334155] text-[#94A3B8]">
                                PC
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setClassMenuOpen(false);
                              void startRecording('video', 'board');
                            }}
                            className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs font-medium text-[#F8FAFC] hover:bg-[#1E293B] cursor-pointer"
                          >
                            <CircleDot className="w-4 h-4 text-[#EF4444] shrink-0" />
                            <span>Enregistrer Vidéo (Tableau &amp; LaTeX)</span>
                          </button>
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
                          <button
                            type="button"
                            onClick={() => {
                              setClassMenuOpen(false);
                              setRecordingModalOpen(true);
                            }}
                            className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs font-bold text-[#FDE68A] hover:bg-[#1E293B] cursor-pointer"
                          >
                            <Layers className="w-4 h-4 text-[#FBBF24] shrink-0" />
                            <span>Tous les modes d’enregistrement…</span>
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

                      {isTeacher && (
                        <button
                          type="button"
                          onClick={() => {
                            setClassMenuOpen(false);
                            setTrainerAttendanceOpen(true);
                          }}
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-left text-xs font-semibold text-[#A7F3D0] hover:bg-[#1E293B] cursor-pointer"
                        >
                          <UserCheck className="w-4 h-4 text-[#34D399] shrink-0" />
                          <span>Suivi &amp; Participants…</span>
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

            {supportsRecording && canRecordHere && recordingState === 'idle' && (
              <button
                type="button"
                onClick={() => setRecordingModalOpen(true)}
                title="Enregistrer la séance : Tout l'écran, Tableau + LaTeX ou Audio"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#EF4444]/70 bg-[#450A0A]/85 hover:bg-[#7F1D1D] text-xs font-bold text-[#FECACA] cursor-pointer shadow-sm"
              >
                <CircleDot className="w-3.5 h-3.5 text-[#EF4444] animate-pulse" />
                <span>Enregistrer</span>
              </button>
            )}

            {isTeacher && (
              <button
                type="button"
                onClick={() => setShareModalOpen(true)}
                title="Générer et partager le lien d'accès direct au cours"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#38BDF8]/55 bg-[#0C4A6E]/70 hover:bg-[#0284C7] text-xs font-bold text-[#E0F2FE] cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>Partager</span>
              </button>
            )}

            {isTeacher ? (
              <button
                type="button"
                onClick={handleToggleFreeMic}
                title={
                  room.freeMic
                    ? 'Désactiver le mode Free Micro et revenir au mode classe normal'
                    : 'Activer Free Micro : tout le monde parle et s’entend librement comme sur un appel groupé WhatsApp'
                }
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                  room.freeMic
                    ? 'bg-[#059669] border-[#34D399] text-white shadow-sm shadow-[#059669]/30'
                    : 'bg-[#1E293B] hover:bg-[#293548] border-[#334155] text-[#CBD5E1]'
                }`}
              >
                <Radio className={`w-3.5 h-3.5 ${room.freeMic ? 'animate-pulse' : 'text-[#34D399]'}`} />
                <span>{room.freeMic ? 'Free Micro ON' : 'Free Micro'}</span>
              </button>
            ) : (
              room.freeMic && (
                <span
                  title="Appel groupé actif : tous les participants peuvent activer leur micro et s’entendre"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border bg-[#064E3B]/70 border-[#34D399]/60 text-[#A7F3D0] text-xs font-bold"
                >
                  <Radio className="w-3.5 h-3.5 animate-pulse text-[#34D399]" />
                  <span>Free Micro</span>
                </span>
              )
            )}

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
                onClick={() => setShareModalOpen(true)}
                title="Générer et partager le lien d'accès direct sur les réseaux ou par message"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0C4A6E]/75 hover:bg-[#0284C7] border border-[#38BDF8]/55 text-xs font-bold text-[#E0F2FE] cursor-pointer transition-colors"
              >
                <Share2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>Partager le lien</span>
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

            {isTeacher ? (
              <button
                type="button"
                onClick={handleToggleFreeMic}
                title={
                  room.freeMic
                    ? 'Désactiver le mode Free Micro'
                    : 'Activer Free Micro (appel groupé où tout le monde s’entend)'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                  room.freeMic
                    ? 'bg-[#059669] border-[#34D399] text-white'
                    : 'bg-[#1E293B] hover:bg-[#293548] border-[#334155] text-[#CBD5E1]'
                }`}
              >
                <Radio className={`w-3.5 h-3.5 ${room.freeMic ? 'animate-pulse' : 'text-[#34D399]'}`} />
                <span>{room.freeMic ? 'Free Micro ON' : 'Free Micro'}</span>
              </button>
            ) : (
              room.freeMic && (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border bg-[#064E3B]/70 border-[#34D399]/60 text-[#A7F3D0] text-xs font-bold">
                  <Radio className="w-3.5 h-3.5 animate-pulse text-[#34D399]" />
                  <span>Free Micro</span>
                </span>
              )
            )}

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
                    <button
                      type="button"
                      onClick={() => {
                        if (supportsDisplayCapture) {
                          void startRecording('video', 'display');
                        } else {
                          setRecordingModalOpen(true);
                        }
                      }}
                      title={
                        supportsDisplayCapture
                          ? "Enregistrer tout l'écran de l'application en vidéo"
                          : "Partage d'écran disponible sur ordinateur (cliquer pour détails)"
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#38BDF8]/60 bg-[#0C4A6E]/50 hover:bg-[#0284C7] text-xs font-semibold text-[#BAE6FD] hover:text-white cursor-pointer shadow-sm"
                    >
                      <Monitor className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span>Tout l&apos;écran</span>
                    </button>
                    {supportsVideoCapture ? (
                      <button
                        type="button"
                        onClick={() => void startRecording('video', 'board')}
                        title="Enregistrer le cours en vidéo (Tableau et formules LaTeX + voix de la classe)"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#334155] bg-[#1E293B] hover:bg-[#293548] hover:border-[#EF4444] text-xs font-semibold text-[#F8FAFC] cursor-pointer"
                      >
                        <CircleDot className="w-3.5 h-3.5 text-[#EF4444]" />
                        <span>Vidéo (Tableau + LaTeX)</span>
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
                    <button
                      type="button"
                      onClick={() => setRecordingModalOpen(true)}
                      title="Options complètes d'enregistrement..."
                      className="p-1 rounded-lg border border-[#334155] bg-[#0B1120] hover:bg-[#1E293B] text-[#CBD5E1] text-xs cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5 text-[#FBBF24]" />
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

            {isTeacher && (
              <button
                type="button"
                onClick={() => setTrainerAttendanceOpen(true)}
                title="Consulter la liste des participants et l'historique des séances"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#10B981]/55 bg-[#064E3B]/50 hover:bg-[#065F46]/75 text-xs font-semibold text-[#A7F3D0] cursor-pointer"
              >
                <UserCheck className="w-3.5 h-3.5 text-[#34D399]" />
                <span>Suivi</span>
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
            {room.freeMic && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#064E3B]/75 border border-[#34D399]/60 text-[11px] font-bold text-[#A7F3D0]">
                <Radio className="w-3 h-3 animate-pulse text-[#34D399]" />
                <span>Appel groupé (Free Micro)</span>
              </span>
            )}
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
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void resetAudioPeers()}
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
                  {turnProvider === 'cloudflare' && (
                    <button
                      type="button"
                      onClick={toggleForceTurnRelay}
                      title="Forcer le passage exclusif par le relais Cloudflare TURN (recommandé sur réseau scolaire/4G bloqué)"
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer ${
                        forceTurnRelay
                          ? 'bg-[#065F46]/70 border-[#34D399] text-[#A7F3D0]'
                          : 'bg-[#0F172A] hover:bg-[#1E293B] border-[#334155] text-[#94A3B8]'
                      }`}
                    >
                      <span>{forceTurnRelay ? 'Relais TURN forcé' : 'TURN prêt'}</span>
                    </button>
                  )}
                  {micActive && (
                    <span
                      title="Filtre qualité podcast studio actif : coupe-bruit 85Hz, anti-boue 250Hz, présence 3.2kHz, dé-esseur et compresseur dynamique de broadcast"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0284C7]/25 border border-[#38BDF8]/60 text-[10px] font-bold text-[#7DD3FC]"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#38BDF8] animate-ping shrink-0" />
                      <span>Filtre Podcast HD</span>
                    </span>
                  )}
                </div>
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
              <button
                type="button"
                onClick={handleToggleFreeMic}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold cursor-pointer ${
                  room.freeMic
                    ? 'bg-[#059669] border-[#34D399] text-white'
                    : 'bg-[#0B1120] hover:bg-[#1E293B] border-[#334155] text-[#A7F3D0]'
                }`}
              >
                <Radio className="w-3 h-3" />
                <span>{room.freeMic ? 'Free Micro ON' : 'Activer Free Micro'}</span>
              </button>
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
          {isTeacher ? 'Tableaux' : 'Tableau & Ma photo'}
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
              ? `Copies (${room.submissions.length})`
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
              </div>
              <BoardMultiPageViewer
                exercise={room.privateExercise}
                isTeacher={false}
                maxImageHeightClass="max-h-64"
                accentTextClass="text-white"
                imageBorderClass="border-[#7C3AED]/60 hover:border-[#A78BFA]"
                canAnnotateFullscreen={true}
                studentDrawingsByPage={studentZoomDrawings}
                submittingAnnotatedPage={submittingZoomAnnotation}
                onStudentSubmitAnnotatedPage={(pg, _pgIdx, mergedDrawings) => {
                  const teacherIds = new Set((pg.drawings ?? []).map((d) => d.id));
                  const ownCount = mergedDrawings.filter((d) => !teacherIds.has(d.id)).length;
                  void submitCompositeAnnotatedBoard(pg.imageData, mergedDrawings, ownCount);
                }}
                onZoomPage={openZoomForPages}
              />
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
              </div>
              <BoardMultiPageViewer
                exercise={room.groupExercise}
                isTeacher={false}
                maxImageHeightClass="max-h-64"
                accentTextClass="text-white"
                imageBorderClass="border-[#334155] hover:border-[#38BDF8]/70"
                captionPrefix={myGroup.name}
                canAnnotateFullscreen={true}
                studentDrawingsByPage={studentZoomDrawings}
                submittingAnnotatedPage={submittingZoomAnnotation}
                onStudentSubmitAnnotatedPage={(pg, _pgIdx, mergedDrawings) => {
                  const teacherIds = new Set((pg.drawings ?? []).map((d) => d.id));
                  const ownCount = mergedDrawings.filter((d) => !teacherIds.has(d.id)).length;
                  void submitCompositeAnnotatedBoard(pg.imageData, mergedDrawings, ownCount);
                }}
                onZoomPage={openZoomForPages}
              />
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
              if ((e.target as HTMLElement | null)?.closest('textarea, input, button, [data-no-board-swipe]')) {
                boardSwipeRef.current = null;
                return;
              }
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
              if ((e.target as HTMLElement | null)?.closest('textarea, input, button, [data-no-board-swipe]')) {
                boardSwipeRef.current = null;
                return;
              }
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
                  canPublishToClass={
                    isTeacher || Boolean(studentDisplayExercise) || boardLatexBlocks.length > 0
                  }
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
                      {room.title || 'Tableau de la classe'}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isTeacher && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowHandwritingLatex(true)}
                          title="Passer tout l’écran en mode écriture manuscrite et retranscrire directement en LaTeX au tableau"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0284C7] hover:bg-[#0EA5E9] border border-[#38BDF8]/60 text-xs font-bold text-white transition-colors cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Écriture → LaTeX</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setVideoPickerModalOpen(true)}
                          title="Charger une vidéo (MP4, WebM, YouTube ou lien web) synchronisée au tableau"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1E293B] hover:bg-[#293548] border border-[#38BDF8]/40 text-xs font-bold text-[#BAE6FD] transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Film className="w-3.5 h-3.5 text-[#38BDF8]" />
                          <span className="hidden sm:inline">Vidéo</span>
                        </button>
                        <button
                          type="button"
                          disabled={cameraStarting}
                          onClick={() => void handleToggleLiveCamera()}
                          title={
                            room.boardVideo?.kind === 'camera'
                              ? 'Fermer votre caméra en direct'
                              : 'Ouvrir votre caméra en direct pour toute la classe'
                          }
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                            room.boardVideo?.kind === 'camera'
                              ? 'bg-[#DC2626] hover:bg-[#B91C1C] border-[#F87171] text-white'
                              : 'bg-[#1E293B] hover:bg-[#293548] border-[#334155] text-[#E2E8F0]'
                          }`}
                        >
                          {room.boardVideo?.kind === 'camera' ? (
                            <VideoOff className="w-3.5 h-3.5" />
                          ) : (
                            <Video className="w-3.5 h-3.5 text-[#34D399]" />
                          )}
                          <span className="hidden sm:inline">
                            {cameraStarting
                              ? 'Caméra…'
                              : room.boardVideo?.kind === 'camera'
                                ? 'Fermer caméra'
                                : 'Caméra direct'}
                          </span>
                        </button>
                      </>
                    )}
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

                {room.boardVideo && (
                  <BoardVideoStage
                    boardVideo={room.boardVideo}
                    isTeacher={isTeacher}
                    participantId={participantId}
                    teacherName={room.teacherName}
                    localCameraStream={localCameraStream}
                    remoteCameraStream={remoteCameraStream}
                    fallbackCameraFrame={fallbackCameraFrame}
                    localCameraMirrored={localCameraMirrored}
                    hasMultipleCameras={hasMultipleCameras}
                    onTeacherControlVideo={(patch) =>
                      sendWs({
                        type: 'class:control_board_video',
                        roomCode: room.code,
                        ...patch,
                      })
                    }
                    onTeacherClearVideo={() => {
                      sendWs({ type: 'class:clear_board_video', roomCode: room.code });
                      stopCamera();
                    }}
                    onTeacherSwitchCamera={() => void switchCamera()}
                    onTeacherToggleMirror={toggleMirrored}
                    onTeacherCaptureFrameToBoard={(imgData, defTitle) => {
                      publishBoardImage(imgData, defTitle, Boolean(room.exercise));
                      showToast('Image capturée et ajoutée au tableau !', 'success');
                    }}
                    onNotify={showToast}
                  />
                )}

                {room.exercise ? (
                  <BoardMultiPageViewer
                    exercise={room.exercise}
                    isTeacher={isTeacher}
                    onTeacherSelectPage={(pageIndex) =>
                      sendWs({
                        type: 'class:set_board_page',
                        roomCode: room.code,
                        visibility: 'public',
                        pageIndex,
                      })
                    }
                    onTeacherRemovePage={(pageIndex) =>
                      sendWs({
                        type: 'class:remove_board_page',
                        roomCode: room.code,
                        visibility: 'public',
                        pageIndex,
                      })
                    }
                    onTeacherAddPage={() => {
                      setBoardTargetVisibility('public');
                      setBoardAppendMode(true);
                      boardAppendOverrideRef.current = true;
                      boardGalleryInputRef.current?.click();
                    }}
                    canAnnotateFullscreen={true}
                    studentDrawingsByPage={!isTeacher ? studentZoomDrawings : undefined}
                    submittingAnnotatedPage={submittingZoomAnnotation}
                    onStudentSubmitAnnotatedPage={
                      !isTeacher
                        ? (pg, _pgIdx, mergedDrawings) => {
                            const teacherIds = new Set((pg.drawings ?? []).map((d) => d.id));
                            const ownCount = mergedDrawings.filter((d) => !teacherIds.has(d.id)).length;
                            void submitCompositeAnnotatedBoard(pg.imageData, mergedDrawings, ownCount);
                          }
                        : undefined
                    }
                    onZoomPage={(pages, pageIndex, prefix, startInDrawMode) =>
                      openZoomForPages(
                        pages,
                        pageIndex,
                        prefix,
                        Boolean(startInDrawMode),
                        { visibility: 'public' }
                      )
                    }
                  />
                ) : boardLatexBlocks.length === 0 && !room.boardVideo ? (
                  <div className="rounded-xl border border-dashed border-[#334155] bg-[#0B1120]/60 p-5 sm:p-6 text-center text-xs sm:text-sm text-[#94A3B8] space-y-1 flex flex-col justify-center">
                    <p>
                      {isTeacher
                        ? 'Aucun exercice affiché au tableau public. Choisis un cliché, écris en mode Écriture → LaTeX ou publie un exercice !'
                        : room.privateExercise
                          ? 'Le tableau public est vide, consulte ton tableau privé ci-dessus.'
                          : `En attente de l’exercice au tableau de ${room.teacherName}…`}
                    </p>
                    <p className="text-[11px] text-[#FDE68A]/80">
                      Astuce : glisse ce tableau vers la gauche pour écrire sur ton brouillon privé.
                    </p>
                  </div>
                ) : null}

                {boardLatexBlocks.length > 0 && (
                  <div
                    data-no-board-swipe="true"
                    onClick={() => setLatexFullscreenOpen(true)}
                    title="Toucher ou cliquer pour basculer le tableau mathématiques en plein écran"
                    className="rounded-xl bg-[#0B1120] border border-[#26334D] hover:border-[#38BDF8]/60 p-3 sm:p-4 space-y-2.5 cursor-pointer transition-all shadow-sm group"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#38BDF8]">
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Tableau LaTeX en direct</span>
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#0369A1]/30 border border-[#38BDF8]/30 text-[#7DD3FC] font-semibold hidden xs:inline">
                          Toucher pour plein écran
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setLatexFullscreenOpen(true);
                          }}
                          title="Basculer le tableau LaTeX en plein écran"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0284C7]/20 hover:bg-[#0284C7]/40 border border-[#38BDF8]/50 text-[11px] font-bold text-[#BAE6FD] cursor-pointer"
                        >
                          <Maximize2 className="w-3 h-3 text-[#38BDF8]" />
                          <span>Plein écran</span>
                        </button>
                        {isTeacher && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setShowHandwritingLatex(true)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0284C7]/20 hover:bg-[#0284C7]/35 border border-[#38BDF8]/40 text-[11px] font-bold text-[#BAE6FD] cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Écrire</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteBoardLatexBlock('ALL')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#1E293B] hover:bg-[#7F1D1D]/60 border border-[#334155] text-[11px] font-medium text-[#FCA5A5] cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Tout effacer</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      {boardLatexBlocks.map((block, idx) => {
                        const isEditingThis = isTeacher && editingLatexBlockId === block.id;
                        const blockDrawings = block.drawings ?? [];
                        const studentBlockDrawings = !isTeacher
                          ? (studentZoomDrawings[`${block.id}-0`] ?? [])
                          : [];
                        const mergedBlockDrawings =
                          studentBlockDrawings.length > 0
                            ? [...blockDrawings, ...studentBlockDrawings]
                            : blockDrawings;
                        return (
                          <div
                            key={block.id}
                            className="rounded-xl bg-[#111A2E] border border-[#26334D] px-3 py-2.5 space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                                Bloc {idx + 1}
                              </span>
                              <div className="flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                {isTeacher && !isEditingThis && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setHandwritingLaunchTarget({ block, tool: 'draw' });
                                      setShowHandwritingLatex(true);
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#059669]/25 hover:bg-[#059669]/40 border border-[#34D399]/40 text-[11px] font-bold text-[#A7F3D0] cursor-pointer"
                                    title="Ouvrir en plein écran pour dessiner des flèches ou annotations à main levée"
                                  >
                                    <PenTool className="w-3 h-3" />
                                    <span>
                                      Annoter{blockDrawings.length > 0 ? ` (${blockDrawings.length})` : ''}
                                    </span>
                                  </button>
                                )}
                                {!isTeacher && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const imgData = renderLatexBlockToImageDataUrl(block);
                                        if (!imgData) return;
                                        openZoomForPages(
                                          [
                                            {
                                              id: block.id,
                                              title: `Expression · Bloc ${idx + 1}`,
                                              imageData: imgData,
                                              drawings: blockDrawings,
                                              postedAt: block.updatedAt,
                                            },
                                          ],
                                          0,
                                          'Tableau',
                                          true
                                        );
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#059669]/25 hover:bg-[#059669]/40 border border-[#34D399]/40 text-[11px] font-bold text-[#A7F3D0] cursor-pointer"
                                      title="Entourer ou souligner cette expression puis l’envoyer au professeur"
                                    >
                                      <PenTool className="w-3 h-3" />
                                      <span>
                                        Annoter
                                        {mergedBlockDrawings.length > 0
                                          ? ` (${mergedBlockDrawings.length})`
                                          : ''}
                                      </span>
                                    </button>
                                    {studentBlockDrawings.length > 0 && (
                                      <button
                                        type="button"
                                        disabled={submittingZoomAnnotation}
                                        onClick={() => {
                                          const imgData = renderLatexBlockToImageDataUrl(block);
                                          if (!imgData) return;
                                          void submitCompositeAnnotatedBoard(
                                            imgData,
                                            mergedBlockDrawings,
                                            studentBlockDrawings.length
                                          );
                                        }}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-[11px] font-bold text-white cursor-pointer"
                                        title="Envoyer cette expression annotée au professeur"
                                      >
                                        <Send className="w-3 h-3" />
                                        <span>Envoyer ({studentBlockDrawings.length})</span>
                                      </button>
                                    )}
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    void navigator.clipboard?.writeText(block.latex);
                                    setCopiedLatexId(block.id);
                                    window.setTimeout(() => {
                                      setCopiedLatexId((prev) => (prev === block.id ? null : prev));
                                    }, 1600);
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#1E293B] hover:bg-[#293548] text-[11px] text-[#CBD5E1] cursor-pointer"
                                  title="Copier le code LaTeX"
                                >
                                  {copiedLatexId === block.id ? (
                                    <Check className="w-3 h-3 text-[#34D399]" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  <span>{copiedLatexId === block.id ? 'Copié' : 'LaTeX'}</span>
                                </button>
                                {isTeacher && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (isEditingThis) {
                                          setEditingLatexBlockId(null);
                                        } else {
                                          setEditingLatexBlockId(block.id);
                                          setEditingLatexDraft(block.latex);
                                        }
                                      }}
                                      className="p-1 rounded-md bg-[#1E293B] hover:bg-[#293548] text-[#94A3B8] hover:text-white cursor-pointer"
                                      title="Modifier le code LaTeX"
                                    >
                                      <Pencil className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => deleteBoardLatexBlock(block.id)}
                                      className="p-1 rounded-md bg-[#1E293B] hover:bg-[#7F1D1D]/70 text-[#94A3B8] hover:text-[#FCA5A5] cursor-pointer"
                                      title="Supprimer ce bloc"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            {isEditingThis ? (
                              <div className="flex flex-col sm:flex-row gap-2" onClick={(e) => e.stopPropagation()}>
                                <textarea
                                  value={editingLatexDraft}
                                  onChange={(e) => setEditingLatexDraft(e.target.value)}
                                  rows={2}
                                  className="flex-1 rounded-lg bg-[#0B1120] border border-[#334155] px-2.5 py-1.5 text-xs font-mono text-[#E2E8F0] focus:outline-none focus:border-[#38BDF8]"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    upsertBoardLatexBlock(block.id, editingLatexDraft);
                                    setEditingLatexBlockId(null);
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-[#059669] hover:bg-[#047857] text-xs font-bold text-white cursor-pointer shrink-0"
                                >
                                  Enregistrer
                                </button>
                              </div>
                            ) : (
                              <div className="flex justify-center overflow-x-auto">
                                <BoardDrawingOverlay
                                  drawings={blockDrawings}
                                  interactive={false}
                                  className={`inline-block shrink-0 text-lg sm:text-xl md:text-2xl ${
                                    blockDrawings.length > 0 ? 'px-[1.8em] py-[2.6em]' : 'py-1.5'
                                  }`}
                                >
                                  <LatexMathRenderer latex={block.latex} />
                                </BoardDrawingOverlay>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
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

                {(() => {
                  const targetExistingEx =
                    boardTargetVisibility === 'group'
                      ? boardTargetGroupId
                        ? room.groupExercises?.[boardTargetGroupId] ?? null
                        : null
                      : boardTargetVisibility === 'private'
                        ? boardTargetStudentId
                          ? room.privateExercises?.[boardTargetStudentId] ?? null
                          : null
                        : room.exercise;
                  if (!targetExistingEx) return null;
                  const targetPageCount = getNormalizedBoardPages(targetExistingEx).length;
                  return (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-[#94A3B8] font-medium mr-1">Publication :</span>
                      <button
                        type="button"
                        onClick={() => setBoardAppendMode(true)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold cursor-pointer ${
                          boardAppendMode
                            ? 'bg-[#0C4A6E] border-[#38BDF8] text-[#E0F2FE]'
                            : 'bg-[#0B1120] border-[#334155] text-[#94A3B8] hover:text-white'
                        }`}
                      >
                        <Plus className="w-3 h-3" />
                        <span>Ajouter en page {targetPageCount + 1}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBoardAppendMode(false)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold cursor-pointer ${
                          !boardAppendMode
                            ? 'bg-[#1E293B] border-[#64748B] text-white'
                            : 'bg-[#0B1120] border-[#334155] text-[#94A3B8] hover:text-white'
                        }`}
                      >
                        <span>Remplacer le tableau</span>
                      </button>
                    </div>
                  );
                })()}

                <input
                  type="text"
                  maxLength={120}
                  value={exerciseTitleInput}
                  onChange={(e) => setExerciseTitleInput(e.target.value)}
                  placeholder="Consigne ou titre de la page (ex. : Énoncé p.1, Suite de l’exercice)"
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
                    title="Sélectionner une image (rognable) ou plusieurs images à ajouter d’un coup en pages"
                    className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-[#E2E8F0] text-xs font-semibold cursor-pointer"
                  >
                    <ImagePlus className="w-4 h-4 text-[#34D399]" />
                    <span>Images (1 ou +)</span>
                  </button>
                  <button
                    type="button"
                    disabled={compressingBoard}
                    onClick={() => boardPdfInputRef.current?.click()}
                    title="Charger un PDF et choisir exactement les pages à afficher au tableau"
                    className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#1E293B] hover:bg-[#293548] border border-[#38BDF8]/40 text-[#BAE6FD] text-xs font-semibold cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-[#38BDF8]" />
                    <span>Importer PDF</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setVisualExprModalOpen(true)}
                    className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-gradient-to-r from-[#D97706] to-[#0284C7] hover:from-[#F59E0B] hover:to-[#0EA5E9] text-white text-xs font-bold shadow-md cursor-pointer"
                  >
                    <Home className="w-4 h-4 shrink-0" />
                    <span>Expression visuelle (Maisons &amp; Objets)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGeometryModalOpen(true)}
                    className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-gradient-to-r from-[#0F766E] to-[#0284C7] hover:from-[#0D9488] hover:to-[#0EA5E9] text-white text-xs font-bold shadow-md cursor-pointer"
                  >
                    <Shapes className="w-4 h-4 shrink-0" />
                    <span>Figure géométrique (Triangles, Cercles…)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setVideoPickerModalOpen(true)}
                    className="inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[#0B1120] hover:bg-[#1E293B] border border-[#38BDF8]/50 text-[#E0F2FE] text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    <Film className="w-4 h-4 text-[#38BDF8] shrink-0" />
                    <span>Charger une vidéo (MP4 / YouTube)</span>
                  </button>
                  <button
                    type="button"
                    disabled={cameraStarting}
                    onClick={() => void handleToggleLiveCamera()}
                    className={`inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                      room.boardVideo?.kind === 'camera'
                        ? 'bg-[#DC2626] hover:bg-[#B91C1C] border-[#F87171] text-white'
                        : 'bg-[#0B1120] hover:bg-[#1E293B] border-[#34D399]/50 text-[#D1FAE5]'
                    }`}
                  >
                    {room.boardVideo?.kind === 'camera' ? (
                      <VideoOff className="w-4 h-4 shrink-0" />
                    ) : (
                      <Video className="w-4 h-4 text-[#34D399] shrink-0" />
                    )}
                    <span>
                      {cameraStarting
                        ? 'Ouverture caméra…'
                        : room.boardVideo?.kind === 'camera'
                          ? 'Fermer ma caméra en direct'
                          : 'Ouvrir ma caméra en direct'}
                    </span>
                  </button>
                </div>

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
                        const gbPages = getNormalizedBoardPages(gb);
                        return (
                          <div
                            key={gb.id}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs ${style.surface} ${style.border} ${style.text}`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                openZoomForPages(
                                  gbPages,
                                  gb.activePageIndex ?? 0,
                                  gb.targetGroupName || 'Sous-groupe'
                                )
                              }
                              className="font-semibold hover:underline cursor-pointer"
                            >
                              {gb.targetGroupName} · {gb.title}
                              {gbPages.length > 1 ? ` (${gbPages.length} p.)` : ''}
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
                      {privateBoardsList.map((pb) => {
                        const pbPages = getNormalizedBoardPages(pb);
                        return (
                          <div
                            key={pb.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#2E1065]/55 border border-[#8B5CF6]/50 text-xs text-[#EDE9FE]"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                openZoomForPages(
                                  pbPages,
                                  pb.activePageIndex ?? 0,
                                  `Tableau privé de ${pb.targetStudentName}`
                                )
                              }
                              className="font-semibold hover:underline cursor-pointer"
                            >
                              {pb.targetStudentName} · {pb.title}
                              {pbPages.length > 1 ? ` (${pbPages.length} p.)` : ''}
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
                        );
                      })}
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
                  disabled={(!studentDisplayExercise && boardLatexBlocks.length === 0) || compressingAnswer}
                  onClick={() => answerCameraInputRef.current?.click()}
                  className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#059669] hover:bg-[#10B981] disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>{compressingAnswer ? 'Envoi…' : 'Photo feuille'}</span>
                </button>
                <button
                  type="button"
                  disabled={(!studentDisplayExercise && boardLatexBlocks.length === 0) || compressingAnswer}
                  onClick={() => setCameraModalTarget('answer')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#1E293B] hover:bg-[#293548] disabled:opacity-45 border border-[#334155] text-[#E2E8F0] text-xs font-semibold cursor-pointer"
                >
                  <Video className="w-4 h-4 text-[#34D399]" />
                  <span>Caméra PC</span>
                </button>
                <button
                  type="button"
                  disabled={(!studentDisplayExercise && boardLatexBlocks.length === 0) || compressingAnswer}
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
                            {room.freeMic
                              ? `Appel groupé · Free Micro actif (${students.length})`
                              : `Parole 1-à-1 : Prof ↔ Élève (${students.length})`}
                          </span>
                          <p className="text-[11px] text-[#94A3B8]">
                            {room.freeMic
                              ? connectedStudents.length > 10
                                ? 'Tout le monde s’entend en direct (recommandé jusqu’à 10 personnes pour la fluidité).'
                                : 'Tout le monde s’entend et peut parler librement comme sur un appel groupé.'
                              : 'Autoriser un élève coupe automatiquement le précédent.'}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={handleToggleFreeMic}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold cursor-pointer ${
                              room.freeMic
                                ? 'bg-[#059669] border-[#34D399] text-white'
                                : 'bg-[#0B1120] hover:bg-[#1E293B] border-[#334155] text-[#A7F3D0]'
                            }`}
                          >
                            <Radio className="w-3 h-3" />
                            <span>{room.freeMic ? 'Free Micro ON' : 'Free Micro'}</span>
                          </button>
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
        onClose={() => {
          boardAppendOverrideRef.current = null;
          setEditorState(null);
        }}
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

      {/* Zoom Lightbox Modal (with multi-page navigation & full-screen drawing annotations) */}
      {zoomImage && (() => {
        const zIdx = zoomImage.index ?? 0;
        const currentStaticPg = zoomImage.pages?.[zIdx];
        const liveTargetEx =
          zoomImage.editContext?.visibility === 'group' && zoomImage.editContext.targetGroupId
            ? room.groupExercises?.[zoomImage.editContext.targetGroupId]
            : zoomImage.editContext?.visibility === 'private' && zoomImage.editContext.targetStudentId
              ? room.privateExercises?.[zoomImage.editContext.targetStudentId]
              : currentStaticPg
                ? [
                    room.exercise,
                    room.privateExercise,
                    room.groupExercise,
                    ...Object.values(room.groupExercises || {}),
                    ...Object.values(room.privateExercises || {}),
                  ].find((ex) =>
                    ex ? getNormalizedBoardPages(ex).some((p) => p.id === currentStaticPg.id) : false
                  )
                : null;
        const livePages = liveTargetEx
          ? getNormalizedBoardPages(liveTargetEx)
          : zoomImage.pages;
        const livePage = livePages?.[zIdx] ?? currentStaticPg;
        const studentZoomKey = livePage?.id ? `${livePage.id}-${zIdx}` : `${zoomImage.caption}-${zIdx}`;
        const teacherPageDrawings = livePage?.drawings ?? [];
        const studentOwnDrawings = studentZoomDrawings[studentZoomKey] ?? [];
        const liveDrawings = isTeacher
          ? teacherPageDrawings
          : [...teacherPageDrawings, ...studentOwnDrawings];
        const activeStrokeCount = isTeacher
          ? teacherPageDrawings.length
          : studentOwnDrawings.length;
        const canDrawInLightbox = Boolean(zoomImage.pages);
        const isDrawingActive = canDrawInLightbox && Boolean(zoomImage.drawMode);

        const handleSubmitStudentAnnotatedPage = async () => {
          if (submittingZoomAnnotation) return;
          const baseSrc = livePage?.imageData || zoomImage.src;
          const flushed = lightboxDrawingRef.current?.flushPendingStrokes();
          const drawingsToUse = flushed && flushed.length > 0 ? flushed : liveDrawings;
          const teacherStrokeIdSet = new Set(teacherPageDrawings.map((d) => d.id));
          const studentStrokeCount = drawingsToUse.filter(
            (d) => !teacherStrokeIdSet.has(d.id)
          ).length;
          const sent = await submitCompositeAnnotatedBoard(
            baseSrc,
            drawingsToUse,
            studentStrokeCount
          );
          if (sent) {
            setZoomImage(null);
          }
        };

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={zoomImage.caption}
            onClick={() => {
              if (!isDrawingActive) setZoomImage(null);
            }}
            className="fixed inset-0 z-50 bg-black/92 backdrop-blur-sm flex flex-col items-center justify-center p-3 sm:p-5"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-5xl flex flex-wrap items-center justify-between gap-2 mb-2 text-white"
            >
              <div className="flex items-center gap-2 min-w-0">
                {livePages && livePages.length > 1 && (
                  <span className="px-2 py-0.5 rounded-md bg-[#0284C7]/30 border border-[#38BDF8]/50 text-xs font-bold text-[#BAE6FD] shrink-0 tabular-nums">
                    Page {zIdx + 1}/{livePages.length}
                  </span>
                )}
                <span className="text-sm font-semibold truncate">{zoomImage.caption}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {canDrawInLightbox && (
                  <button
                    type="button"
                    onClick={() =>
                      setZoomImage((prev) =>
                        prev ? { ...prev, drawMode: !prev.drawMode } : null
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                      isDrawingActive
                        ? 'bg-[#059669] border-[#34D399] text-white'
                        : 'bg-[#1E293B] border-[#334155] hover:border-[#34D399] text-[#A7F3D0]'
                    }`}
                  >
                    <PenTool className="w-3.5 h-3.5" />
                    <span>{isDrawingActive ? 'Mode dessin actif' : 'Dessiner / Flèches'}</span>
                  </button>
                )}

                {!isTeacher && canDrawInLightbox && !isDrawingActive && studentOwnDrawings.length > 0 && (
                  <button
                    type="button"
                    disabled={submittingZoomAnnotation}
                    onClick={() => void handleSubmitStudentAnnotatedPage()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white text-xs font-bold shadow cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {submittingZoomAnnotation
                        ? 'Envoi…'
                        : `Envoyer au prof (${studentOwnDrawings.length})`}
                    </span>
                  </button>
                )}

                {livePages && livePages.length > 1 && (
                  <div className="inline-flex items-center rounded-xl bg-[#1E293B] border border-[#334155] p-0.5">
                    <button
                      type="button"
                      disabled={zIdx <= 0}
                      onClick={() =>
                        openZoomForPages(
                          livePages,
                          zIdx - 1,
                          zoomImage.captionPrefix,
                          Boolean(zoomImage.drawMode),
                          zoomImage.editContext
                        )
                      }
                      aria-label="Page précédente"
                      className="p-1.5 rounded-lg hover:bg-[#334155] disabled:opacity-35 text-white cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={zIdx >= livePages.length - 1}
                      onClick={() =>
                        openZoomForPages(
                          livePages,
                          zIdx + 1,
                          zoomImage.captionPrefix,
                          Boolean(zoomImage.drawMode),
                          zoomImage.editContext
                        )
                      }
                      aria-label="Page suivante"
                      className="p-1.5 rounded-lg hover:bg-[#334155] disabled:opacity-35 text-white cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setZoomImage(null)}
                  aria-label="Fermer l’aperçu"
                  className="p-2 rounded-xl bg-[#1E293B] hover:bg-[#334155] text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {isDrawingActive && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="mb-2 rounded-xl bg-[#0F172A]/95 border border-[#334155] px-3 py-1.5 shadow-lg flex flex-wrap items-center gap-2"
              >
                <BoardDrawingControls
                  tool={zoomDrawTool}
                  color={zoomDrawColor}
                  width={zoomDrawWidth}
                  strokeCount={activeStrokeCount}
                  onChangeTool={setZoomDrawTool}
                  onChangeColor={setZoomDrawColor}
                  onChangeWidth={setZoomDrawWidth}
                  onUndo={() => {
                    if (isTeacher && zoomImage.editContext) {
                      setBoardPageDrawings(
                        zoomImage.editContext.visibility,
                        zIdx,
                        teacherPageDrawings.slice(0, -1),
                        zoomImage.editContext.targetGroupId,
                        zoomImage.editContext.targetStudentId
                      );
                    } else {
                      setStudentZoomDrawings((prev) => ({
                        ...prev,
                        [studentZoomKey]: (prev[studentZoomKey] ?? []).slice(0, -1),
                      }));
                    }
                  }}
                  onClear={() => {
                    if (isTeacher && zoomImage.editContext) {
                      setBoardPageDrawings(
                        zoomImage.editContext.visibility,
                        zIdx,
                        [],
                        zoomImage.editContext.targetGroupId,
                        zoomImage.editContext.targetStudentId
                      );
                    } else {
                      setStudentZoomDrawings((prev) => ({
                        ...prev,
                        [studentZoomKey]: [],
                      }));
                    }
                  }}
                />
                {!isTeacher && (
                  <button
                    type="button"
                    disabled={submittingZoomAnnotation}
                    onClick={() => void handleSubmitStudentAnnotatedPage()}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-white text-xs font-bold shadow cursor-pointer shrink-0 disabled:opacity-50 ${
                      studentOwnDrawings.length > 0
                        ? 'bg-[#059669] hover:bg-[#047857]'
                        : 'bg-[#334155] hover:bg-[#475569] text-[#E2E8F0]'
                    }`}
                    title={
                      studentOwnDrawings.length > 0
                        ? 'Envoyer le tableau avec tes annotations au professeur'
                        : 'Entoure ou souligne d’abord un élément sur l’image'
                    }
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {submittingZoomAnnotation
                        ? 'Envoi…'
                        : studentOwnDrawings.length > 0
                          ? `Envoyer au prof (${studentOwnDrawings.length})`
                          : 'Envoyer au prof'}
                    </span>
                  </button>
                )}
              </div>
            )}

            <div
              onClick={(e) => e.stopPropagation()}
              className="relative flex items-center justify-center max-w-full"
            >
              <BoardDrawingOverlay
                ref={lightboxDrawingRef}
                drawings={liveDrawings}
                interactive={isDrawingActive}
                activeTool={zoomDrawTool}
                activeColor={zoomDrawColor}
                activeWidth={zoomDrawWidth}
                onChangeDrawings={(next) => {
                  if (isTeacher && zoomImage.editContext) {
                    setBoardPageDrawings(
                      zoomImage.editContext.visibility,
                      zIdx,
                      next,
                      zoomImage.editContext.targetGroupId,
                      zoomImage.editContext.targetStudentId
                    );
                  } else {
                    const teacherStrokeIds = new Set(teacherPageDrawings.map((d) => d.id));
                    const nextStudentStrokes = next.filter((d) => !teacherStrokeIds.has(d.id));
                    setStudentZoomDrawings((prev) => ({
                      ...prev,
                      [studentZoomKey]: nextStudentStrokes,
                    }));
                  }
                }}
                className="inline-block max-w-full"
              >
                <img
                  src={livePage?.imageData || zoomImage.src}
                  alt={zoomImage.caption}
                  draggable={false}
                  className="max-h-[78vh] max-w-full w-auto h-auto rounded-xl object-contain border border-[#334155] block select-none"
                />
              </BoardDrawingOverlay>
              {livePages && livePages.length > 1 && (
                <>
                  <button
                    type="button"
                    disabled={zIdx <= 0}
                    onClick={() =>
                      openZoomForPages(
                        livePages,
                        zIdx - 1,
                        zoomImage.captionPrefix,
                        Boolean(zoomImage.drawMode),
                        zoomImage.editContext
                      )
                    }
                    aria-label="Image précédente"
                    className="absolute left-2 top-1/2 -translate-y-1/2 z-30 p-2.5 rounded-full bg-[#0B1120]/85 hover:bg-[#0284C7] border border-[#334155] text-white shadow-xl disabled:opacity-0 cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    disabled={zIdx >= livePages.length - 1}
                    onClick={() =>
                      openZoomForPages(
                        livePages,
                        zIdx + 1,
                        zoomImage.captionPrefix,
                        Boolean(zoomImage.drawMode),
                        zoomImage.editContext
                      )
                    }
                    aria-label="Image suivante"
                    className="absolute right-2 top-1/2 -translate-y-1/2 z-30 p-2.5 rounded-full bg-[#0B1120]/85 hover:bg-[#0284C7] border border-[#334155] text-white shadow-xl disabled:opacity-0 cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })()}
      {/* Visual Expression Whiteboard Generator Modal (Houses & Objects) */}
      {isTeacher && (() => {
        const targetGroup =
          boardTargetVisibility === 'group' ? groupById.get(boardTargetGroupId) : undefined;
        const targetStudent =
          boardTargetVisibility === 'private'
            ? students.find((s) => s.id === boardTargetStudentId)
            : undefined;
        const targetSummaryLabel =
          boardTargetVisibility === 'group'
            ? `Sous-groupe : ${targetGroup?.name || 'sélectionné'}`
            : boardTargetVisibility === 'private'
              ? `Tableau privé : ${targetStudent?.name || 'élève sélectionné'}`
              : 'Tableau public (toute la classe)';
        const hasExistingBoard = Boolean(
          boardTargetVisibility === 'group'
            ? boardTargetGroupId
              ? room.groupExercises?.[boardTargetGroupId]
              : null
            : boardTargetVisibility === 'private'
              ? boardTargetStudentId
                ? room.privateExercises?.[boardTargetStudentId]
                : null
              : room.exercise
        );
        return (
          <>
            <VisualExpressionBoardModal
              open={visualExprModalOpen}
              targetSummaryLabel={targetSummaryLabel}
              hasExistingBoard={hasExistingBoard}
              onClose={() => setVisualExprModalOpen(false)}
              onPublishToBoard={(imageDataUrl, title, append) => {
                publishBoardImage(imageDataUrl, title, append);
                showToast(`Expression « ${title} » affichée au tableau !`, 'success');
              }}
            />
            <GeometryStudioModal
              open={geometryModalOpen}
              initialDocument={savedGeometryDoc}
              confirmLabel="Publier au tableau"
              targetSummaryLabel={targetSummaryLabel}
              hasExistingBoard={hasExistingBoard}
              allowTransparentBackground={false}
              onClose={() => setGeometryModalOpen(false)}
              onConfirm={(doc, imageDataUrl, append) => {
                const title = doc.title.trim() || 'Figure géométrique';
                setSavedGeometryDoc(doc);
                publishBoardImage(imageDataUrl, title, append);
                setGeometryModalOpen(false);
                showToast(`Figure « ${title} » affichée au tableau !`, 'success');
              }}
            />
            <VideoBoardPickerModal
              open={videoPickerModalOpen}
              roomCode={room.code}
              teacherMediaToken={teacherMediaToken}
              onClose={() => setVideoPickerModalOpen(false)}
              onPublishUploadedVideo={(videoId, title) => {
                sendWs({
                  type: 'class:set_board_video',
                  roomCode: room.code,
                  kind: 'uploaded',
                  videoId,
                  title,
                });
              }}
              onPublishLinkVideo={(url, title, kind) => {
                sendWs({
                  type: 'class:set_board_video',
                  roomCode: room.code,
                  kind,
                  url,
                  title,
                });
              }}
            />
          </>
        );
      })()}

      {/* Direct Course Share Link Modal (Trainer) */}
      {isTeacher && (
        <CourseShareModal
          open={shareModalOpen}
          roomCode={room.code}
          roomTitle={room.title}
          teacherName={room.teacherName}
          isOpenClass={Boolean(room.isOpen)}
          scheduledStartAt={room.scheduledStartAt}
          plannedDurationMin={room.plannedDurationMin}
          shareUrl={`${getPublicAppOrigin()}/?class=${encodeURIComponent(room.code)}`}
          onClose={() => setShareModalOpen(false)}
        />
      )}

      {/* LaTeX Math Board Fullscreen Lightbox Modal (for Students and Teacher) */}
      {latexFullscreenOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#0B1120]/95 backdrop-blur-md flex flex-col p-3 sm:p-6 overflow-hidden animate-in fade-in duration-200"
          onClick={() => setLatexFullscreenOpen(false)}
        >
          {/* Header */}
          <div
            className="w-full flex flex-wrap items-center justify-between gap-3 pb-3 mb-2 border-b border-[#26334D] text-white shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="p-1.5 rounded-lg bg-[#0369A1]/40 border border-[#38BDF8]/40 text-[#38BDF8]">
                <Sparkles className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm sm:text-base font-bold text-white truncate">
                    {room.title || 'Tableau Mathématiques & LaTeX'}
                  </h2>
                  <span className="px-2 py-0.5 rounded-md bg-[#0284C7]/20 border border-[#38BDF8]/40 text-[10px] font-bold text-[#7DD3FC] uppercase tracking-wider">
                    Plein écran
                  </span>
                </div>
                <p className="text-[11px] text-[#94A3B8]">
                  Formateur : {room.teacherName} · {boardLatexBlocks.length} formule{boardLatexBlocks.length > 1 ? 's' : ''} en direct
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="inline-flex items-center rounded-lg bg-[#111A2E] border border-[#334155] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setLatexZoomLevel('normal')}
                  className={`px-2 py-1 rounded font-medium cursor-pointer ${
                    latexZoomLevel === 'normal' ? 'bg-[#0284C7] text-white' : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  Normal
                </button>
                <button
                  type="button"
                  onClick={() => setLatexZoomLevel('large')}
                  className={`px-2 py-1 rounded font-medium cursor-pointer ${
                    latexZoomLevel === 'large' ? 'bg-[#0284C7] text-white' : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  Grand
                </button>
                <button
                  type="button"
                  onClick={() => setLatexZoomLevel('xlarge')}
                  className={`px-2 py-1 rounded font-medium cursor-pointer ${
                    latexZoomLevel === 'xlarge' ? 'bg-[#0284C7] text-white' : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  Très grand
                </button>
              </div>

              <button
                type="button"
                onClick={() => setLatexFullscreenOpen(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E293B] hover:bg-[#334155] border border-[#475569] text-xs font-bold text-white cursor-pointer"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Fermer</span>
              </button>
            </div>
          </div>

          {/* Formulas Display */}
          <div
            className="flex-1 w-full overflow-y-auto px-2 py-4 space-y-4 flex flex-col items-center justify-start select-text"
            onClick={(e) => e.stopPropagation()}
          >
            {boardLatexBlocks.map((block, idx) => {
              const blockDrawings = block.drawings ?? [];
              return (
                <div
                  key={block.id}
                  className="w-full max-w-4xl rounded-2xl bg-[#111A2E]/90 border border-[#26334D] p-4 sm:p-6 shadow-xl space-y-3"
                >
                  <div className="flex items-center justify-between border-b border-[#1E293B] pb-2 text-[11px] font-bold text-[#64748B]">
                    <span>Bloc {idx + 1}</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(block.latex);
                        setCopiedLatexId(block.id);
                        window.setTimeout(() => setCopiedLatexId((p) => (p === block.id ? null : p)), 1600);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1E293B] hover:bg-[#293548] text-[#CBD5E1] cursor-pointer"
                    >
                      {copiedLatexId === block.id ? (
                        <Check className="w-3 h-3 text-[#34D399]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedLatexId === block.id ? 'Copié' : 'Copier LaTeX'}</span>
                    </button>
                  </div>
                  <div className="flex justify-center overflow-x-auto py-2">
                    <BoardDrawingOverlay
                      drawings={blockDrawings}
                      interactive={false}
                      className={`inline-block shrink-0 ${
                        latexZoomLevel === 'normal'
                          ? 'text-lg sm:text-xl'
                          : latexZoomLevel === 'large'
                            ? 'text-2xl sm:text-3xl md:text-4xl'
                            : 'text-3xl sm:text-4xl md:text-5xl'
                      } ${blockDrawings.length > 0 ? 'px-[2em] py-[2.8em]' : 'py-2'}`}
                    >
                      <LatexMathRenderer latex={block.latex} />
                    </BoardDrawingOverlay>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Recording Modes Selection Modal */}
      {recordingModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150"
          onClick={() => setRecordingModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[#131C31] border border-[#26334D] shadow-2xl p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#26334D]">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#EF4444]/20 border border-[#EF4444]/40 flex items-center justify-center text-[#EF4444]">
                  <CircleDot className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Enregistrer la séance</h3>
                  <p className="text-xs text-[#94A3B8]">Sélectionnez le mode de capture</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRecordingModalOpen(false)}
                className="p-1.5 rounded-lg bg-[#1E293B] hover:bg-[#334155] text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {/* Option 1 : Tout l'écran */}
              <button
                type="button"
                onClick={() => {
                  setRecordingModalOpen(false);
                  if (supportsDisplayCapture) {
                    void startRecording('video', 'display');
                  } else {
                    showToast(
                      "Le partage 'Tout l'écran' est disponible sur navigateur d'ordinateur (PC/Mac). Sur mobile/tablette, utilisez l'enregistrement 'Tableau + LaTeX' ou 'Audio'.",
                      'info'
                    );
                  }
                }}
                className={`w-full p-4 rounded-xl border text-left flex items-start gap-3.5 transition-all cursor-pointer ${
                  supportsDisplayCapture
                    ? 'bg-[#111A2E] hover:bg-[#1E293B] border-[#38BDF8]/60 hover:border-[#38BDF8]'
                    : 'bg-[#111A2E]/70 border-[#334155]'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-[#0369A1]/30 border border-[#38BDF8]/40 flex items-center justify-center text-[#38BDF8] shrink-0 mt-0.5">
                  <Monitor className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-white">Tout l&apos;écran de l&apos;application</span>
                    {supportsDisplayCapture ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#0284C7]/20 border border-[#38BDF8]/40 text-[#7DD3FC]">
                        Partage d&apos;écran
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#334155] text-[#CBD5E1]">
                        Ordinateur (PC/Mac)
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#94A3B8] mt-1">
                    Capture l&apos;intégralité de la fenêtre de cours ou de votre écran avec le son direct et le filtre podcast.
                  </p>
                  {!supportsDisplayCapture && (
                    <p className="text-[11px] text-[#FBBF24] mt-1.5">
                      💡 Disponible sur navigateur ordinateur avec partage d&apos;écran.
                    </p>
                  )}
                </div>
              </button>

              {/* Option 2 : Vidéo Tableau & LaTeX */}
              <button
                type="button"
                onClick={() => {
                  setRecordingModalOpen(false);
                  void startRecording('video', 'board');
                }}
                className="w-full p-4 rounded-xl border border-[#EF4444]/60 bg-[#111A2E] hover:bg-[#1E293B] hover:border-[#EF4444] text-left flex items-start gap-3.5 transition-all cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-[#7F1D1D]/30 border border-[#EF4444]/40 flex items-center justify-center text-[#EF4444] shrink-0 mt-0.5">
                  <Video className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-white">Vidéo (Tableau + Formules LaTeX)</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#7F1D1D]/30 border border-[#EF4444]/40 text-[#FECACA]">
                      Automatique HD
                    </span>
                  </div>
                  <p className="text-xs text-[#94A3B8] mt-1">
                    Génère une vidéo HD synchronisant le tableau blanc/noir, les exercices, les formules LaTeX et la voix de la classe.
                  </p>
                </div>
              </button>

              {/* Option 3 : Audio seul */}
              <button
                type="button"
                onClick={() => {
                  setRecordingModalOpen(false);
                  void startRecording('audio');
                }}
                className="w-full p-4 rounded-xl border border-[#334155] bg-[#111A2E] hover:bg-[#1E293B] hover:border-[#38BDF8] text-left flex items-start gap-3.5 transition-all cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-[#065F46]/30 border border-[#34D399]/40 flex items-center justify-center text-[#34D399] shrink-0 mt-0.5">
                  <Volume2 className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-white">Audio seul (Filtre Podcast HD)</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#064E3B] border border-[#34D399]/40 text-[#A7F3D0]">
                      Léger
                    </span>
                  </div>
                  <p className="text-xs text-[#94A3B8] mt-1">
                    Enregistre tous les échanges vocaux de la session avec le filtre audio studio broadcast.
                  </p>
                </div>
              </button>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setRecordingModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#1E293B] hover:bg-[#334155] text-xs font-semibold text-[#CBD5E1] cursor-pointer"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Handwriting-to-LaTeX & Freehand Drawing Annotations Mode */}
      {isTeacher && showHandwritingLatex && (
        <HandwritingLatexOverlay
          courseTitle={room.title}
          trainerAuthToken={trainerAuthToken}
          existingBlockCount={boardLatexBlocks.length}
          initialBlock={handwritingLaunchTarget?.block ?? null}
          initialTool={handwritingLaunchTarget?.tool ?? 'write'}
          onUpsertBlock={upsertBoardLatexBlock}
          onSetBlockDrawings={setBoardLatexDrawings}
          onClose={() => {
            setShowHandwritingLatex(false);
            setHandwritingLaunchTarget(null);
          }}
        />
      )}
      {/* PDF Selected Pages Picker Modal for Normal Board */}
      {isTeacher && pdfPickerState && (
        <Suspense fallback={null}>
          <PdfPagePickerModal
            open={true}
            file={pdfPickerState.file}
            baseTitle={exerciseTitleInput}
            existingBoardPageCount={(() => {
              const targetEx =
                boardTargetVisibility === 'group'
                  ? boardTargetGroupId
                    ? room.groupExercises?.[boardTargetGroupId]
                    : null
                  : boardTargetVisibility === 'private'
                    ? boardTargetStudentId
                      ? room.privateExercises?.[boardTargetStudentId]
                      : null
                    : room.exercise;
              return targetEx ? getNormalizedBoardPages(targetEx).length : 0;
            })()}
            defaultAppend={Boolean(pdfPickerState.defaultAppend)}
            onClose={() => setPdfPickerState(null)}
            onConfirmPages={(renderedPages: RenderedPdfBoardPage[], append: boolean) => {
              if (!room || renderedPages.length === 0) return;
              for (let i = 0; i < renderedPages.length; i += 1) {
                const pg = renderedPages[i];
                sendWs({
                  type: 'class:set_exercise',
                  roomCode: room.code,
                  title: pg.title,
                  imageData: pg.imageData,
                  append: i === 0 ? append : true,
                  visibility: boardTargetVisibility,
                  targetGroupId: boardTargetVisibility === 'group' ? boardTargetGroupId : undefined,
                  targetStudentId:
                    boardTargetVisibility === 'private' ? boardTargetStudentId : undefined,
                });
              }
              setPdfPickerState(null);
              showToast(
                `${renderedPages.length} page${renderedPages.length > 1 ? 's' : ''} PDF publiée${renderedPages.length > 1 ? 's' : ''} au tableau !`,
                'success'
              );
            }}
          />
        </Suspense>
      )}
      {trainerAttendanceModal}
    </div>
  );
};
