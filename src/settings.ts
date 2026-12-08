// The settings: kept in Chrome's synced storage, so they follow you between computers, or in the
// browser's local storage when the page runs on its own (npm run dev).

// Stored scene keys (extension settings historically store 'ocean' for the reef scene).
export const STORED_SCENES = ['ocean', 'kelp-forest', 'pelagic', 'pond', 'stream', 'river', 'beach'] as const;
export type StoredScene = (typeof STORED_SCENES)[number];

export type TimeMode = 'auto' | 'custom';

export type Settings = {
  scene: StoredScene | 'random'; // random: a new one for each tab
  time: TimeMode; // auto: continuous solar curve derived from local timezone + date; custom: fixed solar hour slider
  sun: number; // 0..24 solar hour when time === 'custom' (0 midnight, 6 sunrise, 12 midday, 18 sunset)
  speed: number; // 0.5..2.0 simulation speed multiplier
  clock: boolean;
  search: boolean;
};

export const DEFAULTS: Settings = {
  scene: 'random',
  time: 'auto',
  sun: 12,
  speed: 1,
  clock: true,
  search: true,
};

// What each may be, so whatever an older version (or a hand) left in storage can't break the page.
const isSun = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 24;
const isSpeed = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0.5 && v <= 1.5;
const VALID: { [K in keyof Settings]: (v: unknown) => boolean } = {
  scene: (v) => v === 'random' || STORED_SCENES.includes(v as StoredScene),
  time: (v) => v === 'auto' || v === 'custom',
  sun: isSun,
  speed: isSpeed,
  clock: (v) => typeof v === 'boolean',
  search: (v) => typeof v === 'boolean',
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
