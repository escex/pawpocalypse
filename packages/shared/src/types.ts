export type ThemeId = 'grassland' | 'desert' | 'snow';

export interface Vec2 {
  x: number;
  y: number;
}

export interface CarveOp {
  x: number;
  y: number;
  r: number;
}

export type WeaponId = 'zooka' | 'yarn' | 'hairball' | 'laser' | 'catnip';

export type ProjectileKind = 'rocket' | 'yarn' | 'hairball' | 'clusterlet' | 'laser' | 'strike';

export interface ProjectileTrack {
  id: number;
  kind: ProjectileKind;
  weaponId: WeaponId;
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
  weaponId: WeaponId;
  kind: ProjectileKind;
}

export interface HitEvent {
  t: number;
  x: number;
  y: number;
  catRef: string;
  amount: number;
  kind: 'explosion' | 'fall' | 'water';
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

export interface ShotOutcome {
  weaponId: WeaponId;
  shooterRef: string;
  durationMs: number;
  carves: CarveOp[];
  projectiles: ProjectileTrack[];
  explosions: ExplosionEvent[];
  hits: HitEvent[];
  catTracks: CatTrack[];
  bounces: BounceEvent[];
  splashes: SplashEvent[];
  splits: SplitEvent[];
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
}

export interface PreviewParams {
  terrain: import('./terrain').TerrainGrid;
  wind: number;
  weaponId: WeaponId;
  originX: number;
  originY: number;
  angleDeg: number;
  power: number;
}
