import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BoardVideoState,
  ClassroomParticipant,
  RtcSignalPayload,
} from '../types/classroom';
import { compressVideoFrame } from '../utils/imageCompress';
import { apiUrl } from '../utils/serverUrl';

interface UseClassroomVideoBroadcastParams {
  roomCode: string | null;
  myId: string;
  isTeacher: boolean;
  teacherId: string | null;
  boardVideo: BoardVideoState | null;
  participants: ClassroomParticipant[];
  sendWs: (payload: Record<string, unknown>) => boolean;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  {
    urls: [
      'stun:stun.cloudflare.com:3478',
      'stun:stun.l.google.com:19302',
      'stun:stun1.l.google.com:19302',
    ],
  },
];

const getCameraFailureMessage = (err: unknown): string => {
  const name = (err as { name?: string } | null)?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Autorisation caméra refusée : autorise la caméra dans les réglages du navigateur.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Aucune caméra détectée sur cet appareil.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Caméra occupée par une autre application (ferme-la puis réessaie).';
  }
  if (name === 'SecurityError') {
    return 'La caméra nécessite une connexion sécurisée (HTTPS).';
  }
  return 'Impossible d’ouvrir la caméra sur cet appareil.';
};

const isPcConnected = (pc: RTCPeerConnection | undefined): boolean =>
  Boolean(
    pc &&
      (pc.connectionState === 'connected' ||
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed')
  );

export const useClassroomVideoBroadcast = ({
  roomCode,
  myId,
  isTeacher,
  teacherId,
  boardVideo,
  participants,
  sendWs,
}: UseClassroomVideoBroadcastParams) => {
  const [localCameraStream, setLocalCameraStream] = useState<MediaStream | null>(null);
  const [remoteCameraStream, setRemoteCameraStream] = useState<MediaStream | null>(null);
  const [fallbackCameraFrame, setFallbackCameraFrame] = useState<string | null>(null);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [mirrored, setMirrored] = useState<boolean>(true);
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);

  const roomCodeRef = useRef(roomCode);
  roomCodeRef.current = roomCode;
  const myIdRef = useRef(myId);
  myIdRef.current = myId;
  const isTeacherRef = useRef(isTeacher);
  isTeacherRef.current = isTeacher;
  const teacherIdRef = useRef(teacherId);
  teacherIdRef.current = teacherId;
  const boardVideoKindRef = useRef(boardVideo?.kind ?? null);
  boardVideoKindRef.current = boardVideo?.kind ?? null;
  const sendWsRef = useRef(sendWs);
  sendWsRef.current = sendWs;

  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const videoDevicesRef = useRef<MediaDeviceInfo[]>([]);
  const activeDeviceIndexRef = useRef<number>(0);
  const facingModeRef = useRef<'user' | 'environment'>('user');
  const offscreenVideoRef = useRef<HTMLVideoElement | null>(null);
  const prevBoardKindRef = useRef<string | null>(null);

  useEffect(() => {
    if (!roomCode) {
      iceServersRef.current = DEFAULT_ICE_SERVERS;
      return;
    }
    let cancelled = false;
    fetch(apiUrl('/api/classroom/ice-servers'), { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { iceServers?: RTCIceServer[] } | null) => {
        if (cancelled) return;
        if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
          iceServersRef.current = data.iceServers;
        }
      })
      .catch(() => {
        // Keep default STUN servers
      });
    return () => {
      cancelled = true;
    };
  }, [roomCode]);

  const refreshVideoDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === 'videoinput');
      videoDevicesRef.current = cams;
      setHasMultipleCameras(cams.length > 1);
    } catch {
      // Ignore enumerate failure
    }
  }, []);

  const closePeer = useCallback((peerId: string) => {
    const pc = peersRef.current.get(peerId);
    if (pc) {
      try {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.close();
      } catch {
        // ignore
      }
      peersRef.current.delete(peerId);
    }
    pendingIceRef.current.delete(peerId);
  }, []);

  const closeAllPeers = useCallback(() => {
    Array.from(peersRef.current.keys()).forEach((pid) => closePeer(pid));
  }, [closePeer]);

  const attachOffscreenVideo = useCallback((stream: MediaStream | null) => {
    if (!stream) {
      if (offscreenVideoRef.current) {
        try {
          offscreenVideoRef.current.srcObject = null;
        } catch {
          // ignore
        }
      }
      return;
    }
    let v = offscreenVideoRef.current;
    if (!v) {
      v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.autoplay = true;
      offscreenVideoRef.current = v;
    }
    if (v.srcObject !== stream) {
      v.srcObject = stream;
      void v.play().catch(() => {});
    }
  }, []);

  const stopCamera = useCallback(() => {
    closeAllPeers();
    const current = localStreamRef.current;
    if (current) {
      current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      localStreamRef.current = null;
    }
    attachOffscreenVideo(null);
    setLocalCameraStream(null);
    setCameraStarting(false);
  }, [attachOffscreenVideo, closeAllPeers]);

  const stopAllVideo = useCallback(() => {
    stopCamera();
    setRemoteCameraStream(null);
    setFallbackCameraFrame(null);
    setCameraError(null);
  }, [stopCamera]);

  const flushPendingIce = useCallback(async (peerId: string, pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.get(peerId);
    if (!queued || queued.length === 0 || !pc.remoteDescription) return;
    pendingIceRef.current.delete(peerId);
    for (const cand of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore stale ICE candidate
      }
    }
  }, []);

  const createTeacherPeerAndOffer = useCallback(
    async (studentId: string) => {
      const code = roomCodeRef.current;
      const stream = localStreamRef.current;
      if (!code || !stream || !isTeacherRef.current) return;

      closePeer(studentId);
      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 2,
      });
      peersRef.current.set(studentId, pc);

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        pc.addTrack(videoTrack, stream);
      }

      pc.onicecandidate = (ev) => {
        if (!ev.candidate || !roomCodeRef.current) return;
        sendWsRef.current({
          type: 'class:video_signal',
          roomCode: roomCodeRef.current,
          targetId: studentId,
          signal: {
            kind: 'ice',
            candidate: ev.candidate.toJSON(),
          },
        });
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          closePeer(studentId);
        }
      };

      try {
        const offer = await pc.createOffer({ offerToReceiveVideo: false, offerToReceiveAudio: false });
        if (peersRef.current.get(studentId) !== pc) return;
        await pc.setLocalDescription(offer);
        sendWsRef.current({
          type: 'class:video_signal',
          roomCode: code,
          targetId: studentId,
          signal: {
            kind: 'offer',
            sdp: offer.sdp,
            sdpType: 'offer',
          },
        });
      } catch {
        closePeer(studentId);
      }
    },
    [closePeer]
  );

  const startCamera = useCallback(
    async (
      requestedFacing: 'user' | 'environment' = facingModeRef.current,
      deviceId?: string
    ): Promise<{ ok: boolean; facingMode: 'user' | 'environment'; mirrored: boolean }> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        const msg = 'Ce navigateur ne permet pas l’accès direct à la caméra.';
        setCameraError(msg);
        return { ok: false, facingMode: requestedFacing, mirrored: requestedFacing === 'user' };
      }

      setCameraStarting(true);
      setCameraError(null);
      try {
        const videoConstraints: MediaTrackConstraints = deviceId
          ? {
              deviceId: { exact: deviceId },
              width: { ideal: 1280, max: 1920 },
              height: { ideal: 720, max: 1080 },
              frameRate: { ideal: 24, max: 30 },
            }
          : {
              facingMode: { ideal: requestedFacing },
              width: { ideal: 1280, max: 1920 },
              height: { ideal: 720, max: 1080 },
              frameRate: { ideal: 24, max: 30 },
            };

        let nextStream: MediaStream;
        try {
          nextStream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints,
            audio: false,
          });
        } catch {
          nextStream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        const prevStream = localStreamRef.current;
        const newTrack = nextStream.getVideoTracks()[0];
        if (!newTrack) {
          nextStream.getTracks().forEach((t) => t.stop());
          throw new Error('No video track');
        }

        // Replace track seamlessly on existing WebRTC peers if switching camera
        peersRef.current.forEach((pc) => {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (sender) {
            void sender.replaceTrack(newTrack).catch(() => {});
          }
        });

        if (prevStream) {
          prevStream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // ignore
            }
          });
        }

        localStreamRef.current = nextStream;
        setLocalCameraStream(nextStream);
        attachOffscreenVideo(nextStream);

        const settings = newTrack.getSettings?.();
        const detectedFacing: 'user' | 'environment' =
          settings?.facingMode === 'environment'
            ? 'environment'
            : settings?.facingMode === 'user'
              ? 'user'
              : requestedFacing;
        facingModeRef.current = detectedFacing;
        setFacingMode(detectedFacing);
        const nextMirrored = detectedFacing === 'user';
        setMirrored(nextMirrored);

        await refreshVideoDevices();
        const currentDeviceId = settings?.deviceId;
        if (currentDeviceId && videoDevicesRef.current.length > 0) {
          const idx = videoDevicesRef.current.findIndex((d) => d.deviceId === currentDeviceId);
          if (idx >= 0) activeDeviceIndexRef.current = idx;
        }

        setCameraStarting(false);
        return { ok: true, facingMode: detectedFacing, mirrored: nextMirrored };
      } catch (err) {
        setCameraError(getCameraFailureMessage(err));
        setCameraStarting(false);
        return { ok: false, facingMode: requestedFacing, mirrored: requestedFacing === 'user' };
      }
    },
    [attachOffscreenVideo, refreshVideoDevices]
  );

  const switchCamera = useCallback(async () => {
    await refreshVideoDevices();
    const cams = videoDevicesRef.current;
    const nextFacing: 'user' | 'environment' =
      facingModeRef.current === 'user' ? 'environment' : 'user';
    let targetDeviceId: string | undefined;
    if (cams.length > 1) {
      const nextIdx = (activeDeviceIndexRef.current + 1) % cams.length;
      activeDeviceIndexRef.current = nextIdx;
      targetDeviceId = cams[nextIdx]?.deviceId;
    }
    const res = await startCamera(nextFacing, targetDeviceId);
    if (res.ok && roomCodeRef.current && boardVideoKindRef.current === 'camera') {
      sendWsRef.current({
        type: 'class:control_board_video',
        roomCode: roomCodeRef.current,
        facingMode: res.facingMode,
        mirrored: res.mirrored,
      });
    }
    return res;
  }, [refreshVideoDevices, startCamera]);

  const toggleMirrored = useCallback(() => {
    setMirrored((prev) => {
      const next = !prev;
      if (roomCodeRef.current && boardVideoKindRef.current === 'camera') {
        sendWsRef.current({
          type: 'class:control_board_video',
          roomCode: roomCodeRef.current,
          mirrored: next,
        });
      }
      return next;
    });
  }, []);

  const captureCameraSnapshot = useCallback(
    (externalVideo?: HTMLVideoElement | null): string | null => {
      const srcVideo =
        externalVideo && externalVideo.readyState >= 2 && externalVideo.videoWidth > 0
          ? externalVideo
          : offscreenVideoRef.current;
      if (!srcVideo || srcVideo.readyState < 2 || srcVideo.videoWidth <= 0) return null;
      try {
        return compressVideoFrame(srcVideo, { maxDimension: 1360, quality: 0.82 });
      } catch {
        return null;
      }
    },
    []
  );

  // Sync teacher peers when camera is active at the board
  useEffect(() => {
    const cameraBoardActive = Boolean(
      roomCode && isTeacher && boardVideo?.kind === 'camera' && localCameraStream
    );
    if (!cameraBoardActive) {
      // If teacher closed camera board or navigated away from camera mode, stop camera
      if (
        prevBoardKindRef.current === 'camera' &&
        boardVideo?.kind !== 'camera' &&
        localStreamRef.current
      ) {
        stopCamera();
      }
      prevBoardKindRef.current = boardVideo?.kind ?? null;
      return;
    }
    prevBoardKindRef.current = 'camera';

    const connectedStudentIds = new Set(
      participants
        .filter((p) => p.role === 'student' && p.connected && p.id !== myId)
        .map((p) => p.id)
    );

    Array.from(peersRef.current.keys()).forEach((pid) => {
      if (!connectedStudentIds.has(pid)) {
        closePeer(pid);
      }
    });

    connectedStudentIds.forEach((studentId) => {
      if (!peersRef.current.has(studentId)) {
        void createTeacherPeerAndOffer(studentId);
      }
    });
  }, [
    boardVideo?.kind,
    closePeer,
    createTeacherPeerAndOffer,
    isTeacher,
    localCameraStream,
    myId,
    participants,
    roomCode,
    stopCamera,
  ]);

  // Fallback low-FPS JPEG snapshot loop for students whose WebRTC video peer isn't connected yet
  useEffect(() => {
    if (!roomCode || !isTeacher || boardVideo?.kind !== 'camera' || !localCameraStream) {
      return;
    }

    const sendFallbackFrameIfNeeded = () => {
      const code = roomCodeRef.current;
      const vid = offscreenVideoRef.current;
      if (!code || !vid || vid.readyState < 2 || vid.videoWidth <= 0) return;

      const unreadyTargets = participants
        .filter(
          (p) =>
            p.role === 'student' &&
            p.connected &&
            p.id !== myIdRef.current &&
            !isPcConnected(peersRef.current.get(p.id))
        )
        .map((p) => p.id);

      if (unreadyTargets.length === 0) return;

      try {
        const frameData = compressVideoFrame(vid, { maxDimension: 480, quality: 0.62 });
        if (frameData.length <= 175_000) {
          sendWsRef.current({
            type: 'class:camera_frame',
            roomCode: code,
            targetIds: unreadyTargets,
            frameData,
          });
        }
      } catch {
        // Ignore transient frame encoding error
      }
    };

    const initialTimer = window.setTimeout(sendFallbackFrameIfNeeded, 350);
    const intervalId = window.setInterval(sendFallbackFrameIfNeeded, 900);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [boardVideo?.kind, isTeacher, localCameraStream, participants, roomCode]);

  // Student side: clear remote camera state when teacher leaves camera mode; auto-request offer if missing stream
  useEffect(() => {
    if (isTeacher) return;
    if (!roomCode || boardVideo?.kind !== 'camera') {
      closeAllPeers();
      setRemoteCameraStream(null);
      setFallbackCameraFrame(null);
      return;
    }
    if (!teacherId) return;

    const timer = window.setTimeout(() => {
      const existingPc = peersRef.current.get(teacherId);
      if (!isPcConnected(existingPc) && roomCodeRef.current) {
        sendWsRef.current({
          type: 'class:video_signal',
          roomCode: roomCodeRef.current,
          targetId: teacherId,
          signal: { kind: 'request_offer' },
        });
      }
    }, 550);

    return () => window.clearTimeout(timer);
  }, [boardVideo?.kind, closeAllPeers, isTeacher, roomCode, teacherId]);

  const handleIncomingVideoSignal = useCallback(
    async (fromId: string, signal: RtcSignalPayload) => {
      const code = roomCodeRef.current;
      if (!code || !fromId) return;

      if (signal.kind === 'request_offer') {
        if (isTeacherRef.current && localStreamRef.current && boardVideoKindRef.current === 'camera') {
          await createTeacherPeerAndOffer(fromId);
        }
        return;
      }

      if (signal.kind === 'offer') {
        if (isTeacherRef.current || !signal.sdp) return;
        closePeer(fromId);
        const pc = new RTCPeerConnection({
          iceServers: iceServersRef.current,
          iceCandidatePoolSize: 2,
        });
        peersRef.current.set(fromId, pc);

        pc.ontrack = (ev) => {
          const stream =
            ev.streams && ev.streams[0] ? ev.streams[0] : new MediaStream([ev.track]);
          setRemoteCameraStream(stream);
        };

        pc.onicecandidate = (ev) => {
          if (!ev.candidate || !roomCodeRef.current) return;
          sendWsRef.current({
            type: 'class:video_signal',
            roomCode: roomCodeRef.current,
            targetId: fromId,
            signal: {
              kind: 'ice',
              candidate: ev.candidate.toJSON(),
            },
          });
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
            setRemoteCameraStream(null);
          }
        };

        try {
          await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: signal.sdp }));
          await flushPendingIce(fromId, pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendWsRef.current({
            type: 'class:video_signal',
            roomCode: code,
            targetId: fromId,
            signal: {
              kind: 'answer',
              sdp: answer.sdp,
              sdpType: 'answer',
            },
          });
        } catch {
          closePeer(fromId);
        }
        return;
      }

      if (signal.kind === 'answer') {
        if (!isTeacherRef.current || !signal.sdp) return;
        const pc = peersRef.current.get(fromId);
        if (!pc) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: signal.sdp }));
          await flushPendingIce(fromId, pc);
        } catch {
          // ignore
        }
        return;
      }

      if (signal.kind === 'ice' && signal.candidate) {
        const pc = peersRef.current.get(fromId);
        if (pc && pc.remoteDescription) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
          } catch {
            // ignore
          }
        } else {
          const list = pendingIceRef.current.get(fromId) ?? [];
          list.push(signal.candidate);
          pendingIceRef.current.set(fromId, list);
        }
      }
    },
    [closePeer, createTeacherPeerAndOffer, flushPendingIce]
  );

  const handleIncomingCameraFrame = useCallback(
    (fromId: string, frameData: string) => {
      if (isTeacherRef.current) return;
      if (teacherIdRef.current && fromId !== teacherIdRef.current) return;
      if (boardVideoKindRef.current !== 'camera') return;
      setFallbackCameraFrame(frameData);
    },
    []
  );

  useEffect(() => {
    return () => {
      stopAllVideo();
    };
  }, [stopAllVideo]);

  return {
    localCameraStream,
    remoteCameraStream,
    fallbackCameraFrame,
    cameraStarting,
    cameraError,
    setCameraError,
    facingMode,
    mirrored,
    hasMultipleCameras,
    startCamera,
    stopCamera,
    switchCamera,
    toggleMirrored,
    captureCameraSnapshot,
    handleIncomingVideoSignal,
    handleIncomingCameraFrame,
    stopAllVideo,
  };
};
