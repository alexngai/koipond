// The settings: kept in Chrome's synced storage, so they follow you between computers, or in the
// browser's local storage when the page runs on its own (npm run dev).

// Stored scene keys (extension settings historically store 'ocean' for the reef scene).
export const STORED_SCENES = ['ocean', 'kelp-forest', 'pelagic', 'pond', 'stream', 'river', 'beach'] as const;
export type StoredScene = (typeof STORED_SCENES)[number];

// Canonical scene IDs used for per-scene overrides.
export const SCENE_KEYS = ['reef', 'kelp-forest', 'pelagic', 'pond', 'stream', 'river', 'beach'] as const;
export type SceneKey = (typeof SCENE_KEYS)[number];

export const PALETTE_KEYS = ['default', 'emerald', 'tropical', 'pelagic', 'jade', 'lagoon'] as const;
export type PaletteKey = (typeof PALETTE_KEYS)[number];

export type TimeMode = 'auto' | 'custom';
export type QualitySetting = 'auto' | 0 | 1 | 2 | 3 | 4;

export type SceneOverrides = {
  palette?: PaletteKey;
  glints?: number;
  sheen?: number;
  sunGlints?: number;
  rays?: number;
  bubbles?: number;
  motes?: number;
  floraCaustics?: boolean;
  /** Enabled species IDs for this scene (omitted = biome's curated defaults). */
  species?: string[];
};

export type Settings = {
  scene: StoredScene | 'random'; // random: a new one for each tab
  time: TimeMode; // auto: continuous solar curve derived from local timezone + date; custom: fixed solar hour slider
  sun: number; // 0..24 solar hour when time === 'custom' (0 midnight, 6 sunrise, 12 midday, 18 sunset)
  speed: number; // 0.5..1.5 simulation speed multiplier
  clock: boolean;
  search: boolean;
  // Global advanced settings
  quality: QualitySetting; // 'auto' (adaptive FPS degradation) or pinned tier 0..4
  fauna: boolean; // master wildlife toggle across all scenes
  // Per-scene overrides (only non-default entries are stored)
  sceneOverrides: Partial<Record<SceneKey, SceneOverrides>>;
};

export const DEFAULTS: Settings = {
  scene: 'random',
  time: 'auto',
  sun: 12,
  speed: 1,
  clock: true,
  search: true,
  quality: 'auto',
  fauna: true,
  sceneOverrides: {},
};

// What each may be, so whatever an older version (or a hand) left in storage can't break the page.
const isSun = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 24;
const isSpeed = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0.5 && v <= 1.5;
const isQuality = (v: unknown) => v === 'auto' || (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 4);
const isUnit = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

const sanitizeSceneOverrides = (raw: unknown): Partial<Record<SceneKey, SceneOverrides>> => {
  if (!raw || typeof raw !== 'object') return {};
  const out: Partial<Record<SceneKey, SceneOverrides>> = {};
  for (const [sceneKey, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!SCENE_KEYS.includes(sceneKey as SceneKey) || !entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const clean: SceneOverrides = {};
    if (PALETTE_KEYS.includes(e.palette as PaletteKey) && e.palette !== 'default') clean.palette = e.palette as PaletteKey;
    if (isUnit(e.glints)) clean.glints = e.glints as number;
    if (isUnit(e.sheen)) clean.sheen = e.sheen as number;
    if (isUnit(e.sunGlints)) clean.sunGlints = e.sunGlints as number;
    if (isUnit(e.rays)) clean.rays = e.rays as number;
    if (isUnit(e.bubbles)) clean.bubbles = e.bubbles as number;
    if (isUnit(e.motes)) clean.motes = e.motes as number;
    if (typeof e.floraCaustics === 'boolean') clean.floraCaustics = e.floraCaustics;
    if (Array.isArray(e.species) && e.species.every((s) => typeof s === 'string')) {
      clean.species = Array.from(new Set(e.species));
    }
    if (Object.keys(clean).length > 0) out[sceneKey as SceneKey] = clean;
  }
  return out;
};

const VALID: { [K in keyof Settings]: (v: unknown) => boolean } = {
  scene: (v) => v === 'random' || STORED_SCENES.includes(v as StoredScene),
  time: (v) => v === 'auto' || v === 'custom',
  sun: isSun,
  speed: isSpeed,
  clock: (v) => typeof v === 'boolean',
  search: (v) => typeof v === 'boolean',
  quality: isQuality,
  fauna: (v) => typeof v === 'boolean',
  sceneOverrides: (v) => !!v && typeof v === 'object',
};

// Just the fields of `o` that are valid settings (migrating legacy 'day'/'night' to custom sun 12/0).
export const valid = (o: unknown): Partial<Settings> => {
  if (!o || typeof o !== 'object') return {};
  const raw = { ...(o as Record<string, unknown>) };
  if (raw.time === 'day') {
    raw.time = 'custom';
    if (!isSun(raw.sun)) raw.sun = 12;
  } else if (raw.time === 'night') {
    raw.time = 'custom';
    if (!isSun(raw.sun)) raw.sun = 0;
  }
  if ('sceneOverrides' in raw) {
    raw.sceneOverrides = sanitizeSceneOverrides(raw.sceneOverrides);
  }
  return Object.fromEntries(Object.entries(raw).filter(([k, v]) => k in VALID && VALID[k as keyof Settings](v)));
};

const KEY = 'settings';
const sync = typeof chrome !== 'undefined' ? chrome.storage?.sync : undefined;

export async function load(): Promise<Settings> {
  try {
    const saved: unknown = sync ? (await sync.get(KEY))[KEY] : JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return { ...DEFAULTS, ...valid(saved) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function save(settings: Settings) {
  try {
    if (sync) void sync.set({ [KEY]: settings });
    else localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {}
}
