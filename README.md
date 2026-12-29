<div align="center">

<img src=".github/assets/readme-banner.png" alt="Arke Studio. The world is the asset. Build the world once. Develop every production from it." width="100%">

Build your world once as a durable creative foundation. Every story, audiobook, film, episode
and interactive experience you make from it draws on the same source and stays consistent
because they share it.

[![CI](https://github.com/michaeljosiah/ArkeStudio/actions/workflows/ci.yml/badge.svg)](https://github.com/michaeljosiah/ArkeStudio/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/michaeljosiah/ArkeStudio?label=release)](https://github.com/michaeljosiah/ArkeStudio/releases/latest)
[![Licence](https://img.shields.io/badge/licence-AGPL--3.0-black)](LICENSE)

**[Download](#get-it) · [Extend](#extend-studio) · [Write](#write-in-a-room-that-knows-your-world) · [Talk](#one-chat-from-anywhere) · [Listen](#the-book-reads-itself-aloud) · [Mix](#audio-studio) · [Publish](#publish-a-private-edition) · [Film](#from-script-to-screen) · [Drama](#audio-drama) · [Draw](#graphic-novels) · [Music](#music) · [Player](#arke-player-and-the-worlds-guide) · [Anywhere](#on-every-screen-you-use)**

</div>

---

## Extend Studio

**Build and share your own tools without changing Studio’s code.** Install a pack
offline from **Settings → Extensions** and share it as a single file.

If every spell costs a memory, give Arke a [writing skill](docs/extensions/skills.md) to
check that the caster pays the price. Making a film? Add [fireflies](docs/extensions/effects.md)
to a night scene. They stay in your cut even if you remove the pack.

**Try a starter.** [Download the 13 example packs and SDK](https://github.com/michaeljosiah/ArkeStudio/releases/download/v0.5.185/ArkeStudio-Extensions-0.5.185.zip),
unzip the kit and install `samples/river.arke-extension`. [Preview The Forgotten Ford](docs/extensions/starters.md#copy-the-two-sheets)
and accept two linked sheets. They stay in your world after you remove the pack.
This example works offline and uses no paid services.

[Explore the examples](docs/extensions/README.md) · [Build your first pack](docs/extensions/workshop.md) · [Catalogue pilot](docs/extensions/publishing.md)

The public catalogue is still in testing. Use **Install from file…** in the [Windows release](#get-it).

## What's new

- **Audio Drama.** A story adapted for the ear: a script of lines, sound and silence with the
  novel beside it, takes heard in context, an episode mixed in Audio Studio and an edition
  published as a podcast or an archive. [See it →](#audio-drama)
- **Graphic novels.** A book planned and drawn page by page, each panel's picture and
  lettering checked before you accept it, then read in the app or exported as CBZ, PDF and
  EPUB. [See it →](#graphic-novels)
- **Arke directs the film.** A place keeps its set and camera positions on a Plan, the
  production keeps one Look, and every shot, take and cut carries a list of checks.
  [See it →](#direct-the-film-with-arke)
- **Music.** Albums, singles and soundtracks made from the world's music takes, sequenced
  with gaps and crossfades. Music videos are cut to the song. [See it →](#music)
- **Arke Player and the Guide.** Export a book, a story, a comic or an album as a package
  for the phone app, with a Guide to the world that reveals only what a reader has reached.
  [See it →](#arke-player-and-the-worlds-guide)
- **More in the cut.** Text clips, clip speed and reverse, sound fades, a film grade and
  grain, and accepted shots brought in from another production. [See it →](#text-speed-and-shots-from-elsewhere)
- **Clean up.** A world's duplicate copies, old mixes and unused takes, sized and held
  before anything is removed. [See it →](#clean-up-a-world)
- **A Stage that builds the shot with you.** Arke blocks a scene in small steps you watch land:
  a room from the kit, lights, posed figures and a camera matched to a photo of the place. It
  then writes the video prompt as timed cuts, with the blockout attached. [See it →](#block-it-out-with-arke)
- **A writing room that knows your world.** The chapter editor is rebuilt around the page.
  Names in the prose link to the cast, `@` and `/` reach the world and Arke from the caret, and
  Arke's edits wait in the text itself to be kept or refused. [See it →](#write-in-a-room-that-knows-your-world)
- **Audio Studio.** A chapter's narration, character voices, effects, ambience and music,
  arranged together on a 48 kHz stereo timeline whose cues follow the story. [See it →](#audio-studio)
- **One Chat, from anywhere.** Arke opens from the title bar of every screen, keeps its subject
  while you move, and takes pictures, files and your voice. [See it →](#one-chat-from-anywhere)
- **Private editions.** A story compiles into an EPUB to read and an M4B audiobook in Arke's
  narration and your cast's voices, checked for formatting and style first. [See it →](#publish-a-private-edition)
- **Atmosphere for film.** Particle effects that can react to the soundtrack, Air Particles
  with physics, blend modes and crossfades, with every Arke suggestion reviewed before it
  lands. [See it →](#atmosphere-crossfades-and-particles)
- **Your phone.** Pair it once and the writing room, the player, Audio Studio and Chat all
  fit the screen in your hand. [See it →](#on-every-screen-you-use)

## The idea

Most creative tools are organised around *projects*. You make a short film, and when it's
finished the film is the artefact. The world it was set in exists only in your head and
across a folder of notes.

Arke Studio inverts that. **Your world is the foundation.** Productions — novels, audiobooks,
films, episodes, interactive experiences — are what you develop from it, and a change to a
character lands in all of them.

That inversion is the whole product. Because the world is a real, versioned record rather
than a folder of documents, it can be *consulted*: asked whether something contradicts
what's already true, told what changes when a character does, and cited automatically by
everything it produces.

<div align="center">
<img src=".github/assets/readme-world.png" alt="The Undersong: a world page showing its cast fanned like held cards, the canon version, and two doors — continue the production in progress, or write against an open canon thread." width="100%">

*One world, on your disk, at a version. The cast, the canon and the doors back into
whatever you were making from it.*
</div>

## Three mechanics

Everything else is surface.

**1. Authored facts enter through an accept.** Sheet edits, canon entries and scene drafts
arrive as *proposals*. Each is checked against canon, each shows what it would ripple into,
and each waits. Generated takes and operational records land as work happens; acceptance
controls what the authored work cites and uses.

**2. Canon refuses rather than guesses.** The world answers only from what is written, with
a citation per claim. Asked something it cannot support, it says so, cites the closest
entries it has, and offers to open a thread. It never invents behind your back.

**3. Identity travels.** A character is a main photo and one composite sheet. Those two
images follow them into every frame, on every provider that accepts references, so
consistency is structural rather than a function of prompt luck.

## Core concepts

| | |
|---|---|
| **World** | The asset. Holds the cast, the places, the factions, the canon, the tone and the look. |
| **Canon** | What is true. Versioned, typed (rule, lore, timeline, faction, tone), and answerable, including "the canon doesn't know, and won't guess." |
| **Art direction** | The world's visual language: a master look, a style description, a version. Every image inherits it; every exception says where it came from. |
| **Sheet** | A character, location or faction. Versioned, with a voice and an identity kit of two images. Sketch until you lock it. |
| **Production** | A story, film, album or game drawn from the world. Shares the cast and canon by reference. Nothing is copied, nothing is forked. |
| **Chapter** | The unit of a story production, with four views: **Chapter**, its production home; **Manuscript**, the page you write on; **Audiobook**, who reads what; and **Audio Studio**, the mix. |
| **Scene → Shot → Take** | The unit of work is the shot. Each is its own brief and its own retry. Accepted takes assemble the cut. |
| **Stage** | A shot's camera and blocking, worked out in 3D before you spend on a generation: cast and set placed once per scene, camera keys per shot. |
| **Artifact** | Recordings, documents, references. Filed by provenance, so anything that cited a sheet lands against it automatically. |
| **Publication** | A finished edition — a video, or a book with its audiobook — compiled out of the world into files that play and read without it. |

## How it works

Every authoring surface in Arke Studio follows one loop:

```
   talk it through  ──▶  a proposal  ──▶  checked against canon  ──▶  accept or discard
                                              │
                                              └── what else this changes, before you decide
```

You describe what you want in your own words. Arke drafts it, tells you what it checked and
what it would ripple into (*"14 reference images predate this change; scene 4's brief
re-renders its cast block; 3 productions pick it up on their next dispatch"*), and then waits.

**AI-authored changes wait for acceptance.** Jobs, reviews and generated takes exist as
operational records; the gate controls what proposed work becomes committed. Authors can
also save their own chapter edits directly.

## Write in a room that knows your world

A story production is a book, and every chapter opens on its manuscript: the page and nothing
else. One slim bar above it holds the chapter's views, its word goal, Focus and Compare. The
chapter's number and title are the top of the document, not a form above it.

<div align="center">

<img src=".github/assets/readme-writing-room.webp" alt="The manuscript of chapter 1, The corner booth: the page alone under one slim bar, character names underlined in their speaker colour, and Tunde hovered — a card with his face, his reading voice, the chapters he appears in, and Open and Ask Arke." width="100%">

*The editor knows who it is writing about. Every person and place from the world is
recognised in the prose; hover a name for their face, their voice and where else they appear.
The underline is decoration only — the manuscript stays plain Markdown.*

</div>

Arke works in the page with you rather than in a chat window beside it. Everything it writes
arrives the same way: in place, marked as its own, and yours to keep or refuse.

<table>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/readme-write-ask.webp" alt="A sentence selected, the format bar showing bold, italic, quote and Ask Arke, and Ask Arke's menu open: an ask field, then Tighten, Expand, Simplify, Make it vivid, Change tone, Check against style, Critique and Open in Arke.">
<br><b>Ask Arke about any selection.</b> Tighten, expand, simplify, make it vivid or change
its tone — or type your own ask. Critique and style checks reply rather than edit.
</td>
<td width="50%" valign="top">
<img src=".github/assets/readme-write-edits.webp" alt="Arke's Tighten edits in the prose: removed words struck through in red, added words in green, Keep and Refuse beside the change, and a held bar reading Tighten, 3 edits, 38 to 34 words, 1 of 3, Refuse all, Accept 3 of 3.">
<br><b>Edits wait in the prose.</b> Each change is struck through and written in, kept or
refused one at a time. Ask again for up to three versions, then accept the ones you want.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/readme-write-continue.webp" alt="Two paragraphs of grey text after the caret, Arke's continuation, with a bar reading Continue, 41 words, 1 of 3, Discard, and Keep with the Tab key.">
<br><b>Continue from the caret.</b> Arke's next lines appear in grey after your cursor.
<kbd>Tab</kbd> keeps them; anything else and they are gone.
</td>
<td width="50%" valign="top">
<img src=".github/assets/readme-write-review.webp" alt="Review notes in the margin beside the words they quote: a continuity contradiction, Chapter 3 has the flight at six, with Fix, Intentional and Dismiss; and a clarity note that She is unnamed until Ade reaches her.">
<br><b>Review notes beside the words they quote.</b> The chapter review checks continuity and
clarity against the rest of the book. Fix it, mark it intentional, or dismiss it.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/readme-write-mention.webp" alt="An @ typed after a line of dialogue, and a menu listing this chapter's people first — Ife, Ade, Tunde, each with a face and how many lines they have here — then places: The club and Lagos.">
<br><b><code>@</code> brings in the world.</b> This chapter's people first, then the whole
cast, then places — each with their face and how much they speak here.
</td>
<td width="50%" valign="top">
<img src=".github/assets/readme-write-commands.webp" alt="A slash menu at the start of an empty line: Arke's commands Continue, Describe and Dialogue for first, then Heading, Scene break and Quote.">
<br><b><code>/</code> puts Arke first.</b> Continue, Describe… and Dialogue for… sit above the
formatting commands, so the next line is always one keystroke away.
</td>
</tr>
</table>

Beyond those: **Compare** shows two versions side by side with Restore. **Focus** makes the
window the page, lights the paragraph you're in and dims the rest. A **new chapter** starts
from a short brief — synopsis, point of view, when it happens, its word goal — and Arke can
draft from it, draft the opening, or plan the beats. Bring an existing book in as a `.docx`
— Arke says which chapters it found before anything is written — and take it out again as
`.docx` or EPUB.

<div align="center">

<img src=".github/assets/readme-chapter-view.webp" alt="The Chapter view of The corner booth: a cinematic hero picture behind the title and synopsis, Listen and Review, the cast as cards with their reading voices, and four progress steps — Written, Cast, Read, Mixed — each with its next action." width="100%">

*Step back from the page to the **Chapter** view: the chapter's picture, its cast and their
voices, and how far it has come — written, cast, read and mixed — with the next step for each
one a press away.*

</div>

## One Chat, from anywhere

Arke opens from the same mark in the title bar of every screen. It knows what you're looking
at — the world, a production, a shot, a chapter — and the conversation stays put while you
move around, so you can check a frame or a character sheet without losing the thread.

<div align="center">

<img src=".github/assets/readme-chat.webp" alt="The Saltlight storyboard with Builder Chat open beside it: the author asks Arke to bring out the first light on the water, and Arke replies that it has prepared a warmer opening for shot 4 to review alongside the current one, with the frames attached." width="100%">

*Builder Chat beside a film's storyboard. Arke's answer is a proposal to review, not a change
already made.*

</div>

Attach a picture or a file, dictate instead of typing — transcribed on your machine and left
as a draft until you send it — and turn on **Read replies** to hear the answers aloud. The
model chip searches every provider you've connected, shows what each model can do and costs,
and keeps the effort setting beside it.

## The book reads itself aloud

Read a chapter or the whole book: the narration in the narrator's voice and each character in
their own, priced once before anything is spent.

<div align="center">

<img src=".github/assets/readme-audiobook.webp" alt="The audiobook page of Na love or Juju: the cover art as a backdrop behind the title, Continue at chapter 1, Export and Read the book with its price, and the cast as tall portraits — the narrator, Ade, Tunde and Ife." width="100%">

*The audiobook page is a show page: the cover as a backdrop, Continue first, the whole book's
price on one press, and the cast as portraits — the chapters follow beneath as episodes.*

</div>

How a narrator should play a character is written once, on that character's Voice tab, and
every book that reads them inherits it. A director pass groups a chapter into natural beats
instead of a block per paragraph, and a speaker you set on a line by hand always wins over
the one Arke worked out. A long read keeps running when you move to another world, and stays
in one row of the Activity panel while it does.

<div align="center">

<img src=".github/assets/readme-listen.webp" alt="The Listen player on chapter 6, The harbour: a painted harbour at dusk filling the frame, a two-line caption of the sentence being read, the chapter's transport, and Slow push switched on." width="100%">

*Listen is a player, not a file list. The picture of the moment fills the screen with a
gentle slow push, and short captions follow the words as they're spoken.*

</div>

The same player exports as a package you can open anywhere, or renders to an MP4 — 16:9 or
9:16 — with the captions burned in.

## Audio Studio

A cast reading is the start of an audiobook, not the end of it. **Audio Studio** is where a
chapter becomes a mix: the narrator and each character on their own track, effects, ambience
and music beside them, and the script in the middle of the screen so you always know which
line you're hearing.

<div align="center">

<img src=".github/assets/readme-audio-studio.webp" alt="Audio Studio on chapter 1 of Undersong, The harbour: the Library of takes, effects and beds on the left; the script in the centre with Mara's line selected; a six-lane timeline below with narrator, Mara, Elias, effects and music; the Inspector on the right showing Mara's clip placed at seven seconds and following the script sequence; and a review bar comparing Current and Suggested." width="100%">

*Select a line and its performance lights up on the timeline; select a clip and its line
lights up in the script. Mara's longer take is waiting as a Suggested version, its three
changes counted before anything moves.*

</div>

**Cues follow the story.** A clip is placed by a rule as well as a time. It follows a passage
— the door closes at the end of Mara's line — spans a range, like harbour rain from arrival to
departure, or stays fixed where you put it. When a take gets longer, linked cues move with it
and fixed ones don't.

**Replacements are reviewed, never swapped underneath you.** A new take opens Current and
Suggested on one clock: what moves, what stays, which trims need another look. Apply is one
undoable step. Keep Current changes nothing.

**A real mixing surface.** Trim, split, crossfade, loop beds, duck music under speech, set
levels, mute and solo, and bring in your own recordings. The arrangement is 48 kHz stereo at
exact sample positions with twenty steps of undo that survive closing the app, and the one
mix it produces is what Listen, video exports and publication all play.

**Arke can propose an arrangement** — overlaps, reactions, beds — and it arrives as a
Suggested version you compare and apply yourself. Releasing a protected clip or leaving a
passage out of the mix are decisions only you can make.

## Publish a private edition

When the book is ready, **Publish** compiles it into an edition: an EPUB to read and an M4B
audiobook in Arke's narration and your cast's voices, under one title and one cover.

<table>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/readme-publish-edition.webp" alt="The Publish dialog for Saltlight, a private edition: title, author, edition name, language and description, a cover, and two things to make for readers — Book as EPUB and Audiobook as M4B.">
<br><b>One edition, read and heard.</b> Choose the chapters, the cover and the formats.
A formatting and style review runs first, and an approved fix flags the narration it affects.
</td>
<td width="50%" valign="top">
<img src=".github/assets/readme-publish-ready.webp" alt="Your edition is ready: Saltlight by M. Josiah, six chapters, 18,240 words, two hours fourteen minutes, with Saltlight.epub and Saltlight.m4b, each with a way to open it and Save a copy.">
<br><b>Files you own.</b> Open the EPUB in Kindle or another reader and the M4B in an
audiobook app. Nothing is sent anywhere unless you send it.
</td>
</tr>
</table>

A film publishes the same way: the cut compiles into a portable video publication — the
picture, selectable caption tracks and a manifest that verifies every file — delivered as a
folder or a ZIP. Every edition outlives the working copy it was made from, and plays from
**Publications** without the world.

## From script to screen

In a video production the same loop carries a scene from a written beat to a finished cut, and
every stage of it is a screen you actually work in — not a black box between "generate" and "done."

<div align="center">

<img src=".github/assets/readme-storyboard.webp" alt="A scene's storyboard: four shots as cards, three frames already generated, Arke's dock offering to review continuity or generate the last one." width="100%">

**The storyboard writes the shot list with you.** Each shot is its own brief, its own
frame and its own retry. Arke reads the scene and tells you what's still missing — here,
one frame out of four.

<br>

<img src=".github/assets/readme-stage.webp" alt="The Stage in full screen, lit: a hotel lobby at night with lifts, armchairs, a planter and warm practical lights, Ade seated in blue and Ife crossing in pink, the camera written as Wide, Eye and Front at 18 mm, locked off, and both figures' marks on the timeline below." width="100%">

**The Stage blocks the shot before you spend on it.** Cast and set are placed once per
scene, lit, and seen three ways: as greybox, lit, or wearing a photo of the real location.
The camera is written in words (size, angle, side, lens and move) and worked out in code, so
"medium, low, from the left" lands where a camera operator would put it. Every shot previews
as a playblast. Describe a change in a sentence, or move the keys yourself.

<br>

<img src=".github/assets/readme-bench.webp" alt="The Bench: an image-to-video generation with a keyframe and a written prompt, voice references switched on, a take playing back beside six others." width="100%">

**The Bench dispatches with everything attached.** A keyframe, a written prompt, voice
references, the model and its price, all in one row. Every take is kept until you discard
it, so a regenerate is never a gamble on losing what you had.

<br>

<img src=".github/assets/readme-cut.webp" alt="The cut: a multi-lane timeline with picture, dialogue, ambience and music, one shot still uncovered, Arke reporting what it assembled." width="100%">

**The cut assembles itself from what you've accepted.** One pass places every shot's
picture in script order, conforms the subtitles, and lays an ambience bed under the
scene; dialogue and music are lanes in the same timeline, worked in the same way. Gaps
are called out by name rather than left silent.

<br>

<img src=".github/assets/readme-activity.webp" alt="The Activity panel: two items needing a decision, three jobs running with a cancel button, a spend alert, and a finished job's receipt." width="100%">

**Nothing runs unwatched.** Every dispatch and every voice line lands in one panel — what
needs your answer, what's running right now with Cancel on every job still stoppable, and
what a failure actually said before you retry it. Spend is tracked against a threshold you
set, and every receipt keeps its estimate's own tilde — nothing is claimed as measured until a
provider actually reports what it charged.

</div>

[Make your first dialogue scene](docs/make-your-first-dialogue-scene.md) with two local
voices and four shots. Move a reaction cut without moving the words, then check the film.

Trying a scene at low resolution? [Compare a draft, a remake and an upscale](docs/film-takes.md)
in the optional Topview workflow.

### Block it out with Arke

Build with Arke turns a written beat into a staged scene. It works through a set of stage tools
rather than one long answer, so each step lands where you can see it, and it checks its own
work before it stops.

<div align="center">

<img src=".github/assets/readme-stage-build.webp" alt="Build with Arke at work on shot 1: a log of finished steps (read the plate, read the sheets, an 8 by 12 by 5 metre room, an armchair, table, planter, palm and lamp from the kit, lights from the plate, Ade sitting, Ife walking 3.3 metres to lean on him, the camera, a render of shot 1 beside the plate, a 0.81 plate match) and a check still running, with the lit lobby filling in behind it." width="100%">

**Every step is on the stage as it lands.** Arke reads the plate and the character sheets,
builds the room, lights it from the plate, places and poses the cast and sets the camera.
Then it renders the shot, compares it with the plate, and checks the 180° line, the distances
between figures and how fast they move.

</div>

<table>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/readme-stage-plate.webp" alt="Shot 1 through the camera in the Plate look: the lobby photo projected onto the set, Ade in his armchair, and the plate's settings beside it: 540 by 960, matched to shot 1 at 18 mm with a 1.05 metre horizon, a 0.81 match, and Match camera.">
<br><b>Build from a location plate.</b> A photo of the place becomes the set's surface and
its reference. The plate names the shot it matches, with its lens and horizon, and goes into
the video prompt as Image 1.
</td>
<td width="50%" valign="top">
<img src=".github/assets/readme-stage-pose.webp" alt="Ife on her last mark in close-up, a jointed pink figure leaning down with her left hand on Ade's left shoulder, and the figure settings beside her: Lean on, Left hand, on Ade's left shoulder, looking at Ade.">
<br><b>Figures that pose.</b> Jointed figures sit, lean, reach and look at each other. A hand
rests on a named point, here Ade's left shoulder. A turn too fast to read is flagged with the
time it needs.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/readme-stage-board.webp" alt="Board 1 from above: four numbered cameras on the lobby floor, a 12-second track cut into Wide, Ade, Ife and Two-shot, both figures' lanes running across the cuts, the 180-degree line clear, and the cut animatic filed.">
<br><b>One action, four cameras.</b> A board stages the action once across several shots,
puts a camera on each and cuts them into one animatic. The line check covers every cut.
</td>
<td width="50%" valign="top">
<img src=".github/assets/readme-stage-prompt.webp" alt="The Bench set to video: the plate, Ade's and Ife's pictures and the board's animatic attached as Image 1, Image 2, Image 3 and Video 1, a prompt written as timed cuts from 0 to 12 seconds, and Follow set to Camera only.">
<br><b>A prompt the video model can follow.</b> References are numbered as they go in, the
action is written as timed cuts, and the blockout rides along as Video 1. Follow decides
whether the model copies only the camera or the action too.
</td>
</tr>
</table>

The set comes from a kit: rooms with doors, windows and surfaces, stairs, counters, booths,
furniture, cars, streets and trees, each sized with numbers rather than modelled. Point, spot,
area and sun lights sit under one Look for the production, which sets the time of day, the sky
and the haze.

### Direct the film with Arke

Arke keeps a film consistent between shots as well as inside them. The place, the look and the
checks are each written once and carried into every generation.

<table>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/readme-direct-plan.webp" alt="Scene 2, Gold on Gold, on its Plan view: The Club from straight above with the bar, booth and dance floor, each person on a mark in their colour, numbered camera positions drawn as wedges, and position 5, The wide, selected with its size, angle, side and lens.">
<br><b>The Plan.</b> A place owns its set and its camera positions. A scene shows them from
above with the cast on their marks, and a shot that crosses the line is drawn in the warning
colour before it is made.
</td>
<td width="50%" valign="top">
<img src=".github/assets/readme-direct-look.webp" alt="Production settings with a Look card: presets Naturalistic drama, Romance, Thriller, Found footage and Music video, then rows for camera, light, lens and focus, grade, cutting, sound and performance, each a choice with its own words, and the production's own checks.">
<br><b>One Look for the production.</b> Choose a preset, then say how the camera moves, how it
is lit and how it cuts. The look rides beneath every scene's camera and reaches the paid
request.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/readme-direct-take.webp" alt="Take 1 of shot 13 on the Bench with After the take open: lip sync, words, face, hands, light, joins, camera and effects each marked, one flagged, Voice nobody wrote at 7.6 seconds, with Trim to 7.4 s and Remake.">
<br><b>Checks after a take.</b> A clip is measured when it lands: lip sync, the words spoken,
the face against the sheet, hands, light and the camera. A fault comes with its fix, here a
trim or a remake.
</td>
<td width="50%" valign="top">
<img src=".github/assets/readme-direct-cut.webp" alt="The cut with Checks 5 of 7 open beside Export film: matched cuts, sync at the end, room tone, mouth without a line, inserts, lines over a listener and waiting, two of them with Fix.">
<br><b>And on the cut.</b> Matched cuts, room tone, sync and shots that wait too long are
counted beside Export film. Arke can look at a scene's cuts, a whole film on one contact
sheet, or a finished export before it is shared.
</td>
</tr>
</table>

### Atmosphere, crossfades and particles

The cut is also where a film gets its air. Effects are layers with their own placement and
timing, so atmosphere can sit over a single shot or the whole film.

<table>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/readme-effects-particles.webp" alt="The cut with the Effects library open — Floating dust, Embers, Snow, Floating lights, Rain, Smoke and Air Particles — Air Particles drifting over a harbour at dusk in the preview, and its Appearance settings in the Inspector: amount, particle size, opacity, colour, texture, softness, depth and blend mode.">
<br><b>Atmosphere you can shape.</b> Floating dust, embers, snow, floating lights, rain,
smoke and Air Particles with real physics. Each one can react to the soundtrack's beat, bass
and energy, or ignore it.
</td>
<td width="50%" valign="top">
<img src=".github/assets/readme-effects-crossfade.webp" alt="A crossfade selected at the cut between the Harbour and Coast stills, its one-second duration centred on the cut, a preview of the blend, and Protection settings in the Inspector.">
<br><b>Crossfades at fixed cuts.</b> Hover a join and add a transition, drag its handles or type
its frames, or apply one across every image in a range. The picture timing never shifts.
</td>
</tr>
</table>

Blend modes let an imported overlay add light rather than cover the picture. Arke can suggest
a whole arrangement of effects or transitions, which you review in Current and Suggested,
adjust with the ordinary controls and apply as one undoable change — and any setting you
protect is one its suggestions leave alone.

### Text, speed and shots from elsewhere

<table>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/readme-cut-text.webp" alt="A text clip, Harbour lights, selected on an overlay track over a harbour at dusk, with its words, typeface, weight, size, tracking, line distance and place in the Inspector.">
<br><b>Text on the picture.</b> Add text as a clip of its own: typeface, weight, size, colour,
edge and shadow, placed and timed like any other clip.
</td>
<td width="50%" valign="top">
<img src=".github/assets/readme-cut-library.webp" alt="The cut's Library set to another production, Saltlight: its shots with an accepted take listed by scene and shot with their length, one picked with Add to Library.">
<br><b>Shots from another production.</b> The Library reaches the world's other productions,
so an accepted take made for one film can be placed in another.
</td>
</tr>
</table>

A video clip can play at another speed or backwards, a sound clip fades in and out, and a
film grade and grain can sit over the whole picture.

## On every screen you use

Arke Studio runs on your PC, and your phone reaches it. Turn on **Settings → Remote access**
in the desktop app and pair a phone once: the writing room, the player, Audio Studio and Chat
are all drawn for a phone and for a folding screen, not just squeezed onto one.

<div align="center">

<img src=".github/assets/readme-phones.webp" alt="Four phone screens: a chapter's view with the cast and Write and Listen at the foot; the Listen player on The harbour with Slow push on and a caption; Audio Studio with the script above the timeline and a Suggested version to review; and Builder Chat for Saltlight with the shot frames Arke prepared." width="100%">

*A chapter, the player, Audio Studio and Chat on a phone. Your worlds never leave your PC;
the phone is a window onto it.*

</div>

## What you can make

One world, many productions, all starring the same characters in the same places under the
same rules:

- **Story** · novels, novellas, short fiction, screenplays and audio-first scripts, written
  chapter by chapter with the canon as editor, imported from and exported to `.docx` and EPUB,
  read aloud as a cast audiobook, mixed in Audio Studio, and published as an EPUB and M4B edition
- **Audio drama** · a story for the ear, adapted from a book in the world or started from an
  idea, scripted, performed and mixed episode by episode
- **Graphic novel** · a book in pages and panels, adapted or original, exported as CBZ, PDF
  and EPUB
- **Music** · albums, singles and soundtracks, with a track able to stand as a character's or
  a place's theme
- **Video** · *Microdrama* (short-form episodic drama), films, music videos cut to a song, and interactive
  branching narratives with a drawn branch map and their own player, with boards and shots
  dispatched to video models with references attached
- **Visual novel** · an interactive story told in pictures, text and voices, authored as beats
- **Adaptations** · start a micro drama or a film *from* a story in the same world, with Arke
  working from the book's chapters and beats rather than a summary of them

Visual assets — concept art, character references, storyboards and promotional material — travel
with every production as they develop.

A change to a character lands in all of them.

## Audio Drama

An audio drama is a production written for the ear. Adapt a story from the world or start
from an idea; Arke reads the whole source before it plans, and you choose how many episodes,
how long, and who narrates.

<div align="center">

<img src=".github/assets/readme-audio-drama.webp" alt="Low Water, an audio drama of six episodes from the novel: a hero picture with Play episode 1, Publish and Export, the cast as portraits with their voices, one marked no voice, and the episodes listed with Script, Cast, Performed and Mixed for each." width="100%">

*The drama as listeners meet it: the cast and their voices, and each episode's way from
script to mix.*

</div>

<table>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/readme-audio-drama-script.webp" alt="Episode 1's script, scene 4, The tide turns: character lines, sound, silence and music cues down the page, one line selected, and the Source panel showing the novel's paragraphs it came from and why it changed.">
<br><b>A script that can be performed.</b> Lines, narration, sound, ambience, music and
silence are cues on one page. Select a line and the passage of the novel it came from sits
beside it, with the decision that was made.
</td>
<td width="50%" valign="top">
<img src=".github/assets/readme-audio-drama-takes.webp" alt="The same script after an audition of ten lines: each line marked new or kept, one asking new or kept, one flagged as misheard, and a bar reading Audition 1, 10 lines, 8 kept, 2 to decide.">
<br><b>Hear it in context.</b> Select lines and hear them in the cast's voices, priced first.
A take that does not say its line is flagged, and a replacement waits for your choice.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/readme-audio-drama-adaptation.webp" alt="Adaptation: the novel's eighteen chapters on the left flowing into six episodes on the right, each chapter marked Keep, Hear, Merge or Cut, and chapter 5 opened with its verdict, where it goes and what it leaves out.">
<br><b>The adaptation is a map.</b> Every chapter is kept, shown, merged, cut, expanded or
invented from, and says where it went. When the novel changes, the scenes adapted from it
are named.
</td>
<td width="50%" valign="top">
<img src=".github/assets/readme-audio-drama-edition.webp" alt="Publish an edition of Low Water: delivery as Podcast stereo or Archive WAV, episode 1 ready and two held back with their reasons, and what goes with it: episode audio, a listener transcript, credits, the production script as PDF and stems.">
<br><b>Publish an edition.</b> Each episode is mixed in Audio Studio, then delivered as a
podcast or an archive, with a listener transcript, credits and the script. An episode that
is not ready says why.
</td>
</tr>
</table>

Sound effects, ambience loops and music for a cue can be generated in place, recorded or
uploaded, and the whole of it works on a phone.

## Graphic novels

A graphic novel is a book in pages and panels. Adapt a story or plan an original one with
Arke, pick a style, and work a chapter a page at a time or panel by panel.

<div align="center">

<img src=".github/assets/readme-comic-pages.webp" alt="Pages on chapter 1 of Low Water, drawn: the page strip, page 2's layout and its three panels with who and where they show and each line's words, the drawn page beside them, and a review under it finding panel 2's left eye lower than the right, with Make again, Accept anyway and Change with Arke." width="100%">

*Pages: the script of each panel on the left, the drawn page on the right, and the review
directly under it.*

</div>

A take is read back before you accept it. The lettering is compared with the script word for
word and the picture is checked against the cast and the page before, with each finding drawn
where it is on the page. Asked to make a chapter, Arke answers with one priced card and
reports page by page.

<table>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/readme-comic-read.webp" alt="Read: page 3 of 24 of Low Water, drawn, a lettered three-panel page, with Left to right, Right to left and Scroll.">
<br><b>Read it as a reader will.</b> The accepted pages turn left to right or right to left,
or run as one vertical scroll.
</td>
<td width="50%" valign="top">
<img src=".github/assets/readme-comic-export.webp" alt="Export of Low Water, drawn: CBZ, PDF, EPUB and Arke Player, 23 of 24 pages accepted, lettering checked, reading direction, credits, and a notice that page 17 has no accepted take with Go to.">
<br><b>Export what is accepted.</b> CBZ for comic readers, PDF, fixed-layout EPUB and an Arke
Player package. A page that is not accepted holds the export and says which.
</td>
</tr>
</table>

## Music

The world's music is a production of its own: an album, a single or a soundtrack, built from
the music takes you kept on the Bench or from files you import.

<table>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/readme-music-album.webp" alt="Songs of the Drowned Quarter, an album of nine tracks: a square cover with Make cover, Play all and Export, and the tracks in order with the take each came from, where it is heard and its length.">
<br><b>An album from the world.</b> Each track keeps its takes, its lyrics and where it is
heard, and can be the theme a character or a place is known by.
</td>
<td width="50%" valign="top">
<img src=".github/assets/readme-music-sequence.webp" alt="Sequence: the nine tracks as waveforms, a gap or a crossfade chosen between each pair, a loudness target of minus 14 LUFS and Play through.">
<br><b>Sequenced to play through.</b> A gap or a crossfade between each pair of tracks, and
one loudness target for the whole album.
</td>
</tr>
</table>

A **music video** starts from the song. Choose one from the world or make one, mark its
sections or let Arke propose them from the sound, and each scene keeps its place on the
song's clock. A singer's shot carries its own slice of the song to the video model.

## Arke Player and the world's Guide

Arke Player is the phone app a world is read, heard and played in. Export → Arke Player
makes one package from a book and its narration, an interactive story, a graphic novel or an
album, and reads it back before naming it.

<table>
<tr>
<td width="50%" valign="top">
<img src=".github/assets/readme-guide.webp" alt="The Undersong's Guide: characters, places and lore, each with a switch for public, and each shown from the start or after a chapter.">
<br><b>A Guide that keeps its secrets.</b> Choose which characters, places and lore are
public, and whether each shows from the start or only after a chapter. Teasers and themes
are chosen here too.
</td>
<td width="50%" valign="top">
<img src=".github/assets/readme-player-export.webp" alt="Export audiobook, The Ledger of Nights, with Arke Player chosen beside Audiobook player, Chapter files and Video: the world, the book, the narration read whole, 131 pictures fitted for a phone, timed text, loops and an edition date, about 228 MB.">
<br><b>One package for the phone.</b> The book, the narration, pictures fitted for a phone and
timed text, sized before it is made. New chapters can follow later as a part.
</td>
</tr>
</table>

## Clean up a world

A world gathers copies as it is worked on. **Clean up** measures them by kind and shows what
each would free before anything goes.

<div align="center">

<img src=".github/assets/readme-cleanup.webp" alt="Clean up for Na Love or Juju, 19.2 GiB: Bench copies, reference copies, old chapter mixes, current mixes, old exports, unkept Bench takes, unused artifacts and unkept narration, each with its count, its size now and after the hold, three ticked, and Problems listed beneath." width="100%">

*Duplicate copies become one file at once. Anything that could be wanted back goes to a hold
with a date, and can be put back until then.*

</div>

## Models, voices and harnesses

Arke does not assume one provider. Settings chooses the default models; a world can choose its
own, and a production its own again, each inheriting whatever it leaves unset.

- **Harness** · the agent that does the writing. Claude Code, OpenCode and Codex are all
  selectable, with per-agent model overrides, and Arke carries a harness of its own that runs
  against Ollama on your machine. With no harness chosen and no cloud key stored, it runs locally
  rather than refusing.
- **Text** · local models through Ollama, among them Gemma 4 12B, or your own cloud accounts.
- **Images** · cloud image and video models with references attached, or local recipes run on
  your own graphics card through a managed ComfyUI: Krea 2, and Qwen Image 2.1 as a research
  recipe whose licence allows noncommercial use only. Local video runs the same way, through
  H3 recipes including Pika H3 Flex.
- **Voice** · Kokoro on your machine, or Google's Gemini voices, ElevenLabs, Mistral's Voxtral,
  BreezeBlue's Breeze TTS 2 and Fish Audio's S2.1-Pro as hosted readers. A voice can be designed
  from a character's sheet. A read longer than a reader's limit is split at sentence ends and
  plays as the pieces arrive. Sound effects and music for a cue come from ElevenLabs.

## Get it

[Get the latest Arke Studio for Windows 11 x64](https://github.com/michaeljosiah/ArkeStudio/releases/latest).
Under **Assets**, choose **`ArkeStudio-Setup-<version>-x64.exe`** matching the release version.
GitHub lists the download size beside the file. For scale, the
[v0.5.188 installer](https://github.com/michaeljosiah/ArkeStudio/releases/tag/v0.5.188) is about 524 MB.
The installer is free and unsigned. Check the release source before running it.
If you’re upgrading, back up your worlds first.

The installer asks where to put the **app**. Your **Arke folder** holds your work.
It defaults to `%USERPROFILE%\ArkeStudio`, with each world in its own folder under `worlds`.
Local AI models are optional downloads and can need additional space.

### Create your first world

You can save a world and start writing offline without an account or AI setup.

- If you see **Start creating**, choose it. Enter a name under **Name your world** and
  choose **Create** or press Enter. Choose **Add story details** for the full creator.
- If your version shows **Continue Locally**, choose it, then **Start lightweight** and
  **Start using Arke**. On Worlds, choose **Create a world**, enter a name in the form and
  choose **Begin in this world**. You can choose **Decide later** for the look.

Open **Bible** in your world and write a first sentence. Wait for it to save. You can
close Studio and reopen the world from **Worlds**.

If Arke cannot save, check the folder shown on screen. Choosing another Arke folder
leaves existing worlds and account connections in their original folder.
To back up a world, open **Settings → About → Your data → Open folder**, quit Studio
and copy the entire world folder from `worlds`, including hidden files.

For optional writing, voice or media tools, review the downloads in setup or open
**Settings → AI models** later. You can **Skip downloads** when offered.
An online writing account uses that provider’s allowance.

### Report a problem

Open **Settings → About** for the app version. For a diagnostic summary, choose **Show report**
in the **Diagnostics** row there. Include the steps you took, what you expected and what happened.
Review any excerpt or screenshot for private text, file paths and credentials before sharing it in
a [public bug report](https://github.com/michaeljosiah/ArkeStudio/issues/new?template=bug-report.yml).
For a security issue, use the [private reporting instructions](CONTRIBUTING.md#reporting-a-security-issue).

## Principles

**Your world remains yours.** Arke Studio runs on your machine. Worlds live on your disk in
a readable, portable format. You can open, create and continue a world without an account.
When you choose an online assistant or generation provider, it receives the inputs for that request.

**You decide what becomes true.** Arke can propose boldly, but it cannot quietly rewrite
accepted work. Material changes remain visible proposals, shown with what they would disturb,
until you approve them — in the prose, on the timeline and in the mix alike.

**Canon that distinguishes fact from invention.** The world answers from what is written, with
a citation per claim. Asked something it cannot support, it says so, cites the closest entries
it has, and offers to open a thread. It never invents behind your back.

**Choose how and where intelligence runs.** Use local models, bring your own provider accounts,
or choose managed access. Costs remain visible in real currency before anything is spent, tracked
against a threshold you set, and a running job can be cancelled — right up until its result is
already in — from the same panel that watches it. The managed route is a convenience, never the
only easy path.

## How this is built

Arke separates the reusable engine, the Studio application and the host that runs it.
The same Studio server can run inside Electron or as a standalone Node process, with the
React frontend connecting through authenticated WebSocket and media endpoints.

```mermaid
flowchart TD
  Desktop[Electron desktop host] --> Server[StudioServer]
  Node[Standalone Node host] --> Server
  Client[React desktop or browser frontend] <-->|Authenticated WebSocket and media| Server
  Server --> App[Studio application routing and services]
  App --> Engine[Reusable engine services]
  App --> Files[Local world folders and journals]
  Product[Other Node product hosts] --> Engine
```

The **engine** exposes a supported Node API for world reads, proposals, portrait generation
and prose authoring, including AI drafting, revision and committed-manuscript output, and a
chapter's page illustration and narration.
It does not start a server. A product host supplies its permissions, persistence and generation
integrations. See [engine services and host contracts](docs/development/engine.md).

The **Studio application** adds Studio's workflows and command routing. Responsibilities are
being extracted into focused services; the Coordinator still orchestrates features that have
not moved yet. **StudioServer** owns transport authentication, listening and connection
shutdown. Desktop supplies native integrations; the standalone Node host supplies local
filesystem persistence. Both use the same application services and lifecycle.

This makes the engine reusable by other products without requiring them to call Studio's
server. The supplied Studio hosts still store worlds in local folders; cloud persistence and
Aonik integration are separate work.

For a first code-reading session, start with [AGENTS.md](AGENTS.md) and the
[developer index](docs/development/README.md): package relationships, workflow traces,
test selection and generated-file ownership.

Arke is specified before it is written. A behaviour is decided in a capability spec — with its
requirements, its design reasoning and its decision log — and only then built. The screens are
drawn the same way, in a versioned design master
([`design-system/Arke Studio.dc.html`](design-system/Arke%20Studio.dc.html)), before a line of
the screen's own code exists. The screenshots in this README are rendered from that master: the
approved drawings the app is built against. The running app follows them closely but not pixel
for pixel.

The specification set is not published with the code. It is the design record rather than the
product, and it stays private. That is worth knowing before you read far, because the code cites
it constantly: `SPEC-014 §3` in a comment or a test name is a real reference to a real document,
just not one in this repository. Read those as markers of where a decision was made, not as
dead links.

Two references are read off the source rather than off the specs, and both are here.
[`docs/architecture/`](docs/architecture/index.html) is an illustrated guide to how Arke is built —
the files on disk, the model behind worlds and productions, the accept gate, generation and spend,
and the program itself — written to be readable without a background in code. It explains the
product that exists, which is why it stays public while the specs do not.
[`docs/filesystem-operations.md`](docs/filesystem-operations.md) is the exact list of what each
operation creates, replaces, appends, moves or removes.

| | |
|---|---|
| `packages/contracts` | Zod schemas and the pure judgements the client and coordinator share |
| `packages/engine` | Supported embeddable Node API and optional local adapters |
| `packages/coordinator` | Application services, Studio routing, local persistence, jobs, spend and server host |
| `packages/client` | The React desktop and browser frontend |
| `packages/adapter-opencode` | The writing harness |
| `packages/adapter-claude` | The bring-your-own harness, over the Claude Agent SDK |
| `packages/adapter-codex` | The Codex writing harness |
| `packages/confined-tools` | File and world-query tools confined to a session's folder, shared by harnesses that run tools themselves |
| `packages/providers` | Provider clients and the model manifest |
| `packages/voice` | The Voxa sidecar client |
| `apps/desktop` | The Electron shell that embeds the Studio host and supplies native integrations |
| `design-system` | The design master, the prototype, the design template and proposal pages |

## Run from source

Install Node 22.12 or newer, then run `npm ci` from the repository root.
For the desktop app, run `npm start`.

For everyday phone access, enable **Settings → Remote access** in the desktop app and pair the
phone once. Its clean HTTPS address can be bookmarked; optional startup at sign-in keeps the
host available in the background. See [Opening Studio from another device](docs/development/remote-access.md).

To run Studio without Electron for development, start the server in one terminal:

```powershell
npm run server -- --root C:\ArkeData
```

In a second terminal, run `npm run dev` and open the private **Arke session** link it prints.
The server uses the supplied local data root; the frontend runs separately. This initial
host serves one session over loopback. To open it from a phone or another computer, see
[Opening Studio from another device](docs/development/remote-access.md), which uses Tailscale
Serve and keeps the server on loopback. Provider-key storage needs a host-supplied
secure cipher, and native tools need their platform adapters. See the
[standalone server guide](docs/development/standalone-server.md) for configuration and limits.

## Status

**The core loop is built, end to end.** Worlds as folders you own, canon with verified
quotations and typed refusals, proposals staged with ripple computation, reference sets that
travel into every dispatch, real currency shown before spend with running jobs cancellable
from the Activity panel, a shot page carrying its frame, its camera and its 3D Stage together,
and a cut that assembles itself from accepted takes.

**The Stage is built for blocking with Arke.** Location plates, a set kit, lights and a
production Look, jointed figures that pose, camera framing written in words, boards cut into
one animatic, and video prompts written as timed cuts with the blockout attached.

**Story mode is built through to a published edition.** The chapter writing room with linked
names, Ask Arke, Continue, versions, Compare, Focus and margin review notes; `.docx` import;
a cast audiobook read by a narrator and the characters' own voices; Audio Studio for the
chapter mix; and private EPUB and M4B editions.

**The cut has effects and transitions.** Atmosphere presets with optional audio reaction, Air
Particles with physics, blend modes and crossfades at fixed cuts, each with Arke suggestions
reviewed before they apply; text clips, clip speed and reverse, sound fades, and a grade and
grain over the picture.

**Video publications compile and play.** A cut becomes a portable, verified edition with
selectable captions, delivered as a folder or ZIP and played from Publications. Interactive
video is not yet a publication profile; it exports as a web package or an Arke Player package.

**The reusable engine and standalone Node host are available from source.** Desktop and browser
hosts share Studio's application services; the public engine exposes a bounded set of those
capabilities for other Node products.

**Audio Drama is built through to an edition.** Setup from a story, the episode script with its
source, takes and generated sound, cast, review, the adaptation map, the episode in Audio
Studio, and podcast and archive editions.

**Graphic novels are built through to export.** Planning and drafting with Arke, Pages with
lettering and picture review, Read, and CBZ, PDF, EPUB and Arke Player export.

**Music productions and music videos are built.** Albums, singles and soundtracks with a
sequence and a loudness target; a music video's song, its sections and each scene's place on it.

**Arke directs a film's shots.** A place's Plan, a production's Look, and checks before a shot,
after a take and on the cut.

**Arke Player packages are made from source.** Books, parts, interactive stories, graphic novels
and albums export as packages, with the world's Guide. Listing a world in the Player is a
separate, owner-run step.

**Creator submission is separate from local authoring.** An invited development pilot can submit
a selected public Player package for review through AONIK. Public catalogue publication still
requires the owner's approval. See the [publishing handoff](docs/development/aonik-publishing.md).

**The audience journey is incomplete.** Episode creation and episode detail/chat screens have
implementation, but do not yet establish a complete season-production and audience-publishing
workflow. See the [implementation status notes](docs/development/status.md) for evidence and limits,
and the [Audio Studio notes](docs/development/audio-studio.md) for what that workspace does today.

This repository holds the code and the design system. The product's direction and requirements
live in the specification set, which is not published.

## Contributing

Bug reports, fixes and specification amendments are welcome — see
[CONTRIBUTING.md](CONTRIBUTING.md) for how changes are shaped and tested.

Every contributor signs the [Contributor Licence Agreement](CLA.md) before their first change is
merged. You keep the copyright in your work; the grant is broad enough that the project can ship
it under the AGPL and under commercial terms alongside it. That is how the work is funded, and it
is stated plainly rather than buried.

## Licence

AGPL-3.0-only. See [LICENSE](LICENSE).

You may use, modify and run it, including commercially. If you distribute it, or offer it to
others over a network, AGPL §13 requires you to make your source available to those users under
the same terms. Third-party components and their obligations are recorded in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
