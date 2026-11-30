import { launchSites } from "./mission-data/sites.js";
import { circularPosition, earthRadius, gatePosition, launchSitePosition, minute, vehiclePosition } from "./mission-flight.js";

const trafficStyles = {
  Satellite: { color: "#69d9f3", size: 1.35, opacity: .44 },
  Debris: { color: "#d9a9fa", size: 1.6, opacity: .62 },
  "Rocket body": { color: "#e4bee9", size: 1.8, opacity: .66 },
  Unknown: { color: "#9faed1", size: 1.4, opacity: .54 },
  Exercise: { color: "#ffb572", size: 3.5, opacity: .95 },
};
const frameInterval = minute;
const minutesPerDay = 1440;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const visual = position => trackedOrbits.visualPoint(...position);
const sample = (start, end, count, position) => Array.from({ length: count }, (_, index) =>
  position(start + (end - start) * index / (count - 1))
);
const prepare = object => object.elements ? trackedOrbits.prepare(object) : object;
const at = (object, time, date) => object.elements
  ? trackedOrbits.at(object, date)?.point : visual(circularPosition(object, time));

export function createMissionMap(container, earth, canvas, fallback, vehicleName) {
  const pen = canvas.getContext("2d");
  const globe = createGlobe(earth, () => { fallback.hidden = false; });
  const defaultAxes = cameraAxes(1.08, 0.37);
  const stars = Array.from({ length: 175 }, (_, index) => [
    (index * 0.61803398875) % 1, (index * 0.41421356237 + .11) % 1, index % 13 === 0 ? 1.1 : .52,
  ]);
  let traffic = [];
  let trafficByType = new Map();
  const trafficFrames = new Map();
  let context, route, gateTrack, selected, selectedTrack, sketchedTracks, lastTime, lastFocus;

  function setTraffic(objects, epoch) {
    traffic = objects.map(prepare);
    trafficByType = new Map(Object.keys(trafficStyles).map(type => [type, []]));
    traffic.forEach((object, index) => {
      (trafficByType.get(object.type) ?? trafficByType.get("Unknown")).push(index);
    });
    const stride = Math.max(1, Math.floor(traffic.length / 17));
    sketchedTracks = traffic.filter((_, index) => index % stride === 0).slice(0, 19).map(object => {
      const period = object.periodMs ?? 94 * minute;
      return sample(epoch, epoch + period, 81, time => at(object, time, new Date(time)));
    });
    trafficFrames.clear();
  }

  function trafficFrame(time) {
    const cached = trafficFrames.get(time);
    if (cached) return cached;
    const julian = satellite.jday(new Date(time));
    const frame = new Float32Array(traffic.length * 3).fill(NaN);
    traffic.forEach((object, index) => {
      const record = object.record;
      const position = record
        ? satellite.sgp4(record, (julian - record.jdsatepoch) * minutesPerDay)?.position
        : null;
      const point = record
        ? position && trackedOrbits.visualPoint(position.x, position.y, position.z)
        : visual(circularPosition(object, time));
      if (point) frame.set(point, index * 3);
    });
    if (trafficFrames.size === 6) trafficFrames.delete(trafficFrames.keys().next().value);
    trafficFrames.set(time, frame);
    return frame;
  }

  function setFlight(scenario, plan, flight) {
    if (context?.scenario !== scenario || context.plan.siteId !== plan.siteId) {
      gateTrack = sample(scenario.start, scenario.start + 96 * minute, 121, time => visual(gatePosition(scenario, plan.siteId, time)));
    }
    context = { scenario, plan, flight };
    route = sample(flight.launch, flight.arrival, 121, time => visual(vehiclePosition(plan, flight, time)));
  }

  function setContact(contact) {
    if (selected?.id === contact?.object.id) return;
    selected = contact && prepare(contact.object);
    selectedTrack = selected && sample(contact.time, contact.time + (selected.periodMs ?? 94 * minute), 101,
      time => at(selected, time, new Date(time)));
  }

  function draw(time, focus = lastFocus) {
    lastTime = time;
    lastFocus = focus;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height || !Number.isFinite(time)) return;
    const scale = Math.min(devicePixelRatio, 2);
    for (const layer of [earth, canvas]) {
      const bufferWidth = Math.round(width * scale);
      const bufferHeight = Math.round(height * scale);
      if (layer.width !== bufferWidth || layer.height !== bufferHeight) {
        layer.width = bufferWidth;
        layer.height = bufferHeight;
      }
    }
    const centerX = width * .50;
    const centerY = height * .50;
    const radius = Math.min(width * .29, height * .315);
    fallback.style.left = `${centerX}px`;
    fallback.style.top = `${centerY}px`;
    fallback.style.width = fallback.style.height = `${radius * 2}px`;
    const date = new Date(time);
    const { scenario, plan, flight } = context ?? {};
    const vehicle = context && visual(vehiclePosition(plan, flight, time));
    const gate = context && visual(gatePosition(scenario, plan.siteId, time));
    const pad = context && launchSitePosition(plan.siteId, time);
    const site = pad && [pad[1] / earthRadius, pad[2] / earthRadius, pad[0] / earthRadius];
    const contact = selected && at(selected, time, date);
    const target = focus === "contact" ? contact : focus === "gate" ? gate : focus === "vehicle" ? vehicle : null;
    const axes = target ? cameraAxes(Math.atan2(target[0], target[2]) + .67,
      Math.max(-.64, Math.min(.64, Math.atan2(target[1], Math.hypot(target[0], target[2])) - .11))) : defaultAxes;
    globe({ centerX, centerY, radius, axes, spin: satellite.gstime(date), opacity: 1, pixelRatio: scale });
    if (!pen) return;
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    pen.clearRect(0, 0, width, height);
    for (const [x, y, size] of stars) {
      if (Math.hypot(x * width - centerX, y * height - centerY) < radius) continue;
      pen.fillStyle = "#a8bfd850";
      pen.fillRect(x * width, y * height, size, size);
    }

    const project = point => {
      if (!point) return null;
      const x = dot(point, axes.right);
      const y = dot(point, axes.up);
      return {
        x: centerX + x * radius,
        y: centerY - y * radius,
        visible: dot(point, axes.forward) >= 0 || x * x + y * y > 1,
      };
    };

    function line(points, color, weight, dash = []) {
      pen.beginPath();
      pen.strokeStyle = color;
      pen.lineWidth = weight;
      pen.setLineDash(dash);
      let started = false;
      for (const point of points) {
        const p = project(point);
        if (!p?.visible) { started = false; continue; }
        if (started) pen.lineTo(p.x, p.y);
        else pen.moveTo(p.x, p.y);
        started = true;
      }
      pen.stroke();
      pen.setLineDash([]);
    }

    for (const track of sketchedTracks ?? []) line(track, "#6895bf23", .7);
    const baseTime = Math.floor(time / frameInterval) * frameInterval;
    const fraction = (time - baseTime) / frameInterval;
    const before = trafficFrame(baseTime);
    const after = fraction ? trafficFrame(baseTime + frameInterval) : before;
    const [rightX, rightY, rightZ] = axes.right;
    const [upX, upY, upZ] = axes.up;
    const [forwardX, forwardY, forwardZ] = axes.forward;
    // Interpolate the background cloud between SGP4 updates. The selected contact uses the exact preview time.
    for (const [type, indices] of trafficByType) {
      if (!indices.length) continue;
      const { color, size, opacity } = trafficStyles[type];
      const half = size / 2;
      pen.fillStyle = color;
      pen.globalAlpha = opacity;
      pen.beginPath();
      for (const index of indices) {
        if (traffic[index].id === selected?.id) continue;
        const offset = index * 3;
        const x = before[offset] + (after[offset] - before[offset]) * fraction;
        const y = before[offset + 1] + (after[offset + 1] - before[offset + 1]) * fraction;
        const z = before[offset + 2] + (after[offset + 2] - before[offset + 2]) * fraction;
        if (!Number.isFinite(x)) continue;
        const right = x * rightX + y * rightY + z * rightZ;
        const up = x * upX + y * upY + z * upZ;
        if (right * right + up * up <= 1 && x * forwardX + y * forwardY + z * forwardZ < 0) continue;
        const left = centerX + right * radius - half;
        const top = centerY - up * radius - half;
        if (left < width && left + size >= 0 && top < height && top + size >= 0) pen.rect(left, top, size, size);
      }
      pen.fill();
    }
    pen.globalAlpha = 1;

    function marker(point, color, label, ring, labelBelow = false) {
      const p = project(point);
      if (!p?.visible) return;
      pen.beginPath();
      pen.arc(p.x, p.y, ring, 0, fullTurn);
      pen.strokeStyle = color;
      pen.lineWidth = 1.2;
      pen.stroke();
      pen.beginPath();
      pen.arc(p.x, p.y, 3, 0, fullTurn);
      pen.fillStyle = color;
      pen.fill();
      if (!label || width < 500) return;
      pen.font = "600 10px ui-monospace, monospace";
      const labelWidth = pen.measureText(label).width + 12;
      const x = Math.min(p.x + ring + 4, width - labelWidth - 8);
      const y = p.y + (labelBelow ? 8 : -20);
      pen.fillStyle = "#091425ed";
      pen.fillRect(x, y, labelWidth, 17);
      pen.fillStyle = color;
      pen.fillText(label, x + 6, y + 12);
    }

    if (!context) return;
    line(gateTrack, "#68ddfd8c", 1.05, [3, 6]);
    line(route, "#d6fc81", 1.8);
    if (selected) line(selectedTrack, "#ffb572cf", 1.35, [5, 4]);
    marker(site, "#f1dfac", launchSites[plan.siteId].name.toUpperCase(), 4, true);
    marker(gate, "#68ddfd", "DEPLOYMENT GATE", 10, true);
    marker(contact, "#ffb572", selected?.id, 8);
    marker(vehicle, "#d6fc81", time <= flight.launch || selected && focus === "contact" ? "" : vehicleName.toUpperCase(), 6);
  }

  earth.addEventListener("texture-ready", () => { fallback.hidden = true; draw(lastTime); });
  new ResizeObserver(() => draw(lastTime)).observe(container);
  return { setTraffic, setFlight, setContact, draw };
}
