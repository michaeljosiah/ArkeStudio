// Turn 297 · Fix a spot: the frames. Every screen is the app's own, taken by fix-spot-297.capture.mjs (the
// Bench with shot 7's picture session, its take session, and the take session with Bench Chat open), and
// patched here only where the turn changes it: Fix a spot among the take tools, the spot marked on the
// picture, the bar that fixes it, the fix landed as the next take, a take's spot followed frame by frame,
// and Arke answering a note with the same fix. The sample is the film's own: Ife across the table in
// Ofada for Two with a speck of pepper on her lower lip, before and after it was painted out on
// 18 December 2026 (design-system/assets/fix-spot-297-*).
import { screens } from './fix-spot-297.app.mjs';

export const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
function swap(html, from, to, what) {
  const hit = typeof from === 'string' ? html.includes(from) : from.test(html);
  if (!hit) throw new Error(`the captured page has no ${what}; run fix-spot-297.capture.mjs again and look at what changed`);
  if (typeof from === 'string' && html.indexOf(from) !== html.lastIndexOf(from)) throw new Error(`the captured page has more than one ${what}`);
  return html.replace(from, typeof to === 'function' ? to : () => to);
}

// The client's glyph geometry (icons.tsx), as the captured markup carries it. Brush is the one new glyph.
const svg = (paths, px, stroke = '1.75') => `<svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const BRUSH = px => svg('<path d="m9.06 11.9 8.07-8.06a2.85 2.85 0 1 1 4.03 4.03l-8.06 8.08"></path><path d="M7.07 14.94c-1.66 0-3 1.35-3 3.02 0 1.33-2.5 1.52-2 2.02 1.08 1.1 2.49 2.02 4 2.02 2.2 0 4-1.8 4-4.04a3.01 3.01 0 0 0-3-3.02z"></path>', px);
const TICK = svg('<path d="M20 6 9 17l-5-5"></path>', 10, '3');
const DOT = r => `<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="${r}" fill="currentColor"></circle></svg>`;

// ---------- The sample ----------
// Where the pepper sits on the picture: the still is 1280 × 720 and the speck is at 642, 434.
const SPOT = { x: (642 / 1280 * 100).toFixed(2) + '%', y: (434 / 720 * 100).toFixed(2) + '%' };
const BEFORE = 'assets/fix-spot-297-ife-before.jpg', AFTER = 'assets/fix-spot-297-ife-after.jpg';
const crop = (i, tag) => `assets/fix-spot-297-strip-${String(i).padStart(2, '0')}-${tag}.jpg`;
// The take, 15 s at 24 fps: Ife on screen except while it cuts to Ade (4.2 to 6.0 s). Arke followed the
// speck on 314 of the 317 frames she is on screen; three, as her head turns into the kiss, are to check.
const TAKE = { sec: 15, fps: 24, off: [4.2, 6.0], check: [14.8, 14.925] };
const FRAMES_ALL = TAKE.sec * TAKE.fps;
const ON_SCREEN = FRAMES_ALL - Math.round((TAKE.off[1] - TAKE.off[0]) * TAKE.fps);
const TO_CHECK = Math.round((TAKE.check[1] - TAKE.check[0]) * TAKE.fps);
const FOLLOWED = ON_SCREEN - TO_CHECK;
if (FRAMES_ALL !== 360 || ON_SCREEN !== 317 || TO_CHECK !== 3) throw new Error('the sample is the 15 s take its rules describe');
const pct = sec => (sec / TAKE.sec * 100).toFixed(3) + '%';
const PRICE = { local: 'free', model: '$0.04' };

// ---------- Pieces ----------
const fixTool = on => `<button type="button" class="fy-bench__rowicon fy-tip fs297-tool"${on ? ' aria-pressed="true"' : ''} data-tip="Fix a spot" aria-label="Fix a spot">${BRUSH(14)}</button>`;
const TOOLS_AT = '<span class="fy-bench__toolsep" aria-hidden="true"></span><button type="button" class="fy-bench__rowicon fy-tip" data-tip="What was sent"';
const tools = (html, on) => swap(html, TOOLS_AT, fixTool(on) + TOOLS_AT, 'take tools');

const seg = (label, options, on, cls = '') => `<div class="fy-bench__mode fs297-seg ${cls}" role="group" aria-label="${label}">${options.map(([text, aria]) => `<button type="button" aria-pressed="${text === on}"${aria ? ` aria-label="${aria}"` : ''}>${text}</button>`).join('')}</div>`;
const FILL = on => seg('Fill', [['Local'], ['Model']], on);
const SIZES = seg('Brush', [[DOT(2), 'Small brush'], [DOT(3.5), 'Brush'], [DOT(5), 'Large brush']], DOT(3.5), 'fs297-sizes');
const btn = (text, kind) => `<button type="button" class="ui-btn ui-btn--${kind} ui-btn--default">${text}</button>`;
const bar = inner => `<div class="fy-bench__wallactions fs297-bar">${inner}</div>`;
const WALL_ACTIONS = /<div class="fy-bench__wallactions">[\s\S]*?<\/div>/;
const actions = (html, inner) => swap(html, WALL_ACTIONS, inner, 'wall actions');

// The picture as the wall shows it, in a box its own shape, so a mark can sit on the spot.
const pic = (src, marks = '') => `<div class="fs297-pic"><img alt="" class="fy-bench__image" src="${src}">${marks}</div>`;
const MARKED = `<span class="fs297-mask" style="left:${SPOT.x};top:${SPOT.y}"></span><span class="fs297-brush" style="left:calc(${SPOT.x} + 14px);top:calc(${SPOT.y} + 9px)"></span>`;
const CLICKED = `<span class="fs297-mask" style="left:${SPOT.x};top:${SPOT.y}"></span><span class="fs297-pin" style="left:${SPOT.x};top:${SPOT.y}"></span>`;
const WAS_HERE = `<span class="fs297-was" style="left:${SPOT.x};top:${SPOT.y}"></span>`;
const picture = (html, inner) => swap(html, /<img alt="Take 1" class="fy-bench__image" src="[^"]*">/, inner, 'the take’s picture');
// A take's player, paused on a frame: the frame in the video's place, the play disc gone, the transport at 0:09.
const paused = (html, inner) => {
  html = swap(html, /<video[^>]*><\/video>/, inner, 'the take’s player');
  html = swap(html, /<button type="button" class="fy-bench__playdisc"[\s\S]*?<\/button>/, '', 'the play disc');
  html = swap(html, '<span class="fy-bench__transporttime">0:00</span>', '<span class="fy-bench__transporttime">0:09</span>', 'the transport’s time');
  html = swap(html, '<span style="width: 0%;"></span>', '<span style="width: 60%;"></span>', 'the transport’s place');
  return swap(html, '<span class="fy-bench__transporttime fy-bench__transporttime--end">0:06</span>', '<span class="fy-bench__transporttime fy-bench__transporttime--end">0:15</span>', 'the transport’s end');
};
const chips = (html, text) => swap(html, /<div class="fy-bench__overlaychips">[\s\S]*?<\/div>/, `<div class="fy-bench__overlaychips">${text.map((t, i) => `<span class="fy-bench__overlaychip${i === 0 ? ' fy-bench__overlaychip--name' : ''}">${esc(t)}</span>`).join('')}</div>`, 'the overlay chips');

// The strip on the right: take 1 as captured, and the fix landed as take 2, selected.
const STRIP_TAKE = /<button type="button" class="fy-bench__take" aria-current="true">[\s\S]*?<\/span><\/span><\/button>|<button type="button" class="fy-bench__take" aria-current="true">[\s\S]*?<\/span><\/button>/;
const withFixTake = html => swap(html, STRIP_TAKE, one => one.replace('aria-current="true"', 'aria-current="false"')
  + one.replace('<span class="fy-bench__taken">1</span>', '<span class="fy-bench__taken">2</span>').replace(/src="[^"]*"/, `src="${AFTER}"`).replace('alt="take 1"', 'alt="take 2"')
    .replace('<span class="fy-bench__takeframe">', `<span class="fy-bench__takeframe"><span class="fs297-takefix" aria-label="fix">${BRUSH(9)}</span>`), 'the selected take on the strip');

// ---------- A take's spot, followed ----------
// Where in the take Arke followed it: on screen and followed, off screen, and the frames to check.
const coverage = () => `<div class="fs297-cover" aria-label="Where the spot was followed">`
  + `<span class="fs297-cover__on" style="left:0;width:${pct(TAKE.off[0])}"></span>`
  + `<span class="fs297-cover__off" style="left:${pct(TAKE.off[0])};width:${pct(TAKE.off[1] - TAKE.off[0])}"></span>`
  + `<span class="fs297-cover__on" style="left:${pct(TAKE.off[1])};width:${pct(TAKE.check[0] - TAKE.off[1])}"></span>`
  + `<span class="fs297-cover__check" style="left:${pct(TAKE.check[0])};width:${pct(TAKE.check[1] - TAKE.check[0])}"></span>`
  + `<span class="fs297-cover__on" style="left:${pct(TAKE.check[1])};width:${pct(TAKE.sec - TAKE.check[1])}"></span>`
  + `<span class="fs297-cover__head" style="left:60%"></span></div>`;
// Eight frames across the take, zoomed on the spot: each ticked where it was followed, the last to check.
const CROPS = [2, 3, 5, 6, 7, 9, 11, 12];
const crops = tag => `<div class="fs297-crops">${CROPS.map(i => {
  const check = i === 12;
  return `<span class="fs297-crop${check ? ' fs297-crop--check' : ''}"><img alt="" src="${crop(i, tag)}"><i>${check ? '?' : TICK}</i></span>`;
}).join('')}</div>`;
const follow = tag => `<div class="fs297-follow"><div class="fs297-follow__head"><span class="fy-mono">${FOLLOWED} of ${ON_SCREEN} frames</span><span class="fs297-tocheck fy-mono">${TO_CHECK} to check</span><span class="fs297-push"></span>${seg('Show', [['Before'], ['After']], tag === 'after' ? 'After' : 'Before')}</div>${coverage()}${crops(tag)}</div>`;
const underPlayer = (html, inner) => swap(html, WALL_ACTIONS, whole => inner + whole, 'wall actions');

// ---------- Bench Chat ----------
const NOTICE = /<div class="fy-set__note" role="status">OpenCode is not configured <button type="button" class="fy-set__link">Retry models<\/button><\/div>/;
const turnUser = text => `<div class="fy-chat__turn fy-chat__turn--user"><div class="fy-chat__bubble">${esc(text)}</div></div>`;
const turnArke = (text, card = '') => `<div class="fy-chat__turn fy-chat__turn--studio fy-chat__turn--action"><div class="fy-chat__bubble">${esc(text)}</div>${card}</div>`;
const card = ({ title, status, statusText, lines, extra = '', actions }) => `<article class="fy-actioncard" data-status="${status}"><div class="fy-actioncard__head"><div><h3>${esc(title)}</h3></div><span class="fy-actioncard__status">${statusText}</span></div>`
  + `<div class="fy-actioncard__body">${extra}${lines.map(([k, v]) => `<div class="fy-actioncard__line"><strong>${k}</strong><span>${esc(v)}</span></div>`).join('')}</div>`
  + (actions ? `<div class="fy-actioncard__actions">${actions}</div>` : '') + `</article>`;
const pair = `<div class="fs297-pair"><span><img alt="" src="${crop(6, 'before')}"><b>Before</b></span><span><img alt="" src="${crop(6, 'after')}"><b>After</b></span></div>`;
const NOTE = 'No pepper on her lip at 24:32.';
const ANSWER = `Shot 7, take 1. Followed on ${FOLLOWED} of ${ON_SCREEN} frames.`;
const fixCard = card({ title: 'Fix a spot · shot 7', status: 'pending', statusText: 'Needs your decision', extra: pair,
  lines: [['Spot', 'Pepper · lower lip'], ['Frames', `${FOLLOWED} of ${ON_SCREEN} · ${TO_CHECK} to check`], ['Fill', 'Local'], ['Cost', 'Free']],
  actions: `<button type="button" class="ui-btn ui-btn--primary ui-btn--default">Fix · ${PRICE.local}</button><button type="button" class="ui-btn ui-btn--ghost ui-btn--default">Not now</button>` });
// The capture's fixture has no harness, so the dock says so; a Studio with one says nothing there. And the
// capture rebuilds the sheet's ::backdrop as a box, which the Bench does not show: the app's own shot of
// this screen (app-ask-light.png) has the page undimmed beside Bench Chat. Both are left out.
const BACKDROP = /<div class="app297-backdrop"[^>]*><\/div>/;
const chat = (html, turns) => swap(swap(swap(html, '<div class="fy-bubble--gate">Talk about this Bench session.</div>', turns, 'the empty Bench Chat'), NOTICE, '', 'the harness notice'), BACKDROP, '', 'the sheet’s backdrop');

// ---------- The frames ----------
const S = screens;
const wrap = (html, cls) => `<div class="app297 fs297-frame ${cls}">${html}</div>`;

// 297a · a picture's spot, marked: Fix a spot on, the speck outlined where it was pressed, the bar that fixes it
const aHtml = actions(picture(tools(S.picture.html, true), pic(BEFORE, MARKED)),
  bar(`${FILL('Local')}${SIZES}<span class="fs297-push"></span>${btn('Cancel', 'outline')}${btn(`Fix · ${PRICE.local}`, 'primary')}`));
// 297b · the fix, landed as take 2: the picture without the speck, Before and After over it, filed as any take is
const bBrief = html => swap(html, /<span class="fy-bench__briefline">[^<]*<\/span>/, '<span class="fy-bench__briefline">Local fill · 1 spot · from take 1</span>', 'the brief line');
const bHtml = bBrief(withFixTake(chips(picture(tools(S.picture.html, false), pic(AFTER, WAS_HERE + `<div class="fs297-ab">${seg('Show', [['Before'], ['After']], 'After')}</div>`)), ['TAKE 2', '16:9', 'fix · take 1'])));
// 297c · a take's spot, followed: pressed once on a paused frame, followed through the take, three frames to check
const cHtml = actions(underPlayer(paused(tools(S.take.html, true), pic(BEFORE, CLICKED)), follow('before')),
  bar(`${FILL('Local')}<span class="fs297-push"></span>${btn('Cancel', 'outline')}${btn(`Fix · ${PRICE.local}`, 'primary')}`));
// 297d · from a note: Bench Chat answers with the same fix, as a card that waits for a yes
const dHtml = chat(underPlayer(paused(tools(S.ask.html, true), pic(BEFORE, CLICKED)), follow('before')),
  turnUser(NOTE) + turnArke(ANSWER, fixCard));

export const FRAMES = [
  ['a', 'A picture’s spot, marked', 1360, 850, wrap(aHtml, 'fs297-a')],
  ['b', 'The fix, landed as take 2', 1360, 850, wrap(bHtml, 'fs297-b')],
  ['c', 'A take’s spot, followed', 1360, 850, wrap(cHtml, 'fs297-c')],
  ['d', 'From a note', 1360, 850, wrap(dHtml, 'fs297-d')],
];
export const SAMPLE = { FRAMES_ALL, ON_SCREEN, FOLLOWED, TO_CHECK, PRICE, NOTE };
