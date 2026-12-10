import { Script } from "node:vm";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { existsSync } from "node:fs";
import { describe, it } from "node:test";
import { appendFile, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { deriveProductionReadiness, productionExportFingerprint, storyIdentity, storyReplay, INTERACTIVE_PLAYER_SOURCE, migrateLegacyScene, RoutingSchema, type DomainEvent, type ProductionBundle, type Routing, type Take } from "@arke-studio/contracts";
import { Coordinator } from "../../src/coordinator.js";
import {
  appendTraversal,
  exportInteractive,
  exportInteractiveWithProgress,
  interactiveExportCompleted,
  interactiveFindings,
  proposeBranchCanon,
  saveRouting,
} from "../../src/productions/interactive.js";
import { ProposalManager } from "../../src/gate/proposals.js";
import { PackageWriter } from "../../src/productions/package-writer.js";
import { WorldLockedError } from "../../src/world/lock.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld, WORLD_ID } from "../world/helpers.js";
import { closeOnCleanup, tempDir } from "../tmp.js";

/**
 * Interactive video through the coordinator (epic 401): the routing record on the gate's own
 * version machinery, durable evidence, canon promotion with route provenance, and the export
 * package behind the findings gate. Test names carry the brief's IV-K/IV-E numbers.
 */

const CLOCK = () => "2026-08-01T12:00:00.000Z";

async function open() {
  const dir = await makeTempWorld();
  const store = await WorldStore.open(dir, { clock: CLOCK });
  closeOnCleanup(() => store.close());
  return { dir, store, bundle: store.getBundle() };
}

const ROUTING: Routing = {
  version: 1,
  start: "sc_i1",
  choices: [{ id: "ch_on", from: "sc_i1", label: "Go on", to: "sc_i2" }],
  endings: [{ sceneId: "sc_i2", title: "The end" }],
  excluded: [],
  groups: [],
};

function interactiveScene(id: string, number: number, shotId: string) {
  return {
    id,
    number,
    slug: id.replace(/^sc_/, ""),
    title: id,
    status: "accepted" as const,
    version: 1,
    shots: [{ id: shotId, number: 1, title: shotId, description: "a shot", durationSec: 5 }],
  };
}

function take(id: string, shotId: string): Take {
  return {
    id,
    coversShots: [shotId],
    kind: "clip",
    provider: "fal",
    model: "seedance-2.0",
    provenance: { canonRevision: 1, sheets: {} },
    references: [],
    params: {},
    cost: { estimatedMicroUsd: 1000, actualMicroUsd: null },
    dispatchedAt: CLOCK(),
    media: "clip.mp4",
  };
}

/** An interactive production over the fixture store: scenes, accepted footage, routing. */
async function interactiveProduction(
  dir: string,
  base: ProductionBundle,
  routing: Routing | null,
): Promise<ProductionBundle> {
  const takes = [take("tk_01J8E0000000000000000000I1", "sh_i1"), take("tk_01J8E0000000000000000000I2", "sh_i2")];
  for (const t of takes) {
    const takeDir = join(dir, "productions", base.meta.id, "takes", t.id);
    await mkdir(takeDir, { recursive: true });
    await writeFile(join(takeDir, "clip.mp4"), Buffer.from(`footage-of-${t.id}`));
  }
  return {
    ...base,
    meta: { ...base.meta, medium: "interactive-video", kind: "interactive" },
    scenes: [interactiveScene("sc_i1", 1, "sh_i1"), interactiveScene("sc_i2", 2, "sh_i2")],
    routing,
    takes,
    selections: {
      sh_i1: { acceptedTakeId: takes[0]!.id, trimInSec: 0 },
      sh_i2: { acceptedTakeId: takes[1]!.id, trimInSec: 0 },
    },
  };
}

describe("interactive video through the coordinator (epic 401)", () => {
  it("IV-K1: the routing record rides the gate's version machinery, and a condition never lands", async () => {
    const { dir, store, bundle } = await open();
    const production = bundle.productions[0]!;
    await saveRouting(store, production.meta.id, ROUTING);
    const raw = JSON.parse(
      await readFile(join(dir, "productions", production.meta.id, "routing.json"), "utf8"),
    ) as Routing;
    assert.equal(RoutingSchema.parse(raw).version, 1, "created at v1, stamped by the committer");
    await saveRouting(store, production.meta.id, {
      ...ROUTING,
      choices: [...ROUTING.choices, { id: "ch_back", from: "sc_i2", to: "sc_i1", label: "Back" }],
    });
    const bumped = JSON.parse(
      await readFile(join(dir, "productions", production.meta.id, "routing.json"), "utf8"),
    ) as Routing;
    assert.equal(bumped.version, 2, "every edit is a version, so history is addressable");

    await assert.rejects(
      () =>
        saveRouting(store, production.meta.id, {
          ...ROUTING,
          choices: [{ id: "ch_x", from: "sc_i1", to: "sc_i2", label: "x", condition: "gold > 3" }],
        }),
      /condition/,
      "the import boundary refuses state by name (IV-C1's rule, enforced here too)",
    );
  });

  it("IV-K2: evidence appends durably and sheds when the edge it names is retargeted", async () => {
    const { dir, store, bundle } = await open();
    const production = await interactiveProduction(dir, bundle.productions[0]!, ROUTING);
    await saveRouting(store, production.meta.id, ROUTING);
    await appendTraversal(store, production.meta.id, {
      ts: CLOCK(),
      routingVersion: 1,
      choiceId: "ch_on",
      from: "sc_i1",
      to: "sc_i2",
      route: ["sc_i1"],
    });
    const before = await interactiveFindings(store, production);
    assert.ok(!before.some((finding) => finding.kind === "untraversed-edge"), "the walked edge counts");
    const row = JSON.stringify({ts:CLOCK(),routingVersion:1,choiceId:"ch_on",from:"sc_i1",to:"sc_i2",route:["sc_i1"]}) + "\n";
    await store.ownedWrite(() => appendFile(join(dir,"productions",production.meta.id,"routing-evidence.jsonl"),row.repeat(3000)));
    const scanned = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
    assert.equal(scanned.routingTraversals?.length, 1, "a long preview history projects one qualifying row per current edge");
    assert.deepEqual(scanned.routingTraversals?.[0]?.route, [], "the audit route stays on disk instead of growing the client snapshot");
    const novel = { ...production, meta: { ...production.meta, kind: "visual-novel" as const }, routingTraversals: scanned.routingTraversals };
    assert.equal(deriveProductionReadiness(store.getBundle(), novel).checks.find(check => check.key === "routing")!.status, "ready");

    const retargeted = await interactiveProduction(dir, bundle.productions[0]!, {
      ...ROUTING,
      version: 2,
      start: "sc_i1",
      choices: [{ id: "ch_on", from: "sc_i1", label: "Go on", to: "sc_i1" }],
      endings: [],
    });
    const after = await interactiveFindings(store, retargeted);
    assert.ok(
      after.some((finding) => finding.kind === "untraversed-edge" && finding.choiceIds.includes("ch_on")),
      "the old traversal no longer describes the retargeted edge",
    );
    assert.equal(deriveProductionReadiness(store.getBundle(), { ...novel, routing: retargeted.routing }).checks.find(check => check.key === "routing")!.status, "missing");
    await saveRouting(store, production.meta.id, retargeted.routing!);
    assert.deepEqual(store.getBundle().productions.find(p=>p.meta.id === production.meta.id)!.routingTraversals, [], "retargeting sheds the entire old-edge history from the projection");
  });

  it("IV-K3: canon promotion is explicit, gated, and names the route it came from", async () => {
    const { dir, store, bundle } = await open();
    const gate = new ProposalManager(store);
    const production = bundle.productions[0]!;
    const { proposalId, canonId } = await proposeBranchCanon(store, gate, {
      productionId: production.meta.id,
      sceneId: "sc_i2",
      route: ["sc_i1", "sc_i2"],
      title: "The bell answered once",
      body: "On this route, the bell answered — and the harbour heard it.",
    });
    const staged = store.getBundle().proposals.find((entry) => entry.proposal.id === proposalId)?.proposal;
    assert.ok(staged !== undefined, "the promotion is a staged proposal like any other");
    assert.equal(staged.kind, "new-canon");
    assert.match(staged.summary, /sc_i2/, "the outcome scene is named where a reviewer reads");
    const draft = await readFile(join(dir, ".proposals", proposalId, "canon", `${canonId}.md`), "utf8");
    assert.match(draft, /sc_i1 → sc_i2/, "the route that reached the outcome is provenance");
    assert.match(draft, new RegExp(`Promoted from ${production.meta.id}`));
  });

  it("IV-E1: export refuses while a blocking finding stands, in the findings' own words", async () => {
    const { dir, store, bundle } = await open();
    const production = await interactiveProduction(dir, bundle.productions[0]!, ROUTING);
    // No traversal evidence yet: the untraversed edge blocks publication (brief §4).
    const progress: Extract<DomainEvent, { type: "export.progress" }>[] = [];
    const refused = await exportInteractiveWithProgress(store, production, CLOCK, { onProgress: event => { progress.push(event); } });
    assert.ok(!refused.ok);
    assert.ok(refused.blockers.some((blocker) => /ch_on.*never been traversed/.test(blocker)));
    assert.deepEqual(progress.map(event => event.status), ["running", "failed"]);
    assert.equal(progress.at(-1)!.output, null, "a refused native or chat package cannot prove delivery");
  });

  it("IV-E2/IV-E3: the package ships hashed media, an embedded player, and verifies itself", async () => {
    const { dir, store, bundle } = await open();
    const production = await interactiveProduction(dir, bundle.productions[0]!, ROUTING);
    await appendTraversal(store, production.meta.id, {
      ts: CLOCK(),
      routingVersion: 1,
      choiceId: "ch_on",
      from: "sc_i1",
      to: "sc_i2",
      route: ["sc_i1"],
    });
    const exportId = "iv_01J8F3K2QW9VZX4N7M0RTYB6HC";
    const result = await exportInteractive(store, production, CLOCK, { exportId });
    assert.ok(result.ok, `expected export, got ${result.ok ? "" : result.blockers.join("; ")}`);
    const manifest = JSON.parse(await readFile(join(dir, result.dir, "manifest.json"), "utf8")) as {
      routing: Routing;
      media: Array<{ sceneId: string; file: string; hash: string }>;
      provenance: { productionId: string; routingVersion: number };
    };
    assert.equal(manifest.media.length, 2, "every routed scene ships footage");
    for (const entry of manifest.media) {
      assert.match(entry.hash, /^sha256:/);
      assert.ok(!entry.file.startsWith("/"), "relative paths only — the package is portable");
      await readFile(join(dir, result.dir, entry.file)); // the bytes exist where the manifest says
    }
    const player = await readFile(join(dir, result.dir, "player.html"), "utf8");
    assert.ok(player.includes('"start":"sc_i1"') || player.includes('"start": "sc_i1"'), "the manifest is embedded, so file:// playback works offline");
    assert.ok(!/https?:\/\//.test(player), "self-contained: the player calls no network");
    assert.ok(player.includes("localStorage"), "playback state stays with the viewer");
    assert.equal(await interactiveExportCompleted(store, production.meta.id, exportId), true);
    await rm(join(dir, result.dir, "player.html"));
    assert.equal(await interactiveExportCompleted(store, production.meta.id, exportId), false, "a partial package is not recovered as completed");
  });

  it("keeps the world locked until an interactive export's held copy and staging cleanup finish (#2803)", { timeout: 45_000 }, async (t) => {
    const { dir, store, bundle } = await open();
    const production = await interactiveProduction(dir, bundle.productions[0]!, ROUTING);
    await appendTraversal(store, production.meta.id, {
      ts: CLOCK(), routingVersion: 1, choiceId: "ch_on", from: "sc_i1", to: "sc_i2", route: ["sc_i1"],
    });
    const exportId = "iv_01J8F3K2QW9VZX4N7M0RTYB6HC";
    const stage = join(dir, ".staging", "interactive-export", exportId);
    const destination = join(dir, "exports", `interactive-${production.meta.id}-${exportId}`);
    const copy = new EventEmitter();
    const entered = once(copy, "entered");
    const resume = once(copy, "resume");
    const copyIn = PackageWriter.prototype.copyIn;
    t.mock.method(PackageWriter.prototype, "copyIn", async function(this: PackageWriter, ...args: Parameters<typeof copyIn>) {
      copy.emit("entered");
      await resume;
      return copyIn.apply(this, args);
    });
    // Observe the handoff itself: checking only after both promises settle would miss late cleanup.
    const lock = store["lock"]!;
    const release = lock.release.bind(lock);
    let stagedAtRelease: boolean | undefined;
    t.mock.method(lock, "release", async () => {
      stagedAtRelease = existsSync(stage);
      return release();
    });
    const exporting = exportInteractive(store, production, CLOCK, { exportId }).then(
      result => result.ok,
      () => false,
    );
    try {
      await Promise.race([entered, exporting.then(() => { throw new Error("export finished before copying footage"); })]);
      await store.gateOp(async () => {}); // Staging keeps ownership without blocking ordinary edits.
      const closing = store.close();
      assert.ok(store.closingSignal.aborted);
      await assert.rejects(async () => {
        const unexpected = await WorldStore.open(dir, { clock: CLOCK });
        await unexpected.close();
      }, WorldLockedError, "the closing owner retains the folder while a copy is held");
      copy.emit("resume");
      await closing;
      assert.equal(stagedAtRelease, false, "staged media must be cleaned before the ownership lock is released");
      const reopened = await WorldStore.open(dir, { clock: CLOCK });
      try {
        assert.equal(await exporting, false, "a closing export cannot publish under the next owner");
        assert.equal(existsSync(stage), false);
        assert.equal(existsSync(destination), false);
      } finally { await reopened.close(); }
    } finally {
      copy.emit("resume");
      await exporting;
      await store.close();
    }
  });

  it("the package plays each scene's cut window, not its whole file: a trim's in-point, the slot's end", async () => {
    const { dir, store, bundle } = await open();
    const base = await interactiveProduction(dir, bundle.productions[0]!, ROUTING);
    const production = { ...base, selections: { ...base.selections, sh_i1: { ...base.selections["sh_i1"]!, trimInSec: 1.5 } } };
    await appendTraversal(store, production.meta.id, { ts: CLOCK(), routingVersion: 1, choiceId: "ch_on", from: "sc_i1", to: "sc_i2", route: ["sc_i1"] });
    const result = await exportInteractive(store, production, CLOCK, { exportId: "iv_01J8F3K2QW9VZX4N7M0RTYB6HD" });
    assert.ok(result.ok, result.ok ? "" : result.blockers.join("; "));
    const manifest = JSON.parse(await readFile(join(dir, result.dir, "manifest.json"), "utf8")) as {
      media: Array<{ sceneId: string; windows?: Array<{ from: number; to?: number }> }>;
    };
    const windows = Object.fromEntries(manifest.media.map((entry) => [entry.sceneId, entry.windows]));
    assert.deepEqual(windows["sc_i1"], [{ from: 1.5, to: 6.5 }], "trimmed 1.5s in, and the 5s slot after it");
    assert.deepEqual(windows["sc_i2"], [{ from: 0, to: 5 }], "untrimmed, still ended at its slot");
    const player = await readFile(join(dir, result.dir, "player.html"), "utf8");
    assert.match(player, /m\.windows\.map\(\(w\) => \(\{ src: m\.file, from: w\.from, to: w\.to \}\)\)/, "the page hands the windows to the player");
  });

  it("refuses a scene whose cut leaves nothing to play, rather than shipping the whole pass", async () => {
    const { dir, store, bundle } = await open();
    const base = await interactiveProduction(dir, bundle.productions[0]!, ROUTING);
    // sc_i1 accepts a 2s segment of a pass, trimmed 3s in: past the segment's end, nothing plays.
    const pass = { ...take("tk_01J8E0000000000000000000P1", "sh_i1"), media: "pass.mp4" };
    const segment: Take = { ...take("tk_01J8E0000000000000000000S1", "sh_i1"), segment: { passTakeId: pass.id, inSec: 0, outSec: 2 } };
    delete (segment as { media?: string }).media;
    await mkdir(join(dir, "productions", base.meta.id, "takes", pass.id), { recursive: true });
    await writeFile(join(dir, "productions", base.meta.id, "takes", pass.id, "pass.mp4"), Buffer.from("the-pass"));
    const production = {
      ...base,
      takes: [...base.takes, pass, segment],
      selections: { ...base.selections, sh_i1: { acceptedTakeId: segment.id, trimInSec: 3 } },
    };
    const result = await exportInteractive(store, production, CLOCK);
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.blockers.some((line) => /sc_i1's cut leaves nothing to play/.test(line)), !result.ok ? result.blockers.join("; ") : "");
  });

  it("refuses a scene where only some shots have something to play", async () => {
    const { dir, store, bundle } = await open();
    const base = await interactiveProduction(dir, bundle.productions[0]!, ROUTING);
    // sc_i1 becomes two shots over one pass: the first accepts a segment of it, the second the
    // pass itself — which the cut plays nothing of, so its shot would silently go missing.
    const one = interactiveScene("sc_i1", 1, "sh_i1");
    const scene = { ...one, shots: [...one.shots, { id: "sh_i1b", number: 2, title: "sh_i1b", description: "a shot", durationSec: 5 }] };
    const pass = { ...take("tk_01J8E0000000000000000000P2", "sh_i1"), coversShots: ["sh_i1", "sh_i1b"], media: "pass.mp4" };
    const segment: Take = { ...take("tk_01J8E0000000000000000000S2", "sh_i1"), segment: { passTakeId: pass.id, inSec: 0, outSec: 5 } };
    delete (segment as { media?: string }).media;
    await mkdir(join(dir, "productions", base.meta.id, "takes", pass.id), { recursive: true });
    await writeFile(join(dir, "productions", base.meta.id, "takes", pass.id, "pass.mp4"), Buffer.from("the-pass"));
    const production = {
      ...base,
      scenes: [scene, base.scenes[1]!],
      takes: [...base.takes, pass, segment],
      selections: { ...base.selections, sh_i1: { acceptedTakeId: segment.id, trimInSec: 0 }, sh_i1b: { acceptedTakeId: pass.id, trimInSec: 0 } },
    };
    const result = await exportInteractive(store, production, CLOCK);
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.blockers.some((line) => /sc_i1's cut has nothing to play for sh_i1b/.test(line)), !result.ok ? result.blockers.join("; ") : "");
  });

  it("refuses a take whose media names a file outside its own folder, and copies nothing", async () => {
    const { dir, store, bundle } = await open();
    const base = await interactiveProduction(dir, bundle.productions[0]!, ROUTING);
    const production = { ...base, takes: base.takes.map((t, i) => (i === 0 ? { ...t, media: "../../../../outside.txt" } : t)) };
    const result = await exportInteractive(store, production, CLOCK);
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.blockers.some((line) => /sc_i1's accepted take names media outside its own folder/.test(line)));
  });

  it("gives two exports in the same second folders of their own", async () => {
    const { dir, store, bundle } = await open();
    const production = await interactiveProduction(dir, bundle.productions[0]!, ROUTING);
    await appendTraversal(store, production.meta.id, { ts: CLOCK(), routingVersion: 1, choiceId: "ch_on", from: "sc_i1", to: "sc_i2", route: ["sc_i1"] });
    const first = await exportInteractive(store, production, CLOCK);
    const second = await exportInteractive(store, production, CLOCK);
    assert.ok(first.ok && second.ok);
    assert.notEqual(first.dir, second.dir, "the second does not write over the first");
    assert.equal(await interactiveExportCompleted(store, production.meta.id, first.id), true, "and the first is still whole");
  });

  it("T-13: Interactive export ships equivalent media for legacy and permuted migrated scenes", async () => {
    const { dir, store, bundle } = await open();
    const legacy = await interactiveProduction(dir, bundle.productions[0]!, ROUTING);
    await appendTraversal(store, legacy.meta.id, {
      ts: CLOCK(),
      routingVersion: 1,
      choiceId: "ch_on",
      from: "sc_i1",
      to: "sc_i2",
      route: ["sc_i1"],
    });
    const migrated = {
      ...legacy,
      scenes: legacy.scenes.map((scene) => {
        if ("flow" in scene) throw new Error("the parity fixture must begin as a legacy scene");
        const graph = migrateLegacyScene(scene);
        return {
          ...graph,
          flow: {
            ...graph.flow,
            nodes: [...graph.flow.nodes].reverse(),
            edges: [...graph.flow.edges].reverse(),
          },
        };
      }),
    };
    const shippedMedia = async (production: ProductionBundle, clock: () => string) => {
      const result = await exportInteractive(store, production, clock);
      assert.ok(result.ok, `expected export, got ${result.ok ? "" : result.blockers.join("; ")}`);
      const manifest = JSON.parse(await readFile(join(dir, result.dir, "manifest.json"), "utf8")) as {
        media: Array<{ sceneId: string; file: string; hash: string }>;
      };
      return Promise.all(
        manifest.media
          .sort((left, right) => left.sceneId.localeCompare(right.sceneId))
          .map(async (entry) => ({ ...entry, bytes: await readFile(join(dir, result.dir, entry.file)) })),
      );
    };

    assert.deepEqual(
      await shippedMedia(migrated, () => "2026-08-01T12:00:01.000Z"),
      await shippedMedia(legacy, CLOCK),
      "graph storage order changes neither manifest media nor the files it names",
    );
  });

  /**
   * What the viewer's own copy remembers, and what it must never remember (issue #411, brief §5).
   *
   * The rule the brief is strict about: playback state is exactly scene, position, route and a
   * timestamp; it lives with the viewer; and it never reaches the world folder — a preview is
   * somebody watching, not an edit to the production.
   */
  async function exportedPlayer(): Promise<{ dir: string; player: string }> {
    const { dir, store, bundle } = await open();
    const production = await interactiveProduction(dir, bundle.productions[0]!, ROUTING);
    await appendTraversal(store, production.meta.id, {
      ts: CLOCK(),
      routingVersion: 1,
      choiceId: "ch_on",
      from: "sc_i1",
      to: "sc_i2",
      route: ["sc_i1"],
    });
    const result = await exportInteractive(store, production, CLOCK);
    assert.ok(result.ok, `expected export, got ${result.ok ? "" : result.blockers.join("; ")}`);
    return { dir: join(dir, result.dir), player: await readFile(join(dir, result.dir, "player.html"), "utf8") };
  }

  it("IV-P2: resume restores playback state, and playback state is all it is", async () => {
    const { player } = await exportedPlayer();

    // The shape, written once and never widened. Anything else in this object would be an
    // authoring decision the viewer made by watching.
    const initial = /let state = \{([^}]*)\}/.exec(player);
    assert.ok(initial, "the player declares its state literally");
    const keys = [...initial[1]!.matchAll(/(\w+)\s*:/g)].map((m) => m[1]);
    assert.deepEqual(keys.sort(), ["positionSec", "route", "sceneId", "updatedAt"], "exactly the four");

    // Viewer-local: the key is namespaced by world, production and routing version, so a re-cut
    // graph never resumes into a scene the new package does not have, and another world's
    // production with the same slug, served from the same origin, never shares a viewer's place.
    assert.match(player, /localStorage\.setItem\(KEY/, "saved with the viewer");
    assert.match(player, /localStorage\.getItem\(KEY/, "and read back on load");
    assert.match(player, new RegExp(`KEY = "arke-iv-" \\+ "${WORLD_ID}" \\+ "-" \\+ manifest\\.provenance\\.productionId \\+ "-v" \\+ manifest\\.provenance\\.routingVersion`));

    // Resume: the last scene and the last position, not the start.
    assert.match(player, /play\(state\.sceneId, state\.positionSec\)/, "the player opens where it was left");
    assert.match(
      player,
      /if \(saved && media\[saved\.sceneId\]\) state = saved/,
      "a saved scene this package does not contain is ignored rather than played blind",
    );

    // And nothing about the viewer's watching is written back to the world.
    assert.ok(!/fetch\(|XMLHttpRequest|navigator\.sendBeacon/.test(player), "no route back to the studio");
  });

  it("IV-P2: a preview writes evidence, and the export writes no playback state into the world", async () => {
    const { dir } = await exportedPlayer();
    const { readdir } = await import("node:fs/promises");
    const shipped = await readdir(dir);
    for (const name of shipped) {
      assert.ok(
        !/playback|position|resume/i.test(name),
        `the package ships no playback state of its own (${name})`,
      );
    }
    assert.ok(shipped.includes("player.html") && shipped.includes("manifest.json"));
  });

  it("the package plays the same player the branch map's preview mounts (design turn 156)", async () => {
    const { player } = await exportedPlayer();
    // One player, two homes: the module's own text, inlined whole — not a second player kept
    // alike by hand, which is how the package and the preview drifted apart before.
    assert.ok(
      player.includes(INTERACTIVE_PLAYER_SOURCE.replace(/^export function /gm, "function ")),
      "the module's text is in the page, verbatim",
    );
    assert.equal(player.match(/mountInteractivePlayer\(document\.getElementById\("app"\)/g)?.length, 1, "and the page mounts it once");
    assert.match(player, /storageKey: KEY/, "the viewer's place is kept under the namespaced key");
    assert.doesNotMatch(player, /author:/, "the package has no author strip and records no evidence");
  });

  it("IV-P3: choices are untimed by default — nothing counts down, nothing chooses for you", async () => {
    const { player } = await exportedPlayer();
    // A timer in this path would be a choice made on the viewer's behalf. There is none: the
    // buttons render, the first takes focus, and the player waits.
    assert.ok(!/setTimeout|setInterval|requestAnimationFrame/.test(player), "no timer anywhere in the player");
    assert.ok(!/countdown|autoAdvance|defaultChoice|timeoutSec/i.test(player), "and no timed-choice vocabulary");
    assert.match(player, /choicesEl\.querySelector\("button:not\(\[disabled\]\)"\)\?\.focus\(\)/, "the keyboard lands on the first available choice");
  });
});

/**
 * A visual novel's package (turn 174): the same player, reading each scene as beats. Pictures are
 * the accepted stills, copied once however many beats show them; voices are the table read's,
 * where there are any; the text travels as text. A missing picture blocks; a missing voice does not.
 */
describe("a visual novel's package (turn 174)", () => {
  const cover = (blockId: string) => ({ blockId, textDigest: "sha256:12345678" });
  function still(id: string, shotId: string): Take {
    return { ...take(id, shotId), kind: "frame", model: "flux-pro-1.1", media: "frame.png" };
  }
  async function novel(dir: string, base: ProductionBundle, options: { withoutPicture?: boolean } = {}): Promise<ProductionBundle> {
    const takes = [still("tk_01J8E0000000000000000000V1", "sh_v1"), still("tk_01J8E0000000000000000000V2", "sh_v3")];
    for (const t of takes) {
      const takeDir = join(dir, "productions", base.meta.id, "takes", t.id);
      await mkdir(takeDir, { recursive: true });
      await writeFile(join(takeDir, "frame.png"), Buffer.from(`picture-of-${t.id}`));
    }
    const first = {
      id: "sc_i1", number: 1, slug: "i1", title: "The drowned quarter", status: "accepted" as const, version: 1,
      script: { blocks: [
        { id: "blk_wash", kind: "action" as const, text: "They hung the washing out the morning the water came." },
        { id: "blk_window", kind: "dialogue" as const, speaker: "maren-kest", text: "Somebody lit a window down there." },
      ] },
      shots: [
        { id: "sh_v1", number: 1, title: "Quarter", description: "The quarter", covers: [cover("blk_wash"), cover("blk_window")], beat: { advance: "voice" as const } },
        { id: "sh_v2", number: 2, title: "Held", description: "", beat: { samePicture: true } },
      ],
    };
    const second = {
      id: "sc_i2", number: 2, slug: "i2", title: "The pier", status: "accepted" as const, version: 1,
      script: { blocks: [{ id: "blk_level", kind: "action" as const, text: "Level." }] },
      shots: [{ id: "sh_v3", number: 1, title: "Pier", description: "The pier", covers: [cover("blk_level")] }],
    };
    return {
      ...base,
      meta: { ...base.meta, medium: "video", kind: "visual-novel" },
      scenes: [first, second],
      routing: ROUTING,
      takes,
      selections: {
        sh_v1: { acceptedTakeId: takes[0]!.id, trimInSec: 0 },
        ...(options.withoutPicture ? {} : { sh_v3: { acceptedTakeId: takes[1]!.id, trimInSec: 0 } }),
      },
    } as ProductionBundle;
  }
  const walked = { ts: CLOCK(), routingVersion: 1, choiceId: "ch_on", from: "sc_i1", to: "sc_i2", route: ["sc_i1"] };

  it("records a native beat export with the source snapshot used by readiness", async () => {
    const { dir, store, bundle } = await open();
    const drafted = await novel(dir, bundle.productions[0]!);
    const productionDir = join(dir, "productions", drafted.meta.id), scenesDir = join(productionDir, "scenes");
    await store.ownedWrite(async () => {
      for (const file of await readdir(scenesDir)) if (file.endsWith(".json")) await rm(join(scenesDir, file));
      for (const scene of drafted.scenes) await writeFile(join(scenesDir, `${scene.number}-${scene.slug}.json`), JSON.stringify(scene));
      for (const take of drafted.takes) await writeFile(join(productionDir, "takes", take.id, "take.json"), JSON.stringify(take));
      await writeFile(join(productionDir, "production.json"), JSON.stringify(drafted.meta));
      await writeFile(join(productionDir, "selections.json"), JSON.stringify(drafted.selections));
      await writeFile(join(productionDir, "routing.json"), JSON.stringify(ROUTING));
    });
    await appendTraversal(store, drafted.meta.id, walked);
    const before = store.getBundle(), production = before.productions.find(p => p.meta.id === drafted.meta.id)!;
    const fingerprint = productionExportFingerprint(before, production), events: DomainEvent[] = [];
    const coordinator = new Coordinator({
      provider: { listWorlds: async () => [], loadWorld: async () => store.getBundle(), openStore: () => store },
      adapter: null, changeLogPath: join(dir, "logs", "readiness-export.jsonl"), appVersion: "test",
      observeEvent: event => events.push(event),
    });
    await coordinator.dispatch({ kind: "export-interactive", worldId: WORLD_ID, productionId: production.meta.id });
    const progress = events.filter((event): event is Extract<DomainEvent, { type: "export.progress" }> => event.type === "export.progress");
    assert.deepEqual(progress.map(event => event.status), ["running", "done"]);
    const done = progress.at(-1)!;
    assert.equal(done.sourceFingerprint, fingerprint);
    assert.equal(await interactiveExportCompleted(store, production.meta.id, done.exportId), true);
    const current = store.getBundle();
    assert.equal(done.deliveryKind,"interactive");
    assert.equal(deriveProductionReadiness(current, current.productions.find(p => p.meta.id === production.meta.id)!, [{ id: done.exportId, worldId: WORLD_ID, productionId: production.meta.id, status: done.status, output: done.output, sourceFingerprint: done.sourceFingerprint, deliveryKind:done.deliveryKind }]).checks.find(check => check.key === "export")!.status, "ready");
    await coordinator["changeLog"].drain();
  });

  it("ships each scene as beats: pictures once, the prepared voice, the text as text, and verifies itself", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    await appendTraversal(store, production.meta.id, walked);
    await mkdir(join(dir, ".cache", "voice-previews"), { recursive: true });
    await writeFile(join(dir, ".cache", "voice-previews", "wash.mp3"), Buffer.from("the narrator reads"));
    const voices = { plan: async (sceneId: string) => ({ sceneVersion: 1, files: new Map(sceneId === "sc_i1" ? [["sc_i1/sh_v1/blk_wash", ".cache/voice-previews/wash.mp3"]] : []) }), narrator: async () => null };
    const exportId = "iv_01J8F3K2QW9VZX4N7M0RTYB6HD";
    const result = await exportInteractive(store, production, CLOCK, { exportId, voices, current: () => production });
    assert.ok(result.ok, `expected export, got ${result.ok ? "" : result.blockers.join("; ")}`);
    const manifest = JSON.parse(await readFile(join(dir, result.dir, "manifest.json"), "utf8")) as {
      media: unknown[];
      beats: Array<{ sceneId: string; beats: Array<Record<string, unknown>> }>;
      files: Array<{ file: string; hash: string }>;
    };
    assert.deepEqual(manifest.media, [], "no footage");
    const first = manifest.beats.find((scene) => scene.sceneId === "sc_i1")!.beats;
    const voiceFile = first[0]!.audio as string;
    assert.match(voiceFile, /^media\/voice-[a-f0-9]{64}\.mp3$/);
    assert.deepEqual(first.map((beat) => [beat.text ?? null, beat.speaker ?? null, beat.audio ?? null, beat.picture]), [
      ["They hung the washing out the morning the water came.", null, voiceFile, "media/picture-sh_v1.png"],
      ["Somebody lit a window down there.", "Maren Kest", null, "media/picture-sh_v1.png"],
      [null, null, null, "media/picture-sh_v1.png"],
    ], "narration voiced, Maren's line as text, and the held beat keeps sh_v1's picture");
    assert.equal(first[0]!.advance, "voice");
    assert.deepEqual(manifest.files.map((entry) => entry.file).sort(), ["media/picture-sh_v1.png", "media/picture-sh_v3.png", voiceFile], "each file once");
    assert.equal(await readFile(join(dir, result.dir, voiceFile), "utf8"), "the narrator reads");
    const player = await readFile(join(dir, result.file), "utf8");
    assert.doesNotThrow(() => new Script(player.match(/<script>([\s\S]*?)<\/script>/)![1]!));
    assert.match(player, /manifest\.beats/, "the page reads the beats");
    assert.match(player, /\+ \(manifest\.beats \? "-beats" : ""\)/, "a beat package keeps its place apart from a clip package's (codex round 15)");
    assert.ok(player.includes(INTERACTIVE_PLAYER_SOURCE.replace(/^export function /gm, "function ").slice(0, 200)), "the one player");
    assert.equal(await interactiveExportCompleted(store, production.meta.id, exportId), true, "it verifies as complete");
  });

  it("keeps distinct voices for line IDs that collide when punctuation is replaced (#1377)", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    const scene = production.scenes[0]!;
    assert(scene.script && "shots" in scene);
    scene.script.blocks = scene.script.blocks.map((block, i) => ({ ...block, id: i === 0 ? "a/b" : "a?b" }));
    scene.shots[0]!.covers = [cover("a/b"), cover("a?b")];
    await appendTraversal(store, production.meta.id, walked);
    await mkdir(join(dir, ".cache", "voice-previews"), { recursive: true });
    for (const name of ["one", "two"]) await writeFile(join(dir, ".cache", "voice-previews", `${name}.mp3`), name);
    const voices = { narrator: async () => null, plan: async (id: string) => ({ sceneVersion: 1,
      files: new Map(id === scene.id ? [["sc_i1/sh_v1/a/b", ".cache/voice-previews/one.mp3"], ["sc_i1/sh_v1/a?b", ".cache/voice-previews/two.mp3"]] : []) }) };
    const result = await exportInteractive(store, production, CLOCK, { voices, current: () => production });
    assert(result.ok, result.ok ? "" : result.blockers.join("; "));
    const manifest = JSON.parse(await readFile(join(dir, result.dir, "manifest.json"), "utf8"));
    const [one, two] = manifest.beats[0].beats;
    assert.notEqual(one.audio, two.audio);
    assert.equal(await readFile(join(dir, result.dir, one.audio), "utf8"), "one");
    assert.equal(await readFile(join(dir, result.dir, two.audio), "utf8"), "two");
    assert.equal(await interactiveExportCompleted(store, production.meta.id, result.id), true);
  });

  it("exports remembered state, guarded beat identities and ending variants in executable offline HTML", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    production.routing = RoutingSchema.parse({ ...ROUTING, schemaVersion: 2,
      facts: [{ id: "surveyor", label: "Surveyor", type: "boolean", default: true }],
      choices: [{ ...ROUTING.choices[0], effects: [{ fact: "surveyor", value: false }] }],
      presentation: [{ sceneId: "sc_i2", shots: [], blocks: [{ blockId: "blk_level", when: { op: "eq", fact: "surveyor", value: true } }] }],
      endings: [{ sceneId: "sc_i2", title: "The pier", variants: [{ id: "empty", title: "An empty seat", text: "One place is empty.", fallback: true }] }],
    });
    const routing = production.routing;
    await appendTraversal(store, production.meta.id, { ...walked, story: { identity: storyIdentity(routing), prefix: [], before: storyIdentity(storyReplay(routing).state), after: storyIdentity(storyReplay(routing, ["ch_on"]).state), provenance: "human" } });
    const result = await exportInteractive(store, production, CLOCK, { current: () => production });
    assert.ok(result.ok, result.ok ? "" : result.blockers.join("; "));
    const manifest = JSON.parse(await readFile(join(dir, result.dir, "manifest.json"), "utf8"));
    assert.deepEqual(manifest.routing, routing);
    assert.equal(manifest.beats.find((entry: {sceneId: string}) => entry.sceneId === "sc_i2").beats[0].blockId, "blk_level");
    assert.equal(manifest.beats[0].beats[0].shotId, "sh_v1");
    const html = await readFile(join(dir, result.file), "utf8");
    assert.doesNotThrow(() => new Script(html.match(/<script>([\s\S]*?)<\/script>/)![1]!));
    assert.match(html, /story: manifest.routing.schemaVersion === 2/);
    assert.equal(await interactiveExportCompleted(store, production.meta.id, result.id), true);
  });

  it("refuses a beat with no picture by name, and never a line with no voice", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!, { withoutPicture: true });
    await appendTraversal(store, production.meta.id, walked);
    const result = await exportInteractive(store, production, CLOCK);
    assert.ok(!result.ok);
    assert.deepEqual(result.blockers, ["sc_i2, beat 1 needs a picture"], "only the picture; no voices were given and none is asked for");
  });

  it("refuses a scene edited while its voices were planned, rather than mixing its lines and voices (codex round 8)", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    await appendTraversal(store, production.meta.id, walked);
    const voices = { plan: async (sceneId: string) => ({ sceneVersion: sceneId === "sc_i1" ? 2 : 1, files: new Map<string, string>() }), narrator: async () => null };
    const result = await exportInteractive(store, production, CLOCK, { voices });
    assert.ok(!result.ok);
    assert.deepEqual(result.blockers, ["sc_i1 changed while the package was made — export again"]);
  });

  it("refuses a scene whose voices could not be gathered, rather than shipping its lines as text (codex round 9)", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    await appendTraversal(store, production.meta.id, walked);
    const voices = {
      plan: async (sceneId: string) => {
        if (sceneId === "sc_i2") throw new Error("the narrator could not be read");
        return { sceneVersion: 1, files: new Map<string, string>() };
      },
      narrator: async () => null,
    };
    const result = await exportInteractive(store, production, CLOCK, { voices, current: () => production });
    assert.ok(!result.ok);
    assert.deepEqual(result.blockers, ["sc_i2's voices could not be gathered — export again"]);
  });

  it("refuses a package whose picture was replaced while its voices were gathered (codex round 9)", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    await appendTraversal(store, production.meta.id, walked);
    // A frame accepted meanwhile is operational state: no scene version moves.
    const now = { ...production, selections: { ...production.selections, sh_v3: { acceptedTakeId: production.takes[0]!.id, trimInSec: 0 } } };
    const voices = { plan: async () => ({ sceneVersion: 1, files: new Map<string, string>() }), narrator: async () => null };
    const result = await exportInteractive(store, production, CLOCK, { voices, current: () => now });
    assert.ok(!result.ok);
    assert.deepEqual(result.blockers, ["a picture changed while the package was made — export again"]);
    // Staged outside the gate and refused under it (issue 2803): neither place keeps a package.
    assert.deepEqual(await readdir(join(dir, "exports")).catch(() => []), []);
    assert.deepEqual(await readdir(join(dir, ".staging", "interactive-export")).catch(() => []), []);
  });

  it("refuses a package whose branch map was redrawn while its voices were gathered (codex round 10)", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    await appendTraversal(store, production.meta.id, walked);
    const now = { ...production, routing: { ...ROUTING, version: 2, choices: [{ ...ROUTING.choices[0]!, label: "Wade on" }] } };
    const voices = { plan: async () => ({ sceneVersion: 1, files: new Map<string, string>() }), narrator: async () => null };
    const result = await exportInteractive(store, production, CLOCK, { voices, current: () => now });
    assert.ok(!result.ok);
    assert.deepEqual(result.blockers, ["the branch map changed while the package was made — export again"]);
  });

  it("refuses a package whose speaker changed voice between one scene's plan and the next (codex round 10)", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    await appendTraversal(store, production.meta.id, walked);
    const maren = store.getBundle().sheets.find((sheet) => sheet.id === "maren-kest")!;
    const voices = {
      plan: async (sceneId: string) => {
        // The first scene is planned; then Maren's voice is replaced before the second.
        if (sceneId === "sc_i2") (maren as { voice?: unknown }).voice = { provider: "kokoro", voiceId: "bf_emma", label: "Emma", assignedAtVersion: 1 };
        return { sceneVersion: 1, files: new Map<string, string>() };
      },
      narrator: async () => null,
    };
    const result = await exportInteractive(store, production, CLOCK, { voices, current: () => production });
    assert.ok(!result.ok);
    assert.deepEqual(result.blockers, ["a voice or a speaker changed while the package was made — export again"]);
  });

  it("refuses a package whose speaker was renamed while its voices were gathered (codex round 12)", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    await appendTraversal(store, production.meta.id, walked);
    const maren = store.getBundle().sheets.find((sheet) => sheet.id === "maren-kest")!;
    const voices = {
      plan: async (sceneId: string) => {
        if (sceneId === "sc_i2") (maren as { name: string }).name = "Maren of the Tower";
        return { sceneVersion: 1, files: new Map<string, string>() };
      },
      narrator: async () => null,
    };
    const result = await exportInteractive(store, production, CLOCK, { voices, current: () => production });
    assert.ok(!result.ok);
    assert.deepEqual(result.blockers, ["a voice or a speaker changed while the package was made — export again"]);
  });

  it("refuses a package whose speaker was retired while its voices were gathered (codex round 14)", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    await appendTraversal(store, production.meta.id, walked);
    const maren = store.getBundle().sheets.find((sheet) => sheet.id === "maren-kest")!;
    const voices = {
      plan: async (sceneId: string) => {
        if (sceneId === "sc_i2") (maren as { retired?: boolean }).retired = true;
        return { sceneVersion: 1, files: new Map<string, string>() };
      },
      narrator: async () => null,
    };
    const result = await exportInteractive(store, production, CLOCK, { voices, current: () => production });
    assert.ok(!result.ok);
    assert.deepEqual(result.blockers, ["a voice or a speaker changed while the package was made — export again"]);
  });

  it("refuses a package whose narrator was changed while its voices were gathered (codex round 11)", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    await appendTraversal(store, production.meta.id, walked);
    let narrator = { provider: "mistral", voiceId: "en_paul_neutral" };
    const voices = {
      plan: async (sceneId: string) => {
        if (sceneId === "sc_i2") narrator = { provider: "kokoro", voiceId: "bf_emma" };
        return { sceneVersion: 1, files: new Map<string, string>() };
      },
      narrator: async () => narrator,
    };
    const result = await exportInteractive(store, production, CLOCK, { voices, current: () => production });
    assert.ok(!result.ok);
    assert.deepEqual(result.blockers, ["a voice or a speaker changed while the package was made — export again"]);
  });

  for (const change of ["cache file", "job during capture", "job during validation"] as const) it(`refuses an export after a ${change} changes the voice batch (#1378)`, async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    await appendTraversal(store, production.meta.id, walked);
    let ready = false, calls = 0;
    const voices = {
      narrator: async () => null,
      ...(change === "cache file" ? {} : { cacheState: () => [["job", ready ? "succeeded" : "running"]] }),
      plan: async (sceneId: string) => {
        if (++calls === (change === "job during validation" ? 4 : 2)) ready = true;
        return { sceneVersion: 1, files: new Map(change === "cache file" && ready && sceneId === "sc_i1"
          ? [["sc_i1/sh_v1/blk_wash", ".cache/voice-previews/new.mp3"]] : []) };
      },
    };
    const result = await exportInteractive(store, production, CLOCK, { voices, current: () => production });
    assert(!result.ok);
    assert.deepEqual(result.blockers, ["prepared voices changed while the package was made — export again"]);
  });

  it("refuses a package when a scene is added while its voices were gathered (codex round 11)", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    await appendTraversal(store, production.meta.id, walked);
    const extra = { ...production.scenes[1]!, id: "sc_i3", number: 3, slug: "i3", title: "Added meanwhile" };
    const now = { ...production, scenes: [...production.scenes, extra] };
    const voices = { plan: async () => ({ sceneVersion: 1, files: new Map<string, string>() }), narrator: async () => null };
    const result = await exportInteractive(store, production, CLOCK, { voices, current: () => now });
    assert.ok(!result.ok);
    assert.deepEqual(result.blockers, ["a scene was added or removed while the package was made — export again"]);
  });

  it("refuses a package whose production was renamed or recast as another kind meanwhile (codex round 13)", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    await appendTraversal(store, production.meta.id, walked);
    const now = { ...production, meta: { ...production.meta, kind: "interactive", title: "Low Water, again" } };
    const voices = { plan: async () => ({ sceneVersion: 1, files: new Map<string, string>() }), narrator: async () => null };
    const result = await exportInteractive(store, production, CLOCK, { voices, current: () => now as ProductionBundle });
    assert.ok(!result.ok);
    assert.deepEqual(result.blockers, ["the production changed while the package was made — export again"]);
  });

  it("refuses a package whose file reads as the world's but links out of it (codex round 17)", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    await appendTraversal(store, production.meta.id, walked);
    // A world copied in from elsewhere: a folder under .cache is a link to the host.
    const outside = await tempDir("arke-host-");
    await writeFile(join(outside, "secret.mp3"), Buffer.from("not the world's"));
    await mkdir(join(dir, ".cache"), { recursive: true });
    await symlink(outside, join(dir, ".cache", "linked"), process.platform === "win32" ? "junction" : "dir");
    const voices = { plan: async (sceneId: string) => ({ sceneVersion: 1, files: new Map(sceneId === "sc_i1" ? [["sc_i1/sh_v1/blk_wash", ".cache/linked/secret.mp3"]] : []) }), narrator: async () => null };
    const result = await exportInteractive(store, production, CLOCK, { voices, current: () => production });
    assert.ok(!result.ok);
    assert.deepEqual(result.blockers, [".cache/linked/secret.mp3 is not a file inside this world — the package would carry something else"]);
    assert.deepEqual(await readdir(join(dir, "exports")).catch(() => []), [], "nothing was written, not even a half package");
  });

  it("a voice path the plan names outside the world never reaches the package", async () => {
    const { dir, store, bundle } = await open();
    const production = await novel(dir, bundle.productions[0]!);
    await appendTraversal(store, production.meta.id, walked);
    const voices = { plan: async () => ({ sceneVersion: 1, files: new Map([["sc_i1/sh_v1/blk_wash", "../outside.mp3"]]) }), narrator: async () => null };
    const result = await exportInteractive(store, production, CLOCK, { voices, current: () => production });
    assert.ok(result.ok, `expected export, got ${result.ok ? "" : result.blockers.join("; ")}`);
    const manifest = JSON.parse(await readFile(join(dir, result.dir, "manifest.json"), "utf8")) as { files: Array<{ file: string }> };
    assert.equal(manifest.files.some((entry) => entry.file.startsWith("media/voice-")), false, "read as text instead");
  });
});
