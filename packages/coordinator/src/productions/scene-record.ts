import { orderedShots, PLACE_PLAN_SCHEMA_VERSION, VISUAL_NOVEL_KIND, type ProductionCardPreview, type StageConstructionDraft } from "@arke-studio/contracts";
import {
  isGraphScene,
  linearizeSceneFlow,
  migrateLegacyScene,
  projectSceneRecord,
  SceneRecordSchema,
  validateSceneFlow,
  type GraphScene,
  type Scene,
  type SceneFlowFinding,
  type SceneRecord,
  sequenceEdgeIdFor,
} from "@arke-studio/contracts";

/**
 * Compatibility boundaries for scene files (SPEC-029; issue 583).
 *
 * Two rules, and everything here is one of them:
 *
 *   Read is pure (R-10). A scene file parses as the R-1 union. The legacy-shaped projection is
 *   retained only for read-only compatibility with legacy APIs and fixtures; it writes nothing
 *   and is never stored authority.
 *
 *   Canonical scene authorship uses graph operations. The legacy-candidate upgrader remains only
 *   to restore legacy snapshots and accept or compare legacy proposals persisted before direct
 *   whole-scene authorship retired. It never puts `shots[]` back.
 *
 * Whole-document persistence remains atomic. The schema boundary follows the bytes inside the
 * commit — see `carriesSceneFlow` and its use in `commit.ts` — so a graph scene that reached disk
 * by any route still fences the world it landed in.
 */

/**
 * The world-schema boundary a graph-backed scene lives behind (R-9).
 *
 * Separate from `SUPPORTED_SCHEMA_VERSION`, which is the newest boundary this build understands
 * at all: that number may go on rising for reasons that have nothing to do with scene flow, and
 * a graph scene stays fenced by the version that introduced it.
 */
export const GRAPH_SCENE_SCHEMA_VERSION = 3;
export const STAGE_BLOCKING_SCHEMA_VERSION = 6;
export const STAGE_PERFORMANCE_SCHEMA_VERSION = 7;
export const STAGE_EASING_SCHEMA_VERSION = 8;
export const STAGE_RIG_SCHEMA_VERSION = 9;
/**
 * A visual novel (turn 174). Its beat on a shot — how it moves on, whether it keeps the picture
 * before — is a strict field a build without it would drop the scene over; and the kind itself
 * changes how the production plays and exports, which an older build would read as plain video
 * and let be cut as clips (codex round 16). Either one landing fences the world.
 */
export const VISUAL_NOVEL_SCHEMA_VERSION = 41;

/**
 * A write refused because the graph it would land is not one path (R-59, R-61).
 *
 * Named findings rather than a code, the same discipline as `SceneDeleteRefused`: a person told
 * "cannot save" learns nothing, and a person told which group names a shot that is not there
 * knows what to open.
 */
export class SceneFlowRefused extends Error {
  constructor(readonly findings: SceneFlowFinding[]) {
    super(findings.map((finding) => finding.message).join(" "));
    this.name = "SceneFlowRefused";
  }
}

/** The union (R-1), from the bytes on disk. Throws with the conflicting or missing key named. */
export function parseSceneRecord(raw: string): SceneRecord {
  return SceneRecordSchema.parse(JSON.parse(raw));
}

/**
 * A read-only legacy-shaped projection for compatibility APIs and fixtures (R-10).
 * A malformed graph throws instead of projecting a guessed order.
 */
export function sceneFrom(record: SceneRecord): Scene {
  const projection = projectSceneRecord(record);
  if (projection.kind === "invalid") throw new SceneFlowRefused(projection.findings);
  return projection.scene;
}

/** Parse a record and return its read-only legacy projection for compatibility callers. */
export function readSceneRecord(raw: string): { record: SceneRecord; scene: Scene } {
  const record = parseSceneRecord(raw);
  return { record, scene: sceneFrom(record) };
}

/**
 * Upgrade a persisted legacy-shaped candidate to a graph scene (R-11, R-12, R-14).
 *
 * This adapter exists only to restore legacy snapshots and to accept or compare legacy proposals
 * persisted before direct whole-scene authorship retired. New drafts and World Chat proposals are
 * already `GraphScene` values and must not pass through it.
 *
 * A legacy current record migrates deterministically. When comparing or accepting a legacy
 * candidate over an existing graph, unchanged structure keeps node ids, edges and authored
 * groups. A structural difference rebuilds the sequence while preserving surviving node ids and
 * groups, and refuses the result if those groups no longer describe a valid scene.
 */
export function upgradeLegacySceneCandidate(current: SceneRecord | null, next: Scene): GraphScene {
  let migrated = migrateLegacyScene(next);
  if (current === null || !isGraphScene(current)) return refuseUnlessOnePath(migrated);
  // A proposal persisted before shared Stage blocking existed cannot erase blocking authored
  // after it was drafted. Snapshot restore passes no current record, where absence stays absence.
  if (next.blocking === undefined && current.blocking !== undefined) {
    migrated = { ...migrated, blocking: current.blocking };
  }

  const held = linearizeSceneFlow(current);
  // A malformed graph is not quietly rewritten into a valid one (R-59): the file on disk says
  // something nobody can read as an order, and upgrading a legacy candidate over it would destroy
  // the evidence of what went wrong along with any chance of restoring it.
  if (held.kind === "invalid") throw new SceneFlowRefused(held.findings);

  const structureHeld =
    held.shots.length === next.shots.length &&
    held.shots.every((pair, index) => pair.shot.id === next.shots[index]!.id);
  if (!structureHeld) {
    /*
     * A structurally different legacy candidate keeps the node identity the scene already had
     * (#601 round 2).
     *
     * Rebuilding from `migrateLegacyScene` alone re-mints every node and edge id from the
     * projection's own rule. That is harmless while every id in the world came from that same
     * rule — but a semantic command or a group edit can author ids the projection would not
     * have chosen, and then a surviving shot silently changes node id while the groups that
     * name it do not, so a grouped scene is refused even though all its shots are still there.
     * So: a shot that survives keeps the node id the live flow gave it, and only a shot the
     * candidate introduced gets a freshly minted one. Edges are re-derived either way — the
     * adjacency is exactly what changed.
     */
    const heldNodeIds = new Map(
      current.flow.nodes.flatMap((node) => (node.kind === "shot" ? [[node.shot.id, node.id] as const] : [])),
    );
    const nodes = migrated.flow.nodes.map((node) =>
      node.kind === "shot" && heldNodeIds.has(node.shot.id)
        ? { ...node, id: heldNodeIds.get(node.shot.id)! }
        : node,
    );
    // Only shot nodes can be renamed here — the terminals are named from the scene id, which a
    // legacy candidate does not touch — so the edge rewrite reads its endpoints off the same map.
    const renamed = new Map(
      migrated.flow.nodes.flatMap((node, index) =>
        node.id === nodes[index]!.id ? [] : [[node.id, nodes[index]!.id] as const],
      ),
    );
    const byNode = new Map(nodes.map((node) => [node.id, node] as const));
    const edges = migrated.flow.edges.map((edge) => {
      const from = byNode.get(renamed.get(edge.from.nodeId) ?? edge.from.nodeId)!;
      const to = byNode.get(renamed.get(edge.to.nodeId) ?? edge.to.nodeId)!;
      return {
        ...edge,
        id: sequenceEdgeIdFor(from, to),
        from: { ...edge.from, nodeId: from.id },
        to: { ...edge.to, nodeId: to.id },
      };
    });
    return refuseUnlessOnePath({
      ...migrated,
      flow: { ...migrated.flow, nodes, edges, storyboardGroups: current.flow.storyboardGroups },
    });
  }

  const byId = new Map(next.shots.map((shot) => [shot.id, shot]));
  return refuseUnlessOnePath({
    ...migrated,
    flow: {
      ...current.flow,
      nodes: current.flow.nodes.map((node) =>
        node.kind === "shot" && byId.has(node.shot.id) ? { ...node, shot: byId.get(node.shot.id)! } : node,
      ),
    },
  });
}

/** Construct, validate completely, and only then let it near a commit (R-61). */
function refuseUnlessOnePath(scene: GraphScene): GraphScene {
  const findings = validateSceneFlow(scene.flow);
  if (findings.length > 0) throw new SceneFlowRefused(findings);
  return scene;
}

/** Serialize a persisted legacy proposal or snapshot after its compatibility upgrade. */
export function legacySceneCandidateContent(current: SceneRecord | null, next: Scene): string {
  return `${JSON.stringify(upgradeLegacySceneCandidate(current, next), null, 2)}\n`;
}

/**
 * The bytes a restore lands (R-15).
 *
 * A schema-2 snapshot is a legacy scene, and putting it back as it stands would write `shots[]`
 * into a world that has moved past that shape. It goes through the deterministic legacy-candidate
 * upgrade, so what comes back is the snapshot's authored content and nothing else. A snapshot
 * already graph-backed comes back verbatim — node ids and authored
 * groups intact — but only once its topology has been checked: restoring a graph the scan would
 * then drop replaces a scene somebody can open with one nobody can, which is the opposite of
 * what undo is for (R-59, R-61).
 */
export function restoredSceneContent(snapshot: string): string {
  const record = parseSceneRecord(snapshot);
  if (!isGraphScene(record)) return legacySceneCandidateContent(null, record);
  const findings = validateSceneFlow(record.flow);
  if (findings.length > 0) throw new SceneFlowRefused(findings);
  return snapshot;
}

/**
 * Do these bytes need the graph-scene boundary (R-9)?
 *
 * Asked of the file rather than of a parsed record, and deliberately: a scene carrying `flow` is
 * one an older build reads as a parse failure and drops, whether or not it satisfies the strict
 * schema. The fence is about what is on disk, not about what is well-formed.
 */
export function carriesSceneFlow(raw: string): boolean {
  try {
    const value = JSON.parse(raw) as unknown;
    return typeof value === "object" && value !== null && !Array.isArray(value) && "flow" in value;
  } catch {
    return false;
  }
}

/** Do these scene bytes use shared blocking or a camera that inherits it? */
export function carriesStageBlocking(raw: string): boolean {
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const object = value as Record<string, unknown>;
    if ("blocking" in object) return true;
    const direct = Array.isArray(object["shots"]) ? object["shots"] : [];
    const flow = object["flow"];
    const nodes = typeof flow === "object" && flow !== null && Array.isArray((flow as Record<string, unknown>)["nodes"])
      ? (flow as Record<string, unknown>)["nodes"] as unknown[]
      : [];
    const shots = [
      ...direct,
      ...nodes.flatMap((node) =>
        typeof node === "object" && node !== null && (node as Record<string, unknown>)["kind"] === "shot"
          ? [(node as Record<string, unknown>)["shot"]]
          : []),
    ];
    return shots.some((shot) => {
      if (typeof shot !== "object" || shot === null) return false;
      const staging = (shot as Record<string, unknown>)["staging"];
      if (typeof staging !== "object" || staging === null) return false;
      const playblast = (staging as Record<string, unknown>)["playblast"];
      const pinsBlocking = typeof playblast === "object" && playblast !== null && "blocking" in playblast;
      return pinsBlocking || !("cast" in staging) || !("sets" in staging);
    });
  } catch {
    return false;
  }
}

/** Do these scene bytes carry the static figure posture introduced after shared blocking? */
export function carriesStagePerformance(raw: string): boolean {
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const object = value as Record<string, unknown>;
    const direct = Array.isArray(object["shots"]) ? object["shots"] : [];
    const flow = object["flow"];
    const nodes = typeof flow === "object" && flow !== null && Array.isArray((flow as Record<string, unknown>)["nodes"])
      ? (flow as Record<string, unknown>)["nodes"] as unknown[]
      : [];
    const shots = [
      ...direct,
      ...nodes.flatMap((node) =>
        typeof node === "object" && node !== null && (node as Record<string, unknown>)["kind"] === "shot"
          ? [(node as Record<string, unknown>)["shot"]]
          : []),
    ];
    const blocks = [
      object["blocking"],
      ...shots.map((shot) => typeof shot === "object" && shot !== null ? (shot as Record<string, unknown>)["staging"] : undefined),
    ];
    return blocks.some((block) => {
      if (typeof block !== "object" || block === null) return false;
      const cast = (block as Record<string, unknown>)["cast"];
      return Array.isArray(cast) && cast.some((figure) => typeof figure === "object" && figure !== null && "pose" in figure);
    });
  } catch {
    return false;
  }
}

/** Do these scene bytes carry per-key easing that strict schema-7 readers do not know? */
export function carriesStageEasing(raw: string): boolean {
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const object = value as Record<string, unknown>;
    const direct = Array.isArray(object["shots"]) ? object["shots"] : [];
    const flow = object["flow"];
    const nodes = typeof flow === "object" && flow !== null && Array.isArray((flow as Record<string, unknown>)["nodes"])
      ? (flow as Record<string, unknown>)["nodes"] as unknown[]
      : [];
    const shots = [
      ...direct,
      ...nodes.flatMap((node) =>
        typeof node === "object" && node !== null && (node as Record<string, unknown>)["kind"] === "shot"
          ? [(node as Record<string, unknown>)["shot"]]
          : []),
    ];
    return shots.some((shot) => {
      if (typeof shot !== "object" || shot === null) return false;
      const staging = (shot as Record<string, unknown>)["staging"];
      if (typeof staging !== "object" || staging === null) return false;
      const keys = (staging as Record<string, unknown>)["keys"];
      return Array.isArray(keys) && keys.some((key) =>
        typeof key === "object" && key !== null && ("easeIn" in key || "easeOut" in key));
    });
  } catch {
    return false;
  }
}

/** Do these scene bytes carry deterministic camera-rig settings or pins? */
export function carriesStageRig(raw: string): boolean {
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const object = value as Record<string, unknown>;
    const direct = Array.isArray(object["shots"]) ? object["shots"] : [];
    const flow = object["flow"];
    const nodes = typeof flow === "object" && flow !== null && Array.isArray((flow as Record<string, unknown>)["nodes"])
      ? (flow as Record<string, unknown>)["nodes"] as unknown[]
      : [];
    const shots = [
      ...direct,
      ...nodes.flatMap((node) =>
        typeof node === "object" && node !== null && (node as Record<string, unknown>)["kind"] === "shot"
          ? [(node as Record<string, unknown>)["shot"]]
          : []),
    ];
    return shots.some((shot) => {
      if (typeof shot !== "object" || shot === null) return false;
      const staging = (shot as Record<string, unknown>)["staging"];
      return typeof staging === "object" && staging !== null &&
        ("rig" in staging || "seed" in staging || "rigIntensity" in staging);
    });
  } catch {
    return false;
  }
}

/** Do these production.json bytes make the production a visual novel (turn 174)? */
export function carriesVisualNovel(raw: string): boolean {
  try {
    const value = JSON.parse(raw) as unknown;
    return typeof value === "object" && value !== null && (value as Record<string, unknown>)["kind"] === VISUAL_NOVEL_KIND;
  } catch {
    return false;
  }
}

/** Do these scene bytes carry a visual novel's beat on any shot (turn 174)? */
export function carriesBeat(raw: string): boolean {
  try { return orderedShots(parseSceneRecord(raw)).some(shot => shot.beat !== undefined); }
  catch { return false; }
}

/** The expanded playblast pin is strict; older readers must refuse instead of dropping the scene. */
export function carriesStageReferenceFrames(raw: string): boolean {
  try { return orderedShots(parseSceneRecord(raw)).some(shot => shot.staging?.playblast?.referenceFrames !== undefined); }
  catch { return false; }
}

/** Gait and optional object speed limits are strict authored fields (issue 1044). */
export function carriesStageSpeed(raw: string): boolean {
  try { return orderedShots(parseSceneRecord(raw)).some(shot => shot.staging?.performances?.some(track => track.keys.some(key => key.gait !== undefined)) || shot.staging?.objectMotions?.some(track => track.maxSpeed !== undefined)); }
  catch { return false; }
}

/** Performance ease and holds change interpolation only when authored (issue 1046). */
export function carriesStagePerformanceEase(raw: string): boolean {
  try { return orderedShots(parseSceneRecord(raw)).some(shot => shot.staging?.performances?.some(track => track.keys.some(key => key.easeIn !== undefined || key.easeOut !== undefined || key.hold !== undefined))); }
  catch { return false; }
}

/** Expanded Stage geometry, shot-local performance and camera lens/roll need schema 10. */
export function carriesStageConstruction(raw: string): boolean {
  try {
    const scene = parseSceneRecord(raw);
    const blocks = [scene.blocking, ...orderedShots(scene).map(shot => shot.staging)];
    return blocks.some(block => block && (
      block.cast?.some(f => f.parent !== undefined || f.y !== undefined || f.height !== undefined || f.facing !== undefined) ||
      block.sets?.some(s => s.vertices !== undefined || s.triangles !== undefined || s.shape !== undefined || s.rotation !== undefined || s.y !== undefined || s.group !== undefined || s.solid !== undefined)
    )) || orderedShots(scene).some(shot => shot.staging && (
      shot.staging.objectMotions !== undefined || shot.staging.performances !== undefined || shot.staging.authorship !== undefined || shot.staging.playblast?.sourceFingerprint !== undefined ||
      shot.staging.keys.some(k => k.anchorSpace !== undefined || k.roll !== undefined || k.focalMm !== undefined)
    ));
  } catch { return false; }
}

/** A location plate on the scene's strict blocking needs schema 84; an older reader would drop the scene (issue 1818). */
export const STAGE_PLATE_SCHEMA_VERSION = 84;
/** A board animatic pinned on the scene's strict boards needs schema 89 (issue 1824). */
export const STAGE_ANIMATIC_SCHEMA_VERSION = 89;
export function carriesStageAnimatic(raw: string): boolean {
  try { return (parseSceneRecord(raw).boards?.animatics?.length ?? 0) > 0; }
  catch { return false; }
}

/** A mark with a named pose beyond stand/sit/lie, a hand or a look needs schema 88 (issue 1821). */
export const STAGE_POSE_SCHEMA_VERSION = 88;
export function carriesStagePose(raw: string): boolean {
  try {
    return orderedShots(parseSceneRecord(raw)).some(shot => shot.staging?.performances?.some(track => track.keys.some(key =>
      key.hand !== undefined || key.look !== undefined || (key.pose !== undefined && key.pose !== "stand" && key.pose !== "sit" && key.pose !== "lie"))));
  } catch { return false; }
}

/** A camera key carrying its words needs schema 87 (issue 1820). */
export const STAGE_WORDS_SCHEMA_VERSION = 87;
export function carriesStageWords(raw: string): boolean {
  try { return orderedShots(parseSceneRecord(raw)).some(shot => shot.staging?.keys.some(key => key.frame !== undefined)); }
  catch { return false; }
}

/**
 * The schema a retained Stage review's draft needs (issue 1820). The draft is held in
 * `.staging/stage-reviews` before Keep, in the same strict shapes a scene carries, so it is fenced
 * as the scene that keeps it would be, before it is durable: otherwise an older build opens the
 * world and then fails to parse the pending review instead of refusing the world at open.
 */
export function stageDraftSchemaVersion(draft: StageConstructionDraft): number | null {
  const needed = Math.max(
    draft.plateCamera !== undefined ? STAGE_PLATE_SCHEMA_VERSION : 0,
    draft.sets.some(set => set.kit !== undefined) ? STAGE_KIT_SCHEMA_VERSION : 0,
    draft.sets.some(set => set.material !== undefined || set.surfaces !== undefined || set.colour !== undefined)
      || draft.lights !== undefined || draft.atmosphere !== undefined ? STAGE_LOOK_SCHEMA_VERSION : 0,
    draft.staging.keys.some(key => key.frame !== undefined) ? STAGE_WORDS_SCHEMA_VERSION : 0,
    draft.staging.performances?.some(track => track.keys.some(key =>
      key.hand !== undefined || key.look !== undefined || (key.pose !== undefined && key.pose !== "stand" && key.pose !== "sit" && key.pose !== "lie"))) ? STAGE_POSE_SCHEMA_VERSION : 0,
    draft.staging.position !== undefined ? PLACE_PLAN_SCHEMA_VERSION : 0,
  );
  return needed === 0 ? null : needed;
}

/** Materials, lights, atmosphere or a look-tagged playblast need schema 86 (issue 1825). */
export const STAGE_LOOK_SCHEMA_VERSION = 86;
export function carriesStageLook(raw: string): boolean {
  try {
    const scene = parseSceneRecord(raw);
    const shots = orderedShots(scene);
    const sets = [scene.blocking?.sets, ...shots.map(shot => shot.staging?.sets)].flatMap(list => list ?? []);
    return sets.some(set => set.material !== undefined || set.surfaces !== undefined || set.colour !== undefined)
      || scene.blocking?.lights !== undefined || scene.blocking?.atmosphere !== undefined
      || shots.some(shot => shot.staging?.playblast?.look !== undefined);
  } catch { return false; }
}

/** A kit item on any set entry — the scene's or a shot's override — needs schema 85 (issue 1819). */
export const STAGE_KIT_SCHEMA_VERSION = 85;
export function carriesStageKit(raw: string): boolean {
  try {
    const scene = parseSceneRecord(raw);
    return [scene.blocking?.sets, ...orderedShots(scene).map(shot => shot.staging?.sets)].some(sets => sets?.some(set => set.kit !== undefined));
  } catch { return false; }
}
export function carriesStagePlate(raw: string): boolean {
  try { return parseSceneRecord(raw).blocking?.plate !== undefined; }
  catch { return false; }
}

/**
 * A scene's place in the song (issue 3100; SPEC-012 R-VSETUP-19): `songWindow` on a setup draft's
 * scene and on the scene record creation makes of it. Both are strict, so a build before it
 * refuses the whole setup, and drops the scene on scan. Raised with the first draft update or
 * scene bytes that carry one. `mark-sections-from-scenes` needs no boundary of its own: it is
 * refused until a scene carries a window, and by then the world is past this one.
 *
 * 145, not the 135 it was cut with: the measurement reads raised worlds to 140–144 first, and a
 * build that reads 144 but not this would open a world at 144 holding windows and drop its scenes.
 */
export const SCENE_SONG_WINDOW_SCHEMA_VERSION = 145;
export function carriesSongWindow(raw: string): boolean {
  try { return parseSceneRecord(raw).songWindow !== undefined; }
  catch { return false; }
}

/**
 * A scene's board target (SPEC-035 R-4) is a field of the scene's strict `boards`. A build before
 * it passes the world's version check, fails to parse the scene and drops it on scan, so the world
 * is raised with the first scene written carrying one (codex on PR 3307). Clearing the target
 * leaves the world where it is. (149 follows 148, the production look; no open branch held it.)
 */
export const BOARD_TARGET_SCHEMA_VERSION = 149;
export function carriesBoardTarget(raw: string): boolean {
  try { return parseSceneRecord(raw).boards?.targetSec !== undefined; }
  catch { return false; }
}

/**
 * A shot's view of its place (issue 3367) is a strict shot field: a build before it fails to
 * parse the scene and drops it on scan, so the world is raised with the first scene written
 * carrying one. A shot whose view is cleared leaves the world where it is. (162 follows 156, the
 * clip storyboard: 157 to 161 are held by open branches; renumber at merge if they land later.)
 */
export const SHOT_VIEW_SCHEMA_VERSION = 162;
export function carriesShotView(raw: string): boolean {
  try { return orderedShots(parseSceneRecord(raw)).some(shot => shot.view !== undefined); }
  catch { return false; }
}

/**
 * A card's preview holds the scene it would write, read back as strictly as the scene itself, so
 * one whose shots name a view is the field's first write when Arke proposes it: the world is
 * raised before the card is kept, or a build before views fails to read the conversation.
 */
export function previewCarriesShotView(preview: ProductionCardPreview | undefined): boolean {
  if (preview?.kind !== "scene") return false;
  return [preview.before, preview.after].some((scene) => {
    if (scene === null || scene === undefined) return false;
    try { return orderedShots(scene).some((shot) => shot.view !== undefined); }
    catch { return false; }
  });
}

/**
 * A shot's performance note (issue 3449) is a strict shot field, as its view is: a build before it
 * fails to parse the scene and drops it on scan, so the world is raised with the first scene
 * written carrying one. A shot whose note is cleared leaves the world where it is. (170 follows
 * 168, the audio drama's sound design: 169 is held by an open branch; renumber at merge if
 * another lands on this one first.)
 */
export const SHOT_PERFORMANCE_SCHEMA_VERSION = 170;
export function carriesShotPerformance(raw: string): boolean {
  try { return orderedShots(parseSceneRecord(raw)).some(shot => shot.performance !== undefined); }
  catch { return false; }
}

/**
 * A card's preview holds the scene it would write, read back as strictly as the scene itself, so
 * one whose shots say how they are played is the field's first write when Arke proposes it: the
 * world is raised before the card is kept, or a build before the note fails to read the
 * conversation. Arke writes these notes on cards far more often than anyone types one.
 */
export function previewCarriesShotPerformance(preview: ProductionCardPreview | undefined): boolean {
  if (preview?.kind !== "scene") return false;
  return [preview.before, preview.after].some((scene) => {
    if (scene === null || scene === undefined) return false;
    try { return orderedShots(scene).some((shot) => shot.performance !== undefined); }
    catch { return false; }
  });
}

/**
 * Where everyone is as a shot opens and ends (issue 3453) is a strict shot field, as its
 * performance note is: a build before it fails to parse the scene and drops it on scan, so the
 * world is raised with the first scene written carrying one. A shot whose notes are cleared leaves
 * the world where it is. (173 follows 172, a view's references: 168 and 169 are held by open
 * branches; renumber at merge if another lands on this one first.)
 */
export const SHOT_WHEREABOUTS_SCHEMA_VERSION = 173;
export function carriesShotWhereabouts(raw: string): boolean {
  try { return orderedShots(parseSceneRecord(raw)).some(shot => shot.whereabouts !== undefined); }
  catch { return false; }
}

/**
 * A card's preview holds the scene it would write, read back as strictly as the scene itself, so
 * one whose shots say where everyone is is the field's first write when Arke proposes it: the
 * world is raised before the card is kept, or a build before the notes fails to read the
 * conversation. Arke is asked to write them on every shot it writes.
 */
export function previewCarriesShotWhereabouts(preview: ProductionCardPreview | undefined): boolean {
  if (preview?.kind !== "scene") return false;
  return [preview.before, preview.after].some((scene) => {
    if (scene === null || scene === undefined) return false;
    try { return orderedShots(scene).some((shot) => shot.whereabouts !== undefined); }
    catch { return false; }
  });
}

/**
 * A scene's Score (design turns 291 and 292, epic 3511) is a strict scene field, as a shot's
 * whereabouts are: a build before it fails to parse the scene and drops it on scan, so the world is
 * raised with the first scene written carrying one. A Score cleared leaves the world where it is.
 * (175 follows 174, a look's references.)
 */
export const SCENE_SCORE_SCHEMA_VERSION = 175;
export function carriesSceneScore(raw: string): boolean {
  try { return parseSceneRecord(raw).score !== undefined; }
  catch { return false; }
}

/**
 * A card's preview holds the scene it would write, read back as strictly as the scene itself, so a
 * Score Arke proposes on a card is the field's first write: the world is raised before the card is
 * kept, or a build before the Score fails to read the conversation.
 */
export function previewCarriesSceneScore(preview: ProductionCardPreview | undefined): boolean {
  if (preview?.kind !== "scene") return false;
  return [preview.before, preview.after].some((scene) => scene !== null && scene !== undefined && scene.score !== undefined);
}

/**
 * A Score's spotted sounds (design turn 294, step 2; SPEC-036 R-51) are a strict field of the Score,
 * which a build before them fails to parse, dropping the scene on scan: the world is raised with the
 * first scene written carrying one, and before a card that proposes one is kept. (195 follows 194, a
 * sound anchored to its picture.)
 */
export const SCENE_SCORE_SPOTS_SCHEMA_VERSION = 195;
export function carriesScoreSpots(raw: string): boolean {
  try { return parseSceneRecord(raw).score?.spots !== undefined; }
  catch { return false; }
}
export function previewCarriesScoreSpots(preview: ProductionCardPreview | undefined): boolean {
  if (preview?.kind !== "scene") return false;
  return [preview.before, preview.after].some((scene) => scene?.score?.spots !== undefined);
}

/** Older readers reject the whole scene if a strict spot names a first word. */
export const SCORE_WORD_LINK_SCHEMA_VERSION = 205;
export function carriesScoreWordLink(raw: string): boolean {
  try { return parseSceneRecord(raw).score?.spots?.some(spot => !!spot.followWord) ?? false; }
  catch { return false; }
}
export function previewCarriesScoreWordLink(preview: ProductionCardPreview | undefined): boolean {
  return preview?.kind === "scene" && [preview.before, preview.after].some(scene => scene?.score?.spots?.some(spot => !!spot.followWord));
}

/**
 * A shot that names the place's position its camera started from (design turn 285, issue 2302)
 * carries a strict staging field a build before the Plan drops the whole scene over, so the world
 * is raised with the first scene written carrying one. The boundary is the plan file's own.
 */
export function carriesStagePosition(raw: string): boolean {
  try { return orderedShots(parseSceneRecord(raw)).some(shot => shot.staging?.position !== undefined); }
  catch { return false; }
}

/** Evaluator-versioned playblast pins must not make a scene disappear in older readers (#1128). */
export function carriesStageEvaluatorVersion(raw: string): boolean {
  try { return orderedShots(parseSceneRecord(raw)).some(shot => shot.staging?.playblast?.evaluatorVersion !== undefined); }
  catch { return false; }
}
