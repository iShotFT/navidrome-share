// Plyr engine + Web Audio AnalyserNode lifecycle.
// Exposes the global RAF heartbeat that every reactive module hooks into.
import { refs, on, emit } from './state.js';

const ANALYSER_FFT = 512;

export const audioState = {
  player: null,           // Plyr instance
  ctx: null,              // AudioContext
  analyser: null,
  freqData: null,
  prevFreqData: null,
  started: false,
  raf: 0,
};

export function initPlayer() {
  audioState.player = new Plyr(refs.audio, {
    controls: [],
    iconUrl: '/static/vendor/plyr.svg',
    loadSprite: false,
    storage: { enabled: false },
    keyboard: { focused: false, global: false },
  });

  // Emit bus events; the rest of the app is event-driven from these.
  const p = audioState.player;
  p.on('play',           () => { refs.body.classList.add('is-playing');  startAudioContext(); emit('play'); });
  p.on('pause',          () => { refs.body.classList.remove('is-playing'); emit('pause'); });
  p.on('ended',          () => { refs.body.classList.remove('is-playing'); emit('ended'); });
  p.on('loadedmetadata', () => emit('loadedmetadata'));
  p.on('timeupdate',     () => emit('timeupdate'));
  p.on('progress',       () => emit('progress'));

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && audioState.raf) {
      cancelAnimationFrame(audioState.raf);
      audioState.raf = 0;
    } else if (audioState.started && !audioState.raf) {
      tick();
    }
  });

  return p;
}

function startAudioContext() {
  if (audioState.started) {
    if (audioState.ctx && audioState.ctx.state === 'suspended') audioState.ctx.resume();
    return;
  }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioState.ctx = new AC();
    const src = audioState.ctx.createMediaElementSource(refs.audio);
    audioState.analyser = audioState.ctx.createAnalyser();
    audioState.analyser.fftSize = ANALYSER_FFT;
    // smoothingTimeConstant — TC=0.78 was wrong for beat detection; it adds
    // ~200ms of decay (each frame keeps 78% of last → ~12 frames to reach 95%
    // of new signal). Lower TC ⇒ less lag ⇒ tighter beat-to-pixel sync.
    // 0.15 reaches 95% of new signal in ~2 frames (~32ms). The visualizer
    // becomes slightly more jumpy, but the beat module gates on minimum energy
    // anyway, so noise floor is unchanged.
    audioState.analyser.smoothingTimeConstant = 0.15;
    src.connect(audioState.analyser);
    audioState.analyser.connect(audioState.ctx.destination);
    audioState.freqData     = new Uint8Array(audioState.analyser.frequencyBinCount);
    audioState.prevFreqData = new Uint8Array(audioState.analyser.frequencyBinCount);
    audioState.started = true;
    emit('audio-start');
    tick();
  } catch (_) {
    // CORS / autoplay policy: page still functions, just no audio-reactive effects.
  }
}

function tick() {
  if (!audioState.analyser) return;
  audioState.analyser.getByteFrequencyData(audioState.freqData);
  emit('frame', audioState.freqData);
  // copy current → prev for next frame's spectral-flux calc
  audioState.prevFreqData.set(audioState.freqData);
  audioState.raf = requestAnimationFrame(tick);
}
