// Composable dynamic flora registry & type exports.
import { kelpForest } from './kelp.ts';
import { seagrass } from './seagrass.ts';
import { lilies } from './lilies.ts';

export const flora = {
  kelpForest,
  seagrass,
  lilies,
} as const;

export type { FloraCreateContext, FloraInstance, FloraSpec } from './types.ts';
export type { KelpForestOptions } from './kelp.ts';
export type { SeagrassOptions } from './seagrass.ts';
