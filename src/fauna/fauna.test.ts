import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWaterWorld, type WaterOptics } from '../engine/world.ts';
import { createCreature, maintainStuckCreatures, stepCreature } from './engine.ts';
import { species } from './species.ts';
import type { SurfaceRing } from './types.ts';

const TEST_OPTICS: WaterOptics = {
  dayRamp: [
    { at: 0, color: [0.5, 0.8, 0.8] },
    { at: 1, color: [0.05, 0.35, 0.6] },
  ],
  nightRamp: [
    { at: 0, color: [0.04, 0.1, 0.14] },
    { at: 1, color: [0.02, 0.05, 0.09] },
  ],
  absorption: [0.6, 0.88, 1.0],
  caustics: {
    scale: 3.2,
    width: [0.02, 0.05],
    speed: 0.6,
    dayColor: [0.4, 0.75, 0.85],
    nightColor: [0.2, 0.4, 0.5],
    glintStrength: 0.5,
  },
};

function makeWorld() {
  return createWaterWorld({
    optics: TEST_OPTICS,
    getSize: () => ({ width: 1200, height: 800 }),
    getDay: () => 1,
    getHabitats: () => [{ kind: 'shelter', x: 500, y: 400, r: 120, tags: ['coral'] }],
  });
}

test('all built-in species (spine, winged, fluke) initialize and step cleanly without NaN', () => {
  const world = makeWorld();
  const list = Object.values(species).map((sp) =>
    createCreature(sp, 400, 300, { home: sp.id === 'damsel' || sp.id === 'garibaldi' ? world.habitats[0] : undefined }),
  );
  const rings: SurfaceRing[] = [];
  for (let step = 0; step < 30; step++) {
    const nowMs = 1000 + step * 16.67;
    for (let i = 0; i < list.length; i++) {
      stepCreature(list[i], {
        world,
        all: list,
        selfIndex: i,
        pointer: null,
        dt: 1 / 60,
        nowMs,
        width: 1200,
        height: 800,
        emitRing: (r) => rings.push({ ...r, age: 0 }),
      });
    }
  }
  for (const c of list) {
    assert.ok(Number.isFinite(c.x) && Number.isFinite(c.y), `${c.species.id} position finite`);
    assert.ok(Number.isFinite(c.z) && c.z >= 0 && c.z <= 1, `${c.species.id} depth z in [0,1]`);
    assert.ok(c.segments.length >= 4, `${c.species.id} has segments`);
    for (const p of c.shape) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), `${c.species.id} shape point finite`);
    }
  }
});

test('humpbackWhale diveCycle emits surfacing blowhole ring when near z < 0.18', () => {
  const world = makeWorld();
  const whale = createCreature(species.humpbackWhale, 600, 400);
  whale.z = 0.12;
  whale.state.divePhase = 0; // peak surface
  const rings: SurfaceRing[] = [];
  stepCreature(whale, {
    world,
    all: [whale],
    selfIndex: 0,
    pointer: null,
    dt: 1 / 60,
    nowMs: 10000,
    width: 1200,
    height: 800,
    emitRing: (r) => rings.push({ ...r, age: 0 }),
  });
  assert.equal(rings.length, 1);
  assert.equal(rings[0].mist, true);
  assert.ok(rings[0].maxRadius > 30);
});

test('mantaRay winged rig updates trailing whip tail and continuous wing phase', () => {
  const world = makeWorld();
  const manta = createCreature(species.mantaRay, 500, 400, { heading: { x: 1, y: 0 } });
  const phase0 = manta.sway;
  for (let i = 1; i <= 20; i++) {
    stepCreature(manta, {
      world,
      all: [manta],
      selfIndex: 0,
      pointer: null,
      dt: 1 / 60,
      nowMs: 1000 + i * 16.67,
      width: 1200,
      height: 800,
      emitRing: () => {},
    });
  }
  assert.ok(manta.sway > phase0, 'wing flap phase advances');
  assert.ok(manta.x > 500, 'manta glides forward along heading');
});

test('every species draws the same markings frame to frame (no per-frame randomness)', () => {
  // A canvas stand-in that records every call and its arguments.
  const record = () => {
    const calls: string[] = [];
    const ctx: CanvasRenderingContext2D = new Proxy({} as Record<string, unknown>, {
      get: (_, k) => (...a: unknown[]) => (calls.push(`${String(k)}(${a.join()})`), ctx), // gradients record their stops too
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    return { calls, ctx };
  };
  const bodyUV = (u: number, v: number) => ({ x: 100 * u, y: 20 * v });
  for (const sp of Object.values(species)) {
    const c = createCreature(sp, 400, 300);
    if (!c.pattern.drawMarkings) continue;
    const [a, b] = [record(), record()];
    c.pattern.drawMarkings(a.ctx, bodyUV, (css) => css, c);
    c.pattern.drawMarkings(b.ctx, bodyUV, (css) => css, c);
    assert.deepEqual(b.calls, a.calls, `${sp.id} markings stay put`);
  }
});

test('stripedMarlin recovers from pointer flee and resumes hunting bait balls (no permanent sprint)', () => {
  const world = makeWorld();
  const marlin = createCreature(species.stripedMarlin, 400, 400, { heading: { x: 1, y: 0 } });
  const prey = Array.from({ length: 12 }, (_, i) =>
    createCreature(species.reefFish, 650 + (i % 4) * 18, 380 + Math.floor(i / 4) * 18),
  );
  const all = [marlin, ...prey];
  // Startle the marlin with a nearby cursor for 15 frames.
  for (let step = 0; step < 15; step++) {
    stepCreature(marlin, {
      world,
      all,
      selfIndex: 0,
      pointer: { x: marlin.x + 50, y: marlin.y },
      dt: 1 / 60,
      nowMs: 1000 + step * 16.67,
      width: 1200,
      height: 800,
      emitRing: () => {},
    });
  }
  assert.ok(Math.hypot(marlin.acc.x, marlin.acc.y) > 0.2, 'pointer flee accelerates marlin');

  // Remove the cursor and step forward: flee acceleration must decay so hunting regains control.
  marlin.state.appetite = 1;
  marlin.state.hunt = 'circle';
  for (let step = 0; step < 60; step++) {
    stepCreature(marlin, {
      world,
      all,
      selfIndex: 0,
      pointer: null,
      dt: 1 / 60,
      nowMs: 2000 + step * 16.67,
      width: 1200,
      height: 800,
      emitRing: () => {},
    });
  }
  const residualAcc = Math.hypot(marlin.acc.x, marlin.acc.y);
  assert.ok(residualAcc < 0.01, `flee acceleration must decay instead of locking marlin in sprint (got ${residualAcc.toFixed(4)})`);
  assert.ok((marlin.state.lit as number) > 0.5, 'marlin lights up and resumes hunting the bait ball');
});

test('maintainStuckCreatures despawns and respawns fish trapped within radius while leaving moving fish alone', () => {
  const world = makeWorld();
  const stuck = createCreature(species.salmon, 200, 200);
  const moving = createCreature(species.salmon, 600, 400);
  const stuckId = stuck.id;
  const movingId = moving.id;
  const list = [stuck, moving];

  // Simulate 9 seconds: `stuck` oscillates within 5px; `moving` swims 40px/s.
  for (let i = 0; i < 90; i++) {
    list[0].x = 200 + Math.sin(i) * 5;
    list[0].y = 200 + Math.cos(i) * 5;
    moving.x += 4;
    maintainStuckCreatures(list, world, 1200, 800, 0.1);
  }

  assert.notEqual(list[0].id, stuckId, 'stuck fish should despawn and respawn as a fresh creature');
  assert.equal(list[1].id, movingId, 'moving fish should not despawn');
  assert.ok((list[0].state.spawnFade as number) > 0, 'respawned fish fades back in');
});
