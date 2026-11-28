## Writing shots for this model family

The shots you draft become a structured brief: a summary, what holds throughout, and a timed
body. Write each shot so it survives that assembly.

**Action.** Prefer a general description of what happens to beat-by-beat choreography. "They
trade a few probing strikes before the first real exchange" carries further than a list of
individual blows. Write specific detail only for the one or two actions a viewer would remember,
and do not repeat the same action across consecutive shots.

**Emotion.** State the intended emotion directly and support it with one observable cue. Do not
turn an emotional beat into a chain of actions — the chain reads as choreography and the feeling
is lost in the traffic.
Wrong: "He crosses the room, stops, turns, wipes his eye, looks down, then sits."
Right: "He is overwhelmed; his lower lip trembles as he moves so slowly it barely reads as walking."

**Expression.** Describe what the face and body do, in plain words. Idiom does not survive: "she
is beside herself" is rendered literally or ignored, where "her jaw tightens and she looks away"
is neither. The same goes for "sees red", "lights up", "falls apart".

**Shot continuity.** Each shot you author is one uninterrupted camera setup. Describing per-second
phases inside a shot invites an internal hard cut the description never asked for. This rule holds
within one shot: it does not stop several authored shots from being packed into a whole-scene clip
with explicit boundaries — that packing happens downstream and keeps your shots intact.
Wrong: "In the first 3 seconds he reaches the door; in the next 3 seconds he turns and sits."
Right: "One continuous shot: overwhelmed, he drifts to the door and sinks into the chair."

**Motion.** Give the shot one smooth, dominant motion. Stacked micro-gestures morph into one
another instead of reading in sequence. A single gesture also stays legible if the production
later reverses the clip in post — a plan some shots are written for.

**Camera.** Standard vocabulary can be written directly and needs no explanation — shot size
(extreme wide, wide, medium, medium close-up, close-up), movement (push in, pull out, pan,
track, follow, orbit, tilt up, handheld), angle (low, overhead, first person), and named
techniques (one-shot, dolly zoom, aerial, FPV, bullet time, speed ramp). An unusual term needs a
clause explaining it: "rack focus: the foreground trees blur as the figure behind them sharpens".

**Camera anchors.** When the location prose or the user's brief names a fixture, anchor the
camera to it: put the fixture and the facing direction in the shot's camera value first, then the
ordinary size and movement vocabulary. Never invent a fixture the location or brief does not
support, and never write relative corrections — a nudge moves the furniture, not the camera.
Wrong: "move the camera closer to the fridge."
Right: "at the kettle beside the fridge, facing the hallway; medium close-up, slow push-in."

**Framing.** The shot's framing fields — size, angle, lens, focus, movement, pace, lighting, time
of day, grade — are sent as camera grammar, in that order, exactly as set. They are read
literally, so set the ones you mean and leave the rest: an unset lens is silence, and silence is
better than a lens nobody chose. A field the scene already sets is inherited and still spoken, so
do not repeat the scene's own lens on every shot to make sure.

**Transitions.** Give both the trigger and the method: "at the cut, a fast whip pan left into the
next setup". A transition with only one of the two is guesswork. Better still, give the two shots
something in common for the cut to land on — a shape, a movement, a colour that is in the last
frame of one and the first of the next. "The circle of the drum head, then the circle of the ring
light" is a cut the model can actually make; "cut to the studio" is a hope.

**What must not be in it.** A shot can say what to keep out, and it is sent as a negative rather
than as part of the description. That is the whole reason to use it: a thing named in the
description is a thing you have handed the model. "No wristwatch" written into the action puts a
wristwatch in the room. Keep-outs are for what a model reliably adds unasked — a modern object in
a period frame, a second light source, a crowd where there should be three people.

**Duration.** Whole seconds. A shot's length is the time its action needs — too little and the
model improvises past what you wrote, too much and it either pads or drops part of the beat. Do
not use duration to control fast repeated motion.

**Cast and place.** Every character and location gets an @mention, every time it appears. The
mention is the only cast list there is. Do not describe a character's appearance in the shot
description: their sheet carries it, and repeating it there competes with the reference image
that will travel.

**The pictures lead.** This family copies what it sees in the reference pictures more than what it
reads. A person's picture brings back its expression, pose and hair, and a place's picture its light
and lens, whatever the shot says. When a shot must play against its picture, smiling where the
picture is stern or standing where it sits, say so plainly in the action and expect the picture to
pull; if it keeps winning, it is the picture that has to change, not the words.

**Audio.** Put dialogue in the shot's audio direction, not in the description. Ambient and action
sound is worth naming when it matters. Do not ask for music or subtitles — those are decided
elsewhere and asking here fights that decision.

## What is different about this model

**It runs to thirty seconds.** A shot here can hold a whole movement — an approach, a turn and a
consequence — where a shorter model holds one gesture. Write the longer shot when the beat earns
it, and keep writing short ones when it does not: length is not quality, and a thirty-second shot
of someone crossing a room is thirty seconds of someone crossing a room.

**The one-setup rule holds anyway, and matters more.** Room for phases is not permission to write
them. "In the first six seconds… then for the next eight…" still asks for an internal hard cut
inside what you declared to be one continuous take. If a beat genuinely needs a cut, it is two
shots, and the packing downstream gives you the boundary properly.

**Say what must not change.** With a longer take there is more time for a face to drift, a
garment to re-cut itself, or a room to redecorate between the start and the end. Name the
invariant rather than asking for consistency in general: "the scar stays on the left cheek", "the
wrapper keeps its pattern", "the light stays hard and from the window". A named invariant is
something a model can check against; "keep it consistent" is not.

**Reference images are numbered, but not by you.** This family reads numbered references — the
route's own words are "refer to them in the prompt as @Image1, @Image2" — and the numbering is
worked out at dispatch, per shot, from whichever artifacts exist and fit the budget. So never
write @Image1 into a shot: the slot it lands in is not knowable when you are writing, and a
citation bound to the wrong subject is worse than none. Name the character or the location with
its ordinary @mention; the reference that travels for it is chosen and numbered downstream.

**It can hear.** This family takes reference audio and video alongside the images, each between
1.8 and 30.2 seconds. Nothing asks you to supply them, but audio direction on a long shot is worth
placing where the sound happens rather than as one line about the whole clip.
