import { describe, expect, it } from 'vitest';
import {
  CAMERA_BASE_ZOOM,
  CAMERA_MAX_ZOOM,
  CAMERA_MIN_ZOOM,
  CAMERA_WHEEL_ZOOM_STEP,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  clampCameraView,
  followTarget,
  frameAction,
  minimapToWorld,
  quantizeZoom,
  smoothCamera,
  viewportWorldRect,
  worldToMinimap,
  worldToViewport,
  zoomByWheel,
} from '../src/index';

describe('V3 dynamic camera math', () => {
  it('keeps camera centres inside world bounds for any zoom', () => {
    expect(WORLD_WIDTH).toBeGreaterThanOrEqual(3200);
    expect(WORLD_HEIGHT).toBeGreaterThanOrEqual(1080);
    expect(VIEW_WIDTH).toBe(1280);
    expect(VIEW_HEIGHT).toBe(720);

    const topLeft = clampCameraView({ x: -500, y: -500, zoom: 1 });
    const halfW = VIEW_WIDTH / 2;
    const halfH = VIEW_HEIGHT / 2;
    expect(topLeft.x).toBe(halfW);
    expect(topLeft.y).toBe(halfH);
    const bottomRight = clampCameraView({ x: 99999, y: 99999, zoom: 1 });
    expect(bottomRight.x).toBe(WORLD_WIDTH - halfW);
    expect(bottomRight.y).toBe(WORLD_HEIGHT - halfH);
    // bounds shrink the allowed centre when zoomed out
    const zoomedOut = clampCameraView({ x: 0, y: 0, zoom: CAMERA_MIN_ZOOM });
    const halfW2 = VIEW_WIDTH / (2 * CAMERA_MIN_ZOOM);
    const halfH2 = VIEW_HEIGHT / (2 * CAMERA_MIN_ZOOM);
    expect(zoomedOut.x).toBeCloseTo(halfW2, 5);
    // at the minimum zoom the whole world height fits, so the camera stays vertically centred
    expect(halfH2).toBeGreaterThan(WORLD_HEIGHT / 2);
    expect(zoomedOut.y).toBeCloseTo(WORLD_HEIGHT / 2, 5);
    expect(clampCameraView({ x: 0, y: 0, zoom: 0.01 }).zoom).toBe(CAMERA_MIN_ZOOM);
    expect(clampCameraView({ x: 0, y: 0, zoom: 99 }).zoom).toBe(CAMERA_MAX_ZOOM);
  });

  it('follows the active cat with a dead zone and smooth interpolation', () => {
    const start = { x: 1600, y: 540, zoom: CAMERA_BASE_ZOOM };
    // small movement inside dead zone keeps the view still
    const inside = followTarget(start, { x: 1650, y: 560 }, start.zoom);
    expect(inside.x).toBe(start.x);
    expect(inside.y).toBe(start.y);
    // far movement pushes the target so the cat stays inside the view
    const far = followTarget(start, { x: 2500, y: 300 }, start.zoom);
    expect(far.x).toBeGreaterThan(start.x + 300);
    expect(far.y).toBeLessThan(start.y - 50);
    const view = worldToViewport({ ...start, x: far.x, y: far.y }, { x: 2500, y: 300 });
    expect(view.x).toBeGreaterThan(0);
    expect(view.x).toBeLessThan(VIEW_WIDTH);
    expect(view.y).toBeGreaterThan(0);
    expect(view.y).toBeLessThan(VIEW_HEIGHT);
    // smoothing approaches the target without a jump
    const next = smoothCamera(start, far, 1 / 60);
    expect(next.x).toBeGreaterThan(start.x);
    expect(next.x).toBeLessThan(far.x);
    expect(next.y).toBeLessThan(start.y);
    expect(next.y).toBeGreaterThan(far.y);
    let cur = start;
    for (let i = 0; i < 180; i++) cur = smoothCamera(cur, far, 1 / 60);
    expect(Math.abs(cur.x - far.x)).toBeLessThan(3);
    expect(Math.abs(cur.y - far.y)).toBeLessThan(3);
  });

  it('frames distant action and airborne characters with a valid zoom range', () => {
    const cat = { x: 300, y: 800 };
    // small action: keep the user zoom
    const small = frameAction({ minX: 340, minY: 760, maxX: 400, maxY: 820 }, cat, { userZoom: 0.9 });
    expect(small.zoom).toBe(0.9);
    // huge action far from the cat: zoom out, stay connected, remain within bounds/zoom limits
    const big = frameAction({ minX: 1600, minY: 200, maxX: 2800, maxY: 800 }, cat, { userZoom: 0.95 });
    expect(big.zoom).toBeLessThan(0.7);
    expect(big.zoom).toBeGreaterThanOrEqual(CAMERA_MIN_ZOOM);
    expect(big.zoom).toBeLessThanOrEqual(CAMERA_MAX_ZOOM);
    const rect = viewportWorldRect(big);
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.y).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(WORLD_WIDTH + 0.001);
    expect(rect.y + rect.height).toBeLessThanOrEqual(WORLD_HEIGHT + 0.001);
    // centre moves toward action rather than staying on the cat
    expect(big.x).toBeGreaterThan(cat.x + 500);
    // never zooms in beyond user zoom
    const tight = frameAction({ minX: 1580, minY: 520, maxX: 1620, maxY: 560 }, null, { userZoom: 0.8 });
    expect(tight.zoom).toBeLessThanOrEqual(0.8);
  });

  it('supports wheel zoom within safe quantized limits', () => {
    let z = CAMERA_BASE_ZOOM;
    expect(quantizeZoom(0.861)).toBe(0.85);
    const in1 = zoomByWheel(z, -100);
    expect(in1).toBeGreaterThan(z);
    expect(in1 - z).toBeCloseTo(CAMERA_WHEEL_ZOOM_STEP, 2);
    const out1 = zoomByWheel(in1, 100);
    expect(out1).toBeCloseTo(z, 1);
    for (let i = 0; i < 100; i++) z = zoomByWheel(z, -100);
    expect(z).toBe(CAMERA_MAX_ZOOM);
    for (let i = 0; i < 100; i++) z = zoomByWheel(z, 100);
    expect(z).toBe(CAMERA_MIN_ZOOM);
    expect(WorldSafeZoom(z)).toBe(true);
  });

  it('converts between minimap, world and viewport coordinates', () => {
    const mapW = 240;
    const mapH = 81;
    const p = worldToMinimap(1600, 540, mapW, mapH);
    expect(p.x).toBeCloseTo(120, 5);
    expect(p.y).toBeCloseTo(40.5, 5);
    const w = minimapToWorld(p.x, p.y, mapW, mapH);
    expect(w.x).toBeCloseTo(1600, 5);
    expect(w.y).toBeCloseTo(540, 5);
    // clicking edges clamps to world corners
    expect(minimapToWorld(-50, -50, mapW, mapH)).toEqual({ x: 0, y: 0 });
    expect(minimapToWorld(9999, 9999, mapW, mapH)).toEqual({ x: WORLD_WIDTH, y: WORLD_HEIGHT });
    const cam = { x: 1600, y: 540, zoom: 1 };
    const center = worldToViewport(cam, { x: 1600, y: 540 });
    expect(center.x).toBe(VIEW_WIDTH / 2);
    expect(center.y).toBe(VIEW_HEIGHT / 2);
    const off = worldToViewport(cam, { x: 1700, y: 440 });
    expect(off.x).toBe(VIEW_WIDTH / 2 + 100);
    expect(off.y).toBe(VIEW_HEIGHT / 2 - 100);
  });
});

function WorldSafeZoom(z: number): boolean {
  return z >= CAMERA_MIN_ZOOM && z <= CAMERA_MAX_ZOOM;
}
