import { join } from "node:path";

/** SPEC-016: the installed dev channel keeps both workspace and Electron state separate. */
export function desktopDistribution(channel: string, home: string, appData: string) {
  if (channel !== "production" && channel !== "development" && channel !== "store") throw new Error("Unknown Studio distribution channel");
  const development = channel === "development";
  const store = channel === "store";
  return {
    development,
    store,
    name: development ? "Arke Studio Dev" : "Arke Studio",
    appUserModelId: store ? undefined : development ? "studio.arke.app.dev" : "studio.arke.app",
    workspace: join(home, development ? "ArkeStudioDev" : store ? "ArkeStudioStore" : "ArkeStudio"),
    userData: store ? join(appData, "ArkeStudioStore") : development ? join(appData, "ArkeStudioDev") : undefined,
    allowUpdates: !development && !store,
    allowPathRegistration: !store,
  };
}
