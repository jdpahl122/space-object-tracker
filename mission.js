(() => {
  const byId = id => document.getElementById(id);
  const controls = byId("mission-controls");
  const storageKey = "orbital-atlas-stormwatch-v1";
  const minute = 60_000;
  const day = Date.UTC(2026, 10, 29);
  const deadline = day + (24 * 60 + 20) * minute;
  const priorityDeadline = day + (21 * 60 + 30) * minute;
  const slots = [
    { minutes: 1210, name: "Early departure", badge: "Debris alert", style: "warning", clearance: 0.8, cost: 2600 },
    { minutes: 1307, name: "Standard departure", badge: "Clear path", style: "clear", clearance: 12.4, cost: 2500 },
    { minutes: 1405, name: "Economy departure", badge: "Late delivery", style: "", clearance: 21.6, cost: 2100 },
  ];
  const initial = { slot: 0, phase: "plan", maneuver: "none" };
  const phases = ["plan", "ascent", "encounter", "resolved", "ready", "debrief"];
  let run = { ...initial };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && Number.isInteger(saved.slot) && slots[saved.slot] && phases.includes(saved.phase)
      && ["none", "burn", "hold"].includes(saved.maneuver)) run = saved;
  } catch { /* The game can run with browser storage disabled. */ }

  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify(run)); } catch { /* Continue the current session. */ }
  }

  const utc = time => new Date(time).toISOString().slice(11, 16) + " UTC";
  const datedUtc = time => new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC",
  }).format(time) + " UTC";
  const number = new Intl.NumberFormat("en-US");
  const credits = value => number.format(value) + " cr";

  function flightPlan() {
    const slot = slots[run.slot];
    const launch = day + slot.minutes * minute;
    const arrival = launch + (run.maneuver === "hold" ? 97 : 62) * minute;
    const bonus = arrival <= priorityDeadline ? 1200 : arrival <= deadline ? 500 : 0;
    const cost = slot.cost + (run.maneuver === "burn" ? 480 : run.maneuver === "hold" ? 300 : 0);
    const clearance = run.maneuver === "burn" ? 6.5 : run.maneuver === "hold" ? 10.2 : slot.clearance;
    return { launch, arrival, bonus, cost, clearance, net: 5000 + bonus - cost };
  }

  function phaseTime() {
    const { launch, arrival } = flightPlan();
    if (["ready", "debrief"].includes(run.phase)) return arrival;
    if (["encounter", "resolved"].includes(run.phase)) return launch + 18 * minute;
    return launch;
  }

  function heading(title, badge, copy) {
    return `<div class="panel-heading"><h2 id="panel-title" tabindex="-1">${title}</h2><span class="phase-badge">${badge}</span></div>
      <p class="panel-copy">${copy}</p>`;
  }

  function actions(label, action, alternate = "") {
    return `<div class="action-dock"><button type="button" class="primary" data-action="${action}"><span>${label}</span><span aria-hidden="true">→</span></button>${alternate}</div>`;
  }

  function details(rows) {
    return `<dl class="detail-list">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>`;
  }

  function renderPlanReadout() {
    const { launch, arrival, bonus, clearance } = flightPlan();
    const lead = (deadline - arrival) / minute;
    const warning = run.slot === 0;
    const hint = warning ? `Modeled close approach: ${clearance.toFixed(1)} km. Plan an avoidance burn or deployment hold.`
      : lead > 0 ? `${lead} min before the deadline. Modeled clearance: ${clearance.toFixed(1)} km.`
        : `${-lead} min after the deadline. The base award still pays.`;
    const dateLabel = arrival >= day + 1440 * minute ? " <small>30 Nov</small>" : "";
    byId("plan-readout").innerHTML = `<dl class="metrics">
      <div class="metric"><dt>Payload delivery</dt><dd>${utc(arrival)}${dateLabel}</dd></div>
      <div class="metric"><dt>Est. payout</dt><dd>${credits(5000 + bonus)}</dd></div>
    </dl><p class="hint${warning ? " warning" : ""}"><span aria-hidden="true">${warning ? "▲" : "●"}</span><span>${hint}</span></p>`;
    controls.querySelector(".primary span").textContent = `Launch at ${utc(launch)}`;
  }

  function renderControls() {
    const plan = flightPlan();
    const stage = run.phase;
    if (stage === "plan") {
      controls.innerHTML = heading("Launch plan", "Planning", "Choose when to launch Kestrel 1.") +
        `<fieldset class="windows"><legend class="eyebrow">LAUNCH WINDOWS · 29 NOV</legend>
          ${slots.map((slot, index) => `<label class="slot"><input type="radio" name="slot" value="${index}"${index === run.slot ? " checked" : ""}>
            <span class="slot-body"><b>${utc(day + slot.minutes * minute)}</b><small>${slot.name}</small></span>
            <span class="slot-status ${slot.style}">${slot.badge}</span></label>`).join("")}</fieldset>
          <div id="plan-readout" aria-live="polite"></div>${actions("Launch mission", "launch")}`;
      renderPlanReadout();
    } else if (stage === "ascent") {
      controls.innerHTML = heading("In flight", "Flying", "Kestrel 1 has reached its parking orbit.") +
        `<div class="panel-event${run.slot === 0 ? " warning" : ""}"><h3>${run.slot === 0 ? "Debris alert ahead" : "Deployment is next"}</h3>
          <p>${run.slot === 0 ? "Advance to the close approach to choose how to protect the payload." : "The flight plan is clear in this scenario. Advance to the target orbit."}</p></div>` +
        details([["Launch", datedUtc(plan.launch)], ["Target orbit", "550 km"], ["Payload", "2 CubeSats"]]) +
        actions(run.slot === 0 ? "Warp to encounter" : "Warp to deployment", "warp");
    } else if (stage === "encounter") {
      controls.innerHTML = heading("Debris alert", "Decision", "A cataloged fragment crosses the modeled flight path.") +
        `<div class="panel-event warning"><h3>0.8 km modeled clearance</h3><p>Use fuel to keep the priority bonus, or hold deployment and take the standard bonus.</p></div>` +
        details([["Fragment", "FENGYUN 1C DEB"], ["NORAD ID", "29833"], ["Game clearance threshold", "2.0 km"]]) +
        actions("Burn now · +24 m/s", "burn", '<button type="button" class="secondary" data-action="hold">Hold deployment · +35 min</button>');
    } else if (stage === "resolved") {
      controls.innerHTML = heading("Path cleared", "Flying", run.maneuver === "burn" ? "The avoidance burn kept the delivery on its original schedule." : "The deployment hold provided a wider clearance.") +
        details([["Modeled clearance", `${plan.clearance.toFixed(1)} km`], ["Maneuver cost", credits(run.maneuver === "burn" ? 480 : 300)], ["Payload delivery", datedUtc(plan.arrival)]]) +
        actions("Warp to deployment", "warp");
    } else if (stage === "ready") {
      controls.innerHTML = heading("Ready to deploy", "Flying", "Kestrel 1 is lined up with the target orbit.") +
        details([["Deployment time", datedUtc(plan.arrival)], ["Target orbit", "550 km"], ["Delivery bonus", credits(plan.bonus)]]) +
        actions("Deploy two CubeSats", "deploy");
    } else {
      const onTime = plan.arrival <= deadline;
      controls.innerHTML = heading("Mission debrief", "Complete", onTime ? "Both CubeSats reached their assigned orbit before the deadline." : "Both CubeSats reached orbit. The delivery missed its bonus window.") +
        `<dl class="metrics"><div class="metric"><dt>Net profit</dt><dd>+${credits(plan.net)}</dd></div><div class="metric"><dt>Reputation</dt><dd>+${onTime ? 100 : 65} XP</dd></div></dl>` +
        details([["Payloads deployed", "2 / 2"], ["Arrival", datedUtc(plan.arrival)], ["Modeled clearance", `${plan.clearance.toFixed(1)} km`], ["Launch and flight costs", credits(plan.cost)], ["Delivery bonus", credits(plan.bonus)]]) +
        actions("Replay from launch planning", "replay");
    }
    const completed = stage === "debrief";
    byId("wallet").textContent = number.format(12400 + (completed ? plan.net : 0));
    byId("rank").textContent = completed && plan.arrival <= deadline ? "2" : "1";
    const progress = completed ? 2 : stage === "plan" ? 0 : 1;
    [...byId("journey-steps").children].forEach((step, index) => {
      if (index === progress) step.setAttribute("aria-current", "step");
      else step.removeAttribute("aria-current");
      step.classList.toggle("complete", index < progress);
    });
  }

  const debris = trackedOrbits.prepare({
    id: "29833", name: "FENGYUN 1C DEB", owner: "PRC", elements: {
      NORAD_CAT_ID: 29833, EPOCH: "2026-11-29T12:53:16.999Z", MEAN_MOTION: 14.98154872,
      ECCENTRICITY: 0.007811, INCLINATION: 99.0664, RA_OF_ASC_NODE: 16.0377, ARG_OF_PERICENTER: 204.8111,
      MEAN_ANOMALY: 154.9343, BSTAR: 0.0005442, MEAN_MOTION_DOT: 0.00006791, MEAN_MOTION_DDOT: 0,
    },
  });
  const map = byId("orbital-map");
  const earth = byId("mission-earth");
  const tracks = byId("mission-tracks");
  const fallback = byId("earth-fallback");
  const pen = tracks.getContext("2d");
  const globe = createGlobe(earth, () => { fallback.hidden = false; });
  const axes = cameraAxes(1.08, 0.37);
  const dots = Array.from({ length: 152 }, (_, index) => [
    (index * 0.61803398875) % 1, (index * 0.41421356237 + .11) % 1, index % 13 === 0 ? 1.1 : 0.52,
  ]);
  let mapTime = phaseTime();
  let warping = false;
  let orbitSamples = null;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  function drawMap(time) {
    mapTime = time;
    const width = map.clientWidth;
    const height = map.clientHeight;
    if (!width || !height) return;
    const scale = Math.min(devicePixelRatio, 2);
    for (const canvas of [earth, tracks]) {
      const bufferWidth = Math.round(width * scale);
      const bufferHeight = Math.round(height * scale);
      if (canvas.width !== bufferWidth || canvas.height !== bufferHeight) {
        canvas.width = bufferWidth;
        canvas.height = bufferHeight;
      }
    }
    const centerX = width * .50;
    const centerY = height * .54;
    const radius = Math.min(width * .235, height * .335);
    fallback.style.left = `${centerX}px`;
    fallback.style.top = `${centerY}px`;
    fallback.style.width = fallback.style.height = `${radius * 2}px`;
    const spin = satellite.gstime(new Date(time));
    globe({ centerX, centerY, radius, axes, spin, opacity: 1, pixelRatio: scale });
    byId("map-time").textContent = datedUtc(time);
    if (!pen) return;

    pen.setTransform(scale, 0, 0, scale, 0, 0);
    pen.clearRect(0, 0, width, height);
    for (const [x, y, size] of dots) {
      const crossX = x * width;
      const crossY = y * height;
      if (Math.hypot(crossX - centerX, crossY - centerY) < radius * 1.015) continue;
      pen.fillStyle = size > 1 ? "#d2e3ff9e" : "#abc5e261";
      pen.fillRect(crossX, crossY, size, size);
    }

    const project = point => {
      const right = dot(point, axes.right);
      const up = dot(point, axes.up);
      return {
        x: centerX + right * radius,
        y: centerY - up * radius,
        visible: dot(point, axes.forward) >= 0 || Math.hypot(right, up) > 1,
      };
    };
    // Sample the actual debris orbit from its source epoch. Render the prototype route in a schematic camera plane.
    orbitSamples ??= trackedOrbits.path(debris, Date.parse(debris.elements.EPOCH));
    const debrisPath = orbitSamples.map(point => point && project(point.map(value => value * 1.12)));
    const tilt = [-.54, -.40, -.29][run.slot] + (run.maneuver === "burn" ? .055 : 0);
    const route = angle => {
      const a = Math.cos(angle) * radius * 1.63;
      const b = Math.sin(angle) * radius * .53;
      return { x: centerX + a * Math.cos(tilt) - b * Math.sin(tilt), y: centerY + a * Math.sin(tilt) + b * Math.cos(tilt) };
    };
    function line(points, color, dash = []) {
      pen.beginPath();
      pen.strokeStyle = color;
      pen.lineWidth = 1.35;
      pen.setLineDash(dash);
      let started = false;
      for (const point of points) {
        if (!point || point.visible === false) { started = false; continue; }
        if (started) pen.lineTo(point.x, point.y);
        else pen.moveTo(point.x, point.y);
        started = true;
      }
      pen.stroke();
      pen.setLineDash([]);
    }

    line(Array.from({ length: 61 }, (_, index) => route(Math.PI + Math.PI * index / 60)), "#b4ed6b58", [4, 6]);
    line(debrisPath, "#ffc477c4", [4, 5]);
    line(Array.from({ length: 61 }, (_, index) => route(Math.PI * index / 60)), "#d6fc81");

    const { launch, arrival } = flightPlan();
    const elapsed = Math.max(0, Math.min(1, (time - launch) / (arrival - launch)));
    const vehicle = route(2.76 - elapsed * 2.42);
    const fragment = trackedOrbits.at(debris, new Date(time));
    const debrisPosition = fragment && project(fragment.point.map(value => value * 1.12));
    function marker(point, color, ringSize) {
      if (!point || point.visible === false) return;
      pen.beginPath();
      pen.strokeStyle = color;
      pen.lineWidth = 1;
      pen.arc(point.x, point.y, ringSize, 0, fullTurn);
      pen.stroke();
      pen.beginPath();
      pen.fillStyle = color;
      pen.arc(point.x, point.y, 3.25, 0, fullTurn);
      pen.fill();
    }
    marker(vehicle, "#d6fc81", 9);
    marker(debrisPosition, "#ffc477", 8);
  }

  function renderMapStatus() {
    const alert = run.slot === 0 && run.maneuver === "none";
    byId("map-callout").classList.toggle("warning", alert);
    byId("map-callout-label").textContent = alert ? "MODELED APPROACH" : "MODELED CLEARANCE";
    byId("map-callout-value").textContent = `${flightPlan().clearance.toFixed(1)} km`;
    drawMap(phaseTime());
  }

  function advance(phase) {
    run.phase = phase;
    save();
    renderControls();
    renderMapStatus();
    byId("panel-title").focus({ preventScroll: true });
    if (phase === "plan" || !matchMedia("(max-width: 720px)").matches) return;
    const decision = controls.querySelector(".panel-event, .metrics, .detail-list");
    const dock = controls.querySelector(".action-dock");
    const covered = decision.getBoundingClientRect().bottom - dock.getBoundingClientRect().top + 12;
    if (covered > 0) window.scrollBy(0, covered);
  }

  function warp(button) {
    const phase = run.phase === "ascent" && run.slot === 0 ? "encounter" : "ready";
    const { launch, arrival } = flightPlan();
    const end = phase === "encounter" ? launch + 18 * minute : arrival;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      advance(phase);
      return;
    }
    const start = mapTime;
    const startedAt = performance.now();
    warping = true;
    button.disabled = true;
    button.firstElementChild.textContent = "Time warp in progress…";
    function frame(now) {
      const fraction = Math.min(1, (now - startedAt) / 1050);
      drawMap(start + fraction * (end - start));
      if (fraction < 1) requestAnimationFrame(frame);
      else {
        warping = false;
        advance(phase);
      }
    }
    requestAnimationFrame(frame);
  }

  controls.addEventListener("change", event => {
    if (event.target.name !== "slot") return;
    run.slot = Number(event.target.value);
    save();
    renderPlanReadout();
    renderMapStatus();
  });
  controls.addEventListener("click", event => {
    const button = event.target.closest("[data-action]");
    if (!button || warping) return;
    switch (button.dataset.action) {
      case "launch": advance("ascent"); break;
      case "warp": warp(button); break;
      case "burn":
      case "hold":
        run.maneuver = button.dataset.action;
        advance("resolved");
        break;
      case "deploy": advance("debrief"); break;
      case "replay": run = { ...initial }; advance("plan"); break;
    }
  });
  byId("brief-button").addEventListener("click", () => byId("brief-dialog").showModal());
  byId("data-button").addEventListener("click", () => byId("data-dialog").showModal());
  earth.addEventListener("texture-ready", () => { fallback.hidden = true; drawMap(mapTime); });
  new ResizeObserver(() => drawMap(mapTime)).observe(map);
  renderControls();
  renderMapStatus();
})();
