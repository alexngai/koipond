// Declarative biome specification and runtime lifecycle contracts.
import type { GLContext, GlintPassInput } from '../engine/gl';
import type { WaterOptics, WaterWorld } from '../engine/world';
import type { BenthicStamp } from '../benthos/types';
import type { FaunaSpawnSpec } from '../fauna/types';
import type { blobs } from '../water/goo';

export type GooPipeline = NonNullable<ReturnType<typeof blobs>>;

export type Shared2DSlot = 'canopy' | 'particles' | 'sky';

/**
 * Shared render canvases managed once by the runtime (O(1) canvases regardless of biome count).
 * Biomes draw into these slots with their current crossfade `weight` without clearing them.
 */
export interface RenderSlots {
  readonly floor: GLContext;
  readonly surface: GLContext;
  readonly canopy: CanvasRenderingContext2D;
  readonly particles: CanvasRenderingContext2D;
  readonly goo: GooPipeline | null;
  readonly sky: CanvasRenderingContext2D;
  readonly dpr2d: number;
  readonly floorScale: number;
  readonly surfaceScale: number;
  /** Signals that a shared canvas was drawn into this frame so it stays visible. */
  markUsed(slot: Shared2DSlot | 'goo'): void;
}

export interface BiomeCreateContext {
  readonly slots: RenderSlots;
  readonly debugFlow: boolean;
  readonly getDay: () => number;
  readonly getSize: () => { width: number; height: number };
  readonly getDisturbances: WaterWorld['disturbances'] extends readonly (infer T)[] ? () => readonly T[] : never;
  readonly emitDisturbance: WaterWorld['emitDisturbance'];
}

export interface BiomeInstance {
  readonly id: string;
  readonly world: WaterWorld;
  /** Called on initial mount and whenever the viewport or quality changes. */
  resize(slots: RenderSlots): void;
  /** Called each water frame (~30 Hz) with time `t` (s), step `dt` (s), crossfade `weight` (0..1), and `day` (0..1). */
  draw(slots: RenderSlots, t: number, dt: number, weight: number, day: number): void;
  /** Parameters for this biome's contribution to the shared fauna glint pass. */
  glintPass(weight: number): GlintPassInput | null;
  /** Releases all GPU textures/FBOs owned by this biome instance. */
  dispose(): void;
}

export interface BiomeSpecInput {
  id: string;
  optics: WaterOptics;
  depthMode?: 'directional' | 'noise';
  rampTransitions?: {
    lo: readonly [number, number, number];
    hi: readonly [number, number, number];
  };
  /** Declarative list of seafloor benthic stamps (coral structures, rock outcrops, etc.). */
  benthos?: readonly BenthicStamp[];
  /** Declarative list of fauna schools, residents, solitary cruisers, and timed visitors. */
  fauna?: readonly FaunaSpawnSpec[];
  /**
   * Custom runtime factory (used by biomes with bespoke WebGL passes, hydrodynamics, or flora).
   * When omitted, `defineBiome()` uses the default parameterized `water.glsl` renderer.
   */
  create?: (ctx: BiomeCreateContext, spec: BiomeSpec) => BiomeInstance;
}

export interface BiomeOverrides {
  id?: string;
  optics?: Partial<WaterOptics> & { caustics?: Partial<WaterOptics['caustics']> };
  depthMode?: 'directional' | 'noise';
  rampTransitions?: BiomeSpecInput['rampTransitions'];
  benthos?: readonly BenthicStamp[];
  fauna?: readonly FaunaSpawnSpec[];
  create?: BiomeSpecInput['create'];
}

export interface BiomeSpec extends BiomeSpecInput {
  readonly benthos: readonly BenthicStamp[];
  readonly fauna: readonly FaunaSpawnSpec[];
  create: (ctx: BiomeCreateContext, spec: BiomeSpec) => BiomeInstance;
  extend(overrides: BiomeOverrides): BiomeSpec;
}

export function mergeOptics(base: WaterOptics, patch?: BiomeOverrides['optics']): WaterOptics {
  if (!patch) return base;
  return {
    ...base,
    ...patch,
    caustics: patch.caustics ? { ...base.caustics, ...patch.caustics } : base.caustics,
    faunaLook: patch.faunaLook ?? base.faunaLook,
  };
}

let defaultCreate: ((ctx: BiomeCreateContext, spec: BiomeSpec) => BiomeInstance) | null = null;

/** Registers the default parameterized water renderer (wired by src/biomes/defaultWater.ts). */
export function setDefaultBiomeFactory(fn: (ctx: BiomeCreateContext, spec: BiomeSpec) => BiomeInstance) {
  defaultCreate = fn;
}

/** Creates an extensible BiomeSpec with `.extend(overrides)` support. */
export function defineBiome(input: BiomeSpecInput): BiomeSpec {
  const benthos = input.benthos ?? [];
  const fauna = input.fauna ?? [];
  const create: BiomeSpec['create'] = (ctx, spec) => {
    if (input.create) return input.create(ctx, spec);
    if (!defaultCreate) throw new Error('Default biome renderer not initialized');
    return defaultCreate(ctx, spec);
  };
  const spec: BiomeSpec = {
    ...input,
    benthos,
    fauna,
    create,
    extend(overrides: BiomeOverrides): BiomeSpec {
      return defineBiome({
        id: overrides.id ?? input.id,
        optics: mergeOptics(input.optics, overrides.optics),
        depthMode: overrides.depthMode ?? input.depthMode,
        rampTransitions: overrides.rampTransitions ?? input.rampTransitions,
        benthos: overrides.benthos ?? benthos,
        fauna: overrides.fauna ?? fauna,
        create: overrides.create ?? input.create,
      });
    },
  };
  return spec;
}
