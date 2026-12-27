// Weather names, weather icons and interface icons, all inline SVG.
export function condition(code, day = true) {
  if (code == null) return '—';
  const n = { 0: day ? 'Sunny' : 'Clear', 1: day ? 'Mostly sunny' : 'Mostly clear', 2: 'Partly cloudy', 3: 'Cloudy', 45: 'Fog', 48: 'Icy fog', 51: 'Drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 68: 'Sleet', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Light showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Heavy snow showers', 95: 'Thunderstorms', 96: 'Thunderstorms and hail', 99: 'Thunderstorms and hail' };
  return n[code] ?? 'Cloudy';
}
/** File name of the matching picture in the Android widgets. */
export function iconName(code, day) {
  const s = day ? 'day' : 'night';
  if (code == null) return 'cloudy';
  if (code === 0) return `clear_${s}`;
  if (code <= 2) return `partly_${s}`;
  if (code === 3) return 'cloudy';
  if (code < 50) return 'fog';
  if (code >= 95) return 'storm';
  if ([56, 57, 66, 67, 68].includes(code)) return 'sleet';
  if ((code >= 71 && code <= 77) || code >= 85) return 'snow';
  if (code >= 80) return `showers_${s}`;
  return code === 65 ? 'heavy_rain' : code < 60 ? 'drizzle' : 'rain';
}
const SUN = '#ffd24a', MOON = '#f3e6b8', CLOUD = '#f1f5fa', DARK = '#c3cedb', RAIN = '#8ed0ff', SNOW = '#ffffff';
const rays = (cx, cy, a, b, w) => [...Array(8)].map((_, i) => { const t = (i * Math.PI) / 4, c = Math.cos(t), s = Math.sin(t); return `<path d="M${(cx + a * c).toFixed(1)} ${(cy + a * s).toFixed(1)}L${(cx + b * c).toFixed(1)} ${(cy + b * s).toFixed(1)}" stroke="${SUN}" stroke-width="${w}" stroke-linecap="round"/>`; }).join('');
const sun = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${SUN}"/>${rays(cx, cy, r + 2.6, r + 5, 2)}`;
const moon = (x, y, k) => `<path transform="translate(${x} ${y}) scale(${k})" d="M9 .5A9 9 0 1 0 17.5 11 7.2 7.2 0 0 1 9 .5z" fill="${MOON}"/>`;
const cloud = (y = 0, fill = CLOUD) => `<path transform="translate(0 ${y})" d="M9.5 25a5.5 5.5 0 0 1-.6-10.97A7.5 7.5 0 0 1 23.3 12.3 6.4 6.4 0 0 1 23.5 25z" fill="${fill}"/>`;
const drops = (xs, len = 4.5) => xs.map(([x, y]) => `<path d="M${x} ${y}l${-len / 3} ${len}" stroke="${RAIN}" stroke-width="2" stroke-linecap="round"/>`).join('');
const flakes = xs => xs.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.5" fill="${SNOW}"/>`).join('');
export function weatherIcon(code, day = true) {
  const orb = day ? sun(22, 10.5, 4.6) : moon(16, 2.5, 0.72);
  let b;
  if (code == null) b = '<path d="M11 16h10" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".5"/>';
  else if (code === 0) b = day ? sun(16, 16, 6.6) : moon(6.5, 6.5, 1.05);
  else if (code <= 2) b = orb + cloud(code === 1 ? 3 : 1);
  else if (code === 3) b = `<g transform="translate(5 -3) scale(.85)">${cloud(0, DARK)}</g>${cloud(2)}`;
  else if (code < 50) b = `${cloud(-4)}<path d="M7 24.5h18M10 28.5h12" stroke="${DARK}" stroke-width="2" stroke-linecap="round"/>`;
  else if (code >= 95) b = `${cloud(-4, DARK)}<path d="M17.5 17.5l-4.5 6.5h3.6l-1.6 5.5 5.6-7.3h-3.7l2-4.7z" fill="${SUN}"/>${drops([[10, 23], [25, 23]])}`;
  else if (code === 66 || code === 67 || code === 68 || code === 56 || code === 57) b = cloud(-4) + drops([[11.5, 23.5], [22.5, 23.5]]) + flakes([[16.3, 25], [13, 29.5], [20.5, 29.5]]);
  else if ((code >= 71 && code <= 77) || code >= 85) b = cloud(-4) + flakes([[10.5, 25], [16.2, 25], [22, 25], [13.3, 29.3], [19.2, 29.3]]);
  else if (code >= 80) b = orb + cloud(-1) + drops(code === 82 ? [[10, 26], [15, 26], [20, 26], [25, 26]] : [[12, 26], [17.5, 26], [23, 26]]);
  else b = cloud(-4, code === 65 ? DARK : CLOUD) + drops(code === 65 ? [[9.5, 23], [14, 24.5], [18.5, 23], [23, 24.5]] : code < 60 ? [[12, 24], [17, 25], [22, 24]] : [[11.5, 23.5], [17, 23.5], [22.5, 23.5]], code < 60 ? 2.4 : 5);
  return `<svg class="wx" viewBox="0 0 32 32" aria-hidden="true">${b}</svg>`;
}
const UI = {
  plus: '<path d="M12 5v14M5 12h14"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" stroke-width="2.6"/>', gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>',
  back: '<path d="M14.5 5.5L8 12l6.5 6.5"/>', next: '<path d="M9.5 5.5L16 12l-6.5 6.5"/>', refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4"/><path d="M19.8 3.5v4.2h-4.2"/>',
  grip: '<path d="M6 9.5h12M6 14.5h12"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', trash: '<path d="M5 7h14M10 7V4.8h4V7M7 7l.8 12.2h8.4L17 7"/>', pin: '<path d="M20 4L3.8 10.6l7 2.6 2.6 7z"/>',
  alert: '<path d="M12 4l9 15.5H3z"/><path d="M12 10v4.5M12 17v.01"/>', folder: '<path d="M4 7.5h5.5l2 2H20v9H4z"/>', drop: '<path d="M12 4c3.5 4.2 5.5 7 5.5 9.7a5.5 5.5 0 0 1-11 0C6.500 11 8.500 8.200 12 4z"/>',
  wind: '<path d="M3 9h11.500a2.700 2.700 0 1 0-2.600-3.500M3 13h15.500a2.700 2.700 0 1 1-2.600 3.500M3 17h7.500a2.200 2.200 0 1 1-2.100 2.800"/>', rain: '<path d="M7 14.500a4 4 0 0 1 .3-8 5 5 0 0 1 9.500 1.200 3.500 3.500 0 0 1 .2 6.800z"/><path d="M9 17.500l-1 2.500M13 17.500l-1 2.500M17 17.500l-1 2.500"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3.500v1.500M12 19v1.500M3.500 12H5M19 12h1.500M6 6l1 1M17 17l1 1M6 18l1-1M17 7l1-1"/>', set: '<path d="M7 16a5 5 0 0 1 10 0M3 16h1.500M19.500 16H21M4 20h16M12 4v5M9.500 6.800L12 9.200l2.500-2.400"/>', rise: '<path d="M7 16a5 5 0 0 1 10 0M3 16h1.500M19.500 16H21M4 20h16M12 9V4M9.500 6.400L12 4l2.500 2.400"/>',
  up: '<path d="M12 19V6M6.500 11.500L12 6l5.500 5.500"/>', edit: '<path d="M5 19l1-4L16.500 4.500l3 3L9 18z"/>',
};
export const ui = n => `<svg class="ui" viewBox="0 0 24 24" aria-hidden="true">${UI[n]}</svg>`;
