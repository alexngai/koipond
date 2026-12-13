// Composable fauna simulation & depth-sorted renderer: runs SpeciesBlueprints across deep/mid
// depth slots with unified blurred shadows, Beer-Lambert depth absorption, surfacing rings,
// wave refraction lift, and parameterized caustic glints.
import type { FaunaBridge } from '../engine/runtime.ts';
import { swellSlope } from '../engine/swell.ts';
import { DEFAULT_FAUNA_LOOK, type Habitat, type Vec2, type WaterWorld } from '../engine/world.ts';
import { quality } from '../water/quality.ts';
import { stage } from '../water/stage.ts';
import { PACE, effectiveSeaDepth } from './behaviors.ts';
import { TAU, add, clamp, createColorGrader, dot, lerpV, mag, mul, norm, rand, rotate, sub } from './math.ts';
import type { BehaviorContext, Creature, FaunaSpawnSpec, SpeciesBlueprint, SurfaceRing } from './types.ts';

const MARGIN = 100;
const DEEP_SPLIT_Z = 0.55; // z >= 0.55 renders on `deep` canvas; z < 0.55 on `mid`
const STUCK_RADIUS = 28; // stage px: free-swimming fish staying inside this radius accumulate stuck time
const STUCK_THRESHOLD = 7.0; // seconds within STUCK_RADIUS before fading out & respawning
const RESPAWN_FADE = 0.9; // seconds for smooth despawn fade-out and respawn fade-in

let nextCreatureId = 1;

export function createCreature(
  spec: SpeciesBlueprint,
  x: number,
  y: number,
  opts: {
    heading?: Vec2;
    wade?: number;
    home?: Habitat;
    depthRange?: readonly [number, number];
    visitor?: boolean;
    clusterColor?: readonly [number, number, number];
  } = {},
): Creature {
  const grown = Math.random();
  const size = spec.size[0] + (spec.size[1] - spec.size[0]) * grown;
  const speed = rand(spec.speed[0], spec.speed[1]);
  const zRange = opts.depthRange ?? spec.depthRange;
  const z = rand(zRange[0], zRange[1]);
  const v = opts.heading ? mul(norm(opts.heading), speed) : { x: rand(-1, 1), y: rand(-1, 1) };
  const heading = norm(v);

  const period = spec.computePeriod
    ? spec.computePeriod(size, grown, PACE)
    : ((rand(0.8, 1.2) * 50 * size) / 3) * (spec.periodScale ?? 1);
  const amplitude = spec.computeAmplitude
    ? spec.computeAmplitude(size)
    : ((rand(0.8, 1.2) * 3 * size) / 5) * (spec.amplitudeScale ?? 1);

  const creature: Creature = {
    species: spec,
    tags: new Set(spec.tags),
    id: nextCreatureId++,
    x,
    y,
    z,
    zTarget: z,
    v,
    acc: { x: 0, y: 0 },
    heading,
    size,
    speed,
    tunedSpeed: spec.tunedSpeed ?? 0,
    turnRadius: spec.turnRadius ?? 0,
    agility: spec.agility ?? 0.5,
    eyesight: spec.eyesight ?? 100,
    momentum: spec.momentum ?? 0.25,
    angMomentum: spec.angMomentum ?? 0.1,
    maxAccel: spec.maxAccel ?? 1,
    cruise: spec.cruise ?? 0.45,
    glow: spec.glow ?? 2,
    period,
    amplitude,
    effort: 1,
    spin: 0,
    glide: speed * PACE * 0.7,
    sway: 0,
    clock: 0,
    lastNow: 0,
    phase: rand(0, TAU),
    alarmed: false,
    hold: 0,
    wade: opts.wade ?? spec.wade ?? 0,
    homed: !!opts.home,
    visitor: !!opts.visitor,
    tuck: 0,
    home: opts.home,
    pattern: { baseColor: '#88c', finColor: '#77b' },
    segments: [],
    shape: [],
    state: opts.clusterColor ? { clusterColor: opts.clusterColor } : {},
  };

  creature.pattern = spec.pattern.create(creature);
  for (const rule of spec.behaviors) rule.init?.(creature);
  spec.rig.init(creature);
  return creature;
}

function pickCount(spec: FaunaSpawnSpec, w: number, h: number): number {
  if (spec.density) {
    return Math.round(clamp((w * h) / spec.density.divisor, spec.density.min, spec.density.max));
  }
  if (Array.isArray(spec.count)) return Math.round(rand(spec.count[0], spec.count[1]));
  return (spec.count as number | undefined) ?? 1;
}

function findWetSpot(world: WaterWorld, w: number, h: number, wade: number): Vec2 | null {
  if (!wade) return { x: rand(0, w), y: rand(0, h) };
  for (let k = 0; k < 200; k++) {
    const p = { x: rand(40, w - 40), y: rand(40, h - 40) };
    if (world.depth(p.x, p.y) > wade + 1.5) return p;
  }
  for (let k = 0; k < 200; k++) {
    const p = { x: rand(24, w - 24), y: rand(24, h - 24) };
    if (world.depth(p.x, p.y) > wade + 0.35) return p;
  }
  return null;
}

type VisitorTimer = {
  spec: FaunaSpawnSpec;
  countdown: number;
  active: Creature[];
};

type BiomeFaunaState = {
  creatures: Creature[];
  visitors: VisitorTimer[];
  rings: SurfaceRing[];
};

function spawnBiomeFauna(spawners: readonly FaunaSpawnSpec[], world: WaterWorld, w: number, h: number): BiomeFaunaState {
  const creatures: Creature[] = [];
  const visitors: VisitorTimer[] = [];

  for (const sp of spawners) {
    const wade = sp.wade ?? sp.species.wade ?? 0;
    if (sp.mode === 'visitor') {
      const initDelay = sp.initialDelay ?? [6, 16];
      visitors.push({ spec: sp, countdown: rand(initDelay[0], initDelay[1]), active: [] });
      continue;
    }
    if (sp.mode === 'resident') {
      const kind = sp.habitat ?? 'shelter';
      const minR = sp.minHabitatRadius ?? 70;
      for (const hab of world.habitats) {
        if (hab.kind !== kind) continue;
        if (hab.r < minR || hab.x < -hab.r / 2 || hab.x > w + hab.r / 2 || hab.y < -hab.r / 2 || hab.y > h + hab.r / 2) continue;
        const clusterColor = sp.clusterPalette?.length
          ? sp.clusterPalette[Math.floor(rand(0, sp.clusterPalette.length))]
          : undefined;
        const n = pickCount(sp, w, h);
        for (let i = 0; i < n; i++) {
          creatures.push(
            createCreature(sp.species, hab.x + rand(-0.4, 0.4) * hab.r, hab.y + rand(-0.4, 0.4) * hab.r, {
              home: hab,
              wade,
              depthRange: sp.depthRange,
              clusterColor,
            }),
          );
        }
      }
      continue;
    }
    const n = pickCount(sp, w, h);
    const group = sp.spread ? findWetSpot(world, w, h, wade) : null;
    const a = rand(0, TAU);
    for (let i = 0; i < n; i++) {
      const pos = group ? { x: group.x + rand(-1, 1) * sp.spread!, y: group.y + rand(-1, 1) * sp.spread! } : findWetSpot(world, w, h, wade);
      if (!pos) continue;
      const heading = group ? { x: Math.cos(a), y: Math.sin(a) } : undefined;
      creatures.push(createCreature(sp.species, pos.x, pos.y, { wade, depthRange: sp.depthRange, heading }));
    }
  }

  return { creatures, visitors, rings: [] };
}

function maybeSpawnVisitors(state: BiomeFaunaState, dt: number, w: number, h: number) {
  for (const vt of state.visitors) {
    // Prune departed visitors.
    vt.active = vt.active.filter((c) => state.creatures.includes(c));
    if (vt.active.length > 0) continue;
    vt.countdown -= dt;
    if (vt.countdown > 0) continue;

    const sp = vt.spec;
    const count = pickCount(sp, w, h);
    const angle = rand(0, TAU);
    const dir = { x: Math.cos(angle), y: Math.sin(angle) };
    const perp = { x: -dir.y, y: dir.x };
    const diag = Math.hypot(w, h);
    const entryDist = 0.5 * diag + 140;
    const lateral = rand(-0.22, 0.22) * Math.min(w, h);

    for (let i = 0; i < count; i++) {
      const back = i * rand(55, 95);
      const side = (i ? (i % 2 ? 1 : -1) : 0) * rand(35, 65);
      const x = w / 2 - dir.x * (entryDist + back) + perp.x * (lateral + side);
      const y = h / 2 - dir.y * (entryDist + back) + perp.y * (lateral + side);
      const c = createCreature(sp.species, x, y, {
        heading: dir,
        wade: sp.wade ?? sp.species.wade ?? 0,
        depthRange: sp.depthRange,
        visitor: true,
      });
      state.creatures.push(c);
      vt.active.push(c);
    }
    const every = sp.every ?? [55, 115];
    vt.countdown = rand(every[0], every[1]);
  }
}

const PRE_KINDS = new Set(['flock', 'predatorChase', 'flee', 'keepDepth']);

export function stepCreature(c: Creature, ctx: BehaviorContext) {
  c.alarmed = false;
  c.state.keepDepthTurn = null;
  const memory = c.species.steerMemory ?? 1;
  if (memory !== 1) c.acc = mul(c.acc, memory);

  // Separate pre-velocity steering rules (flock, chase, flee, keepDepth) from velocity-shaping rules.
  for (const rule of c.species.behaviors) {
    if (PRE_KINDS.has(rule.kind)) rule.step(c, ctx);
  }

  if (mag(c.acc) > c.maxAccel) c.acc = mul(norm(c.acc), c.maxAccel);

  const flowMeta = ctx.world.flowMeta;
  const k = (ctx.dt / (0.001 * c.size)) * (1 - 0.9 * c.hold * flowMeta.strength);
  c.v = { x: c.v.x + c.acc.x * k, y: c.v.y + c.acc.y * k };

  const away = c.state.keepDepthTurn as { want: Vec2; urgent: number } | null;
  if (away) {
    const speed = mag(c.v);
    const dir = speed > 1e-3 ? mul(c.v, 1 / speed) : c.heading;
    const turn = Math.atan2(dir.x * away.want.y - dir.y * away.want.x, dot(dir, away.want));
    const most = 0.25 * away.urgent;
    c.v = mul(rotate(dir, clamp(turn, -most, most)), Math.max(speed, 0.8 * c.speed));
  }

  const m = mag(c.v);
  if (m > c.speed) c.v = mul(c.v, c.speed / m);

  for (const rule of c.species.behaviors) {
    if (!PRE_KINDS.has(rule.kind)) rule.step(c, ctx);
  }

  // Turn instead of brake when changing direction.
  const floor = c.cruise * c.speed * (1 - c.hold * flowMeta.strength);
  const nowM = mag(c.v);
  if (nowM < floor) {
    const from = c.heading;
    const want = nowM > 1e-4 ? mul(c.v, 1 / nowM) : from;
    const turn = Math.atan2(from.x * want.y - from.y * want.x, dot(from, want));
    c.v = mul(rotate(from, clamp(turn, -0.12, 0.12)), floor);
  }

  // Move & integrate heading / turning radius / current drift.
  const ts = ctx.nowMs / 1000;
  const vel = flowMeta.strength > 0 ? ctx.world.velocity(c.x, c.y, c.z, ts) : { vx: 0, vy: 0 };
  const drift: Vec2 = { x: (vel.vx * flowMeta.strength) / 60, y: (vel.vy * flowMeta.strength) / 60 };

  let swim = sub(mul(c.v, PACE), drift);
  const most = c.speed * PACE * 1.15;
  if (mag(swim) > most) swim = mul(norm(swim), most);

  const grip = Math.min(1, mag(swim) / (0.3 * c.speed * PACE));
  const face = flowMeta.strength
    ? add(mul(norm(swim), grip), mul(flowMeta.downstream, -(1 - grip) * flowMeta.strength))
    : mul(norm(swim), grip);

  if (mag(face) > 1e-3) {
    const to = norm(lerpV(c.heading, norm(face), c.angMomentum * PACE * Math.max(grip, 0.3)));
    let a = Math.atan2(c.heading.x * to.y - c.heading.y * to.x, dot(c.heading, to));
    if (c.turnRadius) {
      const fleeing = c.alarmed && !c.tags.has('predator');
      const radius = (fleeing ? 0.5 : 1) * c.turnRadius * (c.species.rig.bodyLength(c) * 2);
      const maxAngle = Math.max(mag(swim), 0.3 * c.speed * PACE) / Math.max(radius, 1);
      a = clamp(a, -maxAngle, maxAngle);
    }
    c.spin += (a - c.spin) * c.agility;
  } else {
    c.spin *= 1 - c.agility;
  }

  c.heading = rotate(c.heading, c.spin);
  c.glide += (mag(swim) - c.glide) * c.agility;
  const distStep = c.glide;
  c.effort = distStep / (c.speed * PACE);

  const from = { x: c.x, y: c.y };
  c.x += c.heading.x * distStep + drift.x;
  c.y += c.heading.y * distStep + drift.y;

  // Slide along shallow shoreline wall if `wade` is set.
  if (c.wade && effectiveSeaDepth(c, c.x, c.y, ctx) < 0.3 && effectiveSeaDepth(c, c.x, c.y, ctx) < effectiveSeaDepth(c, from.x, from.y, ctx)) {
    const e = 6;
    const deeper = norm({
      x: effectiveSeaDepth(c, from.x + e, from.y, ctx) - effectiveSeaDepth(c, from.x - e, from.y, ctx),
      y: effectiveSeaDepth(c, from.x, from.y + e, ctx) - effectiveSeaDepth(c, from.x, from.y - e, ctx),
    });
    const step = sub(c, from);
    const slide = add(step, deeper, -Math.min(0, dot(step, deeper)));
    c.x = from.x + slide.x;
    c.y = from.y + slide.y;
    if (effectiveSeaDepth(c, c.x, c.y, ctx) < 0.3) {
      c.x = from.x;
      c.y = from.y;
    }
  }

  // Wrap around off-screen edges: either via biome's channel-aware wrapBounds (even when wading
  // between land banks) or via rectangular screen wrap for open-water non-wade creatures.
  if (!c.homed && !c.visitor) {
    const out = MARGIN + c.species.rig.bodyLength(c) * 2 + 3 * c.size;
    if (ctx.world.wrapBounds) {
      const jump = ctx.world.wrapBounds(c.x, c.y, out);
      if (jump && (jump.x || jump.y)) {
        c.x += jump.x;
        c.y += jump.y;
        c.species.rig.translate(c, jump);
        if (jump.rotate) {
          c.heading = rotate(c.heading, jump.rotate);
          c.v = rotate(c.v, jump.rotate);
        }
      }
    } else if (!c.wade) {
      const jump = { x: 0, y: 0 };
      if (c.x > ctx.width + out) jump.x = -(ctx.width + 2 * out);
      else if (c.x < -out) jump.x = ctx.width + 2 * out;
      if (c.y > ctx.height + out) jump.y = -(ctx.height + 2 * out);
      else if (c.y < -out) jump.y = ctx.height + 2 * out;
      if (jump.x || jump.y) {
        c.x += jump.x;
        c.y += jump.y;
        c.species.rig.translate(c, jump);
      }
    }
  }

  c.species.rig.stepKinematics(c, ctx.nowMs, drift, ctx.world);
}

/**
 * Tracks free-swimming creatures that stay trapped inside `STUCK_RADIUS` for `STUCK_THRESHOLD`
 * seconds (e.g. wedged in a rocky stream bank pocket), smoothly fades them out, and respawns a
 * fresh fish at an open wet spot. Intentionally resting stream fish (`c.hold > 0.5`) accumulate
 * stuck time much more slowly so normal boulder-lee resting cycles aren't interrupted.
 */
export function maintainStuckCreatures(list: Creature[], world: WaterWorld, w: number, h: number, dt: number) {
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i];
    if (typeof c.state.spawnFade === 'number' && c.state.spawnFade < 1) {
      c.state.spawnFade = Math.min(1, c.state.spawnFade + dt / RESPAWN_FADE);
    }
    if (c.homed || c.visitor) continue;

    if (c.state.despawning) {
      const fade = Math.max(0, ((c.state.despawnFade as number | undefined) ?? 1) - dt / RESPAWN_FADE);
      c.state.despawnFade = fade;
      if (fade <= 0) {
        const pos = findWetSpot(world, w, h, c.wade) ?? { x: w / 2, y: h / 2 };
        let heading: Vec2 | undefined;
        if (world.flowMeta.strength > 0) {
          const down = world.flowMeta.downstreamAt ? world.flowMeta.downstreamAt(pos.x, pos.y) : world.flowMeta.downstream;
          heading = { x: -down.x, y: -down.y };
        }
        const fresh = createCreature(c.species, pos.x, pos.y, { wade: c.wade, heading });
        fresh.state.spawnFade = 0;
        list[i] = fresh;
      }
      continue;
    }

    const ax = c.state.stuckAnchorX as number | undefined;
    const ay = c.state.stuckAnchorY as number | undefined;
    if (ax === undefined || ay === undefined) {
      c.state.stuckAnchorX = c.x;
      c.state.stuckAnchorY = c.y;
      c.state.stuckTime = 0;
      continue;
    }

    if (Math.hypot(c.x - ax, c.y - ay) > STUCK_RADIUS) {
      c.state.stuckAnchorX = c.x;
      c.state.stuckAnchorY = c.y;
      c.state.stuckTime = 0;
    } else {
      const rate = c.hold > 0.5 ? 0.35 : 1;
      const nextStuck = ((c.state.stuckTime as number | undefined) ?? 0) + dt * rate;
      c.state.stuckTime = nextStuck;
      if (nextStuck >= STUCK_THRESHOLD) {
        c.state.despawning = true;
        c.state.despawnFade = 1;
      }
    }
  }
}

export function startFauna(root: HTMLElement, signal: AbortSignal, bridge: FaunaBridge, initiallyEnabled = true) {
  const midCanvas = root.querySelector<HTMLCanvasElement>('[data-slot="mid"]');
  const deepCanvas = root.querySelector<HTMLCanvasElement>('[data-slot="deep"]');
  const shadows = root.querySelector<HTMLCanvasElement>('[data-slot="shadows"]');
  const mtx = midCanvas?.getContext('2d');
  const dtx = deepCanvas?.getContext('2d');
  const stx = shadows?.getContext('2d');
  const shapes = document.createElement('canvas');
  const htx = shapes.getContext('2d');
  const deepShapes = document.createElement('canvas');
  const dhtx = deepShapes.getContext('2d');
  if (!midCanvas || !deepCanvas || !shadows || !mtx || !dtx || !stx || !htx || !dhtx) return null;

  const blurs = 'filter' in stx;
  const SHADOW = { scale: 0.5, blur: 3, deepBlur: 14, alpha: 0.45 };
  const grader = createColorGrader();

  let enabled = initiallyEnabled;
  let w = 0;
  let h = 0;
  let fishDpr = 1;
  let deepWasShown = false;
  let deepAllocated = false;
  let deepIdleFrames = 0;
  const DEEP_IDLE_SHRINK_FRAMES = 120; // ~2 s at 60 fps

  const ensureDeepCanvas = () => {
    if (deepAllocated) return;
    deepCanvas.width = Math.max(1, Math.round(w * fishDpr));
    deepCanvas.height = Math.max(1, Math.round(h * fishDpr));
    dtx.setTransform(fishDpr, 0, 0, fishDpr, 0, 0);
    deepAllocated = true;
    deepIdleFrames = 0;
  };

  deepCanvas.width = 1;
  deepCanvas.height = 1;
  deepCanvas.style.visibility = 'hidden';

  const shrinkAll = () => {
    midCanvas.width = midCanvas.height = 1;
    midCanvas.style.visibility = 'hidden';
    deepCanvas.width = deepCanvas.height = 1;
    deepCanvas.style.visibility = 'hidden';
    deepAllocated = false;
    deepWasShown = false;
    shadows.width = shadows.height = shapes.width = shapes.height = deepShapes.width = deepShapes.height = 1;
    shadows.style.visibility = 'hidden';
  };

  const resize = () => {
    w = stage.w;
    h = stage.h;
    if (!enabled) {
      shrinkAll();
      return;
    }
    const q = quality.now;
    fishDpr = stage.dpr(q.fish);
    SHADOW.scale = blurs ? q.shadowScale : Math.min(0.2, q.shadowScale);
    midCanvas.style.visibility = '';
    midCanvas.width = Math.max(1, Math.round(w * fishDpr));
    midCanvas.height = Math.max(1, Math.round(h * fishDpr));
    mtx.setTransform(fishDpr, 0, 0, fishDpr, 0, 0);
    if (deepAllocated) {
      deepCanvas.width = Math.max(1, Math.round(w * fishDpr));
      deepCanvas.height = Math.max(1, Math.round(h * fishDpr));
      dtx.setTransform(fishDpr, 0, 0, fishDpr, 0, 0);
      deepWasShown = true;
    }
    if (q.shadows === 'off') {
      shadows.width = shadows.height = shapes.width = shapes.height = deepShapes.width = deepShapes.height = 1;
      shadows.style.visibility = 'hidden';
    } else {
      shadows.style.visibility = '';
      shadows.width = shapes.width = Math.max(1, Math.ceil(w * SHADOW.scale));
      shadows.height = shapes.height = Math.max(1, Math.ceil(h * SHADOW.scale));
      htx.setTransform(SHADOW.scale, 0, 0, SHADOW.scale, 0, 0);
      if (q.shadows === 'full') {
        deepShapes.width = shadows.width;
        deepShapes.height = shadows.height;
        dhtx.setTransform(SHADOW.scale, 0, 0, SHADOW.scale, 0, 0);
      } else {
        deepShapes.width = deepShapes.height = 1;
      }
    }
  };
  resize();
  window.addEventListener('resize', resize, { signal });
  quality.onChange(resize);

  const byKey = new Map<number, BiomeFaunaState>();
  const STEP = 1000 / 60;
  let deepShadowDirty = false;
  let last = performance.now();

  const frame = (now: number, steps = 1) => {
    const dt = Math.min((now - last) / 1000, 0.05 * steps) / steps;
    last = now;
    if (!w || !h) return;

    const live = bridge.live;
    const liveKeys = new Set(live.map((e) => e.key));
    for (const key of byKey.keys()) {
      if (!liveKeys.has(key)) byKey.delete(key);
    }

    const pointer = bridge.pointer;
    const day = bridge.day;
    const dayVal = bridge.dayValue;

    mtx.clearRect(0, 0, w, h);
    if (deepWasShown && deepAllocated) dtx.clearRect(0, 0, w, h);
    if (quality.now.shadows !== 'off') htx.clearRect(0, 0, w, h);
    if (deepShadowDirty) {
      dhtx.clearRect(0, 0, w, h);
      deepShadowDirty = false;
    }

    let deepUsed = false;
    let anyShadow = false;
    let anyDeepShadow = false;
    let glintAlpha = 0;
    let deepGlintWeight = 0;
    let totalWeight = 0;

    for (const entry of live) {
      if (entry.weight < 0.003) continue;
      let bState = byKey.get(entry.key);
      if (!bState) {
        bState = spawnBiomeFauna(entry.spec.fauna ?? [], entry.world, w, h);
        byKey.set(entry.key, bState);
      }

      const world = entry.world;
      const lookPair = world.optics.faunaLook ?? DEFAULT_FAUNA_LOOK;
      const lookCfg = {
        vivid: lookPair.night.vivid + (lookPair.day.vivid - lookPair.night.vivid) * dayVal,
        light: lookPair.night.light + (lookPair.day.light - lookPair.night.light) * dayVal,
        glintAlpha: lookPair.night.glintAlpha + (lookPair.day.glintAlpha - lookPair.night.glintAlpha) * dayVal,
      };
      const shScale = world.optics.shadowAlpha ?? 1;
      grader.setLook(lookCfg.vivid, lookCfg.light);
      glintAlpha += lookCfg.glintAlpha * entry.weight;
      deepGlintWeight += (world.optics.deepGlintScale ?? 0.5) * entry.weight;
      totalWeight += entry.weight;

      const emitRing = (ring: Omit<SurfaceRing, 'age'>) => {
        bState!.rings.push({ ...ring, age: 0 });
      };

      for (let k = steps - 1; k >= 0; k--) {
        const t = now - k * STEP;
        const stepDt = dt || 1 / 60;
        maybeSpawnVisitors(bState, stepDt, w, h);
        const list = bState.creatures;
        for (let i = list.length - 1; i >= 0; i--) {
          stepCreature(list[i], {
            world,
            all: list,
            selfIndex: i,
            pointer,
            dt: stepDt,
            nowMs: t,
            width: w,
            height: h,
            emitRing,
          });
        }
        // Despawn visitors that have exited well off-screen.
        const maxDist = 0.5 * Math.hypot(w, h) + 360;
        for (let i = list.length - 1; i >= 0; i--) {
          const c = list[i];
          if (!c.visitor) continue;
          const dx = c.x - w / 2;
          const dy = c.y - h / 2;
          if (Math.hypot(dx, dy) > maxDist && dot({ x: dx, y: dy }, c.heading) > 0) {
            list.splice(i, 1);
          }
        }
        maintainStuckCreatures(list, world, w, h, stepDt);
        for (let i = bState.rings.length - 1; i >= 0; i--) {
          bState.rings[i].age += stepDt;
          if (bState.rings[i].age >= bState.rings[i].life) bState.rings.splice(i, 1);
        }
      }

      // Draw deepest creatures first (descending z) into `deep` (z >= 0.55) or `mid` (z < 0.55).
      const ordered = [...bState.creatures].sort((a, b) => b.z - a.z);
      const waterSec = bridge.simTime;
      const q = quality.now;
      const liftFn =
        q.refract && world.refractsFauna
          ? (p: Vec2) => ({ x: p.x, y: p.y + world.surface(p.x, p.y, waterSec).elevation })
          : undefined;
      // The swell overhead bends the view of each creature along its slopes, the deeper the further.
      const sheen = world.optics.surfaceSheen;
      const refract = q.refract ? (sheen?.refract ?? 0) : 0;
      const slope = refract > 0 ? swellSlope(entry.swell.dir, sheen?.scale, sheen?.speed) : undefined;
      const liftFor = (c: Creature) => {
        if (!slope) return liftFn;
        const k = 10 * refract * (0.35 + 0.65 * c.z);
        return (p: Vec2) => {
          const qPt = liftFn ? liftFn(p) : p;
          const g = slope(p.x, p.y, h, waterSec);
          return { x: qPt.x + k * g.x, y: qPt.y + k * g.y };
        };
      };

      const shadowMode = q.shadows;
      const drawShadows = shadowMode !== 'off' && shScale > 0.005;
      for (const c of ordered) {
        const cFade =
          typeof c.state.despawnFade === 'number'
            ? c.state.despawnFade
            : typeof c.state.spawnFade === 'number'
              ? c.state.spawnFade
              : 1;
        if (cFade <= 0.003) continue;
        const cAlpha = entry.weight * cFade;
        const isDeep = c.z >= DEEP_SPLIT_Z;
        if (isDeep) {
          if (!deepAllocated) ensureDeepCanvas();
          dtx.globalAlpha = cAlpha;
          deepUsed = true;
        } else {
          mtx.globalAlpha = cAlpha;
        }
        const targetCtx = isDeep ? dtx : mtx;
        const colorFn = (css: string) => grader.grade(css, c.z, world);
        const lift = liftFor(c);
        c.species.rig.draw({
          ctx: targetCtx,
          creature: c,
          world,
          grader,
          shadowPass: false,
          lift,
          color: colorFn,
        });

        // Unified blurred shadow silhouette offset by depth z & local bathymetry (skipped in bottomless water or Power Saver).
        // At 'full' quality, cross-fades between crisp shallow and wide diffused deep drop-off shadows;
        // at 'single' or 'fast', merges into one shadow pass to cut blur/draw cost.
        if (drawShadows) {
          const off = world.shadowOffset(c.x, c.y, c.z);
          const baseLen = Math.hypot(off.x, off.y);
          const [svx, svy] = bridge.solar.shadowVec;
          const offX = baseLen * svx;
          const offY = baseLen * svy;
          const shAlpha = cAlpha * shScale * (off.alpha ?? 1);
          if (shadowMode === 'full') {
            const blurMul = off.blur ?? 1;
            const deepMix = Math.max(0, Math.min(1, (blurMul - 1) / 2.8));
            if (deepMix < 0.96) {
              anyShadow = true;
              htx.globalAlpha = shAlpha * (1 - deepMix);
              htx.setTransform(SHADOW.scale, 0, 0, SHADOW.scale, offX * SHADOW.scale, offY * SHADOW.scale);
              c.species.rig.draw({
                ctx: htx,
                creature: c,
                world,
                grader,
                shadowPass: true,
                lift,
                color: () => '#000',
              });
            }
            if (deepMix > 0.04) {
              anyDeepShadow = true;
              deepShadowDirty = true;
              dhtx.globalAlpha = shAlpha * deepMix;
              dhtx.setTransform(SHADOW.scale, 0, 0, SHADOW.scale, offX * SHADOW.scale, offY * SHADOW.scale);
              c.species.rig.draw({
                ctx: dhtx,
                creature: c,
                world,
                grader,
                shadowPass: true,
                lift,
                color: () => '#000',
              });
            }
          } else {
            anyShadow = true;
            htx.globalAlpha = shAlpha;
            htx.setTransform(SHADOW.scale, 0, 0, SHADOW.scale, offX * SHADOW.scale, offY * SHADOW.scale);
            c.species.rig.draw({
              ctx: htx,
              creature: c,
              world,
              grader,
              shadowPass: true,
              lift,
              color: () => '#000',
            });
          }
        }
      }

      // Surfacing blowhole rings & mist puffs (e.g. whales ascending near z = 0).
      if (bState.rings.length) {
        mtx.save();
        for (const r of bState.rings) {
          const prog = r.age / r.life;
          const fade = (1 - prog) ** 1.6 * entry.weight;
          const rad = 8 + r.maxRadius * prog;
          mtx.beginPath();
          mtx.arc(r.x, r.y, rad, 0, TAU);
          mtx.lineWidth = 1.6 * (1 - 0.5 * prog);
          mtx.strokeStyle = `rgba(225, 245, 250, ${0.42 * (0.45 + 0.55 * dayVal) * fade})`;
          mtx.stroke();
          if (r.mist && prog < 0.38) {
            const mFade = (1 - prog / 0.38) ** 1.4 * entry.weight;
            mtx.beginPath();
            mtx.arc(r.x, r.y, 4 + 26 * (prog / 0.38), 0, TAU);
            mtx.fillStyle = `rgba(235, 248, 252, ${0.28 * (0.45 + 0.55 * dayVal) * mFade})`;
            mtx.fill();
          }
        }
        mtx.restore();
      }
    }

    mtx.globalAlpha = htx.globalAlpha = dhtx.globalAlpha = 1;
    if (deepAllocated) dtx.globalAlpha = 1;
    htx.setTransform(SHADOW.scale, 0, 0, SHADOW.scale, 0, 0);
    dhtx.setTransform(SHADOW.scale, 0, 0, SHADOW.scale, 0, 0);

    deepCanvas.style.visibility = deepUsed ? '' : 'hidden';
    deepWasShown = deepUsed;
    if (deepUsed) {
      deepIdleFrames = 0;
    } else if (deepAllocated && ++deepIdleFrames >= DEEP_IDLE_SHRINK_FRAMES) {
      deepCanvas.width = 1;
      deepCanvas.height = 1;
      deepAllocated = false;
      deepIdleFrames = 0;
    }

    // Blurred shadow pass (skipped completely in bottomless pelagic biomes or Power Saver).
    const shadowMode = quality.now.shadows;
    if (shadowMode !== 'off') {
      stx.clearRect(0, 0, shadows.width, shadows.height);
      if (anyShadow || anyDeepShadow) {
        const useBlur = blurs && shadowMode !== 'fast';
        if (anyShadow) {
          if (useBlur) stx.filter = `blur(${SHADOW.blur * SHADOW.scale}px)`;
          stx.drawImage(shapes, 0, 0);
        }
        if (anyDeepShadow) {
          if (useBlur) stx.filter = `blur(${SHADOW.deepBlur * SHADOW.scale}px)`;
          stx.drawImage(deepShapes, 0, 0);
        }
        if (useBlur) stx.filter = 'none';
        stx.globalCompositeOperation = 'source-in';
        stx.fillStyle = `rgba(0, 0, 0, ${SHADOW.alpha})`;
        stx.fillRect(0, 0, shadows.width, shadows.height);
        stx.globalCompositeOperation = 'source-over';
      }
    }

    // Caustic glints composited onto mid and deep fauna.
    if (bridge.glints) {
      const gAlpha = totalWeight > 0 ? glintAlpha / totalWeight : 1;
      const dScale = totalWeight > 0 ? deepGlintWeight / totalWeight : 0.5;
      mtx.globalCompositeOperation = 'source-atop';
      mtx.globalAlpha = gAlpha;
      mtx.drawImage(bridge.glints, 0, 0, w, h);
      mtx.globalAlpha = 1;
      mtx.globalCompositeOperation = 'source-over';

      if (deepUsed && dScale > 0.005) {
        dtx.globalCompositeOperation = 'source-atop';
        dtx.globalAlpha = gAlpha * dScale;
        dtx.drawImage(bridge.glints, 0, 0, w, h);
        dtx.globalAlpha = 1;
        dtx.globalCompositeOperation = 'source-over';
      }
    }
  };

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    if (enabled) for (let i = 0; i < 60; i++) frame(last + i * 16);
  } else {
    let lag = 0;
    let prev = performance.now();
    let lastDraw = prev;
    let simNow = last;
    let wasHidden = document.hidden;
    const loop = (now: number) => {
      if (signal.aborted) return;
      if (document.hidden || !enabled) {
        wasHidden = true;
        prev = now;
      } else {
        if (wasHidden) {
          wasHidden = false;
          prev = lastDraw = now;
          lag = 0;
        }
        lag += Math.min(now - prev, 100) * bridge.speed;
        prev = now;
        const drawInterval = 1000 / quality.now.faunaFps - 1.5;
        if (lag >= STEP - 2 && now - lastDraw >= drawInterval) {
          const steps = Math.min(8, Math.max(1, Math.floor((lag + 2) / STEP)));
          lag = Math.min(lag - steps * STEP, STEP);
          simNow += steps * STEP;
          lastDraw = now;
          frame(simNow, steps);
        }
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  return {
    setEnabled(on: boolean) {
      if (enabled === on) return;
      enabled = on;
      resize();
      if (enabled && matchMedia('(prefers-reduced-motion: reduce)').matches) {
        frame(performance.now(), 1);
      }
    },
  };
}
