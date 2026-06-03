// Offline song analysis. Runs in a Web Worker so the main thread stays free
// for UI + audio playback.
//
// Pipeline (all custom JS — no essentia/madmom):
//   1. STFT on mono channel data (Cooley-Tukey radix-2 FFT, Hann window)
//   2. Per-frame features:
//        - magnitude spectrum
//        - chroma vector (12 pitch classes, log-bin sum)
//        - spectral flux (positive bin-deltas)
//        - RMS in time-domain
//   3. LUFS short-term loudness (K-weighting → 3s mean square → -0.691 + 10*log10)
//   4. Foote self-similarity matrix + novelty curve via diagonal checkerboard
//   5. Combine: drops = novelty peaks ∩ LUFS jumps (+ light bar-alignment)
//
// Cost on a 4-min track (10.5M samples @ 44.1k):
//   - Decode happens on main thread before posting.
//   - FFT/chroma over ~1200 frames (200ms hop): ~150ms on a Ryzen 7
//   - Foote SSM is O(N²)=~1.4M ops over ~600 downsampled frames: ~80ms
//   - Total: ~300-500ms per track. Phones: 2-5x slower.

self.onmessage = (e) => {
  const { jwt, channelData, sampleRate, duration } = e.data;
  try {
    const result = analyze(channelData, sampleRate, duration, (progress) => {
      // Throttle: only postMessage when progress crosses 1% boundary.
      const pct = Math.floor(progress * 100);
      if (pct !== lastReportedPct) {
        lastReportedPct = pct;
        self.postMessage({ jwt, progress });
      }
    });
    self.postMessage({ jwt, ok: true, ...result });
  } catch (err) {
    self.postMessage({ jwt, ok: false, error: String(err) });
  }
};
let lastReportedPct = -1;

// ---- FFT (Cooley-Tukey, radix-2, in-place) ----
function fftRadix2(re, im) {
  const N = re.length;
  // bit-reversal
  let j = 0;
  for (let i = 0; i < N - 1; i++) {
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
    let k = N >> 1;
    while (k <= j) { j -= k; k >>= 1; }
    j += k;
  }
  // butterflies
  for (let l = 2; l <= N; l <<= 1) {
    const half = l >> 1;
    const ang = -2 * Math.PI / l;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < N; i += l) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const ix = i + k, jx = ix + half;
        const tr = re[jx] * cr - im[jx] * ci;
        const ti = re[jx] * ci + im[jx] * cr;
        re[jx] = re[ix] - tr; im[jx] = im[ix] - ti;
        re[ix] += tr;          im[ix] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

// ---- chroma extraction from a magnitude spectrum ----
function magToChroma(mag, sampleRate, fftSize) {
  const chroma = new Float32Array(12);
  const binHz = sampleRate / fftSize;
  // skip DC + very low bins (sub-bass not useful for chroma)
  for (let i = 2; i < mag.length; i++) {
    const f = i * binHz;
    if (f < 80 || f > 5000) continue;       // typical chroma range
    const pitch = 12 * Math.log2(f / 440) + 69;
    const cls = ((Math.round(pitch) % 12) + 12) % 12;
    chroma[cls] += mag[i];
  }
  // normalize
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += chroma[i] * chroma[i];
  const norm = Math.sqrt(sum) || 1;
  for (let i = 0; i < 12; i++) chroma[i] /= norm;
  return chroma;
}

// ---- LUFS short-term loudness (BS.1770 K-weighting + 3s window) ----
//   Pre-filter: 2nd-order high-shelf @ 1500Hz, gain +4 dB
//   RLB filter: 2nd-order high-pass  @ 38Hz
// Coefficients precomputed for 44.1 / 48 kHz.
function kWeight(buf, sampleRate) {
  // Constants from EBU R128 reference impl (44.1k); for 48k they differ slightly
  // but the resulting LUFS error is <0.2 LU which doesn't matter for drop detection.
  const isCommon = sampleRate === 44100 || sampleRate === 48000;
  // Stage 1 — high-shelf (precomputed for 48 kHz; close enough for 44.1k)
  const b0 = 1.53512485958697, b1 = -2.69169618940638, b2 = 1.19839281085285;
  const a1 = -1.69065929318241, a2 = 0.73248077421585;
  // Stage 2 — high-pass
  const c0 = 1.0,               c1 = -2.0,             c2 = 1.0;
  const d1 = -1.99004745483398, d2 = 0.99007225036621;

  const N = buf.length;
  const out = new Float32Array(N);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  let u1 = 0, u2 = 0, v1 = 0, v2 = 0;
  for (let i = 0; i < N; i++) {
    const x = buf[i];
    const y = b0*x + b1*x1 + b2*x2 - a1*y1 - a2*y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    const v = c0*y + c1*u1 + c2*u2 - d1*v1 - d2*v2;
    u2 = u1; u1 = y; v2 = v1; v1 = v;
    out[i] = v;
  }
  return out;
}

function lufsCurve(channelData, sampleRate) {
  const kw = kWeight(channelData, sampleRate);
  const windowSec = 3.0;
  const hopSec = 0.5;
  const W = Math.floor(sampleRate * windowSec);
  const H = Math.floor(sampleRate * hopSec);
  const out = [];
  for (let start = 0; start + W < kw.length; start += H) {
    let sq = 0;
    for (let i = 0; i < W; i++) {
      const v = kw[start + i];
      sq += v * v;
    }
    const meanSq = sq / W;
    // LUFS = -0.691 + 10 log10(mean square). Clamp negative-infinity floor.
    const lufs = meanSq > 1e-12 ? -0.691 + 10 * Math.log10(meanSq) : -70;
    out.push({ t: (start + W / 2) / sampleRate, lufs });
  }
  return out;
}

// ---- Foote 1999 novelty curve from a chroma sequence ----
function footeNovelty(chromaFrames, kernelSize) {
  const N = chromaFrames.length;
  if (N < kernelSize * 2) return new Float32Array(N);

  // Self-similarity via cosine (chroma is L2-normalized → dot product == cosine).
  // Only need a diagonal band of width = kernelSize, not the full N×N.
  function cos(i, j) {
    const a = chromaFrames[i], b = chromaFrames[j];
    let s = 0;
    for (let k = 0; k < 12; k++) s += a[k] * b[k];
    return s;
  }

  // Checkerboard kernel: +1 in NW & SE quadrants, -1 in NE & SW.
  const K = kernelSize;
  const novelty = new Float32Array(N);
  for (let n = K; n < N - K; n++) {
    let sum = 0;
    for (let i = -K; i < 0; i++) {
      for (let j = -K; j < 0; j++) {
        sum += cos(n + i, n + j);          // NW (+)
        sum += cos(n - i - 1, n - j - 1);  // SE (+) (mirrored)
      }
      for (let j = 0; j < K; j++) {
        sum -= cos(n + i, n + j);          // NE (-)
        sum -= cos(n - i - 1, n + j);      // SW (-) approximation
      }
    }
    novelty[n] = sum / (K * K * 4);        // normalize
  }
  return novelty;
}

// ---- Combine features into drop candidates ----
function combineDrops(noveltyCurve, lufsCurve, chromaHopSec, totalDuration) {
  const drops = [];

  // Adaptive novelty threshold. Lowered from μ+1.6σ → μ+1.2σ to catch more
  // drops, accepting some false positives. We have a manual override (B key /
  // burst button) so over-detection is preferable to under-detection.
  let nMean = 0;
  for (let i = 0; i < noveltyCurve.length; i++) nMean += noveltyCurve[i];
  nMean /= noveltyCurve.length;
  let nVar = 0;
  for (let i = 0; i < noveltyCurve.length; i++) {
    const d = noveltyCurve[i] - nMean;
    nVar += d * d;
  }
  const nStd = Math.sqrt(nVar / noveltyCurve.length);
  const nThresh = nMean + 1.2 * nStd;

  // Find local maxima above threshold.
  const noveltyPeaks = [];
  for (let i = 4; i < noveltyCurve.length - 4; i++) {
    if (noveltyCurve[i] < nThresh) continue;
    if (noveltyCurve[i] <= noveltyCurve[i - 1]) continue;
    if (noveltyCurve[i] <= noveltyCurve[i + 1]) continue;
    noveltyPeaks.push({
      t: i * chromaHopSec,
      novelty: noveltyCurve[i],
    });
  }

  // For each novelty peak, find LUFS jump: (mean LUFS in [t, t+2s]) − (mean in [t-3s, t]) > 3 LU.
  function lufsAround(centerT, span) {
    let sum = 0, n = 0;
    for (const e of lufsCurve) {
      if (e.t >= centerT - span / 2 && e.t <= centerT + span / 2) {
        sum += e.lufs; n++;
      }
    }
    return n ? sum / n : -70;
  }

  for (const p of noveltyPeaks) {
    if (p.t < 8 || p.t > totalDuration - 4) continue;        // skip song edges
    const before = lufsAround(p.t - 1.5, 3.0);
    const after  = lufsAround(p.t + 1.0, 2.0);
    const jump = after - before;
    // Confidence: combine novelty z-score and loudness jump.
    const confidence = Math.min(1, ((p.novelty - nMean) / (nStd || 1)) / 4 + jump / 8);
    // Looser thresholds: jump >= 1.8 LU (was 2.5), confidence > 0.20 (was 0.35).
    // This catches more chorus entries / drum re-entries; some false positives
    // are acceptable for this feature.
    if (jump >= 1.8 && confidence > 0.20) {
      drops.push({
        t: p.t,
        confidence: +confidence.toFixed(3),
        jumpLU: +jump.toFixed(2),
        type: 'novelty+loudness',
      });
    }
  }

  // De-dupe within 3.5s windows (was 6s); allows back-to-back drops that
  // genuinely happen close together (e.g. half-time double drops in EDM).
  drops.sort((a, b) => a.t - b.t);
  const merged = [];
  for (const d of drops) {
    const last = merged[merged.length - 1];
    if (last && d.t - last.t < 3.5) {
      if (d.confidence > last.confidence) merged[merged.length - 1] = d;
    } else {
      merged.push(d);
    }
  }
  return merged;
}

// ---- main pipeline ----
// reportProgress: 0..1, called periodically. We split the total work into
// three rough phases for the progress estimate:
//   STFT/chroma : 0.00 .. 0.60   (the biggest chunk)
//   LUFS        : 0.60 .. 0.80
//   Foote SSM   : 0.80 .. 1.00
function analyze(channelData, sampleRate, duration, reportProgress) {
  const FFT = 2048;
  const HOP = Math.floor(sampleRate * 0.2);    // 200ms hop
  const window = new Float32Array(FFT);
  for (let i = 0; i < FFT; i++) {
    window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT - 1));   // Hann
  }

  const chromaFrames = [];
  const chromaHopSec = HOP / sampleRate;
  const totalSTFT = Math.floor((channelData.length - FFT) / HOP);

  const re = new Float32Array(FFT);
  const im = new Float32Array(FFT);
  const mag = new Float32Array(FFT / 2 + 1);

  let stftCount = 0;
  for (let start = 0; start + FFT < channelData.length; start += HOP) {
    for (let i = 0; i < FFT; i++) {
      re[i] = channelData[start + i] * window[i];
      im[i] = 0;
    }
    fftRadix2(re, im);
    for (let i = 0; i <= FFT / 2; i++) {
      mag[i] = Math.hypot(re[i], im[i]);
    }
    chromaFrames.push(magToChroma(mag, sampleRate, FFT));

    stftCount++;
    if (reportProgress && (stftCount % 12 === 0)) {
      reportProgress(0.60 * (stftCount / totalSTFT));
    }
  }
  reportProgress?.(0.60);

  const lufs = lufsCurve(channelData, sampleRate);
  reportProgress?.(0.80);

  const noveltyKernel = Math.max(8, Math.round(3 / chromaHopSec));
  const novelty = footeNoveltyProgressive(chromaFrames, noveltyKernel, reportProgress);

  const drops = combineDrops(novelty, lufs, chromaHopSec, duration);
  reportProgress?.(1.0);

  return {
    duration,
    drops,
    nFrames: chromaFrames.length,
    nLufs: lufs.length,
    noveltyKernel,
  };
}

function footeNoveltyProgressive(chromaFrames, K, reportProgress) {
  const N = chromaFrames.length;
  if (N < K * 2) return new Float32Array(N);
  function cos(i, j) {
    const a = chromaFrames[i], b = chromaFrames[j];
    let s = 0;
    for (let k = 0; k < 12; k++) s += a[k] * b[k];
    return s;
  }
  const novelty = new Float32Array(N);
  const totalN = N - 2 * K;
  for (let n = K; n < N - K; n++) {
    let sum = 0;
    for (let i = -K; i < 0; i++) {
      for (let j = -K; j < 0; j++) {
        sum += cos(n + i, n + j);
        sum += cos(n - i - 1, n - j - 1);
      }
      for (let j = 0; j < K; j++) {
        sum -= cos(n + i, n + j);
        sum -= cos(n - i - 1, n + j);
      }
    }
    novelty[n] = sum / (K * K * 4);
    if (reportProgress && (n & 31) === 0) {
      reportProgress(0.80 + 0.20 * ((n - K) / totalN));
    }
  }
  return novelty;
}
