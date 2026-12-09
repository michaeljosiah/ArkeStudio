# Media measurement

Arke can measure a cut the way a person checks one (epic #3070). These tools sit on the same
leased reads as `inspect_media`, `sample_video` and `analyze_audio_signal`. They resolve sources by
identity, decode verified private snapshots through the bounded process runner, record a receipt,
and run locally with no provider and no cost. Each reports what it measured and says what it did
not.

They began as scripts written while making the "Why You Do Me Like That" music video, where every
check of a round had to be done by hand outside the Studio. The methods below are those scripts,
rebuilt here.

## `voice_pitch` — the register of a voice (#3077)

After a voice is designed, use `list_voice_samples` to find its saved audition, acoustic revision and original brief. `voice_pitch` measures a named interval of up to 60 seconds. It also accepts a hash-pinned designated character sample, a named production or Bench take, or a performance. Supply `streamIndex` when several audio streams are present.

The coordinator measures periodic sound locally on an 8 kHz mono derivative. Results give median, lowest and highest fundamental frequency in Hz, voiced-frame count and voiced share. Short, silent or unvoiced intervals return null frequencies. Pass an explicit `expectedRegister: {minHz, maxHz}` from the brief to compare the median with that interval. Music and other speakers can affect the result. Pitch alone does not establish identity, gender, age or quality. The first receipt raises the world to schema 182.

## Loudness around a moment (#3074)

Call `loudness_profile` with an immutable `source`, a source-relative `range` of up to 60 seconds,
and `streamIndex` when the file contains several audio streams. For a score that vanishes before a
line at 12 s, request 9–15 s from each finished export and compare rows with the same `atSec`.
The first row is at 9 s, the last at 14.75 s. Each reports momentary (preceding 400 ms) and
short-term (preceding 3 s) EBU R128 loudness in LUFS for the selected stream's channel layout.
A null reading indicates insufficient history in that source or a level below the meter floor.
Earlier sound within a take's named segment contributes to its first row. Original audio stays local.

## `measure_sync`: lip sync against a reference (#3205)

**Inputs:**
- a take and an interval of it (at most 60 s);
- a reference: the song, a vocal stem or a dialogue recording, with `startSec` where the take's
  interval begins in it.

For a clip in a cut, that is the song time where the clip starts. For a take made from a slice of
the song, it is the slice's start.

**Soundtrack method** (default). The video models give back the audio they were sent as the
clip's own soundtrack, so that soundtrack is compared with the reference:
- both are decoded to 16 kHz mono;
- each becomes an RMS envelope in 10 ms steps;
- Pearson correlation is taken at every lag in ±0.6 s (`maxLagSec`), needing 0.6 s of overlap;
- the best lag is kept, and a tie goes to the smaller lag.

**Mouth method.** For a take whose own sound is not the reference, it needs a box round the mouth:
- frames inside the box, at 25 a second and at most 96 px across, give the mean change from frame
  to frame;
- that is set against how much the reference's loudness changes from one 40 ms step to the next,
  because lips move most when the voice starts and stops.

Head and camera movement inside the box count, so it is a coarse proxy, and its result says so.

**What it returns:**
- **`lagSec`:** positive means the take is late.
- **`correlation`** at the lag, and at zero lag for comparison.
- **`follows`:** the correlation is at least 0.5.
- **`sourceShiftSec`:** start the clip this much later in its source to land on the reference.
- **Activity:** each side's share of steps above −45 dBFS. A silent side gets no lag at all, rather
  than the best of noise.

**Measured on the music video:**
- Seedance 2.0 takes sat 100–450 ms off.
- Five takes that sang words of their own correlated under 0.5.
- Wan 3.0 takes on the singer's own vocal held within 50 ms at 0.96–1.00. Take 2.8 measures +50 ms
  at 0.991 here, as the script did.

It is signal measurement. A high correlation says the take's sound rises and falls with the
reference, not that the words are the same; `transcribe_audio` reads words.

Receipts raise the world to schema 140.

## `song_map`: beats, sections and voice (#3075, #3099)

**Input:** an audio source: the production's song, a stem or a recording. A source over 15 minutes
needs a `window` (at most 15 minutes). Every time it returns is in seconds from the source's start.

**Beats are tracked, not gridded.** The music video's hand grid was 2 ms a beat short of the song's
0.600 s, and away from where it was fitted it drifted up to half a beat. The song's overall pulse,
held as one grid, sat a quarter of a second off. So the tracker:
- decodes 16 kHz mono;
- takes spectral flux of log magnitudes in 40 mel bands, 10 ms steps (mel bands, so the hi-hats
  filling the upper FFT bins do not outvote the kick);
- finds the tempo from the onset curve's autocorrelation under a prior around 120 bpm, refined
  between lags;
- tracks beats by dynamic programming (Ellis 2007, tightness 100), each about one period from the
  last and on an onset;
- drops weak beats at either end, so a quiet intro or fade gets none.

Where the music repeats every half-beat as well (a hi-hat on every off-beat), the tempo can read
at double; the result says so.

**Sections are the Studio's own.** `findSongSections` (#3134), fed the window as 48 kHz stereo
through the effects analysis, returns the same boundaries the Cut proposes, with each section's
loudness. They are boundaries, never names.

**Voice, given a vocal stem aligned with the song:**
- the stem's level in 100 ms steps;
- a step counts as voice above the louder of −50 dBFS and 30 dB under the stem's usual loud level
  (its 95th percentile);
- gaps under 0.6 s are one phrase, and runs under 0.3 s are dropped as breaths;
- each section reports how much of it is sung.

**On the music video's song:**
- 3:47 maps in 5.6 s: 100 bpm, 376 beats, one on the riff at 3:04 (183.98 s), and eight sections.
- The lead stem shows no voice in the intro or the lull (0%), and 90–95% where he sings, from
  0:15.

Receipts raise the world to schema 141.

## Music accents and edits (#3075)

`song_map.accentStrengths[i]` measures the onset at `beats[i]`, relative to the strongest
tracked beat in the requested window (1). Compare accents within one map. A strong accent
can help place a title; the beat tracker does not identify bars.

Call `music_join` with one immutable `source`, `fromSec` (where playback leaves) and a
later `toSec` (where it resumes). Select `streamIndex` for a source with several audio tracks.
The reader takes the half-second before the cut, its original continuation and the proposed
continuation. It compares the two continuations to the same lead-in. Each reports the cosine
similarity of the twelve pitch-class energies between 55 Hz and 4 kHz, and the signed change
in half-second EBU R128 loudness in LU. Chroma uses both channels of a stereo derivative.
Loudness retains the source's channel layout. A silent half has no chroma; levels below the
EBU gate have no step. Rhythm, phase and timbre can still make an edit audible.

## `clip_quality`: cadence and detail (#3076)

**Input:** a clip and an interval (at most 60 s), an optional `region` (a face, a texture), and an
optional second clip in `compare`.

**Cadence** reads every decoded frame of the interval at 128 px, with no resample, so repeats are
not hidden:
- it measures the mean change from one frame to the next;
- a step under 15% of the median is a repeated or blended frame;
- the repeat period is the mean spacing of repeats, given only when it is regular (spacings within
  a frame of it): FFmpeg's fps filter takes 24 to 30 with repeats 4, 5, 6 frames apart, mean 5;
- the motion rate is the container's rate less its repeats;
- unevenness is the steps' standard deviation over their mean;
- a still picture (median step under 0.3) reports no cadence rather than every frame a repeat.

**Detail** reads the region at full resolution (longer side at most 960) over at most 2 s from the
interval's middle:
- **Sharpness** measures the mean absolute Laplacian of each decoded frame. The summary gives the
  median and the 10th and 90th percentiles across the whole detail window. `sharpnessByFrame` lists
  the measured value, zero-based detail-window frame index and decoded time in the source view
  for up to 120 frames. Longer series retain evenly spaced indices including both endpoints.
  Each compared clip uses its own decoded times.
- **Shimmer:** the mean change of the Laplacian from frame to frame over its mean. Detail that is
  real moves with the picture and leaves shimmer where it was; detail that flickers raises it.
  Fast motion raises it too, so compare like with like.
- **Motion:** the frame-to-frame change of a 4×4-block-averaged picture.

**Compare** meets the two clips at one size: the larger crop, its longer side at most 960, the
smaller enlarged bicubic as the Cut's export would. It reports both clips' cadence and detail and
the change in sharpness and shimmer. Clips of different shapes are refused rather than stretched.

**On the music video's clips:**
- The Seedance police take, conformed to 30 fps the way the Cut does, shows 30 repeats in 150
  frames, period 5, motion 23.96 fps, unevenness 0.555. The smooth copy shows none (0.232); the
  native 24 fps take shows none.
- Topaz Proteus against bicubic, at 1080p, is 17–30% sharper (whole frame and face) with shimmer
  −5% to +6%: added detail, not flicker.

Summary-only receipts remain readable at schema 142. Recording per-frame sharpness in either clip raises the world to schema 184.

## `cut_contact_sheet`: the whole film at once (#3072)

**Input:** a finished film by its export id (any immutable video works), with a `window` when it
is over 15 minutes.

**Output:**
- **Pages:** one frame from the middle of each shot, five to a row and up to 30 a page (at most 240
  shots on 8 pages). Each tile is labelled with its number and start (`12  2:56.6`) in a small
  built-in digit font.
- **A table of shots:** number, start, end, the frame's time, and the clip's name and id.

**Where the shots come from:**
- When the export's production still holds the cut it was made from (the current
  `productionExportFingerprint` equals the export's stamp; episode exports excepted), the shots are
  its picture clips, named.
- Otherwise cuts are found in the picture. Frames are decoded at 10 a second and 64 px, skipping the
  deblocking filter and frames nothing refers to. A cut is a step of at least 14 grey levels and 3
  times the median of the 30 steps around it, with shots at least 0.5 s long. Dissolves are missed.

Pages go through `view_image`'s pipeline, so they share its budget, privacy check and disclosure.
Decodes run three at a time.

**On the music video:** the 3:47 export's sheet takes 21 s (66 s one decode at a time). It finds
78 shots against the cut's 76 clips; the two extra are cuts inside generated takes.

**`sample_video` regions.** `sample_video` takes an optional `region`. The frame is cropped to that
box at the source's own resolution before it is scaled, for eyes, a mouth or a hand. Its receipt
names the region.

Both raise the world to schema 143.

## A frame scan: `cut_contact_sheet` with `stepSec` (#3356)

Chapter 1 of the owner's film was checked on tiles of a whole stretch at one frame every 1.5 s, or
two to four a second round a join, each stamped with its time. That is how a man still seated
behind the lead after he had left was found. A sheet of middle frames shows one frame a shot, and
`sample_video` eight frames a call.

**Input:** a film (any immutable video, a take included), a `window`, and `stepSec` (0.1 to 60 s).
A step is never asked with `seams`.

**Output:**
- **Pages:** a tile every step from the window's start, thirty to a page, five to a row, at most 240.
  Each tile is the frame on screen at its time, the last to start at or before it. Every frame's own
  time is read, small, over the window and the second before it, and each tile is asked for half a
  millisecond before its frame's time, since the decoder gives the first frame at or after the time it
  is asked. So a variable-rate film, and a window that opens between two frames, show the frame on
  screen then. Each tile is labelled with its shot and its time in hundredths (`9  4:33.25`).
- **Frames:** each tile's number, time and shot (none in a hole between clips), and the shots, found
  as the sheet's are. Where two Picture tracks run together, a frame is in the clip the export shows:
  the one on the higher track.

**The picture budget.** A run sees 24 images in all (`view_image`, sampled frames and sheet and scan
pages count together). Each image is at most 1568 px on its longer side and is re-encoded until it is
at most 3 MB of PNG, which is 4 MB as it is sent, and a run sends at most 20 MB. A page of thirty film
frames came to 2.5 to 2.8 MB of PNG on chapter 1's cut, so the bytes, not the count, bound a run: about
five pages. A scan is refused before a frame is decoded when it needs more pages than are left either
way, counted at 4 MB a page, and the refusal says how long a window fits the step. A named window is
refused before a media call is spent.

**On chapter 1's cut** (450.7 s, cut outside the Studio):
- 240 to 285 s at 1.5 s: 30 frames, one page of 2.8 MB, 14 shots found in the picture, in 9.2 s.
- 273 to 281 s at 0.25 s, round the join into the car: 32 frames on two pages, in 6.1 s.

Receipts raise the world to schema 160.

## The sound at every join, and over time: `review_export`'s `sound` (#3357)

Chapter 1's joins were checked by a script that measured the mix, the takes' own sound and the room
0.4 s either side of each join, and another that gave a level every quarter second. They found a
room that dropped under a line and a song that faded out before the table's end.

**Levels** are RMS dBFS over both channels of a 16 kHz derivative, in 10 ms blocks. A sound in one
channel counts as the film plays it, whole in both.

**At every join** inside the window, the level over the 0.4 s before it and the 0.4 s after:
- **the mix**, read from the film itself;
- for an export whose production still holds the cut it was made from, **each kind of sound apart**,
  by the role it plays in the mix: `dialogue`, `picture` (the picture clips' own sound, a take's
  voice), `ambience`, `music` and `unspecified`. Each is rebuilt from its clips' own sources, each read
  from its own contained snapshot, at the clip's gain, its track's level, its fades and its gate. Speech's
  dip is left out, so a drop is the sound's own and not the duck under a line, and it is before the
  limiter and the encode. A kind is the sum of its clips' power: right where they do not overlap, and
  where they do, right for two sounds that are not the same sound. A source is read as far as its sound
  runs, by its stream's length or else its file's, and the rest of its clip is silence, as the export
  pads it. A kind any of whose clips cannot be read, or whose file is not the one its identity names, is
  `unread` and has no figures.

A finding names ambience or music that drops 6 dB or more, or stops, at a join.

**Over time,** asked for with `levels: { stepSec }` (0.05 to 60 s, at most 400 rows): a row each step
from the window's start, the same kinds over the step that follows it.

**A film with no cut record** (cut outside the Studio, or an export whose cut has changed since) holds
one mixed sound. Only its mix is measured, at the cuts found in its picture, which miss a dissolve: its
dialogue, room and music cannot be told apart in it.

A window with no join and no levels asked for carries no `sound`, and stays the review it was.

A film whose sound is one channel is measured the way it was folded: an export made before films
were mixed in two channels took its first sound's one channel, and its stereo music, folded into it,
read 2 dB above the same music measured over two channels.

**On a Studio export with its cut** (an acceptance copy of the Ife trailer, 108.0 s, its plan and its
file the same length): 23 sounds, dialogue and music, all read, in 6.4 s once the files are warm (80 s
cold). Where the music plays alone the music measured apart and the film's mix agree to a tenth of a
dB: −45.8 and −45.8 at 0 s, −22.4 and −22.4 at 2 s, and at the cut at 5 s −23.4 to −26.3 against the mix's
−23.3 to −26.3. Two findings: the music stops at 94.4 s, and at 107.7 s, where the bed ends a third of
a second before the picture.

**On chapter 1's cut** (outside the Studio, so the mix alone):
- The whole 450.7 s reviews in 63 s: 143 shots found, 142 joins. Its loudness, −18.9 LUFS and −2.8 dBTP,
  is the figure the cut's own script printed. The mix jumps 8 dB or more at 19 joins, as at 5.8 s
  (−30.7 to −20.0 dB), each a line starting or a room changing that the mix alone cannot tell apart.
- Its level over 255 to 290 s at 0.25 s (140 rows) shows the cut into the car at 277.5 s: −30.3 dB,
  then −17.2 and −14.3.

Receipts with `sound` raise the world to schema 160.

## The joins alone, and a verdict on each (#3451)

A film's third chapter was seventeen clips made apart and placed back to back. It was shown with
people or props jumping at nine of its sixteen joins. A page of every cut does not say which cuts
lie between two made clips, and nothing kept what anyone saw at one.

**A join** is a place on the cut's base Picture track where one clip ends on the frame the next
begins and the two play different made takes (contracts `src/join-verdicts.ts`, `cutJoins`). A cut
inside one take is not a join; nor is a hole, which the film fills with black; nor a title, a still
or a file from the shelf, which play no made take. A segment counts as the pass it was cut from, so
two segments of one board are one take.

**Input:** `cut_contact_sheet` with `seams` and `joins` true, on an export of the cut as it stands:
the whole cut, or one stretch of it. Which cuts are joins is in the timeline, not the picture, so an
export the cut has moved on from is refused, as is a window that holds no join.

**Output:**
- **Pages:** the joins alone, twelve to a page: the last frame before each beside the first after
  it, labelled with a number and the join's time. The page's font draws digits only, so the clips'
  names are in the table.
- **`joins`:** for each number, its time, its two clips (id and name), its key, and the verdict it has
  now, with its note.
- The receipt is a page of cuts as every build reads one: the stretches between joins stand as its
  shots, each named for the clip it opens on. Nothing new is recorded and no schema is raised.

**A verdict** is `holds`, `does-not-hold` with a note of what changed, or `deliberate`. Arke files
them by key through one card (`production-join-verdicts`), which a person approves. A turn that
files verdicts without having been shown a page of that production's joins is refused once and told
how to look (`world-chat/cut-look.ts`); a page of every cut gives no keys and does not count. Verdicts are lines of `productions/<id>/join-verdicts.jsonl`,
appended and flushed inside the world's own write (`src/productions/join-verdicts.ts`). The newest
line for a key stands. The scan reads the file into the production (`joinVerdicts`) and never lists
it in its manifest, so a build from before it opens the world and sees no file removed by hand.
A card run a second time files only the verdicts whose own lines are not in the record: an append
cut short can end on a whole line, with the first verdicts kept and the rest lost. Lines already
there are never written again.

**A key** is sixteen hex digits of the two pictures the join shows, as the export composites them.
For each side that is the clip's id, the take it plays and the frame of it shown, on the take's own
clock; how the clip is shown at that frame, where that is not whole and as it was shot (mirror,
reframe, blend, opacity, and how much its own fade leaves); and each clip over that frame on an
unmuted upper Picture track, lowest first: what it plays, the frame of it laid over the join, and
how it is shown. The last frame before the cut and the first after it are read apart.

- Trim the edge of either clip that meets the other, slip either, play another take in either,
  change a shot's accepted take or its trim, turn either over or reframe it, or add, change or
  take away a clip laid over either frame, and the cut has another join there with no verdict.
- Moving both clips and what lies over them together, trimming a far end, a fade the join is not
  under, a clip's name and a muted track's clips leave the two pictures as they were, and the
  verdict stands.
- The film's look, its bars and an effect's particles are not in the key: they are drawn over the
  picture and leave who and what is in it where they were.

A card approved after an edit that changes a key is stale and files nothing.

**The cut's Joins check** (contracts `src/cut-checks.ts`) is at fix while a join has no verdict or
has one that does not hold, and names the clip each such join leads into. It passes with the count.
A cut with no join has no such item.

## `people_sheet`: one person across a scene (#3451)

The same chapter showed one person's hair three colours across its shots. Each shot looked right
alone; nothing set that person's shots side by side.

**Input:** a production, one of its scenes and a character's sheet id; `page` past the first.

**Output:** one page image. The character's own sheet picture comes first (the kit's main photo),
then a frame from the middle of every shot of the scene that cites the character in its description
or its lines, in story order, each stamped with its shot's number, all at one size. A shot shows its
accepted take, or else its newest clip; an accepted take's middle is taken past its trim. The table
lists each tile's shot, take and time, and names the shots that have no clip to show: none made, or
only a clip of several shots that is not cut into its shots.

Nothing is detected, measured or cropped: a tile is a whole frame, and what it shows is for whoever
reads the page. Twenty-nine shots to a page. The page goes through `view_image`'s pipeline and is
recorded as an image receipt, so it shares that budget, privacy check and disclosure, and raises no
schema of its own. It shows the takes a scene has, not what a cut plays: for that, scan the export.

## Turns: how long a reply waits (#3451)

Clips made apart leave air between a line and its answer. Where `review_export` hears the film, it
adds one finding: how many replies start more than 1.2 s after the line before them ended, and the
longest wait with its time.

A wait runs from the measured end of one line's last word to the first word of the script's next
line, when another named speaker says it in the same scene and both words were heard as written. A
line whose last word was not heard, or was heard only where words could not be placed in time, is not
measured from: its end would be a word too early, and the wait too long. A pause the scene means
counts like one it does not, so the finding says where to listen and judges nothing.

## Dissolves inside a take (#3358)

Wan's walk retake joined its first two shots with a dissolve the model made, 4.30 to 4.63 s, and the
take check, which finds a cut as one large step between frames, passed it: no step of the dissolve was
larger than the people moving in the room. Design turn 287 had asked for cuts or dissolves.

`src/media/dissolves.ts` reads the check's own frames (ten a second, 256 px):
- **The picture becomes another** within half a second: the structure of a 64 px copy correlates under
  0.6 with the frame half a second on.
- **The frames between are two pictures laid over each other.** Each frame's fine detail (the frame less
  its 5×5 average) is fitted as a share of the two ends' detail. In a dissolve the second's share rises
  from at most 0.35 to at least 0.65, never falling back. Motion moves one picture's detail, which
  matches neither end and reads as an even share all the way through.
- **Their middle holds at most 0.7 of the ends' fine detail.** Two unrelated pictures' detail at half
  strength holds about half the energy of either; motion keeps it.

A hard cut has no frame between its two pictures, so it is never a dissolve; a step of a dissolve between
two still, sharp pictures can read as a cut, and a cut inside a dissolve is the dissolve's. The dissolve
is then placed on the take's own frames: the largest one-frame fall in fine detail before its lowest
is where the second picture comes in, and the largest rise after is where the first is gone. Where the
decoder gives no frame times, the tenths stand.

The item says it to the hundredth (`dissolve 4.30 to 4.63 s · cut at 8.0 s`), and a late dissolve,
alone, says where the take could end before it. The camera's path leaves its steps out, as a cut's.

**On chapter 1's boards** (28 takes): the walk retake reads `dissolve 4.30 to 4.63 s · cut at 8.0 s`,
where the dissolve was seen by eye. The other 27, which hold the people standing, leaning in, walking
past the lens and a camera swinging round a fridge, report no dissolve and the same hard cuts as before,
in 1 to 3 s a take. An FFmpeg `xfade` of 0.4 s between two pictures is placed within a frame of 2.033 and
2.4 s.

The take check's record keeps its shape: the dissolve is in the item's words.

## Stillness, and a take's strip (#3452)

A film's third chapter had a man stand motionless for seven seconds while the woman opposite spoke,
and its hardest line played smiling; every take passed checks that measured words, cuts, the camera,
the light and sync. A later take had a person fade in two seconds late, a roof light come up by itself
and a camera push through a windscreen its words said to stay in front of. The acting is half measured
and half looked at.

**Stillness, measured** (`src/takes/checks.ts`, `stillHolds` and `judgeStillness`), from the take
check's own frames (ten a second, 256 px). Nothing finds a person: the picture is cut into six columns
and four rows, and each part is set against itself a fifth and a half of a second later with the room's
move taken out. A pixel has changed when it is more than 12 grey levels off, plus 0.6 of its own edge's
contrast (the move is found to a fraction of a pixel); a part has moved when 4% of it changed, for at
least three windows running. The room's move is not the camera path alone: two people swaying together
pulled it several pixels after them, and the wall behind them then read as moving exactly when they did.
So each textured part finds its own whole-pixel shift near the path or near no move at all, and the room's
move is the one under which the most parts are unchanged.

A hold is either a stretch in which no part moved (`nothing moves 5.0 s from 1.5 s`), or one part that
moved, held and moved again without the camera carrying it half its own size (`held 5.0 s from 1.5 s ·
right`). Over 4 s is a fix; it is advice, as the camera is. A shot that names nobody is skipped
(`no-person`). What it cannot see: someone still from the first frame or to the last while another
moves reads as the room, as does someone who stops at a cut; a push, a zoom or a turn of the camera is
not taken out and reads as movement, which can hide a hold but not make one. The take's panel says the
item is of parts of the picture, not people. A 60 s take costs about a second.

Checks recorded before stillness say nothing of it, and owe it (`LATER_TAKE_CHECKS`, `takeChecksOwed`):
listed and counted as not checked, and asked for on sight by the bench (`check-take` with `owed`), which
measures stillness alone from one read of the picture and lays it into the record
(`completeTakeChecks`). Speech, sync and the neighbours' light are not read again.

On the owner's generated clips (fifteen takes of people, three to seven seconds each, and the first
minute of a trailer cut from such takes, 23 cuts) it flagged one: a man resting his head on a woman's
shoulder, still from 0.3 to 4.6 s. The rest held for at most 3 s. None was longer than seven seconds,
so a long two-shot is still to be measured.

**A take's strip, looked at** (`src/world-chat/take-strip.ts`): `take_strip` gives the take from where
its shot plays it (the trim, when it is the chosen take) to its last frame, every half second or closer,
thirty tiles at most, as one page recorded as an image receipt (no schema of its own). The page opens
on the main photo of each character the shot names, up to a row of five, each labelled with the name
in capitals and taking a frame's tile (issue 3498). It ends on a band a row of tiles high (issue 3500):
two fixed boxes of the frame, `L` then `R`, cut from the clip at its own resolution at the times of
frames about a second apart (eight a side at most, each numbered with its frame, so past eight seconds
they fall further apart: about three seconds on a twenty-second take), so scenery that
slides past a parked car's windows shows as crops that do not repeat. Where the shot's place is a
vehicle (`takeLookBand`: the place's name or id names one, or the shot's words put it in a seat,
behind a wheel or a windscreen) the boxes are the side windows, the outer quarter each side above the
middle; otherwise the frame's outer fifth each side. Nothing finds the glass: a window elsewhere in
the frame is not in a box, and a head can be. The band takes a row of the frames' tiles, so a
ten-second take naming four people or fewer loses no frame and a longer one has its frames a little
further apart. The band's boxes are not measured: a drift of a box against the room was weighed and
left out, since the boxes often hold a head, a handheld camera moves everything, passing traffic drifts
one way too and a dark interior gives compression noise more than picture. The view outside is
measured over the whole picture instead, as the `outside` check (#3502, below). It comes with the shot's
performance note, its description and the characters it @mentions, its camera words, its whereabouts
(or, where it has none and opens on the last frame of the shot before, that shot), the take's own
prompt, the measured checks and the look the take has now. Its image is named `strip:<production>:<key>`,
where the key (contracts `src/take-looks.ts`, `takeLookKey`) is of the take's media, its range of a board,
its trim, and every word of the shot the strip gives to judge by (`takeLookWords`: the note, the
description, the camera words and movement, and the whereabouts where the shot has them, so a shot
without them keeps the key a look was filed by before they were read).

**The look, filed** (`production-take-looks`, coordinator `src/productions/take-looks.ts`): for each
take, performance against the note (plays, does not play with what it plays instead), everyone named in
from the first frame to the last, each person where the shot's whereabouts put them (places: as placed,
or not, with who and where instead; a look filed before places reads as not answering them), each face
against its person's main photo on the strip (likeness: matches, or does not with whose face and what
differs; a look filed before likeness reads as not answering it, and the answer stops counting once a
main photo it was judged against, recorded with it as `likenessPhotos`, is replaced; a strip that opens on
photos is named by them too, and the card freezes them, so one replaced before approval makes it stale),
whether the world outside a window or behind the action stays where the shot puts it (set: holds, or
moves with what moved and when; a look filed before the set reads as not answering it), a light
that changes with nothing in the shot to change it, and the camera against its words; any may be cannot tell. It is a line of `productions/<id>/take-looks.jsonl`,
read outside the manifest like the joins' verdicts, and counts only while the take has the key it was
filed by. A turn that files one must have been shown that take's strip in the same run (`cut-look.ts`).

## The view outside, and the checks on any clip (#3502, #3503)

In a film's second chapter the car moved in shots where it is parked and two people eat in it. Every
take check passed, pictures a second apart did not show it, and a slit-scan did: one line of pixels a
frame, stacked, leaves straight streaks where a car is parked and diagonals in the window's parts where
it rolls. A prototype that took out only the median shift flagged nearly every second, since a push-in
moves the edges apart and a hand on the camera moves everything.

**The outside, measured** (`src/takes/checks.ts`, `outsideSlides` and `judgeOutside`), from the take
check's own frames (ten a second, 256 px), so it costs no decode of its own: about 0.4 s for a 28 s take.
Nothing finds a window.
- The picture is cut into parts of about 16 px (16 by 9 on a wide frame). Each is found again half a
  second on, within eight pixels of the camera's path (about 120 px/s of a 1920-wide frame; a view going
  by faster is out of reach): on the half-size picture, then at full size, then between pixels. A part with a grey spread under 4 has nothing to be found by.
- The room's move is fitted to every part: a shift, a push or zoom (the edges move apart in proportion to
  their distance from the middle) and a turn. Of the moves a pair of parts agrees on, the one most parts
  follow within 0.75 px is the room's, fitted again to those parts; it must hold at least 40% of them.
  What is left in a part is its own move.
- A slide is five half seconds running (over 2 s), four of which agree on one sideways move: each within
  a fifth of the slide's speed of it plus 0.3 px. It is at least 15 px/s of a 1920-wide frame, and an
  adjoining part slides with it, since the view through a window moves as one and the parts of a turning
  head do not. The room holds meanwhile: its shift over those seconds is under 22 px (1920 wide) and
  under half the slide's, and its push or turn under 1%. A half second whose parts match more than twice
  as badly as the take's usual is the picture changing (a slow dissolve the cuts are not found by), and
  is not read.
- The item is the longest slide: `slides 23 px/s left from 1.0 s · right` (its speed, its way, from when,
  and where its part is in the frame), or `holds`. It is a fix only where the shot's words say the place
  stands still (`askedPlaceStill` over the description, the camera words and the movement: parked or
  engine off, words only a vehicle takes, or a car, van or the like that is stationary, stopped, at the
  kerb, come to a stop, does not move or stands still; a camera or a person that is stationary, stopped or
  does not move is not the place); elsewhere it passes with its figure, so a driving shot
  shows its street going by. It is advice, not a hard item: a fix is confirmed on the strip.

What it cannot see: a camera that moves through a parked car slides the cabin against the far view by
itself (parallax), and a push in does at the roof and dashboard, so a slide is looked for only while the
room holds, and a car that rolls under a moving camera is not seen. A creep of under two seconds, as at
the very end of an untrimmed take, is not flagged. People who move a region steadily one way for over two
seconds at more than 15 px/s would be; none of the kept takes did.

Checks from before the outside owe it (`LATER_TAKE_CHECKS`), as checks from before stillness owe
stillness, and `completeTakeChecks` measures whichever of the two a record owes from one read of the
picture (`measurePicture` with `only`).

**On the second chapter's takes** (`scripts/check-clip.mts` with `--still`, so a slide reads as a fix):

| Take | Known | Outside |
| --- | --- | --- |
| 8d-ofada take 1 | rolled: skyline slides, a lamp crosses at ~5 s | fix · slides 23 px/s left from 1.0 s · right |
| 8e1b take 2 | rolled (diagonals in the slit-scan) | fix · slides 66 px/s left from 0.5 s · centre |
| 8e1b take 1 | straight streaks in its slit-scan | holds |
| 8e1b take 3 | unclear: fast light streaks either side | holds |
| 8c takes 1–3, 8b take 1 | rejected, roll not confirmed by slit-scan | holds |
| 6b-pickup take 1 (untrimmed) | creeps forward after ~14.8 s, to its end at 16 s | holds (under 2 s) |
| 8d-ofada take 2 | parked; camera arcs for all 7 s | holds |
| 8c-redo (to 15 s) | parked; camera sweeps for ~7 s | holds |
| 8e2 | parked; push-in at the start | holds |
| 8a-redo (from 1.7 s), 8f, 8e3, 8d (from 6.2 s) | parked | holds |
| 9-driveback | driving across a bridge | slides 26 px/s left from 5.5 s · right (advice without `--still`) |

The nearest a kept take came was a head turned slowly over three seconds in 8e2 at about 12 px/s, under
the 15 px/s line; the rolled skyline slid at 17 to 23.

**Any clip, checked as the bench checks it** (`scripts/check-clip.mts`, #3503): a film made on another
site's tools had none of the Studio's checks, because they run only on takes the Studio made.
`npx tsx scripts/check-clip.mts <clip> [--camera "<movement words>"] [--still] [--nobody] [--line "<words>"]
[--from S] [--to S] [--before <clip>] [--after <clip>]` reads the clip with the bench's own media tools and
runs `measurePicture` (cuts and dissolves inside, the camera, stillness unless `--nobody`, the outside) and,
given a clip either side, `judgeLight` against their edges, printing each item as the panel lists it. It
uses the installed app's FFmpeg and ffprobe when they are there (`--ffmpeg` names another). The words, a
voice nobody wrote and lip sync are printed as not measured: the bench hears a take with the app's local
recogniser, a Voxa process it starts and holds a private key to, which a script cannot reach.

## `review_export`: a finished film checked before it is shared (#3073)

**Input:** a finished film by its export id, with a `window` when it is over 15 minutes.

**What it returns:**
- **Length:** the film's length, and when its production still holds the cut it was made from, the
  cut's length and the difference. The cut's length is the export's own render plan's: sound
  running past the picture is trimmed, and a base track's remembered end stays as black.
- **Format:** the picture's size, frame rate and codec, and the sound's rate, channels and codec.
- **Loudness:** FFmpeg's EBU R128 meter (`ebur128=peak=true`): integrated LUFS, loudness range,
  true peak, and the loudest short-term (3 s) value.
- **Shots:** from the cut when it is the film's, otherwise found in the picture. Each shot reports:
  - repeated frames and their period, as `clip_quality` reads them, from every native frame at
    48 px read in 60 s pieces, keeping only the steps. Each step is placed in its shot by the
    decoded time of its frame (FFmpeg's `showinfo`), not its index over the average rate, which
    misplaces frames in a variable-rate film;
  - jumps: steps of 1.6× the usual or more, every 3 to 6 frames, as rate conversions drop them (30
    to 24 every fourth);
  - for each clip whose own sound is muted in the cut, placed from an artifact or a take at normal
    speed: that sound against the film's mix over the clip's time, by `measure_sync`'s method. A
    window that opens inside a clip reads its sound from that point in. Each clip source is read
    from its own contained snapshot and its bytes rechecked. This comparison is `shots[].sync`.
  - `shots[].dialogueSync` compares the picture source's audio with the dialogue laid under it on
    the timeline. It works for a named take, a video artifact, or a shot whose accepted take is
    verified against the export. Music, ambience and picture audio are excluded from
    the reference, which is measured before the master limiter. The result gives the film interval,
    source hash, correlation and offset.
    A positive offset means the picture soundtrack is late. A comparison with too little changing
    sound or no verifiable reference gives a reason. Signal agreement cannot identify the words
    or judge a visible mouth.
- **Findings:** plain sentences, each with its shot number (and its label, cut to 60 characters;
  the shot table keeps it whole):
  - the film is longer or shorter than its cut by more than a frame;
  - no sound, sound under 44.1 kHz, or mono;
  - a true peak over −1 dBTP;
  - a shot that repeats or drops frames regularly;
  - a muted clip off the mix by more than a frame, with the shift that lands it;
  - how many muted clips' sound does not follow the mix (expected for a film shot's own ambience, a
    fault for a sung or spoken one).

**Limits:** dropped frames show only where motion is steady. Comparing a source soundtrack with
isolated dialogue requires a matching timeline, overlapping dialogue and a normal-speed picture source. Each shot compares up to 60 s,
searching 600 ms either side of zero. A range or episode needs its original frame bounds. An
outside film or changed cut can still be reviewed for its picture and its mix.

**Check a visible mouth.** In production chat, read the clip ID from the export review and use
`sample_video` to locate the speaker's mouth in the finished picture. Pick a window in which the
lips stay inside the same box. This call checks a three-second close-up.

```json
{
  "source": { "kind": "export", "exportId": "ex_scene" },
  "window": { "startSec": 4, "endSec": 7 },
  "mouth": { "clipId": "cl_closeup", "region": { "x": 0.42, "y": 0.58, "width": 0.15, "height": 0.10 } }
}
```

`review_export` runs the existing `measure_sync` mouth method on that region of the delivered
video, using only the dialogue placed on the timeline as its reference. A video-only take can
be checked this way. The selected shot's `mouthSync` gives the measured film interval,
correlation and signed lag in 40 ms steps. For example, +0.24 s means the visible motion
trails the voice by six steps. If the box stays still or the dialogue is silent, the result
gives a reason. Camera or head motion also moves pixels in the box. Check the images before
attributing a lag to the speaker. If an insert overlaps the selected clip, narrow the window
to the visible speaking interval. The export's measured picture duration and frame rate must
agree with the saved cut. No images or audio are sent by the measurement.

**Inspect captions from production chat.** Call `caption_sheet` with the finished `exportId`.
Each page shows up to two actual exported frames, with cue IDs, authored words, midpoint and decoded
time. Follow `next` until it is null. The recorded subtitle track is selected by default. Use
`trackId` to inspect another authored track. For a range or episode the times are on the exported
film's clock. Check burn-in readability in the image. Sidecar words are listed beside the image
and their appearance depends on the player. The tool labels the delivery mode and refuses a
changed cut. Re-export an older episode if its receipt has no frame bounds. Each page uses one
image under the normal image-disclosure policy.
Export receipts identify the saved cut. The first inspection hashes the file then present at the
recorded path. If someone replaced that file manually beforehand with another film on the same
clock, the receipt alone cannot authenticate the original bytes.

**On the music video:**
- The 3:47 30 fps film reviews in 29 s: 48 kHz stereo, −13.6 LUFS integrated, 4.2 LU range,
  −1.2 dBTP. One finding: the deep-water flood shot's 30 fps file carries 27 fps of motion (the
  tool provider's frame pattern).
- The earlier 24 fps export, where 30 fps takes were played at 24, shows three shots stepping twice
  as far every 4 frames.

The original review uses schema 144. Saving a review with isolated dialogue evidence requires
schema 185. A review with visible-mouth evidence requires schema 186. Caption pages use the
existing image receipt.

## Repeated shots in a saved cut (#3071)

`review_cut_repeats` takes a production ID and the saved revision from `get_timeline`. Read each page, then request its next comparison block with the picture fingerprint from block 0. The fingerprint also covers the take currently behind each shot. Each pair of blocks is compared once, including pairs far apart in the film.

The clip table gives global cut numbers, IDs, tracks, times and physical source windows. The findings distinguish multiple placements of a source, overlapping source ranges, a split or skipped stretch, and a return after an insert. For different sources it compares a 64-bit difference hash of each original middle frame. Distances of six bits or less are visual candidates. This comparison is before timeline reframing, mirroring, overlays and grading; inspect the final composition on the export. The table reports unread frames, and the summary distinguishes incomplete coverage from a measured block with no candidates. Muted tracks and text remain in the table.

Each block compares up to 32 clips against 32 others. Frames are measured locally from hash-verified snapshots, with at most three decoders active and a 90-second block limit. Pagination reuses the block already measured. The result contains numbers and identifiers and sends no image bytes. To prepare an edit, read the timeline itself.
