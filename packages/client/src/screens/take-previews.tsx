import { useEffect, useState } from "react";
import { takeMediaInputs, type TakeInput, type TakeRequest } from "@arke-studio/contracts";
import { verifiedReviewBlob } from "../lib/review-media.js";

type Preview = { url: string; ready: boolean } | "failed";

async function readInput(source: string | null, input: TakeInput, signal: AbortSignal) {
  if (!source) return null;
  const response = await fetch(source, { signal, cache: "no-store", redirect: "error" });
  if (!response.ok) { await response.body?.cancel(); return null; }
  const type = response.headers.get("content-type")?.split(";")[0] ?? "application/octet-stream";
  return verifiedReviewBlob(new Uint8Array(await response.arrayBuffer()), type, input.digest, signal);
}

/** SPEC-069 R-28–30. Verify one local input at a time. Refresh discards the
 * entire inspection, including its bytes, even if a path is reused. */
export function useTakePreviews(score: TakeRequest | null, urlFor: (path: string) => string | null) {
  const [files, setFiles] = useState(() => new Map<TakeInput, Preview>());
  useEffect(() => {
    setFiles(new Map());
    if (!score) return;
    const controller = new AbortController();
    const urls: string[] = [];
    const load = async () => {
      for (const input of takeMediaInputs(score)) {
        if (controller.signal.aborted) return;
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
        const blob = await readInput(urlFor(input.bindings[0]!.path), input, signal).catch(() => null);
        if (controller.signal.aborted) return;
        const url = blob && URL.createObjectURL(blob);
        if (url) urls.push(url);
        setFiles(previous => new Map(previous).set(input, url ? { url, ready: false } : "failed"));
      }
    };
    void load();
    return () => { controller.abort(); urls.forEach(url => URL.revokeObjectURL(url)); };
    // Capture the URL resolver for this inspection. Inline resolvers change
    // on player updates, which must not restart a voice being auditioned.
  }, [score]);

  const ready = (input: TakeInput) => {
    const file = files.get(input);
    return file && file !== "failed" && file.ready;
  };
  function media(input: TakeInput) {
    const file = files.get(input);
    if (!file) return <p role="status">Checking {input.name}…</p>;
    if (file === "failed") return <p role="alert">Cannot verify {input.name}. Check the source file and refresh the Take Score.</p>;
    const mark = (ok: boolean) => setFiles(previous => {
      const current = previous.get(input);
      if (!current || current === "failed" || current.url !== file.url || (ok && current.ready)) return previous;
      return new Map(previous).set(input, ok ? { ...file, ready: true } : "failed");
    });
    if (input.bindings[0]?.role === "camera") return <video controls muted playsInline preload="auto" src={file.url}
      aria-label="Stage camera reference" style={{ maxWidth: "100%" }} onCanPlay={() => mark(true)} onError={() => mark(false)} />;
    return input.durationSec
      ? <audio controls preload="auto" src={file.url} onCanPlay={() => mark(true)} onError={() => mark(false)} />
      : <img src={file.url} alt={input.name} onLoad={() => mark(true)} onError={() => mark(false)} />;
  }
  return { media, ready: !!score && takeMediaInputs(score).every(ready) };
}
