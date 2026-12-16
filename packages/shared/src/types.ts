export type ThemeId = 'garden' | 'junkyard' | 'arctic' | 'volcano' | 'kitchen';
export type EnvironmentId = ThemeId;

export interface Vec2 {
  x: number;
  y: number;
}

export interface CarveOp {
  x: number;
  y: number;
  r: number;
  /** Weapon penetration vs. material resistance (default 1). */
  penetration?: number;
  /** 0..0.35 angular crater irregularity (default 0 = perfect circle). */
  roughness?: number;
  /** Simulation / playback time (seconds) when this carve happened. */
  t?: number;
}

/** Horizontal run of removed pixels (inclusive x0..x1 at row y). */
export interface CollapseRun {
  x0: number;
  x1: number;
  y: number;
}

export interface CollapseEvent {
  t: number;
  runs: CollapseRun[];
}

export type MaterialId = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type WeaponId =
  | 'zooka'
  | 'yarn'
  | 'laser'
  | 'clawshot'
  | 'tunatin'
  | 'mine'
  | 'merang'
  | 'hairball'
  | 'drill'
  | 'grapple'
  | 'cloud'
  | 'catnip'
  | 'barrage'
  | 'napalm'
  | 'vortex'
  | 'cannon';

export type OutcomeWeaponId = WeaponId | 'barrel' | 'boomcrate' | 'hazard';

export type ProjectileKind =
  | 'rocket'
  | 'yarn'
  | 'hairball'
  | 'clusterlet'
  | 'laser'
  | 'strike'
  | 'pellet'
  | 'tunatin'
  | 'merang'
  | 'drill'
  | 'cloud'
  | 'napalm'
  | 'vortex'
  | 'cannon'
  | 'mine';

export type PropKind = 'barrel' | 'boomcrate' | 'crate' | 'rock';
export type HazardKind = 'mine' | 'cloud' | 'fire';

export interface ProjectileTrack {
  id: number;
  kind: ProjectileKind;
  weaponId: OutcomeWeaponId;
  /** Simulation time (seconds) at which points[0] was sampled. */
  t0: number;
  /** Simulation time at which the projectile ceased to exist. */
  endT: number;
  /** One point per SIM_DT while alive; final point lands on the impact/split/expiry position. */
  points: Vec2[];
}

export interface ExplosionEvent {
  t: number;
  x: number;
  y: number;
  radius: number;
  carveRadius: number;
  weaponId: OutcomeWeaponId;
  kind: ProjectileKind | 'barrel' | 'boomcrate' | 'mine' | 'hazard';
}

export interface HitEvent {
  t: number;
  x: number;
  y: number;
  catRef: string;
  amount: number;
  kind: 'explosion' | 'fall' | 'water' | 'direct' | 'impact';
  killed: boolean;
}

export interface CatTrack {
  catRef: string;
  t0: number;
  points: Vec2[];
}

export interface CatFinal {
  ref: string;
  x: number;
  y: number;
  hp: number;
  alive: boolean;
  facing: number;
}

export interface BounceEvent {
  t: number;
  x: number;
  y: number;
}

export interface SplashEvent {
  t: number;
  x: number;
  y: number;
}

export interface SplitEvent {
  t: number;
  x: number;
  y: number;
}

export interface PropUpdate {
  id: number;
  hp: number;
  alive: boolean;
}

export interface PropEvent {
  t: number;
  id: number;
  kind: PropKind;
  x: number;
  y: number;
  explosive: boolean;
}

export interface HazardAdd {
  t: number;
  kind: HazardKind;
  x: number;
  y: number;
  radius: number;
  ownerId: string;
  colorIndex: number;
  turnsLeft: number;
  damage: number;
}

export interface RagdollEvent {
  t: number;
  catRef: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  seed: number;
}

export interface VortexEvent {
  tStart: number;
  tEnd: number;
  x: number;
  y: number;
  radius: number;
}

export interface ShotOutcome {
  weaponId: OutcomeWeaponId;
  shooterRef: string;
  durationMs: number;
  carves: CarveOp[];
  collapses: CollapseEvent[];
  projectiles: ProjectileTrack[];
  explosions: ExplosionEvent[];
  hits: HitEvent[];
  catTracks: CatTrack[];
  bounces: BounceEvent[];
  splashes: SplashEvent[];
  splits: SplitEvent[];
  propEvents: PropEvent[];
  propUpdates: PropUpdate[];
  hazardAdds: HazardAdd[];
  hazardRemoves: number[];
  ragdolls: RagdollEvent[];
  vortexes: VortexEvent[];
  finalCats: CatFinal[];
}

export interface SimCat {
  ref: string;
  playerId: string;
  playerOrder: number;
  catIndex: number;
  x: number;
  y: number;
  hp: number;
  alive: boolean;
  facing: number;
  vx: number;
  vy: number;
  grounded: boolean;
  fallStartY: number;
}

export interface SimProp {
  id: number;
  kind: PropKind;
  x: number;
  y: number;
  hp: number;
  alive: boolean;
}

export interface SimMine {
  id: number;
  x: number;
  y: number;
  ownerId: string;
}

export interface BlastSpec {
  x: number;
  y: number;
  damage: number;
  radius: number;
  carveRadius: number;
  knockback: number;
  penetration: number;
  roughness: number;
  weaponId: OutcomeWeaponId;
  kind: ExplosionEvent['kind'];
  /** Optional extra hazard spawned at the explosion point (Napalm Tuna). */
  spawnFire?: boolean;
}

export interface ShotParams {
  terrain: import('./terrain').TerrainGrid;
  cats: SimCat[];
  wind: number;
  shooterRef: string;
  weaponId: WeaponId;
  power: number;
  angleDeg: number;
  targetX: number;
  targetY: number;
  rngSeed: number;
  props?: SimProp[];
  mines?: SimMine[];
  fuse?: number;
  shooterColorIndex?: number;
}

export interface WorldBlastParams {
  terrain: import('./terrain').TerrainGrid;
  cats: SimCat[];
  wind: number;
  props?: SimProp[];
  mines?: SimMine[];
  blast: BlastSpec;
  rngSeed: number;
}

export interface PreviewParams {
  terrain: import('./terrain').TerrainGrid;
  wind: number;
  weaponId: WeaponId;
  originX: number;
  originY: number;
  angleDeg: number;
  power: number;
  fuse?: number;
}

export interface GrappleResult {
  hit: boolean;
  x: number;
  y: number;
  dist: number;
}

export type CatEventKind = 'fall' | 'water' | 'cloud' | 'fire' | 'impact';
