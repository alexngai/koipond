// Mossy forest bank details driven directly by ForestTerrain elevation & downhill slope:
// 1. Gnarled tree roots gripping the mossy banks and reaching down to the water's edge
// 2. Fallen mossy logs (bankside, jutting into the stream, and an occasional log bridging a narrow chute)
// 3. Fallen maple leaves scattered across the mossy ravine banks
// 4. Dense layered woodland ferns spilling downhill along the moist bank elevation band
// 5. Overhanging forest tree foliage clusters anchored on the higher upper ravine slopes
import { terrainDepthAt, terrainDownhillAt, type ForestTerrain } from './forestTerrain.ts';
import { stage } from './stage.ts';
import { mapleLeaf } from './stream.ts';

type RootStrand = {
  pts: Array<{ x: number; y: number }>;
  wStart: number;
  wEnd: number;
  moss: LogMoss[];
};

type TreeRootCluster = {
  x: number;
  y: number;
  hue: number;
  light: number;
  strands: RootStrand[];
};

type LogMoss = {
  t0: number; // start fraction along log (0..1)
  t1: number; // end fraction along log (0..1)
  side: number; // -1 or +1: which edge of the trunk the moss drapes from
  reach: number; // how far across the trunk width the moss reaches (0.35..0.85)
  phase: number;
  hue: number;
  light: number;
};

type LogStub = {
  t: number; // 0..1 along log
  side: number; // -1 or +1
  angle: number;
  len: number;
  width: number;
};

type FallenLog = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  bow: number; // perpendicular curve offset (px)
  w0: number; // radius at thick end (px)
  w1: number; // radius at tapered end (px)
  hue: number;
  sat: number;
  light: number;
  overWater: boolean;
  moss: LogMoss[];
  stubs: LogStub[];
};

type BankLeaf = {
  x: number;
  y: number;
  rot: number;
  size: number;
  hue: number;
  sat: number;
  light: number;
  path: Path2D;
};

type FernFrond = {
  angle: number;
  length: number;
  width: number;
  curve: number;
  pinnae: number;
  hue: number;
  light: number;
};

type FernCluster = {
  x: number;
  y: number;
  phase: number;
  fronds: FernFrond[];
};

type CanopyBranch = {
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  w0: number;
  w1: number;
  depth: number;
  sway0: number;
  sway1: number;
};

type CanopyLeaf = {
  ox: number;
  oy: number;
  rot: number;
  size: number;
  tier: 0 | 1 | 2; // 0 shaded underside, 1 mid green, 2 sunlit crown
  phase: number;
  sway: number;
  hue: number;
  sat: number;
  light: number;
  path: Path2D;
};

type CanopyBough = {
  x: number;
  y: number;
  phase: number;
  trunkR: number;
  trunkSeed: number;
  trunkHue: number;
  trunkLight: number;
  trunkMossAng: number;
  branches: CanopyBranch[];
  leaves: CanopyLeaf[];
};

function rand(lo: number, hi: number): number {
  return lo + (hi - lo) * Math.random();
}

function isOnEmergentBoulder(terrain: ForestTerrain, px: number, py: number, pad = 0.08): boolean {
  for (const em of terrain.emergent) {
    if (Math.hypot(px - em.x, py - em.y) < em.r + pad) return true;
  }
  return false;
}

export function createForestBanks(terrain: ForestTerrain, cell: number) {
  let builtW = 0;
  let builtH = 0;
  let roots: TreeRootCluster[] = [];
  let logs: FallenLog[] = [];
  let leaves: BankLeaf[] = [];
  let ferns: FernCluster[] = [];
  let canopy: CanopyBough[] = [];

  const rebuild = () => {
    const w = stage.w;
    const h = stage.h;
    if (w <= 0 || h <= 0) return;
    if (w <= builtW && h <= builtH && (leaves.length || ferns.length)) return;
    builtW = Math.max(builtW, w);
    builtH = Math.max(builtH, h);

    const wCells = w / cell;
    const hCells = h / cell;
    const area = w * h;

    // 0a. Gnarled tree roots gripping the mossy banks and reaching downhill toward the water's edge.
    roots = [];
    const wantRoots = Math.min(11, Math.max(5, Math.round(area / 145000)));
    const rootMinDist = 135;
    for (let attempt = 0; attempt < wantRoots * 24 && roots.length < wantRoots; attempt++) {
      const px = rand(0.05, wCells - 0.05);
      const py = rand(0.05, hCells - 0.05);
      const elev = -terrainDepthAt(terrain, px, py);
      if (elev < 0.16 || elev > 0.68) continue;
      if (isOnEmergentBoulder(terrain, px, py, 0.16)) continue;

      const sx = px * cell;
      const sy = h - py * cell;
      if (roots.some((r) => Math.hypot(sx - r.x, sy - r.y) < rootMinDist)) continue;

      const [gx, gy] = terrainDownhillAt(terrain, px, py);
      const baseAngle = Math.atan2(-gy, gx);
      const strandCount = Math.floor(rand(3, 6));
      const strands: RootStrand[] = [];
      for (let s = 0; s < strandCount; s++) {
        const spread = (s / Math.max(1, strandCount - 1) - 0.5) * 1.65 + rand(-0.22, 0.22);
        let ang = baseAngle + spread;
        const len = rand(75, 155);
        const segs = 5;
        const pts: Array<{ x: number; y: number }> = [{ x: sx, y: sy }];
        let cx = sx;
        let cy = sy;
        for (let k = 1; k <= segs; k++) {
          ang += rand(-0.32, 0.32);
          cx += Math.cos(ang) * (len / segs);
          cy += Math.sin(ang) * (len / segs);
          pts.push({ x: cx, y: cy });
        }
        const strandMoss: LogMoss[] = [];
        if (Math.random() < 0.85) {
          const mossCount = Math.random() < 0.45 ? 2 : 1;
          for (let m = 0; m < mossCount; m++) {
            const spanT = rand(0.24, 0.46);
            const t0 = m === 0 ? rand(0.0, 0.20) : rand(0.34, Math.max(0.36, 0.76 - spanT));
            strandMoss.push({
              t0,
              t1: Math.min(0.86, t0 + spanT),
              side: Math.random() < 0.72 ? -1 : 1,
              reach: rand(0.42, 0.85),
              phase: Math.random() * Math.PI * 2,
              hue: rand(92, 118),
              light: rand(26, 38),
            });
          }
        }
        strands.push({ pts, wStart: rand(11, 19), wEnd: rand(2.2, 4.2), moss: strandMoss });
      }
      roots.push({
        x: sx,
        y: sy,
        hue: rand(22, 32),
        light: rand(11, 17),
        strands,
      });
    }

    // 0b. Fallen mossy logs: occasional bridge log over a narrow chute, water-jutting snags, and bankside logs.
    logs = [];
    const makeLog = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      w0: number,
      w1: number,
      overWater: boolean,
    ): FallenLog => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      const mossCount = Math.floor(rand(2, 4));
      const moss: LogMoss[] = [];
      for (let m = 0; m < mossCount; m++) {
        const spanT = rand(0.18, 0.36);
        const t0 = rand(0.06, Math.max(0.08, 0.92 - spanT));
        moss.push({
          t0,
          t1: Math.min(0.96, t0 + spanT),
          side: Math.random() < 0.72 ? -1 : 1,
          reach: rand(0.38, 0.82),
          phase: Math.random() * Math.PI * 2,
          hue: rand(92, 118),
          light: rand(26, 38),
        });
      }
      const stubs: LogStub[] = [];
      if (Math.random() < 0.72) {
        const stubCount = Math.random() < 0.35 ? 2 : 1;
        for (let sb = 0; sb < stubCount; sb++) {
          const side = Math.random() < 0.5 ? 1 : -1;
          stubs.push({
            t: rand(0.24, 0.78),
            side,
            angle: side * rand(0.45, 1.05),
            len: rand(24, 52),
            width: rand(w1 * 0.48, w0 * 0.65),
          });
        }
      }
      return {
        x0,
        y0,
        x1,
        y1,
        bow: rand(-1, 1) * Math.min(24, len * 0.08),
        w0,
        w1,
        hue: rand(20, 32),
        sat: rand(14, 22),
        light: rand(12, 19),
        overWater,
        moss,
        stubs,
      };
    };

    // Occasional mossy log bridging across a narrower section of the stream (~65% chance).
    if (Math.random() < 0.65) {
      let bestPt: (typeof terrain.path)[number] | null = null;
      let bestW = Infinity;
      for (let k = 10; k < terrain.path.length - 10; k++) {
        const pt = terrain.path[k];
        if (pt.x < 0.55 || pt.x > wCells - 0.55 || pt.y < 0.55 || pt.y > hCells - 0.55) continue;
        // Skip right on top of a braid fork or cascade lip.
        if (terrain.braids.some((br) => pt.s > br.sStart && pt.s < br.sEnd)) continue;
        if (terrain.cascades.some((c) => Math.hypot(pt.x - c.x, pt.y - c.y) < 0.65)) continue;
        if (pt.halfW < bestW) {
          bestW = pt.halfW;
          bestPt = pt;
        }
      }
      if (bestPt && bestW < 1.35) {
        const nx = -bestPt.ty;
        const ny = bestPt.tx;
        const tilt = rand(-0.28, 0.28);
        const dirX = nx * Math.cos(tilt) - ny * Math.sin(tilt);
        const dirY = nx * Math.sin(tilt) + ny * Math.cos(tilt);
        // Walk outward in both directions until anchored firmly on both mossy banks.
        let rPos = bestPt.halfWL + 0.32;
        let rNeg = bestPt.halfWR + 0.32;
        for (let step = 0; step < 12; step++) {
          if (terrainDepthAt(terrain, bestPt.x + dirX * rPos, bestPt.y + dirY * rPos) > -0.14) rPos += 0.14;
          if (terrainDepthAt(terrain, bestPt.x - dirX * rNeg, bestPt.y - dirY * rNeg) > -0.14) rNeg += 0.14;
        }
        const x0 = (bestPt.x - dirX * rNeg) * cell;
        const y0 = h - (bestPt.y - dirY * rNeg) * cell;
        const x1 = (bestPt.x + dirX * rPos) * cell;
        const y1 = h - (bestPt.y + dirY * rPos) * cell;
        if (Math.hypot(x1 - x0, y1 - y0) < Math.min(w, h) * 0.68) {
          logs.push(makeLog(x0, y0, x1, y1, rand(18, 24), rand(13, 18), true));
        }
      }
    }

    // Water-jutting snag logs (1–2): anchored on a mossy bank and leaning partway into the stream.
    const wantSnags = Math.random() < 0.55 ? 2 : 1;
    for (let attempt = 0; attempt < 60 && logs.length < 1 + wantSnags; attempt++) {
      const px = rand(0.25, wCells - 0.25);
      const py = rand(0.25, hCells - 0.25);
      const elev = -terrainDepthAt(terrain, px, py);
      if (elev < 0.12 || elev > 0.42) continue;
      if (isOnEmergentBoulder(terrain, px, py, 0.2)) continue;
      const [gx, gy] = terrainDownhillAt(terrain, px, py);
      const ang = Math.atan2(-gy, gx) + rand(-0.65, 0.65);
      const lenPx = rand(125, 210);
      const x0 = px * cell;
      const y0 = h - py * cell;
      const x1 = x0 + Math.cos(ang) * lenPx;
      const y1 = y0 + Math.sin(ang) * lenPx;
      // Tip must actually reach into the water (and stay clear of existing logs).
      if (terrainDepthAt(terrain, x1 / cell, (h - y1) / cell) < 0.16) continue;
      if (logs.some((lg) => Math.hypot(x0 - lg.x0, y0 - lg.y0) < 190)) continue;
      logs.push(makeLog(x0, y0, x1, y1, rand(15, 22), rand(9, 14), true));
    }

    // Bankside fallen logs (2–4) resting across the mossy ravine floor.
    const wantBankLogs = Math.min(4, Math.max(2, Math.round(area / 320000)));
    let bankLogCount = 0;
    for (let attempt = 0; attempt < 90 && bankLogCount < wantBankLogs; attempt++) {
      const px = rand(0.2, wCells - 0.2);
      const py = rand(0.2, hCells - 0.2);
      const elev = -terrainDepthAt(terrain, px, py);
      if (elev < 0.16 || elev > 0.78) continue;
      if (isOnEmergentBoulder(terrain, px, py, 0.18)) continue;
      const ang = Math.random() * Math.PI * 2;
      const lenPx = rand(130, 235);
      const x0 = px * cell;
      const y0 = h - py * cell;
      const x1 = x0 + Math.cos(ang) * lenPx;
      const y1 = y0 + Math.sin(ang) * lenPx;
      // Keep both ends on dry mossy bank.
      if (terrainDepthAt(terrain, x1 / cell, (h - y1) / cell) > -0.08) continue;
      if (terrainDepthAt(terrain, (x0 + x1) * 0.5 / cell, (h - (y0 + y1) * 0.5) / cell) > -0.04) continue;
      if (logs.some((lg) => Math.hypot(x0 - lg.x0, y0 - lg.y0) < 180)) continue;
      logs.push(makeLog(x0, y0, x1, y1, rand(15, 22), rand(10, 15), false));
      bankLogCount++;
    }

    // 1. Fallen maple leaves scattered across the mossy ravine banks (off emergent mid-stream boulders).
    leaves = [];
    const wantLeaves = Math.min(80, Math.max(16, Math.round(area / 26000)));
    for (let i = 0; i < wantLeaves * 10 && leaves.length < wantLeaves; i++) {
      const px = Math.random() * wCells;
      const py = Math.random() * hCells;
      const elev = -terrainDepthAt(terrain, px, py);
      if (elev < 0.08 || isOnEmergentBoulder(terrain, px, py, 0.04)) continue;
      leaves.push({
        x: px * cell,
        y: h - py * cell,
        rot: Math.random() * Math.PI * 2,
        size: rand(12, 20),
        hue: 4 + 76 * Math.random() ** 1.6,
        sat: rand(46, 60),
        light: rand(36, 48),
        path: mapleLeaf(),
      });
    }

    // 2. Sculptural woodland fern clusters spaced cleanly along the moist lower-to-mid bank slopes.
    ferns = [];
    const wantFerns = Math.min(22, Math.max(8, Math.round(area / 75000)));
    const fernMinDist = 115; // CSS px
    for (let attempt = 0; attempt < wantFerns * 24 && ferns.length < wantFerns; attempt++) {
      const px = rand(-0.1, wCells + 0.1);
      const py = rand(-0.1, hCells + 0.1);
      const elev = -terrainDepthAt(terrain, px, py);
      if (elev < 0.04 || elev > 0.78) continue;
      if (isOnEmergentBoulder(terrain, px, py, 0.10)) continue;

      const sx = px * cell;
      const sy = h - py * cell;
      let tooClose = false;
      for (const existing of ferns) {
        if (Math.hypot(sx - existing.x, sy - existing.y) < fernMinDist) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      // Orient primary fronds downhill toward the stream (stage y down = flip gy).
      const [gx, gy] = terrainDownhillAt(terrain, px, py);
      const baseAngle = Math.atan2(-gy, gx);

      const frondCount = Math.floor(rand(3, 6));
      const fronds: FernFrond[] = [];
      for (let f = 0; f < frondCount; f++) {
        const spread = (f / Math.max(1, frondCount - 1) - 0.5) * 2.6 + rand(-0.22, 0.22);
        const archSign = spread >= 0 ? 1 : -1;
        fronds.push({
          angle: baseAngle + spread,
          length: rand(58, 114),
          width: rand(20, 34),
          curve: archSign * rand(0.24, 0.46),
          pinnae: Math.floor(rand(7, 10)),
          hue: rand(92, 124),
          light: rand(27, 43),
        });
      }
      ferns.push({ x: sx, y: sy, phase: Math.random() * Math.PI * 2, fronds });
    }

    // 3. Overhanging Pacific Northwest vine-maple trees: multi-depth recursive woody branches
    //    (bare primary & secondary limbs forking into fine twigs and terminal stems, with radiating
    //    green maple-leaf clusters strictly on the furthest two depths).
    canopy = [];
    const wantCanopy = Math.min(7, Math.max(3, Math.round(area / 240000)));
    const canopyMinDist = 260;
    for (let attempt = 0; attempt < wantCanopy * 24 && canopy.length < wantCanopy; attempt++) {
      const px = rand(-0.35, wCells + 0.35);
      const py = rand(-0.35, hCells + 0.35);
      const elev = -terrainDepthAt(terrain, px, py);
      if (elev < 0.44) continue;
      if (isOnEmergentBoulder(terrain, px, py, 0.2)) continue;

      const bx = px * cell;
      const by = h - py * cell;
      if (canopy.some((existing) => Math.hypot(bx - existing.x, by - existing.y) < canopyMinDist)) continue;

      const [gx, gy] = terrainDownhillAt(terrain, px, py);
      const baseAng = Math.atan2(-gy, gx);

      const maxDepth = 3; // depths 0, 1 = bare woody limbs; depths 2, 3 = leafy twigs & terminal stems
      const branches: CanopyBranch[] = [];
      const boughLeaves: CanopyLeaf[] = [];

      const addRosette = (hx: number, hy: number, dirAng: number, scaleBias: number, sway: number, isTip: boolean) => {
        const hlx = (bx + hx) / cell;
        const hly = (h - (by + hy)) / cell;
        if (terrainDepthAt(terrain, hlx, hly) > 0.40) return;
        const leafCount = isTip ? Math.floor(rand(4, 7)) : Math.floor(rand(3, 5));
        const ringOffset = dirAng + rand(-0.35, 0.35);
        for (let k = 0; k < leafCount; k++) {
          const leafDir = ringOffset + (k / leafCount) * Math.PI * 2 + rand(-0.18, 0.18);
          const tier: 0 | 1 | 2 = k === 0 ? 0 : k === leafCount - 1 ? 2 : 1;
          const turningAutumn = tier === 2 && Math.random() < 0.10;
          const size = (tier === 0 ? rand(32, 46) : tier === 1 ? rand(28, 40) : rand(24, 34)) * scaleBias;
          const stemReach = 0.86 * size;
          const ox = hx + Math.cos(leafDir) * stemReach;
          const oy = hy + Math.sin(leafDir) * stemReach;
          const clx = (bx + ox) / cell;
          const cly = (h - (by + oy)) / cell;
          if (terrainDepthAt(terrain, clx, cly) > 0.48) continue;
          boughLeaves.push({
            ox,
            oy,
            rot: leafDir + Math.PI * 0.5,
            size,
            tier,
            phase: Math.random() * Math.PI * 2,
            sway,
            hue: turningAutumn ? rand(38, 56) : tier === 2 ? rand(68, 90) : tier === 1 ? rand(86, 108) : rand(104, 126),
            sat: turningAutumn ? rand(50, 66) : tier === 2 ? rand(48, 64) : tier === 1 ? rand(42, 56) : rand(34, 48),
            light: turningAutumn ? rand(38, 48) : tier === 2 ? rand(36, 48) : tier === 1 ? rand(26, 36) : rand(16, 24),
            path: mapleLeaf(),
          });
        }
      };

      const evalQuad = (
        x0: number,
        y0: number,
        cx: number,
        cy: number,
        x1: number,
        y1: number,
        u: number,
      ) => {
        const inv = 1 - u;
        const x = inv * inv * x0 + 2 * inv * u * cx + u * u * x1;
        const y = inv * inv * y0 + 2 * inv * u * cy + u * u * y1;
        const dtx = 2 * inv * (cx - x0) + 2 * u * (x1 - cx);
        const dty = 2 * inv * (cy - y0) + 2 * u * (y1 - cy);
        return { x, y, ang: Math.atan2(dty, dtx) };
      };

      const growBranch = (
        x0: number,
        y0: number,
        ang: number,
        len: number,
        w0: number,
        depth: number,
        sway0: number,
      ) => {
        const x1 = x0 + Math.cos(ang) * len;
        const y1 = y0 + Math.sin(ang) * len;
        const lx = (bx + x1) / cell;
        const ly = (h - (by + y1)) / cell;
        if (terrainDepthAt(terrain, lx, ly) > 0.42) return;

        const perpX = -Math.sin(ang);
        const perpY = Math.cos(ang);
        const bend = rand(-0.22, 0.22) * len;
        const cx = 0.5 * (x0 + x1) + perpX * bend;
        const cy = 0.5 * (y0 + y1) + perpY * bend;
        const w1 = Math.max(1.2, w0 * (depth < 2 ? rand(0.58, 0.70) : rand(0.52, 0.65)));
        const sway1 = Math.min(1, sway0 + (1 - sway0) * (depth === 0 ? 0.34 : depth === 1 ? 0.45 : depth === 2 ? 0.65 : 1.0));

        branches.push({ x0, y0, cx, cy, x1, y1, w0, w1, depth, sway0, sway1 });

        // Terminal depth (depth === maxDepth): slender leaf-bearing stem ending in a radiating maple-leaf rosette.
        if (depth >= maxDepth) {
          addRosette(x1, y1, ang, 0.96, sway1, true);
          return;
        }

        // Second-furthest depth (depth === maxDepth - 1): fork into 2 terminal stems + an optional mid-stem rosette.
        if (depth === maxDepth - 1) {
          const forkSpread = rand(0.42, 0.72);
          for (const side of [-1, 1]) {
            const childAng = ang + side * forkSpread + rand(-0.14, 0.14);
            growBranch(x1, y1, childAng, len * rand(0.62, 0.80), w1, depth + 1, sway1);
          }
          if (Math.random() < 0.55) {
            const u = rand(0.45, 0.72);
            const pt = evalQuad(x0, y0, cx, cy, x1, y1, u);
            const side = Math.random() < 0.5 ? 1 : -1;
            const stemAng = pt.ang + side * rand(0.55, 0.95);
            const stemLen = rand(34, 52);
            const sx1 = pt.x + Math.cos(stemAng) * stemLen;
            const sy1 = pt.y + Math.sin(stemAng) * stemLen;
            const sSway0 = sway0 + (sway1 - sway0) * u;
            const sSway1 = Math.min(1, sSway0 + 0.25);
            branches.push({
              x0: pt.x,
              y0: pt.y,
              cx: 0.5 * (pt.x + sx1) - Math.sin(stemAng) * side * 3,
              cy: 0.5 * (pt.y + sy1) + Math.cos(stemAng) * side * 3,
              x1: sx1,
              y1: sy1,
              w0: Math.max(1.8, w1 * 0.85),
              w1: 1.2,
              depth: maxDepth,
              sway0: sSway0,
              sway1: sSway1,
            });
            addRosette(sx1, sy1, stemAng, 0.84, sSway1, false);
          }
          return;
        }

        // Inner woody depths (depth 0 & 1): bare woody branches with multiple forking points (no leaves here!).
        // 1) Lateral side branch forking off mid-limb.
        const latCount = depth === 0 ? Math.floor(rand(1, 3)) : 1;
        for (let lc = 0; lc < latCount; lc++) {
          const u = depth === 0 ? 0.42 + lc * 0.28 + rand(-0.06, 0.06) : rand(0.45, 0.72);
          const pt = evalQuad(x0, y0, cx, cy, x1, y1, u);
          const side = lc % 2 === 0 ? 1 : -1;
          const childAng = pt.ang + side * rand(0.48, 0.85);
          const childW = w0 + (w1 - w0) * u;
          const childSway = sway0 + (sway1 - sway0) * u;
          growBranch(pt.x, pt.y, childAng, len * rand(0.66, 0.84), childW * 0.78, depth + 1, childSway);
        }

        // 2) Bifurcating Y-fork at the limb tip.
        const tipSpread = depth === 0 ? rand(0.32, 0.56) : rand(0.38, 0.66);
        for (const side of [-1, 1]) {
          const childAng = ang + side * tipSpread + rand(-0.12, 0.12);
          growBranch(x1, y1, childAng, len * rand(0.70, 0.88), w1 * rand(0.88, 1.0), depth + 1, sway1);
        }
      };

      // 2–3 primary woody boughs radiating cleanly from a grounded tree trunk on the upper bank.
      const primaryCount = Math.floor(rand(2, 4));
      const trunkR = rand(20, 30);
      for (let br = 0; br < primaryCount; br++) {
        const frac = primaryCount === 1 ? 0 : br / (primaryCount - 1) - 0.5;
        const fanSpan = primaryCount === 3 ? 1.85 : 1.15;
        const ang = baseAng + frac * fanSpan + rand(-0.18, 0.18);
        growBranch(0, 0, ang, rand(118, 172), rand(13, 18), 0, 0);
      }

      if (boughLeaves.length) {
        boughLeaves.sort((a, b) => a.tier - b.tier);
        canopy.push({
          x: bx,
          y: by,
          phase: Math.random() * Math.PI * 2,
          trunkR,
          trunkSeed: Math.random() * 100,
          trunkHue: rand(22, 30),
          trunkLight: rand(11, 16),
          trunkMossAng: rand(0, Math.PI * 2),
          branches,
          leaves: boughLeaves,
        });
      }
    }
  };

  const drawFrond = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    f: FernFrond,
    sway: number,
    isShadow: boolean,
    day: number,
  ) => {
    const ang = f.angle + sway;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const px = -sa;
    const py = ca;

    ctx.beginPath();
    for (let i = 1; i <= f.pinnae; i++) {
      const u = i / (f.pinnae + 1);
      const bend = f.curve * u * u * f.length;
      const sx = x + ca * (u * f.length) + px * bend;
      const sy = y + sa * (u * f.length) + py * bend;
      // Local unit tangent & normal along the quadratic arch (x=u*L, y=curve*u^2*L) so pinnae follow the curve!
      const slope = 2 * f.curve * u;
      const invLen = 1 / Math.hypot(1, slope);
      const ltx = (ca + px * slope) * invLen;
      const lty = (sa + py * slope) * invLen;
      const lnx = -lty;
      const lny = ltx;

      const leafW = f.width * Math.sin(u * Math.PI) * (1.14 - 0.32 * u);
      const leafL = (f.length / f.pinnae) * 0.68;
      for (const s of [-1, 1]) {
        const tx = sx + lnx * s * leafW + ltx * leafL * 0.55;
        const ty = sy + lny * s * leafW + lty * leafL * 0.55;
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(
          sx + lnx * s * leafW * 0.52 + ltx * leafL * 0.98,
          sy + lny * s * leafW * 0.52 + lty * leafL * 0.98,
          tx,
          ty,
        );
        ctx.quadraticCurveTo(
          sx + lnx * s * leafW * 0.52 - ltx * leafL * 0.45,
          sy + lny * s * leafW * 0.52 - lty * leafL * 0.45,
          sx,
          sy,
        );
      }
    }
    if (!isShadow) {
      const light = f.light * (0.3 + 0.7 * day);
      const sat = 44 * (0.55 + 0.45 * day);
      ctx.fillStyle = `hsl(${f.hue} ${sat}% ${light}%)`;
    }
    ctx.fill();

    if (!isShadow) {
      // Exact quadratic Bezier matching (u * L, curve * u^2 * L) has control point at (0.5 * L, 0).
      ctx.beginPath();
      ctx.moveTo(x, y);
      const tipBend = f.curve * f.length;
      ctx.quadraticCurveTo(
        x + ca * f.length * 0.5,
        y + sa * f.length * 0.5,
        x + ca * f.length + px * tipBend,
        y + sa * f.length + py * tipBend,
      );
      ctx.strokeStyle = `hsl(${f.hue - 6} ${38 * (0.55 + 0.45 * day)}% ${(f.light + 9) * (0.3 + 0.7 * day)}%)`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  };

  const drawRootCluster = (ctx: CanvasRenderingContext2D, r: TreeRootCluster, day: number, weight: number) => {
    const light = r.light * (0.30 + 0.70 * day);
    const sat = 20 * (0.55 + 0.45 * day);

    const sampleStrand = (s: RootStrand, t: number) => {
      const n = s.pts.length;
      const clamped = Math.max(0, Math.min(1, t));
      const scaled = clamped * (n - 1);
      const i = Math.min(n - 2, Math.floor(scaled));
      const u = scaled - i;
      const u2 = u * u;
      const u3 = u2 * u;
      const p0 = s.pts[Math.max(0, i - 1)];
      const p1 = s.pts[i];
      const p2 = s.pts[i + 1];
      const p3 = s.pts[Math.min(n - 1, i + 2)];

      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * u +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * u2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * u3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * u +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * u2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * u3);
      const dx =
        0.5 *
        ((-p0.x + p2.x) +
          2 * (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * u +
          3 * (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * u2);
      const dy =
        0.5 *
        ((-p0.y + p2.y) +
          2 * (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * u +
          3 * (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * u2);
      const len = Math.hypot(dx, dy) || 1;
      const tx = dx / len;
      const ty = dy / len;
      return {
        x,
        y,
        nx: -ty,
        ny: tx,
        hw: 0.5 * (s.wStart + (s.wEnd - s.wStart) * clamped),
      };
    };

    const buildStrandPath = (s: RootStrand, ox: number, oy: number) => {
      const segs = 14;
      const capSteps = 4;
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const p = sampleStrand(s, i / segs);
        const px = p.x + p.nx * p.hw + ox;
        const py = p.y + p.ny * p.hw + oy;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      // Rounded tip cap at t = 1.
      const end = sampleStrand(s, 1);
      const endAng = Math.atan2(end.ny, end.nx);
      for (let c = 1; c < capSteps; c++) {
        const a = endAng - (c / capSteps) * Math.PI;
        ctx.lineTo(end.x + Math.cos(a) * end.hw + ox, end.y + Math.sin(a) * end.hw + oy);
      }
      for (let i = segs; i >= 0; i--) {
        const p = sampleStrand(s, i / segs);
        ctx.lineTo(p.x - p.nx * p.hw + ox, p.y - p.ny * p.hw + oy);
      }
      // Rounded base cap at t = 0.
      const start = sampleStrand(s, 0);
      const startAng = Math.atan2(-start.ny, -start.nx);
      for (let c = 1; c < capSteps; c++) {
        const a = startAng - (c / capSteps) * Math.PI;
        ctx.lineTo(start.x + Math.cos(a) * start.hw + ox, start.y + Math.sin(a) * start.hw + oy);
      }
      ctx.closePath();
    };

    // 1) Crisp flat drop shadow beneath roots.
    ctx.fillStyle = `rgba(2, 10, 6, ${(0.18 + 0.16 * day) * weight})`;
    for (const s of r.strands) {
      buildStrandPath(s, 5, 6);
      ctx.fill();
    }

    // 2) Flat dark tapered root silhouette + shape-conforming scalloped moss blankets (matching fallen logs).
    const barkStyle = `hsl(${r.hue} ${sat}% ${light}%)`;
    for (const s of r.strands) {
      ctx.fillStyle = barkStyle;
      buildStrandPath(s, 0, 0);
      ctx.fill();

      if (!s.moss.length) continue;
      ctx.save();
      buildStrandPath(s, 0, 0);
      ctx.clip();
      for (const m of s.moss) {
        const segs = 10;
        ctx.beginPath();
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const p = sampleStrand(s, m.t0 + (m.t1 - m.t0) * u);
          const ox = p.x + p.nx * p.hw * m.side * 1.18;
          const oy = p.y + p.ny * p.hw * m.side * 1.18;
          if (i === 0) ctx.moveTo(ox, oy);
          else ctx.lineTo(ox, oy);
        }
        for (let i = segs; i >= 0; i--) {
          const u = i / segs;
          const p = sampleStrand(s, m.t0 + (m.t1 - m.t0) * u);
          const taper = Math.sin(u * Math.PI);
          const scallop =
            0.72 + 0.28 * Math.sin(u * Math.PI * 5 + m.phase) + 0.14 * Math.sin(u * Math.PI * 9 - m.phase * 1.4);
          const acrossPos = m.side * (1.05 - 2.0 * m.reach * Math.pow(taper, 0.65) * scallop);
          ctx.lineTo(p.x + p.nx * p.hw * acrossPos, p.y + p.ny * p.hw * acrossPos);
        }
        ctx.closePath();
        ctx.fillStyle = `hsl(${m.hue} ${44 * (0.55 + 0.45 * day)}% ${m.light * (0.30 + 0.70 * day)}%)`;
        ctx.fill();
      }
      ctx.restore();
    }
  };

  const drawFallenLog = (ctx: CanvasRenderingContext2D, lg: FallenLog, day: number, weight: number) => {
    const dx = lg.x1 - lg.x0;
    const dy = lg.y1 - lg.y0;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty;
    const ny = tx;

    const ptAt = (t: number) => {
      const bend = 4 * t * (1 - t) * lg.bow;
      return {
        x: lg.x0 + dx * t + nx * bend,
        y: lg.y0 + dy * t + ny * bend,
        w: lg.w0 + (lg.w1 - lg.w0) * t,
      };
    };

    const buildTrunkPath = (ox: number, oy: number, widthScale = 1) => {
      const segs = 8;
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const p = ptAt(i / segs);
        const px = p.x + nx * p.w * widthScale + ox;
        const py = p.y + ny * p.w * widthScale + oy;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      for (let i = segs; i >= 0; i--) {
        const p = ptAt(i / segs);
        ctx.lineTo(p.x - nx * p.w * widthScale + ox, p.y - ny * p.w * widthScale + oy);
      }
      ctx.closePath();
    };

    const shOff = lg.overWater ? { x: 11, y: 15 } : { x: 5, y: 7 };
    const barkLight = lg.light * (0.30 + 0.70 * day);
    const barkSat = lg.sat * (0.55 + 0.45 * day);

    // 1) Drop shadow (deeper offset when spanning or jutting over water).
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(2, 14, 10, ${(lg.overWater ? 0.16 + 0.14 * day : 0.14 + 0.16 * day) * weight})`;
    buildTrunkPath(shOff.x, shOff.y, 1.02);
    ctx.fill();
    ctx.lineCap = 'round';
    ctx.strokeStyle = ctx.fillStyle;
    for (const sb of lg.stubs) {
      const base = ptAt(sb.t);
      const ang = Math.atan2(ty, tx) + sb.angle;
      ctx.lineWidth = sb.width * 1.5;
      ctx.beginPath();
      ctx.moveTo(base.x + shOff.x, base.y + shOff.y);
      ctx.lineTo(base.x + Math.cos(ang) * sb.len + shOff.x, base.y + Math.sin(ang) * sb.len + shOff.y);
      ctx.stroke();
    }

    // 2) Broken branch stubs.
    ctx.globalAlpha = weight;
    ctx.strokeStyle = `hsl(${lg.hue} ${barkSat}% ${barkLight * 0.92}%)`;
    for (const sb of lg.stubs) {
      const base = ptAt(sb.t);
      const ang = Math.atan2(ty, tx) + sb.angle;
      ctx.lineWidth = sb.width * 1.45;
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(base.x + Math.cos(ang) * sb.len, base.y + Math.sin(ang) * sb.len);
      ctx.stroke();
    }

    // 3) Clean flat-vector dark trunk body (no bark texture lines or highlight bands).
    ctx.fillStyle = `hsl(${lg.hue} ${barkSat}% ${barkLight}%)`;
    buildTrunkPath(0, 0, 1);
    ctx.fill();

    // 4) Trunk-conforming scalloped moss blankets clipped cleanly to the log's curved silhouette.
    ctx.save();
    buildTrunkPath(0, 0, 1);
    ctx.clip();
    for (const m of lg.moss) {
      const segs = 10;
      ctx.beginPath();
      // Outer edge hugs the trunk side cleanly (clipped to the exact log silhouette).
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const p = ptAt(m.t0 + (m.t1 - m.t0) * u);
        const ox = p.x + nx * p.w * m.side * 1.15;
        const oy = p.y + ny * p.w * m.side * 1.15;
        if (i === 0) ctx.moveTo(ox, oy);
        else ctx.lineTo(ox, oy);
      }
      // Inner edge ripples organically across the trunk with smooth scalloped lobes, tapering at both ends.
      for (let i = segs; i >= 0; i--) {
        const u = i / segs;
        const p = ptAt(m.t0 + (m.t1 - m.t0) * u);
        const taper = Math.sin(u * Math.PI);
        const scallop = 0.72 + 0.28 * Math.sin(u * Math.PI * 5 + m.phase) + 0.14 * Math.sin(u * Math.PI * 9 - m.phase * 1.4);
        // Offset from trunk edge inward across width (-1 -> +1).
        const acrossPos = m.side * (1.05 - 2.0 * m.reach * Math.pow(taper, 0.65) * scallop);
        ctx.lineTo(p.x + nx * p.w * acrossPos, p.y + ny * p.w * acrossPos);
      }
      ctx.closePath();
      ctx.fillStyle = `hsl(${m.hue} ${44 * (0.55 + 0.45 * day)}% ${m.light * (0.30 + 0.70 * day)}%)`;
      ctx.fill();
    }
    ctx.restore();
  };

  return {
    resize: rebuild,
    draw(ctx: CanvasRenderingContext2D, dpr: number, t: number, weight: number, day: number) {
      if (weight < 0.003) return;
      if (!leaves.length && !ferns.length) rebuild();

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 1. Gnarled tree roots gripping the banks and reaching down to the water's edge.
      ctx.globalAlpha = weight;
      for (const r of roots) drawRootCluster(ctx, r, day, weight);

      // 2. Fallen maple leaves resting on the mossy banks.
      const shadowA = (0.1 + 0.16 * day) * weight;
      ctx.fillStyle = `rgba(0, 12, 8, ${shadowA})`;
      for (const l of leaves) {
        ctx.save();
        ctx.translate(l.x + 3.5, l.y + 4.5);
        ctx.rotate(l.rot);
        ctx.scale(l.size, l.size);
        ctx.fill(l.path);
        ctx.restore();
      }
      ctx.globalAlpha = weight;
      for (const l of leaves) {
        const light = l.light * (0.42 + 0.58 * day);
        const sat = l.sat * (0.55 + 0.45 * day);
        ctx.save();
        ctx.translate(l.x, l.y);
        ctx.rotate(l.rot);
        ctx.scale(l.size, l.size);
        ctx.fillStyle = `hsl(${l.hue} ${sat}% ${light}%)`;
        ctx.fill(l.path);
        ctx.restore();
      }

      // 3. Fallen mossy logs (bankside, water-jutting snags, and occasional bridging log).
      for (const lg of logs) drawFallenLog(ctx, lg, day, weight);

      // 4. Swaying woodland ferns along both mossy banks (shadows first, then fronds).
      ctx.globalAlpha = 1;
      ctx.fillStyle = `rgba(2, 16, 10, ${(0.12 + 0.18 * day) * weight})`;
      for (const cluster of ferns) {
        const baseSway = 0.045 * Math.sin(t * 1.15 + cluster.phase) + 0.02 * Math.sin(t * 2.1 + cluster.phase * 1.7);
        for (let i = 0; i < cluster.fronds.length; i++) {
          drawFrond(ctx, cluster.x + 5, cluster.y + 7, cluster.fronds[i], baseSway + 0.015 * Math.sin(t * 1.6 + i), true, day);
        }
      }
      ctx.globalAlpha = weight;
      for (const cluster of ferns) {
        const baseSway = 0.045 * Math.sin(t * 1.15 + cluster.phase) + 0.02 * Math.sin(t * 2.1 + cluster.phase * 1.7);
        for (let i = 0; i < cluster.fronds.length; i++) {
          drawFrond(ctx, cluster.x, cluster.y, cluster.fronds[i], baseSway + 0.015 * Math.sin(t * 1.6 + i), false, day);
        }
      }

      // 5. Overhanging vine-maple trees: shadows -> trunks + multi-depth woody limbs & stems -> all maple leaves on top.
      const buildTrunkBlob = (cx: number, cy: number, r: number, seed: number) => {
        const pts = 18;
        ctx.beginPath();
        for (let i = 0; i <= pts; i++) {
          const a = (i / pts) * Math.PI * 2;
          const rad =
            r * (1 + 0.13 * Math.sin(3 * a + seed) + 0.08 * Math.sin(5 * a - seed * 1.4) + 0.05 * Math.cos(7 * a + seed * 0.7));
          const px = cx + Math.cos(a) * rad;
          const py = cy + Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      };

      ctx.globalAlpha = 1;
      const shCol = `rgba(2, 14, 10, ${(0.13 + 0.14 * day) * weight})`;
      ctx.fillStyle = shCol;
      ctx.strokeStyle = shCol;
      ctx.lineCap = 'round';
      for (const b of canopy) {
        const bsx = Math.sin(t * 0.62 + b.phase) * 3.8;
        const bsy = Math.cos(t * 0.48 + b.phase * 1.3) * 2.8;
        // Grounded trunk drop shadow.
        buildTrunkBlob(b.x + 10, b.y + 13, b.trunkR * 1.06, b.trunkSeed);
        ctx.fill();
        // Branch shadows (locked to parent fork sway so joints never detach).
        for (const br of b.branches) {
          const swMid = 0.5 * (br.sway0 + br.sway1);
          ctx.lineWidth = 0.55 * (br.w0 + br.w1);
          ctx.beginPath();
          ctx.moveTo(b.x + br.x0 + bsx * br.sway0 + 14, b.y + br.y0 + bsy * br.sway0 + 18);
          ctx.quadraticCurveTo(
            b.x + br.cx + bsx * swMid + 14,
            b.y + br.cy + bsy * swMid + 18,
            b.x + br.x1 + bsx * br.sway1 + 14,
            b.y + br.y1 + bsy * br.sway1 + 18,
          );
          ctx.stroke();
        }
        // Leaf shadows.
        for (const lf of b.leaves) {
          if (lf.tier === 2) continue;
          const flutter = 0.045 * Math.sin(t * 1.35 + lf.phase);
          ctx.save();
          ctx.translate(b.x + lf.ox + bsx * lf.sway + 16, b.y + lf.oy + bsy * lf.sway + 22);
          ctx.rotate(lf.rot + flutter);
          ctx.scale(lf.size, lf.size);
          ctx.fill(lf.path);
          ctx.restore();
        }
      }

      ctx.globalAlpha = weight * 0.98;
      const woodColor = `hsl(25 ${18 * (0.55 + 0.45 * day)}% ${13 * (0.28 + 0.72 * day)}%)`;
      const twigColor = `hsl(36 ${20 * (0.55 + 0.45 * day)}% ${16 * (0.28 + 0.72 * day)}%)`;
      const stemColor = `hsl(76 ${30 * (0.55 + 0.45 * day)}% ${21 * (0.28 + 0.72 * day)}%)`;
      // Pass 1: grounded mossy trunks & all woody limbs, twigs, and stems across every tree.
      ctx.lineCap = 'round';
      for (const b of canopy) {
        const bsx = Math.sin(t * 0.62 + b.phase) * 3.8;
        const bsy = Math.cos(t * 0.48 + b.phase * 1.3) * 2.8;
        // Grounded dark woody trunk base with subtle clipped moss collar.
        ctx.fillStyle = `hsl(${b.trunkHue} ${18 * (0.55 + 0.45 * day)}% ${b.trunkLight * (0.28 + 0.72 * day)}%)`;
        buildTrunkBlob(b.x, b.y, b.trunkR, b.trunkSeed);
        ctx.fill();
        ctx.save();
        buildTrunkBlob(b.x, b.y, b.trunkR, b.trunkSeed);
        ctx.clip();
        const mx = b.x + Math.cos(b.trunkMossAng) * b.trunkR * 0.55;
        const my = b.y + Math.sin(b.trunkMossAng) * b.trunkR * 0.55;
        ctx.fillStyle = `hsl(102 ${42 * (0.55 + 0.45 * day)}% ${30 * (0.28 + 0.72 * day)}%)`;
        buildTrunkBlob(mx, my, b.trunkR * 0.78, b.trunkSeed + 19.3);
        ctx.fill();
        ctx.restore();

        for (const br of b.branches) {
          const swMid = 0.5 * (br.sway0 + br.sway1);
          const p0x = b.x + br.x0 + bsx * br.sway0;
          const p0y = b.y + br.y0 + bsy * br.sway0;
          const pcx = b.x + br.cx + bsx * swMid;
          const pcy = b.y + br.cy + bsy * swMid;
          const p1x = b.x + br.x1 + bsx * br.sway1;
          const p1y = b.y + br.y1 + bsy * br.sway1;
          ctx.strokeStyle = br.depth <= 1 ? woodColor : br.depth === 2 ? twigColor : stemColor;
          const segs = 4;
          let prevX = p0x;
          let prevY = p0y;
          for (let s = 1; s <= segs; s++) {
            const u = s / segs;
            const inv = 1 - u;
            const nx = inv * inv * p0x + 2 * inv * u * pcx + u * u * p1x;
            const ny = inv * inv * p0y + 2 * inv * u * pcy + u * u * p1y;
            ctx.lineWidth = br.w0 + (br.w1 - br.w0) * ((s - 0.5) / segs);
            ctx.beginPath();
            ctx.moveTo(prevX, prevY);
            ctx.lineTo(nx, ny);
            ctx.stroke();
            prevX = nx;
            prevY = ny;
          }
        }
      }

      // Pass 2: all vine-maple leaves rendered cleanly above all branches (sorted shaded -> mid -> sunlit).
      for (const b of canopy) {
        const bsx = Math.sin(t * 0.62 + b.phase) * 3.8;
        const bsy = Math.cos(t * 0.48 + b.phase * 1.3) * 2.8;
        for (const lf of b.leaves) {
          const flutter = (lf.tier === 2 ? 0.06 : lf.tier === 1 ? 0.045 : 0.04) * Math.sin(t * 1.45 + lf.phase);
          ctx.save();
          ctx.translate(b.x + lf.ox + bsx * lf.sway, b.y + lf.oy + bsy * lf.sway);
          ctx.rotate(lf.rot + flutter);
          ctx.scale(lf.size, lf.size);
          ctx.fillStyle = `hsl(${lf.hue} ${lf.sat * (0.55 + 0.45 * day)}% ${lf.light * (0.28 + 0.72 * day)}%)`;
          ctx.fill(lf.path);
          ctx.restore();
        }
      }

      ctx.restore();
    },
  };
}
