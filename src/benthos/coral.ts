// Flat-vector coral benthic stamps: ruffled plating shelf coral (Montipora), meandroid brain
// coral domes (Diploria), tapered branching staghorn thickets (Acropora), and corrugated tiered
// table acropora. Each participates in structured seafloor growth fields (depth zonation,
// accretion budding, guild color harmony, down-slope terracing) and emits height-tagged layers
// so overlapping colonies physically interlock in the baked albedo + heightmap textures.
import type { BenthicFeature, BenthicLayer, BenthicStamp, BenthosSpot } from './types.ts';

const rand = (a: number, b: number) => a + (b - a) * Math.random();
const TAU = Math.PI * 2;
type HSL = readonly [number, number, number];

// Rich tropical reef pigments: rose-magenta, reef violet, periwinkle, golden ochre, terracotta,
// coral-salmon, and chartreuse-olive.
const SHELF_PALETTE: readonly HSL[] = [
  [326, 38, 53], // rose magenta
  [276, 32, 55], // reef violet
  [222, 32, 57], // periwinkle cobalt
  [172, 34, 48], // lagoon teal
  [42, 46, 51],  // golden saffron
  [18, 44, 51],  // coral terracotta
  [352, 42, 57], // warm coral blush
  [84, 34, 47],  // chartreuse olive
];

const BRAIN_PALETTE: readonly HSL[] = [
  [46, 44, 50],  // mustard gold
  [70, 36, 46],  // chartreuse moss
  [156, 30, 44], // jade teal
  [24, 42, 52],  // warm terracotta
  [288, 26, 52], // muted plum-lavender
];

const STAGHORN_PALETTE: readonly HSL[] = [
  [12, 52, 53],  // warm coral terracotta
  [338, 48, 55], // vibrant rose coral
  [272, 38, 55], // reef violet
  [44, 52, 51],  // golden amber
  [172, 42, 47], // turquoise mint
  [202, 44, 53], // cerulean staghorn
];

const TABLE_PALETTE: readonly HSL[] = [
  [334, 38, 54], // dusty rose
  [258, 32, 55], // lavender periwinkle
  [36, 44, 52],  // warm honey-gold
  [96, 32, 48],  // olive-sage
  [182, 34, 48], // seafoam teal
  [14, 42, 53],  // peach terracotta
];

function hueDist(a: number, b: number): number {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return d > 180 ? 360 - d : d;
}

/**
 * Picks a color from `palette` that harmonizes with a budded parent's hue or local spatial guild
 * while keeping occasional contrasting accents for natural tropical reef richness.
 */
function pickHarmonizedColor(
  palette: readonly HSL[],
  parentHue?: number,
  guild?: number,
  harmonyProb = 0.48,
): HSL {
  if (parentHue !== undefined && Math.random() < harmonyProb) {
    let closest = palette[0];
    let bestD = hueDist(closest[0], parentHue);
    for (let i = 1; i < palette.length; i++) {
      const d = hueDist(palette[i][0], parentHue);
      if (d < bestD) {
        bestD = d;
        closest = palette[i];
      }
    }
    return [closest[0] + rand(-20, 20), closest[1] + rand(-4, 4), closest[2] + rand(-3, 3)];
  }
  if (guild !== undefined && Math.random() < 0.42) {
    const idx = Math.floor(guild * palette.length) % palette.length;
    const c = palette[idx];
    return [c[0] + rand(-14, 14), c[1] + rand(-3, 3), c[2] + rand(-2, 2)];
  }
  const c = palette[Math.floor(Math.random() * palette.length)];
  return [c[0] + rand(-10, 10), c[1] + rand(-3, 3), c[2] + rand(-2, 2)];
}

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

/**
 * Organic ruffled plate contour for shelf & scroll corals: combines broad petal lobes with fine
 * pleated margins and optional fan-outward elongation along `fanAngle`.
 */
function ruffledPlate(
  r: number,
  fanAngle?: number,
  elongation = 0.14,
  lumps = 0.11,
  pleats = 0.048,
  pts = 72,
): { outer: Path2D; inner: Path2D; core: Path2D; arcs: Path2D } {
  const [a, b, c, d] = [rand(0, TAU), rand(0, TAU), rand(0, TAU), rand(0, TAU)];
  const radAt = (t: number) => {
    const fan = fanAngle !== undefined ? 1 + elongation * Math.cos(t - fanAngle) : 1;
    const lobe = lumps * (Math.sin(2 * t + a) + 0.65 * Math.sin(3 * t + b) + 0.35 * Math.sin(5 * t + c));
    const ruffle = pleats * (Math.sin(8 * t + d) + 0.45 * Math.sin(13 * t + a));
    return r * fan * (1 + lobe + ruffle);
  };

  const outer = new Path2D();
  const inner = new Path2D();
  const core = new Path2D();
  const shiftX = fanAngle !== undefined ? -Math.cos(fanAngle) * r * 0.065 : -r * 0.03;
  const shiftY = fanAngle !== undefined ? -Math.sin(fanAngle) * r * 0.065 : -r * 0.03;

  for (let i = 0; i < pts; i++) {
    const t = (i / pts) * TAU;
    const ct = Math.cos(t);
    const st = Math.sin(t);
    const k = radAt(t);
    const ox = k * ct;
    const oy = k * st;
    // Inset slightly toward the attachment stalk so the pale growing lip shows widest along the outer rim.
    const ix = ox * 0.89 + shiftX;
    const iy = oy * 0.89 + shiftY;
    const cx = ox * 0.56 + shiftX * 1.4;
    const cy = oy * 0.56 + shiftY * 1.4;
    if (i === 0) {
      outer.moveTo(ox, oy);
      inner.moveTo(ix, iy);
      core.moveTo(cx, cy);
    } else {
      outer.lineTo(ox, oy);
      inner.lineTo(ix, iy);
      core.lineTo(cx, cy);
    }
  }
  outer.closePath();
  inner.closePath();
  core.closePath();

  // Delicate concentric growth-terrace arcs fanning across the plate face.
  const arcs = new Path2D();
  const centerA = fanAngle ?? rand(0, TAU);
  for (const frac of [0.72, 0.48]) {
    const span = rand(1.6, 2.8);
    const a0 = centerA - span * 0.5 + rand(-0.25, 0.25);
    const steps = 18;
    for (let s = 0; s <= steps; s++) {
      const t = a0 + (s / steps) * span;
      const k = radAt(t) * frac;
      const x = k * Math.cos(t) + shiftX * (1.2 - frac);
      const y = k * Math.sin(t) + shiftY * (1.2 - frac);
      if (s === 0) arcs.moveTo(x, y);
      else arcs.lineTo(x, y);
    }
  }

  return { outer, inner, core, arcs };
}

function heightGray(lift: number, maxLift: number): string {
  const v = Math.round((255 * Math.min(Math.max(lift, 0), maxLift)) / maxLift);
  return `rgb(${v},${v},${v})`;
}

/** Sublinear shadow reach so towering surface-skimming pinnacles cast bold, grounded shadows without detaching. */
function shadowLift(lift: number): number {
  return lift <= 30 ? lift : 30 + (lift - 30) * 0.42;
}

// --- 1. Shelf / Ruffled Plating Coral (Montipora / Turbinaria whorls with pale growing lips) ---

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

  type Plate = {
    x: number;
    y: number;
    r: number;
    lift: number;
    outer: Path2D;
    inner: Path2D;
    core: Path2D;
    arcs: Path2D;
    rimColor: string;
    bodyColor: string;
    coreColor: string;
    arcColor: string;
    isCrown: boolean;
  };

  const makeCascade = (
    cx: number,
    cy: number,
    R: number,
    hsl: HSL,
    slopeGrad?: readonly [number, number],
    pinnacle = false,
  ): Plate[] => {
    const baseTiers = Math.max(1, Math.round(R / 44));
    const tiers = pinnacle ? Math.max(4, Math.min(6, baseTiers + 2)) : baseTiers;
    const step = R / (tiers + 0.5);
    // Broad vertical variety: low encrusting plates (~14-24px), standard cascades (~24-40px),
    // and towering reef pinnacles rising from a deep submerged base up to near-surface crowns (50-62px).
    const peakLift = pinnacle ? rand(50, 62) : Math.min(44, (5 + 6.5 * tiers) * rand(0.68, 1.38));
    const baseLift = pinnacle ? rand(5, 8) : rand(4, 7);
    const [h, s, l] = hsl;
    const [drift, swing, facing] = [rand(-28, 28), rand(14, 24), rand(0, TAU)];
    const out: Plate[] = [];
    for (let t = tiers; t >= 0; t--) {
      const ring = t ? Math.max(1, Math.round((TAU * t) / 1.18)) : 1;
      const turn = rand(0, TAU);
      // Subtly shift lower outer tiers down-slope so plates shingle down reef walls & spurs.
      const terraceShift = slopeGrad ? (t / (tiers + 0.5)) * R * (pinnacle ? 0.14 : 0.2) : 0;
      const sx = slopeGrad ? slopeGrad[0] * terraceShift : 0;
      const sy = slopeGrad ? slopeGrad[1] * terraceShift : 0;

      for (let k = 0; k < ring; k++) {
        if (t && Math.random() < 0.2) continue;
        const a = turn + (k / ring) * TAU + rand(-0.3, 0.3);
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const downDot = slopeGrad ? ca * slopeGrad[0] + sa * slopeGrad[1] : 0;
        const d = t * step * rand(0.84, 1.1) * (1 + 0.08 * downDot);
        const tierFrac = tiers > 0 ? Math.max(0, Math.min(1, (tiers - t + rand(-0.22, 0.22)) / tiers)) : 1;
        const lift = baseLift + (peakLift - baseLift) * Math.pow(tierFrac, pinnacle ? 1.15 : 1);
        const plateR = step * rand(0.82, 1.15) * (1 + 0.08 * downDot) * (pinnacle && t === 0 ? 1.15 : 1);
        const ph = h + (drift * t) / tiers + (swing * t * Math.cos(a - facing)) / tiers + rand(-6, 6);
        const ps = Math.max(12, Math.min(58, s + rand(-4, 5)));
        const pl = Math.max(28, Math.min(74, l - 9 + 14 * tierFrac + rand(-2, 2)));
        // Canvas Y is inverted from floor Y, so flip fan angle Y to point outward in canvas space.
        const fanAngle = t > 0 ? Math.atan2(-sa, ca) : undefined;
        const shapes = ruffledPlate(plateR, fanAngle, t > 0 ? rand(0.1, 0.2) : 0.06, 0.11, 0.048, plateR > 30 ? 72 : 52);

        out.push({
          x: cx + sx + d * ca + rand(-0.22, 0.22) * step,
          y: cy + sy + d * sa + rand(-0.22, 0.22) * step,
          r: plateR,
          lift,
          ...shapes,
          rimColor: `hsl(${ph + 8} ${Math.max(12, ps - 10)}% ${Math.min(84, pl + 16)}%)`,
          bodyColor: `hsl(${ph} ${ps}% ${pl}%)`,
          coreColor: `hsl(${ph - 6} ${Math.min(62, ps + 5)}% ${Math.max(20, pl - 8)}%)`,
          arcColor: `hsla(${ph + 4} ${Math.max(10, ps - 6)}% ${Math.min(88, pl + 19)}% / 0.24)`,
          isCrown: t === 0,
        });
      }
    }
    return out.sort((a, b) => a.lift - b.lift);
  };

  const buildFeature = (
    sp: BenthosSpot,
    hsl: HSL,
    slopeGrad?: readonly [number, number],
    pinnacle = false,
  ): BenthicFeature => {
    const plates = makeCascade(sp.x, sp.y, sp.r, hsl, slopeGrad, pinnacle);
    const maxLift = plates.reduce((m, p) => Math.max(m, p.lift), 10);
    const layers: BenthicLayer[] = plates.map((p) => ({
      lift: p.lift,
      drawAlbedo(c, h) {
        const sl = shadowLift(p.lift);
        c.setTransform(1, 0, 0, 1, p.x + 0.56 * sl, h - p.y + 0.76 * sl);
        c.fillStyle = 'rgba(0, 0, 0, 0.22)';
        c.fill(p.outer);

        c.setTransform(1, 0, 0, 1, p.x, h - p.y);
        // Pale calcified growing margin around the ruffled edge.
        c.fillStyle = p.rimColor;
        c.fill(p.outer);

        c.save();
        c.clip(p.outer);
        c.fillStyle = p.bodyColor;
        c.fill(p.inner);
        // Deeper recessed cup/fold in the plate's heart.
        c.fillStyle = p.coreColor;
        c.fill(p.core);
        // Delicate concentric terrace lines across the shelf surface.
        c.strokeStyle = p.arcColor;
        c.lineWidth = Math.max(1.2, p.r * 0.042);
        c.lineCap = 'round';
        c.stroke(p.arcs);
        if (p.isCrown && p.r > 22) {
          c.fillStyle = 'rgba(0, 0, 0, 0.14)';
          c.beginPath();
          c.arc(0, 0, p.r * 0.16, 0, TAU);
          c.fill();
        }
        c.restore();
      },
      drawHeight(c, h, max) {
        // Beveled 3-step plate relief so caustics bend over ruffled rims and brighten on sunlit faces.
        c.setTransform(1, 0, 0, 1, p.x, h - p.y);
        c.fillStyle = heightGray(p.lift * 0.72, max);
        c.fill(p.outer);
        c.fillStyle = heightGray(p.lift * 0.92, max);
        c.fill(p.inner);
        c.fillStyle = heightGray(p.lift, max);
        c.fill(p.core);
      },
    }));

    return {
      x: sp.x,
      y: sp.y,
      r: sp.r,
      maxLift,
      habitat: { kind: 'shelter', tags: ['coral', 'shelf'] },
      layers,
      drawAlbedo(c, h) {
        for (const l of layers) l.drawAlbedo(c, h);
      },
      drawHeight(c, h, max) {
        for (const l of layers) l.drawHeight(c, h, max);
      },
    };
  };

  return {
    kind: 'shelf-coral',
    place(ctx) {
      const effDensity = density * ctx.density;
      const areaCells = (ctx.width * ctx.height) / (ctx.cell * ctx.cell);

      if (ctx.profile === 'scattered') {
        const large = Math.max(1, Math.round((areaCells / 7) * effDensity));
        const placed: { sp: BenthosSpot; hsl: HSL }[] = [];
        for (let i = 0; i < large; i++) {
          const sp = ctx.place(ctx.cell * rand(sizeRange[0], sizeRange[1]), 1.1);
          const hsl = palette[Math.floor(Math.random() * palette.length)];
          ctx.annotateSpot(sp, { kind: 'shelf-coral', hue: hsl[0] });
          placed.push({ sp, hsl });
        }
        const smallCount = Math.round(smallPerLarge * large);
        for (let i = 0; i < smallCount; i++) {
          const sp = ctx.place(ctx.cell * rand(0.12, 0.25), 1.1);
          const hsl = palette[Math.floor(Math.random() * palette.length)];
          ctx.annotateSpot(sp, { kind: 'shelf-coral', hue: hsl[0] });
          placed.push({ sp, hsl });
        }
        return placed.map(({ sp, hsl }) => buildFeature(sp, hsl));
      }

      const features: BenthicFeature[] = [];
      const largeTarget = Math.max(2, Math.round((areaCells / 5.4) * effDensity));
      const mediumTarget = Math.round(largeTarget * (1.05 + 0.75 * ctx.cohesion));
      const smallTarget = Math.round(smallPerLarge * Math.max(1, largeTarget * 0.62));

      for (let i = 0; i < largeTarget; i++) {
        const R = ctx.cell * rand(sizeRange[0], sizeRange[1]);
        const sp = ctx.placeOnField(R, {
          depthRange: [0.12, 0.86],
          ridgeBias: 0.75,
          minSuitability: 0.26,
          kind: 'shelf-coral',
          overlapKinds: ['rock-outcrops'],
        });
        if (!sp) continue;
        const hsl = pickHarmonizedColor(palette, undefined, sp.sample.guild);
        ctx.annotateSpot(sp, { kind: 'shelf-coral', hue: hsl[0] });
        // Promote ~26% of prominent reef heads (especially deeper or high-ridge heads) into tall surface-reaching pinnacles.
        const isPinnacle =
          R > ctx.cell * 0.45 &&
          Math.random() < (sp.sample.depth > 0.42 ? 0.34 : sp.sample.ridge > 0.65 ? 0.26 : 0.14);
        features.push(buildFeature(sp, hsl, sp.sample.grad, isPinnacle));
      }

      // Occasional deep-water coral pinnacles / bommie towers rising up out of deep blue water toward the surface.
      if (effDensity >= 0.45 && Math.random() < 0.82) {
        const deepTowers = Math.random() < 0.45 ? 2 : 1;
        for (let i = 0; i < deepTowers; i++) {
          const R = ctx.cell * rand(Math.max(0.46, sizeRange[0] * 1.15), sizeRange[1] * 0.92);
          const sp = ctx.placeOnField(R, {
            depthRange: [0.58, 0.92],
            minSuitability: 0,
            spacing: 1.05,
            kind: 'shelf-coral',
            attempts: 44,
          });
          if (!sp) continue;
          const hsl = pickHarmonizedColor(palette, undefined, sp.sample.guild);
          ctx.annotateSpot(sp, { kind: 'shelf-coral', hue: hsl[0] });
          features.push(buildFeature(sp, hsl, sp.sample.grad, true));
        }
      }

      if (features.length === 0) {
        const sp = ctx.place(ctx.cell * rand(sizeRange[0], sizeRange[1]), 1.0);
        const s = ctx.sample(sp.x, sp.y);
        const hsl = pickHarmonizedColor(palette, undefined, s.guild);
        ctx.annotateSpot(sp, { kind: 'shelf-coral', hue: hsl[0] });
        features.push(buildFeature(sp, hsl, s.grad));
      }

      const budDistLo = 0.86 - 0.24 * ctx.cohesion;
      const budDistHi = 1.08 - 0.14 * ctx.cohesion;

      for (let i = 0; i < mediumTarget; i++) {
        const R = ctx.cell * rand(sizeRange[0] * 0.58, sizeRange[1] * 0.56);
        const bud = ctx.budNear(R, {
          parentKinds: ['shelf-coral', 'rock-outcrops', 'brain-coral'],
          minParentRadius: ctx.cell * 0.22,
          distRange: [budDistLo, budDistHi],
          bias: i % 3 === 0 ? 'downslope' : 'contour',
          minSuitability: 0.14,
          depthRange: [0.1, 0.86],
          kind: 'shelf-coral',
          overlapKinds: ['rock-outcrops'],
        });
        if (!bud) continue;
        const hsl = pickHarmonizedColor(palette, bud.parent.hue, bud.sample.guild, 0.5);
        ctx.annotateSpot(bud.spot, { kind: 'shelf-coral', hue: hsl[0] });
        features.push(buildFeature(bud.spot, hsl, bud.sample.grad));
      }

      for (let i = 0; i < smallTarget; i++) {
        const R = ctx.cell * rand(0.11, 0.24);
        if (Math.random() < 0.82) {
          const bud = ctx.budNear(R, {
            parentKinds: ['shelf-coral', 'brain-coral', 'table-coral', 'rock-outcrops'],
            distRange: [0.76, 1.28],
            bias: 'downslope',
            minSuitability: 0.04,
            kind: 'shelf-coral',
            overlapKinds: ['rock-outcrops'],
          });
          if (!bud) continue;
          const hsl = pickHarmonizedColor(palette, bud.parent.hue, bud.sample.guild, 0.44);
          ctx.annotateSpot(bud.spot, { kind: 'shelf-coral', hue: hsl[0] });
          features.push(buildFeature(bud.spot, hsl, bud.sample.grad));
        } else {
          const sp = ctx.placeOnField(R, {
            minSuitability: 0.12,
            ridgeBias: 0.2,
            kind: 'shelf-coral',
            overlapKinds: ['rock-outcrops'],
          });
          if (!sp) continue;
          const hsl = pickHarmonizedColor(palette, undefined, sp.sample.guild);
          ctx.annotateSpot(sp, { kind: 'shelf-coral', hue: hsl[0] });
          features.push(buildFeature(sp, hsl, sp.sample.grad));
        }
      }

      return features;
    },
  };
}

// --- 2. Brain / Meandroid Boulder Coral (domed mounds with raised ridges & labyrinthine valleys) ---

export interface BrainCoralOptions {
  density?: number;
  sizeRange?: readonly [number, number];
  palette?: readonly HSL[];
}

export function brainCoral(opts: BrainCoralOptions = {}): BenthicStamp {
  const density = opts.density ?? 0.6;
  const sizeRange = opts.sizeRange ?? [0.19, 0.38];
  const palette = opts.palette ?? BRAIN_PALETTE;

  type Lobe = {
    x: number;
    y: number;
    r: number;
    lift: number;
    path: Path2D;
    valleys: Path2D;
    crownPath: Path2D;
    shadowCol: string;
    baseCol: string;
    ridgeCol: string;
    valleyCol: string;
    deepValleyCol: string;
    crownCol: string;
  };

  /**
   * Generates organic meandroid brain-coral valleys by advecting parallel/curved ribbons through
   * a smooth sinusoidal curl warp with natural hairpin breaks and bifurcations.
   */
  const makeMeandroidValleys = (r: number): Path2D => {
    const p = new Path2D();
    const rot = rand(0, TAU);
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const [p1, p2, p3, p4] = [rand(0, TAU), rand(0, TAU), rand(0, TAU), rand(0, TAU)];
    const spacing = Math.max(6.2, r * 0.175);
    const bands = Math.max(3, Math.floor((r * 1.95) / spacing));
    const amp1 = spacing * rand(0.65, 1.05);
    const amp2 = spacing * rand(0.28, 0.5);
    const freq1 = rand(2.3, 3.4) / Math.max(24, r);
    const freq2 = rand(4.5, 6.2) / Math.max(24, r);

    const warp = (lx: number, ly: number): [number, number] => {
      // Smooth spherical bulge + sinusoidal labyrinth meander so valleys curve around the 3D dome.
      const dx = amp1 * Math.sin(ly * freq1 + p1) + amp2 * Math.cos((lx + ly) * freq2 + p2);
      const dy = amp1 * Math.cos(lx * freq1 + p3) + amp2 * Math.sin((lx - ly) * freq2 + p4);
      const wx = lx + dx * 0.48;
      const wy = ly + dy * 0.82;
      return [wx * cosR - wy * sinR, wx * sinR + wy * cosR];
    };

    for (let b = -bands; b <= bands; b++) {
      const ly = b * spacing;
      const halfSpan = Math.sqrt(Math.max(0, r * r * 1.15 - ly * ly * 0.72));
      if (halfSpan < spacing * 0.4) continue;
      const steps = Math.max(14, Math.round((halfSpan * 2) / 4.5));
      let penDown = false;
      // Introduce 1-2 natural septum breaks per ribbon so grooves read as interconnected maze cells.
      const breakA = rand(-0.65, 0.15) * halfSpan;
      const breakB = rand(0.2, 0.75) * halfSpan;
      const gapHalf = spacing * 0.28;

      for (let s = 0; s <= steps; s++) {
        const lx = -halfSpan + (s / steps) * (halfSpan * 2);
        const inGap =
          (Math.abs(lx - breakA) < gapHalf && (b & 1) === 0) ||
          (Math.abs(lx - breakB) < gapHalf && (b & 1) === 1);
        if (inGap) {
          penDown = false;
          continue;
        }
        const [rx, ry] = warp(lx, ly);
        if (Math.hypot(rx, ry) > r * 1.04) {
          penDown = false;
          continue;
        }
        if (!penDown) {
          p.moveTo(rx, ry);
          penDown = true;
        } else {
          p.lineTo(rx, ry);
        }
      }
    }
    return p;
  };

  const buildFeature = (sp: BenthosSpot, hsl: HSL): BenthicFeature => {
    const [h, s, l] = hsl;
    const R = sp.r;
    const lobes: Lobe[] = [];
    const lobeCount = R > 42 && Math.random() < 0.68 ? 2 + Math.floor(Math.random() * 2) : 1;
    for (let k = 0; k < lobeCount; k++) {
      const lr = k === 0 ? R * rand(0.76, 0.94) : R * rand(0.45, 0.66);
      const ang = rand(0, TAU);
      const dist = k === 0 ? 0 : R * rand(0.46, 0.66);
      const lift = 13 + (lr / 3.0) * rand(0.85, 1.15);
      const dh = rand(-8, 8);
      lobes.push({
        x: sp.x + dist * Math.cos(ang),
        y: sp.y + dist * Math.sin(ang),
        r: lr,
        lift,
        path: scallopedDisc(lr, 0.065, 0.025, 52),
        valleys: makeMeandroidValleys(lr),
        crownPath: scallopedDisc(lr * 0.62, 0.05, 0.02, 36),
        shadowCol: `hsl(${h + dh - 4} ${Math.min(54, s + 4)}% ${Math.max(18, l - 14)}%)`,
        baseCol: `hsl(${h + dh} ${s}% ${l - 3}%)`,
        ridgeCol: `hsl(${h + dh + 6} ${Math.max(14, s - 6)}% ${Math.min(82, l + 16)}%)`,
        valleyCol: `hsl(${h + dh - 6} ${Math.min(58, s + 6)}% ${Math.max(16, l - 17)}%)`,
        deepValleyCol: `hsl(${h + dh - 8} ${Math.min(62, s + 8)}% ${Math.max(12, l - 24)}%)`,
        crownCol: `hsl(${h + dh + 4} ${Math.max(14, s - 4)}% ${Math.min(76, l + 9)}%)`,
      });
    }
    lobes.sort((a, b) => a.lift - b.lift);

    const layers: BenthicLayer[] = lobes.map((lb) => ({
      lift: lb.lift,
      drawAlbedo(c, height) {
        c.setTransform(1, 0, 0, 1, lb.x + 0.55 * lb.lift, height - lb.y + 0.75 * lb.lift);
        c.fillStyle = 'rgba(0, 0, 0, 0.25)';
        c.fill(lb.path);

        c.setTransform(1, 0, 0, 1, lb.x, height - lb.y);
        // Darker shadowed hemisphere rim -> offset lit dome body -> sunlit top-left crown.
        c.fillStyle = lb.shadowCol;
        c.fill(lb.path);

        c.save();
        c.clip(lb.path);
        c.translate(-0.1 * lb.r, -0.1 * lb.r);
        c.fillStyle = lb.baseCol;
        c.fill(lb.path);

        c.translate(-0.12 * lb.r, -0.12 * lb.r);
        c.fillStyle = lb.crownCol;
        c.fill(lb.crownPath);
        c.restore();

        // Raised sunlit coral ridge walls flanking deep dark meandroid valleys.
        const lw = Math.max(2.1, lb.r * 0.068);
        c.save();
        c.clip(lb.path);
        c.lineCap = 'round';
        c.lineJoin = 'round';

        // Bright sunlit ridge lip shifted top-left.
        c.save();
        c.translate(-lw * 0.45, -lw * 0.45);
        c.strokeStyle = lb.ridgeCol;
        c.lineWidth = lw * 1.75;
        c.stroke(lb.valleys);
        c.restore();

        // Main sinuous valley groove.
        c.strokeStyle = lb.valleyCol;
        c.lineWidth = lw * 1.05;
        c.stroke(lb.valleys);

        // Crisp dark valley floor crevice.
        c.strokeStyle = lb.deepValleyCol;
        c.lineWidth = Math.max(1, lw * 0.46);
        c.stroke(lb.valleys);
        c.restore();
      },
      drawHeight(c, height, max) {
        for (const [scale, frac] of [
          [1.0, 0.42],
          [0.8, 0.68],
          [0.56, 0.88],
          [0.32, 1.0],
        ] as const) {
          c.setTransform(scale, 0, 0, scale, lb.x, height - lb.y);
          c.fillStyle = heightGray(lb.lift * frac, max);
          c.fill(lb.path);
        }
      },
    }));

    return {
      x: sp.x,
      y: sp.y,
      r: sp.r,
      maxLift: lobes.reduce((m, lb) => Math.max(m, lb.lift), 14),
      habitat: { kind: 'shelter', tags: ['coral', 'brain'] },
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
    kind: 'brain-coral',
    place(ctx) {
      const effDensity = density * ctx.density;
      const count = Math.max(1, Math.round(((ctx.width * ctx.height) / (8 * ctx.cell * ctx.cell)) * effDensity));
      const features: BenthicFeature[] = [];

      if (ctx.profile === 'scattered') {
        for (let i = 0; i < count; i++) {
          const R = ctx.cell * rand(sizeRange[0], sizeRange[1]);
          const sp = ctx.tryPlace(R, 1.15);
          if (!sp) continue;
          const hsl = palette[Math.floor(Math.random() * palette.length)];
          ctx.annotateSpot(sp, { kind: 'brain-coral', hue: hsl[0] });
          features.push(buildFeature(sp, hsl));
        }
        return features;
      }

      const primary = Math.max(1, Math.round(count * 0.55));
      for (let i = 0; i < primary; i++) {
        const R = ctx.cell * rand(sizeRange[0], sizeRange[1]);
        const sp = ctx.placeOnField(R, {
          depthRange: [0.06, 0.58],
          ridgeBias: 0.65,
          minSuitability: 0.22,
          kind: 'brain-coral',
          overlapKinds: ['rock-outcrops'],
        });
        if (!sp) continue;
        const hsl = pickHarmonizedColor(palette, undefined, sp.sample.guild);
        ctx.annotateSpot(sp, { kind: 'brain-coral', hue: hsl[0] });
        features.push(buildFeature(sp, hsl));
      }

      const budCount = Math.max(0, count - primary);
      for (let i = 0; i < budCount; i++) {
        const R = ctx.cell * rand(sizeRange[0] * 0.82, sizeRange[1] * 0.9);
        const bud = ctx.budNear(R, {
          parentKinds: ['brain-coral', 'rock-outcrops', 'shelf-coral'],
          distRange: [0.64, 0.96],
          bias: 'contour',
          minSuitability: 0.12,
          depthRange: [0.04, 0.64],
          kind: 'brain-coral',
          overlapKinds: ['rock-outcrops'],
        });
        if (!bud) continue;
        const hsl = pickHarmonizedColor(palette, bud.parent.hue, bud.sample.guild, 0.78);
        ctx.annotateSpot(bud.spot, { kind: 'brain-coral', hue: hsl[0] });
        features.push(buildFeature(bud.spot, hsl));
      }

      return features;
    },
  };
}

// --- 3. Staghorn / Tapered Branching Acropora Coral (chunky antlers with luminescent pale tips) ---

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
    trunkW: number;
    midW: number;
    twigW: number;
    trunks: Path2D;
    mids: Path2D;
    twigs: Path2D;
    tips: Path2D;
    tipGlow: Path2D;
    color: string;
    hiColor: string;
    tipColor: string;
    tipCoreColor: string;
  };

  const buildThicket = (R: number, hsl: HSL, heightScale = 1): BranchTier[] => {
    const [h, s, l] = hsl;
    const tiers: BranchTier[] = [];
    const tierCount = heightScale > 1.35 ? 4 : 3;

    for (let t = 0; t < tierCount; t++) {
      const trunks = new Path2D();
      const mids = new Path2D();
      const twigs = new Path2D();
      const tips = new Path2D();
      const tipGlow = new Path2D();

      const lift = Math.min(58, (7 + t * 11) * heightScale);
      const trunkW = Math.max(5.2, (R / 10.5) * (1.06 - 0.14 * t));
      const midW = trunkW * 0.68;
      const twigW = Math.max(2.6, trunkW * 0.44);
      const arms = Math.round((4 + t * 2) * rand(0.88, 1.18));
      const rot = rand(0, TAU);
      const scale = 1 - 0.13 * (2 - t);

      const addTip = (x: number, y: number, rTip: number) => {
        tips.moveTo(x + rTip, y);
        tips.arc(x, y, rTip, 0, TAU);
        const rInner = rTip * 0.58;
        tipGlow.moveTo(x - rTip * 0.18 + rInner, y - rTip * 0.18);
        tipGlow.arc(x - rTip * 0.18, y - rTip * 0.18, rInner, 0, TAU);
      };

      const grow = (x0: number, y0: number, angle: number, len: number, depth: number) => {
        const curve = rand(-0.26, 0.26);
        const mx = x0 + Math.cos(angle + curve) * len * 0.52;
        const my = y0 + Math.sin(angle + curve) * len * 0.52;
        const x1 = x0 + Math.cos(angle) * len;
        const y1 = y0 + Math.sin(angle) * len;

        const bucket = depth >= 2 ? trunks : depth === 1 ? mids : twigs;
        bucket.moveTo(x0, y0);
        bucket.quadraticCurveTo(mx, my, x1, y1);

        // Occasional short side corallet nub along structural boughs for authentic Acropora silhouettes.
        if (depth >= 1 && Math.random() < 0.52) {
          const side = Math.random() < 0.5 ? 1 : -1;
          const na = angle + side * rand(0.65, 1.05);
          const nLen = len * rand(0.28, 0.46);
          const nx = mx + Math.cos(na) * nLen;
          const ny = my + Math.sin(na) * nLen;
          twigs.moveTo(mx, my);
          twigs.lineTo(nx, ny);
          addTip(nx, ny, Math.max(2.0, twigW * 0.62));
        }

        if (depth <= 0) {
          addTip(x1, y1, Math.max(2.2, twigW * 0.72));
          return;
        }
        const forks = depth === 2 && Math.random() < 0.4 ? 3 : 2;
        for (let f = 0; f < forks; f++) {
          const spread = (f - (forks - 1) / 2) * rand(0.46, 0.74) + rand(-0.12, 0.12);
          grow(x1, y1, angle + spread, len * rand(0.56, 0.75), depth - 1);
        }
      };

      for (let a = 0; a < arms; a++) {
        const ang = rot + (a / arms) * TAU + rand(-0.26, 0.26);
        const startR = R * rand(0.03, 0.12);
        grow(Math.cos(ang) * startR, Math.sin(ang) * startR, ang, R * scale * rand(0.32, 0.44), t === 0 ? 1 : 2);
      }

      const tl = l - 13 + t * 9;
      tiers.push({
        lift,
        trunkW,
        midW,
        twigW,
        trunks,
        mids,
        twigs,
        tips,
        tipGlow,
        color: `hsl(${h + rand(-6, 6)} ${s + rand(-3, 4)}% ${tl}%)`,
        hiColor: `hsl(${h + 6} ${Math.max(14, s - 6)}% ${Math.min(82, tl + 13)}%)`,
        tipColor: `hsl(${h + 16} ${Math.max(14, s - 14)}% ${Math.min(88, tl + 22)}%)`,
        tipCoreColor: `hsl(${h + 22} ${Math.max(10, s - 22)}% ${Math.min(95, tl + 32)}%)`,
      });
    }
    return tiers;
  };

  const buildFeature = (sp: BenthosSpot, hsl: HSL, tall = false): BenthicFeature => {
    const heightScale = tall ? rand(1.38, 1.72) : rand(0.7, 1.32);
    const tiers = buildThicket(sp.r, hsl, heightScale);
    const coreShadow = scallopedDisc(sp.r * 0.54, 0.12, 0.05, 36);
    const layers: BenthicLayer[] = tiers.map((tier, idx) => ({
      lift: tier.lift,
      drawAlbedo(c, height) {
        c.lineCap = 'round';
        c.lineJoin = 'round';

        // Soft interior thicket shadow beneath lowest boughs so bright upper antlers pop cleanly.
        if (idx === 0) {
          c.setTransform(1, 0, 0, 1, sp.x + 3, height - sp.y + 4);
          c.fillStyle = 'rgba(0, 0, 0, 0.18)';
          c.fill(coreShadow);
        }

        // Tapered drop shadow.
        const sl = shadowLift(tier.lift);
        c.setTransform(1, 0, 0, 1, sp.x + 0.56 * sl, height - sp.y + 0.76 * sl);
        c.strokeStyle = 'rgba(0, 0, 0, 0.23)';
        c.lineWidth = tier.trunkW;
        c.stroke(tier.trunks);
        c.lineWidth = tier.midW;
        c.stroke(tier.mids);
        c.lineWidth = tier.twigW;
        c.stroke(tier.twigs);

        // Main tapered calcified antlers.
        c.setTransform(1, 0, 0, 1, sp.x, height - sp.y);
        c.strokeStyle = tier.color;
        c.lineWidth = tier.trunkW;
        c.stroke(tier.trunks);
        c.lineWidth = tier.midW;
        c.stroke(tier.mids);
        c.lineWidth = tier.twigW;
        c.stroke(tier.twigs);

        // Sunlit top-left cylindrical ridge highlight along thicker boughs.
        c.setTransform(1, 0, 0, 1, sp.x - tier.trunkW * 0.18, height - sp.y - tier.trunkW * 0.18);
        c.strokeStyle = tier.hiColor;
        c.lineWidth = tier.trunkW * 0.36;
        c.stroke(tier.trunks);
        c.lineWidth = tier.midW * 0.34;
        c.stroke(tier.mids);

        // Pale luminescent axial corallite growth tips.
        c.setTransform(1, 0, 0, 1, sp.x, height - sp.y);
        c.fillStyle = tier.tipColor;
        c.fill(tier.tips);
        c.fillStyle = tier.tipCoreColor;
        c.fill(tier.tipGlow);
      },
      drawHeight(c, height, max) {
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.setTransform(1, 0, 0, 1, sp.x, height - sp.y);
        // Rounded 2-step cylindrical branch relief so caustics curve across antlers.
        c.strokeStyle = heightGray(tier.lift * 0.64, max);
        c.lineWidth = tier.trunkW * 1.45;
        c.stroke(tier.trunks);
        c.lineWidth = tier.midW * 1.45;
        c.stroke(tier.mids);
        c.lineWidth = tier.twigW * 1.45;
        c.stroke(tier.twigs);

        c.strokeStyle = heightGray(tier.lift, max);
        c.lineWidth = tier.trunkW * 0.92;
        c.stroke(tier.trunks);
        c.lineWidth = tier.midW * 0.92;
        c.stroke(tier.mids);
        c.lineWidth = tier.twigW * 0.92;
        c.stroke(tier.twigs);
      },
    }));

    return {
      x: sp.x,
      y: sp.y,
      r: sp.r,
      maxLift: tiers[tiers.length - 1].lift,
      habitat: { kind: 'shelter', tags: ['coral', 'staghorn'] },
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
    kind: 'staghorn-coral',
    place(ctx) {
      const effDensity = density * ctx.density;
      const count = Math.max(1, Math.round(((ctx.width * ctx.height) / (8.5 * ctx.cell * ctx.cell)) * effDensity));
      const features: BenthicFeature[] = [];

      if (ctx.profile === 'scattered') {
        for (let i = 0; i < count; i++) {
          const R = ctx.cell * rand(sizeRange[0], sizeRange[1]);
          const sp = ctx.tryPlace(R, 1.15);
          if (!sp) continue;
          const hsl = palette[Math.floor(Math.random() * palette.length)];
          ctx.annotateSpot(sp, { kind: 'staghorn-coral', hue: hsl[0] });
          features.push(buildFeature(sp, hsl));
        }
        return features;
      }

      const primary = Math.max(1, Math.round(count * 0.45));
      for (let i = 0; i < primary; i++) {
        const R = ctx.cell * rand(sizeRange[0], sizeRange[1]);
        const sp = ctx.placeOnField(R, {
          depthRange: [0.1, 0.66],
          ridgeBias: 0.3,
          minSuitability: 0.18,
          kind: 'staghorn-coral',
          overlapKinds: ['rock-outcrops'],
        });
        if (!sp) continue;
        const hsl = pickHarmonizedColor(palette, undefined, sp.sample.guild);
        ctx.annotateSpot(sp, { kind: 'staghorn-coral', hue: hsl[0] });
        features.push(buildFeature(sp, hsl, Math.random() < 0.24));
      }

      const budCount = Math.max(0, count - primary);
      for (let i = 0; i < budCount; i++) {
        const R = ctx.cell * rand(sizeRange[0] * 0.8, sizeRange[1] * 0.92);
        const bud = ctx.budNear(R, {
          parentKinds: ['staghorn-coral', 'brain-coral', 'rock-outcrops', 'shelf-coral'],
          distRange: [0.58, 0.92],
          bias: 'any',
          minSuitability: 0.04,
          depthRange: [0.08, 0.88],
          kind: 'staghorn-coral',
          overlapKinds: ['rock-outcrops'],
        });
        if (!bud) continue;
        const hsl = pickHarmonizedColor(palette, bud.parent.hue, bud.sample.guild, 0.58);
        ctx.annotateSpot(bud.spot, { kind: 'staghorn-coral', hue: hsl[0] });
        features.push(buildFeature(bud.spot, hsl, bud.sample.depth > 0.5 && Math.random() < 0.25));
      }

      return features;
    },
  };
}

// --- 4. Table Acropora Coral (corrugated radial-ribbed umbrella canopies with pale lacy rims) ---

export interface TableCoralOptions {
  density?: number;
  sizeRange?: readonly [number, number];
  palette?: readonly HSL[];
}

export function tableCoral(opts: TableCoralOptions = {}): BenthicStamp {
  const density = opts.density ?? 0.4;
  const sizeRange = opts.sizeRange ?? [0.22, 0.44];
  const palette = opts.palette ?? TABLE_PALETTE;

  interface TablePlatter {
    ox: number;
    oy: number;
    r: number;
    lift: number;
    outer: Path2D;
    inner: Path2D;
    core: Path2D;
    lightRibs: Path2D;
    darkRibs: Path2D;
    polypDots: Path2D;
    rimCol: string;
    midCol: string;
    coreCol: string;
    lightRibCol: string;
    darkRibCol: string;
    dotCol: string;
  }

  const makePlatter = (ox: number, oy: number, R: number, lift: number, hsl: HSL): TablePlatter => {
    const [h, s, l] = hsl;
    const [a, b, c, d] = [rand(0, TAU), rand(0, TAU), rand(0, TAU), rand(0, TAU)];
    const aspect = rand(0.84, 1.16);
    const rot = rand(0, TAU);
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    // Off-center stalk anchor gives realistic asymmetrical growth table character.
    const stalkX = rand(-0.18, 0.18) * R;
    const stalkY = rand(-0.18, 0.18) * R;

    const ptAt = (t: number, scale = 1): [number, number] => {
      const k =
        R *
        scale *
        (1 +
          0.085 * (Math.sin(2 * t + a) + 0.55 * Math.sin(3 * t + b)) +
          0.032 * Math.sin(8 * t + c) +
          0.018 * Math.sin(19 * t + d));
      const lx = k * Math.cos(t) * aspect;
      const ly = (k * Math.sin(t)) / aspect;
      return [lx * cosR - ly * sinR, lx * sinR + ly * cosR];
    };

    const outer = new Path2D();
    const inner = new Path2D();
    const core = new Path2D();
    const pts = 96;
    for (let i = 0; i < pts; i++) {
      const t = (i / pts) * TAU;
      const [px, py] = ptAt(t, 1);
      const [ix, iy] = ptAt(t, 0.91);
      const [cx, cy] = ptAt(t, 0.38);
      if (i === 0) {
        outer.moveTo(px, py);
        inner.moveTo(ix, iy);
        core.moveTo(stalkX + cx * 0.78, stalkY + cy * 0.78);
      } else {
        outer.lineTo(px, py);
        inner.lineTo(ix, iy);
        core.lineTo(stalkX + cx * 0.78, stalkY + cy * 0.78);
      }
    }
    outer.closePath();
    inner.closePath();
    core.closePath();

    // Radiating corrugated ridges & upward branchlet tip stippling fanning from the stalk.
    const lightRibs = new Path2D();
    const darkRibs = new Path2D();
    const polypDots = new Path2D();
    const rayCount = Math.max(24, Math.round(R * 0.58));

    for (let i = 0; i < rayCount; i++) {
      const t = (i / rayCount) * TAU + rand(-0.04, 0.04);
      const [ex, ey] = ptAt(t, 0.94);
      const startFrac = rand(0.16, 0.28);
      const x0 = stalkX + (ex - stalkX) * startFrac;
      const y0 = stalkY + (ey - stalkY) * startFrac;
      const endFrac = rand(0.84, 0.98);
      const x1 = stalkX + (ex - stalkX) * endFrac;
      const y1 = stalkY + (ey - stalkY) * endFrac;
      const bend = rand(-0.06, 0.06) * R;
      const mx = (x0 + x1) * 0.5 - (ey - stalkY) * (bend / (R || 1));
      const my = (y0 + y1) * 0.5 + (ex - stalkX) * (bend / (R || 1));

      if (i % 2 === 0) {
        lightRibs.moveTo(x0, y0);
        lightRibs.quadraticCurveTo(mx, my, x1, y1);
      } else {
        darkRibs.moveTo(x0, y0);
        darkRibs.quadraticCurveTo(mx, my, x1, y1);
      }

      // Stippled sunlit branchlet crowns along the mid-to-outer table surface.
      const dotCount = R > 52 ? 3 : 2;
      for (let j = 0; j < dotCount; j++) {
        const f = rand(0.45, 0.92);
        const dx = stalkX + (ex - stalkX) * f + rand(-2.2, 2.2);
        const dy = stalkY + (ey - stalkY) * f + rand(-2.2, 2.2);
        const dr = rand(1.1, Math.max(1.6, R * 0.028));
        polypDots.moveTo(dx + dr, dy);
        polypDots.arc(dx, dy, dr, 0, TAU);
      }
    }

    return {
      ox,
      oy,
      r: R,
      lift,
      outer,
      inner,
      core,
      lightRibs,
      darkRibs,
      polypDots,
      rimCol: `hsl(${h + 10} ${Math.max(12, s - 10)}% ${Math.min(86, l + 18)}%)`,
      midCol: `hsl(${h} ${s}% ${l}%)`,
      coreCol: `hsl(${h - 6} ${Math.min(56, s + 6)}% ${Math.max(22, l - 10)}%)`,
      lightRibCol: `hsla(${h + 8} ${Math.max(10, s - 8)}% ${Math.min(88, l + 18)}% / 0.42)`,
      darkRibCol: `hsla(${h - 8} ${Math.min(58, s + 6)}% ${Math.max(14, l - 18)}% / 0.32)`,
      dotCol: `hsla(${h + 12} ${Math.max(10, s - 12)}% ${Math.min(92, l + 24)}% / 0.55)`,
    };
  };

  const buildFeature = (sp: BenthosSpot, hsl: HSL, tall = false): BenthicFeature => {
    const R = sp.r;
    const baseLift = tall ? rand(44, 56) : rand(17, 40);
    const platters: TablePlatter[] = [makePlatter(sp.x, sp.y, R, baseLift, hsl)];

    // ~48% of larger table corals grow a smaller stepped upper canopy tier perched on one side.
    if (R > 48 && Math.random() < 0.48) {
      const ang = rand(0, TAU);
      const dist = R * rand(0.28, 0.44);
      const subHsl: HSL = [hsl[0] + rand(-8, 8), hsl[1], Math.min(68, hsl[2] + 5)];
      platters.push(
        makePlatter(
          sp.x + Math.cos(ang) * dist,
          sp.y + Math.sin(ang) * dist,
          R * rand(0.46, 0.62),
          Math.min(62, baseLift + rand(4, 7)),
          subHsl,
        ),
      );
    }

    const layers: BenthicLayer[] = platters.map((pl) => ({
      lift: pl.lift,
      drawAlbedo(c, height) {
        // Long drop shadow because table acropora stands high on its stalk.
        const sl = shadowLift(pl.lift);
        c.setTransform(1, 0, 0, 1, pl.ox + 0.64 * sl, height - pl.oy + 0.84 * sl);
        c.fillStyle = 'rgba(0, 0, 0, 0.27)';
        c.fill(pl.outer);

        c.setTransform(1, 0, 0, 1, pl.ox, height - pl.oy);
        c.fillStyle = pl.rimCol;
        c.fill(pl.outer);

        c.save();
        c.clip(pl.outer);
        c.fillStyle = pl.midCol;
        c.fill(pl.inner);
        c.fillStyle = pl.coreCol;
        c.fill(pl.core);

        // Corrugated radiating table ridges + sunlit branchlet stipple.
        c.lineCap = 'round';
        c.strokeStyle = pl.darkRibCol;
        c.lineWidth = Math.max(1.2, pl.r * 0.026);
        c.stroke(pl.darkRibs);

        c.strokeStyle = pl.lightRibCol;
        c.lineWidth = Math.max(1.1, pl.r * 0.024);
        c.stroke(pl.lightRibs);

        c.fillStyle = pl.dotCol;
        c.fill(pl.polypDots);
        c.restore();
      },
      drawHeight(c, height, max) {
        // Gentle domed umbrella relief so caustics sweep across the table and snap at its overhanging rim.
        c.setTransform(1, 0, 0, 1, pl.ox, height - pl.oy);
        c.fillStyle = heightGray(pl.lift * 0.74, max);
        c.fill(pl.outer);
        c.fillStyle = heightGray(pl.lift * 0.92, max);
        c.fill(pl.inner);
        c.fillStyle = heightGray(pl.lift, max);
        c.fill(pl.core);
      },
    }));

    return {
      x: sp.x,
      y: sp.y,
      r: sp.r,
      maxLift: platters[platters.length - 1].lift,
      habitat: { kind: 'shelter', tags: ['coral', 'table'] },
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
    kind: 'table-coral',
    place(ctx) {
      const effDensity = density * ctx.density;
      const count = Math.max(1, Math.round(((ctx.width * ctx.height) / (10 * ctx.cell * ctx.cell)) * effDensity));
      const features: BenthicFeature[] = [];

      if (ctx.profile === 'scattered') {
        for (let i = 0; i < count; i++) {
          const R = ctx.cell * rand(sizeRange[0], sizeRange[1]);
          const sp = ctx.tryPlace(R, 1.15);
          if (!sp) continue;
          const hsl = palette[Math.floor(Math.random() * palette.length)];
          ctx.annotateSpot(sp, { kind: 'table-coral', hue: hsl[0] });
          features.push(buildFeature(sp, hsl));
        }
        return features;
      }

      const primary = Math.max(1, Math.round(count * 0.62));
      for (let i = 0; i < primary; i++) {
        const R = ctx.cell * rand(sizeRange[0], sizeRange[1]);
        const sp = ctx.placeOnField(R, {
          depthRange: [0.18, 0.84],
          ridgeBias: 0.9,
          minSuitability: 0.22,
          kind: 'table-coral',
          overlapKinds: ['rock-outcrops', 'brain-coral', 'shelf-coral'],
        });
        if (!sp) continue;
        const hsl = pickHarmonizedColor(palette, undefined, sp.sample.guild);
        ctx.annotateSpot(sp, { kind: 'table-coral', hue: hsl[0] });
        const tall = Math.random() < (sp.sample.depth > 0.45 ? 0.34 : 0.22);
        features.push(buildFeature(sp, hsl, tall));
      }

      const budCount = Math.max(0, count - primary);
      for (let i = 0; i < budCount; i++) {
        const R = ctx.cell * rand(sizeRange[0] * 0.78, sizeRange[1] * 0.9);
        const bud = ctx.budNear(R, {
          parentKinds: ['table-coral', 'shelf-coral', 'rock-outcrops'],
          distRange: [0.68, 1.05],
          bias: 'downslope',
          minSuitability: 0.04,
          depthRange: [0.16, 0.88],
          kind: 'table-coral',
          overlapKinds: ['rock-outcrops', 'brain-coral'],
        });
        if (!bud) continue;
        const hsl = pickHarmonizedColor(palette, bud.parent.hue, bud.sample.guild, 0.52);
        ctx.annotateSpot(bud.spot, { kind: 'table-coral', hue: hsl[0] });
        features.push(buildFeature(bud.spot, hsl, bud.sample.depth > 0.55 && Math.random() < 0.3));
      }

      return features;
    },
  };
}
