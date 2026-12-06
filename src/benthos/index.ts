// Composable benthic stamp registry, seafloor layout profiles & composer exports.
import { brainCoral, shelfCoral, staghornCoral, tableCoral } from './coral.ts';
import { rockOutcrops } from './rock.ts';

export const benthos = {
  shelfCoral,
  brainCoral,
  staghornCoral,
  tableCoral,
  rockOutcrops,
} as const;

export { composeBenthos, benthosBed, type ComposedBenthos, type ComposeBenthosOptions } from './composer.ts';
export { createBenthosLayoutField, resolveBenthosProfile, type BenthosLayoutField } from './layout.ts';
export { BENTHOS_MAX_LIFT, REEF_PROFILES } from './types.ts';
export type {
  BenthicFeature,
  BenthicLayer,
  BenthicStamp,
  BenthosBudResult,
  BenthosFieldSample,
  BenthosLayoutOptions,
  BenthosPlaceContext,
  BenthosProfile,
  BenthosSpot,
  BudPlaceOptions,
  FieldPlaceOptions,
  ResolvedBenthosProfile,
  StructuredBenthosProfile,
} from './types.ts';
export type { BrainCoralOptions, ShelfCoralOptions, StaghornCoralOptions, TableCoralOptions } from './coral.ts';
export type { RockOutcropsOptions } from './rock.ts';
