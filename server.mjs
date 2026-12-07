import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const files = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/mission.html": ["mission.html", "text/html; charset=utf-8"],
  "/mission.css": ["mission.css", "text/css; charset=utf-8"],
  "/mission.js": ["mission.js", "text/javascript; charset=utf-8"],
  "/mission-flight.js": ["mission-flight.js", "text/javascript; charset=utf-8"],
  "/mission-map.js": ["mission-map.js", "text/javascript; charset=utf-8"],
  "/mission-worker.js": ["mission-worker.js", "text/javascript; charset=utf-8"],
  "/mission-risk.js": ["mission-risk.js", "text/javascript; charset=utf-8"],
  "/cleanup.html": ["cleanup.html", "text/html; charset=utf-8"],
  "/cleanup.js": ["cleanup.js", "text/javascript; charset=utf-8"],
  "/cleanup-mission.js": ["cleanup-mission.js", "text/javascript; charset=utf-8"],
  "/workshop.html": ["workshop.html", "text/html; charset=utf-8"],
  "/workshop.js": ["workshop.js", "text/javascript; charset=utf-8"],
  "/servicer.js": ["servicer.js", "text/javascript; charset=utf-8"],
  "/congestion.js": ["congestion.js", "text/javascript; charset=utf-8"],
  "/sky.js": ["sky.js", "text/javascript; charset=utf-8"],
  "/mission-data/cleanup-contracts.js": ["mission-data/cleanup-contracts.js", "text/javascript; charset=utf-8"],
  "/mission-data/cleanup-targets.js": ["mission-data/cleanup-targets.js", "text/javascript; charset=utf-8"],
  "/mission-data/shells-fallback.js": ["mission-data/shells-fallback.js", "text/javascript; charset=utf-8"],
  "/contracts.html": ["contracts.html", "text/html; charset=utf-8"],
  "/contracts.js": ["contracts.js", "text/javascript; charset=utf-8"],
  "/economy.js": ["economy.js", "text/javascript; charset=utf-8"],
  "/format.js": ["format.js", "text/javascript; charset=utf-8"],
  "/mission-data/market-contracts.js": ["mission-data/market-contracts.js", "text/javascript; charset=utf-8"],
  "/mission-data/sites.js": ["mission-data/sites.js", "text/javascript; charset=utf-8"],
  "/mission-data/vehicles.js": ["mission-data/vehicles.js", "text/javascript; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
  "/atlas.js": ["atlas.js", "text/javascript; charset=utf-8"],
  "/globe.js": ["globe.js", "text/javascript; charset=utf-8"],
  "/tracked-orbits.js": ["tracked-orbits.js", "text/javascript; charset=utf-8"],
  "/flyby-layer.js": ["flyby-layer.js", "text/javascript; charset=utf-8"],
  "/assets/satellite.min.js": ["node_modules/satellite.js/dist/satellite.min.js", "text/javascript; charset=utf-8"],
  "/assets/earth.jpg": ["assets/earth.jpg", "image/jpeg"],
};
const port = Number(process.env.ORBITAL_ATLAS_PORT ?? 4173);

createServer(async (request, response) => {
  const path = request.url.split("?")[0];
  if (!Object.hasOwn(files, path)) {
    response.writeHead(404).end();
    return;
  }
  const [file, contentType] = files[path];
  try {
    const content = await readFile(new URL(file, import.meta.url));
    response.writeHead(200, { "Content-Type": contentType }).end(content);
  } catch (error) {
    console.error(error);
    response.writeHead(500).end();
  }
}).listen(port, "127.0.0.1", () => console.log("Orbital Atlas is running at http://127.0.0.1:" + port));
