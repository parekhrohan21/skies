// A famous sight for each place: found through Wikipedia, with its photo from Wikimedia Commons.
const WIKI = 'https://en.wikipedia.org/w/api.php', COMMONS = 'https://commons.wikimedia.org/w/api.php';

// Only kinds of thing that look good behind a forecast. Events, companies, districts and sad places are skipped.
const SIGHT = /\b(monument|landmark|tourist attraction|tower|minaret|statue|sculpture|obelisk|palace|castle|ch[aâ]teau|fort|fortress|fortification|citadel|city gate|gate|temple|shrine|pagoda|stupa|gurdwara|mosque|church|cathedral|basilica|chapel|abbey|monastery|synagogue|mausoleum|tomb|opera house|performing arts cent(?:re|er)|museum|bridge|viaduct|lighthouse|windmill|skyscraper|observation (?:deck|tower|wheel)|ferris wheel|ruins|archaeological|amphitheatre|amphitheater|pyramids?|aqueduct|mountain|mount|volcano|peak|pinnacle|hill|cliffs?|rock formation|waterfalls?|canyon|glacier|fjord|beach|lake|headland|national park|heritage railway|totem pole)\b/i;
const NOT = /\b(airport|station|shooting|attack|attacks|battle|war|riots?|disaster|massacre|genocide|holocaust|concentration camp|extermination|prison|cemetery|bombing|murder|crash|accident|fire|company|business|brand|organi[sz]ation|university|college|school|hospital|embassy|newspaper|magazine|team|club|film|album|song|band|series|person|bishop|diocese|archdiocese|9\/11|september 11|constituency|district|province|county|region|suburb|neighbou?rhood|borough|street|line|railway line|cancelled|proposed|demolished|destroyed|former|defunct|river)\b/i;
// Places of mourning, looked for anywhere in the title or description. They must never be decoration.
const GRIM = /\b(memorials?|auschwitz|birkenau|concentration|extermination|death camp|labou?r camp|internment|gulag|nazi|holocaust|genocide|massacre|atrocit(?:y|ies)|atomic|killing fields?|tuol sleng|victims?|mass graves?|war dead|war crimes?|yasukuni|execution|slave|slavery|terroris[tm]|ground zero|chernobyl|crematori(?:um|a)|ossuary|tragedy)\b/i;
const TOWN = /\b(city|town|village|hamlet|municipality|commune|settlement|hill station|community|locality|resort|capital|place|metropolis)\b/i;

const wait = ms => new Promise(r => setTimeout(r, ms));
// Wikimedia asks apps to go gently: one request at a time, spaced out, and waiting as long as it says when told to slow down.
let turn = Promise.resolve(), clear = 0;
const ask = (base, params) => (turn = turn.catch(() => {}).then(() => polite(base, params)));
async function polite(base, params) {
  for (let i = 0; ; i++) {
    await wait(Math.max(0, clear - Date.now()));
    const r = await fetch(`${base}?${new URLSearchParams({ action: 'query', format: 'json', formatversion: 2, origin: '*', ...params })}`, { signal: AbortSignal.timeout(15000) });
    const j = r.ok ? await r.json() : null, busy = r.status === 429 || r.status >= 500 || j?.error?.code?.includes('busy');
    clear = Date.now() + (busy ? Math.min(120, +r.headers.get('retry-after') || 5 * (i + 1)) * 1000 + 500 : 600);
    if (j && !j.error) return j;
    if (!busy || i >= 2) throw new Error(j?.error?.code || `HTTP ${r.status}`);
  }
}

const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/,.*| \(.*/, '').trim().toLowerCase();
const km = (a, b) => { const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r; return 6371 * Math.hypot(x, y); };
/** Best first: how many people read about it, nudged towards what's close. The town's own photo comes before obscure sights. */
export function rank(pages, place) {
  const all = pages.filter(p => /\.jpe?g$/i.test(p.pageimage || '')).map(p => {
    const what = p.description || '', head = what.split(/ (?:in|of|on|at|near) /)[0], c = p.coordinates?.[0], views = Object.values(p.pageviews || {}).reduce((s, v) => s + (v || 0), 0);
    return { name: p.title, file: p.pageimage, own: plain(p.title) === plain(place.name) && TOWN.test(what), sight: SIGHT.test(`${p.title}|${what}`) && !NOT.test(`${p.title}|${head}`) && !GRIM.test(`${p.title}|${what}`), views, score: (views + 1) * Math.exp(-(c ? km(place, c) : 10) / 9) * (/museum|lake/i.test(what) ? 0.5 : 1) };
  });
  const sights = all.filter(p => p.sight && !p.own).sort((a, b) => b.score - a.score);
  return [...sights.filter(p => p.views >= 40), ...all.filter(p => p.own), ...sights.filter(p => p.views < 40)].slice(0, 6).map(({ name, file }) => ({ name, file }));
}

export async function findSights(p) {
  for (const reach of [12, 35]) {
    const q = { generator: 'search', gsrsearch: `nearcoord:${reach}km,${p.lat.toFixed(3)},${p.lon.toFixed(3)}`, gsrsort: 'incoming_links_desc', gsrlimit: 50, gsrnamespace: 0, prop: 'pageimages|description|coordinates|pageviews', piprop: 'name', pilicense: 'free', pilimit: 50, colimit: 50, pvipdays: 7 };
    const pages = new Map();
    let more = {};
    // View counts can arrive in several helpings.
    for (let i = 0; i < 4 && more; i++) {
      const j = await ask(WIKI, { ...q, ...more });
      for (const x of j.query?.pages || []) { const y = pages.get(x.pageid) || {}; pages.set(x.pageid, { ...y, ...x, pageviews: { ...y.pageviews, ...x.pageviews } }); }
      more = j.continue && !j.continue.gsroffset ? j.continue : null;
    }
    const found = rank([...pages.values()], p);
    if (found.length) return found;
  }
  return [];
}

const text = h => String(h ?? '').replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&(#\d+|\w+);/g, ' ').replace(/\s+/g, ' ').trim();
export async function photoInfo(file) {
  const x = (await ask(COMMONS, { prop: 'imageinfo', iiprop: 'url|extmetadata', iiextmetadatafilter: 'Artist|LicenseShortName', iiurlwidth: 960, titles: `File:${file}` })).query.pages[0].imageinfo?.[0];
  if (!x || !new URL(x.thumburl).hostname.endsWith('.wikimedia.org')) throw new Error('No photo');
  return { src: x.thumburl, page: x.descriptionurl, by: text(x.extmetadata?.Artist?.value).slice(0, 80) || 'unknown photographer', licence: text(x.extmetadata?.LicenseShortName?.value) || 'licence on photo page' };
}

/** Turns a photo into a small, soft grey picture with an even spread of light and dark, ready to be tinted by the sky. */
async function soften(blob) {
  const img = await createImageBitmap(blob), k = Math.min(1, 900 / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, c.width, c.height); img.close();
  const d = g.getImageData(0, 0, c.width, c.height), px = d.data, count = new Uint32Array(256);
  for (let i = 0; i < px.length; i += 4) count[px[i] = Math.round(px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11)]++;
  const at = q => { let n = 0, v = 0; while (v < 255 && (n += count[v]) < (px.length / 4) * q) v++; return v; }, lo = at(.02), hi = Math.max(lo + 40, at(.9));
  for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = ((px[i] - lo) / (hi - lo)) * 255;
  g.putImageData(d, 0, 0);
  return new Promise((ok, no) => c.toBlob(b => (b ? ok({ blob: b, tall: c.height > c.width }) : no(new Error('No picture'))), 'image/jpeg', .72));
}
/** Everything needed to show sight number n. Saved on the device, so each photo is downloaded once. */
export async function loadSight(sights, n) {
  const s = sights[n], info = await photoInfo(s.file), r = await fetch(info.src, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return { name: s.name, page: info.page, by: info.by, licence: info.licence, ...await soften(await r.blob()) };
}
