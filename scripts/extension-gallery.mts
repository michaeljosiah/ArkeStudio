// Static output only. The checker supplies a verified catalogue after checking the assets.
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { supportsRelease, type DirectoryIndex, type DirectoryRelease } from "@arke-studio/contracts";
import { filterDirectory } from "../packages/client/src/lib/directory-filter.js";

const studio = "https://github.com/michaeljosiah/ArkeStudio";
const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

function page(index: DirectoryIndex, heading: string, body: string) {
  const expires = new Date(index.expires).toLocaleString("en-GB", {
    timeZone: "UTC", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; base-uri 'none'">
<title>${escape(heading)} · Arke Studio</title>
<link rel="stylesheet" href="gallery.css"><script defer src="gallery.js"></script></head>
<body data-issued="${index.issued}" data-expires="${index.expires}">
<header><a href="index.html">Arke Studio / Extensions</a>
<a href="${studio}/blob/main/docs/extensions/README.md">Create a pack</a></header>
<main><h1>${escape(heading)}</h1>
<p>Catalogue ${index.sequence} · Expires <time datetime="${index.expires}">${expires} UTC</time></p>
<p id="status" role="status">Browse only. Refresh the catalogue in Studio to check availability.</p>
${body}</main>
<footer><a href="${studio}/issues/new?template=extension-report.yml">Report a listing</a>
<a href="${studio}/blob/main/CONTRIBUTING.md#reporting-a-security-issue">Report a security issue privately</a></footer>
</body></html>`;
}

function browse(index: DirectoryIndex) {
  const available = filterDirectory(index.releases, [], { query: "", kind: "", host: "", compatible: true });
  const kinds = [...new Set(available.flatMap(item => item.categories))].sort();
  const cards = available.map(item => {
    const search = [item.name, item.id, item.publisher, item.changes].map(text => text.toLowerCase());
    return `<li data-search="${escape(JSON.stringify(search))}" data-kinds="${item.categories.join(" ")}">
      <h2><a href="pack-${item.id}.html">${escape(item.name)}</a></h2>
      <p>${item.publisher} · ${item.version} · ${item.categories.join(", ")}</p>
      <p>${escape(item.changes)}</p></li>`;
  });
  const recalls = index.releases.filter(item => item.review === "withdrawn" || item.review === "delisted");
  return page(index, "Explore extensions", `<p>Free packs for Windows x64 · API 1. Some features may use paid services.</p>
    <div id="filters" hidden><label>Search <input type="search" id="query" placeholder="Name, publisher or change"></label>
    <label>Contribution <select id="kind"><option value="">All types</option>
    ${kinds.map(kind => "<option>" + kind + "</option>").join("")}</select></label></div>
    <p id="empty" role="status" ${cards.length ? "hidden" : ""}>No matching packs.</p>
    <ul>${cards.join("")}</ul>
    ${recalls.length ? "<h2>Advisories</h2>" : ""}
    ${recalls.map(item => `<p><a href="pack-${item.id}.html#v${item.version}">${item.id} ${item.version} · ${item.review}</a></p>`).join("")}`);
}

function release(item: DirectoryRelease) {
  const root = "https://github.com/" + item.publisher + "/" + item.repository;
  const available = item.review === "approved" && supportsRelease(item);
  const state = available ? "Reviewed" : item.review === "approved" ? "Incompatible" : item.review;
  return `<article id="v${item.version}"><h2>${item.version} · ${state}</h2>
    <p>${escape(item.changes)}</p>
    <p>${item.publisher} · ${item.host} · API ${item.apiVersion} · Tested in Studio ${item.testedStudio}</p>
    <p>Access and possible costs · ${escape(item.access)}</p>
    <p>Licence · ${escape(item.license)} · ${item.bytes} bytes</p>
    <p>SHA-256 <code>${item.sha256}</code></p>
    <p><a href="${root}/tree/${item.sourceCommit}">Source for ${item.version}</a> · <a href="${root}/issues">Publisher support</a></p>
    ${available ? `<p>In Studio, open Settings → Extensions → Refresh catalogue. Check the publisher, access and version before choosing Download and review.</p>
      <a hidden data-asset="${escape(item.asset)}">Download ${item.id} ${item.version} for local review</a>`
    : "<p>Unavailable. Avoid installing this version.</p>"}</article>`;
}

export async function writeGallery(index: DirectoryIndex, output: string, media = "catalogue/gallery") {
  // Require a fresh folder so an older download page cannot survive a withdrawal.
  await mkdir(output);
  for (const file of ["gallery.css", "gallery.js"]) {
    await copyFile(new URL("./gallery/" + file, import.meta.url), join(output, file));
  }
  for (const id of new Set(index.releases.map(item => item.id))) {
    const versions = index.releases.filter(row => row.id === id).sort((a, b) =>
      Number(b.review === "approved") - Number(a.review === "approved"));
    const current = versions[0]!;
    let example = "";
    if (current.review === "approved" && supportsRelease(current)) {
      const file = "pack-" + id;
      const read = async (suffix: string) => readFile(join(media, file + suffix), "utf8").catch(missing);
      const copy = await read(".txt");
      const alt = await read(".alt.txt");
      if (copy) example = "<p>" + escape(copy) + "</p>";
      if (alt?.trim() && await copyFile(join(media, file + ".png"), join(output, file + ".png")).then(() => true, missing)) {
        example += `<img src="${file}.png" alt="${escape(alt.trim())}">`;
      }
    }
    const body = `<p>${id} · ${current.categories.join(", ")}</p>` + example + versions.map(release).join("");
    await writeFile(join(output, "pack-" + id + ".html"), page(index, current.name, body));
  }
  await writeFile(join(output, "index.html"), browse(index));
}

function missing(error: NodeJS.ErrnoException) {
  if (error.code !== "ENOENT") throw error;
  return undefined;
}
