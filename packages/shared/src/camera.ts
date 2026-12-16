import { VIEW_HEIGHT, VIEW_WIDTH, WORLD_HEIGHT, WORLD_WIDTH } from './constants';

export interface CameraPoint {
  x: number;
  y: number;
}

/** Camera state in world coordinates: `(x, y)` is the centre of the view, `zoom` scales world→viewport. */
export interface CameraView {
  x: number;
  y: number;
  zoom: number;
}

export interface WorldBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ViewportRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const CAMERA_BASE_ZOOM = 0.85;
export const CAMERA_MIN_ZOOM = 0.45;
export const CAMERA_MAX_ZOOM = 1.35;
export const CAMERA_WHEEL_ZOOM_STEP = 0.08;
export const CAMERA_ZOOM_QUANTUM = 0.025;
export const CAMERA_FOLLOW_SPEED = 5.5;
export const CAMERA_ACTION_SPEED = 4.2;
export const CAMERA_ZOOM_SPEED = 3.0;
/** Fraction of the visible viewport on each side of the centre that forms the follow dead zone. */
export const CAMERA_DEADZONE_X = 0.12;
export const CAMERA_DEADZONE_Y = 0.12;

function clampNum(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function quantizeZoom(zoom: number): number {
  const clamped = clampNum(zoom, CAMERA_MIN_ZOOM, CAMERA_MAX_ZOOM);
  const q = Math.round(clamped / CAMERA_ZOOM_QUANTUM) * CAMERA_ZOOM_QUANTUM;
  return Math.round(clampNum(q, CAMERA_MIN_ZOOM, CAMERA_MAX_ZOOM) * 1000) / 1000;
}

/** Clamps a camera view's zoom and centre so the viewport never leaves the world. */
export function clampCameraView(
  view: CameraView,
  viewportW = VIEW_WIDTH,
  viewportH = VIEW_HEIGHT,
  worldW = WORLD_WIDTH,
  worldH = WORLD_HEIGHT,
): CameraView {
  const zoom = clampNum(view.zoom, CAMERA_MIN_ZOOM, CAMERA_MAX_ZOOM);
  const halfW = viewportW / (2 * zoom);
  const halfH = viewportH / (2 * zoom);
  const x = worldW <= halfW * 2 ? worldW / 2 : clampNum(view.x, halfW, worldW - halfW);
  const y = worldH <= halfH * 2 ? worldH / 2 : clampNum(view.y, halfH, worldH - halfH);
  return { x, y, zoom };
}

/** Smoothly moves current toward target with frame-rate independent exponential interpolation. */
export function smoothCamera(
  current: CameraView,
  target: CameraView,
  dt: number,
  opts: { posSpeed?: number; zoomSpeed?: number } = {},
): CameraView {
  const step = Math.max(0, dt);
  const posK = 1 - Math.exp(-(opts.posSpeed ?? CAMERA_FOLLOW_SPEED) * step);
  const zoomK = 1 - Math.exp(-(opts.zoomSpeed ?? CAMERA_ZOOM_SPEED) * step);
  return clampCameraView({
    x: current.x + (target.x - current.x) * posK,
    y: current.y + (target.y - current.y) * posK,
    zoom: current.zoom + (target.zoom - current.zoom) * zoomK,
  });
}

/**
 * Dead-zone follow target for the active cat. The camera stays still while the cat is inside the
 * dead zone and leads the cat when it approaches an edge, keeping it comfortably visible.
 */
export function followTarget(
  current: CameraView,
  cat: CameraPoint,
  desiredZoom: number,
  opts: {
    viewportW?: number;
    viewportH?: number;
    deadzoneX?: number;
    deadzoneY?: number;
  } = {},
): CameraView {
  const viewportW = opts.viewportW ?? VIEW_WIDTH;
  const viewportH = opts.viewportH ?? VIEW_HEIGHT;
  const dzx = opts.deadzoneX ?? CAMERA_DEADZONE_X;
  const dzy = opts.deadzoneY ?? CAMERA_DEADZONE_Y;
  const zoom = clampNum(desiredZoom, CAMERA_MIN_ZOOM, CAMERA_MAX_ZOOM);
  const halfDZx = (viewportW / zoom) * dzx;
  const halfDZy = (viewportH / zoom) * dzy;
  let x = current.x;
  let y = current.y;
  if (cat.x < current.x - halfDZx) x = cat.x + halfDZx;
  else if (cat.x > current.x + halfDZx) x = cat.x - halfDZx;
  if (cat.y < current.y - halfDZy) y = cat.y + halfDZy;
  else if (cat.y > current.y + halfDZy) y = cat.y - halfDZy;
  return clampCameraView({ x, y, zoom });
}

/**
 * Frames a world-space action bounding box while keeping the active cat connected to the action.
 * Returns a camera target whose zoom never exceeds the user's zoom and never leaves the safe range.
 */
export function frameAction(
  bounds: WorldBox,
  activeCat: CameraPoint | null,
  opts: {
    userZoom?: number;
    viewportW?: number;
    viewportH?: number;
    padding?: number;
    minZoom?: number;
  } = {},
): CameraView {
  const viewportW = opts.viewportW ?? VIEW_WIDTH;
  const viewportH = opts.viewportH ?? VIEW_HEIGHT;
  const userZoom = clampNum(opts.userZoom ?? CAMERA_BASE_ZOOM, CAMERA_MIN_ZOOM, CAMERA_MAX_ZOOM);
  const padding = opts.padding ?? 150;
  const minZoom = opts.minZoom ?? CAMERA_MIN_ZOOM;
  let minX = bounds.minX;
  let maxX = bounds.maxX;
  let minY = bounds.minY;
  let maxY = bounds.maxY;
  if (activeCat) {
    minX = Math.min(minX, activeCat.x);
    maxX = Math.max(maxX, activeCat.x);
    minY = Math.min(minY, activeCat.y);
    maxY = Math.max(maxY, activeCat.y);
  }
  const spanX = Math.max(1, maxX - minX + padding * 2);
  const spanY = Math.max(1, maxY - minY + padding * 2);
  const fitZoom = Math.min(viewportW / spanX, viewportH / spanY);
  const zoom = clampNum(Math.min(userZoom, fitZoom), Math.min(CAMERA_MIN_ZOOM, minZoom), userZoom);
  return clampCameraView({
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    zoom,
  });
}

/** Wheel zoom step (+deltaY = zoom out, -deltaY = zoom in). */
export function zoomByWheel(currentZoom: number, deltaY: number): number {
  const dir = deltaY < 0 ? 1 : deltaY > 0 ? -1 : 0;
  return quantizeZoom(currentZoom + dir * CAMERA_WHEEL_ZOOM_STEP);
}

/** World-space rectangle currently visible through the camera. */
export function viewportWorldRect(
  camera: CameraView,
  viewportW = VIEW_WIDTH,
  viewportH = VIEW_HEIGHT,
  worldW = WORLD_WIDTH,
  worldH = WORLD_HEIGHT,
): ViewportRect {
  const c = clampCameraView(camera, viewportW, viewportH, worldW, worldH);
  const width = Math.min(worldW, viewportW / c.zoom);
  const height = Math.min(worldH, viewportH / c.zoom);
  const x = clampNum(c.x - width / 2, 0, worldW - width);
  const y = clampNum(c.y - height / 2, 0, worldH - height);
  return { x, y, width, height };
}

export function worldToMinimap(
  worldX: number,
  worldY: number,
  mapW: number,
  mapH: number,
  worldW = WORLD_WIDTH,
  worldH = WORLD_HEIGHT,
): CameraPoint {
  return {
    x: clampNum(worldX / worldW, 0, 1) * mapW,
    y: clampNum(worldY / worldH, 0, 1) * mapH,
  };
}

export function minimapToWorld(
  mapX: number,
  mapY: number,
  mapW: number,
  mapH: number,
  worldW = WORLD_WIDTH,
  worldH = WORLD_HEIGHT,
): CameraPoint {
  const u = mapW > 0 ? clampNum(mapX / mapW, 0, 1) : 0;
  const v = mapH > 0 ? clampNum(mapY / mapH, 0, 1) : 0;
  return { x: u * worldW, y: v * worldH };
}

/** Projects a world point inside a camera's viewport (logical 1280×720 coordinates). */
export function worldToViewport(
  camera: CameraView,
  point: CameraPoint,
  viewportW = VIEW_WIDTH,
  viewportH = VIEW_HEIGHT,
): CameraPoint {
  return {
    x: (point.x - camera.x) * camera.zoom + viewportW / 2,
    y: (point.y - camera.y) * camera.zoom + viewportH / 2,
  };
}
