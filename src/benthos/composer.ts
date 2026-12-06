// Benthic composer: compiles seafloor geomorphology profiles into a shared suitability/depth/slope
// field, coordinates growth-based placement & budding across BenthicStamps, bakes height-sorted
// albedo + heightmap canvases (with seamless fused reef-base aprons) for WebGL floor shading &
// caustic draping, and exposes Stage-Space habitats and surf bathymetry.
import type { Habitat } from '../engine/world.ts';
import { stage } from '../water/stage.ts';
import { worldH, type Bed } from '../water/surf.ts';
import { createBenthosLayoutField } from './layout.ts';
import {
  BENTHOS_MAX_LIFT,
  type BenthicFeature,
  type BenthicLayer,
  type BenthicStamp,
  type BenthosBudResult,
  type BenthosFieldSample,
  type BenthosLayoutOptions,
  type BenthosPlaceContext,
  type BenthosSpot,
  type BudPlaceOptions,
  type FieldPlaceOptions,
  type ResolvedBenthosProfile,
} from './types.ts';

const TAU = Math.PI * 2;
const rand = (a: number, b: number) => a + (b - a) * Math.random();

export interface ComposeBenthosOptions extends BenthosLayoutOptions {
  readonly width?: number;
  readonly height?: number;
}

export interface ComposedBenthos {
  readonly profile: ResolvedBenthosProfile;
  readonly density: number;
  readonly cohesion: number;
  readonly features: readonly BenthicFeature[];
  readonly maxLift: number;
  renderAlbedo(w: number, h: number): HTMLCanvasElement;
  renderHeight(w: number, h: number): HTMLCanvasElement;
  /** Converts placed feature habitats to Stage Space (y down from top of viewport). */
  getHabitats(stageH: number): Habitat[];
}

interface MutableSpot {
  x: number;
  y: number;
  r: number;
  kind?: string;
  hue?: number;
  clusterId?: number;
  depth?: number;
  ridge?: number;
}

function depthAffinity(depth: number, range?: readonly [number, number]): number {
  if (!range) return 1;
  const [lo, hi] = range;
  if (depth >= lo && depth <= hi) return 1;
  const dist = depth < lo ? lo - depth : depth - hi;
  return Math.exp(-Math.pow(dist / 0.18, 2));
}

function makeBasePadPath(r: number): Path2D {
  const p = new Path2D();
  const [a, b, c] = [rand(0, TAU), rand(0, TAU), rand(0, TAU)];
  const pts = 40;
  for (let i = 0; i < pts; i++) {
    const t = (i / pts) * TAU;
    const k = r * (1 + 0.11 * Math.sin(2 * t + a) + 0.07 * Math.sin(3 * t + b) + 0.03 * Math.sin(5 * t + c));
    if (i === 0) p.moveTo(k * Math.cos(t), k * Math.sin(t));
    else p.lineTo(k * Math.cos(t), k * Math.sin(t));
  }
  p.closePath();
  return p;
}

export function composeBenthos(
  stamps: readonly BenthicStamp[],
  cell: number,
  options?: ComposeBenthosOptions,
): ComposedBenthos {
  const width = options?.width ?? Math.max(stage.sw, stage.w);
  const height = options?.height ?? Math.max(stage.sh, stage.h);
  const field = createBenthosLayoutField(width, height, options, 'scattered');
  const occupied: MutableSpot[] = [];
  let nextClusterId = 1;

  const defaultSpacing = field.profile === 'scattered' ? 1.1 : 1.08 - 0.36 * field.cohesion;

  const canPlace = (
    x: number,
    y: number,
    r: number,
    spacing: number,
    overlapKinds?: readonly string[],
    parent?: MutableSpot,
  ): boolean => {
    for (const o of occupied) {
      const dist = Math.hypot(o.x - x, o.y - y);
      let mult = spacing;
      if (o === parent) {
        mult = Math.min(spacing, Math.max(0.54, spacing * 0.72));
      } else if (overlapKinds && o.kind && overlapKinds.includes(o.kind)) {
        mult = spacing * 0.68;
      }
      if (dist < mult * (o.r + r)) return false;
    }
    return true;
  };

  const registerSpot = (
    x: number,
    y: number,
    r: number,
    sample: BenthosFieldSample,
    meta: { kind?: string; hue?: number; clusterId?: number },
  ): MutableSpot => {
    let clusterId = meta.clusterId;
    if (clusterId == null) {
      // Join an existing cluster if placed immediately adjacent to one.
      for (const o of occupied) {
        if (o.clusterId != null && Math.hypot(o.x - x, o.y - y) < 1.35 * (o.r + r)) {
          clusterId = o.clusterId;
          break;
        }
      }
      if (clusterId == null) clusterId = nextClusterId++;
    }
    const spot: MutableSpot = {
      x,
      y,
      r,
      kind: meta.kind,
      hue: meta.hue,
      clusterId,
      depth: sample.depth,
      ridge: sample.ridge,
    };
    occupied.push(spot);
    return spot;
  };

  const placeOnField = (
    r: number,
    opts: FieldPlaceOptions = {},
  ): (BenthosSpot & { readonly sample: BenthosFieldSample }) | null => {
    const spacing = opts.spacing ?? defaultSpacing;
    const minSuit = field.profile === 'scattered' ? 0 : (opts.minSuitability ?? 0.22);
    const ridgeBias = opts.ridgeBias ?? 0;
    const attempts = opts.attempts ?? 48;
    const bleed = field.profile === 'scattered' ? 0 : 0.14 * r;

    let best: { x: number; y: number; sample: BenthosFieldSample; score: number } | null = null;
    let validCount = 0;

    for (let k = 0; k < attempts; k++) {
      const x = rand(-bleed, width + bleed);
      const y = rand(-bleed, height + bleed);
      const sample = field.sample(x, y);
      if (sample.suitability < minSuit) continue;
      const dAff = depthAffinity(sample.depth, opts.depthRange);
      if (dAff < 0.08 && k < attempts - 8) continue;
      if (!canPlace(x, y, r, spacing, opts.overlapKinds)) continue;

      const score = (0.15 + sample.suitability) * dAff * (1 + ridgeBias * sample.ridge) * rand(0.76, 1.24);
      if (!best || score > best.score) {
        best = { x, y, sample, score };
      }
      validCount++;
      if (validCount >= 5) break;
    }

    if (!best) return null;
    const spot = registerSpot(best.x, best.y, r, best.sample, { kind: opts.kind, hue: opts.hue });
    return Object.assign(spot, { sample: best.sample });
  };

  const budNear = (r: number, opts: BudPlaceOptions = {}): BenthosBudResult | null => {
    const candidates = occupied.filter((o) => {
      if (opts.parentKinds && (!o.kind || !opts.parentKinds.includes(o.kind))) return false;
      if (opts.minParentRadius != null && o.r < opts.minParentRadius) return false;
      return true;
    });
    if (candidates.length === 0) return null;

    // Count local crowding per parent so growth spreads naturally along ridges instead of piling onto one head.
    const weights = candidates.map((p) => {
      let neighbors = 0;
      for (const o of occupied) {
        if (o !== p && Math.hypot(o.x - p.x, o.y - p.y) < 1.55 * (p.r + o.r)) neighbors++;
      }
      return 1 / (1 + 0.55 * neighbors);
    });
    const totalW = weights.reduce((a, b) => a + b, 0) || 1;
    const pickParent = (): MutableSpot => {
      let roll = Math.random() * totalW;
      for (let i = 0; i < candidates.length; i++) {
        roll -= weights[i];
        if (roll <= 0) return candidates[i];
      }
      return candidates[candidates.length - 1];
    };

    const [dMin, dMax] = opts.distRange ?? [0.68, 1.02];
    const spacing = opts.spacing ?? Math.max(0.68, defaultSpacing * 0.92);
    const minSuit = field.profile === 'scattered' ? 0 : (opts.minSuitability ?? 0.06);
    const bias = opts.bias ?? 'any';
    const attempts = opts.attempts ?? 36;
    const bleed = 0.2 * r;

    let best: { x: number; y: number; parent: MutableSpot; sample: BenthosFieldSample; score: number } | null = null;
    let validCount = 0;

    for (let k = 0; k < attempts; k++) {
      const parent = pickParent();
      const pSample = field.sample(parent.x, parent.y);
      const gradAngle = Math.atan2(pSample.grad[1], pSample.grad[0]);

      let ang: number;
      if (bias === 'contour') {
        const side = Math.random() < 0.5 ? Math.PI * 0.5 : -Math.PI * 0.5;
        ang = gradAngle + side + rand(-0.68, 0.68);
      } else if (bias === 'downslope') {
        ang = gradAngle + rand(-0.95, 0.95);
      } else {
        ang = rand(0, TAU);
      }

      const dist = rand(dMin, dMax) * (parent.r + r);
      const x = parent.x + Math.cos(ang) * dist;
      const y = parent.y + Math.sin(ang) * dist;
      if (x < -bleed || x > width + bleed || y < -bleed || y > height + bleed) continue;

      const sample = field.sample(x, y);
      if (sample.suitability < minSuit) continue;
      const dAff = depthAffinity(sample.depth, opts.depthRange);
      if (!canPlace(x, y, r, spacing, opts.overlapKinds, parent)) continue;

      const score = (0.12 + sample.suitability) * dAff * rand(0.8, 1.2);
      if (!best || score > best.score) {
        best = { x, y, parent, sample, score };
      }
      validCount++;
      if (validCount >= 4) break;
    }

    if (!best) return null;
    const spot = registerSpot(best.x, best.y, r, best.sample, {
      kind: opts.kind,
      hue: opts.hue ?? best.parent.hue,
      clusterId: best.parent.clusterId,
    });
    return { spot, parent: best.parent, sample: best.sample };
  };

  const tryPlace = (r: number, spacing = 1.1, attempts = 50): BenthosSpot | null => {
    if (field.profile !== 'scattered') {
      const res = placeOnField(r, { spacing, minSuitability: 0.18, attempts });
      if (res) return res;
    }
    for (let k = 0; k < attempts; k++) {
      const x = rand(0, width);
      const y = rand(0, height);
      if (canPlace(x, y, r, spacing)) {
        return registerSpot(x, y, r, field.sample(x, y), {});
      }
    }
    return null;
  };

  const place = (r: number, spacing = 1.1, attempts = 50): BenthosSpot => {
    const clear = tryPlace(r, spacing, attempts);
    if (clear) return clear;
    const x = rand(0, width);
    const y = rand(0, height);
    return registerSpot(x, y, r, field.sample(x, y), {});
  };

  const annotateSpot = (spot: BenthosSpot, meta: { hue?: number; kind?: string }) => {
    const target = spot as MutableSpot;
    if (meta.hue !== undefined) target.hue = meta.hue;
    if (meta.kind !== undefined) target.kind = meta.kind;
  };

  const placeCtx: BenthosPlaceContext = {
    width,
    height,
    cell,
    profile: field.profile,
    density: field.density,
    cohesion: field.cohesion,
    dir: field.dir,
    perp: field.perp,
    occupied,
    sample: field.sample,
    placeOnField,
    budNear,
    tryPlace,
    place,
    annotateSpot,
  };

  const features: BenthicFeature[] = [];
  for (const stamp of stamps) {
    features.push(...stamp.place(placeCtx));
  }

  // Collect global height-sorted draw layers so overlapping colonies physically interlock plate-by-plate.
  const sortedLayers: BenthicLayer[] = [];
  for (const f of features) {
    if (f.layers && f.layers.length > 0) {
      for (const layer of f.layers) sortedLayers.push(layer);
    } else {
      sortedLayers.push({
        lift: f.maxLift,
        drawAlbedo: (c, h) => f.drawAlbedo(c, h),
        drawHeight: (c, h, max) => f.drawHeight(c, h, max),
      });
    }
  }
  sortedLayers.sort((a, b) => a.lift - b.lift);

  // Subtle seamless reef-base skirt filling crevices beneath fused coral or rocky reef clusters
  // (skipped for isolated heads so standalone outcrops/corals sit crisply on open sand).
  const basePads: { x: number; y: number; path: Path2D }[] = [];
  let isRockyBase = false;
  if (field.reefBase) {
    const coralCount = features.filter((f) => f.habitat?.kind === 'shelter').length;
    const rockCount = features.filter((f) => f.habitat?.kind === 'outcrop').length;
    isRockyBase = rockCount > coralCount;
    const candidates = features.filter((f) => (f.habitat?.kind === 'shelter' || f.habitat?.kind === 'outcrop') && f.r >= 26);
    for (const f of candidates) {
      if (field.sample(f.x, f.y).suitability < 0.22) continue;
      const hasNeighbor = candidates.some(
        (other) => other !== f && Math.hypot(other.x - f.x, other.y - f.y) < 1.28 * (f.r + other.r),
      );
      if (!hasNeighbor) continue;
      basePads.push({ x: f.x, y: f.y, path: makeBasePadPath(f.r * (isRockyBase ? 1.06 : 1.03)) });
    }
  }

  return {
    profile: field.profile,
    density: field.density,
    cohesion: field.cohesion,
    features,
    maxLift: BENTHOS_MAX_LIFT,
    renderAlbedo(w: number, h: number): HTMLCanvasElement {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;

      // Unified flat-vector limestone shelf skirt (drawn on offscreen silhouette so overlaps have zero seams).
      if (basePads.length > 0) {
        const mask = document.createElement('canvas');
        mask.width = w;
        mask.height = h;
        const mctx = mask.getContext('2d')!;
        mctx.fillStyle = '#000';
        for (const pad of basePads) {
          mctx.setTransform(1, 0, 0, 1, pad.x, h - pad.y);
          mctx.fill(pad.path);
        }
        ctx.save();
        ctx.globalAlpha = isRockyBase ? 0.13 : 0.1;
        ctx.drawImage(mask, 2.5, 3.5);
        mctx.setTransform(1, 0, 0, 1, 0, 0);
        mctx.globalCompositeOperation = 'source-in';
        mctx.fillStyle = isRockyBase ? '#5a6b6c' : '#a4aa94';
        mctx.fillRect(0, 0, w, h);
        ctx.globalAlpha = isRockyBase ? 0.28 : 0.22;
        ctx.drawImage(mask, 0, 0);
        ctx.restore();
      }

      for (const layer of sortedLayers) {
        ctx.save();
        layer.drawAlbedo(ctx, h);
        ctx.restore();
      }
      return canvas;
    },
    renderHeight(w: number, h: number): HTMLCanvasElement {
      const raw = document.createElement('canvas');
      raw.width = w;
      raw.height = h;
      const rctx = raw.getContext('2d')!;
      rctx.fillStyle = '#000';
      rctx.fillRect(0, 0, w, h);

      if (basePads.length > 0) {
        const v = Math.round((255 * 3.5) / BENTHOS_MAX_LIFT);
        rctx.fillStyle = `rgb(${v},${v},${v})`;
        for (const pad of basePads) {
          rctx.setTransform(1, 0, 0, 1, pad.x, h - pad.y);
          rctx.fill(pad.path);
        }
        rctx.setTransform(1, 0, 0, 1, 0, 0);
      }

      for (const layer of sortedLayers) {
        rctx.save();
        layer.drawHeight(rctx, h, BENTHOS_MAX_LIFT);
        rctx.restore();
      }

      // Soften coral step transitions slightly (1.5px) for smooth WebGL caustic normals (R channel),
      // then pack dynamic 2D seafloor bathymetry into G (0=shallow..255=deep) and flag into B (255/0).
      const out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      const octx = out.getContext('2d')!;
      octx.fillStyle = '#000';
      octx.fillRect(0, 0, w, h);
      if ('filter' in octx) octx.filter = 'blur(1.5px)';
      octx.drawImage(raw, 0, 0);
      if ('filter' in octx) octx.filter = 'none';

      const img = octx.getImageData(0, 0, w, h);
      const data = img.data;
      if (field.hasDynamicDepth) {
        // Sample macro bathymetry on a 1/4-res grid (~80k evals on 1440x900) and bilinearly fill G/B.
        const step = 4;
        const gw = Math.ceil(w / step) + 1;
        const gh = Math.ceil(h / step) + 1;
        const grid = new Float32Array(gw * gh);
        for (let gy = 0; gy < gh; gy++) {
          const py = Math.min(h - 1, gy * step);
          const yFloor = h - 1 - py;
          for (let gx = 0; gx < gw; gx++) {
            const px = Math.min(w - 1, gx * step);
            grid[gy * gw + gx] = field.bedDepth(px, yFloor);
          }
        }
        for (let py = 0; py < h; py++) {
          const fy = py / step;
          const gy = Math.min(gh - 2, Math.floor(fy));
          const ty = fy - gy;
          const row0 = gy * gw;
          const row1 = (gy + 1) * gw;
          const rowOff = py * w;
          for (let px = 0; px < w; px++) {
            const fx = px / step;
            const gx = Math.min(gw - 2, Math.floor(fx));
            const tx = fx - gx;
            const d0 = grid[row0 + gx] * (1 - tx) + grid[row0 + gx + 1] * tx;
            const d1 = grid[row1 + gx] * (1 - tx) + grid[row1 + gx + 1] * tx;
            const d = d0 * (1 - ty) + d1 * ty;
            const off = (rowOff + px) * 4;
            data[off + 1] = Math.round(d * 255);
            data[off + 2] = 255;
            data[off + 3] = 255;
          }
        }
      } else {
        for (let i = 0; i < data.length; i += 4) {
          data[i + 1] = 0;
          data[i + 2] = 0;
          data[i + 3] = 255;
        }
      }
      octx.putImageData(img, 0, 0);
      return out;
    },
    getHabitats(stageH: number): Habitat[] {
      const out: Habitat[] = [];
      for (const f of features) {
        if (!f.habitat) continue;
        out.push({
          kind: f.habitat.kind,
          x: f.x,
          y: stageH - f.y,
          r: f.r * (f.habitat.radiusScale ?? 1),
          tags: f.habitat.tags,
        });
      }
      return out;
    },
  };
}

/**
 * Builds a surf.ts Bed bathymetry callback from any baked benthic heightmap so waves refract
 * and spill naturally over shelf coral, brain coral, staghorn thickets, and rocky outcrops.
 */
export function benthosBed(
  heights: Uint8ClampedArray,
  w: number,
  h: number,
  opts: { reliefScaleM?: number; shallowM?: number; deepM?: number } = {},
): Bed {
  const reliefScale = opts.reliefScaleM ?? 0.21;
  const shallow = opts.shallowM ?? 0.8;
  const deep = opts.deepM ?? 16;
  const win = stage.h;
  const px = win / worldH();
  return (f, u, v) => {
    const r = f.shore - v;
    if (r <= 0) return [r * 0.08, 0, r];
    let d = shallow + deep * Math.pow(r / f.sea, 1.5);
    const x = Math.round((f.cx + u * f.t[0] + v * f.n[0]) * px);
    const y = Math.round(h - win + (f.cy + u * f.t[1] + v * f.n[1]) * px);
    let lift = 0;
    if (x >= 0 && x < w && y >= 0 && y < h) {
      const off = (y * w + x) * 4;
      lift = (heights[off] / 255) * BENTHOS_MAX_LIFT;
      // When dynamic seafloor bathymetry is packed in G (B > 127), blend smoothly near viewport edges
      // so offshore waves approach cleanly while refracting over drop-offs, channels, and atoll rims.
      if (heights[off + 2] > 127) {
        const bedNorm = heights[off + 1] / 255;
        d = shallow + deep * Math.pow(bedNorm, 1.45);
      }
    }
    if (lift > 0) d = Math.max(d - reliefScale * lift, Math.min(d, 0.3));
    return [d, lift > 0 ? 1 : 0, r];
  };
}
