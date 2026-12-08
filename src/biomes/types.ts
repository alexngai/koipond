// Declarative biome specification and runtime lifecycle contracts.
import type { GLContext, GlintPassInput } from '../engine/gl';
import type { SolarState } from '../engine/solar';
import type { WaterOptics, WaterWorld } from '../engine/world';
import type { BenthicStamp, BenthosLayoutOptions } from '../benthos/types';
import type { FaunaSpawnSpec } from '../fauna/types';
import type { FloraSpec } from '../flora/types';
import type { blobs } from '../water/goo';

export type GooPipeline = NonNullable<ReturnType<typeof blobs>>;

export type Shared2DSlot = 'understory' | 'canopy' | 'particles' | 'sky';

/**
 * Shared render canvases managed once by the runtime (O(1) canvases regardless of biome count).
 * Biomes draw into these slots with their current crossfade `weight` without clearing them.
 */
export interface RenderSlots {
  readonly floor: GLContext;
  readonly surface: GLContext;
  /** Submerged dynamic flora beneath fauna shadows & swimmers (seagrass, lower kelp stalks, canopy floor shadows). */
  readonly understory: CanvasRenderingContext2D;
  /** Surface/near-surface flora & shore life above swimmers (kelp canopy, lilies, leaves, crabs). */
  readonly canopy: CanvasRenderingContext2D;
  readonly particles: CanvasRenderingContext2D;
  readonly goo: GooPipeline | null;
  readonly sky: CanvasRenderingContext2D;
  readonly dpr2d: number;
  readonly floorScale: number;
  readonly surfaceScale: number;
  /** Half-resolution WebGL caustic glints for compositing onto submerged flora (undefined when quality disables glints). */
  readonly glints?: ImageBitmap | HTMLCanvasElement;
  /** Current continuous 24-hour solar lighting state (sun direction, color-temperature tint, daylight, shadow vector). */
  readonly solar: SolarState;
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
  /** Its swell's heading & seed, for the runtime's surface layers to line up with its own water (random if absent). */
  readonly swell?: { readonly dir: readonly [number, number]; readonly seed: readonly [number, number] };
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
  /** Macro seafloor formation profile, density, and colony cohesion for benthos placement. */
  benthosLayout?: BenthosLayoutOptions;
  /** Declarative list of dynamic swaying or floating flora (kelp forests, seagrass, lilies). */
  flora?: readonly FloraSpec[];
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
  optics?: Partial<Omit<WaterOptics, 'caustics' | 'lightRays' | 'surfaceSheen'>> & {
    caustics?: Partial<WaterOptics['caustics']>;
    lightRays?: Partial<NonNullable<WaterOptics['lightRays']>>;
    surfaceSheen?: Partial<NonNullable<WaterOptics['surfaceSheen']>>;
  };
  depthMode?: 'directional' | 'noise';
  rampTransitions?: BiomeSpecInput['rampTransitions'];
  benthos?: readonly BenthicStamp[];
  benthosLayout?: BenthosLayoutOptions;
  flora?: readonly FloraSpec[];
  fauna?: readonly FaunaSpawnSpec[];
  create?: BiomeSpecInput['create'];
}

export interface BiomeSpec extends BiomeSpecInput {
  readonly benthos: readonly BenthicStamp[];
  readonly flora: readonly FloraSpec[];
  readonly fauna: readonly FaunaSpawnSpec[];
  extend(overrides: BiomeOverrides): BiomeSpec;
}

export function mergeOptics(base: WaterOptics, patch?: BiomeOverrides['optics']): WaterOptics {
  if (!patch) return base;
  return {
    ...base,
    ...patch,
    caustics: patch.caustics ? { ...base.caustics, ...patch.caustics } : base.caustics,
    lightRays: patch.lightRays
      ? { strength: base.lightRays?.strength ?? 0, ...base.lightRays, ...patch.lightRays }
      : base.lightRays,
    surfaceSheen: patch.surfaceSheen
      ? { strength: base.surfaceSheen?.strength ?? 0, ...base.surfaceSheen, ...patch.surfaceSheen }
      : base.surfaceSheen,
    faunaLook: patch.faunaLook ?? base.faunaLook,
  };
}

// A biome with land (the beach) keeps its fauna off it with each spawn's `wade`. Fauna swapped in by
// extend() keep to the water too: the base's wade for the same species, else the shallowest it gives any.
function keepWading(base: readonly FaunaSpawnSpec[], next: readonly FaunaSpawnSpec[]): FaunaSpawnSpec[] {
  const wades = base.flatMap((f) => (f.wade == null ? [] : [f.wade]));
  if (!wades.length) return [...next];
  return next.map((f) =>
    f.wade != null ? f : { ...f, wade: base.find((b) => b.species === f.species && b.wade != null)?.wade ?? Math.min(...wades) },
  );
}

/** Creates an extensible BiomeSpec with `.extend(overrides)` support. */
export function defineBiome(input: BiomeSpecInput): BiomeSpec {
  const benthos = input.benthos ?? [];
  const flora = input.flora ?? [];
  const fauna = input.fauna ?? [];
  const spec: BiomeSpec = {
    ...input,
    benthos,
    flora,
    fauna,
    extend(overrides: BiomeOverrides): BiomeSpec {
      return defineBiome({
        id: overrides.id ?? input.id,
        optics: mergeOptics(input.optics, overrides.optics),
        depthMode: overrides.depthMode ?? input.depthMode,
        rampTransitions: overrides.rampTransitions ?? input.rampTransitions,
        benthos: overrides.benthos ?? benthos,
        benthosLayout: overrides.benthosLayout
          ? { ...input.benthosLayout, ...overrides.benthosLayout }
          : input.benthosLayout,
        flora: overrides.flora ?? flora,
        fauna: overrides.fauna ? keepWading(fauna, overrides.fauna) : fauna,
        create: overrides.create ?? input.create,
      });
    },
  };
  return spec;
}
