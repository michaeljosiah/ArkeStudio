import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorldBundle, WorldChatContext } from "@arke-studio/contracts";
import { CRAFT_SKILLS_LINE, FILM_DIRECTION_CRAFT, orderedShots, TURN_RESULT_BOUNDS, WORLD_ACTION_DESCRIPTIONS } from "@arke-studio/contracts";
import { MAX_PROPOSALS } from "../../src/world-chat/wrapup.js";
import { describeEntryContext } from "../../src/world-chat/entry-context.js";
import { scanWorld } from "../../src/world/scan.js";
import { FIXTURE_WORLD } from "../world/helpers.js";

/**
 * Handing over what the conversation was opened about (#70 phase 6).
 *
 * The entry points exist to spare somebody describing what they were just looking at. If this
 * text never reached the model, they would have to anyway, and the buttons would be decoration.
 */

let bundle: WorldBundle;

describe("what a conversation was opened about", () => {
  it("says nothing for one opened from the world itself", async () => {
    bundle ??= (await scanWorld(FIXTURE_WORLD)).bundle;
    assert.equal(describeEntryContext({ kind: "world" }, bundle), "");
  });

  it("carries a refusal's question and what the search had found", async () => {
    bundle ??= (await scanWorld(FIXTURE_WORLD)).bundle;
    const text = describeEntryContext(
      { kind: "canon-question", question: "Who may ring the bells?", candidateEntryIds: ["CANON-002"] },
      bundle,
    );
    assert.match(text, /Who may ring the bells\?/);
    assert.match(text, /CANON-002/, "the closest entries travel too");
    assert.match(text, /none of them answered it/, "and that they did not answer it");
  });

  it("says plainly when nothing came close", async () => {
    bundle ??= (await scanWorld(FIXTURE_WORLD)).bundle;
    const text = describeEntryContext(
      { kind: "canon-question", question: "Anything at all?", candidateEntryIds: [] },
      bundle,
    );
    assert.match(text, /Nothing in canon came close/);
  });

  it("names a sheet by the name a person would use", async () => {
    bundle ??= (await scanWorld(FIXTURE_WORLD)).bundle;
    const text = describeEntryContext(
      { kind: "sheet", sheetKind: "character", sheetId: "maren-kest" },
      bundle,
    );
    assert.match(text, /Maren Kest/, "the name, not only the slug");
    assert.match(text, /maren-kest/, "and the slug, so the model can read it");
    assert.match(text, /Read it before proposing a change/);
  });

  it("names a canon entry by its title", async () => {
    bundle ??= (await scanWorld(FIXTURE_WORLD)).bundle;
    const text = describeEntryContext({ kind: "canon-entry", entryId: "CANON-002" }, bundle);
    assert.match(text, /CANON-002/);
    assert.match(text, /Tide-calling/, "the title, so the model knows what it is before reading");
  });

  it("degrades to the id when the thing has since gone", async () => {
    bundle ??= (await scanWorld(FIXTURE_WORLD)).bundle;
    const text = describeEntryContext({ kind: "canon-entry", entryId: "CANON-999" }, bundle);
    assert.match(text, /CANON-999/, "still says what it was about rather than nothing");
  });

  it("does not paste the entity's contents into the prompt", async () => {
    bundle ??= (await scanWorld(FIXTURE_WORLD)).bundle;
    const maren = bundle.sheets.find((s) => s.id === "maren-kest")!;
    const text = describeEntryContext(
      { kind: "sheet", sheetKind: "character", sheetId: "maren-kest" },
      bundle,
    );
    // Names and ids cross; the model reads the entity through its tools, at whatever version is
    // current when it asks, rather than from a snapshot that may already be stale.
    assert.ok(!text.includes(maren.sections[0]!.body), "prose stays behind the tools");
  });
});

/**
 * The shape travels as numbers, never as craft (review 2026-08-22): a microdrama thread whose
 * briefing does not carry the episode count, the seconds and the hook window leaves the model
 * pitching episodes for a shape it cannot see — and the numbers are the shape.
 */
describe("a production thread is briefed on its shape", () => {
  async function shaped(meta: Record<string, unknown>, defaults?: Record<string, unknown>) {
    bundle ??= (await scanWorld(FIXTURE_WORLD)).bundle;
    const production = bundle.productions[0]!;
    const patched = {
      ...bundle,
      productions: [
        {
          ...production,
          meta: { ...production.meta, ...meta } as typeof production.meta,
          season: {
            version: production.season?.version ?? 1,
            ...(defaults !== undefined ? { defaults } : {}),
          } as typeof production.season,
        },
        ...bundle.productions.slice(1),
      ],
    };
    return describeEntryContext({ kind: "production", productionId: production.meta.id }, patched);
  }

  it("a microdrama's numbers reach the model: count, seconds, hook window", async () => {
    const text = await shaped(
      { medium: "video", kind: "microdrama" },
      { episodeCount: 12, episodeSecondsMin: 45, episodeSecondsMax: 90, hookWindowSec: 3 },
    );
    assert.match(text, /microdrama/i);
    assert.match(text, /season of 12 episodes/);
    assert.match(text, /45–90 seconds/);
    assert.match(text, /first 3 seconds are the hook/);
  });

  /**
   * A season longer than a turn can carry says so before the model tries (2026-08-23).
   *
   * The door promises up to a hundred episodes; a turn stages at most twelve candidates. A model
   * that reads "eighty episodes" and writes eighty has the whole turn refused for breaking the
   * bound, after doing all the work — the failure the numbers in this file exist to prevent.
   */
  it("tells a long season to come in runs, and names the run size", async () => {
    const text = await shaped(
      { medium: "video", kind: "microdrama" },
      { episodeCount: 80, episodeSecondsMin: 60, episodeSecondsMax: 90, hookWindowSec: 3 },
    );
    assert.match(text, /season of 80 episodes/);
    // Room for the companions the same briefing permits: a run plus the overview, the season
    // direction and a world fact all have to fit inside one turn's operation cap.
    const run = Number(/a run is at most (\d+) of them/.exec(text)?.[1]);
    assert.ok(run > 0, "a run size is named");
    assert.ok(
      run + 3 <= TURN_RESULT_BOUNDS.candidateOperations,
      `run of ${run} leaves room for an overview, a season change and a world fact`,
    );
    assert.match(text, /never all 80 at once/);
    // The half that makes the loop terminate rather than pile up against the wrap-up's own cap.
    assert.match(text, new RegExp(`at most ${MAX_PROPOSALS} changes`));
    assert.match(text, /Wrap up each run before starting the next/);
  });

  /**
   * It stops asking once the season is written (codex, 2026-08-23).
   *
   * Gated on the declared count alone, a finished sixty-episode production went on demanding runs
   * of more episodes every turn — including in a conversation opened to change one line of the
   * overview.
   */
  it("says nothing about runs once every promised episode exists", async () => {
    const { bundle } = await scanWorld(FIXTURE_WORLD);
    const production = bundle.productions[0]!;
    const patched: WorldBundle = {
      ...bundle,
      productions: [
        {
          ...production,
          meta: { ...production.meta, medium: "video", kind: "microdrama" },
          season: {
            ...(production.season ?? { version: 1 }),
            defaults: { episodeCount: production.episodes.length, episodeSecondsMin: 60, episodeSecondsMax: 90 },
          },
        } as (typeof bundle.productions)[number],
        ...bundle.productions.slice(1),
      ],
    };
    const text = describeEntryContext({ kind: "production", productionId: production.meta.id }, patched);
    assert.ok(!/a run is at most/.test(text), "a season with nothing left to write asks for nothing");
  });

  /**
   * A blank tile is not a written episode (codex, 2026-08-23).
   *
   * The season board makes a tile per promised episode and counts it unwritten until it has a
   * promise. Counting tiles instead would read a board of eighty blanks as a finished season and
   * stop asking for the episodes nobody has written.
   */
  it("counts written episodes, not the tiles standing in for them", async () => {
    const { bundle } = await scanWorld(FIXTURE_WORLD);
    const production = bundle.productions[0]!;
    const blanks = Array.from({ length: 80 }, (_, i) => ({
      id: `ep-${i + 1}`,
      version: 1,
      order: i + 1,
      title: `Episode ${i + 1}`,
      scenes: [],
    }));
    const patched: WorldBundle = {
      ...bundle,
      productions: [
        {
          ...production,
          meta: { ...production.meta, medium: "video", kind: "microdrama" },
          episodes: blanks as (typeof production.episodes)[number][],
          season: {
            ...(production.season ?? { version: 1 }),
            defaults: { episodeCount: 80, episodeSecondsMin: 60, episodeSecondsMax: 90 },
          },
        } as (typeof bundle.productions)[number],
        ...bundle.productions.slice(1),
      ],
    };
    const text = describeEntryContext({ kind: "production", productionId: production.meta.id }, patched);
    assert.match(text, /a run is at most/, "eighty blank tiles are eighty episodes still to write");
    assert.match(text, /never all 80 at once/, "and none of them counts as done");
  });

  /**
   * Only the thread that writes the season hears it (codex, 2026-08-23).
   *
   * `describeShape` briefs the episode and scene threads too, and telling a scene thread to write
   * ten episodes invites proposals nobody asked for while somebody is looking at one scene.
   */
  it("never tells an episode or scene thread to write a run of episodes", async () => {
    const { bundle } = await scanWorld(FIXTURE_WORLD);
    const production = bundle.productions[0]!;
    const patched: WorldBundle = {
      ...bundle,
      productions: [
        {
          ...production,
          meta: { ...production.meta, medium: "video", kind: "microdrama" },
          season: {
            ...(production.season ?? { version: 1 }),
            defaults: { episodeCount: 80, episodeSecondsMin: 60, episodeSecondsMax: 90, hookWindowSec: 3 },
          },
        } as (typeof bundle.productions)[number],
        ...bundle.productions.slice(1),
      ],
    };
    const episodeId = production.episodes[0]?.id;
    if (episodeId) {
      const text = describeEntryContext(
        { kind: "episode", productionId: production.meta.id, episodeId },
        patched,
      );
      assert.match(text, /season of 80 episodes/, "it still hears the shape");
      assert.ok(!/a run is at most/.test(text), "but is not asked to write a run of them");
    }
    const sceneId = production.scenes[0]?.id;
    if (sceneId) {
      const text = describeEntryContext({ kind: "scene", productionId: production.meta.id, sceneId }, patched);
      assert.ok(!/a run is at most/.test(text), "and neither is a scene thread");
    }
  });

  it("says nothing about runs when the whole season fits in one turn", async () => {
    const text = await shaped(
      { medium: "video", kind: "microdrama" },
      { episodeCount: 8, episodeSecondsMin: 60, episodeSecondsMax: 90 },
    );
    assert.ok(!/a run is at most/.test(text), "a short sample is written in one go");
  });

  it("an episodic production without stored defaults still says it is one", async () => {
    const text = await shaped({ medium: "video", kind: "series" });
    assert.match(text, /a season of several episodes/);
    assert.ok(!text.includes("undefined"), "absent numbers are absent, not printed");
  });

  it("only a picture has a frame: a story thread never hears about aspect", async () => {
    const text = await shaped({ format: "story", medium: "story", kind: "book" });
    assert.ok(!/delivers in/.test(text), "prose does not deliver in 16:9");
    assert.match(text, /one continuous piece/);
  });
});

/**
 * The cast is checked before the plan (issue 3141). A music video's direction named a singer and a
 * dancer the world had no sheets for; Arke divided the song between them and said nothing, and
 * only when asked did it search and answer that every shot would invent a different face.
 */
describe("a production with shots is told to check the cast before planning around a person (issue 3141)", () => {
  type Ids = { productionId: string; sceneId: string; shotId: string };
  async function threadText(meta: Record<string, unknown>, context: (ids: Ids) => WorldChatContext): Promise<string> {
    const scanned = (await scanWorld(FIXTURE_WORLD)).bundle;
    const production = scanned.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const patched: WorldBundle = {
      ...scanned,
      productions: scanned.productions.map((candidate) =>
        candidate.meta.id !== "saltlight" ? candidate : { ...candidate, meta: { ...candidate.meta, ...meta } as typeof candidate.meta },
      ),
    };
    const scene = production.scenes.find((candidate) => orderedShots(candidate).length > 0)!;
    return describeEntryContext(context({ productionId: production.meta.id, sceneId: scene.id, shotId: orderedShots(scene)[0]!.id }), patched);
  }
  const productionThread = ({ productionId }: Ids): WorldChatContext => ({ kind: "production", productionId });

  it("a music video's thread hears why, how to check, and to say so and offer the sheet first", async () => {
    const text = await threadText({ medium: "video", kind: "music-video" }, productionThread);
    assert.match(text, /someone without a sheet is a different person in every shot/, "why it matters");
    assert.match(text, /names a person the work is to be built around \(a lead, a singer, a dancer\)/);
    assert.match(text, /look for their sheet with search_sheets before planning shots around them/, "the tool, by name");
    assert.match(text, /If there is none, say so in that same reply and offer to make the sheet first/);
  });

  it("only the people the work is built around, not every name", async () => {
    const text = await threadText({ medium: "video", kind: "music-video" }, productionThread);
    assert.match(text, /This is for the people the work is built around, not every name in the story/);
  });

  it("directs an audio drama's dialogue, casting and movement cues in the production thread", async () => {
    const text = await threadText({ format: "story", medium: "story", kind: "audio-drama" }, productionThread);
    assert.match(text, /write or expand exchanges in character/i);
    assert.match(text, /audition a line in an exchange/i);
    assert.match(text, /scriptReview before proposing each scene or revision/);
    assert.match(text, /listen to the bed on its own at a stationary passage/i);
    assert.doesNotMatch(await threadText({ format: "story", medium: "story", kind: "book" }, productionThread), /Footsteps stop/);
  });

  it("every kind of video hears it, in the production's thread and in a scene's, a shot's and the cut's", async () => {
    for (const kind of ["film", "microdrama", "music-video", "interactive"]) {
      assert.match(await threadText({ medium: "video", kind }, productionThread), /look for their sheet with search_sheets/, kind);
    }
    const said = /look for their sheet with search_sheets before planning shots around them/;
    assert.match(await threadText({}, ({ productionId, sceneId }) => ({ kind: "scene", productionId, sceneId })), said);
    assert.match(await threadText({}, (ids) => ({ kind: "shot", ...ids })), said);
    assert.match(await threadText({}, ({ productionId }) => ({ kind: "cut", productionId })), said);
  });

  it("points film and episode chat to the director for animatic and Take Score decisions (#3829)", async () => {
    for (const kind of ["film", "series"]) {
      assert.match(await threadText({ medium: "video", kind }, productionThread), /get_scene_animatic.*director reviews the animatic.*approves each exact request.*Only the director can confirm final review/);
    }
    assert.doesNotMatch(await threadText({ medium: "video", kind: "visual-novel" }, productionThread), /get_scene_animatic/);
  });

  it("a production with no shots does not: a book, an audio drama, an album", async () => {
    for (const meta of [
      { format: "story", medium: "story", kind: "book" },
      { format: "story", medium: "story", kind: "audio-drama" },
      { medium: "music", kind: "album" },
    ]) {
      assert.doesNotMatch(await threadText(meta, productionThread), /search_sheets/, JSON.stringify(meta));
    }
  });
});

/**
 * Arke directs a film without being asked (issues 3273, 3278). On the Na Love or Juju film it
 * planned a dialogue scene with no listener's face, no insert and the camera worded afresh every
 * time, and the coverage came from outside Arke; the drafted shots then jumped at every cut.
 */
describe("a production with shots carries the director's craft (issues 3273, 3278)", () => {
  type Ids = { productionId: string; sceneId: string; shotId: string };
  async function threadText(meta: Record<string, unknown>, context: (ids: Ids) => WorldChatContext): Promise<string> {
    const scanned = (await scanWorld(FIXTURE_WORLD)).bundle;
    const production = scanned.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const patched: WorldBundle = {
      ...scanned,
      productions: scanned.productions.map((candidate) =>
        candidate.meta.id !== "saltlight" ? candidate : { ...candidate, meta: { ...candidate.meta, ...meta } as typeof candidate.meta },
      ),
    };
    const scene = production.scenes.find((candidate) => orderedShots(candidate).length > 0)!;
    return describeEntryContext(context({ productionId: production.meta.id, sceneId: scene.id, shotId: orderedShots(scene)[0]!.id }), patched);
  }

  it("every kind of video hears it, in the production's thread and in a scene's, a shot's and the cut's", async () => {
    for (const kind of ["film", "microdrama", "music-video", "interactive"]) {
      const text = await threadText({ medium: "video", kind }, ({ productionId }) => ({ kind: "production", productionId }));
      assert.ok(text.includes(FILM_DIRECTION_CRAFT), kind);
      assert.ok(text.includes(CRAFT_SKILLS_LINE), `${kind}: and which craft skills it can read (design turn 286)`);
    }
    assert.ok((await threadText({}, ({ productionId, sceneId }) => ({ kind: "scene", productionId, sceneId }))).includes(FILM_DIRECTION_CRAFT));
    assert.ok((await threadText({}, (ids) => ({ kind: "shot", ...ids }))).includes(FILM_DIRECTION_CRAFT));
    assert.ok((await threadText({}, ({ productionId }) => ({ kind: "cut", productionId }))).includes(FILM_DIRECTION_CRAFT));
  });

  it("a production with no shots does not: a book, an audio drama, an album", async () => {
    for (const meta of [
      { format: "story", medium: "story", kind: "book" },
      { format: "story", medium: "story", kind: "audio-drama" },
      { medium: "music", kind: "album" },
    ]) {
      const text = await threadText(meta, ({ productionId }) => ({ kind: "production", productionId }));
      assert.doesNotMatch(text, /Direct a film's shots/, JSON.stringify(meta));
      assert.doesNotMatch(text, /read_skill/, JSON.stringify(meta));
    }
  });

  it("says when shots are made together as a board, and what to check before a clip (owner, 2026-11-25)", async () => {
    const text = await threadText({ medium: "video", kind: "film" }, ({ productionId, sceneId }) => ({ kind: "scene", productionId, sceneId }));
    assert.match(text, /Make video as boards, not shot by shot: consecutive shots in one place with the same people go in one board of about ten seconds, often three shots/);
    assert.match(text, /Make a shot alone only when it must stand alone/);
    assert.match(text, /Before preparing a clip, check each shot as the bench's before-the-shot list does/);
    // Issue 3450: the list's newest item, which holds the bench's press, so Arke writes for it.
    assert.match(text, /a different view or camera set-up from the shot before where it opens on that shot's last frame/);
    assert.match(text, /board-seams skill/);
    // Issue 3449: how each shot is played, and nobody held still, said in every thread: the skill is read
    // only once a shot is being written, and a shot with no note is the one nobody read it for.
    assert.match(text, /a performance note on every shot with a person in it \(what each wants in the beat, what they feel and how it changes, what the body does on which words\)/);
    assert.match(text, /nobody told to stay still, hold a look or keep their hands at their sides \(pin props, never people\)/);
    assert.match(text, /directing-performance \(read it before you write or revise a shot with a person in it, and when you judge a take of one\)/);
    // Issue 3453: the bench holds a cut whose two sides put someone in two places, so Arke writes both sides.
    assert.match(text, /its whereabouts' opening in the words of the shot before's ending, unless the cut is marked a jump/);
    const book = await threadText({ format: "story", medium: "story", kind: "book" }, ({ productionId }) => ({ kind: "production", productionId }));
    assert.doesNotMatch(book, /Make video as boards/, "a book has no boards");
  });

  it("and the production's look, after the craft it qualifies, in every thread with shots (design turn 287)", async () => {
    // Gold on Gold's clips were written "locked off" with nothing in the thread to say the film is handheld.
    const look = { preset: "naturalistic-drama", camera: { kind: "handheld", strength: "gentle" }, checks: ["Ade's watch on his near wrist"] };
    for (const context of [
      ({ productionId }: Ids) => ({ kind: "production", productionId }) as WorldChatContext,
      ({ productionId, sceneId }: Ids) => ({ kind: "scene", productionId, sceneId }) as WorldChatContext,
      (ids: Ids) => ({ kind: "shot", ...ids }) as WorldChatContext,
    ]) {
      const text = await threadText({ medium: "video", kind: "film", look }, context);
      assert.match(text, /The production's look \(Naturalistic drama\): camera handheld, gently breathing/);
      assert.match(text, /Its own checks, to hold in every shot: Ade's watch on his near wrist\./);
      assert.ok(text.indexOf("The production's look") > text.indexOf(FILM_DIRECTION_CRAFT), "after the craft");
    }
    const none = await threadText({ medium: "video", kind: "film" }, ({ productionId }) => ({ kind: "production", productionId }));
    assert.doesNotMatch(none, /The production's look/, "no look, no look's line");
    // 0.5.132: asked to set the film's look, Arke rewrote the free production style instead.
    assert.match(none, /This production has no look yet\. When the person says how the film is shot, set its look with production-metadata look/);
  });

  it("the production style says that how a film is shot is its look (0.5.132)", () => {
    assert.match(WORLD_ACTION_DESCRIPTIONS["production-style"], /is its look, set with production-metadata look, which every shot's framing inherits: set that for those, not this/);
  });
});

describe("a scene thread is told it may name the scene (SPEC-036 R-38)", () => {
  async function sceneText(title: string): Promise<string> {
    const scanned = (await scanWorld(FIXTURE_WORLD)).bundle;
    const production = scanned.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const patched: WorldBundle = {
      ...scanned,
      productions: scanned.productions.map((candidate) =>
        candidate.meta.id !== "saltlight"
          ? candidate
          : { ...candidate, scenes: candidate.scenes.map((scene) => (scene.id === "sc_04" ? { ...scene, title } : scene)) },
      ),
    };
    return describeEntryContext({ kind: "scene", productionId: production.meta.id, sceneId: "sc_04" }, patched);
  }

  it("an Untitled scene is offered a name, through the typed rename", async () => {
    const text = await sceneText("Untitled");
    assert.match(text, /called Untitled/);
    assert.match(text, /sceneEdits rename/, "the field it must use, by name");
    assert.match(text, /changes only after they Approve/, "and that the rename waits for permission");
  });

  it("a named scene is renamed only when asked", async () => {
    const text = await sceneText("The verse rises");
    assert.match(text, /Its name is "The verse rises"/);
    assert.match(text, /only when they ask/);
    assert.ok(!/called Untitled/.test(text));
  });
});
