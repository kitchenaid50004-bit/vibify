/* db.js — tiny IndexedDB wrapper for Vibify */

const DB_NAME = 'vibify';
const DB_VER = 1;

let _db = null;

export function openDB() {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('tracks')) {
        const s = db.createObjectStore('tracks', { keyPath: 'id' });
        s.createIndex('artist', 'artist');
        s.createIndex('album', 'album');
        s.createIndex('addedAt', 'addedAt');
        s.createIndex('lastPlayed', 'lastPlayed');
      }
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('covers')) db.createObjectStore('covers', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('lyrics')) db.createObjectStore('lyrics', { keyPath: 'trackId' });
      if (!db.objectStoreNames.contains('playlists')) db.createObjectStore('playlists', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('history')) {
        const h = db.createObjectStore('history', { keyPath: 'hid', autoIncrement: true });
        h.createIndex('trackId', 'trackId');
        h.createIndex('at', 'at');
      }
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
    };
    req.onsuccess = () => { _db = req.result; resolve(_db); };
    req.onerror = () => reject(req.error);
  });
}

function tx(store, mode, fn) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = Array.isArray(store) ? store.map(n => t.objectStore(n)) : t.objectStore(store);
    let out;
    try { out = fn(s); } catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(out && out.__req ? out.__req.result : out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('aborted'));
  }));
}

const wrap = r => ({ __req: r });

/* ---- tracks ---- */
export const allTracks = () => tx('tracks', 'readonly', s => wrap(s.getAll())).then(x => x || []);
export const getTrack = id => tx('tracks', 'readonly', s => wrap(s.get(id)));
export const putTrack = t => tx('tracks', 'readwrite', s => { s.put(t); return t; });
export const putTracks = list => tx('tracks', 'readwrite', s => { list.forEach(t => s.put(t)); return list; });
export const delTrack = async id => {
  await tx(['tracks', 'blobs', 'covers', 'lyrics'], 'readwrite', ([t, b, c, l]) => {
    t.delete(id); b.delete(id); c.delete(id); l.delete(id);
  });
};
export const countTracks = () => tx('tracks', 'readonly', s => wrap(s.count()));

/* ---- blobs / covers ---- */
export const getBlob = id => tx('blobs', 'readonly', s => wrap(s.get(id))).then(r => r && r.blob);
export const putBlob = (id, blob) => tx('blobs', 'readwrite', s => { s.put({ id, blob }); });
export const getCover = id => tx('covers', 'readonly', s => wrap(s.get(id))).then(r => r && r.blob);
export const putCover = (id, blob) => tx('covers', 'readwrite', s => { s.put({ id, blob }); });

/* ---- lyrics ---- */
export const getLyrics = trackId => tx('lyrics', 'readonly', s => wrap(s.get(trackId)));
export const putLyrics = rec => tx('lyrics', 'readwrite', s => { s.put(rec); return rec; });

/* ---- playlists ---- */
export const allPlaylists = () => tx('playlists', 'readonly', s => wrap(s.getAll())).then(x => x || []);
export const getPlaylist = id => tx('playlists', 'readonly', s => wrap(s.get(id)));
export const putPlaylist = p => tx('playlists', 'readwrite', s => { s.put(p); return p; });
export const delPlaylist = id => tx('playlists', 'readwrite', s => { s.delete(id); });

/* ---- history ---- */
export const logPlay = (trackId, at = Date.now()) =>
  tx('history', 'readwrite', s => { s.add({ trackId, at }); });
export const allHistory = () => tx('history', 'readonly', s => wrap(s.getAll())).then(x => x || []);
export const clearHistory = () => tx('history', 'readwrite', s => { s.clear(); });

/* ---- meta / settings ---- */
export const metaGet = (k, dflt = null) =>
  tx('meta', 'readonly', s => wrap(s.get(k))).then(r => (r ? r.v : dflt));
export const metaSet = (k, v) => tx('meta', 'readwrite', s => { s.put({ k, v }); return v; });

export async function wipeAll() {
  const names = ['tracks', 'blobs', 'covers', 'lyrics', 'playlists', 'history', 'meta'];
  await tx(names, 'readwrite', ss => ss.forEach(s => s.clear()));
}

export async function storageEstimate() {
  if (!navigator.storage || !navigator.storage.estimate) return null;
  return navigator.storage.estimate();
}
