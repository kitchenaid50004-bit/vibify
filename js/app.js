/* app.js — Vibify controller */

import * as DB from './db.js';
import { readTags, readDuration } from './tags.js';
import { Engine, EQ_FREQS, EQ_PRESETS, MOD_PRESETS } from './player.js';
import { parseLRC, fetchLyrics } from './lrc.js';
import * as U from './util.js';
import * as R from './render.js';
import { SEED_PLAYLISTS } from './seed.js';

const { $, $$, esc, fmt, fmtLong, uid, clamp, toast, IC, coverBox, hydrateCovers, setCoverLoader, hashId } = U;

/* ============================================================
   STATE
   ============================================================ */
const HOME_IDS = R.HOME_SECTIONS.map(x => x[0]);
const TAB_IDS = R.TAB_IDS;
const CANVAS_META = { ember: '#080808', midnight: '#05070f', plum: '#0b0610', forest: '#050d09', oled: '#000000', rainbow: '#0a0a0a' };
let booted = false;

const DEFAULT_SETTINGS = {
  accent: '#f7941d', crossfade: 0, normalize: true,
  eqOn: false, eqName: 'Flat', eq: EQ_PRESETS.Flat.slice(), preamp: 0,
  speed: 1, rainbowSpeed: 4, showViz: true, autoLyrics: true,
  mods: { active: 'flat', alwaysOn: false, custom: [] },
  canvas: 'ember', shape: 'soft', density: 'cozy', glow: true, motion: true, nickname: '',
  homeOrder: HOME_IDS.slice(), homeHidden: [],
  tabOrder: TAB_IDS.slice(), tabHidden: [], startTab: 'home',
};

const S = {
  tracks: [], byId: new Map(), playlists: [],
  settings: { ...DEFAULT_SETTINGS },
  view: 'home', libTab: 'songs', libSort: 'title', searchQ: '', detail: null,
  player: {
    queue: [], base: [], pos: -1, shuffle: false, repeat: 'off',
    playing: false, currentId: null, xfading: false, loading: false,
  },
  ui: { lyrics: false, dragging: false, sheet: null, recs: null, fill: null, reorder: null, addPl: null },
};

const engine = new Engine();
engine.volume = 1;

/* ============================================================
   DERIVED COLLECTIONS  (memoised via bumpLib() — recomputed only when the
   library changes, not on every render / search keystroke)
   ============================================================ */
let libV = 0;
function bumpLib() { libV++; }
const cAlbums = { v: -1, val: null }, cArtists = { v: -1, val: null }, cGenres = { v: -1, val: null };
const cMixes = { v: -1, val: null }, cRecent = { v: -1, val: null };

function getAlbums() {
  if (cAlbums.v === libV) return cAlbums.val;
  const m = new Map();
  for (const t of S.tracks) {
    const key = t.album + '\u241f' + (t.albumArtist || t.artist);
    let a = m.get(key);
    if (!a) { a = { key, name: t.album, artist: t.albumArtist || t.artist, year: t.year || 0, tracks: [] }; m.set(key, a); }
    a.tracks.push(t);
    if (t.year && !a.year) a.year = t.year;
  }
  for (const a of m.values()) a.tracks.sort((x, y) => ((x.discNo || 0) - (y.discNo || 0)) || ((x.trackNo || 0) - (y.trackNo || 0)) || x.title.localeCompare(y.title));
  cAlbums.val = [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  cAlbums.v = libV;
  return cAlbums.val;
}

function getArtists() {
  if (cArtists.v === libV) return cArtists.val;
  const m = new Map();
  for (const t of S.tracks) {
    const name = t.artist || 'Unknown artist';
    let a = m.get(name);
    if (!a) { a = { name, tracks: [] }; m.set(name, a); }
    a.tracks.push(t);
  }
  cArtists.val = [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  cArtists.v = libV;
  return cArtists.val;
}

function getGenres() {
  if (cGenres.v === libV) return cGenres.val;
  const set = new Map();
  for (const t of S.tracks) {
    if (!t.genre) continue;
    const g = t.genre.split(/[;,/]/)[0].trim();
    if (g) set.set(g, (set.get(g) || 0) + 1);
  }
  cGenres.val = [...set.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]).slice(0, 12);
  cGenres.v = libV;
  return cGenres.val;
}

function recentTracks(limit = 50) {
  if (cRecent.v !== libV) {
    cRecent.val = [...S.tracks].filter(t => t.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed);
    cRecent.v = libV;
  }
  return limit >= cRecent.val.length ? cRecent.val : cRecent.val.slice(0, limit);
}

function getStats() {
  const runtime = S.tracks.reduce((s, t) => s + (t.duration || 0), 0);
  return {
    count: S.tracks.length,
    runtime,
    hours: fmtLong(runtime).replace(' hr ', 'h ').replace(' min', 'm'),
    favs: S.tracks.filter(t => t.favorite).length,
    playlists: S.playlists.length,
  };
}

/* ============================================================
   COVER CACHE
   ============================================================ */
const coverCache = new Map();
async function coverUrl(id) {
  if (!id) return null;
  if (coverCache.has(id)) return coverCache.get(id);
  const blob = await DB.getCover(id);
  const url = blob ? URL.createObjectURL(blob) : null;
  coverCache.set(id, url);
  return url;
}
setCoverLoader(coverUrl);

/* ============================================================
   SMART MIXES (auto-curated from the local library)
   ============================================================ */
function getMixes() {
  if (cMixes.v === libV) return cMixes.val;
  const tracks = S.tracks;
  if (!tracks.length) { cMixes.val = []; cMixes.v = libV; return cMixes.val; }
  const out = [];
  const byPlays = [...tracks].sort((a, b) => (b.playCount || 0) - (a.playCount || 0) || (b.lastPlayed || 0) - (a.lastPlayed || 0) || a.title.localeCompare(b.title));
  out.push({ key: 'onrepeat', name: 'On Repeat', desc: 'Your most played', tracks: byPlays.slice(0, 30), cover: byPlays[0].id });
  const fresh = [...tracks].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  out.push({ key: 'fresh', name: 'Fresh Drops', desc: 'Just added to your library', tracks: fresh.slice(0, 30), cover: fresh[0].id });
  const favs = tracks.filter(t => t.favorite);
  if (favs.length) out.push({ key: 'favorites', kind: 'favorites', name: 'Liked Songs', desc: 'Everything you hearted', tracks: favs, cover: favs[0].id });
  const deep = [...tracks].sort((a, b) => (a.playCount || 0) - (b.playCount || 0) || a.title.localeCompare(b.title));
  out.push({ key: 'deepcuts', name: 'Deep Cuts', desc: 'The ones you play least', tracks: deep.slice(0, 30), cover: deep[0].id });
  const genres = new Map();
  for (const t of tracks) {
    if (!t.genre) continue;
    const g = t.genre.split(/[;,/]/)[0].trim();
    if (!g) continue;
    if (!genres.has(g)) genres.set(g, []);
    genres.get(g).push(t);
  }
  [...genres.entries()].filter(([, arr]) => arr.length >= 2).sort((a, b) => b[1].length - a[1].length).slice(0, 4).forEach(([g, arr]) => {
    const sorted = [...arr].sort((a, b) => (b.playCount || 0) - (a.playCount || 0) || a.title.localeCompare(b.title));
    out.push({ key: 'genre:' + g, name: g + ' Mix', desc: `${arr.length} songs · same vibe`, tracks: sorted, cover: sorted[0].id });
  });
  cMixes.val = out;
  cMixes.v = libV;
  return out;
}
function getMixByKey(key) { return getMixes().find(m => m.key === key) || null; }

/* ============================================================
   RENDER / ROUTING
   ============================================================ */
function renderView() {
  const p = S.player.currentId;
  if (S.view === 'home') {
    $('#home-body').innerHTML = R.renderHome({
      tracks: S.tracks, playlists: S.playlists, recent: recentTracks(8),
      stats: getStats(), byId: S.byId, mixes: getMixes(),
      layout: { order: S.settings.homeOrder, hidden: S.settings.homeHidden },
    });
    $('#greeting').textContent = R.greeting(S.settings.nickname);
    const hd = $('#home-date');
    if (hd) hd.textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  } else if (S.view === 'search') {
    $('#search-body').innerHTML = R.renderSearch({
      q: S.searchQ, tracks: S.tracks, albums: getAlbums(), artists: getArtists(),
      playlists: S.playlists, byId: S.byId, genres: getGenres(), playingId: p,
    });
  } else if (S.view === 'library') {
    $('#library-body').innerHTML = R.renderLibrary({
      tab: S.libTab, tracks: S.tracks, albums: getAlbums(), artists: getArtists(),
      playlists: S.playlists, recent: recentTracks(100), playingId: p, sort: S.libSort, byId: S.byId,
    });
    $$('#library-chips .chip').forEach(c => c.classList.toggle('active', c.dataset.lib === S.libTab));
  } else if (S.view === 'detail') {
    const d = resolveDetail();
    if (!d) { history.back(); return; }
    $('#detail-body').innerHTML = R.renderDetail({ kind: S.detail.kind, data: d, playingId: p });
  } else if (S.view === 'settings') {
    $('#settings-body').innerHTML = R.renderSettings({ s: S.settings, stats: getStats(), vol: engine.volume });
    refreshStorage();
  }
  hydrateCovers($('#views'));
}

function getRecs(pl, tracks) {
  const c = S.ui.recs;
  if (c && c.plId === pl.id) {
    const cached = c.ids.map(id => S.byId.get(id)).filter(t => t && !pl.trackIds.includes(t.id));
    if (cached.length) return cached;
  }
  const used = new Set(pl.trackIds);
  const genres = new Map();
  for (const t of tracks) if (t.genre) genres.set(t.genre, (genres.get(t.genre) || 0) + 1);
  const score = t => (genres.get(t.genre) || 0) * 2 + Math.min(3, t.playCount || 0) + (t.favorite ? 1 : 0) + Math.random() * 3;
  const picks = S.tracks.filter(t => !used.has(t.id)).sort((a, b) => score(b) - score(a)).slice(0, 4);
  S.ui.recs = { plId: pl.id, ids: picks.map(t => t.id) };
  return picks;
}

function syncDetailTop() {
  const dv = $('.view[data-view="detail"]');
  if (!dv) return;
  const top = dv.querySelector('.detail-top');
  if (top) top.classList.toggle('scrolled', dv.scrollTop > 74);
}

/* ---------- playlist placeholders (songs from a saved track list that the
   user still has to attach their own audio file to) ---------- */
function normTokens(str) {
  return String(str || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\s*[(\[]?\s*\b(?:feat|ft|featuring)\b\.?\s+[^)\]]*/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim().split(' ').filter(w => w.length > 1);
}
/* token containment: 1 means one side is fully contained in the other */
function tokOverlap(a, b) {
  const ta = normTokens(a), tb = new Set(normTokens(b));
  if (!ta.length || !tb.size) return 0;
  let inter = 0;
  for (const w of ta) if (tb.has(w)) inter++;
  return inter / Math.min(ta.length, tb.size);
}
function matchScore(info, t) {
  if (!info || !t) return 0;
  const titleS = Math.max(tokOverlap(info.title, t.title), tokOverlap(info.title, baseName(t.fileName)));
  const artistS = tokOverlap(info.artist, t.artist);
  if (titleS >= 0.999 && artistS >= 0.5) return titleS + artistS;
  return 0;
}

async function attachPending(plId, pid, t) {
  const pl = S.playlists.find(p => p.id === plId);
  if (!pl || !t || !pl.pending || !pl.pending[pid]) return 0;
  const info = pl.pending[pid];
  const at = pl.trackIds.indexOf(pid);
  const ids = pl.trackIds.filter(x => x !== pid && x !== t.id);
  const pos = at >= 0 ? Math.min(at, ids.length) : ids.length;
  ids.splice(pos, 0, t.id);
  pl.trackIds = ids;
  delete pl.pending[pid];
  if (info.favorite && !t.favorite) { t.favorite = true; await DB.putTrack(t); }
  pl.updatedAt = Date.now();
  await DB.putPlaylist(pl);
  return 1;
}

async function reconcilePending(list) {
  let n = 0;
  for (const t of list) {
    if (!t) continue;
    for (const pl of S.playlists) {
      if (!pl.pending) continue;
      if (pl.trackIds.includes(t.id)) continue;
      let best = null, bestScore = 0;
      for (const [pid, info] of Object.entries(pl.pending)) {
        const sc = matchScore(info, t);
        if (sc > bestScore) { best = pid; bestScore = sc; }
      }
      if (best) { n += await attachPending(pl.id, best, t); break; }
    }
  }
  return n;
}

async function ensureSeedPlaylists() {
  for (const seed of SEED_PLAYLISTS || []) {
    // rename existing seeded playlists when the seed display name changes (targeted to the old default so user renames are kept)
    const existing = S.playlists.find(p => p.seedId === seed.id || p.id === 'pl_' + seed.id);
    if (existing && existing.name !== seed.name && seed.id === 'coffeflavored' && existing.name === 'coffeflavored') {
      existing.name = seed.name;
      existing.updatedAt = Date.now();
      await DB.putPlaylist(existing);
    }
    if (await DB.metaGet('seed_' + seed.id + '_gone', 0)) continue;
    if (S.playlists.some(p => p.seedId === seed.id || p.name.toLowerCase() === seed.name.toLowerCase())) continue;
    const pending = {}, trackIds = [], used = new Set();
    let idx = 0;
    for (const e of seed.entries) {
      let match = null;
      for (const t of S.tracks) {
        if (used.has(t.id)) continue;
        if (matchScore(e, t) > 0) { match = t; break; }
      }
      if (match) {
        used.add(match.id); trackIds.push(match.id);
        if (e.favorite && !match.favorite) { match.favorite = true; await DB.putTrack(match); }
      } else {
        const pid = `pend_${seed.id}_${idx}`;
        pending[pid] = { title: e.title, artist: e.artist || '', explicit: !!e.explicit, favorite: !!e.favorite };
        trackIds.push(pid);
      }
      idx++;
    }
    const now = Date.now();
    const pl = { id: 'pl_' + seed.id, seedId: seed.id, name: seed.name, trackIds, pending, createdAt: now, updatedAt: now };
    S.playlists.push(pl);
    await DB.putPlaylist(pl);
  }
}

function resolveDetail() {
  const d = S.detail;
  if (!d) return null;
  if (d.kind === 'playlist') {
    const pl = S.playlists.find(x => x.id === d.key);
    if (!pl) return null;
    const pend = pl.pending || {};
    const entries = [];
    for (const id of pl.trackIds) {
      const t = S.byId.get(id);
      if (t) entries.push({ kind: 'track', track: t });
      else if (pend[id]) entries.push({ kind: 'pending', pid: id, info: pend[id] });
    }
    const tracks = entries.filter(e => e.kind === 'track').map(e => e.track);
    return { pl, tracks, entries, reordering: S.ui.reorder === pl.id, recs: getRecs(pl, tracks) };
  }
  if (d.kind === 'album') {
    const album = getAlbums().find(a => a.key === d.key);
    return album ? { album } : null;
  }
  if (d.kind === 'artist') {
    const artist = getArtists().find(a => a.name === d.key);
    return artist ? { artist } : null;
  }
  if (d.kind === 'favorites') return { tracks: S.tracks.filter(t => t.favorite) };
  if (d.kind === 'recent') return { tracks: recentTracks(100) };
  if (d.kind === 'mix') { const mix = getMixByKey(d.key); return mix ? { mix } : null; }
  return null;
}

function scrollTopOfView() {
  const v = document.querySelector('.view.active');
  if (v) v.scrollTop = 0;
}

function showView(name, fromPop = false) {
  if (TAB_IDS.includes(name) && Array.isArray(S.settings.tabHidden) && S.settings.tabHidden.includes(name)) {
    name = (S.settings.tabOrder || TAB_IDS).find(t => !S.settings.tabHidden.includes(t)) || 'home';
  }
  if (name !== 'detail') S.ui.reorder = null;
  S.view = name;
  $$('.view').forEach(v => v.classList.toggle('active', v.dataset.view === name));
  $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  if (!fromPop) {
    // keep history in sync when switching views
    if (name !== 'detail') history.pushState({ t: 'tab', view: name }, '');
  }
  renderView();
  scrollTopOfView();
}

function navTab(tab) {
  if (S.view === tab) { scrollTopOfView(); return; }
  showView(tab);
}

function openDetail(kind, key) {
  history.pushState({ t: 'detail', kind, key }, '');
  if (!S.detail || S.detail.kind !== kind || S.detail.key !== key) S.ui.reorder = null;
  S.detail = { kind, key };
  showView('detail', true);
  scrollTopOfView();
}

function rerenderActive() {
  if (dragOrder) { // a player update arrived mid-drag: abandon the drag cleanly
    dragOrder = null;
    if (dragScroll) { clearInterval(dragScroll); dragScroll = null; }
  }
  if (S.view === 'detail') {
    const d = resolveDetail();
    if (d) {
      $('#detail-body').innerHTML = R.renderDetail({ kind: S.detail.kind, data: d, playingId: S.player.currentId });
      hydrateCovers($('#detail-body'));
      syncDetailTop();
    }
    return;
  }
  if (S.view === 'home' || S.view === 'library' || S.view === 'search') {
    renderView();
  }
}

/* ============================================================
   NOW-PLAYING UI (mini + full)
   ============================================================ */
let artToken = 0;

/* Reflect the LIVE engine mod (not just the saved preference) so a one-off mod
   that has been superseded by a new track doesn't leave a stale badge. */
function updateModBadge() {
  const npMod = $('#np-mod') || (() => {
    const d = document.createElement('div'); d.id = 'np-mod'; d.className = 'np-mod';
    const nt = $('#np-text'); if (nt) nt.appendChild(d); return d;
  })();
  const m = engine.mod;
  const on = !!(m && m.key && m.key !== 'flat' && m.name);
  if (on) {
    npMod.textContent = `Mod: ${m.name}${S.settings.mods.alwaysOn ? ' · always on' : ''}`;
    npMod.hidden = false;
  } else { npMod.hidden = true; }
  const modsBtn = document.querySelector('.np-tools [data-action="open-mods"]');
  if (modsBtn) modsBtn.classList.toggle('on', on);
}

async function updateNowUI() {
  const p = S.player;
  const t = p.currentId ? S.byId.get(p.currentId) : null;
  const mini = $('#miniplayer');
  const np = $('#nowplaying');
  const playIcon = p.playing ? IC.pause : IC.play;

  if (!t) {
    mini.classList.add('hidden');
    $('#np-title').textContent = 'Nothing playing';
    $('#np-artist').textContent = '';
    const nx0 = $('#np-next'); if (nx0) nx0.textContent = '—';
    return;
  }
  mini.classList.remove('hidden');
  mini.classList.toggle('playing', !!p.playing);
  const nxId = peekNextId();
  const nxTrack = nxId ? S.byId.get(nxId) : null;
  const nxEl = $('#np-next');
  if (nxEl) nxEl.textContent = nxTrack ? `${nxTrack.title} — ${nxTrack.artist || 'Unknown artist'}` : 'End of queue';
  $('#mini-title').textContent = t.artist || 'Unknown artist';
  $('#mini-artist').textContent = t.title;
  $('#mini-play-icon').outerHTML = playIcon.replace('<svg ', '<svg id="mini-play-icon" ');
  $('#np-play-icon').outerHTML = playIcon.replace('<svg ', '<svg id="np-play-icon" ');
  const mh = $('#mini-heart'); if (mh) mh.classList.toggle('liked', !!t.favorite);
  $('#np-heart').classList.toggle('liked', !!t.favorite);

  $('#np-title').textContent = t.title;
  $('#np-artist').textContent = t.artist + (t.album && t.album !== 'Unknown album' ? ' · ' + t.album : '');

  updateModBadge();

  const token = ++artToken;
  const url = await coverUrl(t.id);
  if (token !== artToken) return;
  const art = $('#np-art'), miniArt = $('#mini-art');
  if (url) {
    art.src = url; miniArt.src = url;
    $('#np-bg').style.background = '';
    $('#np-bg').style.backgroundImage = `url("${url}")`;
  } else {
    art.removeAttribute('src'); miniArt.removeAttribute('src');
    $('#np-bg').style.backgroundImage = 'none';
    $('#np-bg').style.background = 'radial-gradient(circle at 30% 20%, color-mix(in srgb, var(--accent) 40%, #111), #050505 70%)';
  }
  art.classList.toggle('hidden', !url);
  miniArt.classList.toggle('hidden', !url);

  // queue highlight
  const qb = $('#queue-body');
  if (qb && qb.dataset.open === '1') renderQueue();

  // active view markers
  if (S.view === 'detail' || S.view === 'library' || S.view === 'home' || S.view === 'search') rerenderActive();
}

function setPlayingUI() {
  const p = S.player;
  const icon = p.playing ? IC.pause : IC.play;
  const a = $('#mini-play-icon'), b = $('#np-play-icon');
  if (a) a.outerHTML = icon.replace('<svg ', '<svg id="mini-play-icon" ');
  if (b) b.outerHTML = icon.replace('<svg ', '<svg id="np-play-icon" ');
  const mini = $('#miniplayer'); if (mini) mini.classList.toggle('playing', !!p.playing);
  if ('mediaSession' in navigator) {
    try { navigator.mediaSession.playbackState = p.playing ? 'playing' : 'paused'; } catch { /* ignore */ }
  }
}

/* ============================================================
   CONTEXT RESOLUTION
   ============================================================ */
function ctxTracks(ctx) {
  if (!ctx) return [];
  if (ctx === 'songs') return [...S.tracks].sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  if (ctx === 'favorites') return S.tracks.filter(t => t.favorite);
  if (ctx === 'recent') return recentTracks(100);
  if (ctx.startsWith('mix:')) { const m = getMixByKey(ctx.slice(4)); return m ? m.tracks : []; }
  if (ctx === 'queue') return S.player.queue.map(id => S.byId.get(id)).filter(Boolean);
  if (ctx.startsWith('playlist:')) {
    const pl = S.playlists.find(p => p.id === ctx.slice(9));
    return pl ? pl.trackIds.map(id => S.byId.get(id)).filter(Boolean) : [];
  }
  if (ctx.startsWith('album:')) {
    const a = getAlbums().find(x => x.key === ctx.slice(6));
    return a ? a.tracks : [];
  }
  if (ctx.startsWith('artist:')) {
    const a = getArtists().find(x => x.name === ctx.slice(7));
    return a ? a.tracks : [];
  }
  if (ctx.startsWith('search:')) {
    const ql = ctx.slice(7).toLowerCase();
    return S.tracks.filter(t => (t.title + ' ' + t.artist + ' ' + t.album + ' ' + (t.genre || '')).toLowerCase().includes(ql));
  }
  return [];
}

/* ============================================================
   PLAYER CONTROL
   ============================================================ */
let loadToken = 0;

function applyNorm(t) {
  if (!S.settings.normalize || !t || !t.loudness) { engine.setNorm(1); return; }
  // loudness is RMS dBFS; target around -14 dBFS
  const g = clamp(Math.pow(10, (-14 - t.loudness) / 20), 0.5, 2.2);
  engine.setNorm(g);
}

function updateShuffleIcon() {
  $('#shuffle-icon').closest('button').classList.toggle('on', S.player.shuffle);
}
function updateRepeatIcon() {
  const b = $('#repeat-icon').closest('button');
  const r = S.player.repeat;
  b.classList.toggle('on', r !== 'off');
  $('#repeat-one-badge').hidden = r !== 'one';
  if (r === 'one') b.style.color = 'var(--accent)'; else b.style.color = '';
}

function playQueue(ids, start = 0, opts = {}) {
  ids = ids.filter(id => S.byId.has(id));
  if (!ids.length) { toast('Nothing to play'); return; }
  const p = S.player;
  p.base = [...ids];
  p.queue = [...ids];
  p.pos = clamp(start, 0, ids.length - 1);
  p.shuffle = !!opts.shuffle;
  if (p.shuffle) {
    const first = p.queue[p.pos];
    const rest = p.queue.filter((_, i) => i !== p.pos);
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    p.queue = [first, ...rest];
    p.pos = 0;
  }
  updateShuffleIcon();
  loadAndPlay(p.queue[p.pos]);
}

function toggleShuffle() {
  const p = S.player;
  p.shuffle = !p.shuffle;
  if (p.queue.length) {
    const cur = p.queue[p.pos];
    if (p.shuffle) {
      const rest = p.queue.filter(id => id !== cur);
      for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
      p.queue = [cur, ...rest]; p.pos = 0;
    } else {
      const bi = p.base.indexOf(cur);
      p.queue = p.base.filter(id => id !== cur);
      p.queue.splice(bi < 0 ? 0 : Math.min(bi, p.queue.length), 0, cur);
      p.pos = p.queue.indexOf(cur);
    }
  }
  updateShuffleIcon();
  toast(p.shuffle ? 'Shuffle on' : 'Shuffle off');
  if (S.ui.sheet === 'queue') renderQueue();
  savePlayerState();
}

function cycleRepeat() {
  const order = ['off', 'all', 'one'];
  S.player.repeat = order[(order.indexOf(S.player.repeat) + 1) % 3];
  updateRepeatIcon();
  toast(S.player.repeat === 'off' ? 'Repeat off' : S.player.repeat === 'all' ? 'Repeat queue' : 'Repeat one');
  savePlayerState();
}

function peekNextId() {
  const p = S.player;
  if (!p.queue.length) return null;
  if (p.repeat === 'one') return p.queue[p.pos];
  if (p.pos + 1 < p.queue.length) return p.queue[p.pos + 1];
  if (p.repeat === 'all') return p.queue[0];
  return null;
}

async function loadAndPlay(id, { autoplay = true } = {}) {
  const t = S.byId.get(id);
  if (!t) return;
  const token = ++loadToken;
  const p = S.player;
  p.currentId = id;
  p.loading = true;
  try {
    const blob = await DB.getBlob(id);
    if (token !== loadToken) return;
    if (!blob) { p.loading = false; toast('Audio file is missing'); return; }
    engine.setSource(blob, engine.active);
    engine.setDeckFade(engine.active, 1);
    engine.baseSpeed = S.settings.speed;
    engine.setMod(S.settings.mods.alwaysOn ? S.settings.mods.active : 'flat');
    applyNorm(t);
    p.loading = false;
    updateNowUI();
    setMediaSession(t);
    if (S.ui.lyrics) loadLyricsFor(t);
    if (autoplay) await engine.play(engine.active);
  } catch (e) {
    console.error(e); p.loading = false; toast('Could not play that file');
  }
  if (token !== loadToken) return;
  // history
  t.playCount = (t.playCount || 0) + 1;
  t.lastPlayed = Date.now();
  DB.putTrack(t);
  DB.logPlay(id);
  bumpLib();
  savePlayerState();
  if (!t.analyzed) {
    analyzeTrack(t).then(() => { if (S.player.currentId === t.id) applyNorm(t); }).catch(() => {});
  }
}

function afterTrackStart(t, id) {
  t.playCount = (t.playCount || 0) + 1;
  t.lastPlayed = Date.now();
  DB.putTrack(t);
  DB.logPlay(id);
  bumpLib();
  updateNowUI();
  setMediaSession(t);
  if (S.ui.lyrics) loadLyricsFor(t);
  savePlayerState();
  if (!t.analyzed) {
    analyzeTrack(t).then(() => { if (S.player.currentId === t.id) applyNorm(t); }).catch(() => {});
  }
}

async function startCrossfade() {
  const p = S.player;
  if (p.xfading) return;
  const nextId = peekNextId();
  if (!nextId) return;
  const cf = S.settings.crossfade;
  const t = S.byId.get(nextId);
  if (!t) return;
  const token = loadToken; // if a manual skip loads a new track mid-fade, abandon the flip
  p.xfading = true;
  const cur = engine.active, other = 1 - cur;
  try {
    const blob = await DB.getBlob(nextId);
    if (!blob) { p.xfading = false; return; }
    engine.setSource(blob, other);
    engine.setDeckFade(other, 0);
    engine.baseSpeed = S.settings.speed;
    engine.setMod(S.settings.mods.alwaysOn ? S.settings.mods.active : 'flat');
    await engine.play(other);
    await engine.fade(cur, 0, other, 1, Math.max(200, cf * 1000));
    if (token !== loadToken) {
      // a new track was loaded during the fade — don't hijack it
      engine.pause(other);
      engine.seek(0, other);
      engine.setDeckFade(other, 0);
      p.xfading = false;
      return;
    }
    engine.pause(cur);
    engine.seek(0, cur);
    engine.setDeckFade(cur, 1);
    engine.active = other;
    if (p.repeat === 'one') { p.pos = p.pos; }
    else if (p.pos + 1 < p.queue.length) p.pos++;
    else if (p.repeat === 'all') p.pos = 0;
    p.currentId = nextId;
    p.xfading = false;
    afterTrackStart(t, nextId);
  } catch (e) { console.error(e); p.xfading = false; }
}

function next(auto = false) {
  const p = S.player;
  if (p.xfading || !p.queue.length) return;
  if (p.repeat === 'one' && auto) { engine.seek(0); engine.play(); return; }
  let np = p.pos + 1;
  if (np >= p.queue.length) {
    if (p.repeat === 'all' || !auto) np = 0;
    else { p.playing = false; setPlayingUI(); return; }
  }
  p.pos = np;
  loadAndPlay(p.queue[p.pos]);
}

function prev() {
  const p = S.player;
  if (!p.queue.length) return;
  const a = engine.deck().audio;
  if (a.currentTime > 3) { engine.seek(0); updateProgressUI(a); return; }
  let pp = p.pos - 1;
  if (pp < 0) pp = p.queue.length - 1;
  p.pos = pp;
  loadAndPlay(p.queue[p.pos]);
}

function togglePlay() {
  const p = S.player;
  if (!p.currentId) {
    const list = ctxTracks('songs');
    if (!list.length) { toast('Add some music first'); return; }
    playQueue(list.map(t => t.id), 0, { shuffle: true });
    return;
  }
  if (p.playing) engine.pause(engine.active);
  else {
    const a = engine.deck().audio;
    if (a.ended) engine.seek(0);
    engine.play(engine.active);
  }
}

function playNextInQueue(id) {
  const p = S.player;
  if (!S.byId.has(id)) return;
  p.queue.splice(p.pos + 1, 0, id);
  p.base.splice(p.base.indexOf(p.currentId) + 1, 0, id);
  toast('Playing next');
  if (S.ui.sheet === 'queue') renderQueue();
}
function addToQueue(id) {
  const p = S.player;
  if (!S.byId.has(id)) return;
  p.queue.push(id);
  p.base.push(id);
  toast('Added to queue');
  if (!p.currentId) { p.pos = p.queue.length - 1; loadAndPlay(id); }
  if (S.ui.sheet === 'queue') renderQueue();
}

/* ============================================================
   PROGRESS / TICK
   ============================================================ */
let lastSlow = 0;
let lastViz = 0;
function loop(ts) {
  requestAnimationFrame(loop);
  if (!S.player.playing) return;
  const a = engine.deck().audio;
  updateProgressUI(a);
  if (ts - lastSlow > 400) {
    lastSlow = ts;
    updateLyricsTick(a.currentTime);
    updatePosState(a);
  }
  // visualizer at ~30fps is indistinguishable from 60 but halves the canvas work
  if (ts - lastViz > 33) { lastViz = ts; drawViz(); }
}

/* Hot playback elements are stable (never recreated), so cache the refs and skip
   redundant textContent writes — this runs on every animation frame. */
const _hot = {};
const hot = id => _hot[id] || (_hot[id] = document.getElementById(id));
function updateProgressUI(a) {
  if (S.ui.dragging) return;
  const dur = isFinite(a.duration) ? a.duration : 0;
  const cur = a.currentTime || 0;
  const ratio = dur ? clamp(cur / dur, 0, 1) : 0;
  const seek = hot('seek');
  seek.value = Math.round(ratio * 1000);
  seek.style.setProperty('--p', (ratio * 100) + '%');
  const curStr = fmt(cur);
  const tc = hot('t-cur'); if (tc.textContent !== curStr) tc.textContent = curStr;
  const durStr = fmt(dur);
  const td = hot('t-dur'); if (td.textContent !== durStr) td.textContent = durStr;
  hot('mini-progress-fill').style.width = (ratio * 100) + '%';
  updateLyricsTick(cur);
}

function updatePosState(a) {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  try {
    const dur = a.duration;
    if (!isFinite(dur) || dur <= 0) return;
    navigator.mediaSession.setPositionState({ duration: dur, playbackRate: a.playbackRate || 1, position: clamp(a.currentTime || 0, 0, dur) });
  } catch { /* ignore */ }
}

/* ============================================================
   MEDIA SESSION
   ============================================================ */
async function setMediaSession(t) {
  if (!('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  const url = await coverUrl(t.id);
  try {
    ms.metadata = new MediaMetadata({
      title: t.title,
      artist: t.artist,
      album: t.album || '',
      artwork: url ? [
        { src: url, sizes: '96x96', type: 'image/jpeg' },
        { src: url, sizes: '256x256', type: 'image/jpeg' },
        { src: url, sizes: '512x512', type: 'image/jpeg' },
      ] : [],
    });
  } catch { /* ignore */ }
}

function initMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  const safe = (name, fn) => { try { ms.setActionHandler(name, fn); } catch { /* unsupported */ } };
  safe('play', () => engine.play(engine.active));
  safe('pause', () => engine.pause(engine.active));
  safe('previoustrack', () => prev());
  safe('nexttrack', () => next());
  safe('seekto', d => { if (d.seekTime != null) engine.seek(d.seekTime); updateProgressUI(engine.deck().audio); });
  safe('seekbackward', d => engine.seek(Math.max(0, engine.deck().audio.currentTime - (d.seekOffset || 10))));
  safe('seekforward', d => engine.seek(engine.deck().audio.currentTime + (d.seekOffset || 10)));
  safe('stop', () => engine.pauseAll());
}

/* ============================================================
   LYRICS
   ============================================================ */
const LYR = { trackId: null, parsed: null, lines: [], active: -1, loading: false, abort: null, source: '' };

async function loadLyricsFor(t, force = false) {
  const box = $('#np-lyrics');
  if (LYR.trackId === t.id && LYR.parsed && !force) { renderLyricsUI(); return; }
  if (LYR.abort) LYR.abort.abort();
  LYR.trackId = t.id; LYR.parsed = null; LYR.lines = []; LYR.active = -1; LYR.source = '';
  box.innerHTML = `<div class="src" style="padding-top:46%">Looking up lyrics…</div>`;

  let rec = force ? null : await DB.getLyrics(t.id);
  if (rec && rec.lrc) {
    LYR.parsed = parseLRC(rec.lrc); LYR.source = rec.source || 'saved';
  }
  if (!LYR.parsed && t.unsyncedLyrics) {
    LYR.parsed = parseLRC(t.unsyncedLyrics); LYR.source = 'file tags';
  }
  if (!LYR.parsed && S.settings.autoLyrics) {
    try {
      const ac = new AbortController(); LYR.abort = ac;
      const res = await fetchLyrics(t, ac.signal);
      if (res && res.lrc) {
        rec = { trackId: t.id, lrc: res.lrc, source: res.source, updatedAt: Date.now() };
        await DB.putLyrics(rec);
        LYR.parsed = parseLRC(res.lrc); LYR.source = res.source;
      }
    } catch (e) { if (e.name === 'AbortError') return; }
  }
  if (LYR.trackId !== t.id) return;
  renderLyricsUI();
}

function renderLyricsUI() {
  const box = $('#np-lyrics');
  const P = LYR.parsed;
  if (!P) {
    box.innerHTML = `<div class="src" style="padding-top:44%">No lyrics found</div>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;padding:0 20px">
        <button class="pillbtn" data-action="lyrics-retry">Search again</button>
        <button class="pillbtn" data-action="lyrics-paste">Paste lyrics</button>
      </div>`;
    LYR.lines = []; LYR.active = -1;
    return;
  }
  if (P.synced) {
    box.innerHTML = P.synced.map((l, i) => `<div class="ll" data-action="lyrics-seek" data-i="${i}" data-t="${l.t}">${esc(l.text)}</div>`).join('')
      + `<div class="src">${esc(LYR.source === 'lrclib' ? 'Lyrics · LRCLIB' : LYR.source === 'manual' ? 'Lyrics · pasted' : 'Lyrics · ' + LYR.source)}</div>`;
    LYR.lines = [...box.querySelectorAll('.ll')];
    LYR.active = -1;
    box.scrollTop = 0;
    updateLyricsTick(engine.deck().audio.currentTime || 0, true);
  } else {
    box.innerHTML = `<div class="src">Lyrics · not time-synced</div>` + P.plain.map(l => `<div class="ll plain">${esc(l)}</div>`).join('');
    LYR.lines = [];
    LYR.active = -1;
  }
}

function updateLyricsTick(time, force = false) {
  if (!S.ui.lyrics || !LYR.parsed || !LYR.parsed.synced || !LYR.lines.length) return;
  const lines = LYR.lines;
  let lo = 0, hi = lines.length - 1, idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (parseFloat(lines[mid].dataset.t) <= time + 0.15) { idx = mid; lo = mid + 1; } else hi = mid - 1;
  }
  if (idx === LYR.active && !force) return;
  LYR.active = idx;
  lines.forEach((el, i) => {
    el.classList.toggle('active', i === idx);
    el.classList.toggle('near', Math.abs(i - idx) === 1);
  });
  const box = $('#np-lyrics');
  if (idx >= 0) {
    const el = lines[idx];
    const top = el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2;
    box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }
}

function toggleLyrics(force) {
  S.ui.lyrics = force != null ? force : !S.ui.lyrics;
  const box = $('#np-lyrics'), wrap = $('#np-artwrap');
  box.hidden = !S.ui.lyrics;
  wrap.style.visibility = S.ui.lyrics ? 'hidden' : 'visible';
  wrap.style.position = S.ui.lyrics ? 'absolute' : '';
  $$('.np-tools .tool')[0].classList.toggle('on', S.ui.lyrics);
  const t = S.player.currentId && S.byId.get(S.player.currentId);
  if (S.ui.lyrics && t) { loadLyricsFor(t); }
}

async function lyricsRetry() {
  const t = S.player.currentId && S.byId.get(S.player.currentId);
  if (!t) return;
  await DB.putLyrics({ trackId: t.id, lrc: '', source: 'none', updatedAt: 0 });
  loadLyricsFor(t, true);
}
async function lyricsPaste() {
  const t = S.player.currentId && S.byId.get(S.player.currentId);
  if (!t) return;
  const txt = window.prompt('Paste lyrics (LRC with [mm:ss.xx] timestamps for karaoke, or plain text):');
  if (!txt || !txt.trim()) return;
  await DB.putLyrics({ trackId: t.id, lrc: txt, source: 'manual', updatedAt: Date.now() });
  loadLyricsFor(t, true);
  toast('Lyrics saved');
}

/* ============================================================
   VISUALIZER
   ============================================================ */
const vizBuf = new Uint8Array(128);
let vizCtx = null;
function drawViz() {
  const wrap = $('#np-artwrap');
  const canvas = $('#np-viz');
  if (!canvas || S.ui.lyrics) return;
  const show = S.settings.showViz && S.player.playing;
  wrap.classList.toggle('viz', show);
  if (!show) return;
  if (!vizCtx) vizCtx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  vizCtx.clearRect(0, 0, W, H);
  if (!engine.getSpectrum(vizBuf)) return;
  // inline-style read: the accent is always set inline by applyAccent()/rainbowTick(),
  // so this avoids a getComputedStyle() style recalc on every animation frame.
  const accent = document.documentElement.style.getPropertyValue('--accent').trim() || '#f7941d';
  const bars = 40, gap = 6, bw = (W - gap * (bars - 1)) / bars;
  const grad = vizCtx.createLinearGradient(0, H, 0, H * 0.45);
  grad.addColorStop(0, accent); grad.addColorStop(1, 'rgba(255,255,255,0)');
  vizCtx.fillStyle = grad;
  for (let i = 0; i < bars; i++) {
    const v = vizBuf[Math.min(vizBuf.length - 1, Math.floor(i * 2.6))] / 255;
    const bh = Math.max(4, v * H * 0.42);
    const x = i * (bw + gap), y = H - bh - 14;
    vizCtx.beginPath();
    if (vizCtx.roundRect) vizCtx.roundRect(x, y, bw, bh, bw / 2); else vizCtx.rect(x, y, bw, bh);
    vizCtx.fill();
  }
}

/* ============================================================
   FAVORITES
   ============================================================ */
async function toggleFav(id) {
  const t = S.byId.get(id || S.player.currentId);
  if (!t) return;
  t.favorite = !t.favorite;
  await DB.putTrack(t);
  bumpLib();
  // instant heart feedback on every visible row
  $$('.rowfav').forEach(b => {
    if (b.dataset.id !== t.id) return;
    b.classList.toggle('on', !!t.favorite);
    b.setAttribute('aria-label', t.favorite ? 'Remove from Liked Songs' : 'Add to Liked Songs');
  });
  toast(t.favorite ? 'Added to Liked Songs' : 'Removed from Liked Songs');
  await updateNowUI();
  if (S.view === 'detail' || S.view === 'library') rerenderActive();
}

/* ============================================================
   STATE PERSISTENCE
   ============================================================ */
let saveTimer = null;
function savePlayerState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const a = engine.deck().audio;
    try {
      localStorage.setItem('vibify.player', JSON.stringify({
        queue: S.player.queue, base: S.player.base, pos: S.player.pos, currentId: S.player.currentId,
        position: a.currentTime || 0, shuffle: S.player.shuffle, repeat: S.player.repeat, volume: engine.volume,
      }));
    } catch { /* quota */ }
  }, 300);
}

function saveSettings() {
  DB.metaSet('settings', S.settings);
}

/* ============================================================
   IMPORT PIPELINE
   ============================================================ */
const AUDIO_RE = /\.(mp3|m4a|mp4|aac|flac|ogg|oga|opus|wav|weba|webm)$/i;
const isAudioFile = f => (f.type && f.type.startsWith('audio/')) || AUDIO_RE.test(f.name);
const isLrcFile = f => /\.(lrc|txt)$/i.test(f.name) && !isAudioFile(f);
const baseName = n => String(n || '').replace(/\.[^.]+$/, '').toLowerCase().trim();
let importRunning = false;

function showImportBar(text) {
  let el = $('#importbar');
  if (!el) {
    el = document.createElement('div');
    el.id = 'importbar'; el.className = 'importbar';
    el.innerHTML = `<div class="it"><span id="ib-text"></span><span id="ib-count"></span></div><div class="ib"><div id="ib-fill"></div></div>`;
    document.body.appendChild(el);
  }
  $('#ib-text').textContent = text;
  $('#ib-count').textContent = '';
  $('#ib-fill').style.width = '0%';
  return el;
}
function updateImportBar(el, done, total, name) {
  $('#ib-count').textContent = `${done}/${total}`;
  $('#ib-fill').style.width = (done / total * 100) + '%';
  $('#ib-text').textContent = 'Importing · ' + (name || '');
}
function hideImportBar(el) { if (el) el.remove(); }

async function importFiles(fileList) {
  const all = [...fileList];
  const lrcFiles = all.filter(isLrcFile);
  const files = all.filter(isAudioFile);
  if (!files.length && lrcFiles.length) { await attachLyricFiles(lrcFiles); return; }
  if (!files.length) { toast('No audio files selected'); return; }
  if (importRunning) { toast('Import already running…'); return; }
  importRunning = true;
  const bar = showImportBar(`Importing ${files.length} file${files.length === 1 ? '' : 's'}…`);
  const fill = S.ui.fill; S.ui.fill = null;
  const imported = [];
  let ok = 0, skipped = 0, failed = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    try {
      const id = hashId(`${f.name}|${f.size}|${f.lastModified}`);
      if (S.byId.has(id)) { skipped++; imported.push(S.byId.get(id)); }
      else {
        const tags = await readTags(f);
        let duration = tags.durationHint || 0;
        if (!duration) duration = await readDuration(f);
        const t = {
          id, title: tags.title, artist: tags.artist, album: tags.album, albumArtist: tags.albumArtist,
          genre: tags.genre, year: tags.year, trackNo: tags.trackNo, discNo: tags.discNo,
          bpm: tags.bpm, key: tags.key, comment: tags.comment,
          unsyncedLyrics: tags.unsyncedLyrics || '',
          explicit: !!tags.explicit,
          duration, size: f.size, mime: f.type || '', fileName: f.name,
          addedAt: Date.now(), playCount: 0, lastPlayed: 0, favorite: false,
          loudness: null, peaks: null, analyzed: false,
        };
        await DB.putBlob(id, f);
        if (tags.cover) await DB.putCover(id, tags.cover);
        await DB.putTrack(t);
        S.tracks.push(t); S.byId.set(id, t);
        imported.push(t);
        ok++;
      }
    } catch (e) { console.error('import failed', f.name, e); failed++; }
    updateImportBar(bar, i + 1, files.length, f.name);
    if (i % 3 === 2) await new Promise(r => setTimeout(r, 0));
  }
  if (lrcFiles.length) await attachLyricFiles(lrcFiles);
  hideImportBar(bar);
  importRunning = false;
  let placed = 0;
  try {
    if (fill) placed += await attachPending(fill.plId, fill.pid, imported[0]);
    placed += await reconcilePending(imported);
  } catch (e) { console.warn('pending reconcile failed', e); }
  toast(`Imported ${ok} song${ok === 1 ? '' : 's'}${skipped ? ` · ${skipped} already there` : ''}${failed ? ` · ${failed} failed` : ''}${placed ? ` · ${placed} placed in playlist${placed === 1 ? '' : 's'}` : ''}`);
  bumpLib();
  rerenderActive();
  if (S.ui.addPl) openAddSongs(S.ui.addPl);
  setTimeout(() => analyzePending(), 400);
}

/* Attach .lrc files to tracks by matching file names */
async function attachLyricFiles(lrcFiles) {
  let n = 0;
  const byBase = new Map();
  for (const t of S.tracks) {
    byBase.set(baseName(t.fileName), t);
    byBase.set(baseName(t.title), t);
  }
  for (const f of lrcFiles) {
    const key = baseName(f.name);
    const t = byBase.get(key);
    if (!t) continue;
    try {
      const text = await f.text();
      if (!text.trim()) continue;
      await DB.putLyrics({ trackId: t.id, lrc: text, source: 'file', updatedAt: Date.now() });
      n++;
    } catch (e) { console.warn('lrc', f.name, e); }
  }
  if (n) toast(`Attached lyrics to ${n} track${n === 1 ? '' : 's'}`);
  const cur = S.player.currentId && S.byId.get(S.player.currentId);
  if (cur && S.ui.lyrics) loadLyricsFor(cur, true);
}

/* ============================================================
   ANALYSIS (loudness + waveform)
   ============================================================ */
let analyzing = false;
async function analyzePending() {
  if (analyzing) return;
  const pending = S.tracks.filter(t => !t.analyzed);
  if (!pending.length) return;
  analyzing = true;
  const bar = showImportBar(`Analyzing ${pending.length} tracks…`);
  let done = 0;
  for (const t of pending) {
    try { await analyzeTrack(t); } catch (e) { console.warn('analyze', e); }
    done++;
    updateImportBar(bar, done, pending.length, t.title);
    if (done % 2 === 0) await new Promise(r => setTimeout(r, 40));
  }
  hideImportBar(bar);
  analyzing = false;
  toast('Library analysis complete');
  const cur = S.player.currentId && S.byId.get(S.player.currentId);
  if (cur) applyNorm(cur);
}

async function analyzeTrack(t) {
  if (t.analyzed) return;
  if ((t.size || 0) > 32 * 1024 * 1024) { t.analyzed = true; await DB.putTrack(t); return; }
  const blob = await DB.getBlob(t.id);
  if (!blob) { t.analyzed = true; return; }
  try {
    const buf = await blob.arrayBuffer();
    const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const ctx = new AC(1, 1, 44100);
    const audio = await ctx.decodeAudioData(buf);
    const ch = Math.min(2, audio.numberOfChannels);
    const len = audio.length;
    let sum = 0, n = 0;
    const step = Math.max(1, Math.floor(len / 180000));
    for (let c = 0; c < ch; c++) {
      const d = audio.getChannelData(c);
      for (let i = 0; i < len; i += step) { const v = d[i]; sum += v * v; n++; }
    }
    const rms = Math.sqrt(sum / Math.max(1, n));
    t.loudness = rms > 0 ? 20 * Math.log10(rms) : -70;
    const d0 = audio.getChannelData(0);
    const buckets = 64, peaks = [];
    const per = Math.floor(len / buckets);
    for (let b = 0; b < buckets; b++) {
      let mx = 0;
      const s = b * per, e = Math.min(len, s + per);
      const st = Math.max(1, Math.floor((e - s) / 3000));
      for (let i = s; i < e; i += st) { const v = Math.abs(d0[i]); if (v > mx) mx = v; }
      peaks.push(Math.round(mx * 100));
    }
    t.peaks = peaks;
    if (!t.duration && audio.duration) t.duration = audio.duration;
  } catch (e) { console.warn('analyze failed', t.title, e); }
  t.analyzed = true;
  await DB.putTrack(t);
}

/* ============================================================
   OVERLAYS / SHEETS
   ============================================================ */
const openSheets = [];

function syncScrim() {
  const on = openSheets.some(id => id === 'sheet' || id === 'queue');
  $('#scrim').classList.toggle('on', on);
}

function openOverlay(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('open');
  el.setAttribute('aria-hidden', 'false');
  openSheets.push(id);
  history.pushState({ ov: id }, '');
  syncScrim();
}

function closeTopOverlay() {
  const id = openSheets.pop();
  if (!id) return;
  const el = document.getElementById(id);
  if (el) { el.classList.remove('open'); el.setAttribute('aria-hidden', 'true'); }
  if (id === 'sheet') {
    S.ui.sheet = null;
    const panel = $('#sheet-panel');
    if (panel) panel.classList.remove('wide');
    if (S.ui.addPl) {
      const plId = S.ui.addPl;
      S.ui.addPl = null;
      if (S.view === 'detail' && S.detail && S.detail.kind === 'playlist' && S.detail.key === plId) rerenderActive();
    } else if (S.view === 'settings') {
      renderView();
    } else if (S.view === 'home' || S.view === 'library' || S.view === 'search') {
      rerenderActive();
    }
  }
  if (id === 'queue') { const qb = $('#queue-body'); if (qb) qb.dataset.open = '0'; }
  syncScrim();
}

function dismissOverlay() { if (openSheets.length) history.back(); }

function openSheet(title, html) {
  S.ui.sheet = 'sheet';
  S.ui.addPl = null;
  const panel = $('#sheet-panel');
  if (panel) panel.classList.remove('wide');
  $('#sheet-title').textContent = title;
  $('#sheet-body').innerHTML = html;
  $('#sheet-body').scrollTop = 0;
  hydrateCovers($('#sheet-body'));
  if (!openSheets.includes('sheet')) openOverlay('sheet');
}
function closeSheet() { if (openSheets.includes('sheet')) history.back(); }

function openNowPlaying() {
  if (!S.player.currentId) { toast('Nothing playing'); return; }
  if (!openSheets.includes('nowplaying')) openOverlay('nowplaying');
}
function closeNowPlaying() {
  const i = openSheets.indexOf('nowplaying');
  if (i < 0) return;
  while (openSheets.length > i) { history.back(); break; }
}
function openQueue() {
  renderQueue();
  $('#queue-body').dataset.open = '1';
  if (!openSheets.includes('queue')) openOverlay('queue');
}

/* ---------- customizer ---------- */
function refreshCustomizeSheet() {
  if (S.ui.sheet !== 'customize' || !openSheets.includes('sheet')) return;
  const body = $('#sheet-body');
  if (!body) return;
  const st = body.scrollTop;
  body.innerHTML = R.renderCustomize({ s: S.settings });
  body.scrollTop = st;
}
function openCustomize() {
  openSheet('Customize', R.renderCustomize({ s: S.settings }));
  S.ui.sheet = 'customize';
  const panel = $('#sheet-panel');
  if (panel) panel.classList.add('wide');
  syncAccentDots();
}
function moveCustom(key, id, dir) {
  normalizeCustomSettings();
  const arr = S.settings[key];
  const i = arr.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
  saveSettings();
  applyCustomization();
  refreshCustomizeSheet();
  if (key === 'homeOrder' && S.view === 'home') renderView();
}
function toggleCustomHidden(key, id) {
  normalizeCustomSettings();
  const arr = S.settings[key];
  const i = arr.indexOf(id);
  if (i >= 0) arr.splice(i, 1);
  else {
    if (key === 'tabHidden') {
      const visible = TAB_IDS.filter(t => !arr.includes(t));
      if (visible.length <= 1) { toast('Keep at least one tab in the dock'); return; }
    }
    arr.push(id);
  }
  saveSettings();
  applyCustomization();
  refreshCustomizeSheet();
  if (S.view === 'home') renderView();
}
function resetCustomization() {
  const keep = ['crossfade', 'normalize', 'eqOn', 'eqName', 'eq', 'preamp', 'speed', 'rainbowSpeed', 'showViz', 'autoLyrics', 'mods'];
  for (const k of Object.keys(DEFAULT_SETTINGS)) {
    if (keep.includes(k)) continue;
    S.settings[k] = Array.isArray(DEFAULT_SETTINGS[k]) ? DEFAULT_SETTINGS[k].slice() : DEFAULT_SETTINGS[k];
  }
  normalizeCustomSettings();
  saveSettings();
  applyCustomization();
  refreshCustomizeSheet();
  if (S.view === 'home' || S.view === 'library' || S.view === 'search') renderView();
  toast('Customization reset');
}

/* ---------- queue ---------- */
function renderQueue() {
  const p = S.player;
  const qb = $('#queue-body');
  if (!p.queue.length) { qb.innerHTML = `<div class="empty">${IC.queue}<b>Queue is empty</b>Play something and upcoming tracks show up here.</div>`; return; }
  const cur = S.byId.get(p.queue[p.pos]);
  const up = p.queue.slice(p.pos + 1).map(id => S.byId.get(id)).filter(Boolean);
  let html = `<div class="section-head" style="margin-top:4px"><h2>Now playing</h2></div>`;
  if (cur) html += `<div class="list">${R.trackRow(cur, { playingId: cur.id })}</div>`;
  html += `<div class="section-head" style="margin-top:18px"><h2>Next up</h2><span style="font-size:11.5px;color:var(--text-3)">${up.length} tracks</span></div>`;
  if (!up.length) html += `<div class="empty" style="padding:22px">End of queue.</div>`;
  else html += `<div class="list">${up.map((t, i) => `<div class="row" data-action="queue-jump" data-pos="${p.pos + 1 + i}">
      <div class="idx">${i + 1}</div>
      ${coverBox('thumb', t.id)}
      <div class="txt"><div class="rt">${esc(t.title)}</div><div class="rs">${esc(t.artist)}</div></div>
      <div class="dur">${fmt(t.duration)}</div>
      <button class="more" data-action="queue-remove" data-pos="${p.pos + 1 + i}" aria-label="Remove">${IC.more}</button>
    </div>`).join('')}</div>`;
  qb.innerHTML = html;
  hydrateCovers(qb);
}

/* ---------- track menu ---------- */
function openTrackMenu(id, playlistId) {
  const t = S.byId.get(id);
  if (!t) return;
  const plRef = playlistId ? S.playlists.find(p => p.id === playlistId) : null;
  const inPl = !!(plRef && plRef.trackIds.includes(id));
  const pi = inPl ? plRef.trackIds.indexOf(id) : -1;
  const html = `
    <button class="menu-item" data-action="play-now" data-id="${esc(id)}">${IC.play}<span>Play now</span></button>
    <button class="menu-item" data-action="play-next" data-id="${esc(id)}">${IC.queue}<span>Play next</span></button>
    <button class="menu-item" data-action="add-queue" data-id="${esc(id)}">${IC.plus}<span>Add to queue</span></button>
    <button class="menu-item" data-action="open-add-pl" data-id="${esc(id)}">${IC.playlist}<span>Add to playlist</span></button>
    <button class="menu-item" data-action="menu-fav" data-id="${esc(id)}">${IC.heart}<span>${t.favorite ? 'Remove from Liked Songs' : 'Add to Liked Songs'}</span></button>
    <button class="menu-item" data-action="open-detail" data-kind="album" data-key="${esc(t.album + '\u241f' + (t.albumArtist || t.artist))}">${IC.disc}<span>Go to album</span></button>
    <button class="menu-item" data-action="open-detail" data-kind="artist" data-key="${esc(t.artist)}">${IC.person}<span>Go to artist</span></button>
    <button class="menu-item" data-action="track-info" data-id="${esc(id)}">${IC.info}<span>Track info</span></button>
    ${inPl ? `<button class="menu-item" data-action="pl-move" data-pl="${esc(playlistId)}" data-id="${esc(id)}" data-dir="-1"${pi <= 0 ? ' disabled' : ''}>${IC.up}<span>Move up</span></button>
    <button class="menu-item" data-action="pl-move" data-pl="${esc(playlistId)}" data-id="${esc(id)}" data-dir="1"${pi >= plRef.trackIds.length - 1 ? ' disabled' : ''}>${IC.down}<span>Move down</span></button>
    <button class="menu-item" data-action="pl-remove" data-id="${esc(id)}" data-pl="${esc(playlistId)}">${IC.trash}<span>Remove from this playlist</span></button>` : ''}
    <button class="menu-item danger" data-action="delete-track" data-id="${esc(id)}">${IC.trash}<span>Delete from library</span></button>`;
  openSheet(t.title, html);
}

function openTrackInfo(id) {
  const t = S.byId.get(id);
  if (!t) return;
  const kbps = t.duration ? Math.round((t.size * 8) / t.duration / 1000) : 0;
  const rows = [
    ['Title', t.title], ['Artist', t.artist], ['Album', t.album],
    ['Album artist', t.albumArtist || '—'], ['Genre', t.genre || '—'],
    ['Year', t.year || '—'], ['Track', t.trackNo ? `${t.trackNo}${t.discNo ? ` (disc ${t.discNo})` : ''}` : '—'],
    ['Duration', fmt(t.duration)], ['File', t.fileName || '—'],
    ['Format', (t.mime || 'audio').split('/').pop().toUpperCase()],
    ['Size', (t.size / 1048576).toFixed(2) + ' MB'], ['Bitrate', kbps ? `~${kbps} kbps` : '—'],
    ['Loudness', t.loudness != null ? t.loudness.toFixed(1) + ' dBFS' : 'not analyzed'],
    ['BPM / Key', [t.bpm || '—', t.key || ''].filter(Boolean).join(' · ')],
    ['Plays', t.playCount || 0],
    ['Added', new Date(t.addedAt).toLocaleDateString()],
  ];
  openSheet('Track info', `<div style="padding-bottom:8px">${rows.map(([k, v]) => `<div class="setting" style="padding:11px 2px"><div class="lbl"><span>${esc(k)}</span><b style="margin-top:3px;word-break:break-word">${esc(v)}</b></div></div>`).join('')}</div>`);
}

/* ---------- playlists ---------- */
async function createPlaylist(name, firstTrackId) {
  const pl = { id: uid('pl_'), name: name.trim() || 'New playlist', trackIds: firstTrackId ? [firstTrackId] : [], createdAt: Date.now(), updatedAt: Date.now() };
  S.playlists.push(pl);
  await DB.putPlaylist(pl);
  return pl;
}

function openAddSongs(plId) {
  const pl = S.playlists.find(p => p.id === plId);
  if (!pl) return;
  const tracks = [...S.tracks].sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  if (!tracks.length) {
    openSheet('Add songs', `<div class="empty">${IC.note}<b>No songs in your library yet</b>Import audio files first, then add them here.<br>
      <button class="btn primary" data-action="import" style="margin-top:16px">${IC.upload}<span>Add files</span></button></div>`);
    return;
  }
  const added = id => pl.trackIds.includes(id);
  const rows = tracks.map(t => {
    const has = added(t.id);
    const search = (t.title + ' ' + (t.artist || '') + ' ' + (t.album || '')).toLowerCase();
    return `<div class="row addsong-row" data-search="${esc(search)}">
      ${coverBox('thumb', t.id)}
      <div class="txt"><div class="rt">${R.titleHtml(t.title)}${t.explicit ? '<span class="explicit" aria-label="Explicit">E</span>' : ''}</div><div class="rs">${esc(t.artist || '')}</div></div>
      <button class="addbtn${has ? ' added' : ''}" data-action="add-song-pl" data-pl="${esc(pl.id)}" data-id="${esc(t.id)}" aria-label="${has ? 'Already in this playlist' : 'Add to playlist'}">${has ? IC.check : IC.plus}</button>
    </div>`;
  }).join('');
  const count = pl.trackIds.filter(id => S.byId.has(id)).length;
  openSheet('Add songs', `<div class="addsong-top">
      <input id="addsong-search" type="search" placeholder="Search your songs" autocomplete="off" spellcheck="false">
      <div class="addsong-meta"><span id="addsong-count">${count} of ${tracks.length} in playlist</span>
        <button class="btn sm" data-action="add-songs-import">${IC.upload}<span>Import</span></button></div>
    </div>
    <div class="addsong-list">${rows}</div>`);
  S.ui.addPl = pl.id;
}

function openAddToPlaylist(trackId) {
  const html = `<button class="menu-item" data-action="new-playlist-for" data-id="${esc(trackId)}">${IC.plus}<span>New playlist…</span></button>`
    + (S.playlists.length
      ? S.playlists.map(pl => `<button class="menu-item" data-action="pl-add" data-pl="${esc(pl.id)}" data-id="${esc(trackId)}">${IC.playlist}<span>${esc(pl.name)}<span class="sub">${pl.trackIds.length} song${pl.trackIds.length === 1 ? '' : 's'}</span></span></button>`).join('')
      : `<div class="empty" style="padding:22px">No playlists yet — create one above.</div>`);
  openSheet('Add to playlist', html);
}

function openPlaylistMenu(plId) {
  const pl = S.playlists.find(p => p.id === plId);
  if (!pl) return;
  openSheet(pl.name, `
    <button class="menu-item" data-action="pl-play" data-pl="${esc(plId)}">${IC.play}<span>Play</span></button>
    <button class="menu-item" data-action="pl-reorder" data-id="${esc(plId)}">${IC.grip}<span>Reorder songs</span></button>
    <button class="menu-item" data-action="pl-rename" data-pl="${esc(plId)}">${IC.edit}<span>Rename</span></button>
    <button class="menu-item danger" data-action="pl-delete" data-pl="${esc(plId)}">${IC.trash}<span>Delete playlist</span></button>`);
}

/* ---------- EQ ---------- */
function eqSliderHtml() {
  const s = S.settings;
  return `<div class="eq-bands">${EQ_FREQS.map((f, i) => `<div class="eq-band">
      <b data-eq-val="${i}">${s.eq[i] > 0 ? '+' : ''}${s.eq[i]}</b>
      <input type="range" min="-12" max="12" step="1" value="${s.eq[i]}" data-eq="${i}" style="--p:${((s.eq[i] + 12) / 24) * 100}%" aria-label="${f} Hz">
      <label>${f >= 1000 ? (f / 1000) + 'k' : f}</label>
    </div>`).join('')}</div>`;
}

function openEQ() {
  const s = S.settings;
  openSheet('Equalizer', `
    <div class="presets">${Object.keys(EQ_PRESETS).map(n => `<button class="chip${s.eqName === n ? ' active' : ''}" data-action="eq-preset" data-name="${esc(n)}">${esc(n)}</button>`).join('')}</div>
    ${eqSliderHtml()}
    <div class="setting" style="border-bottom:0;padding-top:4px"><div class="lbl"><b>Enable equalizer</b><span>${s.eqOn ? 'Active' : 'Bypassed'}</span></div>
      <label class="switch"><input type="checkbox" data-set="eqOn" ${s.eqOn ? 'checked' : ''}><i></i></label></div>
    <div class="setting" style="border-bottom:0"><div class="lbl"><b>Preamp</b><span id="preamp-val">${s.preamp > 0 ? '+' : ''}${s.preamp} dB</span></div>
      <input type="range" min="-12" max="6" step="1" value="${s.preamp}" data-preamp style="width:130px;--p:${((s.preamp + 12) / 18) * 100}%"></div>`);
}

/* ---------- sleep timer ---------- */
const sleep = { timer: null, until: 0, endOfTrack: false };
function setSleep(mins) {
  clearTimeout(sleep.timer);
  sleep.timer = null; sleep.until = 0; sleep.endOfTrack = false;
  if (!mins) { toast('Sleep timer off'); return; }
  sleep.until = Date.now() + mins * 60000;
  sleep.timer = setTimeout(async () => {
    sleep.until = 0;
    if (S.player.playing) {
      await engine.fade(engine.active, 1, engine.active, 0, 1800);
      engine.pause(engine.active);
      engine.setDeckFade(engine.active, 1);
    }
    toast('Sleep timer — paused');
  }, mins * 60000);
  toast(`Sleep timer set for ${mins} min`);
}
function openSleep() {
  const opts = [5, 10, 15, 30, 45, 60, 90];
  openSheet('Sleep timer', `
    <div class="empty" style="padding:6px 0 16px">${sleep.until ? `Pausing in ${Math.max(1, Math.round((sleep.until - Date.now()) / 60000))} min` : 'Music will fade out and pause automatically.'}</div>
    <div class="presets" style="flex-wrap:wrap;overflow:visible">${opts.map(m => `<button class="chip" data-action="sleep-set" data-min="${m}">${m} min</button>`).join('')}</div>
    <button class="menu-item" data-action="sleep-end">${IC.mic}<span>Pause at end of current track</span></button>
    <button class="menu-item danger" data-action="sleep-off">${IC.check}<span>Turn off timer</span></button>`);
}

/* ---------- music mods ---------- */
function openMods() {
  const s = S.settings.mods;
  const active = s.active;
  const presets = Object.entries(MOD_PRESETS).map(([k, m]) =>
    `<button class="chip${k === active ? ' active' : ''}" data-action="mod-preset" data-key="${esc(k)}">${esc(m.name)}${k === active ? ' ✓' : ''}</button>`
  ).join('');
  const d = S.ui.modDraft || { name: '', speed: 1, pitchFollow: false, lowpass: 22000, drive: 0, crackle: 0 };
  const lpPct = ((Math.max(400, d.lowpass) - 400) / 21600) * 100;
  const customList = (s.custom || []).map(c => `
    <div class="mod-custom-row" style="display:flex;gap:8px;align-items:center;padding:7px 0;border-bottom:1px solid var(--line)">
      <span style="flex:1;min-width:0">${esc(c.name || 'Custom')} <span style="font-size:11px;color:var(--text-3)">×${c.speed} ${c.pitchFollow ? '· pitch follows' : '· pitch lock'}</span></span>
      <button class="chip sm" data-action="mod-apply-custom" data-id="${esc(c.id)}">${IC.play}</button>
      <button class="menu-item danger sm" data-action="mod-delete-custom" data-id="${esc(c.id)}" style="padding:6px 8px">${IC.trash}</button>
    </div>`).join('');
  openSheet('Mods', `
    <div class="setting"><div class="lbl"><b>Always on</b><span>Applies to every track, even after reloading the app.</span></div>
      <label class="switch"><input type="checkbox" data-mod-field="alwaysOn" ${s.alwaysOn ? 'checked' : ''}><i></i></label></div>
    <div class="set-group"><div class="set-title">Presets</div><div class="panel"><div class="presets">${presets}</div>
      <p style="font-size:11px;color:var(--text-3);margin-top:8px">Nightcore &amp; Slowed shift pitch with speed. Sped Up keeps pitch. Lo-fi adds muffle, drive &amp; crackle.</p></div></div>
    <div class="set-group"><div class="set-title">Build your own mod</div><div class="panel">
      <div class="setting"><div class="lbl"><b>Name</b></div><input id="mod-name" type="text" placeholder="e.g. My Nightcore" value="${esc(d.name || '')}"></div>
      <div class="setting"><div class="lbl"><b>Speed</b><span id="mod-speed-val">${d.speed}×</span></div><input type="range" min="25" max="400" step="25" value="${d.speed * 100}" data-mod-field="speed" style="width:120px;--p:${((d.speed * 100 - 25) / 375) * 100}%"></div>
      <div class="setting"><div class="lbl"><b>Pitch follows speed</b><span>Off keeps pitch when speeding up.</span></div>
        <label class="switch"><input type="checkbox" data-mod-field="pitchFollow" ${d.pitchFollow ? 'checked' : ''}><i></i></label></div>
      <div class="setting"><div class="lbl"><b>Muffle (low-pass)</b><span id="mod-lp-val">${d.lowpass} Hz</span></div><input type="range" min="400" max="22000" step="100" value="${d.lowpass}" data-mod-field="lowpass" style="width:120px;--p:${lpPct}%"></div>
      <div class="setting"><div class="lbl"><b>Drive</b><span id="mod-drive-val">${Math.round(d.drive * 100)}</span></div><input type="range" min="0" max="100" step="5" value="${Math.round(d.drive * 100)}" data-mod-field="drive" style="width:120px;--p:${d.drive * 100}%"></div>
      <div class="setting"><div class="lbl"><b>Crackle</b><span id="mod-crackle-val">${Math.round(d.crackle * 100)}</span></div><input type="range" min="0" max="100" step="5" value="${Math.round(d.crackle * 100)}" data-mod-field="crackle" style="width:120px;--p:${d.crackle * 100}%"></div>
      <button class="btn primary" data-action="mod-custom-save" style="margin-top:10px">${IC.plus}<span>Save mod</span></button>
    </div></div>
    ${customList ? `<div class="set-group"><div class="set-title">Your mods</div><div class="panel">${customList}</div></div>` : ''}
  `);
  S.ui.sheet = 'mods';
}

/* ---------- storage ---------- */
async function refreshStorage() {
  const est = await DB.storageEstimate();
  const txt = $('#storage-txt'), fill = $('#storage-fill');
  if (!txt) return;
  if (!est) { txt.textContent = 'not available'; return; }
  const used = est.usage || 0, quota = est.quota || 0;
  txt.textContent = `${(used / 1048576).toFixed(1)} MB used${quota ? ` · ${(quota / 1073741824).toFixed(1)} GB available to this app` : ''}`;
  if (fill) fill.style.width = quota ? clamp((used / quota) * 100, 0.5, 100) + '%' : '0%';
}

/* ============================================================
   SETTINGS APPLY
   ============================================================ */
function hexToRgb(hex) {
  let h = String(hex || '').replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) h = 'f7941d';
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function normalizeCustomSettings() {
  const s = S.settings;
  s.homeOrder = R.normalizeOrder(s.homeOrder, HOME_IDS);
  s.homeHidden = (Array.isArray(s.homeHidden) ? s.homeHidden : []).filter(id => HOME_IDS.includes(id));
  s.tabOrder = R.normalizeOrder(s.tabOrder, TAB_IDS);
  s.tabHidden = (Array.isArray(s.tabHidden) ? s.tabHidden : []).filter(id => TAB_IDS.includes(id));
  if (!R.CANVASES.some(c => c.id === s.canvas)) s.canvas = 'ember';
  if (!R.SHAPES.some(x => x[0] === s.shape)) s.shape = 'soft';
  if (!R.DENSITIES.some(x => x[0] === s.density)) s.density = 'cozy';
  if (!TAB_IDS.includes(s.startTab)) s.startTab = 'home';
  if (typeof s.nickname !== 'string') s.nickname = '';
}

let rbRAF = null, rbHue = 0;
function rainbowTick() {
  const s = S.settings;
  const root = document.documentElement;
  const want = s.canvas === 'rainbow' || s.accent === 'rainbow';
  if (!want) {
    if (rbRAF) { cancelAnimationFrame(rbRAF); rbRAF = null; }
    // hand the inline overrides back to the canvas CSS
    root.style.removeProperty('--canvas-1');
    root.style.removeProperty('--canvas-2');
    root.style.removeProperty('--bg-1');
    return;
  }
  rbHue = (rbHue + (s.rainbowSpeed || 4)) % 360;
  if (s.accent === 'rainbow') {
    const h = rbHue;
    root.style.setProperty('--accent', `hsl(${h}, 90%, 56%)`);
    root.style.setProperty('--accent-2', `color-mix(in srgb, hsl(${h}, 90%, 56%) 68%, #fff)`);
    root.style.setProperty('--accent-ink', '#ffffff');
  }
  if (s.canvas === 'rainbow') {
    root.style.setProperty('--canvas-1', `hsla(${rbHue % 360}, 70%, 55%, 0.14)`);
    root.style.setProperty('--canvas-2', `hsla(${(rbHue + 170) % 360}, 70%, 55%, 0.08)`);
    root.style.setProperty('--bg-1', `hsl(${rbHue}, 10%, 9%)`);
  }
  rbRAF = requestAnimationFrame(rainbowTick);
}
function startRainbow() {
  // guard: only one loop may run; applyCustomization calls this on every change
  if (rbRAF) return;
  rbRAF = requestAnimationFrame(rainbowTick);
}

function applyAccent() {
  const root = document.documentElement;
  let accent = String(S.settings.accent || '');
  if (accent === 'rainbow') {
    root.style.setProperty('--accent-ink', '#ffffff');
    startRainbow();
    return;
  }
  if (!/^#[0-9a-f]{6}$/i.test(accent)) { S.settings.accent = DEFAULT_SETTINGS.accent; accent = DEFAULT_SETTINGS.accent; }
  const [r, g, b] = hexToRgb(accent);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-2', `color-mix(in srgb, ${accent} 68%, #fff)`);
  root.style.setProperty('--accent-ink', lum > 0.58 ? '#140d02' : '#ffffff');
}

function syncAccentDots() {
  const accent = String(S.settings.accent || '').toLowerCase();
  $$('.dot[data-color]').forEach(d => d.classList.toggle('on', String(d.dataset.color || '').toLowerCase() === accent));
  $$('.dot-custom').forEach(d => d.classList.toggle('on', accent !== 'rainbow' && !R.ACCENTS.some(c => c.toLowerCase() === accent)));
  if (accent !== 'rainbow') $$('#cz-accent').forEach(i => { if (String(i.value).toLowerCase() !== accent) i.value = accent; });
}

function renderTabbar() {
  const bar = $('#tabbar');
  if (!bar) return;
  normalizeCustomSettings();
  for (const id of TAB_IDS) {
    const b = bar.querySelector(`.tab[data-tab="${id}"]`);
    if (b) b.classList.toggle('hidden', S.settings.tabHidden.includes(id));
  }
  for (const id of S.settings.tabOrder) {
    const b = bar.querySelector(`.tab[data-tab="${id}"]`);
    if (b) bar.appendChild(b);
  }
  $$('#tabbar .tab').forEach(b => b.classList.toggle('active', b.dataset.tab === S.view));
}

function applyCustomization() {
  normalizeCustomSettings();
  applyAccent();
  const root = document.documentElement, s = S.settings;
  root.dataset.canvas = s.canvas;
  root.dataset.shape = s.shape;
  root.dataset.density = s.density;
  root.dataset.glow = s.glow === false ? 'off' : 'on';
  root.dataset.motion = s.motion === false ? 'off' : 'on';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', CANVAS_META[s.canvas] || '#080808');
  renderTabbar();
  startRainbow();
  if (booted && TAB_IDS.includes(S.view) && s.tabHidden.includes(S.view)) {
    const next = s.tabOrder.find(t => !s.tabHidden.includes(t)) || 'home';
    showView(next, true);
  }
}

function applySettings() {
  applyCustomization();
  engine.setVolume(engine.volume);
  engine.baseSpeed = S.settings.speed;
  engine.setMod(S.settings.mods.alwaysOn ? S.settings.mods.active : 'flat');
  engine.setEq(S.settings.eqOn ? S.settings.eq : EQ_PRESETS.Flat);
  engine.setPreamp(S.settings.preamp);
}

/* ============================================================
   ACTION TABLE
   ============================================================ */
const later = (fn, ms = 130) => setTimeout(fn, ms);

const actions = {
  'play-row': el => {
    const ctxEl = el.closest('[data-ctx]');
    const ctx = ctxEl ? ctxEl.dataset.ctx : 'songs';
    const ids = ctxTracks(ctx).map(t => t.id);
    const i = ids.indexOf(el.dataset.id);
    if (i >= 0) playQueue(ids, i);
    else if (el.dataset.id) loadAndPlay(el.dataset.id);
  },
  'play-ctx': el => {
    const ids = ctxTracks(el.dataset.ctx).map(t => t.id);
    if (!ids.length) {
      toast(el.dataset.ctx && el.dataset.ctx.startsWith('playlist:')
        ? 'No songs imported yet — tap a row to add its audio file'
        : 'Nothing to play');
      return;
    }
    playQueue(ids, 0, { shuffle: el.dataset.shuffle === '1' });
  },
  'play-now': el => {
    const id = el.dataset.id; closeSheet();
    const p = S.player;
    if (!p.queue.length || !p.currentId) { playQueue([id], 0); return; }
    const at = p.pos + 1;
    p.queue.splice(at, 0, id);
    const bi = p.base.indexOf(p.currentId);
    p.base.splice(bi >= 0 ? bi + 1 : p.base.length, 0, id);
    p.pos = at;
    loadAndPlay(id);
  },
  'play-next': el => { playNextInQueue(el.dataset.id); closeSheet(); },
  'add-queue': el => { addToQueue(el.dataset.id); closeSheet(); },
  'track-menu': el => openTrackMenu(el.dataset.id, el.dataset.pl || null),
  'playlist-menu': el => openPlaylistMenu(el.dataset.id),
  'menu-fav': el => { toggleFav(el.dataset.id); closeSheet(); },
  'toggle-fav': el => toggleFav(el.dataset.id || S.player.currentId),
  'open-add-pl': el => openAddToPlaylist(el.dataset.id),
  'new-playlist-for': async el => {
    const id = el.dataset.id;
    const name = window.prompt('Playlist name:', 'My playlist');
    if (name == null) return;
    const pl = await createPlaylist(name, id);
    closeSheet(); rerenderActive();
    toast(`Added to “${pl.name}”`);
  },
  'pl-add': async el => {
    const pl = S.playlists.find(p => p.id === el.dataset.pl);
    if (!pl) return;
    if (!pl.trackIds.includes(el.dataset.id)) { pl.trackIds.push(el.dataset.id); pl.updatedAt = Date.now(); await DB.putPlaylist(pl); }
    closeSheet();
    toast(`Added to “${pl.name}”`);
    later(() => rerenderActive(), 200);
  },
  'pl-remove': async el => {
    const pl = S.playlists.find(p => p.id === el.dataset.pl);
    if (!pl) return;
    pl.trackIds = pl.trackIds.filter(id => id !== el.dataset.id);
    pl.updatedAt = Date.now();
    await DB.putPlaylist(pl);
    closeSheet();
    toast('Removed from playlist');
    later(() => rerenderActive(), 200);
  },
  'new-playlist': async () => {
    const name = window.prompt('Playlist name:', 'My playlist');
    if (name == null) return;
    const pl = await createPlaylist(name);
    toast(`Created “${pl.name}”`);
    rerenderActive();
  },
  'pl-play': el => {
    const pl = S.playlists.find(p => p.id === el.dataset.pl);
    closeSheet();
    if (pl) playQueue(pl.trackIds.map(id => S.byId.get(id)).filter(Boolean).map(t => t.id), 0);
  },
  'pl-rename': async el => {
    const pl = S.playlists.find(p => p.id === el.dataset.pl);
    if (!pl) return;
    const name = window.prompt('Rename playlist:', pl.name);
    if (name == null || !name.trim()) return;
    pl.name = name.trim(); pl.updatedAt = Date.now();
    await DB.putPlaylist(pl);
    closeSheet(); later(() => rerenderActive(), 150);
  },
  'pl-delete': async el => {
    const pl = S.playlists.find(p => p.id === el.dataset.pl);
    if (!pl) return;
    if (!confirm(`Delete playlist “${pl.name}”? Songs stay in your library.`)) return;
    S.playlists = S.playlists.filter(p => p.id !== pl.id);
    await DB.delPlaylist(pl.id);
    if (pl.seedId) { try { await DB.metaSet('seed_' + pl.seedId + '_gone', 1); } catch { /* ignore */ } }
    closeSheet();
    toast('Playlist deleted');
    later(() => { if (S.view === 'detail' && S.detail && S.detail.key === pl.id) history.back(); else rerenderActive(); }, 150);
  },
  'open-detail': el => {
    const kind = el.dataset.kind, key = el.dataset.key;
    if (openSheets.includes('sheet')) { closeSheet(); later(() => openDetail(kind, key), 150); }
    else openDetail(kind, key);
  },
  'track-info': el => openTrackInfo(el.dataset.id),
  'fav-row': el => toggleFav(el.dataset.id),
  'fill-pending': el => {
    const pl = S.playlists.find(p => p.id === el.dataset.pl);
    if (!pl || !pl.pending || !pl.pending[el.dataset.pid]) return;
    S.ui.fill = { plId: pl.id, pid: el.dataset.pid };
    if (openSheets.includes('sheet')) closeSheet();
    const inp = $('#file-input');
    inp.value = '';
    inp.click();
  },
  'pending-menu': el => {
    const pl = S.playlists.find(p => p.id === el.dataset.pl);
    const info = pl && pl.pending && pl.pending[el.dataset.pid];
    if (!info) return;
    const pi = pl.trackIds.indexOf(el.dataset.pid);
    openSheet(info.title, `
      <button class="menu-item" data-action="fill-pending" data-pl="${esc(pl.id)}" data-pid="${esc(el.dataset.pid)}">${IC.plus}<span>Choose audio file…</span></button>
      <button class="menu-item" data-action="pl-move" data-pl="${esc(pl.id)}" data-id="${esc(el.dataset.pid)}" data-dir="-1"${pi <= 0 ? ' disabled' : ''}>${IC.up}<span>Move up</span></button>
      <button class="menu-item" data-action="pl-move" data-pl="${esc(pl.id)}" data-id="${esc(el.dataset.pid)}" data-dir="1"${pi >= pl.trackIds.length - 1 ? ' disabled' : ''}>${IC.down}<span>Move down</span></button>
      <button class="menu-item" data-action="pending-remove" data-pl="${esc(pl.id)}" data-pid="${esc(el.dataset.pid)}">${IC.trash}<span>Remove from this playlist</span></button>`);
  },
  'pending-remove': async el => {
    const pl = S.playlists.find(p => p.id === el.dataset.pl);
    if (!pl || !pl.pending || !pl.pending[el.dataset.pid]) return;
    pl.trackIds = pl.trackIds.filter(x => x !== el.dataset.pid);
    delete pl.pending[el.dataset.pid];
    pl.updatedAt = Date.now();
    await DB.putPlaylist(pl);
    closeSheet();
    toast('Removed from playlist');
    later(() => rerenderActive(), 150);
  },
  'fav-pending': async el => {
    const pl = S.playlists.find(p => p.id === el.dataset.pl);
    const info = pl && pl.pending && pl.pending[el.dataset.pid];
    if (!info) return;
    info.favorite = !info.favorite;
    pl.updatedAt = Date.now();
    await DB.putPlaylist(pl);
    $$('.rowfav[data-pid]').forEach(b => {
      if (b.dataset.pid !== el.dataset.pid) return;
      b.classList.toggle('on', !!info.favorite);
      b.setAttribute('aria-label', info.favorite ? 'Remove from Liked Songs' : 'Add to Liked Songs');
    });
  },
  'pl-edit': el => openPlaylistMenu(el.dataset.id),
  'add-songs': el => openAddSongs(el.dataset.id),
  'add-song-pl': async el => {
    const pl = S.playlists.find(p => p.id === el.dataset.pl);
    const id = el.dataset.id;
    if (!pl || !S.byId.has(id)) return;
    if (pl.trackIds.includes(id)) { toast('Already in this playlist'); return; }
    pl.trackIds.push(id);
    pl.updatedAt = Date.now();
    await DB.putPlaylist(pl);
    S.ui.recs = null;
    el.classList.add('added');
    el.innerHTML = IC.check;
    el.setAttribute('aria-label', 'Already in this playlist');
    const c = $('#addsong-count');
    if (c) c.textContent = `${pl.trackIds.filter(x => S.byId.has(x)).length} of ${S.tracks.length} in playlist`;
    toast(`Added “${S.byId.get(id).title}”`);
  },
  'add-songs-import': () => $('#file-input').click(),
  'pl-reorder': el => {
    const id = el.dataset.id;
    if (openSheets.includes('sheet')) closeSheet();
    S.ui.reorder = id;
    if (S.view === 'detail' && S.detail && S.detail.kind === 'playlist' && S.detail.key === id) {
      rerenderActive();
      const dv = $('.view[data-view="detail"]');
      if (dv) dv.scrollTop = 0;
    } else {
      openDetail('playlist', id);
    }
  },
  'pl-reorder-done': () => { S.ui.reorder = null; rerenderActive(); },
  'pl-move': async el => {
    const pl = S.playlists.find(p => p.id === el.dataset.pl);
    if (!pl) return;
    const i = pl.trackIds.indexOf(el.dataset.id);
    const j = i + (+el.dataset.dir);
    if (i < 0 || j < 0 || j >= pl.trackIds.length) return;
    [pl.trackIds[i], pl.trackIds[j]] = [pl.trackIds[j], pl.trackIds[i]];
    pl.updatedAt = Date.now();
    await DB.putPlaylist(pl);
    if (S.ui.reorder === pl.id) { rerenderActive(); return; }
    if (openSheets.includes('sheet')) closeSheet();
    toast(`Moved to #${j + 1}`);
    later(() => rerenderActive(), 150);
  },
  'pl-download': el => {
    const pl = S.playlists.find(p => p.id === el.dataset.id);
    const n = pl ? pl.trackIds.length : 0;
    toast(`Saved offline — ${n} song${n === 1 ? '' : 's'} stored on this device`);
  },
  'pl-share': async el => {
    const pl = S.playlists.find(p => p.id === el.dataset.id);
    if (!pl) return;
    const tracks = pl.trackIds.map(id => S.byId.get(id)).filter(Boolean);
    const body = tracks.map((t, i) => `${i + 1}. ${t.artist} — ${t.title}`).join('\n');
    const text = `${pl.name} — ${tracks.length} songs\n${body}`;
    try {
      if (navigator.share) { await navigator.share({ title: pl.name, text }); return; }
      if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); toast('Playlist copied to clipboard'); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    toast('Sharing is not available in this browser');
  },
  'rec-refresh': () => { S.ui.recs = null; rerenderActive(); toast('Fresh recommendations'); },
  'play-rec': el => {
    const card = el.closest('.rec-card');
    const ids = card ? [...card.querySelectorAll('.row')].map(r => r.dataset.id) : [el.dataset.id];
    const i = ids.indexOf(el.dataset.id);
    playQueue(ids, i >= 0 ? i : 0);
  },
  'delete-track': async el => {
    const t = S.byId.get(el.dataset.id);
    if (!t) return;
    if (!confirm(`Delete “${t.title}” from your library?`)) return;
    closeSheet();
    await deleteTrack(t.id);
  },
  'open-nowplaying': () => openNowPlaying(),
  'close-nowplaying': () => history.back(),
  'open-queue': () => openQueue(),
  'close-queue': () => history.back(),
  'clear-queue': () => {
    const p = S.player;
    p.queue = p.queue.slice(0, p.pos + 1);
    p.base = p.base.filter(id => p.queue.includes(id));
    renderQueue();
    toast('Queue cleared');
  },
  'queue-jump': el => { S.player.pos = +el.dataset.pos; loadAndPlay(S.player.queue[S.player.pos]); },
  'queue-remove': el => {
    const p = S.player, i = +el.dataset.pos;
    if (i <= p.pos) return;
    const [id] = p.queue.splice(i, 1);
    const bi = p.base.indexOf(id);
    if (bi >= 0) p.base.splice(bi, 1);
    renderQueue();
  },
  'open-eq': () => openEQ(),
  'eq-preset': el => {
    const name = el.dataset.name;
    S.settings.eq = EQ_PRESETS[name].slice();
    S.settings.eqName = name;
    S.settings.eqOn = true;
    engine.setEq(S.settings.eq);
    saveSettings();
    openEQ();
  },
  'open-sleep': () => openSleep(),
  'open-mods': () => openMods(),
  'sleep-set': el => { setSleep(+el.dataset.min); closeSheet(); },
  'sleep-end': () => { sleep.endOfTrack = true; toast('Will pause at end of this track'); closeSheet(); },
  'sleep-off': () => { setSleep(0); sleep.endOfTrack = false; closeSheet(); },
  'mod-preset': el => {
    const k = el.dataset.key;
    if (!MOD_PRESETS[k]) return;
    S.settings.mods.active = k;
    saveSettings();
    engine.setMod(k);
    updateModBadge();
    closeSheet();
    toast(`Mod: ${MOD_PRESETS[k].name}`);
  },
  'mod-apply-custom': el => {
    const c = (S.settings.mods.custom || []).find(x => x.id === el.dataset.id);
    if (!c) return;
    S.settings.mods.active = c;
    saveSettings();
    engine.setMod(c);
    updateModBadge();
    closeSheet();
    toast(`Mod: ${c.name}`);
  },
  'mod-delete-custom': el => {
    S.settings.mods.custom = (S.settings.mods.custom || []).filter(x => x.id !== el.dataset.id);
    if (S.settings.mods.active && typeof S.settings.mods.active === 'object' && S.settings.mods.active.id === el.dataset.id) {
      S.settings.mods.active = 'flat';
      engine.setMod('flat');
    }
    saveSettings();
    updateModBadge();
    openMods();
    toast('Mod deleted');
  },
  'mod-custom-save': () => {
    const d = S.ui.modDraft || {};
    const name = String(d.name || '').trim() || 'Custom mod';
    const c = {
      id: uid('mod_'), name,
      speed: Math.max(0.25, Math.min(4, parseFloat(d.speed) || 1)),
      pitchFollow: !!d.pitchFollow,
      lowpass: Math.max(400, Math.min(22000, parseFloat(d.lowpass) || 22000)),
      drive: Math.max(0, Math.min(1, parseFloat(d.drive) || 0)),
      crackle: Math.max(0, Math.min(1, parseFloat(d.crackle) || 0)),
    };
    S.settings.mods.custom = (S.settings.mods.custom || []).filter(x => x.name !== name);
    S.settings.mods.custom.push(c);
    S.settings.mods.active = c;
    S.ui.modDraft = null;
    saveSettings();
    engine.setMod(c);
    updateModBadge();
    closeSheet();
    toast(`Saved mod “${name}”`);
  },
  'open-settings': () => { if (openSheets.length) history.back(); later(() => showView('settings'), 120); },
  'back': () => history.back(),
  'import': () => $('#file-input').click(),
  'import-folder': () => $('#dir-input').click(),
  'analyze': () => { analyzePending(); },
  'wipe': async () => {
    if (!confirm('Delete ALL songs, playlists and history from Vibify? This cannot be undone.')) return;
    await DB.wipeAll();
    try { localStorage.removeItem('vibify.player'); } catch { /* ignore */ }
    location.reload();
  },
  'set-accent': el => {
    S.settings.accent = el.dataset.color;
    applyAccent(); saveSettings(); syncAccentDots();
  },
  'open-customize': () => openCustomize(),
  'cust-canvas': el => {
    S.settings.canvas = el.dataset.id;
    saveSettings(); applyCustomization(); refreshCustomizeSheet();
  },
  'cust-shape': el => {
    S.settings.shape = el.dataset.id;
    saveSettings(); applyCustomization(); refreshCustomizeSheet();
  },
  'cust-density': el => {
    S.settings.density = el.dataset.id;
    saveSettings(); applyCustomization(); refreshCustomizeSheet();
  },
  'cust-home-move': el => moveCustom('homeOrder', el.dataset.id, +el.dataset.dir),
  'cust-tab-move': el => moveCustom('tabOrder', el.dataset.id, +el.dataset.dir),
  'cust-home-toggle': el => toggleCustomHidden('homeHidden', el.dataset.id),
  'cust-tab-toggle': el => toggleCustomHidden('tabHidden', el.dataset.id),
  'cust-start': el => {
    S.settings.startTab = el.dataset.id;
    saveSettings(); refreshCustomizeSheet();
    toast(`Opens on ${R.TAB_LABELS[el.dataset.id] || el.dataset.id}`);
  },
  'cust-reset': () => resetCustomization(),
  'toggle-play': () => togglePlay(),
  'next': () => next(false),
  'prev': () => prev(),
  'toggle-shuffle': () => toggleShuffle(),
  'cycle-repeat': () => cycleRepeat(),
  'toggle-lyrics': () => toggleLyrics(),
  'lyrics-seek': el => {
    const t = +el.dataset.t;
    if (!isFinite(t) || t < 0) return;
    const a = engine.deck().audio;
    a.currentTime = t;
    updateProgressUI(a);
    updateLyricsTick(t, true);
    toast(`Seeked to ${fmt(t)}`);
  },
  'lyrics-retry': () => lyricsRetry(),
  'lyrics-paste': () => lyricsPaste(),
  'open-menu': () => { if (S.player.currentId) openTrackMenu(S.player.currentId); },
  'close-sheet': () => history.back(),
  'clear-search': () => { S.searchQ = ''; $('#search-input').value = ''; renderView(); $('#search-input').focus(); },
  'genre-search': el => { S.searchQ = el.dataset.genre; $('#search-input').value = S.searchQ; renderView(); },
  'goto-library': el => { S.libTab = el.dataset.lib || 'songs'; showView('library'); },
};

/* ============================================================
   EVENTS
   ============================================================ */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const fn = actions[el.dataset.action];
  if (!fn) return;
  e.preventDefault();
  e.stopPropagation();
  try { fn(el, e); } catch (err) { console.error('action', el.dataset.action, err); }
});

/* drag-to-reorder helpers (module scope so listeners can reach them) */
let dragOrder = null, dragScroll = null;
function dragMoveTo(y) {
  const d = dragOrder;
  if (!d) return;
  const sibs = [...d.list.children].filter(el => el !== d.row);
  let before = null;
  for (const el of sibs) {
    const r = el.getBoundingClientRect();
    if (y < r.top + r.height / 2) { before = el; break; }
  }
  if (before) { if (d.row.nextElementSibling !== before) d.list.insertBefore(d.row, before); }
  else if (d.list.lastElementChild !== d.row) d.list.appendChild(d.row);
}
function endDragOrder(commit) {
  if (!dragOrder) return;
  const d = dragOrder;
  dragOrder = null;
  if (dragScroll) { clearInterval(dragScroll); dragScroll = null; }
  d.row.classList.remove('dragging');
  d.list.classList.remove('dragging');
  if (!d.moved) return;
  if (!commit) { rerenderActive(); return; }
  const pl = S.playlists.find(p => p.id === d.plId);
  if (!pl) return;
  const ids = [...d.list.children].map(r => r.dataset.reorderId).filter(id => id && pl.trackIds.includes(id));
  if (ids.length !== pl.trackIds.length) { rerenderActive(); return; }
  pl.trackIds = ids;
  pl.updatedAt = Date.now();
  DB.putPlaylist(pl).catch(() => {});
  toast('Order saved');
}

function bindEvents() {
  // tabs
  $$('.tab').forEach(b => b.addEventListener('click', () => navTab(b.dataset.tab)));
  // library chips
  $$('#library-chips .chip').forEach(c => c.addEventListener('click', () => {
    S.libTab = c.dataset.lib;
    renderView();
    scrollTopOfView();
  }));
  // file input
  $('#file-input').addEventListener('change', e => {
    const files = [...e.target.files];
    e.target.value = '';
    if (files.length) importFiles(files);
  });
  const di = $('#dir-input');
  if (di) di.addEventListener('change', e => {
    const files = [...e.target.files];
    e.target.value = '';
    if (files.length) importFiles(files);
  });
  // search
  const si = $('#search-input');
  const doSearch = () => {
    if (S.view === 'search') renderView();
    else if (document.activeElement && document.activeElement.id === 'search-input') showView('search');
  };
  const deb = U.debounce(doSearch, 160);
  si.addEventListener('input', () => { S.searchQ = si.value.trim(); deb(); });
  si.addEventListener('focus', () => { if (S.view !== 'search') navTab('search'); });

  // range input (live)
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'addsong-search') {
      const q = t.value.trim().toLowerCase();
      $$('#sheet-body .addsong-row').forEach(r => {
        r.hidden = !!q && !(r.dataset.search || '').includes(q);
      });
      return;
    }
    if (t.id === 'seek') {
      S.ui.dragging = true;
      const a = engine.deck().audio, dur = isFinite(a.duration) ? a.duration : 0;
      const ratio = t.value / 1000;
      t.style.setProperty('--p', (ratio * 100) + '%');
      $('#t-cur').textContent = fmt(ratio * dur);
      return;
    }
    if (t.id === 'cz-accent') {
      S.settings.accent = t.value;
      applyAccent();
      syncAccentDots();
      return;
    }
    if (t.id === 'cz-name') {
      S.settings.nickname = String(t.value || '').slice(0, 20);
      return;
    }
    if (t.id === 'mod-name') {
      S.ui.modDraft = S.ui.modDraft || {};
      S.ui.modDraft.name = t.value;
      return;
    }
    if (t.dataset.modField != null) {
      S.ui.modDraft = S.ui.modDraft || {};
      const k = t.dataset.modField;
      const v = +t.value;
      // store in the mod's own units: speed/drive/crackle are 0..n multipliers, lowpass is Hz
      if (k === 'pitchFollow') S.ui.modDraft[k] = t.checked;
      else if (k === 'speed' || k === 'drive' || k === 'crackle') S.ui.modDraft[k] = v / 100;
      else S.ui.modDraft[k] = v;
      const labId = { speed: 'mod-speed-val', lowpass: 'mod-lp-val', drive: 'mod-drive-val', crackle: 'mod-crackle-val' }[k];
      if (labId) {
        const l = $('#' + labId);
        if (l) l.textContent = k === 'speed' ? (v / 100) + '×' : k === 'lowpass' ? v + ' Hz' : String(Math.round(v));
      }
      return;
    }
    if (t.dataset.eq != null) {
      const i = +t.dataset.eq, v = +t.value;
      S.settings.eq[i] = v; S.settings.eqName = 'Custom'; S.settings.eqOn = true;
      t.style.setProperty('--p', ((v + 12) / 24 * 100) + '%');
      const lab = document.querySelector(`[data-eq-val="${i}"]`);
      if (lab) lab.textContent = (v > 0 ? '+' : '') + v;
      engine.setEq(S.settings.eq);
      $$('#sheet-body .presets .chip').forEach(c => c.classList.remove('active'));
      saveSettings();
      return;
    }
    if (t.dataset.preamp != null) {
      const v = +t.value;
      S.settings.preamp = v;
      t.style.setProperty('--p', ((v + 12) / 18 * 100) + '%');
      const lab = $('#preamp-val'); if (lab) lab.textContent = (v > 0 ? '+' : '') + v + ' dB';
      engine.setPreamp(v); saveSettings();
      return;
    }
    if (t.dataset.vol != null) {
      const v = +t.value;
      engine.volume = v / 100;
      t.style.setProperty('--p', v + '%');
      engine.setVolume(engine.volume);
      savePlayerState();
      return;
    }
    if (t.dataset.set === 'crossfade') {
      const v = +t.value;
      S.settings.crossfade = v;
      t.style.setProperty('--p', (v / 12 * 100) + '%');
      const lab = $('#xfade-lbl'); if (lab) lab.textContent = v ? v + ' seconds' : 'Off';
      saveSettings();
    }
    if (t.dataset.set === 'rainbowSpeed') {
      S.settings.rainbowSpeed = +t.value;
      t.style.setProperty('--p', ((+t.value - 1) / 19 * 100) + '%');
      saveSettings();
      refreshCustomizeSheet();
      return;
    }
  });

  // change (commit)
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'lib-sort') {
      S.libSort = t.value || 'title';
      renderView();
      return;
    }
    if (t.id === 'seek') {
      const a = engine.deck().audio, dur = isFinite(a.duration) ? a.duration : 0;
      engine.seek((t.value / 1000) * dur);
      S.ui.dragging = false;
      savePlayerState();
      return;
    }
    if (t.id === 'cz-accent') {
      S.settings.accent = t.value;
      applyAccent(); saveSettings(); syncAccentDots();
      return;
    }
    if (t.id === 'cz-name') {
      S.settings.nickname = String(t.value || '').trim().slice(0, 20);
      saveSettings();
      if (S.view === 'home') renderView();
      return;
    }
    if (t.dataset.cust) {
      S.settings[t.dataset.cust] = t.checked;
      saveSettings();
      applyCustomization();
      return;
    }
    if (t.dataset.modField != null) {
      if (t.dataset.modField === 'alwaysOn') S.settings.mods.alwaysOn = t.checked;
      saveSettings();
      return;
    }
    const key = t.dataset.set;
    if (!key) return;
    if (t.type === 'checkbox') S.settings[key] = t.checked;
    else if (t.tagName === 'SELECT') S.settings[key] = parseFloat(t.value);
    else S.settings[key] = +t.value;
    saveSettings();
    applySettings();
    if (key === 'normalize') {
      const cur = S.player.currentId && S.byId.get(S.player.currentId);
      if (cur) applyNorm(cur);
    }
    if (key === 'eqOn') openEQ();
  });

  // keyboard (desktop convenience)
  window.addEventListener('keydown', e => {
    if (e.target.matches('input,select,textarea')) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    else if (e.code === 'ArrowRight' && e.shiftKey) next();
    else if (e.code === 'ArrowLeft' && e.shiftKey) prev();
  });

  // hardware back / history
  window.addEventListener('popstate', e => {
    if (openSheets.length) { closeTopOverlay(); return; }
    const st = e.state;
    if (st && st.t === 'detail') {
      if (!S.detail || S.detail.kind !== st.kind || S.detail.key !== st.key) S.ui.reorder = null;
      S.detail = { kind: st.kind, key: st.key };
      showView('detail', true);
    } else if (st && st.t === 'tab') {
      showView(st.view, true);
    } else {
      showView('home', true);
    }
  });

  // swipe down on the header / artwork to dismiss now playing
  const np = $('#nowplaying');
  let ty0 = null, tx0 = 0, tyLast = 0, tStart = 0, tyActive = false;
  np.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    const t = e.target;
    if (t.closest && t.closest('button,input,.seekwrap,.controls,.np-tools,.np-upnext,.np-lyrics')) return;
    if (!t.closest || !t.closest('.sheet-head,.np-grab,.np-body,.np-meta,.np-artwrap')) return;
    ty0 = e.touches[0].clientY; tx0 = e.touches[0].clientX; tyLast = ty0; tStart = performance.now(); tyActive = false;
  }, { passive: true });
  np.addEventListener('touchmove', e => {
    if (ty0 == null) return;
    const dy = e.touches[0].clientY - ty0, dx = e.touches[0].clientX - tx0;
    if (!tyActive) {
      if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
      if (Math.abs(dx) > Math.abs(dy) || dy < 0) { ty0 = null; return; }
      tyActive = true; np.classList.add('dragging');
    }
    tyLast = e.touches[0].clientY;
    np.style.transform = `translateY(${Math.max(0, dy)}px)`;
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  const endNpSwipe = () => {
    if (ty0 == null) return;
    const dy = tyLast - ty0, dt = Math.max(1, performance.now() - tStart);
    const close = tyActive && (dy > 110 || (dy > 40 && dy / dt > 0.55));
    ty0 = null; tyActive = false;
    np.classList.remove('dragging');
    if (close) {
      np.style.transition = 'transform .2s ease-out';
      np.style.transform = 'translateY(100%)';
      setTimeout(() => {
        np.style.transition = ''; np.style.transform = '';
        if (openSheets.includes('nowplaying')) history.back();
      }, 170);
    } else {
      np.style.transform = '';
    }
  };
  np.addEventListener('touchend', e => {
    if (ty0 == null) return;
    if (e.changedTouches && e.changedTouches[0]) tyLast = e.changedTouches[0].clientY;
    endNpSwipe();
  }, { passive: true });
  np.addEventListener('touchcancel', () => {
    ty0 = null; tyActive = false; np.classList.remove('dragging'); np.style.transform = '';
  }, { passive: true });

  // scrim / backdrop click closes generic sheets
  $('#scrim').addEventListener('click', () => {
    if (openSheets.length) history.back();
  });

  // drag-to-reorder in playlist edit mode (pointer events cover touch + mouse)
  const dview = document.querySelector('.view[data-view="detail"]');
  if (dview) dview.addEventListener('pointerdown', e => {
    const grip = e.target && e.target.closest && e.target.closest('.reorder-item .grip');
    if (!grip) return;
    const row = grip.closest('.reorder-item');
    const list = row && row.parentElement;
    if (!row || !list) return;
    e.preventDefault();
    if (dragScroll) { clearInterval(dragScroll); dragScroll = null; }
    dragOrder = { row, list, plId: list.dataset.reorderPl, pointerId: e.pointerId, startY: e.clientY, lastY: e.clientY, moved: false };
    dragScroll = setInterval(() => {
      if (!dragOrder) return;
      const v = $('.view[data-view="detail"]');
      if (!v) return;
      const r = v.getBoundingClientRect();
      const y = dragOrder.lastY;
      const dy = y < r.top + 76 ? -12 : y > r.bottom - 76 ? 12 : 0;
      if (!dy) return;
      const before = v.scrollTop;
      v.scrollTop += dy;
      if (v.scrollTop !== before) dragMoveTo(y);
    }, 40);
  });
  document.addEventListener('pointermove', e => {
    if (!dragOrder) return;
    if (e.pointerId != null && dragOrder.pointerId != null && e.pointerId !== dragOrder.pointerId) return;
    if (Math.abs(e.clientY - dragOrder.startY) > 6) dragOrder.moved = true;
    dragOrder.lastY = e.clientY;
    if (!dragOrder.moved) return;
    if (e.cancelable) e.preventDefault();
    dragMoveTo(e.clientY);
  }, { passive: false });
  document.addEventListener('pointerup', e => {
    if (!dragOrder) return;
    if (e.pointerId != null && dragOrder.pointerId != null && e.pointerId !== dragOrder.pointerId) return;
    endDragOrder(true);
  });
  document.addEventListener('pointercancel', e => {
    if (!dragOrder) return;
    if (e.pointerId != null && dragOrder.pointerId != null && e.pointerId !== dragOrder.pointerId) return;
    endDragOrder(false);
  });

  // detail header collapses to a centered title on scroll (Audiomack-style)
  const dv = document.querySelector('.view[data-view="detail"]');
  if (dv) dv.addEventListener('scroll', syncDetailTop, { passive: true });

  // persist on hide
  document.addEventListener('visibilitychange', () => { if (document.hidden) savePlayerState(); });
  window.addEventListener('pagehide', savePlayerState);

  // media keys via keyboard (desktop)
  if ('mediaSession' in navigator) initMediaSession();
}

async function deleteTrack(id) {
  const p = S.player;
  const wasCurrent = p.currentId === id;
  S.tracks = S.tracks.filter(t => t.id !== id);
  S.byId.delete(id);
  coverCache.delete(id);
  bumpLib();
  for (const pl of S.playlists) {
    if (pl.trackIds.includes(id)) { pl.trackIds = pl.trackIds.filter(x => x !== id); DB.putPlaylist(pl); }
  }
  p.queue = p.queue.filter(x => x !== id);
  p.base = p.base.filter(x => x !== id);
  if (p.pos >= p.queue.length) p.pos = p.queue.length - 1;
  await DB.delTrack(id);
  if (wasCurrent) {
    if (p.queue.length && p.pos >= 0) loadAndPlay(p.queue[p.pos]);
    else { engine.pauseAll(); p.currentId = null; p.playing = false; p.pos = -1; updateNowUI(); setPlayingUI(); }
  }
  if (S.detail && S.detail.kind === 'playlist') rerenderActive();
  else rerenderActive();
  toast('Removed from library');
}

/* ============================================================
   ENGINE WIRING
   ============================================================ */
function bindEngine() {
  engine.on('play', i => {
    if (i !== engine.active) return;
    S.player.playing = true;
    engine.setCrackleMaster(1);
    setPlayingUI();
  });
  engine.on('pause', i => {
    if (i !== engine.active) return;
    if (S.player.xfading) return;
    S.player.playing = false;
    engine.setCrackleMaster(0);
    setPlayingUI();
    savePlayerState();
  });
  engine.on('ended', i => {
    if (i !== engine.active || S.player.xfading) return;
    if (sleep.endOfTrack) {
      sleep.endOfTrack = false;
      S.player.playing = false;
      setPlayingUI();
      toast('Sleep timer — paused');
      return;
    }
    next(true);
  });
  engine.on('error', (i, err) => {
    if (i !== engine.active) return;
    console.warn('audio error', err);
    toast('Playback error — skipping');
    setTimeout(() => next(true), 400);
  });
  engine.on('loaded', i => {
    if (i !== engine.active) return;
    const a = engine.deck().audio;
    updateProgressUI(a);
    updatePosState(a);
  });
  engine.on('playerror', (i, e) => {
    if (i !== engine.active) return;
    if (e && e.name === 'NotAllowedError') { toast('Tap play to start'); S.player.playing = false; setPlayingUI(); }
  });
}

/* ============================================================
   BOOT
   ============================================================ */
async function boot() {
  await DB.openDB();

  const saved = await DB.metaGet('settings');
  if (saved && typeof saved === 'object') {
    S.settings = { ...DEFAULT_SETTINGS, ...saved };
    if (!Array.isArray(S.settings.eq) || S.settings.eq.length !== 10) S.settings.eq = EQ_PRESETS.Flat.slice();
    if (S.settings.accent === '#1ed760') S.settings.accent = DEFAULT_SETTINGS.accent; // old green default → Audiomack orange
    normalizeCustomSettings();
  }
  applySettings();

  S.tracks = await DB.allTracks();
  S.byId = new Map(S.tracks.map(t => [t.id, t]));
  S.playlists = await DB.allPlaylists();
  S.playlists.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  await ensureSeedPlaylists();

  // restore player state
  let ps = null;
  try { ps = JSON.parse(localStorage.getItem('vibify.player') || 'null'); } catch { ps = null; }
  if (ps) {
    S.player.queue = (ps.queue || []).filter(id => S.byId.has(id));
    S.player.base = (ps.base || ps.queue || []).filter(id => S.byId.has(id));
    S.player.pos = Math.min(ps.pos ?? -1, S.player.queue.length - 1);
    S.player.shuffle = !!ps.shuffle;
    S.player.repeat = ps.repeat || 'off';
    engine.volume = clamp(ps.volume ?? 1, 0, 1);
  }
  updateShuffleIcon();
  updateRepeatIcon();
  engine.setVolume(engine.volume);

  bindEngine();
  bindEvents();
  const startTab = TAB_IDS.includes(S.settings.startTab) ? S.settings.startTab : 'home';
  const visibleStart = S.settings.tabHidden.includes(startTab)
    ? (S.settings.tabOrder.find(t => !S.settings.tabHidden.includes(t)) || 'home')
    : startTab;
  booted = true;
  history.replaceState({ t: 'tab', view: visibleStart }, '');
  showView(visibleStart, true);

  // restore last track paused
  if (ps && ps.currentId && S.byId.has(ps.currentId)) {
    const t = S.byId.get(ps.currentId);
    S.player.currentId = t.id;
    try {
      const blob = await DB.getBlob(t.id);
      if (blob) {
        engine.setSource(blob, engine.active);
        engine.setDeckFade(engine.active, 1);
        engine.baseSpeed = S.settings.speed;
        engine.setMod(S.settings.mods.alwaysOn ? S.settings.mods.active : 'flat');
        applyNorm(t);
        await new Promise(res => {
          const a = engine.deck().audio;
          if (a.readyState >= 1) return res();
          a.addEventListener('loadedmetadata', res, { once: true });
          setTimeout(res, 1800);
        });
        if (ps.position > 0) engine.seek(ps.position);
        await updateNowUI();
        setMediaSession(t);
        updateProgressUI(engine.deck().audio);
      }
    } catch (e) { console.warn('restore failed', e); }
  }

  requestAnimationFrame(loop);

  // Background-safe watchdog: rAF stops when the screen is off, but timers
  // keep running for pages that are playing audio.
  setInterval(() => {
    const p = S.player;
    if (!p.playing || p.xfading) return;
    const a = engine.deck().audio;
    if (!isFinite(a.duration) || a.duration <= 0) return;
    const remain = a.duration - a.currentTime;
    if (S.settings.crossfade > 0 && remain <= S.settings.crossfade && remain > 0.05 && peekNextId()) {
      startCrossfade();
    }
  }, 500);

  // splash out
  setTimeout(() => $('#splash').classList.add('gone'), 220);

  // ask browser not to evict our library
  if (navigator.storage && navigator.storage.persist) { navigator.storage.persist().catch(() => {}); }

  // service worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW registration failed', e));
  }

  // nothing else at boot — analysis happens lazily on first play,
  // or in bulk from Settings → Analyze library.
}

boot().catch(e => {
  console.error(e);
  const s = $('#splash');
  if (s) s.innerHTML = `<div style="padding:30px;text-align:center;color:#fff"><b>Vibify failed to start</b><br><span style="font-size:12px;color:#999">${esc(e && e.message || e)}</span></div>`;
});



