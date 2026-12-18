// Run with Node 22.12+. Development only. No billing, persistence or network dependencies.
import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { pathToFileURL } from "node:url";

const token = "local-sunrise-demo";

function chunk(name, data) {
  const bytes = Buffer.concat([Buffer.from(name), data]);
  const length = Buffer.alloc(4), checksum = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  checksum.writeUInt32BE(crc32(bytes));
  return Buffer.concat([length, bytes, checksum]);
}

// Generate one deterministic 256 × 256 PNG. The prompt picks the sky colour.
function sunrise(prompt) {
  const [r, g, b] = createHash("sha256").update(prompt).digest();
  const rows = Buffer.alloc(256 * 769);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const sun = (x - 128) ** 2 + (y - 117) ** 2 < 54 ** 2;
    const hill = 158 + 12 * Math.sin(x / 31);
    const rgb = y > hill ? [34, 42, 68] : sun ? [255, 242, 190] : [100 + r / 3 + y / 4, 55 + g / 4 + y / 2, 75 + b / 3];
    rows.set(rgb, y * 769 + 1 + x * 3);
  }
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", Buffer.from("00000100000001000802000000", "hex")),
    chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

export function mockImageService({ dropFirstReply = false, delayMs = 1500 } = {}) {
  const requests = new Map(), jobs = new Map();
  let posts = 0;
  const server = createServer(async (req, res) => {
    function reply(value, status = 200) {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    }
    if (req.headers.authorization !== "Bearer " + token) return reply({}, 401);
    if (req.method === "GET" && req.url === "/v1/capabilities")
      return reply({ protocol: "image-jobs-v1", image: true, idempotencyLookup: true });
    if (req.method === "POST" && req.url === "/v1/jobs") {
      posts++;
      const key = req.headers["idempotency-key"];
      if (typeof key !== "string" || !/^[0-9a-f]{64}$/.test(key)) return reply({}, 400);
      let raw = "";
      try {
        req.setEncoding("utf8");
        for await (const part of req) {
          raw += part;
          if (raw.length > 8192) return reply({}, 413);
        }
        const { prompt } = JSON.parse(raw);
        if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 800) return reply({}, 400);
        if (requests.has(key)) return reply({ id: requests.get(key) });
        if (jobs.size >= 128) return reply({}, 429);
        const id = randomBytes(16).toString("hex");
        requests.set(key, id);
        jobs.set(id, { ready: Date.now() + delayMs, png: sunrise(prompt) });
        if (dropFirstReply && posts === 1) return res.destroy();
        return reply({ id }, 202);
      } catch { return reply({}, 400); }
    }
    const [, version, resource, value, action] = req.url.split("/");
    if (version !== "v1") return reply({}, 404);
    if (req.method === "GET" && resource === "requests" && requests.has(value))
      return reply({ id: requests.get(value) });
    const job = jobs.get(value);
    if (resource !== "jobs" || !job) return reply({}, 404);
    if (req.method === "DELETE" && Date.now() < job.ready) job.cancelled = true;
    const state = job.cancelled ? "cancelled" : Date.now() >= job.ready ? "succeeded" : "running";
    if (!action) return reply({ state });
    if (action !== "image" || state !== "succeeded") return reply({}, 409);
    res.writeHead(200, { "Content-Type": "image/png" });
    res.end(job.png);
  });
  return { server, token, count: () => ({ posts, jobs: jobs.size }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mock = mockImageService({ dropFirstReply: process.argv.includes("--drop-first-reply") });
  mock.server.listen(49184, "127.0.0.1", () => console.log("Sunrise is listening on http://127.0.0.1:49184"));
}
