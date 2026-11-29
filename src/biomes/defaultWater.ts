// Default composable water biome runtime using the parameterized water.glsl shader, with
// automatic baked benthos albedo + heightmap draping and habitat emission when `spec.benthos` is set.
import PRELUDE from '../water/prelude.glsl?raw';
import WATER from '../engine/water.glsl?raw';
import {
  CELL,
  WATER_SHADER_UNIFORMS,
  cachedProgram,
  createTarget,
  deleteTarget,
  setOpticsUniforms,
  sizeTarget,
  type Target,
} from '../engine/gl';
import { createWaterWorld, type Habitat } from '../engine/world';
import { BENTHOS_MAX_LIFT, composeBenthos } from '../benthos/index';
import { stage } from '../water/stage';
import { setDefaultBiomeFactory, type BiomeCreateContext, type BiomeInstance, type BiomeSpec, type RenderSlots } from './types';

const QUARTER = 4;

export function createDefaultWaterBiome(ctx: BiomeCreateContext, spec: BiomeSpec): BiomeInstance {
  const heading = Math.random() * Math.PI * 2;
  const dir: [number, number] = [Math.cos(heading), Math.sin(heading)];
  const seed: [number, number] = [Math.random() * 100, Math.random() * 100];

  const hasBenthos = spec.benthos.length > 0;
  const composed = hasBenthos ? composeBenthos(spec.benthos, CELL) : null;

  const defines = [
    spec.depthMode === 'noise' ? '#define DEPTH_NOISE' : '',
    hasBenthos ? '#define USE_BENTHOS' : '',
  ]
    .filter(Boolean)
    .join('\n');
  const frag = PRELUDE + '\n' + defines + '\n' + WATER;
  const floorGl = ctx.slots.floor.gl;
  const floorProg = cachedProgram(floorGl, frag, WATER_SHADER_UNIFORMS);

  const benthosTex: Target | null = hasBenthos ? createTarget(floorGl) : null;
  const bumpTex: Target | null = hasBenthos ? createTarget(floorGl) : null;

  let area: [number, number] = [0, 0];
  let heights: { data: Uint8ClampedArray; w: number; h: number } | null = null;
  let habitats: Habitat[] = [];

  const world = createWaterWorld({
    optics: spec.optics,
    getSize: ctx.getSize,
    getDay: ctx.getDay,
    getDisturbances: ctx.getDisturbances,
    emitDisturbance: ctx.emitDisturbance,
    getHabitats: () => habitats,
    relief: (x, y) => {
      if (!heights) return 0;
      const ix = Math.round(x);
      const iy = Math.round(heights.h - stage.h + y);
      if (ix < 0 || ix >= heights.w || iy < 0 || iy >= heights.h) return 0;
      return heights.data[(iy * heights.w + ix) * 4] / 255;
    },
  });

  const resize = () => {
    if (!composed || !benthosTex || !bumpTex) return;
    habitats = composed.getHabitats(stage.h);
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
  };

  return {
    id: spec.id,
    world,
    resize,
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
      gl.uniform1f(u.u_tallest, BENTHOS_MAX_LIFT);
      setOpticsUniforms(gl, u, spec.optics, spec.rampTransitions);
      if (benthosTex && bumpTex && area[0] > 0) {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, benthosTex.tex);
        gl.uniform1i(u.u_benthos, 2);
        gl.activeTexture(gl.TEXTURE6);
        gl.bindTexture(gl.TEXTURE_2D, bumpTex.tex);
        gl.uniform1i(u.u_benthosBump, 6);
        gl.uniform2f(u.u_bedView, area[0] / CELL, area[1] / CELL);
        gl.activeTexture(gl.TEXTURE0);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    glintPass(weight: number) {
      return { weight, optics: spec.optics };
    },
    dispose() {
      deleteTarget(floorGl, benthosTex);
      deleteTarget(floorGl, bumpTex);
    },
  };
}

setDefaultBiomeFactory(createDefaultWaterBiome);
