// Benthic composer: coordinates non-overlapping placement across multiple BenthicStamps, bakes
// shared albedo + heightmap canvases for WebGL floor shading & caustic draping, and exposes
// Stage-Space habitats and surf bathymetry.
import type { Habitat } from '../engine/world.ts';
import { stage } from '../water/stage.ts';
import { worldH, type Bed } from '../water/surf.ts';
import { BENTHOS_MAX_LIFT, type BenthicFeature, type BenthicStamp, type BenthosPlaceContext, type BenthosSpot } from './types.ts';

const rand = (a: number, b: number) => a + (b - a) * Math.random();

export interface ComposedBenthos {
  readonly features: readonly BenthicFeature[];
  readonly maxLift: number;
  renderAlbedo(w: number, h: number): HTMLCanvasElement;
  renderHeight(w: number, h: number): HTMLCanvasElement;
  /** Converts placed feature habitats to Stage Space (y down from top of viewport). */
  getHabitats(stageH: number): Habitat[];
}

export function composeBenthos(
  stamps: readonly BenthicStamp[],
  cell: number,
  bounds?: { width: number; height: number },
): ComposedBenthos {
  const width = bounds?.width ?? Math.max(stage.sw, stage.w);
  const height = bounds?.height ?? Math.max(stage.sh, stage.h);
  const occupied: BenthosSpot[] = [];

  const tryPlace = (r: number, spacing = 1.1, attempts = 50): BenthosSpot | null => {
    for (let k = 0; k < attempts; k++) {
      const x = rand(0, width);
      const y = rand(0, height);
      if (occupied.every((o) => Math.hypot(o.x - x, o.y - y) >= spacing * (o.r + r))) {
        const spot: BenthosSpot = { x, y, r };
        occupied.push(spot);
        return spot;
      }
    }
    return null;
  };

  const place = (r: number, spacing = 1.1, attempts = 50): BenthosSpot => {
    const clear = tryPlace(r, spacing, attempts);
    if (clear) return clear;
    const spot: BenthosSpot = { x: rand(0, width), y: rand(0, height), r };
    occupied.push(spot);
    return spot;
  };

  const placeCtx: BenthosPlaceContext = { width, height, cell, occupied, tryPlace, place };
  const features: BenthicFeature[] = [];
  for (const stamp of stamps) {
    features.push(...stamp.place(placeCtx));
  }

  return {
    features,
    maxLift: BENTHOS_MAX_LIFT,
    renderAlbedo(w: number, h: number): HTMLCanvasElement {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      for (const f of features) {
        ctx.save();
        f.drawAlbedo(ctx, h);
        ctx.restore();
      }
      return canvas;
    },
    renderHeight(w: number, h: number): HTMLCanvasElement {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      for (const f of features) {
        ctx.save();
        f.drawHeight(ctx, h, BENTHOS_MAX_LIFT);
        ctx.restore();
      }
      return canvas;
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
  const reliefScale = opts.reliefScaleM ?? 0.18;
  const shallow = opts.shallowM ?? 0.4;
  const deep = opts.deepM ?? 16;
  const win = stage.h;
  const px = win / worldH();
  return (f, u, v) => {
    const r = f.shore - v;
    if (r <= 0) return [r * 0.08, 0, r];
    let d = shallow + deep * Math.pow(r / f.sea, 1.5);
    const x = Math.round((f.cx + u * f.t[0] + v * f.n[0]) * px);
    const y = Math.round(h - win + (f.cy + u * f.t[1] + v * f.n[1]) * px);
    const lift = x >= 0 && x < w && y >= 0 && y < h ? (heights[(y * w + x) * 4] / 255) * BENTHOS_MAX_LIFT : 0;
    if (lift > 0) d = Math.max(d - reliefScale * lift, Math.min(d, 0.3));
    return [d, lift > 0 ? 1 : 0, r];
  };
}
