import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ProductionTimelineSchema,
  anchorFilmFrame,
  anchorFootageFrame,
  applyTimelineCommands,
  compileTrustedTimelineSteps,
  describeTimelineCommand,
  finishTrustedTimelineSteps,
  redoTimelineHistory,
  soundAnchorProblem,
  textLookForNewClip,
  undoTimelineHistory,
  type ArtifactSidecar,
  type ProductionBundle,
  type ProductionTimeline,
  type TimelineClip,
  type TimelineClipCommand,
  type TimelineCommand,
} from "../src/index.js";

/**
 * A sound that follows its picture (SPEC-043 R-23 – R-27), each rule as the owner agreed it on
 * 17 December 2026. Three shots of one film, five seconds each at 24 fps, and on Effects the sounds
 * spotted to them: a re-cut carries each to where its frame went.
 */

const FILM = "ar_01J8E0000000000000000000A3", SOUND = "ar_01J8E0000000000000000000B1";
const sources = { production: { meta: { id: "p" } } as ProductionBundle,
  artifacts: [{ id: FILM, kind: "video", mediaInfo: { hasAudio: true, durationSec: 20 } }, { id: SOUND, kind: "audio", mediaInfo: { hasAudio: false, durationSec: 3 } }] as ArtifactSidecar[] };
const sourceLength = (clip: TimelineClip) => clip.source.kind === "artifact" && clip.source.artifactId === FILM ? 480 : undefined;
const shot = (id: string, startFrame: number, sourceInFrames: number) => ({ id, startFrame, durationFrames: 120, sourceInFrames, source: { kind: "artifact", artifactId: FILM, label: id } });
const fx = (id: string, startFrame: number) => ({ id, startFrame, durationFrames: 12, sourceInFrames: 0, source: { kind: "artifact", artifactId: SOUND, label: id } });

/** Shots a, b and c back to back; on Effects a crunch at 156 (b's footage frame 60) and a clink at 300 (c's 60), and a door at 600 anchored to nothing. */
function film(): ProductionTimeline {
  const bare = ProductionTimelineSchema.parse({ schemaVersion: 1, revision: 0, frameRate: 24, tracks: [
    { id: "tr_picture", kind: "picture", name: "Picture", order: 0, muted: false, clips: [shot("cl_a", 0, 0), shot("cl_b", 120, 24), shot("cl_c", 240, 0)] },
    { id: "tr_fx", kind: "audio", name: "Effects", order: 1, muted: false, clips: [fx("cl_crunch", 156), fx("cl_clink", 300), fx("cl_door", 600)] },
  ], history: { undo: [], redo: [] } });
  return apply(bare, { kind: "anchor-sound", clipId: "cl_crunch", to: "cl_b" }, { kind: "anchor-sound", clipId: "cl_clink", to: "cl_c" });
}
function apply(base: ProductionTimeline, ...commands: TimelineClipCommand[]): ProductionTimeline {
  return applyTimelineCommands(base, commands, { sources, sourceLength, effectAuthority: "human" });
}
const clipOf = (value: ProductionTimeline, id: string) => value.tracks.flatMap(track => track.clips).find(clip => clip.id === id);
const at = (value: ProductionTimeline, id: string) => clipOf(value, id)?.startFrame;

describe("a sound that follows its picture", () => {
  it("is anchored where it stands, to the frame of footage under it, and freed again; anchoring moves nothing", () => {
    const anchored = film();
    assert.deepEqual(clipOf(anchored, "cl_crunch")!.anchor, { clipId: "cl_b", atFrame: 60 }, "film frame 156 is b's footage frame 24 + 36");
    assert.deepEqual([at(anchored, "cl_crunch"), at(anchored, "cl_clink")], [156, 300]);
    const freed = apply(anchored, { kind: "anchor-sound", clipId: "cl_crunch", to: null });
    assert.equal("anchor" in clipOf(freed, "cl_crunch")!, false);
    assert.deepEqual([{ kind: "anchor-sound", clipId: "cl_crunch", to: "cl_b" }, { kind: "anchor-sound", clipId: "cl_crunch", to: null }]
      .map(command => describeTimelineCommand(command as TimelineCommand)), ["Anchor sound to its picture", "Free sound from its picture"]);
    // Only a take's or a file's sound on an audio track follows, and only a clip on a Picture track leads.
    assert.throws(() => apply(anchored, { kind: "anchor-sound", clipId: "cl_a", to: "cl_b" }), /Only a sound on an audio track follows a picture/);
    assert.throws(() => apply(anchored, { kind: "anchor-sound", clipId: "cl_door", to: "cl_clink" }), /follows a clip on a Picture track/);
    const same = compileTrustedTimelineSteps(anchored, [{ id: "same", authority: "human", commands: [{ kind: "anchor-sound", clipId: "cl_crunch", to: "cl_b" }] }], { sources, sourceLength });
    assert.equal(finishTrustedTimelineSteps(anchored, same).kind, "unchanged", "the anchor it already has is no edit");
    const written = JSON.parse(JSON.stringify(anchored)) as ProductionTimeline;
    written.tracks[0]!.clips[0]!.anchor = { clipId: "cl_b", atFrame: 0 };
    assert.equal(ProductionTimelineSchema.safeParse(written).success, false, "a picture holds no anchor");
  });

  it("is carried when its picture moves, and Undo puts both back in one step", () => {
    const moved = apply(film(), { kind: "move-to-frame", clipId: "cl_b", startFrame: 720 });
    assert.equal(at(moved, "cl_crunch"), 756, "720 + (60 − 24)");
    assert.deepEqual([at(moved, "cl_clink"), at(moved, "cl_door")], [300, 600], "the others' pictures stayed, and so did they");
    const saved = ProductionTimelineSchema.parse(JSON.parse(JSON.stringify(moved)));
    assert.deepEqual([at(undoTimelineHistory(saved), "cl_b"), at(undoTimelineHistory(saved), "cl_crunch")], [120, 156]);
    assert.deepEqual([at(redoTimelineHistory(undoTimelineHistory(saved)), "cl_b"), at(redoTimelineHistory(undoTimelineHistory(saved)), "cl_crunch")], [720, 756]);
    // A swap on the base track moves two pictures and both their sounds.
    const swapped = apply(film(), { kind: "move-adjacent", clipId: "cl_b", direction: "later" });
    assert.deepEqual([at(swapped, "cl_c"), at(swapped, "cl_b"), at(swapped, "cl_clink"), at(swapped, "cl_crunch")], [120, 240, 180, 276]);
    // A ripple that moves the pictures moves their sounds once, not twice.
    const rippled = apply(film(), { kind: "ripple", atFrame: 120, deltaFrames: 48 });
    assert.deepEqual([at(rippled, "cl_b"), at(rippled, "cl_crunch"), at(rippled, "cl_clink"), at(rippled, "cl_door")], [168, 204, 348, 648]);
  });

  it("stays where it is when its picture is trimmed, its frames cut away included", () => {
    const headed = apply(film(), { kind: "trim", clipId: "cl_b", edge: "start", deltaFrames: 10 });
    assert.deepEqual([at(headed, "cl_b"), clipOf(headed, "cl_b")!.sourceInFrames, at(headed, "cl_crunch")], [130, 34, 156]);
    const cut = apply(film(), { kind: "trim", clipId: "cl_b", edge: "start", deltaFrames: 60 });
    assert.deepEqual([at(cut, "cl_b"), at(cut, "cl_crunch")], [180, 156], "its frame is trimmed away; it is kept where it was");
    // And moving the trimmed picture still carries it, from its frame outside the clip.
    assert.equal(at(apply(cut, { kind: "move-to-frame", clipId: "cl_b", startFrame: 780 }), "cl_crunch"), 756);
  });

  it("goes when its picture is deleted, and comes back with it", () => {
    const deleted = apply(film(), { kind: "delete", clipId: "cl_b" });
    assert.deepEqual([clipOf(deleted, "cl_crunch"), at(deleted, "cl_clink")], [undefined, 300]);
    const saved = ProductionTimelineSchema.parse(JSON.parse(JSON.stringify(deleted)));
    assert.deepEqual(clipOf(undoTimelineHistory(saved), "cl_crunch")!.anchor, { clipId: "cl_b", atFrame: 60 });
    const closed = apply(film(), { kind: "ripple-delete", clipId: "cl_b" });
    assert.deepEqual([clipOf(closed, "cl_crunch"), at(closed, "cl_c"), at(closed, "cl_clink")], [undefined, 120, 180], "a closed gap carries the next shot's sound");
  });

  it("stays with the half of a split picture that holds its frame", () => {
    const later = apply(film(), { kind: "place", trackId: "tr_fx", clip: fx("cl_slam", 200) as TimelineClip },
      { kind: "anchor-sound", clipId: "cl_slam", to: "cl_b" });
    const split = apply(later, { kind: "split", clipId: "cl_b", atFrame: 180, newClipId: "cl_b-2" });
    assert.deepEqual(clipOf(split, "cl_crunch")!.anchor, { clipId: "cl_b", atFrame: 60 });
    assert.deepEqual(clipOf(split, "cl_slam")!.anchor, { clipId: "cl_b-2", atFrame: 104 }, "the right half starts at footage frame 84; 200 is its 104");
    const moved = apply(split, { kind: "move-to-frame", clipId: "cl_b-2", startFrame: 900 });
    assert.deepEqual([at(moved, "cl_slam"), at(moved, "cl_crunch")], [920, 156]);
  });

  it("is anchored again where it stands when its picture changes speed or turns round, or when it is nudged", () => {
    const fast = apply(film(), { kind: "set-clip-speed", clipId: "cl_b", speed: 2 });
    assert.equal(at(fast, "cl_crunch"), 156, "it stays where it is");
    assert.deepEqual(clipOf(fast, "cl_crunch")!.anchor, { clipId: "cl_b", atFrame: anchorFootageFrame(clipOf(fast, "cl_b")!, 156) });
    assert.equal(at(apply(fast, { kind: "move-to-frame", clipId: "cl_b", startFrame: 720 }), "cl_crunch"), 756, "then goes where its picture goes");
    const back = apply(film(), { kind: "set-clip-reverse", clipId: "cl_b", reverse: true });
    const turned = clipOf(back, "cl_b")!;
    assert.deepEqual([at(back, "cl_crunch"), anchorFilmFrame(turned, clipOf(back, "cl_crunch")!.anchor!.atFrame)], [156, 156]);
    // Backwards, a trim of the head moves the picture's start and leaves every other frame where it was.
    assert.equal(at(apply(back, { kind: "trim", clipId: "cl_b", edge: "start", deltaFrames: 10 }), "cl_crunch"), 156);
    const nudged = apply(film(), { kind: "move-to-frame", clipId: "cl_crunch", startFrame: 160 });
    assert.deepEqual(clipOf(nudged, "cl_crunch")!.anchor, { clipId: "cl_b", atFrame: 64 }, "nudged four frames later, it is held four frames later");
    assert.equal(at(apply(nudged, { kind: "move-to-frame", clipId: "cl_b", startFrame: 720 }), "cl_crunch"), 760);
    // A copy of a sound follows the same picture from where the copy stands.
    const copied = apply(film(), { kind: "duplicate", clipId: "cl_crunch", newClipId: "cl_crunch-2" });
    const copy = clipOf(copied, "cl_crunch-2")!;
    assert.deepEqual(copy.anchor, { clipId: "cl_b", atFrame: anchorFootageFrame(clipOf(copied, "cl_b")!, copy.startFrame) });
  });

  it("keeps every sound an edit of sounds moved where it was put, and a title's sounds where they are when the title is trimmed (codex on PR 3696)", () => {
    // Two sounds spotted to one shot side by side; swapped on their track, both stay where the swap put them.
    const pair = apply(film(), { kind: "place", trackId: "tr_fx", clip: fx("cl_pour", 168) as TimelineClip }, { kind: "anchor-sound", clipId: "cl_pour", to: "cl_b" });
    const swapped = apply(pair, { kind: "move-adjacent", clipId: "cl_crunch", direction: "later" });
    assert.deepEqual([at(swapped, "cl_pour"), at(swapped, "cl_crunch")], [156, 168]);
    assert.deepEqual([clipOf(swapped, "cl_pour")!.anchor, clipOf(swapped, "cl_crunch")!.anchor], [{ clipId: "cl_b", atFrame: 60 }, { clipId: "cl_b", atFrame: 72 }]);
    assert.equal(at(apply(swapped, { kind: "move-to-frame", clipId: "cl_b", startFrame: 720 }), "cl_crunch"), 768, "and then follow their picture from there: 720 + (72 − 24)");
    // A title on a second Picture track, with a sound spotted half a second into it.
    const titled = apply(film(), { kind: "add-track", trackId: "tr_titles", trackKind: "picture", name: "Titles" },
      { kind: "place", trackId: "tr_titles", clip: { id: "cl_title", startFrame: 120, durationFrames: 72, sourceInFrames: 0,
        source: { kind: "text", text: "Lagos", label: "Lagos", look: textLookForNewClip(film()) } } as TimelineClip },
      { kind: "place", trackId: "tr_fx", clip: fx("cl_sting", 132) as TimelineClip }, { kind: "anchor-sound", clipId: "cl_sting", to: "cl_title" });
    const trimmed = apply(titled, { kind: "trim", clipId: "cl_title", edge: "start", deltaFrames: 10 });
    assert.deepEqual([at(trimmed, "cl_title"), clipOf(trimmed, "cl_title")!.sourceInFrames, at(trimmed, "cl_sting")], [130, 0, 132], "the title's head is trimmed; its sound stays");
    assert.equal(at(apply(trimmed, { kind: "move-to-frame", clipId: "cl_title", startFrame: 330 }), "cl_sting"), 332, "and goes where the title goes");
    // A ripple that takes out the frames a sound starts in cuts its head: it keeps what the ripple did (codex on PR 3696).
    const long = apply(film(), { kind: "add-track", trackId: "tr_room", trackKind: "ambience", name: "Room" },
      { kind: "place", trackId: "tr_room", clip: { ...fx("cl_bed", 130), durationFrames: 100 } as TimelineClip },
      { kind: "anchor-sound", clipId: "cl_bed", to: "cl_a" });
    const rippled = apply(long, { kind: "ripple", atFrame: 150, deltaFrames: -30 });
    assert.deepEqual([at(rippled, "cl_bed"), clipOf(rippled, "cl_bed")!.sourceInFrames, clipOf(rippled, "cl_bed")!.durationFrames], [120, 20, 80]);
    assert.deepEqual(clipOf(rippled, "cl_bed")!.anchor, { clipId: "cl_a", atFrame: 120 });
  });

  it("refuses a move that would carry it onto another clip, and a start before the film, with the reason", () => {
    assert.throws(() => apply(film(), { kind: "move-to-frame", clipId: "cl_b", startFrame: 564 }), /cl_crunch follows its picture and would land on cl_door on Effects/);
    // A pre-lap, twenty frames before its shot, would start before the film once the shot opens it.
    const prelap = apply(film(), { kind: "place", trackId: "tr_fx", clip: fx("cl_whoosh", 100) as TimelineClip }, { kind: "anchor-sound", clipId: "cl_whoosh", to: "cl_b" });
    assert.deepEqual(clipOf(prelap, "cl_whoosh")!.anchor, { clipId: "cl_b", atFrame: 4 });
    assert.throws(() => apply(prelap, { kind: "delete", clipId: "cl_a" }, { kind: "move-to-frame", clipId: "cl_b", startFrame: 10 }), /cl_whoosh follows cl_b and would start before the film/);
    // A reviewed performance keeps its own timing against its shot.
    assert.equal(soundAnchorProblem("dialogue", { source: { kind: "performance", performanceId: "pf_1", shotId: "sh_1", label: "line" } as TimelineClip["source"] }),
      "A reviewed performance keeps its own timing");
  });
});
