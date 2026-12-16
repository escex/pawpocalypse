import type { ProjectileKind, WeaponId } from './types';
import { POWER_MAX, POWER_MIN } from './constants';
import { clamp, lerp } from './rng';

export type WeaponCategory = 'starter' | 'tactical' | 'advanced' | 'heavy' | 'extreme';

export interface FuseConfig {
  min: number;
  max: number;
  step: number;
  default: number;
}

export interface WeaponDef {
  id: WeaponId;
  name: string;
  shortName: string;
  description: string;
  category: WeaponCategory;
  /** Match round in which this weapon becomes available. */
  unlockRound: number;
  ammo: number; // -1 = infinite
  aimMode: 'angle' | 'target';
  /** Utility weapons do not end the turn (Yarn Grapple). */
  utility?: 'grapple';
  damage: number;
  radius: number;
  carveRadius: number;
  knockback: number;
  /** Crater penetration vs. terrain materials. */
  penetration: number;
  /** Angular crater irregularity 0..0.35. */
  roughness: number;
  speedMin: number;
  speedMax: number;
  gravity: number;
  windFactor: number;
  projectileRadius: number;
  fuse: number; // seconds, -1 = none
  fuseConfig?: FuseConfig;
  bounces: number;
  restitution: number;
  friction: number;
  maxAge: number;
  /** Main projectile kind (default derived from id when omitted). */
  projectileKind?: ProjectileKind;
  // Cluster / shotgun / airstrike
  splitCount: number;
  splitSpeedMin: number;
  splitSpeedMax: number;
  splitGravity: number;
  splitWindFactor: number;
  splitFuse: number;
  splitRadius: number;
  splitCarveRadius: number;
  splitDamage: number;
  splitKnockback: number;
  spreadCount: number;
  spreadAngle: number;
  strikeCount: number;
  strikeInterval: number;
  strikeSpread: number;
  strikeSpeed: number;
  strikeGravity: number;
  strikeWindFactor: number;
  strikeZigzag: boolean;
  // Special behaviours
  rollOnGround: boolean;
  burrowRadius: number;
  burrowLength: number;
  burrowSpeed: number;
  burrowPenetration: number;
  burrowRoughness: number;
  merangOutTime: number;
  merangReturnAccel: number;
  merangMaxHits: number;
  cloudRadius: number;
  cloudTurnsLeft: number;
  cloudDamage: number;
  fireRadius: number;
  fireTurnsLeft: number;
  fireDamage: number;
  vortexRadius: number;
  vortexDuration: number;
  vortexPullAccel: number;
  /** Trigger radius for placed proximity mines. */
  mineTriggerRadius: number;
  color: string;
  trailColor: string;
  hotkey: string;
  effectStyle: string;
}

function weapon(
  def: Partial<WeaponDef> &
    Pick<WeaponDef, 'id' | 'name' | 'shortName' | 'description' | 'category' | 'unlockRound' | 'ammo' | 'aimMode' | 'color' | 'effectStyle'>,
): WeaponDef {
  return {
    hotkey: '',
    utility: undefined,
    damage: 0,
    radius: 0,
    carveRadius: 0,
    knockback: 0,
    penetration: 1,
    roughness: 0,
    speedMin: 0,
    speedMax: 0,
    gravity: 0,
    windFactor: 0,
    projectileRadius: 4,
    fuse: -1,
    fuseConfig: undefined,
    bounces: 0,
    restitution: 0,
    friction: 1,
    maxAge: 8,
    projectileKind: undefined,
    splitCount: 0,
    splitSpeedMin: 0,
    splitSpeedMax: 0,
    splitGravity: 0,
    splitWindFactor: 0,
    splitFuse: 0,
    splitRadius: 0,
    splitCarveRadius: 0,
    splitDamage: 0,
    splitKnockback: 0,
    spreadCount: 0,
    spreadAngle: 0,
    strikeCount: 0,
    strikeInterval: 0,
    strikeSpread: 0,
    strikeSpeed: 0,
    strikeGravity: 0,
    strikeWindFactor: 0,
    strikeZigzag: false,
    rollOnGround: false,
    burrowRadius: 0,
    burrowLength: 0,
    burrowSpeed: 0,
    burrowPenetration: 2,
    burrowRoughness: 0.12,
    merangOutTime: 0.55,
    merangReturnAccel: 980,
    merangMaxHits: 4,
    cloudRadius: 0,
    cloudTurnsLeft: 0,
    cloudDamage: 0,
    fireRadius: 0,
    fireTurnsLeft: 0,
    fireDamage: 0,
    vortexRadius: 0,
    vortexDuration: 0,
    vortexPullAccel: 0,
    mineTriggerRadius: 48,
    trailColor: def.color,
    ...def,
  };
}

/**
 * Weapon roster ordered by unlock round. `unlockRound` on each weapon is the single
 * source of truth for the progression schedule (edit here to retune unlocks).
 */
export const WEAPON_LIST: WeaponDef[] = [
  // ------------------------- ROUND 1 — STARTER ARSENAL -------------------------
  weapon({
    id: 'zooka',
    name: 'Purr-Zooka',
    shortName: 'ZOOKA',
    description: 'Fast reliable rocket with a big blast. Rides the wind, reshapes dirt.',
    category: 'starter',
    unlockRound: 1,
    ammo: -1,
    aimMode: 'angle',
    projectileKind: 'rocket',
    damage: 46,
    radius: 66,
    carveRadius: 58,
    knockback: 360,
    penetration: 1.0,
    roughness: 0.06,
    speedMin: 300,
    speedMax: 640,
    gravity: 380,
    windFactor: 1,
    projectileRadius: 4,
    maxAge: 8,
    color: '#ff8a3c',
    trailColor: '#ffd23f',
    effectStyle: 'rocket',
  }),
  weapon({
    id: 'yarn',
    name: 'Yarn Bomb',
    shortName: 'YARN',
    description: 'Bouncy ball of yarn with a 2.3 s fuse. Bank it off walls and slopes.',
    category: 'starter',
    unlockRound: 1,
    ammo: -1,
    aimMode: 'angle',
    projectileKind: 'yarn',
    damage: 40,
    radius: 58,
    carveRadius: 50,
    knockback: 300,
    penetration: 1.0,
    roughness: 0.05,
    speedMin: 210,
    speedMax: 500,
    gravity: 520,
    windFactor: 0.45,
    projectileRadius: 5,
    fuse: 2.3,
    bounces: 6,
    restitution: 0.46,
    friction: 0.74,
    maxAge: 6,
    color: '#ff7bb0',
    trailColor: '#ffd1e3',
    effectStyle: 'yarn',
  }),
  weapon({
    id: 'laser',
    name: 'Laser Pointer',
    shortName: 'LASER',
    description: 'Pinpoint red beam. No arc, no wind, no mercy. Small crater, precise cut.',
    category: 'starter',
    unlockRound: 1,
    ammo: 3,
    aimMode: 'angle',
    projectileKind: 'laser',
    damage: 28,
    radius: 32,
    carveRadius: 26,
    knockback: 150,
    penetration: 0.85,
    roughness: 0,
    speedMin: 1500,
    speedMax: 1500,
    gravity: 0,
    windFactor: 0,
    projectileRadius: 2,
    maxAge: 1.4,
    color: '#ff3d4f',
    trailColor: '#ff99a2',
    effectStyle: 'laser',
  }),
  weapon({
    id: 'clawshot',
    name: 'Clawshot',
    shortName: 'CLAW',
    description: 'Short-range scatter of five claws. Devastating up close, harmless far away.',
    category: 'starter',
    unlockRound: 1,
    ammo: -1,
    aimMode: 'angle',
    projectileKind: 'pellet',
    damage: 9,
    radius: 15,
    carveRadius: 11,
    knockback: 95,
    penetration: 0.45,
    roughness: 0.1,
    speedMin: 620,
    speedMax: 760,
    gravity: 480,
    windFactor: 0.45,
    projectileRadius: 2.5,
    maxAge: 0.55,
    spreadCount: 5,
    spreadAngle: 16,
    color: '#ffd166',
    trailColor: '#fff2c2',
    effectStyle: 'pellet',
  }),

  // ------------------------- ROUND 2 — TACTICAL WEAPONS -------------------------
  weapon({
    id: 'tunatin',
    name: 'Tuna Tin',
    shortName: 'TUNA',
    description: 'Timed tin that bounces and rolls downhill. Adjust the fuse with R or the fuse chip.',
    category: 'tactical',
    unlockRound: 2,
    ammo: -1,
    aimMode: 'angle',
    projectileKind: 'tunatin',
    damage: 42,
    radius: 60,
    carveRadius: 52,
    knockback: 310,
    penetration: 1.0,
    roughness: 0.05,
    speedMin: 200,
    speedMax: 470,
    gravity: 560,
    windFactor: 0.4,
    projectileRadius: 5,
    fuse: 2.0,
    fuseConfig: { min: 1, max: 4, step: 0.5, default: 2 },
    bounces: 12,
    restitution: 0.34,
    friction: 0.84,
    maxAge: 8,
    rollOnGround: true,
    color: '#5ec8d8',
    trailColor: '#c9f6ff',
    effectStyle: 'fuse',
  }),
  weapon({
    id: 'mine',
    name: 'Scratch Mine',
    shortName: 'MINE',
    description: 'Lobs a proximity mine. Arms on impact, waits for an enemy, and chains with blasts.',
    category: 'tactical',
    unlockRound: 2,
    ammo: 2,
    aimMode: 'angle',
    projectileKind: 'mine',
    damage: 42,
    radius: 60,
    carveRadius: 46,
    knockback: 300,
    penetration: 1.0,
    roughness: 0.08,
    speedMin: 150,
    speedMax: 380,
    gravity: 500,
    windFactor: 0.3,
    projectileRadius: 4,
    maxAge: 5,
    mineTriggerRadius: 48,
    color: '#ff5d73',
    trailColor: '#ffb1bc',
    effectStyle: 'mine',
  }),
  weapon({
    id: 'merang',
    name: 'Paw-Merang',
    shortName: 'MERANG',
    description: 'Flies out, curves back, and slices up to four cats along the way. Catch it!',
    category: 'tactical',
    unlockRound: 2,
    ammo: 3,
    aimMode: 'angle',
    projectileKind: 'merang',
    damage: 26,
    radius: 0,
    carveRadius: 0,
    knockback: 240,
    penetration: 0.3,
    roughness: 0,
    speedMin: 360,
    speedMax: 620,
    gravity: 260,
    windFactor: 0.25,
    projectileRadius: 5,
    maxAge: 3.2,
    merangOutTime: 0.55,
    merangReturnAccel: 980,
    merangMaxHits: 4,
    color: '#e8a44a',
    trailColor: '#ffe0a8',
    effectStyle: 'merang',
  }),

  // ------------------------- ROUND 3 — ADVANCED WEAPONS -------------------------
  weapon({
    id: 'hairball',
    name: 'Hairball Cluster',
    shortName: 'HAIRBALL',
    description: 'One cough, five hairballs. Splits on impact or when its 1.6 s fuse expires.',
    category: 'advanced',
    unlockRound: 3,
    ammo: 2,
    aimMode: 'angle',
    projectileKind: 'hairball',
    speedMin: 220,
    speedMax: 480,
    gravity: 520,
    windFactor: 0.5,
    projectileRadius: 5,
    fuse: 1.6,
    maxAge: 6,
    splitCount: 5,
    splitSpeedMin: 130,
    splitSpeedMax: 270,
    splitGravity: 520,
    splitWindFactor: 0.35,
    splitFuse: 1.8,
    splitRadius: 36,
    splitCarveRadius: 31,
    splitDamage: 20,
    splitKnockback: 190,
    penetration: 0.85,
    roughness: 0.06,
    color: '#b48a5a',
    trailColor: '#e2c79c',
    effectStyle: 'hairball',
  }),
  weapon({
    id: 'drill',
    name: 'Litterbox Drill',
    shortName: 'DRILL',
    description: 'Bores a tunnel straight through terrain, then detonates behind cover.',
    category: 'advanced',
    unlockRound: 3,
    ammo: 2,
    aimMode: 'angle',
    projectileKind: 'drill',
    damage: 44,
    radius: 58,
    carveRadius: 50,
    knockback: 300,
    penetration: 1.25,
    roughness: 0.1,
    speedMin: 300,
    speedMax: 520,
    gravity: 300,
    windFactor: 0.2,
    projectileRadius: 5,
    maxAge: 6,
    burrowRadius: 15,
    burrowLength: 230,
    burrowSpeed: 270,
    burrowPenetration: 2.0,
    burrowRoughness: 0.15,
    color: '#b06a3a',
    trailColor: '#ffc98a',
    effectStyle: 'drill',
  }),
  weapon({
    id: 'grapple',
    name: 'Yarn Grapple',
    shortName: 'GRAPPLE',
    description: 'Fires a yarn line up to 380 px and yanks your cat to the anchor. Does not end your turn.',
    category: 'advanced',
    unlockRound: 3,
    ammo: 2,
    aimMode: 'angle',
    utility: 'grapple',
    color: '#ff9ec7',
    trailColor: '#ffe0ef',
    effectStyle: 'grapple',
  }),
  weapon({
    id: 'cloud',
    name: 'Catnip Cloud',
    shortName: 'CLOUD',
    description: 'Ruptures into a drifting gas cloud that damages cats inside it for two turns.',
    category: 'advanced',
    unlockRound: 3,
    ammo: 2,
    aimMode: 'angle',
    projectileKind: 'cloud',
    speedMin: 240,
    speedMax: 460,
    gravity: 500,
    windFactor: 0.5,
    projectileRadius: 5,
    fuse: 1.5,
    maxAge: 6,
    cloudRadius: 68,
    cloudTurnsLeft: 2,
    cloudDamage: 8,
    color: '#a56bd8',
    trailColor: '#e3c8ff',
    effectStyle: 'cloud',
  }),

  // ------------------------- ROUND 4 — HEAVY WEAPONS -------------------------
  weapon({
    id: 'catnip',
    name: 'Catnip Strike',
    shortName: 'CATNIP',
    description: 'Paint a target and call down five catnip bombs in a tight cluster.',
    category: 'heavy',
    unlockRound: 4,
    ammo: 1,
    aimMode: 'target',
    projectileKind: 'strike',
    damage: 30,
    radius: 44,
    carveRadius: 37,
    knockback: 220,
    penetration: 0.9,
    roughness: 0.07,
    gravity: 280,
    windFactor: 0.15,
    projectileRadius: 4,
    maxAge: 8,
    strikeCount: 5,
    strikeInterval: 0.14,
    strikeSpread: 32,
    strikeSpeed: 290,
    strikeGravity: 280,
    strikeWindFactor: 0.15,
    color: '#7be06a',
    trailColor: '#c8ffb8',
    effectStyle: 'strike',
  }),
  weapon({
    id: 'barrage',
    name: 'Whisker Barrage',
    shortName: 'BARRAGE',
    description: 'Rains eight small whisker bombs in a wide zig-zag pattern. Chaos for groups.',
    category: 'heavy',
    unlockRound: 4,
    ammo: 1,
    aimMode: 'target',
    projectileKind: 'strike',
    damage: 22,
    radius: 32,
    carveRadius: 27,
    knockback: 170,
    penetration: 0.8,
    roughness: 0.09,
    gravity: 250,
    windFactor: 0.3,
    projectileRadius: 3,
    maxAge: 8,
    strikeCount: 8,
    strikeInterval: 0.055,
    strikeSpread: 28,
    strikeSpeed: 330,
    strikeGravity: 250,
    strikeWindFactor: 0.3,
    strikeZigzag: true,
    color: '#5ec8f0',
    trailColor: '#c8f2ff',
    effectStyle: 'strike',
  }),
  weapon({
    id: 'napalm',
    name: 'Napalm Tuna',
    shortName: 'NAPALM',
    description: 'Explodes into sticky burning tuna fire that lingers for three turns and eats wood and ice.',
    category: 'heavy',
    unlockRound: 4,
    ammo: 1,
    aimMode: 'angle',
    projectileKind: 'napalm',
    damage: 34,
    radius: 52,
    carveRadius: 42,
    knockback: 280,
    penetration: 1.0,
    roughness: 0.08,
    speedMin: 260,
    speedMax: 500,
    gravity: 420,
    windFactor: 0.5,
    projectileRadius: 5,
    maxAge: 7,
    fireRadius: 58,
    fireTurnsLeft: 3,
    fireDamage: 12,
    color: '#ff6a2a',
    trailColor: '#ffd08a',
    effectStyle: 'fire',
  }),

  // ------------------------- ROUND 6 — EXTREME DESTRUCTION -------------------------
  weapon({
    id: 'vortex',
    name: 'Vacuum Vortex',
    shortName: 'VORTEX',
    description: 'Implodes for over a second, dragging cats toward its core before a massive blast.',
    category: 'extreme',
    unlockRound: 6,
    ammo: 1,
    aimMode: 'angle',
    projectileKind: 'vortex',
    damage: 58,
    radius: 96,
    carveRadius: 86,
    knockback: 480,
    penetration: 1.25,
    roughness: 0.12,
    speedMin: 220,
    speedMax: 420,
    gravity: 380,
    windFactor: 0.3,
    projectileRadius: 5,
    fuse: 2.0,
    maxAge: 7,
    vortexRadius: 172,
    vortexDuration: 1.3,
    vortexPullAccel: 1150,
    color: '#9b6bff',
    trailColor: '#d8c8ff',
    effectStyle: 'vortex',
  }),
  weapon({
    id: 'cannon',
    name: 'PAW-CALYPSE CANNON',
    shortName: 'CANNON',
    description: 'The end of the world in a can. Colossal crater, colossal knockback, one shot per match.',
    category: 'extreme',
    unlockRound: 6,
    ammo: 1,
    aimMode: 'angle',
    projectileKind: 'cannon',
    damage: 95,
    radius: 150,
    carveRadius: 125,
    knockback: 680,
    penetration: 2.4,
    roughness: 0.16,
    speedMin: 320,
    speedMax: 560,
    gravity: 300,
    windFactor: 0.6,
    projectileRadius: 8,
    maxAge: 9,
    color: '#ff4d8a',
    trailColor: '#ffd23f',
    effectStyle: 'cannon',
  }),
];

const HOTKEY_ORDER = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
WEAPON_LIST.forEach((def, index) => {
  def.hotkey = HOTKEY_ORDER[index] ?? '';
});

export const WEAPONS: Record<WeaponId, WeaponDef> = Object.fromEntries(WEAPON_LIST.map((def) => [def.id, def])) as Record<WeaponId, WeaponDef>;

export const WEAPON_IDS: WeaponId[] = WEAPON_LIST.map((w) => w.id);
export const INITIAL_AMMO: number[] = WEAPON_LIST.map((w) => w.ammo);

/** Unlock rounds in ascending order (derived from weapon definitions). */
export const UNLOCK_ROUNDS: number[] = Array.from(new Set(WEAPON_LIST.map((w) => w.unlockRound))).sort((a, b) => a - b);

export function isWeaponId(value: unknown): value is WeaponId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(WEAPONS, value);
}

export function getWeapon(id: string): WeaponDef {
  return isWeaponId(id) ? WEAPONS[id] : WEAPONS.zooka;
}

export function weaponIndex(id: WeaponId): number {
  return WEAPON_IDS.indexOf(id);
}

export function speedForPower(def: WeaponDef, power: number): number {
  const t = clamp((power - POWER_MIN) / (POWER_MAX - POWER_MIN), 0, 1);
  return lerp(def.speedMin, def.speedMax, t);
}

/** Server + client share this unlock check. */
export function isWeaponUnlocked(id: WeaponId, progressionRound: number): boolean {
  const def = WEAPONS[id];
  if (!def) return false;
  return progressionRound >= def.unlockRound;
}

export function getUnlockedWeaponIds(progressionRound: number): WeaponId[] {
  return WEAPON_LIST.filter((w) => progressionRound >= w.unlockRound).map((w) => w.id);
}

export function getWeaponsUnlockedAtRound(round: number): WeaponId[] {
  return WEAPON_LIST.filter((w) => w.unlockRound === round).map((w) => w.id);
}

export function getNextUnlockRound(progressionRound: number): number | null {
  const next = UNLOCK_ROUNDS.find((r) => r > progressionRound);
  return next ?? null;
}

export function defaultFuseFor(def: WeaponDef): number {
  return def.fuseConfig ? def.fuseConfig.default : def.fuse;
}

export function clampFuseFor(def: WeaponDef, input: unknown): number {
  const cfg = def.fuseConfig;
  if (!cfg) return def.fuse;
  const raw = typeof input === 'number' && Number.isFinite(input) ? input : cfg.default;
  const stepped = Math.round((raw - cfg.min) / cfg.step) * cfg.step + cfg.min;
  return Math.round(clamp(stepped, cfg.min, cfg.max) * 100) / 100;
}
