import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createForestTerrain,
  terrainDepthAt,
  terrainFlowAt,
  terrainRapidsAt,
  viewportMouths,
  wrapTerrainStage,
} from './forestTerrain.ts';

const CELL = 220;
const SIZE = { w: 1440, h: 900 };

test('createForestTerrain carves a continuous wet stream between two dry mossy banks', () => {
  const t = createForestTerrain(CELL, 0.4, SIZE);
  assert.ok(t.gw >= 96 && t.gh >= 96);
  assert.equal(t.packed.length, t.gw * t.gh * 4);

  // Verify both wet cells and dry bank cells exist in healthy proportions.
  let wet = 0;
  let dry = 0;
  for (let i = 0; i < t.depth.length; i++) {
    if (t.depth[i] > 0) wet++;
    else dry++;
  }
  const wetFrac = wet / (wet + dry);
  assert.ok(wetFrac > 0.12 && wetFrac < 0.72, `expected narrow-to-moderate wet stream fraction (got ${wetFrac.toFixed(2)})`);

  // Verify connected navigable wet passage from upstream mouth to downstream mouth via BFS!
  const startI = Math.max(0, Math.min(t.gw - 1, Math.round((t.upstreamMouth.x / t.wCells) * (t.gw - 1))));
  const startJ = Math.max(0, Math.min(t.gh - 1, Math.round((t.upstreamMouth.y / t.hCells) * (t.gh - 1))));
  const endI = Math.max(0, Math.min(t.gw - 1, Math.round((t.downstreamMouth.x / t.wCells) * (t.gw - 1))));
  const endJ = Math.max(0, Math.min(t.gh - 1, Math.round((t.downstreamMouth.y / t.hCells) * (t.gh - 1))));

  // Seed BFS from a small wet neighborhood around the upstream mouth.
  const visited = new Uint8Array(t.gw * t.gh);
  const queue: number[] = [];
  for (let dj = -4; dj <= 4; dj++) {
    for (let di = -4; di <= 4; di++) {
      const i = startI + di;
      const j = startJ + dj;
      if (i >= 0 && i < t.gw && j >= 0 && j < t.gh) {
        const idx = j * t.gw + i;
        if (t.depth[idx] > 0.04 && !visited[idx]) {
          visited[idx] = 1;
          queue.push(idx);
        }
      }
    }
  }
  assert.ok(queue.length > 0, 'upstream mouth should have wet cells');

  let reached = false;
  for (let head = 0; head < queue.length; head++) {
    const idx = queue[head];
    const i = idx % t.gw;
    const j = Math.floor(idx / t.gw);
    if (Math.hypot(i - endI, j - endJ) <= 6) {
      reached = true;
      break;
    }
    for (const [ni, nj] of [
      [i - 1, j],
      [i + 1, j],
      [i, j - 1],
      [i, j + 1],
    ]) {
      if (ni >= 0 && ni < t.gw && nj >= 0 && nj < t.gh) {
        const nIdx = nj * t.gw + ni;
        if (!visited[nIdx] && t.depth[nIdx] > 0.04) {
          visited[nIdx] = 1;
          queue.push(nIdx);
        }
      }
    }
  }
  assert.ok(reached, 'stream must remain continuously navigable from upstream mouth to downstream mouth around all emergent boulders');
});

test('stream-function flow is zero on dry banks/emergent boulders and flows downstream in water', () => {
  const t = createForestTerrain(CELL, -0.5, SIZE);

  let downstreamFlowCells = 0;
  let totalWet = 0;
  for (let j = 2; j < t.gh - 2; j++) {
    for (let i = 2; i < t.gw - 2; i++) {
      const idx = j * t.gw + i;
      if (t.depth[idx] <= 0) {
        assert.equal(t.vx[idx], 0, 'dry bank/boulder cell must have zero vx');
        assert.equal(t.vy[idx], 0, 'dry bank/boulder cell must have zero vy');
      } else {
        totalWet++;
        if (t.vx[idx] * t.dir[0] + t.vy[idx] * t.dir[1] > 0.01) downstreamFlowCells++;
      }
    }
  }
  assert.ok(downstreamFlowCells / Math.max(1, totalWet) > 0.85, 'vast majority of wet cells should flow downstream');

  // Emergent boulders are stamped dry (depth <= 0) and create nearby rapids collars.
  for (const em of t.emergent) {
    assert.ok(terrainDepthAt(t, em.x, em.y) <= 0, 'emergent boulder center should be above water (depth <= 0)');
  }
  // Check rapids values are bounded [0, 1].
  for (let i = 0; i < t.rapids.length; i++) {
    assert.ok(t.rapids[i] >= 0 && t.rapids[i] <= 1);
  }
  assert.ok(terrainRapidsAt(t, t.upstreamMouth.x, t.upstreamMouth.y) >= 0);
  const [vx, vy] = terrainFlowAt(t, t.upstreamMouth.x, t.upstreamMouth.y);
  assert.ok(Number.isFinite(vx) && Number.isFinite(vy));
});

test('wrapTerrainStage wraps upstream and downstream exits cleanly to the opposite open mouth', () => {
  const t = createForestTerrain(CELL, 0.3, SIZE);
  const marginPx = 120;

  // Inside viewport -> null.
  const midPt = t.path[Math.floor(t.path.length / 2)];
  const midStageX = Math.max(50, Math.min(SIZE.w - 50, midPt.x * CELL));
  const midStageY = Math.max(50, Math.min(SIZE.h - 50, SIZE.h - midPt.y * CELL));
  assert.equal(wrapTerrainStage(t, CELL, midStageX, midStageY, SIZE.w, SIZE.h, marginPx), null);

  // Exit upstream -> wraps to downstream mouth virtual corridor, wet, and no immediate re-wrap (zero ping-pong).
  const upOutX = t.upstreamMouth.x - t.upstreamMouth.tx * 1.4;
  const upOutY = t.upstreamMouth.y - t.upstreamMouth.ty * 1.4;
  assert.ok(terrainDepthAt(t, upOutX, upOutY) > 0.3, 'off-screen upstream corridor must stay wet so fish swim cleanly out');
  const upStageX = upOutX * CELL;
  const upStageY = SIZE.h - upOutY * CELL;
  const jumpDown = wrapTerrainStage(t, CELL, upStageX, upStageY, SIZE.w, SIZE.h, marginPx);
  assert.ok(jumpDown !== null, 'upstream exit should wrap');
  const landedDownStageX = upStageX + jumpDown.x;
  const landedDownStageY = upStageY + jumpDown.y;
  const landDownX = landedDownStageX / CELL;
  const landDownY = (SIZE.h - landedDownStageY) / CELL;
  assert.ok(terrainDepthAt(t, landDownX, landDownY) > 0.3, 're-entry point in downstream virtual corridor must be wet');
  assert.equal(
    wrapTerrainStage(t, CELL, landedDownStageX, landedDownStageY, SIZE.w, SIZE.h, marginPx),
    null,
    're-entry point must not immediately re-wrap (no ping-pong)',
  );

  // Exit downstream -> wraps to upstream mouth virtual corridor, wet, and no immediate re-wrap.
  const dnOutX = t.downstreamMouth.x + t.downstreamMouth.tx * 1.4;
  const dnOutY = t.downstreamMouth.y + t.downstreamMouth.ty * 1.4;
  assert.ok(terrainDepthAt(t, dnOutX, dnOutY) > 0.3, 'off-screen downstream corridor must stay wet');
  const dnStageX = dnOutX * CELL;
  const dnStageY = SIZE.h - dnOutY * CELL;
  const jumpUp = wrapTerrainStage(t, CELL, dnStageX, dnStageY, SIZE.w, SIZE.h, marginPx);
  assert.ok(jumpUp !== null, 'downstream exit should wrap');
  const landedUpStageX = dnStageX + jumpUp.x;
  const landedUpStageY = dnStageY + jumpUp.y;
  const landUpX = landedUpStageX / CELL;
  const landUpY = (SIZE.h - landedUpStageY) / CELL;
  assert.ok(terrainDepthAt(t, landUpX, landUpY) > 0.3, 're-entry point in upstream virtual corridor must be wet');
  assert.equal(
    wrapTerrainStage(t, CELL, landedUpStageX, landedUpStageY, SIZE.w, SIZE.h, marginPx),
    null,
    'upstream re-entry point must not immediately re-wrap',
  );
});

test('braided sections split flow around mossy islands and cascades create rapids + plunge pools', () => {
  const t = createForestTerrain(CELL, 0.25, SIZE);
  assert.ok(t.braids.length >= 1, 'should generate at least one braided branch/merge section');
  assert.ok(t.cascades.length >= 1, 'should generate at least one stepped cascade');

  // Verify curved cascade lip has high rapids and downstream plunge pool is deeper than the lip.
  const c = t.cascades[0];
  const cnx = -c.ty;
  const cny = c.tx;
  let lipRapid = 0;
  let lipDepth = Infinity;
  let plungeDepth = -Infinity;
  for (const off of [-0.65, -0.45, -0.22, 0, 0.22, 0.45, 0.65]) {
    const eta = off / Math.max(c.halfW * 1.15, 0.35);
    const arch =
      c.archAmp * (1 - Math.min(1, eta * eta)) +
      c.sAmp * Math.sin(eta * 2.5 + c.seed) +
      0.09 * Math.sin(eta * 5.2 - c.seed * 1.3);
    const lx = c.x + c.tx * arch + cnx * off;
    const ly = c.y + c.ty * arch + cny * off;
    const ld = terrainDepthAt(t, lx, ly);
    if (ld > 0.02) {
      lipRapid = Math.max(lipRapid, terrainRapidsAt(t, lx, ly));
      lipDepth = Math.min(lipDepth, ld);
    }
    plungeDepth = Math.max(
      plungeDepth,
      terrainDepthAt(t, lx + c.tx * 0.36, ly + c.ty * 0.36),
    );
  }
  assert.ok(lipRapid > 0.55, `cascade lip should generate strong rapids (got ${lipRapid.toFixed(2)})`);
  assert.ok(plungeDepth > lipDepth, `plunge pool (${plungeDepth.toFixed(2)}) should be deeper than cascade lip (${lipDepth.toFixed(2)})`);
});

test('viewportMouths and wrapTerrainStage work cleanly when window is smaller than screen terrain', () => {
  // Terrain allocated for a large monitor (1728x1117), viewed in a smaller browser window (1040x680).
  const t = createForestTerrain(CELL, 0.2, { w: 1728, h: 1117 });
  const winW = 1040;
  const winH = 680;
  const marginPx = 110;
  const { up, dn } = viewportMouths(t, winW / CELL, winH / CELL);

  // Both viewport mouths must lie on or within the smaller window bounds (never off at 1728x1117!).
  assert.ok(up.x >= -0.05 && up.x <= winW / CELL + 0.05 && up.y >= -0.05 && up.y <= winH / CELL + 0.05);
  assert.ok(dn.x >= -0.05 && dn.x <= winW / CELL + 0.05 && dn.y >= -0.05 && dn.y <= winH / CELL + 0.05);

  // A fish exiting far past the smaller window's upstream mouth must wrap back near the smaller window's downstream mouth.
  const exStageX = (up.x - up.tx * 1.2) * CELL;
  const exStageY = winH - (up.y - up.ty * 1.2) * CELL;
  const jump = wrapTerrainStage(t, CELL, exStageX, exStageY, winW, winH, marginPx);
  assert.ok(jump !== null, 'exit past smaller window mouth must wrap');
  const landedX = (exStageX + jump.x) / CELL;
  const landedY = (winH - (exStageY + jump.y)) / CELL;
  assert.ok(Math.hypot(landedX - dn.x, landedY - dn.y) < 1.0, 'wrapped fish must re-enter at the smaller window downstream mouth');
});
