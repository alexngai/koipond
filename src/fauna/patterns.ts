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

  /** Regular or scattered pale spots + faint bars (eagle ray). */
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

  /**
   * Whale shark: pale spots in gently curving rows from head to tail, rows of big spots with rows of
   * small ones between; on the head, smaller and denser, scattered rather than in rows. Roughly
   * mirrored across the spine, and none touching (settled on the first draw). The rows lie on a rounded back: they crowd toward the
   * body's edges and their spots foreshorten there, and as it narrows they wrap further round its
   * sides and out of sight (spine rigs). Smaller spots on its `marked` fins.
   */
  whaleShark(opts: { base: RGB; fin: RGB; spot: RGB; rows?: number }): SurfacePattern {
    return {
      create(): PatternInstance {
        const light = rand(0.93, 1.07);
        const [r, g, b] = opts.spot;
        const rows = opts.rows ?? 11; // odd: big rows at the middle and both edges
        const ramp = (x: number, from: number, to: number) => Math.min(1, Math.max(0, (x - from) / (to - from)));
        // [across (-1..1 of the widest half-width), along (0 snout .. 1 tail), radius in sizes]
        type Spot = readonly [number, number, number];
        // Each group: a spot and its rough mirror across the spine (one alone on it), kept or dropped together.
        const groups: Spot[][] = [];
        const pair = (spot: Spot) =>
          groups.push(
            Math.abs(spot[0]) < 0.04
              ? [spot]
              : [spot, [-spot[0] + rand(-0.025, 0.025), spot[1] + rand(-0.0025, 0.0025), spot[2] * rand(0.85, 1.15)]],
          );
        for (let j = 0; j <= (rows - 1) / 2; j++) {
          const big = j % 2 === 0;
          const across = -0.86 + (j / (rows - 1)) * 1.72;
          const [step, size] = big ? [0.026, 0.11] : [0.017, 0.055];
          const bow = rand(-0.05, 0.05);
          for (let u = 0.03 + rand(0, step); u < 0.78; u += step * rand(0.8, 1.2)) {
            if (Math.random() < 0.06 + 0.6 * (1 - ramp(u, 0.05, 0.2))) continue; // rows fade in behind the head
            const head = 0.55 + 0.45 * ramp(u, 0.03, 0.2); // finer toward the snout
            pair([across + bow * Math.sin((Math.PI * (u - 0.03)) / 0.75) + rand(-0.03, 0.03), u, size * head * rand(0.8, 1.2)]);
          }
        }
        // The head: smaller spots, denser and scattered rather than in rows, thinning out behind it.
        for (let u = 0.012; u < 0.28; u += 0.0095) {
          const fade = ramp(u, 0.04, 0.28);
          for (let across = -0.95; across <= 0.02; across += 0.08) {
            if (Math.random() < (1 - fade) ** 1.3)
              pair([across + rand(-0.032, 0.032), u + rand(-0.0038, 0.0038), rand(0.035, 0.065) * (1 + fade)]);
          }
        }
        let kept: Spot[] | undefined; // those clear of each other, found on the first draw
        // On marked fins, a jittered grid from root to trailing end (a) and base out to edge (b).
        const finSpots = Array.from({ length: 80 }, (_, i) => [
          ((i % 8) + 0.5 + rand(-0.3, 0.3)) / 8,
          (Math.floor(i / 8) + 0.5 + rand(-0.3, 0.3)) / 10,
          rand(0.05, 0.09),
        ]);
        const spotCss = `rgba(${r},${g},${b},0.72)`;
        return {
          baseColor: tintRgb(opts.base, light, 1),
          finColor: tintRgb(opts.fin, light, 1),
          drawMarkings(ctx, bodyUV, grade, creature) {
            ctx.shadowBlur = 0;
            // The body's half-width at `u`, and which way is across it there.
            const section = (u: number) => {
              const [m, e] = [bodyUV(u, 0), bodyUV(u, 1)];
              return [Math.hypot(e.x - m.x, e.y - m.y), Math.atan2(e.y - m.y, e.x - m.x)] as const;
            };
            let widest = 0;
            for (let u = 0; u <= 0.5; u += 0.05) widest = Math.max(widest, section(u)[0]);

            const place = ([across, u, rad]: Spot) => {
              const [w, angle] = section(u);
              // How far round the back from the spine (rad; pi/2 the edge seen from above): a row keeps
              // about its distance round as the body narrows, so it wraps further down the side.
              const round = across * (Math.PI / 2) * (0.5 * widest / w + 0.5);
              if (Math.abs(round) > 1.4) return undefined;
              return { q: bodyUV(u, Math.sin(round)), angle, round, r: Math.max(1, rad * creature.size) };
            };
            if (!kept) {
              // Biggest first, keeping a group only if none of its spots touches one kept already.
              type Placed = NonNullable<ReturnType<typeof place>>;
              const placed: Placed[] = [];
              const clear = (p: Placed, others: Placed[]) =>
                others.every((o) => Math.hypot(o.q.x - p.q.x, o.q.y - p.q.y) > 1.25 * (o.r + p.r));
              kept = [];
              for (const group of [...groups].sort((a, b) => b[0][2] - a[0][2])) {
                const ps = group.map(place).filter((p): p is Placed => !!p);
                if (ps.every((p, k) => clear(p, placed) && clear(p, ps.slice(0, k)))) {
                  placed.push(...ps);
                  kept.push(...group);
                }
              }
            }

            ctx.fillStyle = grade(spotCss);
            ctx.beginPath();
            for (const spot of kept) {
              const p = place(spot);
              if (!p) continue;
              const rx = Math.max(0.6, p.r * Math.cos(p.round)); // foreshortened across
              ctx.moveTo(p.q.x + rx * Math.cos(p.angle), p.q.y + rx * Math.sin(p.angle));
              ctx.ellipse(p.q.x, p.q.y, rx, p.r, p.angle, 0, Math.PI * 2);
            }
            ctx.fill();
          },
          drawFinMarkings(ctx, finUV, grade, creature) {
            ctx.shadowBlur = 0;
            ctx.fillStyle = grade(spotCss);
            ctx.beginPath();
            for (const [a, b, rad] of finSpots) {
              const q = finUV(a, b);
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

  /**
   * Pale bars down each flank (striped marlin), seen from above as a row on either side of a dark back,
   * a little uneven, swept back slightly and thinning toward the tail. They brighten with
   * `creature.state.lit` (0..1), as a hunting marlin's light up. `tail` (u) paints the caudal fin from
   * there back in the fin colour; `dorsal` colours the dorsal fin; `bill` paints the snout pale up to `to`
   * (u), fading into the head.
   */
  stripes(opts: {
    base: RGB;
    fin: RGB;
    band: RGB;
    dorsal?: RGB;
    count?: number;
    span?: readonly [number, number];
    tail?: number;
    bill?: { color: RGB; to: number };
  }): SurfacePattern {
    return {
      create(): PatternInstance {
        const light = rand(0.94, 1.06);
        const count = opts.count ?? 14;
        const [from, to] = opts.span ?? [0.26, 0.82];
        // Each bar: [side, along (u), width in u, how far its outer end sweeps back]
        const bars = [-1, 1].flatMap((side) =>
          Array.from({ length: count }, (_, i) => [
            side,
            from + ((i + rand(-0.15, 0.15)) / (count - 1)) * (to - from),
            rand(0.01, 0.015) * (1 - (0.4 * i) / count),
            rand(0.004, 0.009),
          ]),
        );
        const finColor = tintRgb(opts.fin, light, 1);
        return {
          baseColor: tintRgb(opts.base, light, 1),
          finColor,
          dorsalColor: opts.dorsal && tintRgb(opts.dorsal, light, 1),
          drawMarkings(ctx, bodyUV, grade, creature) {
            const lit = (creature.state.lit as number) || 0;
            ctx.shadowBlur = 0;
            if (opts.tail !== undefined) {
              ctx.fillStyle = grade(finColor);
              ctx.beginPath();
              [[opts.tail, -1.5], [1, -1.5], [1, 1.5], [opts.tail, 1.5]].forEach(([u, v], i) => {
                const p = bodyUV(u, v);
                i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
              });
              ctx.fill();
            }
            if (opts.bill) {
              const { color, to } = opts.bill;
              const [from, end] = [bodyUV(to - 0.05, 0), bodyUV(to, 0)];
              const fade = ctx.createLinearGradient(from.x, from.y, end.x, end.y);
              fade.addColorStop(0, grade(`rgba(${color.join()},1)`));
              fade.addColorStop(1, grade(`rgba(${color.join()},0)`));
              ctx.fillStyle = fade;
              ctx.beginPath();
              [[0, -1.5], [to, -1.5], [to, 1.5], [0, 1.5]].forEach(([u, v], i) => {
                const p = bodyUV(u, v);
                i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
              });
              ctx.fill();
            }
            ctx.fillStyle = grade(`rgba(${opts.band.join()},${0.6 + 0.4 * lit})`);
            ctx.beginPath();
            for (const [side, u, w, sweep] of bars) {
              const vs = [0.22, 0.6, 1.1];
              const pts = [...vs.map((v) => bodyUV(u - w / 2 + sweep * v, side * v)), ...vs.reverse().map((v) => bodyUV(u + w / 2 + sweep * v, side * v))];
              pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
              ctx.closePath();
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

  /**
   * Reef manta back: near-black, with soft pale crescents sweeping back from the head's corners toward
   * the midline, a pale rim to the mouth, white cephalic fins, a grey sheen out toward each
   * wingtip and pale marks at the tail's root. Each animal's crescents differ a little, as real mantas' do.
   */
  reefManta(opts: { base: RGB; fin?: RGB; pale: RGB }): SurfacePattern {
    return {
      create(): PatternInstance {
        const light = rand(0.93, 1.07);
        const baseColor = tintRgb(opts.base, light, 1);
        const finColor = tintRgb(opts.fin ?? opts.base, light * 0.92, 1);
        const pale = (a: number) => `rgba(${opts.pale.join()},${a})`;
        const [shift, thick, reach] = [rand(-0.02, 0.02), rand(0.8, 1.3), rand(0.9, 1.1)];
        // Right-side outlines in the body's [u, v] (mirrored for the left), each with its alpha.
        const edge: [number, number][] = [[0.1, 0.3], [0.17, 0.26], [0.23, 0.2], [0.28, 0.12], [0.3, 0.06]];
        const marks: { a: number; pts: [number, number][] }[] = [
          {
            a: 0.62, // crescent behind the head
            pts: [...edge.map(([u, v]): [number, number] => [u + shift, v]), ...[...edge].reverse().map(([u, v]): [number, number] => [u + shift - 0.075 * thick, v - 0.02])],
          },
          { a: 0.85, pts: [[-0.03, 0.13], [-0.32, 0.13], [-0.32, 0.31], [-0.03, 0.31]] }, // white cephalic fin (clipped to it)
          { a: 0.55, pts: makeBlob(0.96, 0.06, 0.03, 0.04, 10) }, // tail root
        ];
        const rim: [number, number][] = [[0.06, 0], [0.045, 0.09], [0.015, 0.145]];
        return {
          baseColor,
          finColor,
          accentColor: pale(0.7),
          drawMarkings(ctx, bodyUV, grade, c) {
            ctx.shadowBlur = 0;
            for (const side of [1, -1]) {
              // A grey sheen brightening out toward the wingtip.
              const [from, to] = [bodyUV(0.42, 0.45 * side), bodyUV(0.5, 0.97 * reach * side)];
              const sheen = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
              sheen.addColorStop(0, grade(pale(0)));
              sheen.addColorStop(0.8, grade(pale(0.26)));
              sheen.addColorStop(1, grade(pale(0.18)));
              ctx.fillStyle = sheen;
              ctx.beginPath();
              for (const [u, v] of [[0.1, 0.4], [0.75, 0.4], [0.75, 1.1], [0.1, 1.1]]) {
                const q = bodyUV(u, v * side);
                ctx.lineTo(q.x, q.y);
              }
              ctx.fill();
            }
            ctx.shadowBlur = Math.max(2, 0.5 * c.size); // soft edges
            for (const side of [1, -1]) {
              for (const m of marks) {
                ctx.beginPath();
                m.pts.forEach(([u, v], i) => {
                  const q = bodyUV(u, v * side);
                  if (i) ctx.lineTo(q.x, q.y);
                  else ctx.moveTo(q.x, q.y);
                });
                ctx.closePath();
                ctx.fillStyle = ctx.shadowColor = grade(pale(m.a));
                ctx.fill();
              }
              ctx.beginPath();
              rim.forEach(([u, v], i) => {
                const q = bodyUV(u, v * side);
                if (i) ctx.lineTo(q.x, q.y);
                else ctx.moveTo(q.x, q.y);
              });
              ctx.strokeStyle = ctx.shadowColor = grade(pale(0.5));
              ctx.lineWidth = Math.max(1, 0.12 * c.size);
              ctx.lineCap = 'round';
              ctx.stroke();
            }
            ctx.shadowBlur = 0;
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
        // Shaped once per animal (blob outlines are random): iconic white oval eye patches behind the
        // rostrum + pale grey dorsal saddle for orcas, else a subtle sunlit highlight along the broad back.
        const patches: Patch[] = opts.orcaPatches
          ? [
              { color: whiteCss, pts: makeBlob(0.15, 0.62, 0.055, 0.22, 14) },
              { color: whiteCss, pts: makeBlob(0.15, -0.62, 0.055, 0.22, 14) },
              { color: saddleCss, pts: makeBlob(0.56, 0, 0.08, 0.56, 16) },
            ]
          : ridgeCss
            ? [{ color: ridgeCss, pts: makeBlob(0.36, 0, 0.26, 0.34, 18) }]
            : [];
        return {
          baseColor,
          finColor,
          accentColor: ridgeCss,
          drawMarkings(ctx, bodyUV, grade) {
            drawPatches(ctx, patches, bodyUV, grade);
          },
        };
      },
    };
  },
};
