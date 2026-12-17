// Turn 295 · an episode open in the Cut: the frames. Every screen is the app's own, taken by
// cut-episodes-295.capture.mjs from the draft that builds it (turn 293's sample made a series of two
// episodes), and nothing is patched: the picker with each episode above its scenes, the second
// episode open as its stretch of the film, and a scene of that episode with the episode as its way back.
import { screens } from './cut-episodes-295.app.mjs';

export const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const wrap = (html, cls) => `<div class="app295 ce295 ${cls}">${html}</div>`;

export const FRAMES = [
  ['a', 'Choosing an episode', 1360, 850, wrap(screens.pick.html, 'ce295-a')],
  ['b', 'Episode 2, open in the Cut', 1360, 850, wrap(screens.episode.html, 'ce295-b')],
  ['c', 'A scene of the episode', 1360, 850, wrap(screens.scene.html, 'ce295-c')],
];
