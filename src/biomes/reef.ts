// Curated Reef biome: parameterized water.glsl with USE_SURF + USE_BENTHOS, composable benthos
// stamps (defaulting to shelf coral, extensible with brain/staghorn/table coral or rocks),
// wave refraction (surf.ts), and surface flecks/goo (beach.ts).
import PRELUDE from '../water/prelude.glsl?raw';
import SURF_GLSL from '../water/surf.glsl?raw';
import SWELL from '../engine/swell.glsl?raw';
import WATER from '../engine/water.glsl?raw';
import {
  CELL,
  WATER_SHADER_UNIFORMS,
  cachedProgram,
  createTarget,
  deleteTarget,
  setOpticsUniforms,
  setSolarUniforms,
  setSurfUniforms,
  sizeTarget,
  uploadSurfTexture,
  type Target,
} from '../engine/gl';
import { createWaterWorld, type Habitat } from '../engine/world';
import { BENTHOS_MAX_LIFT, benthos, benthosBed, composeBenthos } from '../benthos/index';
import type { FloraInstance } from '../flora/types';
import { species } from '../fauna/species';
import { placeReefSwell } from '../water/reef';
import { buildSurf, packSurf, surfAt, worldH, type SurfGrid } from '../water/surf';
import { createSpray } from '../water/beach';
import { stage } from '../water/stage';
import { defineBiome, type BiomeCreateContext, type BiomeInstance, type BiomeSpec, type RenderSlots } from './types';

const QUARTER = 4;

export const REEF_OPTICS = {
  dayRamp: [
    { at: 0.0, color: [0.7, 0.86, 0.64] as const },
    { at: 0.35, color: [0.42, 0.87, 0.8] as const },
    { at: 0.7, color: [0.14, 0.62, 0.82] as const },
    { at: 1.0, color: [0.045, 0.34, 0.64] as const },
  ],
  nightRamp: [
    { at: 0, color: [0.027, 0.1, 0.14] as const },
    { at: 1, color: [0.027, 0.1, 0.14] as const },
  ],
  absorption: [0.6, 0.88, 1.0] as const,
  caustics: {
    scale: 3.2,
    width: [0.02475, 0.045] as const,
    speed: 0.675,
    offset: [17, 17] as const,
    dayColor: [0.4, 0.75, 0.85] as const,
    nightColor: [0.2, 0.42, 0.48] as const,
    glintStrength: 0.5,
    glintColor: [0.94, 0.98, 1.0] as const,
    glintWidth: [0.044, 0.08] as const,
  },
  floorCausticDay: [1.6, 0.8] as const,
  floorCausticNight: [1.0, 1.0] as const,
  faunaLook: {
    day: { vivid: 1.8, light: 1, glintAlpha: 0.5 },
    night: { vivid: 1, light: 1, glintAlpha: 1 },
  },
} as const;

const REEF_RAMP_TRANSITIONS = {
  lo: [0.0, 0.2, 0.6] as const,
  hi: [0.35, 0.7, 1.0] as const,
};

export interface SurfBenthosOptions {
  /** Include 2D breaking-surf spray flecks & goo blur (default true; disable in kelp forests to keep WebGL rock surf without heavy spray particles). */
  spray?: boolean;
  /** Time multiplier on surf wave propagation, spray, and water movement (default 1). */
  waveSpeed?: number;
  /** Offshore swell period range in seconds [min, max] (default [14, 18]). */
  swellPeriod?: readonly [number, number];
  /** Offshore swell height range in meters [min, max] (default [0.6, 1]). */
  swellHeight?: readonly [number, number];
}

export function createSurfBenthosBiomeWith(opts: SurfBenthosOptions = {}) {
  const enableSpray = opts.spray !== false;
  const waveSpeed = opts.waveSpeed ?? 1;
  return (ctx: BiomeCreateContext, spec: BiomeSpec): BiomeInstance => {
    const heading = Math.random() * Math.PI * 2;
    const dir: [number, number] = [Math.cos(heading), Math.sin(heading)];
    const seed: [number, number] = [Math.random() * 100, Math.random() * 100];
    const composed = composeBenthos(spec.benthos, CELL, {
      ...spec.benthosLayout,
      dir: spec.benthosLayout?.dir ?? dir,
    });
    const swell = placeReefSwell(dir, { period: opts.swellPeriod, height: opts.swellHeight });

    const frag = PRELUDE + '\n#define USE_SURF\n#define USE_BENTHOS\n' + SWELL + SURF_GLSL + WATER;
    const floorProg = cachedProgram(ctx.slots.floor.gl, frag, WATER_SHADER_UNIFORMS);
    const surfProg = cachedProgram(ctx.slots.surface.gl, frag, WATER_SHADER_UNIFORMS);

    const floorGl = ctx.slots.floor.gl;
    const surfGl = ctx.slots.surface.gl;
    const benthosTex: Target = createTarget(floorGl);
    const bumpTex: Target = createTarget(floorGl);
    const floorSurfTex = floorGl.createTexture()!;
    const surfSurfTex = surfGl.createTexture()!;

    let area: [number, number] = [0, 0];
    let heights: { data: Uint8ClampedArray; w: number; h: number } | null = null;
    let grid: SurfGrid | null = null;
    let gridKey = '';
    let benthosHabitats: Habitat[] = [];
    let habitats: Habitat[] = [];

    const flecks = enableSpray ? createSpray(swell, () => grid, 0, false) : null;

    const sampleEffDepth = (sx: number, sy: number): number => {
      if (!heights) return 0.5;
      const ix = Math.max(0, Math.min(heights.w - 1, Math.round(sx)));
      const iy = Math.max(0, Math.min(heights.h - 1, Math.round(heights.h - stage.h + sy)));
      const off = (iy * heights.w + ix) * 4;
      const liftNorm = heights.data[off] / 255;
      let bedNorm: number;
      if (heights.data[off + 2] > 127) {
        bedNorm = heights.data[off + 1] / 255;
      } else {
        const denom = Math.abs(dir[0]) * stage.w + Math.abs(dir[1]) * stage.h || 1;
        const fy = stage.h - sy;
        bedNorm = Math.max(0, Math.min(1, 0.5 - ((sx - 0.5 * stage.w) * dir[0] + (fy - 0.5 * stage.h) * dir[1]) / denom));
      }
      return Math.max(0.04, Math.min(1, bedNorm - liftNorm * 0.72));
    };

  const world = createWaterWorld({
    optics: spec.optics,
    getSize: ctx.getSize,
    getDay: ctx.getDay,
    getDisturbances: ctx.getDisturbances,
    emitDisturbance: ctx.emitDisturbance,
    getHabitats: () => habitats,
    shadowDepth: sampleEffDepth,
    depth: (x, y) => {
      if (!grid) return 6;
      const k = worldH() / stage.h;
      return surfAt(grid, swell, x * k, y * k, 0).d;
    },
    relief: (x, y) => {
      if (!heights) return 0;
      const ix = Math.round(x);
      const iy = Math.round(heights.h - stage.h + y);
      if (ix < 0 || ix >= heights.w || iy < 0 || iy >= heights.h) return 0;
      return heights.data[(iy * heights.w + ix) * 4] / 255;
    },
    velocity: (x, y, z, t) => {
      if (!grid) return { vx: 0, vy: 0, curl: 0 };
      const k = worldH() / stage.h;
      const a = surfAt(grid, swell, x * k, y * k, t * waveSpeed);
      const amp = 14 * a.H * (0.28 + 0.72 * Math.cos(a.th)) * (1 - 0.55 * z);
      return { vx: a.dirX * amp, vy: a.dirY * amp, curl: 0 };
    },
    surface: (x, y, t) => {
      if (!grid) return { elevation: 0, foam: 0, phase: 0, dir: { x: dir[0], y: -dir[1] } };
      const k = worldH() / stage.h;
      const a = surfAt(grid, swell, x * k, y * k, t * waveSpeed);
      return { elevation: 0, foam: a.foam, phase: a.th, dir: { x: a.dirX, y: a.dirY } };
    },
  });

  const floraInstances: FloraInstance[] = spec.flora.map((f) =>
    f.create({ world, width: stage.w, height: stage.h, cell: CELL }),
  );

  const resize = (slots: RenderSlots) => {
    flecks?.resize();
    benthosHabitats = composed.getHabitats(stage.h);
    habitats = benthosHabitats;

    const need: [number, number] = [
      Math.ceil(Math.max(stage.sw, stage.w) / QUARTER) * QUARTER,
      Math.ceil(Math.max(stage.sh, stage.h) / QUARTER) * QUARTER,
    ];
    if (need[0] > area[0] || need[1] > area[1]) {
      area = need;
      floorGl.activeTexture(floorGl.TEXTURE2);
      sizeTarget(floorGl, benthosTex, area[0], area[1]);
      floorGl.pixelStorei(floorGl.UNPACK_FLIP_Y_WEBGL, true);
      floorGl.texImage2D(floorGl.TEXTURE_2D, 0, floorGl.RGBA, floorGl.RGBA, floorGl.UNSIGNED_BYTE, composed.renderAlbedo(area[0], area[1]));
      floorGl.pixelStorei(floorGl.UNPACK_FLIP_Y_WEBGL, false);

      const hCanvas = composed.renderHeight(area[0], area[1]);
      heights = { data: hCanvas.getContext('2d')!.getImageData(0, 0, area[0], area[1]).data, w: area[0], h: area[1] };

      floorGl.activeTexture(floorGl.TEXTURE6);
      sizeTarget(floorGl, bumpTex, area[0], area[1]);
      floorGl.pixelStorei(floorGl.UNPACK_FLIP_Y_WEBGL, true);
      floorGl.texImage2D(floorGl.TEXTURE_2D, 0, floorGl.RGBA, floorGl.RGBA, floorGl.UNSIGNED_BYTE, hCanvas);
      floorGl.pixelStorei(floorGl.UNPACK_FLIP_Y_WEBGL, false);
      floorGl.activeTexture(floorGl.TEXTURE0);
    }

    const key = `${stage.w}x${stage.h}`;
    if (heights && (gridKey !== key || !grid)) {
      gridKey = key;
      grid = buildSurf(swell, stage.w, stage.h, benthosBed(heights.data, heights.w, heights.h));
      const packed = packSurf(grid);
      uploadSurfTexture(slots.floor.gl, floorSurfTex, 7, grid, slots.floor.half, slots.floor.halfLinear, packed);
      uploadSurfTexture(slots.surface.gl, surfSurfTex, 7, grid, slots.surface.half, slots.surface.halfLinear, packed);
    }

    // Resize flora after benthos habitats are ready (so kelp anchors on outcrops) and merge flora habitats.
    const floraHabitats: Habitat[] = [];
    for (const fl of floraInstances) {
      fl.resize?.(stage.w, stage.h, world);
      const hs = fl.getHabitats?.();
      if (hs) floraHabitats.push(...hs);
    }
    habitats = [...benthosHabitats, ...floraHabitats];
  };

  const drawLayer = (
    glCtx: RenderSlots['floor'],
    prog: typeof floorProg,
    surfTex: WebGLTexture,
    layer: 0 | 1,
    scale: number,
    t: number,
    weight: number,
    day: number,
  ) => {
    if (!prog || !grid) return;
    const { gl, canvas } = glCtx;
    gl.useProgram(prog.prog);
    const u = prog.u;
    gl.uniform1f(u.u_time, t);
    gl.uniform1f(u.u_day, day);
    setSolarUniforms(gl, u, ctx.slots.solar);
    gl.uniform1f(u.u_weight, weight);
    gl.uniform1f(u.u_layer, layer);
    gl.uniform1f(u.u_cell, CELL * scale);
    gl.uniform2f(u.u_res, canvas.width, canvas.height);
    gl.uniform2f(u.u_dir, dir[0], dir[1]);
    gl.uniform2f(u.u_seed, seed[0], seed[1]);
    gl.uniform1f(u.u_tallest, BENTHOS_MAX_LIFT);
    setOpticsUniforms(gl, u, spec.optics, spec.rampTransitions);

    if (layer === 0) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, benthosTex.tex);
      gl.uniform1i(u.u_benthos, 2);
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, bumpTex.tex);
      gl.uniform1i(u.u_benthosBump, 6);
      gl.uniform2f(u.u_bedView, area[0] / CELL, area[1] / CELL);
    }
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, surfTex);
    setSurfUniforms(gl, u, grid, swell, 7);
    gl.activeTexture(gl.TEXTURE0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  return {
    id: spec.id,
    world,
    swell: { dir, seed },
    resize,
    draw(slots: RenderSlots, t: number, dt: number, weight: number, day: number) {
      if (weight < 0.003) return;
      const tSurf = t * waveSpeed;
      drawLayer(slots.floor, floorProg, floorSurfTex, 0, slots.floorScale, tSurf, weight, day);
      drawLayer(slots.surface, surfProg, surfSurfTex, 1, slots.surfaceScale, tSurf, weight, day);
      for (const fl of floraInstances) {
        fl.step(dt, t, world);
        fl.draw(slots, t, weight, day, world);
      }
      if (flecks && flecks.draw(slots.particles, slots.sky, slots.goo?.ctx ?? null, tSurf, weight * 0.65, day)) {
        slots.markUsed('particles');
        slots.markUsed('sky');
        if (slots.goo) slots.markUsed('goo');
      }
    },
    glintPass(weight: number) {
      return { weight, optics: spec.optics };
    },
    dispose() {
      deleteTarget(floorGl, benthosTex);
      deleteTarget(floorGl, bumpTex);
      floorGl.deleteTexture(floorSurfTex);
      surfGl.deleteTexture(surfSurfTex);
    },
  };
  };
}

export const createSurfBenthosBiome = createSurfBenthosBiomeWith({
  spray: true,
  waveSpeed: 1.55,
  swellPeriod: [9.5, 12.5],
  swellHeight: [0.62, 0.92],
});

export const reefBiome = defineBiome({
  id: 'reef',
  optics: REEF_OPTICS,
  depthMode: 'directional',
  rampTransitions: REEF_RAMP_TRANSITIONS,
  benthos: [
    benthos.shelfCoral({ density: 0.85, smallPerLarge: 2 }),
    benthos.staghornCoral({ density: 1.15 }),
    benthos.tableCoral({ density: 1.1 }),
  ],
  benthosLayout: { profile: 'auto', density: 1, cohesion: 0.68 },
  fauna: [
    {
      species: species.damsel,
      mode: 'resident',
      habitat: 'shelter',
      minHabitatRadius: 90,
      count: [4, 6],
      clusterPalette: [
        [60, 150, 255],
        [70, 215, 205],
        [255, 210, 60],
      ],
    },
    { species: species.reefFish, mode: 'school', density: { divisor: 36000, min: 12, max: 26 } },
    { species: species.anthias, mode: 'school', density: { divisor: 42000, min: 10, max: 22 } },
    { species: species.blueTang, mode: 'school', count: [2, 4], spread: 140 },
    { species: species.yellowTang, mode: 'school', count: [2, 4], spread: 140 },
    { species: species.parrotfish, mode: 'solitary', count: [2, 3] },
    { species: species.triggerfish, mode: 'solitary', count: [1, 2] },
    { species: species.bluefinTrevally, mode: 'school', count: [2, 5], spread: 130 },
  ],
  create: createSurfBenthosBiome,
});
