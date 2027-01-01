import { skyColors, materialColors } from '../js/sky.js';
import { readFileSync, readdirSync } from 'node:fs';
// Run with: node --test
import { newer } from '../js/update.js';
import { feelsView } from '../js/feels.js';
import { rank } from '../js/landmarks.js';
import { widgetData } from '../js/widget-data.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { densify, assemble, parseOpenMeteo, wordsToCode, frozen, currentFrom, dayCode } from '../js/sources.js';
import { difference, offsetMin } from '../js/time.js';
import { sunTimes } from '../js/sky.js';
import { readBackup } from '../js/store.js';
const T = Date.UTC(2026, 11, 27, 0) / 1000, H = 3600, London = { lat: 51.5, lon: -0.12, tz: 'Europe/London' };
const base = f => ({ rows: [...Array(24 * 12)].map((_, i) => ({ t: T + i * H, temp: 5, feels: 3, code: 3, rain: 0, ...f?.(i) })) });

test('time difference handles half hours, dates and daylight saving', () => {
  const d = difference(T + 20 * H, 'Asia/Kolkata', 'America/New_York');
  assert.equal(d.text, '10h 30m ahead'); assert.equal(d.day, 'Tomorrow');
  assert.equal(offsetMin(Date.UTC(2026, 6, 1) / 1000, 'Europe/London'), 60); assert.equal(offsetMin(T, 'Europe/London'), 0);
});
test('6-hourly rows are filled in hour by hour', () => {
  const m = densify([{ t: T, temp: 0, rain: 1 }, { t: T + 6 * H, temp: 6, rain: 0 }]);
  assert.equal(m.size, 7); assert.equal(m.get(T + 3 * H).temp, 3); assert.equal(m.get(T + 3 * H).rain, 1);
});
test('the institute wins and the base fills the gaps', () => {
  const w = assemble(London, base(), { rows: [{ t: T + 12 * H, temp: 11, code: 61 }, { t: T + 13 * H, temp: 12 }] }, T + 12 * H);
  const h = w.hours.find(x => x.t === T + 12 * H);
  assert.deepEqual([h.temp, h.feels, h.code], [11, 9, 61]); assert.equal(w.days[0].hi, 12); assert.equal(w.days.length, 10);
});
test('works from the institute alone when the base is down', () => assert.equal(assemble(London, null, base(), T + H).days.length, 10));
test('national model first, then the global blend', () => {
  const r = parseOpenMeteo({ hourly: { time: [T, T + H, T + 2 * H], temperature_2m_x: [1, null, null], temperature_2m_best_match: [9, 9, 9] } }, ['x', 'best_match']);
  assert.deepEqual(r.rows.map(x => x.temp), [1, 9, 9]); assert.equal(r.end, T);
});
test('wording and symbols become the right weather', () => {
  for (const [s, c] of [['Chance Light Snow', 71], ['partlycloudy_night', 2], ['Mostly Sunny', 1], ['heavyrainshowers_day', 82], ['lightsleet', 68], ['A mix of sun and cloud', 2], ['clearsky_day', 0], ['Mainly cloudy', 3], ['Patchy Fog', 45], ['Chance of flurries', 71], ['LightCloud', 2]]) assert.equal(wordsToCode(s), c, s);
  assert.equal(frozen(61, -8), 71); assert.equal(frozen(66, -8), 66); assert.equal(frozen(61, 1), 61);
  assert.equal(dayCode([{ code: 0 }, { code: 0 }, { code: 3 }]), 0);
});
test('current conditions move between hours, and expire', () => {
  const w = assemble(London, base(i => ({ temp: i })), null, T);
  assert.equal(currentFrom(w, T + 1.5 * H).temp, 1.5); assert.equal(currentFrom(w, T + 40 * 24 * H), null);
});
test('sunrise in London is within 3 minutes of the almanac, and absent in polar night', () => {
  const s = sunTimes(T, T + 24 * H, 51.5, -0.12);
  assert.ok(Math.abs(s.rise - (T + 8 * H + 6 * 60)) < 180); assert.deepEqual(sunTimes(T, T + 24 * H, 69.65, 18.96), { rise: null, set: null });
});
test('backups are checked before use', () => {
  assert.throws(() => readBackup('{"a":1}'));
  const b = readBackup(JSON.stringify({ lists: [{ name: 'A', places: ['x', 'bad', 'nope'] }], places: { x: { name: 'X', lat: 1, lon: 2, tz: 'Asia/Tokyo', cc: 'JP' }, bad: { name: 'B', lat: 999, lon: 0, tz: 'UTC' } } }));
  assert.deepEqual(b.lists[0].places, ['x']);
});
test('widgets get the right local hour, units and time difference', () => {
  const p = { ...London, name: 'London', tz: 'Asia/Kolkata' }, w = { ...assemble(London, base(i => ({ temp: i })), null, T), at: T };
  const d = widgetData(p, w, { temp: 'f', h24: true }, T + 1800);
  assert.equal(d.points[0].temp, 32.9); assert.equal(d.points[1].t, T + H); assert.equal(d.points[1].label, '06:30'); assert.equal(d.points.length, 49);
  assert.match(d.points[0].sky.join(), /^(#[0-9a-f]{6},?){3}$/); assert.equal(widgetData(p, w, { temp: 'c' }, T + 40 * 24 * H), null);
});
test('feels-like view swaps every temperature, even with a live reading', () => {
  const p = { ...London }, w = { ...assemble(London, base(i => ({ temp: 10, feels: i < 24 ? 6 : 8 })), null, T), obs: { t: T, temp: 12 } }, v = feelsView(w, p);
  const c = currentFrom(v, T); assert.deepEqual([c.temp, c.real], [8, 12]); assert.equal(v.hours[3].temp, 6); assert.equal(v.days[0].hi, 6); assert.equal(w.hours[3].temp, 10); assert.equal(currentFrom(w, T).temp, 12);
});
test('landmarks: famous sights first, tragedies and offices never', () => {
  const pg = (title, description, v, pageimage = 'a.jpg') => ({ title, description, pageimage, pageviews: { a: v }, coordinates: [{ lat: 51.5, lon: -0.12 }] });
  const r = rank([pg('Tower Attack', 'Terrorist attack in London', 9999), pg('Big Tower', 'Clock tower in London', 500), pg('Auschwitz-Birkenau State Museum', 'Museum in Poland', 9999), pg('Dome', 'Monument to the victims of the atomic bombing', 9999), pg('Camp Museum', 'Museum at a former concentration camp', 9999), pg('Tower Holdings', 'Company in London', 900), pg('Old Bridge', 'Bridge in London', 90, 'x.svg'), pg('Tiny Chapel', 'Chapel in London', 2), pg('London', 'Capital city of England', 5000)], { ...London, name: 'London' });
  assert.deepEqual(r.map(x => x.name), ['Big Tower', 'London', 'Tiny Chapel']);
});
test('update check compares versions as numbers', () => {
  assert.ok(newer('v1.10', '1.9')); assert.ok(newer('2.0', '1.9.9')); assert.ok(newer('1.3.1', '1.3')); assert.ok(!newer('v1.3', '1.3')); assert.ok(!newer('1.2', '1.3'));
});
test('every script is saved for offline use', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of readdirSync(new URL('../js/', import.meta.url))) assert.ok(sw.includes(`'${f.replace('.js', '')}'`), `${f} is missing from sw.js`);
});
test('Material colours are readable in every sky', () => {
  const lum = c => c.match(/\d+/g).map(v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }, white = 'rgb(255 255 255)';
  for (let alt = -40; alt <= 70; alt += 1) for (const code of [0, 2, 3, 45, 61, 65, 75, 95]) for (const cloud of [0, 100]) {
    const m = materialColors(skyColors(alt, code, cloud), alt > -0.833);
    for (const [name, a, b] of [['card', white, m.card], ['tonal', white, m.tonal], ['button', m.on, m.primary], ['soft on box', m.soft, m.box], ['soft on button', m.soft, m.top], ['primary on box', m.primary, m.box]]) assert.ok(contrast(a, b) >= 4.5, `${name} ${contrast(a, b).toFixed(2)} at ${alt}, ${code}`);
  }
});
