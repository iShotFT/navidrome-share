// Multi-swatch palette extraction via node-vibrant.
// Maps swatches → CSS custom properties so the rest of the page tints itself.

import { refs, root } from './state.js';

export function extractTheme() {
  if (typeof Vibrant === 'undefined' || !refs.cover.complete || !refs.cover.naturalWidth) return;
  try {
    Vibrant.from(refs.cover).getPalette((err, palette) => {
      if (err || !palette) return;
      const pick = (...names) => {
        for (const n of names) if (palette[n]) return palette[n];
        return null;
      };
      const accentSw  = pick('Vibrant', 'LightVibrant', 'Muted', 'LightMuted', 'DarkVibrant');
      const accent2Sw = pick('DarkVibrant', 'DarkMuted', 'Muted', 'Vibrant');
      const tintSw    = pick('DarkMuted', 'DarkVibrant', 'Muted', 'Vibrant');
      if (!accentSw) return;

      const hex = accentSw.getHex();
      const [r, g, b] = accentSw.getRgb().map(Math.round);
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const onHex = lum > 0.6 ? '#000000' : '#ffffff';

      root.setProperty('--accent', hex);
      if (accent2Sw) root.setProperty('--accent-2', accent2Sw.getHex());
      if (tintSw)    root.setProperty('--tint',     tintSw.getHex());
      root.setProperty('--accent-on', onHex);
      root.setProperty('--accent-glow', `rgba(${r}, ${g}, ${b}, 0.35)`);
      root.setProperty('--accent-ring', `rgba(${r}, ${g}, ${b}, 0.20)`);
      if (refs.themeMeta) refs.themeMeta.setAttribute('content', hex);
    });
  } catch (_) {}
}

export function watchCover() {
  if (refs.cover.complete) extractTheme();
  refs.cover.addEventListener('load', extractTheme);
}
