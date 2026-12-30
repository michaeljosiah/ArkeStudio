// Original paper silhouettes. A single set and the same props serve all four cameras.
import { createCanvas, Path2D } from "@napi-rs/canvas";

const smooth = x => {
  const u = Math.min(1, Math.max(0, x));
  return u * u * (3 - 2 * u);
};
const night = "#122436", shadow = "#271e32", peach = "#ef9966", gold = "#ffcf80", wood = "#813c35";

export function supperPicture(shot, frame, camera) {
  const canvas = createCanvas(camera ? 540 : 960, 540), c = canvas.getContext("2d");
  function fill(color, d) {
    c.fillStyle = color;
    c.fill(new Path2D(d));
  }
  function rect(color, x, y, w, h) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function oval(color, x, y, w, h = w) {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    c.fill();
  }
  // Wide, reaction, latch, reply. Keep Niko on the right of the line.
  const [x, y, zoom] = camera ?? [[480, 270, 1], [662, 222, 1.72], [610, 380, 3.5], [697, 206, 2.03]][shot];
  c.translate(canvas.width / 2, canvas.height / 2);
  c.scale(zoom, zoom);
  c.translate(-x, -y);
  rect("#423048", 0, 0, 960, 540);
  const light = c.createRadialGradient(450, 232, 15, 450, 232, 460);
  light.addColorStop(0, "#f6a856");
  light.addColorStop(.5, "#9c4945");
  light.addColorStop(1, "#322239");
  rect(light, 0, 0, 960, 460);
  // Night through the shutters.
  rect(shadow, 63, 0, 300, 343);
  rect("#27617a", 74, 0, 276, 327);
  oval("#f5e2a0", 295, 74, 30);
  fill("#1b4057", "M74 146Q151 87 225 139T350 132V340H74Z");
  for (let i = 0; i < 17; i++) oval("#a1c6c7", 80 + i * 16, 12 + i * 79 % 99, i % 3 ? 1 : 2);
  for (let i = 0; i < 4; i++) rect(night, 82 + 83 * i, 0, 9, 323);
  for (let i = 0; i < 3; i++) rect(night, 70, 103 + 106 * i, 280, 9);
  for (let i = 0; i < 4; i++) rect("#43283c", 820 + i * 39, 0, 8, 334);
  rect("#532c34", 391, 0, 4, 114);
  oval("#ffe89b", 393, 139, 30, 26);
  fill("#1a3c42", "M363 87H423L466 143H321Z");
  rect(gold, 321, 143, 145, 4);
  // Mira leans forward into her question.
  c.save();
  c.translate(175, 386);
  c.rotate(.065 * smooth((frame - 14) / 41));
  fill("#0e3841", "M-108 29L-84-86Q-72-142-9-147L0-196H56L52-146Q93-123 100 22Z");
  fill("#d68a58", "M-18-210Q-12-270 46-269Q89-266 84-222L98-194L84-190Q83-157 68-156L46-159L44-123L-7-145Z");
  oval(night, -9, -247, 58, 55);
  fill(night, "M-48-206Q-38-301 51-293Q91-284 86-245Q47-252 36-219L5-178L-6-130L-53-151Z");
  oval(gold, 17, -187, 7, 12);
  fill("#287477", "M-13-142L55-121L108 5H-95L-82-84Z");
  for (let i = 0; i < 5; i++) oval("#e3aa65", -49 + i * 16, -95 + i * 6, 3);
  c.restore();
  // The listener lowers his head and looks back up before his answer.
  fill(night, "M641 395Q642 289 692 258Q763 226 822 267Q866 289 882 418Z");
  fill("#36535a", "M664 343L681 274L733 245L756 290L789 248L819 263L792 374Z");
  c.save();
  c.translate(736, 244);
  c.rotate(-.18 * smooth((frame - 78) / 33) + .24 * smooth((frame - 152) / 12));
  fill("#b95839", "M-57-86Q-55-148 0-141Q70-134 49-49L45 7L9 40L-11 8L-13-18L-43-14Q-54-15-54-41L-71-47L-56-68Z");
  fill(peach, "M-52-93L-31-92L-34-60L-53-41L-71-47L-56-68Z");
  fill(shadow, "M-59-95Q-74-114-49-135Q-13-164 32-143Q74-131 59-74L43-40L18-61L-1-93Z");
  for (let i = 0; i < 6; i++) oval(shadow, -46 + i * 17, -126 - Math.sin(i * .64) * 13, 16);
  oval("#ca6b48", 20, -56, 10, 16);
  fill("#643134", "M-50-32Q-14-31 7-55L-7-20L-42-12Z");
  c.restore();
  fill("#293e4a", "M695 251L737 289L703 280ZM737 289L791 240L799 272Z");
  // Supper and the red box. The latch meets the front at frame 144.
  fill("#ab5138", "M0 361L960 348V540H0Z");
  fill(wood, "M0 418L960 402V540H0Z");
  for (let i = 0; i < 8; i++) rect("#622f32", 0, 427 + i * 15, 960, 2);
  for (const bowl of [302, 794]) {
    oval("#592730", bowl + 25, 414, 106, 12);
    fill("#dcb277", "M" + (bowl - 68) + " 365q9 55 68 55q59 0 68-55Z");
    oval("#ffe3a2", bowl, 365, 68, 12);
    oval("#c46e3f", bowl, 366, 59, 8);
    for (let i = 0; i < 3; i++) {
      const rise = (frame + i * 32) % 96;
      oval("rgba(255,239,198," + (.22 * (1 - rise / 96)) + ")", bowl + 12 * Math.sin(rise / 18 + i), 344 - rise * .7, 3 + rise / 26, 11);
    }
  }
  oval("#582433", 606, 424, 106, 11);
  rect("#a12628", 512, 369, 151, 56);
  rect("#e74a29", 513, 380, 146, 39);
  rect("#621f2a", 520, 365, 137, 11);
  const shut = smooth((frame - 125) / 19);
  fill("#ffedb5", "M534 374L560 " + (353 + 16 * shut) + "L635 369L631 375Z");
  c.save();
  c.translate(660, 367);
  c.rotate((1 - shut) * .31);
  rect("#702132", -151, -6, 155, 16);
  rect("#eb5c32", -151, -9, 155, 11);
  rect(gold, -84, -6, 19, 25);
  oval(wood, -74, 11, 3);
  c.restore();
  const hand = 328 + 19 * shut;
  fill("#b6573d", "M734 306L685 369L618 " + hand + "l10-24L681 330L707 297Z");
  fill("#25424b", "M714 274Q780 303 716 366L676 331Z");
  oval("#cd7049", 623, hand - 6, 31, 11);
  for (let i = 0; i < 3; i++) oval(peach, 598 + i * 10, hand + 1 + i * 2, 6, 9);
  // Dark foreground grounds the table.
  fill("#271e32", "M0 431L111 434L162 540H0ZM960 452L920 465L882 540H960Z");
  return canvas.toBuffer("image/png");
}
