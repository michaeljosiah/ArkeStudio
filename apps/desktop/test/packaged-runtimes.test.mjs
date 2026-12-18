import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertNothingForbidden, assertAudioListenerWorker, assertMingWorker, assertStoryPdfAssets, assertPngWorker, assertArkeCommand } from "../scripts/verify-packaged-runtimes.mjs";
import { verifySpeechRuntime } from "../scripts/verify-speech-runtime.mjs";

/**
 * The "must never ship" half of the afterPack guard.
 *
 * Driven directly rather than through a package run: the staged-runtime assertions in front of it
 * want real PE headers and checksum manifests, and a twenty-minute pack is far too expensive to be
 * the only thing that ever fires these. What they catch produces a build that looks completely
 * normal, so a guard that has never itself been tried is not much of a guard.
 */

function resources() {
  const dir = mkdtempSync(join(tmpdir(), "arke-pack-"));
  mkdirSync(join(dir, "resources"), { recursive: true });
  return join(dir, "resources");
}

it("requires the exact PNG worker outside the asar archive", () => {
  const dir = resources(), source = join(dir, "source.mjs"), installed = join(dir, "app.asar.unpacked", "dist", "png-worker.mjs");
  try {
    writeFileSync(source, "reviewed worker");
    assert.throws(() => assertPngWorker(dir, source), /missing or changed/);
    mkdirSync(join(dir, "app.asar.unpacked", "dist"), { recursive: true });
    writeFileSync(installed, "stale worker");
    assert.throws(() => assertPngWorker(dir, source), /missing or changed/);
    writeFileSync(installed, readFileSync(source));
    assert.doesNotThrow(() => assertPngWorker(dir, source));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("requires the arke command loose, with a launcher that names this build's executable", () => {
  const dir = resources(), source = join(dir, "built"), bin = join(dir, "bin");
  const launcher = (exe) => `@echo off\r\nsetlocal\r\nset ELECTRON_RUN_AS_NODE=1\r\n"%~dp0..\\..\\${exe}" "%~dp0arke.cjs" %*\r\n`;
  try {
    mkdirSync(source);
    writeFileSync(join(source, "arke.cjs"), "the command");
      writeFileSync(join(source, "report-worker.cjs"), "trusted entry");
    assert.throws(() => assertArkeCommand(dir, source), /missing or changed/);
    mkdirSync(bin);
    writeFileSync(join(bin, "arke.cjs"), "another build's command");
    assert.throws(() => assertArkeCommand(dir, source), /missing or changed/);
    writeFileSync(join(bin, "arke.cjs"), "the command");
      writeFileSync(join(bin, "report-worker.cjs"), "trusted entry");
    assert.throws(() => assertArkeCommand(dir, source), /one launcher, found 0/);
    // Built for the dev channel, packed as production: the launcher would start an executable that is not there.
    writeFileSync(join(bin, "arke-dev.cmd"), launcher("Arke Studio Dev.exe"));
    writeFileSync(join(dir, "..", "Arke Studio.exe"), "");
    assert.throws(() => assertArkeCommand(dir, source), /does not hold: Arke Studio Dev\.exe/);
    writeFileSync(join(bin, "arke.cmd"), launcher("Arke Studio.exe"));
    assert.throws(() => assertArkeCommand(dir, source), /one launcher, found 2/);
    rmSync(join(bin, "arke-dev.cmd"));
    assert.throws(() => assertArkeCommand(dir, source), /lacks arke-path\.ps1/);
    writeFileSync(join(bin, "arke-path.ps1"), "the PATH script");
    assert.doesNotThrow(() => assertArkeCommand(dir, source));
    writeFileSync(join(bin, "report-worker.cjs"), "stale worker");
    assert.throws(() => assertArkeCommand(dir, source), /report worker/);
  } finally { rmSync(join(dir, ".."), { recursive: true, force: true }); }
});

it("refuses an absent or unqualified speech runtime before packaging", () => {
  const dir = resources();
  try {
    assert.throws(() => verifySpeechRuntime(dir, "arm64"), /only for Windows x64/);
    assert.throws(() => verifySpeechRuntime(dir, "x64"), /ENOENT/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("requires the exact audio worker as a loose resource Python can read", () => {
  const dir = resources();
  try {
    assert.throws(() => assertAudioListenerWorker(dir), /audio listener worker is missing/);
    mkdirSync(join(dir, "audio-listener"));
    const path = join(dir, "audio-listener", "local-audio-listener.py");
    writeFileSync(path, "stale or invalid script");
    assert.throws(() => assertAudioListenerWorker(dir), /differs from source/);
    writeFileSync(path, readFileSync(new URL("../../../packages/coordinator/src/media/local-audio-listener.py", import.meta.url)));
    assert.doesNotThrow(() => assertAudioListenerWorker(dir));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("requires the exact Ming worker and upstream notice as loose resources", () => {
  const dir = resources();
  try {
    assert.throws(() => assertMingWorker(dir), /Ming asset is missing/);
    mkdirSync(join(dir, "ming"));
    for (const [source, name] of [
      ["../../../packages/coordinator/src/local-ai/ming-worker.py", "ming-worker.py"],
      ["../../../licenses/ming-audition-MIT.txt", "ming-MIT.txt"],
    ]) writeFileSync(join(dir, "ming", name), readFileSync(new URL(source, import.meta.url)));
    assert.doesNotThrow(() => assertMingWorker(dir));
    writeFileSync(join(dir, "ming", "ming-worker.py"), "stale worker");
    assert.throws(() => assertMingWorker(dir), /differs from source/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("requires the PDF worker, every font and licenses as exact unpacked build assets", () => {
  const dir = resources(), source = join(dir, "expected"), installed = join(dir, "app.asar.unpacked", "dist");
  try {
    mkdirSync(join(source, "fonts"), { recursive: true });
    mkdirSync(join(source, "story-pdf-licenses"));
    writeFileSync(join(source, "story-pdf-worker.mjs"), "worker");
    writeFileSync(join(source, "fonts", "regular.ttf"), "font");
    writeFileSync(join(source, "story-pdf-licenses", "LICENSE"), "license");
    assert.throws(() => assertStoryPdfAssets(dir, source), /story PDF asset is missing/);
    cpSync(source, installed, { recursive: true });
    assert.doesNotThrow(() => assertStoryPdfAssets(dir, source));
    writeFileSync(join(installed, "fonts", "regular.ttf"), "changed font");
    assert.throws(() => assertStoryPdfAssets(dir, source), /regular\.ttf/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

describe("what must never enter the installer", () => {
  it("refuses a build carrying the Claude Code runtime, and names the exclusion that slipped", () => {
    // The Agent SDK pulls a ~312MB per-platform claude.exe as an optionalDependency, under
    // "© Anthropic PBC. All rights reserved". Claude Code is bring-your-own — we drive the copy
    // the user installed — so shipping this one redistributes something that is not ours.
    const dir = resources();
    const nested = join(dir, "app.asar.unpacked", "node_modules", "@anthropic-ai", "claude-agent-sdk-win32-x64");
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(nested, "claude.exe"), "stand-in for 312MB");
    assert.throws(() => assertNothingForbidden(dir), /Claude Code runtime entered the installer/);
    assert.throws(() => assertNothingForbidden(dir), /electron-builder\.yml/, "and says where to fix it");
    rmSync(dir, { recursive: true, force: true });
  });

  it("still refuses a model weight, in its own words rather than the runtime's", () => {
    const dir = resources();
    writeFileSync(join(dir, "ggml-base.en.bin"), "weights");
    assert.throws(() => assertNothingForbidden(dir), /model weight ggml-base\.en\.bin/);
    rmSync(dir, { recursive: true, force: true });
  });

  it("catches the runtime packed INSIDE app.asar, where the name walk cannot see it", () => {
    // claude.exe is not a .node, so asarUnpack leaves it in the archive and readdirSync sees one
    // opaque file. The ceiling is derived from the thing excluded: past 300MB the archive is
    // carrying something the size of a Claude Code.
    const dir = resources();
    writeFileSync(join(dir, "app.asar"), Buffer.alloc(301 * 1024 * 1024));
    assert.throws(() => assertNothingForbidden(dir), /app\.asar is \d+MB/);
    assert.throws(() => assertNothingForbidden(dir), /proprietary runtime/);
    rmSync(dir, { recursive: true, force: true });
  });

  it("passes a build that carries neither", () => {
    const dir = resources();
    writeFileSync(join(dir, "app.asar"), Buffer.alloc(8 * 1024 * 1024));
    mkdirSync(join(dir, "opencode2"), { recursive: true });
    writeFileSync(join(dir, "opencode2", "opencode2.exe"), "the harness we DO ship");
    assert.doesNotThrow(() => assertNothingForbidden(dir));
    rmSync(dir, { recursive: true, force: true });
  });
});
