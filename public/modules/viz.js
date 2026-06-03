// Radial frequency visualizer around the album cover.
//
// Borrows audioMotion-analyzer's three signature techniques:
//   1. LOG-frequency mapping (octave bands) — musical, not linear-in-Hz.
//      Humans perceive sound in octaves; mapping N bars across log(freq) gives
//      bass + mid + treble equal visual weight. Linear waste 80% of bins on
//      frequencies music rarely uses.
//   2. PEAK HOLD per bar — recent max value floats above the live bar and
//      decays slowly (~0.5 dB per frame). Gives the eye something to latch
//      onto on bass kicks.
//   3. REFLEX — each bar extends both INWARD toward the cover center AND
//      OUTWARD from the cover edge. Doubles the visual real estate without
//      doubling the cost.
//
// Performance: 96 bars × ~3-5 freq bins each = ~400 reads/frame. Plus draws
// 96×2 lines + 96 peak ticks = ~290 draw calls. Fine on a 5-year-old phone.

import { refs, on } from './state.js';
import { audioState } from './engine.js';

const N_BARS = 96;
const MIN_HZ = 30;
const MAX_HZ = 16000;
const PEAK_FALL = 0.012;     // fraction of full scale per frame (~0.7s to floor)
const peaks = new Float32Array(N_BARS);

// Precomputed bin ranges per bar — recomputed if sampleRate/fftSize change.
let binRanges = null;
let lastFftSize = 0, lastSampleRate = 0;

function ensureBinRanges() {
  const an = audioState.analyser;
  if (!an) return false;
  if (an.fftSize === lastFftSize && audioState.ctx.sampleRate === lastSampleRate) return true;
  lastFftSize = an.fftSize;
  lastSampleRate = audioState.ctx.sampleRate;

  const binHz = lastSampleRate / lastFftSize;  // 93.75 @ 48k/512
  const out = new Array(N_BARS);
  const logRange = Math.log(MAX_HZ / MIN_HZ);
  for (let i = 0; i < N_BARS; i++) {
    const f0 = MIN_HZ * Math.exp(logRange * (i / N_BARS));
    const f1 = MIN_HZ * Math.exp(logRange * ((i + 1) / N_BARS));
    let b0 = Math.max(1, Math.floor(f0 / binHz));
    let b1 = Math.min(an.frequencyBinCount - 1, Math.ceil(f1 / binHz));
    if (b1 < b0) b1 = b0;
    out[i] = [b0, b1];
  }
  binRanges = out;
  return true;
}

const setupCanvas = (canvas) => {
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  const fit = () => {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    canvas.width  = Math.round(r.width  * dpr);
    canvas.height = Math.round(r.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  fit();
  return { canvas, ctx, fit };
};

const viz1 = setupCanvas(refs.vizCanvas);
const viz2 = setupCanvas(refs.vizCanvasM);

window.addEventListener('resize', () => { viz1?.fit(); viz2?.fit(); });
on('audio-start',  () => { viz1?.fit(); viz2?.fit(); });
on('track-change', () => { peaks.fill(0); });

const getCssVar = (name) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function drawRadial(v, freq) {
  if (!v) return;
  const c = v.canvas, ctx = v.ctx;
  if (!c.width || !c.height) return;
  const w = c.clientWidth, h = c.clientHeight;
  if (!w || !h) return;

  ctx.clearRect(0, 0, w, h);

  const cx = w / 2, cy = h / 2;
  const coverFrac = 100 / 136;
  // The cover sits at radius `coverR`. Outward bars extend from coverR → coverR+outMax.
  // Inward "reflex" bars extend from coverR → coverR - inMax (toward center).
  const coverR  = Math.min(w, h) * 0.5 * coverFrac;
  const outMax  = Math.min(w, h) * 0.5 * (1 - coverFrac) * 0.92;
  const inMax   = coverR * 0.16;          // ~16% of cover radius — subtle inward reflex

  const accent  = getCssVar('--accent')   || '#1ed760';
  const accent2 = getCssVar('--accent-2') || '#0a4e2a';

  ctx.lineCap   = 'round';
  const lineW   = Math.max(2, w * 0.0042);

  // Slow rotation so static frames still have motion.
  const baseRot = (refs.audio.currentTime * 0.05) % (Math.PI * 2);

  for (let i = 0; i < N_BARS; i++) {
    const [b0, b1] = binRanges[i];
    let sum = 0;
    for (let b = b0; b <= b1; b++) sum += freq[b];
    const avg = sum / ((b1 - b0 + 1) * 255);          // 0..1

    // dB-like compression for perceptual loudness — boosts quiet bars,
    // compresses loud ones. Visually evens out the bands.
    const v = Math.pow(avg, 0.7);

    // Peak hold + fall.
    if (v > peaks[i]) peaks[i] = v;
    else peaks[i] = Math.max(0, peaks[i] - PEAK_FALL);

    if (v < 0.02 && peaks[i] < 0.02) continue;        // skip dead bars to save draw calls

    // Map bar index to angle (top = bass).
    const t = i / N_BARS;
    const angle = t * Math.PI * 2 + baseRot - Math.PI / 2;
    const cos = Math.cos(angle), sin = Math.sin(angle);

    // Frequency-mapped color: bass = accent, treble = accent-2.
    // OKlab mix would be ideal but ctx.strokeStyle accepts hex/rgba only;
    // a simple per-bar choice is enough at this density.
    ctx.strokeStyle = t < 0.5 ? accent : accent2;
    ctx.lineWidth = lineW;

    // Outward bar.
    const outLen = v * outMax;
    ctx.globalAlpha = 0.45 + v * 0.55;
    ctx.beginPath();
    ctx.moveTo(cx + cos * coverR,            cy + sin * coverR);
    ctx.lineTo(cx + cos * (coverR + outLen), cy + sin * (coverR + outLen));
    ctx.stroke();

    // Inward reflex bar (subtler).
    const inLen = v * inMax;
    ctx.globalAlpha = 0.20 + v * 0.30;
    ctx.beginPath();
    ctx.moveTo(cx + cos * coverR,           cy + sin * coverR);
    ctx.lineTo(cx + cos * (coverR - inLen), cy + sin * (coverR - inLen));
    ctx.stroke();

    // Peak hold tick — small line at the recent max, slightly outside the
    // current bar tip. Tracks loudness "echoes" — adds visual interest on
    // syncopated rhythms.
    if (peaks[i] > 0.05 && peaks[i] > v + 0.04) {
      const pkR  = coverR + peaks[i] * outMax + 2;
      const tickHalf = lineW * 1.1;
      // tangent direction for the tick:
      const tx = -sin, ty = cos;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(cx + cos * pkR - tx * tickHalf, cy + sin * pkR - ty * tickHalf);
      ctx.lineTo(cx + cos * pkR + tx * tickHalf, cy + sin * pkR + ty * tickHalf);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

on('frame', (e) => {
  if (!ensureBinRanges()) return;
  drawRadial(viz1, e.detail);
  drawRadial(viz2, e.detail);
});
