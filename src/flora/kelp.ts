// Giant kelp forest flora (Macrocystis): 3D-projected multi-strand kelp beds anchored to rocky
// outcrops (or organic clusters). Buoyant stalks rise largely upright from the depths on
// `understory` (Beer-Lambert depth-tinted spiral fronds beneath swimming fauna), then unfurl at
// the surface on `canopy` where gentle surface currents and passing swells curve and trail the
// floating ends—augmented by continuous baseline swaying and secondary blade flutter.
import type { Habitat, HabitatKind, RGB, WaterWorld } from '../engine/world.ts';
import type { RenderSlots } from '../biomes/types.ts';
import type { FloraInstance, FloraSpec } from './types.ts';

const rand = (a: number, b: number) => a + (b - a) * Math.random();
const TAU = Math.PI * 2;

function lerpAngle(a: number, b: number, t: number): number {
  const d = ((((b - a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  return a + d * t;
}

export interface KelpForestOptions {
  /** Habitat kind to anchor kelp beds onto (default 'outcrop'; falls back to organic clusters). */
  anchorOn?: HabitatKind;
  /** Independent stalk strands per bed [min, max] (default [9, 15]). */
  stalksPerCluster?: readonly [number, number];
  /** Bed density multiplier when no anchor habitats exist (default 1). */
  density?: number;
  /** Floating surface tail reach in stage px [min, max] (default [115, 205]). */
  reach?: readonly [number, number];
  /** Fraction of submerged-only upright juvenile strands per bed (0..0.7, default 0.38). */
  submergedRatio?: number;
  /** Base surface canopy hue in degrees (default 46, warm golden-ochre kelp). */
  hue?: number;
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
  bladeSweep: number; // angle off stipe tangent (wider/spiral on upright stalks, swept on floating tails)
  bladeCurve: number; // subtle ribbon bend (rad)
  bladeSide: 1 | -1;
  bladePhase: number; // independent phase for secondary blade flutter
  bladeFreq: number; // independent frequency (rad/s) for secondary blade flutter
  doubleBlade: boolean;
  apical: boolean;
}

interface KelpStrand {
  hx: number; // holdfast x
  hy: number; // holdfast y
  surface: boolean; // true = climbs upright to surface & trails; false = upright submerged stalk
  surfaceIdx: number; // first node index in the floating surface canopy (nodes.length if submerged)
  columnAngle: number; // gentle 3D upright lean azimuth around holdfast
  crownAngle: number; // organic outward direction where the buoyant stalk first breaks the surface
  tipFan: number; // slight per-strand downstream spread at the floating trailing tip
  bow: number; // organic curvature along the floating ribbon
  phase: number;
  driftPhase: number; // slow independent baseline sway phase
  driftSpeed: number; // slow baseline buoyant drift frequency (rad/s)
  waveSpeed: number;
  waveFreq: number;
  waveAmp: number;
  toneBucket: 0 | 1 | 2;
  nodes: KelpNode[];
}

const SUBMERGED_DEEP_RGB: RGB = [78, 114, 56];
const SUBMERGED_MID_RGB: RGB = [116, 142, 52];
const SUBMERGED_HIGH_RGB: RGB = [156, 148, 52];

// Resolves prevailing local flow unit vector & strength (0 = calm, ~0.35 = coastal swell, 1 = strong stream).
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
    // Gentle coastal surface drift: upright stalks stay mostly vertical while trailing ends curve with the swell.
    return { dx: surf.dir.x / sLen, dy: surf.dir.y / sLen, strength: 0.34, swellPhase: surf.phase };
  }

  const v = world.velocity(x, y, 0.15, t);
  const vLen = Math.hypot(v.vx, v.vy);
  if (vLen > 1) {
    return { dx: v.vx / vLen, dy: v.vy / vLen, strength: Math.min(0.85, vLen / 45), swellPhase: 0 };
  }
  return { dx: 1, dy: 0, strength: 0.08, swellPhase: 0 };
}

// Draws an organic, gently curving lanceolate giant-kelp blade anchored at (x, y).
function drawKelpBlade(
  path: Path2D,
  x: number,
  y: number,
  angle: number,
  len: number,
  width: number,
  bend: number,
) {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const nx = -sa;
  const ny = ca;

  const tipAng = angle + bend;
  const tipX = x + (ca * 0.52 + Math.cos(tipAng) * 0.48) * len;
  const tipY = y + (sa * 0.52 + Math.sin(tipAng) * 0.48) * len;

  const midX = x + ca * len * 0.32 + nx * bend * len * 0.14;
  const midY = y + sa * len * 0.32 + ny * bend * len * 0.14;
  const neckX = x + ca * len * 0.72 + nx * bend * len * 0.25;
  const neckY = y + sa * len * 0.72 + ny * bend * len * 0.25;

  const u1x = midX + nx * width;
  const u1y = midY + ny * width;
  const u2x = neckX + nx * width * 0.44;
  const u2y = neckY + ny * width * 0.44;

  const l2x = neckX - nx * width * 0.34;
  const l2y = neckY - ny * width * 0.34;
  const l1x = midX - nx * width * 0.84;
  const l1y = midY - ny * width * 0.84;

  path.moveTo(x, y);
  path.bezierCurveTo(u1x, u1y, u2x, u2y, tipX, tipY);
  path.bezierCurveTo(l2x, l2y, l1x, l1y, x, y);
  path.closePath();
}

// Draws a thin inner midrib highlight stroke along the proximal half of a large floating blade.
function drawBladeMidrib(path: Path2D, x: number, y: number, angle: number, len: number, bend: number) {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const nx = -sa;
  const ny = ca;
  const cX = x + ca * len * 0.32 + nx * bend * len * 0.11;
  const cY = y + sa * len * 0.32 + ny * bend * len * 0.11;
  const endAng = angle + bend * 0.65;
  const eX = x + (ca * 0.64 + Math.cos(endAng) * 0.36) * len * 0.62;
  const eY = y + (sa * 0.64 + Math.sin(endAng) * 0.36) * len * 0.62;
  path.moveTo(x + ca * 2, y + sa * 2);
  path.quadraticCurveTo(cX, cY, eX, eY);
}

// Draws a delicate teardrop pneumatocyst (gas bladder) bulb at the base of a floating blade.
function drawPneumatocyst(path: Path2D, x: number, y: number, angle: number, r: number) {
  const cx = x + Math.cos(angle) * r * 1.15;
  const cy = y + Math.sin(angle) * r * 1.15;
  path.moveTo(cx + r, cy);
  path.ellipse(cx, cy, r * 1.3, r * 0.78, angle, 0, TAU);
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

export function kelpForest(opts: KelpForestOptions = {}): FloraSpec {
  const anchorOn = opts.anchorOn ?? 'outcrop';
  const stalksRange = opts.stalksPerCluster ?? [9, 15];
  const density = opts.density ?? 1;
  const reachRange = opts.reach ?? [115, 205];
  const submergedRatio = Math.max(0, Math.min(0.7, opts.submergedRatio ?? 0.38));
  const baseHue = opts.hue ?? 46;

  return {
    kind: 'kelp-forest',
    create(ctx): FloraInstance {
      let strands: KelpStrand[] = [];
      let habitats: Habitat[] = [];
      let builtFor = '';

      const buildStrand = (
        hx: number,
        hy: number,
        surface: boolean,
        floatReach: number,
        initFlow: { dx: number; dy: number; strength: number },
        radialHint: number,
      ): KelpStrand => {
        const nodeCount = surface ? Math.round(rand(10, 12)) : Math.round(rand(6, 8));
        // 4-5 nodes form the largely upright rising column; remaining 5-7 nodes form the floating tail.
        const surfaceIdx = surface ? Math.round(rand(4, 5)) : nodeCount + 1;

        const flowAng = Math.atan2(initFlow.dy, initFlow.dx);
        // Upright stalks lean gently in varied 360° directions around their holdfast; only strong
        // currents pull the rising column noticeably downstream.
        const columnAngle = lerpAngle(radialHint + rand(-0.65, 0.65), flowAng, initFlow.strength * 0.45);
        // When a stalk breaks onto the surface, it arches out loosely in its own buoyant direction
        // (wide organic spread ~±1.15 rad around the gentle drift), then its trailing end curves
        // progressively with the surface current/swell.
        const looseSpread = rand(-1.25, 1.25) * (1 - 0.6 * initFlow.strength);
        const crownAngle = lerpAngle(columnAngle, flowAng + looseSpread, 0.45 + 0.35 * initFlow.strength);
        const tipFan = rand(-0.42, 0.42) * (1 - 0.55 * initFlow.strength);
        const bow = rand(-0.45, 0.45);

        const phase = rand(0, TAU);
        const driftPhase = rand(0, TAU);
        const driftSpeed = rand(0.32, 0.58);
        const waveSpeed = rand(0.75, 1.22);
        const waveFreq = rand(2.8, 4.3);
        const waveAmp = surface ? rand(14, 26) : rand(7, 13);

        // Largely upright column = compact horizontal projection (~22-44 px total rise offset),
        // while the floating surface tail drapes out smoothly across the water surface.
        const riseCount = surface ? surfaceIdx : nodeCount;
        const floatCount = surface ? nodeCount - surfaceIdx : 0;
        const uprightSpan = surface ? rand(24, 46) * (0.8 + 0.75 * initFlow.strength) : rand(26, 54);
        const riseSeg = uprightSpan / Math.max(1, riseCount);
        const floatSeg = floatCount > 0 ? floatReach / floatCount : 0;

        const maxSubZ = rand(0.24, 0.46);
        const nodes: KelpNode[] = [];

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
            segAng = lerpAngle(columnAngle + bow * 0.45 * frac, flowAng, initFlow.strength * 0.45 * frac);
          } else if (i < surfaceIdx) {
            const tRise = i / surfaceIdx;
            z = 0.96 - 0.85 * Math.pow(tRise, 0.82);
            segLen = riseSeg * (0.78 + 0.44 * tRise);
            segAng = lerpAngle(columnAngle, crownAngle, tRise * 0.65);
          } else {
            const tFloat = (i - surfaceIdx) / Math.max(1, nodeCount - surfaceIdx);
            z = 0.08 * (1 - tFloat) + 0.02 * tFloat;
            segLen = floatSeg * (i >= nodeCount - 1 ? 0.78 : rand(0.92, 1.12));
            // Trailing end progressively pulled by surface current/swell.
            const endPull = Math.min(0.95, (0.12 + 0.62 * tFloat * tFloat) * (0.62 + 0.65 * initFlow.strength));
            segAng = lerpAngle(crownAngle + bow * tFloat, flowAng + tipFan, endPull);
          }

          if (i > 0) {
            const sx = Math.cos(segAng);
            const sy = Math.sin(segAng);
            const px = -sy;
            const py = sx;
            const wave = Math.sin(-frac * waveFreq + phase) * waveAmp * (0.18 + 0.82 * frac) * 0.24;
            cx += sx * segLen * 0.92 + px * wave;
            cy += sy * segLen * 0.92 + py * wave;
          }

          const apical = surface && i >= nodeCount - 2;
          // Expanding frond profile:
          // - Upright submerged stalks carry spiral-radiating fronds (wider sweep angles ~0.75..1.35 rad)
          // - Buoyant surface crowns unfurl broad, full golden-ochre blades
          // - Trailing ends sweep more streamlined into tapered apical growing plumes
          let bladeLen: number;
          let bladeWidth: number;
          let bladeSweep: number;
          if (!surface) {
            bladeLen = (13 + 19 * Math.sin(Math.min(1, frac * 1.06) * Math.PI * 0.84)) * rand(0.86, 1.16);
            bladeWidth = bladeLen * rand(0.21, 0.27);
            bladeSweep = rand(0.75, 1.35);
          } else if (i < surfaceIdx) {
            const rFrac = i / surfaceIdx;
            bladeLen = (12 + 18 * rFrac) * rand(0.85, 1.15);
            bladeWidth = bladeLen * rand(0.21, 0.27);
            bladeSweep = rand(0.72, 1.28);
          } else if (apical) {
            const tipStep = nodeCount - i; // 2, 1, 0
            bladeLen = (16 + 8 * tipStep) * rand(0.88, 1.14);
            bladeWidth = bladeLen * rand(0.19, 0.24);
            bladeSweep = rand(0.18, 0.34);
          } else {
            const fFrac = (i - surfaceIdx) / Math.max(1, nodeCount - surfaceIdx - 2);
            const swellBell = Math.sin(Math.min(1, 0.28 + fFrac * 0.7) * Math.PI);
            bladeLen = (26 + 18 * swellBell) * rand(0.86, 1.18);
            bladeWidth = bladeLen * rand(0.21, 0.27);
            // Wider buoyant unfurl at the crown, sweeping back more gracefully along the trailing end.
            bladeSweep = rand(0.55, 0.85) * (1 - fFrac * 0.45);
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
            bladeCurve: rand(-0.28, 0.28),
            bladeSide: i % 2 === 0 ? 1 : -1,
            bladePhase: rand(0, TAU),
            bladeFreq: rand(1.15, 2.05),
            doubleBlade: surface && i >= surfaceIdx && i < nodeCount - 1 && Math.random() < 0.48,
            apical,
          });
        }

        const toneBucket = (Math.random() < 0.34 ? 0 : Math.random() < 0.68 ? 1 : 2) as 0 | 1 | 2;
        return {
          hx,
          hy,
          surface,
          surfaceIdx,
          columnAngle,
          crownAngle,
          tipFan,
          bow,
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

        const anchors = world.habitats.filter((hb) => hb.kind === anchorOn);
        const beds: { x: number; y: number; r: number; dense: boolean }[] = [];
        const pad = reachRange[1] * 0.5;

        if (anchors.length > 0) {
          for (let idx = 0; idx < anchors.length; idx++) {
            const a = anchors[idx];
            if (a.x < -pad || a.x > w + pad || a.y < -pad || a.y > h + pad) continue;
            const dense = idx % 2 === 0 || a.r >= 72;
            beds.push({ x: a.x, y: a.y, r: Math.max(48, a.r), dense });
          }
        } else {
          const count = Math.max(4, Math.round(((w * h) / (5.8 * ctx.cell * ctx.cell)) * density));
          for (let i = 0; i < count; i++) {
            for (let k = 0; k < 40; k++) {
              const x = rand(70, Math.max(90, w - 70));
              const y = rand(70, Math.max(90, h - 70));
              const r = rand(65, 115);
              if (beds.every((c) => Math.hypot(c.x - x, c.y - y) > 1.35 * (c.r + r))) {
                beds.push({ x, y, r, dense: i % 2 === 0 });
                break;
              }
            }
          }
        }

        for (const bed of beds) {
          const flow = prevailingFlow(world, bed.x, bed.y, 0);
          const flowAng = Math.atan2(flow.dy, flow.dx);

          // Organic multi-tuft holdfast patches scattered naturally across the rocky reef outcrop
          // so upright columns rise throughout the rock slab rather than only from one edge.
          const tuftCount = bed.dense ? Math.round(rand(3, 5)) : Math.round(rand(2, 3));
          const tufts: { x: number; y: number; spread: number; ang: number }[] = [];
          const baseRot = rand(0, TAU);
          for (let tf = 0; tf < tuftCount; tf++) {
            const ang = baseRot + (tf / tuftCount) * TAU + rand(-0.45, 0.45);
            const dist = tf === 0 ? bed.r * rand(0.05, 0.25) : bed.r * rand(0.32, 0.72);
            tufts.push({
              x: bed.x + Math.cos(ang) * dist,
              y: bed.y + Math.sin(ang) * dist,
              spread: bed.r * (bed.dense ? 0.34 : 0.26),
              ang,
            });
          }

          const densityScale = bed.dense ? rand(1.0, 1.25) : rand(0.62, 0.86);
          const nStrands = Math.max(5, Math.round(rand(stalksRange[0], stalksRange[1]) * densityScale));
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
            const sizeScale = (0.76 + 0.3 * Math.min(1.4, bed.r / 85)) * (bed.dense ? 1.06 : 0.86);
            const floatReach = rand(reachRange[0], reachRange[1]) * sizeScale;
            const radialHint = Math.atan2(hy - bed.y, hx - bed.x);
            const localFlow = prevailingFlow(world, hx, hy, 0);
            strands.push(buildStrand(hx, hy, surface, floatReach, localFlow, radialHint));
            if (surface) {
              reachSum += floatReach;
              surfCount++;
            }
          }

          // Canopy habitat stays centered over the upright kelp reef with a gentle downstream shift
          // proportional to current strength so garibaldi shelter right inside the kelp crowns.
          const meanReach = surfCount > 0 ? reachSum / surfCount : reachRange[0];
          const shift = meanReach * (0.14 + 0.24 * flow.strength);
          habitats.push({
            kind: 'canopy',
            x: bed.x + Math.cos(flowAng) * shift,
            y: bed.y + Math.sin(flowAng) * shift,
            r: Math.max(90, bed.r * 1.18 + meanReach * 0.25),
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

            const baseFlow = prevailingFlow(world, st.hx, st.hy, t);
            const baseFlowAng = Math.atan2(baseFlow.dy, baseFlow.dx);

            // Baseline slow buoyant column sway (continuous subtle Lissajous drift even in calm water).
            const baseSwayX =
              Math.sin(t * st.driftSpeed + st.driftPhase) * 6.5 +
              Math.sin(t * (st.driftSpeed * 1.9) + st.phase) * 2.8;
            const baseSwayY =
              Math.cos(t * (st.driftSpeed * 0.83) + st.driftPhase * 1.3) * 6.5 +
              Math.cos(t * (st.driftSpeed * 1.65) + st.phase * 0.7) * 2.8;

            for (let i = 1; i < n; i++) {
              const prev = nodes[i - 1];
              const cur = nodes[i];
              const frac = i / (n - 1);
              const depthFactor = 1 - 0.62 * cur.z;

              const vel = world.velocity(cur.x, cur.y, cur.z, t);
              const localFlow = prevailingFlow(world, cur.x, cur.y, t);
              const flowAng =
                world.flowMeta.strength > 0.05 ? baseFlowAng : Math.atan2(localFlow.dy, localFlow.dx);
              const curStr = localFlow.strength;

              // Determine segment rest direction:
              // - Upright rising column keeps its own gentle 3D azimuth (only noticeably bent in strong current).
              // - Surface crown unfurls organically in `crownAngle`.
              // - Trailing ends progressively bend toward the surface current/swell direction.
              let segAng: number;
              let surfFrac = 0;
              const isFloating = st.surface && i >= st.surfaceIdx;

              if (!st.surface) {
                segAng = lerpAngle(st.columnAngle + st.bow * 0.45 * frac, flowAng, curStr * 0.45 * frac);
              } else if (!isFloating) {
                const tRise = i / st.surfaceIdx;
                segAng = lerpAngle(st.columnAngle, st.crownAngle, tRise * 0.65);
                segAng = lerpAngle(segAng, flowAng, curStr * 0.35 * tRise);
              } else {
                surfFrac = (i - st.surfaceIdx) / Math.max(1, n - 1 - st.surfaceIdx);
                // Swell crest momentarily strengthens the pull on the trailing ends; trough lets them drift freer.
                const crestPull = Math.max(0, Math.cos(localFlow.swellPhase)) * 0.14 * surfFrac;
                const endPull = Math.min(0.95, (0.12 + 0.62 * surfFrac * surfFrac) * (0.62 + 0.65 * curStr) + crestPull);
                segAng = lerpAngle(st.crownAngle + st.bow * surfFrac, flowAng + st.tipFan, endPull);
              }

              const sx = Math.cos(segAng);
              const sy = Math.sin(segAng);
              const px = -sy;
              const py = sx;

              // Passing swell crest gently stretches floating ends; trough relaxes into lazy S-undulation.
              const swellSurge = Math.cos(localFlow.swellPhase);
              const stretch = isFloating
                ? 0.88 + 0.11 * swellSurge * (0.35 + 0.65 * surfFrac)
                : 0.86 + 0.08 * swellSurge * depthFactor;

              // Travelling S-wave along the strand + baseline secondary buoyant sway.
              const primaryWave = Math.sin(t * st.waveSpeed - frac * st.waveFreq + st.phase);
              const secondaryRipple = Math.sin(t * st.waveSpeed * 1.72 - frac * 6.6 + st.phase * 1.7) * 0.38;
              const latOffset = (primaryWave + secondaryRipple) * st.waveAmp * (0.2 + 0.8 * frac) * depthFactor;

              const ambientScale = (0.18 + 0.82 * frac) * (0.45 + 0.55 * depthFactor);
              const restX = prev.x + sx * cur.segLen * stretch + px * latOffset * 0.3 + baseSwayX * ambientScale * 0.36;
              const restY = prev.y + sy * cur.segLen * stretch + py * latOffset * 0.3 + baseSwayY * ambientScale * 0.36;

              // Orbital wave velocity rocks the upright column gently and surges the floating ends more strongly.
              const velWeight = isFloating
                ? (0.45 + 0.65 * surfFrac) * (0.45 + 0.55 * depthFactor)
                : 0.36 * depthFactor;
              const targetX = restX + vel.vx * velWeight;
              const targetY = restY + vel.vy * velWeight;

              let fx = (targetX - cur.x) * 2.6;
              let fy = (targetY - cur.y) * 2.6;

              // Part floating fronds smoothly around cursor & creature wake disturbances.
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

              cur.vx = (cur.vx + fx * stepDt) * 0.82;
              cur.vy = (cur.vy + fy * stepDt) * 0.82;
              cur.x += cur.vx * stepDt;
              cur.y += cur.vy * stepDt;

              // Inextensible stipe tether + gentle anti-bunching guard.
              const dx = cur.x - prev.x;
              const dy = cur.y - prev.y;
              const len = Math.hypot(dx, dy);
              const maxLen = cur.segLen * 1.1;
              const minLen = cur.segLen * (isFloating ? 0.48 : 0.35);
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
          const utx = slots.understory;
          const ctx2d = slots.canopy;
          utx.save();
          ctx2d.save();

          // ── 1. UNDERSTORY PASS (rendered beneath swimming fauna) ─────────────────────────
          // Seafloor shadows + 3 Beer-Lambert depth-tinted upright submerged tiers (deepest -> shallowest).
          const shadowPath = new Path2D();
          const deepStipes = new Path2D();
          const deepBlades = new Path2D();
          const midStipes = new Path2D();
          const midBlades = new Path2D();
          const highStipes = new Path2D();
          const highBlades = new Path2D();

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

              // Subtle continuous secondary blade sway on submerged fronds.
              const flutter =
                Math.sin(t * cur.bladeFreq + cur.bladePhase) * 0.1 +
                Math.sin(t * (cur.bladeFreq * 0.53) + st.phase) * 0.05;
              const bend = cur.bladeCurve + Math.sin(t * (cur.bladeFreq * 1.1) + cur.bladePhase + 1.1) * 0.14;
              // Spiral azimuth shift around the upright submerged column so leaves radiate organically in 3D.
              const spiralShift = i * 0.42 * side;
              const a1 = ang + side * cur.bladeSweep + spiralShift * 0.25 + flutter;
              const a2 = ang - side * (cur.bladeSweep * 0.85) - spiralShift * 0.2 - flutter * 0.8;

              if (cur.z >= 0.62) {
                deepEnd = i;
                drawKelpBlade(deepBlades, cur.x, cur.y, a1, cur.bladeLen * 0.9, cur.bladeWidth * 0.9, bend);
                drawKelpBlade(deepBlades, cur.x, cur.y, a2, cur.bladeLen * 0.74, cur.bladeWidth * 0.82, -bend * 0.75);
              } else if (cur.z >= 0.34) {
                if (midStart < 0) midStart = i - 1;
                midEnd = i;
                drawKelpBlade(midBlades, cur.x, cur.y, a1, cur.bladeLen * 0.98, cur.bladeWidth * 0.95, bend);
                drawKelpBlade(midBlades, cur.x, cur.y, a2, cur.bladeLen * 0.8, cur.bladeWidth * 0.86, -bend * 0.8);
              } else {
                if (highStart < 0) highStart = i - 1;
                highEnd = i;
                drawKelpBlade(highBlades, cur.x, cur.y, a1, cur.bladeLen, cur.bladeWidth * 0.98, bend);
                drawKelpBlade(highBlades, cur.x, cur.y, a2, cur.bladeLen * 0.84, cur.bladeWidth * 0.88, -bend * 0.8);
              }

              if (cur.z < 0.74) {
                const sh = world.shadowOffset(cur.x, cur.y, cur.z);
                const sx = cur.x + sh.x * 0.76;
                const sy = cur.y + sh.y * 0.76;
                drawKelpBlade(shadowPath, sx, sy, a1, cur.bladeLen * 0.88, cur.bladeWidth * 0.84, bend);
              }
            }

            if (deepEnd > 0) appendSmoothStipe(deepStipes, nodes, 0, deepEnd);
            if (midStart >= 0 && midEnd > midStart) appendSmoothStipe(midStipes, nodes, midStart, midEnd);
            if (highStart >= 0 && highEnd > highStart) appendSmoothStipe(highStipes, nodes, highStart, highEnd);

            // Projected seafloor shadow cast by floating canopy fronds.
            if (st.surface) {
              for (let i = st.surfaceIdx; i < n; i++) {
                const prev = nodes[i - 1];
                const cur = nodes[i];
                const ang = Math.atan2(cur.y - prev.y, cur.x - prev.x);
                const sh = world.shadowOffset(cur.x, cur.y, cur.z);
                const sx = cur.x + sh.x * 0.82;
                const sy = cur.y + sh.y * 0.82;
                const side = cur.bladeSide;
                const flutter = Math.sin(t * cur.bladeFreq + cur.bladePhase) * 0.1;
                const bend = cur.bladeCurve + Math.sin(t * (cur.bladeFreq * 1.1) + cur.bladePhase + 1.1) * 0.14;
                drawKelpBlade(shadowPath, sx, sy, ang + side * cur.bladeSweep + flutter, cur.bladeLen * 0.95, cur.bladeWidth * 0.92, bend);
                if (cur.doubleBlade) {
                  drawKelpBlade(shadowPath, sx, sy, ang - side * (cur.bladeSweep * 0.86) - flutter * 0.8, cur.bladeLen * 0.82, cur.bladeWidth * 0.84, -bend * 0.8);
                }
              }
            }
          }

          utx.lineCap = 'round';
          utx.lineJoin = 'round';

          // Soft seafloor shadow.
          utx.globalAlpha = weight * (0.12 + 0.1 * day);
          utx.fillStyle = 'rgb(4, 18, 16)';
          utx.fill(shadowPath);

          // Deepest submerged kelp stalks (dissolving into deep emerald water).
          const deepCol = world.tintForDepth(SUBMERGED_DEEP_RGB, 0.8);
          utx.globalAlpha = weight * 0.74;
          utx.strokeStyle = deepCol;
          utx.lineWidth = 2.5;
          utx.stroke(deepStipes);
          utx.fillStyle = deepCol;
          utx.fill(deepBlades);

          // Mid-water rising kelp columns (visible beneath swimming sharks & fish).
          const midCol = world.tintForDepth(SUBMERGED_MID_RGB, 0.5);
          utx.globalAlpha = weight * 0.86;
          utx.strokeStyle = midCol;
          utx.lineWidth = 2.2;
          utx.stroke(midStipes);
          utx.fillStyle = midCol;
          utx.fill(midBlades);

          // Sub-surface climbing crowns bridging seamlessly into the floating canopy.
          const highCol = world.tintForDepth(SUBMERGED_HIGH_RGB, 0.24);
          utx.globalAlpha = weight * 0.92;
          utx.strokeStyle = highCol;
          utx.lineWidth = 2.0;
          utx.stroke(highStipes);
          utx.fillStyle = highCol;
          utx.fill(highBlades);

          // ── 2. CANOPY PASS (rendered above swimming fauna) ───────────────────────────────
          const rimShadow = new Path2D();
          const upperShadow = new Path2D();
          const stipePaths = [new Path2D(), new Path2D(), new Path2D()];
          const bladeBuckets = [new Path2D(), new Path2D(), new Path2D()];
          const apicalBlades = new Path2D();
          const floatsPath = new Path2D();
          const midribsPath = new Path2D();

          for (const st of strands) {
            if (!st.surface) continue;
            const nodes = st.nodes;
            const n = nodes.length;
            const start = Math.max(1, st.surfaceIdx);
            const bucket = st.toneBucket;

            appendSmoothStipe(stipePaths[bucket], nodes, start - 1, n - 1);

            for (let i = start; i < n; i++) {
              const prev = nodes[i - 1];
              const cur = nodes[i];
              const next = i + 1 < n ? nodes[i + 1] : null;
              const tx = next ? next.x - prev.x : cur.x - prev.x;
              const ty = next ? next.y - prev.y : cur.y - prev.y;
              const ang = Math.atan2(ty, tx);
              const side = cur.bladeSide;
              const target = cur.apical ? apicalBlades : bladeBuckets[bucket];

              // Continuous secondary blade flutter & ribbon breathing on floating surface blades.
              const flutter =
                Math.sin(t * cur.bladeFreq + cur.bladePhase) * 0.12 +
                Math.sin(t * (cur.bladeFreq * 0.51) + st.phase) * 0.06;
              const bend = cur.bladeCurve + Math.sin(t * (cur.bladeFreq * 1.15) + cur.bladePhase + 1.1) * 0.16;

              const a1 = ang + side * cur.bladeSweep + flutter;
              drawKelpBlade(target, cur.x, cur.y, a1, cur.bladeLen, cur.bladeWidth, bend);
              drawKelpBlade(rimShadow, cur.x + 2.4, cur.y + 3.4, a1, cur.bladeLen, cur.bladeWidth, bend);
              if (bucket === 2) {
                drawKelpBlade(upperShadow, cur.x + 1.6, cur.y + 2.2, a1, cur.bladeLen, cur.bladeWidth, bend);
              }
              drawPneumatocyst(floatsPath, cur.x, cur.y, a1, cur.apical ? 1.4 : 1.75);
              if (!cur.apical && cur.bladeLen > 30) {
                drawBladeMidrib(midribsPath, cur.x, cur.y, a1, cur.bladeLen, bend);
              }

              if (cur.doubleBlade) {
                const bx = prev.x + (cur.x - prev.x) * 0.54;
                const by = prev.y + (cur.y - prev.y) * 0.54;
                const a2 = ang - side * (cur.bladeSweep * 0.88) - flutter * 0.85;
                const l2 = cur.bladeLen * 0.84;
                const w2 = cur.bladeWidth * 0.88;
                drawKelpBlade(target, bx, by, a2, l2, w2, -bend * 0.85);
                drawKelpBlade(rimShadow, bx + 2.4, by + 3.4, a2, l2, w2, -bend * 0.85);
                if (bucket === 2) {
                  drawKelpBlade(upperShadow, bx + 1.6, by + 2.2, a2, l2, w2, -bend * 0.85);
                }
                drawPneumatocyst(floatsPath, bx, by, a2, 1.55);
              }

              // Tapered scimitar growing plume at the downstream apical tip.
              if (i === n - 1) {
                const tipAng = ang + bend * 0.45 + flutter * 0.7;
                drawKelpBlade(apicalBlades, cur.x, cur.y, tipAng, cur.bladeLen * 1.08, cur.bladeWidth * 0.82, bend * 0.65);
                drawKelpBlade(apicalBlades, cur.x, cur.y, ang - side * 0.24 - flutter * 0.6, cur.bladeLen * 0.82, cur.bladeWidth * 0.72, -bend * 0.5);
                drawKelpBlade(rimShadow, cur.x + 2.2, cur.y + 3.0, tipAng, cur.bladeLen * 1.08, cur.bladeWidth * 0.82, bend * 0.65);
              }
            }
          }

          // Smooth day -> night grading: warm golden-ochre by day, cool moonlit olive-sage at night.
          const nightHueShift = (1 - day) * 46;
          const satScale = 0.42 + 0.58 * day;
          const lightScale = 0.3 + 0.7 * day;

          ctx2d.lineCap = 'round';
          ctx2d.lineJoin = 'round';

          // Subtle floating underside shadow for crisp water-surface separation.
          ctx2d.globalAlpha = weight * (0.18 + 0.14 * day);
          ctx2d.fillStyle = 'rgb(10, 24, 16)';
          ctx2d.fill(rimShadow);

          // Three well-separated kelp tone tiers: wet olive-amber -> warm ochre -> sunlit golden-amber.
          const tones: readonly [number, number, number][] = [
            [baseHue + 16, 40, 32],
            [baseHue + 2, 50, 41],
            [baseHue - 6, 58, 49],
          ];

          for (let b = 0; b < 3; b++) {
            if (b === 2) {
              ctx2d.globalAlpha = weight * (0.14 + 0.12 * day);
              ctx2d.fillStyle = 'rgb(16, 26, 12)';
              ctx2d.fill(upperShadow);
            }
            const [h, s, l] = tones[b];
            const hue = h + nightHueShift;
            ctx2d.globalAlpha = weight * 0.94;
            ctx2d.strokeStyle = `hsl(${hue - 3} ${(s - 4) * satScale}% ${(l - 9) * lightScale}%)`;
            ctx2d.lineWidth = 1.9;
            ctx2d.stroke(stipePaths[b]);

            ctx2d.fillStyle = `hsl(${hue} ${s * satScale}% ${l * lightScale}%)`;
            ctx2d.fill(bladeBuckets[b]);
          }

          // Sunlit golden-ochre apical growing tips.
          ctx2d.globalAlpha = weight * 0.95;
          ctx2d.fillStyle = `hsl(${baseHue - 10 + nightHueShift} ${64 * satScale}% ${54 * lightScale}%)`;
          ctx2d.fill(apicalBlades);

          // Crisp minimal flat-vector blade midribs (daylight highlight).
          if (day > 0.15) {
            ctx2d.globalAlpha = weight * 0.25 * day;
            ctx2d.strokeStyle = `hsl(${baseHue - 12} ${68 * satScale}% ${72 * lightScale}%)`;
            ctx2d.lineWidth = 0.85;
            ctx2d.stroke(midribsPath);
          }

          // Delicate golden-amber pneumatocyst gas bladders along the floating stipes.
          ctx2d.globalAlpha = weight * 0.9;
          ctx2d.fillStyle = `hsl(${baseHue - 12 + nightHueShift} ${68 * satScale}% ${58 * lightScale}%)`;
          ctx2d.fill(floatsPath);

          utx.restore();
          ctx2d.restore();
          slots.markUsed('understory');
          slots.markUsed('canopy');
        },
      };
    },
  };
}
