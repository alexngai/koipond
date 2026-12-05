// Composable benthic stamp contracts: every seafloor structure (shelf/brain/staghorn/table coral,
// rock outcrops, etc.) stamps into a shared albedo + heightmap pair, emits typed Habitats, and
// participates in structured seafloor layout fields & growth-based accretion.
import type { HabitatKind } from '../engine/world.ts';

/** Max relief height (px) represented by 255 in the shared benthic heightmap texture. */
export const BENTHOS_MAX_LIFT = 64;

/** Structured organic reef profiles randomly sampled when `profile: 'auto'`. */
export const REEF_PROFILES = [
  'shelf-dropoff',
  'spur-and-groove',
  'channel-ridges',
  'patch-bommies',
  'atoll-arc',
] as const;

export type StructuredBenthosProfile = (typeof REEF_PROFILES)[number];
export type ResolvedBenthosProfile = StructuredBenthosProfile | 'scattered';
export type BenthosProfile = ResolvedBenthosProfile | 'auto';

export interface BenthosLayoutOptions {
  /**
   * Macro reef formation profile, an array of profiles to randomize between, or 'auto'
   * (randomly picks among the structured reef profiles).
   */
  readonly profile?: BenthosProfile | readonly ResolvedBenthosProfile[];
  /** Global reef coverage & colony count multiplier (default 1; ~0.3 sparse .. ~1.8 lush). */
  readonly density?: number;
  /**
   * How tightly colonies fuse into continuous reef massifs vs. staying distinct
   * (0 = discrete, 1 = tightly fused; default 0.65).
   */
  readonly cohesion?: number;
  /**
   * Depth/swell unit vector in WebGL floor coordinates [dx, dy] (points from deep -> shallow,
   * matching `u_dir` in water.glsl). Random heading when omitted.
   */
  readonly dir?: readonly [number, number];
  /** Whether to bake a subtle low-lift limestone/rubble base beneath dense fused coral clusters. */
  readonly reefBase?: boolean;
}

export interface BenthosFieldSample {
  /** 0..1 substrate suitability (0 = open sand channel/apron, 1 = core reef massif). */
  readonly suitability: number;
  /** 0..1 directional reference water depth (0 = shallow side, 1 = deep side). */
  readonly depth: number;
  /** 0..1 dynamic 2D seafloor bathymetry depth (captures steep drop-offs, deep channels, shallow lagoons & shoals). */
  readonly bedDepth: number;
  /** 0..1 centrality/crest height within the formation (highest on ridge spines & bommie cores). */
  readonly ridge: number;
  /** Unit vector [gx, gy] pointing outward / down-slope (away from ridge spine or toward deep water). */
  readonly grad: readonly [number, number];
  /** Smooth 0..1 local guild coordinate for localized color/species coherence across neighbors. */
  readonly guild: number;
}

export interface BenthosSpot {
  readonly x: number; // CSS px from left
  readonly y: number; // CSS px up from bottom (matches WebGL floor texture frame)
  readonly r: number; // approximate radius in CSS px
  readonly kind?: string;
  readonly hue?: number;
  readonly clusterId?: number;
  readonly depth?: number;
  readonly ridge?: number;
}

export interface FieldPlaceOptions {
  /** Minimum center-to-center multiplier on (r1 + r2). Defaults based on layout cohesion. */
  spacing?: number;
  /** Preferred water depth band [min, max] in [0, 1] with soft ecological falloff outside. */
  depthRange?: readonly [number, number];
  /** Minimum field suitability to accept (default 0.22). */
  minSuitability?: number;
  /** Extra weight toward ridge spines / bommie cores (0 = neutral, >0 = crest-biased). */
  ridgeBias?: number;
  /** Stamp kind recorded on the placed spot. */
  kind?: string;
  /** Optional base hue recorded on the placed spot for neighbor color harmony. */
  hue?: number;
  /** Existing spot kinds this placement may overlap more tightly (e.g. coral growing onto rock). */
  overlapKinds?: readonly string[];
  /** Candidate sampling budget (default 44). */
  attempts?: number;
}

export interface BudPlaceOptions {
  /** Restrict candidate parent spots to these stamp kinds. */
  parentKinds?: readonly string[];
  /** Restrict candidate parent spots to at least this radius (CSS px). */
  minParentRadius?: number;
  /** Center-to-center distance range as a multiple of (parent.r + r), default [0.68, 1.02]. */
  distRange?: readonly [number, number];
  /** Minimum spacing multiplier against neighboring non-parent spots. */
  spacing?: number;
  /** Minimum field suitability to accept (default 0.06 — lets recruits feather into sand rims). */
  minSuitability?: number;
  /** Preferred depth band [min, max] in [0, 1]. */
  depthRange?: readonly [number, number];
  /** Directional budding bias relative to local field slope. */
  bias?: 'any' | 'contour' | 'downslope';
  /** Stamp kind recorded on the placed spot. */
  kind?: string;
  /** Optional base hue recorded on the placed spot. */
  hue?: number;
  /** Existing spot kinds this placement may overlap more tightly. */
  overlapKinds?: readonly string[];
  /** Candidate sampling budget (default 36). */
  attempts?: number;
}

export interface BenthosBudResult {
  readonly spot: BenthosSpot;
  readonly parent: BenthosSpot;
  readonly sample: BenthosFieldSample;
}

/** A single height-sorted draw layer emitted by a BenthicFeature for true cross-colony interlocking. */
export interface BenthicLayer {
  readonly lift: number;
  drawAlbedo(ctx: CanvasRenderingContext2D, h: number): void;
  drawHeight(ctx: CanvasRenderingContext2D, h: number, maxLift: number): void;
}

export interface BenthosPlaceContext {
  readonly width: number;
  readonly height: number;
  readonly cell: number;
  readonly profile: ResolvedBenthosProfile;
  readonly density: number;
  readonly cohesion: number;
  /** Unit vector [dx, dy] pointing from deep -> shallow (matches water.glsl u_dir). */
  readonly dir: readonly [number, number];
  /** Along-shore unit vector [-dy, dx]. */
  readonly perp: readonly [number, number];
  readonly occupied: readonly BenthosSpot[];
  /** Evaluates the seafloor layout field at (x, y) in floor CSS px (y up from bottom). */
  sample(x: number, y: number): BenthosFieldSample;
  /** Places a spot on the layout field respecting suitability, depth zonation, and cohesion. */
  placeOnField(r: number, opts?: FieldPlaceOptions): (BenthosSpot & { readonly sample: BenthosFieldSample }) | null;
  /** Grows a secondary colony off the perimeter of an existing occupied spot. */
  budNear(r: number, opts?: BudPlaceOptions): BenthosBudResult | null;
  /**
   * Attempts to pick a non-overlapping center for radius `r` and registers it in `occupied`.
   * Field-weighted when using a structured profile; uniform when `scattered`.
   */
  tryPlace(r: number, spacing?: number, attempts?: number): BenthosSpot | null;
  /** Registers a spot unconditionally (falls back if crowded). */
  place(r: number, spacing?: number, attempts?: number): BenthosSpot;
  /** Updates recorded hue/kind metadata on an already-placed spot so subsequent buds can harmonize. */
  annotateSpot(spot: BenthosSpot, meta: { hue?: number; kind?: string }): void;
}

export interface BenthicFeature {
  readonly x: number;
  readonly y: number; // CSS px up from bottom
  readonly r: number;
  readonly maxLift: number;
  readonly habitat?: {
    readonly kind: HabitatKind;
    readonly tags?: readonly string[];
    readonly radiusScale?: number;
  };
  /** Optional height-tagged sub-layers so overlapping colonies interlock plate-by-plate. */
  readonly layers?: readonly BenthicLayer[];
  drawAlbedo(ctx: CanvasRenderingContext2D, h: number): void;
  drawHeight(ctx: CanvasRenderingContext2D, h: number, maxLift: number): void;
}

export interface BenthicStamp {
  readonly kind: string;
  place(ctx: BenthosPlaceContext): BenthicFeature[];
}
