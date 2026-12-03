// Winged / mobuliform body rig for manta rays and eagle rays: diamond swept pectoral wings that
// flap, hinged at the body's edge and curling up and down in an arc, tips lagging (seen from above:
// foreshortened at the top and bottom of each stroke, wider raised, lighter as they rise), optional
// cephalic horn lobes, and a passive trailing whip tail.
import { add, mul, norm, ortho, parseRgba, sub } from '../math.ts';
import { PACE } from '../behaviors.ts';
import { advanceBeat } from './spine.ts';
import type { BodyRig, Creature, RigDrawContext } from '../types.ts';
import type { Vec2 } from '../../engine/world.ts';

export interface WingedRigOptions {
  /** Half-wingspan in multiples of `creature.size`. */
  wingspan: number;
  /** Disc length (snout to tail base) in multiples of `creature.size`. */
  chord: number;
  /** Passive whip tail segment count. */
  tailSegments?: number;
  /** Tail segment length in multiples of `creature.size`. */
  tailStep?: number;
  /** Tail thickness in multiples of `creature.size` (default 0.22). */
  tailWidth?: number;
  /** Manta ray cephalic horn lobes flanking the wide mouth. */
  cephalicLobes?: boolean;
  /** How far the wingtips foreshorten at the top and bottom of a stroke (0..0.28): the flap's height. */
  flapDepth?: number;
  /** Chord-wise phase lag across the wing (radians). */
  chordWave?: number;
  /**
   * Right half of the disc's outline as [u, v] points (u: 0 snout .. 1 tail base, v: 0 midline .. 1
   * wingtip), from the snout round the wingtip to the tail base. Default: manta (with cephalicLobes) or eagle ray.
   */
  outline?: readonly (readonly [number, number])[];
}

export function wingedRig(opts: WingedRigOptions): BodyRig {
  const tailN = opts.tailSegments ?? 9;
  const tailStep = opts.tailStep ?? 0.95;
  const flapDepth = opts.flapDepth ?? 0.16;
  const chordWave = opts.chordWave ?? 2.3;
  const rightLead: readonly (readonly [number, number])[] = opts.outline ?? (opts.cephalicLobes
    ? [
        [0.08, 0.0],
        [0.08, 0.11],
        [-0.08, 0.16], // right cephalic horn tip
        [-0.06, 0.21],
        [0.06, 0.22],
        [0.16, 0.52],
        [0.34, 0.88],
        [0.44, 1.0], // right wingtip
        [0.54, 0.88],
        [0.7, 0.54],
        [0.84, 0.24],
        [0.98, 0.12], // pelvic fin flare
        [1.04, 0.04],
        [0.96, 0.0],
      ]
    : [
        [-0.06, 0.0], // pointed eagle-ray snout
        [0.08, 0.16],
        [0.2, 0.52],
        [0.38, 0.9],
        [0.48, 1.0],
        [0.58, 0.86],
        [0.74, 0.5],
        [0.88, 0.2],
        [0.98, 0.0],
      ]);
  const tipU = rightLead.reduce((tip, p) => (p[1] > tip[1] ? p : tip))[0];
  const hinge = 0.24; // the wing flaps from here out; the head and body stay put
  const bend = Math.sqrt(6 * flapDepth); // tip angle (rad) at the top of a stroke, for that foreshortening
  const rise = (1 - hinge) * (1 - Math.cos(bend)) / bend; // the tip's height then, in half-spans

  return {
    kind: 'winged',
    init(c) {
      // segments[0] = center of disc, segments[1..tailN] = trailing whip tail starting behind disc.
      const tailBase = sub(c, mul(c.heading, opts.chord * 0.45 * c.size));
      c.segments = [
        { x: c.x, y: c.y },
        ...Array.from({ length: tailN }, (_, i) => sub(tailBase, mul(c.heading, i * tailStep * c.size))),
      ];
      c.shape = c.segments;
    },
    stepKinematics(c, nowMs, drift, world) {
      for (const seg of c.segments) {
        seg.x += drift.x;
        seg.y += drift.y;
      }
      const clock = advanceBeat(c, nowMs * PACE, world);
      c.sway = clock / c.period + c.phase; // store continuous wing phase in `sway`

      const s = c.segments;
      s[0] = { x: c.x, y: c.y };
      const tailRoot = sub(c, mul(c.heading, opts.chord * 0.48 * c.size));
      s[1] = tailRoot;
      const stepLen = tailStep * c.size;
      for (let i = 2; i < s.length; i++) {
        const d = sub(s[i - 1], s[i]);
        s[i] = sub(s[i - 1], mul(norm(d), stepLen));
      }
      c.shape = s;
    },
    translate(c, jump) {
      for (const p of c.segments) {
        p.x += jump.x;
        p.y += jump.y;
      }
    },
    bodyLength(c) {
      return (opts.chord * 0.65 + tailN * tailStep * 0.5) * c.size;
    },
    draw(dc: RigDrawContext) {
      const { ctx, creature: c, shadowPass, lift } = dc;
      const depthScale = 1 - 0.12 * Math.max(0, c.z - 0.3);
      const S = c.size * depthScale;
      const center = lift ? lift(c.shape[0]) : c.shape[0];
      const f = c.heading; // forward
      const r = ortho(f); // right
      const beat = c.sway;

      // A station `a` (0 midline .. 1 tip) of the wing at chord `u`, mid-flap: [reach out, height], in
      // half-spans. Out from the hinge the wing curls in an arc, bending more toward the tip, which lags.
      const flex = (u: number, a: number): [number, number] => {
        if (a <= hinge) return [a, 0];
        const s = (a - hinge) / (1 - hinge);
        const k = bend * Math.sin(beat - chordWave * u - s);
        const [x, h] = Math.abs(k) < 1e-4 ? [s, 0.5 * k * s * s] : [Math.sin(k * s) / k, (1 - Math.cos(k * s)) / k];
        return [hinge + (1 - hinge) * x, (1 - hinge) * h];
      };
      const at = (u: number, v: number): Vec2 => {
        // u: 0 snout -> 1 tail base; v: -1 left tip .. +1 right tip
        const along = (0.45 - u) * opts.chord * S;
        const [reach, h] = flex(u, Math.abs(v));
        const across = Math.sign(v) * reach * (1 + 0.3 * h) * opts.wingspan * S; // raised, nearer the eye
        const pt = {
          x: center.x + f.x * along + r.x * across,
          y: center.y + f.y * along + r.y * across,
        };
        return lift ? lift(pt) : pt;
      };

      // 1. Passive trailing whip tail.
      const tailPts = lift ? c.shape.slice(1).map(lift) : c.shape.slice(1);
      if (tailPts.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(tailPts[0].x, tailPts[0].y);
        for (let i = 1; i < tailPts.length; i++) ctx.lineTo(tailPts[i].x, tailPts[i].y);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = dc.color(c.pattern.finColor);
        ctx.lineWidth = Math.max(1, (opts.tailWidth ?? 0.22) * S);
        ctx.stroke();
      }

      // 2. Swept diamond pectoral disc outline (smooth curved leading & trailing edges).
      const buildWingPath = () => {
        const leftSide: [number, number][] = rightLead
          .slice(1, -1)
          .reverse()
          .map(([u, v]) => [u, -v]);
        const pts = [...rightLead, ...leftSide].map(([u, v]) => at(u, v));
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const cur = pts[i];
          const mx = 0.5 * (prev.x + cur.x);
          const my = 0.5 * (prev.y + cur.y);
          ctx.quadraticCurveTo(prev.x, prev.y, mx, my);
        }
        ctx.closePath();
      };

      buildWingPath();
      const baseCol = dc.color(c.pattern.baseColor);
      ctx.fillStyle = baseCol;
      ctx.shadowColor = baseCol;
      ctx.shadowBlur = !shadowPass ? c.glow : 0;
      ctx.fill();

      if (!shadowPass) {
        ctx.save();
        ctx.clip();
        ctx.shadowBlur = 0;

        // Clipped surface markings (manta shoulder chevrons or eagle ray spots).
        if (c.pattern.drawMarkings) {
          c.pattern.drawMarkings(ctx, at, dc.color, c);
        }

        // The wings catch more light as they rise toward the surface and fall into shade as they drop.
        const up = flex(tipU, 1)[1] / rise; // -1 bottom of the stroke .. 1 top
        const [br, bg, bb] = parseRgba(baseCol);
        const tone = (ch: number) => Math.round(up > 0 ? ch + (255 - ch) * 0.4 * up : ch * (1 + 0.55 * up));
        for (const side of [1, -1]) {
          const [from, to] = [at(tipU, hinge * side), at(tipU, side)];
          const shade = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
          shade.addColorStop(0, `rgba(${br},${bg},${bb},0)`);
          shade.addColorStop(1, `rgba(${tone(br)},${tone(bg)},${tone(bb)},${0.75 * Math.abs(up)})`);
          ctx.fillStyle = shade;
          const R = (opts.wingspan + opts.chord) * S; // the clip keeps it on the disc; before the hinge it's clear
          ctx.fillRect(center.x - R, center.y - R, 2 * R, 2 * R);
        }

        // Subtle central spine ridge sliver.
        ctx.beginPath();
        const r0 = at(0.16, 0);
        const r1 = at(0.92, 0);
        ctx.moveTo(r0.x, r0.y);
        ctx.lineTo(r1.x, r1.y);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
        ctx.lineWidth = Math.max(1.2, 0.18 * S);
        ctx.stroke();

        ctx.restore();
      }
      ctx.shadowBlur = 0;
    },
  };
}
