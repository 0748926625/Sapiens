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

export interface BoardExercise {
  id: string;
  title: string;
  imageData: string;
  postedAt: number;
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

export type QuizQuestionType = 'qcm' | 'true_false' | 'multiple_select' | 'fill_click';

export type QuizStatus = 'active' | 'revealed';

export interface QuizQuestion {
  id: string;
  type: QuizQuestionType;
  prompt: string;
  options: string[];
  correctIndices?: number[];
  explanation?: string;
  points: number;
}

export interface ClassroomQuiz {
  id: string;
  title: string;
  sourceDocName?: string;
  visibility: BoardVisibility;
  targetGroupId?: string | null;
  targetGroupName?: string | null;
  targetStudentId?: string | null;
  targetStudentName?: string | null;
  status: QuizStatus;
  immediateFeedback: boolean;
  publishedAt: number;
  questions: QuizQuestion[];
}

export interface QuizAttempt {
  studentId: string;
  studentName: string;
  groupId?: string | null;
  groupName?: string | null;
  quizId: string;
  answers: Record<string, number[]>;
  submittedAt: number;
  score: number;
  maxScore: number;
  questionResults?: Record<string, boolean>;
}

export interface ClassroomState {
  code: string;
  title: string;
  isOpen: boolean;
  scheduledStartAt: number | null;
  plannedDurationMin: number | null;
  teacherId: string;
  teacherName: string;
  teacherCodeId?: string | null;
  teacherPin?: string; // Included only for verified teacher
  allowStudentRecording?: boolean;
  presenceCheck?: ClassroomPresenceCheck | null;
  groups: ClassroomGroup[];
  exercise: BoardExercise | null;
  groupExercise: BoardExercise | null; // For student: their assigned sub-group's board
  groupExercises: Record<string, BoardExercise>; // For teacher: all sub-group boards by groupId
  privateExercise: BoardExercise | null; // For student: their own private board
  privateExercises: Record<string, BoardExercise>; // For teacher: all private boards by studentId
  quiz: ClassroomQuiz | null; // Public quiz for whole class
  groupQuiz: ClassroomQuiz | null; // For student: their assigned sub-group's quiz
  groupQuizzes: Record<string, ClassroomQuiz>; // For teacher: all sub-group quizzes by groupId
  privateQuiz: ClassroomQuiz | null; // For student: their own private quiz
  privateQuizzes: Record<string, ClassroomQuiz>; // For teacher: all private quizzes by studentId
  quizAttempts: QuizAttempt[]; // For teacher: all attempts; for student: own attempts only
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
    }
  | { type: 'class:open_list'; classrooms: OpenClassroomSummary[] }
  | { type: 'class:state'; room: ClassroomState }
  | { type: 'class:error'; message: string }
  | { type: 'class:toast'; message: string; tone?: 'info' | 'success' | 'danger' }
  | { type: 'class:closed'; message: string }
  | {
      type: 'class:rtc_signal';
      fromId: string;
      fromName: string;
      signal: RtcSignalPayload;
    }
  | {
      type: 'class:rtc_reset';
      participantId: string;
    };

