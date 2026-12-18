import {
  wireToolName, type AgentClientInfo, type ExtensionReply, type ToolAccessCommand,
} from "@arke-studio/contracts";
import type { WorldStore } from "../world/store.js";
import type { ExtensionRegistry } from "./registry.js";
import type { ToolAudience } from "./tools.js";

export interface ToolDialogs {
  clients(): readonly Pick<AgentClientInfo, "name" | "id" | "kind" | "expiresAt">[];
  ready(): boolean;
  confirm(action: string, message: string, detail: string): Promise<boolean>;
}

export async function toolAccess(store: WorldStore, registry: ExtensionRegistry, command: ToolAccessCommand,
  host: ToolDialogs): Promise<ExtensionReply> {
  const { id, revision, change } = command;
  const stale = { status: "failed", reason: "Reopen tool access and check the world, pack and pairing." } as const;
  if (store.worldId !== command.worldId || !host.ready()) return stale;
  const pack = await registry.enabledPack(id, revision);
  const tool = pack?.manifest.contributes.tools?.find(t => t.id === command.tool);
  if (!pack || !tool) return stale;
  const name = wireToolName(id, tool.id);
  const rule = "If a chapter contains “" + tool.when + "”, check for “" + tool.expect + "”.";
  const clients = () => [{ id: "arke", label: "Arke in Studio" }, ...host.clients()
    .filter(c => c.expiresAt === null || c.expiresAt > Date.now())
    .map(c => ({ id: c.id, label: c.name + " · " + c.kind + " · " + c.id.slice(0, 8) }))];
  const audience = (client: string): ToolAudience => client === "arke" ? "arke" : `agent:${client}`;
  const grants = registry.toolGrants;
  if (change) {
    const client = clients().find(c => c.id === change.client);
    if (!client || !host.ready()) return stale;
    const target = audience(change.client);
    if (!change.allow) grants.revoke(store, target, name);
    else {
      const current = async () => (await registry.enabledPack(id, revision))?.digest === pack.digest;
      const detail = [store.getBundle().meta.name, id + "/" + tool.id + " · " + pack.manifest.version, rule,
        "Studio checks saved chapters locally and shares a short result with this assistant.",
        "Applies to new sessions while this world stays open. No ability to edit or spend."].join("\n\n");
      if (!await host.confirm("Allow check", "Allow " + client.label + " to use this check?", detail))
        return { status: "cancelled" };
      if (!await current() || !host.ready() || !clients().some(c => c.id === client.id)) return stale;
      grants.allow(store, target, { packageId: id, tool, version: pack.manifest.version, current });
    }
  }
  return { status: "tool-access", name, rule, clients: clients().map(client => ({
    ...client, allowed: grants.lease(store, audience(client.id)).list().some(item => item.name === name),
  })) };
}
