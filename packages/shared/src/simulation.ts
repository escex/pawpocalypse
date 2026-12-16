import {
  CAT_HEIGHT,
  GRAPPLE_RANGE,
  HAZARD_TICK_SECONDS,
  MAX_CHAIN_BLASTS,
  POWER_MAX,
  POWER_MIN,
  SIM_DT,
  SIM_MAX_SECONDS,
  WATER_Y,
  WIND_ACCEL_PER_UNIT,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants';
import { carveCircle, collapseUnsupported, type TerrainGrid } from './terrain';
import { clamp, mulberry32, randRange, type Rng } from './rng';
import { getMuzzle, stepCatPhysics } from './physics';
import { clampCatVelocity, computeBlastImpulse, computeDirectImpulse } from './impulse';
import { PROP_DEFS, HAZARD_DEFS, mineBlastSpec, propBlastSpec } from './props';
import { clampFuseFor, getWeapon, isWeaponId, speedForPower, WEAPONS, type WeaponDef } from './weapons';
import type {
  BlastSpec,
  BounceEvent,
  CarveOp,
  CatFinal,
  CatTrack,
  CollapseEvent,
  ExplosionEvent,
  GrappleResult,
  HazardAdd,
  HitEvent,
  OutcomeWeaponId,
  PreviewParams,
  ProjectileKind,
  ProjectileTrack,
  PropEvent,
  PropUpdate,
  RagdollEvent,
  ShotOutcome,
  ShotParams,
  SimCat,
  SimMine,
  SimProp,
  SplashEvent,
  SplitEvent,
  Vec2,
  VortexEvent,
  WeaponId,
  WorldBlastParams,
} from './types';

interface SimProjectile {
  id: number;
  kind: ProjectileKind;
  weaponId: OutcomeWeaponId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  t0: number;
  fuse: number;
  gravity: number;
  windFactor: number;
  radius: number;
  damage: number;
  blastRadius: number;
  carveRadius: number;
  knockback: number;
  penetration: number;
  roughness: number;
  bouncesLeft: number;
  restitution: number;
  friction: number;
  maxAge: number;
  path: Vec2[];
  dead: boolean;
  endT: number;
  // Special behaviours
  ownerRef: string;
  hitCats: Set<string>;
  maxHits: number;
  outTime: number;
  returnAccel: number;
  rolling: boolean;
  burrowing: boolean;
  burrowLeft: number;
  burrowDirX: number;
  burrowDirY: number;
  burrowRadius: number;
  burrowSpeed: number;
  burrowPen: number;
  burrowRough: number;
  spawnFire: boolean;
  cloudRadius: number;
  cloudTurns: number;
  cloudDamage: number;
  vortexRadius: number;
  vortexDuration: number;
  vortexPull: number;
  terrainBounces: number;
}

interface PendingSpawn {
  due: number;
  proj: SimProjectile;
}

interface DelayedBlast {
  due: number;
  spec: BlastSpec;
}

interface ActiveVortex {
  tStart: number;
  tEnd: number;
  x: number;
  y: number;
  radius: number;
  pullAccel: number;
}

interface SimContext {
  terrain: TerrainGrid;
  cats: SimCat[];
  wind: number;
  rng: Rng;
  shooterPlayerId: string;
  shooterRef: string;
  shooterColorIndex: number;
  props: SimProp[];
  mines: Map<number, SimMine>;
  isWorldBlast: boolean;
}

interface SimState {
  carves: CarveOp[];
  collapses: CollapseEvent[];
  explosions: ExplosionEvent[];
  hits: HitEvent[];
  bounces: BounceEvent[];
  splashes: SplashEvent[];
  splits: SplitEvent[];
  propEvents: PropEvent[];
  hazardAdds: HazardAdd[];
  hazardRemoves: number[];
  ragdolls: RagdollEvent[];
  vortexes: VortexEvent[];
  catTracks: CatTrack[];
  trackList: ProjectileTrack[];
  active: SimProjectile[];
  lateSpawn: SimProjectile[];
  pending: PendingSpawn[];
  delayedBlasts: DelayedBlast[];
  activeVortexes: ActiveVortex[];
  openCatTracks: Map<string, CatTrack>;
  prevStepPos: Map<string, Vec2>;
  chainCount: number;
  terrainChanged: boolean;
  nextId: number;
}

function terrainNormal(terrain: TerrainGrid, x: number, y: number): Vec2 {
  const eps = 2;
  const gx = (terrain.get(Math.floor(x + eps), Math.floor(y)) === 1 ? 1 : 0) - (terrain.get(Math.floor(x - eps), Math.floor(y)) === 1 ? 1 : 0);
  const gy = (terrain.get(Math.floor(x), Math.floor(y + eps)) === 1 ? 1 : 0) - (terrain.get(Math.floor(x), Math.floor(y - eps)) === 1 ? 1 : 0);
  const len = Math.hypot(gx, gy);
  if (len < 0.001) return { x: 0, y: -1 };
  return { x: -gx / len, y: -gy / len };
}

function reflectVelocity(vx: number, vy: number, n: Vec2, restitution: number, friction: number): Vec2 {
  const vn = vx * n.x + vy * n.y;
  if (vn >= 0) return { x: vx, y: vy };
  const normalV = -vn * restitution;
  const tvx = vx - vn * n.x;
  const tvy = vy - vn * n.y;
  return {
    x: tvx * friction + n.x * normalV,
    y: tvy * friction + n.y * normalV,
  };
}

export function normalizeAngle(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return a;
}

/** Deterministic wind roll for a turn. */
export function rollWind(rng: Rng): number {
  const raw = (rng() * 2 - 1) * 10;
  return clamp(Math.round(raw), -10, 10);
}

function makeCtx(
  terrain: TerrainGrid,
  cats: SimCat[],
  wind: number,
  rngSeed: number,
  shooterRef: string,
  props: SimProp[],
  mines: SimMine[],
  shooterColorIndex: number,
): SimContext {
  const shooterPlayerId = shooterRef.includes('#') ? shooterRef.slice(0, shooterRef.lastIndexOf('#')) : shooterRef;
  const mineMap = new Map<number, SimMine>();
  for (const m of mines) mineMap.set(m.id, { ...m });
  return {
    terrain,
    cats,
    wind,
    rng: mulberry32((rngSeed >>> 0) || 1),
    shooterPlayerId,
    shooterRef,
    shooterColorIndex,
    props,
    mines: mineMap,
    isWorldBlast: false,
  };
}

function makeState(ctx: SimContext): SimState {
  const prevStepPos = new Map<string, Vec2>();
  for (const c of ctx.cats) prevStepPos.set(c.ref, { x: c.x, y: c.y });
  return {
    carves: [],
    collapses: [],
    explosions: [],
    hits: [],
    bounces: [],
    splashes: [],
    splits: [],
    propEvents: [],
    hazardAdds: [],
    hazardRemoves: [],
    ragdolls: [],
    vortexes: [],
    catTracks: [],
    trackList: [],
    active: [],
    lateSpawn: [],
    pending: [],
    delayedBlasts: [],
    activeVortexes: [],
    openCatTracks: new Map(),
    prevStepPos,
    chainCount: 0,
    terrainChanged: false,
    nextId: 1,
  };
}

function makeProjectile(s: SimState, partial: Partial<SimProjectile> & Pick<SimProjectile, 'kind' | 'weaponId' | 'x' | 'y' | 'vx' | 'vy'>): SimProjectile {
  return {
    id: s.nextId++,
    age: 0,
    t0: 0,
    fuse: -1,
    gravity: 0,
    windFactor: 0,
    radius: 4,
    damage: 0,
    blastRadius: 0,
    carveRadius: 0,
    knockback: 0,
    penetration: 1,
    roughness: 0,
    bouncesLeft: 0,
    restitution: 0,
    friction: 1,
    maxAge: 8,
    path: [],
    dead: false,
    endT: 0,
    ownerRef: '',
    hitCats: new Set<string>(),
    maxHits: 0,
    outTime: 0,
    returnAccel: 0,
    rolling: false,
    burrowing: false,
    burrowLeft: 0,
    burrowDirX: 0,
    burrowDirY: 0,
    burrowRadius: 0,
    burrowSpeed: 0,
    burrowPen: 2,
    burrowRough: 0.12,
    spawnFire: false,
    cloudRadius: 0,
    cloudTurns: 0,
    cloudDamage: 0,
    vortexRadius: 0,
    vortexDuration: 0,
    vortexPull: 0,
    terrainBounces: 0,
    ...partial,
  };
}

function finishProjectile(p: SimProjectile, t: number): void {
  p.dead = true;
  p.endT = t;
}

/**
 * Core deterministic simulation shared by shots and world-triggered blasts.
 * Returns the outcome plus the final simulation state (for duration).
 */
function runCore(ctx: SimContext, s: SimState, initial: { main?: SimProjectile | null; pending?: PendingSpawn[]; blasts?: DelayedBlast[] }): SimOutcomeCore {
  const { terrain, cats, wind, rng } = ctx;
  const addCatTrack = (catRef: string, t: number, x: number, y: number): void => {
    const prev = s.prevStepPos.get(catRef);
    if (!prev) return;
    const moved = Math.abs(x - prev.x) > 0.05 || Math.abs(y - prev.y) > 0.05;
    let open = s.openCatTracks.get(catRef);
    if (moved) {
      if (!open) {
        open = { catRef, t0: Math.max(0, t - SIM_DT), points: [{ x: prev.x, y: prev.y }] };
        s.openCatTracks.set(catRef, open);
        s.catTracks.push(open);
      }
      open.points.push({ x, y });
    } else if (open) {
      s.openCatTracks.delete(catRef);
    }
    s.prevStepPos.set(catRef, { x, y });
  };

  const triggerMine = (mine: SimMine, t: number, delay: number): void => {
    if (!ctx.mines.has(mine.id)) return;
    ctx.mines.delete(mine.id);
    s.hazardRemoves.push(mine.id);
    s.delayedBlasts.push({ due: t + delay, spec: mineBlastSpec(mine.x, mine.y) });
  };

  const triggerExplosion = (spec: BlastSpec, t: number): void => {
    if (spec.carveRadius > 0) {
      const op = carveCircle(terrain, spec.x, spec.y, spec.carveRadius, spec.penetration, spec.roughness);
      op.t = t;
      s.carves.push(op);
      s.terrainChanged = true;
    }
    s.explosions.push({
      t,
      x: spec.x,
      y: spec.y,
      radius: spec.radius,
      carveRadius: spec.carveRadius,
      weaponId: spec.weaponId,
      kind: spec.kind,
    });
    if (spec.spawnFire) {
      s.hazardAdds.push({
        t,
        kind: 'fire',
        x: spec.x,
        y: spec.y,
        radius: WEAPONS.napalm.fireRadius,
        ownerId: ctx.shooterPlayerId,
        colorIndex: ctx.shooterColorIndex,
        turnsLeft: WEAPONS.napalm.fireTurnsLeft,
        damage: WEAPONS.napalm.fireDamage,
      });
    }
    const effectiveRadius = spec.radius + 5;
    for (const cat of cats) {
      if (!cat.alive) continue;
      const cx = cat.x;
      const cy = cat.y - CAT_HEIGHT / 2;
      const dx = cx - spec.x;
      const dy = cy - spec.y;
      const dist = Math.hypot(dx, dy);
      if (dist > effectiveRadius) continue;
      const falloff = clamp(1 - 0.6 * (dist / effectiveRadius), 0.4, 1);
      const dmg = Math.max(1, Math.round(spec.damage * falloff));
      cat.hp = Math.max(0, cat.hp - dmg);
      const killed = cat.hp <= 0;
      if (killed) cat.alive = false;
      let fallbackDir: { x: number; y: number } | undefined;
      if (dist <= 0.001) {
        const a = rng() * Math.PI * 2;
        fallbackDir = { x: Math.cos(a), y: Math.sin(a) };
      }
      const impulse = computeBlastImpulse({ spec, catX: cx, catY: cy, terrain, fallbackDir });
      cat.vx += impulse.x;
      cat.vy += impulse.y;
      const capped = clampCatVelocity(cat.vx, cat.vy);
      cat.vx = capped.vx;
      cat.vy = capped.vy;
      cat.grounded = false;
      cat.fallStartY = Math.min(cat.fallStartY, cat.y);
      s.hits.push({ t, x: cx, y: cy, catRef: cat.ref, amount: dmg, kind: 'explosion', killed });
      if (killed) {
        s.ragdolls.push({
          t,
          catRef: cat.ref,
          x: cx,
          y: cy,
          vx: cat.vx,
          vy: cat.vy,
          spin: (rng() * 2 - 1) * 9,
          seed: Math.floor(rng() * 0x7fffffff) | 0,
        });
      }
    }
    // Props
    for (const prop of ctx.props) {
      if (!prop.alive) continue;
      const def = PROP_DEFS[prop.kind];
      const px = prop.x;
      const py = prop.y - 8;
      const dist = Math.hypot(px - spec.x, py - spec.y);
      if (dist > effectiveRadius + def.radius * 0.5) continue;
      const falloff = clamp(1 - 0.6 * (dist / (effectiveRadius + def.radius * 0.5)), 0.4, 1);
      const dmg = Math.max(1, Math.round(spec.damage * falloff * def.resistance));
      prop.hp = Math.max(0, prop.hp - dmg);
      if (prop.hp <= 0) {
        prop.alive = false;
        const blast = propBlastSpec(prop);
        s.propEvents.push({ t, id: prop.id, kind: prop.kind, x: px, y: py, explosive: def.explosive });
        if (blast && s.chainCount < MAX_CHAIN_BLASTS) {
          s.delayedBlasts.push({ due: t + 0.05 + rng() * 0.05, spec: blast });
        }
      }
    }
    // Mines chain
    for (const mine of Array.from(ctx.mines.values())) {
      const dist = Math.hypot(mine.x - spec.x, mine.y - spec.y);
      if (dist <= effectiveRadius + 16) {
        triggerMine(mine, t, 0.05);
      }
    }
  };

  const directHit = (cat: SimCat, p: SimProjectile, t: number, nx: number, ny: number): void => {
    if (p.hitCats.has(cat.ref)) return;
    p.hitCats.add(cat.ref);
    const dmg = Math.max(1, Math.round(p.damage));
    cat.hp = Math.max(0, cat.hp - dmg);
    const killed = cat.hp <= 0;
    if (killed) cat.alive = false;
    const impulse = computeDirectImpulse(p.knockback, nx, ny, p.weaponId);
    cat.vx += impulse.x;
    cat.vy += impulse.y;
    const capped = clampCatVelocity(cat.vx, cat.vy);
    cat.vx = capped.vx;
    cat.vy = capped.vy;
    cat.grounded = false;
    cat.fallStartY = Math.min(cat.fallStartY, cat.y);
    const cx = cat.x;
    const cy = cat.y - CAT_HEIGHT / 2;
    s.hits.push({ t, x: cx, y: cy, catRef: cat.ref, amount: dmg, kind: 'direct', killed });
    if (killed) {
      s.ragdolls.push({
        t,
        catRef: cat.ref,
        x: cx,
        y: cy,
        vx: cat.vx,
        vy: cat.vy,
        spin: (rng() * 2 - 1) * 8,
        seed: Math.floor(rng() * 0x7fffffff) | 0,
      });
    }
  };

  const blastFromProjectile = (p: SimProjectile, x: number, y: number): BlastSpec => ({
    x,
    y,
    damage: p.damage,
    radius: p.blastRadius,
    carveRadius: p.carveRadius,
    knockback: p.knockback,
    penetration: p.penetration,
    roughness: p.roughness,
    weaponId: p.weaponId,
    kind: p.kind === 'cannon' || p.kind === 'napalm' ? 'rocket' : p.kind === 'pellet' ? 'pellet' : p.kind === 'clusterlet' ? 'clusterlet' : p.kind === 'tunatin' ? 'tunatin' : p.kind === 'strike' ? 'strike' : p.kind === 'laser' ? 'laser' : 'rocket',
    spawnFire: p.spawnFire,
  });

  const spawnVortex = (p: SimProjectile, x: number, y: number, t: number): void => {
    p.x = x;
    p.y = y;
    finishProjectile(p, t);
    const duration = p.vortexDuration > 0 ? p.vortexDuration : 1.3;
    const ev: VortexEvent = { tStart: t, tEnd: t + duration, x, y, radius: p.vortexRadius };
    s.vortexes.push(ev);
    s.activeVortexes.push({ tStart: t, tEnd: t + duration, x, y, radius: p.vortexRadius, pullAccel: p.vortexPull });
  };

  const spawnCloud = (p: SimProjectile, x: number, y: number, t: number): void => {
    p.x = x;
    p.y = y;
    finishProjectile(p, t);
    s.hazardAdds.push({
      t,
      kind: 'cloud',
      x,
      y,
      radius: p.cloudRadius,
      ownerId: ctx.shooterPlayerId,
      colorIndex: ctx.shooterColorIndex,
      turnsLeft: p.cloudTurns,
      damage: p.cloudDamage,
    });
  };

  const spawnMine = (p: SimProjectile, x: number, y: number, t: number): void => {
    p.x = x;
    p.y = y - 5;
    finishProjectile(p, t);
    s.hazardAdds.push({
      t,
      kind: 'mine',
      x: p.x,
      y: p.y,
      radius: HAZARD_DEFS.triggerRadius,
      ownerId: ctx.shooterPlayerId,
      colorIndex: ctx.shooterColorIndex,
      turnsLeft: 0,
      damage: 0,
    });
  };

  const explodeProjectile = (p: SimProjectile, x: number, y: number, t: number): void => {
    if (p.kind === 'vortex') {
      spawnVortex(p, x, y, t);
      return;
    }
    if (p.kind === 'cloud') {
      spawnCloud(p, x, y, t);
      return;
    }
    p.x = x;
    p.y = y;
    finishProjectile(p, t);
    triggerExplosion(blastFromProjectile(p, x, y), t);
  };

  const splitHairball = (p: SimProjectile, x: number, y: number, t: number): void => {
    p.x = x;
    p.y = y;
    finishProjectile(p, t);
    s.splits.push({ t, x, y });
    const hb = WEAPONS.hairball;
    const count = hb.splitCount;
    for (let i = 0; i < count; i++) {
      const angleDeg = 50 + (i * 80) / Math.max(1, count - 1) + randRange(rng, -11, 11);
      const speed = randRange(rng, hb.splitSpeedMin, hb.splitSpeedMax);
      const rad = (angleDeg * Math.PI) / 180;
      const child = makeProjectile(s, {
        kind: 'clusterlet',
        weaponId: 'hairball',
        x,
        y: y - 2,
        vx: Math.cos(rad) * speed,
        vy: -Math.sin(rad) * speed,
        ownerRef: p.ownerRef,
        t0: t,
        fuse: hb.splitFuse + randRange(rng, 0, 0.35),
        gravity: hb.splitGravity,
        windFactor: hb.splitWindFactor,
        radius: 3,
        damage: hb.splitDamage,
        blastRadius: hb.splitRadius,
        carveRadius: hb.splitCarveRadius,
        knockback: hb.splitKnockback,
        penetration: hb.penetration,
        roughness: hb.roughness,
        maxAge: 6,
      });
      child.path = [{ x: child.x, y: child.y }];
      s.lateSpawn.push(child);
    }
  };

  const splashAt = (p: SimProjectile, t: number): void => {
    finishProjectile(p, t);
    s.splashes.push({ t, x: p.x, y: WATER_Y });
  };

  const expireProjectile = (p: SimProjectile, t: number): void => {
    if (p.kind === 'hairball') splitHairball(p, p.x, p.y, t);
    else if (p.kind === 'cloud') spawnCloud(p, p.x, p.y, t);
    else if (p.kind === 'vortex') spawnVortex(p, p.x, p.y, t);
    else if (p.kind === 'merang') finishProjectile(p, t);
    else explodeProjectile(p, p.x, p.y, t);
  };

  const findCatHit = (p: SimProjectile, ignoreOwner = false): SimCat | null => {
    if (p.age < 0.1) return null;
    const reach = p.radius + 11;
    const reach2 = reach * reach;
    for (const cat of cats) {
      if (!cat.alive) continue;
      const cx = cat.x;
      const cy = cat.y - CAT_HEIGHT / 2;
      const dx = p.x - cx;
      const dy = p.y - cy;
      if (dx * dx + dy * dy <= reach2) return cat;
    }
    void ignoreOwner;
    return null;
  };

  const findMineHit = (p: SimProjectile): SimMine | null => {
    if (p.age < 0.08) return null;
    const reach = p.radius + 11;
    const reach2 = reach * reach;
    for (const mine of ctx.mines.values()) {
      const dx = p.x - mine.x;
      const dy = p.y - mine.y;
      if (dx * dx + dy * dy <= reach2) return mine;
    }
    return null;
  };

  const handleYarnBounce = (p: SimProjectile, lastFreeX: number, lastFreeY: number, hitX: number, hitY: number, t: number): void => {
    const n = terrainNormal(terrain, hitX, hitY);
    const refl = reflectVelocity(p.vx, p.vy, n, p.restitution, p.friction);
    p.vx = refl.x;
    p.vy = refl.y;
    p.x = clamp(lastFreeX + n.x * 1.5, 0, WORLD_WIDTH);
    p.y = Math.min(lastFreeY + n.y * 1.5, WORLD_HEIGHT);
    p.bouncesLeft -= 1;
    s.bounces.push({ t, x: hitX, y: hitY });
    if (Math.hypot(p.vx, p.vy) < 45) {
      p.vx *= 0.4;
      p.vy = -30;
    }
    if (terrain.isSolid(p.x, p.y)) p.y -= 2;
  };

  const handleTunaBounce = (p: SimProjectile, lastFreeX: number, lastFreeY: number, hitX: number, hitY: number, t: number): void => {
    const n = terrainNormal(terrain, hitX, hitY);
    const rest = p.bouncesLeft > 0 ? p.restitution : 0.16;
    const refl = reflectVelocity(p.vx, p.vy, n, rest, p.friction);
    p.vx = refl.x;
    p.vy = refl.y;
    p.bouncesLeft = Math.max(0, p.bouncesLeft - 1);
    p.x = clamp(lastFreeX + n.x * 1.5, 0, WORLD_WIDTH);
    p.y = Math.min(lastFreeY + n.y * 1.5, WORLD_HEIGHT);
    s.bounces.push({ t, x: hitX, y: hitY });
    const speed = Math.hypot(p.vx, p.vy);
    if (speed < 135 && n.y < -0.4) {
      // transition to rolling along the surface
      const tx = -n.y;
      const ty = n.x;
      const tangentSpeed = p.vx * tx + p.vy * ty;
      p.vx = tx * tangentSpeed;
      p.vy = 0;
      p.rolling = true;
    }
    if (terrain.isSolid(p.x, p.y)) p.y -= 2;
  };

  const startBurrow = (p: SimProjectile, hitX: number, hitY: number, t: number): void => {
    const speed = Math.hypot(p.vx, p.vy) || 1;
    p.burrowing = true;
    p.x = hitX;
    p.y = hitY;
    p.burrowDirX = p.vx / speed;
    p.burrowDirY = p.vy / speed;
    p.vx = 0;
    p.vy = 0;
    p.rolling = false;
    void t;
  };

  const stepMineProjectile = (p: SimProjectile, t: number, dt: number): void => {
    p.age += dt;
    if (p.age > p.maxAge) {
      finishProjectile(p, t);
      return;
    }
    p.vx += wind * WIND_ACCEL_PER_UNIT * p.windFactor * dt;
    p.vy += p.gravity * dt;
    const dx = p.vx * dt;
    const dy = p.vy * dt;
    const sub = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 3));
    for (let sIdx = 0; sIdx < sub; sIdx++) {
      const nx = p.x + dx / sub;
      const ny = p.y + dy / sub;
      if (ny > WATER_Y + 14) {
        p.x = nx;
        p.y = ny;
        splashAt(p, t);
        return;
      }
      if (nx < -200 || nx > WORLD_WIDTH + 200 || ny < -600) {
        p.x = nx;
        p.y = ny;
        finishProjectile(p, t);
        return;
      }
      if (terrain.isSolid(nx, ny)) {
        spawnMine(p, nx, ny, t);
        return;
      }
      p.x = nx;
      p.y = ny;
      const victim = findCatHit(p);
      if (victim) {
        explodeProjectile(p, nx, ny, t);
        return;
      }
      const mine = findMineHit(p);
      if (mine) {
        triggerMine(mine, t, 0);
        finishProjectile(p, t);
        return;
      }
    }
  };

  const stepTunaRolling = (p: SimProjectile, t: number, dt: number): void => {
    if (p.age > p.maxAge) {
      finishProjectile(p, t);
      return;
    }
    const groundAt = (x: number): number | null => {
      for (let d = 0; d <= 16; d++) {
        const yy = Math.floor(p.y - 8 + d);
        if (terrain.isSolid(x, yy)) return yy;
      }
      return null;
    };
    const g = groundAt(p.x);
    if (g === null) {
      p.rolling = false;
      return;
    }
    p.y = g - 1.2;
    const gl = groundAt(p.x - 5);
    const gr = groundAt(p.x + 5);
    let slope = 0;
    if (gl !== null && gr !== null) slope = (gr - gl) / 10;
    else if (gr !== null) slope = 0.4;
    else if (gl !== null) slope = -0.4;
    slope = clamp(slope, -1.5, 1.5);
    const ax = (p.gravity * slope) / Math.sqrt(1 + slope * slope) * 0.85 + wind * WIND_ACCEL_PER_UNIT * p.windFactor * 0.35;
    p.vx += ax * dt;
    p.vx *= Math.max(0, 1 - 0.55 * dt);
    p.vx = clamp(p.vx, -200, 200);
    if (Math.abs(p.vx) < 2 && Math.abs(slope) < 0.02) p.vx = 0;
    const nx = clamp(p.x + p.vx * dt, 10, WORLD_WIDTH - 10);
    const ng = groundAt(nx);
    if (ng === null) {
      p.x = nx;
      p.rolling = false;
      return;
    }
    if (ng - (g - 1.2) > 11) {
      // hit a wall: bounce back
      p.vx *= -0.3;
      if (Math.abs(p.vx) > 40) s.bounces.push({ t, x: nx, y: g });
      return;
    }
    p.x = nx;
    p.y = ng - 1.2;
    if (p.x <= 10 || p.x >= WORLD_WIDTH - 10) p.vx *= -0.25;
  };

  const stepDrillBurrowing = (p: SimProjectile, t: number, dt: number): void => {
    const dist = p.burrowSpeed * dt;
    p.x += p.burrowDirX * dist;
    p.y += p.burrowDirY * dist;
    p.burrowLeft -= dist;
    if (p.x < 4 || p.x > WORLD_WIDTH - 4 || p.y < 4 || p.y > WORLD_HEIGHT - 4) {
      if (p.x >= 0 && p.x <= WORLD_WIDTH && p.y >= 0 && p.y <= WORLD_HEIGHT) explodeProjectile(p, clamp(p.x, 0, WORLD_WIDTH), clamp(p.y, 0, WORLD_HEIGHT), t);
      else finishProjectile(p, t);
      return;
    }
    if (p.y > WATER_Y + 12) {
      p.x = clamp(p.x, 0, WORLD_WIDTH);
      splashAt(p, t);
      return;
    }
    if (p.burrowRadius > 0) {
      const op = carveCircle(terrain, p.x, p.y, p.burrowRadius, p.burrowPen, p.burrowRough);
      op.t = t;
      s.carves.push(op);
      s.terrainChanged = true;
    }
    if (p.burrowLeft <= 0) {
      explodeProjectile(p, p.x, p.y, t);
    }
  };

  const stepMerang = (p: SimProjectile, t: number, dt: number): void => {
    if (p.age > p.maxAge) {
      finishProjectile(p, t);
      return;
    }
    const owner = cats.find((c) => c.ref === p.ownerRef);
    if (p.age > p.outTime && owner) {
      const ox = owner.x;
      const oy = owner.y - CAT_HEIGHT / 2;
      const dx = ox - p.x;
      const dy = oy - p.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist < 26) {
        finishProjectile(p, t);
        return;
      }
      p.vx += (dx / dist) * p.returnAccel * dt;
      p.vy += (dy / dist) * p.returnAccel * dt;
      p.vx += wind * WIND_ACCEL_PER_UNIT * p.windFactor * 0.3 * dt;
      const sp = Math.hypot(p.vx, p.vy);
      const maxSp = 580;
      if (sp > maxSp) {
        p.vx *= maxSp / sp;
        p.vy *= maxSp / sp;
      }
    } else {
      p.vx += wind * WIND_ACCEL_PER_UNIT * p.windFactor * dt;
      p.vy += p.gravity * dt;
    }
    const dx = p.vx * dt;
    const dy = p.vy * dt;
    const dist = Math.hypot(dx, dy);
    const sub = Math.max(1, Math.ceil(dist / 4));
    let lx = p.x;
    let ly = p.y;
    for (let i = 0; i < sub; i++) {
      const nx = p.x + dx / sub;
      const ny = p.y + dy / sub;
      if (ny > WATER_Y + 14) {
        p.x = nx;
        p.y = ny;
        splashAt(p, t);
        return;
      }
      if (nx < -200 || nx > WORLD_WIDTH + 200 || ny < -600) {
        p.x = nx;
        p.y = ny;
        finishProjectile(p, t);
        return;
      }
      if (terrain.isSolid(nx, ny)) {
        if (p.terrainBounces < 3) {
          p.terrainBounces++;
          const n = terrainNormal(terrain, nx, ny);
          const refl = reflectVelocity(p.vx, p.vy, n, 0.55, 0.85);
          p.vx = refl.x;
          p.vy = refl.y;
          p.x = clamp(lx + n.x * 1.5, 0, WORLD_WIDTH);
          p.y = Math.min(ly + n.y * 1.5, WORLD_HEIGHT);
          s.bounces.push({ t, x: nx, y: ny });
          return;
        }
        explodeProjectile(p, nx, ny, t);
        return;
      }
      p.x = nx;
      p.y = ny;
      // Cat collisions (piercing, each cat once; owner is safe)
      if (p.age > 0.08) {
        for (const cat of cats) {
          if (!cat.alive || cat.ref === p.ownerRef || p.hitCats.has(cat.ref)) continue;
          const cx = cat.x;
          const cy = cat.y - CAT_HEIGHT / 2;
          if (Math.hypot(p.x - cx, p.y - cy) <= p.radius + 11) {
            const sp = Math.hypot(p.vx, p.vy) || 1;
            directHit(cat, p, t, p.vx / sp, p.vy / sp);
            if (p.hitCats.size >= p.maxHits) {
              // still returns home, just stops damaging
            }
          }
        }
      }
      lx = p.x;
      ly = p.y;
    }
  };

  const stepStandardProjectile = (p: SimProjectile, t: number, dt: number): void => {
    if (p.age > p.maxAge) {
      finishProjectile(p, t);
      return;
    }
    p.vx += wind * WIND_ACCEL_PER_UNIT * p.windFactor * dt;
    p.vy += p.gravity * dt;
    const dx = p.vx * dt;
    const dy = p.vy * dt;
    const dist = Math.hypot(dx, dy);
    const maxStep = p.kind === 'laser' ? 6 : 3;
    const sub = Math.max(1, Math.ceil(dist / maxStep));
    const sdx = dx / sub;
    const sdy = dy / sub;
    let lastFreeX = p.x;
    let lastFreeY = p.y;
    for (let sIdx = 0; sIdx < sub; sIdx++) {
      const nx = p.x + sdx;
      const ny = p.y + sdy;
      if (ny > WATER_Y + 14) {
        p.x = nx;
        p.y = ny;
        splashAt(p, t);
        return;
      }
      if (nx < -280 || nx > WORLD_WIDTH + 280 || ny < -1100) {
        p.x = nx;
        p.y = ny;
        finishProjectile(p, t);
        return;
      }
      if (terrain.isSolid(nx, ny)) {
        if (p.kind === 'yarn' && p.bouncesLeft > 0 && p.age > 0.03) {
          handleYarnBounce(p, lastFreeX, lastFreeY, nx, ny, t);
          return;
        }
        if (p.kind === 'tunatin') {
          if (p.age > 0.03) {
            handleTunaBounce(p, lastFreeX, lastFreeY, nx, ny, t);
            return;
          }
        }
        if (p.kind === 'drill') {
          if (p.age > 0.03) {
            startBurrow(p, nx, ny, t);
            return;
          }
        }
        p.x = nx;
        p.y = ny;
        if (p.kind === 'hairball') splitHairball(p, nx, ny, t);
        else if (p.kind === 'mine') {
          // hitting solid ground immediately places the mine unless too early
          spawnMine(p, nx, ny, t);
        } else explodeProjectile(p, nx, ny, t);
        return;
      }
      p.x = nx;
      p.y = ny;
      const mine = findMineHit(p);
      if (mine && p.kind !== 'mine' && p.kind !== 'merang') {
        triggerMine(mine, t, 0);
        finishProjectile(p, t);
        return;
      }
      const victim = findCatHit(p);
      if (victim) {
        if (p.kind === 'hairball') splitHairball(p, nx, ny, t);
        else explodeProjectile(p, nx, ny, t);
        return;
      }
      lastFreeX = nx;
      lastFreeY = ny;
    }
  };

  const stepProjectile = (p: SimProjectile, t: number, dt: number): void => {
    p.age += dt;
    if (p.fuse >= 0) {
      p.fuse -= dt;
      if (p.fuse <= 0) {
        expireProjectile(p, t);
        return;
      }
    }
    if (p.kind === 'merang') {
      stepMerang(p, t, dt);
      return;
    }
    if (p.kind === 'drill' && p.burrowing) {
      stepDrillBurrowing(p, t, dt);
      return;
    }
    if (p.kind === 'tunatin' && p.rolling) {
      stepTunaRolling(p, t, dt);
      return;
    }
    if (p.kind === 'mine' && !p.rolling) {
      // mines use the standard trajectory until landing; handled by stepStandardProjectile
    }
    stepStandardProjectile(p, t, dt);
  };

  // Seed initial entities
  const start = makeStartEntities(ctx, s, initial, stepProjectile);
  void start;

  // Any pre-scheduled delayed blasts (world blasts)
  if (initial.blasts) {
    for (const b of initial.blasts) s.delayedBlasts.push(b);
  }

  const maxSteps = Math.max(1, Math.ceil(SIM_MAX_SECONDS / SIM_DT));
  let time = 0;

  for (let step = 1; step <= maxSteps; step++) {
    time = step * SIM_DT;
    s.terrainChanged = false;

    // 1. Process due chain/world blasts
    processDueBlasts(s, time, triggerExplosion);

    // 2. Step projectiles
    const countAtStart = s.active.length;
    for (let i = 0; i < countAtStart; i++) {
      const p = s.active[i];
      if (p.dead) continue;
      stepProjectile(p, time, SIM_DT);
    }

    // 3. Record paths & remove dead
    for (let i = s.active.length - 1; i >= 0; i--) {
      const p = s.active[i];
      p.path.push({ x: p.x, y: p.y });
      if (p.dead) {
        s.trackList.push({ id: p.id, kind: p.kind, weaponId: p.weaponId, t0: p.t0, endT: time, points: p.path });
        s.active.splice(i, 1);
      }
    }

    if (s.lateSpawn.length > 0) {
      for (const child of s.lateSpawn) s.active.push(child);
      s.lateSpawn.length = 0;
    }

    // 4. Spawn scheduled strikes/pellets
    for (let i = s.pending.length - 1; i >= 0; i--) {
      if (s.pending[i].due <= time + 1e-9) {
        const proj = s.pending[i].proj;
        proj.t0 = time;
        proj.path = [{ x: proj.x, y: proj.y }];
        s.active.push(proj);
        s.pending.splice(i, 1);
      }
    }

    // 5. Active vortex pull + final blast
    for (let i = s.activeVortexes.length - 1; i >= 0; i--) {
      const v = s.activeVortexes[i];
      if (time >= v.tEnd) {
        const def = WEAPONS.vortex;
        triggerExplosion(
          {
            x: v.x,
            y: v.y,
            damage: def.damage,
            radius: def.radius,
            carveRadius: def.carveRadius,
            knockback: def.knockback,
            penetration: def.penetration,
            roughness: def.roughness,
            weaponId: 'vortex',
            kind: 'hazard',
          },
          v.tEnd,
        );
        s.activeVortexes.splice(i, 1);
        continue;
      }
      if (time < v.tStart) continue;
      for (const cat of cats) {
        if (!cat.alive) continue;
        const cx = cat.x;
        const cy = cat.y - CAT_HEIGHT / 2;
        const dx = v.x - cx;
        const dy = v.y - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > v.radius || dist < 1) continue;
        const strength = v.pullAccel * (1 - 0.35 * (dist / v.radius));
        cat.vx += (dx / dist) * strength * SIM_DT;
        cat.vy += (dy / dist) * strength * SIM_DT;
        cat.grounded = false;
        cat.fallStartY = Math.min(cat.fallStartY, cat.y);
      }
    }

    // 6. Process chained blasts caused by this step's explosions before terrain collapse
    processDueBlasts(s, time, triggerExplosion);

    // 7. Structural collapse (collapsible pixels with no remaining anchor)
    if (s.terrainChanged) {
      const runs = collapseUnsupported(terrain);
      if (runs.length > 0) {
        s.collapses.push({ t: time, runs });
      }
    }

    // 8. Cat physics
    for (const cat of cats) {
      if (!cat.alive) continue;
      const evs = stepCatPhysics(terrain, cat, SIM_DT);
      for (const ev of evs) {
        if (ev.type === 'fallDamage' || ev.type === 'impact') {
          s.hits.push({
            t: time,
            x: ev.x,
            y: ev.y - CAT_HEIGHT / 2,
            catRef: cat.ref,
            amount: ev.amount,
            kind: ev.type === 'impact' ? 'impact' : 'fall',
            killed: ev.killed,
          });
          if (ev.killed && !s.ragdolls.some((r) => r.catRef === cat.ref)) {
            s.ragdolls.push({
              t: time,
              catRef: cat.ref,
              x: cat.x,
              y: cat.y - CAT_HEIGHT / 2,
              vx: cat.vx,
              vy: cat.vy,
              spin: (rng() * 2 - 1) * 9,
              seed: Math.floor(rng() * 0x7fffffff) | 0,
            });
          }
        } else if (ev.type === 'water') {
          s.hits.push({
            t: time,
            x: ev.x,
            y: WATER_Y,
            catRef: cat.ref,
            amount: 0,
            kind: 'water',
            killed: true,
          });
        }
      }
    }

    // 9. Record cat motion
    for (const cat of cats) addCatTrack(cat.ref, time, cat.x, cat.y);

    const settled = cats.every((c) => !c.alive || c.grounded);
    if (s.active.length === 0 && s.pending.length === 0 && s.lateSpawn.length === 0 && s.delayedBlasts.length === 0 && s.activeVortexes.length === 0 && settled) {
      break;
    }
  }

  // finalize alive projectiles at cap
  for (const p of s.active) {
    if (!p.dead) {
      p.path.push({ x: p.x, y: p.y });
      s.trackList.push({ id: p.id, kind: p.kind, weaponId: p.weaponId, t0: p.t0, endT: time, points: p.path });
    }
  }
  s.active.length = 0;

  return { time };
}

interface SimOutcomeCore {
  time: number;
}

function makeStartEntities(
  ctx: SimContext,
  s: SimState,
  initial: { main?: SimProjectile | null; pending?: PendingSpawn[]; blasts?: DelayedBlast[] },
  _step: (p: SimProjectile, t: number, dt: number) => void,
): void {
  if (initial.main) {
    initial.main.t0 = 0;
    initial.main.path = [{ x: initial.main.x, y: initial.main.y }];
    s.active.push(initial.main);
  }
  if (initial.pending) {
    for (const item of initial.pending) {
      if (item.due <= 0) {
        const proj = item.proj;
        proj.t0 = 0;
        proj.path = [{ x: proj.x, y: proj.y }];
        s.active.push(proj);
      } else {
        s.pending.push(item);
      }
    }
  }
  void ctx;
}

function processDueBlasts(s: SimState, time: number, triggerExplosion: (spec: BlastSpec, t: number) => void): void {
  // Process in ascending due time order, stable by insertion order.
  for (;;) {
    let bestIdx = -1;
    let bestDue = Infinity;
    for (let i = 0; i < s.delayedBlasts.length; i++) {
      const b = s.delayedBlasts[i];
      if (b.due <= time + 1e-9 && b.due < bestDue) {
        bestDue = b.due;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    const blast = s.delayedBlasts.splice(bestIdx, 1)[0];
    if (s.chainCount >= MAX_CHAIN_BLASTS) continue;
    s.chainCount++;
    triggerExplosion(blast.spec, Math.max(blast.due, 0));
  }
}

function buildOutcome(ctx: SimContext, s: SimState, weaponId: OutcomeWeaponId, durationMs: number): ShotOutcome {
  const finalCats: CatFinal[] = ctx.cats.map((c) => ({ ref: c.ref, x: c.x, y: c.y, hp: c.hp, alive: c.alive, facing: c.facing }));
  const propUpdates: PropUpdate[] = ctx.props.map((p) => ({ id: p.id, hp: Math.max(0, Math.round(p.hp)), alive: p.alive }));
  return {
    weaponId,
    shooterRef: ctx.isWorldBlast ? '' : ctx.shooterRef,
    durationMs,
    carves: s.carves,
    collapses: s.collapses,
    projectiles: s.trackList,
    explosions: s.explosions,
    hits: s.hits,
    catTracks: s.catTracks,
    bounces: s.bounces,
    splashes: s.splashes,
    splits: s.splits,
    propEvents: s.propEvents,
    propUpdates,
    hazardAdds: s.hazardAdds,
    hazardRemoves: s.hazardRemoves,
    ragdolls: s.ragdolls,
    vortexes: s.vortexes,
    finalCats,
  };
}

function computeDurationMs(s: SimState, endTime: number): number {
  let lastEventT = 0;
  for (const e of s.explosions) lastEventT = Math.max(lastEventT, e.t);
  for (const h of s.hits) lastEventT = Math.max(lastEventT, h.t);
  for (const b of s.bounces) lastEventT = Math.max(lastEventT, b.t);
  for (const sp of s.splashes) lastEventT = Math.max(lastEventT, sp.t);
  for (const sp of s.splits) lastEventT = Math.max(lastEventT, sp.t);
  for (const p of s.propEvents) lastEventT = Math.max(lastEventT, p.t);
  for (const h of s.hazardAdds) lastEventT = Math.max(lastEventT, h.t);
  for (const c of s.collapses) lastEventT = Math.max(lastEventT, c.t);
  for (const tr of s.catTracks) {
    const tEnd = tr.t0 + Math.max(0, tr.points.length - 1) * SIM_DT;
    lastEventT = Math.max(lastEventT, tEnd);
  }
  return Math.round(clamp(Math.max(lastEventT + 0.8, endTime + 0.2, 1.0) * 1000, 900, 14000));
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function resolveShot(params: ShotParams): ShotOutcome {
  const def = WEAPONS[params.weaponId] ?? WEAPONS.zooka;
  const rngSeed = (params.rngSeed >>> 0) || 1;
  const ctx = makeCtx(
    params.terrain,
    params.cats,
    params.wind,
    rngSeed,
    params.shooterRef,
    params.props ? params.props.map((p) => ({ ...p })) : [],
    params.mines ? params.mines.map((m) => ({ ...m })) : [],
    params.shooterColorIndex ?? 0,
  );
  const s = makeState(ctx);
  const rng = mulberry32(rngSeed ^ 0x7f4a7c15);
  const power = clamp(params.power, POWER_MIN, POWER_MAX);
  const shooter = params.cats.find((c) => c.ref === params.shooterRef);

  let main: SimProjectile | null = null;
  const pending: PendingSpawn[] = [];

  if (shooter && def.utility !== 'grapple') {
    if (def.aimMode === 'target') {
      const tx = clamp(params.targetX, 24, WORLD_WIDTH - 24);
      const count = def.strikeCount;
      for (let i = 0; i < count; i++) {
        let off = (i - (count - 1) / 2) * def.strikeSpread;
        if (def.strikeZigzag) off += (i % 2 === 0 ? 1 : -1) * def.strikeSpread * 0.45;
        off += randRange(rng, -6, 6);
        const bx = clamp(tx + off, 20, WORLD_WIDTH - 20);
        const by = -26 - randRange(rng, 0, 22) - (def.strikeZigzag && i % 2 === 1 ? 10 : 0);
        const bomb = makeProjectile(s, {
          kind: 'strike',
          weaponId: def.id,
          x: bx,
          y: by,
          vx: randRange(rng, -14, 14) + (def.strikeZigzag ? Math.sin(i * 1.9) * 18 : 0),
          vy: def.strikeSpeed + randRange(rng, -20, 40),
          fuse: -1,
          gravity: def.strikeGravity,
          windFactor: def.strikeWindFactor,
          radius: def.projectileRadius,
          damage: def.damage,
          blastRadius: def.radius,
          carveRadius: def.carveRadius,
          knockback: def.knockback,
          penetration: def.penetration,
          roughness: def.roughness,
          maxAge: 8,
          ownerRef: params.shooterRef,
        });
        bomb.path = [{ x: bx, y: by }];
        pending.push({ due: i * def.strikeInterval, proj: bomb });
      }
    } else {
      const angle = normalizeAngle(params.angleDeg);
      const rad = (angle * Math.PI) / 180;
      const dirX = Math.cos(rad);
      const dirY = -Math.sin(rad);
      const speed = speedForPower(def, power);
      const muzzle = getMuzzle(shooter.x, shooter.y, angle);

      if (def.id === 'clawshot') {
        const count = def.spreadCount;
        for (let i = 0; i < count; i++) {
          const t = count > 1 ? i / (count - 1) - 0.5 : 0;
          const pa = ((angle + t * def.spreadAngle + randRange(rng, -1.5, 1.5)) * Math.PI) / 180;
          const pSpeed = speed * randRange(rng, 0.88, 1.12);
          const pellet = makeProjectile(s, {
            kind: 'pellet',
            weaponId: 'clawshot',
            x: muzzle.x + Math.cos(pa) * 3,
            y: muzzle.y - Math.sin(pa) * 3,
            vx: Math.cos(pa) * pSpeed,
            vy: -Math.sin(pa) * pSpeed,
            gravity: def.gravity,
            windFactor: def.windFactor,
            radius: def.projectileRadius,
            damage: def.damage,
            blastRadius: def.radius,
            carveRadius: def.carveRadius,
            knockback: def.knockback,
            penetration: def.penetration,
            roughness: def.roughness,
            maxAge: def.maxAge,
            ownerRef: params.shooterRef,
          });
          pellet.path = [{ x: pellet.x, y: pellet.y }];
          pending.push({ due: 0, proj: pellet });
        }
      } else {
        const kind: ProjectileKind = def.projectileKind ?? 'rocket';
        const fuse = def.id === 'tunatin' ? clampFuseFor(def, params.fuse ?? def.fuseConfig?.default ?? def.fuse) : def.fuse;
        main = makeProjectile(s, {
          kind,
          weaponId: def.id,
          x: muzzle.x,
          y: muzzle.y,
          vx: dirX * speed,
          vy: dirY * speed,
          fuse,
          gravity: def.gravity,
          windFactor: def.windFactor,
          radius: def.projectileRadius,
          damage: def.damage,
          blastRadius: def.radius,
          carveRadius: def.carveRadius,
          knockback: def.knockback,
          penetration: def.penetration,
          roughness: def.roughness,
          bouncesLeft: def.id === 'tunatin' ? def.bounces : def.bounces,
          restitution: def.restitution,
          friction: def.friction,
          maxAge: def.maxAge,
          ownerRef: params.shooterRef,
          spawnFire: def.fireRadius > 0,
          cloudRadius: def.cloudRadius,
          cloudTurns: def.cloudTurnsLeft,
          cloudDamage: def.cloudDamage,
          vortexRadius: def.vortexRadius,
          vortexDuration: def.vortexDuration,
          vortexPull: def.vortexPullAccel,
          burrowRadius: def.burrowRadius,
          burrowSpeed: def.burrowSpeed,
          burrowLeft: def.burrowLength,
          burrowPen: def.burrowPenetration,
          burrowRough: def.burrowRoughness,
          rolling: false,
          maxHits: def.merangMaxHits,
          outTime: def.merangOutTime,
          returnAccel: def.merangReturnAccel,
        });
        if (def.id === 'merang') {
          main.maxHits = def.merangMaxHits;
          main.outTime = def.merangOutTime;
          main.returnAccel = def.merangReturnAccel;
        }
      }
    }
  }

  const core = runCore(ctx, s, { main, pending });
  const durationMs = computeDurationMs(s, core.time);
  return buildOutcome(ctx, s, def.id, durationMs);
}

/** Resolves an explosion triggered outside a shot (e.g., a mine triggered while walking). */
export function resolveWorldBlast(params: WorldBlastParams): ShotOutcome {
  const ctx = makeCtx(
    params.terrain,
    params.cats,
    params.wind,
    (params.rngSeed >>> 0) || 1,
    '',
    params.props ? params.props.map((p) => ({ ...p })) : [],
    params.mines ? params.mines.map((m) => ({ ...m })) : [],
    0,
  );
  ctx.isWorldBlast = true;
  const s = makeState(ctx);
  s.delayedBlasts.push({ due: 0, spec: params.blast });
  const core = runCore(ctx, s, {});
  const durationMs = computeDurationMs(s, core.time);
  return buildOutcome(ctx, s, params.blast.weaponId, durationMs);
}

export function resolveGrappleRay(terrain: TerrainGrid, originX: number, originY: number, angleDeg: number, range?: number): GrappleResult {
  // re-exported wrapper for callers that only import simulation
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const rad = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = -Math.sin(rad);
  const maxRange = range ?? GRAPPLE_RANGE;
  let lx = originX;
  let ly = originY;
  for (let d = 4; d <= maxRange; d += 4) {
    const x = originX + dx * d;
    const y = originY + dy * d;
    if (x < 4 || x > WORLD_WIDTH - 4 || y < 4 || y > WORLD_HEIGHT - 4) return { hit: false, x: lx, y: ly, dist: d };
    if (terrain.isSolid(x, y)) return { hit: true, x, y, dist: d };
    lx = x;
    ly = y;
  }
  return { hit: false, x: lx, y: ly, dist: maxRange };
}

/** Lightweight trajectory preview used by the aiming UI (terrain only, no cats/props/damage). */
export function previewTrajectory(params: PreviewParams): Vec2[] {
  const def: WeaponDef = getWeapon(params.weaponId);
  if (def.aimMode === 'target') return [];
  const wind = params.wind;
  const power = clamp(params.power, POWER_MIN, POWER_MAX);

  if (params.weaponId === 'grapple') {
    const rad = (normalizeAngle(params.angleDeg) * Math.PI) / 180;
    const dx = Math.cos(rad);
    const dy = -Math.sin(rad);
    const points: Vec2[] = [{ x: params.originX, y: params.originY }];
    for (let d = 8; d <= GRAPPLE_RANGE; d += 8) {
      const x = params.originX + dx * d;
      const y = params.originY + dy * d;
      points.push({ x, y });
      if (x < 4 || x > WORLD_WIDTH - 4 || y < 4 || y > WORLD_HEIGHT - 4) break;
      if (params.terrain.isSolid(x, y)) break;
    }
    return points;
  }

  const speed = speedForPower(def, power);
  const rad = (normalizeAngle(params.angleDeg) * Math.PI) / 180;
  let x = params.originX;
  let y = params.originY;
  let vx = Math.cos(rad) * speed;
  let vy = -Math.sin(rad) * speed;
  let fuse = def.id === 'tunatin' ? clampFuseFor(def, params.fuse ?? def.fuseConfig?.default ?? def.fuse) : def.fuse;
  const bounces = def.id === 'tunatin' ? def.bounces : def.bounces;
  let bouncesLeft = bounces;
  let age = 0;
  let burrowLeft = 0;
  let burrow = false;
  let burrowDx = 0;
  let burrowDy = 0;
  const points: Vec2[] = [{ x, y }];
  const maxSteps = 220;
  const maxAge = def.id === 'merang' ? Math.min(def.maxAge, def.merangOutTime) : def.maxAge;

  for (let step = 0; step < maxSteps; step++) {
    if (burrow) {
      const d = def.burrowSpeed * SIM_DT;
      x += burrowDx * d;
      y += burrowDy * d;
      burrowLeft -= d;
      points.push({ x, y });
      if (burrowLeft <= 0 || y > WATER_Y + 10 || x < 4 || x > WORLD_WIDTH - 4 || y < 4) return points;
      continue;
    }
    vx += wind * WIND_ACCEL_PER_UNIT * def.windFactor * SIM_DT;
    vy += def.gravity * SIM_DT;
    const dx = vx * SIM_DT;
    const dy = vy * SIM_DT;
    const dist = Math.hypot(dx, dy);
    const sub = Math.max(1, Math.ceil(dist / 4));
    let collided = false;
    let lastFreeX = x;
    let lastFreeY = y;
    for (let sIdx = 0; sIdx < sub; sIdx++) {
      const nx = x + dx / sub;
      const ny = y + dy / sub;
      if (ny > WATER_Y + 10) {
        points.push({ x: nx, y: WATER_Y });
        return points;
      }
      if (nx < -40 || nx > WORLD_WIDTH + 40 || ny < -400) return points;
      if (params.terrain.isSolid(nx, ny)) {
        if (def.id === 'drill') {
          const sp = Math.hypot(vx, vy) || 1;
          burrow = true;
          burrowDx = vx / sp;
          burrowDy = vy / sp;
          burrowLeft = def.burrowLength;
          x = lastFreeX;
          y = lastFreeY;
          collided = true;
          break;
        }
        if (bouncesLeft > 0 && age > 0.03) {
          const n = terrainNormal(params.terrain, nx, ny);
          const refl = reflectVelocity(vx, vy, n, def.restitution, def.friction);
          vx = refl.x;
          vy = refl.y;
          x = lastFreeX + n.x;
          y = lastFreeY + n.y;
          bouncesLeft -= 1;
          collided = true;
          break;
        }
        points.push({ x: nx, y: ny });
        return points;
      }
      lastFreeX = nx;
      lastFreeY = ny;
      x = nx;
      y = ny;
    }
    age += SIM_DT;
    points.push({ x, y });
    if (fuse >= 0 && age >= fuse) return points;
    if (age >= maxAge) return points;
    if (collided) continue;
  }
  return points;
}
