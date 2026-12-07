import { getCleanupContract, ratesNote } from "./mission-data/cleanup-contracts.js";
import { targets } from "./mission-data/cleanup-targets.js";
import { approachProfiles, launchOptions, levelOf, outfits, resolveTargets, tracks } from "./servicer.js";
import {
  cheapestFeasible, defaultChoices, flightPlan, flyCleanup, incidentChance, incidentTypes, premiumRate,
} from "./cleanup-mission.js";
import { insuranceTiers, testCampaigns } from "./mission-risk.js";
import { cleanupAvailability, hasSettled, loadCompany, saveCompany, settleFlight } from "./economy.js";
import { congestionFor, profile, setProfile } from "./congestion.js";
import { describeSky, loadSky } from "./sky.js";
import { pct, signedUsd, usd } from "./format.js";

const byId = id => document.getElementById(id);
const contract = getCleanupContract(new URLSearchParams(location.search).get("contract"));
if (!contract) {
  location.replace("contracts.html");
  await new Promise(() => {}); // Stop here while the browser navigates to the board.
}

const controls = byId("mission-controls");
const storageKey = `orbital-atlas-cleanup-v1:${contract.id}`;
const number = new Intl.NumberFormat("en-US");
const remove = contract.mission === "remove";
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const heat = ["#3b6fb0", "#3f9fd0", "#4de4fd", "#a8f07c", "#ffe36e", "#ffb347", "#ff8a3c", "#ff4d4d"];
const esc = text => String(text).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
const labelRisk = risk => risk > 0 && risk < .01 ? "<1%" : `${Math.round(risk * 100)}%`;
const clone = value => JSON.parse(JSON.stringify(value));

let company = loadCompany();
let sky = null;
let liveResolved = null;
let timer;
let breakdownOpen = false;

const freshState = choices => ({
  seed: Math.random().toString(36).slice(2, 8), phase: "plan",
  choices: clone(choices ?? defaultChoices), response: undefined, levels: null, shown: 0, resolved: null, shells: null,
});

function sanitize(choices) {
  const merged = { ...defaultChoices, ...choices, outfit: { ...defaultChoices.outfit, ...choices?.outfit } };
  if (!(merged.launch in launchOptions)) merged.launch = defaultChoices.launch;
  if (!(merged.approach in approachProfiles)) merged.approach = defaultChoices.approach;
  if (!(merged.testing in testCampaigns)) merged.testing = defaultChoices.testing;
  if (!(merged.insurance in insuranceTiers)) merged.insurance = defaultChoices.insurance;
  return merged;
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    const inFlight = saved?.phase === "flight" || saved?.phase === "debrief";
    if (typeof saved?.seed === "string" && ["plan", "flight", "debrief"].includes(saved.phase) && saved.choices
      && (!inFlight || (saved.levels && Array.isArray(saved.resolved) && saved.resolved.length === contract.targetIds.length
        && Array.isArray(saved.shells) && Number.isInteger(saved.shown)))) {
      return { ...freshState(), ...saved, choices: sanitize(saved.choices) };
    }
  } catch { /* A mission can run with browser storage disabled. */ }
  return freshState();
}

let state = loadState();

function save() {
  try { localStorage.setItem(storageKey, JSON.stringify(state)); }
  catch { /* Continue the current session. */ }
}

const scenarioId = () => `${contract.id}:${state.seed}`;
const resolvedNow = () => state.phase === "plan" ? liveResolved : state.resolved;
const levelsNow = () => state.phase === "plan" ? company.capabilities : state.levels;
const currentPlan = () => flightPlan(scenarioId(), contract, resolvedNow(), levelsNow(), state.choices, state.response);
const currentFlight = () => flyCleanup(scenarioId(), contract, resolvedNow(), levelsNow(), state.choices, state.response);

// The anomaly pauses the flight when the next stage to run is the one it hits and the player hasn't answered yet.
const paused = result => Boolean(result.plan.incident) && state.response === undefined
  && result.log[state.shown]?.id === result.plan.incident.stage;

function heading(title, status, copy) {
  return `<div class="panel-heading"><h2 id="panel-title" tabindex="-1">${title}</h2><span class="phase-badge">${status}</span></div>
    <p class="panel-copy">${copy}</p>`;
}
const button = (label, action, kind = "primary") =>
  `<button type="button" class="${kind}" data-action="${action}"><span>${label}</span>${kind === "primary" ? '<span aria-hidden="true">→</span>' : ""}</button>`;
const details = rows => `<dl class="detail-list">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>`;
const metric = (label, value, note = "", tone = "") =>
  `<div class="metric ${tone}"><dt>${label}</dt><dd>${value}</dd>${note ? `<dd class="metric-note">${note}</dd>` : ""}</div>`;

function choiceGroup(name, legend, options, type = "radio") {
  return `<fieldset class="burn-controls choice-controls"><legend>${legend}</legend>
    <div class="burn-options">${options.map(({ id, label, note, checked, disabled }) =>
      `<label><input name="${name}" type="${type}" value="${id}"${checked ? " checked" : ""}${disabled ? " disabled" : ""}><span>${label}<small>${note}</small></span></label>`).join("")}</div>
  </fieldset>`;
}

// ---- The left column: targets, checks, congestion, stages ----

const tumbleLabel = tumble => tumble < .15 ? "Stable" : tumble < .35 ? "Slow tumble" : tumble < .6 ? "Tumbling" : "Fast tumble";

function renderTargets() {
  byId("targets").innerHTML = resolvedNow().map(target => {
    const badges = [target.standIn ? "Stand-in" : null, target.prepared ? "Docking plate" : null,
      target.priority ? `Top 50 · #${target.priority}` : null].filter(Boolean);
    const orbit = target.orbit;
    return `<article class="target-card">
      <div class="contract-top"><div><h3>${esc(target.name)}</h3><p class="contract-parties">${esc(target.longName)}</p></div>
        <div class="badge-row">${badges.map(text => `<span class="kind-badge">${esc(text)}</span>`).join("")}</div></div>
      ${details([
        ["NORAD ID", target.id],
        ["Mass", target.massKg ? `${number.format(target.massKg)} kg` : "Not published"],
        ["Motion", `${tumbleLabel(target.tumble)} · game rating`],
        ["Altitude", `${orbit.meanKm} km (${orbit.perigeeKm}–${orbit.apogeeKm})`],
        ["Inclination", `${orbit.inclinationDegrees}°`],
        ["Orbit data", target.source === "live" ? `Live catalog${orbit.epoch ? ", epoch " + esc(String(orbit.epoch).slice(0, 10)) : ""}` : "Built-in, 6 Dec 2026"],
      ])}
      <p class="target-note">${esc(target.note ?? "")}${target.sizeNote ? " " + esc(target.sizeNote) : ""}</p>
    </article>`;
  }).join("");
}

function renderChecks() {
  const card = byId("checks-card");
  card.hidden = state.phase !== "plan";
  if (state.phase !== "plan") return;
  const p = currentPlan();
  const rows = p.checks.map(check => {
    const fix = check.ok ? "" : check.track
      ? `<a href="workshop.html">Research ${tracks[check.track].label.toLowerCase()} level ${check.level}</a>`
      : esc(check.fix ?? "");
    return `<tr><td>${check.label}</td><td>${esc(check.need)}</td><td>${esc(check.have)}</td>
      <td class="${check.ok ? "gain" : "loss"}"><span class="sr-only">${check.ok ? "Met" : "Not met"}</span><span aria-hidden="true">${check.ok ? "✓" : "✗"}</span></td></tr>
      ${fix ? `<tr class="fix-row"><td colspan="4">${fix}</td></tr>` : ""}`;
  }).join("");
  byId("checks").innerHTML = `<p class="section-note ${p.feasible ? "good" : "warning"}">${p.feasible
    ? "Your servicer meets every requirement for this mission."
    : "Your servicer can't fly this mission yet. Fix what is marked below."}</p>
    <table class="history-table checks-table"><thead><tr><th>Requirement</th><th>Needed</th><th>You have</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderCongestion() {
  const shells = profile();
  const peak = Math.max(...shells.map(shell => shell.density));
  byId("congestion").innerHTML = resolvedNow().map(target => {
    const crowd = congestionFor(target.orbit.meanKm);
    if (!crowd.shell) {
      return `<div class="congestion-block"><h3>${esc(target.name)}</h3><p class="section-note">This orbit sits outside the shells we measure, so it adds no extra risk.</p></div>`;
    }
    const low = Math.max(0, crowd.index - 3);
    const rows = shells.slice(low, crowd.index + 4).map((shell, offset) => {
      const index = low + offset;
      const level = Math.max(0, Math.min(1, Math.log10(Math.max(shell.density, 1e-10) / 1e-9) / 2.6));
      return `<li class="shell-line${index === crowd.index ? " here" : ""}"><span>${shell.minKm}–${shell.maxKm} km</span>
        <span><i class="shell-fill" style="width:${Math.max(1, Math.sqrt(shell.density / peak) * 100)}%;background:${heat[Math.min(heat.length - 1, Math.floor(level * heat.length))]}"></i></span>
        <span class="shell-count">${number.format(Math.round(shell.count))}</span></li>`;
    }).reverse().join("");
    const factor = crowd.factor >= 10 ? Math.round(crowd.factor) : crowd.factor.toFixed(1);
    return `<div class="congestion-block"><h3>${esc(target.name)} · ${crowd.label}</h3>
      <p class="section-note">About ${number.format(Math.round(crowd.shell.count))} tracked objects share this shell, ${factor}× the reference density.
        ${crowd.yearlyOdds > 0 ? `A 10 m² object here is hit about once in ${number.format(Math.round(1 / crowd.yearlyOdds))} years.` : ""}
        In the game, every day spent here carries ${crowd.collision.toFixed(1)}× the conjunction odds, and insurance costs ${crowd.premium.toFixed(1)}× as much.</p>
      <ol class="shell-lines" aria-label="Objects in the shells around ${crowd.label}, highest altitude first">${rows}</ol></div>`;
  }).join("");
}

function stageDetail(stage, entry, revealed) {
  const parts = [];
  if (stage.shell) parts.push(`${stage.days} days in the ${stage.shell.label} shell · ×${stage.shell.collision.toFixed(1)} congestion`);
  if (stage.vehicle) parts.push(stage.vehicle);
  const share = payoutShare(stage);
  if (share) parts.push(`Pays ${usd(contract.award.amount * share)} on success`);
  if (entry && revealed && entry.retried) parts.push("The spare grapple made a second attempt");
  if (entry && revealed && entry.incident) parts.push(`Affected by the ${incidentTypes[entry.incident].title.toLowerCase()}`);
  if (entry && revealed && entry.cause) parts.push(entry.cause);
  return parts.join(" · ");
}

function payoutShare(stage) {
  if (!stage.milestone) return 0;
  const milestone = contract.milestones.find(item => item.id === stage.milestone);
  if (!milestone) return 0;
  return milestone.id === "deorbit" ? milestone.share : milestone.share / contract.targetIds.length;
}

function renderStages() {
  const p = currentPlan();
  const result = state.phase === "plan" ? null : currentFlight();
  const log = result?.log ?? [];
  const shown = state.phase === "debrief" ? log.length : state.shown;
  const failed = result?.failedAt;
  byId("stages").innerHTML = p.stages.map((stage, index) => {
    const entry = log[index];
    let status = "pending";
    if (result) {
      if (index < shown) status = entry.ok ? "ok" : "failed";
      else if (index === shown && state.phase === "flight" && entry) status = "active";
      else if (state.phase === "debrief" && failed) status = "skipped";
    }
    const mark = { ok: "✓", failed: "✗", active: "●", skipped: "–", pending: "○" }[status];
    const label = { ok: "Passed", failed: "Failed", active: "In progress", skipped: "Not reached", pending: "Pending" }[status];
    const detail = stageDetail(stage, entry, index < shown);
    return `<li class="stage-item ${status}"><span class="stage-mark" aria-hidden="true">${mark}</span>
      <div><strong>${esc(stage.title)}</strong><span class="sr-only"> ${label}</span>${detail ? `<small>${esc(detail)}</small>` : ""}</div>
      <span class="stage-risk">${labelRisk(stage.risk)}</span></li>`;
  }).join("");
  byId("stages-note").textContent = state.phase === "plan" ? "Chance each stage fails"
    : state.phase === "flight" ? `Stage ${Math.min(shown + 1, p.stages.length)} of ${p.stages.length}` : "Mission complete";
}

// ---- The right column ----

function renderPlanner() {
  const p = currentPlan();
  const status = cleanupAvailability(contract, company, p.needs, 0);
  const award = contract.award.amount;
  const resolved = resolvedNow();
  const rate = premiumRate(contract, resolved);
  const baseDays = Object.values(contract.opsDays).reduce((sum, value) => sum + value, 0);
  const choices = state.choices;
  const reputation = status.reasons.find(reason => reason.kind === "reputation");
  const done = status.state === "done";
  const mass = p.spec.massKg;

  if (done) {
    controls.innerHTML = heading("Contract complete", "Done", remove ? "The targets are out of orbit." : "This contract is complete.")
      + `<div class="action-dock"><a class="primary link-button-primary" href="contracts.html"><span>Contract board</span><span aria-hidden="true">→</span></a></div>`;
    return;
  }

  const gearNote = key => {
    const item = outfits[key];
    const base = `${item.detail} +${item.massKg} kg, +${usd(item.buildUsd)}`;
    return item.needs && levelOf(company.capabilities, item.needs) === 0 ? "Needs a capture level" : base;
  };
  const gear = Object.entries(outfits).map(([key, item]) => ({
    id: key, label: item.label, note: gearNote(key), checked: Boolean(choices.outfit[key]) && !(key === "grapple" && (!remove || levelOf(company.capabilities, "capture") === 0)),
    disabled: key === "grapple" && (!remove || levelOf(company.capabilities, "capture") === 0),
  }));
  controls.innerHTML = heading("Mission planner", "Planning",
    `Build a servicer from the capabilities you own, choose how to launch and approach, then fly. Every choice is locked at launch.`)
    + (reputation ? `<div class="panel-event warning"><h3>Reputation locked</h3><p>This contract needs ${reputation.need} reputation, and you have ${company.reputation}.</p></div>` : "")
    + '<div class="planning-inputs">'
    + choiceGroup("launch", "Launch", Object.entries(launchOptions).map(([id, option]) => ({
      id, label: option.label, checked: choices.launch === id,
      note: `${usd(option.costUsd(mass))} · ${number.format(Math.round(option.capacityKg(resolved[0].orbit.meanKm)))} kg limit`,
    })))
    + `<div class="burn-note">${launchOptions[choices.launch].note}</div>`
    + choiceGroup("approach", "Approach", Object.entries(approachProfiles).map(([id, profileOption]) => ({
      id, label: profileOption.label, checked: choices.approach === id,
      note: `${profileOption.riskFactor}× risk · about ${Math.round(baseDays * profileOption.dayFactor)} days`,
    })))
    + `<div class="burn-note">${approachProfiles[choices.approach].note}</div>`
    + choiceGroup("outfit", "Extra gear for this flight", gear, "checkbox")
    + choiceGroup("testing", "Test campaign", Object.entries(testCampaigns).map(([id, test]) => ({
      id, label: test.label, checked: choices.testing === id,
      note: `${test.costShare ? `+${Math.round(test.costShare * 100)}% cost` : "No extra cost"} · ${test.riskFactor}× risk`,
    })))
    + choiceGroup("insurance", "Insurance", Object.entries(insuranceTiers).map(([id, tier]) => ({
      id, label: tier.label, checked: choices.insurance === id,
      note: tier.coverage ? `${usd(Math.round(award * tier.coverage * rate))} premium` : "No premium",
    })))
    + `<div class="burn-note">${insuranceTiers[choices.insurance].coverage
      ? `Pays ${Math.round(insuranceTiers[choices.insurance].coverage * 100)}% of any award you haven't earned yet if the mission fails.` : "No cover. A failure costs the whole mission."}</div>`
    + "</div>"
    + '<div id="plan-readout" aria-live="polite"></div><p id="planning-note" class="planning-note"></p>'
    + `<div id="mission-action" class="action-dock">${button("Launch the mission", "launch")}</div>`;

  const chance = incidentChance(contract, resolved, p.choices);
  const tone = p.successChance < .5 ? "danger" : p.successChance < .75 ? "warning" : "aligned";
  const factors = p.complexity.factors.filter(factor => factor.value > 0).map(factor => [factor.label, `+${factor.value.toFixed(2)}`]);
  byId("plan-readout").innerHTML = `<dl class="metrics flight-metrics">
    ${metric("Chance of success", pct(p.successChance), "Every stage must pass", tone)}
    ${metric("Mission cost", usd(p.costs.total), p.costs.premium ? `Includes ${usd(p.costs.premium)} premium` : "Paid when you launch")}
    ${metric("Profit if it succeeds", usd(p.profit), `${usd(award)} award`, p.profit < 0 ? "danger" : "")}
    ${metric("Anomaly chance", `${Math.round(chance * 100)}%`, `Complexity ×${p.complexity.score.toFixed(2)}`, chance > .4 ? "warning" : "")}
    ${metric("Servicer", `${number.format(Math.round(mass))} kg`, `${number.format(Math.round(p.spec.deltaV))} m/s delta-v`)}
    ${metric("Days on orbit", String(p.operationsDays), `${usd(p.operationsUsd)} in operations`)}
  </dl>
  <details class="breakdown"${breakdownOpen ? " open" : ""}><summary>Cost and risk breakdown</summary>
    <h4>Costs</h4>${details([...p.costs.items.filter(item => item.amount).map(item => [item.label, usd(item.amount)]), ["Total", usd(p.costs.total)]])}
    <h4>Chance each stage fails</h4>${details(p.stages.map(stage => [stage.title, labelRisk(stage.risk)]))}
    <h4>Mission complexity ×${p.complexity.score.toFixed(2)}</h4>${details([["Base", "1.00"], ...factors])}
    <p class="breakdown-note">An anomaly can strike during the flight and asks for a response. Operations cost grows with the capabilities you fly.</p>
  </details>`;

  const afforded = company.cash >= p.costs.total;
  const ok = p.feasible && afforded && !reputation;
  const launchButton = byId("mission-action").querySelector(".primary");
  launchButton.disabled = !ok;
  const note = byId("planning-note");
  note.textContent = reputation ? `Come back with ${reputation.need} reputation.`
    : !p.feasible ? "Your servicer can't meet every requirement. See the checks on the left."
    : !afforded ? `This plan costs ${usd(p.costs.total)} and you have ${usd(company.cash)}. Lower the testing, gear or insurance, or pick a cheaper launch.`
    : p.profit < 0 ? "This plan loses money even if it succeeds. Cheaper gear or a rideshare launch can fix that."
    : "The servicer meets every requirement. Launching pays the mission cost.";
  note.classList.toggle("warning", !ok || p.profit < 0);
}

function renderFlight() {
  const result = currentFlight();
  const incident = result.plan.incident;
  const holding = paused(result);
  const revealed = incident && (state.response !== undefined || result.log.findIndex(entry => entry.id === incident.stage) < state.shown);
  const definition = incident ? incidentTypes[incident.type] : null;
  let incidentHtml = "";
  if (holding) {
    incidentHtml = `<div class="panel-event warning incident" role="alert"><h3>${definition.title}</h3><p>${definition.detail}</p>
      <div class="response-options">${Object.entries(definition.responses).map(([id, response]) => {
        const blocked = company.cash < result.cost + response.costUsd;
        return `<button type="button" class="response" data-response="${id}"${blocked ? " disabled" : ""}><strong>${response.label}</strong><small>${response.note}${blocked ? " You can't afford it." : ""}</small></button>`;
      }).join("")}</div></div>`;
  } else if (revealed && state.response !== undefined) {
    incidentHtml = `<div class="panel-event"><h3>${definition.title}</h3><p>Response: ${definition.responses[state.response]?.label ?? "None"}.</p></div>`;
  }
  controls.innerHTML = heading("Mission in progress", "In flight",
    "The servicer is working through its stages. The dice are already cast, so your earlier choices decide the odds and these stages decide the result.")
    + incidentHtml + '<p id="flight-status" class="planning-note" role="status"></p>'
    + `<div class="action-dock">${button("Skip to the result", "skip", "secondary")}</div>`;
  updateFlightStatus(result, holding);
}

function updateFlightStatus(result = currentFlight(), holding = paused(result)) {
  const status = byId("flight-status");
  if (!status) return;
  const entry = result.log[state.shown];
  status.textContent = holding ? "Mission control is holding. Choose a response to continue."
    : entry ? `Running: ${entry.title}` : "Finishing the mission.";
  const skip = controls.querySelector('[data-action="skip"]');
  if (skip) skip.disabled = holding;
}

const outcomeTitles = {
  delivered: remove ? "Debris removed" : "Survey complete", "launch-failure": "Launch failure",
  collision: "Collision in orbit", "mission-failure": "Mission failed",
};

function renderDebrief() {
  const result = currentFlight();
  const delivered = result.outcome === "delivered";
  const last = result.log.at(-1);
  const explanation = delivered
    ? (remove ? "The servicer captured the target and brought it down. Both burned up on reentry." : "The servicer reached every target and sent back its survey.")
    : `${last.cause}.${result.payment ? ` You still earned ${usd(result.payment)} for the milestones you reached.` : ""}`;
  controls.innerHTML = heading("Mission debrief", delivered ? "Complete" : "Failed", explanation)
    + `<div class="panel-event${delivered ? "" : " warning"}"><h3>${outcomeTitles[result.outcome]}</h3><p>${delivered ? "Every stage passed." : `Stopped at: ${esc(last.title)}`}</p></div>`
    + `<dl class="metrics">${metric("Net result", signedUsd(result.net), "", result.net >= 0 ? "aligned" : "danger")}${metric("Reputation", `${result.reputation > 0 ? "+" : ""}${result.reputation}`)}</dl>`
    + details([
      ["Award earned", `${usd(result.payment)} · ${Math.round(result.paidShare * 100)}% of ${usd(contract.award.amount)}`],
      ["Insurance payout", usd(result.payout)],
      ["Mission cost", usd(result.cost)],
      ["Cash now", usd(company.cash)],
      ...(result.removed.length ? [["Removed from orbit", esc(result.removed.map(item => item.name).join(", "))]] : []),
      ...(result.collision ? [["Debris added", "The servicer broke up in orbit"]] : []),
    ])
    + `<div class="action-dock">${delivered ? "" : button("Plan another attempt", "again")}`
    + '<a class="secondary link-button" href="contracts.html">Contract board</a><a class="secondary link-button" href="workshop.html">Workshop</a></div>';
}

function renderProgress() {
  byId("wallet").textContent = usd(company.cash);
  byId("rank").textContent = number.format(company.reputation);
  const index = { plan: 0, flight: 1, debrief: 2 }[state.phase];
  [...byId("journey-steps").children].forEach((step, i) => {
    if (index === i) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
    step.classList.toggle("complete", i < index);
  });
}

function renderBrief() {
  document.title = `${contract.name} · Orbital Atlas`;
  byId("mission-eyebrow").innerHTML = `CLEANUP <span aria-hidden="true">/</span> ${esc(contract.kind.toUpperCase())}`;
  byId("mission-name").textContent = contract.name;
  byId("mission-summary").textContent = contract.summary;
  const resolved = resolvedNow() ?? resolveTargets(contract, targets, {});
  const basis = contract.award.basis === "estimate" ? "Game estimate" : "Published";
  byId("brief-description").textContent = `${contract.client} · flown by ${contract.provider}. ${remove ? "Capture each target and bring it down." : "Reach each target and survey it."} The award is paid in milestones, so a mission that fails late still earns what it reached.`;
  byId("brief-details").innerHTML = details([
    ["Award", `${usd(contract.award.amount)} · ${basis}`],
    ["Targets", esc(resolved.map(target => `${target.name} (${target.id})`).join(", "))],
    ...contract.milestones.map(milestone => [esc(milestone.label), `${Math.round(milestone.share * 100)}% of the award`]),
    ["Reputation", `+${contract.reputation.onTime} on success, ${contract.reputation.failed} on failure`],
    ["Rendezvous needed", `Level ${contract.rendezvous}`],
  ]);
  const notes = [contract.award.label, contract.awardNote, contract.award.currency && contract.award.currency !== "USD" ? ratesNote : null,
    ...resolved.map(target => target.note),
    "Sourced: launch prices and failure rates, award sizes, orbits from the live catalog, and the orbital mechanics. Assumed: every stage's base risk, the effect of margins and approach style, daily operations cost, and the conjunction rate. The direction is realistic and the numbers are the game's.",
  ].filter(Boolean);
  byId("brief-notes").replaceChildren(...[...new Set(notes)].map(text => Object.assign(document.createElement("li"), { textContent: text })));
  const seen = new Set();
  const sources = [...contract.sources, ...resolved.flatMap(target => target.sources ?? []), ...launchOptions[state.choices.launch].sources];
  byId("brief-sources").replaceChildren(...sources.filter(({ url }) => !seen.has(url) && seen.add(url)).map(({ label, url }) => {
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

function renderControls() {
  if (state.phase === "plan") renderPlanner();
  else if (state.phase === "flight") renderFlight();
  else renderDebrief();
}

function renderAll() {
  renderTargets();
  renderChecks();
  renderCongestion();
  renderStages();
  renderControls();
  renderProgress();
  renderBrief();
}

// ---- Flow ----

function settle(result) {
  if (hasSettled(company, scenarioId())) return;
  company = settleFlight(company, {
    scenarioId: scenarioId(), contractId: contract.id, name: contract.name, outcome: result.outcome,
    net: result.net, reputation: result.reputation, at: Date.now(), removed: result.removed, inspected: result.inspected,
  });
  saveCompany(company);
}

function finish(result) {
  state.phase = "debrief";
  settle(result);
  save();
  renderAll();
  byId("panel-title").focus({ preventScroll: true });
}

function advance() {
  clearTimeout(timer);
  if (state.phase !== "flight") return;
  const result = currentFlight();
  if (paused(result)) {
    renderFlight();
    renderStages();
    byId("panel-title").focus({ preventScroll: true });
    return;
  }
  if (state.shown >= result.log.length) {
    finish(result);
    return;
  }
  state.shown++;
  save();
  renderStages();
  updateFlightStatus(result);
  if (reducedMotion) advance();
  else timer = setTimeout(advance, 800);
}

function launch() {
  const p = currentPlan();
  if (!p.feasible || company.cash < p.costs.total) return;
  const status = cleanupAvailability(contract, company, p.needs, 0);
  if (status.reasons.some(reason => reason.kind === "reputation") || status.state === "done") return;
  state.levels = clone(company.capabilities);
  state.resolved = clone(liveResolved);
  state.shells = clone(profile());
  state.phase = "flight";
  state.shown = 0;
  state.response = undefined;
  save();
  renderAll();
  byId("panel-title").focus({ preventScroll: true });
  if (matchMedia("(max-width: 720px)").matches) controls.scrollIntoView({ block: "start" });
  advance();
}

// Start from a launch that can carry the servicer, so a well-equipped company isn't handed a plan that can't fly.
function pickLaunch() {
  if (currentPlan().feasible) return;
  const found = cheapestFeasible(contract, liveResolved, company.capabilities, state.choices);
  if (found) state.choices.launch = found.launch;
}

function nextAttempt() {
  state = freshState(state.choices);
  setProfile(sky.shells);
  pickLaunch();
  save();
  renderAll();
  byId("panel-title").focus({ preventScroll: true });
}

function skip() {
  const result = currentFlight();
  const incident = result.plan.incident;
  const stop = incident && state.response === undefined ? result.log.findIndex(entry => entry.id === incident.stage) : -1;
  state.shown = stop >= 0 ? Math.max(state.shown, stop) : result.log.length;
  advance();
}

controls.addEventListener("input", event => {
  if (state.phase !== "plan") return;
  const { name, value, checked, type } = event.target;
  if (name === "outfit") state.choices.outfit = { ...state.choices.outfit, [value]: checked };
  else if (["launch", "approach", "testing", "insurance"].includes(name) && type === "radio") state.choices[name] = value;
  else return;
  save();
  const focus = `[name="${name}"][value="${value}"]`;
  renderChecks();
  renderStages();
  renderControls();
  controls.querySelector(focus)?.focus({ preventScroll: true });
});
controls.addEventListener("toggle", event => {
  if (event.target.classList?.contains("breakdown")) breakdownOpen = event.target.open;
}, true);
controls.addEventListener("click", event => {
  const response = event.target.closest("[data-response]")?.dataset.response;
  if (response && state.phase === "flight" && state.response === undefined) {
    state.response = response;
    save();
    renderFlight();
    renderStages();
    byId("panel-title").focus({ preventScroll: true });
    advance();
    return;
  }
  switch (event.target.closest("[data-action]")?.dataset.action) {
    case "launch": launch(); break;
    case "skip": skip(); break;
    case "again": nextAttempt(); break;
  }
});
byId("brief-button").addEventListener("click", () => byId("brief-dialog").showModal());

renderProgress();
controls.innerHTML = heading("Mission planner", "Planning", "Loading the live sky for this mission…");
sky = await loadSky();
byId("sky-source").textContent = describeSky(sky);
liveResolved = resolveTargets(contract, targets, sky.orbits);
if (state.phase !== "plan") setProfile(state.shells);
else pickLaunch();
if (state.phase === "debrief") settle(currentFlight());
renderAll();
if (state.phase === "flight") advance();
