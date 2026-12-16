import { Client, type Room } from '@colyseus/sdk';
import {
  MSG,
  ROOM_NAME,
  type AimPayload,
  type CatEventMessage,
  type FirePayload,
  type GameOverMessage,
  type JoinOptions,
  type LobbyUpdatePayload,
  type MatchStartMessage,
  type MovePayload,
  type RoomState,
  type RoundAdvanceMessage,
  type ShotMessage,
  type TerrainSyncMessage,
  type TerrainUpdateMessage,
  type ToastMessage,
  type TurnStartMessage,
} from '@pawpocalypse/shared';
import { clearStoredSession, loadStoredSession, saveStoredSession } from './settings';

export type NetStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface NetCallbacks {
  onStatus(status: NetStatus): void;
  onSessionChange(sessionId: string, roomId: string): void;
  onStateChange(state: RoomState): void;
  onToast(msg: ToastMessage): void;
  onShot(msg: ShotMessage): void;
  onTerrainSync(msg: TerrainSyncMessage): void;
  onTerrainUpdate(msg: TerrainUpdateMessage): void;
  onTurnStart(msg: TurnStartMessage): void;
  onMatchStart(msg: MatchStartMessage): void;
  onGameOver(msg: GameOverMessage): void;
  onCatEvent(msg: CatEventMessage): void;
  onRoundAdvance(msg: RoundAdvanceMessage): void;
  onDrop(): void;
  onReconnect(): void;
  onLeave(code: number, reason?: string): void;
}

export function resolveServerUrl(): string {
  const fromEnv = (import.meta.env.VITE_SERVER_URL ?? '').trim();
  if (fromEnv.length > 0) return fromEnv.replace(/\/+$/, '');
  if (import.meta.env.DEV) {
    return `${window.location.protocol}//${window.location.hostname}:2567`;
  }
  return window.location.origin;
}

export class NetClient {
  private client: Client | null = null;
  private room: Room | null = null;
  private callbacks: NetCallbacks;
  readonly endpoint: string;
  private attachToken = 0;

  constructor(endpoint: string, callbacks: NetCallbacks) {
    this.endpoint = endpoint;
    this.callbacks = callbacks;
  }

  get state(): RoomState | null {
    return this.room ? (this.room.state as unknown as RoomState) : null;
  }

  get sessionId(): string {
    return this.room?.sessionId ?? '';
  }

  get roomId(): string {
    return this.room?.roomId ?? '';
  }

  get isConnected(): boolean {
    return this.room !== null;
  }

  private getClient(): Client {
    if (!this.client) this.client = new Client(this.endpoint);
    return this.client;
  }

  async createRoom(options: JoinOptions): Promise<void> {
    this.callbacks.onStatus('connecting');
    const room = await this.getClient().create(ROOM_NAME, options);
    this.attach(room);
  }

  async joinRoom(code: string, options: JoinOptions): Promise<void> {
    this.callbacks.onStatus('connecting');
    const room = await this.getClient().joinById(code.trim().toUpperCase(), options);
    this.attach(room);
  }

  async reconnectStored(): Promise<boolean> {
    const stored = loadStoredSession();
    if (!stored) return false;
    this.callbacks.onStatus('connecting');
    try {
      const room = await this.getClient().reconnect(stored.token);
      this.attach(room);
      return true;
    } catch {
      clearStoredSession();
      this.callbacks.onStatus('idle');
      return false;
    }
  }

  private attach(room: Room): void {
    this.room = room;
    this.attachToken++;
    const token = this.attachToken;
    saveStoredSession({ roomId: room.roomId, token: room.reconnectionToken });
    const anyRoom = room as unknown as {
      onMessage(type: string, cb: (payload: unknown) => void): unknown;
      onStateChange(cb: (state: unknown) => void): unknown;
      onDrop(cb: (code: number, reason?: string) => void): unknown;
      onReconnect(cb: () => void): unknown;
      onLeave(cb: (code: number, reason?: string) => void): unknown;
      onError(cb: (code: number, message?: string) => void): unknown;
    };

    anyRoom.onMessage(MSG.TOAST, (m) => this.callbacks.onToast(m as ToastMessage));
    anyRoom.onMessage(MSG.SHOT, (m) => this.callbacks.onShot(m as ShotMessage));
    anyRoom.onMessage(MSG.TERRAIN_SYNC, (m) => this.callbacks.onTerrainSync(m as TerrainSyncMessage));
    anyRoom.onMessage(MSG.TERRAIN_UPDATE, (m) => this.callbacks.onTerrainUpdate(m as TerrainUpdateMessage));
    anyRoom.onMessage(MSG.TURN_START, (m) => this.callbacks.onTurnStart(m as TurnStartMessage));
    anyRoom.onMessage(MSG.MATCH_START, (m) => this.callbacks.onMatchStart(m as MatchStartMessage));
    anyRoom.onMessage(MSG.GAME_OVER, (m) => this.callbacks.onGameOver(m as GameOverMessage));
    anyRoom.onMessage(MSG.CAT_EVENT, (m) => this.callbacks.onCatEvent(m as CatEventMessage));
    anyRoom.onMessage(MSG.ROUND_ADVANCE, (m) => this.callbacks.onRoundAdvance(m as RoundAdvanceMessage));

    anyRoom.onStateChange((state) => {
      if (token !== this.attachToken) return;
      this.callbacks.onStateChange(state as RoomState);
    });
    anyRoom.onDrop(() => {
      if (token !== this.attachToken) return;
      this.callbacks.onStatus('reconnecting');
      this.callbacks.onDrop();
    });
    anyRoom.onReconnect(() => {
      if (token !== this.attachToken) return;
      saveStoredSession({ roomId: room.roomId, token: room.reconnectionToken });
      this.callbacks.onStatus('connected');
      this.callbacks.onReconnect();
    });
    anyRoom.onLeave((code, reason) => {
      if (token !== this.attachToken) return;
      this.room = null;
      clearStoredSession();
      this.callbacks.onStatus('disconnected');
      this.callbacks.onLeave(code, reason);
    });
    anyRoom.onError((code, message) => {
      console.warn('[pawpocalypse] room error', code, message);
    });

    this.callbacks.onSessionChange(room.sessionId, room.roomId);
    this.callbacks.onStatus('connected');
    this.callbacks.onStateChange(room.state as unknown as RoomState);
  }

  async leave(): Promise<void> {
    const room = this.room;
    this.attachToken++;
    this.room = null;
    clearStoredSession();
    if (room) {
      try {
        await room.leave();
      } catch {
        // already disconnected
      }
    }
    this.callbacks.onStatus('idle');
    this.callbacks.onLeave(4000, 'left');
  }

  requestTerrain(): void {
    this.room?.send(MSG.REQUEST_TERRAIN, {});
  }

  sendLobbyUpdate(payload: LobbyUpdatePayload): void {
    this.room?.send(MSG.LOBBY_UPDATE, payload);
  }

  startMatch(): void {
    this.room?.send(MSG.LOBBY_START, {});
  }

  rematch(): void {
    this.room?.send(MSG.LOBBY_REMATCH, {});
  }

  backToLobby(): void {
    this.room?.send(MSG.LOBBY_BACK, {});
  }

  selectCat(catIndex: number): void {
    this.room?.send(MSG.SELECT_CAT, { catIndex });
  }

  sendAim(payload: AimPayload): void {
    this.room?.send(MSG.AIM, payload);
  }

  sendMove(payload: MovePayload): void {
    this.room?.send(MSG.MOVE, payload);
  }

  sendJump(): void {
    this.room?.send(MSG.JUMP, {});
  }

  sendFire(payload: FirePayload): void {
    this.room?.send(MSG.FIRE, payload);
  }

  sendSkip(): void {
    this.room?.send(MSG.SKIP, {});
  }
}
