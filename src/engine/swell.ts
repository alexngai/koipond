// The slope of swell.glsl's two main swells on the CPU, so the fauna can be bent by the waves the surface
// layers draw. Without the shader's noise warp (its sin hash can't be matched here), so the heading,
// wavelength and speed line up with the sheen, the exact crests only roughly. Over them, a few short
// wind-chop wavelets in place of the shader's noise chop: too fine to line up with anything, they make
// the outlines below waver.
import type { Vec2 } from './world';

const CELL = 220; // gl.ts's CELL: not imported, as gl.ts pulls in ?raw shaders node can't load

/** (x, y) CSS px on a stage h px tall, t seconds -> the swell's slope there, about -1..1 each way, y down. */
export function swellSlope(dir: readonly [number, number], scale = 0.48, speed = 0.32) {
  const sl = Math.hypot(dir[0], dir[1]) || 1;
  const sx = dir[0] / sl, sy = dir[1] / sl;
  // As oceanSwellGrad's caller: swDir = norm(sun*0.88 + perp(sun)*0.48), dir2 = norm(swDir*0.81 - perp(swDir)*0.59).
  let ax = sx * 0.88 - sy * 0.48, ay = sy * 0.88 + sx * 0.48;
  const al = Math.hypot(ax, ay);
  ax /= al, ay /= al;
  let bx = ax * 0.81 + ay * 0.59, by = ay * 0.81 - ax * 0.59;
  const bl = Math.hypot(bx, by);
  bx /= bl, by /= bl;
  const k1 = scale * 2.1, k2 = scale * 3.45;
  const a1 = (0.48 * 2.3 * k1) / (scale * 2.5), a2 = (0.26 * 2.1 * k2) / (scale * 2.5);
  // Chop: [heading off the swell (rad), wavenumber, phase speed, amplitude], about 75-130 px waves.
  const chop = ([[0.49, 17, 5.5, 0.26], [-0.38, 23, 7.0, 0.22], [1.13, 13, 4.2, 0.2]] as const).map(([r, k, w, a]) => {
    const c = Math.cos(r), s = Math.sin(r);
    return { x: ax * c - ay * s, y: ax * s + ay * c, k: k * scale, w, a };
  });
  return (x: number, y: number, h: number, t: number): Vec2 => {
    const px = x / CELL, py = (h - y) / CELL, tSw = t * speed;
    const ph1 = (px * ax + py * ay) * k1 - tSw * 1.05;
    const ph2 = (px * bx + py * by) * k2 - tSw * 1.42;
    const d1 = a1 * Math.exp((Math.sin(ph1) - 1) * 1.15) * Math.cos(ph1);
    const d2 = a2 * Math.exp((Math.sin(ph2) - 1) * 1.05) * Math.cos(ph2);
    let gx = ax * d1 + bx * d2, gy = ay * d1 + by * d2;
    for (const c of chop) {
      const d = c.a * Math.cos((px * c.x + py * c.y) * c.k - tSw * c.w);
      gx += c.x * d, gy += c.y * d;
    }
    return { x: gx, y: -gy };
  };
}
