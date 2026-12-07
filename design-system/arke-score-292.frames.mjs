// Turn 292 · Arke Score, drawn. Each frame is a screen the app shows today (arke-score-292.app.mjs, taken by
// arke-score-292.capture.mjs), with the Score put where turn 291 places it: a tab of the scene page beside
// Storyboard, its Read and Direct views where the storyboard's rows were, Arke's card in the scene's dock, and
// the take's prompt on the bench. Everything outside the Score is the app's own markup, untouched; the Score's
// parts are the turn's, styled in arke-score-292.css through the tokens.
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

// ---------- The beat, as turn 291's notes score it ----------

const SETUP = { C: 'Two-shot through the windscreen, tight', D: 'Insert: his mouth and her thumb, profile', E: 'Ade’s close, from beside her seat', F: 'Ife’s close, from beside his seat' };
// [set-ups, who (null for action), words, staves]; a look named in a stave is wrapped in [[ ]].
const LINES = [
  ['C', null, 'He reaches for his water.', [['Body', 'Near hand to the door pocket; [[eyes on the bottle]]'], ['Listener', 'Ife [[watches his mouth]]'], ['Timing', '0.8 s']]],
  ['C', 'Ife', 'Wait.', [['Playing', 'To stop him; to claim the moment'], ['Body', 'Low, nearly under her breath. Her hand comes up before he understands. [[Eyes on his mouth, not his eyes.]]'], ['Listener', 'Stops mid-reach, the bottle half out; [[his eyes to her face]]; a small frown'], ['Timing', 'Straight in']]],
  ['D E', null, 'Her thumb across his lower lip.', [['Body', 'Slowly, almost no pressure, corner to corner. [[Her eyes follow her thumb; one glance up to his eyes on the last half, then down.]]'], ['Listener', 'Completely still. [[Eyes drop to her hand, lift as she glances.]] Lips part a fraction; breath held.'], ['Timing', '1.8 s']]],
  ['F', 'Ife', 'You have something on your lips.', [['Playing', 'To make it ordinary'], ['Body', 'Matter-of-fact, quiet. Shows him the pepper, [[looking at the thumb, not at him.]]'], ['Listener', '[[His eyes on her thumb]]'], ['Timing', 'Straight in']]],
  ['D E', null, 'Her thumb to her mouth.', [['Body', 'Draws it out slowly; [[eyes down on the paper on her knee]]'], ['Listener', 'His hand tightens on the bottle until it cracks'], ['Timing', '2 s']]],
  ['F', 'Ife', 'More water?', [['Playing', 'To hand him back his composure'], ['Body', 'Light. [[A glance at the bottle, not him.]] The corner of her mouth, gone at once.'], ['Timing', 'After 1 s']]],
  ['E', 'Ade', 'No.', [['Playing', 'To hold on'], ['Body', 'Barely voiced. [[Eyes to the windscreen.]] Then drinks anyway.'], ['Listener', '[[Ife looks out at the creek]]'], ['Timing', 'Straight in']]],
];
const INTENT = 'A moment of seduction. The camera raises the tension. Ade curious, slightly surprised, subtle. Ife seductive but not obvious: not staring into his eyes, just a slight glance.';
const FACTS = [
  ['Going in', 'She has just heard that his father died when he was seventeen, and that nobody has called him Yemi since. She did not ask how.'],
  ['Intent', null],
  ['Turn', 'She crosses from talk to touch, and makes it look like tidying. He goes from composed to undone.'],
  ['Feel', 'Held breath'], ['Tempo', 'Slows to half'], ['Tell', 'The bottle cracks in his hand'],
  ['Ife', 'Wants to see what he does when she crosses the line. Hides that she means it.'],
  ['Ade', 'Wants it not to stop. Hides everything. Holds still so as not to break it.'],
  ['Camera', 'Closer than any shot so far, and slower. The push to the touch is a cut. Longer lens; focus falls off past their faces.'],
];
const LOCKS = ['Parked, engine off; nothing passes the windows', 'Creek behind her; road and trees behind him', 'Roof light on, warm, even', 'Her bangles on her near wrist · the paper on her knee · his bottle in the driver’s door'];

const looks = text => esc(text).replace(/\[\[(.+?)\]\]/g, '<span class="sc292-look">$1</span>');
const say = (who, words) => who
  ? `<div class="sc292-say"><p class="sc292-who">${esc(who)}</p><p class="sc292-words">${esc(words)}</p></div>`
  : `<p class="sc292-act">${esc(words)}</p>`;

// Read: the Score as a screenplay, from the end of beat 8 into beat 9.
const READ = `<div class="sc292-pane sc292-read">
<p class="sc292-slug">Int. Ade’s Land Cruiser · Five Cowries Creek · night</p>
<p class="sc292-beat"><span class="fy-mono">8</span>His father<span class="sc292-turn">he says what nobody calls him now</span></p>
${say('Ife', 'Oh. I’m sorry.')}
${say('Ade', 'It was a long time ago.')}
${say('Ade', 'Nobody has called me that since.')}
${say(null, 'She looks at him. He reaches for his water.')}
<p class="sc292-beat"><span class="fy-mono">9</span>Wait.<span class="sc292-turn">she crosses from talk to touch</span></p>
${say('Ife', 'Wait.')}
${say(null, 'Her thumb touches the corner of his mouth and moves slowly, with almost no pressure, across his lower lip.')}
${say('Ife', 'You have something on your lips.')}
${say(null, 'She puts her thumb in her mouth. His hand tightens on the bottle until the plastic cracks.')}
${say('Ife', 'More water?')}
${say('Ade', 'No.')}
</div>`;

// Direct: beat 9 with every stave open. `proposed` marks the staves as Arke's, waiting on its card.
const direct = ({ proposed = false } = {}) => `<div class="sc292-pane sc292-direct"${proposed ? ' data-proposed="true"' : ''}>
<div class="sc292-beathead">
<div class="sc292-beattitle"><span class="fy-mono">9</span><strong>Wait.</strong><span class="sc292-setups">${Object.keys(SETUP).map(k => `<span class="sc292-setup" title="${esc(SETUP[k])}">${k}</span>`).join('')}</span><span class="fy-mono sc292-len">12 s</span>${proposed ? '<span class="fy-takechip sc292-proposed"><span class="fy-dot fy-dot--sketch"></span>Proposed · Arke</span>' : ''}</div>
<dl class="sc292-facts">${FACTS.map(([k, v]) => (k === 'Intent' ? `<dt>${esc(k)}</dt><dd class="sc292-own"><q class="sc292-intent">${esc(INTENT)}</q></dd>` : `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`)).join('')}</dl>
</div>
${LINES.map(([setups, who, words, staves]) => `<div class="sc292-row"><span class="sc292-rowsetups">${setups.split(' ').map(k => `<span class="sc292-setup">${k}</span>`).join('')}</span><div class="sc292-line">${who ? `<p class="sc292-who">${esc(who)}</p><p class="sc292-words">${esc(words)}</p>` : `<p class="sc292-act">${esc(words)}</p>`}<dl class="sc292-staves">${staves.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${looks(v)}</dd>`).join('')}</dl></div></div>`).join('\n')}
<dl class="sc292-foot"><dt>Set-ups</dt><dd>${Object.entries(SETUP).map(([k, v]) => `<span class="sc292-setup">${k}</span> ${esc(v)}`).join(' · ')}</dd><dt>Cut</dt><dd class="fy-mono">C → D → E → F → D → E → F → E</dd><dt>Locks</dt><dd><ul>${LOCKS.map(l => `<li>${esc(l)}</li>`).join('')}</ul></dd><dt>Sound</dt><dd>The room drops away: engine ticking, water on the stones. Her “Wait” close and quiet. The bottle’s small crack. No music.</dd><dt>Not</dt><dd>She holds his eyes · a bitten lip · a slow smile · a look to camera · he grins or leans in · slow motion · the stroke past 2 s</dd></dl>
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

const DOCK = `<div class="fy-chat__turn fy-chat__turn--user"><div class="fy-chat__bubble">Make beat 9 a moment of seduction. Ade curious, slightly surprised, subtle. Ife seductive but not obvious: no staring, just a slight glance.</div></div>
<div class="fy-chat__turn fy-chat__turn--studio fy-chat__turn--action"><div class="fy-chat__bubble">Scored. Her eyes stay on his mouth, with one glance up on the stroke; he holds still and it shows only in his eyes. Four set-ups, so the cut can place the glance.</div>
<article class="fy-actioncard" data-status="pending"><div class="fy-actioncard__head"><div><h3>Score beat 9</h3></div><span class="fy-actioncard__status">Needs your decision</span></div><p class="fy-actioncard__consequence">Scene 4 · v14 → v15</p><div class="fy-actioncard__body">${[['Intent', 'kept as written'], ['Turn', 'talk to touch'], ['Feel', 'held breath'], ['Looks', '9 named'], ['Set-ups', 'C D E F'], ['Not', '7']].map(([k, v]) => `<div class="fy-actioncard__line"><strong>${k}</strong><span>${esc(v)}</span></div>`).join('')}</div><div class="fy-actioncard__actions"><button type="button" class="ui-btn ui-btn--primary ui-btn--default">Approve</button><button type="button" class="ui-btn ui-btn--ghost ui-btn--default">Deny</button></div></article></div>`;

// ---------- The bench, with the take's prompt ----------

const PROMPT = `CAMERA: a close shot of Ade’s face from beside her seat, at his eye height, her hand soft in the near foreground. 85 mm, very shallow focus. Handheld and almost still.

WHAT HAPPENS, AND HOW IT IS PLAYED:
0 to 1.8 s: the thumb of her near hand touches the corner of his mouth and moves slowly across his lower lip. Ade is completely still. His eyes go down to her hand; his lips part a fraction.
1.8 to 2.4 s: his eyes lift to her face, because she has glanced up at him.
2.4 s: Ife, off screen, quietly: “You have something on your lips.”
5.2 s: his hand tightens on the bottle until the plastic cracks.

PERFORMANCE: he is undone and hides it: curious, a little surprised, utterly still.
Not: a grin; leaning in; slow motion; a change in the light; anything passing the window.`;
const bench = () => {
  let html = screens.take.html;
  // The take's prompt sits under the press: what the take was asked, and which Score it was made from.
  html = once(html, '<div class="fy-gen__cta fy-gen__cta--press">', find => `<div class="sc292-prompt"><div class="sc292-prompthead"><span class="fy-gen__label">Prompt</span><span class="fy-mono">Score v15 · beat 9 · set-up E · lines 3–5</span><button type="button" class="fy-linkbtn">Open in Score</button></div><pre class="sc292-prompttext">${esc(PROMPT)}</pre></div>` + find, 'the bench press row');
  // The frames section gives its room to the prompt: the start frame is still sent, so it stays.
  html = swap(html, '<div class="fy-worldlook-line">', 'div', '');
  return html;
};

const root = (scope, letter, html) => `<div class="${scope} sc292f-${letter}">${html}</div>`;
export const FRAMES = [
  ['a', 'The Score, Read: the scene as a screenplay, beat by beat, in a tab beside Storyboard', 1360, 850, root('app292', 'a', scenePage({ view: 'read', body: READ }))],
  ['b', 'The Score, Direct: beat 9 with every stave open, its set-ups, locks and sound', 1360, 850, root('app292', 'b', scenePage({ view: 'direct', body: direct(), scroll: 282 }))],
  ['c', 'A beat’s intent, in the person’s words, and Arke’s staves for it on a card', 1360, 850, root('app292', 'c', scenePage({ view: 'direct', body: direct({ proposed: true }), scroll: 282, dock: DOCK }))],
  ['d', 'The take on the bench with the prompt it was made from, and the Score it came from', 1360, 850, root('app292', 'd', bench())],
];
