// Seafloor geomorphology & layout fields for composable benthos:
// compiles a named macro reef profile (shelf drop-off, spur-and-groove, channel ridges,
// patch bommies, atoll arc, or scattered) aligned with the biome's shallow->deep vector `dir`
// into a continuous suitability, depth, ridge, slope-gradient, and guild-coherence field.
import {
  REEF_PROFILES,
  type BenthosFieldSample,
  type BenthosLayoutOptions,
  type BenthosProfile,
  type ResolvedBenthosProfile,
} from './types.ts';

const TAU = Math.PI * 2;
const rand = (a: number, b: number) => a + (b - a) * Math.random();
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0 || 1e-6));
  return t * t * (3 - 2 * t);
}

// Fast seeded 2D value noise + FBM (zero dependencies, smooth C1 quintic interpolation).
function hash2(ix: number, iy: number, seed: number): number {
  const s = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

function noise2(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Signed 2-octave FBM in [-1, 1]. */
function fbm2(x: number, y: number, seed: number): number {
  const n1 = noise2(x, y, seed) * 2 - 1;
  const n2 = noise2(x * 2.03 + 17.3, y * 2.03 - 9.1, seed + 13.7) * 2 - 1;
  return 0.68 * n1 + 0.32 * n2;
}

export function resolveBenthosProfile(
  profile?: BenthosProfile | readonly ResolvedBenthosProfile[],
  defaultProfile: ResolvedBenthosProfile = 'scattered',
): ResolvedBenthosProfile {
  if (!profile) return defaultProfile;
  if (Array.isArray(profile)) {
    if (profile.length === 0) return defaultProfile;
    return profile[Math.floor(Math.random() * profile.length)];
  }
  if (profile === 'auto') {
    return REEF_PROFILES[Math.floor(Math.random() * REEF_PROFILES.length)];
  }
  return profile as ResolvedBenthosProfile;
}

export interface BenthosLayoutField {
  readonly profile: ResolvedBenthosProfile;
  readonly dir: readonly [number, number];
  readonly perp: readonly [number, number];
  readonly density: number;
  readonly cohesion: number;
  readonly reefBase: boolean;
  /** Whether this layout provides a non-planar 2D seafloor bathymetry map (drop-offs, channels, lagoons, shoals). */
  readonly hasDynamicDepth: boolean;
  /** Evaluates the dynamic 2D seafloor depth in [0, 1] (0 = shallow sunlit, 1 = deep abyssal) at floor CSS px (x, y). */
  bedDepth(x: number, y: number): number;
  sample(x: number, y: number): BenthosFieldSample;
}

interface Bommie {
  readonly x: number;
  readonly y: number;
  readonly ra: number;
  readonly rb: number;
  readonly cos: number;
  readonly sin: number;
  readonly warpSeed: number;
}

export function createBenthosLayoutField(
  width: number,
  height: number,
  opts: BenthosLayoutOptions = {},
  defaultProfile: ResolvedBenthosProfile = 'scattered',
): BenthosLayoutField {
  const profile = resolveBenthosProfile(opts.profile, defaultProfile);
  const density = clamp(opts.density ?? 1, 0.2, 2.5);
  const cohesion = clamp(opts.cohesion ?? (profile === 'scattered' ? 0 : 0.65), 0, 1);
  const reefBase = opts.reefBase ?? (profile !== 'scattered' && cohesion >= 0.25);

  const rawDir = opts.dir ?? [Math.cos(rand(0, TAU)), Math.sin(rand(0, TAU))];
  const dLen = Math.hypot(rawDir[0], rawDir[1]) || 1;
  const dx = rawDir[0] / dLen;
  const dy = rawDir[1] / dLen;
  const dir: readonly [number, number] = [dx, dy];
  const perp: readonly [number, number] = [-dy, dx];

  const seed = rand(1, 900);
  const guildSeed = seed + 311.4;
  const minSpan = Math.min(width, height) || 1;
  const depthDenom = Math.abs(dx) * width + Math.abs(dy) * height || 1;
  // Density shifts formation envelopes gently without erasing open sand channels.
  const densShift = clamp((density - 1) * 0.14, -0.1, 0.14);

  const depthAt = (x: number, y: number): number =>
    clamp01(0.5 - ((x - 0.5 * width) * dx + (y - 0.5 * height) * dy) / depthDenom);

  // Isotropic coordinates rotated into (along-shore u, shallow->deep v) scaled by minSpan.
  const toUV = (x: number, y: number): [number, number] => {
    const rx = (x - 0.5 * width) / minSpan;
    const ry = (y - 0.5 * height) / minSpan;
    return [rx * perp[0] + ry * perp[1], -(rx * dx + ry * dy)];
  };

  // Profile-specific randomized parameters (fixed per layout instance).
  const shelfEdge = rand(0.49, 0.61) + densShift * 0.45;
  const shelfFreq = rand(1.15, 1.75);
  // Steepness of the shelf drop-off wall: ~55% dramatic cliff wall, ~45% broader terraced fore-reef slope.
  const dropoffSteep = Math.random() < 0.58 ? rand(0.11, 0.17) : rand(0.22, 0.32);

  const crestDepth = rand(0.18, 0.28);
  const spurCount = Math.max(3, Math.round(((width + height) / 720) * rand(0.95, 1.3)));
  const spurPhase = rand(0, TAU);
  const spurReach = clamp(rand(0.76, 0.88) + densShift * 0.4, 0.66, 0.94);

  const chTilt = rand(-0.34, 0.34);
  const chOffset = rand(-0.14, 0.14);
  const chWaveFreq = rand(2.2, 3.6);
  const chWaveAmp = rand(0.12, 0.22);
  const chPhase = rand(0, TAU);
  const chHalf = clamp(rand(0.17, 0.24) - densShift * 0.22, 0.13, 0.28);
  // Channel bathymetry: deep canyon pass vs gentler sandy pass.
  const chDeepBoost = rand(0.32, 0.52);

  // Patch-bommies basin style: either a cross-lagoon slope or an organic deep-water basin with shoals.
  const bommieBasinMode = Math.random() < 0.5 ? 'basin' : 'slope';

  // Bommie seeds for 'patch-bommies' (and inner lagoon bommies for 'atoll-arc').
  const bommies: Bommie[] = [];
  if (profile === 'patch-bommies') {
    const target = Math.min(5, Math.max(3, Math.round((width * height) / 360000 + rand(0.4, 1.4))));
    const minSep = minSpan * 0.33;
    for (let i = 0; i < target; i++) {
      let bx = rand(width * 0.12, width * 0.88);
      let by = rand(height * 0.12, height * 0.88);
      let bestScore = -1;
      for (let k = 0; k < 36; k++) {
        const cx = rand(width * 0.1, width * 0.9);
        const cy = rand(height * 0.1, height * 0.9);
        const d = depthAt(cx, cy);
        const minDist = bommies.reduce((m, b) => Math.min(m, Math.hypot(b.x - cx, b.y - cy)), Infinity);
        if (minDist < minSep && k < 28) continue;
        // Favor shallow-to-mid depths slightly so bommies look natural in the depth gradient.
        const depthPref = 1 - Math.abs(d - 0.44) * 0.85;
        const score = Math.min(minDist / minSep, 1.6) * depthPref;
        if (score > bestScore) {
          bestScore = score;
          bx = cx;
          by = cy;
        }
      }
      const ra = minSpan * rand(0.17, 0.26) * (1 + densShift * 0.7);
      const rb = ra * rand(0.58, 0.88);
      const ang = Math.atan2(perp[1], perp[0]) + rand(-0.7, 0.7);
      bommies.push({ x: bx, y: by, ra, rb, cos: Math.cos(ang), sin: Math.sin(ang), warpSeed: seed + i * 41.3 });
    }
  }

  // Atoll crescent parameters.
  const arcSign = Math.random() < 0.5 ? -1 : 1; // concave opening toward shallow or deep
  const arcCenterU = rand(-0.18, 0.18);
  const arcCenterV = arcSign * rand(0.50, 0.66);
  const arcRadius = rand(0.56, 0.70);
  const arcHalfWidth = clamp(rand(0.145, 0.195) + densShift * 0.25, 0.11, 0.24);
  const arcGapAngle = Math.atan2(-arcCenterV, -arcCenterU) + rand(-0.9, 0.9);
  const arcHasGap = Math.random() < 0.65;
  if (profile === 'atoll-arc') {
    // 1-2 small lagoon patch bommies tucked inside the concave side of the arc.
    const innerCount = Math.random() < 0.55 ? 2 : 1;
    for (let i = 0; i < innerCount; i++) {
      const a = Math.atan2(-arcCenterV, -arcCenterU) + rand(-0.75, 0.75);
      const dist = arcRadius * rand(0.18, 0.48);
      const iu = arcCenterU + Math.cos(a) * dist;
      const iv = arcCenterV + Math.sin(a) * dist;
      const rx = iu * perp[0] - iv * dx;
      const ry = iu * perp[1] - iv * dy;
      const bx = width * 0.5 + rx * minSpan;
      const by = height * 0.5 + ry * minSpan;
      if (bx > width * 0.08 && bx < width * 0.92 && by > height * 0.08 && by < height * 0.92) {
        const ra = minSpan * rand(0.10, 0.15);
        const rb = ra * rand(0.65, 0.92);
        const ang = rand(0, TAU);
        bommies.push({ x: bx, y: by, ra, rb, cos: Math.cos(ang), sin: Math.sin(ang), warpSeed: seed + 200 + i * 37.1 });
      }
    }
  }

  const evalBommies = (x: number, y: number): [number, number, number] => {
    let bestSuit = 0;
    let bestRidge = 0;
    let bestShoal = 0;
    for (const b of bommies) {
      const lx = x - b.x;
      const ly = y - b.y;
      const ex = (lx * b.cos + ly * b.sin) / b.ra;
      const ey = (-lx * b.sin + ly * b.cos) / b.rb;
      const dist = Math.hypot(ex, ey);
      const warp = 0.28 * fbm2(ex * 1.45, ey * 1.45, b.warpSeed);
      const wd = dist + warp;
      const suit = 1 - smoothstep(0.45, 1.05, wd);
      const ridge = 1 - smoothstep(0.0, 0.78, wd);
      const shoal = 1 - smoothstep(0.25, 1.65, wd);
      if (suit > bestSuit) bestSuit = suit;
      if (ridge > bestRidge) bestRidge = ridge;
      if (shoal > bestShoal) bestShoal = shoal;
    }
    return [bestSuit, bestRidge, bestShoal];
  };

  // Raw [suitability, ridge, bedDepth] evaluator (reused for finite-difference gradient and bathymetry baking).
  const evalScalar = (x: number, y: number): [number, number, number] => {
    const depth = depthAt(x, y);
    if (profile === 'scattered') {
      return [1, 0.5, depth];
    }

    const [u, v] = toUV(x, y);
    const undul = 0.06 * fbm2(u * 1.9 + 3.1, v * 1.9 - 2.4, seed + 149);

    if (profile === 'shelf-dropoff') {
      const edge = shelfEdge + 0.15 * fbm2(u * shelfFreq, 0.4, seed) + 0.055 * fbm2(u * shelfFreq * 2.4, 2.1, seed + 29);
      const inside = edge - depth; // > 0 on shallow reef plateau, < 0 in deep water
      const wall = smoothstep(-0.12, 0.06, inside);
      const pockets = smoothstep(-0.55, 0.22, fbm2(u * 2.5, v * 2.5, seed + 71) + densShift * 1.4);
      const shallowFlat = wall * (0.38 + 0.62 * pockets);
      const crest = Math.exp(-Math.pow((inside - 0.11) / 0.13, 2));
      const suit = clamp01(Math.max(shallowFlat, crest * 0.95));
      const ridge = clamp01(crest * 0.85 + wall * 0.25 * pockets);

      // Dramatic bathymetric drop-off wall: bright shallow turquoise plateau plunging steeply into deep sapphire.
      const drop = smoothstep(0.06, -dropoffSteep, inside);
      const flatDepth = clamp01(0.05 + 0.24 * (depth / Math.max(0.25, edge)) + 0.09 * (1 - pockets));
      const abyssDepth = clamp01(0.76 + 0.24 * smoothstep(-dropoffSteep, -0.55, inside) + undul);
      const bedDepth = clamp01(flatDepth + (abyssDepth - flatDepth) * drop);
      return [suit, ridge, bedDepth];
    }

    if (profile === 'spur-and-groove') {
      // Strong organic domain warp + uneven spur reach so spurs meander naturally instead of forming straight stripes.
      const uW = u + 0.2 * fbm2(u * 1.5, v * 1.5, seed) + 0.07 * fbm2(u * 3.1, v * 3.1, seed + 17);
      const phase = uW * spurCount * Math.PI + spurPhase;
      const wave = Math.cos(phase);
      const spur = smoothstep(-0.18 - densShift * 0.7, 0.52, wave);
      const spurSpine = smoothstep(0.15, 0.92, wave);
      const backCrest = smoothstep(0.02, 0.14, depth) * (1 - smoothstep(crestDepth, crestDepth + 0.19, depth));
      const seawardReach = spurReach + 0.14 * fbm2(uW * 1.9, 0.8, seed + 53);
      const taper = smoothstep(0.02, 0.11, depth) * (1 - smoothstep(crestDepth + 0.24, seawardReach, depth));
      const suit = clamp01(Math.max(backCrest * (0.48 + 0.52 * spur), spur * taper));
      const ridge = clamp01(Math.max(backCrest * 0.85, spurSpine * taper));

      // Gentle, natural sloping reef shelf with soft turquoise shoaling along warped spurs (never hard zebra bands).
      const baseSlope = smoothstep(0.0, 0.92, depth) * 0.76;
      const outerDrop = 0.24 * smoothstep(seawardReach - 0.18, seawardReach + 0.14, depth);
      const softSpur = 0.5 + 0.5 * wave;
      const softTaper = smoothstep(0.04, 0.2, depth) * (1 - smoothstep(crestDepth + 0.12, seawardReach - 0.04, depth));
      const grooveMod = (0.045 - 0.12 * softSpur) * softTaper;
      const bedDepth = clamp01(0.06 + baseSlope + outerDrop + grooveMod - 0.1 * backCrest + undul);
      return [suit, ridge, bedDepth];
    }

    if (profile === 'channel-ridges') {
      const cu = u * Math.cos(chTilt) - v * Math.sin(chTilt);
      const cv = u * Math.sin(chTilt) + v * Math.cos(chTilt);
      const chCenter = chOffset + chWaveAmp * Math.sin(cv * chWaveFreq + chPhase) + 0.09 * fbm2(cv * 2.2, 0.7, seed);
      const dist = Math.abs(cu - chCenter);
      const localHalf = chHalf * (0.85 + 0.3 * noise2(cv * 2.4, 3.1, seed + 19));
      const bank = smoothstep(localHalf, localHalf + 0.2, dist);
      const tex = 0.55 + 0.45 * smoothstep(-0.5, 0.35, fbm2(u * 2.1, v * 2.1, seed + 83) + densShift);
      const deepFade = 1 - 0.35 * smoothstep(0.76, 1.0, depth);
      const shoulder = Math.exp(-Math.pow((dist - (localHalf + 0.19)) / 0.15, 2));
      const suit = clamp01(bank * tex * deepFade);
      const ridge = clamp01(bank * (0.35 + 0.65 * shoulder) * deepFade);

      // Shallow sunlit turquoise flanking banks dipping steeply into a deep cobalt winding sand channel.
      const inChannel = 1 - smoothstep(localHalf * 0.55, localHalf + 0.18, dist);
      const bankDepth = 0.08 + 0.34 * depth + 0.08 * (1 - tex);
      const bedDepth = clamp01(bankDepth + chDeepBoost * inChannel + 0.16 * smoothstep(0.72, 1.0, depth) + undul);
      return [suit, ridge, bedDepth];
    }

    if (profile === 'patch-bommies') {
      const [bSuit, bRidge, bShoal] = evalBommies(x, y);
      // Either a deep undulating basin with turquoise shoals rising around each bommie, or an organic sloped lagoon.
      let baseFloor: number;
      if (bommieBasinMode === 'basin') {
        const bowl = 0.48 + 0.36 * smoothstep(-0.35, 0.45, fbm2(u * 1.45, v * 1.45, seed + 173));
        baseFloor = bowl + 0.18 * depth;
      } else {
        baseFloor = 0.14 + 0.78 * smoothstep(0.05, 0.92, depth) + 0.14 * fbm2(u * 1.7, v * 1.7, seed + 173);
      }
      const bedDepth = clamp01(baseFloor - 0.44 * bShoal + undul * 0.7);
      return [bSuit, bRidge, bedDepth];
    }

    // 'atoll-arc': shallow aquamarine lagoon inside, reef crest along arc, steep sapphire ocean drop-off outside.
    const du = u - arcCenterU;
    const dv = v - arcCenterV;
    const dist = Math.hypot(du, dv);
    const ang = Math.atan2(dv, du);
    const rWarp = 0.095 * fbm2(u * 2.1, v * 2.1, seed);
    const warpedDist = dist + rWarp;
    const bandDist = Math.abs(warpedDist - arcRadius);
    const localW = arcHalfWidth * (0.8 + 0.4 * noise2(Math.cos(ang) * 1.8, Math.sin(ang) * 1.8, seed + 41));
    let arcSuit = 1 - smoothstep(localW * 0.45, localW * 1.35, bandDist);
    const arcRidge = 1 - smoothstep(0, localW * 0.95, bandDist);
    let passCut = 0;
    if (arcHasGap) {
      let da = Math.abs(ang - arcGapAngle) % TAU;
      if (da > Math.PI) da = TAU - da;
      const gapMask = smoothstep(0.16, 0.36, da);
      arcSuit *= 0.12 + 0.88 * gapMask;
      passCut = 1 - gapMask;
    }
    const [bSuit, bRidge, bShoal] = evalBommies(x, y);

    // Inner lagoon (~0.10-0.34 turquoise) -> shallow rim (~0.06-0.16) -> steep outer ocean drop-off (~0.76-1.0).
    const outside = smoothstep(arcRadius - localW * 0.35, arcRadius + localW * 1.35, warpedDist);
    const lagoonDepth = 0.14 + 0.22 * (1 - smoothstep(0.0, arcRadius * 0.75, warpedDist)) - 0.14 * bShoal;
    const outerDepth = 0.78 + 0.22 * smoothstep(arcRadius + localW * 0.8, arcRadius + localW * 3.0, warpedDist);
    let bedDepth = lagoonDepth + (outerDepth - lagoonDepth) * outside;
    bedDepth -= 0.14 * arcSuit * (1 - passCut);
    bedDepth += 0.24 * passCut * (1 - smoothstep(0.0, localW * 1.6, bandDist));
    bedDepth = clamp01(bedDepth + undul);

    return [clamp01(Math.max(arcSuit, bSuit)), clamp01(Math.max(arcRidge * arcSuit, bRidge)), bedDepth];
  };

  const bedDepth = (x: number, y: number): number => evalScalar(x, y)[2];

  const sample = (x: number, y: number): BenthosFieldSample => {
    const depth = depthAt(x, y);
    const [suitability, ridge, bDepth] = evalScalar(x, y);
    const [u, v] = toUV(x, y);
    const rawGuild = noise2(u * 2.9 + 5.1, v * 2.9 - 3.7, guildSeed) * 2.25;
    const guild = rawGuild - Math.floor(rawGuild);

    if (profile === 'scattered') {
      return { suitability, depth, bedDepth: bDepth, ridge, grad: [-dx, -dy], guild };
    }

    // Outward / down-slope gradient: finite difference of (-suitability) blended with deep direction (-dir).
    const eps = Math.max(10, minSpan * 0.015);
    const [sx1] = evalScalar(x + eps, y);
    const [sx0] = evalScalar(x - eps, y);
    const [sy1] = evalScalar(x, y + eps);
    const [sy0] = evalScalar(x, y - eps);
    const gx = -(sx1 - sx0) / (2 * eps);
    const gy = -(sy1 - sy0) / (2 * eps);
    const gMag = Math.hypot(gx, gy);
    let nx = -dx;
    let ny = -dy;
    if (gMag > 1e-5) {
      const ux = gx / gMag;
      const uy = gy / gMag;
      const bx = 0.72 * ux + 0.28 * -dx;
      const by = 0.72 * uy + 0.28 * -dy;
      const bLen = Math.hypot(bx, by) || 1;
      nx = bx / bLen;
      ny = by / bLen;
    }

    return { suitability, depth, bedDepth: bDepth, ridge, grad: [nx, ny], guild };
  };

  return {
    profile,
    dir,
    perp,
    density,
    cohesion,
    reefBase,
    hasDynamicDepth: profile !== 'scattered',
    bedDepth,
    sample,
  };
}
