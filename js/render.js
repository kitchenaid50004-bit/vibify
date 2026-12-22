/* render.js — pure HTML builders (no state) — Vibify 2.0 */

import { esc, fmtLong, coverBox, IC } from './util.js';

export const greeting = (name = '') => {
  const h = new Date().getHours();
  let base;
  if (h < 5) base = 'Good night';
  else if (h < 12) base = 'Good morning';
  else if (h < 17) base = 'Good afternoon';
  else if (h < 22) base = 'Good evening';
  else base = 'Good night';
  const n = String(name || '').trim().slice(0, 20);
  return n ? `${base}, ${n}` : base;
};

const GENRE_TINTS = [
  'linear-gradient(135deg,#f7941d,#7a3500)',
  'linear-gradient(135deg,#d94f7c,#6e1940)',
  'linear-gradient(135deg,#5b5bf0,#1e1e6e)',
  'linear-gradient(135deg,#1d9a8a,#0a423c)',
  'linear-gradient(135deg,#c9a227,#63500b)',
  'linear-gradient(135deg,#8c4de0,#351866)',
  'linear-gradient(135deg,#e05a2b,#742409)',
  'linear-gradient(135deg,#2e86de,#10335f)',
  'linear-gradient(135deg,#b3479a,#501745)',
  'linear-gradient(135deg,#3fa34d,#164a22)',
  'linear-gradient(135deg,#c0392b,#53140f)',
  'linear-gradient(135deg,#6b7378,#2c3235)',
];

/* ---------- primitives ---------- */
/* "Song name feat. Someone" -> credits in accent orange, like Audiomack */
export function titleHtml(title) {
  const s = String(title ?? '');
  const m = s.match(/^(.*?)([\s\(\[]feat\.?\s.*)$/i) || s.match(/^(.*?)([\s\(\[]featuring\s.*)$/i) || s.match(/^(.*?)([\s\(\[]ft\.?\s.*)$/i);
  if (m && m[1].trim()) return `${esc(m[1])}<span class="feat">${esc(m[2])}</span>`;
  return esc(s);
}

export function trackRow(t, o = {}) {
  const now = o.playingId === t.id;
  const idx = o.idx != null
    ? `<div class="idx">${now ? '<span class="eqbars"><i></i><i></i><i></i></span>' : o.idx}</div>` : '';
  const art = o.showArt === false ? '' : coverBox('thumb', t.id);
  const sub = [t.artist, o.showAlbum ? t.album : ''].filter(Boolean).join(' · ');
  const act = o.action || 'play-row';
  const plAttr = o.plId ? ` data-pl="${esc(o.plId)}"` : '';
  const badge = t.explicit ? `<span class="explicit" aria-label="Explicit">E</span>` : '';
  const fav = `<button class="rowfav${t.favorite ? ' on' : ''}" data-action="fav-row" data-id="${esc(t.id)}" aria-label="${t.favorite ? 'Remove from Liked Songs' : 'Add to Liked Songs'}">${IC.heart}</button>`;
  return `<div class="row${now ? ' now' : ''}" data-action="${act}" data-id="${esc(t.id)}">
    ${idx}${art}
    <div class="txt"><div class="rt">${titleHtml(t.title)}${badge}</div><div class="rs">${esc(sub)}</div></div>
    ${fav}
    <button class="more" data-action="track-menu" data-id="${esc(t.id)}"${plAttr} aria-label="More">${IC.more}</button>
  </div>`;
}

export function pendingRow(pid, info, plId) {
  const badge = info.explicit ? `<span class="explicit" aria-label="Explicit">E</span>` : '';
  return `<div class="row pending" data-action="fill-pending" data-pl="${esc(plId)}" data-pid="${esc(pid)}">
    <div class="thumb ph">${IC.note}<span class="pend-plus" aria-hidden="true">${IC.plus}</span></div>
    <div class="txt"><div class="rt">${titleHtml(info.title)}${badge}</div><div class="rs"><span class="pend-need">Add file</span><span class="pend-dot">·</span>${esc(info.artist || '')}</div></div>
    <button class="rowfav${info.favorite ? ' on' : ''}" data-action="fav-pending" data-pl="${esc(plId)}" data-pid="${esc(pid)}" aria-label="${info.favorite ? 'Remove from Liked Songs' : 'Add to Liked Songs'}">${IC.heart}</button>
    <button class="more" data-action="pending-menu" data-pl="${esc(plId)}" data-pid="${esc(pid)}" aria-label="More">${IC.more}</button>
  </div>`;
}

/* ---------- reorder mode (playlist edit) ---------- */
function gripBadge() { return `<span class="grip" aria-hidden="true">${IC.grip}</span>`; }
function moveBtns(id, plId, first, last) {
  return `<button class="mvbtn" data-action="pl-move" data-pl="${esc(plId)}" data-id="${esc(id)}" data-dir="-1" aria-label="Move up"${first ? ' disabled' : ''}>${IC.up}</button>
    <button class="mvbtn" data-action="pl-move" data-pl="${esc(plId)}" data-id="${esc(id)}" data-dir="1" aria-label="Move down"${last ? ' disabled' : ''}>${IC.down}</button>`;
}
export function reorderTrackRow(t, o = {}) {
  const badge = t.explicit ? `<span class="explicit" aria-label="Explicit">E</span>` : '';
  return `<div class="row reorder-item${o.playingId === t.id ? ' now' : ''}" data-reorder-id="${esc(t.id)}">
    ${gripBadge()}${coverBox('thumb', t.id)}
    <div class="txt"><div class="rt">${titleHtml(t.title)}${badge}</div><div class="rs">${esc(t.artist || '')}</div></div>
    ${moveBtns(t.id, o.plId, o.first, o.last)}
  </div>`;
}
export function reorderPendingRow(pid, info, o = {}) {
  const badge = info.explicit ? `<span class="explicit" aria-label="Explicit">E</span>` : '';
  return `<div class="row reorder-item pending" data-reorder-id="${esc(pid)}">
    ${gripBadge()}<div class="thumb ph">${IC.note}</div>
    <div class="txt"><div class="rt">${titleHtml(info.title)}${badge}</div><div class="rs">${esc(info.artist || '')}</div></div>
    ${moveBtns(pid, o.plId, o.first, o.last)}
  </div>`;
}

export function trackList(tracks, o = {}) {
  if (!tracks.length) return `<div class="empty">${IC.note}<b>Nothing here yet</b>${esc(o.empty || '')}</div>`;
  return `<div class="list" data-ctx="${esc(o.ctx || '')}">${tracks.map((t, i) => trackRow(t, { ...o, idx: o.numbered ? i + 1 : null })).join('')}</div>`;
}

export function card({ cover, title, sub, kind, key, round }) {
  return `<div class="card" data-action="open-detail" data-kind="${esc(kind)}" data-key="${esc(key)}" role="button" tabindex="0">
    ${coverBox('art' + (round ? ' round' : ''), cover)}
    <div class="t">${esc(title)}</div>
    <div class="s">${esc(sub || '')}</div>
  </div>`;
}

export function playlistCover(pl, byId) {
  const real = byId ? pl.trackIds.find(id => byId.has(id)) : null;
  return real || pl.trackIds[0] || '';
}

export function playlistCard(pl, count, byId) {
  return card({ cover: playlistCover(pl, byId), title: pl.name, sub: `${count} song${count === 1 ? '' : 's'}`, kind: 'playlist', key: pl.id });
}

function songCard(t) {
  return `<button class="card song-card" data-action="play-row" data-id="${esc(t.id)}" data-ctx="songs">
    <span class="artwrap">${coverBox('art', t.id)}<span class="playfab">${IC.play}</span></span>
    <span class="t">${esc(t.title)}</span>
    <span class="s">${esc(t.artist || '')}</span>
  </button>`;
}

function mixCard(m) {
  return `<button class="mix-card" data-action="open-detail" data-kind="${esc(m.kind || 'mix')}" data-key="${esc(m.key)}">
    <span class="mix-art">${coverBox('', m.cover)}<span class="mix-tag">MIX</span><span class="mix-play">${IC.play}</span></span>
    <span class="mix-name">${esc(m.name)}</span>
    <span class="mix-sub">${esc(m.desc || `${m.tracks.length} songs`)}</span>
  </button>`;
}

export function quickTile({ id, title, kind, key, ctx }) {
  const attr = kind === 'track'
    ? `data-action="play-row" data-id="${esc(id)}" data-ctx="${esc(ctx || 'songs')}"`
    : `data-action="open-detail" data-kind="${esc(kind)}" data-key="${esc(key)}"`;
  return `<button class="quick" ${attr}>${coverBox('qart', id)}<span class="qtitle">${esc(title)}</span></button>`;
}

function sec(title, inner, aside = '') {
  return `<div class="section"><div class="section-head"><h2>${title}</h2>${aside}</div>${inner}</div>`;
}

/* ---------- HOME ---------- */
export const HOME_SECTIONS = [
  ['hero', 'Jump back in'],
  ['stats', 'Stats strip'],
  ['quick', 'Quick picks'],
  ['mixes', 'Made for you'],
  ['recent', 'Recently added'],
  ['playlists', 'Playlists'],
  ['artists', 'Artists'],
];
export const TAB_IDS = ['home', 'search', 'library'];
export const TAB_LABELS = { home: 'Home', search: 'Search', library: 'Library' };
export const CANVASES = [
  { id: 'ember', name: 'Ember', note: 'Warm black', swatch: 'linear-gradient(135deg,#f7941d,#1a1104)' },
  { id: 'midnight', name: 'Midnight', note: 'Deep navy', swatch: 'linear-gradient(135deg,#6f8cff,#0a1020)' },
  { id: 'plum', name: 'Plum', note: 'Violet night', swatch: 'linear-gradient(135deg,#c06bff,#140a20)' },
  { id: 'forest', name: 'Forest', note: 'Dark green', swatch: 'linear-gradient(135deg,#4fe0a0,#08160f)' },
  { id: 'oled', name: 'OLED', note: 'True black', swatch: 'linear-gradient(135deg,#555,#000)' },
  { id: 'rainbow', name: 'Rainbow', note: 'Cycling hues', swatch: 'conic-gradient(from 0deg,#f43f5e,#f59e0b,#84cc16,#06b6d4,#6366f1,#d946ef,#f43f5e)' },
];
export const SHAPES = [['soft', 'Soft'], ['round', 'Round'], ['sharp', 'Sharp']];
export const DENSITIES = [['cozy', 'Cozy'], ['compact', 'Compact']];

export function normalizeOrder(list, defaults) {
  const out = (Array.isArray(list) ? list : []).filter((v, i, a) => defaults.includes(v) && a.indexOf(v) === i);
  for (const d of defaults) if (!out.includes(d)) out.push(d);
  return out;
}

export function renderHome({ tracks, playlists, recent, stats, byId, mixes = [], layout = null }) {
  if (!tracks.length) {
    return `<div class="empty onboarding">
      ${IC.spark}<b>Your library is empty</b>
      Add MP3s, FLACs or M4As from your tablet.<br>Everything stays on this device — no accounts, no ads.
      <div class="onboard-actions">
        <button class="btn primary" data-action="import">${IC.upload}<span>Add files</span></button>
        <button class="btn" data-action="import-folder"><span>Add folder</span></button>
      </div>
      <div class="onboard-tip">Tip: import the <b>Vibify</b> folder from your Music directory.</div>
    </div>`;
  }

  const blocks = {};

  // hero: jump back into the most recent track, or shuffle the whole library
  const heroTrack = recent[0];
  if (heroTrack) {
    blocks.hero = `<section class="hero-card">
      <div class="hero-bg" aria-hidden="true">${coverBox('heroart', heroTrack.id)}</div>
      <div class="hero-copy">
        <div class="eyebrow">Jump back in</div>
        <div class="hero-title">${titleHtml(heroTrack.title)}</div>
        <div class="hero-sub">${esc(heroTrack.artist || '')}${heroTrack.album ? ' · ' + esc(heroTrack.album) : ''}</div>
        <div class="hero-actions">
          <button class="btn primary" data-action="play-row" data-id="${esc(heroTrack.id)}" data-ctx="recent">${IC.play}<span>Play</span></button>
          <button class="btn ghost" data-action="play-ctx" data-ctx="recent" data-shuffle="1">${IC.shuffle}<span>Shuffle recent</span></button>
        </div>
      </div>
    </section>`;
  } else {
    blocks.hero = `<section class="hero-card plain">
      <div class="hero-copy">
        <div class="eyebrow">Your library</div>
        <div class="hero-title">${stats.count} song${stats.count === 1 ? '' : 's'}, ready when you are</div>
        <div class="hero-sub">${esc(stats.hours)} of music · stored offline on this device</div>
        <div class="hero-actions">
          <button class="btn primary" data-action="play-ctx" data-ctx="songs" data-shuffle="1">${IC.shuffle}<span>Shuffle all</span></button>
          <button class="btn ghost" data-action="goto-library" data-lib="songs">${IC.note}<span>Browse songs</span></button>
        </div>
      </div>
    </section>`;
  }

  // stats strip (Liked opens Liked Songs)
  blocks.stats = `<div class="section" style="margin-top:14px"><div class="stats-strip">
    <div class="stat"><b>${stats.count}</b><span>Songs</span></div>
    <div class="stat"><b>${esc(stats.hours)}</b><span>Runtime</span></div>
    <button class="stat statbtn" data-action="open-detail" data-kind="favorites" data-key="liked"><b>${stats.favs}</b><span>Liked</span></button>
  </div></div>`;

  // quick picks: recent + playlists
  const quicks = [];
  for (const t of recent.slice(0, 4)) quicks.push(quickTile({ id: t.id, title: t.title, kind: 'track', ctx: 'recent' }));
  for (const pl of playlists.slice(0, 2)) quicks.push(quickTile({ id: playlistCover(pl, byId), title: pl.name, kind: 'playlist', key: pl.id }));
  blocks.quick = quicks.length ? sec('Quick picks', `<div class="quick-grid">${quicks.slice(0, 6).join('')}</div>`) : '';

  // smart mixes
  blocks.mixes = mixes.length ? sec('Made for you', `<div class="rail">${mixes.slice(0, 8).map(mixCard).join('')}</div>`, `<span class="sec-note">Smart mixes</span>`) : '';

  // recently added
  const added = [...tracks].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).slice(0, 12);
  blocks.recent = sec('Recently added', `<div class="rail">${added.map(songCard).join('')}</div>`, `<button data-action="goto-library" data-lib="songs">See all</button>`);

  // playlists
  if (playlists.length) {
    blocks.playlists = sec('Your playlists', `<div class="rail">${playlists.map(pl => playlistCard(pl, pl.trackIds.length, byId)).join('')}</div>`, `<button data-action="new-playlist">New</button>`);
  } else {
    blocks.playlists = sec('Your playlists', `<button class="btn ghost wide" data-action="new-playlist">${IC.plus}<span>Create your first playlist</span></button>`);
  }

  // top artists
  const art = new Map();
  for (const t of tracks) {
    const name = t.artist || 'Unknown artist';
    const a = art.get(name) || { name, plays: 0, cover: t.id, n: 0 };
    a.plays += t.playCount || 0; a.n++;
    art.set(name, a);
  }
  const topArtists = [...art.values()].sort((a, b) => b.plays - a.plays || b.n - a.n).slice(0, 12);
  blocks.artists = topArtists.length
    ? sec('Artists in your library', `<div class="rail">${topArtists.map(a => card({ cover: a.cover, title: a.name, sub: `${a.n} song${a.n === 1 ? '' : 's'}`, kind: 'artist', key: a.name, round: true })).join('')}</div>`, `<button data-action="goto-library" data-lib="artists">See all</button>`)
    : '';

  const order = normalizeOrder(layout && layout.order, HOME_SECTIONS.map(x => x[0]));
  const hidden = Array.isArray(layout && layout.hidden) ? layout.hidden : [];
  const html = order.filter(id => !hidden.includes(id)).map(id => blocks[id] || '').join('');
  if (!html.trim()) {
    return `<div class="empty onboarding">
      ${IC.palette}<b>Home is cleared</b>
      Every Home block is hidden right now. Bring back the ones you want in the Customizer.
      <div class="onboard-actions"><button class="btn primary" data-action="open-customize">${IC.palette}<span>Open Customizer</span></button></div>
    </div>`;
  }
  return html;
}

/* ---------- SEARCH ---------- */
/* Cache each track's lowercased search blob so repeated searches (typing) don't
   rebuild it every keystroke. Non-enumerable => never written back to IndexedDB.
   Search fields are immutable after import, so this stays valid. */
export function searchBlob(t) {
  let b = t._sb;
  if (b === undefined) {
    b = (t.title + ' ' + (t.artist || '') + ' ' + (t.album || '') + ' ' + (t.genre || '')).toLowerCase();
    try { Object.defineProperty(t, '_sb', { value: b, enumerable: false, writable: true, configurable: true }); }
    catch { t._sb = b; }
  }
  return b;
}

export function renderSearch({ q, tracks, albums, artists, playlists = [], byId, genres, playingId }) {
  if (!q) {
    if (!genres.length) return `<div class="empty">${IC.search}<b>Search your library</b>Songs, artists, albums, playlists — all offline.</div>`;
    return `<div class="section" style="margin-top:6px"><div class="section-head"><h2>Browse by genre</h2><span class="sec-note">${genres.length} in your library</span></div>
      <div class="genre-grid">${genres.map((g, i) => `<button class="genre" style="background:${GENRE_TINTS[i % GENRE_TINTS.length]}" data-action="genre-search" data-genre="${esc(g)}"><span>${esc(g)}</span><i>${IC.play}</i></button>`).join('')}</div>
      <p class="search-hint">Search matches song titles, artists, albums, genres and playlists — right on this device.</p></div>`;
  }
  const ql = q.toLowerCase();
  const tHits = tracks.filter(t => searchBlob(t).includes(ql));
  const aHits = albums.filter(a => (a.name + ' ' + a.artist).toLowerCase().includes(ql));
  const arHits = artists.filter(a => a.name.toLowerCase().includes(ql));
  const pHits = playlists.filter(pl => pl.name.toLowerCase().includes(ql));

  if (!tHits.length && !aHits.length && !arHits.length && !pHits.length) {
    return `<div class="empty">${IC.search}<b>No results for “${esc(q)}”</b>Try a different spelling or fewer words.</div>`;
  }
  const parts = [];
  if (tHits.length) parts.push(`<div class="section" style="margin-top:10px"><div class="section-head"><h2>Songs</h2><span class="sec-note">${tHits.length} found</span></div>${trackList(tHits.slice(0, 40), { playingId, showAlbum: true, ctx: 'search:' + q })}</div>`);
  if (arHits.length) parts.push(`<div class="section"><div class="section-head"><h2>Artists</h2></div><div class="rail">${arHits.slice(0, 12).map(a => card({ cover: a.tracks[0].id, title: a.name, sub: `${a.tracks.length} songs`, kind: 'artist', key: a.name, round: true })).join('')}</div></div>`);
  if (aHits.length) parts.push(`<div class="section"><div class="section-head"><h2>Albums</h2></div><div class="rail">${aHits.slice(0, 12).map(a => card({ cover: a.tracks[0].id, title: a.name, sub: a.artist, kind: 'album', key: a.key })).join('')}</div></div>`);
  if (pHits.length) parts.push(`<div class="section"><div class="section-head"><h2>Playlists</h2></div><div class="rail">${pHits.slice(0, 12).map(pl => playlistCard(pl, pl.trackIds.length, byId)).join('')}</div></div>`);
  return parts.join('');
}

/* ---------- LIBRARY ---------- */
export function renderLibrary({ tab, tracks, albums, artists, playlists, recent, playingId, sort = 'title', byId }) {
  if (!tracks.length) {
    return `<div class="empty onboarding">${IC.note}<b>No music yet</b>Import audio files from your tablet — they get copied into the app and stay offline.
      <div class="onboard-actions">
        <button class="btn primary" data-action="import">${IC.upload}<span>Add files</span></button>
        <button class="btn" data-action="import-folder"><span>Add folder</span></button>
      </div></div>`;
  }
  if (tab === 'songs') {
    const sorted = [...tracks];
    if (sort === 'artist') sorted.sort((a, b) => (a.artist || '').localeCompare(b.artist || '') || a.title.localeCompare(b.title));
    else if (sort === 'added') sorted.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    else if (sort === 'plays') sorted.sort((a, b) => (b.playCount || 0) - (a.playCount || 0) || a.title.localeCompare(b.title));
    else sorted.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
    const opts = [['title', 'Title A–Z'], ['artist', 'Artist'], ['added', 'Recently added'], ['plays', 'Most played']];
    return `<div class="lib-toolbar">
        <button class="btn primary" data-action="play-ctx" data-ctx="songs" data-shuffle="1">${IC.shuffle}<span>Shuffle</span></button>
        <label class="sortwrap"><span>Sort</span><select id="lib-sort" aria-label="Sort songs">${opts.map(([v, l]) => `<option value="${v}"${sort === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <div class="lib-summary">${sorted.length} song${sorted.length === 1 ? '' : 's'} · ${fmtLong(sorted.reduce((s, t) => s + (t.duration || 0), 0))}</div>
      ${trackList(sorted, { playingId, showAlbum: true, ctx: 'songs' })}`;
  }
  if (tab === 'albums') {
    return `<div class="grid">${albums.map(a => card({ cover: a.tracks[0].id, title: a.name, sub: a.artist, kind: 'album', key: a.key })).join('')}</div>`;
  }
  if (tab === 'artists') {
    return `<div class="grid artists">${artists.map(a => card({ cover: a.tracks[0].id, title: a.name, sub: `${a.tracks.length} songs`, kind: 'artist', key: a.name, round: true })).join('')}</div>`;
  }
  if (tab === 'playlists') {
    const body = playlists.length
      ? playlists.map(pl => `<div class="row" data-action="open-detail" data-kind="playlist" data-key="${esc(pl.id)}">
          ${coverBox('thumb', playlistCover(pl, byId))}
          <div class="txt"><div class="rt">${esc(pl.name)}</div><div class="rs">${pl.trackIds.length} song${pl.trackIds.length === 1 ? '' : 's'}</div></div>
          <button class="more" data-action="playlist-menu" data-id="${esc(pl.id)}" aria-label="More">${IC.more}</button>
        </div>`).join('')
      : `<div class="empty">${IC.playlist}<b>No playlists yet</b>Group songs your way — no algorithm involved.</div>`;
    return `<div class="lib-toolbar"><button class="btn" data-action="new-playlist">${IC.plus}<span>New playlist</span></button></div>
      <div class="list">${body}</div>`;
  }
  return `<div class="lib-summary" style="margin-top:8px">${recent.length ? 'Recently played tracks' : ''}</div>
    ${trackList(recent, { playingId, showAlbum: true, ctx: 'recent', empty: 'Play something and it will show up here.' })}`;
}

/* ---------- DETAIL ---------- */
function detailTop(title) {
  return `<header class="detail-top">
    <button class="icon-btn" data-action="back" aria-label="Back">${IC.back}</button>
    <div class="dt-title">${esc(title)}</div>
    <span class="dt-spacer"></span>
  </header>`;
}

function recCard(pl, recs) {
  if (!recs || !recs.length) return '';
  return `<div class="rec-card">
    <div class="rec-head">
      <div class="rec-ava">${coverBox('', (recs[0] && recs[0].id) || '')}</div>
      <div class="rec-title"><h3>Recommended Songs</h3><span>Based on this playlist</span></div>
      <button class="icon-btn small" data-action="rec-refresh" aria-label="Refresh recommendations">${IC.shuffle}</button>
    </div>
    <div class="rec-list">${recs.map(t => trackRow(t, { action: 'play-rec' })).join('')}</div>
  </div>`;
}

function hero(artId, kicker, title, sub, actions) {
  return `<div class="detail-hero">
    ${coverBox('bigart', artId)}
    <div class="hero-copy">
      <div class="kicker">${esc(kicker)}</div>
      <h2>${esc(title)}</h2>
      <div class="detail-sub">${esc(sub)}</div>
      <div class="detail-actions">${actions}</div>
    </div>
  </div>`;
}

export function renderDetail({ kind, data, playingId }) {
  if (kind === 'playlist') {
    const { pl, tracks, recs } = data;
    const entries = data.entries || tracks.map(t => ({ kind: 'track', track: t }));
    const ctx = 'playlist:' + pl.id;
    const dur = tracks.reduce((s, t) => s + (t.duration || 0), 0);
    const total = entries.length;
    const need = total - tracks.length;
    const meta = total
      ? `${total} song${total === 1 ? '' : 's'} · ${need ? (tracks.length ? `${tracks.length} in library · ${need} to add` : `${need} to add`) : fmtLong(dur)}`
      : '';
    const cover = (tracks[0] && tracks[0].id) || '';

    if (data.reordering) {
      const bar = `<header class="reorder-bar">
        <button class="icon-btn" data-action="pl-reorder-done" aria-label="Back to playlist">${IC.back}</button>
        <div class="rb-title">Reorder · ${esc(pl.name)}</div>
        <button class="btn primary sm" data-action="pl-reorder-done">${IC.check}<span>Done</span></button>
      </header>`;
      const rlist = total
        ? `<div class="list reorder-list" data-reorder-pl="${esc(pl.id)}">${entries.map((e, i) => e.kind === 'track'
            ? reorderTrackRow(e.track, { playingId, plId: pl.id, first: i === 0, last: i === total - 1 })
            : reorderPendingRow(e.pid, e.info, { plId: pl.id, first: i === 0, last: i === total - 1 })).join('')}</div>`
        : `<div class="empty">${IC.note}<b>Nothing to reorder yet</b>Add songs to this playlist first.</div>`;
      return `${bar}<div class="reorder-hint">Drag the dotted grip on the left, or use the arrows, to move songs. Order saves automatically.</div>${rlist}`;
    }

    const list = total
      ? `<div class="list" data-ctx="${esc(ctx)}">${entries.map(e => e.kind === 'track'
          ? trackRow(e.track, { playingId, plId: pl.id })
          : pendingRow(e.pid, e.info, pl.id)).join('')}</div>`
      : `<div class="empty">${IC.note}<b>Empty playlist</b>Add songs from your library.<br>
          <button class="btn primary" data-action="add-songs" data-id="${esc(pl.id)}" style="margin-top:16px">${IC.plus}<span>Add songs</span></button></div>`;

    return `${detailTop(pl.name)}
      <section class="pl-hero">
        <div class="pl-art">${coverBox('bigart', cover)}</div>
        <div class="pl-btns">
          <button class="playbig" data-action="play-ctx" data-ctx="${esc(ctx)}" aria-label="Play">${IC.play}</button>
          <button class="shufbig" data-action="play-ctx" data-ctx="${esc(ctx)}" data-shuffle="1" aria-label="Shuffle">${IC.shuffle}</button>
        </div>
      </section>
      <div class="pl-head">
        <div class="kicker">Playlist</div>
        <h1 class="pl-name">${esc(pl.name)}</h1>
        <div class="pl-actions">
          <button class="pl-pill" data-action="pl-edit" data-id="${esc(pl.id)}">${IC.gear}<span>Edit</span></button>
          <button class="pl-pill" data-action="add-songs" data-id="${esc(pl.id)}">${IC.plus}<span>Add songs</span></button>
          <button class="pl-pill" data-action="pl-reorder" data-id="${esc(pl.id)}">${IC.grip}<span>Reorder</span></button>
          <button class="pl-pill" data-action="pl-download" data-id="${esc(pl.id)}">${IC.lock}<span>Download</span></button>
          <button class="pl-pill" data-action="pl-share" data-id="${esc(pl.id)}">${IC.share}<span>Share</span></button>
        </div>
        ${meta ? `<div class="pl-meta">${meta}</div>` : ''}
      </div>
      ${list}
      ${recCard(pl, recs)}`;
  }

  if (kind === 'mix') {
    const { mix } = data;
    const ctx = 'mix:' + mix.key;
    const actions = `<button class="playbig" data-action="play-ctx" data-ctx="${esc(ctx)}" aria-label="Play">${IC.play}</button>
      <button class="shufbig" data-action="play-ctx" data-ctx="${esc(ctx)}" data-shuffle="1" aria-label="Shuffle">${IC.shuffle}</button>`;
    return `${detailTop(mix.name)}${hero(mix.cover, 'Mix', mix.name, `${mix.tracks.length} songs${mix.desc ? ' · ' + mix.desc : ''}`, actions)}
      ${trackList(mix.tracks, { playingId, showAlbum: true, ctx })}`;
  }

  if (kind === 'album') {
    const { album } = data;
    const actions = `<button class="playbig" data-action="play-ctx" data-ctx="album:${esc(album.key)}" aria-label="Play">${IC.play}</button>
      <button class="shufbig" data-action="play-ctx" data-ctx="album:${esc(album.key)}" data-shuffle="1" aria-label="Shuffle">${IC.shuffle}</button>`;
    return `${detailTop(album.name)}${hero(album.tracks[0].id, 'Album', album.name, `${album.artist}${album.year ? ' · ' + album.year : ''} · ${album.tracks.length} songs`, actions)}
      ${trackList(album.tracks, { playingId, numbered: true, ctx: 'album:' + album.key })}`;
  }

  if (kind === 'artist') {
    const { artist } = data;
    const total = artist.tracks.reduce((s, t) => s + (t.playCount || 0), 0);
    const actions = `<button class="playbig" data-action="play-ctx" data-ctx="artist:${esc(artist.name)}" data-shuffle="1" aria-label="Shuffle play">${IC.play}</button>`;
    const sorted = [...artist.tracks].sort((a, b) => (b.playCount || 0) - (a.playCount || 0));
    return `${detailTop(artist.name)}${hero(artist.tracks[0].id, 'Artist', artist.name, `${artist.tracks.length} songs${total ? ` · ${total} plays` : ''}`, actions)}
      ${trackList(sorted, { playingId, showAlbum: true, ctx: 'artist:' + artist.name })}`;
  }

  if (kind === 'favorites') {
    const { tracks } = data;
    const actions = tracks.length ? `<button class="playbig" data-action="play-ctx" data-ctx="favorites" aria-label="Play">${IC.play}</button>
      <button class="shufbig" data-action="play-ctx" data-ctx="favorites" data-shuffle="1" aria-label="Shuffle">${IC.shuffle}</button>` : '';
    return `${detailTop('Liked Songs')}${hero('', 'Playlist', 'Liked Songs', `${tracks.length} song${tracks.length === 1 ? '' : 's'}`, actions)}
      ${trackList(tracks, { playingId, showAlbum: true, ctx: 'favorites', empty: 'Tap the heart on any track to save it here.' })}`;
  }

  if (kind === 'recent') {
    const { tracks } = data;
    const actions = tracks.length ? `<button class="playbig" data-action="play-ctx" data-ctx="recent" aria-label="Play">${IC.play}</button>` : '';
    return `${detailTop('Recently played')}${hero('', 'History', 'Recently played', `${tracks.length} songs`, actions)}
      ${trackList(tracks, { playingId, showAlbum: true, ctx: 'recent', empty: 'Nothing played yet.' })}`;
  }
  return '';
}

/* ---------- SETTINGS ---------- */
const ACCENTS = ['#f7941d', '#1ed760', '#38bdf8', '#a78bfa', '#fb7185', '#fbbf24', '#f97316', '#2dd4bf'];

export function renderSettings({ s, stats, vol }) {
  const accents = ACCENTS.map(c => `<button class="dot${s.accent === c ? ' on' : ''}" style="background:${c}" data-action="set-accent" data-color="${c}" aria-label="Accent ${c}"></button>`).join('');
  return `
  <div class="set-group" style="margin-top:4px">
    <div class="set-title">Your library</div>
    <div class="panel">
      <div class="stat-row">
        <div class="stat-mini"><b>${stats.count}</b><span>Songs</span></div>
        <div class="stat-mini"><b>${fmtLong(stats.runtime)}</b><span>Runtime</span></div>
        <div class="stat-mini"><b>${stats.favs}</b><span>Liked</span></div>
        <div class="stat-mini"><b>${stats.playlists}</b><span>Playlists</span></div>
      </div>
      <div class="setting"><div class="lbl"><b>Storage used</b><span id="storage-txt">calculating…</span><div class="storage-bar"><div id="storage-fill"></div></div></div></div>
      <div class="setting"><div class="lbl"><b>Import audio</b><span>MP3, M4A, FLAC, OGG, OPUS, WAV — copied into the app, nothing leaves your tablet.</span></div>
        <div class="btn-row"><button class="btn primary sm" data-action="import">${IC.upload}<span>Files</span></button><button class="btn sm" data-action="import-folder">Folder</button></div></div>
      <div class="setting"><div class="lbl"><b>Analyze library</b><span>Measures loudness for volume leveling and builds waveforms. Runs in the background.</span></div>
        <button class="btn sm" data-action="analyze">Analyze</button></div>
      <div class="setting"><div class="lbl"><b>Clear everything</b><span>Deletes all imported songs, playlists and history from this app.</span></div>
        <button class="btn sm danger" data-action="wipe">Wipe</button></div>
    </div>
  </div>

  <div class="set-group">
    <div class="set-title">Playback</div>
    <div class="panel">
      <div class="setting"><div class="lbl"><b>Crossfade</b><span id="xfade-lbl">${s.crossfade ? s.crossfade + ' seconds' : 'Off'}</span></div>
        <input type="range" min="0" max="12" step="1" value="${s.crossfade}" data-set="crossfade" style="width:120px;--p:${(s.crossfade / 12) * 100}%"></div>
      <div class="setting"><div class="lbl"><b>Volume leveling</b><span>Evens out loud and quiet tracks like ReplayGain.</span></div>
        <label class="switch"><input type="checkbox" data-set="normalize" ${s.normalize ? 'checked' : ''}><i></i></label></div>
      <div class="setting"><div class="lbl"><b>App volume</b><span>Phone volume still works on top of this.</span></div>
        <input type="range" min="0" max="100" step="1" value="${Math.round((vol ?? s.vol ?? 1) * 100)}" data-vol style="width:120px;--p:${Math.round((vol ?? s.vol ?? 1) * 100)}%"></div>
      <div class="setting"><div class="lbl"><b>Playback speed</b><span>Pitch is preserved.</span></div>
        <select data-set="speed">${[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map(v => `<option value="${v}" ${s.speed === v ? 'selected' : ''}>${v}×</option>`).join('')}</select></div>
      <div class="setting"><div class="lbl"><b>Equalizer</b><span>${s.eqOn ? 'On · ' + esc(s.eqName || 'Custom') : 'Off'}</span></div>
        <button class="btn sm" data-action="open-eq">Open</button></div>
      <div class="setting"><div class="lbl"><b>Visualizer</b><span>Live spectrum on the album art.</span></div>
        <label class="switch"><input type="checkbox" data-set="showViz" ${s.showViz ? 'checked' : ''}><i></i></label></div>
    </div>
  </div>

  <div class="set-group">
    <div class="set-title">Lyrics</div>
    <div class="panel">
      <div class="setting"><div class="lbl"><b>Auto-fetch synced lyrics</b><span>Looks up time-synced lyrics on LRCLIB when a song starts.</span></div>
        <label class="switch"><input type="checkbox" data-set="autoLyrics" ${s.autoLyrics ? 'checked' : ''}><i></i></label></div>
    </div>
  </div>

  <div class="set-group">
    <div class="set-title">Appearance</div>
    <div class="panel">
      <div class="setting" style="border-bottom:0;padding-bottom:6px"><div class="lbl"><b>Accent color</b><span>Tints buttons, highlights and glows across the app.</span></div></div>
      <div class="accent-dots">${accents}</div>
    </div>
  </div>

  <div class="set-group">
    <div class="set-title">Customize</div>
    <div class="panel">
      <button class="studio-card" data-action="open-customize">
        <span class="studio-ico">${IC.palette}</span>
        <span class="studio-txt"><b>Open the Customizer</b><span>Accent, canvas, corners, density, Home layout, tab dock and greeting.</span></span>
        <span class="studio-go">${IC.chevR}</span>
      </button>
    </div>
  </div>

  <div class="set-group">
    <div class="set-title">About</div>
    <div class="panel">
      <div class="setting" style="border-bottom:0"><div class="lbl"><b>Vibify 2.0</b><span>Offline music player PWA. Your files, your device — no accounts, no ads, no skip limits.</span></div></div>
    </div>
  </div>`;
}

/* ---------- CUSTOMIZER ---------- */
function custMove(action, id, dir, disabled) {
  return `<button class="cz-mini" data-action="${action}" data-id="${esc(id)}" data-dir="${dir}" aria-label="Move ${dir < 0 ? 'up' : 'down'}"${disabled ? ' disabled' : ''}>${dir < 0 ? IC.up : IC.down}</button>`;
}

export function renderCustomize({ s }) {
  const accent = String(s.accent || '#f7941d').toLowerCase();
  const canvas = s.canvas || 'ember';
  const shape = s.shape || 'soft';
  const density = s.density || 'cozy';
  const homeOrder = normalizeOrder(s.homeOrder, HOME_SECTIONS.map(x => x[0]));
  const homeHidden = Array.isArray(s.homeHidden) ? s.homeHidden : [];
  const tabOrder = normalizeOrder(s.tabOrder, TAB_IDS);
  const tabHidden = Array.isArray(s.tabHidden) ? s.tabHidden : [];
  const startTab = TAB_IDS.includes(s.startTab) ? s.startTab : 'home';
  const rainbowSpeed = s.rainbowSpeed || 4;
  const presets = ACCENTS.map(c => `<button class="dot${accent === c.toLowerCase() ? ' on' : ''}" style="background:${c}" data-action="set-accent" data-color="${c}" aria-label="Accent ${c}"></button>`).join('')
    + `<button class="dot${accent === 'rainbow' ? ' on' : ''}" style="background:conic-gradient(from 0deg,#f43f5e,#f59e0b,#84cc16,#06b6d4,#6366f1,#d946ef,#f43f5e)" data-action="set-accent" data-color="rainbow" aria-label="Accent rainbow"></button>`;
  const customOn = accent !== 'rainbow' && !ACCENTS.some(c => c.toLowerCase() === accent);

  const themes = CANVASES.map(c => `<button class="cz-theme${canvas === c.id ? ' on' : ''}" data-action="cust-canvas" data-id="${c.id}" title="${esc(c.note)}">
      <i style="background:${c.swatch}"></i><b>${esc(c.name)}</b>
    </button>`).join('');

  const homeItems = homeOrder.map((id, i) => {
    const hidden = homeHidden.includes(id);
    const label = (HOME_SECTIONS.find(x => x[0] === id) || [id, id])[1];
    return `<div class="cz-item${hidden ? ' off' : ''}">
      <span class="cz-num">${i + 1}</span>
      <span class="cz-name">${esc(label)}</span>
      ${custMove('cust-home-move', id, -1, i === 0)}
      ${custMove('cust-home-move', id, 1, i === homeOrder.length - 1)}
      <button class="cz-mini eye${hidden ? ' on' : ''}" data-action="cust-home-toggle" data-id="${esc(id)}" aria-label="${hidden ? 'Show' : 'Hide'} ${esc(label)}">${hidden ? IC.eyeOff : IC.eye}</button>
    </div>`;
  }).join('');

  const tabItems = tabOrder.map((id, i) => {
    const hidden = tabHidden.includes(id);
    const label = TAB_LABELS[id] || id;
    return `<div class="cz-item${hidden ? ' off' : ''}">
      <span class="cz-num">${i + 1}</span>
      <span class="cz-name">${esc(label)}</span>
      ${custMove('cust-tab-move', id, -1, i === 0)}
      ${custMove('cust-tab-move', id, 1, i === tabOrder.length - 1)}
      <button class="cz-mini eye${hidden ? ' on' : ''}" data-action="cust-tab-toggle" data-id="${esc(id)}" aria-label="${hidden ? 'Show' : 'Hide'} ${esc(label)} tab">${hidden ? IC.eyeOff : IC.eye}</button>
    </div>`;
  }).join('');

  return `<div class="cz">
    <div class="cz-sec">
      <div class="cz-head"><b>Accent</b><span>Buttons, glows & highlights</span></div>
      <div class="accent-dots cz-dotrow">
        ${presets}
        <label class="dot dot-custom${customOn ? ' on' : ''}" title="Pick any color">
          <input type="color" id="cz-accent" value="${esc(accent)}" aria-label="Custom accent color">
          ${IC.palette}
        </label>
      </div>
    </div>

    <div class="cz-sec">
      <div class="cz-head"><b>Canvas</b><span>Background mood</span></div>
      <div class="cz-themes">${themes}</div>
      ${canvas === 'rainbow' || accent === 'rainbow' ? `<div class="cz-row"><div class="cz-lbl"><b>Rainbow speed</b><span>${rainbowSpeed}×</span></div><input type="range" min="1" max="20" step="1" value="${rainbowSpeed}" data-set="rainbowSpeed" style="--p:${((rainbowSpeed - 1) / 19) * 100}%"></div>` : ''}
    </div>

    <div class="cz-sec">
      <div class="cz-head"><b>Look & feel</b><span>Shape, spacing and motion</span></div>
      <div class="cz-row"><div class="cz-lbl"><b>Corners</b><span>Soften or sharpen the whole UI</span></div>
        <div class="cz-seg">${SHAPES.map(([id, label]) => `<button class="${shape === id ? 'on' : ''}" data-action="cust-shape" data-id="${id}">${label}</button>`).join('')}</div></div>
      <div class="cz-row"><div class="cz-lbl"><b>Density</b><span>How tightly rows are packed</span></div>
        <div class="cz-seg">${DENSITIES.map(([id, label]) => `<button class="${density === id ? 'on' : ''}" data-action="cust-density" data-id="${id}">${label}</button>`).join('')}</div></div>
      <div class="cz-toggle-row"><div class="cz-lbl"><b>Ambient glow</b><span>Warm light behind the content</span></div>
        <label class="switch"><input type="checkbox" data-cust="glow" ${s.glow !== false ? 'checked' : ''}><i></i></label></div>
      <div class="cz-toggle-row"><div class="cz-lbl"><b>Animations</b><span>Pops, slides and pulsing bars</span></div>
        <label class="switch"><input type="checkbox" data-cust="motion" ${s.motion !== false ? 'checked' : ''}><i></i></label></div>
    </div>

    <div class="cz-sec">
      <div class="cz-head"><b>Greeting</b><span>Shown on the Home header</span></div>
      <input id="cz-name" class="cz-input" type="text" maxlength="20" placeholder="Your name (optional)" value="${esc(s.nickname || '')}" autocomplete="off" spellcheck="false">
    </div>

    <div class="cz-sec">
      <div class="cz-head"><b>Home layout</b><span>Reorder or hide blocks</span></div>
      <div class="cz-list" data-cz-list="home">${homeItems}</div>
    </div>

    <div class="cz-sec">
      <div class="cz-head"><b>Tab dock</b><span>Arrange or hide the main tabs</span></div>
      <div class="cz-list" data-cz-list="tabs">${tabItems}</div>
      <div class="cz-start"><span>Open on launch</span>
        <div class="cz-seg">${tabOrder.map(id => `<button class="${startTab === id ? 'on' : ''}" data-action="cust-start" data-id="${id}">${TAB_LABELS[id]}</button>`).join('')}</div>
      </div>
    </div>

    <div class="cz-foot">
      <button class="btn danger wide" data-action="cust-reset">${IC.reset}<span>Reset customization</span></button>
      <p>Saved on this device. Audio, playlists and playback settings are untouched.</p>
    </div>
  </div>`;
}

export { ACCENTS };
