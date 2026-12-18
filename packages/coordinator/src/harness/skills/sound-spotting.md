# Spotting a filmed scene's sound

Spotting is done once a scene's takes are on the cut. It marks every sound the audience hears and when, on the picture as it plays: each line where it is heard, each effect on the frame its action happens, the room under the scene and where it falls away, and music or none. The Score's sound stave says what the scene wants. Spotting says where, to the frame. A dub and its checks are made from the cues later, so a cue is an instruction and not a note.

## Read first

Read get_scene_sound. If it says onCut false, the scene has no stretch of the cut. Say so and stop: nothing can be spotted on a cut that does not play it. Read get_scene for the Score's sound stave (its bed, its music, its cues at lines) and each beat's sound. What the person wrote there is what they want heard; spot it where the picture puts it.

Each shot in the read names the take it plays and the stretch of that take's own clock it plays, take.fromSec to take.toSec. A cue is kept in those seconds, so a trim in the Cut never moves it. take_strip, sample_video and transcribe_audio read a production take on that same clock. What you see or hear at a take's second goes into the cue as it is: never convert it to the scene's seconds. Place a cue only inside the stretch a shot plays. A moment the cut trims away is not heard.

## Look and listen

Hear the words first. Run transcribe_audio on each take that carries lines, over the stretch the cut plays (at most 60 seconds a read; four speech reads a run, so read the takes with the most lines first). A line's cue is lane line, its blockId, the take, atSec at its first word and endSec at its last. The words are the Score's own; a line's cue never carries them in what. Match each heard line to its block by its words. A line heard only as text, with no word times, is left untimed: say which, and do not guess.

Then look. take_strip gives a take's frames about every half second, which is enough to find an action but not its frame. Find each moment with it, then sample_video a short interval around it (four to eight frames across half a second) and take the frame where the action lands. A cup's sound is where it touches the table, not where the hand starts to move. A door's is where it meets the frame. Pictures are shared with every other look in the run, so spend them on the moments that make a sound.

Never say you heard an effect. Transcription hears words. An effect is placed from the picture, and listen_audio gives impressions, not times.

## The cues

Write what in the words a sound model is told: the thing, what it is made of, what happens to it, and the space it happens in. "Glass bottle set down on a wooden table" is a cue. "Bottle noise" is not. One sound to a cue. A run of the same sound (steps, knocks) is one cue a sound where each is seen, and otherwise one cue with an end.

Set loud (soft, normal, loud) and near (close, room, far) for how it reaches the audience, not how loud the thing is. A sound heard and not seen, a car outside or a voice next door, is offScreen true.

Room is the place's air under the whole scene: one cue with lane room, what (the place in a few words: its hum, what is outside, how big it is) and no endSec, on the first shot's take at its fromSec. Where the room falls away, as the Score's sound may ask on a beat, add a cue with dip true from the moment it falls to the moment it returns.

Music is made apart from the dub. Spot it only where the Score's sound asks for it: its in, its out and its feel in what. Otherwise give the scene one music cue with none true, so nobody adds music it never wanted.

Name each cue sp_ and a short slug of your own, unique in the scene. Keep a cue's id to move or change it, and send null to remove it. Leave the person's own cues (by person) as they are unless asked.

## The card

Propose the whole spotting as one production-scene-command card with one set-score command that carries only spots: Spot scene N. The Sound view shows it outlined until the person approves it. In a sentence or two, say what you placed and what you could not time, and the moments you were least sure of. Make nothing: no dub, no effect, no take.
