import {
  CAT_HEIGHT,
  SIM_DT,
  SIM_MAX_SECONDS,
  WATER_Y,
  WIND_ACCEL_PER_UNIT,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants';
import { carveCircle, type TerrainGrid } from './terrain';
import { clamp, mulberry32, randRange, type Rng } from './rng';
import { getMuzzle, stepCatPhysics } from './physics';
import { getWeapon, speedForPower, WEAPONS, type WeaponDef } from './weapons';
import type {
  BounceEvent,
  CarveOp,
  CatFinal,
  CatTrack,
  ExplosionEvent,
  HitEvent,
  PreviewParams,
  ProjectileKind,
  ProjectileTrack,
  ShotOutcome,
  ShotParams,
  SimCat,
  SplashEvent,
  SplitEvent,
  Vec2,
  WeaponId,
} from './types';

interface SimProjectile {
  id: number;
  kind: ProjectileKind;
  weaponId: WeaponId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  t0: number;
  fuse: number;
  gravity: number;
  windFactor: number;
  /** collision radius */
  radius: number;
  damage: number;
  blastRadius: number;
  carveRadius: number;
  knockback: number;
  bouncesLeft: number;
  restitution: number;
  friction: number;
  maxAge: number;
  path: Vec2[];
  dead: boolean;
  endT: number;
}

interface PendingSpawn {
  due: number;
  proj: SimProjectile;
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

export function resolveShot(params: ShotParams): ShotOutcome {
  const { terrain, cats, wind, shooterRef, weaponId } = params;
  const def = WEAPONS[weaponId] ?? WEAPONS.zooka;
  const rng = mulberry32((params.rngSeed >>> 0) || 1);
  const power = clamp(params.power, 5, 100);

  const carves: CarveOp[] = [];
  const explosions: ExplosionEvent[] = [];
  const hits: HitEvent[] = [];
  const bounces: BounceEvent[] = [];
  const splashes: SplashEvent[] = [];
  const splits: SplitEvent[] = [];
  const catTracks: CatTrack[] = [];
  const trackList: ProjectileTrack[] = [];

  const active: SimProjectile[] = [];
  const lateSpawn: SimProjectile[] = [];
  const pending: PendingSpawn[] = [];
  const openCatTracks = new Map<string, CatTrack>();
  const prevStepPos = new Map<string, Vec2>();

  for (const cat of cats) {
    prevStepPos.set(cat.ref, { x: cat.x, y: cat.y });
  }

  let nextId = 1;

  function makeProjectile(partial: Partial<SimProjectile> & Pick<SimProjectile, 'kind' | 'weaponId' | 'x' | 'y' | 'vx' | 'vy'>): SimProjectile {
    return {
      id: nextId++,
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
      bouncesLeft: 0,
      restitution: 0,
      friction: 1,
      maxAge: 8,
      path: [],
      dead: false,
      endT: 0,
      ...partial,
    };
  }

  function addCatTrack(catRef: string, t: number, x: number, y: number): void {
    const prev = prevStepPos.get(catRef);
    if (!prev) return;
    const moved = Math.abs(x - prev.x) > 0.05 || Math.abs(y - prev.y) > 0.05;
    let open = openCatTracks.get(catRef);
    if (moved) {
      if (!open) {
        open = { catRef, t0: Math.max(0, t - SIM_DT), points: [{ x: prev.x, y: prev.y }] };
        openCatTracks.set(catRef, open);
        catTracks.push(open);
      }
      open.points.push({ x, y });
    } else if (open) {
      openCatTracks.delete(catRef);
    }
    prevStepPos.set(catRef, { x, y });
  }

  function finishProjectile(p: SimProjectile, t: number): void {
    p.dead = true;
    p.endT = t;
  }

  function explodeAt(p: SimProjectile, x: number, y: number, t: number): void {
    p.x = x;
    p.y = y;
    finishProjectile(p, t);
    const carveR = p.carveRadius;
    if (carveR > 0) {
      carves.push(carveCircle(terrain, x, y, carveR));
    }
    explosions.push({
      t,
      x,
      y,
      radius: p.blastRadius,
      carveRadius: carveR,
      weaponId: p.weaponId,
      kind: p.kind,
    });
    const effectiveRadius = p.blastRadius + 5;
    for (const cat of cats) {
      if (!cat.alive) continue;
      const cx = cat.x;
      const cy = cat.y - CAT_HEIGHT / 2;
      const dx = cx - x;
      const dy = cy - y;
      const dist = Math.hypot(dx, dy);
      if (dist > effectiveRadius) continue;
      const falloff = clamp(1 - 0.6 * (dist / effectiveRadius), 0.4, 1);
      const dmg = Math.max(1, Math.round(p.damage * falloff));
      cat.hp = Math.max(0, cat.hp - dmg);
      const killed = cat.hp <= 0;
      if (killed) cat.alive = false;
      let nx: number;
      let ny: number;
      if (dist > 0.001) {
        nx = dx / dist;
        ny = dy / dist;
      } else {
        const a = rng() * Math.PI * 2;
        nx = Math.cos(a);
        ny = Math.sin(a);
      }
      const mag = p.knockback * falloff;
      cat.vx += nx * mag;
      cat.vy += ny * mag - 75 * falloff;
      cat.grounded = false;
      cat.fallStartY = Math.min(cat.fallStartY, cat.y);
      hits.push({
        t,
        x: cx,
        y: cy,
        catRef: cat.ref,
        amount: dmg,
        kind: 'explosion',
        killed,
      });
    }
  }

  function splitHairball(p: SimProjectile, x: number, y: number, t: number): void {
    p.x = x;
    p.y = y;
    finishProjectile(p, t);
    splits.push({ t, x, y });
    const hb = WEAPONS.hairball;
    const count = hb.splitCount;
    for (let i = 0; i < count; i++) {
      const angleDeg = 50 + (i * 80) / Math.max(1, count - 1) + randRange(rng, -11, 11);
      const speed = randRange(rng, hb.splitSpeedMin, hb.splitSpeedMax);
      const rad = (angleDeg * Math.PI) / 180;
      const child = makeProjectile({
        kind: 'clusterlet',
        weaponId: 'hairball',
        x,
        y: y - 2,
        vx: Math.cos(rad) * speed,
        vy: -Math.sin(rad) * speed,
        t0: t,
        fuse: hb.splitFuse + randRange(rng, 0, 0.35),
        gravity: hb.splitGravity,
        windFactor: hb.splitWindFactor,
        radius: 3,
        damage: hb.splitDamage,
        blastRadius: hb.splitRadius,
        carveRadius: hb.splitCarveRadius,
        knockback: hb.splitKnockback,
        maxAge: 6,
      });
      child.path = [{ x: child.x, y: child.y }];
      lateSpawn.push(child);
    }
  }

  function splashAt(p: SimProjectile, t: number): void {
    finishProjectile(p, t);
    splashes.push({ t, x: p.x, y: WATER_Y });
  }

  function findCatHit(p: SimProjectile): SimCat | null {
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
    return null;
  }

  function handleYarnBounce(p: SimProjectile, lastFreeX: number, lastFreeY: number, hitX: number, hitY: number, t: number): void {
    const n = terrainNormal(terrain, hitX, hitY);
    const reflected = reflectVelocity(p.vx, p.vy, n, p.restitution, p.friction);
    p.vx = reflected.x;
    p.vy = reflected.y;
    p.x = clamp(lastFreeX + n.x * 1.5, 0, WORLD_WIDTH);
    p.y = Math.min(lastFreeY + n.y * 1.5, WORLD_HEIGHT);
    p.bouncesLeft -= 1;
    bounces.push({ t, x: hitX, y: hitY });
    if (Math.hypot(p.vx, p.vy) < 45) {
      // settle: tiny hop then expire with fuse
      p.vx *= 0.4;
      p.vy = -30;
    }
    // if after bouncing the projectile is still inside solid, nudge upward
    if (terrain.isSolid(p.x, p.y)) {
      p.y -= 2;
    }
  }

  function stepProjectile(p: SimProjectile, t: number, dt: number): void {
    p.age += dt;
    if (p.fuse >= 0) {
      p.fuse -= dt;
      if (p.fuse <= 0) {
        if (p.kind === 'hairball') splitHairball(p, p.x, p.y, t);
        else explodeAt(p, p.x, p.y, t);
        return;
      }
    }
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

    for (let s = 0; s < sub; s++) {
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
        p.x = nx;
        p.y = ny;
        if (p.kind === 'hairball') splitHairball(p, nx, ny, t);
        else explodeAt(p, nx, ny, t);
        return;
      }

      p.x = nx;
      p.y = ny;

      const victim = findCatHit(p);
      if (victim) {
        if (p.kind === 'hairball') splitHairball(p, nx, ny, t);
        else explodeAt(p, nx, ny, t);
        return;
      }

      lastFreeX = nx;
      lastFreeY = ny;
    }
  }

  function makeMainProjectile(due = 0): SimProjectile | null {
    const shooter = cats.find((c) => c.ref === shooterRef);
    if (!shooter) return null;
    const angle = normalizeAngle(params.angleDeg);
    const rad = (angle * Math.PI) / 180;
    const dirX = Math.cos(rad);
    const dirY = -Math.sin(rad);
    const speed = speedForPower(def, power);

    if (def.aimMode === 'target') {
      const tx = clamp(params.targetX, 24, WORLD_WIDTH - 24);
      const count = def.strikeCount;
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * def.strikeSpread + randRange(rng, -7, 7);
        const bx = clamp(tx + off, 20, WORLD_WIDTH - 20);
        const by = -26 - randRange(rng, 0, 28);
        const bomb = makeProjectile({
          kind: 'strike',
          weaponId: 'catnip',
          x: bx,
          y: by,
          vx: randRange(rng, -14, 14),
          vy: def.strikeSpeed + randRange(rng, -20, 40),
          fuse: -1,
          gravity: def.strikeGravity,
          windFactor: def.strikeWindFactor,
          radius: def.projectileRadius,
          damage: def.damage,
          blastRadius: def.radius,
          carveRadius: def.carveRadius,
          knockback: def.knockback,
          maxAge: 8,
        });
        bomb.path = [{ x: bx, y: by }];
        pending.push({ due: i * def.strikeInterval, proj: bomb });
      }
      return null;
    }

    const muzzle = getMuzzle(shooter.x, shooter.y, angle);
    const kind: ProjectileKind =
      weaponId === 'zooka' ? 'rocket' : weaponId === 'yarn' ? 'yarn' : weaponId === 'hairball' ? 'hairball' : 'laser';
    const p = makeProjectile({
      kind,
      weaponId,
      x: muzzle.x,
      y: muzzle.y,
      vx: dirX * speed,
      vy: dirY * speed,
      fuse: def.fuse,
      gravity: def.gravity,
      windFactor: def.windFactor,
      radius: def.projectileRadius,
      damage: weaponId === 'hairball' ? 0 : def.damage,
      blastRadius: weaponId === 'hairball' ? 0 : def.radius,
      carveRadius: weaponId === 'hairball' ? 0 : def.carveRadius,
      knockback: weaponId === 'hairball' ? 0 : def.knockback,
      bouncesLeft: def.bounces,
      restitution: def.restitution,
      friction: def.friction,
      maxAge: def.maxAge,
    });
    p.t0 = due;
    p.path = [{ x: p.x, y: p.y }];
    return p;
  }

  const main = makeMainProjectile(0);
  if (main) active.push(main);
  // spawn pending bombs due at t=0
  for (let i = pending.length - 1; i >= 0; i--) {
    if (pending[i].due <= 0) {
      const proj = pending[i].proj;
      proj.t0 = 0;
      active.push(proj);
      pending.splice(i, 1);
    }
  }

  const maxSteps = Math.max(1, Math.ceil(SIM_MAX_SECONDS / SIM_DT));
  let time = 0;

  for (let step = 1; step <= maxSteps; step++) {
    time = step * SIM_DT;

    // Step active projectiles
    const countAtStart = active.length;
    for (let i = 0; i < countAtStart; i++) {
      const p = active[i];
      if (p.dead) continue;
      stepProjectile(p, time, SIM_DT);
    }

    // Record paths & remove dead projectiles
    for (let i = active.length - 1; i >= 0; i--) {
      const p = active[i];
      p.path.push({ x: p.x, y: p.y });
      if (p.dead) {
        trackList.push({
          id: p.id,
          kind: p.kind,
          weaponId: p.weaponId,
          t0: p.t0,
          endT: time,
          points: p.path,
        });
        active.splice(i, 1);
      }
    }

    if (lateSpawn.length > 0) {
      for (const child of lateSpawn) active.push(child);
      lateSpawn.length = 0;
    }

    // Spawn scheduled strikes
    for (let i = pending.length - 1; i >= 0; i--) {
      if (pending[i].due <= time + 1e-9) {
        const proj = pending[i].proj;
        proj.t0 = time;
        proj.path = [{ x: proj.x, y: proj.y }];
        active.push(proj);
        pending.splice(i, 1);
      }
    }

    // Step cats
    for (const cat of cats) {
      if (!cat.alive) continue;
      const evs = stepSimCat(terrain, cat, SIM_DT);
      for (const ev of evs) {
        if (ev.type === 'fallDamage') {
          hits.push({
            t: time,
            x: ev.x,
            y: ev.y - CAT_HEIGHT / 2,
            catRef: cat.ref,
            amount: ev.amount,
            kind: 'fall',
            killed: ev.killed,
          });
        } else if (ev.type === 'water') {
          hits.push({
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

    // Record cat motion
    for (const cat of cats) {
      addCatTrack(cat.ref, time, cat.x, cat.y);
    }

    const settled = cats.every((c) => !c.alive || c.grounded);
    if (active.length === 0 && pending.length === 0 && settled) {
      break;
    }
  }

  // finalize any projectiles still alive at cap
  for (const p of active) {
    if (!p.dead) {
      p.path.push({ x: p.x, y: p.y });
      trackList.push({ id: p.id, kind: p.kind, weaponId: p.weaponId, t0: p.t0, endT: time, points: p.path });
    }
  }
  active.length = 0;

  let lastEventT = 0;
  for (const e of explosions) lastEventT = Math.max(lastEventT, e.t);
  for (const h of hits) lastEventT = Math.max(lastEventT, h.t);
  for (const b of bounces) lastEventT = Math.max(lastEventT, b.t);
  for (const s of splashes) lastEventT = Math.max(lastEventT, s.t);
  for (const s of splits) lastEventT = Math.max(lastEventT, s.t);
  for (const tr of catTracks) {
    const tEnd = tr.t0 + Math.max(0, tr.points.length - 1) * SIM_DT;
    lastEventT = Math.max(lastEventT, tEnd);
  }

  const durationMs = Math.round(clamp(Math.max(lastEventT + 0.8, time + 0.2, 1.0) * 1000, 900, 12000));

  const finalCats: CatFinal[] = cats.map((c) => ({
    ref: c.ref,
    x: c.x,
    y: c.y,
    hp: c.hp,
    alive: c.alive,
    facing: c.facing,
  }));

  return {
    weaponId,
    shooterRef,
    durationMs,
    carves,
    projectiles: trackList,
    explosions,
    hits,
    catTracks,
    bounces,
    splashes,
    splits,
    finalCats,
  };
}

type SimPhysicsEvent =
  | { type: 'land'; x: number; y: number; amount: number; killed: boolean }
  | { type: 'fallDamage'; x: number; y: number; amount: number; killed: boolean }
  | { type: 'water'; x: number; y: number; amount: number; killed: boolean }
  | { type: 'jump'; x: number; y: number; amount: number; killed: boolean };

function stepSimCat(terrain: TerrainGrid, cat: SimCat, dt: number): SimPhysicsEvent[] {
  return stepCatPhysics(terrain, cat, dt) as SimPhysicsEvent[];
}

/** Lightweight trajectory preview used by the aiming UI (terrain only, no cats/damage). */
export function previewTrajectory(params: PreviewParams): Vec2[] {
  const def: WeaponDef = getWeapon(params.weaponId);
  if (def.aimMode === 'target') return [];
  const wind = params.wind;
  const power = clamp(params.power, 5, 100);
  const speed = speedForPower(def, power);
  const rad = (normalizeAngle(params.angleDeg) * Math.PI) / 180;
  let x = params.originX;
  let y = params.originY;
  let vx = Math.cos(rad) * speed;
  let vy = -Math.sin(rad) * speed;
  let fuse = def.fuse;
  let bounces = def.bounces;
  let age = 0;
  const points: Vec2[] = [{ x, y }];
  const maxSteps = 200;

  for (let step = 0; step < maxSteps; step++) {
    vx += wind * WIND_ACCEL_PER_UNIT * def.windFactor * SIM_DT;
    vy += def.gravity * SIM_DT;
    const dx = vx * SIM_DT;
    const dy = vy * SIM_DT;
    const dist = Math.hypot(dx, dy);
    const sub = Math.max(1, Math.ceil(dist / 4));
    let collided = false;
    let lastFreeX = x;
    let lastFreeY = y;
    for (let s = 0; s < sub; s++) {
      const nx = x + dx / sub;
      const ny = y + dy / sub;
      if (ny > WATER_Y + 10) {
        points.push({ x: nx, y: WATER_Y });
        return points;
      }
      if (nx < -40 || nx > WORLD_WIDTH + 40 || ny < -400) {
        return points;
      }
      if (params.terrain.isSolid(nx, ny)) {
        if (bounces > 0 && age > 0.03) {
          const n = terrainNormal(params.terrain, nx, ny);
          const refl = reflectVelocity(vx, vy, n, def.restitution, def.friction);
          vx = refl.x;
          vy = refl.y;
          x = lastFreeX + n.x;
          y = lastFreeY + n.y;
          bounces -= 1;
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
    if (collided) continue;
  }
  return points;
}

/** Deterministic wind roll for a turn. */
export function rollWind(rng: Rng): number {
  const raw = (rng() * 2 - 1) * 10;
  return clamp(Math.round(raw), -10, 10);
}
