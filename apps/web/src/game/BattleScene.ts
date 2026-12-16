import Phaser from 'phaser';
import {
  CAMERA_ACTION_SPEED,
  CAMERA_BASE_ZOOM,
  CAMERA_FOLLOW_SPEED,
  CAMERA_ZOOM_SPEED,
  CAT_HEIGHT,
  CAT_MAX_HP,
  SIM_DT,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  WATER_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  applyCollapseRuns,
  carveCircle,
  clampCameraView,
  followTarget,
  frameAction,
  getCatSkin,
  getMuzzle,
  getTheme,
  getWeapon,
  isWeaponId,
  mulberry32,
  previewTrajectory,
  quantizeZoom,
  smoothCamera,
  teamColor,
  viewportWorldRect,
  zoomByWheel,
  type CameraView,
  type ViewportRect,
  type WorldBox,
  WEAPONS,
  type CarveOp,
  type CatEventMessage,
  type CatTrack,
  type CollapseRun,
  type ExplosionEvent,
  type HazardAdd,
  type HitEvent,
  type OutcomeWeaponId,
  type ProjectileTrack,
  type PropEvent,
  type RagdollEvent,
  type RoomState,
  type ShotMessage,
  type ShotOutcome,
  type TerrainGrid,
  type ThemeDef,
  type ThemeId,
  type Vec2,
  type VortexEvent,
} from '@pawpocalypse/shared';
import { CLOUD_DRIFT_SPEED, paintBackground } from '../art/background';
import { paintTerrain, paintTerrainRegion } from '../art/terrain';
import {
  catTextureKey,
  drawCatToCanvas,
  graveTextureKey,
  hazardMineTextureKey,
  projectileTextureKey,
  propTextureKey,
  registerBattleTextures,
  type CatExpression,
} from '../art/textures';
import { getBattleSession, type GameSession } from './session';

interface CatVisual {
  ref: string;
  playerId: string;
  catIndex: number;
  skinId: string;
  colorIndex: number;
  name: string;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  grave: Phaser.GameObjects.Image;
  renderX: number;
  renderY: number;
  targetX: number;
  targetY: number;
  prevX: number;
  prevY: number;
  phase: number;
  facing: number;
  alive: boolean;
  hp: number;
  angle: number;
  expression: CatExpression;
  hurtUntil: number;
  walking: number;
}

interface Blast {
  x: number;
  y: number;
  radius: number;
  age: number;
  dur: number;
  color: number;
  flash: number;
  style: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: number;
  gravity: number;
  drag: number;
}

interface PlaybackTrack {
  track: ProjectileTrack;
  sprite: Phaser.GameObjects.Image | null;
  spin: number;
}

interface PlaybackState {
  outcome: ShotOutcome;
  startMs: number;
  durationMs: number;
  cur: number;
  tracks: PlaybackTrack[];
  catTrackMap: Map<string, CatTrack[]>;
  sortedCarves: CarveOp[];
  carvesDone: number;
  collapsesDone: number;
  explosionsDone: number;
  hitsDone: number;
  bouncesDone: number;
  splashesDone: number;
  splitsDone: number;
  propEventsDone: number;
  hazardAddsDone: number;
  ragdollsDone: number;
}

interface RagdollVisual {
  ref: string;
  img: Phaser.GameObjects.Image;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  age: number;
  settled: boolean;
  settleTimer: number;
  seed: number;
  bounces: number;
}

interface PreviewHazard {
  kind: string;
  x: number;
  y: number;
  radius: number;
  turnsLeft: number;
  t: number;
  color: number;
}

interface PropVisual {
  img: Phaser.GameObjects.Image;
  kind: string;
  x: number;
  y: number;
}

interface WeatherParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  size: number;
  color: number;
  kind: string;
}

interface GrappleRope {
  ref: string;
  x: number;
  y: number;
}

const CAT_VISUAL_SCALE = 0.78;

function hexToNum(hex: string): number {
  return parseInt(hex.replace('#', ''), 16) || 0xffffff;
}

function easeOutCubic(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u;
}

function weaponColor(weaponId: OutcomeWeaponId | string): string {
  if (typeof weaponId === 'string' && isWeaponId(weaponId)) return WEAPONS[weaponId].color;
  switch (weaponId) {
    case 'barrel':
      return '#ff9a3c';
    case 'boomcrate':
      return '#ffd23f';
    case 'mine':
      return '#ff5d73';
    case 'hazard':
      return '#c79bff';
    default:
      return '#ffb347';
  }
}

function sampleProjectileTrack(track: ProjectileTrack, t: number): { x: number; y: number; dx: number; dy: number } | null {
  const pts = track.points;
  if (pts.length === 0) return null;
  if (t < track.t0 - 0.0001 || t > track.endT + 0.02) return null;
  const f = Math.max(0, (t - track.t0) / SIM_DT);
  const i = Math.min(pts.length - 1, Math.floor(f));
  const frac = Math.max(0, Math.min(1, f - i));
  const p0 = pts[i];
  const p1 = pts[Math.min(pts.length - 1, i + 1)];
  const prev = pts[Math.max(0, i - 1)];
  const span = Math.max(1, Math.min(pts.length - 1, i + 1) - Math.max(0, i - 1));
  return {
    x: p0.x + (p1.x - p0.x) * frac,
    y: p0.y + (p1.y - p0.y) * frac,
    dx: (p1.x - prev.x) / span,
    dy: (p1.y - prev.y) / span,
  };
}

function sampleCatTracks(tracks: CatTrack[], t: number): Vec2 | null {
  let result: Vec2 | null = null;
  for (const tr of tracks) {
    if (t < tr.t0) continue;
    const pts = tr.points;
    if (pts.length === 0) continue;
    const f = (t - tr.t0) / SIM_DT;
    if (f >= pts.length - 1) {
      result = pts[pts.length - 1];
      continue;
    }
    const i = Math.max(0, Math.floor(f));
    const frac = Math.max(0, Math.min(1, f - i));
    const p0 = pts[i];
    const p1 = pts[Math.min(pts.length - 1, i + 1)];
    result = { x: p0.x + (p1.x - p0.x) * frac, y: p0.y + (p1.y - p0.y) * frac };
  }
  return result;
}

export class BattleScene extends Phaser.Scene {
  private bgTex!: Phaser.Textures.CanvasTexture;
  private cloudTex!: Phaser.Textures.CanvasTexture;
  private terrainTex!: Phaser.Textures.CanvasTexture;
  private bgCtx!: CanvasRenderingContext2D;
  private cloudCtx!: CanvasRenderingContext2D;
  private terrainCtx!: CanvasRenderingContext2D;
  private cloudImage!: Phaser.GameObjects.Image;
  private waterG!: Phaser.GameObjects.Graphics;
  private hazardG!: Phaser.GameObjects.Graphics;
  private weatherG!: Phaser.GameObjects.Graphics;
  private fxG!: Phaser.GameObjects.Graphics;
  private previewG!: Phaser.GameObjects.Graphics;
  private worldG!: Phaser.GameObjects.Graphics;

  private ready = false;
  private booted = false;
  private terrainGrid: TerrainGrid | null = null;
  private theme: ThemeDef = getTheme('garden');
  private matchSeed = 1;
  private terrainRevision = 0;

  private cats = new Map<string, CatVisual>();
  private playback: PlaybackState | null = null;
  private overrides = new Map<string, Vec2>();
  private deadRefs = new Set<string>();
  private deadPositions = new Map<string, Vec2>();
  private blasts: Blast[] = [];
  private particles: Particle[] = [];
  private popups: Phaser.GameObjects.Text[] = [];
  private ragdolls: RagdollVisual[] = [];
  private previewHazards: PreviewHazard[] = [];
  private playbackRemovedMines = new Set<number>();
  private hiddenProps = new Set<number>();
  private propVisuals = new Map<number, PropVisual>();
  private weather: WeatherParticle[] = [];
  private screenFlash = 0;
  private flashColor = 0xffffff;
  private lastPhase = '';
  private previewCacheKey = '';
  private previewCacheTime = 0;
  private previewPoints: Vec2[] = [];
  private grappleRope: GrappleRope | null = null;
  private turnTime = 0;

  // V3 dynamic camera (local to this client; never touches authoritative state)
  private camRaw: CameraView = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, zoom: CAMERA_BASE_ZOOM };
  private camTarget: CameraView = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, zoom: CAMERA_BASE_ZOOM };
  private camApplied: CameraView = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, zoom: CAMERA_BASE_ZOOM };
  private userZoom = CAMERA_BASE_ZOOM;
  private cameraManual = false;
  private cameraPanning = false;
  private lastPanX = 0;
  private lastPanY = 0;
  private lastActiveRef = '';
  private cameraPrevPhase = '';

  constructor() {
    super('battle');
  }

  create(): void {
    registerBattleTextures(this);

    const bg = this.textures.createCanvas('bg', WORLD_WIDTH, WORLD_HEIGHT);
    const clouds = this.textures.createCanvas('bgClouds', WORLD_WIDTH, WORLD_HEIGHT);
    const terrain = this.textures.createCanvas('terrain', WORLD_WIDTH, WORLD_HEIGHT);
    if (!bg || !clouds || !terrain) throw new Error('Canvas textures unavailable');
    this.bgTex = bg;
    this.cloudTex = clouds;
    this.terrainTex = terrain;
    this.bgCtx = bg.getContext();
    this.cloudCtx = clouds.getContext();
    this.terrainCtx = terrain.getContext();

    this.add.image(0, 0, 'bg').setOrigin(0, 0).setDepth(0);
    this.cloudImage = this.add.image(0, 0, 'bgClouds').setOrigin(0, 0).setDepth(0.5);
    this.add.image(0, 0, 'terrain').setOrigin(0, 0).setDepth(2);

    this.waterG = this.add.graphics().setDepth(6);
    this.hazardG = this.add.graphics().setDepth(7);
    this.weatherG = this.add.graphics().setDepth(8);
    this.fxG = this.add.graphics().setDepth(9);
    this.previewG = this.add.graphics().setDepth(10);
    this.worldG = this.add.graphics().setDepth(11);

    // The camera looks into the large world through a fixed 1280x720 logical viewport.
    const cam = this.cameras.main;
    cam.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.applyCameraView(clampCameraView({ x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, zoom: CAMERA_BASE_ZOOM }));
    const frame = this.add.graphics().setDepth(1);
    frame.lineStyle(8, 0x4a3a78, 1);
    frame.strokeRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    frame.lineStyle(3, 0x0d091c, 1);
    frame.strokeRect(-1.5, -1.5, WORLD_WIDTH + 3, WORLD_HEIGHT + 3);

    this.input.mouse?.disableContextMenu();
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (this.cameraPanning) {
        const dx = pointer.x - this.lastPanX;
        const dy = pointer.y - this.lastPanY;
        this.lastPanX = pointer.x;
        this.lastPanY = pointer.y;
        this.panCameraByScreenDelta(dx, dy);
        return;
      }
      getBattleSession()?.onPointerMove(pointer.worldX, pointer.worldY);
    });
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (pointer.rightButtonDown() || pointer.middleButtonDown()) {
        this.cameraPanning = true;
        this.cameraManual = true;
        this.lastPanX = pointer.x;
        this.lastPanY = pointer.y;
        (pointer.event as unknown as { preventDefault?: () => void })?.preventDefault?.();
      }
    });
    const stopPan = () => {
      this.cameraPanning = false;
    };
    this.input.on('pointerup', stopPan);
    this.input.on('pointerupoutside', stopPan);
    this.input.on('wheel', (pointer: Phaser.Input.Pointer, _objects: unknown, _dx: number, dy: number) => {
      const ev = pointer.event as unknown as { shiftKey?: boolean; preventDefault?: () => void } | undefined;
      if (ev?.shiftKey) {
        getBattleSession()?.onWheel(dy);
      } else {
        this.zoomCameraByWheel(dy);
        ev?.preventDefault?.();
      }
    });

    this.lastPhase = '';
    this.ready = false;
    this.booted = true;
  }

  isBooted(): boolean {
    return this.booted;
  }

  // ---------------------------------------------------------------------------
  // V3 camera controls & queries (independent per client)
  // ---------------------------------------------------------------------------

  private applyCameraView(view: CameraView): void {
    const applied = clampCameraView({
      x: Math.round(view.x),
      y: Math.round(view.y),
      zoom: quantizeZoom(view.zoom),
    });
    this.camApplied = applied;
    const cam = this.cameras.main;
    cam.setZoom(applied.zoom);
    cam.centerOn(applied.x, applied.y);
  }

  private panCameraByScreenDelta(dx: number, dy: number): void {
    const z = this.camRaw.zoom;
    const next = clampCameraView({ x: this.camRaw.x - dx / z, y: this.camRaw.y - dy / z, zoom: this.camRaw.zoom });
    this.camRaw = next;
    this.camTarget = next;
    this.applyCameraView(next);
  }

  zoomCameraByWheel(deltaY: number): void {
    this.userZoom = zoomByWheel(this.userZoom, deltaY);
    if (this.cameraManual) {
      this.camTarget = clampCameraView({ x: this.camTarget.x, y: this.camTarget.y, zoom: this.userZoom });
    } else {
      this.camTarget = clampCameraView({ x: this.camTarget.x, y: this.camTarget.y, zoom: this.userZoom });
    }
  }

  /** Minimap click: move the camera to a world point and pause auto-follow until reset/action. */
  focusWorldPoint(worldX: number, worldY: number): void {
    this.cameraManual = true;
    this.camTarget = clampCameraView({ x: worldX, y: worldY, zoom: this.userZoom });
  }

  /** Reset camera to the active cat and restore the default zoom/follow mode. */
  resetCamera(): void {
    this.cameraManual = false;
    this.cameraPanning = false;
    this.userZoom = CAMERA_BASE_ZOOM;
    const active = this.getActiveCameraPoint();
    if (active) {
      this.camTarget = clampCameraView({ x: active.x, y: active.y, zoom: this.userZoom });
    } else {
      this.camTarget = clampCameraView({ x: this.camTarget.x, y: this.camTarget.y, zoom: this.userZoom });
    }
  }

  /** Current visible world rectangle (used to draw the minimap viewport indicator). */
  getViewportWorldRect(): ViewportRect {
    return viewportWorldRect(this.camApplied, VIEW_WIDTH, VIEW_HEIGHT, WORLD_WIDTH, WORLD_HEIGHT);
  }

  getCameraView(): CameraView {
    return { ...this.camApplied };
  }

  private getActiveCameraPoint(): { x: number; y: number } | null {
    const state = getBattleSession()?.getState();
    if (!state) return null;
    let visual = this.cats.get(`${state.activePlayerId}#${state.activeCatIndex}`);
    if (!visual && state.phase === 'gameover') {
      const winner = state.players.get(state.winnerId);
      if (winner) {
        for (let i = 0; i < winner.cats.length; i++) {
          const v = this.cats.get(`${winner.id}#${i}`);
          if (v && v.alive) {
            visual = v;
            break;
          }
        }
      }
    }
    if (!visual) return null;
    return { x: visual.renderX, y: visual.renderY - 20 };
  }

  private updateCamera(state: RoomState, dt: number): void {
    const phase = state.phase;
    const activeRef = state.activePlayerId ? `${state.activePlayerId}#${state.activeCatIndex}` : '';
    const activePoint = this.getActiveCameraPoint();

    if (activeRef && activeRef !== this.lastActiveRef) {
      this.cameraManual = false;
      this.lastActiveRef = activeRef;
      this.userZoom = clampCameraView({ x: 0, y: 0, zoom: this.userZoom }).zoom;
      if (activePoint) {
        this.camTarget = clampCameraView({ x: activePoint.x, y: activePoint.y, zoom: this.userZoom });
        if (this.cameraPrevPhase === '') {
          // First framing of a new match snaps directly; later turns smoothly transition.
          this.camRaw = this.camTarget;
        }
      }
    }
    // When an action resolves, return to the active character.
    if (this.cameraPrevPhase === 'resolving' && phase !== 'resolving') {
      this.cameraManual = false;
      this.camTarget = clampCameraView({ x: this.camTarget.x, y: this.camTarget.y, zoom: this.userZoom });
    }
    this.cameraPrevPhase = phase;

    if (this.cameraManual) {
      this.camTarget = clampCameraView({ x: this.camTarget.x, y: this.camTarget.y, zoom: this.userZoom });
      this.camRaw = smoothCamera(this.camRaw, this.camTarget, dt, { posSpeed: 8, zoomSpeed: CAMERA_ZOOM_SPEED });
      this.applyCameraView(this.camRaw);
      return;
    }

    const focus = activePoint ?? { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 };
    if (this.playback && phase === 'resolving') {
      const bounds = this.computeActionBounds(focus);
      const target = frameAction(bounds, focus, {
        userZoom: this.userZoom,
        viewportW: VIEW_WIDTH,
        viewportH: VIEW_HEIGHT,
        padding: 140,
      });
      this.camTarget = target;
      this.camRaw = smoothCamera(this.camRaw, target, dt, {
        posSpeed: CAMERA_ACTION_SPEED,
        zoomSpeed: CAMERA_ZOOM_SPEED,
      });
    } else {
      const target = followTarget(this.camRaw, focus, this.userZoom, {
        viewportW: VIEW_WIDTH,
        viewportH: VIEW_HEIGHT,
      });
      this.camTarget = target;
      this.camRaw = smoothCamera(this.camRaw, target, dt, {
        posSpeed: CAMERA_FOLLOW_SPEED,
        zoomSpeed: 2.6,
      });
    }
    this.applyCameraView(this.camRaw);
  }

  /** World-space bounds of the current playback action + active cat. */
  private computeActionBounds(active: { x: number; y: number }): WorldBox {
    const bounds: WorldBox = { minX: active.x, maxX: active.x, minY: active.y, maxY: active.y };
    const add = (x: number, y: number, pad = 0): void => {
      bounds.minX = Math.min(bounds.minX, x - pad);
      bounds.maxX = Math.max(bounds.maxX, x + pad);
      bounds.minY = Math.min(bounds.minY, y - pad);
      bounds.maxY = Math.max(bounds.maxY, y + pad);
    };
    const pb = this.playback;
    if (!pb) return bounds;
    const cur = pb.cur;
    for (const pt of pb.tracks) {
      const pos = sampleProjectileTrack(pt.track, cur);
      if (pos) add(pos.x, pos.y, 26);
    }
    for (const ev of pb.outcome.explosions ?? []) {
      if (ev.t <= cur && cur - ev.t <= 0.75) add(ev.x, ev.y, Math.max(24, ev.radius * 0.55));
    }
    for (const pos of this.overrides.values()) add(pos.x, pos.y, 30);
    return bounds;
  }

  // ---------------------------------------------------------------------------
  // Match setup / terrain sync
  // ---------------------------------------------------------------------------

  beginMatch(terrain: TerrainGrid, seed: number, themeId: ThemeId): void {
    if (!this.bgCtx) return;
    this.terrainGrid = terrain;
    this.matchSeed = seed;
    this.theme = getTheme(themeId);
    this.terrainRevision++;

    this.clearPlayback();
    this.cats.forEach((v) => this.destroyCatVisual(v));
    this.cats.clear();
    this.overrides.clear();
    this.deadRefs.clear();
    this.deadPositions.clear();
    this.blasts = [];
    this.particles = [];
    this.previewHazards = [];
    this.playbackRemovedMines.clear();
    this.hiddenProps.clear();
    this.propVisuals.forEach((p) => p.img.destroy());
    this.propVisuals.clear();
    this.ragdolls.forEach((r) => r.img.destroy());
    this.ragdolls = [];
    this.screenFlash = 0;
    this.grappleRope = null;
    for (const p of this.popups) p.destroy();
    this.popups = [];
    this.previewCacheKey = '';

    paintBackground(this.bgCtx, this.cloudCtx, this.theme, seed, terrain);
    paintTerrain(this.terrainCtx, terrain, this.theme);
    this.bgTex.refresh();
    this.cloudTex.refresh();
    this.terrainTex.refresh();
    this.initWeather();
    // Reset the local camera for the new match; the first update snaps to the first active cat.
    this.userZoom = CAMERA_BASE_ZOOM;
    this.cameraManual = false;
    this.cameraPanning = false;
    this.lastActiveRef = '';
    this.cameraPrevPhase = '';
    this.camRaw = clampCameraView({ x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, zoom: CAMERA_BASE_ZOOM });
    this.camTarget = { ...this.camRaw };
    this.applyCameraView(this.camRaw);
    this.lastPhase = 'playing';
    this.ready = true;
  }

  /** Rebuilds the terrain canvas from the local TerrainGrid (used after live server terrain deltas). */
  refreshTerrain(): void {
    if (!this.ready || !this.terrainGrid) return;
    paintTerrain(this.terrainCtx, this.terrainGrid, this.theme);
    this.terrainTex.refresh();
    this.terrainRevision++;
    this.previewCacheKey = '';
  }

  private initWeather(): void {
    const rng = mulberry32((this.matchSeed ^ 0x5eed) >>> 0);
    const count = 86;
    const kind = this.theme.weather;
    const palette: Record<string, number[]> = {
      petals: [0xffb7d5, 0xffd9e8, 0xa6ef6e, 0xffffff],
      sparks: [0xffe067, 0xffb347, 0xfff3b8],
      snow: [0xffffff, 0xdcefff, 0xbfe4ff],
      embers: [0xffb347, 0xff7a3d, 0xffe067],
      steam: [0xfff3e0, 0xffffff],
    };
    const colors = palette[kind] ?? palette.petals;
    this.weather = [];
    for (let i = 0; i < count; i++) {
      this.weather.push({
        x: rng() * WORLD_WIDTH,
        y: rng() * WORLD_HEIGHT,
        vx: (kind === 'steam' || kind === 'embers' ? (rng() - 0.5) * 14 : -12 - rng() * 26),
        vy: kind === 'embers' || kind === 'steam' ? -14 - rng() * 26 : 16 + rng() * 34,
        phase: rng() * 6.28,
        size: kind === 'steam' ? 6 + Math.floor(rng() * 6) : 2 + Math.floor(rng() * 3),
        color: colors[Math.floor(rng() * colors.length)],
        kind,
      });
    }
  }

  private clearPlayback(): void {
    if (!this.playback) return;
    for (const pt of this.playback.tracks) {
      pt.sprite?.destroy();
      pt.sprite = null;
    }
    this.playback = null;
  }

  private destroyCatVisual(v: CatVisual): void {
    v.sprite.destroy();
    v.label.destroy();
    v.grave.destroy();
  }

  private setCatExpression(v: CatVisual, expr: CatExpression): void {
    if (v.expression === expr) return;
    v.expression = expr;
    v.sprite.setTexture(catTextureKey(v.skinId, v.colorIndex, expr));
  }

  private ensureCatVisual(ref: string, playerId: string, catIndex: number, skinId: string, colorIndex: number, name: string, x: number, y: number, facing: number, alive: boolean, hp: number): CatVisual {
    let v = this.cats.get(ref);
    const skin = getCatSkin(skinId);
    const team = teamColor(colorIndex);
    if (!v) {
      const phase = (catIndex * 1.7 + playerId.length * 0.61) % 6.28;
      const sprite = this.add
        .image(x, y, catTextureKey(skin.id, colorIndex))
        .setOrigin(0.5, 48 / 52)
        .setScale(CAT_VISUAL_SCALE)
        .setDepth(5);
      const label = this.add
        .text(x, y - 58, name, {
          fontFamily: 'Trebuchet MS, Verdana, sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color: team.hex,
          stroke: '#0b0718',
          strokeThickness: 4,
        })
        .setOrigin(0.5, 0.5)
        .setDepth(12);
      const grave = this.add
        .image(x, y, graveTextureKey(colorIndex))
        .setOrigin(0.5, 0.88)
        .setScale(0.85)
        .setDepth(4)
        .setVisible(false);
      v = {
        ref,
        playerId,
        catIndex,
        skinId: skin.id,
        colorIndex,
        name,
        sprite,
        label,
        grave,
        renderX: x,
        renderY: y,
        targetX: x,
        targetY: y,
        prevX: x,
        prevY: y,
        phase,
        facing,
        alive,
        hp,
        angle: 0,
        expression: 'normal',
        hurtUntil: 0,
        walking: 0,
      };
      this.cats.set(ref, v);
    } else if (v.skinId !== skin.id || v.colorIndex !== colorIndex) {
      v.skinId = skin.id;
      v.colorIndex = colorIndex;
      v.sprite.setTexture(catTextureKey(skin.id, colorIndex, v.expression));
      v.grave.setTexture(graveTextureKey(colorIndex));
      v.label.setColor(team.hex);
    }
    if (v.name !== name) {
      v.name = name;
      v.label.setText(name);
    }
    v.alive = alive;
    v.hp = hp;
    v.facing = facing;
    return v;
  }

  // ---------------------------------------------------------------------------
  // Shot playback
  // ---------------------------------------------------------------------------

  playShot(msg: ShotMessage): void {
    if (!this.ready) return;
    this.clearPlayback();
    const outcome = msg.outcome;
    const catTrackMap = new Map<string, CatTrack[]>();
    for (const tr of outcome.catTracks) {
      const list = catTrackMap.get(tr.catRef);
      if (list) list.push(tr);
      else catTrackMap.set(tr.catRef, [tr]);
    }
    this.overrides.clear();
    this.deadRefs.clear();
    this.previewHazards = [];
    this.playbackRemovedMines.clear();
    this.hiddenProps.clear();
    const tracks: PlaybackTrack[] = outcome.projectiles.map((track) => ({ track, sprite: null, spin: 0 }));
    const sortedCarves = (outcome.carves ?? []).slice().sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
    this.playback = {
      outcome,
      startMs: performance.now(),
      durationMs: outcome.durationMs,
      cur: 0,
      tracks,
      catTrackMap,
      sortedCarves,
      carvesDone: 0,
      collapsesDone: 0,
      explosionsDone: 0,
      hitsDone: 0,
      bouncesDone: 0,
      splashesDone: 0,
      splitsDone: 0,
      propEventsDone: 0,
      hazardAddsDone: 0,
      ragdollsDone: 0,
    };
    for (const id of outcome.hazardRemoves ?? []) this.playbackRemovedMines.add(id);
    // Firing takes over the local camera to follow the shot; manual pans are cancelled.
    this.cameraManual = false;
    this.cameraPanning = false;
    const weaponId = outcome.weaponId;
    if (typeof weaponId === 'string' && isWeaponId(weaponId)) {
      getBattleSession()?.sound.shoot(weaponId);
    }
    if (weaponId === 'cannon') {
      this.screenFlash = 0.25;
      this.flashColor = 0xfff3b8;
      if (getBattleSession()?.isShakeEnabled()) this.cameras.main.shake(260, 0.006);
    }
  }

  private applyCarveOp(op: CarveOp): void {
    if (!this.terrainGrid) return;
    carveCircle(this.terrainGrid, op.x, op.y, op.r, op.penetration ?? 1, op.roughness ?? 0);
    const reach = op.r * 1.3 * (1 + (op.roughness ?? 0)) + 4;
    paintTerrainRegion(this.terrainCtx, this.terrainGrid, this.theme, op.x - reach, op.y - reach, op.x + reach, op.y + reach);
    this.terrainTex.refresh();
    this.terrainRevision++;
  }

  private applyCollapse(runs: CollapseRun[], t: number): void {
    if (!this.terrainGrid || runs.length === 0) return;
    let minX = WORLD_WIDTH;
    let maxX = 0;
    let minY = WORLD_HEIGHT;
    let maxY = 0;
    for (const r of runs) {
      minX = Math.min(minX, r.x0);
      maxX = Math.max(maxX, r.x1);
      minY = Math.min(minY, r.y);
      maxY = Math.max(maxY, r.y);
    }
    applyCollapseRuns(this.terrainGrid, runs);
    paintTerrainRegion(this.terrainCtx, this.terrainGrid, this.theme, minX - 2, minY - 2, maxX + 3, maxY + 3);
    this.terrainTex.refresh();
    this.terrainRevision++;
    // dust + debris burst along the collapsed structure
    const step = Math.max(1, Math.floor(runs.length / 10));
    for (let i = 0; i < runs.length; i += step) {
      const r = runs[i];
      const cx = (r.x0 + r.x1) / 2;
      this.spawnBurst(cx, r.y, 4, ['#c49a68', '#8a6a4a', '#e5c9a0', this.theme.particle], 110, 0.7, 4, 40);
    }
    getBattleSession()?.sound.collapse();
    if (getBattleSession()?.isShakeEnabled()) this.cameras.main.shake(180, 0.004);
    void t;
  }

  private advancePlayback(_state: RoomState, nowMs: number): void {
    const pb = this.playback;
    if (!pb) return;
    const elapsedMs = nowMs - pb.startMs;
    const cur = Math.min(elapsedMs / 1000, pb.durationMs / 1000 + 0.12);
    pb.cur = cur;
    const outcome = pb.outcome;
    const session = getBattleSession();

    while (pb.carvesDone < pb.sortedCarves.length && (pb.sortedCarves[pb.carvesDone].t ?? 0) <= cur) {
      this.applyCarveOp(pb.sortedCarves[pb.carvesDone++]);
    }
    while (pb.collapsesDone < (outcome.collapses?.length ?? 0) && outcome.collapses[pb.collapsesDone].t <= cur) {
      const ev = outcome.collapses[pb.collapsesDone++];
      this.applyCollapse(ev.runs, ev.t);
    }
    while (pb.explosionsDone < outcome.explosions.length && outcome.explosions[pb.explosionsDone].t <= cur) {
      const ev = outcome.explosions[pb.explosionsDone++];
      this.explosionVisual(ev);
    }
    while (pb.bouncesDone < outcome.bounces.length && outcome.bounces[pb.bouncesDone].t <= cur) {
      const ev = outcome.bounces[pb.bouncesDone++];
      session?.sound.bounce();
      this.spawnBurst(ev.x, ev.y, 4, ['#ffe6a8', '#ffffff', this.theme.particle], 70, 0.3, 2);
    }
    while (pb.splitsDone < outcome.splits.length && outcome.splits[pb.splitsDone].t <= cur) {
      const ev = outcome.splits[pb.splitsDone++];
      session?.sound.split();
      this.spawnBurst(ev.x, ev.y, 14, ['#c49a68', '#7c5a34', '#e5c9a0', '#ffffff'], 150, 0.5, 4);
    }
    while (pb.splashesDone < outcome.splashes.length && outcome.splashes[pb.splashesDone].t <= cur) {
      const ev = outcome.splashes[pb.splashesDone++];
      this.splashVisual(ev.x, ev.y);
    }
    while (pb.propEventsDone < (outcome.propEvents?.length ?? 0) && outcome.propEvents[pb.propEventsDone].t <= cur) {
      const ev = outcome.propEvents[pb.propEventsDone++];
      this.propDestroyedVisual(ev);
    }
    while (pb.hazardAddsDone < (outcome.hazardAdds?.length ?? 0) && outcome.hazardAdds[pb.hazardAddsDone].t <= cur) {
      const ev = outcome.hazardAdds[pb.hazardAddsDone++];
      this.hazardAddedVisual(ev, cur);
    }
    while (pb.ragdollsDone < (outcome.ragdolls?.length ?? 0) && outcome.ragdolls[pb.ragdollsDone].t <= cur) {
      const ev = outcome.ragdolls[pb.ragdollsDone++];
      this.spawnRagdoll(ev);
    }
    while (pb.hitsDone < outcome.hits.length && outcome.hits[pb.hitsDone].t <= cur) {
      const ev = outcome.hits[pb.hitsDone++];
      this.hitVisual(ev, _state);
    }

    // Cat motion overrides
    pb.catTrackMap.forEach((tracks, ref) => {
      const pos = sampleCatTracks(tracks, cur);
      if (pos) {
        this.overrides.set(ref, pos);
        const v = this.cats.get(ref);
        if (v) {
          v.renderX = pos.x;
          v.renderY = pos.y;
        }
      }
    });

    // Projectile sprites
    for (const pt of pb.tracks) {
      const tr = pt.track;
      const pos = sampleProjectileTrack(tr, cur);
      if (!pos) {
        if (pt.sprite) {
          pt.sprite.destroy();
          pt.sprite = null;
        }
        continue;
      }
      if (!pt.sprite) {
        pt.sprite = this.add.image(pos.x, pos.y, projectileTextureKey(tr.kind)).setDepth(8);
        const scaleByKind: Record<string, number> = {
          rocket: 1.3,
          yarn: 1.25,
          hairball: 1.25,
          clusterlet: 0.95,
          laser: 1.3,
          strike: 1.15,
          pellet: 0.85,
          tunatin: 1.15,
          merang: 1.25,
          drill: 1.35,
          cloud: 1.25,
          napalm: 1.35,
          vortex: 1.25,
          cannon: 1.9,
          mine: 1.1,
        };
        pt.sprite.setScale(scaleByKind[tr.kind] ?? 1.1);
        if (tr.weaponId === 'barrage') pt.sprite.setTint(0x9fe8ff);
        if (tr.weaponId === 'catnip') pt.sprite.setTint(0xc8ffb8);
      }
      pt.sprite.setPosition(pos.x, pos.y);
      const spinFast = tr.kind === 'merang';
      if (tr.kind === 'rocket' || tr.kind === 'laser' || tr.kind === 'drill' || tr.kind === 'napalm' || tr.kind === 'cannon' || tr.kind === 'pellet') {
        pt.sprite.setRotation(Math.atan2(pos.dy, pos.dx));
      } else if (tr.kind === 'vortex') {
        pt.spin += 0.3;
        pt.sprite.setRotation(pt.spin);
        pt.sprite.setScale(1.25 + Math.sin(pt.spin * 2) * 0.12);
      } else {
        pt.spin += spinFast ? 0.55 : 0.22;
        pt.sprite.setRotation(tr.kind === 'strike' ? Math.sin(pt.spin * 0.6) * 0.25 : pt.spin);
      }
    }

    if (elapsedMs >= pb.durationMs + 40) this.finishPlayback();
  }

  private finishPlayback(): void {
    const pb = this.playback;
    if (!pb) return;
    for (const pt of pb.tracks) {
      pt.sprite?.destroy();
      pt.sprite = null;
    }
    this.playback = null;
    this.lastPhase = 'resolving';
  }

  private sfx() {
    return getBattleSession()?.sound;
  }

  private explosionVisual(ev: ExplosionEvent): void {
    const session = getBattleSession();
    const style = ev.weaponId === 'cannon' ? 'cannon' : ev.weaponId === 'napalm' ? 'fire' : ev.weaponId === 'vortex' ? 'vortex' : ev.kind === 'barrel' || ev.kind === 'boomcrate' || ev.weaponId === 'mine' ? 'metal' : ev.weaponId === 'cloud' ? 'cloud' : 'normal';
    const colorHex = weaponColor(ev.weaponId);
    const color = hexToNum(colorHex);
    const radiusScale = style === 'cannon' ? 1.2 : 1.08;
    this.blasts.push({
      x: ev.x,
      y: ev.y,
      radius: Math.max(18, ev.radius * radiusScale),
      age: 0,
      dur: style === 'cannon' ? 0.85 : 0.55,
      color,
      flash: hexToNum(style === 'vortex' ? '#d8c8ff' : style === 'fire' ? '#fff0b8' : '#fff3b8'),
      style,
    });
    if (style === 'cannon') {
      this.blasts.push({ x: ev.x, y: ev.y, radius: ev.radius * 1.45, age: -0.08, dur: 1.0, color: hexToNum('#ffd23f'), flash: 0xfff7d6, style: 'ring' });
      this.screenFlash = Math.max(this.screenFlash, 0.7);
      this.flashColor = 0xfff3d6;
    }
    const count = Math.min(style === 'cannon' ? 70 : 36, 12 + Math.round(ev.radius / 3));
    const colors = style === 'fire'
      ? ['#ffe067', '#ff9a3c', '#ff5a2a', '#fff3b8', '#7a2a14']
      : style === 'vortex'
        ? ['#d8c8ff', '#9b6bff', '#7bd8ff', '#ffffff', '#3a1f66']
        : style === 'metal'
          ? ['#ffe6a8', '#ffb347', '#ff5a4a', '#d7dce8', '#5d6478']
          : ['#fff3b8', '#ffffff', colorHex, this.theme.particle, '#3a2f45'];
    this.spawnBurst(ev.x, ev.y, count, colors, ev.radius * (style === 'cannon' ? 4 : 3.2), style === 'cannon' ? 1.0 : 0.75, style === 'cannon' ? 6 : 5);
    this.spawnBurst(ev.x, ev.y, Math.round(count / 3), ['#4a3f58', '#2d263a', '#5b5068'], ev.radius * 1.6, 1.1, 6, -90);
    if (style === 'fire') {
      this.spawnBurst(ev.x, ev.y - 10, Math.round(count / 2), ['#ff6a2a', '#ffb347', '#ffe067'], ev.radius * 1.7, 1.3, 5, -160);
    }
    if (style === 'cannon') {
      this.spawnBurst(ev.x, ev.y, 22, ['#ff4d8a', '#ffd23f', '#ffffff'], ev.radius * 5.2, 1.2, 6);
    }
    session?.sound.explosion(Math.min(1.5, ev.radius / (style === 'cannon' ? 95 : 52)));
    if (style === 'cannon') session?.sound.explosion(1.4);
    if (session?.isShakeEnabled()) {
      const intensity = style === 'cannon' ? 0.022 : Math.min(0.013, 0.0035 + ev.radius * 0.00008);
      this.cameras.main.shake(style === 'cannon' ? 420 : 170, intensity);
    }
  }

  private propDestroyedVisual(ev: PropEvent): void {
    this.hiddenProps.add(ev.id);
    const pv = this.propVisuals.get(ev.id);
    if (pv) pv.img.setVisible(false);
    const colors = ev.kind === 'rock'
      ? ['#8f93a8', '#6b6f82', '#4c4f60', '#ffffff']
      : ev.kind === 'crate' || ev.kind === 'boomcrate'
        ? ['#c4915a', '#8a5a34', '#e5c9a0', '#5f3b22']
        : ['#cfd9e4', '#9aa3b4', '#ff9a3c', '#ffd23f'];
    this.spawnBurst(ev.x, ev.y, 16, colors, 210, 0.8, 5);
    this.sfx()?.propBreak();
    if (ev.explosive) {
      this.sfx()?.explosion(0.9);
      if (getBattleSession()?.isShakeEnabled()) this.cameras.main.shake(140, 0.005);
    }
  }

  private hazardAddedVisual(ev: HazardAdd, cur: number): void {
    const color = ev.kind === 'fire' ? 0xff7a2a : ev.kind === 'cloud' ? 0xa56bd8 : 0xff5d73;
    this.previewHazards.push({ kind: ev.kind, x: ev.x, y: ev.y, radius: ev.radius, turnsLeft: ev.turnsLeft, t: ev.t, color });
    if (ev.kind === 'cloud') {
      this.sfx()?.cloudHiss();
      this.spawnBurst(ev.x, ev.y, 18, ['#a56bd8', '#d8b4ff', '#e3c8ff', '#7be06a'], 150, 0.8, 6, -30);
    } else if (ev.kind === 'fire') {
      this.sfx()?.fireBurst();
      this.spawnBurst(ev.x, ev.y - 4, 18, ['#ff6a2a', '#ffb347', '#ffe067'], 170, 0.9, 5, -120);
    } else {
      this.sfx()?.bounce();
      this.spawnBurst(ev.x, ev.y, 8, ['#cfd9e4', '#ff5d73', '#ffe067'], 110, 0.5, 3);
    }
    void cur;
  }

  private hitVisual(ev: HitEvent, state: RoomState): void {
    const v = this.cats.get(ev.catRef);
    const isExplosion = ev.kind === 'explosion' || ev.kind === 'direct';
    if (isExplosion) {
      if (v) {
        const px = v.renderX;
        const py = v.renderY - 18;
        this.spawnBurst(px, py, 8, [teamColor(v.colorIndex).hex, '#ffffff', '#ffd23f'], 130, 0.45, 3);
        v.sprite.setTint(0xff8080).setTintMode(Phaser.TintModes.FILL);
        const spr = v.sprite;
        this.time.delayedCall(130, () => {
          if (spr && spr.active) spr.clearTint();
        });
        if (v.alive) {
          this.setCatExpression(v, 'hurt');
          v.hurtUntil = performance.now() + 420;
        }
      }
      if (ev.killed) {
        this.sfx()?.meowHurt(true);
        this.markDead(ev.catRef, ev.x, ev.y + CAT_HEIGHT / 2);
      } else {
        this.sfx()?.meowHurt(false);
      }
      if (ev.amount > 0) {
        const popX = v ? v.renderX : ev.x;
        const popY = v ? v.renderY - 44 : ev.y;
        this.spawnPopup(popX, popY, `-${ev.amount}`, ev.killed ? '#ff5a5a' : '#fff3b8');
      }
    } else if (ev.kind === 'fall') {
      this.sfx()?.hurtFall();
      if (v) {
        v.sprite.setTint(0xffb0a0).setTintMode(Phaser.TintModes.FILL);
        const spr = v.sprite;
        this.time.delayedCall(140, () => {
          if (spr && spr.active) spr.clearTint();
        });
        this.setCatExpression(v, 'hurt');
        v.hurtUntil = performance.now() + 360;
      }
      if (ev.amount > 0) this.spawnPopup(v ? v.renderX : ev.x, v ? v.renderY - 36 : ev.y, `-${ev.amount}`, '#ffd23f');
      if (ev.killed) {
        this.sfx()?.death();
        this.markDead(ev.catRef, ev.x, ev.y + CAT_HEIGHT / 2);
      }
    } else if (ev.kind === 'impact') {
      // Hard landing / cliff slam: dust burst, heavy tint and a meaty popup.
      this.sfx()?.ragdollThud();
      if (v) {
        this.spawnBurst(v.renderX, v.renderY, 10, [this.theme.particle, '#d8c8a8', '#8a6a4a', '#ffffff'], 150, 0.5, 4, -50);
        v.sprite.setTint(0xffb0a0).setTintMode(Phaser.TintModes.FILL);
        const spr = v.sprite;
        this.time.delayedCall(150, () => {
          if (spr && spr.active) spr.clearTint();
        });
        this.setCatExpression(v, 'hurt');
        v.hurtUntil = performance.now() + 420;
      }
      if (ev.amount > 0) this.spawnPopup(v ? v.renderX : ev.x, v ? v.renderY - 36 : ev.y, `-${ev.amount}`, '#ffb347');
      if (ev.killed) {
        this.sfx()?.death();
        this.markDead(ev.catRef, ev.x, ev.y + CAT_HEIGHT / 2);
      }
    } else if (ev.kind === 'water') {
      this.splashVisual(ev.x, WATER_Y);
      if (ev.killed) this.markDead(ev.catRef, ev.x, WATER_Y);
      this.spawnPopup(ev.x, WATER_Y - 30, this.theme.hazard === 'lava' ? 'MELTED!' : 'SPLASH!', this.theme.hazard === 'lava' ? '#ffb347' : '#7bd8ff');
    }
    void state;
  }

  handleCatEvent(msg: CatEventMessage): void {
    if (!this.ready) return;
    if (msg.kind === 'cloud' || msg.kind === 'fire') {
      const v = this.cats.get(msg.catRef);
      const color = msg.kind === 'fire' ? '#ffb347' : '#d8b4ff';
      const popX = v ? v.renderX : msg.x;
      const popY = v ? v.renderY - 44 : msg.y;
      if (msg.amount > 0) this.spawnPopup(popX, popY, `-${msg.amount}`, color);
      this.spawnBurst(popX, (v ? v.renderY : msg.y + 12) - 16, 5, msg.kind === 'fire' ? ['#ff9a3c', '#ffe067', '#ff5a2a'] : ['#c79bf0', '#e3c8ff', '#a56bd8'], 80, 0.5, 3, msg.kind === 'fire' ? -80 : -20);
      this.sfx()?.hurtFall();
      if (v) {
        v.sprite.setTint(0xffb0a0).setTintMode(Phaser.TintModes.FILL);
        const spr = v.sprite;
        this.time.delayedCall(120, () => {
          if (spr && spr.active) spr.clearTint();
        });
        if (v.alive) {
          this.setCatExpression(v, 'hurt');
          v.hurtUntil = performance.now() + 320;
        }
      }
      if (msg.killed) {
        this.sfx()?.death();
        this.markDead(msg.catRef, msg.x, msg.y + 12);
      }
      return;
    }
    this.hitVisual({ t: 0, x: msg.x, y: msg.y, catRef: msg.catRef, amount: msg.amount, kind: msg.kind, killed: msg.killed }, getBattleSession()?.getState() ?? ({} as RoomState));
  }

  private markDead(ref: string, x: number, y: number): void {
    this.deadRefs.add(ref);
    const v = this.cats.get(ref);
    const pos = v ? { x: v.renderX, y: v.renderY } : { x, y };
    this.deadPositions.set(ref, pos);
    this.spawnBurst(pos.x, pos.y - 18, 20, ['#ffffff', '#ffd23f', '#ff7bb0', teamColor(v?.colorIndex ?? 0).hex], 200, 0.8, 4);
    if (v) {
      v.sprite.setVisible(false);
      v.label.setVisible(false);
      v.grave.setVisible(true);
      v.grave.setPosition(Math.round(pos.x), Math.round(pos.y) + 2);
    }
  }

  private spawnRagdoll(ev: RagdollEvent): void {
    const v = this.cats.get(ev.catRef);
    if (!v) return;
    const speed = Math.hypot(ev.vx, ev.vy);
    const k = speed > 560 ? 560 / speed : 1;
    const img = this.add
      .image(ev.x, ev.y, catTextureKey(v.skinId, v.colorIndex, 'ko'))
      .setOrigin(0.5, 48 / 52)
      .setDepth(8.5)
      .setScale(CAT_VISUAL_SCALE * 1.15);
    this.ragdolls.push({
      ref: ev.catRef,
      img,
      x: ev.x,
      y: ev.y,
      vx: ev.vx * k,
      vy: Math.min(ev.vy * k, -60),
      angle: 0,
      spin: Math.max(-620, Math.min(620, ev.spin * 60 + (ev.seed % 2 === 0 ? 140 : -140))),
      age: 0,
      settled: false,
      settleTimer: 0,
      seed: ev.seed,
      bounces: 0,
    });
    this.deadPositions.set(ev.catRef, { x: ev.x, y: ev.y + 12 });
  }

  private spawnPopup(x: number, y: number, text: string, color: string): void {
    const t = this.add
      .text(x, y, text, {
        fontFamily: '"Press Start 2P", "Courier New", monospace',
        fontSize: '13px',
        color,
        stroke: '#0b0718',
        strokeThickness: 5,
      })
      .setOrigin(0.5, 0.5)
      .setDepth(13);
    this.popups.push(t);
    this.tweens.add({
      targets: t,
      y: y - 38,
      alpha: 0,
      duration: 1000,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.popups = this.popups.filter((p) => p !== t);
        t.destroy();
      },
    });
  }

  private spawnBurst(x: number, y: number, count: number, colors: string[], speed: number, life: number, size: number, upwardBias = 0): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const sp = speed * (0.25 + Math.random() * 0.9);
      const col = colors[Math.floor(Math.random() * colors.length)] ?? '#ffffff';
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * sp + (Math.random() - 0.5) * 40,
        vy: Math.sin(angle) * sp * 0.75 + upwardBias + (Math.random() - 0.5) * 30,
        life: life * (0.6 + Math.random() * 0.6),
        maxLife: life,
        size: Math.round(size * (0.6 + Math.random() * 0.9)),
        color: hexToNum(col),
        gravity: 520,
        drag: 0.985,
      });
    }
    if (this.particles.length > 900) this.particles.splice(0, this.particles.length - 900);
  }

  private splashVisual(x: number, y: number): void {
    const lava = this.theme.hazard === 'lava';
    this.sfx()?.splash();
    const colors = lava ? ['#ffe067', '#ff9a3c', '#ff5a2a', '#fff3b8'] : ['#9ef2f2', '#7bd8ff', '#ffffff', this.theme.waterHighlight, this.theme.water];
    this.spawnBurst(x, Math.min(y, WATER_Y), lava ? 24 : 20, colors, 190, 0.65, 4, -110);
    this.blasts.push({ x, y: WATER_Y, radius: 28, age: 0, dur: 0.4, color: hexToNum(this.theme.waterHighlight), flash: hexToNum(lava ? '#fff3b8' : '#e8fbff'), style: 'splash' });
  }

  // ---------------------------------------------------------------------------
  // Main loop
  // ---------------------------------------------------------------------------

  update(time: number, delta: number): void {
    const session = getBattleSession();
    if (!session) return;
    const state = session.getState();
    if (!state || !this.ready) return;
    const dt = Math.min(0.05, delta / 1000);
    this.turnTime = time;

    if (state.phase !== this.lastPhase) {
      if (this.lastPhase === 'resolving' && state.phase !== 'resolving') {
        this.overrides.clear();
        this.deadRefs.clear();
        this.previewHazards = [];
        this.playbackRemovedMines.clear();
        this.hiddenProps.clear();
      }
      this.lastPhase = state.phase;
    }

    this.syncCats(state);
    this.syncProps(state);
    this.syncGrapple(state);
    if (this.playback) this.advancePlayback(state, performance.now());
    this.updateRagdolls(dt);
    this.updateCats(state, time, dt);
    this.updateCamera(state, dt);
    this.drawWorld(state, session, time);
    this.drawPreview(state, session, time);
    this.drawHazards(state, time);
    this.updateFx(dt, time);
    this.drawWater(time);
    this.cloudImage.x = Math.sin(time * 0.00006) * 30;
    this.cloudImage.y = Math.sin(time * 0.00004 + 1.3) * 6;
  }

  private syncCats(state: RoomState): void {
    const seen = new Set<string>();
    state.players.forEach((player) => {
      player.cats.forEach((cat) => {
        const ref = `${player.id}#${cat.index}`;
        seen.add(ref);
        const prevOverride = this.overrides.get(ref);
        const v = this.ensureCatVisual(
          ref,
          player.id,
          cat.index,
          cat.skin,
          player.colorIndex,
          cat.name,
          prevOverride?.x ?? cat.x,
          prevOverride?.y ?? cat.y,
          cat.facing,
          cat.alive,
          cat.hp,
        );
        if (prevOverride) {
          v.targetX = prevOverride.x;
          v.targetY = prevOverride.y;
        } else {
          v.targetX = cat.x;
          v.targetY = cat.y;
        }
      });
    });
    for (const [ref, v] of Array.from(this.cats.entries())) {
      if (!seen.has(ref)) {
        this.destroyCatVisual(v);
        this.cats.delete(ref);
        this.overrides.delete(ref);
        this.deadRefs.delete(ref);
        this.deadPositions.delete(ref);
      }
    }
  }

  private syncProps(state: RoomState): void {
    const seen = new Set<number>();
    const hazards = state.props as unknown as { forEach?: (cb: (p: { id: number; kind: string; x: number; y: number; hp: number }) => void) => void } | undefined;
    const list: Array<{ id: number; kind: string; x: number; y: number }> = [];
    if (hazards && typeof hazards.forEach === 'function') {
      hazards.forEach((p) => list.push({ id: p.id, kind: p.kind, x: p.x, y: p.y }));
    }
    for (const p of list) {
      seen.add(p.id);
      let pv = this.propVisuals.get(p.id);
      if (!pv) {
        const img = this.add.image(p.x, p.y, propTextureKey(this.theme.id, p.kind as never)).setOrigin(0.5, 0.94).setDepth(4);
        pv = { img, kind: p.kind, x: p.x, y: p.y };
        this.propVisuals.set(p.id, pv);
      } else if (pv.kind !== p.kind) {
        pv.kind = p.kind;
        pv.img.setTexture(propTextureKey(this.theme.id, p.kind as never));
      }
      pv.img.setPosition(p.x, p.y);
      pv.img.setVisible(!this.hiddenProps.has(p.id));
      if (state.phase === 'gameover') pv.img.clearTint();
    }
    for (const [id, pv] of Array.from(this.propVisuals.entries())) {
      if (!seen.has(id)) {
        pv.img.destroy();
        this.propVisuals.delete(id);
      }
    }
  }

  private syncGrapple(state: RoomState): void {
    const ref = (state as unknown as { grappleCatRef?: string }).grappleCatRef ?? '';
    if (ref) {
      const ax = (state as unknown as { grappleAnchorX?: number }).grappleAnchorX ?? 0;
      const ay = (state as unknown as { grappleAnchorY?: number }).grappleAnchorY ?? 0;
      this.grappleRope = { ref, x: ax, y: ay };
    } else {
      this.grappleRope = null;
    }
  }

  private updateRagdolls(dt: number): void {
    for (let i = this.ragdolls.length - 1; i >= 0; i--) {
      const r = this.ragdolls[i];
      r.age += dt;
      if (r.settled) {
        r.settleTimer += dt;
        r.img.setAlpha(Math.max(0, 1 - r.settleTimer / 0.55));
        if (r.settleTimer > 0.55) {
          r.img.destroy();
          this.ragdolls.splice(i, 1);
        }
        continue;
      }
      if (!this.terrainGrid) continue;
      r.vy += 1080 * dt;
      if (r.vy > 920) r.vy = 920;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.angle += r.spin * dt;
      // terrain collision near the lower body (V3 smaller sprite)
      const footX = r.x;
      const footY = r.y + 12;
      let bounced = false;
      if (this.terrainGrid.isSolid(footX, footY)) {
        const ex = 3;
        const gx = (this.terrainGrid.isSolid(footX + ex, footY) ? 1 : 0) - (this.terrainGrid.isSolid(footX - ex, footY) ? 1 : 0);
        const gy = (this.terrainGrid.isSolid(footX, footY + ex) ? 1 : 0) - (this.terrainGrid.isSolid(footX, footY - ex) ? 1 : 0);
        const len = Math.hypot(gx, gy) || 1;
        const nx = gx === 0 && gy === 0 ? 0 : -gx / len;
        const ny = gx === 0 && gy === 0 ? -1 : -gy / len;
        const vn = r.vx * nx + r.vy * ny;
        if (vn < 0) {
          r.vx -= 1.38 * vn * nx;
          r.vy -= 1.38 * vn * ny;
        }
        r.vx *= 0.62;
        r.spin *= 0.55;
        r.y -= 2;
        bounced = true;
        r.bounces++;
        if (r.bounces <= 2) {
          this.sfx()?.ragdollThud();
          this.spawnBurst(r.x, r.y + 14, 5, [this.theme.particle, '#ffffff', '#c49a68'], 90, 0.4, 3, -30);
        }
        if (Math.hypot(r.vx, r.vy) < 75 && r.bounces >= 1) {
          r.settled = true;
          r.vy = 0;
          r.vx = 0;
          this.deadPositions.set(r.ref, { x: r.x, y: r.y + 12 });
          const cv = this.cats.get(r.ref);
          if (cv) {
            cv.renderX = r.x;
            cv.renderY = r.y + 12;
          }
        }
      }
      if (r.y > WATER_Y - 6) {
        r.settled = true;
        this.spawnBurst(r.x, WATER_Y, 12, this.theme.hazard === 'lava' ? ['#ffe067', '#ff9a3c'] : ['#9ef2f2', '#ffffff'], 140, 0.5, 4, -100);
      }
      if (r.age > 2.4 && !r.settled) {
        r.settled = true;
        this.deadPositions.set(r.ref, { x: r.x, y: Math.min(r.y + 12, WORLD_HEIGHT - 20) });
      }
      r.img.setPosition(r.x, r.y);
      r.img.setRotation((r.angle * Math.PI) / 180);
      void bounced;
    }
  }

  private updateCats(state: RoomState, time: number, dt: number): void {
    const pb = this.playback;
    const activePlayer = state.players.get(state.activePlayerId);
    const winnerId = state.winnerId;
    this.cats.forEach((v) => {
      const dead = !v.alive || this.deadRefs.has(v.ref);
      if (dead) {
        const pos = this.deadPositions.get(v.ref) ?? { x: v.renderX, y: v.renderY };
        v.sprite.setVisible(false);
        v.label.setVisible(false);
        v.grave.setVisible(true);
        v.grave.setPosition(Math.round(pos.x), Math.round(pos.y) + 2);
        return;
      }
      v.grave.setVisible(false);
      v.sprite.setVisible(true);
      v.label.setVisible(true);

      const override = this.overrides.get(v.ref);
      if (override) {
        v.renderX = override.x;
        v.renderY = override.y;
      } else if (!pb) {
        const dx = v.targetX - v.renderX;
        const dy = v.targetY - v.renderY;
        if (Math.abs(dx) > 140 || Math.abs(dy) > 140) {
          v.renderX = v.targetX;
          v.renderY = v.targetY;
        } else {
          const k = 1 - Math.exp(-dt * 22);
          v.renderX += dx * k;
          v.renderY += dy * k;
          if (Math.abs(dx) < 0.05) v.renderX = v.targetX;
          if (Math.abs(dy) < 0.05) v.renderY = v.targetY;
        }
      }

      const movedX = v.renderX - v.prevX;
      const movedY = v.renderY - v.prevY;
      const speed = dt > 0 ? Math.hypot(movedX, movedY) / dt : 0;
      v.prevX = v.renderX;
      v.prevY = v.renderY;
      const walking = movedX !== 0 && Math.abs(movedX) > 0.35 && Math.abs(movedY) < 2.5 && speed < 260;
      if (walking) v.walking = Math.min(1, v.walking + dt * 8);
      else v.walking = Math.max(0, v.walking - dt * 8);

      let bob = 0;
      let tilt = 0;
      if (override || pb) {
        if (speed > 240) {
          // knocked through the air: comical tumbling
          v.angle += dt * (movedX >= 0 ? 1 : -1) * Math.min(620, speed * 1.5);
          if (v.angle > 360) v.angle -= 360;
          if (v.angle < -360) v.angle += 360;
        } else {
          v.angle = Phaser.Math.Linear(v.angle, 0, 0.18);
        }
      } else if (walking) {
        bob = -Math.abs(Math.sin(time * 0.022 + v.phase)) * 3.4 * v.walking;
        tilt = Math.sin(time * 0.022 + v.phase) * 4.5 * v.walking;
        v.angle = Phaser.Math.Linear(v.angle, tilt, 0.25);
      } else {
        bob = Math.sin(time * 0.0045 + v.phase) * 1.6;
        v.angle = Phaser.Math.Linear(v.angle, 0, 0.2);
      }

      // Expressions: victory, hurt, normal
      const isWinnerCat = state.phase === 'gameover' && winnerId !== '' && v.playerId === winnerId;
      if (isWinnerCat) this.setCatExpression(v, 'happy');
      else if (performance.now() < v.hurtUntil) this.setCatExpression(v, 'hurt');
      else this.setCatExpression(v, 'normal');

      const lift = v.catIndex === 1 ? 14 : 0;
      const x = Math.round(v.renderX * 2) / 2;
      const y = Math.round((v.renderY + bob) * 2) / 2;
      v.sprite.setPosition(x, y);
      v.sprite.setFlipX(v.facing === -1);
      v.sprite.setRotation((v.angle * Math.PI) / 180);
      // Cosmetic flight/impact squash & stretch on top of the smaller V3 sprite scale.
      const flightStretch = override || pb ? Math.min(1, Math.max(0, (speed - 240) / 700)) : 0;
      v.sprite.setScale(CAT_VISUAL_SCALE * (1 - flightStretch * 0.06), CAT_VISUAL_SCALE * (1 + flightStretch * 0.1));
      v.label.setPosition(Math.round(v.renderX), Math.round(v.renderY) - 58 - lift);
    });
    void activePlayer;
  }

  private drawWorld(state: RoomState, session: GameSession, _time: number): void {
    const g = this.worldG;
    g.clear();

    // Health bars + cat names for living cats
    this.cats.forEach((v) => {
      if (!v.alive || this.deadRefs.has(v.ref)) return;
      const w = 34;
      const h = 5;
      const lift = v.catIndex === 1 ? 14 : 0;
      const x = Math.round(v.renderX - w / 2);
      const y = Math.round(v.renderY) - 46 - lift;
      const pct = Math.max(0, Math.min(1, v.hp / CAT_MAX_HP));
      g.fillStyle(0x0b0718, 0.85);
      g.fillRect(x - 1, y - 1, w + 2, h + 2);
      g.fillStyle(0x3a2f55, 1);
      g.fillRect(x, y, w, h);
      const col = pct > 0.5 ? 0x7be06a : pct > 0.25 ? 0xffd23f : 0xff4d5a;
      g.fillStyle(col, 1);
      g.fillRect(x, y, Math.max(1, Math.round(w * pct)), h);
    });

    // Grapple yarn rope
    if (this.grappleRope) {
      const v = this.cats.get(this.grappleRope.ref);
      if (v && v.sprite.visible) {
        const sx = v.renderX;
        const sy = v.renderY - 18;
        const ex = this.grappleRope.x;
        const ey = this.grappleRope.y;
        const t = this.turnTime * 0.004;
        g.lineStyle(5, 0x0b0718, 0.7);
        g.lineBetween(sx, sy, ex, ey);
        g.lineStyle(3, 0xff9ec7, 1);
        const segs = 10;
        let px = sx;
        let py = sy;
        for (let i = 1; i <= segs; i++) {
          const f = i / segs;
          const nx = sx + (ex - sx) * f + Math.sin(t + f * 9) * 2.5 * Math.sin(f * Math.PI);
          const ny = sy + (ey - sy) * f + Math.cos(t * 0.8 + f * 7) * 2.5 * Math.sin(f * Math.PI);
          g.lineBetween(px, py, nx, ny);
          px = nx;
          py = ny;
        }
        g.fillStyle(0xffe0ef, 1);
        g.fillRect(ex - 4, ey - 4, 8, 8);
        g.fillStyle(0xc9487e, 1);
        g.fillRect(ex - 2, ey - 2, 4, 4);
      }
    }

    if (state.phase !== 'playing') return;

    const activePlayer = state.players.get(state.activePlayerId);
    const activeCat = activePlayer?.cats[state.activeCatIndex];
    const activeRef = activePlayer ? `${activePlayer.id}#${state.activeCatIndex}` : '';
    const activeVisual = this.cats.get(activeRef);

    if (activeVisual && activeCat && activeCat.alive && !this.deadRefs.has(activeRef)) {
      const bob = Math.abs(Math.sin(performance.now() * 0.006)) * 4;
      const activeLift = activeVisual.catIndex === 1 ? 14 : 0;
      const ax = Math.round(activeVisual.renderX);
      const ay = Math.round(activeVisual.renderY) - 76 - activeLift - bob;
      g.fillStyle(0xffd23f, 1);
      g.fillTriangle(ax - 10, ay - 13, ax + 10, ay - 13, ax, ay);
      g.fillStyle(0x0b0718, 1);
      g.fillTriangle(ax - 5, ay - 10, ax + 5, ay - 10, ax, ay - 4);
      g.fillStyle(0xffd23f, 1);
      g.fillTriangle(ax - 4, ay - 9, ax + 4, ay - 9, ax, ay - 5);
      const pulse = 0.35 + 0.25 * Math.sin(performance.now() * 0.006);
      g.lineStyle(2, 0xffd23f, pulse);
      g.strokeEllipse(Math.round(activeVisual.renderX), Math.round(activeVisual.renderY) - 1, 34, 10);
    }

    const preview = session.getPreview();
    if (preview && activeVisual && activeCat && activeCat.alive) {
      const weapon = getWeapon(preview.weaponId);
      const color = hexToNum(weapon.color);
      if (weapon.aimMode === 'angle' && weapon.utility !== 'grapple') {
        const muzzle = getMuzzle(activeVisual.renderX, activeVisual.renderY, preview.angleDeg);
        const rad = (preview.angleDeg * Math.PI) / 180;
        const len = 18 + preview.power * 0.42;
        const ex = muzzle.x + Math.cos(rad) * len;
        const ey = muzzle.y - Math.sin(rad) * len;
        g.lineStyle(5, 0x0b0718, 0.8);
        g.lineBetween(muzzle.x, muzzle.y, ex, ey);
        g.lineStyle(3, color, 1);
        g.lineBetween(muzzle.x, muzzle.y, ex, ey);
        g.fillStyle(0xfff3b8, 1);
        g.fillCircle(muzzle.x, muzzle.y, 3.4);
      }
    }
  }

  private drawPreview(state: RoomState, session: GameSession, time: number): void {
    const g = this.previewG;
    g.clear();
    if (state.phase !== 'playing') return;
    const preview = session.getPreview();
    const terrain = session.getTerrain();
    if (!preview || !terrain) return;
    const weapon = getWeapon(preview.weaponId);
    const activePlayer = state.players.get(state.activePlayerId);
    const activeCat = activePlayer?.cats[state.activeCatIndex];
    const activeRef = activePlayer ? `${activePlayer.id}#${state.activeCatIndex}` : '';
    const activeVisual = this.cats.get(activeRef);
    if (!activeVisual || !activeCat || !activeCat.alive) return;
    const color = hexToNum(weapon.color);

    if (weapon.aimMode === 'target') {
      const tx = Math.round(preview.targetX);
      const ty = Math.round(preview.targetY);
      const count = weapon.strikeCount;
      g.lineStyle(2, color, 0.9);
      for (let i = 0; i < count; i++) {
        const bx = Math.round(Math.max(12, Math.min(WORLD_WIDTH - 12, tx + (i - (count - 1) / 2) * weapon.strikeSpread)));
        let landing = WATER_Y;
        for (let y = 0; y < WORLD_HEIGHT; y += 3) {
          if (terrain.isSolid(bx, y)) {
            landing = y;
            break;
          }
        }
        for (let y = 44; y < landing - 8; y += 24) {
          g.fillStyle(0x0b0718, 0.4);
          g.fillRect(bx - 2, y, 5, 10);
          g.fillStyle(color, 0.78);
          g.fillRect(bx - 1, y + 1, 3, 8);
        }
        g.fillStyle(0x0b0718, 0.8);
        g.fillRect(bx - 8, landing - 3, 16, 5);
        g.fillRect(bx - 2, landing - 11, 4, 12);
        g.fillStyle(color, 0.95);
        g.fillRect(bx - 6, landing - 2, 12, 3);
        g.fillRect(bx - 1, landing - 9, 2, 8);
      }
      g.lineStyle(2, 0xfff3b8, 0.95);
      g.lineBetween(tx - 12, ty, tx - 4, ty);
      g.lineBetween(tx + 4, ty, tx + 12, ty);
      g.lineBetween(tx, ty - 12, tx, ty - 4);
      g.lineBetween(tx, ty + 4, tx, ty + 12);
      g.strokeCircle(tx, ty, 7);
      g.fillStyle(color, 0.9);
      g.fillCircle(tx, ty, 2);
      return;
    }

    const muzzle = getMuzzle(activeVisual.renderX, activeVisual.renderY, preview.angleDeg);
    const key = `${preview.weaponId}|${preview.angleDeg.toFixed(1)}|${preview.power}|${preview.wind}|${muzzle.x.toFixed(0)}|${muzzle.y.toFixed(0)}|${this.terrainRevision}|${preview.fuse ?? 0}`;
    if (key !== this.previewCacheKey && time - this.previewCacheTime > 30) {
      this.previewCacheKey = key;
      this.previewCacheTime = time;
      this.previewPoints = previewTrajectory({
        terrain,
        wind: preview.wind,
        weaponId: preview.weaponId,
        originX: muzzle.x,
        originY: muzzle.y,
        angleDeg: preview.angleDeg,
        power: preview.power,
        fuse: preview.fuse,
      });
    }
    const pts = this.previewPoints;
    const stepEvery = preview.weaponId === 'laser' || preview.weaponId === 'grapple' ? 1 : 4;
    for (let i = 0; i < pts.length; i += stepEvery) {
      const p = pts[i];
      const t = pts.length > 1 ? i / (pts.length - 1) : 0;
      const alpha = 0.85 - t * 0.5;
      const size = i % (stepEvery * 3) === 0 ? 4 : 3;
      g.fillStyle(i % (stepEvery * 2) === 0 ? 0xfff3b8 : color, alpha);
      g.fillRect(Math.round(p.x - size / 2), Math.round(p.y - size / 2), size, size);
    }
    if (pts.length > 0) {
      const last = pts[pts.length - 1];
      g.lineStyle(2, color, 0.8);
      g.strokeCircle(last.x, last.y, 6);
    }
  }

  // ---------------------------------------------------------------------------
  // Hazards
  // ---------------------------------------------------------------------------

  private hazardAlpha(turnsLeft: number, kind: string): number {
    if (kind === 'mine') return 1;
    return turnsLeft <= 1 ? 0.75 : 1;
  }

  private drawHazards(state: RoomState, time: number): void {
    const g = this.hazardG;
    g.clear();
    const session = getBattleSession();
    const localId = session?.getLocalSessionId() ?? '';
    const list: Array<{ id?: number; kind: string; x: number; y: number; radius: number; turnsLeft: number; ownerId?: string; colorIndex?: number; preview?: boolean }> = [];
    const hazards = state.hazards as unknown as { forEach?: (cb: (h: { id: number; kind: string; x: number; y: number; radius: number; turnsLeft: number; ownerId: string; colorIndex: number }) => void) => void } | undefined;
    if (hazards && typeof hazards.forEach === 'function') {
      hazards.forEach((h) => {
        if (this.playbackRemovedMines.has(h.id)) return;
        list.push({ id: h.id, kind: h.kind, x: h.x, y: h.y, radius: h.radius, turnsLeft: h.turnsLeft, ownerId: h.ownerId, colorIndex: h.colorIndex });
      });
    }
    for (const h of this.previewHazards) {
      list.push({ kind: h.kind, x: h.x, y: h.y, radius: h.radius, turnsLeft: h.turnsLeft, preview: true });
    }
    for (const h of list) {
      if (h.kind === 'cloud') this.drawCloud(g, h.x, h.y, h.radius, time, this.hazardAlpha(h.turnsLeft, 'cloud'));
      else if (h.kind === 'fire') this.drawFire(g, h.x, h.y, h.radius, time, this.hazardAlpha(h.turnsLeft, 'fire'));
      else if (h.kind === 'mine') this.drawMine(g, h.x, h.y, h.radius, time, h.ownerId === localId, h.colorIndex ?? 0);
    }
  }

  private drawCloud(g: Phaser.GameObjects.Graphics, x: number, y: number, radius: number, time: number, alphaMul: number): void {
    const t = time * 0.001;
    g.fillStyle(0x6b3fa0, 0.1 * alphaMul);
    g.fillCircle(x, y, radius);
    const puffs = 9;
    for (let i = 0; i < puffs; i++) {
      const a = (i / puffs) * Math.PI * 2 + t * 0.35;
      const pr = radius * 0.42;
      const px = x + Math.cos(a) * radius * 0.48;
      const py = y + Math.sin(a * 1.3 + t * 0.5) * radius * 0.34;
      const rr = pr * (0.82 + 0.18 * Math.sin(t * 2.2 + i));
      g.fillStyle(i % 2 === 0 ? 0xa56bd8 : 0x8b57c4, (0.22 + 0.08 * Math.sin(t * 1.7 + i)) * alphaMul);
      g.fillCircle(px, py, rr);
      g.fillStyle(0xd8b4ff, 0.12 * alphaMul);
      g.fillCircle(px - rr * 0.25, py - rr * 0.25, rr * 0.5);
    }
    // catnip leaves drifting in the gas
    for (let i = 0; i < 4; i++) {
      const a = t * 0.8 + i * 1.7;
      const px = x + Math.cos(a) * radius * 0.5;
      const py = y + Math.sin(a * 0.9) * radius * 0.3;
      g.fillStyle(0x7be06a, 0.8 * alphaMul);
      g.fillRect(Math.round(px - 2), Math.round(py - 1), 4, 2);
      g.fillRect(Math.round(px), Math.round(py - 3), 2, 4);
    }
    // faint boundary ring
    g.lineStyle(2, 0xd8b4ff, 0.16 * alphaMul);
    g.strokeCircle(x, y, radius);
  }

  private drawFire(g: Phaser.GameObjects.Graphics, x: number, y: number, radius: number, time: number, alphaMul: number): void {
    const t = time * 0.001;
    g.fillStyle(0xff7a1a, 0.1 * alphaMul);
    g.fillCircle(x, y, radius * 1.05);
    g.fillStyle(0xff3d1a, 0.14 * alphaMul);
    g.fillCircle(x, y + 4, radius * 0.85);
    const flames = 11;
    for (let i = 0; i < flames; i++) {
      const fx = x + ((i - (flames - 1) / 2) / ((flames - 1) / 2)) * radius * 0.82;
      const edge = 1 - Math.abs(fx - x) / (radius * 1.1);
      const h = (16 + edge * 20) * (0.72 + 0.28 * Math.sin(t * 8 + i * 1.7)) * alphaMul;
      const w = 5 + Math.round(edge * 5);
      const by = y + 6;
      g.fillStyle(0xd2340f, 0.85 * alphaMul);
      g.fillRect(Math.round(fx - w / 2), Math.round(by - h * 0.55), w, Math.round(h * 0.55));
      g.fillStyle(0xff7a1a, 0.9 * alphaMul);
      g.fillRect(Math.round(fx - w / 2 + 1), Math.round(by - h * 0.8), Math.max(2, w - 2), Math.round(h * 0.8));
      g.fillStyle(0xffd23f, 0.95 * alphaMul);
      g.fillRect(Math.round(fx - 1), Math.round(by - h), Math.max(2, Math.round(w * 0.4)), Math.round(h * 0.55));
      if (i % 3 === 0) {
        g.fillStyle(0xfff3b8, 0.9 * alphaMul);
        g.fillRect(Math.round(fx), Math.round(by - h * 1.05), 2, 3);
      }
    }
    // embers
    for (let i = 0; i < 5; i++) {
      const a = t * 1.6 + i * 1.3;
      const ex = x + Math.cos(a) * radius * 0.6;
      const ey = y - 10 - ((t * 24 + i * 13) % 46);
      g.fillStyle(0xffd23f, 0.8 * alphaMul);
      g.fillRect(Math.round(ex), Math.round(ey), 2, 2);
    }
  }

  private drawMine(g: Phaser.GameObjects.Graphics, x: number, y: number, radius: number, time: number, mineIsMine: boolean, colorIndex: number): void {
    g.fillStyle(0xff4d5a, mineIsMine ? 0.2 : 0.1);
    g.fillCircle(x, y, radius);
    g.lineStyle(2, 0xff5d73, mineIsMine ? 0.34 : 0.18);
    g.strokeCircle(x, y, radius);
    const blink = Math.sin(time * 0.009) > 0;
    g.fillStyle(0x0b0718, 0.7);
    g.fillCircle(x + 1, y + 2, 11);
    g.fillStyle(0x3a3f52, 1);
    g.fillCircle(x, y, 10);
    g.fillStyle(0x6f7890, 1);
    g.fillCircle(x - 2, y - 2, 6);
    // spikes
    g.fillStyle(0x20232f, 1);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      g.fillRect(Math.round(x + Math.cos(a) * 10) - 2, Math.round(y + Math.sin(a) * 10) - 2, 4, 4);
    }
    g.fillStyle(0x1a1c26, 1);
    g.fillCircle(x - 3, y - 1, 2.4);
    g.fillCircle(x + 3, y - 1, 2.4);
    // antenna + blink
    g.fillStyle(0x20232f, 1);
    g.fillRect(Math.round(x - 1), Math.round(y - 16), 2, 7);
    g.fillStyle(blink ? 0xff5d73 : 0xffd7da, 1);
    g.fillRect(Math.round(x - 3), Math.round(y - 20), 6, 5);
    g.fillStyle(hexToNum(teamColor(colorIndex).hex), 0.9);
    g.fillRect(Math.round(x - 1), Math.round(y - 19), 2, 2);
  }

  // ---------------------------------------------------------------------------
  // FX (explosions, particles, trails, vortex, weather)
  // ---------------------------------------------------------------------------

  private updateFx(dt: number, time: number): void {
    const g = this.fxG;
    g.clear();

    // Projectile trails during playback
    if (this.playback) {
      const cur = this.playback.cur;
      for (const pt of this.playback.tracks) {
        const tr = pt.track;
        if (cur < tr.t0 || cur > tr.endT + 0.03) continue;
        if (tr.kind === 'rocket' || tr.kind === 'napalm' || tr.kind === 'cannon' || tr.kind === 'pellet') {
          const big = tr.kind === 'cannon' ? 2.2 : tr.kind === 'pellet' ? 0.5 : 1;
          for (let k = 1; k <= 5; k++) {
            const p = sampleProjectileTrack(tr, cur - k * 0.028);
            if (!p) continue;
            const alpha = 0.6 * (1 - k / 6);
            const col = tr.kind === 'napalm' ? (k < 3 ? 0xffd23f : 0xff5a2a) : tr.kind === 'cannon' ? (k < 2 ? 0xffd23f : 0xff4d8a) : k < 3 ? 0xffd23f : 0xff8a3c;
            g.fillStyle(col, alpha);
            const sz = Math.max(2, Math.round((7 - k) * big));
            g.fillRect(Math.round(p.x - sz / 2), Math.round(p.y - sz / 2), sz, sz);
          }
        } else if (tr.kind === 'laser') {
          const p0 = tr.points[0];
          const p = sampleProjectileTrack(tr, cur);
          if (p && p0) {
            const col = tr.weaponId === 'laser' ? 0xff3d4f : 0x7bd8ff;
            g.lineStyle(7, col, 0.28);
            g.lineBetween(p0.x, p0.y, p.x, p.y);
            g.lineStyle(3, tr.weaponId === 'laser' ? 0xff6d7a : 0x9fe8ff, 0.85);
            g.lineBetween(p0.x, p0.y, p.x, p.y);
            g.lineStyle(1, 0xffe6e9, 0.95);
            g.lineBetween(p0.x, p0.y, p.x, p.y);
          }
        } else if (tr.kind === 'drill') {
          const p = sampleProjectileTrack(tr, cur);
          if (p) {
            this.spawnBurst(p.x, p.y, 1, ['#c49a68', '#8a6a4a', '#e5c9a0'], 45, 0.35, 3, -20);
          }
        } else if (tr.kind === 'merang') {
          for (let k = 1; k <= 6; k++) {
            const p = sampleProjectileTrack(tr, cur - k * 0.03);
            if (!p) continue;
            g.fillStyle(k % 2 === 0 ? 0xffe0a8 : 0xe8a44a, 0.55 * (1 - k / 8));
            const sz = Math.max(2, 6 - k);
            g.fillRect(Math.round(p.x - sz / 2), Math.round(p.y - sz / 2), sz, sz);
          }
        } else if (tr.kind === 'strike' || tr.kind === 'clusterlet' || tr.kind === 'hairball' || tr.kind === 'cloud' || tr.kind === 'vortex' || tr.kind === 'tunatin') {
          for (let k = 1; k <= 3; k++) {
            const p = sampleProjectileTrack(tr, cur - k * 0.04);
            if (!p) continue;
            const col = tr.kind === 'strike' ? (tr.weaponId === 'barrage' ? 0x9fe8ff : 0xa6f08f) : tr.kind === 'cloud' || tr.kind === 'vortex' ? 0xc79bf0 : 0xe5c9a0;
            g.fillStyle(col, 0.4 * (1 - k / 4));
            g.fillRect(Math.round(p.x - 2), Math.round(p.y - 2), 4 - k, 4 - k);
          }
        }
      }

      // Vacuum vortex implosion visual
      for (const v of this.playback.outcome.vortexes ?? []) {
        if (cur < v.tStart || cur > v.tEnd + 0.04) continue;
        const p = Math.max(0, Math.min(1, (cur - v.tStart) / (v.tEnd - v.tStart)));
        const cx = v.x;
        const cy = v.y;
        const t = time * 0.006;
        g.fillStyle(0x1a0b33, 0.28 * p + 0.08);
        g.fillCircle(cx, cy, v.radius * 0.34);
        for (let ring = 0; ring < 4; ring++) {
          const rr = v.radius * (0.92 - ring * 0.19) * (1.05 - 0.35 * p);
          g.lineStyle(3, ring % 2 === 0 ? 0x9b6bff : 0x7bd8ff, 0.28 + 0.25 * p);
          g.strokeCircle(cx, cy, rr);
        }
        for (let i = 0; i < 20; i++) {
          const ang = i * 1.37 + t * (1.5 + (i % 3) * 0.4);
          const distFrac = (i / 20 + p * 0.9) % 1;
          const dist = v.radius * (1 - distFrac);
          const px = cx + Math.cos(ang) * dist;
          const py = cy + Math.sin(ang) * dist * 0.72;
          g.fillStyle(i % 3 === 0 ? 0xffffff : i % 3 === 1 ? 0xd8c8ff : 0x9b6bff, 0.65 * (1 - distFrac * 0.4));
          const s = 3 + (i % 3) * 2;
          g.fillRect(Math.round(px - s / 2), Math.round(py - s / 2), s, s);
        }
        g.fillStyle(0x0b0718, 0.55 + 0.2 * p);
        g.fillCircle(cx, cy, 10 + 8 * p);
        g.fillStyle(0xd8c8ff, 0.8 * p);
        g.fillCircle(cx, cy, 5 + 4 * p);
      }
    }

    // Explosion blasts
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const b = this.blasts[i];
      b.age += dt;
      if (b.age < 0) continue;
      const tt = Math.min(1, b.age / b.dur);
      if (tt >= 1) {
        this.blasts.splice(i, 1);
        continue;
      }
      const e = easeOutCubic(tt);
      const alpha = 1 - tt;
      if (b.style === 'ring') {
        g.lineStyle(5, b.color, alpha * 0.7);
        g.strokeCircle(b.x, b.y, b.radius * (0.25 + 0.75 * e));
        continue;
      }
      g.fillStyle(b.color, 0.5 * alpha);
      g.fillCircle(b.x, b.y, b.radius * (0.35 + 0.75 * e));
      g.fillStyle(b.flash, 0.9 * alpha * alpha);
      g.fillCircle(b.x, b.y, b.radius * 0.62 * e);
      g.fillStyle(0xffffff, alpha * alpha * 0.9);
      g.fillCircle(b.x, b.y, b.radius * 0.28 * e);
      g.lineStyle(3, b.style === 'vortex' ? 0xd8c8ff : 0xfff3b8, alpha * 0.6);
      g.strokeCircle(b.x, b.y, b.radius * (0.5 + 0.9 * e));
      if (b.style === 'cannon') {
        g.lineStyle(5, 0xff4d8a, alpha * 0.55);
        g.strokeCircle(b.x, b.y, b.radius * (0.3 + 1.2 * e));
        g.lineStyle(2, 0xffd23f, alpha * 0.5);
        g.strokeCircle(b.x, b.y, b.radius * (0.2 + 1.45 * e));
      } else if (b.style === 'metal') {
        g.lineStyle(2, 0xffd23f, alpha * 0.45);
        g.strokeCircle(b.x, b.y, b.radius * (0.6 + 1.0 * e));
      }
    }

    // Pixel particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.vx *= Math.pow(p.drag, dt * 60);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.y > WATER_Y + 4 && p.gravity > 0) p.life = Math.min(p.life, 0.05);
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      g.fillStyle(p.color, alpha);
      const s = Math.max(1, Math.round(p.size * (0.6 + 0.4 * alpha)));
      g.fillRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), s, s);
    }

    // Screen flash (cannon etc.)
    if (this.screenFlash > 0.003) {
      g.fillStyle(this.flashColor, this.screenFlash * 0.55);
      g.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
      this.screenFlash *= Math.pow(0.04, dt);
      this.screenFlash -= dt * 0.4;
      if (this.screenFlash < 0) this.screenFlash = 0;
    }

    this.drawWeather(dt, time);
  }

  private drawWeather(dt: number, time: number): void {
    const g = this.weatherG;
    g.clear();
    if (this.weather.length === 0) return;
    for (const p of this.weather) {
      const t = time * 0.001;
      if (p.kind === 'petals') {
        p.x += (p.vx + Math.sin(t * 1.3 + p.phase) * 18) * dt;
        p.y += (p.vy + Math.cos(t * 1.1 + p.phase) * 10) * dt;
      } else if (p.kind === 'sparks') {
        p.x += (p.vx + Math.sin(t * 2 + p.phase) * 10) * dt;
        p.y += p.vy * dt;
      } else if (p.kind === 'snow') {
        p.x += (p.vx + Math.sin(t * 0.9 + p.phase) * 16) * dt;
        p.y += p.vy * dt;
      } else {
        p.x += (p.vx + Math.sin(t * 1.1 + p.phase) * 12) * dt;
        p.y += p.vy * dt;
      }
      if (p.y > WORLD_HEIGHT + 10) {
        p.y = -10;
        p.x = Math.random() * WORLD_WIDTH;
      }
      if (p.y < -12) {
        p.y = WORLD_HEIGHT + 8;
        p.x = Math.random() * WORLD_WIDTH;
      }
      if (p.x < -10) p.x = WORLD_WIDTH + 8;
      if (p.x > WORLD_WIDTH + 10) p.x = -8;
      if (p.kind === 'steam') {
        g.fillStyle(p.color, 0.14 + 0.08 * Math.sin(t + p.phase));
        g.fillCircle(p.x, p.y, p.size * 1.4);
      } else {
        g.fillStyle(p.color, p.kind === 'snow' ? 0.75 : 0.7);
        g.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size + (p.kind === 'sparks' || p.kind === 'embers' ? 2 : 0));
      }
    }
  }

  private drawWater(time: number): void {
    const g = this.waterG;
    g.clear();
    const theme = this.theme;
    const deep = hexToNum(theme.waterDeep);
    const main = hexToNum(theme.water);
    const hi = hexToNum(theme.waterHighlight);
    const lava = theme.hazard === 'lava';
    const t = time * 0.001;
    const step = 8;
    for (let x = 0; x < WORLD_WIDTH; x += step) {
      const wave = Math.round(Math.sin(x * 0.024 + t * (lava ? 0.9 : 1.8)) * (lava ? 4 : 3) + Math.sin(x * 0.061 - t * (lava ? 0.6 : 1.15)) * 1.5);
      const top = WATER_Y + wave;
      g.fillStyle(main, lava ? 0.95 : 0.88);
      g.fillRect(x, top, step, WORLD_HEIGHT - top);
      g.fillStyle(deep, lava ? 0.5 : 0.55);
      const deepTop = top + 14 + Math.round(Math.sin(x * 0.017 - t * 0.8) * 3);
      g.fillRect(x, deepTop, step, WORLD_HEIGHT - deepTop);
      if (Math.sin(x * 0.09 + t * 2.4) > 0.82) {
        g.fillStyle(hi, 0.7);
        g.fillRect(x, top + 2, step * 2, 2);
      }
      if (lava) {
        // glowing crust + bubbles
        g.fillStyle(0xffd23f, 0.55);
        g.fillRect(x, top, step, 2);
        const bubble = Math.sin(x * 0.13 + t * 2.1);
        if (bubble > 0.86) {
          g.fillStyle(0xffe067, 0.85);
          g.fillRect(x, top - 4, 4, 4);
        }
        if (Math.sin(x * 0.05 - t * 1.3) > 0.93) {
          g.fillStyle(0x5a2018, 0.7);
          g.fillRect(x, top + 4, step * 2, 3);
        }
      }
    }
  }
}
