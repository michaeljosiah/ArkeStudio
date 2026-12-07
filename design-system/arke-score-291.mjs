// Turn 291 · Arke Score. A decision turn with no frames: places the turn in the design master and registers its
// sample page with build-review. The sample is the format typeset, not a screen; turn 292 draws the Score on the
// app's own scene page.
//   node design-system/arke-score-291.mjs
// Then: node design-system/check-master.mjs --record && node design-system/build-review.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const read = name => fs.readFileSync(path.join(here, name), 'utf8');
const write = (name, content) => fs.writeFileSync(path.join(here, name), content);
const esc = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Rule bodies may carry <code>, <i> and <a class="dv-oid">; everything else in them is text.
const body = text => esc(text).replace(/&lt;(\/?)(code|i|b|br)&gt;/g, '<$1$2>').replace(/\[t(\d+)\]/g, '<a class="dv-oid" href="#t$1">$1</a>');

const RULES = [
  ['Review status', '7 December 2026. Drafted at the owner’s request and approved by the owner the same day. A decision turn with no frames: nothing here is drawn, and nothing is built. Written from the night of Chapter 2 of Na Love or Juju: The Film (Suya at Midnight), made as Wan 3.0 takes outside the Studio, every prompt written by hand one take at a time. The owner found the scenes played as sound bites; two takes put the creek on the wrong side of the car; a camera sweep read as the car driving off. The Studio already holds each piece of direction somewhere: the scene’s script blocks, a shot’s description, camera words and performance note, where everyone is as a shot opens and ends, the production’s look, the boards. It holds them nowhere together, and nothing turns them into a prompt the same way twice.'],
  ['The Score', 'A scene’s Score is its script as a director runs it on a set: the words, how each is played, where the camera is, what is heard, and what must not change, on one clock. It is what a person reads to see how a shot will be made, what Arke writes when it directs, and the one source a take’s prompt is made from. It is a view and an editor over the scene’s own records (script blocks, shots, boards, the look) and the new fields below, never a second copy that can drift from them. The format is called <b>Arke Score</b>; on screen its tab is <i>Score</i>.'],
  ['Header', 'Place (the location sheet and its view), time, the look (the production’s, with the scene’s overrides, [t287]), the people in the scene with their costume for it, and <b>Going in</b>: what has just happened and what each person knows, in a sentence or two. A face plays differently after news, and a model has to be told what the news was.'],
  ['People', 'For each person, for this scene: what they <b>want</b> from the other (a want they can play, never a mood), what they <b>hide</b>, and how they come in. A want can change at a beat, and the beat says so.'],
  ['Beats', 'A beat is a stretch in which one thing changes between the people in it (<code>board-seams</code> v3). Each beat carries its <b>turn</b> (what changes, in a sentence), its <b>feel</b> (what the audience should feel: held breath, she is winning), its <b>tempo</b> (quick, easy, slowing, held), its <b>tell</b> (the one visible thing the beat turns on) and, if a person writes one, its <b>intent</b> in their own words, kept as written. Boards and takes are planned from beats, never from lines.'],
  ['Lines and their staves', 'Each spoken line keeps its words, its speaker and its book-or-added mark (<code>screen-dialogue</code> v1), and carries four staves: <b>playing</b>, a verb the actor does to the other person (to test, to tease, to disarm; never an adjective); <b>body</b>, what the eyes, hands, breath and weight do, on which words; <b>listener</b>, what the other person does meanwhile; and <b>timing</b>, straight in, over the last words, or after a pause of so many seconds. An action line carries what happens and how long it takes. Together they are the performance note of issue 3449, split where a person and a model both need it split.'],
  ['Eyes are named', 'Where each person looks, and when, is part of body, by target and time: her eyes on his mouth; one glance up to his eyes on the last half of the stroke; down to her thumb. A video model’s habit is two people holding each other’s eyes, and a look held too long reads as a stare. A look given once, on the right word, reads as intent. A beat whose feel is intimate or tense names every look in it.'],
  ['Set-ups', 'A scene’s camera set-ups are named once (A, B, C…) with size, angle, side, height, lens, focus and movement, under the look. Lines are assigned to set-ups, and a run of lines on one set-up is one take (<code>board-seams</code> v3, SPEC-012 §2.8). Each beat says what the camera does for its feel: closer as the feeling rises, a push only on a turn, held still where stillness is the point, and a longer lens with less in focus as a moment narrows to two faces. Arke proposes the set-ups from the beats; the person changes them.'],
  ['Locks', 'What holds through the scene and every take must keep: who sits where and on which side of the frame; each prop and its state; the fixed world (parked, engine off; the water on her side); the light’s source; costume. A lock is written once, rides in every prompt it bears on, and is checked after every take. A shot whose words contradict a lock is held before it is made.'],
  ['Sound', 'The place’s ambience, an off-screen event at its line (a car passing behind them before a line about songs), overlaps, music or none, and what drops away on a beat. Silence is directed as speech is.'],
  ['Two views', '<b>Read</b> is the Score as a screenplay: the heading, action, names and lines, with a thin rule between beats carrying the beat’s turn. Anyone can read a scene in a minute. <b>Direct</b> is the same page with every stave open under its line, the set-ups as brackets in the margin, and the locks and sound at the foot of each beat. On screen the words are labels (screens do not explain); the sentences are the person’s direction and Arke’s.'],
  ['Translated, never rewritten', 'A take’s prompt is made from the Score by code. References come from the sheets and the place; where everyone is from the locks and the shot’s opening; the camera from its set-up. What happens and how it is played comes from its lines’ staves on a clock: the recorded read where there is one, otherwise estimated from the words and the pauses. The performance comes from the wants, the hides and the beat’s feel, as behaviour a camera can see. Then the dialogue as one numbered list, the sound, and the don’ts from the locks. There is one translator per model family, and the authoring skills become its notes. The prompt shows beside the take before any paid press. A prompt written by hand is marked so, and the Score’s checks still run against it.'],
  ['Feeling, made playable', 'A person can write a beat’s intent in their own words (<i>a moment of seduction; he is curious and slightly surprised; she is seductive but not obvious</i>). Arke translates it into the beat’s staves: the turn, what each wants and hides, a verb for each line, every look with its time, the tempo, the camera for its feel, the sound that drops away, and the don’ts that would make it obvious (a held stare, a bitten lip, a smile to camera). It shows its translation, and the person changes any stave. The intent stays on the beat, and the look after each take judges the take against it. Where a model cannot be relied on for a small thing, a glance on a word or a breath held, the beat is covered so the edit can build it: the touch, his eyes and her glance, each a short shot.'],
  ['Checks read the Score', 'The lists of [t287] read the Score. Before a shot: every line has a playing and a body; every beat has a turn; every look is named in an intimate or tense beat; no shot’s words contradict a lock; every set-up has its camera. After a take: the words (measured); the seats and sides; the locks (looked at, and the view outside measured, issue 3502); stillness; light; and whether the intent is played (looked at, filed with the take’s look). A failure is named by the stave it broke.'],
  ['Notes between takes', 'A retake changes one or two staves of the lines it plays and keeps the rest (<code>takes-and-revisions</code>). Each take records the version of the Score it was made from, so a take that worked can be made again.'],
  ['Order and boundary', 'Design only. Build in this order:<br>1. the Score as a view over what scenes hold now;<br>2. the new staves (going in, wants and hides, each beat’s feel, tempo, tell and intent, playing, listener, timing, eyes, locks);<br>3. set-ups as records with lines assigned;<br>4. the translator for Wan, then the other routes;<br>5. the checks reading the Score;<br>6. Arke writing Scores with <code>screen-dialogue</code> and <code>directing-performance</code>.<br><b>Not drawn</b>: the Read and Direct views, the prompt beside a take, a beat’s intent and Arke’s translation of it. They are drawn from the app’s own scene page in turn 292, before any is built. Which record holds a beat, a set-up and a lock is SPEC-012’s to decide. SPEC-012, SPEC-019 and SPEC-051 are amended in the private set as each slice is built.'],
];
const NEXT = '“draw the Score on the scene page” · “a beat’s intent and Arke’s translation” · “the prompt beside a take”';

const turn = `<section class="dv-turn" id="t291"><div class="dv-thd"><a class="dv-tid" href="#t291">291</a><span class="dv-tname">Arke Score &#183; a scene written as a director runs a set: the words, the acting, the camera and the sound on one clock, translated for the model (extends <a class="dv-oid" href="#t286">286</a> and <a class="dv-oid" href="#t287">287</a>)</span></div><p class="dv-next">7 December 2026 · Approved by the owner · A decision turn: no frames; drawn in <a class="dv-oid" href="#t292">292</a>. <a href="arke-score-291.notes.md">Notes</a> · <a href="arke-score-291.sample.html">A sample beat</a></p>
${RULES.map(([title, text], i) => `<p class="dv-rule"><b>${i + 1} · ${esc(title)}.</b> ${body(text)}</p>`).join('\n')}<p class="dv-next">Try next: ${esc(NEXT)}</p></section>\n`;

// The section is balanced before it goes in: walked tag by tag, <div> and <section> come back to zero.
{
  let depth = 0;
  for (const m of turn.matchAll(/<(\/?)(div|section)\b[^>]*>/g)) { depth += m[1] ? -1 : 1; if (depth < 0) throw new Error('t291 closes a tag it did not open'); }
  if (depth !== 0) throw new Error(`t291 leaves ${depth} <div>/<section> open`);
}

let master = read('Arke Studio.dc.html');
const start = master.indexOf('<section class="dv-turn" id="t291">');
if (start >= 0) {
  const after = master.indexOf('<section class="dv-turn"', start + 1);
  if (after < 0) throw new Error('Cannot safely replace final turn');
  master = master.slice(0, start) + turn + master.slice(after);
} else {
  // Newest first: place above the first turn numbered below 291, never above a newer one.
  const below = [...master.matchAll(/<section class="dv-turn" id="t(\d+)"/g)].find(m => Number(m[1]) > 0 && Number(m[1]) < 291);
  if (!below) throw new Error('No turn below 291 to place against');
  master = master.slice(0, below.index) + turn + master.slice(below.index);
}
write('Arke Studio.dc.html', master);

let build = read('build-review.mjs');
const pageEntry = '{ file: "arke-score-291.sample.html", what: "Turn 291: Arke Score. One beat of a scene written as a director runs a set, three ways: Read (a screenplay), Direct (every line with its playing, body, listener and timing; the beat’s going in, intent, turn, feel, tempo and tell; set-ups, locks and sound) and what the model is told for one set-up, made from the Score.", state: "approved 7 December 2026; not built" }';
if (build.includes('file: "arke-score-291.sample.html"')) build = build.replace(/\{ file: "arke-score-291\.sample\.html",[^\n]+?\}/, pageEntry);
else build = build.replace('const PAGES = [', 'const PAGES = [\n  ' + pageEntry + ',');
write('build-review.mjs', build);
console.log(`Placed t291 (${RULES.length} rules) and registered its sample page.`);
