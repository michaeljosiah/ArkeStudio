// Turn 294 · the Score's Sound view: the frames. Every screen is the app's own, taken by
// score-sound-294.capture.mjs (the creek's scene page on its Score tab, the Score Read, with Scene tools
// shut and open), and patched here only where the turn changes it: Sound beside Read and Direct, the
// Sound view where the screenplay was, and Arke's turns in the dock. The sample is turn 292's: the creek
// of Na Love or Juju's second chapter, beat 9 and the line before it, nine shots on four set-ups.
import { screens } from './score-sound-294.app.mjs';

export const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
function swap(html, from, to, what) {
  const hit = typeof from === 'string' ? html.includes(from) : from.test(html);
  if (!hit) throw new Error(`the captured page has no ${what}; run score-sound-294.capture.mjs again and look at what changed`);
  if (typeof from === 'string' && html.indexOf(from) !== html.lastIndexOf(from)) throw new Error(`the captured page has more than one ${what}`);
  return html.replace(from, typeof to === 'function' ? to : () => to);
}

// The client's own glyphs (icons.tsx), as the captured markup carries them.
const svg = (paths, px, stroke = '1.75') => `<svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const TICK = svg('<path d="M20 6 9 17l-5-5"></path>', 11, '2.5');
const LEFT = svg('<path d="m15 18-6-6 6-6"></path>', 12);
const RIGHT = svg('<path d="m9 18 6-6-6-6"></path>', 12);
const PLAY = svg('<polygon points="6 3 20 12 6 21 6 3"></polygon>', 12);

// ---------- The sample: the scene as cut, and what Arke spots on it ----------
// The nine shots as turn 292's fixture makes them, each on the set-up letter the built Score gives it.
const SHOTS = [['A', 'c', 4], ['A', 'c', 2], ['B', 'd', 2], ['C', 'e', 6], ['D', 'f', 3], ['B', 'd', 2], ['C', 'e', 1.5], ['D', 'f', 2], ['C', 'e', 2]];
const SEC = SHOTS.reduce((sum, [, , sec]) => sum + sec, 0);
if (SEC !== 24.5) throw new Error('the sample is the 24.5 s the Score says');
const still = poster => `assets/arke-score-292-${poster}.jpg`;
const shotAt = at => { let from = 0; for (const [i, [, poster, sec]] of SHOTS.entries()) { if (at < from + sec) return { n: i + 1, poster }; from += sec; } return { n: SHOTS.length, poster: SHOTS.at(-1)[1] }; };
const PEOPLE = { ade: { name: 'Ade', face: 'assets/juju-ade.jpg', colour: '#2f7fd8' }, ife: { name: 'Ife', face: 'assets/juju-ife.jpg', colour: '#d6336c' } };
// Each line where its words are heard in the takes, as their own sound times them.
const LINES = [
  { who: 'ade', words: 'Nobody has called me that since.', at: 0.6, end: 2.7 },
  { who: 'ife', words: 'Wait.', at: 5.0, end: 5.4 },
  { who: 'ife', words: 'You have something on your lips.', at: 14.4, end: 16.2 },
  { who: 'ife', words: 'More water?', at: 20.8, end: 21.5 },
  { who: 'ade', words: 'No.', at: 22.9, end: 23.2 },
];
// Effects where the picture shows them: the frame a hand, a seat or the bottle moves.
const EFFECTS = [
  { at: 4.3, tag: 'Bottle', what: 'Water bottle lifted from the cup holder', loud: 'Soft', near: 'Close' },
  { at: 6.4, tag: 'Seat', what: 'Leather seat creaks as she leans in', loud: 'Soft', near: 'Close' },
  { at: 17.3, tag: 'Seat', what: 'Leather seat as she sits back', loud: 'Soft', near: 'Close' },
  { at: 19.6, tag: 'Crack', what: 'Plastic bottle cracks in his fist', loud: 'Loud', near: 'Close' },
];
const ROOM = { what: 'Creek at night, through glass', dip: { at: 8.0, end: 13.8, what: 'Falls away' } };
const CUES = LINES.length + EFFECTS.length + 2;
const CRACK = EFFECTS[3];
const pct = sec => (sec / SEC * 100).toFixed(3) + '%';
const secs = sec => `${Number.isInteger(sec) ? sec : sec.toFixed(1)} s`;

// ---------- The Sound view: the cut on its clock, a lane for each kind of sound ----------
const ruler = `<div class="ss294-row ss294-row--ruler"><span class="ss294-label"></span><div class="ss294-track">${[0, 5, 10, 15, 20].map(t => `<span class="ss294-tick fy-mono" style="left:${pct(t)}">${t === 0 ? '0' : t + ' s'}</span>`).join('')}</div></div>`;
let from = 0;
const strip = `<div class="ss294-row ss294-row--strip"><span class="ss294-label"></span><div class="ss294-track">${SHOTS.map(([setup, poster, sec]) => { const shot = `<span class="ss294-shot" style="left:${pct(from)};width:${pct(sec)}"><img alt="" src="${still(poster)}"><b>${setup}</b></span>`; from += sec; return shot; }).join('')}</div></div>`;

// A lane's sound, once a dub is back: a level every tenth of a second, drawn as the Cut draws a clip's.
function wave(lane) {
  const bars = [];
  for (let i = 0; i < SEC * 10; i++) {
    const t = i / 10, wobble = 0.55 + 0.45 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.37));
    let level = 0;
    if (lane === 'room') level = (t >= ROOM.dip.at && t < ROOM.dip.end ? 0.06 : 0.16) * (0.8 + 0.2 * Math.sin(i * 0.9));
    else if (lane === 'effects') for (const e of EFFECTS) { const d = t - e.at; if (d >= 0 && d < 0.5) level = Math.max(level, (e.loud === 'Loud' ? 0.95 : 0.45) * (1 - d / 0.5)); }
    else for (const l of LINES) if (l.who === lane && t >= l.at && t < l.end) level = 0.35 + 0.5 * wobble;
    if (level > 0.02) bars.push(`<rect x="${i}" y="${(50 - level * 48).toFixed(1)}" width="0.7" height="${(level * 96).toFixed(1)}"></rect>`);
  }
  return `<svg class="ss294-wave" viewBox="0 0 ${SEC * 10} 100" preserveAspectRatio="none" aria-hidden="true">${bars.join('')}</svg>`;
}

// state: 'proposed' (Arke's spotting, not yet approved), 'spotted', or 'dubbed' (the dub back and checked).
function board({ state, selected = null }) {
  const dubbed = state === 'dubbed', mark = dubbed ? `<i class="ss294-ok">${TICK}</i>` : '';
  const person = who => {
    const p = PEOPLE[who];
    return `<div class="ss294-row" data-lane="${who}"><span class="ss294-label"><img class="ss294-face" alt="" src="${p.face}" style="--who:${p.colour}">${p.name}</span><div class="ss294-track">${dubbed ? wave(who) : ''}`
      + LINES.filter(l => l.who === who).map((l, i, mine) => { const room = (mine[i + 1]?.at ?? SEC) - l.at;
        return `<span class="ss294-line" title="${esc(l.words)}" style="left:${pct(l.at)};--span:${pct(l.end - l.at)};--room:${pct(room)};--who:${p.colour}">${mark}<span>${esc(l.words)}</span></span>`; }).join('') + '</div></div>';
  };
  const effects = `<div class="ss294-row" data-lane="effects"><span class="ss294-label">Effects</span><div class="ss294-track">${dubbed ? wave('effects') : ''}`
    + EFFECTS.map(e => {
      const late = dubbed && e === CRACK;
      return `<span class="ss294-fx${e === selected ? ' ss294-fx--on' : ''}" style="left:${pct(e.at)}">${late ? `<i class="ss294-moved fy-mono">+3 fr</i>` : mark}${e.tag}</span>`;
    }).join('') + '</div></div>';
  const room = `<div class="ss294-row" data-lane="room"><span class="ss294-label">Room</span><div class="ss294-track">${dubbed ? wave('room') : ''}<span class="ss294-room">${mark}${esc(ROOM.what)}</span>`
    + `<span class="ss294-dip" style="left:${pct(ROOM.dip.at)};width:${pct(ROOM.dip.end - ROOM.dip.at)}">${esc(ROOM.dip.what)}</span></div></div>`;
  const music = `<div class="ss294-row" data-lane="music"><span class="ss294-label">Music</span><div class="ss294-track"><span class="ss294-none">None</span></div></div>`;
  const play = selected ? `<span class="ss294-play" style="--at:${(selected.at / SEC).toFixed(4)}"></span>` : '';
  return `<div class="ss294-board ss294-board--${state}">${ruler}${strip}${person('ade')}${person('ife')}${effects}${room}${music}${play}</div>`;
}

const seg = (label, options, on) => `<div class="ss294-cue__row"><span>${label}</span><div class="fy-sw__layouts ss294-seg" role="group" aria-label="${label}">${options.map(o => `<button type="button" aria-pressed="${o === on}">${o}</button>`).join('')}</div></div>`;
const cuePanel = (cue, heard = null) => {
  const shot = shotAt(cue.at);
  return `<div class="ss294-cue"><img class="ss294-cue__frame" alt="" src="${still(shot.poster)}"><div class="ss294-cue__body">`
    + `<div class="ss294-cue__top"><h3>${esc(cue.what)}</h3><span class="ss294-from">Arke</span></div>`
    + `<div class="ss294-cue__row"><span>At</span><b class="fy-mono">${secs(cue.at)} · shot ${shot.n}</b><button type="button" class="ui-btn ui-btn--outline ui-btn--sm ss294-nudge" aria-label="A frame earlier">${LEFT}</button><button type="button" class="ui-btn ui-btn--outline ui-btn--sm ss294-nudge" aria-label="A frame later">${RIGHT}</button></div>`
    + (heard ? `<div class="ss294-cue__row"><span>Heard</span><b class="fy-mono">${heard}</b><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm">Undo</button></div>` : '')
    + (heard ? '' : seg('Loud', ['Soft', 'Normal', 'Loud'], cue.loud) + seg('Near', ['Close', 'Room', 'Far'], cue.near) + seg('Seen', ['On screen', 'Off'], 'On screen'))
    + `</div></div>`;
};

const head = (right, summary = `${secs(SEC)} · ${SHOTS.length} shots · ${CUES} cues`) => `<div class="ss294-head"><span class="ss294-sum fy-mono">${summary}</span><span class="ss294-push"></span>${right}</div>`;
const dubPress = (text, disabled = false) => `<button type="button" class="ui-btn ui-btn--primary ui-btn--sm"${disabled ? ' disabled data-s-off=""' : ''}>${text}</button>`;
const sound = (inner) => `<section class="fy-score ss294" aria-label="Score" data-view="sound"><p class="fy-score__slug">Ade’s Land Cruiser · night</p>${inner}</section>`;

// ---------- The page: Sound beside Read and Direct, the Sound view in the Score's place ----------
const SCORE_SECTION = html => { const i = html.indexOf('<section class="fy-score"'); if (i < 0) throw new Error('the captured page has no Score'); let depth = 0; const re = /<(\/?)section\b[^>]*>/g; re.lastIndex = i; let m;
  while ((m = re.exec(html))) { depth += m[1] ? -1 : 1; if (depth === 0) return [i, m.index + m[0].length]; } throw new Error('the Score section does not close'); };
const VIEWS = '<div class="fy-sw__layouts" role="group" aria-label="Score view"><button type="button" aria-pressed="true">Read</button><button type="button" aria-pressed="false">Direct</button></div>';
const SOUND_ON = '<div class="fy-sw__layouts" role="group" aria-label="Score view"><button type="button" aria-pressed="false">Read</button><button type="button" aria-pressed="false">Direct</button><button type="button" aria-pressed="true">Sound</button></div>';
const page = (html, view, { open = false } = {}) => {
  html = swap(html, VIEWS, SOUND_ON, 'Read and Direct');
  // Scene tools, open. The master's runtime draws every <details> shut whatever its open says, so the open
  // one is drawn as the box it is when open: the capture's own open mark (data-s-open) keeps its rules, and
  // the summary keeps the open marker it shows.
  if (open) {
    html = swap(html, /<details class="fy-sw__options" data-s-open="">([\s\S]*?)<\/details>/, (whole, inner) => `<div class="fy-sw__options" data-s-open="">${inner.replace('<summary>', '<summary class="ss294-open">')}</div>`, 'Scene tools, open');
  }
  const [a, b] = SCORE_SECTION(html);
  return html.slice(0, a) + view + html.slice(b);
};

// ---------- Arke in the dock ----------
const turnUser = text => `<div class="fy-chat__turn fy-chat__turn--user"><div class="fy-chat__bubble">${esc(text)}</div></div>`;
const turnArke = (text, card = '') => `<div class="fy-chat__turn fy-chat__turn--studio fy-chat__turn--action"><div class="fy-chat__bubble">${esc(text)}</div>${card}</div>`;
const card = ({ title, status, statusText, lines, extra = '', actions = true }) => `<article class="fy-actioncard" data-status="${status}"><div class="fy-actioncard__head"><div><h3>${esc(title)}</h3></div><span class="fy-actioncard__status">${statusText}</span></div>`
  + `<div class="fy-actioncard__body">${lines.map(([k, v]) => `<div class="fy-actioncard__line"><strong>${k}</strong><span>${esc(v)}</span></div>`).join('')}${extra}</div>`
  + (actions ? `<div class="fy-actioncard__actions"><button type="button" class="ui-btn ui-btn--primary ui-btn--default">Approve</button><button type="button" class="ui-btn ui-btn--ghost ui-btn--default">Not now</button></div>` : '') + `</article>`;
const dock = (html, turns) => swap(html, '<div class="fy-bubble--gate">Nothing written with Arke for scene 4 yet.</div>', turns, 'the empty dock');

const SPOT_ASK = turnUser('Spot the sound for the creek.');
const SPOT_LINES = [['Lines', `${LINES.length}`], ['Effects', `${EFFECTS.length}`], ['Room', '1 · 1 dip'], ['Music', 'None']];
const SPOTTED = 'Spotted on the cut. The crack is on his hand at 19.6 s.';
const spotCard = (status, statusText) => card({ title: 'Spot scene 4', status, statusText, lines: SPOT_LINES, actions: status === 'pending' });
const DUB_COST = '$0.30';
// What Seed Audio is told: made from the cues by code, never written by hand (rule 7).
const PROMPT = [
  'Re-perform the lines in time with the picture.',
  'Ade, reference 1; Ife, reference 2. Nigerian English, quiet, in a parked car.',
  '0.6 Ade: “Nobody has called me that since.”',
  '4.3 water bottle lifted from the cup holder, soft, close.',
  '5.0 Ife: “Wait.”',
  '6.4 leather seat creaks as she leans in, soft.',
  '…',
  'Room: creek at night, through glass. No music.',
].join('\n');
const dubCard = (status, statusText) => card({ title: 'Dub scene 4', status, statusText, actions: status === 'pending',
  lines: [['Picture', `The cut · ${secs(SEC)}`], ['Voices', 'Ade · Ife'], ['Cues', `${LINES.length} lines · ${EFFECTS.length} effects · room`], ['Music', 'None'], ['Cost', DUB_COST]],
  extra: status === 'pending' ? `<div class="ss294-prompt"><span class="ss294-open">Prompt</span><pre class="fy-mono">${esc(PROMPT)}</pre></div>` : '' });

// ---------- The frames ----------
const S = screens;
const wrap = (html, cls) => `<div class="app294 ss294-frame ${cls}">${html}</div>`;

// 294a · Arke's spotting, proposed: every cue on the cut, waiting for a yes
const aHtml = dock(page(S.tools.html, sound(head(dubPress('Dub scene', true)) + board({ state: 'proposed' })), { open: true }),
  SPOT_ASK + turnArke(SPOTTED, spotCard('pending', 'Needs your decision')));
// 294b · a cue open: the frame it sits on, when, how loud, how near, seen or not
const bHtml = dock(page(S.score.html, sound(head(dubPress(`Dub scene · ${DUB_COST}`)) + board({ state: 'spotted', selected: CRACK }) + cuePanel(CRACK))),
  SPOT_ASK + turnArke(SPOTTED, spotCard('completed', 'Done')));
// 294c · the dub, priced: what is sent and what it costs, the prompt one press away
const cHtml = dock(page(S.score.html, sound(head(dubPress(`Dub scene · ${DUB_COST}`, true)) + board({ state: 'spotted' }))),
  turnArke('One dub for the whole scene.', dubCard('pending', 'Needs your decision')));
// 294d · the dub back, split and checked: a lane's sound under its cues, one effect moved onto its frame
const AB = '<div class="fy-sw__layouts ss294-ab" role="group" aria-label="Listen to"><button type="button" aria-pressed="true">Dub</button><button type="button" aria-pressed="false">Original</button></div>';
const dHtml = dock(page(S.score.html, sound(head(`${AB}<button type="button" class="ui-btn ui-btn--outline ui-btn--sm ss294-watch">${PLAY}Watch</button>${dubPress('Lay on Cut')}`, `${secs(SEC)} · ${CUES} of ${CUES} cues heard`) + board({ state: 'dubbed', selected: CRACK }) + cuePanel(CRACK, '3 frames late · moved to 19.6 s'))),
  turnArke(`Dub back. ${LINES.length} of ${LINES.length} lines, both voices right. The crack was 3 frames late; I moved it onto his hand.`, dubCard('completed', 'Done')));

export const FRAMES = [
  ['a', 'Arke spots the scene', 1360, 850, wrap(aHtml, 'ss294-a')],
  ['b', 'A cue, open', 1360, 850, wrap(bHtml, 'ss294-b')],
  ['c', 'The dub, priced', 1360, 850, wrap(cHtml, 'ss294-c')],
  ['d', 'The dub back, checked', 1360, 850, wrap(dHtml, 'ss294-d')],
];
export const SAMPLE = { SEC, CUES, LINES, EFFECTS, DUB_COST };
