// How much the water and fish spend on their looks: stepped down to keep frames coming smoothly
// where the screen is big or the machine slow, and back up when there's room again. It watches
// the frames itself, and remembers where it settled for this screen; runtime.ts and fauna/engine.ts
// read `quality.now` and listen for changes. Started by createPond() (index.ts), which can pin a
// level instead (0, Ultra, to 4, Power Saver), and can also re-pin live via `quality.setPin()`.

export type ShadowMode = 'full' | 'single' | 'fast' | 'off';

export type QualitySpec = {
  readonly label: string;
  readonly surface: number;
  readonly fish: number;
  readonly floor: number;
  readonly glints: boolean;
  readonly floraGlints: boolean;
  readonly faunaFps: number;
  readonly waterFps: number;
  readonly shadows: ShadowMode;
  readonly shadowScale: number;
  readonly refract: boolean;
  readonly surfaceFx: boolean;
};

export const LEVELS: readonly QualitySpec[] = [
  {
    label: 'Ultra',
    surface: 1.5,
    fish: 2,
    floor: 1,
    glints: true,
    floraGlints: true,
    faunaFps: 60,
    waterFps: 30,
    shadows: 'full',
    shadowScale: 0.5,
    refract: true,
    surfaceFx: true,
  },
  {
    label: 'High',
    surface: 1.25,
    fish: 1.5,
    floor: 1,
    glints: true,
    floraGlints: true,
    faunaFps: 60,
    waterFps: 30,
    shadows: 'single',
    shadowScale: 0.45,
    refract: true,
    surfaceFx: true,
  },
  {
    label: 'Balanced',
    surface: 1,
    fish: 1.25,
    floor: 0.75,
    glints: true,
    floraGlints: true,
    faunaFps: 30,
    waterFps: 30,
    shadows: 'single',
    shadowScale: 0.35,
    refract: true,
    surfaceFx: true,
  },
  {
    label: 'Low',
    surface: 0.85,
    fish: 1,
    floor: 0.65,
    glints: false,
    floraGlints: false,
    faunaFps: 30,
    waterFps: 24,
    shadows: 'fast',
    shadowScale: 0.3,
    refract: false,
    surfaceFx: true,
  },
  {
    label: 'Power Saver',
    surface: 0.65,
    fish: 0.75,
    floor: 0.5,
    glints: false,
    floraGlints: false,
    faunaFps: 24,
    waterFps: 20,
    shadows: 'off',
    shadowScale: 0.25,
    refract: false,
    surfaceFx: false,
  },
];

const WINDOW = 1500; // ms of frames judged at a time
const SLOW = 19.5; // ms a frame on average: too slow (under ~51 fps)
const ROOMY = 17.2; // ... with room to spare (~58+ fps)

const clamp = (n: number) => Math.min(LEVELS.length - 1, Math.max(0, Math.round(n) || 0));
let key = ''; // where it remembers its level, for this screen
let level = 0;
let pinned: number | null = null;
let currentFps = 60;
let listeners: (() => void)[] = [];
let quiet = 0; // judging nothing till then: starting up, a new scene, a resize, a tab switch
let watchSignal: AbortSignal | null = null;
let watching = false;

const loadSavedLevel = () => {
  try {
    return clamp(Number(localStorage.getItem(key)));
  } catch {
    return 0;
  }
};

const notify = () => {
  for (const f of listeners) f();
};

const set = (to: number, persist = true) => {
  const next = clamp(to);
  if (next === level) return;
  level = next;
  quiet = Math.max(quiet, performance.now() + 500); // a moment for the new level to settle in
  if (persist) {
    try {
      localStorage.setItem(key, String(level));
    } catch {}
  }
  notify();
};

export const quality = {
  get now(): QualitySpec {
    return LEVELS[level];
  },
  get level(): number {
    return level;
  },
  get pinned(): number | null {
    return pinned;
  },
  get fps(): number {
    return Math.round(currentFps);
  },
  onChange(f: () => void) {
    listeners.push(f);
  },
  // A moment of heavier frames ahead that says nothing about the machine (a crossfade, a reroll).
  settle(ms = 2000) {
    quiet = Math.max(quiet, performance.now() + ms);
  },
  // Pin to a fixed tier (0..4) or pass null to re-enable adaptive auto-degradation live.
  setPin(nextPin: number | null) {
    pinned = nextPin === null ? null : clamp(nextPin);
    if (pinned !== null) {
      set(pinned, false);
    } else {
      set(loadSavedLevel(), false);
      quiet = Math.max(quiet, performance.now() + 1500);
      if (watchSignal && !watchSignal.aborted && !watching && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        watch(watchSignal);
      }
    }
  },
  // From where it last settled on this screen (or `pin`, held), watching till `signal` aborts.
  start(pin: number | null, signal: AbortSignal) {
    key = `koipond-quality:${screen.width}x${screen.height}@${window.devicePixelRatio}`;
    pinned = pin === null ? null : clamp(pin);
    level = pinned ?? loadSavedLevel();
    currentFps = 60;
    listeners = [];
    watchSignal = signal;
    watching = false;
    quiet = performance.now() + 3000;
    const onVis = () => {
      if (!document.hidden) quiet = Math.max(quiet, performance.now() + 1500);
    };
    document.addEventListener('visibilitychange', onVis, { signal });
    signal.addEventListener('abort', () => {
      listeners = [];
      watchSignal = null;
      watching = false;
    });
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) watch(signal);
  },
};

function watch(signal: AbortSignal) {
  if (watching) return;
  watching = true;
  let prev = performance.now();
  let [sum, n, start] = [0, 0, prev];
  let calm = 0; // windows in a row with room to spare
  let before = 0; // the average frame before the last step down, to see that it helped
  let stalledSteps = 0; // consecutive step-downs that didn't reduce frame time
  let up = 0; // when it last stepped up
  let hold = 60_000; // ms after a level proves too slow before trying it again: doubling each time
  let until = 0; // no stepping up till then
  let alone = 0; // no stepping at all till then

  const judge = (mean: number, now: number) => {
    if (pinned !== null) {
      before = 0;
      stalledSteps = 0;
      return;
    }
    if (before) {
      // Check if stepping down actually improved frame time. Allow 2 consecutive non-helping steps
      // before assuming an external refresh cap (e.g. 30 Hz battery saver), because CPU-bound scenes
      // may only speed up once a lower tier reduces fauna FPS or shadow blur.
      const helped = mean < before * 0.94;
      before = 0;
      if (!helped) {
        stalledSteps++;
        if (stalledSteps >= 2) {
          stalledSteps = 0;
          set(level - 2);
          alone = now + 5 * 60_000;
          return;
        }
      } else {
        stalledSteps = 0;
      }
    }
    if (now < alone) return;
    if (mean > SLOW && level < LEVELS.length - 1) {
      if (now - up < 2 * WINDOW) hold = Math.min(hold * 2, 30 * 60_000); // straight back down: wait longer next time
      until = now + hold;
      before = mean;
      calm = 0;
      set(level + 1);
      return;
    }
    stalledSteps = 0;
    calm = mean < ROOMY ? calm + 1 : 0;
    if (calm >= 8 && level > 0 && now > until) {
      calm = 0;
      up = now;
      set(level - 1);
    }
  };

  const tick = (now: number) => {
    if (signal.aborted) {
      watching = false;
      return;
    }
    const gap = now - prev;
    prev = now;
    if (document.hidden) {
      [sum, n, start] = [0, 0, now];
    } else {
      if (gap > 1 && gap < 250) {
        const instFps = 1000 / gap;
        currentFps = currentFps * 0.85 + instFps * 0.15;
      }
      if (now < quiet) {
        [sum, n, start] = [0, 0, now];
      } else if (gap < 120) {
        // (a longer one is the tab coming back, or a stall worth nothing to judge by)
        sum += gap;
        n++;
      }
      if (now - start >= WINDOW && n > 10) {
        judge(sum / n, now);
        [sum, n, start] = [0, 0, now];
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
