import type { EnvironmentId, MaterialId, ThemeId } from './types';

export interface MaterialPalette {
  base: string;
  dark: string;
  light: string;
}

export interface ThemeDef {
  id: ThemeId;
  name: string;
  blurb: string;
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  sun: string;
  cloud: string;
  hillsFar: string;
  hillsNear: string;
  terrainTop: string;
  terrainTopDark: string;
  terrainTopLight: string;
  dirt: string;
  dirtDark: string;
  dirtLight: string;
  rock: string;
  water: string;
  waterDeep: string;
  waterHighlight: string;
  accent: string;
  particle: string;
  hazard: 'water' | 'lava';
  weather: 'petals' | 'sparks' | 'snow' | 'embers' | 'steam';
  materials: Record<number, MaterialPalette>;
}

function pal(base: string, dark: string, light: string): MaterialPalette {
  return { base, dark, light };
}

export const THEMES: Record<ThemeId, ThemeDef> = {
  garden: {
    id: 'garden',
    name: 'CATastrophic Garden',
    blurb: 'Overgrown hills, gnarled root bridges, secret tunnels and far too many flowers.',
    skyTop: '#2f97d6',
    skyMid: '#79cdee',
    skyBottom: '#e2f7ff',
    sun: '#fff3a8',
    cloud: '#ffffff',
    hillsFar: '#86d2a0',
    hillsNear: '#56b476',
    terrainTop: '#7bdc4f',
    terrainTopDark: '#3f9a34',
    terrainTopLight: '#b8f47e',
    dirt: '#8a5a36',
    dirtDark: '#5f3b22',
    dirtLight: '#b47a48',
    rock: '#6d6f82',
    water: '#2b8fd6',
    waterDeep: '#155a9c',
    waterHighlight: '#8fe3ff',
    accent: '#ff7bb0',
    particle: '#a6ef6e',
    hazard: 'water',
    weather: 'petals',
    materials: {
      1: pal('#8a5a36', '#5f3b22', '#b47a48'),
      2: pal('#7a6a4a', '#544732', '#9c8b62'),
      3: pal('#6f7286', '#4a4d61', '#9598ad'),
      4: pal('#9adcf0', '#5fa9c9', '#d8f8ff'),
      5: pal('#9a6a3c', '#633f21', '#c4915a'),
      6: pal('#9aa6b8', '#667182', '#d3dbe8'),
    },
  },
  junkyard: {
    id: 'junkyard',
    name: 'The Junkyard',
    blurb: 'Rusty scrap heaps, rickety metal bridges, explosive barrels and industrial smog.',
    skyTop: '#3b4258',
    skyMid: '#8a7994',
    skyBottom: '#e0aa72',
    sun: '#ffe7b0',
    cloud: '#c9bfd0',
    hillsFar: '#7c6a63',
    hillsNear: '#584b48',
    terrainTop: '#9a7a54',
    terrainTopDark: '#6b5238',
    terrainTopLight: '#c9a475',
    dirt: '#7b6a58',
    dirtDark: '#51463b',
    dirtLight: '#a08c72',
    rock: '#6b6f7d',
    water: '#3a8a86',
    waterDeep: '#1e5054',
    waterHighlight: '#9ee3d8',
    accent: '#ffd23f',
    particle: '#ffc46a',
    hazard: 'water',
    weather: 'sparks',
    materials: {
      1: pal('#7b6a58', '#51463b', '#a08c72'),
      2: pal('#645a4c', '#423a31', '#86796a'),
      3: pal('#6b6f7d', '#474a57', '#9399a8'),
      4: pal('#9ac8d8', '#5f93a8', '#d8f4ff'),
      5: pal('#9a6a3c', '#633f21', '#c4915a'),
      6: pal('#8f97a6', '#5b6270', '#d0d8e4'),
    },
  },
  arctic: {
    id: 'arctic',
    name: 'Arctic Catastrophe',
    blurb: 'Frozen ice bridges, slippery slopes and snow-capped pines over an icy sea.',
    skyTop: '#1b2a5e',
    skyMid: '#3f5fa8',
    skyBottom: '#a9ccec',
    sun: '#e8f4ff',
    cloud: '#dbe9ff',
    hillsFar: '#7c96c4',
    hillsNear: '#a9c2e0',
    terrainTop: '#f7fbff',
    terrainTopDark: '#9fc0e6',
    terrainTopLight: '#ffffff',
    dirt: '#7d8fa8',
    dirtDark: '#4e5d76',
    dirtLight: '#a9bdd4',
    rock: '#5a6a86',
    water: '#2a5f9e',
    waterDeep: '#12335f',
    waterHighlight: '#a6d8ff',
    accent: '#7bd8ff',
    particle: '#ffffff',
    hazard: 'water',
    weather: 'snow',
    materials: {
      1: pal('#8fa2bc', '#62738d', '#c3d4e8'),
      2: pal('#77889f', '#4e5d76', '#a9bdd4'),
      4: pal('#bfeaff', '#7fc0e6', '#ffffff'),
      3: pal('#5a6a86', '#3b4760', '#8194b3'),
      5: pal('#8a6a4a', '#5b422c', '#b79069'),
      6: pal('#9fb2c8', '#6a7c94', '#dce9f5'),
    },
  },
  volcano: {
    id: 'volcano',
    name: 'Volcanic Litterbox',
    blurb: 'Basalt ridges, precarious rock arches, lava below and embers in the air.',
    skyTop: '#1c0f24',
    skyMid: '#5a1f3a',
    skyBottom: '#d24a2e',
    sun: '#ffb347',
    cloud: '#5a3348',
    hillsFar: '#4a2838',
    hillsNear: '#2e1a28',
    terrainTop: '#5b4340',
    terrainTopDark: '#39292c',
    terrainTopLight: '#87625a',
    dirt: '#5e4a48',
    dirtDark: '#3b2e31',
    dirtLight: '#826660',
    rock: '#433840',
    water: '#ff7a1a',
    waterDeep: '#c2300b',
    waterHighlight: '#ffe067',
    accent: '#ff7a3d',
    particle: '#ffb347',
    hazard: 'lava',
    weather: 'embers',
    materials: {
      1: pal('#5e4a48', '#3b2e31', '#826660'),
      2: pal('#4f3f42', '#32272c', '#6f5a5c'),
      3: pal('#463a45', '#2a222d', '#6c5d6c'),
      4: pal('#8a6a7a', '#5b4352', '#c0a0b0'),
      5: pal('#6b4630', '#402719', '#94684a'),
      6: pal('#7a6f78', '#4c444d', '#a89aa6'),
    },
  },
  kitchen: {
    id: 'kitchen',
    name: 'Kitchen Warfare',
    blurb: 'Giant chopping boards, frosting-crusted counters, sink gaps and oversized snacks.',
    skyTop: '#ffca8a',
    skyMid: '#ffe4bf',
    skyBottom: '#fff7ea',
    sun: '#fff1b8',
    cloud: '#fffaf0',
    hillsFar: '#efb58d',
    hillsNear: '#d6936d',
    terrainTop: '#ffd7e0',
    terrainTopDark: '#e89cb4',
    terrainTopLight: '#fff3f7',
    dirt: '#d9a56a',
    dirtDark: '#a87543',
    dirtLight: '#f2c992',
    rock: '#a17e5c',
    water: '#4bb5d8',
    waterDeep: '#2a7fa8',
    waterHighlight: '#c8f4ff',
    accent: '#ff6b6b',
    particle: '#ffe9c9',
    hazard: 'water',
    weather: 'steam',
    materials: {
      1: pal('#d9a56a', '#a87543', '#f2c992'),
      2: pal('#c48a52', '#8f5e33', '#e6b47e'),
      3: pal('#a17e5c', '#71543a', '#cba887'),
      4: pal('#bfe8f2', '#82c2d4', '#f0fdff'),
      5: pal('#a06a3a', '#6b4320', '#cf9762'),
      6: pal('#b8c2cc', '#7c8894', '#eff5fa'),
    },
  },
};

export const THEME_IDS: ThemeId[] = ['garden', 'junkyard', 'arctic', 'volcano', 'kitchen'];
export const ENVIRONMENT_IDS: EnvironmentId[] = THEME_IDS;

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as string[]).includes(value);
}

export function getTheme(id: string): ThemeDef {
  if (isThemeId(id)) return THEMES[id];
  // Legacy aliases from V1 theme ids
  if (id === 'grassland') return THEMES.garden;
  if (id === 'desert') return THEMES.junkyard;
  if (id === 'snow') return THEMES.arctic;
  return THEMES.garden;
}

export function materialPalette(theme: ThemeDef, material: MaterialId | number): MaterialPalette {
  return theme.materials[material] ?? theme.materials[1];
}
