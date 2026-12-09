// Lateral-spine body rig: powers schooling reef fish, damselfish, koi, salmon, reef sharks,
// whale sharks, leopard sharks, and eels with exact flat-vector silhouettes & UV pattern clipping.
import { add, clamp, dot, lerpV, mag, mul, norm, ortho, sub } from '../math.ts';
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
  marked?: boolean; // the pattern's fin markings on it (whale shark pectorals)
  fold?: number; // swings back about its root by up to this angle (radians), toward flush, as the fish speeds up (marlin)
  crescent?: boolean; // swept-back curved sickle/crescent pectoral fin (bluefin trevally)
  shape?: readonly number[];
}

const FOLD = [0.55, 0.95];
const FOLD_EASE = 400;

export interface TailSpec {
  length: number; // in segment lengths
  width: number;
  shape?: 'forked' | 'lunate';
}

export interface DorsalSpec {
  from: number; // starting spine index
  widths: readonly number[];
  /**
   * A sail (marlin): it lies over toward the inside of the body's bend, all the way at this bend (radians),
   * edge-on when straight, and folds flush as the fish speeds up.
   */
  sail?: number;
}

export interface SpineRigOptions {
  profile: readonly number[];
  sizeMult?: number;
  gait: 'headLead' | 'wave';
  neck?: number;
  headSwing?: number; // in multiples of `creature.size`
  headEnd?: number; // segment count for two-tone head overlay (salmon)
  roundSnout?: boolean; // a rounded nose (leopard shark), broad and flat on a wide head (whale shark), instead of a point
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

  // How far folding fins (FinSpec.fold, a sail) stand out: fully up to FOLD[0] of top speed, flush by
  // FOLD[1]. A sail also leans (-1..1) toward the inside of the turn, from the body's path (not its
  // beat). Both ease over ~FOLD_EASE ms so they sweep rather than snap.
  const folds = !!opts.fins?.some((f) => f.fold) || !!opts.dorsal?.sail;
  const easeFolds = (c: Creature, nowMs: number) => {
    const t = clamp((mag(c.v) / c.speed - FOLD[0]) / (FOLD[1] - FOLD[0]), 0, 1);
    const target = { spread: 1 - t * t * (3 - 2 * t), lean: 0 };
    const d = opts.dorsal;
    if (d?.sail) {
      const s = c.segments;
      const at = (i: number) => s[Math.min(s.length - 1, d.from + i)];
      const [front, back] = [sub(at(0), at(d.widths.length >> 1)), sub(at(d.widths.length >> 1), at(d.widths.length - 1))];
      target.lean = Math.tanh(Math.atan2(back.x * front.y - back.y * front.x, dot(back, front)) / d.sail);
    }
    const last = c.state.foldMs as number | undefined;
    const k = last === undefined ? 1 : 1 - Math.exp(-Math.max(0, nowMs - last) / FOLD_EASE);
    for (const key of ['spread', 'lean'] as const) {
      const was = c.state[key] as number | undefined;
      c.state[key] = was === undefined ? target[key] : was + (target[key] - was) * k;
    }
    c.state.foldMs = nowMs;
  };
  const spread = (c: Creature) => (c.state.spread as number | undefined) ?? 1;

  const drawFin = (dc: RigDrawContext, s: Vec2[], fin: FinSpec, left: boolean) => {
    const { ctx, creature: c, shadowPass } = dc;
    const shape = fin.shape ?? DEFAULT_FIN_SHAPE;
    const at = Math.min(fin.at, s.length - 1);
    const back = norm(sub(s[at], s[at - 1]));
    const side = mul(ortho(back), left ? 1 : -1);
    const [len, w] = [c.size * fin.length, c.size * fin.width];
    // A point `a` fin lengths back and `b` widths out from the spine; a folding fin swings back about its root.
    const turn = fin.fold ? fin.fold * (1 - spread(c)) : 0;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const root = add(s[at], mul(side, shape[0] * w));
    const place = (a: number, b: number) => {
      const [x, y] = [a * len, (b - shape[0]) * w];
      return add(root, add(mul(back, x * cos + y * sin), mul(side, y * cos - x * sin)));
    };
    ctx.beginPath();
    if (fin.crescent) {
      // Swept-back sickle/crescent pectoral fin with arched leading edge and concave trailing edge.
      const leadCtrl = place(0.9, 0.96);
      const tip = place(4.6, 1.0);
      const trailCtrl = place(2.1, 0.42);
      const rearRoot = place(1.65, 0.08);
      ctx.moveTo(s[at].x, s[at].y);
      ctx.quadraticCurveTo(leadCtrl.x, leadCtrl.y, tip.x, tip.y);
      ctx.quadraticCurveTo(trailCtrl.x, trailCtrl.y, rearRoot.x, rearRoot.y);
      ctx.closePath();
    } else {
      ctx.moveTo(s[at].x, s[at].y);
      for (let m = 0; m < shape.length; m++) {
        const p = place(m, shape[m]);
        ctx.lineTo(p.x, p.y);
      }
      const tip = place(shape.length - 2, 0.35);
      ctx.lineTo(tip.x, tip.y);
      ctx.closePath();
    }
    ctx.fillStyle = dc.color(c.pattern.finColor);
    ctx.shadowColor = dc.color(c.pattern.baseColor);
    ctx.shadowBlur = !shadowPass && c.glow > 0 ? 2 : 0;
    ctx.fill();
    if (fin.marked && !shadowPass && c.pattern.drawFinMarkings) {
      const reach = shape.length - 1;
      ctx.save();
      ctx.clip();
      c.pattern.drawFinMarkings(ctx, (a, b) => place(a * reach, b), dc.color, c);
      ctx.restore();
    }
  };

  const drawTail = (dc: RigDrawContext, s: Vec2[], tail: TailSpec) => {
    const { ctx, creature: c } = dc;
    const base = s[s.length - 1];
    const toward = sub(s[s.length - 2], base);
    const back = norm(mul(toward, -1));
    const across = ortho(toward);
    const tailCss = dc.color(c.pattern.tailColor ?? c.pattern.finColor);
    if (tail.shape === 'lunate') {
      // Swept crescent caudal fin (whale shark / tuna / parrotfish).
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
      ctx.fillStyle = tailCss;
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
      ctx.fillStyle = tailCss;
      ctx.fill();
    }
  };

  const drawDorsal = (dc: RigDrawContext, s: Vec2[], dorsal: DorsalSpec) => {
    const { ctx, creature: c } = dc;
    const widths = dorsal.widths;
    const at = (i: number) => Math.min(s.length - 1, dorsal.from + i);
    const lean = dorsal.sail ? ((c.state.lean as number | undefined) ?? 0) * spread(c) : 0;
    // k = ±1 the two edges; a sail's are its folded ridge and its free edge, out on the bend's inside.
    const edge = (i: number, k: number) => {
      const idx = at(i);
      const w = widths[i] * c.size;
      const off = !dorsal.sail ? k * w : k > 0 ? Math.max(0.04 * w, lean * w) : Math.min(-0.04 * w, lean * w);
      return add(s[idx], mul(ortho(sub(s[idx - 1], s[idx])), off));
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
    ctx.fillStyle = dc.color(c.pattern.dorsalColor ?? c.pattern.finColor);
    ctx.fill();
  };

  const drawOutline = (dc: RigDrawContext, s: Vec2[], scale: number, fillCss: string, end = profile.length) => {
    const { ctx, creature: c, shadowPass } = dc;
    const edge = (i: number, k: number) => add(s[i], mul(ortho(sub(s[i - 1], s[i])), k * profile[i] * c.size * scale));
    ctx.beginPath();
    if (opts.roundSnout) {
      // From one side of the head round through the snout's tip to the other.
      const [r, l, fwd] = [edge(1, -1), edge(1, 1), mul(sub(s[0], s[1]), 4 / 3)];
      ctx.moveTo(r.x, r.y);
      ctx.bezierCurveTo(r.x + fwd.x, r.y + fwd.y, l.x + fwd.x, l.y + fwd.y, l.x, l.y);
    } else ctx.moveTo(s[0].x, s[0].y);
    for (let i = opts.roundSnout ? 2 : 1; i < end; i++) {
      const p = edge(i, 1);
      ctx.lineTo(p.x, p.y);
    }
    for (let i = end - 1; i > 0; i--) {
      const p = edge(i, -1);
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
      // The body trails along the head's path and a wave runs down it, the same at a crawl as at a dash.
      // 'wave' (long fish) keeps the forebody still and whips the tail; 'headLead' (small, deep-bodied
      // reef fish) flexes all of it, the head yawing too: [head, tail] sway in amplitudes, k the wave's lag.
      const [head, tailAmp, k] = opts.gait === 'headLead' ? [0.4, 1.6, 6] : [0.06, 1, 5.6];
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
        const tail = (head + (tailAmp - head) * u * u) * Math.sin(beat - k * u);
        const fore = u < 0.6 && front ? front * (1 - u / 0.6) ** 1.5 * Math.sin(beat - k + Math.PI) : 0;
        return add(p, mul(side, c.amplitude * eff * (tail + fore)));
      });
      const neckPt = c.shape[neck];
      const snout = sub(c.shape[0], neckPt);
      for (let i = 1; i < neck; i++) {
        c.shape[i] = add(neckPt, mul(snout, (neck - i) / neck));
      }
      c.sway = Math.cos(beat - k) * eff;
      if (folds) easeFolds(c, nowMs);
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

      const fin = (f: FinSpec) => {
        for (const left of f.paired === false ? [(f.side ?? 1) > 0] : [true, false]) drawFin(dc, s, f, left);
      };
      underFins.forEach(fin);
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
      overFins.forEach(fin);

      ctx.shadowBlur = 0;
      if (c.tuck > 0.001) ctx.globalAlpha = prevAlpha;
    },
  };
}
