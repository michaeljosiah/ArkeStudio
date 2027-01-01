import { canonicalJson, checkedWorkingReturn, ulid, type ProductionBundle, type TopviewDecision } from "@arke-studio/contracts";
import type { WorldStore } from "../world/store.js";
import { sha256 } from "../world/text-files.js";
import { applyReturnConform } from "./return-conform.js";
import { takeScoreChangesAtArrival } from "./take-request.js";

type Order = { shots: string[]; productionId: string; decision?: string; cut: string; jobId?: string; placing?: boolean };
const orders = new WeakMap<WorldStore, Set<Order>>();

function cut(production: ProductionBundle, shots: string[]) {
  return production.timeline?.status === "ready" && production.timeline.hash
    ? sha256(canonicalJson([production.timeline.hash, shots.map(id => production.selections[id] ?? null)])) : null;
}

/** Only a live, priced approval can allow one working edit. The next order
 * for any of its shots supersedes it, even when that order opts out. Nothing
 * in a portable world, a recovered queue or an Undo can re-arm the edit. */
export function workingOrder(store: WorldStore | null | undefined, request: TopviewDecision["request"], approval: TopviewDecision["approval"]) {
  if (!store || store.worldId !== approval.worldId) return;
  const shots = request.pieces.map(piece => piece.shotId);
  const { productionId } = request;
  const active = orders.get(store) ?? new Set<Order>();
  for (const order of active) {
    if (order.productionId === productionId && order.shots.some(id => shots.includes(id))) active.delete(order);
  }
  if (!approval.useCheckedReturn) return;
  const production = store.getBundle().productions.find(item => item.meta.id === productionId);
  const original = production && cut(production, shots);
  if (!original) return;
  const order: Order = { shots, productionId, cut: original };
  active.add(order);
  orders.set(store, active);
  return (grant?: { store: WorldStore; jobId: string; decision: TopviewDecision }) => {
    if (grant?.store !== store) { active.delete(order); return; }
    order.jobId = grant.jobId;
    order.decision = sha256(canonicalJson(grant.decision));
  };
}

/** Local measurements and the visual assessment can finish in either
 * order. Both run outside their journal writes. Never retry a paid job or
 * roll back a successful check just because the edit no longer fits. */
export async function tryWorkingReturn(store: WorldStore, productionId: string, takeId: string) {
  const active = orders.get(store);
  if (!active?.size || store.closingSignal.aborted) return;
  const world = store.getBundle();
  const production = world.productions.find(item => item.meta.id === productionId);
  const take = production?.takes.find(item => item.id === takeId);
  if (!production || !take?.jobId || take.provider !== "topview") return;
  const order = [...active].find(item => item.productionId === productionId && item.jobId === take.jobId);
  if (!order || order.placing) return;
  const source = take.segment ? production.takes.find(item => item.id === take.segment!.passTakeId) : take;
  const eligible = (film: ProductionBundle) => {
    const pass = film.takes.find(item => item.id === source?.id);
    if (!pass || pass.jobId !== order.jobId || order.cut !== cut(film, order.shots) ||
      !pass.params.topviewDecision || sha256(canonicalJson(pass.params.topviewDecision)) !== order.decision) return null;
    return checkedWorkingReturn(film, pass, store.getBundle());
  };
  try {
    const change = eligible(production);
    if (change === "waiting") return;
    order.placing = true;
    // The timeline gate rescans the world. Check the new evidence and
    // rebuild the score there, including prompt and reference files.
    if (source && change) await applyReturnConform(store, { kind: "apply-return-conform", worldId: store.worldId, productionId,
      sourceId: source.id, requestId: ulid(), ...change }, async film => {
      const latest = eligible(film);
      if (!latest || latest === "waiting" || latest.expectedDigest !== change.expectedDigest) return false;
      const changes = await takeScoreChangesAtArrival(store, { params: source.params, productionId }, true);
      return changes?.length === 0 && active.has(order) && !store.closingSignal.aborted && !store.getBundle().externalEdits.length;
    });
  } catch { /* An unreadable or changed return stays available in Take diagnostics. */ }
  active.delete(order);
}
