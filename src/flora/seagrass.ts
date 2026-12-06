// Stylized eelgrass / seagrass meadow flora (Option C hybrid, ~25% screen coverage):
// crisp flat-vector multi-lobe shadowed base mats + seamless staggered directional eelgrass
// sheaf sprites stacked in 3 parallax depth shells + loose perimeter wisps. Uses travelling
// "monami" wave ripples, 3D foreshortening stretch, and wake parting at ~0.3 ms/tick.
import type { RGB, WaterOptics, WaterWorld } from '../engine/world.ts';
import type { RenderSlots } from '../biomes/types.ts';
import type { FloraInstance, FloraSpec } from './types.ts';

const rand = (a: number, b: number) => a + (b - a) * Math.random();
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const TAU = Math.PI * 2;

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

export interface SeagrassOptions {
  /** Density & coverage multiplier on eelgrass beds (default 1, ~25% seabed coverage). */
  density?: number;
  /** Blade sheaf length in stage px [min, max] (default [66, 102]). */
  length?: readonly [number, number];
  /** Base hue in degrees (default 138, rich coastal eelgrass emerald-olive). */
  hue?: number;
}

type TuftVariant = 0 | 1 | 2 | 3;

interface MeadowLobe {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rot: number;
  swirl: number;
}

interface Meadow {
  x: number;
  y: number;
  ox: number;
  oy: number;
  w: number;
  h: number;
  lobes: MeadowLobe[];
  flowAngle: number;
  flowDx: number;
  flowDy: number;
  meanLen: number;
  seed: number;
  cushionCanvas: HTMLCanvasElement | null;
}

interface Tuft {
  meadowIdx: number;
  x: number;
  y: number;
  shell: 0 | 1 | 2; // 0 = deep shadowed core, 1 = mid body, 2 = sunlit crown tips
  variant: TuftVariant;
  baseAngle: number;
  len: number;
  widthScale: number;
  projFlow: number; // projection along flow axis for travelling "monami" wave ripples
  phaseJitter: number;
  // Live animated displacement, bend, and top-down 3D foreshortening stretch
  dx: number;
  dy: number;
  bend: number;
  stretch: number;
}

interface PerimeterBlade {
  meadowIdx: number;
  x: number;
  y: number;
  len: number;
  baseAngle: number;
  projFlow: number;
  phase: number;
  tipX: number;
  tipY: number;
}

// Pre-baked stylized flat-vector eelgrass sheaf sprite (large staggered ribbons -> 25% coverage in ~95 blits!).
const TUFT_W = 196;
const TUFT_H = 114;
const TUFT_ANCHOR_X = 46;
const TUFT_ANCHOR_Y = 57;
const REF_TUFT_LEN = 124;
const TUFT_VARIANTS: readonly TuftVariant[] = [0, 1, 2, 3];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function prevailingDir(world: WaterWorld, x: number, y: number): number {
  if (world.flowMeta.strength > 0.05) {
    return Math.atan2(world.flowMeta.downstream.y, world.flowMeta.downstream.x);
  }
  const surf = world.surface(x, y, 0);
  if (Math.hypot(surf.dir.x, surf.dir.y) > 1e-4) {
    return Math.atan2(surf.dir.y, surf.dir.x);
  }
  const v = world.velocity(x, y, 0.8, 0);
  if (Math.hypot(v.vx, v.vy) > 0.5) {
    return Math.atan2(v.vy, v.vx);
  }
  return 0.35;
}

interface TuftPalette {
  root: string;
  mid: string;
  tip: string;
  highlight: string;
}

// Pre-bakes a seamless, stylized flat-vector cluster of 8-10 gracefully curved eelgrass ribbons.
// Generously staggered root positions + tapered bases eliminate visible stamp seams when overlapping!
function bakeTuftSprite(variant: TuftVariant, pal: TuftPalette, bladeCount: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TUFT_W;
  canvas.height = TUFT_H;
  const c = canvas.getContext('2d')!;
  const rng = mulberry32(3137 + variant * 7919 + bladeCount * 131);

  const curveSign = variant === 0 ? -1 : variant === 1 ? 1 : variant === 2 ? -0.55 : 0.6;

  for (let i = 0; i < bladeCount; i++) {
    const u = bladeCount > 1 ? i / (bladeCount - 1) - 0.5 : 0; // -0.5 .. 0.5
    // Wide X stagger (±26px) + Y stagger so adjacent sheaves interlock seamlessly without "bangs" lines!
    const bx = TUFT_ANCHOR_X + (rng() - 0.5) * 52;
    const by = TUFT_ANCHOR_Y + u * 54 + (rng() - 0.5) * 12;
    const edgeTaper = 1 - Math.abs(u) * 0.22;
    const len = (82 + rng() * 44) * edgeTaper;
    const fan = u * 0.28 + (rng() - 0.5) * 0.22;
    const bend = (curveSign * (0.22 + rng() * 0.24) + (rng() - 0.5) * 0.16) * len;
    const halfW = 2.7 + rng() * 1.45;
    const bright = rng() < 0.38;

    const ca = Math.cos(fan);
    const sa = Math.sin(fan);
    const px = -sa;
    const py = ca;

    const ex = bx + ca * len + px * bend * 0.48;
    const ey = by + sa * len + py * bend * 0.48;
    const cx = bx + ca * (len * 0.5) + px * bend * 0.15;
    const cy = by + sa * (len * 0.5) + py * bend * 0.15;

    const grad = c.createLinearGradient(bx, by, ex, ey);
    grad.addColorStop(0, pal.root);
    grad.addColorStop(0.5, pal.mid);
    grad.addColorStop(1, bright ? pal.highlight : pal.tip);

    // A strap of eelgrass: even width along the same curve (through the root, (cx, cy) and the tip),
    // pinched where it leaves the bed and narrowing smoothly over its top third into a round tip.
    c.fillStyle = grad;
    const k0x = 2 * cx - 0.5 * (bx + ex);
    const k0y = 2 * cy - 0.5 * (by + ey);
    const N = 12;
    const left: [number, number][] = [];
    const right: [number, number][] = [];
    let tipW = 0;
    for (let j = 0; j <= N; j++) {
      const s = j / N;
      const a = (1 - s) * (1 - s);
      const b2 = 2 * (1 - s) * s;
      const d = s * s;
      const qx = a * bx + b2 * k0x + d * ex;
      const qy = a * by + b2 * k0y + d * ey;
      let tx = 2 * (1 - s) * (k0x - bx) + 2 * s * (ex - k0x);
      let ty = 2 * (1 - s) * (k0y - by) + 2 * s * (ey - k0y);
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl;
      ty /= tl;
      const top = Math.max(0, (s - 0.62) / 0.38); // narrowing smoothly over the top third into the round tip
      const w = halfW * (0.55 + 0.45 * Math.min(1, s / 0.14)) * (1 - 0.45 * top * top * (3 - 2 * top));
      left.push([qx - ty * w, qy + tx * w]);
      right.push([qx + ty * w, qy - tx * w]);
      tipW = w;
    }
    const along = (pts: [number, number][]) => {
      for (let j = 1; j < pts.length - 1; j++) {
        c.quadraticCurveTo(pts[j][0], pts[j][1], (pts[j][0] + pts[j + 1][0]) / 2, (pts[j][1] + pts[j + 1][1]) / 2);
      }
      c.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    };
    const tipNormal = Math.atan2(left[N][1] - ey, left[N][0] - ex);
    c.beginPath();
    c.moveTo(bx - ca * 5, by - sa * 5);
    c.lineTo(left[0][0], left[0][1]);
    along(left);
    c.arc(ex, ey, tipW, tipNormal, tipNormal - Math.PI, true); // round tip
    along(right.reverse());
    c.closePath();
    c.fill();
  }

  return canvas;
}

// Seagrass is lit by the water above it: in the shallows lighter and less veiled, in deeper water darker and
// more so. Its colours are baked in DEPTH_BANDS steps, from deep (0) to shallow, each tuft or blade drawn
// with the step for the water depth (m) where it grows: SHALLOW_M and less the lightest, DEEP_M and more the darkest.
const DEPTH_BANDS = 5;
const SHALLOW_M = 2;
const DEEP_M = 13;
const depthBand = (d: number) =>
  Math.round(Math.min(1, Math.max(0, (DEEP_M - d) / (DEEP_M - SHALLOW_M))) * (DEPTH_BANDS - 1));
// A band's colour: lightness up to ±8 and depth veil (z) up to ∓0.12 round the shell's own.
const banded = (band: number, [h, s, l]: readonly [number, number, number], z: number) => {
  const shallow = band / (DEPTH_BANDS - 1) - 0.5;
  return [[h, s, l + 16 * shallow] as [number, number, number], Math.min(0.97, Math.max(0.3, z - 0.24 * shallow))] as const;
};

function buildTuftSprites(baseHue: number, world: WaterWorld): HTMLCanvasElement[][][] | null {
  if (typeof document === 'undefined') return null;

  // 3 depth shells: deep shadowed meadow floor (z=0.88) -> rich coastal emerald (z=0.74) -> sunlit sage-olive tips (z=0.58).
  const shellSpecs: readonly {
    z: number;
    root: [number, number, number];
    mid: [number, number, number];
    tip: [number, number, number];
    hi: [number, number, number];
    blades: number;
  }[] = [
    {
      z: 0.88,
      root: [baseHue + 12, 38, 12],
      mid: [baseHue + 4, 42, 20],
      tip: [baseHue - 4, 42, 28],
      hi: [baseHue - 12, 40, 34],
      blades: 10,
    },
    {
      z: 0.74,
      root: [baseHue + 8, 40, 18],
      mid: [baseHue - 4, 44, 30],
      tip: [baseHue - 16, 44, 41],
      hi: [baseHue - 26, 46, 49],
      blades: 9,
    },
    {
      z: 0.58,
      root: [baseHue + 4, 40, 25],
      mid: [baseHue - 10, 44, 38],
      tip: [baseHue - 24, 46, 51],
      hi: [baseHue - 34, 52, 59],
      blades: 8,
    },
  ];

  const tint = (band: number, hsl: readonly [number, number, number], z: number) => {
    const [c, zz] = banded(band, hsl, z);
    return world.tintForDepth(hslToRgb(...c), zz);
  };
  return Array.from({ length: DEPTH_BANDS }, (_, band) =>
    shellSpecs.map((sp) => {
      const pal: TuftPalette = {
        root: tint(band, sp.root, Math.min(0.96, sp.z + 0.06)),
        mid: tint(band, sp.mid, sp.z),
        tip: tint(band, sp.tip, Math.max(0.35, sp.z - 0.06)),
        highlight: tint(band, sp.hi, Math.max(0.3, sp.z - 0.1)),
      };
      return TUFT_VARIANTS.map((v) => bakeTuftSprite(v, pal, sp.blades));
    }),
  );
}

// Pre-bakes a tight, crisp shadowed root cushion shifted downstream right underneath the swaying blade bodies
// (zero blurry glowing halo outside the grass edge!).
function bakeMeadowCushion(m: Meadow, baseHue: number, world: WaterWorld): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(m.w));
  canvas.height = Math.max(1, Math.ceil(m.h));
  const c = canvas.getContext('2d')!;
  const rng = mulberry32(m.seed);

  // Shift cushion center downstream along flow so it sits squarely beneath the trailing blade bodies (not bald upstream!).
  const shiftX = m.flowDx * m.meanLen * 0.34;
  const shiftY = m.flowDy * m.meanLen * 0.34;

  const traceLobe = (lobe: MeadowLobe, dx: number, dy: number, scale: number) => {
    const lx = lobe.x - m.ox + dx;
    const ly = lobe.y - m.oy + dy;
    const steps = 22;
    const p1 = rng() * TAU;
    const p2 = rng() * TAU;
    const ca = Math.cos(lobe.rot);
    const sa = Math.sin(lobe.rot);
    c.beginPath();
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * TAU;
      const wobble = 1 + 0.13 * Math.sin(a * 3 + p1) + 0.07 * Math.cos(a * 5 + p2);
      const ex = Math.cos(a) * lobe.rx * scale * wobble;
      const ey = Math.sin(a) * lobe.ry * scale * wobble;
      const x = lx + ex * ca - ey * sa;
      const y = ly + ex * sa + ey * ca;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
  };

  // Compact shadowed grass-mat core tucked strictly inside the blade canopy (creates 3D dark depth between blades).
  const coreOuter = world.tintForDepth(hslToRgb(baseHue + 8, 40, 15), 0.88);
  const coreDeep = world.tintForDepth(hslToRgb(baseHue + 12, 42, 10), 0.92);

  c.save();
  if ('filter' in c) c.filter = 'blur(3px)';
  c.globalAlpha = 0.42;
  c.fillStyle = coreOuter;
  for (const lobe of m.lobes) {
    traceLobe(lobe, shiftX, shiftY, 0.84);
    c.fill();
  }
  c.globalAlpha = 0.56;
  c.fillStyle = coreDeep;
  for (const lobe of m.lobes) {
    traceLobe(lobe, shiftX * 0.85, shiftY * 0.85, 0.64);
    c.fill();
  }
  if ('filter' in c) c.filter = 'none';
  c.restore();

  return canvas;
}

function blitTuft(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  sprite: HTMLCanvasElement,
  x: number,
  y: number,
  angle: number,
  len: number,
  widthScale: number,
) {
  const sx = len / REF_TUFT_LEN;
  const sy = (len / REF_TUFT_LEN) * widthScale;
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  ctx.setTransform(dpr * ca * sx, dpr * sa * sx, -dpr * sa * sy, dpr * ca * sy, dpr * x, dpr * y);
  ctx.drawImage(sprite, -TUFT_ANCHOR_X, -TUFT_ANCHOR_Y);
}

export function seagrass(opts: SeagrassOptions = {}): FloraSpec {
  const density = opts.density ?? 1;
  const lenRange = opts.length ?? [66, 102];
  const baseHue = opts.hue ?? 138;

  return {
    kind: 'seagrass',
    create(_ctx): FloraInstance {
      let meadows: Meadow[] = [];
      let tufts: Tuft[] = [];
      let perimeterBlades: PerimeterBlade[] = [];
      let builtFor = '';

      let cachedSprites: HTMLCanvasElement[][][] | null = null;
      let cachedDayBucket = -1;
      let cachedOptics: WaterOptics | null = null;

      const ensureAssets = (day: number, world: WaterWorld) => {
        const dayBucket = Math.round(day * 10);
        if (cachedSprites && cachedDayBucket === dayBucket && cachedOptics === world.optics) {
          return cachedSprites;
        }
        cachedDayBucket = dayBucket;
        cachedOptics = world.optics;
        cachedSprites = buildTuftSprites(baseHue, world);
        for (const m of meadows) {
          m.cushionCanvas = bakeMeadowCushion(m, baseHue, world);
        }
        return cachedSprites;
      };

      const populate = (w: number, h: number, world: WaterWorld) => {
        meadows = [];
        tufts = [];
        perimeterBlades = [];
        cachedDayBucket = -1;

        const rocks = world.habitats.filter((hb) => hb.kind === 'outcrop' || hb.kind === 'shelter');
        // Target ~25% screen coverage via 2-3 expansive, organic multi-lobe eelgrass beds.
        const targetArea = w * h * 0.25 * Math.min(1.6, Math.max(0.35, density));
        const meadowCount = targetArea > 220000 ? 3 : 2;
        const perMeadowArea = targetArea / meadowCount;
        const meanLen = (lenRange[0] + lenRange[1]) * 0.5;

        for (let mIdx = 0; mIdx < meadowCount; mIdx++) {
          const lobeCount = mIdx === 0 ? 4 : Math.random() < 0.6 ? 3 : 2;
          const mainR = Math.max(60, Math.min(132, Math.sqrt(perMeadowArea / (Math.PI * lobeCount * 0.72))));

          let bestX = rand(mainR * 0.85, Math.max(mainR + 10, w - mainR * 0.85));
          let bestY = rand(mainR * 0.85, Math.max(mainR + 10, h - mainR * 0.85));
          let bestScore = -Infinity;

          for (let k = 0; k < 44; k++) {
            const tx = rand(mainR * 0.72, Math.max(mainR + 10, w - mainR * 0.72));
            const ty = rand(mainR * 0.72, Math.max(mainR + 10, h - mainR * 0.72));
            let minRockClear = 300;
            for (const r of rocks) {
              minRockClear = Math.min(minRockClear, Math.hypot(r.x - tx, r.y - ty) - (r.r + mainR * 0.78));
            }
            let minMeadowClear = 400;
            for (const o of meadows) {
              minMeadowClear = Math.min(minMeadowClear, Math.hypot(o.x - tx, o.y - ty) - mainR * 2.15);
            }
            // Prefer sunlit shallow-to-mid sandy flats & sheltered pockets flanking rocky reefs
            // (avoiding bare deep abyssal drop-offs and keeping clean clearance from rock holdfasts).
            const d = world.depth(tx, ty);
            const depthScore = d < 9 ? (1 - Math.abs(d - 4.2) / 7) * 55 : -40;
            const reefMarginBonus = rocks.length > 0 && minRockClear > 8 && minRockClear < 140 ? 28 : 0;
            const score = Math.min(minRockClear, 70) + Math.min(minMeadowClear, 95) + depthScore + reefMarginBonus;
            if (score > bestScore) {
              bestScore = score;
              bestX = tx;
              bestY = ty;
              if (minRockClear > 18 && minMeadowClear > 24 && d < 8) break;
            }
          }

          const flowAngle = prevailingDir(world, bestX, bestY);
          const flowDx = Math.cos(flowAngle);
          const flowDy = Math.sin(flowAngle);
          const lobes: MeadowLobe[] = [];
          const clusterAxis = flowAngle + rand(-1.2, 1.2);

          for (let l = 0; l < lobeCount; l++) {
            const offsetDist = l === 0 ? 0 : mainR * rand(0.58, 1.05);
            const offsetAng =
              l === 0
                ? 0
                : clusterAxis +
                  (l === 1
                    ? rand(-0.65, 0.65)
                    : l === 2
                      ? Math.PI + rand(-0.85, 0.85)
                      : rand(0, TAU));
            const scale = l === 0 ? 1 : l === lobeCount - 1 ? rand(0.5, 0.76) : rand(0.68, 0.9);
            const rx = mainR * scale * rand(0.88, 1.28);
            const ry = mainR * scale * rand(0.62, 0.98);
            lobes.push({
              x: bestX + Math.cos(offsetAng) * offsetDist,
              y: bestY + Math.sin(offsetAng) * offsetDist,
              rx,
              ry,
              rot: offsetAng + rand(-0.7, 0.7),
              swirl: rand(-0.55, 0.55),
            });
          }

          const pad = Math.ceil(meanLen * 0.55) + 24;
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          for (const lb of lobes) {
            const rMax = Math.max(lb.rx, lb.ry) * 1.12 + pad;
            minX = Math.min(minX, lb.x - rMax);
            minY = Math.min(minY, lb.y - rMax);
            maxX = Math.max(maxX, lb.x + rMax);
            maxY = Math.max(maxY, lb.y + rMax);
          }

          const meadow: Meadow = {
            x: bestX,
            y: bestY,
            ox: Math.floor(minX),
            oy: Math.floor(minY),
            w: Math.ceil(maxX - minX),
            h: Math.ceil(maxY - minY),
            lobes,
            flowAngle,
            flowDx,
            flowDy,
            meanLen,
            seed: Math.floor(Math.random() * 0xffffffff),
            cushionCanvas: null,
          };
          meadows.push(meadow);

          // Populate 3 parallax depth shells of large stylized flat-vector sheaves (~95-120 blits total!).
          for (const lb of lobes) {
            const ca = Math.cos(lb.rot);
            const sa = Math.sin(lb.rot);
            const areaScale = (lb.rx * lb.ry) / (100 * 82);
            const shellCounts: readonly [number, number, number] = [
              Math.max(4, Math.round(6.6 * areaScale)), // Shell 0: deep shadowed base
              Math.max(4, Math.round(7.4 * areaScale)), // Shell 1: mid lush body
              Math.max(3, Math.round(5.4 * areaScale)), // Shell 2: sunlit crown tips
            ];

            for (let sh = 0; sh < 3; sh++) {
              const count = shellCounts[sh];
              const radCap = sh === 0 ? 0.94 : sh === 1 ? 0.84 : 0.72;
              for (let i = 0; i < count; i++) {
                const a = i * 2.39996 + rand(-0.34, 0.34);
                const r = radCap * Math.sqrt((i + 0.5) / count) * rand(0.86, 1.06);
                const ex = Math.cos(a) * lb.rx * r;
                const ey = Math.sin(a) * lb.ry * r;
                const tx = lb.x + ex * ca - ey * sa;
                const ty = lb.y + ex * sa + ey * ca;

                const flankCurve = lb.swirl * Math.sin(a - flowAngle) * (0.35 + 0.65 * r);
                const baseAngle = flowAngle + flankCurve + rand(-0.24, 0.24);
                const lenScale = sh === 0 ? rand(0.86, 1.08) : sh === 1 ? rand(0.96, 1.18) : rand(1.02, 1.26);
                const len = rand(lenRange[0], lenRange[1]) * lenScale;

                tufts.push({
                  meadowIdx: mIdx,
                  x: tx,
                  y: ty,
                  shell: sh as 0 | 1 | 2,
                  variant: Math.floor(Math.random() * 4) as TuftVariant,
                  baseAngle,
                  len,
                  widthScale: rand(0.92, 1.2),
                  projFlow: tx * flowDx + ty * flowDy,
                  phaseJitter: rand(-0.45, 0.45),
                  dx: 0,
                  dy: 0,
                  bend: 0,
                  stretch: 1,
                });
              }
            }

            // Sparse longer stray eelgrass blades feathering naturally into the surrounding bare sand.
            const nPerim = Math.max(5, Math.round(7.5 * areaScale));
            for (let i = 0; i < nPerim; i++) {
              const a = rand(0, TAU);
              const r = rand(0.96, 1.36);
              const ex = Math.cos(a) * lb.rx * r;
              const ey = Math.sin(a) * lb.ry * r;
              const bx = lb.x + ex * ca - ey * sa + flowDx * meanLen * 0.2;
              const by = lb.y + ex * sa + ey * ca + flowDy * meanLen * 0.2;
              const len = rand(lenRange[0] * 0.55, lenRange[1] * 0.78);
              const ang = flowAngle + rand(-0.5, 0.5);
              perimeterBlades.push({
                meadowIdx: mIdx,
                x: bx,
                y: by,
                len,
                baseAngle: ang,
                projFlow: bx * flowDx + by * flowDy,
                phase: rand(0, TAU),
                tipX: bx + Math.cos(ang) * len * 0.72,
                tipY: by + Math.sin(ang) * len * 0.72,
              });
            }
          }
        }
      };

      const ensure = (w: number, h: number, world: WaterWorld) => {
        const key = `${Math.round(w)}x${Math.round(h)}:${world.habitats.length}`;
        if (builtFor === key && meadows.length) return;
        builtFor = key;
        populate(w, h, world);
      };

      return {
        kind: 'seagrass',
        resize(w, h, world) {
          ensure(w, h, world);
        },
        step(dt, t, world) {
          ensure(world.width, world.height, world);
          const ease = Math.min(1, (dt || 1 / 30) * 5.6);
          const dists = world.disturbances;
          const shellGain = [0.22, 0.65, 1.15] as const;

          // Where a swell runs (the surf grid's), each tuft and blade reads it where it stands: it surges
          // back and forth along the swell as each crest passes over it, so the waves visibly roll through
          // the meadow (its current, doubled, leading; the sway, on the swell's clock, lagging it as a
          // displacement does). In streams and still water the meadow keeps its own travelling "monami".
          const swellAt = (x: number, y: number) => {
            if (world.flowMeta.strength > 0.05) return null;
            const sf = world.surface(x, y, t);
            return Math.hypot(sf.dir.x, sf.dir.y) > 1e-4 ? sf : null;
          };
          const meadowVel = meadows.map((m) => world.velocity(m.x, m.y, 0.76, t));

          for (const tf of tufts) {
            const gain = shellGain[tf.shell];
            const sw = swellAt(tf.x, tf.y);
            const vel = sw ? world.velocity(tf.x, tf.y, 0.76, t) : meadowVel[tf.meadowIdx];
            const clock = sw ? sw.phase + tf.phaseJitter : t * 1.45 - tf.projFlow * 0.015 + tf.phaseJitter;
            const monami = Math.sin(clock);
            const harmonic = sw
              ? Math.sin(2 * clock + tf.phaseJitter * 1.5) * 0.34
              : Math.sin(t * 2.35 - tf.projFlow * 0.024 + tf.phaseJitter * 1.5) * 0.34;
            const wave = monami + harmonic;

            const ca = sw ? sw.dir.x : Math.cos(tf.baseAngle);
            const sa = sw ? sw.dir.y : Math.sin(tf.baseAngle);
            const perpX = -Math.sin(tf.baseAngle);
            const perpY = Math.cos(tf.baseAngle);
            const [velK, alongK, perpK] = sw ? [1.3, 12, 2.5] : [0.65, 8.5, 7.5];

            let targetDx = (vel.vx * velK + ca * wave * alongK) * gain + perpX * wave * perpK * gain;
            let targetDy = (vel.vy * velK + sa * wave * alongK) * gain + perpY * wave * perpK * gain;
            let targetBend = wave * 0.19 * (0.4 + 0.6 * gain);
            const targetStretch = 1 + monami * 0.12 * gain;

            for (const d of dists) {
              const rx = tf.x - d.x;
              const ry = tf.y - d.y;
              const dist = Math.hypot(rx, ry);
              if (dist > 1 && dist < d.radius) {
                const k = (1 - dist / d.radius) * d.strength * gain;
                targetDx += (rx / dist) * k * 28;
                targetDy += (ry / dist) * k * 28;
                const cross = -(rx * perpX + ry * perpY) / dist; // which side of the blade, as before
                targetBend -= cross * k * 0.38;
              }
            }

            tf.dx += (targetDx - tf.dx) * ease;
            tf.dy += (targetDy - tf.dy) * ease;
            tf.bend += (targetBend - tf.bend) * ease;
            tf.stretch += (targetStretch - tf.stretch) * ease;
          }

          for (const b of perimeterBlades) {
            const sw = swellAt(b.x, b.y);
            const vel = sw ? world.velocity(b.x, b.y, 0.76, t) : meadowVel[b.meadowIdx];
            const sway = Math.sin(sw ? sw.phase + b.phase * 0.07 : t * 1.4 - b.projFlow * 0.015 + b.phase * 0.25) * 12;
            const ca = Math.cos(b.baseAngle);
            const sa = Math.sin(b.baseAngle);
            // With a swell, swaying along it (and pushed twice as hard by its current); else across the blade.
            const [swayX, swayY, velK] = sw ? [sw.dir.x * sway, sw.dir.y * sway, 1.7] : [-sa * sway, ca * sway, 0.85];
            let tx = b.x + ca * b.len * 0.72 + vel.vx * velK + swayX;
            let ty = b.y + sa * b.len * 0.72 + vel.vy * velK + swayY;
            for (const d of dists) {
              const rx = b.x - d.x;
              const ry = b.y - d.y;
              const dist = Math.hypot(rx, ry);
              if (dist > 1 && dist < d.radius) {
                const push = (1 - dist / d.radius) * b.len * 0.55 * d.strength;
                tx += (rx / dist) * push;
                ty += (ry / dist) * push;
              }
            }
            const dx = tx - b.x;
            const dy = ty - b.y;
            const dLen = Math.hypot(dx, dy);
            if (dLen > b.len) {
              tx = b.x + (dx / dLen) * b.len;
              ty = b.y + (dy / dLen) * b.len;
            }
            b.tipX += (tx - b.tipX) * ease;
            b.tipY += (ty - b.tipY) * ease;
          }
        },
        draw(slots: RenderSlots, _t: number, weight: number, day: number, world: WaterWorld) {
          if (weight < 0.003 || !meadows.length) return;
          const sprites = ensureAssets(day, world);
          if (!sprites) return;

          const ctx2d = slots.understory;
          const dpr = slots.dpr2d;
          ctx2d.save();
          ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);

          // 1. Tight shadowed base cushion strictly tucked under the blade bodies.
          ctx2d.globalAlpha = weight * 0.85;
          for (const m of meadows) {
            if (m.cushionCanvas) {
              ctx2d.drawImage(m.cushionCanvas, m.ox, m.oy);
            }
          }

          // 2. Loose swaying perimeter eelgrass wisps on the surrounding sand.
          if (perimeterBlades.length) {
            const perimPaths = Array.from({ length: DEPTH_BANDS }, () => new Path2D());
            for (const b of perimeterBlades) {
              const mx = (b.x + b.tipX) * 0.5 + (b.tipY - b.y) * 0.14;
              const my = (b.y + b.tipY) * 0.5 - (b.tipX - b.x) * 0.14;
              const path = perimPaths[depthBand(world.depth(b.x, b.y))];
              path.moveTo(b.x, b.y);
              path.quadraticCurveTo(mx, my, b.tipX, b.tipY);
            }
            ctx2d.lineCap = 'round';
            ctx2d.lineWidth = 2.4;
            ctx2d.globalAlpha = weight * 0.58;
            perimPaths.forEach((path, band) => {
              const [c, z] = banded(band, [baseHue - 8, 42, 31], 0.78);
              ctx2d.strokeStyle = world.tintForDepth(hslToRgb(...c), z);
              ctx2d.stroke(path);
            });
          }

          // 3. Three stacked parallax shells of seamless stylized flat-vector eelgrass sheaves.
          const shellAlphas = [0.88, 0.9, 0.92] as const;
          const bands = tufts.map((tf) => depthBand(world.depth(tf.x, tf.y)));
          for (let sh = 0; sh < 3; sh++) {
            ctx2d.globalAlpha = weight * shellAlphas[sh];
            for (let i = 0; i < tufts.length; i++) {
              const tf = tufts[i];
              if (tf.shell !== sh) continue;
              blitTuft(
                ctx2d,
                dpr,
                sprites[bands[i]][sh][tf.variant],
                tf.x + tf.dx,
                tf.y + tf.dy,
                tf.baseAngle + tf.bend,
                tf.len * tf.stretch,
                tf.widthScale,
              );
            }
          }

          ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx2d.restore();
          slots.markUsed('understory');
        },
      };
    },
  };
}
