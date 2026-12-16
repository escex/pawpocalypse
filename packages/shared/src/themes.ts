import type { ThemeId } from './types';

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
}

export const THEMES: Record<ThemeId, ThemeDef> = {
  grassland: {
    id: 'grassland',
    name: 'Clover Hills',
    blurb: 'Rolling green hills and suspiciously peaceful flowers.',
    skyTop: '#3aa7e0',
    skyMid: '#7fd4f2',
    skyBottom: '#d8f6ff',
    sun: '#fff3a8',
    cloud: '#ffffff',
    hillsFar: '#8ed3a8',
    hillsNear: '#5fbf7e',
    terrainTop: '#7bdc4f',
    terrainTopDark: '#3f9a34',
    terrainTopLight: '#b5f27a',
    dirt: '#8a5a36',
    dirtDark: '#5f3b22',
    dirtLight: '#b47a48',
    rock: '#5b4636',
    water: '#2b8fd6',
    waterDeep: '#155a9c',
    waterHighlight: '#8fe3ff',
    accent: '#ff7bb0',
    particle: '#9be564',
  },
  desert: {
    id: 'desert',
    name: 'Meowjave Dunes',
    blurb: 'Hot sand, hotter explosions, zero shade.',
    skyTop: '#f39a4a',
    skyMid: '#ffc56e',
    skyBottom: '#ffe8b0',
    sun: '#fff7d6',
    cloud: '#ffe3c2',
    hillsFar: '#e9b072',
    hillsNear: '#d69554',
    terrainTop: '#ffd77a',
    terrainTopDark: '#c9923e',
    terrainTopLight: '#fff0b8',
    dirt: '#c98a4b',
    dirtDark: '#8e5a2e',
    dirtLight: '#e6ac6a',
    rock: '#7a5636',
    water: '#2aa6b8',
    waterDeep: '#147080',
    waterHighlight: '#9ef2f2',
    accent: '#e85d3a',
    particle: '#ffd77a',
  },
  snow: {
    id: 'snow',
    name: 'Frostbite Fjord',
    blurb: 'Pine trees, powder snow and very cold paws.',
    skyTop: '#1b2a5e',
    skyMid: '#3f5fa8',
    skyBottom: '#9fc4e8',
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
    rock: '#4c5a72',
    water: '#2a5f9e',
    waterDeep: '#12335f',
    waterHighlight: '#a6d8ff',
    accent: '#7bd8ff',
    particle: '#ffffff',
  },
};

export const THEME_IDS: ThemeId[] = ['grassland', 'desert', 'snow'];

export function getTheme(id: string): ThemeDef {
  return THEMES[(id as ThemeId) in THEMES ? (id as ThemeId) : 'grassland'];
}
