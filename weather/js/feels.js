// The same forecast with every temperature swapped for what it feels like. The real one stays available as `real`.
import { dateKey } from './time.js';
const memo = new WeakMap();
export function feelsView(w, p) {
  if (memo.has(w)) return memo.get(w);
  const hours = w.hours.map(h => ({ ...h, real: h.temp, temp: h.feels ?? h.temp })), byDay = Map.groupBy ? Map.groupBy(hours, h => dateKey(h.t, p.tz)) : hours.reduce((m, h) => { const k = dateKey(h.t, p.tz); m.has(k) ? m.get(k).push(h) : m.set(k, [h]); return m; }, new Map());
  const days = w.days.map(d => { const t = (byDay.get(d.key) || []).map(h => h.temp).filter(v => v != null); return t.length ? { ...d, hi: Math.max(...t), lo: Math.min(...t) } : d; });
  const v = { ...w, hours, days, base: w };
  memo.set(w, v); return v;
}
