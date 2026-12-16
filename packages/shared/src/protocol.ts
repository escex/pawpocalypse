import type { CarveOp, CollapseRun, OutcomeWeaponId, ShotOutcome, ThemeId, WeaponId } from './types';

export const ROOM_NAME = 'pawpocalypse';

export const MSG = {
  // client -> server
  LOBBY_UPDATE: 'lobby:update',
  LOBBY_START: 'lobby:start',
  LOBBY_REMATCH: 'lobby:rematch',
  LOBBY_BACK: 'lobby:back',
  SELECT_CAT: 'game:selectCat',
  AIM: 'game:aim',
  MOVE: 'game:move',
  JUMP: 'game:jump',
  FIRE: 'game:fire',
  SKIP: 'game:skip',
  REQUEST_TERRAIN: 'terrain:request',
  // server -> client
  TOAST: 'toast',
  SHOT: 'shot',
  TERRAIN_SYNC: 'terrainSync',
  TERRAIN_UPDATE: 'terrainUpdate',
  TURN_START: 'turnStart',
  MATCH_START: 'matchStart',
  GAME_OVER: 'gameOver',
  CAT_EVENT: 'catEvent',
  ROUND_ADVANCE: 'roundAdvance',
} as const;

export type ClientMessageName =
  | typeof MSG.LOBBY_UPDATE
  | typeof MSG.LOBBY_START
  | typeof MSG.LOBBY_REMATCH
  | typeof MSG.LOBBY_BACK
  | typeof MSG.SELECT_CAT
  | typeof MSG.AIM
  | typeof MSG.MOVE
  | typeof MSG.JUMP
  | typeof MSG.FIRE
  | typeof MSG.SKIP
  | typeof MSG.REQUEST_TERRAIN;

export type ServerMessageName =
  | typeof MSG.TOAST
  | typeof MSG.SHOT
  | typeof MSG.TERRAIN_SYNC
  | typeof MSG.TERRAIN_UPDATE
  | typeof MSG.TURN_START
  | typeof MSG.MATCH_START
  | typeof MSG.GAME_OVER
  | typeof MSG.CAT_EVENT
  | typeof MSG.ROUND_ADVANCE;

export interface JoinOptions {
  name: string;
  skins?: string[];
  teamName?: string;
  colorIndex?: number;
}

export interface LobbyUpdatePayload {
  name?: string;
  teamName?: string;
  colorIndex?: number;
  skins?: string[];
  ready?: boolean;
  themeChoice?: string;
}

export interface AimPayload {
  angle?: number;
  power?: number;
  weapon?: string;
  targetX?: number;
  targetY?: number;
  fuse?: number;
}

export interface MovePayload {
  left?: boolean;
  right?: boolean;
}

export interface FirePayload {
  angle?: number;
  power?: number;
  targetX?: number;
  targetY?: number;
  fuse?: number;
}

export interface SelectCatPayload {
  catIndex: number;
}

export interface ToastMessage {
  kind: 'error' | 'info';
  message: string;
}

export interface ShotMessage {
  outcome: ShotOutcome;
  shooterId: string;
  catIndex: number;
  weaponId: OutcomeWeaponId | string;
  /** Server simulation delay in ms until the authoritative result is applied. */
  resolveInMs: number;
}

export interface TerrainSyncMessage {
  seed: number;
  theme: ThemeId;
  carves: CarveOp[];
  collapses?: CollapseRun[];
}

export interface TerrainUpdateMessage {
  carves: CarveOp[];
  collapses: CollapseRun[];
}

export interface TurnStartMessage {
  activePlayerId: string;
  activeCatIndex: number;
  wind: number;
  turn: number;
  reason: 'start' | 'shot' | 'timeout' | 'skip' | 'eliminated';
}

export interface MatchStartMessage {
  seed: number;
  theme: ThemeId;
  turn: number;
  activePlayerId: string;
  progressionRound?: number;
}

export interface GameOverMessage {
  winnerId: string;
  winnerName: string;
}

export interface RoundAdvanceMessage {
  round: number;
  unlocked: WeaponId[];
  nextRound: number | null;
}

export interface CatEventMessage {
  kind: 'fall' | 'water' | 'cloud' | 'fire' | 'impact';
  catRef: string;
  amount: number;
  x: number;
  y: number;
  killed: boolean;
}

export interface ServerMessages {
  toast: ToastMessage;
  shot: ShotMessage;
  terrainSync: TerrainSyncMessage;
  terrainUpdate: TerrainUpdateMessage;
  turnStart: TurnStartMessage;
  matchStart: MatchStartMessage;
  gameOver: GameOverMessage;
  catEvent: CatEventMessage;
  roundAdvance: RoundAdvanceMessage;
}
