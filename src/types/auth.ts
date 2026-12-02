export type PortalRole = 'student' | 'trainer';

export interface AdminStatus {
  configured: boolean;
  viaEnv: boolean;
  isDefaultPassword?: boolean;
  pendingRequestsCount?: number;
  turnActive?: boolean;
}

export interface TrainerCodeRecord {
  id: string;
  label: string;
  formationTitle?: string | null;
  hint: string;
  active: boolean;
  createdAt: number;
  lastUsedAt: number | null;
  useCount: number;
}

export type TrainerRequestStatus = 'pending' | 'approved' | 'rejected';

export interface TrainerAccessRequestRecord {
  id: string;
  name: string;
  contact: string;
  formationTitle: string;
  message: string;
  status: TrainerRequestStatus;
  createdAt: number;
  reviewedAt: number | null;
  rejectionReason?: string | null;
  trainerCodeId?: string | null;
}

export interface TrainerVideoPreview {
  id: string;
  title: string;
  youtubeId: string;
  url: string;
  addedAt: number;
}

export interface CourseRatingRecord {
  id: string;
  roomCode: string;
  courseTitle: string;
  teacherCodeId: string | null;
  teacherName: string;
  studentName: string;
  rating: number;
  comment: string;
  createdAt: number;
}

export interface TrainerRatingSummary {
  average: number;
  count: number;
  recentRatings: CourseRatingRecord[];
}

export interface TrainerProfile {
  trainerId: string;
  displayName: string;
  headline: string;
  formationTitle?: string | null;
  subjects: string[];
  bio: string;
  contactInfo: string;
  avatarDataUrl?: string | null;
  photoUrl?: string | null;
  isGoogleAccount?: boolean;
  videos: TrainerVideoPreview[];
  updatedAt: number;
  ratingSummary?: TrainerRatingSummary;
}

export type StudentFormationStatus = 'pending' | 'scheduled' | 'completed';

export interface StudentFormationRequestRecord {
  id: string;
  studentName: string;
  subject: string;
  lessonTitle: string;
  level: string;
  details: string;
  status: StudentFormationStatus;
  supporterCount: number;
  trainerName: string | null;
  trainerCodeId: string | null;
  trainerNote: string | null;
  roomCode: string | null;
  createdAt: number;
  updatedAt: number;
}

export type TrainingSubmissionStatus = 'none' | 'pending' | 'correct' | 'needs_work';

export interface TrainingAttendeeRecord {
  participantId: string;
  studentName: string;
  groupName: string | null;
  joinedAt: number;
  lastSeenAt: number;
  durationMinutes: number;
  presenceConfirmed: boolean;
  lastPresenceAckAt: number | null;
  screenAwayCount: number;
  handRaisedCount: number;
  questions: string[];
  spokeInClass: boolean;
  submittedCopy: boolean;
  submissionStatus: TrainingSubmissionStatus;
  grade: string;
  remark: string;
  rating: number | null;
  ratingComment: string;
}

export type TrainingSessionStatus = 'live' | 'completed';

export interface TrainingSessionRecord {
  roomCode: string;
  courseTitle: string;
  teacherName: string;
  teacherCodeId: string | null;
  isOpen: boolean;
  startedAt: number;
  endedAt: number | null;
  status: TrainingSessionStatus;
  plannedDurationMin: number | null;
  attendees: TrainingAttendeeRecord[];
}


