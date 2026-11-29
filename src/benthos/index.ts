// Composable benthic stamp registry & composer exports.
import { brainCoral, shelfCoral, staghornCoral, tableCoral } from './coral.ts';
import { rockOutcrops } from './rock.ts';

export const benthos = {
  shelfCoral,
  brainCoral,
  staghornCoral,
  tableCoral,
  rockOutcrops,
} as const;

export { composeBenthos, benthosBed, type ComposedBenthos } from './composer.ts';
export { BENTHOS_MAX_LIFT } from './types.ts';
export type { BenthicFeature, BenthicStamp, BenthosPlaceContext, BenthosSpot } from './types.ts';
export type { BrainCoralOptions, ShelfCoralOptions, StaghornCoralOptions, TableCoralOptions } from './coral.ts';
export type { RockOutcropsOptions } from './rock.ts';
