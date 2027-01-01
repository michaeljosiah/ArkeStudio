import {
  artifactPicturePath,
} from "@arke-studio/contracts";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useNavigate } from "react-router";
import {
  type BorrowableArtifact,
  borrowableTakes,
  CLIP_DEFAULT_SEC,
  type MediaDestination,
  productionFrameRate,
  productionShape,
  libraryItemKey,
  pickableArtifacts,
  type ProductionBundle,
  type ProductionTimeline,
  type PerformanceRecord,
  type TimelineClip,
  type Shot,
  type Take,
  type TimelineClipId,
  type TimelineLibraryItem,
  resolveProductionArtifact,
  secondsToFrames,
  ulid,
  type ArtifactSidecar,
  orderedShots,
  performanceLineKey,
  resolvePerformanceLine,
  resolvedAuthoredDuration,
  shotCast,
  type Sheet,
} from "@arke-studio/contracts";
import { cx } from "../components/ui.js";
import {
  Film,
  Folder,
  Locate,
  Mic,
  Plus,
  Scroll,
  Search,
  Upload,
  VideoMark,
} from "../components/icons.js";
import { CutDialog as EditorDialog, EditorSheetSlot, useCutLayout } from "./editor-responsive.js";
import { SelectedReadPlacement } from "./editor-selected-read.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { Portrait } from "../components/portrait.js";
import { mediaUrl } from "../lib/media.js";
import { runtimeSeconds } from "../lib/format.js";
import { artifactDisplayName, artifactsForProduction, type LinkName } from "../lib/artifact-view.js";
import {
  acceptedTakeId,
  mediaTakeFor,
  takesForShot,
} from "../lib/selectors.js";
import { ARTIFACT_DRAG_TYPE, LANE_DRAG_PICTURE, LANE_DRAG_SOUND, SHOT_DRAG_TYPE, setLibraryDrag } from "./editor-audio.js";
import { type DroppedKind } from "../lib/clip-gesture.js";
import {
  subscribeWorldArtifacts,
  browseWorldArtifacts,
} from "../lib/store.js";
import { Wave } from "../components/wave.js";
import { takeMediaPath } from "../lib/take-presentation.js";
import { COARSE_QUERY, useMediaQuery } from "../lib/media-query.js";
import { isSong, offersSong } from "../lib/song.js";
import { textHash } from "./scene-workspace/line-doors.js";

/**
 * Below this width the Library is a drawer (the SPEC-039 editor shell in `fidelity.css`): kept
 * off screen until it is opened, and closed again by its own control or Escape. Above it the
 * column is always shown and `open` says nothing.
 */
export const LIBRARY_DRAWER_QUERY = "(max-width: 1199px)";

/**
 * How a clip's source is named in the Library's use index: the kind, and the thing it points at.
 *
 * A performance carries a shot id too, and keying it by that shot would file it under the shot's
 * row — where the row's `Locate` would then walk onto a clip the row does not stand for. It keeps
 * its own immutable identity; the dialogue row asks for that exact performance and hash.
 */
function clipSourceKey(source: TimelineClip["source"]): string {
  switch (source.kind) {
    case "shot":
      return `shot:${source.shotId}`;
    case "take":
      return `take:${source.takeId}`;
    case "artifact":
      return `artifact:${source.artifactId}`;
    case "performance":
      return `performance:${source.performanceId}:${source.sourceHash}:${source.shotId}`;
    // Text is not in the Library (SPEC-065 R-1): a key no row asks for.
    case "text":
      return "text";
  }
}

/** A file being imported, as the Library lists it until its row is real (issue 1035). */
export interface PendingImport {
  requestId: string;
  files: Array<{ name: string; sizeBytes: number }>;
  /** Set once the import answered: what failed, by position, with the reason; empty when all landed. */
  failures: Array<{ index: number; reason: string }> | null;
  /** Where the drop was aimed, so the lane draws its slot until the clip is real. */
  destination: MediaDestination;
}

/** Bytes as a person reads them on a row. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** A row's picture: the file's own, its poster, or the kind's mark when neither arrives (issue 1037). */
function MediaThumb({ slug, path, fallback }: { slug: string | undefined; path: string | null; fallback: React.ReactNode }) {
  const [failed, setFailed] = useState<string | null>(null);
  const pictureKey = `${slug ?? ""}|${path ?? ""}`;
  if (path === null || slug === undefined || failed === pictureKey) return <>{fallback}</>;
  return <img className="fy-artrow__img" src={mediaUrl(slug, path)} alt="" draggable={false} onError={() => setFailed(pictureKey)} />;
}

export type LibraryFilter = "all" | "unused" | "needs-take" | "audio";
export type LibraryRequest = { filter: LibraryFilter; serial: number; worldFiles?: boolean; reading?: TimelineClip };
/** The kind filter (issue 1033): what a row is, beside where it stands. */
type LibraryKind = "all" | "shots" | "video" | "image" | "audio";

/**
 * The world's artifacts, beside the cut (82a; issue 1033).
 *
 * Every placeable artifact of the production's view of the world is listed directly — image,
 * board, video, audio — the way the design draws uploads and takes as one kind of thing. The
 * record's Library set still curates shots (brought in by scene through the picker) and is
 * kept in step as artifacts are placed, but it no longer stands between a person and a file.
 * Rows are drag sources and offer the click paths to the same placements; the panel never
 * places anything itself, because a placement needs a time and only the lane knows one.
 */
export function ArtifactPanel({
  worldId,
  artifacts,
  sheets,
  slug,
  production,
  timeline,
  playheadFrame,
  usedArtifactIds,
  usedShotIds,
  library,
  linkName,
  fileKinds,
  pendingImports,
  onDismissImport,
  onOpenPicker,
  onAddLine,
  onAddArtifact,
  onPlaceAtPlayhead,
  onOverlayArtifact,
  onRemoveFromLibrary,
  onImport,
  onAddShot,
  onAppendShot = null,
  onLocate,
  worlds = [],
  onBorrow = null,
  productions = [],
  onBorrowTake = null,
  onUseAsSong = null,
  initialFilter = "all",
  filterRequest = null,
  open,
  onClose,
  panelRef,
  foot,
  effects,
  transitions,
  score,
}: {
  worldId: string | undefined;
  artifacts: readonly ArtifactSidecar[];
  /** The world's sheets, so a shot is found by who is in it and where its scene is set. */
  sheets: readonly Sheet[];
  slug: string | undefined;
  production: ProductionBundle | null | undefined;
  /** The base every use is looked up on (R-8, R-11); null while there is no editable record. */
  timeline: ProductionTimeline | null;
  playheadFrame: number;
  usedArtifactIds: ReadonlySet<string>;
  usedShotIds: ReadonlySet<string>;
  /** What the record's Library holds: the shots, and the artifacts placed so far. */
  library: readonly TimelineLibraryItem[];
  /** How a link is spelled to a person, the Artifacts page's rule (issue 1005). */
  linkName: LinkName;
  /** Desktop files over the window right now: the whole panel becomes the target (issue 1035). */
  fileKinds: readonly DroppedKind[] | null;
  pendingImports: readonly PendingImport[];
  /** Takes one row off — the file at `index` of that request — never the whole batch. */
  onDismissImport: (requestId: string, index: number) => void;
  /** The shot picker, offered only when the production has shots to bring in. */
  onOpenPicker: (() => void) | null;
  /** A read line lands on Dialogue (the Audio screen's rows, kept here since it redirects; R-1). */
  onAddLine: ((take: Take, shot: Shot, sceneNumber: number) => void) | null;
  onAddArtifact: ((artifact: ArtifactSidecar) => void) | null;
  onPlaceAtPlayhead: ((artifact: ArtifactSidecar) => void) | null;
  onOverlayArtifact: ((artifact: ArtifactSidecar) => void) | null;
  /** Take a record entry off the Library: for media the world no longer has, or cannot use here. */
  onRemoveFromLibrary: ((item: TimelineLibraryItem) => void) | null;
  onImport: ((files?: File[]) => void) | null;
  onAddShot: ((shotId: string) => void) | null;
  onAppendShot?: ((shotId: string) => void) | null;
  /** Select one use and bring the playhead to it (R-11, R-16). */
  onLocate: (clipId: TimelineClipId, startFrame: number) => void;
  /** The worlds this studio holds, so the Library can browse another one's shelf (issue 1033). */
  worlds?: readonly { worldId: string; slug: string; name: string }[];
  /** Copy a file from another world into this one, as the reference picker borrows an image (issue 972). */
  onBorrow?: ((slug: string, file: string) => void) | null;
  /** The world's productions, so the Library can list another one's shots (issue 2953). */
  productions?: readonly ProductionBundle[];
  /** Copy another production's accepted take into this Library, under the name its row reads. */
  onBorrowTake?: ((productionId: string, takeId: string, name: string) => void) | null;
  /** Make a sound file the production's song (issue 3088); null while a press is out. */
  onUseAsSong?: ((artifact: ArtifactSidecar) => void) | null;
  initialFilter?: LibraryFilter;
  /** A filter asked for from outside the panel, such as the Cut's Choose the song; each serial once. */
  filterRequest?: LibraryRequest | null;
  open: boolean;
  onClose: () => void;
  panelRef: RefObject<HTMLElement | null>;
  foot?: React.ReactNode;
  effects?: React.ReactNode;
  transitions?: React.ReactNode;
  score?: React.ReactNode;
}) {
  const [section, setSection] = useState<"media" | "effects" | "transitions" | "score">("media");
  const navigate = useNavigate();
  const { phone } = useCutLayout();
  const touch = useMediaQuery(COARSE_QUERY);
  const remote = isRemoteSession();
  const [findOpen, setFindOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<LibraryFilter>(initialFilter);
  const [kindFilter, setKindFilter] = useState<LibraryKind>("all");
  const [picked, setPicked] = useState<string | null>(null);
  const focusReading = useRef(false);
  const [over, setOver] = useState(false);
  /*
   * Another world's shelf, read-only, while it is chosen (issue 1033). The rows arrive by event
   * under a request id, like the reference picker's images; choosing this world again drops them.
   */
  const [browseSlug, setBrowseSlug] = useState<string | null>(null);
  const [foreign, setForeign] = useState<{ slug: string; rows: BorrowableArtifact[] | null; error: string | null } | null>(null);
  useEffect(() => {
    if (browseSlug === null) {
      setForeign(null);
      return;
    }
    setSceneFilter("all");
    const requestId = ulid();
    setForeign({ slug: browseSlug, rows: null, error: null });
    const unsubscribe = subscribeWorldArtifacts((result) => {
      if (result.requestId !== requestId) return;
      setForeign({ slug: browseSlug, rows: result.artifacts, error: result.error ?? null });
    });
    browseWorldArtifacts(browseSlug, requestId);
    return unsubscribe;
  }, [browseSlug]);
  // Another production of this world, chosen in the same select (issue 2953). Its shots are in
  // the bundle already, so there is nothing to ask for; one deleted since reads as not chosen.
  const [browseProduction, setBrowseProduction] = useState<string | null>(null);
  const others = productions.filter((candidate) => candidate.meta.id !== production?.meta.id);
  const other = browseProduction === null ? null : (others.find((candidate) => candidate.meta.id === browseProduction) ?? null);
  // Every file this production can place, its own and the world's, chosen in the same select (issue 3095).
  const [worldShelf, setWorldShelf] = useState(false);
  const worldName = (slug: string): string => worlds.find((world) => world.slug === slug)?.name ?? slug;
  // A shelf browsed from another world is that world's only while this one is open; the screen
  // can outlive a world change, and the shelf it was browsing may be the world it is now in.
  useEffect(() => {
    setBrowseSlug(null);
    setBrowseProduction(null);
    setWorldShelf(false);
  }, [worldId, production?.meta.id]);
  // A filter asked for from outside lands on this world's media rows: the Cut's Choose the song
  // shows Audio, which shows nothing from Effects or Transitions (codex on PR 3118), and the song
  // is never another world's or another production's. It is often this world's, though: a song
  // dropped into World Chat or setup is a world upload, which This production does not list
  // (issue 3095), so Choose the song opened an empty Audio list. The ask says when it wants the
  // world's files.
  useEffect(() => {
    if (filterRequest === null) return;
    setSection("media");
    setFilter(filterRequest.filter);
    setKindFilter("all");
    setBrowseSlug(null);
    setBrowseProduction(null);
    setWorldShelf(filterRequest.worldFiles === true);
    if (filterRequest.reading) {
      setQuery("");
      setSceneFilter("all");
      setPicked(clipSourceKey(filterRequest.reading.source));
      focusReading.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterRequest?.serial]);
  /*
   * Which use Locate reached last, per item (R-11): the next press goes on from there, and the
   * last use wraps to the first. View state, never written — Locate selects and seeks only.
   */
  const located = useRef(new Map<string, { id: TimelineClipId; frame: number }>());
  const normalQuery = query.trim().toLocaleLowerCase();
  const takesById = new Map((production?.takes ?? []).map((take) => [take.id, take] as const));
  const inLibrary = new Set(library.map(libraryItemKey));
  const [sceneFilter, setSceneFilter] = useState<string>("all");
  // Scene controls exist only where there are shots to frame by (issue 1033): an artifact-only
  // cut has no scene to select and no scene to add.
  const hasShots = (production?.scenes ?? []).some((scene) => orderedShots(scene).length > 0);
  // The panel outlives a production change. A shot-only filter chosen for the last production
  // has no control left on one without shots, and would empty the list with nothing pressed to
  // say why; it falls back to everything.
  useEffect(() => {
    if (hasShots) return;
    if (filter === "needs-take") setFilter("all");
    if (kindFilter === "shots") setKindFilter("all");
  }, [hasShots, production?.meta.id, filter, kindFilter]);
  /*
   * A closed drawer draws its shell and nothing else (issue 1157).
   *
   * Everything below this line is the rows: every shot, line and file indexed, filtered and
   * rendered. A closed panel used to do all of it on every render — and the transport re-renders
   * the screen four times a second while the film plays — for a list the CSS had translated off
   * screen. The shell stays because the screen holds it: the ref the toggle focuses into once
   * the rows are back, the id its button controls, the `data-open` the drawer's own styles read.
   * What a person set stays in the hooks above — the search, the filters, the picked row, the
   * shelf being browsed, where Locate got to — so reopening finds the panel as it was left.
   * Above the breakpoint the column is always shown and `open` is not consulted.
   */
  // A selected read can outlive an unrelated scene edit. Its wording, speaker and stable line
  // identify it (SPEC-044 R-16); hashing is read-only and never changes the selection.
  const performanceTexts = useMemo(() => (production?.performances ?? []).flatMap(record => {
    const scene = production?.scenes.find(value => value.id === record.target.sceneId);
    const line = scene && resolvePerformanceLine(scene, record.target.shotId, record.target.blockId);
    return line?.ok ? [[record.id, line.text] as const] : [];
  }), [production?.scenes, production?.performances]);
  const wordingKey = JSON.stringify(performanceTexts);
  const [wording, setWording] = useState<{ key: string; hashes: Record<string, string> }>({ key: "", hashes: {} });
  useEffect(() => {
    let active = true;
    void Promise.all(performanceTexts.map(async ([id, text]) => [id, await textHash(text)] as const))
      .then(entries => { if (active) setWording({ key: wordingKey, hashes: Object.fromEntries(entries) }); })
      .catch(() => { if (active) setWording({ key: wordingKey, hashes: {} }); });
    return () => { active = false; };
  }, [wordingKey]);
  const drawer = useMediaQuery(LIBRARY_DRAWER_QUERY);
  if (drawer && !open) {
    return <aside ref={panelRef} className="fy-artpanel" id="cut-library" data-open={false} aria-label="Library" />;
  }
  // The panel can outlive a production change (the router keeps the screen); a scene of the last
  // production is no filter here. Nor is any scene while another world's shelf is shown: its
  // files belong to no scene of this production, so the control goes and the scope is every row.
  const sceneScope = hasShots && browseSlug === null && other === null && !worldShelf && (production?.scenes ?? []).some((scene) => scene.id === sceneFilter) ? sceneFilter : "all";
  const shots = (production?.scenes ?? []).flatMap((scene) =>
    orderedShots(scene).filter((shot) => inLibrary.has(`shot:${shot.id}`)).map((shot) => {
      const takeId = production ? acceptedTakeId(production, shot.id) : null;
      const take = takeId === null ? null : (takesById.get(takeId) ?? null);
      return { scene, shot, take, path: take && production ? takeMediaPath(production, take) : null };
    }),
  );
  /*
   * Where each source is used, indexed once rather than searched once per row.
   *
   * Every row asks the record the same question — where does this appear — and each answer used
   * to walk every clip on every track and sort what it found. A world with a few hundred files
   * over a timeline of a few hundred clips made that tens of thousands of clip visits for one
   * render, on a panel that renders whether or not it is open and re-renders four times a second
   * while the film plays. One pass builds the answer for every row at once.
   */
  const usesIndex = new Map<string, TimelineClip[]>();
  for (const track of timeline?.tracks ?? []) {
    for (const clip of track.clips) {
      const key = clipSourceKey(clip.source);
      const found = usesIndex.get(key);
      if (found === undefined) usesIndex.set(key, [clip]);
      else found.push(clip);
    }
  }
  for (const uses of usesIndex.values()) uses.sort((a, b) => a.startFrame - b.startFrame);
  const usesOf = (key: string) => usesIndex.get(key) ?? [];
  const shape = production && productionShape(production.meta);
  const canMoveReading = shape?.medium === "video" && (shape.kind === "film" || shape.kind === "series") &&
    !production?.spine && production?.timeline?.status === "ready" && !!production.timeline.hash;
  const laneOf = (artifact: ArtifactSidecar): string | null =>
    artifact.kind === "audio" ? "Audio" : artifact.kind === "video" || artifact.kind === "image" || artifact.kind === "board" ? "Picture" : null;

  /*
   * One flat list, in the target's density (R-8a): accepted takes and shots waiting for one,
   * then filed artifacts. Every row states where it lands; a row that cannot be placed says why
   * and stays in the list (R-12).
   */
  interface LibraryItem {
    key: string;
    name: string;
    sub: string;
    subTone: "muted" | "destructive";
    thumb: React.ReactNode;
    lane: string | null;
    why: string | null;
    used: boolean;
    uses: TimelineClip[];
    add: (() => void) | null;
    placeAt?: (() => void) | null;
    remove?: (() => void) | null;
    drag: string | null;
    /** The clip's length once placed, for the landing rectangle a lane draws under the drag. */
    durationFrames: number | null;
    search: string;
    kind: "take" | "shot" | "artifact" | "line";
    artifactKind?: ArtifactSidecar["kind"];
    overlay?: (() => void) | null;
    /** The scenes this row belongs to: a shot's own, an artifact's links. */
    scenes: string[];
    /** A spoken line's shot, and what has been read of it. */
    line?: { shotId: string; status: string; sceneId?: string; placement?: PerformanceRecord };
    /** The file, when the name shown is a known name rather than the file's. */
    file?: string;
    /** Use as the song (issue 3088), offered on a sound file of a production cut to one. */
    song?: (() => void) | null;
  }
  const frameRate = production ? productionFrameRate(production.meta) : 24;
  // Names by sheet id, built once: the search reads a shot's cast and place by name, and this panel renders four times a second in playback.
  const sheetNames = new Map(sheets.map((sheet) => [sheet.id as string, sheet.name]));
  const shotItems: LibraryItem[] = shots.map(({ scene, shot, take, path }) => {
    const used = usedShotIds.has(shot.id);
    const line = shot.audio?.line ?? "";
    const people = shotCast(scene, shot, sheets).map((id) => sheetNames.get(id) ?? "").join(" ");
    const place = sheetNames.get(scene.inherits?.location ?? "") ?? "";
    const takeNumber = take && production ? takesForShot(production, shot.id)
      .filter((candidate) => mediaTakeFor(production, candidate) !== null || candidate.completedAt === undefined)
      .findIndex((candidate) => candidate.id === take.id) + 1 : 0;
    return {
      key: `shot:${shot.id}`,
      name: `Shot ${shot.number} · ${shot.title}`,
      sub: take === null ? "no accepted take" : `Scene ${scene.number}${takeNumber > 0 ? ` · Take ${takeNumber}` : " · accepted take"}`,
      subTone: take === null ? "destructive" : "muted",
      thumb: take && path ? <Portrait worldSlug={slug} path={path} label="" radius={4} /> : <Film size={12} />,
      lane: "Picture",
      why: null,
      used,
      uses: usesOf(`shot:${shot.id}`),
      add: phone && onAppendShot ? () => onAppendShot(shot.id) : onAddShot !== null && !used ? () => onAddShot(shot.id) : null,
      placeAt: phone && onAddShot ? () => onAddShot(shot.id) : null,
      drag: take !== null && path !== null ? `shot:${shot.id}` : null,
      durationFrames: shot.durationSec !== undefined ? Math.max(1, secondsToFrames(shot.durationSec, frameRate)) : null,
      search: `${scene.number} ${scene.title} ${shot.number} ${shot.title} ${shot.id} ${take?.id ?? ""} ${line} ${people} ${place}`,
      kind: take === null ? "shot" : "take",
      scenes: [scene.id],
    };
  });
  // Every placeable file the production can see (SPEC-020 R-13), newest first, plus whatever
  // the record's Library still names — a document (R-12), a file the world has lost, or one
  // retired or replaced since it was placed: its row is the one place its uses can be found
  // and its membership taken off.
  const placeableKinds = new Set<ArtifactSidecar["kind"]>(["audio", "video", "image", "board"]);
  const visible = new Set(artifactsForProduction(artifacts, production?.meta.id).map((artifact) => artifact.id));
  const onShelf = new Set(pickableArtifacts([...artifacts]).map((artifact) => artifact.id));
  /*
   * What "This production" lists (issue 3095): the files it owns, the ones its record's Library
   * holds or its tracks place, its song, and the ones made for it — linked to it, to one of its
   * scenes or to one of its shots. A world upload names no production, and counting every one as
   * this production's listed another film's clips and songs in a new production. The world's
   * other files are one choice away, under Browse world.
   */
  const madeFor = new Set(production ? [production.meta.id, ...production.scenes.flatMap((scene) => [scene.id, ...orderedShots(scene).map((shot) => shot.id)])] : []);
  const ours = (artifact: ArtifactSidecar): boolean =>
    (production !== null && production !== undefined && artifact.production === production.meta.id) ||
    inLibrary.has(`artifact:${artifact.id}`) || usesIndex.has(`artifact:${artifact.id}`) ||
    production?.spine?.trackArtifactId === artifact.id || artifact.links.some((link) => madeFor.has(link));
  const worldFile = (artifact: ArtifactSidecar): boolean => onShelf.has(artifact.id) && placeableKinds.has(artifact.kind) && visible.has(artifact.id);
  const worldOnly = artifacts.some((artifact) => worldFile(artifact) && !ours(artifact));
  const shelf = artifacts
    .filter((artifact) => (worldFile(artifact) && (worldShelf || ours(artifact))) || inLibrary.has(`artifact:${artifact.id}`))
    .sort((a, b) => b.created.localeCompare(a.created));
  const artifactItems: LibraryItem[] = shelf.map((artifact) => {
    const lane = laneOf(artifact);
    const file = artifact.file.split("/").pop() ?? artifact.file;
    const name = artifactDisplayName(artifact, linkName);
    const access = resolveProductionArtifact(artifacts, artifact.id, production?.meta.id ?? "");
    const gone = onShelf.has(artifact.id) ? null : artifact.retiredAt !== undefined ? "retired from the shelf" : "replaced by a newer file";
    const why = access.ok ? gone : access.reason;
    const duration = artifact.mediaInfo?.durationSec;
    const still = artifact.kind === "image" || artifact.kind === "board";
    const glyph = artifact.kind === "audio" ? <Wave seed={artifact.file} width={34} height={12} /> : artifact.kind === "video" ? <VideoMark size={12} /> : still ? <Film size={12} /> : <Scroll size={12} />;
    const item: TimelineLibraryItem = { kind: "artifact", artifactId: artifact.id };
    // Where a borrow came from (issue 1033): filing's provenance, spelled with the world's name.
    // A shot of another production says which (issue 2953); one deleted since keeps its id.
    const source = artifact.origin.by === "user" ? artifact.origin.importedFrom : undefined;
    const from = source?.startsWith("world:") ? `from ${worldName(source.slice(6))}`
      : source?.startsWith("production:") ? `from ${productions.find((candidate) => candidate.meta.id === source.slice(11))?.meta.title ?? source.slice(11)}` : null;
    const theSong = production ? isSong(production, artifact.id) : false;
    return {
      key: `artifact:${artifact.id}`,
      name,
      sub: why ?? (lane === null ? `${artifact.kind} · no picture or sound to place` : [artifact.kind, duration !== undefined ? runtimeSeconds(duration) : null, from, theSong ? "the song" : null].filter((part) => part !== null).join(" · ")),
      subTone: why === null ? "muted" : "destructive",
      thumb: <MediaThumb slug={slug} path={why !== null ? null : artifactPicturePath(artifact)} fallback={glyph} />,
      lane,
      why: why ?? (lane === null ? `a ${artifact.kind} has no picture or sound to place` : null),
      used: usedArtifactIds.has(artifact.id),
      uses: usesOf(`artifact:${artifact.id}`),
      add: why === null && onAddArtifact !== null && lane !== null ? () => onAddArtifact(artifact) : null,
      placeAt: why === null && onPlaceAtPlayhead !== null && lane === "Picture" ? () => onPlaceAtPlayhead(artifact) : null,
      overlay: why === null && onOverlayArtifact && ["video", "image", "board"].includes(artifact.kind) ? () => onOverlayArtifact(artifact) : null,
      song: why === null && !theSong && onUseAsSong !== null && production && offersSong(production, artifact) ? () => onUseAsSong(artifact) : null,
      // Membership comes off from the row once the record has no more use for it: an unavailable
      // file's, or an available one's after its last clip is gone — deleting a clip leaves the
      // membership behind, and the picker offers shots only, so nowhere else could take it off.
      remove: (why !== null || !usedArtifactIds.has(artifact.id)) && onRemoveFromLibrary !== null && inLibrary.has(`artifact:${artifact.id}`) ? () => onRemoveFromLibrary(item) : null,
      drag: why !== null || lane === null ? null : artifact.id,
      durationFrames: still ? secondsToFrames(CLIP_DEFAULT_SEC, frameRate) : duration !== undefined ? Math.max(1, secondsToFrames(duration, frameRate)) : null,
      search: `${name} ${artifact.file} ${artifact.kind} ${artifact.links.join(" ")}`,
      kind: "artifact",
      artifactKind: artifact.kind,
      scenes: [...artifact.links],
      ...(name !== file ? { file } : {}),
    };
  });
  for (const item of library) {
    if (item.kind !== "artifact" || artifacts.some(artifact => artifact.id === item.artifactId)) continue;
    artifactItems.push({ key: libraryItemKey(item), name: item.artifactId, sub: "Missing media", subTone: "destructive", thumb: <Film size={12} />,
      lane: null, why: "This world does not have the media. Remove it from the Library or import the file.", used: usedArtifactIds.has(item.artifactId),
      uses: usesOf(`artifact:${item.artifactId}`), add: null,
      remove: onRemoveFromLibrary === null ? null : () => onRemoveFromLibrary(item),
      drag: null, durationFrames: null, search: item.artifactId, kind: "artifact", scenes: [] });
  }
  // Every spoken line in the story (the Audio screen's dialogue rows): read or not, with the way
  // to read it, and a place on Dialogue once it is. Under `All` only the lines of shots in the
  // Library show; the audio filter shows them all, as the Audio address did.
  const lineItems: LibraryItem[] = (production?.scenes ?? []).flatMap((scene) => {
    const shots = orderedShots(scene);
    const spoken = scene.script?.blocks.filter(block => block.kind === "dialogue" && block.text.trim()) ?? [];
    // A block can span several shots. Follow its selection, falling back
    // to the first covering shot just as the table read does.
    const owners = new Map(spoken.map(block => {
      const covered = shots.filter(shot => shot.covers?.some(cover => cover.blockId === block.id));
      const chosen = covered.filter(shot => production?.performanceReview.selections[
        performanceLineKey({ sceneId: scene.id, shotId: shot.id, blockId: block.id })
      ]?.performanceId);
      return [block.id, chosen.length ? chosen : covered.slice(0, 1)];
    }));
    return shots
      .map(shot => {
        const { audio } = shot;
        const covered = spoken.filter(block => shot.covers?.some(cover => cover.blockId === block.id));
        if (covered.length) {
          return covered.filter(block => owners.get(block.id)?.includes(shot)).map(block => ({
            shot, blockId: block.id, text: block.text, speaker: block.speaker,
            number: covered.length > 1 ? covered.indexOf(block) + 1 : undefined,
            legacy: covered.length === 1 && audio?.line === block.text && audio.speaker === block.speaker,
          }));
        }
        return (audio?.kind === "vo" || audio?.kind === "dialogue") && audio.line?.trim()
          ? [{ shot, blockId: undefined, text: audio.line, speaker: audio.speaker, number: undefined, legacy: true }] : [];
      }).flat()
      .map(({ shot, blockId, text, speaker, number, legacy }) => {
        // The newest read that can play: a fresh `Again` still running does not take the last good one away.
        const voice = production && legacy ? [...takesForShot(production, shot.id)].reverse().filter((take) => take.kind === "voice") : [];
        const read = voice.find((take) => take.completedAt !== undefined && take.media !== undefined) ?? null;
        const reading = voice.some((take) => take.completedAt === undefined);
        const authored = resolvePerformanceLine(scene, shot.id, blockId);
        const selection = authored.ok ? production?.performanceReview.selections[performanceLineKey({ sceneId: scene.id, shotId: shot.id, blockId: authored.blockId })] : undefined;
        const saved = (production?.performances ?? []).filter(record => record.target.productionId === production?.meta.id
          && record.target.sceneId === scene.id && record.target.shotId === shot.id
          && authored.ok && record.target.blockId === authored.blockId);
        const performance = saved.find(record => record.id === selection?.performanceId) ?? saved.at(-1);
        const missingSelection = !!selection?.performanceId && !saved.some(record => record.id === selection.performanceId);
        const decision = performance && production?.performanceReview.reviews.filter(review => review.performanceId === performance.id).at(-1)?.decision;
        const hash = wording.key === wordingKey && performance ? wording.hashes[performance.id] : undefined;
        const earlier = performance && authored.ok && (performance.target.speakerSheetId !== authored.speakerSheetId
          || (hash !== undefined && performance.target.authoredTextHash !== hash));
        const hasPerformance = performance !== undefined || missingSelection;
        const status = missingSelection ? "read unavailable" : performance ? earlier ? "earlier read"
          : hash === undefined ? "saved read" : decision === "reject" ? "rejected read" : decision !== "accept" ? "needs review"
          : selection?.performanceId === performance.id ? "selected read" : "saved read"
          : read !== null ? "read" : reading ? "reading…" : "not generated";
        const uses = performance && !missingSelection ? usesOf(`performance:${performance.id}:${performance.provenance.outputHash}:${shot.id}`) : hasPerformance || read === null ? [] : usesOf(`take:${read.id}`);
        const placement = performance && selection?.performanceId === performance.id && decision === "accept" &&
          hash !== undefined && !earlier && (!uses.length || (canMoveReading && uses.length === 1)) &&
          onAddLine && !remote && worldId ? performance : undefined;
        return {
          key: blockId ? `line:${shot.id}:${blockId}` : `line:${shot.id}`,
          name: `“${text.trim()}”`,
          // The speaker is a sheet's slug: its name when the world has the sheet.
          sub: `SH ${shot.number}${number ? ` · Line ${number}` : ""} · ${sheets.find(sheet => sheet.id === speaker)?.name ?? speaker ?? shot.audio?.kind ?? "line"}`,
          subTone: "muted" as const,
          thumb: <Mic size={12} />,
          lane: "Dialogue",
          why: hasPerformance ? (missingSelection ? "The selected read is unavailable. Open the scene to review it."
            : earlier ? "This read belongs to an earlier line. Open the scene to review it."
            : uses.length || placement ? null : "Open the scene to review the saved read and its placement.") : read === null ? "read the line first" : null,
          used: uses.length > 0,
          uses,
          add: !hasPerformance && read !== null && read.completedAt !== undefined && onAddLine !== null ? () => onAddLine(read, shot, scene.number) : null,
          drag: null,
          durationFrames: null,
          search: `${scene.number} ${scene.title} ${shot.number} ${shot.title} ${shot.id} ${speaker ?? ""} ${text} line`,
          kind: "line" as const,
          scenes: [scene.id],
          line: { shotId: shot.id, status, ...(hasPerformance || !legacy ? { sceneId: scene.id } : {}), ...(placement ? { placement } : {}) },
        };
      });
  });
  const passes = (item: LibraryItem): boolean => {
    if (sceneScope !== "all" && !item.scenes.includes(sceneScope)) return false;
    if (item.kind === "line" && filter !== "audio" && !inLibrary.has(`shot:${item.line!.shotId}`)) return false;
    if (kindFilter === "shots" && item.kind !== "shot" && item.kind !== "take") return false;
    if (kindFilter === "video" && item.artifactKind !== "video") return false;
    if (kindFilter === "image" && item.artifactKind !== "image" && item.artifactKind !== "board") return false;
    if (kindFilter === "audio" && item.artifactKind !== "audio" && item.kind !== "line") return false;
    if (filter === "needs-take" && item.kind !== "shot") return false;
    if (filter === "audio" && !((item.kind === "artifact" && item.lane === "Audio") || item.kind === "line")) return false;
    if (filter === "unused" && (item.used || item.kind === "shot")) return false;
    if (filter === "all" && item.kind === "shot") return true;
    return normalQuery === "" || item.search.toLocaleLowerCase().includes(normalQuery);
  };
  // The world's shelf is files: this production's shots and lines stay on its own list.
  const items = (worldShelf ? artifactItems : [...shotItems, ...lineItems, ...artifactItems]).filter((item) => passes(item) && (normalQuery === "" || item.search.toLocaleLowerCase().includes(normalQuery)));
  const narrowed = normalQuery !== "" || filter !== "all" || kindFilter !== "all" || sceneScope !== "all";
  const foreignRows = (foreign?.rows ?? []).filter((row) => {
    // The pressed filter still means what it says on another world's rows: no shots, no takes
    // to need, nothing already in the cut; Audio keeps only sound.
    if (kindFilter === "shots" || filter === "needs-take") return false;
    if (filter === "audio" && row.kind !== "audio") return false;
    if (kindFilter === "video" && row.kind !== "video") return false;
    if (kindFilter === "image" && row.kind !== "image" && row.kind !== "board") return false;
    if (kindFilter === "audio" && row.kind !== "audio") return false;
    return normalQuery === "" || `${row.name} ${row.file} ${row.kind}`.toLocaleLowerCase().includes(normalQuery);
  });
  // Another production's rows are its accepted clips: nothing to need a take, no sound, no still.
  const otherRows = other === null || filter === "needs-take" || filter === "audio" || kindFilter === "image" || kindFilter === "audio" ? []
    : borrowableTakes(other).map((row) => ({ ...row, name: `Shot ${row.shot.number} · ${row.shot.title}` }))
      .filter((row) => normalQuery === "" || row.name.toLocaleLowerCase().includes(normalQuery));
  const browsing = foreign !== null;
  const shown = other !== null ? otherRows.length : browsing ? foreignRows.length : items.length;
  const locate = (item: LibraryItem) => {
    if (item.uses.length === 0) return;
    const last = located.current.get(item.key);
    const index = last === undefined ? -1 : item.uses.findIndex((use) => use.id === last.id);
    // A repeat with the playhead still where Locate left it goes on to the next use, and the
    // last wraps to the first; a playhead that moved since starts over from where it is.
    const next =
      last !== undefined && index >= 0 && last.frame === playheadFrame
        ? item.uses[(index + 1) % item.uses.length]!
        : (item.uses.find((use) => use.startFrame >= playheadFrame) ?? item.uses[0]!);
    located.current.set(item.key, { id: next.id, frame: next.startFrame });
    onLocate(next.id, next.startFrame);
  };
  const filesOver = fileKinds !== null && fileKinds.length > 0 && onImport !== null;

  return (
    <EditorSheetSlot sheet={phone} open={open} onClose={onClose} title="Library" className="fy-cut-library-sheet"
      footer={<><span>{section === "score" ? "Scene music" : section === "effects" ? "Effect presets" : `${shown} items`}</span><button type="button" className="ui-btn" onClick={onClose}>Done</button></>}>
    <aside ref={panelRef} className={cx("fy-artpanel", filesOver && "fy-artpanel--dropping")} id="cut-library" data-open={open} aria-label="Library"
      onDragOver={event => {
        if (remote && Array.from(event.dataTransfer.types).includes("Files")) { event.preventDefault(); event.dataTransfer.dropEffect = "none"; return; }
        if (!Array.from(event.dataTransfer.types).includes("Files") || onImport === null) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setOver(true);
      }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
      onDrop={event => {
        setOver(false);
        if (event.dataTransfer.files?.length) { event.preventDefault(); event.stopPropagation(); onImport?.(Array.from(event.dataTransfer.files)); }
      }}>
      {filesOver && (
        <div className={cx("fy-dropzone", over && "fy-dropzone--over")} data-testid="library-dropzone" role="status">
          <Upload size={16} />
          <span>Drop to import</span>
        </div>
      )}
      <div className="fy-artpanel__head">
        <span className="fy-artpanel__title">Library</span>
        {section === "media" && <span className="fy-mono fy-artpanel__count">{shown} item{shown === 1 ? "" : "s"}</span>}
        <span className="fy-h1row__push" />
        <button
          type="button"
          className="fy-tlbtn fy-tip"
          data-tip="Import to Library"
          aria-label="Import to Library"
          disabled={onImport === null}
          onClick={() => onImport?.()}
        >
          <Upload size={12} />
        </button>
        {hasShots && !phone && (
          <button type="button" className="fy-artpanel__add" disabled={onOpenPicker === null} onClick={() => onOpenPicker?.()}>
            <Plus size={11} />
            Add shots
          </button>
        )}
        <button type="button" className="fy-artpanel__close" aria-label="Close Library" onClick={onClose}>
          &times;
        </button>
      </div>
      {effects && <div className="fx-library-tabs" role="group" aria-label="Library section">
        <button type="button" aria-pressed={section === "media"} onClick={() => setSection("media")}>Media</button>
        <button type="button" aria-pressed={section === "effects"} onClick={() => setSection("effects")}>Effects</button>
        {transitions && <button type="button" aria-pressed={section === "transitions"} onClick={() => setSection("transitions")}>Transitions</button>}
        {score && <button type="button" aria-pressed={section === "score"} onClick={() => setSection("score")}>Score</button>}
      </div>}
      {section === "score" && score ? score : section === "effects" && effects ? effects : section === "transitions" && transitions ? transitions : <>
      <div className="fy-artpanel__find" data-find-open={!phone || findOpen || undefined}>
        <label className="fy-artpanel__search" hidden={phone && !findOpen}>
          <Search size={12} />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a take, upload or line…"
            aria-label="Search Library"
          />
        </label>
        <div className="fy-artpanel__filters" role="group" aria-label="Library filters">
          {(
            [
              ["all", "All"],
              ["unused", "Not in the cut"],
              ...(hasShots ? [["needs-take", "Needs a take"] as const] : []),
              ["audio", "Audio"],
            ] as const
          ).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>
              {label}
            </button>
          ))}
          {(worlds.length > 1 || others.length > 0 || worldOnly || worldShelf) && (
            <select className="fy-artpanel__kind" aria-label="Browse world" value={other !== null ? `production:${other.meta.id}` : (browseSlug ?? (worldShelf ? "world:files" : "here"))}
              onChange={(event) => {
                // A slug has no colon, so neither prefix can be a world's.
                const value = event.target.value;
                setPicked(null);
                setWorldShelf(value === "world:files");
                setBrowseProduction(value.startsWith("production:") ? value.slice(11) : null);
                setBrowseSlug(value === "here" || value === "world:files" || value.startsWith("production:") ? null : value);
              }}>
              <option value="here">This production</option>
              <option value="world:files">This world’s files</option>
              {others.length > 0 && (
                <optgroup label="This world’s productions">
                  {others.map((candidate) => (
                    <option key={candidate.meta.id} value={`production:${candidate.meta.id}`}>{candidate.meta.title}</option>
                  ))}
                </optgroup>
              )}
              {worlds.length > 1 && (
                <optgroup label="Other worlds">
                  {worlds.filter((world) => world.worldId !== worldId).map((world) => (
                    <option key={world.worldId} value={world.slug}>{world.name}</option>
                  ))}
                </optgroup>
              )}
            </select>
          )}
          <select className="fy-artpanel__kind" aria-label="Kind" value={kindFilter} onChange={(event) => setKindFilter(event.target.value as LibraryKind)}>
            <option value="all">All kinds</option>
            {hasShots && <option value="shots">Shots</option>}
            <option value="video">Video</option>
            <option value="image">Image</option>
            <option value="audio">Audio</option>
          </select>
          {hasShots && browseSlug === null && other === null && !worldShelf && (production?.scenes.length ?? 0) > 1 && (
            <select className="fy-artpanel__scene" aria-label="Scene" value={sceneScope} onChange={(event) => setSceneFilter(event.target.value)}>
              <option value="all">All scenes</option>
              {(production?.scenes ?? []).map((scene) => (
                <option key={scene.id} value={scene.id}>
                  SC {scene.number} · {scene.title}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      <div className="fy-artpanel__list">
        {pendingImports.flatMap((pending) =>
          pending.files.map((file, index) => {
            const failure = pending.failures?.find((candidate) => candidate.index === index) ?? null;
            const state = pending.failures === null ? "importing…" : failure === null ? "added" : failure.reason;
            return (
              <div key={`${pending.requestId}:${index}`} className={cx("fy-artrow", "fy-artrow--pending", failure !== null && "fy-artrow--missing")} data-testid="pending-import">
                <div className="fy-artrow__pick" style={{ cursor: "default" }}>
                  <span className="fy-artrow__swatch"><Upload size={12} /></span>
                  <span className="fy-artrow__body">
                    <span className="fy-artrow__name">{file.name}</span>
                    <span className={cx("fy-artrow__meta", failure !== null && "fy-artrow__meta--destructive")}>{[file.sizeBytes > 0 ? formatBytes(file.sizeBytes) : null, state].filter((part) => part !== null).join(" · ")}</span>
                  </span>
                  {pending.failures !== null && (
                    <button type="button" className="fy-artrow__dismiss" aria-label={`Dismiss ${file.name}`} onClick={() => onDismissImport(pending.requestId, index)}>&times;</button>
                  )}
                </div>
              </div>
            );
          }),
        )}
        {other !== null ? (
          otherRows.length === 0 ? (
            <div className="fy-artpanel__empty">
              <span className="fy-artpanel__emptymark">
                <Folder size={14} />
              </span>
              <span>{narrowed ? "Nothing here matches." : "No accepted takes"}</span>
            </div>
          ) : (
            otherRows.map(({ scene, shot, take, name }) => {
              const key = `borrow-take:${take.id}`;
              const selected = picked === key;
              return (
                <div key={key} className={cx("fy-artrow", selected && "fy-artrow--picked")} data-library-item={key}>
                  <button type="button" className="fy-artrow__pick" aria-pressed={selected} onClick={() => setPicked(selected ? null : key)}>
                    <span className="fy-artrow__swatch"><MediaThumb slug={slug} path={takeMediaPath(other, take)} fallback={<VideoMark size={12} />} /></span>
                    <span className="fy-artrow__body">
                      <span className="fy-artrow__name">{name}</span>
                      <span className="fy-artrow__meta">SC {scene.number} · {runtimeSeconds(resolvedAuthoredDuration(shot))}</span>
                    </span>
                    <span className="fy-artrow__lane">Picture</span>
                  </button>
                  {selected && (
                    <div className="fy-artrow__actions" role="group" aria-label={`${name} actions`}>
                      <button type="button" className="fy-tlbtn fy-tlbtn--text" disabled={onBorrowTake === null}
                        onClick={() => {
                          // Back to this production's own list, where the copy arrives (turn 275c).
                          onBorrowTake?.(other.meta.id, take.id, `${other.meta.title} · SC ${scene.number} · Shot ${shot.number}`);
                          setBrowseProduction(null);
                          setPicked(null);
                        }}>
                        <Plus size={11} />
                        Add to Library
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )
        ) : browsing ? (
          foreign.rows === null || foreign.error !== null || foreignRows.length === 0 ? (
            <div className="fy-artpanel__empty">
              <span className="fy-artpanel__emptymark">
                <Folder size={14} />
              </span>
              <span>{foreign.error ?? (foreign.rows === null ? "Reading…" : narrowed ? "Nothing here matches." : `Nothing to copy from ${worldName(foreign.slug)}.`)}</span>
            </div>
          ) : (
            foreignRows.map((row) => {
              const key = `borrow:${row.id}`;
              const selected = picked === key;
              const glyph = row.kind === "audio" ? <Wave seed={row.file} width={34} height={12} /> : row.kind === "video" ? <VideoMark size={12} /> : <Film size={12} />;
              return (
                <div key={key} className={cx("fy-artrow", selected && "fy-artrow--picked")} data-library-item={key}>
                  <button type="button" className="fy-artrow__pick" aria-pressed={selected} title={row.file} onClick={() => setPicked(selected ? null : key)}>
                    <span className="fy-artrow__swatch"><MediaThumb slug={foreign.slug} path={row.picture} fallback={glyph} /></span>
                    <span className="fy-artrow__body">
                      <span className="fy-artrow__name">{row.name}</span>
                      <span className="fy-artrow__meta">{[row.kind, row.durationSec !== undefined ? runtimeSeconds(row.durationSec) : null, `from ${worldName(foreign.slug)}`].filter((part) => part !== null).join(" · ")}</span>
                    </span>
                    <span className="fy-artrow__lane">{row.kind === "audio" ? "Audio" : "Picture"}</span>
                  </button>
                  {selected && (
                    <div className="fy-artrow__actions" role="group" aria-label={`${row.name} actions`}>
                      <button type="button" className="fy-tlbtn fy-tlbtn--text" disabled={onBorrow === null} onClick={() => onBorrow?.(foreign.slug, row.file)}>
                        <Plus size={11} />
                        Copy into this world
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )
        ) : items.length === 0 && pendingImports.length === 0 ? (
          <div className="fy-artpanel__empty">
            <span className="fy-artpanel__emptymark">
              <Folder size={14} />
            </span>
            <span>{narrowed ? "Nothing here matches." : "Nothing to cut with yet."}</span>
            {!narrowed && <span className="fy-mono">import media · generate takes</span>}
          </div>
        ) : (
          items.map((item) => {
            const source = item.uses[0]?.source;
            // Wording checks can finish after arrival. Wait for the exact selected read.
            const reading = item.line?.placement && item.uses.length === 1 && source?.kind === "performance" &&
              !source.takeSound && picked === clipSourceKey(source);
            const selected = picked === item.key || !!reading;
            const overlap = source?.kind === "performance" && source.timing.overflow.mode === "overlap";
            return (
              <div
                key={item.key}
                className={cx("fy-artrow", selected && "fy-artrow--picked", item.subTone === "destructive" && "fy-artrow--missing")}
                data-library-item={item.key}
                draggable={!touch && item.drag !== null}
                onDragStart={(event) => {
                  if (touch || item.drag === null) return;
                  event.dataTransfer.setData(ARTIFACT_DRAG_TYPE, item.drag);
                  if (item.drag.startsWith("shot:")) event.dataTransfer.setData(SHOT_DRAG_TYPE, "1");
                  event.dataTransfer.setData(item.lane === "Audio" ? LANE_DRAG_SOUND : LANE_DRAG_PICTURE, "1");
                  event.dataTransfer.effectAllowed = "copy";
                  // The lanes draw the landing clip at its length while the drag hovers (issue 1035).
                  setLibraryDrag({ artifactId: item.drag, label: item.name, durationFrames: item.durationFrames });
                }}
                onDragEnd={() => setLibraryDrag(null)}
              >
                <button
                  type="button"
                  className="fy-artrow__pick"
                  aria-pressed={selected}
                  title={item.why ?? ([item.file, item.lane !== null ? `drag onto ${item.lane} to place` : null].filter((part) => part).join(" · ") || undefined)}
                  onClick={() => setPicked(selected ? null : item.key)}
                >
                  <span className="fy-artrow__swatch">{item.thumb}</span>
                  <span className="fy-artrow__body">
                    <span className="fy-artrow__name">{item.name}</span>
                    <span className={cx("fy-artrow__meta", item.subTone === "destructive" && "fy-artrow__meta--destructive")}>{item.sub}</span>
                  </span>
                  {item.used && <span className="fy-artrow__dot" title="In the cut" aria-label="In the cut" />}
                  {item.line !== undefined && (
                    <span className={cx("fy-artrow__status", item.line.status === "not generated" && "fy-artrow__status--missing")}>{item.line.status}</span>
                  )}
                  <span className="fy-artrow__lane">{item.lane ?? "—"}</span>
                </button>
                {item.line !== undefined && production && (
                  <button
                    type="button"
                    className="fy-tlbtn fy-tlbtn--text fy-artrow__voice"
                    onClick={() => navigate(item.line!.sceneId
                      ? `/w/${worldId}/p/${production.meta.id}/scenes/${item.line!.sceneId}?shot=${encodeURIComponent(item.line!.shotId)}`
                      : `/w/${worldId}/p/${production.meta.id}/generate/voice-line?shot=${encodeURIComponent(item.line!.shotId)}`)}
                  >
                    {item.line.sceneId ? "Open scene" : item.line.status === "not generated" ? "Generate" : "Again"}
                  </button>
                )}
                {selected && (
                  <div className="fy-artrow__actions" role="group" aria-label={`${item.name} actions`}
                    ref={node => {
                      if (node && reading && focusReading.current) {
                        focusReading.current = false;
                        node.querySelector("button")?.focus();
                      }
                    }}>
                    {item.line?.placement && production && worldId && <SelectedReadPlacement
                      placed={overlap ? lineItems.flatMap(row => row.line?.placement && row.uses.length === 1
                        ? [{ performance: row.line.placement, clip: row.uses[0]!, name: row.name }] : []) : undefined}
                      key={item.line.placement.id} worldId={worldId} production={production} performance={item.line.placement} current={item.uses[0]} />}
                    {item.placeAt && (
                      <button type="button" className="fy-tlbtn fy-tlbtn--text" onClick={item.placeAt}>
                        <Plus size={11} />
                        Place at playhead
                      </button>
                    )}
                    {item.add !== null && (
                      <button type="button" className="fy-tlbtn fy-tlbtn--text" onClick={item.add}>
                        {item.placeAt ? null : <Plus size={11} />}
                        {phone ? "Append" : item.kind === "artifact" ? "Append to timeline" : "Add to timeline"}
                      </button>
                    )}
                    {item.overlay && <button type="button" className="fy-tlbtn fy-tlbtn--text" onClick={item.overlay}>Overlay at playhead</button>}
                    {item.song && <button type="button" className="fy-tlbtn fy-tlbtn--text" onClick={item.song}>Use as the song</button>}
                    {item.uses.length > 0 && (
                      <button type="button" className="fy-tlbtn fy-tlbtn--text" onClick={() => locate(item)}>
                        <Locate size={11} />
                        Locate in timeline
                        {item.uses.length > 1 && <span className="fy-mono">{item.uses.length}</span>}
                      </button>
                    )}
                    {item.remove && <button type="button" className="fy-tlbtn fy-tlbtn--text" onClick={item.remove}>Remove from library</button>}
                    {item.why !== null && <span className="fy-artrow__why">{item.why}</span>}
                    {item.add === null && item.why === null && !item.line?.placement && item.uses.length === 0 && (
                      <span className="fy-artrow__why">{item.kind === "shot" ? "generate a take to place this shot" : "already in the cut"}</span>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
      <div className="fy-artpanel__foot">
        <span className="fy-dot" />
        <span className="fy-mono">{touch ? "pick a row, then place" : "drag onto a lane to place"}</span>
        {foot}
      </div>
      </>}
    </aside>
    {phone && section === "media" && <>
      <button type="button" className="fy-cut-library-import" disabled={onImport === null || remote} onClick={() => onImport?.()}><Upload size={20} /><span>Import media{remote && <small>on the desktop app</small>}</span></button>
      <div className="fy-cut-library-more"><button type="button" aria-expanded={findOpen} onClick={() => setFindOpen(!findOpen)}><Search size={16} />Find media</button>{hasShots && <button type="button" className="fy-artpanel__add" disabled={onOpenPicker === null} onClick={() => onOpenPicker?.()}><Plus size={16} />Add shots</button>}</div>
    </>}
    </EditorSheetSlot>
  );
}

/**
 * The shot picker (SPEC-039 R-8, amended; issue 1033): scenes on the left, that scene's shots
 * on the right, each a checkbox. Shots are the one thing the Library curates — a cut brings
 * them in by scene — so this is what the picker is for and all it is for; every filed artifact
 * is already in the list behind it.
 */
export function AddToLibraryDialog({
  open,
  production,
  library,
  onClose,
  onAdd,
}: {
  open: boolean;
  production: ProductionBundle | null;
  library: readonly TimelineLibraryItem[];
  onClose: () => void;
  onAdd: (added: TimelineLibraryItem[], removed: TimelineLibraryItem[]) => void;
}) {
  const { phone } = useCutLayout();
  const [step, setStep] = useState<"scene" | "shot" | "take">("scene");
  const [sceneId, setSceneId] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  /** Items already in the Library that were unchecked: the picker removes as well as adds. */
  const [dropped, setDropped] = useState<Set<string>>(() => new Set());
  const present = new Set(library.map(libraryItemKey));
  const dismiss = () => {
    setStep("scene");
    setChosen(new Set());
    setDropped(new Set());
    onClose();
  };
  const scenes = production?.scenes ?? [];
  const scene = scenes.find((candidate) => candidate.id === sceneId) ?? scenes[0] ?? null;
  const shots = scene ? orderedShots(scene) : [];
  const toggle = (key: string) =>
    (present.has(key) ? setDropped : setChosen)((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const toggleScene = (target: ProductionBundle["scenes"][number]) => {
    const keys = orderedShots(target).map((shot) => `shot:${shot.id}`).filter((key) => !present.has(key));
    setChosen((current) => {
      const next = new Set(current);
      const all = keys.every((key) => next.has(key));
      for (const key of keys) {
        if (all) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  };
  const asItem = (key: string): TimelineLibraryItem => ({ kind: "shot", shotId: key.slice(5) });
  const confirm = () => {
    if (chosen.size === 0 && dropped.size === 0) return;
    onAdd([...chosen].map(asItem), [...dropped].map(asItem));
    setStep("scene");
    setChosen(new Set());
    setDropped(new Set());
  };
  const row = (key: string, name: string, meta: string, tone: "muted" | "destructive" = "muted") => {
    const already = present.has(key);
    const checked = already ? !dropped.has(key) : chosen.has(key);
    return (
      <label key={key} className={cx("fy-libpick__row", already && "fy-libpick__row--in")}>
        <input type="checkbox" checked={checked} onChange={() => toggle(key)} />
        <span className="fy-libpick__name">{name}</span>
        <span className={cx("fy-mono fy-libpick__meta", tone === "destructive" && "fy-libpick__meta--destructive")}>
          {already ? (dropped.has(key) ? "leaves the library" : tone === "destructive" ? `${meta} · in the library` : "in the library") : meta}
        </span>
      </label>
    );
  };
  return (
    <EditorDialog open={open} title="Add shots to the library" onClose={dismiss} width={640} labelledBy="add-to-library-title">
      {phone && <nav className="fy-cut-pick-steps" aria-label="Add shots steps">{(["scene", "shot", "take"] as const).map((page, index) => <button type="button" key={page} aria-current={step === page ? "step" : undefined} onClick={() => setStep(page)}>{index + 1} · {page === "scene" ? "Scene" : page === "shot" ? "Shot" : "Take"}</button>)}</nav>}
      <div className="fy-libpick fy-libpick--shots">
        <div className="fy-libpick__col" hidden={phone && step !== "scene"}>
          <div className="fy-libpick__colhead">Scenes</div>
          <div className="fy-libpick__list" role="list">
            {scenes.length === 0 ? (
              <div className="fy-libpick__empty">No scenes yet.</div>
            ) : (
              scenes.map((candidate) => {
                const keys = orderedShots(candidate).map((shot) => `shot:${shot.id}`);
                const count = keys.filter((key) => chosen.has(key) || present.has(key)).length;
                return (
                  <div key={candidate.id} className={cx("fy-libpick__scene", candidate.id === scene?.id && "fy-libpick__scene--current")} role="listitem">
                    <button type="button" className="fy-libpick__scenepick" aria-pressed={candidate.id === scene?.id} onClick={() => { setSceneId(candidate.id); if (phone) setStep("shot"); }}>
                      <span className="fy-libpick__name">SC {candidate.number} · {candidate.title}</span>
                      <span className="fy-mono fy-libpick__meta">{count}/{keys.length}</span>
                    </button>
                    <button type="button" className="fy-libpick__all" onClick={() => toggleScene(candidate)} aria-label={`Every shot of scene ${candidate.number}`}>
                      all
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
        <div className="fy-libpick__col" hidden={phone && step !== "shot"}>
          <div className="fy-libpick__colhead">{scene ? `Shots · SC ${scene.number}` : "Shots"}</div>
          <div className="fy-libpick__list">
            {shots.length === 0 ? (
              <div className="fy-libpick__empty">This scene has no shots.</div>
            ) : (
              shots.map((shot) => {
                const takeId = production ? acceptedTakeId(production, shot.id) : null;
                return row(`shot:${shot.id}`, `SH ${shot.number} · ${shot.title}`, takeId === null ? "no accepted take" : takeId, takeId === null ? "destructive" : "muted");
              })
            )}
          </div>
        </div>
      </div>
      {phone && step === "take" && <div className="fy-cut-pick-takes">
        <p>The Library uses each shot’s accepted take.</p>
        {scenes.flatMap(item => orderedShots(item)).filter(shot => chosen.has(`shot:${shot.id}`) || present.has(`shot:${shot.id}`) && !dropped.has(`shot:${shot.id}`)).map(shot => {
          const takeId = production ? acceptedTakeId(production, shot.id) : null;
          const take = production?.takes.find(candidate => candidate.id === takeId);
          return <div key={shot.id} className="fy-libpick__row"><span>Shot {shot.number} · {shot.title}</span><span>{take ? `${take.model} · accepted` : "No accepted take"}</span></div>;
        })}
      </div>}
      <div className="fy-libpick__foot">
        <span className="fy-mono">
          {chosen.size} selected{dropped.size > 0 ? ` · ${dropped.size} leaving` : ""}
        </span>
        <span className="fy-h1row__push" />
        <button type="button" className="fy-libpick__cancel" onClick={dismiss}>
          Cancel
        </button>
        <button type="button" className="fy-libpick__confirm" data-primary="true" disabled={chosen.size === 0 && dropped.size === 0} onClick={phone && step !== "take" ? () => setStep("take") : confirm}>
          {phone && step !== "take" ? "Review takes" : chosen.size === 0 && dropped.size > 0 ? "Update the library" : "Add to the library"}
        </button>
      </div>
    </EditorDialog>
  );
}
