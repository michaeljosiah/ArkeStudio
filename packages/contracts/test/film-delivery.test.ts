import assert from "node:assert/strict";
import { it } from "node:test";
import { FilmDeliveryReviewSchema, filmDeliveryOptions, sameFilmDeliveryOptions } from "../src/film-delivery.js";

it("compares normalized settings that affect the delivered file or its sidecar", () => {
  const settings = (mode: "none" | "burn-in" | "sidecar", sidecar?: "srt" | "vtt") => filmDeliveryOptions("master", {
    trackId: "tr_captions", mode, ...(sidecar ? { sidecar } : {}),
  });
  assert.deepEqual(settings("none", "vtt"), filmDeliveryOptions("master"));
  assert.ok(sameFilmDeliveryOptions(settings("burn-in", "srt"), settings("burn-in", "vtt")));
  assert.ok(sameFilmDeliveryOptions(settings("sidecar"), settings("sidecar", "srt")));
  assert.equal(sameFilmDeliveryOptions(settings("sidecar", "srt"), settings("sidecar", "vtt")), false);
  assert.equal(sameFilmDeliveryOptions(filmDeliveryOptions("master"), filmDeliveryOptions("master", undefined, 25)), false);
  assert.ok(FilmDeliveryReviewSchema.safeParse({ timelineRevision: null, options: settings("sidecar", "vtt") }).success);
});
