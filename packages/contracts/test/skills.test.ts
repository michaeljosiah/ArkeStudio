import { loadedSkillFor as skillFor } from "./skill-fixture.js";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { skillLabel, SKILLS } from "../src/skills.js";
import { skillForAgent } from "../src/agent-session.js";

/**
 * Which document a model is handed (2026-08-23).
 *
 * Skills are keyed by family because two routes of one model answer the same conventions. Two
 * *versions* of a model need not: Seedance 2.5 takes thirty seconds where 2.0 stops at fifteen,
 * and thirty seconds is a sequence with movements where fifteen is a shot or two. A document that
 * hedged across both would fit neither, so a skill may narrow to the models it names — and the
 * family's own must still answer for everything it does not.
 */
describe("choosing a skill", () => {
  it("hands a narrowed model its own document, not the family's", () => {
    const family = skillFor("scene-drafting", "seedance");
    const narrowed = skillFor("scene-drafting", "seedance", "seedance-2.5");
    assert.ok(family && narrowed, "both resolve");
    assert.notEqual(narrowed.id, family.id, "2.5 is not handed the family document");
    assert.match(narrowed.body, /thirty seconds/, "and its own says what is different about it");
  });

  it("falls back to the family for a model with nothing of its own", () => {
    const family = skillFor("scene-drafting", "seedance");
    for (const id of ["seedance-2.0", "seedance-2.0-fast", "some-future-route"]) {
      assert.equal(
        skillFor("scene-drafting", "seedance", id)?.id,
        family?.id,
        `${id} still gets advice`,
      );
    }
  });

  it("answers the same as before when no model is named", () => {
    // Every existing caller passes two arguments. Adding a third must not move them.
    assert.equal(skillFor("scene-drafting", "seedance")?.id, "seedance-scene-drafting");
    assert.equal(skillFor("storyboard", "seedance")?.id, "seedance-storyboard");
  });

  it("never borrows another family's advice", () => {
    assert.equal(skillFor("scene-drafting", "veo"), null);
    assert.equal(skillFor("scene-drafting", "veo", "veo-3.1"), null);
    assert.equal(skillFor("scene-drafting", undefined), null);
  });

  it("keeps every narrowed skill inside a family that has a general one", () => {
    // A narrowed document that is the family's only document is a family whose other models
    // silently lose their advice — the fallback above would answer null for them.
    for (const skill of SKILLS.filter((s) => s.models !== undefined)) {
      assert.ok(
        SKILLS.some((s) => s.purpose === skill.purpose && s.family === skill.family && s.models === undefined),
        `${skill.id} narrows a family that also has a general ${skill.purpose} document`,
      );
    }
  });

  it("gives each document a distinct label, so a proposal records which one shaped it", () => {
    const labels = SKILLS.map(skillLabel);
    assert.equal(new Set(labels).size, labels.length, `distinct: ${labels.join(", ")}`);
  });
});

/**
 * The guidance only describes fields that actually reach the model.
 *
 * Until 2026-08-23 `framing` and `continuity.keepOut` were authored, versioned, shown in the UI
 * and dropped before the prompt was built. Advice about a field with no effect is the worst kind:
 * it reads as a promise and produces nothing.
 */
describe("what the seedance document teaches", () => {
  const body = skillFor("scene-drafting", "seedance")!.body;

  it("teaches the framing fields the prompt now carries", () => {
    assert.match(body, /\*\*Framing\.\*\*/);
    for (const field of ["size", "angle", "lens", "focus", "movement", "pace", "lighting"]) {
      assert.ok(body.includes(field), `${field} is named`);
    }
  });

  it("teaches a keep-out as a negative rather than as description", () => {
    assert.match(body, /keep out/i);
    // The reason is the point: a thing named in the description is a thing you handed the model.
    assert.match(body, /wristwatch/);
  });

  it("still refuses per-second phases inside one shot", () => {
    // Turn 97: `beats[].span` is a label, not a machine timeline, and a shot is one setup.
    assert.match(body, /In the first 3 seconds/);
    assert.match(skillFor("scene-drafting", "seedance", "seedance-2.5")!.body, /not permission to write/);
  });
});

/*
 * Wan's document (issue 3350): what the film Na Love or Juju's first chapter taught on Wan 3.0,
 * handed to both Wan routes, each told what it differs in.
 */
describe("what the wan document teaches", () => {
  it("is Wan's own, for 3.0 and 2.7 alike", () => {
    assert.equal(skillFor("scene-drafting", "wan", "wan3_0")?.id, "wan-scene-drafting");
    assert.equal(skillFor("scene-drafting", "wan", "wan-2.7")?.id, "wan-scene-drafting");
    assert.equal(skillForAgent("scene-writer", "wan", "wan3_0")?.id, "wan-scene-drafting");
  });

  it("carries the chapter's lessons", () => {
    const body = skillFor("scene-drafting", "wan")!.body;
    assert.match(body, /\*\*The pictures lead\.\*\*/);
    assert.match(body, /\*\*Where everyone is\.\*\*/);
    assert.match(body, /Never name what you do not want handled/, "the watch nobody should have looked at");
    assert.match(body, /Spell out how a thing is handled/, "the napkin taken from under a glass that never moved");
    assert.match(body, /Keep a board to six shots/);
    // Issue 3367: a reverse in one room is sent with its own side of it.
    assert.match(body, /give each shot the view its camera faces/);
  });

  it("says how one clip follows another (issue 3450)", () => {
    // A chapter's clips each started from the pictures alone, and people and props jumped at nine joins of sixteen.
    const body = skillFor("scene-drafting", "wan")!.body;
    assert.match(body, /\*\*From one clip to the next\.\*\*/);
    assert.match(body, /The first clip of a run, and any\s+clip at a new place or a new time, is made from the pictures alone/);
    assert.match(body, /A clip that must match the one before sets\s+`continuity\.openOnPrevious` on its first shot/);
    assert.match(body, /sent as\s+one more picture, beside everyone's pictures, the place and the voices/);
    assert.match(body, /Give that shot a different view of the place, or a different camera set-up, from the shot before/);
    assert.match(body, /Have the clip before watched and accepted first/);
    assert.match(body, /a fault in that take passes to every clip made after it/);
    // The hand test of 2026-12-06: the carried clip opened on a wide of its own for 0.9 s and dissolved in.
    assert.match(body, /may still open on a shot of its own for about a second/);
    assert.match(body, /Trim its head in the cut to where that framing begins/);
    assert.match(body, /time its first line a second and a half in/);
  });

  it("says a cut comes from a change of set-up, and counts a take as one shot (issue 3455)", () => {
    // Every line was a shot and every shot ended in a hard cut, so no two people spoke in one take, and a
    // board of six lines used up the six shots Wan will cut.
    const body = skillFor("scene-drafting", "wan")!.body;
    assert.match(body, /A cut comes\s+from a change of set-up, not from a new line/);
    assert.match(body, /Each line keeps its own shot, and consecutive shots\s+with the same view of the place and exactly the same camera words are sent as one unbroken take/);
    assert.match(body, /their lines in order with each one's speaker and seconds, and no cut between\s+them/);
    assert.match(body, /Change the view or the camera where a cut is\s+wanted/);
    assert.match(body, /Shots that play as one\s+take count as one of the six/);
    // Craft for any production: nothing of the story it was learned on.
    const added = body.slice(body.indexOf("A cut comes"), body.search(/Give a\s+reverse angle/));
    assert.ok(added.length > 200 && added.length < 600, `${added.length} characters added`);
    assert.doesNotMatch(added, /\bAde\b|\bIfe\b|\bTunde\b|\bkitchen\b|\bthe film\b|\bthe owner\b/i);
  });

  it("gives the MartLLM scene writer the revised Happy Wan reference guidance", () => {
    const skill = skillFor("scene-drafting", "wan", "happy-wan-martllm")!;
    assert.equal(skill.id, "wan-scene-drafting");
    assert.equal(skill.version, 8, "the body changed, so the version did");
    assert.match(skill.body, /MartLLM include at least one picture/);
  });

  it("says a carried frame with a road in a window can drive a parked car, and how to keep it parked (issue 3500)", () => {
    // Half the carried takes in a parked car came back with the kerb and the houses sliding past its side windows.
    const body = skillFor("scene-drafting", "wan")!.body;
    assert.match(body, /A carried frame with a road in a window often makes a parked car\s+drive/);
    assert.match(body, /For a parked vehicle, prefer a fresh clip from the pictures to a carried\s+frame, and frame it tighter, so the side windows leave the frame/);
    assert.match(body, /Check every take for a world\s+that moves/);
    const added = body.slice(body.indexOf("The street outside passes too"), body.indexOf("A clip carried from the one before"));
    assert.ok(added.length > 200 && added.length < 600, `${added.length} characters added`);
    assert.doesNotMatch(added, /\bAde\b|\bIfe\b|\bTunde\b|\bcreek\b|\bthe film\b|\bthe owner\b/i);
  });

  it("pins props and never people, and says how a shot is played (issue 3449)", () => {
    // "Say what does not move" was read as said of people too: a chapter's shots pinned hands and looks,
    // and its takes stood still.
    const body = skillFor("scene-drafting", "wan")!.body;
    assert.match(body, /say what does not\s+move: "the other flute stays on its own napkin\." That is for props only/);
    assert.match(body, /A person is never pinned/);
    assert.match(body, /\*\*How it is played\.\*\*/);
    assert.match(body, /what each person\s+wants in this beat, what they feel and how that changes, and what the body does on which words/);
    assert.match(body, /Say\s+what the listener does while the other speaks/);
    assert.match(body, /The directing-performance skill has the rest/);
    // The pictures: the stance and the face come back with the clothes.
    assert.match(body, /A person's picture gives its stance\s+and its face to every shot it rides in/);
    assert.match(body, /a picture that smiles makes every line smile/);
  });

  it("does not tell an author to write a reference number it cannot know", () => {
    const body = skillFor("scene-drafting", "wan")!.body;
    assert.match(body, /Never write a picture or\s+voice number into a shot/);
  });
});

/**
 * Findings from the first review round (codex, 2026-08-23), each a way the new narrowing could
 * have been true on paper and false in the app.
 */
describe("a narrowed skill, end to end", () => {
  it("is what the session actually injects, not just what the record claims", () => {
    // The coordinator resolved and recorded the 2.5 document while the session, handed only the
    // family, injected the general one — so a 2.5 scene was drafted under 2.0's guidance and its
    // proposal said otherwise. A record naming a document the drafting never saw is worse than none.
    assert.equal(skillForAgent("scene-writer", "seedance", "seedance-2.5")?.id, "seedance-2.5-scene-drafting");
    assert.equal(skillForAgent("scene-writer", "seedance", "seedance-2.0")?.id, "seedance-scene-drafting");
    assert.equal(skillForAgent("scene-writer", "seedance")?.id, "seedance-scene-drafting");
    // An agent that answers rather than authors still takes none, whatever the model.
    assert.equal(skillForAgent("world-builder", "seedance", "seedance-2.5"), null);
  });

  it("does not tell an author to write a reference index it cannot know", () => {
    // References are chosen, budgeted and numbered at dispatch, per shot. An author writing
    // @Image2 into scene prose is guessing at a slot that does not exist yet.
    const body = skillFor("scene-drafting", "seedance", "seedance-2.5")!.body;
    assert.match(body, /never\s+write @Image1/i, "the instruction is a prohibition, not an invitation");
    assert.match(body, /not knowable when you\s+are writing/i, "and it says why");
  });
});
