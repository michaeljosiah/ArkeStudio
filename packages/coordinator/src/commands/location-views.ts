import { importLocationViewFromArtifact } from "../references/location-view-import.js";
import type { CommandContext } from "./context.js";
import type { CommandModule } from "./router.js";

/**
 * A location's views (issue 243). Generating, uploading and accepting one are still the
 * coordinator's cases; a view taken from a picture already in the world starts the domain here
 * (issue 3372).
 */
export function locationViewCommands(ctx: Pick<CommandContext, "emit" | "nowIso" | "openStore" | "refreshWorldSnapshot">) {
  return {
    "import-location-view-from-artifact": {
      scope: "open-world",
      async handle(msg, store) {
        const stillOpen = () => ctx.openStore() === store;
        const outcome = await importLocationViewFromArtifact(store, msg, stillOpen);
        // Upload's own report, so the page treats the two alike: a refusal is said under the
        // buttons, and a landed picture says itself as the candidate it became. Nothing is said to
        // a world that closed meanwhile, because the report names a sheet slug and slugs recur
        // across worlds.
        if (outcome.status === "landed") await ctx.refreshWorldSnapshot(msg.worldId);
        if (!stillOpen()) return;
        ctx.emit({
          at: ctx.nowIso(),
          type: "location-view.upload",
          worldId: msg.worldId,
          sheetId: msg.sheetId,
          status: outcome.status === "landed" ? "landed" : "failed",
          ...(outcome.status === "refused" ? { reason: outcome.reason } : {}),
        });
      },
    },
  } satisfies CommandModule;
}
