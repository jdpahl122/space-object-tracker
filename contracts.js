import { contractList, notPriced } from "./mission-data/market-contracts.js";
import { launchSites } from "./mission-data/sites.js";
import { vehicles } from "./mission-data/vehicles.js";
import { boardSummary } from "./mission-risk.js";
import { availability, loadCompany, newCompany, saveCompany, startingConditions } from "./economy.js";
import { pct, signedUsd, usd } from "./format.js";

const byId = id => document.getElementById(id);
let company = loadCompany();

const outcomeLabels = {
  delivered: "Delivered", missed: "Missed the gate", collision: "Collision", "launch-failure": "Launch failure",
  "insertion-failure": "Insertion failure", "deployment-failure": "Separation failure",
};

// Progression order: no requirement first, then by reputation needed, then by award.
const ordered = [...contractList].sort((a, b) =>
  a.reputation.required - b.reputation.required || a.award.amount - b.award.amount);
const summaries = new Map(ordered.map(contract => [contract.id, boardSummary(contract)]));

function stat(label, value, note = "", tone = "") {
  return `<div class="${tone}"><dt>${label}</dt><dd>${value}${note ? `<small>${note}</small>` : ""}</dd></div>`;
}

function lockText(reasons) {
  return reasons.map(reason => reason.kind === "reputation"
    ? `Needs ${reason.need} reputation.` : `Needs ${usd(reason.need)} more cash.`).join(" ");
}

function card(contract) {
  const vehicle = vehicles[contract.vehicleId];
  const summary = summaries.get(contract.id);
  const status = availability(contract, company, summary.minimumCost);
  const estimate = contract.award.basis === "estimate";
  const failure = summary.failureChance;
  const element = document.createElement("article");
  element.className = `contract-card ${status.state}`;
  element.setAttribute("aria-labelledby", `${contract.id}-title`);
  const action = status.state === "open"
    ? `<a class="primary" href="mission.html?contract=${contract.id}"><span>Plan this flight</span><span aria-hidden="true">→</span></a>`
    : status.state === "done"
      ? `<p class="contract-lock">Delivered. This contract is complete.</p>`
      : `<a class="primary" aria-disabled="true" tabindex="-1" role="link"><span>Locked</span></a><p class="contract-lock">${lockText(status.reasons)}</p>`;
  element.innerHTML = `
    <div class="contract-top">
      <div><h2 id="${contract.id}-title"></h2><p class="contract-parties"></p></div>
      <span class="kind-badge"></span>
    </div>
    <p class="contract-summary"></p>
    <div class="award-line"><span class="award-amount">${usd(contract.award.amount)}</span>
      <span class="basis-badge${estimate ? " estimate" : ""}">${estimate ? "Press estimate" : "Published"}</span></div>
    <dl class="contract-stats">
      ${stat("Orbit", `${contract.altitudeKm} km`, `${contract.inclinationDegrees}° from ${contract.siteIds.map(id => launchSites[id].name).join(" or ")}`)}
      ${stat("Vehicle", vehicle.name, vehicle.unflown ? "Has never flown" : vehicle.shortRecord)}
      ${stat("Failure chance", pct(failure), "Standard testing, before any anomaly", failure > .2 ? "danger" : failure > .06 ? "warning" : "good")}
      ${stat("Typical cost", usd(summary.cost), `Estimate · ${Math.round(summary.margin * 100)}% margin`)}
      ${stat("Complexity", `×${summary.complexity.score.toFixed(2)}`, `${Math.round(summary.incidentChance * 100)}% chance of an in-flight anomaly`)}
      ${stat("Reputation", contract.reputation.required ? `${contract.reputation.required} needed` : "Open", `+${contract.reputation.onTime} on time, ${contract.reputation.failed} on failure`)}
    </dl>
    ${action}
    <details class="contract-sources"><summary>Sources and how the numbers are set</summary><ul></ul></details>`;
  element.querySelector("h2").textContent = contract.name;
  element.querySelector(".contract-parties").textContent = `${contract.client} · ${contract.provider}`;
  element.querySelector(".kind-badge").textContent = contract.kind;
  element.querySelector(".contract-summary").textContent = contract.summary;
  const list = element.querySelector(".contract-sources ul");
  for (const text of [contract.award.label, contract.awardNote, contract.orbitNote, vehicle.costBasis, contract.costBasis,
    contract.serviceCostBasis, vehicle.recordNote, contract.complexityNote].filter(Boolean)) {
    const item = document.createElement("li");
    item.textContent = text;
    list.append(item);
  }
  for (const { label, url } of [...contract.sources, ...vehicle.sources]) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = `${label} ↗`;
    item.append(link);
    list.append(item);
  }
  return element;
}

function renderHistory() {
  const body = byId("history-body");
  body.replaceChildren();
  byId("history").hidden = !company.history.length;
  byId("history-empty").hidden = company.history.length > 0;
  for (const record of company.history.slice(0, 12)) {
    const row = document.createElement("tr");
    const cells = [record.name, outcomeLabels[record.outcome] ?? record.outcome, signedUsd(record.net),
      `${record.reputation > 0 ? "+" : ""}${record.reputation}`].map(text => {
      const cell = document.createElement("td");
      cell.textContent = text;
      return cell;
    });
    cells[2].className = `num ${record.net >= 0 ? "gain" : "loss"}`;
    cells[3].className = "num";
    row.append(...cells);
    body.append(row);
  }
}

function render() {
  byId("wallet").textContent = usd(company.cash);
  byId("rank").textContent = new Intl.NumberFormat("en-US").format(company.reputation);
  byId("board").replaceChildren(...ordered.map(card));
  const cheapest = Math.min(...[...summaries.values()].map(summary => summary.minimumCost));
  byId("broke").hidden = company.cash >= cheapest;
  renderHistory();
}

function restart(mode) {
  const start = startingConditions[mode];
  if (company.history.length && !confirm(`Start a new company? Your cash, reputation and flight history reset to: ${start.label}.`)) return;
  company = newCompany(mode);
  saveCompany(company);
  render();
}

byId("new-career").addEventListener("click", () => restart("career"));
byId("new-sandbox").addEventListener("click", () => restart("sandbox"));

const list = byId("not-priced");
for (const item of notPriced) {
  const entry = document.createElement("li");
  const name = document.createElement("strong");
  name.textContent = item.name;
  entry.append(name, item.reason);
  list.append(entry);
}
render();
