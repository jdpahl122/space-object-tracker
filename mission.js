import { launchSites } from "./mission-data/sites.js";
import { vehicles } from "./mission-data/vehicles.js";
import {
  burns, chanceOfImpact, collisionRisk, directInclination, firstEvent, flightPlan, gateToleranceSeconds, getContract,
  initialPlan, maxCoastMinutes, minute, shellMultiplier, suggestedLaunch, validAttempt, validPlan,
} from "./mission-flight.js";
import { congestionFor, profile } from "./congestion.js";
import { loadSky } from "./sky.js";
import {
  complexity, hasRecoveryChoice, incidentChance, incidentTypes, insuranceTiers, premiumRate, recoveryOptions, testCampaigns,
} from "./mission-risk.js";
import { hasSettled, loadCompany, saveCompany, settleFlight } from "./economy.js";
import { pct, signedUsd, usd } from "./format.js";
import { createMissionMap } from "./mission-map.js";

const byId = id => document.getElementById(id);
const contract = getContract(new URLSearchParams(location.search).get("contract"));
if (!contract) {
  location.replace("contracts.html");
  await new Promise(() => {}); // Stop here while the browser navigates to the board.
}

const controls = byId("mission-controls");
const timeline = byId("preview-time");
const timelinePoints = byId("timeline-points");
const report = byId("contact-list");
const reportStatus = byId("report-status");
const vehicle = vehicles[contract.vehicleId];
const storageKey = `orbital-atlas-mission-v1:${contract.id}`;
const number = new Intl.NumberFormat("en-US");
const utc = time => new Date(time).toISOString().slice(11, 16) + " UTC";
const dateTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC",
});
const datedUtc = time => dateTime.format(time) + " UTC";
const labelRisk = risk => risk > 0 && risk < .01 ? "<1%" : `${Math.round(risk * 100)}%`;
const labelDistance = distance => distance < .1 ? "<0.1 km" : `${distance.toFixed(1)} km`;
const labelDuration = seconds => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
const elapsed = (time, flight) => `T+${labelDuration(Math.round((time - flight.launch) / 1000))}`;
const gateIsOpen = flight => Math.abs(flight.gateOffsetSeconds) <= gateToleranceSeconds;
const failureKinds = ["collision", "launch-failure", "insertion-failure", "deployment-failure"];
const outcomeKinds = [...failureKinds, "missed", "delivered"];

const map = createMissionMap(byId("orbital-map"), byId("mission-earth"), byId("mission-tracks"), byId("earth-fallback"), vehicle.name);
let company = loadCompany();
let resume;
let attempt = 0;
let plan;
try {
  resume = JSON.parse(localStorage.getItem(storageKey));
  if (validAttempt(resume?.attempt)) attempt = resume.attempt;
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
let breakdownOpen = false;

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
  byId("mission-eyebrow").innerHTML = `CONTRACT <span aria-hidden="true">/</span> ${contract.kind.toUpperCase()}`;
  byId("mission-name").textContent = contract.name;
  byId("mission-summary").textContent = contract.summary;
  byId("brief-description").textContent = `${contract.client} · flown on ${vehicle.name}. Deliver the payload to the ${contract.altitudeKm} km deployment gate within ±${gateToleranceSeconds} seconds of its orbital position.`;
  const basis = contract.award.basis === "estimate" ? "Estimate" : "Published";
  const rows = [
    ["Launch site", launchSites[plan?.siteId ?? contract.siteId].name], ["Vehicle", `${vehicle.name} · ${vehicle.recordNote}`],
    ["Target orbit", `${contract.altitudeKm} km at ${contract.inclinationDegrees}°`],
    ["Award", `${usd(contract.award.amount)} · ${basis}`],
    ["Launch cost", `${usd(contract.costUsd ?? vehicle.costUsd)} · estimate`],
    ["Mission complexity", `×${complexity(contract).score.toFixed(2)}`],
  ];
  if (contract.serviceCostUsd) rows.push([contract.serviceCostLabel, `${usd(contract.serviceCostUsd)} · estimate`]);
  if (scenario) {
    const window = scenario.windows[plan.siteId];
    rows.push(["Plane crossing", datedUtc(window.center)],
      ["Delivery deadline", datedUtc(window.center + contract.deadlineMinutes * minute)]);
  }
  byId("brief-details").innerHTML = details(rows);
  byId("brief-notes").replaceChildren(...[contract.award.label, contract.awardNote, contract.orbitNote,
    vehicle.costBasis, contract.costBasis, contract.serviceCostBasis, vehicle.expendBasis && hasRecoveryChoice(contract) ? vehicle.expendBasis : null,
    contract.complexityNote].filter(Boolean).map(text => {
    const item = document.createElement("li");
    item.textContent = text;
    return item;
  }));
  byId("brief-sources").replaceChildren(...[...contract.sources, ...vehicle.sources].map(({ label, url }) => {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = `${label} ↗`;
    item.append(link);
    return item;
  }));
}

const windowTime = launchMinute => utc(scenario.start + launchMinute * minute);
const latitude = site => `${Math.abs(site.latitudeDegrees)}°${site.latitudeDegrees < 0 ? "S" : "N"}`;

function renderSites() {
  return `<fieldset class="site-controls"><legend>Launch site</legend>
    <div class="site-options" style="--columns:${Math.min(3, contract.siteIds.length)}">${contract.siteIds.map(id => {
      const site = launchSites[id];
      const window = scenario.windows[id];
      const note = window ? `${dateTime.format(scenario.start + window.opens * minute)}–${windowTime(window.closes).slice(0, 5)}`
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

function choiceGroup(name, legend, options) {
  return `<fieldset class="burn-controls choice-controls"><legend>${legend}</legend>
    <div class="burn-options">${options.map(([id, label, note]) => `<label><input name="${name}" type="radio" value="${id}"${plan[name] === id ? " checked" : ""}><span>${label}<small>${note}</small></span></label>`).join("")}</div>
  </fieldset>`;
}

function renderProgramChoices() {
  const award = contract.award.amount;
  const rate = premiumRate(contract);
  return choiceGroup("testing", "Test campaign", Object.entries(testCampaigns).map(([id, test]) =>
    [id, test.label, `${test.costShare ? `+${Math.round(test.costShare * 100)}% cost` : "No extra cost"} · ${test.riskFactor}× risk`]))
    + (hasRecoveryChoice(contract) ? choiceGroup("recovery", "Booster", Object.entries(recoveryOptions).map(([id, option]) =>
      [id, option.label, id === "expend" ? `+${usd(vehicle.expendExtraUsd)} · safer insertion` : "No extra cost"])) : "")
    + choiceGroup("insurance", "Insurance", Object.entries(insuranceTiers).map(([id, tier]) =>
      [id, tier.label, tier.coverage ? `${usd(Math.round(award * tier.coverage * rate))} premium` : "No premium"]))
    + '<div class="burn-note" id="program-note"></div>'
    + `<div class="burn-note" id="congestion-note">${congestionNote()}</div>`;
}

// What the shell this orbit sits in does to the odds and the premium.
function congestionNote() {
  const crowd = congestionFor(contract.altitudeKm);
  if (!crowd.shell) return "";
  return `This orbit is in the ${crowd.label} shell, which holds about ${Math.round(crowd.shell.count).toLocaleString("en-US")} tracked objects. `
    + `That is ${crowd.factor >= 10 ? Math.round(crowd.factor) : crowd.factor.toFixed(1)}× the reference density, so close passes are ${crowd.collision.toFixed(1)}× as likely to hit `
    + `and insurance costs ${crowd.premium.toFixed(1)}× as much.`;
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
    ${planning ? renderProgramChoices() : `<p class="program-note">${testCampaigns[plan.testing].label} testing · ${insuranceTiers[plan.insurance].label} insurance${hasRecoveryChoice(contract) ? ` · ${recoveryOptions[plan.recovery].label.toLowerCase()}` : ""}</p>`}
  </div>`;
}

function renderIncident() {
  if (phase !== "parking" || !flight.incident) return "";
  const incident = incidentTypes[flight.incident.type];
  if (plan.response === undefined) {
    return `<div class="panel-event warning incident" role="alert"><h3>${incident.title}</h3><p>${incident.detail}</p>
      <div class="response-options">${Object.entries(incident.responses).map(([id, response]) =>
        `<button type="button" class="response" data-response="${id}"><strong>${response.label}</strong><small>${response.note}</small></button>`).join("")}</div></div>`;
  }
  return `<div class="panel-event"><h3>${incident.title}</h3><p>Response: ${incident.responses[plan.response].label}.</p></div>`;
}

function renderBreakdown() {
  const { risks } = flight;
  const parking = phase === "parking";
  const rows = [
    ...flight.costs.filter(item => item.amount).map(item => [item.label, usd(item.amount)]),
  ];
  const riskRows = [
    ["Vehicle ascent", parking ? "Passed" : pct(risks.ascent)], ["Insertion burn", pct(risks.insertion)],
    ["Payload deployment", pct(risks.deployment)],
    ...(parking ? [] : [["Anomaly in flight", pct(incidentChance(contract, plan))]]),
  ];
  const factors = complexity(contract).factors.filter(factor => factor.value > 0)
    .map(factor => [factor.label, `+${factor.value.toFixed(2)}`]);
  return `<details class="breakdown"${breakdownOpen ? " open" : ""}><summary>Cost and risk breakdown</summary>
    <h4>Costs</h4>${details([...rows, ["Total", usd(flight.cost)]])}
    <h4>Chance of failure</h4>${details(riskRows)}
    <h4>Mission complexity ×${risks.score.toFixed(2)}</h4>${details([["Base", "1.00"], ...factors])}
    <p class="breakdown-note">Insurance pays ${flight.payout ? usd(flight.payout) : "nothing"} if the launch fails. It never pays for a missed gate.</p>
  </details>`;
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
  const burnCost = Math.round((contract.costUsd ?? vehicle.costUsd) * 0.01);
  byId("burn-note").textContent = plan.burn === "none"
    ? `A burn changes your clearance, costs ${usd(burnCost)}, and adds 20% to the insertion risk. Each coast minute adds 1.5%.`
    : `+${usd(burnCost)} in propellant costs`;
  const programNote = byId("program-note");
  if (programNote) {
    programNote.textContent = [testCampaigns[plan.testing].note, hasRecoveryChoice(contract) ? recoveryOptions[plan.recovery].note : null,
      insuranceTiers[plan.insurance].note].filter(Boolean).join(" ");
  }
  const aligned = gateIsOpen(flight);
  const offset = flight.gateOffsetSeconds;
  const drift = offset === 0 ? "Centered on the gate" : `${labelDuration(Math.abs(offset))} ${offset > 0 ? "ahead of" : "behind"} the gate`;
  const pastParking = contact => contact.time > flight.parking;
  const risk = phase === "parking" && screening
    ? chanceOfImpact(screening.hazardous.filter(pastParking), shellMultiplier(contract)) : screening?.risk;
  const closest = phase === "parking"
    ? screening?.contacts.find(pastParking) ?? screening?.hazardous.find(pastParking) : screening?.contacts[0];
  const deadline = scenario.windows[plan.siteId].center + contract.deadlineMinutes * minute;
  const deliveryNote = flight.onTime ? `On time · cutoff ${utc(deadline).slice(0, 5)}` : `Late · cutoff ${utc(deadline).slice(0, 5)}`;
  const riskNote = closest ? `${labelDistance(closest.distanceKm)} closest pass`
    : screening ? "No nearby passes remaining" : "Checking flight path";
  const vehicleRisk = phase === "parking" ? flight.risks.remaining : flight.risks.total;
  byId("plan-readout").innerHTML = `<dl class="metrics flight-metrics">
    ${metric("Impact risk", risk === undefined ? "—" : labelRisk(risk), riskNote, risk > .2 ? "danger" : risk > 0 ? "warning" : "")}
    ${metric("Vehicle risk", pct(vehicleRisk), phase === "parking" ? "Insertion and deployment" : "Ascent, insertion and deployment", vehicleRisk > .2 ? "danger" : vehicleRisk > .05 ? "warning" : "")}
    ${metric("Deployment gate", aligned ? "Aligned" : "Miss", drift, aligned ? "aligned" : "warning")}
    ${metric("Delivery UTC", utc(flight.arrival).slice(0, 5), deliveryNote, flight.onTime ? "" : "warning")}
    ${metric("Flight cost", usd(flight.cost), flight.premium ? `Includes ${usd(flight.premium)} premium` : "Paid at launch")}
    ${metric("Profit if delivered", usd(flight.profit), `${signedUsd(flight.payout - flight.cost)} if the launch fails`, flight.profit < 0 ? "danger" : "")}
  </dl>${renderBreakdown()}`;
  const align = byId("align-launch");
  if (align) align.hidden = aligned || suggestedLaunch(scenario, plan) === undefined;
  const needsResponse = phase === "parking" && flight.incident && plan.response === undefined;
  const afforded = phase !== "plan" || company.cash >= flight.cost;
  const submit = byId("mission-action").querySelector(".primary");
  submit.disabled = !screening || animating || needsResponse || !afforded;
  const label = needsResponse ? "Resolve the anomaly first" : phase === "plan" ? "Launch to parking orbit" : !aligned ? "Fly with gate misalignment"
    : risk > 0 ? "Fly the screened risk" : "Fly to deployment";
  submit.firstElementChild.textContent = label;
  const note = byId("planning-note");
  note.textContent = !screening ? "Screening the flight path…"
    : needsResponse ? "Choose a response above. Either choice changes your costs or risk."
    : !afforded ? `This plan costs ${usd(flight.cost)} and you have ${usd(company.cash)}. Lower your testing, booster or insurance costs.`
    : !aligned ? `The gate allows ±${gateToleranceSeconds} seconds. ${phase === "plan" ? "Adjust liftoff or parking coast." : "Adjust your parking coast before committing."}`
    : risk > .2 ? `Range flags a close pass at ${elapsed(closest.time, flight)}. Change the coast or test a burn to improve clearance.`
    : risk > 0 ? "The route is aligned. A close pass still carries impact risk."
    : "The route is aligned and clear through deployment.";
  note.classList.toggle("warning", Boolean(screening) && (!aligned || risk > .2 || !afforded));
  submit.classList.toggle("risky-action", phase === "parking" && (!aligned || risk > .2));
}

const outcomeTitles = {
  collision: "Collision", "launch-failure": "Launch failure", "insertion-failure": "Insertion failure",
  "deployment-failure": "Separation failure", delivered: "Payload deployed", missed: "Deployment gate missed",
};

function explain(kind) {
  return {
    collision: "A simulated impact destroyed the vehicle and payload.",
    "launch-failure": `${outcome.cause}. The vehicle was lost during ascent.`,
    "insertion-failure": "The upper stage failed its insertion burn. The payload was lost.",
    "deployment-failure": "The vehicle reached the gate, but the payload did not separate.",
    delivered: "The payload reached the deployment gate and is in its assigned orbit.",
    missed: "The vehicle reached the target shell outside the gate tolerance. Mission Control held the payload.",
  }[kind];
}

function settlement() {
  const delivered = outcome.kind === "delivered";
  const payout = failureKinds.includes(outcome.kind) ? flight.payout : 0;
  return {
    delivered, payout,
    net: (delivered ? flight.award : 0) - flight.cost + payout,
    reputation: delivered ? contract.reputation[flight.onTime ? "onTime" : "late"] : contract.reputation.failed,
  };
}

function settle() {
  if (hasSettled(company, scenario.id)) return;
  const result = settlement();
  company = settleFlight(company, {
    scenarioId: scenario.id, contractId: contract.id, name: contract.name, outcome: outcome.kind,
    net: result.net, reputation: result.reputation, at: Date.now(),
  });
  saveCompany(company);
}

function renderControls() {
  if (!scenario) {
    controls.innerHTML = heading("Flight planner", "Planning", openingNextFlight
      ? "Opening the next launch window." : `Loading the catalog for ${contract.name}.`)
      + `<p id="loading-note" class="panel-event" role="status">Preparing flight screening…</p>`;
    return;
  }
  if (phase !== "debrief") {
    const planning = phase === "plan";
    controls.innerHTML = (planning
      ? heading("Flight planner", "Planning", `Fly ${vehicle.name} into the ${contract.inclinationDegrees}° plane, then screen your route to the deployment gate. Testing, booster and insurance are locked at liftoff.`)
      : heading("Parking orbit", "In flight", `${vehicle.name} is holding. You can still change the coast and burn before committing to the gate.`))
      + renderIncident() + renderInputs() + '<div id="plan-readout" aria-live="polite"></div><p id="planning-note" class="planning-note"></p>'
      + (planning ? '<button type="button" id="align-launch" class="text-button" data-action="align">Find a gate-aligned liftoff</button>' : "")
      + '<div id="mission-action" class="action-dock">' + button("Launch to parking orbit", planning ? "launch" : "fly") + "</div>";
    renderReadout();
  } else {
    const { delivered, payout, net, reputation } = settlement();
    const again = contract.repeatable || !delivered;
    controls.innerHTML = heading("Mission debrief", delivered ? "Delivered" : "Failed", explain(outcome.kind))
      + `<div class="panel-event${delivered ? "" : " warning"}"><h3>${outcomeTitles[outcome.kind]}</h3><p id="result-note"></p></div>`
      + `<dl class="metrics">${metric("Net result", signedUsd(net), "", net >= 0 ? "aligned" : "danger")}${metric("Reputation", `${reputation > 0 ? "+" : ""}${reputation}`)}</dl>`
      + details([["Launch site", launchSites[plan.siteId].name], ["Payload", delivered ? "Deployed" : "Lost"],
        ["Award", usd(delivered ? flight.award : 0)], ["Flight cost", usd(flight.cost)], ["Insurance payout", usd(payout)],
        ["Cash now", usd(company.cash)]])
      + `<div class="action-dock">${again ? button("Plan another flight", "replay") : ""}<a class="secondary link-button" href="contracts.html">Contract board</a></div>`;
    byId("result-note").textContent = outcome.kind === "collision" ? `${outcome.contact.object.name} · ${elapsed(outcome.time, flight)}`
      : outcome.kind === "delivered" ? datedUtc(flight.arrival)
      : outcome.kind === "missed" ? `${labelDuration(Math.abs(flight.gateOffsetSeconds))} off the gate · tolerance ±${gateToleranceSeconds} s`
      : `${outcome.cause} · ${elapsed(outcome.time, flight)}`;
  }
  renderProgress();
}

function renderProgress() {
  const complete = phase === "debrief";
  byId("wallet").textContent = usd(company.cash);
  byId("rank").textContent = number.format(company.reputation);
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
    outcome: outcome?.kind === "collision" ? "contact"
      : outcome?.kind === "launch-failure" || outcome?.kind === "insertion-failure" ? "vehicle" : "gate",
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
    callout.classList.toggle("warning", collisionRisk(contact.distanceKm, shellMultiplier(contract)) > 0);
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
    if (collisionRisk(contact.distanceKm, shellMultiplier(contract))) distance.classList.add("warning");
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

function finishFlight(event, time) {
  outcome = event ? { kind: event.kind, time, cause: event.cause, contact: event.contact }
    : { kind: gateIsOpen(flight) ? "delivered" : "missed", time };
  phase = "debrief";
  preview = "outcome";
  settle();
  save();
  renderControls();
}

function fly(toParking) {
  if (!screening || animating) return;
  if (toParking && company.cash < flight.cost) return;
  const start = toParking ? flight.launch : flight.parking;
  const destination = toParking ? flight.parking : flight.arrival;
  const event = firstEvent(scenario, plan, screening.hazardous, start, destination);
  const end = event?.time ?? destination;
  const done = () => {
    animating = false;
    if (!toParking || event) finishFlight(event, end);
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
  worker.postMessage({ type: "start", attempt, contractId: contract.id, shells: profile() });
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
      } else if (resume.phase === "debrief" && outcomeKinds.includes(resume.outcome?.kind)
        && Number.isFinite(resume.outcome.time)) {
        phase = "debrief";
        preview = "outcome";
        outcome = resume.outcome;
      }
    }
    resume = undefined;
    flight = flightPlan(scenario, plan);
    if (phase === "debrief") settle();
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
  if (phase === "plan" && ["testing", "insurance", "recovery"].includes(name)) updatePlan({ [name]: value });
});
controls.addEventListener("toggle", event => {
  if (event.target.classList?.contains("breakdown")) breakdownOpen = event.target.open;
}, true);
controls.addEventListener("click", event => {
  if (animating) return;
  const response = event.target.closest("[data-response]")?.dataset.response;
  if (response && phase === "parking" && plan.response === undefined) {
    updatePlan({ response });
    renderControls();
    byId("panel-title").focus({ preventScroll: true });
    return;
  }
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
  // Load the live shell densities first so the odds and premiums shown here match the ones the worker uses.
  await loadSky();
  renderControls();
  worker.postMessage({ type: "start", attempt, contractId: contract.id, shells: profile() });
} catch {
  screeningFailed();
}
