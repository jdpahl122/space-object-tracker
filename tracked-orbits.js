const trackedOrbits = (() => {
  const earthRadiusKm = 6371;
  const gravity = 398600.4418;

  function prepare(object) {
    const record = satellite.json2satrec(object.elements);
    const periodMs = 86_400_000 / object.elements.MEAN_MOTION;
    const meanRadius = Math.cbrt(gravity * (periodMs / 1000 / (2 * Math.PI)) ** 2);
    return {
      ...object, record, periodMs, label: object.id === "25544" ? "ISS" : object.name,
      altitude: meanRadius - earthRadiusKm, speed: Math.sqrt(gravity / meanRadius),
      searchText: [object.name, object.id, object.owner, object.id === "25544" ? "ISS International Space Station" : ""].join(" ").toLowerCase(),
    };
  }

  function visualPoint(x, y, z) {
    const radius = Math.hypot(x, y, z);
    if (!Number.isFinite(radius) || radius < 6300) return null;
    // Expand low orbits and compress distant ones so both remain legible.
    const visualScale = (1.08 + .17 * Math.log1p(Math.max(0, radius - earthRadiusKm) / 350)) / radius;
    return [y * visualScale, z * visualScale, x * visualScale];
  }

  function at(object, date) {
    const state = satellite.propagate(object.record, date);
    if (!state?.position || !state.velocity) return null;
    const { x, y, z } = state.position;
    const point = visualPoint(x, y, z);
    return point && { point, state };
  }

  async function loadCatalogSnapshot(signal) {
    const response = await fetch("/api/catalog", { signal });
    if (!response.ok) throw new Error("Catalog unavailable");
    const published = await response.json();
    if (!/^[a-f0-9]{64}$/.test(published.id) || !Number.isFinite(published.publishedAt)) {
      throw new Error("Unsupported catalog manifest");
    }
    const data = await fetch(published.url, { signal });
    if (!data.ok || !data.body) throw new Error("Snapshot unavailable");
    const snapshot = await new Response(data.body.pipeThrough(new DecompressionStream("gzip"))).json();
    if (snapshot.schema !== 1 || !snapshot.objects?.length) throw new Error("Unsupported catalog snapshot");
    return { published, objects: snapshot.objects };
  }

  function path(object, time) {
    return Array.from({ length: 121 }, (_, index) => {
      return at(object, new Date(time + object.periodMs * index / 120))?.point ?? null;
    });
  }

  return { prepare, at, path, visualPoint, loadCatalogSnapshot };
})();
