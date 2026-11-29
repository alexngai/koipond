// Flat-vector rocky outcrop & reef-slab benthic stamp (anchors kelp forests & rocky coves).
import type { BenthicFeature, BenthicStamp } from './types.ts';

const rand = (a: number, b: number) => a + (b - a) * Math.random();
const TAU = Math.PI * 2;
type HSL = readonly [number, number, number];

const ROCK_PALETTE: readonly HSL[] = [
  [208, 12, 36], // coastal slate
  [196, 10, 42], // grey granite
  [164, 14, 34], // mossy reef rock
  [36, 14, 38],  // warm submerged sandstone
];

function facetedSlab(r: number, sides = 9): Path2D {
  const p = new Path2D();
  const rot = rand(0, TAU);
  const stretch = rand(0.76, 1.24);
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * TAU + rand(-0.18, 0.18);
    const rad = r * rand(0.82, 1.12);
    const lx = rad * Math.cos(a) * stretch;
    const ly = rad * Math.sin(a) / stretch;
    const rx = lx * Math.cos(rot) - ly * Math.sin(rot);
    const ry = lx * Math.sin(rot) + ly * Math.cos(rot);
    if (i === 0) p.moveTo(rx, ry);
    else p.lineTo(rx, ry);
  }
  p.closePath();
  return p;
}

function heightGray(lift: number, maxLift: number): string {
  const v = Math.round((255 * Math.min(Math.max(lift, 0), maxLift)) / maxLift);
  return `rgb(${v},${v},${v})`;
}

export interface RockOutcropsOptions {
  density?: number;
  sizeRange?: readonly [number, number];
  palette?: readonly HSL[];
}

export function rockOutcrops(opts: RockOutcropsOptions = {}): BenthicStamp {
  const density = opts.density ?? 0.55;
  const sizeRange = opts.sizeRange ?? [0.22, 0.52];
  const palette = opts.palette ?? ROCK_PALETTE;

  type Slab = { x: number; y: number; lift: number; path: Path2D; color: string; topCol: string; topPath: Path2D };

  return {
    kind: 'rock-outcrops',
    place(ctx) {
      const count = Math.max(2, Math.round(((ctx.width * ctx.height) / (7.5 * ctx.cell * ctx.cell)) * density));
      const features: BenthicFeature[] = [];
      for (let i = 0; i < count; i++) {
        const R = ctx.cell * rand(sizeRange[0], sizeRange[1]);
        const sp = ctx.tryPlace(R, 1.15);
        if (!sp) continue;
        const [h, s, l] = palette[Math.floor(Math.random() * palette.length)];
        const slabCount = 2 + Math.floor(Math.random() * 4);
        const slabs: Slab[] = [];
        for (let k = 0; k < slabCount; k++) {
          const sr = k === 0 ? R * rand(0.68, 0.9) : R * rand(0.32, 0.58);
          const ang = rand(0, TAU);
          const d = k === 0 ? 0 : R * rand(0.35, 0.72);
          const lift = 6 + (k === 0 ? rand(10, 18) : rand(4, 14));
          const dl = rand(-5, 5);
          slabs.push({
            x: sp.x + d * Math.cos(ang),
            y: sp.y + d * Math.sin(ang),
            lift,
            path: facetedSlab(sr, 8 + Math.floor(Math.random() * 4)),
            topPath: facetedSlab(sr * 0.58, 7),
            color: `hsl(${h + rand(-6, 6)} ${s + rand(-3, 3)}% ${l + dl}%)`,
            topCol: `hsl(${h + rand(-4, 4)} ${s}% ${l + dl + 7}%)`,
          });
        }
        slabs.sort((a, b) => a.lift - b.lift);

        features.push({
          x: sp.x,
          y: sp.y,
          r: sp.r,
          maxLift: slabs.reduce((m, sl) => Math.max(m, sl.lift), 12),
          habitat: { kind: 'outcrop', tags: ['rock', 'outcrop'] },
          drawAlbedo(c, height) {
            for (const sl of slabs) {
              c.setTransform(1, 0, 0, 1, sl.x + 0.6 * sl.lift, height - sl.y + 0.8 * sl.lift);
              c.fillStyle = 'rgba(0, 0, 0, 0.25)';
              c.fill(sl.path);

              c.setTransform(1, 0, 0, 1, sl.x, height - sl.y);
              c.fillStyle = sl.color;
              c.fill(sl.path);

              c.save();
              c.clip(sl.path);
              c.translate(-0.14 * sp.r, -0.14 * sp.r);
              c.fillStyle = sl.topCol;
              c.fill(sl.topPath);
              c.restore();
            }
          },
          drawHeight(c, height, max) {
            for (const sl of slabs) {
              c.setTransform(1, 0, 0, 1, sl.x, height - sl.y);
              c.fillStyle = heightGray(sl.lift, max);
              c.fill(sl.path);
            }
          },
        });
      }
      return features;
    },
  };
}
