import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AnimaticRange } from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import { reviewMediaHash } from "../lib/review-media.js";

type Sound = AnimaticRange["sources"][number];
type Check = { artifactId: string; hash: string };

// A filed artifact can have a short hash. Play the checked bytes and send
// their full identity so the coordinator can check the file once more.
async function loadSound(url: string | null, expected: string | null, signal: AbortSignal) {
  if (!url || !expected || !/^sha256:[a-f0-9]{8,64}$/.test(expected)) return null;
  const response = await fetch(url, { cache: "no-store", redirect: "error", signal });
  if (!response.ok) { await response.body?.cancel(); return null; }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const hash = await reviewMediaHash(bytes, signal);
  if (!bytes.length || !hash.startsWith(expected)) return null;
  const type = response.headers.get("content-type")?.split(";")[0] ?? "application/octet-stream";
  return { hash, blob: new Blob([bytes], { type }) };
}

export function Audition({ hash, url, label, children, startOnLoad }: {
  startOnLoad?: boolean;
  hash: string | null; url: string | null; label: string; children: (heard: string | null) => ReactNode;
}) {
  const [file, setFile] = useState<{ src: string; hash: string } | "failed" | null>(null);
  const [complete, setComplete] = useState(false);
  const listening = useRef(false);
  const player = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const audio = player.current;
    return () => { audio?.pause(); };
  }, [file]);
  useEffect(() => {
    const controller = new AbortController();
    let src: string | undefined;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
    void loadSound(url, hash, signal).catch(() => null).then(result => {
      if (controller.signal.aborted) return;
      if (!result) { setFile("failed"); return; }
      src = URL.createObjectURL(result.blob);
      setFile({ src, hash: result.hash });
    });
    return () => { controller.abort(); if (src) URL.revokeObjectURL(src); };
  }, [url, hash]);

  if (!file) return <p role="status">Checking sound…</p>;
  if (file === "failed") return <p role="alert">Cannot verify or play this sound. Check the source file.</p>;
  const interrupt = () => { listening.current = false; setComplete(false); };
  return <>
    <audio ref={player} controls autoPlay={startOnLoad} aria-label={label} src={file.src}
      onPlay={({ currentTarget: audio }) => {
        setComplete(false);
        if (audio.currentTime <= .01) listening.current = !audio.muted && audio.volume > 0 && audio.playbackRate === 1;
      }}
      onSeeking={({ currentTarget }) => { if (currentTarget.currentTime > 0) interrupt(); }}
      onRateChange={interrupt}
      onVolumeChange={({ currentTarget }) => { if (currentTarget.muted || !currentTarget.volume) interrupt(); }}
      onError={() => setFile("failed")}
      onEnded={({ currentTarget: audio }) => {
        const { played, duration } = audio;
        setComplete(listening.current && audio.ended && !audio.muted && audio.volume > 0 && duration > 0 &&
          played.length === 1 && played.start(0) <= .01 && played.end(0) >= duration - .01);
      }} />
    {children(complete ? file.hash : null)}
  </>;
}

export type Listening = { active: string; listen: (id: string) => void; hold: string };

export function SoundApproval({ sources, range, urlFor, onSeek, approve, disabled, busy, hold, active, listen }: Listening & {
  sources: readonly Sound[]; range: AnimaticRange; urlFor: (path: string) => string | null;
  onSeek: (seconds: number) => void; approve: (checked: Check[]) => void; disabled: boolean; busy: boolean;
}) {
  const [answers, answer] = useState(() => new Map<string, string | null>());
  const checked = sources.flatMap(({ id }) => {
    const hash = answers.get(id);
    return hash ? [{ artifactId: id, hash }] : [];
  });
  return <>
    {!!sources.length && <fieldset disabled={busy || !!hold}>
      <legend>Check separated sound</legend>
      <p>{hold || "Play each recording alone from start to finish without skipping or muting. Listen for words left behind."}</p>
      {sources.map(source => {
        const cue = range.plan.audio.find(item => item.clipId && range.cues[item.clipId]?.sourceId === source.id)!;
        const frame = range.startFrame + Math.round(cue.startSec * range.plan.frameRate);
        const result = answers.get(source.id);
        const decide = (hash: string | null) => {
          answer(new Map(answers).set(source.id, hash));
          listen("");
        };
        return <div key={source.id}>
          <strong>{source.separated === "room" ? "Room tone" : "Effects"} · {range.cues[cue.clipId!]!.label}</strong>
          <Button size="sm" variant="ghost" onClick={() => onSeek(frame / range.plan.frameRate)}>Go to Cut frame {frame}</Button>
          {!hold && active === source.id ? <>
            <Audition key={urlFor(source.path)} label="Separated sound" hash={source.hash} url={urlFor(source.path)}>
              {heard => <>
                <Button size="sm" disabled={!heard} onClick={() => decide(heard)}>No speech heard</Button>
                <Button size="sm" variant="ghost" onClick={() => decide(null)}>I hear speech</Button>
              </>}
            </Audition>
            <Button size="sm" variant="ghost" onClick={() => listen("")}>Close audition</Button>
          </> : <>
            {result === null ? <p role="alert">Speech heard. Mute the track or remove this sound from the Cut.</p>
              : result && <p>No speech heard.</p>}
            <Button size="sm" onClick={() => {
              const next = new Map(answers);
              next.delete(source.id);
              answer(next);
              listen(source.id);
            }}>{result === undefined ? "Listen alone" : "Listen again"}</Button>
          </>}
        </div>;
      })}
    </fieldset>}
    <Button size="sm" disabled={disabled || busy || checked.length !== sources.length}
      onClick={() => approve(checked)}>{busy ? "Saving…" : "Approve animatic"}</Button>
  </>;
}
