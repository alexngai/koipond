import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timeAt } from './time.ts';
import { computeSolar, formatSolarHour, solarHourAt, solarPhaseLabel, solarTimesAt } from './engine/solar.ts';

const at = (hhmm: string) => new Date(`2026-01-01T${hhmm}:00`);

test('day between dayFrom and nightFrom', () => {
  assert.equal(timeAt('07:00', '19:00', at('06:59')), 'night');
  assert.equal(timeAt('07:00', '19:00', at('07:00')), 'day');
  assert.equal(timeAt('07:00', '19:00', at('18:59')), 'day');
  assert.equal(timeAt('07:00', '19:00', at('19:00')), 'night');
});

test('day running past midnight', () => {
  assert.equal(timeAt('10:00', '02:00', at('23:30')), 'day');
  assert.equal(timeAt('10:00', '02:00', at('01:59')), 'day');
  assert.equal(timeAt('10:00', '02:00', at('02:00')), 'night');
  assert.equal(timeAt('10:00', '02:00', at('09:59')), 'night');
});

test('computeSolar produces neutral midday/midnight, warm sunrise/sunset, and sweeping sunDir', () => {
  const noon = computeSolar(12);
  const midnight = computeSolar(0);
  const sunrise = computeSolar(6.2);
  const sunset = computeSolar(17.8);

  assert.equal(noon.daylight, 1);
  assert.equal(noon.warmth, 0);
  assert.deepEqual(noon.tint, [1, 1, 1]);

  assert.equal(midnight.daylight, 0);
  assert.equal(midnight.warmth, 0);
  assert.deepEqual(midnight.tint, [1, 1, 1]);

  assert.ok(sunrise.warmth > 0.7, 'sunrise should have strong golden warmth');
  assert.ok(sunrise.tint[0] > 1.1 && sunrise.tint[2] < 0.8, 'sunrise tint should be warm');
  assert.ok(sunrise.sunDir[0] > 0.5, 'sunrise sun comes from east (+x)');

  assert.ok(sunset.warmth > 0.7, 'sunset should have strong golden warmth');
  assert.ok(sunset.tint[0] > 1.15 && sunset.tint[2] < 0.7, 'sunset tint should be warm amber');
  assert.ok(sunset.sunDir[0] < -0.5, 'sunset sun comes from west (-x)');

  assert.equal(solarPhaseLabel(6), 'Sunrise');
  assert.equal(solarPhaseLabel(12), 'Midday');
  assert.equal(solarPhaseLabel(18), 'Sunset');
  assert.equal(formatSolarHour(17.5), '5:30 PM');
});

test('solarHourAt maps dayFrom/nightFrom smoothly to 6:00/12:00/18:00/0:00', () => {
  assert.ok(Math.abs(solarHourAt('07:00', '19:00', at('07:00')) - 6) < 0.01);
  assert.ok(Math.abs(solarHourAt('07:00', '19:00', at('13:00')) - 12) < 0.01);
  assert.ok(Math.abs(solarHourAt('07:00', '19:00', at('19:00')) - 18) < 0.01);
  assert.ok(Math.abs(solarHourAt('07:00', '19:00', at('01:00')) - 0) < 0.01);
});

test('solarTimesAt derives seasonal sunrise/sunset offline from IANA timezone + date', () => {
  // Los Angeles winter (PST = UTC-8, offset +480): sunrise ~6:46 AM, sunset ~4:44 PM
  const laWinter = solarTimesAt(new Date(2026, 11, 8, 12, 0), { timeZone: 'America/Los_Angeles', tzOffsetMin: 480 });
  assert.ok(laWinter.sunrise > 6.5 && laWinter.sunrise < 7.0, `LA winter sunrise ${laWinter.sunrise}`);
  assert.ok(laWinter.sunset > 16.5 && laWinter.sunset < 17.0, `LA winter sunset ${laWinter.sunset}`);

  // Los Angeles summer (PDT = UTC-7, offset +420): sunrise ~5:42 AM, sunset ~8:06 PM
  const laSummer = solarTimesAt(new Date(2026, 5, 21, 12, 0), { timeZone: 'America/Los_Angeles', tzOffsetMin: 420 });
  assert.ok(laSummer.sunrise > 5.4 && laSummer.sunrise < 6.0, `LA summer sunrise ${laSummer.sunrise}`);
  assert.ok(laSummer.sunset > 19.8 && laSummer.sunset < 20.4, `LA summer sunset ${laSummer.sunset}`);

  // Sydney summer in December (AEDT = UTC+11, offset -660): long day (~5:35 AM - ~8:00 PM)
  const sydDec = solarTimesAt(new Date(2026, 11, 21, 12, 0), { timeZone: 'Australia/Sydney', tzOffsetMin: -660 });
  assert.ok(sydDec.sunset - sydDec.sunrise > 13.5, `Sydney Dec day length ${sydDec.sunset - sydDec.sunrise}`);

  // Unknown timezone falls back cleanly via UTC offset
  const fallback = solarTimesAt(new Date(2026, 2, 21, 12, 0), { timeZone: 'Etc/GMT+5', tzOffsetMin: 300 });
  assert.ok(fallback.sunrise > 5.5 && fallback.sunrise < 6.8, `Equinox fallback sunrise ${fallback.sunrise}`);
  assert.ok(fallback.sunset > 17.5 && fallback.sunset < 18.8, `Equinox fallback sunset ${fallback.sunset}`);
});
