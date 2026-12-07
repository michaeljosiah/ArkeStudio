// Turn 292 · Arke Score, drawn. Each frame is a screen the app shows today (arke-score-292.app.mjs, taken by
// arke-score-292.capture.mjs), with the Score put where turn 291 places it: a tab of the scene page beside
// Storyboard, its Read and Direct views where the storyboard's rows were, Arke's card in the scene's dock, and
// the take's prompt on the bench. Everything outside the Score is the app's own markup, untouched; the Score's
// parts are the turn's, styled in arke-score-292.css through the tokens.
//
// Second draw (the owner, 2026-12-07: "more visual and less text heavy … modern, visually stunning with complexity
// available when needed but mostly driven by the agent"). The first draw set every stave as a labelled sentence.
// This one shows what can be shown: the beat on a clock, the cut as a filmstrip of its set-ups' pictures, each
// line a block in its speaker's colour, where each person looks as marks on the clock, the sound as a lane, the
// locks as icons. A line's staves open when the line is chosen, and the prompt opens on Show prompt.
import { screens } from './arke-score-292.app.mjs';

export const esc = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// One replacement that must find its place exactly once: a captured screen that has moved fails here, loudly.
const once = (html, find, put, what) => {
  const at = html.indexOf(find);
  if (at < 0 || html.indexOf(find, at + 1) >= 0) throw new Error(`${what}: ${at < 0 ? 'not found' : 'found twice'}`);
  return html.slice(0, at) + (typeof put === 'function' ? put(find) : put) + html.slice(at + find.length);
};
// A region from its opening text to the close that balances it (a tag with nested tags of the same name).
const region = (html, open, tag) => {
  const start = html.indexOf(open);
  if (start < 0) throw new Error(`no ${open}`);
  let depth = 0, i = start;
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'g');
  re.lastIndex = start;
  for (let m; (m = re.exec(html));) { depth += m[1] ? -1 : 1; if (depth === 0) { i = re.lastIndex; break; } }
  return [start, i];
};
const swap = (html, open, tag, put) => { const [a, b] = region(html, open, tag); return html.slice(0, a) + put + html.slice(b); };

// ---------- Icons: lucide, at the client's stroke (components/icons.tsx draws the same set) ----------
const icon = (paths, size = 14) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const I = {
  car: '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"></path><circle cx="7" cy="17" r="2"></circle><path d="M9 17h6"></path><circle cx="17" cy="17" r="2"></circle>',
  waves: '<path d="M2 6c.6.5 1.2 1 2.5 1C7 7 7 5 9.5 5c2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"></path><path d="M2 12c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"></path><path d="M2 18c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"></path>',
  bulb: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"></path><path d="M9 18h6"></path><path d="M10 22h4"></path>',
  hand: '<path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2"></path><path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2"></path><path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8"></path><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"></path>',
  eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"></path><circle cx="12" cy="12" r="3"></circle>',
  sound: '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"></path><path d="M16 9a5 5 0 0 1 0 6"></path>',
  film: '<rect width="18" height="18" x="3" y="3" rx="2"></rect><path d="M7 3v18"></path><path d="M3 7.5h4"></path><path d="M3 12h18"></path><path d="M3 16.5h4"></path><path d="M17 3v18"></path><path d="M17 7.5h4"></path><path d="M17 16.5h4"></path>',
  pulse: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"></path>',
  ban: '<circle cx="12" cy="12" r="10"></circle><path d="m4.9 4.9 14.2 14.2"></path>',
  quote: '<path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"></path><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"></path>',
  spark: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"></path>',
  down: '<path d="m6 9 6 6 6-6"></path>',
};

// ---------- The beat, as turn 291's notes score it, on its clock ----------

const SEC = 12;
const at = (start, end) => `left:${(start / SEC * 100).toFixed(2)}%;width:${((end - start) / SEC * 100).toFixed(2)}%`;
const STILL = { C: 'assets/arke-score-292-c.jpg', D: 'assets/arke-score-292-d.jpg', E: 'assets/arke-score-292-e.jpg', F: 'assets/arke-score-292-f.jpg' };
const SETUP = { C: 'Two-shot', D: 'Her thumb', E: 'Ade', F: 'Ife' };
// The cut: the set-up each stretch of the clock is seen from, in the order the beat is cut.
const CUT = [['C', 0, 1.6], ['D', 1.6, 3.4], ['E', 3.4, 4.4], ['F', 4.4, 6.2], ['D', 6.2, 7.4], ['E', 7.4, 8.6], ['F', 8.6, 10.4], ['E', 10.4, 12]];
// Words and action on the clock: [who (null for action), text, start, end, chosen].
const WORDS = [
  [null, 'reaches', 0, 0.8], ['ife', 'Wait.', 0.9, 1.5, true], [null, 'thumb across his lip', 1.6, 3.4], ['ife', 'You have something on your lips.', 4.5, 6.1],
  [null, 'thumb to her mouth', 6.2, 7.6], [null, 'bottle cracks', 7.9, 8.5, false, true], ['ife', 'More water?', 9.2, 10.1], ['ade', 'No.', 10.7, 11.3],
];
// Where each person looks: [target, start, end, a glance].
const EYES = {
  ife: [['his mouth', 0.8, 3.0], ['his eyes', 3.0, 3.4, true], ['her thumb', 3.4, 6.1], ['the paper', 6.2, 9.0], ['bottle', 9.2, 10.1], ['the creek', 10.5, 12]],
  ade: [['bottle', 0, 0.9], ['her face', 0.9, 1.6], ['her hand', 1.6, 3.0], ['her face', 3.0, 4.5], ['her thumb', 4.5, 6.2], ['her', 6.2, 10.6], ['windscreen', 10.6, 12]],
};
const PEOPLE = {
  ife: { name: 'Ife', photo: 'assets/juju-ife.jpg', want: 'see what he does', hide: 'she means it' },
  ade: { name: 'Ade', photo: 'assets/juju-ade.jpg', want: 'for it not to stop', hide: 'everything' },
};
const INTENT = 'A moment of seduction. The camera raises the tension. Ade curious, slightly surprised, subtle. Ife seductive but not obvious: not staring into his eyes, just a slight glance.';
const LOCKS = [[I.car, 'Parked · engine off'], [I.waves, 'Creek on her side'], [I.bulb, 'Roof light, even'], [I.hand, 'Bangles · paper · bottle']];
const NOT = ['Holding his eyes', 'Bitten lip', 'Slow smile', 'Look to camera', 'Leaning in', 'Slow motion'];

const face = (who, size = 26) => `<img class="sc292-face sc292-face--${who}" alt="${PEOPLE[who].name}" src="${PEOPLE[who].photo}" style="width:${size}px;height:${size}px">`;
const ruler = `<div class="sc292-ruler">${Array.from({ length: SEC / 2 + 1 }, (_, i) => `<span style="left:${(i * 2 / SEC * 100).toFixed(2)}%">${i * 2}s</span>`).join('')}</div>`;

// The beat's head: its number and name, its turn, its feel, its tempo and its length; then each person, face first.
const beatHead = ({ proposed }) => `<div class="sc292-head">
<div class="sc292-headline"><span class="sc292-num">9</span><strong class="sc292-name">Wait.</strong><span class="sc292-turnchip">talk <span aria-hidden="true">→</span> touch</span>
<span class="sc292-feel">${icon(I.pulse)}Held breath</span><span class="sc292-tempo" title="Tempo"><i data-on></i><i></i><i></i><i></i>Slow</span><span class="fy-mono sc292-len">12 s</span>${proposed ? `<span class="fy-takechip sc292-proposed">${icon(I.spark, 12)}Proposed · Arke</span>` : ''}</div>
<div class="sc292-people">${['ife', 'ade'].map(who => `<div class="sc292-person">${face(who, 30)}<div><b>${PEOPLE[who].name}</b><span class="sc292-want">wants <em>${esc(PEOPLE[who].want)}</em></span><span class="sc292-hide">hides <em>${esc(PEOPLE[who].hide)}</em></span></div></div>`).join('')}
<div class="sc292-person sc292-tell">${icon(I.spark, 16)}<div><b>Tell</b><span class="sc292-want"><em>the bottle cracks</em></span></div></div></div>
</div>`;

const lanes = ({ proposed }) => `<div class="sc292-score"${proposed ? ' data-proposed="true"' : ''}>
<div class="sc292-lane sc292-lane--ruler"><span class="sc292-lanelabel"></span><div class="sc292-track">${ruler}</div></div>
<div class="sc292-lane sc292-lane--cut"><span class="sc292-lanelabel">${icon(I.film)}Cut</span><div class="sc292-track">${CUT.map(([k, s, e]) => `<span class="sc292-clip" style="${at(s, e)}"><img alt="" src="${STILL[k]}"><b>${k}</b></span>`).join('')}</div></div>
<div class="sc292-lane sc292-lane--words"><span class="sc292-lanelabel">Lines</span><div class="sc292-track">${WORDS.map(([who, text, s, e, chosen, tell]) => `<span class="sc292-block${who ? ` sc292-block--${who}` : ' sc292-block--act'}${chosen ? ' sc292-block--chosen' : ''}${tell ? ' sc292-block--tell' : ''}" style="${at(s, e)}">${esc(text)}</span>`).join('')}</div></div>
${['ife', 'ade'].map(who => `<div class="sc292-lane sc292-lane--eyes sc292-lane--${who}"><span class="sc292-lanelabel">${face(who, 18)}${icon(I.eye, 13)}</span><div class="sc292-track">${EYES[who].map(([target, s, e, glance]) => glance
  // A glance is a mark above the line, at its moment; the line under it is the look's colour at full strength.
  ? `<span class="sc292-gaze sc292-gaze--${who} sc292-gaze--glance" style="${at(s, e)}"></span><span class="sc292-glancemark" style="left:${(((s + e) / 2) / SEC * 100).toFixed(2)}%">↑ ${esc(target)}</span>`
  // A look under a second long keeps its line and gives up its label: the label would sit on the next.
  : `<span class="sc292-gaze sc292-gaze--${who}" style="${at(s, e)}">${e - s >= 1 ? esc(target) : ''}</span>`).join('')}</div></div>`).join('')}
<div class="sc292-lane sc292-lane--sound"><span class="sc292-lanelabel">${icon(I.sound)}Sound</span><div class="sc292-track"><span class="sc292-bed" style="${at(0, 12)}">engine ticking · water on stones</span><span class="sc292-cue" style="left:${(0.9 / SEC * 100).toFixed(2)}%">close</span><span class="sc292-cue" style="left:${(8.1 / SEC * 100).toFixed(2)}%">crack</span></div></div>
</div>`;

// The chosen line opens its staves: the one place a line's direction is read as words.
const chosen = `<div class="sc292-detail"><div class="sc292-detailhead">${face('ife', 28)}<div><span class="sc292-detailwho">Ife · C · 0.9 s</span><span class="sc292-detailwords">Wait.</span></div></div>
<dl class="sc292-staves"><dt>Playing</dt><dd>To stop him; to claim the moment</dd><dt>Body</dt><dd>Low, nearly under her breath; her hand comes up before he understands</dd><dt>Eyes</dt><dd><span class="sc292-look">On his mouth, not his eyes</span></dd><dt>Listener</dt><dd>He stops mid-reach, the bottle half out; <span class="sc292-look">his eyes to her face</span></dd></dl></div>`;

const foot = `<div class="sc292-foot">${LOCKS.map(([svg, text]) => `<span class="sc292-lock">${icon(svg)}${esc(text)}</span>`).join('')}<span class="sc292-footgap"></span>${NOT.map(text => `<span class="sc292-not">${icon(I.ban, 12)}${esc(text)}</span>`).join('')}</div>`;

const intentCard = ({ open }) => `<div class="sc292-intent${open ? ' sc292-intent--open' : ''}">${icon(I.quote, 16)}<q>${esc(INTENT)}</q></div>`;

const direct = ({ proposed = false } = {}) => `<div class="sc292-pane sc292-direct">
${beatHead({ proposed })}
${intentCard({ open: proposed })}
${lanes({ proposed })}
${chosen}
${foot}
</div>`;

// Read: the Score as a screenplay, each line beside a picture of the set-up it plays on.
const sayRead = (setup, who, words) => `<div class="sc292-rline"><img class="sc292-thumb" alt="" src="${STILL[setup]}"><div>${who ? `<p class="sc292-who">${esc(who)}</p><p class="sc292-words">${esc(words)}</p>` : `<p class="sc292-act">${esc(words)}</p>`}</div></div>`;
const beatRule = (n, name, turn, feel, cut) => `<div class="sc292-beat"><span class="sc292-num">${n}</span><strong>${esc(name)}</strong><span class="sc292-turnchip">${turn}</span><span class="sc292-feel">${icon(I.pulse)}${esc(feel)}</span><span class="sc292-strip">${cut.map(k => `<img alt="" src="${STILL[k]}">`).join('')}</span></div>`;
const READ = `<div class="sc292-pane sc292-read">
<p class="sc292-slug">Int. Ade’s Land Cruiser · Five Cowries Creek · night</p>
${beatRule(8, 'His father', 'jokes <span aria-hidden="true">→</span> grief', 'Quiet', ['C', 'E', 'F', 'C'])}
${sayRead('F', 'Ife', 'Oh. I’m sorry.')}
${sayRead('E', 'Ade', 'It was a long time ago.')}
${sayRead('C', 'Ade', 'Nobody has called me that since.')}
${beatRule(9, 'Wait.', 'talk <span aria-hidden="true">→</span> touch', 'Held breath', CUT.map(([k]) => k))}
${sayRead('C', 'Ife', 'Wait.')}
${sayRead('D', null, 'Her thumb touches the corner of his mouth and moves slowly, with almost no pressure, across his lower lip.')}
${sayRead('F', 'Ife', 'You have something on your lips.')}
${sayRead('E', null, 'She puts her thumb in her mouth. His hand tightens on the bottle until the plastic cracks.')}
</div>`;

// ---------- The scene page with the Score in it ----------

const STORYBOARD_ON = '<button type="button" role="radio" aria-checked="true" class="fy-sw__tab" data-on="true">Storyboard</button>';
const scenePage = ({ view, body, scroll = 0, dock = null }) => {
  let html = screens.scene.html;
  html = once(html, STORYBOARD_ON, '<button type="button" role="radio" aria-checked="true" class="fy-sw__tab" data-on="true">Score</button><button type="button" role="radio" aria-checked="false" class="fy-sw__tab">Storyboard</button>', 'the Storyboard tab');
  // The Storyboard's own controls give way to the Score's: its version and its two views, in the layouts control's markup.
  const [a] = region(html, '<span class="fy-sw__coverage">', 'span');
  const [, b] = region(html, '<div class="fy-sw__layouts"', 'div');
  html = html.slice(0, a) + `<span class="fy-mono sc292-meta">v14 · 11 beats · 4 set-ups</span><div class="fy-sw__layouts" role="group" aria-label="Score view"><button type="button" aria-pressed="${view === 'read'}">Read</button><button type="button" aria-pressed="${view === 'direct'}">Direct</button></div>` + html.slice(b);
  html = swap(html, '<ol class="fy-swrows"', 'ol', body);
  // Scrolled: the scene's head has gone up past the titlebar, as it does when the page is scrolled.
  if (scroll) html = once(html, '<header class="fy-sw__head">', `<header class="fy-sw__head" style="margin-top:-${scroll}px">`, 'the scene head');
  if (dock) {
    html = once(html, '<div class="fy-bubble--gate">Nothing written with Arke for scene 4 yet.</div>', dock, 'the empty dock');
    html = swap(html, '<div class="fy-arke__prompts">', 'div', '');
  }
  return html;
};

// Arke's card: the beat it scored, as pictures first (the cut's set-ups), then what it decided, in a word or two each.
const DOCK = `<div class="fy-chat__turn fy-chat__turn--user"><div class="fy-chat__bubble">Make beat 9 a moment of seduction. Ade curious, slightly surprised, subtle. Ife seductive but not obvious: no staring, just a slight glance.</div></div>
<div class="fy-chat__turn fy-chat__turn--studio fy-chat__turn--action"><div class="fy-chat__bubble">Scored. One glance, on the stroke; he lets it show only in his eyes. Four set-ups so the cut can place it.</div>
<article class="fy-actioncard" data-status="pending"><div class="fy-actioncard__head"><div><h3>Score beat 9</h3></div><span class="fy-actioncard__status">Needs your decision</span></div>
<div class="sc292-cardstrip">${['C', 'D', 'E', 'F'].map(k => `<span><img alt="" src="${STILL[k]}"><b>${k}</b></span>`).join('')}</div>
<div class="fy-actioncard__body">${[['Turn', 'talk → touch'], ['Feel', 'held breath'], ['Looks', '9 named · 1 glance'], ['Not', '6']].map(([k, v]) => `<div class="fy-actioncard__line"><strong>${k}</strong><span>${esc(v)}</span></div>`).join('')}</div><div class="fy-actioncard__actions"><button type="button" class="ui-btn ui-btn--primary ui-btn--default">Approve</button><button type="button" class="ui-btn ui-btn--ghost ui-btn--default">Deny</button></div></article></div>`;

// ---------- The bench, with what the take was sent ----------

const bench = () => {
  let html = screens.take.html;
  // What the take was sent, shown, with the prompt one press away.
  html = once(html, '<div class="fy-gen__cta fy-gen__cta--press">', find => `<div class="sc292-sent"><div class="sc292-senthead"><span class="fy-gen__label">Sent</span><span class="fy-mono">Score v15 · beat 9</span><button type="button" class="fy-linkbtn">Open in Score</button></div>
<div class="sc292-sentbody"><span class="sc292-sentsetup"><img alt="" src="${STILL.E}"><b>E</b></span><div class="sc292-sentfacts"><span class="sc292-sentline">${face('ade', 20)}${face('ife', 20)}<span class="fy-mono">2 people · 9 refs</span></span><span class="sc292-sentline">${icon(I.eye, 13)}<span>4 looks · 1 glance</span></span><span class="sc292-sentline">${icon(I.car, 13)}<span>Parked · creek on her side</span></span><span class="sc292-sentline">${icon(I.ban, 13)}<span>6 nots</span></span></div></div>
<button type="button" class="sc292-showprompt">${icon(I.down, 13)}Show prompt</button></div>` + find, 'the bench press row');
  // The frames section gives its room to what was sent: the start frame is still sent, so it stays.
  html = swap(html, '<div class="fy-worldlook-line">', 'div', '');
  return html;
};

// ---------- From scratch: a new scene, and Arke's adaptation of a chapter ----------

const CHAPTERS = [['1', 'Gold on Gold'], ['2', 'Suya at Midnight', true], ['3', 'Ofada for Two']];
const emptyScene = () => {
  let html = screens.empty.html;
  html = once(html, STORYBOARD_ON, '<button type="button" role="radio" aria-checked="true" class="fy-sw__tab" data-on="true">Score</button><button type="button" role="radio" aria-checked="false" class="fy-sw__tab">Storyboard</button>', 'the Storyboard tab');
  const [a] = region(html, '<button type="button" class="fy-sw__boards-toggle"', 'button');
  const [, b] = region(html, '<div class="fy-sw__layouts"', 'div');
  html = html.slice(0, a) + '<span class="fy-mono sc292-meta">No Score yet</span>' + html.slice(b);
  // The empty page gains Adapt a chapter, first, with the book's chapters in its menu.
  html = swap(html, '<div class="fy-sw__empty">', 'div', `<div class="fy-sw__empty"><div><h2>Build this scene</h2><div class="sc292-startrow"><span class="sc292-adapt"><button type="button" class="ui-btn ui-btn--primary ui-btn--sm">${icon(I.spark, 14)}Adapt a chapter${icon(I.down, 14)}</button><div class="sc292-menu" role="listbox"><div class="sc292-menuhead">Na Love or Juju · the book</div>${CHAPTERS.map(([n, t, on]) => `<button type="button" class="sc292-menurow${on ? ' is-active' : ''}"><span class="sc292-num">${n}</span>${esc(t)}</button>`).join('')}</div></span><button type="button" class="ui-btn ui-btn--outline ui-btn--sm">Talk to Arke</button><button type="button" class="ui-btn ui-btn--outline ui-btn--sm">Add first shot</button></div></div></div>`);
  return html;
};
const ADAPT_DOCK = `<div class="fy-chat__turn fy-chat__turn--user"><div class="fy-chat__bubble">Adapt the creek from Suya at Midnight.</div></div>
<div class="fy-chat__turn fy-chat__turn--studio fy-chat__turn--action"><div class="fy-chat__bubble">Every line the book quotes is kept, word for word. The talk it only reports is spoken, marked +. Eleven beats, each with its shots.</div>
<article class="fy-actioncard" data-status="pending"><div class="fy-actioncard__head"><div><h3>Adapt scene 4 from Suya at Midnight</h3></div><span class="fy-actioncard__status">Needs your decision</span></div>
<div class="sc292-cardstrip">${['C', 'D', 'E', 'F'].map(k => `<span><img alt="" src="${STILL[k]}"><b>${k}</b></span>`).join('')}</div>
<div class="fy-actioncard__body">${[['Book lines', '52 of 52'], ['Added', '14, marked +'], ['Beats', '11'], ['Shots', '9 on 4 set-ups']].map(([k, v]) => `<div class="fy-actioncard__line"><strong>${k}</strong><span>${esc(v)}</span></div>`).join('')}</div><div class="fy-actioncard__actions"><button type="button" class="ui-btn ui-btn--primary ui-btn--default">Approve</button><button type="button" class="ui-btn ui-btn--ghost ui-btn--default">Deny</button></div></article></div>`;

// ---------- A shot's own Direction: the story editor, writing the shot in the Score's form ----------

const SHOT_SEC = 6;
const sat = (start, end) => `left:${(start / SHOT_SEC * 100).toFixed(2)}%;width:${((end - start) / SHOT_SEC * 100).toFixed(2)}%`;
const stave = (svg, label, text, cls = '') => `<div class="sc292-stave${cls}"><span class="sc292-stavelabel">${icon(svg, 13)}${label}</span><span class="sc292-stavetext">${text}</span></div>`;
const docLine = ({ who, words, act, at: time, staves }) => `<div class="sc292-dline">${who ? `<div class="sc292-dhead">${face(who, 20)}<b>${PEOPLE[who].name.toUpperCase()}</b><span class="sc292-off">off screen</span><span class="fy-mono sc292-time">${time}</span></div><p class="sc292-dwords">${esc(words)}</p>` : `<div class="sc292-dhead"><span class="sc292-acttag">Action</span><span class="fy-mono sc292-time">${time}</span></div><p class="sc292-dact">${esc(act)}</p>`}${staves.join('')}</div>`;
const shotDoc = ({ retake }) => `<div class="sc292-doc">
<div class="sc292-dsetup"><span class="sc292-sentsetup sc292-dthumb"><img alt="" src="${STILL.E}"><b>E</b></span><div><b>Ade’s close, from beside her seat</b><span class="fy-mono">85 mm · very shallow · handheld, almost still · 6 s</span></div><span class="sc292-beatlink"><span class="sc292-num">9</span>Wait.</span></div>
<div class="sc292-dgoing"><span class="sc292-stavelabel">Going in</span><span>She has just heard that his father died when he was seventeen. The car has gone quiet.</span></div>
${retake ? `<div class="sc292-note">${icon(I.spark, 14)}<span class="sc292-notetext">Retake: the glance comes too late. Put it on the stroke, not after.</span><span class="fy-mono">1 stave changed</span></div>` : ''}
${docLine({ act: 'Her thumb touches the corner of his mouth and moves slowly, with almost no pressure, across his lower lip.', at: '0–1.8 s', staves: [
  stave(I.hand, 'Body', 'Ade completely still; lips part a fraction; breath held'),
  retake ? `${stave(I.eye, 'Eyes', '<span class="sc292-look">Ade</span> down to her hand; ↑ to her face <s>at 1.8 s, after the stroke</s>', ' sc292-stave--old')}${stave(I.eye, 'Eyes', '<span class="sc292-look">Ade</span> down to her hand; ↑ to her face at 1.2 s, as she glances on the stroke', ' sc292-stave--ghost')}`
    : stave(I.eye, 'Eyes', '<span class="sc292-look">Ade</span> down to her hand; ↑ to her face at 1.8 s, as she glances')] })}
${docLine({ who: 'ife', words: 'You have something on your lips.', at: '2.4 s', staves: [
  stave(I.pulse, 'Playing', 'To make it ordinary'),
  stave(I.eye, 'Eyes', '<span class="sc292-look">Ade</span> on her thumb')] })}
${docLine({ act: 'Her hand leaves the frame. His hand tightens on the bottle until the plastic cracks.', at: '5.2 s', staves: [
  stave(I.hand, 'Body', 'The only thing in him that moves'),
  retake ? '' : stave(I.eye, 'Eyes', '<span class="sc292-look">Ade</span> holds on her; does not look away', ' sc292-stave--ghost')] })}
${retake ? '' : `<div class="sc292-dline sc292-typing"><span class="sc292-caret">/ey</span>
<div class="fy-slash sc292-slash" role="listbox"><div class="fy-slash__group">Direction</div><button type="button" class="fy-slash__row is-active"><span class="fy-slash__icon">${icon(I.eye, 15)}</span>Eyes</button><div class="fy-slash__group">Arke</div><button type="button" class="fy-slash__row"><span class="fy-slash__icon">${icon(I.spark, 15)}</span>Direct the eyes</button></div></div>`}
</div>`;

const shotRail = ({ retake }) => `<aside class="sc292-rail">
${retake ? `<div class="sc292-take"><span class="sc292-takepic"><img alt="" src="${STILL.E}"><span class="sc292-play"></span><b>Take 1 · 6 s</b></span>
<div class="sc292-checks">${[['Words', 'ok'], ['Lip sync', 'ok'], ['Camera', 'ok'], ['Outside', 'ok'], ['Stillness', 'ok'], ['Glance', 'warn', '2.0 s · late']].map(([k, tone, says]) => `<span class="sc292-check"><span class="fy-dot fy-dot--${tone}"></span>${k}${says ? `<span class="fy-mono">${says}</span>` : ''}</span>`).join('')}</div>
<div class="sc292-takeacts"><button type="button" class="ui-btn ui-btn--outline ui-btn--sm">Accept take</button><button type="button" class="ui-btn ui-btn--primary ui-btn--sm">Retake · 9 credits</button></div></div>` : ''}
<div class="sc292-railbox"><div class="sc292-railhead">This shot<span class="fy-mono">6 s</span></div>
<div class="sc292-mini">
<div class="sc292-lane sc292-lane--ruler"><span class="sc292-lanelabel"></span><div class="sc292-track"><div class="sc292-ruler">${[0, 2, 4, 6].map(t => `<span style="left:${(t / SHOT_SEC * 100).toFixed(2)}%">${t}s</span>`).join('')}</div></div></div>
<div class="sc292-lane sc292-lane--words"><span class="sc292-lanelabel">Lines</span><div class="sc292-track"><span class="sc292-block sc292-block--act" style="${sat(0, 1.8)}"></span><span class="sc292-block sc292-block--ife" style="${sat(2.4, 3.6)}"></span><span class="sc292-block sc292-block--act sc292-block--tell" style="${sat(5.0, 5.6)}"></span></div></div>
<div class="sc292-lane sc292-lane--eyes sc292-lane--ife"><span class="sc292-lanelabel">${face('ade', 16)}${icon(I.eye, 12)}</span><div class="sc292-track"><span class="sc292-gaze sc292-gaze--ade" style="${sat(0, retake ? 1.2 : 1.8)}"></span><span class="sc292-gaze sc292-gaze--ade" style="${sat(retake ? 1.2 : 1.8, 6)}"></span><span class="sc292-glancemark" style="left:${((retake ? 1.2 : 1.8) / SHOT_SEC * 100).toFixed(2)}%">↑ ${retake ? '1.2 s' : '1.8 s'}</span></div></div>
</div>
<div class="sc292-raillocks">${LOCKS.slice(0, 3).map(([svg, text]) => `<span class="sc292-lock">${icon(svg, 13)}${esc(text)}</span>`).join('')}</div></div>
${retake ? '' : `<div class="sc292-railbox sc292-make"><div class="sc292-railhead"><span><span class="fy-dot fy-dot--ok"></span> Checks · 7 of 7</span></div><button type="button" class="sc292-showprompt sc292-showprompt--inline">${icon(I.down, 13)}Show prompt</button><div class="sc292-makerow"><span class="fy-modelchip">Wan 3.0<span class="fy-mono">720p · 6 s</span></span><button type="button" class="ui-btn ui-btn--primary ui-btn--default">Make take · 9 credits</button></div></div>`}
</aside>`;

const shotPage = ({ retake }) => {
  let html = screens.shot.html;
  html = once(html, '<button type="button" role="radio" aria-checked="true" class="fy-sw__tab" data-on="true">Shot</button><button type="button" role="radio" aria-checked="false" class="fy-sw__tab">Stage</button>',
    '<button type="button" role="radio" aria-checked="false" class="fy-sw__tab">Shot</button><button type="button" role="radio" aria-checked="true" class="fy-sw__tab" data-on="true">Direction</button><button type="button" role="radio" aria-checked="false" class="fy-sw__tab">Stage</button>', 'the shot tabs');
  html = swap(html, '<div class="fy-shot__body">', 'div', `<div class="sc292-direction">${shotDoc({ retake })}${shotRail({ retake })}</div>`);
  // Scrolled: the shot's head and its strip have gone up past the titlebar.
  html = once(html, '<header class="fy-sw__head">', '<header class="fy-sw__head" style="margin-top:-326px">', 'the shot head');
  return html;
};

const root = (scope, letter, html) => `<div class="${scope} sc292f-${letter}">${html}</div>`;
export const FRAMES = [
  ['a', 'The Score, Read: the scene as a screenplay, each line beside the set-up it plays on, each beat with its cut', 1360, 850, root('app292', 'a', scenePage({ view: 'read', body: READ }))],
  ['b', 'The Score, Direct: beat 9 on its clock: the cut, the lines, where each looks and the sound; a chosen line opens its staves', 1360, 850, root('app292', 'b', scenePage({ view: 'direct', body: direct(), scroll: 282 }))],
  ['c', 'A beat’s intent, in the person’s words, and Arke’s score for it on a card', 1360, 850, root('app292', 'c', scenePage({ view: 'direct', body: direct({ proposed: true }), scroll: 282, dock: DOCK }))],
  ['d', 'The take on the bench with what it was sent, and its prompt one press away', 1360, 850, root('app292', 'd', bench())],
  ['e', 'A new scene: the Score is empty, and Adapt a chapter comes first', 1360, 850, root('app292', 'e', emptyScene())],
  ['f', 'Arke adapts the chapter: the whole Score proposed on one card, every book line kept', 1360, 850, root('app292', 'f', scenePage({ view: 'read', body: READ.replace('<div class="sc292-pane sc292-read">', '<div class="sc292-pane sc292-read" data-proposed="true">'), dock: ADAPT_DOCK }))],
  ['g', 'A shot’s Direction: the story editor writing the shot in the Score’s form, Arke’s suggestion in grey, the shot on its clock, and Make take', 1360, 850, root('app292', 'g', shotPage({ retake: false }))],
  ['h', 'The take comes back to the shot: its checks, and a retake with a note that changes one stave', 1360, 850, root('app292', 'h', shotPage({ retake: true }))],
];
