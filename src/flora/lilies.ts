// Floating water lilies + light rain rings wrapped as a composable FloraSpec.
import { createLilies } from '../water/pond.ts';
import type { FloraInstance, FloraSpec } from './types.ts';

export function lilies(): FloraSpec {
  return {
    kind: 'lilies',
    create(ctx): FloraInstance {
      const pads = createLilies(ctx.cell);
      return {
        kind: 'lilies',
        step() {},
        draw(slots, t, weight, day) {
          if (weight < 0.003) return;
          pads.draw(slots.canopy, slots.dpr2d, t, weight, day);
          slots.markUsed('canopy');
        },
      };
    },
  };
}
