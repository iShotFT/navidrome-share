// Drop visual effects that fire regardless of fun mode.
// Right now: pop the blurred backdrop briefly at every detected drop.
// CSS (layers.css) reads --drop-flash and boosts opacity/brightness on the
// .backdrop layer for ~600ms.

import { on } from './state.js';

const root = document.documentElement.style;
let resetTimer = 0;

function popBackdrop() {
  root.setProperty('--drop-flash', '1');
  clearTimeout(resetTimer);
  resetTimer = setTimeout(() => root.setProperty('--drop-flash', '0'), 750);
}

// 'drop' fires at the moment playback reaches the drop time (offline or online).
// 'manual-drop' fires when the user hits the burst button or B key.
// We do NOT fire on 'drop-marker' (that's emitted on page load when offline
// markers are pre-rendered — would pop the backdrop way too early).
on('drop',        popBackdrop);
on('manual-drop', popBackdrop);
