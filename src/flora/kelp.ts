// Giant kelp forest flora (Macrocystis): 3D-projected multi-strand kelp beds anchored to rocky
// outcrops (or organic clusters). Pre-bakes 5 smooth flat-vector frond silhouettes across 6 depth/
// light tiers (subtle base-to-tip gradient, clean half-tone facet, solid teardrop bladder) for fast
// GPU drawImage blitting. Floating strands braid into natural cohesive rafts that surge and curl
// with passing swells and currents, render stems behind their shingled fronds, catch live WebGL
// caustics on submerged leaves, and cast true-shape 1/4-res soft shadows onto the seafloor.
import type { Habitat, HabitatKind, RGB, WaterOptics, WaterWorld } from '../engine/world.ts';
import type { RenderSlots } from '../biomes/types.ts';
import type { FloraInstance, FloraSpec } from './types.ts';

const rand = (a: number, b: number) => a + (b - a) * Math.random();
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const TAU = Math.PI * 2;

function lerpAngle(a: number, b: number, t: number): number {
  const d = ((((b - a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  return a + d * t;
}

function hslToRgb(h: number, s: number, l: number): RGB {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = clamp01(s / 100);
  const ln = clamp01(l / 100);
  if (sn === 0) {
    const v = Math.round(ln * 255);
    return [v, v, v];
  }
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  const hue2rgb = (t: number) => {
    const tt = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [Math.round(hue2rgb(hn + 1 / 3) * 255), Math.round(hue2rgb(hn) * 255), Math.round(hue2rgb(hn - 1 / 3) * 255)];
}

export interface KelpForestOptions {
  /** Habitat kind to anchor kelp beds onto (default 'outcrop'; falls back to organic clusters). */
  anchorOn?: HabitatKind;
  /** Independent stalk strands per bed [min, max] (default [7, 11]). */
  stalksPerCluster?: readonly [number, number];
  /** Bed density multiplier when no anchor habitats exist (default 1). */
  density?: number;
  /** Trailing sub-surface canopy reach in stage px [min, max] (default [230, 395]). */
  reach?: readonly [number, number];
  /** Overall stalk length multiplier scaling both rising column and trailing reach (default 1). */
  stalkLength?: number;
  /** Fraction of submerged-only upright juvenile strands per bed (0..0.7, default 0.34). */
  submergedRatio?: number;
  /** Base upper-canopy hue in degrees (default 46, rich Pacific kelp amber-olive). */
  hue?: number;
  /**
   * Stalk & surface-current tension in [0, 1] (default 0.25).
   * Low values (0..0.35) create loose, braided, meandering kelp rafts drifting lazily with swells;
   * high values (0.7..1.0) pull fronds taut and combed downstream with the current.
   */
  tension?: number;
}

type BladeVariant = 0 | 1 | 2 | 3 | 4;

interface KelpNode {
  x: number;
  y: number;
  z: number; // 0.96 holdfast on bed .. 0.02 floating surface canopy
  vx: number;
  vy: number;
  segLen: number;
  bladeLen: number;
  bladeWidth: number;
  bladeSweep: number;
  bladeSide: 1 | -1;
  bladeVariant: BladeVariant;
  surfaceTier: 0 | 1 | 2;
  bladePhase: number;
  bladeFreq: number;
  doubleBlade: boolean;
  apical: boolean;
}

interface KelpStrand {
  hx: number;
  hy: number;
  surface: boolean;
  surfaceIdx: number;
  columnAngle: number; // upright submerged lean azimuth
  raftOffset: number; // loose strand offset around the bed's braided drift axis
  bedDriftAngle: number; // bed's organic ambient drift azimuth (in calm/coastal swell)
  bow: number; // gentle arc curvature along the floating ribbon
  sCurve: number; // sinuous S-wave inflection
  phase: number;
  driftPhase: number;
  driftSpeed: number;
  waveSpeed: number;
  waveFreq: number;
  waveAmp: number;
  toneBucket: 0 | 1 | 2;
  nodes: KelpNode[];
}

// How light the kelp is overall: every frond, stipe and bladder colour below is scaled by it.
const SHADE = 0.85;
const shade = (c: RGB): RGB => [Math.round(c[0] * SHADE), Math.round(c[1] * SHADE), Math.round(c[2] * SHADE)];

const SUBMERGED_DEEP_BASE: RGB = shade([86, 110, 52]);
const SUBMERGED_DEEP_TIP: RGB = shade([58, 94, 54]);
const SUBMERGED_MID_BASE: RGB = shade([124, 134, 48]);
const SUBMERGED_MID_TIP: RGB = shade([84, 116, 48]);
const SUBMERGED_HIGH_BASE: RGB = shade([154, 134, 44]);
const SUBMERGED_HIGH_TIP: RGB = shade([108, 114, 42]);

// Sprite atlas dimensions (2x internal resolution for crisp rotated blitting).
const SPRITE_W = 156;
const SPRITE_H = 56;
const ANCHOR_X = 8;
const ANCHOR_Y = 28;
const REF_BLADE_LEN = 136;
const REF_BLADE_W = 22;
const VARIANTS: readonly BladeVariant[] = [0, 1, 2, 3, 4];

// Quarter-resolution shadow buffer for fast, soft, true-shape seafloor kelp shadows.
const SHADOW_SCALE = 0.25;

type FrondSpriteSet = {
  tiers: HTMLCanvasElement[][];
};

interface FrondStyle {
  surface: boolean;
  gradStops: readonly [string, string, string];
  foldLight: string;
  bladderFill: string;
  stipeColor: string;
  rimShadow: string | null;
}

// Pre-bakes a crisp, minimalist flat-vector Macrocystis frond sprite matching koipond's clean
// graphic aesthetic: smooth silhouette (5 natural curves including a twisted ribbon & slender tip),
// subtle base-to-tip gradient, single clean flat highlight facet, and a solid teardrop bladder.
function bakeSingleFrond(variant: BladeVariant, style: FrondStyle): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_W;
  canvas.height = SPRITE_H;
  const c = canvas.getContext('2d')!;

  const spineY = (u: number): number => {
    switch (variant) {
      case 0:
        return -7.5 * u * u + 2.0 * Math.sin(u * Math.PI * 1.25);
      case 1:
        return 4.2 * Math.sin(u * Math.PI * 1.55) - 1.4 * u;
      case 2:
        return 7.5 * u * u - 2.0 * Math.sin(u * Math.PI * 1.25);
      case 3:
        return 3.4 * Math.sin(u * Math.PI * 1.7 - 0.3);
      case 4:
        return -3.0 * u * u + 1.4 * Math.sin(u * Math.PI * 1.15);
    }
  };

  const startX = 24;
  const span = 122;
  const steps = 20;

  const sampleOutline = (ox = 0, oy = 0) => {
    const topPts: [number, number][] = [];
    const botPts: [number, number][] = [];
    const midPts: [number, number][] = [];

    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = startX + u * span;
      const cy = ANCHOR_Y + spineY(u);

      const env = Math.pow(Math.sin(Math.pow(u, 0.72) * Math.PI), 0.74);
      let halfW = 1.2 + 10.6 * env;
      if (variant === 3) {
        const pinch = 1 - 0.62 * Math.exp(-((u - 0.56) * (u - 0.56)) / 0.022);
        halfW *= pinch;
      } else if (variant === 4) {
        halfW = 1.0 + 7.8 * env;
      }

      topPts.push([x + ox, cy - halfW + oy]);
      botPts.push([x + ox, cy + halfW + oy]);
      midPts.push([x + ox, cy + oy]);
    }
    return { topPts, botPts, midPts };
  };

  const buildBladePath = (ox = 0, oy = 0): Path2D => {
    const { topPts, botPts } = sampleOutline(ox, oy);
    const p = new Path2D();
    p.moveTo(startX - 1 + ox, ANCHOR_Y + oy);
    for (let i = 0; i <= steps; i++) p.lineTo(topPts[i][0], topPts[i][1]);
    p.lineTo(startX + span + 2 + ox, ANCHOR_Y + spineY(1) + oy);
    for (let i = steps; i >= 0; i--) p.lineTo(botPts[i][0], botPts[i][1]);
    p.closePath();
    return p;
  };

  // 1. Subtle flat offset drop-shadow baked into surface blades for clean water separation.
  if (style.rimShadow) {
    c.fillStyle = style.rimShadow;
    c.fill(buildBladePath(1.8, 2.5));
  }

  // 2. Smooth 3-stop base-to-tip linear gradient fill.
  const bladePath = buildBladePath(0, 0);
  const grad = c.createLinearGradient(startX, ANCHOR_Y, startX + span, ANCHOR_Y);
  grad.addColorStop(0, style.gradStops[0]);
  grad.addColorStop(0.52, style.gradStops[1]);
  grad.addColorStop(1, style.gradStops[2]);
  c.fillStyle = grad;
  c.fill(bladePath);

  // 3. Single crisp flat half-tone facet along the sunlit upper side of the blade.
  if (style.surface) {
    c.save();
    c.clip(bladePath);
    const { topPts, midPts } = sampleOutline(0, 0);
    const upperHalf = new Path2D();
    upperHalf.moveTo(startX - 2, ANCHOR_Y);
    for (let i = 0; i <= steps; i++) upperHalf.lineTo(topPts[i][0], topPts[i][1] - 2);
    for (let i = steps; i >= 0; i--) upperHalf.lineTo(midPts[i][0], midPts[i][1]);
    upperHalf.closePath();
    c.fillStyle = style.foldLight;
    c.fill(upperHalf);
    c.restore();
  }

  // 4. Clean short pedicel stem from stipe into the gas bladder.
  c.strokeStyle = style.stipeColor;
  c.lineWidth = 1.7;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(ANCHOR_X - 1, ANCHOR_Y);
  c.lineTo(14, ANCHOR_Y);
  c.stroke();

  // 5. Simple flat teardrop pneumatocyst bulb.
  c.fillStyle = style.bladderFill;
  c.beginPath();
  c.moveTo(12.5, ANCHOR_Y);
  c.bezierCurveTo(15.5, ANCHOR_Y - 3.3, 21.5, ANCHOR_Y - 3.4, 24.5, ANCHOR_Y);
  c.bezierCurveTo(21.5, ANCHOR_Y + 3.4, 15.5, ANCHOR_Y + 3.3, 12.5, ANCHOR_Y);
  c.closePath();
  c.fill();

  return canvas;
}

function buildSpriteSet(baseHue: number, day: number, world: WaterWorld): FrondSpriteSet | null {
  if (typeof document === 'undefined') return null;

  const stipeRgb = shade(hslToRgb(baseHue - 3, 44, 32));
  const stipeCol = world.tintForDepth(stipeRgb, 0.2);
  const rimCol = `rgba(4, 22, 20, ${0.11 + 0.08 * day})`;

  const tiers: HTMLCanvasElement[][] = [];

  const subSpecs: readonly [RGB, RGB, number][] = [
    [SUBMERGED_DEEP_BASE, SUBMERGED_DEEP_TIP, 0.8],
    [SUBMERGED_MID_BASE, SUBMERGED_MID_TIP, 0.52],
    [SUBMERGED_HIGH_BASE, SUBMERGED_HIGH_TIP, 0.3],
  ];
  for (const [baseRgb, tipRgb, z] of subSpecs) {
    const cBase = world.tintForDepth(baseRgb, Math.max(0.16, z - 0.08));
    const cMid = world.tintForDepth(
      [
        Math.round((baseRgb[0] + tipRgb[0]) * 0.5),
        Math.round((baseRgb[1] + tipRgb[1]) * 0.5),
        Math.round((baseRgb[2] + tipRgb[2]) * 0.5),
      ],
      z,
    );
    const cTip = world.tintForDepth(tipRgb, Math.min(0.95, z + 0.12));
    const subStyle: FrondStyle = {
      surface: false,
      gradStops: [cBase, cMid, cTip],
      foldLight: 'rgba(0,0,0,0)',
      bladderFill: cBase,
      stipeColor: cMid,
      rimShadow: null,
    };
    tiers.push(VARIANTS.map((v) => bakeSingleFrond(v, subStyle)));
  }

  // Render upper kelp canopy just below the water surface (z = 0.24 .. 0.11) through the biome's
  // water optics so fronds read as wet, slightly veiled, and genuinely submerged rather than dry above water.
  const tintHsl = ([h, s, l]: readonly [number, number, number], z: number) =>
    world.tintForDepth(shade(hslToRgb(h, s, l)), z);

  const surfConfigs: readonly {
    z: number;
    stops: readonly [[number, number, number], [number, number, number], [number, number, number]];
    bladder: readonly [number, number, number];
    foldAlpha: number;
  }[] = [
    {
      z: 0.24,
      stops: [
        [baseHue + 6, 44, 30],
        [baseHue + 9, 42, 35],
        [baseHue + 13, 38, 29],
      ],
      bladder: [baseHue + 2, 48, 38],
      foldAlpha: 0.08,
    },
    {
      z: 0.17,
      stops: [
        [baseHue - 1, 50, 38],
        [baseHue + 2, 48, 44],
        [baseHue + 6, 44, 38],
      ],
      bladder: [baseHue - 3, 52, 46],
      foldAlpha: 0.1,
    },
    {
      z: 0.11,
      stops: [
        [baseHue - 4, 54, 46],
        [baseHue - 3, 52, 52],
        [baseHue - 1, 46, 56],
      ],
      bladder: [baseHue - 5, 56, 51],
      foldAlpha: 0.12,
    },
  ];

  for (const cfg of surfConfigs) {
    const surfStyle: FrondStyle = {
      surface: true,
      gradStops: [
        tintHsl(cfg.stops[0], cfg.z + 0.03),
        tintHsl(cfg.stops[1], cfg.z),
        tintHsl(cfg.stops[2], Math.max(0.08, cfg.z - 0.02)),
      ],
      foldLight: `rgba(220, 248, 215, ${cfg.foldAlpha * (0.35 + 0.65 * day)})`,
      bladderFill: tintHsl(cfg.bladder, cfg.z),
      stipeColor: stipeCol,
      rimShadow: rimCol,
    };
    tiers.push(VARIANTS.map((v) => bakeSingleFrond(v, surfStyle)));
  }

  return { tiers };
}

// Resolves prevailing local flow unit vector & strength (0 = calm, ~0.35 = coastal swell, 1 = strong stream).
function prevailingFlow(
  world: WaterWorld,
  x: number,
  y: number,
  t: number,
): { dx: number; dy: number; strength: number; swellPhase: number; swell: boolean } {
  const surf = world.surface(x, y, t);
  if (world.flowMeta.strength > 0.05) {
    const v = world.velocity(x, y, 0.15, t);
    const mag = Math.hypot(v.vx, v.vy);
    const str = Math.min(1, 0.5 + 0.5 * world.flowMeta.strength);
    if (mag > 1) {
      const fx = world.flowMeta.downstream.x * 0.45 + (v.vx / mag) * 0.55;
      const fy = world.flowMeta.downstream.y * 0.45 + (v.vy / mag) * 0.55;
      const len = Math.hypot(fx, fy) || 1;
      return { dx: fx / len, dy: fy / len, strength: str, swellPhase: surf.phase, swell: false };
    }
    return { dx: world.flowMeta.downstream.x, dy: world.flowMeta.downstream.y, strength: str, swellPhase: surf.phase, swell: false };
  }

  const sLen = Math.hypot(surf.dir.x, surf.dir.y);
  if (sLen > 1e-4) {
    return { dx: surf.dir.x / sLen, dy: surf.dir.y / sLen, strength: 0.36, swellPhase: surf.phase, swell: true };
  }

  const v = world.velocity(x, y, 0.15, t);
  const vLen = Math.hypot(v.vx, v.vy);
  if (vLen > 1) {
    return { dx: v.vx / vLen, dy: v.vy / vLen, strength: Math.min(0.85, vLen / 45), swellPhase: 0, swell: false };
  }
  return { dx: 1, dy: 0, strength: 0.08, swellPhase: 0, swell: false };
}

function appendSmoothStipe(path: Path2D, nodes: KelpNode[], from: number, to: number) {
  const start = Math.max(0, from);
  const end = Math.min(nodes.length - 1, to);
  if (end <= start) return;
  path.moveTo(nodes[start].x, nodes[start].y);
  if (end === start + 1) {
    path.lineTo(nodes[end].x, nodes[end].y);
    return;
  }
  for (let i = start + 1; i < end; i++) {
    const mx = (nodes[i].x + nodes[i + 1].x) * 0.5;
    const my = (nodes[i].y + nodes[i + 1].y) * 0.5;
    path.quadraticCurveTo(nodes[i].x, nodes[i].y, mx, my);
  }
  path.lineTo(nodes[end].x, nodes[end].y);
}

function blitFrond(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  sprite: HTMLCanvasElement,
  x: number,
  y: number,
  angle: number,
  len: number,
  width: number,
) {
  const sx = len / REF_BLADE_LEN;
  const sy = width / REF_BLADE_W;
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  ctx.setTransform(
    dpr * ca * sx,
    dpr * sa * sx,
    -dpr * sa * sy,
    dpr * ca * sy,
    dpr * x,
    dpr * y,
  );
  ctx.drawImage(sprite, -ANCHOR_X, -ANCHOR_Y);
}

export function kelpForest(opts: KelpForestOptions = {}): FloraSpec {
  const anchorOn = opts.anchorOn ?? 'outcrop';
  const stalksRange = opts.stalksPerCluster ?? [7, 11];
  const density = opts.density ?? 1;
  const stalkLength = Math.max(0.35, Math.min(3, opts.stalkLength ?? 1));
  const rawReach = opts.reach ?? [230, 395];
  const reachRange: readonly [number, number] = [rawReach[0] * stalkLength, rawReach[1] * stalkLength];
  const submergedRatio = Math.max(0, Math.min(0.7, opts.submergedRatio ?? 0.34));
  const baseHue = opts.hue ?? 46;
  const tension = clamp01(opts.tension ?? 0.25);

  return {
    kind: 'kelp-forest',
    create(ctx): FloraInstance {
      let strands: KelpStrand[] = [];
      let habitats: Habitat[] = [];
      let builtFor = '';

      let cachedSprites: FrondSpriteSet | null = null;
      let cachedDayBucket = -1;
      let cachedOptics: WaterOptics | null = null;

      // Quarter-res offscreen buffer for true-shape seafloor shadows (~0.25 MB, ~0.15 ms/tick).
      let shadowCanvas: HTMLCanvasElement | null = null;
      let shadowCtx: CanvasRenderingContext2D | null = null;

      const ensureShadowCanvas = (w: number, h: number) => {
        if (typeof document === 'undefined') return null;
        if (!shadowCanvas) {
          shadowCanvas = document.createElement('canvas');
          shadowCtx = shadowCanvas.getContext('2d');
        }
        const sw = Math.max(1, Math.ceil(w * SHADOW_SCALE));
        const sh = Math.max(1, Math.ceil(h * SHADOW_SCALE));
        if (shadowCanvas.width !== sw || shadowCanvas.height !== sh) {
          shadowCanvas.width = sw;
          shadowCanvas.height = sh;
        }
        return shadowCtx ? { canvas: shadowCanvas, ctx: shadowCtx, sw, sh } : null;
      };

      const getSprites = (day: number, world: WaterWorld): FrondSpriteSet | null => {
        const dayBucket = Math.round(day * 16);
        if (cachedSprites && cachedDayBucket === dayBucket && cachedOptics === world.optics) {
          return cachedSprites;
        }
        cachedDayBucket = dayBucket;
        cachedOptics = world.optics;
        cachedSprites = buildSpriteSet(baseHue, dayBucket / 16, world);
        return cachedSprites;
      };

      const buildStrand = (
        hx: number,
        hy: number,
        surface: boolean,
        floatReach: number,
        initFlow: { dx: number; dy: number; strength: number },
        bedDriftAngle: number,
        radialHint: number,
        bedPhase: number,
      ): KelpStrand => {
        // Airier +25% frond spacing (~48px/node) stretches stalks 25% longer with the same frond budget!
        const nodeCount = surface
          ? Math.max(7, Math.min(15, Math.round(5.5 + floatReach / 48)))
          : Math.max(5, Math.min(8, Math.round(5 + stalkLength)));
        const surfaceIdx = surface ? 3 : nodeCount + 1;

        const flowAng = Math.atan2(initFlow.dy, initFlow.dx);
        // Upright submerged column rises almost vertically with gentle 3D lean.
        const columnAngle = lerpAngle(radialHint + rand(-0.45, 0.45), flowAng, initFlow.strength * (0.2 + 0.45 * tension));
        // Tighter braided raft corridor (~±20°) so strands weave closely into a lush cohesive kelp mat.
        const raftSpread = 0.36 * (1 - 0.5 * tension);
        const raftOffset = rand(-raftSpread, raftSpread);
        const strandAxis = lerpAngle(
          bedDriftAngle + raftOffset,
          flowAng + raftOffset * 0.45,
          Math.min(0.92, initFlow.strength * (0.38 + 0.58 * tension) + tension * 0.35),
        );

        // Sinuous lazy S-curves so tightly clustered ribbons weave over and under each other organically.
        const curlScale = 1.0 - 0.62 * tension;
        const bow = rand(-0.82, 0.82) * curlScale;
        const sCurve = rand(-0.78, 0.78) * curlScale;

        // Blend per-strand wave phase with the bed's shared phase so clustered strands surge together naturally.
        const phase = bedPhase + rand(-1.05, 1.05);
        const driftPhase = bedPhase * 0.7 + rand(-0.9, 0.9);
        const driftSpeed = rand(0.3, 0.48);
        const waveSpeed = rand(0.78, 1.15);
        const waveFreq = rand(2.6, 3.8);
        const waveAmp = surface ? rand(20, 32) * (1.08 - 0.4 * tension) : rand(9, 16);

        const riseCount = surface ? surfaceIdx : nodeCount;
        const floatCount = surface ? nodeCount - surfaceIdx : 0;
        const riseScale = 0.75 + 0.25 * stalkLength;
        const uprightSpan = surface
          ? rand(28, 48) * riseScale * (0.78 + 0.55 * tension + 0.42 * initFlow.strength)
          : rand(35, 65) * riseScale;
        const riseSeg = uprightSpan / Math.max(1, riseCount);
        const floatSeg = floatCount > 0 ? floatReach / floatCount : 0;

        const rTone = Math.random();
        const toneBucket = (rTone < 0.38 ? 0 : rTone < 0.76 ? 1 : 2) as 0 | 1 | 2;

        const maxSubZ = rand(0.24, 0.46);
        const nodes: KelpNode[] = [];
        const baseStretch = 0.76 + 0.16 * tension;

        let cx = hx;
        let cy = hy;
        let prevSide: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
        for (let i = 0; i <= nodeCount; i++) {
          const frac = i / nodeCount;
          let z: number;
          let segLen: number;
          let segAng = columnAngle;

          if (!surface) {
            const tRise = Math.pow(frac, 0.85);
            z = 0.96 - (0.96 - maxSubZ) * tRise;
            segLen = riseSeg * rand(0.88, 1.12);
            segAng = lerpAngle(columnAngle + bow * 0.25 * frac, flowAng, initFlow.strength * (0.18 + 0.45 * tension) * frac);
          } else if (i < surfaceIdx) {
            const tRise = i / surfaceIdx;
            z = 0.96 - 0.86 * Math.pow(tRise, 0.82);
            segLen = riseSeg * (0.8 + 0.4 * tRise);
            segAng = lerpAngle(columnAngle, strandAxis, tRise * 0.7);
          } else {
            const tFloat = (i - surfaceIdx) / Math.max(1, nodeCount - surfaceIdx);
            z = 0.08 * (1 - tFloat) + 0.02 * tFloat;
            segLen = floatSeg * (i >= nodeCount - 1 ? 0.82 : rand(0.88, 1.14));
            segAng = strandAxis + bow * tFloat * 0.85 + Math.sin(tFloat * Math.PI) * sCurve * 0.72;
          }

          if (i > 0) {
            const sx = Math.cos(segAng);
            const sy = Math.sin(segAng);
            const px = -sy;
            const py = sx;
            const wave = Math.sin(-frac * waveFreq + phase) * waveAmp * (0.2 + 0.8 * frac) * 0.28;
            cx += sx * segLen * baseStretch + px * wave;
            cy += sy * segLen * baseStretch + py * wave;
          }

          const apical = surface && i >= nodeCount - 1;
          // Break rigid left-right herringbone symmetry: 72% alternate, 28% flow on same side in loose kelp clusters.
          const side: 1 | -1 = Math.random() < 0.72 ? (prevSide === 1 ? -1 : 1) : prevSide;
          prevSide = side;

          // Sleek, flowing strap proportions: longer narrower blades draped loosely along the ribbon.
          let bladeLen: number;
          let bladeWidth: number;
          let bladeSweep: number;
          if (!surface) {
            bladeLen = (25 + 22 * Math.sin(Math.min(1, frac * 1.06) * Math.PI * 0.84)) * rand(0.84, 1.18);
            bladeWidth = bladeLen * rand(0.21, 0.26);
            bladeSweep = rand(0.45, 0.92);
          } else if (i < surfaceIdx) {
            const rFrac = i / surfaceIdx;
            bladeLen = (24 + 22 * rFrac) * rand(0.84, 1.18);
            bladeWidth = bladeLen * rand(0.21, 0.26);
            bladeSweep = rand(0.42, 0.82);
          } else if (apical) {
            bladeLen = rand(30, 42);
            bladeWidth = bladeLen * rand(0.18, 0.22);
            bladeSweep = rand(0.1, 0.24);
          } else {
            const fFrac = (i - surfaceIdx) / Math.max(1, nodeCount - surfaceIdx - 1);
            const swellBell = Math.sin(Math.min(1, 0.24 + fFrac * 0.74) * Math.PI);
            bladeLen = (42 + 24 * swellBell) * rand(0.78, 1.24);
            bladeWidth = bladeLen * rand(0.185, 0.235);
            // Relaxed fan near the surface crown, tightening into sleek streaming straps toward the trailing tip.
            bladeSweep = rand(0.16, 0.44) * (1.12 - fFrac * 0.45);
          }

          let surfaceTier: 0 | 1 | 2 = toneBucket;
          if (apical) {
            surfaceTier = 2;
          } else if (surface && i === surfaceIdx) {
            surfaceTier = Math.max(0, toneBucket - 1) as 0 | 1 | 2;
          } else if (surface && Math.random() < 0.28) {
            surfaceTier = Math.min(2, toneBucket + 1) as 0 | 1 | 2;
          } else if (surface && Math.random() < 0.2) {
            surfaceTier = Math.max(0, toneBucket - 1) as 0 | 1 | 2;
          }

          let bladeVariant: BladeVariant;
          if (apical) {
            bladeVariant = 4;
          } else if (Math.random() < 0.28) {
            bladeVariant = 3; // twisted edge-on ribbon
          } else if (Math.random() < 0.38) {
            bladeVariant = 1; // sinuous S-strap
          } else {
            bladeVariant = side > 0 ? 2 : 0;
          }

          nodes.push({
            x: cx,
            y: cy,
            z,
            vx: 0,
            vy: 0,
            segLen,
            bladeLen,
            bladeWidth,
            bladeSweep,
            bladeSide: side,
            bladeVariant,
            surfaceTier,
            bladePhase: rand(0, TAU),
            bladeFreq: rand(1.05, 1.85),
            doubleBlade: surface && i >= surfaceIdx && i < nodeCount - 1 && Math.random() < 0.28,
            apical,
          });
        }

        return {
          hx,
          hy,
          surface,
          surfaceIdx,
          columnAngle,
          raftOffset,
          bedDriftAngle,
          bow,
          sCurve,
          phase,
          driftPhase,
          driftSpeed,
          waveSpeed,
          waveFreq,
          waveAmp,
          toneBucket,
          nodes,
        };
      };

      const populate = (w: number, h: number, world: WaterWorld) => {
        strands = [];
        habitats = [];

        type BedSpec = { x: number; y: number; r: number; nStrands: number; lush: boolean };
        const anchors = world.habitats.filter((hb) => hb.kind === anchorOn);
        const beds: BedSpec[] = [];
        const pad = reachRange[1] * 0.45;
        const meanStalks = (stalksRange[0] + stalksRange[1]) * 0.5;

        if (anchors.length > 0) {
          const visible = anchors.filter((a) => a.x >= -pad && a.x <= w + pad && a.y >= -pad && a.y <= h + pad);
          if (visible.length <= 2) {
            // Small scenes (1-2 outcrops): keep every anchor populated, with tightly clustered strands.
            for (let i = 0; i < visible.length; i++) {
              const a = visible[i];
              const lush = i === 0 || a.r >= 75;
              const n = Math.max(6, Math.round(rand(stalksRange[0], stalksRange[1]) * (lush ? 1.15 : 0.9)));
              beds.push({ x: a.x, y: a.y, r: Math.max(48, a.r), nStrands: n, lush });
            }
          } else {
            // Concentrate the strand budget into 1-2 lush kelp groves anchored along the major
            // rocky reef ledges & pinnacles, leaving sandy surge channels open between groves.
            const totalBudget = Math.max(16, Math.min(72, Math.round(visible.length * meanStalks * 0.72 * density)));

            // Favor substantial bedrock ledges/pinnacles in shallow-to-mid reef zones inside the viewport.
            const anchorScore = (a: Habitat) => {
              const mx = Math.min(a.x, w - a.x) / Math.max(1, w * 0.5);
              const my = Math.min(a.y, h - a.y) / Math.max(1, h * 0.5);
              const interior = Math.max(0.12, Math.min(1, mx) * Math.min(1, my));
              const isMajor = a.tags?.includes('pinnacle') ? 1.3 : a.tags?.includes('ledge') ? 1.15 : 0.85;
              const d = world.depth(a.x, a.y);
              const depthPref = Math.max(0.35, 1.15 - d / 16);
              return interior * isMajor * depthPref * (0.65 + 0.35 * (a.r / 90)) * rand(0.8, 1.2);
            };
            const scored = visible
              .map((a, idx) => ({ a, idx, score: anchorScore(a) }))
              .sort((p, q) => q.score - p.score);

            const primary = scored[0].a;
            const chosen: { a: Habitat; weight: number; lush: boolean }[] = [{ a: primary, weight: 1.75, lush: true }];
            const used = new Set<Habitat>([primary]);

            // Chain 2-3 nearby connected ridge outcrops into one sprawling rocky-reef kelp grove.
            const groveRadius = Math.max(260, Math.min(w, h) * 0.36);
            const maxGroveAdds = visible.length >= 10 ? 3 : 2;
            for (let g = 0; g < maxGroveAdds; g++) {
              let bestNb: Habitat | null = null;
              let bestDist = Infinity;
              for (const cand of visible) {
                if (used.has(cand)) continue;
                // Measure distance to the closest already-selected rock in this grove so groves trace ledges.
                let minD = Infinity;
                for (const u of used) minD = Math.min(minD, Math.hypot(cand.x - u.x, cand.y - u.y));
                if (minD < bestDist) {
                  bestDist = minD;
                  bestNb = cand;
                }
              }
              if (!bestNb) break;
              if (bestDist <= groveRadius || g === 0) {
                chosen.push({ a: bestNb, weight: g === 0 ? 1.25 : 0.85, lush: g === 0 });
                used.add(bestNb);
              } else {
                break;
              }
            }

            // Across a sandy channel or second bommie, seed a cohesive secondary grove of 1-2 outcrops.
            if (visible.length >= 6) {
              const far = scored.find(
                (s) => !used.has(s.a) && Math.hypot(s.a.x - primary.x, s.a.y - primary.y) > groveRadius * 1.05,
              );
              if (far) {
                chosen.push({ a: far.a, weight: 1.1, lush: true });
                used.add(far.a);
                const farNb = visible
                  .filter((a) => !used.has(a))
                  .map((a) => ({ a, d: Math.hypot(a.x - far.a.x, a.y - far.a.y) }))
                  .sort((p, q) => p.d - q.d)[0];
                if (farNb && farNb.d <= groveRadius * 0.9) {
                  chosen.push({ a: farNb.a, weight: 0.75, lush: false });
                  used.add(farNb.a);
                }
              }
            }

            const weightSum = chosen.reduce((s, c) => s + c.weight, 0);
            for (const c of chosen) {
              const share = Math.round((totalBudget * c.weight) / weightSum);
              const n = Math.max(5, Math.min(20, share));
              beds.push({ x: c.a.x, y: c.a.y, r: Math.max(48, c.a.r), nStrands: n, lush: c.lush });
            }
          }
        } else {
          // Fallback without outcrop anchors (e.g., stream/pelagic): cluster 3-5 beds into 1-2 natural groves
          // rather than uniform grid-like spacing, leaving open water channels around them.
          const totalCount = Math.max(3, Math.round(((w * h) / (6.4 * ctx.cell * ctx.cell)) * density));
          const totalBudget = Math.max(18, Math.round(totalCount * meanStalks));
          const groveCenters = totalCount >= 5 ? 2 : 1;
          const seeds: { x: number; y: number }[] = [];
          for (let g = 0; g < groveCenters; g++) {
            seeds.push({
              x: rand(w * (g === 0 ? 0.2 : 0.58), w * (g === 0 ? 0.48 : 0.82)),
              y: rand(h * 0.22, h * 0.78),
            });
          }
          const rawSpots: { x: number; y: number; r: number; weight: number; lush: boolean }[] = [];
          for (let i = 0; i < totalCount; i++) {
            const seed = seeds[i % seeds.length];
            const isLeader = i < seeds.length;
            const r = isLeader ? rand(72, 105) : rand(54, 82);
            let px = seed.x;
            let py = seed.y;
            if (!isLeader) {
              for (let k = 0; k < 32; k++) {
                const ang = rand(0, TAU);
                const dist = rand(95, 210);
                const tx = Math.max(70, Math.min(w - 70, seed.x + Math.cos(ang) * dist));
                const ty = Math.max(70, Math.min(h - 70, seed.y + Math.sin(ang) * dist));
                if (rawSpots.every((s) => Math.hypot(s.x - tx, s.y - ty) > 0.78 * (s.r + r))) {
                  px = tx;
                  py = ty;
                  break;
                }
              }
            }
            rawSpots.push({ x: px, y: py, r, weight: isLeader ? 1.55 : 0.9, lush: isLeader });
          }
          const wSum = rawSpots.reduce((s, r) => s + r.weight, 0);
          for (const sp of rawSpots) {
            beds.push({
              x: sp.x,
              y: sp.y,
              r: sp.r,
              nStrands: Math.max(6, Math.min(22, Math.round((totalBudget * sp.weight) / wSum))),
              lush: sp.lush,
            });
          }
        }

        for (const bed of beds) {
          const flow = prevailingFlow(world, bed.x, bed.y, 0);
          const flowAng = Math.atan2(flow.dy, flow.dx);
          // Align each bed naturally with the local ocean swell/current (±10° subtle reef-eddy variation).
          const bedDriftAngle = flowAng + rand(-0.18, 0.18) * (1 - 0.65 * tension);
          const bedPhase = rand(0, TAU);
          const bx = Math.cos(bedDriftAngle);
          const by = Math.sin(bedDriftAngle);
          const cx = -by;
          const cy = bx;

          // Tight, cohesive holdfast knots anchored right over the rock so strands weave into a thick kelp mat.
          const tuftCount = bed.nStrands >= 13 ? 2 : 1;
          const tufts: { x: number; y: number; spread: number }[] = [];
          for (let tf = 0; tf < tuftCount; tf++) {
            const slot = tuftCount === 1 ? 0 : tf === 0 ? -1 : 1;
            const along = (tuftCount === 1 ? rand(-0.16, 0.16) : slot * 0.2 + rand(-0.1, 0.1)) * bed.r;
            const across = (tuftCount === 1 ? rand(-0.16, 0.16) : slot * 0.28 + rand(-0.12, 0.12)) * bed.r;
            tufts.push({
              x: bed.x + bx * along + cx * across,
              y: bed.y + by * along + cy * across,
              spread: bed.r * (bed.lush ? 0.22 : 0.17),
            });
          }

          const nStrands = bed.nStrands;
          const nSubmerged = Math.min(nStrands - 3, Math.max(1, Math.round(nStrands * submergedRatio)));
          const nSurf = nStrands - nSubmerged;

          let reachSum = 0;
          let surfCount = 0;

          for (let i = 0; i < nStrands; i++) {
            const tuft = tufts[i % tufts.length];
            const a = rand(0, TAU);
            // Bias slightly toward the knot core so the canopy is fullest in the center and feathers out softly.
            const dist = tuft.spread * Math.pow(Math.random(), 0.72);
            const hx = tuft.x + Math.cos(a) * dist;
            const hy = tuft.y + Math.sin(a) * dist;
            const surface = i >= nSubmerged;
            const sizeScale = (0.8 + 0.25 * Math.min(1.4, bed.r / 85)) * (bed.lush ? 1.08 : 0.9);
            // Natural canopy hierarchy: shorter crown fronds near the rock, dense mid ribbons, and long trailing leaders.
            let tierReachScale = 1;
            if (surface) {
              const sIdx = i - nSubmerged;
              const u = nSurf > 1 ? sIdx / (nSurf - 1) : 0.5;
              if (u < 0.3) tierReachScale = rand(0.46, 0.72);
              else if (u < 0.74) tierReachScale = rand(0.84, 1.14);
              else tierReachScale = rand(1.24, 1.56);
            }
            const floatReach = rand(reachRange[0], reachRange[1]) * sizeScale * tierReachScale;
            const radialHint = Math.atan2(hy - bed.y, hx - bed.x);
            const localFlow = prevailingFlow(world, hx, hy, 0);
            strands.push(buildStrand(hx, hy, surface, floatReach, localFlow, bedDriftAngle, radialHint, bedPhase));
            if (surface) {
              reachSum += floatReach;
              surfCount++;
            }
          }

          const meanReach = surfCount > 0 ? reachSum / surfCount : reachRange[0];
          const shift = meanReach * (0.2 + 0.2 * flow.strength);
          habitats.push({
            kind: 'canopy',
            x: bed.x + Math.cos(bedDriftAngle) * shift,
            y: bed.y + Math.sin(bedDriftAngle) * shift,
            r: Math.max(96, bed.r * 1.18 + meanReach * (bed.lush ? 0.34 : 0.26)),
            zRange: [0.04, 0.72],
            tags: ['kelp'],
          });
        }
      };

      const ensurePopulated = (w: number, h: number, world: WaterWorld) => {
        const key = `${Math.round(w)}x${Math.round(h)}:${world.habitats.length}`;
        if (builtFor === key && strands.length) return;
        builtFor = key;
        populate(w, h, world);
      };

      // Elastic spring tuned so kelp drifts sinuously without pulling segments rigid.
      const springK = 1.25 + 1.55 * tension;
      const damp = 0.86 - 0.04 * tension;
      const baseStretch = 0.76 + 0.16 * tension;

      return {
        kind: 'kelp-forest',
        getHabitats() {
          return habitats;
        },
        resize(w, h, world) {
          ensurePopulated(w, h, world);
        },
        step(dt, t, world) {
          ensurePopulated(world.width, world.height, world);
          const stepDt = Math.min(dt || 1 / 30, 0.05);
          const dists = world.disturbances;
          const isStream = world.flowMeta.strength > 0.25;

          for (const st of strands) {
            const nodes = st.nodes;
            const n = nodes.length;
            nodes[0].x = st.hx;
            nodes[0].y = st.hy;

            const midNode = nodes[Math.min(n - 1, st.surface ? st.surfaceIdx + 2 : n >> 1)];
            const strandFlow = prevailingFlow(world, midNode.x, midNode.y, t);
            const flowAng = Math.atan2(strandFlow.dy, strandFlow.dx);
            const curStr = strandFlow.strength;
            // Where a swell runs (the surf grid's) it leads: ripples run down the ribbons as each crest
            // passes, its push and stretch are doubled, and the stalks' own drift drops to a third. In
            // streams and still water they keep their own clocks.
            const swellGain = strandFlow.swell ? 2 : 1;
            const swellClock = strandFlow.swellPhase + 0.35 * st.phase;

            // Cohesive braided axis that opens gently on wave crests and relaxes in troughs.
            const swellSurge = Math.cos(strandFlow.swellPhase);
            const dynamicPull = Math.min(
              0.92,
              curStr * (0.3 + 0.6 * tension) + tension * 0.35 + Math.max(0, swellSurge) * 0.14 * swellGain,
            );
            const strandAxis = lerpAngle(st.bedDriftAngle + st.raftOffset, flowAng + st.raftOffset * 0.44, dynamicPull);

            // Subtle continuous buoyant sway so fronds drift organically between swell crests.
            const swayAmp = 7.5 * (1.12 - 0.42 * tension) * (strandFlow.swell ? 0.33 : 1);
            const baseSwayX =
              Math.sin(t * st.driftSpeed + st.driftPhase) * swayAmp +
              Math.sin(t * (st.driftSpeed * 1.85) + st.phase) * (swayAmp * 0.42);
            const baseSwayY =
              Math.cos(t * (st.driftSpeed * 0.83) + st.driftPhase * 1.3) * swayAmp +
              Math.cos(t * (st.driftSpeed * 1.6) + st.phase * 0.7) * (swayAmp * 0.42);

            for (let i = 1; i < n; i++) {
              const prev = nodes[i - 1];
              const cur = nodes[i];
              const frac = i / (n - 1);
              const depthFactor = 1 - 0.64 * cur.z;
              const isFloating = st.surface && i >= st.surfaceIdx;
              const surfFrac = isFloating ? (i - st.surfaceIdx) / Math.max(1, n - 1 - st.surfaceIdx) : 0;

              // Sample live local water velocity right at each floating node so passing WebGL wave crests
              // visibly ripple through the kelp bed, surging forward on crests and coiling gently in troughs!
              const localVel = isFloating
                ? world.velocity(cur.x, cur.y, cur.z, t)
                : world.velocity(midNode.x, midNode.y, cur.z, t);
              const vAlong = localVel.vx * strandFlow.dx + localVel.vy * strandFlow.dy;
              const surgeNorm = Math.max(-1, Math.min(1, vAlong / 14));

              let segAng: number;
              if (!st.surface) {
                segAng = lerpAngle(
                  st.columnAngle + st.bow * 0.25 * frac,
                  flowAng,
                  curStr * (0.18 + 0.45 * tension) * frac,
                );
              } else if (!isFloating) {
                const tRise = i / st.surfaceIdx;
                segAng = lerpAngle(st.columnAngle, strandAxis, tRise * 0.7);
              } else {
                // Lazy S-curve relaxes/coils deeper in wave troughs (surgeNorm < 0) and unfurls on wave crests!
                const curlFlex = 1.0 - 0.28 * swellGain * surgeNorm;
                const curvedAxis =
                  strandAxis + (st.bow * surfFrac * 0.85 + Math.sin(surfFrac * Math.PI) * st.sCurve * 0.72) * curlFlex;
                const tipPull = Math.min(0.88, (0.06 + 0.42 * surfFrac * surfFrac) * (curStr * 0.65 + tension * 0.55));
                segAng = lerpAngle(curvedAxis, flowAng + st.raftOffset * 0.38, tipPull);
              }

              const sx = Math.cos(segAng);
              const sy = Math.sin(segAng);
              const px = -sy;
              const py = sx;

              // Crest expands segment reach smoothly; trough lets the ribbon gather softly without snapping taut.
              const stretch = isFloating
                ? baseStretch + 0.14 * swellGain * surgeNorm * (0.35 + 0.65 * surfFrac)
                : 0.78 + 0.08 * swellGain * surgeNorm * depthFactor;

              // Travelling lateral S-wave down the ribbon: on the swell's clock where there is one (its
              // overtone at twice the swell's, so it stays smooth as the phase wraps), else the strand's own.
              const ripple = strandFlow.swell
                ? Math.sin(swellClock - frac * st.waveFreq) + 0.36 * Math.sin(2 * swellClock - frac * 6.2)
                : Math.sin(t * st.waveSpeed - frac * st.waveFreq + st.phase) +
                  0.36 * Math.sin(t * st.waveSpeed * 1.7 - frac * 6.2 + st.phase * 1.7);
              const latOffset = ripple * st.waveAmp * (0.22 + 0.78 * frac) * depthFactor;

              const ambientScale = (0.22 + 0.78 * frac) * (0.45 + 0.55 * depthFactor);
              const restX = prev.x + sx * cur.segLen * stretch + px * latOffset * 0.36 + baseSwayX * ambientScale * 0.34;
              const restY = prev.y + sy * cur.segLen * stretch + py * latOffset * 0.36 + baseSwayY * ambientScale * 0.34;

              // Moderate per-node hydrodynamic advection (capped well below segment length so S-curves stay sinuous!).
              const advectGain = isFloating
                ? (isStream ? 0.22 : 0.34 + 0.28 * surfFrac) * (0.85 + 0.3 * tension) * swellGain
                : 0.18 * depthFactor * swellGain;
              const targetX = restX + localVel.vx * advectGain;
              const targetY = restY + localVel.vy * advectGain;

              let fx = (targetX - cur.x) * springK;
              let fy = (targetY - cur.y) * springK;

              // Part floating fronds smoothly around cursor & creature wake disturbances.
              for (const d of dists) {
                const dx = cur.x - d.x;
                const dy = cur.y - d.y;
                const dist = Math.hypot(dx, dy);
                if (dist > 1 && dist < d.radius) {
                  const push = (1 - dist / d.radius) ** 1.45 * 260 * d.strength * (0.3 + 0.7 * depthFactor);
                  fx += (dx / dist) * push;
                  fy += (dy / dist) * push;
                }
              }

              cur.vx = (cur.vx + fx * stepDt) * damp;
              cur.vy = (cur.vy + fy * stepDt) * damp;
              cur.x += cur.vx * stepDt;
              cur.y += cur.vy * stepDt;

              // Inextensible stipe tether + soft anti-bunching guard.
              const dx = cur.x - prev.x;
              const dy = cur.y - prev.y;
              const len = Math.hypot(dx, dy);
              const maxLen = cur.segLen * 1.1;
              const minLen = cur.segLen * (isFloating ? 0.42 : 0.34);
              if (len > maxLen) {
                const k = maxLen / len;
                cur.x = prev.x + dx * k;
                cur.y = prev.y + dy * k;
              } else if (len < minLen) {
                const ux = len > 0.5 ? dx / len : sx;
                const uy = len > 0.5 ? dy / len : sy;
                cur.x = prev.x + ux * minLen;
                cur.y = prev.y + uy * minLen;
              }
            }
          }
        },
        draw(slots: RenderSlots, t: number, weight: number, day: number, world: WaterWorld) {
          if (weight < 0.003 || !strands.length) return;
          const sprites = getSprites(day, world);
          if (!sprites) return;

          const utx = slots.understory;
          const ctx2d = slots.canopy;
          const dpr = slots.dpr2d;
          utx.save();
          ctx2d.save();

          type BlitJob = { x: number; y: number; ang: number; len: number; w: number; variant: BladeVariant };

          // ── 1. CANOPY PASS FIRST (so we can project true-shape 1/4-res canopy shadows onto understory!) ──
          const surfJobs: [BlitJob[], BlitJob[], BlitJob[]] = [[], [], []];
          const allSurfStipes = new Path2D();

          for (const st of strands) {
            if (!st.surface) continue;
            const nodes = st.nodes;
            const n = nodes.length;
            const start = Math.max(1, st.surfaceIdx);

            appendSmoothStipe(allSurfStipes, nodes, start - 1, n - 1);

            const mid = nodes[Math.min(n - 1, start + 2)];
            const flow = prevailingFlow(world, mid.x, mid.y, t);
            const flowAng = Math.atan2(flow.dy, flow.dx);
            const drapeWeight = 0.28 + 0.36 * flow.strength + 0.22 * tension;

            for (let i = start; i < n; i++) {
              const prev = nodes[i - 1];
              const cur = nodes[i];
              const next = i + 1 < n ? nodes[i + 1] : null;
              const tx = next ? next.x - prev.x : cur.x - prev.x;
              const ty = next ? next.y - prev.y : cur.y - prev.y;
              const stipeAng = Math.atan2(ty, tx);
              // Blend frond orientation softly toward the local current/drift so blades drape & shingle naturally.
              const drapeAng = lerpAngle(stipeAng, flowAng, drapeWeight * 0.55);
              const side = cur.bladeSide;
              const flutter =
                Math.sin(t * cur.bladeFreq + cur.bladePhase) * 0.11 +
                Math.sin(t * (cur.bladeFreq * 0.51) + st.phase) * 0.05;

              const a1 = drapeAng + side * cur.bladeSweep + flutter;
              surfJobs[cur.surfaceTier].push({
                x: cur.x,
                y: cur.y,
                ang: a1,
                len: cur.bladeLen,
                w: cur.bladeWidth,
                variant: cur.bladeVariant,
              });

              if (cur.doubleBlade) {
                const bx = prev.x + (cur.x - prev.x) * 0.5;
                const by = prev.y + (cur.y - prev.y) * 0.5;
                const a2 = drapeAng - side * (cur.bladeSweep * 0.85) - flutter * 0.8;
                const v2: BladeVariant =
                  cur.bladeVariant === 0 ? 2 : cur.bladeVariant === 2 ? 0 : cur.bladeVariant === 3 ? 1 : 3;
                const t2 = Math.max(0, cur.surfaceTier - (i % 2)) as 0 | 1 | 2;
                surfJobs[t2].push({
                  x: bx,
                  y: by,
                  ang: a2,
                  len: cur.bladeLen * 0.88,
                  w: cur.bladeWidth * 0.88,
                  variant: v2,
                });
              }

              if (i === n - 1) {
                surfJobs[2].push({
                  x: cur.x,
                  y: cur.y,
                  ang: drapeAng + flutter * 0.6,
                  len: cur.bladeLen * 1.05,
                  w: cur.bladeWidth * 0.82,
                  variant: 4,
                });
              }
            }
          }

          // Render sub-surface stems BEHIND their fronds so overlapping kelp ribbons look natural.
          ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx2d.lineCap = 'round';
          ctx2d.lineJoin = 'round';
          ctx2d.globalAlpha = weight * 0.85;
          ctx2d.strokeStyle = world.tintForDepth(shade(hslToRgb(baseHue - 3, 44, 32)), 0.2);
          ctx2d.lineWidth = 2.0;
          ctx2d.stroke(allSurfStipes);

          // Blit upper kelp canopy blades right beneath the water surface (water-tinted, gently translucent).
          const surfAlphas = [0.84, 0.88, 0.91];
          for (let b = 0; b < 3; b++) {
            ctx2d.globalAlpha = weight * surfAlphas[b];
            const tierSprites = sprites.tiers[3 + b];
            for (const job of surfJobs[b]) {
              blitFrond(ctx2d, dpr, tierSprites[job.variant], job.x, job.y, job.ang, job.len, job.w);
            }
          }
          ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);

          // Reflect live WebGL caustic glints across the sub-surface upper kelp canopy!
          if (slots.glints && world.optics.floraCaustics !== false) {
            ctx2d.globalCompositeOperation = 'source-atop';
            ctx2d.globalAlpha = weight * (0.52 + 0.36 * day);
            ctx2d.drawImage(slots.glints, 0, 0, world.width, world.height);
            ctx2d.globalCompositeOperation = 'source-over';
          }

          // ── 2. UNDERSTORY PASS: submerged stems behind fronds -> caustics -> true-shape soft shadow ──
          const deepStipes = new Path2D();
          const midStipes = new Path2D();
          const highStipes = new Path2D();
          const subJobs: [BlitJob[], BlitJob[], BlitJob[]] = [[], [], []];

          for (const st of strands) {
            const nodes = st.nodes;
            const n = nodes.length;
            const subLimit = st.surface ? Math.min(n - 1, st.surfaceIdx) : n - 1;

            let deepEnd = 0;
            let midStart = -1;
            let midEnd = 0;
            let highStart = -1;
            let highEnd = 0;

            for (let i = 1; i <= subLimit; i++) {
              const prev = nodes[i - 1];
              const cur = nodes[i];
              const next = i + 1 <= subLimit ? nodes[i + 1] : null;
              const tx = next ? next.x - prev.x : cur.x - prev.x;
              const ty = next ? next.y - prev.y : cur.y - prev.y;
              const ang = Math.atan2(ty, tx);
              const side = cur.bladeSide;
              const flutter = Math.sin(t * cur.bladeFreq + cur.bladePhase) * 0.11;
              const spiralShift = i * 0.36 * side;
              const a1 = ang + side * cur.bladeSweep + spiralShift * 0.22 + flutter;

              let tier: 0 | 1 | 2;
              if (cur.z >= 0.62) {
                deepEnd = i;
                tier = 0;
              } else if (cur.z >= 0.34) {
                if (midStart < 0) midStart = i - 1;
                midEnd = i;
                tier = 1;
              } else {
                if (highStart < 0) highStart = i - 1;
                highEnd = i;
                tier = 2;
              }
              subJobs[tier].push({ x: cur.x, y: cur.y, ang: a1, len: cur.bladeLen, w: cur.bladeWidth, variant: cur.bladeVariant });
            }

            if (deepEnd > 0) appendSmoothStipe(deepStipes, nodes, 0, deepEnd);
            if (midStart >= 0 && midEnd > midStart) appendSmoothStipe(midStipes, nodes, midStart, midEnd);
            if (highStart >= 0 && highEnd > highStart) appendSmoothStipe(highStipes, nodes, highStart, highEnd);
          }

          utx.lineCap = 'round';
          utx.lineJoin = 'round';
          const subCols = [
            world.tintForDepth(SUBMERGED_DEEP_BASE, 0.8),
            world.tintForDepth(SUBMERGED_MID_BASE, 0.5),
            world.tintForDepth(SUBMERGED_HIGH_BASE, 0.24),
          ];
          const subAlphas = [0.72, 0.85, 0.92];
          const subStipePaths = [deepStipes, midStipes, highStipes];
          const subWidths = [2.4, 2.2, 2.0];

          for (let tier = 0; tier < 3; tier++) {
            utx.setTransform(dpr, 0, 0, dpr, 0, 0);
            utx.globalAlpha = weight * subAlphas[tier];
            utx.strokeStyle = subCols[tier];
            utx.lineWidth = subWidths[tier];
            utx.stroke(subStipePaths[tier]);

            const tierSprites = sprites.tiers[tier];
            for (const job of subJobs[tier]) {
              blitFrond(utx, dpr, tierSprites[job.variant], job.x, job.y, job.ang, job.len, job.w);
            }
          }
          utx.setTransform(dpr, 0, 0, dpr, 0, 0);

          // Single-pass WebGL caustic glints reflected across submerged kelp leaves & deep seagrass.
          if (slots.glints && world.optics.floraCaustics !== false) {
            utx.globalCompositeOperation = 'source-atop';
            utx.globalAlpha = weight * (0.24 + 0.24 * day);
            utx.drawImage(slots.glints, 0, 0, world.width, world.height);
          }

          // True-shape soft seafloor shadow projected from the live canopy canvas at 1/4 resolution (~0.15 ms!).
          const shBuf = ensureShadowCanvas(world.width, world.height);
          if (shBuf) {
            const { canvas: sc, ctx: stx, sw, sh } = shBuf;
            stx.globalCompositeOperation = 'source-over';
            stx.clearRect(0, 0, sw, sh);
            if ('filter' in stx) stx.filter = 'blur(1px)';
            stx.drawImage(ctx2d.canvas, 0, 0, sw, sh);
            if ('filter' in stx) stx.filter = 'none';
            stx.globalCompositeOperation = 'source-in';
            stx.fillStyle = 'rgb(4, 18, 16)';
            stx.fillRect(0, 0, sw, sh);
            stx.globalCompositeOperation = 'source-over';

            const off = world.shadowOffset(world.width * 0.5, world.height * 0.5, 0.08);
            utx.globalCompositeOperation = 'destination-over';
            utx.globalAlpha = weight * (0.14 + 0.12 * day);
            utx.drawImage(sc, off.x * 0.85, off.y * 0.85, world.width, world.height);
          }

          utx.globalCompositeOperation = 'source-over';
          utx.restore();
          ctx2d.restore();
          slots.markUsed('understory');
          slots.markUsed('canopy');
        },
      };
    },
  };
}
