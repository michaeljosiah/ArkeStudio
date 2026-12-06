import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { CLIP_STORYBOARD_SCHEMA_VERSION, newId, segmentCutOf, type ManifestModel, type ModelManifest, type ModelWorldChatAction, type ConversationActionCard, type LedgerEntry } from "@arke-studio/contracts";
import { productionGenerationSource } from "../../src/world-chat/production-generation.js";
import { GenerationQuotes } from "../../src/world-chat/generation-quotes.js";
import { WorldStore } from "../../src/world/store.js";
import { JobQueue } from "../../src/queue/dispatcher.js";
import { recordTakesFromJob } from "../../src/takes/arrival.js";
import { readContainedImageReferences, readContainedVideoReferences } from "../../src/world/reference-files.js";
import { recordUploadedShotFrameTake, acceptStill } from "../../src/takes/drawn-frame.js";
import { encodePng, solidImage } from "../../src/references/png.js";
import { FakeProvider, pngBytes } from "../queue/fake-provider.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";
import { until } from "../wait.js";
import { acceptVoiceSample } from "../audio/voice-sample.js";
import { SHIPPED_MANIFEST } from "@arke-studio/providers";

const AT = "2026-10-03T12:00:00.000Z";
const IMAGE: ManifestModel = { id: "test-image", provider: "fal", capability: "image", displayName: "Test Image",
  accepts: { referenceImages: 16, startFrame: false, endFrame: false }, limits: { aspects: ["16:9"] }, pricing: { kind: "perImage", microUsdPerImage: 40_000 } };
const VIDEO: ManifestModel = { id: "test-video", provider: "fal", capability: "video", displayName: "Test Video",
  accepts: { referenceImages: 16, startFrame: true, endFrame: false },
  modes: { generate: { locked: [] }, "first-frame": { locked: [], route: "first-frame-route" } },
  limits: { maxDurationSec: 30, aspects: ["16:9"], soundChoice: true, durations: { "4": "4", "6": "6", "8": "8", "10": "10", "15": "15", "20": "20", "30": "30" } },
  pricing: { kind: "perSecond", microUsdPerSecond: 100_000 } };
const videoAction = (): Extract<ModelWorldChatAction, { kind: "production-take-generation" }> => ({ kind: "production-take-generation",
  productionId: "saltlight", sceneId: "sc_04", target: { kind: "shot", shotId: "sh_12" }, mode: "video", modelId: VIDEO.id,
  instruction: "Keep the camera steady.", checkReceiptIds: [newId("check")] });
function mp4() { const box = (name: string) => [0, 0, 0, 8, ...new TextEncoder().encode(name)]; return Uint8Array.from([...box("ftyp"), ...box("moov"), ...box("mdat")]); }

async function setup(beforeOpen?: (dir: string) => Promise<void>) {
  const dir = await makeTempWorld();
  await beforeOpen?.(dir);
  const store = await WorldStore.open(dir, { clock: () => AT });
  closeOnCleanup(() => store.close());
  const manifest: ModelManifest = { manifestVersion: 1, generated: "2026-10-03", models: [structuredClone(IMAGE), structuredClone(VIDEO)] };
  const source = productionGenerationSource(store, { manifest, settings: async () => null, freeze: input => input,
    sources: { read: async path => ({ hash: `sha256:${createHash("sha256").update(await readFile(join(dir, path))).digest("hex").slice(0, 16)}` }), durationSec: async () => 4 } });
  const fake = new FakeProvider({ supportsIdempotencyKey: true, supportsLookupByKey: true });
  fake.inlineArtifacts = [{ name: "clip.mp4", contentType: "video/mp4", data: mp4() }];
  const ledger: LedgerEntry[] = [];
  const queue = new JobQueue({ journalPath: join(dir, "test-jobs.jsonl"), clients: { fal: fake }, getKey: async () => "test", emit: () => {},
    ledger: { readJobIds: async () => new Set(ledger.map(entry => entry.jobId)), has: async id => ledger.some(entry => entry.jobId === id), append: async entry => { ledger.push(entry); } },
    onProviderFault: () => {}, readImageReferences: (_id, paths) => readContainedImageReferences(dir, paths),
    readVideoReferences: (_id, paths) => readContainedVideoReferences(dir, paths),
    landInWorld: async (_id, land) => { await store.ownedWrite(() => land(dir)); return true; },
    onTerminal: async job => { if (job.status === "succeeded") await recordTakesFromJob(store, job, null); }, baseIntervalMs: 1, pollIntervalMs: 5 });
  closeOnCleanup(() => queue.dispose());
  await queue.start();
  const quotes = () => new GenerationQuotes(store, source, { enqueue: input => queue.enqueue(input), jobs: () => queue.listJobs() });
  return { dir, store, source, manifest, fake, queue, quotes };
}

describe("quoted production take generation (SPEC-051 R-4..7, R-11..12)", () => {
  for (const mode of ["image", "video"] as const) it(`files a board's ${mode} results as candidates on all of its members`, async () => {
    const h = await setup();
    const memberShotIds = ["sh_12", "sh_13", "sh_14", "sh_15"];
    const action = { ...videoAction(), mode, modelId: mode === "image" ? IMAGE.id : VIDEO.id, target: { kind: "board" as const, memberShotIds } };
    if (mode === "image") h.fake.inlineArtifacts = [{ name: "frame.png", contentType: "image/png", data: pngBytes() }];
    const before = structuredClone(h.store.getBundle().productions.find(p => p.meta.id === "saltlight")!.selections);
    const id = newId("act");
    const body = await h.quotes().prepare(action, id, AT);
    assert.equal(body.quantity, mode === "image" ? 4 : 1);
    if (mode === "video") {
      // The card reads the clip's shots out in the order they play, each with the seconds its take is
      // cut at, and the prompt under them asks for the same shots as one clip (SPEC-041 R-75a).
      assert.deepEqual(body.storyboard?.map(shot => [shot.shotId, shot.number, shot.startSec]), [["sh_12", 12, 0], ["sh_13", 13, 4], ["sh_14", 14, 10], ["sh_15", 15, 15]]);
      assert.equal(body.storyboard?.at(-1)?.endSec, body.durationSec, "the last shot runs to the clip's end");
      assert.deepEqual(body.storyboard?.[0]?.line, { speaker: "Maren Kest", text: "the verse, under the water" });
      assert.equal(body.storyboard?.[1]?.line, undefined, "bells are a sound, not a line anybody says");
      assert.equal(body.storyboard?.[2]?.camera, "MS · handheld");
      assert.match(body.prompt, /One continuous clip: 19\.5s, 16:9, 4 shots\./);
      assert.match(body.prompt, /\[shot 14 · 5s\][^[]*Bray Half-Hitch, dialogue: "…tell you the rest after\."/);
      // An older build reads neither the quote nor the card with these rows, so the world is raised first.
      assert.equal(h.store.getBundle().meta.schemaVersion, CLIP_STORYBOARD_SCHEMA_VERSION);
    } else {
      assert.equal(body.storyboard, undefined, "start frames are not a clip");
      assert.ok((h.store.getBundle().meta.schemaVersion ?? 0) < CLIP_STORYBOARD_SCHEMA_VERSION, "and a card without rows raises nothing");
    }
    await h.quotes().dispatch(action, id);
    await until(() => h.queue.listJobs().length === body.quantity && h.queue.listJobs().every(job => job.finalization?.status === "complete"), "board candidate filing", 30_000);
    await h.store.reload();
    const production = h.store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
    const takes = production.takes.filter(t => h.queue.listJobs().some(job => job.id === t.jobId));
    assert.ok(memberShotIds.every(id => takes.some(t => t.coversShots.length === 1 && t.coversShots[0] === id)));
    assert.deepEqual(production.selections, before);
    assert.ok(takes.every(t => !production.reviews.some(r => r.takeId === t.id)));
    if (mode === "video") {
      const parent = takes.find(t => t.media)!;
      assert.equal(takes.filter(t => t.segment?.passTakeId === parent.id).length, 4);
      assert.equal(takes.filter(t => t.media).length, 1, "a board owns one video with planned segment ranges");
      const children = takes.filter(t => t.segment).sort((a, b) => a.segment!.inSec - b.segment!.inSec);
      const metadata = await Promise.all([parent, ...children].map(t => readFile(join(h.dir, "productions/saltlight/takes", t.id, "take.json"), "utf8")));
      await h.store.ownedWrite(() => rm(join(h.dir, "productions/saltlight/takes", children[1]!.id, "take.json")));
      const replayed = await recordTakesFromJob(h.store, h.queue.listJobs()[0]!, null);
      assert.deepEqual(replayed.map(t => t.id), [parent.id, ...children.map(t => t.id)]);
      assert.deepEqual(await Promise.all(replayed.map(t => readFile(join(h.dir, "productions/saltlight/takes", t.id, "take.json"), "utf8"))), metadata);
      assert.equal(h.fake.submitCount, 1, "recovery repairs missing segments without another provider call");
    }
  });
  it("names provider-selected dimensions in a shot image quote without promising nominal output", async () => {
    const h = await setup();
    h.manifest.models.push({ ...IMAGE, id: "codex-image", provider: "codex", limits: { providerSelectedSize: true }, pricing: { kind: "included-plan" } });
    const action = { ...videoAction(), mode: "image" as const, modelId: "codex-image" };
    const body = await h.quotes().prepare(action, newId("act"), AT);
    assert.ok(body.options?.some(option => option.label === "Dimensions" && option.value === "Provider-selected"));
    assert.equal(body.options?.some(option => option.label === "output"), false);
    assert.match(body.prompt, /16:9 frame/);
    assert.equal(h.queue.listJobs().length, 0);
  });
  it("approves one video job exactly once, files its take on the shot, and leaves selections unchanged", async () => {
    const h = await setup();
    const action = videoAction();
    const id = newId("act");
    const before = structuredClone(h.store.getBundle().productions.find(p => p.meta.id === "saltlight")!.selections);
    const body = await h.quotes().prepare(action, id, AT);
    assert.equal(body.model, VIDEO.id);
    assert.equal(body.quantity, 1);
    assert.ok(body.estimatedMicroUsd! > 0);
    assert.match(body.prompt, /Keep the camera steady/);
    // One shot's clip is a storyboard of one row: its seconds, and no picture where none is sent.
    assert.deepEqual(body.storyboard?.map(shot => [shot.shotId, shot.startSec, shot.endSec, shot.picture]), [["sh_12", 0, body.durationSec, undefined]]);
    assert.equal(h.fake.submitCount, 0);
    assert.equal(h.queue.listJobs().length, 0);
    assert.deepEqual(await h.quotes().prepare(action, id, AT), body);
    assert.equal((await h.quotes().dispatch(action, id)).status, "queued");
    await h.quotes().dispatch(action, id);
    await until(() => h.queue.listJobs()[0]?.finalization?.status === "complete", "production take finalization", 30_000);
    await h.store.reload();
    const production = h.store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
    const take = production.takes.find(t => t.jobId === h.queue.listJobs()[0]!.id)!;
    assert.equal(h.fake.submitCount, 1);
    assert.equal(h.queue.listJobs().length, 1);
    assert.deepEqual(take.coversShots, ["sh_12"]);
    assert.equal(take.kind, "clip");
    assert.deepEqual(production.selections, before);
    assert.equal(production.reviews.some(r => r.takeId === take.id), false);
    const metadataPath = join(h.dir, "productions/saltlight/takes", take.id, "take.json");
    const metadata = await readFile(metadataPath, "utf8");
    assert.deepEqual((await recordTakesFromJob(h.store, h.queue.listJobs()[0]!, null)).map(t => t.id), [take.id]);
    assert.equal(await readFile(metadataPath, "utf8"), metadata);
    await h.store.ownedWrite(() => rm(metadataPath));
    assert.deepEqual((await recordTakesFromJob(h.store, h.queue.listJobs()[0]!, null)).map(t => t.id), [take.id], "recovers after media moved but before metadata was durable");
    assert.equal(h.fake.submitCount, 1);
    const receipt = await h.quotes().reconcile({ actionId: id } as ConversationActionCard);
    assert.equal(receipt?.status, "completed");
    assert.equal(receipt?.receipt?.generation?.results[0]?.medium, "video");
    assert.match(receipt?.receipt?.generation?.results[0]?.mediaPath ?? "", new RegExp(`takes/${take.id}/clip.mp4$`));
  });
  it("denies without jobs and refuses changed price, target context or selected-frame bytes", async () => {
    const h = await setup();
    const action = videoAction();
    const denied = newId("act");
    await h.quotes().prepare(action, denied, AT);
    await h.quotes().abandon(denied);
    await assert.rejects(h.quotes().dispatch(action, denied), /unavailable/);
    const id = newId("act");
    await h.quotes().prepare(action, id, AT);
    h.manifest.models[1]!.pricing = { kind: "perSecond", microUsdPerSecond: 200_000 };
    await assert.rejects(h.quotes().dispatch(action, id), /changed/);
    h.manifest.models[1]!.pricing = VIDEO.pricing;
    const frame = await recordUploadedShotFrameTake(h.store, "saltlight", "sh_12", "frame.png", encodePng(solidImage(4, 4, [20, 40, 60, 255])));
    await acceptStill(h.store, h.store.getBundle().productions.find(p => p.meta.id === "saltlight")!, { takeId: frame.id, shotId: "sh_12", by: "test" });
    await assert.rejects(h.quotes().dispatch(action, id), /changed/);
    const fresh = newId("act");
    const body = await h.quotes().prepare(action, fresh, AT);
    assert.ok(body.references.some(ref => /frame/i.test(ref.role)));
    const input = (await h.quotes().validate(action, fresh)).inputs[0]!;
    assert.equal(input.params.taskMode, "first-frame");
    assert.equal(input.params.route, "first-frame-route");
    const path = (input.params.references as string[])[0]!;
    assert.equal(body.storyboard?.[0]?.picture, path, "the shot's row shows the picture that is sent with it");
    const changed = pngBytes(); changed[10] = 9;
    await writeFile(join(h.dir, path), changed);
    await assert.rejects(h.quotes().dispatch(action, fresh), /changed/);
    assert.equal(h.fake.submitCount, 0);
  });
  it("discloses missing kits and makes retake image candidates without accepting them", async () => {
    const h = await setup(dir => rm(join(dir, "references/maren-kest/kit.json")));
    h.fake.inlineArtifacts = [{ name: "frame.png", contentType: "image/png", data: pngBytes() }];
    const prior = h.store.getBundle().productions.find(p => p.meta.id === "saltlight")!.takes.find(t => t.coversShots.includes("sh_12"))!;
    const action = { ...videoAction(), mode: "image" as const, modelId: IMAGE.id, count: 2, retakeOf: prior.id };
    const id = newId("act");
    const body = await h.quotes().prepare(action, id, AT);
    assert.equal(body.quantity, 2);
    assert.match(body.purpose, new RegExp(prior.id));
    assert.ok(body.exclusions?.some(line => /no reference kit.*generation card/i.test(line)));
    await h.quotes().dispatch(action, id);
    await until(() => h.queue.listJobs().length === 2 && h.queue.listJobs().every(job => job.finalization?.status === "complete"), "two frame candidates", 30_000);
    await h.store.reload();
    const production = h.store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
    const takes = production.takes.filter(t => h.queue.listJobs().some(job => job.id === t.jobId));
    assert.equal(takes.length, 2);
    assert.ok(takes.every(t => t.kind === "frame" && t.coversShots.includes("sh_12")));
    assert.ok(takes.every(t => !production.reviews.some(r => r.takeId === t.id)));
  });
  it("checks Stage clip bytes again before provider submission", async () => {
    const h = await setup();
    await mkdir(join(h.dir, "test-media"), { recursive: true });
    await writeFile(join(h.dir, "test-media/stage.mp4"), mp4());
    const action = videoAction();
    const id = newId("act");
    const source = { compile: async () => { const prepared = await h.source.compile(action, id, AT); return { ...prepared,
      inputs: prepared.inputs.map(input => ({ ...input, params: { ...input.params, videoReferences: ["test-media/stage.mp4"] } })) }; } };
    const quotes = new GenerationQuotes(h.store, source, { enqueue: input => h.queue.enqueue(input), jobs: () => h.queue.listJobs() });
    await quotes.prepare(action, id, AT);
    const input = (await quotes.validate(action, id)).inputs[0]!;
    await writeFile(join(h.dir, "test-media/stage.mp4"), Uint8Array.from([...mp4(), 0, 0, 0, 8, ...new TextEncoder().encode("free")]));
    const job = await h.queue.enqueue(input);
    await until(() => h.queue.listJobs().find(j => j.id === job.id)?.status === "failed", "changed video reference refusal", 30_000);
    assert.equal(h.fake.submitCount, 0);
    assert.match(h.queue.listJobs().find(j => j.id === job.id)!.error!, /Video references changed after generation approval/);
  });
  /*
   * Arke's card for a board on Wan 3.0 (issue 3381): the speaker's sample rides inside the cast
   * plan, never as a loose file, so the card offers it as what the clip carries rather than listing
   * it with the references the route leaves behind.
   */
  it("offers a board speaker's sample on Wan 3.0 as the plan carries it", async () => {
    const h = await setup();
    await acceptVoiceSample(h.store, "maren-kest", true);
    h.manifest.models.push(structuredClone(SHIPPED_MANIFEST.models.find(row => row.provider === "higgsfield" && row.id === "wan3_0")!));
    const action = { ...videoAction(), modelId: "wan3_0", target: { kind: "board" as const, memberShotIds: ["sh_12", "sh_13", "sh_14", "sh_15"] } };
    const id = newId("act");
    const body = await h.quotes().prepare(action, id, AT);
    assert.ok(body.references.some(ref => ref.role === "voice sample · @maren-kest"), JSON.stringify(body.references));
    assert.equal(body.exclusions?.some(line => line.startsWith("voice sample")), false, JSON.stringify(body.exclusions));
    const plan = (await h.quotes().validate(action, id)).inputs[0]!.params.audioReferences as { references: Array<{ characterName: string; label: string }> };
    assert.deepEqual(plan.references.map(ref => [ref.characterName, ref.label]), [["Maren Kest", "@Audio1"]]);
  });
  /*
   * Arke's card for a board that opens on the board before (issue 3450). A chapter's boards were
   * each made from the same pictures and their own words, and people and props jumped at nine of
   * sixteen joins. The card now carries the last frame of the board before as its first picture,
   * with every other picture, and the job says which take and still that was.
   */
  it("offers a Wan 3.0 board the last frame of the board before, first, and says what it opened on", async () => {
    const PASS = "tk_01J8G0000000000000000000P1", SEG_12 = "tk_01J8G0000000000000000000S2", SEG_13 = "tk_01J8G0000000000000000000S3";
    const STILL = "ar_01J8G0000000000000000000F1", png = encodePng(solidImage(4, 4, [20, 40, 60, 255]));
    const hash = `sha256:${createHash("sha256").update(png).digest("hex").slice(0, 16)}`;
    const h = await setup(async (dir) => {
      const production = join(dir, "productions/saltlight");
      // The production makes its clips from references; scene 4 is two boards, and the second opens on the first.
      await writeFile(join(production, "production.json"), JSON.stringify({ ...JSON.parse(await readFile(join(production, "production.json"), "utf8")), clipsFrom: "references" }));
      const scenePath = join(production, "scenes/04-the-verse-rises.json");
      const scene = JSON.parse(await readFile(scenePath, "utf8")) as { shots: Array<{ id: string }>; boards?: unknown };
      scene.boards = { splits: ["sh_14"], merges: [] };
      // Maren is in the shot too: hers are the only cast pictures this world holds, and they have to ride beside the frame.
      scene.shots = scene.shots.map((shot) => (shot.id === "sh_14"
        ? { ...shot, description: "@maren-kest faces @bray-half-hitch on the stair, his story dying in his mouth.", continuity: { openOnPrevious: true } } : shot));
      await writeFile(scenePath, JSON.stringify(scene));
      // Board A's accepted take: one clip, and a segment of it a shot.
      const take = (id: string, coversShots: string[], rest: object) => ({ id, coversShots, kind: "clip", provider: "higgsfield", model: "wan3_0",
        provenance: { canonRevision: 42, sheets: {} }, prompt: "board A", references: [], params: { durationSec: 10 },
        cost: { estimatedMicroUsd: 0, actualMicroUsd: null }, dispatchedAt: AT, completedAt: AT, ...rest });
      for (const record of [take(PASS, ["sh_12", "sh_13"], { media: "clip.mp4" }), take(SEG_12, ["sh_12"], { segment: { passTakeId: PASS, inSec: 0, outSec: 4 } }),
        take(SEG_13, ["sh_13"], { segment: { passTakeId: PASS, inSec: 4, outSec: 10 } })]) {
        await mkdir(join(production, "takes", record.id), { recursive: true });
        await writeFile(join(production, "takes", record.id, "take.json"), JSON.stringify(record));
      }
      await writeFile(join(production, "takes", PASS, "clip.mp4"), mp4());
      await writeFile(join(production, "selections.json"), JSON.stringify({ sh_12: { acceptedTakeId: SEG_12 }, sh_13: { acceptedTakeId: SEG_13 }, sh_14: { startFrameArtifactId: STILL } }));
      // The still that accept cut: the end of shot 13's own segment of the board's clip.
      await writeFile(join(dir, "artifacts/boundary-sh_14-000000f1.png"), png);
      await writeFile(join(dir, "artifacts/boundary-sh_14-000000f1.png.json"), JSON.stringify({ id: STILL, kind: "image", file: "boundary-sh_14-000000f1.png", hash,
        origin: { by: "system", producedBy: `boundary-frame:${SEG_13}` }, links: ["saltlight", "sh_14", SEG_13], production: "saltlight",
        boundaryExtraction: { sourceTakeId: SEG_13, mediaTakeId: PASS, atSec: 10, method: "ffmpeg-frame/1" }, created: AT }));
    });
    h.manifest.models.push(structuredClone(SHIPPED_MANIFEST.models.find(row => row.provider === "higgsfield" && row.id === "wan3_0")!));
    const { instruction: _said, ...asked } = videoAction();
    const action = { ...asked, modelId: "wan3_0", target: { kind: "board" as const, memberShotIds: ["sh_14", "sh_15"] } };
    const id = newId("act");
    const body = await h.quotes().prepare(action, id, AT);
    assert.equal(body.references[0]?.role, "Shot 13 · last frame", JSON.stringify(body.references));
    assert.match(body.prompt, /^Reference assets, by upload order:\n@Image1: the last frame of the shot before this clip\. The scene as it stands at this moment: /);
    assert.match(body.prompt, /Shot 1, 0\.0 to 5\.0 seconds: Carries on from @Image1 at the same moment, seen from a different camera position\./);
    assert.match(body.prompt, /The clip opens directly on this framing: no wider shot first and no dissolve\./);
    const params = (await h.quotes().validate(action, id)).inputs[0]!.params;
    assert.equal((params.references as string[])[0], "artifacts/boundary-sh_14-000000f1.png");
    assert.ok((params.references as string[]).slice(1).some(path => path.startsWith("references/maren-kest/")), `and the cast's pictures still ride: ${JSON.stringify(params.references)}`);
    assert.deepEqual(params.openedOn, { takeId: SEG_13, shotId: "sh_13", artifact: { id: STILL, hash }, atSec: 10 });
    assert.equal(params.taskMode, undefined, "a picture among pictures, never a first frame");

    // Shot 13 loses its take: the card is refused with what to do, never priced for a clip made from the pictures alone.
    await writeFile(join(h.dir, "productions/saltlight/selections.json"), JSON.stringify({ sh_12: { acceptedTakeId: SEG_12 } }));
    await h.store.reload();
    await assert.rejects(h.quotes().prepare(action, newId("act"), AT), /Shot 14 opens on shot 13's last frame · accept a take of shot 13 first\./);
  });

  /*
   * Arke's card for a board whose shots share a set-up (issue 3455). A board cut hard at every
   * shot, and a shot holds one line, so two people could not talk in one take. The card now asks
   * for the shots on one set-up as one take, and says in the plan its clip is cut by which shots
   * play on, so the clip that lands is cut only where a cut was asked for.
   */
  it("asks for a board's shots on one set-up as one take, and looks for no cut inside it when the clip lands", async () => {
    const h = await setup(async (dir) => {
      const scenePath = join(dir, "productions/saltlight/scenes/04-the-verse-rises.json");
      const scene = JSON.parse(await readFile(scenePath, "utf8")) as { shots: Array<{ id: string }> };
      // The lamps answer on the set-up Bray is then held on.
      scene.shots = scene.shots.map((shot) => (shot.id === "sh_13" ? { ...shot, camera: "MS · handheld" } : shot));
      await writeFile(scenePath, JSON.stringify(scene));
    });
    const action = { ...videoAction(), target: { kind: "board" as const, memberShotIds: ["sh_12", "sh_13", "sh_14", "sh_15"] } };
    const id = newId("act");
    const body = await h.quotes().prepare(action, id, AT);
    assert.match(body.prompt, /One continuous clip: 19\.5s, 16:9, 3 shots\./);
    // The board's last shot is in another place, so each says where it is: the take says it once, with its camera.
    assert.match(body.prompt, /\[shots 13–14 · 11s, one unbroken take with no cut inside it\] CAMERA ANCHOR\nMS · handheld\nAt The Vigil\.\n0–6s: /);
    assert.match(body.prompt, /^6–11s: .*Bray Half-Hitch, dialogue: "…tell you the rest after\."$/m);
    // The card still reads out a row a shot, each with its own seconds of the clip.
    assert.deepEqual(body.storyboard?.map(shot => [shot.shotId, shot.startSec]), [["sh_12", 0], ["sh_13", 4], ["sh_14", 10], ["sh_15", 15]]);
    const plan = (await h.quotes().validate(action, id)).inputs[0]!.params.shotPlan as Array<{ shotId: string; playsOn?: boolean }>;
    assert.deepEqual(plan.map(entry => [entry.shotId, entry.playsOn ?? false]), [["sh_12", false], ["sh_13", false], ["sh_14", true], ["sh_15", false]]);
    await h.quotes().dispatch(action, id);
    await until(() => h.queue.listJobs().length === 1 && h.queue.listJobs()[0]!.finalization?.status === "complete", "board filing", 30_000);
    await h.store.reload();
    const production = h.store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
    const segments = production.takes.filter(t => t.jobId === h.queue.listJobs()[0]!.id && t.segment).sort((a, b) => a.segment!.inSec - b.segment!.inSec);
    // No picture was read here, so each cut sits on the plan and says so; the take's inner second is no cut to miss.
    assert.deepEqual(segments.map(t => [t.coversShots[0], t.segment!.inSec, segmentCutOf(t)?.in ?? null, segmentCutOf(t)?.out ?? null]),
      [["sh_12", 0, null, "plan"], ["sh_13", 4, "plan", "take"], ["sh_14", 10, "take", "plan"], ["sh_15", 15, "plan", null]]);
  });

  it("omits cast audio clearance and acknowledgement on a first-frame route", async () => {
    const h = await setup();
    h.manifest.models[1]!.id = "seedance-2.0";
    const frame = await recordUploadedShotFrameTake(h.store, "saltlight", "sh_12", "frame.png", encodePng(solidImage(4, 4, [20, 40, 60, 255])));
    await acceptStill(h.store, h.store.getBundle().productions.find(p => p.meta.id === "saltlight")!, { takeId: frame.id, shotId: "sh_12", by: "test" });
    const action = { ...videoAction(), modelId: "seedance-2.0" };
    const id = newId("act");
    const body = await h.quotes().prepare(action, id, AT);
    const quote = await h.quotes().validate(action, id);
    assert.equal(quote.inputs[0]!.params.taskMode, "first-frame");
    assert.equal(quote.inputs[0]!.params.audioReferences, undefined);
    assert.deepEqual(quote.materialization, [], "no unsupported cast clearance is acknowledged on approval");
    assert.ok(body.exclusions?.some(line => /Cast audio not sent.*first-frame/.test(line)));
    assert.equal(body.references.some(ref => ref.role.startsWith("Cast voice:")), false);
  });
});
