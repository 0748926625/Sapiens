export type PortalRole = 'student' | 'trainer';

export interface AdminStatus {
  configured: boolean;
  viaEnv: boolean;
  isDefaultPassword?: boolean;
  pendingRequestsCount?: number;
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

export interface TrainerProfile {
  trainerId: string;
  displayName: string;
  headline: string;
  formationTitle?: string | null;
  subjects: string[];
  bio: string;
  contactInfo: string;
  avatarDataUrl?: string | null;
  videos: TrainerVideoPreview[];
  updatedAt: number;
}

