import assert from "node:assert/strict";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  newId,
  orderedShots,
  segmentCutOf,
  type AppSettings,
  type BenchSession,
  type BenchTake,
  type FrameRunState,
  type ManifestModel,
  type ModelManifest,
  type WorldBundle,
} from "@arke-studio/contracts";
import {
  chainBenchSubjectBoundary,
  copyBenchSubjectPoster,
  fileBenchSubjectTake,
  type SubjectFilingOutcome,
} from "../../src/bench/filing.js";
import { BOUNDARY_METHOD } from "../../src/takes/boundary.js";
import { recordBenchOutcome } from "../../src/bench/outcome.js";
import { recordFrameRunOutcome } from "../../src/productions/frame-run-outcome.js";
import { openBenchSession, openSubjectBenchSession, planBenchDispatch } from "../../src/bench/service.js";
import { sessionMediaDir } from "../../src/bench/store.js";
import {
  prepareBenchSubject,
  subjectReferenceRouting,
  subjectRoutedBrief,
  subjectSessionReferenceRouting,
} from "../../src/bench/subject.js";
import { foldConversation } from "../../src/world-chat/fold.js";
import { projectWorkspace } from "../../src/world-chat/project.js";
import { conversationDir, WorldChatStore } from "../../src/world-chat/store.js";
import { WorldStore } from "../../src/world/store.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

const CLOCK = () => "2026-08-31T12:00:00.000Z";

const IMAGE_MODEL: ManifestModel = {
  id: "test-image",
  provider: "fal",
  capability: "image",
  displayName: "Test Image",
  accepts: { referenceImages: 4, startFrame: false, endFrame: false },
  limits: { maxPromptChars: 20_000, aspects: ["16:9"] },
  pricing: { kind: "perImage", microUsdPerImage: 60_000 },
};

const VIDEO_MODEL: ManifestModel = {
  id: "test-video",
  provider: "fal",
  capability: "video",
  displayName: "Test Video",
  accepts: { referenceImages: 4, startFrame: false, endFrame: false },
  limits: {
    maxPromptChars: 20_000,
    maxDurationSec: 20,
    maxReferenceAudioSec: 20,
    aspects: ["16:9"],
    soundChoice: true,
    durations: { "4": "4", "6": "6", "8": "8", "10": "10", "12": "12", "15": "15", "20": "20" },
  },
  pricing: { kind: "perSecond", microUsdPerSecond: 100_000 },
};

const MANIFEST: ModelManifest = {
  manifestVersion: 1,
  generated: "2026-08-31",
  models: [IMAGE_MODEL, VIDEO_MODEL],
};

async function openWorld(): Promise<{ dir: string; store: WorldStore }> {
  const dir = await makeTempWorld();
  const store = await WorldStore.open(dir, { clock: CLOCK });
  closeOnCleanup(() => store.close());
  return { dir, store };
}

function withVoiceSample(bundle: WorldBundle): WorldBundle {
  const world = structuredClone(bundle);
  const kit = world.referenceKits.find((candidate) => candidate.sheetId === "maren-kest");
  assert.ok(kit);
  kit.designatedVoiceSample = {
    file: "voice-sample.wav",
    source: "cloning-recording",
    designatedAt: CLOCK(),
  };
  return world;
}

const sourceReader = {
  read: async () => ({ hash: "sha256:deadbeefdeadbeef" }),
  durationSec: async () => 9,
};

function sourcesWithout(...sheetIds: string[]) {
  return {
    read: async (path: string) =>
      sheetIds.some((sheetId) => path.includes(sheetId))
        ? ({ refused: "fixture intentionally has no readable attachment" } as const)
        : sourceReader.read(),
    durationSec: sourceReader.durationSec,
  };
}

function sessionWithTake(input: {
  subject: BenchSession["subject"];
  takeId: BenchTake["id"];
  request: BenchTake["request"];
  media: string;
  cost?: BenchTake["cost"];
}): { session: BenchSession; take: BenchTake } {
  assert.ok(input.subject);
  const sessionId = newId("sess") as BenchSession["id"];
  const take: BenchTake = {
    id: input.takeId,
    n: 1,
    requestId: "subject-dispatch",
    status: "succeeded",
    request: input.request,
    media: { file: input.media, hash: "sha256:cafebabecafebabe" },
    ...(input.cost !== undefined ? { cost: input.cost } : {}),
    disposition: "open",
    createdAt: CLOCK(),
    completedAt: CLOCK(),
  };
  const session = {
    schemaVersion: 1,
    id: sessionId,
    subject: input.subject,
    title: "Production subject",
    composer: {
      mode: input.request.mode,
      provider: input.request.provider,
      model: input.request.model,
      params: input.request.params,
      brief: input.request.brief,
      activeTokens: [],
      keyframeTokens: [],
    },
    tokenRegistry: [],
    subjectTokens: [],
    nextToken: { image: 1, video: 1, audio: 1 },
    nextTake: 2,
    selectedTakeId: take.id,
    takes: [take],
    createdAt: CLOCK(),
    updatedAt: CLOCK(),
  } as BenchSession;
  return { session, take };
}

describe("production subject preparation (SPEC-036 R-23, R-25)", () => {
  it("prefills a shot from current script state and freezes filing provenance at dispatch", async () => {
    const { store } = await openWorld();
    const world = withVoiceSample(store.getBundle());
    const kit = world.referenceKits.find((candidate) => candidate.sheetId === "maren-kest")!;
    kit.looks ??= [];
    kit.looks.push({
      id: "look-storm-coat",
      file: "looks/storm-coat.png",
      kind: "costume",
      prompt: "Maren's storm coat",
      acceptedAt: CLOCK(),
      attachedTo: { kind: "scene", productionId: "saltlight", sceneId: "sc_04" },
    });
    const scene = world.productions
      .find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    shot.description = "@maren-kest and @bray-half-hitch listen without looking toward the water.";
    const brayVersion = world.sheets.find((sheet) => sheet.id === "bray-half-hitch")!.version;
    const locationVersion = world.sheets.find((sheet) => sheet.id === "the-vigil")!.version;
    const prepared = await prepareBenchSubject(world, {
      productionId: "saltlight",
      sceneId: "sc_04",
      subject: { kind: "shot", shotId: "sh_12" },
      settings: null,
      manifest: MANIFEST,
      sources: sourcesWithout("bray-half-hitch"),
    });
    assert.ok(prepared.ok);
    if (!prepared.ok) return;
    assert.equal(prepared.prefill.subject.kind, "shot");
    assert.match(prepared.prefill.title, /Saltlight.*Scene 4.*Shot 12/);
    assert.equal(prepared.prefill.composer.mode, "image");
    assert.equal(prepared.prefill.composer.params.kind, "image");
    assert.equal(prepared.prefill.composer.params.aspect, "16:9");
    assert.match(prepared.prefill.composer.brief, /Maren at the rail|maren-kest/i);
    const maren = prepared.prefill.references.find((reference) => reference.sheetId === "maren-kest");
    assert.equal(maren?.label, "Maren Kest · v5");
    assert.equal(maren?.sheetVersion, 5);
    assert.equal(prepared.prefill.references.some((reference) => reference.sheetId === "bray-half-hitch"), false);
    assert.equal(prepared.prefill.references.some((reference) => reference.sheetId === "the-vigil"), false);
    assert.deepEqual(prepared.prefill.subject.promptSheetVersions, {
      "maren-kest": 5,
      "bray-half-hitch": brayVersion,
      "the-vigil": locationVersion,
    });
    assert.equal(
      maren?.source.source === "world-file" ? maren.source.path : null,
      "references/maren-kest/looks/storm-coat.png",
      "the production-scoped attachment resolver chooses the current look",
    );

    store.getBundle().sheets.find((sheet) => sheet.id === "bray-half-hitch")!.version += 10;
    store.getBundle().sheets.find((sheet) => sheet.id === "the-vigil")!.version += 10;
    const session = {
      schemaVersion: 1,
      id: newId("sess"),
      ...prepared.prefill,
      tokenRegistry: prepared.prefill.references,
      subjectTokens: prepared.prefill.references.map((reference) => reference.token),
      nextToken: { image: 2, video: 1, audio: 1 },
      nextTake: 1,
      takes: [],
      createdAt: CLOCK(),
      updatedAt: CLOCK(),
    } as BenchSession;
    const plan = planBenchDispatch(session, store.getBundle(), MANIFEST, {
      worldId: store.worldId,
      requestId: "shot-dispatch",
      at: CLOCK(),
    });
    assert.ok(plan.ok);
    if (!plan.ok) return;
    const snapshot = plan.reserved[0]!.request;
    assert.equal(snapshot.filing?.kind, "shot");
    assert.equal(snapshot.filing?.kind === "shot" ? snapshot.filing.shotId : null, "sh_12");
    assert.equal(plan.inputs[0]!.productionId, "saltlight");
    assert.deepEqual(plan.inputs[0]!.params.productionWork, {
      productionId: "saltlight", sceneId: "sc_04", kind: "frame",
      shots: [{ shotId: "sh_12", durationSec: 1, takeId: snapshot.filing!.productionTakeId }],
    });
    assert.equal(snapshot.productionProvenance?.canonRevision, world.meta.canonRevision);
    assert.equal(snapshot.productionProvenance?.sheets["maren-kest"], 5);
    assert.equal(snapshot.productionProvenance?.sheets["bray-half-hitch"], brayVersion);
    assert.equal(snapshot.productionProvenance?.sheets["the-vigil"], locationVersion);
    // The scene it was made for, at the version it stood, so what it was sent can be named later (issue 3525).
    const madeFor = world.productions.find((production) => production.meta.id === "saltlight")!.scenes.find((scene) => scene.id === "sc_04")!;
    assert.deepEqual([snapshot.productionProvenance?.sceneId, snapshot.productionProvenance?.sceneVersion], ["sc_04", madeFor.version]);
    assert.match(String(plan.inputs[0]!.params.prompt), /Reference assets, by upload order:/);
    assert.match(String(plan.inputs[0]!.params.prompt), /Image 1: Maren Kest/);

    const square = {
      ...IMAGE_MODEL,
      id: "square-image",
      displayName: "Square Image",
      limits: { ...IMAGE_MODEL.limits, aspects: ["1:1"] },
    } satisfies ManifestModel;
    const incompatible = planBenchDispatch(
      { ...session, composer: { ...session.composer, model: square.id } },
      store.getBundle(),
      { ...MANIFEST, models: [square] },
      { worldId: store.worldId, requestId: "square-shot", at: CLOCK() },
    );
    assert.deepEqual(incompatible, { ok: false, reason: "Square Image cannot make the production aspect 16:9." });
  });

  it("keeps a provider-sized shot's composition intent without promising image dimensions", async () => {
    const { store } = await openWorld();
    const world = store.getBundle();
    const codex: ManifestModel = { ...IMAGE_MODEL, id: "codex-image", provider: "codex",
      displayName: "Codex Image", limits: { providerSelectedSize: true }, pricing: { kind: "included-plan" } };
    const manifest = { ...MANIFEST, models: [codex] };
    world.productions.find(p => p.meta.id === "saltlight")!.meta.models = { image: codex.id };
    const prepared = await prepareBenchSubject(world, { productionId: "saltlight", sceneId: "sc_04",
      subject: { kind: "shot", shotId: "sh_12" }, settings: null, manifest, sources: sourceReader });
    assert.ok(prepared.ok);
    const session = { id: newId("sess"), ...prepared.prefill, tokenRegistry: prepared.prefill.references,
      subjectTokens: prepared.prefill.references.map(r => r.token), nextTake: 1, takes: [] } as unknown as BenchSession;
    // References have their own existing tests; isolate shape admission here.
    session.composer.activeTokens = []; session.composer.keyframeTokens = []; session.composer.brief = "A rainy harbour.";
    const plan = () => planBenchDispatch(session, world, manifest, { worldId: world.meta.worldId, requestId: "provider-sized-shot", at: CLOCK() });
    const accepted = plan(); assert.ok(accepted.ok, accepted.ok ? undefined : accepted.reason);
    assert.match(String(accepted.inputs[0]!.params.prompt), /Compose for the production's 16:9 frame/);
    assert.equal(accepted.reserved[0]!.request.params.kind, "image");
    assert.equal(accepted.reserved[0]!.request.params.aspect, "16:9");
    assert.equal(accepted.reserved[0]!.request.filing?.kind, "shot");
    session.composer.params = { kind: "image", count: 1, aspect: "1:1" };
    assert.deepEqual(plan(), { ok: false, reason: "This shot must use the production aspect 16:9." });
    session.composer.params = { kind: "image", count: 1, aspect: "16:9", tier: "2K" };
    const sized = plan(); assert.ok(!sized.ok); assert.match(sized.reason, /Clear the requested size before/);
  });

  it("attaches a shot's filed storyboard frame and routes it as a start frame where supported", async () => {
    const { store } = await openWorld();
    const world = store.getBundle();
    const production = world.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const frameArtifactId = newId("ar");
    world.artifacts.push({
      id: frameArtifactId,
      kind: "image",
      file: "frame-sh_12.png",
      hash: "sha256:cafebabecafebabe",
      origin: { by: "user" },
      links: ["sh_12"],
      production: "saltlight",
      created: CLOCK(),
    });
    production.selections["sh_12"] = {
      ...production.selections["sh_12"],
      startFrameArtifactId: frameArtifactId,
      trimInSec: production.selections["sh_12"]?.trimInSec ?? 0,
    };

    const image = await prepareBenchSubject(world, {
      productionId: "saltlight",
      sceneId: "sc_04",
      subject: { kind: "shot", shotId: "sh_12" },
      settings: null,
      manifest: MANIFEST,
      sources: sourceReader,
    });
    assert.ok(image.ok);
    if (!image.ok) return;
    const imageFrame = image.prefill.references.find((reference) => reference.subjectRole === "board-frame");
    assert.ok(imageFrame);
    assert.deepEqual(imageFrame.source, {
      source: "artifact",
      artifactId: frameArtifactId,
      hash: "sha256:cafebabecafebabe",
    });
    assert.equal(imageFrame.label, "Shot 12 · storyboard frame");
    assert.equal(imageFrame.detail, "the storyboard frame for this shot");
    assert.equal(image.prefill.composer.activeTokens.includes(imageFrame.token), true);

    const firstFrameVideo = {
      ...VIDEO_MODEL,
      id: "first-frame-video",
      displayName: "First Frame Video",
      modes: {
        generate: { locked: [] },
        "first-frame": { route: "test/image-to-video", locked: ["aspect"] },
      },
    } satisfies ManifestModel;
    const video = await prepareBenchSubject(world, {
      productionId: "saltlight",
      sceneId: "sc_04",
      subject: { kind: "shot", shotId: "sh_12" },
      mode: "video",
      settings: null,
      manifest: { ...MANIFEST, models: [IMAGE_MODEL, firstFrameVideo] },
      sources: sourceReader,
    });
    assert.ok(video.ok);
    if (!video.ok) return;
    const videoFrame = video.prefill.references.find((reference) => reference.subjectRole === "board-frame");
    assert.ok(videoFrame);
    assert.deepEqual(video.prefill.composer.keyframeTokens, [videoFrame.token]);
    assert.deepEqual(video.prefill.composer.activeTokens, []);
  });

  it("prefills the current board as one exact-duration video and keeps unsupported audio visible", async () => {
    const { store } = await openWorld();
    const world = withVoiceSample(store.getBundle());
    const production = world.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const shots = orderedShots(scene);
    let prepared: Awaited<ReturnType<typeof prepareBenchSubject>> | null = null;
    for (let count = 1; count <= shots.length; count += 1) {
      const candidate = await prepareBenchSubject(world, {
        productionId: "saltlight",
        sceneId: "sc_04",
        subject: { kind: "board", memberShotIds: shots.slice(0, count).map((shot) => shot.id) },
        settings: null,
        manifest: MANIFEST,
        sources: sourceReader,
      });
      if (candidate.ok) {
        prepared = candidate;
        break;
      }
    }
    assert.ok(prepared?.ok, "a current first board is accepted by its ordered member identity");
    if (!prepared?.ok || prepared.prefill.subject.kind !== "board") return;
    const subject = prepared.prefill.subject;
    assert.equal(prepared.prefill.composer.mode, "video");
    assert.equal(prepared.prefill.composer.params.kind, "video");
    assert.equal(prepared.prefill.composer.params.durationSec, subject.durationSec);
    assert.equal(subject.durationSec, subject.members.reduce((total, member) => total + member.durationSec, 0));
    // A board opens here to be made as one clip, so its brief is the clip's: its shape, then a beat
    // a shot with its seconds. Shot 15 cites only the Saltmarket, so each beat says where it is
    // (issue 3152), and a line names who says it, because a clip of several shots has several faces.
    const brief = prepared.prefill.composer.brief;
    assert.match(brief, /^One continuous clip: [\d.]+s, 16:9, \d+ shots\. Cut between shots only at the boundaries given below, in that order\.\n\n/);
    assert.match(brief, /\[shot 12 · 4s\] [^[]*?(At The Vigil\. )?Maren Kest grips the rail/);
    assert.match(brief, /Maren Kest, vo: "the verse, under the water"/);
    assert.ok(!brief.includes("every cell"), "the still's words stay with the sheet of frames");
    const voice = prepared.prefill.references.find((reference) => reference.kind === "audio");
    assert.equal(voice?.label, "voice sample · @maren-kest");
    assert.equal(voice?.durationSec, 9);
    assert.equal(
      prepared.prefill.composer.activeTokens.includes(voice!.token),
      false,
      "the tile remains in the registry, and rides only inside the cast plan (issue 3381)",
    );

    const authored = "AUTHORED BOARD PROMPT — hold on Maren, then cross the lamps.";
    const boards = scene.boards ?? { splits: [], merges: [] };
    scene.boards = {
      ...boards,
      prompts: [{ members: subject.members.map((member) => member.shotId), text: authored }],
    };
    const rebuilt = await prepareBenchSubject(world, {
      productionId: "saltlight",
      sceneId: "sc_04",
      subject: { kind: "board", memberShotIds: subject.members.map((member) => member.shotId) },
      settings: null,
      manifest: MANIFEST,
      sources: sourceReader,
    });
    assert.ok(rebuilt.ok);
    if (rebuilt.ok) {
      assert.equal(rebuilt.prefill.composer.brief, authored);
      assert.deepEqual(rebuilt.prefill.subject.promptSheetVersions, {});
    }
  });

  it("carries a legacy accepted still into the board's visual references", async () => {
    const { store } = await openWorld();
    const world = store.getBundle();
    const production = world.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const shots = orderedShots(scene);
    const template = production.takes.find(
      (candidate) => (candidate.kind === "frame" || candidate.kind === "still") && candidate.media !== undefined,
    );
    assert.ok(template);
    const legacyId = newId("tk");
    production.takes.push({
      ...template!,
      id: legacyId,
      kind: "frame",
      coversShots: [shots[0]!.id],
      media: "legacy-frame.png",
    });
    production.selections[shots[0]!.id] = {
      ...production.selections[shots[0]!.id],
      acceptedTakeId: legacyId,
      trimInSec: 0,
      startFrameArtifactId: null,
      startFrameTakeId: null,
    };
    let prepared: Awaited<ReturnType<typeof prepareBenchSubject>> | null = null;
    for (let count = 1; count <= shots.length; count += 1) {
      const candidate = await prepareBenchSubject(world, {
        productionId: "saltlight",
        sceneId: "sc_04",
        subject: { kind: "board", memberShotIds: shots.slice(0, count).map((shot) => shot.id) },
        settings: null,
        manifest: MANIFEST,
        sources: sourceReader,
      });
      if (candidate.ok) {
        prepared = candidate;
        break;
      }
    }
    assert.ok(prepared?.ok);
    if (!prepared?.ok) return;
    const legacyFrame = prepared.prefill.references.find(
      (reference) =>
        reference.subjectRole === "board-frame" &&
        reference.source.source === "world-file" &&
        reference.source.path.includes(legacyId),
    );
    assert.equal(
      legacyFrame?.source.source === "world-file" ? legacyFrame.source.path : null,
      `productions/saltlight/takes/${legacyId}/legacy-frame.png`,
    );
  });

  it("keeps the id-less Bench subjectless after a production session was most recent", async () => {
    const { dir, store } = await openWorld();
    const prepared = await prepareBenchSubject(store.getBundle(), {
      productionId: "saltlight",
      sceneId: "sc_04",
      subject: { kind: "shot", shotId: "sh_12" },
      settings: null,
      manifest: MANIFEST,
      sources: sourceReader,
    });
    assert.ok(prepared.ok);
    if (!prepared.ok) return;
    const subjectId = newId("sess");
    await openSubjectBenchSession(dir, subjectId, CLOCK(), prepared.prefill);
    const ordinary = await openBenchSession(dir, CLOCK);
    assert.ok(ordinary);
    assert.equal(ordinary.session.subject, undefined);
    assert.notEqual(ordinary.session.id, subjectId);
  });

  it("packs board identity with the production's stranded route without selecting it for dispatch", async () => {
    const { store } = await openWorld();
    const world = store.getBundle();
    const production = world.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    production.meta.models = { ...production.meta.models, video: "stranded-long-video" };
    const stranded: ManifestModel = {
      ...VIDEO_MODEL,
      id: "stranded-long-video",
      limits: { ...VIDEO_MODEL.limits, maxDurationSec: 20, durations: { "20": "20" } },
    };
    const prepared = await prepareBenchSubject(world, {
      productionId: "saltlight",
      sceneId: "sc_04",
      subject: { kind: "board", memberShotIds: ["sh_12", "sh_13", "sh_14", "sh_15"] },
      settings: { models: { disabled: [stranded.id] } } as unknown as AppSettings,
      manifest: { ...MANIFEST, models: [IMAGE_MODEL, stranded] },
      sources: sourceReader,
    });

    assert.ok(prepared.ok);
    if (!prepared.ok) return;
    assert.equal(prepared.prefill.subject.kind, "board");
    assert.equal(prepared.prefill.composer.model, "", "a stranded route shapes the board but is not selected");
  });

  it("freezes current board timing and gives a rounded provider tail to the final segment", async () => {
    const { store } = await openWorld();
    const roundedVideo: ManifestModel = {
      ...VIDEO_MODEL,
      id: "rounded-video",
      limits: {
        ...VIDEO_MODEL.limits,
        maxReferenceDurationSec: 20,
        durations: { "20": "20" },
        durationWire: "number",
      },
    };
    const manifest = { ...MANIFEST, models: [IMAGE_MODEL, roundedVideo] };
    const world = store.getBundle();
    const prepared = await prepareBenchSubject(world, {
      productionId: "saltlight",
      sceneId: "sc_04",
      subject: { kind: "board", memberShotIds: ["sh_12", "sh_13", "sh_14", "sh_15"] },
      settings: null,
      manifest,
      sources: sourcesWithout("bray-half-hitch", "the-saltmarket"),
    });
    assert.ok(prepared.ok);
    if (!prepared.ok || prepared.prefill.subject.kind !== "board") return;
    assert.equal(prepared.prefill.subject.durationSec, 19.5);
    assert.equal(prepared.prefill.references.some((reference) => reference.sheetId === "bray-half-hitch"), false);
    assert.equal(prepared.prefill.references.some((reference) => reference.sheetId === "the-saltmarket"), false);
    const session = {
      schemaVersion: 1,
      id: newId("sess"),
      ...prepared.prefill,
      tokenRegistry: prepared.prefill.references,
      subjectTokens: prepared.prefill.references.map((reference) => reference.token),
      nextToken: { image: 3, audio: 1, video: 1 },
      nextTake: 1,
      takes: [],
      createdAt: CLOCK(),
      updatedAt: CLOCK(),
    } as BenchSession;
    const plan = planBenchDispatch(session, world, manifest, {
      worldId: store.worldId,
      requestId: "rounded-board",
      at: CLOCK(),
    });
    assert.ok(plan.ok);
    if (!plan.ok) return;
    for (const sheetId of ["maren-kest", "the-vigil", "bray-half-hitch", "the-saltmarket"]) {
      assert.equal(
        plan.reserved[0]!.request.productionProvenance?.sheets[sheetId],
        world.sheets.find((sheet) => sheet.id === sheetId)!.version,
      );
    }
    const filing = plan.reserved[0]!.request.filing;
    assert.equal(filing?.kind, "board");
    if (filing?.kind !== "board") return;
    assert.equal(filing.members.at(-1)?.endSec, 20);
    assert.equal((plan.inputs[0]!.params.duration as number), 20);
    const boardParams = session.composer.params;
    assert.equal(boardParams.kind, "video");
    if (boardParams.kind !== "video") return;

    const wrongAspect = planBenchDispatch(
      {
        ...session,
        composer: {
          ...session.composer,
          params: { ...boardParams, aspect: "9:16" },
        },
      },
      world,
      manifest,
      { worldId: store.worldId, requestId: "wrong-aspect", at: CLOCK() },
    );
    assert.deepEqual(wrongAspect, { ok: false, reason: "This board must use the production aspect 16:9." });
    const wrongDuration = planBenchDispatch(
      {
        ...session,
        composer: {
          ...session.composer,
          params: { ...boardParams, durationSec: 20 },
        },
      },
      world,
      manifest,
      { worldId: store.worldId, requestId: "wrong-duration", at: CLOCK() },
    );
    assert.deepEqual(wrongDuration, { ok: false, reason: "This board must keep its 19.5s authored duration." });
    const muted = planBenchDispatch(
      {
        ...session,
        composer: {
          ...session.composer,
          params: { ...boardParams, sound: false },
        },
      },
      world,
      manifest,
      { worldId: store.worldId, requestId: "muted-board", at: CLOCK() },
    );
    assert.deepEqual(muted, { ok: false, reason: "A board subject must keep sound on." });

    const split = structuredClone(world);
    const splitScene = split.productions
      .find((production) => production.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    splitScene.boards = {
      splits: ["sh_13"],
      merges: [],
    };
    assert.deepEqual(
      planBenchDispatch(session, split, manifest, {
        worldId: store.worldId,
        requestId: "split-board",
        at: CLOCK(),
      }),
      { ok: false, reason: "The board boundaries changed in this scene. Rebuild the session." },
    );

    const changed = structuredClone(world);
    const changedScene = changed.productions
      .find((production) => production.meta.id === "saltlight")!
      .scenes.find((scene) => scene.id === "sc_04")!;
    const changedShot = orderedShots(changedScene).find((shot) => shot.id === "sh_13")!;
    changedShot.durationSec = 7;
    const stale = planBenchDispatch(session, changed, manifest, {
      worldId: store.worldId,
      requestId: "stale-board",
      at: CLOCK(),
    });
    assert.deepEqual(stale, { ok: false, reason: "The board timing changed in this scene. Rebuild the session." });

    const balanced = structuredClone(world);
    const balancedShots = orderedShots(
      balanced.productions
        .find((production) => production.meta.id === "saltlight")!
        .scenes.find((candidate) => candidate.id === "sc_04")!,
    );
    balancedShots[0]!.durationSec = balancedShots[0]!.durationSec! + 0.5;
    balancedShots[1]!.durationSec = balancedShots[1]!.durationSec! - 0.5;
    const currentSubject = structuredClone(session.subject);
    assert.ok(currentSubject?.kind === "board");
    if (currentSubject?.kind !== "board") return;
    currentSubject.members[0]!.durationSec += 0.5;
    currentSubject.members[1]!.durationSec -= 0.5;
    const oldTake = {
      ...plan.reserved[0]!,
      status: "succeeded" as const,
      disposition: "open" as const,
    } as BenchTake;
    const staleRerun = planBenchDispatch(
      { ...session, subject: currentSubject, takes: [oldTake], nextTake: 2 },
      balanced,
      manifest,
      { worldId: store.worldId, requestId: "stale-board-rerun", at: CLOCK(), fromTake: oldTake },
    );
    assert.deepEqual(staleRerun, {
      ok: false,
      reason: "This take belongs to older production timing. Generate a current take instead.",
    });
  });

  it("refuses a board route whose provider default cannot promise its duration", async () => {
    const { store } = await openWorld();
    const model: ManifestModel = {
      ...VIDEO_MODEL,
      id: "default-duration-video",
      displayName: "Default Duration Video",
      limits: {
        maxPromptChars: 20_000,
        maxDurationSec: 20,
        aspects: ["16:9"],
        soundChoice: true,
      },
    };
    const world = store.getBundle();
    const prepared = await prepareBenchSubject(world, {
      productionId: "saltlight",
      sceneId: "sc_04",
      subject: { kind: "board", memberShotIds: ["sh_12", "sh_13", "sh_14", "sh_15"] },
      settings: null,
      manifest: { ...MANIFEST, models: [IMAGE_MODEL, model] },
      sources: sourceReader,
    });
    assert.ok(prepared.ok);
    if (!prepared.ok) return;
    const session = {
      schemaVersion: 1,
      id: newId("sess"),
      ...prepared.prefill,
      tokenRegistry: prepared.prefill.references,
      subjectTokens: prepared.prefill.references.map((reference) => reference.token),
      nextToken: { image: 3, audio: 1, video: 1 },
      nextTake: 1,
      takes: [],
      createdAt: CLOCK(),
      updatedAt: CLOCK(),
    } as BenchSession;

    assert.deepEqual(
      planBenchDispatch(session, world, { ...MANIFEST, models: [IMAGE_MODEL, model] }, {
        worldId: store.worldId,
        requestId: "default-duration-board",
        at: CLOCK(),
      }),
      { ok: false, reason: "Default Duration Video does not offer a fixed duration for this board." },
    );

    // A shot's clip is filed as covering the shot's length, so it is held to the same rule.
    const shotPrepared = await prepareBenchSubject(world, {
      productionId: "saltlight",
      sceneId: "sc_04",
      subject: { kind: "shot", shotId: "sh_12" },
      mode: "video",
      settings: null,
      manifest: { ...MANIFEST, models: [IMAGE_MODEL, model] },
      sources: sourceReader,
    });
    assert.ok(shotPrepared.ok);
    if (!shotPrepared.ok) return;
    const shotSession = {
      ...session,
      id: newId("sess"),
      ...shotPrepared.prefill,
      tokenRegistry: shotPrepared.prefill.references,
      subjectTokens: shotPrepared.prefill.references.map((reference) => reference.token),
    } as BenchSession;
    assert.deepEqual(
      planBenchDispatch(shotSession, world, { ...MANIFEST, models: [IMAGE_MODEL, model] }, {
        worldId: store.worldId,
        requestId: "default-duration-shot",
        at: CLOCK(),
      }),
      { ok: false, reason: "Default Duration Video does not offer a fixed duration for this shot." },
    );
  });

  it("recomputes subject riding lanes for the newly chosen model", async () => {
    const subject = {
      kind: "board" as const,
      productionId: "saltlight",
      productionTitle: "Saltlight",
      sceneId: "sc_04",
      sceneNumber: 4,
      sceneTitle: "The verse rises",
      letter: "A",
      durationSec: 10,
      aspect: "16:9",
      packing: { maxDurationSec: 20 },
      members: [
        { shotId: "sh_12", number: 12, title: "Maren at the rail", durationSec: 4 },
        { shotId: "sh_13", number: 13, title: "The lamps answer", durationSec: 6 },
      ],
    };
    const references = [
      {
        token: "Image 1",
        kind: "image" as const,
        source: { source: "artifact" as const, artifactId: newId("ar"), hash: "sha256:deadbeefdeadbeef" as const },
        subjectRole: "board-frame" as const,
      },
      {
        token: "Image 2",
        kind: "image" as const,
        source: { source: "artifact" as const, artifactId: newId("ar"), hash: "sha256:cafebabecafebabe" as const },
        subjectRole: "board-frame" as const,
      },
      {
        token: "Audio 1",
        kind: "audio" as const,
        source: { source: "world-file" as const, path: "references/maren/voice.wav", hash: "sha256:feedfacefeedface" as const },
        durationSec: 9,
        subjectRole: "audio" as const,
      },
    ];
    const framed = {
      ...VIDEO_MODEL,
      modes: {
        generate: { locked: [] },
        "first-and-last-frame": { route: "test/image-to-video", locked: ["aspect"] },
      },
    } satisfies ManifestModel;

    assert.deepEqual(subjectReferenceRouting(references, subject, framed), {
      activeTokens: [],
      keyframeTokens: ["Image 1", "Image 2"],
    });
    const scopedLook = {
      token: "Image 3",
      kind: "image" as const,
      source: {
        source: "world-file" as const,
        path: "references/maren-kest/looks/storm-coat.png",
        hash: "sha256:0123456789abcdef" as const,
      },
      sheetId: "maren-kest",
      sheetVersion: 5,
      subjectRole: "reference" as const,
    };
    assert.deepEqual(subjectReferenceRouting([scopedLook, ...references], subject, framed), {
      activeTokens: [],
      keyframeTokens: ["Image 1", "Image 2"],
    });
    assert.deepEqual(subjectReferenceRouting(references, subject, VIDEO_MODEL), {
      activeTokens: [],
      keyframeTokens: ["Image 1", "Image 2"],
    });
    const userFrame = {
      token: "Image 4",
      kind: "image" as const,
      source: {
        source: "artifact" as const,
        artifactId: newId("ar"),
        hash: "sha256:abcdefabcdefabcd" as const,
      },
    };
    const session = {
      schemaVersion: 1,
      id: newId("sess"),
      subject,
      title: "Board reference routing",
      composer: {
        mode: "video",
        provider: framed.provider,
        model: framed.id,
        params: { kind: "video", durationSec: 10, aspect: "16:9", sound: true },
        brief: "One pass.",
        activeTokens: ["Image 3"],
        keyframeTokens: ["Image 4"],
      },
      tokenRegistry: [scopedLook, userFrame],
      subjectTokens: ["Image 3"],
      nextToken: { image: 5, audio: 1, video: 1 },
      nextTake: 1,
      takes: [],
      createdAt: CLOCK(),
      updatedAt: CLOCK(),
    } as BenchSession;
    assert.deepEqual(subjectSessionReferenceRouting(session, framed), {
      activeTokens: ["Image 3"],
      keyframeTokens: ["Image 4"],
    });
  });

  /*
   * A speaker's voice tile is the sample the cast plan sends (issue 3381), so no route takes it as a
   * loose reference, even one with room for audio: Wan 3.0 refused it, and Seedance and H3 heard it
   * twice. A session that let it ride before loses it from the lane on the next reroute, while a
   * file the person attached keeps its place.
   */
  it("routes a speaker's voice tile into neither lane, on any route", () => {
    const subject = {
      kind: "board" as const, productionId: "saltlight", productionTitle: "Saltlight", sceneId: "sc_04", sceneNumber: 4,
      sceneTitle: "The verse rises", letter: "A", durationSec: 10, aspect: "16:9", packing: { maxDurationSec: 20 },
      members: [
        { shotId: "sh_12", number: 12, title: "Maren at the rail", durationSec: 4 },
        { shotId: "sh_13", number: 13, title: "The lamps answer", durationSec: 6 },
      ],
    };
    const maren = {
      token: "Image 1", kind: "image" as const, sheetId: "maren-kest", sheetVersion: 4, subjectRole: "reference" as const,
      source: { source: "world-file" as const, path: "references/maren-kest/model-sheet-v4.png", hash: "sha256:deadbeefdeadbeef" as const },
    };
    const voice = {
      token: "Audio 1", kind: "audio" as const, sheetId: "maren-kest", sheetVersion: 4, durationSec: 9, subjectRole: "audio" as const,
      source: { source: "world-file" as const, path: "references/maren-kest/voice/sample.wav", hash: "sha256:feedfacefeedface" as const },
    };
    const hears = { ...VIDEO_MODEL, accepts: { ...VIDEO_MODEL.accepts, referenceAudio: 2 } } satisfies ManifestModel;
    for (const model of [hears, { ...hears, provider: "higgsfield" as const, id: "wan3_0" }, { ...hears, id: "seedance-2.0" }]) {
      assert.deepEqual(subjectReferenceRouting([maren, voice], subject, model), { activeTokens: ["Image 1"], keyframeTokens: [] }, model.id);
    }
    const loose = {
      token: "Audio 2", kind: "audio" as const, durationSec: 4,
      source: { source: "artifact" as const, artifactId: newId("ar"), hash: "sha256:0123456789abcdef" as const },
    };
    const session = {
      schemaVersion: 1, id: newId("sess"), subject, title: "Board A",
      composer: { mode: "video", provider: hears.provider, model: hears.id, params: { kind: "video", durationSec: 10, aspect: "16:9", sound: true },
        brief: "One pass.", activeTokens: ["Image 1", "Audio 1", "Audio 2"], keyframeTokens: [] },
      tokenRegistry: [maren, voice, loose], subjectTokens: ["Image 1", "Audio 1"], nextToken: { image: 2, audio: 3, video: 1 },
      nextTake: 1, takes: [], createdAt: CLOCK(), updatedAt: CLOCK(),
    } as BenchSession;
    assert.deepEqual(subjectSessionReferenceRouting(session, hears), { activeTokens: ["Image 1", "Audio 2"], keyframeTokens: [] });
  });
});

describe("the Stage's handoff to the bench", () => {
  it("rides the scene's location plate as Image 1 and cites it by its name (issue 1818)", async () => {
    const { store } = await openWorld();
    const world = store.getBundle();
    const production = world.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    world.artifacts.push({ id: "ar_01J8G0000000000000000000A4", kind: "image", file: "lobby-plate.png", hash: "sha256:aaaabbbbccccdddd", origin: { by: "user" }, links: [], created: CLOCK() });
    shot.staging = {
      version: 1, cast: [{ sheetId: "maren-kest", x: 0, z: 0 }], sets: [],
      keys: [{ t: 0, p: [0, 1.55, 3], l: [0, 1.25, 0] }, { t: 4, p: [0, 1.55, 1.8], l: [0, 1.25, 0] }],
    };
    scene.blocking = { version: 1, cast: [{ sheetId: "maren-kest", x: 0, z: 0 }], sets: [],
      plate: { source: { source: "artifact", artifactId: "ar_01J8G0000000000000000000A4", hash: "sha256:aaaabbbbccccdddd" }, label: "Lobby", shotId: "sh_12" } };
    const prepare = () => prepareBenchSubject(world, {
      productionId: "saltlight", sceneId: "sc_04", subject: { kind: "shot", shotId: "sh_12" },
      mode: "video", settings: null, manifest: MANIFEST, sources: sourceReader,
    });
    const video = await prepare();
    assert.ok(video.ok);
    if (!video.ok) return;
    const [plate, maren] = video.prefill.references.filter((reference) => reference.kind === "image");
    assert.equal(plate?.token, "Image 1");
    assert.equal(plate?.label, "Lobby · plate");
    assert.deepEqual(plate?.source, { source: "artifact", artifactId: "ar_01J8G0000000000000000000A4", hash: "sha256:aaaabbbbccccdddd" });
    assert.equal(maren?.token, "Image 2", "the cast follows the place");
    assert.match(video.prefill.composer.brief, /^References: @Image 1 the lobby · @Image 2 Maren Kest\.$/m);

    scene.blocking.plate!.rides = false;
    const off = await prepare();
    assert.ok(off.ok);
    if (!off.ok) return;
    assert.equal(off.prefill.references.some((reference) => reference.label === "Lobby · plate"), false, "a plate set to Off does not ride");
    assert.equal(off.prefill.references.find((reference) => reference.kind === "image")?.token, "Image 1");
  });

  it("sends the plate and the cast's pictures as images and the playblast as video, never a Stage still (turn 231, issue 1897)", async () => {
    const { store } = await openWorld();
    const world = store.getBundle();
    const production = world.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    shot.description = "@maren-kest grips the rail. @bray-half-hitch comes up the stair behind her.";
    // The fixture's Bray has a picture but no kit; give him Maren's, so both of the cast have a primary.
    const bray = world.sheets.find((sheet) => sheet.id === "bray-half-hitch")!;
    const kit = structuredClone(world.referenceKits.find((candidate) => candidate.sheetId === "maren-kest")!);
    world.referenceKits.push({ ...kit, sheetId: "bray-half-hitch", ...(kit.mainPhoto ? { mainPhoto: { ...kit.mainPhoto, sheetVersion: bray.version } } : {}) });
    const image = (id: string, file: string) => world.artifacts.push({ id: id as never, kind: "image", file, hash: "sha256:aaaabbbbccccdddd", origin: { by: "user" }, links: ["sh_12"], production: "saltlight", created: CLOCK() });
    image("ar_01J8G0000000000000000000B1", "lobby-plate.png");
    world.artifacts.push({ id: "ar_01J8G0000000000000000000B2" as never, kind: "video", file: "playblast.mp4", hash: "sha256:0123456789abcdef", origin: { by: "user" }, links: ["sh_12"], production: "saltlight", mediaInfo: { durationSec: 4, hasAudio: false }, created: CLOCK() });
    // Every still the Stage files beside its playblast: the opening, the last frame, a key and the overview.
    const stills = ["ar_01J8G0000000000000000000B3", "ar_01J8G0000000000000000000B4", "ar_01J8G0000000000000000000B5", "ar_01J8G0000000000000000000B6"];
    stills.forEach((id, index) => image(id, `stage-still-${index}.png`));
    scene.blocking = {
      version: 1, cast: [{ sheetId: "maren-kest", x: 0, z: 0 }, { sheetId: "bray-half-hitch", x: 1.5, z: -2 }], sets: [],
      plate: { source: { source: "artifact", artifactId: "ar_01J8G0000000000000000000B1", hash: "sha256:aaaabbbbccccdddd" }, label: "Lobby", shotId: "sh_12" },
    };
    shot.staging = {
      version: 2,
      keys: [{ t: 0, p: [0, 1.55, 3], l: [0, 1.25, 0] }, { t: 4, p: [0, 1.55, 1.8], l: [0, 1.25, 0] }],
      playblast: {
        evaluatorVersion: 2, artifactId: "ar_01J8G0000000000000000000B2", openingFrameArtifactId: stills[0] as never, version: 2, blocking: { owner: "scene", version: 1 },
        referenceFrames: [
          { kind: "last", at: 4, artifactId: stills[1] as never },
          { kind: "key", at: 2, artifactId: stills[2] as never },
          { kind: "overview", at: 0, artifactId: stills[3] as never },
        ],
      },
    };
    const video = await prepareBenchSubject(world, {
      productionId: "saltlight", sceneId: "sc_04", subject: { kind: "shot", shotId: "sh_12" },
      mode: "video", settings: null, manifest: MANIFEST, sources: sourceReader,
    });
    assert.ok(video.ok);
    if (!video.ok) return;
    const { references } = video.prefill;
    assert.deepEqual(references.filter((reference) => reference.kind === "image").map((reference) => [reference.token, reference.label]), [
      ["Image 1", "Lobby · plate"],
      ["Image 2", `${world.sheets.find((sheet) => sheet.id === "maren-kest")!.name} · v${world.sheets.find((sheet) => sheet.id === "maren-kest")!.version}`],
      ["Image 3", `${world.sheets.find((sheet) => sheet.id === "bray-half-hitch")!.name} · v${world.sheets.find((sheet) => sheet.id === "bray-half-hitch")!.version}`],
    ], "Image 1 is the plate, Images 2 and 3 the cast, as 229h numbers them");
    const playblast = references.find((reference) => reference.kind === "video");
    assert.equal(playblast?.token, "Video 1");
    assert.deepEqual(playblast?.source, { source: "artifact", artifactId: "ar_01J8G0000000000000000000B2", hash: "sha256:0123456789abcdef" });
    for (const still of stills) {
      assert.equal(references.some((reference) => reference.source.source === "artifact" && reference.source.artifactId === still), false, `no greybox still rides (${still})`);
    }
    assert.equal(references.some((reference) => reference.subjectRole === "board-frame"), false, "nothing stands in as the opening frame");
    assert.match(video.prefill.composer.brief, /^References: @Image 1 the lobby · @Image 2 Maren Kest · @Image 3 Bray Half-Hitch\.$/m);
    // Where the route carries the video, the citations number it after the pictures and follow it.
    const session = { subject: video.prefill.subject, subjectTokens: references.map((reference) => reference.token), tokenRegistry: references } as unknown as Parameters<typeof subjectRoutedBrief>[0];
    const nameOf = (sheetId: string) => world.sheets.find((sheet) => sheet.id === sheetId)?.name ?? sheetId;
    const withVideo = subjectRoutedBrief(session, [...video.prefill.composer.activeTokens, playblast!.token], video.prefill.composer, nameOf);
    assert.match(withVideo, /^References: @Image 1 the lobby · @Image 2 Maren Kest · @Image 3 Bray Half-Hitch · @Video 1 the blockout\.$/m);
  });

  it("opens a staged shot in video mode with the cast as its images and its move written as beats", async () => {
    const { store } = await openWorld();
    const world = store.getBundle();
    const production = world.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    world.artifacts.push({
      id: "ar_01J8G0000000000000000000A1",
      kind: "video",
      file: "playblast.webm",
      hash: "sha256:0123456789abcdef",
      origin: { by: "user" },
      links: ["sh_12"],
      production: "saltlight",
      mediaInfo: { durationSec: 4, hasAudio: false },
      created: CLOCK(),
    });
    world.artifacts.push({
      id: "ar_01J8G0000000000000000000A2",
      kind: "image",
      file: "stage-opening.png",
      hash: "sha256:fedcba9876543210",
      origin: { by: "user" },
      links: ["sh_12"],
      production: "saltlight",
      created: CLOCK(),
    });
    world.artifacts.push({
      id: "ar_01J8G0000000000000000000A3",
      kind: "image",
      file: "storyboard-frame.png",
      hash: "sha256:abcdefabcdefabcd",
      origin: { by: "user" },
      links: ["sh_12"],
      production: "saltlight",
      created: CLOCK(),
    });
    production.selections[shot.id] = {
      ...production.selections[shot.id],
      startFrameArtifactId: "ar_01J8G0000000000000000000A3",
      trimInSec: production.selections[shot.id]?.trimInSec ?? 0,
    };
    shot.staging = {
      version: 2,
      cast: [{ sheetId: "maren-kest", x: 0, z: 0 }],
      sets: [],
      keys: [
        { t: 0, p: [0, 1.55, 3], l: [0, 1.25, 0], anchor: "maren-kest", track: "maren-kest" },
        { t: 4, p: [0, 1.55, 1.8], l: [0, 1.25, 0], anchor: "maren-kest", track: "maren-kest" },
      ],
      playblast: {
        evaluatorVersion: 2,
        artifactId: "ar_01J8G0000000000000000000A1",
        openingFrameArtifactId: "ar_01J8G0000000000000000000A2",
        version: 2,
      },
    };

    const video = await prepareBenchSubject(world, {
      productionId: "saltlight",
      sceneId: "sc_04",
      subject: { kind: "shot", shotId: "sh_12" },
      mode: "video",
      settings: null,
      manifest: MANIFEST,
      sources: sourceReader,
    });
    assert.ok(video.ok);
    if (!video.ok) return;
    assert.equal(video.prefill.composer.mode, "video");
    assert.equal(video.prefill.composer.params.kind, "video");
    assert.equal(video.prefill.composer.params.durationSec, 4);
    const playblast = video.prefill.references.find((reference) => reference.kind === "video");
    assert.equal(playblast?.label, "Staging · Playblast v2");
    assert.equal(playblast?.detail, "2 keys · dolly");
    assert.equal(playblast?.durationSec, 4);
    assert.equal(playblast?.ride, "when-supported");
    assert.deepEqual(playblast?.source, { source: "artifact", artifactId: "ar_01J8G0000000000000000000A1", hash: "sha256:0123456789abcdef" });
    // The Stage's opening still is a grey mannequin and does not ride (turn 231, issue 1897); a
    // current blockout still stands for the composition, so the storyboard frame stays out too.
    assert.equal(video.prefill.references.some((reference) => reference.label?.includes("opening frame")), false);
    assert.equal(video.prefill.references.some((reference) => reference.source.source === "artifact" && reference.source.artifactId === "ar_01J8G0000000000000000000A2"), false, "no Stage still rides as an image");
    assert.equal(video.prefill.references.some((reference) => reference.source.source === "artifact" && reference.source.artifactId === "ar_01J8G0000000000000000000A3"), false, "the blockout replaces the storyboard frame for this handoff");
    assert.deepEqual(video.prefill.references.filter((reference) => reference.kind === "image").map((reference) => reference.sheetId), ["maren-kest"]);
    // The blockout is written for the video model (issue 1817): the references it can see, then
    // the camera in a camera operator's words — a figure that holds still faces the lens, so a
    // camera out along +Z is in front of her — then the action, with no coordinates anywhere.
    assert.match(video.prefill.composer.brief, /^References: @Image 1 Maren Kest\.$/m);
    assert.match(video.prefill.composer.brief, /^0\.0–4\.0 s · Medium on Maren Kest, from the front, eye level, dolly, ending close-up\.$/m);
    assert.match(video.prefill.composer.brief, /^0\.0–4\.0 s · Maren Kest stands\.$/m);
    assert.doesNotMatch(video.prefill.composer.brief, /\(-?\d+\.\d+, -?\d+\.\d+|world space|\dm (?:in front|behind|high)/);
    // This test route takes images but no video; the tile remains inactive, so nothing cites it
    // (a cited reference that does not ride is refused at dispatch), while Follow is still offered.
    assert.equal(video.prefill.composer.activeTokens.includes(playblast!.token), false);
    assert.doesNotMatch(video.prefill.composer.brief, /@Video 1/);
    assert.equal(video.prefill.composer.params.kind === "video" ? video.prefill.composer.params.follow : null, "camera-action");
    // A switch to a route that carries the playblast rewrites the Stage's lines for what rides then
    // (issue 1817): the video is cited and followed. Switching back takes both out again.
    const session = {
      subject: video.prefill.subject,
      subjectTokens: video.prefill.references.map((reference) => reference.token),
      tokenRegistry: video.prefill.references,
    } as unknown as Parameters<typeof subjectRoutedBrief>[0];
    const nameOf = (sheetId: string) => world.sheets.find((sheet) => sheet.id === sheetId)?.name ?? sheetId;
    const withVideo = subjectRoutedBrief(session, [...video.prefill.composer.activeTokens, playblast!.token], video.prefill.composer, nameOf);
    assert.match(withVideo, /^References: @Image 1 Maren Kest · @Video 1 the blockout\.$/m);
    assert.equal(withVideo.split("\n").at(-1), "Follow @Video 1 precisely for camera position, movement, timing and blocking.");
    assert.equal(subjectRoutedBrief(session, video.prefill.composer.activeTokens, { ...video.prefill.composer, brief: withVideo }, nameOf), video.prefill.composer.brief);

    delete shot.staging.playblast!.evaluatorVersion;
    const legacy = await prepareBenchSubject(world, {
      productionId: "saltlight", sceneId: "sc_04", subject: { kind: "shot", shotId: "sh_12" },
      mode: "video", settings: null, manifest: MANIFEST, sources: sourceReader,
    });
    assert.ok(legacy.ok);
    if (!legacy.ok) return;
    assert.equal(legacy.prefill.references.some(reference => reference.label?.startsWith("Staging")), false,
      "a playblast from the previous evaluator must be re-exported before Bench admits it (#1128)");
    shot.staging.playblast!.evaluatorVersion = 2;

    const stagedFigure = shot.staging.cast?.[0];
    assert.ok(stagedFigure);
    stagedFigure.to = [20, 0];
    const implausible = await prepareBenchSubject(world, {
      productionId: "saltlight",
      sceneId: "sc_04",
      subject: { kind: "shot", shotId: "sh_12" },
      mode: "video",
      settings: null,
      manifest: MANIFEST,
      sources: sourceReader,
    });
    assert.ok(implausible.ok);
    if (!implausible.ok) return;
    assert.match(implausible.prefill.composer.brief, /20\.0m in 4\.0s · 5\.00m\/s · too fast for a walk/);
    assert.doesNotMatch(implausible.prefill.composer.brief, /Maren Kest walks/);
    assert.match(implausible.prefill.composer.brief, /Maren Kest moves/, "a path no one could walk is not called a walk (R-34)");

    shot.staging.playblast = { ...shot.staging.playblast!, version: 1 };
    const stale = await prepareBenchSubject(world, {
      productionId: "saltlight",
      sceneId: "sc_04",
      subject: { kind: "shot", shotId: "sh_12" },
      mode: "video",
      settings: null,
      manifest: MANIFEST,
      sources: sourceReader,
    });
    assert.ok(stale.ok);
    if (!stale.ok) return;
    assert.equal(stale.prefill.references.some((reference) => reference.label?.includes("opening frame")), false);
    assert.equal(stale.prefill.references.some((reference) => reference.kind === "video"), false);

    // The ordinary handoff is a still, and a still has no move to describe.
    const image = await prepareBenchSubject(world, {
      productionId: "saltlight",
      sceneId: "sc_04",
      subject: { kind: "shot", shotId: "sh_12" },
      settings: null,
      manifest: MANIFEST,
      sources: sourceReader,
    });
    assert.ok(image.ok);
    if (!image.ok) return;
    assert.equal(image.prefill.composer.mode, "image");
    assert.equal(image.prefill.references.some((reference) => reference.kind === "video"), false);
    assert.equal(image.prefill.references.some((reference) => reference.label?.includes("opening frame")), false);
    assert.equal(image.prefill.references.some((reference) => reference.source.source === "artifact" && reference.source.artifactId === "ar_01J8G0000000000000000000A3"), true);
    assert.doesNotMatch(image.prefill.composer.brief, /Camera move/);
  });

  it("dispatches a shot's clip as a board of one and files it onto the shot's clip slot", async () => {
    const { dir, store } = await openWorld();
    const world = store.getBundle();
    const prepared = await prepareBenchSubject(world, {
      productionId: "saltlight",
      sceneId: "sc_04",
      subject: { kind: "shot", shotId: "sh_12" },
      mode: "video",
      settings: null,
      manifest: MANIFEST,
      sources: sourceReader,
    });
    assert.ok(prepared.ok);
    if (!prepared.ok) return;
    const session = {
      schemaVersion: 1,
      id: newId("sess"),
      ...prepared.prefill,
      tokenRegistry: prepared.prefill.references,
      subjectTokens: prepared.prefill.references.map((reference) => reference.token),
      nextToken: { image: 2, video: 1, audio: 1 },
      nextTake: 1,
      takes: [],
      createdAt: CLOCK(),
      updatedAt: CLOCK(),
    } as BenchSession;
    const plan = planBenchDispatch(session, store.getBundle(), MANIFEST, {
      worldId: store.worldId,
      requestId: "shot-clip-dispatch",
      at: CLOCK(),
    });
    assert.ok(plan.ok, plan.ok ? "" : plan.reason);
    if (!plan.ok) return;
    const snapshot = plan.reserved[0]!.request;
    assert.equal(snapshot.mode, "video");
    assert.equal(snapshot.filing?.kind, "board", "a shot's clip files like a board of one");
    if (snapshot.filing?.kind !== "board") return;
    assert.deepEqual(
      snapshot.filing.members.map((member) => [member.shotId, member.startSec, member.endSec]),
      [["sh_12", 0, 4]],
    );

    // The same rules a board is held to: a longer clip than the shot is refused before spend.
    const stretched = planBenchDispatch(
      { ...session, composer: { ...session.composer, params: { kind: "video", aspect: "16:9", durationSec: 6, sound: true } } },
      store.getBundle(),
      MANIFEST,
      { worldId: store.worldId, requestId: "shot-clip-long", at: CLOCK() },
    );
    assert.equal(stretched.ok, false);
    if (!stretched.ok) assert.match(stretched.reason, /authored duration/);

    const takeId = newId("tk") as BenchTake["id"];
    const { session: filingSession, take } = sessionWithTake({
      subject: session.subject,
      takeId,
      request: snapshot,
      media: "take.mp4",
      cost: { estimatedMicroUsd: 100_000, actualMicroUsd: null },
    });
    await mkdir(join(dir, sessionMediaDir(filingSession.id, take.id)), { recursive: true });
    await writeFile(join(dir, sessionMediaDir(filingSession.id, take.id), take.media!.file), "clip bytes");
    await writeFile(join(dir, sessionMediaDir(filingSession.id, take.id), "frame.png"), "poster bytes");
    const filed = await fileBenchSubjectTake(store, filingSession, take);
    const production = store.getBundle().productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const parentId = snapshot.filing.productionTakeId;
    const childId = snapshot.filing.members[0]!.takeId;
    const parent = production.takes.find((candidate) => candidate.id === parentId)!;
    const child = production.takes.find((candidate) => candidate.id === childId)!;
    assert.equal(parent.kind, "clip");
    assert.deepEqual([...parent.coversShots], ["sh_12"]);
    assert.equal(child.kind, "clip");
    assert.deepEqual(child.segment, { passTakeId: parent.id, inSec: 0, outSec: 4 });
    assert.equal(production.selections["sh_12"]?.acceptedTakeId, child.id, "the shot selects its own segment, never the parent");
    assert.deepEqual(filed.affectedShotIds, ["sh_12"]);
  });
});

describe("subject Accept filing (SPEC-036 R-24)", () => {
  it("files the original still when PNG conversion produces no output", async () => {
    const { dir, store } = await openWorld();
    const takeId = newId("tk") as BenchTake["id"];
    const productionTakeId = newId("tk");
    const artifactId = newId("ar");
    const referencedTakeId = newId("tk") as BenchTake["id"];
    const { session, take } = sessionWithTake({
      subject: {
        kind: "shot",
        productionId: "saltlight",
        productionTitle: "Saltlight",
        sceneId: "sc_04",
        sceneNumber: 4,
        sceneTitle: "The verse rises",
        shotId: "sh_13",
        shotNumber: 13,
        shotTitle: "The lamps answer",
        durationSec: 6,
        aspect: "16:9",
      },
      takeId,
      request: {
        mode: "image",
        brief: "The lamps answer.",
        references: [
          {
            token: "Image 1",
            kind: "image",
            source: { source: "take", takeId: referencedTakeId, hash: "sha256:0123456789abcdef" },
          },
        ],
        keyframes: [],
        provider: "fal",
        model: "test-image",
        params: { kind: "image", count: 1, aspect: "16:9" },
        productionProvenance: { canonRevision: store.getBundle().meta.canonRevision, sheets: {} },
        recipeVersion: 3,
        filing: {
          kind: "shot",
          productionId: "saltlight",
          sceneId: "sc_04",
          shotId: "sh_13",
          productionTakeId,
          frameArtifactId: artifactId,
        },
      },
      media: "take.jpg",
      cost: { estimatedMicroUsd: 60_000, actualMicroUsd: 58_000, actualSource: "provider-reported" },
    });
    const referencedTake = {
      ...take,
      id: referencedTakeId,
      n: 2,
      requestId: "referenced-bench-take",
      request: { ...take.request, references: [] },
      media: { file: "reference.png", hash: "sha256:0123456789abcdef" },
    } as BenchTake;
    session.takes.push(referencedTake);
    session.nextTake = 3;
    const source = join(dir, sessionMediaDir(session.id, take.id), take.media!.file);
    const referenceSource = join(
      dir,
      sessionMediaDir(session.id, referencedTake.id),
      referencedTake.media!.file,
    );
    await mkdir(join(dir, sessionMediaDir(session.id, take.id)), { recursive: true });
    await mkdir(join(dir, sessionMediaDir(session.id, referencedTake.id)), { recursive: true });
    await writeFile(source, "still bytes");
    await writeFile(referenceSource, "reference bytes");

    const first = await fileBenchSubjectTake(store, session, take, {
      toPng: { write: async () => ({ ok: true }) },
    });
    const production = store.getBundle().productions.find((candidate) => candidate.meta.id === "saltlight")!;
    assert.equal(first.artifactId, artifactId);
    assert.equal(production.selections["sh_13"]?.startFrameArtifactId, artifactId);
    assert.equal(production.selections["sh_13"]?.startFrameTakeId, null);
    const filedTake = production.takes.find((candidate) => candidate.id === productionTakeId)!;
    assert.equal(filedTake.kind, "frame");
    assert.equal(filedTake.provenance.recipeVersion, 3);
    assert.equal(filedTake.references.some((reference) => reference.startsWith(".sessions/")), false);
    assert.equal(await readFile(join(dir, filedTake.references[0]!), "utf8"), "reference bytes");
    const artifact = store.getBundle().artifacts.find((candidate) => candidate.id === artifactId);
    assert.ok(artifact);
    assert.equal(artifact.production, "saltlight");
    assert.match(artifact.file, /\.jpg$/);
    assert.equal(await readFile(join(dir, "artifacts", artifact.file), "utf8"), "still bytes");
    assert.equal(await readFile(source, "utf8"), "still bytes", "Accept copies; the Bench source survives");

    const retried = await fileBenchSubjectTake(store, session, take);
    assert.deepEqual(retried.productionTakeIds, first.productionTakeIds);
    const reloaded = store.getBundle().productions.find((candidate) => candidate.meta.id === "saltlight")!;
    assert.equal(reloaded.takes.filter((candidate) => candidate.id === productionTakeId).length, 1);
    assert.equal(reloaded.reviews.filter((decision) => decision.takeId === productionTakeId).length, 1);
  });

  it("keeps one board parent but selects one proportional segment take per member", async () => {
    const { dir, store } = await openWorld();
    const takeId = newId("tk") as BenchTake["id"];
    const parentId = newId("tk");
    const firstId = newId("tk");
    const secondId = newId("tk");
    const { session, take } = sessionWithTake({
      subject: {
        kind: "board",
        productionId: "saltlight",
        productionTitle: "Saltlight",
        sceneId: "sc_04",
        sceneNumber: 4,
        sceneTitle: "The verse rises",
        letter: "A",
        durationSec: 10,
        aspect: "16:9",
        packing: { maxDurationSec: 10 },
        members: [
          { shotId: "sh_12", number: 12, title: "Maren at the rail", durationSec: 4 },
          { shotId: "sh_13", number: 13, title: "The lamps answer", durationSec: 6 },
        ],
      },
      takeId,
      request: {
        mode: "video",
        brief: "One pass across two beats.",
        references: [],
        keyframes: [],
        provider: "fal",
        model: "test-video",
        params: { kind: "video", aspect: "16:9", durationSec: 10, sound: true },
        productionProvenance: { canonRevision: store.getBundle().meta.canonRevision, sheets: {} },
        filing: {
          kind: "board",
          productionId: "saltlight",
          sceneId: "sc_04",
          productionTakeId: parentId,
          members: [
            { shotId: "sh_12", number: 12, startSec: 0, endSec: 4, takeId: firstId },
            { shotId: "sh_13", number: 13, startSec: 4, endSec: 10, takeId: secondId },
          ],
        },
      },
      media: "take.mp4",
      cost: { estimatedMicroUsd: 100_000, actualMicroUsd: null },
    });
    const source = join(dir, sessionMediaDir(session.id, take.id), take.media!.file);
    await mkdir(join(dir, sessionMediaDir(session.id, take.id)), { recursive: true });
    await writeFile(source, "video bytes");
    await writeFile(join(dir, sessionMediaDir(session.id, take.id), "frame.png"), "poster bytes");

    const currentScene = store
      .getBundle()
      .productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    const originalBoards = structuredClone(currentScene.boards);
    currentScene.boards = { splits: ["sh_13"], merges: [] };
    await assert.rejects(
      () => fileBenchSubjectTake(store, session, take),
      /board boundaries changed/,
      "Accept revalidates the bands' current board identity",
    );
    const timingScene = store
      .getBundle()
      .productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    timingScene.boards = originalBoards;
    const currentMembers = orderedShots(timingScene).filter((shot) => shot.id === "sh_12" || shot.id === "sh_13");
    currentMembers[0]!.durationSec = 5;
    currentMembers[1]!.durationSec = 5;
    await assert.rejects(
      () => fileBenchSubjectTake(store, session, take),
      /board timing changed/,
      "Accept revalidates each boundary even when the total remains 10s",
    );
    if (session.subject?.kind !== "board") throw new Error("expected a board subject");
    session.subject = {
      ...session.subject,
      members: [
        { ...session.subject.members[0]!, durationSec: 5 },
        { ...session.subject.members[1]!, durationSec: 5 },
      ],
    };
    const rebuiltMembers = orderedShots(
      store
        .getBundle()
        .productions.find((candidate) => candidate.meta.id === "saltlight")!
        .scenes.find((candidate) => candidate.id === "sc_04")!,
    ).filter((shot) => shot.id === "sh_12" || shot.id === "sh_13");
    rebuiltMembers[0]!.durationSec = 5;
    rebuiltMembers[1]!.durationSec = 5;
    await assert.rejects(
      () => fileBenchSubjectTake(store, session, take),
      /older board timing/,
      "Accept refuses an old take after Rebuild made the session itself current",
    );
    currentMembers[0]!.durationSec = 4;
    currentMembers[1]!.durationSec = 6;
    session.subject = {
      ...session.subject,
      members: [
        { ...session.subject.members[0]!, durationSec: 4 },
        { ...session.subject.members[1]!, durationSec: 6 },
      ],
    };

    const extractions: Array<{ input: string; atSec: number | null }> = [];
    const filed = await fileBenchSubjectTake(store, session, take, {
      toPng: {
        write: async (input, output, atSec) => {
          extractions.push({ input, atSec });
          await writeFile(output, "boundary bytes");
          return { ok: true };
        },
      },
    });
    const production = store.getBundle().productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const parent = production.takes.find((candidate) => candidate.id === parentId)!;
    const first = production.takes.find((candidate) => candidate.id === firstId)!;
    const second = production.takes.find((candidate) => candidate.id === secondId)!;
    assert.deepEqual(filed.productionTakeIds, [parentId, firstId, secondId]);
    assert.deepEqual(parent.coversShots, ["sh_12", "sh_13"]);
    assert.equal(production.selections["sh_12"]?.acceptedTakeId, firstId);
    assert.equal(production.selections["sh_13"]?.acceptedTakeId, secondId);
    assert.ok(Object.values(production.selections).every((selection) => selection.acceptedTakeId !== parentId));
    assert.deepEqual(first.segment, { passTakeId: parentId, inSec: 0, outSec: 4 });
    assert.deepEqual(second.segment, { passTakeId: parentId, inSec: 4, outSec: 10 });
    assert.deepEqual(
      [first.cost.estimatedMicroUsd, second.cost.estimatedMicroUsd],
      [40_000, 60_000],
    );
    assert.deepEqual([first.cost.actualMicroUsd, second.cost.actualMicroUsd], [null, null]);
    assert.ok(
      production.reviews.some(
        (decision) => decision.takeId === parentId && decision.decision === "accept" && decision.shotId === undefined,
      ),
      "the backing parent is reviewed without pretending it belongs to one shot",
    );
    assert.ok(production.takes.some((candidate) => candidate.id === "tk_01J8F0000000000000000000B2"));
    assert.equal(filed.boundaryFrame?.ok, true);
    assert.equal(extractions.length, 1);
    assert.match(extractions[0]!.input, new RegExp(`${parentId}[/\\\\]take\\.mp4$`));
    assert.equal(extractions[0]!.atSec, 10);
    assert.equal(production.selections["sh_14"]?.startFrameTakeId, parentId);
    assert.equal(
      await readFile(join(dir, "productions", "saltlight", "takes", parentId, "frame.png"), "utf8"),
      "poster bytes",
    );
    const boundaryArtifact = store
      .getBundle()
      .artifacts.find((candidate) => candidate.id === production.selections["sh_14"]?.startFrameArtifactId);
    assert.deepEqual(boundaryArtifact?.boundaryExtraction, {
      sourceTakeId: secondId,
      mediaTakeId: parentId,
      atSec: 10,
      method: BOUNDARY_METHOD,
    });
    const recoveredBoundary = await chainBenchSubjectBoundary(store, take, {
      write: async () => {
        assert.fail("an installed boundary must not be extracted again during recovery");
      },
    });
    assert.equal(recoveredBoundary?.ok, true);
    const productionPoster = join(dir, "productions", "saltlight", "takes", parentId, "frame.png");
    await rm(productionPoster);
    await copyBenchSubjectPoster(store, session, take);
    assert.equal(await readFile(productionPoster, "utf8"), "poster bytes");
    assert.equal(await readFile(source, "utf8"), "video bytes");
  });

  it("files a board's members where the clip's picture cuts, read from the very bytes it files (issue 3410)", async () => {
    const board = async (bytes: string) => {
      const { dir, store } = await openWorld();
      const parentId = newId("tk"), firstId = newId("tk"), secondId = newId("tk");
      const { session, take } = sessionWithTake({
        subject: { kind: "board", productionId: "saltlight", productionTitle: "Saltlight", sceneId: "sc_04", sceneNumber: 4, sceneTitle: "The verse rises",
          letter: "A", durationSec: 10, aspect: "16:9", packing: { maxDurationSec: 10 },
          members: [{ shotId: "sh_12", number: 12, title: "Maren at the rail", durationSec: 4 }, { shotId: "sh_13", number: 13, title: "The lamps answer", durationSec: 6 }] },
        takeId: newId("tk") as BenchTake["id"],
        request: { mode: "video", brief: "One pass across two beats.", references: [], keyframes: [], provider: "higgsfield", model: "wan-3.0",
          params: { kind: "video", aspect: "16:9", durationSec: 10, sound: true },
          productionProvenance: { canonRevision: store.getBundle().meta.canonRevision, sheets: {} },
          filing: { kind: "board", productionId: "saltlight", sceneId: "sc_04", productionTakeId: parentId, members: [
            { shotId: "sh_12", number: 12, startSec: 0, endSec: 4, takeId: firstId }, { shotId: "sh_13", number: 13, startSec: 4, endSec: 10, takeId: secondId }] } },
        media: "take.mp4",
      });
      const source = join(dir, sessionMediaDir(session.id, take.id), take.media!.file);
      await mkdir(join(dir, sessionMediaDir(session.id, take.id)), { recursive: true });
      await writeFile(source, "video bytes");
      const read: string[] = [];
      await fileBenchSubjectTake(store, session, take, { boardCuts: async (path) => {
        read.push(path);
        // A clip changed while it was read is filed whole, but not at cuts read from other bytes.
        if (bytes !== "video bytes") await writeFile(source, bytes);
        return { durationSec: 10, cuts: [5.2] };
      } });
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === "saltlight")!;
      return { read, source, segments: [firstId, secondId].map((id) => production.takes.find((candidate) => candidate.id === id)!) };
    };
    const cut = await board("video bytes");
    assert.deepEqual(cut.read, [cut.source]);
    assert.deepEqual(cut.segments.map((take) => [take.segment!.inSec, take.segment!.outSec, segmentCutOf(take)?.in ?? null, segmentCutOf(take)?.out ?? null]),
      [[0, 5.2, null, "cut"], [5.2, 10, "cut", null]], "the cut 1.2 s past the plan's 4 s is the boundary's own");
    const changed = await board("other bytes");
    assert.deepEqual(changed.segments.map((take) => [take.segment!.inSec, take.segment!.outSec, segmentCutOf(take)?.out ?? segmentCutOf(take)?.in ?? null]),
      [[0, 4, "plan"], [4, 10, "plan"]]);
  });

  it("holds the world mutation gate from subject validation through the filing commit", async () => {
    const { dir, store } = await openWorld();
    const takeId = newId("tk") as BenchTake["id"];
    const productionTakeId = newId("tk");
    const artifactId = newId("ar");
    const { session, take } = sessionWithTake({
      subject: {
        kind: "shot",
        productionId: "saltlight",
        productionTitle: "Saltlight",
        sceneId: "sc_04",
        sceneNumber: 4,
        sceneTitle: "The verse rises",
        shotId: "sh_13",
        shotNumber: 13,
        shotTitle: "The lamps answer",
        durationSec: 6,
        aspect: "16:9",
      },
      takeId,
      request: {
        mode: "image",
        brief: "The lamps answer.",
        references: [],
        keyframes: [],
        provider: "fal",
        model: "test-image",
        params: { kind: "image", count: 1, aspect: "16:9" },
        productionProvenance: { canonRevision: store.getBundle().meta.canonRevision, sheets: {} },
        filing: {
          kind: "shot",
          productionId: "saltlight",
          sceneId: "sc_04",
          shotId: "sh_13",
          productionTakeId,
          frameArtifactId: artifactId,
        },
      },
      media: "take.jpg",
    });
    const source = join(dir, sessionMediaDir(session.id, take.id), take.media!.file);
    await mkdir(join(dir, sessionMediaDir(session.id, take.id)), { recursive: true });
    await writeFile(source, "still bytes");
    let entered!: () => void;
    const conversionEntered = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let release!: () => void;
    const conversionHeld = new Promise<void>((resolve) => {
      release = resolve;
    });
    const filing = fileBenchSubjectTake(store, session, take, {
      toPng: {
        write: async (_input, output) => {
          entered();
          await conversionHeld;
          await writeFile(output, "png bytes");
          return { ok: true };
        },
      },
    });
    await conversionEntered;
    let concurrentEntered = false;
    const concurrent = store.ownedWrite(async () => {
      concurrentEntered = true;
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(concurrentEntered, false, "a scene edit cannot enter after filing validation");
    release();
    await filing;
    await concurrent;
    assert.equal(concurrentEntered, true);
  });
});

describe("the Arke filing outcome", () => {
  it("creates one deterministic scene thread across concurrent sessions and an immediate retry", async () => {
    const { store } = await openWorld();
    const takeId = newId("tk") as BenchTake["id"];
    const productionTakeId = newId("tk");
    const artifactId = newId("ar");
    const { session, take } = sessionWithTake({
      subject: {
        kind: "shot",
        productionId: "saltlight",
        productionTitle: "Saltlight",
        sceneId: "sc_04",
        sceneNumber: 4,
        sceneTitle: "The verse rises",
        shotId: "sh_13",
        shotNumber: 13,
        shotTitle: "The lamps answer",
        durationSec: 6,
        aspect: "16:9",
      },
      takeId,
      request: {
        mode: "image",
        brief: "The lamps answer.",
        references: [],
        keyframes: [],
        provider: "fal",
        model: "test-image",
        params: { kind: "image", count: 1 },
        productionProvenance: { canonRevision: store.getBundle().meta.canonRevision, sheets: {} },
        filing: {
          kind: "shot",
          productionId: "saltlight",
          sceneId: "sc_04",
          shotId: "sh_13",
          productionTakeId,
          frameArtifactId: artifactId,
        },
      },
      media: "take.png",
    });
    const filing: SubjectFilingOutcome = {
      productionTakeIds: [productionTakeId],
      affectedShotIds: ["sh_13"],
      artifactId,
      takes: [],
      decisions: [],
    };
    const otherSession = { ...session, id: newId("sess") as BenchSession["id"] };
    const otherTake = {
      ...take,
      id: newId("tk") as BenchTake["id"],
      requestId: "other-subject-dispatch",
    };
    const frameRunId = newId("fr") as FrameRunState["run"]["id"];
    const frameState = {
      status: "completed",
      productionId: "saltlight",
      filedShots: 1,
      failedShots: 0,
      supersededShots: 0,
      run: { id: frameRunId, sceneId: "sc_04" },
    } as FrameRunState;
    const [first, concurrent, frameConversation] = await Promise.all([
      recordBenchOutcome(store, session, take, filing),
      recordBenchOutcome(store, otherSession, otherTake, filing),
      recordFrameRunOutcome(store, frameState).then((outcome) => outcome.conversationId),
    ]);
    assert.equal(concurrent, first, "one scene gets one live Arke thread");
    assert.equal(frameConversation, first, "Bench and frame runs share that scene's Arke thread");
    const second = await recordBenchOutcome(store, session, take, filing);
    assert.equal(second, first);
    assert.equal(first, `cv_${session.id.slice(5)}`);
    const { events } = await new WorldChatStore(conversationDir(store.dir, first)).read();
    assert.equal(events.filter(({ event }) => event.type === "conversation.created").length, 1);
    assert.equal(events.filter(({ event }) => event.type === "bench.outcome-recorded").length, 2);
    assert.equal(events.filter(({ event }) => event.type === "frame-run.outcome-recorded").length, 1);
    const loaded = foldConversation(first, CLOCK(), events).view;
    const message = loaded.messages.find((candidate) => loaded.benchOutcomes[candidate.id] !== undefined)!;
    assert.deepEqual(loaded.benchOutcomes[message.id]?.rows, [
      { shotId: "sh_13", shotNumber: 13, productionTakeId, artifactId },
    ]);
    assert.deepEqual(
      projectWorkspace(loaded, new Map()).messages.find((candidate) => candidate.id === message.id)?.benchOutcome?.rows,
      [
      { shotId: "sh_13", shotNumber: 13, productionTakeId, artifactId },
      ],
    );
    const projectedFrame = projectWorkspace(loaded, new Map()).messages.find(
      (candidate) => candidate.frameRunOutcome !== undefined,
    );
    assert.deepEqual(projectedFrame?.frameRunOutcome, {
      runId: frameRunId,
      productionId: "saltlight",
      sceneId: "sc_04",
    });
  });
});
