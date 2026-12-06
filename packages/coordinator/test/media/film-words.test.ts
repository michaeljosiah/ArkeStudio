import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filmTurnsFinding, filmWordFindings, filmWordsAgainstScript, scriptLines, type FilmLine } from "../../src/media/film-words.js";

/*
 * A finished film's words against its script (2026-11-26). Gold on Gold's scene was shown with
 * lines over the wrong shots, words a take invented, a name said wrong and lines never filmed;
 * every take had passed alone.
 */

const say = (text: string, from: number, step = .3, probability = .9) => text.split(" ").map((word, i) => ({ text: word, startSec: from + i * step, probability }));
const LINES: FilmLine[] = [
  { number: 1, shot: 1, text: "It is not possible." },
  { number: 2, shot: 2, text: "Ade, I am telling you. The goat looked at me like this." },
  { number: 3, shot: 3, text: "The goat was in the boot, Tunde." },
  { number: 4, shot: 4, text: "Adeyemi Akinola, abeg, go and greet her." },
];
const NAMES = new Set(["ade", "adeyemi", "akinola", "tunde"]);
// Shot 1 to 2 s, shot 2 to 8 s, shot 3 to 12 s, shot 4 to the end.
const shotAt = (seconds: number) => (seconds < 2 ? 1 : seconds < 8 ? 2 : seconds < 12 ? 3 : 4);
const film = (...parts: Array<ReturnType<typeof say>>) => parts.flat();

describe("a film's words against its script", () => {
  it("hears every line as written, in order, each under its own shot, and has nothing to say", () => {
    const heard = film(say("It is not possible", .2), say("Ade I am telling you the goat looked at me like this", 2.4), say("The goat was in the boot Tunde", 8.5), say("the Yemi Aki Nola abeg go and greet her", 12.5));
    const words = filmWordsAgainstScript(LINES, heard, NAMES)!;
    assert.deepEqual(words.lines.map((line) => line.said), ["as-written", "as-written", "as-written", "by-sound"], "the name is heard in the recogniser's own spelling");
    assert.deepEqual([words.unwritten, words.misplaced], [[], []]);
    assert.deepEqual(filmWordFindings(LINES, words, shotAt), []);
    assert.deepEqual([words.lines[1]!.startSec, words.lines[1]!.endSec], [2.4, 5.7]);
  });

  it("names a line that is not heard, a name nothing like which is heard, and words nobody wrote", () => {
    const heard = film(say("It is not possible", .2), say("oh no", 1.5), say("Ade I am telling you the goat looked at me like this", 2.4), say("I do it in a bag go and greet her", 12.5));
    const words = filmWordsAgainstScript(LINES, heard, NAMES)!;
    assert.deepEqual(words.lines.map((line) => line.said), ["as-written", "as-written", "not-heard", "partly"]);
    assert.deepEqual(words.lines[3]!.unclearNames, ["adeyemi", "akinola"]);
    assert.deepEqual(words.unwritten, [{ atSec: 1.5, text: "oh no" }]);
    assert.deepEqual(filmWordFindings(LINES, words, shotAt), [
      "Line 3 \"The goat was in the boot, Tunde.\" is not heard.",
      // The line starts where its first heard word does, and "abeg" is heard there by sound, as "a bag".
      "Line 4: nothing like the name adeyemi akinola is heard (the line is at 0:13.7); listen to it.",
      "Words nobody wrote at 0:01.5: \"oh no\".",
    ]);
  });

  it("finds a line the mix moved: not heard in its place, heard elsewhere", () => {
    // The first line lost its delay and plays at the end, over another shot.
    const heard = film(say("Ade I am telling you the goat looked at me like this", 2.4), say("The goat was in the boot Tunde", 8.5), say("the Yemi Aki Nola abeg go and greet her", 12.5), say("It is not possible", 17));
    const words = filmWordsAgainstScript(LINES, heard, NAMES)!;
    assert.equal(words.lines[0]!.said, "not-heard");
    assert.deepEqual(words.misplaced, [{ number: 1, atSec: 17 }]);
    assert.deepEqual(words.unwritten, [], "the words are the line's, not a voice nobody wrote");
    assert.deepEqual(filmWordFindings(LINES, words, shotAt), ["Line 1 \"It is not possible.\" is not heard in its place; words like it are heard at 0:17.0."]);
  });

  it("finds a line heard in order but wholly under another shot, and lets a split cut be", () => {
    const late = film(say("It is not possible", .2), say("Ade I am telling you the goat looked at me like this", 2.4), say("The goat was in the boot Tunde", 12.4, .2), say("the Yemi Aki Nola abeg go and greet her", 15));
    assert.deepEqual(filmWordFindings(LINES, filmWordsAgainstScript(LINES, late, NAMES)!, shotAt), ["Line 3 is heard at 0:12.4 under shot 4, not its own shot 3."]);
    // Starting under the shot before and ending on its own is a split cut.
    const split = film(say("It is not possible", .2), say("Ade I am telling you the goat looked at me like this", 2.4), say("The goat was in the boot Tunde", 7.4), say("the Yemi Aki Nola abeg go and greet her", 12.5));
    assert.deepEqual(filmWordFindings(LINES, filmWordsAgainstScript(LINES, split, NAMES)!, shotAt), []);
    // With no cut to hold the lines to, nothing is said about shots.
    assert.deepEqual(filmWordFindings(LINES, filmWordsAgainstScript(LINES, late, NAMES)!), []);
  });

  it("says a run of lines the film never reached once, and calls a line the recogniser mostly missed barely heard, not missing", () => {
    // A film of the first half of a scene, held to the whole scene's script; its second line is said, and half its words are caught.
    const scene: FilmLine[] = [...LINES.map((line) => ({ ...line, shot: null })), { number: 5, shot: null, text: "Good evening." },
      { number: 6, shot: null, text: "Sit, if you are going to stand there." }, { number: 7, shot: null, text: "I am Ade." }, { number: 8, shot: null, text: "Goodnight, palm tree." }];
    const heard = film(say("It is not possible", .2), say("I am telling you they cannot see that way like this", 2.4), say("The goat was in the boot Tunde", 8.5), say("the Yemi Aki Nola abeg go and greet her", 12.5));
    const words = filmWordsAgainstScript(scene, heard, NAMES)!;
    assert.deepEqual(words.lines.map((line) => line.said), ["as-written", "not-heard", "as-written", "by-sound", "not-heard", "not-heard", "not-heard", "not-heard"]);
    assert.deepEqual([words.lines[1]!.heardWords, words.lines[1]!.words, words.lines[4]!.heardWords], [7, 12, 0]);
    assert.deepEqual(filmWordFindings(scene, words), [
      "Line 2 \"Ade, I am telling you. The goat looked at me li…\" is barely heard at 0:02.4: 7 of its 12 words; listen to it.",
      "Lines 5 to 8 are not heard (4 lines).",
    ]);
    // Two lines in a row with nothing heard are still named each.
    const short = scene.slice(0, 6), two = filmWordFindings(short, filmWordsAgainstScript(short, heard, NAMES)!);
    assert.deepEqual(two.slice(1), ["Line 5 \"Good evening.\" is not heard.", "Line 6 \"Sit, if you are going to stand there.\" is not heard."]);
  });

  it("gives a line said twice to the two lines that are it, not to an earlier line that holds its words", () => {
    // A film of an arrival alone, held to its whole scene. The line before the arrival holds the greeting's words and is not in the film.
    const scene: FilmLine[] = [
      { number: 1, shot: null, text: "Don't say 'Good evening, madam'!" }, { number: 2, shot: null, text: "Good evening." }, { number: 3, shot: null, text: "Good evening." },
      { number: 4, shot: null, text: "Your friend is going to fall off his chair." },
    ];
    const heard = film(say("Good evening", 3.4), say("Good evening", 5.4), say("Your friend is going to fall off his chair", 7.8, .2));
    const words = filmWordsAgainstScript(scene, heard, NAMES)!;
    // Read first-come, line 1 took the first greeting (two words of its five), line 2 the second at line 3's time, and line 3 was not heard.
    assert.deepEqual(words.lines.map((line) => [line.said, line.heardWords, line.startSec]), [["not-heard", 0, null], ["as-written", 2, 3.4], ["as-written", 2, 5.4], ["as-written", 9, 7.8]]);
    assert.deepEqual([words.unwritten, words.misplaced], [[], []]);
    assert.deepEqual(filmWordFindings(scene, words), ["Line 1 \"Don't say 'Good evening, madam'!\" is not heard."]);
    // One greeting heard is the first line that is the greeting, whole.
    const once = filmWordsAgainstScript(scene, film(say("Good evening", 3.4), say("Your friend is going to fall off his chair", 7.8, .2)), NAMES)!;
    assert.deepEqual(once.lines.map((line) => line.said), ["not-heard", "as-written", "not-heard", "as-written"]);
  });

  it("hears the most words first: a short line is not found whole at the cost of a longer line's words", () => {
    const long = "Good evening, madam, how are you?", heard = say("Good evening madam how are you", 1);
    // The long line said whole is six words in either order; the short line is two of them, and no line is left half said.
    const after = filmWordsAgainstScript([{ number: 1, shot: null, text: long }, { number: 2, shot: null, text: "Good evening." }], heard, NAMES)!;
    assert.deepEqual(after.lines.map((line) => [line.said, line.heardWords]), [["as-written", 6], ["not-heard", 0]]);
    const before = filmWordsAgainstScript([{ number: 1, shot: null, text: "Good evening." }, { number: 2, shot: null, text: long }], heard, NAMES)!;
    assert.deepEqual(before.lines.map((line) => [line.said, line.heardWords]), [["not-heard", 0], ["as-written", 6]]);
    // A line the recogniser half caught keeps the words it caught: a short line after it that is two of them does not take them.
    const caught = filmWordsAgainstScript([{ number: 1, shot: null, text: "I told you, come to the table." }, { number: 2, shot: null, text: "You come." }], say("I told you come", 1), NAMES)!;
    assert.deepEqual(caught.lines.map((line) => [line.said, line.heardWords]), [["not-heard", 4], ["not-heard", 0]]);
  });

  it("a line heard only where no word could be timed is said without a time", () => {
    // A stretch read as text alone: its words have no times, and are never sure enough to be words nobody wrote.
    const untimed = [{ text: "The goat was in the boat today la la la", startSec: null, probability: 0 }];
    const heard = [...say("It is not possible", .2), ...say("Ade I am telling you the goat looked at me like this", 2.4), ...untimed, ...say("the Yemi Aki Nola abeg go and greet her", 12.5)];
    const words = filmWordsAgainstScript(LINES, heard, NAMES)!;
    assert.deepEqual([words.lines[2]!.said, words.lines[2]!.startSec, words.unwritten], ["partly", null, []]);
    assert.deepEqual(filmWordFindings(LINES, words, shotAt), ["Line 3: nothing like the name tunde is heard; listen to it."]);
  });

  it("a word found by sound has a time: a name heard under the line's own shot keeps a split cut from reading as a lost line", () => {
    // The name is heard in the recogniser's spelling under shot 3, and the rest of the line under shot 4.
    const name: FilmLine[] = [...LINES.slice(0, 2), { number: 3, shot: 3, text: "Adeyemi Akinola, go and greet her." }];
    const heard = film(say("It is not possible", .2), say("Ade I am telling you the goat looked at me like this", 2.4), say("the Yemi Aki Nola", 11), say("go and greet her", 12.3));
    const words = filmWordsAgainstScript(name, heard, NAMES)!;
    assert.deepEqual([words.lines[2]!.said, words.lines[2]!.startSec, words.lines[2]!.endSec], ["by-sound", 11, 13.2]);
    assert.deepEqual(filmWordFindings(name, words, shotAt), []);
  });

  it("places a line's end at the middle of its last word, when the reader measured where the word stops", () => {
    const lines: FilmLine[] = [{ number: 1, shot: 1, text: "It is not possible." }, { number: 2, shot: 2, text: "Stop." }];
    const at = (seconds: number) => (seconds < 2 ? 1 : 2);
    const found = (startSec: number, endSec: number) => filmWordFindings(lines, filmWordsAgainstScript(lines, [...say("It is not possible", .2, .2), { text: "Stop", startSec, endSec, probability: .9 }], NAMES)!, at);
    // Held to the word's start alone, a word begun a fifth of a second before its own shot read as wholly under the shot before (codex on PR 3333).
    assert.deepEqual(found(1.8, 2.3), [], "begun under the shot before, said under its own");
    assert.deepEqual(found(1.2, 1.5), ["Line 2 is heard at 0:01.2 under shot 1, not its own shot 2."]);
    // A read's last word can be given an end later than its own: its middle still falls before the cut.
    assert.deepEqual(found(1.2, 2.4), ["Line 2 is heard at 0:01.2 under shot 1, not its own shot 2."]);
  });

  it("a shot shown in two clips of the cut says its line once, under either of them or over the insert between", () => {
    // Shot 2 of the cut is split round an insert: the line belongs to shots 2 and 4, with shot 3 between them.
    const split: FilmLine[] = [LINES[0]!, { ...LINES[1]!, shots: [2, 4] }];
    const at = (seconds: number) => (seconds < 2 ? 1 : seconds < 4 ? 2 : seconds < 6 ? 3 : seconds < 10 ? 4 : 5);
    const under = (from: number) => filmWordFindings(split, filmWordsAgainstScript(split, film(say("It is not possible", .2), say("Ade I am telling you the goat looked at me like this", from, .1)), NAMES)!, at);
    assert.deepEqual(under(6.5), [], "wholly under its second clip");
    assert.deepEqual(under(4.5), [], "over the insert between its two clips");
    assert.deepEqual(under(10.5), ["Line 2 is heard at 0:10.5 under shot 5, not its own shot 2."]);
  });

  it("a long line half heard names a few of its missing words, and no finding outgrows a receipt", () => {
    const long = Array.from({ length: 100 }, (_, i) => `word${String(i).padStart(3, "0")}x`);
    const line: FilmLine[] = [{ number: 1, shot: null, text: long.join(" ") }];
    const words = filmWordsAgainstScript(line, say(long.slice(0, 60).join(" "), 0, .1), NAMES)!;
    assert.equal(words.lines[0]!.said, "partly"); assert.equal(words.lines[0]!.missing.length, 40);
    const [finding] = filmWordFindings(line, words);
    assert.equal(finding, `Line 1 is partly heard at 0:00.0: not heard, ${long.slice(60, 68).join(" ")} and 32 more.`);
    // Whatever a word is, a finding is held to the 300 characters a receipt takes.
    const wide: FilmLine[] = [{ number: 1, shot: null, text: `heard ${"w".repeat(80)} ${"x".repeat(80)} ${"y".repeat(80)} ${"z".repeat(80)} one two three four five six` }];
    const held = filmWordFindings(wide, filmWordsAgainstScript(wide, say("heard one two three four five six", 0), NAMES)!);
    assert.ok(held.length === 1 && held[0]!.length === 300 && held[0]!.endsWith("…"), `${held[0]!.length}`);
  });

  it("does not take a lone short word for a voice, and does take a lone word that is one", () => {
    const lone = (text: string) => filmWordsAgainstScript(LINES, film(say("It is not possible", .2), [{ text, startSec: 1.6, probability: .95 }],
      say("Ade I am telling you the goat looked at me like this", 2.4), say("The goat was in the boot Tunde", 8.5), say("the Yemi Aki Nola abeg go and greet her", 12.5)), NAMES)!.unwritten;
    assert.deepEqual(lone("I"), []);
    assert.deepEqual(lone("stop"), [{ atSec: 1.6, text: "stop" }]);
  });

  it("does not take a breath for a voice, and refuses a film too long to set beside its script", () => {
    const heard = film(say("It is not possible", .2), [{ text: "mm", startSec: 1.6, probability: .3 }], say("Ade I am telling you the goat looked at me like this", 2.4), say("The goat was in the boot Tunde", 8.5), say("the Yemi Aki Nola abeg go and greet her", 12.5));
    assert.deepEqual(filmWordsAgainstScript(LINES, heard, NAMES)!.unwritten, []);
    const long = Array.from({ length: 5000 }, (_, i) => ({ number: i + 1, shot: null, text: "one two three four five" }));
    assert.equal(filmWordsAgainstScript(long, say(Array.from({ length: 5000 }, () => "word").join(" "), 0), NAMES), null);
  });
});

/*
 * The lines of a scene's script (issue 3355). Gold on Gold's script keeps twenty-four of its lines
 * inside action paragraphs, and a check of a chapter of the film that read its dialogue blocks
 * alone called every one of them words nobody wrote. The blocks here are the scene's own.
 */
const ADE = "adeyemi-ade-akinola";
// The film's cast as its sheets name them: Ade by the nickname his name quotes.
const CAST = [
  { id: ADE, type: "character", name: "Adeyemi \"Ade\" Akinola" }, { id: "ife", type: "character", name: "Ife" }, { id: "tunde", type: "character", name: "Tunde" },
  { id: "mrs-abosede-akinola", type: "character", name: "Mrs. Abosede Akinola" }, { id: "musa", type: "character", name: "Musa" }, { id: "the-club", type: "location", name: "The Club" },
];
const SHE_LOOKS = `She looks at him: straight at him, no smile, long enough to be a decision. Her glass lifts a fraction. She turns back. Ade stands. Behind him Tunde: "Oya! Go, go, go," and then, louder, "Don't say 'Good evening, madam'!" He crosses the full floor with nothing in his mouth. The man beside her looks at Ade's watch and finds a reason to go to the bar.`;
const HER_GOOD_EVENING = `Ife: "Good evening." Her eyes go over him once, the way he reads a balance sheet. Ife: "Your friend is going to fall off his chair." He glances back: Tunde is half out of the booth, delighted. Ade: "He has very little going on in his own life." The corner of a smile.`;
const SPELLING = `She turns her glass slowly on the table. He laughs; she watches him laugh. Ade: "And you are?" "Ife." Ade repeats it: "Ife." Ife: "You say it like you're checking the spelling." Ade: "I am committing it to memory." Ife, a fair imitation: "'Committing it to memory.'" This time she smiles fully.`;
const NUMBER_NAPKIN = `Her friends stand. "May I have your number?" She types into his phone: a number, no name. "You did not save it." "You'll remember who it is." Rising, she picks up the paper napkin from under his glass, damp, the club logo, a wet ring in the middle, folds it once and puts it in her bag. "Goodnight, Ade." Ade: "Goodnight." The gold moves as she turns her head.`;
const action = (text: string) => scriptLines([{ kind: "action", text }], CAST).map((line) => [line.speaker, line.text]);

describe("a scene's script read for its lines", () => {
  it("reads the lines its action quotes, each with the name that introduces it, carried on through \"and then\"", () => {
    assert.deepEqual(action(SHE_LOOKS), [["tunde", "Oya! Go, go, go,"], ["tunde", "Don't say 'Good evening, madam'!"]]);
    assert.deepEqual(action(HER_GOOD_EVENING), [["ife", "Good evening."], ["ife", "Your friend is going to fall off his chair."], [ADE, "He has very little going on in his own life."]]);
    // The answer between two of Ade's lines is a line too, and the script does not say whose.
    assert.deepEqual(action(SPELLING), [[ADE, "And you are?"], [null, "Ife."], [ADE, "Ife."], ["ife", "You say it like you're checking the spelling."],
      [ADE, "I am committing it to memory."], ["ife", "'Committing it to memory.'"]]);
    // Four lines with no name, two people's: none is given to whoever spoke last.
    assert.deepEqual(action(NUMBER_NAPKIN), [[null, "May I have your number?"], [null, "You did not save it."], [null, "You'll remember who it is."], [null, "Goodnight, Ade."], [ADE, "Goodnight."]]);
  });

  it("merges them with the dialogue blocks in the script's order; a script with none in its action is its dialogue, as before", () => {
    const arrival = scriptLines([{ kind: "dialogue", speaker: ADE, text: "I am not going to walk across a club to —" }, { kind: "action", text: SHE_LOOKS },
      { kind: "dialogue", speaker: ADE, text: "Good evening." }, { kind: "action", text: HER_GOOD_EVENING }], CAST);
    assert.deepEqual(arrival.map((line) => line.text), ["I am not going to walk across a club to —", "Oya! Go, go, go,", "Don't say 'Good evening, madam'!", "Good evening.", "Good evening.",
      "Your friend is going to fall off his chair.", "He has very little going on in his own life."]);
    assert.deepEqual(arrival.map((line) => line.speaker), [ADE, "tunde", "tunde", ADE, "ife", "ife", ADE]);
    const plain = scriptLines([{ kind: "action", text: "A lull between songs; the DJ shouts somebody's birthday. Close behind Ade's left shoulder, metallic and soft at once: gold on gold, bangles knocking on a wrist." },
      { kind: "dialogue", speaker: "tunde", text: "Ehen." }, { kind: "dialogue", speaker: ADE, text: "What?" }, { kind: "dialogue", text: "  " }], CAST);
    assert.deepEqual(plain, [{ text: "Ehen.", speaker: "tunde" }, { text: "What?", speaker: ADE }]);
  });

  it("does not make a line of a quote nobody says: a title in a sentence, a sign, a text, words typed; a word after a speech verb is one", () => {
    assert.deepEqual(action("They dance to \"Juju\" until the lights come up."), []);
    assert.deepEqual(action("A sign over the door: \"NO CREDIT.\""), []);
    assert.deepEqual(action(`His phone buzzes. Text: "Oga your mama is at gate. With Madam Bimpe. And Oga Tunde. And Madam Nkechi." He types: "Do not open the gate." Two blue ticks.`), []);
    assert.deepEqual(action(`Tunde's office at the yard, night. On his phone: "This is Tunde. I need to talk to you. About Segun Adekoya." Two ticks go blue in under a minute.`), []);
    // Texts the script sets in italics have no quotation marks to read.
    assert.deepEqual(action("On the edge of the bed in his shoes, he types *It was a pleasure to meet you tonight.* and deletes it. He types *Did you get home safely?* and deletes that too."), []);
    assert.deepEqual(action(`Ade says "Tunde" in the voice he uses for the twins. Ife laughs, low, too long, her hand going to her collarbone, and does not look at Ade at all. Tunde notices that.`), [[ADE, "Tunde"]]);
  });

  it("never guesses who speaks: a name spoken to or looked at is not the speaker, and a name two characters share names neither", () => {
    // Ife is spoken to, and "Mama" is no character's name: the line carried on keeps the first's unknown speaker.
    assert.deepEqual(action(`Mama lowers the plate to her lap. "Mo gbọ́." Then, quietly, to Ife: "Ọmọ mi. Ohun tí o ń wá, kí Ọlọ́run jẹ́ kí o rí i."`),
      [[null, "Mo gbọ́."], [null, "Ọmọ mi. Ohun tí o ń wá, kí Ọlọ́run jẹ́ kí o rí i."]]);
    assert.deepEqual(action(`Ade: "Come." Then, to Ife: "Now."`), [[ADE, "Come."], [ADE, "Now."]]);
    assert.deepEqual(action(`A young man with a drawn-on beard looks Ade up and down, the watch, the shirt, the age, and grins: "Ahhh. So this is your man."`), [[null, "Ahhh. So this is your man."]]);
    assert.deepEqual(action(`Musa crosses the compound himself and knocks: "Oga. The madam's mother."`), [["musa", "Oga. The madam's mother."]]);
    const kemis = [{ id: "kemi-adeola", type: "character", name: "Kemi Adeola" }, { id: "kemi-bello", type: "character", name: "Kemi Bello" }];
    assert.deepEqual(scriptLines([{ kind: "action", text: `Kemi: "Sit."` }], kemis), [{ text: "Sit.", speaker: null }]);
    assert.deepEqual(scriptLines([{ kind: "action", text: `Kemi Bello: "Sit."` }], kemis), [{ text: "Sit.", speaker: "kemi-bello" }]);
  });

  it("held to the lines its action quotes, a film of the arrival hears every line as written; held to its dialogue alone, a greeting inside Tunde's line took Ade's", () => {
    const blocks = [{ kind: "dialogue", speaker: ADE, text: "I am not going to walk across a club to —" }, { kind: "action", text: SHE_LOOKS },
      { kind: "dialogue", speaker: ADE, text: "Good evening." }, { kind: "action", text: HER_GOOD_EVENING }];
    const held = (from: typeof blocks): FilmLine[] => scriptLines(from, CAST).map((line, i) => ({ number: i + 1, shot: null, text: line.text, speaker: line.speaker }));
    const heard = film(say("I am not going to walk across a club to", .5, .25), say("Oya go go go", 3.5, .25), say("Don't say good evening madam", 5, .25), say("Good evening", 7.25, .25),
      say("Good evening", 8.75, .25), say("Your friend is going to fall off his chair", 10.25, .25), say("He has very little going on in his own life", 13.25, .25));
    const all = filmWordsAgainstScript(held(blocks), heard, NAMES)!;
    assert.deepEqual(all.lines.map((line) => [line.said, line.startSec]), [["as-written", .5], ["as-written", 3.5], ["as-written", 5], ["as-written", 7.25], ["as-written", 8.75], ["as-written", 10.25], ["as-written", 13.25]]);
    assert.deepEqual([all.unwritten, all.misplaced, filmWordFindings(held(blocks), all)], [[], [], []]);
    // Read as the review read it before (issue 3355): Ade's greeting at Tunde's time, and both greetings said after it left over.
    const before = filmWordsAgainstScript(held(blocks.filter((block) => block.kind === "dialogue")), heard, NAMES)!;
    assert.deepEqual(before.lines.map((line) => [line.said, line.startSec]), [["as-written", .5], ["as-written", 5.5]]);
    assert.deepEqual(before.unwritten.map((run) => run.atSec), [3.5, 6]);
  });
});

/*
 * Turns (issue 3451). A chapter of clips made apart played each line inside its own clip, with
 * the clip's lead-in before it and its tail after, and the air that left between a line and its
 * answer was measured by nobody: a take's check hears one line, and the wait is between two.
 */
describe("a film's turns: how long a reply waits", () => {
  // Words with a measured end, a fifth of a second each, as the measured reader gives them.
  const timed = (text: string, from: number, step = .3) => text.split(" ").map((word, i) => ({ text: word, startSec: from + i * step, endSec: from + i * step + .2, probability: .9 }));
  const TALK: FilmLine[] = [
    { number: 1, shot: 1, text: "It is not possible.", speaker: "first", scene: "sc_01" },
    { number: 2, shot: 2, text: "I am telling you.", speaker: "second", scene: "sc_01" },
    { number: 3, shot: 3, text: "The goat was in the boot.", speaker: "first", scene: "sc_01" },
    { number: 4, shot: 4, text: "Go and greet her.", speaker: "second", scene: "sc_01" },
  ];
  type Heard = Parameters<typeof filmWordsAgainstScript>[1];
  const turns = (lines: FilmLine[], heard: Heard) => filmTurnsFinding(lines, filmWordsAgainstScript(lines, heard)!.lines);
  // Line 1 ends at 1.3 s; lines 2 and 3 end 1.1 s and 1.7 s after they start.
  const talk = (second: number, third: number, fourth: number): Heard => [...timed("It is not possible", .2), ...timed("I am telling you", second), ...timed("The goat was in the boot", third), ...timed("Go and greet her", fourth)];

  it("counts the replies that start more than 1.2 s after the line before them ended, and gives the longest wait and its time", () => {
    assert.equal(turns(TALK, talk(3, 4.6, 9)), "Turns: 2 replies start more than 1.2 s after the line before them ended; the longest wait is 2.7 s, before line 4 at 0:09.0. Listen to them.");
    assert.equal(turns(TALK, talk(3, 4.6, 6.8)), "Turns: 1 reply starts more than 1.2 s after the line before it ended; the longest wait is 1.7 s, before line 2 at 0:03.0. Listen to it.");
    assert.equal(turns(TALK, talk(1.8, 3.4, 5.6)), null, "half a second is talk");
    // A wait of exactly 1.2 s is not more than 1.2 s: line 1's last word ends at 1.3.
    assert.equal(turns(TALK, talk(2.5, 4.1, 6.3)), null);
  });

  it("is a reply only between two known speakers of one scene: a voice going on, an unnamed line and the next scene are not", () => {
    const late = talk(3, 7, 11);
    const as = (change: (line: FilmLine) => FilmLine) => turns(TALK.map(change), late);
    assert.match(turns(TALK, late)!, /^Turns: 3 replies/);
    assert.equal(as((line) => ({ ...line, speaker: "first" })), null, "one voice going on after a breath");
    assert.equal(as((line) => ({ ...line, speaker: null })), null, "whose an unnamed line is is not guessed");
    assert.match(as((line) => (line.number === 2 ? { ...line, speaker: null } : line))!, /^Turns: 1 reply starts .* before line 4 /, "lines 1 to 2 and 2 to 3 have an unnamed side");
    assert.match(as((line) => (line.number > 2 ? { ...line, scene: "sc_02" } : line))!, /^Turns: 2 replies/, "the wait across two scenes is not a turn");
  });

  it("measures from a last word's measured end only: a line cut short, a word with no end and a line not heard give no wait", () => {
    // "possible" not heard: the line's last heard word ends before the line does, and a wait from there would read long.
    assert.equal(turns(TALK.slice(0, 2), [...timed("It is not", .2), ...timed("I am telling you", 4)]), null);
    // The reader gave no end for the words: where the first line stopped is not known.
    assert.equal(turns(TALK.slice(0, 2), film(say("It is not possible", .2), say("I am telling you", 4))), null);
    // Line 2 is not heard: lines 1 and 3 are not a line and its reply.
    assert.equal(turns(TALK.slice(0, 3), [...timed("It is not possible", .2), ...timed("The goat was in the boot", 6)]), null);
    const heard = filmWordsAgainstScript(TALK.slice(0, 2), [...timed("It is not possible", .2), ...timed("I am telling you", 4)])!.lines;
    assert.deepEqual(heard.map((line) => [line.firstWordSec, line.lastWordEndSec]), [[.2, 1.3], [4, 5.1]]);
  });
});
