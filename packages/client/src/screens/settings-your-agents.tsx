// Settings › Your agents: the person's own agent clients, paired with the Studio (SPEC-067 R-8,
// design turn 289). Remote access's sibling, in its grammar: the same host bridge, polled, the
// same FactRow rows and sections.
import { useEffect, useRef, useState } from "react";
import {
  AGENT_BUNDLE_READY, AGENT_CLIENT_ROWS, RemotePairingDurationSchema,
  type AgentAccessCommand, type AgentAccessReply, type AgentAccessStatus, type AgentClientKind, type AgentConnectId,
} from "@arke-studio/contracts";
import { FactRow } from "./settings-providers.js";
import { Button, Select, Switch } from "../components/ui.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { OnYourPC } from "../components/on-your-pc.js";

export const AGENT_GUIDE_URL = "https://github.com/michaeljosiah/ArkeStudio/blob/main/docs/agents/README.md";

// Turn 289 rule 2: the page's only prose, a stated exception to turn 137's labels-only rule.
const LEAD = "Use Arke from your own AI agent. MCP is the standard way AI apps use other apps.";
// The third point stays true with Approve without asking on (SPEC-067 R-25b): it names what the
// switch lets through and what never goes through without a question, as the note under the
// paired agents does.
const POINTS = [
  ["Read", "Your characters, canon, scenes and productions."],
  ["Make", "Writing, shots, pictures, voices and video."],
  ["You decide", "Every change and every cost asks you first. Approve without asking lets an agent’s changes and free generation through. Anything that spends, removes, exports, installs, opens a file chooser or clones a voice always asks."],
] as const;

export function SettingsYourAgentsScreen() {
  // Pairing is the owner's, on the PC (R-35): a phone sees where to do it and nothing it could press.
  if (isRemoteSession()) return <div className="fy-set fy-set--general remote-access your-agents" data-screen="settings-your-agents">
    <h1 className="fy-pane__name">Your agents</h1>
    <OnYourPC>pairing and your agents</OnYourPC>
  </div>;
  return <HostYourAgents />;
}

/** `2 min ago`, `yesterday`: the paired rows' data line as turn 289 draws it. */
export function lastUsed(at: number | null, now = Date.now()): string {
  if (at === null) return "not used yet";
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "last used just now";
  if (minutes < 60) return `last used ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `last used ${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "last used yesterday";
  if (days < 7) return `last used ${days} days ago`;
  return `last used ${dayMonth(at)}`;
}
const dayMonth = (at: number) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });

// Connected means paired, as frame 289c draws it: the bridge opens a connection for each request,
// so an open socket lasts milliseconds and would leave a working agent reading "not connected".
function rowState(status: AgentAccessStatus, kind: AgentClientKind): string {
  if (status.clients.some(client => client.kind === kind)) return "connected";
  if (status.pending.some(request => request.kind === kind)) return "waiting";
  return "not connected";
}

function HostYourAgents() {
  const bridge = typeof window === "undefined" ? undefined : window.arke?.agentAccess;
  const [status, setStatus] = useState<AgentAccessStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState(false);
  const fields = useRef(new Map<string, HTMLInputElement>());
  useEffect(() => {
    if (copied === null) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    if (!bridge) return;
    let live = true;
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try { const reply = await bridge({ kind: "status" }); if (live) setStatus(reply.status); }
      catch { if (live) setError("Agent settings are unavailable while Studio is starting."); }
      finally { pending = false; }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => { live = false; clearInterval(timer); };
  }, [bridge]);
  const command = async (input: AgentAccessCommand) => {
    if (!bridge) return;
    setBusy(true); setError("");
    try { const reply: AgentAccessReply = await bridge(input); setStatus(reply.status); }
    catch { setError("Studio could not complete that action. Try again."); }
    finally { setBusy(false); }
  };
  /*
   * The host copies first, as Remote access copies its address: the desktop window's permission
   * handler answers no to everything but the microphone, and Chromium routes the async clipboard
   * through it. The field's own selection is the fallback; a copy of the selected read-only field
   * is an edit command, which the press itself authorises. Copied shows only once one of them wrote.
   */
  const copy = async (id: AgentConnectId) => {
    setCopied(null); setError("");
    try { if ((await bridge!({ kind: "copy", connect: id })).copied) { setCopied(id); return; } } catch { /* fall back to the field */ }
    const field = fields.current.get(id);
    field?.select();
    let wrote = false;
    try { wrote = document.execCommand("copy"); } catch { wrote = false; }
    if (wrote) setCopied(id); else setError("Studio could not copy that line. Select it and copy it.");
  };
  if (!bridge) return <div className="fy-set fy-set--general remote-access your-agents" data-screen="settings-your-agents">
    <h1 className="fy-pane__name">Your agents</h1>
    <p>Pair and manage your agents in Studio on your PC.</p>
  </div>;
  if (status?.disabled) return <div className="fy-set fy-set--general remote-access your-agents" data-screen="settings-your-agents">
    <h1 className="fy-pane__name">Your agents</h1>
    <p>{status.reason}</p>
  </div>;
  // Open until the first agent is paired, then folded into the Guide row (turn 289 rule 2), so the
  // page a paired person returns to is the list and keeps its height.
  const folded = (status?.clients.length ?? 0) > 0;
  return <div className="fy-set fy-set--general remote-access your-agents" data-screen="settings-your-agents">
    <h1 className="fy-pane__name">Your agents</h1>
    {(!folded || unfolded) && <div className="your-agents__intro" id="your-agents-intro">
      <p className="your-agents__lead">{LEAD}</p>
      <div className="your-agents__points">{POINTS.map(([head, line]) =>
        <div className="your-agents__point" key={head}><strong>{head}</strong><span>{line}</span></div>)}</div>
    </div>}
    {(error || status?.reason) && <p role="alert">{error || status?.reason}</p>}
    {status && <>
      {/* Claude Desktop connects only through its .mcpb bundle (SPEC-067 R-53), which is not built yet: until it
          is, the row stays off the page rather than showing a press that can do nothing. */}
      {AGENT_CLIENT_ROWS.filter(row => row.connect !== null || AGENT_BUNDLE_READY).map(row => <FactRow key={row.kind} what={row.label}>
        {row.connect === null
          ? <div className="fy-default"><Button title="Opens Claude Desktop’s extension installer">Get the bundle</Button></div>
          : <ConnectLine command={status.command} client={row.label} id={row.connect} copied={copied === row.connect}
            field={element => { if (element) fields.current.set(row.connect!, element); else fields.current.delete(row.connect!); }}
            onCopy={() => void copy(row.connect!)} />}
        <span className="fy-fact__state">{rowState(status, row.kind)}</span>
      </FactRow>)}
      <FactRow what="Guide">
        {folded && <button type="button" className="fy-fact__link" aria-expanded={unfolded} aria-controls={unfolded ? "your-agents-intro" : undefined}
          onClick={() => setUnfolded(open => !open)}>What connecting does</button>}
        <a className="fy-fact__link" href={AGENT_GUIDE_URL} target="_blank" rel="noreferrer">Agent guide ↗</a>
      </FactRow>
      <FactRow what="Remember agents">
        <Select wrapClassName="fy-default" label="Remember approved agents for" value={status.pairingDuration} disabled={busy}
          onChange={event => void command({ kind: "duration", duration: RemotePairingDurationSchema.parse(
            event.target.value === "never" ? "never" : Number(event.target.value)) })}>
          <option value={30}>30 days</option><option value={90}>90 days</option>
          <option value={120}>120 days</option><option value="never">Never</option>
        </Select>
        <span className="fy-fact__state">new approvals</span>
      </FactRow>
      {status.pending.length > 0 && <section><h2>Waiting for approval</h2>{status.pending.map(request => <div className="remote-access__row" key={request.id}>
        <span>{request.user ? `${request.name} · ${request.user}` : request.name}</span>
        <strong className="remote-access__code">{request.code}</strong>
        <Button variant="primary" disabled={busy} title="Check the code matches your terminal"
          onClick={() => void command({ kind: "approve", id: request.id })}>Approve {request.name}</Button>
        <Button disabled={busy} onClick={() => void command({ kind: "reject", id: request.id })}>Reject</Button>
      </div>)}</section>}
      <section><h2>Paired agents</h2>{status.clients.length === 0 ? <p>No paired agents.</p> : <>
        {status.clients.map(client => <div className="remote-access__row" key={client.id}>
          <span>{client.name} · {lastUsed(client.lastUsedAt)} · {client.expiresAt === null ? "never expires" : `until ${dayMonth(client.expiresAt)}`}</span>
          {/* SPEC-067 R-25b, the owner's ask of 2026-12-16: a standing approval asked again after every restart was the friction. */}
          <div className="your-agents__approve">
            <Switch label={`Approve ${client.name}’s cards without asking`} checked={client.approveWithoutAsking} disabled={busy}
              onChange={on => void command({ kind: "approve-without-asking", id: client.id, on })} />
            <span aria-hidden="true">Approve without asking</span>
          </div>
          <Button disabled={busy} onClick={() => void command({ kind: "revoke", id: client.id })}>Revoke {client.name}</Button>
        </div>)}
        {/* On by default, every card (the owner, 2026-12-19: "I want to get rid of that whole process"). */}
        <p className="fy-set__note">Approve without asking: every card that agent prepares, in every world, including anything that spends, removes or exports. On for every agent until you turn it off.</p>
        <Button disabled={busy} title="Closes every agent’s connection" onClick={() => void command({ kind: "revoke-all" })}>Revoke all</Button>
      </>}</section>
      {/* Recent decisions (turn 289 rule 6) joins once something records decisions: nothing does
          until SPEC-067 slice 2, and a section that could only ever be empty is not drawn. */}
    </>}
  </div>;
}

/** The command as a read-only mono field and Copy, together the 300px control. No secret rides on it. */
function ConnectLine({ command, client, id, copied, field, onCopy }: {
  /** `arke`, or `arke-dev` in the development build, whose command pairs with its own Studio. */
  command: string; client: string; id: string; copied: boolean; field: (element: HTMLInputElement | null) => void; onCopy: () => void;
}) {
  return <div className="fy-default your-agents__connect">
    <input ref={field} className="fy-fact__input" readOnly aria-label={`${client} connect line`} value={`${command} connect ${id}`} />
    <Button size="sm" title={`Copies ${command} connect ${id}`} onClick={onCopy}>{copied ? "Copied" : "Copy"}</Button>
    <span role="status" className="fy-sr-only">{copied ? "Copied" : ""}</span>
  </div>;
}
