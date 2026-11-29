// Composable benthic stamp contracts: every seafloor structure (shelf/brain/staghorn/table coral,
// rock outcrops, etc.) stamps into a shared albedo + heightmap pair and emits typed Habitats.
import type { HabitatKind } from '../engine/world.ts';

/** Max relief height (px) represented by 255 in the shared benthic heightmap texture. */
export const BENTHOS_MAX_LIFT = 42;

export interface BenthosSpot {
  readonly x: number; // CSS px from left
  readonly y: number; // CSS px up from bottom (matches WebGL floor texture frame)
  readonly r: number; // approximate radius in CSS px
}

export interface BenthosPlaceContext {
  readonly width: number;
  readonly height: number;
  readonly cell: number;
  readonly occupied: readonly BenthosSpot[];
  /**
   * Attempts to pick a random non-overlapping center for radius `r` and registers it in `occupied`.
   * Returns null if no clear spot is found within `attempts`.
   */
  tryPlace(r: number, spacing?: number, attempts?: number): BenthosSpot | null;
  /** Registers a spot unconditionally (e.g. for fallback placement when screen is small). */
  place(r: number, spacing?: number, attempts?: number): BenthosSpot;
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
  drawAlbedo(ctx: CanvasRenderingContext2D, h: number): void;
  drawHeight(ctx: CanvasRenderingContext2D, h: number, maxLift: number): void;
}

export interface BenthicStamp {
  readonly kind: string;
  place(ctx: BenthosPlaceContext): BenthicFeature[];
}
