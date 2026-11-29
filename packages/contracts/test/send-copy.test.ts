import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildFfmpegArgs, type ExportPlan } from "../src/cut.js";
import { buildSpineFfmpegArgs, type SpineExportPlan } from "../src/spine-export.js";
import { BYTES_PER_MB, SEND_COPY, megabytesLabel, sendCopyFrame, sendCopyRate, sendCopyRetryKbps, type SendCopyPass, type SendCopyRate } from "../src/send-copy.js";

/**
 * A copy that fits a size (issue 3354, SPEC-038 R-67 – R-70). Every cut sent to the owner's phone
 * was encoded again by hand to come in under 30 MB: 720p, two passes at a rate worked out from the
 * film's length, its sound at 96 kbit/s. A 7:30 film came out at 28.8 MB with its picture at 430
 * kbit/s. What is pinned here is that arithmetic, the refusal of a film too long to fit, and the
 * arguments of the two passes.
 */

const font = "/fonts/Geist-Regular.ttf";
const rate = (durationSec: number, megabytes: number, hasAudio: boolean): SendCopyRate => {
  const plan = sendCopyRate(durationSec, megabytes, hasAudio);
  assert.ok(plan.ok, plan.ok ? "" : plan.reason);
  return plan.copy;
};

describe("the rate a copy is given", () => {
  it("is the size over the film's seconds, aimed short of it, less the container and the sound", () => {
    // 30 × 1,048,576 × 8 × 0.95 / 450 s = 531.3 kbit/s for every stream; less 6 for the MP4's tables
    // and 96 for the sound. The hand-made copy of the same film had its picture at 430.
    assert.deepEqual(rate(450, 30, true), { megabytes: 30, limitBytes: 30 * BYTES_PER_MB, videoKbps: 429, audioKbps: 96, durationSec: 450 });
    // A film with no sound gives its picture the whole of the size.
    assert.deepEqual(rate(450, 30, false), { megabytes: 30, limitBytes: 31_457_280, videoKbps: 525, audioKbps: null, durationSec: 450 });
  });

  it("holds a short film at the ceiling rather than spending the size on a rate a phone cannot show", () => {
    assert.equal(rate(10, 30, true).videoKbps, SEND_COPY.ceilingKbps);
    assert.equal(rate(10, 30, true).limitBytes, 31_457_280, "it still fits the size it was asked for");
  });

  it("refuses a film too long to fit at the floor, naming the least whole size that would", () => {
    // Twenty minutes in 30 MB leaves the picture 97 kbit/s.
    assert.deepEqual(sendCopyRate(1200, 30, true), { ok: false, reason: "Too long for 30 MB · needs 38 MB" });
    assert.equal(rate(1200, 38, true).videoKbps, 150, "the size it names is enough");
    assert.equal(sendCopyRate(1200, 37, true).ok, false, "and one less is not");
    // The named size is right whatever the length: the division need not land on a whole number.
    for (const seconds of [61, 333, 450, 919, 1799, 3600, 7207]) {
      for (const sound of [true, false]) {
        const refused = sendCopyRate(seconds, 1, sound);
        if (refused.ok) continue;
        const needed = Number(/needs (\d+) MB/.exec(refused.reason)![1]);
        assert.equal(sendCopyRate(seconds, needed, sound).ok, true, `${seconds}s fits in ${needed} MB`);
        if (needed > 1) assert.equal(sendCopyRate(seconds, needed - 1, sound).ok, false, `${seconds}s does not fit in ${needed - 1} MB`);
      }
    }
    assert.deepEqual(sendCopyRate(0, 30, true), { ok: false, reason: "Nothing to fit" });
  });

  it("lowers the rate for one more second pass by the share the picture overspent, aimed short again, never under the floor", () => {
    const copy = rate(8, 1, true);
    assert.equal(copy.videoKbps, 894);
    // 1,080,000 bytes in eight seconds is 978 kbit/s of picture for 894 asked: 894 × 894 / 978 × 0.95.
    assert.equal(sendCopyRetryKbps(copy, 1_080_000), 776);
    // Three seconds of pure noise came out nine times over its rate on FFmpeg 8.1.2; the retry is a ninth of it, aimed short.
    assert.equal(sendCopyRetryKbps(rate(3, 1, true), 8_720_067), 267);
    assert.equal(sendCopyRetryKbps({ ...copy, videoKbps: SEND_COPY.floorKbps }, 1_080_000), null);
    assert.equal(megabytesLabel(29_987_123), "28.6 MB");
  });
});

describe("the copy's frame", () => {
  it("brings the short side to 720, keeps a smaller film as it is, and keeps both sides even", () => {
    assert.deepEqual(sendCopyFrame(1920, 1080), { width: 1280, height: 720 });
    assert.deepEqual(sendCopyFrame(1080, 1920), { width: 720, height: 1280 });
    assert.deepEqual(sendCopyFrame(1280, 720), { width: 1280, height: 720 });
    assert.deepEqual(sendCopyFrame(640, 360), { width: 640, height: 360 });
    assert.deepEqual(sendCopyFrame(1440, 1080), { width: 960, height: 720 });
    assert.deepEqual(sendCopyFrame(2048, 858), { width: 1718, height: 720 });
  });
});

const plan = (preset: ExportPlan["preset"], audio: boolean): ExportPlan => ({
  preset,
  frameRate: 24,
  items: [{ type: "slate", label: "SHOT 1 · 4.0s", durationSec: 4 }],
  overlays: [],
  audio: audio ? [{ path: "artifacts/bells.wav", startSec: 0, endSec: 4, gainDb: 0 }] : [],
  totalSec: 4,
});
const pass = (n: 1 | 2): SendCopyPass => ({ pass: n, videoKbps: 429, passLog: "/world/.cache/exports/ex_1-pass" });
const graphOf = (args: string[]) => args[args.indexOf("-filter_complex") + 1]!;
const after = (args: string[], option: string) => args[args.indexOf(option) + 1];

describe("the two passes' arguments", () => {
  it("measures the film in the first pass and writes nothing; makes the copy in the second", () => {
    const first = buildFfmpegArgs(plan("master", true), "/world", "/world/out.mp4", font, undefined, pass(1));
    const second = buildFfmpegArgs(plan("master", true), "/world", "/world/out.mp4", font, undefined, pass(2));
    for (const args of [first, second]) {
      assert.ok(graphOf(args).endsWith("[out]scale=1280:720,setsar=1[copy]") || graphOf(args).includes(";[out]scale=1280:720,setsar=1[copy];"), "the picture ends at 720p");
      assert.equal(after(args, "-map"), "[copy]");
      assert.equal(after(args, "-c:v"), "libx264");
      assert.equal(after(args, "-b:v"), "429k");
      assert.equal(after(args, "-passlogfile"), "/world/.cache/exports/ex_1-pass");
      assert.equal(after(args, "-pix_fmt"), "yuv420p");
      assert.equal(args.includes("-crf"), false, "a rate, not the preset's quality");
    }
    assert.equal(graphOf(first), graphOf(second), "both passes read the same picture, or the first pass's log describes another film");
    assert.equal(after(first, "-pass"), "1");
    assert.equal(after(first, "-c:a"), "pcm_s16le", "the mix is still taken, and thrown away as cheaply as it can be");
    assert.deepEqual(first.slice(-3), ["-f", "null", "-"]);
    assert.equal(first.includes("/world/out.mp4"), false);
    assert.equal(after(second, "-pass"), "2");
    assert.deepEqual([after(second, "-c:a"), after(second, "-b:a")], ["aac", "96k"]);
    assert.deepEqual(second.slice(-3), ["-movflags", "+faststart", "/world/out.mp4"]);
  });

  it("leaves a film no bigger than the copy at its own frame, and a silent film without sound options", () => {
    const review = buildFfmpegArgs(plan("review-cut", false), "/world", "/world/out.mp4", font, undefined, pass(2));
    assert.equal(graphOf(review).includes("scale=1280:720,setsar=1[copy]"), false);
    assert.equal(after(review, "-map"), "[out]");
    assert.equal(review.includes("-c:a"), false);
    assert.equal(review.includes("[aout]"), false);
  });

  it("builds the arguments it always did when no copy is asked for", () => {
    const args = buildFfmpegArgs(plan("master", true), "/world", "/world/out.mp4", font);
    assert.deepEqual(args.slice(args.indexOf("-map")), ["-map", "[out]", "-map", "[aout]", "-c:a", "aac", "-b:a", "192k", "-crf", "18", "/world/out.mp4"]);
    assert.equal(args.includes("-pass"), false);
  });

  it("scales the compositor's frame and asks it for 4:2:0 once", () => {
    const composited: ExportPlan = { ...plan("master", false), effectRender: { rendererVersion: "software-rgba-v2", width: 1920, height: 1080, frameRate: 24,
      startFrame: 0, endFrame: 96, pictureLayers: [], effectLayers: [], issues: [] } };
    const args = buildFfmpegArgs(composited, "/world", "/world/out.mp4", font, [], pass(2));
    assert.ok(graphOf(args).includes("scale=1280:720,setsar=1[copy]"));
    assert.equal(args.filter((arg) => arg === "-pix_fmt").length, 1);
    assert.equal(after(args, "-frames:v"), "96");
  });

  it("does the same for a production cut to its song, which always has sound and ends with it", () => {
    const song: SpineExportPlan = { preset: "vertical-master", frameRate: 24, trackPath: "artifacts/song.wav", items: [{ type: "black", durationSec: 4 }], totalSec: 4 };
    const plain = buildSpineFfmpegArgs(song, "/world", "/world/out.mp4", font);
    assert.deepEqual(plain.slice(plain.indexOf("-map")), ["-map", "[out]", "-map", "[aout]", "-crf", "18", "-t", "4", "/world/out.mp4"]);
    const first = buildSpineFfmpegArgs(song, "/world", "/world/out.mp4", font, pass(1));
    const second = buildSpineFfmpegArgs(song, "/world", "/world/out.mp4", font, pass(2));
    assert.ok(graphOf(second).includes("[out]scale=720:1280,setsar=1[copy]"), "upright, the copy is 720 across");
    assert.equal(graphOf(first), graphOf(second));
    assert.equal(after(second, "-map"), "[copy]");
    assert.equal(after(second, "-t"), "4");
    assert.equal(second.includes("-crf"), false);
    assert.deepEqual(first.slice(-3), ["-f", "null", "-"]);
    assert.deepEqual(second.slice(-3), ["-movflags", "+faststart", "/world/out.mp4"]);
  });
});
