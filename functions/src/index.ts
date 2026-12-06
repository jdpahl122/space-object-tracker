import { onRequest } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { logger } from "firebase-functions";

export const refreshCatalog = onSchedule({
  schedule: "37 */2 * * *",
  timeZone: "UTC",
  region: "us-central1",
  maxInstances: 1,
  concurrency: 1,
  retryCount: 0,
  timeoutSeconds: 540,
  memory: "1GiB",
}, async () => {
  const { publishCatalog } = await import("./catalog.js");
  const manifest = await publishCatalog();
  logger.info("Orbital catalog published", { count: manifest.count, id: manifest.id });
});

export const refreshFlybys = onSchedule({
  schedule: "23 5 * * *",
  timeZone: "UTC",
  region: "us-central1",
  maxInstances: 1,
  concurrency: 1,
  retryCount: 0,
}, async () => {
  const { publishFlybys } = await import("./flybys.js");
  const result = await publishFlybys();
  logger.info("JPL close approaches published", { count: result.events.length });
});

export const catalog = onRequest({ region: "us-central1", maxInstances: 5 }, async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.set("Allow", "GET, HEAD").status(405).end();
    return;
  }
  response.set("Cache-Control", "no-store");
  const { services } = await import("./catalog.js");
  const { bucket, current } = services();
  const manifest = (await current.get()).data();
  if (!manifest) {
    response.status(404).json({ message: "No catalog snapshot has been published yet." });
    return;
  }
  const { id, count, compressedBytes, publishedAt, source, groups, newestEpoch } = manifest;
  const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  const storageOrigin = emulator ? "http://" + emulator : "https://firebasestorage.googleapis.com";
  const url = storageOrigin + "/v0/b/" + bucket.name + "/o/" +
    encodeURIComponent("snapshots/" + id + ".json.gz") + "?alt=media";
  response.set("Cache-Control", "public, max-age=60, s-maxage=300").json({
    id, count, compressedBytes, publishedAt, source, groups, newestEpoch, url,
  });
});

export const flybys = onRequest({ region: "us-central1", maxInstances: 5 }, async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.set("Allow", "GET, HEAD").status(405).end();
    return;
  }
  response.set("Cache-Control", "no-store");
  const { services } = await import("./catalog.js");
  const { db } = services();
  const catalog = (await db.doc("catalog/flybys").get()).data();
  if (!catalog) {
    response.status(404).json({ message: "Close approaches have not been imported yet." });
    return;
  }
  const { source, publishedAt, events, total } = catalog;
  response.set("Cache-Control", "public, max-age=60, s-maxage=300").json({ source, publishedAt, events, total });
});
