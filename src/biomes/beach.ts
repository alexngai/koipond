// Curated Beach biome: bespoke beach.glsl 3/4 tilt surf, crag rocks, and swash sheets, plus
// trochoidal spray/goo (beach.ts), crabs & gulls (shore.ts), and sea-bound reef fish & sharks.
import PRELUDE from '../water/prelude.glsl?raw';
import SURF_GLSL from '../water/surf.glsl?raw';
import BEACH from '../water/beach.glsl?raw';
import {
  CELL,
  cachedProgram,
  createTarget,
  deleteTarget,
  setSolarUniforms,
  setSurfUniforms,
  sizeTarget,
  uploadSurfTexture,
  type Program,
  type Target,
} from '../engine/gl';
import { createWaterWorld } from '../engine/world';
import { species } from '../fauna/species';
import { TILT, groundAt, packSurf, placeSurf, surfAt, worldH, type SurfGrid } from '../water/surf';
import { createSpray } from '../water/beach';
import { createShore } from '../water/shore';
import { stage } from '../water/stage';
import { defineBiome, type BiomeCreateContext, type BiomeInstance, type BiomeSpec, type RenderSlots } from './types';

const QUARTER = 4;

const BEACH_UNIFORMS = [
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
  'u_bedView',
  'u_rocks',
  'u_surfTex',
  'u_surfGrid',
  'u_surfSize',
  'u_surfFrame',
] as const;

export const BEACH_OPTICS = {
  dayRamp: [
    { at: 0, color: [0.66, 0.78, 0.65] as const },
    { at: 0.4, color: [0.22, 0.68, 0.72] as const },
    { at: 1, color: [0.06, 0.36, 0.56] as const },
  ],
  nightRamp: [
    { at: 0, color: [0.08, 0.14, 0.18] as const },
    { at: 1, color: [0.02, 0.08, 0.14] as const },
  ],
  absorption: [0.62, 0.88, 1.0] as const,
  caustics: {
    scale: 3.2,
    width: [0.02475, 0.045] as const,
    speed: 0.675,
    offset: [17, 17] as const,
    dayColor: [0.94, 1.0, 0.98] as const,
    nightColor: [0.35, 0.52, 0.58] as const,
    glintStrength: 0.6,
    glintColor: [0.94, 1.0, 0.98] as const,
    glintScale: 4.8, // 1.5 * 3.2 (matches original glints.glsl beach caustics(q * 1.5, 0.08))
    glintWidth: [0.044, 0.08] as const,
    depthFade: [1.0, 6.0] as const,
  },
  faunaLook: {
    day: { vivid: 1.8, light: 1, glintAlpha: 0.5 },
    night: { vivid: 1, light: 1, glintAlpha: 1 },
  },
} as const;

function createBeachBiome(ctx: BiomeCreateContext, spec: BiomeSpec): BiomeInstance {
  const heading = Math.random() * Math.PI * 2;
  const dir: [number, number] = [Math.cos(heading), Math.sin(heading)];
  const seed: [number, number] = [Math.random() * 100, Math.random() * 100];
  const surf = placeSurf();
  const flecks = createSpray(surf, surf, TILT, ctx.debugFlow);
  const life = createShore();

  const floorGl = ctx.slots.floor.gl;
  const surfGl = ctx.slots.surface.gl;

  const mainSrc = PRELUDE + SURF_GLSL + BEACH;
  const rockSrc = PRELUDE + '\n#define ROCK_PASS\n' + SURF_GLSL + BEACH;
  const floorProg = cachedProgram(floorGl, mainSrc, BEACH_UNIFORMS);
  const surfProg = cachedProgram(surfGl, mainSrc, BEACH_UNIFORMS);
  const floorRockPass = cachedProgram(floorGl, rockSrc, BEACH_UNIFORMS);
  const surfRockPass = cachedProgram(surfGl, rockSrc, BEACH_UNIFORMS);

  const floorSurfTex = floorGl.createTexture()!;
  const surfSurfTex = surfGl.createTexture()!;
  const floorRocks: Target = createTarget(floorGl);
  const surfRocks: Target = createTarget(surfGl);

  let area: [number, number] = [0, 0];
  let uploaded: SurfGrid | null = null;
  let rocked: SurfGrid | null = null;

  const bindCommon = (
    gl: WebGLRenderingContext,
    u: Program['u'],
    surfTex: WebGLTexture,
    rocksTex: WebGLTexture,
    t: number,
    day: number,
    o: { weight: number; layer: number; cell: number; res: [number, number] },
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
    gl.uniform2f(u.u_bedView, area[0] / CELL, area[1] / CELL);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, surfTex);
    setSurfUniforms(gl, u, flecks.grid, surf, 3);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, rocksTex);
    gl.uniform1i(u.u_rocks, 4);
    gl.activeTexture(gl.TEXTURE0);
  };

  const drawRocks = (gl: WebGLRenderingContext, prog: Program, into: Target, surfTex: WebGLTexture, layer: 0 | 1) => {
    gl.useProgram(prog.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.fb);
    gl.viewport(0, 0, area[0], area[1]);
    gl.disable(gl.BLEND);
    const u = prog.u;
    gl.uniform1f(u.u_time, 0);
    gl.uniform1f(u.u_day, ctx.getDay());
    gl.uniform1f(u.u_weight, 1);
    gl.uniform1f(u.u_layer, layer);
    gl.uniform1f(u.u_cell, CELL);
    gl.uniform2f(u.u_res, stage.w, stage.h);
    gl.uniform2f(u.u_dir, dir[0], dir[1]);
    gl.uniform2f(u.u_seed, seed[0], seed[1]);
    gl.uniform2f(u.u_bedView, area[0] / CELL, area[1] / CELL);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, surfTex);
    setSurfUniforms(gl, prog.u, flecks.grid, surf, 3);
    gl.activeTexture(gl.TEXTURE0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };

  const world = createWaterWorld({
    optics: spec.optics,
    getSize: ctx.getSize,
    getDay: ctx.getDay,
    getDisturbances: ctx.getDisturbances,
    emitDisturbance: ctx.emitDisturbance,
    depth: (x, y) => groundAt(flecks.grid, (x * worldH()) / stage.h, (y * worldH()) / stage.h).d,
    shadowDepth: (x, y) => {
      const d = groundAt(flecks.grid, (x * worldH()) / stage.h, (y * worldH()) / stage.h).d;
      return Math.max(0, Math.min(1, d / 11));
    },
    shadowOptions: { minScale: 0.22, maxScale: 3.3, maxBlur: 3.6, deepFade: 0.44 },
    velocity: (x, y, z, t) => {
      const k = worldH() / stage.h;
      const a = surfAt(flecks.grid, surf, x * k, y * k, t);
      const amp = 18 * a.H * Math.cos(a.th) * (1 - 0.5 * z);
      return { vx: a.dirX * amp, vy: a.dirY * amp, curl: 0 };
    },
    surface: (x, y, t) => {
      const k = worldH() / stage.h;
      const a = surfAt(flecks.grid, surf, x * k, y * k, t);
      return {
        elevation: (-0.5 * TILT * a.z) / k,
        foam: a.foam,
        phase: a.th,
        dir: { x: a.dirX, y: a.dirY },
      };
    },
    refractsFauna: true,
  });

  const resize = (slots: RenderSlots) => {
    flecks.resize();
    life.resize();
    if (flecks.grid !== uploaded) {
      uploaded = flecks.grid;
      const packed = packSurf(uploaded);
      uploadSurfTexture(slots.floor.gl, floorSurfTex, 3, uploaded, slots.floor.half, slots.floor.halfLinear, packed);
      uploadSurfTexture(slots.surface.gl, surfSurfTex, 3, uploaded, slots.surface.half, slots.surface.halfLinear, packed);
    }

    const need: [number, number] = [
      Math.ceil(Math.max(stage.sw, stage.w) / QUARTER) * QUARTER,
      Math.ceil(Math.max(stage.sh, stage.h) / QUARTER) * QUARTER,
    ];
    if (need[0] > area[0] || need[1] > area[1]) {
      area = need;
      floorGl.activeTexture(floorGl.TEXTURE4);
      sizeTarget(floorGl, floorRocks, area[0], area[1]);
      floorGl.activeTexture(floorGl.TEXTURE0);
      surfGl.activeTexture(surfGl.TEXTURE4);
      sizeTarget(surfGl, surfRocks, area[0], area[1]);
      surfGl.activeTexture(surfGl.TEXTURE0);
      rocked = null;
    }

    if (rocked !== flecks.grid && floorRockPass && surfRockPass) {
      rocked = flecks.grid;
      drawRocks(floorGl, floorRockPass, floorRocks, floorSurfTex, 0);
      drawRocks(surfGl, surfRockPass, surfRocks, surfSurfTex, 1);
      const [w, h] = [Math.min(Math.floor(stage.w), area[0]), Math.min(Math.floor(stage.h), area[1])];
      const data = new Uint8Array(w * h * 4);
      surfGl.bindFramebuffer(surfGl.FRAMEBUFFER, surfRocks.fb);
      surfGl.readPixels(0, 0, w, h, surfGl.RGBA, surfGl.UNSIGNED_BYTE, data);
      surfGl.bindFramebuffer(surfGl.FRAMEBUFFER, null);
      flecks.rocks = { w, data };
    }
  };

  return {
    id: spec.id,
    world,
    resize,
    draw(slots: RenderSlots, t: number, dt: number, weight: number, day: number) {
      if (weight < 0.003) return;
      if (floorProg) {
        floorGl.viewport(0, 0, slots.floor.canvas.width, slots.floor.canvas.height);
        floorGl.useProgram(floorProg.prog);
        bindCommon(floorGl, floorProg.u, floorSurfTex, floorRocks.tex, t, day, {
          weight,
          layer: 0,
          cell: CELL * slots.floorScale,
          res: [slots.floor.canvas.width, slots.floor.canvas.height],
        });
        floorGl.drawArrays(floorGl.TRIANGLES, 0, 3);
      }
      if (surfProg) {
        surfGl.viewport(0, 0, slots.surface.canvas.width, slots.surface.canvas.height);
        surfGl.useProgram(surfProg.prog);
        bindCommon(surfGl, surfProg.u, surfSurfTex, surfRocks.tex, t, day, {
          weight,
          layer: 1,
          cell: CELL * slots.surfaceScale,
          res: [slots.surface.canvas.width, slots.surface.canvas.height],
        });
        surfGl.drawArrays(surfGl.TRIANGLES, 0, 3);
      }
      if (flecks.draw(slots.particles, slots.sky, slots.goo?.ctx ?? null, t, weight, day)) {
        slots.markUsed('particles');
        slots.markUsed('sky');
        if (slots.goo) slots.markUsed('goo');
      } else if (ctx.debugFlow) {
        slots.markUsed('particles');
      }
      const drawn = life.draw(slots.canopy, slots.sky, t, dt, weight, day, flecks.grid);
      if (drawn.crabs) slots.markUsed('canopy');
      if (drawn.gulls) slots.markUsed('sky');
    },
    glintPass(weight: number) {
      return { weight, optics: spec.optics, surf: { grid: flecks.grid, swell: surf } };
    },
    dispose() {
      floorGl.deleteTexture(floorSurfTex);
      surfGl.deleteTexture(surfSurfTex);
      deleteTarget(floorGl, floorRocks);
      deleteTarget(surfGl, surfRocks);
    },
  };
}

export const beachBiome = defineBiome({
  id: 'beach',
  optics: BEACH_OPTICS,
  fauna: [
    { species: species.reefFish, mode: 'school', density: { divisor: 18000, min: 20, max: 60 }, wade: 0.8 },
    { species: species.reefShark, mode: 'solitary', count: 2, wade: 3.0 },
  ],
  create: createBeachBiome,
});
