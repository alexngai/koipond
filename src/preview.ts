// Interactive Koi Pond Studio playground (preview.html): lets users switch curated biomes,
// mix & match benthic coral/rock structures, dynamic flora (with live giant kelp tuning),
// all 12 built-in fauna species, water palettes, quality tiers, and copy a ready-to-use
// `koipond-sim` TypeScript/JS snippet for their custom composition.
import {
  benthos,
  biomes,
  createPond,
  flora,
  formatSolarHour,
  hexToRgb01,
  solarPhaseLabel,
  species,
  type BenthicStamp,
  type BenthosProfile,
  type BiomeSpec,
  type FaunaSpawnSpec,
  type FloraSpec,
  type Pond,
  type Time,
  type WaterOptics,
} from './index';

type PresetKey = 'kelp-forest' | 'reef' | 'pelagic' | 'pond' | 'river' | 'stream' | 'beach';
type BenthosKey = 'rock' | 'shelf' | 'staghorn' | 'table';
type FloraKey = 'kelp' | 'seagrass' | 'lilies';
type FaunaKey =
  | 'reefFish'
  | 'anthias'
  | 'blueTang'
  | 'yellowTang'
  | 'parrotfish'
  | 'triggerfish'
  | 'bluefinTrevally'
  | 'garibaldi'
  | 'damsel'
  | 'koi'
  | 'salmon'
  | 'leopardShark'
  | 'reefShark'
  | 'whaleShark'
  | 'stripedMarlin'
  | 'mobula';
type PaletteKey = 'default' | 'emerald' | 'tropical' | 'pelagic' | 'jade' | 'lagoon';

interface StudioState {
  preset: PresetKey;
  time: Time;
  sun: number;
  benthos: Set<BenthosKey>;
  benthosProfile: BenthosProfile;
  benthosDensity: number;
  benthosCohesion: number;
  flora: Set<FloraKey>;
  fauna: Set<FaunaKey>;
  kelpTension: number;
  kelpReach: number;
  kelpStrands: number;
  kelpSubmerged: number;
  kelpHue: number;
  schoolSize: number;
  palette: PaletteKey;
  glints: number;
  floraCaustics: boolean;
  layers: Record<LayerKey, number>;
  quality: number | null;
  showFauna: boolean;
}

interface PresetConfig {
  key: PresetKey;
  label: string;
  base: BiomeSpec;
  baseName: string;
  supportsBenthos: boolean;
  benthos: BenthosKey[];
  benthosProfile?: BenthosProfile;
  benthosCohesion?: number;
  flora: FloraKey[];
  fauna: FaunaKey[];
  schoolSize: number;
  glints: number;
}

const PRESETS: readonly PresetConfig[] = [
  {
    key: 'kelp-forest',
    label: 'Kelp Forest',
    base: biomes.kelpForest,
    baseName: 'biomes.kelpForest',
    supportsBenthos: true,
    benthos: ['rock'],
    benthosProfile: 'auto',
    benthosCohesion: 0.66,
    flora: ['kelp', 'seagrass'],
    fauna: ['garibaldi', 'reefFish', 'leopardShark'],
    schoolSize: 35,
    glints: 0.45,
  },
  {
    key: 'reef',
    label: 'Reef',
    base: biomes.reef,
    baseName: 'biomes.reef',
    supportsBenthos: true,
    benthos: ['shelf', 'staghorn', 'table'],
    benthosProfile: 'auto',
    benthosCohesion: 0.68,
    flora: [],
    fauna: ['damsel', 'reefFish', 'anthias', 'blueTang', 'yellowTang', 'parrotfish', 'triggerfish', 'bluefinTrevally'],
    schoolSize: 22,
    glints: 0.5,
  },
  {
    key: 'pelagic',
    label: 'Pelagic',
    base: biomes.pelagic,
    baseName: 'biomes.pelagic',
    supportsBenthos: true,
    benthos: [],
    flora: [],
    fauna: ['reefFish', 'mobula', 'whaleShark', 'stripedMarlin'],
    schoolSize: 90,
    glints: 0,
  },
  {
    key: 'pond',
    label: 'Pond',
    base: biomes.pond,
    baseName: 'biomes.pond',
    supportsBenthos: true,
    benthos: [],
    flora: ['lilies'],
    fauna: ['koi'],
    schoolSize: 0,
    glints: 0.25,
  },
  {
    key: 'river',
    label: 'River',
    base: biomes.river,
    baseName: 'biomes.river',
    supportsBenthos: false,
    benthos: [],
    flora: [],
    fauna: ['salmon'],
    schoolSize: 0,
    glints: 0.4,
  },
  {
    key: 'stream',
    label: 'Stream',
    base: biomes.stream,
    baseName: 'biomes.stream',
    supportsBenthos: false,
    benthos: [],
    flora: [],
    fauna: ['salmon'],
    schoolSize: 0,
    glints: 0.42,
  },
  {
    key: 'beach',
    label: 'Beach',
    base: biomes.beach,
    baseName: 'biomes.beach',
    supportsBenthos: false,
    benthos: [],
    flora: [],
    fauna: ['reefFish', 'reefShark'],
    schoolSize: 25,
    glints: 0.5,
  },
];

const BENTHOS_ITEMS: readonly { key: BenthosKey; label: string; build: () => BenthicStamp; code: string }[] = [
  { key: 'rock', label: 'Rock Outcrops', build: () => benthos.rockOutcrops({ density: 1.55, sizeRange: [0.22, 0.48] }), code: 'benthos.rockOutcrops({ density: 1.55 })' },
  { key: 'shelf', label: 'Shelf Coral', build: () => benthos.shelfCoral({ density: 0.85, smallPerLarge: 2 }), code: 'benthos.shelfCoral({ density: 0.85, smallPerLarge: 2 })' },
  { key: 'staghorn', label: 'Staghorn', build: () => benthos.staghornCoral({ density: 1.15 }), code: 'benthos.staghornCoral({ density: 1.15 })' },
  { key: 'table', label: 'Table Coral', build: () => benthos.tableCoral({ density: 1.1 }), code: 'benthos.tableCoral({ density: 1.1 })' },
];

const PROFILE_ITEMS: readonly { key: BenthosProfile; label: string }[] = [
  { key: 'auto', label: 'Auto' },
  { key: 'shelf-dropoff', label: 'Drop-off' },
  { key: 'spur-and-groove', label: 'Spur & Groove' },
  { key: 'channel-ridges', label: 'Channel' },
  { key: 'patch-bommies', label: 'Bommies' },
  { key: 'atoll-arc', label: 'Atoll Arc' },
  { key: 'scattered', label: 'Scattered' },
];

const FLORA_ITEMS: readonly { key: FloraKey; label: string }[] = [
  { key: 'kelp', label: 'Giant Kelp' },
  { key: 'seagrass', label: 'Seagrass' },
  { key: 'lilies', label: 'Lilies' },
];

const FAUNA_ITEMS: readonly { key: FaunaKey; label: string; build: (s: StudioState) => FaunaSpawnSpec; code: (s: StudioState) => string }[] = [
  {
    key: 'reefFish',
    label: 'Reef Fish',
    build: (s) => ({ species: species.reefFish, mode: 'school', count: s.schoolSize || 24 }),
    code: (s) => `{ species: species.reefFish, mode: 'school', count: ${s.schoolSize || 24} }`,
  },
  {
    key: 'anthias',
    label: 'Anthias',
    build: () => ({ species: species.anthias, mode: 'school', count: [12, 20] }),
    code: () => `{ species: species.anthias, mode: 'school', count: [12, 20] }`,
  },
  {
    key: 'blueTang',
    label: 'Blue Tang',
    build: () => ({ species: species.blueTang, mode: 'school', count: [2, 4], spread: 140 }),
    code: () => `{ species: species.blueTang, mode: 'school', count: [2, 4], spread: 140 }`,
  },
  {
    key: 'yellowTang',
    label: 'Yellow Tang',
    build: () => ({ species: species.yellowTang, mode: 'school', count: [2, 4], spread: 140 }),
    code: () => `{ species: species.yellowTang, mode: 'school', count: [2, 4], spread: 140 }`,
  },
  {
    key: 'parrotfish',
    label: 'Parrotfish',
    build: () => ({ species: species.parrotfish, mode: 'solitary', count: [2, 3] }),
    code: () => `{ species: species.parrotfish, mode: 'solitary', count: [2, 3] }`,
  },
  {
    key: 'triggerfish',
    label: 'Triggerfish',
    build: () => ({ species: species.triggerfish, mode: 'solitary', count: [1, 2] }),
    code: () => `{ species: species.triggerfish, mode: 'solitary', count: [1, 2] }`,
  },
  {
    key: 'bluefinTrevally',
    label: 'Bluefin Trevally',
    build: () => ({ species: species.bluefinTrevally, mode: 'school', count: [2, 5], spread: 130 }),
    code: () => `{ species: species.bluefinTrevally, mode: 'school', count: [2, 5], spread: 130 }`,
  },
  {
    key: 'garibaldi',
    label: 'Garibaldi',
    build: (s) =>
      s.flora.has('kelp')
        ? { species: species.garibaldi, mode: 'resident', habitat: 'canopy', minHabitatRadius: 60, count: [2, 4] }
        : { species: species.garibaldi, mode: 'solitary', count: [4, 7] },
    code: (s) =>
      s.flora.has('kelp')
        ? `{ species: species.garibaldi, mode: 'resident', habitat: 'canopy', count: [2, 4] }`
        : `{ species: species.garibaldi, mode: 'solitary', count: [4, 7] }`,
  },
  {
    key: 'damsel',
    label: 'Damselfish',
    build: (s) =>
      s.benthos.has('shelf') || s.benthos.has('staghorn') || s.benthos.has('table')
        ? {
            species: species.damsel,
            mode: 'resident',
            habitat: 'shelter',
            minHabitatRadius: 90,
            count: [4, 6],
            clusterPalette: [
              [60, 150, 255],
              [70, 215, 205],
              [255, 210, 60],
            ],
          }
        : { species: species.damsel, mode: 'solitary', count: [8, 12] },
    code: () => `{ species: species.damsel, mode: 'resident', habitat: 'shelter', count: [8, 14] }`,
  },
  {
    key: 'koi',
    label: 'Koi',
    build: () => ({ species: species.koi, mode: 'solitary', count: [6, 10] }),
    code: () => `{ species: species.koi, mode: 'solitary', count: [6, 10] }`,
  },
  {
    key: 'salmon',
    label: 'Salmon',
    build: () => ({ species: species.salmon, mode: 'solitary', count: [6, 11] }),
    code: () => `{ species: species.salmon, mode: 'solitary', count: [6, 11] }`,
  },
  {
    key: 'leopardShark',
    label: 'Leopard Shark',
    build: () => ({ species: species.leopardShark, mode: 'solitary', count: [2, 3], depthRange: [0.6, 0.8] }),
    code: () => `{ species: species.leopardShark, mode: 'solitary', count: [2, 3], depthRange: [0.6, 0.8] }`,
  },
  {
    key: 'reefShark',
    label: 'Reef Shark',
    build: () => ({ species: species.reefShark, mode: 'solitary', count: 2 }),
    code: () => `{ species: species.reefShark, mode: 'solitary', count: 2 }`,
  },
  {
    key: 'whaleShark',
    label: 'Whale Shark',
    build: () => ({ species: species.whaleShark, mode: 'solitary', count: 1, depthRange: [0.22, 0.38] }),
    code: () => `{ species: species.whaleShark, mode: 'solitary', count: 1 }`,
  },
  {
    key: 'stripedMarlin',
    label: 'Striped Marlin',
    build: () => ({ species: species.stripedMarlin, mode: 'school', count: [2, 4], spread: 400 }),
    code: () => `{ species: species.stripedMarlin, mode: 'school', count: [2, 4], spread: 400 }`,
  },
  {
    key: 'mobula',
    label: 'Manta',
    build: () => ({ species: species.mobula, mode: 'school', count: [6, 10], spread: 220 }),
    code: () => `{ species: species.mobula, mode: 'school', count: [6, 10], spread: 220 }`,
  },
];

const PALETTES: readonly {
  key: PaletteKey;
  label: string;
  swatch: string;
  optics?: Partial<Pick<WaterOptics, 'dayRamp' | 'nightRamp' | 'absorption'>>;
}[] = [
  { key: 'default', label: 'Biome Default', swatch: 'linear-gradient(135deg,#4db8a4,#144666)' },
  {
    key: 'emerald',
    label: 'Pacific Emerald',
    swatch: '#26736a',
    optics: {
      dayRamp: [
        { at: 0, color: hexToRgb01('#59a38a') },
        { at: 0.45, color: hexToRgb01('#21706d') },
        { at: 1, color: hexToRgb01('#0b3347') },
      ],
      absorption: [0.58, 0.86, 0.82],
    },
  },
  {
    key: 'tropical',
    label: 'Tropical Reef',
    swatch: '#3ec7c4',
    optics: {
      dayRamp: [
        { at: 0, color: hexToRgb01('#b3dba3') },
        { at: 0.38, color: hexToRgb01('#5cd8cc') },
        { at: 1, color: hexToRgb01('#1480c2') },
      ],
      absorption: [0.6, 0.88, 1.0],
    },
  },
  {
    key: 'pelagic',
    label: 'Deep Pelagic',
    swatch: '#164d7d',
    optics: {
      dayRamp: [
        { at: 0, color: hexToRgb01('#1d6a9c') },
        { at: 0.55, color: hexToRgb01('#0e3c6b') },
        { at: 1, color: hexToRgb01('#071d3d') },
      ],
      absorption: [0.46, 0.78, 1.0],
    },
  },
  {
    key: 'jade',
    label: 'Jade Pond',
    swatch: '#2e6b52',
    optics: {
      dayRamp: [
        { at: 0, color: hexToRgb01('#487a60') },
        { at: 1, color: hexToRgb01('#19423a') },
      ],
      absorption: [0.62, 0.85, 0.74],
    },
  },
  {
    key: 'lagoon',
    label: 'Twilight Lagoon',
    swatch: '#2b4d6e',
    optics: {
      dayRamp: [
        { at: 0, color: hexToRgb01('#3d7f8a') },
        { at: 0.5, color: hexToRgb01('#1e4a69') },
        { at: 1, color: hexToRgb01('#0d1d38') },
      ],
      absorption: [0.54, 0.8, 0.96],
    },
  },
];

// The composable water layers, each its own optics setting, to mix and match on any scene: the surface
// ones (the runtime's surface pass) on every scene; light rays, in the water itself (water.glsl), on all
// but Beach and Stream, which draw their own.
const LAYERS = [
  { key: 'sheen', label: 'Sky Sheen', anyScene: true, get: (o: WaterOptics) => o.surfaceSheen?.strength ?? 0 },
  { key: 'sunGlints', label: 'Sun Glints', anyScene: true, get: (o: WaterOptics) => o.surfaceSheen?.glint ?? 0 },
  { key: 'veil', label: 'Sky Veil', anyScene: true, get: (o: WaterOptics) => o.surfaceSheen?.veil ?? 0 },
  { key: 'refract', label: 'Refraction', anyScene: true, get: (o: WaterOptics) => o.surfaceSheen?.refract ?? 0 },
  { key: 'foam', label: 'Foam Web', anyScene: true, get: (o: WaterOptics) => o.foam ?? 0 },
  { key: 'bubbles', label: 'Bubbles', anyScene: true, get: (o: WaterOptics) => o.bubbles ?? 0 },
  { key: 'motes', label: 'Marine Snow', anyScene: false, get: (o: WaterOptics) => o.motes ?? 0 },
  { key: 'rays', label: 'Light Rays', anyScene: false, get: (o: WaterOptics) => o.lightRays?.strength ?? 0 },
] as const;
type LayerKey = (typeof LAYERS)[number]['key'];
const layersOf = (spec: BiomeSpec) =>
  Object.fromEntries(LAYERS.map((l) => [l.key, l.get(spec.optics)])) as Record<LayerKey, number>;

const q = new URLSearchParams(location.search);
const rawScene = (q.get('scene') ?? '').toLowerCase();
const askedScene = rawScene === 'mixed-reef' ? 'reef' : rawScene;
const initialPreset = PRESETS.find((p) => p.key === askedScene) ?? PRESETS[0];
const askedProfile = (q.get('profile') ?? '').toLowerCase();
const validProfile = PROFILE_ITEMS.find((p) => p.key === askedProfile)?.key;
const askedDensity = parseFloat(q.get('density') ?? '');

const askedSun = parseFloat(q.get('sun') ?? '');
const initialSun = Number.isFinite(askedSun) ? ((askedSun % 24) + 24) % 24 : q.get('time') === 'night' ? 0 : 12;

const state: StudioState = {
  preset: initialPreset.key,
  time: q.get('time') === 'night' ? 'night' : 'day',
  sun: initialSun,
  benthos: new Set(initialPreset.benthos),
  benthosProfile: validProfile ?? initialPreset.benthosProfile ?? 'auto',
  benthosDensity: Number.isFinite(askedDensity) ? Math.min(1.8, Math.max(0.3, askedDensity)) : 1,
  benthosCohesion: initialPreset.benthosCohesion ?? 0.68,
  flora: new Set(initialPreset.flora),
  fauna: new Set(initialPreset.fauna),
  kelpTension: 0.22,
  kelpReach: 465,
  kelpStrands: 9,
  kelpSubmerged: 0.36,
  kelpHue: 46,
  schoolSize: initialPreset.schoolSize,
  palette: 'default',
  glints: initialPreset.glints,
  floraCaustics: true,
  layers: layersOf(initialPreset.base),
  quality: null,
  showFauna: true,
};

let rev = 0;
let pond: Pond | null = null;

function getPreset(key: PresetKey): PresetConfig {
  return PRESETS.find((p) => p.key === key) ?? PRESETS[0];
}

function buildActiveBiome(): BiomeSpec {
  const preset = getPreset(state.preset);
  const soloShelf = state.benthos.size === 1 && state.benthos.has('shelf');
  const bList: BenthicStamp[] = preset.supportsBenthos
    ? soloShelf
      ? [benthos.shelfCoral()]
      : BENTHOS_ITEMS.filter((b) => state.benthos.has(b.key)).map((b) => b.build())
    : [...preset.base.benthos];
  const rockOnly = state.benthos.size === 1 && state.benthos.has('rock');

  const fList: FloraSpec[] = [];
  if (state.flora.has('seagrass')) fList.push(flora.seagrass({ density: 0.9 }));
  if (state.flora.has('kelp')) {
    const anchorOn = state.benthos.has('rock') ? 'outcrop' : state.preset === 'river' || state.preset === 'stream' ? 'lee' : 'outcrop';
    const stalkLength = +(state.kelpReach / 310).toFixed(2);
    fList.push(
      flora.kelpForest({
        anchorOn,
        stalksPerCluster: [Math.max(4, state.kelpStrands - 3), state.kelpStrands + 3],
        reach: [230, 395],
        stalkLength,
        tension: state.kelpTension,
        submergedRatio: state.kelpSubmerged,
        hue: state.kelpHue,
      }),
    );
  }
  if (state.flora.has('lilies')) fList.push(flora.lilies());

  const faunaList: FaunaSpawnSpec[] = FAUNA_ITEMS.filter((f) => state.fauna.has(f.key)).map((f) => f.build(state));
  const pal = PALETTES.find((p) => p.key === state.palette);

  return preset.base.extend({
    id: `${preset.key}-${++rev}`,
    benthos: bList,
    benthosLayout:
      preset.supportsBenthos && bList.length > 0
        ? {
            profile:
              state.benthosProfile === 'auto' && rockOnly
                ? ['shelf-dropoff', 'channel-ridges', 'patch-bommies']
                : state.benthosProfile,
            density: state.benthosDensity,
            cohesion: state.benthosCohesion,
            reefBase: true,
          }
        : undefined,
    flora: fList,
    fauna: faunaList,
    optics: {
      ...(pal?.optics ?? {}),
      caustics: { glintStrength: state.glints },
      surfaceSheen: { strength: state.layers.sheen, glint: state.layers.sunGlints, veil: state.layers.veil, refract: state.layers.refract },
      lightRays: { strength: state.layers.rays },
      bubbles: state.layers.bubbles,
      foam: state.layers.foam,
      motes: state.layers.motes,
      floraCaustics: state.floraCaustics,
    },
  });
}

function mountPond() {
  pond?.destroy();
  pond = createPond({
    biome: buildActiveBiome(),
    sun: state.sun,
    fish: state.showFauna,
    quality: state.quality ?? undefined,
    zIndex: 0,
  });
}

let applyTimer = 0;
function applyChanges(delay = 140) {
  window.clearTimeout(applyTimer);
  applyTimer = window.setTimeout(() => {
    pond?.setBiome(buildActiveBiome());
  }, delay);
}

function generateSnippet(): string {
  const preset = getPreset(state.preset);
  const bLines = preset.supportsBenthos
    ? BENTHOS_ITEMS.filter((b) => state.benthos.has(b.key)).map((b) => `    ${b.code},`)
    : [];
  const fLines: string[] = [];
  if (state.flora.has('seagrass')) fLines.push('    flora.seagrass({ density: 0.9 }),');
  if (state.flora.has('kelp')) {
    const stalkLength = +(state.kelpReach / 310).toFixed(2);
    fLines.push(
      `    flora.kelpForest({ anchorOn: 'outcrop', stalksPerCluster: [${Math.max(4, state.kelpStrands - 3)}, ${state.kelpStrands + 3}], reach: [230, 395], stalkLength: ${stalkLength}, tension: ${state.kelpTension.toFixed(2)}, submergedRatio: ${state.kelpSubmerged.toFixed(2)}, hue: ${state.kelpHue} }),`,
    );
  }
  if (state.flora.has('lilies')) fLines.push('    flora.lilies(),');
  const faLines = FAUNA_ITEMS.filter((f) => state.fauna.has(f.key)).map((f) => `    ${f.code(state)},`);

  const parts: string[] = [`  id: 'custom-${state.preset}',`];
  if (preset.supportsBenthos) {
    parts.push(`  benthos: [\n${bLines.join('\n')}\n  ],`);
    if (state.benthos.size > 0) {
      parts.push(
        `  benthosLayout: { profile: '${state.benthosProfile}', density: ${state.benthosDensity.toFixed(2)}, cohesion: ${state.benthosCohesion.toFixed(2)} },`,
      );
    }
  }
  parts.push(`  flora: [\n${fLines.join('\n')}\n  ],`);
  parts.push(`  fauna: [\n${faLines.join('\n')}\n  ],`);
  const L = state.layers;
  const f2 = (v: number) => v.toFixed(2);
  const layerOpts = [
    L.sheen || L.sunGlints || L.veil || L.refract
      ? `surfaceSheen: { strength: ${f2(L.sheen)}, glint: ${f2(L.sunGlints)}, veil: ${f2(L.veil)}, refract: ${f2(L.refract)} }`
      : '',
    L.rays ? `lightRays: { strength: ${f2(L.rays)} }` : '',
    L.bubbles ? `bubbles: ${f2(L.bubbles)}` : '',
    L.foam ? `foam: ${f2(L.foam)}` : '',
    L.motes ? `motes: ${f2(L.motes)}` : '',
    state.floraCaustics ? '' : 'floraCaustics: false',
  ].filter(Boolean);
  parts.push(`  optics: { ${[`caustics: { glintStrength: ${f2(state.glints)} }`, ...layerOpts].join(', ')} },`);

  const timeOpt = state.sun === 12 || state.sun === 0 ? `time: '${state.time}'` : `sun: ${state.sun}`;
  return `import { createPond, biomes, benthos, flora, species } from 'koipond-sim';\n\nconst customBiome = ${preset.baseName}.extend({\n${parts.join('\n')}\n});\n\ncreatePond({ biome: customBiome, ${timeOpt} });\n`;
}

// ── DOM wiring ───────────────────────────────────────────────────────────────
const hudEl = document.getElementById('hud')!;
const presetPills = document.getElementById('preset-pills')!;
const benthosPills = document.getElementById('benthos-pills')!;
const benthosNote = document.getElementById('benthos-note')!;
const benthosLayoutControls = document.getElementById('benthos-layout-controls')!;
const profilePills = document.getElementById('profile-pills')!;
const floraPills = document.getElementById('flora-pills')!;
const kelpSliders = document.getElementById('kelp-sliders')!;
const faunaPills = document.getElementById('fauna-pills')!;
const schoolRow = document.getElementById('school-row')!;
const palettePills = document.getElementById('palette-pills')!;
const qualityPills = document.getElementById('quality-pills')!;

const btnTime = document.getElementById('btn-time') as HTMLButtonElement;
const btnReroll = document.getElementById('btn-reroll') as HTMLButtonElement;
const btnToggle = document.getElementById('btn-toggle') as HTMLButtonElement;
const btnFish = document.getElementById('btn-fish') as HTMLButtonElement;
const btnCopy = document.getElementById('btn-copy') as HTMLButtonElement;

const slSun = document.getElementById('sl-sun') as HTMLInputElement;
const valSun = document.getElementById('val-sun')!;
const slBenthosDensity = document.getElementById('sl-benthos-density') as HTMLInputElement;
const slBenthosCohesion = document.getElementById('sl-benthos-cohesion') as HTMLInputElement;
const slTension = document.getElementById('sl-tension') as HTMLInputElement;
const slReach = document.getElementById('sl-reach') as HTMLInputElement;
const slStrands = document.getElementById('sl-strands') as HTMLInputElement;
const slSubmerged = document.getElementById('sl-submerged') as HTMLInputElement;
const slHue = document.getElementById('sl-hue') as HTMLInputElement;
const slSchool = document.getElementById('sl-school') as HTMLInputElement;
const slGlints = document.getElementById('sl-glints') as HTMLInputElement;

const valBenthosDensity = document.getElementById('val-benthos-density')!;
const valBenthosCohesion = document.getElementById('val-benthos-cohesion')!;
const valTension = document.getElementById('val-tension')!;
const valReach = document.getElementById('val-reach')!;
const valStrands = document.getElementById('val-strands')!;
const valSubmerged = document.getElementById('val-submerged')!;
const valHue = document.getElementById('val-hue')!;
const valSchool = document.getElementById('val-school')!;
const valGlints = document.getElementById('val-glints')!;
const layerNote = document.getElementById('layer-note')!;
const layerRows = LAYERS.map((l) => {
  const row = document.createElement('div');
  row.className = 'slider-row';
  row.innerHTML = `<label for="sl-${l.key}">${l.label}</label><input id="sl-${l.key}" type="range" min="0" max="1" step="0.05" /><span class="val"></span>`;
  const input = row.querySelector('input')!;
  const val = row.querySelector('span')!;
  input.addEventListener('input', () => {
    state.layers[l.key] = parseFloat(input.value);
    val.textContent = state.layers[l.key].toFixed(2);
    applyChanges(120);
  });
  document.getElementById('layer-sliders')!.appendChild(row);
  return { key: l.key, anyScene: l.anyScene, input, val };
});

function syncSliders() {
  slBenthosDensity.value = String(state.benthosDensity);
  valBenthosDensity.textContent = `${state.benthosDensity.toFixed(2)}×`;
  slBenthosCohesion.value = String(state.benthosCohesion);
  valBenthosCohesion.textContent = state.benthosCohesion.toFixed(2);
  slTension.value = String(state.kelpTension);
  valTension.textContent = state.kelpTension.toFixed(2);
  slReach.value = String(state.kelpReach);
  valReach.textContent = `${state.kelpReach}px`;
  slStrands.value = String(state.kelpStrands);
  valStrands.textContent = String(state.kelpStrands);
  slSubmerged.value = String(state.kelpSubmerged);
  valSubmerged.textContent = `${Math.round(state.kelpSubmerged * 100)}%`;
  slHue.value = String(state.kelpHue);
  valHue.textContent = `${state.kelpHue}°`;
  slSchool.value = String(state.schoolSize);
  valSchool.textContent = String(state.schoolSize);
  slGlints.value = String(state.glints);
  valGlints.textContent = state.glints.toFixed(2);
  const composable = getPreset(state.preset).supportsBenthos; // Beach & Stream: their own shaders
  layerNote.style.display = composable ? 'none' : 'block';
  for (const r of layerRows) {
    r.input.value = String(state.layers[r.key]);
    r.input.disabled = !composable && !r.anyScene;
    r.val.textContent = state.layers[r.key].toFixed(2);
  }
  slSun.value = String(state.sun);
  valSun.textContent = `${formatSolarHour(state.sun)} · ${solarPhaseLabel(state.sun)}`;
  btnTime.textContent = state.sun >= 6 && state.sun < 18 ? 'Night' : 'Day';
  btnFish.textContent = state.showFauna ? 'Fauna: On' : 'Fauna: Off';
  btnFish.classList.toggle('active', state.showFauna);
  benthosLayoutControls.style.display = composable && state.benthos.size > 0 ? 'flex' : 'none';
  kelpSliders.style.display = state.flora.has('kelp') ? 'flex' : 'none';
  schoolRow.style.display = state.fauna.has('reefFish') ? 'grid' : 'none';
}

function renderAllPills() {
  const preset = getPreset(state.preset);

  presetPills.innerHTML = '';
  for (const p of PRESETS) {
    const b = document.createElement('button');
    b.textContent = p.label;
    if (p.key === state.preset) b.className = 'active';
    b.addEventListener('click', () => {
      state.preset = p.key;
      state.benthos = new Set(p.benthos);
      state.benthosProfile = p.benthosProfile ?? 'auto';
      state.benthosDensity = 1;
      state.benthosCohesion = p.benthosCohesion ?? 0.68;
      state.flora = new Set(p.flora);
      state.fauna = new Set(p.fauna);
      state.schoolSize = p.schoolSize;
      state.glints = p.glints;
      state.layers = layersOf(p.base);
      state.palette = 'default';
      syncSliders();
      renderAllPills();
      applyChanges(0);
    });
    presetPills.appendChild(b);
  }

  benthosPills.innerHTML = '';
  benthosNote.style.display = preset.supportsBenthos ? 'none' : 'block';
  for (const item of BENTHOS_ITEMS) {
    const b = document.createElement('button');
    b.textContent = item.label;
    b.disabled = !preset.supportsBenthos;
    if (preset.supportsBenthos && state.benthos.has(item.key)) b.className = 'active';
    b.addEventListener('click', () => {
      if (state.benthos.has(item.key)) state.benthos.delete(item.key);
      else state.benthos.add(item.key);
      syncSliders();
      renderAllPills();
      applyChanges(60);
    });
    benthosPills.appendChild(b);
  }

  profilePills.innerHTML = '';
  for (const item of PROFILE_ITEMS) {
    const b = document.createElement('button');
    b.textContent = item.label;
    b.disabled = !preset.supportsBenthos || state.benthos.size === 0;
    if (state.benthosProfile === item.key) b.className = 'active';
    b.addEventListener('click', () => {
      state.benthosProfile = item.key;
      renderAllPills();
      applyChanges(40);
    });
    profilePills.appendChild(b);
  }

  floraPills.innerHTML = '';
  for (const item of FLORA_ITEMS) {
    const b = document.createElement('button');
    b.textContent = item.label;
    if (state.flora.has(item.key)) b.className = 'active';
    b.addEventListener('click', () => {
      if (state.flora.has(item.key)) state.flora.delete(item.key);
      else state.flora.add(item.key);
      syncSliders();
      renderAllPills();
      applyChanges(60);
    });
    floraPills.appendChild(b);
  }
  const caustics = document.createElement('button');
  caustics.textContent = 'Plant Caustics';
  caustics.title = 'Caustic glints rippling over submerged kelp & seagrass';
  if (state.floraCaustics) caustics.className = 'active';
  caustics.addEventListener('click', () => {
    state.floraCaustics = !state.floraCaustics;
    renderAllPills();
    applyChanges(60);
  });
  floraPills.appendChild(caustics);

  faunaPills.innerHTML = '';
  for (const item of FAUNA_ITEMS) {
    const b = document.createElement('button');
    b.textContent = item.label;
    if (state.fauna.has(item.key)) b.className = 'active';
    b.addEventListener('click', () => {
      if (state.fauna.has(item.key)) state.fauna.delete(item.key);
      else {
        state.fauna.add(item.key);
        if (item.key === 'reefFish' && state.schoolSize === 0) state.schoolSize = 30;
      }
      syncSliders();
      renderAllPills();
      applyChanges(60);
    });
    faunaPills.appendChild(b);
  }

  palettePills.innerHTML = '';
  for (const pal of PALETTES) {
    const b = document.createElement('button');
    const sw = document.createElement('span');
    sw.className = 'swatch';
    sw.style.background = pal.swatch;
    b.appendChild(sw);
    b.appendChild(document.createTextNode(pal.label));
    if (pal.key === state.palette) b.className = 'active';
    b.addEventListener('click', () => {
      state.palette = pal.key;
      renderAllPills();
      applyChanges(40);
    });
    palettePills.appendChild(b);
  }

  qualityPills.innerHTML = '';
  for (const qVal of [null, 0, 1, 2, 3, 4] as const) {
    const b = document.createElement('button');
    b.textContent = qVal === null ? 'Auto' : qVal === 0 ? '0 (Ultra)' : String(qVal);
    if (state.quality === qVal) b.className = 'active';
    b.addEventListener('click', () => {
      state.quality = qVal;
      renderAllPills();
      mountPond();
    });
    qualityPills.appendChild(b);
  }
}

// Tabs
for (const tabBtn of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
  tabBtn.addEventListener('click', () => {
    const target = tabBtn.dataset.tab!;
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
      b.classList.toggle('active', b === tabBtn);
    }
    for (const pane of document.querySelectorAll<HTMLElement>('.tab-pane')) {
      pane.classList.toggle('active', pane.id === `tab-${target}`);
    }
  });
}

// Sliders
slBenthosDensity.addEventListener('input', () => {
  state.benthosDensity = parseFloat(slBenthosDensity.value);
  valBenthosDensity.textContent = `${state.benthosDensity.toFixed(2)}×`;
  applyChanges(140);
});
slBenthosCohesion.addEventListener('input', () => {
  state.benthosCohesion = parseFloat(slBenthosCohesion.value);
  valBenthosCohesion.textContent = state.benthosCohesion.toFixed(2);
  applyChanges(140);
});
slTension.addEventListener('input', () => {
  state.kelpTension = parseFloat(slTension.value);
  valTension.textContent = state.kelpTension.toFixed(2);
  applyChanges(160);
});
slReach.addEventListener('input', () => {
  state.kelpReach = parseInt(slReach.value, 10);
  valReach.textContent = `${state.kelpReach}px`;
  applyChanges(160);
});
slStrands.addEventListener('input', () => {
  state.kelpStrands = parseInt(slStrands.value, 10);
  valStrands.textContent = String(state.kelpStrands);
  applyChanges(160);
});
slSubmerged.addEventListener('input', () => {
  state.kelpSubmerged = parseFloat(slSubmerged.value);
  valSubmerged.textContent = `${Math.round(state.kelpSubmerged * 100)}%`;
  applyChanges(160);
});
slHue.addEventListener('input', () => {
  state.kelpHue = parseInt(slHue.value, 10);
  valHue.textContent = `${state.kelpHue}°`;
  applyChanges(160);
});
slSchool.addEventListener('input', () => {
  state.schoolSize = parseInt(slSchool.value, 10);
  valSchool.textContent = String(state.schoolSize);
  applyChanges(160);
});
slGlints.addEventListener('input', () => {
  state.glints = parseFloat(slGlints.value);
  valGlints.textContent = state.glints.toFixed(2);
  applyChanges(120);
});

slSun.addEventListener('input', () => {
  state.sun = parseFloat(slSun.value);
  state.time = state.sun >= 6 && state.sun < 18 ? 'day' : 'night';
  valSun.textContent = `${formatSolarHour(state.sun)} · ${solarPhaseLabel(state.sun)}`;
  btnTime.textContent = state.time === 'day' ? 'Night' : 'Day';
  pond?.setSun(state.sun);
});

// Top & utility buttons
btnTime.addEventListener('click', () => {
  const toNight = state.sun >= 6 && state.sun < 18;
  state.sun = toNight ? 0 : 12;
  state.time = toNight ? 'night' : 'day';
  slSun.value = String(state.sun);
  valSun.textContent = `${formatSolarHour(state.sun)} · ${solarPhaseLabel(state.sun)}`;
  btnTime.textContent = toNight ? 'Day' : 'Night';
  pond?.setSun(state.sun);
});
btnReroll.addEventListener('click', () => {
  pond?.setBiome(buildActiveBiome());
});
const toggleHud = () => {
  hudEl.classList.toggle('collapsed');
  btnToggle.textContent = hudEl.classList.contains('collapsed') ? 'Controls' : 'Hide';
};
btnToggle.addEventListener('click', toggleHud);
window.addEventListener('keydown', (e) => {
  if (e.key === 'h' || e.key === 'H') {
    if (document.activeElement?.tagName !== 'INPUT') toggleHud();
  }
});

btnFish.addEventListener('click', () => {
  state.showFauna = !state.showFauna;
  syncSliders();
  mountPond();
});

btnCopy.addEventListener('click', async () => {
  const code = generateSnippet();
  try {
    await navigator.clipboard.writeText(code);
    btnCopy.textContent = 'Copied!';
  } catch {
    btnCopy.textContent = 'Logged to console';
    console.log(code);
  }
  window.setTimeout(() => {
    btnCopy.textContent = 'Copy JS Snippet';
  }, 1500);
});

syncSliders();
renderAllPills();
mountPond();
