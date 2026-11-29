// Flat-vector coral benthic stamps: shelf/plate coral, brain coral domes, branching staghorn
// thickets, and elevated table acropora. Each draws into the shared albedo + heightmap pipeline.
import type { BenthicFeature, BenthicStamp } from './types.ts';

const rand = (a: number, b: number) => a + (b - a) * Math.random();
const TAU = Math.PI * 2;
type HSL = readonly [number, number, number];

// Soft magenta, violet, periwinkle, gold, ochre, coral pink, lime (matches original reef.ts).
const SHELF_PALETTE: readonly HSL[] = [
  [322, 28, 54],
  [278, 24, 56],
  [230, 24, 60],
  [42, 36, 52],
  [30, 30, 50],
  [352, 32, 58],
  [82, 26, 48],
];

const BRAIN_PALETTE: readonly HSL[] = [
  [46, 38, 52],  // mustard ochre
  [66, 30, 48],  // warm olive
  [92, 26, 46],  // sage moss
  [26, 34, 54],  // terracotta sand
  [284, 22, 54], // muted lavender
];

const STAGHORN_PALETTE: readonly HSL[] = [
  [16, 42, 54],  // warm coral terracotta
  [344, 38, 56], // rose pink
  [272, 28, 56], // reef violet
  [44, 42, 52],  // golden amber
  [172, 32, 48], // sea-mint
];

const TABLE_PALETTE: readonly HSL[] = [
  [336, 30, 55], // dusty rose
  [260, 24, 56], // periwinkle violet
  [38, 34, 54],  // warm tan-gold
  [104, 24, 48], // olive-sage
];

function scallopedDisc(r: number, lumps = 0.1, scallops = 0.035, pts = 64): Path2D {
  const p = new Path2D();
  const [a, b, c] = [rand(0, TAU), rand(0, TAU), rand(0, TAU)];
  for (let i = 0; i < pts; i++) {
    const t = (i / pts) * TAU;
    const k = r * (1 + lumps * (Math.sin(2 * t + a) + 0.6 * Math.sin(3 * t + b)) + scallops * Math.sin(7 * t + c));
    if (i === 0) p.moveTo(k * Math.cos(t), k * Math.sin(t));
    else p.lineTo(k * Math.cos(t), k * Math.sin(t));
  }
  p.closePath();
  return p;
}

function heightGray(lift: number, maxLift: number): string {
  const v = Math.round((255 * Math.min(Math.max(lift, 0), maxLift)) / maxLift);
  return `rgb(${v},${v},${v})`;
}

// --- 1. Shelf / Cascading Plate Coral (classic koipond reef) ---

export interface ShelfCoralOptions {
  /** Multiplier on default colony count (1 = classic reef density). */
  density?: number;
  /** Large colony radius range in cell multiples. */
  sizeRange?: readonly [number, number];
  /** Small accent colonies per large colony (default 4). */
  smallPerLarge?: number;
  palette?: readonly HSL[];
}

export function shelfCoral(opts: ShelfCoralOptions = {}): BenthicStamp {
  const density = opts.density ?? 1;
  const sizeRange = opts.sizeRange ?? [0.35, 0.9];
  const smallPerLarge = opts.smallPerLarge ?? 4;
  const palette = opts.palette ?? SHELF_PALETTE;

  type Plate = { x: number; y: number; lift: number; path: Path2D; color: string };

  const makeCascade = (cx: number, cy: number, R: number): Plate[] => {
    const tiers = Math.max(1, Math.round(R / 45));
    const step = R / (tiers + 0.5);
    const [h, s, l] = palette[Math.floor(Math.random() * palette.length)];
    const [drift, swing, facing] = [rand(-30, 30), rand(12, 24), rand(0, TAU)];
    const out: Plate[] = [];
    for (let t = tiers; t >= 0; t--) {
      const ring = t ? Math.max(1, Math.round((TAU * t) / 1.2)) : 1;
      const turn = rand(0, TAU);
      for (let k = 0; k < ring; k++) {
        if (t && Math.random() < 0.2) continue;
        const a = turn + (k / ring) * TAU + rand(-0.3, 0.3);
        const d = t * step * rand(0.85, 1.1);
        const height = tiers - t + rand(-0.3, 0.3);
        out.push({
          x: cx + d * Math.cos(a) + rand(-0.25, 0.25) * step,
          y: cy + d * Math.sin(a) + rand(-0.25, 0.25) * step,
          lift: 5 + 6 * height,
          path: scallopedDisc(step * rand(0.8, 1.1)),
          color: `hsl(${h + (drift * t) / tiers + (swing * t * Math.cos(a - facing)) / tiers + rand(-6, 6)} ${s + rand(-5, 5)}% ${l - 8 + (12 * height) / tiers + rand(-2, 2)}%)`,
        });
      }
    }
    return out.sort((a, b) => a.lift - b.lift);
  };

  return {
    kind: 'shelf-coral',
    place(ctx) {
      const large = Math.max(1, Math.round(((ctx.width * ctx.height) / (7 * ctx.cell * ctx.cell)) * density));
      const spots = [];
      for (let i = 0; i < large; i++) spots.push(ctx.place(ctx.cell * rand(sizeRange[0], sizeRange[1]), 1.1));
      const smallCount = Math.round(smallPerLarge * large);
      for (let i = 0; i < smallCount; i++) spots.push(ctx.place(ctx.cell * rand(0.12, 0.25), 1.1));

      return spots.map((sp): BenthicFeature => {
        const plates = makeCascade(sp.x, sp.y, sp.r);
        const maxLift = plates.reduce((m, p) => Math.max(m, p.lift), 10);
        return {
          x: sp.x,
          y: sp.y,
          r: sp.r,
          maxLift,
          habitat: { kind: 'shelter', tags: ['coral', 'shelf'] },
          drawAlbedo(c, h) {
            for (const p of plates) {
              c.setTransform(1, 0, 0, 1, p.x + 0.6 * p.lift, h - p.y + 0.8 * p.lift);
              c.fillStyle = 'rgba(0, 0, 0, 0.22)';
              c.fill(p.path);
              c.setTransform(1, 0, 0, 1, p.x, h - p.y);
              c.fillStyle = p.color;
              c.fill(p.path);
            }
          },
          drawHeight(c, h, max) {
            for (const p of plates) {
              c.setTransform(1, 0, 0, 1, p.x, h - p.y);
              c.fillStyle = heightGray(p.lift, max);
              c.fill(p.path);
            }
          },
        };
      });
    },
  };
}

// --- 2. Brain / Boulder Coral (domed mounds with meandering flat-vector labyrinth grooves) ---

export interface BrainCoralOptions {
  density?: number;
  sizeRange?: readonly [number, number];
  palette?: readonly HSL[];
}

export function brainCoral(opts: BrainCoralOptions = {}): BenthicStamp {
  const density = opts.density ?? 0.6;
  const sizeRange = opts.sizeRange ?? [0.16, 0.34];
  const palette = opts.palette ?? BRAIN_PALETTE;

  type Lobe = {
    x: number;
    y: number;
    r: number;
    lift: number;
    path: Path2D;
    grooves: Path2D;
    crownPath: Path2D;
    baseCol: string;
    grooveCol: string;
    crownCol: string;
  };

  const makeGrooves = (r: number): Path2D => {
    const p = new Path2D();
    const rings = Math.max(2, Math.round(r / 12));
    const phase = rand(0, TAU);
    for (let ring = 1; ring <= rings; ring++) {
      const rad = (ring / (rings + 0.5)) * r * 0.88;
      const segs = 3 + ring * 2;
      const freq = 3 + ring * 2;
      const step = TAU / segs;
      for (let s = 0; s < segs; s++) {
        const a0 = phase + s * step + rand(0.08, 0.22);
        const a1 = phase + (s + 1) * step - rand(0.12, 0.26);
        if (a1 <= a0) continue;
        const n = 12;
        for (let k = 0; k <= n; k++) {
          const a = a0 + ((a1 - a0) * k) / n;
          const wobble = rad + Math.sin(a * freq + phase + ring * 1.7) * Math.min(4.2, r * 0.08);
          const x = wobble * Math.cos(a);
          const y = wobble * Math.sin(a);
          if (k === 0) p.moveTo(x, y);
          else p.lineTo(x, y);
        }
      }
    }
    return p;
  };

  return {
    kind: 'brain-coral',
    place(ctx) {
      const count = Math.max(1, Math.round(((ctx.width * ctx.height) / (8 * ctx.cell * ctx.cell)) * density));
      const features: BenthicFeature[] = [];
      for (let i = 0; i < count; i++) {
        const R = ctx.cell * rand(sizeRange[0], sizeRange[1]);
        const sp = ctx.tryPlace(R, 1.15);
        if (!sp) continue;
        const [h, s, l] = palette[Math.floor(Math.random() * palette.length)];
        const lobes: Lobe[] = [];
        const lobeCount = R > 48 && Math.random() < 0.6 ? 2 + Math.floor(Math.random() * 2) : 1;
        for (let k = 0; k < lobeCount; k++) {
          const lr = k === 0 ? R * rand(0.75, 0.92) : R * rand(0.42, 0.62);
          const ang = rand(0, TAU);
          const dist = k === 0 ? 0 : R * rand(0.48, 0.68);
          const lift = 12 + (lr / 3.2) * rand(0.85, 1.15);
          const dh = rand(-8, 8);
          lobes.push({
            x: sp.x + dist * Math.cos(ang),
            y: sp.y + dist * Math.sin(ang),
            r: lr,
            lift,
            path: scallopedDisc(lr, 0.06, 0.025, 48),
            grooves: makeGrooves(lr),
            crownPath: scallopedDisc(lr * 0.56, 0.05, 0.02, 32),
            baseCol: `hsl(${h + dh} ${s}% ${l - 5}%)`,
            grooveCol: `hsl(${h + dh} ${s + 4}% ${l - 16}%)`,
            crownCol: `hsl(${h + dh} ${s - 2}% ${l + 6}%)`,
          });
        }
        lobes.sort((a, b) => a.lift - b.lift);

        features.push({
          x: sp.x,
          y: sp.y,
          r: sp.r,
          maxLift: lobes.reduce((m, lb) => Math.max(m, lb.lift), 14),
          habitat: { kind: 'shelter', tags: ['coral', 'brain'] },
          drawAlbedo(c, height) {
            for (const lb of lobes) {
              c.setTransform(1, 0, 0, 1, lb.x + 0.55 * lb.lift, height - lb.y + 0.75 * lb.lift);
              c.fillStyle = 'rgba(0, 0, 0, 0.24)';
              c.fill(lb.path);

              c.setTransform(1, 0, 0, 1, lb.x, height - lb.y);
              c.fillStyle = lb.baseCol;
              c.fill(lb.path);

              // Sunlit top-left dome cap for clean flat-vector volume.
              c.save();
              c.clip(lb.path);
              c.translate(-0.18 * lb.r, -0.18 * lb.r);
              c.fillStyle = lb.crownCol;
              c.fill(lb.crownPath);
              c.restore();

              // Sinuous labyrinth valleys.
              c.save();
              c.clip(lb.path);
              c.strokeStyle = lb.grooveCol;
              c.lineWidth = Math.max(1.8, lb.r * 0.065);
              c.lineCap = 'round';
              c.lineJoin = 'round';
              c.stroke(lb.grooves);
              c.restore();
            }
          },
          drawHeight(c, height, max) {
            for (const lb of lobes) {
              // Stepped 3-ring dome relief so caustics bow smoothly across the brain coral.
              for (const [scale, frac] of [
                [1.0, 0.45],
                [0.72, 0.78],
                [0.4, 1.0],
              ] as const) {
                c.setTransform(scale, 0, 0, scale, lb.x, height - lb.y);
                c.fillStyle = heightGray(lb.lift * frac, max);
                c.fill(lb.path);
              }
            }
          },
        });
      }
      return features;
    },
  };
}

// --- 3. Staghorn / Branching Acropora Coral (multi-tier antler thickets with pale growth tips) ---

export interface StaghornCoralOptions {
  density?: number;
  sizeRange?: readonly [number, number];
  palette?: readonly HSL[];
}

export function staghornCoral(opts: StaghornCoralOptions = {}): BenthicStamp {
  const density = opts.density ?? 0.6;
  const sizeRange = opts.sizeRange ?? [0.24, 0.52];
  const palette = opts.palette ?? STAGHORN_PALETTE;

  type BranchTier = {
    lift: number;
    width: number;
    path: Path2D;
    tips: Path2D;
    color: string;
    tipColor: string;
  };

  const buildThicket = (R: number, hsl: HSL): BranchTier[] => {
    const [h, s, l] = hsl;
    const tiers: BranchTier[] = [];
    const tierCount = 3;

    for (let t = 0; t < tierCount; t++) {
      const path = new Path2D();
      const tips = new Path2D();
      const lift = 8 + t * 10;
      const baseWidth = Math.max(3.2, (R / 15) * (1.05 - 0.16 * t));
      const arms = Math.round((5 + t * 2) * rand(0.85, 1.2));
      const rot = rand(0, TAU);
      const scale = 1 - 0.14 * (2 - t);

      const grow = (x0: number, y0: number, angle: number, len: number, depth: number) => {
        const midA = angle + rand(-0.22, 0.22);
        const mx = x0 + Math.cos(midA) * len * 0.52;
        const my = y0 + Math.sin(midA) * len * 0.52;
        const x1 = x0 + Math.cos(angle) * len;
        const y1 = y0 + Math.sin(angle) * len;
        path.moveTo(x0, y0);
        path.quadraticCurveTo(mx, my, x1, y1);
        if (depth <= 0) {
          const tipR = Math.max(1.8, baseWidth * 0.44);
          tips.moveTo(x1 + tipR, y1);
          tips.arc(x1, y1, tipR, 0, TAU);
          return;
        }
        const forks = depth === 2 && Math.random() < 0.45 ? 3 : 2;
        for (let f = 0; f < forks; f++) {
          const spread = (f - (forks - 1) / 2) * rand(0.45, 0.72) + rand(-0.12, 0.12);
          grow(x1, y1, angle + spread, len * rand(0.55, 0.74), depth - 1);
        }
      };

      for (let a = 0; a < arms; a++) {
        const ang = rot + (a / arms) * TAU + rand(-0.25, 0.25);
        const startR = R * rand(0.04, 0.14);
        grow(Math.cos(ang) * startR, Math.sin(ang) * startR, ang, R * scale * rand(0.32, 0.45), t === 0 ? 1 : 2);
      }

      tiers.push({
        lift,
        width: baseWidth,
        path,
        tips,
        color: `hsl(${h + rand(-6, 6)} ${s + rand(-4, 4)}% ${l - 12 + t * 8}%)`,
        tipColor: `hsl(${h + 10} ${Math.max(12, s - 12)}% ${Math.min(82, l + 16 + t * 4)}%)`,
      });
    }
    return tiers;
  };

  return {
    kind: 'staghorn-coral',
    place(ctx) {
      const count = Math.max(1, Math.round(((ctx.width * ctx.height) / (8.5 * ctx.cell * ctx.cell)) * density));
      const features: BenthicFeature[] = [];
      for (let i = 0; i < count; i++) {
        const R = ctx.cell * rand(sizeRange[0], sizeRange[1]);
        const sp = ctx.tryPlace(R, 1.15);
        if (!sp) continue;
        const hsl = palette[Math.floor(Math.random() * palette.length)];
        const tiers = buildThicket(R, hsl);
        features.push({
          x: sp.x,
          y: sp.y,
          r: sp.r,
          maxLift: tiers[tiers.length - 1].lift,
          habitat: { kind: 'shelter', tags: ['coral', 'staghorn'] },
          drawAlbedo(c, height) {
            c.lineCap = 'round';
            c.lineJoin = 'round';
            for (const tier of tiers) {
              c.setTransform(1, 0, 0, 1, sp.x + 0.6 * tier.lift, height - sp.y + 0.8 * tier.lift);
              c.strokeStyle = 'rgba(0, 0, 0, 0.22)';
              c.lineWidth = tier.width;
              c.stroke(tier.path);

              c.setTransform(1, 0, 0, 1, sp.x, height - sp.y);
              c.strokeStyle = tier.color;
              c.lineWidth = tier.width;
              c.stroke(tier.path);
              c.fillStyle = tier.tipColor;
              c.fill(tier.tips);
            }
          },
          drawHeight(c, height, max) {
            c.lineCap = 'round';
            c.lineJoin = 'round';
            for (const tier of tiers) {
              c.setTransform(1, 0, 0, 1, sp.x, height - sp.y);
              c.strokeStyle = heightGray(tier.lift, max);
              c.lineWidth = tier.width * 1.15;
              c.stroke(tier.path);
            }
          },
        });
      }
      return features;
    },
  };
}

// --- 4. Table Acropora Coral (high-perched ruffled umbrella platters with pale growing rims) ---

export interface TableCoralOptions {
  density?: number;
  sizeRange?: readonly [number, number];
  palette?: readonly HSL[];
}

export function tableCoral(opts: TableCoralOptions = {}): BenthicStamp {
  const density = opts.density ?? 0.4;
  const sizeRange = opts.sizeRange ?? [0.22, 0.42];
  const palette = opts.palette ?? TABLE_PALETTE;

  return {
    kind: 'table-coral',
    place(ctx) {
      const count = Math.max(1, Math.round(((ctx.width * ctx.height) / (10 * ctx.cell * ctx.cell)) * density));
      const features: BenthicFeature[] = [];
      for (let i = 0; i < count; i++) {
        const R = ctx.cell * rand(sizeRange[0], sizeRange[1]);
        const sp = ctx.tryPlace(R, 1.15);
        if (!sp) continue;
        const [h, s, l] = palette[Math.floor(Math.random() * palette.length)];
        const lift = rand(26, 36);
        const outer = scallopedDisc(R, 0.08, 0.045, 72);
        const inner = scallopedDisc(R * 0.86, 0.07, 0.03, 56);
        const core = scallopedDisc(R * 0.46, 0.06, 0.02, 40);
        const rimCol = `hsl(${h + 6} ${Math.max(14, s - 8)}% ${Math.min(76, l + 13)}%)`;
        const midCol = `hsl(${h} ${s}% ${l}%)`;
        const coreCol = `hsl(${h - 6} ${s + 4}% ${l - 8}%)`;

        features.push({
          x: sp.x,
          y: sp.y,
          r: sp.r,
          maxLift: lift,
          habitat: { kind: 'shelter', tags: ['coral', 'table'] },
          drawAlbedo(c, height) {
            // Long drop shadow because table acropora stands high on its stalk.
            c.setTransform(1, 0, 0, 1, sp.x + 0.65 * lift, height - sp.y + 0.85 * lift);
            c.fillStyle = 'rgba(0, 0, 0, 0.25)';
            c.fill(outer);

            c.setTransform(1, 0, 0, 1, sp.x, height - sp.y);
            c.fillStyle = rimCol;
            c.fill(outer);
            c.fillStyle = midCol;
            c.fill(inner);
            c.fillStyle = coreCol;
            c.fill(core);
          },
          drawHeight(c, height, max) {
            c.setTransform(1, 0, 0, 1, sp.x, height - sp.y);
            c.fillStyle = heightGray(lift, max);
            c.fill(outer);
          },
        });
      }
      return features;
    },
  };
}
