// Composable multi-layer runtime: owns the shared O(1) 9-canvas stack, manages active + outgoing
// biome crossfades with clean GPU disposal, runs the parameterized glints pass, and exposes a
// per-instance FaunaBridge (zero global state).
import { CELL, createGLContext, createGlintsRenderer, drawSurfaceLayers, type GLContext, type GlintPassInput } from './gl';
import { computeSolar, type SolarState } from './solar';
import type { Disturbance, Time, Vec2, WaterWorld } from './world';
import { createDefaultWaterBiome } from '../biomes/defaultWater';
import type { BiomeCreateContext, BiomeInstance, BiomeSpec, GooPipeline, RenderSlots, Shared2DSlot } from '../biomes/types';
import { blobs } from '../water/goo';
import { quality } from '../water/quality';
import { stage } from '../water/stage';

export interface LiveBiomeView {
  readonly id: string;
  readonly spec: BiomeSpec;
  readonly world: WaterWorld;
  readonly weight: number;
  readonly key: number;
  readonly swell: { readonly dir: readonly [number, number]; readonly seed: readonly [number, number] };
}

export interface FaunaBridge {
  readonly live: readonly LiveBiomeView[];
  readonly day: boolean;
  readonly dayValue: number;
  readonly solar: SolarState;
  readonly speed: number;
  /** Scaled water/wave simulation clock in seconds (keeps fauna wave refraction in phase with water). */
  readonly simTime: number;
  readonly glints: ImageBitmap | HTMLCanvasElement | undefined;
  readonly generation: number;
  readonly pointer: Vec2 | null;
}

/** Shared depth-ordered canvas slots created once per pond instance (O(1) regardless of biome count). */
export const RUNTIME_SLOTS = ['floor', 'understory', 'shadows', 'deep', 'mid', 'canopy', 'surface', 'particles', 'goo', 'sky'] as const;
export const FAUNA_SLOTS = new Set<string>(['shadows', 'deep', 'mid']);

type LiveEntry = {
  spec: BiomeSpec;
  instance: BiomeInstance;
  weight: number;
  key: number;
  swell: NonNullable<BiomeInstance['swell']>; // for the surface layers
};

export interface RuntimeOptions {
  biome: BiomeSpec;
  time: Time;
  /** Optional continuous solar hour in [0, 24) (overrides `time` when provided). */
  sun?: number;
  /** Optional simulation speed multiplier (default 1; clamped to [0.1, 4]). */
  speed?: number;
  root: HTMLElement;
  signal: AbortSignal;
  flow?: boolean;
}

export function startRuntime(opts: RuntimeOptions) {
  const q = (slot: string) => opts.root.querySelector<HTMLCanvasElement>(`[data-slot="${slot}"]`);
  const floorCanvas = q('floor');
  const understoryCanvas = q('understory');
  const surfaceCanvas = q('surface');
  const canopyCanvas = q('canopy');
  const particlesCanvas = q('particles');
  const gooCanvas = q('goo');
  const skyCanvas = q('sky');
  if (!floorCanvas || !understoryCanvas || !surfaceCanvas || !canopyCanvas || !particlesCanvas || !gooCanvas || !skyCanvas) return null;

  const floorGL = createGLContext(floorCanvas);
  const surfaceGL = createGLContext(surfaceCanvas);
  if (!floorGL || !surfaceGL) return null;

  const understoryCtx = understoryCanvas.getContext('2d')!;
  const canopyCtx = canopyCanvas.getContext('2d')!;
  const particlesCtx = particlesCanvas.getContext('2d')!;
  const skyCtx = skyCanvas.getContext('2d')!;
  let gooPipe: GooPipeline | null = null;
  let gooInitAttempted = false;
  let gooAllocated = false;
  const glintsRenderer = createGlintsRenderer();

  let activeSpec = opts.biome;
  let solarHour = opts.sun !== undefined ? ((opts.sun % 24) + 24) % 24 : opts.time === 'day' ? 12 : 0;
  let targetSun = solarHour;
  let solar: SolarState = computeSolar(solarHour);
  let time: Time = solar.daylight >= 0.45 ? 'day' : 'night';
  let day = solar.daylight;
  const clampSpeed = (v: number) => (Number.isFinite(v) ? Math.max(0.1, Math.min(4, v)) : 1);
  let speed = clampSpeed(opts.speed ?? 1);
  let generation = 1;
  let nextKey = 1;
  let floorScale = 1;
  let surfaceScale = 1;
  let dpr2d = 1;
  let pointer: Vec2 | null = null;
  let glintsImg: ImageBitmap | HTMLCanvasElement | undefined;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const disturbances: Disturbance[] = [];

  const IDLE_SHRINK_FRAMES = 60; // ~2 s at 30 fps before releasing an unused slot's backing store
  const used = { understory: false, canopy: false, particles: false, goo: false, sky: false };
  const wasShown = { understory: false, canopy: false, particles: false, goo: false, sky: false };
  const allocated2D = { understory: false, canopy: false, particles: false, sky: false };
  const idleFrames = { understory: 0, canopy: 0, particles: 0, goo: 0, sky: 0 };

  const slotMap2D: Record<Shared2DSlot, { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }> = {
    understory: { canvas: understoryCanvas, ctx: understoryCtx },
    canopy: { canvas: canopyCanvas, ctx: canopyCtx },
    particles: { canvas: particlesCanvas, ctx: particlesCtx },
    sky: { canvas: skyCanvas, ctx: skyCtx },
  };

  const size2D = (slot: Shared2DSlot) => {
    const { canvas, ctx } = slotMap2D[slot];
    const cw = Math.max(1, Math.round(stage.w * dpr2d));
    const ch = Math.max(1, Math.round(stage.h * dpr2d));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    ctx.setTransform(dpr2d, 0, 0, dpr2d, 0, 0);
    allocated2D[slot] = true;
    idleFrames[slot] = 0;
  };

  const ensure2D = (slot: Shared2DSlot): CanvasRenderingContext2D => {
    if (!allocated2D[slot]) size2D(slot);
    return slotMap2D[slot].ctx;
  };

  const ensureGoo = (): GooPipeline | null => {
    if (!gooInitAttempted) {
      gooInitAttempted = true;
      gooPipe = blobs(gooCanvas);
    }
    if (gooPipe && !gooAllocated) {
      gooPipe.resize(stage.w, stage.h, dpr2d);
      gooAllocated = true;
      idleFrames.goo = 0;
    }
    return gooPipe;
  };

  // Start all shared optional canvases at 1x1 until an active biome actually draws to them.
  for (const slot of ['understory', 'canopy', 'particles', 'sky'] as const) {
    slotMap2D[slot].canvas.width = 1;
    slotMap2D[slot].canvas.height = 1;
    slotMap2D[slot].canvas.style.visibility = 'hidden';
  }
  gooCanvas.width = 1;
  gooCanvas.height = 1;
  gooCanvas.style.visibility = 'hidden';

  const slots: RenderSlots = {
    floor: floorGL,
    surface: surfaceGL,
    get understory() {
      return ensure2D('understory');
    },
    get canopy() {
      return ensure2D('canopy');
    },
    get particles() {
      return ensure2D('particles');
    },
    get sky() {
      return ensure2D('sky');
    },
    get goo() {
      return ensureGoo();
    },
    get dpr2d() {
      return dpr2d;
    },
    get floorScale() {
      return floorScale;
    },
    get surfaceScale() {
      return surfaceScale;
    },
    get glints() {
      return glintsImg;
    },
    get solar() {
      return solar;
    },
    markUsed(slot: Shared2DSlot | 'goo') {
      used[slot] = true;
    },
  };

  const createCtx: BiomeCreateContext = {
    slots,
    debugFlow: !!opts.flow,
    getDay: () => day,
    getSize: () => ({ width: stage.w, height: stage.h }),
    getDisturbances: () => disturbances,
    emitDisturbance: (d) => {
      disturbances.push(d);
      if (disturbances.length > 32) disturbances.shift();
    },
  };

  const live: LiveEntry[] = [];

  const mountBiome = (spec: BiomeSpec, initialWeight: number): LiveEntry => {
    const instance = spec.create ? spec.create(createCtx, spec) : createDefaultWaterBiome(createCtx, spec);
    instance.resize(slots);
    const a = Math.random() * Math.PI * 2;
    const swell = instance.swell ?? { dir: [Math.cos(a), Math.sin(a)] as const, seed: [Math.random() * 100, Math.random() * 100] as const };
    const entry: LiveEntry = { spec, instance, weight: initialWeight, key: nextKey++, swell };
    live.push(entry);
    return entry;
  };

  const fitCanvases = () => {
    floorScale = quality.now.floor * stage.zoom;
    surfaceScale = stage.dpr(quality.now.surface);
    floorCanvas.width = Math.max(1, Math.round(stage.w * floorScale));
    floorCanvas.height = Math.max(1, Math.round(stage.h * floorScale));
    surfaceCanvas.width = Math.max(1, Math.round(stage.w * surfaceScale));
    surfaceCanvas.height = Math.max(1, Math.round(stage.h * surfaceScale));

    // Cap shared 2D + goo layers at 1x CSS px (scaling lower with adaptive quality) to keep
    // high-DPI compositing and Canvas2D fill rates light.
    dpr2d = Math.min(surfaceScale, 1);
    for (const slot of ['understory', 'canopy', 'particles', 'sky'] as const) {
      if (allocated2D[slot]) {
        size2D(slot);
        wasShown[slot] = true;
      }
    }
    if (gooPipe && gooAllocated) {
      gooPipe.resize(stage.w, stage.h, dpr2d);
      wasShown.goo = true;
    }
  };

  const clearShared2D = () => {
    for (const slot of ['understory', 'canopy', 'particles', 'sky'] as const) {
      if (wasShown[slot] && allocated2D[slot]) {
        const { canvas, ctx } = slotMap2D[slot];
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(dpr2d, 0, 0, dpr2d, 0, 0);
      }
    }
    if (wasShown.goo && gooAllocated) gooPipe?.clear();
  };

  const clearGL = (glCtx: GLContext) => {
    const { gl, canvas } = glCtx;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };

  const WATER_TIME_SCALE = 1.5; // waves, caustics, surf, and flora run 50% brisker relative to fauna
  let drawn = performance.now();
  let last = drawn;
  let simTime = drawn / 1000;

  const draw = (now: number, ease = 0.15) => {
    const diff = ((targetSun - solarHour + 36) % 24) - 12;
    if (Math.abs(diff) < 0.002 || ease >= 1) solarHour = ((targetSun % 24) + 24) % 24;
    else solarHour = (((solarHour + diff * ease) % 24) + 24) % 24;
    solar = computeSolar(solarHour);
    day = solar.daylight;
    const rawDt = Math.min(Math.max(0, (now - drawn) / 1000), 0.1);
    const dt = rawDt * speed * WATER_TIME_SCALE;
    simTime += dt;
    drawn = now;

    // Ease weights: last entry in `live` is the active target; earlier entries are outgoing.
    const activeIdx = live.length - 1;
    for (let i = 0; i < live.length; i++) {
      const target = i === activeIdx ? 1 : 0;
      live[i].weight += (target - live[i].weight) * ease;
    }
    // Dispose any outgoing biomes that have faded out completely.
    for (let i = live.length - 2; i >= 0; i--) {
      if (live[i].weight < 0.003) {
        live[i].instance.dispose();
        live.splice(i, 1);
      }
    }

    // Keep pointer disturbance fresh (clear transient wakes from previous step).
    disturbances.length = 0;
    if (pointer) {
      disturbances.push({ x: pointer.x, y: pointer.y, z: 0.2, vx: 0, vy: 0, radius: 100, strength: 1, kind: 'pointer' });
    }

    clearGL(floorGL);
    clearGL(surfaceGL);
    clearShared2D();
    used.understory = used.canopy = used.particles = used.goo = used.sky = false;

    const t = simTime;
    const glintPasses: GlintPassInput[] = [];
    const surfByKey = new Map<number, GlintPassInput['surf']>();
    for (const entry of live) {
      if (entry.weight < 0.003) continue;
      const gp = entry.instance.glintPass(entry.weight);
      if (gp) {
        glintPasses.push(gp);
        if (gp.surf) surfByKey.set(entry.key, gp.surf);
      }
    }
    // The fauna catch the caustics only at the higher quality levels; flora do unless quality disables floraGlints.
    const floraGlints =
      quality.now.floraGlints && live.some((e) => e.weight >= 0.003 && e.spec.optics.floraCaustics !== false && e.spec.flora.length > 0);
    if (glintsRenderer && glintPasses.length && (quality.now.glints || floraGlints)) {
      const cw = Math.max(1, Math.ceil((stage.w * stage.zoom) / 2));
      const ch = Math.max(1, Math.ceil((stage.h * stage.zoom) / 2));
      glintsImg = glintsRenderer.draw(cw, ch, (CELL * stage.zoom) / 2, t, day, glintPasses, solar);
    } else {
      glintsImg = undefined;
    }

    for (const entry of live) {
      if (entry.weight < 0.003) continue;
      entry.instance.draw(slots, t, dt, entry.weight, day);
    }
    // The composable surface layers (sky sheen, sun glints, bubbles), over any biome that turns them on.
    if (quality.now.surfaceFx) {
      drawSurfaceLayers(
        surfaceGL,
        CELL * surfaceScale,
        t,
        day,
        live.map((e) => ({ weight: e.weight, optics: e.spec.optics, ...e.swell, surf: surfByKey.get(e.key) })),
        solar,
      );
    }

    if (used.goo && gooAllocated) gooPipe?.draw();
    for (const slot of ['understory', 'canopy', 'particles', 'sky'] as const) {
      const { canvas } = slotMap2D[slot];
      canvas.style.visibility = used[slot] ? '' : 'hidden';
      wasShown[slot] = used[slot];
      if (used[slot]) {
        idleFrames[slot] = 0;
      } else if (allocated2D[slot] && ++idleFrames[slot] >= IDLE_SHRINK_FRAMES) {
        canvas.width = 1;
        canvas.height = 1;
        allocated2D[slot] = false;
        idleFrames[slot] = 0;
      }
    }

    gooCanvas.style.visibility = used.goo ? '' : 'hidden';
    wasShown.goo = used.goo;
    if (used.goo) {
      idleFrames.goo = 0;
    } else if (gooAllocated && ++idleFrames.goo >= IDLE_SHRINK_FRAMES) {
      gooPipe?.resize(1, 1, 1);
      gooCanvas.width = 1;
      gooCanvas.height = 1;
      gooAllocated = false;
      idleFrames.goo = 0;
    }
  };

  const show = () => {
    opts.root.dataset.scene = activeSpec.id;
    opts.root.dataset.time = time;
    if (still) draw(last, 1);
  };

  const resize = () => {
    fitCanvases();
    for (const entry of live) entry.instance.resize(slots);
    draw(last, 0);
  };

  // Initial mount.
  fitCanvases();
  mountBiome(activeSpec, 1);
  show();
  draw(last, 0);

  window.addEventListener('resize', resize, { signal: opts.signal });
  window.addEventListener('pointermove', (e) => (pointer = { x: e.clientX / stage.zoom, y: e.clientY / stage.zoom }), {
    passive: true,
    signal: opts.signal,
  });
  document.addEventListener('pointerleave', () => (pointer = null), { signal: opts.signal });
  quality.onChange(() => {
    fitCanvases();
    draw(last, 0);
  });

  if (!still) {
    let wasHidden = document.hidden;
    const loop = (now: number) => {
      if (opts.signal.aborted) return;
      if (document.hidden) {
        wasHidden = true;
      } else {
        if (wasHidden) {
          wasHidden = false;
          drawn = last = now;
        }
        const interval = 1000 / quality.now.waterFps - 1.5;
        if (now - last >= interval) draw((last = now));
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  const disposeAll = () => {
    for (const entry of live) entry.instance.dispose();
    live.length = 0;
    glintsRenderer?.dispose();
  };
  opts.signal.addEventListener('abort', disposeAll);

  const bridge: FaunaBridge = {
    get live() {
      return live.map((e) => ({ id: e.spec.id, spec: e.spec, world: e.instance.world, weight: e.weight, key: e.key, swell: e.swell }));
    },
    get day() {
      return time === 'day';
    },
    get dayValue() {
      return day;
    },
    get solar() {
      return solar;
    },
    get speed() {
      return speed;
    },
    get simTime() {
      return simTime;
    },
    get glints() {
      return quality.now.glints ? glintsImg : undefined;
    },
    get generation() {
      return generation;
    },
    get pointer() {
      return pointer;
    },
  };

  return {
    bridge,
    get biome() {
      return activeSpec;
    },
    get time() {
      return time;
    },
    get sun() {
      return targetSun;
    },
    get speed() {
      return speed;
    },
    setSpeed(mult: number) {
      speed = clampSpeed(mult);
    },
    setBiome(next: BiomeSpec) {
      if (next === activeSpec) return;
      quality.settle();
      activeSpec = next;
      // Reuse an already-fading instance of the same spec if user toggled back mid-fade.
      const existingIdx = live.findIndex((e) => e.spec === next);
      if (existingIdx >= 0) {
        const [reused] = live.splice(existingIdx, 1);
        live.push(reused);
      } else {
        mountBiome(next, still ? 1 : 0);
      }
      if (still) {
        while (live.length > 1) live.shift()!.instance.dispose();
        live[0].weight = 1;
      }
      show();
    },
    setTime(t: Time) {
      quality.settle();
      time = t;
      targetSun = t === 'day' ? 12 : 0;
      show();
    },
    setSun(hour: number) {
      quality.settle();
      targetSun = ((hour % 24) + 24) % 24;
      time = computeSolar(targetSun).daylight >= 0.45 ? 'day' : 'night';
      show();
    },
    reroll() {
      quality.settle(3000);
      const go = () => {
        for (const entry of live) entry.instance.dispose();
        live.length = 0;
        generation++;
        mountBiome(activeSpec, 1);
        resize();
      };
      if (still) return go();
      opts.root.classList.add('koipond-rerolling');
      setTimeout(() => {
        if (opts.signal.aborted) return;
        go();
        opts.root.classList.remove('koipond-rerolling');
      }, 250);
    },
  };
}
