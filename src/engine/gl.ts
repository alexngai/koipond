// Shared WebGL helpers, program caching, surf texture upload, and parameterized glints renderer.
import PRELUDE from '../water/prelude.glsl?raw';
import GLINTS from './glints.glsl?raw';
import SWELL from './swell.glsl?raw';
import SURFDEPTH from './surfdepth.glsl?raw';
import SURFACE from './surface.glsl?raw';
import { packSurf, worldH, type SurfGrid, type Swell } from '../water/surf';
import type { SolarState } from './solar';
import type { DepthStop, WaterOptics } from './world';

export const CELL = 220; // CSS px per water pattern cell
const VERT = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

export type Target = { tex: WebGLTexture; fb: WebGLFramebuffer };
export type UniformMap = Record<string, WebGLUniformLocation | null>;
export type Program = { prog: WebGLProgram; u: UniformMap };

export interface GLContext {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  half: OES_texture_half_float | null;
  halfLinear: OES_texture_half_float_linear | null;
}

export function createGLContext(canvas: HTMLCanvasElement): GLContext | null {
  const gl = canvas.getContext('webgl', { antialias: false });
  if (!gl) return null;
  initFullscreenTriangle(gl);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  return {
    canvas,
    gl,
    half: gl.getExtension('OES_texture_half_float'),
    halfLinear: gl.getExtension('OES_texture_half_float_linear'),
  };
}

export function initFullscreenTriangle(gl: WebGLRenderingContext) {
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
}

export function createTarget(gl: WebGLRenderingContext): Target {
  return { tex: gl.createTexture()!, fb: gl.createFramebuffer()! };
}

export function sizeTarget(gl: WebGLRenderingContext, t: Target, w: number, h: number) {
  gl.bindTexture(gl.TEXTURE_2D, t.tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

export function deleteTarget(gl: WebGLRenderingContext, t: Target | null | undefined) {
  if (!t) return;
  gl.deleteFramebuffer(t.fb);
  gl.deleteTexture(t.tex);
}

const programCache = new WeakMap<WebGLRenderingContext, Map<string, Program>>();

export function buildProgram(gl: WebGLRenderingContext, frag: string, uniforms: readonly string[]): Program | null {
  const prog = gl.createProgram()!;
  const shaders = (
    [
      [gl.VERTEX_SHADER, VERT],
      [gl.FRAGMENT_SHADER, frag],
    ] as const
  ).map(([type, src]) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(prog, s);
    return s;
  });
  gl.bindAttribLocation(prog, 0, 'p');
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.warn('water shader:', gl.getShaderInfoLog(shaders[1]) || gl.getProgramInfoLog(prog));
    gl.deleteProgram(prog);
    for (const s of shaders) gl.deleteShader(s);
    return null;
  }
  for (const s of shaders) gl.deleteShader(s);
  return { prog, u: Object.fromEntries(uniforms.map((n) => [n, gl.getUniformLocation(prog, n)])) };
}

/** Compiles and caches a shader program per WebGL context keyed by fragment source. */
export function cachedProgram(gl: WebGLRenderingContext, frag: string, uniforms: readonly string[]): Program | null {
  let map = programCache.get(gl);
  if (!map) programCache.set(gl, (map = new Map()));
  let p = map.get(frag);
  if (!p) {
    const built = buildProgram(gl, frag, uniforms);
    if (!built) return null;
    map.set(frag, (p = built));
  }
  return p;
}

export function uploadSurfTexture(
  gl: WebGLRenderingContext,
  tex: WebGLTexture,
  unit: number,
  grid: SurfGrid,
  half: OES_texture_half_float | null,
  halfLinear: OES_texture_half_float_linear | null,
  packed?: Uint16Array,
) {
  if (!half) return;
  const data = packed ?? packSurf(grid);
  const filter = halfLinear ? gl.LINEAR : gl.NEAREST;
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, grid.nx, grid.ny * 4, 0, gl.RGBA, half.HALF_FLOAT_OES, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.activeTexture(gl.TEXTURE0);
}

export function setSurfUniforms(gl: WebGLRenderingContext, u: UniformMap, g: SurfGrid, s: Pick<Swell, 'period' | 'seed'>, unit: number) {
  gl.uniform1i(u.u_surfTex, unit);
  gl.uniform4f(u.u_surfGrid, g.x0, g.y0, g.step, worldH());
  gl.uniform4f(u.u_surfSize, g.nx, g.ny, s.period, s.seed);
  gl.uniform4f(u.u_surfFrame, g.frame.cx, g.frame.cy, g.frame.n[0], g.frame.n[1]);
}

function packRamp4(ramp: readonly DepthStop[]): Float32Array {
  const out = new Float32Array(12);
  for (let i = 0; i < 4; i++) {
    const stop = ramp[Math.min(i, ramp.length - 1)] ?? { at: 0, color: [0, 0, 0] };
    out[i * 3] = stop.color[0];
    out[i * 3 + 1] = stop.color[1];
    out[i * 3 + 2] = stop.color[2];
  }
  return out;
}

export const WATER_SHADER_UNIFORMS = [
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
  'u_dayCol',
  'u_nightCol',
  'u_rampLo',
  'u_rampHi',
  'u_absorption',
  'u_causticScale',
  'u_causticWidth',
  'u_causticSpeed',
  'u_causticOffset',
  'u_causticDay',
  'u_causticNight',
  'u_causticFloorDay',
  'u_causticFloorNight',
  'u_rayParams',
  'u_rayDay',
  'u_rayNight',
  'u_sheenParams',
  'u_motes',
  'u_tallest',
  'u_benthos',
  'u_benthosBump',
  'u_bedView',
  'u_surfTex',
  'u_surfGrid',
  'u_surfSize',
  'u_surfFrame',
] as const;

export function setOpticsUniforms(
  gl: WebGLRenderingContext,
  u: UniformMap,
  optics: WaterOptics,
  rampTransitions?: { lo: readonly [number, number, number]; hi: readonly [number, number, number] },
) {
  gl.uniform3fv(u.u_dayCol, packRamp4(optics.dayRamp));
  gl.uniform3fv(u.u_nightCol, packRamp4(optics.nightRamp));
  if (rampTransitions) {
    gl.uniform3f(u.u_rampLo, ...rampTransitions.lo);
    gl.uniform3f(u.u_rampHi, ...rampTransitions.hi);
  } else {
    const stops = [0, 1, 2, 3].map((i) => optics.dayRamp[Math.min(i, optics.dayRamp.length - 1)]?.at ?? 1);
    gl.uniform3f(u.u_rampLo, stops[0], stops[1] * 0.6, stops[2] * 0.85);
    gl.uniform3f(u.u_rampHi, Math.max(stops[1], stops[0] + 0.01), Math.max(stops[2], stops[1] + 0.01), Math.max(stops[3], stops[2] + 0.01));
  }
  gl.uniform3f(u.u_absorption, ...optics.absorption);
  const c = optics.caustics;
  gl.uniform1f(u.u_causticScale, c.scale);
  gl.uniform2f(u.u_causticWidth, c.width[0], c.width[1]);
  gl.uniform1f(u.u_causticSpeed, c.speed);
  gl.uniform2f(u.u_causticOffset, c.offset?.[0] ?? 17, c.offset?.[1] ?? 17);
  gl.uniform3f(u.u_causticDay, ...c.dayColor);
  gl.uniform3f(u.u_causticNight, ...c.nightColor);
  const fd = optics.floorCausticDay ?? [1.6, 0.8];
  const fn = optics.floorCausticNight ?? [1.0, 1.0];
  gl.uniform2f(u.u_causticFloorDay, fd[0], fd[1]);
  gl.uniform2f(u.u_causticFloorNight, fn[0], fn[1]);

  const rays = optics.lightRays;
  gl.uniform3f(u.u_rayParams, rays?.strength ?? 0, rays?.scale ?? 1.45, rays?.speed ?? 0.26);
  gl.uniform3f(u.u_rayDay, ...(rays?.dayColor ?? [0.36, 0.78, 0.98]));
  gl.uniform3f(u.u_rayNight, ...(rays?.nightColor ?? [0.16, 0.34, 0.56]));

  const sh = optics.surfaceSheen;
  gl.uniform4f(u.u_sheenParams, sh?.strength ?? 0, sh?.glint ?? 0, sh?.scale ?? 0.48, sh?.speed ?? 0.32);
  gl.uniform1f(u.u_motes, optics.motes ?? 0);
}

/** Upload continuous solar uniforms (color-temperature tint, 3D sun/moon direction, caustic tint). */
export function setSolarUniforms(gl: WebGLRenderingContext, u: UniformMap, solar?: SolarState) {
  const tint = solar?.tint ?? [1, 1, 1];
  const dir = solar?.sunDir ?? [-0.468, 0.468, 0.749];
  const ct = solar?.causticTint ?? [1, 1, 1];
  if (u.u_sunTint) gl.uniform3f(u.u_sunTint, tint[0], tint[1], tint[2]);
  if (u.u_sunDir) gl.uniform3f(u.u_sunDir, dir[0], dir[1], dir[2]);
  if (u.u_causticTint) gl.uniform3f(u.u_causticTint, ct[0], ct[1], ct[2]);
}

const SURFACE_UNIFORMS = [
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
  'u_sheenParams',
  'u_sheenDay',
  'u_sheenNight',
  'u_bubbles',
  'u_foam',
  'u_veil',
  'u_shore',
  'u_surfTex',
  'u_surfGrid',
  'u_surfSize',
  'u_surfFrame',
] as const;

/** One live biome's part in the surface pass: its crossfade weight, optics, swell heading & seed, and its surf grid (to keep off its land). */
export interface SurfacePassInput {
  weight: number;
  optics: WaterOptics;
  dir: readonly [number, number];
  seed: readonly [number, number];
  surf?: GlintPassInput['surf'];
}

const SURF_UNIT = 5; // the surface pass's surf grid texture (biomes bind 2-4, 6, 7)
const surfGrids = new WeakMap<WebGLRenderingContext, { tex: WebGLTexture; grid: SurfGrid | null }>();

/** Whether optics turn on any of surface.glsl's layers (sky sheen, sun glints, foam web, bubbles). */
export const hasSurfaceLayers = (o: WaterOptics) =>
  Math.max(o.surfaceSheen?.strength ?? 0, o.surfaceSheen?.glint ?? 0, o.surfaceSheen?.veil ?? 0, o.foam ?? 0, o.bubbles ?? 0) > 0.001;

/**
 * surface.glsl's composable layers (sky sheen, sun glints, foam web, bubbles), drawn over whatever the live biomes
 * drew on the surface canvas, for each biome whose optics turn any on: so any scene can have any of them.
 */
export function drawSurfaceLayers(
  glCtx: GLContext,
  cellPx: number,
  t: number,
  day: number,
  passes: readonly SurfacePassInput[],
  solar?: SolarState,
) {
  if (!passes.some((p) => p.weight >= 0.003 && hasSurfaceLayers(p.optics))) return;
  const { gl, canvas } = glCtx;
  const prog = cachedProgram(gl, PRELUDE + SWELL + SURFDEPTH + SURFACE, SURFACE_UNIFORMS);
  if (!prog) return;
  const u = prog.u;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.useProgram(prog.prog);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // over the biome's own surface (premultiplied)
  gl.uniform1f(u.u_time, t);
  gl.uniform1f(u.u_day, day);
  setSolarUniforms(gl, u, solar);
  gl.uniform1f(u.u_layer, 1);
  gl.uniform1f(u.u_cell, cellPx);
  gl.uniform2f(u.u_res, canvas.width, canvas.height);
  for (const pass of passes) {
    if (pass.weight < 0.003 || !hasSurfaceLayers(pass.optics)) continue;
    const sh = pass.optics.surfaceSheen;
    gl.uniform1f(u.u_weight, pass.weight);
    gl.uniform2f(u.u_dir, pass.dir[0], pass.dir[1]);
    gl.uniform2f(u.u_seed, pass.seed[0], pass.seed[1]);
    gl.uniform4f(u.u_sheenParams, sh?.strength ?? 0, sh?.glint ?? 0, sh?.scale ?? 0.48, sh?.speed ?? 0.32);
    gl.uniform3f(u.u_sheenDay, ...(sh?.dayColor ?? [0.84, 0.95, 1.0]));
    gl.uniform3f(u.u_sheenNight, ...(sh?.nightColor ?? [0.42, 0.58, 0.78]));
    gl.uniform1f(u.u_bubbles, pass.optics.bubbles ?? 0);
    gl.uniform1f(u.u_foam, pass.optics.foam ?? 0);
    gl.uniform1f(u.u_veil, sh?.veil ?? 0);
    gl.uniform1f(u.u_shore, pass.surf ? 1 : 0);
    if (pass.surf) {
      let cached = surfGrids.get(gl);
      if (!cached) surfGrids.set(gl, (cached = { tex: gl.createTexture()!, grid: null }));
      if (cached.grid !== pass.surf.grid) {
        cached.grid = pass.surf.grid;
        uploadSurfTexture(gl, cached.tex, SURF_UNIT, cached.grid, glCtx.half, glCtx.halfLinear);
      }
      gl.activeTexture(gl.TEXTURE0 + SURF_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, cached.tex);
      gl.activeTexture(gl.TEXTURE0);
      setSurfUniforms(gl, u, pass.surf.grid, pass.surf.swell, SURF_UNIT);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.blendFunc(gl.ONE, gl.ONE);
}

const GLINT_UNIFORMS = [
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
  'u_causticScale',
  'u_causticWidth',
  'u_causticSpeed',
  'u_causticOffset',
  'u_causticColor',
  'u_causticDrift',
  'u_depthFade',
  'u_surfTex',
  'u_surfGrid',
  'u_surfSize',
  'u_surfFrame',
] as const;

export interface GlintPassInput {
  weight: number;
  optics: WaterOptics;
  /** Optional drift in cells/s (e.g. stream mean flow). */
  drift?: readonly [number, number];
  /** Optional surf grid + swell for depth-faded glints (beach). */
  surf?: { grid: SurfGrid; swell: Pick<Swell, 'period' | 'seed'> };
}

/**
 * Offscreen WebGL caustics generator for fauna overlays: renders any number of live biomes
 * additively using each biome's WaterOptics parameters.
 */
export function createGlintsRenderer() {
  const canvas = typeof OffscreenCanvas === 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(1, 1);
  const gl = canvas.getContext('webgl', {
    antialias: false,
    preserveDrawingBuffer: !('transferToImageBitmap' in canvas),
  }) as WebGLRenderingContext | null;
  if (!gl) return null;
  const prog = buildProgram(gl, PRELUDE + SURFDEPTH + GLINTS, GLINT_UNIFORMS);
  if (!prog) return null;
  initFullscreenTriangle(gl);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.clearColor(0, 0, 0, 0);
  const surfTex = gl.createTexture()!;
  const half = gl.getExtension('OES_texture_half_float');
  const halfLinear = gl.getExtension('OES_texture_half_float_linear');
  let uploadedGrid: SurfGrid | null = null;
  let lastBitmap: ImageBitmap | null = null;

  return {
    draw(
      width: number,
      height: number,
      cellPx: number,
      t: number,
      day: number,
      passes: readonly GlintPassInput[],
      solar?: SolarState,
    ): ImageBitmap | HTMLCanvasElement {
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(prog.prog);
      const u = prog.u;
      gl.uniform1f(u.u_time, t);
      gl.uniform1f(u.u_day, day);
      setSolarUniforms(gl, u, solar);
      gl.uniform1f(u.u_layer, 0);
      gl.uniform1f(u.u_cell, cellPx);
      gl.uniform2f(u.u_res, width, height);
      gl.uniform2f(u.u_dir, 1, 0);
      gl.uniform2f(u.u_seed, 0, 0);

      for (const pass of passes) {
        if (pass.weight < 0.003) continue;
        const c = pass.optics.caustics;
        if (c.glintStrength <= 0) continue;
        const gw = c.glintWidth ?? [c.width[0] * 1.6, c.width[1] * 1.8];
        const gc = c.glintColor ?? c.dayColor;
        gl.uniform1f(u.u_weight, pass.weight);
        gl.uniform1f(u.u_causticScale, c.glintScale ?? c.scale);
        gl.uniform2f(u.u_causticWidth, gw[0], gw[1]);
        gl.uniform1f(u.u_causticSpeed, c.speed);
        gl.uniform2f(u.u_causticOffset, c.offset?.[0] ?? 17, c.offset?.[1] ?? 17);
        gl.uniform4f(u.u_causticColor, gc[0], gc[1], gc[2], c.glintStrength);
        gl.uniform2f(u.u_causticDrift, pass.drift?.[0] ?? 0, pass.drift?.[1] ?? 0);
        if (c.depthFade && pass.surf) {
          if (uploadedGrid !== pass.surf.grid) {
            uploadedGrid = pass.surf.grid;
            uploadSurfTexture(gl, surfTex, 0, uploadedGrid, half, halfLinear);
          } else {
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, surfTex);
          }
          setSurfUniforms(gl, u, pass.surf.grid, pass.surf.swell, 0);
          gl.uniform2f(u.u_depthFade, c.depthFade[0], c.depthFade[1]);
        } else {
          gl.uniform2f(u.u_depthFade, 0, 0);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      if ('transferToImageBitmap' in canvas) {
        lastBitmap?.close();
        lastBitmap = canvas.transferToImageBitmap();
        return lastBitmap;
      }
      return canvas as HTMLCanvasElement;
    },
    dispose() {
      lastBitmap?.close();
      lastBitmap = null;
      gl.deleteTexture(surfTex);
      gl.deleteProgram(prog.prog);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
