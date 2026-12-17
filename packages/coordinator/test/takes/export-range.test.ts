import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ConversationActionCardSchema, CUT_RANGE_NEEDS_TIMELINE, cutRangeFingerprint, deriveProductionReadiness, episodeTimelineRange, newId, productionExportFingerprint, ProductionCutExportModelActionSchema,
  sendCopyRate, ulid, type ClientMessage, type DomainEvent } from "@arke-studio/contracts";
import { Coordinator } from "../../src/coordinator.js";
import { exportPassProgress, type FfmpegRunner } from "../../src/takes/export.js";
import { WorldStore } from "../../src/world/store.js";
import { assembleStory } from "../productions/assemble.js";
import { makeTempWorld, WORLD_ID } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";
import { receiptBinding } from "../world-chat/production-context-fixtures.js";

/**
 * A stretch of a film's cut, exported alone through export-cut (issue 3427). The saltlight cut runs
 * 1,608 frames at 24 fps (67 s) and its English track holds four cues; the stretch from frame 720
 * to frame 1300 starts inside one cue and ends inside another, and runs 580 frames.
 */

const font = "/fonts/Geist-Regular.ttf";
const option = (args: string[], name: string) => args[args.indexOf(name) + 1]!;
type Progress = Extract<DomainEvent, { type: "export.progress" }>;

/** An encoder that keeps a pass log as x264 does and writes whatever file it is asked for, once `ready` lets it. */
function encoder(calls: string[][], ready: Promise<void> = Promise.resolve()): FfmpegRunner {
  return {
    slateFont: font,
    run: async (args) => {
      calls.push(args);
      await ready;
      if (args.includes("-pass") && option(args, "-pass") === "1") {
        await writeFile(`${option(args, "-passlogfile")}-0.log`, "stats");
        return;
      }
      await writeFile(args.at(-1)!, Buffer.alloc(2048));
    },
  };
}

async function studio(ready?: Promise<void>, ffmpeg?: FfmpegRunner) {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir);
  closeOnCleanup(() => store.close());
  const events: DomainEvent[] = [], calls: string[][] = [];
  const coordinator = new Coordinator({ provider: { listWorlds: async () => [], loadWorld: async () => store.getBundle(), openStore: () => store }, adapter: null, appVersion: "test",
    changeLogPath: join(dir, ".cache/test-events.jsonl"), observeEvent: (event) => { events.push(event); }, ffmpeg: ffmpeg ?? encoder(calls, ready) });
  const progress = (from: number) => events.slice(from).filter((event): event is Progress => event.type === "export.progress");
  // Each command's own word: what it set going, or why it would not.
  const exportOnce = async (command: Omit<Extract<ClientMessage, { kind: "export-cut" }>, "kind" | "worldId" | "productionId">) => {
    const from = events.length;
    await coordinator.dispatch({ kind: "export-cut", worldId: WORLD_ID, productionId: "saltlight", ...command });
    return progress(from);
  };
  const finished = (exportId: string) => progress(0).find((event) => event.exportId === exportId && event.status === "done");
  return { dir, store, coordinator, calls, exportOnce, finished, progress };
}

describe("native output time against the frozen delivery", () => {
  it("closes an ordinary Cut only after its lingering encoder and staging files are gone", async () => {
    let announce!: (signal: AbortSignal) => void;
    const running = new Promise<AbortSignal>(resolve => { announce = resolve; });
    let exit!: () => void;
    const exited = new Promise<void>(resolve => { exit = resolve; });
    const { store, dir, exportOnce, coordinator } = await studio(undefined, {
      slateFont: font, async run(args, _progress, signal) {
        await writeFile(args.at(-1)!, "partial");
        announce(signal);
        // Even a successful late exit must not publish after the world started closing.
        await exited;
      },
    });
    const { revision } = await assembleStory(store, "saltlight");
    const events = await exportOnce({ preset: "review-cut", timelineRevision: revision });
    const signal = await running;
    const close = store.close();
    try {
      assert.ok(signal.aborted);
      assert.ok(await readFile(join(dir, "world.lock")));
      assert.ok((await readdir(join(dir, ".cache/exports"))).includes(`${events[0]!.exportId}.mp4`));
    } finally { exit(); await close; }
    await Promise.all(coordinator["backgroundWork"]);
    assert.deepEqual(await readdir(join(dir, ".cache/exports")), []);
    assert.ok(!(await readdir(join(dir, "exports"))).some(file => file.endsWith(".mp4")));
  });
  it("records the physical frames of a timeline episode in its completed export receipt", async () => {
    const { coordinator, store, dir, exportOnce, finished } = await studio();
    const { revision } = await assembleStory(store, "saltlight");
    await store.commit({ kind: "episode-fixture", source: "test", files: [{ path: "productions/saltlight/episodes/one.json", action: "create", baseHash: null,
      content: JSON.stringify({ id: "ep_one", version: 1, order: 1, title: "One", scenes: ["sc_04"] }) }] });
    const bundle = store.getBundle(), production = bundle.productions.find(p => p.meta.id === "saltlight")!;
    assert.ok(production.timeline?.status === "ready");
    const range = episodeTimelineRange(production, production.timeline.timeline, "ep_one");
    assert.ok(range.ok);
    const [started] = await exportOnce({ preset: "review-cut", timelineRevision: revision, episodeId: "ep_one" });
    assert.equal(started?.status, "running", JSON.stringify(started));
    await Promise.all(coordinator["backgroundWork"]);
    assert.ok(finished(started!.exportId));
    const receipt = JSON.parse(await readFile(join(dir, "exports", ".completed", started!.exportId + ".json"), "utf8"));
    assert.equal(receipt.episodeId, "ep_one");
    assert.equal(receipt.sourceFingerprint, cutRangeFingerprint(productionExportFingerprint(bundle, production), range));
    await coordinator["changeLog"].drain();
  });
  it("counts a ten-minute single pass, ignores late timestamps and reserves its completion", () => {
    const percents: number[] = [], progress = exportPassProgress(600, percent => percents.push(percent));
    for (const seconds of [0, 99, 98, 300, 599.9, 600, 601, NaN]) {
      progress.seconds(seconds);
      progress.percent(Math.min(99, Math.floor(seconds)));
    }
    assert.deepEqual(percents, [0, 16, 50, 99]);
  });

  for (const outcome of ["done", "failed", "cancelled"] as const) it(`reports a twelve-second frame range and persists its ${outcome} outcome correctly`, async () => {
    let started!: () => void;
    const running = new Promise<void>(resolve => { started = resolve; });
    const runner: FfmpegRunner = { slateFont: font, async run(args, legacy, signal, clock) {
      assert.ok(clock);
      for (const time of [6, 2, 6, 12, 30]) { clock(time); legacy(Math.floor(time)); }
      started();
      if (outcome === "failed") throw new Error("encoder failed");
      if (outcome === "cancelled") await new Promise<void>((_, reject) => signal.addEventListener("abort", () => reject(new Error("cancelled")), { once: true }));
      await writeFile(args.at(-1)!, "movie");
    } };
    const { coordinator, store, dir, exportOnce, progress } = await studio(undefined, runner);
    const { revision } = await assembleStory(store, "saltlight");
    const initial = await exportOnce({ preset: "review-cut", timelineRevision: revision, range: { startFrame: 240, endFrame: 528 } });
    const id = initial[0]!.exportId;
    await running;
    if (outcome === "cancelled") await coordinator.dispatch({ kind: "cancel-export", worldId: WORLD_ID, exportId: id });
    await Promise.all(coordinator["backgroundWork"]);
    const events = progress(0).filter(event => event.exportId === id);
    assert.deepEqual(events.filter(event => event.status === "running").map(event => event.percent), [0, 50, 99]);
    assert.equal(events.at(-1)?.status, outcome);
    const receipt = readFile(join(dir, "exports", ".completed", id + ".json"), "utf8");
    if (outcome === "done") { assert.equal(events.at(-1)?.percent, 100); assert.ok(await receipt); }
    else { assert.deepEqual(events.map(event => event.percent), [0, 50, 99, 99]); await assert.rejects(receipt, { code: "ENOENT" }); }
    await coordinator["changeLog"].drain();
  });
});

describe("a stretch of the cut through export-cut (issue 3427)", () => {
  it("is refused in words before anything runs when it is empty, turned round, past the cut, with an episode or with no timeline", async () => {
    const { coordinator, calls, exportOnce, store } = await studio();
    const refusal = async (command: Parameters<typeof exportOnce>[0]) => {
      const [said, ...rest] = await exportOnce(command);
      assert.deepEqual(rest, []);
      assert.equal(said?.status, "failed");
      return said!.error;
    };
    // Before anything is assembled there is no saved timeline to cut a stretch from.
    assert.equal(await refusal({ preset: "master", timelineRevision: null, range: { startFrame: 0, endFrame: 24 } }), CUT_RANGE_NEEDS_TIMELINE);
    const { revision } = await assembleStory(store, "saltlight");
    const asked = { preset: "master" as const, timelineRevision: revision };
    assert.equal(await refusal({ ...asked, range: { startFrame: 720, endFrame: 720 } }), "The stretch is empty: it starts and ends at frame 720");
    assert.equal(await refusal({ ...asked, range: { startFrame: 1300, endFrame: 720 } }), "The stretch ends at frame 720, before it starts at frame 1300");
    assert.equal(await refusal({ ...asked, range: { startFrame: 720, endFrame: 1609 } }), "The stretch runs to frame 1609, past the end of the cut at frame 1608");
    assert.equal(await refusal({ ...asked, episodeId: "ep_01", range: { startFrame: 720, endFrame: 1300 } }), "Ask for an episode or a stretch of the cut, not both");
    assert.equal(calls.length, 0, "nothing ran");
    await coordinator["changeLog"].drain();
  });

  it("delivers the stretch alone, named for its frames, its sidecar counted from its start and its size from its own length", async () => {
    const { dir, coordinator, calls, exportOnce, finished, store } = await studio();
    const { revision } = await assembleStory(store, "saltlight");
    const asked = { preset: "master" as const, timelineRevision: revision, fitsInMb: 1 };
    // A megabyte is too little for 67 seconds of film, and enough for the stretch's 24.
    const [whole] = await exportOnce(asked);
    assert.match(whole?.error ?? "", /^Too long for 1 MB · needs \d+ MB$/);
    assert.equal(calls.length, 0);

    const [started] = await exportOnce({ ...asked, range: { startFrame: 720, endFrame: 1300 }, subtitles: { trackId: "tr_subs-en", mode: "sidecar", sidecar: "srt" } });
    assert.equal(started?.status, "running", JSON.stringify(started));
    await Promise.all(coordinator["backgroundWork"]);
    const done = finished(started!.exportId);
    assert.ok(done, "the stretch was made");
    assert.match(done.output ?? "", /^exports\/saltlight-frames-720-1300-master-1mb-\d{14}\.mp4$/, "the name says it is frames 720 to 1300");
    assert.equal(done.sidecar, done.output!.replace(/\.mp4$/, ".en.srt"));
    // And so does its source fingerprint, so nothing takes it for the whole film's export.
    const production = store.getBundle().productions.find((candidate) => candidate.meta.id === "saltlight")!;
    assert.equal(done.sourceFingerprint, cutRangeFingerprint(productionExportFingerprint(store.getBundle(), production), { startFrame: 720, endFrame: 1300 }));
    assert.equal(deriveProductionReadiness(store.getBundle(), production, [...coordinator["exportReads"].values()]).lastExport?.id, whole!.exportId,
      "the whole film's attempt is still the production's last export, the stretch made after it is not");

    // Two passes at the rate 580 frames earn, not the rate the whole film's 1,608 would.
    const rate = sendCopyRate(580 / 24, 1, false);
    assert.ok(rate.ok);
    assert.deepEqual(calls.map((args) => [option(args, "-pass"), option(args, "-b:v")]), [["1", `${rate.copy.videoKbps}k`], ["2", `${rate.copy.videoKbps}k`]]);
    // The six shots the stretch touches, the first and last cut at its edges, and none of the rest.
    const graph = calls[1]!;
    assert.match(option(graph, "-filter_complex"), /concat=n=6:v=1:a=0/);
    assert.deepEqual(graph.flatMap((arg, index) => arg === "-t" ? [Math.round(Number(graph[index + 1]) * 1000) / 1000] : []), [2.5, 4.5, 5, 4, 6, 2.167]);

    const sidecar = join(dir, done.sidecar!);
    assert.equal(await readFile(sidecar, "utf8"), [
      "1", "00:00:00,000 --> 00:00:02,500", "…tell you the rest after.", "",
      "2", "00:00:12,000 --> 00:00:16,000", "…say again? wind took it.", "",
      "3", "00:00:22,000 --> 00:00:24,167", "the last verse. listen the other way.", "",
    ].join("\n"), "cut at both edges, and counted from the stretch's first frame");
    await coordinator["changeLog"].drain();
  });

  it("claims each stretch as a deliverable of its own: a second press of one is dropped, another chapter runs beside it", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const { coordinator, calls, exportOnce, store } = await studio(gate);
    const { revision } = await assembleStory(store, "saltlight");
    const asked = { preset: "review-cut" as const, timelineRevision: revision };
    const first = await exportOnce({ ...asked, range: { startFrame: 0, endFrame: 720 } });
    const again = await exportOnce({ ...asked, range: { startFrame: 0, endFrame: 720 } });
    const second = await exportOnce({ ...asked, range: { startFrame: 720, endFrame: 1608 } });
    assert.deepEqual([first.map((event) => event.status), again, second.map((event) => event.status)], [["running"], [], ["running"]]);
    release();
    await Promise.all(coordinator["backgroundWork"]);
    assert.equal(calls.length, 2);
    await coordinator["changeLog"].drain();
  });
});

/** Arke's card for one chapter, approved: what the coordinator starts when the person says yes. */
function chapterCard(scope: { kind: "range"; startFrame: number; endFrame: number } | { kind: "production" }) {
  const action = ProductionCutExportModelActionSchema.parse({ kind: "production-cut-export", productionId: "saltlight", scope, preset: "review-cut", checkReceiptIds: [newId("check")] });
  const card = ConversationActionCardSchema.parse({ ...receiptBinding("cv_01J8G0000000000000000000C1", WORLD_ID), actionKind: "world-chat-production-cut-export",
    authorityKind: "export", authority: { kind: "export", id: `ex_${ulid()}` }, cardFamily: "host-action", status: "running", availableDecisions: [] });
  return { action, card };
}

describe("a stretch on Arke's card (issue 3427)", () => {
  it("starts an export of exactly the card's frames, under the card's own id", async () => {
    const { coordinator, calls, finished, store } = await studio();
    await assembleStory(store, "saltlight");
    const { action, card } = chapterCard({ kind: "range", startFrame: 720, endFrame: 1300 });
    const started = await coordinator["startProductionExportForConversationAction"](store, action, card);
    assert.equal(started.status, "running", started.detail);
    // The card's own outcome is recorded on a conversation this test never made; the export is what is asked about.
    await Promise.allSettled(coordinator["backgroundWork"]);
    const done = finished(card.authority.id);
    assert.match(done?.output ?? "", /^exports\/saltlight-frames-720-1300-review-cut-ex_[0-9A-Z]{26}\.mp4$/, "the card's id names the attempt, and its frames the file");
    assert.match(option(calls[0]!, "-filter_complex"), /concat=n=6:v=1:a=0/, "the six shots the stretch touches, and none of the rest");
    await coordinator["changeLog"].drain();
  });

  it("keeps two chapters' cards apart, and one chapter's twice as one delivery", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const { coordinator, calls, store } = await studio(gate);
    await assembleStory(store, "saltlight");
    const start = (scope: Parameters<typeof chapterCard>[0]) => { const { action, card } = chapterCard(scope); return coordinator["startProductionExportForConversationAction"](store, action, card); };
    const one = await start({ kind: "range", startFrame: 0, endFrame: 720 });
    const oneAgain = await start({ kind: "range", startFrame: 0, endFrame: 720 });
    const two = await start({ kind: "range", startFrame: 720, endFrame: 1608 });
    const film = await start({ kind: "production" });
    assert.deepEqual([one.status, oneAgain.status, two.status, film.status], ["running", "failed", "running", "running"], "chapter one, chapter two and the film each claim their own");
    assert.equal(oneAgain.detail, "Another export already owns this delivery scope.");
    release();
    // The cards' own outcomes are recorded on a conversation this test never made; the exports are what is asked about.
    await Promise.allSettled(coordinator["backgroundWork"]);
    assert.equal(calls.length, 3);
    await coordinator["changeLog"].drain();
  });
});
