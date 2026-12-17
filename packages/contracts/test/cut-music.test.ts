import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import {
  applyTimelineCommands, auditionMusic, cutMusicComposer, CutMusicSchema, fitSceneMusic, orderedShots,
  placeSceneMusic, sceneMusicBrief, sceneMusicWindows, SceneRecordSchema, seedEmptyPictureTimeline,
  type ArtifactSidecar, type ClientMessage,
} from "../src/index.js";
import { isRemoteHostCommand } from "../src/remote-command-access.js";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(
  "../../../fixtures/worlds/the-undersong/productions/saltlight/" + name + ".json", import.meta.url), "utf8"));
const empty = seedEmptyPictureTimeline({ meta: fixture("production") });
const scene = SceneRecordSchema.parse(fixture("scenes/04-the-verse-rises"));

it("uses music direction, respects silence, and uses placed picture in preference to the planned duration", () => {
  const brief = sceneMusicBrief(scene);
  assert.match(brief, /quiet dread/);
  const shot = orderedShots(scene)[0]!;
  assert.ok(!brief.includes(shot.description));
  assert.equal(sceneMusicBrief(SceneRecordSchema.parse({ ...scene, score: { sound: { music: "No music." } } })), "");
  assert.equal(sceneMusicWindows([scene], empty)[0]?.frames, Math.round(19.5 * empty.frameRate));
  const picture = structuredClone(empty);
  picture.tracks[0]!.clips.push({
    id: "cl_01J8G0000000000000000000R1", startFrame: 5, durationFrames: 20, sourceInFrames: 0,
    source: { kind: "shot", shotId: shot.id, sceneNumber: scene.number, shotNumber: shot.number, label: shot.title },
  });
  assert.deepEqual(sceneMusicWindows([scene], picture), [{ scene, startFrame: 5, frames: 20 }]);
});

it("auditions exactly the fitted phrase and adds it without altering overlapping music", () => {
  const short = fitSceneMusic(24, 96, 24, 2, 30, -12);
  assert.equal(short.durationFrames, 2);
  assert.equal(short.sourceInFrames, 0);
  const fit = fitSceneMusic(24, 96, 24, 120, 50, -12);
  const cue = auditionMusic("score.wav", fit, 24);
  assert.equal(cue.sourceInSec, 1);
  assert.equal(cue.startSec, 1);
  assert.equal(cue.endSec, 5);
  assert.equal(cue.fadeIn?.durationSec, 0.25);
  assert.equal(cue.fadeOut?.startSec, 3.75);
  const artifact = { id: "ar_01J8G0000000000000000000R1", kind: "audio" } as ArtifactSidecar;
  const first = applyTimelineCommands(empty, placeSceneMusic(empty, artifact, fit, "cl_01J8G0000000000000000000R1", "A"));
  const next = applyTimelineCommands(first, placeSceneMusic(first, artifact, fit, "cl_01J8G0000000000000000000R2", "B"));
  assert.deepEqual(next.tracks[1], first.tracks[1]);
  assert.equal(next.tracks[2]?.clips[0]?.gainDb, cue.gainDb);
  assert.equal(next.library.length, 1);
  assert.equal(next.revision, 2);
  assert.equal(placeSceneMusic(next, artifact, { ...fit, startFrame: 120 }, "cl_01J8G0000000000000000000R3", "C").length, 1);
});

it("keeps the auditioned level when a volume ride crosses an otherwise empty music range", () => {
  const withRide = applyTimelineCommands(empty, [
    { kind: "add-track", trackId: "tr_music", trackKind: "music", name: "Music" },
    { kind: "sound-ride", trackId: "tr_music", rideId: "rd_theme",
      ride: { startFrame: 48, durationFrames: 48, db: 9, inFrames: 6, outFrames: 6 } },
  ]);
  const artifact = { id: "ar_01J8G0000000000000000000R1", kind: "audio" } as ArtifactSidecar;
  const place = (start: number) => applyTimelineCommands(withRide, placeSceneMusic(withRide, artifact,
    fitSceneMusic(start, 48, 24, 48, 0, -12), "cl_01J8G0000000000000000000R1", "Theme"));
  for (const start of [1, 48, 95]) {
    const placed = place(start);
    assert.deepEqual(placed.tracks[1], withRide.tracks[1]);
    assert.equal(placed.tracks[2]?.clips[0]?.gainDb, -12);
    assert.equal(placed.tracks[2]?.rides, undefined);
  }
  for (const start of [0, 96]) assert.equal(place(start).tracks[1]?.clips[0]?.startFrame, start);
});

it("allows only the desktop to ask for a bounded local score", () => {
  const window = CutMusicSchema.parse({ startFrame: 0, frames: 3000, frameRate: 25, seed: 5, port: 23765 });
  assert.equal(CutMusicSchema.safeParse({ ...window, frames: 3001 }).success, false);
  assert.equal(CutMusicSchema.safeParse({ ...window, port: 8080 }).success, false);
  const composer = cutMusicComposer(window, "Piano", 1);
  assert.equal(composer.params.lengthSec, 124);
  assert.ok(isRemoteHostCommand({ kind: "bench-dispatch", composer, cutMusic: { productionId: "saltlight", window } } as ClientMessage));
});
