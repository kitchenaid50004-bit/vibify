/* util.js — helpers, icons, cover hydration */

export const $ = s => document.querySelector(s);
export const $$ = s => [...document.querySelectorAll(s)];

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const fmt = s => {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60), sec = Math.floor(s % 60);
  return m + ':' + String(sec).padStart(2, '0');
};

export const fmtLong = s => {
  if (!isFinite(s) || s <= 0) return '0 min';
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} hr ${m} min` : `${m} min`;
};

export const hashId = str => {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
};

export function debounce(fn, ms = 150) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function toast(msg, ms = 2400) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('on'), ms);
}

/* ---------- icons ---------- */
const p = d => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
export const IC = {
  note: p('M9 18.5a2.5 2.5 0 1 1-2-2.45V5.2l10-2v10.8a2.5 2.5 0 1 1-2-2.45V6l-6 1.2v11.3Z'),
  play: p('M7 4.5 19 12 7 19.5v-15Z'),
  pause: p('M7 4.5h3.6v15H7v-15Zm6.4 0H17v15h-3.6v-15Z'),
  more: p('M6 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z'),
  heart: p('M12 20.7 3.9 12.6a5 5 0 0 1 7.1-7.1l1 1 1-1a5 5 0 0 1 7.1 7.1L12 20.7Z'),
  plus: p('M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z'),
  shuffle: p('M17 3.5 21.5 8 17 12.5v-3h-1.6c-1.3 0-2 .4-2.9 1.6l-3 4.2c-1.2 1.7-2.6 2.2-4.5 2.2H3v-2h2c1.1 0 1.7-.3 2.4-1.3l3-4.2C11.7 8.3 13 7.5 15.4 7.5H17v-4Zm0 8.5 4.5 4.5L17 21v-3.5h-1.6c-2.4 0-3.7-.8-5-2.6l-.7-1 1.2-1.7.8 1.1c.9 1.2 1.6 1.6 2.9 1.6H17V12ZM3 6.5h2c1.9 0 3.3.5 4.5 2.2l.6.8-1.2 1.7-.8-1.1C7.4 8.9 6.7 8.5 5 8.5H3v-2Z'),
  trash: p('M9 3h6l1 2h4v2H4V5h4l1-2Zm-3 6h12l-.9 11.1a1 1 0 0 1-1 .9H7.9a1 1 0 0 1-1-.9L6 9Zm3.5 2v7h1.6v-7H9.5Zm3.4 0v7h1.6v-7h-1.6Z'),
  queue: p('M3 5h13v2H3V5Zm0 5h13v2H3v-2Zm0 5h8v2H3v-2Zm15-7.5v9.2a2.5 2.5 0 1 1-2-2.45V6.2l5-1.2v9.7a2.5 2.5 0 1 1-2-2.45V7.1l-1 .2Z'),
  playlist: p('M3 5h13v2H3V5Zm0 5h13v2H3v-2Zm0 5h8v2H3v-2Zm13-2.5v7.5a2 2 0 1 1-2-2V9.5h6V13h-4Z'),
  disc: p('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 5.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7Z'),
  person: p('M12 3a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Zm0 11c4.4 0 8 2.2 8 5v2H4v-2c0-2.8 3.6-5 8-5Z'),
  clock: p('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm1 4v5.4l4 2.3-1 1.7-5-2.9V7h2Z'),
  edit: p('m15.5 3.5 5 5L8 21H3v-5L15.5 3.5Zm0 2.8L5 16.8V19h2.2L17.7 8.3l-2.2-2Z'),
  chevR: p('M9.3 5.3 16 12l-6.7 6.7-1.4-1.4L13.2 12 7.9 6.7l1.4-1.4Z'),
  up: p('M12 5.3 19 12.3l-1.4 1.4L13 9.1V20h-2V9.1l-4.6 4.6L5 12.3l7-7Z'),
  down: p('M11 4h2v10.9l4.6-4.6L19 11.7 12 18.7l-7-7 1.4-1.4L11 14.9V4Z'),
  check: p('M9.5 17.6 4 12.1l1.4-1.4 4.1 4.1L18.6 5.7 20 7.1 9.5 17.6Z'),
  mic: p('M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3Zm-5 8h2a3 3 0 0 0 6 0h2a5 5 0 0 1-4 4.9V19h3v2H8v-2h3v-3.1A5 5 0 0 1 7 11Z'),
  info: p('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm1 4v2h-2V7h2Zm0 4v6h-2v-6h2Z'),
  search: p('M10.5 3a7.5 7.5 0 0 1 5.9 12.1l4.3 4.3-1.4 1.4-4.3-4.3A7.5 7.5 0 1 1 10.5 3Zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11Z'),
  upload: p('M11 15.5V7.8L8.4 10.4 7 9l5-5 5 5-1.4 1.4L13 7.8v7.7h-2ZM5 18h14v2H5v-2Z'),
  wifi: p('M12 19.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3ZM6.3 12.9l-1.4-1.4a10 10 0 0 1 14.2 0l-1.4 1.4a8 8 0 0 0-11.4 0Zm3 3-1.4-1.4a5.8 5.8 0 0 1 8.2 0l-1.4 1.4a3.8 3.8 0 0 0-5.4 0Z'),
  spk: p('M4 9h4l5-4v14l-5-4H4V9Zm12.5-.5a5 5 0 0 1 0 7l-1.4-1.4a3 3 0 0 0 0-4.2l1.4-1.4Zm2.8-2.8a9 9 0 0 1 0 12.6l-1.4-1.4a7 7 0 0 0 0-9.8l1.4-1.4Z'),
  back: p('M14.7 5.3 8 12l6.7 6.7 1.4-1.4L10.8 12l5.3-5.3-1.4-1.4Z'),
  gear: p('M12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7Zm7.4-2.6c.04-.3.06-.6.06-.9s-.02-.6-.06-.9l2-1.55a.5.5 0 0 0 .12-.64l-1.9-3.3a.5.5 0 0 0-.6-.22l-2.36.95a7.3 7.3 0 0 0-1.56-.9l-.36-2.5a.5.5 0 0 0-.5-.42h-3.8a.5.5 0 0 0-.5.42l-.36 2.5c-.56.24-1.08.54-1.56.9L6.7 5.4a.5.5 0 0 0-.6.22l-1.9 3.3a.5.5 0 0 0 .12.64l2 1.55c-.04.3-.06.6-.06.9s.02.6.06.9l-2 1.55a.5.5 0 0 0-.12.64l1.9 3.3c.13.22.4.3.6.22l2.36-.95c.48.36 1 .66 1.56.9l.36 2.5c.04.24.25.42.5.42h3.8c.25 0 .46-.18.5-.42l.36-2.5c.56-.24 1.08-.54 1.56-.9l2.36.95c.2.08.47 0 .6-.22l1.9-3.3a.5.5 0 0 0-.12-.64l-2-1.55Z'),
  lock: p('M12 2.5a4.5 4.5 0 0 0-4.5 4.5v2.5H6v12h12v-12h-1.5V7A4.5 4.5 0 0 0 12 2.5Zm0 2A2.5 2.5 0 0 1 14.5 7v2.5h-5V7A2.5 2.5 0 0 1 12 4.5Zm0 8a1.75 1.75 0 0 1 1 3.2v2.3h-2v-2.3a1.75 1.75 0 0 1 1-3.2Z'),
  mod: p('M8 5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V5ZM12 5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V5ZM16 5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V5Z'),
  share: p('M3 11.5 21 3l-8.2 18-2.3-7.2L3 11.5Zm4.4-.3 4.6 1.8 1.5 4.7 4.9-10.8-11 4.3Z'),
  spark: p('M12 3.2 14 9l6 1.8-6 1.8-2 5.8-2-5.8L4 10.8 10 9l2-5.8Z'),
  grip: p('M9 5.2h2.2v2.2H9V5.2Zm3.8 0H15v2.2h-2.2V5.2ZM9 10.9h2.2v2.2H9v-2.2Zm3.8 0H15v2.2h-2.2v-2.2ZM9 16.6h2.2v2.2H9v-2.2Zm3.8 0H15v2.2h-2.2v-2.2Z'),
  palette: p('M12 3a9 9 0 0 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.4-.7-.4-1.1 0-.9.8-1.7 1.7-1.7H17a4 4 0 0 0 4-4c0-4.5-4-8.3-9-8.3ZM7.4 13.2a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm2.9-4.4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm5.1 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm2.7 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z'),
  eye: p('M12 5c5 0 9 4.4 10 7-1 2.6-5 7-10 7s-9-4.4-10-7c1-2.6 5-7 10-7Zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm0-2a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z'),
  eyeOff: p('M2 4.3 3.3 3l17.7 17.7-1.3 1.3-3.1-3.1A10.9 10.9 0 0 1 12 20c-5 0-9-4.4-10-7a13 13 0 0 1 4.2-5.2L2 4.3ZM12 4c5 0 9 4.4 10 7a13.4 13.4 0 0 1-3 4.2l-3.2-3.2a4 4 0 0 0-5.3-5.3L7.9 4.5C9.2 4.2 10.5 4 12 4Zm1 10a2 2 0 1 0-2.8-2.8L13 14Z'),
  reset: p('M17.65 6.35A8 8 0 1 0 19.6 14h-2.1a6 6 0 1 1-1.2-5.3L13 12h7V5l-2.35 1.35Z'),
};

/* ---------- cover boxes ---------- */
let coverLoader = async () => null;
export function setCoverLoader(fn) { coverLoader = fn; }

export function coverBox(cls, id, extra = '') {
  return `<div class="coverbox ${cls}" ${extra}><img data-cover="${esc(id || '')}" alt="" loading="lazy">${IC.note}</div>`;
}

const io = (typeof window !== 'undefined' && 'IntersectionObserver' in window)
  ? new IntersectionObserver(entries => {
      for (const e of entries) {
        if (e.isIntersecting) { io.unobserve(e.target); fillCover(e.target); }
      }
    }, { rootMargin: '300px' })
  : null;

async function fillCover(img) {
  const id = img.dataset.cover;
  const box = img.parentElement;
  if (!id) return;
  try {
    const url = await coverLoader(id);
    if (url) {
      img.onload = () => box.classList.add('has');
      img.onerror = () => box.classList.add('has');
      img.src = url;
    }
  } catch { /* ignore */ }
}

export function hydrateCovers(root = document) {
  const imgs = root.querySelectorAll('img[data-cover]');
  imgs.forEach(img => {
    if (img.dataset.hyd) return;
    img.dataset.hyd = '1';
    if (io) io.observe(img); else fillCover(img);
  });
}
