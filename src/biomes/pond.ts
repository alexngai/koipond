// Curated Pond biome: still deep green water (parameterized water.glsl), floating water lilies
// and light rain (pond.ts), and koi.
import { CELL } from '../engine/gl';
import { species } from '../fauna/species';
import { createLilies } from '../water/pond';
import { createDefaultWaterBiome } from './defaultWater';
import { defineBiome, type BiomeCreateContext, type BiomeInstance, type BiomeSpec, type RenderSlots } from './types';

export const POND_OPTICS = {
  dayRamp: [
    { at: 0, color: [0.28, 0.42, 0.31] as const },
    { at: 1, color: [0.085, 0.25, 0.24] as const },
  ],
  nightRamp: [
    { at: 0, color: [0.035, 0.075, 0.065] as const },
    { at: 1, color: [0.015, 0.04, 0.05] as const },
  ],
  absorption: [0.7, 0.9, 0.85] as const,
  caustics: {
    scale: 2.2,
    width: [0.012, 0.024] as const,
    speed: 0.25,
    offset: [11, 11] as const,
    dayColor: [0.55, 0.62, 0.42] as const,
    nightColor: [0.12, 0.2, 0.2] as const,
    glintStrength: 0.35,
    glintColor: [0.95, 1.0, 0.8] as const,
    glintWidth: [0.02, 0.045] as const,
  },
  floorCausticDay: [0.09, 0.05] as const,
  floorCausticNight: [0.09, 0.05] as const,
  faunaLook: {
    day: { vivid: 1, light: 1, glintAlpha: 1 },
    night: { vivid: 0.75, light: 0.55, glintAlpha: 0.4 },
  },
} as const;

function createPondBiome(ctx: BiomeCreateContext, spec: BiomeSpec): BiomeInstance {
  const base = createDefaultWaterBiome(ctx, spec);
  const pads = createLilies(CELL);

  return {
    id: spec.id,
    world: base.world,
    resize(slots: RenderSlots) {
      base.resize(slots);
    },
    draw(slots: RenderSlots, t: number, dt: number, weight: number, day: number) {
      base.draw(slots, t, dt, weight, day);
      if (weight >= 0.003) {
        pads.draw(slots.canopy, slots.dpr2d, t, weight, day);
        slots.markUsed('canopy');
      }
    },
    glintPass(weight: number) {
      return base.glintPass(weight);
    },
    dispose() {
      base.dispose();
    },
  };
}

export const pondBiome = defineBiome({
  id: 'pond',
  optics: POND_OPTICS,
  depthMode: 'noise',
  fauna: [{ species: species.koi, mode: 'school', density: { divisor: 130000, min: 5, max: 12 } }],
  create: createPondBiome,
});
