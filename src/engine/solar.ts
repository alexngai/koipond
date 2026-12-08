// Continuous 24-hour solar lighting model: maps any local solar hour (0..24) to daylight intensity,
// golden-hour warmth, twilight indigo, 3D sun/moon direction, color-temperature tint, and 2D shadow
// projection vector. At 12:00 (midday) and 0:00 (midnight) it matches the classic 'day' / 'night'
// palettes cleanly, while sweeping smoothly through dawn, sunrise, morning, midday, golden hour,
// sunset, twilight, and night in between.

export interface SolarState {
  /** Normalized local solar hour in [0, 24). */
  readonly hour: number;
  /** Solar elevation in [-1, 1] (-1 midnight, 0 horizon sunrise/sunset, +1 midday). */
  readonly elevation: number;
  /** Smooth daylight factor in [0, 1] (0 deep night, 1 full daylight). */
  readonly daylight: number;
  /** Golden-hour / sunrise / sunset warmth in [0, 1]. */
  readonly warmth: number;
  /** Blue-hour civil twilight factor in [0, 1]. */
  readonly twilight: number;
  /** Unit 3D light direction in GLSL space (+x right, +y up, +z zenith). */
  readonly sunDir: readonly [number, number, number];
  /** RGB color-temperature multiplier ([1, 1, 1] at midday and midnight; warm amber/peach at sunrise/sunset). */
  readonly tint: readonly [number, number, number];
  /** Warm/cool caustic & specular highlight tint. */
  readonly causticTint: readonly [number, number, number];
  /** Relative 2D shadow cast vector in Stage space (+x right, +y down; length ~1 at midday, longer at low sun). */
  readonly shadowVec: readonly [number, number];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Compute continuous physical-ish lighting state for any hour in [0, 24). */
export function computeSolar(hour: number): SolarState {
  const h = ((hour % 24) + 24) % 24;
  const elevation = Math.sin(((h - 6) / 24) * Math.PI * 2);
  const daylight = smoothstep(-0.2, 0.34, elevation);
  const warmth = smoothstep(-0.22, 0.04, elevation) * smoothstep(0.48, 0.08, elevation);
  const twilight = smoothstep(-0.36, -0.1, elevation) * smoothstep(0.06, -0.08, elevation);

  // Sunrise (h < 12) has a slightly rosier peach-gold warmth; sunset (h >= 12) leans richer amber-coral.
  const isEvening = smoothstep(10.5, 13.5, h);
  const warmR = mix(1.2, 1.28, isEvening);
  const warmG = mix(0.89, 0.82, isEvening);
  const warmB = mix(0.69, 0.56, isEvening);

  // Neutral [1, 1, 1] at midday & deep night so calibrated biome palettes remain untouched there.
  let tr = mix(1, warmR, warmth);
  let tg = mix(1, warmG, warmth);
  let tb = mix(1, warmB, warmth);
  const twAmt = twilight * 0.5;
  tr = mix(tr, 0.72, twAmt);
  tg = mix(tg, 0.78, twAmt);
  tb = mix(tb, 1.18, twAmt);

  // Caustic & surface specular tint shifts warm gold at sunrise/sunset, neutral at noon, silver-blue at night.
  const cr = mix(1, mix(1.24, 1.32, isEvening), warmth);
  const cg = mix(1, mix(0.86, 0.78, isEvening), warmth);
  const cb = mix(1, mix(0.58, 0.44, isEvening), warmth);

  // Sun sweeps east (+x at 6:00) -> overhead (0 at 12:00) -> west (-x at 18:00), blending smoothly
  // to the classic moonlit top-left angle [-0.5, 0.5, 0.8] at night.
  const az = ((h - 12) / 12) * Math.PI;
  const daySunX = -Math.sin(az) * 0.86;
  const daySunY = 0.38;
  const daySunZ = 0.26 + 0.72 * Math.max(0, elevation);
  const dayLen = Math.hypot(daySunX, daySunY, daySunZ) || 1;
  const moonLen = Math.hypot(-0.5, 0.5, 0.8);
  const sunBlend = smoothstep(-0.18, 0.08, elevation);
  const sx = mix(-0.5 / moonLen, daySunX / dayLen, sunBlend);
  const sy = mix(0.5 / moonLen, daySunY / dayLen, sunBlend);
  const sz = mix(0.8 / moonLen, daySunZ / dayLen, sunBlend);
  const sLen = Math.hypot(sx, sy, sz) || 1;
  const sunDir: readonly [number, number, number] = [sx / sLen, sy / sLen, sz / sLen];

  // Stage-space shadow vector (casts away from sun: -sx right, +sy down; lengthens at low sun).
  const stretch = clamp(0.78 / Math.max(sunDir[2], 0.36), 0.75, 1.85);
  const shadowVec: readonly [number, number] = [-sunDir[0] * stretch, sunDir[1] * stretch];

  return {
    hour: h,
    elevation,
    daylight,
    warmth,
    twilight,
    sunDir,
    tint: [tr, tg, tb],
    causticTint: [cr, cg, cb],
    shadowVec,
  };
}

/**
 * Map a local wall-clock time onto continuous solar hour [0, 24) using configurable sunrise (`dayFrom`)
 * and sunset (`nightFrom`) times (`HH:MM`):
 * - `dayFrom` maps to 6.0 (sunrise)
 * - midpoint of day maps to 12.0 (midday)
 * - `nightFrom` maps to 18.0 (sunset)
 * - midpoint of night maps to 0.0 (midnight)
 */
export function solarHourAt(dayFrom: string, nightFrom: string, now = new Date()): number {
  const toMin = (hhmm: string) => {
    const [hh, mm] = hhmm.split(':').map(Number);
    return hh * 60 + mm;
  };
  const t = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const day = toMin(dayFrom);
  const night = toMin(nightFrom);
  const dayDur = ((night - day) % 1440 + 1440) % 1440 || 720;
  const nightDur = 1440 - dayDur || 720;
  const sinceDay = ((t - day) % 1440 + 1440) % 1440;
  if (sinceDay < dayDur) {
    return 6 + (sinceDay / dayDur) * 12;
  }
  const sinceNight = sinceDay - dayDur;
  return (18 + (sinceNight / nightDur) * 12) % 24;
}

/** Human-readable solar phase name for UI badges and sliders. */
export function solarPhaseLabel(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 5 && h < 6.75) return 'Sunrise';
  if (h >= 6.75 && h < 10) return 'Morning';
  if (h >= 10 && h < 15.5) return 'Midday';
  if (h >= 15.5 && h < 17.5) return 'Golden Hour';
  if (h >= 17.5 && h < 19) return 'Sunset';
  if ((h >= 19 && h < 20.5) || (h >= 4 && h < 5)) return 'Twilight';
  return 'Night';
}

/** Format a solar hour [0, 24) as a concise 12-hour clock string (e.g. "6:15 AM"). */
export function formatSolarHour(hour: number): string {
  const totalMin = Math.round((((hour % 24) + 24) % 24) * 60) % 1440;
  const h24 = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export interface SolarTimes {
  /** Local sunrise in fractional hours [0, 24). */
  readonly sunrise: number;
  /** Local sunset in fractional hours [0, 24). */
  readonly sunset: number;
  /** Local sunrise formatted as 'HH:MM' (24-hour). */
  readonly sunriseHHMM: string;
  /** Local sunset formatted as 'HH:MM' (24-hour). */
  readonly sunsetHHMM: string;
  /** Latitude in degrees used for the calculation. */
  readonly lat: number;
  /** Longitude in degrees used for the calculation. */
  readonly lon: number;
  /** IANA timezone identifier resolved or passed in. */
  readonly timeZone: string;
}

export interface SolarLocationOptions {
  lat?: number;
  lon?: number;
  timeZone?: string;
  /** Offset in minutes matching Date.prototype.getTimezoneOffset() (UTC - local, e.g. PST = +480). */
  tzOffsetMin?: number;
}

// Compact representative [lat, lon] table for common IANA timezones so sunrise/sunset can be
// derived offline with zero browser permissions.
const TZ_COORDS: Record<string, readonly [number, number]> = {
  // Americas
  'America/Los_Angeles': [34.05, -118.24],
  'America/Vancouver': [49.28, -123.12],
  'America/Tijuana': [32.51, -117.04],
  'America/Phoenix': [33.45, -112.07],
  'America/Denver': [39.74, -104.99],
  'America/Edmonton': [53.54, -113.49],
  'America/Chicago': [41.88, -87.63],
  'America/Winnipeg': [49.9, -97.14],
  'America/Mexico_City': [19.43, -99.13],
  'America/New_York': [40.71, -74.01],
  'America/Toronto': [43.65, -79.38],
  'America/Detroit': [42.33, -83.05],
  'America/Bogota': [4.71, -74.07],
  'America/Lima': [-12.05, -77.04],
  'America/Halifax': [44.65, -63.57],
  'America/Santiago': [-33.45, -70.67],
  'America/Caracas': [10.48, -66.9],
  'America/Sao_Paulo': [-23.55, -46.63],
  'America/Argentina/Buenos_Aires': [-34.6, -58.38],
  'America/Buenos_Aires': [-34.6, -58.38],
  'America/Montevideo': [-34.9, -56.16],
  'America/Anchorage': [61.22, -149.9],
  'Pacific/Honolulu': [21.31, -157.86],
  // Europe & Africa
  'Atlantic/Reykjavik': [64.15, -21.94],
  'Europe/London': [51.51, -0.13],
  'Europe/Dublin': [53.35, -6.26],
  'Europe/Lisbon': [38.72, -9.14],
  'Europe/Madrid': [40.42, -3.7],
  'Europe/Paris': [48.86, 2.35],
  'Europe/Brussels': [50.85, 4.35],
  'Europe/Amsterdam': [52.37, 4.9],
  'Europe/Zurich': [47.37, 8.54],
  'Europe/Berlin': [52.52, 13.4],
  'Europe/Rome': [41.9, 12.5],
  'Europe/Vienna': [48.21, 16.37],
  'Europe/Prague': [50.08, 14.44],
  'Europe/Warsaw': [52.23, 21.01],
  'Europe/Stockholm': [59.33, 18.07],
  'Europe/Oslo': [59.91, 10.75],
  'Europe/Copenhagen': [55.68, 12.57],
  'Europe/Helsinki': [60.17, 24.94],
  'Europe/Athens': [37.98, 23.73],
  'Europe/Bucharest': [44.43, 26.1],
  'Europe/Kyiv': [50.45, 30.52],
  'Europe/Kiev': [50.45, 30.52],
  'Europe/Istanbul': [41.01, 28.98],
  'Europe/Moscow': [55.76, 37.62],
  'Africa/Casablanca': [33.57, -7.59],
  'Africa/Lagos': [6.52, 3.38],
  'Africa/Cairo': [30.04, 31.24],
  'Africa/Johannesburg': [-26.2, 28.05],
  'Africa/Nairobi': [-1.29, 36.82],
  // Middle East & Asia
  'Asia/Jerusalem': [31.77, 35.21],
  'Asia/Riyadh': [24.71, 46.68],
  'Asia/Dubai': [25.2, 55.27],
  'Asia/Tehran': [35.69, 51.39],
  'Asia/Karachi': [24.86, 67.01],
  'Asia/Kolkata': [22.57, 88.36],
  'Asia/Calcutta': [22.57, 88.36],
  'Asia/Dhaka': [23.81, 90.41],
  'Asia/Bangkok': [13.76, 100.5],
  'Asia/Ho_Chi_Minh': [10.82, 106.63],
  'Asia/Jakarta': [-6.21, 106.85],
  'Asia/Singapore': [1.35, 103.82],
  'Asia/Kuala_Lumpur': [3.14, 101.69],
  'Asia/Hong_Kong': [22.32, 114.17],
  'Asia/Taipei': [25.03, 121.57],
  'Asia/Shanghai': [31.23, 121.47],
  'Asia/Manila': [14.6, 120.98],
  'Asia/Seoul': [37.57, 126.98],
  'Asia/Tokyo': [35.68, 139.65],
  // Oceania
  'Australia/Perth': [-31.95, 115.86],
  'Australia/Adelaide': [-34.93, 138.6],
  'Australia/Brisbane': [-27.47, 153.03],
  'Australia/Sydney': [-33.87, 151.21],
  'Australia/Melbourne': [-37.81, 144.96],
  'Pacific/Auckland': [-36.85, 174.76],
};

function resolveCoords(timeZone: string, tzOffsetMin: number): readonly [number, number] {
  const hit = TZ_COORDS[timeZone];
  if (hit) return hit;
  // Fallback from UTC offset: 15° longitude per hour, mid-latitude in the matching hemisphere.
  const lon = clamp((-tzOffsetMin / 60) * 15, -180, 180);
  const southern = timeZone.startsWith('Australia/') || timeZone.startsWith('Antarctica/');
  return [southern ? -32 : 36, lon];
}

function formatHHMM(hour: number): string {
  const totalMin = Math.round((((hour % 24) + 24) % 24) * 60) % 1440;
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Derive local astronomical sunrise and sunset times for a given date using the NOAA solar
 * position equations. When `lat`/`lon` are omitted, estimates coordinates offline from the
 * browser's IANA timezone (with a UTC-offset fallback).
 */
export function solarTimesAt(date = new Date(), opts: SolarLocationOptions = {}): SolarTimes {
  const timeZone = opts.timeZone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const tzOffsetMin = opts.tzOffsetMin ?? date.getTimezoneOffset();
  const [fallbackLat, fallbackLon] = resolveCoords(timeZone, tzOffsetMin);
  const lat = opts.lat ?? fallbackLat;
  const lon = opts.lon ?? fallbackLon;

  const startOfYear = new Date(date.getFullYear(), 0, 1);
  const dayOfYear = Math.floor((date.getTime() - startOfYear.getTime()) / 86_400_000) + 1;
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1);

  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const latRad = (lat * Math.PI) / 180;
  const zenithRad = (90.833 * Math.PI) / 180;
  const cosHa = Math.cos(zenithRad) / (Math.cos(latRad) * Math.cos(decl)) - Math.tan(latRad) * Math.tan(decl);

  // Clamp cleanly near polar latitudes so solarHourAt always has a valid sunrise/sunset window.
  let haDeg: number;
  if (cosHa <= -1) haDeg = 165;
  else if (cosHa >= 1) haDeg = 15;
  else haDeg = (Math.acos(cosHa) * 180) / Math.PI;

  const sunriseUtcMin = 720 - 4 * (lon + haDeg) - eqTime;
  const sunsetUtcMin = 720 - 4 * (lon - haDeg) - eqTime;
  const sunrise = (((sunriseUtcMin - tzOffsetMin) % 1440) + 1440) % 1440 / 60;
  const sunset = (((sunsetUtcMin - tzOffsetMin) % 1440) + 1440) % 1440 / 60;

  return {
    sunrise,
    sunset,
    sunriseHHMM: formatHHMM(sunrise),
    sunsetHHMM: formatHHMM(sunset),
    lat,
    lon,
    timeZone,
  };
}

/** Convenience helper: compute the continuous solar hour [0, 24) automatically for a date & timezone. */
export function autoSolarHour(date = new Date(), opts?: SolarLocationOptions): number {
  const { sunriseHHMM, sunsetHHMM } = solarTimesAt(date, opts);
  return solarHourAt(sunriseHHMM, sunsetHHMM, date);
}
