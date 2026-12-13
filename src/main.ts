// The new tab page: the water and its fish, a clock and a search box over them, a settings
// dialog (with a collapsible Advanced section for global performance + per-scene tuning) behind
// the gear, and a button beside it that rerolls the random layout.
import './style.css';
import {
  createPond,
  formatSolarHour,
  hexToRgb01,
  resolveBiome,
  solarHourAt,
  solarPhaseLabel,
  solarTimesAt,
  species,
  type BiomeSpec,
  type FaunaSpawnSpec,
  type Scene,
  type WaterOptics,
} from './index';
import {
  load,
  save,
  valid,
  STORED_SCENES,
  type PaletteKey,
  type QualitySetting,
  type SceneKey,
  type SceneOverrides,
  type Settings,
  type StoredScene,
} from './settings';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const PALETTE_OPTICS: Record<PaletteKey, Partial<Pick<WaterOptics, 'dayRamp' | 'absorption'>> | undefined> = {
  default: undefined,
  emerald: {
    dayRamp: [
      { at: 0, color: hexToRgb01('#59a38a') },
      { at: 0.45, color: hexToRgb01('#21706d') },
      { at: 1, color: hexToRgb01('#0b3347') },
    ],
    absorption: [0.58, 0.86, 0.82],
  },
  tropical: {
    dayRamp: [
      { at: 0, color: hexToRgb01('#b3dba3') },
      { at: 0.38, color: hexToRgb01('#5cd8cc') },
      { at: 1, color: hexToRgb01('#1480c2') },
    ],
    absorption: [0.6, 0.88, 1.0],
  },
  pelagic: {
    dayRamp: [
      { at: 0, color: hexToRgb01('#1d6a9c') },
      { at: 0.55, color: hexToRgb01('#0e3c6b') },
      { at: 1, color: hexToRgb01('#071d3d') },
    ],
    absorption: [0.46, 0.78, 1.0],
  },
  jade: {
    dayRamp: [
      { at: 0, color: hexToRgb01('#487a60') },
      { at: 1, color: hexToRgb01('#19423a') },
    ],
    absorption: [0.62, 0.85, 0.74],
  },
  lagoon: {
    dayRamp: [
      { at: 0, color: hexToRgb01('#3d7f8a') },
      { at: 0.5, color: hexToRgb01('#1e4a69') },
      { at: 1, color: hexToRgb01('#0d1d38') },
    ],
    absorption: [0.54, 0.8, 0.96],
  },
};

const SPECIES_LABELS: Record<string, string> = {
  'reef-fish': 'Reef Fish',
  'reef-shark': 'Reef Shark',
  salmon: 'Salmon',
  koi: 'Koi',
  damsel: 'Damselfish',
  'manta-ray': 'Manta Ray',
  mobula: 'Mobula Rays',
  'eagle-ray': 'Eagle Ray',
  'humpback-whale': 'Humpback Whale',
  orca: 'Orca Pod',
  'whale-shark': 'Whale Shark',
  'striped-marlin': 'Striped Marlin',
  'leopard-shark': 'Leopard Shark',
  garibaldi: 'Garibaldi',
  'blue-tang': 'Blue Tang',
  'yellow-tang': 'Yellow Tang',
  anthias: 'Anthias',
  parrotfish: 'Parrotfish',
  triggerfish: 'Triggerfish',
  'bluefin-trevally': 'Bluefin Trevally',
};

type ExtraSpeciesEntry = { id: string; label: string; spawn: FaunaSpawnSpec };
type SceneMeta = {
  label: string;
  composable: boolean;
  hasFlora: boolean;
  extraSpecies: readonly ExtraSpeciesEntry[];
};

const SCENE_META: Record<SceneKey, SceneMeta> = {
  reef: {
    label: 'Reef',
    composable: true,
    hasFlora: false,
    extraSpecies: [
      { id: 'manta-ray', label: 'Manta Ray', spawn: { species: species.mantaRay, mode: 'solitary', count: 1, depthRange: [0.22, 0.45] } },
      { id: 'reef-shark', label: 'Reef Shark', spawn: { species: species.reefShark, mode: 'solitary', count: 1, depthRange: [0.45, 0.72] } },
    ],
  },
  'kelp-forest': {
    label: 'Kelp Forest',
    composable: true,
    hasFlora: true,
    extraSpecies: [
      { id: 'reef-shark', label: 'Reef Shark', spawn: { species: species.reefShark, mode: 'solitary', count: 1, depthRange: [0.45, 0.72] } },
    ],
  },
  pelagic: {
    label: 'Pelagic',
    composable: true,
    hasFlora: false,
    extraSpecies: [
      { id: 'manta-ray', label: 'Manta Ray', spawn: { species: species.mantaRay, mode: 'solitary', count: [1, 2], depthRange: [0.24, 0.5] } },
    ],
  },
  pond: {
    label: 'Pond',
    composable: true,
    hasFlora: true,
    extraSpecies: [],
  },
  stream: {
    label: 'Stream',
    composable: false,
    hasFlora: false,
    extraSpecies: [],
  },
  river: {
    label: 'River',
    composable: false,
    hasFlora: false,
    extraSpecies: [],
  },
  beach: {
    label: 'Beach',
    composable: false,
    hasFlora: false,
    extraSpecies: [
      { id: 'bluefin-trevally', label: 'Bluefin Trevally', spawn: { species: species.bluefinTrevally, mode: 'school', count: [2, 4], spread: 120, wade: 1.5 } },
    ],
  },
};

type OpticsSliderKey = 'glints' | 'sheen' | 'sunGlints' | 'rays' | 'bubbles' | 'motes';
const OPTICS_SLIDERS: readonly { key: OpticsSliderKey; composableOnly: boolean; get: (o: WaterOptics) => number }[] = [
  { key: 'glints', composableOnly: false, get: (o) => o.caustics.glintStrength },
  { key: 'sheen', composableOnly: false, get: (o) => o.surfaceSheen?.strength ?? 0 },
  { key: 'sunGlints', composableOnly: false, get: (o) => o.surfaceSheen?.glint ?? 0 },
  { key: 'rays', composableOnly: true, get: (o) => o.lightRays?.strength ?? 0 },
  { key: 'bubbles', composableOnly: false, get: (o) => o.bubbles ?? 0 },
  { key: 'motes', composableOnly: true, get: (o) => o.motes ?? 0 },
];

type SceneSpeciesOption = { id: string; label: string; native: boolean };
const getSceneSpeciesOptions = (scene: SceneKey): SceneSpeciesOption[] => {
  const base = resolveBiome(scene);
  const seen = new Set<string>();
  const list: SceneSpeciesOption[] = [];
  for (const sp of base.fauna) {
    const id = sp.species.id;
    if (seen.has(id)) continue;
    seen.add(id);
    list.push({ id, label: SPECIES_LABELS[id] ?? id, native: true });
  }
  for (const extra of SCENE_META[scene].extraSpecies) {
    if (seen.has(extra.id)) continue;
    seen.add(extra.id);
    list.push({ id: extra.id, label: extra.label, native: false });
  }
  return list;
};

const getDefaultSpeciesIds = (scene: SceneKey): string[] =>
  getSceneSpeciesOptions(scene)
    .filter((o) => o.native)
    .map((o) => o.id);

let settings = await load();
// The page's address can set them for this tab alone, unsaved (as the store's screenshots do):
// newtab.html?scene=pond&time=night&clock=0&search=0 or ?sun=17.5
const query = new URLSearchParams(location.search);
const flag = (name: string) => (query.has(name) ? query.get(name) !== '0' : undefined);
const sunParam = query.has('sun') ? Number(query.get('sun')) : undefined;
const speedParam = query.has('speed') ? Number(query.get('speed')) : undefined;
const qualityParam = query.has('quality') ? Number(query.get('quality')) : undefined;
settings = {
  ...settings,
  ...valid({
    scene: query.get('scene'),
    time: sunParam !== undefined && Number.isFinite(sunParam) ? 'custom' : query.get('time'),
    sun: sunParam,
    speed: speedParam,
    clock: flag('clock'),
    search: flag('search'),
    quality: qualityParam !== undefined && Number.isFinite(qualityParam) ? qualityParam : undefined,
  }),
};
const pick = (): StoredScene => (settings.scene === 'random' ? STORED_SCENES[Math.floor(Math.random() * STORED_SCENES.length)] : settings.scene);
const sunNow = (now = new Date()): number => {
  if (settings.time !== 'auto') return settings.sun;
  const { sunriseHHMM, sunsetHHMM } = solarTimesAt(now);
  return solarHourAt(sunriseHHMM, sunsetHHMM, now);
};

// The water, in the page's own order (under the clock and the buttons): the settings name the reef
// by its shader, the ocean. ?quality=N holds its detail; ?flow draws the stream's current.
const pub = (s: StoredScene): Scene => (s === 'ocean' ? 'reef' : s);
let activeScene: Scene = pub(pick());
let biomeRev = 0;

const buildBiome = (scene: SceneKey, s: Settings): BiomeSpec => {
  const base = resolveBiome(scene);
  const ov = s.sceneOverrides[scene];
  if (!ov) return base;
  const meta = SCENE_META[scene];

  const pal = meta.composable && ov.palette ? PALETTE_OPTICS[ov.palette] : undefined;
  const opticsOverride: Record<string, unknown> = {
    ...(pal ?? {}),
    ...(ov.glints !== undefined ? { caustics: { glintStrength: ov.glints } } : {}),
    ...(ov.sheen !== undefined || ov.sunGlints !== undefined
      ? {
          surfaceSheen: {
            ...(ov.sheen !== undefined ? { strength: ov.sheen } : {}),
            ...(ov.sunGlints !== undefined ? { glint: ov.sunGlints } : {}),
          },
        }
      : {}),
    ...(meta.composable && ov.rays !== undefined ? { lightRays: { strength: ov.rays } } : {}),
    ...(ov.bubbles !== undefined ? { bubbles: ov.bubbles } : {}),
    ...(meta.composable && ov.motes !== undefined ? { motes: ov.motes } : {}),
    ...(meta.hasFlora && ov.floraCaustics === false ? { floraCaustics: false } : {}),
  };

  let faunaOverride: FaunaSpawnSpec[] | undefined;
  if (ov.species !== undefined) {
    const enabled = new Set(ov.species);
    faunaOverride = [
      ...base.fauna.filter((sp) => enabled.has(sp.species.id)),
      ...meta.extraSpecies.filter((ex) => enabled.has(ex.id)).map((ex) => ex.spawn),
    ];
  }

  return base.extend({
    id: `${base.id}-custom-${++biomeRev}`,
    ...(faunaOverride !== undefined ? { fauna: faunaOverride } : {}),
    ...(Object.keys(opticsOverride).length > 0 ? { optics: opticsOverride } : {}),
  });
};

let sun = sunNow();
const water = createPond({
  biome: buildBiome(activeScene, settings),
  sun,
  speed: settings.speed,
  fish: settings.fauna,
  zIndex: 'auto',
  quality: settings.quality === 'auto' ? undefined : settings.quality,
  flow: query.has('flow'),
});

// The button beside the gear lays the water out afresh (and in Random mode, switches to a different
// random scene with a fresh layout too). Without WebGL there's nothing to reroll.
const reroll = $<HTMLButtonElement>('[data-reroll]');
if (water) {
  reroll.hidden = false;
  reroll.addEventListener('click', () => {
    if (settings.scene === 'random') {
      const others = STORED_SCENES.filter((s) => pub(s) !== activeScene);
      const next = others[Math.floor(Math.random() * others.length)] ?? pick();
      activeScene = pub(next);
      water.setBiome(buildBiome(activeScene, settings));
      if (dialog.open) fillSceneSection();
    } else {
      water.reroll();
    }
  });
}

// The clock, and the continuous solar lighting when it's set by the clock: checked every second,
// gliding smoothly through sunrise, midday, golden hour, sunset, twilight, and night.
const clock = $('[data-clock]');
const autoSolar = $('[data-auto-solar]');
const sunLabel = $('[data-sun-label]');
const speedLabel = $('[data-speed-label]');
const perfStatus = $('[data-perf-status]');
const dialog = $<HTMLDialogElement>('[data-settings]');

const updateSunLabel = (h: number) => {
  sunLabel.textContent = `${formatSolarHour(h)} · ${solarPhaseLabel(h)}`;
};
const updateSpeedLabel = (s: number) => {
  speedLabel.textContent = `${s.toFixed(2).replace(/0$/, '')}×`;
};
const updatePerfStatus = () => {
  if (!water) {
    perfStatus.textContent = 'WebGL unavailable';
    return;
  }
  const st = water.getStats();
  const mode = st.qualityPinned === null ? `Auto (${st.qualityLabel})` : st.qualityLabel;
  perfStatus.textContent = `${st.fps} fps · ${mode}`;
};

const tick = () => {
  if (document.hidden) return;
  const now = new Date();
  $('[data-clock-time]').textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  $('[data-clock-date]').textContent = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  const times = solarTimesAt(now);
  autoSolar.textContent = `Sunrise ${formatSolarHour(times.sunrise)} · Sunset ${formatSolarHour(times.sunset)}`;
  const nextSun = settings.time === 'auto' ? solarHourAt(times.sunriseHHMM, times.sunsetHHMM, now) : settings.sun;
  if (Math.abs(nextSun - sun) > 0.005) water?.setSun((sun = nextSun));
  updateSunLabel(settings.time === 'custom' ? settings.sun : nextSun);
  if (dialog.open && advancedSection.open) updatePerfStatus();
};

// Collapsible Advanced section: refresh live FPS readout when expanded.
const advancedSection = $<HTMLDetailsElement>('[data-advanced]');
advancedSection.addEventListener('toggle', () => {
  if (advancedSection.open) updatePerfStatus();
});

tick();
setInterval(tick, 1000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) tick();
});

// Search with the browser's own search engine (chrome.search, in the extension), or Google when the
// page runs on its own.
const search = $<HTMLFormElement>('[data-search]');
search.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = (search.elements.namedItem('q') as HTMLInputElement).value.trim();
  if (!text) return;
  if (typeof chrome !== 'undefined' && chrome.search?.query) void chrome.search.query({ text, disposition: 'CURRENT_TAB' });
  else location.href = `https://www.google.com/search?q=${encodeURIComponent(text)}`;
});

// What shows, after the settings change (or on opening).
const sunRow = $('[data-sun-row]');
const show = () => {
  clock.hidden = !settings.clock;
  search.hidden = !settings.search;
  autoSolar.hidden = settings.time !== 'auto';
  sunRow.hidden = settings.time !== 'custom';
};
show();

// The settings dialog: each change applies (and is saved) as it's made.
const form = $<HTMLFormElement>('[data-form]');
const sceneHeader = $('[data-scene-heading]');
const speciesPills = $('[data-species-pills]');
const paletteSection = $('[data-palette-section]');
const floraCausticsRow = $('[data-flora-caustics-row]');
const resetSceneBtn = $<HTMLButtonElement>('[data-reset-scene]');

let opticsTimer = 0;
const applyBiomeDebounced = (delay = 100) => {
  window.clearTimeout(opticsTimer);
  opticsTimer = window.setTimeout(() => {
    water?.setBiome(buildBiome(activeScene, settings));
  }, delay);
};

const updateSceneOverride = (patch: Partial<SceneOverrides>) => {
  const prev = settings.sceneOverrides[activeScene] ?? {};
  const next: SceneOverrides = { ...prev, ...patch };
  // Prune keys set back to undefined or default palette.
  if (next.palette === 'default') delete next.palette;
  if (next.floraCaustics === true) delete next.floraCaustics;
  const cleanedOverrides = { ...settings.sceneOverrides };
  if (Object.keys(next).length > 0) cleanedOverrides[activeScene] = next;
  else delete cleanedOverrides[activeScene];
  settings = { ...settings, sceneOverrides: cleanedOverrides };
  save(settings);
};

const renderSpeciesPills = () => {
  const options = getSceneSpeciesOptions(activeScene);
  const ov = settings.sceneOverrides[activeScene];
  const enabledIds = new Set(ov?.species ?? getDefaultSpeciesIds(activeScene));
  speciesPills.innerHTML = '';
  for (const opt of options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toggle-pill';
    btn.textContent = opt.label;
    const isOn = enabledIds.has(opt.id);
    btn.classList.toggle('active', isOn);
    btn.setAttribute('aria-pressed', String(isOn));
    if (!opt.native) btn.title = 'Optional species for this habitat';
    btn.addEventListener('click', () => {
      const nextSet = new Set(enabledIds);
      if (nextSet.has(opt.id)) nextSet.delete(opt.id);
      else nextSet.add(opt.id);
      const defaults = getDefaultSpeciesIds(activeScene);
      const matchesDefault = nextSet.size === defaults.length && defaults.every((id) => nextSet.has(id));
      const prev = { ...(settings.sceneOverrides[activeScene] ?? {}) };
      if (matchesDefault) delete prev.species;
      else prev.species = Array.from(nextSet);
      const cleaned = { ...settings.sceneOverrides };
      if (Object.keys(prev).length > 0) cleaned[activeScene] = prev;
      else delete cleaned[activeScene];
      settings = { ...settings, sceneOverrides: cleaned };
      save(settings);
      renderSpeciesPills();
      applyBiomeDebounced(40);
    });
    speciesPills.appendChild(btn);
  }
};

const syncOpticsSliders = () => {
  const meta = SCENE_META[activeScene];
  const baseOptics = resolveBiome(activeScene).optics;
  const ov = settings.sceneOverrides[activeScene];
  for (const sl of OPTICS_SLIDERS) {
    const row = document.querySelector<HTMLElement>(`[data-slider-row="${sl.key}"]`);
    if (row) row.hidden = sl.composableOnly && !meta.composable;
    const input = form.elements.namedItem(sl.key) as HTMLInputElement | null;
    const label = document.querySelector<HTMLElement>(`[data-val="${sl.key}"]`);
    const override = ov?.[sl.key];
    const effective = override ?? sl.get(baseOptics);
    if (input) input.value = String(effective);
    if (label) {
      label.textContent = override === undefined ? `${effective.toFixed(2)} (auto)` : effective.toFixed(2);
    }
  }
};

const fillSceneSection = () => {
  const meta = SCENE_META[activeScene];
  const ov = settings.sceneOverrides[activeScene];
  sceneHeader.textContent = `This Scene · ${meta.label}`;
  resetSceneBtn.textContent = `Reset ${meta.label}`;
  paletteSection.hidden = !meta.composable;
  floraCausticsRow.hidden = !meta.hasFlora;

  const paletteField = form.elements.namedItem('palette');
  if (paletteField instanceof RadioNodeList) paletteField.value = ov?.palette ?? 'default';
  const floraField = form.elements.namedItem('floraCaustics');
  if (floraField instanceof HTMLInputElement) floraField.checked = ov?.floraCaustics ?? true;

  renderSpeciesPills();
  syncOpticsSliders();
};

const fill = () => {
  for (const name of ['scene', 'time', 'sun', 'speed', 'clock', 'search', 'quality', 'fauna'] as const) {
    const field = form.elements.namedItem(name);
    const value = settings[name];
    if (field instanceof RadioNodeList) field.value = String(value);
    else if (field instanceof HTMLInputElement) {
      if (field.type === 'checkbox') field.checked = Boolean(value);
      else field.value = String(value);
    }
  }
  updateSunLabel(settings.sun);
  updateSpeedLabel(settings.speed);
  fillSceneSection();
  updatePerfStatus();
};

form.addEventListener('input', (e) => {
  const target = e.target as HTMLInputElement | null;
  const data = new FormData(form);
  const was = settings;
  const sunVal = Number(data.get('sun'));
  const speedVal = Number(data.get('speed'));
  const rawQuality = data.get('quality');
  const nextQuality: QualitySetting = rawQuality === 'auto' ? 'auto' : (Number(rawQuality) as QualitySetting);

  settings = {
    ...settings,
    scene: data.get('scene') as Settings['scene'],
    time: data.get('time') as Settings['time'],
    sun: Number.isFinite(sunVal) ? sunVal : was.sun,
    speed: Number.isFinite(speedVal) ? speedVal : was.speed,
    clock: data.has('clock'),
    search: data.has('search'),
    quality: nextQuality,
    fauna: data.has('fauna'),
  };

  // Per-scene controls: only update the active scene's overrides when those specific inputs change.
  const sceneChanged = settings.scene !== was.scene && settings.scene !== 'random';
  if (sceneChanged) {
    save(settings);
    activeScene = pub(settings.scene as StoredScene);
    water?.setBiome(buildBiome(activeScene, settings));
    fillSceneSection();
  } else if (target) {
    if (target.name === 'palette') {
      updateSceneOverride({ palette: target.value as PaletteKey });
      applyBiomeDebounced(0);
    } else if (target.name === 'floraCaustics') {
      updateSceneOverride({ floraCaustics: target.checked });
      applyBiomeDebounced(0);
    } else if (OPTICS_SLIDERS.some((s) => s.key === target.name)) {
      const v = Number(target.value);
      if (Number.isFinite(v)) {
        updateSceneOverride({ [target.name]: v } as Partial<SceneOverrides>);
        applyBiomeDebounced(110);
      }
    } else {
      save(settings);
    }
  } else {
    save(settings);
  }

  if (settings.speed !== was.speed) {
    water?.setSpeed(settings.speed);
    updateSpeedLabel(settings.speed);
  }
  if (settings.quality !== was.quality) {
    water?.setQuality(settings.quality === 'auto' ? null : settings.quality);
    updatePerfStatus();
  }
  if (settings.fauna !== was.fauna) {
    water?.setFaunaVisible(settings.fauna);
  }

  syncOpticsSliders();
  tick();
  show();
});

resetSceneBtn.addEventListener('click', () => {
  const nextOverrides = { ...settings.sceneOverrides };
  delete nextOverrides[activeScene];
  settings = { ...settings, sceneOverrides: nextOverrides };
  save(settings);
  water?.setBiome(buildBiome(activeScene, settings));
  fillSceneSection();
});

$('[data-open-settings]').addEventListener('click', () => {
  fill();
  dialog.showModal();
});
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) dialog.close(); // a click on the backdrop
});
