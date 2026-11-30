// Giant kelp forest flora (Macrocystis): 3D-projected multi-strand kelp beds anchored to rocky
// outcrops (or organic clusters). Pre-bakes 5 botanical frond silhouette variants across 6 depth/
// light tiers with base-to-tip color gradients, two-tone midrib fold shading, backlit edge rims,
// radial honey-gold pneumatocyst bladders, and sunlit mottling—blitted at GPU speed via drawImage.
// Submerged columns catch live WebGL caustic glints in a single source-atop pass on `understory`
// above soft dappled bed shadows; floating ribbons and crisp amber stipes draw on `canopy`.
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

export interface KelpForestOptions {
  /** Habitat kind to anchor kelp beds onto (default 'outcrop'; falls back to organic clusters). */
  anchorOn?: HabitatKind;
  /** Independent stalk strands per bed [min, max] (default [7, 11]). */
  stalksPerCluster?: readonly [number, number];
  /** Bed density multiplier when no anchor habitats exist (default 1). */
  density?: number;
  /** Floating surface tail reach in stage px [min, max] (default [110, 195]). */
  reach?: readonly [number, number];
  /** Fraction of submerged-only upright juvenile strands per bed (0..0.7, default 0.36). */
  submergedRatio?: number;
  /** Base surface canopy hue in degrees (default 46, rich Pacific kelp amber-olive). */
  hue?: number;
  /**
   * Stalk & surface-current tension in [0, 1] (default 0.25).
   * Low values (0..0.35) create loose, coiled, multi-directional kelp beds drifting lazily;
   * high values (0.7..1.0) pull fronds taut and combed downstream with the current/swell.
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
  surfaceTier: 0 | 1 | 2; // per-node natural tone progression along the strand
  bladePhase: number;
  bladeFreq: number;
  doubleBlade: boolean;
  apical: boolean;
}

interface KelpStrand {
  bedIndex: number;
  hx: number;
  hy: number;
  surface: boolean;
  surfaceIdx: number;
  columnAngle: number;
  crownAngle: number;
  tipFan: number;
  bow: number;
  sCurve: number;
  phase: number;
  driftPhase: number;
  driftSpeed: number;
  waveSpeed: number;
  waveFreq: number;
  waveAmp: number;
  toneBucket: 0 | 1 | 2;
  nodes: KelpNode[];
}

interface KelpBed {
  x: number;
  y: number;
  r: number;
}

const SUBMERGED_DEEP_BASE: RGB = [86, 110, 52];
const SUBMERGED_DEEP_TIP: RGB = [58, 94, 54];
const SUBMERGED_MID_BASE: RGB = [124, 134, 48];
const SUBMERGED_MID_TIP: RGB = [84, 116, 48];
const SUBMERGED_HIGH_BASE: RGB = [154, 134, 44];
const SUBMERGED_HIGH_TIP: RGB = [108, 114, 42];

// Sprite atlas dimensions (2x internal resolution for crisp rotated blitting).
const SPRITE_W = 156;
const SPRITE_H = 56;
const ANCHOR_X = 8;
const ANCHOR_Y = 28;
const REF_BLADE_LEN = 136;
const REF_BLADE_W = 22;
const VARIANTS: readonly BladeVariant[] = [0, 1, 2, 3, 4];

type FrondSpriteSet = {
  // 0..2 = submerged tiers (deep, mid, high); 3..5 = surface tiers (wet umber, warm olive, sunlit straw)
  tiers: HTMLCanvasElement[][];
};

interface FrondStyle {
  surface: boolean;
  sunlit: boolean;
  day: number;
  gradStops: readonly [string, string, string]; // base -> mid -> tip
  foldLight: string;
  foldDark: string;
  sheen: string;
  rimGlow: string;
  edgeStroke: string;
  mottleColor: string | null;
  bladderCore: string;
  bladderBody: string;
  bladderRim: string;
  bladderSpec: string;
  stipeColor: string;
  rimShadow: string | null;
}

// Pre-bakes a single crisp flat-vector Macrocystis frond sprite with:
// - 5 botanical silhouettes: 0=up-sweep, 1=S-strap, 2=down-sweep, 3=twisted/folded ribbon, 4=slender/notched
// - 3-stop base-to-tip color gradient + two-tone midrib fold shading + backlit edge glow
// - subtle corrugated ticks & sunlit mottling (Tier 5)
// - radial honey-gold pear pneumatocyst + crisp specular highlight dot
function bakeSingleFrond(variant: BladeVariant, style: FrondStyle): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_W;
  canvas.height = SPRITE_H;
  const c = canvas.getContext('2d')!;

  const spineY = (u: number): number => {
    switch (variant) {
      case 0:
        return -8.0 * u * u + 2.4 * Math.sin(u * Math.PI * 1.35);
      case 1:
        return 4.6 * Math.sin(u * Math.PI * 1.65) - 1.6 * u;
      case 2:
        return 8.0 * u * u - 2.4 * Math.sin(u * Math.PI * 1.35);
      case 3:
        // Twisted ribbon bends slightly through the twist pinch around u ~ 0.56.
        return 3.8 * Math.sin(u * Math.PI * 1.8 - 0.35);
      case 4:
        return -3.4 * u * u + 1.8 * Math.sin(u * Math.PI * 1.2);
    }
  };

  const startX = 25;
  const span = 123;
  const steps = 24;

  const sampleOutline = (ox = 0, oy = 0) => {
    const topPts: [number, number][] = [];
    const botPts: [number, number][] = [];
    const midPts: [number, number][] = [];

    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = startX + u * span;
      const cy = ANCHOR_Y + spineY(u);

      // Broad Macrocystis strap profile, tailored per botanical variant.
      const env = Math.pow(Math.sin(Math.pow(u, 0.72) * Math.PI), 0.72);
      let halfW = 1.4 + 11.4 * env;
      if (variant === 3) {
        // Twisted ribbon: pinches edge-on near u = 0.56 then flares again toward the curling tip.
        const pinch = 1 - 0.68 * Math.exp(-((u - 0.56) * (u - 0.56)) / 0.018);
        halfW *= pinch;
      } else if (variant === 4) {
        // Sleeker young apical / tapered older frond.
        halfW = 1.1 + 8.6 * env;
      }

      const edgeMask = Math.pow(Math.sin(u * Math.PI), 0.68);
      const ruffScale = variant === 4 ? 0.68 : 1.0;
      const ruffTop =
        (Math.sin(u * 29 + variant * 2.1) * 1.35 + Math.sin(u * 13 + variant) * 0.85) * edgeMask * ruffScale;
      const ruffBot =
        (Math.sin(u * 27 + variant * 1.7 + 1.5) * 1.35 + Math.sin(u * 11 + variant * 2) * 0.85) * edgeMask * ruffScale;

      // Subtle weathered notch on variant 4 when rendered in darker wet tiers (non-sunlit).
      const notch =
        variant === 4 && !style.sunlit && u > 0.68 && u < 0.78
          ? -3.4 * Math.sin(((u - 0.68) / 0.1) * Math.PI)
          : 0;

      topPts.push([x + ox, cy - Math.max(0.8, halfW + ruffTop + notch) + oy]);
      botPts.push([x + ox, cy + Math.max(0.8, halfW + ruffBot) + oy]);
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

  // 1. Baked subtle wet underside drop shadow on floating surface fronds.
  if (style.rimShadow) {
    c.fillStyle = style.rimShadow;
    c.fill(buildBladePath(2.0, 3.0));
  }

  // 2. Main strap blade with smooth 3-stop base-to-tip linear gradient.
  const bladePath = buildBladePath(0, 0);
  const grad = c.createLinearGradient(startX, ANCHOR_Y, startX + span, ANCHOR_Y);
  grad.addColorStop(0, style.gradStops[0]);
  grad.addColorStop(0.5, style.gradStops[1]);
  grad.addColorStop(1, style.gradStops[2]);
  c.fillStyle = grad;
  c.fill(bladePath);

  // 3. Clipped internal complexity: two-tone fold shading, sheen, corrugation, mottling & backlit rim.
  c.save();
  c.clip(bladePath);
  const { topPts, botPts, midPts } = sampleOutline(0, 0);

  // Upper facet (catching overhead light) & lower facet (gentle shade) separated along spineY.
  const upperHalf = new Path2D();
  upperHalf.moveTo(startX - 2, ANCHOR_Y);
  for (let i = 0; i <= steps; i++) upperHalf.lineTo(topPts[i][0], topPts[i][1] - 2);
  for (let i = steps; i >= 0; i--) upperHalf.lineTo(midPts[i][0], midPts[i][1]);
  upperHalf.closePath();
  c.fillStyle = style.foldLight;
  c.fill(upperHalf);

  const lowerHalf = new Path2D();
  lowerHalf.moveTo(startX - 2, ANCHOR_Y);
  for (let i = 0; i <= steps; i++) lowerHalf.lineTo(midPts[i][0], midPts[i][1]);
  for (let i = steps; i >= 0; i--) lowerHalf.lineTo(botPts[i][0], botPts[i][1] + 2);
  lowerHalf.closePath();
  c.fillStyle = style.foldDark;
  c.fill(lowerHalf);

  // Subtle translucent backlit edge glow (inner stroke along the ruffled contour).
  c.strokeStyle = style.rimGlow;
  c.lineWidth = style.surface ? 2.4 : 1.8;
  c.stroke(bladePath);

  // Longitudinal sheen ribbon & crisp midrib vein.
  c.strokeStyle = style.sheen;
  c.lineCap = 'round';
  c.lineWidth = style.surface ? 2.8 : 2.0;
  c.beginPath();
  for (let i = 0; i <= 14; i++) {
    const u = 0.06 + (i / 14) * 0.78;
    const x = startX + u * span;
    const y = ANCHOR_Y + spineY(u) - 3.0 * Math.sin(u * Math.PI);
    if (i === 0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.stroke();

  if (style.surface) {
    // Crisp central midrib.
    c.lineWidth = 1.1;
    c.beginPath();
    for (let i = 0; i <= 14; i++) {
      const u = 0.03 + (i / 14) * 0.78;
      const x = startX + u * span;
      const y = ANCHOR_Y + spineY(u);
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();

    // Subtle corrugated leaf wrinkles across the strap.
    c.lineWidth = 0.95;
    c.globalAlpha = 0.48;
    c.beginPath();
    for (let k = 1; k <= 9; k++) {
      const u = 0.09 + k * 0.09;
      const x = startX + u * span;
      const y = ANCHOR_Y + spineY(u);
      const h = 7.4 * Math.sin(u * Math.PI);
      c.moveTo(x - 3, y - h * 0.72);
      c.lineTo(x + 4, y + h * 0.66);
    }
    c.stroke();

    // Sun-bleached pale mineral/bryozoan mottling on sunlit dry surface variants (as in reference photo).
    if (style.mottleColor && (variant === 0 || variant === 2 || variant === 3)) {
      c.globalAlpha = 0.36 * (0.35 + 0.65 * style.day);
      c.fillStyle = style.mottleColor;
      const patches: readonly [number, number, number, number][] = [
        [0.24, -2.2, 6.2, 2.4],
        [0.44, 1.8, 8.0, 2.8],
        [0.64, -1.4, 5.4, 2.0],
        [0.78, 0.8, 4.2, 1.6],
      ];
      for (const [pu, pyOff, rx, ry] of patches) {
        const px = startX + pu * span;
        const py = ANCHOR_Y + spineY(pu) + pyOff;
        c.beginPath();
        c.ellipse(px, py, rx, ry, (variant - 1) * 0.14, 0, TAU);
        c.fill();
      }
    }
  }
  c.restore();

  // Crisp subtle wet edge definition on surface blades.
  if (style.surface) {
    c.strokeStyle = style.edgeStroke;
    c.lineWidth = 1.05;
    c.stroke(bladePath);
  }

  // 4. Pedicel stem from stipe anchor into the pear gas bladder.
  c.strokeStyle = style.stipeColor;
  c.lineWidth = 2.4;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(ANCHOR_X - 1, ANCHOR_Y);
  c.lineTo(14, ANCHOR_Y);
  c.stroke();

  // 5. Pear-shaped pneumatocyst with radial honey-gold gradient & bright specular dot.
  const bPath = new Path2D();
  bPath.moveTo(11, ANCHOR_Y);
  bPath.bezierCurveTo(14, ANCHOR_Y - 5.3, 23, ANCHOR_Y - 5.5, 26, ANCHOR_Y);
  bPath.bezierCurveTo(23, ANCHOR_Y + 5.5, 14, ANCHOR_Y + 5.3, 11, ANCHOR_Y);
  bPath.closePath();

  const bGrad = c.createRadialGradient(18, ANCHOR_Y - 1.6, 1.0, 18.5, ANCHOR_Y + 0.5, 8.5);
  bGrad.addColorStop(0, style.bladderCore);
  bGrad.addColorStop(0.62, style.bladderBody);
  bGrad.addColorStop(1, style.bladderRim);
  c.fillStyle = bGrad;
  c.fill(bPath);

  if (style.surface) {
    c.strokeStyle = style.edgeStroke;
    c.lineWidth = 0.85;
    c.stroke(bPath);
    c.fillStyle = style.bladderSpec;
    c.beginPath();
    c.ellipse(18.2, ANCHOR_Y - 1.8, 3.0, 1.3, -0.15, 0, TAU);
    c.fill();
  }

  return canvas;
}

function buildSpriteSet(baseHue: number, day: number, world: WaterWorld): FrondSpriteSet | null {
  if (typeof document === 'undefined') return null;

  const nightHueShift = (1 - day) * 44;
  const satScale = 0.42 + 0.58 * day;
  const lightScale = 0.3 + 0.7 * day;

  const stipeCol = `hsl(${baseHue - 6 + nightHueShift} ${52 * satScale}% ${28 * lightScale}%)`;
  const rimCol = `rgba(8, 22, 16, ${0.18 + 0.14 * day})`;

  const tiers: HTMLCanvasElement[][] = [];

  // Tiers 0..2: submerged depth-tinted columns with warm-base -> cool-tip underwater gradients.
  const subSpecs: readonly [RGB, RGB, number][] = [
    [SUBMERGED_DEEP_BASE, SUBMERGED_DEEP_TIP, 0.8],
    [SUBMERGED_MID_BASE, SUBMERGED_MID_TIP, 0.5],
    [SUBMERGED_HIGH_BASE, SUBMERGED_HIGH_TIP, 0.24],
  ];
  for (const [baseRgb, tipRgb, z] of subSpecs) {
    const cBase = world.tintForDepth(baseRgb, Math.max(0.12, z - 0.08));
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
      sunlit: false,
      day,
      gradStops: [cBase, cMid, cTip],
      foldLight: `rgba(210, 245, 220, ${0.07 * (0.4 + 0.6 * day)})`,
      foldDark: 'rgba(4, 22, 24, 0.12)',
      sheen: `rgba(210, 240, 215, ${0.09 * (0.4 + 0.6 * day)})`,
      rimGlow: `rgba(170, 225, 200, ${0.08 * (0.4 + 0.6 * day)})`,
      edgeStroke: cTip,
      mottleColor: null,
      bladderCore: cBase,
      bladderBody: cMid,
      bladderRim: cTip,
      bladderSpec: 'rgba(210, 240, 215, 0.12)',
      stipeColor: cMid,
      rimShadow: null,
    };
    tiers.push(VARIANTS.map((v) => bakeSingleFrond(v, subStyle)));
  }

  // Tiers 3..5: floating surface canopy with rich base-to-tip gradients:
  // 3 = dark wet umber-bronze, 4 = warm golden-olive, 5 = sunlit pale straw-ochre (with mottling).
  const surfConfigs: readonly {
    sunlit: boolean;
    stops: readonly [[number, number, number], [number, number, number], [number, number, number]];
    edgeHsl: readonly [number, number, number];
    mottle: string | null;
  }[] = [
    {
      sunlit: false,
      stops: [
        [baseHue + 3, 44, 24],
        [baseHue + 6, 42, 30],
        [baseHue + 12, 36, 22],
      ],
      edgeHsl: [baseHue + 10, 36, 15],
      mottle: null,
    },
    {
      sunlit: false,
      stops: [
        [baseHue - 2, 52, 34],
        [baseHue + 1, 50, 41],
        [baseHue + 6, 44, 34],
      ],
      edgeHsl: [baseHue + 5, 42, 23],
      mottle: null,
    },
    {
      sunlit: true,
      stops: [
        [baseHue - 5, 56, 46],
        [baseHue - 4, 54, 57],
        [baseHue - 2, 46, 63],
      ],
      edgeHsl: [baseHue + 2, 44, 34],
      mottle: `hsl(${baseHue - 2 + nightHueShift} ${36 * satScale}% ${78 * lightScale}%)`,
    },
  ];

  const hslStr = ([h, s, l]: readonly [number, number, number]) =>
    `hsl(${h + nightHueShift} ${s * satScale}% ${l * lightScale}%)`;

  for (const cfg of surfConfigs) {
    const surfStyle: FrondStyle = {
      surface: true,
      sunlit: cfg.sunlit,
      day,
      gradStops: [hslStr(cfg.stops[0]), hslStr(cfg.stops[1]), hslStr(cfg.stops[2])],
      foldLight: `rgba(255, 246, 205, ${(cfg.sunlit ? 0.18 : 0.12) * (0.35 + 0.65 * day)})`,
      foldDark: `rgba(12, 24, 14, ${cfg.sunlit ? 0.11 : 0.16})`,
      sheen: `hsla(${baseHue - 6 + nightHueShift}, ${60 * satScale}%, ${70 * lightScale}%, ${0.18 + 0.16 * day})`,
      rimGlow: `hsla(${baseHue - 10 + nightHueShift}, ${72 * satScale}%, ${68 * lightScale}%, ${(cfg.sunlit ? 0.24 : 0.15) * (0.35 + 0.65 * day)})`,
      edgeStroke: `hsla(${cfg.edgeHsl[0] + nightHueShift}, ${cfg.edgeHsl[1] * satScale}%, ${cfg.edgeHsl[2] * lightScale}%, 0.46)`,
      mottleColor: cfg.mottle,
      bladderCore: hslStr([baseHue - 10, 82, 66]),
      bladderBody: hslStr([baseHue - 8, 76, 50]),
      bladderRim: hslStr([baseHue - 2, 60, 30]),
      bladderSpec: `hsla(${baseHue - 12 + nightHueShift}, ${75 * satScale}%, ${88 * lightScale}%, ${0.48 + 0.44 * day})`,
      stipeColor: stipeCol,
      rimShadow: rimCol,
    };
    tiers.push(VARIANTS.map((v) => bakeSingleFrond(v, surfStyle)));
  }

  return { tiers };
}

// Resolves prevailing local flow unit vector & strength (0 = calm, ~0.22 = coastal swell, 1 = strong stream).
function prevailingFlow(
  world: WaterWorld,
  x: number,
  y: number,
  t: number,
): { dx: number; dy: number; strength: number; swellPhase: number } {
  const surf = world.surface(x, y, t);
  if (world.flowMeta.strength > 0.05) {
    const v = world.velocity(x, y, 0.15, t);
    const mag = Math.hypot(v.vx, v.vy);
    const str = Math.min(1, 0.45 + 0.55 * world.flowMeta.strength);
    if (mag > 1) {
      const fx = world.flowMeta.downstream.x * 0.45 + (v.vx / mag) * 0.55;
      const fy = world.flowMeta.downstream.y * 0.45 + (v.vy / mag) * 0.55;
      const len = Math.hypot(fx, fy) || 1;
      return { dx: fx / len, dy: fy / len, strength: str, swellPhase: surf.phase };
    }
    return { dx: world.flowMeta.downstream.x, dy: world.flowMeta.downstream.y, strength: str, swellPhase: surf.phase };
  }

  const sLen = Math.hypot(surf.dir.x, surf.dir.y);
  if (sLen > 1e-4) {
    return { dx: surf.dir.x / sLen, dy: surf.dir.y / sLen, strength: 0.22, swellPhase: surf.phase };
  }

  const v = world.velocity(x, y, 0.15, t);
  const vLen = Math.hypot(v.vx, v.vy);
  if (vLen > 1) {
    return { dx: v.vx / vLen, dy: v.vy / vLen, strength: Math.min(0.85, vLen / 45), swellPhase: 0 };
  }
  return { dx: 1, dy: 0, strength: 0.06, swellPhase: 0 };
}

// Appends a smooth quadratic-midpoint curve through a slice of nodes [from..to] (inclusive).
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

// Fast rotated sprite blit with pre-multiplied DPR transform (zero save/restore overhead).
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
  const reachRange = opts.reach ?? [110, 195];
  const submergedRatio = Math.max(0, Math.min(0.7, opts.submergedRatio ?? 0.36));
  const baseHue = opts.hue ?? 46;
  const tension = clamp01(opts.tension ?? 0.25);

  return {
    kind: 'kelp-forest',
    create(ctx): FloraInstance {
      let strands: KelpStrand[] = [];
      let beds: KelpBed[] = [];
      let habitats: Habitat[] = [];
      let builtFor = '';

      let cachedSprites: FrondSpriteSet | null = null;
      let cachedDayBucket = -1;
      let cachedOptics: WaterOptics | null = null;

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
        bedIndex: number,
        hx: number,
        hy: number,
        surface: boolean,
        floatReach: number,
        initFlow: { dx: number; dy: number; strength: number },
        radialHint: number,
      ): KelpStrand => {
        const nodeCount = surface ? Math.round(rand(7, 9)) : Math.round(rand(5, 6));
        const surfaceIdx = surface ? 3 : nodeCount + 1;

        const flowAng = Math.atan2(initFlow.dy, initFlow.dx);
        const colPull = initFlow.strength * (0.1 + 0.55 * tension);
        const columnAngle = lerpAngle(radialHint + rand(-0.9, 0.9), flowAng, colPull);

        const freeCrown = radialHint + rand(-1.55, 1.55);
        const crownPull = Math.min(0.9, initFlow.strength * (0.12 + 0.78 * tension) + tension * tension * 0.42);
        const crownAngle = lerpAngle(freeCrown, flowAng + rand(-0.75, 0.75) * (1 - 0.65 * tension), crownPull);
        const tipFan = rand(-0.55, 0.55) * (1 - 0.55 * tension);

        const curlScale = 1.15 - 0.75 * tension;
        const bow = rand(-1.25, 1.25) * curlScale;
        const sCurve = rand(-0.85, 0.85) * curlScale;

        const phase = rand(0, TAU);
        const driftPhase = rand(0, TAU);
        const driftSpeed = rand(0.28, 0.54);
        const waveSpeed = rand(0.68, 1.16);
        const waveFreq = rand(2.6, 4.1);
        const waveAmp = surface ? rand(18, 32) * (1.12 - 0.42 * tension) : rand(8, 15);

        const riseCount = surface ? surfaceIdx : nodeCount;
        const floatCount = surface ? nodeCount - surfaceIdx : 0;
        const uprightSpan = surface
          ? rand(20, 40) * (0.75 + 0.65 * tension + 0.55 * initFlow.strength)
          : rand(24, 48);
        const riseSeg = uprightSpan / Math.max(1, riseCount);
        const floatSeg = floatCount > 0 ? floatReach / floatCount : 0;

        const rTone = Math.random();
        const toneBucket = (rTone < 0.36 ? 0 : rTone < 0.76 ? 1 : 2) as 0 | 1 | 2;

        const maxSubZ = rand(0.24, 0.46);
        const nodes: KelpNode[] = [];
        const baseStretch = 0.76 + 0.18 * tension;

        let cx = hx;
        let cy = hy;
        for (let i = 0; i <= nodeCount; i++) {
          const frac = i / nodeCount;
          let z: number;
          let segLen: number;
          let segAng = columnAngle;

          if (!surface) {
            const tRise = Math.pow(frac, 0.85);
            z = 0.96 - (0.96 - maxSubZ) * tRise;
            segLen = riseSeg * rand(0.88, 1.14);
            segAng = lerpAngle(columnAngle + bow * 0.35 * frac, flowAng, initFlow.strength * (0.12 + 0.45 * tension) * frac);
          } else if (i < surfaceIdx) {
            const tRise = i / surfaceIdx;
            z = 0.96 - 0.85 * Math.pow(tRise, 0.82);
            segLen = riseSeg * (0.78 + 0.44 * tRise);
            segAng = lerpAngle(columnAngle, crownAngle, tRise * 0.65);
          } else {
            const tFloat = (i - surfaceIdx) / Math.max(1, nodeCount - surfaceIdx);
            z = 0.08 * (1 - tFloat) + 0.02 * tFloat;
            segLen = floatSeg * (i >= nodeCount - 1 ? 0.82 : rand(0.92, 1.12));
            const naturalCurve = crownAngle + bow * tFloat + Math.sin(tFloat * Math.PI) * sCurve * 0.65;
            const endPull = Math.min(
              0.92,
              (0.04 + 0.56 * tFloat * tFloat) * (initFlow.strength * (0.45 + 1.15 * tension) + tension * tension * 0.45),
            );
            segAng = lerpAngle(naturalCurve, flowAng + tipFan, endPull);
          }

          if (i > 0) {
            const sx = Math.cos(segAng);
            const sy = Math.sin(segAng);
            const px = -sy;
            const py = sx;
            const wave = Math.sin(-frac * waveFreq + phase) * waveAmp * (0.18 + 0.82 * frac) * 0.25;
            cx += sx * segLen * baseStretch + px * wave;
            cy += sy * segLen * baseStretch + py * wave;
          }

          const apical = surface && i >= nodeCount - 1;
          const side: 1 | -1 = i % 2 === 0 ? 1 : -1;
          let bladeLen: number;
          let bladeWidth: number;
          let bladeSweep: number;
          if (!surface) {
            bladeLen = (24 + 22 * Math.sin(Math.min(1, frac * 1.06) * Math.PI * 0.84)) * rand(0.86, 1.16);
            bladeWidth = bladeLen * rand(0.24, 0.3);
            bladeSweep = rand(0.75, 1.35);
          } else if (i < surfaceIdx) {
            const rFrac = i / surfaceIdx;
            bladeLen = (22 + 22 * rFrac) * rand(0.85, 1.15);
            bladeWidth = bladeLen * rand(0.24, 0.3);
            bladeSweep = rand(0.72, 1.28);
          } else if (apical) {
            bladeLen = rand(30, 42);
            bladeWidth = bladeLen * rand(0.22, 0.27);
            bladeSweep = rand(0.22, 0.4);
          } else {
            const fFrac = (i - surfaceIdx) / Math.max(1, nodeCount - surfaceIdx - 1);
            const swellBell = Math.sin(Math.min(1, 0.28 + fFrac * 0.7) * Math.PI);
            bladeLen = (40 + 22 * swellBell) * rand(0.86, 1.18);
            bladeWidth = bladeLen * rand(0.23, 0.29);
            bladeSweep = rand(0.55, 0.92) * (1 - fFrac * (0.28 + 0.26 * tension));
          }

          // Within-strand tone progression: darker wet fronds where the stalk breaks the surface,
          // warm golden-olive along the mid-canopy, and occasional sunlit straw blades & bright apical tips.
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

          // Choose from all 5 botanical silhouettes (twisted ribbons, slender tips, weathered bases, broad straps).
          let bladeVariant: BladeVariant;
          if (apical) {
            bladeVariant = 4;
          } else if (surface && i === surfaceIdx && Math.random() < 0.45) {
            bladeVariant = 4; // weathered older proximal frond
          } else if (Math.random() < 0.24) {
            bladeVariant = 3; // twisted edge-on ribbon
          } else if (Math.random() < 0.36) {
            bladeVariant = 1; // sinuous S-strap
          } else {
            bladeVariant = side > 0 ? 2 : 0; // broad sweeping mature strap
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
            doubleBlade: surface && i >= surfaceIdx && i < nodeCount - 1 && Math.random() < 0.36,
            apical,
          });
        }

        return {
          bedIndex,
          hx,
          hy,
          surface,
          surfaceIdx,
          columnAngle,
          crownAngle,
          tipFan,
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
        beds = [];
        habitats = [];

        const anchors = world.habitats.filter((hb) => hb.kind === anchorOn);
        const rawBeds: { x: number; y: number; r: number; dense: boolean }[] = [];
        const pad = reachRange[1] * 0.5;

        if (anchors.length > 0) {
          for (let idx = 0; idx < anchors.length; idx++) {
            const a = anchors[idx];
            if (a.x < -pad || a.x > w + pad || a.y < -pad || a.y > h + pad) continue;
            const dense = idx % 2 === 0 || a.r >= 72;
            rawBeds.push({ x: a.x, y: a.y, r: Math.max(48, a.r), dense });
          }
        } else {
          const count = Math.max(4, Math.round(((w * h) / (5.8 * ctx.cell * ctx.cell)) * density));
          for (let i = 0; i < count; i++) {
            for (let k = 0; k < 40; k++) {
              const x = rand(70, Math.max(90, w - 70));
              const y = rand(70, Math.max(90, h - 70));
              const r = rand(65, 115);
              if (rawBeds.every((c) => Math.hypot(c.x - x, c.y - y) > 1.35 * (c.r + r))) {
                rawBeds.push({ x, y, r, dense: i % 2 === 0 });
                break;
              }
            }
          }
        }

        for (let bIdx = 0; bIdx < rawBeds.length; bIdx++) {
          const bed = rawBeds[bIdx];
          beds.push({ x: bed.x, y: bed.y, r: bed.r });

          const flow = prevailingFlow(world, bed.x, bed.y, 0);
          const flowAng = Math.atan2(flow.dy, flow.dx);

          const tuftCount = bed.dense ? Math.round(rand(3, 4)) : Math.round(rand(2, 3));
          const tufts: { x: number; y: number; spread: number }[] = [];
          const baseRot = rand(0, TAU);
          for (let tf = 0; tf < tuftCount; tf++) {
            const ang = baseRot + (tf / tuftCount) * TAU + rand(-0.45, 0.45);
            const dist = tf === 0 ? bed.r * rand(0.05, 0.25) : bed.r * rand(0.32, 0.7);
            tufts.push({
              x: bed.x + Math.cos(ang) * dist,
              y: bed.y + Math.sin(ang) * dist,
              spread: bed.r * (bed.dense ? 0.34 : 0.26),
            });
          }

          const densityScale = bed.dense ? rand(1.0, 1.2) : rand(0.65, 0.88);
          const nStrands = Math.max(4, Math.round(rand(stalksRange[0], stalksRange[1]) * densityScale));
          const nSubmerged = Math.min(nStrands - 2, Math.max(1, Math.round(nStrands * submergedRatio)));

          let reachSum = 0;
          let surfCount = 0;

          for (let i = 0; i < nStrands; i++) {
            const tuft = tufts[i % tufts.length];
            const a = rand(0, TAU);
            const dist = tuft.spread * Math.sqrt(Math.random());
            const hx = tuft.x + Math.cos(a) * dist;
            const hy = tuft.y + Math.sin(a) * dist;
            const surface = i >= nSubmerged;
            const sizeScale = (0.76 + 0.3 * Math.min(1.4, bed.r / 85)) * (bed.dense ? 1.05 : 0.88);
            const floatReach = rand(reachRange[0], reachRange[1]) * sizeScale;
            const radialHint = Math.atan2(hy - bed.y, hx - bed.x);
            const localFlow = prevailingFlow(world, hx, hy, 0);
            strands.push(buildStrand(bIdx, hx, hy, surface, floatReach, localFlow, radialHint));
            if (surface) {
              reachSum += floatReach;
              surfCount++;
            }
          }

          const meanReach = surfCount > 0 ? reachSum / surfCount : reachRange[0];
          const shift = meanReach * (0.04 + 0.28 * flow.strength * (0.4 + 0.8 * tension));
          habitats.push({
            kind: 'canopy',
            x: bed.x + Math.cos(flowAng) * shift,
            y: bed.y + Math.sin(flowAng) * shift,
            r: Math.max(92, bed.r * 1.2 + meanReach * 0.28),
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

      const springK = 1.4 + 1.8 * tension;
      const damp = 0.86 - 0.05 * tension;
      const baseStretch = 0.76 + 0.18 * tension;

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

          for (const st of strands) {
            const nodes = st.nodes;
            const n = nodes.length;
            nodes[0].x = st.hx;
            nodes[0].y = st.hy;

            const midNode = nodes[Math.min(n - 1, st.surface ? st.surfaceIdx + 1 : n >> 1)];
            const strandFlow = prevailingFlow(world, midNode.x, midNode.y, t);
            const flowAng = Math.atan2(strandFlow.dy, strandFlow.dx);
            const curStr = strandFlow.strength;
            const swellSurge = Math.cos(strandFlow.swellPhase);
            const crestBase = Math.max(0, swellSurge) * (0.04 + 0.14 * tension);
            const strandVel = world.velocity(midNode.x, midNode.y, 0.1, t);

            const swayAmp = 7.5 * (1.15 - 0.45 * tension);
            const baseSwayX =
              Math.sin(t * st.driftSpeed + st.driftPhase) * swayAmp +
              Math.sin(t * (st.driftSpeed * 1.9) + st.phase) * (swayAmp * 0.42);
            const baseSwayY =
              Math.cos(t * (st.driftSpeed * 0.83) + st.driftPhase * 1.3) * swayAmp +
              Math.cos(t * (st.driftSpeed * 1.65) + st.phase * 0.7) * (swayAmp * 0.42);

            for (let i = 1; i < n; i++) {
              const prev = nodes[i - 1];
              const cur = nodes[i];
              const frac = i / (n - 1);
              const depthFactor = 1 - 0.62 * cur.z;

              let segAng: number;
              let surfFrac = 0;
              const isFloating = st.surface && i >= st.surfaceIdx;

              if (!st.surface) {
                segAng = lerpAngle(
                  st.columnAngle + st.bow * 0.35 * frac,
                  flowAng,
                  curStr * (0.12 + 0.45 * tension) * frac,
                );
              } else if (!isFloating) {
                const tRise = i / st.surfaceIdx;
                segAng = lerpAngle(st.columnAngle, st.crownAngle, tRise * 0.65);
                segAng = lerpAngle(segAng, flowAng, curStr * (0.08 + 0.38 * tension) * tRise);
              } else {
                surfFrac = (i - st.surfaceIdx) / Math.max(1, n - 1 - st.surfaceIdx);
                const naturalCurve = st.crownAngle + st.bow * surfFrac + Math.sin(surfFrac * Math.PI) * st.sCurve * 0.65;
                const crestPull = crestBase * surfFrac;
                const endPull = Math.min(
                  0.94,
                  (0.04 + 0.56 * surfFrac * surfFrac) * (curStr * (0.45 + 1.15 * tension) + tension * tension * 0.45) +
                    crestPull,
                );
                segAng = lerpAngle(naturalCurve, flowAng + st.tipFan, endPull);
              }

              const sx = Math.cos(segAng);
              const sy = Math.sin(segAng);
              const px = -sy;
              const py = sx;

              const stretch = isFloating
                ? baseStretch + 0.09 * swellSurge * (0.3 + 0.7 * surfFrac)
                : 0.78 + 0.07 * swellSurge * depthFactor;

              const primaryWave = Math.sin(t * st.waveSpeed - frac * st.waveFreq + st.phase);
              const secondaryRipple = Math.sin(t * st.waveSpeed * 1.72 - frac * 6.4 + st.phase * 1.7) * 0.4;
              const latOffset = (primaryWave + secondaryRipple) * st.waveAmp * (0.2 + 0.8 * frac) * depthFactor;

              const ambientScale = (0.2 + 0.8 * frac) * (0.45 + 0.55 * depthFactor);
              const restX = prev.x + sx * cur.segLen * stretch + px * latOffset * 0.32 + baseSwayX * ambientScale * 0.4;
              const restY = prev.y + sy * cur.segLen * stretch + py * latOffset * 0.32 + baseSwayY * ambientScale * 0.4;

              const velDepthAtten = (1 - 0.55 * cur.z) / 0.945;
              const velWeight =
                (isFloating
                  ? (0.38 + 0.62 * surfFrac) * (0.45 + 0.55 * depthFactor) * (0.72 + 0.48 * tension)
                  : 0.32 * depthFactor) * velDepthAtten;
              const targetX = restX + strandVel.vx * velWeight;
              const targetY = restY + strandVel.vy * velWeight;

              let fx = (targetX - cur.x) * springK;
              let fy = (targetY - cur.y) * springK;

              for (const d of dists) {
                const dx = cur.x - d.x;
                const dy = cur.y - d.y;
                const dist = Math.hypot(dx, dy);
                if (dist > 1 && dist < d.radius) {
                  const push = (1 - dist / d.radius) ** 1.45 * 240 * d.strength * (0.32 + 0.68 * depthFactor);
                  fx += (dx / dist) * push;
                  fy += (dy / dist) * push;
                }
              }

              cur.vx = (cur.vx + fx * stepDt) * damp;
              cur.vy = (cur.vy + fy * stepDt) * damp;
              cur.x += cur.vx * stepDt;
              cur.y += cur.vy * stepDt;

              const dx = cur.x - prev.x;
              const dy = cur.y - prev.y;
              const len = Math.hypot(dx, dy);
              const maxLen = cur.segLen * 1.08;
              const minLen = cur.segLen * (isFloating ? 0.38 : 0.32);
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

          // ── 1. UNDERSTORY PASS: submerged upright columns -> caustic glints -> bed shadows ──
          const deepStipes = new Path2D();
          const midStipes = new Path2D();
          const highStipes = new Path2D();

          type BlitJob = { x: number; y: number; ang: number; len: number; w: number; variant: BladeVariant };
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
              const spiralShift = i * 0.42 * side;
              const a1 = ang + side * cur.bladeSweep + spiralShift * 0.25 + flutter;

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

          // Single-pass WebGL caustic glints reflected across submerged kelp leaves & seagrass!
          if (slots.glints) {
            utx.globalCompositeOperation = 'source-atop';
            utx.globalAlpha = weight * (0.42 + 0.34 * day);
            utx.drawImage(slots.glints, 0, 0, world.width, world.height);
          }

          // Soft dappled canopy shadow blobs drawn BEHIND submerged leaves (so shadows never catch caustics).
          const shadowPath = new Path2D();
          const bedCx = new Float32Array(beds.length);
          const bedCy = new Float32Array(beds.length);
          const bedN = new Uint16Array(beds.length);
          for (const st of strands) {
            if (!st.surface) continue;
            const mid = st.nodes[Math.min(st.nodes.length - 1, st.surfaceIdx + 2)];
            bedCx[st.bedIndex] += mid.x;
            bedCy[st.bedIndex] += mid.y;
            bedN[st.bedIndex]++;
          }
          for (let b = 0; b < beds.length; b++) {
            const bed = beds[b];
            const sh = world.shadowOffset(bed.x, bed.y, 0.14);
            const cx = bedN[b] > 0 ? bedCx[b] / bedN[b] : bed.x;
            const cy = bedN[b] > 0 ? bedCy[b] / bedN[b] : bed.y;
            const rx = bed.r * 1.15;
            const ry = bed.r * 0.92;
            const rot = Math.atan2(cy - bed.y, cx - bed.x);
            shadowPath.moveTo(cx + sh.x * 0.8 + rx, cy + sh.y * 0.8);
            shadowPath.ellipse(cx + sh.x * 0.8, cy + sh.y * 0.8, rx, ry, rot, 0, TAU);
            shadowPath.moveTo(bed.x + sh.x * 0.45 + bed.r * 0.85, bed.y + sh.y * 0.45);
            shadowPath.ellipse(bed.x + sh.x * 0.45, bed.y + sh.y * 0.45, bed.r * 0.85, bed.r * 0.72, rot + 0.5, 0, TAU);
          }
          utx.globalCompositeOperation = 'destination-over';
          utx.globalAlpha = weight * (0.11 + 0.08 * day);
          utx.fillStyle = 'rgb(4, 18, 16)';
          utx.fill(shadowPath);
          utx.globalCompositeOperation = 'source-over';

          // ── 2. CANOPY PASS: layered pre-baked Macrocystis ribbons + crisp top amber stipes ──
          const surfJobs: [BlitJob[], BlitJob[], BlitJob[]] = [[], [], []];
          const allSurfStipes = new Path2D();

          for (const st of strands) {
            if (!st.surface) continue;
            const nodes = st.nodes;
            const n = nodes.length;
            const start = Math.max(1, st.surfaceIdx);

            appendSmoothStipe(allSurfStipes, nodes, start - 1, n - 1);

            for (let i = start; i < n; i++) {
              const prev = nodes[i - 1];
              const cur = nodes[i];
              const next = i + 1 < n ? nodes[i + 1] : null;
              const tx = next ? next.x - prev.x : cur.x - prev.x;
              const ty = next ? next.y - prev.y : cur.y - prev.y;
              const ang = Math.atan2(ty, tx);
              const side = cur.bladeSide;
              const flutter =
                Math.sin(t * cur.bladeFreq + cur.bladePhase) * 0.12 +
                Math.sin(t * (cur.bladeFreq * 0.51) + st.phase) * 0.05;

              const a1 = ang + side * cur.bladeSweep + flutter;
              surfJobs[cur.surfaceTier].push({
                x: cur.x,
                y: cur.y,
                ang: a1,
                len: cur.bladeLen,
                w: cur.bladeWidth,
                variant: cur.bladeVariant,
              });

              if (cur.doubleBlade) {
                const bx = prev.x + (cur.x - prev.x) * 0.52;
                const by = prev.y + (cur.y - prev.y) * 0.52;
                const a2 = ang - side * (cur.bladeSweep * 0.88) - flutter * 0.85;
                const v2: BladeVariant =
                  cur.bladeVariant === 0 ? 2 : cur.bladeVariant === 2 ? 0 : cur.bladeVariant === 3 ? 1 : 3;
                const t2 = Math.max(0, cur.surfaceTier - (i % 2)) as 0 | 1 | 2;
                surfJobs[t2].push({
                  x: bx,
                  y: by,
                  ang: a2,
                  len: cur.bladeLen * 0.86,
                  w: cur.bladeWidth * 0.88,
                  variant: v2,
                });
              }

              if (i === n - 1) {
                surfJobs[2].push({
                  x: cur.x,
                  y: cur.y,
                  ang: ang + flutter * 0.65,
                  len: cur.bladeLen * 1.05,
                  w: cur.bladeWidth * 0.82,
                  variant: 4,
                });
              }
            }
          }

          // Blit surface blades deepest-wet -> warm-olive -> sunlit-straw.
          const surfAlphas = [0.92, 0.94, 0.96];
          for (let b = 0; b < 3; b++) {
            ctx2d.globalAlpha = weight * surfAlphas[b];
            const tierSprites = sprites.tiers[3 + b];
            for (const job of surfJobs[b]) {
              blitFrond(ctx2d, dpr, tierSprites[job.variant], job.x, job.y, job.ang, job.len, job.w);
            }
          }

          // Crisp golden-amber vine stipes ON TOP of the blades linking the pear gas bladders.
          ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
          const nightHueShift = (1 - day) * 44;
          const satScale = 0.42 + 0.58 * day;
          const lightScale = 0.3 + 0.7 * day;
          ctx2d.lineCap = 'round';
          ctx2d.lineJoin = 'round';

          ctx2d.globalAlpha = weight * 0.72;
          ctx2d.strokeStyle = `hsl(${baseHue + 4 + nightHueShift} ${36 * satScale}% ${16 * lightScale}%)`;
          ctx2d.lineWidth = 3.0;
          ctx2d.stroke(allSurfStipes);

          ctx2d.globalAlpha = weight * 0.95;
          ctx2d.strokeStyle = `hsl(${baseHue - 8 + nightHueShift} ${66 * satScale}% ${44 * lightScale}%)`;
          ctx2d.lineWidth = 1.7;
          ctx2d.stroke(allSurfStipes);

          utx.restore();
          ctx2d.restore();
          slots.markUsed('understory');
          slots.markUsed('canopy');
        },
      };
    },
  };
}
