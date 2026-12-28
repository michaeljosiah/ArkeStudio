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
to the command to see what it heard in each exported line. Listen to the film
if the transcript differs. A recognizer can mishear a name or miss a reply.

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

Open the **Supper** scene. The screenplay has two lines.

> **Mira**   Niko, did my letter arrive this morning?
>
> **Niko**   It came just before supper.

Four drawings show the wide shot, Niko listening, the latch and his answer.
The wide shot and insert share the **Letter box → Open** reference. Check
the red lid and brass latch in both. The two WAV files are local readings
on the Cut. They let you practise the edit. Approving an animatic for a
generated take also requires selected master performances.

## Direct the pause

Open **Cut**. On desktop, open **The cut → 1 · Supper** above the picture.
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

Try this performance note in **Direction**. “Keep your hand on the lid.
Listen to Mira, look down on ‘morning’ and wait before you close it.”
For another plan, use **Stage** to try matched views over each shoulder.
Keep both cameras on the same side of the line between the diners. If a
camera-side warning appears, check that Mira looks right and Niko looks
left before changing the angle. Staging is optional.

## Try footage locally

1. Select **Supper** on the Picture lane. In **Inspector → Takes**, choose
   **Use** beside the sample clip. On a narrow screen open **Choose take**.
   The first picture moves. The voices stay on their own lanes.
2. Reopen the Cut and check the wide shot. **Undo** returns to the drawing.
   Use the sample again, then choose the sample on each remaining shot.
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
review** preset. Play the finished file through the final pause and compare
it with `supper-72.mp4`.
