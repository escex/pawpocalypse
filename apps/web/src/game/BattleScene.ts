import Phaser from 'phaser';
import {
  CAT_HEIGHT,
  CAT_MAX_HP,
  SIM_DT,
  WATER_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  carveCircle,
  getCatSkin,
  getMuzzle,
  getTheme,
  previewTrajectory,
  teamColor,
  WEAPONS,
  type CatEventMessage,
  type CatTrack,
  type CarveOp,
  type ExplosionEvent,
  type HitEvent,
  type ProjectileTrack,
  type RoomState,
  type ShotMessage,
  type ShotOutcome,
  type TerrainGrid,
  type ThemeDef,
  type ThemeId,
  type Vec2,
  type WeaponId,
} from '@pawpocalypse/shared';
import { paintBackground } from '../art/background';
import { carveOnCanvas, paintTerrain } from '../art/terrain';
import { catTextureKey, drawCatToCanvas, graveTextureKey, projectileTextureKey, registerBattleTextures } from '../art/textures';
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
  walk: number;
  angle: number;
}

interface Blast {
  x: number;
  y: number;
  radius: number;
  age: number;
  dur: number;
  color: number;
  flash: number;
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
  started: boolean;
}

interface PlaybackState {
  outcome: ShotOutcome;
  startMs: number;
  durationMs: number;
  tracks: PlaybackTrack[];
  catTrackMap: Map<string, CatTrack[]>;
  explosionsDone: number;
  hitsDone: number;
  bouncesDone: number;
  splashesDone: number;
  splitsDone: number;
}

function hexToNum(hex: string): number {
  return parseInt(hex.replace('#', ''), 16) || 0xffffff;
}

function easeOutCubic(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u;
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
  return {
    x: p0.x + (p1.x - p0.x) * frac,
    y: p0.y + (p1.y - p0.y) * frac,
    dx: (p1.x - prev.x) / Math.max(1, Math.min(pts.length - 1, i + 1) - Math.max(0, i - 1)),
    dy: (p1.y - prev.y) / Math.max(1, Math.min(pts.length - 1, i + 1) - Math.max(0, i - 1)),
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
  private terrainTex!: Phaser.Textures.CanvasTexture;
  private bgCtx!: CanvasRenderingContext2D;
  private terrainCtx!: CanvasRenderingContext2D;
  private waterG!: Phaser.GameObjects.Graphics;
  private fxG!: Phaser.GameObjects.Graphics;
  private previewG!: Phaser.GameObjects.Graphics;
  private worldG!: Phaser.GameObjects.Graphics;

  private ready = false;
  private booted = false;
  private terrainGrid: TerrainGrid | null = null;
  private theme: ThemeDef = getTheme('grassland');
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
  private lastPhase = '';
  private previewCacheKey = '';
  private previewCacheTime = 0;
  private previewPoints: Vec2[] = [];

  constructor() {
    super('battle');
  }

  create(): void {
    registerBattleTextures(this);

    const bg = this.textures.createCanvas('bg', WORLD_WIDTH, WORLD_HEIGHT);
    const terrain = this.textures.createCanvas('terrain', WORLD_WIDTH, WORLD_HEIGHT);
    if (!bg || !terrain) throw new Error('Canvas textures unavailable');
    this.bgTex = bg;
    this.terrainTex = terrain;
    this.bgCtx = bg.getContext();
    this.terrainCtx = terrain.getContext();
    this.add.image(0, 0, 'bg').setOrigin(0, 0).setDepth(0);
    this.add.image(0, 0, 'terrain').setOrigin(0, 0).setDepth(2);

    this.waterG = this.add.graphics().setDepth(6);
    this.fxG = this.add.graphics().setDepth(9);
    this.previewG = this.add.graphics().setDepth(10);
    this.worldG = this.add.graphics().setDepth(11);

    // Frame the 1280x720 world inside the canvas so the bottom HUD never hides the waterline.
    const cam = this.cameras.main;
    cam.setZoom(0.78);
    cam.centerOn(620, 423);

    const frame = this.add.graphics().setDepth(1);
    frame.lineStyle(8, 0x4a3a78, 1);
    frame.strokeRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    frame.lineStyle(3, 0x0d091c, 1);
    frame.strokeRect(-1.5, -1.5, WORLD_WIDTH + 3, WORLD_HEIGHT + 3);

    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      getBattleSession()?.onPointerMove(pointer.worldX, pointer.worldY);
    });
    this.input.on('wheel', (_pointer: Phaser.Input.Pointer, _objects: unknown, _dx: number, dy: number) => {
      getBattleSession()?.onWheel(dy);
    });

    this.lastPhase = '';
    this.ready = false;
    this.booted = true;
  }

  isBooted(): boolean {
    return this.booted;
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
    for (const p of this.popups) p.destroy();
    this.popups = [];
    this.waterG?.clear();
    this.fxG?.clear();
    this.previewG?.clear();
    this.worldG?.clear();
    this.previewCacheKey = '';

    paintBackground(this.bgCtx, this.theme, seed, terrain);
    paintTerrain(this.terrainCtx, terrain, this.theme);
    this.bgTex.refresh();
    this.terrainTex.refresh();
    this.lastPhase = 'playing';
    this.ready = true;
  }

  /** Rebuilds the terrain from an authoritative snapshot (used after reconnecting). */
  syncTerrain(terrain: TerrainGrid, seed: number, themeId: ThemeId): void {
    if (!this.bgCtx) return;
    const sameMap = this.ready && this.matchSeed === seed && this.theme.id === themeId;
    this.terrainGrid = terrain;
    this.theme = getTheme(themeId);
    this.matchSeed = seed;
    this.terrainRevision++;
    this.clearPlayback();
    this.overrides.clear();
    this.deadRefs.clear();
    this.deadPositions.clear();
    this.previewCacheKey = '';
    paintBackground(this.bgCtx, this.theme, seed, terrain);
    paintTerrain(this.terrainCtx, terrain, this.theme);
    this.bgTex.refresh();
    this.terrainTex.refresh();
    if (!sameMap) {
      this.lastPhase = 'playing';
    }
    this.ready = true;
  }

  private destroyCatVisual(v: CatVisual): void {
    v.sprite.destroy();
    v.label.destroy();
    v.grave.destroy();
  }

  private ensureCatVisual(ref: string, playerId: string, catIndex: number, skinId: string, colorIndex: number, name: string, x: number, y: number, facing: number, alive: boolean, hp: number): CatVisual {
    let v = this.cats.get(ref);
    const skin = getCatSkin(skinId);
    const team = teamColor(colorIndex);
    if (!v) {
      const phase = (catIndex * 1.7 + playerId.length * 0.61) % 6.28;
      const sprite = this.add.image(x, y, catTextureKey(skin.id, colorIndex)).setOrigin(0.5, 1).setDepth(5);
      const label = this.add
        .text(x, y - 64, name, {
          fontFamily: 'Trebuchet MS, Verdana, sans-serif',
          fontSize: '13px',
          fontStyle: 'bold',
          color: team.hex,
          stroke: '#0b0718',
          strokeThickness: 4,
        })
        .setOrigin(0.5, 0.5)
        .setDepth(12);
      const grave = this.add.image(x, y, graveTextureKey(colorIndex)).setOrigin(0.5, 0.88).setDepth(4).setVisible(false);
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
        walk: 0,
        angle: 0,
      };
      this.cats.set(ref, v);
    } else if (v.skinId !== skin.id || v.colorIndex !== colorIndex) {
      v.skinId = skin.id;
      v.colorIndex = colorIndex;
      v.sprite.setTexture(catTextureKey(skin.id, colorIndex));
      v.grave.setTexture(graveTextureKey(colorIndex));
      v.label.setColor(team.hex);
      v.grave.setTexture(graveTextureKey(colorIndex));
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
    const tracks: PlaybackTrack[] = outcome.projectiles.map((track) => ({ track, sprite: null, spin: 0, started: false }));
    this.playback = {
      outcome,
      startMs: performance.now(),
      durationMs: outcome.durationMs,
      tracks,
      catTrackMap,
      explosionsDone: 0,
      hitsDone: 0,
      bouncesDone: 0,
      splashesDone: 0,
      splitsDone: 0,
    };
    const weapon = WEAPONS[outcome.weaponId];
    if (weapon) getBattleSession()?.sound.shoot(outcome.weaponId);
  }

  private clearPlayback(): void {
    if (!this.playback) return;
    for (const pt of this.playback.tracks) {
      pt.sprite?.destroy();
      pt.sprite = null;
    }
    this.playback = null;
  }

  private advancePlayback(state: RoomState, nowMs: number): void {
    const pb = this.playback;
    if (!pb) return;
    const elapsedMs = nowMs - pb.startMs;
    const cur = Math.min(elapsedMs / 1000, pb.durationMs / 1000 + 0.1);
    const outcome = pb.outcome;

    // Explosions (terrain carve + FX)
    while (pb.explosionsDone < outcome.explosions.length && outcome.explosions[pb.explosionsDone].t <= cur) {
      const ev = outcome.explosions[pb.explosionsDone++];
      this.explosionVisual(ev);
    }
    // Bounces, splits, splashes, hits
    while (pb.bouncesDone < outcome.bounces.length && outcome.bounces[pb.bouncesDone].t <= cur) {
      const ev = outcome.bounces[pb.bouncesDone++];
      this.sfx()?.bounce();
      this.spawnBurst(ev.x, ev.y, 5, ['#ffe6a8', '#ffffff', this.theme.particle], 70, 0.3, 2);
    }
    while (pb.splitsDone < outcome.splits.length && outcome.splits[pb.splitsDone].t <= cur) {
      const ev = outcome.splits[pb.splitsDone++];
      this.sfx()?.split();
      this.spawnBurst(ev.x, ev.y, 14, ['#c49a68', '#7c5a34', '#e5c9a0', '#ffffff'], 150, 0.5, 4);
    }
    while (pb.splashesDone < outcome.splashes.length && outcome.splashes[pb.splashesDone].t <= cur) {
      const ev = outcome.splashes[pb.splashesDone++];
      this.splashVisual(ev.x, ev.y);
    }
    while (pb.hitsDone < outcome.hits.length && outcome.hits[pb.hitsDone].t <= cur) {
      const ev = outcome.hits[pb.hitsDone++];
      this.hitVisual(ev, state);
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
    // Cats that get support removed but don't have tracks yet should still follow state (they stay put). fine.

    // Projectile sprites & trails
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
        const scale = tr.kind === 'clusterlet' ? 1 : tr.kind === 'laser' ? 1.3 : tr.kind === 'yarn' || tr.kind === 'hairball' ? 1.25 : tr.kind === 'strike' ? 1.15 : 1.3;
        pt.sprite.setScale(scale);
        if (tr.kind === 'clusterlet') pt.sprite.setScale(0.95);
      }
      pt.sprite.setPosition(pos.x, pos.y);
      if (tr.kind === 'rocket' || tr.kind === 'laser') {
        pt.sprite.setRotation(Math.atan2(pos.dy, pos.dx));
      } else {
        pt.spin += 0.22;
        pt.sprite.setRotation(tr.kind === 'strike' ? Math.sin(pt.spin * 0.6) * 0.25 : pt.spin);
      }
    }

    if (elapsedMs >= pb.durationMs + 40) {
      this.finishPlayback();
    }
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
    const weapon = WEAPONS[ev.weaponId];
    const op: CarveOp = { x: ev.x, y: ev.y, r: ev.carveRadius };
    if (ev.carveRadius > 0) {
      carveOnCanvas(this.terrainCtx, op);
      this.terrainTex.refresh();
      if (this.terrainGrid) carveCircle(this.terrainGrid, ev.x, ev.y, ev.carveRadius);
      this.terrainRevision++;
    }
    const colorHex = weapon?.color ?? '#ffb347';
    const color = hexToNum(colorHex);
    this.blasts.push({
      x: ev.x,
      y: ev.y,
      radius: Math.max(20, ev.radius * 1.08),
      age: 0,
      dur: 0.55,
      color,
      flash: hexToNum('#fff3b8'),
    });
    const count = Math.min(34, 12 + Math.round(ev.radius / 3));
    const colors = ['#fff3b8', '#ffffff', colorHex, this.theme.particle, '#3a2f45'];
    this.spawnBurst(ev.x, ev.y, count, colors, ev.radius * 3.2, 0.75, 5);
    // dark smoke puffs
    this.spawnBurst(ev.x, ev.y, Math.round(count / 3), ['#4a3f58', '#2d263a', '#5b5068'], ev.radius * 1.6, 1.1, 6, -90);
    session?.sound.explosion(ev.radius / 52);
    if (session?.isShakeEnabled()) {
      const intensity = Math.min(0.012, 0.0035 + ev.radius * 0.00008);
      this.cameras.main.shake(170, intensity);
    }
  }

  private hitVisual(ev: HitEvent, state: RoomState): void {
    const v = this.cats.get(ev.catRef);
    const isExplosion = ev.kind === 'explosion';
    if (isExplosion) {
      if (v) {
        const px = v.renderX;
        const py = v.renderY - CAT_HEIGHT / 2;
        this.spawnBurst(px, py, 7, [teamColor(v.colorIndex).hex, '#ffffff', '#ffd23f'], 120, 0.45, 3);
        v.sprite.setTint(0xff8080).setTintMode(Phaser.TintModes.FILL);
        const spr = v.sprite;
        this.time.delayedCall(120, () => {
          if (spr && spr.active) spr.clearTint();
        });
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
      }
      if (ev.amount > 0) this.spawnPopup(v ? v.renderX : ev.x, v ? v.renderY - 44 : ev.y, `-${ev.amount}`, '#ffd23f');
      if (ev.killed) {
        this.sfx()?.death();
        this.markDead(ev.catRef, ev.x, ev.y + CAT_HEIGHT / 2);
      }
    } else if (ev.kind === 'water') {
      this.splashVisual(ev.x, WATER_Y);
      if (ev.killed) this.markDead(ev.catRef, ev.x, WATER_Y);
      this.spawnPopup(ev.x, WATER_Y - 30, 'SPLASH!', '#7bd8ff');
    }
  }

  private markDead(ref: string, x: number, y: number): void {
    this.deadRefs.add(ref);
    const v = this.cats.get(ref);
    const pos = v ? { x: v.renderX, y: v.renderY } : { x, y };
    this.deadPositions.set(ref, pos);
    this.spawnBurst(pos.x, pos.y - CAT_HEIGHT / 2, 18, ['#ffffff', '#ffd23f', '#ff7bb0', teamColor(v?.colorIndex ?? 0).hex], 190, 0.8, 4);
    const vv = this.cats.get(ref);
    if (vv) {
      vv.sprite.setVisible(false);
      vv.label.setVisible(false);
    }
  }

  private splashVisual(x: number, y: number): void {
    this.sfx()?.splash();
    const colors = ['#9ef2f2', '#7bd8ff', '#ffffff', this.theme.waterHighlight, this.theme.water];
    this.spawnBurst(x, Math.min(y, WATER_Y), 20, colors, 190, 0.65, 4, -110);
    this.blasts.push({ x, y: WATER_Y, radius: 28, age: 0, dur: 0.4, color: hexToNum(this.theme.waterHighlight), flash: hexToNum('#e8fbff') });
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
    if (this.particles.length > 700) {
      this.particles.splice(0, this.particles.length - 700);
    }
  }

  handleCatEvent(msg: CatEventMessage): void {
    if (!this.ready) return;
    this.hitVisual({ t: 0, x: msg.x, y: msg.y, catRef: msg.catRef, amount: msg.amount, kind: msg.kind, killed: msg.killed }, getBattleSession()?.getState() ?? ({} as RoomState));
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

    // Phase transitions
    if (state.phase !== this.lastPhase) {
      if (this.lastPhase === 'resolving' && state.phase !== 'resolving') {
        this.overrides.clear();
        this.deadRefs.clear();
      }
      this.lastPhase = state.phase;
    }

    this.syncCats(state);

    if (this.playback) {
      this.advancePlayback(state, performance.now());
    }

    this.updateCats(state, time, dt);
    this.drawWorld(state, session, time);
    this.drawPreview(state, session, time);
    this.updateFx(dt, time);
    this.drawWater(time);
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

  private updateCats(state: RoomState, time: number, dt: number): void {
    const session = getBattleSession();
    if (!session) return;
    const pb = this.playback;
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
        // Smooth interpolation toward the authoritative server position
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

      const movedX = Math.abs(v.renderX - v.prevX);
      const movedY = Math.abs(v.renderY - v.prevY);
      v.prevX = v.renderX;
      v.prevY = v.renderY;
      const walking = movedX > 0.35 && movedY < 2.5;
      if (walking) v.walk = Math.min(1, v.walk + dt * 8);
      else v.walk = Math.max(0, v.walk - dt * 8);

      let bob = 0;
      let tilt = 0;
      if (pb || this.overrides.has(v.ref)) {
        // knocked around / falling
        if (movedY > 0.8) {
          const targetTilt = Phaser.Math.Clamp((v.renderY - v.prevY) * 8, -16, 16);
          tilt = targetTilt;
        }
      } else if (walking) {
        bob = -Math.abs(Math.sin(time * 0.022 + v.phase)) * 3 * v.walk;
        tilt = Math.sin(time * 0.022 + v.phase) * 4 * v.walk;
      } else {
        bob = Math.sin(time * 0.0045 + v.phase) * 1.4;
      }
      v.angle = Phaser.Math.Linear(v.angle, tilt, 0.2);

      const x = Math.round(v.renderX * 2) / 2;
      const y = Math.round((v.renderY + bob) * 2) / 2;
      v.sprite.setPosition(x, y);
      v.sprite.setFlipX(v.facing === -1);
      v.sprite.setAngle(v.angle);
      const lift = v.catIndex === 1 ? 20 : 0;
      v.label.setPosition(Math.round(v.renderX), Math.round(v.renderY) - 64 - lift);
    });
  }

  private drawWorld(state: RoomState, session: GameSession, _time: number): void {
    const g = this.worldG;
    g.clear();

    // Health bars above every living cat
    this.cats.forEach((v) => {
      if (!v.alive || this.deadRefs.has(v.ref)) return;
      const w = 38;
      const h = 6;
      const lift = v.catIndex === 1 ? 20 : 0;
      const x = Math.round(v.renderX - w / 2);
      const y = Math.round(v.renderY) - 50 - lift;
      const pct = Math.max(0, Math.min(1, v.hp / CAT_MAX_HP));
      g.fillStyle(0x0b0718, 0.85);
      g.fillRect(x - 1, y - 1, w + 2, h + 2);
      g.fillStyle(0x3a2f55, 1);
      g.fillRect(x, y, w, h);
      const col = pct > 0.5 ? 0x7be06a : pct > 0.25 ? 0xffd23f : 0xff4d5a;
      g.fillStyle(col, 1);
      g.fillRect(x, y, Math.max(1, Math.round(w * pct)), h);
    });

    if (state.phase !== 'playing') {
      return;
    }

    const activePlayer = state.players.get(state.activePlayerId);
    const activeCat = activePlayer?.cats[state.activeCatIndex];
    const activeRef = activePlayer ? `${activePlayer.id}#${state.activeCatIndex}` : '';
    const activeVisual = this.cats.get(activeRef);

    // Active cat indicator
    if (activeVisual && activeCat && activeCat.alive && !this.deadRefs.has(activeRef)) {
      const bob = Math.abs(Math.sin(performance.now() * 0.006)) * 5;
      const ax = Math.round(activeVisual.renderX);
      const activeLift = activeVisual.catIndex === 1 ? 20 : 0;
      const ay = Math.round(activeVisual.renderY) - 88 - activeLift - bob;
      g.fillStyle(0xffd23f, 1);
      g.fillTriangle(ax - 13, ay - 15, ax + 13, ay - 15, ax, ay);
      g.fillStyle(0x0b0718, 1);
      g.fillTriangle(ax - 6, ay - 12, ax + 6, ay - 12, ax, ay - 5);
      g.fillStyle(0xffd23f, 1);
      g.fillTriangle(ax - 5, ay - 11, ax + 5, ay - 11, ax, ay - 6);
      // pulsing base ring
      const pulse = 0.35 + 0.25 * Math.sin(performance.now() * 0.006);
      g.lineStyle(2, 0xffd23f, pulse);
      g.strokeEllipse(Math.round(activeVisual.renderX), Math.round(activeVisual.renderY) - 1, 42, 12);
    }

    const preview = session.getPreview();
    if (preview && activeVisual && activeCat && activeCat.alive) {
      const weapon = WEAPONS[preview.weaponId];
      const color = hexToNum(weapon?.color ?? '#ffb347');
      if (weapon && weapon.aimMode === 'angle') {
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
        g.fillCircle(muzzle.x, muzzle.y, 3.2);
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
    const weapon = WEAPONS[preview.weaponId];
    if (!weapon) return;

    const activePlayer = state.players.get(state.activePlayerId);
    const activeCat = activePlayer?.cats[state.activeCatIndex];
    const activeRef = activePlayer ? `${activePlayer.id}#${state.activeCatIndex}` : '';
    const activeVisual = this.cats.get(activeRef);
    if (!activeVisual || !activeCat || !activeCat.alive) return;

    const color = hexToNum(weapon.color);

    if (weapon.aimMode === 'target') {
      // Reticle at target + approximate bomb drop columns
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
          g.fillStyle(0x0b0718, 0.45);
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
      // crosshair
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
    const key = `${preview.weaponId}|${preview.angleDeg.toFixed(1)}|${preview.power}|${preview.wind}|${muzzle.x.toFixed(0)}|${muzzle.y.toFixed(0)}|${this.terrainRevision}`;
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
      });
    }
    const pts = this.previewPoints;
    const stepEvery = preview.weaponId === 'laser' ? 1 : 4;
    for (let i = 0; i < pts.length; i += stepEvery) {
      const p = pts[i];
      const t = pts.length > 1 ? i / (pts.length - 1) : 0;
      const alpha = 0.85 - t * 0.55;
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

  private updateFx(dt: number, _time: number): void {
    const g = this.fxG;
    g.clear();

    // Projectile trails during playback
    if (this.playback) {
      const cur = (performance.now() - this.playback.startMs) / 1000;
      for (const pt of this.playback.tracks) {
        const tr = pt.track;
        if (cur < tr.t0 || cur > tr.endT) continue;
        if (tr.kind === 'rocket') {
          for (let k = 1; k <= 4; k++) {
            const p = sampleProjectileTrack(tr, cur - k * 0.028);
            if (!p) continue;
            const alpha = 0.55 * (1 - k / 5);
            g.fillStyle(k < 3 ? 0xffd23f : 0xff8a3c, alpha);
            const s = 5 - k;
            g.fillRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), s, s);
          }
        } else if (tr.kind === 'laser') {
          const p0 = tr.points[0];
          const p = sampleProjectileTrack(tr, cur);
          if (p && p0) {
            g.lineStyle(7, 0xff3d4f, 0.28);
            g.lineBetween(p0.x, p0.y, p.x, p.y);
            g.lineStyle(3, 0xff6d7a, 0.85);
            g.lineBetween(p0.x, p0.y, p.x, p.y);
            g.lineStyle(1, 0xffe6e9, 0.95);
            g.lineBetween(p0.x, p0.y, p.x, p.y);
          }
        } else if (tr.kind === 'strike' || tr.kind === 'clusterlet' || tr.kind === 'hairball') {
          for (let k = 1; k <= 3; k++) {
            const p = sampleProjectileTrack(tr, cur - k * 0.04);
            if (!p) continue;
            g.fillStyle(tr.kind === 'strike' ? 0xa6f08f : 0xe5c9a0, 0.4 * (1 - k / 4));
            g.fillRect(Math.round(p.x - 2), Math.round(p.y - 2), 4 - k, 4 - k);
          }
        }
      }
    }

    // Explosion blasts
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const b = this.blasts[i];
      b.age += dt;
      const t = Math.min(1, b.age / b.dur);
      if (t >= 1) {
        this.blasts.splice(i, 1);
        continue;
      }
      const e = easeOutCubic(t);
      const alpha = 1 - t;
      g.fillStyle(b.color, 0.5 * alpha);
      g.fillCircle(b.x, b.y, b.radius * (0.35 + 0.75 * e));
      g.fillStyle(b.flash, 0.9 * alpha * alpha);
      g.fillCircle(b.x, b.y, b.radius * 0.62 * e);
      g.fillStyle(0xffffff, alpha * alpha * 0.9);
      g.fillCircle(b.x, b.y, b.radius * 0.28 * e);
      g.lineStyle(3, 0xfff3b8, alpha * 0.6);
      g.strokeCircle(b.x, b.y, b.radius * (0.5 + 0.9 * e));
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
      if (p.y > WATER_Y + 4 && p.gravity > 0) {
        p.life = Math.min(p.life, 0.05);
      }
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      g.fillStyle(p.color, alpha);
      const s = Math.max(1, Math.round(p.size * (0.6 + 0.4 * alpha)));
      g.fillRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), s, s);
    }
  }

  private drawWater(time: number): void {
    const g = this.waterG;
    g.clear();
    const theme = this.theme;
    const deep = hexToNum(theme.waterDeep);
    const main = hexToNum(theme.water);
    const hi = hexToNum(theme.waterHighlight);
    const t = time * 0.001;
    const step = 8;
    for (let x = 0; x < WORLD_WIDTH; x += step) {
      const wave = Math.round(Math.sin(x * 0.024 + t * 1.8) * 3 + Math.sin(x * 0.061 - t * 1.15) * 1.5);
      const top = WATER_Y + wave;
      g.fillStyle(main, 0.88);
      g.fillRect(x, top, step, WORLD_HEIGHT - top);
      g.fillStyle(deep, 0.55);
      const deepTop = top + 14 + Math.round(Math.sin(x * 0.017 - t * 0.8) * 3);
      g.fillRect(x, deepTop, step, WORLD_HEIGHT - deepTop);
      if (Math.sin(x * 0.09 + t * 2.4) > 0.82) {
        g.fillStyle(hi, 0.7);
        g.fillRect(x, top + 2, step * 2, 2);
      }
    }
  }
}

export function drawPreviewCat(canvas: HTMLCanvasElement, skinId: string, teamIndex: number, scale = 6): void {
  drawCatToCanvas(canvas, skinId, teamIndex, scale);
}
