// Lightweight 2D vector, random, and flat-vector color-grading helpers for fauna rigs & behaviors.
import type { RGB, Vec2, WaterWorld } from '../engine/world';

export const TAU = Math.PI * 2;
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const mag = (v: Vec2) => Math.hypot(v.x, v.y);
export const add = (a: Vec2, b: Vec2, k = 1): Vec2 => ({ x: a.x + b.x * k, y: a.y + b.y * k });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Vec2, k: number): Vec2 => ({ x: a.x * k, y: a.y * k });
export const lerpV = (a: Vec2, b: Vec2, t: number): Vec2 => ({
  x: a.x * (1 - t) + b.x * t,
  y: a.y * (1 - t) + b.y * t,
});
export const norm = (v: Vec2): Vec2 => {
  const m = mag(v) || 1;
  return { x: v.x / m, y: v.y / m };
};
export const ortho = (v: Vec2): Vec2 => norm({ x: -v.y, y: v.x });
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
export const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.y * b.y;
export const rotate = (v: Vec2, a: number): Vec2 => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
};

export function parseRgba(css: string): [number, number, number, number] {
  const nums = css.match(/[\d.]+/g);
  if (!nums || nums.length < 3) return [128, 128, 128, 1];
  return [Number(nums[0]), Number(nums[1]), Number(nums[2]), nums[3] !== undefined ? Number(nums[3]) : 1];
}

export interface ColorGrader {
  setLook(vivid: number, light: number): void;
  tone(css: string): string;
  /** Applies biome look grading plus Beer-Lambert depth absorption when z > 0.42. */
  grade(css: string, z: number, world: WaterWorld): string;
}

export function createColorGrader(): ColorGrader {
  let vivid = 1;
  let light = 1;
  const cache = new Map<string, string>();

  const tone = (c: string): string => {
    if (vivid === 1 && light === 1) return c;
    let t = cache.get(c);
    if (!t) {
      const [r, g, b, a] = parseRgba(c);
      const grey = 0.213 * r + 0.715 * g + 0.072 * b;
      const R = Math.round(clamp((grey + (r - grey) * vivid) * light, 0, 255));
      const G = Math.round(clamp((grey + (g - grey) * vivid) * light, 0, 255));
      const B = Math.round(clamp((grey + (b - grey) * vivid) * light, 0, 255));
      cache.set(c, (t = a < 1 ? `rgba(${R},${G},${B},${a})` : `rgb(${R},${G},${B})`));
    }
    return t;
  };

  const deepCache = new Map<string, string>();
  let lastOptics: WaterWorld['optics'] | null = null;
  let lastDayBucket = -1;

  return {
    setLook(v: number, l: number) {
      if (v === vivid && l === light) return;
      vivid = v;
      light = l;
      cache.clear();
      deepCache.clear();
    },
    tone,
    grade(css: string, z: number, world: WaterWorld): string {
      const base = tone(css);
      if (z <= 0.42) return base;
      const dayBucket = Math.round(world.day * 20);
      if (world.optics !== lastOptics || dayBucket !== lastDayBucket) {
        deepCache.clear();
        lastOptics = world.optics;
        lastDayBucket = dayBucket;
      }
      // Smoothly blend into Beer-Lambert water absorption as creatures dive deep (0.42 -> 1.0).
      const deepFactor = clamp((z - 0.42) / 0.58, 0, 1);
      const zBucket = Math.round(deepFactor * 24);
      const key = `${base}|${zBucket}`;
      const hit = deepCache.get(key);
      if (hit !== undefined) return hit;

      const qFactor = zBucket / 24;
      const [r, g, b, a] = parseRgba(base);
      const tinted = world.tintForDepth([r, g, b] as RGB, qFactor * 0.92);
      const [tr, tg, tb] = parseRgba(tinted);
      const mr = Math.round(r + (tr - r) * qFactor);
      const mg = Math.round(g + (tg - g) * qFactor);
      const mb = Math.round(b + (tb - b) * qFactor);
      const out = a < 1 ? `rgba(${mr},${mg},${mb},${a})` : `rgb(${mr},${mg},${mb})`;
      if (deepCache.size >= 512) deepCache.clear();
      deepCache.set(key, out);
      return out;
    },
  };
}
