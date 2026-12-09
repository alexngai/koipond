// Composable fauna blueprint types: Rig + Gait + Pattern + Behaviors + Spawner specs.
import type { Habitat, Vec2, WaterWorld } from '../engine/world';
import type { ColorGrader } from './math';

export interface SurfaceRing {
  x: number;
  y: number;
  age: number;
  life: number;
  maxRadius: number;
  mist?: boolean;
}

export interface PatternInstance {
  baseColor: string;
  finColor: string;
  /** Optional distinct tail fin color (defaults to `finColor`). */
  tailColor?: string;
  headColor?: string;
  /** The spine rig's dorsal fin, if not `finColor` (the marlin's dark sail). */
  dorsalColor?: string;
  /** Optional body-space or rig-specific markings drawn clipped inside the body outline. */
  drawMarkings?: (
    ctx: CanvasRenderingContext2D,
    bodyUV: (u: number, v: number) => Vec2,
    grade: (css: string) => string,
    creature: Creature,
  ) => void;
  /**
   * Optional markings on the fins a rig marks (the spine rig's `marked` fins), clipped to each fin:
   * `finUV(a, b)` is `a` from its root (0) to its trailing end (1), `b` from its base (0) out to its full width (1).
   */
  drawFinMarkings?: (
    ctx: CanvasRenderingContext2D,
    finUV: (a: number, b: number) => Vec2,
    grade: (css: string) => string,
    creature: Creature,
  ) => void;
  /** Optional accent color for cetacean/manta highlights. */
  accentColor?: string;
}

export interface SurfacePattern {
  create(creature: Creature): PatternInstance;
}

export interface RigDrawContext {
  ctx: CanvasRenderingContext2D;
  creature: Creature;
  world: WaterWorld;
  grader: ColorGrader;
  shadowPass: boolean;
  /** Optional refraction lift transform applied to drawn points. */
  lift?: (p: Vec2) => Vec2;
  /** Convenience helper that grades a CSS color for current look + creature depth z. */
  color: (css: string) => string;
}

export interface BodyRig {
  readonly kind: string;
  /** Initializes rig-specific state (segments, wing/tail points) after heading/size are set. */
  init(creature: Creature): void;
  /** Advances skeletal/wing/fluke kinematics for the current swimming clock. */
  stepKinematics(creature: Creature, nowMs: number, drift: Vec2, world: WaterWorld): void;
  /** Shifts all rig geometry by `jump` when wrapping off-screen. */
  translate(creature: Creature, jump: Vec2): void;
  /** Approximate half-length in stage px (for off-screen wrap/exit margins). */
  bodyLength(creature: Creature): number;
  /** Draws the creature (or its flat silhouette when `shadowPass` is true). */
  draw(dc: RigDrawContext): void;
}

export interface BehaviorContext {
  readonly world: WaterWorld;
  readonly all: readonly Creature[];
  readonly selfIndex: number;
  readonly pointer: Vec2 | null;
  readonly dt: number;
  readonly nowMs: number;
  readonly width: number;
  readonly height: number;
  emitRing(ring: Omit<SurfaceRing, 'age'>): void;
}

export interface BehaviorRule {
  readonly kind: string;
  /** Optional initialization when a creature spawns. */
  init?(creature: Creature): void;
  /** Runs during the steering phase (modifies `creature.acc`, `creature.v`, `creature.z`, etc.). */
  step(creature: Creature, ctx: BehaviorContext): void;
}

export interface Creature {
  readonly species: SpeciesBlueprint;
  readonly tags: ReadonlySet<string>;
  readonly id: number;
  /** Stage px (y down). */
  x: number;
  y: number;
  /** Normalized water depth: 0 = surface, 1 = seafloor. */
  z: number;
  zTarget: number;
  v: Vec2;
  acc: Vec2;
  heading: Vec2;

  size: number;
  speed: number;
  tunedSpeed: number;
  turnRadius: number; // body lengths (0 = unconstrained)
  agility: number;
  eyesight: number;
  momentum: number;
  angMomentum: number;
  maxAccel: number;
  cruise: number;
  glow: number;
  period: number;
  amplitude: number;

  // Dynamic locomotion state
  effort: number;
  spin: number;
  glide: number;
  sway: number;
  clock: number;
  lastNow: number;
  phase: number;
  alarmed: boolean;
  hold: number;
  /** Minimum water depth in meters (> 0 prevents wrapping and keeps off shore/shallows). */
  wade: number;
  /** If true, creature stays around a home habitat instead of wrapping. */
  homed: boolean;
  /** If true, creature is a transient visitor that despawns after crossing off-screen. */
  visitor: boolean;
  /** Visual scale/alpha tuck factor (0..1) when hiding in shelter. */
  tuck: number;
  /** Optional home habitat (e.g. coral colony or kelp stand). */
  home?: Habitat;

  // Rig & pattern state
  pattern: PatternInstance;
  segments: Vec2[];
  shape: Vec2[];
  /** Scratch storage for rig- or behavior-specific fields (e.g. koi dir/pace, damsel hiding, dive phase). */
  state: Record<string, unknown>;
}

export interface SpeciesBlueprint {
  readonly id: string;
  readonly tags: readonly string[];
  /** Size range [min, max] in stage px per segment (or scale unit for winged/fluke rigs). */
  readonly size: readonly [number, number];
  /** Top swimming speed [min, max] (stage units matching legacy fish.ts pace). */
  readonly speed: readonly [number, number];
  /** Preferred normalized depth range [zMin, zMax] (0 = surface, 1 = floor). */
  readonly depthRange: readonly [number, number];
  readonly tunedSpeed?: number;
  /** Tightest turn diameter in body lengths (0 = unconstrained). */
  readonly turnRadius?: number;
  readonly agility?: number;
  readonly eyesight?: number;
  readonly momentum?: number;
  readonly angMomentum?: number;
  readonly maxAccel?: number;
  /**
   * How much of last frame's steering carries into this one (default 1: it builds up frame on frame,
   * the classic restless feel). 0 steers only by what's around it now, for steadier headings (mantas).
   */
  readonly steerMemory?: number;
  readonly cruise?: number;
  readonly glow?: number;
  /** Optional period multiplier relative to default size-scaled period. */
  readonly periodScale?: number;
  /** Optional amplitude multiplier relative to size. */
  readonly amplitudeScale?: number;
  /** Optional custom period formula (given size and grown ratio). */
  readonly computePeriod?: (size: number, grown: number, pace: number) => number;
  /** Optional custom amplitude formula. */
  readonly computeAmplitude?: (size: number) => number;
  /** Minimum water depth in meters (keeps creature off shore/shallows when > 0). */
  readonly wade?: number;
  readonly rig: BodyRig;
  readonly pattern: SurfacePattern;
  readonly behaviors: readonly BehaviorRule[];
}

export function defineSpecies(spec: SpeciesBlueprint): SpeciesBlueprint {
  return spec;
}

export type FaunaSpawnMode = 'school' | 'resident' | 'solitary' | 'visitor';

export interface FaunaSpawnSpec {
  readonly species: SpeciesBlueprint;
  readonly mode: FaunaSpawnMode;
  /** Fixed count or [min, max] range (used by solitary, resident per habitat, or visitor group). */
  readonly count?: number | readonly [number, number];
  /** Area-scaled count formula for schools: `{ divisor, min, max }` computes clamp(area / divisor, min, max). */
  readonly density?: { readonly divisor: number; readonly min: number; readonly max: number };
  /** Habitat kind to bind residents to (e.g. 'shelter', 'canopy'). */
  readonly habitat?: Habitat['kind'];
  /** Minimum habitat radius to populate (default 70). */
  readonly minHabitatRadius?: number;
  /** Optional minimum water depth override (m), e.g. for beach fish keeping off the sand. */
  readonly wade?: number;
  /** School or solitary: spawn them together, heading one way, within this many px of one spot (default: anywhere). */
  readonly spread?: number;
  /** Optional per-biome depth range override. */
  readonly depthRange?: readonly [number, number];
  /** For `mode: 'visitor'`: seconds between arrivals `[minSec, maxSec]` and optional initial delay `[min, max]`. */
  readonly every?: readonly [number, number];
  readonly initialDelay?: readonly [number, number];
  /** Optional shared color group per resident habitat (e.g. blue/green/yellow chromis per coral head). */
  readonly clusterPalette?: readonly (readonly [number, number, number])[];
}
