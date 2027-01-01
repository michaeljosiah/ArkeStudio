// Issue #4207: the lockfile's electron-builder 26.15.3 supports AppX, not MSIX.
// Never fall back to builder's default fictitious CN=ms or use a direct-install certificate.
export function storeConfiguration(env) {
  const identityName = env.ARKE_STORE_IDENTITY_NAME;
  const publisher = env.ARKE_STORE_PUBLISHER;
  const publisherDisplayName = env.ARKE_STORE_PUBLISHER_DISPLAY_NAME;
  if (!identityName || !/^[A-Za-z0-9.-]{3,50}$/.test(identityName) ||
      !publisher || !publisher.startsWith("CN=") || publisher === "CN=ms" ||
      !publisherDisplayName || !publisherDisplayName.trim()) {
    throw new Error("Set ARKE_STORE_IDENTITY_NAME, ARKE_STORE_PUBLISHER and ARKE_STORE_PUBLISHER_DISPLAY_NAME exactly as shown in Partner Center");
  }
  if (env.WIN_CSC_LINK || env.CSC_LINK) throw new Error("Store-only packaging must not use NSIS signing credentials");
  // AppXTarget substitutes these directly into XML, rather than escaping them.
  const escape = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("'", "&apos;").replaceAll('"', "&quot;");
  return {
    appx: {
      identityName,
      publisher: escape(publisher),
      publisherDisplayName: escape(publisherDisplayName),
    },
  };
}

// Pass a resolved file to the builder, not an object with "extends": in 26.15.3 the
// object form auto-loads the default YAML too, overriding output/publish and doubling
// extraResources. Explicitly replace the merged target (arrays are concatenated).
export async function resolveStoreConfiguration(projectDir, env) {
  const { getConfig } = await import("app-builder-lib/out/util/config/config.js");
  const config = await getConfig(projectDir, "electron-builder.store.yml", storeConfiguration(env));
  delete config.extends;
  config.win.target = [{ target: "appx", arch: ["x64"] }];
  if (config.publish !== null || config.directories.output !== "release-store") {
    throw new Error("Store package cannot use production publishing or output");
  }
  return config;
}
