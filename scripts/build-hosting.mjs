import { copyFile, cp, mkdir, rm } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const output = new URL(".firebase-public/", root);
// Start clean so files removed from the app stop shipping.
await rm(output, { recursive: true, force: true });
await mkdir(new URL("assets/", output), { recursive: true });
for (const file of ["index.html", "styles.css", "atlas.js", "globe.js", "tracked-orbits.js", "flyby-layer.js", "mission.html", "mission.css", "mission.js", "mission-flight.js", "mission-risk.js", "mission-map.js", "mission-worker.js", "contracts.html", "contracts.js", "economy.js", "format.js", "cleanup.html", "cleanup.js", "cleanup-mission.js", "workshop.html", "workshop.js", "servicer.js", "congestion.js", "sky.js", "assets/earth.jpg"]) {
  await copyFile(new URL(file, root), new URL(file, output));
}
await cp(new URL("mission-data/", root), new URL("mission-data/", output), { recursive: true });
await copyFile(
  new URL("node_modules/satellite.js/dist/satellite.min.js", root),
  new URL("assets/satellite.min.js", output),
);
await copyFile(
  new URL("node_modules/satellite.js/LICENSE.md", root),
  new URL("assets/satellite-license.txt", output),
);
