// Keeps the design in this browser (IndexedDB): one JSON text plus the original image files.
const tags = new WeakMap(); // image element -> { key, blob }
let db, chain = Promise.resolve();
const done = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

async function show(blob, key) { const img = new Image(); img.src = URL.createObjectURL(blob); await img.decode(); tags.set(img, { key, blob }); return img; }
export const picture = async file => show(new Blob([await file.arrayBuffer()], { type: file.type }), `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`); // own copy, so moving the file later does no harm
export const tag = img => tags.get(img);

export async function read() { // throws where the browser gives the page no storage
  const o = indexedDB.open('crease', 1); o.onupgradeneeded = () => o.result.createObjectStore('kv'); db = await done(o);
  const get = k => done(db.transaction('kv').objectStore('kv').get(k)), text = await get('design'); if (!text) return null;
  const data = JSON.parse(text), seen = new Map(), items = [...data.stickers.map(s => s.art), ...(data.full?.layers || [])].filter(Boolean); let missing = 0;
  for (const it of items) { if (!seen.has(it.img)) { let img = null; try { img = await show(await get(it.img), it.img); } catch { missing++; } seen.set(it.img, img); } it.img = seen.get(it.img); }
  for (const s of data.stickers) if (s.art && !s.art.img) s.art = null;
  if (data.full) data.full.layers = data.full.layers.filter(l => l.img);
  return { data, missing };
}
export function write(text, pics) { // all or nothing, one write at a time
  const run = () => new Promise((ok, no) => {
    const t = db.transaction('kv', 'readwrite'), kv = t.objectStore('kv'), q = kv.getAllKeys(); t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error);
    q.onsuccess = () => { const have = new Set(q.result); for (const [k, b] of pics) if (!have.has(k)) kv.put(b, k); for (const k of have) if (k !== 'design' && !pics.has(k)) kv.delete(k); kv.put(text, 'design'); };
  });
  return chain = chain.catch(() => {}).then(run);
}
export const wipe = () => chain = chain.catch(() => {}).then(() => done(db.transaction('kv', 'readwrite').objectStore('kv').clear()));
