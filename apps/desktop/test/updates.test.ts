import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { UpdateState } from "@arke-studio/contracts";
import { plainReleaseNotes, UpdateController, type PendingUpdate, type UpdateMarker, type UpdaterLike } from "../src/updates.js";

class FakeUpdater implements UpdaterLike {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  checkResult: Awaited<ReturnType<UpdaterLike["checkForUpdates"]>> = null;
  quitCalls: Array<[boolean | undefined, boolean | undefined]> = [];
  private readonly listeners = new Map<string, Array<(...args: any[]) => void>>();

  on(event: string, listener: (...args: any[]) => void): void {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
  }

  emit(event: string, value?: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) listener(value);
  }

  async checkForUpdates() {
    return this.checkResult;
  }

  async downloadUpdate(): Promise<void> {}

  quitAndInstall(silent?: boolean, forceRunAfter?: boolean): void {
    this.quitCalls.push([silent, forceRunAfter]);
  }
}

function memoryMarker(initial: PendingUpdate | null = null): UpdateMarker & { value: PendingUpdate | null } {
  return {
    value: initial,
    async read() {
      return this.value;
    },
    async write(value) {
      this.value = value;
    },
    async clear() {
      this.value = null;
    },
  };
}

function setup(
  overrides: {
    marker?: ReturnType<typeof memoryMarker>;
    shutdown?: () => Promise<void>;
    version?: string;
  } = {},
) {
  const updater = new FakeUpdater();
  const marker = overrides.marker ?? memoryMarker();
  const states: UpdateState[] = [];
  let handoffs = 0;
  let shutdownFailures = 0;
  const controller = new UpdateController({
    updater,
    packaged: true,
    currentVersion: () => overrides.version ?? "1.0.0",
    marker,
    publish: (state) => states.push({ ...state }),
    shutdown: overrides.shutdown ?? (() => Promise.resolve()),
    beforeInstallerHandoff: () => {
      handoffs += 1;
      return () => { handoffs -= 1; };
    },
    onShutdownFailure: () => { shutdownFailures += 1; },
  });
  return { controller, updater, marker, states, handoffs: () => handoffs, shutdownFailures: () => shutdownFailures };
}

describe("desktop update controller", () => {
  it("describes ordinary closing and setup restart without announcing an unarmed install", () => {
    for (const action of ["close", "restart"] as const) {
      const { controller, states } = setup();
      controller.beginShutdown(action);
      assert.equal(states.at(-1)?.flow, null);
      assert.equal(states.at(-1)?.detail, `Arke Studio will ${action}.`);
    }
  });
  it("uses isUpdateAvailable and retains target version and progress", async () => {
    const { controller, updater, states } = setup();
    updater.checkResult = { isUpdateAvailable: false, updateInfo: { version: "9.9.9" } };
    await controller.check();
    assert.equal(states.at(-1)?.status, "none");

    updater.emit("update-available", { version: "1.1.0" });
    updater.emit("download-progress", { percent: 42.5 });
    updater.emit("update-downloaded", { version: "1.1.0" });
    assert.deepEqual(states.at(-1), {
      status: "ready",
      targetVersion: "1.1.0",
      progressPercent: 100,
      flow: null,
      detail: null,
      releaseName: null,
      releaseNotes: null,
    });
  });

  it("carries the waiting update's release name and notes as plain text, and drops them with the update (SPEC-016 R-19)", async () => {
    const { controller, updater, states } = setup();
    updater.checkResult = {
      isUpdateAvailable: true,
      updateInfo: {
        version: "1.1.0",
        releaseName: " v1.1.0 — the cut hears itself ",
        releaseNotes: "<p>The Cut plays its own audio back, <b>lane by lane</b>.</p><ul><li>One &amp; two</li></ul><p>Tom&#39;s &quot;plate&quot;</p>",
      },
    };
    await controller.check();
    const available = states.at(-1)!;
    assert.equal(available.status, "available");
    assert.equal(available.releaseName, "v1.1.0 — the cut hears itself");
    assert.equal(available.releaseNotes, "The Cut plays its own audio back, lane by lane.\n\nOne & two\n\nTom's \"plate\"");
    // The download's info says nothing about the release; what the check found stays on the state.
    updater.emit("update-downloaded", { version: "1.1.0" });
    assert.equal(states.at(-1)?.releaseNotes, available.releaseNotes);
    // Per-version rows, as the provider sometimes hands them over, join as paragraphs.
    assert.equal(plainReleaseNotes([{ version: "1.1.0", note: "<p>New</p>" }, { version: "1.0.1", note: null }]), "New");
    assert.equal(plainReleaseNotes("   "), null);
    assert.equal(plainReleaseNotes("x".repeat(5000))?.length, 4000, "bounded, with an ellipsis at the cut");
    // A check that finds nothing leaves no stale notes behind.
    updater.checkResult = { isUpdateAvailable: false, updateInfo: { version: "1.1.0" } };
    await controller.check();
    assert.equal(states.at(-1)?.releaseNotes, null);
  });

  it("hands off exactly once and only after clean shutdown", async () => {
    let finishShutdown!: () => void;
    const shutdown = new Promise<void>((resolve) => {
      finishShutdown = resolve;
    });
    const { controller, updater, marker, handoffs } = setup({ shutdown: () => shutdown });
    updater.emit("update-downloaded", { version: "1.1.0" });

    const first = controller.installAndRestart();
    const second = controller.installAndRestart();
    assert.equal(updater.quitCalls.length, 0);
    finishShutdown();
    await Promise.all([first, second]);

    assert.deepEqual(updater.quitCalls, [[true, true]]);
    assert.equal(handoffs(), 1);
    assert.deepEqual(marker.value, { targetVersion: "1.1.0", flow: "restart" });
  });

  it("defers installation when shutdown fails", async () => {
    const { controller, updater, states } = setup({ shutdown: () => Promise.reject(new Error("locked")) });
    updater.emit("update-downloaded", { version: "1.1.0" });
    await controller.installAndRestart();
    assert.equal(updater.quitCalls.length, 0);
    assert.equal(updater.autoInstallOnAppQuit, false);
    assert.equal(states.at(-1)?.status, "install-failed");
    assert.match(states.at(-1)?.detail ?? "", /could not finish local work safely/i);
  });

  it("restores host quit state when installer handoff throws", async () => {
    const { controller, updater, handoffs, shutdownFailures, marker } = setup();
    updater.quitAndInstall = () => { throw new Error("handoff failed"); };
    updater.emit("update-downloaded", { version: "1.1.0" });
    await controller.installAndRestart();
    assert.equal(handoffs(), 0);
    assert.equal(shutdownFailures(), 1);
    assert.equal(marker.value, null);
  });

  it("arms install-on-close only after clean shutdown and does not force a relaunch", async () => {
    const { controller, updater, marker, handoffs } = setup();
    updater.emit("update-downloaded", { version: "1.1.0" });
    await controller.installOnClose();
    assert.equal(updater.autoInstallOnAppQuit, false);

    assert.equal(await controller.prepareInstallOnClose(), true);
    assert.equal(updater.autoInstallOnAppQuit, false);
    assert.deepEqual(updater.quitCalls, [[true, false]]);
    assert.equal(handoffs(), 1);
    assert.deepEqual(marker.value, { targetVersion: "1.1.0", flow: "on-close" });
  });

  it("takes Next start before the download exists: downloads, then arms when it lands (design turn 152)", async () => {
    const { controller, updater, marker, states } = setup();
    updater.checkResult = { isUpdateAvailable: true, updateInfo: { version: "1.1.0" } };
    await controller.check();
    assert.equal(states.at(-1)?.status, "available");

    await controller.installOnClose();
    const seen = states.map((state) => `${state.status}/${state.flow}`);
    // The download is announced as the on-close flow from the press on, so What's new can say
    // what it is for; the install is armed only once the download has landed.
    assert.ok(seen.includes("downloading/on-close"), seen.join(" "));
    assert.equal(states.at(-1)?.status, "install-on-close");
    assert.equal(controller.isInstallOnCloseArmed(), true);
    assert.equal(updater.autoInstallOnAppQuit, false);

    assert.equal(await controller.prepareInstallOnClose(), true);
    assert.deepEqual(updater.quitCalls, [[true, false]]);
    assert.deepEqual(marker.value, { targetVersion: "1.1.0", flow: "on-close" });
  });

  it("takes Next start while a download already runs, and arms when that download lands", async () => {
    let finishDownload!: () => void;
    const { controller, updater, states } = setup();
    updater.downloadUpdate = () => new Promise<void>((resolve) => { finishDownload = resolve; });
    updater.emit("update-available", { version: "1.1.0" });
    const download = controller.download();
    assert.equal(states.at(-1)?.status, "downloading");

    const armed = controller.installOnClose();
    assert.equal(states.at(-1)?.flow, "on-close");
    assert.equal(controller.isInstallOnCloseArmed(), false, "nothing is armed before the download lands");
    finishDownload();
    await Promise.all([download, armed]);
    assert.equal(states.at(-1)?.status, "install-on-close");
    assert.equal(controller.isInstallOnCloseArmed(), true);
  });

  it("drops the Next start intent when the download fails, and a later download is only ready", async () => {
    const { controller, updater, states } = setup();
    updater.downloadUpdate = () => Promise.reject(new Error("offline"));
    updater.emit("update-available", { version: "1.1.0" });
    await controller.installOnClose();
    assert.equal(states.at(-1)?.status, "error");
    assert.equal(states.at(-1)?.flow, null);
    assert.equal(controller.isInstallOnCloseArmed(), false);

    updater.downloadUpdate = async () => {};
    await controller.download();
    assert.equal(states.at(-1)?.status, "ready", "the intent died with the failure; nothing arms on its own");
    assert.equal(controller.isInstallOnCloseArmed(), false);
  });

  it("drops the Next start intent on a fresh check", async () => {
    let finishDownload!: () => void;
    const { controller, updater, states } = setup();
    updater.downloadUpdate = () => new Promise<void>((resolve) => { finishDownload = resolve; });
    updater.checkResult = { isUpdateAvailable: true, updateInfo: { version: "1.1.0" } };
    await controller.check();
    const armed = controller.installOnClose();
    await controller.check();
    finishDownload();
    updater.emit("update-downloaded", { version: "1.1.0" });
    await armed;
    assert.equal(states.at(-1)?.status, "ready");
    assert.equal(controller.isInstallOnCloseArmed(), false);
  });

  it("confirms only a matching installed version and clears the marker", async () => {
    const matching = setup({ marker: memoryMarker({ targetVersion: "1.0.0", flow: "restart" }) });
    await matching.controller.initialize();
    assert.equal(matching.states.at(-1)?.status, "updated");
    assert.equal(matching.marker.value, null);

    const mismatch = setup({ marker: memoryMarker({ targetVersion: "1.1.0", flow: "restart" }) });
    await mismatch.controller.initialize();
    assert.equal(mismatch.states.at(-1)?.status, "install-failed");
    assert.equal(mismatch.marker.value, null);
  });
});

it("Store updates remain external and never check or install through electron-updater", async () => {
  const updater = new FakeUpdater();
  updater.checkForUpdates = async () => { throw new Error("must not check"); };
  updater.downloadUpdate = async () => { throw new Error("must not download"); };
  const marker = memoryMarker({ targetVersion: "2.0.0", flow: "restart" });
  const states: UpdateState[] = [];
  const controller = new UpdateController({
    updater, packaged: false, externallyManagedDetail: "Microsoft Store manages updates.",
    currentVersion: () => "1.0.0", marker,
    publish: state => states.push(state), shutdown: async () => { throw new Error("must not shut down"); },
    beforeInstallerHandoff: () => { throw new Error("must not hand off"); },
    onShutdownFailure: () => {},
  });
  await controller.initialize();
  await controller.check();
  await controller.download();
  assert.equal(states.at(-1)?.status, "externally-managed");
  assert.equal(states.at(-1)?.detail, "Microsoft Store manages updates.");
  assert.equal(marker.value?.targetVersion, "2.0.0");
  assert.deepEqual(updater.quitCalls, []);
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
});
