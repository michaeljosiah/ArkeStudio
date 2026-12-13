import { strict as assert } from "node:assert";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const output = new URL("../../.dev/ace-scene-score/", import.meta.url);
const wave = new URL("synth-test.wav", output);
const seeds = [];
// Hidden test window only. Verify the IPC exchange without contacting a real service.
export async function testResponse(url, options) {
  const path = new URL(url).pathname;
  if (path === "/api/identity") return Response.json({ service: "acemusic", version: "test" });
  if (path === "/api/info") return Response.json({ readiness: "ready" });
  if (path === "/api/sessions") {
    const body = JSON.parse(options.body);
    assert.equal(body.lyrics, "");
    seeds.push(body.seed);
    return Response.json({ id: "abc1".repeat(8), status: "complete" });
  }
  assert.ok(path.endsWith("/wav"));
  return new Response(await readFile(wave));
}

export async function smoke(contents) {
  const run = code => contents.executeJavaScript(code, true);
  for (let i = 0; i < 100 && !(await run("document.querySelectorAll('.take').length === 3")); i++) await delay(100);
  assert.equal(await run("document.querySelectorAll('.take').length"), 3, await run("document.querySelector('#status').textContent"));
  assert.equal(await run("document.querySelector('#duration').value"), "19.50 s");
  assert.equal(await run("document.querySelectorAll('#speech i').length"), 2);
  assert.equal(await run("typeof window.aceTrial?.generate"), "function");
  assert.equal(await run("typeof window.require"), "undefined");
  await run("document.querySelectorAll('.take')[1].click(); document.querySelector('#play').click()");
  for (let i = 0; i < 50 && !(await run("Number(document.querySelector('#seek').value) > 0.15")); i++) await delay(100);
  assert.ok(await run("Number(document.querySelector('#seek').value) > 0"), await run("document.querySelector('#play').ariaLabel"));
  await run("document.querySelector('#play').click()");
  assert.equal(await run("document.querySelectorAll('.take')[1].ariaPressed"), "true");
  assert.equal(await run("document.body.scrollWidth <= innerWidth"), true);
  const screenshot = await contents.capturePage();
  await writeFile(new URL("audition.png", output), screenshot.toPNG());
  const saved = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("No WAV download")), 10000);
    contents.session.once("will-download", (_event, item) => {
      item.setSavePath(fileURLToPath(wave));
      item.once("done", (_done, state) => { clearTimeout(timer); resolve(state); });
    });
  });
  await run("document.querySelector('#save').click()");
  assert.equal(await saved, "completed");
  assert.equal((await readFile(wave)).length, 44 + 4 * 48000 * 19.5);
  assert.equal(await run("document.querySelector('#count').value"), "1");
  await run("document.querySelector('#count').value = '3'; document.querySelector('#generate').click()");
  for (let i = 0; i < 150 && !(await run("document.querySelector('#status').textContent.startsWith('Ready.')")); i++) await delay(100);
  assert.deepEqual(seeds, [42, 43, 44], await run("document.querySelector('#status').textContent"));
  assert.ok(await run("document.querySelector('.take').textContent.includes('Seed 42')"));
  if (process.env.ARKE_TRIAL_VIDEO) {
    const video = await readFile(process.env.ARKE_TRIAL_VIDEO);
    assert.ok(video.length < 10_000_000);
    await run(`{
      const input = document.querySelector("#videoFile");
      const files = new DataTransfer();
      const bytes = Uint8Array.from(atob("${video.toString("base64")}"), c => c.charCodeAt(0));
      files.items.add(new File([bytes], "scene.mp4", {type: "video/mp4"}));
      input.files = files.files;
      input.dispatchEvent(new Event("change"));
    }`);
    for (let i = 0; i < 100 && !(await run("!document.querySelector('#loadVideo').disabled")); i++) await delay(100);
    assert.equal(await run("document.querySelector('#film').hidden"), false, await run("document.querySelector('#status').textContent"));
    assert.equal(await run("document.querySelectorAll('.take').length"), 3);
    if (await run("Number(document.querySelector('#start').max) >= 1 && !document.querySelector('#trim').hidden")) {
      await run("const trim = document.querySelector('#start'); trim.value = 1; trim.dispatchEvent(new Event('change'))");
      for (let i = 0; i < 100 && !(await run("!document.querySelector('#start').disabled")); i++) await delay(100);
      assert.equal(await run("document.querySelector('#range').textContent.startsWith('1.00')"), true);
      await run("document.querySelectorAll('.take')[1].click()");
      assert.equal(await run("document.querySelector('#start').value"), "0");
      await run("document.querySelectorAll('.take')[0].click()");
      assert.equal(await run("document.querySelector('#start').value"), "1");
    }
    await run("document.querySelector('#play').click()");
    await delay(1100);
    assert.ok(await run("document.querySelector('#film').currentTime > 0"));
    console.log("Video loaded and played with refitted takes.");
  }
  console.log("Scene clock, take switch, playback, WAV download and three simulated ACE requests passed.");
}
