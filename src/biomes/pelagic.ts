// Open-ocean Pelagic biome: deep cobalt-indigo sunlit water for manta rays, eagle rays,
// whale sharks, baitfish schools, and visiting humpback whales & orca pods.
import { species } from '../fauna/species';
import { defineBiome } from './types';

export const PELAGIC_OPTICS = {
  dayRamp: [
    { at: 0.0, color: [0.1, 0.48, 0.74] as const },
    { at: 0.4, color: [0.06, 0.34, 0.6] as const },
    { at: 0.75, color: [0.035, 0.22, 0.46] as const },
    { at: 1.0, color: [0.02, 0.14, 0.34] as const },
  ],
  nightRamp: [
    { at: 0, color: [0.015, 0.055, 0.11] as const },
    { at: 1, color: [0.008, 0.025, 0.06] as const },
  ],
  absorption: [0.5, 0.82, 1.0] as const,
  caustics: {
    scale: 2.6,
    width: [0.022, 0.044] as const,
    speed: 0.58,
    offset: [31, 13] as const,
    dayColor: [0.35, 0.72, 0.92] as const,
    nightColor: [0.14, 0.32, 0.48] as const,
    glintStrength: 0.55,
    glintColor: [0.92, 0.98, 1.0] as const,
    glintWidth: [0.04, 0.08] as const,
  },
  floorCausticDay: [0.22, 0.1] as const,
  floorCausticNight: [0.14, 0.08] as const,
  faunaLook: {
    day: { vivid: 1.45, light: 1, glintAlpha: 0.65 },
    night: { vivid: 0.9, light: 0.8, glintAlpha: 0.6 },
  },
} as const;

export const pelagicBiome = defineBiome({
  id: 'pelagic',
  optics: PELAGIC_OPTICS,
  depthMode: 'directional',
  fauna: [
    { species: species.reefFish, mode: 'school', density: { divisor: 24000, min: 16, max: 45 } },
    { species: species.mantaRay, mode: 'solitary', count: [1, 2] },
    { species: species.eagleRay, mode: 'solitary', count: 1 },
    { species: species.whaleShark, mode: 'solitary', count: 1 },
    { species: species.humpbackWhale, mode: 'visitor', count: 1, every: [60, 120], initialDelay: [8, 18] },
    { species: species.orca, mode: 'visitor', count: [2, 3], every: [90, 160], initialDelay: [30, 55] },
  ],
});
