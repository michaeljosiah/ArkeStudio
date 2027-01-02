import type { ProductionBundle, WorldBundle, WorldChatContext } from "@arke-studio/contracts";
import {
  AUDIO_DRAMA_CRAFT,
  COMIC_ADAPTATION_CRAFT,
  CRAFT_SKILLS_LINE,
  FILM_DIRECTION_CRAFT,
  letterboxPercent,
  lookBrief,
  orderedShots,
  orderedTrackClips,
  pictureReframeAnchor,
  productionAspect,
  productionShape,
  seedFirstPictureTimeline,
  TURN_RESULT_BOUNDS,
  type ProductionTimeline,
  type TimelineClip,
} from "@arke-studio/contracts";
import { MAX_PROPOSALS } from "./wrapup.js";

/**
 * Episodes per run.
 *
 * Not the operation cap minus a token reserve — that number got shaved twice and was still wrong,
 * because the cap counts everything a production turn is allowed to do at once: the episodes, the
 * overview, the season direction, and any world fact that surfaced while writing them. Eight
 * leaves four, which is enough for all of those together, and the turn is told the real cap as
 * well so it can reason rather than count on this number being generous.
 */
const EPISODE_RUN = 8;

/**
 * The checks on the cut (design turn 288d), for the place the cut is made. Read from the saved
 * timeline each time it is read, so an edit's effect on them is in the next read. Joins (issue
 * 3451) is the one a look answers and not an edit: its pairs are frames of an export, so the line
 * says to export first, or "answer a fix before you export" would leave it unanswerable.
 */
const CUT_CHECKS_LINE = "For repeated footage, call review_cut_repeats on the saved timeline revision, follow every page and comparison block, and report the numbered candidates and any unread middle frames. get_timeline's cut-checks row says what was read of the cut as it stands; answer a fix there before you show the cut or export it, and read it again after your edit lands: a line under another shot's picture has lost its place, a room tone used twice or with a gap is heard, and two shots in a row from one camera position read as a jump. Joins is the one answered after an export: it stands at fix until every place two made clips meet has a verdict, so export the cut, look at that export's joins (cut_contact_sheet with seams and joins true) and file what each pair shows with production-join-verdicts; an edit to either side of a join puts it back. The others are read from the timeline, not heard or seen: a cut that passes them has still to be watched and listened to.";

/**
 * The checks after a take (design turn 287), for the places takes are judged. Measured when a
 * clip lands; a fix is the first thing to answer, and a remake asks for what the last take missed.
 * The acting is half measured and half looked at (issue 3452): stillness names a time to look at,
 * and is of parts of the picture, not people, so the line says what it cannot see and where the
 * look that sees it is filed. The view outside (issue 3502) is measured the same way, and the line
 * says what its fix means and what moves it without a roll.
 */
const TAKE_CHECKS_LINE = "Each clip's checks in list_takes say what was measured when it landed; answer a fix there first: end a take that runs on at its endAtSec on the Cut, or remake it with production-take-generation, naming the failed checks in its instruction. A check skipped as unavailable was not made: make it yourself with your tools before you rely on the take. Words that say a name is unclear mean the recogniser heard nothing like that name: listen to that part and ask the person to confirm how it is said, since a wrong name passes for nobody. Stillness is measured over parts of the picture, not people: a hold says when to look, and someone still for the whole take is not seen by it. Outside is too: a part that slid one way for over two seconds while the room held, a fix where the shot says the place is parked or stopped; look at that time on the strip's band before you put the take aside, and know that a camera moving through a parked car can slide the view against the cabin by itself, while one that moves hides a roll. Before you rely on a take with people in it, look at it with take_strip and file what it shows with production-take-looks: does it play the shot's performance note, is everyone named in it from first frame to last and where the shot puts them, is each face the person's own beside their main photo, does the world outside a window or behind them stay put, does a light change that nothing in the shot brings about, does the camera do what its words say. Where the scene has a Score, the strip gives its beat's intent and its locks: judge the performance against the intent, in the person's words, and the set, the light and the places against the locks. A take's look rides with it in list_takes until it is trimmed or its shot's words change.";

/**
 * Before a shot is made (design turn 287), and how many to make at once. The owner, 2026-11-25:
 * the video model takes a board as its reference, so shots made together hold each other's faces
 * and light; Gold on Gold's shots were made one by one and drifted. The how of seams and targets is
 * the board-seams skill; this is the when, said with the craft in every video production's thread.
 *
 * The performance note and nobody held still joined the list with issue 3449. Midnight Kitchen's
 * shots said where hands stayed and that "neither moves", and nothing of what anyone wanted: said
 * here, in every thread, because the directing-performance skill is read only once a shot is
 * being written, and a shot with no note is the one nobody thought to read it for.
 *
 * The list ends with the angle (issue 3450): a clip that opens on the last frame of the shot
 * before is held on the bench until it is seen from somewhere else, and Arke has to know to
 * write it that way before the card is asked for.
 *
 * Then where everyone is at the cut (issue 3453): a plan opened a clip on a person across the room
 * from where the clip before left her, and the bench now holds that, so the line asks for the notes
 * it reads before any clip of a plan is asked for.
 */
const BEFORE_SHOT_LINE = "Before preparing a clip, check each shot as the bench's before-the-shot list does and fix a failure on a card first: its line the script's word for word with its speaker; everyone seen @mentioned and no words about a body's build; a performance note on every shot with a person in it (what each wants in the beat, what they feel and how it changes, what the body does on which words); nobody told to stay still, hold a look or keep their hands at their sides (pin props, never people); camera words matching the production's look (never locked off in a handheld film); its light named; a beat before and after its line; a start frame where clips come from frames; a different view or camera set-up from the shot before where it opens on that shot's last frame; its whereabouts' opening in the words of the shot before's ending, unless the cut is marked a jump. Make video as boards, not shot by shot: consecutive shots in one place with the same people go in one board of about ten seconds, often three shots, made as one clip (production-take-generation with a board target) so faces, light and grade hold across them. Make a shot alone only when it must stand alone: longer than the board's target, a sung slice of the song, a deliberate jump, or a remake of that one shot. Read the board-seams skill before setting a target or moving a seam.";

/**
 * What the conversation was opened about, in a sentence the model can use (#70 phase 6).
 *
 * A conversation started from a refusal already has its question; one started from a sheet
 * already has its subject. Handing that over is the whole point of the entry points — otherwise
 * somebody describes what they were looking at, having just been looking at it.
 *
 * Only names and ids cross: the model reads the entity itself through its tools, at the version
 * that is current when it asks, rather than from a snapshot pasted into a prompt that may already
 * be out of date.
 */
export function describeEntryContext(context: WorldChatContext, bundle: WorldBundle): string {
  switch (context.kind) {
    case "production-setup":
      return "This is production setup in the selected existing world. Discuss and update only the private outline. Do not propose world changes or media actions.";
    case "bench":
      return `This conversation is about Bench session ${context.sessionId}. Read get_bench_session completely before discussing or reusing its composer or takes. Read list_generation_routes before quoting any new generation. A selected take is context, never permission.`;
    case "world":
      return "";
    case "canon-question": {
      const considered = context.candidateEntryIds.filter((id) => bundle.canon.some((c) => c.id === id));
      const closest =
        considered.length > 0
          ? ` The closest entries the search found were ${considered.join(", ")}, and none of them answered it.`
          : " Nothing in canon came close to it.";
      return `This conversation was opened from a question canon could not answer: "${context.question}".${closest}`;
    }
    case "canon-entry": {
      const entry = bundle.canon.find((c) => c.id === context.entryId);
      const named = entry ? `${context.entryId} — "${entry.title}"` : context.entryId;
      return `This conversation was opened from the canon entry ${named}. Read it before proposing a change to it.`;
    }
    case "sheet": {
      const sheet = bundle.sheets.find((s) => s.id === context.sheetId);
      const named = sheet ? `${sheet.name} (${context.sheetKind}, ${context.sheetId})` : context.sheetId;
      return `This conversation was opened from the ${context.sheetKind} sheet for ${named}. Read it before proposing a change to it.`;
    }
    case "attachment":
      return "This conversation was opened from a document that was handed over. Read it before drawing anything from it.";
    case "shot":
    case "stage":
    case "takes":
    case "generate":
    case "cut": {
      const subject = "shotId" in context && context.shotId !== undefined ? `shot ${context.shotId} in scene ${context.sceneId}`
        : "sceneId" in context && context.sceneId !== undefined ? `scene ${context.sceneId}` : `production ${context.productionId}`;
      const first = context.kind === "stage" ? "Start with production-stage-construct for blocking, camera and motion, and production-scene-command for authored shot changes. Read get_scene_stage and get_scene."
        : context.kind === "takes" ? `Start with production-take-review, production-take-trim and production-take-generation. Read get_scene and list_takes with the scene's sceneId, which covers a review, a trim and a take generation there; a trim, a rejection, a still's acceptance or one shot's take may read list_takes with that shotId instead. Inspect the take's imageSources.poster and imageSources.startFrame through view_image where present. Posters reveal no motion or audio. A review based only on records must say metadata-only in its reason; do not claim unseen pixels or unheard audio. ${TAKE_CHECKS_LINE}`
        : context.kind === "generate" ? `Start with production-frame-run-start, its pause/resume/cancel/retry controls, and production-scene-dispatch. Read list_frame_runs, list_plans, get_scene and list_takes with the scene's sceneId. Resume and retry that may spend need a fresh generation approval. ${TAKE_CHECKS_LINE}`
        : context.kind === "cut" ? `Start with editorRequests for timeline picture, text, audio and subtitle commands, audio-spine-command and production-cut-export. Before an editorRequest, page get_timeline to complete=true this turn. Read list_editor_requests for pending decisions and history, and get_audio_cut for legacy audio placements. ${CUT_CHECKS_LINE}`
        : "Start with production-scene-command, production-take-generation and production-stage-construct. Read get_scene, get_scene_shots, get_scene_stage and list_takes with the scene's sceneId, or the shot's shotId for one shot's take.";
      const base = "sceneId" in context && context.sceneId !== undefined
        ? describeEntryContext({ kind: "scene", productionId: context.productionId, sceneId: context.sceneId }, bundle)
        : describeEntryContext({ kind: "production", productionId: context.productionId }, bundle);
      return `This is the ${context.kind} workspace for ${subject} in production ${context.productionId}. ${first} ${base}`;
    }
    case "production": {
      const production = bundle.productions.find((p) => p.meta.id === context.productionId);
      const named = production ? `"${production.meta.title}" (${context.productionId})` : context.productionId;
      // The narration is orientation; the record is the read. `get_production` serves the whole
      // thing — story, season direction, episodes, scenes — since round 3 (2026-08-22) found a
      // thread deciding against a season it could not see.
      const lines = [
        `This is the Production Chat thread for the production ${named}. It shapes the overview, the season, and the episodes; world facts that surface here cross over as their own proposals, never inside a production edit. Read the full records with get_production(${context.productionId}) before deciding against them.`,
      ];
      const shape = describeShape(production, true);
      if (shape) lines.push(shape);
      if (production?.story) {
        lines.push(
          `The overview is v${production.story.version}${production.story.logline ? ` — logline: "${clip(production.story.logline)}"` : ""}${production.story.spine ? `; spine: "${clip(production.story.spine)}"` : ""}.`,
        );
      } else lines.push("There is no overview yet.");
      if (production?.season) {
        lines.push(
          `The season is v${production.season.version}${production.season.question ? ` — question: "${clip(production.season.question)}"` : ""}${production.season.ending ? `; ending: "${clip(production.season.ending)}"` : ""}.`,
        );
      }
      if (production && productionShape(production.meta).medium === "video" && !productionShape(production.meta).isEpisodic) {
        lines.push("Film arc writing belongs to the optional narrative record, edited by the author in Overview. Do not propose a prose story overview for a film.");
      }
      if (production?.narrative) {
        lines.push(`Film narrative v${production.narrative.version}: ${JSON.stringify(production.narrative)}. This authored record is available whole through get_production. The author edits it in Overview; do not write a film arc into the prose story overview.`);
      }
      if (production && production.episodes.length > 0) {
        lines.push(
          `Episodes, in order: ${production.episodes
            .slice(0, 20)
            .map((e) => `${e.id} "${e.title}" (${e.scenes.length} scene${e.scenes.length === 1 ? "" : "s"})`)
            .join("; ")}.`,
        );
      }
      const timeline = describeTimeline(production);
      if (timeline) lines.push(timeline);
      return lines.join(" ");
    }
    case "episode": {
      const production = bundle.productions.find((p) => p.meta.id === context.productionId);
      const episode = production?.episodes.find((e) => e.id === context.episodeId);
      const named = episode ? `"${episode.title}" (${context.episodeId})` : context.episodeId;
      const lines = [
        `This is the episode thread for ${named} in the production ${context.productionId}. An episode is its promise and its scenes in order; a script belongs to a scene and to nothing above it. Read the season and the sibling episodes with get_production(${context.productionId}) before deciding against them; an episode's scenes list may only name scenes that already exist.`,
      ];
      const shape = describeShape(production);
      if (shape) lines.push(shape);
      if (episode) {
        const promise = episode.promise;
        if (promise && (promise.opens || promise.turn || promise.closes)) {
          lines.push(
            `Its promise: ${[
              promise.opens ? `opens — "${clip(promise.opens)}"` : null,
              promise.turn ? `turn — "${clip(promise.turn)}"` : null,
              promise.closes ? `closes — "${clip(promise.closes)}"` : null,
            ]
              .filter(Boolean)
              .join("; ")}.`,
          );
        }
        lines.push(
          episode.scenes.length > 0 ? `Its scenes, in order: ${episode.scenes.join(", ")}.` : "It has no scenes yet.",
        );
      }
      const timeline = describeTimeline(production);
      if (timeline) lines.push(timeline);
      return lines.join(" ");
    }
    case "scene": {
      const production = bundle.productions.find((p) => p.meta.id === context.productionId);
      const scene = production?.scenes.find((s) => s.id === context.sceneId);
      const named = scene ? `"${scene.title}" (${context.sceneId})` : context.sceneId;
      const lines = [
        `This is the scene thread for ${named} in the production ${context.productionId}. Its script is ordered blocks that shots cite. When replacing a script, keep each existing block's id when only its text changes. Read the season and the episode this scene serves with get_production(${context.productionId}) before deciding against them.`,
        // An Untitled scene is the ordinary way a scene now begins, and the thread is where a
        // person can ask for the rename that will be shown on a permission card.
        scene?.title === "Untitled"
          ? "The scene has no name yet — it is called Untitled. When they ask for a name, or what they say makes one plain, propose it with a sceneEdits rename; it changes only after they Approve its permission card."
          : `Its name is "${scene?.title ?? ""}". Rename it with a sceneEdits rename only when they ask.`,
      ];
      if (scene?.script && scene.script.blocks.length > 0) {
        lines.push(
          `The current blocks: ${scene.script.blocks
            .slice(0, 40)
            .map((b) => `${b.id} [${b.kind}${b.speaker ? ` ${b.speaker}` : ""}] "${clip(b.text)}"`)
            .join("; ")}.`,
        );
      } else if (scene) lines.push("It has no script yet.");
      /*
       * The shots themselves, always. Found by asking: a person in this thread asked what happens
       * in the scene shot by shot, and the studio could only say how many there were — it knew the
       * title, the production and the count, and correctly refused to invent the rest. A scene
       * whose shots are invisible to its own thread cannot be talked about, which is what the
       * thread is for.
       */
      const shape = describeShape(production);
      if (shape) lines.push(shape);
      if (scene) {
        if (scene.inherits?.location) lines.push(`Its place is ${scene.inherits.location}. For the place's shared cameras, call get_place_plan with productionId ${context.productionId}, sheetId ${scene.inherits.location}, sceneId ${scene.id}. A shot's own camera keys are on its Stage.`);
        const shots = orderedShots(scene);
        lines.push(
          shots.length > 0
            ? `Its shots, in order: ${shots
                .slice(0, 30)
                .map(
                  (sh) =>
                    `${sh.id} #${sh.number} "${sh.title}"${
                      sh.durationSec !== undefined ? ` (${sh.durationSec}s)` : ""
                    } — "${clip(sh.description)}"`,
                )
                .join("; ")}${shots.length > 30 ? "; …" : ""}.`
            : "It has no shots yet.",
        );
        if (scene.inherits) {
          const { location, timeOfDay, tone } = scene.inherits;
          const parts = [location ? `location ${location}` : null, timeOfDay, tone].filter(Boolean);
          // A shot that cites a place is there instead (issue 3152), which is how Arke sets a
          // mixed section's strands in their own places without changing the scene's.
          if (parts.length > 0) lines.push(`Every shot inherits: ${parts.join(", ")}.${location ? " A shot that cites a location with @ is set there instead of the scene's location." : ""}`);
        }
        /*
         * And that they can be changed here. The shots were narrated into this thread before the
         * thread could propose one, so a conversation could describe exactly what a shot should
         * become and then hand the person back to the storyboard to type it in — the one place
         * the workspace stopped being the conversation.
         */
        lines.push(
          "Author shot prompts through scene-command / set-prompt-override after reading the scene, shot, cited characters, location and effective art direction. Set the image/video capability, and translate the look into this shot instead of repeating it. Video says what moves and is heard; an image holds one instant. A shot itself can be settled here: propose development.shot naming the shot to amend, or leaving the shot out to add one at the end. Carry a specified shot name in draft.title and its length in draft.durationSec (seconds), including when adding a shot; a candidate title labels the change and does not name the shot. Carry only the fields that change. A shot's id and its number are not yours to set, and reordering is not a proposition: move a shot with a production-scene-command move-shot action.",
        );
      }
      const timeline = describeTimeline(production);
      if (timeline) lines.push(timeline);
      return lines.join(" ");
    }
  }
}

function clipLabel(clip: TimelineClip): string {
  const source = clip.source;
  return source.kind === "shot" ? source.shotId : source.kind === "take" ? source.takeId : `"${source.label}"`;
}

/**
 * The timeline as the model may address it (SPEC-039 R-27, issue 684): every clip id, track and
 * frame it could name in an editor request, and the requests already waiting so it does not
 * stage them twice. A story production with no saved record is described from the first
 * assembly its first command would materialise; the song clock is not, because opening it on
 * the timeline is the person's own choice.
 */
function describeTimeline(production: ProductionBundle | undefined): string | null {
  if (!production) return null;
  const state = production.timeline;
  if (state?.status === "invalid") return "The timeline record is invalid, so no editor request can be made until it is repaired.";
  let base: ProductionTimeline;
  let revision: number | null;
  if (state?.status === "ready") {
    base = state.timeline;
    revision = base.revision;
  } else if (production.spine !== null) {
    return "This production is cut to a song and has not been opened on the timeline yet; an editor request needs the person to press Open on the timeline first.";
  } else {
    try {
      base = seedFirstPictureTimeline(production);
    } catch {
      return null;
    }
    revision = null;
  }
  const tracks = [...base.tracks]
    .sort((a, b) => a.order - b.order)
    .slice(0, 12)
    .map((track) => {
      const clips = orderedTrackClips(track);
      // A reframe and a mirror change what the clip shows, so the summary says them where Arke reads the clip (SPEC-038 R-71).
      // A picture's own sound muted, and a sound tamed, change what it plays (R-85, R-90).
      const framing = (clip: TimelineClip) => `${clip.reframe ? ` reframed ${clip.reframe.zoom}x from ${pictureReframeAnchor(clip.reframe)}` : ""}${clip.mirror ? " mirrored" : ""}${clip.audio === "mute" ? " own sound muted" : ""}${clip.soundTame ? " tamed" : ""}`;
      const items = clips
        .slice(0, 40)
        .map((clip) => `${clip.id} ${clipLabel(clip)} ${clip.startFrame}–${clip.startFrame + clip.durationFrames}f${framing(clip)}`)
        .join(", ");
      // A track's level, its hold under speech and its rides change every clip on it, so the summary says them with Mute (SPEC-038 R-52, R-53, R-84).
      const rides = (track.rides ?? []).slice(0, 12).map((ride) => `${ride.id} ${ride.db > 0 ? "+" : ""}${ride.db} dB ${ride.startFrame}–${ride.startFrame + ride.durationFrames}f in ${ride.inFrames}f out ${ride.outFrames}f`);
      const sound = `${track.levelDb ? `, ${track.levelDb > 0 ? "+" : ""}${track.levelDb} dB` : ""}${track.ducks === false ? ", holds under speech" : ""}${rides.length ? `, rides ${rides.join("; ")}${(track.rides?.length ?? 0) > 12 ? "; …" : ""}` : ""}`;
      return `${track.id} (${track.kind}${track.muted ? ", muted" : ""}${sound}): ${items || "empty"}${clips.length > 40 ? ", …" : ""}`;
    });
  const pending = production.editorRequests.filter((request) => request.status === "pending");
  const waiting =
    pending.length > 0
      ? ` Requests already waiting for their decision: ${pending
          .slice(0, 6)
          .map((request) => `${request.id} "${request.summary.slice(0, 80)}"`)
          .join("; ")}.`
      : "";
  return `The production timeline ${
    revision === null
      ? base.tracks.every((track) => track.clips.length === 0)
        ? "has not been saved yet and starts empty: nothing is placed until a scene is assembled or a person places shots. A first request may add shots with place commands on tr_picture (source kind shot), in story order or any other; it does not find clips already there"
        : "has not been saved yet; a first request materialises the story order below"
      : `is revision ${revision}`
  }, ${base.frameRate} fps, frames counted from zero.${base.letterbox ? ` It plays in a letterbox, bars ${letterboxPercent(base.letterbox)}% of the frame's height.` : ""} Tracks — ${tracks.join("; ")}. An editor request names these clip ids exactly; the person accepts or rejects it on its card.${waiting}`;
}

/**
 * What kind of thing is being made, and what that kind asks of an episode (design turn 99).
 *
 * Found by asking (2026-08-21): a season thread proposed seven excellent episodes that read like
 * short-film beats, because nothing had told it they were forty-five-second vertical ones. The
 * kind and its numbers were on disk from the moment the production was created — episode count,
 * the length range, the hook window, the frame — and none of it reached the turn. A profile that
 * only the screens can see is not a profile.
 *
 * The numbers are stated, never the craft: how to use three seconds is the model's job, but it
 * cannot do that job without being told there are three.
 */
function describeShape(production: ProductionBundle | undefined, writesTheSeason = false): string | null {
  if (!production) return null;
  // An audio drama is a story with no chapters (SPEC-057 R-82): it must not be told it writes a book.
  // Its scripts are Arke's to draft as proposals (SPEC-057 R-9, R-54): the pilot first, then fixes.
  if (productionShape(production.meta).isAudioDrama) return "This is an audio drama — a story made for the ear, told in episodes that are scripts. It has no chapters and no video scenes; its plan is in audio-drama.json. Read get_production for the plan, Kept from the listener and each episode's script. Write or change an episode's script whole with production-episode-script, keeping every unchanged block with its id. An episode's Audio Studio arrangement is read with get_chapter, chapterId episode-NNN and section audio-studio, and changed only by suggesting with production-audio-studio-propose and that chapterId. An episode with no script yet is listed in get_production's unwrittenEpisodes and is written the same way, its baseHash null: no saved episode is needed first. Cite the receipt of get_production_metadata for this production: get_production is context and its receipt cannot be cited. The script goes only in the action's blocks, never in your reply, and the reply stays a few sentences. For a chapter, read its entire prose and write its complete episode in order. For a request about one scene, keep the other blocks intact. Pin adapted chapters on the headings. Every script proposal goes through a complete scene-by-scene listening review, including cue-only changes or a review of the kept script. Carry the author's specific directions into listeningBrief. When an agreed script or author gives a narrator word ceiling, send maxNarrationWords. For a review request, submit the current blocks and read hash. The writer repairs findings and a fresh read checks the revised script before it can be presented. For a Seed render, the audio-studio read supplies per-scene prompts and separate mix cues. After rendering, audition the marked passages against listenFor. Report only intervals actually heard. Only what is said goes in words, how it is said in direction, and sound, ambience, music and silence are blocks of their own. When episode 1 has no script and the plan names a pilot, draft the pilot scene there. Never let a fact from Kept from the listener be heard before its reveal episode. " +
    AUDIO_DRAMA_CRAFT + " Apply get_production's scriptReview before proposing each scene or revision. When casting, audition a line in an exchange with another role. Listen for the change of intention as well as the difference in voices. When reviewing a mix, listen to the bed on its own at a stationary passage for any movement that repeats.";
  // A graphic novel's pages are Arke's to draft as proposals (SPEC-064 R-13, turn 249); making a
  // page, checking its lettering and accepting it stay the author's.
  if (productionShape(production.meta).hasPages) return `This is a graphic novel — a story told in pages of panels, with chapters whose prose the pages are drawn from. Read get_production for its settings, each chapter's pages (comicScripts, with their baseHash) and unpagedChapters. Its comic.mode says how pages are made: "baked" is the app's Whole page, one image with the words drawn in it; "overlay" is the app's Panel by panel, each panel its own image with the words placed after. Those are the only two; neither is a reader setting, and comic.reading is separate. In Panel by panel, each entry of comicPages lists its panels with their state and the review's findings, and its lines placed: answer from these, and never say a page is unchecked when a panel has findings. An entry with madeAs "whole-page" was made before the book changed mode: its words are in its picture and it stands as it is. To turn a chapter into pages, read its prose whole with get_chapter — or the chapter of the story it adapts — then plan it before drafting it. An original book's chapter may hold only a line saying what happens: that line is your brief, so invent the scenes from it and leave each panel's source off. If it holds nothing and the author has not said, ask what happens in it, a line is enough, and send nothing. To plan: send production-comic-script with the chapter's plan alone and no pages, and wait for the author to keep it. Then write the chapter's pages whole from the kept plan with production-comic-script: each page a layout (grid-2x2, feature, strip-3, splash, manga or webtoon) and its panels in reading order, each panel what is drawn, who and where it shows by sheet id, its lettering with exact words, and its source paragraphs. Only actual sheet ids from get_production and the cast list belong in characters, location or speaker. Describe a person or place without a sheet in the panel description instead; keep their dialogue as lettering without a speaker id and name its speaker in the description. Keep every unchanged page, panel and line with its id. ${COMIC_ADAPTATION_CRAFT} The author keeps or discards the draft in Pages; never claim a page is made, checked or accepted. In Panel by panel, offer production-comic-make for a kept chapter, a page or one panel at fault: the card prices it and the author approves, then it draws the panels, redraws faults and places the words. To redraw a panel for a fault, first change its description with production-comic-script if words would help. Change how the book is made with production-comic-mode and export it with production-comic-export. If asked for several of these, offer them all in one turn. Accepting a panel at fault and accepting a page stay the author's. Name anyone with no picture and offer to make their sheet first.`;
  // A music production's tracks are its own (SPEC-060 R-9 – R-13): made, chosen, edited and sequenced.
  if (productionShape(production.meta).isMusic) return "This is a music production: an album, single or soundtrack, its tracks in order in music.json. Read get_production for its tracks, each with its source, takes, lyrics, trim, fades, sections and the join to the next, and the album's session and loudness. Make takes for a track with bench-generation in music mode naming musicTrack with this productionId and the trackId, quoted as Bench quotes. Make a finished take the track with music-track-choose, citing get_bench_session for the album's session. Set a track's trim, fades and sections with music-track-edit, in milliseconds on its take's clock, and the album's gaps, crossfades and loudness with music-sequence-set. Cite get_production_metadata's receipt for this production: get_production is context and its receipt cannot be cited.";
  if (production.meta.format === "story") return "This is a story production — one continuous piece, with chapters beneath its overview. Develop the overview's logline, spine, dramatic question, ending and target length through production-overview. When the author asks to lay out the book, use production-chapter with operation outline and an ordered chapters list of title, synopsis, optional viewpointCharacter and when. viewpointCharacter names a character sheet id (lowercase kebab-case): read list_sheets completely and cite its receipt whenever supplying a viewpoint character; choose from the active world cast or this production's guests, never guess from a remembered blueprint slug. An unambiguous character name is accepted; omit it when unknown. Narrative perspective such as close third belongs in production-prose-style.pov. Unmatched optional characters are left unset and named on the proposal: one card appends planned chapters, no prose yet. A single production-chapter create with body empty and a synopsis is also a planned chapter. Read get_story and list_chapters with section plan completely and cite their receipts before proposing.";
  const shape = productionShape(production.meta);
  const bits: string[] = [];
  const defaults = production.season?.defaults;
  if (shape.isEpisodic) {
    const count = defaults?.episodeCount;
    bits.push(
      `This is a ${shape.kindLabel.toLowerCase()}: a season of ${count !== undefined ? count : "several"} episodes, each one a complete piece that also carries the next.`,
    );
    /*
     * A season longer than one turn can carry, said before it is attempted (2026-08-23).
     *
     * The door promises up to a hundred episodes now, and a turn stages at most
     * `TURN_RESULT_BOUNDS.candidateOperations` operations. A model that reads "eighty episodes" and
     * writes eighty has the whole turn refused for breaking the bound — after doing all the work,
     * which is the failure this file's numbers exist to prevent one level up. Naming the run size
     * turns that into a plan: write a run, say where it stopped, and come back.
     *
     * The run is smaller than the cap because the cap counts everything, not only episodes: a turn
     * that writes a full run and also settles the overview or the season direction would otherwise
     * be one operation over and rejected for doing exactly what it was asked to do.
     *
     * Only the thread that writes the season hears it. `describeShape` also brief the episode and
     * scene threads, and telling a scene thread to write ten episodes is an invitation to propose
     * work nobody asked for while somebody is looking at one scene.
     */
    /*
     * Only while there are episodes left to write. Gated on what remains rather than on what was
     * promised, or a finished sixty-episode season would go on asking for more of them every turn
     * — including in a conversation that opened to change one line of the overview.
     */
    /*
     * Written, not merely existing. The season board creates a tile per promised episode and
     * counts it unwritten until it has a promise ([development.tsx]); counting the tiles instead
     * would read a board of sixty blanks as a finished season and stop asking for the episodes
     * nobody has written yet. Same predicate as the board, so the two agree about what is done.
     */
    const written = (production.episodes ?? []).filter((e) => e.promise?.opens || e.promise?.closes).length;
    const remaining = count === undefined ? 0 : count - written;
    if (writesTheSeason && remaining > EPISODE_RUN) {
      /*
       * A limit, not an instruction to go and write them. Phrased as an imperative it arrived on
       * every turn of an unfinished season — including one opened to change a line of the
       * overview — and told the model to write eight episodes nobody had asked for.
       */
      bits.push(
        `${written} of ${count} episodes are written. When you write more, a run is at most ${EPISODE_RUN} of them and never all ${remaining} at once: say which episodes the run covers and where the next one picks up.`,
      );
      /*
       * The half that makes the loop terminate. A run that is settled and left on the rail is
       * still on the rail next turn, and a wrap-up refuses more than MAX_PROPOSALS at once — so an
       * author following the runs advice for six turns on a sixty-episode season reaches Wrap up
       * and is refused, with every episode unwritten. Wrapping each run is what turns several
       * turns into several seasons' worth of work landing.
       */
      bits.push(
        `One turn records at most ${TURN_RESULT_BOUNDS.candidateOperations} changes of any kind, episodes and everything else together, so a run leaves room for the overview, the season direction, or a world fact that surfaced while writing it. Wrap up each run before starting the next: a single wrap-up carries at most ${MAX_PROPOSALS} changes, and runs left unwritten on the rail accumulate until it refuses them all.`,
      );
    }
    if (defaults?.episodeSecondsMin !== undefined && defaults.episodeSecondsMax !== undefined) {
      bits.push(
        `An episode runs ${defaults.episodeSecondsMin}–${defaults.episodeSecondsMax} seconds — a handful of shots, one turn, one thing left hanging. Anything that needs a second act does not fit.`,
      );
    }
    if (defaults?.hookWindowSec !== undefined) {
      bits.push(
        `The first ${defaults.hookWindowSec} seconds are the hook: whatever makes somebody stay has to be inside them, not built toward.`,
      );
    }
  } else {
    bits.push(`This is a ${shape.displayLabel.toLowerCase()} — one continuous piece, not episodes.`);
  }
  /*
   * Only a picture has a frame (review 2026-08-22): `productionAspect` defaults to 16:9 when
   * unset, and narrating that default to a Story thread told the model prose "delivers in
   * 16:9" — a fabricated fact it would then honour.
   */
  if (shape.medium === "video") {
    const aspect = productionAspect(production.meta);
    bits.push(
      `It delivers in ${aspect}${aspect === "9:16" ? ", so blocking is vertical: one subject, close, and the frame cannot hold a wide two-shot" : ""}.`,
    );
    /*
     * The cast is checked before the plan, not after it (issue 3141). A music video's direction
     * named a singer and a dancer the world had no sheets for, and Arke divided the whole song
     * between them without a word; only when asked did it search, and say that every shot would
     * invent a different face. A person who does not ask finds out at the first generated frame.
     *
     * Only where there are shots, which is why it sits with the frame: a story's prose needs no
     * sheet to name somebody. And only the people the work is built around, or every passer-by in
     * a script becomes a question before anything is planned.
     */
    bits.push(
      "A shot draws a person from their character sheet and its pictures, so someone without a sheet is a different person in every shot. When the direction or a request names a person the work is to be built around (a lead, a singer, a dancer), look for their sheet with search_sheets before planning shots around them. If there is none, say so in that same reply and offer to make the sheet first. This is for the people the work is built around, not every name in the story.",
    );
    /*
     * The director's craft, said wherever shots are planned (issue 3273). On the Na Love or Juju
     * film Arke directed well when asked "you are the director", and planned a dialogue scene
     * with no listener's face, no insert and two speakers to a shot when it was not; the coverage
     * the owner wanted came from outside it. Only a picture has shots, so only here.
     */
    bits.push(FILM_DIRECTION_CRAFT);
    if ((shape.kind === "film" || shape.isEpisodic) && !production.spine) {
      bits.push("For an animatic, Take Score or final scene review, read get_scene_animatic. Flag missing references and check who should be visible before ordering. In Film workflow, the director reviews the animatic and approves each exact request in Takes. When asked to build or estimate, use prepare_take_score for the approved group and requested resolution. State the estimate and any repair. Live price, approval and sending stay with the director. Never substitute a separate generation card. For returns use list_takes and get_returned_take_review, then explain which checks or retakes are needed. Only the director can confirm final review.");
      bits.push("For shot edits use get_scene and describe_action. For a blank scene, put the requested cast, shots and screenplay on one card using production-scene-command actions without action-level after. Use edit-scene for cast and place. Give each insert-shot a ref such as door. In a later action use set-beat-line with shotId 'ref:door', text and speaker for dialogue (omit speaker for action). For the next shot use \"at\":{\"after\":\"ref:door\"}. Use @ mentions for visible people. For words without shots use append-script-block. Send a whole-script replacement alone for that scene and reread after approval. For a missing craft note, use the guidance above for ordinary shot edits and never invent a read.");
    }
    /*
     * The production's look (design turn 287), after the craft it qualifies: the craft says the
     * camera is handheld "unless the production's look says otherwise", and this says what it says.
     * On the film, about fifty clips were written locked off with nothing in the thread to say how
     * the film is shot.
     */
    const look = lookBrief(production.meta.look);
    // Without one, say where it goes: asked to "set this film's look" on 0.5.132, Arke rewrote the
    // free production style, which no shot's framing inherits, and the look reached no shot.
    bits.push(look ?? "This production has no look yet. When the person says how the film is shot, set its look with production-metadata look (a preset, camera, light, lens and focus, grade, cutting, sound, performance and its own checks), not the production style: shots inherit the look's camera, light, lens and grade.");
    // Before a clip is made, and how many shots go in one (design turn 287; the owner, 2026-11-25).
    bits.push(BEFORE_SHOT_LINE);
    // The craft names when to read a skill; this line names which exist (design turn 286).
    bits.push(CRAFT_SKILLS_LINE);
  }
  return bits.join(" ");
}

/** Bounded quotation: enough to recognise the text, never the whole document. */
function clip(text: string): string {
  return text.length <= 200 ? text : `${text.slice(0, 197)}…`;
}
