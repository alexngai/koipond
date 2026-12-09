// The new tab page: the water and its fish, a clock and a search box over them, and a settings
// dialog behind the gear, and a button beside it that rerolls the random layout.
import './style.css';
import { createPond, formatSolarHour, solarHourAt, solarPhaseLabel, solarTimesAt } from './index';
import { load, save, valid, STORED_SCENES, type Settings, type StoredScene } from './settings';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

let settings = await load();
// The page's address can set them for this tab alone, unsaved (as the store's screenshots do):
// newtab.html?scene=pond&time=night&clock=0&search=0 or ?sun=17.5
const query = new URLSearchParams(location.search);
const flag = (name: string) => (query.has(name) ? query.get(name) !== '0' : undefined);
const sunParam = query.has('sun') ? Number(query.get('sun')) : undefined;
const speedParam = query.has('speed') ? Number(query.get('speed')) : undefined;
settings = {
  ...settings,
  ...valid({
    scene: query.get('scene'),
    time: sunParam !== undefined && Number.isFinite(sunParam) ? 'custom' : query.get('time'),
    sun: sunParam,
    speed: speedParam,
    clock: flag('clock'),
    search: flag('search'),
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
const pub = (s: StoredScene) => (s === 'ocean' ? 'reef' : s);
let sun = sunNow();
const water = createPond({
  scene: pub(pick()),
  sun,
  speed: settings.speed,
  zIndex: 'auto',
  quality: query.has('quality') ? Number(query.get('quality')) : undefined,
  flow: query.has('flow'),
});

// The button beside the gear lays the water out afresh (and in Random mode, switches to a different
// random scene with a fresh layout too). Without WebGL there's nothing to reroll.
const reroll = $<HTMLButtonElement>('[data-reroll]');
if (water) {
  reroll.hidden = false;
  reroll.addEventListener('click', () => {
    if (settings.scene === 'random') {
      const others = STORED_SCENES.filter((s) => pub(s) !== water.scene);
      const next = others[Math.floor(Math.random() * others.length)] ?? pick();
      water.setScene(pub(next));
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
const updateSunLabel = (h: number) => {
  sunLabel.textContent = `${formatSolarHour(h)} · ${solarPhaseLabel(h)}`;
};
const updateSpeedLabel = (s: number) => {
  speedLabel.textContent = `${s.toFixed(2).replace(/0$/, '')}×`;
};
const tick = () => {
  const now = new Date();
  $('[data-clock-time]').textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  $('[data-clock-date]').textContent = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  const times = solarTimesAt(now);
  autoSolar.textContent = `Sunrise ${formatSolarHour(times.sunrise)} · Sunset ${formatSolarHour(times.sunset)}`;
  const nextSun = settings.time === 'auto' ? solarHourAt(times.sunriseHHMM, times.sunsetHHMM, now) : settings.sun;
  if (Math.abs(nextSun - sun) > 0.005) water?.setSun((sun = nextSun));
  updateSunLabel(settings.time === 'custom' ? settings.sun : nextSun);
};
tick();
setInterval(tick, 1000);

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
const dialog = $<HTMLDialogElement>('[data-settings]');
const form = $<HTMLFormElement>('[data-form]');
const fill = () => {
  for (const [name, value] of Object.entries(settings)) {
    const field = form.elements.namedItem(name);
    if (field instanceof RadioNodeList) field.value = String(value);
    else if (field instanceof HTMLInputElement) {
      if (field.type === 'checkbox') field.checked = Boolean(value);
      else field.value = String(value);
    }
  }
  updateSunLabel(settings.sun);
  updateSpeedLabel(settings.speed);
};
form.addEventListener('input', () => {
  const data = new FormData(form);
  const was = settings;
  const sunVal = Number(data.get('sun'));
  const speedVal = Number(data.get('speed'));
  settings = {
    scene: data.get('scene') as Settings['scene'],
    time: data.get('time') as Settings['time'],
    sun: Number.isFinite(sunVal) ? sunVal : was.sun,
    speed: Number.isFinite(speedVal) ? speedVal : was.speed,
    clock: data.has('clock'),
    search: data.has('search'),
  };
  save(settings);
  // Random keeps the scene that's showing, for now: the next tab picks a new one.
  if (settings.scene !== was.scene && settings.scene !== 'random') water?.setScene(pub(settings.scene));
  if (settings.speed !== was.speed) {
    water?.setSpeed(settings.speed);
    updateSpeedLabel(settings.speed);
  }
  tick();
  show();
});
$('[data-open-settings]').addEventListener('click', () => {
  fill();
  dialog.showModal();
});
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) dialog.close(); // a click on the backdrop
});
