// Composable steering & vertical depth behaviors for fauna blueprints.
import { add, clamp, dist, dot, lerpV, mag, mul, norm, rand, rotate, sub } from './math.ts';
import type { BehaviorContext, BehaviorRule, Creature } from './types.ts';
import type { HabitatKind, Vec2 } from '../engine/world.ts';

const HOLD_PHASE = Math.random() * 6.283;
export const PACE = 1.69; // 1.3 x 1.3 (matches legacy swim speed scaling)
const SWIRL = 0.6; // how much a bait ball mills round (vs edging off as one)

function steerToward(c: Creature, target: Vec2, scale: number, toward: boolean) {
  const d = dist(c, target);
  if (d >= c.eyesight) return;
  const k = scale * ((c.eyesight - d) / c.eyesight) * (toward ? 1 : -1);
  c.acc = add(c.acc, { x: (target.x - c.x) * k, y: (target.y - c.y) * k }, 1 - c.momentum);
}

/** Turns `c.v` toward `want` by at most `turn` rad and eases its speed toward `want`'s, never braking through zero to reverse. */
function steerVelocity(c: Creature, want: Vec2, turn: number, ease: number) {
  const speed = mag(c.v);
  const from = speed > 1e-3 ? mul(c.v, 1 / speed) : c.heading;
  const target = mag(want);
  const to = target > 1e-3 ? mul(want, 1 / target) : from;
  const a = Math.atan2(from.x * to.y - from.y * to.x, dot(from, to));
  c.v = mul(rotate(from, clamp(a, -turn, turn)), speed + (target - speed) * ease);
}

/** Smooth minimum of real water depth and rounded screen edges (so edge corners push back to sea). */
export function effectiveSeaDepth(_c: Creature, x: number, y: number, ctx: BehaviorContext): number {
  const d = ctx.world.depth(x, y);
  // Bounded channels with custom wrapBounds keep open upstream/downstream screen edges:
  // only the real land banks (negative/shallow depth) repel fauna.
  if (ctx.world.wrapBounds) return d;
  const [w, h, round] = [ctx.width, ctx.height, 150];
  const [dx, dy] = [Math.min(x, w - x), Math.min(y, h - y)];
  const edge = (dx < round && dy < round ? round - Math.hypot(round - dx, round - dy) : Math.min(dx, dy)) / 30;
  const k = Math.max(1 - Math.abs(d - edge), 0);
  return Math.min(d, edge) - 0.25 * k * k;
}

export const behaviors = {
  /**
   * Boids schooling: distance-weighted cohesion, alignment, and personal-space separation. Alignment
   * fades while the school is balled up (`baitBall`), so it can mill.
   */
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
        // The hot loop (every fish against every other): squared distances to reject, and plain sums.
        const center = { x: 0, y: 0 };
        const vel = { x: 0, y: 0 };
        const apart = { x: 0, y: 0 };
        let n = 0;
        const { all, selfIndex } = ctx;
        const sight = c.eyesight;
        const room = opts.personalSpace + c.size;
        for (let i = 0; i < all.length; i++) {
          if (i === selfIndex) continue;
          const o = all[i];
          const same = opts.matchTag ? o.tags.has(opts.matchTag) : o.species.id === c.species.id;
          if (!same) continue;
          const dx = c.x - o.x;
          const dy = c.y - o.y;
          const d2 = dx * dx + dy * dy;
          if (d2 >= sight * sight) continue;
          const d = Math.sqrt(d2);
          const w = 1 - d / sight;
          center.x += o.x * w;
          center.y += o.y * w;
          vel.x += o.v.x * w;
          vel.y += o.v.y * w;
          n += w;
          if (d < room && d > 0) {
            const push = (opts.separationScale * room * (1 - d / room)) / d;
            apart.x += dx * push;
            apart.y += dy * push;
          }
        }
        c.acc = add(c.acc, apart, 1 - c.momentum);
        if (n > 0) {
          const cohesion = { x: (center.x / n - c.x) / opts.flockDistance, y: (center.y / n - c.y) / opts.flockDistance };
          const match = (1 - 0.9 * ((c.state.ball as number) || 0)) / opts.matchVelFactor;
          const alignment = { x: (vel.x / n - c.v.x) * match, y: (vel.y / n - c.v.y) * match };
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

  /**
   * Schooling prey under attack: when a hunting threat (one whose `state.hunt` isn't 'roam') comes within
   * `alarm` px the alarm spreads through the school (fish within `gather` px), which pulls into a tight
   * ball, swirling round its middle all one way as it edges off away from the threat. Fish in a striker's
   * path dart aside off its line and let it through, then fall back in; it loosens a few seconds after the
   * threat has gone or given up.
   */
  baitBall(opts: { threatTags: readonly string[]; alarm?: number; gather?: number }): BehaviorRule {
    const alarm = opts.alarm ?? 320;
    const gather = opts.gather ?? 350;
    return {
      kind: 'baitBall',
      step(c, ctx) {
        // In one pass: the nearest hunting threat, and the school round it (its middle, which way it's
        // milling, how alarmed it is).
        let threat: Creature | undefined;
        let near = Infinity;
        let [x, y, vx, vy, turn, n, alarmed, votes] = [0, 0, 0, 0, 0, 0, 0, 0];
        for (const o of ctx.all) {
          if (o.species === c.species) {
            const [dx, dy] = [o.x - c.x, o.y - c.y];
            if (dx * dx + dy * dy > gather * gather) continue;
            x += o.x;
            y += o.y;
            vx += o.v.x;
            vy += o.v.y;
            turn += o.x * o.v.y - o.y * o.v.x;
            n++;
            votes += (o.state.mill as number) || 0;
            if (o !== c) alarmed = Math.max(alarmed, (o.state.ball as number) || 0);
          } else if (o.state.hunt !== 'roam' && opts.threatTags.some((t) => o.tags.has(t))) {
            const d = dist(c, o);
            if (d < near) [near, threat] = [d, o];
          }
        }
        // Alarm spreads through the school, and dies away a few seconds after the threat has gone.
        const own = ((c.state.ball as number) || 0) + (near < alarm ? 2 : -0.4) * ctx.dt;
        const ball = clamp(Math.max(own, 0.85 * alarmed), 0, 1);
        c.state.ball = ball;
        if (!ball) {
          c.state.mill = 0;
          return;
        }
        if (threat && near < 110) {
          // In its path: dart aside, off its line, going its way a little.
          const way = mag(threat.v) > 1e-3 ? norm(threat.v) : threat.heading;
          const off = sub(c, threat);
          const side = way.x * off.y - way.y * off.x >= 0 ? 1 : -1;
          c.v = lerpV(c.v, mul(norm(add({ x: -way.y * side, y: way.x * side }, way, 0.3)), c.speed), 0.35);
          return;
        }
        const center = { x: x / n, y: y / n };
        // Which way to mill: as most of the school does, or (till it's decided) as it's turning.
        const spin = turn - (center.x * vy - center.y * vx);
        const sense = (votes || spin) >= 0 ? 1 : -1;
        c.state.mill = sense;
        const out = sub(c, center);
        const d = mag(out);
        if (d < 1) return;
        const radius = Math.max(25, 11 * Math.sqrt(n)); // about how tight n fish pack
        const around = { x: (-out.y / d) * sense, y: (out.x / d) * sense };
        // The ball edges off away from the threat, and on the way the school was going.
        const flow = add(mul(norm({ x: vx, y: vy }), 0.5), threat && near < alarm ? norm(sub(center, threat)) : { x: 0, y: 0 }, 0.5);
        const want = mul(norm(add(add(mul(around, SWIRL), flow), out, -clamp((d - radius) / radius, 0, 1.5) / d)), 0.85 * c.speed);
        c.v = lerpV(c.v, want, 0.6 * ball);
      },
    };
  },

  /**
   * Billfish hunting a bait ball, in bouts: locks onto the thickest ball of `preyTags` it can see and
   * follows it as it drifts, splits and flees, circling it, herding it, and now and then (one hunter at a
   * time) dashing through its middle, then swinging back round. Each
   * strike sates it a little (`strikes` of them a bout) and hunting tires it (`tire` s at most); then it
   * roams (`state.hunt` 'roam') until it's
   * hungry again after about `rest` s, joining sooner if another nearby has just started one. Sets `state.lit`
   * (0..1) while hunting, for patterns that light up as a hunting marlin's do.
   */
  baitBallHunt(opts: {
    preyTags: readonly string[];
    strikeEvery?: readonly [number, number];
    strikes?: readonly [number, number];
    rest?: number;
    tire?: number;
  }): BehaviorRule {
    const every = opts.strikeEvery ?? [3, 7];
    const [fewest, most] = opts.strikes ?? [3, 6];
    const rest = opts.rest ?? 30;
    const tire = opts.tire ?? 45;
    const isPrey = (o: Creature) => opts.preyTags.some((t) => o.tags.has(t));
    return {
      kind: 'baitBallHunt',
      init(c) {
        c.state.appetite = rand(0, 1);
        c.state.hunt = 'roam';
        c.state.timer = rand(1, every[1]);
        c.state.sense = Math.random() < 0.5 ? 1 : -1;
        c.state.lit = 0;
      },
      step(c, ctx) {
        const lit = (c.state.lit as number) || 0;
        if (c.state.hunt === 'roam') {
          // Hungry again, or another in sight has just started a hunt: join in.
          const appetite = ((c.state.appetite as number) || 0) + ctx.dt / rest;
          const joining =
            appetite > 0.4 &&
            ctx.all.some((o) => o.species === c.species && o.state.hunt !== 'roam' && ctx.nowMs - (o.state.since as number) < 4000 && dist(c, o) < c.eyesight);
          c.state.appetite = appetite;
          c.state.lit = Math.max(0, lit - 0.4 * ctx.dt);
          if (appetite < 1 && !joining) return;
          [c.state.hunt, c.state.timer, c.state.appetite, c.state.since] = ['circle', rand(1, every[1]), rand(1, 2), ctx.nowMs];
        }
        // Spent, it gives up and roams off (finishing any strike first).
        c.state.appetite = (c.state.appetite as number) - ctx.dt / tire;
        if ((c.state.appetite as number) <= 0 && c.state.hunt === 'circle') {
          c.state.hunt = 'roam';
          c.state.appetite = 0;
          return;
        }
        // The ball it's on: followed from where it was (the prey round its last middle, twice over, so it
        // settles on the thick of it), so it keeps to one ball as the school splits and flees; a fresh one
        // (the thickest of the prey in sight, nearer ones counting a little more) only once that's lost.
        const gatherAt = (x: number, y: number, reach: number) => {
          const ball = { x: 0, y: 0, vx: 0, vy: 0, n: 0 };
          for (const o of ctx.all) {
            if (!isPrey(o) || (o.x - x) ** 2 + (o.y - y) ** 2 > reach * reach) continue;
            ball.x += o.x;
            ball.y += o.y;
            ball.vx += o.v.x;
            ball.vy += o.v.y;
            ball.n++;
          }
          return ball.n ? { x: ball.x / ball.n, y: ball.y / ball.n, vx: ball.vx / ball.n, vy: ball.vy / ball.n, n: ball.n } : undefined;
        };
        const reach = (n: number) => Math.max(160, 16 * Math.sqrt(n));
        const follow = (b: { x: number; y: number; n: number } | undefined) => b && gatherAt(b.x, b.y, reach(b.n));
        let ball = c.state.bn ? follow(follow({ x: c.state.bx as number, y: c.state.by as number, n: c.state.bn as number })) : undefined;
        if (!ball || ball.n < 4 || dist(c, ball) > c.eyesight) {
          let near: Creature | undefined;
          let best = -Infinity;
          for (const o of ctx.all) {
            const d = o === c || !isPrey(o) ? Infinity : dist(c, o);
            if (d > c.eyesight) continue;
            let crowd = 0;
            for (const p of ctx.all) if (isPrey(p) && dist(o, p) < 120) crowd++;
            if (crowd - d / 150 > best) [best, near] = [crowd - d / 150, o];
          }
          ball = near && follow(gatherAt(near.x, near.y, 160));
        }
        [c.state.bx, c.state.by, c.state.bn] = ball ? [ball.x, ball.y, ball.n] : [0, 0, 0];
        if (!ball) {
          c.state.hunt = 'circle';
          c.state.lit = Math.max(0, lit - 0.4 * ctx.dt);
          return;
        }
        const drift = { x: ball.vx, y: ball.vy };
        const to = sub(ball, c);
        const d = Math.max(mag(to), 1);
        const dir = mul(to, 1 / d);
        const radius = Math.max(25, 11 * Math.sqrt(ball.n));
        const len = 2 * c.species.rig.bodyLength(c);
        const orbit = radius + 0.8 * len;
        let timer = (c.state.timer as number) - ctx.dt;
        let want: Vec2;
        let [turn, grip] = [0.06, 0.08];
        if (c.state.hunt === 'strike') {
          // Through the middle: done once it's there, or has been near and is past it.
          want = mul(dir, c.speed);
          [turn, grip] = [0.12, 0.25];
          const closest = Math.min(c.state.closest as number, d);
          c.state.closest = closest;
          const past = closest < radius && dot(c.heading, dir) < 0;
          if (d < 0.35 * radius || past || timer < 0) [c.state.hunt, timer] = ['recover', rand(0.5, 0.9)];
        } else if (c.state.hunt === 'recover') {
          want = mul(c.heading, 0.8 * c.speed);
          if (timer < 0) {
            c.state.appetite = (c.state.appetite as number) - 1 / rand(fewest, most); // each strike sates it a little
            [c.state.hunt, timer] = ['circle', rand(every[0], every[1])];
            if (Math.random() < 0.3) c.state.sense = -(c.state.sense as number);
          }
        } else {
          // Circle just outside the ball, keeping up with it, herding it; chasing harder if it's getting away.
          const sense = c.state.sense as number;
          const around = { x: -dir.y * sense, y: dir.x * sense };
          const gap = clamp((d - orbit) / orbit, -1, 1);
          want = add(drift, norm(add(around, dir, 1.6 * gap)), (0.5 + 0.4 * Math.max(0, gap)) * c.speed);
          const striking = ctx.all.some((o) => o !== c && o.species === c.species && o.state.hunt === 'strike');
          if (timer < 0 && !striking && d < 1.5 * orbit) [c.state.hunt, timer, c.state.closest] = ['strike', 2.5, d];
        }
        // Keep clear of the other hunters.
        for (const o of ctx.all) {
          const g = o !== c && o.species === c.species ? dist(c, o) : Infinity;
          if (g < 0.8 * len) want = add(want, norm(sub(c, o)), 0.6 * c.speed * (1 - g / (0.8 * len)));
        }
        c.state.timer = timer;
        c.state.lit = Math.min(1, lit + 1.5 * ctx.dt);
        steerVelocity(c, want, turn, grip);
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
        const localDown = flowMeta.downstreamAt ? flowMeta.downstreamAt(c.x, c.y) : flowMeta.downstream;
        let lee: Vec2 | null = null;
        let best = 320;
        for (const r of ctx.world.habitats) {
          if (r.kind !== leeKind) continue;
          const d = dist(c, r);
          if (d < r.r + 30) c.v = add(c.v, mul(norm(sub(c, r)), 0.25 * (1 - d / (r.r + 30)) * c.speed));
          const rDown = flowMeta.downstreamAt ? flowMeta.downstreamAt(r.x, r.y) : flowMeta.downstream;
          const spot = add(r, mul(rDown, 1.6 * r.r));
          const ahead = -dot(sub(spot, c), localDown);
          if (dist(c, spot) < best && ahead > -40) {
            best = dist(c, spot);
            lee = spot;
          }
        }
        const upstream = mul(localDown, -0.8 * c.speed);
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

  /**
   * Coral-guided reef cruising: picks a coral shelter, swims toward its perimeter, arcs smoothly
   * around the outcrop, then hops to another coral colony across the reef. No-op in biomes without
   * coral habitats (e.g. pelagic or beach), and yields immediately when alarmed.
   */
  reefCruise(opts: {
    habitatKind?: HabitatKind;
    minRadius?: number;
    orbitScale?: number;
    hopInterval?: readonly [number, number];
    strength?: number;
    cruiseFactor?: number;
  } = {}): BehaviorRule {
    const kind = opts.habitatKind ?? 'shelter';
    const minRadius = opts.minRadius ?? 32;
    const orbitScale = opts.orbitScale ?? 1.3;
    const hopInterval = opts.hopInterval ?? [5, 11];
    const strength = opts.strength ?? 0.045;
    const cruiseFactor = opts.cruiseFactor ?? 0.72;
    return {
      kind: 'reefCruise',
      init(c) {
        c.state.reefTargetIdx = -1;
        c.state.reefTimer = rand(0.5, hopInterval[1] * 0.6);
        c.state.reefOrbitSign = Math.random() < 0.5 ? 1 : -1;
      },
      step(c, ctx) {
        if (c.alarmed) return;
        const shelters = ctx.world.habitats.filter(
          (h) =>
            h.kind === kind &&
            h.r >= minRadius &&
            h.x >= -h.r * 0.5 &&
            h.x <= ctx.width + h.r * 0.5 &&
            h.y >= -h.r * 0.5 &&
            h.y <= ctx.height + h.r * 0.5,
        );
        if (!shelters.length) return;

        let idx = (c.state.reefTargetIdx as number | undefined) ?? -1;
        let timer = ((c.state.reefTimer as number | undefined) ?? 0) - ctx.dt;
        if (idx < 0 || idx >= shelters.length || timer <= 0) {
          // Pick a fresh coral head, favoring a different one when multiple exist.
          const prev = idx;
          let picked = Math.floor(Math.random() * shelters.length);
          if (shelters.length > 1 && picked === prev) {
            picked = (picked + 1 + Math.floor(Math.random() * (shelters.length - 1))) % shelters.length;
          }
          idx = picked;
          timer = rand(hopInterval[0], hopInterval[1]);
          const toNew = sub(shelters[idx], c);
          const cross = toNew.x * c.v.y - toNew.y * c.v.x;
          c.state.reefOrbitSign = cross >= 0 ? 1 : -1;
        }
        c.state.reefTargetIdx = idx;
        c.state.reefTimer = timer;

        const target = shelters[idx];
        const sign = (c.state.reefOrbitSign as number | undefined) ?? 1;
        const to = sub(target, c);
        const d = Math.max(mag(to), 1);
        const rad = mul(to, 1 / d);
        const tan = { x: -rad.y * sign, y: rad.x * sign };

        const orbitR = target.r * orbitScale + 18;
        const radialWeight = clamp((d - orbitR) / Math.max(orbitR, 65), -1.1, 1.35);
        let desiredDir = norm(add(tan, rad, radialWeight * 1.15));

        // Gently curve around any other intervening coral head so fish weave between outcrops.
        for (let i = 0; i < shelters.length; i++) {
          if (i === idx) continue;
          const other = shelters[i];
          const away = sub(c, other);
          const od = mag(away);
          const avoidR = other.r * 0.9 + 16;
          if (od > 1 && od < avoidR) {
            const push = (1 - od / avoidR) * 0.9;
            desiredDir = norm(add(desiredDir, mul(away, 1 / od), push));
          }
        }

        const want = mul(desiredDir, c.speed * cruiseFactor);
        c.v = lerpV(c.v, want, strength);
      },
    };
  },
};
