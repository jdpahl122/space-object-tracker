importScripts("./assets/satellite.min.js", "./tracked-orbits.js");

const flightModule = import("./mission-flight.js");
const congestionModule = import("./congestion.js");
const frameCache = new Map();
let context;

async function loadTraffic() {
  const { trainingTraffic } = await flightModule;
  let published, objects;
  try {
    const snapshot = await trackedOrbits.loadCatalogSnapshot(AbortSignal.timeout(6500));
    published = snapshot.published;
    objects = snapshot.objects;
  } catch {
    // The local preview can run with only static files.
  }
  // Some element sets carry epochs after the snapshot was built. Anchor on the newest epoch that has already passed.
  const epoch = Math.min(Date.parse(published?.newestEpoch), published?.publishedAt ?? Infinity)
    || published?.publishedAt || Date.UTC(2026, 10, 29);
  const id = published?.id ?? "training-v1";
  return { id, epoch, catalog: objects ?? trainingTraffic({ start: epoch }), published, candidates: new Map() };
}

// Objects that can reach a contract's flight shell. Built once per contract, since the shells differ.
function candidatesFor(traffic, contract, earthRadius) {
  if (!traffic.candidates.has(contract.id)) {
    const limit = earthRadius + contract.altitudeKm + 140;
    const selected = traffic.catalog.filter(object => {
      if (!object.elements) return object.radius <= limit;
      const { MEAN_MOTION, ECCENTRICITY } = object.elements;
      const meanRadius = Math.cbrt(398600.4418 * (86400 / (2 * Math.PI * MEAN_MOTION)) ** 2);
      // Include eccentric orbits crossing the flight's altitude range. Leave margin around mean elements.
      return meanRadius * (1 - ECCENTRICITY) <= limit && meanRadius * (1 + ECCENTRICITY) >= earthRadius - 60;
    });
    traffic.candidates.set(contract.id, selected.map(object => ({
      object, record: object.elements ? satellite.json2satrec(object.elements) : null,
    })));
  }
  return traffic.candidates.get(contract.id);
}

async function startFlight(traffic, attempt, contractId) {
  const { makeScenario, exerciseTraffic, validAttempt, getContract, earthRadius } = await flightModule;
  if (!validAttempt(attempt)) throw new Error("Invalid flight attempt");
  const contract = getContract(contractId);
  if (!contract) throw new Error("Unknown contract");
  const { id, epoch, catalog, published } = traffic;
  const candidates = candidatesFor(traffic, contract, earthRadius);
  const scenario = makeScenario(contract, id, epoch, attempt);
  const exercise = exerciseTraffic(scenario);
  frameCache.clear();
  context = { scenario, objects: [...exercise.map(object => ({ object, record: null })), ...candidates] };
  postMessage({
    type: "ready", scenario, display: [...exercise, ...catalog], count: catalog.length,
    screened: candidates.length, source: published ? "Catalog snapshot" : "Training catalog",
    publishedEpoch: published?.newestEpoch,
  });
}

function positionAt(entry, time, date, circularPosition) {
  if (!entry.record) return circularPosition(entry.object, time);
  const point = satellite.propagate(entry.record, date)?.position;
  return point ? [point.x, point.y, point.z] : null;
}

function frameAt(time, circularPosition) {
  if (frameCache.has(time)) return frameCache.get(time);
  const date = new Date(time);
  const frame = new Float32Array(context.objects.length * 3);
  context.objects.forEach((entry, i) => {
    const point = positionAt(entry, time, date, circularPosition);
    const offset = i * 3;
    frame[offset] = point?.[0] ?? NaN;
    frame[offset + 1] = point?.[1] ?? NaN;
    frame[offset + 2] = point?.[2] ?? NaN;
  });
  frameCache.set(time, frame);
  return frame;
}

function refine(entry, estimate, plan, flight, circularPosition, vehiclePosition, screenStep) {
  const distance = time => {
    const point = positionAt(entry, time, new Date(time), circularPosition);
    if (!point) return Infinity;
    const path = vehiclePosition(plan, flight, time);
    return Math.hypot(point[0] - path[0], point[1] - path[1], point[2] - path[2]);
  };
  let left = Math.max(flight.launch, estimate - screenStep);
  let right = Math.min(flight.arrival, estimate + screenStep);
  for (let iteration = 0; iteration < 24; iteration++) {
    const first = left + (right - left) / 3;
    const second = right - (right - left) / 3;
    if (distance(first) < distance(second)) right = second;
    else left = first;
  }
  const time = Math.round((left + right) / 2);
  return { id: entry.object.id, time, distanceKm: distance(time), object: entry.object };
}

async function screen(plan) {
  const { screenStep, flightPlan, circularPosition, vehiclePosition, chanceOfImpact, shellMultiplier, getContract } = await flightModule;
  const { scenario, objects } = context;
  const flight = flightPlan(scenario, plan);
  const distances = new Float64Array(objects.length).fill(Infinity);
  const times = new Float64Array(objects.length);
  let previous = frameAt(flight.launch, circularPosition);
  let from = vehiclePosition(plan, flight, flight.launch);

  for (let time = flight.launch + screenStep; time <= flight.arrival; time += screenStep) {
    const next = frameAt(time, circularPosition);
    const to = vehiclePosition(plan, flight, time);
    // Estimate closest approach anywhere along this interval, rather than just at each sample.
    for (let i = 0, offset = 0; i < objects.length; i++, offset += 3) {
      const x = previous[offset] - from[0];
      const y = previous[offset + 1] - from[1];
      const z = previous[offset + 2] - from[2];
      const dx = next[offset] - to[0] - x;
      const dy = next[offset + 1] - to[1] - y;
      const dz = next[offset + 2] - to[2] - z;
      const speedSquared = dx * dx + dy * dy + dz * dz;
      const fraction = speedSquared ? Math.max(0, Math.min(1, -(x * dx + y * dy + z * dz) / speedSquared)) : 0;
      const rx = x + fraction * dx;
      const ry = y + fraction * dy;
      const rz = z + fraction * dz;
      const squared = rx * rx + ry * ry + rz * rz;
      if (squared < distances[i]) {
        distances[i] = squared;
        times[i] = time - (1 - fraction) * screenStep;
      }
    }
    previous = next;
    from = to;
  }
  const closest = Array.from(distances.keys()).filter(index => Number.isFinite(distances[index]))
    .sort((a, b) => distances[a] - distances[b]);
  const refinementRange = Math.max(18, Math.sqrt(distances[closest[Math.min(4, closest.length - 1)]] ?? 0)) + 8;
  const contacts = closest.filter(index => distances[index] <= refinementRange ** 2)
    .map(index => refine(objects[index], times[index], plan, flight, circularPosition, vehiclePosition, screenStep))
    .sort((a, b) => a.distanceKm - b.distanceKm);
  return {
    contacts: contacts.slice(0, 4),
    hazardous: contacts.filter(contact => contact.distanceKm < 18),
    risk: chanceOfImpact(contacts, shellMultiplier(getContract(scenario.contractId))),
  };
}

let traffic;
self.onmessage = async ({ data }) => {
  try {
    const source = await (traffic ??= loadTraffic());
    if (data.type === "start") {
      // The page sends the congestion profile it loaded, so both threads price the same sky.
      if (Array.isArray(data.shells) && data.shells.length) (await congestionModule).setProfile(data.shells);
      await startFlight(source, data.attempt, data.contractId);
    } else if (data.type === "screen") {
      const { validPlan } = await flightModule;
      if (!validPlan(data.plan, context.scenario)) throw new Error("Invalid flight plan");
      postMessage({ type: "screen", request: data.request, ...await screen(data.plan) });
    }
  } catch {
    postMessage({ type: "error", request: data.request });
  }
};
