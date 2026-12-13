import { CUT_MUSIC_SCHEMA_VERSION, cutMusicComposer, productionFrameRate, productionShape, type ClientMessage } from "@arke-studio/contracts";
import { isDeepStrictEqual } from "node:util";
import type { WorldStore } from "../world/store.js";
import { openSubjectBenchSession, type OpenedBench } from "./service.js";

// One press, one durable production session. Retrying the same frame must reach the
// same reservation, even if the author has moved on to another scene in the meantime.
export async function openCutMusic(store: WorldStore, msg: Extract<ClientMessage, { kind: "bench-dispatch" }>,
  existing: OpenedBench | null, at: string): Promise<OpenedBench> {
  const { cutMusic, composer, requestId, sessionId } = msg;
  if (!cutMusic || sessionId !== "sess_" + requestId || store.worldId !== msg.worldId) throw new Error("Invalid score request.");
  const { productionId, window } = cutMusic;
  const production = store.getBundle().productions.find(p => p.meta.id === productionId);
  if (!production || productionShape(production.meta).medium !== "video" || productionShape(production.meta).playsAsBeats ||
    productionFrameRate(production.meta) !== window.frameRate) throw new Error("Reopen the video Cut to use its current frame rate.");
  const scene = production.scenes.find(item => item.id === window.sceneId);
  if (window.sceneId && !scene) throw new Error("This scene no longer belongs to the production.");
  const params = composer.params;
  if (params.kind !== "music" || params.count > 3 || window.seed + params.count - 1 > 2147483647 ||
    !composer.brief.trim() || composer.brief.length > 2000 ||
    !isDeepStrictEqual(composer, cutMusicComposer(window, composer.brief, params.count))) throw new Error("Check the local score brief and settings.");
  if (existing) {
    const owner = existing.session.subject;
    if (owner?.kind !== "production" || owner.productionId !== productionId || !isDeepStrictEqual(owner.cutMusic, window)) {
      throw new Error("This session belongs to a different generation request.");
    }
    return existing;
  }

  await store.ensureSchemaVersion(CUT_MUSIC_SCHEMA_VERSION, "cut-music");
  return store.ownedWrite(() => openSubjectBenchSession(store.dir, sessionId, at, {
    subject: { kind: "production", role: "music", productionId, productionTitle: production.meta.title, cutMusic: window },
    title: ("Score · " + (scene?.title || production.meta.title)).slice(0, 200),
    composer: { ...composer, activeTokens: [], keyframeTokens: [] }, references: [],
  }));
}
