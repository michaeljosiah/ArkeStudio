import fixture from "../../fixtures/worlds/the-undersong/productions/saltlight/scenes/04-the-verse-rises.json";
import { example } from "./demo.mjs";
import { fitCue, gainAt, inspectWav, maxBytes, maxSeconds, rate, readScene } from "./score.mjs";

const $ = id => document.getElementById(id);
const film = $("film");
const bridge = window.aceTrial;
const audio = new AudioContext({ sampleRate: rate });
const music = audio.createGain();
music.connect(audio.destination);
const decoder = new OfflineAudioContext(2, 1, rate);
const names = ["Undertow", "Distant light", "Slow pulse"];
const format = seconds => {
  const tenths = Math.round(seconds * 10);
  return Math.floor(tenths / 600) + ":" + ((tenths % 600) / 10).toFixed(1).padStart(4, "0");
};
const message = text => { $("status").textContent = text; };
let scene, selected, seconds, sample, takes, playing = false, busy = false, muted = false;
let source, anchor, cursor = 0, filmUrl, stopRequested = false;

function updateGain() {
  $("db").textContent = $("gain").value + " dB";
  const duck = $("duck").checked && !$("duck").disabled;
  const level = gainAt(scene, Number($("gain").value), duck, cursor);
  music.gain.setTargetAtTime(muted ? 0 : level, audio.currentTime, 0.012);
}

function draw() {
  $("time").textContent = format(cursor);
  $("seek").value = cursor;
  const shot = scene.shots.find(item => cursor >= item.start && cursor < item.end);
  $("details").textContent = filmUrl ? film.title : shot ? shot.title : scene.title;
  updateGain();
}

function sound() {
  source?.stop();
  source = undefined;
  anchor = audio.currentTime - cursor;
  if (!playing || !selected || cursor >= selected.seconds) return;
  source = audio.createBufferSource();
  source.buffer = selected.buffer;
  source.connect(music);
  source.start(0, cursor);
}

function pause() {
  playing = false;
  film.pause();
  sound();
  $("play").textContent = "▶";
  $("play").ariaLabel = "Play";
}

function seek(t) {
  cursor = Math.min(seconds, Math.max(0, t));
  if (filmUrl) film.currentTime = cursor;
  sound();
  draw();
}

function tick() {
  if (playing) {
    cursor = filmUrl ? film.currentTime : audio.currentTime - anchor;
    if (cursor >= seconds || (filmUrl && film.ended)) {
      pause();
      cursor = seconds;
    } else if (filmUrl && Math.abs(cursor - (audio.currentTime - anchor)) > 0.08) sound();
    draw();
  }
  requestAnimationFrame(tick);
}

$("play").addEventListener("click", async () => {
  if (playing) return pause();
  if (cursor >= seconds - 0.01) seek(0);
  try {
    await audio.resume();
    if (filmUrl) await film.play();
    playing = true;
    sound();
    $("play").textContent = "Ⅱ";
    $("play").ariaLabel = "Pause";
  } catch { pause(); message("The video could not play. Try an H.264 MP4."); }
});
$("seek").addEventListener("input", () => seek(Number($("seek").value)));
$("gain").addEventListener("input", updateGain);
$("duck").addEventListener("change", updateGain);
$("mute").addEventListener("click", () => {
  muted = !muted;
  $("mute").textContent = muted ? "Unmute music" : "Mute music";
  $("mute").ariaPressed = String(muted);
  updateGain();
});

function showRange() {
  const start = Number($("start").value);
  $("range").textContent = start.toFixed(2) + " – " + (start + selected.seconds).toFixed(2) + " s";
}

function showTakes() {
  $("takes").replaceChildren();
  $("empty").hidden = takes.length > 0;
  $("save").disabled = $("savePlan").disabled = !selected;
  $("trim").hidden = !selected?.raw || selected.sourceSeconds - selected.seconds < 0.01;
  if (!$("trim").hidden) {
    $("start").max = selected.sourceSeconds - selected.seconds;
    $("start").value = selected.sourceStartSec;
    showRange();
  }
  for (const [i, take] of takes.entries()) {
    const button = document.createElement("button");
    button.className = "take";
    button.ariaPressed = String(selected === take);
    const letter = document.createElement("b");
    letter.textContent = String.fromCharCode(65 + i);
    const name = document.createElement("span");
    name.textContent = take.name;
    const note = document.createElement("small");
    note.textContent = take.kind;
    name.append(note);
    const wave = document.createElement("canvas");
    wave.width = 500;
    wave.height = 64;
    const ctx = wave.getContext("2d");
    ctx.fillStyle = selected === take ? "#99e1cb" : "#65787d";
    take.peaks.forEach((p, bin) => {
      const h = Math.max(2, 60 * p);
      ctx.fillRect(bin * 5, (64 - h) / 2, 3.3, h);
    });
    const duration = document.createElement("em");
    duration.textContent = take.seconds.toFixed(2) + " s" + (take.seconds < seconds - 0.001 ? " · Short" : "");
    button.title = take.name + " · Source " + take.sourceSeconds.toFixed(2) + " s";
    button.append(letter, name, wave, duration);
    button.addEventListener("click", () => {
      selected = take;
      sound();
      showTakes();
      $("takes").children[i].focus({ preventScroll: true });
    });
    $("takes").append(button);
  }
}

async function prepareTake({ left, right, ...info }) {
  if (info.raw) {
    const track = await decoder.decodeAudioData(await info.raw.arrayBuffer());
    left = track.getChannelData(0);
    right = track.getChannelData(1);
  }
  const fitted = fitCue(left, right, seconds, info.sourceStartSec);
  const buffer = await decoder.decodeAudioData(fitted.bytes.buffer.slice(0));
  return { ...info, ...fitted, buffer, sourceSeconds: left.length / rate };
}

async function addTake(info) {
  const take = await prepareTake(info);
  if (takes[0]?.kind === "Synth example" && info.kind !== "Synth example") clearTakes();
  takes.push(take);
  if (!selected) { selected = take; sound(); }
  showTakes();
}

async function addWav(data, info) {
  inspectWav(data);
  const raw = new Blob([data], { type: "audio/wav" });
  await addTake({ ...info, raw });
}

$("start").addEventListener("input", showRange);
$("start").addEventListener("change", async () => {
  if (busy || !selected?.raw) return;
  const take = selected;
  const sourceStartSec = Number($("start").value);
  const focused = document.activeElement === $("start");
  buttons(true);
  $("generate").disabled = $("save").disabled = $("savePlan").disabled = true;
  $("generate").textContent = "Fitting cue…";
  try {
    const next = await prepareTake({ ...take, sourceStartSec });
    Object.assign(take, next);
    if (selected === take) sound();
    message("Cue updated from the original recording.");
  } catch (error) { message(error.message); }
  finally {
    buttons(false);
    showTakes();
    if (focused && selected === take && document.activeElement === document.body) $("start").focus({ preventScroll: true });
  }
});

function clearTakes() {
  pause();
  selected = undefined;
  takes = [];
  showTakes();
}

function setScene(next, isSample = false) {
  clearTakes();
  scene = next;
  sample = isSample;
  seconds = filmUrl ? film.duration : scene.seconds;
  const aligned = Math.abs(seconds - scene.seconds) < 0.125;
  $("project").textContent = [sample ? "Saltlight · Scene 04" : scene.id, scene.tone].filter(Boolean).join("  /  ");
  $("title").textContent = scene.title;
  $("board").hidden = !sample || !!filmUrl;
  film.hidden = !filmUrl;
  $("slate").hidden = sample || !!filmUrl;
  $("slate").textContent = "Add an exported video to preview this cut";
  $("duration").value = seconds.toFixed(2) + " s";
  $("end").textContent = format(seconds);
  $("seek").max = seconds;
  $("speech").replaceChildren();
  $("duck").disabled = !aligned || !scene.speech.length;
  if (aligned) for (const line of scene.speech) {
    const bar = document.createElement("i");
    bar.style.left = line.startSec / seconds * 100 + "%";
    bar.style.width = (line.endSec - line.startSec) / seconds * 100 + "%";
    $("speech").append(bar);
  }
  $("timing").textContent = !aligned ? "Video length differs from the planned scene. Speech estimates are disabled."
    : scene.shots.length ? scene.shots.length + " shots · " + scene.speech.length + " estimated speech windows" : "Timing from the loaded video";
  $("mixHint").textContent = $("duck").disabled ? "No aligned speech windows. Preview at a fixed level."
    : "The amber marks use Arke’s estimated line timings. Speech lowers the music by 9 dB.";
  $("caption").value = scene.caption;
  $("request").textContent = "ACE target " + Math.max(10, Math.ceil(seconds + 4)) + " s · Includes room to trim the ending.";
  message(scene.silent ? "This scene requests no music. Enter a brief only to override it for this trial." : "");
  seek(0);
}

function buttons(locked) {
  busy = locked;
  for (const id of ["reset", "loadScene", "loadVideo", "loadWav", "caption", "seed", "count", "port", "start"]) $(id).disabled = locked;
  $("generate").disabled = !bridge || !$("caption").value.trim();
  $("generate").textContent = busy ? "Cancel generation" : "Generate locally";
}
$("caption").addEventListener("input", () => buttons(false));

function detach() {
  film.pause();
  film.removeAttribute("src");
  film.load();
  if (filmUrl) URL.revokeObjectURL(filmUrl);
  filmUrl = undefined;
}

async function demo() {
  detach();
  setScene(readScene(fixture), true);
  buttons(true);
  $("generate").disabled = true;
  $("generate").textContent = "Preparing examples…";
  for (const [i, name] of names.entries()) {
    await addTake({ name, kind: "Synth example", ...example(i, seconds) });
  }
  buttons(false);
  message("Three synthesised examples are loaded. They were composed without ACE.");
}

function picker(button, id, load) {
  $(button).addEventListener("click", () => $(id).click());
  $(id).addEventListener("change", async () => {
    const files = [...$(id).files];
    $(id).value = "";
    if (busy || !files.length) return;
    buttons(true);
    $("generate").disabled = true;
    $("generate").textContent = "Loading…";
    try { await load(files); } catch (error) { message(error.message); }
    finally { buttons(false); }
  });
}

picker("loadScene", "jsonFile", async ([file]) => {
  if (file.size > 5_000_000) throw new Error("Choose a scene JSON under 5 MB.");
  const next = readScene(JSON.parse(await file.text()));
  detach();
  setScene(next);
});
function loadMetadata(element, url) {
  return new Promise((resolve, reject) => {
    const events = new AbortController();
    const finish = error => {
      events.abort();
      clearTimeout(timer);
      if (error) reject(new Error("Choose a playable scene video."));
      else resolve();
    };
    const timer = setTimeout(() => finish(true), 15000);
    element.addEventListener("loadedmetadata", () => finish(false), { signal: events.signal });
    element.addEventListener("error", () => finish(true), { signal: events.signal });
    element.src = url;
  });
}

picker("loadVideo", "videoFile", async ([file]) => {
  const url = URL.createObjectURL(file);
  const probe = document.createElement("video");
  probe.preload = "metadata";
  try {
    await loadMetadata(probe, url);
    if (!probe.videoWidth || !(probe.duration > 0 && probe.duration <= maxSeconds)) throw new Error("Choose a video up to two minutes long.");
  } catch (error) { URL.revokeObjectURL(url); throw error; }
  // Refit from each untouched source, never from the previous trim. A video attached
  // after generation must not throw away the work or apply a second fade.
  const previous = takes.map(({ name, kind, receipt, raw, sourceStartSec }) => ({ name, kind, receipt, raw, sourceStartSec }));
  const chosen = takes.indexOf(selected);
  const videoOnly = sample || !scene.shots.length;
  detach();
  filmUrl = url;
  film.title = file.name;
  try { await loadMetadata(film, url); }
  catch (error) { detach(); throw error; }
  const next = videoOnly ? { id: "Video", title: file.name, shots: [], speech: [], seconds: film.duration,
    caption: "Instrumental cinematic underscore. Sparse felt piano and low strings, slowly evolving. Leave space for dialogue. No vocals." }
    : { ...scene, caption: $("caption").value };
  setScene(next);
  for (const [i, info] of previous.entries()) {
    if (info.raw) await addWav(new Uint8Array(await info.raw.arrayBuffer()), info);
    else await addTake({ ...info, ...example(i, Math.min(seconds, 19.5)) });
  }
  selected = takes[chosen];
  showTakes();
  if (previous[0]?.kind === "Synth example") message("Synth examples only. Generate with ACE or add a WAV to replace them.");
});
picker("loadWav", "wavFile", async files => {
  if (files.length > 3) throw new Error("Add up to three WAVs at once.");
  if (takes.length + files.length > 6) throw new Error("Reopen the scene to start a new comparison.");
  for (const file of files) {
    if (file.size > maxBytes) throw new Error("That WAV is too large.");
    await addWav(new Uint8Array(await file.arrayBuffer()), { name: file.name, kind: "Imported WAV" });
  }
  message("Imported locally. Short takes end before the scene does.");
});

$("generate").addEventListener("click", async () => {
  if (busy) {
    stopRequested = true;
    bridge.cancel();
    $("generate").disabled = true;
    message("Cancelling…");
    return;
  }
  const count = Number($("count").value), seed = Number($("seed").value);
  if (!$("seed").value || !$("seed").checkValidity() || !$("port").checkValidity()) return message("Check the seed and local port.");
  if (takes[0]?.kind !== "Synth example" && takes.length + count > 6) return message("Six takes fit in this trial. Save your favourite and reopen the scene.");
  buttons(true);
  stopRequested = false;
  let timer;
  try {
    for (let i = 0; i < count; i++) {
      const started = performance.now();
      const progress = () => {
        if (!stopRequested) message("Generating take " + (i + 1) + " of " + count + " · " +
          Math.floor((performance.now() - started) / 1000) + " s elapsed");
      };
      progress();
      timer = setInterval(progress, 1000);
      const result = await bridge.generate({ caption: $("caption").value, seconds, seed: seed + i, port: Number($("port").value) });
      clearInterval(timer);
      if (result.error) throw new Error(result.error);
      if (stopRequested) break;
      const { data, ...receipt } = result;
      await addWav(new Uint8Array(data), { name: "Seed " + (seed + i), kind: "ACE Music · " + (receipt.elapsedMs / 1000).toFixed(1) + " s", receipt });
      $("seed").value = Math.min(2147483645, seed + i + 1);
      if (stopRequested) break;
    }
    message(stopRequested ? "Generation cancelled." : "Ready. Select a take to hear it at the current playhead.");
  } catch (error) { message(error.message); }
  finally { clearInterval(timer); buttons(false); }
});

function download(data, type, extension) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = (scene.id + "-" + selected.name + "-" + selected.kind.split(" ")[0]).replace(/[^a-z0-9_-]/gi, "-") + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
$("save").addEventListener("click", () => download(selected.bytes, "audio/wav", ".wav"));
$("savePlan").addEventListener("click", () => {
  const { bytes: _bytes, buffer: _buffer, raw: _raw, peaks: _peaks, ...take } = selected;
  const notes = { scene: scene.id, title: scene.title, seconds, plannedSeconds: scene.seconds, take,
    preview: { gainDb: Number($("gain").value), duck: !$("duck").disabled && $("duck").checked, estimatedSpeech: scene.speech } };
  download(JSON.stringify(notes, null, 2), "application/json", ".json");
});
$("reset").addEventListener("click", demo);
$("offline").hidden = !!bridge;
requestAnimationFrame(tick);
demo().catch(error => message(error.message));
