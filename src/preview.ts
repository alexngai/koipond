// Interactive Koi Pond Studio playground (preview.html): lets users switch curated biomes,
// mix & match benthic coral/rock structures, dynamic flora (with live giant kelp tuning),
// all 12 built-in fauna species, water palettes, quality tiers, and copy a ready-to-use
// `koipond-sim` TypeScript/JS snippet for their custom composition.
import {
  benthos,
  biomes,
  createPond,
  flora,
  hexToRgb01,
  species,
  type BenthicStamp,
  type BiomeSpec,
  type FaunaSpawnSpec,
  type FloraSpec,
  type Pond,
  type Time,
  type WaterOptics,
} from './index';

type PresetKey = 'kelp-forest' | 'mixed-reef' | 'pelagic' | 'reef' | 'pond' | 'stream' | 'beach';
type BenthosKey = 'rock' | 'shelf' | 'brain' | 'staghorn' | 'table';
type FloraKey = 'kelp' | 'seagrass' | 'lilies';
type FaunaKey =
  | 'reefFish'
  | 'garibaldi'
  | 'damsel'
  | 'koi'
  | 'salmon'
  | 'leopardShark'
  | 'reefShark'
  | 'whaleShark'
  | 'mantaRay'
  | 'eagleRay'
  | 'humpbackWhale'
  | 'orca';
type PaletteKey = 'default' | 'emerald' | 'tropical' | 'pelagic' | 'jade' | 'lagoon';

interface StudioState {
  preset: PresetKey;
  time: Time;
  benthos: Set<BenthosKey>;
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
  sheen: number;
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
  flora: FloraKey[];
  fauna: FaunaKey[];
  schoolSize: number;
  glints: number;
  sheen: number;
}

const PRESETS: readonly PresetConfig[] = [
  {
    key: 'kelp-forest',
    label: 'Kelp Forest',
    base: biomes.kelpForest,
    baseName: 'biomes.kelpForest',
    supportsBenthos: true,
    benthos: ['rock'],
    flora: ['kelp', 'seagrass'],
    fauna: ['garibaldi', 'reefFish', 'leopardShark', 'humpbackWhale'],
    schoolSize: 35,
    glints: 0.45,
    sheen: 0,
  },
  {
    key: 'mixed-reef',
    label: 'Mixed Reef',
    base: biomes.reef,
    baseName: 'biomes.reef',
    supportsBenthos: true,
    benthos: ['shelf', 'staghorn', 'brain', 'table', 'rock'],
    flora: ['seagrass'],
    fauna: ['damsel', 'reefFish', 'reefShark', 'mantaRay', 'humpbackWhale'],
    schoolSize: 45,
    glints: 0.5,
    sheen: 0,
  },
  {
    key: 'pelagic',
    label: 'Pelagic',
    base: biomes.pelagic,
    baseName: 'biomes.pelagic',
    supportsBenthos: true,
    benthos: [],
    flora: [],
    fauna: ['reefFish', 'mantaRay', 'eagleRay', 'whaleShark', 'humpbackWhale', 'orca'],
    schoolSize: 30,
    glints: 0.62,
    sheen: 0.72,
  },
  {
    key: 'reef',
    label: 'Reef',
    base: biomes.reef,
    baseName: 'biomes.reef',
    supportsBenthos: true,
    benthos: ['shelf'],
    flora: [],
    fauna: ['damsel', 'reefFish', 'reefShark'],
    schoolSize: 45,
    glints: 0.5,
    sheen: 0,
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
    sheen: 0,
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
    glints: 0.4,
    sheen: 0,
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
    sheen: 0,
  },
];

const BENTHOS_ITEMS: readonly { key: BenthosKey; label: string; build: () => BenthicStamp; code: string }[] = [
  { key: 'rock', label: 'Rock Outcrops', build: () => benthos.rockOutcrops({ density: 1.75, sizeRange: [0.2, 0.46] }), code: 'benthos.rockOutcrops({ density: 1.75 })' },
  { key: 'shelf', label: 'Shelf Coral', build: () => benthos.shelfCoral({ density: 0.65, smallPerLarge: 1 }), code: 'benthos.shelfCoral({ density: 0.65 })' },
  { key: 'brain', label: 'Brain Coral', build: () => benthos.brainCoral({ density: 1.15 }), code: 'benthos.brainCoral({ density: 1.15 })' },
  { key: 'staghorn', label: 'Staghorn', build: () => benthos.staghornCoral({ density: 1.15 }), code: 'benthos.staghornCoral({ density: 1.15 })' },
  { key: 'table', label: 'Table Coral', build: () => benthos.tableCoral({ density: 1.0 }), code: 'benthos.tableCoral({ density: 1.0 })' },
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
      s.benthos.has('shelf') || s.benthos.has('brain') || s.benthos.has('staghorn') || s.benthos.has('table')
        ? {
            species: species.damsel,
            mode: 'resident',
            habitat: 'shelter',
            minHabitatRadius: 65,
            count: [8, 14],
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
    key: 'mantaRay',
    label: 'Manta Ray',
    build: () => ({ species: species.mantaRay, mode: 'solitary', count: 2, depthRange: [0.18, 0.34] }),
    code: () => `{ species: species.mantaRay, mode: 'solitary', count: 2 }`,
  },
  {
    key: 'eagleRay',
    label: 'Eagle Ray',
    build: () => ({ species: species.eagleRay, mode: 'solitary', count: 1, depthRange: [0.22, 0.36] }),
    code: () => `{ species: species.eagleRay, mode: 'solitary', count: 1 }`,
  },
  {
    key: 'humpbackWhale',
    label: 'Humpback',
    build: (s) =>
      s.preset === 'pelagic'
        ? { species: species.humpbackWhale, mode: 'solitary', count: 1, depthRange: [0.14, 0.28] }
        : { species: species.humpbackWhale, mode: 'visitor', count: 1, every: [35, 70], initialDelay: [6, 14] },
    code: () => `{ species: species.humpbackWhale, mode: 'visitor', count: 1, every: [35, 70] }`,
  },
  {
    key: 'orca',
    label: 'Orca',
    build: () => ({ species: species.orca, mode: 'solitary', count: 2, depthRange: [0.16, 0.32] }),
    code: () => `{ species: species.orca, mode: 'solitary', count: 2 }`,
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

const q = new URLSearchParams(location.search);
const askedScene = (q.get('scene') ?? '').toLowerCase();
const initialPreset = PRESETS.find((p) => p.key === askedScene) ?? PRESETS[0];

const state: StudioState = {
  preset: initialPreset.key,
  time: q.get('time') === 'night' ? 'night' : 'day',
  benthos: new Set(initialPreset.benthos),
  flora: new Set(initialPreset.flora),
  fauna: new Set(initialPreset.fauna),
  kelpTension: 0.22,
  kelpReach: 310,
  kelpStrands: 9,
  kelpSubmerged: 0.36,
  kelpHue: 46,
  schoolSize: initialPreset.schoolSize,
  palette: 'default',
  glints: initialPreset.glints,
  sheen: initialPreset.sheen,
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
  const bList: BenthicStamp[] = preset.supportsBenthos
    ? BENTHOS_ITEMS.filter((b) => state.benthos.has(b.key)).map((b) => b.build())
    : [...preset.base.benthos];

  const fList: FloraSpec[] = [];
  if (state.flora.has('seagrass')) fList.push(flora.seagrass({ density: 0.9 }));
  if (state.flora.has('kelp')) {
    const anchorOn = state.benthos.has('rock') ? 'outcrop' : state.preset === 'stream' ? 'lee' : 'outcrop';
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
    flora: fList,
    fauna: faunaList,
    optics: {
      ...(pal?.optics ?? {}),
      caustics: { glintStrength: state.glints },
      surfaceSheen: { strength: state.sheen, glint: +(state.sheen * 1.04).toFixed(2) },
    },
  });
}

function mountPond() {
  pond?.destroy();
  pond = createPond({
    biome: buildActiveBiome(),
    time: state.time,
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
  if (preset.supportsBenthos) parts.push(`  benthos: [\n${bLines.join('\n')}\n  ],`);
  parts.push(`  flora: [\n${fLines.join('\n')}\n  ],`);
  parts.push(`  fauna: [\n${faLines.join('\n')}\n  ],`);
  const sheenOpt =
    state.sheen > 0
      ? `, surfaceSheen: { strength: ${state.sheen.toFixed(2)}, glint: ${(state.sheen * 1.04).toFixed(2)} }`
      : '';
  parts.push(`  optics: { caustics: { glintStrength: ${state.glints.toFixed(2)} }${sheenOpt} },`);

  return `import { createPond, biomes, benthos, flora, species } from 'koipond-sim';\n\nconst customBiome = ${preset.baseName}.extend({\n${parts.join('\n')}\n});\n\ncreatePond({ biome: customBiome, time: '${state.time}' });\n`;
}

// ── DOM wiring ───────────────────────────────────────────────────────────────
const hudEl = document.getElementById('hud')!;
const presetPills = document.getElementById('preset-pills')!;
const benthosPills = document.getElementById('benthos-pills')!;
const benthosNote = document.getElementById('benthos-note')!;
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

const slTension = document.getElementById('sl-tension') as HTMLInputElement;
const slReach = document.getElementById('sl-reach') as HTMLInputElement;
const slStrands = document.getElementById('sl-strands') as HTMLInputElement;
const slSubmerged = document.getElementById('sl-submerged') as HTMLInputElement;
const slHue = document.getElementById('sl-hue') as HTMLInputElement;
const slSchool = document.getElementById('sl-school') as HTMLInputElement;
const slGlints = document.getElementById('sl-glints') as HTMLInputElement;
const slSheen = document.getElementById('sl-sheen') as HTMLInputElement;

const valTension = document.getElementById('val-tension')!;
const valReach = document.getElementById('val-reach')!;
const valStrands = document.getElementById('val-strands')!;
const valSubmerged = document.getElementById('val-submerged')!;
const valHue = document.getElementById('val-hue')!;
const valSchool = document.getElementById('val-school')!;
const valGlints = document.getElementById('val-glints')!;
const valSheen = document.getElementById('val-sheen')!;

function syncSliders() {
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
  slSheen.value = String(state.sheen);
  valSheen.textContent = state.sheen.toFixed(2);
  btnTime.textContent = state.time === 'day' ? 'Night' : 'Day';
  btnFish.textContent = state.showFauna ? 'Fauna: On' : 'Fauna: Off';
  btnFish.classList.toggle('active', state.showFauna);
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
      state.flora = new Set(p.flora);
      state.fauna = new Set(p.fauna);
      state.schoolSize = p.schoolSize;
      state.glints = p.glints;
      state.sheen = p.sheen;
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
      renderAllPills();
      applyChanges(60);
    });
    benthosPills.appendChild(b);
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
slSheen.addEventListener('input', () => {
  state.sheen = parseFloat(slSheen.value);
  valSheen.textContent = state.sheen.toFixed(2);
  applyChanges(120);
});

// Top & utility buttons
btnTime.addEventListener('click', () => {
  state.time = state.time === 'day' ? 'night' : 'day';
  btnTime.textContent = state.time === 'day' ? 'Night' : 'Day';
  pond?.setTime(state.time);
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
