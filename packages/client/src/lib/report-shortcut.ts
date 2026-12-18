// Only the user's choice of keyboard binding lives here. No passage, report,
// package identity or grant is saved.
const preference = "arke.selection-report-shortcut";

export function shortcutEnabled() {
  try { return localStorage.getItem(preference) !== "off"; } catch { return false; }
}

export function setShortcut(enabled: boolean) {
  try { localStorage.setItem(preference, enabled ? "on" : "off"); } catch { return false; }
  return enabled;
}
