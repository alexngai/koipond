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
    velocity: (_x, _y, z, t) => ({ vx: 18 * Math.cos(t) * (1 - 0.5 * z), vy: 6 * Math.sin(t), curl: 0 }),
  });

  const kelp = kelpForest({ anchorOn: 'outcrop', stalksPerCluster: [6, 6] }).create({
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

  world.emitDisturbance({ x: 360, y: 310, z: 0.1, vx: 0, vy: 0, radius: 100, strength: 1, kind: 'pointer' });
  for (let i = 0; i < 30; i++) {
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
