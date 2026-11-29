// Default composable water biome runtime using the parameterized water.glsl shader.
import PRELUDE from '../water/prelude.glsl?raw';
import WATER from '../engine/water.glsl?raw';
import { CELL, WATER_SHADER_UNIFORMS, cachedProgram, setOpticsUniforms } from '../engine/gl';
import { createWaterWorld } from '../engine/world';
import { setDefaultBiomeFactory, type BiomeCreateContext, type BiomeInstance, type BiomeSpec, type RenderSlots } from './types';

export function createDefaultWaterBiome(ctx: BiomeCreateContext, spec: BiomeSpec): BiomeInstance {
  const heading = Math.random() * Math.PI * 2;
  const dir: [number, number] = [Math.cos(heading), Math.sin(heading)];
  const seed: [number, number] = [Math.random() * 100, Math.random() * 100];
  const defines = spec.depthMode === 'noise' ? '#define DEPTH_NOISE\n' : '';
  const frag = PRELUDE + '\n' + defines + WATER;
  const floorProg = cachedProgram(ctx.slots.floor.gl, frag, WATER_SHADER_UNIFORMS);

  const world = createWaterWorld({
    optics: spec.optics,
    getSize: ctx.getSize,
    getDay: ctx.getDay,
    getDisturbances: ctx.getDisturbances,
    emitDisturbance: ctx.emitDisturbance,
  });

  return {
    id: spec.id,
    world,
    resize() {},
    draw(slots: RenderSlots, t: number, _dt: number, weight: number, day: number) {
      if (!floorProg || weight < 0.003) return;
      const { gl, canvas } = slots.floor;
      gl.useProgram(floorProg.prog);
      const u = floorProg.u;
      gl.uniform1f(u.u_time, t);
      gl.uniform1f(u.u_day, day);
      gl.uniform1f(u.u_weight, weight);
      gl.uniform1f(u.u_layer, 0);
      gl.uniform1f(u.u_cell, CELL * slots.floorScale);
      gl.uniform2f(u.u_res, canvas.width, canvas.height);
      gl.uniform2f(u.u_dir, dir[0], dir[1]);
      gl.uniform2f(u.u_seed, seed[0], seed[1]);
      gl.uniform1f(u.u_tallest, 1);
      setOpticsUniforms(gl, u, spec.optics, spec.rampTransitions);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    glintPass(weight: number) {
      return { weight, optics: spec.optics };
    },
    dispose() {},
  };
}

setDefaultBiomeFactory(createDefaultWaterBiome);
