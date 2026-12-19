// Turn 298 · A film to Arke Player: the frames. Every screen is the app's own, taken by
// film-player-298.capture.mjs (a film's Publish page, a book's Publish page with its Arke Player sheet
// open, and the film's Publish page with Builder Chat open), and patched here only where the turn
// changes it: an Arke Player card on a film's Publish page, the sheet that makes an episode's package
// from what the production already holds, the package made, and Arke making it from a note. The sample
// is Episode 1 of Na Love or Juju: The Film as published to Arke Player on 19 December 2026 by script:
// its chapter stills are frames of the episode, its covers the ones the Player list carries
// (design-system/assets/film-player-298-*).
import { screens } from './film-player-298.app.mjs';

export const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
function swap(html, from, to, what) {
  const hit = typeof from === 'string' ? html.includes(from) : from.test(html);
  if (!hit) throw new Error(`the captured page has no ${what}; run film-player-298.capture.mjs again and look at what changed`);
  if (typeof from === 'string' && html.indexOf(from) !== html.lastIndexOf(from)) throw new Error(`the captured page has more than one ${what}`);
  return html.replace(from, typeof to === 'function' ? to : () => to);
}

// The client's glyphs as the captured markup carries them (audiobook-video.tsx's Check and Folder).
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>';
const FOLDER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h6l2 2h10v10H3z"></path></svg>';

// ---------- The sample ----------
// Episode 1 as published on 19 December 2026: 28:52 (41,583 frames at 24 fps), its chapters starting on
// the frames the master was measured at, its titles from 2:08 to 3:10, its package 599.7 MB.
const EPISODE = { title: 'Episode 1', length: '28:52', size: '599.7 MB', estimate: '~600 MB', exported: '19 Dec', master: '1.2 GB' };
const CHAPTERS = [
  { title: 'Prelude', at: '0:00', still: 'assets/film-player-298-prelude.jpg' },
  { title: 'Gold on Gold', at: '3:10', still: 'assets/film-player-298-gold.jpg' },
  { title: 'Suya at Midnight', at: '11:14', still: 'assets/film-player-298-suya.jpg' },
  { title: 'Ofada for Two', at: '19:27', still: 'assets/film-player-298-ofada.jpg' },
];
const CAST = [['Ife', 'assets/juju-ife.jpg'], ['Ade', 'assets/juju-ade.jpg'], ['Tunde', 'assets/juju-tunde.jpg'], ['Nkechi', 'assets/juju-nkechi.jpg'], ['Musa', 'assets/juju-musa.jpg']];
const WIDE = 'assets/film-player-298-wide.jpg', TALL = 'assets/film-player-298-tall.jpg';
const FILE = 'na-love-or-juju-episode-1-film-2026-12-19.zip';
const SHA = '62173a60399c9dd92ea0a5d2400088d258d1073b6f4ef8fc3fa880167b76f461';
const NOTE = 'Put Episode 1 on Arke Player.';

// ---------- The film's page, as an episode cut in Arke would show it ----------
// The capture's film is the client tests' sample, a 10 s cut; the sample's own lengths are written in.
const film = html => swap(swap(swap(html,
  '<div class="fy-prodrail__switchsub">video · 4s cut</div>', `<div class="fy-prodrail__switchsub">video · ${EPISODE.length} cut</div>`, 'the switcher’s line'),
  '<span class="fy-prodrail__label">Cut</span><span class="fy-prodrail__count">10s</span>', `<span class="fy-prodrail__label">Cut</span><span class="fy-prodrail__count">${EPISODE.length}</span>`, 'the Cut’s count'),
  '<span>2 clips in the cut</span>', `<span>${EPISODE.title} · ${EPISODE.length}</span>`, 'the Film card’s fact');
// The sample's cut has a shot with no picture, so its playable edition is held; Episode 1's is not.
const PLAYABLE_HELD = /<p class="fy-publish-out__state"><i class="fy-publish-out__dot fy-publish-out__dot--held" aria-hidden="true"><\/i><b>Blocked · 1<\/b><\/p><div class="fy-publish-out__block">[\s\S]*?<\/div>/;
const playable = html => swap(html, PLAYABLE_HELD,
  `<p class="fy-publish-out__state"><i class="fy-publish-out__dot fy-publish-out__dot--ok" aria-hidden="true"></i><b>Ready</b><span>${EPISODE.title}</span></p>`, 'the playable edition’s hold');
// The new card, first, as a book's, a comic's and a story's Arke Player card is: the plate, its primary press.
const CARD = `<section class="fy-publish-out"><img class="fy-publish-out__plate" alt="" src="assets/publish-player.webp"><div class="fy-publish-out__copy"><h2 class="fy-publish-out__name">Arke Player</h2><p class="fy-publish-out__formats">package · episode</p>`
  + `<p class="fy-publish-out__state"><i class="fy-publish-out__dot fy-publish-out__dot--ok" aria-hidden="true"></i><b>Ready</b><span>${EPISODE.title} · ${CHAPTERS.length} chapters</span></p></div>`
  + `<button type="button" class="ui-btn ui-btn--primary ui-btn--sm">Make package</button></section>`;
const card = html => swap(swap(html, '<div class="fy-publish-outs"><section class="fy-publish-out">', `<div class="fy-publish-outs">${CARD}<section class="fy-publish-out">`, 'the first card'),
  '<span class="fy-h1row__meta">2 outputs</span>', '<span class="fy-h1row__meta">3 outputs</span>', 'the outputs count');
// Made lists the film the Cut exported: it is what the package carries.
const MADE = `<div class="fy-publish-made__head"><h2>Made</h2><span class="fy-h1row__meta">1</span></div><div class="fy-publish-made__rows"><div class="fy-publish-made__row"><b class="fy-publish-made__kind">Film</b>`
  + `<div class="fy-publish-made__what"><span>${EPISODE.title}</span><i>H.264 · 1080p · ${EPISODE.length}</i></div><span class="fy-publish-made__m">${EPISODE.exported}</span><span class="fy-publish-made__m fy-publish-made__size">${EPISODE.master}</span>`
  + `<span class="fy-publish-made__line">${EPISODE.exported} · ${EPISODE.master}</span><span class="fy-publish-made__acts"><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm">Show</button></span></div></div>`;
const made = html => swap(html, '<div class="fy-publish-made__head"><h2>Made</h2></div><p class="fy-publish-made__empty" aria-busy="true">…</p>', MADE, 'the Made list');
const page = html => made(card(playable(film(html))));

// ---------- The sheet, over the film's page ----------
// The book's sheet as Publish opened it: its chrome and its foot are kept, its rows are the film's.
const SHEET = (() => { const s = screens.sheet.html; const at = s.indexOf('<div class="app298-backdrop"'); if (at < 0) throw new Error('the captured sheet has no backdrop'); return s.slice(at); })();
const opt = (label, middle, tail, top = false) => `<div class="fy-abv-opt${top ? ' fy-abv-opt--top' : ''}"><b>${label}</b>${middle}<span class="grow"></span>${tail ? `<i>${tail}</i>` : ''}</div>`;
const chapters = `<div class="fp298-chs">${CHAPTERS.map(c => `<div class="fp298-ch"><img alt="" src="${c.still}"><span class="t">${esc(c.title)}</span><span class="fp298-at">${c.at}</span></div>`).join('')}</div>`;
const faces = `<span class="fp298-faces">${CAST.map(([, src]) => `<img alt="" src="${src}">`).join('')}</span><span>${CAST.map(([name]) => name).join(' · ')}</span>`;
const covers = `<span class="fp298-covers"><img class="w" alt="" src="${WIDE}"><img class="t" alt="" src="${TALL}"></span>`;
const ROWS = `<div class="fy-abv-sub">${EPISODE.title} · ${EPISODE.length} · ${CHAPTERS.length} chapters</div><div class="fy-abv-opts">`
  + opt('Episode', `<span>${EPISODE.title}</span>`, 'Na Love or Juju · 1 of 1')
  + opt('Film', `<span>From the Cut · ${EPISODE.length}</span>`, `exported ${EPISODE.exported}`)
  + opt('Chapters', chapters, 'from the book', true)
  + opt('Titles', '<span>2:08 – 3:10</span>', 'Skip titles')
  + opt('Book', '<span>Na Love or Juju · to chapter 3</span>', 'read on')
  + opt('Cast', faces, '')
  + opt('Covers', covers, 'Wide · Tall')
  + opt('Edition', '<span class="fy-abv-field">19 Dec 2026</span>', '')
  + `</div><div class="fy-abv-est"><b>${EPISODE.estimate} · ~3 min on this machine</b><span class="m">the film · ${CHAPTERS.length} chapters · 6 pictures</span></div>`;
const BOOK_ROWS = /<div class="fy-abv-sheet">[\s\S]*?<\/div><\/div><\/div><footer/;
const sheet = (rows, foot, subtitle) => swap(swap(swap(SHEET,
  '<p>Na Love or Juju</p>', `<p>${esc(subtitle)}</p>`, 'the sheet’s subtitle'),
  BOOK_ROWS, `<div class="fy-abv-sheet">${rows}</div></div><footer`, 'the book’s rows'),
  /<div class="fy-abv-foot">[\s\S]*?<\/div><\/footer>/, `<div class="fy-abv-foot">${foot}</div></footer>`, 'the sheet’s foot');
const FOOT = '<span class="grow"></span><button type="button" class="fy-abv-btn">Cancel</button><button type="button" class="fy-abv-btn pri">Make package</button>';
const DONE = '<span class="grow"></span><button type="button" class="fy-abv-btn pri">Done</button>';
const MADE_BLOCK = `<div class="fy-abv-made"><div class="fy-abv-est"><b>1 package · ${EPISODE.size}</b><span class="m">exports/${FILE}</span></div>`
  + `<div class="fy-abv-file"><img alt="" src="${WIDE}"><div><div>${FILE}</div><div class="m">Film · ${EPISODE.length} · ${CHAPTERS.length} chapters · ${EPISODE.size}</div></div><span></span></div>`
  + `<div class="fy-abv-sha"><b>SHA-256</b><code>${SHA}</code><button type="button" class="fy-abv-btn">Copy</button></div>`
  + `<div class="fy-abv-back">${CHECK}<b>Read back</b><span>8 files · plays to ${EPISODE.length} · ${CHAPTERS.length} chapters on their frames</span></div>`
  + `<div class="fy-abv-acts"><button type="button" class="fy-abv-btn">${FOLDER}Show in folder</button><button type="button" class="fy-abv-btn">Make again</button></div>`
  + `<details class="fy-creator-publishing"><summary>Submit to Arke Player</summary></details></div>`;

// ---------- Arke, from a note ----------
// The capture's fixture has no harness, so the dock says so; a Studio with one says nothing there.
const NOTICE = /<div class="fy-set__note" role="status">OpenCode is not configured <button type="button" class="fy-set__link">Retry models<\/button><\/div>/;
const turnUser = text => `<div class="fy-chat__turn fy-chat__turn--user"><div class="fy-chat__bubble">${esc(text)}</div></div>`;
const turnArke = (text, inner = '') => `<div class="fy-chat__turn fy-chat__turn--studio fy-chat__turn--action"><div class="fy-chat__bubble">${esc(text)}</div>${inner}</div>`;
const actionCard = ({ title, status, statusText, lines, extra = '', actions }) => `<article class="fy-actioncard" data-status="${status}"><div class="fy-actioncard__head"><div><h3>${esc(title)}</h3></div><span class="fy-actioncard__status">${statusText}</span></div>`
  + `<div class="fy-actioncard__body">${extra}${lines.map(([k, v]) => `<div class="fy-actioncard__line"><strong>${k}</strong><span>${esc(v)}</span></div>`).join('')}</div>`
  + (actions ? `<div class="fy-actioncard__actions">${actions}</div>` : '') + `</article>`;
const strip = `<div class="fp298-strip">${CHAPTERS.map(c => `<span><img alt="" src="${c.still}"><b>${c.at}</b></span>`).join('')}</div>`;
const askCard = actionCard({ title: `Arke Player · ${EPISODE.title}`, status: 'pending', statusText: 'Needs your decision', extra: strip,
  lines: [['Film', `${EPISODE.length} · from the Cut`], ['Chapters', `${CHAPTERS.length} · from the book`], ['Series', 'Na Love or Juju · Episode 1'], ['Package', `${EPISODE.estimate} · free`]],
  actions: '<button type="button" class="ui-btn ui-btn--primary ui-btn--default">Make package</button><button type="button" class="ui-btn ui-btn--ghost ui-btn--default">Not now</button>' });
const chat = (html, turns) => swap(swap(html, '<div class="fy-bubble--gate">Start this conversation with Arke.</div>', turns, 'the empty Builder Chat'), NOTICE, '', 'the harness notice');

// ---------- The frames ----------
const S = screens;
const wrap = (html, cls) => `<div class="app298 fp298-frame ${cls}">${html}</div>`;
const SUB = 'Na Love or Juju: The Film · Episode 1';

// 298a · a film's Publish page with its Arke Player card, first, as every other kind's is
const aHtml = page(S.publish.html);
// 298b · the sheet: the episode's package, every row read from the production, nothing to fill in
const bHtml = page(S.publish.html) + sheet(ROWS, FOOT, SUB);
// 298c · made: the block every kind shows, its read-back saying the chapters landed on their frames
const cHtml = page(S.publish.html) + sheet(MADE_BLOCK, DONE, `${SUB} · made 09:14`);
// 298d · from a note: Builder Chat answers with the same package, as a card that waits for a yes
const dHtml = chat(page(S.ask.html), turnUser(NOTE) + turnArke(`${EPISODE.title}, from the Cut.`, askCard));

export const FRAMES = [
  ['a', 'Arke Player on a film’s Publish page', 1360, 850, wrap(aHtml, 'fp298-a')],
  ['b', 'The episode’s package, read from the production', 1360, 850, wrap(bHtml, 'fp298-b')],
  ['c', 'Made', 1360, 850, wrap(cHtml, 'fp298-c')],
  ['d', 'From a note', 1360, 850, wrap(dHtml, 'fp298-d')],
];
export const SAMPLE = { EPISODE, CHAPTERS, NOTE };
