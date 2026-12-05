// Flat-vector rocky outcrop & reef-slab benthic stamp (anchors kelp forests & rocky coves).
// Participates in structured seafloor layout fields so rocks coalesce into natural coastal ledges
// and rocky reef ridges aligned along the underlying bathymetry contour.
import type { BenthicFeature, BenthicLayer, BenthicStamp, BenthosSpot } from './types.ts';

const rand = (a: number, b: number) => a + (b - a) * Math.random();
const TAU = Math.PI * 2;
type HSL = readonly [number, number, number];

const ROCK_PALETTE: readonly HSL[] = [
  [208, 12, 36], // coastal slate
  [196, 10, 42], // grey granite
  [164, 14, 34], // mossy reef rock
  [36, 14, 38],  // warm submerged sandstone
];

function facetedSlab(r: number, sides = 9, preferredAngle?: number): Path2D {
  const p = new Path2D();
  const rot = preferredAngle !== undefined ? preferredAngle + rand(-0.45, 0.45) : rand(0, TAU);
  const stretch = preferredAngle !== undefined ? rand(1.06, 1.32) : rand(0.76, 1.24);
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * TAU + rand(-0.18, 0.18);
    const rad = r * rand(0.82, 1.12);
    const lx = rad * Math.cos(a) * stretch;
    const ly = (rad * Math.sin(a)) / stretch;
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

  const buildFeature = (sp: BenthosSpot, hsl: HSL, contourAngle?: number): BenthicFeature => {
    const [h, s, l] = hsl;
    const R = sp.r;
    const slabCount = 2 + Math.floor(Math.random() * 4);
    const slabs: Slab[] = [];
    for (let k = 0; k < slabCount; k++) {
      const sr = k === 0 ? R * rand(0.68, 0.9) : R * rand(0.32, 0.58);
      const ang = contourAngle !== undefined && k > 0 ? contourAngle + (k % 2 ? 0 : Math.PI) + rand(-0.9, 0.9) : rand(0, TAU);
      const d = k === 0 ? 0 : R * rand(0.35, 0.72);
      const lift = 5 + (k === 0 ? rand(9, 16) : rand(3.5, 12));
      const dl = rand(-5, 5);
      slabs.push({
        x: sp.x + d * Math.cos(ang),
        y: sp.y + d * Math.sin(ang),
        lift,
        path: facetedSlab(sr, 8 + Math.floor(Math.random() * 4), contourAngle),
        topPath: facetedSlab(sr * 0.58, 7, contourAngle),
        color: `hsl(${h + rand(-6, 6)} ${s + rand(-3, 3)}% ${l + dl}%)`,
        topCol: `hsl(${h + rand(-4, 4)} ${s}% ${l + dl + 7}%)`,
      });
    }
    slabs.sort((a, b) => a.lift - b.lift);

    const layers: BenthicLayer[] = slabs.map((sl) => ({
      lift: sl.lift,
      drawAlbedo(c, height) {
        c.setTransform(1, 0, 0, 1, sl.x + 0.6 * sl.lift, height - sl.y + 0.8 * sl.lift);
        c.fillStyle = 'rgba(0, 0, 0, 0.25)';
        c.fill(sl.path);

        c.setTransform(1, 0, 0, 1, sl.x, height - sl.y);
        c.fillStyle = sl.color;
        c.fill(sl.path);

        c.save();
        c.clip(sl.path);
        c.translate(-0.14 * R, -0.14 * R);
        c.fillStyle = sl.topCol;
        c.fill(sl.topPath);
        c.restore();
      },
      drawHeight(c, height, max) {
        // Beveled 3-step boulder relief matching stream river stones so caustics bend & brighten on sunlit faces.
        c.setTransform(1, 0, 0, 1, sl.x, height - sl.y);
        c.fillStyle = heightGray(sl.lift * 0.56, max);
        c.fill(sl.path);
        c.setTransform(0.8, 0, 0, 0.8, sl.x, height - sl.y);
        c.fillStyle = heightGray(sl.lift * 0.84, max);
        c.fill(sl.path);
        c.setTransform(1, 0, 0, 1, sl.x - 0.14 * R, height - sl.y - 0.14 * R);
        c.fillStyle = heightGray(sl.lift, max);
        c.fill(sl.topPath);
      },
    }));

    return {
      x: sp.x,
      y: sp.y,
      r: sp.r,
      maxLift: slabs.reduce((m, sl) => Math.max(m, sl.lift), 12),
      habitat: { kind: 'outcrop', tags: ['rock', 'outcrop'] },
      layers,
      drawAlbedo(c, height) {
        for (const layer of layers) layer.drawAlbedo(c, height);
      },
      drawHeight(c, height, max) {
        for (const layer of layers) layer.drawHeight(c, height, max);
      },
    };
  };

  return {
    kind: 'rock-outcrops',
    place(ctx) {
      const effDensity = density * ctx.density;
      const count = Math.max(2, Math.round(((ctx.width * ctx.height) / (7.5 * ctx.cell * ctx.cell)) * effDensity));
      const features: BenthicFeature[] = [];

      if (ctx.profile === 'scattered') {
        for (let i = 0; i < count; i++) {
          const R = ctx.cell * rand(sizeRange[0], sizeRange[1]);
          const sp = ctx.tryPlace(R, 1.15);
          if (!sp) continue;
          const hsl = palette[Math.floor(Math.random() * palette.length)];
          ctx.annotateSpot(sp, { kind: 'rock-outcrops', hue: hsl[0] });
          features.push(buildFeature(sp, hsl));
        }
        return features;
      }

      // Structured rocky reef ledges: anchor spine outcrops along the field then bud shoulders along contour.
      const primary = Math.max(2, Math.round(count * 0.56));
      for (let i = 0; i < primary; i++) {
        const R = ctx.cell * rand(sizeRange[0], sizeRange[1]);
        const sp = ctx.placeOnField(R, {
          depthRange: [0.06, 0.86],
          ridgeBias: 0.55,
          minSuitability: 0.22,
          kind: 'rock-outcrops',
        });
        if (!sp) continue;
        const idx = Math.floor(sp.sample.guild * palette.length) % palette.length;
        const hsl = Math.random() < 0.65 ? palette[idx] : palette[Math.floor(Math.random() * palette.length)];
        const contourAngle = Math.atan2(sp.sample.grad[1], sp.sample.grad[0]) + Math.PI * 0.5;
        ctx.annotateSpot(sp, { kind: 'rock-outcrops', hue: hsl[0] });
        features.push(buildFeature(sp, hsl, contourAngle));
      }

      const budCount = Math.max(0, count - primary);
      for (let i = 0; i < budCount; i++) {
        const R = ctx.cell * rand(sizeRange[0] * 0.78, sizeRange[1] * 0.88);
        const bud = ctx.budNear(R, {
          parentKinds: ['rock-outcrops'],
          distRange: [0.68, 1.04],
          bias: 'contour',
          minSuitability: 0.1,
          kind: 'rock-outcrops',
        });
        if (!bud) continue;
        const idx = Math.floor(bud.sample.guild * palette.length) % palette.length;
        const hsl = Math.random() < 0.72 ? palette[idx] : palette[Math.floor(Math.random() * palette.length)];
        const contourAngle = Math.atan2(bud.sample.grad[1], bud.sample.grad[0]) + Math.PI * 0.5;
        ctx.annotateSpot(bud.spot, { kind: 'rock-outcrops', hue: hsl[0] });
        features.push(buildFeature(bud.spot, hsl, contourAngle));
      }

      return features;
    },
  };
}
