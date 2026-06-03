// Page shake — driven by music beats (and physics floor impacts in physics.js).
//
// Two distinct shake "styles" use the same .shake-wrap element:
//   .is-beating  — fired from here on every detected beat (subtle vertical kick)
//   .is-shaking  — fired from physics.js on every floor-collision (bigger sway)
//
// Each animation forces a restart via the reflow trick so rapid consecutive
// beats keep firing rather than no-op'ing on the still-active class.

import { on, refs } from './state.js';

// Page-shake on every beat is a fun-mode-only effect. In default mode the
// controls stay calm — only the cover and title carry the continuous --bass /
// --energy amplitudes.
const isFunMode = document.body.dataset.fun === '1';
const shakeWrap = isFunMode ? document.querySelector('.shake-wrap') : null;
if (!isFunMode) {
  // Module imported but no-op; keep the bus subscriptions absent.
} else if (!shakeWrap) {
  console.warn('[shake] .shake-wrap not found');
}

// Minimum time-domain RMS a 'beat' must carry before we shake the page.
// Threshold for RMS playback is ~0.12 (verses ~0.15, choruses ~0.25, peak ~0.4).
// Filters out hi-hat / snare ticks so we only thump on kicks-and-up.
const BEAT_MIN_ENERGY = 0.12;

function restart(cls) {
  if (!shakeWrap) return;
  shakeWrap.classList.remove(cls);
  // Force layout to flush the class removal before re-adding, so the keyframe
  // restarts cleanly. `void offsetWidth` is the canonical reflow trick.
  void shakeWrap.offsetWidth;
  shakeWrap.classList.add(cls);
  // Auto-clear so the class isn't stuck on (some browsers leave residual state).
  setTimeout(() => shakeWrap.classList.remove(cls), 260);
}

if (isFunMode) {
  on('beat', (e) => {
    if (!refs.body.classList.contains('is-playing')) return;
    const energy = e.detail?.energy ?? 0;
    if (energy < BEAT_MIN_ENERGY) return;
    restart('is-beating');
  });
}
