// Default composable water biome runtime using the parameterized water.glsl shader, with
// automatic baked benthos albedo + heightmap draping, dynamic flora stepping/rendering, and
// merged benthos + flora habitats.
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
import type { FloraInstance } from '../flora/types';
import { stage } from '../water/stage';
import type { BiomeCreateContext, BiomeInstance, BiomeSpec, RenderSlots } from './types';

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
  const hasSurfaceSheen =
    (spec.optics.surfaceSheen?.strength ?? 0) > 0.001 || (spec.optics.surfaceSheen?.glint ?? 0) > 0.001;
  const frag = PRELUDE + '\n' + defines + '\n' + WATER;
  const floorGl = ctx.slots.floor.gl;
  const floorProg = cachedProgram(floorGl, frag, WATER_SHADER_UNIFORMS);
  const surfProg = hasSurfaceSheen ? cachedProgram(ctx.slots.surface.gl, frag, WATER_SHADER_UNIFORMS) : null;

  const benthosTex: Target | null = hasBenthos ? createTarget(floorGl) : null;
  const bumpTex: Target | null = hasBenthos ? createTarget(floorGl) : null;

  let area: [number, number] = [0, 0];
  let heights: { data: Uint8ClampedArray; w: number; h: number } | null = null;
  let benthosHabitats: Habitat[] = [];
  let allHabitats: Habitat[] = [];

  const world = createWaterWorld({
    optics: spec.optics,
    getSize: ctx.getSize,
    getDay: ctx.getDay,
    getDisturbances: ctx.getDisturbances,
    emitDisturbance: ctx.emitDisturbance,
    getHabitats: () => allHabitats,
    relief: (x, y) => {
      if (!heights) return 0;
      const ix = Math.round(x);
      const iy = Math.round(heights.h - stage.h + y);
      if (ix < 0 || ix >= heights.w || iy < 0 || iy >= heights.h) return 0;
      return heights.data[(iy * heights.w + ix) * 4] / 255;
    },
  });

  const floraInstances: FloraInstance[] = spec.flora.map((f) =>
    f.create({ world, width: stage.w, height: stage.h, cell: CELL }),
  );

  const refreshHabitats = () => {
    const floraHabitats: Habitat[] = [];
    for (const fl of floraInstances) {
      const hs = fl.getHabitats?.();
      if (hs) floraHabitats.push(...hs);
    }
    allHabitats = [...benthosHabitats, ...floraHabitats];
  };

  const resize = () => {
    if (composed && benthosTex && bumpTex) {
      benthosHabitats = composed.getHabitats(stage.h);
      allHabitats = benthosHabitats;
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
    }
    for (const fl of floraInstances) fl.resize?.(stage.w, stage.h, world);
    refreshHabitats();
  };

  const drawLayer = (
    glCtx: RenderSlots['floor'],
    prog: typeof floorProg,
    layer: 0 | 1,
    scale: number,
    t: number,
    weight: number,
    day: number,
  ) => {
    if (!prog) return;
    const { gl, canvas } = glCtx;
    gl.useProgram(prog.prog);
    const u = prog.u;
    gl.uniform1f(u.u_time, t);
    gl.uniform1f(u.u_day, day);
    gl.uniform1f(u.u_weight, weight);
    gl.uniform1f(u.u_layer, layer);
    gl.uniform1f(u.u_cell, CELL * scale);
    gl.uniform2f(u.u_res, canvas.width, canvas.height);
    gl.uniform2f(u.u_dir, dir[0], dir[1]);
    gl.uniform2f(u.u_seed, seed[0], seed[1]);
    gl.uniform1f(u.u_tallest, BENTHOS_MAX_LIFT);
    setOpticsUniforms(gl, u, spec.optics, spec.rampTransitions);
    if (layer === 0 && benthosTex && bumpTex && area[0] > 0) {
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
  };

  return {
    id: spec.id,
    world,
    resize,
    draw(slots: RenderSlots, t: number, dt: number, weight: number, day: number) {
      if (weight < 0.003) return;
      drawLayer(slots.floor, floorProg, 0, slots.floorScale, t, weight, day);
      if (surfProg) drawLayer(slots.surface, surfProg, 1, slots.surfaceScale, t, weight, day);
      for (const fl of floraInstances) {
        fl.step(dt, t, world);
        fl.draw(slots, t, weight, day, world);
      }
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
