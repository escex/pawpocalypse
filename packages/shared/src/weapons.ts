import type { WeaponId } from './types';
import { POWER_MAX, POWER_MIN } from './constants';
import { clamp, lerp } from './rng';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  description: string;
  ammo: number; // -1 = infinite
  aimMode: 'angle' | 'target';
  damage: number;
  radius: number;
  carveRadius: number;
  knockback: number;
  speedMin: number;
  speedMax: number;
  gravity: number;
  windFactor: number;
  projectileRadius: number;
  fuse: number; // seconds, -1 = none
  bounces: number;
  restitution: number;
  friction: number;
  maxAge: number;
  // Hairball split behaviour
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
  // Catnip strike behaviour
  strikeCount: number;
  strikeInterval: number;
  strikeSpread: number;
  strikeSpeed: number;
  strikeGravity: number;
  strikeWindFactor: number;
  strikeFuse: number;
  color: string;
  trailColor: string;
  hotkey: string;
}

function weapon(def: Partial<WeaponDef> & Pick<WeaponDef, 'id' | 'name' | 'description' | 'ammo' | 'aimMode' | 'color' | 'hotkey'>): WeaponDef {
  return {
    damage: 0,
    radius: 0,
    carveRadius: 0,
    knockback: 0,
    speedMin: 0,
    speedMax: 0,
    gravity: 0,
    windFactor: 0,
    projectileRadius: 4,
    fuse: -1,
    bounces: 0,
    restitution: 0,
    friction: 1,
    maxAge: 8,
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
    strikeCount: 0,
    strikeInterval: 0,
    strikeSpread: 0,
    strikeSpeed: 0,
    strikeGravity: 0,
    strikeWindFactor: 0,
    strikeFuse: -1,
    trailColor: def.color,
    ...def,
  };
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  zooka: weapon({
    id: 'zooka',
    name: 'Purr-Zooka',
    description: 'Fast rocket with a big blast. Rides the wind, hates walls.',
    ammo: -1,
    aimMode: 'angle',
    damage: 46,
    radius: 66,
    carveRadius: 58,
    knockback: 360,
    speedMin: 300,
    speedMax: 640,
    gravity: 380,
    windFactor: 1,
    projectileRadius: 4,
    maxAge: 8,
    color: '#ff8a3c',
    trailColor: '#ffd23f',
    hotkey: '1',
  }),
  yarn: weapon({
    id: 'yarn',
    name: 'Yarn Bomb',
    description: 'Bouncy ball of yarn with a 2.3 second fuse. Bank it off walls.',
    ammo: -1,
    aimMode: 'angle',
    damage: 40,
    radius: 58,
    carveRadius: 50,
    knockback: 300,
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
    hotkey: '2',
  }),
  hairball: weapon({
    id: 'hairball',
    name: 'Hairball Cluster',
    description: 'One cough, five hairballs. Splits on impact or when it expires.',
    ammo: 2,
    aimMode: 'angle',
    damage: 0,
    radius: 0,
    carveRadius: 0,
    knockback: 0,
    speedMin: 220,
    speedMax: 480,
    gravity: 520,
    windFactor: 0.5,
    projectileRadius: 5,
    fuse: 1.6,
    bounces: 0,
    restitution: 0,
    friction: 1,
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
    color: '#b48a5a',
    trailColor: '#e2c79c',
    hotkey: '3',
  }),
  laser: weapon({
    id: 'laser',
    name: 'Laser Pointer',
    description: 'Pinpoint red beam. No arc, no wind, no mercy. Small crater.',
    ammo: 3,
    aimMode: 'angle',
    damage: 28,
    radius: 32,
    carveRadius: 26,
    knockback: 150,
    speedMin: 1500,
    speedMax: 1500,
    gravity: 0,
    windFactor: 0,
    projectileRadius: 2,
    maxAge: 1.4,
    color: '#ff3d4f',
    trailColor: '#ff99a2',
    hotkey: '4',
  }),
  catnip: weapon({
    id: 'catnip',
    name: 'Catnip Strike',
    description: 'Paint a target anywhere and call down five catnip bombs.',
    ammo: 1,
    aimMode: 'target',
    damage: 30,
    radius: 44,
    carveRadius: 37,
    knockback: 220,
    speedMin: 0,
    speedMax: 0,
    gravity: 280,
    windFactor: 0.15,
    projectileRadius: 4,
    fuse: -1,
    bounces: 0,
    maxAge: 8,
    strikeCount: 5,
    strikeInterval: 0.14,
    strikeSpread: 32,
    strikeSpeed: 290,
    strikeGravity: 280,
    strikeWindFactor: 0.15,
    strikeFuse: -1,
    color: '#7be06a',
    trailColor: '#c8ffb8',
    hotkey: '5',
  }),
};

export const WEAPON_LIST: WeaponDef[] = [WEAPONS.zooka, WEAPONS.yarn, WEAPONS.hairball, WEAPONS.laser, WEAPONS.catnip];
export const WEAPON_IDS: WeaponId[] = WEAPON_LIST.map((w) => w.id);

export const INITIAL_AMMO: number[] = WEAPON_LIST.map((w) => w.ammo);

export function isWeaponId(value: unknown): value is WeaponId {
  return typeof value === 'string' && (WEAPON_IDS as string[]).includes(value);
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
