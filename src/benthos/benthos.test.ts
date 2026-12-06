import { test } from 'node:test';
import assert from 'node:assert/strict';

// Minimal Path2D stub so Node-native tests can exercise benthic stamp placement & habitat geometry.
if (typeof globalThis.Path2D === 'undefined') {
  class StubPath2D {
    moveTo() {}
    lineTo() {}
    quadraticCurveTo() {}
    arc() {}
    closePath() {}
  }
  (globalThis as unknown as { Path2D: unknown }).Path2D = StubPath2D;
}

const { benthos, composeBenthos, createBenthosLayoutField, REEF_PROFILES } = await import('./index.ts');

test('composeBenthos coordinates placement and emits Stage-Space habitats for all coral & rock stamps', () => {
  const composed = composeBenthos(
    [
      benthos.shelfCoral({ density: 0.6, smallPerLarge: 1 }),
      benthos.brainCoral({ density: 1.0 }),
      benthos.staghornCoral({ density: 1.0 }),
      benthos.tableCoral({ density: 1.0 }),
      benthos.rockOutcrops({ density: 0.8 }),
    ],
    220,
    { width: 1400, height: 900 },
  );

  assert.ok(composed.features.length >= 6, 'placed features across stamps');

  const habitats = composed.getHabitats(900);
  assert.equal(habitats.length, composed.features.length);

  const kinds = new Set(habitats.map((h) => h.kind));
  assert.ok(kinds.has('shelter'), 'coral stamps emit shelter habitats');
  assert.ok(kinds.has('outcrop'), 'rockOutcrops emits outcrop habitats');

  const tags = new Set(habitats.flatMap((h) => h.tags ?? []));
  assert.ok(tags.has('shelf'), 'has shelf tag');
  assert.ok(tags.has('brain'), 'has brain tag');
  assert.ok(tags.has('staghorn'), 'has staghorn tag');
  assert.ok(tags.has('table'), 'has table tag');
  assert.ok(tags.has('rock'), 'has rock tag');

  // Verify y-up -> Stage Space y-down conversion.
  for (let i = 0; i < composed.features.length; i++) {
    assert.equal(habitats[i].y, 900 - composed.features[i].y);
    assert.ok(composed.features[i].maxLift > 0);
  }
});

test('custom BenthicStamp integrates cleanly with shared tryPlace occupancy', () => {
  const composed = composeBenthos(
    [
      benthos.rockOutcrops({ density: 0.5 }),
      {
        kind: 'custom-anchor',
        place(ctx) {
          const sp = ctx.tryPlace(40, 1.2);
          if (!sp) return [];
          return [
            {
              x: sp.x,
              y: sp.y,
              r: sp.r,
              maxLift: 15,
              habitat: { kind: 'open', tags: ['custom'] },
              drawAlbedo() {},
              drawHeight() {},
            },
          ];
        },
      },
    ],
    220,
    { width: 1200, height: 800 },
  );

  const custom = composed.getHabitats(800).find((h) => h.tags?.includes('custom'));
  assert.ok(custom, 'custom stamp placed alongside built-in stamps');
});

test('all structured reef profiles place coherent colonies with height-sorted layers', () => {
  for (const profile of REEF_PROFILES) {
    const composed = composeBenthos(
      [benthos.shelfCoral(), benthos.brainCoral(), benthos.staghornCoral(), benthos.tableCoral(), benthos.rockOutcrops()],
      220,
      { width: 1440, height: 900, profile, density: 1, cohesion: 0.68, dir: [0, -1] },
    );
    assert.equal(composed.profile, profile);
    assert.ok(composed.features.length >= 10, `${profile} places reef features`);
    for (const f of composed.features) {
      assert.ok(f.layers && f.layers.length > 0, `${profile} feature emits height-sorted layers`);
    }
  }
});

test('profile: auto randomizes from REEF_PROFILES and density scales colony counts', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 24; i++) {
    const c = composeBenthos([benthos.shelfCoral()], 220, { width: 1200, height: 800, profile: 'auto' });
    assert.ok((REEF_PROFILES as readonly string[]).includes(c.profile));
    seen.add(c.profile);
  }
  assert.ok(seen.size >= 2, 'auto profile randomizes across multiple reef profiles');

  let sparseTotal = 0;
  let lushTotal = 0;
  for (let i = 0; i < 8; i++) {
    sparseTotal += composeBenthos([benthos.shelfCoral()], 220, {
      width: 1400,
      height: 900,
      profile: 'patch-bommies',
      density: 0.4,
    }).features.length;
    lushTotal += composeBenthos([benthos.shelfCoral()], 220, {
      width: 1400,
      height: 900,
      profile: 'patch-bommies',
      density: 1.6,
    }).features.length;
  }
  assert.ok(lushTotal > sparseTotal * 1.8, `lush (${lushTotal}) produces significantly more coral than sparse (${sparseTotal})`);
});

test('shelf-dropoff aligns coral growth with the shallow direction vector dir', () => {
  // dir = [0, -1] -> shallow is at y = 0 (bottom), deep is at y = height (top).
  const height = 900;
  let meanNormY = 0;
  const trials = 6;
  for (let i = 0; i < trials; i++) {
    const composed = composeBenthos([benthos.shelfCoral()], 220, {
      width: 1440,
      height,
      profile: 'shelf-dropoff',
      dir: [0, -1],
      density: 1,
    });
    const avg = composed.features.reduce((s, f) => s + f.y / height, 0) / composed.features.length;
    meanNormY += avg / trials;
  }
  assert.ok(meanNormY < 0.46, `shelf-dropoff biases coral to shallow half (mean y/H = ${meanNormY.toFixed(3)})`);
});

test('structured profiles emit dynamic non-planar seafloor bathymetry (drop-offs, channels, lagoons)', () => {
  const dropoff = createBenthosLayoutField(1440, 900, { profile: 'shelf-dropoff', dir: [0, -1] });
  assert.equal(dropoff.hasDynamicDepth, true);
  // Shallow reef plateau near y = 100 should be bright/shallow; deep side near y = 820 should plunge deep.
  const shallowD = dropoff.bedDepth(720, 100);
  const deepD = dropoff.bedDepth(720, 820);
  assert.ok(shallowD < 0.35 && deepD > 0.72, `shelf-dropoff spans shallow (${shallowD.toFixed(2)}) -> abyss (${deepD.toFixed(2)})`);

  for (const profile of REEF_PROFILES) {
    const f = createBenthosLayoutField(1440, 900, { profile, dir: [0, -1] });
    assert.equal(f.hasDynamicDepth, true);
    let minD = 1;
    let maxD = 0;
    for (let x = 80; x < 1400; x += 160) {
      for (let y = 80; y < 860; y += 120) {
        const d = f.bedDepth(x, y);
        assert.ok(d >= 0 && d <= 1, `${profile} bedDepth in [0, 1]`);
        if (d < minD) minD = d;
        if (d > maxD) maxD = d;
      }
    }
    assert.ok(maxD - minD > 0.35, `${profile} has meaningful bathymetric contrast (${minD.toFixed(2)}..${maxD.toFixed(2)})`);
  }

  const flat = createBenthosLayoutField(1440, 900, { profile: 'scattered', dir: [0, -1] });
  assert.equal(flat.hasDynamicDepth, false);
});
