// DOM-to-physics tear-off, clone-based, viewport-locked, interactive.
//
// Design changes from v1 (lessons learned):
//   - NO initial velocity. Elements just become physics bodies and fall.
//     Tiny random spin so they don't all look identical.
//   - Clones get `pointer-events: auto` and Matter's MouseConstraint is wired
//     so you can grab + throw them with the mouse / touch.
//   - Computed styles are copied to clones so text inherits its source font,
//     color, letter-spacing, etc. instead of falling back to body defaults.
//     (This was why title chars looked tiny.)
//   - The album cover IS torn off too (was previously skipped).
//   - No auto-reset timer. The user controls when to reset (via re-trigger,
//     track change, or hitting B again to start fresh).
//   - Walls and `position: fixed` clones live at body root with no
//     transformed ancestor — shake lives on .shake-wrap instead.

import { refs, on, emit } from './state.js';

const isFunMode = document.body.dataset.fun === '1';
const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isLowEnd = (navigator.hardwareConcurrency || 4) < 4;
const BODY_CAP = isLowEnd ? 30 : 80;

if (!isFunMode || prefersReduced) {
  console.info('[physics] disabled (fun mode off or reduced-motion)');
}

// ---- state ----
let M, engine, runner, mouse, mouseConstraint;
let bodies = [];      // [{ clone, original, body, w, h, savedVis }]
let confetti = [];
let walls = [];
let active = false;
let inited = false;
let raf = 0;

function getMatter() {
  if (M) return M;
  if (typeof Matter === 'undefined') return null;
  M = Matter;
  return M;
}

function viewport() {
  return {
    W: document.documentElement.clientWidth,
    H: document.documentElement.clientHeight,
  };
}

function buildWalls() {
  if (!engine) return;
  for (const w of walls) M.Composite.remove(engine.world, w);
  const { W, H } = viewport();
  const t = 200;
  walls = [
    M.Bodies.rectangle(W/2, H + t/2, W*2, t, { isStatic: true, label: 'floor',   restitution: 0.35, friction: 0.7 }),
    M.Bodies.rectangle(-t/2, H/2, t, H*2, { isStatic: true, label: 'wall-l' }),
    M.Bodies.rectangle(W + t/2, H/2, t, H*2, { isStatic: true, label: 'wall-r' }),
    M.Bodies.rectangle(W/2, -300, W*2, t, { isStatic: true, label: 'ceiling' }),
  ];
  M.Composite.add(engine.world, walls);
}

function initEngine() {
  if (inited) return;
  if (!getMatter()) return;
  engine = M.Engine.create({ gravity: { x: 0, y: 1.2 } });
  runner = M.Runner.create();
  buildWalls();

  // Mouse / touch dragging.
  mouse = M.Mouse.create(document.body);
  mouseConstraint = M.MouseConstraint.create(engine, {
    mouse,
    constraint: {
      stiffness: 0.18,
      damping: 0.05,
      render: { visible: false },
    },
  });
  M.Composite.add(engine.world, mouseConstraint);

  // Cache shake-wrap once; we'll restart its animation on every floor impact.
  const shakeWrap = document.querySelector('.shake-wrap');

  M.Events.on(engine, 'collisionStart', (e) => {
    let anyImpact = false;
    for (const pair of e.pairs) {
      const isFloor = pair.bodyA.label === 'floor' || pair.bodyB.label === 'floor';
      if (!isFloor) continue;
      const moving = pair.bodyA.label === 'floor' ? pair.bodyB : pair.bodyA;
      if (Math.abs(moving.velocity.y) < 1.2) continue;
      anyImpact = true;
    }
    if (anyImpact && shakeWrap) {
      // Force-restart the keyframe animation. Removing then re-adding the
      // class is enough only if a reflow happens in between; reading
      // offsetWidth forces one.
      shakeWrap.classList.remove('is-shaking');
      void shakeWrap.offsetWidth;
      shakeWrap.classList.add('is-shaking');
      document.documentElement.style.setProperty('--thump', '1');
      requestAnimationFrame(() => requestAnimationFrame(() =>
        document.documentElement.style.setProperty('--thump', '0')));
    }
  });
  inited = true;
}

window.addEventListener('resize', () => { if (inited) buildWalls(); });

// ---- target collection ----
function collectTargets() {
  const out = [];

  // Whole-element targets — skip any clones (cloneNode preserves data-attrs).
  // Note: title is now a single target (was per-letter); see the data-physics-
  // target on the <h1> in the template. This is the cleaner behavior — letters
  // explode as a set, falling as a single bounded card.
  document.querySelectorAll('[data-physics-target]').forEach(el => {
    if (el.dataset.physicsClone) return;
    out.push(el);
  });

  // Cover img — only the currently displayed one (offsetParent === null when
  // an ancestor has display:none from the active media query).
  if (refs.cover       && refs.cover.offsetParent)       out.push(refs.cover);
  if (refs.coverMobile && refs.coverMobile.offsetParent) out.push(refs.coverMobile);

  return [...new Set(out)];
}

// Computed-style properties we copy onto clones so they LOOK identical to
// their source even though they no longer have their parent / ancestor chain.
const VISUAL_PROPS = [
  'font', 'color', 'letter-spacing', 'text-align', 'text-shadow', 'text-transform',
  'background', 'background-color', 'background-image',
  'border', 'border-radius', 'box-shadow',
  'padding', 'gap',
  'display', 'align-items', 'justify-content', 'flex-direction',
  'fill', 'stroke',
];

function captureLook(srcEl, clone) {
  const cs = window.getComputedStyle(srcEl);
  for (const p of VISUAL_PROPS) {
    const v = cs.getPropertyValue(p);
    if (v) clone.style.setProperty(p, v);
  }
}

// ---- tear ----
function tearOff(el, rect) {
  if (!engine || !rect) return false;
  if (rect.width < 2 || rect.height < 2) return false;

  const clone = el.cloneNode(true);
  clone.removeAttribute('id');
  clone.dataset.physicsClone = '1';

  // Lock dimensions + position.
  Object.assign(clone.style, {
    position: 'fixed',
    left: '0',
    top:  '0',
    margin: '0',
    width:  rect.width  + 'px',
    height: rect.height + 'px',
    pointerEvents: 'auto',          // interactive — Matter MouseConstraint grabs them
    zIndex: '100',
    willChange: 'transform',
    transformOrigin: 'center center',
    transition: 'none',
    animation: 'none',
    cursor: 'grab',
    userSelect: 'none',
    transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`,
  });
  captureLook(el, clone);

  // Click-through: when the user briefly taps a clone (not a drag), proxy the
  // event to the original element. Tracklist rows still switch tracks, play
  // button still plays, download button still downloads, etc.
  // We use pointerdown/up timestamps + small movement budget to distinguish.
  let downAt = 0, downX = 0, downY = 0;
  clone.addEventListener('pointerdown', (e) => {
    downAt = performance.now();
    downX = e.clientX; downY = e.clientY;
  });
  clone.addEventListener('pointerup', (e) => {
    const dt = performance.now() - downAt;
    const dx = e.clientX - downX, dy = e.clientY - downY;
    const dist = Math.hypot(dx, dy);
    if (dt < 220 && dist < 8) {
      // Treat as a click; proxy to original (still in DOM, just visibility:hidden).
      try { el.click(); } catch (_) {}
    }
  });

  document.body.appendChild(clone);

  const savedVis = el.style.visibility || '';
  el.style.visibility = 'hidden';

  // Build the Matter body. NO initial velocity — gravity does the work.
  // Tiny random angular velocity so they don't all sit perfectly upright.
  const cx = rect.left + rect.width  / 2;
  const cy = rect.top  + rect.height / 2;
  const body = M.Bodies.rectangle(cx, cy, rect.width, rect.height, {
    restitution: 0.45,
    friction: 0.35,
    density: 0.0018,
    frictionAir: 0.008,
  });
  M.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.05);
  // Tag the body so MouseConstraint can find which clone to update if user drags.
  body.plugin = body.plugin || {};
  body.plugin.cloneEl = clone;

  M.Composite.add(engine.world, body);
  bodies.push({ clone, original: el, body, w: rect.width, h: rect.height, savedVis });
  return true;
}

function spawnConfetti(n) {
  if (!engine) return;
  const rect = refs.cover.getBoundingClientRect();
  const cx = rect.left + rect.width  / 2;
  const cy = rect.top  + rect.height / 2;
  const accent  = getComputedStyle(document.documentElement).getPropertyValue('--accent')   .trim() || '#1ed760';
  const accent2 = getComputedStyle(document.documentElement).getPropertyValue('--accent-2').trim() || accent;

  for (let i = 0; i < n; i++) {
    const w = 6 + Math.random() * 10;
    const h = w * 0.45;
    // Confetti spawns clustered around the cover with a small upward kick so it
    // actually disperses; this is for ambience, not the same as the "static-to-
    // fall" main elements.
    const body = M.Bodies.rectangle(
      cx + (Math.random() - 0.5) * rect.width  * 0.6,
      cy + (Math.random() - 0.5) * rect.height * 0.6,
      w, h,
      { restitution: 0.7, friction: 0.2, density: 0.0010, angle: Math.random() * Math.PI }
    );
    M.Body.setVelocity(body, { x: (Math.random() - 0.5) * 6, y: -4 - Math.random() * 4 });
    M.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.4);

    const div = document.createElement('div');
    div.className = 'confetti';
    div.style.cssText = `
      position:fixed;left:0;top:0;
      width:${w}px;height:${h}px;
      background:${Math.random() < 0.5 ? accent : accent2};
      border-radius:1px;
      pointer-events:none;
      z-index:99;
      will-change:transform;
      transform:translate3d(${cx - w/2}px, ${cy - h/2}px, 0);
    `;
    document.body.appendChild(div);

    M.Composite.add(engine.world, body);
    confetti.push({ el: div, body, w, h });
  }
}

function syncFrame() {
  if (!engine || !active) return;
  for (const b of bodies) {
    const { x, y } = b.body.position;
    b.clone.style.transform =
      `translate3d(${x - b.w/2}px, ${y - b.h/2}px, 0) rotate(${b.body.angle}rad)`;
  }
  for (const c of confetti) {
    const { x, y } = c.body.position;
    c.el.style.transform =
      `translate3d(${x - c.w/2}px, ${y - c.h/2}px, 0) rotate(${c.body.angle}rad)`;
  }
  raf = requestAnimationFrame(syncFrame);
}

export function rain() {
  if (!isFunMode || prefersReduced) return;
  initEngine();
  if (!engine) return;
  if (active) reset();           // re-arm if user re-triggers

  document.documentElement.style.setProperty('--drop-flash', '1');
  refs.body.classList.add('is-raining');
  M.Runner.run(runner, engine);

  // Snapshot ALL rects before tearing any element off (visibility:hidden
  // cascade would otherwise shift later measurements).
  const targets = collectTargets();
  const snapshots = targets
    .map(el => ({ el, rect: el.getBoundingClientRect() }))
    .filter(s => s.rect.width >= 2 && s.rect.height >= 2)
    .slice(0, BODY_CAP);

  let added = 0;
  for (const { el, rect } of snapshots) {
    if (tearOff(el, rect)) added++;
  }
  console.info(`[physics] tore off ${added} elements`);

  const confettiCount = Math.max(20, Math.min(60, BODY_CAP - added));
  spawnConfetti(confettiCount);

  active = true;
  syncFrame();

  setTimeout(() => document.documentElement.style.setProperty('--drop-flash', '0'), 600);
}

export function reset() {
  if (!active) return;
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  if (runner) M.Runner.stop(runner);

  for (const b of bodies) {
    b.clone.remove();
    b.original.style.visibility = b.savedVis;
  }
  for (const c of confetti) c.el.remove();
  bodies = [];
  confetti = [];
  if (engine) M.Composite.clear(engine.world, false);
  buildWalls();
  // Re-add mouse constraint after clear (clear strips it).
  if (mouseConstraint) M.Composite.add(engine.world, mouseConstraint);

  refs.body.classList.remove('is-raining');
  active = false;
  emit('physics-reset');
}

// ---- triggers ----
on('drop',         rain);
on('manual-drop',  rain);
refs.burstBtn?.addEventListener('click', rain);
on('track-change', reset);   // keep auto-reset on track change only

// =========================================================================
// Beat impulse — adaptive per-track, no hand-tuned magnitudes.
//
// Geiss formula (Milkdrop, 25 years of proven results across genres):
//   1. EMA-smooth incoming beat energy over ~10-20 beats. The EMA centers
//      around the track's typical loud-beat level.
//   2. Per-beat "accent" = current / EMA. Centers around 1.0; spikes to
//      2.0-2.5 on accent hits regardless of whether it's a quiet ballad or
//      a loud EDM kick.
//   3. Tempo coupling = sqrt(referenceBPS / currentBPS). Slow tracks get
//      bigger impulses (kicks are rare so they should hit hard); fast tracks
//      get smaller (impulses pile up if not attenuated). Square-root not
//      linear because Matter.js frictionAir already decays exponentially.
// References:
//   - https://www.geisswerks.com/milkdrop/milkdrop_preset_authoring.html
//   - https://github.com/jberg/butterchurn (audioProcessor.js _att smoothing)
// =========================================================================
const BEAT_IMPULSE_MIN_ENERGY = 0.10;
const EMA_ALPHA = 0.08;            // ~ 12-beat effective window
const REFERENCE_BPS = 2.0;         // 120 BPM reference

let energyEMA = 0.20;              // pre-seed near typical RMS so cold-start isn't crazy
let warmupBeats = 0;
let lastBeatTime = 0;
const beatIntervals = [];          // last 8 inter-beat seconds

on('beat', (e) => {
  if (!active || !engine) return;
  const energy = e.detail?.energy ?? 0;

  // Track inter-beat intervals (for BPM estimation).
  const now = performance.now() / 1000;
  if (lastBeatTime > 0) {
    const dt = now - lastBeatTime;
    if (dt > 0.15 && dt < 2.0) {   // 30-400 BPM sanity bounds
      beatIntervals.push(dt);
      if (beatIntervals.length > 8) beatIntervals.shift();
    }
  }
  lastBeatTime = now;

  if (energy < BEAT_IMPULSE_MIN_ENERGY) return;

  // EMA update (Geiss formula).
  energyEMA += EMA_ALPHA * (energy - energyEMA);

  // Skip first few beats so the EMA can converge.
  warmupBeats++;
  if (warmupBeats < 4) return;

  // Accent: how loud is THIS beat relative to the track's recent average.
  // Floor the denominator so a quiet passage doesn't blow up the next note.
  const accent = Math.min(2.5, energy / Math.max(0.05, energyEMA));

  // Tempo coupling — square root preserves visible impulse across tempos.
  let bps = REFERENCE_BPS;
  if (beatIntervals.length >= 3) {
    // Use median interval for noise tolerance.
    const sorted = beatIntervals.slice().sort((a, b) => a - b);
    const medianDt = sorted[Math.floor(sorted.length / 2)];
    bps = 1 / Math.max(0.15, medianDt);
  }
  const tempoScale = Math.sqrt(REFERENCE_BPS / Math.max(bps, 0.8));

  const scale = accent * tempoScale;

  // Bodies: lateral wiggle + tiny downward emphasis (gravity does the heavy lifting).
  for (const b of bodies) {
    const m = b.body.mass;
    M.Body.applyForce(b.body, b.body.position, {
      x: (Math.random() - 0.5) * 0.0035 * scale * m,
      y:                        0.0014 * scale * m,
    });
  }
  // Confetti: scales the same way, with the upward bias kept (they should float).
  for (const c of confetti) {
    M.Body.applyForce(c.body, c.body.position, {
      x: (Math.random() - 0.5) * 0.0010 * scale * c.body.mass,
      y:                        -0.0025 * scale * c.body.mass,
    });
  }
});

// Reset adaptive state on track change so the EMA doesn't carry over.
on('track-change', () => {
  energyEMA = 0.20;
  warmupBeats = 0;
  lastBeatTime = 0;
  beatIntervals.length = 0;
});
