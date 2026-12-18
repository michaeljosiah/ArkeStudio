import { ComicScriptSchema, EpisodeScriptSchema, SceneRecordSchema, orderedShots } from "@arke-studio/contracts";
import {
  ART_DIRECTION_PATH,
  ArtDirectionRecordSchema,
  CanonEntrySchema,
  ChapterFrontmatterSchema,
  EpisodeSchema,
  RoutingSchema,
  SeasonSchema,
  SeriesSchema,
  SheetSchema,
  ProseStyleSchema,
  StoryOverviewSchema,
  type Proposal,
} from "@arke-studio/contracts";
import { MarkdownFile } from "../world/text-files.js";
import { reviewSheet } from "../extensions/sheets.js";
import { EXTENSION_DATA_FILE } from "../world/extension-data.js";
import { undraftedSheetProblem } from "./sheet-seed.js";

/**
 * What a proposal would actually change, field by field (#70 §11.5).
 *
 * Derived from the captured base and the proposed file, never from what anything said it was
 * changing. That is the whole point: a summary is a claim, and the reason to compute this is so
 * the screen shows what will happen rather than what somebody meant to happen. If the two ever
 * disagree, the files win, because the files are what the accept gate writes.
 *
 * A proposal that lists three targets and a one-line summary tells a reviewer almost nothing. A
 * reviewer needs the sentence that is there now beside the sentence that would replace it, which
 * is what design turn 41b shows and what this produces.
 */

export interface ReviewField {
  field: string;
  before: string | null;
  proposed: string | null;
  metadata?: boolean;
}

export interface ReviewTarget {
  path: string;
  /** How the reviewer knows what they are looking at: "Maren Kest", "CANON-018". */
  label: string;
  /** "character sheet · v4", "canon entry", "new rule". */
  kind: string;
  action: "create" | "amend";
  fields: ReviewField[];
}

export interface ReviewProjection {
  requiresDraft?: boolean;
  targets: ReviewTarget[];
}

/** Parse a sheet or canon file into comparable fields, or null when it is neither. */
function fieldsOf(path: string, content: string, exactChapterProse: boolean): { label: string; kind: string; fields: Map<string, string>; metadata?: Set<string> } | null {
  /*
   * The world look is JSON, and the only proposal target that is not Markdown.
   *
   * Everything below parses frontmatter and would return nothing for it, which the panel renders
   * as an empty review — the summary and the ripples, and not one word of the look being adopted.
   * That is the one thing a reviewer has to read: it can run to four thousand characters and it
   * is what every image is generated from.
   */
  if (path === ART_DIRECTION_PATH) {
    try {
      const record = ArtDirectionRecordSchema.parse(JSON.parse(content));
      const fields = new Map<string, string>([["Look", record.description]]);
      // Named even though it is rarely set: a look that quietly loses its master image would
      // otherwise change every generation with nothing on screen to show for it.
      if (record.masterLook) fields.set("Master look", record.masterLook);
      if ("keyArtIntent" in record) {
        fields.set("Key art intent", record.keyArtIntent ? JSON.stringify(record.keyArtIntent) : "None");
      }
      policyFields(fields, record);
      return { label: `World look v${record.version}`, kind: "art direction", fields };
    } catch {
      return null;
    }
  }

  /*
   * The structured overview is JSON too (issue #385): without this branch a reviewer would be
   * asked to accept a story overview shown as a bare path — not one field of the thing that
   * steers drafting. Every schema field is projected; a malformed file returns null and the
   * accept gate refuses it separately.
   */
  const comic = /^productions\/[a-z0-9-]+\/comic\/([^/]+)\.json$/.exec(path);
  if (comic) {
    try {
      const script = ComicScriptSchema.parse(JSON.parse(content));
      const fields = new Map<string, string>([["Pages", `${script.pages.length} ${script.pages.length === 1 ? "page" : "pages"}`]]);
      if (script.plan) fields.set("Page plan", JSON.stringify(script.plan, null, 2));
      for (const [index, page] of script.pages.entries()) fields.set(`Page ${index + 1}`, [page.layout,
        ...page.panels.map((panel, i) => `Panel ${i + 1}: ${panel.description}\n${panel.lettering.map(line => line.text).join("\n")}`)].join("\n"));
      // Keep every authored detail reviewable even when it has no prose representation.
      fields.set("Script JSON", JSON.stringify(script, null, 2));
      return { label: comic[1]!, kind: "comic pages", fields };
    } catch { return null; }
  }
  // An audio drama's episode script (SPEC-057 R-54): read as the radio script it is, one line a block.
  if (/^productions\/[a-z0-9-]+\/scripts\/episode-\d+\.json$/.test(path)) {
    try {
      const script = EpisodeScriptSchema.parse(JSON.parse(content));
      const lines = script.blocks.map((block) => block.kind === "heading" ? `SCENE · ${block.place}${block.time ? ` — ${block.time}` : ""}`
        : block.kind === "dialogue" ? `${block.speaker.toUpperCase()}${block.direction ? ` (${block.direction})` : ""}: ${block.words}`
        : block.kind === "narration" ? `NARRATOR${block.direction ? ` (${block.direction})` : ""}: ${block.words}`
        : block.kind === "silence" ? `SILENCE ${block.seconds} s` : block.kind === "note" ? `[${block.text}]` : `${block.kind.toUpperCase()}: ${block.heard}`);
      return { label: `Episode ${script.episode} script`, kind: `episode script · v${script.version}`,
        fields: new Map([["Title", script.title || "—"], ["Script", lines.join("\n")], ["Script JSON", JSON.stringify(script.blocks, null, 2)]]) };
    } catch { return null; }
  }
  if (/^productions\/[a-z0-9-]+\/scenes\/[^/]+\.json$/.test(path)) {
    try {
      const scene = SceneRecordSchema.parse(JSON.parse(content));
      const shots = orderedShots(scene);
      /*
       * Read as the storyboard reads it (issue 3093): the shots in order by number, title and
       * length, then each shot's own words. The whole scene as JSON was the only field, so adding
       * one shot asked the person to compare two walls of the file to find it.
       */
      const fields = new Map<string, string>([
        ["Title", scene.title],
        ...(scene.synopsis ? [["Synopsis", scene.synopsis] as [string, string]] : []),
        ["Shots", shots.length === 0 ? "None" : shots.map((shot) => `${shot.number}. ${shot.title}${shot.durationSec === undefined ? "" : ` · ${shot.durationSec}s`}`).join("\n")],
      ]);
      for (const shot of shots) {
        const { id: _id, number: _number, title: _title, description, durationSec: _length, visualFacts, promptOverride, camera, intent, notes, ...more } = shot;
        fields.set(`Shot ${shot.number} · ${shot.title}`, [description.trim() || "No description",
          ...(camera ? [`Camera: ${camera}`] : []), ...(intent ? [`Intent: ${intent}`] : []), ...(notes ? [`Notes: ${notes}`] : []),
          ...Object.entries(more).map(([key, value]) => `${key}: ${JSON.stringify(value)}`)].join("\n"));
        if (visualFacts) fields.set(`Shot ${shot.id} · Authored visual facts`, JSON.stringify(visualFacts, null, 2));
        if (promptOverride !== undefined) {
          fields.set(`Shot ${shot.id} · Prompt override`, promptOverride.text);
          // What the words are for and which sheets they were written against change behaviour
          // too (`promptFor`, `overrideStaleAgainst`): an edit to these alone must still be seen.
          const { text: _text, ...settings } = promptOverride;
          fields.set(`Shot ${shot.id} · Prompt override settings`, JSON.stringify(settings, null, 2));
        }
      }
      // The rest of the file, so a change the fields above do not show is still seen. The title,
      // synopsis, shots and their order are shown above, and the version is in the kind; a field
      // that did not change is dropped from the review, so this appears only when something else moved.
      const { title: _sceneTitle, synopsis: _synopsis, version: _version, ...rest } = scene;
      const other = "flow" in rest ? { ...rest, flow: { storyboardGroups: rest.flow.storyboardGroups } } : { ...rest, shots: undefined };
      fields.set("Other scene details", JSON.stringify(other, null, 2));
      return { label: scene.title, kind: `scene · v${scene.version}`, fields };
    } catch { return null; }
  }
  const storyMatch = /^productions\/[a-z0-9-]+\/story\.json$/.exec(path);
  if (storyMatch) {
    try {
      const overview = StoryOverviewSchema.parse(JSON.parse(content));
      const fields = new Map<string, string>();
      if (overview.logline !== undefined) fields.set("Logline", overview.logline);
      if (overview.question !== undefined) fields.set("Dramatic question", overview.question);
      if (overview.ending !== undefined) fields.set("Ending", overview.ending);
      if (overview.spine !== undefined) fields.set("Spine", overview.spine);
      for (const [i, act] of (overview.acts ?? []).entries()) {
        fields.set(`Act ${i + 1} · ${act.title}`, act.summary ?? "—");
      }
      if (overview.targetLength !== undefined) fields.set("Target length", overview.targetLength);
      return { label: `Story overview v${overview.version}`, kind: "story overview", fields };
    } catch {
      return null;
    }
  }

  // The style the book is written in (turn 128): the card shows each piece a change would settle.
  if (/^productions\/[a-z0-9-]+\/prose-style\.json$/.test(path)) {
    try {
      const style = ProseStyleSchema.parse(JSON.parse(content));
      const fields = new Map<string, string>();
      if (style.pov !== undefined) fields.set("Point of view", style.pov);
      if (style.tense !== undefined) fields.set("Tense", style.tense);
      if (style.voice !== undefined) fields.set("Voice", style.voice);
      for (const [i, sample] of (style.samples ?? []).entries()) fields.set(`Sample ${i + 1}`, sample);
      return { label: `Prose style v${style.version}`, kind: "prose style", fields };
    } catch {
      return null;
    }
  }

  // The remaining narrative-domain JSON tracks (SPEC-023 R-18, issue #400): every field a
  // reviewer would otherwise accept unseen.
  if (/^productions\/[a-z0-9-]+\/season\.json$/.test(path)) {
    try {
      const season = SeasonSchema.parse(JSON.parse(content));
      const fields = new Map<string, string>();
      if (season.question !== undefined) fields.set("Question", season.question);
      if (season.ending !== undefined) fields.set("Ending", season.ending);
      if (season.direction !== undefined) fields.set("Direction", season.direction);
      // Lanes included: an arc's setup/turn/payoff placements are exactly what a bad merge
      // loses, and a review that omits them cannot show the loss it exists to catch.
      for (const arc of season.arcs ?? []) {
        const lanes = [
          arc.setup !== undefined ? `setup ${arc.setup}` : null,
          arc.turn !== undefined ? `turn ${arc.turn}` : null,
          arc.payoff !== undefined ? `payoff ${arc.payoff}` : null,
        ].filter((lane): lane is string => lane !== null);
        fields.set(`Arc · ${arc.title}`, [arc.note, ...lanes].filter(Boolean).join(" · ") || "—");
      }
      if (season.defaults !== undefined) fields.set("Defaults", JSON.stringify(season.defaults));
      return { label: `Season v${season.version}`, kind: "season", fields };
    } catch {
      return null;
    }
  }
  if (/^productions\/[a-z0-9-]+\/episodes\/[^/]+\.json$/.test(path)) {
    try {
      const episode = EpisodeSchema.parse(JSON.parse(content));
      const fields = new Map<string, string>();
      fields.set("Title", episode.title);
      fields.set("Order", String(episode.order));
      if (episode.promise?.opens !== undefined) fields.set("Opens", episode.promise.opens);
      if (episode.promise?.turn !== undefined) fields.set("Turn", episode.promise.turn);
      if (episode.promise?.closes !== undefined) fields.set("Closes", episode.promise.closes);
      fields.set("Scenes", episode.scenes.length > 0 ? episode.scenes.join(", ") : "none yet");
      if (episode.release !== undefined) fields.set("Release", JSON.stringify(episode.release));
      return { label: `${episode.title} (${episode.id})`, kind: `episode · v${episode.version}`, fields };
    } catch {
      return null;
    }
  }
  if (/^productions\/[a-z0-9-]+\/routing\.json$/.test(path)) {
    try {
      const routing = RoutingSchema.parse(JSON.parse(content));
      const fields = new Map<string, string>();
      fields.set("Start", routing.start);
      for (const choice of routing.choices) fields.set(`Choice · ${choice.id}`, `${choice.from} → "${choice.label}" → ${choice.to}`);
      for (const ending of routing.endings) fields.set(`Ending · ${ending.sceneId}`, ending.title);
      for (const entry of routing.excluded) fields.set(`Excluded · ${entry.sceneId}`, entry.reason);
      return { label: `Routing v${routing.version}`, kind: "routing", fields };
    } catch {
      return null;
    }
  }
  if (/^series\/[a-z0-9-]+\.json$/.test(path)) {
    try {
      const series = SeriesSchema.parse(JSON.parse(content));
      const fields = new Map<string, string>();
      fields.set("Title", series.title);
      if (series.engine !== undefined) fields.set("Engine", series.engine);
      if (series.continuity !== undefined) fields.set("Continuity", series.continuity);
      fields.set("Seasons", series.seasons.join(", ") || "none yet");
      return { label: `${series.title} (series)`, kind: `series · v${series.version}`, fields };
    } catch {
      return null;
    }
  }

  let doc;
  try {
    doc = MarkdownFile.parse(content);
  } catch {
    return null;
  }

  if (/^productions\/[a-z0-9-]+\/chapters\/[^/]+\.md$/.test(path)) {
    const parsed = ChapterFrontmatterSchema.safeParse(doc.data);
    if (!parsed.success) return null;
    const chapter = parsed.data;
    const fields = new Map<string, string>();
    fields.set("Chapter ID", chapter.id);
    fields.set("Title", chapter.title);
    if (chapter.status !== undefined) fields.set("Status", chapter.status);
    const order = chapter.order ?? chapter.number;
    if (order !== undefined) fields.set("Order", String(order));
    if (chapter.draws?.sheets.length) fields.set("Draws from sheets", chapter.draws.sheets.join(", "));
    if (chapter.draws?.canon.length) fields.set("Draws from canon", chapter.draws.canon.join(", "));
    // The plan (turn 127), so the card shows what a draft changes about it, not only the prose.
    if (chapter.synopsis !== undefined) fields.set("Synopsis", chapter.synopsis);
    if (chapter.pov !== undefined) fields.set("Point of view", chapter.pov);
    if (chapter.when !== undefined) fields.set("When", chapter.when);
    if (chapter.implies?.length) fields.set("Implies", chapter.implies.map((fact) => `${fact.kind}: ${fact.what}${fact.state === "proposed" ? " (proposed)" : ""}`).join("\n"));
    if (chapter.draftedAgainst !== undefined) fields.set("Drafted against", `overview v${chapter.draftedAgainst}`);
    fields.set("Prose", exactChapterProse ? doc.body : doc.body.trim());
    return { label: chapter.title, kind: `chapter · v${chapter.version}`, fields };
  }

  if (path.startsWith("canon/")) {
    const parsed = CanonEntrySchema.safeParse({ ...doc.data, body: doc.body.trim() });
    if (!parsed.success) return null;
    const entry = parsed.data;
    return {
      label: entry.title,
      kind: entry.status === "open" ? "open thread" : `canon · ${entry.type}`,
      fields: new Map([
        ["Type", entry.type],
        ["Title", entry.title],
        ["Status", entry.status],
        ["Links", entry.links.join(", ") || "None"],
        ["Retired", entry.retired ? "Yes" : "No"],
        ["Statement", entry.body],
      ]),
    };
  }

  const type = path.startsWith("characters/")
    ? "character"
    : path.startsWith("locations/")
      ? "location"
      : path.startsWith("factions/")
        ? "faction"
        : null;
  if (!type) return null;

  let sections: ReturnType<MarkdownFile["sections"]>;
  try { sections = doc.sections(); }
  catch { return null; }
  const parsed = SheetSchema.safeParse({ ...doc.data, type, sections });
  if (!parsed.success) return null;
  const sheet = parsed.data;
  const fields = new Map<string, string>([
    ["Name", sheet.name],
    ["Status", sheet.status],
    ["Role", sheet.role ?? "None"],
    ["Billing", sheet.billing ?? "None"],
    ["Region", sheet.region ?? "None"],
    ["Canon rules", sheet.canonRules.join(", ") || "None"],
    ["Links", sheet.links.join(", ") || "None"],
    ["Owner", sheet.production ?? "World"],
    ["Origin", sheet.origin ? `${sheet.origin.sheet} v${sheet.origin.version}` : "None"],
    ["Voice", sheet.voice ? JSON.stringify(sheet.voice) : "None"],
    ["Retired", sheet.retired ? "Yes" : "No"],
  ]);
  if (type === "character") fields.set("Other names", sheet.aliases?.join("\n") || "None");
  const metadata = new Set(fields.keys());
  for (const section of sheet.sections) {
    fields.set(section.heading, section.body);
    metadata.delete(section.heading);
  }
  return { label: sheet.name, kind: `${type} sheet · v${sheet.version}`, fields, metadata };
}

export interface ReviewInput {
  proposal: Proposal;
  /** The proposed file for a path, as staged. */
  proposed: (path: string) => string | null;
  /** The base captured with the proposal, or null for a create. */
  base: (path: string) => string | null;
}

/**
 * Compare base with proposed and keep only what differs.
 *
 * Unchanged fields are dropped deliberately. A review that lists every field of a sheet buries
 * the one line that changed among fifteen that did not, and the reviewer's job is to judge the
 * change, not to find it.
 */
/**
 * The look a staged change supersedes, taken from the change's own history.
 *
 * Only for the case where nothing is on disk to compare against: the record being staged always
 * pushes the look it replaces onto `history`, so the newest entry there is what the world was
 * resolving to. Null when the staged record is the world's very first look and supersedes
 * nothing — then "create" is the honest word.
 */
/**
 * The standing constraints as review fields (#244, round 3).
 *
 * A policy-only change moves neither the description nor the master look, so the review had no
 * changed fields at all — a reviewer could accept a change binding every future generation while
 * the screen showed them nothing. Rendered as prose because that is what the panel diffs; the
 * failure modes are numbered so a reordering reads as the change it is.
 */
function policyFields(
  fields: Map<string, string>,
  record: { audio: { music: string }; failureModes: readonly string[] },
): void {
  fields.set(
    "Music",
    record.audio.music === "environmental-only"
      ? "Environmental and action sound only"
      : "Allow model-generated score",
  );
  fields.set(
    "Failure modes",
    record.failureModes.length === 0
      ? "None"
      : record.failureModes.map((mode, i) => `${i + 1}. ${mode}`).join("\n"),
  );
}

function inheritedLookBase(proposedRaw: string): { label: string; kind: string; fields: Map<string, string> } | null {
  try {
    const record = ArtDirectionRecordSchema.parse(JSON.parse(proposedRaw));
    const previous = record.history.at(-1);
    if (!previous) return null;
    const fields = new Map<string, string>([["Look", previous.description]]);
    if (previous.masterLook) fields.set("Master look", previous.masterLook);
    if ("keyArtIntent" in previous) {
      fields.set("Key art intent", previous.keyArtIntent ? JSON.stringify(previous.keyArtIntent) : "None");
    }
    policyFields(fields, previous);
    return { label: `World look v${previous.version}`, kind: "art direction", fields };
  } catch {
    return null;
  }
}

export function projectReview(input: ReviewInput): ReviewProjection {
  const targets: ReviewTarget[] = [];
  // The checked rewrite's fingerprint and tracked edit offsets refer to the exact saved bodies.
  const exactChapterProse = input.proposal.kind === "chapter-draft" && input.proposal.source === "Arke rewrite" &&
    input.proposal.origin?.gesture === "passage-revision";

  for (const target of input.proposal.targets) {
    const proposedRaw = input.proposed(target.path);
    if (proposedRaw === null) continue;
    if (target.path === EXTENSION_DATA_FILE) {
      const sheet = reviewSheet(proposedRaw, input.base(target.path));
      if (sheet) targets.push(sheet);
      continue;
    }
    const proposed = fieldsOf(target.path, proposedRaw, exactChapterProse);
    if (!proposed) continue;

    const baseRaw = input.base(target.path);
    /*
     * A world always has a look, even before it has a file for one.
     *
     * Until somebody changes it, the look is derived from the world's tone and genre and lives
     * nowhere on disk — so the first change to it stages as a create with no base, and the review
     * showed a new art direction with no `was` at all. What it was replacing, and what the person
     * was about to lose, went unmentioned. The staged record carries the look it supersedes in
     * its own history, which is the same words the world was resolving to.
     */
    const base =
      baseRaw === null
        ? target.path === ART_DIRECTION_PATH
          ? inheritedLookBase(proposedRaw)
          : null
        : fieldsOf(target.path, baseRaw, exactChapterProse);
    const action: ReviewTarget["action"] = base === null ? "create" : "amend";

    const fields: ReviewField[] = [];
    for (const [field, value] of proposed.fields) {
      const before = base?.fields.get(field) ?? null;
      if (before === value) continue;
      fields.push({ field, before, proposed: value, ...(proposed.metadata?.has(field) ? { metadata: true } : {}) });
    }
    // A field the proposal removes is a change too, and one a reviewer would want to see.
    if (base) {
      for (const [field, value] of base.fields) {
        if (!proposed.fields.has(field)) fields.push({ field, before: value, proposed: null });
      }
    }

    targets.push({
      path: target.path,
      label: proposed.label,
      kind: action === "create" ? newKindOf(proposed.kind) : proposed.kind,
      action,
      fields,
    });
  }

  const seed = input.proposal.sheetSeed;
  const requiresDraft = seed && undraftedSheetProblem(input.proposal, input.proposed(seed.path)) !== null;
  return { targets, ...(requiresDraft ? { requiresDraft: true } : {}) };
}

/** A create has no version to show, and "new" is the thing the reviewer needs to notice. */
function newKindOf(kind: string): string {
  if (kind.startsWith("canon · ")) return `new ${kind.slice("canon · ".length)}`;
  if (kind === "open thread") return "new open thread";
  const sheet = /^(\w+) sheet/.exec(kind);
  return sheet ? `new ${sheet[1]} sheet` : `new ${kind}`;
}
