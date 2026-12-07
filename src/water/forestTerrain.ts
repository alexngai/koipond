// Terrain-first Forest Stream generator:
// 1. Generates a valley terrain heightmap H(x, y) on a 2D grid with domain-warped fBm + ridged noise.
// 2. Traces an organic, momentum-steered meandering path through the terrain and carves a narrow
//    woodland stream with wider pools and pinched, steeper rapids/cascades.
// 3. Places emergent above-water mossy boulders (guaranteed navigable passage around every rock)
//    plus submerged river stones.
// 4. Solves a 2D stream function psi(x, y) over all wet cells (pinning left bank = 0, right bank = 1,
//    and each emergent island to its circulation-free perimeter mean) for 100% divergence-free,
//    boundary-conforming flow v = (dpsi/dy, -dpsi/dx) / h, plus a rapids/turbulence field.
// 5. Packs (signedDepth, vx, vy, rapids) into an RGBA Uint8Array for WebGL upload + fast CPU lookups.
import { stage } from './stage.ts';
import { CURRENT, MAX_STONES, mapleLeaf, type Stones } from './stream.ts';

export const MAX_EMERGENT = 12;
export const MAX_CASCADES = 3;
const MAX_ISLANDS = MAX_EMERGENT + 4; // emergent mid-stream rocks + up to 4 braided mossy islands

export const FOREST_STREAM_PROFILES = ['gorge-chutes', 'pool-and-riffle', 'braided-glade', 'winding-creek'] as const;
export type ForestStreamProfile = (typeof FOREST_STREAM_PROFILES)[number];

export type EmergentRock = {
  x: number; // cell space, y up
  y: number;
  r: number; // radius in cells
  seed: number;
};

export type CascadeStep = {
  x: number; // cell space, y up
  y: number;
  tx: number; // rotated cascade normal (skewed relative to stream tangent!)
  ty: number;
  archAmp: number; // bold horseshoe/crescent curve amplitude (cells; + downstream, - upstream)
  sAmp: number; // asymmetric S-spline curve amplitude across the channel (cells)
  halfW: number; // channel half-width at cascade (cells)
  seed: number;
};

export type BraidSection = {
  sStart: number;
  sEnd: number;
  side: number; // +1 or -1: which side the wider main branch swings toward
  ampMain: number;
  ampSide: number;
  mainScale: number;
  sideScale: number;
  islandId: number;
};

export type ForestTerrain = {
  profile: ForestStreamProfile;
  gw: number;
  gh: number;
  /** World extent covered by the grid, in cells (matches stage/bedView). */
  wCells: number;
  hCells: number;
  /** Mean downstream unit vector (cell space, y up). */
  dir: [number, number];
  /** Signed water depth in cells (> 0 submerged water, <= 0 dry mossy bank or emergent rock). */
  depth: Float32Array;
  /** Solved boundary-conforming velocity (cells/s, y up). */
  vx: Float32Array;
  vy: Float32Array;
  /** Rapids / whitewater turbulence intensity (0 glassy pool .. 1 churning chute/boulder collar). */
  rapids: Float32Array;
  /** Emergent above-water mossy boulders (stamped into depth <= 0 with guaranteed navigable channel). */
  emergent: EmergentRock[];
  /** Packed Float32Array (MAX_EMERGENT * 4) for shader uniforms: x, y, r, seed. */
  emergentData: Float32Array;
  /** Stepped rocky cascade ledges + downstream plunge pools. */
  cascades: CascadeStep[];
  /** Packed Float32Array (MAX_CASCADES * 4): x, y, halfW, seed. */
  cascadeData: Float32Array;
  /** Packed Float32Array (MAX_CASCADES * 4): tx, ty, 0, 0. */
  cascadeDirs: Float32Array;
  /** Braided branching & merging stream sections around mossy islands. */
  braids: BraidSection[];
  /** Submerged stream stones for wakes/eddies/salmon lees. */
  stones: Stones;
  /** Open upstream & downstream mouth centers (cell space, y up) for clean fauna/leaf wraparound. */
  upstreamMouth: { x: number; y: number; tx: number; ty: number; halfW: number };
  downstreamMouth: { x: number; y: number; tx: number; ty: number; halfW: number };
  /** Centerline waypoints (cell space) for leaf spawning & span queries. */
  path: Array<{
    x: number;
    y: number;
    s: number;
    halfW: number;
    halfWL: number;
    halfWR: number;
    curv: number;
    tx: number;
    ty: number;
    rapid: number;
  }>;
  /** Packed RGBA texture bytes (gw * gh * 4) for u_terrainTex. */
  packed: Uint8Array;
};

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// Fast deterministic 2D value noise for terrain generation.
function hash2(ix: number, iy: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function vnoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
}

function fbm(x: number, y: number, seed: number): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let o = 0; o < 4; o++) {
    v += amp * vnoise(x * freq, y * freq, seed + o * 17.3);
    freq *= 2.03;
    amp *= 0.5;
  }
  return v;
}

function ridged(x: number, y: number, seed: number): number {
  let v = 0;
  let amp = 0.55;
  let freq = 1;
  for (let o = 0; o < 3; o++) {
    const n = 1 - Math.abs(vnoise(x * freq, y * freq, seed + o * 31.1) * 2 - 1);
    v += amp * n * n;
    freq *= 2.1;
    amp *= 0.48;
  }
  return v;
}

/**
 * Generate a terrain-carved mossy forest stream on a 2D grid, solve its boundary-conforming
 * stream-function flow around both banks and emergent mid-stream boulders, and pack it for WebGL.
 */
export function createForestTerrain(
  cell: number,
  heading?: number,
  size?: { w: number; h: number },
): ForestTerrain {
  const wPx = size?.w ?? Math.max(stage.sw, stage.w);
  const hPx = size?.h ?? Math.max(stage.sh, stage.h);
  const wCells = wPx / cell;
  const hCells = hPx / cell;
  const span = Math.min(wCells, hCells);
  const longSpan = Math.max(wCells, hCells);

  // Bias default heading toward diagonal / wide-spanning trajectories along the viewport's long axis
  // so the stream always takes a long, sweeping journey across the screen (never a short vertical cut).
  if (heading === undefined) {
    const baseAxis = wCells >= hCells ? 0 : Math.PI * 0.5;
    const flip = Math.random() < 0.5 ? 0 : Math.PI;
    const spread = (Math.random() * 2 - 1) * 0.72; // +-41 deg around long axis (includes diagonals!)
    heading = baseAxis + flip + spread;
  }

  // Grid resolution: ~140..176 on the long axis, preserving aspect ratio (fast <6ms solve).
  const aspect = wCells / Math.max(hCells, 0.1);
  const gw = aspect >= 1 ? 156 : Math.max(96, Math.round(156 * aspect));
  const gh = aspect >= 1 ? Math.max(96, Math.round(156 / aspect)) : 156;
  const dxCell = wCells / (gw - 1);
  const dyCell = hCells / (gh - 1);

  const dir: [number, number] = [Math.cos(heading), Math.sin(heading)];
  const across: [number, number] = [-dir[1], dir[0]];
  const seed = Math.random() * 1000;

  // 1) Generate raw valley terrain heightmap (rocky spurs + mossy mounds) to steer the stream path.
  const rawTerrain = (x: number, y: number): number => {
    const wx = x + 0.45 * (fbm(x * 0.55, y * 0.55, seed + 11) - 0.5);
    const wy = y + 0.45 * (fbm(x * 0.55 + 7.1, y * 0.55 + 3.4, seed + 29) - 0.5);
    return 0.65 * fbm(wx * 0.72, wy * 0.72, seed) + 0.35 * ridged(wx * 0.95, wy * 0.95, seed + 53);
  };

  // 2) Pick a procedural woodland stream profile & trace a bold, sweeping S-curve meander across the viewport.
  const profile = FOREST_STREAM_PROFILES[Math.floor(Math.random() * FOREST_STREAM_PROFILES.length)];
  // Center the stream on the actual visible window (not the larger monitor screen) so half-screen
  // windows always get a well-framed stream with active upstream/downstream viewport mouths.
  const visWCells = (size?.w ?? stage.w) / cell;
  const visHCells = (size?.h ?? stage.h) / cell;
  const originX = visWCells * 0.5 + across[0] * (Math.random() - 0.5) * 0.14 * Math.min(visWCells, visHCells);
  const originY = visHCells * 0.5 + across[1] * (Math.random() - 0.5) * 0.14 * Math.min(visWCells, visHCells);
  const sHalf = Math.hypot(wCells, hCells) * 0.65;
  const pathSteps = 108;
  const ds = (2 * sHalf) / pathSteps;

  // Profile-driven width, curvature, and pool/chute contrast!
  const widthSpec =
    profile === 'gorge-chutes'
      ? { base: [0.125, 0.16], wave: 0.42, minPinch: 0.52, maxPinch: 1.62, amp: [0.24, 0.34] }
      : profile === 'pool-and-riffle'
        ? { base: [0.145, 0.195], wave: 0.48, minPinch: 0.54, maxPinch: 1.82, amp: [0.28, 0.38] }
        : profile === 'braided-glade'
          ? { base: [0.17, 0.225], wave: 0.34, minPinch: 0.62, maxPinch: 1.65, amp: [0.26, 0.36] }
          : { base: [0.14, 0.185], wave: 0.36, minPinch: 0.58, maxPinch: 1.65, amp: [0.34, 0.45] }; // winding-creek

  const baseHalfW = clamp(
    span * (widthSpec.base[0] + (widthSpec.base[1] - widthSpec.base[0]) * Math.random()),
    0.76,
    1.95,
  );
  const poolPhase = Math.random() * Math.PI * 2;
  const poolFreq = (Math.PI * 2) / (longSpan * (0.44 + 0.36 * Math.random()));
  const rapidPhase = Math.random() * Math.PI * 2;
  const asymPhaseL = Math.random() * Math.PI * 2;
  const asymPhaseR = Math.random() * Math.PI * 2;
  const asymFreq = (Math.PI * 2) / (longSpan * (0.38 + 0.32 * Math.random()));

  // Dynamic sweeping meander backbone.
  const mFreq1 = (Math.PI * 2) / (longSpan * (profile === 'winding-creek' ? 0.58 + 0.28 * Math.random() : 0.68 + 0.36 * Math.random()));
  const mAmp1 = span * (widthSpec.amp[0] + (widthSpec.amp[1] - widthSpec.amp[0]) * Math.random());
  const mPhase1 = Math.random() * Math.PI * 2;
  const mFreq2 = mFreq1 * (1.85 + 0.55 * Math.random());
  const mAmp2 = mAmp1 * (0.24 + 0.18 * Math.random());
  const mPhase2 = Math.random() * Math.PI * 2;

  const path: ForestTerrain['path'] = [];
  let uTerrain = 0;
  let duTerrain = 0;
  const maxU = span * (profile === 'winding-creek' ? 0.45 : 0.42);

  for (let i = 0; i <= pathSteps; i++) {
    const s = -sHalf + i * ds;
    const baseMeander = mAmp1 * Math.sin(s * mFreq1 + mPhase1) + mAmp2 * Math.sin(s * mFreq2 + mPhase2);
    const rawU = baseMeander + uTerrain;
    const u = Math.tanh(rawU / maxU) * maxU;
    const px = originX + dir[0] * s + across[0] * u;
    const py = originY + dir[1] * s + across[1] * u;

    // Terrain spurs push the river organically off the harmonic backbone.
    const eps = 0.25;
    const hPlus = rawTerrain(px + across[0] * eps, py + across[1] * eps);
    const hMinus = rawTerrain(px - across[0] * eps, py - across[1] * eps);
    const terrainPush = -(hPlus - hMinus) / (2 * eps);
    duTerrain = clamp(duTerrain * 0.84 + (terrainPush * 0.44 - uTerrain * 0.28) * ds, -0.48, 0.48);
    uTerrain = Math.tanh((uTerrain + duTerrain * ds) / (span * 0.16)) * (span * 0.16);

    // Rich width variation: wide bulging pools alternating with narrow rocky chutes + independent
    // left/right bank bulges so opposite shorelines never look parallel!
    const widthWave = widthSpec.wave * Math.sin(s * poolFreq + poolPhase) + 0.18 * Math.sin(s * poolFreq * 2.15 + rapidPhase);
    const tLocal = rawTerrain(px, py);
    const pinch = clamp(1 + widthWave - 0.34 * (tLocal - 0.5), widthSpec.minPinch, widthSpec.maxPinch);
    const halfW = Math.max(0.50, baseHalfW * pinch);
    const asymL = 1 + 0.26 * Math.sin(s * asymFreq + asymPhaseL) + 0.12 * Math.sin(s * asymFreq * 2.3 - asymPhaseR);
    const asymR = 1 + 0.26 * Math.sin(s * asymFreq * 1.15 + asymPhaseR) + 0.12 * Math.sin(s * asymFreq * 2.1 + asymPhaseL);
    const halfWL = Math.max(0.42, halfW * clamp(asymL, 0.65, 1.42));
    const halfWR = Math.max(0.42, halfW * clamp(asymR, 0.65, 1.42));
    const rapid = clamp(smoothstep(1.02, 0.58, pinch) * 0.88 + smoothstep(0.54, 0.84, tLocal) * 0.35, 0, 1);

    path.push({ x: px, y: py, s, halfW: 0.5 * (halfWL + halfWR), halfWL, halfWR, curv: 0, tx: dir[0], ty: dir[1], rapid });
  }

  // Multi-pass Gaussian smoothing over (x, y, halfWL, halfWR, rapid) for C2-smooth bends & width changes.
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 1; i < path.length - 1; i++) {
      path[i].x = 0.25 * path[i - 1].x + 0.5 * path[i].x + 0.25 * path[i + 1].x;
      path[i].y = 0.25 * path[i - 1].y + 0.5 * path[i].y + 0.25 * path[i + 1].y;
      path[i].halfWL = 0.25 * path[i - 1].halfWL + 0.5 * path[i].halfWL + 0.25 * path[i + 1].halfWL;
      path[i].halfWR = 0.25 * path[i - 1].halfWR + 0.5 * path[i].halfWR + 0.25 * path[i + 1].halfWR;
      path[i].halfW = 0.5 * (path[i].halfWL + path[i].halfWR);
      path[i].rapid = 0.25 * path[i - 1].rapid + 0.5 * path[i].rapid + 0.25 * path[i + 1].rapid;
    }
  }
  for (let i = 0; i < path.length; i++) {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(path.length - 1, i + 1)];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    path[i].tx = (b.x - a.x) / len;
    path[i].ty = (b.y - a.y) / len;
  }
  // Signed bend curvature (positive = turning left/+across -> outer undercut bank is on the right/-across).
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1];
    const b = path[i + 1];
    const cross = a.tx * b.ty - a.ty * b.tx;
    path[i].curv = clamp(cross / Math.max(2 * ds, 0.05), -1.2, 1.2);
  }

  // 2b) Plan 1–2 braided branching/merging sections (splitting around mossy islands) and 1–2
  //     stepped rocky cascades + plunge pools along the visible stretch of the stream.
  let visFirst = 0;
  let visLast = path.length - 1;
  let visFound = false;
  for (let k = 0; k < path.length; k++) {
    const pt = path[k];
    if (pt.x >= 0.35 && pt.x <= wCells - 0.35 && pt.y >= 0.35 && pt.y <= hCells - 0.35) {
      if (!visFound) {
        visFirst = k;
        visFound = true;
      }
      visLast = k;
    }
  }
  const visSpanS = visFound ? path[visLast].s - path[visFirst].s : 0;

  const braids: BraidSection[] = [];
  if (visFound && visSpanS > 2.4) {
    const wantBraids = visSpanS > 5.2 && Math.random() < 0.5 ? 2 : 1;
    const sLo = path[visFirst].s + 0.45;
    const sHi = path[visLast].s - 0.45;
    for (let b = 0; b < wantBraids; b++) {
      const zoneLo = sLo + (b * (sHi - sLo)) / wantBraids;
      const zoneHi = sLo + ((b + 1) * (sHi - sLo)) / wantBraids;
      const maxZoneLen = (zoneHi - zoneLo) * 0.92;
      if (maxZoneLen < 1.35) continue;
      const segLen = Math.min(maxZoneLen, clamp(visSpanS * (0.34 + 0.14 * Math.random()), 1.55, 2.75));
      const sStart = zoneLo + Math.random() * Math.max(0.05, zoneHi - zoneLo - segLen);
      const sEnd = sStart + segLen;
      const side = Math.random() < 0.5 ? 1 : -1;
      braids.push({
        sStart,
        sEnd,
        side,
        ampMain: baseHalfW * (0.56 + 0.16 * Math.random()),
        ampSide: baseHalfW * (0.76 + 0.24 * Math.random()),
        mainScale: 0.78 + 0.10 * Math.random(),
        sideScale: 0.48 + 0.12 * Math.random(),
        islandId: MAX_EMERGENT + 1 + braids.length,
      });
    }
  }

  const cascades: CascadeStep[] = [];
  const cascadeData = new Float32Array(MAX_CASCADES * 4);
  const cascadeDirs = new Float32Array(MAX_CASCADES * 4);
  if (visFound && visSpanS > 1.8) {
    const wantCascades = Math.min(MAX_CASCADES, visSpanS > 4.2 ? 2 : 1);
    for (let attempt = 0; attempt < 60 && cascades.length < wantCascades; attempt++) {
      const k = Math.floor(visFirst + 3 + Math.random() * Math.max(1, visLast - visFirst - 6));
      const pt = path[k];
      // Prefer placing cascades outside the middle of a braid island so the full rock ledge reads clearly.
      const inBraid = braids.some((br) => pt.s > br.sStart - 0.2 && pt.s < br.sEnd + 0.2);
      if (inBraid && attempt < 40) continue;
      const tooClose = cascades.some((c) => Math.hypot(pt.x - c.x, pt.y - c.y) < 1.65);
      if (tooClose) continue;
      const cSeed = Math.random() * 100;
      const cIdx = cascades.length;
      // Rotate the cascade ledge obliquely (+-16..38 deg) relative to the stream flow normal,
      // and give it a bold horseshoe/S-spline curve so it sweeps organically across the channel.
      const skewSign = Math.random() < 0.5 ? 1 : -1;
      const skew = skewSign * (0.28 + 0.38 * Math.random());
      const cs = Math.cos(skew);
      const sn = Math.sin(skew);
      const rtx = pt.tx * cs - pt.ty * sn;
      const rty = pt.tx * sn + pt.ty * cs;
      const archAmp = (Math.random() < 0.65 ? 1 : -1) * (0.48 + 0.34 * Math.random());
      const sAmp = (Math.random() < 0.5 ? 1 : -1) * (0.20 + 0.18 * Math.random());
      cascades.push({ x: pt.x, y: pt.y, tx: rtx, ty: rty, archAmp, sAmp, halfW: pt.halfW, seed: cSeed });
      cascadeData.set([pt.x, pt.y, pt.halfW, cSeed], cIdx * 4);
      cascadeDirs.set([rtx, rty, archAmp, sAmp], cIdx * 4);
    }
  }

  // 3) Evaluate signed water depth & bank elevation on every grid cell from the terrain + carved channel,
  //    including braided branches/islands and stepped cascade lips + plunge pools.
  const N = gw * gh;
  const depth = new Float32Array(N);
  const sideSign = new Int8Array(N); // -1 left bank, +1 right bank, 0 wet or island
  const islandId = new Int8Array(N); // 0 = none, 1..MAX_EMERGENT = emergent rocks, MAX_EMERGENT+1.. = braided islands
  const baseRapid = new Float32Array(N);

  for (let j = 0; j < gh; j++) {
    const y = j * dyCell;
    for (let i = 0; i < gw; i++) {
      const x = i * dxCell;
      const idx = j * gw + i;

      const sApprox = (x - originX) * dir[0] + (y - originY) * dir[1];
      const guess = clamp(Math.round((sApprox + sHalf) / ds), 0, path.length - 2);
      const lo = Math.max(0, guess - 22);
      const hi = Math.min(path.length - 2, guess + 22);
      // Continuous closest-point projection onto polyline segments [k, k+1] for crease-free curves.
      let bestDist2 = Infinity;
      let bestS = path[guess].s;
      let bestHalfW = path[guess].halfW;
      let bestHalfWL = path[guess].halfWL;
      let bestHalfWR = path[guess].halfWR;
      let bestCurv = path[guess].curv;
      let bestRapid = path[guess].rapid;
      let bestSignedLat = 0;
      for (let k = lo; k <= hi; k++) {
        const a = path[k];
        const b = path[k + 1];
        const abx = b.x - a.x;
        const aby = b.y - a.y;
        const ab2 = abx * abx + aby * aby;
        const tSeg = ab2 > 1e-8 ? clamp(((x - a.x) * abx + (y - a.y) * aby) / ab2, 0, 1) : 0;
        const cx = a.x + abx * tSeg;
        const cy = a.y + aby * tSeg;
        const rx = x - cx;
        const ry = y - cy;
        const d2 = rx * rx + ry * ry;
        if (d2 < bestDist2) {
          bestDist2 = d2;
          bestS = a.s + (b.s - a.s) * tSeg;
          bestHalfW = a.halfW + (b.halfW - a.halfW) * tSeg;
          bestHalfWL = a.halfWL + (b.halfWL - a.halfWL) * tSeg;
          bestHalfWR = a.halfWR + (b.halfWR - a.halfWR) * tSeg;
          bestCurv = a.curv + (b.curv - a.curv) * tSeg;
          bestRapid = a.rapid + (b.rapid - a.rapid) * tSeg;
          const tx = a.tx + (b.tx - a.tx) * tSeg;
          const ty = a.ty + (b.ty - a.ty) * tSeg;
          const tl = Math.hypot(tx, ty) || 1;
          bestSignedLat = (-rx * ty + ry * tx) / tl;
        }
      }

      const terrainVal = rawTerrain(x, y);
      const bankWarp = (terrainVal - 0.5) * 0.40 + (vnoise(x * 2.8, y * 2.8, seed + 91) - 0.5) * 0.13;

      // Asymmetrical left/right bank half-widths + rounded plunge-basin widening below cascades!
      let basinExtra = 0;
      for (const c of cascades) {
        const rx = x - c.x;
        const ry = y - c.y;
        const along = rx * c.tx + ry * c.ty;
        if (along > 0.05 && along < 0.95) {
          basinExtra = Math.max(basinExtra, 0.34 * baseHalfW * Math.exp(-(((along - 0.42) / 0.26) ** 2)));
        }
      }
      const sideHalfW = (bestSignedLat >= 0 ? bestHalfWL : bestHalfWR) + basinExtra;
      let bankDist = sideHalfW + bankWarp - Math.sqrt(bestDist2);
      let effHalfW = sideHalfW;
      let onBraidIsland = 0;
      let outerSide = bestSignedLat >= 0 ? 1 : -1;

      for (const br of braids) {
        if (bestS <= br.sStart || bestS >= br.sEnd) continue;
        const u = (bestS - br.sStart) / (br.sEnd - br.sStart);
        const sSin = Math.sin(Math.PI * u);
        const env = sSin * sSin;
        const latMain = br.side * br.ampMain * env;
        const latSide = -br.side * br.ampSide * env;
        const hwMain = bestHalfW * (1 + (br.mainScale - 1) * env);
        const hwSide = bestHalfW * (1 + (br.sideScale - 1) * env);
        const bdMain = hwMain + bankWarp * 0.78 - Math.abs(bestSignedLat - latMain);
        const bdSide = hwSide + bankWarp * 0.78 - Math.abs(bestSignedLat - latSide);
        bankDist = Math.max(bdMain, bdSide);
        effHalfW = bdMain >= bdSide ? hwMain : hwSide;
        const loLat = Math.min(latMain, latSide);
        const hiLat = Math.max(latMain, latSide);
        if (bankDist <= 0 && bestSignedLat > loLat && bestSignedLat < hiLat) {
          onBraidIsland = br.islandId;
        } else {
          outerSide = bestSignedLat >= hiLat ? 1 : -1;
        }
        break;
      }

      if (bankDist > 0) {
        const normFromBank = clamp(bankDist / Math.max(effHalfW, 0.25), 0, 1);
        // Real river bend cross-section: outer bend cuts steeper/deeper, inner bend shelves gently!
        const isOuterBend = bestSignedLat * bestCurv < 0;
        const shelfPower = isOuterBend ? 0.48 : 0.78;
        const shelf = smoothstep(0, shelfPower, normFromBank);
        const bendDeepen = isOuterBend ? 0.16 * Math.abs(bestCurv) : -0.10 * Math.abs(bestCurv);
        const poolDepth = 0.68 + bendDeepen + 0.50 * clamp(effHalfW / baseHalfW - 0.72, 0, 0.95);
        const bedUndulation = 0.16 * (fbm(x * 1.4, y * 1.4, seed + 131) - 0.5);
        let dVal = Math.max(0.03, (poolDepth + bedUndulation) * shelf);
        let rVal = bestRapid * (0.65 + 0.35 * smoothstep(0, 0.4, normFromBank));

        // Apply curved horseshoe/S-spline cascade rapid lips & deep downstream plunge pools!
        for (const c of cascades) {
          const rx = x - c.x;
          const ry = y - c.y;
          const along = rx * c.tx + ry * c.ty;
          if (along < -1.15 || along > 1.85) continue;
          const lat = -rx * c.ty + ry * c.tx;
          const eta = lat / Math.max(c.halfW * 1.15, 0.35);
          if (Math.abs(eta) > 1.50) continue;
          const arch =
            c.archAmp * (1 - clamp(eta * eta, 0, 1)) +
            c.sAmp * Math.sin(eta * 2.5 + c.seed) +
            0.09 * Math.sin(eta * 5.2 - c.seed * 1.3);
          const dLip = along - arch;
          const lipMask = Math.exp(-((dLip / 0.24) ** 2));
          dVal = Math.max(0.12, dVal * (1 - 0.34 * lipMask));
          rVal = Math.max(rVal, 0.94 * Math.exp(-((dLip / 0.16) ** 2)));
          const plungeMask =
            smoothstep(-0.04, 0.42, dLip) * smoothstep(1.30, 0.55, dLip) * smoothstep(1.38, 0.28, Math.abs(eta));
          dVal += 0.34 * plungeMask;
          rVal = Math.max(rVal, 0.68 * Math.exp(-(((dLip - 0.24) / 0.24) ** 2)) * smoothstep(1.30, 0.25, Math.abs(eta)));
        }

        depth[idx] = dVal;
        sideSign[idx] = 0;
        baseRapid[idx] = clamp(rVal, 0, 1);
      } else {
        const inland = -bankDist;
        const elev = inland * (0.78 + 0.55 * terrainVal) + 0.18 * smoothstep(0.02, 0.35, inland) * ridged(x * 1.3, y * 1.3, seed + 173);
        depth[idx] = -Math.max(0.015, elev);
        if (onBraidIsland) {
          sideSign[idx] = 0;
          islandId[idx] = onBraidIsland;
        } else {
          sideSign[idx] = outerSide;
        }
        baseRapid[idx] = 0;
      }
    }
  }

  // 4) Place above-water emergent boulders inside & along the stream with GUARANTEED navigability!
  const emergent: EmergentRock[] = [];
  const emergentData = new Float32Array(MAX_EMERGENT * 4);
  const minPassage = 0.68; // cells (~150px) guaranteed open channel beside any mid-stream boulder

  const wantEmergent = Math.min(MAX_EMERGENT, Math.max(4, Math.round(longSpan * 1.35)));
  const minSpacing = Math.max(0.75, longSpan / (wantEmergent + 1.5));

  for (let attempt = 0; attempt < 260 && emergent.length < wantEmergent; attempt++) {
    // Pick a waypoint inside the visible viewport (skipping the extreme mouths so entries stay clear).
    const k = Math.floor(8 + Math.random() * (path.length - 16));
    const pt = path[k];
    if (pt.x < 0.25 || pt.x > wCells - 0.25 || pt.y < 0.25 || pt.y > hCells - 0.25) continue;

    // Favor placing emergent rocks in rapids/riffles or jutting out near banks.
    const isMidstream = Math.random() < 0.55 && pt.halfW > 1.02;
    const r = isMidstream ? 0.19 + 0.16 * Math.random() : 0.22 + 0.22 * Math.random();

    // Ensure guaranteed navigable passage on at least one side of the channel!
    const totalWidth = pt.halfW * 2;
    if (isMidstream && totalWidth - 2 * r < minPassage + 0.25) continue;

    const nx = -pt.ty;
    const ny = pt.tx;
    // Offset laterally: either sitting off-center in the stream (leaving a wide navigable chute)
    // or gripping one bank and jutting partway into the stream.
    const side = Math.random() < 0.5 ? 1 : -1;
    let lat: number;
    if (isMidstream) {
      // Place slightly off-center so one side always has >= minPassage clear width.
      const maxLat = Math.max(0.1, pt.halfW - r - 0.22);
      lat = side * (0.15 + Math.random() * Math.max(0.05, maxLat - 0.15));
      const leftClear = pt.halfW + lat - r;
      const rightClear = pt.halfW - lat - r;
      if (Math.max(leftClear, rightClear) < minPassage) continue;
    } else {
      // Bankside emergent boulder jutting partway into the water (like the mossy rocks in the photo).
      lat = side * (pt.halfW - r * (0.25 + 0.45 * Math.random()));
    }

    const bx = pt.x + nx * lat;
    const by = pt.y + ny * lat;
    if (bx < 0.2 || bx > wCells - 0.2 || by < 0.2 || by > hCells - 0.2) continue;
    // Keep emergent boulders clear of braid forks and cascade spillways so flow & salmon stay clean.
    if (braids.some((br) => pt.s > br.sStart - 0.15 && pt.s < br.sEnd + 0.15)) continue;
    if (cascades.some((c) => Math.hypot(bx - c.x, by - c.y) < 0.55)) continue;

    // Keep emergent boulders well separated so they never form a dam blocking salmon.
    let clear = true;
    for (const o of emergent) {
      if (Math.hypot(bx - o.x, by - o.y) < Math.max(minSpacing, 2.3 * (r + o.r))) {
        clear = false;
        break;
      }
    }
    if (!clear) continue;

    const rockIdx = emergent.length + 1;
    const rSeed = Math.random() * 100;
    emergent.push({ x: bx, y: by, r, seed: rSeed });
    emergentData.set([bx, by, r, rSeed], (rockIdx - 1) * 4);

    // Stamp emergent rock into the grid heightmap!
    const iMin = Math.max(0, Math.floor((bx - r * 1.4) / dxCell));
    const iMax = Math.min(gw - 1, Math.ceil((bx + r * 1.4) / dxCell));
    const jMin = Math.max(0, Math.floor((by - r * 1.4) / dyCell));
    const jMax = Math.min(gh - 1, Math.ceil((by + r * 1.4) / dyCell));
    const a = rSeed * 0.6283;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const stretch = 0.78 + 0.42 * hash2(rockIdx, 3, seed);
    for (let j = jMin; j <= jMax; j++) {
      const y = j * dyCell;
      for (let i = iMin; i <= iMax; i++) {
        const x = i * dxCell;
        const rx = (x - bx) / r;
        const ry = (y - by) / r;
        const qx = (ca * rx + sa * ry) * stretch;
        const qy = -sa * rx + ca * ry;
        const ang = Math.atan2(qy, qx + 1e-5);
        const rad = 1 + 0.08 * Math.sin(3 * ang + rSeed) + 0.05 * Math.sin(5 * ang + rSeed * 1.7);
        const d = Math.hypot(qx, qy) / rad;
        const idx = j * gw + i;
        if (d < 1.0) {
          // Emergent dry boulder crown above water!
          const dome = Math.sqrt(Math.max(0, 1 - d * d));
          const rockElev = 0.08 + 0.52 * dome;
          depth[idx] = Math.min(depth[idx], -rockElev);
          if (sideSign[idx] === 0) islandId[idx] = rockIdx;
        } else if (d < 1.38 && depth[idx] > 0) {
          // Shallow rocky apron + turbulent collar right around the emergent boulder!
          const collar = 1 - (d - 1.0) / 0.38;
          depth[idx] *= 1 - 0.35 * collar;
          baseRapid[idx] = Math.min(1, baseRapid[idx] + 0.55 * collar);
        }
      }
    }
  }

  // Re-classify any island that merged with a bank so it acts as part of that bank (not a floating island).
  const islandTouchesBank = new Int8Array(MAX_ISLANDS + 1);
  for (let j = 1; j < gh - 1; j++) {
    for (let i = 1; i < gw - 1; i++) {
      const idx = j * gw + i;
      const id = islandId[idx];
      if (!id) continue;
      for (const nIdx of [idx - 1, idx + 1, idx - gw, idx + gw]) {
        if (sideSign[nIdx] !== 0) {
          islandTouchesBank[id] = sideSign[nIdx];
        }
      }
    }
  }
  for (let idx = 0; idx < N; idx++) {
    const id = islandId[idx];
    if (id && islandTouchesBank[id] !== 0) {
      sideSign[idx] = islandTouchesBank[id];
      islandId[idx] = 0;
    }
  }

  // 5) Solve 2D Stream Function psi(x, y) over all wet cells via SOR (Gauss-Seidel with over-relaxation).
  //    Left bank (sideSign == -1): psi = 0; Right bank (sideSign == +1): psi = 1.
  //    Floating emergent rocks & braided mossy islands: pinned to their wet perimeter mean psi!
  const psi = new Float32Array(N);
  const invH = new Float32Array(N);
  for (let idx = 0; idx < N; idx++) {
    if (sideSign[idx] < 0) psi[idx] = 0;
    else if (sideSign[idx] > 0) psi[idx] = 1;
    else psi[idx] = 0.5;
    invH[idx] = depth[idx] > 0 ? 1 / Math.max(depth[idx], 0.16) : 0;
  }

  const omega = 1.64;
  const islandSum = new Float32Array(MAX_ISLANDS + 1);
  const islandCnt = new Int32Array(MAX_ISLANDS + 1);
  const islandPsi = new Float32Array(MAX_ISLANDS + 1).fill(0.5);

  for (let iter = 0; iter < 72; iter++) {
    // Update floating island psi every 4 iterations from their wet perimeter neighbors.
    if (iter % 4 === 0) {
      islandSum.fill(0);
      islandCnt.fill(0);
      for (let j = 1; j < gh - 1; j++) {
        for (let i = 1; i < gw - 1; i++) {
          const idx = j * gw + i;
          const id = islandId[idx];
          if (!id) continue;
          for (const nIdx of [idx - 1, idx + 1, idx - gw, idx + gw]) {
            if (depth[nIdx] > 0) {
              islandSum[id] += psi[nIdx];
              islandCnt[id]++;
            }
          }
        }
      }
      for (let id = 1; id <= MAX_ISLANDS; id++) {
        if (islandCnt[id] > 0) islandPsi[id] = clamp(islandSum[id] / islandCnt[id], 0.08, 0.92);
      }
      for (let idx = 0; idx < N; idx++) {
        const id = islandId[idx];
        if (id) psi[idx] = islandPsi[id];
      }
    }

    // Interior wet cells: depth-weighted Laplace relaxation div((1/h) grad psi) = 0.
    for (let j = 1; j < gh - 1; j++) {
      const row = j * gw;
      for (let i = 1; i < gw - 1; i++) {
        const idx = row + i;
        if (depth[idx] <= 0) continue;
        const wL = 0.5 * (invH[idx] + (depth[idx - 1] > 0 ? invH[idx - 1] : invH[idx]));
        const wR = 0.5 * (invH[idx] + (depth[idx + 1] > 0 ? invH[idx + 1] : invH[idx]));
        const wD = 0.5 * (invH[idx] + (depth[idx - gw] > 0 ? invH[idx - gw] : invH[idx]));
        const wU = 0.5 * (invH[idx] + (depth[idx + gw] > 0 ? invH[idx + gw] : invH[idx]));
        const wSum = wL + wR + wD + wU;
        if (wSum <= 1e-6) continue;
        const target = (wL * psi[idx - 1] + wR * psi[idx + 1] + wD * psi[idx - gw] + wU * psi[idx + gw]) / wSum;
        psi[idx] += omega * (target - psi[idx]);
      }
    }

    // Neumann (zero-gradient) boundary conditions on open wet screen edges so water enters & exits smoothly.
    for (let i = 1; i < gw - 1; i++) {
      if (depth[i] > 0) psi[i] = psi[i + gw];
      const top = (gh - 1) * gw + i;
      if (depth[top] > 0) psi[top] = psi[top - gw];
    }
    for (let j = 1; j < gh - 1; j++) {
      const left = j * gw;
      if (depth[left] > 0) psi[left] = psi[left + 1];
      const right = j * gw + (gw - 1);
      if (depth[right] > 0) psi[right] = psi[right - 1];
    }
  }

  // 6) Recover velocity v = (dpsi/dy, -dpsi/dx) / h, normalize to target CURRENT, and build rapids map!
  const vx = new Float32Array(N);
  const vy = new Float32Array(N);
  const rapids = new Float32Array(N);

  // Compute raw discharge velocity and measure mean downstream speed to calibrate to CURRENT.
  let speedSum = 0;
  let speedCnt = 0;
  for (let j = 1; j < gh - 1; j++) {
    for (let i = 1; i < gw - 1; i++) {
      const idx = j * gw + i;
      if (depth[idx] <= 0) continue;
      // Note: across = (-dir.y, dir.x), so psi increases toward +across (left of downstream).
      // Thus v = (+dpsi/dy, -dpsi/dx) points ALONG +dir (downstream)!
      const dpsiDx = (psi[idx + 1] - psi[idx - 1]) / (2 * dxCell);
      const dpsiDy = (psi[idx + gw] - psi[idx - gw]) / (2 * dyCell);
      const hEff = Math.max(depth[idx], 0.24);
      const ux = dpsiDy / hEff;
      const uy = -dpsiDx / hEff;
      vx[idx] = ux;
      vy[idx] = uy;
      const sp = Math.hypot(ux, uy);
      if (sp > 1e-4) {
        speedSum += sp;
        speedCnt++;
      }
    }
  }

  const meanRaw = speedCnt > 0 ? speedSum / speedCnt : 1;
  const velScale = CURRENT / Math.max(meanRaw, 1e-4);

  // Scale interior wet velocities to CURRENT and clamp peak chute speed first.
  const maxSp = CURRENT * 2.15;
  for (let j = 1; j < gh - 1; j++) {
    for (let i = 1; i < gw - 1; i++) {
      const idx = j * gw + i;
      if (depth[idx] <= 0) {
        vx[idx] = 0;
        vy[idx] = 0;
        rapids[idx] = 0;
        continue;
      }
      let ux = vx[idx] * velScale;
      let uy = vy[idx] * velScale;
      const sp = Math.hypot(ux, uy);
      if (sp > maxSp) {
        const k = maxSp / sp;
        ux *= k;
        uy *= k;
      }
      vx[idx] = ux;
      vy[idx] = uy;
      const speedBoost = smoothstep(CURRENT * 0.95, CURRENT * 1.75, sp);
      rapids[idx] = clamp(Math.max(baseRapid[idx], speedBoost * 0.85) + 0.3 * baseRapid[idx] * speedBoost, 0, 1);
    }
  }
  // Copy already-scaled interior velocities onto the 1-cell border (never double-scaling!).
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      if (i > 0 && i < gw - 1 && j > 0 && j < gh - 1) continue;
      const idx = j * gw + i;
      if (depth[idx] <= 0) {
        vx[idx] = 0;
        vy[idx] = 0;
        rapids[idx] = 0;
        continue;
      }
      const src = clamp(j, 1, gh - 2) * gw + clamp(i, 1, gw - 2);
      vx[idx] = vx[src];
      vy[idx] = vy[src];
      rapids[idx] = rapids[src];
    }
  }

  // 7) Place submerged river stones inside the deeper wet pockets (clear of emergent boulders).
  const stoneData = new Float32Array(MAX_STONES * 4);
  let stoneCount = 0;
  const wantStones = Math.min(MAX_STONES, Math.round((wCells * hCells) / 5.5));
  for (let attempt = 0; attempt < 1200 && stoneCount < wantStones; attempt++) {
    const r = 0.22 + 0.32 * Math.random() ** 2;
    const sx = Math.random() * wCells;
    const sy = Math.random() * hCells;
    const gi = clamp(Math.round(sx / dxCell), 0, gw - 1);
    const gj = clamp(Math.round(sy / dyCell), 0, gh - 1);
    if (depth[gj * gw + gi] < 0.22) continue;

    let clear = true;
    for (const em of emergent) {
      if (Math.hypot(sx - em.x, sy - em.y) < 1.55 * (r + em.r)) {
        clear = false;
        break;
      }
    }
    for (let k = 0; k < stoneCount && clear; k++) {
      clear = Math.hypot(sx - stoneData[4 * k], sy - stoneData[4 * k + 1]) > 1.8 * (r + stoneData[4 * k + 2]);
    }
    if (clear) stoneData.set([sx, sy, r, Math.random() * 100], 4 * stoneCount++);
  }
  const stones: Stones = { data: stoneData, count: stoneCount, w: wCells, h: hCells };

  // 8) Find exact viewport-edge crossings for upstream & downstream open channel mouths.
  let firstIn = 0;
  let lastIn = path.length - 1;
  let found = false;
  for (let k = 0; k < path.length; k++) {
    const pt = path[k];
    if (pt.x >= 0 && pt.x <= wCells && pt.y >= 0 && pt.y <= hCells) {
      if (!found) {
        firstIn = k;
        found = true;
      }
      lastIn = k;
    }
  }
  const edgeCross = (a: (typeof path)[number], b: (typeof path)[number]) => {
    // Interpolate from outside point `a` to inside point `b` to find exact box boundary crossing.
    let lo = 0;
    let hi = 1;
    for (let it = 0; it < 10; it++) {
      const mid = 0.5 * (lo + hi);
      const mx = a.x + (b.x - a.x) * mid;
      const my = a.y + (b.y - a.y) * mid;
      if (mx >= 0 && mx <= wCells && my >= 0 && my <= hCells) hi = mid;
      else lo = mid;
    }
    const f = hi;
    const tx = a.tx + (b.tx - a.tx) * f;
    const ty = a.ty + (b.ty - a.ty) * f;
    const tl = Math.hypot(tx, ty) || 1;
    return {
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
      tx: tx / tl,
      ty: ty / tl,
      halfW: a.halfW + (b.halfW - a.halfW) * f,
    };
  };
  const upstreamMouth =
    firstIn > 0
      ? edgeCross(path[firstIn - 1], path[firstIn])
      : { x: path[0].x, y: path[0].y, tx: path[0].tx, ty: path[0].ty, halfW: path[0].halfW };
  const downstreamMouth =
    lastIn < path.length - 1
      ? edgeCross(path[lastIn + 1], path[lastIn])
      : {
          x: path[path.length - 1].x,
          y: path[path.length - 1].y,
          tx: path[path.length - 1].tx,
          ty: path[path.length - 1].ty,
          halfW: path[path.length - 1].halfW,
        };

  // 9) Pack into RGBA Uint8Array for WebGL upload (R: signedDepth, G: vx, B: vy, A: rapids).
  //    Depth range [-2.5, +2.5] -> [0, 255] (127.5 = exact waterline 0.0).
  //    Velocity range [-1.5, +1.5] -> [0, 255] (127.5 = 0.0).
  const packed = new Uint8Array(N * 4);
  for (let idx = 0; idx < N; idx++) {
    const dNorm = clamp(depth[idx] / 5.0 + 0.5, 0, 1);
    const vxNorm = clamp(vx[idx] / 3.0 + 0.5, 0, 1);
    const vyNorm = clamp(vy[idx] / 3.0 + 0.5, 0, 1);
    packed[4 * idx] = Math.round(dNorm * 255);
    packed[4 * idx + 1] = Math.round(vxNorm * 255);
    packed[4 * idx + 2] = Math.round(vyNorm * 255);
    packed[4 * idx + 3] = Math.round(clamp(rapids[idx], 0, 1) * 255);
  }

  return {
    profile,
    gw,
    gh,
    wCells,
    hCells,
    dir,
    depth,
    vx,
    vy,
    rapids,
    emergent,
    emergentData,
    cascades,
    cascadeData,
    cascadeDirs,
    braids,
    stones,
    upstreamMouth,
    downstreamMouth,
    path,
    packed,
  };
}

/** Fast bilinear lookup on any Float32Array channel of the terrain grid (cell space, y up). */
function bilerp(arr: Float32Array, gw: number, gh: number, wCells: number, hCells: number, x: number, y: number): number {
  const gx = clamp((x / Math.max(wCells, 1e-4)) * (gw - 1), 0, gw - 1.001);
  const gy = clamp((y / Math.max(hCells, 1e-4)) * (gh - 1), 0, gh - 1.001);
  const i = Math.floor(gx);
  const j = Math.floor(gy);
  const fx = gx - i;
  const fy = gy - j;
  const row0 = j * gw + i;
  const row1 = row0 + gw;
  return (arr[row0] * (1 - fx) + arr[row0 + 1] * fx) * (1 - fy) + (arr[row1] * (1 - fx) + arr[row1 + 1] * fx) * fy;
}

/**
 * Virtual off-screen river corridor outside the viewport:
 * Extends both open channel mouths smoothly beyond [0, wCells] x [0, hCells] along their tangents
 * so fish looking ahead near the screen edges see continuous open water (never a closed wall!)
 * and swim cleanly off-screen before wrapping to the opposite mouth.
 */
function virtualCorridor(t: ForestTerrain, x: number, y: number): { depth: number; vx: number; vy: number } | null {
  if (x >= 0 && x <= t.wCells && y >= 0 && y <= t.hCells) return null;
  const dUp = Math.hypot(x - t.upstreamMouth.x, y - t.upstreamMouth.y);
  const dDn = Math.hypot(x - t.downstreamMouth.x, y - t.downstreamMouth.y);
  const m = dUp <= dDn ? t.upstreamMouth : t.downstreamMouth;
  const rx = x - m.x;
  const ry = y - m.y;
  const lat = Math.abs(-rx * m.ty + ry * m.tx);
  const effHalfW = Math.max(0.75, m.halfW * 1.05);
  const mouthDepth =
    lat < effHalfW
      ? 0.15 + 0.72 * smoothstep(0, 0.55, 1 - lat / effHalfW)
      : -(lat - effHalfW) * 1.2 - 0.05;

  // Also check the nearest point on the actual terrain boundary: if it is wet, keep its
  // flow & depth continuous beyond the edge so bankWarp-widened mouths never hit an invisible wall.
  const cx = clamp(x, 0, t.wCells);
  const cy = clamp(y, 0, t.hCells);
  const edgeD = bilerp(t.depth, t.gw, t.gh, t.wCells, t.hCells, cx, cy);
  if (edgeD > 0.01 && Math.hypot(x - cx, y - cy) < 1.2) {
    let evx = bilerp(t.vx, t.gw, t.gh, t.wCells, t.hCells, cx, cy);
    let evy = bilerp(t.vy, t.gw, t.gh, t.wCells, t.hCells, cx, cy);
    if (Math.hypot(evx, evy) < 0.08) {
      evx = m.tx * CURRENT;
      evy = m.ty * CURRENT;
    }
    return { depth: Math.max(edgeD, mouthDepth), vx: evx, vy: evy };
  }
  if (lat < effHalfW) {
    return { depth: mouthDepth, vx: m.tx * CURRENT, vy: m.ty * CURRENT };
  }
  return { depth: mouthDepth, vx: 0, vy: 0 };
}

export function terrainDepthAt(t: ForestTerrain, x: number, y: number): number {
  const ext = virtualCorridor(t, x, y);
  if (ext) return ext.depth;
  return bilerp(t.depth, t.gw, t.gh, t.wCells, t.hCells, x, y);
}

export function terrainRapidsAt(t: ForestTerrain, x: number, y: number): number {
  return bilerp(t.rapids, t.gw, t.gh, t.wCells, t.hCells, x, y);
}

/** Downhill gradient pointing toward lower terrain / water (cell space, y up). */
export function terrainDownhillAt(t: ForestTerrain, x: number, y: number): [number, number] {
  const e = 0.08;
  // depth increases toward water, so +grad(depth) points directly toward water!
  const gx = terrainDepthAt(t, x + e, y) - terrainDepthAt(t, x - e, y);
  const gy = terrainDepthAt(t, x, y + e) - terrainDepthAt(t, x, y - e);
  const len = Math.hypot(gx, gy) || 1;
  return [gx / len, gy / len];
}

export function terrainFlowAt(t: ForestTerrain, x: number, y: number): [number, number] {
  const ext = virtualCorridor(t, x, y);
  if (ext) return [ext.vx, ext.vy];
  const ux = bilerp(t.vx, t.gw, t.gh, t.wCells, t.hCells, x, y);
  const uy = bilerp(t.vy, t.gw, t.gh, t.wCells, t.hCells, x, y);
  return [ux, uy];
}

export function terrainCurlAt(t: ForestTerrain, x: number, y: number): number {
  const h = 0.06;
  const dvdx = terrainFlowAt(t, x + h, y)[1] - terrainFlowAt(t, x - h, y)[1];
  const dudy = terrainFlowAt(t, x, y + h)[0] - terrainFlowAt(t, x, y - h)[0];
  return (dvdx - dudy) / (2 * h);
}

type Mouth = { x: number; y: number; tx: number; ty: number; halfW: number };

const mouthCache = new WeakMap<ForestTerrain, { w: number; h: number; up: Mouth; dn: Mouth }>();

/**
 * Compute exact upstream & downstream channel mouth crossings for the CURRENT viewport size
 * `(wCells, hCells)` (which may be smaller than the full-screen terrain grid `t.wCells x t.hCells`!).
 */
export function viewportMouths(t: ForestTerrain, wCells: number, hCells: number): { up: Mouth; dn: Mouth } {
  const cached = mouthCache.get(t);
  if (cached && Math.abs(cached.w - wCells) < 1e-3 && Math.abs(cached.h - hCells) < 1e-3) {
    return { up: cached.up, dn: cached.dn };
  }
  const path = t.path;
  let firstIn = 0;
  let lastIn = path.length - 1;
  let found = false;
  for (let k = 0; k < path.length; k++) {
    const pt = path[k];
    if (pt.x >= 0 && pt.x <= wCells && pt.y >= 0 && pt.y <= hCells) {
      if (!found) {
        firstIn = k;
        found = true;
      }
      lastIn = k;
    }
  }
  const edgeCross = (a: (typeof path)[number], b: (typeof path)[number]): Mouth => {
    let lo = 0;
    let hi = 1;
    for (let it = 0; it < 10; it++) {
      const mid = 0.5 * (lo + hi);
      const mx = a.x + (b.x - a.x) * mid;
      const my = a.y + (b.y - a.y) * mid;
      if (mx >= 0 && mx <= wCells && my >= 0 && my <= hCells) hi = mid;
      else lo = mid;
    }
    const f = hi;
    const tx = a.tx + (b.tx - a.tx) * f;
    const ty = a.ty + (b.ty - a.ty) * f;
    const tl = Math.hypot(tx, ty) || 1;
    return {
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
      tx: tx / tl,
      ty: ty / tl,
      halfW: a.halfW + (b.halfW - a.halfW) * f,
    };
  };
  const up: Mouth = !found
    ? t.upstreamMouth
    : firstIn > 0
      ? edgeCross(path[firstIn - 1], path[firstIn])
      : { x: path[0].x, y: path[0].y, tx: path[0].tx, ty: path[0].ty, halfW: path[0].halfW };
  const dn: Mouth = !found
    ? t.downstreamMouth
    : lastIn < path.length - 1
      ? edgeCross(path[lastIn + 1], path[lastIn])
      : {
          x: path[path.length - 1].x,
          y: path[path.length - 1].y,
          tx: path[path.length - 1].tx,
          ty: path[path.length - 1].ty,
          halfW: path[path.length - 1].halfW,
        };
  mouthCache.set(t, { w: wCells, h: hCells, up, dn });
  return { up, dn };
}

/**
 * Seamless loop-closing wraparound in Stage Space (CSS px, y down) for terrain-carved streams:
 * Uses the ACTUAL live viewport mouths (even when the browser window is smaller than the screen)
 * so salmon swim cleanly out one edge of the window and smoothly re-enter the opposite wet mouth.
 */
export function wrapTerrainStage(
  t: ForestTerrain,
  cell: number,
  x: number,
  y: number,
  stageW: number,
  stageH: number,
  marginPx: number,
): { x: number; y: number; rotate?: number } | null {
  // Never wrap while still inside the visible viewport.
  if (x >= 0 && x <= stageW && y >= 0 && y <= stageH) {
    return null;
  }
  const wCells = stageW / cell;
  const hCells = stageH / cell;
  const cx = x / cell;
  const cy = (stageH - y) / cell;
  const marginCells = marginPx / cell;

  const { up, dn } = viewportMouths(t, wCells, hCells);
  // Signed distance past each live viewport mouth going OUT of the window (> 0 means past that mouth).
  const pastUp = -((cx - up.x) * up.tx + (cy - up.y) * up.ty);
  const pastDn = (cx - dn.x) * dn.tx + (cy - dn.y) * dn.ty;

  const exitedUpstream = pastUp >= pastDn;
  const fromMouth = exitedUpstream ? up : dn;
  const toMouth = exitedUpstream ? dn : up;
  const pastDist = exitedUpstream ? pastUp : pastDn;

  // Distance outside the viewport rectangle (failsafe so a creature can NEVER get lost off-screen).
  const outX = x < 0 ? -x : x > stageW ? x - stageW : 0;
  const outY = y < 0 ? -y : y > stageH ? y - stageH : 0;
  const outRect = Math.hypot(outX, outY);

  const pastBox = outRect > marginPx;
  const farLost = outRect > marginPx * 1.45;
  if (!farLost && (pastDist < marginCells * 0.85 || (!pastBox && pastDist < marginCells * 1.15))) {
    return null;
  }

  // Preserve normalized lateral position across the channel so schools re-enter coherently.
  const fromLat = -(cx - fromMouth.x) * fromMouth.ty + (cy - fromMouth.y) * fromMouth.tx;
  const normLat = clamp(fromLat / Math.max(fromMouth.halfW, 0.35), -0.52, 0.52);

  // Place just off-screen outside the opposite viewport mouth (closer than the exit threshold -> zero ping-pong!).
  const reenterDist = marginCells * 0.52;
  const outSign = exitedUpstream ? 1 : -1;
  const toNx = -toMouth.ty;
  const toNy = toMouth.tx;
  const targetX = toMouth.x + toMouth.tx * outSign * reenterDist + toNx * normLat * toMouth.halfW;
  const targetY = toMouth.y + toMouth.ty * outSign * reenterDist + toNy * normLat * toMouth.halfW;

  // Rotate creature heading/velocity in Stage Space (y down -> flip ty) to align with the new mouth tangent.
  const fromAng = Math.atan2(-fromMouth.ty, fromMouth.tx);
  const toAng = Math.atan2(-toMouth.ty, toMouth.tx);
  let rotate = toAng - fromAng;
  while (rotate > Math.PI) rotate -= Math.PI * 2;
  while (rotate < -Math.PI) rotate += Math.PI * 2;

  const stageTargetX = targetX * cell;
  const stageTargetY = stageH - targetY * cell;
  return { x: stageTargetX - x, y: stageTargetY - y, rotate };
}

/**
 * Bubbles & floating maple leaves driven by the solved terrain flow grid:
 * - Bubbles spawn preferentially in high-rapids chutes and around emergent mossy boulders.
 * - Floating maple leaves enter through the upstream mouth, weave naturally around emergent
 *   boulders via the divergence-free stream function, and recycle at the downstream mouth.
 */
export function createTerrainSurfaceFx(terrain: ForestTerrain, cell: number) {
  const area = stage.w * stage.h;
  const top = Math.min(950, Math.round(area / 3600));
  const n = top + Math.min(600, Math.round(area / 6200));
  const [x, y, z, age, life, size, rate, phase] = Array.from({ length: 8 }, () => new Float32Array(n));

  const spawnBubble = (i: number, start = 0) => {
    const w = stage.w / cell;
    const h = stage.h / cell;
    const calm = i < top ? 0.16 : 0.05;
    for (let k = 0; k < 12; k++) {
      const pt = terrain.path[Math.floor(Math.random() * terrain.path.length)];
      const nx = -pt.ty;
      const ny = pt.tx;
      const lat = (Math.random() * 2 - 1) * pt.halfW * 0.92;
      const px = pt.x + nx * lat;
      const py = pt.y + ny * lat;
      if (px < 0 || px > w || py < 0 || py > h) continue;
      if (terrainDepthAt(terrain, px, py) < 0.06) continue;
      x[i] = px;
      y[i] = py;
      const rap = terrainRapidsAt(terrain, px, py);
      if (Math.random() < calm + 0.95 * rap) break;
    }
    life[i] = 3.6 + 5.2 * Math.random();
    age[i] = start * life[i];
    size[i] = 1.5 + 2.8 * Math.random() ** 2;
    z[i] = 0;
    if (i < top) return;
    life[i] += 3.5;
    z[i] = 0.28 + 0.58 * Math.random();
    rate[i] = 0.3 + 0.5 * Math.random();
    phase[i] = Math.random() * 6.283;
  };
  for (let i = 0; i < n; i++) spawnBubble(i, Math.random());

  const MAX_LEAF_SPEED = CURRENT * 1.35;
  const MAX_LEAF_SPIN = 1.6;
  const STUCK_RADIUS = 0.07;
  const STUCK_FADE_START = 5.0;
  const STUCK_FADE_END = 7.0;
  const LIFE_FADE_DUR = 2.0;

  const leaves = Array.from({ length: Math.max(4, Math.round(area / 74000)) }, () => ({
    x: 0,
    y: 0,
    anchorX: 0,
    anchorY: 0,
    turn: 0,
    spin: 0,
    size: 0,
    hue: 0,
    sat: 0,
    light: 0,
    age: 0,
    maxLife: 32,
    stuckTime: 0,
    alpha: 1,
    path: new Path2D(),
    shown: new Path2D(),
    shadow: [0, 0] as [number, number],
  }));

  const EDGE = 0.14;
  const placeLeaf = (l: (typeof leaves)[number], anywhere: boolean) => {
    const w = stage.w / cell;
    const h = stage.h / cell;
    const { up } = viewportMouths(terrain, w, h);
    let placed = false;
    if (anywhere) {
      for (let k = 0; k < 24; k++) {
        const pt = terrain.path[Math.floor(Math.random() * terrain.path.length)];
        const nx = -pt.ty;
        const ny = pt.tx;
        const px = pt.x + nx * (Math.random() * 2 - 1) * pt.halfW * 0.7;
        const py = pt.y + ny * (Math.random() * 2 - 1) * pt.halfW * 0.7;
        if (px >= 0 && px <= w && py >= 0 && py <= h && terrainDepthAt(terrain, px, py) > 0.08) {
          l.x = px;
          l.y = py;
          placed = true;
          break;
        }
      }
    }
    if (!placed) {
      // Enter strictly just BEFORE the live viewport's upstream edge (even on angled mouths!)
      // so leaves always glide smoothly into frame rather than popping in visibly.
      const nx = -up.ty;
      const ny = up.tx;
      const lat = (Math.random() * 2 - 1) * up.halfW * 0.56;
      let px = up.x + nx * lat;
      let py = up.y + ny * lat;
      let back = EDGE;
      if (px >= 0 && px <= w && py >= 0 && py <= h) {
        const bx = up.tx > 1e-4 ? px / up.tx : up.tx < -1e-4 ? (px - w) / up.tx : Infinity;
        const by = up.ty > 1e-4 ? py / up.ty : up.ty < -1e-4 ? (py - h) / up.ty : Infinity;
        back = Math.min(bx, by) + EDGE;
      }
      l.x = px - up.tx * back;
      l.y = py - up.ty * back;
    }
    l.anchorX = l.x;
    l.anchorY = l.y;
    l.age = 0;
    l.maxLife = 300;
    l.stuckTime = 0;
    l.alpha = 1;
    l.turn = Math.random() * 6.283;
    l.spin = 0.3 * (Math.random() - 0.5);
    l.size = 16 + 8 * Math.random();
    l.hue = 4 + 74 * Math.random() ** 1.6;
    l.sat = 52 + 12 * Math.random();
    l.light = 42 + 10 * Math.random();
    l.path = mapleLeaf();
  };
  for (const l of leaves) placeLeaf(l, true);

  return {
    draw(ctx: CanvasRenderingContext2D, lctx: CanvasRenderingContext2D, dpr: number, t: number, dt: number, weight: number, day: number) {
      if (weight < 0.003) return;
      ctx.save();
      lctx.save();
      const w = stage.w / cell;
      const h = stage.h / cell;
      const shadows = new Path2D();
      const surface = new Path2D();
      const under = [new Path2D(), new Path2D(), new Path2D()];

      for (let i = 0; i < n; i++) {
        age[i] += dt;
        const d = terrainDepthAt(terrain, x[i], y[i]);
        if (age[i] > life[i] || z[i] < 0 || d <= 0.02 || x[i] < -0.04 || x[i] > w + 0.04 || y[i] < -0.04 || y[i] > h + 0.04) {
          spawnBubble(i);
        }
        if (dt) {
          const [ax, ay] = terrainFlowAt(terrain, x[i], y[i]);
          const [bx, by] = terrainFlowAt(terrain, x[i] + (ax * dt) / 2, y[i] + (ay * dt) / 2);
          const p = 1 - 0.45 * z[i] * z[i];
          x[i] += bx * dt * p;
          y[i] += by * dt * p;
          if (i >= top) {
            const churn = Math.sin(t * rate[i] + phase[i]) + 0.5 * Math.sin(t * rate[i] * 2.3 + phase[i] * 1.7);
            z[i] = Math.min(1, z[i] + (0.1 * (Math.hypot(bx, by) / CURRENT) * churn - 0.06) * dt);
          }
        }
        const r = size[i] * (1 - 0.35 * z[i]) * Math.min(1, age[i] / 0.6, (life[i] - age[i]) / 0.6);
        if (r <= 0.1) continue;
        const sx = x[i] * cell;
        const sy = stage.h - y[i] * cell;
        const lift = (1 - z[i]) * clamp(terrainDepthAt(terrain, x[i], y[i]), 0, 1);
        shadows.moveTo(sx + 2 + 8 * lift + r, sy + 3 + 11 * lift);
        shadows.arc(sx + 2 + 8 * lift, sy + 3 + 11 * lift, r, 0, Math.PI * 2);
        const path = i < top ? surface : under[Math.max(0, Math.min(2, Math.floor(z[i] * 3)))];
        path.moveTo(sx + r, sy);
        path.arc(sx, sy, r, 0, Math.PI * 2);
      }

      const { up: winUp, dn: winDn } = viewportMouths(terrain, w, h);
      for (const l of leaves) {
        const inWin = l.x >= 0 && l.x <= w && l.y >= 0 && l.y <= h;
        if (
          l.age >= l.maxLife ||
          l.stuckTime >= STUCK_FADE_END ||
          l.x < -2.2 * EDGE ||
          l.x > w + 2.2 * EDGE ||
          l.y < -2.2 * EDGE ||
          l.y > h + 2.2 * EDGE
        ) {
          placeLeaf(l, false);
        }
        if (dt) {
          l.age += dt;
          const [ax, ay] = terrainFlowAt(terrain, l.x, l.y);
          let [bx, by] = terrainFlowAt(terrain, l.x + (ax * dt) / 2, l.y + (ay * dt) / 2);
          // Outside the live window boundary, keep leaves gliding smoothly off-screen along the
          // nearest viewport mouth tangent so they never stall on the edge before despawning.
          if (!inWin && Math.hypot(bx, by) < 0.12) {
            const dUp = Math.hypot(l.x - winUp.x, l.y - winUp.y);
            const dDn = Math.hypot(l.x - winDn.x, l.y - winDn.y);
            const m = dDn <= dUp ? winDn : winUp;
            bx = m.tx * CURRENT;
            by = m.ty * CURRENT;
          }
          // Cap drift velocity so leaves never shoot unnaturally fast through tight chutes or singularities.
          const sp = Math.hypot(bx, by);
          if (sp > MAX_LEAF_SPEED) {
            const k = MAX_LEAF_SPEED / sp;
            bx *= k;
            by *= k;
          }
          let stepX = bx * dt;
          let stepY = by * dt;
          // Gently slide leaves off exposed emergent rocks & bank edges back into the wet current
          // (only strictly inside the frame margin so leaves exiting an open edge never bounce back).
          const awayFromEdge = l.x > 0.06 && l.x < w - 0.06 && l.y > 0.06 && l.y < h - 0.06;
          if (awayFromEdge) {
            const dAfter = terrainDepthAt(terrain, l.x + stepX, l.y + stepY);
            if (dAfter < 0.08) {
              const [nx, ny] = terrainDownhillAt(terrain, l.x + stepX, l.y + stepY);
              const push = Math.min(0.28, (0.08 - dAfter) * 2.2 + 0.06) * dt;
              stepX += nx * push;
              stepY += ny * push;
            }
          }
          const stepDist = Math.hypot(stepX, stepY);
          const maxStep = MAX_LEAF_SPEED * dt;
          if (stepDist > maxStep && stepDist > 1e-6) {
            const k = maxStep / stepDist;
            stepX *= k;
            stepY *= k;
          }
          l.x += stepX;
          l.y += stepY;

          // Cap angular velocity so sharp bank/boulder shear layers never spin leaves unnaturally fast.
          const omega = clamp(0.45 * terrainCurlAt(terrain, l.x, l.y) + l.spin, -MAX_LEAF_SPIN, MAX_LEAF_SPIN);
          l.turn += omega * dt;

          // Track whether the leaf is stuck or oscillating inside a small pocket; fade out & recycle if so.
          if (Math.hypot(l.x - l.anchorX, l.y - l.anchorY) < STUCK_RADIUS) {
            l.stuckTime += dt;
          } else {
            l.anchorX = l.x;
            l.anchorY = l.y;
            l.stuckTime = Math.max(0, l.stuckTime - dt * 2);
          }
        }
        const lifeFade = clamp((l.maxLife - l.age) / LIFE_FADE_DUR, 0, 1);
        const stuckFade =
          l.stuckTime <= STUCK_FADE_START
            ? 1
            : clamp((STUCK_FADE_END - l.stuckTime) / (STUCK_FADE_END - STUCK_FADE_START), 0, 1);
        l.alpha = Math.min(lifeFade, stuckFade);

        const lift = clamp(terrainDepthAt(terrain, l.x, l.y), 0, 1);
        l.shadow = [9 + 28 * lift, 13 + 38 * lift];
        l.shown = new Path2D();
        l.shown.addPath(
          l.path,
          new DOMMatrix().translate(l.x * cell, stage.h - l.y * cell).rotate((l.turn * 180) / Math.PI).scale(l.size),
        );
      }

      const m = (a: number, b: number) => Math.round(a + (b - a) * day);
      lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lctx.shadowColor = 'rgba(10, 30, 40, 0.4)';
      lctx.shadowBlur = 4 * dpr;
      for (const l of leaves) {
        if (l.alpha <= 0.005) continue;
        lctx.globalAlpha = weight * l.alpha;
        lctx.shadowOffsetX = l.shadow[0] * dpr;
        lctx.shadowOffsetY = l.shadow[1] * dpr;
        lctx.fillStyle = `hsl(${l.hue} ${l.sat * (0.55 + 0.45 * day)}% ${l.light * (0.45 + 0.55 * day)}%)`;
        lctx.fill(l.shown);
      }
      lctx.restore();

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = `rgba(0, 12, 18, ${(0.06 + 0.1 * day) * weight})`;
      ctx.fill(shadows);
      ctx.fillStyle = `rgba(${m(105, 240)}, ${m(135, 250)}, ${m(145, 255)}, ${(0.35 + 0.35 * day) * weight})`;
      ctx.fill(surface);
      for (let b = 0; b < 3; b++) {
        const k = (b + 0.5) / 3;
        ctx.fillStyle = `rgba(${m(75 - 25 * k, 200 - 110 * k)}, ${m(115 - 20 * k, 235 - 70 * k)}, ${m(130 - 10 * k, 248 - 55 * k)}, ${(0.22 + 0.28 * day) * (1 - 0.55 * k) * weight})`;
        ctx.fill(under[b]);
      }
      ctx.restore();
    },
  };
}
