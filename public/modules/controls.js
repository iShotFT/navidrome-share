// Play / prev / next / progress / volume / keyboard / queue.

import { refs, data, root, on, emit, fmt } from './state.js';
import { audioState } from './engine.js';

const tracks = data.tracks || [];
let currentIndex = 0;

// ---- transport ----
const togglePlay = () => audioState.player?.togglePlay();
refs.playBtn?.addEventListener('click', togglePlay);
refs.prevBtn?.addEventListener('click', () => selectTrack((currentIndex - 1 + tracks.length) % tracks.length, true));
refs.nextBtn?.addEventListener('click', () => selectTrack((currentIndex + 1) % tracks.length, true));

on('loadedmetadata', () => { refs.tEnd.textContent = fmt(refs.audio.duration); });

// Apply the same playback-time-driven updates to BOTH the live progress bar
// AND any physics-cloned copies of it. Without this, the .bar clone sits as a
// frozen snapshot during physics mode.
function eachBar(fn) {
  fn(refs.progress, refs.progressFill, refs.progressBuf, refs.progressThumb, refs.tNow, refs.tEnd);
  document.querySelectorAll('[data-physics-clone].bar').forEach(bar => {
    fn(
      bar.querySelector('.track-progress'),
      bar.querySelector('.track-progress-fill'),
      bar.querySelector('.track-progress-buffer'),
      bar.querySelector('.track-progress-thumb'),
      bar.querySelector('.t-now'),
      bar.querySelector('.t-end'),
    );
  });
}

on('timeupdate', () => {
  if (scrubbing) return;
  const d = refs.audio.duration || 1;
  const pct = Math.min(100, Math.max(0, (refs.audio.currentTime / d) * 100));
  const nowStr = fmt(refs.audio.currentTime);
  eachBar((_p, fill, _buf, thumb, tNow) => {
    if (fill)  fill.style.width  = pct + '%';
    if (thumb) thumb.style.left  = pct + '%';
    if (tNow)  tNow.textContent  = nowStr;
  });
});
on('progress', () => {
  if (!refs.audio.buffered.length) return;
  const end = refs.audio.buffered.end(refs.audio.buffered.length - 1);
  const bufPct = ((end / (refs.audio.duration || 1)) * 100) + '%';
  eachBar((_p, _f, buf) => { if (buf) buf.style.width = bufPct; });
});
on('loadedmetadata', () => {
  const endStr = fmt(refs.audio.duration);
  eachBar((_p, _f, _b, _t, _n, tEnd) => { if (tEnd) tEnd.textContent = endStr; });
});
on('ended', () => {
  if (currentIndex < tracks.length - 1) selectTrack(currentIndex + 1, true);
});

// ---- progress scrub ----
let scrubbing = false;
function seekFromEvent(e) {
  const rect = refs.progress.getBoundingClientRect();
  const x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
  const pct = Math.max(0, Math.min(1, x / rect.width));
  if (refs.audio.duration) refs.audio.currentTime = pct * refs.audio.duration;
  refs.progressFill.style.width  = (pct * 100) + '%';
  refs.progressThumb.style.left  = (pct * 100) + '%';
  refs.tNow.textContent = fmt(pct * (refs.audio.duration || 0));
}
refs.progress?.addEventListener('pointerdown', (e) => {
  scrubbing = true;
  refs.body.classList.add('is-scrubbing');
  refs.progress.setPointerCapture(e.pointerId);
  seekFromEvent(e);
});
refs.progress?.addEventListener('pointermove', (e) => { if (scrubbing) seekFromEvent(e); });
refs.progress?.addEventListener('pointerup',   (e) => {
  if (!scrubbing) return;
  scrubbing = false;
  refs.body.classList.remove('is-scrubbing');
  try { refs.progress.releasePointerCapture(e.pointerId); } catch (_) {}
});

// ---- volume ----
const VOL_SVG_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10v4h4l5 4V6L7 10H3zm16.5 2-2 2-2-2-1.5 1.5 2 2-2 2 1.5 1.5 2-2 2 2 1.5-1.5-2-2 2-2-1.5-1.5z"/></svg>';
const VOL_SVG_ON  = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10v4h4l5 4V6L7 10H3zm13.5 2a4.5 4.5 0 0 0-2.5-4.03v8.06A4.5 4.5 0 0 0 16.5 12zM14 4.5v2.06a7 7 0 0 1 0 10.88v2.06a9 9 0 0 0 0-15z"/></svg>';

function setVol(pct) {
  pct = Math.max(0, Math.min(100, pct));
  refs.audio.volume = pct / 100;
  refs.audio.muted = pct === 0;
  refs.volRange.value = String(pct);
  refs.volRange.style.setProperty('--vol', pct + '%');
  refs.volIcon.innerHTML = refs.audio.muted ? VOL_SVG_OFF : VOL_SVG_ON;
}
setVol(100);
let lastVol = 100;
refs.volBtn?.addEventListener('click', () => {
  if (refs.audio.muted || refs.audio.volume === 0) setVol(lastVol || 100);
  else { lastVol = refs.audio.volume * 100; setVol(0); }
});
refs.volRange?.addEventListener('input', (e) => {
  const v = Number(e.target.value);
  if (v > 0) lastVol = v;
  setVol(v);
});

// ---- queue ----
export function selectTrack(i, autoplay) {
  if (i < 0 || i >= tracks.length) return;
  currentIndex = i;
  const t = tracks[i];

  // Bypass Plyr's source setter — it has subtle state-management quirks that
  // broke the AnalyserNode connection on track switch. Updating the audio
  // element's src directly keeps the MediaElementSourceNode binding intact
  // (it's bound to the HTMLMediaElement instance, not the URL). Plyr still
  // gets its events via the underlying media events, so our `on('timeupdate')`
  // / `on('loadedmetadata')` etc. handlers continue to fire.
  refs.audio.src = t.streamUrl;
  refs.audio.load();

  refs.title.textContent  = t.title;
  refs.artist.textContent = t.artist;
  if (refs.album) {
    refs.album.hidden = !t.album;
    refs.album.textContent = t.album || '';
  }
  refs.cover.src = t.coverUrl;
  if (refs.coverMobile) refs.coverMobile.src = t.coverUrl;
  refs.backdrop.style.backgroundImage = `url('${t.bgUrl}')`;
  document.title = `${t.title} — ${t.artist}`;
  refs.tNow.textContent = '0:00';
  refs.tEnd.textContent = fmt(t.duration);
  refs.progressFill.style.width = '0%';
  refs.progressBuf .style.width = '0%';
  refs.progressThumb.style.left = '0%';

  if (refs.downloadBtn) {
    refs.downloadBtn.href = t.downloadUrl;
    refs.downloadBtn.setAttribute('download', t.downloadName);
  }

  if (refs.list) {
    refs.list.querySelectorAll('.track').forEach((el, idx) => el.classList.toggle('is-active', idx === i));
  }

  // Update the favicons in place — they're <link rel="icon"> nodes that point
  // at the same /img/<jwt> proxy URL family the page uses for covers. Browsers
  // refetch the new href; the proxy aggressively caches so each unique JWT is
  // hit at most once.
  updateFavicon('favicon-32',   t.id, 64);
  updateFavicon('favicon-192',  t.id, 192);
  updateFavicon('favicon-apple', t.id, 180);

  if (autoplay) {
    // Wait for the new source to be decodable before issuing play(); this
    // preserves the user-gesture context needed by autoplay policy.
    const tryPlay = () => refs.audio.play().catch(() => {});
    refs.audio.addEventListener('canplay', tryPlay, { once: true });
  }
  emit('track-change', { index: i, track: t });
}

refs.list?.addEventListener('click', (e) => {
  const li = e.target.closest('.track');
  if (!li) return;
  selectTrack(Number(li.dataset.index), true);
});

// ---- keyboard ----
document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName || '';
  if (['INPUT', 'TEXTAREA'].includes(tag)) return;
  if (e.code === 'Space')      { e.preventDefault(); togglePlay(); }
  if (e.code === 'ArrowRight') refs.audio.currentTime = Math.min((refs.audio.duration || 0), refs.audio.currentTime + 5);
  if (e.code === 'ArrowLeft')  refs.audio.currentTime = Math.max(0, refs.audio.currentTime - 5);
  if (e.code === 'KeyM')       refs.volBtn?.click();
  if (e.code === 'KeyB')       emit('manual-drop');                 // dev cheat: 'B' to fake a drop
  if (e.code === 'ArrowDown' && tracks.length > 1) selectTrack((currentIndex + 1) % tracks.length, true);
  if (e.code === 'ArrowUp'   && tracks.length > 1) selectTrack((currentIndex - 1 + tracks.length) % tracks.length, true);
});

// initial duration before metadata loads
if (tracks[0]) refs.tEnd.textContent = fmt(tracks[0].duration);

// ---- favicon helper ----
function updateFavicon(elId, jwt, size) {
  const link = document.getElementById(elId);
  if (!link) return;
  link.href = `${window.location.origin}/img/${jwt}?size=${size}&square=true`;
}

// ---- drop markers on the progress bar ----
// Three sources of markers:
//   - 'drop-marker'   → offline analysis precomputed a drop AT time t (render
//                        the marker immediately, even before playback reaches t)
//   - 'drop'          → online detector or playback reached an offline drop;
//                        marker fires at audio.currentTime
//   - 'manual-drop'   → user (B key or burst button); lighter color
on('drop-marker', (e) => addDropMarker(e.detail.t, /* auto */ true, /* offline */ true));
on('drop',        (e) => {
  // If event has e.detail.t we trust it (precomputed); else use currentTime.
  const t = e.detail?.t ?? refs.audio.currentTime;
  // Avoid double-marker when an offline drop fires (its marker was already
  // drawn from drop-marker on page load).
  if (e.detail?.source !== 'offline') addDropMarker(t, true, false);
});
on('manual-drop', () => addDropMarker(refs.audio.currentTime, false, false));
refs.burstBtn?.addEventListener('click', () => addDropMarker(refs.audio.currentTime, false, false));

let markerLayer = null;
function ensureMarkerLayer() {
  if (markerLayer) return markerLayer;
  if (!refs.progress) return null;
  markerLayer = document.createElement('div');
  markerLayer.className = 'drop-markers';
  refs.progress.appendChild(markerLayer);
  return markerLayer;
}

function addDropMarker(timeSec, auto, offline) {
  const layer = ensureMarkerLayer();
  if (!layer) return;
  // Duration may not be loaded yet for offline markers — fall back to track 0's
  // duration from the share JSON so we can still position the tick.
  let d = refs.audio.duration;
  if (!Number.isFinite(d) || d <= 0) {
    d = tracks[0]?.duration || 0;
    if (d <= 0) return;
  }
  const pct = Math.max(0, Math.min(100, (timeSec / d) * 100));
  // Don't double-paint markers on the same spot.
  const key = `${Math.round(pct * 10)}`;
  if (layer.querySelector(`[data-pct="${key}"]`)) return;
  const tick = document.createElement('div');
  tick.className = 'drop-marker';
  if (!auto) tick.classList.add('is-manual');
  if (offline) tick.classList.add('is-offline');
  tick.dataset.pct = key;
  tick.title =
    (offline ? 'Offline-detected ' : auto ? 'Live-detected ' : 'Manual ') +
    `drop @ ${fmt(timeSec)}`;
  tick.style.left = pct + '%';
  layer.appendChild(tick);
}

function clearDropMarkers() {
  if (markerLayer) markerLayer.innerHTML = '';
}
on('track-change', clearDropMarkers);
// also clear when bypass-Plyr src swap fires (selectTrack already emits track-change)
