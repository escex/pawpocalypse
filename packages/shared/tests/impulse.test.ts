import { describe, expect, it } from 'vitest';
import {
  CAT_MAX_SPEED,
  TerrainGrid,
  blastImpulseFalloff,
  clampCatVelocity,
  computeBlastImpulse,
  computeDirectImpulse,
  getImpulseProfile,
  mineBlastSpec,
  type BlastSpec,
} from '../src/index';

function blast(overrides: Partial<BlastSpec> = {}): BlastSpec {
  return {
    x: 400,
    y: 400,
    damage: 46,
    radius: 66,
    carveRadius: 58,
    knockback: 360,
    penetration: 1,
    roughness: 0.06,
    weaponId: 'zooka',
    kind: 'rocket',
    ...overrides,
  };
}

describe('V3 explosion impulse model', () => {
  it('gives different weapon identities distinct multipliers and lifts', () => {
    const zooka = getImpulseProfile('zooka');
    const cannon = getImpulseProfile('cannon');
    const claw = getImpulseProfile('clawshot');
    const vortex = getImpulseProfile('vortex');
    expect(cannon.mult).toBeGreaterThan(zooka.mult);
    expect(zooka.mult).toBeGreaterThan(claw.mult);
    expect(vortex.lift).toBeGreaterThan(zooka.lift);
    expect(getImpulseProfile('unknown-weapon')).toBeTruthy();
  });

  it('falls off with distance and stays stronger near the blast than at the edge', () => {
    expect(blastImpulseFalloff(0, 71)).toBe(1);
    const half = blastImpulseFalloff(35.5, 71);
    const edge = blastImpulseFalloff(70, 71);
    expect(half).toBeGreaterThan(edge);
    expect(edge).toBeGreaterThanOrEqual(0.3);
    expect(blastImpulseFalloff(200, 71)).toBeGreaterThanOrEqual(0.3);
  });

  it('produces substantially stronger, more vertical knockback than V2 for rockets', () => {
    const spec = blast();
    // cat level with blast to the right, close to the blast centre
    const result = computeBlastImpulse({ spec, catX: 405, catY: 400 });
    const oldVx = 360; // V2 radial center impulse
    const oldVy = -75; // V2 fixed upward pop
    expect(Math.abs(result.x)).toBeGreaterThan(oldVx * 1.25);
    expect(result.y).toBeLessThan(oldVy * 1.6);
    expect(Math.hypot(result.x, result.y)).toBeGreaterThan(Math.hypot(oldVx, oldVy) * 1.4);

    // edge target receives less impulse than a close target
    const near = computeBlastImpulse({ spec, catX: 430, catY: 400 });
    const far = computeBlastImpulse({ spec, catX: 465, catY: 400 });
    expect(Math.hypot(near.x, near.y)).toBeGreaterThan(Math.hypot(far.x, far.y));
    // outside radius is untouched
    expect(computeBlastImpulse({ spec, catX: 800, catY: 400 })).toEqual({ x: 0, y: 0, obstructed: false });
  });

  it('gives heavy weapons much higher impulse than small weapons and launches upward', () => {
    const catY = 400;
    const zooka = computeBlastImpulse({ spec: blast(), catX: 420, catY });
    const cannon = computeBlastImpulse({
      spec: blast({ radius: 150, carveRadius: 125, knockback: 680, weaponId: 'cannon', kind: 'cannon' }),
      catX: 420,
      catY,
    });
    const claw = computeBlastImpulse({
      spec: blast({ radius: 15, carveRadius: 11, damage: 9, knockback: 95, weaponId: 'clawshot', kind: 'pellet' }),
      catX: 410,
      catY,
    });
    expect(Math.hypot(cannon.x, cannon.y)).toBeGreaterThan(Math.hypot(zooka.x, zooka.y) * 1.8);
    expect(Math.hypot(zooka.x, zooka.y)).toBeGreaterThan(Math.hypot(claw.x, claw.y) * 2);
    // cat above a mine is thrown hard upward
    const mine = mineBlastSpec(400, 400);
    const above = computeBlastImpulse({ spec: mine, catX: 400, catY: 360 });
    expect(above.y).toBeLessThan(-300);
  });

  it('reduces impulse through terrain cover but still applies a strong impulse in the open', () => {
    const terrain = new TerrainGrid(800, 700);
    // solid wall between blast (300,300) and cat (500,300), within blast radius
    terrain.fillRect(390, 0, 410, 700, true, 3);
    const spec = blast({ x: 300, y: 300, radius: 300, carveRadius: 0 });
    const open = computeBlastImpulse({ spec, catX: 500, catY: 300 });
    const covered = computeBlastImpulse({ spec, catX: 500, catY: 300, terrain });
    expect(covered.obstructed).toBe(true);
    expect(open.obstructed).toBe(false);
    expect(Math.hypot(covered.x, covered.y)).toBeLessThan(Math.hypot(open.x, open.y) * 0.65);
    expect(Math.hypot(covered.x, covered.y)).toBeGreaterThan(50);
  });

  it('caps runaway velocities and handles direct hit impulses', () => {
    const capped = clampCatVelocity(4000, -4000);
    expect(Math.hypot(capped.vx, capped.vy)).toBeLessThanOrEqual(CAT_MAX_SPEED + 0.001);
    const small = clampCatVelocity(100, -200);
    expect(small).toEqual({ vx: 100, vy: -200 });
    const direct = computeDirectImpulse(360, 1, 0, 'zooka');
    expect(direct.x).toBeGreaterThan(360);
    expect(direct.y).toBeLessThan(-100);
    expect(computeDirectImpulse(0, 1, 0, 'zooka')).toEqual({ x: 0, y: 0, obstructed: false });
  });
});
