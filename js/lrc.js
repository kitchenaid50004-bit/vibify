/* lrc.js — LRC parsing, LRCLIB lookup, karaoke timing */

const TIME_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const META_RE = /^\[(ti|ar|al|by|offset|length|re|ve):(.*)\]$/i;

export function parseLRC(text) {
  if (!text) return null;
  const lines = String(text).replace(/\r/g, '').split('\n');
  const synced = [];
  let offset = 0;
  const plain = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const meta = line.match(META_RE);
    if (meta) {
      if (meta[1].toLowerCase() === 'offset') offset = parseInt(meta[2], 10) || 0;
      continue;
    }
    const times = [];
    let m;
    TIME_RE.lastIndex = 0;
    while ((m = TIME_RE.exec(line))) {
      const mm = parseInt(m[1], 10), ss = parseInt(m[2], 10);
      let frac = 0;
      if (m[3]) frac = parseInt(m[3], 10) / Math.pow(10, m[3].length);
      times.push(mm * 60 + ss + frac);
    }
    const body = line.replace(TIME_RE, '').trim();
    if (!times.length) {
      if (body && !/^\[.*\]$/.test(body)) plain.push(body);
      continue;
    }
    if (!body) continue; // empty timestamps = instrumental gaps, skip
    for (const t of times) synced.push({ t, text: body });
  }

  if (synced.length) {
    synced.sort((a, b) => a.t - b.t);
    if (offset) synced.forEach(s => { s.t += offset / 1000; });
    return { synced, plain: synced.map(s => s.text), offset, raw: text };
  }
  if (plain.length) return { synced: null, plain, offset: 0, raw: text };
  return null;
}

export function isSynced(text) {
  return /\[\d{1,3}:\d{1,2}/.test(text || '');
}

/* ---- LRCLIB (free, no key) ---- */
const LRCLIB = 'https://lrclib.net/api';

function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/\b(feat|ft|featuring|remaster(ed)?|version|official|video|audio|lyrics?)\b\.?/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function pickBest(list, track) {
  if (!Array.isArray(list) || !list.length) return null;
  const td = track.duration || 0;
  const nt = norm(track.title), na = norm(track.artist);
  const score = r => {
    let s = 0;
    if (r.syncedLyrics) s += 6;
    else if (r.plainLyrics) s += 2;
    if (td && r.duration) s -= Math.min(6, Math.abs(r.duration - td) / 2);
    if (norm(r.trackName) === nt) s += 3;
    if (norm(r.artistName) === na) s += 3;
    if (track.album && norm(r.albumName) === norm(track.album)) s += 1;
    return s;
  };
  const sorted = [...list].sort((a, b) => score(b) - score(a));
  return sorted[0];
}

export async function fetchLyrics(track, signal) {
  const params = new URLSearchParams();
  params.set('artist_name', track.artist || '');
  params.set('track_name', track.title || '');
  if (track.album && track.album !== 'Unknown album') params.set('album_name', track.album);
  if (track.duration) params.set('duration', String(Math.round(track.duration)));

  // 1) exact /get
  try {
    const r = await fetch(`${LRCLIB}/get?${params}`, { signal, headers: { Accept: 'application/json' } });
    if (r.ok) {
      const j = await r.json();
      const text = j.syncedLyrics || j.plainLyrics;
      if (text) return { lrc: text, source: 'lrclib', synced: !!j.syncedLyrics, meta: j };
    }
  } catch (e) { if (e.name === 'AbortError') throw e; }

  // 2) fuzzy /search
  const sp = new URLSearchParams();
  sp.set('track_name', track.title || '');
  sp.set('artist_name', track.artist || '');
  try {
    const r = await fetch(`${LRCLIB}/search?${sp}`, { signal, headers: { Accept: 'application/json' } });
    if (r.ok) {
      const list = await r.json();
      const best = pickBest(list, track);
      const text = best && (best.syncedLyrics || best.plainLyrics);
      if (text) return { lrc: text, source: 'lrclib', synced: !!best.syncedLyrics, meta: best };
    }
  } catch (e) { if (e.name === 'AbortError') throw e; }

  // 3) title only, looser
  try {
    const r = await fetch(`${LRCLIB}/search?${new URLSearchParams({ q: `${track.title} ${track.artist}` })}`, { signal });
    if (r.ok) {
      const list = await r.json();
      const best = pickBest(list, track);
      const text = best && (best.syncedLyrics || best.plainLyrics);
      if (text) return { lrc: text, source: 'lrclib', synced: !!best.syncedLyrics, meta: best };
    }
  } catch (e) { if (e.name === 'AbortError') throw e; }

  return null;
}
