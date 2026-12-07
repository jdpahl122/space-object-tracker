// The live sky as the game sees it: shell congestion plus the current orbit of every cleanup target.
//
// The catalog snapshot is 1.3 MB compressed, so each published snapshot is processed once and only the small
// result is kept in localStorage. Pages that don't draw the sky (the contract board, the workshop) read the cached
// result. When the live catalog can't be reached the game uses the profile committed with the code, so it still runs.

import { computeShells, orbitSummary, setProfile } from "./congestion.js";
import { fallbackShells, fallbackSnapshot } from "./mission-data/shells-fallback.js";
import { targetIds } from "./mission-data/cleanup-targets.js";

const cacheKey = "orbital-atlas-sky-v1";

function readCache() {
  try {
    const stored = JSON.parse(localStorage.getItem(cacheKey));
    if (stored?.snapshotId && Array.isArray(stored.shells) && stored.shells.length && stored.orbits) return stored;
  } catch { /* A cache that can't be read is the same as none. */ }
  return null;
}

function writeCache(sky) {
  try { localStorage.setItem(cacheKey, JSON.stringify(sky)); }
  catch { /* Continue without a cache. */ }
}

const targetOrbits = objects => {
  const wanted = new Set(targetIds);
  const orbits = {};
  for (const object of objects) {
    if (!wanted.has(object.id)) continue;
    const summary = orbitSummary(object.elements);
    orbits[object.id] = {
      meanKm: Math.round(summary.meanKm), perigeeKm: Math.round(summary.perigeeKm), apogeeKm: Math.round(summary.apogeeKm),
      inclinationDegrees: Number(summary.inclinationDegrees.toFixed(2)), epoch: object.elements.EPOCH,
      name: object.name, type: object.type, status: object.status, owner: object.owner,
    };
  }
  return orbits;
};

// Download and process the snapshot the manifest names.
export async function processSnapshot(published, signal) {
  const data = await fetch(published.url, { signal });
  if (!data.ok || !data.body) throw new Error("Snapshot unavailable");
  const snapshot = await new Response(data.body.pipeThrough(new DecompressionStream("gzip"))).json();
  if (snapshot.schema !== 1 || !snapshot.objects?.length) throw new Error("Unsupported catalog snapshot");
  return {
    snapshotId: published.id, publishedAt: published.publishedAt, count: snapshot.objects.length,
    shells: computeShells(snapshot.objects), orbits: targetOrbits(snapshot.objects),
  };
}

// Returns { shells, orbits, source, publishedAt, count }. source is "live", "cached" or "fallback".
export async function loadSky({ signal } = {}) {
  const cached = readCache();
  try {
    const response = await fetch("/api/catalog", { signal: signal ?? AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error("Catalog unavailable");
    const published = await response.json();
    if (!/^[a-f0-9]{64}$/.test(published.id) || !Number.isFinite(published.publishedAt)) throw new Error("Unsupported catalog manifest");
    if (cached?.snapshotId === published.id) {
      setProfile(cached.shells);
      return { ...cached, source: "live" };
    }
    const sky = await processSnapshot(published, signal ?? AbortSignal.timeout(90_000));
    writeCache(sky);
    setProfile(sky.shells);
    return { ...sky, source: "live" };
  } catch (error) {
    if (error?.name !== "AbortError") console.warn("Orbital Atlas is using its saved sky.", error);
  }
  if (cached) {
    setProfile(cached.shells);
    return { ...cached, source: "cached" };
  }
  return {
    shells: fallbackShells, orbits: {}, source: "fallback", snapshotId: null, count: fallbackSnapshot.objects,
    publishedAt: Date.parse(fallbackSnapshot.date + "T00:00:00Z"),
  };
}

export const describeSky = sky => sky.source === "live"
  ? `Live catalog · ${sky.count.toLocaleString("en-US")} objects`
  : sky.source === "cached"
    ? `Saved catalog · ${sky.count.toLocaleString("en-US")} objects`
    : `Built-in sky from ${fallbackSnapshot.date} · ${fallbackSnapshot.objects.toLocaleString("en-US")} objects`;
