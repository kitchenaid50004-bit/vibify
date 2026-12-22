# Vibify — Offline Music

A Spotify-Premium-style, fully offline music PWA with an Audiomack-inspired dark theme.
Your files, your device — no accounts, no ads, no skip limits.

**Live app:** https://kitchenaid50004-bit.github.io/vibify/

## Features
- Import your own MP3 / FLAC / M4A files (stored on-device in IndexedDB)
- Playlists, queue, shuffle, favorites, smart mixes and listening stats
- Synced lyrics (`.lrc`, embedded tags, LRCLIB lookup, manual paste)
- 10-band EQ, preamp, speed, crossfade, loudness normalization
- Library-wide search, sleep timer, karaoke view, visualizer
- Full **Customizer**: accent + custom color, canvas theme, corner shape, density,
  glow, motion, Home block order, tab dock order/visibility and launch tab

## Install on Android (Brave)
1. Open the live link above in Brave.
2. Wait a few seconds for the first load.
3. Menu ⋮ → **Add to Home screen** / **Install app**.
4. Open Vibify from your home screen — it runs fullscreen and offline.

## Tech
Vanilla JS ES modules, no build step, no dependencies. Service worker cache (`sw.js`)
for the app shell; IndexedDB for music files, playlists, lyrics and settings.
