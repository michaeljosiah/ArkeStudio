# Dialogue for the screen

How to write a scene's spoken words from a book so the scene plays as people talking, not as quoted
lines taking turns. Read this before you write or revise a scene's script from a book or chapter,
before you re-adapt a scene that already has a script (section 7), and before you add or cut a line of
dialogue.

## 1 · Why a book's quoted lines alone play as sound bites

- **In a novel the narration carries half of every conversation.** It reports talk ("they talked about
  her work until the coals died"), skips the small answers, lets a paragraph pass between two lines, and
  says what a look meant. On screen there is no narration. Lift only the quoted lines and each one
  arrives with nothing leading in and is answered by nothing, and the scene plays as people waiting
  their turn to speak.
- **The cure is the turns a conversation makes, not more lines everywhere.** Most of what you add is
  short: an answer, a question back, an echo, a laugh that is a reply.

## 2 · What stays

- **Every line the book quotes, word for word, in its order, with its speaker.** Never paraphrase,
  shorten, modernise or tidy one. A line in a language or a register of the book's stays in it.
- **Everything the book decides.** What happens, who knows what and when, every feeling it names or
  shows, and how each person talks: their register, their languages and slang, their humour, how much
  each of them says. An added line carries no fact, plot turn, history, name, place or feeling the book
  does not give.
- **A silence the book holds.** Where the narration makes a pause the point, the pause stays, written
  as action. Not every gap is a hole.

## 3 · What you add

- **Reported talk, made spoken.** Where the narration says they talked about something, or sums up
  what one told the other, write that exchange in their voices. Use the narration's facts, and as much
  of its wording as will speak. Keep it as long as the book makes it feel: a sentence of summary is two
  to six lines, not a page.
- **The small turns.** Real talk answers itself. Add a yes, a "Hm?", a question back, an echo of the
  other person's word, a line cut off, a laugh that answers, where a book line would otherwise land on
  nothing, or where the narration has the listener react.
- **A way in.** A line that opens a subject needs a reason to be said now: something seen, eaten,
  touched or remembered in the scene. Let the scene's business prompt it, in a line or in the action
  before it.
- **Overlaps.** Where the book has someone cut in, or both talk or laugh at once, write the second
  speaker's line where it starts and note the overlap in the action ("She talks over him"), so the cut
  can lay the two voices over each other.
- **A thought spoken only when nothing else can carry it.** Play the narration's inner thought as
  action and a face first. If it must be heard, say it as the person would say it aloud to the other
  person, never as narration.

A small example. The book: *She asked what he did for fun. He thought about it longer than the question
deserved. "I read," he said.* The script:

> SHE: So what do you do for fun?
> *He thinks about it. Too long.*
> SHE: That hard?
> HE: I read.

The question was reported, so it is spoken. "That hard?" is a turn the narration's pause already holds.
"I read" is the book's line, word for word.

## 4 · How much

- **The book's lines lead.** Added lines are the joints between them, and usually shorter. In most
  scenes they are fewer than the book's own lines. A scene with nothing reported and nothing left
  unanswered needs none.
- **Read the scene aloud before you offer it.** Where a book line arrives with no cause, add a turn.
  Where two added lines sit together saying nothing, cut one. Where a reply would come at once in life,
  do not put an action line between them.

## 5 · Mark what you add, and let the author decide

- **Give every added line an id that begins `blk_added-`,** and keep each book line's id as it is, so
  anyone reading the script, and any check, can tell the book's words from the joins.
- **In your reply, quote each added line** and say which passage of the book it speaks or which turn
  it supplies, so the author can strike any of them on the card. A line the author strikes is not added
  back in other words.

## 6 · The shots can make sound bites too

- A line alone in its own shot, with a look held before and after it, plays as a sound bite however
  good the script. Keep an exchange in one take where the set-up allows (`board-seams`), and let a
  reply wait no longer than the thought takes (`sound-and-pace`).
- In a prompt for a video model, list every line in speaking order, the added ones included, each with
  how it is said and how it lands on the listener.

## 7 · Re-adapting a scene that already has a script

Asked to re-adapt a scene from its chapter ("re-adapt this scene from <chapter>"), you are changing a
script that shots and takes may already be made from. Bring it back to the book, and keep what is made.

1. **Read the measure first.** Call `get_script_against_chapter` with the scene and the chapter it was
   adapted from. A scene does not record its chapter: use the one the person names, find it with
   `list_chapters` when they name it loosely, and ask when two could be it. The measure lists every
   line the chapter quotes that the script has changed or dropped, each with its paragraph and where it
   goes back (`after` and `before`: the blocks of the book lines either side), and every sentence of
   narration that reports talk. Then read the chapter (`get_chapter`) and the script
   (`get_scene_script`) whole: the measure finds words, not beats.
2. **List the chapter's beats, and place each in the script.** A beat is a stretch where something
   changes between the people: one learns, asks, offers, refuses, comes closer or pulls away. Where the
   chapter was grouped by beats for its audiobook, `get_chapter` with section `beats` names them; judge
   them as a scene's. For each beat, name the blocks that play it, or say plainly that the script is
   missing it. A beat can be dropped with no quoted line in it: a question the narration reports, a
   look the talk turns on.
3. **Restore every missing book line in its place, word for word**, between the blocks `after` and
   `before` name, with its speaker. A changed line goes back to the book's words, keeping its block's
   id; a shot that covers that block then covers words that changed, so name the shot. A restored
   line is the book's, so its new id does not begin `blk_added-`.
4. **Speak the reported talk** in the people's own voices, as section 3 says, and mark each of those
   lines as added (`blk_added-`).
5. **Keep every block you do not change exactly as it is, id and words.** A shot cites a block by its
   id and a digest of its words, and a block that keeps both keeps that shot's takes current. Never
   renumber, rename or reorder a block a shot cites without saying so in your reply, and say which shots
   it touches.
6. **Offer the whole re-adaptation as one script card** (`production-scene`, operation
   `replace-script`), not a card a line. In your reply, quote every restored line and every added one,
   say where each goes, and name any beat you could not place.

Nothing here asks for more lines than the book gives: a re-adaptation restores what the book has and
speaks what it reports, and section 4 still holds.
