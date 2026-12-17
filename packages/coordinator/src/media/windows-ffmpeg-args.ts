import { link, mkdtemp, rmdir, unlink } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, resolve } from "node:path";
import { toExtendedLength } from "../world/paths.js";

const WINDOWS_LIMIT = 32_767;

/** Size of libuv's quoted UTF-16 argv, including the executable, spaces and terminating NUL. */
export function windowsCommandLength(executable: string, args: readonly string[]): number {
  const quotedLength = (arg: string) => {
    if (arg.length > 0 && !/[ \t"]/.test(arg)) return arg.length;
    let length = arg.length + 2, slashes = 0;
    for (const char of arg) {
      if (char === "\\") { slashes++; continue; }
      if (char === '"') length += slashes + 1;
      slashes = 0;
    }
    return length + slashes; // Backslashes before the closing quote must also double.
  };
  return args.reduce((total, arg) => total + 1 + quotedLength(arg), 1 + quotedLength(executable));
}

type Dispatch = (args: string[], cwd?: string) => Promise<void>;

/** Keep stream indices and all timeline filters intact. Only the names used to open local
 * files change. The hard links live on the world volume and take no second copy of a take. */
export async function runWithWindowsFfmpegArgs(executable: string, args: string[], signal: AbortSignal, dispatch: Dispatch, platform = process.platform): Promise<void> {
  if (platform !== "win32" || windowsCommandLength(executable, args) <= WINDOWS_LIMIT) return dispatch(args);
  const graphIndex = args.findIndex(value => value === "-/filter_complex" || value === "-filter_complex_script");
  const graph = graphIndex < 0 ? undefined : args[graphIndex + 1];
  const tooLong = () => new Error("This export exceeds the Windows encoder argument limit. Export a shorter frame range or reduce the number of simultaneous inputs.");
  if (!graph || !isAbsolute(graph)) throw tooLong();
  const names = new Map<string, string>();
  const compact: string[] = ["-filter_complex_threads", "1"];
  let inputFormat = "";
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    const path = args[i + 1];
    if (arg === "-f") inputFormat = path ?? "";
    if (arg === "-passlogfile" && path) { compact.push(arg, resolve(path)); i++; continue; }
    if (arg !== "-i" || !path) {
      compact.push(i === args.length - 1 && arg !== "-" ? resolve(arg) : arg);
      continue;
    }
    const generated = inputFormat === "lavfi" || path === "-";
    inputFormat = "";
    if (generated) { compact.push(arg, path); i++; continue; }
    if (!isAbsolute(path) && /^[a-z][a-z\d+.-]*:/i.test(path)) throw tooLong();
    const source = resolve(path);
    const name = names.get(source) ?? (names.size.toString(36) + extname(source));
    names.set(source, name);
    // Hundreds of concurrently open decoders must not each reserve a machine's worth of threads.
    compact.push("-threads", "1", "-i", name);
    i++;
  }
  if (names.size === 0 || windowsCommandLength(executable, compact) > WINDOWS_LIMIT) throw tooLong();
  signal.throwIfAborted();
  const root = await mkdtemp(toExtendedLength(join(dirname(graph), basename(graph) + "-inputs-")));
  const created: string[] = [];
  try {
    for (const [source, name] of names) {
      signal.throwIfAborted();
      const target = join(root, name);
      try { await link(toExtendedLength(source), target); }
      catch (cause) { throw new Error("The encoder could not stage " + basename(source) + ". Check that the file exists on the same volume as the world with hard-link support, or export a shorter frame range.", { cause }); }
      created.push(target);
    }
    signal.throwIfAborted();
    // Node's filesystem accepts the extended prefix, but legacy .NET encoder shims
    // reject it in their working directory. Keep the original graph directory spelling.
    await dispatch(compact, join(dirname(graph), basename(root)));
  } finally {
    await Promise.all(created.map(path => unlink(path)));
    await rmdir(root);
  }
}
