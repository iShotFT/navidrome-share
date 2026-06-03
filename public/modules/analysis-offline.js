// Orchestrates offline song analysis: fetch → decode → worker → cache → emit.
//
//  Cache hit path     →  resolve immediately, emit 'offline-drops' for each
//                        cached drop
//  Cache miss path    →  fetch /audio/<jwt> as ArrayBuffer
//                        decode via AudioContext.decodeAudioData (main thread)
//                        post Float32Array channel data to a Web Worker
//                        worker computes drops + sends them back
//                        cache the result + emit
//
// The analyzing pill is driven by 'analyze-start' / 'analyze-progress' /
// 'analyze-end' events on the shared bus.

import { data, emit, on, refs } from './state.js';
import { audioState } from './engine.js';
import * as cache from './analysis-cache.js';

let worker = null;
let inflight = new Set();    // jwts currently being analyzed
let consumed = new Set();    // jwts whose drops are already on the scrubber

function getWorker() {
  if (worker) return worker;
  worker = new Worker('/static/workers/analysis-worker.js');
  worker.onmessage = (e) => {
    const msg = e.data;
    // Progress message — periodic during analysis.
    if (msg.progress !== undefined) {
      emit('analyze-progress', { jwt: msg.jwt, progress: msg.progress });
      return;
    }
    // Completion message.
    const { jwt, ok, drops, error } = msg;
    inflight.delete(jwt);
    if (ok) {
      const record = { jwt, analyzedAt: Date.now(), ...msg };
      cache.put(record);
      console.info(`[analysis] ${jwt.slice(-12)} done → ${drops.length} drops`);
      applyDrops(jwt, drops, /*fromCache*/ false);
    } else {
      console.warn('[analysis] worker failed:', error);
    }
    emit('analyze-end', { jwt, ok, drops });
  };
  return worker;
}

function tracksByJwt() {
  const m = new Map();
  for (const t of data.tracks || []) m.set(t.id, t);
  return m;
}
const byJwt = tracksByJwt();

function applyDrops(jwt, drops, fromCache) {
  if (consumed.has(jwt)) return;
  consumed.add(jwt);
  for (const d of drops) {
    emit('offline-drop', { jwt, t: d.t, confidence: d.confidence, fromCache });
  }
  console.info(`[analysis] applied ${drops.length} drops for ${jwt.slice(-12)} (cache=${fromCache})`);
}

async function analyzeJwt(jwt) {
  if (inflight.has(jwt)) return;
  if (consumed.has(jwt)) return;
  inflight.add(jwt);

  // Cache lookup first.
  const cached = await cache.get(jwt);
  if (cached && Array.isArray(cached.drops)) {
    inflight.delete(jwt);
    applyDrops(jwt, cached.drops, true);
    emit('analyze-end', { jwt, ok: true, drops: cached.drops, fromCache: true });
    return;
  }

  // No cache → fetch + decode + analyze.
  emit('analyze-start', { jwt });
  try {
    const t = byJwt.get(jwt);
    if (!t) throw new Error('unknown jwt');
    const url = t.streamUrl;  // already same-origin via /audio/<jwt> proxy

    const resp = await fetch(url, { credentials: 'omit' });
    if (!resp.ok) throw new Error(`fetch ${resp.status}`);
    const ab = await resp.arrayBuffer();

    // Use the page's AudioContext if available; otherwise spawn a one-shot.
    const ctx = audioState.ctx || new (window.AudioContext || window.webkitAudioContext)();
    const audioBuffer = await ctx.decodeAudioData(ab.slice(0));   // .slice = transferable copy

    // Mono mix-down (sum channels / N) for the analyzer.
    const N = audioBuffer.length;
    const mono = new Float32Array(N);
    const channels = audioBuffer.numberOfChannels;
    for (let ch = 0; ch < channels; ch++) {
      const data = audioBuffer.getChannelData(ch);
      for (let i = 0; i < N; i++) mono[i] += data[i] / channels;
    }

    const w = getWorker();
    w.postMessage(
      { jwt, channelData: mono, sampleRate: audioBuffer.sampleRate, duration: audioBuffer.duration },
      [mono.buffer]       // transferable — main thread loses reference
    );
  } catch (err) {
    inflight.delete(jwt);
    console.warn('[analysis] failed for', jwt.slice(-12), err);
    emit('analyze-end', { jwt, ok: false });
  }
}

// ---- when does analysis run? ----
// Only in fun mode (it's a feature for the drop-physics show). Always for the
// currently-playing track + lazily for tracks the user might switch to.

if ((data.tracks || []).length > 0) {
  // Analyze the first track immediately.
  const t0 = data.tracks[0];
  analyzeJwt(t0.id);

  // On track switch, ensure that track is analyzed too.
  on('track-change', (e) => {
    const t = e.detail?.track;
    if (t?.id) analyzeJwt(t.id);
  });
}

// ---- bridge: convert 'offline-drop' events into the same 'drop' events the
// rest of the app already handles (markers, physics rain). We emit them
// AT the right playback time using a once-per-frame check. ----
const fireTracker = new Map();   // jwt -> Set of drop times already fired this playback

function whichJwtPlaying() {
  // Match audio src to a track's stream URL.
  const src = refs.audio.currentSrc || refs.audio.src;
  for (const t of data.tracks || []) {
    if (src.includes(t.id)) return t.id;
  }
  return null;
}

const pendingDrops = new Map();  // jwt -> [{ t, confidence }, ...]

on('offline-drop', (e) => {
  const { jwt, t, confidence } = e.detail;
  if (!pendingDrops.has(jwt)) pendingDrops.set(jwt, []);
  pendingDrops.get(jwt).push({ t, confidence });
  // Render the marker on the scrubber immediately (regardless of playback time).
  emit('drop-marker', { t, source: 'offline' });
});

// On every audio time-update, fire 'drop' events for any pre-computed drops
// whose time has been reached for the currently-playing track.
on('timeupdate', () => {
  const jwt = whichJwtPlaying();
  if (!jwt) return;
  const drops = pendingDrops.get(jwt);
  if (!drops || !drops.length) return;

  let fired = fireTracker.get(jwt);
  if (!fired) { fired = new Set(); fireTracker.set(jwt, fired); }

  const now = refs.audio.currentTime;
  for (const d of drops) {
    if (fired.has(d.t)) continue;
    // Fire if the playback head is within 250ms past the drop time, so a
    // slightly-too-early scrub doesn't permanently skip it.
    if (now >= d.t && now <= d.t + 0.25) {
      fired.add(d.t);
      emit('drop', { t: d.t, confidence: d.confidence, source: 'offline' });
    }
  }
});

// Clear "fired" state on track change so seeking back replays the show.
on('track-change', () => fireTracker.clear());

// ---- analyzing pill visibility + progress ----
// Deterministic: a Set of in-flight jwts. Pill is visible iff set is non-empty.
// No counter drift even if events arrive out of order.
const pill = document.getElementById('analyzing');
const pillText = pill?.querySelector('.analyzing-text');
const inflightUI = new Set();

function updatePill() {
  if (!pill) return;
  if (inflightUI.size > 0) pill.classList.add('is-visible');
  else {
    pill.classList.remove('is-visible');
    pill.style.removeProperty('--progress');
    if (pillText) pillText.textContent = 'analyzing…';
  }
}

on('analyze-start', (e) => {
  if (e.detail?.jwt) inflightUI.add(e.detail.jwt);
  updatePill();
});
on('analyze-end',   (e) => {
  if (e.detail?.jwt) inflightUI.delete(e.detail.jwt);
  updatePill();
});
on('analyze-progress', (e) => {
  if (!pill) return;
  const { progress } = e.detail;            // 0..1
  const pct = Math.round(progress * 100);
  pill.style.setProperty('--progress', pct + '%');
  if (pillText) pillText.textContent = `analyzing ${pct}%`;
});
