// Entry point. Each module self-wires; we just need to construct them
// in the right order so cross-module event listeners are in place before
// the engine starts firing 'frame' / 'play' events.
import './modules/state.js';
import { initPlayer } from './modules/engine.js';
import './modules/analysis.js';     // band-energy + beat + drop detection
import './modules/viz.js';          // radial canvas visualizer
import { watchCover } from './modules/palette.js';
import './modules/controls.js';     // play / prev / next / volume / progress / kbd / queue
import './modules/shake.js';        // page shake on every beat
import './modules/drop-fx.js';      // backdrop pop on drop (all modes)

initPlayer();
watchCover();

// Offline analysis runs in BOTH modes — the drop markers on the scrubber are
// fun information even with fun mode off. (Physics rain still gates itself
// internally, so an offline drop fires the markers + thumps but does NOT tear
// the DOM apart unless fun mode is active.)
import('./modules/analysis-offline.js');

// Physics tear-off is fun-mode only.
if (document.body.dataset.fun === '1') {
  import('./modules/physics.js');
}
