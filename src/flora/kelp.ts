// Giant kelp forest flora (Macrocystis): multi-strand 3D-projected kelp beds anchored to rocky
// outcrops (or organic clusters). Each bed mixes submerged-only young stalks with independent
// surface-reaching strands that rise visibly from the depths on `understory` (Beer-Lambert depth-
// tinted beneath swimming fauna) and stream downstream on `canopy` in sinuous golden-ochre
// floating ribbons with expanding lanceolate blades, delicate pneumatocysts, and apical plumes.
import type { Habitat, HabitatKind, RGB, WaterWorld } from '../engine/world.ts';
import type { RenderSlots } from '../biomes/types.ts';
import type { FloraInstance, FloraSpec } from './types.ts';

const rand = (a: number, b: number) => a + (b - a) * Math.random();
const TAU = Math.PI * 2;

export interface KelpForestOptions {
  /** Habitat kind to anchor kelp beds onto (default 'outcrop'; falls back to organic clusters). */
  anchorOn?: HabitatKind;
  /** Independent stalk strands per bed [min, max] (default [8, 14]). */
  stalksPerCluster?: readonly [number, number];
  /** Bed density multiplier when no anchor habitats exist (default 1). */
  density?: number;
  /** Floating canopy reach in stage px [min, max] (default [165, 290]). */
  reach?: readonly [number, number];
  /** Fraction of submerged-only juvenile strands per bed (0..0.7, default 0.38). */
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
  bladeSweep: number; // backward sweep angle off stipe tangent (rad)
  bladeCurve: number; // subtle ribbon bend (rad)
  bladeSide: 1 | -1;
  doubleBlade: boolean;
  apical: boolean;
}

interface KelpStrand {
  hx: number; // holdfast x
  hy: number; // holdfast y
  surface: boolean; // true = climbs to surface and streams; false = submerged-only mid-water stalk
  surfaceIdx: number; // first node index in the floating surface canopy (nodes.length if submerged)
  lateralBias: number; // cross-stream angular spread (rad) so strands fan organically
  bow: number; // persistent S-curvature bias so adjacent ribbons separate naturally
  phase: number;
  waveSpeed: number;
  waveFreq: number;
  waveAmp: number;
  toneBucket: 0 | 1 | 2;
  nodes: KelpNode[];
}

const SUBMERGED_DEEP_RGB: RGB = [80, 112, 54];
const SUBMERGED_MID_RGB: RGB = [118, 140, 50];
const SUBMERGED_HIGH_RGB: RGB = [156, 146, 50];

// Resolves prevailing local flow unit vector (stage axes, y down) from stream flow or ocean swell.
function prevailingFlowDir(world: WaterWorld, x: number, y: number, t: number): { dx: number; dy: number; swellPhase: number } {
  const surf = world.surface(x, y, t);
  if (world.flowMeta.strength > 0.05) {
    const v = world.velocity(x, y, 0.15, t);
    const mag = Math.hypot(v.vx, v.vy);
    if (mag > 1) {
      const fx = world.flowMeta.downstream.x * 0.45 + (v.vx / mag) * 0.55;
      const fy = world.flowMeta.downstream.y * 0.45 + (v.vy / mag) * 0.55;
      const len = Math.hypot(fx, fy) || 1;
      return { dx: fx / len, dy: fy / len, swellPhase: surf.phase };
    }
    return { dx: world.flowMeta.downstream.x, dy: world.flowMeta.downstream.y, swellPhase: surf.phase };
  }

  const sLen = Math.hypot(surf.dir.x, surf.dir.y);
  if (sLen > 1e-4) {
    return { dx: surf.dir.x / sLen, dy: surf.dir.y / sLen, swellPhase: surf.phase };
  }

  const v = world.velocity(x, y, 0.15, t);
  const vLen = Math.hypot(v.vx, v.vy);
  if (vLen > 1) {
    return { dx: v.vx / vLen, dy: v.vy / vLen, swellPhase: 0 };
  }
  return { dx: 1, dy: 0, swellPhase: 0 };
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
  const stalksRange = opts.stalksPerCluster ?? [8, 14];
  const density = opts.density ?? 1;
  const reachRange = opts.reach ?? [165, 290];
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
        totalReach: number,
        initDir: { dx: number; dy: number },
        fanBias: number,
      ): KelpStrand => {
        const nodeCount = surface ? Math.round(rand(10, 13)) : Math.round(rand(7, 9));
        // Stagger surface breakout across strands so rising columns overlap organically with floating trails.
        const surfaceIdx = surface ? Math.round(rand(3, 5)) : nodeCount + 1;
        const lateralBias = fanBias + rand(-0.16, 0.16);
        const bow = rand(-0.34, 0.34);
        const phase = rand(0, TAU);
        const waveSpeed = rand(0.85, 1.32);
        const waveFreq = rand(3.1, 4.6);
        const waveAmp = surface ? rand(16, 30) : rand(9, 17);

        // Projected segment lengths: foreshortened while climbing vertically, sleek & extended on surface.
        const riseCount = surface ? surfaceIdx : nodeCount;
        const floatCount = surface ? nodeCount - surfaceIdx : 0;
        const riseBudget = surface ? totalReach * rand(0.28, 0.42) : totalReach * rand(0.45, 0.65);
        const floatBudget = surface ? totalReach - riseBudget : 0;
        const riseSeg = riseBudget / Math.max(1, riseCount);
        const floatSeg = floatCount > 0 ? floatBudget / floatCount : 0;

        const maxSubZ = rand(0.26, 0.48);
        const baseAng = Math.atan2(initDir.dy, initDir.dx);
        const nodes: KelpNode[] = [];

        let cx = hx;
        let cy = hy;
        for (let i = 0; i <= nodeCount; i++) {
          const frac = i / nodeCount;
          let z: number;
          let segLen: number;
          if (!surface) {
            const tRise = Math.pow(frac, 0.85);
            z = 0.96 - (0.96 - maxSubZ) * tRise;
            segLen = riseSeg * rand(0.9, 1.12);
          } else if (i < surfaceIdx) {
            const tRise = i / surfaceIdx;
            z = 0.96 - 0.84 * Math.pow(tRise, 0.82);
            segLen = riseSeg * (0.85 + 0.3 * tRise);
          } else {
            const tFloat = (i - surfaceIdx) / Math.max(1, nodeCount - surfaceIdx);
            z = 0.08 * (1 - tFloat) + 0.02 * tFloat;
            segLen = floatSeg * (i >= nodeCount - 1 ? 0.78 : rand(0.94, 1.14));
          }

          if (i > 0) {
            const ang = baseAng + lateralBias * (0.4 + 0.6 * frac) + bow * (frac - 0.32);
            const sx = Math.cos(ang);
            const sy = Math.sin(ang);
            const px = -sy;
            const py = sx;
            const wave = Math.sin(-frac * waveFreq + phase) * waveAmp * (0.2 + 0.8 * frac) * 0.28;
            cx += sx * segLen * 0.93 + px * wave;
            cy += sy * segLen * 0.93 + py * wave;
          }

          const apical = surface && i >= nodeCount - 2;
          // Expanding frond profile: narrow base -> expanding submerged blades -> sleek broad
          // surface fronds -> tapered apical growing plume at the downstream tip.
          let bladeLen: number;
          let bladeWidth: number;
          let bladeSweep: number;
          if (!surface) {
            bladeLen = (12 + 20 * Math.sin(Math.min(1, frac * 1.06) * Math.PI * 0.82)) * rand(0.86, 1.16);
            bladeWidth = bladeLen * rand(0.19, 0.24);
            bladeSweep = rand(0.32, 0.52);
          } else if (i < surfaceIdx) {
            const rFrac = i / surfaceIdx;
            bladeLen = (11 + 19 * rFrac) * rand(0.85, 1.15);
            bladeWidth = bladeLen * rand(0.19, 0.25);
            bladeSweep = rand(0.34, 0.52);
          } else if (apical) {
            const tipStep = nodeCount - i; // 2, 1, 0
            bladeLen = (16 + 8 * tipStep) * rand(0.88, 1.15);
            bladeWidth = bladeLen * rand(0.18, 0.23);
            bladeSweep = rand(0.16, 0.3);
          } else {
            const fFrac = (i - surfaceIdx) / Math.max(1, nodeCount - surfaceIdx - 2);
            const swellBell = Math.sin(Math.min(1, 0.22 + fFrac * 0.75) * Math.PI);
            bladeLen = (27 + 19 * swellBell) * rand(0.86, 1.18);
            bladeWidth = bladeLen * rand(0.2, 0.26);
            bladeSweep = rand(0.26, 0.46);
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
            bladeCurve: rand(-0.26, 0.26),
            bladeSide: i % 2 === 0 ? 1 : -1,
            doubleBlade: surface && i >= surfaceIdx && i < nodeCount - 1 && Math.random() < 0.44,
            apical,
          });
        }

        const toneBucket = (Math.random() < 0.34 ? 0 : Math.random() < 0.68 ? 1 : 2) as 0 | 1 | 2;
        return {
          hx,
          hy,
          surface,
          surfaceIdx,
          lateralBias,
          bow,
          phase,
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
            // Mix denser hero beds with lighter satellite stands to preserve open emerald swim lanes.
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
          const flow = prevailingFlowDir(world, bed.x, bed.y, 0);
          const flowAng = Math.atan2(flow.dy, flow.dx);
          const crossX = -flow.dy;
          const crossY = flow.dx;

          // Spread holdfast sub-tufts generously across the rocky reef (both cross-stream and
          // slightly staggered along-stream) so individual strands stream in distinct ribbons
          // with emerald water glinting between them rather than pinching into a single bouquet.
          const tuftCount = bed.dense ? Math.round(rand(3, 4)) : Math.round(rand(2, 3));
          const tufts: { x: number; y: number; spread: number }[] = [];
          for (let tf = 0; tf < tuftCount; tf++) {
            const slot = tuftCount === 1 ? 0 : (tf / (tuftCount - 1) - 0.5) * 2;
            const along = rand(-0.48, 0.48) * bed.r;
            const across = (slot * 0.72 + rand(-0.22, 0.22)) * bed.r;
            tufts.push({
              x: bed.x + flow.dx * along + crossX * across,
              y: bed.y + flow.dy * along + crossY * across,
              spread: bed.r * (bed.dense ? 0.36 : 0.28),
            });
          }

          const densityScale = bed.dense ? rand(1.0, 1.24) : rand(0.6, 0.85);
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
            const sizeScale = (0.76 + 0.3 * Math.min(1.4, bed.r / 85)) * (bed.dense ? 1.06 : 0.86);
            const reach = rand(reachRange[0], reachRange[1]) * sizeScale;
            const tSlot = nStrands > 1 ? (i / (nStrands - 1) - 0.5) * 2 : 0;
            const fanBias = tSlot * (surface ? 0.24 : 0.44);
            const localFlow = prevailingFlowDir(world, hx, hy, 0);
            strands.push(buildStrand(hx, hy, surface, reach, localFlow, fanBias));
            if (surface) {
              reachSum += reach;
              surfCount++;
            }
          }

          // Shift emitted canopy habitat slightly downstream so sheltering fauna (garibaldi) hover
          // right inside the streaming golden-ochre fronds rather than over the bare upstream rock.
          const meanReach = surfCount > 0 ? reachSum / surfCount : reachRange[0];
          const shift = meanReach * 0.38;
          habitats.push({
            kind: 'canopy',
            x: bed.x + Math.cos(flowAng) * shift,
            y: bed.y + Math.sin(flowAng) * shift,
            r: Math.max(90, bed.r * 1.15 + meanReach * 0.28),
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
            nodes[0].x = st.hx;
            nodes[0].y = st.hy;

            const baseFlow = prevailingFlowDir(world, st.hx, st.hy, t);
            const baseAng = Math.atan2(baseFlow.dy, baseFlow.dx);

            for (let i = 1; i < nodes.length; i++) {
              const prev = nodes[i - 1];
              const cur = nodes[i];
              const frac = i / (nodes.length - 1);
              const depthFactor = 1 - 0.62 * cur.z;

              const vel = world.velocity(cur.x, cur.y, cur.z, t);
              const localSurf = world.surface(cur.x, cur.y, t);
              const sLen = Math.hypot(localSurf.dir.x, localSurf.dir.y);
              const dirAng =
                world.flowMeta.strength > 0.05
                  ? baseAng
                  : sLen > 1e-4
                    ? Math.atan2(localSurf.dir.y, localSurf.dir.x)
                    : baseAng;

              // Strand-specific stream angle (gentle wake fan + persistent organic S-bow).
              const ang = dirAng + st.lateralBias * (0.4 + 0.6 * frac) + st.bow * (frac - 0.32);
              const sx = Math.cos(ang);
              const sy = Math.sin(ang);
              const px = -sy;
              const py = sx;

              // Swell crest stretches fronds downstream; trough relaxes them so S-waves broaden lazily.
              const swellSurge = Math.cos(localSurf.phase);
              const stretch = (0.86 + 0.14 * swellSurge * depthFactor) * (st.surface && i >= st.surfaceIdx ? 1.0 : 0.88);

              // Travelling S-wave propagating from holdfast downstream to the apical tip.
              const primaryWave = Math.sin(t * st.waveSpeed - frac * st.waveFreq + st.phase);
              const ripple = Math.sin(t * st.waveSpeed * 1.62 - frac * 6.4 + st.phase * 1.7) * 0.34;
              const troughRelax = 1 - 0.22 * Math.max(0, swellSurge);
              const latOffset = (primaryWave + ripple) * st.waveAmp * (0.18 + 0.82 * frac) * depthFactor * troughRelax;

              const restX = prev.x + sx * cur.segLen * stretch + px * latOffset * 0.32;
              const restY = prev.y + sy * cur.segLen * stretch + py * latOffset * 0.32;

              const velWeight = (0.35 + 0.9 * depthFactor) * (st.surface && i >= st.surfaceIdx ? 1.05 : 0.65);
              const targetX = restX + vel.vx * velWeight;
              const targetY = restY + vel.vy * velWeight;

              let fx = (targetX - cur.x) * 2.8;
              let fy = (targetY - cur.y) * 2.8;

              // Part floating fronds cleanly around cursor & creature wake disturbances.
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

              // Inextensible stipe tether + soft anti-bunching guard.
              const dx = cur.x - prev.x;
              const dy = cur.y - prev.y;
              const len = Math.hypot(dx, dy);
              const maxLen = cur.segLen * 1.08;
              const minLen = cur.segLen * 0.45;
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
        draw(slots: RenderSlots, _t: number, weight: number, day: number, world: WaterWorld) {
          if (weight < 0.003 || !strands.length) return;
          const utx = slots.understory;
          const ctx2d = slots.canopy;
          utx.save();
          ctx2d.save();

          // ── 1. UNDERSTORY PASS (rendered beneath swimming fauna) ─────────────────────────
          // Seafloor shadows + 3 Beer-Lambert depth-tinted submerged tiers (deepest -> shallowest).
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

              if (cur.z >= 0.62) {
                deepEnd = i;
                drawKelpBlade(deepBlades, cur.x, cur.y, ang + side * cur.bladeSweep, cur.bladeLen * 0.88, cur.bladeWidth * 0.88, cur.bladeCurve);
                drawKelpBlade(deepBlades, cur.x, cur.y, ang - side * (cur.bladeSweep * 0.86), cur.bladeLen * 0.72, cur.bladeWidth * 0.8, -cur.bladeCurve * 0.7);
              } else if (cur.z >= 0.34) {
                if (midStart < 0) midStart = i - 1;
                midEnd = i;
                drawKelpBlade(midBlades, cur.x, cur.y, ang + side * cur.bladeSweep, cur.bladeLen * 0.96, cur.bladeWidth * 0.94, cur.bladeCurve);
                drawKelpBlade(midBlades, cur.x, cur.y, ang - side * (cur.bladeSweep * 0.84), cur.bladeLen * 0.78, cur.bladeWidth * 0.86, -cur.bladeCurve * 0.8);
              } else {
                if (highStart < 0) highStart = i - 1;
                highEnd = i;
                drawKelpBlade(highBlades, cur.x, cur.y, ang + side * cur.bladeSweep, cur.bladeLen, cur.bladeWidth * 0.96, cur.bladeCurve);
                drawKelpBlade(highBlades, cur.x, cur.y, ang - side * (cur.bladeSweep * 0.82), cur.bladeLen * 0.82, cur.bladeWidth * 0.88, -cur.bladeCurve * 0.8);
              }

              if (cur.z < 0.72) {
                const sh = world.shadowOffset(cur.x, cur.y, cur.z);
                const sx = cur.x + sh.x * 0.78;
                const sy = cur.y + sh.y * 0.78;
                drawKelpBlade(shadowPath, sx, sy, ang + side * cur.bladeSweep, cur.bladeLen * 0.88, cur.bladeWidth * 0.84, cur.bladeCurve);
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
                drawKelpBlade(shadowPath, sx, sy, ang + side * cur.bladeSweep, cur.bladeLen * 0.95, cur.bladeWidth * 0.92, cur.bladeCurve);
                if (cur.doubleBlade) {
                  drawKelpBlade(shadowPath, sx, sy, ang - side * (cur.bladeSweep * 0.86), cur.bladeLen * 0.82, cur.bladeWidth * 0.84, -cur.bladeCurve * 0.8);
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
          utx.globalAlpha = weight * 0.72;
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

          // Sub-surface climbing necks bridging seamlessly into the floating canopy.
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

              const a1 = ang + side * cur.bladeSweep;
              drawKelpBlade(target, cur.x, cur.y, a1, cur.bladeLen, cur.bladeWidth, cur.bladeCurve);
              drawKelpBlade(rimShadow, cur.x + 2.4, cur.y + 3.4, a1, cur.bladeLen, cur.bladeWidth, cur.bladeCurve);
              if (bucket === 2) {
                drawKelpBlade(upperShadow, cur.x + 1.6, cur.y + 2.2, a1, cur.bladeLen, cur.bladeWidth, cur.bladeCurve);
              }
              drawPneumatocyst(floatsPath, cur.x, cur.y, a1, cur.apical ? 1.4 : 1.75);
              if (!cur.apical && cur.bladeLen > 30) {
                drawBladeMidrib(midribsPath, cur.x, cur.y, a1, cur.bladeLen, cur.bladeCurve);
              }

              if (cur.doubleBlade) {
                const bx = prev.x + (cur.x - prev.x) * 0.54;
                const by = prev.y + (cur.y - prev.y) * 0.54;
                const a2 = ang - side * (cur.bladeSweep * 0.88);
                const l2 = cur.bladeLen * 0.84;
                const w2 = cur.bladeWidth * 0.88;
                drawKelpBlade(target, bx, by, a2, l2, w2, -cur.bladeCurve * 0.85);
                drawKelpBlade(rimShadow, bx + 2.4, by + 3.4, a2, l2, w2, -cur.bladeCurve * 0.85);
                if (bucket === 2) {
                  drawKelpBlade(upperShadow, bx + 1.6, by + 2.2, a2, l2, w2, -cur.bladeCurve * 0.85);
                }
                drawPneumatocyst(floatsPath, bx, by, a2, 1.55);
              }

              // Tapered scimitar growing plume at the downstream apical tip.
              if (i === n - 1) {
                drawKelpBlade(apicalBlades, cur.x, cur.y, ang + cur.bladeCurve * 0.4, cur.bladeLen * 1.08, cur.bladeWidth * 0.82, cur.bladeCurve * 0.6);
                drawKelpBlade(apicalBlades, cur.x, cur.y, ang - side * 0.22, cur.bladeLen * 0.82, cur.bladeWidth * 0.72, -cur.bladeCurve * 0.5);
                drawKelpBlade(rimShadow, cur.x + 2.2, cur.y + 3.0, ang + cur.bladeCurve * 0.4, cur.bladeLen * 1.08, cur.bladeWidth * 0.82, cur.bladeCurve * 0.6);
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
            // Subtle shadow separating top sunlit ribbons from deeper floating strands beneath them.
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
