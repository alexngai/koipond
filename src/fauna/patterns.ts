// Composable flat-vector surface pattern generators (clipped to each rig's bodyUV(u, v) frame).
import { rand } from './math.ts';
import type { Creature, PatternInstance, SurfacePattern } from './types.ts';

type RGB = readonly [number, number, number];
type Patch = { color: string; pts: [number, number][] };

function tintRgb(rgb: RGB, light: number, vivid: number): string {
  const grey = (rgb[0] + rgb[1] + rgb[2]) / 3;
  const out = rgb.map((c) => Math.round(Math.min(255, Math.max(0, (grey + (c - grey) * vivid) * light))));
  return `rgb(${out[0]},${out[1]},${out[2]})`;
}

function rgbRangeCss(r: readonly [number, number], g: readonly [number, number], b: readonly [number, number], offset = 0): [string, string] {
  const R = ~~rand(r[0], r[1]);
  const G = ~~rand(g[0], g[1]);
  const B = ~~rand(b[0], b[1]);
  const base = `rgb(${R},${G},${B})`;
  const fin = offset
    ? `rgb(${Math.max(0, R + offset)},${Math.max(0, G + offset)},${Math.max(0, B + offset)})`
    : base;
  return [base, fin];
}

function makeBlob(u: number, v: number, ru: number, rv: number, pts = 18): [number, number][] {
  const [a, b] = [rand(0, 6.283), rand(0, 6.283)];
  return Array.from({ length: pts }, (_, k) => {
    const t = (k / pts) * 6.283;
    const r = 1 + 0.18 * Math.sin(3 * t + a) + 0.1 * Math.sin(5 * t + b);
    return [u + ru * r * Math.cos(t), v + rv * r * Math.sin(t)];
  });
}

function drawPatches(
  ctx: CanvasRenderingContext2D,
  patches: readonly Patch[],
  bodyUV: (u: number, v: number) => { x: number; y: number },
  grade: (css: string) => string,
) {
  ctx.shadowBlur = 0;
  for (const p of patches) {
    ctx.beginPath();
    for (let i = 0; i < p.pts.length; i++) {
      const q = bodyUV(p.pts[i][0], p.pts[i][1]);
      if (i === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    }
    ctx.closePath();
    ctx.fillStyle = grade(p.color);
    ctx.fill();
  }
}

const KOI_COLOURS = {
  white: [244, 239, 230] as const,
  red: [214, 66, 42] as const,
  black: [34, 31, 33] as const,
  gold: [234, 178, 62] as const,
  platinum: [222, 226, 228] as const,
  orange: [238, 124, 46] as const,
  yellow: [240, 204, 82] as const,
  brown: [140, 98, 62] as const,
  blue: [118, 140, 160] as const,
};

export const patterns = {
  /** Single flat color sampled from an RGB range (supports optional cluster color override). */
  solid(opts: {
    r: readonly [number, number];
    g: readonly [number, number];
    b: readonly [number, number];
    finOffset?: number;
  }): SurfacePattern {
    return {
      create(c: Creature): PatternInstance {
        const override = c.state.clusterColor as RGB | undefined;
        if (override) {
          const k = rand(0.85, 1.15);
          const col = `rgb(${override.map((v) => Math.min(255, Math.round(v * k))).join()})`;
          return { baseColor: col, finColor: col };
        }
        const [baseColor, finColor] = rgbRangeCss(opts.r, opts.g, opts.b, opts.finOffset ?? 0);
        return { baseColor, finColor };
      },
    };
  },

  /** Two-tone body + distinct head color (spawning sockeye salmon). */
  twoToneHead(opts: { body: RGB; head: RGB; fin: RGB }): SurfacePattern {
    return {
      create(): PatternInstance {
        const light = rand(0.92, 1.08);
        const vivid = rand(0.85, 1.1);
        return {
          baseColor: tintRgb(opts.body, light, vivid),
          headColor: tintRgb(opts.head, light, vivid),
          finColor: tintRgb(opts.fin, light, vivid),
        };
      },
    };
  },

  /** Classic Japanese koi varieties (kohaku, sanke, showa, tancho, ogon, hariwake, asagi, chagoi). */
  koiVarieties(): SurfacePattern {
    return {
      create(): PatternInstance {
        const light = rand(0.94, 1.04);
        const tone = (c: readonly number[], k = 1) => c.map((x) => Math.round(Math.min(255, x * light * k)));
        const css = (c: readonly number[], a = 1) => `rgba(${tone(c).join()},${a})`;
        const patch = (c: readonly number[], u: number, v: number, ru: number, rv: number): Patch => ({
          color: css(c),
          pts: makeBlob(u, v, ru, rv, 20),
        });
        const steps = (c: readonly number[], n: number, from = rand(0, 1) < 0.5 ? 0.04 : 0.16) =>
          Array.from({ length: n }, (_, k) =>
            patch(c, from + ((k + rand(0.3, 0.7)) * (0.82 - from)) / n, rand(-0.4, 0.4), ((0.82 - from) / n) * rand(0.35, 0.55), rand(0.7, 1.4)),
          );
        const spots = (c: readonly number[], n: number) =>
          Array.from({ length: n }, () => patch(c, rand(0.2, 0.85), rand(-0.9, 0.9), rand(0.02, 0.045), rand(0.25, 0.5)));
        const sheen = (c: readonly number[]) => [patch(tone(c, 1.12), 0.45, 0, 0.38, 0.35)];
        const { white, red, black, gold, platinum, orange, yellow, brown, blue } = KOI_COLOURS;
        const kinds: [number, () => [readonly number[], Patch[]]][] = [
          [4, () => [white, steps(red, Math.round(rand(2, 4)))]],
          [3, () => [white, [...steps(red, Math.round(rand(2, 4))), ...spots(black, Math.round(rand(3, 6)))]]],
          [
            2,
            () => [
              black,
              [
                ...steps(red, Math.round(rand(2, 3))),
                ...Array.from({ length: Math.round(rand(2, 4)) }, () => patch(white, rand(0.1, 0.8), rand(-1, 1), rand(0.05, 0.1), rand(0.4, 0.9))),
              ],
            ],
          ],
          [1, () => [white, [patch(red, 0.09, 0, 0.045, 0.55)]]],
          [
            1.5,
            () => {
              const c = [gold, platinum, yellow][Math.floor(rand(0, 3))];
              return [c, sheen(c)];
            },
          ],
          [1, () => [orange, sheen(orange)]],
          [1, () => [platinum, steps(orange, Math.round(rand(2, 3)))]],
          [1, () => [blue, [patch(orange, 0.45, 1.1, 0.35, 0.5), patch(orange, 0.45, -1.1, 0.35, 0.5), patch(tone(white, 0.95), 0.07, 0, 0.06, 0.8)]]],
          [0.7, () => [brown, sheen(brown)]],
        ];
        let pick = rand(0, kinds.reduce((sum, [w]) => sum + w, 0));
        const [base, patches] = (kinds.find(([w]) => (pick -= w) < 0) ?? kinds[0])[1]();
        return {
          baseColor: css(base),
          finColor: css(base === black ? black : white, 0.55),
          drawMarkings(ctx, bodyUV, grade) {
            drawPatches(ctx, patches, bodyUV, grade);
          },
        };
      },
    };
  },

  /** Regular or scattered pale spots + faint bars (whale shark, eagle ray). */
  spots(opts: {
    base: RGB;
    fin: RGB;
    spotColor: RGB;
    rows?: number;
    cols?: number;
    jitter?: number;
    spotRadius?: number;
    bars?: boolean;
  }): SurfacePattern {
    return {
      create(): PatternInstance {
        const light = rand(0.93, 1.07);
        const baseColor = tintRgb(opts.base, light, 1);
        const finColor = tintRgb(opts.fin, light, 1);
        const spotCss = `rgba(${opts.spotColor[0]},${opts.spotColor[1]},${opts.spotColor[2]},0.72)`;
        const barCss = `rgba(${opts.spotColor[0]},${opts.spotColor[1]},${opts.spotColor[2]},0.28)`;
        const rows = opts.rows ?? 11;
        const cols = opts.cols ?? 5;
        const jitter = opts.jitter ?? 0.025;
        const dots: [number, number, number][] = [];
        for (let r = 0; r < rows; r++) {
          const u = 0.12 + (r / Math.max(1, rows - 1)) * 0.68;
          for (let k = 0; k < cols; k++) {
            const v = -0.78 + (k / Math.max(1, cols - 1)) * 1.56;
            dots.push([
              u + rand(-jitter, jitter),
              v + rand(-jitter * 2, jitter * 2),
              (opts.spotRadius ?? 0.16) * rand(0.75, 1.25),
            ]);
          }
        }
        return {
          baseColor,
          finColor,
          drawMarkings(ctx, bodyUV, grade, creature) {
            ctx.shadowBlur = 0;
            if (opts.bars) {
              ctx.strokeStyle = grade(barCss);
              ctx.lineWidth = Math.max(1, creature.size * 0.14);
              for (let r = 1; r < rows - 1; r += 2) {
                const u = 0.14 + (r / (rows - 1)) * 0.64;
                const a = bodyUV(u, -0.82);
                const b = bodyUV(u, 0.82);
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.stroke();
              }
            }
            ctx.fillStyle = grade(spotCss);
            ctx.beginPath();
            for (const [u, v, rad] of dots) {
              const q = bodyUV(u, v);
              const pxR = Math.max(1, rad * creature.size);
              ctx.moveTo(q.x + pxR, q.y);
              ctx.arc(q.x, q.y, pxR, 0, Math.PI * 2);
            }
            ctx.fill();
          },
        };
      },
    };
  },

  /** Dark dorsal saddle bars + side spots (leopard shark / tiger shark). */
  saddles(opts: { base: RGB; fin: RGB; marking: RGB; count?: number }): SurfacePattern {
    return {
      create(): PatternInstance {
        const light = rand(0.94, 1.06);
        const baseColor = tintRgb(opts.base, light, 1);
        const finColor = tintRgb(opts.fin, light, 1);
        const markCss = `rgba(${opts.marking[0]},${opts.marking[1]},${opts.marking[2]},0.72)`;
        const count = opts.count ?? 7;
        const patches: Patch[] = [];
        for (let i = 0; i < count; i++) {
          const u = 0.14 + (i / count) * 0.68;
          patches.push({ color: markCss, pts: makeBlob(u, rand(-0.08, 0.08), 0.028, rand(0.55, 0.78), 14) });
          patches.push({ color: markCss, pts: makeBlob(u + 0.04, 0.68, 0.018, 0.24, 10) });
          patches.push({ color: markCss, pts: makeBlob(u + 0.04, -0.68, 0.018, 0.24, 10) });
        }
        return {
          baseColor,
          finColor,
          drawMarkings(ctx, bodyUV, grade) {
            drawPatches(ctx, patches, bodyUV, grade);
          },
        };
      },
    };
  },

  /** Classic manta ray charcoal-navy back with crisp pale shoulder chevrons. */
  mantaChevrons(opts: { base: RGB; chevron: RGB; fin?: RGB }): SurfacePattern {
    return {
      create(): PatternInstance {
        const light = rand(0.93, 1.07);
        const baseColor = tintRgb(opts.base, light, 1);
        const finColor = tintRgb(opts.fin ?? opts.base, light * 0.92, 1);
        const chevCss = `rgba(${opts.chevron[0]},${opts.chevron[1]},${opts.chevron[2]},0.78)`;
        return {
          baseColor,
          finColor,
          accentColor: chevCss,
          drawMarkings(ctx, bodyUV, grade) {
            ctx.shadowBlur = 0;
            ctx.fillStyle = grade(chevCss);
            for (const side of [1, -1]) {
              const p0 = bodyUV(0.14, 0.12 * side);
              const c1 = bodyUV(0.18, 0.36 * side);
              const p1 = bodyUV(0.32, 0.48 * side);
              const c2 = bodyUV(0.42, 0.38 * side);
              const p2 = bodyUV(0.42, 0.2 * side);
              const c3 = bodyUV(0.3, 0.22 * side);
              ctx.beginPath();
              ctx.moveTo(p0.x, p0.y);
              ctx.quadraticCurveTo(c1.x, c1.y, p1.x, p1.y);
              ctx.quadraticCurveTo(c2.x, c2.y, p2.x, p2.y);
              ctx.quadraticCurveTo(c3.x, c3.y, p0.x, p0.y);
              ctx.closePath();
              ctx.fill();
            }
          },
        };
      },
    };
  },

  /** Whale / orca flat-vector dorsal markings (ridge sheen, flipper tips, optional orca patches). */
  cetacean(opts: {
    base: RGB;
    fin: RGB;
    ridge?: RGB;
    orcaPatches?: boolean;
  }): SurfacePattern {
    return {
      create(): PatternInstance {
        const light = rand(0.94, 1.06);
        const baseColor = tintRgb(opts.base, light, 1);
        const finColor = tintRgb(opts.fin, light, 1);
        const ridgeCss = opts.ridge ? `rgba(${opts.ridge[0]},${opts.ridge[1]},${opts.ridge[2]},0.45)` : undefined;
        const whiteCss = 'rgba(238,242,244,0.88)';
        const saddleCss = 'rgba(165,176,184,0.52)';
        return {
          baseColor,
          finColor,
          accentColor: ridgeCss,
          drawMarkings(ctx, bodyUV, grade) {
            ctx.shadowBlur = 0;
            if (opts.orcaPatches) {
              // Iconic white oval eye patches behind the rostrum + pale grey dorsal saddle.
              const patches: Patch[] = [
                { color: whiteCss, pts: makeBlob(0.15, 0.62, 0.055, 0.22, 14) },
                { color: whiteCss, pts: makeBlob(0.15, -0.62, 0.055, 0.22, 14) },
                { color: saddleCss, pts: makeBlob(0.56, 0, 0.08, 0.56, 16) },
              ];
              drawPatches(ctx, patches, bodyUV, grade);
            } else if (ridgeCss) {
              // Subtle sunlit dorsal highlight along the whale's broad back.
              const ridge: Patch[] = [{ color: ridgeCss, pts: makeBlob(0.36, 0, 0.26, 0.34, 18) }];
              drawPatches(ctx, ridge, bodyUV, grade);
            }
          },
        };
      },
    };
  },
};
