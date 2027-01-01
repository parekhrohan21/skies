import * as db from './store.js';
import { fetchWeather, currentFrom, searchPlaces, searchWider, placeAt, withZone } from './sources.js';
import { clock, hourLabel, weekday, dateLabel, dateKey, difference, ago, nowSec, deviceZone } from './time.js';
import { sunAltitude, isDay, skyColors, materialColors } from './sky.js';
import { condition, weatherIcon, ui } from './icons.js';
import { createScene } from './scene.js';
import { widgetData } from './widget-data.js';
import { feelsView } from './feels.js';
import { findSights, loadSight } from './landmarks.js';
import { sharePicture } from './widget-share.js';
import { findUpdate } from './update.js';
import { VERSION } from './version.js';
import { move, positions, settle, grow, shrink, ripple, count } from './motion.js';

const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const home = $('#home'), detail = $('#detail'), pager = $('#pager'), bar = $('#bar'), sheet = $('#sheet'), toastEl = $('#toast');
const scene = createScene($('#scene'));
const FRESH = 30 * 60;

let S, editing = false, open = null; // open = { ids, i } while the forecast is showing
/** The forecast as shown: real temperatures, or feels-like ones when that's switched on. */
const shown = id => { const w = weather.get(id); return w && S.units.feels ? feelsView(w, S.places[id]) : w; };
const weather = new Map(), status = new Map(), picked = new Map(); // picked: day chosen on a forecast page

// ---------- units ----------
const deg = c => (c == null ? '–' : `${Math.round(S.units.temp === 'f' ? c * 1.8 + 32 : c) || 0}°`);
const speed = k => (k == null ? '–' : Math.round(S.units.wind === 'mph' ? k / 1.609344 : S.units.wind === 'ms' ? k / 3.6 : k));
const speedUnit = () => ({ kmh: 'km/h', mph: 'mph', ms: 'm/s' })[S.units.wind];
const rainAmt = mm => (S.units.temp === 'f' ? `${(mm / 25.4).toFixed(mm < 2.54 ? 2 : 1)}<small> in</small>` : `${mm < 10 ? Math.round(mm * 10) / 10 : Math.round(mm)}<small> mm</small>`);
const time = (t, tz) => clock(t, tz, S.units.h24);
const activeList = () => S.lists.find(l => l.id === S.active) || S.lists[0];
const listsWith = id => S.lists.filter(l => l.places.includes(id));

/** The look: 'glass' or 'material'. Settings switches it, css/material.css holds the Material styles. */
const material = () => S.units.design === 'material';
function applyDesign() { document.documentElement.classList.toggle('material', material()); }
function changeDesign() {
  const paintAll = () => { applyDesign(); ambient(); $$('.card', home).forEach(fillCard); };
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(paintAll); else paintAll();
}
/** Glass strength: 0 is clear, 100 is nearly solid. */
function applyGlass() { document.documentElement.style.setProperty('--g', (S.units.glass ?? 40) / 100); }

// ---------- Android widgets: hand over the place list and the forecasts they show ----------
const droid = window.SkiesAndroid;
function shareCatalog() { droid?.catalog?.(JSON.stringify(S.lists.flatMap(l => l.places.map(id => ({ id, name: S.places[id].name, region: S.places[id].region, list: l.name }))))); }
async function shareWeather(only) {
  if (!droid?.widgetPlaces) return;
  const ids = JSON.parse(droid.widgetPlaces()).filter(id => !only || id === only);
  await loadSaved(ids.filter(id => S.places[id]));
  for (const id of ids) { const p = S.places[id], w = shown(id), d = p && w && widgetData(p, w, S.units); if (d || !p) droid.publish(id, d ? JSON.stringify(d) : ''); if (p) shareSight(id); }
}

async function shareSight(id) {
  if (!droid?.picture || !JSON.parse(droid.widgetPlaces()).includes(id)) return;
  const s = S.units.sights === false ? null : sights.get(id)?.pic ? sights.get(id) : await db.get('kv', `sight:${id}`).catch(() => null);
  sharePicture(droid, id, s?.pic).catch(() => {});
}

async function save() {
  shareCatalog(); shareWeather();
  try { await db.put('kv', 'state', S); } catch { toast('Couldn’t save to this device. Storage may be full or blocked.'); }
}

// ---------- fetching: visible places only, a few at a time ----------
const queue = []; let busy = 0, pausedUntil = 0;
function want(id, force) {
  const w = weather.get(id), st = status.get(id);
  if (!S.places[id] || st === 'loading') return;
  if (!force && ((w && nowSec() - w.at < FRESH) || (st?.failed && nowSec() - st.failed < 60))) return;
  status.set(id, 'loading'); queue.push(id); pump();
}
function pump() {
  const wait = pausedUntil - Date.now();
  if (wait > 0) return void setTimeout(pump, wait + 50);
  while (busy < 4 && queue.length) {
    const id = queue.shift(), p = S.places[id];
    if (!p) { status.delete(id); continue; }
    busy++;
    fetchWeather(p, weather.get(id)).then(w => { weather.set(id, w); status.delete(id); db.put('weather', id, w).catch(() => {}); shareWeather(id); }, e => {
      if (e?.status === 429 && pausedUntil < Date.now()) pausedUntil = Date.now() + 20000;
      if (e?.status === 429) queue.push(id); else status.set(id, { failed: nowSec() });
    }).finally(() => { busy--; paint(id); pump(); });
  }
  spinner();
}
function spinner() { const b = $('[data-do=refresh]'); if (b) b.classList.toggle('spin', busy > 0); }
function paint(id) {
  if (!S.places[id]) return;
  const card = $(`.card[data-id="${CSS.escape(id)}"]`, home);
  if (card && !editing) fillCard(card);
  if (id === activeList().places[0]) ambient();
  const page = $(`.page[data-id="${CSS.escape(id)}"]`, pager);
  if (page?.dataset.on) fillPage(page);
  if (open && open.ids[open.i] === id) setSky(id);
}
const loadSaved = async ids => { await Promise.all(ids.filter(id => !weather.has(id)).map(async id => { const w = await db.get('weather', id).catch(() => null); if (w) weather.set(id, w); })); };

// ---------- landmark backgrounds: found once per place, then kept on this device ----------
const sights = new Map(), hunting = new Set(); // sights: what's saved for a place, plus a url while it's in memory
async function sight(id) {
  const p = S.places[id]; if (!p || S.units.sights === false || hunting.has(id)) return;
  let s = sights.get(id); if (s && (s.url || nowSec() - s.at < 86400)) return;
  hunting.add(id);
  try {
    s ??= await db.get('kv', `sight:${id}`).catch(() => null);
    if (!s || (!s.pic && nowSec() - s.at > 30 * 86400)) {
      const list = await findSights(p); s = { at: nowSec(), list, n: 0 };
      while (s.n < list.length && !s.pic) await loadSight(list, s.n).then(x => { s.pic = x; }, e => { if (++s.n >= list.length) throw e; });
      if (S.places[id]) await db.put('kv', `sight:${id}`, s).catch(() => {});
    }
    keepSight(id, s);
  } catch { sights.set(id, { at: nowSec() - 86400 + 180 }); /* the sky still works alone: try again in three minutes */ }
  hunting.delete(id);
}
function keepSight(id, s) {
  if (!S.places[id]) return;
  const old = sights.get(id)?.url; if (old) URL.revokeObjectURL(old);
  sights.set(id, { ...s, url: s.pic && URL.createObjectURL(s.pic.blob) }); paint(id); shareSight(id);
}
/** Shows the next photo when the first isn't a good one. */
async function nextSight(id) {
  const s = sights.get(id); if (!s?.pic || s.list.length < 2 || hunting.has(id)) return;
  hunting.add(id); toast('Getting another photo…');
  try { const n = (s.n + 1) % s.list.length, { url, ...rest } = s, next = { ...rest, n, pic: await loadSight(s.list, n) }; await db.put('kv', `sight:${id}`, next).catch(() => {}); keepSight(id, next); toast(`Now showing ${next.pic.name}`); }
  catch { toast('Couldn’t get another photo. Check your connection and try again.'); }
  hunting.delete(id);
}
const sightUrl = id => (S.units.sights === false ? null : sights.get(id)?.url);
function sightClass(el, id, day) { const u = sightUrl(id); if (!u) { el.style.removeProperty('--sight'); return ''; } el.style.setProperty('--sight', `url("${u}")`); el.style.setProperty('--at', sights.get(id).pic.tall ? '12%' : '50%'); return day ? ' sight' : ' sight dark'; }
function sightCredit(id) {
  const s = sightUrl(id) && sights.get(id); if (!s) return '';
  return `<section class="box src"><h3>In the background</h3><b>${esc(s.pic.name)}</b><p>Photo by ${esc(s.pic.by)}, ${esc(s.pic.licence)}, recoloured. <a href="${esc(s.pic.page)}" target="_blank" rel="noopener">See the original</a></p>${s.list.length > 1 ? '<button class="btn quiet" data-photo>Try another photo</button>' : ''}</section>`;
}

const seen = new Set();
const cardWatch = new IntersectionObserver(es => es.forEach(async e => {
  const id = e.target.dataset.id;
  if (!e.isIntersecting) return void seen.delete(id);
  seen.add(id);
  await loadSaved([id]); paint(id); want(id); sight(id);
}), { rootMargin: '300px' });

// ---------- home ----------
function renderHome(side = 0) {
  const before = positions($$('.card', home));
  const l = activeList(), scroll = $('.lists')?.scrollLeft || 0;
  cardWatch.disconnect(); seen.clear();
  home.className = editing ? 'edit' : '';
  home.innerHTML = `<header class="top"><h1>Weather</h1>${editing ? '<button class="glass txt" data-do="edit">Done</button>' : `
    ${l.places.length ? '<button class="glass txt" data-do="edit">Edit</button>' : ''}<div class="glass group">${l.places.length ? `<button class="ib" data-do="refresh" aria-label="Refresh">${ui('refresh')}</button>` : ''}<button class="ib" data-do="settings" aria-label="Settings">${ui('gear')}</button></div>`}</header>
    <nav class="lists" aria-label="Lists">${S.lists.map(x => `<button class="chip" data-list="${x.id}" aria-pressed="${x === l}"><span>${esc(x.name)}</span><small>${x.places.length}</small></button>`).join('')}
    </nav>
    ${l.places.length ? `<ul class="cards">${l.places.map(id => (editing ? editRow(S.places[id]) : `<li class="card wait" data-id="${esc(id)}"></li>`)).join('')}</ul>` : `<div class="empty">${weatherIcon(2)}<h2>No places in ${esc(l.name)}</h2><p>Add anywhere from a capital city to a small village. There’s no limit.</p>
      <button class="btn" data-do="search">${ui('plus')}Add a place</button><button class="btn quiet glass" data-do="here">${ui('pin')}Use my location</button></div>`}
    ${l.places.length ? `<p class="foot">Time differences are from your time, ${esc(deviceZone().split('/').pop().replace(/_/g, ' '))}.</p>` : ''}
    ${updateLine()}
    <div class="dock"><button class="glass find" data-do="search">${ui('search')}<span>Search or add a place</span></button><button class="glass ib big" data-do="lists" aria-label="Manage lists">${ui('folder')}</button></div>`;
  ambient(); $('.lists').scrollLeft = scroll;
  if (!editing) for (const c of $$('.card', home)) { fillCard(c); cardWatch.observe(c); }
  if (!open) settle(before, $$('.card', home), side);
  spinner();
}
const editRow = p => `<li class="card" data-id="${esc(p.id)}"><button class="ib red" data-remove="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">${ui('trash')}</button>
  <div class="mid"><b>${esc(p.name)}</b><small>${esc(p.region)}</small></div>
  <button class="ib" data-member="${esc(p.id)}" aria-label="Choose lists for ${esc(p.name)}">${ui('folder')}</button>
  <button class="ib grip" data-grip aria-label="Reorder ${esc(p.name)}. Use the up and down arrow keys.">${ui('grip')}</button></li>`;

const whenText = (p, now) => { const d = difference(now, p.tz); return `${time(now, p.tz)}${d.day ? ` ${d.day.toLowerCase()}` : ''} · ${d.min ? d.text : 'Same as you'}`; };
/** Colours an element with the sky. In Material the sky becomes one flat tone, and `scope` gets the palette made from it. */
function paintSky(el, p, c, now, scope, flat = 'card') {
  const alt = p ? sunAltitude(now, p.lat, p.lon) : -18;
  let cols = skyColors(alt, c?.code ?? 1, c?.cloud ?? 0);
  if (material()) {
    const m = materialColors(cols, alt > -0.833); cols = [m[flat], m[flat], m[flat]];
    if (scope) for (const k in m) scope.style.setProperty(`--m-${k}`, m[k]);
  }
  cols.forEach((v, i) => el.style.setProperty(['--a', '--b', '--c'][i], v));
}
/** The home screen glows with the sky of the first place in the list. */
function ambient() { const p = S.places[activeList().places[0]], w = p && weather.get(p.id), now = nowSec(); if (p || material()) paintSky($('#ambient'), p, w && currentFrom(w, now), now, document.documentElement, 'surface'); else ['--a', '--b', '--c'].forEach(v => $('#ambient').style.removeProperty(v)); }
function fillCard(li) {
  const id = li.dataset.id, p = S.places[id], w = shown(id), st = status.get(id), now = nowSec(), c = w && currentFrom(w, now), day = isDay(now, p.lat, p.lon);
  const today = todayRange(w, p, now, c), alert = w?.alerts.find(a => !a.until || a.until > now);
  const wx = c?.code, fall = (wx >= 71 && wx <= 77) || wx === 85 || wx === 86 ? ' snow' : wx >= 51 ? ' rain' : !day && wx < 3 ? ' stars' : '';
  const wasWaiting = !!li._html && li.classList.contains('wait'), hadSight = li.classList.contains('sight');
  li.className = `card${c ? fall : ' wait'}${c ? sightClass(li, id, day) : ''}`;
  if (c) paintSky(li, p, c, now);
  const line = c ? `${alert ? `<span class="warn">${ui('alert')}</span>${esc(cap(alert.title))}` : condition(c.code, day)}` : st?.failed ? 'Couldn’t load. Tap to try again.' : w ? 'Saved forecast has run out' : 'Loading…';
  const html = `<button class="open" data-open="${esc(id)}"><span class="n">${esc(p.name)}</span><span class="d num"><small>${esc(p.region.split(', ').slice(-2).join(', '))}</small>${whenText(p, now)}</span><span class="t">${c ? `${deg(c.temp)}${S.units.feels ? '<small>Feels like</small>' : ''}` : ''}</span><span class="c">${line}</span><span class="h num">${today && c ? `H:${deg(today.hi)}  L:${deg(today.lo)}` : ''}</span></button><i class="pic"></i>`;
  if (li._html !== html) { const f = li.contains(document.activeElement); li.innerHTML = li._html = html; if (f) li.firstChild.focus({ preventScroll: true }); if (c && wasWaiting) move(li.firstChild, [{ opacity: .2 }, { opacity: 1 }], 350); }
  if (!hadSight && li.classList.contains('sight') && !wasWaiting && seen.has(id)) move($('.pic', li), [{ opacity: 0 }, {}], 700);
}

// ---------- reordering, by drag or arrow keys ----------
home.addEventListener('pointerdown', e => {
  const grip = e.target.closest('[data-grip]'); if (!grip) return;
  e.preventDefault(); grip.focus({ preventScroll: true });
  const li = grip.closest('li'); let y = e.clientY, startY = y + scrollY, raf;
  li.classList.add('drag'); grip.setPointerCapture(e.pointerId);
  const step = () => {
    if (y < 110) scrollBy(0, -9); else if (y > innerHeight - 90) scrollBy(0, 9);
    const at = () => { li.style.transform = `translateY(${y + scrollY - startY}px)`; };
    at();
    for (const [sib, dir] of [[li.previousElementSibling, -1], [li.nextElementSibling, 1]]) {
      if (!sib || sib.getAnimations().length) continue;
      const a = li.getBoundingClientRect(), b = sib.getBoundingClientRect();
      if (dir < 0 ? a.top < b.top + b.height / 2 : a.bottom > b.top + b.height / 2) { const before = li.offsetTop, was = sib.offsetTop; dir < 0 ? sib.before(li) : sib.after(li); startY += li.offsetTop - before; at(); move(sib, [{ transform: `translateY(${was - sib.offsetTop}px)` }, { transform: 'none' }], 200); break; }
    }
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  const move = ev => { y = ev.clientY; };
  // Moving the row in the page can drop pointer capture, so listen on the window.
  const end = () => { cancelAnimationFrame(raf); removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); const from = li.style.transform; li.classList.remove('drag'); li.style.transform = ''; if (from) move(li, [{ transform: `${from} scale(1.02)` }, { transform: 'none' }], 260); keepOrder(); };
  addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
});
home.addEventListener('keydown', e => {
  const g = e.target.closest('[data-grip]'); if (!g || !/^Arrow(Up|Down)$/.test(e.key)) return;
  e.preventDefault(); const li = g.closest('li');
  e.key === 'ArrowUp' ? li.previousElementSibling?.before(li) : li.nextElementSibling?.after(li);
  g.focus(); keepOrder();
});
function keepOrder() { activeList().places = $$('.card', home).map(c => c.dataset.id); save(); }

// ---------- forecast pages ----------
const pageWatch = new IntersectionObserver(es => es.forEach(async e => {
  const el = e.target;
  if (!e.isIntersecting) { delete el.dataset.on; el.innerHTML = ''; return; }
  el.dataset.on = 1; await loadSaved([el.dataset.id]); if (el.dataset.on) { fillPage(el); want(el.dataset.id); sight(el.dataset.id); }
}), { root: pager, rootMargin: '0px 100%' });

function openDetail(id) {
  const ids = [...activeList().places]; open = { ids, i: Math.max(0, ids.indexOf(id)) }; picked.clear();
  const card = $(`.card[data-id="${CSS.escape(id)}"]`, home)?.getBoundingClientRect();
  detail.hidden = false; detail.inert = false; document.body.style.overflow = 'hidden'; home.inert = true;
  pageWatch.disconnect();
  pager.innerHTML = ids.map(x => `<article class="page" data-id="${esc(x)}" aria-label="${esc(S.places[x].name)}"></article>`).join('');
  pager.scrollLeft = open.i * pager.clientWidth;
  $$('.page', pager).forEach(p => pageWatch.observe(p));
  history.pushState({ detail: 1 }, ''); renderBar(); setSky(id); $('[data-do=back]', bar).focus({ preventScroll: true });
  grow(detail, card, pager, bar);
}
function closeDetail() {
  const id = open?.ids[open.i]; open = null; detail.inert = true; home.inert = false; document.body.style.overflow = '';
  const c = id && $(`.card[data-id="${CSS.escape(id)}"]`, home); c?.scrollIntoView({ block: 'nearest' }); c?.firstChild?.focus({ preventScroll: true });
  shrink(detail, c?.getBoundingClientRect(), pager, () => { if (open) return; detail.hidden = true; scene.stop(); pageWatch.disconnect(); pager.innerHTML = ''; });
}
addEventListener('popstate', () => { if (sheet.open) sheet.close(); if (open) closeDetail(); });
function go(i, smooth = true) { if (open && i >= 0 && i < open.ids.length) pager.scrollTo({ left: i * pager.clientWidth, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' }); }
pager.addEventListener('scroll', () => { if (!open) return; const i = Math.round(pager.scrollLeft / pager.clientWidth); if (i !== open.i && open.ids[i]) { open.i = i; renderBar(); setSky(open.ids[i]); } }, { passive: true });
let lastW = innerWidth; addEventListener('resize', () => { if (open && innerWidth !== lastW) go(open.i, false); lastW = innerWidth; });
addEventListener('keydown', e => { if (!open || sheet.open) return; if (e.key === 'ArrowLeft') go(open.i - 1); else if (e.key === 'ArrowRight') go(open.i + 1); else if (e.key === 'Escape') history.back(); });

function renderBar() {
  const { i, ids } = open, had = bar.contains(document.activeElement) ? document.activeElement.dataset.do : null;
  bar.innerHTML = `<button class="glass ib big" data-do="member-open" aria-label="Choose lists for this place">${ui('folder')}</button><div class="pos${ids.length > 1 ? ' glass' : ''}">${ids.length > 1 ? `<button class="ib" data-do="prev" aria-label="Previous place" ${i ? '' : 'disabled'}>${ui('back')}</button><span class="num">${i + 1} of ${ids.length}</span><button class="ib" data-do="next" aria-label="Next place" ${i < ids.length - 1 ? '' : 'disabled'}>${ui('next')}</button>` : ''}</div><button class="glass ib big" data-do="back" aria-label="All places">${ui('list')}</button>`;
  if (had) $(`[data-do="${had}"]`, bar)?.focus({ preventScroll: true });
}
function setSky(id) {
  const p = S.places[id], w = weather.get(id), now = nowSec(), c = w && currentFrom(w, now), alt = sunAltitude(now, p.lat, p.lon);
  paintSky($('#sky'), p, c, now, detail);
  const L = $('#sight'), had = L.style.getPropertyValue('--sight'); L.className = sightClass(L, id, alt > -4); if (L.className && had !== L.style.getPropertyValue('--sight')) move(L, [{ opacity: 0 }, {}], 500);
  scene.show({ code: c?.code ?? 0, alt: Math.round(alt), cloud: Math.round((c?.cloud ?? 0) / 20) * 20, wind: Math.round((c?.wind ?? 0) / 10) * 10 });
}

const tempColor = c => { const s = [[-15, 268, 70], [0, 212, 72], [10, 178, 55], [18, 95, 52], [25, 47, 90], [32, 26, 92], [40, 4, 82]]; let i = s.findIndex(x => x[0] > c); if (i < 0) i = s.length - 1; if (!i) i = 1; const [a, b] = [s[i - 1], s[i]], k = Math.max(0, Math.min(1, (c - a[0]) / (b[0] - a[0]))); return `hsl(${a[1] + (b[1] - a[1]) * k} ${a[2] + (b[2] - a[2]) * k}% 60%)`; };
/** Today's high and low, widened if a live reading has already passed them. */
function todayRange(w, p, now, c) { const d = w?.days.find(d => d.key === dateKey(now, p.tz)); return d && { ...d, hi: Math.max(d.hi, c?.temp ?? d.hi), lo: Math.min(d.lo, c?.temp ?? d.lo) }; }
const pct = v => `${Math.round(v / 5) * 5}%`;

function outlook(w, p, now, c) {
  const next = w.hours.filter(h => h.t > now && h.t <= now + 24 * 3600), wet = h => h.code >= 51 && (h.pop == null || h.pop >= 35), at = t => `${hourLabel(t, p.tz, S.units.h24)}${dateKey(t, p.tz) !== dateKey(now, p.tz) ? ' tomorrow' : ''}`;
  const today = w.days.find(d => d.key === dateKey(now, p.tz)), windy = Math.max(...next.map(h => h.gust ?? 0));
  let s;
  if (c.code >= 51) { const dry = next.find((h, i) => !wet(h) && next[i + 1] && !wet(next[i + 1])); s = dry ? `${condition(c.code)} easing around ${at(dry.t)}.` : `${condition(c.code)} on and off for the next 24 hours.`; }
  else { const r = next.find(wet); s = r ? `${condition(r.code)} expected around ${at(r.t)}.` : 'No rain or snow expected in the next 24 hours.'; }
  if (windy >= 50) s += ` Gusts up to ${speed(windy)} ${speedUnit()}.`;
  return today?.text && w.src.short === 'HKO' ? esc(today.text) : s;
}
let mode = 'temp';
function hourStrip(w, p, now, key) {
  const day = key && w.days.find(d => d.key === key);
  const hs = day ? w.hours.filter(h => dateKey(h.t, p.tz) === key) : w.hours.filter(h => h.t > now - 3600 && h.t <= now + 24 * 3600);
  if (!hs.length) return '';
  const cell = {
    temp: (h, i) => `${weatherIcon(h.code, isDay(h.t, p.lat, p.lon))}<span class="p">${h.pop >= 15 ? pct(h.pop) : ''}</span><span class="num">${deg(!day && !i ? currentFrom(w, now)?.temp : h.temp)}</span>`,
    rain: h => `<span class="tube"><i style="height:${Math.max(0, Math.min(100, h.pop ?? 0))}%"></i></span><span class="p">${h.pop == null ? '' : pct(h.pop)}</span><span class="num sm">${h.rain > 0 ? rainAmt(h.rain) : '–'}</span>`,
    wind: h => `<svg class="wx" viewBox="0 0 32 32" aria-hidden="true">${h.dir == null ? '' : `<path transform="rotate(${h.dir + 180} 16 16)" d="M16 5l7 20-7-4.500L9 25z" fill="#fff"/>`}</svg><span class="p g">${h.gust == null ? '' : `${speed(h.gust)}`}</span><span class="num">${speed(h.wind)}</span>`,
  }[mode];
  const items = hs.map((h, i) => ({ t: h.t, html: `<div class="hr"><time>${!day && !i ? 'Now' : hourLabel(h.t, p.tz, S.units.h24)}</time>${cell(h, i)}</div>` }));
  if (mode === 'temp') for (const d of w.days) for (const [t, name, icon] of [[d.rise, 'Sunrise', 'up'], [d.set, 'Sunset', 'down']]) if (t && t > (day ? hs[0].t : now) && t < hs.at(-1).t) items.push({ t, html: `<div class="hr" style="flex-basis:72px"><time>${time(t, p.tz)}</time><svg class="wx" viewBox="0 0 32 32" aria-hidden="true"><path d="M8 22a8 8 0 0 1 16 0" fill="#ffd24a"/><path d="M4 25.500h24" stroke="#fff" stroke-width="2" stroke-linecap="round"/><path d="${icon === 'up' ? 'M16 11V4M13 7l3-3 3 3' : 'M16 4v7M13 8l3 3 3-3'}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="p"></span><span>${name}</span></div>` });
  return items.sort((a, b) => a.t - b.t).map(x => x.html).join('');
}
/** The three facts most worth knowing in the next day. */
function highlights(w, p, now) {
  const next = w.hours.filter(h => h.t > now - 3600 && h.t <= now + 24 * 3600), top = f => next.reduce((a, b) => ((b[f] ?? -1) > (a[f] ?? -1) ? b : a), next[0]);
  const rain = top('pop'), gust = top('gust'), uv = top('uv'), at = h => (h.t <= now ? 'now' : `at ${hourLabel(h.t, p.tz, S.units.h24)}`);
  const sun = w.days.flatMap(d => [['rise', 'Sunrise', d.rise], ['set', 'Sunset', d.set]]).filter(x => x[2] > now).sort((a, b) => a[2] - b[2])[0];
  const out = [
    { s: (rain.pop ?? 0) / 100, i: 'rain', n: 'Rain', v: pct(rain.pop ?? 0), d: at(rain), show: rain.pop >= 20 },
    { s: (gust.gust ?? 0) / 70, i: 'wind', n: 'Gusts', v: `${speed(gust.gust)}<small> ${speedUnit()}</small>`, d: at(gust), show: gust.gust != null },
    { s: (uv.uv ?? 0) / 9, i: 'sun', n: 'UV peak', v: Math.round(uv.uv ?? 0), d: at(uv), show: uv.uv >= 1 },
    sun && { s: 0.3, i: sun[0], n: sun[1], v: time(sun[2], p.tz).replace(/ (AM|PM)/, '<small> $1</small>'), d: dateKey(sun[2], p.tz) === dateKey(now, p.tz) ? 'today' : 'tomorrow', show: true },
  ].filter(x => x?.show).sort((a, b) => b.s - a.s).slice(0, 3);
  return out.map(x => `<div class="hi3">${ui(x.i)}<span>${x.n}</span><b class="num">${x.v}</b><small>${x.d}</small></div>`).join('');
}
function sunArc(p, d, now) {
  const start = d.t - 12 * 3600, X = t => ((t - start) / 86400) * 300, alts = [...Array(49)].map((_, i) => sunAltitude(start + i * 1800, p.lat, p.lon)), hi = Math.max(...alts, 6), lo = Math.min(...alts, -6), Y = a => 8 + ((hi - a) / (hi - lo)) * 64;
  const a = sunAltitude(now, p.lat, p.lon), path = alts.map((v, i) => `${i ? 'L' : 'M'}${((i / 48) * 300).toFixed(1)} ${Y(v).toFixed(1)}`).join('');
  return `<svg class="arc" viewBox="0 0 300 80" aria-hidden="true"><path d="${path}" fill="none" stroke="#ffffff70" stroke-width="3"/><path d="M0 ${Y(0)}H300" stroke="#ffffff66"/><circle cx="${X(now)}" cy="${Y(a)}" r="6.500" fill="${a > 0 ? '#ffd24a' : '#cfd8ea'}" stroke="#0a1224aa" stroke-width="2"/></svg>`;
}
const compass = d => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(d / 45) % 8];

function fillPage(el) {
  const id = el.dataset.id, p = S.places[id], w = shown(id), now = nowSec(), c = w && currentFrom(w, now), st = status.get(id), diff = difference(now, p.tz);
  const strip = $('.hrs', el)?.scrollLeft || 0, focus = el.contains(document.activeElement) ? document.activeElement.dataset.day : null, opened = $$('.al', el).map(d => d.open);
  const hero = `<header class="hero"><h2>${esc(p.name)}</h2><div class="reg">${esc(p.region)}</div>${c ? `<div class="hix">${weatherIcon(c.code, isDay(now, p.lat, p.lon))}</div><div class="big">${deg(c.temp)}</div><div class="cond">${condition(c.code, isDay(now, p.lat, p.lon))}</div>` : ''}
    ${c ? `<div class="hl num">H:${deg(todayRange(w, p, now, c)?.hi)}  L:${deg(todayRange(w, p, now, c)?.lo)}</div>` : ''}
    <div class="when num"><span>${time(now, p.tz)}, ${dateLabel(now, p.tz)}</span><span>${diff.min ? `${diff.text}${diff.min > 0 ? ' of you' : ' you'}` : diff.text}</span></div>
    ${c ? `<div class="seg mini feel" role="group" aria-label="Temperatures shown">${[[0, 'Actual'], [1, 'Feels like']].map(([v, t]) => `<button data-feel="${v}" aria-pressed="${!!S.units.feels === !!v}">${t}</button>`).join('')}</div>` : ''}</header>`;
  if (!c) {
    el.innerHTML = `<div class="in">${hero}<div class="box" style="text-align:center"><p>${st === 'loading' ? 'Getting the forecast…' : 'Couldn’t get the forecast. Check your connection and try again.'}</p>${st === 'loading' ? '' : `<button class="btn" style="margin-top:12px" data-retry="${esc(id)}">Try again</button>`}</div></div>`;
    return;
  }
  const days = w.days.filter(d => d.key >= dateKey(now, p.tz)).map((d, i) => (i ? d : todayRange(w, p, now, c) || d)), today = days[0], key = days.some(d => d.key === picked.get(id)) ? picked.get(id) : null, sel = days.find(d => d.key === key);
  const lo = Math.min(...days.map(d => d.lo)), hi = Math.max(...days.map(d => d.hi)), X = v => ((v - lo) / (hi - lo || 1)) * 100;
  const next24 = w.hours.filter(h => h.t > now - 3600 && h.t <= now + 23 * 3600), rain = next24.reduce((s, h) => s + (h.rain || 0), 0);
  const uvNow = c.uv ?? null, uvWord = v => (v < 3 ? 'Low' : v < 6 ? 'Moderate' : v < 8 ? 'High' : v < 11 ? 'Very high' : 'Extreme'), later = w.hours.find(h => h.t > now + 10000);
  const alt = S.units.feels ? c.real : c.feels, feels = Math.round(S.units.feels ? c.temp : c.feels) - Math.round(S.units.feels ? c.real : c.temp), trend = later?.pres != null && c.pres != null ? later.pres - c.pres : 0;
  const alerts = w.alerts.filter(a => !a.until || a.until > now);
  el.innerHTML = `<div class="in">${hero}
    ${now - w.at > 3 * 3600 ? `<p class="stale">Showing the forecast saved ${ago(w.at, now)}</p>` : ''}
    ${alerts.map((a, i) => `<details class="box al" ${opened[i] ? 'open' : ''}><summary>${ui('alert')}<span>${esc(cap(a.title))}<small>${a.until ? `Until ${weekday(a.until, p.tz)} ${time(a.until, p.tz)}, ` : ''}${esc(w.src.short)}</small></span></summary><p>${esc(a.text || 'No further details were sent with this alert.')}</p></details>`).join('')}
    <section class="box"><h3>Highlights</h3><p class="lead">${outlook(w, p, now, c)}</p><div class="his">${highlights(w, p, now)}</div></section>
    <section class="box" data-hours><div class="hd"><h3>${sel ? weekday(sel.t, p.tz, true) : `Next 24 hours${S.units.feels && mode === 'temp' ? ', feels like' : ''}`}</h3><div class="seg mini" role="group" aria-label="Hourly view">${[['temp', 'Temp'], ['rain', 'Rain'], ['wind', 'Wind']].map(([k, t]) => `<button data-mode="${k}" aria-pressed="${mode === k}">${t}</button>`).join('')}</div></div>${sel || mode === 'wind' ? `<p class="sum">${sel ? `${sel.text ? esc(sel.text) : condition(sel.code)}${sel.text ? '' : '.'} High ${deg(sel.hi)}, low ${deg(sel.lo)}.` : ''}${mode === 'wind' ? ` Speed in ${speedUnit()}, gusts in blue.` : ''}</p>` : ''}<div class="hrs" tabindex="0" role="group" aria-label="Hourly forecast">${hourStrip(w, p, now, key)}</div></section>
    <section class="box"><h3>${days.length}-day forecast${S.units.feels ? ', feels like' : ''}</h3>${days.map(d => `<button class="day num" data-day="${d.key}" aria-pressed="${d.key === key}" aria-label="${d === today ? 'Today' : dateLabel(d.t, p.tz)}: ${condition(d.code)}, high ${deg(d.hi)}, low ${deg(d.lo)}"><span>${d === today ? 'Today' : weekday(d.t, p.tz)}</span><span class="i">${weatherIcon(d.code)}${d.pop >= 20 && d.code >= 51 ? `<small>${pct(d.pop)}</small>` : ''}</span><span class="lo">${deg(d.lo)}</span><span class="rng"><i style="left:${X(d.lo)}%;right:${100 - X(d.hi)}%;background:linear-gradient(90deg,${tempColor(d.lo)},${tempColor(d.hi)})"></i>${d === today ? `<u style="left:${Math.max(2, Math.min(98, X(c.temp)))}%"></u>` : ''}</span><span class="hi">${deg(d.hi)}</span></button>`).join('')}</section>
    <div class="tiles">
      <section class="box tile"><h3>${S.units.feels ? 'Actual temperature' : 'Feels like'}</h3><strong>${deg(alt)}</strong><p>${S.units.feels ? (Math.abs(feels) < 2 ? 'Close to what it feels like.' : feels < 0 ? 'It feels colder than this.' : 'It feels warmer than this.') : Math.abs(feels) < 2 ? 'Close to the actual temperature.' : feels < 0 ? 'Colder than the actual temperature.' : 'Warmer than the actual temperature.'}</p></section>
      <section class="box tile"><h3>Rain and snow</h3><strong>${rainAmt(rain)}</strong><p>${rain < 0.1 ? 'None expected' : 'Expected'} in the next 24 hours.</p></section>
      <section class="box tile wide"><h3>Wind</h3><div class="wind"><dl><div><dt>Speed</dt><dd>${speed(c.wind)} ${speedUnit()}</dd></div><div><dt>Gusts</dt><dd>${speed(c.gust)} ${speedUnit()}</dd></div><div><dt>From</dt><dd>${c.dir == null ? '–' : `${compass(c.dir)} (${Math.round(c.dir)}°)`}</dd></div></dl>
        <svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="50" fill="none" stroke="#ffffff60" stroke-width="7" stroke-dasharray="1.500 3.736"/>${['N', 'E', 'S', 'W'].map((x, i) => `<text x="${[60, 97, 60, 23][i]}" y="${[29, 65, 101, 65][i]}" fill="#fff" font-size="13" font-weight="600" text-anchor="middle">${x}</text>`).join('')}${c.dir == null ? '' : `<g transform="rotate(${c.dir + 180} 60 60)"><path d="M60 88V38" stroke="#ffd24a" stroke-width="4" stroke-linecap="round"/><path d="M60 28l8 15H52z" fill="#ffd24a"/></g>`}</svg></div></section>
      <section class="box tile"><h3>UV index</h3><strong>${uvNow == null ? '–' : Math.round(uvNow)}</strong><p style="margin:0;padding:0;font-weight:600">${uvNow == null ? 'Not available' : uvWord(uvNow)}</p>${uvNow == null ? '' : `<div class="uvb"><u style="left:${Math.max(3, Math.min(97, (uvNow / 11) * 100))}%"></u></div>`}<p>${today.uv == null ? '' : `Today’s peak is ${Math.round(today.uv)}.`}</p></section>
      <section class="box tile"><h3>Humidity</h3><strong>${c.hum == null ? '–' : `${Math.round(c.hum)}%`}</strong><p>${c.dew == null ? '' : `The dew point is ${deg(c.dew)}.`}</p></section>
      <section class="box tile"><h3>Visibility</h3><strong>${c.vis == null ? '–' : S.units.wind === 'mph' ? `${Math.min(30, Math.round(c.vis / 1609))}<small> mi</small>` : `${c.vis < 5000 ? Math.round(c.vis / 100) / 10 : Math.min(50, Math.round(c.vis / 1000))}<small> km</small>`}</strong><p>${c.vis == null ? '' : c.vis < 1000 ? 'Very poor.' : c.vis < 5000 ? 'Limited.' : c.vis < 12000 ? 'Good.' : 'Clear views.'}</p></section>
      <section class="box tile"><h3>Pressure</h3><strong>${c.pres == null ? '–' : `${Math.round(c.pres)}<small> hPa</small>`}</strong><p>${trend > 1 ? 'Rising.' : trend < -1 ? 'Falling.' : 'Steady.'}</p></section>
      <section class="box tile wide"><h3>Sun</h3>${sunArc(p, today, now)}<p>${today.rise || today.set ? `Sunrise ${today.rise ? time(today.rise, p.tz) : '–'}, sunset ${today.set ? time(today.set, p.tz) : '–'}. All times are local.` : sunAltitude(today.t, p.lat, p.lon) > 0 ? 'The sun doesn’t set today.' : 'The sun doesn’t rise today.'}</p></section>
    </div>
    <section class="box src"><h3>Forecast from</h3><b>${esc(w.src.name)}</b><p>${{ direct: `Direct from the national service${w.src.via ? `, via ${w.src.via}` : ''}.`, model: 'The national service’s own forecast model, via Open-Meteo.', global: '' }[w.src.kind]} ${esc(w.src.note)}${w.src.until ? ` After ${weekday(w.src.until, p.tz, true)} it continues with global models.` : ''}</p><p>Updated ${ago(w.at, now)}.</p></section>${sightCredit(id)}</div>`;
  $('.hrs', el).scrollLeft = strip;
  if (focus) $(`[data-day="${focus}"]`, el)?.focus({ preventScroll: true });
}
pager.addEventListener('click', e => {
  const f = e.target.closest('[data-feel]'); if (f) { const pg = f.closest('.page'), top = pg.scrollTop; const big = () => parseInt($('.big', pg)?.textContent, 10), was = big(); S.units.feels = f.dataset.feel === '1'; save(); $$('.page', pager).forEach(x => x.dataset.on && fillPage(x)); pg.scrollTop = top; $$('.card', home).forEach(fillCard); count($('.big', pg), was, big(), v => `${v}°`); if (mode === 'temp') ripple($$('.hr .num', pg), 6); ripple($$('.day .lo, .day .hi, .hl', pg), 6); $(`[data-feel="${f.dataset.feel}"]`, pg).focus({ preventScroll: true }); return; }
  if (e.target.closest('[data-photo]')) return nextSight(e.target.closest('.page').dataset.id);
  const m = e.target.closest('[data-mode]'); if (m) { mode = m.dataset.mode; const pg = m.closest('.page'); fillPage(pg); ripple($$('.hr', pg)); $(`[data-mode=${mode}]`, pg).focus({ preventScroll: true }); return; }
  const d = e.target.closest('[data-day]'), r = e.target.closest('[data-retry]'), page = e.target.closest('.page');
  if (d) { const id = page.dataset.id, k = d.dataset.day, isToday = k === dateKey(nowSec(), S.places[id].tz); picked.set(id, picked.get(id) === k || isToday ? null : k); fillPage(page); $('.hrs', page).scrollLeft = 0; ripple($$('.hr', page)); const box = $('[data-hours]', page); if (box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); }
  if (r) { want(r.dataset.retry, true); fillPage(page); }
});

// ---------- sheets ----------
let sheetClick = null;
function showSheet(title, body, onClick, tall) {
  sheet.className = tall ? 'tall' : ''; sheetClick = onClick; sheet.setAttribute('aria-label', title);
  sheet.innerHTML = `<div class="sh"><h2>${esc(title)}</h2><button class="ib" data-close aria-label="Close">${ui('close')}</button></div><div class="sb">${body}</div>`;
  if (!sheet.open) sheet.showModal(); else move($('.sb', sheet), [{ opacity: 0, transform: 'translateX(18px)' }, { opacity: 1, transform: 'none' }], 260);
}
sheet.addEventListener('click', e => { if (e.target === sheet || e.target.closest('[data-close]')) return sheet.close(); sheetClick?.(e); });
sheet.addEventListener('close', () => { document.body.append(toastEl); setTimeout(() => { if (!sheet.open) sheet.innerHTML = ''; }, 400); renderHome(); if (open) $('[data-do=back]', bar)?.focus({ preventScroll: true }); });

let toastTimer;
function toast(msg, undo) {
  (sheet.open ? sheet : document.body).append(toastEl);
  toastEl.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>Undo</button>' : ''}`; toastEl.classList.add('on');
  if (undo) $('button', toastEl).onclick = e => { e.stopPropagation(); toastEl.classList.remove('on'); undo(); };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('on'), undo ? 7000 : 3500);
}
function snapshot() { const s = structuredClone({ lists: S.lists, places: S.places, active: S.active }); return after => () => { Object.assign(S, s); save(); after(); }; }
/** Forget places that are no longer in any list. */
function tidy() { const used = new Set(S.lists.flatMap(l => l.places)); for (const id in S.places) if (!used.has(id)) { delete S.places[id]; weather.delete(id); db.del('weather', id).catch(() => {}); const u = sights.get(id)?.url; if (u) URL.revokeObjectURL(u); sights.delete(id); db.del('kv', `sight:${id}`).catch(() => {}); } }

function addPlace(p, list = activeList()) { S.places[p.id] ??= p; if (!list.places.includes(p.id)) list.places.push(p.id); save(); want(p.id); }

function searchSheet() {
  let results = [], token = 0, timer, wide = false;
  const list = activeList();
  showSheet(`Add to ${list.name}`, `<input class="inp" type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="City, town, village or 51.5, -0.12" aria-label="Search for a place"><div class="acts"><button class="btn quiet" data-here>${ui('pin')}Use my location</button></div><div id="found" aria-live="polite" style="margin-top:12px"></div>`, async e => {
    if (e.target.closest('[data-here]')) return here(list);
    if (e.target.closest('[data-wide]')) { wide = true; return find(); }
    const go = e.target.closest('[data-saved]');
    if (go) { S.active = go.dataset.saved; save(); const id = go.dataset.id; sheet.close(); return openDetail(id); }
    const b = e.target.closest('[data-add]'); if (!b) return;
    const r = results[+b.dataset.add];
    if (list.places.includes(r.id)) { const back = snapshot(); list.places = list.places.filter(x => x !== r.id); tidy(); save(); toast(`Removed ${r.name}`, back(() => draw())); return draw(); }
    b.disabled = true;
    try { addPlace(await withZone(r), list); toast(`Added ${r.name} to ${list.name}`); } catch { toast(`Couldn’t add ${r.name}. Check your connection and try again.`); }
    draw();
  }, true);
  const input = $('.inp', sheet), found = $('#found', sheet); input.focus();
  const more = `<div class="acts"><button class="btn quiet" data-wide>${ui('search')}Search smaller places</button></div>`;
  function draw(note = '') {
    if (!found.isConnected) return;
    const q = input.value.trim().toLowerCase(), mine = q ? S.lists.flatMap(l => l.places.map(id => ({ l, p: S.places[id] }))).filter(x => `${x.p.name} ${x.p.region}`.toLowerCase().includes(q)).slice(0, 8) : [];
    found.innerHTML = `${mine.length ? `<h3>In your lists</h3>${mine.map(({ l, p }) => `<button class="row" data-saved="${l.id}" data-id="${esc(p.id)}"><span class="mid"><b>${esc(p.name)}</b><small>${esc(l.name)}</small></span><span class="go">Open</span></button>`).join('')}<h3>Everywhere</h3>` : ''}
      ${results.map((r, i) => { const on = list.places.includes(r.id); return `<div class="row"><div class="mid"><b>${esc(r.name)}</b><small>${esc(r.region)}${r.tz ? ` · ${time(nowSec(), r.tz)}` : ''}</small></div><button class="go" data-add="${i}" aria-label="${on ? 'Remove' : 'Add'} ${esc(r.name)}">${on ? `${ui('check')}Added` : `${ui('plus')}Add`}</button></div>`; }).join('')}
      ${note ? `<p style="padding:14px 0 4px">${note}</p>` : ''}${q.length > 1 && !wide && note !== 'Searching…' ? more : ''}`;
  }
  async function find() {
    const q = input.value.trim(), my = ++token;
    if (q.length < 2) { results = []; return draw(); }
    draw('Searching…');
    try {
      const at = q.match(/^(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)$/);
      const r = at && Math.abs(at[1]) <= 90 && Math.abs(at[2]) <= 180 ? [await placeAt(+at[1], +at[2])] : wide ? await searchWider(q) : await searchPlaces(q);
      if (my !== token) return;
      results = r; requestAnimationFrame(() => ripple($$('.row', found))); draw(r.length ? '' : wide ? 'Nothing found. Check the spelling, or enter coordinates like 51.5, -0.12.' : 'Nothing found with that name. Try a wider search.');
    } catch { if (my === token) { results = []; draw('Search isn’t working right now. Check your connection and try again.'); } }
  }
  input.addEventListener('input', () => { wide = false; clearTimeout(timer); timer = setTimeout(find, 280); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(timer); find(); input.blur(); } });
}

function here(list = activeList()) {
  if (!navigator.geolocation || !isSecureContext) return toast('Your browser only shares location with secure (https) sites. Search for your town instead.');
  toast('Finding your location…');
  navigator.geolocation.getCurrentPosition(async pos => {
    try { const p = await placeAt(+pos.coords.latitude.toFixed(3), +pos.coords.longitude.toFixed(3)); addPlace(p, list); sheet.open ? sheet.close() : renderHome(); toast(`Added ${p.name} to ${list.name}`); } catch { toast('Couldn’t look up your location. Try again or search for your town.'); }
  }, () => toast('Location is turned off for this app. Search for your town instead.'), { timeout: 12000, maximumAge: 300000 });
}

const nameForm = (value, label, button) => `<form class="rowf"><input class="inp" name="n" maxlength="60" value="${esc(value)}" placeholder="${label}" aria-label="${label}" autocomplete="off"><button class="btn">${button}</button></form>`;
function onName(fn) { $('form', sheet).addEventListener('submit', e => { e.preventDefault(); const v = e.target.n.value.trim(); if (v) fn(v); else e.target.n.focus(); }); }

function listsSheet() {
  showSheet('Lists', `${nameForm('', 'New list name', 'Create')}${S.lists.map((l, i) => `<div class="row"><button class="mid" style="text-align:left" data-pick="${l.id}"><b>${esc(l.name)}</b><small>${l.places.length} ${l.places.length === 1 ? 'place' : 'places'}</small></button>
    <button class="ib" data-up="${i}" aria-label="Move ${esc(l.name)} up" ${i ? '' : 'disabled'}>${ui('up')}</button><button class="ib" data-ren="${l.id}" aria-label="Rename ${esc(l.name)}">${ui('edit')}</button><button class="ib red" data-kill="${l.id}" aria-label="Delete ${esc(l.name)}" ${S.lists.length > 1 ? '' : 'disabled'}>${ui('trash')}</button></div>`).join('')}`, e => {
    const d = e.target.closest('button')?.dataset; if (!d) return;
    if (d.pick) { S.active = d.pick; save(); sheet.close(); }
    if (d.up) { const i = +d.up; S.lists.splice(i - 1, 0, S.lists.splice(i, 1)[0]); save(); listsSheet(); }
    if (d.ren) { const l = S.lists.find(x => x.id === d.ren); showSheet('Rename list', nameForm(l.name, 'List name', 'Save'), null); $('.inp', sheet).select(); onName(v => { l.name = v; save(); listsSheet(); }); }
    if (d.kill) { const back = snapshot(), l = S.lists.find(x => x.id === d.kill); S.lists = S.lists.filter(x => x !== l); if (S.active === l.id) S.active = S.lists[0].id; tidy(); save(); listsSheet(); toast(`Deleted ${l.name}`, back(() => (sheet.open ? listsSheet() : renderHome()))); }
  });
  onName(v => { const l = { id: db.newId(), name: v, places: [] }; S.lists.push(l); S.active = l.id; editing = false; save(); sheet.close(); requestAnimationFrame(() => $('.chip[aria-pressed=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' })); });
}

function memberSheet(id) {
  const p = S.places[id], draw = () => {
    showSheet(p.name, `<p>Choose which lists this place is in.</p>${S.lists.map(l => `<button class="row" role="checkbox" aria-checked="${l.places.includes(id)}" data-l="${l.id}"><span class="mid"><b>${esc(l.name)}</b></span><span class="box2">${ui('check')}</span></button>`).join('')}<h3>New list</h3>${nameForm('', 'New list name', 'Create')}`, e => {
      const b = e.target.closest('[data-l]'); if (!b) return;
      const l = S.lists.find(x => x.id === b.dataset.l);
      if (!l.places.includes(id)) l.places.push(id);
      else if (listsWith(id).length === 1) return toast('It needs to be in at least one list. To remove it, use Edit on the main screen.');
      else l.places = l.places.filter(x => x !== id);
      save(); draw(); $(`[data-l="${l.id}"]`, sheet).focus();
    });
    onName(v => { S.lists.push({ id: db.newId(), name: v, places: [id] }); save(); draw(); });
  };
  draw();
}

function settingsSheet() {
  const seg = (k, opts) => `<div class="seg">${opts.map(([v, t]) => `<button data-k="${k}" data-v="${v}" aria-pressed="${String(S.units[k] ?? { sights: true, design: 'glass' }[k] ?? false) === v}">${t}</button>`).join('')}</div>`;
  showSheet('Settings', `<h3>Design</h3>${seg('design', [['glass', 'Glass'], ['material', 'Material']])}<h3>Temperature</h3>${seg('temp', [['c', '°C'], ['f', '°F']])}<h3>Show temperatures as</h3>${seg('feels', [['false', 'Actual'], ['true', 'Feels like']])}<h3>Wind</h3>${seg('wind', [['kmh', 'km/h'], ['mph', 'mph'], ['ms', 'm/s']])}<h3>Clock</h3>${seg('h24', [['false', '12-hour'], ['true', '24-hour']])}
    <h3>Landmark backgrounds</h3>${seg('sights', [['true', 'On'], ['false', 'Off']])}<p>Photos come from Wikipedia and Wikimedia Commons and are saved on this device.</p>
    <div class="only-glass"><h3>Glass strength</h3><div class="slide"><span>Clear</span><input type="range" min="0" max="100" value="${S.units.glass ?? 40}" aria-label="Glass, from clear to tinted"><span>Tinted</span></div></div>
    ${droid?.addWidget ? `<h3>Home screen widgets</h3><p>Pick a size to add one. You can resize it later by touching and holding it.</p><div class="acts wid">${[['tiny', '1 × 1', 1, 1], ['square', '2 × 2', 2, 2], ['strip', '3 × 1', 3, 1], ['panel', '3 × 2', 3, 2]].map(([k, t, w, h]) => `<button data-widget="${k}" aria-label="Add a ${t} widget"><i style="width:${w * 18}px;height:${h * 18}px"></i>${t}</button>`).join('')}</div>` : ''}
    <h3>Backup</h3><p>Your lists are stored only on this device. Clearing browser data deletes them, so save a backup if they matter to you.</p><div class="acts"><button class="btn quiet" data-export>Save a backup</button><button class="btn quiet" data-import>Restore a backup</button></div><input type="file" accept="application/json,.json" hidden>
    <h3>Where the weather comes from</h3><p>Direct from NWS (US), MET Norway, SMHI (Sweden), DWD (Germany, via Bright Sky), FMI (Finland), Met Éireann (Ireland), Environment Canada and the Hong Kong Observatory.</p><p style="margin-top:8px">National forecast models via <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> (CC BY 4.0) for the UK, France, Netherlands, Denmark, Switzerland, Austria, Italy, Japan and China. Other countries use a blend of global models. Each forecast names its source.</p><p style="margin-top:8px">Place names from GeoNames and © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors.</p><p style="margin-top:8px">Landmarks from Wikipedia. Photos from Wikimedia Commons, credited at the bottom of each forecast.</p>${updateLine()}`, e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.k) { S.units[b.dataset.k] = /^(true|false)$/.test(b.dataset.v) ? b.dataset.v === 'true' : b.dataset.v; save(); $$(`[data-k=${b.dataset.k}]`, sheet).forEach(x => x.setAttribute('aria-pressed', x === b)); }
    if ('export' in b.dataset) { const text = JSON.stringify({ app: 'skies', lists: S.lists, places: S.places }, null, 1), name = `skies-backup-${dateKey(nowSec(), deviceZone())}.json`; if (window.SkiesAndroid) return SkiesAndroid.saveBackup(name, text); const a = document.createElement('a'), u = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); }
    if (b.dataset.widget && !droid.addWidget(b.dataset.widget)) toast('Your home screen doesn’t support this. Touch and hold it, then choose Widgets.');
    if (b.dataset.k === 'design') changeDesign();
    if (b.dataset.k === 'sights') shareWeather();
    if ('import' in b.dataset) $('[type=file]', sheet).click();
  });
  $('[type=range]', sheet).addEventListener('input', e => { S.units.glass = +e.target.value; applyGlass(); });
  $('[type=range]', sheet).addEventListener('change', save);
  $('[type=file]', sheet).addEventListener('change', async e => {
    try {
      const d = db.readBackup(await e.target.files[0].text()), back = snapshot();
      // Adds to what's here. Lists with the same name are merged, nothing is overwritten.
      S.places = { ...d.places, ...S.places };
      for (const l of d.lists) { const same = S.lists.find(x => x.name === l.name); if (same) same.places = [...new Set([...same.places, ...l.places])]; else S.lists.push({ id: db.newId(), ...l }); }
      tidy(); save(); sheet.close(); toast('Backup restored', back(renderHome));
    } catch { toast('That file isn’t a backup from this app.'); }
    e.target.value = '';
  });
}

// ---------- updates (Android app only: the web version updates itself) ----------
let update = { text: 'Check for updates' };
const updateInner = () => `<span>Skies ${esc(droid.version())}</span>${update.url ? `<a class="btn" href="${esc(update.url)}" target="_blank" rel="noopener">${update.text}</a>` : `<button class="btn quiet" data-update ${update.busy ? 'disabled' : ''}>${update.text}</button>`}`;
const updateLine = () => (droid?.version ? `<div class="upd" aria-live="polite">${updateInner()}</div>` : installLine());

// ---------- installing the web version ----------
let installer = null; // the browser's own install prompt, where it has one
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const onApple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installLine = () => `<div class="upd"><span>Skies ${VERSION}</span>${installed() || !(installer || onApple) ? '' : installer ? '<button class="btn quiet" data-install>Install Skies</button>' : '<span>To install Skies, tap Share, then Add to Home Screen.</span>'}</div>`;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; if (S && !editing) renderHome(); });
addEventListener('appinstalled', () => { installer = null; if (S && !editing) renderHome(); });
document.addEventListener('click', e => { if (e.target.closest('[data-install]') && installer) { installer.prompt(); installer = null; renderHome(); } });
document.addEventListener('click', async e => {
  if (!e.target.closest('[data-update]')) return;
  const show = u => { update = u; $$('.upd').forEach(x => { x.innerHTML = updateInner(); move(x.lastChild, [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], 260); }); };
  show({ text: 'Checking…', busy: true });
  try { const u = await findUpdate(droid.version()); show(u ? { url: u.url, text: `Download Skies ${esc(u.version)}` } : { text: 'You have the latest version' }); }
  catch { show({ text: 'Couldn’t check. Try again' }); }
});

// ---------- taps ----------
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || sheet.contains(b)) return;
  const d = b.dataset;
  if (d.open) { if (status.get(d.open)?.failed && !weather.has(d.open)) { want(d.open, true); return paint(d.open); } return openDetail(d.open); }
  if (d.list) { const at = id => S.lists.findIndex(l => l.id === id), side = Math.sign(at(d.list) - at(activeList().id)); S.active = d.list; save(); renderHome(side); $('.chip[aria-pressed=true]').scrollIntoView({ inline: 'nearest', block: 'nearest' }); return; }
  if (d.member) return memberSheet(d.member);
  if (d.remove) { const l = activeList(), back = snapshot(), name = S.places[d.remove].name; l.places = l.places.filter(x => x !== d.remove); if (!l.places.length) editing = false; tidy(); save(); renderHome(); return toast(`Removed ${name}`, back(renderHome)); }
  ({
    edit() { editing = !editing; renderHome(); }, settings: settingsSheet, lists: listsSheet, search: searchSheet, here: () => here(),
    refresh() { [...seen].forEach(id => want(id, true)); }, back: () => history.back(), prev: () => go(open.i - 1), next: () => go(open.i + 1), 'member-open': () => memberSheet(open.ids[open.i]),
  })[d.do]?.();
});

// ---------- clock: repaint on each minute, refetch what's on screen when it's old ----------
function tick() {
  if (document.hidden) return;
  if (open) { const id = open.ids[open.i]; paint(id); want(id); sight(id); } else for (const id of seen) { paint(id); want(id); sight(id); }
}
(function minute() { setTimeout(() => { tick(); minute(); }, 60000 - (Date.now() % 60000) + 30); })();
document.addEventListener('visibilitychange', tick);
addEventListener('online', () => { for (const [id, s] of status) if (s.failed) status.delete(id); tick(); });

// ---------- Android app hooks (see android/) ----------
/** Back button. Returns false when there's nothing left to close. */
window.skiesBack = () => { if (sheet.open) sheet.close(); else if (open) history.back(); else if (editing) { editing = false; renderHome(); } else return false; return true; };
window.skiesToast = msg => toast(msg);
/** Tapping a widget opens that place. */
window.skiesOpen = async id => {
  const l = S.lists.find(l => l.places.includes(id)); if (!l) return;
  if (sheet.open) sheet.close();
  if (open) { if (open.ids[open.i] === id) return; if (open.ids.includes(id)) return go(open.ids.indexOf(id), false); history.back(); await new Promise(r => setTimeout(r, 80)); }
  S.active = l.id; editing = false; renderHome(); openDetail(id);
};

// ---------- start ----------
S = await db.get('kv', 'state').catch(() => null) || db.freshState();
applyGlass(); applyDesign();
history.replaceState({}, '');
renderHome();
shareCatalog(); shareWeather();
{ const id = droid?.takeOpen?.(); if (id) skiesOpen(id); }
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator && !window.SkiesAndroid) navigator.serviceWorker.register('sw.js').catch(() => {});
