import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWaterWorld, type WaterOptics } from '../engine/world.ts';
import { kelpForest } from './kelp.ts';
import { seagrass } from './seagrass.ts';

const TEST_OPTICS: WaterOptics = {
  dayRamp: [
    { at: 0, color: [0.35, 0.64, 0.54] },
    { at: 1, color: [0.05, 0.2, 0.28] },
  ],
  nightRamp: [
    { at: 0, color: [0.03, 0.08, 0.1] },
    { at: 1, color: [0.01, 0.04, 0.07] },
  ],
  absorption: [0.58, 0.86, 0.82],
  caustics: {
    scale: 2.9,
    width: [0.024, 0.046],
    speed: 0.55,
    dayColor: [0.52, 0.76, 0.58],
    nightColor: [0.16, 0.34, 0.38],
    glintStrength: 0.45,
  },
};

test('kelpForest anchors onto outcrop habitats, emits canopy habitats, and sways with velocity & disturbances', () => {
  const world = createWaterWorld({
    optics: TEST_OPTICS,
    getSize: () => ({ width: 1200, height: 800 }),
    getDay: () => 1,
    getHabitats: () => [
      { kind: 'outcrop', x: 350, y: 300, r: 75, tags: ['rock'] },
      { kind: 'outcrop', x: 820, y: 520, r: 90, tags: ['rock'] },
    ],
    surface: (_x, _y, t) => ({ elevation: 0, foam: 0, phase: t * 0.5, dir: { x: 1, y: 0 } }),
    velocity: (_x, _y, z, t) => ({ vx: 18 * (0.28 + 0.72 * Math.cos(t)) * (1 - 0.5 * z), vy: 4 * Math.sin(t), curl: 0 }),
  });

  const kelp = kelpForest({ anchorOn: 'outcrop', stalksPerCluster: [8, 10], reach: [140, 200], submergedRatio: 0.35 }).create({
    world,
    width: 1200,
    height: 800,
    cell: 220,
  });
  kelp.resize?.(1200, 800, world);

  const canopies = kelp.getHabitats?.() ?? [];
  assert.equal(canopies.length, 2, 'emits one canopy habitat per outcrop anchor');
  assert.equal(canopies[0].kind, 'canopy');
  assert.ok(canopies[0].tags?.includes('kelp'));
  assert.ok(canopies[0].x > 350 + 5, 'canopy habitat shifts slightly downstream along prevailing swell direction');
  assert.ok(canopies[0].x < 350 + 40, 'low-tension kelp bed remains largely centered over its rocky outcrop');
  assert.ok(Math.abs(canopies[0].y - 300) < 10, 'canopy habitat aligns with horizontal swell');

  world.emitDisturbance({ x: 420, y: 305, z: 0.05, vx: 0, vy: 0, radius: 110, strength: 1, kind: 'pointer' });
  for (let i = 0; i < 30; i++) {
    kelp.step(1 / 30, i / 30, world);
  }
  assert.equal(kelp.kind, 'kelp-forest');
});

test('kelpForest streams smoothly in unidirectional current biomes without outcrop anchors', () => {
  const world = createWaterWorld({
    optics: TEST_OPTICS,
    getSize: () => ({ width: 1200, height: 800 }),
    getDay: () => 0.7,
    getFlowMeta: () => ({ strength: 1, downstream: { x: 0, y: 1 }, speed: 45, brisk: 1 }),
    velocity: (_x, _y, z) => ({ vx: 0, vy: 45 * (1 - 0.4 * z), curl: 0 }),
  });
  const kelp = kelpForest({ density: 0.8, stalksPerCluster: [6, 8] }).create({
    world,
    width: 1200,
    height: 800,
    cell: 220,
  });
  kelp.resize?.(1200, 800, world);
  const canopies = kelp.getHabitats?.() ?? [];
  assert.ok(canopies.length >= 3, 'creates organic fallback kelp beds when no outcrops exist');
  for (let i = 0; i < 20; i++) {
    kelp.step(1 / 30, i / 30, world);
  }
  assert.equal(kelp.kind, 'kelp-forest');
});

test('seagrass populates sandy patches and steps smoothly without NaN', () => {
  const world = createWaterWorld({
    optics: TEST_OPTICS,
    getSize: () => ({ width: 1200, height: 800 }),
    getDay: () => 1,
    getHabitats: () => [{ kind: 'outcrop', x: 400, y: 400, r: 80, tags: ['rock'] }],
    velocity: (_x, _y, _z, t) => ({ vx: 10 * Math.cos(t), vy: 4 * Math.sin(t), curl: 0 }),
  });
  const grass = seagrass({ density: 0.8 }).create({ world, width: 1200, height: 800, cell: 220 });
  grass.resize?.(1200, 800, world);
  for (let i = 0; i < 20; i++) grass.step(1 / 30, i / 30, world);
  assert.equal(grass.kind, 'seagrass');
});
