import { setBodyReference } from "../references/kit.js";
import type { CommandContext } from "./context.js";
import type { CommandModule } from "./router.js";

/**
 * A character's looks (SPEC-017 R-17). Exploring, accepting, naming and attaching one are still
 * the coordinator's cases; naming the body reference starts the domain here (issue 3473). One
 * command, one commit; a refusal (the look is gone) throws, and the router says it on the toaster
 * every command failure reaches.
 */
export function characterLookCommands(ctx: Pick<CommandContext, "refreshWorldSnapshot">) {
  return {
    "set-character-body-reference": {
      scope: "open-world",
      async handle(msg, store) {
        try {
          await setBodyReference(store, msg.sheetId, msg.lookId);
        } finally {
          // Also after a refusal: the page offered a look that is gone, and only the kit as it is
          // takes the offer away.
          await ctx.refreshWorldSnapshot(msg.worldId);
        }
      },
    },
  } satisfies CommandModule;
}
