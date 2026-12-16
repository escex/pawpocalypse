import { WATER_Y } from './constants';
import { clamp, mulberry32, randInt, randRange } from './rng';
import { terrainSurfaceY, type TerrainGrid } from './terrain';
import type { BlastSpec, OutcomeWeaponId, PropKind, SimProp, ThemeId } from './types';

export interface PropDef {
  kind: PropKind;
  name: string;
  hp: number;
  radius: number;
  explosive: boolean;
  /** Damage multiplier vs explosions (rocks are tough). */
  resistance: number;
  damage: number;
  blastRadius: number;
  carveRadius: number;
  knockback: number;
  penetration: number;
  roughness: number;
  weaponId: OutcomeWeaponId;
}

export const PROP_DEFS: Record<PropKind, PropDef> = {
  barrel: {
    kind: 'barrel',
    name: 'Explosive Barrel',
    hp: 26,
    radius: 11,
    explosive: true,
    resistance: 1,
    damage: 36,
    blastRadius: 62,
    carveRadius: 46,
    knockback: 300,
    penetration: 1.0,
    roughness: 0.1,
    weaponId: 'barrel',
  },
  boomcrate: {
    kind: 'boomcrate',
    name: 'Boom Crate',
    hp: 20,
    radius: 11,
    explosive: true,
    resistance: 1,
    damage: 26,
    blastRadius: 48,
    carveRadius: 36,
    knockback: 230,
    penetration: 0.85,
    roughness: 0.08,
    weaponId: 'boomcrate',
  },
  crate: {
    kind: 'crate',
    name: 'Crate',
    hp: 20,
    radius: 10,
    explosive: false,
    resistance: 1,
    damage: 0,
    blastRadius: 0,
    carveRadius: 0,
    knockback: 0,
    penetration: 1,
    roughness: 0,
    weaponId: 'barrel',
  },
  rock: {
    kind: 'rock',
    name: 'Boulder',
    hp: 55,
    radius: 13,
    explosive: false,
    resistance: 0.5,
    damage: 0,
    blastRadius: 0,
    carveRadius: 0,
    knockback: 0,
    penetration: 1,
    roughness: 0,
    weaponId: 'barrel',
  },
};

export interface HazardDef {
  triggerRadius: number;
  damage: number;
  blastRadius: number;
  carveRadius: number;
  knockback: number;
  penetration: number;
  roughness: number;
  weaponId: OutcomeWeaponId;
  cloudRadius: number;
  cloudTurns: number;
  cloudDamage: number;
  fireRadius: number;
  fireTurns: number;
  fireDamage: number;
}

export const HAZARD_DEFS: HazardDef = {
  triggerRadius: 48,
  damage: 42,
  blastRadius: 62,
  carveRadius: 46,
  knockback: 300,
  penetration: 1.0,
  roughness: 0.08,
  weaponId: 'mine',
  cloudRadius: 68,
  cloudTurns: 2,
  cloudDamage: 8,
  fireRadius: 58,
  fireTurns: 3,
  fireDamage: 12,
};

export function mineBlastSpec(x: number, y: number): BlastSpec {
  return {
    x,
    y,
    damage: HAZARD_DEFS.damage,
    radius: HAZARD_DEFS.blastRadius,
    carveRadius: HAZARD_DEFS.carveRadius,
    knockback: HAZARD_DEFS.knockback,
    penetration: HAZARD_DEFS.penetration,
    roughness: HAZARD_DEFS.roughness,
    weaponId: 'mine',
    kind: 'mine',
  };
}

export function propBlastSpec(prop: SimProp): BlastSpec | null {
  const def = PROP_DEFS[prop.kind];
  if (!def.explosive) return null;
  return {
    x: prop.x,
    y: prop.y - 8,
    damage: def.damage,
    radius: def.blastRadius,
    carveRadius: def.carveRadius,
    knockback: def.knockback,
    penetration: def.penetration,
    roughness: def.roughness,
    weaponId: def.weaponId,
    kind: prop.kind === 'boomcrate' ? 'boomcrate' : 'barrel',
  };
}

export function propsCharge(env: ThemeId): PropKind[] {
  switch (env) {
    case 'garden':
      return ['barrel', 'crate', 'boomcrate', 'rock', 'crate', 'rock', 'barrel', 'crate', 'boomcrate', 'rock'];
    case 'junkyard':
      return ['barrel', 'barrel', 'boomcrate', 'crate', 'rock', 'barrel', 'crate', 'rock', 'boomcrate', 'barrel', 'crate', 'boomcrate', 'rock'];
    case 'arctic':
      return ['crate', 'rock', 'boomcrate', 'barrel', 'rock', 'crate', 'rock', 'barrel', 'boomcrate', 'crate'];
    case 'volcano':
      return ['barrel', 'rock', 'barrel', 'boomcrate', 'rock', 'crate', 'barrel', 'boomcrate', 'rock', 'barrel', 'crate'];
    case 'kitchen':
      return ['crate', 'barrel', 'boomcrate', 'crate', 'barrel', 'rock', 'boomcrate', 'crate', 'barrel', 'rock'];
    default:
      return ['barrel', 'crate', 'boomcrate', 'rock'];
  }
}

/**
 * Deterministic prop placement on the designed main surface, avoiding starting clusters.
 * `avoid` is a list of world points (spawn slots) that props must stay clear of.
 */
export function generateProps(terrain: TerrainGrid, seed: number, env: ThemeId, avoid: Array<{ x: number; y: number }> = []): SimProp[] {
  const rng = mulberry32((seed ^ 0x9e3779b1) >>> 0);
  const kinds = propsCharge(env);
  const placed: SimProp[] = [];
  const W = terrain.width;
  const avoidXs = avoid.map((s) => s.x).sort((a, b) => a - b);

  const tooClose = (x: number, minAvoid: number, minProp: number): boolean => {
    for (const ax of avoidXs) if (Math.abs(ax - x) < minAvoid) return false; // continue checking? handled below
    return false;
  };
  void tooClose;

  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i];
    const def = PROP_DEFS[kind];
    let found = false;
    for (let attempt = 0; attempt < 150 && !found; attempt++) {
      const x = Math.round(randRange(rng, 70, W - 70));
      const nearSpawn = avoidXs.some((ax) => Math.abs(ax - x) < 62);
      if (nearSpawn) continue;
      if (placed.some((p) => Math.abs(p.x - x) < 58)) continue;
      const y = terrainSurfaceY(terrain, x);
      if (y < 100 || y > WATER_Y - 36) continue;
      if (terrain.get(x, y) !== 1) continue;
      // avoid spots blocked by overhead bridges/platforms/caves (try a slightly different x)
      if (terrain.get(x, y - 1) === 1 || terrain.get(x, y - 2) === 1) continue;
      placed.push({ id: i + 1, kind, x, y, hp: def.hp, alive: true });
      found = true;
    }
  }
  return placed;
}

export function propRadius(kind: PropKind): number {
  return PROP_DEFS[kind]?.radius ?? 10;
}

export function propCount(env: ThemeId): number {
  return propsCharge(env).length;
}

export function randPropId(prev: number): number {
  void randInt;
  void clamp;
  return prev + 1;
}
