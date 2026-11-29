// Dorso-ventral fluke rig for whales and orcas: wide stately turning spine (zero lateral wag),
// sculpted pectoral flippers, and vertical tail-fluke foreshortening + pitch shading seen from above.
import { add, lerpV, mul, norm, ortho, parseRgba, sub } from '../math.ts';
import { PACE } from '../behaviors.ts';
import { advanceBeat } from './spine.ts';
import type { BodyRig, Creature, RigDrawContext } from '../types.ts';
import type { Vec2 } from '../../engine/world.ts';

export interface FlukeRigOptions {
  profile: readonly number[];
  sizeMult?: number;
  /** Pectoral flipper attachment index, span, and chord (long scalloped for humpbacks, paddles for orcas). */
  flipper: {
    at: number;
    span: number; // multiples of `size`
    chord: number;
    sweep: number; // backward sweep in multiples of `size`
    scalloped?: boolean;
  };
  /** Crescent tail fluke width & chord (multiples of `size`). */
  fluke: {
    span: number;
    chord: number;
  };
  /** Small dorsal fin / hump ridge. */
  dorsal?: {
    from: number;
    widths: readonly number[];
  };
}

export function flukeRig(opts: FlukeRigOptions): BodyRig {
  const profile = opts.profile;
  const sizeMult = opts.sizeMult ?? 1.45;

  const drawFlipper = (dc: RigDrawContext, s: Vec2[], side: 1 | -1, S: number) => {
    const { ctx, creature: c, shadowPass } = dc;
    const at = Math.min(opts.flipper.at, s.length - 2);
    const back = norm(sub(s[at + 1], s[at]));
    const out = mul(ortho(back), -side); // perpendicular outward
    const root = s[at];
    const span = opts.flipper.span * S;
    const chord = opts.flipper.chord * S;
    const sweep = opts.flipper.sweep * S;

    const p0 = add(root, mul(back, -0.25 * chord));
    const leadMid = add(add(root, mul(out, 0.55 * span)), mul(back, 0.25 * sweep));
    const tip = add(add(root, mul(out, span)), mul(back, sweep));
    const trailMid = add(add(root, mul(out, 0.55 * span)), mul(back, 0.65 * sweep + chord));
    const p1 = add(root, mul(back, 0.9 * chord));

    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.quadraticCurveTo(leadMid.x, leadMid.y, tip.x, tip.y);
    ctx.quadraticCurveTo(trailMid.x, trailMid.y, p1.x, p1.y);
    ctx.closePath();
    const col = dc.color(c.pattern.finColor);
    ctx.fillStyle = col;
    ctx.shadowColor = col;
    ctx.shadowBlur = !shadowPass ? c.glow : 0;
    ctx.fill();
  };

  const drawFlukes = (dc: RigDrawContext, s: Vec2[], S: number, strokePhase: number) => {
    const { ctx, creature: c, shadowPass } = dc;
    const base = s[s.length - 1];
    const back = norm(sub(base, s[s.length - 2]));
    const side = ortho(back);

    // Vertical fluke stroke seen top-down: chord foreshortens as the tail sweeps up/down.
    const liftSin = Math.sin(strokePhase);
    const foreshorten = 0.56 + 0.44 * Math.abs(Math.cos(strokePhase));
    const span = opts.fluke.span * S * (0.94 + 0.06 * Math.abs(Math.cos(strokePhase)));
    const chord = opts.fluke.chord * S * foreshorten;
    const tipBack = chord * (1.05 + 0.22 * liftSin);

    const notch = add(base, mul(back, chord * 0.68));
    const lTip = add(add(base, mul(back, tipBack)), mul(side, span));
    const rTip = add(add(base, mul(back, tipBack)), mul(side, -span));
    const lLead = add(add(base, mul(back, chord * 0.28)), mul(side, span * 0.64));
    const rLead = add(add(base, mul(back, chord * 0.28)), mul(side, -span * 0.64));
    const lTrail = add(add(base, mul(back, chord * 0.88)), mul(side, span * 0.44));
    const rTrail = add(add(base, mul(back, chord * 0.88)), mul(side, -span * 0.44));

    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.quadraticCurveTo(lLead.x, lLead.y, lTip.x, lTip.y);
    ctx.quadraticCurveTo(lTrail.x, lTrail.y, notch.x, notch.y);
    ctx.quadraticCurveTo(rTrail.x, rTrail.y, rTip.x, rTip.y);
    ctx.quadraticCurveTo(rLead.x, rLead.y, base.x, base.y);
    ctx.closePath();

    let col = dc.color(c.pattern.baseColor);
    if (!shadowPass) {
      // Subtle pitch tint on the fluke plane during upstroke vs downstroke.
      const [r, g, b] = parseRgba(col);
      const d = Math.round(14 * liftSin);
      col = `rgb(${Math.min(255, Math.max(0, r + d))},${Math.min(255, Math.max(0, g + d))},${Math.min(255, Math.max(0, b + d))})`;
    }
    ctx.fillStyle = col;
    ctx.fill();
  };

  return {
    kind: 'fluke',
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
      const stroke = clock / c.period + c.phase;
      c.sway = stroke;

      const s = c.segments;
      s[0] = { x: c.x, y: c.y };
      // Stiffly follow the head's path along wide turns; caudal segments foreshorten slightly with vertical beat.
      const tailCompress = 0.86 + 0.14 * Math.abs(Math.cos(stroke));
      for (let i = 1; i < s.length; i++) {
        const u = i / (s.length - 1);
        const segLen = c.size * (u > 0.62 ? 1 - (1 - tailCompress) * ((u - 0.62) / 0.38) : 1);
        s[i] = sub(s[i - 1], mul(norm(sub(s[i - 1], s[i])), segLen));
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
      return ((profile.length + opts.fluke.chord) * c.size) / 2;
    },
    draw(dc: RigDrawContext) {
      const { ctx, creature: c, shadowPass, lift } = dc;
      const s = lift ? c.shape.map(lift) : c.shape;
      const depthScale = 1 - 0.16 * Math.max(0, c.z - 0.2);
      const S = c.size * depthScale;
      const scale = sizeMult * depthScale;

      // 1. Pectoral flippers beneath the body.
      drawFlipper(dc, s, 1, S);
      drawFlipper(dc, s, -1, S);

      // 2. Dorso-ventral crescent tail flukes.
      drawFlukes(dc, s, S, c.sway);

      // 3. Broad smooth cetacean body outline (rounded rostrum tip).
      const snoutDir = norm(sub(s[0], s[1]));
      const snoutSide = ortho(snoutDir);
      const snoutTip = add(s[0], mul(snoutDir, 0.45 * c.size * scale));
      const r1 = add(s[1], mul(ortho(sub(s[0], s[1])), profile[1] * c.size * scale));
      const l1 = add(s[1], mul(ortho(sub(s[1], s[0])), profile[1] * c.size * scale));
      const rc = add(snoutTip, mul(snoutSide, profile[0] * c.size * scale * 0.95));
      const lc = add(snoutTip, mul(snoutSide, -profile[0] * c.size * scale * 0.95));

      ctx.beginPath();
      ctx.moveTo(snoutTip.x, snoutTip.y);
      ctx.quadraticCurveTo(rc.x, rc.y, r1.x, r1.y);
      for (let i = 2; i < profile.length; i++) {
        const p = add(s[i], mul(ortho(sub(s[i - 1], s[i])), profile[i] * c.size * scale));
        ctx.lineTo(p.x, p.y);
      }
      for (let i = profile.length - 1; i >= 2; i--) {
        const p = add(s[i], mul(ortho(sub(s[i], s[i - 1])), profile[i] * c.size * scale));
        ctx.lineTo(p.x, p.y);
      }
      ctx.lineTo(l1.x, l1.y);
      ctx.quadraticCurveTo(lc.x, lc.y, snoutTip.x, snoutTip.y);
      ctx.closePath();
      const bodyCol = dc.color(c.pattern.baseColor);
      ctx.fillStyle = bodyCol;
      ctx.shadowColor = bodyCol;
      ctx.shadowBlur = !shadowPass ? c.glow : 0;
      ctx.fill();

      // 4. Clipped dorsal markings (ridge highlight or orca patches).
      if (!shadowPass && c.pattern.drawMarkings) {
        const bodyUV = (u: number, v: number): Vec2 => {
          const f = Math.min(Math.max(u, 0), 1) * (s.length - 1);
          const i = Math.min(Math.floor(f), s.length - 2);
          const t = f - i;
          const width = (profile[i] * (1 - t) + profile[i + 1] * t) * c.size * scale;
          return add(lerpV(s[i], s[i + 1], t), mul(ortho(sub(s[i], s[i + 1])), v * width));
        };
        ctx.save();
        ctx.clip();
        c.pattern.drawMarkings(ctx, bodyUV, dc.color, c);
        ctx.restore();
      }

      // 5. Dorsal fin / hump sliver (toned darker than body, independent of pale pectoral flippers).
      if (opts.dorsal) {
        const widths = opts.dorsal.widths;
        const edge = (i: number, k: number) => {
          const idx = Math.min(s.length - 1, opts.dorsal!.from + i);
          return add(s[idx], mul(ortho(sub(s[idx - 1], s[idx])), k * widths[i] * S));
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
        const [r, g, b] = parseRgba(bodyCol);
        ctx.fillStyle = shadowPass ? '#000' : `rgb(${Math.max(0, r - 18)},${Math.max(0, g - 18)},${Math.max(0, b - 18)})`;
        ctx.fill();
      }
      ctx.shadowBlur = 0;
    },
  };
}
