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

To inspect a returned take yourself, [start the offline return exercise](#review-a-simulated-return).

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
**Arke session** link it prints. Choose **Continue Locally** on first use.
Open **Supper · Practice**, then **The Letter**. With a keyboard, Tab to
the world card and press Enter. Archive is a separate button.
To reset, stop both commands with Ctrl+C, close those terminals and start again.
Every run makes a new folder and leaves earlier edits in place.

## Write and prepare

Open **1 · Supper → Score**. The screenplay has two lines.

> **Mira**   Niko, did my letter arrive this morning?
>
> **Niko**   It came just before supper.

Choose **Storyboard**. Four drawings show the wide shot, Niko listening,
the latch and his answer.
The wide shot and insert share the **Letter box → Open** reference. Check
the red lid and brass latch in both. Open **Library → Audio** to find the
two selected readings. They already play on Dialogue. Keep the latch
on its own track.

## Direct the pause

In **Storyboard**, open shot 2, **The listener**. On the **Shot** tab,
find **Performance** above **Notes**. The shot already carries this note.

> Keep your hand on the lid. Listen to Mira, look down on ‘morning’ and
> wait before you close it.

Return to **Scene 1 · Supper** and choose **Open in Cut**. If you came
through **Cut** on desktop, open **The cut → 1 · Supper** above the picture.
Switch on **Animatic** and press Play.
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

To try the earlier reaction on desktop, open **Take Score timing** and
choose **Move a picture cut**. Under **Start of shot**, choose **Shot 2 ·
The listener**. Change **Scene frame** from 72 to 66. Check that Studio
shows **6 frames earlier** and says the sound stays in place.

![Move a picture cut shows Shot 2, The listener, moving from frame 72 to 66 while the sound stays in place.](images/supper-move-cut.png)

Choose **Move cut** and play the scene again. Mira should still finish at
frame 108. Use **Undo** to return to 72 before comparing your export with
the first movie.

For another plan, use **Stage** to try matched views over each shoulder.
Keep both cameras on the same side of the line between the diners. If a
camera-side warning appears, check that Mira looks right and Niko looks
left before changing the angle. Staging is optional.

## Save a comparison

After playback ends, open **Take Score timing** in the scene’s Cut.
On a phone, clear any clip selection and open **Details** first.
If you skipped the word check and local recognition is available, choose
**Check words locally** for each line. You can also skip approval and go
straight to the sample clips.

After watching the scene and checking the words, choose **Approve animatic**.
The first suggested take covers shots 1 and 2. Check shots 3 and 4 as well.
With a keyboard, Tab to each unchecked box and press Space. All four
pictures should still say **Drawing · Provisional**.

![All four shots are checked in order, from Supper through The listener and The latch to The answer.](images/supper-shots.png)

Leave the size at **720p** and choose **Build Take Score**. This step works offline.
Check that the request keeps 228 frames and trims 12.
Find both voices and the open box for shots 1 and 3. The practice cast
uses separate silhouette views. Open **Generation prompt**. Mira is in
frame for shot 1 and speaks off screen over shot 2. Niko is in frame
when he answers in shot 4. Stop before live pricing or generation.

## Try footage locally

1. Select **Supper** on the Picture lane. In **Inspector → Takes**, choose
   **Use** beside the sample clip. On a narrow screen choose
   **Trim → Choose take → Use**.
   The first picture moves. The voices stay on Dialogue. If you approved
   the drawing, this sample upload needs another review. A verified return
   that matches the approved Take Score keeps the approval.
2. Reopen the Cut. One of the four shots now has footage. Select **1 · Supper**,
   switch **Animatic** back on and open **Take Score timing**. If you saved
   the animatic, choose **Compare a previous approval… → Version 1** and
   **Play approval**. Compare the opening drawing with the moving shot.
   **Undo** returns to the drawing. Use the sample again, then choose
   the sample on each remaining shot.
3. To try a separate import, choose **Import to Library** and pick
   `wide.mp4` from the practice folder. Leave this extra copy in the Library.
   All four shots already have silent sample footage to choose from.

## Compare with an approved drawing

For a second exercise, close Studio. With the local English Whisper model
installed, run `node --import tsx scripts/film-supper/rehearse.mts --masters`.
Open the **new** practice folder as above. Both readings are selected and
checked against the script. The wide shot now holds through Mira’s question.
Compare `supper-114.mp4` and `supper-108.mp4` to hear the same pause with
two different reaction cuts.

1. In **Animatic**, watch the drawings and listen for both lines and the
   click. Open **Take Score timing** and choose **Approve animatic** if
   the scene works. Approval stays local.
2. Choose **Use** on the wide shot as above. Reopen the scene in the Cut.
   On a narrow screen, open **Details**. Open **Take Score timing** and
   choose **Version 1** under **Compare a previous approval…**. With
   the keyboard, use Down Arrow in the list, then Tab to the controls.
3. Pause one second into the wide shot and choose **Match Cut frame**.
   Look for **Approved frame 24**. Compare the moving picture with the
   saved drawing. Choose **Play approval** to
   hear the original mix. Check that each line plays once.
4. Pause and **Undo**. The drawing returns. Reopen the Cut and check that
   both readings and the approval are still there.

## Review a simulated return

With the same local English Whisper model, run this from the checkout.

```powershell
node --import tsx scripts/film-supper/rehearse.mts --review-return
```

Wait for both **Verified** messages and **Simulated return ready**. Use the
[practice folder instructions](#start-offline-on-windows) with the new path.
Open **Supper · Offline return → The Letter → Supper → Film workflow → Takes**.

1. Choose the **Topview return** for shot 1. Its picture comes from the local
   wide shot. The order and charge are simulated. No key or upload is needed.
2. Compare the returned clip with the approved drawing. Expect 72 frames and
   no sound in the clip. Choose **Play with approved sound** to check Mira’s
   timing. The two original voices stay on Dialogue.
3. Accept the returned take in this practice world. Go back to **Animatic**
   and check that approval still holds. Play the Cut. Mira’s question should
   continue over Niko without repeating.

To keep the whole question in the wide shot, add `--masters` to the same
command. The returned clip then lasts 114 frames. Run the exercise again for
a fresh copy with the drawings still selected.

## Generate only on a project you intend to send

For the practice film, [go straight to Finish](#finish). The silent sample
clips were made locally.

1. On a film with selected performances, watch the scene under **Animatic →
   Take Score timing**. Approve the animatic when ready. Choose a group and
   **Draft · 480p** to inspect a local estimate. Check the ordered pictures,
   voice guides, exact words and sound plan. If a prop is wrong, stop here.
2. **Check live price and balance** sends settings to Topview. Your files
   stay local. Compare the credit budget with the API balance. Only choose
   **Approve and generate** if you intend to send those references and pay
   for that request.
3. In **Take diagnostics**, listen for repeated words. Check the faces,
   cuts and pause. Leave a faulty candidate out of the Cut. Review any
   corrections and the new price before a retake.

A draft tries the acting. **Make final** generates another performance at
a larger size. **Upscale** enlarges an existing eligible take.
[Compare the choices and review costs](film-takes.md).

## Finish

Turn off **Animatic**. Play the Cut from the beginning. Watch the box close
and listen for each line once. If a drawing has turned black, choose footage
for that shot before exporting. Choose **Export film** and the **1280 × 720 ·
review** preset. Open `worlds/supper/exports/` inside the practice folder.
Play the finished file through the final pause and compare it with
`supper-72.mp4` or, for the later reaction, `supper-114.mp4`.
