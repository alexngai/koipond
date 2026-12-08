// Curated Stream biome: bespoke stream.glsl procedural pebbles, boulders, vortex eddies, and
// advected foam, plus bubbles & maple leaves (stream.ts) and spawning salmon.
import PRELUDE from '../water/prelude.glsl?raw';
import STREAM from '../water/stream.glsl?raw';
import {
  CELL,
  cachedProgram,
  createTarget,
  deleteTarget,
  setSolarUniforms,
  sizeTarget,
  type Program,
  type Target,
} from '../engine/gl';
import type { FloraInstance } from '../flora/types';
import { createWaterWorld, type Habitat } from '../engine/world';
import { species } from '../fauna/species';
import { CURRENT, USUAL, createBubbles, curl, depthFast, flow, placePools, placeStones } from '../water/stream';
import { stage } from '../water/stage';
import { defineBiome, type BiomeCreateContext, type BiomeInstance, type BiomeSpec, type RenderSlots } from './types';

const QUARTER = 4;

const STREAM_UNIFORMS = [
  'u_time',
  'u_cell',
  'u_layer',
  'u_day',
  'u_weight',
  'u_sunTint',
  'u_sunDir',
  'u_causticTint',
  'u_res',
  'u_dir',
  'u_seed',
  'u_stones',
  'u_stoneCount',
  'u_pools',
  'u_poolCount',
  'u_current',
  'u_debug',
  'u_foamView',
  'u_dt',
  'u_foam',
  'u_bed',
  'u_flowMap',
  'u_bedView',
  'u_bump',
] as const;

export const STREAM_OPTICS = {
  dayRamp: [
    { at: 0, color: [0.46, 0.56, 0.54] as const },
    { at: 1, color: [0.18, 0.35, 0.38] as const },
  ],
  nightRamp: [
    { at: 0, color: [0.07, 0.11, 0.13] as const },
    { at: 1, color: [0.03, 0.06, 0.09] as const },
  ],
  absorption: [0.85, 0.94, 1.0] as const,
  caustics: {
    scale: 3.2,
    width: [0.02475, 0.045] as const,
    speed: 0.675,
    offset: [17, 17] as const,
    dayColor: [1.0, 0.95, 0.8] as const,
    nightColor: [0.55, 0.65, 0.72] as const,
    glintStrength: 0.55,
    glintColor: [1.0, 0.95, 0.8] as const,
    glintWidth: [0.02475, 0.045] as const,
  },
  faunaLook: {
    day: { vivid: 1, light: 1, glintAlpha: 1 },
    night: { vivid: 1, light: 1, glintAlpha: 1 },
  },
} as const;

function createStreamBiome(ctx: BiomeCreateContext, spec: BiomeSpec): BiomeInstance {
  const heading = Math.random() * Math.PI * 2;
  const dir: [number, number] = [Math.cos(heading), Math.sin(heading)];
  const seed: [number, number] = [Math.random() * 100, Math.random() * 100];
  const stones = placeStones(CELL);
  const pools = placePools(CELL);
  const surfaceFx = createBubbles(stones, pools, dir, CELL);

  const floorGl = ctx.slots.floor.gl;
  const surfGl = ctx.slots.surface.gl;

  const mainSrc = PRELUDE + STREAM;
  const floorProg = cachedProgram(floorGl, mainSrc, STREAM_UNIFORMS);
  const surfProg = cachedProgram(surfGl, mainSrc, STREAM_UNIFORMS);
  const bedPass = cachedProgram(floorGl, PRELUDE + '\n#define BED_PASS\n' + STREAM, STREAM_UNIFORMS);
  const bumpPass = cachedProgram(floorGl, PRELUDE + '\n#define HEIGHT_PASS\n' + STREAM, STREAM_UNIFORMS);
  const currentPass = cachedProgram(floorGl, PRELUDE + '\n#define CURRENT_PASS\n' + STREAM, STREAM_UNIFORMS);
  const foamStep = cachedProgram(surfGl, PRELUDE + '\n#define FOAM_STEP\n' + STREAM, STREAM_UNIFORMS);

  const bed: Target = createTarget(floorGl);
  const bump: Target = createTarget(floorGl);
  const currentMap: Target = createTarget(floorGl);
  const foam: [Target, Target] = [createTarget(surfGl), createTarget(surfGl)];
  let curFoam = 0;
  let area: [number, number] = [0, 0];
  let habitats: Habitat[] = [];

  const view = (): [number, number] => [area[0] / CELL, area[1] / CELL];

  const bindCommon = (
    gl: WebGLRenderingContext,
    u: Program['u'],
    t: number,
    day: number,
    o: { weight: number; layer: number; cell: number; res: [number, number]; dt?: number },
  ) => {
    gl.uniform1f(u.u_time, t);
    gl.uniform1f(u.u_day, day);
    setSolarUniforms(gl, u, ctx.slots.solar);
    gl.uniform1f(u.u_weight, o.weight);
    gl.uniform1f(u.u_layer, o.layer);
    gl.uniform1f(u.u_cell, o.cell);
    gl.uniform2f(u.u_res, o.res[0], o.res[1]);
    gl.uniform2f(u.u_dir, dir[0], dir[1]);
    gl.uniform2f(u.u_seed, seed[0], seed[1]);
    gl.uniform4fv(u.u_stones, stones.data);
    gl.uniform1i(u.u_stoneCount, stones.count);
    gl.uniform4fv(u.u_pools, pools.data);
    gl.uniform1i(u.u_poolCount, pools.count);
    gl.uniform1f(u.u_current, CURRENT);
    gl.uniform1f(u.u_debug, ctx.debugFlow ? 1 : 0);
    gl.uniform2f(u.u_foamView, ...view());
    gl.uniform2f(u.u_bedView, ...view());
    gl.uniform1f(u.u_dt, o.dt ?? 0);
    gl.uniform1i(u.u_foam, 0);
    gl.uniform1i(u.u_bed, 0);
    gl.uniform1i(u.u_flowMap, 1);
    gl.uniform1i(u.u_bump, 5);
  };

  const renderPass = (gl: WebGLRenderingContext, prog: Program, into: Target, px: number, t: number, day: number, dt = 0) => {
    const w = area[0] / px;
    const h = area[1] / px;
    gl.useProgram(prog.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.fb);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    bindCommon(gl, prog.u, t, day, { weight: 1, layer: 0, cell: CELL / px, res: [w, h], dt });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };

  const stepFoam = (t: number, dt: number, day: number) => {
    if (!foamStep || !dt) return;
    surfGl.activeTexture(surfGl.TEXTURE0);
    surfGl.bindTexture(surfGl.TEXTURE_2D, foam[curFoam].tex);
    renderPass(surfGl, foamStep, foam[1 - curFoam], QUARTER, t, day, dt);
    curFoam = 1 - curFoam;
  };

  const flowMeta = {
    strength: 1,
    downstream: { x: dir[0], y: -dir[1] },
    speed: CURRENT * CELL,
    brisk: CURRENT / USUAL,
  };

  const world = createWaterWorld({
    optics: spec.optics,
    getSize: ctx.getSize,
    getDay: ctx.getDay,
    getDisturbances: ctx.getDisturbances,
    emitDisturbance: ctx.emitDisturbance,
    getHabitats: () => habitats,
    getFlowMeta: () => flowMeta,
    depth: (x, y) => 0.4 + 2.6 * depthFast(stones, pools, x / CELL, (stage.h - y) / CELL),
    shadowDepth: (x, y) => depthFast(stones, pools, x / CELL, (stage.h - y) / CELL),
    shadowOptions: { minScale: 0.24, maxScale: 1.7, maxBlur: 2.1, deepFade: 0.24 },
    velocity: (x, y, z, t) => {
      const cx = x / CELL;
      const cy = (stage.h - y) / CELL;
      const [vx, vy] = flow(stones, pools, dir, cx, cy, t);
      const pace = 1 - 0.45 * z * z;
      return {
        vx: vx * CELL * pace,
        vy: -vy * CELL * pace,
        curl: curl(stones, pools, dir, cx, cy, t),
      };
    },
  });

  const floraInstances: FloraInstance[] = spec.flora.map((f) =>
    f.create({ world, width: stage.w, height: stage.h, cell: CELL }),
  );

  const resize = () => {
    const boulderHabitats: Habitat[] = Array.from({ length: stones.count }, (_, i) => ({
      kind: 'lee' as const,
      x: stones.data[4 * i] * CELL,
      y: stage.h - stones.data[4 * i + 1] * CELL,
      r: stones.data[4 * i + 2] * CELL,
      tags: ['boulder'],
    }));
    habitats = boulderHabitats;

    const need: [number, number] = [
      Math.ceil(Math.max(stage.sw, stage.w) / QUARTER) * QUARTER,
      Math.ceil(Math.max(stage.sh, stage.h) / QUARTER) * QUARTER,
    ];
    if (need[0] > area[0] || need[1] > area[1]) {
      area = need;
      const day = ctx.getDay();
      for (const t of foam) sizeTarget(surfGl, t, area[0] / QUARTER, area[1] / QUARTER);
      const now = performance.now() / 1000;
      for (let k = 80; k > 0; k--) stepFoam(now - k * 0.1, 0.1, day);

      if (bedPass) {
        sizeTarget(floorGl, bed, area[0], area[1]);
        sizeTarget(floorGl, currentMap, area[0] / QUARTER, area[1] / QUARTER);
        renderPass(floorGl, bedPass, bed, 1, 0, day);
        if (bumpPass) {
          floorGl.activeTexture(floorGl.TEXTURE5);
          sizeTarget(floorGl, bump, area[0], area[1]);
          floorGl.activeTexture(floorGl.TEXTURE0);
          renderPass(floorGl, bumpPass, bump, 1, 0, day);
        }
      }
    }

    const floraHabitats: Habitat[] = [];
    for (const fl of floraInstances) {
      fl.resize?.(stage.w, stage.h, world);
      const hs = fl.getHabitats?.();
      if (hs) floraHabitats.push(...hs);
    }
    if (floraHabitats.length) habitats = [...boulderHabitats, ...floraHabitats];
  };

  return {
    id: spec.id,
    world,
    resize,
    draw(slots: RenderSlots, t: number, dt: number, weight: number, day: number) {
      if (weight < 0.003) return;
      stepFoam(t, dt, day);
      if (currentPass) renderPass(floorGl, currentPass, currentMap, QUARTER, t, day);

      if (floorProg) {
        floorGl.activeTexture(floorGl.TEXTURE0);
        floorGl.bindTexture(floorGl.TEXTURE_2D, bed.tex);
        floorGl.activeTexture(floorGl.TEXTURE1);
        floorGl.bindTexture(floorGl.TEXTURE_2D, currentMap.tex);
        floorGl.activeTexture(floorGl.TEXTURE5);
        floorGl.bindTexture(floorGl.TEXTURE_2D, bump.tex);
        floorGl.activeTexture(floorGl.TEXTURE0);
        floorGl.viewport(0, 0, slots.floor.canvas.width, slots.floor.canvas.height);
        floorGl.useProgram(floorProg.prog);
        bindCommon(floorGl, floorProg.u, t, day, {
          weight,
          layer: 0,
          cell: CELL * slots.floorScale,
          res: [slots.floor.canvas.width, slots.floor.canvas.height],
        });
        floorGl.drawArrays(floorGl.TRIANGLES, 0, 3);
      }

      if (surfProg) {
        surfGl.activeTexture(surfGl.TEXTURE0);
        surfGl.bindTexture(surfGl.TEXTURE_2D, foam[curFoam].tex);
        surfGl.viewport(0, 0, slots.surface.canvas.width, slots.surface.canvas.height);
        surfGl.useProgram(surfProg.prog);
        bindCommon(surfGl, surfProg.u, t, day, {
          weight,
          layer: 1,
          cell: CELL * slots.surfaceScale,
          res: [slots.surface.canvas.width, slots.surface.canvas.height],
        });
        surfGl.drawArrays(surfGl.TRIANGLES, 0, 3);
      }

      for (const fl of floraInstances) {
        fl.step(dt, t, world);
        fl.draw(slots, t, weight, day, world);
      }

      surfaceFx.draw(slots.particles, slots.canopy, slots.dpr2d, t, dt, weight, day);
      slots.markUsed('particles');
      slots.markUsed('canopy');
    },
    glintPass(weight: number) {
      return { weight, optics: spec.optics, drift: [dir[0] * CURRENT, dir[1] * CURRENT] };
    },
    dispose() {
      deleteTarget(floorGl, bed);
      deleteTarget(floorGl, bump);
      deleteTarget(floorGl, currentMap);
      deleteTarget(surfGl, foam[0]);
      deleteTarget(surfGl, foam[1]);
    },
  };
}

export const riverBiome = defineBiome({
  id: 'river',
  optics: STREAM_OPTICS,
  fauna: [{ species: species.salmon, mode: 'school', density: { divisor: 90000, min: 6, max: 16 } }],
  create: createStreamBiome,
});
