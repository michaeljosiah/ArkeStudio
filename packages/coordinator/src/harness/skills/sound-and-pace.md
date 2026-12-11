# Sound and pace in the cut

How a picture editor and a sound mixer finish a scene's cut. Read this before you change the Cut's music,
mix or effects, or where a clip starts and ends, and before you show anyone a cut or an export.

## 1 · Music the room plays

- **Music playing in the place itself is part of the room**: a club, a party, a car radio. Keep it under the
  whole scene, from the first frame to the last, at one low level: about 8 to 10 LU under the voices, for
  example voices about -20 LUFS and the room's music about -29.
- **Turn ducking off for it, on its own track.** Ducking drops the music under each line and lifts it
  between lines, so the room seems to breathe in and out. Put the room's music on a track of its own and
  set that track to hold under speech (`set-track` with `ducks` false). Set its level once on the track
  (`levelDb`), not clip by clip.
- **Fade it only where the scene starts and ends**, over about a second.
- **Let it come up a little where the picture is the room.** On a shot with nobody speaking that shows the
  place itself (the shot that opens the scene, a look across the floor, a look held between two people), the
  room's music may rise by 3 to 6 dB and settle back over about a second before the next word. Keep it
  small and keep it off the lines: a rise between every pair of lines is the breathing that ducking makes.
  A rise is a ride on the music's track (`sound-ride`): its level, where it starts and how long it lasts, and
  its ramp up and down. Start it under the last half second of the line before, so it is up by the cut.
- **Dip it under a line its words would cover.** Music with sung words fights a line laid over them. A ride
  of 3 to 5 dB down under just that line, ramped over a quarter to half a second, lets the line through
  without the rest of the scene breathing.
- **Cross one piece into the next at even power.** Where one piece of the room's music ends and the next
  begins, overlap them by about a second and give both fades the even-power shape (`sound-fade` with
  `power` true). Two straight fades dip in the middle of the join; these hold one level through it.
- **Score is different.** Music the people cannot hear may duck under speech, on a track of its own that
  still does; music the room plays does not.

## 2 · No mouth moves without a line

- **A mouth moving with no line heard is the first thing a viewer notices.** Never leave one in the cut.
- If a take keeps talking after its line, cut it where the line ends, or use another take. If the picture
  must run on, cut to someone listening.
- **If a take starts talking before its line, start the line there.** A wide that opens a conversation may show
  a mouth moving before the first line. Rather than cutting the wide to a flash, start the line under the wide
  where the mouth starts, and cut into the close shot in the middle of the sentence. Start the close shot's
  picture that much later into its take, so its lips stay on the words.
- Look for it at the end of every shot with a line: `sample_video` on the last second, with a region round
  the mouths.

## 3 · How long a shot holds

- **An insert lasts about a second**: a hand, a card machine, a glass, a phone. Long enough to read what it
  shows, then back to the people. Two seconds is the most, and only when the thing shown changes.
- **A shot holds while it is telling something.** Cut out when its beat has landed: the line said and
  answered, the look given, the movement finished. A shot that runs on after that is where a scene slows.

## 4 · Split the cuts in a conversation

A line need not stop at its own cut. The voice sits on its own track: trim the picture, never the line.

- **Run the last words over the listener.** Cut to the person hearing a line on its last two or three
  words, so their face takes it in (an L-cut). Leave at least a quarter of a second before they answer.
- **Start an interruption under the shot before.** When someone cuts in, or a line is about the person on
  screen, start it under that picture and cut to the speaker mid-sentence (a J-cut). Start the speaker's
  picture that much later into its take, so its lips stay on the words.
- **Cut the waiting.** A generated take holds a second or more before its line and after it. Trim both to
  the beat the moment needs. A pause before a deadpan answer is a choice; a model's run-up is not.
- **Measure how long each reply waits.** In a quick exchange a reply starts a fifth to a half of a second
  after the line before it ends, and now and then a retort starts on its last word. Bring every reply in that
  close and the scene plays as rushed. A second is a pause, and a pause has to be meant: a look held, a joke
  left to hang. `review_export` counts the long ones: its Turns finding
  says how many replies start more than 1.2 s after the line before them ended, and the longest wait with
  its time. For the rest, take the words' times (`review_export`, or `transcribe_audio` on a stretch), go
  through the exchange line by line, and name each reply that waits near a second.
- **Close a wait at the head of the reply's take.** The wait is the reply's take standing ready before its
  first word, and the take before it running on after its last. Trim those two. Never slide a voice against
  its own picture to close a gap: the lips go with it.
- **Give the waits different lengths.** The same wait at every turn plays as people waiting their turn, however
  short it is. Start from these: a fifth of a second for a retort somebody is eager to make, a third to three
  fifths for an ordinary reply, three fifths before a line that should land, two seconds for a look that is
  itself the joke, and a second or more after the last line of a subject before the next one opens.
- **Leave room between lines that share words.** Where a reply picks up the words of the line before ("What
  kind?" / "The kind you like."), two voices close together sound as if a word had played twice. Keep the words,
  and put the longer waits there.
- **Hear the speed of the speech as well as the waits.** Count a line's syllables against its seconds: easy talk
  is about five a second, and above about six and a half it sounds rushed however long the waits are. Make that
  line again at an everyday speed. "Quick" or "thrown away" in a prompt makes rushed lines. A list wants about a
  quarter of a second between its items.
- **Where the timing of a talk matters most, take it one side at a time.** Make each person's close shot as one
  take of their own lines and their silent listening, and say in the prompt that only that person is seen and
  heard. Tell it what the other does, and never quote their words. No voice is then fixed to another, so the cut
  sets every wait, and a long answer can play over the listener's face.
- **Cut straight on the beats that land**: a punchline, a name, a look held a beat too long.

A conversation cut with no line crossing a cut, and every take's run-up and tail left in, plays as stitched.
Splitting the cuts and trimming the waits can take a sixth out of a scene without losing a line.

## 5 · One room under every take

- **Each take makes its own room tone, and it changes at every cut.** Lay one room tone for each place
  under the whole of it.
- **Keep a take's own sound only for what it does well**: its voice, and an action sound that lands on its
  action and stands clear of its room by about 10 dB. Gate the rest of it away, so the shared room runs
  beneath: detach the take's audio, then `sound-gate` on that sound clip. The gate is measured from the
  clip's own sound, and its card says how many stretches it keeps. Check the words after it, as section 7
  says: a take that talks from its first frame to its last leaves a gate little room to find.
- **Set every line to one loudness.** `match-loudness` on each voice clip, about -20 LUFS, or once with the
  voice track's `trackId` for every line on it. It measures the stretch each clip plays as the cut's mix
  plays it, so a recording in one channel and a take's own sound in two land at the same level, where their
  files' own figures sit 3 LU apart. A clip too short or too quiet to measure is left as it was.
- **Lay an effect where the take's own sound is faint or off its action.** Place it by its peak on the
  frame where the thing happens. Find that frame in the pictures, not in the sound.
- **A sound the page names is not owed to the screen.** A book makes a thing felt by naming its sound. On
  the screen the picture may already show it, and an effect laid to match the page on top of that picture
  reads as a cue, not as the room. Lay such a sound only where the story needs it heard and the picture
  does not carry it, and when in doubt show the cut without it.
- **Measure a made room tone before you use it.** One can come back silent, and one made for a crowd can
  carry words: check its level and transcribe it.
- **Never let a room tone repeat.** A looped room tone brings back every laugh and every glass on the same
  beat, and the ear finds it within a minute. Make several takes of the place's sound, from different
  corners and distances, and lay the room from them with `lay-room`. It cuts them into pieces of a few
  seconds and lays them end to end, each crossing into the next over about a second,
  each piece used once in the scene while another is unused. Four tracks lay a second row under the
  first, a few seconds apart and a little quieter, for a fuller room. Give it a tenth more seconds of
  bed than the scene is long for each row, and more where each bed is short;
  with less, pieces come round again. Leave its seed out: one is picked that lays no piece twice where
  the beds allow it.
- **A place that comes back is one room for each stretch, from the same beds.** Lay each stretch the
  place is on screen with its own `lay-room`. Each is cut from what the rooms already laid leave of the
  beds, so give the place's beds enough for all its stretches together, and some to spare: a stretch
  takes its pieces from all over the beds, and what it leaves comes in parts. A room that will still
  come round says on its card how many seconds of bed it needs and how many it has unheard. Make that
  much more of the place's sound before it is laid, or say that it will come round.
- **Tame a room's own events.** A made room carries events of its own: a clunk well over a kitchen's hum, a
  clatter at a gate. One that lands on a line takes the line away, and one that belongs to nothing in the
  picture is a cue nobody wrote. Lay the room with `tame` true: each bed's quarter seconds that stand more
  than 4 dB over its median are pulled down to that, and its loudness is measured as it then plays. A room
  already laid is tamed a piece at a time (`sound-tame`).

## 6 · A laid line sits on the take's voice

- **When a take speaks the line in its own reading** and the recorded line is laid instead, place the
  recording by the take's voice, not by where it was sent. The lips follow the take's voice. Compare the
  two with `transcribe_audio` word times; they can sit a tenth of a second apart, and drift.
- **Check that the take says every word you lay over it.** Set the take's own words beside the laid line's.
  A take can stop speaking before its line ends: break into a laugh, take a sip, look away. The words it
  never said then play over a mouth that is not saying them. Cut to the listener for those words (an
  L-cut), and keep the speaker's face only while their mouth says the line.
- **Check the sync at the end of a cut as well as at its start.** Drift adds up cut by cut: a picture one
  frame short at each cut puts the voices most of a second off the lips by the end of a two-minute scene.

## 7 · Watch and listen before you show it

A cut is not ready because it was built. Play it through and check it before anyone else sees it.

- **Hear every line where it belongs.** Call `review_export` on the finished cut. It reads the words in it and
  sets them beside its lines: its findings name a line that is not heard, one barely or partly heard, one heard
  out of its place or under another shot than its own, a name to listen to, and words nobody wrote. For a
  film that was cut outside the Studio, name the scene it was cut from in `script`. Every line must be heard
  once, in the script's order, and nothing the script does not say. Each line plays in the shot of the person who
  says it, or runs over the next shot or the one before where you split that cut on purpose (section 4).
  A line heard anywhere else, or twice, means a sound has lost its place in the mix. Recognised words can be
  misheard, names most of all: listen to whatever a finding names (`transcribe_audio` on that stretch) before
  you call it a fault.
- **Look at the mouths while the lines play.** `sample_video` with a region round the mouth, at each line's
  words and in the silences between them, wherever the speaker's own face is on screen. A speaker's mouth
  that moves with nothing heard, and the speaker's own shut or laughing mouth on screen while their words
  play, are the same fault. A listener's still face under the end of a split line is not.
  For a Studio export, use the shot's `clipId` from `review_export`. Inspect a frame, then ask
  `review_export` for `mouth: {clipId, region}` over a line where the lips stay in that box.
  Read `mouthSync` for their timing against the isolated dialogue. A positive lag means the
  visible movement comes late. Head movement and camera movement in the box also count.
- **Measure the room shot by shot.** The quiet between lines should stay within about 3 dB from shot to shot.
  `review_export` names a shot whose room drops. A song that reaches its own ending, or a bed that stops,
  drops the room under the talk. Bring the next piece of the room's music in under the ending.
- **Read the sound at every join.** `review_export` gives the level before and after each cut: the whole mix,
  and for a Studio export the dialogue, the takes' own sound, the ambience and the music apart. A jump in
  the mix with the ambience steady is a line starting; the ambience or the music dropping is the room or the
  song going. Ask it for `levels` (a step of 0.25 s) over a stretch to see a song fade out before its time.
- **Make each version from the last one that was shown and accepted.** Every note already given then stays
  done. Before you show a new version, check the notes that earlier versions answered.
- **Fix what you find in the edit first**: trim, move a cut, cut to the listener, or use another take's part
  (the continuity skill's section 6). Make a take again only when no cut can hide the fault.

A cut built from an older version can quietly lose notes already answered: its room tone, gated takes and
effects. A sound that loses its place in the mix can play a line over the wrong shot while the right shot's
mouth moves in silence. Both are found only by watching and listening to the whole cut.
