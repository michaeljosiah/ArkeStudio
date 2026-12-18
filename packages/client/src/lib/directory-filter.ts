import { supportsRelease, type DirectoryRelease, type ExtensionCatalogue } from "@arke-studio/contracts";

export interface DirectoryFilters {
  query: string;
  kind: string;
  host: string;
  compatible: boolean;
}

export function filterDirectory(releases: DirectoryRelease[], installed: ExtensionCatalogue["packages"], filters: DirectoryFilters) {
  const query = filters.query.trim().toLowerCase();
  return releases.filter(item => {
    // Always show a recall for a local version, even with a search active.
    if (item.review === "withdrawn" || item.review === "delisted") {
      return installed.some(pack => pack.id === item.id && "version" in pack && pack.version === item.version);
    }
    return item.review === "approved" && (!filters.compatible || supportsRelease(item)) &&
      (!filters.host || item.host === filters.host) &&
      (!filters.kind || item.categories.some(kind => kind === filters.kind)) &&
      [item.name, item.id, item.publisher, item.changes].some(text => text.toLowerCase().includes(query));
  });
}
