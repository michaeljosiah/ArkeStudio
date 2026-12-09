import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { runWithWindowsFfmpegArgs, windowsCommandLength } from "../../src/media/windows-ffmpeg-args.js";

test("Windows counts separators, quotes, terminating NUL and UTF-16 code units", () => {
  assert.equal(windowsCommandLength("ff", ["", "a b", "snow雪", "🎬", 'a\\"b', "a b\\"]),
    ["ff", '""', '"a b"', "snow雪", "🎬", String.raw`"a\\\"b"`, String.raw`"a b\\"`].join(" ").length + 1);
});

test("the exact Windows limit dispatches and an unsupported argument over it is refused before launch", async () => {
  const signal = new AbortController().signal;
  const args = ["x".repeat(32_764)];
  let launches = 0;
  const dispatch = async (received: string[], cwd?: string) => {
    launches++;
    assert.equal(received, args);
    assert.equal(cwd, undefined);
  };
  await runWithWindowsFfmpegArgs("f", args, signal, dispatch, "win32");
  await assert.rejects(runWithWindowsFfmpegArgs("ff", args, signal, dispatch, "win32"), /shorter frame range/);
  await runWithWindowsFfmpegArgs("ff", args, signal, dispatch, "linux");
  assert.equal(launches, 2);
});

test("compacted inputs use the graph's ordinary working directory for Windows encoder shims", async () => {
  const dir = await mkdtemp(join(tmpdir(), "arke-cut-input-"));
  try {
    const source = join(dir, "a sufficiently long original take name for an oversized cut.y4m");
    await writeFile(source, "picture");
    const inputs = Array.from({ length: 600 }, () => ["-i", source]).flat();
    const args = [...inputs, "-/filter_complex", join(dir, "export.ffgraph"), join(dir, "out.mp4")];
    let launched = false;
    await runWithWindowsFfmpegArgs("ffmpeg", args, new AbortController().signal, async (argv, cwd) => {
      assert.ok(cwd);
      assert.equal(dirname(cwd), dir);
      const input = argv[argv.indexOf("-i") + 1]!;
      assert.equal(await readFile(join(cwd, input), "utf8"), "picture");
      launched = true;
    }, "win32");
    assert.ok(launched);
    assert.deepEqual(await readdir(dir), ["a sufficiently long original take name for an oversized cut.y4m"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
