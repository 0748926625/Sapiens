import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { MATCHING_BOARDS } from './src/data/matchingBoards.ts';
import {
  extractVerifiedSessionFromReq,
  getClassRoomCount,
  getUploadedClassroomVideo,
  getVideoStorageDir,
  handleClassDisconnect,
  handleClassroomCookiePost,
  handleClassroomLogoutPost,
  handleClassroomMessage,
  handleClassroomSessionGet,
  handleOpenClassroomsGet,
  isActiveClassroomParticipant,
  isAuthorizedTeacherMediaRequest,
  isClassRoomCodeTaken,
  isSafeClassroomRequestOrigin,
  isVerifiedTeacherRequest,
  isVideoStreamAuthorizedForRequest,
  registerClassLobbySocket,
  registerUploadedClassroomVideo,
  verifyRatingTicket,
  type SocketClassBinding,
} from './server/classroomHandler.ts';
import { getClassroomIceServers } from './server/turnService.ts';
import { transcribeHandwritingToLatex } from './server/geminiQuiz.ts';
import { verifyFirebaseIdToken } from './server/firebaseTokenVerifier.ts';
import {
  approveTrainerAccessRequest,
  checkAuthRateLimit,
  claimAdminPassword,
  createStudentFormationRequest,
  createTrainerCode,
  deleteStudentFormationRequest,
  deleteTrainerAccessRequest,
  deleteTrainerCode,
  deleteTrainingSession,
  extractBearerToken,
  getAdminStatus,
  getMyTrainerProfile,
  getTrainerRequestStatus,
  issueAuthToken,
  listCourseRatings,
  listPublicTrainerProfiles,
  listStudentFormationRequests,
  listTrainerAccessRequests,
  listTrainerCodes,
  listTrainingSessionsForAdmin,
  listTrainingSessionsForTrainer,
  recordCourseRating,
  regenerateTrainerCode,
  rejectTrainerAccessRequest,
  respondToStudentFormationRequest,
  submitTrainerAccessRequest,
  updateAdminPassword,
  updateTrainerCode,
  upsertMyTrainerProfile,
  upvoteStudentFormationRequest,
  verifyAdminPassword,
  verifyAuthToken,
  verifyTrainerPassword,
} from './server/authStore.ts';
import type {
  ChallengeFormat,
  OpenChallengeRoomSummary,
  PlayerState,
  RoomState,
  ServerMessage,
} from './src/types/multiplayer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface InternalRoom extends RoomState {
  createdAt: number;
  lastActivityAt: number;
  sockets: Map<string, WebSocket>;
}

const rooms = new Map<string, InternalRoom>();
const challengeLobbySockets = new Set<WebSocket>();

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const generateRoomCode = (): string => {
  for (let attempt = 0; attempt < 30; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!rooms.has(code) && !isClassRoomCodeTaken(code)) return code;
  }
  return `R${Date.now().toString().slice(-3)}`;
};

const toPublicRoom = (room: InternalRoom): RoomState => ({
  code: room.code,
  format: room.format,
  isOpen: room.isOpen,
  hostId: room.hostId,
  phase: room.phase,
  maxErrors: room.maxErrors,
  startBoardIdx: room.startBoardIdx,
  startedAt: room.startedAt,
  winnerId: room.winnerId,
  winReason: room.winReason,
  players: room.players,
});

const getOpenChallengeRooms = (): OpenChallengeRoomSummary[] => {
  const list: OpenChallengeRoomSummary[] = [];
  rooms.forEach((r) => {
    if (!r.isOpen || r.phase !== 'lobby') return;
    const maxPlayers = r.format === 'duel' ? 2 : 24;
    if (r.players.length >= maxPlayers) return;
    const host = r.players.find((p) => p.id === r.hostId) || r.players[0];
    list.push({
      code: r.code,
      format: r.format,
      hostName: host?.name || 'Hôte',
      playerCount: r.players.length,
      maxPlayers,
      maxErrors: r.maxErrors,
      startBoardIdx: r.startBoardIdx,
      createdAt: r.createdAt,
    });
  });
  return list.sort((a, b) => b.createdAt - a.createdAt);
};

const broadcastOpenChallengeRooms = () => {
  const payload: ServerMessage = { type: 'room:open_list', rooms: getOpenChallengeRooms() };
  challengeLobbySockets.forEach((clientWs) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      sendToSocket(clientWs, payload);
    } else {
      challengeLobbySockets.delete(clientWs);
    }
  });
};

const sendToSocket = (ws: WebSocket | undefined, payload: ServerMessage) => {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(payload));
};

const broadcastRoom = (room: InternalRoom, extra?: ServerMessage) => {
  const stateMsg: ServerMessage = { type: 'room:state', room: toPublicRoom(room) };
  room.sockets.forEach((ws) => {
    sendToSocket(ws, stateMsg);
    if (extra) sendToSocket(ws, extra);
  });
};

const evaluateWinner = (room: InternalRoom) => {
  if (room.phase !== 'playing') return;
  const active = room.players.filter((p) => !p.eliminated);

  // Someone completed all remaining boards
  const finishers = active.filter((p) => p.finishedAll);
  if (finishers.length > 0) {
    const sorted = [...finishers].sort((a, b) => {
      if (a.errors !== b.errors) return a.errors - b.errors;
      if (b.score !== a.score) return b.score - a.score;
      return (a.finishedAt ?? 0) - (b.finishedAt ?? 0);
    });
    room.phase = 'finished';
    room.winnerId = sorted[0].id;
    room.winReason = 'Parcours terminé en tête !';
    return;
  }

  // Last survivor standing when >= 2 players entered
  if (room.players.length >= 2 && active.length === 1) {
    room.phase = 'finished';
    room.winnerId = active[0].id;
    room.winReason =
      room.format === 'duel'
        ? 'Adversaire éliminé par les erreurs !'
        : 'Dernier survivant en jeu !';
    return;
  }

  // All players eliminated simultaneously/sequentially
  if (active.length === 0 && room.players.length > 0) {
    const sorted = [...room.players].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return (b.eliminatedAt ?? 0) - (a.eliminatedAt ?? 0);
    });
    room.phase = 'finished';
    room.winnerId = sorted[0].id;
    room.winReason = 'Meilleur score avant élimination !';
  }
};

// Periodically purge inactive rooms (> 2 hours)
setInterval(() => {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  rooms.forEach((room, code) => {
    if (room.lastActivityAt < cutoff) {
      rooms.delete(code);
    }
  });
}, 10 * 60 * 1000);

async function startServer() {
  const app = express();
  const MOBILE_APP_ORIGINS = new Set([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
  ]);
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && MOBILE_APP_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, X-Tracking-Token, X-Teacher-Media-Token'
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });
  const smallJsonParser = express.json({ limit: '64kb' });
  const LARGE_BODY_ROUTES = new Set([
    '/api/trainer/profile/me',
    '/api/classroom/handwriting-to-latex',
    '/api/tutorial/handwriting-to-latex',
  ]);
  app.use((req, res, next) => {
    if (LARGE_BODY_ROUTES.has(req.path) || req.path.startsWith('/api/classroom/video')) {
      next();
      return;
    }
    smallJsonParser(req, res, next);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size, classrooms: getClassRoomCount() });
  });

  app.get('/api/classrooms/open', handleOpenClassroomsGet);
  app.get('/api/rooms/open', (_req, res) => {
    res.json({ rooms: getOpenChallengeRooms() });
  });

  app.get('/api/classroom/session', handleClassroomSessionGet);
  app.post('/api/classroom/cookie', handleClassroomCookiePost);
  app.post('/api/classroom/logout', handleClassroomLogoutPost);

  app.post('/api/classroom/ice-servers', async (req, res) => {
    if (!checkAuthRateLimit(req, 45, 5 * 60 * 1000, 'ice-servers')) {
      res.status(429).json({ error: 'Trop de requêtes audio. Patientez quelques instants.' });
      return;
    }
    if (!isSafeClassroomRequestOrigin(req)) {
      res.status(403).json({ error: 'Origine non autorisée.' });
      return;
    }
    const session = extractVerifiedSessionFromReq(req);
    const bodyRoom = typeof req.body?.roomCode === 'string' ? req.body.roomCode.trim().toUpperCase() : '';
    const bodyPid = typeof req.body?.participantId === 'string' ? req.body.participantId.trim() : '';
    const allowedByParticipant =
      bodyRoom.length > 0 && bodyPid.length > 0 && isActiveClassroomParticipant(bodyRoom, bodyPid);

    if (!session && !allowedByParticipant) {
      res.status(401).json({ error: 'Session de classe active requise pour le relais audio.' });
      return;
    }
    const result = await getClassroomIceServers();
    res.json({
      ok: true,
      provider: result.provider,
      iceServers: result.iceServers,
      ttlSec: result.ttlSec,
    });
  });

  const ALLOWED_CLASSROOM_VIDEO_MIME: Record<string, string> = {
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/ogg': '.ogv',
    'video/quicktime': '.mov',
    'video/x-matroska': '.mkv',
  };
  const MAX_CLASSROOM_VIDEO_BYTES = 120 * 1024 * 1024; // 120 MB

  app.post('/api/classroom/video', (req, res) => {
    if (!isSafeClassroomRequestOrigin(req)) {
      res.status(403).json({ error: 'Origine non autorisée.' });
      return;
    }
    if (!checkAuthRateLimit(req, 20, 10 * 60 * 1000, 'classroom_video_upload')) {
      res.status(429).json({ error: 'Trop d’envois de vidéos. Patientez quelques instants.' });
      return;
    }
    const roomCode =
      typeof req.query?.roomCode === 'string' ? req.query.roomCode.trim().toUpperCase() : '';
    if (!roomCode || !isAuthorizedTeacherMediaRequest(req, roomCode)) {
      res.status(401).json({ error: 'Accès formateur requis pour charger une vidéo au tableau.' });
      return;
    }

    const rawContentType = String(req.headers['content-type'] || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const ext = ALLOWED_CLASSROOM_VIDEO_MIME[rawContentType];
    if (!ext) {
      res.status(400).json({
        error: 'Format vidéo non pris en charge (utilisez MP4, WebM, MOV ou OGG).',
      });
      return;
    }

    const declaredLength = Number(req.headers['content-length']);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_CLASSROOM_VIDEO_BYTES) {
      res.status(413).json({
        error: 'Vidéo trop volumineuse (maximum 120 Mo). Compressez la vidéo ou utilisez un lien YouTube.',
      });
      return;
    }

    const videoId = `vid-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const safeRoom = roomCode.replace(/[^A-Z0-9]/g, '');
    const filePath = path.join(getVideoStorageDir(), `${safeRoom}-${videoId}${ext}`);
    const outStream = fs.createWriteStream(filePath);
    let receivedBytes = 0;
    let aborted = false;

    const cleanupPartial = () => {
      try {
        outStream.destroy();
      } catch {
        // ignore
      }
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {
        // ignore
      }
    };

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      receivedBytes += chunk.length;
      if (receivedBytes > MAX_CLASSROOM_VIDEO_BYTES) {
        aborted = true;
        cleanupPartial();
        req.destroy();
        if (!res.headersSent) {
          res.status(413).json({
            error: 'Vidéo trop volumineuse (maximum 120 Mo).',
          });
        }
        return;
      }
      if (!outStream.write(chunk)) {
        req.pause();
        outStream.once('drain', () => {
          if (!aborted) req.resume();
        });
      }
    });

    req.on('end', () => {
      if (aborted) return;
      outStream.end(() => {
        if (receivedBytes === 0) {
          cleanupPartial();
          if (!res.headersSent) {
            res.status(400).json({ error: 'Fichier vidéo vide.' });
          }
          return;
        }
        registerUploadedClassroomVideo(roomCode, videoId, filePath, rawContentType, receivedBytes);
        if (!res.headersSent) {
          res.status(201).json({
            ok: true,
            videoId,
            sizeBytes: receivedBytes,
            mimeType: rawContentType,
          });
        }
      });
    });

    req.on('error', () => {
      if (aborted) return;
      aborted = true;
      cleanupPartial();
      if (!res.headersSent) {
        res.status(500).json({ error: 'Erreur lors du transfert de la vidéo.' });
      }
    });

    outStream.on('error', () => {
      if (aborted) return;
      aborted = true;
      cleanupPartial();
      if (!res.headersSent) {
        res.status(500).json({ error: 'Erreur d’écriture vidéo sur le serveur.' });
      }
    });
  });

  app.get('/api/classroom/video/:roomCode/:videoId', (req, res) => {
    const roomCode = typeof req.params.roomCode === 'string' ? req.params.roomCode.trim().toUpperCase() : '';
    const videoId = typeof req.params.videoId === 'string' ? req.params.videoId.trim() : '';
    if (!roomCode || !videoId || !isVideoStreamAuthorizedForRequest(req, roomCode)) {
      res.status(401).json({ error: 'Accès autorisé uniquement aux participants de la classe.' });
      return;
    }

    const stored = getUploadedClassroomVideo(roomCode, videoId);
    if (!stored) {
      res.status(404).json({ error: 'Vidéo introuvable.' });
      return;
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(stored.filePath);
    } catch {
      res.status(404).json({ error: 'Vidéo introuvable.' });
      return;
    }

    const fileSize = stat.size;
    const rangeHeader = req.headers.range;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', stored.mimeType || 'video/mp4');
    res.setHeader('Cache-Control', 'private, max-age=3600');

    if (rangeHeader) {
      const parts = rangeHeader.replace(/bytes=/, '').split('-');
      const start = Number.parseInt(parts[0] || '0', 10);
      const parsedEnd = parts[1] ? Number.parseInt(parts[1], 10) : fileSize - 1;
      const safeStart = Number.isFinite(start) && start >= 0 ? start : 0;
      const safeEnd = Number.isFinite(parsedEnd)
        ? Math.min(fileSize - 1, parsedEnd)
        : fileSize - 1;

      if (safeStart >= fileSize || safeStart > safeEnd) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }

      const chunkSize = safeEnd - safeStart + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${safeStart}-${safeEnd}/${fileSize}`);
      res.setHeader('Content-Length', String(chunkSize));
      fs.createReadStream(stored.filePath, { start: safeStart, end: safeEnd }).pipe(res);
      return;
    }

    res.status(200);
    res.setHeader('Content-Length', String(fileSize));
    fs.createReadStream(stored.filePath).pipe(res);
  });

  app.get('/api/classroom/ratings', (req, res) => {
    const trainerId = typeof req.query?.trainerId === 'string' ? req.query.trainerId.trim() : '';
    const data = listCourseRatings(trainerId || null, 40);
    res.json({ ok: true, ...data });
  });

  app.post('/api/classroom/ratings', (req, res) => {
    if (!checkAuthRateLimit(req, 20, 10 * 60 * 1000, 'course-rating')) {
      res.status(429).json({ error: 'Trop de notes envoyées. Patientez quelques minutes.' });
      return;
    }
    if (!isSafeClassroomRequestOrigin(req)) {
      res.status(403).json({ error: 'Origine non autorisée.' });
      return;
    }
    const ticket = verifyRatingTicket(req.body?.ratingTicket);
    if (!ticket) {
      res.status(401).json({
        error: 'Session non vérifiée ou expirée pour noter ce cours.',
      });
      return;
    }
    const ratingVal = Number(req.body?.rating);
    const comment = typeof req.body?.comment === 'string' ? req.body.comment : '';
    const result = recordCourseRating({
      roomCode: ticket.roomCode,
      participantId: ticket.participantId,
      courseTitle: ticket.courseTitle,
      teacherCodeId: ticket.teacherCodeId,
      teacherName: ticket.teacherName,
      studentName: ticket.studentName,
      rating: ratingVal,
      comment,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ ok: true, rating: result.rating });
  });

  app.post(
    '/api/classroom/handwriting-to-latex',
    express.json({ limit: '4mb' }),
    async (req, res) => {
      const token = extractBearerToken(req);
      const verified = verifyAuthToken(token, 'trainer');
      if (!verified && !isVerifiedTeacherRequest(req)) {
        res.status(401).json({ error: 'Accès formateur requis pour l’écriture LaTeX au tableau.' });
        return;
      }
      if (!checkAuthRateLimit(req, 360, 10 * 60 * 1000, 'board_latex_ocr')) {
        res.status(429).json({
          error: 'Trop de reconnaissances en peu de temps. Patientez quelques instants.',
        });
        return;
      }
      try {
        const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64 : '';
        const courseTitle = typeof req.body?.courseTitle === 'string' ? req.body.courseTitle : undefined;
        if (!imageBase64) {
          res.status(400).json({ error: 'Image manuscrite manquante.' });
          return;
        }
        const out = await transcribeHandwritingToLatex({ imageBase64, courseTitle });
        res.json({ ok: true, latex: out.latex });
      } catch (err) {
        const status =
          typeof (err as { statusCode?: number })?.statusCode === 'number'
            ? (err as { statusCode: number }).statusCode
            : 500;
        const message =
          err instanceof Error ? err.message : 'Erreur lors de la reconnaissance LaTeX.';
        res.status(status).json({ error: message });
      }
    }
  );

  app.post(
    '/api/tutorial/handwriting-to-latex',
    express.json({ limit: '4mb' }),
    async (req, res) => {
      if (!isSafeClassroomRequestOrigin(req)) {
        res.status(403).json({ error: 'Origine non autorisée.' });
        return;
      }
      if (!checkAuthRateLimit(req, 240, 10 * 60 * 1000, 'tutorial_latex_ocr')) {
        res.status(429).json({
          error: 'Trop de reconnaissances en peu de temps. Patientez quelques instants.',
        });
        return;
      }
      try {
        const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64 : '';
        const courseTitle = typeof req.body?.courseTitle === 'string' ? req.body.courseTitle : undefined;
        if (!imageBase64) {
          res.status(400).json({ error: 'Image manuscrite manquante.' });
          return;
        }
        const out = await transcribeHandwritingToLatex({ imageBase64, courseTitle });
        res.json({ ok: true, latex: out.latex });
      } catch (err) {
        const status =
          typeof (err as { statusCode?: number })?.statusCode === 'number'
            ? (err as { statusCode: number }).statusCode
            : 500;
        const message =
          err instanceof Error ? err.message : 'Erreur lors de la reconnaissance LaTeX.';
        res.status(status).json({ error: message });
      }
    }
  );

  const requireAdmin = (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    const token = extractBearerToken(req);
    const verified = verifyAuthToken(token, 'admin');
    if (!verified) {
      res.status(401).json({ error: 'Accès administrateur requis.' });
      return;
    }
    next();
  };

  app.get('/api/auth/admin/status', (_req, res) => {
    res.json(getAdminStatus());
  });

  app.post('/api/auth/admin/claim', (req, res) => {
    if (!checkAuthRateLimit(req)) {
      res.status(429).json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = claimAdminPassword(password);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    const token = issueAuthToken('admin', undefined, 'Admin');
    res.json({ ok: true, token, role: 'admin' });
  });

  app.post('/api/auth/admin/login', (req, res) => {
    if (!checkAuthRateLimit(req)) {
      res.status(429).json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
      return;
    }
    const status = getAdminStatus();
    if (!status.configured) {
      res.status(409).json({ error: 'Mot de passe administrateur non encore configuré.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!verifyAdminPassword(password)) {
      res.status(401).json({ error: 'Mot de passe administrateur incorrect.' });
      return;
    }
    const token = issueAuthToken('admin', undefined, 'Admin');
    res.json({ ok: true, token, role: 'admin' });
  });

  app.post('/api/auth/admin/password', requireAdmin, (req, res) => {
    if (!checkAuthRateLimit(req, 15, 5 * 60 * 1000, 'admin-pw')) {
      res.status(429).json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
      return;
    }
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const result = updateAdminPassword(currentPassword, newPassword);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/auth/trainer/login', (req, res) => {
    if (!checkAuthRateLimit(req)) {
      res.status(429).json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
      return;
    }
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const result = verifyTrainerPassword(code);
    if (!result.ok) {
      res.status(401).json({ error: 'Code formateur invalide ou désactivé.' });
      return;
    }
    const token = issueAuthToken('trainer', result.record.id, result.record.label);
    res.json({ ok: true, token, role: 'trainer', label: result.record.label });
  });

  app.post('/api/auth/trainer/google', async (req, res) => {
    if (!checkAuthRateLimit(req, 30, 5 * 60 * 1000, 'trainer_google')) {
      res.status(429).json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
      return;
    }
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (!idToken) {
      res.status(400).json({ error: 'Jeton Google manquant.' });
      return;
    }
    try {
      const fbUser = await verifyFirebaseIdToken(idToken);
      const trainerId = `fb-${fbUser.uid}`;
      const token = issueAuthToken('trainer', trainerId, fbUser.name);
      res.json({
        ok: true,
        token,
        role: 'trainer',
        trainerId,
        label: fbUser.name,
        email: fbUser.email,
        photoUrl: fbUser.picture,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Authentification Google impossible.';
      res.status(401).json({ error: message });
    }
  });

  app.get('/api/auth/verify', (req, res) => {
    const token = extractBearerToken(req);
    const verified = verifyAuthToken(token);
    if (!verified) {
      res.status(401).json({ valid: false });
      return;
    }
    res.json({ valid: true, role: verified.role, label: verified.label || null });
  });

  app.get('/api/admin/trainer-codes', requireAdmin, (_req, res) => {
    res.json({ codes: listTrainerCodes() });
  });

  app.post('/api/admin/trainer-codes', requireAdmin, (req, res) => {
    const label = typeof req.body?.label === 'string' ? req.body.label : undefined;
    const customCode = typeof req.body?.customCode === 'string' ? req.body.customCode : undefined;
    const result = createTrainerCode(label, customCode);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ record: result.record, plainPassword: result.plainPassword });
  });

  app.patch('/api/admin/trainer-codes/:id', requireAdmin, (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const active = typeof req.body?.active === 'boolean' ? req.body.active : undefined;
    const label = typeof req.body?.label === 'string' ? req.body.label : undefined;
    const updated = updateTrainerCode(id, { active, label });
    if (!updated) {
      res.status(404).json({ error: 'Code formateur introuvable.' });
      return;
    }
    res.json({ record: updated });
  });

  app.post('/api/admin/trainer-codes/:id/regenerate', requireAdmin, (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const result = regenerateTrainerCode(id);
    if (!result) {
      res.status(404).json({ error: 'Code formateur introuvable.' });
      return;
    }
    res.json({ record: result.record, plainPassword: result.plainPassword });
  });

  app.delete('/api/admin/trainer-codes/:id', requireAdmin, (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const removed = deleteTrainerCode(id);
    if (!removed) {
      res.status(404).json({ error: 'Code formateur introuvable.' });
      return;
    }
    res.json({ ok: true });
  });

  // Public & authenticated trainer profile routes (YouTube previews + bio)
  app.get('/api/trainers/profiles', (_req, res) => {
    res.json({ profiles: listPublicTrainerProfiles() });
  });

  app.get('/api/trainer/profile/me', (req, res) => {
    const token = extractBearerToken(req);
    const verified = verifyAuthToken(token);
    if (!verified || (verified.role !== 'trainer' && verified.role !== 'admin')) {
      res.status(401).json({ error: 'Accès formateur requis.' });
      return;
    }
    res.json({ profile: getMyTrainerProfile(verified) });
  });

  app.put('/api/trainer/profile/me', express.json({ limit: '1mb' }), (req, res) => {
    const token = extractBearerToken(req);
    const verified = verifyAuthToken(token);
    if (!verified || (verified.role !== 'trainer' && verified.role !== 'admin')) {
      res.status(401).json({ error: 'Accès formateur requis. Veuillez vous reconnecter.' });
      return;
    }
    const result = upsertMyTrainerProfile(verified, (req.body || {}) as Record<string, unknown>);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, profile: result.profile });
  });

  app.use('/api', (err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    const status = (err as { status?: number; type?: string } | null)?.status;
    const errType = (err as { type?: string } | null)?.type;
    if (errType === 'entity.too.large' || status === 413) {
      res.status(413).json({
        error: 'Fichier ou image trop volumineux pour le serveur. Réduisez la taille de la photo et réessayez.',
      });
      return;
    }
    if (err instanceof SyntaxError && status === 400) {
      res.status(400).json({ error: 'Format de requête JSON invalide.' });
      return;
    }
    next(err);
  });

  // Public trainer formation proposal / access request
  app.post('/api/trainer-requests', (req, res) => {
    if (!checkAuthRateLimit(req, 10, 15 * 60 * 1000, 'trainer_req')) {
      res.status(429).json({ error: 'Trop de demandes envoyées. Réessayez dans quelques minutes.' });
      return;
    }
    const result = submitTrainerAccessRequest({
      name: req.body?.name,
      contact: req.body?.contact,
      formationTitle: req.body?.formationTitle,
      message: req.body?.message,
      password: req.body?.password,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({
      ok: true,
      request: result.request,
      trackingToken: result.trackingToken,
    });
  });

  app.get('/api/trainer-requests/status', (req, res) => {
    const id = typeof req.query?.id === 'string' ? req.query.id : '';
    const headerToken = req.headers['x-tracking-token'];
    const token = typeof headerToken === 'string' ? headerToken.trim() : '';
    const result = getTrainerRequestStatus(id, token);
    if (!result.ok) {
      res.status(404).json({ error: 'Suivi de demande introuvable.' });
      return;
    }
    res.json({
      status: result.status,
      formationTitle: result.formationTitle,
      reviewedAt: result.reviewedAt,
      rejectionReason: result.rejectionReason,
    });
  });

  // Super Admin management of trainer proposals
  app.get('/api/admin/trainer-requests', requireAdmin, (_req, res) => {
    res.json({ requests: listTrainerAccessRequests() });
  });

  app.post('/api/admin/trainer-requests/:id/approve', requireAdmin, (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const result = approveTrainerAccessRequest(id);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, request: result.request, codeRecord: result.codeRecord });
  });

  app.post('/api/admin/trainer-requests/:id/reject', requireAdmin, (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const result = rejectTrainerAccessRequest(id, reason);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, request: result.request });
  });

  app.delete('/api/admin/trainer-requests/:id', requireAdmin, (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const removed = deleteTrainerAccessRequest(id);
    if (!removed) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }
    res.json({ ok: true });
  });

  // Student-initiated formation / lesson requests
  const resolveVoterKey = (req: express.Request): string => {
    const bodyVoter = typeof req.body?.voterId === 'string' ? req.body.voterId.trim().slice(0, 64) : '';
    if (bodyVoter.length >= 6) return `v:${bodyVoter}`;
    const fwd = req.headers['x-forwarded-for'];
    const ip =
      (typeof fwd === 'string' ? fwd.split(',')[0]?.trim() : '') ||
      req.socket.remoteAddress ||
      'anon';
    return `ip:${ip}`;
  };

  app.get('/api/student-formation-requests', (_req, res) => {
    res.json({ ok: true, requests: listStudentFormationRequests() });
  });

  app.post('/api/student-formation-requests', (req, res) => {
    if (!checkAuthRateLimit(req, 12, 10 * 60 * 1000, 'student_form_req')) {
      res.status(429).json({ error: 'Trop de demandes envoyées. Réessayez dans quelques minutes.' });
      return;
    }
    const result = createStudentFormationRequest({
      studentName: req.body?.studentName,
      subject: req.body?.subject,
      lessonTitle: req.body?.lessonTitle,
      level: req.body?.level,
      details: req.body?.details,
      voterKey: resolveVoterKey(req),
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ ok: true, request: result.request });
  });

  app.post('/api/student-formation-requests/:id/support', (req, res) => {
    if (!checkAuthRateLimit(req, 40, 10 * 60 * 1000, 'student_form_support')) {
      res.status(429).json({ error: 'Trop de clics de soutien. Patientez quelques instants.' });
      return;
    }
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const result = upvoteStudentFormationRequest(id, resolveVoterKey(req));
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      ok: true,
      request: result.request,
      alreadySupported: result.alreadySupported,
    });
  });

  app.post('/api/trainer/formation-requests/:id/respond', (req, res) => {
    const token = extractBearerToken(req);
    const verified = verifyAuthToken(token);
    if (!verified || (verified.role !== 'trainer' && verified.role !== 'admin')) {
      res.status(401).json({ error: 'Accès formateur ou administrateur requis.' });
      return;
    }
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const result = respondToStudentFormationRequest(id, verified, {
      status: req.body?.status,
      trainerNote: req.body?.trainerNote,
      roomCode: req.body?.roomCode,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, request: result.request });
  });

  app.delete('/api/admin/formation-requests/:id', requireAdmin, (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const removed = deleteStudentFormationRequest(id);
    if (!removed) {
      res.status(404).json({ error: 'Demande de formation introuvable.' });
      return;
    }
    res.json({ ok: true });
  });

  // Training sessions & participants tracking (Trainer & Admin)
  app.get('/api/trainer/training-sessions', (req, res) => {
    const token = extractBearerToken(req);
    const verified = verifyAuthToken(token);
    if (!verified || (verified.role !== 'trainer' && verified.role !== 'admin')) {
      res.status(401).json({ error: 'Accès formateur requis.' });
      return;
    }
    res.json({ ok: true, sessions: listTrainingSessionsForTrainer(verified) });
  });

  app.get('/api/admin/training-sessions', requireAdmin, (_req, res) => {
    res.json({ ok: true, sessions: listTrainingSessionsForAdmin() });
  });

  app.delete('/api/admin/training-sessions/:roomCode', requireAdmin, (req, res) => {
    const roomCode = typeof req.params.roomCode === 'string' ? req.params.roomCode : '';
    const rawStartedAt = typeof req.query?.startedAt === 'string' ? Number(req.query.startedAt) : NaN;
    const startedAt = Number.isFinite(rawStartedAt) ? rawStartedAt : undefined;
    const removed = deleteTrainingSession(roomCode, startedAt);
    if (!removed) {
      res.status(404).json({ error: 'Séance introuvable.' });
      return;
    }
    res.json({ ok: true });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 2 * 1024 * 1024, // 2 MB cap per WebSocket frame
  });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (reqUrl.pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
    let joinedRoomCode: string | null = null;
    let joinedPlayerId: string | null = null;
    const cookieSession = extractVerifiedSessionFromReq(req);
    const classBinding: SocketClassBinding = {
      roomCode: null,
      participantId: null,
      isTeacherVerified: false,
      cookieSession,
    };

    registerClassLobbySocket(ws);
    challengeLobbySockets.add(ws);
    sendToSocket(ws, { type: 'room:open_list', rooms: getOpenChallengeRooms() });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      if (handleClassroomMessage(ws, msg, classBinding, (code) => rooms.has(code))) {
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';

      if (type === 'room:list_open') {
        sendToSocket(ws, { type: 'room:open_list', rooms: getOpenChallengeRooms() });
        return;
      }

      if (type === 'room:create') {
        const playerId = typeof msg.playerId === 'string' ? msg.playerId.trim() : '';
        const rawName = typeof msg.name === 'string' ? msg.name.trim() : '';
        const name = rawName.slice(0, 20) || 'Élève 1';
        const format: ChallengeFormat = msg.format === 'duel' ? 'duel' : 'competition';
        const maxErrorsRaw = typeof msg.maxErrors === 'number' ? msg.maxErrors : 3;
        const maxErrors = Math.min(5, Math.max(1, Math.round(maxErrorsRaw)));
        const startRaw = typeof msg.startBoardIdx === 'number' ? msg.startBoardIdx : 0;
        const startBoardIdx = Math.min(MATCHING_BOARDS.length - 1, Math.max(0, Math.round(startRaw)));
        const isOpen = Boolean(msg.isOpen);

        if (!playerId) {
          sendToSocket(ws, { type: 'room:error', message: 'Identifiant joueur manquant.' });
          return;
        }

        const code = generateRoomCode();
        const hostPlayer: PlayerState = {
          id: playerId,
          name,
          connected: true,
          boardIdx: startBoardIdx,
          matchedPairIds: [],
          errors: 0,
          score: 0,
          eliminated: false,
          eliminatedAt: null,
          finishedAll: false,
          finishedAt: null,
        };

        const room: InternalRoom = {
          code,
          format,
          isOpen,
          hostId: playerId,
          phase: 'lobby',
          maxErrors,
          startBoardIdx,
          startedAt: null,
          winnerId: null,
          winReason: null,
          players: [hostPlayer],
          createdAt: Date.now(),
          lastActivityAt: Date.now(),
          sockets: new Map([[playerId, ws]]),
        };

        rooms.set(code, room);
        joinedRoomCode = code;
        joinedPlayerId = playerId;

        sendToSocket(ws, { type: 'room:joined', roomCode: code, playerId });
        broadcastRoom(room);
        if (room.isOpen) broadcastOpenChallengeRooms();
        return;
      }

      if (type === 'room:join' || type === 'room:rejoin') {
        const roomCode =
          typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
        const playerId = typeof msg.playerId === 'string' ? msg.playerId.trim() : '';
        const rawName = typeof msg.name === 'string' ? msg.name.trim() : '';
        const name = rawName.slice(0, 20) || 'Élève';

        const room = rooms.get(roomCode);
        if (!room) {
          sendToSocket(ws, {
            type: 'room:error',
            message: `Aucun salon trouvé avec le code « ${roomCode} ».`,
          });
          return;
        }

        room.lastActivityAt = Date.now();
        const existing = room.players.find((p) => p.id === playerId);

        if (existing) {
          existing.connected = true;
          if (rawName) existing.name = name;
          room.sockets.set(playerId, ws);
          joinedRoomCode = roomCode;
          joinedPlayerId = playerId;
          sendToSocket(ws, { type: 'room:joined', roomCode, playerId });
          broadcastRoom(room);
          return;
        }

        if (type === 'room:rejoin') {
          sendToSocket(ws, { type: 'room:error', message: 'Session expirée dans ce salon.' });
          return;
        }

        if (room.phase !== 'lobby') {
          sendToSocket(ws, {
            type: 'room:error',
            message: 'La partie a déjà commencé dans ce salon.',
          });
          return;
        }

        const maxPlayers = room.format === 'duel' ? 2 : 24;
        if (room.players.length >= maxPlayers) {
          sendToSocket(ws, {
            type: 'room:error',
            message:
              room.format === 'duel'
                ? 'Ce duel est déjà complet (2 joueurs maximum).'
                : 'Ce salon a atteint la limite de 24 joueurs.',
          });
          return;
        }

        const newPlayer: PlayerState = {
          id: playerId,
          name,
          connected: true,
          boardIdx: room.startBoardIdx,
          matchedPairIds: [],
          errors: 0,
          score: 0,
          eliminated: false,
          eliminatedAt: null,
          finishedAll: false,
          finishedAt: null,
        };

        room.players.push(newPlayer);
        room.sockets.set(playerId, ws);
        joinedRoomCode = roomCode;
        joinedPlayerId = playerId;

        sendToSocket(ws, { type: 'room:joined', roomCode, playerId });
        broadcastRoom(room, {
          type: 'room:toast',
          message: `${name} a rejoint le salon.`,
          tone: 'info',
        });
        if (room.isOpen) broadcastOpenChallengeRooms();
        return;
      }

      if (type === 'room:start') {
        const roomCode =
          typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
        const playerId = typeof msg.playerId === 'string' ? msg.playerId.trim() : '';
        const room = rooms.get(roomCode);
        if (!room || room.hostId !== playerId) return;

        if (room.players.length < 2) {
          sendToSocket(ws, {
            type: 'room:error',
            message: 'Il faut au moins 2 joueurs pour lancer le défi.',
          });
          return;
        }

        room.phase = 'playing';
        room.startedAt = Date.now();
        room.winnerId = null;
        room.winReason = null;
        room.lastActivityAt = Date.now();
        room.players = room.players.map((p) => ({
          ...p,
          boardIdx: room.startBoardIdx,
          matchedPairIds: [],
          errors: 0,
          score: 0,
          eliminated: false,
          eliminatedAt: null,
          finishedAll: false,
          finishedAt: null,
        }));

        broadcastRoom(room, {
          type: 'room:toast',
          message:
            room.format === 'duel'
              ? 'Le duel commence ! À vous de jouer.'
              : 'La compétition est lancée ! Gare aux erreurs éliminatoires.',
          tone: 'success',
        });
        if (room.isOpen) broadcastOpenChallengeRooms();
        return;
      }

      if (type === 'room:guess') {
        const roomCode =
          typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
        const playerId = typeof msg.playerId === 'string' ? msg.playerId.trim() : '';
        const firstCardId = typeof msg.firstCardId === 'string' ? msg.firstCardId : '';
        const secondCardId = typeof msg.secondCardId === 'string' ? msg.secondCardId : '';

        const room = rooms.get(roomCode);
        if (!room || room.phase !== 'playing') return;

        const player = room.players.find((p) => p.id === playerId);
        if (!player || player.eliminated || player.finishedAll) return;

        const board = MATCHING_BOARDS[player.boardIdx];
        if (!board) return;

        const card1 = board.cards.find((c) => c.id === firstCardId);
        const card2 = board.cards.find((c) => c.id === secondCardId);
        if (!card1 || !card2 || card1.id === card2.id) return;

        if (
          player.matchedPairIds.includes(card1.pairId) ||
          player.matchedPairIds.includes(card2.pairId)
        ) {
          return;
        }

        room.lastActivityAt = Date.now();
        const playerSocket = room.sockets.get(playerId);

        if (card1.pairId === card2.pairId) {
          player.matchedPairIds.push(card1.pairId);
          player.score += 10;

          sendToSocket(playerSocket, {
            type: 'room:guess_result',
            ok: true,
            pairId: card1.pairId,
            firstCardId,
            secondCardId,
            errors: player.errors,
            maxErrors: room.maxErrors,
          });

          let toast: ServerMessage | undefined;
          const totalPairs = board.cards.length / 2;
          if (player.matchedPairIds.length >= totalPairs) {
            player.score += 20;
            if (player.boardIdx + 1 < MATCHING_BOARDS.length) {
              player.boardIdx += 1;
              player.matchedPairIds = [];
              toast = {
                type: 'room:toast',
                message: `${player.name} passe au Tableau ${player.boardIdx + 1} !`,
                tone: 'info',
              };
            } else {
              player.finishedAll = true;
              player.finishedAt = Date.now();
              player.score += Math.max(0, (room.maxErrors - player.errors) * 15);
            }
          }

          evaluateWinner(room);
          broadcastRoom(room, toast);
        } else {
          player.errors += 1;

          sendToSocket(playerSocket, {
            type: 'room:guess_result',
            ok: false,
            firstCardId,
            secondCardId,
            errors: player.errors,
            maxErrors: room.maxErrors,
          });

          let toast: ServerMessage | undefined;
          if (player.errors >= room.maxErrors) {
            player.eliminated = true;
            player.eliminatedAt = Date.now();
            toast = {
              type: 'room:toast',
              message: `${player.name} est éliminé(e) (${player.errors}/${room.maxErrors} erreurs) !`,
              tone: 'danger',
            };
          }

          evaluateWinner(room);
          broadcastRoom(room, toast);
        }
        return;
      }

      if (type === 'room:rematch') {
        const roomCode =
          typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
        const playerId = typeof msg.playerId === 'string' ? msg.playerId.trim() : '';
        const room = rooms.get(roomCode);
        if (!room || room.hostId !== playerId) return;

        room.phase = 'lobby';
        room.startedAt = null;
        room.winnerId = null;
        room.winReason = null;
        room.lastActivityAt = Date.now();
        room.players = room.players.map((p) => ({
          ...p,
          boardIdx: room.startBoardIdx,
          matchedPairIds: [],
          errors: 0,
          score: 0,
          eliminated: false,
          eliminatedAt: null,
          finishedAll: false,
          finishedAt: null,
        }));
        broadcastRoom(room);
        if (room.isOpen) broadcastOpenChallengeRooms();
        return;
      }

      if (type === 'room:leave') {
        const roomCode =
          typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
        const playerId = typeof msg.playerId === 'string' ? msg.playerId.trim() : '';
        const room = rooms.get(roomCode);
        if (!room) return;

        room.sockets.delete(playerId);
        if (room.phase === 'lobby') {
          room.players = room.players.filter((p) => p.id !== playerId);
          if (room.hostId === playerId && room.players.length > 0) {
            room.hostId = room.players[0].id;
          }
          if (room.players.length === 0) {
            rooms.delete(roomCode);
            if (room.isOpen) broadcastOpenChallengeRooms();
            return;
          }
        } else {
          const player = room.players.find((p) => p.id === playerId);
          if (player) player.connected = false;
        }
        joinedRoomCode = null;
        joinedPlayerId = null;
        broadcastRoom(room);
        if (room.isOpen) broadcastOpenChallengeRooms();
      }
    });

    ws.on('close', () => {
      challengeLobbySockets.delete(ws);
      handleClassDisconnect(ws, classBinding);
      if (!joinedRoomCode || !joinedPlayerId) return;
      const room = rooms.get(joinedRoomCode);
      if (!room) return;
      const currentWs = room.sockets.get(joinedPlayerId);
      if (currentWs === ws) {
        room.sockets.delete(joinedPlayerId);
        const player = room.players.find((p) => p.id === joinedPlayerId);
        if (player) {
          player.connected = false;
          broadcastRoom(room);
        }
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.ENABLE_HMR === 'true' ? true : false,
        watch: process.env.ENABLE_HMR === 'true' ? {} : null,
        ws: { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        return next();
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const portArgIdx = process.argv.indexOf('--port');
  const cliPort = portArgIdx !== -1 ? Number(process.argv[portArgIdx + 1]) : NaN;
  const defaultAppPort = Number(process.env.DEFAULT_APP_PORT);
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  const port =
    Number.isFinite(cliPort) && cliPort > 0
      ? cliPort
      : Number.isFinite(defaultAppPort) && defaultAppPort > 0
        ? defaultAppPort
        : process.env.NODE_ENV === 'production' &&
            Number.isFinite(envPort) &&
            envPort > 0 &&
            envPort !== nginxPort
          ? envPort
          : 3000;

  server.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
