import assert from "node:assert/strict";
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
