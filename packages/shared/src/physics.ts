import {
  CAT_GRAVITY,
  CAT_HALF_WIDTH,
  CAT_HEIGHT,
  CAT_JUMP_SPEED,
  CAT_WALK_SPEED,
  FALL_DAMAGE_MAX,
  FALL_DAMAGE_PER_PX,
  FALL_DAMAGE_THRESHOLD,
  WATER_Y,
  WORLD_WIDTH,
} from './constants';
import type { TerrainGrid } from './terrain';
import type { Vec2 } from './types';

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

export type CatPhysicsEventType = 'land' | 'fallDamage' | 'water' | 'jump';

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

function clampCatX(x: number): number {
  const min = CAT_HALF_WIDTH + 2;
  const max = WORLD_WIDTH - CAT_HALF_WIDTH - 2;
  return x < min ? min : x > max ? max : x;
}

function moveHorizontal(terrain: TerrainGrid, cat: PhysicsCat, dx: number, canStepUp: boolean): boolean {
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

/**
 * Attempts to walk the cat left/right. Depletes nothing here; the caller owns movement fuel.
 * Returns true when the cat actually changed x.
 */
export function walkCat(terrain: TerrainGrid, cat: PhysicsCat, dir: -1 | 1, dt: number): boolean {
  if (!cat.alive || !cat.grounded) return false;
  cat.facing = dir;
  const dx = dir * CAT_WALK_SPEED * dt;
  const beforeX = cat.x;
  const moved = moveHorizontal(terrain, cat, dx, true);
  // walk down gentle slopes / detect ledges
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
  return moved && Math.abs(cat.x - beforeX) > 0.001;
}

export function tryJump(cat: PhysicsCat): boolean {
  if (!cat.alive || !cat.grounded) return false;
  cat.grounded = false;
  cat.vy = -CAT_JUMP_SPEED;
  cat.fallStartY = cat.y;
  return true;
}

/**
 * Steps gravity, collisions, landing, fall damage and water death for a cat.
 * Mutates the cat and returns events that happened during this step.
 */
export function stepCatPhysics(terrain: TerrainGrid, cat: PhysicsCat, dt: number): CatPhysicsEvent[] {
  const events: CatPhysicsEvent[] = [];
  if (!cat.alive) return events;

  if (cat.grounded) {
    if (!catHasGround(terrain, cat.x, cat.y)) {
      cat.grounded = false;
      cat.vy = 0;
      cat.fallStartY = cat.y;
    } else {
      cat.vy = 0;
      if (Math.abs(cat.vx) > 1) {
        moveHorizontal(terrain, cat, cat.vx * dt, false);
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
      moveHorizontal(terrain, cat, cat.vx * dt, false);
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
          // find exact contact point between current y and ny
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
          if (fallDist > FALL_DAMAGE_THRESHOLD) {
            const dmg = Math.min(FALL_DAMAGE_MAX, Math.max(1, Math.round((fallDist - FALL_DAMAGE_THRESHOLD) * FALL_DAMAGE_PER_PX)));
            cat.hp = Math.max(0, cat.hp - dmg);
            const killed = cat.hp <= 0;
            if (killed) cat.alive = false;
            events.push({ type: 'fallDamage', x: cat.x, y: cat.y, amount: dmg, killed });
          } else if (fallDist > 24) {
            events.push({ type: 'land', x: cat.x, y: cat.y, amount: 0, killed: false });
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
