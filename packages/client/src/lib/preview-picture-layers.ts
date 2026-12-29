import type { VisiblePicture } from "@arke-studio/contracts";
import { pictureSeekSec, type PlaybackSpan } from "./cut-playback.js";
import { mediaUrl } from "./media.js";
import { onMediaReady, syncMediaElement } from "./playback-engine.js";

type PictureElement = HTMLImageElement | HTMLVideoElement | HTMLSpanElement;

/** The unmaterialised song still supplies a single source per span. */
function spanPictures(span: PlaybackSpan | null): VisiblePicture[] {
  if (!span) return [];
  if (span.layers) return span.layers;
  return span.path === null ? [] : [
    { layer: 0, path: span.path, sourceSec: span.mediaInSec, label: span.label, still: span.still ?? false },
  ];
}

function release(element: PictureElement): void {
  if (element.tagName === "VIDEO") {
    const video = element as HTMLVideoElement;
    onMediaReady(video, () => {});
    video.pause();
    video.removeAttribute("src");
    video.load?.();
  }
  element.remove();
}

/** Keep each decoder on its layer, including while another picture covers part of it. */
export class PreviewPictureLayers {
  private elements = new Map<number, PictureElement>();
  private span: PlaybackSpan | null = null;
  private pictures: VisiblePicture[] = [];
  private warning: HTMLSpanElement | null = null;

  constructor(private host: HTMLElement, private retainedUrl?: (path: string) => string | null) {}

  /** The transport can keep time while a decoder is still loading. */
  showing(at: number, tolerance: number) {
    const span = this.span;
    return !!span && this.pictures.length > 0 && this.pictures.every(picture => {
      const element = this.elements.get(picture.layer);
      if (!element || element.hidden || !picture.path) return false;
      if (picture.still) return (element as HTMLImageElement).naturalWidth > 0;
      const video = element as HTMLVideoElement;
      return !video.paused && !video.error && !video.seeking && video.readyState >= 2 &&
        Math.abs(video.currentTime - (picture.sourceSec + at - span.startSec)) <= tolerance;
    });
  }

  // SPEC-069 R-18. A file can disappear after planning. Even a covered picture
  // must report the failure, without interrupting the Cut's clock or sound.
  private reportMissing(): void {
    const missing = this.pictures.find(picture => this.elements.get(picture.layer)?.hidden);
    if (!missing) {
      this.warning?.remove();
      this.warning = null;
      return;
    }
    if (!this.warning) {
      this.warning = this.host.ownerDocument.createElement("span");
      this.warning.className = "fy-cutviewer__missing";
      this.warning.setAttribute("role", "status");
      this.host.append(this.warning);
    }
    const label = missing.label ? ` · ${missing.label}` : "";
    const message = `Picture unavailable${label}. Check the source file.`;
    if (this.warning.textContent !== message) this.warning.textContent = message;
  }

  paint(span: PlaybackSpan | null, slug: string | undefined, pictureClass: string, at: number, playing: boolean,
    nowMs: number, discontinuity: number | undefined, ready: () => void): void {
    const changed = this.span !== span;
    if (changed) {
      this.span = span;
      const pictures = spanPictures(span);
      // A slate behind an insert still shows through its matte. The existing empty viewer
      // owns a slate when it is the only thing on screen.
      this.pictures = pictures.filter(picture => picture.path !== null || (pictures.length > 1 && picture.label !== ""));
      const wanted = new Set(this.pictures.map(picture => picture.layer));
      for (const [layer, element] of this.elements) {
        if (!wanted.has(layer)) { release(element); this.elements.delete(layer); }
      }
    }
    if (!span || (!slug && !this.retainedUrl)) return this.reportMissing();
    for (const [index, picture] of this.pictures.entries()) {
      const tag = picture.path === null ? "span" : picture.still ? "img" : "video";
      let element = this.elements.get(picture.layer);
      if (element?.localName !== tag) {
        if (element) release(element);
        element = this.host.ownerDocument.createElement(tag);
        if (tag !== "span") {
          const media = element;
          const showFailure = (failed: boolean) => {
            if (this.elements.get(picture.layer) !== media || media.hidden === failed) return;
            media.hidden = failed;
            this.reportMissing();
          };
          media.addEventListener("error", () => showFailure(true));
          media.addEventListener(tag === "img" ? "load" : "loadeddata", () => showFailure(false));
        }
        if (tag === "img") (element as HTMLImageElement).alt = "";
        if (tag === "video") {
          const video = element as HTMLVideoElement;
          video.muted = true;
          video.playsInline = true;
        }
        this.elements.set(picture.layer, element);
      }
      const next = this.host.children.item(index);
      if (next !== element) this.host.insertBefore(element, next);
      if (picture.path === null) {
        element.className = "fy-cutviewer__empty";
        if (element.textContent !== picture.label) element.textContent = picture.label;
        continue;
      }
      if (element.className !== pictureClass) element.className = pictureClass;
      // A missing retained copy must never fall back to today's source.
      const src = this.retainedUrl ? this.retainedUrl(picture.path) : mediaUrl(slug!, picture.path);
      if (!src) { release(element); this.elements.delete(picture.layer); continue; }
      if (picture.still) {
        if (element.getAttribute("src") !== src) {
          element.hidden = false;
          element.setAttribute("src", src);
        }
      } else {
        const video = element as HTMLVideoElement;
        if (video.hidden && video.src !== src) video.hidden = false;
        onMediaReady(video, ready);
        const targetSec = pictureSeekSec(picture.sourceSec + Math.max(0, at - span.startSec),
          picture.sourceSec + (span.endSec - span.startSec));
        syncMediaElement(video, { src, targetSec, playing, nowMs, discontinuity });
      }
    }
    if (changed) this.reportMissing();
  }

  destroy(): void {
    this.warning?.remove();
    for (const element of this.elements.values()) release(element);
    this.elements.clear();
  }
}
