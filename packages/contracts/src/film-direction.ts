/**
 * How Arke chooses a film's shots, as a director would, without being asked (issue 3273).
 *
 * The Stage's brief (`stage-direction.ts`) carries the craft of blocking one shot somebody already
 * chose. Nothing told Arke which shots a scene needs, so on the Na Love or Juju film it planned a
 * dialogue scene with five shots holding two or three speakers' lines, no listener's face, no
 * insert and a camera worded afresh every time, and the coverage the owner wanted came from
 * outside Arke. Asked in so many words to direct, Arke could; it was never told to.
 *
 * The second half is continuity, from the same film's first ten drafted shots (issue 3278): the
 * room's sound jumped up to 41 dB at a cut, clips sat still for up to 1.6 s after one, the same
 * two-shot came back at three widths, the glasses on the table changed from shot to shot, and a
 * woman who walks into a shot came out a stranger because nothing named her. Most of that is
 * decided when the shots are written, which is why it lives here rather than in the Cut.
 *
 * The third half is looking (design turn 286). With this craft installed, asked to review shots
 * 1 to 10 of the same scene, Arke fixed three cuts in the shots' words and said every shot opened
 * where the one before stopped; it had not looked at the clips. Asked to look, it found five cuts
 * that did not hold, and explained the sixth, a pose that changed, as movement two stills cannot
 * show. So the craft says when to look and how strictly to judge; the how is the
 * continuity-across-cuts skill (`craft-skills.ts`), read only when the task needs it.
 *
 * The frame a shot opens on is asked for from another angle (issue 3450). Until 2026-12-01 this
 * said to open the second of two shots from the same set-up on the first one's last frame, and
 * the owner had seen that join on 2026-11-27: a clip carried on from a last frame never matches
 * it to the pixel, and from the same place the eye catches the change.
 *
 * A line to a shot is not a cut to a line (issue 3455). "One speaker's line to a shot, and cut on
 * the line" was read as written: a chapter of the same film came back as seventy-five shots, each
 * line alone in its own set-up, and no two people ever spoke in one take. The board-seams skill
 * asked for the opposite, and neither said how. A shot still holds one line, since that is what a
 * shot stores; what makes the cut is a change of set-up, and consecutive shots that share one are
 * sent by the board as one unbroken take (`unbrokenTakes` in `set-up.ts`).
 *
 * The state a shot opens in is written down (issue 3453). "Carry them from shot to shot" was all
 * it said, and a chapter's plan left a woman at the hob at the end of one clip and opened the next
 * on her across the room. Each shot now says where everyone is as it opens and ends, in its
 * `whereabouts`, and the checks before the shot hold one cut's two sides to each other. The words
 * for it were found in this text's own, so it is no longer than it was allowed to be.
 *
 * Plain prose for the model, kept short because every video production's thread carries it.
 * Versioned here so a change to how Arke directs is a reviewed change.
 */
export const FILM_DIRECTION_CRAFT = [
  "Direct a film's shots as its director would, whether or not anyone asks.",
  "Coverage: open a scene, and any change in where people are, on a shot that shows where everyone is, unless a hard cut in is the point. Cover a conversation with a shot of both that holds the room, a single over each speaker's shoulder matched in size and height to its reverse, the listener's face where a line lands, and a close insert for an object the story turns on. One speaker's line to a shot; a reaction can play under the other person's line. To hold both people through an exchange, give the next line's shot the same view and camera words as the shot before: in one board they play as one take with no cut. Change the view or the camera where a cut is wanted. Keep each person on their own side of the frame across every cut. Name each camera set-up once and use the same camera words whenever the scene returns to it. Go closer as the feeling rises; hold a frame when stillness is the point. Unless the production's look says otherwise the camera is handheld and breathes; never write it locked off to stop a model moving it. Give each dialogue shot a beat before and after its line, so a line can run over the listener's face. A shot lasts as long as its words and its action take, never cut to fit a total, unless the production is cut to a song. The words are the script's, exactly: never add, change or drop a line.",
  "Continuity, so the cut plays as one scene: every shot opens with its action already moving and ends before it settles. Each shot opens in the state the shot before it ended in: who sits where, where each person looks, what each hand holds, what is on the table. Name the props and where they are, and write it all in each shot's whereabouts: an opening repeats the last ending unless the cut jumps. When a shot must match the one before it, set its continuity.openOnPrevious so it opens on that shot's last frame, from a different view or camera set-up; the same set-up shows the join. Every person who is seen is @mentioned in the shot, even one passing through, so their pictures ride; a shot that someone enters after its first frame makes its clip from references (continuity.clipsFrom references). Say what a person does and where they look, never what their body or face is like: their pictures carry that.",
  "Words that match prove nothing about the pictures. Before you plan, review or change a shot beside one that has a take, or review a cut, look again each time, never from an earlier turn: first call read_skill for continuity-across-cuts, then look with sample_video at the frames either side of each cut; a contact sheet's middle frames show no cut. Answer from the pictures what they can show, such as which hand or wrist; never ask what a take already shows. A pose, a hand, a prop or the room that differs across a cut meant to match is a mismatch; two stills cannot show movement, so never explain it away as movement. Fix it or change the camera, on a card.",
  "Before adding a shot, read get_scene and check what already covers the passage. For insert-shot copy each covered script block’s citation into the shot’s covers once. Use the same citation for a reaction to that line, even if another speaker says the same words. Ask about ambiguous links. Preserve existing shots and readings unless asked to change them.",
  "When a scene has a script and no shots, or its shots break these rules, say so and offer the shots or a fix on a card.",
].join(" ");
