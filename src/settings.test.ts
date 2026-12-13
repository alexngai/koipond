import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, valid } from './settings.ts';
import { LEVELS } from './water/quality.ts';

test('settings.valid() accepts valid global and per-scene advanced overrides and rejects invalid entries', () => {
  const parsed = valid({
    quality: 3,
    fauna: false,
    sceneOverrides: {
      reef: {
        palette: 'emerald',
        glints: 0.75,
        sheen: 0.4,
        sunGlints: 0,
        rays: 1,
        bubbles: 0.2,
        motes: 0.25,
        floraCaustics: false,
        species: ['damsel', 'eagle-ray', 'damsel'],
      },
      pond: {
        palette: 'default', // omitted since default
        glints: 2.5, // invalid, ignored
      },
      nonexistent: { glints: 0.5 }, // invalid scene key, ignored
    },
  });
  assert.deepEqual(parsed, {
    quality: 3,
    fauna: false,
    sceneOverrides: {
      reef: {
        palette: 'emerald',
        glints: 0.75,
        sheen: 0.4,
        sunGlints: 0,
        rays: 1,
        bubbles: 0.2,
        motes: 0.25,
        floraCaustics: false,
        species: ['damsel', 'eagle-ray'],
      },
    },
  });

  const invalid = valid({
    quality: 9,
    fauna: 'yes',
  });
  assert.deepEqual(invalid, {});
});

test('settings.valid() migrates legacy day/night and preserves auto quality default', () => {
  assert.deepEqual(valid({ time: 'night', quality: 'auto' }), { time: 'custom', sun: 0, quality: 'auto' });
  assert.equal(DEFAULTS.quality, 'auto');
  assert.equal(DEFAULTS.fauna, true);
  assert.deepEqual(DEFAULTS.sceneOverrides, {});
});

test('quality LEVELS degrade monotonically from Ultra (0) to Power Saver (4)', () => {
  assert.equal(LEVELS.length, 5);
  for (let i = 1; i < LEVELS.length; i++) {
    assert.ok(LEVELS[i].surface <= LEVELS[i - 1].surface);
    assert.ok(LEVELS[i].fish <= LEVELS[i - 1].fish);
    assert.ok(LEVELS[i].floor <= LEVELS[i - 1].floor);
    assert.ok(LEVELS[i].faunaFps <= LEVELS[i - 1].faunaFps);
    assert.ok(LEVELS[i].waterFps <= LEVELS[i - 1].waterFps);
    assert.ok(LEVELS[i].shadowScale <= LEVELS[i - 1].shadowScale);
  }
  assert.equal(LEVELS[0].shadows, 'full');
  assert.equal(LEVELS[4].shadows, 'off');
  assert.equal(LEVELS[4].glints, false);
  assert.equal(LEVELS[4].floraGlints, false);
  assert.equal(LEVELS[4].surfaceFx, false);
});
