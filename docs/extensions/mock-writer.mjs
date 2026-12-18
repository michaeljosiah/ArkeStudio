// Run separately with Node. Studio never launches this file or passes it a world path.
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { once } from "node:events";
import { pathToFileURL } from "node:url";

export async function mockWriter() {
  const token = randomBytes(32).toString("hex");
  const sockets = new Set();
  let used = false;
  const server = createServer(socket => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    socket.setTimeout(310_000, () => socket.destroy());
    let state = "hello", request, pending = "";
    const send = message => socket.write(JSON.stringify(message) + "\n");
    socket.setEncoding("utf8");
    socket.on("data", chunk => {
      pending += chunk;
      if (pending.length > 210000) return socket.destroy();
      while (pending.includes("\n")) {
        const newline = pending.indexOf("\n");
        let frame;
        try { frame = JSON.parse(pending.slice(0, newline)); } catch { return socket.destroy(); }
        pending = pending.slice(newline + 1);
        if (state === "hello" && !used && frame?.type === "hello" && frame.token === token &&
            frame.protocol === "arke-writing" && frame.version === 1 && frame.model === "rule-based" &&
            frame.role === "chapter-review") {
          used = true;
          server.close();
          state = "review";
          send({ type: "ready", protocol: "arke-writing", version: 1, roles: ["chapter-review"], model: "rule-based",
            features: ["stream", "cancel", "scoped-tools"], billing: "none" });
        } else if (state === "review" && frame?.type === "review" && typeof frame.request === "string") {
          request = frame.request;
          state = "result";
          send({ type: "tool", request, name: "read_chapter" });
        } else if (state === "result" && frame?.type === "result" && frame.request === request &&
            frame.name === "read_chapter" && typeof frame.text === "string") {
          state = "done";
          const paragraphs = frame.text.trim().split(/\n\s*\n/);
          const long = paragraphs.filter(text => text.split(/\s+/).length > 120).length;
          send({ type: "delta", request, text: "Paragraphs reviewed · " + paragraphs.length });
          setTimeout(() => {
            if (socket.destroyed) return;
            send({ type: "delta", request, text: "\nOver 120 words · " + long });
            send({ type: "done", request, input: 0, output: 0 });
            socket.end();
          }, 500);
        } else return socket.destroy(); // Includes cancellation.
      }
    });
  });
  server.maxConnections = 4;
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    code: "arke-writing-v1:" + server.address().port + ":" + token,
    close() {
      for (const socket of sockets) socket.destroy();
      if (server.listening) server.close();
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const runtime = await mockWriter();
  console.log("Copy this one-use code into your clipboard and choose Pair in Studio.");
  console.log(runtime.code);
  setTimeout(() => runtime.close(), 600_000).unref();
}
