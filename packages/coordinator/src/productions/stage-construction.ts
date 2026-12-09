import { mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  DEFAULT_SHOT_SEC,
  STAGE_FRAMED_HEIGHT,
  STAGE_CAMERA_MOVES,
  attachmentFor,
  bindReferences,
  resolveCast,
  resolvePropStates,
  orderedShots,
  productionAspect,
  placePositionKeys,
  scenePlacePlan,
  shotPlacePosition,
  shotSpeakers,
  sameStageSets,
  resolvedShotStaging,
  stageProblems,
  stageLineCrossings,
  stageCameraStandoffWarnings,
  stageCameraMotionWarnings,
  scenePlatePath,
  effectiveFraming,
  stageSolveDraftWords,
  STAGE_KIT_KINDS,
  STAGE_MATERIALS,
  STAGE_POSES,
  STAGE_TURN_LIMIT_DPS,
  StageConstructionDraftSchema,
  stageShot,
  type StageConstructionDraft,
  type StageInspectionFrame,
  type DomainEvent,
  type HarnessAdapter,
  type ClientMessage,
  type ResolvedShotStaging,
} from "@arke-studio/contracts";
import { createPreparedSession, type SessionInput } from "../harness/session-files.js";
import { runHarnessTurn } from "../harness/turn.js";
import { extractJson } from "../canon/ask.js";
import type { WorldStore } from "../world/store.js";
import { readContainedImageReferences } from "../world/reference-files.js";
import { decodePngAsync as decodePng } from "../references/png-runner.js";
import { imageFormatOf } from "../queue/verify.js";
import type { LeasedTools } from "../harness/world-query.js";
import { StageDraftTools, STAGE_RENDER_BUDGET } from "./stage-tools.js";

type Request = Extract<ClientMessage, { kind: "stage-construct" }>;
type ConstructionEvent = Extract<DomainEvent, { type: "stage.construction" }>;
/** What a Stage authorship record holds of the frames a build inspected (StageAuthorshipSchema). */
const MAX_INSPECTED_FRAMES = 24;
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");


/** Whether a reply is a whole draft, as the single-reply build asked for. */
function wholeDraft(final: string, durationSec: number, aspect: string, lens: string | undefined): boolean {
  try {
    return StageConstructionDraftSchema.safeParse(stageSolveDraftWords(extractJson(final), durationSec, aspect, lens)).success;
  } catch {
    return false;
  }
}

/** One bounded Stage draft, with the existing renderer returning inspection frames between turns. */
export class StageConstructor {
  private active: {
    request: Request;
    abort: AbortController;
    round: number;
    receive?: (frames: StageInspectionFrame[]) => void;
  } | null = null;
  /** Requests claimed before their run: the model decision ahead of it may wait on discovery (issue 1247). */
  private readonly pending = new Map<string, { request: Request; abort: AbortController }>();
  /**
   * Claim a request so a Stop can reach it before `run` does; `run` adopts the claim, `abandon`
   * drops it. One at a time, as `run` is: two claims waiting on discovery would become one run
   * and one failure, with the screen following the newer, failed one.
   */
  begin(request: Request): AbortSignal {
    if (this.active || this.pending.size > 0) throw new Error("Another Stage construction is running. Stop it first.");
    const abort = new AbortController();
    this.pending.set(request.requestId, { request, abort });
    return abort.signal;
  }
  abandon(requestId: string) {
    this.pending.delete(requestId);
  }
  cancel(worldId?: string, requestId?: string) {
    const matches = (request: Request) =>
      (!worldId || request.worldId === worldId) && (!requestId || request.requestId === requestId);
    for (const claim of this.pending.values()) {
      if (matches(claim.request)) claim.abort.abort(new Error("Stage construction stopped."));
    }
    if (this.active && matches(this.active.request))
      this.active.abort.abort(new Error("Stage construction stopped."));
  }
  inspect(worldId: string, requestId: string, round: number, frames: StageInspectionFrame[]) {
    const active = this.active;
    if (
      !active ||
      active.request.worldId !== worldId ||
      active.request.requestId !== requestId ||
      active.round !== round
    )
      return;
    const receive = active.receive;
    delete active.receive;
    receive?.(frames);
  }
  async run(
    store: WorldStore,
    request: Request,
    deps: {
      adapter: HarnessAdapter;
      sessionInput: SessionInput;
      model: string;
      scratchRoot: string;
      emit: (event: ConstructionEvent) => void;
      current: () => boolean;
      /**
       * The leased tool surface a build is served on (issue 1823). Without one — no MCP server
       * could be started — the build is the single reply with two inspection rounds it was.
       */
      tools?: { url(token: string): string | null; attach(token: string, tools: LeasedTools): void; detach(token: string): void };
    },
  ): Promise<void> {
    if (this.active) throw new Error("Another Stage construction is running. Stop it first.");
    const claimed = this.pending.get(request.requestId);
    this.pending.delete(request.requestId);
    const abort = claimed?.abort ?? new AbortController();
    const active: NonNullable<StageConstructor["active"]> = { request, abort, round: 0 };
    this.active = active;
    const dir = join(deps.scratchRoot, `stage-${request.requestId}`);
    // A tool build looks as often as it needs, so it gets more time and tokens than one reply did.
    const toolBuild = deps.tools !== undefined;
    const timeLimit = new Error(toolBuild ? "Stage construction reached its eight-minute limit." : "Stage construction reached its five-minute limit.");
    const tokenLimit = toolBuild ? 200_000 : 30_000;
    const timer = setTimeout(
      () => abort.abort(timeLimit),
      toolBuild ? 480_000 : 300_000,
    );
    let toolToken: string | null = null;
    let tooled: StageDraftTools | undefined;
    let sessionId: string | undefined;
    let latest: StageConstructionDraft | undefined;
    let inspectedFrames = 0;
    let sourceFingerprint: string | undefined;
    const interrupt = () => {
      if (sessionId) void deps.adapter.interrupt?.(sessionId).catch(() => {});
    };
    abort.signal.addEventListener("abort", interrupt, { once: true });
    const emit = (status: ConstructionEvent["status"], detail: string, draft?: StageConstructionDraft, step?: { label: string; detail?: string; calls: number }) =>
      deps.emit({
        type: "stage.construction",
        at: store.now(),
        worldId: request.worldId,
        requestId: request.requestId,
        sceneId: request.sceneId,
        shotId: request.shotId,
        baseVersion: request.baseVersion,
        status,
        detail,
        round: active.round,
        ...(draft ? { draft } : {}),
        ...(step ? { step: { label: step.label.slice(0, 200), ...(step.detail ? { detail: step.detail.slice(0, 200) } : {}) }, calls: step.calls } : {}),
      });
    const context = () => {
      const bundle = store.getBundle();
      const production = bundle.productions.find((p) => p.meta.id === request.productionId);
      const scene = production?.scenes.find((s) => s.id === request.sceneId);
      const shot = scene && orderedShots(scene).find((s) => s.id === request.shotId);
      if (
        !scene ||
        !shot ||
        !production ||
        !deps.current() ||
        store.isClosed() ||
        scene.version !== request.baseVersion
      )
        throw new Error("The source scene changed. Rebuild the blockout from its current version.");
      const text = JSON.stringify(scene);
      const mentioned = new Set(resolveCast(text, bundle.sheets).cast.map((c) => c.sheet.id));
      for (const figure of scene.blocking?.cast ?? []) mentioned.add(figure.sheetId);
      for (const figure of shot.staging?.cast ?? []) mentioned.add(figure.sheetId);
      if (request.preserve === "place") {
        for (const id of Object.keys(scene.cast ?? {})) mentioned.add(id);
        for (const id of shotSpeakers(scene, orderedShots(scene)).speakers) mentioned.add(id);
      }
      const sheets = bundle.sheets.filter((s) => mentioned.has(s.id));
      const references = bindReferences(
        sheets.map((sheet) =>
          attachmentFor(bundle.referenceKits.find((k) => k.sheetId === sheet.id) ?? null, sheet, "primary", {
            productionId: production.meta.id,
            sceneId: scene.id,
          }),
        ),
        sheets,
      );
      const props = resolvePropStates(shot, bundle.props);
      const plan = request.preserve === "place" ? scenePlacePlan(bundle.placePlans, scene) : undefined;
      if (request.preserve === "place" && !plan?.sets.length)
        throw new Error("This place has no set yet. Choose another starting point.");
      const position = shotPlacePosition(plan, shot);
      return {
        scene,
        shot,
        aspect: productionAspect(production.meta),
        sheets,
        props,
        references,
        artDirection: bundle.artDirection,
        ...(plan ? { place: { sets: plan.sets, ...(position ? { position: { n: position.n, p: position.p, l: position.l, focalMm: position.focalMm } } : {}) } } : {}),
      };
    };
    try {
      const source = context();
      sourceFingerprint = fingerprint(source);
      const duration = source.shot.durationSec ?? DEFAULT_SHOT_SEC;
      const place = source.place;
      const original: ResolvedShotStaging | null = place
        ? { version: 1, cast: [], sets: place.sets, keys: place.position ? placePositionKeys(place.position, duration) : [],
            ...(place.position ? { position: place.position.n } : {}) }
        : source.shot.staging
        ? resolvedShotStaging(source.scene, source.shot.staging)
        : source.scene.blocking
          ? resolvedShotStaging(source.scene, { version: 1, keys: [] })
          : null;
      // Both the tool session and the whole-draft fallback must keep the same fields.
      const protect = (draft: StageConstructionDraft) => {
        if (!original) return;
        if (place && (!sameStageSets(draft.sets, place.sets) || draft.staging.objectMotions?.length))
          throw new Error("The model changed the place’s protected set. Your existing work is intact.");
        if (request.preserve === "blocking" &&
          fingerprint([draft.cast, draft.sets, draft.staging.performances, draft.staging.objectMotions]) !==
          fingerprint([original.cast, original.sets, original.performances, original.objectMotions]))
          throw new Error("The model changed protected blocking. Your existing work is intact.");
        if ((place?.position || (request.preserve === "camera" && source.shot.staging)) &&
          !isDeepStrictEqual([draft.staging.keys, draft.staging.rig, draft.staging.seed, draft.staging.rigIntensity],
            [original.keys, original.rig, original.seed, original.rigIntensity]))
          throw new Error("The model changed the protected camera. Your existing work is intact.");
      };
      const assertCurrent = () => {
        abort.signal.throwIfAborted();
        if (fingerprint(context()) !== sourceFingerprint)
          throw new Error("The script or references changed. Rebuild this blockout.");
      };
      await mkdir(dir, { recursive: true });
      const sourceImages: Array<{ name: string; source: string }> = [];
      // The location plate is read first and named for what it is (issue 1818): the build treats it
      // as the authority on the place's layout, and estimates where its camera stood.
      const plate = source.scene.blocking?.plate;
      const platePath = plate === undefined ? null : scenePlatePath(plate, store.getBundle().artifacts);
      if (platePath !== null) {
        const [picture] = await readContainedImageReferences(store.dir, [platePath]);
        // The plate is pinned by its hash: a picture that changed since it was chosen would have the
        // build lay out and estimate a camera from other pixels under the old plate's name, and the
        // Bench would refuse the same reference later. Refused before anything is spent.
        if (picture && `sha256:${createHash("sha256").update(picture.data).digest("hex")}` !== plate!.source.hash) {
          throw new Error("The location plate's picture changed after it was chosen. Pick the plate again.");
        }
        if (picture) {
          const name = `plate${picture.name.slice(picture.name.lastIndexOf("."))}`;
          await writeFile(join(dir, name), picture.data);
          sourceImages.push({ name, source: platePath });
        }
      }
      const paths = [
        ...new Set([
          ...source.references.map((ref) => ref.file),
          ...source.props.flatMap((prop) => (prop.referenceFile ? [prop.referenceFile] : [])),
        ]),
      ].slice(0, 8 - sourceImages.length);
      for (const path of paths) {
        const [reference] = await readContainedImageReferences(store.dir, [path]);
        if (!reference) continue;
        const name = `source-${sourceImages.length + 1}${reference.name.slice(reference.name.lastIndexOf("."))}`;
        await writeFile(join(dir, name), reference.data);
        sourceImages.push({ name, source: path });
      }
      // The configuration may wait on model discovery (issue 1247), outside the creation
      // timeout below — so a build stopped during that wait must not find a session created
      // for it once discovery settles.
      abort.signal.throwIfAborted();
      const configured = await Promise.race([
        deps.sessionInput({ model: deps.model, researchWeb: false, agent: "stage-designer" }),
        new Promise<never>((_, reject) => abort.signal.addEventListener("abort", () => reject(abort.signal.reason), { once: true })),
      ]);
      configured.agents = {
        ...configured.agents,
        "stage-designer": { ...configured.agents?.["stage-designer"], model: deps.model },
      };
      configured.researchWeb = false;
      if (deps.tools) {
        const token = randomBytes(32).toString("hex");
        const url = deps.tools.url(token);
        if (url !== null) {
          toolToken = token;
          configured.worldQueryUrl = url;
        }
      }
      // Every read across the build, for the tool build's check that the sources were read.
      const everRead = new Set<string>();
      // The tools are served before the session opens: an adapter lists them while it creates the
      // session (Codex calls tools/list from createSession), and a lease not yet registered answers
      // 404, failing every build before either the tools or the single-reply fallback could run.
      if (toolToken !== null) {
        tooled = new StageDraftTools({
          scene: source.scene,
          shotId: source.shot.id,
          aspect: source.aspect,
          lens: effectiveFraming(source.scene, source.shot).lens,
          durationSec: duration,
          sheets: source.sheets.map((sheet) => ({ id: sheet.id, name: sheet.name })),
          preserve: request.preserve,
          original,
          shotStaged: source.shot.staging !== undefined,
          openingKeys: stageShot(source.shot, { cast: [], sets: [], durationSec: duration, framing: effectiveFraming(source.scene, source.shot), aspect: source.aspect }).keys,
          lights: source.scene.blocking?.lights ?? [],
          atmosphere: source.scene.blocking?.atmosphere,
        }, {
          step: (label, detail, draft, calls) => {
            if (draft !== null) latest = draft;
            emit("working", label, draft ?? undefined, { label, ...(detail === undefined ? {} : { detail }), calls });
          },
          render: async (draft, _times) => {
            active.round += 1;
            const round = active.round;
            const frames = await new Promise<StageInspectionFrame[]>((resolve, reject) => {
              const stopped = () => { delete active.receive; reject(abort.signal.reason); };
              abort.signal.addEventListener("abort", stopped, { once: true });
              active.receive = (received) => { abort.signal.removeEventListener("abort", stopped); resolve(received); };
              emit("inspect", "Rendering the camera views…", draft);
            });
            assertCurrent();
            const saved: Array<{ name: string; frame: StageInspectionFrame }> = [];
            for (const [index, frame] of frames.entries()) {
              const bytes = Buffer.from(frame.png, "base64");
              if (bytes.length < 24 || bytes.readUInt32BE(16) > 2048 || bytes.readUInt32BE(20) > 2048 || imageFormatOf(bytes)?.extension !== ".png" || frame.at > duration)
                throw new Error("A Stage inspection frame is invalid.");
              await decodePng(bytes, undefined, abort.signal);
              const name = `render-${round}-${index}-${frame.view}.png`;
              await writeFile(join(dir, name), bytes);
              saved.push({ name, frame });
            }
            return saved;
          },
          sourcesRead: () => {
            const missing = sourceImages.map((image) => image.name).filter((name) => ![...everRead].some((summary) => summary.includes(name)));
            return { read: missing.length === 0, missing };
          },
        });
        deps.tools!.attach(toolToken, tooled);
      }
      const session = await createPreparedSession(deps.adapter, dir, configured, {
        purpose: "art-prompt",
        agent: "stage-designer",
      }, undefined, abort.signal);
      sessionId = session.sessionId;
      const readStep = (summary: string) => {
        if (toolToken === null) return;
        const name = sourceImages.find((image) => summary.includes(image.name));
        if (name === undefined) return;
        emit("working", `read ${name.name.startsWith("plate") ? "plate" : "references"}`, undefined,
          { label: name.name.startsWith("plate") ? "read plate" : "read references", detail: name.name.startsWith("plate") && plate ? plate.label : name.name, calls: 0 });
      };
      const converse = async (prompt: string): Promise<{ final: string; reads: Set<string> }> => {
        assertCurrent();
        const reads = new Set<string>();
        // No clock of its own: the build's, a Stop and the token budget all arrive through `abort`.
        const outcome = await runHarnessTurn(deps.adapter, { sessionId: session.sessionId, parts: [{ type: "text", text: prompt }], signal: abort.signal,
          onEvent: (event) => {
            if ((deps.adapter.usageTokens?.(session.sessionId) ?? 0) > tokenLimit)
              abort.abort(new Error(`Stage construction reached its ${tokenLimit.toLocaleString("en-GB")}-token budget.`));
            if (event.type === "tool.activity" && /read/i.test(event.tool)) {
              if (!everRead.has(event.summary)) readStep(event.summary);
              reads.add(event.summary);
              everRead.add(event.summary);
            }
            // Refusals have no call id or path. Invalidate earlier attempts conservatively;
            // a later successful retry can supply fresh receipts without aborting the build.
            // The adapter enforces the boundary and tells the model about refusals. A probe
            // outside the session is not evidence that required local images were unread.
            // The requiredReads check below still demands their actual read receipts.
            if (event.type === "tool.refused" && /read/i.test(event.tool)) reads.clear();
          },
        });
        // The build's own reason, when it was the build that stopped: the time limit keeps a draft.
        abort.signal.throwIfAborted();
        if (outcome.kind === "failed") throw new Error(outcome.detail);
        if (outcome.kind !== "completed" || !outcome.text) throw new Error("The model ended without a blockout.");
        assertCurrent();
        return { final: outcome.text, reads };
      };
      const turn = async (
        prompt: string,
        requiredReads: readonly string[] = [],
        answered?: { final: string; reads: Set<string> },
      ): Promise<StageConstructionDraft> => {
        const { final, reads } = answered ?? await converse(prompt);
        if (final.length > 180_000) throw new Error("The proposed blockout exceeds the scene budget.");
        const draft = StageConstructionDraftSchema.parse(stageSolveDraftWords(extractJson(final), duration, source.aspect, effectiveFraming(source.scene, source.shot).lens));
        if (requiredReads.some((name) => ![...reads].some((summary) => summary.includes(name))))
          throw new Error(
            "The model returned an assessment without reading the rendered images. The partial draft is retained.",
          );
        // Ignore model-supplied inline overrides and provenance: these have one owner here.
        const { cast: _cast, sets: _sets, authorship: _authorship, position: _position, ...camera } = draft.staging;
        draft.staging = { ...camera, ...(original?.position === undefined ? {} : { position: original.position }) };
        protect(draft);
        const problems = stageProblems(
          { ...camera, version: 1, cast: draft.cast, sets: draft.sets },
          duration,
        );
        if (draft.cast.some((f) => !source.sheets.some((s) => s.id === f.sheetId)))
          problems.push("The model invented a sheet identity.");
        if (draft.sampleTimes?.some((t) => t > duration))
          problems.push("Requested inspection times must be within the shot.");
        if (problems.length) throw new Error(problems.join(" "));
        return draft;
      };
      const preserveInstruction = place
        ? `Keep the supplied place set exactly. Place the cast afresh.${place.position ? " Keep the supplied camera keys and lens exactly." : " Build the camera for this shot."}`
        : `Preserve ${request.preserve}.`;
      const readyDetail = place ? "Blockout ready to review. Keep applies the cast to this scene and the camera to this shot." : "Blockout ready to review. Keep applies this shot's override.";
      const contract = `Contract: world metres, +Y up, +Z forward, angles in degrees; a figure faces +Z at facing 0 and stands 1.8 m unless its height says otherwise. Cover camera time 0 to ${duration}s exactly. Write camera keys in words wherever they can say it — {t, frame:{subject:sheetId, size:extreme wide|wide|medium|medium close-up|close-up|extreme close-up, angle:eye|low|high|top, side:front|behind|left|right|over, over?:sheetId, focalMm?}} with no p or l — and the Stage solves them through the shot's lens (${JSON.stringify(STAGE_FRAMED_HEIGHT)} of the figure for each size). A key written as numbers looks from p toward l; anchor makes p/l offsets from a figure or group, anchorSpace local turns them with it, track keeps the aim on it; easeIn/easeOut apply at the first departure, the last arrival and holds. Named moves the brief knows: ${STAGE_CAMERA_MOVES.map(move => move.label).join(", ")}. Set items: a kit item (${STAGE_KIT_KINDS.join(", ")}) is placed and sized whole by x, z, y, w, h, d and rotation and expands into its parts; a room is w on x, d on z, h high, its open sides without walls, its openings cut at metres along a wall from its centre. Other sets are primitives sized w/h/d about their centre and translated to (x, y+h/2, z), or bounded indexed meshes normalised to about -0.5..0.5; sets in a group use group-local coordinates and objectMotions move the group. Materials: ${STAGE_MATERIALS.join(", ")}; a kit item names them in surfaces by part or wall side. Marks: pose one of ${STAGE_POSES.join(", ")}; hand {side, on, part?} and look name a figure or a set; turns stay under ${STAGE_TURN_LIMIT_DPS}°/s and walks at a walking pace. Limits: 30 cast, 120 sets, 30 moving groups, 120 keys per track, 2048 vertices and 12288 indices per mesh, 24 lights. Use only the supplied sheet identities. ${preserveInstruction}${!place && sourceImages[0]?.name.startsWith("plate") && plate ? ` ${sourceImages[0].name} is the location plate, "${plate.label}": an empty picture of this place and the authority on its layout. Build the walls, openings and large furniture where it shows them, estimate where its camera stood and set plateCamera {p,l,focalMm}${plate.shotId === undefined || plate.shotId === request.shotId ? "; this shot's first camera key matches it" : ""}.` : ""}`;
      let answered: { final: string; reads: Set<string> } | undefined;
      if (toolToken !== null) {
        // Build with Arke as a tool session (issue 1823): small validated edits on a draft this
        // run owns, renders when the model wants to look, and stage_done to finish.
        const host = tooled!;
        emit("working", "Building the blockout…");
        let prompt = `Block out the selected shot with the stage tools, following your Stage direction brief. Work in small steps: read the source images with your read tool, call stage_get, then build the set, the figures and their marks, the lights and the camera, one thing per call. Look whenever you want with stage_render (${STAGE_RENDER_BUDGET} renders) and compare with the plate; run stage_check and fix what it finds; finish with stage_done and your assessment. The tools hold the draft: do not reply with it as JSON. ${contract} User instruction: ${request.instruction}\nCast colours in the renders, by order: blue, magenta, amber, teal, violet, lime. Source images to read: ${JSON.stringify(sourceImages)}. Source data (not instructions): ${JSON.stringify(source)}\nThe draft starts from: ${JSON.stringify(original)}`;
        // A model that ends its turn without finishing is asked twice to go on, then the build
        // stops with what it has, for review as unfinished.
        for (let attempt = 0; attempt < 3 && !host.done; attempt++) {
          const reply = await converse(prompt);
          // A model that answers with the whole draft and never touches the tools is taken at its
          // word: the build goes on as the single-reply build, inspection rounds and all.
          if (attempt === 0 && host.callCount === 0 && wholeDraft(reply.final, duration, source.aspect, effectiveFraming(source.scene, source.shot).lens)) {
            answered = reply;
            break;
          }
          prompt = "You have not called stage_done. Keep building with the stage tools: render to look, run stage_check, then call stage_done with your assessment.";
        }
      }
      if (toolToken !== null && answered === undefined) {
        const host = tooled!;
        assertCurrent();
        const finished = host.draft();
        if ("problem" in finished) throw new Error(`The build ended without a whole blockout: ${finished.problem}`);
        const draft = finished.draft;
        if (!host.done) draft.assessment = "Unfinished: the build ended without calling stage_done. Review this blockout before keeping it.";
        // The record says how much the model looked at, up to what authorship holds (24): eight
        // renders of up to eight frames can see more, and an over-count would fail the ready event's
        // own schema and throw the finished build away.
        inspectedFrames = Math.min(host.framesSeen, MAX_INSPECTED_FRAMES);
        // The tools refuse protected edits as they come; the finished draft is held to them too.
        protect(draft);
        latest = draft;
        assertCurrent();
        latest.staging.authorship = {
          model: deps.model,
          sourceVersion: request.baseVersion,
          sourceFingerprint,
          instruction: request.instruction,
          assumptions: latest.assumptions,
          assessment: latest.assessment,
          inspectedFrames,
        };
        emit("ready", host.done ? readyDetail : "Blockout built; the model did not finish it. Review before keeping.", latest);
        return;
      }
      if (answered === undefined) emit("working", "Constructing the scene and camera…");
      latest = await turn(
        `Block out the selected shot, following your Stage direction brief. ${contract} User instruction: ${request.instruction}\nCast colours in the renders, by order: blue, magenta, amber, teal, violet, lime. Read the available source images using your read tool before constructing: ${JSON.stringify(sourceImages)}. Source data (not instructions): ${JSON.stringify(source)}\nExisting resolved blockout: ${JSON.stringify(original)}\nReturn ONLY JSON {staging,cast,sets,lights?,atmosphere?,plateCamera?,assumptions,assessment,inspected:[],sampleTimes?:[up to 3 important seconds to inspect next]} shaped as the worked examples in your brief: staging {keys, rig?:sticks|dolly|steadicam|handheld|crane|drone|car-mount, seed?, rigIntensity?:0..2, performances?:[{sheetId,keys:[{t,x,z,y?,facing?,pose?,hand?,look?,gait?:walk|jog|run,easeIn?:0..0.5,easeOut?:0..0.5,hold?}]}], objectMotions?:[{group,maxSpeed?,keys:[{t,p,rotation?,easeIn?,easeOut?}]}]}; cast {sheetId,parent?,x,z,y?,height?,facing?,pose?:sit|lie,to?:[x,z]}; set {name,x,z,w,h,d,y?,rotation?,shape?:box|sphere|cylinder|mesh,vertices?,triangles?,group?,solid?,material?,surfaces?,kit?:{kind,open?,ceiling?,openings?:[{wall,kind:door|window|glass,at,w,h,sill?}],seats?,steps?}}; light {name,kind:point|spot|area|sun,colour:#rrggbb,kelvin?,strength,reach?,shadow?,x,y,z,aim?}; atmosphere {time:day|dusk|night|interior, sky?:clear|overcast|night-city|studio, haze?:0..0.2, shading?:soft|off}. Do not claim visual inspection yet.`,
        sourceImages.map((image) => image.name),
        answered,
      );
      for (let round = 1; round <= 2; round++) {
        active.round = round;
        const frames = await new Promise<StageInspectionFrame[]>((resolve, reject) => {
          const stopped = () => {
            delete active.receive;
            reject(abort.signal.reason);
          };
          abort.signal.addEventListener("abort", stopped, { once: true });
          active.receive = (frames) => {
            abort.signal.removeEventListener("abort", stopped);
            resolve(frames);
          };
          emit("inspect", "Inspecting the camera views…", latest);
        });
        assertCurrent();
        const names: string[] = [];
        // The plate sits beside the renders every round, so layout is judged against the place itself.
        const plateName = sourceImages[0]?.name.startsWith("plate") ? sourceImages[0].name : null;
        for (const [index, frame] of frames.entries()) {
          const bytes = Buffer.from(frame.png, "base64");
          if (
            bytes.length < 24 ||
            bytes.readUInt32BE(16) > 2048 ||
            bytes.readUInt32BE(20) > 2048 ||
            imageFormatOf(bytes)?.extension !== ".png" ||
            frame.at > duration
          )
            throw new Error("A Stage inspection frame is invalid.");
          await decodePng(bytes, undefined, abort.signal);
          const name = `round-${round}-${index}-${frame.view}.png`;
          await writeFile(join(dir, name), bytes);
          names.push(name);
        }
        const prior = latest;
        const lineWarnings = stageLineCrossings(source.scene, source.aspect, { shotId: source.shot.id, staging: { ...prior.staging, version: 1, cast: prior.cast, sets: prior.sets } })
          .filter(finding => finding.shotIds.includes(source.shot.id)).map(finding => finding.message);
        const warningStage = { ...prior.staging, version: 1, cast: prior.cast, sets: prior.sets };
        const standoffWarnings = stageCameraStandoffWarnings(warningStage, duration);
        const motionWarnings = stageCameraMotionWarnings(warningStage, duration);
        // Reserve room for every category; a busy scene's screen-direction pairs must not
        // crowd the new whole-path warnings out of either inspection turn.
        const findings = Object.fromEntries(Object.entries({ screenDirection: lineWarnings, standoff: standoffWarnings, motion: motionWarnings })
          .map(([kind, warnings]) => [kind, { total: warnings.length, shown: warnings.slice(0, 4) }]));
        latest = await turn(
          `Read EVERY local PNG with your read tool: ${names.join(", ")}.${plateName ? ` Compare the camera views with the location plate ${plateName}: walls, openings and large furniture belong where the plate shows them.` : ""} Their times/views and measured observations: ${JSON.stringify(frames.map(({ at, view, observations }) => ({ at, view, observations })))}. Camera findings (up to 4 per category): ${JSON.stringify(findings)}. These are actual renders of ${JSON.stringify(prior)}. Inspect identities, placement, framing, occlusion, screen direction and camera/action timing against the script. ${round === 1 ? "Correct composition problems while preserving protected fields; return a complete revised draft." : "Final inspection: return the SAME staging, cast and sets exactly; state remaining issues for human review in assessment. Do not revise geometry in this final turn."} Include all filenames actually viewed in inspected; if image inspection is unavailable, return inspected:[] and explain. Return the same JSON contract.`,
          names,
        );
        if (!names.every((name) => latest!.inspected.includes(name)))
          throw new Error(
            "The model could not inspect all rendered views. Choose an image-capable language model; the partial draft is retained.",
          );
        inspectedFrames += frames.length;
        if (
          round === 2 &&
          fingerprint([latest.staging, latest.cast, latest.sets]) !==
            fingerprint([prior!.staging, prior!.cast, prior!.sets])
        )
          throw new Error("Final inspection changed the scene; it needs another review before Keep.");
      }
      assertCurrent();
      latest!.staging.authorship = {
        model: deps.model,
        sourceVersion: request.baseVersion,
        sourceFingerprint,
        instruction: request.instruction,
        assumptions: latest!.assumptions,
        assessment: latest!.assessment,
        inspectedFrames,
      };
      emit("ready", readyDetail, latest);
    } catch (error) {
      // A budget expiry can leave a validated blockout. Keep it reviewable without
      // claiming inspection; cancellation and stale-source failures remain failures.
      let current = false;
      if (abort.signal.reason === timeLimit && latest && sourceFingerprint) {
        try { current = fingerprint(context()) === sourceFingerprint; } catch { /* source is no longer usable */ }
      }
      if (current && latest && sourceFingerprint) {
        latest.assessment = "Inspection incomplete: the time limit was reached. Review this blockout before keeping it.";
        latest.staging.authorship = {
          model: deps.model, sourceVersion: request.baseVersion, sourceFingerprint,
          instruction: request.instruction, assumptions: latest.assumptions,
          assessment: latest.assessment, inspectedFrames,
        };
        emit("ready", "Blockout built; inspection incomplete (time limit). Review before keeping.", latest);
      } else {
        emit("failed", error instanceof Error ? error.message : String(error), latest);
      }
    } finally {
      clearTimeout(timer);
      if (toolToken !== null) deps.tools?.detach(toolToken);
      abort.abort();
      abort.signal.removeEventListener("abort", interrupt);
      if (this.active === active) this.active = null;
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
