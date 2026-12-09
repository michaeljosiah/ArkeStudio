import { characterLabels, orderedShots, planBounds, planCast, planFrame, planPrintPositions, planSides, planSpot, type ProductionBundle, type SceneRecord, type WorldBundle } from "@arke-studio/contracts";
import { drawPlan, planColour, planPaint } from "./plan-picture.js";
import { planLabels, planPieces } from "./plan.js";
import { figureColour } from "./stage-viewport.js";

export interface PlanExportSubject {
  world: WorldBundle;
  sheetId: string;
  from?: { production: ProductionBundle; scene: SceneRecord };
}

/** Render from the same geometry as the live Plan, independent of selection, phone zoom and display pixel density. */
export function renderPlanExport({ world, sheetId, from }: PlanExportSubject, date: string) {
  const plan = world.placePlans.find(p => p.sheetId === sheetId), scene = from?.scene;
  const place = world.sheets.find(s => s.type === "location" && s.id === sheetId);
  const sets = plan?.sets ?? scene?.blocking?.sets, setVersion = plan?.version ?? scene?.blocking?.version;
  if (!place || !sets || setVersion === undefined || (scene && scene.inherits?.location !== sheetId)) throw new Error("Open a staged plan to export it.");
  const aspect = from?.production.meta.aspect ?? "16:9", positions = plan?.positions ?? [];
  const names = characterLabels(world.sheets);
  const cast = (scene ? planCast(scene) : []).map((f, i) => ({ ...f, colour: figureColour(i), name: names.get(f.sheetId)?.label ?? f.sheetId }));
  const sides = scene ? planSides(scene, aspect) : [];
  const crossing = new Set(sides.flatMap(side => side.crossings));
  const warn = scene ? orderedShots(scene).filter(shot => crossing.has(shot.id)).flatMap(shot => shot.staging?.position ?? []) : [];
  const bounds = planBounds(sets, [...positions.map(p => [p.p[0], p.p[2]] as const),
    ...cast.flatMap(f => [[f.x, f.z] as const, ...f.later, ...f.walks.flat()])]);
  const ratio = Math.min(1.8, Math.max(.75, (bounds.x1 - bounds.x0 + 2) / (bounds.z1 - bounds.z0 + 2)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(3200 * Math.min(1, ratio));
  canvas.height = Math.round(3200 / Math.max(1, ratio));
  // Lay out type in logical pixels while rendering the actual geometry at print resolution.
  const zoom = 3.2, w = canvas.width / zoom, h = canvas.height / zoom, band = 53;
  const floor = document.createElement("canvas");
  floor.width = canvas.width; floor.height = canvas.height - Math.round(2 * band * zoom);
  const frame = planFrame(bounds, w, floor.height / zoom, 1);
  const context = canvas.getContext("2d");
  if (!context || !drawPlan(floor, { sets, cast, sides, positions, selected: null, warn, aspect, frame })) throw new Error("The Plan renderer is unavailable in this window.");
  context.fillStyle = planColour(planPaint.ground); context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(floor, 0, band * zoom);
  context.scale(zoom, zoom);
  context.textBaseline = "middle";
  const ink = planColour(planPaint.ink);
  context.fillStyle = ink; context.font = "bold 15px sans-serif";
  context.fillText(`${world.meta.name} · ${place.name}`, 15, 16, w - 30);
  if (from) {
    context.font = "13px sans-serif";
    context.fillText(`${from.production.meta.title} · Scene ${from.scene.number} · ${from.scene.title}`, 15, 36, w - 30);
  }
  context.textAlign = "center"; context.font = "12px sans-serif";
  const body = Math.max(12, .42 * frame.scale);
  for (const label of planLabels(frame, [w, floor.height / zoom], planPieces(sets).filter(piece => !piece.room), cast, positions, body, true)) {
    const y = label.top + band, width = context.measureText(label.text).width + 8;
    const x = Math.max(width / 2, Math.min(w - width / 2, label.left));
    context.fillStyle = "white"; context.fillRect(x - width / 2, y - 8, width, 16);
    context.fillStyle = ink; context.fillText(label.text, x, y);
  }
  context.font = "bold 10px sans-serif";
  for (const p of positions) {
    const [x, y] = planSpot(frame, p.p[0], p.p[2]);
    context.fillStyle = warn.includes(p.n) ? planColour(planPaint.warning) : ink;
    context.beginPath(); context.arc(x, y + band, body / 2, 0, 2 * Math.PI); context.fill();
    context.fillStyle = "white"; context.fillText(String(p.n), x, y + band);
  }
  context.textAlign = "left"; context.fillStyle = ink; context.font = "12px sans-serif";
  context.fillText(`${date} · set v${setVersion}`, 15, h - 20);
  const right = w - 15, left = right - 2 * frame.scale;
  context.strokeStyle = ink; context.lineWidth = 1.5; context.beginPath();
  context.moveTo(left, h - 19); context.lineTo(left, h - 15); context.lineTo(right, h - 15); context.lineTo(right, h - 19); context.stroke();
  context.textAlign = "right"; context.fillText("2 m", right, h - 29);
  const encoded = canvas.toDataURL("image/png");
  if (!encoded.startsWith("data:image/png;base64,")) throw new Error("This window could not encode the plan as a PNG.");
  return { png: encoded.slice("data:image/png;base64,".length), setVersion, positions: planPrintPositions(positions) };
}
