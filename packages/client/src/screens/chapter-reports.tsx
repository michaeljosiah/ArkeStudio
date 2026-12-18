import { useLayoutEffect, useRef, useState, type MutableRefObject } from "react";
import { nextChapterSave, type ChapterSaved } from "../lib/chapter-saved.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { useStoreSelector } from "../lib/store.js";
import { ReportMenu, reportItems } from "./selection-reports.js";

export type ChapterWatch = MutableRefObject<ReturnType<typeof nextChapterSave> | null>;
type Subject = { worldId: string; productionId: string; chapterId: string; file: string;
  body: string; hash: string; ready: boolean; watch: ChapterWatch };

export function ChapterReports(props: Subject) {
  const catalogue = useStoreSelector(s => s.state?.app.extensions);
  const manage = typeof window !== "undefined" && !isRemoteSession() ? window.arke?.extensions : undefined;
  const items = reportItems(catalogue, "production");
  if (!catalogue || !manage || !items.length) return null;
  return <ChapterActions key={[catalogue.revision, props.worldId, props.productionId, props.chapterId].join("/")}
    {...props} manage={manage} items={items} />;
}

function ChapterActions({ worldId, productionId, chapterId, file, hash, body, ready, watch, manage, items }:
  Subject & { manage: NonNullable<NonNullable<Window["arke"]>["extensions"]>; items: ReturnType<typeof reportItems> }) {
  const [armed, setArmed] = useState(false);
  const [trigger, setTrigger] = useState<{ key: string; event: ChapterSaved } | null>(null);
  const current = useRef({ ready, hash });
  useLayoutEffect(() => {
    current.current = { ready, hash };
    if (!ready || trigger && trigger.event.revision !== hash) setTrigger(null);
  }, [hash, ready, trigger]);
  useLayoutEffect(() => () => {
    watch.current?.cancel();
    watch.current = null;
  }, [watch]);

  const arm = (key: string) => {
    watch.current?.cancel();
    setTrigger(null);
    setArmed(true);
    watch.current = nextChapterSave({ worldId, productionId, file, chapterId, hash }, event => {
      setArmed(false);
      watch.current = null;
      if (current.current.ready && current.current.hash === event.revision) setTrigger({ key, event });
    });
  };
  const selected = body.replace(/\r\n?/g, "\n");
  return <div className="fy-ch__band" data-testid="chapter-reports">
    {armed ? <>
      <span>Review the next saved revision before running the report again.</span>
      <button className="fy-selbar__btn" type="button" onClick={() => {
        watch.current?.cancel(); watch.current = null; setArmed(false);
      }}>Cancel refresh</button>
    </> : !ready ? <span>Reports are available after saving.</span>
      : !selected.trim() || new TextEncoder().encode(selected).length > 32768
        ? <span>For a chapter report, save 1–32,768 bytes or select a shorter passage.</span>
        : <ReportMenu key={hash} passage={{ worldId, productionId, chapterId, hash, start: 0, end: selected.length }}
            selected={selected} items={items} manage={manage} arm={arm}
            refresh={trigger?.event.revision === hash ? trigger.key : undefined} />}
  </div>;
}
