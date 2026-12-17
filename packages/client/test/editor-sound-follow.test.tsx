import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { DEFAULT_MIX, type ArtifactSidecar, type MixSettings, type ProductionTimeline, type TimelineClip, type TimelineClipCommand, type TimelineTrack } from "@arke-studio/contracts";
import { ClipAnchor, ClipLoop, pictureUnder } from "../src/screens/editor-sound-follow.js";
import { masterStep, MixPanel } from "../src/screens/editor-audio.js";

/**
 * Turn 296's rows: Loop and Anchor under Gate and Tame, and Master loudness in the mix (SPEC-038 R-102,
 * R-107; SPEC-043 R-23). Each is one command a person sends; the rows read what the record holds.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true });

const ROOM = "ar_01J8G0000000000000000000R1", NEVER = "ar_01J8G0000000000000000000R2";
const artifacts = [{ id: ROOM, kind: "audio", file: "room.wav", mediaInfo: { hasAudio: true, durationSec: 12 } }, { id: NEVER, kind: "audio", file: "never.wav" }] as unknown as ArtifactSidecar[];
const sound = (extra: Partial<TimelineClip> = {}, artifactId = ROOM): TimelineClip =>
  ({ id: "cl_room", startFrame: 30, durationFrames: 48, sourceInFrames: 0, source: { kind: "artifact", artifactId, label: "room.wav" }, ...extra }) as TimelineClip;
const fx = { id: "tr_fx", kind: "ambience", name: "Room", order: 1, muted: false, clips: [] } as unknown as TimelineTrack;
const shot = { id: "cl_shot", startFrame: 0, durationFrames: 120, sourceInFrames: 0, source: { kind: "artifact", artifactId: "ar_01J8G0000000000000000000P1", label: "She gets in" } } as TimelineClip;
const timeline = { tracks: [{ id: "tr_picture", kind: "picture", name: "Picture", order: 0, muted: false, clips: [shot] }, fx] } as unknown as ProductionTimeline;

let root: Root | null = null, container: HTMLElement | null = null;
async function render(node: React.ReactNode): Promise<HTMLElement> {
  container = document.createElement("div"); document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(node));
  return container;
}
afterEach(async () => { await act(async () => root?.unmount()); container?.remove(); root = null; container = null; });
const button = (within: HTMLElement, label: string) => {
  const found = [...within.querySelectorAll("button")].find(element => element.getAttribute("aria-label") === label);
  assert.ok(found, `no button labelled ${label}: ${[...within.querySelectorAll("button")].map(element => element.getAttribute("aria-label")).join(", ")}`);
  return found as HTMLButtonElement;
};

describe("turn 296's rows", () => {
  it("Loop turns a sound file round on and off, and is off, with its reason, where it cannot loop", async () => {
    const sent: TimelineClipCommand[][] = [];
    let view = await render(<ClipLoop clip={sound()} track={fx} artifacts={artifacts} disabled={false} onCommands={commands => sent.push(commands)} />);
    await act(async () => button(view, "Loop sound").click());
    assert.deepEqual(sent, [[{ kind: "set-clip-loop", clipId: "cl_room", loop: true }]]);
    await act(async () => root!.unmount()); container!.remove();
    view = await render(<ClipLoop clip={sound({ loop: true })} track={fx} artifacts={artifacts} disabled={false} onCommands={commands => sent.push(commands)} />);
    assert.equal(button(view, "Stop looping").textContent, "On");
    await act(async () => root!.unmount()); container!.remove();
    view = await render(<ClipLoop clip={sound({}, NEVER)} track={fx} artifacts={artifacts} disabled={false} onCommands={() => {}} />);
    assert.equal(button(view, "Loop sound").disabled, true);
    assert.equal(button(view, "Loop sound").getAttribute("title"), "This sound's length is not measured");
    await act(async () => root!.unmount()); container!.remove();
    // A take's sound is cut for its shot: no row at all.
    view = await render(<ClipLoop clip={sound({ source: { kind: "take", takeId: "tk_01J8E0000000000000000000T1", label: "take" } as TimelineClip["source"] })} track={fx} artifacts={artifacts} disabled={false} onCommands={() => {}} />);
    assert.equal(view.textContent, "");
  });

  it("Anchor holds a sound to the picture under it, names the picture it follows, and frees it", async () => {
    assert.equal(pictureUnder(timeline, 30)?.id, "cl_shot");
    assert.equal(pictureUnder(timeline, 400), null);
    const sent: TimelineClipCommand[][] = [];
    let view = await render(<ClipAnchor clip={sound()} track={fx} timeline={timeline} disabled={false} onCommands={commands => sent.push(commands)} />);
    await act(async () => button(view, "Anchor to She gets in").click());
    await act(async () => root!.unmount()); container!.remove();
    view = await render(<ClipAnchor clip={sound({ anchor: { clipId: "cl_shot", atFrame: 30 } })} track={fx} timeline={timeline} disabled={false} onCommands={commands => sent.push(commands)} />);
    assert.match(view.textContent ?? "", /She gets in/);
    await act(async () => button(view, "Free from She gets in").click());
    assert.deepEqual(sent, [[{ kind: "anchor-sound", clipId: "cl_room", to: "cl_shot" }], [{ kind: "anchor-sound", clipId: "cl_room", to: null }]]);
    await act(async () => root!.unmount()); container!.remove();
    view = await render(<ClipAnchor clip={sound({ startFrame: 400 })} track={fx} timeline={timeline} disabled={false} onCommands={() => {}} />);
    assert.equal(button(view, "No picture under this sound").disabled, true);
  });

  it("Master loudness is off until it is turned on at −16, steps a LUFS at a time, and turns off again", async () => {
    const sent: TimelineClipCommand[][] = [];
    const panel = (mix: MixSettings) => <MixPanel mix={mix} disabled={false} onCommands={commands => sent.push(commands)} />;
    let view = await render(panel({ ...DEFAULT_MIX }));
    assert.equal(button(view, "Set a master loudness").textContent, "Off");
    await act(async () => button(view, "Set a master loudness").click());
    await act(async () => root!.unmount()); container!.remove();
    view = await render(panel({ ...DEFAULT_MIX, targetLufs: -16 }));
    assert.match(view.textContent ?? "", /-16 LUFS/);
    await act(async () => button(view, "Master 1 LUFS quieter").click());
    await act(async () => button(view, "No master loudness").click());
    assert.deepEqual(sent, [[{ kind: "set-mix", mix: { targetLufs: -16 } }], [{ kind: "set-mix", mix: { targetLufs: -17 } }], [{ kind: "set-mix", mix: { targetLufs: null } }]]);
    // A figure in tenths steps to the range's end, never past it (codex on PR 3698).
    assert.deepEqual([masterStep(-10.5, 1), masterStep(-29.5, -1), masterStep(-16.3, -1), masterStep(-10, 1)], [-10, -30, -17.3, -10]);
    await act(async () => root!.unmount()); container!.remove();
    view = await render(panel({ ...DEFAULT_MIX, targetLufs: -10.5 }));
    await act(async () => button(view, "Master 1 LUFS louder").click());
    assert.deepEqual(sent.at(-1), [{ kind: "set-mix", mix: { targetLufs: -10 } }]);
  });
});
