import { CAT_MAX_HP, POWER_MAX, POWER_MIN, TEAM_COLORS, WORLD_HEIGHT, WORLD_WIDTH } from './constants';
import { CAT_SKIN_IDS, defaultLoadout, isCatSkinId } from './cats';
import { clamp } from './rng';
import { isThemeId } from './themes';
import { getWeapon, isWeaponId, clampFuseFor } from './weapons';
import type { WeaponId } from './types';

export interface AliveCatLike {
  alive: boolean;
  hp: number;
}

export interface PlayerLike {
  id: string;
  isHost?: boolean;
  connected?: boolean;
  ready?: boolean;
  cats: ArrayLike<AliveCatLike>;
}

export function sanitizeName(input: unknown, fallback: string, maxLen = 16): string {
  if (typeof input !== 'string') return fallback;
  const cleaned = input
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function sanitizeTeamName(input: unknown, fallback: string): string {
  return sanitizeName(input, fallback, 18);
}

export function sanitizeSkins(input: unknown): string[] {
  const base = defaultLoadout();
  if (!Array.isArray(input)) return base;
  const out: string[] = [];
  for (let i = 0; i < 3; i++) {
    const value = input[i];
    out.push(isCatSkinId(value) ? value : base[i]);
  }
  return out;
}

export function sanitizeColorIndex(input: unknown, fallback = 0): number {
  const n = typeof input === 'number' && Number.isFinite(input) ? Math.floor(input) : fallback;
  return clamp(n, 0, TEAM_COLORS.length - 1);
}

export function sanitizeThemeChoice(input: unknown): string {
  if (input === 'random') return 'random';
  if (isThemeId(input)) return input;
  // Legacy V1 theme names map onto V2 environments.
  if (input === 'grassland') return 'garden';
  if (input === 'desert') return 'junkyard';
  if (input === 'snow') return 'arctic';
  return 'random';
}

export function sanitizeFuse(input: unknown, fallback: number, weaponId?: string): number {
  const fallbackWeapon: WeaponId = weaponId && isWeaponId(weaponId) ? weaponId : 'tunatin';
  const def = getWeapon(fallbackWeapon);
  const raw = typeof input === 'number' && Number.isFinite(input) ? input : fallback;
  return clampFuseFor(def, raw);
}

export function sanitizeAngle(input: unknown, fallback: number): number {
  if (typeof input !== 'number' || !Number.isFinite(input)) return fallback;
  let a = input % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return Math.round(a * 10) / 10;
}

export function sanitizePower(input: unknown, fallback: number): number {
  if (typeof input !== 'number' || !Number.isFinite(input)) return fallback;
  return Math.round(clamp(input, POWER_MIN, POWER_MAX));
}

export function sanitizeTargetX(input: unknown, fallback: number): number {
  if (typeof input !== 'number' || !Number.isFinite(input)) return fallback;
  return Math.round(clamp(input, 10, WORLD_WIDTH - 10));
}

export function sanitizeTargetY(input: unknown, fallback: number): number {
  if (typeof input !== 'number' || !Number.isFinite(input)) return fallback;
  return Math.round(clamp(input, 0, WORLD_HEIGHT));
}

export function aliveCats(player: PlayerLike): number[] {
  const out: number[] = [];
  for (let i = 0; i < player.cats.length; i++) {
    const c = player.cats[i];
    if (c.alive && c.hp > 0) out.push(i);
  }
  return out;
}

export function hasAliveCats(player: PlayerLike): boolean {
  return aliveCats(player).length > 0;
}

export function firstAliveCat(player: PlayerLike, preferred = 0): number {
  const alive = aliveCats(player);
  if (alive.length === 0) return -1;
  return alive.includes(preferred) ? preferred : alive[0];
}

/**
 * Picks the next player in turn order who still has at least one living cat.
 * The current player is only returned when nobody else is alive.
 */
export function nextAlivePlayerId<T extends PlayerLike>(turnOrder: string[], playerMap: Map<string, T>, currentId: string, includeCurrent = false): string {
  const n = turnOrder.length;
  if (n === 0) return '';
  const currentIndex = turnOrder.indexOf(currentId);
  const start = currentIndex >= 0 ? currentIndex + 1 : 0;
  for (let step = 0; step < n; step++) {
    const id = turnOrder[(start + step) % n];
    if (!includeCurrent && id === currentId) continue;
    const p = playerMap.get(id);
    if (p && hasAliveCats(p)) return id;
  }
  const cur = playerMap.get(currentId);
  if (cur && hasAliveCats(cur)) return currentId;
  for (const id of turnOrder) {
    const p = playerMap.get(id);
    if (p && hasAliveCats(p)) return id;
  }
  return '';
}

export interface WinnerResult {
  over: boolean;
  winnerId: string;
}

/** Game is over when at most one team still has living cats. winnerId '' means a draw. */
export function checkWinner<T extends PlayerLike>(players: Iterable<T>): WinnerResult {
  const aliveTeams: T[] = [];
  for (const p of players) {
    if (hasAliveCats(p)) aliveTeams.push(p);
  }
  if (aliveTeams.length === 0) return { over: true, winnerId: '' };
  if (aliveTeams.length === 1) return { over: true, winnerId: aliveTeams[0].id };
  return { over: false, winnerId: '' };
}

export function assignHost<T extends PlayerLike & { isHost?: boolean }>(players: Iterable<T>, preferredHostId: string): string {
  const list = Array.from(players);
  if (list.length === 0) return '';
  const existing = list.find((p) => p.id === preferredHostId);
  const chosen = existing ?? list[0];
  for (const p of list) p.isHost = p === chosen;
  return chosen.id;
}

export function makeDefaultCatHp(): number {
  return CAT_MAX_HP;
}
