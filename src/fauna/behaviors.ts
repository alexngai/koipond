// Composable steering & vertical depth behaviors for fauna blueprints.
import { add, clamp, dist, dot, lerpV, mag, mul, norm, rand, rotate, sub } from './math.ts';
import type { BehaviorContext, BehaviorRule, Creature } from './types.ts';
import type { HabitatKind, Vec2 } from '../engine/world.ts';

const HOLD_PHASE = Math.random() * 6.283;
export const PACE = 1.69; // 1.3 x 1.3 (matches legacy swim speed scaling)

function steerToward(c: Creature, target: Vec2, scale: number, toward: boolean) {
  const d = dist(c, target);
  if (d >= c.eyesight) return;
  const k = scale * ((c.eyesight - d) / c.eyesight) * (toward ? 1 : -1);
  c.acc = add(c.acc, { x: (target.x - c.x) * k, y: (target.y - c.y) * k }, 1 - c.momentum);
}

/** Smooth minimum of real water depth and rounded screen edges (so edge corners push back to sea). */
export function effectiveSeaDepth(c: Creature, x: number, y: number, ctx: BehaviorContext): number {
  const [w, h, round] = [ctx.width, ctx.height, 150];
  const [dx, dy] = [Math.min(x, w - x), Math.min(y, h - y)];
  const edge = (dx < round && dy < round ? round - Math.hypot(round - dx, round - dy) : Math.min(dx, dy)) / 30;
  const d = ctx.world.depth(x, y);
  const k = Math.max(1 - Math.abs(d - edge), 0);
  return Math.min(d, edge) - 0.25 * k * k;
}

export const behaviors = {
  /** Boids schooling: distance-weighted cohesion, alignment, and personal-space separation. */
  flock(opts: {
    personalSpace: number;
    flockDistance: number;
    matchVelFactor: number;
    separationScale: number;
    /** Defaults to matching the creature's own species id. */
    matchTag?: string;
  }): BehaviorRule {
    return {
      kind: 'flock',
      step(c, ctx) {
        const center = { x: 0, y: 0 };
        const vel = { x: 0, y: 0 };
        let n = 0;
        const { all, selfIndex } = ctx;
        for (let i = 0; i < all.length; i++) {
          if (i === selfIndex) continue;
          const o = all[i];
          const same = opts.matchTag ? o.tags.has(opts.matchTag) : o.species.id === c.species.id;
          if (!same) continue;
          const d = dist(c, o);
          if (d >= c.eyesight) continue;
          const w = 1 - d / c.eyesight;
          center.x += o.x * w;
          center.y += o.y * w;
          vel.x += o.v.x * w;
          vel.y += o.v.y * w;
          n += w;
          const room = opts.personalSpace + c.size;
          if (d < room) {
            c.acc = add(c.acc, mul(norm(sub(c, o)), opts.separationScale * room * (1 - d / room)), 1 - c.momentum);
          }
        }
        if (n > 0) {
          const cohesion = { x: (center.x / n - c.x) / opts.flockDistance, y: (center.y / n - c.y) / opts.flockDistance };
          const alignment = { x: (vel.x / n - c.v.x) / opts.matchVelFactor, y: (vel.y / n - c.v.y) / opts.matchVelFactor };
          c.acc = add(c.acc, add(cohesion, alignment), 1 - c.momentum);
        }
      },
    };
  },

  /** Steer toward nearby creatures matching any tag in `preyTags` (sets `alarmed` while hunting). */
  predatorChase(opts: { preyTags: readonly string[]; scale?: number }): BehaviorRule {
    return {
      kind: 'predatorChase',
      step(c, ctx) {
        const scale = opts.scale ?? 1;
        for (let i = 0; i < ctx.all.length; i++) {
          if (i === ctx.selfIndex) continue;
          const o = ctx.all[i];
          if (!opts.preyTags.some((tag) => o.tags.has(tag))) continue;
          if (dist(c, o) >= c.eyesight) continue;
          steerToward(c, o, scale, true);
          c.alarmed = true;
        }
      },
    };
  },

  /** Flee from predators matching `threatTags` and/or the user's cursor. */
  flee(opts: { threatTags?: readonly string[]; threatScale?: number; pointerScale?: number } = {}): BehaviorRule {
    return {
      kind: 'flee',
      step(c, ctx) {
        const threatScale = opts.threatScale ?? 1;
        const pointerScale = opts.pointerScale ?? 20;
        if (opts.threatTags?.length) {
          for (let i = 0; i < ctx.all.length; i++) {
            if (i === ctx.selfIndex) continue;
            const o = ctx.all[i];
            if (!opts.threatTags.some((tag) => o.tags.has(tag))) continue;
            if (dist(c, o) >= c.eyesight) continue;
            steerToward(c, o, threatScale, false);
            c.alarmed = true;
          }
        }
        if (ctx.pointer && pointerScale > 0 && dist(ctx.pointer, c) < c.eyesight) {
          steerToward(c, ctx.pointer, pointerScale, false);
          c.alarmed = true;
        }
      },
    };
  },

  /** Gentle synchronized station-holding rhythm in flowing water (for non-salmon species). */
  holdCurrent(): BehaviorRule {
    return {
      kind: 'holdCurrent',
      step(c, ctx) {
        const strength = ctx.world.flowMeta.strength;
        if (!strength) return;
        const holding = Math.sin(ctx.nowMs / 4000 + c.x / 1250 + c.y / 1650 + HOLD_PHASE) > 0;
        c.hold += ((holding && !c.alarmed ? 1 : 0) - c.hold) * 0.05;
        c.v = mul(c.v, 1 - 0.9 * c.hold * strength);
      },
    };
  },

  /** Keeps creatures in water deeper than `c.wade` (m), turning smoothly along and out from shallows. */
  keepDepth(): BehaviorRule {
    return {
      kind: 'keepDepth',
      step(c, ctx) {
        if (!c.wade) return;
        const speed = mag(c.v);
        const dir = speed > 1e-3 ? mul(c.v, 1 / speed) : c.heading;
        const look = (3 * c.speed) / Math.max(c.angMomentum, 0.02);
        const near = (d: number, room: number) => {
          const k = clamp(1 - (d - c.wade) / room, 0, 1);
          return k * k * (3 - 2 * k);
        };
        let urgent = near(effectiveSeaDepth(c, c.x, c.y, ctx), 1);
        let at: Vec2 = c;
        for (const t of [0.25, 0.5, 0.75, 1]) {
          const p = add(c, dir, t * look);
          const k = near(effectiveSeaDepth(c, p.x, p.y, ctx), 1.5) * (1.15 - 0.4 * t);
          if (k > urgent) [urgent, at] = [k, p];
        }
        if (urgent <= 0) return;
        urgent = Math.min(1, urgent);
        const e = 12;
        const deeper = norm({
          x: effectiveSeaDepth(c, at.x + e, at.y, ctx) - effectiveSeaDepth(c, at.x - e, at.y, ctx),
          y: effectiveSeaDepth(c, at.x, at.y + e, ctx) - effectiveSeaDepth(c, at.x, at.y - e, ctx),
        });
        let along = { x: -deeper.y, y: deeper.x };
        if (dot(along, dir) < 0) along = mul(along, -1);
        const want = norm(add(mul(along, 1 - urgent), mul(deeper, urgent + 0.25)));
        const into = dot(c.acc, deeper);
        if (into < 0) c.acc = add(c.acc, deeper, -into * urgent);
        c.acc = add(c.acc, want, 0.3 * c.maxAccel * urgent);
        if (mag(c.acc) > c.maxAccel) c.acc = mul(norm(c.acc), c.maxAccel);
        c.state.keepDepthTurn = { want, urgent };
      },
    };
  },

  /** Resident reef/kelp behavior: hovers over a home habitat, dives & tucks in when danger approaches. */
  homeToHabitat(opts: {
    threatTags?: readonly string[];
    threatReach?: number;
    pointerReach?: number;
  } = {}): BehaviorRule {
    const threatTags = opts.threatTags ?? ['predator'];
    const threatReach = opts.threatReach ?? 120;
    const pointerReach = opts.pointerReach ?? 110;
    return {
      kind: 'homeToHabitat',
      init(c) {
        c.homed = true;
        c.state.spot = rand(0, 6.283);
        c.state.out = rand(0.15, 0.7);
        c.state.hiding = 0;
      },
      step(c, ctx) {
        const home = c.home;
        if (!home) return;
        const reach = 0.6 * home.r + threatReach;
        const danger =
          ctx.all.some((o) => o !== c && threatTags.some((t) => o.tags.has(t)) && dist(o, home) < reach) ||
          (ctx.pointer !== null && dist(ctx.pointer, home) < pointerReach);
        let hiding = (c.state.hiding as number) || 0;
        if (danger) hiding = Math.max(hiding, rand(1.5, 3.5));
        else hiding = Math.max(0, hiding - ctx.dt);
        c.state.hiding = hiding;
        const hidden = hiding > 0;
        const spot = ((c.state.spot as number) || 0) + 0.15 * ctx.dt * Math.sin(ctx.nowMs / 3000 + c.phase);
        c.state.spot = spot;
        const out = (c.state.out as number) || 0.4;
        const r = home.r * (hidden ? 0.18 : out);
        const to = sub({ x: home.x + r * Math.cos(spot), y: home.y + r * Math.sin(spot) }, c);
        const pace = c.speed * (hidden ? 1 : 0.55) * Math.min(1, Math.max(0.15, mag(to) / 40));
        const want = mul(norm(to), pace);
        c.acc = mul(sub(want, c.v), hidden ? 0.08 : 0.04);
        c.v = lerpV(c.v, want, hidden ? 0.2 : 0.08);
        const tucked = hidden && mag(to) < 0.3 * home.r;
        c.tuck += ((tucked ? 1 : 0) - c.tuck) * 0.06;
        c.cruise = tucked ? 0.05 : 0.25;
      },
    };
  },

  /** Stream salmon behavior: pushes upstream in cycles, avoids boulders, rests in boulder lees. */
  streamSwim(opts: { leeKind?: HabitatKind } = {}): BehaviorRule {
    const leeKind = opts.leeKind ?? 'lee';
    return {
      kind: 'streamSwim',
      step(c, ctx) {
        const flowMeta = ctx.world.flowMeta;
        if (!flowMeta.strength) return;
        const resting = Math.sin(ctx.nowMs / 5000 + c.x / 1500 + c.y / 1900 + HOLD_PHASE) > 0.15 && !c.alarmed;
        c.hold += ((resting ? 1 : 0) - c.hold) * 0.04;
        let lee: Vec2 | null = null;
        let best = 320;
        for (const r of ctx.world.habitats) {
          if (r.kind !== leeKind) continue;
          const d = dist(c, r);
          if (d < r.r + 30) c.v = add(c.v, mul(norm(sub(c, r)), 0.25 * (1 - d / (r.r + 30)) * c.speed));
          const spot = add(r, mul(flowMeta.downstream, 1.6 * r.r));
          const ahead = -dot(sub(spot, c), flowMeta.downstream);
          if (dist(c, spot) < best && ahead > -40) {
            best = dist(c, spot);
            lee = spot;
          }
        }
        const upstream = mul(flowMeta.downstream, -0.8 * c.speed);
        const toLee = lee && sub(lee, c);
        const stay = toLee ? mul(norm(toLee), Math.min(c.speed, 0.02 * mag(toLee))) : mul(c.v, 0.1);
        c.v = lerpV(c.v, lerpV(upstream, stay, c.hold), 0.08 * flowMeta.strength);
      },
    };
  },

  /** Pond koi behavior: graceful gliding/pushing, gentle wandering, and wide turns away from edges. */
  koiCruise(opts: { edgeMargin?: number } = {}): BehaviorRule {
    const edge = opts.edgeMargin ?? 100;
    return {
      kind: 'koiCruise',
      init(c) {
        c.state.pace = 0.6;
        c.state.dir = { ...c.heading };
      },
      step(c, ctx) {
        c.v = rotate(c.v, 0.006 * Math.sin(ctx.nowMs / 2300 + 3 * c.phase));
        const cruise = c.alarmed ? c.speed : c.speed * (0.75 + 0.2 * Math.sin(ctx.nowMs / 6000 + 5 * c.phase));
        const pace = ((c.state.pace as number) ?? 0.6) + (cruise - ((c.state.pace as number) ?? 0.6)) * 0.03;
        c.state.pace = pace;
        const bodyLen = c.species.rig.bodyLength(c) * 2;
        const radius = (c.alarmed ? 0.6 : 1.2) * bodyLen;
        const dir = (c.state.dir as Vec2) ?? c.heading;
        const ahead = add(c, dir, 2 * radius);
        const back = {
          x: +(ahead.x < edge) - +(ahead.x > ctx.width - edge),
          y: +(ahead.y < edge) - +(ahead.y > ctx.height - edge),
        };
        const to = back.x || back.y ? back : c.v;
        const most = (pace * PACE) / Math.max(radius, 20);
        const want = Math.atan2(dir.x * to.y - dir.y * to.x, dot(dir, to));
        const nextDir = rotate(dir, clamp(want, -most, most));
        c.state.dir = nextDir;
        c.v = mul(nextDir, pace);
      },
    };
  },

  /** Lazy meandering arcs for rays, whale sharks, and solitary cruisers. */
  wander(opts: { amplitude?: number; freq?: number; cruiseFactor?: number } = {}): BehaviorRule {
    const amp = opts.amplitude ?? 0.004;
    const freq = opts.freq ?? 3200;
    const cruiseFactor = opts.cruiseFactor ?? 0.85;
    return {
      kind: 'wander',
      step(c, ctx) {
        const swing = amp * Math.sin(ctx.nowMs / freq + 2.7 * c.phase);
        c.v = rotate(c.v, swing);
        const m = mag(c.v);
        const want = c.speed * cruiseFactor;
        if (m > 1e-4) c.v = mul(c.v, (m + (want - m) * 0.03) / m);
      },
    };
  },

  /** Slow vertical dive/ascend cycle through the water column, with optional surfacing rings. */
  diveCycle(opts: {
    zMin: number;
    zMax: number;
    periodSec: number;
    surfaceRing?: boolean;
    ringRadius?: number;
  }): BehaviorRule {
    return {
      kind: 'diveCycle',
      init(c) {
        c.state.divePhase = rand(0, Math.PI * 2);
        c.state.lastRingAt = -999;
      },
      step(c, ctx) {
        const ph = ((c.state.divePhase as number) ?? 0) + (ctx.dt * Math.PI * 2) / opts.periodSec;
        c.state.divePhase = ph;
        const t = 0.5 - 0.5 * Math.cos(ph); // 0 at peak surface, 1 at deepest
        c.zTarget = opts.zMin + (opts.zMax - opts.zMin) * t;
        c.z += (c.zTarget - c.z) * Math.min(1, ctx.dt * 1.2);

        if (opts.surfaceRing && c.z < 0.18) {
          const nowSec = ctx.nowMs / 1000;
          const last = (c.state.lastRingAt as number) ?? -999;
          if (nowSec - last > 5.5) {
            c.state.lastRingAt = nowSec;
            // Emit expanding blowhole ring + faint mist slightly ahead of center (rostrum/blowhole).
            const blow = add(c, c.heading, -c.size * 1.2);
            ctx.emitRing({
              x: blow.x,
              y: blow.y,
              life: 3.4,
              maxRadius: opts.ringRadius ?? c.size * 4.5,
              mist: true,
            });
          }
        }
      },
    };
  },

  /** Gentle curved traverse for periodic off-screen visitors (whales, manta squadrons). */
  visitorCruise(opts: { curve?: number } = {}): BehaviorRule {
    const curve = opts.curve ?? 0.0007;
    return {
      kind: 'visitorCruise',
      init(c) {
        c.state.curveSign = Math.random() < 0.5 ? 1 : -1;
      },
      step(c, ctx) {
        const sign = (c.state.curveSign as number) ?? 1;
        const turn = sign * curve * (0.6 + 0.4 * Math.sin(ctx.nowMs / 6000 + c.phase));
        c.v = rotate(c.v, turn);
        const m = mag(c.v);
        if (m > 1e-4) c.v = mul(c.v, c.speed / m);
      },
    };
  },
};
