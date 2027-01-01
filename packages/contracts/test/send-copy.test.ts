import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildFfmpegArgs, type ExportPlan } from "../src/cut.js";
import { buildSpineFfmpegArgs, type SpineExportPlan } from "../src/spine-export.js";
import { BYTES_PER_MB, SEND_COPY, megabytesLabel, sendCopyFrame, sendCopyGainDb, sendCopyLoudnessLabel, sendCopyMeasuredLufs, sendCopyMeter, sendCopyRate,
  sendCopyRetryKbps, type SendCopyPass, type SendCopyRate } from "../src/send-copy.js";

/**
 * A copy that fits a size (issue 3354, SPEC-038 R-76 – R-79). Every cut sent to the owner's phone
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
    // Both passes read the same picture, or the first pass's log describes another film. The first
    // also meters the mix it throws away (issue 3430), and that is all that differs.
    assert.equal(graphOf(first).replace(`,${sendCopyMeter(pass(1).passLog)}`, ""), graphOf(second), "the same film, but for the meter");
    assert.equal(after(first, "-pass"), "1");
    assert.equal(after(first, "-c:a"), "pcm_s16le", "the mix is still taken, and thrown away as cheaply as it can be");
    assert.deepEqual(first.slice(-3), ["-f", "null", "-"]);
    assert.equal(first.includes("-movie_timescale"), false);
    assert.equal(after(second, "-movie_timescale"), "48000");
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
    assert.equal(review.includes("-movie_timescale"), false);
    assert.equal(review.includes("[aout]"), false);
    assert.equal(graphOf(review).includes("[delivered]"), false);
  });

  it("encodes a master as H.264 4:2:0 at its preset's quality, its index at the front, when no copy is asked for", () => {
    const args = buildFfmpegArgs(plan("master", true), "/world", "/world/out.mp4", font);
    assert.deepEqual(args.slice(args.indexOf("-map")), ["-map", "[out]", "-map", "[delivered]", "-c:a", "aac", "-b:a", "192k",
      "-movie_timescale", "48000",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-movflags", "+faststart", "/world/out.mp4"]);
    assert.equal(args.includes("-pass"), false);
    // The compositor's output asks for 4:2:0 itself, so a composited master asks once.
    const composited: ExportPlan = { ...plan("master", false), effectRender: { rendererVersion: "software-rgba-v2", width: 1920, height: 1080, frameRate: 24,
      startFrame: 0, endFrame: 96, pictureLayers: [], effectLayers: [], issues: [] } };
    const master = buildFfmpegArgs(composited, "/world", "/world/out.mp4", font, []);
    assert.equal(master.filter((arg) => arg === "-pix_fmt").length, 1);
    assert.ok(graphOf(master).includes("out_color_matrix=bt709:out_range=tv"));
    assert.ok(!graphOf(args).includes("out_color_matrix"), "the plain path keeps its source tags");
  });

  it("scales the compositor's frame and asks it for 4:2:0 once", () => {
    const composited: ExportPlan = { ...plan("master", false), effectRender: { rendererVersion: "software-rgba-v2", width: 1920, height: 1080, frameRate: 24,
      startFrame: 0, endFrame: 96, pictureLayers: [], effectLayers: [], issues: [] } };
    const args = buildFfmpegArgs(composited, "/world", "/world/out.mp4", font, [], pass(2));
    assert.ok(graphOf(args).includes("scale=1280:720,setsar=1[copy]"));
    assert.ok(graphOf(args).includes("[hd]scale=1280:720,setsar=1[copy]"));
    assert.equal(args.filter((arg) => arg === "-pix_fmt").length, 1);
    assert.ok(!args.includes("-frames:v"), "an output frame cap can stop the last packet of sound");
    assert.match(graphOf(args), /trim=end_frame=96,scale=out_color_matrix=bt709/);
    assert.ok(!graphOf(args).includes("[delivered]"), "a silent film needs no audio clock");
    const withSound = { ...composited, audio: plan("master", true).audio };
    for (const copy of [undefined, pass(1), pass(2)]) {
      const movie = buildFfmpegArgs(withSound, "/world", "/world/out.mp4", font, [], copy);
      assert.ok(!movie.includes("-frames:v"));
      assert.ok(graphOf(movie).endsWith("[aout]asetpts=N/SR/TB[delivered]"));
      assert.equal(movie[movie.lastIndexOf("-map") + 1], "[delivered]");
    }
  });

  it("does the same for a production cut to its song, which always has sound and ends with it", () => {
    const song: SpineExportPlan = { preset: "vertical-master", frameRate: 24, trackPath: "artifacts/song.wav", items: [{ type: "black", durationSec: 4 }], totalSec: 4 };
    const plain = buildSpineFfmpegArgs(song, "/world", "/world/out.mp4", font);
    assert.deepEqual(plain.slice(plain.indexOf("-map")), ["-map", "[out]", "-map", "[aout]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-movflags", "+faststart", "-t", "4", "/world/out.mp4"]);
    const first = buildSpineFfmpegArgs(song, "/world", "/world/out.mp4", font, pass(1));
    const second = buildSpineFfmpegArgs(song, "/world", "/world/out.mp4", font, pass(2));
    assert.ok(graphOf(second).includes("[out]scale=720:1280,setsar=1[copy]"), "upright, the copy is 720 across");
    assert.equal(graphOf(first).replace(sendCopyMeter(pass(1).passLog), "anull"), graphOf(second), "the same film, but for the meter");
    assert.equal(after(second, "-map"), "[copy]");
    assert.equal(after(second, "-t"), "4");
    assert.equal(second.includes("-crf"), false);
    assert.deepEqual(first.slice(-3), ["-f", "null", "-"]);
    assert.deepEqual(second.slice(-3), ["-movflags", "+faststart", "/world/out.mp4"]);
  });
});

/**
 * A copy's loudness (issue 3430). Chapter 2 of the owner's film measured −23.9 LUFS integrated and
 * played on a phone about 5 dB under what the owner had heard before. A copy quieter than −20 is
 * raised to it by one gain ahead of the mix's limiter; one at −20 or louder is left as mixed; the
 * master is never touched.
 */
describe("a copy's loudness", () => {
  const raised = (gainDb: number): SendCopyPass => ({ ...pass(2), gainDb });
  const limiter = "alimiter=limit=0.891251:level=false:latency=true";
  // A raised copy's limiter holds at −2 dB, a decibel under the mix's, so the encode's overshoot between
  // samples stays under −1 dBTP: raised under −1, the owner's chapter 2 measured −0.1 dBTP (issue 3437).
  const held = "alimiter=limit=0.794328:level=false:latency=true";
  const delivered = "[aout];[aout]asetpts=N/SR/TB[delivered]";

  it("is metered in the first pass, after the mix's limiter, into a file beside the pass log", () => {
    const first = graphOf(buildFfmpegArgs(plan("master", true), "/world", "/world/out.mp4", font, undefined, pass(1)));
    assert.ok(first.endsWith(`asetpts=PTS-STARTPTS,${limiter},ebur128=metadata=1:framelog=quiet,ametadata=mode=print:key=lavfi.r128.I:file=/world/.cache/exports/ex_1-pass-loudness.txt${delivered}`), first);
    // A Windows path goes through both of the graph's parsers whole.
    assert.equal(sendCopyMeter("C:\\w\\.cache\\exports\\ex_1-pass"), "ebur128=metadata=1:framelog=quiet,ametadata=mode=print:key=lavfi.r128.I:file=C\\\\:/w/.cache/exports/ex_1-pass-loudness.txt");
    // A film with no sound has nothing to meter.
    assert.equal(graphOf(buildFfmpegArgs(plan("master", false), "/world", "/world/out.mp4", font, undefined, pass(1))).includes("ebur128"), false);
  });

  it("raises a quiet copy in its second pass by one gain after the mix's limiter, and leaves a loud one as mixed", () => {
    const quiet = graphOf(buildFfmpegArgs(plan("master", true), "/world", "/world/out.mp4", font, undefined, raised(3.9)));
    // On the signal the first pass measured, after the mix's limiter; a second limiter then holds only the peaks the raise lifts (codex on PR 3695).
    assert.ok(quiet.endsWith(`asetpts=PTS-STARTPTS,${limiter},volume=3.9dB,${held}${delivered}`), "the raise is the measured sound's, and a lower ceiling holds what it lifts");
    assert.equal(quiet.includes("ebur128"), false, "the second pass meters nothing");
    const loud = graphOf(buildFfmpegArgs(plan("master", true), "/world", "/world/out.mp4", font, undefined, pass(2)));
    assert.ok(loud.endsWith(`asetpts=PTS-STARTPTS,${limiter}${delivered}`), "an unraised copy keeps the mix's own ceiling");
    assert.equal(quiet.replace(`,volume=3.9dB,${held}`, ""), loud, "the raise and its ceiling are all that differ");
  });

  it("uses fast AAC search only when encoding a raised copy with sound (#3828)", () => {
    const args = (copy?: SendCopyPass, audio = true) => buildFfmpegArgs(plan("master", audio), "/world", "/world/out.mp4", font, undefined, copy);
    const quiet = args(raised(3.9));
    assert.deepEqual([after(quiet, "-aac_coder"), after(quiet, "-b:a")], ["fast", "96k"]);
    for (const other of [args(), args(pass(1)), args(pass(2)), args(raised(0)), args(raised(3.9), false)]) {
      assert.equal(other.includes("-aac_coder"), false);
    }
  });

  it("never touches the master", () => {
    const master = graphOf(buildFfmpegArgs(plan("master", true), "/world", "/world/out.mp4", font));
    assert.ok(master.endsWith(`asetpts=PTS-STARTPTS,${limiter}${delivered}`), "nothing between the mix and its limiter");
    assert.equal(master.includes("ebur128"), false);
  });

  it("is raised to −20 LUFS from what the first pass wrote, to a tenth, and never lowered", () => {
    const log = ["frame:0    pts:0       pts_time:0", "lavfi.r128.I=-70.000", "frame:1    pts:4800    pts_time:0.1", "lavfi.r128.I=-24.104",
      "frame:2    pts:9600    pts_time:0.2", "lavfi.r128.I=-23.937", ""].join("\n");
    assert.equal(sendCopyMeasuredLufs(log), -23.9, "the last value written is the whole film's");
    assert.equal(sendCopyGainDb(sendCopyMeasuredLufs(log)), 3.9);
    assert.equal(sendCopyGainDb(-18.2), 0, "a louder copy is left as mixed");
    assert.equal(sendCopyGainDb(SEND_COPY.loudnessLufs), 0);
    assert.equal(sendCopyGainDb(null), 0);
    assert.equal(sendCopyMeasuredLufs("lavfi.r128.I=-70.000\n"), null, "the meter's floor: nothing was there to meter");
    assert.equal(sendCopyMeasuredLufs(""), null);
    assert.equal(sendCopyLoudnessLabel({ measuredLufs: -23.9, gainDb: 3.9 }), "Its sound was brought from −23.9 to −20 LUFS.");
    assert.equal(sendCopyLoudnessLabel({ measuredLufs: -18.2, gainDb: 0 }), "Its sound measured −18.2 LUFS and was left as mixed.");
  });

  it("is metered and raised the same way in a production cut to its song, which has no limiter until it is raised", () => {
    const song: SpineExportPlan = { preset: "vertical-master", frameRate: 24, trackPath: "artifacts/song.wav", items: [{ type: "black", durationSec: 4 }], totalSec: 4 };
    const sound = (copy?: SendCopyPass) => graphOf(buildSpineFfmpegArgs(song, "/world", "/world/out.mp4", font, copy)).split(";").filter((step) => step.endsWith("[aout]"));
    assert.deepEqual(sound(pass(1)), [`[mixed]${sendCopyMeter(pass(1).passLog)}[aout]`]);
    assert.deepEqual(sound(raised(2.5)), [`[mixed]volume=2.5dB,${held}[aout]`], "at a raised copy's ceiling");
    assert.equal(after(buildSpineFfmpegArgs(song, "/world", "/world/out.mp4", font, raised(2.5)), "-aac_coder"), "fast");
    assert.deepEqual(sound(pass(2)), ["[mixed]anull[aout]"]);
    assert.deepEqual(sound(), ["[1:a]anull[aout]"], "the master is the song as it was");
  });
});
