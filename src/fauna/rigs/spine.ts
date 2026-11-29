// Lateral-spine body rig: powers schooling reef fish, damselfish, koi, salmon, reef sharks,
// whale sharks, leopard sharks, and eels with exact flat-vector silhouettes & UV pattern clipping.
import { add, lerpV, mag, mul, norm, ortho, sub } from '../math.ts';
import { PACE } from '../behaviors.ts';
import type { BodyRig, Creature, RigDrawContext } from '../types.ts';
import type { Vec2, WaterWorld } from '../../engine/world.ts';

export interface FinSpec {
  at: number; // spine segment index
  width: number;
  length: number;
  paired?: boolean; // default true (left + right); false draws only `side`
  side?: 1 | -1;
  above?: boolean; // draw over body outline (e.g. dorsal fin on predator)
  shape?: readonly number[];
}

export interface TailSpec {
  length: number; // in segment lengths
  width: number;
  shape?: 'forked' | 'lunate';
}

export interface DorsalSpec {
  from: number; // starting spine index
  widths: readonly number[];
}

export interface SpineRigOptions {
  profile: readonly number[];
  sizeMult?: number;
  gait: 'headLead' | 'wave';
  neck?: number;
  headSwing?: number; // in multiples of `creature.size`
  headEnd?: number; // segment count for two-tone head overlay (salmon)
  fins?: readonly FinSpec[];
  tail?: TailSpec;
  dorsal?: DorsalSpec;
}

const DEFAULT_FIN_SHAPE = [0.25, 0.35, 0.6, 0.85, 0.95, 1];

export function advanceBeat(c: Creature, nowMs: number, world: WaterWorld): number {
  const flowMeta = world.flowMeta;
  const holding = flowMeta.strength ? c.hold * flowMeta.strength * 0.7 * flowMeta.brisk : 0;
  const pace = Math.max(0.4, (c.effort * c.speed) / (c.tunedSpeed || c.speed), holding);
  if (c.lastNow) c.clock += (nowMs - c.lastNow) * pace;
  c.lastNow = nowMs;
  return c.clock;
}

export function spineRig(opts: SpineRigOptions): BodyRig {
  const profile = opts.profile;
  const sizeMult = opts.sizeMult ?? 1;
  const neck = opts.neck ?? 1;
  const headSwingMul = opts.headSwing ?? 0;
  const fins = opts.fins ?? [];
  const underFins = fins.filter((f) => !f.above);
  const overFins = fins.filter((f) => f.above);

  const drawFin = (dc: RigDrawContext, s: Vec2[], fin: FinSpec, left: boolean) => {
    const { ctx, creature: c, shadowPass } = dc;
    const shape = fin.shape ?? DEFAULT_FIN_SHAPE;
    const at = Math.min(fin.at, s.length - 1);
    const along = sub(s[at], s[at - 1]);
    const side = mul(ortho(along), left ? 1 : -1);
    const step = mul(norm(along), c.size * fin.length);
    ctx.beginPath();
    ctx.moveTo(s[at].x, s[at].y);
    for (let m = 0; m < shape.length; m++) {
      const p = add(add(s[at], mul(step, m)), mul(side, shape[m] * c.size * fin.width));
      ctx.lineTo(p.x, p.y);
    }
    const tip = add(add(s[at], mul(step, shape.length - 2)), mul(side, 0.35 * c.size * fin.width));
    ctx.lineTo(tip.x, tip.y);
    ctx.closePath();
    ctx.fillStyle = dc.color(c.pattern.finColor);
    ctx.shadowColor = dc.color(c.pattern.baseColor);
    ctx.shadowBlur = !shadowPass && c.glow > 0 ? 2 : 0;
    ctx.fill();
  };

  const drawTail = (dc: RigDrawContext, s: Vec2[], tail: TailSpec) => {
    const { ctx, creature: c } = dc;
    const base = s[s.length - 1];
    const toward = sub(s[s.length - 2], base);
    const back = norm(mul(toward, -1));
    const across = ortho(toward);
    if (tail.shape === 'lunate') {
      // Swept crescent caudal fin (whale shark / tuna / manta-adjacent fast cruisers).
      const span = tail.width * c.size * 3.2;
      const len = tail.length * c.size;
      const sweepDir = norm(add(back, mul(across, -0.35 * c.sway)));
      const side = ortho(sweepDir);
      const notch = add(base, mul(sweepDir, 0.45 * len));
      const topTip = add(add(base, mul(sweepDir, len)), mul(side, span));
      const botTip = add(add(base, mul(sweepDir, 0.85 * len)), mul(side, -span * 0.85));
      const topMid = add(add(base, mul(sweepDir, 0.48 * len)), mul(side, span * 0.68));
      const botMid = add(add(base, mul(sweepDir, 0.42 * len)), mul(side, -span * 0.58));
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.quadraticCurveTo(topMid.x, topMid.y, topTip.x, topTip.y);
      ctx.quadraticCurveTo(notch.x, notch.y, botTip.x, botTip.y);
      ctx.quadraticCurveTo(botMid.x, botMid.y, base.x, base.y);
      ctx.closePath();
      ctx.fillStyle = dc.color(c.pattern.finColor);
      ctx.fill();
      return;
    }
    for (const [give, edge] of [
      [0.4, 1],
      [0.5, -1],
    ]) {
      const dir = norm(add(back, mul(across, -give * c.sway)));
      const side = mul(ortho(dir), tail.width * c.size * edge);
      const mid = add(base, mul(dir, 0.53 * tail.length * c.size));
      ctx.beginPath();
      const pts = [
        add(base, side),
        add(mid, mul(side, 0.9)),
        add(base, mul(dir, tail.length * c.size)),
        sub(mid, mul(side, 0.4)),
        sub(base, mul(side, 0.4)),
      ];
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = dc.color(c.pattern.finColor);
      ctx.fill();
    }
  };

  const drawDorsal = (dc: RigDrawContext, s: Vec2[], dorsal: DorsalSpec) => {
    const { ctx, creature: c } = dc;
    const widths = dorsal.widths;
    const edge = (i: number, k: number) => {
      const idx = Math.min(s.length - 1, dorsal.from + i);
      return add(s[idx], mul(ortho(sub(s[idx - 1], s[idx])), k * widths[i] * c.size));
    };
    ctx.beginPath();
    for (let i = 0; i < widths.length; i++) {
      const p = edge(i, 1);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    for (let i = widths.length - 1; i >= 0; i--) {
      const p = edge(i, -1);
      ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.fillStyle = dc.color(c.pattern.finColor);
    ctx.fill();
  };

  const drawOutline = (dc: RigDrawContext, s: Vec2[], scale: number, fillCss: string, end = profile.length) => {
    const { ctx, creature: c, shadowPass } = dc;
    ctx.beginPath();
    ctx.moveTo(s[0].x, s[0].y);
    for (let i = 1; i < end; i++) {
      const p = add(s[i], mul(ortho(sub(s[i - 1], s[i])), profile[i] * c.size * scale));
      ctx.lineTo(p.x, p.y);
    }
    for (let i = end - 1; i > 0; i--) {
      const p = add(s[i], mul(ortho(sub(s[i], s[i - 1])), profile[i] * c.size * scale));
      ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    const col = dc.color(fillCss);
    ctx.fillStyle = col;
    ctx.shadowColor = col;
    ctx.shadowBlur = !shadowPass ? c.glow : 0;
    ctx.fill();
  };

  const makeUV = (s: Vec2[], c: Creature, scale: number) => (u: number, v: number): Vec2 => {
    const f = Math.min(Math.max(u, 0), 1) * (s.length - 1);
    const i = Math.min(Math.floor(f), s.length - 2);
    const t = f - i;
    const width = (profile[i] * (1 - t) + profile[i + 1] * t) * c.size * scale;
    return add(lerpV(s[i], s[i + 1], t), mul(ortho(sub(s[i], s[i + 1])), v * width));
  };

  return {
    kind: 'spine',
    init(c) {
      c.segments = Array.from({ length: profile.length }, (_, i) => sub(c, mul(c.heading, i * c.size)));
      c.shape = c.segments;
    },
    stepKinematics(c, nowMs, drift, world) {
      for (const seg of c.segments) {
        seg.x += drift.x;
        seg.y += drift.y;
      }
      const clock = advanceBeat(c, nowMs * PACE, world);
      if (opts.gait === 'wave') {
        const s = c.segments;
        s[0] = { x: c.x, y: c.y };
        for (let i = 1; i < s.length; i++) {
          s[i] = sub(s[i - 1], mul(norm(sub(s[i - 1], s[i])), c.size));
        }
        const beat = clock / c.period + c.phase;
        const headSwing = headSwingMul * c.size;
        const front = c.amplitude ? headSwing / c.amplitude : 0;
        const eff = Math.max(c.effort, 0.65);
        c.shape = s.map((p, i) => {
          const u = i / (s.length - 1);
          const side = ortho(i ? sub(s[i - 1], s[i]) : sub(s[0], s[1]));
          const tail = (0.06 + 0.94 * u * u) * Math.sin(beat - 5.6 * u);
          const fore = u < 0.6 && front ? front * (1 - u / 0.6) ** 1.5 * Math.sin(beat - 5.6 + Math.PI) : 0;
          return add(p, mul(side, c.amplitude * eff * (tail + fore)));
        });
        const neckPt = c.shape[neck];
        const snout = sub(c.shape[0], neckPt);
        for (let i = 1; i < neck; i++) {
          c.shape[i] = add(neckPt, mul(snout, (neck - i) / neck));
        }
        c.sway = Math.cos(beat - 5.6) * eff;
      } else {
        const prev = c.segments[0];
        const eff = Math.max(c.effort, 0.65);
        const wag = Math.sin(clock / c.period + c.phase) * c.amplitude * eff;
        let head = add(c, mul(ortho(c.heading), wag));
        let step = sub(head, prev);
        if (mag(step) > 2 * PACE) head = add(prev, mul(norm(step), 2 * PACE));
        c.segments[0] = head;
        const wave = (profile.length / 2) * Math.PI;
        for (let i = 1; i < profile.length; i++) {
          step = sub(c.segments[i - 1], c.segments[i]);
          step = add(step, mul(ortho(step), (Math.sin(clock / c.period + i * wave + c.phase) * eff * 1.25 * i) / profile.length));
          c.segments[i] = sub(c.segments[i - 1], mul(norm(step), c.size));
        }
        c.shape = c.segments;
        c.sway = Math.sin(clock / c.period + profile.length * wave + c.phase) * eff;
      }
    },
    translate(c, jump) {
      for (const p of c.segments) {
        p.x += jump.x;
        p.y += jump.y;
      }
      if (c.shape !== c.segments) {
        for (const p of c.shape) {
          p.x += jump.x;
          p.y += jump.y;
        }
      }
    },
    bodyLength(c) {
      return ((profile.length - 1) * c.size) / 2;
    },
    draw(dc) {
      const { ctx, creature: c, shadowPass, lift } = dc;
      const s = lift ? c.shape.map(lift) : c.shape;
      const depthScale = 1 - 0.1 * Math.max(0, c.z - 0.35);
      const scale = sizeMult * (1 - 0.25 * c.tuck) * depthScale;
      const prevAlpha = ctx.globalAlpha;
      if (c.tuck > 0.001) ctx.globalAlpha = prevAlpha * (1 - 0.55 * c.tuck);

      for (const f of underFins) {
        if (f.paired === false) drawFin(dc, s, f, (f.side ?? 1) > 0);
        else {
          drawFin(dc, s, f, true);
          drawFin(dc, s, f, false);
        }
      }
      if (opts.tail) drawTail(dc, s, opts.tail);
      drawOutline(dc, s, scale, c.pattern.baseColor);

      if (!shadowPass) {
        if (opts.headEnd && c.pattern.headColor) {
          drawOutline(dc, s, scale, c.pattern.headColor, opts.headEnd);
        }
        if (c.pattern.drawMarkings) {
          ctx.save();
          ctx.clip();
          c.pattern.drawMarkings(ctx, makeUV(s, c, scale), dc.color, c);
          ctx.restore();
        }
      }

      if (opts.dorsal) drawDorsal(dc, s, opts.dorsal);
      for (const f of overFins) {
        if (f.paired === false) drawFin(dc, s, f, (f.side ?? 1) > 0);
        else {
          drawFin(dc, s, f, true);
          drawFin(dc, s, f, false);
        }
      }

      ctx.shadowBlur = 0;
      if (c.tuck > 0.001) ctx.globalAlpha = prevAlpha;
    },
  };
}
