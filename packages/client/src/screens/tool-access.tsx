import { useState } from "react";
import type { ToolAccess, ToolAccessCommand } from "@arke-studio/contracts";
import { Button } from "../components/ui.js";

export function ToolAccessControl({ command, manage }: {
  command: ToolAccessCommand;
  manage: NonNullable<NonNullable<Window["arke"]>["extensions"]>;
}) {
  const [access, show] = useState<ToolAccess>();
  const [busy, setBusy] = useState(false);
  const [message, say] = useState("");
  async function update(change?: ToolAccessCommand["change"]) {
    if (busy) return;
    setBusy(true);
    say("");
    try {
      const reply = await manage({ ...command, change });
      if (reply.status === "tool-access") {
        show(reply);
        if (change) say(change.allow ? "Allowed for new sessions." : "Access removed.");
      } else if (reply.status === "failed") {
        show(undefined);
        say(reply.reason);
      }
    } catch { say("Could not read access. Try again."); }
    finally { setBusy(false); }
  }
  return <div>
    <Button disabled={busy} onClick={() => void update()}>
      {access ? "Refresh access" : "Manage access"} · {command.tool}
    </Button>
    {access && <>
      <p>{access.rule} <code>{access.name}</code></p>
      <p>Allow new sessions to check saved chapters in this world. Closing the world or refreshing the pack library clears access.</p>
      <ul>{access.clients.map(client => <li key={client.id}>
        {client.label} · {client.allowed ? "Allowed" : "Off"}{" "}
        <Button disabled={busy} aria-label={(client.allowed ? "Revoke for " : "Allow for ") + client.label}
          onClick={() => void update({ client: client.id, allow: !client.allowed })}>
          {client.allowed ? "Revoke" : "Allow"}
        </Button>
      </li>)}</ul>
    </>}
    <p role="status">{message}</p>
  </div>;
}
