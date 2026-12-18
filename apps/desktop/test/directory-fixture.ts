import { generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { contributionKinds, type DirectoryIndex, type DirectoryRelease } from "@arke-studio/contracts";
import { ExtensionDirectory } from "@arke-studio/coordinator";
import { inspectExtension } from "../../../packages/coordinator/src/extensions/archive.js";
import { writeZip } from "../../../packages/coordinator/src/productions/zip.js";
import { signDirectory } from "../../../scripts/extension-catalogue.mjs";

export function signingKey(from: number) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  return { pin: { from, spki }, sign: (draft: DirectoryIndex) => signDirectory(draft, privateKey) };
}

export async function sampleRelease(folder: string, version = "1.0.0") {
  const source = new URL("../../../docs/extensions/" + folder + "/", import.meta.url);
  const manifest = JSON.parse(await readFile(new URL("extension.json", source), "utf8"));
  const files = [{ name: "extension.json", data: Buffer.from(JSON.stringify({ ...manifest, version })) }];
  for (const { bodyPath } of manifest.contributes.skills ?? []) {
    files.push({ name: bodyPath, data: await readFile(new URL(bodyPath, source)) });
  }
  const bytes = await writeZip(files);
  const pack = await inspectExtension(bytes);
  const { id, name, apiVersion } = pack.manifest;
  const item: DirectoryRelease = {
    id, name, version, apiVersion, host: "windows-x64", publisher: "pilot", publisherId: 101, repository: "examples",
    asset: "https://github.com/pilot/examples/releases/download/v" + version + "/" + id + ".arke-extension",
    bytes: bytes.length, sha256: pack.digest, review: "approved", permissions: [],
    categories: contributionKinds(pack.manifest) as DirectoryRelease["categories"],
    sourceCommit: "a".repeat(40), testedStudio: "0.5.184", access: "No extra access on install.",
    license: "AGPL-3.0-only", changes: "Staging example " + version,
  };
  return { item, bytes };
}

export async function directoryFixture(root: string) {
  const first = signingKey(1);
  const second = signingKey(3);
  const skill = await sampleRelease("example");
  const panel = await sampleRelease("inspector");
  const draft: DirectoryIndex = { format: 1, sequence: 1, issued: new Date(Date.now() - 60000).toISOString(),
    expires: new Date(Date.now() + 86400000).toISOString(), releases: [skill.item, panel.item] };
  const requests: string[] = [];
  const remote = { body: first.sign(draft), asset: (url: string) => new Response(new Uint8Array(
    url === panel.item.asset ? panel.bytes : skill.bytes)) };
  const directory = new ExtensionDirectory(root, [first.pin, second.pin], async (url, options) => {
    if (options?.credentials !== "omit" || options.redirect !== "manual" || options.body || options.headers) {
      throw new Error("Unexpected request data.");
    }
    requests.push(String(url));
    return String(url).endsWith("/catalogue/index.json") ? new Response(remote.body) : remote.asset(String(url));
  });
  return { directory, requests, remote, first, second, draft, skill, panel };
}
