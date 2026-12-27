// Clock and time-zone helpers. All instants are Unix seconds.
const cache = new Map();
function fmt(tz, key, opts) {
  const k = `${tz}|${key}`;
  if (!cache.has(k)) cache.set(k, new Intl.DateTimeFormat('en-US', { timeZone: tz, ...opts }));
  return cache.get(k);
}
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const nowSec = () => Math.floor(Date.now() / 1000);

export function clock(t, tz, h24) {
  return fmt(tz, 'clock' + h24, { hour: 'numeric', minute: '2-digit', hourCycle: h24 ? 'h23' : 'h12' }).format(t * 1000);
}
export function hourLabel(t, tz, h24) {
  const s = clock(t, tz, h24);
  return h24 ? s : s.replace(':00', '').replace(/\s/, '\u202f');
}
export const weekday = (t, tz, long) => fmt(tz, 'wd' + long, { weekday: long ? 'long' : 'short' }).format(t * 1000);
export const dateLabel = (t, tz) => fmt(tz, 'date', { weekday: 'long', month: 'long', day: 'numeric' }).format(t * 1000);

function parts(t, tz) {
  const o = {};
  for (const p of fmt(tz, 'parts', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(t * 1000)) o[p.type] = p.value;
  return o;
}
/** Local calendar date, e.g. "2026-12-27". */
export function dateKey(t, tz) { const p = parts(t, tz); return `${p.year}-${p.month}-${p.day}`; }
export const localHour = (t, tz) => +parts(t, tz).hour;

/** Minutes east of UTC at instant t (handles daylight saving). */
export function offsetMin(t, tz) {
  const p = parts(t, tz);
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - t) / 60);
}
/** How far a place's clock is from the reader's. */
export function difference(t, tz, home = deviceZone()) {
  const min = offsetMin(t, tz) - offsetMin(t, home);
  const a = Math.abs(min), h = Math.floor(a / 60), m = a % 60;
  const size = [h && `${h}h`, m && `${m}m`].filter(Boolean).join(' ');
  const here = dateKey(t, home), there = dateKey(t, tz);
  return {
    min,
    text: min === 0 ? 'Same time as you' : `${size} ${min > 0 ? 'ahead' : 'behind'}`,
    day: there === here ? '' : there > here ? 'Tomorrow' : 'Yesterday',
  };
}
export function ago(t, now = nowSec()) {
  const m = Math.max(0, Math.round((now - t) / 60));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
}
