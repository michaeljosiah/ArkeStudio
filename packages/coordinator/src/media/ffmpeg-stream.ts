import { spawn as nodeSpawn } from "node:child_process";
import type { FfmpegRunner } from "../takes/export.js";

/**
 * FFmpeg with raw bytes through it (Fix a spot on a take, design turn 297c): the runner's
 * `stream`, shared by the coordinator's own host and the desktop's export runner, so the app as
 * installed has it too. What FFmpeg writes is read as fast as the caller takes it, and `input`,
 * where given, is written as fast as FFmpeg reads.
 *
 * Short arguments only: a frame pipe's are a handful, so no graph file and no Windows
 * argument-length workaround. Standard input is the frames where there are any, so -nostdin is
 * only for a run that reads none.
 */
export function ffmpegStream(ffmpeg: string, spawn: typeof nodeSpawn = nodeSpawn): NonNullable<FfmpegRunner["stream"]> {
  return (args, signal, input) => {
    const child = spawn(ffmpeg, ["-hide_banner", ...(input === undefined ? ["-nostdin"] : []), ...args],
      { shell: false, windowsHide: true, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
    let stderr = "", failure: Error | null = null;
    const abort = () => { failure = new Error("cancelled"); child.kill("SIGKILL"); };
    const timer = setTimeout(() => { failure = new Error("FFmpeg exceeded its time limit"); child.kill("SIGKILL"); }, 30 * 60_000);
    signal.addEventListener("abort", abort, { once: true });
    child.stderr!.on("data", (bytes: Buffer) => { stderr = (stderr + bytes.toString()).slice(-16_384); });
    const done = new Promise<void>((resolve, reject) => {
      child.once("error", (error) => { failure ??= error; });
      child.once("close", (code) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        if (code === 0 && !failure) resolve(); else reject(failure ?? new Error(stderr.trim() || `ffmpeg exited ${code}`));
      });
    });
    // `done` is awaited by the caller after reading; a failure before then is not unhandled.
    done.catch(() => {});
    if (input !== undefined) {
      const sink = child.stdin!;
      // A write after FFmpeg stops reading (it failed, or was cancelled) is that failure, said by `done`.
      sink.on("error", () => {});
      void (async () => {
        try {
          for await (const chunk of input) {
            if (signal.aborted || failure) break;
            if (!sink.write(chunk)) await new Promise<void>((resolve) => { sink.once("drain", resolve); sink.once("close", resolve); });
          }
        } catch (error) {
          failure ??= error instanceof Error ? error : new Error(String(error));
          child.kill("SIGKILL");
        } finally {
          sink.end();
        }
      })();
    }
    if (signal.aborted) abort();
    return { output: child.stdout! as AsyncIterable<Uint8Array>, done };
  };
}
