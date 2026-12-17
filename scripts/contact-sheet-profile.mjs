// Browser functions serialized into the real Generate smoke fixture by its runner.
export function populateContactProfile(production) {
  const template = production.scenes.find(scene => scene.id === "sc_04");
  const frame = production.takes.find(take => take.kind === "frame");
  const takes = [];
  window.profileSceneReads = 0;
  production.scenes = Array.from({ length: 12 }, (_, row) => {
    const scene = { ...template, id: "sc_profile_" + row, number: row + 1 };
    const shots = Array.from({ length: 20 }, (_, column) => {
      const number = row * 20 + column + 1;
      const shot = { id: "sh_profile_" + number, number, title: "Panel " + number, description: "" };
      takes.push({ ...frame, id: "layout-take-profile-" + number, media: "panel.png", coversShots: [shot.id] });
      return shot;
    });
    Object.defineProperty(scene, "shots", { enumerable: true, get() { window.profileSceneReads++; return shots; } });
    return scene;
  });
  const last = takes.at(-1);
  takes.push({ ...last, id: "layout-take-profile-alternate" });
  takes.push({ ...last, id: "layout-take-profile-board", boardSheetParent: true, coversShots: ["sh_profile_239", "sh_profile_240"] });
  production.takes = takes;
  production.reviews = [];
  production.selections = { sh_profile_240: { startFrameTakeId: last.id, acceptedTakeId: last.id, trimInSec: 0 } };
}

export async function scrollContactProfile() {
  let scroller = document.querySelector(".fy-contact-grid").parentElement;
  while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) {
    scroller = scroller.parentElement;
  }
  scroller ??= document.scrollingElement;
  const distance = scroller.scrollHeight - scroller.clientHeight;
  const samples = [];
  let previous = await new Promise(requestAnimationFrame);
  for (let step = 1; step <= 50; step++) {
    scroller.scrollTop = distance * step / 50;
    const now = await new Promise(requestAnimationFrame);
    samples.push(now - previous);
    previous = now;
  }
  samples.sort((a, b) => a - b);
  return { pixels: scroller.scrollTop, frames: samples.length, medianMs: samples[24], p95Ms: samples[47] };
}
