import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { it } from "node:test";
import { aceMusicSpec, verifyAceMusic } from "../src/ace-music.js";

it("runs the staged offline model from the trusted installation with a narrow environment", () => {
  const root = resolve("ACE Music"), appRoot = resolve("studio");
  const saved = process.env["ARKE_TEST_SECRET"];
  process.env["ARKE_TEST_SECRET"] = "test-only";
  try {
    const spec = aceMusicSpec(appRoot, root, 23766);
    assert.equal(spec.inheritEnv, false);
    assert.equal(spec.env?.["ARKE_TEST_SECRET"], undefined);
    assert.equal(spec.env?.["HF_HUB_OFFLINE"], "1");
    assert.equal(spec.env?.["ACEMUSIC_HOST"], "http://127.0.0.1:{port}");
    assert.equal(spec.command, join(root, "cli", "acemusic.exe"));
    assert.equal(spec.logFile, join(appRoot, "logs", "engines", "ace-music.log"));
    assert.equal(spec.port, 23766);
    assert.deepEqual(spec.args, ["serve", "--models", join(root, "models"), "--out", join(root, "songs"),
      "--staged", "--precision", "int8", "--port", "{port}"]);
  } finally {
    if (saved === undefined) delete process.env["ARKE_TEST_SECRET"];
    else process.env["ARKE_TEST_SECRET"] = saved;
  }
});

it("waits through model loading and rejects a failed model before accepting work", async () => {
  const spec = aceMusicSpec(resolve("studio"), resolve("ACE Music"), 23765);
  assert.equal(spec.healthPath, "/api/info");
  const check = spec.validateHealth;
  assert.ok(check);
  for (const readiness of ["loading", "warming"]) assert.equal(await check(Response.json({ readiness })), false);
  assert.equal(await check(Response.json({ readiness: "ready" })), true);
  assert.deepEqual(await check(Response.json({ readiness: "failed" })),
    { ok: false, reason: "ACE Music could not load the local model." });
});

it("rejects relative, remote and template-bearing installation paths before opening files", async () => {
  for (const root of ["relative", "//server/share", resolve("ACE-{port}")]) {
    await assert.rejects(verifyAceMusic(root), /local Windows x64 installation/);
  }
});
