import { cleanupList } from "./mission-data/cleanup-contracts.js";
import { targets } from "./mission-data/cleanup-targets.js";
import { buyUpgrade, loadCompany, saveCompany } from "./economy.js";
import {
  launchOptions, levelOf, maxLevel, nextUpgrade, outfits, requirements, resolveTargets, servicerSpec, trackNames, tracks,
} from "./servicer.js";
import { loadSky } from "./sky.js";
import { usd } from "./format.js";

const byId = id => document.getElementById(id);
const number = new Intl.NumberFormat("en-US");
let company = loadCompany();
let sky = null;
let notice = null;

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function effectText(track, definition) {
  if (track === "maneuvering") return `${number.format(definition.deltaV)} m/s of delta-v`;
  if (track === "capture" && definition.maxMassKg) {
    return `Captures up to ${number.format(definition.maxMassKg)} kg${definition.preparedOnly ? ", docking-plate targets only" : ""}`;
  }
  if (track === "reentry" && definition.capacityKg) {
    return `Brings down stacks up to ${number.format(definition.capacityKg)} kg${definition.maxAltitudeKm ? ` from below ${definition.maxAltitudeKm} km` : ""}`;
  }
  if (track === "rendezvous") return `Approach level ${levelOfDefinition(track, definition)}`;
  return "";
}
const levelOfDefinition = (track, definition) => tracks[track].levels.indexOf(definition);

function trackCard(track) {
  const info = tracks[track];
  const owned = levelOf(company.capabilities, track);
  const next = nextUpgrade(company.capabilities, track);
  const first = info.levels[0] ? 0 : 1;
  const card = make("article", "track-card");
  card.setAttribute("aria-labelledby", `${track}-title`);

  const top = make("div", "contract-top");
  const title = make("div");
  const heading = make("h3", "", info.label);
  heading.id = `${track}-title`;
  title.append(heading, make("p", "contract-parties", info.question));
  top.append(title, make("span", "kind-badge", `Level ${owned} of ${maxLevel}`));

  const steps = make("ol", "level-steps");
  steps.setAttribute("aria-label", `${info.label} levels`);
  for (let level = first; level <= maxLevel; level++) {
    const step = make("li", level <= owned ? "owned" : level === owned + 1 ? "next" : "");
    step.append(make("span", "step-dot", String(level)), make("span", "step-name", info.levels[level].name));
    if (level === owned) step.setAttribute("aria-current", "true");
    steps.append(step);
  }

  const current = make("p", "track-current");
  current.append(make("strong", "", info.levels[owned].name + ". "), info.levels[owned].detail);
  const effect = effectText(track, info.levels[owned]);
  card.append(top, steps, current);
  if (effect && owned >= 1) card.append(make("p", "track-effect", effect));

  if (!next) {
    card.append(make("p", "contract-lock good", "Top level reached."));
    return card;
  }

  const upgrade = make("div", "upgrade-box");
  upgrade.append(make("h4", "", `Next: ${next.name}`), make("p", "", next.detail));
  const stats = make("dl", "upgrade-stats");
  for (const [label, value] of [
    ["Research", usd(next.researchUsd)],
    ["Reputation", next.reputation ? `${next.reputation} needed` : "Open"],
    ["Effect", effectText(track, next)],
    ["Adds to every servicer", `${next.massKg - (info.levels[owned].massKg ?? 0)} kg · ${usd(next.buildUsd - (info.levels[owned].buildUsd ?? 0))}`],
  ]) {
    const row = make("div");
    row.append(make("dt", "", label), make("dd", "", value));
    stats.append(row);
  }
  upgrade.append(stats);

  const reasons = [];
  if (company.reputation < next.reputation) reasons.push(`Needs ${next.reputation} reputation.`);
  if (company.cash < next.researchUsd) reasons.push(`Needs ${usd(next.researchUsd - company.cash)} more cash.`);
  const buy = make("button", "primary");
  buy.type = "button";
  buy.dataset.track = track;
  buy.disabled = reasons.length > 0;
  buy.append(make("span", "", `Research for ${usd(next.researchUsd)}`), make("span", "", "→"));
  buy.lastElementChild.setAttribute("aria-hidden", "true");
  upgrade.append(buy);
  if (reasons.length) upgrade.append(make("p", "contract-lock", reasons.join(" ")));
  card.append(upgrade);
  return card;
}

function blueprint() {
  const spec = servicerSpec(company.capabilities);
  const rideshareOk = spec.massKg <= launchOptions.rideshare.capacityKg();
  const metrics = [
    ["Mass", `${number.format(spec.massKg)} kg`, "Bus, plus every level you own"],
    ["Build cost", usd(spec.buildUsd), "Per flight. The servicer is expended on removal missions"],
    ["Delta-v", `${number.format(spec.deltaV)} m/s`, "Extra tank adds 40%"],
    ["Captures", spec.maxCaptureMassKg ? `${number.format(spec.maxCaptureMassKg)} kg` : "Nothing yet", spec.capturePreparedOnly ? "Docking-plate targets only" : "Unprepared objects too"],
    ["Brings down", spec.reentryCapacityKg ? `${number.format(spec.reentryCapacityKg)} kg` : "Nothing yet", "Servicer plus captured target"],
    ["Cheapest launch", rideshareOk ? usd(launchOptions.rideshare.costUsd(spec.massKg)) : "Dedicated only", rideshareOk ? "Falcon 9 rideshare, 550 km sun-synchronous" : "Too heavy for a rideshare"],
  ];
  const grid = make("dl", "metrics blueprint-metrics");
  for (const [label, value, note] of metrics) {
    const metric = make("div", "metric");
    metric.append(make("dt", "", label), make("dd", "", value), make("dd", "metric-note", note));
    grid.append(metric);
  }
  const gear = make("ul", "gear-list");
  for (const item of Object.values(outfits)) {
    const entry = make("li");
    entry.append(make("strong", "", item.label), ` · ${item.detail} ${item.massKg} kg, ${usd(item.buildUsd)} per flight.`);
    gear.append(entry);
  }
  byId("blueprint").replaceChildren(grid, make("h3", "eyebrow gear-title", "EXTRA GEAR YOU CAN FIT TO A SINGLE FLIGHT"), gear);
}

function readiness() {
  const body = byId("readiness-body");
  body.replaceChildren();
  for (const contract of cleanupList) {
    const resolved = resolveTargets(contract, targets, sky?.orbits);
    const needs = requirements(contract, resolved);
    const row = make("tr");
    const name = make("td");
    name.append(make("strong", "", contract.name), make("small", "", contract.reputation.required ? `Reputation ${contract.reputation.required}` : "Open"));
    row.append(name);
    for (const track of trackNames) {
      const have = levelOf(company.capabilities, track);
      const need = needs[track];
      const cell = make("td", need === 0 ? "" : have >= need ? "gain" : "loss", need === 0 ? "—" : have >= need ? `✓ ${need}` : `${need} (have ${have})`);
      row.append(cell);
    }
    body.append(row);
  }
  byId("readiness").hidden = false;
  byId("readiness-note").textContent = !sky ? "Loading the live sky…" : sky?.source === "live" || sky?.source === "cached"
    ? "Measured against the current orbit of each target. A contract with a ✓ in every column can be flown, subject to reputation and cash."
    : "Measured against each target's built-in orbit, because the live catalog couldn't be reached.";
}

function removed() {
  const list = byId("removed-list");
  list.replaceChildren(...(company.removed ?? []).map(item => {
    const entry = make("li");
    entry.append(make("strong", "", item.name), `NORAD ${item.id} · ${item.massKg ? number.format(item.massKg) + " kg" : "mass not published"}`);
    return entry;
  }));
  list.hidden = !company.removed?.length;
  byId("removed-empty").hidden = Boolean(company.removed?.length);
}

function render() {
  byId("wallet").textContent = usd(company.cash);
  byId("rank").textContent = number.format(company.reputation);
  byId("tracks").replaceChildren(...trackNames.map(trackCard));
  const status = byId("workshop-status");
  status.hidden = !notice;
  if (notice) {
    status.textContent = notice.text;
    status.classList.toggle("warning", notice.warning);
  }
  blueprint();
  readiness();
  removed();
}

byId("tracks").addEventListener("click", event => {
  const track = event.target.closest("[data-track]")?.dataset.track;
  if (!track) return;
  const result = buyUpgrade(company, track);
  if (result.error) {
    notice = { text: result.error, warning: true };
  } else {
    company = result.company;
    saveCompany(company);
    notice = { text: `Researched ${tracks[track].label} level ${result.bought.level}: ${result.bought.name}, for ${usd(result.bought.researchUsd)}.`, warning: false };
  }
  render();
  byId("tracks").querySelector(`[data-track="${track}"]`)?.focus({ preventScroll: true });
});

render();
sky = await loadSky();
readiness();
