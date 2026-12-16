import {
  AIR_CONTROL_ACCEL,
  AIR_CONTROL_MAX_SPEED,
  CAT_GRAVITY,
  CAT_HALF_WIDTH,
  CAT_HEIGHT,
  CAT_JUMP_HORIZONTAL_SPEED,
  CAT_JUMP_SPEED,
  CAT_WALK_SPEED,
  FALL_DAMAGE_MAX,
  FALL_DAMAGE_PER_PX,
  FALL_DAMAGE_THRESHOLD,
  GRAPPLE_MAX_SPEED,
  GRAPPLE_MIN_ROPE,
  GRAPPLE_PULL_ACCEL,
  GRAPPLE_RANGE,
  ICE_SLIDE_FRICTION,
  ICE_WALK_SPEED_MULT,
  IMPACT_DAMAGE_MAX,
  IMPACT_LAND_SPEED,
  IMPACT_WALL_SPEED,
  WATER_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants';
import { clampCatVelocity } from './impulse';
import type { TerrainGrid } from './terrain';
import type { GrappleResult, Vec2 } from './types';

export interface PhysicsCat {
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

export type CatPhysicsEventType = 'land' | 'fallDamage' | 'water' | 'jump' | 'impact';

export interface CatPhysicsEvent {
  type: CatPhysicsEventType;
  x: number;
  y: number;
  amount: number;
  killed: boolean;
}

export function catCenter(x: number, y: number): Vec2 {
  return { x, y: y - CAT_HEIGHT / 2 };
}

export function getMuzzle(x: number, y: number, angleDeg: number): Vec2 {
  const rad = (angleDeg * Math.PI) / 180;
  const cx = x;
  const cy = y - CAT_HEIGHT / 2 - 2;
  return { x: cx + Math.cos(rad) * 16, y: cy - Math.sin(rad) * 16 };
}

export function catCollides(terrain: TerrainGrid, x: number, y: number): boolean {
  const left = Math.floor(x - CAT_HALF_WIDTH + 0.001);
  const right = Math.floor(x + CAT_HALF_WIDTH - 0.001);
  const top = Math.floor(y - CAT_HEIGHT + 0.001);
  const bottom = Math.floor(y - 0.001);
  for (let py = top; py <= bottom; py++) {
    for (let px = left; px <= right; px++) {
      if (terrain.get(px, py) === 1) return true;
    }
  }
  return false;
}

export function catHasGround(terrain: TerrainGrid, x: number, y: number): boolean {
  const left = Math.floor(x - CAT_HALF_WIDTH + 0.001);
  const right = Math.floor(x + CAT_HALF_WIDTH - 0.001);
  const row = Math.floor(y);
  for (let px = left; px <= right; px++) {
    if (terrain.get(px, row) === 1) return true;
  }
  return false;
}

/** Material directly under the cat's feet (0 if none). Ice = 4. */
export function catGroundMaterial(terrain: TerrainGrid, x: number, y: number): number {
  const left = Math.floor(x - CAT_HALF_WIDTH + 0.001);
  let px = Math.floor(x);
  // prefer the material under the centre of the feet
  if (terrain.get(px, Math.floor(y)) === 1) return terrain.getMaterial(px, Math.floor(y));
  for (let x2 = left; x2 < left + CAT_HALF_WIDTH * 2; x2++) {
    if (terrain.get(x2, Math.floor(y)) === 1) return terrain.getMaterial(x2, Math.floor(y));
  }
  return 0;
}

export function isOnIce(terrain: TerrainGrid, cat: PhysicsCat): boolean {
  return cat.grounded && catGroundMaterial(terrain, cat.x, cat.y) === 4;
}

function clampCatX(x: number): number {
  const min = CAT_HALF_WIDTH + 2;
  const max = WORLD_WIDTH - CAT_HALF_WIDTH - 2;
  return x < min ? min : x > max ? max : x;
}

export function moveCatHorizontal(terrain: TerrainGrid, cat: PhysicsCat, dx: number, canStepUp: boolean): boolean {
  if (dx === 0) return false;
  const steps = Math.max(1, Math.ceil(Math.abs(dx) / 2));
  const step = dx / steps;
  let moved = false;
  for (let i = 0; i < steps; i++) {
    const nx = clampCatX(cat.x + step);
    if (!catCollides(terrain, nx, cat.y)) {
      cat.x = nx;
      moved = true;
      continue;
    }
    if (canStepUp) {
      let stepped = false;
      const maxLift = Math.min(6, Math.ceil(Math.abs(step)) + 3);
      for (let lift = 1; lift <= maxLift; lift++) {
        if (!catCollides(terrain, nx, cat.y - lift) && !catCollides(terrain, cat.x, cat.y - lift)) {
          cat.x = nx;
          cat.y -= lift;
          stepped = true;
          moved = true;
          break;
        }
      }
      if (stepped) continue;
    }
    cat.vx = 0;
    break;
  }
  return moved;
}

function followGroundAfterWalk(terrain: TerrainGrid, cat: PhysicsCat): void {
  if (cat.grounded && !catHasGround(terrain, cat.x, cat.y)) {
    let snapped = false;
    for (let drop = 1; drop <= 9; drop++) {
      if (!catCollides(terrain, cat.x, cat.y + drop) && catHasGround(terrain, cat.x, cat.y + drop)) {
        cat.y += drop;
        snapped = true;
        break;
      }
    }
    if (!snapped) {
      cat.grounded = false;
      cat.vy = 0;
      cat.fallStartY = cat.y;
    }
  }
}

/**
 * Attempts to walk the cat left/right. Depletes nothing here; the caller owns movement fuel.
 * Returns true when the cat actually changed x.
 */
export function walkCat(terrain: TerrainGrid, cat: PhysicsCat, dir: -1 | 1, dt: number): boolean {
  if (!cat.alive || !cat.grounded) return false;
  cat.facing = dir;
  cat.vx = 0;
  const dx = dir * CAT_WALK_SPEED * dt;
  const beforeX = cat.x;
  const moved = moveCatHorizontal(terrain, cat, dx, true);
  followGroundAfterWalk(terrain, cat);
  return moved && Math.abs(cat.x - beforeX) > 0.001;
}

/**
 * Slippery ice movement: accelerates toward walk speed with low responsiveness, then keeps sliding
 * with low friction when input stops (dir = 0). Returns true if the cat moved horizontally.
 */
export function slideCatOnIce(_terrain: TerrainGrid, cat: PhysicsCat, dir: -1 | 0 | 1, dt: number): boolean {
  if (!cat.alive || !cat.grounded) return false;
  const target = dir * CAT_WALK_SPEED * ICE_WALK_SPEED_MULT;
  if (dir !== 0) {
    cat.facing = dir;
    cat.vx += (target - cat.vx) * Math.min(1, dt * 5.5);
  } else {
    const dec = ICE_SLIDE_FRICTION * 12 * dt;
    if (Math.abs(cat.vx) <= dec) cat.vx = 0;
    else cat.vx -= Math.sign(cat.vx) * dec;
  }
  // Horizontal movement is performed by stepCatPhysics using cat.vx (grounded sliding).
  return Math.abs(cat.vx) > 1;
}

/** Directional jump: dirX = -1 left, 0 straight up, +1 right. */
export function tryJump(cat: PhysicsCat, dirX: -1 | 0 | 1 = 0): boolean {
  if (!cat.alive || !cat.grounded) return false;
  cat.grounded = false;
  cat.vy = -CAT_JUMP_SPEED;
  if (dirX !== 0) {
    cat.vx = dirX * CAT_JUMP_HORIZONTAL_SPEED;
    cat.facing = dirX;
  } else {
    cat.vx = 0;
  }
  cat.fallStartY = cat.y;
  return true;
}

/** Small horizontal acceleration while airborne (server consumes fuel for this). */
export function applyAirControl(cat: PhysicsCat, dir: -1 | 0 | 1, dt: number): boolean {
  if (!cat.alive || cat.grounded || dir === 0) return false;
  cat.vx = Math.max(-AIR_CONTROL_MAX_SPEED, Math.min(AIR_CONTROL_MAX_SPEED, cat.vx + dir * AIR_CONTROL_ACCEL * dt));
  cat.facing = dir;
  return true;
}

/** Casts a yarn grapple ray from the muzzle; returns the first solid pixel within range. */
export function resolveGrapple(terrain: TerrainGrid, originX: number, originY: number, angleDeg: number, range = GRAPPLE_RANGE): GrappleResult {
  const rad = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = -Math.sin(rad);
  const step = 4;
  let lastX = originX;
  let lastY = originY;
  for (let d = step; d <= range; d += step) {
    const x = originX + dx * d;
    const y = originY + dy * d;
    if (x < 4 || x > WORLD_WIDTH - 4 || y < 4 || y > WORLD_HEIGHT - 24) {
      return { hit: false, x: lastX, y: lastY, dist: d };
    }
    if (terrain.isSolid(x, y)) {
      return { hit: true, x, y, dist: d };
    }
    lastX = x;
    lastY = y;
  }
  return { hit: false, x: lastX, y: lastY, dist: range };
}

export interface GrapplePhysicsState {
  anchorX: number;
  anchorY: number;
  ropeLength: number;
  elapsed: number;
}

/**
 * Authoritative grapple pull physics (server tick). Pulls the cat toward the anchor with a
 * tightening rope + pendulum constraint, reusing normal terrain/wall collision. Cosmetic rope
 * rendering happens on clients; gameplay position stays server-owned.
 */
export function stepGrappleCat(terrain: TerrainGrid, cat: PhysicsCat, gs: GrapplePhysicsState, dt: number): { done: boolean; events: CatPhysicsEvent[] } {
  gs.elapsed += dt;
  if (!cat.alive) return { done: true, events: [] };
  const cx = cat.x;
  const cy = cat.y - CAT_HEIGHT / 2;
  let dx = gs.anchorX - cx;
  let dy = gs.anchorY - cy;
  let dist = Math.hypot(dx, dy);
  if (dist < 0.001) dist = 0.001;
  const nx = dx / dist;
  const ny = dy / dist;

  // Pull toward anchor
  cat.vx += nx * GRAPPLE_PULL_ACCEL * dt;
  cat.vy += ny * GRAPPLE_PULL_ACCEL * dt;

  // Rope constraint for swing feel: remove outward radial velocity when taut
  if (dist > gs.ropeLength) {
    const radial = cat.vx * nx + cat.vy * ny;
    if (radial < 0) {
      cat.vx -= radial * nx;
      cat.vy -= radial * ny;
    }
  }
  // Winch the rope shorter over time
  gs.ropeLength = Math.max(GRAPPLE_MIN_ROPE, Math.min(gs.ropeLength, dist) - 230 * dt);

  const sp = Math.hypot(cat.vx, cat.vy);
  if (sp > GRAPPLE_MAX_SPEED) {
    cat.vx *= GRAPPLE_MAX_SPEED / sp;
    cat.vy *= GRAPPLE_MAX_SPEED / sp;
  }

  // stepCatPhysics applies gravity + collision; keep cat airborne so upward pulls are not cancelled.
  cat.grounded = false;
  cat.fallStartY = cat.y;
  const events = stepCatPhysics(terrain, cat, dt);

  const nd = Math.hypot(gs.anchorX - cat.x, gs.anchorY - (cat.y - CAT_HEIGHT / 2));
  const done = nd < 26 || gs.elapsed > 1.35;
  return { done, events };
}

/**
 * Steps gravity, collisions, landing, fall damage and water death for a cat.
 * Mutates the cat and returns events that happened during this step.
 */
export function stepCatPhysics(terrain: TerrainGrid, cat: PhysicsCat, dt: number): CatPhysicsEvent[] {
  const events: CatPhysicsEvent[] = [];
  if (!cat.alive) return events;

  // Sensible velocity guard so powerful blast impulses stay stable.
  const capped = clampCatVelocity(cat.vx, cat.vy);
  cat.vx = capped.vx;
  cat.vy = capped.vy;

  if (cat.grounded) {
    if (!catHasGround(terrain, cat.x, cat.y)) {
      cat.grounded = false;
      cat.vy = 0;
      cat.fallStartY = cat.y;
    } else {
      cat.vy = 0;
      if (Math.abs(cat.vx) > 1 && catGroundMaterial(terrain, cat.x, cat.y) === 4) {
        // slippery ice: keep sliding with very low friction
        moveCatHorizontal(terrain, cat, cat.vx * dt, true);
        cat.vx *= Math.pow(0.985, dt * 60);
        followGroundAfterWalk(terrain, cat);
      } else if (Math.abs(cat.vx) > 1) {
        moveCatHorizontal(terrain, cat, cat.vx * dt, false);
        cat.vx *= 0.82;
        if (!catHasGround(terrain, cat.x, cat.y)) {
          cat.grounded = false;
          cat.vy = 0;
          cat.fallStartY = cat.y;
        }
      } else {
        cat.vx = 0;
      }
    }
  }

  if (!cat.grounded) {
    cat.vy = Math.min(cat.vy + CAT_GRAVITY * dt, 980);

    if (Math.abs(cat.vx) > 0.01) {
      const impactVx = Math.abs(cat.vx);
      const beforeX = cat.x;
      const wantedDx = cat.vx * dt;
      moveCatHorizontal(terrain, cat, wantedDx, false);
      const movedDx = cat.x - beforeX;
      if (impactVx > IMPACT_WALL_SPEED && Math.abs(movedDx) < Math.abs(wantedDx) * 0.35) {
        // Slammed into a cliff/wall while airborne.
        const dmg = Math.min(IMPACT_DAMAGE_MAX, Math.max(1, Math.round((impactVx - IMPACT_WALL_SPEED) / 16)));
        cat.hp = Math.max(0, cat.hp - dmg);
        const killed = cat.hp <= 0;
        if (killed) cat.alive = false;
        events.push({ type: 'impact', x: cat.x, y: cat.y, amount: dmg, killed });
      }
      cat.vx *= Math.pow(0.985, dt * 60);
      if (Math.abs(cat.vx) < 0.5) cat.vx = 0;
    }

    let remaining = Math.abs(cat.vy * dt);
    const dirY = Math.sign(cat.vy);
    while (remaining > 0) {
      const stepLen = Math.min(1, remaining);
      const ny = cat.y + dirY * stepLen;
      if (catCollides(terrain, cat.x, ny)) {
        if (dirY > 0) {
          const impactVy = cat.vy;
          let lo = cat.y;
          let hi = ny;
          for (let i = 0; i < 5; i++) {
            const mid = (lo + hi) / 2;
            if (catCollides(terrain, cat.x, mid)) hi = mid;
            else lo = mid;
          }
          cat.y = Math.round(lo);
          cat.grounded = true;
          cat.vy = 0;
          const fallDist = cat.y - cat.fallStartY;
          let killedByFall = false;
          if (fallDist > FALL_DAMAGE_THRESHOLD) {
            const dmg = Math.min(FALL_DAMAGE_MAX, Math.max(1, Math.round((fallDist - FALL_DAMAGE_THRESHOLD) * FALL_DAMAGE_PER_PX)));
            cat.hp = Math.max(0, cat.hp - dmg);
            killedByFall = cat.hp <= 0;
            if (killedByFall) cat.alive = false;
            events.push({ type: 'fallDamage', x: cat.x, y: cat.y, amount: dmg, killed: killedByFall });
          } else if (fallDist > 24) {
            events.push({ type: 'land', x: cat.x, y: cat.y, amount: 0, killed: false });
          }
          if (!killedByFall && impactVy > IMPACT_LAND_SPEED) {
            const impactDmg = Math.min(IMPACT_DAMAGE_MAX, Math.max(1, Math.round((impactVy - IMPACT_LAND_SPEED) / 12)));
            cat.hp = Math.max(0, cat.hp - impactDmg);
            const killed = cat.hp <= 0;
            if (killed) cat.alive = false;
            events.push({ type: 'impact', x: cat.x, y: cat.y, amount: impactDmg, killed });
          }
          cat.fallStartY = cat.y;
        } else {
          cat.vy = 0;
        }
        break;
      }
      cat.y = ny;
      remaining -= stepLen;
    }

    if (cat.y < cat.fallStartY) cat.fallStartY = cat.y;
  }

  if (cat.alive && cat.y > WATER_Y) {
    cat.alive = false;
    cat.hp = 0;
    cat.grounded = false;
    events.push({ type: 'water', x: cat.x, y: cat.y, amount: 0, killed: true });
  }

  return events;
}
