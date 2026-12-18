/**
 * Craft skills: how a director does one task, read by Arke when the task begins (design turn 286;
 * issues 3273 and 3278).
 *
 * The authoring skills in `skills.ts` are keyed by a model family and pasted whole into a drafting
 * agent's prompt. These are keyed by task and read in a chat thread through `read_skill`, because
 * they are too long to ride in every turn and only one task needs each. What does ride in every
 * turn is `CRAFT_SKILLS_LINE`: the id of each skill and when to read it. That line is the trigger;
 * a skill nobody is told about is never read, which is exactly how issue 3273 arose.
 *
 * Shipped beside the authoring skills (`coordinator/src/harness/skills/`, copied whole into the
 * desktop build) and never fetched, for the reasons SPEC-019 R-15 gives. Bump `version` whenever a
 * body changes: the read's receipt records `id@vN`, so two cuts judged under different guidance
 * differ for a reason that can be found again.
 */
export interface CraftSkill {
  id: string;
  version: number;
  title: string;
  /** When to read it, as the brief says it. Plain words; it completes "read it ...". */
  when: string;
  /** Shipped Markdown filename beside the authoring skills (never a user path). */
  bodyPath: string;
}

export const CRAFT_SKILLS: readonly CraftSkill[] = [
  { id: "drama-sound-design", version: 1, title: "Sound design for audio drama", when: "spotting an episode for sound", bodyPath: "drama-sound-design.md" },
  {
    id: "continuity-across-cuts",
    // v2: two frames per cut and at most ten cuts a turn. v1 asked for four frames a cut, which
    // spends a turn's 24 frames by the sixth cut of a ten-shot scene.
    // v3: look before writing the shot beside a take, answer from the pictures, and never read a
    // measurement that finds no motion as a still (tested on 0.5.127: all three went wrong).
    // v4: look again each time (0.5.128: in a long thread it repeated a wrong earlier finding).
    // v5: an insert lasts about a second, and a view of shared seats says how they face (the owner's
    // notes on the film, 2026-11-22: a two-second card insert dragged, and a view left to choose drew
    // a corner seat where the next view had two benches).
    // v6: match the shot before as the Cut plays it, and name a hand by what it wears (0.5.131, shot 7:
    // it matched the end of a take the Cut cuts at one second, and two frames put the card in the
    // wrong hand until the card was tied to "the hand that wears the watch").
    // v7: fill the room the place describes, and say who is at a table rather than who is missing (the
    // film's club, 2026-11-23: "Nobody else is in the picture", written to keep strangers out of the booth,
    // emptied the whole room in every shot; with the crowd written in, the same empty view drew it full).
    // v8: name in the first frame only who is in it ("She sits", 2026-11-23: "from Ade's seat" put a man in his
    // white shirt and watch at her table, and her clothes in the crowd line drew her in before she entered).
    // v9: seen from the side, name a hand by where it is as well as what it wears (the owner's notes, 2026-11-24: a
    // wide put Ade's glass in his far hand twice, the watch on the near wrist, until "his near hand" was written).
    // v10: leave a beat before and after each line for split cuts, move the camera as the production does rather
    // than "locked off", and say whether each camera did what its shot asked (the owner's notes, 2026-11-25: about
    // fifty of seventy-seven clips were made locked off, drifted a few pixels and never breathed).
    // v11: keep a spoken line on the speaker's face, a look away in the eyes and in a pause, a grin after the last
    // word (the owner's notes, 2026-11-25: board 15-17 panned to the room mid-line and Tunde's lips stopped).
    // v12: keep where a watcher looks for someone, within a turn of the head, and show what they see through
    // their eyes (the owner's notes, 2026-11-26: Ade turned left in his close shots while every view of her
    // table looked over his shoulder from behind him).
    // v13: let the body play a mocking line word by word while the mouth keeps speaking (the owner, 2026-11-26,
    // on shot 20: the body movement "enhanced the mocking making this feel more human").
    // v14: general craft only, nothing of any one story: no production, character, line or shot (the owner,
    // 2026-11-26). A performance's movements are tied to its words in general terms, and a take that fails at one
    // point is fixed in the edit before it is made again.
    // v15: look at every cut on a page of cuts, and read the cut's own checks first (2026-11-26: a finished scene
    // had forty cuts and a turn could look at ten, two frames each, and nothing checked a line's place or the room
    // before the owner did).
    // v16: whose scene it is (the owner asked for a cut to be watched as a director would, 2026-11-26: every join
    // matched and every line was heard, yet the room was never shown, the talker held 53% of the picture, a look
    // was never followed by the face that looked, the turn was cut from its cause to the action already begun, and
    // the one gesture the scene needed sat a sixth of the frame high behind dancers).
    // v17: the beat either side of a line is material for the cut and is trimmed there, and the person goes on with
    // what they were doing through it (issue 3449: every line of a chapter sat alone in its shot with a look held
    // before and after it, and the beats were left in at full length).
    // v18: before a cut is shown, every join gets a filed verdict, each person is read across the scene on a
    // people sheet beside their sheet picture, each prop and place likewise, and a frame scan of the whole cut is
    // read in order (issue 3451: a chapter of clips made apart went out with a place in four positions, one
    // person's hair three colours and a prop two materials, each clip having passed alone).
    // v19: every shot writes down where each person and prop is as it opens and as it ends, an opening in the
    // ending's words, and a jump is marked (issue 3453: a plan left a person at the hob at the end of one clip
    // and opened the next on her across the room, and nothing compared the two before either was made).
    // v20: check each person against the set's fixed things in every take, place the camera where it can stand,
    // and take an over-the-shoulder over the nearer shoulder (issue 3496: a camera written into a driver's seat
    // moved the driver out from behind the wheel, with every line and face right).
    // v21: the first take of a chain decides every face after it, so each face is held to the person's main photo
    // before it is carried and filed as the take's likeness, and each main photo rides on every take (issue 3498:
    // three takes chained from one another's last frames all carried the first take's face, close and not hers).
    // v22: a carried frame with a road in a window can drive a parked car away, so a parked vehicle is made fresh
    // from references and framed tighter, and every take is checked for a world that moves and filed as the look's
    // set (issue 3500: half the carried takes in a parked car came back with the street sliding past its windows).
    // v23: never cut between two shots of the same people from one angle, cover a scene before cutting it (the
    // car's set-ups too), rig the camera to a parked car, and send only pictures that wear the scene's clothes
    // (issue 3513: a remade scene ran seven cuts from one windscreen two-shot, drifted a handheld camera 65 px
    // in a parked car so it read as driving, and dressed her from a costume picture in another top).
    // v24 (epic 3511): what every take must keep is written once as the Score's locks, by kind, said in every
    // clip's prompt and held before and after each take; set-ups are named by letter.
    version: 24,
    title: "Continuity across cuts",
    when: "before you plan, review or change a shot beside one that has a take, and before you review a cut",
    bodyPath: "continuity-across-cuts.md",
  },
  {
    // What the local route did on the film (2026-11-21/22): it spoke a sentence of feeling written in
    // the prompt, invented talk after a line, and put a watch on both wrists.
    // v2: v1 said to name the bare wrist, which take 7d had already disproved; three takes drew the second
    // watch once the other hand showed, and what held was keeping that hand out of the shot.
    // v3: it speaks the line anew rather than playing the voice given, and garbled one (shot 8, 2026-11-23).
    // v4: the first-frame sibling opens on the start frame exactly and takes 2,000 characters (shot 5,
    // 2026-11-23: the same moment from a new angle matched there, and Arke's wording ran to 2,007).
    // v5: someone who enters after the first frame comes out a stranger on the first-frame route; the
    // reference route kept her look and, with the start frame riding, the glass at the cut; a tighter shot
    // kept her crossing behind him; the first-frame route does not always hold before moving (shots 10 and
    // 11, 2026-11-23).
    // v6: a face the start frame hides comes out a stranger on the first-frame route, as an entrant does
    // (shot 5, 2026-11-23: Ade lifted his head from the table into another man's face).
    // v7: quote a spoken line whole, a silence cut into the voice line holds a wordless beat, and a take's sound
    // may carry music (the owner's notes, 2026-11-24: shot 4 invented words until its line was quoted; the goat's
    // face got its second from a 1.25 s pause; the lull's take had the club's drum under it).
    // v8: general craft only, nothing of any one story: no production, character, line or shot (the owner,
    // 2026-11-26). A mouth with no line is cut out in the edit before a take is made again.
    id: "local-h3-video",
    version: 9,
    title: "Writing for local H3 Reference Video",
    when: "before you write or change a shot's prompt for either local H3 video route (Reference Video, or the first-frame H3 Video)",
    bodyPath: "local-h3-video.md",
  },
  {
    // The owner's notes on the film's cut (2026-11-22): the club's music pumped with ducking, a shot
    // left a mouth moving with no line, and an insert held too long.
    // v2: a take that talks before its line gets the line started under it, and the close shot cut in mid-sentence
    // (the owner's notes, 2026-11-24: the opening wide talked from 0.72 s; the goat line now starts there).
    // v3: split the cuts in a conversation, one room tone under every take with a take's own sound gated to its
    // voice and clear hits, and a laid line placed by the take's voice (the owner's notes, 2026-11-25: no line
    // crossed a cut, the room changed at every cut, and five re-read lines sat 60 to 120 ms off the lips).
    // v4: watch and listen before showing a cut: every line in its own shot against the script, the mouths, the
    // room's level shot by shot, and each version made from the last one accepted (the owner, 2026-11-26: a cut
    // sent with shots 19 and 20 silent, their lines over shot 9, and the previous day's sound notes undone), and
    // a room tone that never repeats (the same day: a 6 s crowd clip looped nine times, "the same laughing").
    // v5: general craft only, nothing of any one story: no production, character, line or shot (the owner,
    // 2026-11-26). Check that a take says every word laid over it (a laid line's end played over a laugh), and fix
    // in the edit first.
    // v6: the listening before a cut is shown is one call, `review_export`, which hears the film against its lines
    // and names where the room drops (2026-11-26: transcribing a film a minute at a time was refused on film sound).
    // v7: the commands the Cut now has for a room, named where the craft asks for them: a track that holds under
    // speech, an even-power join, a gate on a take's sound, every line at one loudness, a room laid from pieces
    // (2026-11-26: a scene's sound was mixed by a script outside the Studio because the Cut could do none of them).
    // v8: measure how long each reply waits and close the wait at the head of its take (the owner, 2026-11-26:
    // "Ades response is a second or so too late"; measured, 1.4 to 2.9 s, each take's ready second left in); the
    // room's music may come up a little on a wordless shot of the room; and a sound the page names is not owed to
    // the screen (the owner on a laid effect for a sound the book describes: "It does not work as an adaption").
    // v10: the agent can check a visible mouth against isolated dialogue in the finished film.
    // v11: how a conversation is paced (the owner, 2026-12-11). One scene was first stop-start; then every reply came
    // in on the last word of the line before ("a bit too fast and it sounds like you have some words repeating", though
    // no word was); then each reply had a wait of its own, the rushed lines were slowed, and it was "perfect".
    id: "sound-and-pace",
    version: 11,
    title: "Sound and pace in the cut",
    when: "before you change the Cut's music, mix or effects, or where a clip starts and ends, and before you show anyone a cut or an export",
    bodyPath: "sound-and-pace.md",
  },
  {
    // The owner's question (2026-11-25): whether Arke could choose which shots go into each clip, aimed at
    // a length shorter than the route's cap. The packer filled every board to the cap and cut wherever
    // the seconds ran out, in the middle of an exchange as often as not.
    // v2 (issue 3449): a scene is planned in beats, each one continuous take with both faces in the frame where
    // the listener matters, never one shot a line; and its clips are made one at a time, each watched before the
    // next. Midnight Kitchen was seventy-five shots for six and a half minutes, made as seventeen clips at once.
    // v3 (issue 3455): v2's "never one shot a line" could not be done, since a shot holds one line, and the
    // direction craft said the opposite. A line keeps its shot; shots that share a set-up are sent as one
    // unbroken take; a change of view or camera is the cut. What v2 warned against is a cut a line.
    id: "board-seams",
    version: 3,
    title: "Boards and their seams",
    when: "before you set a scene's board target, split or merge its boards, or plan its video",
    bodyPath: "board-seams.md",
  },
  {
    // From a cheat sheet on directing AI actors that the owner passed on (2026-11-28), checked against what
    // the film's takes had already shown: judge each take before the next; make the same words again before
    // changing them when nothing in them asked for the fault; lock what landed; one or two fixes a round;
    // keep the exact prompt of every take used; about five takes a clip, and past seven build it in the edit.
    // What the film added: the faults its words caused (a mood acted out, a loud room shouted, a keep-out that
    // drew the thing) came back in every take, while a stray dancer or a glance back came once; a good
    // movement on the wrong person is carried by describing it exactly.
    id: "takes-and-revisions",
    version: 1,
    title: "Takes and revisions",
    when: "before you ask for a new take of a shot or a board, or change its prompt after a take, and whenever you judge a take",
    bodyPath: "takes-and-revisions.md",
  },
  {
    // From a lens-and-light workflow for reference plates that the owner passed on (2026-11-28): a video model
    // copies what it sees in a reference more than what it reads, so the lens and the light are drawn into the
    // place plates (an anamorphic lens's oval bokeh, bent edges, soft corners, restrained flare), hard light
    // plates hold off the even exposure models drift to, a person's sheet is got in one or two generations
    // because each edit softens it, and a short look line rides every shot. What the film had shown already
    // agrees: a person picture's pose, expression and hair came back over the words until the picture changed.
    // v2 (issue 3449): a costume picture is drawn at ease and doing something, with a relaxed, neutral face, and a
    // second picture rides where a scene asks a range. Midnight Kitchen's two costume pictures were catalogue
    // poses, square to the camera with the arms hanging, one scowling and one smiling, and nearly every take
    // copied the stance and the face, a hurt line played smiling among them.
    id: "reference-plates",
    version: 2,
    title: "Reference plates: lens, light and faces",
    when: "before you draw a place, light or person picture that a clip will take as a reference, or write a scene's look into its prompts",
    bodyPath: "reference-plates.md",
  },
  {
    // Issue 3449. Midnight Kitchen, a feature's third chapter, was made as seventeen Wan clips from seventy-five
    // shots, and the owner's verdict was that it looked like a real film and the acting was incredibly poor. The
    // shots had asked for it: "hands at his sides" twenty-one times, "neither moves" twenty-four, a third of their
    // timed beats a look, a wait or a hold, and nothing of what anyone wanted or felt. The takes that played all
    // had business in the room. A shot now carries a performance note, and this is how one is written and judged.
    // v2 (issue 3452): a take is judged from its strip and the judgement filed, and the same look says whether
    // everyone named is in from the first frame, whether a light changed with nothing to change it, and whether
    // the camera did what its words said. A later take had a person fade in two seconds late, a roof light come
    // up by itself and a camera push through a windscreen it was told to stay in front of, and no check saw them.
    // v3 (issue 3496): each person is held to where the shot puts them in every take, and filed as the look's
    // places; and the camera goes where a camera can stand, an over-the-shoulder over the nearer shoulder.
    // v4 (issue 3498): each face is held to the person's main photo and filed as the look's likeness, the first
    // take of a chain checked before anything opens on it, and each main photo sent on every take.
    // v5 (epic 3511): where a scene has a Score, its direction is written there with set-score, a beat's intent
    // turned into staves (turn 291 rule 13): a verb a line, every look with its moment, the nots that would make it
    // obvious. A night of a feature's second chapter played a seduction as a stare.
    // v6: laughs are measured (the owner, 2026-12-11): the teller laughs less than the hearer, both laugh out loud
    // only at a line worth remembering, and a conversation has few such laughs. In one shot she laughed before the
    // joke was told and he laughed at it as hard as she did.
    id: "directing-performance",
    version: 6,
    title: "Directing performance",
    when: "before you write or revise a shot with a person in it, and when you judge a take of one",
    bodyPath: "directing-performance.md",
  },
  {
    // Issue 3504. A feature's second chapter was scripted from the book's quoted lines alone, each kept word for
    // word, and its author found the scenes "far too abrupt", as if they were just cuts from the book: a novel's
    // narration reports half of every conversation and answers its lines, and none of that reached the screen.
    // Nothing said how a book's dialogue becomes talk, so the book's lines stay word for word, the reported talk
    // and the small turns between them are written in the people's own voices, and every added line is marked
    // for the author to keep or strike.
    // v2 (issue 3509): re-adapting a scene that already has a script. Its author asked how to bring a scripted
    // chapter back to the book without losing a beat: six book lines and the question opening a drive had been
    // dropped, and the talk the narration reports was never spoken, each found by eye or by a script outside the
    // Studio. Read get_script_against_chapter first, place each of the chapter's beats, restore every dropped line
    // in its place, speak the reported talk, keep every unchanged block's id so its shots stay current, and offer
    // the whole of it as one script card.
    id: "screen-dialogue",
    version: 2,
    title: "Dialogue for the screen",
    when: "before you write or revise a scene's script from a book or chapter, when asked to re-adapt a scene from its chapter (\"re-adapt this scene from <chapter>\"), and before you add or cut a line of dialogue",
    bodyPath: "screen-dialogue.md",
  },
  {
    // Design turn 294, step 3 (SPEC-036 R-52): Arke spots a scene once its takes are cut, on each take's own
    // clock, as the Sound view's cues, and offers them as one Spot scene card. A dub is made from the cues.
    id: "sound-spotting",
    version: 1,
    title: "Spotting a filmed scene's sound",
    when: "before you spot a filmed scene's sound on its cut (its Sound view's cues)",
    bodyPath: "sound-spotting.md",
  },
];

export function craftSkill(id: string): CraftSkill | null {
  return CRAFT_SKILLS.find((skill) => skill.id === id) ?? null;
}

/** The trigger every video thread carries: each skill's id and when to read it. */
export const CRAFT_SKILLS_LINE = `Craft skills you can read with read_skill, by id: ${CRAFT_SKILLS.map(
  (skill) => `${skill.id} (read it ${skill.when})`,
).join("; ")}.`;
