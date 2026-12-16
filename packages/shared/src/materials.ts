import type { MaterialId } from './types';

export const MAT_AIR: MaterialId = 0;
export const MAT_SOFT_DIRT: MaterialId = 1;
export const MAT_DENSE_EARTH: MaterialId = 2;
export const MAT_ROCK: MaterialId = 3;
export const MAT_ICE: MaterialId = 4;
export const MAT_WOOD: MaterialId = 5;
export const MAT_METAL: MaterialId = 6;

export interface MaterialDef {
  id: MaterialId;
  name: string;
  /** Lower = easier to destroy. Carve radius scales by clamp(penetration / resistance, 0.12, 1.25). */
  resistance: number;
  /** Hardness against fire melting/burning (0 = never burns, 1 = very flammable). */
  flammability: number;
}

export const MATERIALS: Record<number, MaterialDef> = {
  0: { id: 0, name: 'Air', resistance: 0, flammability: 0 },
  1: { id: 1, name: 'Soft Dirt', resistance: 1.0, flammability: 0 },
  2: { id: 2, name: 'Dense Earth', resistance: 1.35, flammability: 0 },
  3: { id: 3, name: 'Rock', resistance: 2.2, flammability: 0 },
  4: { id: 4, name: 'Ice', resistance: 0.8, flammability: 0 },
  5: { id: 5, name: 'Wood', resistance: 0.62, flammability: 1 },
  6: { id: 6, name: 'Metal', resistance: 1.85, flammability: 0 },
};

export function materialResistance(material: number): number {
  return MATERIALS[material]?.resistance ?? 1;
}

export function materialName(material: number): string {
  return MATERIALS[material]?.name ?? 'Air';
}

export function materialFlammability(material: number): number {
  return MATERIALS[material]?.flammability ?? 0;
}
