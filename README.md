# Koi Pond Simulator

A Chrome extension that puts a living water scene on every new tab: a coral reef, a mountain
stream, a koi pond or a beach, by day or by night, with fish that swim away from your cursor. Over
it, a clock and a search box (each optional), a settings dialog behind the gear in the corner, and a
button beside it that lays the scene out afresh. The water also runs on its own as a
[wallpaper](#as-a-wallpaper), and comes as an [npm package](#as-a-package) for your own pages.

![The four scenes by day (top) and by night: pond, reef, stream and beach](docs/scenes.webp)

Version 1.0 is a rebuild of the 2019 Koi Pond Simulator (Manifest V2, taken down with it), ported
from the background of the [About page of alexngai.com](https://alexngai.com/about/).

## Settings

- **Scene**: Random (a new one for each tab), Reef, Stream, Pond or Beach.
- **Time of day**: Auto (day from 07:00 to 19:00, both adjustable), or always Day or Night.
- **Show**: the clock, the search box (it searches with Chrome's default search engine).

They're kept in Chrome's synced storage, so they follow you between computers.

## As a wallpaper

The water also runs on its own, full screen, with nothing over it, at
[alexngai.github.io/koipond](https://alexngai.github.io/koipond/): for a desktop wallpaper, a
screen saver or a TV's browser. Its address sets it up:

- `scene`: `reef`, `stream`, `pond`, `beach`, `kelp-forest` or `pelagic` every time, or `random`
  (the default), a new one each load.
- `time`: `day` or `night` always, or `auto` (the default) by the clock: day from `day` until
  `night` (`HH:MM`, 07:00 and 19:00 unless given).
- `cycle`: minutes between new layouts (0, the default: never). With a random scene, each is a
  different scene too.
- `quality`: `0` (all of it) to `4`, to pin how much it spends on looks. Unless it's given, it steps
  down by itself where frames come slowly (a big screen, a slow machine) and back up when there's
  room (`src/water/quality.ts`).

For example `?scene=kelp-forest&day=06:30&night=20:00&cycle=15`. An interactive **Koi Pond Studio**
for mixing benthos, flora (with live giant kelp tuning), all 12 species, and water palettes is also
hosted at [alexngai.github.io/koipond/preview.html](https://alexngai.github.io/koipond/preview.html).
On a Mac, [Plash](https://sindresorhus.com/plash) shows the wallpaper as the desktop background. It
keeps the GPU busy, so on battery it costs some power.

`index.html` (`src/wallpaper.ts`) and `preview.html` (`src/preview.ts`) are built into `pages/`
(`npm run build:pages`) and deployed to GitHub Pages on each push to `main`
(`.github/workflows/pages.yml`).

## As a package

The water and its fish are also an npm package, `koipond-sim`, for putting a pond behind a page of your
own (the [About page of alexngai.com](https://alexngai.com/about/) is one):

```sh
npm install koipond-sim
```

```ts
import { createPond, SCENES } from 'koipond-sim';

const pond = createPond({ scene: 'kelp-forest', time: 'day' }); // null where there's no WebGL
pond?.setScene('pelagic'); // crossfades to a built-in scene
pond?.setTime('night');    // eases into it
pond?.reroll();            // a new random layout, with new fauna
pond?.destroy();           // stops it and takes its layers off the page
```

It needs a browser (a bundler, or a `<script type="module">`); importing it on a server is fine,
creating a pond there is not. Options, all optional:

- `scene`: `'reef'`, `'stream'`, `'pond'`, `'beach'`, `'kelp-forest'` or `'pelagic'` (`SCENES` lists
  them). One at random unless `scene` or `biome` is given.
- `biome`: a custom or extended `BiomeSpec` (takes precedence over `scene`).
- `time`: `'day'` (unless given) or `'night'`.
- `fish`: `false` for the water and flora alone.
- `quality`: `0` (all of it) to `4`, to hold its detail. Unless given, it steps down by itself where
  frames come slowly (a big screen, a slow machine) and back up when there's room, remembering where
  it settled for the screen.
- `container`: the element it goes in, as its first child (`document.body` unless given).
- `zIndex`: its z-index, `-1` unless given: behind the page. `'auto'` leaves it in the page's own
  order instead (as this repo's pages do, with their controls after it).
- `flow`: draws the stream's current and the beach's surf model instead, for working on them.

It fills the window, behind everything (a fixed layer that lets clicks through), and brings its own
styles, weak enough that a page's win: the layers are in `pond.element` (class `koipond`, with
`data-scene` and `data-time`), the fish on canvases of class `koipond-fish` (e.g.
`.koipond-fish { opacity: 0.6 }` behind text). On a phone the scene is laid out as on a bigger screen
and drawn smaller. One pond to a page at a time.

### Composing custom biomes

Every built-in biome can be extended with `.extend()`, or you can build a brand-new ecosystem from
scratch with `defineBiome()`, `benthos`, `flora`, `species`, `defineSpecies()`, `rigs`, `patterns`,
and `behaviors`:

```ts
import { createPond, biomes, benthos, flora, species } from 'koipond-sim';

const mixedReef = biomes.reef.extend({
  id: 'mixed-reef',
  benthos: [
    benthos.shelfCoral({ density: 0.55 }),
    benthos.staghornCoral({ density: 1.2 }),
    benthos.brainCoral({ density: 1.2 }),
    benthos.tableCoral({ density: 1.0 }),
    benthos.rockOutcrops({ density: 0.6 }),
  ],
  flora: [
    flora.seagrass({ density: 0.8 }),
    flora.kelpForest({ anchorOn: 'outcrop', tension: 0.22 }),
  ],
  fauna: [
    ...biomes.reef.fauna,
    { species: species.mantaRay, mode: 'solitary', count: 2 },
    { species: species.humpbackWhale, mode: 'visitor', count: 1, every: [60, 120] },
  ],
});

createPond({ biome: mixedReef });
```

See [**docs/api.md**](docs/api.md) for the complete developer reference covering `WaterWorld`,
custom `BenthicStamp`s, dynamic `FloraSpec`s, all 12 built-in species, `rigs` (`spine`, `winged`,
`fluke`), `patterns`, `behaviors`, and performance tuning.

## Developing

```sh
npm install
npm run dev     # Vite dev server:
                #   http://localhost:5173/newtab.html   (extension page, settings in localStorage)
                #   http://localhost:5173/preview.html  (interactive composability playground)
                #   http://localhost:5173/              (wallpaper)
npm test        # unit tests for time, engine/world, fauna, benthos & flora
npm run build   # type-checks, then builds the extension into dist/
npm run build:pages  # ... or the wallpaper into pages/
npm run build:lib    # ... or the package into lib/ (its types in lib/types/); `npm install` and
                     # `npm publish` run it too
npm run zip     # builds, then packs dist/ into release/koi-pond-simulator-<version>.zip for the store
npm run store   # builds, then renders the icons and the store's screenshots and promo tile (needs
                # Google Chrome and Pillow)
```

The page's address can set the scene, time of day, clock and search box for that tab alone:
`newtab.html?scene=pond&time=night&clock=0&search=0`.

To try the extension: build, open `chrome://extensions`, turn on Developer mode, then
**Load unpacked** and pick `dist/`. After rebuilding, press the reload icon on its card. The first
time a new tab opens, Chrome asks whether to keep the change: keep it.

## Releasing the package

`.github/workflows/release.yml` automatically publishes `koipond-sim` to npm (and creates the
matching GitHub release tag) whenever a new version in `package.json` lands on `main`. npm trusts
that workflow (a trusted publisher), so it needs no token, and each version gets provenance.

To release:

1. In a pull request, raise the version: `npm version patch --no-git-tag-version` (or `minor`;
   `prerelease --preid beta` for a beta, published as `next`, not `latest`).
2. Merge to `main`. The workflow checks whether that version is already on npm, runs tests and
   builds, publishes to npm, and creates the matching `vX.Y.Z` GitHub release automatically.

(You can still publish via a manual GitHub release or `workflow_dispatch` if needed. The
extension's own version, for the Chrome Web Store, is `public/manifest.json`'s.)

## Layout

- `src/index.ts`: the package entry point (`createPond()` + composable biome, benthos, flora, and
  fauna APIs). `newtab.html`, `index.html`, and `preview.html` all build on it.
- `src/engine/`: shared `WaterWorld` spatial contract (`world.ts`), O(1) lazy multi-layer runtime
  (`runtime.ts`), WebGL helpers & parameterized water/glint shaders (`gl.ts`, `water.glsl`,
  `glints.glsl`).
- `src/biomes/`: `defineBiome()` / `.extend()` (`types.ts`), default parameterized water renderer
  (`defaultWater.ts`), and curated biomes (`pond.ts`, `reef.ts`, `stream.ts`, `beach.ts`,
  `kelpForest.ts`, `pelagic.ts`).
- `src/benthos/`: shared benthic occupancy composer (`composer.ts`) and flat-vector coral & rock
  stamps (`coral.ts`, `rock.ts`).
- `src/flora/`: dynamic swaying flora layers — 3D multi-strand giant kelp (`kelp.ts`), seagrass
  meadows (`seagrass.ts`), and pond lilies (`lilies.ts`).
- `src/fauna/`: depth-sorted fauna simulation & renderer (`engine.ts`), body rigs (`rigs/spine.ts`,
  `rigs/winged.ts`, `rigs/fluke.ts`), procedural surface patterns (`patterns.ts`), steering
  behaviors (`behaviors.ts`), and built-in species (`species.ts`).
- `src/water/`: specialized simulation primitives (surf eikonal solver `surf.ts`/`surf.glsl`, goo
  foam `goo.ts`, stream advection `stream.ts`, beach spray/shore `beach.ts`/`shore.ts`, adaptive
  quality governor `quality.ts`, and viewport stage `stage.ts`).
- `docs/api.md`: full developer composability API reference.
- `newtab.html`, `src/main.ts`, `src/settings.ts`, `src/time.ts`: Chrome extension new-tab UI and
  synced settings.
- `index.html`, `src/wallpaper.ts`: standalone full-screen wallpaper deployed to GitHub Pages.
- `preview.html`: interactive dev playground for testing biomes and live kelp tuning.
- `public/manifest.json`: Chrome extension manifest (Manifest V3), copied into `dist/` as is.
- `store/`: Chrome Web Store listing, privacy policy, icons, and screenshot renderer.

## License

MIT: see [LICENSE](LICENSE).
