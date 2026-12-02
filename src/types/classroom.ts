export type ClassroomRole = 'teacher' | 'student';

export type CorrectionStatus = 'pending' | 'correct' | 'needs_work';

export type MessageVisibility = 'public' | 'private';

export type BoardVisibility = 'public' | 'group' | 'private';

export type GroupColor = 'sky' | 'emerald' | 'amber' | 'violet' | 'rose';

export interface ClassroomGroup {
  id: string;
  name: string;
  levelLabel: string;
  color: GroupColor;
  createdAt: number;
}

export interface BoardDrawingPoint {
  x: number;
  y: number;
}

export type BoardDrawingKind = 'freehand' | 'line' | 'arrow' | 'rect' | 'circle' | 'triangle';

export interface BoardDrawingStroke {
  id: string;
  kind?: BoardDrawingKind;
  points: BoardDrawingPoint[];
  color: string;
  width: number;
}

export interface BoardPage {
  id: string;
  title: string;
  imageData: string;
  postedAt: number;
  drawings?: BoardDrawingStroke[];
}

export interface BoardExercise {
  id: string;
  title: string;
  imageData: string;
  postedAt: number;
  pages?: BoardPage[];
  activePageIndex?: number;
  visibility?: BoardVisibility;
  targetGroupId?: string | null;
  targetGroupName?: string | null;
  targetStudentId?: string | null;
  targetStudentName?: string | null;
}

export interface StudentSubmission {
  studentId: string;
  studentName: string;
  exerciseId: string;
  exerciseTitle?: string;
  groupId?: string | null;
  groupName?: string | null;
  imageData: string | null;
  imageBytes: number;
  photoDeleted: boolean;
  annotatedByTeacher?: boolean;
  submittedAt: number;
  status: CorrectionStatus;
  grade: string;
  remark: string;
  correctedAt: number | null;
}

export type ScreenStatus = 'active' | 'away' | 'idle';

export interface ClassroomParticipant {
  id: string;
  name: string;
  role: ClassroomRole;
  groupId?: string | null;
  connected: boolean;
  handRaised: boolean;
  handQuestion: string;
  handRaisedAt: number | null;
  micActive: boolean;
  canSpeak: boolean;
  joinedAt: number;
  screenStatus?: ScreenStatus;
  screenChangedAt?: number;
  screenAwayCount?: number;
  lastPresenceAckAt?: number | null;
  lastSeenAt?: number;
  handRaisedCount?: number;
  handQuestionsHistory?: string[];
  spokeInClass?: boolean;
}

export interface ClassroomPresenceCheck {
  id: string;
  startedAt: number;
  expiresAt: number;
  confirmedIds: string[];
}

export interface ClassroomMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: ClassroomRole;
  visibility: MessageVisibility;
  targetStudentId: string | null;
  targetStudentName: string | null;
  text: string;
  audioData?: string;
  audioDurationSec?: number;
  createdAt: number;
}

export interface ClassroomTimer {
  durationSec: number;
  remainingSec: number;
  running: boolean;
  endsAt: number | null;
  updatedAt: number;
}

export interface RtcSignalPayload {
  kind: 'offer' | 'answer' | 'ice' | 'request_offer';
  sdp?: string;
  sdpType?: 'offer' | 'answer';
  candidate?: {
    candidate: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
  };
}

export interface OpenClassroomSummary {
  code: string;
  title: string;
  teacherName: string;
  teacherCodeId?: string | null;
  studentCount: number;
  connectedCount: number;
  createdAt: number;
  scheduledStartAt: number | null;
  plannedDurationMin: number | null;
}

export interface BoardLatexBlock {
  id: string;
  latex: string;
  updatedAt: number;
  drawings?: BoardDrawingStroke[];
}

export type VisualSymbolId =
  | 'house-blue'
  | 'house-red'
  | 'house-yellow'
  | 'house-purple'
  | 'house-green'
  | 'house-orange'
  | 'star-gold'
  | 'circle-sky'
  | 'square-emerald'
  | 'triangle-rose'
  | 'apple-red'
  | 'diamond-violet'
  | 'book-teal'
  | 'heart-pink'
  | 'sun-amber'
  | 'cube-indigo';

export type VisualBoardTheme = 'slate' | 'chalk-green' | 'light';

export interface VisualExpressionToken {
  id: string;
  kind: 'symbol' | 'math';
  symbol?: VisualSymbolId;
  text?: string; // e.g. 'x', '2', '3', 'a', 'y'
}

export interface VisualExpressionFactor {
  id: string;
  wrappedInParens: boolean;
  showTimesBefore?: boolean;
  innerOp?: '+' | '-' | '×' | 'none';
  items: VisualExpressionToken[];
}

export interface VisualExpressionTerm {
  id: string;
  sign: '+' | '-';
  factors: VisualExpressionFactor[];
}

export type BoardVideoKind = 'uploaded' | 'external' | 'youtube' | 'camera';

export interface BoardVideoState {
  id: string;
  kind: BoardVideoKind;
  title: string;
  url?: string;
  youtubeId?: string;
  playing: boolean;
  currentTime: number;
  playbackRate?: number;
  updatedAt: number;
  facingMode?: 'user' | 'environment';
  mirrored?: boolean;
}

export interface ClassroomState {
  code: string;
  title: string;
  isOpen: boolean;
  scheduledStartAt: number | null;
  plannedDurationMin: number | null;
  createdAt?: number;
  teacherId: string;
  teacherName: string;
  teacherCodeId?: string | null;
  teacherPin?: string; // Included only for verified teacher
  allowStudentRecording?: boolean;
  freeMic?: boolean;
  presenceCheck?: ClassroomPresenceCheck | null;
  groups: ClassroomGroup[];
  exercise: BoardExercise | null;
  groupExercise: BoardExercise | null; // For student: their assigned sub-group's board
  groupExercises: Record<string, BoardExercise>; // For teacher: all sub-group boards by groupId
  privateExercise: BoardExercise | null; // For student: their own private board
  privateExercises: Record<string, BoardExercise>; // For teacher: all private boards by studentId
  boardLatexBlocks?: BoardLatexBlock[];
  boardVideo?: BoardVideoState | null;
  timer: ClassroomTimer;
  participants: ClassroomParticipant[];
  submissions: StudentSubmission[];
  messages: ClassroomMessage[];
  totalPhotoBytes: number;
  totalPhotoCount: number;
}

export type ClassServerMessage =
  | {
      type: 'class:joined';
      roomCode: string;
      participantId: string;
      role: ClassroomRole;
      claimTicket?: string;
      ratingTicket?: string;
      teacherMediaToken?: string;
      courseTitle?: string;
      teacherName?: string;
      teacherCodeId?: string | null;
    }
  | { type: 'class:open_list'; classrooms: OpenClassroomSummary[] }
  | { type: 'class:state'; room: ClassroomState }
  | { type: 'class:error'; message: string }
  | { type: 'class:toast'; message: string; tone?: 'info' | 'success' | 'danger' }
  | {
      type: 'class:closed';
      message: string;
      roomCode?: string;
      courseTitle?: string;
      teacherName?: string;
      teacherCodeId?: string | null;
      ratingTicket?: string;
    }
  | {
      type: 'class:rtc_signal';
      fromId: string;
      fromName: string;
      signal: RtcSignalPayload;
    }
  | {
      type: 'class:rtc_reset';
      participantId: string;
    }
  | {
      type: 'class:audio_pcm';
      fromId: string;
      fromName: string;
      sampleRate: number;
      pcmBase64: string;
    }
  | {
      type: 'class:video_signal';
      fromId: string;
      fromName: string;
      signal: RtcSignalPayload;
    }
  | {
      type: 'class:camera_frame';
      fromId: string;
      frameData: string;
    };

