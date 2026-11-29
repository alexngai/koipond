// Composable multi-layer runtime: owns the shared O(1) 9-canvas stack, manages active + outgoing
// biome crossfades with clean GPU disposal, runs the parameterized glints pass, and exposes a
// per-instance FaunaBridge (zero global state).
import { CELL, createGLContext, createGlintsRenderer, type GLContext, type GlintPassInput } from './gl';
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
}

export interface FaunaBridge {
  readonly live: readonly LiveBiomeView[];
  readonly day: boolean;
  readonly dayValue: number;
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
};

export interface RuntimeOptions {
  biome: BiomeSpec;
  time: Time;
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
  const gooPipe: GooPipeline | null = blobs(gooCanvas);
  const glintsRenderer = createGlintsRenderer();

  let activeSpec = opts.biome;
  let time: Time = opts.time;
  let day = time === 'day' ? 1 : 0;
  let generation = 1;
  let nextKey = 1;
  let floorScale = 1;
  let surfaceScale = 1;
  let dpr2d = 1;
  let pointer: Vec2 | null = null;
  let glintsImg: ImageBitmap | HTMLCanvasElement | undefined;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const disturbances: Disturbance[] = [];

  const used = { understory: false, canopy: false, particles: false, goo: false, sky: false };
  const wasShown = { understory: true, canopy: true, particles: true, goo: true, sky: true };

  const slots: RenderSlots = {
    floor: floorGL,
    surface: surfaceGL,
    understory: understoryCtx,
    canopy: canopyCtx,
    particles: particlesCtx,
    goo: gooPipe,
    sky: skyCtx,
    get dpr2d() {
      return dpr2d;
    },
    get floorScale() {
      return floorScale;
    },
    get surfaceScale() {
      return surfaceScale;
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
    const entry: LiveEntry = { spec, instance, weight: initialWeight, key: nextKey++ };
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

    dpr2d = stage.dpr(1.5);
    for (const [c, x] of [
      [understoryCanvas, understoryCtx],
      [canopyCanvas, canopyCtx],
      [particlesCanvas, particlesCtx],
      [skyCanvas, skyCtx],
    ] as const) {
      c.width = Math.max(1, Math.round(stage.w * dpr2d));
      c.height = Math.max(1, Math.round(stage.h * dpr2d));
      x.setTransform(dpr2d, 0, 0, dpr2d, 0, 0);
    }
    gooPipe?.resize(stage.w, stage.h, dpr2d);
    wasShown.understory = wasShown.canopy = wasShown.particles = wasShown.goo = wasShown.sky = true;
  };

  const clearShared2D = () => {
    if (wasShown.understory) {
      understoryCtx.setTransform(1, 0, 0, 1, 0, 0);
      understoryCtx.clearRect(0, 0, understoryCanvas.width, understoryCanvas.height);
      understoryCtx.setTransform(dpr2d, 0, 0, dpr2d, 0, 0);
    }
    if (wasShown.canopy) {
      canopyCtx.setTransform(1, 0, 0, 1, 0, 0);
      canopyCtx.clearRect(0, 0, canopyCanvas.width, canopyCanvas.height);
      canopyCtx.setTransform(dpr2d, 0, 0, dpr2d, 0, 0);
    }
    if (wasShown.particles) {
      particlesCtx.setTransform(1, 0, 0, 1, 0, 0);
      particlesCtx.clearRect(0, 0, particlesCanvas.width, particlesCanvas.height);
      particlesCtx.setTransform(dpr2d, 0, 0, dpr2d, 0, 0);
    }
    if (wasShown.sky) {
      skyCtx.setTransform(1, 0, 0, 1, 0, 0);
      skyCtx.clearRect(0, 0, skyCanvas.width, skyCanvas.height);
      skyCtx.setTransform(dpr2d, 0, 0, dpr2d, 0, 0);
    }
    if (wasShown.goo) gooPipe?.clear();
  };

  const clearGL = (glCtx: GLContext) => {
    const { gl, canvas } = glCtx;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };

  let drawn = performance.now();
  let last = drawn;

  const draw = (now: number, ease = 0.15) => {
    day += ((time === 'day' ? 1 : 0) - day) * ease;
    const dt = Math.min((now - drawn) / 1000, 0.1);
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

    const t = now / 1000;
    const glintPasses: GlintPassInput[] = [];
    for (const entry of live) {
      if (entry.weight < 0.003) continue;
      entry.instance.draw(slots, t, dt, entry.weight, day);
      const gp = entry.instance.glintPass(entry.weight);
      if (gp) glintPasses.push(gp);
    }

    if (used.goo) gooPipe?.draw();
    understoryCanvas.style.visibility = used.understory ? '' : 'hidden';
    canopyCanvas.style.visibility = used.canopy ? '' : 'hidden';
    particlesCanvas.style.visibility = used.particles ? '' : 'hidden';
    gooCanvas.style.visibility = used.goo ? '' : 'hidden';
    skyCanvas.style.visibility = used.sky ? '' : 'hidden';
    wasShown.understory = used.understory;
    wasShown.canopy = used.canopy;
    wasShown.particles = used.particles;
    wasShown.goo = used.goo;
    wasShown.sky = used.sky;

    if (glintsRenderer && quality.now.glints && glintPasses.length) {
      const cw = Math.max(1, Math.ceil((stage.w * stage.zoom) / 2));
      const ch = Math.max(1, Math.ceil((stage.h * stage.zoom) / 2));
      glintsImg = glintsRenderer.draw(cw, ch, (CELL * stage.zoom) / 2, t, day, glintPasses);
    } else {
      glintsImg = undefined;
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
    const loop = (now: number) => {
      if (opts.signal.aborted) return;
      if (now - last >= 32) draw((last = now));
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
      return live.map((e) => ({ id: e.spec.id, spec: e.spec, world: e.instance.world, weight: e.weight, key: e.key }));
    },
    get day() {
      return time === 'day';
    },
    get dayValue() {
      return day;
    },
    get glints() {
      return glintsImg;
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
