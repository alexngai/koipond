// Built-in curated biomes registry.
import './defaultWater';
import { reefBiome } from './reef';
import { streamBiome } from './stream';
import { pondBiome } from './pond';
import { beachBiome } from './beach';
import type { BiomeSpec } from './types';

export const biomes = {
  reef: reefBiome,
  stream: streamBiome,
  pond: pondBiome,
  beach: beachBiome,
} as const;

export type BuiltInScene = keyof typeof biomes;
export const BUILT_IN_SCENES = Object.keys(biomes) as readonly BuiltInScene[];

export function resolveBiome(scene?: string): BiomeSpec {
  const key = scene === 'ocean' ? 'reef' : scene;
  if (key && key in biomes) return biomes[key as BuiltInScene];
  return biomes[BUILT_IN_SCENES[Math.floor(Math.random() * BUILT_IN_SCENES.length)]];
}
