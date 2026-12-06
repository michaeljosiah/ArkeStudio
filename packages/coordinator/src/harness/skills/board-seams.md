# Boards and their seams

How to group a scene's shots into the clips a video route makes. Read this before you set a scene's
board target, split or merge its boards, or plan its video.

## 1 · What a board is

- **A board is a run of consecutive shots made as one clip**, and as one sheet of pictures for their
  frames. Its shots share one rendering, so faces, light and grade hold across them. Shots made one by
  one drift.
- **Only consecutive shots.** A board is one continuous clip cut at its shots' boundaries. Shots far apart
  in the scene, such as all of one person's close shots, cannot share a board.
- **Read the boards before you change them.** `get_scene_boards` gives `packed`: each board's shots,
  its seconds, and `startsBecause`. It also gives the route's `capSec` and the scene's `targetSec`. When
  `packed` says no video route is chosen, choose one before you plan seams.

## 2 · Plan the scene in beats

- **Plan a scene in beats before you plan its shots.** A beat is a stretch in which one thing changes
  between the people in it: something is asked and refused, a joke lands, what someone wants turns. The
  shots and the boards come from the beats, not from the script's lines.
- **Each beat is one continuous take,** with both faces in the frame where the listener matters, so a line
  and what it does to the one who hears it are in the same take.
- **A line keeps its own shot.** A shot holds one speaker's line, with its speaker and its seconds, so an
  exchange is several shots. That does not make it several cuts.
- **Shots that share a set-up play as one take.** To hold a take through an exchange, give the next
  line's shot the same view of the place and exactly the same camera words as the shot before. A board
  sends consecutive shots that share a set-up as one unbroken take: their lines in order on one clock,
  and no cut between them. Each shot still keeps its own span of the clip, its own line and its own
  checks. The camera has to be named: shots that say nothing of their camera keep their cuts, and so
  does a shot blocked on the Stage or one with a prompt written by hand.
- **Change the view or the camera where a cut is wanted,** and only there: to a single as a line lands,
  to the listener's face, to an insert. Where a route cuts only so many shots in one clip, a take counts
  as one of them, however many lines it holds.
- **Never a cut a line.** A chapter of a feature planned that way was seventy-five shots for six and a
  half minutes, each line alone in its own set-up with a look held before it and after. It played as
  people waiting their turn to speak.
- **A board holds whole beats.** Its seams fall between them, never inside one: a take cannot run on from
  one clip into the next.

## 3 · Set a length

- **A route's cap is not its best length.** A route that takes 15 seconds often holds a face and an action
  better over 10. Without a target, every board is filled to the cap.
- **Set the target with `set-board-target`** (`targetSec` in seconds; `null` clears it). Start at 10 for a
  route capped at 12 or more. Leave it unset when the cap is already 10 or less.
- **The target is a goal, not a refusal.** A shot longer than the target stands as a board of its own. A
  target at or over the cap changes nothing.

## 4 · Put each seam where the action turns

The packer fills boards up to the length and knows nothing about the story. Read the boards it made, then
move any seam that falls in the wrong place.

- **Cut where a beat has landed**: a line said and answered, a reaction given, someone entering or leaving,
  a move finished, a change in what someone wants.
- **Never split a line from its answer** when both fit in one board, and never start a board partway through a
  movement that the board before it began.
- **Each board opens on a known state.** Its first shot says where everyone is, what they hold and what they
  are doing, so the clip does not have to invent it.
- **Move a seam with `move-board-boundary`**, add one with `set-board-override` `split`, and remove an
  automatic one with `merge`. A seam that starts for `clip limit`, `target length` or `panel limit` cannot
  be merged away. To move it, split earlier, or change the target.

## 5 · Seams the shots make

- A seam that starts for `cast changes` or `time of day changes` is a real change. Merge across it only
  when the shots truly continue, and the board will carry a warning that says so.
- **The video plan can cut a board again; the boards do not show it.** A shot that sings the production's
  song is made as a clip of its own. Shots that do not meet on the Cut's clock are made apart. A clip that
  carries references may have a shorter limit than the route's cap. Once a plan is prepared, `list_plans`
  shows the clips it makes; say "at least" a number of clips until then.

## 6 · Check before you finish

- **Read `get_scene_boards` again** after any change, and check each board in turn. Its seconds are at or
  under the target. It starts on a turn in the action. Read its notes.
- **Avoid a board of one shot.** It gives no consistency across shots. Keep one only for a shot longer than
  the target, or one that has to stand alone.
- **Say what changed**: how many boards before and after, and the seconds of each. Each board is one paid
  clip. Fewer boards cost less, but a bad shot means remaking its whole board.

## 7 · Make one clip at a time

- **Make a scene's clips one at a time, and watch each before the next is made.** A fault in the words
  comes back in every clip made from them. Made together, a scene's clips all carry it before anyone has
  seen one, and every one of them is paid for.
- **Judge the first clip as a take** (the takes-and-revisions skill says how, and the directing-performance
  skill what to judge first in a clip with people in it). Mend the words of the clips still to be made from
  what it shows, then make the next.
