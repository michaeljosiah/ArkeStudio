import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { resolveStoreConfiguration, storeConfiguration } from "../scripts/store-package.mjs";

const env = {
  ARKE_STORE_IDENTITY_NAME: "TestOnly.ArkeStudio",
  ARKE_STORE_PUBLISHER: "CN=Test & Example",
  ARKE_STORE_PUBLISHER_DISPLAY_NAME: "Test & Example",
};

it("requires explicit Store identity and isolates production signing credentials", () => {
  assert.throws(() => storeConfiguration({}), /Partner Center/);
  assert.throws(() => storeConfiguration({ ...env, ARKE_STORE_PUBLISHER: "CN=ms" }), /Partner Center/);
  assert.throws(() => storeConfiguration({ ...env, WIN_CSC_LINK: "certificate" }), /signing credentials/);
  assert.throws(() => storeConfiguration({ ...env, CSC_LINK: "certificate" }), /signing credentials/);
  assert.throws(() => storeConfiguration({ ...env, ARKE_STORE_IDENTITY_NAME: "wrong name" }), /Partner Center/);
  const config = storeConfiguration(env);
  assert.equal(config.appx.identityName, env.ARKE_STORE_IDENTITY_NAME);
  assert.equal(config.appx.publisher, "CN=Test &amp; Example");
  assert.equal(config.appx.publisherDisplayName, "Test &amp; Example");
});

it("resolves the actual pinned builder configuration without production feed or duplicated resources", async () => {
  const { getConfig, validateConfiguration } = await import("app-builder-lib/out/util/config/config.js");
  const { DebugLogger } = await import("builder-util");
  const root = fileURLToPath(new URL("../", import.meta.url));
  const config = await resolveStoreConfiguration(root, env);
  await validateConfiguration(config, new DebugLogger(false));
  const base = await getConfig(root, "electron-builder.yml", null);
  assert.deepEqual(config.win.target, [{ target: "appx", arch: ["x64"] }]);
  assert.deepEqual(config.extraResources, base.extraResources);
  assert.deepEqual(config.files, base.files);
  assert.equal(config.publish, null);
  assert.equal(config.directories.output, "release-store");
  assert.equal(config.afterPack, base.afterPack);
  assert.equal(config.appx.electronUpdaterAware, false);
  assert.equal(config.extends, undefined);
});
