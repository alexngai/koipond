// Core spatial contracts for composable water biomes: every water system, benthos stamp, flora
// cluster, and creature speaks Stage Space (CSS px, y down) and normalized depth z (0 surface,
// 1 seafloor, < 0 sky).

export type Vec2 = { x: number; y: number };
export interface ShadowProjection extends Vec2 {
  /** Blur multiplier relative to the default crisp shadow (1 = shallow/crisp, >1 = wide diffused deep shadow). */
  blur?: number;
  /** Opacity multiplier for the shadow (1 = shallow, <1 = fainter deep-water shadow). */
  alpha?: number;
}
export type RGB = readonly [number, number, number]; // 0-255
export type RGB01 = readonly [number, number, number]; // 0-1 (for GLSL uniforms)
export type Time = 'day' | 'night';

export type HabitatKind = 'shelter' | 'lee' | 'canopy' | 'outcrop' | 'open';

export interface Habitat {
  kind: HabitatKind;
  x: number;
  y: number;
  r: number;
  zRange?: readonly [number, number];
  tags?: readonly string[];
}

export interface Disturbance {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  radius: number;
  strength: number;
  kind: 'pointer' | 'wake' | 'splash';
}

export interface SurfaceSample {
  /** Screen-px vertical offset from wave height (for refraction lift). */
  elevation: number;
  /** 0..1 whitewater/breaking intensity. */
  foam: number;
  /** Wave phase in radians (0 at crest). */
  phase: number;
  /** Unit vector in wave propagation direction (stage axes, y down). */
  dir: Vec2;
}

export interface CausticSpec {
  /** Pattern frequency multiplier in cells (e.g. 3.2 reef/stream, 4.8 beach, 2.2 pond). */
  scale: number;
  /** Inner and outer smoothstep widths for line thickness. */
  width: readonly [number, number];
  /** Animation speed multiplier (e.g. 0.675 reef, 0.25 pond). */
  speed: number;
  /** Pattern offset in cells so scenes don't share identical Voronoi phases. */
  offset?: readonly [number, number];
  /** RGB tint (0-1) by day and night. */
  dayColor: RGB01;
  nightColor: RGB01;
  /** Glint overlay intensity on fauna (0-1). */
  glintStrength: number;
  /** Optional RGB tint (0-1) for fauna glints; defaults to dayColor. */
  glintColor?: RGB01;
  /** Optional pattern frequency for fauna glints; defaults to scale. */
  glintScale?: number;
  /** Glint smoothstep widths (softer/broader than floor caustics). */
  glintWidth?: readonly [number, number];
  /** Optional depth range (m) over which beach-style glints fade out: [full, gone]. */
  depthFade?: readonly [number, number];
}

export interface SurfaceSheenSpec {
  /** Intensity of broad sky-reflection swell bands across the water surface (0..1, default 0). */
  strength: number;
  /** Intensity of subtle crisp specular sun/moon glints on swell crests (0..1, default 0). */
  glint?: number;
  /** Swell wavelength frequency in cells (default 0.48 — broad open-ocean swells). */
  scale?: number;
  /** Drift / animation speed (default 0.32). */
  speed?: number;
  /** Sky sheen RGB tint (0-1) by day (default [0.84, 0.95, 1.0]). */
  dayColor?: RGB01;
  /** Sky sheen RGB tint (0-1) by night (default [0.42, 0.58, 0.78]). */
  nightColor?: RGB01;
  /** A broad, more opaque veil of sky over the swell's sun-facing slopes, half hiding what's under them (0..1, default 0). */
  veil?: number;
  /** How far the swell bends the view of the fauna under it, shifting them along its slopes (0..1, 10 CSS px at 1, default 0). */
  refract?: number;
}

export interface LightRaySpec {
  /** Volumetric descending light-shaft intensity fading into depth (0..1, default 0). */
  strength: number;
  /** Shaft frequency across the sunlit axis (default 1.45). */
  scale?: number;
  /** Shimmer / drift speed (default 0.26). */
  speed?: number;
  /** Ray RGB tint (0-1) by day (default [0.36, 0.78, 0.98]). */
  dayColor?: RGB01;
  /** Ray RGB tint (0-1) by night (default [0.16, 0.34, 0.56]). */
  nightColor?: RGB01;
}

export interface DepthStop {
  at: number; // 0 (shallow) .. 1 (deep)
  color: RGB01;
}

export interface WaterOptics {
  /** Floor base color ramp by day (shallow -> deep). */
  dayRamp: readonly DepthStop[];
  /** Floor base color ramp by night (shallow -> deep). */
  nightRamp: readonly DepthStop[];
  /** RGB absorption multipliers at depth (e.g. [0.6, 0.88, 1.0] strips reds first). */
  absorption: RGB01;
  /** Caustic pattern settings for floor and fauna glints. */
  caustics: CausticSpec;
  /** Floor caustic brightness range [shallow, deep] by day and night. */
  floorCausticDay?: readonly [number, number];
  floorCausticNight?: readonly [number, number];
  /** Multiplier on seabed drop-shadows cast by fauna (1 = shallow seabed, 0 = bottomless pelagic; default 1). */
  shadowAlpha?: number;
  /** Multiplier on caustic glints over deep (z >= 0.55) fauna (default 0.5; lower in pelagic so deep silhouettes stay dark). */
  deepGlintScale?: number;
  /** Optional volumetric descending light rays drawn behind fauna and fading out into the depths. */
  lightRays?: LightRaySpec;
  /** Optional surface sky-sheen bands & subtle specular glints drawn over fauna (usable on any biome!). */
  surfaceSheen?: SurfaceSheenSpec;
  /** Optional beach-style bubble dots round the highest peaks of the surfaceSheen swell (its scale & speed), drawn over fauna (0..1, default 0). */
  bubbles?: number;
  /** Optional web of foam lace on the surfaceSheen swell, thickest just behind its crests, drawn over fauna (0..1, default 0). */
  foam?: number;
  /** Optional marine snow: specks hanging at three depths under the surface, parallaxing and swaying under the swell, drawn under fauna (0..1, default 0; water.glsl biomes only). */
  motes?: number;
  /** Caustic glints rippling over submerged kelp & seagrass (default true). Unlike the fauna's, kept at every quality level. */
  floraCaustics?: boolean;
  /** Fauna color grading by day and night ({ vivid, light }). */
  faunaLook?: {
    day: { vivid: number; light: number; glintAlpha: number };
    night: { vivid: number; light: number; glintAlpha: number };
  };
}

export interface VelocitySample {
  vx: number; // stage px / s
  vy: number; // stage px / s
  curl: number; // rad / s (vorticity)
}

export interface WaterWorld {
  readonly width: number;
  readonly height: number;
  readonly day: number; // 0 night .. 1 day (eased)
  readonly optics: WaterOptics;

  /** Bathymetry in meters (< 0 = land or emergent rock). */
  depth(x: number, y: number): number;
  /** Normalized benthic relief height (0 = flat floor, 1 = tallest structure). */
  relief(x: number, y: number): number;
  /** Water velocity (stage px/s) and vorticity at stage (x, y) and normalized depth z (0..1). */
  velocity(x: number, y: number, z: number, t: number): VelocitySample;
  /** Surface wave state at stage (x, y) at time t (s). */
  surface(x: number, y: number, t: number): SurfaceSample;
  /** True when tilted waves refract submerged fauna per vertex (e.g. 3/4 beach view). */
  readonly refractsFauna?: boolean;

  /** Mean downstream direction & strength (0 = still, 1 = full stream current) for current-aware fauna. */
  readonly flowMeta: {
    strength: number;
    downstream: Vec2;
    /** Optional spatially-varying local downstream unit vector (e.g. meandering channels). */
    downstreamAt?: (x: number, y: number) => Vec2;
    speed: number;
    brisk: number;
  };
  /**
   * Optional channel-aware wraparound for bounded flowing biomes (e.g. forest stream):
   * given stage `(x, y)` and off-screen `margin`, returns a translation `{ x, y }` (and optional
   * heading rotation `rotate` in rad) to re-enter through the opposite open channel mouth, or
   * `null` when still inside bounds.
   * When present, shoreline `wade` avoidance respects `depth()` without blocking open screen edges.
   */
  readonly wrapBounds?: (x: number, y: number, margin: number) => (Vec2 & { rotate?: number }) | null;

  readonly habitats: readonly Habitat[];
  readonly disturbances: readonly Disturbance[];
  emitDisturbance(d: Disturbance): void;

  /** Beer-Lambert depth-attenuated CSS color for a creature/plant at depth z (0..1). */
  tintForDepth(rgb: RGB, z: number): string;
  /** Projected shadow offset (stage px) plus optional depth-dependent blur/alpha for an object at (x, y, z). */
  shadowOffset(x: number, y: number, z: number): ShadowProjection;
}

export const STILL_SURFACE: SurfaceSample = Object.freeze({
  elevation: 0,
  foam: 0,
  phase: 0,
  dir: { x: 1, y: 0 },
});

export const ZERO_VELOCITY: VelocitySample = Object.freeze({
  vx: 0,
  vy: 0,
  curl: 0,
});

export const DEFAULT_FAUNA_LOOK = {
  day: { vivid: 1.8, light: 1, glintAlpha: 0.5 },
  night: { vivid: 1, light: 1, glintAlpha: 1 },
} as const;

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function hexToRgb01(hex: string): RGB01 {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function sampleRamp(ramp: readonly DepthStop[], t: number): RGB01 {
  if (!ramp.length) return [0.1, 0.4, 0.5];
  if (ramp.length === 1 || t <= ramp[0].at) return ramp[0].color;
  const last = ramp[ramp.length - 1];
  if (t >= last.at) return last.color;
  for (let i = 0; i < ramp.length - 1; i++) {
    const a = ramp[i];
    const b = ramp[i + 1];
    if (t >= a.at && t <= b.at) {
      const k = (t - a.at) / Math.max(b.at - a.at, 1e-6);
      return [
        a.color[0] + (b.color[0] - a.color[0]) * k,
        a.color[1] + (b.color[1] - a.color[1]) * k,
        a.color[2] + (b.color[2] - a.color[2]) * k,
      ];
    }
  }
  return last.color;
}

/**
 * Tints an RGB (0-255) color by water depth z (0 = surface, 1 = floor) using Beer-Lambert
 * absorption and fogging toward the biome's deep water palette.
 */
export function tintByDepth(rgb: RGB, z: number, optics: WaterOptics, day: number): string {
  const depth = clamp01(z);
  const abs = optics.absorption;
  const deepDay = sampleRamp(optics.dayRamp, 0.85);
  const deepNight = sampleRamp(optics.nightRamp, 0.85);
  const waterCol: RGB01 = [
    deepNight[0] + (deepDay[0] - deepNight[0]) * day,
    deepNight[1] + (deepDay[1] - deepNight[1]) * day,
    deepNight[2] + (deepDay[2] - deepNight[2]) * day,
  ];
  const fog = 0.65 * depth * depth;
  const out = [0, 1, 2].map((i) => {
    const c01 = (rgb[i] / 255) * (1 - depth + depth * abs[i]);
    const dayScale = 0.45 + 0.55 * day;
    const mixed = c01 * dayScale * (1 - fog) + waterCol[i] * fog;
    return Math.round(clamp01(mixed) * 255);
  });
  return `rgb(${out[0]},${out[1]},${out[2]})`;
}

export interface DepthShadowOptions {
  /** Minimum offset scale in very shallow water or atop reef relief (default 0.26). */
  minScale?: number;
  /** Maximum offset scale in deep water / drop-offs (default 3.9). */
  maxScale?: number;
  /** Maximum blur multiplier in deep water (default 4.2 -> wide diffused shadow). */
  maxBlur?: number;
  /** Opacity reduction at deepest water (default 0.48 -> 52% alpha). */
  deepFade?: number;
}

/** Default shadow projection offset (stage px) matching koipond's top-left light vector. */
export function defaultShadowOffset(z: number, localDepthFactor = 1): ShadowProjection {
  const height = Math.max(0.15, (1 - clamp01(z)) * Math.max(0, localDepthFactor));
  return { x: 30 * height, y: 42 * height };
}

/**
 * Projects a depth-aware fauna shadow from normalized local water-column depth `normDepth`
 * (0 = shallow / atop relief, 1 = deep water / drop-off) and creature depth `z` (0 surface, 1 bed).
 * Keeps shadows crisp and tight in shallows while exaggerating offset, blur, and softness in deep water.
 */
export function projectDepthShadow(
  z: number,
  normDepth: number,
  opts: DepthShadowOptions = {},
): ShadowProjection {
  const d = clamp01(normDepth);
  const minScale = opts.minScale ?? 0.26;
  const maxScale = opts.maxScale ?? 3.9;
  const maxBlur = opts.maxBlur ?? 4.2;
  const deepFade = opts.deepFade ?? 0.48;
  const curve = 0.24 * d + 0.76 * d * d;
  const depthScale = minScale + (maxScale - minScale) * curve;
  const base = defaultShadowOffset(z, depthScale);
  return {
    x: base.x,
    y: base.y,
    blur: 0.85 + (maxBlur - 0.85) * Math.pow(d, 1.45),
    alpha: 1 - deepFade * Math.pow(d, 1.35),
  };
}

export interface WorldProviders {
  optics: WaterOptics;
  getSize: () => { width: number; height: number };
  getDay: () => number;
  depth?: (x: number, y: number) => number;
  relief?: (x: number, y: number) => number;
  velocity?: (x: number, y: number, z: number, t: number) => VelocitySample;
  surface?: (x: number, y: number, t: number) => SurfaceSample;
  refractsFauna?: boolean;
  getFlowMeta?: () => WaterWorld['flowMeta'];
  wrapBounds?: (x: number, y: number, margin: number) => (Vec2 & { rotate?: number }) | null;
  getHabitats?: () => readonly Habitat[];
  getDisturbances?: () => readonly Disturbance[];
  emitDisturbance?: (d: Disturbance) => void;
  shadowScale?: (x: number, y: number) => number;
  /** Normalized 0..1 local water-column depth (0 shallow/relief, 1 deep) for generic depth-aware shadow offset & blur. */
  shadowDepth?: (x: number, y: number) => number;
  /** Tuning for `shadowDepth` projection (scales & blur range for ocean drop-offs vs shallow rivers). */
  shadowOptions?: DepthShadowOptions;
  shadowOffset?: (x: number, y: number, z: number) => ShadowProjection;
}

const DEFAULT_FLOW_META: WaterWorld['flowMeta'] = Object.freeze({
  strength: 0,
  downstream: { x: 1, y: 0 },
  speed: 0,
  brisk: 1,
});

export function createWaterWorld(p: WorldProviders): WaterWorld {
  const localDisturbances: Disturbance[] = [];
  return {
    get width() {
      return p.getSize().width;
    },
    get height() {
      return p.getSize().height;
    },
    get day() {
      return p.getDay();
    },
    optics: p.optics,
    depth: p.depth ?? (() => 6),
    relief: p.relief ?? (() => 0),
    velocity: p.velocity ?? (() => ZERO_VELOCITY),
    surface: p.surface ?? (() => STILL_SURFACE),
    refractsFauna: p.refractsFauna ?? false,
    get flowMeta() {
      return p.getFlowMeta?.() ?? DEFAULT_FLOW_META;
    },
    wrapBounds: p.wrapBounds,
    get habitats() {
      return p.getHabitats?.() ?? [];
    },
    get disturbances() {
      return p.getDisturbances?.() ?? localDisturbances;
    },
    emitDisturbance(d: Disturbance) {
      if (p.emitDisturbance) p.emitDisturbance(d);
      else localDisturbances.push(d);
    },
    tintForDepth(rgb: RGB, z: number) {
      return tintByDepth(rgb, z, p.optics, p.getDay());
    },
    shadowOffset(x: number, y: number, z: number) {
      if (p.shadowOffset) return p.shadowOffset(x, y, z);
      if (p.shadowDepth) {
        // Blend local depth beneath the creature and slightly down-light where the shadow lands
        // so shadows plunge smoothly as fauna swim across drop-offs, banks, and boulders.
        const d = 0.55 * p.shadowDepth(x, y) + 0.45 * p.shadowDepth(x + 30, y + 42);
        return projectDepthShadow(z, d, p.shadowOptions);
      }
      if (p.shadowScale) return defaultShadowOffset(z, p.shadowScale(x, y));
      if (p.depth) {
        const norm = (sx: number, sy: number) => clamp01((p.depth!(sx, sy) - 0.4) / 14);
        const d = 0.55 * norm(x, y) + 0.45 * norm(x + 30, y + 42);
        return projectDepthShadow(z, d, p.shadowOptions);
      }
      return defaultShadowOffset(z, 1);
    },
  };
}
