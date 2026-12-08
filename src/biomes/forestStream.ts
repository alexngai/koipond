// Curated Forest Stream biome: terrain-first woodland stream carved through a mossy ravine,
// with 2D stream-function flow around both jagged banks and emergent moss-capped boulders,
// stepped rapids & calm pools, coast-style fractured bank crags, swaying ferns, fallen maple
// leaves, overhanging forest canopy, and channel-mouth salmon wraparound.
import PRELUDE from '../water/prelude.glsl?raw';
import FOREST_STREAM from '../water/forestStream.glsl?raw';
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
import { CURRENT, USUAL } from '../water/stream';
import {
  createForestTerrain,
  createTerrainSurfaceFx,
  terrainCurlAt,
  terrainDepthAt,
  terrainFlowAt,
  wrapTerrainStage,
  type ForestTerrain,
} from '../water/forestTerrain';
import { createForestBanks } from '../water/forestBanks';
import { stage } from '../water/stage';
import { defineBiome, type BiomeCreateContext, type BiomeInstance, type BiomeSpec, type RenderSlots } from './types';

const QUARTER = 4;

const FOREST_STREAM_UNIFORMS = [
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
  'u_emergent',
  'u_emergentCount',
  'u_cascades',
  'u_cascadeDirs',
  'u_cascadeCount',
  'u_terrainTex',
  'u_terrainView',
  'u_current',
  'u_debug',
  'u_foamView',
  'u_dt',
  'u_foam',
  'u_bed',
  'u_bedView',
  'u_bump',
] as const;

export const FOREST_STREAM_OPTICS = {
  dayRamp: [
    { at: 0, color: [0.42, 0.56, 0.50] as const },
    { at: 1, color: [0.14, 0.33, 0.35] as const },
  ],
  nightRamp: [
    { at: 0, color: [0.06, 0.11, 0.12] as const },
    { at: 1, color: [0.025, 0.055, 0.08] as const },
  ],
  absorption: [0.84, 0.94, 1.0] as const,
  caustics: {
    scale: 3.2,
    width: [0.02475, 0.045] as const,
    speed: 0.675,
    offset: [23, 19] as const,
    dayColor: [1.0, 0.94, 0.78] as const,
    nightColor: [0.52, 0.64, 0.70] as const,
    glintStrength: 0.52,
    glintColor: [1.0, 0.94, 0.78] as const,
    glintWidth: [0.02475, 0.045] as const,
  },
  faunaLook: {
    day: { vivid: 1.05, light: 1, glintAlpha: 0.95 },
    night: { vivid: 0.95, light: 0.95, glintAlpha: 0.9 },
  },
} as const;

function uploadTerrainTexture(gl: WebGLRenderingContext, tex: WebGLTexture, terrain: ForestTerrain) {
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, terrain.gw, terrain.gh, 0, gl.RGBA, gl.UNSIGNED_BYTE, terrain.packed);
  gl.activeTexture(gl.TEXTURE0);
}

function createForestStreamBiome(ctx: BiomeCreateContext, spec: BiomeSpec): BiomeInstance {
  const terrain = createForestTerrain(CELL);
  const dir = terrain.dir;
  const seed: [number, number] = [Math.random() * 100, Math.random() * 100];
  const surfaceFx = createTerrainSurfaceFx(terrain, CELL);
  const banks = createForestBanks(terrain, CELL);

  const floorGl = ctx.slots.floor.gl;
  const surfGl = ctx.slots.surface.gl;

  const mainSrc = PRELUDE + FOREST_STREAM;
  const floorProg = cachedProgram(floorGl, mainSrc, FOREST_STREAM_UNIFORMS);
  const surfProg = cachedProgram(surfGl, mainSrc, FOREST_STREAM_UNIFORMS);
  const bedPass = cachedProgram(floorGl, PRELUDE + '\n#define BED_PASS\n' + FOREST_STREAM, FOREST_STREAM_UNIFORMS);
  const bumpPass = cachedProgram(floorGl, PRELUDE + '\n#define HEIGHT_PASS\n' + FOREST_STREAM, FOREST_STREAM_UNIFORMS);
  const foamStep = cachedProgram(surfGl, PRELUDE + '\n#define FOAM_STEP\n' + FOREST_STREAM, FOREST_STREAM_UNIFORMS);

  const floorTerrainTex = floorGl.createTexture()!;
  const surfTerrainTex = surfGl.createTexture()!;
  uploadTerrainTexture(floorGl, floorTerrainTex, terrain);
  uploadTerrainTexture(surfGl, surfTerrainTex, terrain);

  const bed: Target = createTarget(floorGl);
  const bump: Target = createTarget(floorGl);
  const foam: [Target, Target] = [createTarget(surfGl), createTarget(surfGl)];
  let curFoam = 0;
  let area: [number, number] = [0, 0];
  let habitats: Habitat[] = [];

  const view = (): [number, number] => [area[0] / CELL, area[1] / CELL];

  const bindCommon = (
    gl: WebGLRenderingContext,
    u: Program['u'],
    terrainTex: WebGLTexture,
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
    gl.uniform4fv(u.u_stones, terrain.stones.data);
    gl.uniform1i(u.u_stoneCount, terrain.stones.count);
    gl.uniform4fv(u.u_emergent, terrain.emergentData);
    gl.uniform1i(u.u_emergentCount, terrain.emergent.length);
    gl.uniform4fv(u.u_cascades, terrain.cascadeData);
    gl.uniform4fv(u.u_cascadeDirs, terrain.cascadeDirs);
    gl.uniform1i(u.u_cascadeCount, terrain.cascades.length);
    gl.uniform2f(u.u_terrainView, terrain.wCells, terrain.hCells);
    gl.uniform1f(u.u_current, CURRENT);
    gl.uniform1f(u.u_debug, ctx.debugFlow ? 1 : 0);
    gl.uniform2f(u.u_foamView, ...view());
    gl.uniform2f(u.u_bedView, ...view());
    gl.uniform1f(u.u_dt, o.dt ?? 0);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, terrainTex);
    gl.uniform1i(u.u_terrainTex, 3);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(u.u_foam, 0);
    gl.uniform1i(u.u_bed, 0);
    gl.uniform1i(u.u_bump, 5);
  };

  const renderPass = (
    gl: WebGLRenderingContext,
    prog: Program,
    terrainTex: WebGLTexture,
    into: Target,
    px: number,
    t: number,
    day: number,
    dt = 0,
  ) => {
    const w = area[0] / px;
    const h = area[1] / px;
    gl.useProgram(prog.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.fb);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    bindCommon(gl, prog.u, terrainTex, t, day, { weight: 1, layer: 0, cell: CELL / px, res: [w, h], dt });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };

  const stepFoam = (t: number, dt: number, day: number) => {
    if (!foamStep || !dt) return;
    surfGl.activeTexture(surfGl.TEXTURE0);
    surfGl.bindTexture(surfGl.TEXTURE_2D, foam[curFoam].tex);
    renderPass(surfGl, foamStep, surfTerrainTex, foam[1 - curFoam], QUARTER, t, day, dt);
    curFoam = 1 - curFoam;
  };

  const flowMeta = {
    strength: 1,
    downstream: { x: dir[0], y: -dir[1] },
    downstreamAt: (x: number, y: number) => {
      const [vx, vy] = terrainFlowAt(terrain, x / CELL, (stage.h - y) / CELL);
      const sp = Math.hypot(vx, vy);
      return sp > 0.02 ? { x: vx / sp, y: -vy / sp } : { x: dir[0], y: -dir[1] };
    },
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
    wrapBounds: (x, y, margin) => wrapTerrainStage(terrain, CELL, x, y, stage.w, stage.h, margin),
    depth: (x, y) => {
      const d = terrainDepthAt(terrain, x / CELL, (stage.h - y) / CELL);
      // Negative on mossy ravine banks AND emergent mid-stream boulders; positive in open water.
      return d <= 0 ? d * 2.5 : 0.25 + 3.0 * Math.min(1, d / 1.05);
    },
    shadowDepth: (x, y) => Math.max(0, Math.min(1, terrainDepthAt(terrain, x / CELL, (stage.h - y) / CELL) / 1.05)),
    shadowOptions: { minScale: 0.22, maxScale: 1.65, maxBlur: 2.0, deepFade: 0.24 },
    velocity: (x, y, z, _t) => {
      const cx = x / CELL;
      const cy = (stage.h - y) / CELL;
      const [vx, vy] = terrainFlowAt(terrain, cx, cy);
      const pace = 1 - 0.45 * z * z;
      return {
        vx: vx * CELL * pace,
        vy: -vy * CELL * pace,
        curl: terrainCurlAt(terrain, cx, cy),
      };
    },
  });

  const floraInstances: FloraInstance[] = spec.flora.map((f) =>
    f.create({ world, width: stage.w, height: stage.h, cell: CELL }),
  );

  const resize = () => {
    const boulderHabitats: Habitat[] = [
      ...Array.from({ length: terrain.stones.count }, (_, i) => ({
        kind: 'lee' as const,
        x: terrain.stones.data[4 * i] * CELL,
        y: stage.h - terrain.stones.data[4 * i + 1] * CELL,
        r: terrain.stones.data[4 * i + 2] * CELL,
        tags: ['boulder'],
      })),
      ...terrain.emergent.map((em) => ({
        kind: 'lee' as const,
        x: em.x * CELL,
        y: stage.h - em.y * CELL,
        r: em.r * CELL * 1.15,
        tags: ['emergent-boulder'],
      })),
    ];
    habitats = boulderHabitats;
    banks.resize();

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
        renderPass(floorGl, bedPass, floorTerrainTex, bed, 1, 0, day);
        if (bumpPass) {
          floorGl.activeTexture(floorGl.TEXTURE5);
          sizeTarget(floorGl, bump, area[0], area[1]);
          floorGl.activeTexture(floorGl.TEXTURE0);
          renderPass(floorGl, bumpPass, floorTerrainTex, bump, 1, 0, day);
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

      if (floorProg) {
        floorGl.activeTexture(floorGl.TEXTURE0);
        floorGl.bindTexture(floorGl.TEXTURE_2D, bed.tex);
        floorGl.activeTexture(floorGl.TEXTURE5);
        floorGl.bindTexture(floorGl.TEXTURE_2D, bump.tex);
        floorGl.activeTexture(floorGl.TEXTURE0);
        floorGl.viewport(0, 0, slots.floor.canvas.width, slots.floor.canvas.height);
        floorGl.useProgram(floorProg.prog);
        bindCommon(floorGl, floorProg.u, floorTerrainTex, t, day, {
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
        bindCommon(surfGl, surfProg.u, surfTerrainTex, t, day, {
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

      banks.draw(slots.sky, slots.dpr2d, t, weight, day);
      slots.markUsed('sky');
    },
    glintPass(weight: number) {
      return { weight, optics: spec.optics, drift: [dir[0] * CURRENT, dir[1] * CURRENT] };
    },
    dispose() {
      floorGl.deleteTexture(floorTerrainTex);
      surfGl.deleteTexture(surfTerrainTex);
      deleteTarget(floorGl, bed);
      deleteTarget(floorGl, bump);
      deleteTarget(surfGl, foam[0]);
      deleteTarget(surfGl, foam[1]);
    },
  };
}

export const streamBiome = defineBiome({
  id: 'stream',
  optics: FOREST_STREAM_OPTICS,
  fauna: [
    {
      species: species.salmon,
      mode: 'school',
      density: { divisor: 135000, min: 4, max: 10 },
      wade: 0.48,
    },
  ],
  create: createForestStreamBiome,
});
