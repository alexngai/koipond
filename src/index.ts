// Koi Pond: a living water scene behind a page. Curated biomes (reef, stream, pond, beach) or
// custom developer-composed biomes via `defineBiome()`, `biomes.*.extend()`, `defineSpecies()`,
// `rigs`, `patterns`, and `behaviors`, drawn in WebGL + Canvas2D with zero dependencies.
//
//   import { createPond, biomes, species } from 'koipond-sim';
//   const pond = createPond({ scene: 'beach' });
//   pond?.setTime('night');
//
//   const oceanGiants = biomes.reef.extend({
//     id: 'ocean-giants',
//     fauna: [
//       ...biomes.reef.fauna,
//       { species: species.mobula, mode: 'school', count: [6, 10], spread: 220 },
//     ],
//   });
//   createPond({ biome: oceanGiants });
import { FAUNA_SLOTS, RUNTIME_SLOTS, startRuntime } from './engine/runtime';
import { biomes, BUILT_IN_SCENES, resolveBiome, type BuiltInScene } from './biomes/index';
import type { BiomeSpec } from './biomes/types';
import type { Time } from './engine/world';
import { startFauna } from './fauna/engine';
import { LEVELS as QUALITY_LEVELS, quality, type QualitySpec } from './water/quality';

export { QUALITY_LEVELS };
export type { QualitySpec };

export type Scene = BuiltInScene;
export type { Time };
export { autoSolarHour, computeSolar, formatSolarHour, solarHourAt, solarPhaseLabel, solarTimesAt } from './engine/solar';
export type { SolarLocationOptions, SolarState, SolarTimes } from './engine/solar';
/** Every built-in curated scene name. */
export const SCENES: readonly Scene[] = BUILT_IN_SCENES;

// Composable Biome & WaterWorld API.
export { biomes, resolveBiome };
export { defineBiome, mergeOptics } from './biomes/types';
export type {
  BiomeCreateContext,
  BiomeInstance,
  BiomeOverrides,
  BiomeSpec,
  BiomeSpecInput,
  RenderSlots,
  Shared2DSlot,
} from './biomes/types';
export {
  createWaterWorld,
  defaultShadowOffset,
  projectDepthShadow,
  hexToRgb01,
  sampleRamp,
  tintByDepth,
  DEFAULT_FAUNA_LOOK,
  STILL_SURFACE,
  ZERO_VELOCITY,
} from './engine/world';
export type {
  CausticSpec,
  DepthShadowOptions,
  DepthStop,
  Disturbance,
  Habitat,
  HabitatKind,
  LightRaySpec,
  RGB,
  RGB01,
  ShadowProjection,
  SurfaceSample,
  SurfaceSheenSpec,
  Vec2,
  VelocitySample,
  WaterOptics,
  WaterWorld,
} from './engine/world';

// Composable Benthos API (Phase 3).
export { benthos, composeBenthos, benthosBed, createBenthosLayoutField, resolveBenthosProfile, BENTHOS_MAX_LIFT, REEF_PROFILES } from './benthos/index';
export type {
  BenthicFeature,
  BenthicLayer,
  BenthicStamp,
  BenthosBudResult,
  BenthosFieldSample,
  BenthosLayoutField,
  BenthosLayoutOptions,
  BenthosPlaceContext,
  BenthosProfile,
  BenthosSpot,
  BrainCoralOptions,
  BudPlaceOptions,
  ComposeBenthosOptions,
  ComposedBenthos,
  FieldPlaceOptions,
  ResolvedBenthosProfile,
  RockOutcropsOptions,
  ShelfCoralOptions,
  StaghornCoralOptions,
  StructuredBenthosProfile,
  TableCoralOptions,
} from './benthos/index';
export { createSurfBenthosBiome } from './biomes/reef';

// Composable Dynamic Flora API (Phase 4).
export { flora } from './flora/index';
export type { FloraCreateContext, FloraInstance, FloraSpec, KelpForestOptions, SeagrassOptions } from './flora/index';

// Composable Fauna API (Phase 2).
export { species } from './fauna/species';
export { rigs } from './fauna/rigs/index';
export { patterns } from './fauna/patterns';
export { behaviors } from './fauna/behaviors';
export { defineSpecies } from './fauna/types';
export type {
  BehaviorContext,
  BehaviorRule,
  BodyRig,
  Creature,
  FaunaSpawnMode,
  FaunaSpawnSpec,
  PatternInstance,
  RigDrawContext,
  SpeciesBlueprint,
  SurfacePattern,
  SurfaceRing,
} from './fauna/types';
export type { DorsalSpec, FinSpec, FlukeRigOptions, SpineRigOptions, TailSpec, WingedRigOptions } from './fauna/rigs/index';

export type PondOptions = {
  /** A built-in curated scene name: one at random unless `scene` or `biome` is given. */
  scene?: Scene;
  /** A custom or extended BiomeSpec (takes precedence over `scene`). */
  biome?: BiomeSpec;
  /** 'day' unless given. */
  time?: Time;
  /** Optional continuous solar hour in [0, 24) (0 midnight, 6 sunrise, 12 midday, 18 sunset); overrides `time`. */
  sun?: number;
  /** Optional simulation speed multiplier (default 1; e.g. 0.5 for half speed, 2 for double speed). */
  speed?: number;
  /** Whether it has fish/fauna: true unless given. */
  fish?: boolean;
  /**
   * Holds the detail at a level, 0 (all of it) to 4. Unless given, it steps down by itself where
   * frames come slowly (a big screen, a slow machine) and back up when there's room, and remembers
   * where it settled for the screen.
   */
  quality?: number;
  /** The element its layers go in, as its first child: document.body unless given. */
  container?: HTMLElement;
  /** Its layers' z-index: -1 unless given (behind the page). 'auto' leaves them in the page's order. */
  zIndex?: number | 'auto';
  /** Draws the stream's current and the beach's surf model instead, for working on them. */
  flow?: boolean;
};

export type PondStats = {
  readonly fps: number;
  readonly qualityLevel: number;
  readonly qualityLabel: string;
  readonly qualityPinned: number | null;
};

export type Pond = {
  /** The element its layers are in: class "koipond", with data-scene and data-time. */
  readonly element: HTMLElement;
  /** Active built-in scene name (or biome id for custom biomes). */
  readonly scene: Scene;
  /** Active BiomeSpec. */
  readonly biome: BiomeSpec;
  readonly time: Time;
  /** Target continuous solar hour in [0, 24). */
  readonly sun: number;
  /** Active simulation speed multiplier. */
  readonly speed: number;
  /** Crossfades to a built-in scene by name. */
  setScene(scene: Scene): void;
  /** Crossfades to any built-in, extended, or custom BiomeSpec. */
  setBiome(biome: BiomeSpec): void;
  /** Eases into day (12:00) or night (0:00). */
  setTime(time: Time): void;
  /** Eases smoothly to any continuous solar hour in [0, 24) (sunrise, midday, golden hour, sunset, twilight, night). */
  setSun(hour: number): void;
  /** Scales the simulation speed (water, caustics, flora, and fauna together). */
  setSpeed(speed: number): void;
  /** Pin render quality to a level (0..4) or pass null for adaptive Auto quality. */
  setQuality(level: number | null): void;
  /** Toggle fauna simulation and rendering live without recreating WebGL contexts. */
  setFaunaVisible(visible: boolean): void;
  /** Current smoothed FPS and active quality tier. */
  getStats(): PondStats;
  /** Lays the active biome out afresh, at random, with new fauna. */
  reroll(): void;
  /** Stops it, and takes its layers off the page. */
  destroy(): void;
};

// Its styles, as weak as can be (:where()) so a page's own win: the layers fill the window, the fish
// a touch see-through, and everything dips out while a reroll lays it out afresh.
const CSS = `:where(.koipond){position:fixed;inset:0;pointer-events:none;transition:opacity .25s}
:where(.koipond.koipond-rerolling){opacity:0}
:where(.koipond>canvas){position:absolute;inset:0;width:100%;height:100%}
:where(.koipond-fish){opacity:.9}`;

/** Puts a pond on the page, or does nothing and returns null where there's no WebGL. */
export function createPond(options: PondOptions = {}): Pond | null {
  const fish = options.fish !== false;
  const root = document.createElement('div');
  root.className = 'koipond';
  root.setAttribute('aria-hidden', 'true');
  root.style.zIndex = String(options.zIndex ?? -1);
  for (const slot of RUNTIME_SLOTS) {
    const canvas = document.createElement('canvas');
    canvas.setAttribute('data-slot', slot);
    if (FAUNA_SLOTS.has(slot)) canvas.className = 'koipond-fish';
    root.append(canvas);
  }
  if (!document.getElementById('koipond-style')) {
    const style = document.createElement('style');
    style.id = 'koipond-style';
    style.textContent = CSS;
    document.head.append(style);
  }
  (options.container ?? document.body).prepend(root);

  const stop = new AbortController();
  quality.start(options.quality ?? null, stop.signal);
  const initialBiome = options.biome ?? resolveBiome(options.scene);
  const runtime = startRuntime({
    biome: initialBiome,
    time: options.time === 'night' ? 'night' : 'day',
    sun: options.sun,
    speed: options.speed,
    root,
    signal: stop.signal,
    flow: options.flow,
  });
  if (!runtime) {
    stop.abort();
    root.remove();
    return null;
  }
  const faunaCtrl = startFauna(root, stop.signal, runtime.bridge, fish);
  return {
    element: root,
    get scene() {
      return runtime.biome.id as Scene;
    },
    get biome() {
      return runtime.biome;
    },
    get time() {
      return runtime.time;
    },
    get sun() {
      return runtime.sun;
    },
    get speed() {
      return runtime.speed;
    },
    setScene: (scene) => runtime.setBiome(resolveBiome(scene)),
    setBiome: (biome) => runtime.setBiome(biome),
    setTime: (time) => runtime.setTime(time),
    setSun: (hour) => runtime.setSun(hour),
    setSpeed: (speed) => runtime.setSpeed(speed),
    setQuality: (level) => quality.setPin(level),
    setFaunaVisible: (visible) => faunaCtrl?.setEnabled(visible),
    getStats: () => ({
      fps: quality.fps,
      qualityLevel: quality.level,
      qualityLabel: quality.now.label,
      qualityPinned: quality.pinned,
    }),
    reroll: () => runtime.reroll(),
    destroy() {
      stop.abort();
      // Their GPU memory back now, not whenever the canvases are collected.
      for (const canvas of root.querySelectorAll('canvas'))
        (canvas.getContext('webgl') as WebGLRenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext();
      root.remove();
    },
  };
}
