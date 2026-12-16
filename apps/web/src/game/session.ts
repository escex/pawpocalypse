import type { RoomState, TerrainGrid, WeaponId } from '@pawpocalypse/shared';
import type { SoundManager } from '../audio';

export interface AimPreviewData {
  weaponId: WeaponId;
  angleDeg: number;
  power: number;
  targetX: number;
  targetY: number;
  wind: number;
  fuse?: number;
}

export interface GameSession {
  getState(): RoomState | null;
  getTerrain(): TerrainGrid | null;
  getLocalSessionId(): string;
  getPreview(): AimPreviewData | null;
  onPointerMove(worldX: number, worldY: number): void;
  onWheel(deltaY: number): void;
  sound: SoundManager;
  isShakeEnabled(): boolean;
}

let activeSession: GameSession | null = null;

export function setBattleSession(session: GameSession | null): void {
  activeSession = session;
}

export function getBattleSession(): GameSession | null {
  return activeSession;
}
