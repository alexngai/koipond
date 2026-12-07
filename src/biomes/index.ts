// Built-in curated biomes registry.
import { reefBiome } from './reef';
import { riverBiome } from './stream';
import { streamBiome } from './forestStream';
import { pondBiome } from './pond';
import { beachBiome } from './beach';
import { kelpForestBiome } from './kelpForest';
import { pelagicBiome } from './pelagic';
import type { BiomeSpec } from './types';

export const biomes = {
  reef: reefBiome,
  river: riverBiome,
  stream: streamBiome,
  pond: pondBiome,
  beach: beachBiome,
  kelpForest: kelpForestBiome,
  pelagic: pelagicBiome,
} as const;

export type BuiltInScene = 'reef' | 'river' | 'stream' | 'pond' | 'beach' | 'kelp-forest' | 'pelagic';
export const BUILT_IN_SCENES: readonly BuiltInScene[] = ['reef', 'river', 'stream', 'pond', 'beach', 'kelp-forest', 'pelagic'];

const SCENE_MAP: Record<string, BiomeSpec> = {
  ocean: reefBiome,
  reef: reefBiome,
  river: riverBiome,
  stream: streamBiome,
  forestStream: streamBiome,
  'forest-stream': streamBiome,
  pond: pondBiome,
  beach: beachBiome,
  kelpForest: kelpForestBiome,
  'kelp-forest': kelpForestBiome,
  pelagic: pelagicBiome,
};

export function resolveBiome(scene?: string): BiomeSpec {
  if (scene && scene in SCENE_MAP) return SCENE_MAP[scene];
  const classic = [reefBiome, streamBiome, riverBiome, pondBiome, beachBiome];
  return classic[Math.floor(Math.random() * classic.length)];
}
