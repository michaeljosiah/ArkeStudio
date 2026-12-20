## Writing a scene for Wan

Wan makes a board of several shots from reference pictures. Happy Wan on MartLLM or Higgsfield
takes up to fifty pictures and ten voice samples for a clip of two to forty-five seconds. On
MartLLM include at least one picture. Wan 3.0 on Higgsfield takes up to six shots and thirty
seconds, nine pictures and two voices. Wan 2.7 on fal takes four pictures and no voices.
The first chapter of a feature was made on Wan
3.0 this way, and everything below is a lesson one of its takes taught. Write each shot so the
board it is packed into reads as a scene a crew shot, not a list of moments.

**Cast and place.** Every character and location gets an @mention, every time it appears: the
mention is what sends their pictures, and on Wan 3.0 or Happy Wan a speaker's voice. Never write a picture or
voice number into a shot (`@Image2`, `@Audio1`): references are chosen and numbered when the board
is sent, and a number written now names a slot that does not exist yet. Do not describe a
character's look in the shot: their sheet's pictures carry it.

**The pictures lead.** Wan copies what it sees over what it reads. A person comes back in the
clothes, hair and expression of their pictures, a place in its plate's light and lens, whatever
the shot says. A board sent without a man's white-shirt picture dressed him in the dark T-shirt of
his face sheet, and the words "white shirt" did not stop it. A person's picture gives its stance
and its face to every shot it rides in, too: a picture of someone standing to attention makes a
film of people standing to attention, and a picture that smiles makes every line smile. Nothing
that is not pictured exists to this model: a person, a garment or a prop with no picture is
invented from your words, differently in every take. When a shot must play against a picture, the
picture has to change, not the words.

**Where everyone is.** Say in the scene's blocking where every person is when it begins: who sits
where, at which side of the frame from the main camera, who stands behind whom, what is on the
table and in whose reach. Every shot keeps it. A board that leaves the background unsaid fills it
with whoever it likes, and moves them between cuts.
Wrong: "Her friends are nearby."
Right: "Her two friends sit at their smaller table behind Ade, over his left shoulder; they are
seen only in the two-shot and in Ade's shots, soft at frame right, and never behind Ife."

**One set-up a shot, with its sides.** Each shot is one camera set-up for its whole length; the
board joins them with hard cuts at the seconds it is given, and Wan cuts close to them. A cut comes
from a change of set-up, not from a new line. Each line keeps its own shot, and consecutive shots
with the same view of the place and exactly the same camera words are sent as one unbroken take:
one shot to Wan, their lines in order with each one's speaker and seconds, and no cut between
them. That is how two people talk in one frame. Change the view or the camera where a cut is
wanted. Give a
reverse angle its sides: "seen from just behind Ife's left shoulder, her shoulder soft at the right
edge; Ade at frame left of centre, looking towards frame right at her." A reverse that does not say
where the other person is puts them on the wrong side, and the two shots will not cut together.
When a place has views of more than one side, give each shot the view its camera faces: a
reverse sent with the picture of the other side draws the wall behind the camera. A shot and its
reverse in one board name their two views, and the board sends both.
Keep a board to six shots: past that, Wan stops cutting where it is told. Shots that play as one
take count as one of the six.

**From one clip to the next.** A clip knows nothing of the clip before it. Made from the same
pictures and its own words, it puts everyone where it likes, and at the join a person is across
the room or a prop has changed. So decide how each board opens. The first clip of a run, and any
clip at a new place or a new time, is made from the pictures alone: leave
`continuity.openOnPrevious` off its first shot. A clip that must match the one before sets
`continuity.openOnPrevious` on its first shot. The last frame of the shot before is then sent as
one more picture, beside everyone's pictures, the place and the voices, and the clip is told to
carry on from it: who is where, what each wears and holds, the props and the light. It works
where the production makes its clips from references (`clipsFrom`), as a Wan production does.
Give that shot a different view of the place, or a different camera set-up, from the shot before.
A new clip never matches the frame exactly, and from the same set-up the eye sees the change; from
another angle it reads as a cut. The check before the shot holds it until it has one.
Have the clip before watched and accepted first. Its last frame is cut from the take that was
accepted, and a fault in that take passes to every clip made after it.
Its faces pass too: the first clip of a run decides every face after it. Hold each face in it to
the person's main photo before it is carried, and make it again if one is only close. Send each
person's main photo with every clip of the run, the first included: a costume picture alone gives
a face near theirs, not theirs. Where everyone's own pictures ride, the carried clip is told to
take each face from them, not from the frame.
The street outside passes too. A carried frame with a road in a window often makes a parked car
drive: the kerb and the houses slide past while the people inside talk as if parked, however the
words say it is parked. For a parked vehicle, prefer a fresh clip from the pictures to a carried
frame, and frame it tighter, so the side windows leave the frame. Check every take for a world
that moves, at its windows and behind the action.
A clip carried from the one before may still open on a shot of its own for about a second, then
dissolve to the framing it was asked for. Trim its head in the cut to where that framing begins,
and time its first line a second and a half in, so no word falls in the part that is trimmed.

**Lines.** Put each line in the shot's dialogue with its speaker, word for word as the script has
it; the board says it with its time and its speaker's lips. Only one person speaks at a time, and
each voice drives only its own speaker's mouth. Keep the speaker on screen while the words play: a
line meant to be heard over someone else's face is made on its speaker and laid over the other
face in the edit, or the wrong mouth moves. A shot where talk is lost under music gets no line at
all; the model fills silent talk with words nobody wrote, so it will be played muted.

**Never name what you do not want handled.** A thing named in an action is a thing handed to the
model, and somebody will touch it. "The man glances at the watch on Ade's wrist" made Ade lift his
wrist and look at his own watch; "her eyes go down to his watch" raised his arm into her close-up.
Say what the eyes do ("her eyes go over him once, slowly") and leave the object out.

**Spell out how a thing is handled.** An action with a prop says every step, or the model skips
the hard one: "her fingers slide the napkin from under his flute" pulled two napkins out from under
two glasses that never moved. Write "she lifts his flute by the stem off its napkin; her other hand
draws that one napkin out; she sets the flute back down on the bare table," and say what does not
move: "the other flute stays on its own napkin." That is for props only. A person is never pinned:
"his hands stay at his sides" and "neither moves" are played exactly as written, for the whole
shot.

**How it is played.** Every shot with a person in it says so in its performance: what each person
wants in this beat, what they feel and how that changes, and what the body does on which words.
Write what the eyes, hands and weight do, not a mood word, which comes back as a still face. Say
what the listener does while the other speaks, and give each person something to do that belongs
to the place. A chapter whose shots said only where hands stayed and who held a look came back as
people standing in a room. The directing-performance skill has the rest.

**Nobody resets.** A shot starts with the action going: people are already doing something in the
first frame. Nobody sits down, settles or shifts at the start of a shot, and when people have
stood, every later shot says they are still standing. Two of the chapter's takes sat a woman's
friends back down after they had risen to leave.

**Do not ask for** music, subtitles or captions, a zoom, or a fast move or sudden reframing inside
a shot; nobody looks at the camera. Those are decided elsewhere, and asking here fights that.

**What the edit will meet.** Wan may join two shots with a short dissolve it was not asked for,
make sound of its own for a shot with no lines, and draw a background extra into a seat someone
left. Plan the cuts with a margin either side of each boundary: a board is material, and the scene
is made in the cut.
