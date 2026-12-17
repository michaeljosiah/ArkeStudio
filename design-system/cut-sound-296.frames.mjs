// Turn 296 · sound in the Cut: the frames. Every screen is the app's own, taken by cut-sound-296.capture.mjs
// from the draft that builds it (turn 293's sample with sound laid under it), and nothing is patched: a room
// bed looped under the creek, a seatbelt anchored to the shot it was spotted to, and the film's mix with a
// master loudness.
import { screens } from './cut-sound-296.app.mjs';

export const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const wrap = (html, cls) => `<div class="app296 cs296 ${cls}">${html}</div>`;

export const FRAMES = [
  ['a', 'A room bed looped under the creek', 1360, 850, wrap(screens.loop.html, 'cs296-a')],
  ['b', 'A sound anchored to its shot', 1360, 850, wrap(screens.anchor.html, 'cs296-b')],
  ['c', 'The film’s Master loudness', 1360, 850, wrap(screens.mix.html, 'cs296-c')],
];
