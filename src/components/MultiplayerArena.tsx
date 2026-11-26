import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Swords,
  Trophy,
  Users,
  Heart,
  Skull,
  Copy,
  Check,
  WifiOff,
  Play,
  LogOut,
  Volume2,
  VolumeX,
  RotateCcw,
  Crown,
  AlertCircle,
  Globe,
  Lock,
} from 'lucide-react';
import { MATCHING_BOARDS } from '../data/matchingBoards';
import type {
  ChallengeFormat,
  OpenChallengeRoomSummary,
  PlayerState,
  RoomState,
  ServerMessage,
} from '../types/multiplayer';
import type { MatchingCard } from '../types/curriculum';
import { formatMathLabel } from '../utils/mathFormat';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { wsUrl } from '../utils/serverUrl';
import {
  isSoundEnabled,
  setSoundEnabled,
  isCardVoiceEnabled,
  setCardVoiceEnabled,
  playSelectSound,
  playMatchSound,
  playMismatchSound,
  playVictorySound,
  warmUpFrenchVoice,
  speakCardSelection,
  speakCardMatch,
  speakCardMismatch,
} from '../utils/soundEffects';

interface MultiplayerArenaProps {
  isFullscreen?: boolean;
  onBackToSolo: () => void;
}

const PSEUDO_KEY = 'calcul_litteral_pseudo_v1';
const PLAYER_ID_KEY = 'calcul_litteral_player_id_v1';
const ROOM_SESSION_KEY = 'calcul_litteral_room_code_v1';

const SPARKLE_STARS = [
  { top: '-6px', left: '12%', delay: 0, color: '#FBBF24' },
  { top: '14%', right: '-6px', delay: 0.25, color: '#34D399' },
  { bottom: '-6px', left: '25%', delay: 0.45, color: '#38BDF8' },
  { bottom: '18%', right: '14%', delay: 0.15, color: '#FBBF24' },
  { top: '45%', left: '-5px', delay: 0.35, color: '#34D399' },
];

const getOrCreatePlayerId = (): string => {
  try {
    const existing = sessionStorage.getItem(PLAYER_ID_KEY);
    if (existing) return existing;
    const created = `p-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(PLAYER_ID_KEY, created);
    return created;
  } catch {
    return `p-${Math.random().toString(36).slice(2, 10)}`;
  }
};

const renderHearts = (errors: number, maxErrors: number) => {
  const remaining = Math.max(0, maxErrors - errors);
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${remaining} vies sur ${maxErrors}`}>
      {Array.from({ length: maxErrors }).map((_, i) => (
        <Heart
          key={i}
          className={`w-3.5 h-3.5 ${
            i < remaining ? 'text-[#F43F5E] fill-[#F43F5E]' : 'text-[#475569] fill-transparent'
          }`}
        />
      ))}
    </span>
  );
};

export const MultiplayerArena: React.FC<MultiplayerArenaProps> = ({
  isFullscreen = false,
  onBackToSolo,
}) => {
  const isOnline = useOnlineStatus();
  const [playerId] = useState<string>(() => getOrCreatePlayerId());
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem(PSEUDO_KEY) || '';
    } catch {
      return '';
    }
  });

  // Lobby form state
  const [format, setFormat] = useState<ChallengeFormat>('duel');
  const [maxErrors, setMaxErrors] = useState<number>(3);
  const [startBoardIdx, setStartBoardIdx] = useState<number>(0);
  const [createOpenRoom, setCreateOpenRoom] = useState<boolean>(false);
  const [openRooms, setOpenRooms] = useState<OpenChallengeRoomSummary[]>([]);
  const [joinCode, setJoinCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').toUpperCase().slice(0, 4);
  });

  // WebSocket & Room state
  const wsRef = useRef<WebSocket | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'danger' | 'success' } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Active gameplay state
  const [displayedBoardIdx, setDisplayedBoardIdx] = useState<number>(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sparklingPairIds, setSparklingPairIds] = useState<string[]>([]);
  const [localGonePairIds, setLocalGonePairIds] = useState<string[]>([]);
  const [mismatchIds, setMismatchIds] = useState<string[]>([]);
  const [combo, setCombo] = useState<number>(0);
  const [soundOn, setSoundOn] = useState(isSoundEnabled());
  const [cardVoiceOn, setCardVoiceOn] = useState(isCardVoiceEnabled());
  const pendingGuessFirstCardRef = useRef<MatchingCard | null>(null);
  const lastPhaseRef = useRef<RoomState['phase'] | null>(null);
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
  };

  useEffect(() => {
    try {
      localStorage.setItem(PSEUDO_KEY, playerName);
    } catch {
      // Ignore storage error
    }
  }, [playerName]);

  useEffect(() => {
    warmUpFrenchVoice();
    return () => clearTimers();
  }, []);

  // Connect & maintain WebSocket connection when online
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

      socket.onopen = () => {
        if (cancelled) return;
        setWsConnected(true);
        setErrorBanner(null);
        try {
          const savedCode = sessionStorage.getItem(ROOM_SESSION_KEY);
          if (savedCode) {
            socket.send(
              JSON.stringify({
                type: 'room:rejoin',
                roomCode: savedCode,
                playerId,
                name: playerName.trim() || undefined,
              })
            );
          }
        } catch {
          // Ignore sessionStorage error
        }
      };

      socket.onmessage = (event) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(event.data as string) as ServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'room:open_list') {
          setOpenRooms(msg.rooms);
          return;
        }

        if (msg.type === 'room:joined') {
          try {
            sessionStorage.setItem(ROOM_SESSION_KEY, msg.roomCode);
          } catch {
            // Ignore
          }
          setErrorBanner(null);
          return;
        }

        if (msg.type === 'room:error') {
          setErrorBanner(msg.message);
          if (msg.message.includes('Aucun salon') || msg.message.includes('expirée')) {
            try {
              sessionStorage.removeItem(ROOM_SESSION_KEY);
            } catch {
              // Ignore
            }
          }
          return;
        }

        if (msg.type === 'room:toast') {
          setToast({ text: msg.message, tone: msg.tone ?? 'info' });
          const tid = window.setTimeout(() => setToast(null), 3200);
          timersRef.current.push(tid);
          return;
        }

        if (msg.type === 'room:state') {
          const prevPhase = lastPhaseRef.current;
          lastPhaseRef.current = msg.room.phase;
          setRoom(msg.room);
          if (msg.room.phase === 'finished' && prevPhase !== 'finished') {
            playVictorySound();
          }
          return;
        }

        if (msg.type === 'room:guess_result') {
          const board = MATCHING_BOARDS[displayedBoardIdxRef.current];
          const c1 = board?.cards.find((c) => c.id === msg.firstCardId);
          const c2 = board?.cards.find((c) => c.id === msg.secondCardId);

          if (msg.ok && msg.pairId) {
            const matchedPid = msg.pairId;
            setCombo((prev) => {
              const next = prev + 1;
              playMatchSound(next);
              return next;
            });
            if (c1 && c2) {
              speakCardMatch(c1.label, c2.label);
            }
            setSparklingPairIds((prev) => (prev.includes(matchedPid) ? prev : [...prev, matchedPid]));

            const t = window.setTimeout(() => {
              setSparklingPairIds((prev) => prev.filter((id) => id !== matchedPid));
              setLocalGonePairIds((prev) =>
                prev.includes(matchedPid) ? prev : [...prev, matchedPid]
              );
            }, 2000);
            timersRef.current.push(t);
          } else {
            setCombo(0);
            playMismatchSound();
            speakCardMismatch();
            setMismatchIds([msg.firstCardId, msg.secondCardId]);
            const t = window.setTimeout(() => {
              setMismatchIds([]);
            }, 550);
            timersRef.current.push(t);
          }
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
  }, [isOnline, playerId]);

  const me: PlayerState | undefined = room?.players.find((p) => p.id === playerId);
  const displayedBoardIdxRef = useRef(displayedBoardIdx);
  displayedBoardIdxRef.current = displayedBoardIdx;

  // Reset local board state cleanly when room starts or player's board index advances (after sparkle finishes)
  useEffect(() => {
    if (!room || !me) return;
    if (room.phase === 'lobby') {
      clearTimers();
      setDisplayedBoardIdx(room.startBoardIdx);
      setSelectedId(null);
      setSparklingPairIds([]);
      setLocalGonePairIds([]);
      setMismatchIds([]);
      setCombo(0);
      return;
    }

    if (room.phase === 'playing' && me.boardIdx !== displayedBoardIdx && sparklingPairIds.length === 0) {
      setDisplayedBoardIdx(me.boardIdx);
      setSelectedId(null);
      setLocalGonePairIds([]);
      setMismatchIds([]);
    }
  }, [room, me, displayedBoardIdx, sparklingPairIds.length]);

  const sendWs = (payload: Record<string, unknown>) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setErrorBanner('Connexion au serveur de jeu en cours… réessaie dans un instant.');
      return;
    }
    setErrorBanner(null);
    wsRef.current.send(JSON.stringify(payload));
  };

  const handleCreateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = playerName.trim() || 'Élève 1';
    if (!playerName.trim()) setPlayerName(cleanName);
    sendWs({
      type: 'room:create',
      playerId,
      name: cleanName,
      format,
      maxErrors,
      startBoardIdx,
      isOpen: createOpenRoom,
    });
  };

  const handleJoinOpenRoom = (code: string) => {
    const cleanName = playerName.trim() || 'Élève';
    if (!playerName.trim()) setPlayerName(cleanName);
    sendWs({
      type: 'room:join',
      roomCode: code,
      playerId,
      name: cleanName,
    });
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = joinCode.trim().toUpperCase();
    if (cleanCode.length < 4) {
      setErrorBanner('Saisis le code à 4 caractères du salon.');
      return;
    }
    const cleanName = playerName.trim() || 'Élève';
    if (!playerName.trim()) setPlayerName(cleanName);
    sendWs({
      type: 'room:join',
      roomCode: cleanCode,
      playerId,
      name: cleanName,
    });
  };

  const handleLeaveRoom = () => {
    if (room) {
      sendWs({ type: 'room:leave', roomCode: room.code, playerId });
    }
    try {
      sessionStorage.removeItem(ROOM_SESSION_KEY);
    } catch {
      // Ignore
    }
    clearTimers();
    lastPhaseRef.current = null;
    setRoom(null);
    setSelectedId(null);
    setSparklingPairIds([]);
    setLocalGonePairIds([]);
    sendWs({ type: 'room:list_open' });
  };

  const handleCopyCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCardClick = (card: MatchingCard) => {
    if (!room || !me || room.phase !== 'playing' || me.eliminated || me.finishedAll) return;
    if (
      localGonePairIds.includes(card.pairId) ||
      sparklingPairIds.includes(card.pairId) ||
      mismatchIds.includes(card.id)
    ) {
      return;
    }

    if (selectedId === card.id) {
      setSelectedId(null);
      return;
    }

    if (!selectedId) {
      setSelectedId(card.id);
      pendingGuessFirstCardRef.current = card;
      playSelectSound();
      speakCardSelection(card.label);
      return;
    }

    const firstId = selectedId;
    setSelectedId(null);
    sendWs({
      type: 'room:guess',
      roomCode: room.code,
      playerId,
      firstCardId: firstId,
      secondCardId: card.id,
    });
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundEnabled(next);
    setSoundOn(next);
    if (next) playSelectSound();
  };

  const toggleCardVoice = () => {
    const next = !cardVoiceOn;
    setCardVoiceEnabled(next);
    setCardVoiceOn(next);
    if (next) {
      warmUpFrenchVoice();
      playSelectSound();
    }
  };

  // OFFLINE GUARD: Multiplayer duels/competitions require internet
  if (!isOnline) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl bg-[#131C31] border border-[#26334D] p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#451A03]/70 border border-[#B45309]/60 flex items-center justify-center mx-auto">
            <WifiOff className="w-6 h-6 text-[#FBBF24]" />
          </div>
          <h2 className="text-lg font-display font-bold text-[#F8FAFC]">
            Connexion requise pour les défis en ligne
          </h2>
          <p className="text-sm text-[#CBD5E1] leading-relaxed">
            Vous êtes actuellement hors connexion. L’entraînement <strong>Solo</strong> reste 100 % disponible hors ligne, mais les modes <strong>Duel</strong> et <strong>Compétition</strong> nécessitent Internet pour synchroniser les joueurs.
          </p>
          <button
            type="button"
            onClick={onBackToSolo}
            className="w-full py-2.5 px-4 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            Jouer en mode Solo (hors ligne)
          </button>
        </div>
      </div>
    );
  }

  // CREATE / JOIN LOBBY ENTRY
  if (!room) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-6 flex items-center justify-center">
        <div className="w-full max-w-4xl space-y-5 my-auto">
          <div className="text-center space-y-1.5">
            <h1 className="text-xl sm:text-2xl font-display font-bold text-[#F8FAFC]">
              Mode Défi entre élèves · Élimination par erreurs
            </h1>
            <p className="text-xs sm:text-sm text-[#94A3B8]">
              Affrontez-vous en temps réel : chaque mauvaise association retire une vie jusqu’à l’élimination !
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

          {/* Player Pseudonym */}
          <div className="rounded-2xl bg-[#131C31] border border-[#26334D] p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <label htmlFor="pseudo-input" className="text-sm font-semibold text-[#E2E8F0] whitespace-nowrap">
              Ton prénom ou pseudo :
            </label>
            <input
              id="pseudo-input"
              type="text"
              maxLength={20}
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="Ex. : Inès, Léo, Team 4B…"
              className="flex-1 px-3.5 py-2 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#38BDF8] outline-none text-sm text-[#F8FAFC] placeholder:text-[#64748B]"
            />
            <span className="text-xs text-[#94A3B8] whitespace-nowrap">
              {wsConnected ? 'Serveur prêt' : 'Connexion…'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Create Room */}
            <form
              onSubmit={handleCreateRoom}
              className="rounded-2xl bg-[#131C31] border border-[#26334D] p-5 space-y-4 flex flex-col justify-between"
            >
              <div className="space-y-4">
                <h2 className="text-base font-display font-bold text-[#F8FAFC]">
                  Créer un salon de défi
                </h2>

                {/* Format Choice: Duel vs Compétition */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setFormat('duel')}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      format === 'duel'
                        ? 'bg-[#0C4A6E]/60 border-[#38BDF8] text-[#F8FAFC]'
                        : 'bg-[#0B1120]/70 border-[#26334D] text-[#94A3B8] hover:border-[#475569]'
                    }`}
                  >
                    <Swords className="w-5 h-5 text-[#38BDF8] mb-1.5" />
                    <div className="text-sm font-bold">Duel (1 vs 1)</div>
                    <div className="text-[11px] opacity-80">Face-à-face à 2 élèves</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormat('competition')}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      format === 'competition'
                        ? 'bg-[#064E3B]/60 border-[#34D399] text-[#F8FAFC]'
                        : 'bg-[#0B1120]/70 border-[#26334D] text-[#94A3B8] hover:border-[#475569]'
                    }`}
                  >
                    <Trophy className="w-5 h-5 text-[#34D399] mb-1.5" />
                    <div className="text-sm font-bold">Compétition</div>
                    <div className="text-[11px] opacity-80">Multi-élèves · Dernier survivant</div>
                  </button>
                </div>

                {/* Error Limit */}
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-[#CBD5E1]">
                    Erreurs avant élimination :
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {[2, 3, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setMaxErrors(n)}
                        className={`py-1.5 px-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          maxErrors === n
                            ? 'bg-[#450A0A]/70 border-[#F43F5E] text-[#FECDD3]'
                            : 'bg-[#0B1120]/70 border-[#26334D] text-[#94A3B8] hover:border-[#475569]'
                        }`}
                      >
                        {n} erreurs
                      </button>
                    ))}
                  </div>
                </div>

                {/* Starting Board */}
                <div className="space-y-1.5">
                  <label htmlFor="start-board" className="text-xs font-semibold text-[#CBD5E1]">
                    Tableau de départ :
                  </label>
                  <select
                    id="start-board"
                    value={startBoardIdx}
                    onChange={(e) => setStartBoardIdx(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B1120] border border-[#334155] text-xs sm:text-sm text-[#F8FAFC] outline-none focus:border-[#38BDF8]"
                  >
                    {MATCHING_BOARDS.map((b, idx) => (
                      <option key={b.id} value={idx}>
                        {b.title}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Access Mode: Private Code vs Open Room */}
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-[#CBD5E1]">
                    Accès au salon :
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0B1120] border border-[#334155]">
                    <button
                      type="button"
                      onClick={() => setCreateOpenRoom(false)}
                      className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        !createOpenRoom
                          ? 'bg-[#1E293B] text-[#F8FAFC]'
                          : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Avec code</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreateOpenRoom(true)}
                      className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        createOpenRoom
                          ? 'bg-[#059669] text-white'
                          : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>Salon ouvert</span>
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={!wsConnected}
                className="w-full py-2.5 px-4 rounded-xl bg-[#0284C7] hover:bg-[#0EA5E9] disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {createOpenRoom
                  ? `Ouvrir un salon sans code (${format === 'duel' ? 'Duel' : 'Compétition'})`
                  : `Créer le salon (${format === 'duel' ? 'Duel' : 'Compétition'})`}
              </button>
            </form>

            {/* Join Room */}
            <form
              onSubmit={handleJoinRoom}
              className="rounded-2xl bg-[#131C31] border border-[#26334D] p-5 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-4">
                <h2 className="text-base font-display font-bold text-[#F8FAFC]">
                  Rejoindre un salon existant
                </h2>
                <p className="text-xs text-[#94A3B8] leading-relaxed">
                  Demande le code à 4 caractères au créateur du duel ou de la compétition de classe.
                </p>

                <div className="space-y-1.5">
                  <label htmlFor="room-code-input" className="text-xs font-semibold text-[#CBD5E1]">
                    Code du salon :
                  </label>
                  <input
                    id="room-code-input"
                    type="text"
                    maxLength={4}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="EX. : A7K2"
                    className="w-full px-4 py-3 rounded-xl bg-[#0B1120] border border-[#334155] focus:border-[#34D399] outline-none font-mono text-2xl font-bold tracking-[0.25em] text-center text-[#F8FAFC] uppercase placeholder:text-[#475569] placeholder:tracking-normal placeholder:text-base"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={!wsConnected}
                className="w-full py-2.5 px-4 rounded-xl bg-[#059669] hover:bg-[#10B981] disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Rejoindre avec le code
              </button>
            </form>
          </div>

          {/* Open Challenge Rooms Directory (No Code Required) */}
          <div className="rounded-2xl bg-[#131C31] border border-[#26334D] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#34D399]" />
                <h2 className="text-sm font-display font-bold text-[#F8FAFC]">
                  Salons ouverts (rejoindre sans code)
                </h2>
              </div>
              <span className="text-xs text-[#94A3B8] tabular-nums">
                {openRooms.length} {openRooms.length > 1 ? 'salons' : 'salon'}
              </span>
            </div>

            {openRooms.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">
                Aucun salon ouvert en attente pour l’instant. Active « Salon ouvert » à gauche pour créer un défi sans code.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {openRooms.map((r) => (
                  <div
                    key={r.code}
                    className="rounded-xl bg-[#0B1120] border border-[#26334D] p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#F8FAFC] truncate">
                        {r.format === 'duel' ? 'Duel 1v1' : 'Compétition'} · {r.hostName}
                      </div>
                      <div className="text-xs text-[#94A3B8] truncate">
                        {r.playerCount}/{r.maxPlayers} joueurs · {r.maxErrors} erreurs ·{' '}
                        {MATCHING_BOARDS[r.startBoardIdx]?.title || `Tableau ${r.startBoardIdx + 1}`}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!wsConnected}
                      onClick={() => handleJoinOpenRoom(r.code)}
                      className="px-3 py-1.5 rounded-lg bg-[#059669] hover:bg-[#10B981] disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Rejoindre
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const isHost = room.hostId === playerId;
  const activeSurvivors = room.players.filter((p) => !p.eliminated);
  const sortedLeaderboard = [...room.players].sort((a, b) => {
    if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
    if (a.boardIdx !== b.boardIdx) return b.boardIdx - a.boardIdx;
    if (b.score !== a.score) return b.score - a.score;
    return a.errors - b.errors;
  });

  // WAITING ROOM
  if (room.phase === 'lobby') {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 flex items-center justify-center">
        <div className="max-w-xl w-full rounded-2xl bg-[#131C31] border border-[#26334D] p-6 space-y-5 my-auto">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-[#38BDF8]">
                {room.format === 'duel' ? 'Duel 1 contre 1' : 'Compétition Multi-élèves'} · {room.maxErrors} erreurs max
              </span>
              <h2 className="text-xl font-display font-bold text-[#F8FAFC] mt-0.5">
                Salon d’attente
              </h2>
            </div>
            <button
              type="button"
              onClick={handleLeaveRoom}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#334155] bg-[#1E293B] hover:bg-[#293548] text-xs font-medium text-[#CBD5E1] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Quitter
            </button>
          </div>

          {errorBanner && (
            <div className="px-3.5 py-2 rounded-xl bg-[#450A0A]/80 border border-[#DC2626]/60 text-xs text-[#FECACA]">
              {errorBanner}
            </div>
          )}

          {/* Shareable Code / Open Room Notice */}
          <div className="rounded-xl bg-[#0B1120] border border-[#26334D] p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div>
              <div className="text-xs text-[#94A3B8]">
                {room.isOpen
                  ? 'Salon ouvert (visible sans code) · Code facultatif :'
                  : 'Code à partager aux élèves :'}
              </div>
              <div className="font-mono text-3xl font-bold tracking-[0.22em] text-[#38BDF8]">
                {room.code}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1E293B] hover:bg-[#293548] border border-[#334155] text-xs font-semibold text-[#F8FAFC] cursor-pointer"
            >
              {copiedCode ? <Check className="w-4 h-4 text-[#34D399]" /> : <Copy className="w-4 h-4" />}
              {copiedCode ? 'Code copié !' : 'Copier le code'}
            </button>
          </div>

          {/* Player List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#CBD5E1]">
                <Users className="w-4 h-4 text-[#38BDF8]" />
                Joueurs connectés ({room.players.length}
                {room.format === 'duel' ? '/2' : ''})
              </span>
              <span>Départ : Tableau {room.startBoardIdx + 1}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
              {room.players.map((p) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between px-3 py-2 rounded-xl border text-sm ${
                    p.id === playerId
                      ? 'bg-[#0C4A6E]/40 border-[#38BDF8]/60 text-[#F8FAFC]'
                      : 'bg-[#0B1120]/70 border-[#26334D] text-[#E2E8F0]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 font-medium truncate">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        p.connected ? 'bg-[#34D399]' : 'bg-[#64748B]'
                      }`}
                    />
                    <span className="truncate">{p.name}</span>
                  </span>
                  {p.id === room.hostId && (
                    <Crown className="w-4 h-4 text-[#FBBF24] shrink-0" aria-label="Hôte" />
                  )}
                </div>
              ))}
            </div>
          </div>

          {isHost ? (
            <button
              type="button"
              disabled={room.players.length < 2}
              onClick={() => sendWs({ type: 'room:start', roomCode: room.code, playerId })}
              className="w-full py-3 px-4 rounded-xl bg-[#059669] hover:bg-[#10B981] disabled:opacity-45 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              {room.players.length < 2
                ? 'En attente d’au moins 2 joueurs…'
                : `Lancer ${room.format === 'duel' ? 'le duel' : 'la compétition'} !`}
            </button>
          ) : (
            <p className="text-center text-xs sm:text-sm text-[#94A3B8] py-2">
              En attente du lancement par l’hôte du salon…
            </p>
          )}
        </div>
      </div>
    );
  }

  // FINISHED PODIUM
  if (room.phase === 'finished') {
    const winner = room.players.find((p) => p.id === room.winnerId);
    const iWon = room.winnerId === playerId;

    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 flex items-center justify-center">
        <div className="max-w-2xl w-full rounded-2xl bg-[#131C31] border border-[#26334D] p-6 space-y-5 my-auto">
          <div className="text-center space-y-2">
            <div className="w-14 h-14 rounded-2xl bg-[#451A03]/70 border border-[#FBBF24]/60 flex items-center justify-center mx-auto">
              <Trophy className="w-8 h-8 text-[#FBBF24]" />
            </div>
            <h2 className="text-xl sm:text-2xl font-display font-bold text-[#F8FAFC]">
              {iWon ? 'Victoire ! Tu as remporté le défi !' : `${winner?.name ?? 'Un joueur'} remporte la manche !`}
            </h2>
            {room.winReason && (
              <p className="text-sm text-[#34D399] font-medium">{room.winReason}</p>
            )}
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Classement final
            </h3>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {sortedLeaderboard.map((p, idx) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border ${
                    p.id === room.winnerId
                      ? 'bg-[#064E3B]/50 border-[#10B981] text-[#ECFDF5]'
                      : p.eliminated
                        ? 'bg-[#450A0A]/30 border-[#7F1D1D]/60 text-[#CBD5E1]'
                        : 'bg-[#0B1120]/70 border-[#26334D] text-[#E2E8F0]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono text-sm font-bold w-6 text-[#38BDF8] tabular-nums">
                      #{idx + 1}
                    </span>
                    <span className="font-semibold truncate">{p.name}</span>
                    {p.eliminated && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#7F1D1D]/60 text-[11px] font-semibold text-[#FECACA]">
                        <Skull className="w-3 h-3" />
                        Éliminé
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-4 shrink-0 text-xs font-mono tabular-nums">
                    <span>Tab. {p.boardIdx + 1}</span>
                    <span>{renderHearts(p.errors, room.maxErrors)}</span>
                    <span className="font-bold text-[#FBBF24]">{p.score} pts</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={handleLeaveRoom}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#334155] bg-[#1E293B] hover:bg-[#293548] text-sm font-medium text-[#CBD5E1] cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Quitter le salon
            </button>

            {isHost && (
              <button
                type="button"
                onClick={() => sendWs({ type: 'room:rematch', roomCode: room.code, playerId })}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#059669] hover:bg-[#10B981] text-white text-sm font-bold cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Rejouer (même salon)
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // PLAYING PHASE
  const currentBoard = MATCHING_BOARDS[displayedBoardIdx] ?? MATCHING_BOARDS[0];
  const cards = currentBoard.cards;
  const totalPairs = cards.length / 2;
  const opponent = room.format === 'duel' ? room.players.find((p) => p.id !== playerId) : undefined;

  const gridColsClass =
    cards.length <= 6
      ? 'grid-cols-2 sm:grid-cols-3 max-w-4xl'
      : cards.length === 8
        ? 'grid-cols-2 sm:grid-cols-4 max-w-5xl'
        : cards.length === 10
          ? 'grid-cols-2 sm:grid-cols-5 max-w-6xl'
          : cards.length === 12
            ? 'grid-cols-3 sm:grid-cols-4 max-w-5xl'
            : cards.length === 14
              ? 'grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 max-w-7xl'
              : cards.length === 16
                ? 'grid-cols-2 sm:grid-cols-4 max-w-5xl'
                : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 max-w-6xl';

  return (
    <div className="flex-1 min-h-0 flex flex-col w-full min-w-0">
      <div
        className={`flex-1 min-h-0 flex flex-col bg-[#131C31] overflow-hidden ${
          isFullscreen ? 'rounded-none border-0' : 'rounded-2xl border border-[#26334D]'
        }`}
      >
        {/* Live Duel / Competition HUD */}
        {!isFullscreen && (
        <div className="w-full min-w-0 px-2.5 sm:px-4 py-2 border-b border-[#26334D] bg-[#162038] flex flex-wrap items-center justify-between gap-2 shrink-0">
          {room.format === 'duel' && me && opponent ? (
            <div className="flex flex-wrap items-center gap-2 sm:gap-4 min-w-0 flex-1">
              <div className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1 rounded-lg bg-[#0C4A6E]/50 border border-[#38BDF8]/50 min-w-0">
                <span className="text-xs font-bold text-[#F8FAFC] truncate max-w-[80px] sm:max-w-[140px]">
                  {me.name}
                </span>
                {renderHearts(me.errors, room.maxErrors)}
                <span className="text-[11px] sm:text-xs font-mono text-[#38BDF8] tabular-nums shrink-0">
                  T{me.boardIdx + 1}·{me.score}p
                </span>
              </div>
              <span className="text-xs font-display font-bold text-[#FBBF24] shrink-0">VS</span>
              <div className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1 rounded-lg bg-[#1E293B] border border-[#334155] min-w-0">
                <span className="text-xs font-bold text-[#E2E8F0] truncate max-w-[80px] sm:max-w-[140px]">
                  {opponent.name}
                </span>
                {renderHearts(opponent.errors, room.maxErrors)}
                <span className="text-[11px] sm:text-xs font-mono text-[#94A3B8] tabular-nums shrink-0">
                  T{opponent.boardIdx + 1}·{opponent.score}p
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto max-w-full min-w-0 flex-1 py-0.5">
              <span className="text-xs font-semibold text-[#34D399] whitespace-nowrap shrink-0">
                {activeSurvivors.length}/{room.players.length} :
              </span>
              {sortedLeaderboard.map((p) => (
                <div
                  key={p.id}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border text-xs whitespace-nowrap shrink-0 ${
                    p.eliminated
                      ? 'bg-[#450A0A]/40 border-[#7F1D1D]/60 text-[#FCA5A5] opacity-75'
                      : p.id === playerId
                        ? 'bg-[#0C4A6E]/60 border-[#38BDF8]/60 text-[#F8FAFC]'
                        : 'bg-[#1E293B] border-[#334155] text-[#CBD5E1]'
                  }`}
                >
                  <span className="font-semibold truncate max-w-[85px] sm:max-w-none">{p.name}</span>
                  {p.eliminated ? (
                    <Skull className="w-3 h-3 text-[#F87171]" />
                  ) : (
                    <>
                      <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                        T{p.boardIdx + 1}
                      </span>
                      {renderHearts(p.errors, room.maxErrors)}
                    </>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            <button
              type="button"
              onClick={toggleCardVoice}
              title={cardVoiceOn ? 'Couper la voix des cartes' : 'Activer la voix des cartes'}
              className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                cardVoiceOn
                  ? 'text-[#34D399] bg-[#064E3B]/50 border-[#10B981]/60'
                  : 'text-[#94A3B8] bg-[#1E293B] border-[#334155]'
              }`}
            >
              {cardVoiceOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden xs:inline sm:inline">
                {cardVoiceOn ? 'Voix' : 'Sans voix'}
              </span>
            </button>
            <button
              type="button"
              onClick={toggleSound}
              title={soundOn ? 'Couper les effets sonores' : 'Activer les effets sonores'}
              className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                soundOn
                  ? 'text-[#38BDF8] bg-[#0C4A6E]/40 border-[#0284C7]/60'
                  : 'text-[#94A3B8] bg-[#1E293B] border-[#334155]'
              }`}
            >
              {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{soundOn ? 'Effets' : 'Muet'}</span>
            </button>
            <button
              type="button"
              onClick={handleLeaveRoom}
              title="Quitter la partie"
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-xs font-medium rounded-lg border border-[#334155] bg-[#1E293B] hover:bg-[#293548] text-[#CBD5E1] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Quitter</span>
            </button>
          </div>
        </div>
        )}

        {/* Play Arena */}
        <div
          className={`relative flex-1 min-h-0 math-stage-grid flex flex-col items-center justify-center overflow-y-auto ${
            isFullscreen ? 'p-2.5 sm:p-5 gap-2' : 'p-4 sm:p-6 gap-3'
          }`}
        >
          {!isFullscreen && (
            <div className="flex flex-wrap items-center justify-center gap-2 shrink-0">
              <span className="text-xs sm:text-sm font-display font-bold text-[#F8FAFC] bg-[#131C31]/90 px-3.5 py-1.5 rounded-xl border border-[#26334D]">
                {currentBoard.title}
              </span>
              <span className="text-xs font-mono tabular-nums text-[#38BDF8] bg-[#131C31]/90 px-3 py-1.5 rounded-xl border border-[#26334D]">
                {localGonePairIds.length + sparklingPairIds.length}/{totalPairs} paires
                {combo >= 2 ? ` · Combo ×${combo}` : ''}
              </span>
            </div>
          )}

          {!isFullscreen && (
          <AnimatePresence>
            {toast && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className={`px-4 py-1.5 rounded-xl border text-xs sm:text-sm font-semibold shrink-0 ${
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
          )}

          {me?.eliminated ? (
            <div className="max-w-lg w-full rounded-2xl bg-[#450A0A]/65 border border-[#EF4444]/60 p-6 text-center space-y-3 my-auto">
              <Skull className="w-10 h-10 text-[#F87171] mx-auto" />
              <h3 className="text-lg font-display font-bold text-[#FECACA]">
                Tu es éliminé(e) ! ({me.errors}/{room.maxErrors} erreurs)
              </h3>
              <p className="text-sm text-[#FCA5A5]">
                Tu as marqué <strong className="text-white">{me.score} points</strong>. Observe la suite de la manche en direct sur la barre du haut en attendant le classement final.
              </p>
            </div>
          ) : (
            <div
              role="grid"
              aria-label="Grille du défi multijoueur"
              className={`grid ${gridColsClass} ${isFullscreen ? 'gap-2 sm:gap-4' : 'gap-3 sm:gap-4'} w-full my-auto`}
            >
              {cards.map((card) => {
                const isGone = localGonePairIds.includes(card.pairId);
                const isSparkling = sparklingPairIds.includes(card.pairId);
                const isSelected = selectedId === card.id;
                const isMismatch = mismatchIds.includes(card.id);

                const plainLength = card.label.replace(/[\{\}\[\]\|]/g, '').length;
                const cardTextClass =
                  plainLength >= 10
                    ? 'text-xs sm:text-sm lg:text-base'
                    : plainLength >= 7
                      ? 'text-sm sm:text-base lg:text-lg'
                      : 'text-base sm:text-xl lg:text-2xl';
                const cardHeightClass = isFullscreen
                  ? cards.length >= 12
                    ? 'h-16 sm:h-24 lg:h-30'
                    : 'h-22 sm:h-28 lg:h-32'
                  : 'h-22 sm:h-26 lg:h-30';

                return (
                  <div key={card.id} className={`relative ${cardHeightClass}`}>
                    <AnimatePresence mode="wait">
                      {!isGone ? (
                        <motion.button
                          key={`mp-${card.id}`}
                          type="button"
                          onClick={() => handleCardClick(card)}
                          initial={{ scale: 0.92, opacity: 0 }}
                          animate={
                            isSparkling
                              ? { scale: [1, 1.07, 1.02, 1.07, 1.02], opacity: 1 }
                              : isMismatch
                                ? { x: [0, -8, 8, -5, 5, 0], scale: 1, opacity: 1 }
                                : isSelected
                                  ? { scale: 1.04, y: -3, opacity: 1 }
                                  : { scale: 1, y: 0, x: 0, opacity: 1 }
                          }
                          exit={{ scale: 0, opacity: 0, transition: { duration: 0.28, ease: 'easeIn' } }}
                          transition={{
                            duration: isSparkling ? 1.8 : isMismatch ? 0.35 : 0.16,
                            repeat: isSparkling ? Infinity : 0,
                            ease: 'easeInOut',
                          }}
                          whileTap={{ scale: 0.96 }}
                          className={`relative overflow-visible w-full h-full px-2 rounded-xl border-2 font-mono ${cardTextClass} font-semibold flex items-center justify-center select-none whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8] ${
                            isSparkling
                              ? 'border-[#34D399] bg-[#064E3B]/80 text-[#ECFDF5] shadow-[0_0_26px_rgba(52,211,153,0.45)] ring-2 ring-[#FBBF24]/60'
                              : isMismatch
                                ? 'border-[#F87171] bg-[#450A0A]/80 text-[#FECACA]'
                                : isSelected
                                  ? 'border-[#38BDF8] bg-[#0C4A6E]/70 text-[#F0F9FF] shadow-[0_0_18px_rgba(56,189,248,0.3)]'
                                  : 'border-[#334155] bg-[#1E293B] text-[#F8FAFC] hover:border-[#38BDF8] hover:bg-[#243247]'
                          }`}
                        >
                          {isSparkling && (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 overflow-hidden rounded-[10px]"
                            >
                              <span className="animate-card-shimmer block w-1/2 h-full bg-gradient-to-r from-transparent via-white/35 to-transparent" />
                            </span>
                          )}

                          <span className="relative z-10">{formatMathLabel(card.label)}</span>

                          {isSparkling &&
                            SPARKLE_STARS.map((star, idx) => (
                              <motion.span
                                key={idx}
                                aria-hidden="true"
                                style={{
                                  top: star.top,
                                  left: star.left,
                                  right: star.right,
                                  bottom: star.bottom,
                                }}
                                initial={{ scale: 0, opacity: 0, rotate: 0 }}
                                animate={{
                                  scale: [0, 1.3, 0.4, 1.2, 0],
                                  opacity: [0, 1, 0.7, 1, 0],
                                  rotate: [0, 90, 180],
                                }}
                                transition={{
                                  duration: 1.0,
                                  delay: star.delay,
                                  repeat: Infinity,
                                  ease: 'easeInOut',
                                }}
                                className="pointer-events-none absolute z-20"
                              >
                                <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                                  <path
                                    d="M8 0L9.8 6.2L16 8L9.8 9.8L8 16L6.2 9.8L0 8L6.2 6.2L8 0Z"
                                    fill={star.color}
                                  />
                                </svg>
                              </motion.span>
                            ))}
                        </motion.button>
                      ) : (
                        <div
                          aria-hidden="true"
                          className="w-full h-full rounded-xl border border-dashed border-[#26334D] bg-[#0B1120]/40"
                        />
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
