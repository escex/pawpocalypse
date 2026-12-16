import { CAT_MAX_SPEED } from './constants';
import type { TerrainGrid } from './terrain';
import type { BlastSpec, OutcomeWeaponId } from './types';

export interface ImpulseProfile {
  /** Multiplier applied to the weapon's base knockback when producing physical impulse. */
  mult: number;
  /** Extra upward lift multiplier (vertical knockback identity). */
  lift: number;
}

/**
 * Per-weapon impulse identities. Tuned so explosions are noticeably stronger than V2 without
 * flattening everything into one multiplier: heavy ordnance launches cats across the map, small
 * clusters stay nimble, rockets/barrels are punchy, and the vortex/cannon are catastrophic.
 */
export const IMPULSE_PROFILES: Record<string, ImpulseProfile> = {
  zooka: { mult: 1.65, lift: 1.1 },
  yarn: { mult: 1.45, lift: 1.02 },
  laser: { mult: 1.25, lift: 0.9 },
  clawshot: { mult: 1.2, lift: 0.85 },
  tunatin: { mult: 1.55, lift: 1.05 },
  mine: { mult: 1.7, lift: 1.12 },
  merang: { mult: 1.4, lift: 1.0 },
  hairball: { mult: 1.45, lift: 1.02 },
  drill: { mult: 1.6, lift: 1.05 },
  grapple: { mult: 1, lift: 1 },
  cloud: { mult: 1.3, lift: 1.0 },
  catnip: { mult: 1.55, lift: 1.12 },
  barrage: { mult: 1.45, lift: 1.1 },
  napalm: { mult: 1.5, lift: 1.05 },
  vortex: { mult: 1.95, lift: 1.2 },
  cannon: { mult: 2.2, lift: 1.25 },
  barrel: { mult: 1.75, lift: 1.15 },
  boomcrate: { mult: 1.6, lift: 1.1 },
  hazard: { mult: 1.45, lift: 1.05 },
};

const DEFAULT_PROFILE: ImpulseProfile = { mult: 1.5, lift: 1.05 };

export function getImpulseProfile(weaponId: OutcomeWeaponId | string): ImpulseProfile {
  return (IMPULSE_PROFILES as Record<string, ImpulseProfile>)[weaponId] ?? DEFAULT_PROFILE;
}

/** Knockback is more concentrated near the blast centre than damage (damage uses 0.6 falloff). */
export function blastImpulseFalloff(dist: number, effectiveRadius: number): number {
  if (effectiveRadius <= 0) return 0;
  const linear = 1 - 0.64 * (dist / effectiveRadius);
  return Math.max(0.3, Math.min(1, linear));
}

export function clampCatVelocity(vx: number, vy: number, maxSpeed = CAT_MAX_SPEED): { vx: number; vy: number } {
  const speed = Math.hypot(vx, vy);
  if (speed <= maxSpeed || speed <= 0.0001) return { vx, vy };
  const k = maxSpeed / speed;
  return { vx: vx * k, vy: vy * k };
}

/** True when a solid terrain sample lies between the blast centre and the target cat. */
export function blastObstructed(terrain: TerrainGrid, x0: number, y0: number, x1: number, y1: number): boolean {
  for (const f of [0.3, 0.5, 0.7]) {
    const x = x0 + (x1 - x0) * f;
    const y = y0 + (y1 - y0) * f;
    if (terrain.isSolid(x, y)) return true;
  }
  return false;
}

export interface BlastImpulseParams {
  spec: BlastSpec;
  catX: number;
  catY: number;
  terrain?: TerrainGrid;
  /** Deterministic fallback direction when the cat is exactly at the blast centre. */
  fallbackDir?: { x: number; y: number };
}

export interface ImpulseResult {
  x: number;
  y: number;
  obstructed: boolean;
}

/**
 * Computes the physical impulse (world px/s velocity delta) applied to a cat by an explosion.
 * Damage is calculated separately in the simulation; this only governs motion.
 */
export function computeBlastImpulse(params: BlastImpulseParams): ImpulseResult {
  const { spec, catX, catY, terrain } = params;
  const effectiveRadius = spec.radius + 5;
  if (effectiveRadius <= 0 || spec.knockback <= 0) return { x: 0, y: 0, obstructed: false };
  const dx = catX - spec.x;
  const dy = catY - spec.y;
  const dist = Math.hypot(dx, dy);
  if (dist > effectiveRadius) return { x: 0, y: 0, obstructed: false };
  let nx: number;
  let ny: number;
  if (dist > 0.001) {
    nx = dx / dist;
    ny = dy / dist;
  } else if (params.fallbackDir) {
    const len = Math.hypot(params.fallbackDir.x, params.fallbackDir.y) || 1;
    nx = params.fallbackDir.x / len;
    ny = params.fallbackDir.y / len;
  } else {
    nx = 0;
    ny = -1;
  }
  const profile = getImpulseProfile(spec.weaponId);
  const falloff = blastImpulseFalloff(dist, effectiveRadius);
  const obstructed = terrain ? blastObstructed(terrain, spec.x, spec.y, catX, catY) : false;
  const obstruction = obstructed ? 0.55 : 1;
  const strength = spec.knockback * profile.mult * falloff * obstruction;
  const radial = strength * 1.0;
  const lift = strength * 0.42 * profile.lift;
  return {
    x: nx * radial,
    y: ny * radial - lift,
    obstructed,
  };
}

/** Physical impulse for a direct projectile hit (radial hit normal + strong upward pop). */
export function computeDirectImpulse(
  knockback: number,
  nx: number,
  ny: number,
  weaponId: OutcomeWeaponId | string,
): ImpulseResult {
  if (knockback <= 0) return { x: 0, y: 0, obstructed: false };
  const profile = getImpulseProfile(weaponId);
  const strength = knockback * profile.mult * 0.9;
  return {
    x: nx * strength * 0.85,
    y: ny * strength * 0.85 - strength * 0.24 * profile.lift,
    obstructed: false,
  };
}
