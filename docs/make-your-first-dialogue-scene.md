# Make your first dialogue scene

At supper, Mira asks about a letter. Cut to Niko **while she is still talking**.
Let him close the box before he answers. Try two different cuts and listen for
the pause. Each film lasts 9½ seconds.

## Start offline on Windows

Use a Studio source checkout with Node 22.12 or newer and the dependencies
installed with `npm ci`. You also need the installed Studio speech runtime,
eSpeak NG, the local Kokoro 82M model with Bella and Michael, and FFmpeg and
FFprobe with H.264 and AAC support. The exercise uses those files already on
your computer. [See the setup notes for custom paths](development/testing.md#the-letter-with-local-voices).

From the checkout, run this in PowerShell.

```powershell
node --import tsx scripts/film-supper/rehearse.mts
```

Wait for two **Verified** messages. Open the printed practice folder and play
`supper-72.mp4`, then `supper-66.mp4`. In the second film Niko appears a quarter
second earlier. Listen for the same two voices and one click at the same times.
You can stop here without a sign-in, upload or purchase.

If Studio’s local English Whisper model is installed, add `--check-words`
to compare each selected reading and both exports with the screenplay.
This also rehearses approval and Undo on a temporary copy. An offline test
changes the box and price, then returns the local wide shot through the
job queue. The test uses a simulated balance and spends nothing. Your
practice scene opens on the drawings, ready for your own review. A recognizer
can mishear a name or miss a reply, so listen if the transcript differs.

To try the edit, keep this terminal open. Set the root to the **new practice
folder** printed above, replacing the example suffix. Use a fresh terminal if
another project is open. Leave the usual Studio folder alone.

```powershell
$env:ARKE_STUDIO_ROOT = (Resolve-Path -LiteralPath '.dev\supper-ABC123' -ErrorAction Stop).Path
$tools = Join-Path $HOME 'AppData\Local\Programs\Arke Studio\resources\ffmpeg'
$env:ARKE_FFMPEG = Join-Path $tools 'ffmpeg.exe'
$env:ARKE_FFPROBE = Join-Path $tools 'ffprobe.exe'
npm run dev:coordinator
```

In a second terminal in the checkout, run `npm run dev`. Open the private
**Arke session** link it prints. Choose **Supper · Practice → The Letter**.
To reset, stop both commands with Ctrl+C, close those terminals and start again.
Every run makes a new folder and leaves earlier edits in place.

## Write and prepare

Open the **Supper** scene. The screenplay has two lines.

> **Mira**   Niko, did my letter arrive this morning?
>
> **Niko**   It came just before supper.

Four drawings show the wide shot, Niko listening, the latch and his answer.
The wide shot and insert share the **Letter box → Open** reference. Check
the red lid and brass latch in both. Open **Library → Audio** to find the
two selected readings. They already play on Dialogue. Keep the latch
on its own track.

## Direct the pause

Open the **Cut**, choose **1 · Supper** and switch on **Animatic**. Press Play.
On a narrow screen use the play button below the picture. You can also focus
**Animatic** with Tab and press Enter. The ordinary Cut still reports missing
footage while it holds drawings for the rehearsal.

| Frame at 24 fps | What to watch and hear |
| --- | --- |
| 0 | Both diners in the wide shot. Mira starts at frame 12. |
| 72 or 66 | Watch Niko listen. Mira's recording ends at 108. |
| 120 | Cut to his hand. The box clicks at 144. |
| 156 | Return to Niko. Hold six frames before his reply starts at 162. |
| 222 | The answer ends. Hold the look through frame 227. |

Try this performance note in **Direction**. “Keep your hand on the lid.
Listen to Mira, look down on ‘morning’ and wait before you close it.”
For another plan, use **Stage** to try matched views over each shoulder.
Keep both cameras on the same side of the line between the diners. If a
camera-side warning appears, check that Mira looks right and Niko looks
left before changing the angle. Staging is optional.

## Save a comparison

In the scene’s Cut, open **Take Score timing**. If you skipped the word
check, choose **Check words locally** for each line when local recognition
is available. You can also skip approval and go straight to the sample clips.

After watching the scene and checking the words, choose **Approve animatic**.
The first suggested take covers shots 1 and 2. Check shots 3 and 4 as well.
With a keyboard, Tab to each checkbox and press Space. Leave the size at
**720p** and choose **Build Take Score**. This step works offline.
Check that the request keeps 228 frames and trims 12.
Find both voices and the open box for shots 1 and 3. The practice cast
uses separate silhouette views. Open **Generation prompt**. Mira is in
frame for shot 1 and speaks off screen over shot 2. Niko is in frame
when he answers in shot 4. Stop before live pricing or generation.

## Try footage locally

1. Select **Supper** on the Picture lane. In **Inspector → Takes**, choose
   **Use** beside the sample clip. On a narrow screen choose
   **Trim → Choose take → Use**.
   The first picture moves. The voices stay on Dialogue.
2. Reopen the Cut. One of the four shots now has footage. Select **1 · Supper**,
   switch **Animatic** back on and open **Take Score timing**. If you saved
   the animatic, choose **Compare a previous approval… → Version 1** and
   **Play approval**. Compare the opening drawing with the moving shot.
   **Undo** returns to the drawing. Use the sample again, then choose
   the sample on each remaining shot.
3. To try a separate import, choose **Import to Library** and pick
   `wide.mp4` from the practice folder. Leave this extra copy in the Library.
   All four shots already have silent sample footage to choose from.

## Generate only on a project you intend to send

Skip this step for the practice film. For a project with selected performances,
review **Take Score timing** on the scene and approve the animatic when ready.
Check the shots in order, the reference pictures, the exact words and the sound
plan. A wrong prop or repeated line needs a correction before you proceed.

A **Draft** tries the acting. **Make final** generates another performance
at a larger size. **Upscale** enlarges an existing eligible take.
[Compare the choices and review costs](film-takes.md). A live price and
balance check contacts Topview. **Approve and generate** sends the reviewed
material and authorizes a paid job. Inspect the return in **Take diagnostics**.
If words repeat, a face changes or a cut lands early, leave that candidate
out of the Cut. Review corrections and the new price before any retake.

## Finish

Turn off **Animatic**. Play the Cut from the beginning. Watch the box close
and listen for each line once. If a drawing has turned black, choose footage
for that shot before exporting. Choose **Export film** and the **1280 × 720 ·
review** preset. Open `worlds/supper/exports/` inside the practice folder.
Play the finished file through the final pause and compare it with `supper-72.mp4`.
