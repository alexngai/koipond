// Giant kelp forest flora (Macrocystis): 3D-projected multi-strand kelp beds anchored to rocky
// outcrops (or organic clusters). Uses pre-baked flat-vector frond sprites (pedicel stem + pear
// pneumatocyst gas bladder with highlight + ruffled strap-like blade with corrugated sheen) so
// rich botanical detail renders via fast GPU drawImage blits instead of thousands of live Beziers.
// Upright submerged stalks and soft dappled bed shadows draw on `understory` beneath fish; loose
// multi-directional floating ribbons and crisp amber stipes draw on `canopy` above fish.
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
  bladeVariant: 0 | 1 | 2;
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
  toneBucket: 0 | 1 | 2; // 0 = dark wet umber-olive, 1 = warm golden-olive, 2 = sunlit straw-ochre
  nodes: KelpNode[];
}

interface KelpBed {
  x: number;
  y: number;
  r: number;
}

const SUBMERGED_DEEP_RGB: RGB = [70, 102, 52];
const SUBMERGED_MID_RGB: RGB = [104, 124, 48];
const SUBMERGED_HIGH_RGB: RGB = [132, 122, 42];

// Sprite atlas dimensions (2x internal resolution for razor-sharp rotated blitting).
const SPRITE_W = 152;
const SPRITE_H = 54;
const ANCHOR_X = 8;
const ANCHOR_Y = 27;
const REF_BLADE_LEN = 132;
const REF_BLADE_W = 22;

type FrondSpriteSet = {
  // 0..2 = submerged tiers (deep, mid, high); 3..5 = surface tiers (wet umber, warm olive, sunlit straw)
  tiers: HTMLCanvasElement[][];
};

// Pre-bakes a single crisp flat-vector Macrocystis frond sprite:
// pedicel cord -> pear-shaped pneumatocyst gas bladder (with highlight) -> undulating ruffled strap blade.
function bakeSingleFrond(
  variant: 0 | 1 | 2,
  surface: boolean,
  bladeFill: string,
  highlightFill: string,
  edgeStroke: string,
  bladderFill: string,
  bladderHighlight: string,
  stipeColor: string,
  rimShadow: string | null,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_W;
  canvas.height = SPRITE_H;
  const c = canvas.getContext('2d')!;

  const spineY = (u: number): number => {
    if (variant === 0) return -7.5 * u * u + 2.2 * Math.sin(u * Math.PI * 1.4);
    if (variant === 1) return 4.2 * Math.sin(u * Math.PI * 1.65) - 1.5 * u;
    return 7.5 * u * u - 2.2 * Math.sin(u * Math.PI * 1.4);
  };

  // Build ruffled strap-like Macrocystis blade path from x = 25..144.
  const buildBladePath = (ox = 0, oy = 0): Path2D => {
    const p = new Path2D();
    const startX = 25;
    const span = 119;
    const steps = 22;
    const topPts: [number, number][] = [];
    const botPts: [number, number][] = [];

    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = startX + u * span;
      const cy = ANCHOR_Y + spineY(u);
      // Broad strap silhouette: swells rapidly past the pneumatocyst, stays wide through the
      // mid-blade, then tapers cleanly to a slender trailing tip.
      const env = Math.pow(Math.sin(Math.pow(u, 0.72) * Math.PI), 0.75);
      const halfW = 1.4 + 11.2 * env;
      const edgeMask = Math.pow(Math.sin(u * Math.PI), 0.7);
      const ruffTop = (Math.sin(u * 29 + variant * 2.1) * 1.35 + Math.sin(u * 13 + variant) * 0.85) * edgeMask;
      const ruffBot = (Math.sin(u * 27 + variant * 1.7 + 1.5) * 1.35 + Math.sin(u * 11 + variant * 2) * 0.85) * edgeMask;
      topPts.push([x + ox, cy - halfW - ruffTop + oy]);
      botPts.push([x + ox, cy + halfW + ruffBot + oy]);
    }

    p.moveTo(startX - 1 + ox, ANCHOR_Y + oy);
    for (let i = 0; i <= steps; i++) p.lineTo(topPts[i][0], topPts[i][1]);
    p.lineTo(startX + span + 2 + ox, ANCHOR_Y + spineY(1) + oy);
    for (let i = steps; i >= 0; i--) p.lineTo(botPts[i][0], botPts[i][1]);
    p.closePath();
    return p;
  };

  // 1. Subtle baked wet underside shadow for floating surface fronds (zero runtime shadow pass!).
  if (rimShadow) {
    c.fillStyle = rimShadow;
    c.fill(buildBladePath(2.0, 3.0));
  }

  // 2. Main strap blade silhouette.
  const bladePath = buildBladePath(0, 0);
  c.fillStyle = bladeFill;
  c.fill(bladePath);

  // 3. Flat-vector longitudinal sheen & subtle diagonal corrugation bands (clipped to blade).
  c.save();
  c.clip(bladePath);
  c.strokeStyle = highlightFill;
  c.lineCap = 'round';
  // Upper translucent corrugated sheen ribbon.
  c.lineWidth = surface ? 3.2 : 2.2;
  c.beginPath();
  for (let i = 0; i <= 14; i++) {
    const u = 0.06 + (i / 14) * 0.78;
    const x = 25 + u * 119;
    const y = ANCHOR_Y + spineY(u) - 3.2 * Math.sin(u * Math.PI);
    if (i === 0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.stroke();

  // Subtle central midrib vein + delicate corrugated ripple ticks on surface blades.
  if (surface) {
    c.lineWidth = 1.2;
    c.beginPath();
    for (let i = 0; i <= 14; i++) {
      const u = 0.03 + (i / 14) * 0.76;
      const x = 25 + u * 119;
      const y = ANCHOR_Y + spineY(u);
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();

    c.lineWidth = 1.0;
    c.globalAlpha = 0.55;
    c.beginPath();
    for (let k = 1; k <= 8; k++) {
      const u = 0.1 + k * 0.095;
      const x = 25 + u * 119;
      const y = ANCHOR_Y + spineY(u);
      const h = 7.5 * Math.sin(u * Math.PI);
      c.moveTo(x - 3, y - h * 0.7);
      c.lineTo(x + 4, y + h * 0.65);
    }
    c.stroke();
  }
  c.restore();

  // Subtle dark wet edge definition so overlapping blades separate crisply.
  if (surface) {
    c.strokeStyle = edgeStroke;
    c.lineWidth = 1.1;
    c.stroke(bladePath);
  }

  // 4. Short pedicel stem from stipe anchor (ANCHOR_X, ANCHOR_Y) into the pneumatocyst.
  c.strokeStyle = stipeColor;
  c.lineWidth = 2.4;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(ANCHOR_X - 1, ANCHOR_Y);
  c.lineTo(14, ANCHOR_Y);
  c.stroke();

  // 5. Pear-shaped pneumatocyst (gas bladder) between pedicel and blade base.
  c.fillStyle = bladderFill;
  c.beginPath();
  c.moveTo(11, ANCHOR_Y);
  c.bezierCurveTo(14, ANCHOR_Y - 5.2, 23, ANCHOR_Y - 5.4, 26, ANCHOR_Y);
  c.bezierCurveTo(23, ANCHOR_Y + 5.4, 14, ANCHOR_Y + 5.2, 11, ANCHOR_Y);
  c.closePath();
  c.fill();

  if (surface) {
    c.strokeStyle = edgeStroke;
    c.lineWidth = 0.9;
    c.stroke();
    // Crisp specular highlight dot on the upper side of the gas bladder (key detail in sunlit kelp).
    c.fillStyle = bladderHighlight;
    c.beginPath();
    c.ellipse(18.5, ANCHOR_Y - 1.8, 3.1, 1.35, -0.15, 0, TAU);
    c.fill();
  }

  return canvas;
}

function buildSpriteSet(baseHue: number, day: number, world: WaterWorld): FrondSpriteSet | null {
  if (typeof document === 'undefined') return null;

  const nightHueShift = (1 - day) * 44;
  const satScale = 0.42 + 0.58 * day;
  const lightScale = 0.3 + 0.7 * day;

  const deepCol = world.tintForDepth(SUBMERGED_DEEP_RGB, 0.8);
  const midCol = world.tintForDepth(SUBMERGED_MID_RGB, 0.5);
  const highCol = world.tintForDepth(SUBMERGED_HIGH_RGB, 0.24);

  const subHigh = `rgba(210, 235, 210, ${0.09 * (0.4 + 0.6 * day)})`;
  const stipeCol = `hsl(${baseHue - 6 + nightHueShift} ${52 * satScale}% ${28 * lightScale}%)`;
  const bladderCol = `hsl(${baseHue - 8 + nightHueShift} ${74 * satScale}% ${52 * lightScale}%)`;
  const bladderSpec = `hsla(${baseHue - 12 + nightHueShift}, ${75 * satScale}%, ${84 * lightScale}%, ${0.45 + 0.45 * day})`;
  const rimCol = `rgba(8, 22, 16, ${0.18 + 0.14 * day})`;

  // 3 surface tones directly inspired by real Macrocystis canopy:
  // dark wet umber-bronze -> warm golden-olive -> sunlit pale straw-ochre.
  const surfSpecs: readonly [number, number, number][] = [
    [baseHue + 6, 40, 27],
    [baseHue + 1, 48, 37],
    [baseHue - 5, 52, 53],
  ];

  const tiers: HTMLCanvasElement[][] = [];

  // Tiers 0..2: submerged columns (deep, mid, high).
  for (const col of [deepCol, midCol, highCol]) {
    tiers.push(
      ([0, 1, 2] as const).map((v) =>
        bakeSingleFrond(v, false, col, subHigh, col, col, subHigh, col, null),
      ),
    );
  }

  // Tiers 3..5: floating surface canopy.
  for (const [h, s, l] of surfSpecs) {
    const hue = h + nightHueShift;
    const fill = `hsl(${hue} ${s * satScale}% ${l * lightScale}%)`;
    const hi = `hsla(${hue - 6}, ${(s + 10) * satScale}%, ${Math.min(82, l + 16) * lightScale}%, ${0.18 + 0.16 * day})`;
    const edge = `hsla(${hue + 4}, ${(s - 4) * satScale}%, ${Math.max(10, l - 12) * lightScale}%, 0.45)`;
    tiers.push(
      ([0, 1, 2] as const).map((v) =>
        bakeSingleFrond(v, true, fill, hi, edge, bladderCol, bladderSpec, stipeCol, rimCol),
      ),
    );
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
        // Leaner node counts (7-9 surface, 5-6 submerged) paired with bolder, longer Macrocystis fronds.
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
          // Bold, elongated Macrocystis strap-like frond dimensions (matching natural giant kelp).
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

          const bladeVariant = (Math.random() < 0.34 ? 1 : side > 0 ? 2 : 0) as 0 | 1 | 2;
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
            bladePhase: rand(0, TAU),
            bladeFreq: rand(1.05, 1.85),
            doubleBlade: surface && i >= surfaceIdx && i < nodeCount - 1 && Math.random() < 0.36,
            apical,
          });
        }

        // Weighted palette mix matching sunlit kelp beds: rich wet umber + warm olive + sunlit straw highlights.
        const rTone = Math.random();
        const toneBucket = (rTone < 0.38 ? 0 : rTone < 0.78 ? 1 : 2) as 0 | 1 | 2;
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

            // Continuous slow buoyant Lissajous sway.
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

          // ── 1. UNDERSTORY PASS: soft bed canopy shadows + submerged upright columns ──────
          // Soft dappled canopy shadow blobs per bed (~2 ellipses/bed instead of 800 blade Beziers).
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

          utx.globalAlpha = weight * (0.11 + 0.08 * day);
          utx.fillStyle = 'rgb(4, 18, 16)';
          utx.fill(shadowPath);

          // Submerged upright stipes (batched in 3 depth tiers) + fast sprite blits for submerged fronds.
          const deepStipes = new Path2D();
          const midStipes = new Path2D();
          const highStipes = new Path2D();

          type BlitJob = { x: number; y: number; ang: number; len: number; w: number; variant: 0 | 1 | 2 };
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
            world.tintForDepth(SUBMERGED_DEEP_RGB, 0.8),
            world.tintForDepth(SUBMERGED_MID_RGB, 0.5),
            world.tintForDepth(SUBMERGED_HIGH_RGB, 0.24),
          ];
          const subAlphas = [0.7, 0.84, 0.92];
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

          // ── 2. CANOPY PASS: layered pre-baked Macrocystis ribbons + crisp top amber stipes ──
          const surfJobs: [BlitJob[], BlitJob[], BlitJob[]] = [[], [], []];
          const allSurfStipes = new Path2D();

          for (const st of strands) {
            if (!st.surface) continue;
            const nodes = st.nodes;
            const n = nodes.length;
            const start = Math.max(1, st.surfaceIdx);
            const bucket = st.toneBucket;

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

              const targetBucket: 0 | 1 | 2 = cur.apical ? 2 : bucket;
              const a1 = ang + side * cur.bladeSweep + flutter;
              surfJobs[targetBucket].push({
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
                const v2 = (cur.bladeVariant === 0 ? 2 : cur.bladeVariant === 2 ? 0 : 1) as 0 | 1 | 2;
                surfJobs[bucket].push({
                  x: bx,
                  y: by,
                  ang: a2,
                  len: cur.bladeLen * 0.86,
                  w: cur.bladeWidth * 0.88,
                  variant: v2,
                });
              }

              // Graceful streaming apical tip frond.
              if (i === n - 1) {
                surfJobs[2].push({
                  x: cur.x,
                  y: cur.y,
                  ang: ang + flutter * 0.65,
                  len: cur.bladeLen * 1.05,
                  w: cur.bladeWidth * 0.84,
                  variant: 1,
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

          // Draw crisp golden-amber vine stipes ON TOP of the blades (matching real floating kelp!).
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
