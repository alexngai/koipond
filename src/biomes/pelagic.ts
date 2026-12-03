// Open-ocean Pelagic biome: bottomless teal-cobalt to midnight-abyssal water with subtle
// underwater depth gradients, sculpted 3D choppy wave crests & clustered sun-glints, zero seabed
// shadows, and dramatic depth silhouettes for a school of mobula rays, whale sharks, and baitfish
// that striped marlin herd into bait balls.
// (Humpbacks and orcas are left out till their tail strokes swim fluidly; manta and eagle rays
// give way to the mobula for now.)
import { species } from '../fauna/species';
import { defineBiome } from './types';

export const PELAGIC_OPTICS = {
  dayRamp: [
    { at: 0.0, color: [0.055, 0.37, 0.55] as const },
    { at: 0.35, color: [0.03, 0.26, 0.45] as const },
    { at: 0.7, color: [0.014, 0.145, 0.315] as const },
    { at: 1.0, color: [0.006, 0.068, 0.185] as const },
  ],
  nightRamp: [
    { at: 0, color: [0.022, 0.075, 0.155] as const },
    { at: 0.5, color: [0.012, 0.042, 0.10] as const },
    { at: 1, color: [0.005, 0.018, 0.052] as const },
  ],
  absorption: [0.36, 0.78, 1.0] as const,
  caustics: {
    scale: 2.6,
    width: [0.022, 0.044] as const,
    speed: 0.58,
    offset: [31, 13] as const,
    dayColor: [0.35, 0.72, 0.92] as const,
    nightColor: [0.14, 0.32, 0.48] as const,
    glintStrength: 0, // no caustic net on the fauna: it reads as pasted on in open water
    glintColor: [0.92, 0.98, 1.0] as const,
    glintWidth: [0.04, 0.082] as const,
  },
  // No flat seabed caustics or floor drop-shadows in bottomless pelagic water.
  floorCausticDay: [0, 0] as const,
  floorCausticNight: [0, 0] as const,
  shadowAlpha: 0,
  deepGlintScale: 0.1,
  lightRays: {
    strength: 0.25,
    scale: 1.0,
    speed: 0.22,
    dayColor: [0.12, 0.62, 0.74] as const,
    nightColor: [0.10, 0.28, 0.48] as const,
  },
  surfaceSheen: {
    strength: 0.5,
    glint: 0.8,
    veil: 0.45,
    refract: 0.5,
    scale: 0.82,
    speed: 0.38,
    dayColor: [0.78, 0.93, 0.99] as const,
    nightColor: [0.46, 0.64, 0.84] as const,
  },
  bubbles: 0.05,
  motes: 0.25,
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
    { species: species.reefFish, mode: 'school', density: { divisor: 8000, min: 72, max: 180 }, depthRange: [0.14, 0.76] },
    { species: species.mobula, mode: 'school', count: [6, 10], spread: 220 },
    { species: species.stripedMarlin, mode: 'school', count: [2, 4], spread: 400 },
    { species: species.whaleShark, mode: 'solitary', count: 1, depthRange: [0.68, 0.9] },
  ],
});
