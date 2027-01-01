// What the Android home screen widgets need, worked out here so app and widgets always agree.
import { clock, hourLabel, dateKey, difference, nowSec } from './time.js';
import { sunAltitude, isDay, skyColors, materialColors } from './sky.js';
import { condition, iconName } from './icons.js';
import { currentFrom } from './sources.js';

const hex = rgb => '#' + rgb.match(/\d+/g).map(n => (+n).toString(16).padStart(2, '0')).join('');

/** One point now and one for each of the next 48 hours, so a widget stays right between refreshes. */
export function widgetData(p, w, units, now = nowSec()) {
  const cur = currentFrom(w, now);
  if (!cur) return null;
  const flat = units.design === 'material', paint = (cols, day) => (flat ? Array(3).fill(materialColors(cols, day).card) : cols);
  const temp = c => (units.temp === 'f' ? c * 1.8 + 32 : c);
  const points = [{ ...cur, t: now }, ...w.hours.filter(h => h.t > now).slice(0, 48)].filter(h => h.temp != null).map(h => {
    const day = isDay(h.t, p.lat, p.lon), d = w.days.find(x => x.key === dateKey(h.t, p.tz)), diff = difference(h.t, p.tz);
    return {
      t: h.t, temp: Math.round(temp(h.temp) * 10) / 10, text: `${units.feels ? 'Feels · ' : ''}${condition(h.code, day)}`, icon: iconName(h.code, day), pop: h.code >= 51 && h.pop >= 15 ? Math.round(h.pop / 5) * 5 : 0,
      label: hourLabel(h.t, p.tz, units.h24), sky: paint(skyColors(sunAltitude(h.t, p.lat, p.lon), h.code ?? 1, h.cloud ?? 0), day).map(hex), stars: !flat && !day && h.code < 3, dark: sunAltitude(h.t, p.lat, p.lon) <= -4,
      hi: d ? Math.round(temp(d.hi)) : null, lo: d ? Math.round(temp(d.lo)) : null, diff: diff.min ? diff.text : 'Your time',
    };
  });
  return { name: p.name, tz: p.tz, h24: units.h24, material: flat, at: w.at, points };
}
