// Sun position, sunrise/sunset, and the colours of the sky.
const R = Math.PI / 180;

/** Solar altitude in degrees (good to ~0.1°, plenty for sky colour and sunrise). */
export function sunAltitude(t, lat, lon) {
  const d = t / 86400 + 2440587.5 - 2451545;
  const g = (357.529 + 0.98560028 * d) * R;
  const L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * R;
  const e = 23.439 * R;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ha = (280.46061837 + 360.98564736629 * d + lon) * R - ra;
  return Math.asin(Math.sin(lat * R) * Math.sin(dec) + Math.cos(lat * R) * Math.cos(dec) * Math.cos(ha)) / R;
}
const HORIZON = -0.833;
export const isDay = (t, lat, lon) => sunAltitude(t, lat, lon) > HORIZON;

/** First sunrise and sunset in [from, to]. Either can be null near the poles. */
export function sunTimes(from, to, lat, lon) {
  let rise = null, set = null, a = sunAltitude(from, lat, lon) - HORIZON;
  for (let t = from; t < to; t += 600) {
    const b = sunAltitude(t + 600, lat, lon) - HORIZON;
    if (a <= 0 !== b <= 0) {
      let lo = t, hi = t + 600;
      while (hi - lo > 15) { const m = (lo + hi) / 2; (sunAltitude(m, lat, lon) - HORIZON <= 0) === (a <= 0) ? (lo = m) : (hi = m); }
      if (a <= 0) rise ??= Math.round(hi); else set ??= Math.round(hi);
    }
    a = b;
  }
  return { rise, set };
}

// altitude → top, middle, bottom
const STOPS = [
  [-18, [8, 12, 30], [16, 23, 50], [30, 40, 76]],
  [-9, [14, 21, 50], [32, 41, 86], [68, 66, 112]],
  [-3, [30, 42, 90], [94, 78, 124], [172, 100, 98]],
  [1, [42, 70, 124], [124, 104, 140], [190, 112, 78]],
  [8, [36, 88, 150], [74, 124, 176], [146, 132, 132]],
  [22, [24, 88, 158], [48, 116, 184], [80, 142, 200]],
];
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const css = c => `rgb(${c.map(Math.round).join(' ')})`;

/** Three sky colours for a sun altitude, a weather code and cloud cover (%). */
export function skyColors(alt, code = 0, cloud = 0) {
  let i = STOPS.findIndex(s => s[0] > alt), cols;
  if (i === -1) cols = STOPS.at(-1).slice(1);
  else if (i === 0) cols = STOPS[0].slice(1);
  else { const [a, b] = [STOPS[i - 1], STOPS[i]], k = (alt - a[0]) / (b[0] - a[0]); cols = [1, 2, 3].map(j => mix(a[j], b[j], k)); }
  const light = Math.max(0, Math.min(1, (alt + 8) / 24));
  const grey = [mix([20, 25, 36], [74, 92, 112], light), mix([32, 38, 52], [96, 114, 133], light), mix([46, 52, 68], [116, 131, 147], light)];
  let k = code >= 45 ? 0.88 : code === 3 ? 0.78 : code === 2 ? 0.3 : 0;
  if (code < 45 && cloud > 85) k = Math.max(k, 0.7);
  cols = cols.map((c, j) => mix(c, grey[j], k));
  if (code >= 95) cols = cols.map(c => mix(c, [24, 24, 40], 0.45));
  else if (code === 65 || code === 82 || code === 63) cols = cols.map(c => mix(c, [22, 32, 50], 0.28));
  return cols.map(css);
}

// ---------- Material colours: one flat palette grown from the sky, the way Android builds one from a wallpaper ----------
function oklch(L, C, h) {
  const a = C * Math.cos(h), b = C * Math.sin(h), l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return css([4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
    .map(v => 255 * Math.max(0, Math.min(1, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))));
}
/** `sky` is what skyColors gives. Lightness is fixed for every role, so text is readable whatever the weather. */
export function materialColors(sky, day) {
  const [r, g, b] = sky[1].match(/\d+/g).map(v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459949 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s, h = Math.atan2(B, A), c = Math.max(0.045, Math.min(0.11, Math.hypot(A, B)));
  return {
    card: day ? oklch(0.44, c, h) : oklch(0.29, c * 0.7, h),
    surface: oklch(0.175, c * 0.25, h), box: oklch(0.235, c * 0.3, h), high: oklch(0.295, c * 0.4, h), top: oklch(0.36, c * 0.5, h),
    primary: oklch(0.86, c * 0.8, h), on: oklch(0.27, c * 0.7, h), tonal: oklch(0.42, c * 0.9, h), soft: oklch(0.84, c * 0.2, h),
  };
}
