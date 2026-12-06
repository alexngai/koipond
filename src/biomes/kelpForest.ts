// Flagship Kelp Forest biome: Pacific emerald-teal swells refracting over rocky outcrops,
// swaying giant kelp forests (understory + canopy) & seagrass meadows, bright orange garibaldi
// sheltering in the kelp, bottom-cruising leopard sharks, and schooling reef fish.
import { benthos } from '../benthos/index';
import { flora } from '../flora/index';
import { species } from '../fauna/species';
import { createSurfBenthosBiomeWith } from './reef';
import { defineBiome } from './types';

export const KELP_FOREST_OPTICS = {
  dayRamp: [
    { at: 0.0, color: [0.38, 0.68, 0.56] as const },
    { at: 0.35, color: [0.16, 0.48, 0.46] as const },
    { at: 0.7, color: [0.068, 0.28, 0.34] as const },
    { at: 1.0, color: [0.024, 0.125, 0.20] as const },
  ],
  nightRamp: [
    { at: 0, color: [0.025, 0.085, 0.1] as const },
    { at: 1, color: [0.014, 0.045, 0.075] as const },
  ],
  absorption: [0.58, 0.86, 0.82] as const,
  caustics: {
    scale: 2.9,
    width: [0.024, 0.046] as const,
    speed: 0.55,
    offset: [23, 19] as const,
    dayColor: [0.52, 0.76, 0.58] as const,
    nightColor: [0.16, 0.34, 0.38] as const,
    glintStrength: 0.45,
    glintColor: [0.92, 1.0, 0.88] as const,
    glintWidth: [0.04, 0.078] as const,
  },
  floorCausticDay: [1.45, 0.7] as const,
  floorCausticNight: [0.9, 0.7] as const,
  faunaLook: {
    day: { vivid: 1.35, light: 1, glintAlpha: 0.65 },
    night: { vivid: 0.85, light: 0.75, glintAlpha: 0.5 },
  },
} as const;

export const kelpForestBiome = defineBiome({
  id: 'kelp-forest',
  optics: KELP_FOREST_OPTICS,
  depthMode: 'directional',
  rampTransitions: { lo: [0.0, 0.22, 0.62], hi: [0.36, 0.72, 1.0] },
  benthos: [benthos.rockOutcrops({ density: 1.55, sizeRange: [0.22, 0.48] })],
  benthosLayout: {
    profile: ['shelf-dropoff', 'channel-ridges', 'patch-bommies'],
    density: 1,
    cohesion: 0.66,
    reefBase: true,
  },
  flora: [
    flora.seagrass({ density: 0.9 }),
    flora.kelpForest({ anchorOn: 'outcrop', stalksPerCluster: [7, 11], reach: [230, 395], stalkLength: 1.5, tension: 0.22 }),
  ],
  fauna: [
    { species: species.garibaldi, mode: 'resident', habitat: 'canopy', minHabitatRadius: 60, count: [2, 4] },
    { species: species.reefFish, mode: 'school', density: { divisor: 20000, min: 18, max: 50 } },
    { species: species.leopardShark, mode: 'solitary', count: [2, 3], depthRange: [0.6, 0.8] },
  ],
  create: createSurfBenthosBiomeWith({ spray: false }),
});
