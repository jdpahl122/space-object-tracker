import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../node_modules/firebase-tools/lib/bin/firebase.js", import.meta.url));
const emulator = spawn(process.execPath, [
  cli, "emulators:start", "--project", "demo-orbital-atlas",
  "--import=.firebase-data", "--export-on-exit=.firebase-data",
], {
  stdio: "inherit",
  // WSL discovery can take longer when dependencies are on a Windows drive.
  env: { ...process.env, FUNCTIONS_DISCOVERY_TIMEOUT: process.env.FUNCTIONS_DISCOVERY_TIMEOUT ?? "60" },
});
emulator.on("exit", code => { process.exitCode = code ?? 1; });
