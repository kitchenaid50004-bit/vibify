/* player.js — dual-deck Web Audio engine: crossfade, 10-band EQ, normalization, analyser */

export const EQ_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_PRESETS = {
  Flat:        [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost':[6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  'Bass Cut':  [-6, -5, -3, -1, 0, 0, 0, 0, 0, 0],
  Vocal:       [-2, -1, 0, 2, 4, 4, 3, 1, 0, 0],
  Treble:      [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  Rock:        [5, 4, 2, -1, -2, 0, 2, 4, 5, 5],
  Pop:         [-1, 1, 3, 4, 2, 0, -1, 1, 2, 3],
  Jazz:        [3, 2, 1, 2, -1, -1, 0, 1, 2, 3],
  Classical:   [4, 3, 2, 0, -1, -1, 0, 2, 3, 4],
  Electronic:  [5, 4, 1, 0, -2, 1, 0, 2, 4, 5],
  'Night Mode':[-3, -2, -1, 0, 1, 2, 2, 1, -1, -2],
  Loudness:    [7, 5, 2, 0, -1, 0, 1, 3, 5, 7],
};

export class Engine {
  constructor() {
    this.ctx = null;
    this.noWebAudio = false;
    this.decks = [];
    this.active = 0;
    this.master = null;
    this.preamp = null;
    this.eq = [];
    this.analyser = null;
    this.volume = 1;
    this.normGain = 1;
    this.handlers = {};
    this.fadeTimer = null;
    this._eq = null;
    this._preamp = 0;
    this._buildDecks();
  }

  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
  emit(ev, ...a) { const hs = this.handlers[ev]; if (hs) for (const f of hs) { try { f(...a); } catch (e) { console.error(e); } } }

  _buildDecks() {
    for (let i = 0; i < 2; i++) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.playsInline = true;
      audio.setAttribute('playsinline', '');
      const d = { audio, src: null, gain: null, fade: 1, url: null };
      audio.addEventListener('ended', () => this.emit('ended', i));
      audio.addEventListener('play', () => this.emit('play', i));
      audio.addEventListener('pause', () => this.emit('pause', i));
      audio.addEventListener('error', () => this.emit('error', i, audio.error));
      audio.addEventListener('timeupdate', () => this.emit('time', i));
      audio.addEventListener('loadedmetadata', () => this.emit('loaded', i));
      audio.addEventListener('durationchange', () => this.emit('loaded', i));
      this.decks.push(d);
    }
  }

  init() {
    if (this.ctx || this.noWebAudio) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('no AudioContext');
      const ctx = new AC({ latencyHint: 'playback' });
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      this.preamp = ctx.createGain();
      this.preamp.gain.value = 1;
      this.eq = EQ_FREQS.map(f => {
        const b = ctx.createBiquadFilter();
        b.type = 'peaking'; b.frequency.value = f; b.Q.value = 1.1; b.gain.value = 0;
        return b;
      });
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -3; comp.knee.value = 6; comp.ratio.value = 8;
      comp.attack.value = 0.003; comp.release.value = 0.25;
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;
      let node = this.preamp;
      for (const b of this.eq) { node.connect(b); node = b; }
      node.connect(comp);
      comp.connect(this.master);
      this.master.connect(this.analyser);
      this.analyser.connect(ctx.destination);
      for (const d of this.decks) {
        d.src = ctx.createMediaElementSource(d.audio);
        d.gain = ctx.createGain();
        d.gain.gain.value = 1;
        d.src.connect(d.gain);
        d.gain.connect(this.preamp);
      }
      if (this._eq) this.eq.forEach((b, i) => { b.gain.value = this._eq[i] ?? 0; });
      this.preamp.gain.value = Math.pow(10, (this._preamp || 0) / 20);
      this.master.gain.value = this.volume;
      for (const d of this.decks) this._applyGain(d);
    } catch (e) {
      console.warn('WebAudio unavailable, falling back', e);
      this.noWebAudio = true;
      this.ctx = null;
    }
  }

  async resume() {
    this.init();
    if (this.ctx && this.ctx.state !== 'running') {
      try { await this.ctx.resume(); } catch { /* ignore */ }
    }
  }

  deck(i = this.active) { return this.decks[i]; }

  /* --- source management --- */
  setSource(blob, deckIdx = this.active) {
    const d = this.decks[deckIdx];
    if (d.url) URL.revokeObjectURL(d.url);
    d.url = URL.createObjectURL(blob);
    d.audio.src = d.url;
    d.audio.load();
    return d;
  }

  async play(deckIdx = this.active) {
    await this.resume();
    const d = this.decks[deckIdx];
    try { await d.audio.play(); } catch (e) {
      if (e.name !== 'AbortError') this.emit('playerror', deckIdx, e);
    }
  }

  pause(deckIdx = this.active) {
    const d = this.decks[deckIdx];
    if (!d.audio.paused) d.audio.pause();
  }

  pauseAll() { for (const d of this.decks) if (!d.audio.paused) d.audio.pause(); }

  seek(t, deckIdx = this.active) {
    const a = this.decks[deckIdx].audio;
    try { a.currentTime = Math.max(0, t); } catch { /* ignore */ }
  }

  /* --- volume / gain --- */
  _applyGain(d) {
    const g = Math.max(0, d.fade) * this.normGain;
    if (d.gain) { d.gain.gain.value = g; d.audio.volume = 1; }
    else d.audio.volume = Math.min(1, this.volume * g);
  }
  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master) this.master.gain.value = this.volume;
    else for (const d of this.decks) this._applyGain(d);
  }
  setNorm(g) {
    this.normGain = Math.max(0.25, Math.min(2.5, g || 1));
    for (const d of this.decks) this._applyGain(d);
  }
  setDeckFade(i, f) {
    const d = this.decks[i];
    d.fade = Math.max(0, Math.min(1, f));
    this._applyGain(d);
  }

  /* --- crossfade between decks --- */
  fade(fromIdx, fromTo, toIdx, toTo, ms) {
    const d1 = this.decks[fromIdx], d2 = this.decks[toIdx];
    // Preferred path: schedule on the audio thread so it keeps working
    // with the screen off (rAF is frozen in the background).
    if (this.ctx && d1.gain && d2.gain && d1.gain.gain.linearRampToValueAtTime) {
      const now = this.ctx.currentTime;
      const dur = Math.max(0.02, ms / 1000);
      for (const [d, to] of [[d1, fromTo], [d2, toTo]]) {
        const g = d.gain.gain;
        const cur = d.fade;
        d.fade = to;
        try {
          g.cancelScheduledValues(now);
          g.setValueAtTime(cur * this.normGain, now);
          g.linearRampToValueAtTime(to * this.normGain, now + dur);
        } catch { g.value = to * this.normGain; }
      }
      return new Promise(resolve => setTimeout(resolve, ms));
    }
    return new Promise(resolve => {
      const t0 = performance.now();
      const f0 = d1.fade, t0v = d2.fade;
      const step = now => {
        const k = Math.min(1, (now - t0) / Math.max(1, ms));
        const e = k * k * (3 - 2 * k); // smoothstep
        this.setDeckFade(fromIdx, f0 + (fromTo - f0) * e);
        this.setDeckFade(toIdx, t0v + (toTo - t0v) * e);
        if (k < 1) requestAnimationFrame(step); else resolve();
      };
      requestAnimationFrame(step);
    });
  }

  setSpeed(r) {
    for (const d of this.decks) {
      try { d.audio.playbackRate = r; d.audio.preservesPitch = true; d.audio.mozPreservesPitch = true; d.audio.webkitPreservesPitch = true; } catch { /* ignore */ }
    }
  }

  setEq(gains) {
    this._eq = gains.slice();
    if (!this.ctx) return;
    gains.forEach((g, i) => { if (this.eq[i]) this.eq[i].gain.value = g; });
  }
  setPreamp(db) {
    this._preamp = db || 0;
    if (this.preamp) this.preamp.gain.value = Math.pow(10, (db || 0) / 20);
  }

  getSpectrum(out) {
    if (!this.analyser) return false;
    this.analyser.getByteFrequencyData(out);
    return true;
  }
}
