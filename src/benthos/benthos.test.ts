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

const { benthos, composeBenthos } = await import('./index.ts');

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
