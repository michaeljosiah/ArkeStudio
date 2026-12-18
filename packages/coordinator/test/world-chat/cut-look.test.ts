import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { takeLookKey, type ModelWorldChatAction, type Take, type WorldBundle, type WorldChatCheckReceipt } from "@arke-studio/contracts";
import { cutLookProblem, JOIN_LOOK_PROBLEM, TAKE_LOOK_PROBLEM } from "../../src/world-chat/cut-look.js";
import { takeStripImageId } from "../../src/world-chat/take-strip.js";
import { personLine } from "../../src/world-chat/turn-result.js";
import { scanWorld } from "../../src/world/scan.js";
import { FIXTURE_WORLD } from "../world/helpers.js";

/**
 * Look before changing a shot beside a take (design turn 286). On the installed app Arke planned a
 * shot beside a take from the words alone and asked the person what the take showed; a sentence
 * did not stop it, so the turn is checked.
 */

async function world(): Promise<WorldBundle> {
  const scanned = (await scanWorld(FIXTURE_WORLD)).bundle;
  // Shot 5 of the fixture's scene 2 has a take; shots 4, 6 and 7 have none.
  return {
    ...scanned,
    productions: scanned.productions.map((p) =>
      p.meta.id !== "saltlight" ? p : { ...p, selections: { ...p.selections, sh_05: { acceptedTakeId: "tk_01J8F0000000000000000000C5", trimInSec: 0 } } } as typeof p,
    ),
  };
}

const scene = (...commands: unknown[]) =>
  ({ kind: "production-scene-command", productionId: "saltlight", sceneId: "sc_02", commands, checkReceiptIds: [] }) as unknown as ModelWorldChatAction;
const receipt = (tool: string, querySummary?: string) =>
  ({ id: `check_${tool}`, runId: "run_x", tool, status: "complete", consulted: [], at: "2026-11-22T00:00:00.000Z", ...(querySummary ? { querySummary } : {}) }) as unknown as WorldChatCheckReceipt;
const LOOKED = [receipt("read-skill", "continuity-across-cuts@v3"), receipt("sample-video", "Sampled video frames: production-take:x")];

describe("a change to a shot beside a take needs a look at the cut first (design turn 286)", () => {
  it("refuses a picture change beside a take made without the skill or a look, and says what to do", async () => {
    const problem = cutLookProblem(await world(), [scene({ kind: "edit-shot", shotId: "sh_06", change: { description: "She is already walking away." } })], []);
    assert.ok(problem);
    assert.match(problem, /^Shot 6 has a take or stands beside one/);
    assert.match(problem, /call read_skill for continuity-across-cuts/);
    // The take beside it is named exactly, so the look is one call (0.5.129: told only to look, it did not).
    assert.match(problem, /look with sample_video at the last 0\.3 s of shot 5's take \(source \{"kind":"production-take","productionId":"saltlight","takeId":"tk_01J8F0000000000000000000C5"\}\)/);
    assert.doesNotMatch(problem, /shot 7's take/, "only takes that exist are named");
    assert.match(problem, /Do not rely on an earlier turn's look/);
  });

  it("names the shot's own take when the shot itself has one", async () => {
    const problem = cutLookProblem(await world(), [scene({ kind: "edit-shot", shotId: "sh_05", change: { description: "x" } })], []);
    assert.match(problem!, /the first and last 0\.3 s of shot 5's own take/);
  });

  it("tells the person what happened in plain words, not the model's instruction", () => {
    const line = personLine([{ code: "cut-look", safeMessage: "Shot 6 has a take … look with sample_video at …" }]);
    assert.equal(line, "it changed a shot without first looking at the takes beside it");
  });

  it("asks only for what is missing", async () => {
    const onlyRead = cutLookProblem(await world(), [scene({ kind: "edit-shot", shotId: "sh_05", change: { camera: "close" } })], [LOOKED[0]!]);
    assert.doesNotMatch(onlyRead!, /read_skill/);
    assert.match(onlyRead!, /sample_video/);
  });

  it("lets the change through once the skill was read and frames were looked at this turn", async () => {
    assert.equal(cutLookProblem(await world(), [scene({ kind: "edit-shot", shotId: "sh_06", change: { description: "x" } })], LOOKED), null);
  });

  it("an insert beside a take, a prompt override and a Stage edit are picture changes too", async () => {
    const bundle = await world();
    assert.match(cutLookProblem(bundle, [scene({ kind: "insert-shot", at: { after: "sh_05" }, shot: { title: "t", description: "d" } })], [])!, /Shot 5/);
    assert.ok(cutLookProblem(bundle, [scene({ kind: "set-prompt-override", shotId: "sh_04", text: "x" })], []));
    assert.ok(cutLookProblem(bundle, [scene({ kind: "edit-stage", shotId: "sh_06", staging: null })], []));
  });

  it("leaves alone what cannot change a cut: a title, a shot two away from any take, a book", async () => {
    const bundle = await world();
    assert.equal(cutLookProblem(bundle, [scene({ kind: "edit-shot", shotId: "sh_06", change: { title: "Her back", notes: "n" } })], []), null);
    assert.equal(cutLookProblem(bundle, [scene({ kind: "edit-shot", shotId: "sh_07", change: { description: "x" } })], []), null);
    const book = { kind: "production-scene-command", productionId: "the-ledger-of-nights", sceneId: "sc_02", commands: [{ kind: "edit-shot", shotId: "sh_06", change: { description: "x" } }], checkReceiptIds: [] } as unknown as ModelWorldChatAction;
    assert.equal(cutLookProblem(bundle, [book], []), null);
  });

  it("a look from another skill does not count", async () => {
    const problem = cutLookProblem(await world(), [scene({ kind: "edit-shot", shotId: "sh_06", change: { description: "x" } })],
      [receipt("read-skill", "some-other-skill@v1"), receipt("read-skill", "continuity-across-cuts.fake/look@v1"), receipt("sample-video")]);
    assert.match(problem!, /read_skill/);
  });
});

/*
 * A join's verdict (issue 3451) is a judgement of two frames. Told to look at every cut, Arke had
 * said which held from what it remembered of an earlier turn; a verdict that is kept and counted
 * has to come from a page the turn was shown.
 */
describe("a join's verdict needs a page of that cut's joins in the same turn (issue 3451)", () => {
  const file = { kind: "production-join-verdicts", productionId: "saltlight", verdicts: [{ key: "jn_0f3a9c5e7b1d2468", verdict: "holds" }], checkReceiptIds: [] } as unknown as ModelWorldChatAction;
  const page = (productionId: string | null, summary = "Page of joins: export:ex_1", seams = true) =>
    ({ ...receipt("cut-contact-sheet", summary), media: { sheet: { productionId, ...(seams ? { seams: [] } : {}) } } }) as unknown as WorldChatCheckReceipt;

  it("refuses verdicts filed with no page of joins shown, and says how to look", async () => {
    const bundle = await world();
    assert.equal(cutLookProblem(bundle, [file], []), JOIN_LOOK_PROBLEM);
    assert.match(JOIN_LOOK_PROBLEM, /call cut_contact_sheet on an export of the cut as it stands \(list_exports\) with seams and joins true/);
    // A page of every cut gives no keys, and a sheet of middle frames shows no cut; another production's page, and a film whose cut is not the production's, show other joins.
    for (const shown of [page("saltlight", "Contact sheet: export:ex_1"), page("saltlight", "Contact sheet: export:ex_1", false), page("the-ledger-of-nights"), page(null)]) {
      assert.equal(cutLookProblem(bundle, [file], [shown, ...LOOKED]), JOIN_LOOK_PROBLEM);
    }
  });

  it("lets them through once the turn was shown a page of that production's joins, and holds each production's verdicts to its own page", async () => {
    const bundle = await world();
    assert.equal(cutLookProblem(bundle, [file], [page("saltlight")]), null);
    const other = { ...file, productionId: "the-ledger-of-nights" } as unknown as ModelWorldChatAction;
    assert.equal(cutLookProblem(bundle, [file, other], [page("saltlight")]), JOIN_LOOK_PROBLEM);
    assert.equal(cutLookProblem(bundle, [file, other], [page("saltlight"), page("the-ledger-of-nights")]), null);
  });

  it("tells the person what happened in its own words", () => {
    assert.equal(personLine([{ code: "cut-look", safeMessage: JOIN_LOOK_PROBLEM }]), "it judged a join of the cut without first looking at it");
  });
});

/*
 * A take's look (issue 3452) is a judgement of its frames, held as a join's verdict is: each take a
 * turn files must have had its strip shown in the same run, as the take stands, which its key says.
 */
describe("a take's look needs that take's strip in the same turn (issue 3452)", () => {
  const KEY = "tl_0f3a9c5e7b1d2468", OTHER = "tl_1f3a9c5e7b1d2468";
  const answers = { performance: { answer: "plays" }, presence: { answer: "throughout" }, places: { answer: "as-placed" }, likeness: { answer: "matches" }, set: { answer: "holds" },
    light: { answer: "holds" }, camera: { answer: "as-written" } };
  const file = (...keys: string[]) => ({ kind: "production-take-looks", productionId: "saltlight", looks: keys.map(key => ({ key, ...answers })), checkReceiptIds: [] }) as unknown as ModelWorldChatAction;
  const strip = (id: string, tool = "view-image") => ({ ...receipt(tool, "Take strip: shot 12"), id: `check_${id}`, image: { id } }) as unknown as WorldChatCheckReceipt;

  it("refuses a look filed with no strip of its take shown this turn, and says how to look", async () => {
    const bundle = await world();
    assert.equal(cutLookProblem(bundle, [file(KEY)], []), TAKE_LOOK_PROBLEM);
    assert.match(TAKE_LOOK_PROBLEM, /call take_strip on each take as it stands/);
    // A strip of the take before a trim gives another key; another production's strip, a people sheet and a sample of frames are not this take's strip.
    for (const shown of [strip(`strip:saltlight:${OTHER}`), strip(`strip:the-ledger-of-nights:${KEY}`), strip("people:saltlight:sc_04:maren-kest:1"), strip(`strip:saltlight:${KEY}`, "sample-video")]) {
      assert.equal(cutLookProblem(bundle, [file(KEY)], [shown, ...LOOKED]), TAKE_LOOK_PROBLEM);
    }
  });

  it("lets it through once each take it files was shown, and holds every take of a card to its own strip", async () => {
    const bundle = await world();
    assert.equal(cutLookProblem(bundle, [file(KEY)], [strip(`strip:saltlight:${KEY}`)]), null);
    assert.equal(cutLookProblem(bundle, [file(KEY, OTHER)], [strip(`strip:saltlight:${KEY}`)]), TAKE_LOOK_PROBLEM);
    assert.equal(cutLookProblem(bundle, [file(KEY, OTHER)], [strip(`strip:saltlight:${KEY}`), strip(`strip:saltlight:${OTHER}`)]), null);
  });

  it("tells the person what happened in its own words", () => {
    assert.equal(personLine([{ code: "cut-look", safeMessage: TAKE_LOOK_PROBLEM }]), "it judged a take's acting without first looking at it");
  });

  /* Review of PR 3499: a strip shown before a main photo was replaced is no look at the faces against the photo there now. */
  it("holds a take whose shot names someone with a main photo to a strip that opened on that photo", async () => {
    const scanned = await world(), clip = { ...scanned.productions.find(p => p.meta.id === "saltlight")!.takes[0]!, id: "tk_01M8CUTL00K0000000000000C1", kind: "clip",
      coversShots: ["sh_12"], media: "clip.mp4", mediaHash: "sha256:0123456789abcdef", segment: undefined } as Take;
    const bundle = { ...scanned, productions: scanned.productions.map(p => p.meta.id !== "saltlight" ? p : { ...p, takes: [...p.takes, clip] }) } as WorldBundle;
    const key = takeLookKey(bundle.productions.find(p => p.meta.id === "saltlight")!, clip)!;
    const photo = { "maren-kest": "head-front.png" };
    assert.equal(cutLookProblem(bundle, [file(key)], [strip(takeStripImageId("saltlight", key, photo))]), null);
    assert.equal(cutLookProblem(bundle, [file(key)], [strip(`strip:saltlight:${key}`)]), TAKE_LOOK_PROBLEM, "a strip named without her photo");
    assert.equal(cutLookProblem(bundle, [file(key)], [strip(takeStripImageId("saltlight", key, { "maren-kest": "takes/tk_1/old.png" }))]), TAKE_LOOK_PROBLEM, "nor one of the photo she had");
  });
});
