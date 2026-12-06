// Flat-vector rocky reef & coastal outcrop stamp (anchors Pacific giant kelp forests & rocky
// coves). Builds 3-generation geological reefs (terraced ledges & occasional pinnacles along
// ridge spines -> interlocking contour shoulders -> down-slope cobble talus scree) in a clean,
// understated flat-vector style with beveled 3D heightmaps for river-stone caustic draping.
import type { BenthicFeature, BenthicLayer, BenthicStamp, BenthosSpot } from './types.ts';

const rand = (a: number, b: number) => a + (b - a) * Math.random();
const TAU = Math.PI * 2;
type HSL = readonly [number, number, number];

const ROCK_PALETTE: readonly HSL[] = [
  [206, 13, 35], // coastal slate
  [194, 11, 39], // cool granite
  [168, 14, 34], // mossy reef basalt
  [36, 13, 37],  // submerged sandstone
];

function shadowLift(lift: number): number {
  return lift <= 30 ? lift : 30 + (lift - 30) * 0.42;
}

/** Clean faceted coastal rock slab with a soft offset sunlit top plane. */
function facetedSlab(
  r: number,
  sides = 9,
  preferredAngle?: number,
  elongMin = 1.06,
  elongMax = 1.32,
): { path: Path2D; topPath: Path2D } {
  const rot = preferredAngle !== undefined ? preferredAngle + rand(-0.42, 0.42) : rand(0, TAU);
  const stretch = preferredAngle !== undefined ? rand(elongMin, elongMax) : rand(0.8, 1.24);
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  const path = new Path2D();
  const topPath = new Path2D();
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * TAU + rand(-0.18, 0.18);
    const rad = r * rand(0.82, 1.12);
    const lx = rad * Math.cos(a) * stretch;
    const ly = (rad * Math.sin(a)) / stretch;
    const vx = lx * cosR - ly * sinR;
    const vy = lx * sinR + ly * cosR;
    const tx = vx * 0.68 - r * 0.08;
    const ty = vy * 0.68 - r * 0.08;
    if (i === 0) {
      path.moveTo(vx, vy);
      topPath.moveTo(tx, ty);
    } else {
      path.lineTo(vx, vy);
      topPath.lineTo(tx, ty);
    }
  }
  path.closePath();
  topPath.closePath();
  return { path, topPath };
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

  type Slab = {
    x: number;
    y: number;
    lift: number;
    path: Path2D;
    topPath: Path2D;
    color: string;
    topCol: string;
  };

  const buildFeature = (
    sp: BenthosSpot,
    hsl: HSL,
    optsBuild: {
      contourAngle?: number;
      role?: 'ledge' | 'pinnacle' | 'shoulder' | 'cobble';
      emitHabitat?: boolean;
    } = {},
  ): BenthicFeature => {
    const [h, s, l] = hsl;
    const R = sp.r;
    const role = optsBuild.role ?? 'ledge';
    const contourAngle = optsBuild.contourAngle;
    const slabs: Slab[] = [];

    if (role === 'cobble') {
      const count = Math.random() < 0.45 ? 2 : 1;
      for (let k = 0; k < count; k++) {
        const sr = k === 0 ? R * rand(0.74, 0.96) : R * rand(0.45, 0.68);
        const ang = rand(0, TAU);
        const d = k === 0 ? 0 : R * rand(0.42, 0.72);
        const lift = rand(4, 10);
        const dl = rand(-3, 3);
        const geom = facetedSlab(sr, 6 + Math.floor(Math.random() * 3), contourAngle, 1.02, 1.24);
        slabs.push({
          x: sp.x + d * Math.cos(ang),
          y: sp.y + d * Math.sin(ang),
          lift,
          ...geom,
          color: `hsl(${h + rand(-5, 5)} ${s}% ${l + dl}%)`,
          topCol: `hsl(${h + rand(-3, 3)} ${s}% ${l + dl + 4}%)`,
        });
      }
    } else {
      const isPinnacle = role === 'pinnacle';
      const tierCount = isPinnacle ? 4 : role === 'ledge' ? 3 : 2;
      const peakLift = isPinnacle ? rand(42, 56) : role === 'ledge' ? rand(20, 36) : rand(12, 24);
      const baseLift = rand(5, 9);

      for (let t = 0; t < tierCount; t++) {
        const frac = tierCount > 1 ? t / (tierCount - 1) : 1;
        const pieces = t === 0 ? 1 : t === tierCount - 1 ? 1 : 2 + Math.floor(Math.random() * 2);
        for (let k = 0; k < pieces; k++) {
          const sr =
            t === 0
              ? R * rand(0.84, 1.02)
              : t === tierCount - 1
                ? R * rand(0.38, 0.56)
                : R * rand(0.46, 0.68);
          const ang =
            contourAngle !== undefined && pieces > 1
              ? contourAngle + (k % 2 ? 0 : Math.PI) + rand(-0.75, 0.75)
              : rand(0, TAU);
          const dist = t === 0 ? 0 : t === tierCount - 1 ? R * rand(0.05, 0.2) : R * rand(0.28, 0.56);
          const lift = baseLift + (peakLift - baseLift) * Math.min(1, frac + rand(-0.08, 0.08));
          const dl = -3 + frac * 7 + rand(-2, 2);
          const geom = facetedSlab(sr, 7 + Math.floor(Math.random() * 4), contourAngle);
          slabs.push({
            x: sp.x + dist * Math.cos(ang),
            y: sp.y + dist * Math.sin(ang),
            lift,
            ...geom,
            color: `hsl(${h + rand(-5, 5)} ${s + rand(-2, 2)}% ${l + dl}%)`,
            topCol: `hsl(${h + rand(-3, 3)} ${s}% ${Math.min(54, l + dl + 5)}%)`,
          });
        }
      }
    }

    slabs.sort((a, b) => a.lift - b.lift);

    const layers: BenthicLayer[] = slabs.map((sl) => ({
      lift: sl.lift,
      drawAlbedo(c, height) {
        const sLift = shadowLift(sl.lift);
        c.setTransform(1, 0, 0, 1, sl.x + 0.56 * sLift, height - sl.y + 0.76 * sLift);
        c.fillStyle = 'rgba(0, 0, 0, 0.2)';
        c.fill(sl.path);

        c.setTransform(1, 0, 0, 1, sl.x, height - sl.y);
        c.fillStyle = sl.color;
        c.fill(sl.path);

        c.save();
        c.clip(sl.path);
        c.fillStyle = sl.topCol;
        c.fill(sl.topPath);
        c.restore();
      },
      drawHeight(c, height, max) {
        c.setTransform(1, 0, 0, 1, sl.x, height - sl.y);
        c.fillStyle = heightGray(sl.lift * 0.58, max);
        c.fill(sl.path);
        c.setTransform(0.84, 0, 0, 0.84, sl.x, height - sl.y);
        c.fillStyle = heightGray(sl.lift * 0.84, max);
        c.fill(sl.path);
        c.setTransform(1, 0, 0, 1, sl.x, height - sl.y);
        c.fillStyle = heightGray(sl.lift, max);
        c.fill(sl.topPath);
      },
    }));

    return {
      x: sp.x,
      y: sp.y,
      r: sp.r,
      maxLift: slabs.reduce((m, sl) => Math.max(m, sl.lift), 12),
      habitat: optsBuild.emitHabitat === false ? undefined : { kind: 'outcrop', tags: ['rock', 'outcrop', role] },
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
      const areaCells = (ctx.width * ctx.height) / (ctx.cell * ctx.cell);
      const features: BenthicFeature[] = [];

      if (ctx.profile === 'scattered') {
        const count = Math.max(2, Math.round((areaCells / 7.5) * effDensity));
        for (let i = 0; i < count; i++) {
          const R = ctx.cell * rand(sizeRange[0], sizeRange[1]);
          const sp = ctx.tryPlace(R, 1.15);
          if (!sp) continue;
          const hsl = palette[Math.floor(Math.random() * palette.length)];
          ctx.annotateSpot(sp, { kind: 'rock-outcrops', hue: hsl[0] });
          features.push(buildFeature(sp, hsl, { role: 'ledge' }));
        }
        return features;
      }

      const baseCount = Math.max(5, Math.round((areaCells / 4.2) * effDensity));
      const primaryCount = Math.max(5, Math.round(baseCount * 0.52));
      const shoulderCount = Math.round(baseCount * (0.55 + 0.4 * ctx.cohesion));
      const cobbleCount = Math.round(baseCount * 1.1);

      for (let i = 0; i < primaryCount; i++) {
        const R = ctx.cell * rand(sizeRange[0] * 1.12, sizeRange[1] * 1.24);
        const sp = ctx.placeOnField(R, {
          depthRange: [0.06, 0.86],
          ridgeBias: 0.65,
          minSuitability: 0.22,
          kind: 'rock-outcrops',
        });
        if (!sp) continue;
        const idx = Math.floor(sp.sample.guild * palette.length) % palette.length;
        const hsl = Math.random() < 0.65 ? palette[idx] : palette[Math.floor(Math.random() * palette.length)];
        const contourAngle = Math.atan2(sp.sample.grad[1], sp.sample.grad[0]) + Math.PI * 0.5;
        const isPinnacle =
          R > ctx.cell * 0.34 &&
          Math.random() < (sp.sample.ridge > 0.62 || sp.sample.depth > 0.45 ? 0.32 : 0.14);
        ctx.annotateSpot(sp, { kind: 'rock-outcrops', hue: hsl[0] });
        features.push(buildFeature(sp, hsl, { contourAngle, role: isPinnacle ? 'pinnacle' : 'ledge' }));
      }

      // Occasional deep-water rocky seamount / pinnacle rising out of a surge channel or outer drop-off.
      if (effDensity >= 0.5 && Math.random() < 0.75) {
        const R = ctx.cell * rand(sizeRange[0] * 1.15, sizeRange[1] * 1.08);
        const sp = ctx.placeOnField(R, {
          depthRange: [0.55, 0.9],
          minSuitability: 0,
          spacing: 1.05,
          kind: 'rock-outcrops',
          attempts: 40,
        });
        if (sp) {
          const hsl = palette[Math.floor(Math.random() * palette.length)];
          const contourAngle = Math.atan2(sp.sample.grad[1], sp.sample.grad[0]) + Math.PI * 0.5;
          ctx.annotateSpot(sp, { kind: 'rock-outcrops', hue: hsl[0] });
          features.push(buildFeature(sp, hsl, { contourAngle, role: 'pinnacle' }));
        }
      }

      const budLo = 0.84 - 0.24 * ctx.cohesion;
      const budHi = 1.06 - 0.12 * ctx.cohesion;

      for (let i = 0; i < shoulderCount; i++) {
        const R = ctx.cell * rand(sizeRange[0] * 0.82, sizeRange[1] * 0.86);
        const bud = ctx.budNear(R, {
          parentKinds: ['rock-outcrops'],
          minParentRadius: ctx.cell * 0.22,
          distRange: [budLo, budHi],
          bias: i % 4 === 0 ? 'downslope' : 'contour',
          minSuitability: 0.12,
          kind: 'rock-outcrops',
        });
        if (!bud) continue;
        const idx = Math.floor(bud.sample.guild * palette.length) % palette.length;
        const hsl = Math.random() < 0.72 ? palette[idx] : palette[Math.floor(Math.random() * palette.length)];
        const contourAngle = Math.atan2(bud.sample.grad[1], bud.sample.grad[0]) + Math.PI * 0.5;
        ctx.annotateSpot(bud.spot, { kind: 'rock-outcrops', hue: hsl[0] });
        features.push(buildFeature(bud.spot, hsl, { contourAngle, role: 'shoulder' }));
      }

      for (let i = 0; i < cobbleCount; i++) {
        const R = ctx.cell * rand(0.08, 0.17);
        const bud = ctx.budNear(R, {
          parentKinds: ['rock-outcrops'],
          distRange: [0.78, 1.32],
          bias: 'downslope',
          minSuitability: 0.02,
          kind: 'rock-cobble',
        });
        if (!bud) continue;
        const idx = Math.floor(bud.sample.guild * palette.length) % palette.length;
        const hsl = palette[idx];
        const contourAngle = Math.atan2(bud.sample.grad[1], bud.sample.grad[0]) + Math.PI * 0.5;
        features.push(buildFeature(bud.spot, hsl, { contourAngle, role: 'cobble', emitHabitat: false }));
      }

      return features;
    },
  };
}
