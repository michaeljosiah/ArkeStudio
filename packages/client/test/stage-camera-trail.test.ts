import assert from "node:assert/strict";
import { it } from "node:test";
import { BufferGeometry, Float32BufferAttribute, Line, PerspectiveCamera } from "three";
import { sampleStageCamera, type StagingKey } from "@arke-studio/contracts";
import { StageViewport, type StageData } from "../src/screens/scene-workspace/stage-viewport.js";

it("uploads the camera trail once, then follows authored motion even during a drag", () => {
  const keys: StagingKey[] = [0, 2].map(t => ({ t, p: [0, 2, 3], l: [0, 1, 0], anchor: "rail", anchorSpace: "local" }));
  const data: StageData = {
    durationSec: 2, at: 0, keys, active: 0, mode: "look", fov: 45, aspect: 1.5, lensLabel: "",
    rig: undefined, seed: undefined, rigIntensity: undefined, cast: [],
    sets: [{ name: "Rail", group: "rail", x: 0, z: 0, w: 4, h: 1, d: 1 }],
    objectMotions: [{ group: "rail", keys: [{ t: 0, p: [0, 0, 0] }, { t: 2, p: [2, 0, 0] }] }],
  };
  const position = new Float32BufferAttribute(new Float32Array(60 * 3), 3);
  const line = new Line(new BufferGeometry().setAttribute("position", position));
  // A headless buffer fixture: exercise the real viewport setter, camera evaluator and upload
  // with the transform held, which defers the expensive scene rebuild until the drag ends.
  const viewport = Object.assign(Object.create(StageViewport.prototype), {
    data, path: line, pathInputs: "", pathNeedsCheck: true, samplingKeys: [], recordingAt: null,
    shot: new PerspectiveCamera(data.fov, data.aspect), transform: { dragging: true },
  }) as { set(data: StageData): void; drawPath(): void };
  const expectFresh = (input: StageData) => {
    const expected: number[] = [];
    for (let i = 0; i < position.count; i++) {
      const at = i / (position.count - 1) * input.durationSec;
      expected.push(...sampleStageCamera({ version: 1, keys, sets: [...input.sets], cast: [], objectMotions: [...input.objectMotions!] }, at, input.durationSec).p);
    }
    assert.deepEqual(position.array, Float32Array.from(expected));
  };

  viewport.drawPath();
  expectFresh(data);
  const uploads = position.version;
  viewport.drawPath();
  viewport.set({ ...data, at: 1 });
  viewport.drawPath();
  assert.equal(position.version, uploads, "idle frames and a moving playhead reuse the same trail");

  data.objectMotions![0]!.keys[1]!.p[0] = 4;
  viewport.set(data);
  viewport.drawPath();
  assert.equal(position.version, uploads + 1);
  expectFresh(data);

  const shorter = { ...data, durationSec: 1 };
  viewport.set(shorter);
  viewport.drawPath();
  assert.equal(position.version, uploads + 2);
  expectFresh(shorter);
});
