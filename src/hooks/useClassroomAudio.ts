import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClassroomParticipant, RtcSignalPayload } from '../types/classroom';
import { apiUrl } from '../utils/serverUrl';
import {
  acquirePodcastMicrophone,
  createPodcastAudioProcessor,
  type PodcastAudioProcessor,
} from '../utils/podcastAudioFilter';

export type TurnProviderStatus = 'loading' | 'cloudflare' | 'stun-only';

interface UseClassroomAudioParams {
  roomCode: string | null;
  myId: string;
  canSpeak: boolean;
  directPeerId?: string | null;
  participants: ClassroomParticipant[];
  sendWs: (payload: Record<string, unknown>) => boolean;
}

interface RemoteTrackEntry {
  key: string;
  peerId: string;
  trackId: string;
  track: MediaStreamTrack;
  stream: MediaStream;
  audioEl: HTMLAudioElement | null;
  sourceNode: MediaStreamAudioSourceNode | null;
  analyser: AnalyserNode | null;
  gainNode: GainNode | null;
  cleanup: () => void;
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

const buildRtcConfig = (
  iceServers: RTCIceServer[],
  forceRelay: boolean
): RTCConfiguration => ({
  iceServers,
  iceCandidatePoolSize: 2,
  iceTransportPolicy: forceRelay ? 'relay' : 'all',
});

const getMicFailureMessage = (err: unknown): string => {
  const name = (err as { name?: string } | null)?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Autorisation micro refusée : autorise le microphone dans les réglages du navigateur.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Aucun microphone détecté sur cet appareil.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Microphone occupé par une autre application (ferme-la puis réessaie).';
  }
  if (name === 'SecurityError') {
    return 'Le micro nécessite une connexion sécurisée (HTTPS).';
  }
  return 'Impossible d’activer le microphone sur cet appareil.';
};

const isPcConnected = (pc: RTCPeerConnection | undefined): boolean =>
  Boolean(
    pc &&
      (pc.connectionState === 'connected' ||
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed')
  );

const downsampleToInt16Base64 = (
  input: Float32Array,
  inputRate: number,
  targetRate = 16000
): string => {
  const ratio = inputRate > targetRate ? inputRate / targetRate : 1;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const bytes = new Uint8Array(outLen * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < outLen; i++) {
    const srcIdx = Math.min(input.length - 1, i * ratio);
    const idx0 = Math.floor(srcIdx);
    const idx1 = Math.min(input.length - 1, idx0 + 1);
    const frac = srcIdx - idx0;
    const sample = input[idx0] * (1 - frac) + input[idx1] * frac;
    const clamped = Math.max(-1, Math.min(1, sample));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(i * 2, int16, true);
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x2000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x2000));
  }
  return btoa(binary);
};

const decodeInt16Base64ToFloat32 = (
  pcmBase64: string
): { samples: Float32Array<ArrayBuffer>; peak: number } | null => {
  try {
    const binary = atob(pcmBase64);
    const byteLen = binary.length - (binary.length % 2);
    if (byteLen < 2) return null;
    const bytes = new Uint8Array(byteLen);
    for (let i = 0; i < byteLen; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const view = new DataView(bytes.buffer);
    const sampleCount = byteLen / 2;
    const samples = new Float32Array(new ArrayBuffer(sampleCount * 4));
    let peak = 0;
    for (let i = 0; i < sampleCount; i++) {
      const val = view.getInt16(i * 2, true) / 32768;
      samples[i] = val;
      const abs = Math.abs(val);
      if (abs > peak) peak = abs;
    }
    return { samples, peak };
  } catch {
    return null;
  }
};

export const useClassroomAudio = ({
  roomCode,
  myId,
  canSpeak,
  directPeerId = null,
  participants,
  sendWs,
}: UseClassroomAudioParams) => {
  const [micActive, setMicActive] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [connectedPeerIds, setConnectedPeerIds] = useState<string[]>([]);
  const [receivingAudioPeerIds, setReceivingAudioPeerIds] = useState<string[]>([]);
  const [speakingPeerIds, setSpeakingPeerIds] = useState<string[]>([]);
  const [turnProvider, setTurnProvider] = useState<TurnProviderStatus>('loading');
  const [forceTurnRelay, setForceTurnRelay] = useState(false);

  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);
  const turnProviderRef = useRef<TurnProviderStatus>('loading');
  const forceTurnRelayRef = useRef(false);
  forceTurnRelayRef.current = forceTurnRelay;
  const iceReadyPromiseRef = useRef<Promise<void> | null>(null);
  const iceFetchedForRoomRef = useRef<string | null>(null);

  const localStreamRef = useRef<MediaStream | null>(null);
  const localRawStreamRef = useRef<MediaStream | null>(null);
  const localProcessorRef = useRef<PodcastAudioProcessor | null>(null);
  const micActiveRef = useRef(false);
  micActiveRef.current = micActive;
  const togglingMicRef = useRef(false);
  const micWatchdogTimerRef = useRef<number | null>(null);

  const sendWsRef = useRef(sendWs);
  sendWsRef.current = sendWs;

  const roomCodeRef = useRef(roomCode);
  roomCodeRef.current = roomCode;

  const myIdRef = useRef(myId);
  myIdRef.current = myId;

  const directPeerIdRef = useRef(directPeerId);
  directPeerIdRef.current = directPeerId;

  const participantsRef = useRef(participants);
  participantsRef.current = participants;

  const speakerMutedRef = useRef(speakerMuted);
  speakerMutedRef.current = speakerMuted;

  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteTracksRef = useRef<Map<string, RemoteTrackEntry>>(new Map());
  const audioContainerRef = useRef<HTMLDivElement | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const remoteMixBusRef = useRef<GainNode | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const speakerOutputGainRef = useRef<GainNode | null>(null);
  const recorderDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const localRecorderSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const wsPcmSenderCleanupRef = useRef<(() => void) | null>(null);
  const wsNextPlayTimeRef = useRef<Map<string, number>>(new Map());
  const wsReceivingUntilRef = useRef<Map<string, number>>(new Map());
  const analyserBufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const speakingHoldUntilRef = useRef<Map<string, number>>(new Map());

  const makingOfferRef = useRef<Map<string, boolean>>(new Map());
  const ignoreOfferRef = useRef<Map<string, boolean>>(new Map());
  const pendingNegotiationRef = useRef<Map<string, boolean>>(new Map());
  const negotiationEpochRef = useRef<Map<string, number>>(new Map());
  const offerPendingSinceRef = useRef<Map<string, number>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const disconnectTimersRef = useRef<Map<string, number>>(new Map());
  const lastOfferRequestRef = useRef<Map<string, number>>(new Map());
  const staleOfferCountRef = useRef<Map<string, { count: number; firstAt: number }>>(new Map());

  const ensureAudioContainer = useCallback((): HTMLDivElement | null => {
    if (typeof document === 'undefined') return null;
    if (audioContainerRef.current && document.body.contains(audioContainerRef.current)) {
      return audioContainerRef.current;
    }
    const div = document.createElement('div');
    div.setAttribute('aria-hidden', 'true');
    div.dataset.classroomAudioContainer = 'true';
    div.style.position = 'fixed';
    div.style.width = '0px';
    div.style.height = '0px';
    div.style.opacity = '0';
    div.style.pointerEvents = 'none';
    div.style.overflow = 'hidden';
    document.body.appendChild(div);
    audioContainerRef.current = div;
    return div;
  }, []);

  const removeAudioContainerIfEmpty = useCallback(() => {
    let hasElements = false;
    remoteTracksRef.current.forEach((entry) => {
      if (entry.audioEl) hasElements = true;
    });
    if (!hasElements && audioContainerRef.current) {
      audioContainerRef.current.remove();
      audioContainerRef.current = null;
    }
  }, []);

  const ensureAudioMixer = useCallback((): {
    ctx: AudioContext;
    remoteMixBus: GainNode;
    masterGain: GainNode;
    speakerOutputGain: GainNode;
  } | null => {
    if (typeof window === 'undefined') return null;
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;

    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      try {
        const ctx = new Ctx({ latencyHint: 'interactive' });
        const remoteMixBus = ctx.createGain();
        remoteMixBus.gain.value = 1;
        const masterGain = ctx.createGain();
        masterGain.gain.value = 0;
        const speakerOutputGain = ctx.createGain();
        speakerOutputGain.gain.value = speakerMutedRef.current ? 0 : 1;
        speakerOutputGain.connect(ctx.destination);
        // Native <audio> handles WebRTC tracks (hardware AEC); speakerOutputGain plays WebSocket PCM fallback frames.
        audioCtxRef.current = ctx;
        remoteMixBusRef.current = remoteMixBus;
        masterGainRef.current = masterGain;
        speakerOutputGainRef.current = speakerOutputGain;
      } catch {
        return null;
      }
    }

    if (
      audioCtxRef.current &&
      (!remoteMixBusRef.current || !masterGainRef.current || !speakerOutputGainRef.current)
    ) {
      try {
        const remoteMixBus = remoteMixBusRef.current ?? audioCtxRef.current.createGain();
        remoteMixBus.gain.value = 1;
        const masterGain = masterGainRef.current ?? audioCtxRef.current.createGain();
        masterGain.gain.value = 0;
        let speakerOutputGain = speakerOutputGainRef.current;
        if (!speakerOutputGain) {
          speakerOutputGain = audioCtxRef.current.createGain();
          speakerOutputGain.gain.value = speakerMutedRef.current ? 0 : 1;
          speakerOutputGain.connect(audioCtxRef.current.destination);
        }
        remoteMixBusRef.current = remoteMixBus;
        masterGainRef.current = masterGain;
        speakerOutputGainRef.current = speakerOutputGain;
      } catch {
        return null;
      }
    }

    if (
      audioCtxRef.current &&
      remoteMixBusRef.current &&
      masterGainRef.current &&
      speakerOutputGainRef.current
    ) {
      return {
        ctx: audioCtxRef.current,
        remoteMixBus: remoteMixBusRef.current,
        masterGain: masterGainRef.current,
        speakerOutputGain: speakerOutputGainRef.current,
      };
    }
    return null;
  }, []);

  const fetchIceServers = useCallback(async (forceRefresh = false): Promise<void> => {
    const code = roomCodeRef.current;
    const selfId = myIdRef.current;
    if (!code || !selfId) return;

    if (!forceRefresh && iceFetchedForRoomRef.current === code && iceReadyPromiseRef.current) {
      return iceReadyPromiseRef.current;
    }

    iceFetchedForRoomRef.current = code;
    const task = (async () => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 3500);
      try {
        const res = await fetch(apiUrl('/api/classroom/ice-servers'), {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ roomCode: code, participantId: selfId }),
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          provider?: 'cloudflare' | 'stun-only';
          iceServers?: RTCIceServer[];
        };
        if (data?.ok && Array.isArray(data.iceServers) && data.iceServers.length > 0) {
          iceServersRef.current = data.iceServers;
          const nextProvider: TurnProviderStatus =
            data.provider === 'cloudflare' ? 'cloudflare' : 'stun-only';
          turnProviderRef.current = nextProvider;
          setTurnProvider(nextProvider);
          if (nextProvider !== 'cloudflare' && forceTurnRelayRef.current) {
            setForceTurnRelay(false);
          }
          // Upgrade any existing PeerConnections with fresh Cloudflare TURN config
          const nextCfg = buildRtcConfig(
            iceServersRef.current,
            nextProvider === 'cloudflare' && forceTurnRelayRef.current
          );
          peersRef.current.forEach((pc) => {
            if (typeof pc.setConfiguration === 'function' && pc.connectionState !== 'closed') {
              try {
                pc.setConfiguration(nextCfg);
              } catch {
                // Ignore if browser restricts live config change
              }
            }
          });
        }
      } catch {
        if (turnProviderRef.current === 'loading') {
          turnProviderRef.current = 'stun-only';
          setTurnProvider('stun-only');
        }
      } finally {
        window.clearTimeout(timeout);
      }
    })();

    iceReadyPromiseRef.current = task;
    return task;
  }, []);

  const ensureIceServersReady = useCallback(async () => {
    if (!roomCodeRef.current) return;
    if (!iceReadyPromiseRef.current) {
      await fetchIceServers(false);
      return;
    }
    await Promise.race([
      iceReadyPromiseRef.current,
      new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
    ]);
  }, [fetchIceServers]);

  const refreshConnectedPeers = useCallback(() => {
    const active: string[] = [];
    peersRef.current.forEach((pc, id) => {
      if (isPcConnected(pc)) {
        active.push(id);
      }
    });
    setConnectedPeerIds((prev) =>
      prev.length === active.length && prev.every((v, i) => v === active[i]) ? prev : active
    );
  }, []);

  const refreshReceivingPeers = useCallback(() => {
    const receivingSet = new Set<string>();
    remoteTracksRef.current.forEach((entry) => {
      if (entry.track.readyState === 'live' && !entry.track.muted) {
        receivingSet.add(entry.peerId);
      }
    });
    const now = Date.now();
    wsReceivingUntilRef.current.forEach((until, peerId) => {
      if (until > now) {
        receivingSet.add(peerId);
      } else {
        wsReceivingUntilRef.current.delete(peerId);
      }
    });
    const next = Array.from(receivingSet).sort();
    setReceivingAudioPeerIds((prev) =>
      prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next
    );
  }, []);

  const clearDisconnectTimer = useCallback((peerId: string) => {
    const t = disconnectTimersRef.current.get(peerId);
    if (t !== undefined) {
      window.clearTimeout(t);
      disconnectTimersRef.current.delete(peerId);
    }
  }, []);

  const removeRemoteTrackEntry = useCallback(
    (key: string) => {
      const entry = remoteTracksRef.current.get(key);
      if (!entry) return;
      remoteTracksRef.current.delete(key);
      entry.cleanup();
      if (entry.sourceNode) {
        try {
          entry.sourceNode.disconnect();
        } catch {
          // ignore
        }
      }
      if (entry.analyser) {
        try {
          entry.analyser.disconnect();
        } catch {
          // ignore
        }
      }
      if (entry.gainNode) {
        try {
          entry.gainNode.disconnect();
        } catch {
          // ignore
        }
      }
      if (entry.audioEl) {
        entry.audioEl.pause();
        entry.audioEl.srcObject = null;
        entry.audioEl.remove();
      }
      removeAudioContainerIfEmpty();
      refreshReceivingPeers();
    },
    [refreshReceivingPeers, removeAudioContainerIfEmpty]
  );

  const removeRemoteTracksForPeer = useCallback(
    (peerId: string) => {
      const keysToDelete: string[] = [];
      remoteTracksRef.current.forEach((entry, key) => {
        if (entry.peerId === peerId) keysToDelete.push(key);
      });
      keysToDelete.forEach(removeRemoteTrackEntry);
      speakingHoldUntilRef.current.delete(peerId);
    },
    [removeRemoteTrackEntry]
  );

  const closePeer = useCallback(
    (peerId: string) => {
      clearDisconnectTimer(peerId);
      makingOfferRef.current.delete(peerId);
      ignoreOfferRef.current.delete(peerId);
      pendingNegotiationRef.current.delete(peerId);
      negotiationEpochRef.current.delete(peerId);
      offerPendingSinceRef.current.delete(peerId);
      pendingIceRef.current.delete(peerId);
      lastOfferRequestRef.current.delete(peerId);
      staleOfferCountRef.current.delete(peerId);

      const pc = peersRef.current.get(peerId);
      if (pc) {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onsignalingstatechange = null;
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.close();
        peersRef.current.delete(peerId);
      }
      removeRemoteTracksForPeer(peerId);
      refreshConnectedPeers();
    },
    [clearDisconnectTimer, refreshConnectedPeers, removeRemoteTracksForPeer]
  );

  const stopWsPcmSender = useCallback(() => {
    if (wsPcmSenderCleanupRef.current) {
      wsPcmSenderCleanupRef.current();
      wsPcmSenderCleanupRef.current = null;
    }
  }, []);

  const stopAllAudio = useCallback(() => {
    if (micWatchdogTimerRef.current !== null) {
      window.clearTimeout(micWatchdogTimerRef.current);
      micWatchdogTimerRef.current = null;
    }
    stopWsPcmSender();
    Array.from(peersRef.current.keys()).forEach((peerId) => closePeer(peerId));
    Array.from(remoteTracksRef.current.keys()).forEach((key) => removeRemoteTrackEntry(key));
    if (localProcessorRef.current) {
      localProcessorRef.current.cleanup();
      localProcessorRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (localRawStreamRef.current) {
      localRawStreamRef.current.getTracks().forEach((t) => t.stop());
      localRawStreamRef.current = null;
    }
    if (audioContainerRef.current) {
      audioContainerRef.current.remove();
      audioContainerRef.current = null;
    }
    if (localRecorderSourceRef.current) {
      try {
        localRecorderSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      localRecorderSourceRef.current = null;
    }
    if (recorderDestRef.current) {
      try {
        recorderDestRef.current.disconnect();
      } catch {
        // ignore
      }
      recorderDestRef.current = null;
    }
    if (remoteMixBusRef.current) {
      try {
        remoteMixBusRef.current.disconnect();
      } catch {
        // ignore
      }
      remoteMixBusRef.current = null;
    }
    if (speakerOutputGainRef.current) {
      try {
        speakerOutputGainRef.current.disconnect();
      } catch {
        // ignore
      }
      speakerOutputGainRef.current = null;
    }
    if (masterGainRef.current) {
      try {
        masterGainRef.current.disconnect();
      } catch {
        // ignore
      }
      masterGainRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    wsNextPlayTimeRef.current.clear();
    wsReceivingUntilRef.current.clear();
    speakingHoldUntilRef.current.clear();
    togglingMicRef.current = false;
    setMicActive(false);
    setPlaybackBlocked(false);
    setConnectedPeerIds([]);
    setReceivingAudioPeerIds([]);
    setSpeakingPeerIds([]);
  }, [closePeer, removeRemoteTrackEntry, stopWsPcmSender]);

  const sendSignal = useCallback((targetId: string, signal: RtcSignalPayload) => {
    const code = roomCodeRef.current;
    if (!code) return;
    sendWsRef.current({
      type: 'class:rtc_signal',
      roomCode: code,
      targetId,
      signal,
    });
  }, []);

  const evaluatePlaybackBlocked = useCallback(() => {
    if (speakerMutedRef.current) {
      setPlaybackBlocked(false);
      return;
    }
    let hasActiveRemoteTrack = false;
    remoteTracksRef.current.forEach((entry) => {
      if (entry.track.readyState === 'live' && !entry.track.muted) {
        hasActiveRemoteTrack = true;
      }
    });
    if (!hasActiveRemoteTrack) {
      hasActiveRemoteTrack = participantsRef.current.some(
        (p) => p.id !== myIdRef.current && p.connected && p.micActive
      );
    }
    const ctx = audioCtxRef.current;
    if (ctx && ctx.state === 'suspended' && hasActiveRemoteTrack) {
      setPlaybackBlocked(true);
      return;
    }
    if (ctx && ctx.state === 'running') {
      setPlaybackBlocked(false);
    }
  }, []);

  const unlockPlayback = useCallback(async () => {
    const mixer = ensureAudioMixer();
    let blocked = false;

    if (mixer) {
      mixer.masterGain.gain.value = speakerMutedRef.current ? 0 : 1;
      if (mixer.ctx.state === 'suspended') {
        try {
          await mixer.ctx.resume();
        } catch {
          // Ignore resume errors outside gesture
        }
      }
      const hasAnyAudio =
        remoteTracksRef.current.size > 0 ||
        participantsRef.current.some(
          (p) => p.id !== myIdRef.current && p.connected && p.micActive
        );
      if (mixer.ctx.state === 'suspended' && hasAnyAudio && !speakerMutedRef.current) {
        blocked = true;
      }
    }

    const entries = Array.from(remoteTracksRef.current.values());
    for (const entry of entries) {
      if (entry.audioEl) {
        entry.audioEl.muted = speakerMutedRef.current;
        entry.audioEl.volume = 1;
        if (!speakerMutedRef.current) {
          try {
            await entry.audioEl.play();
          } catch (err) {
            if ((err as { name?: string } | null)?.name === 'NotAllowedError') {
              blocked = true;
            }
          }
        }
      }
    }

    setPlaybackBlocked(speakerMutedRef.current ? false : blocked);
  }, [ensureAudioMixer]);

  const bindRemoteTrackToAudio = useCallback(
    (peerId: string, track: MediaStreamTrack, preferredStream?: MediaStream) => {
      if (track.kind !== 'audio' || track.readyState === 'ended') return;

      const key = `${peerId}:${track.id}`;
      const existing = remoteTracksRef.current.get(key);
      const mixer = ensureAudioMixer();

      if (existing && existing.track === track) {
        // Ensure Web Audio mixer connection exists if AudioContext wasn't ready earlier
        if (mixer && !existing.sourceNode) {
          try {
            const sourceNode = mixer.ctx.createMediaStreamSource(existing.stream);
            const analyser = mixer.ctx.createAnalyser();
            analyser.fftSize = 256;
            const gainNode = mixer.ctx.createGain();
            gainNode.gain.value = 1;
            sourceNode.connect(analyser);
            analyser.connect(gainNode);
            gainNode.connect(mixer.remoteMixBus);
            existing.sourceNode = sourceNode;
            existing.analyser = analyser;
            existing.gainNode = gainNode;
            if (existing.audioEl) {
              existing.audioEl.muted = speakerMutedRef.current;
            }
          } catch {
            // Ignore mixer tap errors
          }
        }
        if (existing.audioEl) {
          existing.audioEl.muted = speakerMutedRef.current;
          if (!speakerMutedRef.current) {
            existing.audioEl.play().catch(() => {});
          }
        }
        refreshReceivingPeers();
        evaluatePlaybackBlocked();
        return;
      }

      if (existing) {
        removeRemoteTrackEntry(key);
      }

      const stream =
        preferredStream && preferredStream.getAudioTracks().some((t) => t.id === track.id)
          ? preferredStream
          : new MediaStream([track]);

      let sourceNode: MediaStreamAudioSourceNode | null = null;
      let analyser: AnalyserNode | null = null;
      let gainNode: GainNode | null = null;

      if (mixer) {
        try {
          sourceNode = mixer.ctx.createMediaStreamSource(stream);
          analyser = mixer.ctx.createAnalyser();
          analyser.fftSize = 256;
          gainNode = mixer.ctx.createGain();
          gainNode.gain.value = 1;
          sourceNode.connect(analyser);
          analyser.connect(gainNode);
          gainNode.connect(mixer.remoteMixBus);
        } catch {
          sourceNode = null;
          analyser = null;
          gainNode = null;
        }
      }

      // Always play remote audio via native <audio> so Android/iOS/Desktop hardware AEC,
      // speaker/Bluetooth routing, and volume work reliably without AudioContext double-playback.
      let audioEl: HTMLAudioElement | null = null;

      if (typeof document !== 'undefined') {
        audioEl = document.createElement('audio');
        audioEl.autoplay = true;
        audioEl.setAttribute('playsinline', 'true');
        audioEl.setAttribute('webkit-playsinline', 'true');
        audioEl.setAttribute('autoplay', 'true');
        audioEl.muted = speakerMutedRef.current;
        audioEl.volume = 1;
        audioEl.srcObject = stream;
        const container = ensureAudioContainer();
        if (container) {
          container.appendChild(audioEl);
        }
        if (!speakerMutedRef.current) {
          const p = audioEl.play();
          if (p && typeof p.catch === 'function') {
            p.catch((err) => {
              if ((err as { name?: string } | null)?.name === 'NotAllowedError') {
                setPlaybackBlocked(true);
              }
            });
          }
        }
      }

      const onUnmute = () => {
        refreshReceivingPeers();
        const activeMixer = ensureAudioMixer();
        if (activeMixer?.ctx.state === 'suspended') {
          activeMixer.ctx.resume().catch(() => {});
        }
        if (audioEl && !speakerMutedRef.current) {
          audioEl.muted = false;
          audioEl.play().catch((err) => {
            if ((err as { name?: string } | null)?.name === 'NotAllowedError') {
              setPlaybackBlocked(true);
            }
          });
        }
        evaluatePlaybackBlocked();
      };

      const onMute = () => {
        refreshReceivingPeers();
      };

      const onEnded = () => {
        removeRemoteTrackEntry(key);
      };

      track.addEventListener('unmute', onUnmute);
      track.addEventListener('mute', onMute);
      track.addEventListener('ended', onEnded);

      const entry: RemoteTrackEntry = {
        key,
        peerId,
        trackId: track.id,
        track,
        stream,
        audioEl,
        sourceNode,
        analyser,
        gainNode,
        cleanup: () => {
          track.removeEventListener('unmute', onUnmute);
          track.removeEventListener('mute', onMute);
          track.removeEventListener('ended', onEnded);
        },
      };

      remoteTracksRef.current.set(key, entry);
      refreshReceivingPeers();
      evaluatePlaybackBlocked();
    },
    [
      ensureAudioContainer,
      ensureAudioMixer,
      evaluatePlaybackBlocked,
      refreshReceivingPeers,
      removeRemoteTrackEntry,
    ]
  );

  const syncRemoteAudioFromReceivers = useCallback(
    (peerId: string, pc: RTCPeerConnection) => {
      if (typeof pc.getTransceivers === 'function') {
        for (const t of pc.getTransceivers()) {
          if (t.direction === 'stopped' || t.currentDirection === 'stopped') continue;
          const track = t.receiver?.track;
          if (track && track.kind === 'audio' && track.readyState === 'live') {
            bindRemoteTrackToAudio(peerId, track);
          }
        }
        return;
      }

      for (const r of pc.getReceivers()) {
        if (r.track && r.track.kind === 'audio' && r.track.readyState === 'live') {
          bindRemoteTrackToAudio(peerId, r.track);
        }
      }
    },
    [bindRemoteTrackToAudio]
  );

  const hasLiveRemoteAudio = useCallback((peerId: string, pc: RTCPeerConnection | undefined): boolean => {
    if (!pc || !isPcConnected(pc)) return false;
    let foundEntry = false;
    remoteTracksRef.current.forEach((entry) => {
      if (entry.peerId === peerId && entry.track.readyState === 'live' && !entry.track.muted) {
        foundEntry = true;
      }
    });
    if (foundEntry) return true;

    if (typeof pc.getTransceivers === 'function') {
      for (const t of pc.getTransceivers()) {
        if (t.direction === 'stopped' || t.currentDirection === 'stopped') continue;
        const dir = t.currentDirection || t.direction;
        const track = t.receiver?.track;
        if (
          track &&
          track.kind === 'audio' &&
          track.readyState === 'live' &&
          !track.muted &&
          (dir === 'recvonly' || dir === 'sendrecv')
        ) {
          return true;
        }
      }
    }
    return false;
  }, []);

  const flushPendingIce = useCallback(async (peerId: string, pc: RTCPeerConnection) => {
    const queue = pendingIceRef.current.get(peerId);
    if (!queue || queue.length === 0 || !pc.remoteDescription) return;
    pendingIceRef.current.delete(peerId);
    for (const candidate of queue) {
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        // Ignore stale ICE candidate
      }
    }
  }, []);

  const negotiateWithPeer = useCallback(
    async (peerId: string, pc: RTCPeerConnection, iceRestart = false) => {
      if (peersRef.current.get(peerId) !== pc) return;
      if (makingOfferRef.current.get(peerId) || pc.signalingState !== 'stable') {
        pendingNegotiationRef.current.set(peerId, true);
        return;
      }
      makingOfferRef.current.set(peerId, true);
      pendingNegotiationRef.current.delete(peerId);
      const startEpoch = negotiationEpochRef.current.get(peerId) ?? 0;

      try {
        const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
        const currentEpoch = negotiationEpochRef.current.get(peerId) ?? 0;
        if (
          peersRef.current.get(peerId) !== pc ||
          pc.signalingState !== 'stable' ||
          currentEpoch !== startEpoch
        ) {
          pendingNegotiationRef.current.set(peerId, true);
          return;
        }
        await pc.setLocalDescription(offer);
        offerPendingSinceRef.current.set(peerId, Date.now());
        const localSdp = pc.localDescription?.sdp ?? offer.sdp;
        if (localSdp) {
          sendSignal(peerId, { kind: 'offer', sdp: localSdp, sdpType: 'offer' });
        }
      } catch {
        // Ignore transient negotiation race; self-healing watch recovers
      } finally {
        makingOfferRef.current.set(peerId, false);
      }
    },
    [sendSignal]
  );

  const getOrCreatePeer = useCallback(
    (peerId: string): RTCPeerConnection => {
      const existing = peersRef.current.get(peerId);
      if (
        existing &&
        existing.connectionState !== 'closed' &&
        existing.connectionState !== 'failed' &&
        existing.iceConnectionState !== 'failed'
      ) {
        return existing;
      }
      if (existing) {
        closePeer(peerId);
      }

      const pc = new RTCPeerConnection(
        buildRtcConfig(
          iceServersRef.current,
          turnProviderRef.current === 'cloudflare' && forceTurnRelayRef.current
        )
      );

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendSignal(peerId, {
            kind: 'ice',
            candidate: {
              candidate: event.candidate.candidate,
              sdpMid: event.candidate.sdpMid,
              sdpMLineIndex: event.candidate.sdpMLineIndex,
            },
          });
        }
      };

      pc.ontrack = (event) => {
        bindRemoteTrackToAudio(peerId, event.track, event.streams[0]);
      };

      pc.onsignalingstatechange = () => {
        if (pc.signalingState === 'stable') {
          offerPendingSinceRef.current.delete(peerId);
          syncRemoteAudioFromReceivers(peerId, pc);
        } else if (pc.signalingState === 'have-local-offer') {
          if (!offerPendingSinceRef.current.has(peerId)) {
            offerPendingSinceRef.current.set(peerId, Date.now());
          }
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          clearDisconnectTimer(peerId);
          syncRemoteAudioFromReceivers(peerId, pc);
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          clearDisconnectTimer(peerId);
          closePeer(peerId);
          return;
        }
        refreshConnectedPeers();
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          clearDisconnectTimer(peerId);
          syncRemoteAudioFromReceivers(peerId, pc);
        } else if (pc.iceConnectionState === 'disconnected') {
          clearDisconnectTimer(peerId);
          const timer = window.setTimeout(() => {
            disconnectTimersRef.current.delete(peerId);
            if (peersRef.current.get(peerId) !== pc) return;
            if (
              pc.iceConnectionState === 'disconnected' ||
              pc.connectionState === 'disconnected'
            ) {
              if (micActiveRef.current && localStreamRef.current) {
                void negotiateWithPeer(peerId, pc, true);
              } else {
                sendSignal(peerId, { kind: 'request_offer' });
              }
            }
          }, 2600);
          disconnectTimersRef.current.set(peerId, timer);
        } else if (pc.iceConnectionState === 'failed') {
          clearDisconnectTimer(peerId);
          // If Cloudflare TURN is available, escalate to relay-only on failed ICE before restarting
          if (
            turnProviderRef.current === 'cloudflare' &&
            typeof pc.setConfiguration === 'function'
          ) {
            try {
              pc.setConfiguration(buildRtcConfig(iceServersRef.current, true));
            } catch {
              // ignore
            }
          }
          if (micActiveRef.current && localStreamRef.current) {
            void negotiateWithPeer(peerId, pc, true);
          } else {
            sendSignal(peerId, { kind: 'request_offer' });
          }
          return;
        }
        refreshConnectedPeers();
      };

      peersRef.current.set(peerId, pc);
      return pc;
    },
    [
      bindRemoteTrackToAudio,
      clearDisconnectTimer,
      closePeer,
      negotiateWithPeer,
      refreshConnectedPeers,
      sendSignal,
      syncRemoteAudioFromReceivers,
    ]
  );

  const attachLocalTrackToPeer = useCallback(
    async (peerId: string, stream: MediaStream, allowNegotiate = true, iceRestart = false) => {
      const track = stream.getAudioTracks()[0];
      if (!track) return;

      const pc = getOrCreatePeer(peerId);
      const transceivers = typeof pc.getTransceivers === 'function' ? pc.getTransceivers() : [];
      const activeAudioTransceivers = transceivers.filter(
        (t) =>
          t.direction !== 'stopped' &&
          t.currentDirection !== 'stopped' &&
          (t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio')
      );
      const audioTransceiver =
        activeAudioTransceivers.find((t) => Boolean(t.sender.track)) ??
        activeAudioTransceivers[0];

      if (audioTransceiver) {
        const alreadySame = audioTransceiver.sender.track === track;
        const canSendAlready =
          audioTransceiver.direction === 'sendrecv' || audioTransceiver.direction === 'sendonly';
        if (!alreadySame) {
          await audioTransceiver.sender.replaceTrack(track);
          if (typeof audioTransceiver.sender.setStreams === 'function') {
            try {
              audioTransceiver.sender.setStreams(stream);
            } catch {
              // Ignore browsers where setStreams is unsupported before renegotiation
            }
          }
        }
        if (!canSendAlready) {
          audioTransceiver.direction = 'sendrecv';
        }
        if (allowNegotiate && (!canSendAlready || !pc.localDescription || iceRestart)) {
          await negotiateWithPeer(peerId, pc, iceRestart);
        }
        return;
      }

      const alreadySending = pc.getSenders().some((s) => s.track === track);
      if (!alreadySending) {
        pc.addTrack(track, stream);
      }
      if (allowNegotiate) {
        await negotiateWithPeer(peerId, pc, iceRestart);
      }
    },
    [getOrCreatePeer, negotiateWithPeer]
  );

  const attachLocalStreamToRecorder = useCallback((stream: MediaStream | null) => {
    if (localRecorderSourceRef.current) {
      try {
        localRecorderSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      localRecorderSourceRef.current = null;
    }
    if (!stream || !recorderDestRef.current || !audioCtxRef.current) return;
    try {
      const src = audioCtxRef.current.createMediaStreamSource(stream);
      src.connect(recorderDestRef.current);
      localRecorderSourceRef.current = src;
    } catch {
      // Ignore audio tap error
    }
  }, []);

  const getMixedRecordingStream = useCallback(async (): Promise<MediaStream | null> => {
    const mixer = ensureAudioMixer();
    if (!mixer) return null;
    if (mixer.ctx.state === 'suspended') {
      try {
        await mixer.ctx.resume();
      } catch {
        // ignore
      }
    }
    if (!recorderDestRef.current) {
      const dest = mixer.ctx.createMediaStreamDestination();
      mixer.remoteMixBus.connect(dest);
      recorderDestRef.current = dest;
    }
    if (localStreamRef.current) {
      attachLocalStreamToRecorder(localStreamRef.current);
    }
    return recorderDestRef.current.stream;
  }, [attachLocalStreamToRecorder, ensureAudioMixer]);

  const releaseMixedRecordingStream = useCallback(() => {
    if (localRecorderSourceRef.current) {
      try {
        localRecorderSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      localRecorderSourceRef.current = null;
    }
    if (recorderDestRef.current && remoteMixBusRef.current) {
      try {
        remoteMixBusRef.current.disconnect(recorderDestRef.current);
      } catch {
        // ignore
      }
    }
    recorderDestRef.current = null;
  }, []);

  const startWsPcmSender = useCallback(
    (stream: MediaStream, ctx?: AudioContext | null) => {
      stopWsPcmSender();
      const targetCtx = ctx && ctx.state !== 'closed' ? ctx : ensureAudioMixer()?.ctx;
      if (!targetCtx) return;

      try {
        const src = targetCtx.createMediaStreamSource(stream);
        const scriptProc = targetCtx.createScriptProcessor(2048, 1, 1);
        const silentSink = targetCtx.createGain();
        silentSink.gain.value = 0;

        scriptProc.onaudioprocess = (ev) => {
          const code = roomCodeRef.current;
          if (!code || !micActiveRef.current) return;
          const selfId = myIdRef.current;
          const scopedPeerId = directPeerIdRef.current;
          const fallbackTargets = participantsRef.current
            .filter((p) => {
              if (p.id === selfId || !p.connected) return false;
              if (scopedPeerId && p.id !== scopedPeerId) return false;
              return !isPcConnected(peersRef.current.get(p.id));
            })
            .map((p) => p.id);

          if (fallbackTargets.length === 0) return;

          const inputData = ev.inputBuffer.getChannelData(0);
          let peak = 0;
          for (let i = 0; i < inputData.length; i += 4) {
            const abs = Math.abs(inputData[i]);
            if (abs > peak) peak = abs;
          }
          if (peak === 0) return;

          const pcmBase64 = downsampleToInt16Base64(inputData, targetCtx.sampleRate, 16000);
          sendWsRef.current({
            type: 'class:audio_pcm',
            roomCode: code,
            targetIds: fallbackTargets,
            sampleRate: 16000,
            pcmBase64,
          });
        };

        src.connect(scriptProc);
        scriptProc.connect(silentSink);
        silentSink.connect(targetCtx.destination);

        let cleaned = false;
        wsPcmSenderCleanupRef.current = () => {
          if (cleaned) return;
          cleaned = true;
          scriptProc.onaudioprocess = null;
          try {
            src.disconnect();
          } catch {
            // ignore
          }
          try {
            scriptProc.disconnect();
          } catch {
            // ignore
          }
          try {
            silentSink.disconnect();
          } catch {
            // ignore
          }
        };
      } catch {
        // Ignore if ScriptProcessorNode unavailable
      }
    },
    [ensureAudioMixer, stopWsPcmSender]
  );

  const silenceLocalSenders = useCallback(() => {
    if (micWatchdogTimerRef.current !== null) {
      window.clearTimeout(micWatchdogTimerRef.current);
      micWatchdogTimerRef.current = null;
    }
    stopWsPcmSender();
    attachLocalStreamToRecorder(null);
    if (localProcessorRef.current) {
      localProcessorRef.current.cleanup();
      localProcessorRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (localRawStreamRef.current) {
      localRawStreamRef.current.getTracks().forEach((t) => t.stop());
      localRawStreamRef.current = null;
    }
    peersRef.current.forEach((pc) => {
      pc.getSenders().forEach((sender) => {
        if (sender.track) {
          sender.replaceTrack(null).catch(() => {});
        }
      });
    });
  }, [attachLocalStreamToRecorder, stopWsPcmSender]);

  const acquireMicStream = useCallback(async (): Promise<MediaStream> => {
    return acquirePodcastMicrophone();
  }, []);

  const toggleMic = useCallback(async () => {
    const code = roomCodeRef.current;
    if (!code || togglingMicRef.current) return;
    togglingMicRef.current = true;
    setMicError(null);

    try {
      if (micActiveRef.current) {
        silenceLocalSenders();
        setMicActive(false);
        sendWsRef.current({ type: 'class:set_audio_state', roomCode: code, micActive: false });
        return;
      }

      if (!canSpeak) {
        setMicError('Le professeur doit t’autoriser la parole avant d’activer le micro.');
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
        setMicError('L’audio en direct n’est pas pris en charge par ce navigateur.');
        return;
      }

      // Synchronously create & resume AudioContext inside user click gesture BEFORE any await
      const preMixer = ensureAudioMixer();
      if (preMixer && preMixer.ctx.state === 'suspended') {
        void preMixer.ctx.resume().catch(() => {});
      }
      void unlockPlayback();
      const icePromise = ensureIceServersReady();

      if (localProcessorRef.current) {
        localProcessorRef.current.cleanup();
        localProcessorRef.current = null;
      }
      if (localRawStreamRef.current) {
        localRawStreamRef.current.getTracks().forEach((t) => t.stop());
        localRawStreamRef.current = null;
      }

      const rawStream = await acquireMicStream();
      await Promise.race([
        icePromise,
        new Promise<void>((resolve) => window.setTimeout(resolve, 1200)),
      ]);

      if (!roomCodeRef.current) {
        rawStream.getTracks().forEach((t) => t.stop());
        return;
      }

      localRawStreamRef.current = rawStream;
      const processor = createPodcastAudioProcessor(rawStream, {
        audioContext: preMixer?.ctx,
      });
      localProcessorRef.current = processor;

      if (processor.audioContext && processor.audioContext.state === 'suspended') {
        await processor.audioContext.resume().catch(() => {});
      }

      const processedTrack = processor.outputTrack;
      const canUseProcessed =
        !processor.usingRawFallback &&
        Boolean(processedTrack) &&
        processedTrack?.readyState === 'live' &&
        processor.audioContext?.state === 'running';

      const initialStream = canUseProcessed ? processor.outputStream : rawStream;
      localStreamRef.current = initialStream;
      attachLocalStreamToRecorder(initialStream);
      startWsPcmSender(initialStream, processor.audioContext ?? preMixer?.ctx);
      setMicActive(true);
      sendWsRef.current({ type: 'class:set_audio_state', roomCode: code, micActive: true });

      // 600ms watchdog: if Web Audio graph became suspended or silent, seamlessly switch senders to rawStream
      if (canUseProcessed) {
        if (micWatchdogTimerRef.current !== null) {
          window.clearTimeout(micWatchdogTimerRef.current);
        }
        micWatchdogTimerRef.current = window.setTimeout(() => {
          micWatchdogTimerRef.current = null;
          if (!micActiveRef.current || localStreamRef.current !== processor.outputStream) return;
          const pTrack = processor.outputStream.getAudioTracks()[0];
          const rawTrack = rawStream.getAudioTracks()[0];
          if (
            rawTrack &&
            rawTrack.readyState === 'live' &&
            (processor.audioContext?.state !== 'running' || !pTrack || pTrack.readyState !== 'live')
          ) {
            localStreamRef.current = rawStream;
            attachLocalStreamToRecorder(rawStream);
            startWsPcmSender(rawStream, preMixer?.ctx);
            peersRef.current.forEach((pc) => {
              pc.getSenders().forEach((sender) => {
                if (sender.track && sender.track.kind === 'audio') {
                  sender.replaceTrack(rawTrack).catch(() => {});
                }
              });
            });
          }
        }, 600);
      }

      const currentParticipants = participantsRef.current;
      const currentMyId = myIdRef.current;
      const scopedPeerId = directPeerIdRef.current;
      await Promise.all(
        currentParticipants
          .filter(
            (p) =>
              p.id !== currentMyId &&
              p.connected &&
              (!scopedPeerId || p.id === scopedPeerId)
          )
          .map((p) => attachLocalTrackToPeer(p.id, initialStream, true))
      );
    } catch (err) {
      setMicError(getMicFailureMessage(err));
    } finally {
      togglingMicRef.current = false;
    }
  }, [
    acquireMicStream,
    attachLocalStreamToRecorder,
    attachLocalTrackToPeer,
    canSpeak,
    ensureAudioMixer,
    ensureIceServersReady,
    silenceLocalSenders,
    startWsPcmSender,
    unlockPlayback,
  ]);

  const resetAudioPeers = useCallback(async () => {
    if (!roomCodeRef.current) return;
    void unlockPlayback();
    await fetchIceServers(true);
    Array.from(peersRef.current.keys()).forEach((peerId) => closePeer(peerId));

    const currentParticipants = participantsRef.current;
    const currentMyId = myIdRef.current;
    const scopedPeerId = directPeerIdRef.current;
    const allowedPeers = currentParticipants.filter(
      (p) =>
        p.id !== currentMyId &&
        p.connected &&
        (!scopedPeerId || p.id === scopedPeerId)
    );
    if (micActiveRef.current && localStreamRef.current) {
      allowedPeers.forEach((p) => {
        void attachLocalTrackToPeer(p.id, localStreamRef.current!, true);
      });
    } else {
      allowedPeers
        .filter((p) => p.micActive)
        .forEach((p) => {
          sendSignal(p.id, { kind: 'request_offer' });
        });
    }
  }, [attachLocalTrackToPeer, closePeer, fetchIceServers, sendSignal, unlockPlayback]);

  // Fetch & periodically refresh short-lived Cloudflare TURN credentials whenever a classroom is active
  useEffect(() => {
    if (!roomCode) {
      iceFetchedForRoomRef.current = null;
      iceReadyPromiseRef.current = null;
      return;
    }
    void fetchIceServers(true);
    const refreshTimer = window.setInterval(() => {
      void fetchIceServers(true);
    }, 45 * 60 * 1000);
    return () => window.clearInterval(refreshTimer);
  }, [fetchIceServers, roomCode]);

  // Global first-gesture unlock so iOS/Android Safari/Chrome never stay blocked on autoplay
  useEffect(() => {
    if (!roomCode) return;
    const onUserGesture = () => {
      const ctxSuspended = audioCtxRef.current?.state === 'suspended';
      if (
        playbackBlocked ||
        ctxSuspended ||
        remoteTracksRef.current.size > 0 ||
        !audioCtxRef.current
      ) {
        void unlockPlayback();
      }
    };
    window.addEventListener('pointerdown', onUserGesture, { passive: true });
    window.addEventListener('touchstart', onUserGesture, { passive: true });
    window.addEventListener('keydown', onUserGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onUserGesture);
      window.removeEventListener('touchstart', onUserGesture);
      window.removeEventListener('keydown', onUserGesture);
    };
  }, [playbackBlocked, roomCode, unlockPlayback]);

  // Prune peers that disconnected/left, connect local mic stream to newcomers,
  // and immediately request offers from newly active speakers if we don't have their audio yet.
  useEffect(() => {
    const connectedRemoteIds = new Set(
      participants
        .filter(
          (p) =>
            p.id !== myId &&
            p.connected &&
            (!directPeerId || p.id === directPeerId)
        )
        .map((p) => p.id)
    );

    Array.from(peersRef.current.keys()).forEach((peerId) => {
      if (!connectedRemoteIds.has(peerId)) {
        closePeer(peerId);
      }
    });

    if (!roomCode) return;

    if (micActive && localStreamRef.current) {
      const stream = localStreamRef.current;
      connectedRemoteIds.forEach((peerId) => {
        const existingPc = peersRef.current.get(peerId);
        const hasLiveSender = existingPc
          ?.getSenders()
          .some((s) => s.track && s.track.readyState === 'live');
        const needsPeer =
          !existingPc ||
          existingPc.connectionState === 'closed' ||
          existingPc.connectionState === 'failed' ||
          existingPc.iceConnectionState === 'failed' ||
          !hasLiveSender;
        if (needsPeer) {
          void attachLocalTrackToPeer(peerId, stream, true);
        }
      });
    }

    // Also inspect newly speaking remote participants immediately (independent of local mic state)
    const now = Date.now();
    participants.forEach((p) => {
      if (
        p.id === myId ||
        !p.connected ||
        !p.micActive ||
        (directPeerId && p.id !== directPeerId)
      ) {
        staleOfferCountRef.current.delete(p.id);
        return;
      }
      const pc = peersRef.current.get(p.id);
      if (!hasLiveRemoteAudio(p.id, pc)) {
        const lastReq = lastOfferRequestRef.current.get(p.id) ?? 0;
        if (now - lastReq > 2000) {
          lastOfferRequestRef.current.set(p.id, now);
          sendSignal(p.id, { kind: 'request_offer' });
        }
      }
    });
  }, [
    attachLocalTrackToPeer,
    closePeer,
    directPeerId,
    hasLiveRemoteAudio,
    micActive,
    myId,
    participants,
    roomCode,
    sendSignal,
  ]);

  // Periodic independent two-way self-healing watch:
  // 1) Ensures our local mic track reaches all connected peers & recovers stuck offers
  // 2) Independently checks that EVERY speaking remote participant delivers live unmuted audio
  useEffect(() => {
    if (!roomCode) return;
    const interval = window.setInterval(() => {
      const code = roomCodeRef.current;
      if (!code) return;
      const list = participantsRef.current;
      const selfId = myIdRef.current;
      const scopedPeerId = directPeerIdRef.current;
      const now = Date.now();

      for (const p of list) {
        if (p.id === selfId || !p.connected || (scopedPeerId && p.id !== scopedPeerId)) continue;
        let pc = peersRef.current.get(p.id);

        // 1) Recover stuck signaling state (e.g. unanswered glare offer > 5.5s)
        if (pc && pc.signalingState !== 'stable') {
          const pendingSince = offerPendingSinceRef.current.get(p.id);
          if (pendingSince && now - pendingSince > 5500) {
            closePeer(p.id);
            pc = undefined;
          }
        }

        // 2) Outgoing mic track maintenance
        if (micActiveRef.current && localStreamRef.current) {
          const hasLiveSender = pc
            ?.getSenders()
            .some((s) => s.track && s.track.readyState === 'live');
          if (
            !pc ||
            pc.connectionState === 'failed' ||
            pc.iceConnectionState === 'failed' ||
            !hasLiveSender
          ) {
            void attachLocalTrackToPeer(p.id, localStreamRef.current, true);
          } else if (
            pc.connectionState === 'disconnected' ||
            pc.iceConnectionState === 'disconnected'
          ) {
            void negotiateWithPeer(p.id, pc, true);
          }
        }

        // 3) Incoming audio verification (runs EVEN when local mic is ON!)
        if (p.micActive) {
          if (pc) {
            syncRemoteAudioFromReceivers(p.id, pc);
          }
          if (hasLiveRemoteAudio(p.id, pc)) {
            staleOfferCountRef.current.delete(p.id);
          } else {
            const lastReq = lastOfferRequestRef.current.get(p.id) ?? 0;
            if (now - lastReq > 3800) {
              const prevStale = staleOfferCountRef.current.get(p.id) ?? {
                count: 0,
                firstAt: now,
              };
              const nextStale = { count: prevStale.count + 1, firstAt: prevStale.firstAt };
              staleOfferCountRef.current.set(p.id, nextStale);

              if (nextStale.count >= 3 && now - nextStale.firstAt > 8500) {
                // Hard reset wedged peer and renegotiate cleanly
                closePeer(p.id);
                staleOfferCountRef.current.set(p.id, { count: 0, firstAt: now });
                if (micActiveRef.current && localStreamRef.current) {
                  void attachLocalTrackToPeer(p.id, localStreamRef.current, true);
                }
              }
              lastOfferRequestRef.current.set(p.id, now);
              sendSignal(p.id, { kind: 'request_offer' });
            }
          }
        } else {
          staleOfferCountRef.current.delete(p.id);
        }
      }

      refreshReceivingPeers();
      evaluatePlaybackBlocked();
    }, 2500);
    return () => window.clearInterval(interval);
  }, [
    attachLocalTrackToPeer,
    closePeer,
    evaluatePlaybackBlocked,
    hasLiveRemoteAudio,
    negotiateWithPeer,
    refreshReceivingPeers,
    roomCode,
    sendSignal,
    syncRemoteAudioFromReceivers,
  ]);

  // Live per-peer incoming voice activity meter via Web Audio AnalyserNode + WS PCM fallback
  useEffect(() => {
    if (!roomCode) return;
    const interval = window.setInterval(() => {
      if (speakerMutedRef.current) {
        setSpeakingPeerIds((prev) => (prev.length === 0 ? prev : []));
        return;
      }

      const now = Date.now();
      const activeSpeakers = new Set<string>();

      remoteTracksRef.current.forEach((entry) => {
        if (entry.track.readyState !== 'live' || entry.track.muted || !entry.analyser) return;
        const binCount = entry.analyser.fftSize;
        if (!analyserBufRef.current || analyserBufRef.current.length !== binCount) {
          analyserBufRef.current = new Uint8Array(new ArrayBuffer(binCount));
        }
        entry.analyser.getByteTimeDomainData(analyserBufRef.current);
        let peak = 0;
        const buf = analyserBufRef.current;
        for (let i = 0; i < buf.length; i += 2) {
          const deviation = Math.abs(buf[i] - 128);
          if (deviation > peak) peak = deviation;
        }
        if (peak > 4) {
          speakingHoldUntilRef.current.set(entry.peerId, now + 480);
          activeSpeakers.add(entry.peerId);
        }
      });

      speakingHoldUntilRef.current.forEach((until, peerId) => {
        if (until > now) activeSpeakers.add(peerId);
        else speakingHoldUntilRef.current.delete(peerId);
      });

      const next = Array.from(activeSpeakers).sort();
      setSpeakingPeerIds((prev) =>
        prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next
      );
    }, 180);
    return () => window.clearInterval(interval);
  }, [roomCode]);

  // If teacher revokes speaking permission, stop local mic immediately
  useEffect(() => {
    if (!canSpeak && micActive) {
      silenceLocalSenders();
      setMicActive(false);
    }
  }, [canSpeak, micActive, silenceLocalSenders]);

  // Keep mute state synced on native <audio> elements and WS PCM speakerOutputGain
  useEffect(() => {
    remoteTracksRef.current.forEach((entry) => {
      if (entry.audioEl) {
        entry.audioEl.muted = speakerMuted;
      }
    });
    if (speakerOutputGainRef.current) {
      speakerOutputGainRef.current.gain.value = speakerMuted ? 0 : 1;
    }
    if (speakerMuted) {
      setPlaybackBlocked(false);
    } else {
      void unlockPlayback();
    }
  }, [speakerMuted, unlockPlayback]);

  // Clean up on room exit or unmount
  useEffect(() => {
    if (!roomCode) {
      stopAllAudio();
    }
  }, [roomCode, stopAllAudio]);

  useEffect(() => {
    return () => {
      stopAllAudio();
    };
  }, [stopAllAudio]);

  const handlePeerReset = useCallback(
    (peerId: string) => {
      closePeer(peerId);
      if (micActiveRef.current && localStreamRef.current && roomCodeRef.current) {
        const remoteOnline = participantsRef.current.some(
          (p) => p.id === peerId && p.connected
        );
        if (remoteOnline) {
          void attachLocalTrackToPeer(peerId, localStreamRef.current, true);
        }
      }
    },
    [attachLocalTrackToPeer, closePeer]
  );

  const handleIncomingSignal = useCallback(
    async (fromId: string, signal: RtcSignalPayload) => {
      if (!roomCodeRef.current) return;
      if (signal.kind === 'offer' || signal.kind === 'request_offer') {
        await ensureIceServersReady();
      }
      const isPolite = myIdRef.current < fromId;

      try {
        if (signal.kind === 'request_offer') {
          if (micActiveRef.current && localStreamRef.current) {
            const existing = peersRef.current.get(fromId);
            const stuckSince = offerPendingSinceRef.current.get(fromId);
            const isStuck =
              existing &&
              existing.signalingState !== 'stable' &&
              stuckSince !== undefined &&
              Date.now() - stuckSince > 4000;

            const shouldRestart =
              !existing ||
              isStuck ||
              existing.connectionState === 'disconnected' ||
              existing.connectionState === 'failed' ||
              existing.iceConnectionState === 'disconnected' ||
              existing.iceConnectionState === 'failed';

            if (isStuck) {
              closePeer(fromId);
            }

            await attachLocalTrackToPeer(fromId, localStreamRef.current, false, shouldRestart);
            const pc = peersRef.current.get(fromId);
            if (pc) {
              await negotiateWithPeer(fromId, pc, shouldRestart);
            }
          }
          return;
        }

        if (signal.kind === 'offer' && signal.sdp) {
          const existing = peersRef.current.get(fromId);
          if (
            existing &&
            (existing.connectionState === 'failed' ||
              existing.iceConnectionState === 'failed')
          ) {
            closePeer(fromId);
          }

          const pc = getOrCreatePeer(fromId);
          const makingOffer = Boolean(makingOfferRef.current.get(fromId));
          const offerCollision = makingOffer || pc.signalingState !== 'stable';
          const stuckSince = offerPendingSinceRef.current.get(fromId);
          const localOfferStale =
            pc.signalingState === 'have-local-offer' &&
            stuckSince !== undefined &&
            Date.now() - stuckSince > 4500;

          const ignoreOffer = !isPolite && offerCollision && !localOfferStale;
          ignoreOfferRef.current.set(fromId, ignoreOffer);
          if (ignoreOffer) return;

          negotiationEpochRef.current.set(
            fromId,
            (negotiationEpochRef.current.get(fromId) ?? 0) + 1
          );

          if ((offerCollision || localOfferStale) && pc.signalingState !== 'stable') {
            try {
              await pc.setLocalDescription({ type: 'rollback' });
            } catch {
              // Fallback: implicit rollback on setRemoteDescription
            }
          }

          await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
          await flushPendingIce(fromId, pc);

          // If our local mic is already active, include our track in the answer
          if (micActiveRef.current && localStreamRef.current) {
            await attachLocalTrackToPeer(fromId, localStreamRef.current, false);
          }

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          offerPendingSinceRef.current.delete(fromId);
          ignoreOfferRef.current.set(fromId, false);

          // Sync AFTER setLocalDescription(answer) so currentDirection & receiver tracks are active
          syncRemoteAudioFromReceivers(fromId, pc);

          const answerSdp = pc.localDescription?.sdp ?? answer.sdp;
          if (answerSdp) {
            sendSignal(fromId, { kind: 'answer', sdp: answerSdp, sdpType: 'answer' });
          }

          if (
            pendingNegotiationRef.current.get(fromId) &&
            micActiveRef.current &&
            localStreamRef.current &&
            pc.signalingState === 'stable'
          ) {
            pendingNegotiationRef.current.delete(fromId);
            await attachLocalTrackToPeer(fromId, localStreamRef.current, true);
          }
        } else if (signal.kind === 'answer' && signal.sdp) {
          const pc = peersRef.current.get(fromId);
          if (!pc) return;
          if (pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
            offerPendingSinceRef.current.delete(fromId);
            ignoreOfferRef.current.set(fromId, false);
            await flushPendingIce(fromId, pc);
            syncRemoteAudioFromReceivers(fromId, pc);

            if (
              pendingNegotiationRef.current.get(fromId) &&
              micActiveRef.current &&
              localStreamRef.current
            ) {
              pendingNegotiationRef.current.delete(fromId);
              await attachLocalTrackToPeer(fromId, localStreamRef.current, true);
            }
          }
        } else if (signal.kind === 'ice' && signal.candidate?.candidate) {
          if (ignoreOfferRef.current.get(fromId)) return;
          const pc = getOrCreatePeer(fromId);
          if (!pc.remoteDescription) {
            const queue = pendingIceRef.current.get(fromId) ?? [];
            queue.push(signal.candidate);
            pendingIceRef.current.set(fromId, queue);
            return;
          }
          try {
            await pc.addIceCandidate(signal.candidate);
          } catch {
            // Ignore transient candidate mismatch
          }
        }
      } catch {
        // Ignore stale signaling races; periodic self-healing watch will recover
      }
    },
    [
      attachLocalTrackToPeer,
      closePeer,
      ensureIceServersReady,
      flushPendingIce,
      getOrCreatePeer,
      negotiateWithPeer,
      sendSignal,
      syncRemoteAudioFromReceivers,
    ]
  );

  const handleIncomingAudioPcm = useCallback(
    (fromId: string, sampleRate: number, pcmBase64: string) => {
      if (!roomCodeRef.current || fromId === myIdRef.current) return;
      const pc = peersRef.current.get(fromId);
      // Skip WS PCM playback whenever a live unmuted WebRTC audio track is already active for this peer
      if (hasLiveRemoteAudio(fromId, pc)) return;

      const decoded = decodeInt16Base64ToFloat32(pcmBase64);
      if (!decoded || decoded.samples.length === 0) return;

      const nowMs = Date.now();
      const prevUntil = wsReceivingUntilRef.current.get(fromId) ?? 0;
      wsReceivingUntilRef.current.set(fromId, nowMs + 1800);
      if (prevUntil <= nowMs) {
        refreshReceivingPeers();
      }
      if (decoded.peak > 0.02) {
        speakingHoldUntilRef.current.set(fromId, nowMs + 480);
      }

      if (speakerMutedRef.current) return;
      const mixer = ensureAudioMixer();
      if (!mixer) return;

      if (mixer.ctx.state === 'suspended') {
        void mixer.ctx.resume().catch(() => {});
        setPlaybackBlocked(true);
        return;
      }

      const safeRate =
        Number.isFinite(sampleRate) && sampleRate >= 8000 && sampleRate <= 48000
          ? sampleRate
          : 16000;
      try {
        const buffer = mixer.ctx.createBuffer(1, decoded.samples.length, safeRate);
        buffer.copyToChannel(decoded.samples, 0);
        const src = mixer.ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(mixer.remoteMixBus);
        src.connect(mixer.speakerOutputGain);

        const nowCtx = mixer.ctx.currentTime;
        let startAt = wsNextPlayTimeRef.current.get(fromId) ?? nowCtx + 0.04;
        if (startAt < nowCtx + 0.015) {
          startAt = nowCtx + 0.035;
        } else if (startAt > nowCtx + 0.35) {
          startAt = nowCtx + 0.05;
        }
        wsNextPlayTimeRef.current.set(fromId, startAt + buffer.duration);
        src.start(startAt);
      } catch {
        // Ignore transient AudioBuffer scheduling error
      }
    },
    [ensureAudioMixer, hasLiveRemoteAudio, refreshReceivingPeers]
  );

  const toggleForceTurnRelay = useCallback(() => {
    const next = !forceTurnRelayRef.current;
    forceTurnRelayRef.current = next;
    setForceTurnRelay(next);
    void resetAudioPeers();
  }, [resetAudioPeers]);

  return {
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
  };
};
