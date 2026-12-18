import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ExtensionCatalogue, ReportCommand } from "@arke-studio/contracts";
import { usePopover } from "../components/menu.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { useStoreSelector } from "../lib/store.js";
import { setShortcut, shortcutEnabled } from "../lib/report-shortcut.js";

type Passage = Pick<ReportCommand, "productionId" | "worldId" | "chapterId" | "hash" | "start" | "end">;
type Manage = NonNullable<Window["arke"]>["extensions"];
export function ReportShortcut() {
  const [enabled, setEnabled] = useState(shortcutEnabled);
  return <label><input type="checkbox" checked={enabled} onChange={e => {
    setEnabled(setShortcut(e.currentTarget.checked));
  }} /> Open selection reports with Alt+Shift+R</label>;
}

// Source mode gives exact offsets. A rich editor can re-serialise Markdown.
// Only offer the action when its text maps unambiguously back to the file.
export function passageOffset(body: string, selected: string, start?: number): number | null {
  if (!selected || selected.length > 32768) return null;
  if (start !== undefined) return start >= 0 && body.startsWith(selected, start) ? start : null;
  const pos = body.indexOf(selected);
  return pos < 0 || body.indexOf(selected, pos + 1) !== -1 ? null : pos;
}

export function reportItems(catalogue?: ExtensionCatalogue, slot: "chapter.selection" | "production" = "chapter.selection") {
  if (catalogue?.status !== "ready") return [];
  return catalogue.packages.flatMap(pack => "enabled" in pack && pack.enabled
    ? (pack.reports ?? []).filter(report => slot === "chapter.selection" || report.chapter).map(report => ({
      key: pack.id + "/" + report.id, title: report.title, afterSave: report.chapter === "ask-after-save",
      id: pack.id, report: report.id, revision: pack.revision })) : []);
}

export function PassageReports({ body, selected, offset, ...subject }: Omit<Passage, "start" | "end"> & {
  body: string; selected: string; offset?: number;
}) {
  const catalogue = useStoreSelector(s => s.state?.app.extensions);
  const manage = typeof window !== "undefined" && !isRemoteSession() ? window.arke?.extensions : undefined;
  if (!manage || !catalogue) return null;
  const items = reportItems(catalogue);
  if (!items.length) return null;
  const start = passageOffset(body.replace(/\r\n?/g, "\n"), selected, offset);
  if (start === null || new TextEncoder().encode(selected).length > 32768) return null;
  const end = start + selected.length;
  return <ReportMenu key={[catalogue.revision, subject.worldId, subject.productionId, subject.chapterId,
    subject.hash, start, end].join("/")} passage={{ ...subject, start, end }} selected={selected} items={items} manage={manage} />;
}

export function ReportMenu({ passage, selected, items, manage, arm, refresh }: {
  arm?: (key: string) => void;
  refresh?: string;
  passage: Passage; selected: string; items: ReturnType<typeof reportItems>; manage: NonNullable<Manage>;
}) {
  const pop = usePopover();
  const active = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [repeat, setRepeat] = useState("");
  const cancel = () => {
    const request = active.current;
    active.current = null;
    if (request) void manage({ kind: "cancel-report", request }).catch(() => {});
  };
  useLayoutEffect(() => cancel, [manage]);
  useEffect(() => {
    if (pop.open) pop.panel.current?.querySelector("button")?.focus();
  }, [pop.open]);
  useEffect(() => {
    if (arm || !shortcutEnabled()) return;
    function shortcut(event: KeyboardEvent) {
      if (!event.defaultPrevented && event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey &&
          event.code === "KeyR" && !event.repeat && !document.querySelector("dialog[open]")) {
        event.preventDefault();
        pop.press.current?.click();
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [pop.press, arm]);

  async function run(item: typeof items[number]) {
    if (active.current) return;
    const request = crypto.randomUUID();
    active.current = request;
    setBusy(true);
    setResult("");
    setRepeat("");
    pop.close(false);
    try {
      const reply = await manage({ kind: "run-report", ...passage, request, id: item.id, slot: arm ? "production" : "chapter.selection",
        revision: item.revision, report: item.report });
      if (active.current !== request) return;
      if (reply.status === "report") setResult(item.key + "\n" + reply.text);
      if (reply.status === "report" && item.afterSave) setRepeat(item.key);
      if (reply.status === "failed") setResult(reply.reason);
    } catch {
      if (active.current === request) setResult("Could not run the report. Check Extensions.");
    } finally {
      if (active.current === request) { active.current = null; setBusy(false); }
    }
  }

  const refreshed = useRef(false);
  useEffect(() => {
    const item = items.find(row => row.key === refresh && row.afterSave);
    if (!item || refreshed.current) return;
    const timer = setTimeout(() => { refreshed.current = true; void run(item); }, 0);
    return () => clearTimeout(timer);
  }, [refresh, items]);

  const actions = [
    { key: "studio/length", title: arm ? "Chapter length" : "Selection length", press: () => {
      pop.close(false);
      setResult(Array.from(selected).length + " characters · " + new TextEncoder().encode(selected).length + " bytes");
    } },
    ...items.map(item => ({ ...item, press: () => void run(item) })),
  ];
  return <span className="fy-ab__tool" onMouseDown={event => event.preventDefault()}>
    {busy
      ? <button className="fy-selbar__btn" type="button" onClick={() => { cancel(); setBusy(false); }}>Cancel report</button>
      : <button ref={pop.press} className="fy-selbar__btn" type="button" aria-expanded={pop.open} aria-haspopup="menu"
          data-testid={arm ? "production-reports" : "selection-reports"}
          onClick={() => { setResult(""); setRepeat(""); pop.setOpen(!pop.open); }}>{arm ? "Chapter reports" : "Reports"}</button>}
    {pop.open && <div ref={pop.panel} role="menu" aria-label={arm ? "Chapter reports" : "Selection reports"} onKeyDown={pop.onKey}
      className={"fy-ab__menu fy-ab__toolmenu" + (arm ? "" : " fy-ab__toolmenu--end")}>
      {actions.map(action => <button className="fy-ab__menu-opt" key={action.key} type="button"
        role="menuitem" onClick={action.press}>
        <span className="fy-ab__menu-label">{action.title}</span>
        <span className="fy-ab__menu-meta">{action.key}</span>
      </button>)}
    </div>}
    {result && <div className={"fy-ab__menu" + (arm ? "" : " fy-ab__toolmenu--end")} data-testid="selection-report-result">
      <div role="status" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: "30vh", overflow: "auto" }}>{result}</div>
      {arm && repeat && <button type="button" className="fy-selbar__btn" onClick={() => arm(repeat)}>Ask again after next save</button>}
      <button type="button" className="fy-selbar__btn" onClick={() => setResult("")}>Dismiss</button>
    </div>}
  </span>;
}
