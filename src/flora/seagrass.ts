// Swaying seagrass / eelgrass meadow flora: batched quadratic ribbon blades anchored in sandy
// patches, swaying smoothly with water velocity and parting around cursor disturbances.
import type { WaterWorld } from '../engine/world.ts';
import type { RenderSlots } from '../biomes/types.ts';
import type { FloraInstance, FloraSpec } from './types.ts';

const rand = (a: number, b: number) => a + (b - a) * Math.random();
const TAU = Math.PI * 2;

export interface SeagrassOptions {
  /** Density multiplier on patch/blade count (default 1). */
  density?: number;
  /** Blade length in stage px [min, max]. */
  length?: readonly [number, number];
  /** Base hue in degrees (default 138, rich coastal seagrass green). */
  hue?: number;
}

interface Blade {
  x: number;
  y: number;
  len: number;
  baseAngle: number;
  phase: number;
  bucket: 0 | 1 | 2;
  tipX: number;
  tipY: number;
}

export function seagrass(opts: SeagrassOptions = {}): FloraSpec {
  const density = opts.density ?? 1;
  const lenRange = opts.length ?? [24, 44];
  const baseHue = opts.hue ?? 138;

  return {
    kind: 'seagrass',
    create(ctx): FloraInstance {
      let blades: Blade[] = [];
      let builtFor = '';

      const populate = (w: number, h: number, world: WaterWorld) => {
        blades = [];
        const patches = Math.max(3, Math.round(((w * h) / (5.5 * ctx.cell * ctx.cell)) * density));
        const rocks = world.habitats.filter((hb) => hb.kind === 'outcrop' || hb.kind === 'shelter');

        for (let p = 0; p < patches; p++) {
          let cx = rand(40, Math.max(60, w - 40));
          let cy = rand(40, Math.max(60, h - 40));
          const patchR = rand(55, 115);
          // Prefer sandy gaps clear of rocky outcrops.
          for (let k = 0; k < 25; k++) {
            const tx = rand(40, Math.max(60, w - 40));
            const ty = rand(40, Math.max(60, h - 40));
            if (rocks.every((r) => Math.hypot(r.x - tx, r.y - ty) > r.r + patchR * 0.55)) {
              cx = tx;
              cy = ty;
              break;
            }
          }
          const count = Math.round(rand(22, 42) * density);
          for (let i = 0; i < count; i++) {
            const a = rand(0, TAU);
            const d = patchR * Math.sqrt(Math.random());
            const x = cx + Math.cos(a) * d;
            const y = cy + Math.sin(a) * d;
            const len = rand(lenRange[0], lenRange[1]);
            const baseAngle = rand(0, TAU);
            blades.push({
              x,
              y,
              len,
              baseAngle,
              phase: rand(0, TAU),
              bucket: Math.floor(Math.random() * 3) as 0 | 1 | 2,
              tipX: x + Math.cos(baseAngle) * len * 0.5,
              tipY: y + Math.sin(baseAngle) * len * 0.5,
            });
          }
        }
      };

      const ensure = (w: number, h: number, world: WaterWorld) => {
        const key = `${Math.round(w)}x${Math.round(h)}:${world.habitats.length}`;
        if (builtFor === key && blades.length) return;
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
          const ease = Math.min(1, (dt || 1 / 30) * 5.5);
          const dists = world.disturbances;
          for (const b of blades) {
            const vel = world.velocity(b.x, b.y, 0.88, t);
            const sway = Math.sin(t * 1.15 + b.phase + b.x * 0.012 + b.y * 0.01) * 10;
            let tx = b.x + Math.cos(b.baseAngle) * b.len * 0.42 + vel.vx * 1.1 + sway;
            let ty = b.y + Math.sin(b.baseAngle) * b.len * 0.42 + vel.vy * 1.1 + sway * 0.5;
            for (const d of dists) {
              const dx = b.x - d.x;
              const dy = b.y - d.y;
              const dist = Math.hypot(dx, dy);
              if (dist > 1 && dist < d.radius) {
                const push = (1 - dist / d.radius) * b.len * 0.75 * d.strength;
                tx += (dx / dist) * push;
                ty += (dy / dist) * push;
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
        draw(slots: RenderSlots, _t: number, weight: number, day: number) {
          if (weight < 0.003 || !blades.length) return;
          const ctx2d = slots.understory;
          ctx2d.save();
          const paths = [new Path2D(), new Path2D(), new Path2D()];
          const shadow = new Path2D();

          for (const b of blades) {
            const mx = (b.x + b.tipX) * 0.5 + (b.tipY - b.y) * 0.14;
            const my = (b.y + b.tipY) * 0.5 - (b.tipX - b.x) * 0.14;
            paths[b.bucket].moveTo(b.x, b.y);
            paths[b.bucket].quadraticCurveTo(mx, my, b.tipX, b.tipY);
            shadow.moveTo(b.x + 3, b.y + 4);
            shadow.quadraticCurveTo(mx + 4, my + 5, b.tipX + 6, b.tipY + 8);
          }

          ctx2d.lineCap = 'round';
          ctx2d.lineWidth = 2.4;

          const satScale = 0.52 + 0.48 * day;
          const lightScale = 0.35 + 0.65 * day;
          const tones: readonly [number, number, number][] = [
            [baseHue - 8, 34, 24],
            [baseHue, 38, 30],
            [baseHue + 10, 32, 36],
          ];
          ctx2d.globalAlpha = weight * 0.76;
          for (let i = 0; i < 3; i++) {
            const [h, s, l] = tones[i];
            ctx2d.strokeStyle = `hsl(${h} ${s * satScale}% ${l * lightScale}%)`;
            ctx2d.stroke(paths[i]);
          }

          ctx2d.globalCompositeOperation = 'destination-over';
          ctx2d.globalAlpha = weight * 0.18;
          ctx2d.strokeStyle = 'rgb(4, 18, 16)';
          ctx2d.stroke(shadow);
          ctx2d.restore();
          slots.markUsed('understory');
        },
      };
    },
  };
}
