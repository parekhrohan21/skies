// Everything lives in this browser's IndexedDB. Nothing is uploaded.
let dbp;
function open() {
  return dbp ??= new Promise((ok, fail) => {
    const r = indexedDB.open('skies', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('weather'); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}
async function run(store, mode, fn) {
  const db = await open();
  return new Promise((ok, fail) => {
    const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}
export const get = (store, key) => run(store, 'readonly', s => s.get(key));
export const put = (store, key, val) => run(store, 'readwrite', s => s.put(val, key));
export const del = (store, key) => run(store, 'readwrite', s => s.delete(key));

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export function freshState() {
  const us = /^en-US/i.test(globalThis.navigator?.language || '');
  const h12 = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12;
  const id = newId();
  return { v: 1, active: id, lists: [{ id, name: 'My places', places: [] }], places: {}, units: { temp: us ? 'f' : 'c', wind: us ? 'mph' : 'kmh', h24: !h12 } };
}

/** Check a backup file before trusting it. Returns clean lists and places, or throws. */
export function readBackup(text) {
  const d = JSON.parse(text);
  if (!Array.isArray(d?.lists) || typeof d.places !== 'object' || !d.places) throw new Error('Not a backup from this app');
  const places = {};
  for (const [id, p] of Object.entries(d.places)) {
    if (!p || typeof p.name !== 'string' || !(Math.abs(p.lat) <= 90) || !(Math.abs(p.lon) <= 180)) continue;
    try { new Intl.DateTimeFormat('en', { timeZone: p.tz }); } catch { continue; }
    places[id] = { id, name: p.name.slice(0, 120), region: String(p.region ?? '').slice(0, 160), cc: /^[A-Z]{2}$/.test(p.cc) ? p.cc : '', lat: +p.lat, lon: +p.lon, tz: p.tz };
  }
  const lists = d.lists.filter(l => typeof l?.name === 'string' && Array.isArray(l.places))
    .map(l => ({ name: l.name.slice(0, 60), places: [...new Set(l.places)].filter(id => Object.hasOwn(places, id)) }));
  if (!lists.length) throw new Error('No lists in this file');
  return { lists, places };
}
