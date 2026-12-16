import type Phaser from 'phaser';
import { CAT_SKINS, TEAM_COLORS, teamColor, type CatSkin, type ProjectileKind, type WeaponId } from '@pawpocalypse/shared';

function teamHex(teamIndex: number): string {
  return TEAM_COLORS[((teamIndex % TEAM_COLORS.length) + TEAM_COLORS.length) % TEAM_COLORS.length].hex;
}

export function paintCat(
  ctx: CanvasRenderingContext2D,
  skin: CatSkin,
  teamIndex: number,
  scale: number,
  offsetX = 0,
  offsetY = 0,
): void {
  const collar = teamHex(teamIndex);
  for (let y = 0; y < skin.grid.length; y++) {
    const row = skin.grid[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '.') continue;
      const color = ch === 'C' ? collar : skin.colors[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(offsetX + x * scale, offsetY + y * scale, scale, scale);
    }
  }
}

export function drawCatToCanvas(canvas: HTMLCanvasElement, skinId: string, teamIndex: number, scale = 4): void {
  const skin = CAT_SKINS.find((s) => s.id === skinId) ?? CAT_SKINS[0];
  const size = 16 * scale;
  if (canvas.width !== size || canvas.height !== size) {
    canvas.width = size;
    canvas.height = size;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = false;
  paintCat(ctx, skin, teamIndex, scale);
}

export interface PixelArt {
  width: number;
  height: number;
  rows: string[];
  palette: Record<string, string>;
}

const GRAVE_ART: PixelArt = {
  width: 16,
  height: 16,
  palette: { G: '#a7a9b8', D: '#6c6e82', L: '#c9cbd8' },
  rows: [
    '................',
    '................',
    '....GGGGGGGG....',
    '...GGGGGGGGGG...',
    '...GGGTTTTGGG...',
    '...GGGGTTGGGG...',
    '...GGGGTTGGGG...',
    '...GGGGGGGGGG...',
    '...GGGGGGGGGG...',
    '....GGGGGGGG....',
    '.....GGGGGG.....',
    '......GGGG......',
    '......GGGG......',
    '.....GGGGGG.....',
    '....DDDDDDDD....',
    '................',
  ],
};

const PROJECTILE_ART: Record<string, PixelArt> = {
  proj_rocket: {
    width: 12,
    height: 8,
    palette: { R: '#ff5a4a', O: '#ff9a3c', W: '#d7dce8', D: '#5d6478', C: '#7bd8ff', Y: '#ffe067', F: '#ffb347' },
    rows: [
      '......RRR...',
      '.....RRRRR..',
      '..OOOWWWWWW.',
      '.OOOWWCCWWWW',
      '.OOOWWCCWWWW',
      '..OOOWWWWWW.',
      '.....DDDDD..',
      '......DDD...',
    ],
  },
  proj_yarn: {
    width: 8,
    height: 8,
    palette: { P: '#ff7bb0', D: '#c9487e', L: '#ffc2dc' },
    rows: [
      '..PPPP..',
      '.PDPPLP.',
      'PPDPPPDP',
      'PPPDPPLP',
      'PLPPPPDP',
      'PPDLPPDP',
      '.PDPDLP.',
      '..PPPP..',
    ],
  },
  proj_hairball: {
    width: 8,
    height: 8,
    palette: { B: '#b48a5a', D: '#7c5a34', L: '#d9b98a' },
    rows: [
      '.DBBBBD.',
      'DBLBBBBd'.replace('d', 'D'),
      'BBDBBDBB',
      'BBBDBBBB',
      'BLBBBDBB',
      'BBBDBBLB',
      'DBBBBBBd'.replace('d', 'D'),
      '.DBBBBD.',
    ],
  },
  proj_clusterlet: {
    width: 6,
    height: 6,
    palette: { B: '#c49a68', D: '#7c5a34', L: '#e5c9a0' },
    rows: [
      '.DBBD.',
      'DBLBBB',
      'BBDBBB',
      'BBBLBD',
      'DBBBBD',
      '.DBBD.',
    ],
  },
  proj_laser: {
    width: 8,
    height: 4,
    palette: { R: '#ff3d4f', W: '#ffd7da' },
    rows: [
      '...RRRR.',
      '.RRWWWWR',
      '.RRWWWWR',
      '...RRRR.',
    ],
  },
  proj_strike: {
    width: 8,
    height: 10,
    palette: { G: '#5ec84a', D: '#2f7a2a', L: '#a6f08f', Y: '#ffe067', B: '#3a2a1a' },
    rows: [
      '...GG...',
      '..GGGG..',
      '.GGDGGG.',
      '..GGGG..',
      '..YYYY..',
      '.GGGGGG.',
      'GGLGGGGD',
      'GGGGGGDD',
      '.GGGGDD.',
      '..GGDD..',
    ],
  },
};

const GRAVE_KEY_PREFIX = 'grave_';

function createPixelTexture(scene: Phaser.Scene, key: string, art: PixelArt, scale: number, teamIndex?: number): void {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.createCanvas(key, art.width * scale, art.height * scale);
  if (!tex) return;
  const ctx = tex.getContext();
  ctx.imageSmoothingEnabled = false;
  const team = teamIndex !== undefined ? teamColor(teamIndex).hex : '#ffffff';
  for (let y = 0; y < art.rows.length; y++) {
    const row = art.rows[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '.') continue;
      const color = ch === 'T' ? team : art.palette[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  tex.refresh();
}

export function catTextureKey(skinId: string, teamIndex: number): string {
  return `cat_${skinId}_${teamIndex}`;
}

export function graveTextureKey(teamIndex: number): string {
  return `${GRAVE_KEY_PREFIX}${teamIndex}`;
}

export function projectileTextureKey(kind: ProjectileKind): string {
  switch (kind) {
    case 'rocket':
      return 'proj_rocket';
    case 'yarn':
      return 'proj_yarn';
    case 'hairball':
      return 'proj_hairball';
    case 'clusterlet':
      return 'proj_clusterlet';
    case 'laser':
      return 'proj_laser';
    case 'strike':
      return 'proj_strike';
  }
}

export function registerBattleTextures(scene: Phaser.Scene): void {
  for (const skin of CAT_SKINS) {
    for (let t = 0; t < TEAM_COLORS.length; t++) {
      const key = catTextureKey(skin.id, t);
      if (scene.textures.exists(key)) continue;
      const tex = scene.textures.createCanvas(key, 32, 32);
      if (!tex) continue;
      const ctx = tex.getContext();
      ctx.imageSmoothingEnabled = false;
      paintCat(ctx, skin, t, 2);
      tex.refresh();
    }
  }
  for (let t = 0; t < TEAM_COLORS.length; t++) {
    createPixelTexture(scene, graveTextureKey(t), GRAVE_ART, 2, t);
  }
  for (const key of Object.keys(PROJECTILE_ART)) {
    createPixelTexture(scene, key, PROJECTILE_ART[key], 2);
  }
}

// ---------------------------------------------------------------------------
// Weapon icons for DOM canvases
// ---------------------------------------------------------------------------

function fillCircleCells(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string, s: number, size = 16): void {
  ctx.fillStyle = color;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx + 0.5;
      const dy = y - cy + 0.5;
      if (dx * dx + dy * dy <= r * r) {
        ctx.fillRect(x * s, y * s, s, s);
      }
    }
  }
}

function px(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, w = 1, h = 1, s = 2): void {
  ctx.fillStyle = color;
  ctx.fillRect(x * s, y * s, w * s, h * s);
}

export function drawWeaponIcon(canvas: HTMLCanvasElement, weaponId: WeaponId): void {
  const size = 32;
  if (canvas.width !== size || canvas.height !== size) {
    canvas.width = size;
    canvas.height = size;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = false;
  const s = 2;
  if (weaponId === 'zooka') {
    // flame
    px(ctx, '#ff5a4a', 2, 8, 2, 2, s);
    px(ctx, '#ffb347', 1, 7, 2, 3, s);
    px(ctx, '#ffe067', 0, 8, 1, 1, s);
    // body
    px(ctx, '#4a3a78', 5, 5, 8, 6, s);
    px(ctx, '#cfd6e6', 6, 6, 6, 4, s);
    px(ctx, '#9aa6c0', 6, 9, 6, 1, s);
    px(ctx, '#7bd8ff', 8, 7, 2, 2, s);
    // nose + fins
    px(ctx, '#ff5a4a', 13, 6, 1, 4, s);
    px(ctx, '#ff7a5a', 14, 7, 1, 2, s);
    px(ctx, '#ffb347', 5, 4, 2, 1, s);
    px(ctx, '#ffb347', 5, 11, 2, 1, s);
  } else if (weaponId === 'yarn') {
    fillCircleCells(ctx, 8, 8, 6.4, '#c9487e', s);
    fillCircleCells(ctx, 8, 8, 5.4, '#ff7bb0', s);
    // yarn stripes
    px(ctx, '#c9487e', 6, 4, 2, 1, s);
    px(ctx, '#c9487e', 8, 5, 2, 1, s);
    px(ctx, '#c9487e', 5, 7, 2, 1, s);
    px(ctx, '#c9487e', 9, 8, 2, 1, s);
    px(ctx, '#c9487e', 7, 10, 3, 1, s);
    px(ctx, '#ffc2dc', 5, 5, 1, 1, s);
    px(ctx, '#ffc2dc', 6, 4, 1, 1, s);
    px(ctx, '#ffc2dc', 4, 6, 1, 1, s);
    // loose thread
    px(ctx, '#ff7bb0', 12, 12, 2, 1, s);
    px(ctx, '#ff7bb0', 13, 13, 1, 2, s);
  } else if (weaponId === 'hairball') {
    fillCircleCells(ctx, 6, 9, 4.2, '#7c5a34', s);
    fillCircleCells(ctx, 5.5, 8.5, 3.4, '#b48a5a', s);
    fillCircleCells(ctx, 10, 6.5, 4, '#7c5a34', s);
    fillCircleCells(ctx, 9.5, 6, 3.2, '#b48a5a', s);
    fillCircleCells(ctx, 10.5, 11, 4, '#7c5a34', s);
    fillCircleCells(ctx, 10, 10.5, 3.2, '#c49a68', s);
    px(ctx, '#e5c9a0', 5, 7, 1, 1, s);
    px(ctx, '#e5c9a0', 9, 4, 1, 1, s);
    px(ctx, '#e5c9a0', 9, 9, 1, 1, s);
    px(ctx, '#5a3f22', 7, 12, 1, 1, s);
    px(ctx, '#5a3f22', 12, 13, 1, 1, s);
  } else if (weaponId === 'laser') {
    // pointer gadget bottom-left
    px(ctx, '#2a2440', 2, 10, 6, 5, s);
    px(ctx, '#4a4468', 3, 11, 4, 3, s);
    px(ctx, '#ff3d4f', 7, 11, 2, 2, s);
    // beam
    for (let i = 0; i < 8; i++) {
      px(ctx, '#ff3d4f', 8 + i, 10 - i, 1, 1, s);
      if (i > 0 && i < 7) px(ctx, '#ff9aa2', 8 + i, 11 - i, 1, 1, s);
    }
    // sparkle at tip
    px(ctx, '#ffffff', 14, 3, 1, 1, s);
    px(ctx, '#ffd23f', 13, 2, 1, 1, s);
    px(ctx, '#ffd23f', 15, 2, 1, 1, s);
    px(ctx, '#ffd23f', 14, 1, 1, 1, s);
    px(ctx, '#ff9aa2', 14, 4, 1, 1, s);
  } else {
    // catnip strike
    fillCircleCells(ctx, 8, 10, 5.4, '#2f7a2a', s);
    fillCircleCells(ctx, 8, 10, 4.4, '#5ec84a', s);
    fillCircleCells(ctx, 8, 10.3, 2.3, '#7be06a', s);
    // leaves
    px(ctx, '#2f7a2a', 7, 3, 2, 2, s);
    px(ctx, '#5ec84a', 5, 4, 2, 1, s);
    px(ctx, '#5ec84a', 9, 4, 2, 1, s);
    px(ctx, '#a6f08f', 6, 8, 2, 1, s);
    px(ctx, '#a6f08f', 7, 7, 1, 1, s);
    px(ctx, '#ffe067', 10, 12, 1, 1, s);
    px(ctx, '#ffe067', 5, 12, 1, 1, s);
  }
}
