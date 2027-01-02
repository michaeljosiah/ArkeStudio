import assert from "node:assert/strict";
import { it, afterEach } from "node:test";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { parseHTML } from "linkedom";
import { newId, orderedShots, ulid, type ConversationActionCard, type Job, type ManifestModel, type Take } from "@arke-studio/contracts";
import { generationCardView } from "../src/lib/generation-card-view.js";
import { generationResultUses } from "../src/lib/generation-result-use.js";
import { GenerationReferences, GenerationResults } from "../src/components/generation-card-body.js";
import { ConversationPermissionCard } from "../src/components/conversation.js";
import { TakeComparisonCard } from "../src/components/take-comparison-card.js";
import { __setStateForTest } from "../src/lib/store.js";
import { FIXTURE_STATE } from "./fixture-state.js";

afterEach(() => __setStateForTest(FIXTURE_STATE));
const state = structuredClone(FIXTURE_STATE), world = state.world!, production = world.productions[0]!;
const take = production.takes.find(t => t.kind === "clip")!;
function card(): ConversationActionCard {
  return { actionId: newId("act"), conversationId: newId("cv"), turnId: newId("turn"), worldId: world.meta.worldId,
    productionId: production.meta.id, actorId: "local-user", scope: "production", actionKind: "world-chat-production-take-generation",
    authorityKind: "job-queue", cardFamily: "generation", targets: [], payloadDigest: "a".repeat(64), baseObservations: [], dependencies: [],
    createdAt: "2026-10-04T12:00:00Z", authority: { kind: "job-queue", id: "quote" }, authorityRevision: 1, previewDigest: "b".repeat(64),
    shown: { title: "Generate", consequence: "Candidate", affectedTargets: [], ripples: [], permissionReason: "spend-and-compute",
      body: { family: "generation", medium: "video", purpose: "Shot", prompt: "The scene", references: [], provider: "fal", model: "test", quantity: 2, output: "Candidates", cost: "$1", cancellationSupported: true } },
    status: "running", preparedAt: "2026-10-04T12:00:00Z", availableDecisions: [],
    generationWork: { jobKeys: [ulid(), ulid()], media: [{ kind: "image", path: "references/maren-kest/main-photo-v1.png", alt: "Maren", role: "Identity" }] } };
}
function jobs(action: ConversationActionCard): Job[] {
  const base = state.app.jobs[0]!;
  return [{ ...base, id: take.jobId!, idempotencyKey: action.generationWork!.jobKeys[0]!, status: "succeeded", finalization: { status: "complete", error: null, updatedAt: base.updatedAt } },
    { ...base, id: newId("jb"), idempotencyKey: action.generationWork!.jobKeys[1]!, status: "running", step: { stage: "Sampling", done: 2, total: 5 } }];
}

it("folds only the sealed purchase, publishes a filed result during running work and reports known cost", () => {
  const action = card(), owned = jobs(action);
  const foreign = { ...owned[0]!, worldId: ulid() };
  const unrelated = { ...owned[0]!, idempotencyKey: ulid() };
  const view = generationCardView(action, world, [...owned, foreign, unrelated], state.app.ledger);
  assert.equal(view.authorized, 2); assert.equal(view.completed, 1); assert.equal(view.jobs.length, 2);
  assert.equal(view.results[0]!.id, take.id); assert.equal(view.results[0]!.shotIds[0], take.coversShots[0]);
  assert.equal(view.actualMicroUsd, null, "an in-flight item has no reported charge");
  owned[1]!.providerCostMicroUsd = 100;
  owned[0]!.providerCostMicroUsd = 200;
  assert.equal(generationCardView(action, world, owned).actualMicroUsd, 300);
  owned[0]!.finalization!.status = "pending";
  assert.equal(generationCardView(action, world, owned).results.length, 0, "provider success waits for local filing");
});

it("renders reference roles, native result controls and Select while the other item is in flight", () => {
  const action = card(); __setStateForTest({ ...state, app: { ...state.app, jobs: jobs(action) } });
  const { document } = parseHTML(renderToString(<MemoryRouter><GenerationReferences action={action} /><GenerationResults action={action} /></MemoryRouter>));
  assert.equal(document.querySelectorAll("video[controls]").length, 1);
  const shown = document.toString().replaceAll("<!-- -->", "");
  assert.match(shown, /Identity/); assert.match(shown, /1 of 2 made/); assert.match(shown, /Sampling 2\/5/);
  assert.doesNotMatch(shown, /0 failed|0 cancelled|Actual cost|Not reported/, "no zero counts, no cost before there is one");
  assert.equal(document.querySelector(".fy-generation-card__job span")?.textContent, "Sampling 2/5", "no raw target id");
  const parked = jobs(action); parked[1]!.status = "needs-reconciliation"; __setStateForTest({ ...state, app: { ...state.app, jobs: parked } });
  assert.match(renderToString(<MemoryRouter><GenerationResults action={action} /></MemoryRouter>), /Needs your answer in Activity/, "a parked job is not still making (codex on PR 2711)");
  assert.ok([...document.querySelectorAll("button")].some(button => button.textContent === "Select"));
  assert.ok([...document.querySelectorAll("button")].some(button => button.textContent === "Cancel"));
  assert.ok(document.querySelector('a[target="_blank"]'));
});

it("says what will be made, on what and for how much, and folds the rest (issue 2709)", () => {
  const action = card(); action.status = "pending"; action.availableDecisions = ["approve", "deny"];
  action.shown.title = "Make 1 picture"; action.shown.consequence = "Approving queues the quoted generation inputs"; action.shown.ripples = ["New pictures to choose from"];
  if (action.shown.body.family !== "generation") assert.fail("Expected generation");
  Object.assign(action.shown.body, { medium: "image", purpose: "world image", prompt: "A brass lens", provider: "codex", model: "codex-image", quantity: 1, output: "New pictures to choose from", estimatedMicroUsd: 0,
    options: [{ label: "Dimensions", value: "Provider-selected" }, { label: "artDirection", value: "{\"version\":1}" }], privacy: ["The prompt is sent."] });
  __setStateForTest(state);
  const { document } = parseHTML(renderToString(<MemoryRouter><ConversationPermissionCard action={action} conversationSeq={1} /></MemoryRouter>));
  const text = document.toString();
  assert.equal(document.querySelector("h3")?.textContent, "Make 1 picture");
  assert.match(text, /A brass lens/); assert.match(text, /ChatGPT plan/);
  assert.doesNotMatch(text, /spend and compute|Approving queues|\$0\.00|artDirection|Consequences/);
  const details = document.querySelector(".fy-actioncard__body details");
  assert.equal(details?.querySelector("summary")?.textContent, "Details");
  assert.match(details?.textContent ?? "", /Dimensions · Provider-selected/);
  assert.match(details?.textContent ?? "", /The prompt is sent/);
  assert.doesNotMatch(document.querySelector(".fy-actioncard__body")?.textContent?.replace(details?.textContent ?? "", "") ?? "", /Provider-selected|The prompt is sent/);
});

it("reads a clip's shots out before it is made: picture, seconds, camera, line and what happens (SPEC-041 R-75a)", () => {
  const action = card(); action.status = "pending"; action.availableDecisions = ["approve", "deny"];
  if (action.shown.body.family !== "generation") assert.fail("Expected generation");
  const long = "She sets the cup down and looks at the door. ".repeat(12).trim();
  Object.assign(action.shown.body, { prompt: "[shot 1 · 5s] She waits.", quantity: 1, durationSec: 8.5, storyboard: [
    { shotId: "sh_1", number: 1, title: "At her table", startSec: 0, endSec: 5, picture: "artifacts/frame-one.png", camera: "medium two-shot, 85mm, slow push in",
      action: long, line: { speaker: "Maren Kest", text: "You came back." } },
    { shotId: "sh_2", number: 2, title: "His answer", startSec: 5, endSec: 8.5, action: "He answers.", beats: [{ span: "0–2s", text: "he looks away" }], line: { text: "I said I would." } },
  ] });
  __setStateForTest(state);
  const render = () => parseHTML(renderToString(<MemoryRouter><ConversationPermissionCard action={action} conversationSeq={1} /></MemoryRouter>)).document;
  const document = render();
  const rows = [...document.querySelectorAll(".fy-storyboard > li")];
  assert.equal(rows.length, 2);
  assert.equal(document.querySelector(".fy-storyboard")?.getAttribute("aria-label"), "Shots");
  assert.match(rows[0]!.textContent ?? "", /1 · At her table · 0–5s/);
  assert.match(rows[0]!.textContent ?? "", /medium two-shot, 85mm, slow push in/);
  assert.match(rows[0]!.textContent ?? "", /Maren Kest “You came back\.”/);
  assert.match(rows[0]!.querySelector("img")?.getAttribute("src") ?? "", /\/media\/[^/]+\/artifacts\/frame-one\.png$/, "the picture comes through the media address every picture does");
  assert.ok((rows[0]!.textContent ?? "").includes("…") && !(rows[0]!.textContent ?? "").includes(long), "a long shot is short until asked for");
  assert.equal(rows[0]!.querySelector("button")?.textContent, "More");
  assert.equal(rows[0]!.querySelector("button")?.getAttribute("aria-expanded"), "false");
  assert.match(rows[1]!.textContent ?? "", /2 · His answer · 5–8\.5s/);
  assert.match(rows[1]!.textContent ?? "", /“I said I would\.”/);
  assert.match(rows[1]!.textContent ?? "", /0–2s · he looks away/);
  assert.equal(rows[1]!.querySelector("img"), null, "a shot with no picture sent shows none");
  assert.equal(rows[1]!.querySelector("button"), null);
  const body = document.querySelector(".fy-actioncard__body")!.innerHTML;
  assert.ok(body.indexOf("fy-storyboard") < body.indexOf("[shot 1 · 5s] She waits."), "the shots are read before the words that ask for them");
  // Another world's card still reads its shots, without reaching into this world's files for them.
  action.worldId = ulid();
  const elsewhere = render();
  assert.equal(elsewhere.querySelectorAll(".fy-storyboard > li").length, 2);
  assert.equal(elsewhere.querySelectorAll(".fy-storyboard img").length, 0);
  // A card that is not a clip of named shots has no list at all.
  delete (action.shown.body as { storyboard?: unknown }).storyboard;
  assert.equal(render().querySelector(".fy-storyboard"), null);
});

it("names the takes on a returned clip card without changing its saved approval", () => {
  const copy = structuredClone(state), film = copy.world!.productions[0]!;
  const shot = orderedShots(film.scenes[0]!)[0]!;
  const first = { ...take, coversShots: [shot.id], media: "first.mp4" };
  const second = { ...first, id: newId("tk"), media: "return.mp4" };
  film.takes = [first, second];
  const action = card();
  action.status = "pending";
  action.actionKind = "world-chat-production-take-review";
  action.cardFamily = "take-review";
  action.shown.title = `Accept ${second.id}`;
  action.shown.affectedTargets = [{ kind: "shot", id: shot.id, label: shot.id }];
  action.shown.body = { family: "take-review", mediaKind: "video", mediaId: second.id, destination: "Supper",
    currentSelection: first.id, shot: `${shot.number} · Supper`, reviewHistory: [`Yesterday · reject for ${shot.id} · author`] };
  const saved = structuredClone(action);
  __setStateForTest(copy);
  const render = () => parseHTML(renderToString(<MemoryRouter><ConversationPermissionCard action={action} conversationSeq={1} /></MemoryRouter>)).document;
  const review = render();
  assert.equal(review.querySelector("h3")!.textContent, "Accept Take 2");
  assert.match(review.querySelector("article")!.getAttribute("aria-label")!, /Accept Take 2/);
  const words = review.querySelector("article")!.textContent!;
  assert.match(words, /Current selection: Take 1/);
  assert.ok(words.includes(`reject for shot ${shot.number}`));
  assert.doesNotMatch(words, /tk_|sh_\d/);
  assert.deepEqual(action, saved);
  action.shown.title = `Reject ${second.id}`;
  assert.equal(render().querySelector("h3")!.textContent, "Reject Take 2");
  action.shown.title = "Review the return";
  assert.equal(render().querySelector("h3")!.textContent, "Review the return");
  action.shown.title = `Accept ${second.id}`;
  action.productionId = "another-film";
  assert.equal(render().querySelector("h3")!.textContent, "Accept take");
});

it("retains playable receipts after jobs disappear and compares the frozen current selection with the candidate", () => {
  const action = card(); action.status = "completed";
  action.receipt = { kind: "generation", id: action.actionId, summary: "Settled", generation: { authorized: 2, completed: 1, failed: 1, cancelled: 0, unattempted: 0, actualMicroUsd: 200,
    results: [{ id: take.id, medium: "video", status: "completed", description: "Candidate", mediaPath: `productions/${production.meta.id}/takes/${take.id}/clip.mp4` }, { id: newId("jb"), medium: "video", status: "failed", description: "Failed" }] } };
  const view = generationCardView(action, world, []);
  assert.equal(view.results[0]!.shotIds[0], take.coversShots[0]); assert.equal(view.actualMicroUsd, 200);
  action.shown.body = { family: "take-review", mediaKind: "video", mediaId: take.id, destination: "Shot", currentSelection: take.id };
  __setStateForTest(state);
  const { document } = parseHTML(renderToString(<MemoryRouter><TakeComparisonCard action={action} /></MemoryRouter>));
  assert.equal(document.querySelectorAll("video").length, 2);
  assert.match(document.toString(), /Current selection/); assert.match(document.toString(), /Candidate/);
});

it("renders finalized live audio and its references while other work runs, and requests voice use through the owning conversation", () => {
  const action = card(); action.actionKind = "world-chat-production-audio-generation";
  if (action.shown.body.family !== "generation") assert.fail("Expected generation");
  action.shown.body.medium = "audio";
  const copy = structuredClone(state), voice = { ...take, kind: "voice" as const, media: "speech.wav" };
  copy.world!.productions[0]!.takes = [voice]; copy.app.jobs = jobs(action);
  action.generationWork!.media = [{ kind: "audio", path: "references/maren-kest/voice/sample.wav", alt: "Maren", role: "Voice reference" }];
  action.generationWork!.results = [{ id: newId("jb"), medium: "audio", status: "completed", description: "Scene rehearsal", mediaPath: ".cache/table-reads/line.wav" }];
  __setStateForTest(copy);
  const view = generationCardView(action, copy.world!, copy.app.jobs);
  assert.equal(view.results.length, 2); assert.deepEqual(view.results[0]!.shotIds, [], "voice never becomes a picture Select gesture");
  const { document } = parseHTML(renderToString(<MemoryRouter><GenerationReferences action={action} /><GenerationResults action={action} /></MemoryRouter>));
  assert.equal(document.querySelectorAll("audio[controls]").length, 3);
  assert.match(document.toString(), /dialogue cue/); assert.match(document.toString(), /dialogue timing plan/);
  assert.equal([...document.querySelectorAll("button")].some(button => button.textContent === "Select"), false);
  const use = generationResultUses(action, view.results[0]!, copy.world!)[0]!;
  assert.match(use.request, new RegExp(voice.id)); assert.match(use.request, new RegExp(action.actionId));
  assert.match(use.request, /show the placement for review/); assert.equal(use.request.includes("speech.wav"), false, "intent names the authority's source, never a caller's filesystem path");
  assert.deepEqual(generationResultUses(action, { ...view.results[0]!, status: "failed" }, copy.world!), []);
  assert.deepEqual(generationCardView({ ...action, worldId: ulid() }, copy.world!, copy.app.jobs).results, []);
});

it("offers a made world picture as key art or master look while it is a candidate (issue 2716)", () => {
  const action = card(); action.actionKind = "world-chat-image-generation"; action.productionId = undefined as never;
  const result = { id: newId("jb"), medium: "image" as const, status: "completed" as const, description: "New picture", mediaPath: "incoming/world-image/candidate.png" };
  const candidates = { ...world, keyArtCandidates: ["incoming/world-image/other.png", result.mediaPath] };
  const use = generationResultUses(action, result, candidates)[0]!;
  assert.equal(use.label, "Key art"); assert.match(use.request, /reference-world-image-result-use/); assert.match(use.request, /candidateIndex 2/);
  const look = { ...result, mediaPath: "incoming/master-look/candidate.png" };
  const master = generationResultUses(action, look, { ...world, masterLookCandidates: [look.mediaPath] })[0]!;
  assert.equal(master.label, "Master look"); assert.match(master.request, /reference-master-look-result-use/); assert.match(master.request, /candidateIndex 1/);
  assert.deepEqual(generationResultUses(action, result, world), [], "once chosen, the candidates are gone and so is the offer");
});

it("draws a finished result on its own: no count when all were made, no name it doesn't have (issue 2717)", () => {
  const action = card(); action.status = "completed"; action.productionId = undefined as never; delete action.generationWork;
  action.receipt = { kind: "generation", id: action.actionId, summary: "Ready to use.", generation: { authorized: 1, completed: 1, failed: 0, cancelled: 0, unattempted: 0, actualMicroUsd: 0,
    results: [{ id: newId("jb"), medium: "image", status: "completed", description: "New picture", mediaPath: "incoming/world-image/candidate.png" }] } };
  __setStateForTest(state);
  const { document } = parseHTML(renderToString(<MemoryRouter><GenerationResults action={action} /></MemoryRouter>));
  assert.equal(document.querySelector("[role=status]"), null, "Ready to use already said it");
  assert.equal(document.querySelector("figcaption"), null);
  assert.equal(document.querySelector("img")?.getAttribute("alt"), "New picture");
  assert.equal(document.querySelector(".fy-generation-card__acts a")?.textContent, "Open");
});

it("shows the candidate alone when nothing is chosen yet (issue 2732)", () => {
  const action = card(); action.productionId = undefined as never;
  action.shown.body = { family: "take-review", mediaKind: "image", mediaId: "world-image-candidate:1", mediaPath: "incoming/world-image/candidate.png", destination: "World key art", currentSelection: null };
  __setStateForTest(state);
  const { document } = parseHTML(renderToString(<MemoryRouter><TakeComparisonCard action={action} /></MemoryRouter>));
  assert.equal(document.querySelectorAll("figure").length, 1);
  assert.match(document.querySelector("img")?.getAttribute("src") ?? "", /incoming\/world-image\/candidate\.png/);
  assert.doesNotMatch(document.toString(), /Media unavailable|None/);
});

it("sets a look Arke puts up beside the main photo, and the body reference when the kit names one (issue 3474)", () => {
  const copy = structuredClone(state), kit = copy.world!.referenceKits.find(k => k.sheetId === "maren-kest")!;
  const look: Take = { id: "tk_01J8F000000000000000000042", coversShots: [], kind: "look", reference: { sheetId: "maren-kest" }, provider: "openai", model: "gpt-image-2",
    provenance: { canonRevision: 42, sheets: { "maren-kest": 4 } }, prompt: "A red wrapper", references: ["references/maren-kest/head-front.png"], params: { lookPrompt: "A red wrapper" },
    cost: { estimatedMicroUsd: 40000, actualMicroUsd: null }, dispatchedAt: "2026-08-01T11:00:00Z", completedAt: "2026-08-01T11:01:00Z", media: "look.png" };
  copy.world!.referenceTakes = [look];
  kit.looks = [{ id: "look-agbada", file: "looks/agbada.png", kind: "costume", prompt: "A dark blue agbada", acceptedAt: "2026-08-01T10:00:00Z" }];
  const action = card(); action.productionId = undefined as never;
  action.shown.body = { family: "take-review", mediaKind: "image", mediaId: look.id, destination: "maren-kest reference kit", currentSelection: "tk_01J8F000000000000000000001" };
  const drawn = () => { __setStateForTest(copy); return parseHTML(renderToString(<MemoryRouter><TakeComparisonCard action={action} /></MemoryRouter>)).document; };
  const shown = () => [...drawn().querySelectorAll(".fy-lookcompare figure")].map(figure => [figure.querySelector("figcaption")?.textContent, figure.querySelector("img")?.getAttribute("src")?.replace(/^.*\/references\//, "")]);
  assert.deepEqual(shown(), [["Main photo", "maren-kest/head-front.png"], ["Candidate", `maren-kest/takes/${look.id}/look.png`]]);
  assert.doesNotMatch(drawn().toString(), /Media unavailable/, "the cells that could not find a reference take are not drawn under it");
  kit.bodyReference = "look-agbada";
  assert.deepEqual(shown(), [["Main photo", "maren-kest/head-front.png"], ["Candidate", `maren-kest/takes/${look.id}/look.png`], ["Body reference", "maren-kest/looks/agbada.png"]]);
  // No main photo: no row, and the card is what it was.
  delete kit.mainPhoto; delete kit.anchor;
  assert.equal(drawn().querySelector(".fy-lookcompare"), null);
});

it("keeps non-shot Bench use in its existing approval workflow, including retained results", () => {
  const action = card(); action.actionKind = "world-chat-bench-generation"; action.authority = { kind: "bench", id: newId("sess") };
  const result = { id: newId("tk"), medium: "audio" as const, status: "completed" as const, description: "Music", mediaPath: ".sessions/bench/media/score.wav" };
  const use = generationResultUses(action, result, world)[0]!;
  assert.equal(use.label, "Audio cue"); assert.match(use.request, new RegExp(action.authority.id)); assert.match(use.request, new RegExp(result.id));
  const image = generationResultUses(action, { ...result, medium: "image" }, world)[0]!;
  assert.equal(image.label, "File result"); assert.match(image.request, /show the filing destination for review/);
  const uses = generationResultUses(action, { ...result, medium: "image" }, world);
  assert.deepEqual(uses.map(use => use.label), ["File result", "Key art", "Master look"]);
  for (const use of uses.slice(1)) {
    assert.match(use.request, /benchTake/); assert.match(use.request, /for review/);
    assert.ok(use.request.includes(action.authority.id) && use.request.includes(result.id));
  }
  assert.deepEqual(generationResultUses({ ...action, status: "pending" }, result, world), []);
  assert.deepEqual(generationResultUses({ ...action, worldId: ulid() }, result, world), []);
});

// A film's sound (issue 3409) needs no card of its own: the generation card says what is made, by
// which engine, for how long and for how much, then plays what was filed, with no use it cannot honour.
it("draws a film's sound card from its quote and plays what was filed under its name (issue 3409)", () => {
  const action = card(); action.actionKind = "world-chat-production-audio-generation"; action.status = "pending"; action.availableDecisions = ["approve", "deny"];
  delete action.generationWork;
  action.shown.title = "Ambience: Kitchen at night · two seamless loops, 30 s and 23 s";
  action.shown.body = { family: "generation", medium: "audio", purpose: action.shown.title, prompt: "A small restaurant kitchen at night, fridge hum.", references: [],
    provider: "elevenlabs", model: "eleven_text_to_sound_v2", quantity: 2, output: "On the production's shelf; placing it is a separate card",
    cost: "$0.1060 estimated; actual cost may differ", estimatedMicroUsd: 106_000, estimateMayVary: true, cancellationSupported: true,
    options: [{ label: "Production", value: production.meta.id }, { label: "Heard", value: "The kitchen after service." },
      { label: "Loop 1", value: "30 s · $0.06" }, { label: "Loop 2", value: "23 s · $0.05" }] };
  const sound: ManifestModel = { id: "eleven_text_to_sound_v2", provider: "elevenlabs", capability: "sound-effect", displayName: "ElevenLabs Sound Effects v2",
    accepts: { referenceImages: 0, startFrame: false, endFrame: false }, limits: { maxDurationSec: 30, maxPromptChars: 450 }, pricing: { kind: "perSecond", microUsdPerSecond: 2000 } };
  const copy = structuredClone(state); copy.app.manifest!.models.push(sound);
  __setStateForTest(copy);
  const pending = parseHTML(renderToString(<MemoryRouter><ConversationPermissionCard action={action} conversationSeq={1} /></MemoryRouter>)).document;
  assert.equal(pending.querySelector("h3")?.textContent, action.shown.title);
  const line = pending.querySelector(".fy-actioncard__line")!;
  assert.equal(line.querySelector("strong")?.textContent, "ElevenLabs Sound Effects v2 · 2 results");
  assert.match(line.textContent ?? "", /\$0\.11/);
  const details = pending.querySelector(".fy-actioncard__body details")?.textContent ?? "";
  for (const said of ["Heard · The kitchen after service.", "Loop 1 · 30 s · $0.06", "Loop 2 · 23 s · $0.05"]) assert.ok(details.includes(said), said);
  // Made: each loop plays under its name, and nothing offers to select it or use it as a line.
  action.status = "completed"; action.availableDecisions = [];
  action.receipt = { kind: "generation", id: action.actionId, summary: "Ready to use.", generation: { authorized: 2, completed: 2, failed: 0, cancelled: 0, unattempted: 0,
    actualMicroUsd: null, results: [
      { id: newId("ar"), medium: "audio", status: "completed", description: "Kitchen at night 30 s", mediaPath: "artifacts/kitchen-at-night-30-s-abc123.mp3" },
      { id: newId("ar"), medium: "audio", status: "completed", description: "Kitchen at night 23 s", mediaPath: "artifacts/kitchen-at-night-23-s-def456.mp3" }] } };
  const made = parseHTML(renderToString(<MemoryRouter><GenerationResults action={action} /></MemoryRouter>)).document;
  assert.equal(made.querySelectorAll("audio[controls]").length, 2);
  assert.deepEqual([...made.querySelectorAll("figcaption")].map(caption => caption.textContent), ["Kitchen at night 30 s", "Kitchen at night 23 s"]);
  assert.equal([...made.querySelectorAll("button")].some(button => /Use as|Select/.test(button.textContent ?? "")), false);
});
