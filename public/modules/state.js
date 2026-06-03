// Shared singletons — DOM refs, parsed client data, CSS root.
// Other modules import this rather than digging through `document` themselves.

const dataEl = document.getElementById('share-data');
export const data = dataEl ? JSON.parse(dataEl.textContent || '{}') : { tracks: [] };

export const $ = (id) => document.getElementById(id);

export const refs = {
  body:         document.body,
  audio:        $('player'),
  cover:        $('cover'),
  coverMobile:  $('coverMobile'),
  backdrop:     $('backdrop'),
  title:        $('title'),
  artist:       $('artist'),
  album:        $('album'),
  list:         $('tracklist'),
  themeMeta:    $('theme-color-meta'),
  playBtn:      $('playBtn'),
  prevBtn:      $('prevBtn'),
  nextBtn:      $('nextBtn'),
  burstBtn:     $('burstBtn'),
  progress:     $('progress'),
  progressFill: $('progressFill'),
  progressBuf:  $('progressBuf'),
  progressThumb:$('progressThumb'),
  tNow:         $('tNow'),
  tEnd:         $('tEnd'),
  volBtn:       $('volBtn'),
  volIcon:      $('volIcon'),
  volRange:     $('volRange'),
  downloadBtn:  $('downloadBtn'),
  vizCanvas:    $('vizCanvas'),
  vizCanvasM:   $('vizCanvasMobile'),
};

export const root = document.documentElement.style;

// Tiny pub/sub for cross-module events (beat, drop, track-change).
const bus = new EventTarget();
export const on  = (type, fn) => bus.addEventListener(type, fn);
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));

export const fmt = (s) => Number.isFinite(s) && s >= 0
  ? `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`
  : '0:00';
