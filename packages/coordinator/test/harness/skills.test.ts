import assert from "node:assert/strict";
import { it } from "node:test";
import { writeFile, copyFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { join, sep } from "node:path";
import { CRAFT_SKILLS, craftSkill, sessionSkillForAgent, skillFor, agentPromptFor } from "@arke-studio/contracts";
import { loadCraftSkill, loadSkillBodies } from "../../src/harness/skills.js";
import { writeSessionFiles } from "../../src/harness/session-files.js";
import { TARGET_READ_TOOL_NAMES } from "../../src/world-chat/target-tool-catalog.js";
import { tempDir } from "../tmp.js";

it("grounds a short two-person action in one costume reference per person and a continuous camera", async () => {
  const skill = (await loadCraftSkill("local-h3-video"))!;
  const action = skill.body.split("## 7 · Two people, one short action")[1]!;
  assert.match(action, /one picture per person, cropped to the\s+costume/);
  assert.match(action, /Reference lane[\s\S]+each person's name[\s\S]+@Image 1/);
  assert.match(action, /Leave start and end frames empty/);
  assert.match(action, /one visible action, and a beat either side[\s\S]+continuous shot/);
});

it("captures shipped guidance at preparation with the same narrowed identity and fixed confinement", async () => {
  const input = {skillFamily:"seedance",skillModelId:"seedance-2.5"};
  let captured = {};
  await writeSessionFiles({prepareSession: prepared => {captured = prepared;}}, await tempDir("arke-skills-"), input);
  const skill = sessionSkillForAgent("scene-writer", captured)!;
  assert.equal(skill.id,"seedance-2.5-scene-drafting");
  assert.match(skill.body,/thirty seconds/);
  const prompt = agentPromptFor({brief:"A user brief",needsProposal:true,skill,postscript:"Fixed result shape"});
  assert.ok(prompt.indexOf("Edit only files") < prompt.indexOf("<AUTHORING_SKILL"));
  assert.match(prompt,/<AUTHORING_SKILL id="seedance-2.5-scene-drafting" version="2">/);
  assert.match(prompt,/<\/AUTHORING_SKILL>\s+Fixed result shape$/);
  assert.throws(() => sessionSkillForAgent("scene-writer", input),/was not loaded/);
});

it("fails missing or empty registered files, reloads only for the next construction, and leaves unknown families alone", async () => {
  const dir=await tempDir("arke-skill-files-"), directory=pathToFileURL(dir+sep);
  const input={skillFamily:"seedance"};
  await assert.rejects(loadSkillBodies(input,directory),/seedance-scene-drafting@v4/);
  await writeFile(join(dir,"seedance-scene-drafting.md")," \n");
  await assert.rejects(loadSkillBodies(input,directory),/file is empty/);
  await copyFile(new URL("../../src/harness/skills/seedance-storyboard.md",import.meta.url),join(dir,"seedance-storyboard.md"));
  await writeFile(join(dir,"seedance-scene-drafting.md"),"First text");
  const first=await loadSkillBodies(input,directory);
  await writeFile(join(dir,"seedance-scene-drafting.md"),"Next text");
  assert.equal(first["seedance-scene-drafting"],"First text");
  assert.equal((await loadSkillBodies(input,directory))["seedance-scene-drafting"],"Next text");
  assert.deepEqual(await loadSkillBodies({skillFamily:"unknown"},directory),{});
});


it("injects review rubrics into read-only agent prompts without enabling native delegation", async () => {
  const bodies = await loadSkillBodies({ skillFamily: "chapter-review" });
  for (const agent of ["chapter-script-reviewer", "chapter-visual-reviewer", "chapter-prose-reviewer"]) {
    const skill = sessionSkillForAgent(agent, { skillFamily: "chapter-review", skillBodies: bodies })!;
    const prompt = agentPromptFor({ brief: "Review", needsProposal: false, readOnly: true, skill });
    assert.match(prompt, /<AUTHORING_SKILL/);
    assert.ok(prompt.includes(skill.body));
    assert.match(prompt, /cannot do/);
  }
});

it("ships every craft skill the brief names, and reads none it does not (design turn 286)", async () => {
  for (const skill of CRAFT_SKILLS) {
    const read = await loadCraftSkill(skill.id);
    assert.ok(read, skill.id);
    assert.equal(read.skill.version, skill.version);
    assert.match(read.body, new RegExp(`^# ${skill.title}`), "the file is the skill it is registered as");
  }
  assert.equal(await loadCraftSkill("../seedance-storyboard"), null, "an id is looked up, never used as a path");
  const dir = await tempDir("arke-craft-skills-");
  // The skill's own version, by its id: read off the list's first entry, it matched "@v1" inside "@v16" once another skill came first.
  await assert.rejects(loadCraftSkill("continuity-across-cuts", pathToFileURL(dir + sep)), new RegExp(`continuity-across-cuts@v${craftSkill("continuity-across-cuts")!.version}\\b`), "a registered skill that is missing is a fault, not an absence");
});

it("the continuity skill holds the cut to the standard the test on the film showed it needed", async () => {
  const body = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(body, /Two still frames cannot show movement/);
  assert.match(body, /never explain it away as movement/i);
  for (const fix of [/Move the cut/, /Cut inside a movement/, /Redraw the opening/, /Change the camera/, /Make it deliberate/]) assert.match(body, fix);
  assert.match(body, /Overlap the action/);
  assert.match(body, /cut_contact_sheet/);
  assert.match(body, /sample_video/);
  // A turn sees about 24 images. Two frames a cut spent them by the twelfth cut; a page of cuts holds twelve for one image.
  assert.match(body, /ask it for them \(`seams` true\)/);
  assert.match(body, /twelve cuts to a page/);
  assert.match(body, /a page of cuts\s+is one of them/);
  // The checks on the cut read what is drawn, so they come first and the pictures still get looked at.
  assert.match(body, /Read the cut's own checks first/);
  assert.match(body, /They read the cut, not the pictures, so look as well/);
});

it("the continuity skill looks before it writes, and does not take an unmeasured shot for a still (tested on 0.5.127)", async () => {
  // Planning shot 11 it asked which wrist the bangles were on, which shot 10's take shows; reviewing
  // ten shots it called three slow, dark shots stills because the export review gave them no figures.
  const body = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(body, /Before you write the next shot, look at the end of the shot before it as the Cut plays it/);
  assert.match(body, /Never ask the person what a take already shows/);
  assert.match(body, /A contact sheet shows no cut/);
  assert.match(body, /A measurement that finds no motion is not a still/);
  assert.match(body, /Never repeat an earlier finding without looking/);
});

it("the film's notes reach the skills: the local route's habits, and the sound and pace of the cut (2026-11-22)", async () => {
  // The local route spoke a sentence of feeling from its prompt, talked on after a line and drew a
  // watch on both wrists; the owner found the club's music pumping, a mouth moving with no line and a
  // two-second insert dragging.
  const route = (await loadCraftSkill("local-h3-video"))!.body;
  assert.match(route, /Quote only the line that is spoken/);
  assert.match(route, /it may invent more words/);
  assert.match(route, /transcribe_audio/);
  assert.match(route, /Keep the other hand out of the shot/);
  assert.doesNotMatch(route, /his right wrist\s+bare/);
  assert.match(route, /24 frames a second/);
  const sound = (await loadCraftSkill("sound-and-pace"))!.body;
  assert.match(sound, /Turn ducking off for it/);
  assert.match(sound, /No mouth moves without a line/);
  assert.match(sound, /An insert lasts about a second/);
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /an insert about a second/);
  assert.match(continuity, /Say how the seats face/);
});

it("shot 7's lessons reach the continuity skill: the Cut's end of a clip, and a hand named by what it wears", async () => {
  // Arke matched shot 7 to the end of a take the Cut plays for one second, and two frames put the
  // card in the wrong hand until the card was tied to the hand that wears the watch.
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /look where the Cut ends that clip, not where its take ends/);
  assert.match(continuity, /Name a hand by what it wears/);
});

it("the continuity skill covers a scene from more than one angle, rides a parked car, and dresses from the scene (issue 3513)", async () => {
  // A remade scene in a parked car cut seven times between one windscreen two-shot, a handheld camera drifted
  // until the car read as driving, and a costume picture in another top dressed her in it.
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /Never cut between two shots of the same people from one angle/);
  assert.match(continuity, /Cover the scene, then cut it/);
  assert.match(continuity, /In a car, a crew has these set-ups/);
  assert.match(continuity, /In a parked car the camera rides with the car/);
  assert.match(continuity, /Every picture of a person wears the scene's clothes/);
  assert.match(continuity, /Name each cut's two set-ups/);
  // Craft for any production: nothing of the story it was learned on.
  for (const added of [continuity.slice(continuity.indexOf("**Never cut between two shots"), continuity.indexOf("- **Keep where they look")),
    continuity.slice(continuity.indexOf("**In a parked car the camera"), continuity.indexOf("- **Write down where everyone is"))]) {
    assert.ok(added.length > 200, added);
    assert.doesNotMatch(added, /\bAde\b|\bIfe\b|\bTunde\b|\bJuju\b|\bcreek\b|\bthe film\b|\bthe owner\b/i);
  }
  assert.ok(craftSkill("continuity-across-cuts")!.version >= 23);
});

it("the local route's skill knows a face the start frame hides comes out a stranger (shot 5, 2026-11-23)", async () => {
  const route = (await loadCraftSkill("local-h3-video"))!.body;
  assert.match(route, /So does a face the start frame hides/);
  assert.match(route, /When a face turns or rises into view, make the shot on the reference route/);
});

it("the continuity skill names in the first frame only who is in it (She sits, 2026-11-23)", async () => {
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /Name in the first frame only who is in it/);
  assert.match(continuity, /Place the camera without naming the person/);
  assert.match(continuity, /leave them out of the first frame's words\s+entirely, their clothes\s+too/);
});

it("the owner's notes of 2026-11-24 reach the skills: a quoted line, a pause in the voice line, a near hand", async () => {
  // Shot 4 gave Tunde words of its own until its line was quoted whole; the goat's face got its second from a pause cut
  // into the voice line; a wide put Ade's glass in his far hand twice until the hand was named by where it is.
  const route = (await loadCraftSkill("local-h3-video"))!.body;
  assert.match(route, /Quote the line whole in a shot that speaks/);
  assert.match(route, /It keeps the voice line's timing, its silences too/);
  assert.match(route, /cutting that silence into the voice line before the clip is made/);
  assert.match(route, /Its sound may carry music/);
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /his near\s+hand, the one nearest the camera, which wears the watch, holds the glass/);
  const sound = (await loadCraftSkill("sound-and-pace"))!.body;
  assert.match(sound, /If a take starts talking before its line, start the line there/);
  assert.match(sound, /Start the close shot's\s+picture that much later into its take/);
});

it("the owner's notes of 2026-11-25 reach the skills: a moving camera, split cuts, one room, a line on the take's voice", async () => {
  // Fifty clips made "locked off" never breathed; no line crossed a cut; every take brought its own room tone; five
  // re-read lines sat 60 to 120 ms off the lips, and a frame lost at each cut slid the voices 0.7 s off by a part's end.
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /Leave room to split the cut/);
  assert.match(continuity, /Move the camera as the production does/);
  assert.match(continuity, /Never write "locked off" or "does not move" to do it/);
  assert.match(continuity, /Say whether each camera does what its shot asked/);
  const sound = (await loadCraftSkill("sound-and-pace"))!.body;
  assert.match(sound, /Run the last words over the listener/);
  assert.match(sound, /Start an interruption under the shot before/);
  assert.match(sound, /trim the picture, never the line/);
  assert.match(sound, /One room under every take/);
  assert.match(sound, /Gate the rest of it away/);
  assert.match(sound, /place the\s+recording by the take's voice/);
  assert.match(sound, /Check the sync at the end of a cut as well as at its start/);
});

it("the sound skill watches and listens to a cut before it is shown (shots 9 to 20, 2026-11-26)", async () => {
  // A cut went to the owner with shots 19 and 20 silent while their lines played over shot 9, built from a list older
  // than the one last shown, so the room tone, gating and effects asked for the day before were gone.
  const sound = (await loadCraftSkill("sound-and-pace"))!.body;
  assert.match(sound, /Watch and listen before you show it/);
  // The listening is one call now: the film read against its lines, and what it names is listened to before it is called a fault.
  assert.match(sound, /Call `review_export` on the finished cut/);
  assert.match(sound, /name the scene it was cut from in `script`/);
  assert.match(sound, /listen to whatever a finding names/);
  assert.match(sound, /`review_export` names a shot whose room drops/);
  assert.match(sound, /Each line plays in the shot of the person who\s+says it/);
  // The split cuts section 4 asks for are not faults: a line may run over the listener on purpose.
  assert.match(sound, /where you split that cut on purpose/);
  assert.match(sound, /A listener's still face under the end of a split line is not/);
  assert.match(sound, /The quiet between lines should stay within about 3 dB/);
  assert.match(sound, /Make each version from the last one that was shown and accepted/);
});

it("a room tone never repeats, and a performance is tied to its words (the owner, 2026-11-26)", async () => {
  // A short crowd clip looped under a scene brought the same laugh back; a performance written as movements on its
  // words read as human, where a mood word gave a still face.
  const sound = (await loadCraftSkill("sound-and-pace"))!.body;
  assert.match(sound, /Never let a room tone repeat/);
  assert.match(sound, /each piece used once in the scene/);
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /Tie each movement to its words/);
  assert.match(continuity, /A mood word alone \("sarcastic", "solemn"\) gives a still face and a shut mouth/);
});

it("the sound skill names what the Cut does for a room: a held track, an even-power join, a gate, one loudness, a laid room (2026-11-26)", async () => {
  // The skill said what a mixer does and the Cut could do none of it, so a scene's sound was mixed by a script outside
  // the Studio. Each of them is a command now, named where the craft asks for it.
  const sound = (await loadCraftSkill("sound-and-pace"))!.body;
  assert.match(sound, /`set-track` with `ducks` false/);
  assert.match(sound, /`sound-fade` with\s+`power` true/);
  assert.match(sound, /detach the take's audio, then `sound-gate` on that sound clip/);
  assert.match(sound, /`match-loudness` on each voice clip, about -20 LUFS/);
  assert.match(sound, /lay the room from them with `lay-room`/);
  assert.match(sound, /with less, pieces come round again/);
});

it("the skills say whose scene it is, and how long a reply waits (a cut watched as a director would, 2026-11-26)", async () => {
  // A cut passed every check of words, lips and levels and still did not tell its scene: no shot of the room, the
  // talker on screen for more than half of it, replies a second or more late, and a turn with no face on it.
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /## 8 · Whose scene it is/);
  assert.match(continuity, /Open on the place/);
  assert.match(continuity, /Count whose face holds the picture/);
  assert.match(continuity, /After a look, the one who looked/);
  assert.match(continuity, /Play the turn on the face of the one who turns/);
  assert.match(continuity, /Make what a shot is for large enough to read/);
  assert.match(continuity, /Look through the takes' unused seconds before asking for a shot/);
  const sound = (await loadCraftSkill("sound-and-pace"))!.body;
  assert.match(sound, /Measure how long each reply waits/);
  assert.match(sound, /Never slide a voice against\s+its own picture to close a gap/);
  assert.match(sound, /Let it come up a little where the picture is the room/);
  assert.match(sound, /A sound the page names is not owed to the screen/);
});

it("a cut is not shown until its joins have filed verdicts, each person is read across the scene and the whole cut is scanned (issue 3451)", async () => {
  // A chapter of seventeen clips made apart was shown with one place seen four ways, one person's hair three colours,
  // and people or props jumping at nine of its sixteen joins. Every clip looked right alone, and "look at every cut"
  // had been in the skill all along: nothing kept what was seen, and nothing set one person's shots side by side.
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /Before a cut is shown to anyone, three looks/);
  assert.match(continuity, /Every join gets a verdict, and the verdict is filed/);
  assert.match(continuity, /`cut_contact_sheet` for that export's joins \(`seams` and `joins` true\)/);
  assert.match(continuity, /`production-join-verdicts`: `holds`, `does-not-hold` with what changed/);
  assert.match(continuity, /trim or swap either side and it no\s+longer counts/);
  assert.match(continuity, /One person across the whole scene/);
  assert.match(continuity, /`people_sheet` puts a frame from every shot that names a character/);
  assert.match(continuity, /hold it to one material, one\s+colour, one size and one position/);
  assert.match(continuity, /A frame scan of the whole cut, read in order/);
  assert.match(continuity, /A cut whose Joins check is at fix is not ready to show/);
  // Clips made apart leave air between a line and its answer; the export's review counts the long waits.
  const sound = (await loadCraftSkill("sound-and-pace"))!.body;
  assert.match(sound, /its Turns finding\s+says how many replies start more than 1\.2 s after the line before them ended/);
});

it("every shot writes down where everyone is as it opens and ends, and a jump is marked (issue 3453)", async () => {
  // A plan left a person at the hob at the end of one clip and opened the next on her across the room; nothing
  // compared the two before either was made, and the check that now does reads what these say.
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /says it jumps on purpose \(its whereabouts' `jump`\)/);
  assert.match(continuity, /Write down where everyone is at every cut/);
  assert.match(continuity, /where each person and prop is as it opens \(`opens`\) and as it ends \(`ends`\)/);
  assert.match(continuity, /Write a\s+shot's opening in the words the shot before it ends in/);
  assert.match(continuity, /The notes are checked, never drawn/);
  assert.match(continuity, /Mend the shot\s+before's `ends` to what the take shows/);
});

it("each person is held to their place in every take, and the camera stands where it can (issue 3496)", async () => {
  // A take carried in on a driver behind the wheel sat him in front of the dashboard facing backwards, its
  // camera written into his own seat; every line and face was right, and nothing looked at where he was.
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /Check every person against the set's fixed things, in each take/);
  assert.match(continuity, /Place the camera where a camera can stand\.\*\* Never in a seat or a spot someone holds/);
  assert.match(continuity, /An over-the-shoulder is over the shoulder nearer the other person/);
  assert.match(continuity, /File it as the take's places \(`production-take-looks`\)/);
  const acting = (await loadCraftSkill("directing-performance"))!.body;
  assert.match(acting, /Each person is where the shot puts them/);
  assert.match(acting, /answer places `not-as-placed`, with who and where they are instead/);
  assert.match(acting, /Never write the camera into a seat or a spot a person holds/);
  assert.match(acting, /An over-the-shoulder is over the shoulder nearer the other person/);
});

it("the first take of a chain decides every face after it, so its faces are checked and each main photo rides (issue 3498)", async () => {
  // Three takes chained from one another's last frames each carried the first take's face, drawn from a
  // costume picture alone: close to the woman's, and not hers.
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /The first take of a chain decides every face after it\.\*\*/);
  assert.match(continuity, /Before you carry a take, hold each face in it to the\s+person's main photo/);
  assert.match(continuity, /Send each person's main photo with every take of the chain, the first\s+included: a costume picture alone gives a face near theirs, not theirs/);
  assert.match(continuity, /Hold each face to the person's main photo, in each take\.\*\*/);
  assert.match(continuity, /File it as the take's likeness/);
  const acting = (await loadCraftSkill("directing-performance"))!.body;
  assert.match(acting, /Send each person's main photo on every take,\*\* beside any costume picture/);
  assert.match(acting, /answer likeness `does-not-match`, with whose\s+face and what differs/);
  assert.match(acting, /The first take of a chain decides every face after it, so check it before anything\s+opens on its last frame/);
  const wan = (await loadSkillBodies({ skillFamily: "wan", skillModelId: "wan3_0" }))["wan-scene-drafting"]!;
  assert.match(wan, /Its faces pass too: the first clip of a run decides every face after it/);
  assert.match(wan, /Send each\s+person's main photo with every clip of the run, the first included/);
  // Craft for any production: nothing of the story it was learned on.
  for (const added of [continuity.slice(continuity.indexOf("**The first take of a chain"), continuity.indexOf("**A carried frame with a road")),
    wan.slice(wan.indexOf("Its faces pass too"), wan.indexOf("The street outside passes too")),
    acting.slice(acting.indexOf("**Each face is the person's own.**"), acting.indexOf("**A light that changes"))]) {
    assert.ok(added.length > 200, added);
    assert.doesNotMatch(added, /\bAde\b|\bIfe\b|\bTunde\b|\bJuju\b|\bcar\b|\bthe film\b|\bthe owner\b/i);
  }
  assert.equal(craftSkill("directing-performance")!.version, 6);
});

it("a carried frame with a road in a window can drive a parked car away, so every take is checked for a world that moves (issue 3500)", async () => {
  // A dozen takes in a parked car: about half of those carried from the take before came back with the kerb,
  // the lamp posts and the houses sliding past the side windows, while the two inside talked as if parked.
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /\*\*A carried frame with a road in a window can drive a parked car away\.\*\*/);
  assert.match(continuity, /For a parked\s+vehicle, prefer a fresh shot made from the references to a carried frame, and frame it tighter, so the\s+side windows leave the frame/);
  assert.match(continuity, /\*\*Check every take for a world that moves\.\*\* `take_strip` ends on a band/);
  assert.match(continuity, /file the take's\s+set as `moves`, with what moved and when/);
  const wan = (await loadSkillBodies({ skillFamily: "wan", skillModelId: "wan3_0" }))["wan-scene-drafting"]!;
  assert.match(wan, /A carried frame with a road in a window often makes a parked car\s+drive/);
  assert.match(wan, /prefer a fresh clip from the pictures to a carried\s+frame, and frame it tighter/);
  assert.match(wan, /Check every take for a world\s+that moves/);
  // Craft for any production: nothing of the story it was learned on.
  for (const added of [continuity.slice(continuity.indexOf("**A carried frame with a road"), continuity.indexOf("**Say how the seats face.**")),
    continuity.slice(continuity.indexOf("**Check every take for a world"), continuity.indexOf("**A contact sheet shows no cut.**")),
    wan.slice(wan.indexOf("The street outside passes too"), wan.indexOf("A clip carried from the one before"))]) {
    assert.ok(added.length > 200, added);
    assert.doesNotMatch(added, /\bAde\b|\bIfe\b|\bTunde\b|\bJuju\b|\bcreek\b|\bthe film\b|\bthe owner\b/i);
  }
  assert.ok(craftSkill("continuity-across-cuts")!.version >= 22);
});

it("gives the MartLLM Happy Wan writer the picture and voice limits", async () => {
  const wan = (await loadSkillBodies({ skillFamily: "wan", skillModelId: "happy-wan-martllm" }))["wan-scene-drafting"]!;
  assert.match(wan, /Happy Wan on MartLLM or Higgsfield\s+takes up to fifty pictures and ten voice samples/);
  assert.match(wan, /MartLLM include at least one picture/);
  assert.equal(skillFor("scene-drafting", "wan")!.version, 8);
});

it("the craft skills hold general craft only, nothing of any one story (the owner, 2026-11-26)", async () => {
  // A skill is read for every production. The owner found one production's characters, lines and shots in them:
  // "The Arke skill should not have anything specific to" the story it was learned on.
  for (const id of ["continuity-across-cuts", "local-h3-video", "sound-and-pace", "board-seams", "takes-and-revisions", "reference-plates", "directing-performance", "screen-dialogue"]) {
    const body = (await loadCraftSkill(id))!.body;
    assert.doesNotMatch(body, /\bon the film\b|\bthe film's\b/i, id);
    assert.doesNotMatch(body, /\bthe owner\b/i, id);
    assert.doesNotMatch(body, /\bshots? \d+ (to|and) \d+\b/i, id);
  }
});

it("a take is judged before the next, and the same words are made again before they change (2026-11-28)", async () => {
  // A cheat sheet on directing AI actors, passed on by the owner, agreed with what the film's takes showed:
  // a fault the words caused came back every time, a stray passer-by came once, and long lists of changes
  // moved what had been working.
  const takes = (await loadCraftSkill("takes-and-revisions"))!.body;
  assert.match(takes, /Watch and listen to each take before you ask for another/);
  assert.match(takes, /A fault the words caused comes back every time/);
  assert.match(takes, /make the same prompt again before you change\s+it/);
  assert.match(takes, /Lock what is right/);
  assert.match(takes, /Fix one or two things a round/);
  assert.match(takes, /Carry a good movement to where it belongs/);
  assert.match(takes, /compare the new prompt with the last one that worked/);
  assert.match(takes, /Plan on about five takes for each usable clip/);
  assert.match(takes, /Past seven, stop asking for takes/);
});

it("reference pictures carry the lens, the light and the face, and a look line rides every shot (2026-11-28)", async () => {
  // A lens-and-light workflow, passed on by the owner: a video model copies its references more than its words.
  // The film had already seen a person picture's pose, expression and hair come back over the words.
  const plates = (await loadCraftSkill("reference-plates"))!.body;
  assert.match(plates, /copies what it sees in a reference more than what it reads/);
  assert.match(plates, /Send a person as they should play/);
  assert.match(plates, /For an anamorphic look, draw what that lens does/);
  assert.match(plates, /Video models pull every shot towards the same even exposure/);
  assert.match(plates, /Get each person's sheet in one or two generations/);
  assert.match(plates, /Put the same block, word for word, into every shot of the scene/);
  for (const family of [{ skillFamily: "seedance" }, { skillFamily: "seedance", skillModelId: "seedance-2.5" }]) {
    const bodies = await loadSkillBodies(family);
    const drafting = Object.entries(bodies).find(([id]) => id.endsWith("scene-drafting"))!;
    assert.match(drafting[1], /The pictures lead/, drafting[0]);
  }
});

it("a take that fails at one point is fixed in the edit first, and a laid line's words must be on the lips (2026-11-26)", async () => {
  // A take that worked until its speaker broke into a laugh would have been made again; the owner asked why the editor
  // could not cut it out. The laid line's last words had played over that laugh.
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /Fix it in the edit first/);
  assert.match(continuity, /Cut away over it/);
  assert.match(continuity, /Make a new take only when no cut can hide the failure/);
  const sound = (await loadCraftSkill("sound-and-pace"))!.body;
  assert.match(sound, /Check that the take says every word you lay over it/);
  assert.match(sound, /Fix what you find in the edit first/);
  const route = (await loadCraftSkill("local-h3-video"))!.body;
  assert.match(route, /Cut it out in the edit first/);
});

it("the continuity skill fills the room the place describes, and says who is at a table (the club, 2026-11-23)", async () => {
  // "Nobody else is in the picture", written to keep strangers out of the booth, emptied a busy club in
  // every shot that saw the room.
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /A place's views are drawn empty/);
  assert.match(continuity, /Write the place's crowd into\s+every shot that sees the room/);
  assert.match(continuity, /never "nobody else is in the picture"/);
  assert.match(continuity, /A full room in one shot is full in the next/);
});

it("the continuity skill keeps a spoken line on the speaker's face (board 15-17, 2026-11-25)", async () => {
  // "His eyes go past Ade's shoulder towards the room" mid-line panned the take to the dance floor, and a grin
  // written after the line held through its last words: the owner heard Tunde and saw no lips.
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /Keep a spoken line on the speaker's face/);
  assert.match(continuity, /A look away is the eyes only, and it goes in a pause/);
  assert.match(continuity, /A grin, a sip or a straight face\s+goes before the first word or after the last/);
});

it("the continuity skill keeps where a watcher looks, and shows what they see through their eyes (board 18-20, 2026-11-26)", async () => {
  // Ade turned his head to his left in his close shots, while every view of her table looked over his shoulder
  // from behind him: the owner saw him look two ways, with a shoulder that did not sit where his seat was.
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /Keep where they look for someone/);
  assert.match(continuity, /the watcher turns the same way and as far every time/);
  assert.match(continuity, /Show what they see through their eyes/);
});

it("the local route's skill says it speaks a line anew and can garble it (shot 8, 2026-11-23)", async () => {
  const route = (await loadCraftSkill("local-h3-video"))!.body;
  assert.match(route, /It says the line again, in its own way/);
  assert.match(route, /play the shot's own\s+voice line under the picture/);
});

it("the local route's skill knows the first-frame sibling: an exact opening, and 2,000 characters (shot 5, 2026-11-23)", async () => {
  // Shot 5 matched shot 4's last pose from a new angle only because the first-frame route opens on the drawn
  // frame; Arke's wording for it ran to 2,007 characters, which that route refuses to send.
  const route = (await loadCraftSkill("local-h3-video"))!.body;
  assert.match(route, /It opens on the shot's start frame, exactly/);
  assert.match(route, /It takes 2,000 characters at most/);
  assert.match(route, /start the\s+clip in the Cut just before it/);
});

it("the local route's skill knows who comes out a stranger, and where a crossing walks (shots 10 and 11, 2026-11-23)", async () => {
  // Shot 10's first-frame take gave Ife another dress and build; the reference take kept her look and the
  // glass at the cut but walked her through the foreground; a closer shot of its own kept her behind him.
  const route = (await loadCraftSkill("local-h3-video"))!.body;
  assert.match(route, /Someone who is not in the start frame comes out a stranger on the first-frame route/);
  assert.match(route, /Make such a shot on the reference route/);
  assert.match(route, /may walk through the foreground/);
  assert.match(route, /split the shot/);
  assert.match(route, /or none\s+where a hand already moving in the frame carries straight on/);
});

it("Wan's drafting skill says how one clip follows another, in general words (issue 3450)", async () => {
  // A chapter's clips were each made from the same pictures and their own words, and at nine of
  // sixteen joins a person or a prop jumped. The owner's method: a run starts from the pictures
  // alone, and a clip that must match the one before takes its last frame, from another angle.
  const body = (await loadSkillBodies({ skillFamily: "wan", skillModelId: "wan3_0" }))["wan-scene-drafting"]!;
  assert.match(body, /\*\*From one clip to the next\.\*\*/);
  assert.match(body, /The first clip of a run, and any\s+clip at a new place or a new time, is made from the pictures alone: leave\s+`continuity\.openOnPrevious` off its first shot/);
  assert.match(body, /A clip that must match the one before sets\s+`continuity\.openOnPrevious` on its first shot/);
  assert.match(body, /Give that shot a different view of the place, or a different camera set-up, from the shot before/);
  assert.match(body, /The check before the shot holds it until it has one/);
  assert.match(body, /Have the clip before watched and accepted first\. Its last frame is cut from the take that was\s+accepted, and a fault in that take passes to every clip made after it/);
  // The hand test of 2026-12-06: the state and the angle held, and the clip opened on a wide of its own first.
  assert.match(body, /may still open on a shot of its own for about a second, then\s+dissolve to the framing it was asked for/);
  assert.match(body, /Trim its head in the cut to where that framing begins,\s+and time its first line a second and a half in/);
  // What it adds is craft for any production: nothing of the story it was learned on.
  const added = body.slice(body.indexOf("**From one clip to the next.**"), body.indexOf("**Lines.**"));
  assert.doesNotMatch(added, /\bAde\b|\bIfe\b|\bTunde\b|\bkitchen\b|\bhob\b|\bthe film\b|\bthe owner\b/i);
});

it("the sound skill paces a conversation: waits that differ, room for shared words, speech at an easy speed (the owner, 2026-12-11)", async () => {
  // Replies laid on the last word of the line before were "a bit too fast", and a scene whose lines share words
  // sounded as if they had played twice. The same takes with a wait for each reply were "perfect".
  const { skill, body } = (await loadCraftSkill("sound-and-pace"))!;
  assert.ok(skill.version >= 11);
  assert.match(body, /Bring every reply in that\s+close and the scene plays as rushed/);
  assert.match(body, /Give the waits different lengths/);
  assert.match(body, /Leave room between lines that share words/);
  assert.match(body, /Hear the speed of the speech as well as the waits/);
  assert.match(body, /take it one side at a time/);
  // Craft for any production: nothing of the story it was learned on.
  const added = body.slice(body.indexOf("**Give the waits different lengths"), body.indexOf("- **Cut straight on the beats that land"));
  assert.ok(added.length > 400, added);
  assert.doesNotMatch(added, /\bAde\b|\bIfe\b|\bofada\b|\bsuya\b|\bcreek\b|\bthe owner\b/i);
});

it("the performance skill measures the laughs: the hearer's over the teller's, and few of them (the owner, 2026-12-11)", async () => {
  const acting = (await loadCraftSkill("directing-performance"))!.body;
  assert.match(acting, /## 11 · Measure the laughs/);
  assert.match(acting, /Whoever says the funny line laughs less than whoever hears it/);
  assert.match(acting, /Both laugh out loud together only there/);
  assert.match(acting, /Choose the conversation's one loud laugh before you write its shots/);
  // Craft for any production: nothing of the story it was learned on.
  assert.doesNotMatch(acting.slice(acting.indexOf("## 11 ·")), /\bAde\b|\bIfe\b|\bcreek\b|\bsuya\b|\bthe owner\b/i);
});

it("a book's dialogue becomes talk: its lines word for word, the reported talk and the turns added and marked (issue 3504)", async () => {
  // A chapter scripted from the book's quoted lines alone played "far too abrupt", as cuts from the book: the
  // narration that reports and answers half of every conversation never reached the screen.
  const skill = (await loadCraftSkill("screen-dialogue"))!;
  const body = skill.body;
  assert.match(body, /Every line the book quotes, word for word, in its order, with its speaker/);
  assert.match(body, /An added line carries no fact, plot turn, history, name, place or feeling the book\s+does not give/);
  assert.match(body, /Reported talk, made spoken/);
  assert.match(body, /The small turns/);
  assert.match(body, /A silence the book holds/);
  assert.match(body, /Give every added line an id that begins `blk_added-`/);
  assert.match(body, /quote each added line/);
  assert.match(body, /A line the author strikes is not added\s+back in other words/);
  // A script can be talk and still play as sound bites if every line sits alone in its shot.
  assert.match(body, /`board-seams`/);
  assert.match(body, /`sound-and-pace`/);
  // An added line's id is still a block id the scene accepts.
  assert.match("blk_added-1", /^blk_[a-z0-9-]+$/);
  // The brief that every video thread carries tells Arke when to read it.
  assert.match(CRAFT_SKILLS.find(one => one.id === "screen-dialogue")!.when, /script from a book or chapter/);
  // Craft for any production: nothing of the story it was learned on.
  assert.doesNotMatch(body, /\bAde\b|\bIfe\b|\bTunde\b|\bsuya\b|\bcreek\b|\bthe owner\b/i);
});

it("a scene with a script is re-adapted from its chapter against the measure, keeping what is made (issue 3509)", async () => {
  // A scripted chapter had dropped six book lines and the question that opened a drive, and never spoke the
  // talk its narration reported; each was found by eye or by a script outside the Studio, after the scenes were made.
  const skill = (await loadCraftSkill("screen-dialogue"))!;
  assert.equal(skill.skill.version, 2);
  const body = skill.body;
  assert.match(body, /## 7 · Re-adapting a scene that already has a script/);
  // The measure first, for the chapter Arke names, since a scene records none.
  assert.match(body, /Read the measure first\.\*\* Call `get_script_against_chapter` with the scene and the chapter it was\s+adapted from/);
  assert.match(body, /A scene does not record its chapter/);
  // Beats placed, every missing line restored where the measure says, word for word.
  assert.match(body, /List the chapter's beats, and place each in the script/);
  assert.match(body, /a stretch where something\s+changes between the people/);
  assert.match(body, /say plainly that the script is\s+missing it/);
  assert.match(body, /Restore every missing book line in its place, word for word\*\*, between the blocks `after` and\s+`before` name/);
  // The reported talk spoken and marked as added; a restored line is the book's, not a join.
  assert.match(body, /Speak the reported talk\*\*[\s\S]+mark each of those\s+lines as added \(`blk_added-`\)/);
  assert.match(body, /its new id does not begin `blk_added-`/);
  // What is made stays current: a shot cites a block by id and digest.
  assert.match(body, /Keep every block you do not change exactly as it is, id and words/);
  assert.match(body, /A shot cites a block by its\s+id and a digest of its words/);
  assert.match(body, /Never\s+renumber, rename or reorder a block a shot cites without saying so/);
  // One card for the whole of it, quoting what it restores and what it adds.
  assert.match(body, /Offer the whole re-adaptation as one script card\*\* \(`production-scene`, operation\s+`replace-script`\)/);
  assert.match(body, /quote every restored line and every added one/);
  // Asked in plain words, the brief's line for the skill is the trigger.
  const when = CRAFT_SKILLS.find(one => one.id === "screen-dialogue")!.when;
  assert.match(when, /re-adapt a scene from its chapter \("re-adapt this scene from <chapter>"\)/);
  assert.match(when, /script from a book or chapter/);
  // The reads it names are real ones.
  for (const read of body.matchAll(/`(get_[a-z_]+|list_[a-z_]+)`/g)) assert.ok((TARGET_READ_TOOL_NAMES as readonly string[]).includes(read[1]!), read[1]);
});

it("the board skill names the read, the length and each seam command Arke can send (2026-11-25)", async () => {
  const body = (await loadCraftSkill("board-seams"))!.body;
  for (const term of [/get_scene_boards/, /set-board-target/, /move-board-boundary/, /set-board-override/, /target length/, /Only consecutive shots/]) {
    assert.match(body, term);
  }
});

it("the board skill says how two people share a take: a line keeps its shot, a set-up makes the cut (issue 3455)", async () => {
  // It said "never one shot a line" while the direction craft said one speaker's line to a shot, and a shot
  // holds one line: every line came out as a shot ending in a hard cut, and nobody spoke in one take.
  const skill = (await loadCraftSkill("board-seams"))!;
  const body = skill.body;
  assert.doesNotMatch(body, /Never one shot a line/);
  assert.match(body, /\*\*A line keeps its own shot\.\*\* A shot holds one speaker's line/);
  assert.match(body, /give the next\s+line's shot the same view of the place and exactly the same camera words as the shot before/);
  assert.match(body, /A board\s+sends consecutive shots that share a set-up as one unbroken take: their lines in order on one clock,\s+and no cut between them/);
  assert.match(body, /Each shot still keeps its own span of the clip, its own line and its own\s+checks/);
  // What keeps its cut, so a take that did not join is no surprise.
  assert.match(body, /shots that say nothing of their camera keep their cuts, and so\s+does a shot blocked on the Stage or one with a prompt written by hand/);
  assert.match(body, /\*\*Change the view or the camera where a cut is wanted,\*\* and only there/);
  assert.match(body, /a take counts\s+as one of them, however many lines it holds/);
  assert.match(body, /a take cannot run on from\s+one clip into the next/);
  // Craft for any production: nothing of the story it was learned on.
  const added = body.slice(body.indexOf("**A line keeps its own shot.**"), body.indexOf("**Never a cut a line.**"));
  assert.ok(added.length > 400, "the new bullets are there to be read");
  assert.doesNotMatch(added, /\bAde\b|\bIfe\b|\bTunde\b|\bkitchen\b|\bthe film\b|\bthe owner\b/i);
  assert.equal(skill.skill.version, 3, "the body changed, so the version did");
});

it("the performance skill says how a shot is played, and never pins a person (issue 3449)", async () => {
  // A chapter's seventy-five shots said where hands stayed and who held a look, never what anyone wanted, and its
  // takes stood still; its two costume pictures were catalogue poses, and the takes copied the stance and the face.
  const acting = (await loadCraftSkill("directing-performance"))!.body;
  assert.match(acting, /Read this before you write or revise any shot with a\s+person in it/);
  assert.match(acting, /what they want in this beat, what they feel and how that\s+changes, and what the body does on which words/);
  assert.match(acting, /It goes in the shot's `performance`,\s+on `insert-shot`'s shot or `edit-shot`'s change/, "the field the note is written in, by the names the command takes");
  assert.match(acting, /A mood word alone gives a still face/);
  assert.match(acting, /Say what the eyes, the hands, the breath and the weight do, and on which words/);
  assert.match(acting, /Never tell a person to be still/);
  for (const pinned of ["hands at his sides", "neither moves", "holds her look", "stays\\s+still"]) assert.match(acting, new RegExp(`"${pinned}"`));
  assert.match(acting, /Pin props, not people/);
  assert.match(acting, /A held look is one beat, once, where the scene turns on it/);
  assert.match(acting, /The shot says what the look is holding\s+back/);
  assert.match(acting, /Say what the listener does while the other speaks/);
  assert.match(acting, /Give each person business that belongs to the place/);
  assert.match(acting, /the takes that played\s+all had business: food, a spoon, a tap/);
  assert.match(acting, /A shot where nothing changes is a photograph/);
  assert.match(acting, /Name the turn/);
  assert.match(acting, /After the take, judge the acting before anything else/);
  assert.match(acting, /A smile on a hurt line is a failed take, not a note for the edit/);
  // The pictures: a stance and a face ride with every shot.
  assert.match(acting, /A person's picture gives its stance and its face to every shot it rides in/);
  assert.match(acting, /Draw a person's costume picture at ease and doing something/);
  assert.match(acting, /never facing the camera with their arms\s+at their sides, and with a relaxed, neutral face/);
  assert.match(acting, /send a second picture with another expression/);
  // A route that speaks what it reads would say a feeling written as a sentence someone could say.
  assert.match(acting, /Write it about them, never as words they could say/);
  assert.match(acting, /A prompt written by hand owns its words/);
});

it("the other skills carry the chapter's lessons where their own subject meets them (issue 3449)", async () => {
  const boards = (await loadCraftSkill("board-seams"))!.body;
  assert.match(boards, /Plan a scene in beats before you plan its shots/);
  assert.match(boards, /Each beat is one continuous take,\*\* with both faces in the frame where the listener matters/);
  assert.match(boards, /Never a cut a line/);
  assert.match(boards, /Make a scene's clips one at a time, and watch each before the next is made/);
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /The beat either side of a line is material for the cut/);
  assert.match(continuity, /the sound-and-pace skill's "Cut the waiting"/);
  assert.match(continuity, /Left in,\s+it plays as dead air/);
  assert.match((await loadCraftSkill("sound-and-pace"))!.body, /\*\*Cut the waiting\.\*\*/, "the bullet it names is there");
  const plates = (await loadCraftSkill("reference-plates"))!.body;
  assert.match(plates, /Draw a costume picture at ease and doing something/);
  assert.match(plates, /Never facing the camera with the arms at the\s+sides, and with a relaxed, neutral face/);
  assert.match(plates, /send a second picture with another expression/);
  const wan = (await loadSkillBodies({ skillFamily: "wan" }))["wan-scene-drafting"]!;
  assert.match(wan, /A person's picture gives its stance\s+and its face to every shot it rides in/);
  assert.match(wan, /That is for props only\. A person is never pinned/);
  assert.match(wan, /The directing-performance skill has the rest/);
});

it("teaches the Score: a beat's staves written once with set-score, an intent turned into what a camera sees, and the locks (epic 3511)", async () => {
  // A night of a feature's second chapter had its direction in a dozen places and nowhere together: a
  // seduction played as a stare, the water on the wrong side of a parked car, a sweep that read as the car leaving.
  const acting = (await loadCraftSkill("directing-performance"))!.body;
  assert.match(acting, /## 10 · Score the beat/);
  assert.match(acting, /write\s+the direction there, with `set-score`/);
  assert.match(acting, /`playing` is a verb done to the other person/);
  assert.match(acting, /Write `looks` as `\{ who, at, atSec, glance \}`/);
  assert.match(acting, /keep the intent on the\s+beat as written/);
  assert.match(acting, /the `nots` that would make it obvious/);
  const continuity = (await loadCraftSkill("continuity-across-cuts"))!.body;
  assert.match(continuity, /## The Score's locks/);
  assert.match(continuity, /A lock rides in every clip's prompt\s+of the scene/);
  assert.match(continuity, /Name a scene's camera set-ups in its Score by letter/);
  // Craft for any production: nothing of the story it was learned on.
  for (const added of [acting.slice(acting.indexOf("## 10 · Score the beat")), continuity.slice(continuity.indexOf("## The Score's locks"))]) {
    assert.ok(added.length > 400, added);
    assert.doesNotMatch(added, /\bAde\b|\bIfe\b|\bJuju\b|\bcreek\b|\bbangles?\b|\bthe film\b|\bthe owner\b/i);
  }
  assert.equal(craftSkill("directing-performance")!.version, 6);
  assert.equal(craftSkill("continuity-across-cuts")!.version, 24);
});
