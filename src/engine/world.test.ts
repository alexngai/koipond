import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWaterWorld, defaultShadowOffset, projectDepthShadow, hexToRgb01, sampleRamp, tintByDepth, type WaterOptics } from './world.ts';
import { defineBiome, mergeOptics } from '../biomes/types.ts';
import type { FaunaSpawnSpec } from '../fauna/types.ts';

const SAMPLE_OPTICS: WaterOptics = {
  dayRamp: [
    { at: 0, color: [0.8, 0.9, 0.7] },
    { at: 0.5, color: [0.2, 0.7, 0.8] },
    { at: 1, color: [0.05, 0.3, 0.6] },
  ],
  nightRamp: [
    { at: 0, color: [0.05, 0.12, 0.16] },
    { at: 1, color: [0.02, 0.06, 0.1] },
  ],
  absorption: [0.5, 0.85, 1.0],
  caustics: {
    scale: 3.2,
    width: [0.02, 0.05],
    speed: 0.6,
    dayColor: [0.5, 0.8, 0.9],
    nightColor: [0.2, 0.4, 0.5],
    glintStrength: 0.5,
  },
};

test('hexToRgb01 parses 3-digit and 6-digit hex colors', () => {
  assert.deepEqual(hexToRgb01('#ff0080').map((v) => Number(v.toFixed(3))), [1, 0, 0.502]);
  assert.deepEqual(hexToRgb01('#0f8').map((v) => Number(v.toFixed(3))), [0, 1, 0.533]);
});

test('sampleRamp interpolates cleanly across depth stops', () => {
  assert.deepEqual(sampleRamp(SAMPLE_OPTICS.dayRamp, 0), [0.8, 0.9, 0.7]);
  assert.deepEqual(sampleRamp(SAMPLE_OPTICS.dayRamp, 1), [0.05, 0.3, 0.6]);
  const mid = sampleRamp(SAMPLE_OPTICS.dayRamp, 0.25);
  assert.equal(Number(mid[0].toFixed(2)), 0.5);
  assert.equal(Number(mid[1].toFixed(2)), 0.8);
  assert.equal(Number(mid[2].toFixed(2)), 0.75);
});

test('tintByDepth attenuates red faster than blue as z increases', () => {
  const shallow = tintByDepth([240, 120, 120], 0, SAMPLE_OPTICS, 1);
  const deep = tintByDepth([240, 120, 120], 0.9, SAMPLE_OPTICS, 1);
  const parse = (s: string) => s.match(/\d+/g)!.map(Number);
  const [r0, , b0] = parse(shallow);
  const [r1, , b1] = parse(deep);
  assert.ok(r1 < r0 * 0.5, 'red drops steeply at depth');
  assert.ok(b1 / Math.max(1, r1) > b0 / Math.max(1, r0), 'blue-to-red ratio rises at depth');
});

test('defaultShadowOffset shrinks closer to the floor (z -> 1)', () => {
  const top = defaultShadowOffset(0, 1);
  const bottom = defaultShadowOffset(1, 1);
  assert.ok(top.x > bottom.x && top.y > bottom.y);
});

test('projectDepthShadow and shadowDepth exaggerate offset, blur, and fade in deep water', () => {
  const shallow = projectDepthShadow(0.3, 0.1);
  const deep = projectDepthShadow(0.3, 0.92);
  assert.ok(deep.x > shallow.x * 3 && deep.y > shallow.y * 3, 'deep drop-off shadow offsets much farther');
  assert.ok((deep.blur ?? 1) > (shallow.blur ?? 1) * 2.5, 'deep drop-off shadow blurs much wider');
  assert.ok((deep.alpha ?? 1) < (shallow.alpha ?? 1), 'deep drop-off shadow softens in opacity');

  const world = createWaterWorld({
    optics: SAMPLE_OPTICS,
    getSize: () => ({ width: 1200, height: 800 }),
    getDay: () => 1,
    shadowDepth: (x) => (x < 600 ? 0.1 : 0.95),
  });
  const sOff = world.shadowOffset(100, 400, 0.3);
  const dOff = world.shadowOffset(900, 400, 0.3);
  assert.ok(dOff.x > sOff.x * 3 && (dOff.blur ?? 1) > (sOff.blur ?? 1) * 2);
});

test('createWaterWorld provides defaults and tracks disturbances', () => {
  const world = createWaterWorld({
    optics: SAMPLE_OPTICS,
    getSize: () => ({ width: 1200, height: 800 }),
    getDay: () => 1,
  });
  assert.equal(world.width, 1200);
  assert.equal(world.height, 800);
  assert.equal(world.depth(100, 100), 6);
  assert.deepEqual(world.velocity(100, 100, 0.5, 0), { vx: 0, vy: 0, curl: 0 });
  world.emitDisturbance({ x: 50, y: 60, z: 0.1, vx: 10, vy: 0, radius: 40, strength: 1, kind: 'wake' });
  assert.equal(world.disturbances.length, 1);
});

test('defineBiome().extend() merges optics deeply without mutating base', () => {
  const base = defineBiome({
    id: 'base',
    optics: SAMPLE_OPTICS,
    depthMode: 'noise',
    fauna: [],
    create: () => {
      throw new Error('not called');
    },
  });
  const ext = base.extend({
    id: 'extended',
    optics: {
      caustics: { speed: 1.25 },
      shadowAlpha: 0,
      lightRays: { strength: 0.45 },
      surfaceSheen: { strength: 0.7, glint: 0.6 },
      bubbles: 0.4,
    },
  });
  assert.equal(base.id, 'base');
  assert.equal(base.optics.caustics.speed, 0.6);
  assert.equal(base.optics.surfaceSheen, undefined);
  assert.equal(ext.id, 'extended');
  assert.equal(ext.optics.caustics.speed, 1.25);
  assert.equal(ext.optics.caustics.scale, 3.2);
  assert.equal(ext.optics.shadowAlpha, 0);
  assert.equal(ext.optics.lightRays?.strength, 0.45);
  assert.equal(ext.optics.surfaceSheen?.strength, 0.7);
  assert.equal(ext.optics.surfaceSheen?.glint, 0.6);
  assert.equal(ext.extend({ optics: { shadowAlpha: 1 } }).optics.bubbles, 0.4);
  assert.equal(ext.depthMode, 'noise');
  assert.equal(mergeOptics(SAMPLE_OPTICS).caustics.glintStrength, 0.5);
});

test('extend() keeps swapped-in fauna wading where the base biome wades', () => {
  const [fish, shark, manta] = [{}, {}, {}] as never[];
  const make = (fauna: FaunaSpawnSpec[]) => defineBiome({ id: 'b', optics: SAMPLE_OPTICS, fauna, create: () => { throw new Error('not called'); } });
  const beach = make([{ species: fish, mode: 'school', wade: 0.8 }, { species: shark, mode: 'solitary', wade: 3 }]);
  const ext = beach.extend({ fauna: [{ species: shark, mode: 'solitary' }, { species: manta, mode: 'solitary' }, { species: fish, mode: 'school', wade: 2 }] });
  assert.deepEqual(ext.fauna.map((f) => f.wade), [3, 0.8, 2]);
  assert.equal(make([{ species: fish, mode: 'school' }]).extend({ fauna: [{ species: manta, mode: 'solitary' }] }).fauna[0].wade, undefined);
});
