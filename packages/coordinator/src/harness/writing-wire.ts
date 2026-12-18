import { connect, type Socket } from "node:net";
import { z } from "zod";
import type { WritingProgress, WritingRuntime } from "@arke-studio/contracts";

const hello = z.object({
  type: z.literal("ready"), protocol: z.literal("arke-writing"), version: z.literal(1),
  roles: z.tuple([z.literal("chapter-review")]), model: z.string(),
  features: z.tuple([z.literal("stream"), z.literal("cancel"), z.literal("scoped-tools")]),
  billing: z.literal("none"),
}).strict();
const count = z.number().int().min(0).max(1_000_000);
const frame = z.discriminatedUnion("type", [
  z.object({ type: z.literal("tool"), name: z.literal("read_chapter"), request: z.string().uuid() }).strict(),
  z.object({ type: z.literal("delta"), text: z.string().min(1).max(2048), request: z.string().uuid() }).strict(),
  z.object({ type: z.literal("done"), input: count, output: count, request: z.string().uuid() }).strict(),
]);

// TCP on numeric loopback only. One pairing, one approved chapter, no reconnect.
async function* frames(socket: Socket) {
  let bytes = 0, lines = 0, rest = Buffer.alloc(0);
  for await (const chunk of socket) {
    bytes += chunk.length;
    if (bytes > 65536) throw new Error("Review too large.");
    rest = Buffer.concat([rest, chunk]);
    let end: number;
    while ((end = rest.indexOf(10)) >= 0) {
      if (++lines > 256 || end > 8192) throw new Error("Too many frames.");
      yield JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rest.subarray(0, end)));
      rest = rest.subarray(end + 1);
    }
    if (rest.length > 8192) throw new Error("Frame too large.");
  }
}

export function pairingCode(value: string) {
  const match = /^arke-writing-v1:([1-9]\d{3,4}):([a-f0-9]{64})$/.exec(value.trim());
  if (!match || Number(match[1]) < 1024 || Number(match[1]) > 65535) return;
  return { port: Number(match[1]), token: match[2]! };
}

export async function pairWriter(runtime: WritingRuntime, code: NonNullable<ReturnType<typeof pairingCode>>) {
  const socket = connect({ host: "127.0.0.1", port: code.port });
  socket.on("error", () => socket.destroy());
  const messages = frames(socket);
  const send = (data: object) => socket.write(JSON.stringify(data) + "\n");
  const timeout = setTimeout(() => socket.destroy(), 5000);
  try {
    send({ type: "hello", protocol: runtime.protocol, version: runtime.version,
      role: runtime.role, model: runtime.model, token: code.token });
    const answer = hello.parse((await messages.next()).value);
    if (answer.model !== runtime.model || socket.destroyed) throw new Error("Mismatched model.");
  } catch {
    socket.destroy();
    throw new Error("Check the pairing code, protocol version, model and supported features.");
  } finally { clearTimeout(timeout); }

  return {
    get open() { return !socket.destroyed && !socket.readableEnded; },
    close(request?: string) {
      if (socket.destroyed) return;
      if (request) send({ type: "cancel", request });
      socket.end();
      setTimeout(() => socket.destroy(), 150).unref();
    },
    async review(request: string, read: () => Promise<string>, valid: () => boolean, progress: WritingProgress) {
      send({ type: "review", request });
      let sent = false;
      try {
        for await (const raw of messages) {
          const item = frame.parse(raw);
          if (!valid() || item.request !== request) break;
          if (item.type === "tool") {
            if (sent) break;
            const text = await read();
            if (!valid()) break;
            send({ type: "result", name: item.name, request, text });
            sent = true;
          } else if (!sent) break;
          else if (item.type === "delta") {
            const text = (progress.text ?? "") + item.text;
            if (Buffer.byteLength(text) > 16384) break;
            progress.text = text;
          } else {
            if (!progress.text?.trim()) break;
            progress.usage = { input: item.input, output: item.output };
            progress.phase = "complete";
            return;
          }
        }
        throw new Error("Incomplete review.");
      } finally { socket.destroy(); }
    },
  };
}
