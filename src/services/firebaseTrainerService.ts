import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, googleProvider } from '../firebase';
import type {
  TrainerProfile,
  TrainerVideoPreview,
  TrainingAttendeeRecord,
  TrainingSessionRecord,
  TrainingSubmissionStatus,
} from '../types/auth';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const TRAINER_PROFILES_COLLECTION = 'trainerProfiles';
const TRAINER_PRIVATE_INFO_COLLECTION = 'trainerPrivateInfo';

export const toFirebaseTrainerId = (uid: string): string => `fb-${uid}`;
export const isFirebaseTrainerId = (trainerId: string | null | undefined): boolean =>
  typeof trainerId === 'string' && trainerId.startsWith('fb-');
export const extractUidFromTrainerId = (trainerId: string): string =>
  trainerId.startsWith('fb-') ? trainerId.slice(3) : trainerId;

const sanitizeHttpsPhotoUrl = (raw: string | null | undefined): string | null => {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith('https://')) return null;
  return trimmed.slice(0, 1024);
};

const timestampToMillis = (val: unknown): number => {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (
    val &&
    typeof val === 'object' &&
    typeof (val as { toMillis?: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
};

const sanitizeDisplayName = (raw: string | null | undefined, fallbackEmail?: string | null): string => {
  const trimmed = (raw || '').trim().slice(0, 50);
  if (trimmed.length >= 2) return trimmed;
  const emailPrefix = (fallbackEmail || '').split('@')[0]?.trim().slice(0, 50) || '';
  if (emailPrefix.length >= 2) return emailPrefix;
  return 'Formateur SAPIENS';
};

const sanitizePublicDocToProfile = (
  docId: string,
  data: Record<string, unknown>,
  privateContact?: string
): TrainerProfile => {
  const rawSubjects = Array.isArray(data.subjects) ? data.subjects : [];
  const subjects = rawSubjects
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .map((s) => s.trim().slice(0, 40))
    .slice(0, 6);

  const rawVideos = Array.isArray(data.videos) ? data.videos : [];
  const videos: TrainerVideoPreview[] = rawVideos
    .filter((v): v is Record<string, unknown> => Boolean(v) && typeof v === 'object')
    .map((v, idx) => ({
      id: typeof v.id === 'string' && v.id.trim() ? v.id.trim().slice(0, 32) : `yt-${idx}`,
      title:
        typeof v.title === 'string' && v.title.trim()
          ? v.title.trim().slice(0, 100)
          : `Aperçu de cours #${idx + 1}`,
      youtubeId: typeof v.youtubeId === 'string' ? v.youtubeId.trim().slice(0, 11) : '',
      url: typeof v.url === 'string' ? v.url.trim().slice(0, 128) : '',
      addedAt: timestampToMillis(v.addedAt ?? data.updatedAt),
    }))
    .filter((v) => v.youtubeId.length === 11);

  const photoUrl = sanitizeHttpsPhotoUrl(typeof data.photoUrl === 'string' ? data.photoUrl : null);

  return {
    trainerId: toFirebaseTrainerId(docId),
    displayName: typeof data.displayName === 'string' ? data.displayName : 'Formateur SAPIENS',
    headline: typeof data.headline === 'string' ? data.headline : '',
    formationTitle:
      typeof data.formationTitle === 'string' && data.formationTitle.trim()
        ? data.formationTitle.trim().slice(0, 100)
        : null,
    subjects,
    bio: typeof data.bio === 'string' ? data.bio : '',
    contactInfo: privateContact ?? '',
    avatarDataUrl: photoUrl,
    photoUrl,
    isGoogleAccount: true,
    videos,
    updatedAt: timestampToMillis(data.updatedAt),
  };
};

export async function signInTrainerWithGoogle(): Promise<{
  user: User;
  idToken: string;
}> {
  const credential = await signInWithPopup(auth, googleProvider);
  const user = credential.user;
  if (!user.emailVerified) {
    throw new Error('Votre compte Google doit disposer d’une adresse e-mail vérifiée.');
  }
  const idToken = await user.getIdToken(true);
  return { user, idToken };
}

export async function signOutTrainerGoogle(): Promise<void> {
  await signOut(auth);
}

export function subscribeTrainerAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

export async function ensureTrainerProfileInFirestore(user: User): Promise<TrainerProfile> {
  const uid = user.uid;
  const publicPath = `${TRAINER_PROFILES_COLLECTION}/${uid}`;
  const privatePath = `${TRAINER_PRIVATE_INFO_COLLECTION}/${uid}`;
  const publicRef = doc(db, TRAINER_PROFILES_COLLECTION, uid);
  const privateRef = doc(db, TRAINER_PRIVATE_INFO_COLLECTION, uid);

  let publicSnap;
  try {
    publicSnap = await getDoc(publicRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, publicPath);
  }

  let privateSnap;
  try {
    privateSnap = await getDoc(privateRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, privatePath);
  }

  const defaultDisplayName = sanitizeDisplayName(user.displayName, user.email);
  const googlePhoto = sanitizeHttpsPhotoUrl(user.photoURL);
  const userEmail = (user.email || '').trim().slice(0, 160);

  if (!publicSnap.exists()) {
    try {
      await setDoc(publicRef, {
        uid,
        displayName: defaultDisplayName,
        headline: 'Formateur · Cours & accompagnement en direct',
        formationTitle: null,
        subjects: [],
        bio: '',
        photoUrl: googlePhoto,
        videos: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, publicPath);
    }
  }

  if (!privateSnap.exists()) {
    try {
      await setDoc(privateRef, {
        uid,
        email: userEmail,
        contactInfo: userEmail.slice(0, 140),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, privatePath);
    }
  }

  return getMyFirestoreTrainerProfile(user);
}

export async function getMyFirestoreTrainerProfile(user: User): Promise<TrainerProfile> {
  const uid = user.uid;
  const publicPath = `${TRAINER_PROFILES_COLLECTION}/${uid}`;
  const privatePath = `${TRAINER_PRIVATE_INFO_COLLECTION}/${uid}`;

  let publicSnap;
  try {
    publicSnap = await getDoc(doc(db, TRAINER_PROFILES_COLLECTION, uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, publicPath);
  }

  let privateSnap;
  try {
    privateSnap = await getDoc(doc(db, TRAINER_PRIVATE_INFO_COLLECTION, uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, privatePath);
  }

  if (!publicSnap.exists()) {
    return ensureTrainerProfileInFirestore(user);
  }

  const privateData = privateSnap.exists()
    ? (privateSnap.data() as Record<string, unknown>)
    : undefined;
  const contactInfo =
    typeof privateData?.contactInfo === 'string'
      ? privateData.contactInfo
      : (user.email || '').slice(0, 140);

  return sanitizePublicDocToProfile(
    uid,
    publicSnap.data() as Record<string, unknown>,
    contactInfo
  );
}

export interface SaveFirestoreTrainerProfileInput {
  displayName: string;
  headline: string;
  formationTitle?: string | null;
  subjects: string[];
  bio: string;
  contactInfo: string;
  photoUrl?: string | null;
  videos: TrainerVideoPreview[];
}

export async function saveMyFirestoreTrainerProfile(
  user: User,
  input: SaveFirestoreTrainerProfileInput
): Promise<TrainerProfile> {
  const uid = user.uid;
  const publicPath = `${TRAINER_PROFILES_COLLECTION}/${uid}`;
  const privatePath = `${TRAINER_PRIVATE_INFO_COLLECTION}/${uid}`;
  const publicRef = doc(db, TRAINER_PROFILES_COLLECTION, uid);
  const privateRef = doc(db, TRAINER_PRIVATE_INFO_COLLECTION, uid);

  const displayName = sanitizeDisplayName(input.displayName, user.email);
  const headline = input.headline.trim().slice(0, 120);
  const formationTitle =
    typeof input.formationTitle === 'string' && input.formationTitle.trim()
      ? input.formationTitle.trim().slice(0, 100)
      : null;
  const subjects = Array.from(
    new Set(
      input.subjects
        .map((s) => s.trim().slice(0, 40))
        .filter((s) => s.length >= 1)
    )
  ).slice(0, 6);
  const bio = input.bio.trim().slice(0, 800);
  const photoUrl = sanitizeHttpsPhotoUrl(input.photoUrl);
  const videos = input.videos
    .filter((v) => v.youtubeId && v.youtubeId.length === 11)
    .slice(0, 8)
    .map((v) => ({
      id: (v.id || `yt-${v.youtubeId}`).trim().slice(0, 32),
      youtubeId: v.youtubeId.trim().slice(0, 11),
      title: (v.title || 'Aperçu de cours').trim().slice(0, 100),
      url: `https://www.youtube.com/watch?v=${v.youtubeId.trim().slice(0, 11)}`.slice(0, 128),
    }));

  const email = (user.email || '').trim().slice(0, 160);
  const contactInfo = input.contactInfo.trim().slice(0, 140);

  let existingPublic;
  try {
    existingPublic = await getDoc(publicRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, publicPath);
  }

  if (existingPublic.exists()) {
    try {
      await updateDoc(publicRef, {
        displayName,
        headline,
        formationTitle,
        subjects,
        bio,
        photoUrl,
        videos,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, publicPath);
    }
  } else {
    try {
      await setDoc(publicRef, {
        uid,
        displayName,
        headline,
        formationTitle,
        subjects,
        bio,
        photoUrl,
        videos,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, publicPath);
    }
  }

  let existingPrivate;
  try {
    existingPrivate = await getDoc(privateRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, privatePath);
  }

  if (existingPrivate.exists()) {
    try {
      await updateDoc(privateRef, {
        email,
        contactInfo,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, privatePath);
    }
  } else {
    try {
      await setDoc(privateRef, {
        uid,
        email,
        contactInfo,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, privatePath);
    }
  }

  return getMyFirestoreTrainerProfile(user);
}

export async function listPublicFirestoreTrainerProfiles(): Promise<TrainerProfile[]> {
  try {
    const snap = await getDocs(collection(db, TRAINER_PROFILES_COLLECTION));
    const list = snap.docs.map((d) =>
      sanitizePublicDocToProfile(d.id, d.data() as Record<string, unknown>)
    );
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, TRAINER_PROFILES_COLLECTION);
  }
}

export function subscribePublicFirestoreTrainerProfiles(
  onProfiles: (profiles: TrainerProfile[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, TRAINER_PROFILES_COLLECTION),
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => sanitizePublicDocToProfile(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      onProfiles(list);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, TRAINER_PROFILES_COLLECTION);
      }
    }
  );
}

export interface AdminTrainerFullInfo {
  uid: string;
  displayName: string;
  email: string;
  headline: string;
  subjects: string[];
  photoUrl: string | null;
  blocked: boolean;
  updatedAt: number;
}

export interface TrainerAdminMessage {
  id: string;
  trainerId: string;
  text: string;
  createdAt: number;
  read: boolean;
}

export async function listAllTrainersAdmin(): Promise<AdminTrainerFullInfo[]> {
  try {
    const [profilesSnap, privateSnap, metaSnap] = await Promise.all([
      getDocs(collection(db, TRAINER_PROFILES_COLLECTION)),
      getDocs(collection(db, TRAINER_PRIVATE_INFO_COLLECTION)),
      getDocs(collection(db, 'trainerAdminMeta')),
    ]);

    const privateMap = new Map<string, string>();
    for (const d of privateSnap.docs) {
      const data = d.data() as { email?: string };
      if (typeof data.email === 'string') {
        privateMap.set(d.id, data.email);
      }
    }

    const metaMap = new Map<string, boolean>();
    for (const d of metaSnap.docs) {
      const data = d.data() as { blocked?: boolean };
      if (typeof data.blocked === 'boolean') {
        metaMap.set(d.id, data.blocked);
      }
    }

    const result: AdminTrainerFullInfo[] = [];
    for (const d of profilesSnap.docs) {
      const data = d.data() as Record<string, unknown>;
      const uid = d.id;
      const profile = sanitizePublicDocToProfile(uid, data);
      const email = privateMap.get(uid) || 'Inconnu';
      const blocked = metaMap.get(uid) === true;

      result.push({
        uid,
        displayName: profile.displayName,
        email,
        headline: profile.headline,
        subjects: profile.subjects,
        photoUrl: profile.photoUrl ?? null,
        blocked,
        updatedAt: profile.updatedAt,
      });
    }

    return result.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, TRAINER_PROFILES_COLLECTION);
  }
}

export async function setTrainerBlockedAdmin(uid: string, blocked: boolean): Promise<void> {
  const metaRef = doc(db, 'trainerAdminMeta', uid);
  try {
    await setDoc(metaRef, { blocked, updatedAt: serverTimestamp() }, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `trainerAdminMeta/${uid}`);
  }
}

export async function sendTrainerMessageAdmin(uid: string, text: string): Promise<void> {
  const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const msgRef = doc(db, 'trainerMessages', msgId);
  try {
    await setDoc(msgRef, {
      id: msgId,
      trainerId: uid,
      text: text.trim().slice(0, 500),
      createdAt: serverTimestamp(),
      read: false,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `trainerMessages/${msgId}`);
  }
}

const TRAINING_SESSIONS_COLLECTION = 'trainingSessions';
const sanitizeFirestoreId = (raw: string): string =>
  raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128) || 'id';

export async function syncTrainingSessionToFirestore(
  session: TrainingSessionRecord
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  if (session.teacherCodeId && session.teacherCodeId !== toFirebaseTrainerId(user.uid)) {
    return;
  }

  const uid = user.uid;
  const cleanRoom = session.roomCode.trim().toUpperCase().slice(0, 12);
  if (cleanRoom.length < 2) return;
  const startedAt = Number.isFinite(session.startedAt) ? Math.round(session.startedAt) : Date.now();
  const sessionId = sanitizeFirestoreId(`${cleanRoom}-${startedAt}`);
  const sessionPath = `${TRAINING_SESSIONS_COLLECTION}/${sessionId}`;
  const sessionRef = doc(db, TRAINING_SESSIONS_COLLECTION, sessionId);

  const plannedDurationMin =
    typeof session.plannedDurationMin === 'number' &&
    Number.isFinite(session.plannedDurationMin) &&
    session.plannedDurationMin >= 5 &&
    session.plannedDurationMin <= 360
      ? Math.round(session.plannedDurationMin)
      : null;

  const attendees = session.attendees.slice(0, 100);
  const baseSessionPayload = {
    roomCode: cleanRoom,
    courseTitle: (session.courseTitle || 'Calcul littéral').trim().slice(0, 80) || 'Calcul littéral',
    teacherName: (session.teacherName || 'Formateur').trim().slice(0, 50) || 'Formateur',
    isOpen: Boolean(session.isOpen),
    status: session.status === 'completed' ? 'completed' : 'live',
    startedAt,
    endedAt:
      session.status === 'completed'
        ? Math.max(0, Math.round(session.endedAt ?? Date.now()))
        : null,
    plannedDurationMin,
    attendeeCount: attendees.length,
    updatedAt: serverTimestamp(),
  };

  let existingSnap;
  try {
    existingSnap = await getDoc(sessionRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, sessionPath);
  }

  if (existingSnap.exists()) {
    try {
      await updateDoc(sessionRef, {
        sessionId,
        teacherUid: uid,
        ...baseSessionPayload,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, sessionPath);
    }
  } else {
    try {
      await setDoc(sessionRef, {
        sessionId,
        teacherUid: uid,
        ...baseSessionPayload,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, sessionPath);
    }
  }

  for (const att of attendees) {
    const attendeeId = sanitizeFirestoreId(att.participantId);
    const attPath = `${sessionPath}/attendees/${attendeeId}`;
    const attRef = doc(db, TRAINING_SESSIONS_COLLECTION, sessionId, 'attendees', attendeeId);

    const questions = Array.isArray(att.questions)
      ? att.questions
          .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
          .map((q) => q.trim().slice(0, 220))
          .slice(0, 15)
      : [];

    const validSubStatus: TrainingSubmissionStatus =
      att.submissionStatus === 'pending' ||
      att.submissionStatus === 'correct' ||
      att.submissionStatus === 'needs_work'
        ? att.submissionStatus
        : 'none';

    const rating =
      typeof att.rating === 'number' && Number.isFinite(att.rating) && att.rating >= 1 && att.rating <= 5
        ? Math.round(att.rating)
        : null;

    const baseAttendeePayload = {
      studentName: (att.studentName || 'Élève').trim().slice(0, 50) || 'Élève',
      groupName: att.groupName ? att.groupName.trim().slice(0, 40) : null,
      joinedAt: Math.max(0, Math.round(att.joinedAt || startedAt)),
      lastSeenAt: Math.max(0, Math.round(att.lastSeenAt || att.joinedAt || startedAt)),
      durationMinutes: Math.max(0, Math.min(1440, Math.round(att.durationMinutes || 1))),
      presenceConfirmed: Boolean(att.presenceConfirmed),
      lastPresenceAckAt:
        typeof att.lastPresenceAckAt === 'number' && Number.isFinite(att.lastPresenceAckAt)
          ? Math.max(0, Math.round(att.lastPresenceAckAt))
          : null,
      screenAwayCount: Math.max(0, Math.min(10000, Math.round(att.screenAwayCount || 0))),
      handRaisedCount: Math.max(0, Math.min(1000, Math.round(att.handRaisedCount || 0))),
      questions,
      spokeInClass: Boolean(att.spokeInClass),
      submittedCopy: Boolean(att.submittedCopy),
      submissionStatus: validSubStatus,
      grade: (att.grade || '').trim().slice(0, 32),
      remark: (att.remark || '').trim().slice(0, 500),
      rating,
      ratingComment: (att.ratingComment || '').trim().slice(0, 350),
      updatedAt: serverTimestamp(),
    };

    let existingAtt;
    try {
      existingAtt = await getDoc(attRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, attPath);
    }

    if (existingAtt.exists()) {
      try {
        await updateDoc(attRef, {
          participantId: attendeeId,
          teacherUid: uid,
          ...baseAttendeePayload,
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, attPath);
      }
    } else {
      try {
        await setDoc(attRef, {
          participantId: attendeeId,
          teacherUid: uid,
          ...baseAttendeePayload,
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, attPath);
      }
    }
  }
}

export async function listMyFirestoreTrainingSessions(): Promise<TrainingSessionRecord[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];
  const uid = user.uid;

  let sessionsSnap;
  try {
    sessionsSnap = await getDocs(
      query(collection(db, TRAINING_SESSIONS_COLLECTION), where('teacherUid', '==', uid))
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, TRAINING_SESSIONS_COLLECTION);
  }

  const results: TrainingSessionRecord[] = [];
  for (const sDoc of sessionsSnap.docs) {
    const sData = sDoc.data() as Record<string, unknown>;
    const attPath = `${TRAINING_SESSIONS_COLLECTION}/${sDoc.id}/attendees`;
    let attSnap;
    try {
      attSnap = await getDocs(
        query(collection(db, TRAINING_SESSIONS_COLLECTION, sDoc.id, 'attendees'), where('teacherUid', '==', uid))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, attPath);
    }

    const attendees: TrainingAttendeeRecord[] = attSnap.docs
      .map((aDoc) => {
        const a = aDoc.data() as Record<string, unknown>;
        return {
          participantId: typeof a.participantId === 'string' ? a.participantId : aDoc.id,
          studentName: typeof a.studentName === 'string' ? a.studentName : 'Élève',
          groupName: typeof a.groupName === 'string' ? a.groupName : null,
          joinedAt: typeof a.joinedAt === 'number' ? a.joinedAt : 0,
          lastSeenAt: typeof a.lastSeenAt === 'number' ? a.lastSeenAt : 0,
          durationMinutes: typeof a.durationMinutes === 'number' ? a.durationMinutes : 1,
          presenceConfirmed: Boolean(a.presenceConfirmed),
          lastPresenceAckAt: typeof a.lastPresenceAckAt === 'number' ? a.lastPresenceAckAt : null,
          screenAwayCount: typeof a.screenAwayCount === 'number' ? a.screenAwayCount : 0,
          handRaisedCount: typeof a.handRaisedCount === 'number' ? a.handRaisedCount : 0,
          questions: Array.isArray(a.questions)
            ? a.questions.filter((q): q is string => typeof q === 'string')
            : [],
          spokeInClass: Boolean(a.spokeInClass),
          submittedCopy: Boolean(a.submittedCopy),
          submissionStatus: (
            a.submissionStatus === 'pending' ||
            a.submissionStatus === 'correct' ||
            a.submissionStatus === 'needs_work'
              ? a.submissionStatus
              : 'none'
          ) as TrainingSubmissionStatus,
          grade: typeof a.grade === 'string' ? a.grade : '',
          remark: typeof a.remark === 'string' ? a.remark : '',
          rating: typeof a.rating === 'number' ? a.rating : null,
          ratingComment: typeof a.ratingComment === 'string' ? a.ratingComment : '',
        };
      })
      .sort((a, b) => a.joinedAt - b.joinedAt);

    results.push({
      roomCode: typeof sData.roomCode === 'string' ? sData.roomCode : '',
      courseTitle: typeof sData.courseTitle === 'string' ? sData.courseTitle : 'Calcul littéral',
      teacherName: typeof sData.teacherName === 'string' ? sData.teacherName : 'Formateur',
      teacherCodeId: toFirebaseTrainerId(uid),
      isOpen: Boolean(sData.isOpen),
      startedAt: typeof sData.startedAt === 'number' ? sData.startedAt : 0,
      endedAt: typeof sData.endedAt === 'number' ? sData.endedAt : null,
      status: sData.status === 'completed' ? 'completed' : 'live',
      plannedDurationMin:
        typeof sData.plannedDurationMin === 'number' ? sData.plannedDurationMin : null,
      attendees,
    });
  }

  return results.sort((a, b) => b.startedAt - a.startedAt);
}


