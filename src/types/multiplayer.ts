export type ChallengeFormat = 'duel' | 'competition';
export type RoomPhase = 'lobby' | 'playing' | 'finished';

export interface PlayerState {
  id: string;
  name: string;
  connected: boolean;
  boardIdx: number;
  matchedPairIds: string[];
  errors: number;
  score: number;
  eliminated: boolean;
  eliminatedAt: number | null;
  finishedAll: boolean;
  finishedAt: number | null;
}

export interface OpenChallengeRoomSummary {
  code: string;
  format: ChallengeFormat;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  maxErrors: number;
  startBoardIdx: number;
  createdAt: number;
}

export interface RoomState {
  code: string;
  format: ChallengeFormat;
  isOpen: boolean;
  hostId: string;
  phase: RoomPhase;
  maxErrors: number;
  startBoardIdx: number;
  startedAt: number | null;
  winnerId: string | null;
  winReason: string | null;
  players: PlayerState[];
}

export type ServerMessage =
  | { type: 'room:open_list'; rooms: OpenChallengeRoomSummary[] }
  | { type: 'room:joined'; roomCode: string; playerId: string }
  | { type: 'room:state'; room: RoomState }
  | { type: 'room:toast'; message: string; tone?: 'info' | 'danger' | 'success' }
  | { type: 'room:error'; message: string }
  | {
      type: 'room:guess_result';
      ok: boolean;
      pairId?: string;
      firstCardId: string;
      secondCardId: string;
      errors: number;
      maxErrors: number;
    };
