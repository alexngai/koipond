// Open-ocean Pelagic biome: bottomless cobalt-to-abyssal-indigo water with volumetric descending
// light rays, minimalist surface sky-sheen bands & subtle crest glints, zero seabed shadows, and
// dramatic depth silhouettes for manta rays, eagle rays, whale sharks, baitfish, whales, and orcas.
import { species } from '../fauna/species';
import { defineBiome } from './types';

export const PELAGIC_OPTICS = {
  dayRamp: [
    { at: 0.0, color: [0.09, 0.44, 0.72] as const },
    { at: 0.35, color: [0.045, 0.28, 0.56] as const },
    { at: 0.72, color: [0.02, 0.15, 0.37] as const },
    { at: 1.0, color: [0.008, 0.065, 0.2] as const },
  ],
  nightRamp: [
    { at: 0, color: [0.016, 0.055, 0.12] as const },
    { at: 0.5, color: [0.009, 0.03, 0.075] as const },
    { at: 1, color: [0.004, 0.012, 0.038] as const },
  ],
  absorption: [0.36, 0.74, 1.0] as const,
  caustics: {
    scale: 2.6,
    width: [0.022, 0.044] as const,
    speed: 0.58,
    offset: [31, 13] as const,
    dayColor: [0.35, 0.72, 0.92] as const,
    nightColor: [0.14, 0.32, 0.48] as const,
    glintStrength: 0.62,
    glintColor: [0.92, 0.98, 1.0] as const,
    glintWidth: [0.04, 0.082] as const,
  },
  // No flat seabed caustics or floor drop-shadows in bottomless pelagic water.
  floorCausticDay: [0, 0] as const,
  floorCausticNight: [0, 0] as const,
  shadowAlpha: 0,
  deepGlintScale: 0.1,
  lightRays: {
    strength: 0.44,
    scale: 1.45,
    speed: 0.26,
    dayColor: [0.32, 0.76, 0.98] as const,
    nightColor: [0.14, 0.32, 0.56] as const,
  },
  surfaceSheen: {
    strength: 0.72,
    glint: 0.75,
    scale: 0.74,
    speed: 0.34,
    dayColor: [0.84, 0.95, 1.0] as const,
    nightColor: [0.42, 0.58, 0.78] as const,
  },
  faunaLook: {
    day: { vivid: 1.4, light: 0.98, glintAlpha: 0.72 },
    night: { vivid: 0.85, light: 0.76, glintAlpha: 0.58 },
  },
} as const;

export const pelagicBiome = defineBiome({
  id: 'pelagic',
  optics: PELAGIC_OPTICS,
  depthMode: 'directional',
  fauna: [
    { species: species.reefFish, mode: 'school', density: { divisor: 24000, min: 16, max: 45 }, depthRange: [0.14, 0.76] },
    { species: species.mantaRay, mode: 'solitary', count: [1, 2], depthRange: [0.16, 0.72] },
    { species: species.eagleRay, mode: 'solitary', count: 1, depthRange: [0.22, 0.74] },
    { species: species.whaleShark, mode: 'solitary', count: 1, depthRange: [0.68, 0.9] },
    { species: species.humpbackWhale, mode: 'visitor', count: 1, every: [60, 120], initialDelay: [8, 18] },
    { species: species.orca, mode: 'visitor', count: [2, 3], every: [90, 160], initialDelay: [30, 55], depthRange: [0.1, 0.34] },
  ],
});
