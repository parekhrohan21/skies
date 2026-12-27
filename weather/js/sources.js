// Where the weather comes from.
//
// 1. Countries whose institute has an API a browser can call: we call it directly.
// 2. Countries whose institute publishes its model but no such API: that model, via Open-Meteo.
// 3. Everywhere else: a blend of global models, and the app says so.
//
// Internal units: °C, km/h, mm per hour, hPa, metres, %. Row times are Unix seconds on the hour.
// `rain` and `pop` describe the hour that STARTS at the row's time.
import { dateKey, localHour, nowSec } from './time.js';
import { sunTimes } from './sky.js';

const H = 3600;
export const FIELDS = ['temp', 'feels', 'rain', 'pop', 'code', 'wind', 'gust', 'dir', 'hum', 'pres', 'vis', 'uv', 'cloud', 'dew'];
const OM = { temp: 'temperature_2m', feels: 'apparent_temperature', rain: 'precipitation', pop: 'precipitation_probability', code: 'weather_code', wind: 'wind_speed_10m', gust: 'wind_gusts_10m', dir: 'wind_direction_10m', hum: 'relative_humidity_2m', pres: 'pressure_msl', vis: 'visibility', uv: 'uv_index', cloud: 'cloud_cover', dew: 'dew_point_2m' };

export class HttpError extends Error { constructor(status) { super(`HTTP ${status}`); this.status = status; } }
async function request(url, type = 'json') {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new HttpError(res.status);
  return res[type]();
}
const sec = s => Math.floor(Date.parse(s) / 1000);
const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(+v) ? null : +v);

/** Weather code from an institute's English wording or symbol name. */
export function wordsToCode(text) {
  const s = String(text || '').toLowerCase();
  const light = /light|slight|few|isolated/.test(s), heavy = /heavy/.test(s);
  if (/thunder|t-storm|tornado/.test(s)) return 95;
  if (/sleet|wintry|ice pellet|rain and snow|snow and rain|rain or snow|snow or rain|mixed/.test(s)) return 68;
  if (/freezing (rain|drizzle)/.test(s)) return 66;
  if (/snow|flurr|blizzard/.test(s)) return /shower|sun/.test(s) ? (heavy ? 86 : 85) : heavy || /blizzard/.test(s) ? 75 : light || /flurr/.test(s) ? 71 : 73;
  if (/drizzle/.test(s)) return 51;
  if (/shower|rainsun/.test(s)) return heavy ? 82 : light ? 80 : 81;
  if (/rain/.test(s)) return heavy ? 65 : light ? 61 : 63;
  if (/fog|mist|haze|smoke/.test(s)) return 45;
  if (/mostly cloudy|mainly cloudy/.test(s)) return 3;
  if (/partly|partlycloud|mix of sun|a few clouds|lightcloud/.test(s)) return 2;
  if (/fair|mostly (sunny|clear)|mainly (sunny|clear)/.test(s)) return 1;
  if (/cloud|overcast/.test(s)) return 3;
  if (/clear|sun|fine/.test(s)) return 0;
  return null;
}

/** Rain fields that describe the hour before their timestamp → the hour after it. */
function shiftBack(rows) {
  return rows.map((r, i) => ({ ...r, rain: rows[i + 1]?.rain ?? null, pop: rows[i + 1]?.pop ?? null }));
}

const LERP = new Set(['temp', 'feels', 'wind', 'gust', 'hum', 'pres', 'vis', 'uv', 'cloud', 'dew']);
/** Institutes step from hourly to 3- or 6-hourly rows; fill those gaps. Returns Map(time → row). */
export function densify(rows) {
  const out = new Map(), rs = rows.filter(r => r.temp != null).sort((a, b) => a.t - b.t);
  rs.forEach((a, i) => {
    out.set(a.t, a);
    const b = rs[i + 1], gap = b ? (b.t - a.t) / H : 0;
    if (gap <= 1 || gap > 12) return;
    for (let k = 1; k < gap; k++) {
      const r = { ...a, t: a.t + k * H };
      for (const f of LERP) if (a[f] != null) r[f] = b[f] == null ? a[f] : a[f] + (b[f] - a[f]) * (k / gap);
      out.set(r.t, r);
    }
  });
  return out;
}

// ---------- institutes with their own API ----------

async function nws(p, ctx = {}) {
  const at = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
  const url = ctx.nws || (await request(`https://api.weather.gov/points/${at}`)).properties.forecastHourly;
  const [f, al] = await Promise.all([request(url), request(`https://api.weather.gov/alerts/active?point=${at}`).catch(() => null)]);
  const compass = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return {
    ctx: { nws: url },
    rows: f.properties.periods.map(h => {
      const mph = (h.windSpeed || '').match(/\d+/g), d = compass.indexOf(h.windDirection);
      return {
        t: sec(h.startTime), temp: h.temperatureUnit === 'F' ? (h.temperature - 32) / 1.8 : h.temperature,
        pop: num(h.probabilityOfPrecipitation?.value) ?? 0, hum: num(h.relativeHumidity?.value), dew: num(h.dewpoint?.value),
        wind: mph ? +mph.at(-1) * 1.609344 : null, dir: d < 0 ? null : d * 22.5, code: wordsToCode(h.shortForecast),
      };
    }),
    alerts: (al?.features || []).map(({ properties: a }) => ({ title: a.event, text: a.headline || a.description, level: a.severity, until: sec(a.ends || a.expires) })),
  };
}

async function metNorway(p) {
  const q = `lat=${p.lat.toFixed(4)}&lon=${p.lon.toFixed(4)}`;
  const [f, al] = await Promise.all([
    request(`https://api.met.no/weatherapi/locationforecast/2.0/complete?${q}`),
    request(`https://api.met.no/weatherapi/metalerts/2.0/current.json?lang=en&${q}`).catch(() => null),
  ]);
  return {
    rows: f.properties.timeseries.map(({ time, data }) => {
      const d = data.instant.details, n = data.next_1_hours || data.next_6_hours, hrs = data.next_1_hours ? 1 : 6;
      return {
        t: sec(time), temp: d.air_temperature, feels: num(d.apparent_air_temperature), wind: d.wind_speed * 3.6, gust: d.wind_speed_of_gust == null ? null : d.wind_speed_of_gust * 3.6,
        dir: d.wind_from_direction, hum: d.relative_humidity, pres: d.air_pressure_at_sea_level, cloud: d.cloud_area_fraction, dew: d.dew_point_temperature,
        rain: n ? n.details.precipitation_amount / hrs : null, pop: num(n?.details.probability_of_precipitation), code: n ? wordsToCode(n.summary.symbol_code) : null,
        hi: hrs === 6 ? num(n?.details.air_temperature_max) : null, lo: hrs === 6 ? num(n?.details.air_temperature_min) : null,
      };
    }),
    alerts: (al?.features || []).map(f => ({ title: f.properties.eventAwarenessName || f.properties.event, text: f.properties.description, level: f.properties.severity, until: sec(f.when?.interval?.[1]) || null })),
  };
}

const SMHI = [null, 0, 1, 2, 2, 3, 3, 45, 80, 81, 82, 95, 68, 68, 68, 85, 85, 86, 61, 63, 65, 95, 68, 68, 68, 71, 73, 75];
async function smhi(p) {
  const f = await request(`https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/${p.lon.toFixed(5)}/lat/${p.lat.toFixed(5)}/data.json`);
  const v = x => (x == null || x === -9 || x === 9999 ? null : x);
  return {
    rows: shiftBack(f.timeSeries.map(({ time, data: d }) => ({
      t: sec(time), temp: v(d.air_temperature), wind: d.wind_speed * 3.6, gust: v(d.wind_speed_of_gust) == null ? null : d.wind_speed_of_gust * 3.6, dir: d.wind_from_direction,
      hum: v(d.relative_humidity), pres: v(d.air_pressure_at_mean_sea_level), vis: v(d.visibility_in_air) == null ? null : d.visibility_in_air * 1000,
      cloud: v(d.cloud_area_fraction) == null ? null : d.cloud_area_fraction * 12.5, rain: v(d.precipitation_amount_mean), pop: v(d.probability_of_precipitation), code: SMHI[d.symbol_code] ?? null,
    }))),
  };
}

function dwdCode(h) {
  if (h.icon === 'thunderstorm' || h.condition === 'thunderstorm') return 95;
  if (h.condition === 'snow') return h.precipitation > 2 ? 75 : h.precipitation > 0.5 ? 73 : 71;
  if (h.condition === 'sleet' || h.condition === 'hail') return 68;
  if (h.condition === 'rain') return h.precipitation > 4 ? 65 : h.precipitation > 0.8 ? 63 : 61;
  if (h.condition === 'fog' || h.icon === 'fog') return 45;
  const c = h.cloud_cover;
  return c == null ? null : c > 85 ? 3 : c > 40 ? 2 : c > 15 ? 1 : 0;
}
async function dwd(p) {
  const q = `lat=${p.lat.toFixed(4)}&lon=${p.lon.toFixed(4)}`, now = nowSec(), day = n => new Date((now + n * 86400) * 1000).toISOString().slice(0, 10);
  const [f, c, al] = await Promise.all([
    request(`https://api.brightsky.dev/weather?${q}&date=${day(-1)}&last_date=${day(11)}`),
    request(`https://api.brightsky.dev/current_weather?${q}`).catch(() => null),
    request(`https://api.brightsky.dev/alerts?${q}`).catch(() => null),
  ]);
  const o = c?.weather;
  return {
    rows: shiftBack(f.weather.map(h => ({ t: sec(h.timestamp), temp: h.temperature, wind: h.wind_speed, gust: h.wind_gust_speed, dir: h.wind_direction, hum: h.relative_humidity, pres: h.pressure_msl, vis: h.visibility, cloud: h.cloud_cover, dew: h.dew_point, rain: h.precipitation, pop: h.precipitation_probability, code: dwdCode(h) }))),
    obs: o && { t: sec(o.timestamp), temp: o.temperature, wind: o.wind_speed_10, gust: o.wind_gust_speed_10, dir: o.wind_direction_10, hum: o.relative_humidity, pres: o.pressure_msl, vis: o.visibility, dew: o.dew_point, cloud: o.cloud_cover, code: dwdCode({ ...o, precipitation: o.precipitation_60 }) },
    alerts: (al?.alerts || []).map(a => ({ title: a.event_en || a.event_de, text: a.description_en || a.description_de, level: a.severity, until: sec(a.expires) })),
  };
}

const FMI = { 1: 0, 2: 2, 3: 3, 21: 80, 22: 81, 23: 82, 31: 61, 32: 63, 33: 65, 41: 85, 42: 85, 43: 86, 51: 71, 52: 73, 53: 75, 61: 95, 62: 95, 63: 95, 64: 95, 71: 68, 72: 68, 73: 68, 81: 68, 82: 68, 83: 68, 91: 45, 92: 45 };
async function fmi(p) {
  const now = nowSec(), start = Math.floor(now / H) * H, iso = t => new Date(t * 1000).toISOString().slice(0, 19) + 'Z';
  const params = { Temperature: 'temp', Precipitation1h: 'rain', WindSpeedMS: 'wind', WindGust: 'gust', WindDirection: 'dir', Humidity: 'hum', Pressure: 'pres', TotalCloudCover: 'cloud', WeatherSymbol3: 'code' };
  const x = await request(`https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=getFeature&storedquery_id=fmi::forecast::edited::weather::scandinavia::point::timevaluepair&latlon=${p.lat.toFixed(4)},${p.lon.toFixed(4)}&timestep=60&starttime=${iso(start)}&endtime=${iso(start + 10 * 86400)}&parameters=${Object.keys(params)}`, 'text');
  const rows = new Map();
  for (const block of x.split('<wml2:MeasurementTimeseries').slice(1)) {
    const f = params[block.match(/gml:id="mts-\d+-\d+-(\w+)"/)?.[1]];
    if (!f) continue;
    for (const [, time, val] of block.matchAll(/<wml2:time>([^<]+)<\/wml2:time>\s*<wml2:value>([^<]+)<\/wml2:value>/g)) {
      const t = sec(time), n = num(val);
      if (n === null) continue;
      if (!rows.has(t)) rows.set(t, { t });
      rows.get(t)[f] = f === 'wind' || f === 'gust' ? n * 3.6 : f === 'code' ? FMI[n] ?? null : n;
    }
  }
  return { rows: shiftBack([...rows.values()].sort((a, b) => a.t - b.t)) };
}

async function metEireann(p) {
  const x = await request(`https://openaccess.pf.api.met.ie/metno-wdb2ts/locationforecast?lat=${p.lat.toFixed(4)};long=${p.lon.toFixed(4)}`, 'text');
  const rows = new Map(), row = t => rows.get(t) || rows.set(t, { t }).get(t);
  for (const [, from, to, body] of x.matchAll(/<time [^>]*from="([^"]+)" to="([^"]+)"[^>]*>(.*?)<\/time>/gs)) {
    const a = (tag, attr) => num(body.match(new RegExp(`<${tag} [^>]*\\b${attr}="([^"]*)"`))?.[1]);
    const t = sec(from), hrs = (sec(to) - t) / H;
    if (hrs === 0) Object.assign(row(t), { temp: a('temperature', 'value'), wind: a('windSpeed', 'mps') * 3.6, gust: a('windGust', 'mps') === null ? null : a('windGust', 'mps') * 3.6, dir: a('windDirection', 'deg'), hum: a('humidity', 'value'), pres: a('pressure', 'value'), cloud: a('cloudiness', 'percent'), dew: a('dewpointTemperature', 'value') });
    else {
      const r = row(t);
      if (r.span && r.span < hrs) continue;
      Object.assign(r, { span: hrs, rain: a('precipitation', 'value') / hrs, pop: a('precipitation', 'probability'), code: wordsToCode(body.match(/<symbol id="([^"]+)"/)?.[1]) });
    }
  }
  return { rows: [...rows.values()] };
}

const HK_STATIONS = { "King's Park": [22.312, 114.173], 'Hong Kong Observatory': [22.302, 114.174], 'Wong Chuk Hang': [22.248, 114.174], 'Ta Kwu Ling': [22.529, 114.157], 'Lau Fau Shan': [22.469, 113.984], 'Tai Po': [22.446, 114.179], 'Sha Tin': [22.403, 114.21], 'Tuen Mun': [22.386, 113.964], 'Tseung Kwan O': [22.316, 114.256], 'Sai Kung': [22.376, 114.274], 'Cheung Chau': [22.201, 114.027], 'Chek Lap Kok': [22.309, 113.922], 'Tsing Yi': [22.344, 114.11], 'Shek Kong': [22.436, 114.085], 'Hong Kong Park': [22.278, 114.162], 'Shau Kei Wan': [22.282, 114.236], 'Kowloon City': [22.335, 114.185], 'Happy Valley': [22.271, 114.184], 'Wong Tai Sin': [22.339, 114.205], 'Stanley': [22.214, 114.219], 'Kwun Tong': [22.319, 114.225], 'Sham Shui Po': [22.336, 114.137], 'Yuen Long Park': [22.441, 114.018], 'Tai Mei Tuk': [22.475, 114.238] };
const HKO = { 50: 0, 51: 1, 52: 2, 53: 80, 54: 80, 60: 3, 61: 3, 62: 61, 63: 63, 64: 65, 65: 95, 70: 0, 71: 0, 72: 0, 73: 0, 74: 0, 75: 0, 76: 3, 77: 1, 83: 45, 84: 45, 85: 45 };
async function hko(p) {
  const get = (d, soft) => { const r = request(`https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=${d}&lang=en`); return soft ? r.catch(() => null) : r; };
  const [now, nine, warn] = await Promise.all([get('rhrread'), get('fnd'), get('warnsum', true)]);
  const d2 = s => { const c = HK_STATIONS[s.place]; return c ? (c[0] - p.lat) ** 2 + ((c[1] - p.lon) * 0.925) ** 2 : 9; };
  const st = [...now.temperature.data].sort((a, b) => d2(a) - d2(b))[0];
  const daily = {};
  for (const d of nine.weatherForecast) daily[d.forecastDate.replace(/(....)(..)(..)/, '$1-$2-$3')] = { hi: d.forecastMaxtemp.value, lo: d.forecastMintemp.value, code: HKO[d.ForecastIcon] ?? wordsToCode(d.forecastWeather), text: d.forecastWeather };
  return {
    daily, note: `Current temperature is from the ${st.place} station and daily highs and lows are from the Observatory. Hour-by-hour detail comes from global models.`,
    obs: { t: sec(now.temperature.recordTime), temp: st.value, hum: num(now.humidity?.data?.[0]?.value), code: HKO[now.icon?.[0]] ?? null },
    alerts: Object.values(warn || {}).filter(w => w.actionCode !== 'CANCEL').map(w => ({ title: [w.type, w.name].filter(Boolean).join(' '), text: '', level: 'Moderate', until: w.expireTime ? sec(w.expireTime) : null })),
  };
}

async function eccc(p) {
  const f = await request(`https://api.weather.gc.ca/collections/citypageweather-realtime/items?f=json&limit=60&bbox=${[p.lon - 0.7, p.lat - 0.5, p.lon + 0.7, p.lat + 0.5].map(n => n.toFixed(3))}`);
  const k = Math.cos(p.lat * Math.PI / 180), dist = g => Math.hypot(g.coordinates[1] - p.lat, (g.coordinates[0] - p.lon) * k);
  const near = f.features.sort((a, b) => dist(a.geometry) - dist(b.geometry))[0];
  if (!near) throw new Error('No Environment Canada forecast point nearby');
  const q = near.properties, c = q.currentConditions, en = o => num(o?.value?.en);
  return {
    note: `Next 24 hours from the ${q.name.en} forecast. Later days use Canada’s GEM model.`,
    rows: (q.hourlyForecastGroup?.hourlyForecasts || []).map(h => ({ t: sec(h.timestamp), temp: en(h.temperature), pop: en(h.lop), wind: en(h.wind?.speed), code: wordsToCode(h.condition?.en) })),
    obs: en(c?.temperature) === null ? null : { t: sec(c.timestamp.en), temp: en(c.temperature), hum: en(c.relativeHumidity), wind: en(c.wind?.speed), gust: en(c.wind?.gust), dir: en(c.wind?.bearing), dew: en(c.dewpoint), pres: en(c.pressure) === null ? null : en(c.pressure) * 10, code: wordsToCode(c.condition?.en) },
    alerts: (Array.isArray(q.warnings) ? q.warnings : []).filter(w => !/ended/i.test(w.type?.en || w.description?.en || '')).map(w => ({ title: w.description?.en || w.type?.en || 'Weather alert', text: '', level: w.priority?.en || 'Moderate', until: sec(w.expiryTime?.en) || null })),
  };
}

// own: hours the institute's own model runs before Open-Meteo continues it with ECMWF.
const I = (name, short, o) => ({ name, short, ...o });
export const INSTITUTES = {
  US: I('National Weather Service', 'NWS', { direct: nws, model: 'gfs_seamless' }),
  NO: I('MET Norway', 'MET Norway', { direct: metNorway, model: 'metno_seamless', own: 60 }),
  SE: I('Swedish Meteorological and Hydrological Institute', 'SMHI', { direct: smhi }),
  DE: I('Deutscher Wetterdienst', 'DWD', { direct: dwd, model: 'icon_seamless', via: 'Bright Sky' }),
  FI: I('Finnish Meteorological Institute', 'FMI', { direct: fmi }),
  IE: I('Met Éireann', 'Met Éireann', { direct: metEireann }),
  CA: I('Environment and Climate Change Canada', 'ECCC', { direct: eccc, model: 'gem_seamless' }),
  HK: I('Hong Kong Observatory', 'HKO', { direct: hko }),
  GB: I('Met Office', 'Met Office', { model: 'ukmo_seamless' }),
  FR: I('Météo-France', 'Météo-France', { model: 'meteofrance_seamless' }),
  NL: I('Royal Netherlands Meteorological Institute', 'KNMI', { model: 'knmi_seamless', own: 60 }),
  DK: I('Danish Meteorological Institute', 'DMI', { model: 'dmi_seamless', own: 60 }),
  CH: I('MeteoSwiss', 'MeteoSwiss', { model: 'meteoswiss_icon_seamless' }),
  AT: I('GeoSphere Austria', 'GeoSphere', { model: 'geosphere_seamless', own: 60 }),
  IT: I('ItaliaMeteo', 'ItaliaMeteo', { model: 'italia_meteo_arpae_icon_2i' }),
  JP: I('Japan Meteorological Agency', 'JMA', { model: 'jma_seamless' }),
  CN: I('China Meteorological Administration', 'CMA', { model: 'cma_grapes_global' }),
  KR: I('Korea Meteorological Administration', 'KMA', { model: 'kma_seamless' }),
  AU: I('Bureau of Meteorology', 'BOM', { model: 'bom_access_global' }),
};
const ALIAS = { PR: 'US', GU: 'US', VI: 'US', AS: 'US', MP: 'US', SJ: 'NO', IM: 'GB', JE: 'GB', GG: 'GB', MC: 'FR', GP: 'FR', MQ: 'FR', GF: 'FR', RE: 'FR', YT: 'FR', LI: 'CH', SM: 'IT', VA: 'IT', AX: 'FI' };
export const instituteFor = cc => INSTITUTES[ALIAS[cc] || cc] || null;

// ---------- base forecast ----------

async function openMeteo(p, model) {
  const models = model ? [model, 'best_match'] : ['best_match'];
  const q = new URLSearchParams({ latitude: p.lat.toFixed(4), longitude: p.lon.toFixed(4), hourly: Object.values(OM).join(), models: models.join(), timeformat: 'unixtime', timezone: 'GMT', past_days: 1, forecast_days: 12 });
  return parseOpenMeteo(await request(`https://api.open-meteo.com/v1/forecast?${q}`), models);
}
export function parseOpenMeteo(j, models) {
  const h = j.hourly, col = (f, m) => h[models.length > 1 ? `${OM[f]}_${m}` : OM[f]] || [];
  let end = null;
  const cols = Object.fromEntries(FIELDS.map(f => [f, models.map(m => col(f, m))]));
  let rows = h.time.map((t, i) => {
    const r = { t };
    for (const f of FIELDS) r[f] = cols[f].map(c => c[i]).find(v => v != null) ?? null;
    if (models.length > 1 && cols.temp[0][i] != null) end = t;
    return r;
  });
  return { rows: shiftBack(rows), end };
}

/** One icon for a whole day: the main daytime weather, or rain/snow if it lasts. */
export function dayCode(hours) {
  const codes = hours.map(h => h.code).filter(c => c != null);
  if (!codes.length) return null;
  const wet = codes.filter(c => c >= 51), storm = codes.filter(c => c >= 95), mode = a => { const n = {}; let best = a[0]; for (const c of a) if ((n[c] = (n[c] || 0) + 1) > (n[best] || 0)) best = c; return best; };
  if (storm.length >= 2) return 95;
  if (wet.length >= 3 || (wet.length && wet.length >= codes.length / 3)) return mode(wet);
  const dry = codes.filter(c => c < 51).sort((a, b) => a - b);
  return dry.length ? dry[dry.length >> 1] : mode(codes);
}

/** Some feeds use one symbol for rain and snow. Well below freezing it's snow. */
const SNOW = { 51: 71, 53: 71, 55: 73, 61: 71, 63: 73, 65: 75, 80: 85, 81: 85, 82: 86 };
export const frozen = (code, temp) => (temp < -2 && SNOW[code]) || code;

/** Lay the institute's rows over the base forecast and cut it into the place's own days. */
export function assemble(p, base, direct, now = nowSec()) {
  const over = densify(direct?.rows || []);
  const rows = new Map((base?.rows || []).map(r => [r.t, r]));
  for (const [t, o] of over) {
    const b = rows.get(t), r = { ...(b || Object.fromEntries(FIELDS.map(f => [f, null]))), t };
    for (const k in o) if (o[k] != null) r[k] = o[k];
    if (o.feels == null) r.feels = b?.feels != null && b.temp != null ? o.temp + (b.feels - b.temp) : o.temp;
    r.code = frozen(r.code, r.temp);
    rows.set(t, r);
  }
  const today = dateKey(now, p.tz), byDay = new Map();
  for (const r of [...rows.values()].sort((a, b) => a.t - b.t)) {
    if (r.temp == null) continue;
    const k = dateKey(r.t, p.tz);
    if (k < today) continue;
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(r);
  }
  const days = [], hours = [];
  for (const [key, hs] of byDay) {
    // A partial last day would show a wrong high or low.
    if (days.length >= 10 || (key !== today && hs.length < 20)) break;
    hours.push(...hs);
    const temps = hs.flatMap(h => [h.temp, h.hi, h.lo]).filter(v => v != null), max = f => { const v = hs.map(h => h[f]).filter(v => v != null); return v.length ? Math.max(...v) : null; };
    const awake = hs.filter(h => { const x = localHour(h.t, p.tz); return x >= 7 && x < 21; });
    const midnight = hs[0].t - localHour(hs[0].t, p.tz) * H - ((hs[0].t + 0) % H), o = direct?.daily?.[key];
    days.push({
      key, t: midnight + 12 * H, hi: o?.hi ?? Math.max(...temps), lo: o?.lo ?? Math.min(...temps), code: o?.code ?? dayCode(awake.length ? awake : hs), text: o?.text || '',
      rain: hs.reduce((s, h) => s + (h.rain || 0), 0), pop: max('pop'), uv: max('uv'), wind: max('wind'), ...sunTimes(midnight, midnight + 24 * H, p.lat, p.lon),
    });
  }
  if (!hours.length) throw new Error('No forecast for this place');
  return { days, hours: hours.map(r => { const o = { t: r.t }; for (const f of FIELDS) o[f] = r[f] == null ? null : Math.round(r[f] * 10) / 10; return o; }), directEnd: over.size ? Math.max(...over.keys()) : null };
}

export async function fetchWeather(p, prev) {
  const inst = instituteFor(p.cc), now = nowSec();
  const [b, d] = await Promise.allSettled([openMeteo(p, inst?.model), inst?.direct ? inst.direct(p, prev?.ctx) : null]);
  const base = b.status === 'fulfilled' ? b.value : null, direct = d.status === 'fulfilled' ? d.value : null;
  if (!base && !direct?.rows?.length) throw b.reason;
  const { days, hours, directEnd } = assemble(p, base, direct, now);
  const last = hours.at(-1).t;
  let src;
  if (direct) src = { kind: 'direct', name: inst.name, short: inst.short, via: inst.via || '', until: !direct.note && directEnd && directEnd < last - 6 * H ? directEnd : null, note: direct.note || '' };
  else if (inst?.model && base?.end) {
    const end = Math.min(base.end, inst.own ? now + inst.own * H : Infinity);
    src = { kind: 'model', name: inst.name, short: inst.short, via: 'Open-Meteo', until: end < last - 6 * H ? end : null, note: inst.direct ? `${inst.short}’s own service didn’t respond, so this is its forecast model.` : '' };
  } else src = { kind: 'global', name: 'Global models', short: 'Global models', via: 'Open-Meteo', until: null, note: inst ? `${inst.name} isn’t sending data right now, so this is a blend of global forecast models.` : 'This country’s weather service has no open feed this app can use, so this is a blend of global forecast models.' };
  return { id: p.id, at: now, days, hours, src, obs: direct?.obs || null, alerts: (direct?.alerts || []).filter(a => a.title).slice(0, 8), ctx: direct?.ctx || prev?.ctx || null };
}

/** Conditions at `now`, read off the saved forecast so it stays right between refreshes and offline. */
export function currentFrom(w, now = nowSec()) {
  if (w.base) { const c = currentFrom(w.base, now); return c && { ...c, real: c.temp, temp: c.feels ?? c.temp }; } // feels-like view
  const i = w.hours.findLastIndex(h => h.t <= now), a = w.hours[Math.max(i, 0)], b = w.hours[i + 1];
  if (!a || now - a.t > 2 * H) return null;
  const r = { ...a }, k = Math.min(1, Math.max(0, (now - a.t) / H));
  if (b) for (const f of LERP) if (a[f] != null && b[f] != null) r[f] = a[f] + (b[f] - a[f]) * k;
  if (w.obs && now - w.obs.t < 5400) {
    const delta = r.feels != null && w.obs.temp != null ? r.feels - r.temp : 0;
    for (const f in w.obs) if (f !== 't' && w.obs[f] != null) r[f] = w.obs[f];
    r.feels = r.temp + delta;
    r.observed = true;
  }
  return r;
}

// ---------- finding places ----------

const zoneFor = async (lat, lon) => (await request(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=1&daily=weather_code`)).timezone;

/** Towns and villages worldwide (GeoNames, via Open-Meteo). */
export async function searchPlaces(q) {
  const j = await request(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=20&language=en`);
  return (j.results || []).filter(r => r.timezone).map(r => ({ id: `g${r.id}`, name: r.name, region: [...new Set([r.admin2, r.admin1, r.country])].filter(x => x && x !== r.name).join(', '), cc: r.country_code || '', lat: r.latitude, lon: r.longitude, tz: r.timezone }));
}
const osm = r => {
  const a = r.address || {}, name = r.name || a.hamlet || a.village || a.town || a.suburb || a.city || a.municipality || a.county || 'Pinned place';
  return { id: `o${(+r.lat).toFixed(3)},${(+r.lon).toFixed(3)}`, name, region: [...new Set([a.county, a.state, a.country])].filter(x => x && x !== name).join(', '), cc: (a.country_code || '').toUpperCase(), lat: +r.lat, lon: +r.lon, tz: null };
};
/** Wider search for hamlets and localities. Only on request: OpenStreetMap doesn't allow search-as-you-type. */
export async function searchWider(q) {
  return (await request(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&accept-language=en&limit=15&q=${encodeURIComponent(q)}`)).map(osm)
    .filter((p, i, all) => all.findIndex(o => o.name === p.name && o.region === p.region) === i);
}
export async function placeAt(lat, lon) {
  const r = await request(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&accept-language=en&zoom=14&lat=${lat}&lon=${lon}`).catch(() => ({}));
  return withZone({ ...osm({ ...r, lat, lon }) });
}
export async function withZone(p) { return p.tz ? p : { ...p, tz: await zoneFor(p.lat, p.lon) }; }
