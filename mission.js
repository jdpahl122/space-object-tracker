import { launchSites } from "./mission-data/sites.js";
import { vehicles } from "./mission-data/vehicles.js";
import {
  burns, chanceOfImpact, collisionRisk, contract, firstImpact, flightPlan, gateToleranceSeconds,
  directInclination, initialPlan, maxCoastMinutes, minute, suggestedLaunch, validAttempt, validPlan,
} from "./mission-flight.js";
import { createMissionMap } from "./mission-map.js";

const byId = id => document.getElementById(id);
const controls = byId("mission-controls");
const timeline = byId("preview-time");
const timelinePoints = byId("timeline-points");
const report = byId("contact-list");
const reportStatus = byId("report-status");
const vehicle = vehicles[contract.vehicleId];
const startingWallet = 12400;
const storageKey = "orbital-atlas-stormwatch-v3";
const number = new Intl.NumberFormat("en-US");
const utc = time => new Date(time).toISOString().slice(11, 16) + " UTC";
const dateTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC",
});
const datedUtc = time => dateTime.format(time) + " UTC";
const credits = value => number.format(value) + " cr";
const signed = value => value > 0 ? `+${number.format(value)}` : number.format(value);
const labelRisk = risk => risk > 0 && risk < .01 ? "<1%" : `${Math.round(risk * 100)}%`;
const labelDistance = distance => distance < .1 ? "<0.1 km" : `${distance.toFixed(1)} km`;
const labelDuration = seconds => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
const elapsed = (time, flight) => `T+${labelDuration(Math.round((time - flight.launch) / 1000))}`;
const gateIsOpen = flight => Math.abs(flight.gateOffsetSeconds) <= gateToleranceSeconds;

const map = createMissionMap(byId("orbital-map"), byId("mission-earth"), byId("mission-tracks"), byId("earth-fallback"), vehicle.name);
let resume;
let attempt = 0;
let plan;
try {
  resume = JSON.parse(localStorage.getItem(storageKey));
  const previous = resume ?? JSON.parse(localStorage.getItem("orbital-atlas-stormwatch-v2"));
  if (validAttempt(previous?.attempt)) attempt = previous.attempt;
} catch { /* Mission control can run with browser storage disabled. */ }

let scenario, flight, worker, screening, outcome, activeContact;
let phase = "plan";
let preview = attempt ? "overview" : "contact";
let previewTime;
let animating = false;
let revision = 0;
let pending;
let timer;
let screenFailed = false;
let openingNextFlight = false;

function save() {
  try { localStorage.setItem(storageKey, JSON.stringify({ scenario: scenario?.id, attempt, plan, phase, outcome })); }
  catch { /* Continue the current session. */ }
}

function heading(title, status, copy) {
  return `<div class="panel-heading"><h2 id="panel-title" tabindex="-1">${title}</h2><span class="phase-badge">${status}</span></div>
    <p class="panel-copy">${copy}</p>`;
}

function button(label, action, kind = "primary") {
  return `<button type="button" class="${kind}" data-action="${action}"><span>${label}</span>${kind === "primary" ? '<span aria-hidden="true">→</span>' : ""}</button>`;
}

function details(rows) {
  return `<dl class="detail-list">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>`;
}

function metric(label, value, note = "", tone = "") {
  return `<div class="metric ${tone}"><dt>${label}</dt><dd>${value}</dd>${note ? `<dd class="metric-note">${note}</dd>` : ""}</div>`;
}

function renderBrief() {
  document.title = `${contract.name} · Orbital Atlas`;
  byId("mission-name").textContent = contract.name;
  byId("mission-summary").textContent = contract.summary;
  byId("brief-description").textContent = `Deliver ${contract.payloadCount} weather CubeSats to the ${contract.altitudeKm} km deployment gate within ±${gateToleranceSeconds} seconds of its orbital position. An early delivery earns a larger bonus.`;
  const source = byId("brief-source");
  source.href = contract.brief.sourceUrl;
  source.textContent = contract.brief.sourceLabel;
  byId("brief-inspiration").textContent = contract.brief.inspiration;
  const rows = [
    ["Launch site", launchSites[plan?.siteId ?? contract.siteId].name], ["Vehicle", vehicle.name], ["Target inclination", `${contract.inclinationDegrees}°`],
    ["Base award", credits(contract.baseAward)], ["Priority bonus", credits(contract.priorityBonus)],
  ];
  if (scenario) {
    const window = scenario.windows[plan.siteId];
    rows.push(["Plane crossing", datedUtc(window.center)],
      ["Priority cutoff", datedUtc(scenario.start + contract.priorityDeadlineMinutes * minute)],
      ["Delivery deadline", datedUtc(scenario.start + contract.deadlineMinutes * minute)]);
  }
  byId("brief-details").innerHTML = details(rows);
}

const windowTime = launchMinute => utc(scenario.start + launchMinute * minute);
const latitude = site => `${Math.abs(site.latitudeDegrees)}°${site.latitudeDegrees < 0 ? "S" : "N"}`;

function renderSites() {
  return `<fieldset class="site-controls"><legend>Launch site</legend>
    <div class="site-options">${Object.entries(launchSites).map(([id, site]) => {
      const window = scenario.windows[id];
      const note = window ? `${windowTime(window.opens).slice(0, 5)}–${windowTime(window.closes)}`
        : directInclination(site, contract.inclinationDegrees) ? "No pass this cycle" : `Needs ≥${Math.abs(site.latitudeDegrees)}° orbit`;
      return `<label class="site-option">
        <input type="radio" name="siteId" value="${id}" aria-label="${site.name}" aria-describedby="site-${id}"${plan.siteId === id ? " checked" : ""}${window ? "" : " disabled"}>
        <strong>${site.name}</strong>
        <span id="site-${id}"><small>${latitude(site)}</small><small>${note}</small></span>
      </label>`;
    }).join("")}</div>
  </fieldset>`;
}

function rangeControl(id, label, max, note, min = 0) {
  return `<div class="plan-range">
    <div class="range-label"><label for="${id}">${label}</label><output id="${id}-value" for="${id}"></output></div>
    <input id="${id}" type="range" name="${id}" min="${min}" max="${max}" step="1" value="${plan[id]}" aria-describedby="${id}-note">
    <div id="${id}-note" class="range-note">${note}</div>
  </div>`;
}

function renderInputs() {
  const window = scenario.windows[plan.siteId];
  const planning = phase === "plan";
  return `<div class="planning-inputs">
    ${planning ? renderSites() + rangeControl("launchMinute", "Liftoff", window.closes,
      `<span>${windowTime(window.opens)}</span><span>${windowTime(window.closes)}</span>`, window.opens)
    : `<p class="locked-time">${launchSites[plan.siteId].name} <strong>${utc(flight.launch)}</strong></p>`}
    ${rangeControl("coastMinutes", "Parking-orbit coast", maxCoastMinutes, "<span>Immediate transfer</span><span>" + maxCoastMinutes + " min</span>")}
    <fieldset class="burn-controls"><legend>Avoidance burn</legend>
      <div class="burn-options">${Object.entries(burns).map(([id, burn]) => `<label><input name="burn" type="radio" value="${id}"${plan.burn === id ? " checked" : ""}><span>${burn.label}<small>${burn.deltaV} m/s</small></span></label>`).join("")}</div>
    </fieldset>
    <div class="burn-note" id="burn-note"></div>
  </div>`;
}

function renderReadout() {
  if (phase === "debrief" || !flight) return;
  const launchOutput = byId("launchMinute-value");
  if (launchOutput) {
    launchOutput.textContent = utc(flight.launch);
    byId("launchMinute").setAttribute("aria-valuetext", utc(flight.launch));
  }
  byId("coastMinutes-value").textContent = `${plan.coastMinutes} min`;
  byId("coastMinutes").setAttribute("aria-valuetext", `${plan.coastMinutes} minutes`);
  byId("burn-note").textContent = plan.burn === "none" ? `Burns change your clearance and cost ${credits(burns.raise.cost)}.` : `+${credits(burns[plan.burn].cost)} in propellant costs`;
  const aligned = gateIsOpen(flight);
  const offset = flight.gateOffsetSeconds;
  const drift = offset === 0 ? "Centered on the gate" : `${labelDuration(Math.abs(offset))} ${offset > 0 ? "ahead of" : "behind"} the gate`;
  const pastParking = contact => contact.time > flight.parking;
  const risk = phase === "parking" && screening
    ? chanceOfImpact(screening.hazardous.filter(pastParking)) : screening?.risk;
  const closest = phase === "parking"
    ? screening?.contacts.find(pastParking) ?? screening?.hazardous.find(pastParking) : screening?.contacts[0];
  const deliveryNote = flight.bonus === contract.priorityBonus ? "Priority bonus"
    : flight.onTime ? "On-time bonus" : "Late · base award only";
  const riskNote = closest ? `${labelDistance(closest.distanceKm)} closest pass`
    : screening ? "No nearby passes remaining" : "Checking flight path";
  byId("plan-readout").innerHTML = `<dl class="metrics flight-metrics">
    ${metric("Impact risk", risk === undefined ? "—" : labelRisk(risk), riskNote, risk > .2 ? "danger" : risk > 0 ? "warning" : "")}
    ${metric("Deployment gate", aligned ? "Aligned" : "Miss", drift, aligned ? "aligned" : "warning")}
    ${metric("Delivery UTC", utc(flight.arrival).slice(0, 5), deliveryNote)}
    ${metric("Profit if delivered", credits(flight.profit), `${credits(flight.cost)} flight cost`)}
  </dl>`;
  const align = byId("align-launch");
  if (align) align.hidden = aligned || suggestedLaunch(scenario, plan) === undefined;
  const submit = byId("mission-action").querySelector(".primary");
  submit.disabled = !screening || animating;
  const label = phase === "plan" ? "Launch to parking orbit" : !aligned ? "Fly with gate misalignment"
    : risk > 0 ? "Fly the screened risk" : "Fly to deployment";
  submit.firstElementChild.textContent = label;
  const note = byId("planning-note");
  note.textContent = !screening ? "Screening the flight path…"
    : !aligned ? `The gate allows ±${gateToleranceSeconds} seconds. ${phase === "plan" ? "Adjust liftoff or parking coast." : "Adjust your parking coast before committing."}`
    : risk > .2 ? `Range flags a close pass at ${elapsed(closest.time, flight)}. Change the coast or test a burn to improve clearance.`
    : risk > 0 ? "The route is aligned. A close pass still carries impact risk."
    : "The route is aligned and clear through deployment.";
  note.classList.toggle("warning", Boolean(screening) && (!aligned || risk > .2));
  submit.classList.toggle("risky-action", phase === "parking" && (!aligned || risk > .2));
}

function renderControls() {
  if (!scenario) {
    controls.innerHTML = heading("Flight planner", "Planning", openingNextFlight
      ? "Opening the next Stormwatch launch window." : "Loading the catalog for the Stormwatch flight.")
      + `<p id="loading-note" class="panel-event" role="status">Preparing flight screening…</p>`;
    return;
  }
  if (phase !== "debrief") {
    const planning = phase === "plan";
    controls.innerHTML = (planning
      ? heading("Flight planner", "Planning", `Choose a site with access to the ${contract.inclinationDegrees}° plane, then screen your route to the deployment gate.`)
      : heading("Parking orbit", "In flight", `${vehicle.name} is holding. You can still change the coast and burn before committing to the gate.`))
      + renderInputs() + '<div id="plan-readout" aria-live="polite"></div><p id="planning-note" class="planning-note"></p>'
      + (planning ? '<button type="button" id="align-launch" class="text-button" data-action="align">Find a gate-aligned liftoff</button>' : "")
      + '<div id="mission-action" class="action-dock">' + button("Launch to parking orbit", planning ? "launch" : "fly") + "</div>";
    renderReadout();
  } else {
    const delivered = outcome.kind === "delivered";
    const collision = outcome.kind === "collision";
    const profit = delivered ? flight.profit : -flight.cost;
    const xp = delivered ? contract.reputationXp[flight.onTime ? "onTime" : "late"] : contract.reputationXp.failed;
    const explanation = collision ? "A simulated impact destroyed the vehicle and payload."
      : delivered ? "Both CubeSats reached the deployment gate and are in their assigned orbit."
        : "The vehicle reached the target shell outside the gate tolerance. Mission Control held the payload.";
    controls.innerHTML = heading("Mission debrief", delivered ? "Delivered" : "Failed", explanation)
      + `<div class="panel-event${delivered ? "" : " warning"}"><h3>${collision ? "Collision" : delivered ? "Payload deployed" : "Deployment gate missed"}</h3><p id="result-note"></p></div>`
      + `<dl class="metrics">${metric("Net profit", `${signed(profit)} cr`, "", delivered ? "aligned" : "danger")}${metric("Reputation", `${signed(xp)} XP`)}</dl>`
      + details([["Launch site", launchSites[plan.siteId].name], ["Payloads deployed", `${delivered ? contract.payloadCount : 0} / ${contract.payloadCount}`],
        ["Flight cost", credits(flight.cost)], ["Bonus paid", credits(delivered ? flight.bonus : 0)]])
      + `<div class="action-dock">${button("Plan another flight", "replay")}</div>`;
    byId("result-note").textContent = collision ? `${outcome.contact.object.name} · ${elapsed(outcome.time, flight)}`
      : delivered ? datedUtc(flight.arrival) : `${labelDuration(Math.abs(flight.gateOffsetSeconds))} off the gate · tolerance ±${gateToleranceSeconds} s`;
  }
  renderProgress();
}

function renderProgress() {
  const complete = phase === "debrief";
  const profit = complete ? outcome.kind === "delivered" ? flight.profit : -flight.cost : 0;
  byId("wallet").textContent = number.format(startingWallet + profit);
  byId("rank").textContent = complete && outcome.kind === "delivered" && flight.onTime ? "2" : "1";
  const index = complete ? 2 : phase === "parking" ? 1 : 0;
  [...byId("journey-steps").children].forEach((step, i) => {
    if (index === i) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
    step.classList.toggle("complete", i < index);
  });
}

function viewTime(time) {
  previewTime = time;
  byId("map-time").textContent = datedUtc(time);
  byId("timeline-time").textContent = elapsed(time, flight);
  timeline.value = Math.round((time - flight.launch) / 1000);
  timeline.setAttribute("aria-valuetext", `${elapsed(time, flight)}, ${utc(time)}`);
  const focus = animating ? null : {
    contact: "contact", arrival: "gate", launch: "vehicle", parking: "vehicle",
    outcome: outcome?.kind === "collision" ? "contact" : "gate",
  }[preview] ?? null;
  map.draw(time, focus);
}

function renderPreview() {
  if (!flight) return;
  const closest = screening?.contacts.find(contact => contact.id === activeContact) ?? screening?.contacts[0];
  const contact = preview === "outcome" && outcome?.contact ? outcome.contact : closest;
  map.setContact(contact);
  timeline.max = (flight.arrival - flight.launch) / 1000;
  timeline.disabled = animating;
  for (const choice of timelinePoints.querySelectorAll("button")) {
    choice.disabled = animating || (choice.dataset.preview === "contact" && !contact);
    choice.setAttribute("aria-pressed", String(choice.dataset.preview === preview));
  }
  const targets = { launch: flight.launch, overview: flight.launch, parking: flight.parking, arrival: flight.arrival,
    contact: contact?.time ?? flight.transfer, outcome: outcome?.time };
  viewTime(targets[preview] ?? Math.min(flight.arrival, Math.max(flight.launch, previewTime ?? flight.launch)));
  const callout = byId("map-callout");
  callout.hidden = !contact;
  if (contact) {
    callout.classList.toggle("warning", collisionRisk(contact.distanceKm) > 0);
    byId("map-callout-label").textContent = `${contact.id} · ${elapsed(contact.time, flight)}`;
    byId("map-callout-value").textContent = labelDistance(contact.distanceKm);
  }
}

function renderReport() {
  report.replaceChildren();
  reportStatus.hidden = Boolean(screening?.contacts.length);
  reportStatus.textContent = screenFailed ? "The screening worker could not calculate a route."
    : screening ? "No approaches found in this flight." : "Screening the flight path…";
  for (const contact of screening?.contacts ?? []) {
    const item = document.createElement("li");
    const control = document.createElement("button");
    const name = document.createElement("span");
    const metadata = document.createElement("small");
    const distance = document.createElement("strong");
    control.type = "button";
    control.dataset.contact = contact.id;
    control.disabled = animating;
    control.setAttribute("aria-pressed", String(preview === "contact" && activeContact === contact.id));
    name.className = "contact-name";
    name.textContent = contact.object.name;
    metadata.textContent = `${elapsed(contact.time, flight)} · ${contact.object.type ?? "Unknown"}`;
    distance.textContent = labelDistance(contact.distanceKm);
    if (collisionRisk(contact.distanceKm)) distance.classList.add("warning");
    control.append(name, distance, metadata);
    item.append(control);
    report.append(item);
  }
}

function previewAt(kind) {
  preview = kind;
  if (kind === "contact") activeContact = screening?.contacts[0]?.id;
  renderPreview();
  renderReport();
}

function requestScreen() {
  clearTimeout(timer);
  if (!scenario || pending !== undefined || screenFailed) return;
  pending = revision;
  worker.postMessage({ type: "screen", request: pending, plan });
}

function updatePlan(change) {
  const next = { ...plan, ...change };
  if (!validPlan(next, scenario)) return;
  const siteChanged = next.siteId !== plan.siteId;
  plan = next;
  flight = flightPlan(scenario, plan);
  screening = undefined;
  activeContact = undefined;
  map.setFlight(scenario, plan, flight);
  save();
  revision++;
  clearTimeout(timer);
  timer = setTimeout(requestScreen, 120);
  if (siteChanged) {
    preview = "launch";
    renderControls();
    renderBrief();
    controls.querySelector('input[name="siteId"]:checked').focus({ preventScroll: true });
  } else {
    renderReadout();
  }
  renderReport();
  renderPreview();
}

function finishFlight(impact, time) {
  outcome = impact ? { kind: "collision", time, contact: impact }
    : { kind: gateIsOpen(flight) ? "delivered" : "missed", time };
  phase = "debrief";
  preview = "outcome";
  save();
  renderControls();
}

function fly(toParking) {
  if (!screening || animating) return;
  const start = toParking ? flight.launch : flight.parking;
  const destination = toParking ? flight.parking : flight.arrival;
  const impact = firstImpact(scenario, plan, screening.hazardous, start, destination);
  const end = impact?.time ?? destination;
  const done = () => {
    animating = false;
    if (!toParking || impact) finishFlight(impact, end);
    else {
      phase = "parking";
      preview = "parking";
      save();
      renderControls();
    }
    renderReport();
    renderPreview();
    byId("panel-title").focus({ preventScroll: true });
    if (matchMedia("(max-width: 720px)").matches) controls.scrollIntoView({ block: "start" });
  };
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    done();
    return;
  }
  animating = true;
  controls.querySelectorAll("input, button").forEach(element => {
    element.disabled = true;
  });
  controls.querySelector(".primary span").textContent = "Flight in progress…";
  renderReport();
  renderPreview();
  const started = performance.now();
  function frame(now) {
    const fraction = Math.min(1, (now - started) / (toParking ? 1100 : 2000));
    viewTime(start + fraction * (end - start));
    if (fraction === 1) done();
    else requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function openNextFlight() {
  attempt++;
  plan = undefined;
  phase = "plan";
  preview = "overview";
  scenario = undefined;
  flight = undefined;
  screening = undefined;
  outcome = undefined;
  activeContact = undefined;
  pending = undefined;
  openingNextFlight = true;
  revision++;
  clearTimeout(timer);
  timeline.disabled = true;
  for (const choice of timelinePoints.querySelectorAll("button")) choice.disabled = true;
  byId("map-callout").hidden = true;
  save();
  renderControls();
  renderProgress();
  renderReport();
  worker.postMessage({ type: "start", attempt });
}

function receiveWorker({ data }) {
  if (data.type === "ready") {
    scenario = data.scenario;
    plan = initialPlan(scenario);
    if (resume?.scenario === scenario.id && validPlan(resume.plan, scenario)) {
      plan = resume.plan;
      if (resume.phase === "parking") {
        phase = "parking";
        preview = "parking";
      } else if (resume.phase === "debrief" && ["collision", "missed", "delivered"].includes(resume.outcome?.kind)
        && Number.isFinite(resume.outcome.time)) {
        phase = "debrief";
        preview = "outcome";
        outcome = resume.outcome;
      }
    }
    resume = undefined;
    flight = flightPlan(scenario, plan);
    map.setTraffic(data.display, scenario.start);
    map.setFlight(scenario, plan, flight);
    byId("traffic-source").textContent = `${number.format(data.count)} objects · ${data.source}`;
    byId("screen-count").textContent = `${number.format(data.screened)} candidates + 3 exercise`;
    byId("orbit-details").innerHTML = details([
      ["Traffic source", data.source], ["Objects in catalog", number.format(data.count)],
      ["Objects plotted", number.format(data.display.length)], ["Flight shell candidates", number.format(data.screened)],
      ...(data.publishedEpoch ? [["Latest element epoch", new Date(data.publishedEpoch).toISOString().slice(0, 16).replace("T", " ") + " UTC"]] : []),
    ]);
    renderBrief();
    renderControls();
    renderReport();
    renderPreview();
    save();
    if (openingNextFlight) {
      openingNextFlight = false;
      byId("panel-title").focus({ preventScroll: true });
    }
    requestScreen();
  } else if (data.type === "screen") {
    if (data.request !== pending) return;
    pending = undefined;
    if (data.request !== revision) {
      requestScreen();
      return;
    }
    screening = data;
    activeContact = data.contacts[0]?.id;
    renderReadout();
    renderReport();
    renderPreview();
  } else if (data.type === "error") {
    screeningFailed();
  }
}

function screeningFailed() {
  screenFailed = true;
  worker?.terminate();
  reportStatus.textContent = "Unable to screen traffic.";
  reportStatus.hidden = false;
  byId("traffic-source").textContent = "Screening unavailable";
  const message = 'The flight screening worker stopped. Reload to try again.';
  if (byId("loading-note")) byId("loading-note").textContent = message;
  else controls.insertAdjacentHTML("beforeend", `<p class="panel-event warning" role="alert">${message}</p>`);
}

controls.addEventListener("input", event => {
  const { name, value } = event.target;
  if (name === "siteId" && phase === "plan" && scenario.windows[value]) {
    updatePlan({ siteId: value, launchMinute: scenario.windows[value].opens });
  }
  if (name === "launchMinute" || name === "coastMinutes") updatePlan({ [name]: Number(value) });
  if (name === "burn") updatePlan({ burn: value });
});
controls.addEventListener("click", event => {
  if (animating) return;
  switch (event.target.closest("[data-action]")?.dataset.action) {
    case "align": {
      const launchMinute = suggestedLaunch(scenario, plan);
      if (launchMinute === undefined) break;
      byId("launchMinute").value = launchMinute;
      byId("launchMinute").focus();
      updatePlan({ launchMinute });
      break;
    }
    case "launch": fly(true); break;
    case "fly": fly(false); break;
    case "replay": openNextFlight(); break;
  }
});
timeline.addEventListener("input", () => {
  preview = "scrub";
  previewTime = flight.launch + Number(timeline.value) * 1000;
  renderPreview();
});
timelinePoints.addEventListener("click", event => {
  const kind = event.target.closest("[data-preview]")?.dataset.preview;
  if (kind) previewAt(kind);
});
report.addEventListener("click", event => {
  const button = event.target.closest("[data-contact]");
  if (!button) return;
  activeContact = button.dataset.contact;
  preview = "contact";
  for (const choice of report.querySelectorAll("button")) {
    choice.setAttribute("aria-pressed", String(choice === button));
  }
  renderPreview();
});
byId("brief-button").addEventListener("click", () => byId("brief-dialog").showModal());
byId("data-button").addEventListener("click", () => byId("data-dialog").showModal());
renderBrief();
renderControls();
byId("map-callout").hidden = true;

try {
  worker = new Worker("./mission-worker.js");
  worker.addEventListener("message", receiveWorker);
  worker.addEventListener("error", screeningFailed);
  worker.postMessage({ type: "start", attempt });
} catch {
  screeningFailed();
}
