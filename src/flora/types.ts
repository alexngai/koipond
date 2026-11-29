// Composable dynamic flora contracts (kelp forests, seagrass meadows, floating lilies, etc.).
import type { Habitat, WaterWorld } from '../engine/world.ts';
import type { RenderSlots } from '../biomes/types.ts';

export interface FloraCreateContext {
  readonly world: WaterWorld;
  readonly width: number;
  readonly height: number;
  readonly cell: number;
}

export interface FloraInstance {
  readonly kind: string;
  /** Optional habitats emitted by this flora (e.g. kelp stands emitting 'canopy' / 'shelter' zones). */
  getHabitats?(): readonly Habitat[];
  resize?(width: number, height: number, world: WaterWorld): void;
  step(dt: number, t: number, world: WaterWorld): void;
  draw(slots: RenderSlots, t: number, weight: number, day: number, world: WaterWorld): void;
}

export interface FloraSpec {
  readonly kind: string;
  create(ctx: FloraCreateContext): FloraInstance;
}
