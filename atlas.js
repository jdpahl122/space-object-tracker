const byId = id => document.getElementById(id);
const make = (tag, text) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
};
const typeColors = { Satellite: "#4de4fd", Debris: "#c6ccd9", "Rocket body": "#ad92ff", Unknown: "#8397b4" };
const sampleEpoch = Date.UTC(2026, 10, 29, 17);
const earthRadius = 6371;
const earthGravity = 398600.4418;
let catalog = [
  { name: "International Space Station", label: "ISS", type: "Satellite", owner: "International partnership", size: 109, altitude: 409, tilt: 51.6, node: -12, phase: 42 },
  { name: "Hubble Space Telescope", label: "Hubble", type: "Satellite", owner: "NASA / ESA", size: 13.2, altitude: 540, tilt: 28.5, node: 61, phase: 146 },
  { name: "Landsat 9", label: "Landsat 9", type: "Satellite", owner: "NASA / USGS", size: 6.6, altitude: 705, tilt: 98.2, node: 14, phase: 109 },
  { name: "Sentinel-2A", label: "Sentinel-2A", type: "Satellite", owner: "ESA", size: 3.4, altitude: 786, tilt: 98.6, node: -51, phase: 213 },
  { name: "Sample fragment A", label: "Fragment A", type: "Debris", size: .18, altitude: 620, tilt: 74, node: 43, phase: 65 },
  { name: "Sample fragment B", label: "Fragment B", type: "Debris", size: .8, altitude: 1100, tilt: 36, node: -20, phase: -19 },
  { name: "Sample upper stage A", label: "Upper stage A", type: "Rocket body", size: 7.5, altitude: 850, tilt: 66, node: 54, phase: 161 },
  { name: "Sample upper stage B", label: "Upper stage B", type: "Rocket body", size: 5.4, altitude: 1550, tilt: 29, node: -25, phase: 54 },
];

function orbitPoint(object, angle) {
  const along = object.visualRadius * Math.cos(angle);
  const across = object.visualRadius * Math.sin(angle);
  return [
    along * object.cosNode + across * object.cosTilt * object.sinNode,
    across * object.sinTilt,
    -along * object.sinNode + across * object.cosTilt * object.cosNode,
  ];
}

const markerLayer = byId("markers");
for (const object of catalog) {
  if (object.type === "Satellite") object.status = "Active";
  const radius = earthRadius + object.altitude;
  object.speed = Math.sqrt(earthGravity / radius);
  object.angularSpeed = object.speed / radius;
  // Widen the near-Earth shell for legibility. Propagation uses the actual sample radius.
  object.visualRadius = 1.10 + object.altitude * .00017;
  object.cosNode = Math.cos(radians(object.node));
  object.sinNode = Math.sin(radians(object.node));
  object.cosTilt = Math.cos(radians(object.tilt));
  object.sinTilt = Math.sin(radians(object.tilt));
  object.path = Array.from({ length: 161 }, (_, index) => orbitPoint(object, index / 160 * fullTurn));
  const marker = make("button");
  marker.type = "button";
  marker.className = "marker";
  marker.setAttribute("aria-label", object.name);
  marker.style.setProperty("--tone", typeColors[object.type]);
  marker.append(make("span", object.label));
  marker.addEventListener("click", () => {
    selected = object;
    updateSelection();
    requestDraw();
  });
  object.marker = marker;
  markerLayer.append(marker);
}

for (const [type, color] of Object.entries(typeColors)) {
  const choice = make("label");
  choice.style.setProperty("--tone", color);
  const checkbox = make("input");
  checkbox.type = "checkbox";
  checkbox.name = "type";
  checkbox.value = type;
  choice.append(checkbox, make("span", type));
  byId("type-options").append(choice);

  const item = make("li");
  const dot = make("span");
  dot.className = "dot";
  dot.style.setProperty("--tone", color);
  item.append(dot, make("span", type));
  byId("map-legend").append(item);
}

const filterDefinitions = [
  ["status", "Satellite status", ["Active", "Inactive", "Unknown"].map(status => [
    status, status, object => object.type === "Satellite" && (object.status ?? "Unknown") === status,
  ])],
  ["size", "Size", [["small", "Under 1 m", obj => obj.size != null && obj.size < 1], ["medium", "1–10 m", obj => obj.size >= 1 && obj.size <= 10], ["large", "Over 10 m", obj => obj.size > 10], ["unknown", "Unknown", obj => obj.size == null]]],
  ["owner", "Owner / operator", []],
  ["value", "Estimated value", [["unknown", "Unknown", obj => obj.value == null]]],
  ["difficulty", "Reach difficulty", [["unknown", "Unassessed", obj => obj.difficulty == null]]],
  ["altitude", "Mean altitude", [["low", "Under 600 km", obj => obj.altitude < 600], ["mid", "600–1,000 km", obj => obj.altitude >= 600 && obj.altitude <= 1000], ["high", "Over 1,000 km", obj => obj.altitude > 1000]]],
  ["speed", "Mean orbital speed", [["slow", "Under 7.5 km/s", obj => obj.speed < 7.5], ["fast", "7.5 km/s and above", obj => obj.speed >= 7.5]]],
];

for (const [name, label, choices] of filterDefinitions) {
  const detail = make("details");
  const select = make("select");
  select.name = name;
  select.setAttribute("aria-label", label);
  select.append(new Option("Any", ""));
  for (const [value, text] of choices) select.append(new Option(text, value));
  detail.append(make("summary", label), select);
  byId("filter-options").append(detail);
}

let selected = catalog[0];
let filtered = catalog;
const filterForm = byId("filters");
function updateOwners() {
  const definition = filterDefinitions.find(([name]) => name === "owner");
  definition[2] = [...new Set(catalog.map(object => object.owner).filter(Boolean))].sort()
    .map(owner => [owner, owner, object => object.owner === owner]);
  const select = filterForm.elements.namedItem("owner");
  const value = select.value;
  select.replaceChildren(new Option("Any", ""), ...definition[2].map(([id, label]) => new Option(label, id)));
  if (definition[2].some(([id]) => id === value)) select.value = value;
}

function updateFilters() {
  const values = new FormData(filterForm);
  const search = values.get("search").trim().toLowerCase();
  const types = values.getAll("type");
  const predicates = filterDefinitions.map(([name, , choices]) => (
    choices.find(([value]) => value === values.get(name))?.[2]
  )).filter(Boolean);
  filtered = catalog.filter(object =>
    (!types.length || types.includes(object.type)) &&
    (object.searchText ?? [object.name, object.label, object.owner].join(" ").toLowerCase()).includes(search) &&
    predicates.every(matches => matches(object))
  );
  if (!filtered.includes(selected)) selected = filtered[0] ?? null;
  byId("result-count").textContent = filtered.length + " of " + catalog.length;
  byId("empty").hidden = view.flybys || filtered.length > 0;
  updateSelection();
  requestDraw();
}

function updateSelection() {
  if (manifest) {
    liveMarker.hidden = true;
    liveMarker.firstChild.textContent = selected?.label ?? "";
  } else {
    for (const object of catalog) object.marker.setAttribute("aria-pressed", object === selected);
  }
  byId("object-card").hidden = view.flybys || !selected;
  if (!selected) return;
  byId("object-type").textContent = selected.type === "Satellite" ? selected.type + " · " + (selected.status ?? "Unknown") : selected.type;
  byId("object-dot").style.setProperty("--tone", typeColors[selected.type]);
  byId("object-name").textContent = selected.name;
  byId("object-owner").textContent = selected.owner ?? "Operator unknown";
  metricsAt = null;
  updateMetrics(selected.record ? null : selected.altitude, selected.record ? null : selected.speed);
}

function updateMetrics(altitude, speed) {
  byId("object-altitude").textContent = altitude == null ? "—" : altitude.toLocaleString("en-US", { maximumFractionDigits: 1 }) + " km";
  byId("object-speed").textContent = speed == null ? "—" : speed.toFixed(2) + " km/s";
}

filterForm.addEventListener("input", updateFilters);
filterForm.addEventListener("submit", event => event.preventDefault());
filterForm.addEventListener("reset", () => queueMicrotask(updateFilters));
byId("open-details").addEventListener("click", () => {
  byId("detail-name").textContent = selected.name;
  const rows = [
    ["Object type", selected.type], ["Owner / operator", selected.owner ?? "Unknown"],
    ["Size", selected.size == null ? "Unknown" : selected.size + " m"], ["Altitude", byId("object-altitude").textContent],
    ["Orbital speed", byId("object-speed").textContent], ["Estimated value", "Unknown"],
    ["Reach difficulty", "Unassessed"],
  ];
  if (selected.record) rows.unshift(["NORAD ID", selected.id], ["Element epoch", selected.elements.EPOCH]);
  if (selected.type === "Satellite") rows.push(["Satellite status", selected.status ?? "Unknown"]);
  byId("detail-note").textContent = selected.record
    ? "Positions are SGP4 estimates. Orbital distances are scaled in the visualization."
    : "Sample catalog entry with illustrative measurements and orbital positions.";
  byId("detail-fields").replaceChildren(...rows.map(([label, value]) => {
    const row = make("div");
    row.append(make("dt", label), make("dd", value));
    return row;
  }));
  byId("details").showModal();
});

let seed = 3691;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
}
const sky = document.querySelector(".starfield");
for (let index = 0; index < 220; index++) {
  const star = make("i");
  star.className = "star";
  const size = .6 + random() ** 3 * 1.9;
  Object.assign(star.style, {
    left: random() * 100 + "%", top: random() * 100 + "%",
    opacity: (.13 + random() * .56).toFixed(2), width: size + "px", height: size + "px",
  });
  sky.append(star);
}

const stage = byId("stage");
const globeCanvas = byId("globe");
const orbitCanvas = byId("orbit-paths");
const context = orbitCanvas.getContext("2d");
const drawGlobe = createGlobe(globeCanvas, message => {
  const error = byId("globe-error");
  error.textContent = message;
  error.hidden = false;
});
globeCanvas.addEventListener("texture-ready", requestDraw);
const initialView = { yaw: radians(3), pitch: radians(18), zoom: 1 };
const view = { ...initialView, orbits: false, flybys: false };
const zoomIn = byId("zoom-in");
const zoomOut = byId("zoom-out");
let simulationTime = sampleEpoch;
let playing = false;
let playbackRate = Number(byId("rate").value);
let previousFrame = null;
let animationFrame = null;
let lastClockSecond = null;
let manifest;
let metricsAt = null;
let positionsAt = null;
let cachedObjects = [];
let clickablePoints = [];
const liveMarker = make("span");
liveMarker.className = "marker";
liveMarker.setAttribute("aria-hidden", "true");
liveMarker.setAttribute("aria-pressed", "true");
liveMarker.append(make("span"));
liveMarker.hidden = true;
const clock = byId("clock");
const jumpTime = byId("jump-time");

function updateClock() {
  const second = Math.floor(simulationTime / 1000);
  if (second === lastClockSecond) return;
  lastClockSecond = second;
  const iso = new Date(simulationTime).toISOString();
  clock.textContent = iso.slice(0, 10) + "  " + iso.slice(11, 19) + " UTC";
  if (manifest) {
    const outsideSnapshot = Math.abs(simulationTime - manifest.publishedAt) > 7 * 86_400_000;
    const publishedDate = new Date(manifest.publishedAt).toISOString().slice(0, 10);
    const status = manifest.source + " · snapshot " + publishedDate + " UTC" +
      (outsideSnapshot ? " · selected time is far from this snapshot" : "");
    const label = byId("catalog-status");
    if (label.textContent !== status) label.textContent = status;
  }
}

function setPlaying(next) {
  playing = next;
  previousFrame = null;
  if (!next) positionsAt = null;
  byId("play").disabled = next;
  byId("play").setAttribute("aria-pressed", next);
  byId("stop").disabled = !next;
  if (!next && !jumpTime.matches(":focus")) {
    jumpTime.value = new Date(simulationTime).toISOString().slice(0, 16);
  }
  requestDraw();
}

byId("play").addEventListener("click", () => setPlaying(true));
byId("stop").addEventListener("click", () => setPlaying(false));
byId("rate").addEventListener("change", event => { playbackRate = Number(event.target.value); });
byId("jump-form").addEventListener("submit", event => {
  event.preventDefault();
  const target = Date.parse(jumpTime.value + "Z");
  if (!Number.isFinite(target)) return;
  simulationTime = target;
  positionsAt = null;
  setPlaying(false);
  updateClock();
});

function requestDraw() {
  if (animationFrame === null) animationFrame = requestAnimationFrame(render);
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function render(frameTime) {
  animationFrame = null;
  if (playing) {
    if (previousFrame !== null) simulationTime += Math.min(frameTime - previousFrame, 100) * playbackRate;
    previousFrame = frameTime;
  }
  updateClock();
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  if (!width || !height) return;
  const pixelRatio = Math.min(devicePixelRatio || 1, 1.75);
  for (const canvas of [globeCanvas, orbitCanvas]) {
    const pixelWidth = Math.round(width * pixelRatio);
    const pixelHeight = Math.round(height * pixelRatio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
  }
  const mobile = width <= 760;
  const centerX = width * (mobile ? .5 : view.flybys ? .46 : .58);
  const centerY = height * (mobile ? .51 : .50);
  const radius = (view.flybys ? Math.min(width, height) * .19
    : mobile ? Math.min(width * .35, height * .31) : Math.min(width * .33, height * .43)) * view.zoom;
  const axes = cameraAxes(view.yaw, view.pitch);
  const elapsed = (simulationTime - sampleEpoch) / 1000;
  const date = manifest ? new Date(simulationTime) : null;
  const spin = date ? satellite.gstime(date) : (elapsed / 86164 * fullTurn) % fullTurn;
  drawGlobe({ centerX, centerY, radius, axes, pixelRatio, opacity: view.orbits ? .48 : 1,
    spin });

  function project(point) {
    const x = dot(point, axes.right);
    const y = dot(point, axes.up);
    return {
      x: centerX + x * radius,
      y: centerY - y * radius,
      occluded: dot(point, axes.forward) < 0 && x * x + y * y < 1,
    };
  }

  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);
  if (view.flybys) {
    flybyLayer.draw(context, centerX, centerY, radius, Math.min(centerX, width - centerX, centerY, height - centerY) * .89);
    if (playing) requestDraw();
    return;
  }
  const highlighted = manifest
    ? [...(selected ? [selected] : []), ...(view.orbits ? filtered.slice(0, 12).filter(object => object !== selected) : [])]
    : filtered;
  for (const object of highlighted) {
    if (object !== selected && !view.orbits) continue;
    if (object.record) {
      const bucket = Math.floor(simulationTime / 300_000);
      if (object.pathBucket !== bucket) {
        object.path = trackedOrbits.path(object, bucket * 300_000);
        object.pathBucket = bucket;
      }
    }
    context.beginPath();
    let visible = false;
    for (const point of object.path) {
      if (!point) { visible = false; continue; }
      const screen = project(point);
      if (!screen.occluded) {
        if (visible) context.lineTo(screen.x, screen.y);
        else context.moveTo(screen.x, screen.y);
      }
      visible = !screen.occluded;
    }
    context.strokeStyle = object === selected ? "#ffc453d9" : typeColors[object.type] + "59";
    context.lineWidth = object === selected ? 1.3 : 1;
    context.stroke();
  }

  if (manifest) drawTracked(project, width, height, date, spin, frameTime);
  else for (const object of catalog) {
    if (!filtered.includes(object)) {
      object.marker.hidden = true;
      continue;
    }
    const angle = radians(object.phase) + (elapsed * object.angularSpeed) % fullTurn;
    const screen = project(orbitPoint(object, angle));
    object.marker.hidden = screen.occluded || screen.x < 13 || screen.y < 13 || screen.x > width - 13 || screen.y > height - 13;
    if (!object.marker.hidden) {
      object.marker.style.left = screen.x + "px";
      object.marker.style.top = screen.y + "px";
    }
  }
  if (playing) requestDraw();
}

function drawTracked(project, width, height, date, spin, frameTime) {
  if (positionsAt === null || cachedObjects !== filtered || (playing && frameTime - positionsAt >= 140)) {
    positionsAt = frameTime;
    cachedObjects = filtered;
    for (const object of filtered) object.point = trackedOrbits.at(object, date)?.point;
  }
  clickablePoints = [];
  const pointsByType = new Map(Object.keys(typeColors).map(type => [type, []]));
  for (const object of filtered) {
    if (object === selected || !object.point) continue;
    const screen = project(object.point);
    if (screen.occluded || screen.x < 0 || screen.y < 0 || screen.x >= width || screen.y >= height) continue;
    const point = { ...screen, object };
    clickablePoints.push(point);
    pointsByType.get(object.type).push(point);
  }
  context.globalAlpha = filtered.length > 4000 ? .55 : .85;
  for (const [type, points] of pointsByType) {
    context.fillStyle = typeColors[type];
    context.beginPath();
    for (const { x, y } of points) context.rect(x - 1, y - 1, 2, 2);
    context.fill();
  }
  context.globalAlpha = 1;
  if (!selected) return;
  const current = trackedOrbits.at(selected, date);
  const screen = current && project(current.point);
  liveMarker.hidden = !screen || screen.occluded || screen.x < 13 || screen.y < 13 || screen.x > width - 13 || screen.y > height - 13;
  if (!liveMarker.hidden) {
    liveMarker.style.left = screen.x + "px";
    liveMarker.style.top = screen.y + "px";
  }
  if (metricsAt !== lastClockSecond) {
    metricsAt = lastClockSecond;
    const velocity = current?.state.velocity;
    updateMetrics(current ? satellite.eciToGeodetic(current.state.position, spin).height : null,
      velocity ? Math.hypot(velocity.x, velocity.y, velocity.z) : null);
  }
}

function rotate(yaw, pitch) {
  view.yaw = (view.yaw + yaw) % fullTurn;
  view.pitch = Math.max(-1.48, Math.min(1.48, view.pitch + pitch));
  requestDraw();
}

let drag;
stage.addEventListener("pointerdown", event => {
  if (!event.isPrimary || event.button !== 0 || event.target.closest("button")) return;
  stage.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false };
  stage.classList.add("dragging");
});
stage.addEventListener("pointermove", event => {
  if (event.pointerId !== drag?.id) return;
  drag.moved ||= Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4;
  if (!drag.moved) return;
  rotate((drag.x - event.clientX) * .006, (event.clientY - drag.y) * .006);
  drag.x = event.clientX;
  drag.y = event.clientY;
});
stage.addEventListener("pointerup", event => {
  if (!manifest || view.flybys || event.pointerId !== drag?.id || drag.moved) return;
  const bounds = stage.getBoundingClientRect();
  let nearest, distance = 10;
  for (const point of clickablePoints) {
    const next = Math.hypot(point.x - event.clientX + bounds.left, point.y - event.clientY + bounds.top);
    if (next < distance) { nearest = point.object; distance = next; }
  }
  if (nearest) {
    selected = nearest;
    updateSelection();
    requestDraw();
  }
});
stage.addEventListener("lostpointercapture", event => {
  if (event.pointerId !== drag?.id) return;
  drag = undefined;
  stage.classList.remove("dragging");
});
const arrowDirections = { ArrowLeft: [-.12, 0], ArrowRight: [.12, 0], ArrowUp: [0, .12], ArrowDown: [0, -.12] };
stage.addEventListener("keydown", event => {
  if (event.target !== stage || !Object.hasOwn(arrowDirections, event.key)) return;
  event.preventDefault();
  rotate(...arrowDirections[event.key]);
});

function setZoom(value) {
  view.zoom = Math.max(.55, Math.min(1.65, value));
  zoomIn.disabled = view.zoom >= 1.65;
  zoomOut.disabled = view.zoom <= .55;
  requestDraw();
}
stage.addEventListener("wheel", event => {
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
  if (event.ctrlKey || event.deltaY === 0) return;
  event.preventDefault();
  setZoom(view.zoom * Math.exp(-event.deltaY * unit * .0018));
}, { passive: false });
zoomIn.addEventListener("click", () => setZoom(view.zoom * 1.2));
zoomOut.addEventListener("click", () => setZoom(view.zoom / 1.2));
byId("recenter").addEventListener("click", () => {
  Object.assign(view, initialView);
  if (manifest) view.yaw += satellite.gstime(new Date(simulationTime));
  setZoom(view.zoom);
});
function setView(mode) {
  view.orbits = mode === "orbits";
  view.flybys = mode === "flybys";
  for (const option of ["earth", "orbits", "flybys"]) {
    byId(option + "-view").setAttribute("aria-pressed", option === mode);
  }
  byId("filter-panel").hidden = view.flybys;
  byId("flyby-card").hidden = !view.flybys;
  byId("map-legend").hidden = view.flybys;
  byId("catalog-status").hidden = view.flybys;
  byId("flyby-legend").hidden = !view.flybys;
  markerLayer.hidden = view.flybys;
  byId("empty").hidden = view.flybys || filtered.length > 0;
  updateSelection();
  if (view.flybys) flybyLayer.open(requestDraw);
  requestDraw();
}
for (const mode of ["earth", "orbits", "flybys"]) {
  byId(mode + "-view").addEventListener("click", () => setView(mode));
}
new ResizeObserver(requestDraw).observe(stage);
setPlaying(false);
updateOwners();
updateFilters();

async function loadCatalog() {
  const status = byId("catalog-status");
  try {
    const response = await fetch("/api/catalog");
    if (!response.ok) throw new Error("Catalog unavailable");
    const published = await response.json();
    if (!/^[a-f0-9]{64}$/.test(published.id) || !Number.isFinite(published.publishedAt)) {
      throw new Error("Unsupported catalog manifest");
    }
    const data = await fetch(published.url);
    if (!data.ok || !data.body) throw new Error("Snapshot unavailable");
    const snapshot = await new Response(data.body.pipeThrough(new DecompressionStream("gzip"))).json();
    if (snapshot.schema !== 1 || !snapshot.objects.length) throw new Error("Unsupported catalog snapshot");
    const tracked = snapshot.objects.map(trackedOrbits.prepare);
    selected = tracked.find(object => object.id === "25544") ?? tracked[0];
    catalog = tracked;
    manifest = published;
    markerLayer.replaceChildren(liveMarker);
    simulationTime = published.publishedAt;
    lastClockSecond = null;
    view.yaw += satellite.gstime(new Date(simulationTime));
    setPlaying(false);
    updateOwners();
    updateFilters();
  } catch (error) {
    console.warn("Orbital Atlas is showing its sample catalog.", error);
    status.textContent = "Sample catalog · live snapshot unavailable";
  }
}

loadCatalog();
