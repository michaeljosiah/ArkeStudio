import { spawnSync } from "node:child_process";
import { storeConfiguration } from "./store-package.mjs";

// Do not stage or rebuild hundreds of MB before validating the intended Store identity.
storeConfiguration(process.env);
if (process.platform !== "win32") throw new Error("The Store AppX package must be built on Windows");
const env = { ...process.env, ARKE_BUILD_CHANNEL: "store" };
const result = spawnSync("npm.cmd", ["run", "package"], { shell: true, stdio: "inherit", env });
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`Store package failed with exit code ${result.status}`);
