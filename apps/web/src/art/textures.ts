import type Phaser from 'phaser';
import { CATS_PER_TEAM, CAT_SKINS, TEAM_COLORS, teamColor, type CatSkin, type ProjectileKind, type PropKind, type ThemeId, type WeaponId } from '@pawpocalypse/shared';

function teamHex(teamIndex: number): string {
  return TEAM_COLORS[((teamIndex % TEAM_COLORS.length) + TEAM_COLORS.length) % TEAM_COLORS.length].hex;
}

export type CatExpression = 'normal' | 'hurt' | 'ko' | 'happy';

const EYE_BOXES: Array<{ x0: number; y0: number }> = [
  { x0: 4, y0: 10 },
  { x0: 14, y0: 10 },
];

function expressionGrid(skin: CatSkin, expression: CatExpression): string[] {
  if (expression === 'normal') return skin.grid;
  const g = skin.grid.map((row) => row.split(''));
  const fur = skin.colors.O ?? '#ff9a3c';
  void fur;
  // Clear eye boxes back to fur
  for (const box of EYE_BOXES) {
    for (let y = box.y0; y < box.y0 + 4; y++) {
      for (let x = box.x0; x < box.x0 + 6; x++) {
        if (g[y]) g[y][x] = 'O';
      }
    }
  }
  const put = (x: number, y: number, ch: string): void => {
    if (g[y] && x >= 0 && x < 24) g[y][x] = ch;
  };
  if (expression === 'ko') {
    for (const box of EYE_BOXES) {
      for (let i = 0; i < 4; i++) {
        put(box.x0 + 1 + i, box.y0 + i, 'K');
        put(box.x0 + 4 - i, box.y0 + i, 'K');
      }
    }
  } else if (expression === 'hurt') {
    for (const box of EYE_BOXES) {
      for (let i = 0; i < 4; i++) {
        put(box.x0 + 1 + i, box.y0 + 1 + (i % 2 === 0 ? 0 : 1), 'K');
        put(box.x0 + 1 + i, box.y0 + 2 + (i % 2 === 0 ? 0 : -1), 'K');
      }
    }
  } else if (expression === 'happy') {
    for (const box of EYE_BOXES) {
      put(box.x0 + 0, box.y0 + 2, 'K');
      put(box.x0 + 1, box.y0 + 1, 'K');
      put(box.x0 + 2, box.y0 + 0, 'K');
      put(box.x0 + 3, box.y0 + 0, 'K');
      put(box.x0 + 4, box.y0 + 1, 'K');
      put(box.x0 + 5, box.y0 + 2, 'K');
    }
  }
  return g.map((row) => row.join(''));
}

/**
 * Paints a 24x24 cat grid with a 1-cell automatic dark outline, expressive eye variants and
 * procedural whiskers. Scale is in pixels per grid cell (2 => 48x48 logical sprite).
 */
export function paintCat(
  ctx: CanvasRenderingContext2D,
  skin: CatSkin,
  teamIndex: number,
  scale: number,
  expression: CatExpression = 'normal',
  offsetX = 0,
  offsetY = 0,
): void {
  const collar = teamHex(teamIndex);
  const grid = expressionGrid(skin, expression);
  const ink = skin.colors.K ?? '#1a1220';
  const colorFor = (ch: string): string | undefined => (ch === 'C' ? collar : skin.colors[ch]);
  const size = 24;
  // Outline pass (4-neighbour silhouette outline)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (grid[y][x] !== '.') continue;
      let edge = false;
      if (x > 0 && grid[y][x - 1] !== '.') edge = true;
      if (x < size - 1 && grid[y][x + 1] !== '.') edge = true;
      if (y > 0 && grid[y - 1][x] !== '.') edge = true;
      if (y < size - 1 && grid[y + 1][x] !== '.') edge = true;
      if (edge) {
        ctx.fillStyle = ink;
        ctx.fillRect(offsetX + x * scale, offsetY + y * scale, scale, scale);
      }
    }
  }
  // Body pass
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const ch = grid[y][x];
      if (ch === '.') continue;
      const color = colorFor(ch);
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(offsetX + x * scale, offsetY + y * scale, scale, scale);
    }
  }
  // Whiskers (thin cream lines extending from the cheeks)
  const whisker = skin.colors.L ?? '#fff2d8';
  ctx.fillStyle = whisker;
  const whiskerCells: Array<[number, number]> = [
    [12, 0],
    [12, 1],
    [13, 0],
    [14, 0],
    [14, 1],
  ];
  for (const [y, x] of whiskerCells) {
    ctx.fillRect(offsetX + x * scale, offsetY + y * scale, scale, scale);
    ctx.fillRect(offsetX + (size - 1 - x) * scale, offsetY + y * scale, scale, scale);
  }
}

export function drawCatToCanvas(canvas: HTMLCanvasElement, skinId: string, teamIndex: number, scale = 4, expression: CatExpression = 'normal'): void {
  const skin = CAT_SKINS.find((s) => s.id === skinId) ?? CAT_SKINS[0];
  const size = 26 * scale;
  if (canvas.width !== size || canvas.height !== size) {
    canvas.width = size;
    canvas.height = size;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = false;
  paintCat(ctx, skin, teamIndex, scale, expression, scale, scale);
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
    rows: ['......RRR...', '.....RRRRR..', '..OOOWWWWWW.', '.OOOWWCCWWWW', '.OOOWWCCWWWW', '..OOOWWWWWW.', '.....DDDDD..', '......DDD...'],
  },
  proj_yarn: {
    width: 8,
    height: 8,
    palette: { P: '#ff7bb0', D: '#c9487e', L: '#ffc2dc' },
    rows: ['..PPPP..', '.PDPPLP.', 'PPDPPPDP', 'PPPDPPLP', 'PLPPPPDP', 'PPDLPPDP', '.PDPDLP.', '..PPPP..'],
  },
  proj_hairball: {
    width: 8,
    height: 8,
    palette: { B: '#b48a5a', D: '#7c5a34', L: '#d9b98a' },
    rows: ['.DBBBBD.', 'DBLBBBDD', 'BBDBBDBB', 'BBBDBBBB', 'BLBBBDBB', 'BBBDBBLB', 'DBBBBBBD', '.DBBBBD.'],
  },
  proj_clusterlet: {
    width: 6,
    height: 6,
    palette: { B: '#c49a68', D: '#7c5a34', L: '#e5c9a0' },
    rows: ['.DBBD.', 'DBLBBB', 'BBDBBB', 'BBBLBD', 'DBBBBD', '.DBBD.'],
  },
  proj_laser: {
    width: 8,
    height: 4,
    palette: { R: '#ff3d4f', W: '#ffd7da' },
    rows: ['...RRRR.', '.RRWWWWR', '.RRWWWWR', '...RRRR.'],
  },
  proj_strike: {
    width: 8,
    height: 10,
    palette: { G: '#5ec84a', D: '#2f7a2a', L: '#a6f08f', Y: '#ffe067', B: '#3a2a1a' },
    rows: ['...GG...', '..GGGG..', '.GGDGGG.', '..GGGG..', '..YYYY..', '.GGGGGG.', 'GGLGGGGD', 'GGGGGGDD', '.GGGGDD.', '..GGDD..'],
  },
  proj_pellet: {
    width: 6,
    height: 6,
    palette: { Y: '#ffe067', O: '#ffb347', W: '#fff7d6' },
    rows: ['...YY.', '..YOOY', '.YOWOY', '.YOWY.', '..YOY.', '...Y..'],
  },
  proj_tunatin: {
    width: 10,
    height: 8,
    palette: { S: '#cfd9e4', D: '#7d8fa6', C: '#5ec8d8', L: '#eafcff', F: '#ffd166', K: '#2a3340' },
    rows: ['..SSSSSS..', '.SLLLLLLS.', 'SCLCFCFCCS', 'SCFFCFFCCS', 'SCLCFCFCCS', '.SLLLLLLS.', '..DDDDDD..', '...DDDD...'],
  },
  proj_merang: {
    width: 12,
    height: 8,
    palette: { T: '#e8a44a', D: '#a86426', L: '#ffe0a8', B: '#5ec8f0', W: '#ffffff' },
    rows: ['...TTTTT....', '..TLLLLTT...', '.TLTTTTLTT..', '.DTBTTBTTT..', '..DTTTTTTDT.', '...DTTTTDD..', '....DDDD....', '.....DD.....'],
  },
  proj_drill: {
    width: 12,
    height: 10,
    palette: { S: '#aab6c8', D: '#5f6b7d', B: '#b06a3a', L: '#ffc98a', W: '#eef4ff' },
    rows: ['........SS..', '.......SWSS.', '......SWSSS.', '.....SWSSDS.', '....SWSSDS..', '...SWSSDS...', '..BBSSDS....', '.BBLLBDS....', 'BBLLBB......', 'BBB........'],
  },
  proj_cloud: {
    width: 10,
    height: 10,
    palette: { P: '#a56bd8', D: '#6b3fa0', L: '#e3c8ff', W: '#ffffff', G: '#5ec84a' },
    rows: ['...GG.....', '..GGGG....', '..PPPP....', '.PLPPPPD..', 'PLPPPPPPD.', 'PLPDPPPPD.', 'PPPPPPPDD.', '.PPPPDDD..', '..DDDDD...', '...DDD....'],
  },
  proj_napalm: {
    width: 12,
    height: 8,
    palette: { R: '#ff5a2a', O: '#ff9a3c', Y: '#ffe067', W: '#fff3b8', D: '#8f2f14', C: '#5ec8d8' },
    rows: ['..YY........', '.YOOY..RRR..', 'YOWOYRRRRRR.', 'YOOORRCRRRRR', 'YOWOYRRRRRR.', '.YOOY..DDD..', '..YY....D...', '............'],
  },
  proj_vortex: {
    width: 12,
    height: 12,
    palette: { P: '#9b6bff', D: '#5a2fa8', L: '#d8c8ff', W: '#ffffff', C: '#7bd8ff' },
    rows: ['....PPPP....', '..PPLLLLPP..', '.PLWWLLPPDP.', '.PLWLLPPDDP.', 'PLLLPPDDPPDP', 'PPLPPDDPPCDP', 'PPDPPDDPCCDP', '.PDDPPCCCDP.', '.PDDPCCCDDP.', '..PDCCCDDP..', '..PPDDDDPP..', '....PPPP....'],
  },
  proj_cannon: {
    width: 16,
    height: 10,
    palette: { R: '#ff4d8a', O: '#ff9a3c', Y: '#ffd23f', W: '#e6ecf7', D: '#4a3a78', C: '#7bd8ff', P: '#ff7bb0' },
    rows: ['.......RRRR.....', '......RRRRRR....', '...OOOWWWWWWWR..', '..OOOWWCCWWWWWRR', '.OOOOWWCCWWWWWRR', '.OOOOWWWWWWWWWRR', '..OOOWWWWWWWRR..', '...OOODDDDDDR...', '....YYDDDDD.....', '.....YY........'],
  },
  proj_mine: {
    width: 10,
    height: 8,
    palette: { K: '#3a3f52', D: '#20232f', L: '#8a94ad', R: '#ff4d5a', W: '#ffd7da', Y: '#ffd23f' },
    rows: ['....R.....', '...RWR....', '..KYYYK...', '.KKKKKKK..', 'KKLKKKLKK.', 'KDKKKKKDK.', '.KKDDDKK..', '..KDKDK...'],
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

export function catTextureKey(skinId: string, teamIndex: number, expression: CatExpression = 'normal'): string {
  return `cat_${skinId}_${teamIndex}${expression === 'normal' ? '' : `_${expression}`}`;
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
    case 'pellet':
      return 'proj_pellet';
    case 'tunatin':
      return 'proj_tunatin';
    case 'merang':
      return 'proj_merang';
    case 'drill':
      return 'proj_drill';
    case 'cloud':
      return 'proj_cloud';
    case 'napalm':
      return 'proj_napalm';
    case 'vortex':
      return 'proj_vortex';
    case 'cannon':
      return 'proj_cannon';
    case 'mine':
      return 'proj_mine';
  }
}

export function propTextureKey(env: ThemeId, kind: PropKind): string {
  return `prop_${env}_${kind}`;
}

export function hazardMineTextureKey(): string {
  return 'hazard_mine';
}

const PROJECTILE_KEYS = Object.keys(PROJECTILE_ART);

export function registerBattleTextures(scene: Phaser.Scene): void {
  for (const skin of CAT_SKINS) {
    for (let t = 0; t < TEAM_COLORS.length; t++) {
      for (const expr of ['normal', 'hurt', 'ko', 'happy'] as CatExpression[]) {
        const key = catTextureKey(skin.id, t, expr);
        if (scene.textures.exists(key)) continue;
        const tex = scene.textures.createCanvas(key, 52, 52);
        if (!tex) continue;
        const ctx = tex.getContext();
        ctx.imageSmoothingEnabled = false;
        paintCat(ctx, skin, t, 2, expr, 2, 2);
        tex.refresh();
      }
    }
  }
  for (let t = 0; t < TEAM_COLORS.length; t++) {
    createPixelTexture(scene, graveTextureKey(t), GRAVE_ART, 2, t);
  }
  for (const key of PROJECTILE_KEYS) {
    createPixelTexture(scene, key, PROJECTILE_ART[key], 2);
  }
  createPixelTexture(scene, hazardMineTextureKey(), PROJECTILE_ART.proj_mine, 2);
  for (const env of ['garden', 'junkyard', 'arctic', 'volcano', 'kitchen'] as ThemeId[]) {
    for (const kind of ['barrel', 'boomcrate', 'crate', 'rock'] as PropKind[]) {
      createPropTexture(scene, env, kind);
    }
  }
  registerWeatherTextures(scene);
}

// ---------------------------------------------------------------------------
// Prop textures (environment styled, bottom-anchored)
// ---------------------------------------------------------------------------

const ENV_PROP_PALETTES: Record<ThemeId, { wood: string; woodD: string; woodL: string; metal: string; metalD: string; metalL: string; rock: string; rockD: string; rockL: string; accent: string }> = {
  garden: { wood: '#9a6a3c', woodD: '#633f21', woodL: '#c4915a', metal: '#8f97a6', metalD: '#5b6270', metalL: '#d0d8e4', rock: '#7c808f', rockD: '#4f5362', rockL: '#a9aec0', accent: '#ff7bb0' },
  junkyard: { wood: '#8a6a48', woodD: '#5a4028', woodL: '#b79066', metal: '#9aa3b4', metalD: '#5c6476', metalL: '#dbe2ee', rock: '#777b88', rockD: '#4a4e5b', rockL: '#a6abb8', accent: '#ffd23f' },
  arctic: { wood: '#8f7052', woodD: '#5d4630', woodL: '#c2a07c', metal: '#a7bad0', metalD: '#65788f', metalL: '#e1f0ff', rock: '#8d9ab0', rockD: '#5c6a80', rockL: '#c4d2e4', accent: '#7bd8ff' },
  volcano: { wood: '#6b4630', woodD: '#402719', woodL: '#94684a', metal: '#8a7d86', metalD: '#544a52', metalL: '#b8a9b3', rock: '#55454f', rockD: '#332830', rockL: '#7f6a76', accent: '#ff7a3d' },
  kitchen: { wood: '#a06a3a', woodD: '#6b4320', woodL: '#cf9762', metal: '#b8c2cc', metalD: '#7c8894', metalL: '#eff5fa', rock: '#b08c68', rockD: '#7c5e40', rockL: '#d8b896', accent: '#ff6b6b' },
};

function createPropTexture(scene: Phaser.Scene, env: ThemeId, kind: PropKind): void {
  const key = propTextureKey(env, kind);
  if (scene.textures.exists(key)) return;
  const size = 48;
  const tex = scene.textures.createCanvas(key, size, size);
  if (!tex) return;
  const ctx = tex.getContext();
  ctx.imageSmoothingEnabled = false;
  const pal = ENV_PROP_PALETTES[env];
  const s = 2;
  const px = (color: string, x: number, y: number, w = 1, h = 1): void => {
    ctx.fillStyle = color;
    ctx.fillRect(x * s, y * s, w * s, h * s);
  };
  // 24x24 cell canvas; props anchored to bottom rows (row 23)
  if (kind === 'barrel') {
    const accent = env === 'kitchen' ? '#5ec8d8' : env === 'garden' ? '#ff7bb0' : '#ff5d73';
    const metal = pal.metal;
    const metalD = pal.metalD;
    const metalL = pal.metalL;
    // outline
    px(metalD, 6, 8, 12, 15);
    px(metal, 7, 7, 10, 15);
    px(metalL, 8, 8, 2, 12);
    px(metalD, 15, 9, 2, 12);
    px(metal, 7, 6, 10, 2);
    px(metalD, 6, 11, 12, 2);
    px(metalD, 6, 17, 12, 2);
    px(accent, 8, 12, 8, 5);
    px('#ffffff', 10, 13, 4, 1);
    px('#ffffff', 11, 14, 2, 2);
    px(metalD, 6, 21, 12, 2);
    px(metalL, 9, 9, 1, 2);
  } else if (kind === 'boomcrate') {
    px(pal.woodD, 5, 9, 14, 14);
    px(pal.wood, 6, 10, 12, 12);
    px(pal.woodL, 6, 10, 12, 2);
    px(pal.woodD, 6, 15, 12, 2);
    px(pal.woodD, 12, 10, 2, 12);
    px(pal.accent, 8, 12, 5, 5);
    px('#1a1420', 10, 13, 1, 2);
    px(pal.metalD, 15, 5, 2, 5);
    px('#ffd23f', 14, 4, 3, 3);
    px('#ff7a3d', 16, 3, 2, 2);
  } else if (kind === 'crate') {
    px(pal.woodD, 5, 9, 14, 14);
    px(pal.wood, 6, 10, 12, 12);
    px(pal.woodL, 6, 10, 12, 2);
    px(pal.woodL, 6, 11, 2, 10);
    px(pal.woodD, 16, 12, 2, 10);
    px(pal.woodD, 12, 10, 2, 12);
    px(pal.woodD, 8, 12, 2, 2);
    px(pal.woodD, 14, 18, 2, 2);
  } else {
    // rock
    px(pal.rockD, 4, 14, 16, 9);
    px(pal.rock, 5, 12, 14, 11);
    px(pal.rock, 7, 10, 10, 3);
    px(pal.rockL, 7, 11, 5, 3);
    px(pal.rockL, 9, 10, 3, 1);
    px(pal.rockD, 12, 15, 5, 3);
    px(pal.rockD, 6, 18, 4, 2);
    px(pal.rockD, 5, 21, 14, 2);
  }
  tex.refresh();
}

function registerWeatherTextures(scene: Phaser.Scene): void {
  const specs: Array<{ key: string; color: string; w: number; h: number }> = [
    { key: 'weather_petal', color: '#ffb7d5', w: 4, h: 4 },
    { key: 'weather_snow', color: '#ffffff', w: 4, h: 4 },
    { key: 'weather_ember', color: '#ffb347', w: 4, h: 4 },
    { key: 'weather_spark', color: '#ffe067', w: 3, h: 5 },
    { key: 'weather_steam', color: '#fff3e0', w: 8, h: 8 },
  ];
  for (const sp of specs) {
    if (scene.textures.exists(sp.key)) continue;
    const tex = scene.textures.createCanvas(sp.key, sp.w, sp.h);
    if (!tex) continue;
    const ctx = tex.getContext();
    ctx.fillStyle = sp.color;
    if (sp.key === 'weather_steam') {
      ctx.globalAlpha = 0.6;
      ctx.fillRect(1, 2, 6, 4);
      ctx.fillRect(2, 0, 4, 8);
    } else if (sp.key === 'weather_petal') {
      ctx.fillRect(0, 1, 4, 2);
      ctx.fillRect(1, 0, 2, 4);
    } else {
      ctx.fillRect(0, 0, sp.w, sp.h);
    }
    tex.refresh();
  }
}

// ---------------------------------------------------------------------------
// Weapon icons for DOM canvases (32x32 -> 16x16 cells at 2px)
// ---------------------------------------------------------------------------

function fillCircleCells(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string, s: number, size = 16): void {
  ctx.fillStyle = color;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx + 0.5;
      const dy = y - cy + 0.5;
      if (dx * dx + dy * dy <= r * r) ctx.fillRect(x * s, y * s, s, s);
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
    px(ctx, '#ff5a4a', 2, 8, 2, 2, s);
    px(ctx, '#ffb347', 1, 7, 2, 3, s);
    px(ctx, '#ffe067', 0, 8, 1, 1, s);
    px(ctx, '#4a3a78', 5, 5, 8, 6, s);
    px(ctx, '#cfd6e6', 6, 6, 6, 4, s);
    px(ctx, '#9aa6c0', 6, 9, 6, 1, s);
    px(ctx, '#7bd8ff', 8, 7, 2, 2, s);
    px(ctx, '#ff5a4a', 13, 6, 1, 4, s);
    px(ctx, '#ff7a5a', 14, 7, 1, 2, s);
    px(ctx, '#ffb347', 5, 4, 2, 1, s);
    px(ctx, '#ffb347', 5, 11, 2, 1, s);
  } else if (weaponId === 'yarn') {
    fillCircleCells(ctx, 8, 8, 6.4, '#c9487e', s);
    fillCircleCells(ctx, 8, 8, 5.4, '#ff7bb0', s);
    px(ctx, '#c9487e', 6, 4, 2, 1, s);
    px(ctx, '#c9487e', 8, 5, 2, 1, s);
    px(ctx, '#c9487e', 5, 7, 2, 1, s);
    px(ctx, '#c9487e', 9, 8, 2, 1, s);
    px(ctx, '#c9487e', 7, 10, 3, 1, s);
    px(ctx, '#ffc2dc', 5, 5, 1, 1, s);
    px(ctx, '#ffc2dc', 6, 4, 1, 1, s);
    px(ctx, '#ffc2dc', 4, 6, 1, 1, s);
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
    px(ctx, '#2a2440', 2, 10, 6, 5, s);
    px(ctx, '#4a4468', 3, 11, 4, 3, s);
    px(ctx, '#ff3d4f', 7, 11, 2, 2, s);
    for (let i = 0; i < 8; i++) {
      px(ctx, '#ff3d4f', 8 + i, 10 - i, 1, 1, s);
      if (i > 0 && i < 7) px(ctx, '#ff9aa2', 8 + i, 11 - i, 1, 1, s);
    }
    px(ctx, '#ffffff', 14, 3, 1, 1, s);
    px(ctx, '#ffd23f', 13, 2, 1, 1, s);
    px(ctx, '#ffd23f', 15, 2, 1, 1, s);
    px(ctx, '#ffd23f', 14, 1, 1, 1, s);
    px(ctx, '#ff9aa2', 14, 4, 1, 1, s);
  } else if (weaponId === 'catnip') {
    fillCircleCells(ctx, 8, 10, 5.4, '#2f7a2a', s);
    fillCircleCells(ctx, 8, 10, 4.4, '#5ec84a', s);
    fillCircleCells(ctx, 8, 10.3, 2.3, '#7be06a', s);
    px(ctx, '#2f7a2a', 7, 3, 2, 2, s);
    px(ctx, '#5ec84a', 5, 4, 2, 1, s);
    px(ctx, '#5ec84a', 9, 4, 2, 1, s);
    px(ctx, '#a6f08f', 6, 8, 2, 1, s);
    px(ctx, '#a6f08f', 7, 7, 1, 1, s);
    px(ctx, '#ffe067', 10, 12, 1, 1, s);
    px(ctx, '#ffe067', 5, 12, 1, 1, s);
  } else if (weaponId === 'clawshot') {
    px(ctx, '#ffd166', 9, 3, 2, 3, s);
    px(ctx, '#ffd166', 10, 6, 2, 2, s);
    px(ctx, '#fff2c2', 11, 8, 2, 2, s);
    px(ctx, '#ffd166', 12, 10, 2, 2, s);
    px(ctx, '#fff2c2', 13, 12, 2, 2, s);
    px(ctx, '#ff7a3d', 7, 4, 2, 2, s);
    px(ctx, '#ff7a3d', 8, 7, 2, 2, s);
    px(ctx, '#ff7a3d', 10, 10, 2, 2, s);
    px(ctx, '#ff7a3d', 3, 8, 2, 2, s);
    px(ctx, '#ffb347', 2, 10, 2, 2, s);
    px(ctx, '#ffb347', 4, 6, 2, 2, s);
    px(ctx, '#ffe067', 12, 3, 1, 1, s);
    px(ctx, '#ffe067', 13, 5, 1, 1, s);
  } else if (weaponId === 'tunatin') {
    px(ctx, '#7d8fa6', 4, 4, 8, 9, s);
    px(ctx, '#cfd9e4', 5, 5, 6, 7, s);
    px(ctx, '#5ec8d8', 5, 6, 6, 5, s);
    px(ctx, '#eafcff', 5, 5, 1, 7, s);
    px(ctx, '#ffd166', 8, 8, 2, 2, s);
    px(ctx, '#2a3340', 6, 7, 1, 1, s);
    px(ctx, '#2a3340', 9, 8, 1, 1, s);
    px(ctx, '#eafcff', 6, 13, 4, 1, s);
    px(ctx, '#ffd166', 12, 3, 1, 2, s);
    px(ctx, '#ffd166', 13, 2, 1, 2, s);
  } else if (weaponId === 'mine') {
    fillCircleCells(ctx, 8, 9, 4.4, '#3a3f52', s);
    fillCircleCells(ctx, 8, 9, 3.4, '#6f7890', s);
    px(ctx, '#ff4d5a', 11, 4, 2, 2, s);
    px(ctx, '#ffd7da', 11, 4, 1, 1, s);
    px(ctx, '#20232f', 8, 3, 1, 2, s);
    px(ctx, '#20232f', 3, 9, 2, 1, s);
    px(ctx, '#20232f', 12, 9, 2, 1, s);
    px(ctx, '#20232f', 8, 13, 1, 2, s);
    px(ctx, '#1a1c26', 6, 8, 2, 2, s);
    px(ctx, '#1a1c26', 9, 8, 2, 2, s);
  } else if (weaponId === 'merang') {
    px(ctx, '#e8a44a', 4, 4, 3, 2, s);
    px(ctx, '#ffe0a8', 6, 5, 3, 2, s);
    px(ctx, '#e8a44a', 8, 6, 3, 2, s);
    px(ctx, '#ffe0a8', 10, 8, 2, 3, s);
    px(ctx, '#e8a44a', 9, 10, 2, 3, s);
    px(ctx, '#a86426', 7, 11, 3, 2, s);
    px(ctx, '#5ec8f0', 6, 7, 2, 2, s);
    px(ctx, '#ffffff', 7, 7, 1, 1, s);
    px(ctx, '#a86426', 12, 5, 2, 1, s);
  } else if (weaponId === 'drill') {
    px(ctx, '#5f6b7d', 3, 12, 5, 3, s);
    px(ctx, '#aab6c8', 5, 10, 4, 4, s);
    px(ctx, '#eef4ff', 6, 11, 2, 2, s);
    px(ctx, '#ffc98a', 8, 8, 3, 4, s);
    px(ctx, '#b06a3a', 9, 6, 3, 4, s);
    px(ctx, '#ffc98a', 11, 5, 2, 3, s);
    px(ctx, '#b06a3a', 12, 4, 2, 2, s);
    px(ctx, '#eef4ff', 13, 3, 1, 1, s);
    px(ctx, '#ffc98a', 4, 13, 1, 1, s);
    px(ctx, '#ffd166', 2, 11, 1, 1, s);
  } else if (weaponId === 'grapple') {
    fillCircleCells(ctx, 6, 10, 4.2, '#c9487e', s);
    fillCircleCells(ctx, 6, 10, 3.4, '#ff9ec7', s);
    px(ctx, '#ffe0ef', 4, 8, 1, 1, s);
    px(ctx, '#ffe0ef', 5, 7, 1, 1, s);
    px(ctx, '#ff9ec7', 9, 8, 2, 1, s);
    px(ctx, '#ff9ec7', 10, 6, 1, 2, s);
    px(ctx, '#ff9ec7', 11, 4, 1, 2, s);
    px(ctx, '#e8a44a', 11, 3, 3, 2, s);
    px(ctx, '#e8a44a', 13, 5, 2, 2, s);
    px(ctx, '#ffe0a8', 12, 4, 1, 1, s);
  } else if (weaponId === 'cloud') {
    fillCircleCells(ctx, 6, 9, 4, '#a56bd8', s);
    fillCircleCells(ctx, 10, 7, 4.2, '#a56bd8', s);
    fillCircleCells(ctx, 10.5, 10, 3.6, '#a56bd8', s);
    fillCircleCells(ctx, 5.5, 8.5, 2.6, '#d8b4ff', s);
    fillCircleCells(ctx, 9.5, 6.5, 2.4, '#e3c8ff', s);
    fillCircleCells(ctx, 10, 9.5, 2, '#c79bf0', s);
    px(ctx, '#7be06a', 8, 2, 1, 2, s);
    px(ctx, '#7be06a', 6, 3, 2, 1, s);
    px(ctx, '#7be06a', 10, 3, 2, 1, s);
    px(ctx, '#5a2fa8', 3, 12, 5, 1, s);
    px(ctx, '#5a2fa8', 9, 13, 4, 1, s);
  } else if (weaponId === 'barrage') {
    px(ctx, '#5ec8f0', 3, 3, 2, 3, s);
    px(ctx, '#c8f2ff', 2, 5, 2, 1, s);
    px(ctx, '#5ec8f0', 8, 2, 2, 3, s);
    px(ctx, '#c8f2ff', 7, 4, 2, 1, s);
    px(ctx, '#5ec8f0', 12, 4, 2, 3, s);
    px(ctx, '#c8f2ff', 11, 6, 2, 1, s);
    px(ctx, '#5ec8f0', 5, 8, 2, 3, s);
    px(ctx, '#c8f2ff', 4, 10, 2, 1, s);
    px(ctx, '#5ec8f0', 10, 8, 2, 3, s);
    px(ctx, '#c8f2ff', 9, 10, 2, 1, s);
    px(ctx, '#5ec8f0', 7, 12, 2, 2, s);
    px(ctx, '#c8f2ff', 6, 14, 2, 1, s);
    px(ctx, '#ffd23f', 12, 11, 1, 1, s);
    px(ctx, '#ffd23f', 3, 12, 1, 1, s);
  } else if (weaponId === 'napalm') {
    fillCircleCells(ctx, 7, 10, 4.6, '#8f2f14', s);
    fillCircleCells(ctx, 7, 10, 3.8, '#ff6a2a', s);
    fillCircleCells(ctx, 7, 10.5, 2.4, '#ffb347', s);
    fillCircleCells(ctx, 7, 11, 1.2, '#ffe067', s);
    px(ctx, '#ff9a3c', 6, 3, 2, 3, s);
    px(ctx, '#ffe067', 7, 2, 1, 2, s);
    px(ctx, '#ff6a2a', 9, 4, 2, 2, s);
    px(ctx, '#5ec8d8', 11, 10, 3, 3, s);
    px(ctx, '#eafcff', 12, 11, 1, 1, s);
    px(ctx, '#ffe067', 12, 7, 1, 1, s);
    px(ctx, '#ffb347', 3, 6, 1, 1, s);
  } else if (weaponId === 'vortex') {
    px(ctx, '#5a2fa8', 5, 4, 6, 1, s);
    px(ctx, '#5a2fa8', 3, 5, 2, 5, s);
    px(ctx, '#5a2fa8', 4, 10, 2, 2, s);
    px(ctx, '#9b6bff', 6, 5, 4, 1, s);
    px(ctx, '#9b6bff', 4, 6, 2, 3, s);
    px(ctx, '#9b6bff', 5, 9, 2, 2, s);
    px(ctx, '#d8c8ff', 6, 6, 2, 1, s);
    px(ctx, '#d8c8ff', 5, 7, 1, 1, s);
    px(ctx, '#7bd8ff', 9, 6, 1, 1, s);
    px(ctx, '#7bd8ff', 8, 9, 1, 1, s);
    px(ctx, '#ffffff', 7, 7, 1, 1, s);
    px(ctx, '#c79bf0', 11, 8, 2, 2, s);
    px(ctx, '#9b6bff', 12, 5, 1, 1, s);
    px(ctx, '#9b6bff', 3, 11, 1, 1, s);
  } else {
    // cannon (PAW-CALYPSE CANNON)
    px(ctx, '#4a3a78', 2, 7, 11, 5, s);
    px(ctx, '#ff4d8a', 4, 6, 8, 7, s);
    px(ctx, '#ff7bb0', 5, 7, 6, 2, s);
    px(ctx, '#ffd23f', 3, 8, 2, 3, s);
    px(ctx, '#ffd23f', 11, 8, 2, 3, s);
    px(ctx, '#7bd8ff', 7, 8, 2, 2, s);
    px(ctx, '#ffe067', 12, 9, 3, 1, s);
    px(ctx, '#ff9a3c', 13, 7, 2, 2, s);
    px(ctx, '#ffe067', 14, 10, 2, 2, s);
    px(ctx, '#ff4d8a', 1, 4, 1, 1, s);
    px(ctx, '#ffd23f', 13, 3, 1, 1, s);
    px(ctx, '#ffd23f', 1, 13, 1, 1, s);
    px(ctx, '#ff7bb0', 14, 13, 1, 1, s);
  }
}
