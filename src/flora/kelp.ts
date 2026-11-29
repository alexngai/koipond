// Giant kelp forest flora: 2.5D tethered stipes anchored on rocky outcrops (or organic clusters),
// swaying with water velocity (swell orbital surge or stream current) and parting gently around
// cursor/creature disturbances. Renders lower stalks + floor shadows on `understory` and sunlit
// golden-olive surface blades + pneumatocyst floats on `canopy` so fauna swim right through them.
import type { Habitat, HabitatKind, WaterWorld } from '../engine/world.ts';
import type { RenderSlots } from '../biomes/types.ts';
import type { FloraInstance, FloraSpec } from './types.ts';

const rand = (a: number, b: number) => a + (b - a) * Math.random();
const TAU = Math.PI * 2;

export interface KelpForestOptions {
  /** Habitat kind to anchor kelp clusters onto (default 'outcrop'; falls back to random clusters). */
  anchorOn?: HabitatKind;
  /** Stalks per cluster [min, max]. */
  stalksPerCluster?: readonly [number, number];
  /** Cluster density multiplier when no anchor habitats exist (default 1). */
  density?: number;
  /** Canopy reach radius in px [min, max]. */
  reach?: readonly [number, number];
}

interface KelpNode {
  x: number;
  y: number;
  z: number; // 1 = holdfast on bed .. 0.04 = surface canopy
  vx: number;
  vy: number;
  segLen: number;
  bladeLen: number;
  bladeSide: 1 | -1;
}

interface KelpStalk {
  hx: number; // holdfast x
  hy: number; // holdfast y
  splayX: number; // radial canopy splay direction
  splayY: number;
  phase: number;
  hue: number;
  sat: number;
  light: number;
  nodes: KelpNode[];
}

export function kelpForest(opts: KelpForestOptions = {}): FloraSpec {
  const anchorOn = opts.anchorOn ?? 'outcrop';
  const stalksRange = opts.stalksPerCluster ?? [5, 9];
  const density = opts.density ?? 1;
  const reachRange = opts.reach ?? [75, 135];

  return {
    kind: 'kelp-forest',
    create(ctx): FloraInstance {
      let stalks: KelpStalk[] = [];
      let habitats: Habitat[] = [];
      let builtFor = '';

      const buildStalk = (hx: number, hy: number, splayAngle: number, totalReach: number): KelpStalk => {
        const nodeCount = 6;
        const step = totalReach / nodeCount;
        const sx = Math.cos(splayAngle);
        const sy = Math.sin(splayAngle);
        const nodes: KelpNode[] = [];
        for (let i = 0; i <= nodeCount; i++) {
          const frac = i / nodeCount;
          const z = 0.96 - frac * 0.92;
          nodes.push({
            x: hx + sx * step * i * 0.85,
            y: hy + sy * step * i * 0.85,
            z,
            vx: 0,
            vy: 0,
            segLen: step,
            bladeLen: (14 + 22 * Math.sin(Math.min(1, frac * 1.15) * Math.PI * 0.85)) * rand(0.85, 1.18),
            bladeSide: i % 2 === 0 ? 1 : -1,
          });
        }
        return {
          hx,
          hy,
          splayX: sx,
          splayY: sy,
          phase: rand(0, TAU),
          hue: rand(68, 92), // rich olive-green to golden kelp amber
          sat: rand(36, 52),
          light: rand(34, 44),
          nodes,
        };
      };

      const populate = (w: number, h: number, world: WaterWorld) => {
        stalks = [];
        habitats = [];

        const anchors = world.habitats.filter((hb) => hb.kind === anchorOn);
        const centers: { x: number; y: number; r: number }[] = [];

        if (anchors.length > 0) {
          for (const a of anchors) {
            if (a.x < -a.r || a.x > w + a.r || a.y < -a.r || a.y > h + a.r) continue;
            centers.push({ x: a.x, y: a.y, r: Math.max(45, a.r) });
          }
        } else {
          const count = Math.max(3, Math.round(((w * h) / (7 * ctx.cell * ctx.cell)) * density));
          for (let i = 0; i < count; i++) {
            for (let k = 0; k < 40; k++) {
              const x = rand(60, Math.max(80, w - 60));
              const y = rand(60, Math.max(80, h - 60));
              const r = rand(70, 120);
              if (centers.every((c) => Math.hypot(c.x - x, c.y - y) > 1.2 * (c.r + r))) {
                centers.push({ x, y, r });
                break;
              }
            }
          }
        }

        for (const c of centers) {
          const nStalks = Math.round(rand(stalksRange[0], stalksRange[1]));
          const baseRot = rand(0, TAU);
          for (let i = 0; i < nStalks; i++) {
            const ang = baseRot + (i / nStalks) * TAU + rand(-0.35, 0.35);
            const off = c.r * rand(0.1, 0.45);
            const hx = c.x + Math.cos(ang) * off;
            const hy = c.y + Math.sin(ang) * off;
            const reach = rand(reachRange[0], reachRange[1]) * (0.75 + 0.35 * (c.r / 100));
            stalks.push(buildStalk(hx, hy, ang + rand(-0.3, 0.3), reach));
          }
          habitats.push({
            kind: 'canopy',
            x: c.x,
            y: c.y,
            r: Math.max(85, c.r * 1.15),
            zRange: [0.05, 0.7],
            tags: ['kelp'],
          });
        }
      };

      const ensurePopulated = (w: number, h: number, world: WaterWorld) => {
        const key = `${Math.round(w)}x${Math.round(h)}:${world.habitats.length}`;
        if (builtFor === key && stalks.length) return;
        builtFor = key;
        populate(w, h, world);
      };

      const drawBlade = (path: Path2D, x: number, y: number, angle: number, len: number, width: number) => {
        const ca = Math.cos(angle);
        const sa = Math.sin(angle);
        const nx = -sa;
        const ny = ca;
        const tipX = x + ca * len;
        const tipY = y + sa * len;
        const c1x = x + ca * len * 0.38 + nx * width;
        const c1y = y + sa * len * 0.38 + ny * width;
        const c2x = x + ca * len * 0.38 - nx * width;
        const c2y = y + sa * len * 0.38 - ny * width;
        path.moveTo(x, y);
        path.quadraticCurveTo(c1x, c1y, tipX, tipY);
        path.quadraticCurveTo(c2x, c2y, x, y);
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

          for (const st of stalks) {
            const nodes = st.nodes;
            nodes[0].x = st.hx;
            nodes[0].y = st.hy;

            for (let i = 1; i < nodes.length; i++) {
              const prev = nodes[i - 1];
              const cur = nodes[i];
              const frac = i / (nodes.length - 1);
              const vel = world.velocity(cur.x, cur.y, cur.z, t);

              // Gentle organic swell sway + radial buoyancy spread toward surface canopy.
              const swayX = Math.sin(t * 0.85 + st.phase + i * 0.55) * 14 * frac;
              const swayY = Math.cos(t * 0.72 + st.phase * 1.3 + i * 0.48) * 12 * frac;
              const restX = prev.x + st.splayX * cur.segLen * (0.62 + 0.28 * frac);
              const restY = prev.y + st.splayY * cur.segLen * (0.62 + 0.28 * frac);

              // Pull gently toward rest canopy + push with water velocity.
              const targetX = restX + (vel.vx * 1.45 + swayX) * (0.35 + 0.65 * frac);
              const targetY = restY + (vel.vy * 1.45 + swayY) * (0.35 + 0.65 * frac);

              let fx = (targetX - cur.x) * 2.4;
              let fy = (targetY - cur.y) * 2.4;

              // Part canopy fronds smoothly away from cursor or creature wake disturbances.
              for (const d of dists) {
                const dx = cur.x - d.x;
                const dy = cur.y - d.y;
                const dist = Math.hypot(dx, dy);
                if (dist > 1 && dist < d.radius) {
                  const push = (1 - dist / d.radius) ** 1.5 * 220 * d.strength * (0.4 + 0.6 * frac);
                  fx += (dx / dist) * push;
                  fy += (dy / dist) * push;
                }
              }

              cur.vx = (cur.vx + fx * stepDt) * 0.82;
              cur.vy = (cur.vy + fy * stepDt) * 0.82;
              cur.x += cur.vx * stepDt;
              cur.y += cur.vy * stepDt;

              // Tether constraint: never stretch past projected segment length.
              const dx = cur.x - prev.x;
              const dy = cur.y - prev.y;
              const len = Math.hypot(dx, dy);
              const maxLen = cur.segLen * 1.12;
              if (len > maxLen) {
                const k = maxLen / len;
                cur.x = prev.x + dx * k;
                cur.y = prev.y + dy * k;
              }
            }
          }
        },
        draw(slots: RenderSlots, _t: number, weight: number, day: number) {
          if (weight < 0.003 || !stalks.length) return;
          const utx = slots.understory;
          const ctx2d = slots.canopy;
          utx.save();
          ctx2d.save();

          // 1. Understory pass: floor canopy shadows + submerged lower stalks (nodes 0..3).
          const shadowPath = new Path2D();
          const lowerBlades = new Path2D();
          const lowerStipes = new Path2D();

          for (const st of stalks) {
            const nodes = st.nodes;
            lowerStipes.moveTo(nodes[0].x, nodes[0].y);
            for (let i = 1; i <= 3 && i < nodes.length; i++) {
              lowerStipes.lineTo(nodes[i].x, nodes[i].y);
              const prev = nodes[i - 1];
              const cur = nodes[i];
              const ang = Math.atan2(cur.y - prev.y, cur.x - prev.x);
              drawBlade(lowerBlades, cur.x, cur.y, ang + cur.bladeSide * 0.65, cur.bladeLen * 0.72, cur.bladeLen * 0.16);
              drawBlade(lowerBlades, cur.x, cur.y, ang - cur.bladeSide * 0.52, cur.bladeLen * 0.56, cur.bladeLen * 0.14);
            }
            // Offset shadow for upper canopy nodes onto the seafloor.
            for (let i = 3; i < nodes.length; i++) {
              const prev = nodes[i - 1];
              const cur = nodes[i];
              const lift = 1 - cur.z;
              const sx = cur.x + 28 * lift;
              const sy = cur.y + 38 * lift;
              const ang = Math.atan2(cur.y - prev.y, cur.x - prev.x);
              drawBlade(shadowPath, sx, sy, ang + cur.bladeSide * 0.58, cur.bladeLen * 0.95, cur.bladeLen * 0.21);
              drawBlade(shadowPath, sx, sy, ang - cur.bladeSide * 0.5, cur.bladeLen * 0.8, cur.bladeLen * 0.18);
            }
          }

          utx.globalAlpha = weight * 0.24;
          utx.fillStyle = 'rgb(4, 18, 16)';
          utx.fill(shadowPath);

          utx.globalAlpha = weight * 0.82;
          utx.strokeStyle = `hsl(148 ${28 * (0.55 + 0.45 * day)}% ${18 * (0.45 + 0.55 * day)}%)`;
          utx.lineWidth = 2.2;
          utx.lineCap = 'round';
          utx.stroke(lowerStipes);
          utx.fillStyle = `hsl(132 ${32 * (0.55 + 0.45 * day)}% ${22 * (0.45 + 0.55 * day)}%)`;
          utx.fill(lowerBlades);

          // 2. Canopy pass: sunlit surface kelp fronds + golden pneumatocyst floats over swimming fauna.
          ctx2d.globalAlpha = weight * 0.94;
          ctx2d.lineCap = 'round';

          for (const st of stalks) {
            const nodes = st.nodes;
            const stipePath = new Path2D();
            const midBlades = new Path2D();
            const tipBlades = new Path2D();
            const floats = new Path2D();

            stipePath.moveTo(nodes[2].x, nodes[2].y);
            for (let i = 3; i < nodes.length; i++) {
              const prev = nodes[i - 1];
              const cur = nodes[i];
              stipePath.lineTo(cur.x, cur.y);
              const ang = Math.atan2(cur.y - prev.y, cur.x - prev.x);
              const target = i >= nodes.length - 2 ? tipBlades : midBlades;
              drawBlade(target, cur.x, cur.y, ang + cur.bladeSide * 0.55, cur.bladeLen, cur.bladeLen * 0.22);
              drawBlade(target, cur.x, cur.y, ang - cur.bladeSide * 0.48, cur.bladeLen * 0.84, cur.bladeLen * 0.19);
              if (i === nodes.length - 1) {
                drawBlade(target, cur.x, cur.y, ang, cur.bladeLen * 0.92, cur.bladeLen * 0.2);
              }
              const r = i >= nodes.length - 2 ? 2.6 : 2.1;
              floats.moveTo(cur.x + r, cur.y);
              floats.arc(cur.x, cur.y, r, 0, TAU);
            }

            const satScale = 0.52 + 0.48 * day;
            const lightScale = 0.34 + 0.66 * day;
            ctx2d.strokeStyle = `hsl(${st.hue - 4} ${st.sat * satScale}% ${(st.light - 6) * lightScale}%)`;
            ctx2d.lineWidth = 2.0;
            ctx2d.stroke(stipePath);

            ctx2d.fillStyle = `hsl(${st.hue} ${st.sat * satScale}% ${st.light * lightScale}%)`;
            ctx2d.fill(midBlades);

            // Sunlit golden-amber canopy tips near the water surface.
            ctx2d.fillStyle = `hsl(${st.hue - 14} ${(st.sat + 8) * satScale}% ${(st.light + 10) * lightScale}%)`;
            ctx2d.fill(tipBlades);

            ctx2d.fillStyle = `hsl(${st.hue - 20} ${(st.sat + 14) * satScale}% ${(st.light + 16) * lightScale}%)`;
            ctx2d.fill(floats);
          }

          utx.restore();
          ctx2d.restore();
          slots.markUsed('understory');
          slots.markUsed('canopy');
        },
      };
    },
  };
}
