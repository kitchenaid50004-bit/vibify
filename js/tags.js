/* tags.js — dependency-free audio metadata + cover art reader
   Supports: ID3v2.2/2.3/2.4, ID3v1, FLAC (Vorbis comments + picture),
             MP4/M4A/AAC (iTunes ilst), Ogg Vorbis/Opus, WAV INFO. */

const HEAD = 1.6 * 1024 * 1024;
const TAIL = 1.6 * 1024 * 1024;

const dec8 = new TextDecoder('utf-8');
const decLatin = new TextDecoder('latin1');
const dec16le = new TextDecoder('utf-16le');
const dec16be = new TextDecoder('utf-16be');

const ascii = (u8, o, n) => decLatin.decode(u8.subarray(o, o + n));
const u32be = (u8, o) => ((u8[o] << 24) >>> 0) + (u8[o + 1] << 16) + (u8[o + 2] << 8) + u8[o + 3];
const u32le = (u8, o) => (u8[o] | (u8[o + 1] << 8) | (u8[o + 2] << 16) | (u8[o + 3] << 24)) >>> 0;
const syncsafe = (u8, o) => ((u8[o] & 0x7f) << 21) | ((u8[o + 1] & 0x7f) << 14) | ((u8[o + 2] & 0x7f) << 7) | (u8[o + 3] & 0x7f);

function decodeText(u8, enc) {
  // strip trailing nulls
  let end = u8.length;
  while (end > 0 && u8[end - 1] === 0) end--;
  const b = u8.subarray(0, end);
  if (!b.length) return '';
  try {
    if (enc === 1) {
      if (b[0] === 0xff && b[1] === 0xfe) return dec16le.decode(b.subarray(2));
      if (b[0] === 0xfe && b[1] === 0xff) return dec16be.decode(b.subarray(2));
      return dec16le.decode(b);
    }
    if (enc === 2) return dec16be.decode(b);
    if (enc === 3) return dec8.decode(b);
    // latin1 slot, but modern taggers often dump utf-8 here
    try {
      const s = dec8.decode(b, { fatal: true });
      return s;
    } catch { return decLatin.decode(b); }
  } catch { return decLatin.decode(b); }
}

const clean = s => (s || '').replace(/\u0000+/g, '').replace(/\s+/g, ' ').trim();

/* ---------------- ID3v2 ---------------- */
function parseID3(u8) {
  const out = {};
  if (ascii(u8, 0, 3) !== 'ID3') return out;
  const ver = u8[3];
  const flags = u8[5];
  const size = syncsafe(u8, 6);
  let p = 10;
  if (flags & 0x40) { // extended header
    if (ver >= 4) p += syncsafe(u8, p);
    else p += u32be(u8, p) + 4;
  }
  const end = Math.min(u8.length, 10 + size);
  const idLen = ver === 2 ? 3 : 4;
  const hdrLen = ver === 2 ? 6 : 10;
  const map = {
    TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist',
    TALB: 'album', TAL: 'album', TPE2: 'albumArtist', TP2: 'albumArtist',
    TYER: 'year', TYE: 'year', TDRC: 'year', TRCK: 'track', TRK: 'track',
    TPOS: 'disc', TPA: 'disc', TCON: 'genre', TCO: 'genre',
    TBPM: 'bpm', TBP: 'bpm', TKEY: 'key', TKE: 'key',
    TCOM: 'composer', TCM: 'composer', TPUB: 'label', TENC: 'encoder',
  };
  let guard = 0;
  while (p + hdrLen <= end && guard++ < 400) {
    const id = ascii(u8, p, idLen);
    if (!id || id.charCodeAt(0) === 0) break;
    let fsize;
    if (ver === 2) fsize = (u8[p + 3] << 16) | (u8[p + 4] << 8) | u8[p + 5];
    else if (ver === 4) fsize = syncsafe(u8, p + 4);
    else fsize = u32be(u8, p + 4);
    if (fsize <= 0 || p + hdrLen + fsize > end) break;
    const fflags = ver === 2 ? 0 : (u8[p + 8] << 8) | u8[p + 9];
    let d = p + hdrLen;
    let dEnd = d + fsize;
    // skip compressed / encrypted frames
    const compressed = ver >= 4 ? (fflags & 0x0008) : (fflags & 0x0080);
    const encrypted = ver >= 4 ? (fflags & 0x0004) : (fflags & 0x0040);
    if (ver >= 4 && (fflags & 0x0040)) d += 1;           // grouping id
    if (ver >= 4 && (fflags & 0x0001)) d += 4;           // data length indicator
    if (!compressed && !encrypted && dEnd > d) {
      const body = u8.subarray(d, dEnd);
      const name = map[id];
      if (name && id[0] === 'T') {
        const txt = clean(decodeText(body.subarray(1), body[0]));
        if (txt) out[name] = txt;
      } else if (id === 'USLT' || id === 'ULT') {
        const enc = body[0];
        // enc(1) lang(3) descriptor(0-term) lyrics
        let q = 4;
        if (enc === 1 || enc === 2) { while (q + 1 < body.length && !(body[q] === 0 && body[q + 1] === 0)) q += 2; q += 2; }
        else { while (q < body.length && body[q] !== 0) q++; q++; }
        const lyr = decodeText(body.subarray(q), enc).trim();
        if (lyr) out.unsyncedLyrics = lyr;
      } else if (id === 'APIC' || id === 'PIC') {
        try {
          const enc = body[0];
          let q = 1;
          let mime;
          if (id === 'APIC') {
            let m = q; while (m < body.length && body[m] !== 0) m++;
            mime = ascii(body, q, m - q); q = m + 1;
          } else {
            mime = 'image/' + ascii(body, q, 3).toLowerCase().replace('jpg', 'jpeg'); q += 3;
          }
          q += 1; // picture type
          if (enc === 1 || enc === 2) { while (q + 1 < body.length && !(body[q] === 0 && body[q + 1] === 0)) q += 2; q += 2; }
          else { while (q < body.length && body[q] !== 0) q++; q++; }
          const data = body.subarray(q);
          if (data.length > 200 && !out.cover) out.cover = { data, mime: mime || 'image/jpeg' };
        } catch { /* ignore */ }
      } else if (id === 'TXXX' || id === 'TXX') {
        const enc = body[0];
        let q = 1;
        if (enc === 1 || enc === 2) { while (q + 1 < body.length && !(body[q] === 0 && body[q + 1] === 0)) q += 2; q += 2; }
        else { while (q < body.length && body[q] !== 0) q++; q++; }
        const key = clean(decodeText(body.subarray(1, q), enc)).toUpperCase();
        const val = clean(decodeText(body.subarray(q), enc));
        if (key === 'LYRICS' || key === 'UNSYNCEDLYRICS' || key === 'SYNCEDLYRICS') {
          if (val) out.unsyncedLyrics = val;
        } else if (key && val && !out[key.toLowerCase()]) out[key.toLowerCase()] = val;
      }
    }
    p += hdrLen + fsize;
  }
  return out;
}

/* ---------------- ID3v1 ---------------- */
function parseID3v1(u8) {
  if (u8.length < 128) return {};
  const o = u8.length - 128;
  if (ascii(u8, o, 3) !== 'TAG') return {};
  const g = t => clean(decLatin.decode(t).replace(/\0/g, ' '));
  return {
    title: g(u8.subarray(o + 3, o + 33)),
    artist: g(u8.subarray(o + 33, o + 63)),
    album: g(u8.subarray(o + 63, o + 93)),
    year: g(u8.subarray(o + 93, o + 97)),
  };
}

/* ---------------- FLAC ---------------- */
function parseFlac(u8) {
  const out = {};
  if (ascii(u8, 0, 4) !== 'fLaC') return out;
  let p = 4, guard = 0;
  while (p + 4 <= u8.length && guard++ < 64) {
    const last = u8[p] & 0x80;
    const type = u8[p] & 0x7f;
    const len = (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3];
    const b = u8.subarray(p + 4, p + 4 + len);
    if (type === 0 && b.length >= 18) {
      const sr = (b[10] << 12) | (b[11] << 4) | (b[12] >> 4);
      const total = (b[13] & 0x0f) * 4294967296 + u32be(b, 14);
      if (sr > 0 && total > 0) out.duration = total / sr;
    } else if (type === 4) {
      let q = 0;
      const vl = u32le(b, q); q += 4 + vl;
      const n = u32le(b, q); q += 4;
      for (let i = 0; i < n && q + 4 <= b.length; i++) {
        const l = u32le(b, q); q += 4;
        const kv = dec8.decode(b.subarray(q, q + l)); q += l;
        const eq = kv.indexOf('=');
        if (eq < 0) continue;
        applyVorbis(out, kv.slice(0, eq).toUpperCase(), kv.slice(eq + 1));
      }
    } else if (type === 6 && !out.cover) {
      try {
        let q = 0;
        q += 4; // pic type
        const ml = u32be(b, q); q += 4;
        const mime = ascii(b, q, ml); q += ml;
        const dl = u32be(b, q); q += 4 + dl;
        q += 16; // w h depth colors
        const pl = u32be(b, q); q += 4;
        if (pl > 200) out.cover = { data: b.subarray(q, q + pl), mime: mime || 'image/jpeg' };
      } catch { /* ignore */ }
    }
    if (last) break;
    p += 4 + len;
  }
  return out;
}

function applyVorbis(out, key, val) {
  switch (key) {
    case 'TITLE': out.title = clean(val); break;
    case 'ARTIST': out.artist = clean(val); break;
    case 'ALBUM': out.album = clean(val); break;
    case 'ALBUMARTIST': case 'ALBUM ARTIST': out.albumArtist = clean(val); break;
    case 'DATE': case 'YEAR': out.year = clean(val).slice(0, 4); break;
    case 'TRACKNUMBER': out.track = clean(val); break;
    case 'DISCNUMBER': out.disc = clean(val); break;
    case 'GENRE': out.genre = clean(val); break;
    case 'BPM': out.bpm = clean(val); break;
    case 'KEY': case 'INITIALKEY': out.key = clean(val); break;
    case 'LYRICS': case 'UNSYNCEDLYRICS': if (!out.unsyncedLyrics) out.unsyncedLyrics = val.trim(); break;
    case 'ITUNESADVISORY': case 'EXPLICIT': out.explicit = clean(val); break;
    case 'METADATA_BLOCK_PICTURE': {
      if (out.cover) break;
      try {
        const bin = atob(val);
        const pic = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) pic[i] = bin.charCodeAt(i);
        let q = 4;
        const ml = u32be(pic, q); q += 4;
        const mime = ascii(pic, q, ml); q += ml;
        const dl = u32be(pic, q); q += 4 + dl + 16;
        const pl = u32be(pic, q); q += 4;
        out.cover = { data: pic.subarray(q, q + pl), mime: mime || 'image/jpeg' };
      } catch { /* ignore */ }
      break;
    }
  }
}

/* ---------------- Ogg (Vorbis / Opus) ---------------- */
function parseOgg(u8) {
  const out = {};
  const s = ascii(u8, 0, Math.min(u8.length, 4096));
  let q = s.indexOf('OpusTags');
  if (q >= 0) q += 8;
  else {
    const v = s.indexOf('\u0001vorbis');
    if (v >= 0) q = v + 7;
    else return out;
  }
  const vl = u32le(u8, q); q += 4 + vl;
  const n = u32le(u8, q); q += 4;
  for (let i = 0; i < n && q + 4 <= u8.length; i++) {
    const l = u32le(u8, q); q += 4;
    const kv = dec8.decode(u8.subarray(q, q + l)); q += l;
    const eq = kv.indexOf('=');
    if (eq > 0) applyVorbis(out, kv.slice(0, eq).toUpperCase(), kv.slice(eq + 1));
  }
  return out;
}

/* ---------------- MP4 / M4A ---------------- */
function parseMp4(buf) {
  const out = {};
  const u8 = buf;
  const walk = (start, end, depth) => {
    let p = start, guard = 0;
    while (p + 8 <= end && guard++ < 200) {
      let size = u32be(u8, p);
      const type = ascii(u8, p + 4, 4);
      let head = 8;
      if (size === 1) { size = u32be(u8, p + 8) * 4294967296 + u32be(u8, p + 12); head = 16; }
      if (size === 0) size = end - p;
      if (size < head || p + size > end) break;
      const cStart = p + head, cEnd = p + size;
      if (type === 'moov' || type === 'udta' || type === 'trak' || type === 'mdia') walk(cStart, cEnd, depth + 1);
      else if (type === 'meta') walk(cStart + 4, cEnd, depth + 1);
      else if (type === 'ilst') readIlst(cStart, cEnd);
      p += size;
    }
  };
  const readIlst = (start, end) => {
    let p = start, guard = 0;
    while (p + 8 <= end && guard++ < 120) {
      const size = u32be(u8, p);
      const key = ascii(u8, p + 4, 4);
      if (size < 8 || p + size > end) break;
      // find data atom inside
      let q = p + 8;
      while (q + 16 <= p + size) {
        const dsize = u32be(u8, q);
        const dtype = ascii(u8, q + 4, 4);
        if (dsize < 8) break;
        if (dtype === 'data') {
          const flag = u32be(u8, q + 8) & 0xffffff;
          const payload = u8.subarray(q + 16, q + dsize);
          if (key === 'covr') {
            if (!out.cover) out.cover = { data: payload, mime: flag === 14 ? 'image/png' : 'image/jpeg' };
          } else if (key === 'trkn' || key === 'disk') {
            const n = payload.length >= 4 ? (payload[2] << 8) | payload[3] : 0;
            if (n) { if (key === 'trkn') out.track = String(n); else out.disc = String(n); }
          } else if (key === 'rtng') {
            out.explicit = (payload[0] === 1 || payload[0] === 4) ? '1' : '';
          } else {
            const txt = clean(dec8.decode(payload));
            if (txt) {
              if (key === '©nam') out.title = txt;
              else if (key === '©ART') out.artist = txt;
              else if (key === '©alb') out.album = txt;
              else if (key === 'aART') out.albumArtist = txt;
              else if (key === '©day') out.year = txt.slice(0, 4);
              else if (key === '©gen') out.genre = txt;
              else if (key === 'gnre') out.genre = out.genre || txt;
              else if (key === '©lyr') out.unsyncedLyrics = txt;
              else if (key === 'tmpo') out.bpm = String((payload[0] << 8) | payload[1]);
              else if (key === '©cmt') out.comment = txt;
            }
          }
          break;
        }
        q += dsize;
      }
      p += size;
    }
  };
  walk(0, u8.length, 0);
  return out;
}

/* ---------------- WAV ---------------- */
function parseWav(u8) {
  const out = {};
  if (ascii(u8, 0, 4) !== 'RIFF') return out;
  let p = 12, guard = 0;
  while (p + 8 <= u8.length && guard++ < 60) {
    const id = ascii(u8, p, 4);
    const size = u32le(u8, p + 4);
    if (id === 'LIST' && ascii(u8, p + 8, 4) === 'INFO') {
      let q = p + 12;
      while (q + 8 <= p + 8 + size && q + 8 <= u8.length) {
        const sid = ascii(u8, q, 4);
        const sl = u32le(u8, q + 4);
        const val = clean(dec8.decode(u8.subarray(q + 8, q + 8 + sl)));
        if (sid === 'INAM') out.title = val;
        else if (sid === 'IART') out.artist = val;
        else if (sid === 'IPRD') out.album = val;
        else if (sid === 'ICRD') out.year = val.slice(0, 4);
        else if (sid === 'IGNR') out.genre = val;
        q += 8 + sl + (sl % 2);
      }
    }
    if (id === 'data') break;
    p += 8 + size + (size % 2);
  }
  return out;
}

/* ---------------- public ---------------- */
function fromName(name) {
  let base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ');
  base = base.replace(/^\d{1,3}[\s.\-]+/, '');
  let artist = '', title = base;
  const dash = base.split(/\s+[-–—]\s+/);
  if (dash.length >= 2) { artist = dash[0].trim(); title = dash.slice(1).join(' - ').trim(); }
  return { title: title || name, artist };
}

export async function readTags(file) {
  const size = file.size;
  const head = new Uint8Array(await file.slice(0, Math.min(size, HEAD)).arrayBuffer());
  let tags = {};

  const sig4 = ascii(head, 0, 4);
  if (sig4 === 'fLaC') tags = parseFlac(head);
  else if (sig4 === 'RIFF') tags = parseWav(head);
  else if (ascii(head, 0, 4) === 'OggS') tags = parseOgg(head);
  else if (ascii(head, 4, 4) === 'ftyp') {
    tags = parseMp4(head);
    if (!tags.title && !tags.artist) {
      const tail = new Uint8Array(await file.slice(Math.max(0, size - TAIL)).arrayBuffer());
      const t2 = parseMp4(tail);
      tags = { ...t2, ...tags };
    }
  } else {
    tags = parseID3(head);
    if (!tags.title || !tags.artist) {
      const tail = new Uint8Array(await file.slice(Math.max(0, size - 128)).arrayBuffer());
      const v1 = parseID3v1(tail);
      tags = { ...v1, ...Object.fromEntries(Object.entries(tags).filter(([, v]) => v)) };
    }
  }

  const fb = fromName(file.name);
  const title = clean(tags.title) || fb.title;
  let artist = clean(tags.artist) || fb.artist || 'Unknown artist';
  // "Artist - Title" accidentally in the title field
  if (!tags.artist && /\s+-\s+/.test(title) && !fb.artist) {
    const [a, ...rest] = title.split(/\s+-\s+/);
    if (rest.length) { artist = a.trim(); tags.title = rest.join(' - ').trim(); }
  }

  let cover = null;
  if (tags.cover && tags.cover.data && tags.cover.data.length > 200) {
    try {
      const bytes = tags.cover.data;
      cover = new Blob([bytes], { type: tags.cover.mime || 'image/jpeg' });
      if (cover.size > 6 * 1024 * 1024) cover = null;
    } catch { cover = null; }
  }

  const trackNo = parseInt(clean(tags.track) || '0', 10) || 0;
  const year = parseInt((clean(tags.year) || '').match(/\d{4}/)?.[0] || '0', 10) || 0;

  return {
    title: clean(tags.title) || title,
    artist: clean(artist) || 'Unknown artist',
    album: clean(tags.album) || 'Unknown album',
    albumArtist: clean(tags.albumArtist) || '',
    genre: clean(tags.genre) || '',
    year,
    trackNo,
    discNo: parseInt(clean(tags.disc) || '0', 10) || 0,
    bpm: parseFloat(clean(tags.bpm) || '0') || 0,
    key: clean(tags.key) || '',
    comment: clean(tags.comment) || '',
    unsyncedLyrics: tags.unsyncedLyrics || '',
    explicit: /^(1|4|true|yes|explicit)$/i.test(String(tags.explicit || tags.itunesadvisory || '').trim()),
    cover,
    durationHint: tags.duration || 0,
  };
}

export async function readDuration(blob) {
  return new Promise(resolve => {
    const url = URL.createObjectURL(blob);
    const a = new Audio();
    a.preload = 'metadata';
    const done = v => { URL.revokeObjectURL(url); resolve(v); };
    const t = setTimeout(() => done(0), 9000);
    a.onloadedmetadata = () => {
      clearTimeout(t);
      const d = isFinite(a.duration) ? a.duration : 0;
      done(d);
    };
    a.onerror = () => { clearTimeout(t); done(0); };
    a.src = url;
  });
}
