import {
  describeExtensionTool, ExtensionCheckArgs, qualifiedToolId, wireToolName, type ExtensionTool,
} from "@arke-studio/contracts";
import type { WorldStore } from "../world/store.js";
import { MarkdownFile } from "../world/text-files.js";
import { verifiedChapter } from "./format-documents.js";

export type ToolAudience = "arke" | `agent:${string}`;
type Source = { packageId: string; version: string; tool: ExtensionTool; current(): Promise<boolean> };
interface Grant { name: string; audience: ToolAudience; source: Source; store: WorldStore }

// Session snapshots keep references to the grants they started with. Removing
// and re-granting the same name never reactivates an older snapshot.
export class ToolGrants {
  private grants = new Set<Grant>();
  private watched = new WeakSet<WorldStore>();

  allow(store: WorldStore, audience: ToolAudience, source: Source) {
    const name = wireToolName(source.packageId, source.tool.id);
    if (store.closingSignal.aborted || this.grants.size >= 64) throw new Error("Cannot grant this check.");
    this.revoke(store, audience, name);
    if (!this.watched.has(store)) {
      this.watched.add(store);
      store.closingSignal.addEventListener("abort", () => {
        for (const grant of this.grants) if (grant.store === store) this.grants.delete(grant);
      }, { once: true });
    }
    this.grants.add({ name, audience, source, store });
  }

  revoke(store: WorldStore, audience: ToolAudience, name: string) {
    for (const grant of this.grants)
      if (grant.store === store && grant.audience === audience && grant.name === name) this.grants.delete(grant);
  }

  release(clientId?: string) {
    for (const grant of this.grants)
      if (!clientId || grant.audience === "agent:" + clientId) this.grants.delete(grant);
  }

  lease(store: WorldStore, audience: ToolAudience, active = () => true) {
    const live = (g: Grant) => this.grants.has(g) && !store.closingSignal.aborted && active();
    const initial = Array.from(this.grants).filter(g => g.store === store && g.audience === audience);
    return {
      list: () => initial.filter(live).map(g => describeExtensionTool(g.name)),
      async check(name: string, raw: unknown, scope: { worldId: string; productionId?: string }) {
        const grant = initial.find(item => item.name === name);
        const args = ExtensionCheckArgs.safeParse(raw);
        if (!grant || !live(grant) || store.worldId !== scope.worldId || !args.success ||
            (scope.productionId !== undefined && scope.productionId !== args.data.productionId))
          throw new Error("This check is unavailable for the selected chapter.");
        const { productionId, chapterId } = args.data;
        const { source } = grant;
        const find = () => store.getBundle().productions.find(p => p.meta.id === productionId)
          ?.chapters.find(c => c.id === chapterId && !c.retired);
        const chapter = find();
        if (!chapter?.hash || !await source.current() || !live(grant)) throw new Error("Review the check and chapter again.");
        const text = await verifiedChapter(store, productionId, chapter, store.closingSignal);
        const doc = MarkdownFile.parse(text);
        if (doc.data["id"] !== chapterId || !await source.current() || !live(grant) || find()?.hash !== chapter.hash)
          throw new Error("The check or chapter changed.");
        const body = doc.body.normalize().toLowerCase();
        const has = (term: string) => body.includes(term.normalize().toLowerCase());
        const outcome = !has(source.tool.when) ? "not-triggered" : has(source.tool.expect) ? "both-present" : "review";
        const identity = qualifiedToolId(name) + "@" + source.version;
        const result = { identity, outcome, advisory: true, productionId, chapterId };
        if (Buffer.byteLength(JSON.stringify(result)) > 512) throw new Error("Check response too large.");
        return { result, summary: identity + " · " + outcome };
      },
    };
  }
}
export type ToolLease = ReturnType<ToolGrants["lease"]>;
