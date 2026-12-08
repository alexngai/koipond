// Default composable water biome runtime using the parameterized water.glsl shader, with
// automatic baked benthos albedo + heightmap draping, dynamic flora stepping/rendering, and
// merged benthos + flora habitats.
import PRELUDE from '../water/prelude.glsl?raw';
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
  const composed = hasBenthos
    ? composeBenthos(spec.benthos, CELL, {
        ...spec.benthosLayout,
        dir: spec.benthosLayout?.dir ?? dir,
      })
    : null;

  const defines = [
    spec.depthMode === 'noise' ? '#define DEPTH_NOISE' : '',
    hasBenthos ? '#define USE_BENTHOS' : '',
  ]
    .filter(Boolean)
    .join('\n');
  const frag = PRELUDE + '\n' + defines + '\n' + SWELL + WATER;
  const floorGl = ctx.slots.floor.gl;
  const floorProg = cachedProgram(floorGl, frag, WATER_SHADER_UNIFORMS); // the floor only: the runtime draws the surface layers

  const benthosTex: Target | null = hasBenthos ? createTarget(floorGl) : null;
  const bumpTex: Target | null = hasBenthos ? createTarget(floorGl) : null;

  let area: [number, number] = [0, 0];
  let heights: { data: Uint8ClampedArray; w: number; h: number } | null = null;
  let benthosHabitats: Habitat[] = [];
  let allHabitats: Habitat[] = [];

  const sampleEffDepth = (sx: number, sy: number): number => {
    if (heights) {
      const ix = Math.max(0, Math.min(heights.w - 1, Math.round(sx)));
      const iy = Math.max(0, Math.min(heights.h - 1, Math.round(heights.h - stage.h + sy)));
      const off = (iy * heights.w + ix) * 4;
      const liftNorm = heights.data[off] / 255;
      if (heights.data[off + 2] > 127) {
        return Math.max(0.04, Math.min(1, heights.data[off + 1] / 255 - liftNorm * 0.72));
      }
      if (spec.depthMode !== 'noise') {
        const denom = Math.abs(dir[0]) * stage.w + Math.abs(dir[1]) * stage.h || 1;
        const fy = stage.h - sy;
        const lin = Math.max(0, Math.min(1, 0.5 - ((sx - 0.5 * stage.w) * dir[0] + (fy - 0.5 * stage.h) * dir[1]) / denom));
        return Math.max(0.04, Math.min(1, lin - liftNorm * 0.72));
      }
      return Math.max(0.08, Math.min(1, 0.48 - liftNorm * 0.4));
    }
    const denom = Math.abs(dir[0]) * stage.w + Math.abs(dir[1]) * stage.h || 1;
    const fy = stage.h - sy;
    return Math.max(0, Math.min(1, 0.5 - ((sx - 0.5 * stage.w) * dir[0] + (fy - 0.5 * stage.h) * dir[1]) / denom));
  };

  const world = createWaterWorld({
    optics: spec.optics,
    getSize: ctx.getSize,
    getDay: ctx.getDay,
    getDisturbances: ctx.getDisturbances,
    emitDisturbance: ctx.emitDisturbance,
    getHabitats: () => allHabitats,
    shadowDepth: hasBenthos || spec.depthMode !== 'noise' ? sampleEffDepth : undefined,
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
    setSolarUniforms(gl, u, ctx.slots.solar);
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
    swell: { dir, seed },
    resize,
    draw(slots: RenderSlots, t: number, dt: number, weight: number, day: number) {
      if (weight < 0.003) return;
      drawLayer(slots.floor, floorProg, 0, slots.floorScale, t, weight, day);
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
