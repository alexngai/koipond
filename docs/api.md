# `koipond-sim` — Developer Composability API

`koipond-sim` is a zero-dependency WebGL + Canvas2D water biome engine. You can mount a curated biome in one line, extend any built-in biome with new corals, flora, or species, or compose an entirely new marine ecosystem from scratch.

All examples import from `'koipond-sim'` (or `'/src/index.ts'` inside this repository).

---

## 1. Quick Start & Lifecycle (`createPond`)

```ts
import { createPond, biomes, benthos, flora, species } from 'koipond-sim';

const pond = createPond({
  scene: 'kelp-forest', // or pass a custom/extended `biome: BiomeSpec`
  time: 'day',          // 'day' | 'night'
  fish: true,           // false for water + flora only
  quality: undefined,   // 0 (full) .. 4 (lightest), or omit for automatic adaptive scaling
  container: document.body,
  zIndex: -1,           // -1 behind page, or 'auto' for normal stacking
});

pond?.setScene('pelagic');     // crossfade to a built-in scene
pond?.setBiome(myCustomBiome); // crossfade to any BiomeSpec
pond?.setTime('night');        // smooth day/night transition
pond?.reroll();                // lay out benthos, flora & fauna afresh
pond?.destroy();               // stop animation loops, release WebGL contexts, remove canvases
```

### Built-in Scenes (`SCENES` & `biomes`)

| Scene ID | `biomes.*` export | Highlights |
| --- | --- | --- |
| `'pond'` | `biomes.pond` | 100% declarative `defineBiome()`, floating lilies, koi varieties |
| `'reef'` | `biomes.reef` | Coastal swell refraction, cascading shelf coral, damselfish, reef fish, reef sharks |
| `'stream'` | `biomes.stream` | Procedural pebbles & boulders, curl-advected foam, maple leaves, bubbles, salmon in boulder lees |
| `'beach'` | `biomes.beach` | 3/4-tilt breaking waves, swash, goo foam, crag rocks, crab & gulls, refracted sea-bound fish |
| `'kelp-forest'` | `biomes.kelpForest` | Rocky outcrops, 3D multi-strand giant kelp beds, seagrass, garibaldi, leopard sharks, visiting humpback whale |
| `'pelagic'` | `biomes.pelagic` | Bottomless open ocean with volumetric light rays, surface sky-sheen bands & glints, zero seabed shadows, schooling baitfish, mantas, eagle rays, whale sharks, humpback whales & orcas |

*(Legacy scene alias `'ocean'` resolves to `biomes.reef` for backwards compatibility.)*

---

## 2. Extending & Defining Biomes

### Extending a Built-in Biome (`biome.extend`)

Every `BiomeSpec` has an immutable `.extend(overrides)` method that deep-merges `optics` and overrides any subset of `benthos`, `flora`, `fauna`, or `depthMode`:

```ts
import { createPond, biomes, benthos, species } from 'koipond-sim';

const giantCoralAtoll = biomes.reef.extend({
  id: 'giant-coral-atoll',
  optics: {
    caustics: { glintStrength: 0.65 },
  },
  benthos: [
    benthos.shelfCoral({ density: 0.55, smallPerLarge: 1 }),
    benthos.staghornCoral({ density: 1.2 }),
    benthos.brainCoral({ density: 1.2 }),
    benthos.tableCoral({ density: 1.0 }),
    benthos.rockOutcrops({ density: 0.5 }),
  ],
  fauna: [
    ...biomes.reef.fauna,
    { species: species.mantaRay, mode: 'solitary', count: 2, depthRange: [0.18, 0.34] },
    { species: species.humpbackWhale, mode: 'visitor', count: 1, every: [45, 90] },
  ],
});

createPond({ biome: giantCoralAtoll });
```

### Defining a Custom Biome (`defineBiome`)

When `create` is omitted, `defineBiome()` automatically runs on the engine's parameterized WebGL water shader (`src/engine/water.glsl`) with full support for `optics`, `depthMode` (`'directional' | 'radial' | 'flat'`), `benthos`, `flora`, and `fauna`:

```ts
import { createPond, defineBiome, benthos, flora, species, hexToRgb01 } from 'koipond-sim';

const twilightLagoon = defineBiome({
  id: 'twilight-lagoon',
  depthMode: 'radial',
  optics: {
    dayRamp: [
      { at: 0, color: hexToRgb01('#2a7c76') },
      { at: 1, color: hexToRgb01('#0c2836') },
    ],
    nightRamp: [
      { at: 0, color: hexToRgb01('#091b22') },
      { at: 1, color: hexToRgb01('#030b12') },
    ],
    absorption: [0.55, 0.85, 0.96],
    caustics: {
      scale: 2.6,
      width: [0.025, 0.048],
      speed: 0.35,
      dayColor: [0.45, 0.82, 0.78],
      nightColor: [0.16, 0.38, 0.45],
      glintStrength: 0.45,
    },
  },
  benthos: [benthos.rockOutcrops({ density: 1.2 }), benthos.brainCoral({ density: 0.8 })],
  flora: [
    flora.seagrass({ density: 0.8 }),
    flora.kelpForest({ anchorOn: 'outcrop', tension: 0.15, reach: [90, 160] }),
  ],
  fauna: [
    { species: species.garibaldi, mode: 'resident', habitat: 'canopy', count: [2, 4] },
    { species: species.eagleRay, mode: 'solitary', count: 2, depthRange: [0.2, 0.36] },
  ],
});

createPond({ biome: twilightLagoon });
```

To combine custom `benthos`/`flora`/`fauna` with coastal wave refraction and surf foam, pass `create: createSurfBenthosBiome` on `defineBiome(...)`.

---

## 3. Spatial Contract (`WaterWorld`)

Every water biome, benthic stamp, flora layer, and creature communicates through `WaterWorld`:

- **Stage Space**: `(x, y)` in CSS pixels, `y` down (`0..width`, `0..height`).
- **Normalized depth `z`**: `0` at the water surface, `1` on the seafloor, `< 0` above the surface (sky/gulls).
- **Queries**:
  - `world.depth(x, y)` — bathymetry in meters (`< 0` = emergent land/rock).
  - `world.relief(x, y)` — normalized benthic height (`0..1`).
  - `world.velocity(x, y, z, t)` — `{ vx, vy, curl }` in stage px/s and rad/s.
  - `world.surface(x, y, t)` — `{ elevation, foam, phase, dir }`.
  - `world.habitats` — merged habitats emitted by benthos & flora (`'shelter' | 'lee' | 'canopy' | 'outcrop' | 'open'`).
  - `world.disturbances` / `world.emitDisturbance(d)` — cursor wakes, splashes, creature wakes.
  - `world.tintForDepth(rgb, z)` — Beer–Lambert depth absorption tinted into the active biome's palette.
  - `world.shadowOffset(x, y, z)` — consistent top-left projected floor shadow offset.

### Render Layer Stack (`RenderSlots`)

All biomes share a single O(1) depth-ordered canvas stack (optional 2D/goo/deep slots stay `1×1` until drawn to):

```
floor (GL) → understory (2D) → shadows (2D) → deep fauna (2D, z ≥ 0.55)
  → mid fauna (2D, z < 0.55) → canopy (2D) → surface (GL)
  → particles (2D) → goo foam (GL) → sky (2D)
```

---

## 4. Composable Benthos (`benthos`)

Benthic stamps render static flat-vector albedo + height maps once per layout/resize via a shared occupancy grid (`composeBenthos`), automatically emitting Stage-Space `Habitat` zones for flora and fauna.

### Built-in Stamps

| Factory | Habitat Kind | Key Options |
| --- | --- | --- |
| `benthos.shelfCoral(opts?)` | `'shelter'` | `density`, `largeRange`, `smallPerLarge`, `palette` |
| `benthos.brainCoral(opts?)` | `'shelter'` | `density`, `sizeRange`, `palette` |
| `benthos.staghornCoral(opts?)` | `'shelter'` | `density`, `sizeRange`, `palette` |
| `benthos.tableCoral(opts?)` | `'shelter'` | `density`, `sizeRange`, `palette` |
| `benthos.rockOutcrops(opts?)` | `'outcrop'` | `density`, `sizeRange`, `palette` |

### Authoring a Custom `BenthicStamp`

```ts
import type { BenthicStamp } from 'koipond-sim';

export const sunkenColumns: BenthicStamp = {
  kind: 'sunken-columns',
  place(ctx) {
    const spot = ctx.tryPlace(60, 1.4);
    if (!spot) return [];
    return [{
      x: spot.x,
      y: spot.y,
      r: spot.r,
      maxLift: 24,
      habitat: { kind: 'shelter', tags: ['ruin'] },
      drawAlbedo(c, height) {
        c.setTransform(1, 0, 0, 1, spot.x, height - spot.y);
        c.fillStyle = '#8b8d82';
        c.beginPath();
        c.arc(0, 0, spot.r * 0.7, 0, Math.PI * 2);
        c.fill();
      },
      drawHeight(c, height, max) {
        const v = Math.round((255 * 24) / max);
        c.setTransform(1, 0, 0, 1, spot.x, height - spot.y);
        c.fillStyle = `rgb(${v},${v},${v})`;
        c.beginPath();
        c.arc(0, 0, spot.r * 0.7, 0, Math.PI * 2);
        c.fill();
      },
    }];
  },
};
```

---

## 5. Dynamic Flora (`flora`)

Flora runs every water tick (`30fps`), reading `world.velocity`, `world.surface`, `world.habitats`, and `world.disturbances`, and can emit habitats (e.g., kelp beds emitting `'canopy'` zones for resident garibaldi).

### Built-in Flora

- **`flora.kelpForest(opts?)`** — 3D-projected multi-strand giant kelp (*Macrocystis*): upright submerged columns + true-shape shadows on `understory` and water-tinted, caustic-lit sub-surface canopies on `canopy` (just beneath the water surface, above fish).
  - `anchorOn`: `HabitatKind` (default `'outcrop'`; falls back to organic groves when absent)
  - `stalksPerCluster`: `[min, max]` strands per bed budget (default `[7, 11]`, concentrated into denser focal groves)
  - `reach`: `[min, max]` trailing canopy length in px (default `[230, 395]`)
  - `stalkLength`: overall stalk length multiplier scaling both rising columns and trailing reach (default `1`)
  - `tension`: `0..1` (default `0.25`; `0` = loose braided kelp rafts, `1` = taut current-combed strands)
  - `submergedRatio`: `0..0.7` fraction of juvenile submerged-only upright stalks (default `0.34`)
  - `hue`: base upper-canopy hue in degrees (default `46`, Pacific kelp amber-olive)
  - `density`: grove density multiplier (default `1`)
- **`flora.seagrass(opts?)`** — lush, stylized flat-vector eelgrass meadows (~25% seabed coverage) built from shadowed multi-lobe cushions, 3 parallax depth shells of staggered sheaf sprites with travelling "monami" wave ripples, and loose perimeter wisps on `understory`.
  - `density` (default `1`), `length` (`[66, 102]`), `hue` (default `138`)
- **`flora.lilies()`** — floating pond lily pads, pink/white blossoms, and gentle rain ripples on `canopy`.

### Authoring a Custom `FloraSpec`

Implement `FloraSpec` (`{ kind, create(ctx) => { kind, getHabitats?, resize?, step(dt, t, world), draw(slots, t, weight, day, world) } }`) and draw onto `slots.understory` (below fish) and/or `slots.canopy` (above fish), calling `slots.markUsed('understory' | 'canopy')`.

---

## 6. Composable Fauna (`species`, `rigs`, `patterns`, `behaviors`)

### Built-in Species (`species.*`)

| Export | Rig | Depth Band | Role / Traits |
| --- | --- | --- | --- |
| `species.reefFish` | `spine` | `0.22–0.44` | Schooling tropical reef fish |
| `species.damsel` | `spine` | `0.26–0.46` | Coral-homing territorial damselfish |
| `species.garibaldi` | `spine` | `0.22–0.44` | Bright orange kelp-canopy resident |
| `species.koi` | `spine` | `0.15–0.32` | Pond cruiser with Kohaku / Sanke / Ogon varieties |
| `species.salmon` | `spine` | `0.30–0.48` | Current-holding stream swimmer resting in boulder lees |
| `species.reefShark` | `spine` | `0.34–0.50` | Mid-water reef predator |
| `species.leopardShark` | `spine` | `0.62–0.82` | Deep bottom-cruising saddled shark (`deep` slot) |
| `species.whaleShark` | `spine` | `0.20–0.42` | Spotted pelagic filter-feeding giant |
| `species.stripedMarlin` | `spine` | `0.20–0.45` | Billfish hunting in small groups: herds schooling fish into bait balls and strikes through them |
| `species.mantaRay` | `winged` | `0.16–0.40` | Chord-wise flapping pectoral wings, cephalic lobes, whip tail |
| `species.eagleRay` | `winged` | `0.20–0.42` | Spotted pelagic ray with long whip tail |
| `species.humpbackWhale` | `fluke` | `0.12–0.58` | Dorso-ventral fluke pitch, dive/surface cycle with blowhole rings & mist |
| `species.orca` | `fluke` | `0.16–0.46` | High-contrast saddle & eye-patch cetacean |

### Spawn Modes (`FaunaSpawnSpec`)

Attach fauna to any biome with four declarative spawn modes:

```ts
fauna: [
  // Screen-area scaled school
  { species: species.reefFish, mode: 'school', density: { divisor: 18000, min: 15, max: 60 } },
  // Clustered around emitted habitats ('shelter' | 'canopy' | 'outcrop' | 'lee')
  { species: species.garibaldi, mode: 'resident', habitat: 'canopy', minHabitatRadius: 60, count: [2, 4] },
  // Fixed count patrolling the viewport
  { species: species.leopardShark, mode: 'solitary', count: [2, 3], depthRange: [0.6, 0.8] },
  // Periodic off-screen transit visitors (ideal for whales & mantas)
  { species: species.humpbackWhale, mode: 'visitor', count: 1, every: [60, 120], initialDelay: [10, 25] },
]
```

### Defining a Custom Species (`defineSpecies`)

Combine any **rig**, **pattern**, and stack of **behavior rules**:

```ts
import { defineSpecies, rigs, patterns, behaviors } from 'koipond-sim';

export const devilRay = defineSpecies({
  id: 'devil-ray',
  tags: ['ray', 'giant'],
  size: [3.8, 5.2],
  speed: [0.55, 0.85],
  depthRange: [0.18, 0.38],
  rig: rigs.winged({
    wingSpan: 24,
    wingChord: 15,
    flapSpeed: 0.9,
    flapWave: 1.5,
    tailLength: 19,
    cephalicLobes: true,
  }),
  pattern: patterns.reefManta({
    base: [26, 36, 52],
    pale: [165, 185, 200],
  }),
  behaviors: [
    behaviors.wander({ amplitude: 0.35, freq: 0.25 }),
    behaviors.diveCycle({ minZ: 0.14, maxZ: 0.42, surfaceRings: false }),
    behaviors.flee({ pointerScale: 0.4 }),
  ],
});
```

- **Rigs (`rigs.*`)**: `rigs.spine(opts)`, `rigs.winged(opts)`, `rigs.fluke(opts)` — or pass any object implementing `BodyRig` (`{ init, step, draw }`).
- **Patterns (`patterns.*`)**: `solid`, `twoToneHead`, `koiVarieties`, `spots`, `whaleShark`, `stripes`, `saddles`, `reefManta`, `cetacean` — or implement `SurfacePattern`.
- **Behaviors (`behaviors.*`)**: `flock`, `predatorChase`, `flee`, `baitBall`, `baitBallHunt`, `holdCurrent`, `keepDepth`, `homeToHabitat`, `streamSwim`, `koiCruise`, `wander`, `diveCycle`, `visitorCruise` — or implement `BehaviorRule`.

---

## 7. Performance & Resource Management

- **Split cadence**: WebGL water, flora, and particles tick at `30fps` while fauna renders at `60fps`.
- **Lazy canvas & WebGL allocation**: unused shared layers (`understory`, `canopy`, `particles`, `sky`, `goo`, `deep`) stay `1×1` (and `goo` skips creating its WebGL context) until drawn to, shrinking back after ~2s of inactivity on biome switches.
- **Adaptive quality**: omitting `quality` monitors frame time and scales floor, surface, shared 2D, and fauna resolution (plus glints) automatically across levels `0..4`.
- **Reduced motion**: honors `prefers-reduced-motion: reduce` by rendering a crisp static frame with no animation loop.
