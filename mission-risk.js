// Risk, cost and insurance model for the contract board. Pure functions, no DOM.
//
// What is sourced and what is a game assumption:
//   Sourced:    vehicle cost and failure rate (mission-data/vehicles.js), insurance premium bands
//               (5% to 12% for proven vehicles, above 15% for new ones), failure causes on new rockets
//               (GCAT study: engine about 60%, guidance 20%, stage separation 12%).
//   Assumption: how much testing, recovery and orbit complexity change those rates. The direction is
//               well documented (new and rushed systems fail more). The exact multipliers are the game's.
//
// Every roll is seeded by the scenario, not by the player's choices. Changing a choice moves the
// probability a roll is compared with, never the roll itself, so replanning cannot re-roll luck.

import { vehicles } from "./mission-data/vehicles.js";
import { congestionFor } from "./congestion.js";

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export const defaultChoices = { testing: "standard", insurance: "none", recovery: "reuse" };

export const testCampaigns = {
  minimal: { label: "Minimal", costShare: 0, riskFactor: 1.5, note: "Ship on schedule. Every failure mode is 50% more likely." },
  standard: { label: "Standard", costShare: 0.03, riskFactor: 1, note: "Normal acceptance testing, 3% of launch cost." },
  extended: { label: "Extended", costShare: 0.08, riskFactor: 0.7, note: "Extra vibration, thermal and software testing, 8% of launch cost. Failures are 30% less likely." },
};

export const recoveryOptions = {
  reuse: { label: "Recover booster", riskFactor: 1, note: "The booster lands for reuse. Standard performance margin." },
  expend: { label: "Expend booster", riskFactor: 0.7, note: "Spend the booster for extra performance margin. Insertion failures are 30% less likely." },
};

export const insuranceTiers = {
  none: { label: "None", coverage: 0, note: "No cover. A failure costs the whole flight." },
  partial: { label: "Half", coverage: 0.5, note: "Pays half the contract value if the launch fails." },
  full: { label: "Full", coverage: 1, note: "Pays the full contract value if the launch fails." },
};

// Premium bands: proven vehicles run 8% to 12% of insured value, new ones above 15%.
const provenPremiumRate = 0.10;
const newVehiclePremiumRate = 0.18;

const insertionBase = 0.020;
const deploymentBase = 0.015;
const coastRisk = 0.015; // each parking-orbit minute adds 1.5% to the insertion risk
const burnRisk = 1.2;
const burnCostShare = 0.01;
const coastCostShare = 0.0004;
const incidentBase = 0.30;

export const incidentTypes = {
  guidance: {
    title: "Guidance drift",
    detail: "Navigation reports the vehicle is off its planned timeline. The gate will move.",
    weight: 0.4,
    responses: {
      accept: { label: "Re-time the coast", note: "The gate drifts by about 2 minutes. You must correct it with your parking coast, which adds risk.", costShare: 0 },
      uplink: { label: "Ground uplink", note: "A fresh navigation update removes most of the drift. 1% of launch cost.", costShare: 0.01 },
    },
  },
  propulsion: {
    title: "Upper-stage thrust deficit",
    detail: "The upper stage shows low thrust on its pre-burn check. The insertion burn is at risk.",
    weight: 0.35,
    responses: {
      accept: { label: "Fly as planned", note: "Insertion risk rises by 6 points, scaled by mission complexity.", costShare: 0, insertion: 0.06 },
      trim: { label: "Trim and retest", note: "Spend propellant to retest. 2% of launch cost, and the risk rises by only 1.2 points.", costShare: 0.02, insertion: 0.012 },
    },
  },
  payload: {
    title: "Payload health warning",
    detail: "The payload reports a fault in its separation system. Deployment is at risk.",
    weight: 0.25,
    responses: {
      accept: { label: "Deploy as planned", note: "Deployment risk rises by 5 points, scaled by mission complexity.", costShare: 0, deployment: 0.05 },
      inspect: { label: "Inspect and reset", note: "Ground teams reset the separation system. 1.5% of launch cost, and the risk rises by only 1 point.", costShare: 0.015, deployment: 0.01 },
    },
  },
};

export function roll(key) {
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
  return ((hash ^ (hash >>> 13)) >>> 0) / 2 ** 32;
}

export const vehicleOf = contract => vehicles[contract.vehicleId];

export function hasRecoveryChoice(contract) {
  return Boolean(vehicleOf(contract).reusable) && contract.kind !== "Rideshare";
}

// Complexity multiplies the vehicle's failure rate and the insertion and deployment risks.
export function complexity(contract) {
  const factors = [
    ["Orbit energy", (contract.altitudeKm - 500) / 2000],
    ["Sun-synchronous plane", contract.inclinationDegrees > 90 ? 0.1 : 0],
    ["Extra payloads", 0.15 * (contract.payloadCount - 1)],
    ["Shared manifest", contract.kind === "Rideshare" ? 0.2 : 0],
    ["Spacecraft complexity", contract.payloadComplexity ?? 0],
  ].map(([label, value]) => ({ label, value }));
  return { score: 1 + factors.reduce((sum, factor) => sum + factor.value, 0), factors };
}

const withChoices = plan => ({ ...defaultChoices, ...plan });

export function incidentFor(scenarioId, contract, plan) {
  const choices = withChoices(plan);
  const chance = clamp(incidentBase * complexity(contract).score * testCampaigns[choices.testing].riskFactor, 0, 0.85);
  if (roll(`${scenarioId}:incident`) >= chance) return null;
  let pick = roll(`${scenarioId}:incident-type`);
  for (const [type, definition] of Object.entries(incidentTypes)) {
    pick -= definition.weight;
    if (pick < 0) return { type, chance, sign: roll(`${scenarioId}:incident-sign`) < 0.5 ? -1 : 1 };
  }
  return { type: "payload", chance, sign: 1 };
}

export function incidentChance(contract, plan) {
  return clamp(incidentBase * complexity(contract).score * testCampaigns[withChoices(plan).testing].riskFactor, 0, 0.85);
}

// Seconds the gate shifts after the player answers a guidance incident.
export function incidentDrift(incident, response) {
  if (incident?.type !== "guidance" || !response) return 0;
  return incident.sign * (response === "accept" ? 120 : 30);
}

export function riskBreakdown(scenarioId, contract, plan) {
  const choices = withChoices(plan);
  const vehicle = vehicleOf(contract);
  const { score } = complexity(contract);
  const test = testCampaigns[choices.testing].riskFactor;
  const recovery = hasRecoveryChoice(contract) ? recoveryOptions[choices.recovery].riskFactor : 1;
  const incident = incidentFor(scenarioId, contract, plan);
  const response = incident && plan.response ? incidentTypes[incident.type].responses[plan.response] : null;
  const ascent = clamp(vehicle.failureRate * test * score, 0, 0.95);
  const insertion = clamp(insertionBase * score * test * recovery * (1 + coastRisk * choices.coastMinutes)
    * (choices.burn && choices.burn !== "none" ? burnRisk : 1) + (response?.insertion ?? 0) * score, 0, 0.95);
  const deployment = clamp(deploymentBase * score * test + (response?.deployment ?? 0) * score, 0, 0.95);
  const total = 1 - (1 - ascent) * (1 - insertion) * (1 - deployment);
  const remaining = 1 - (1 - insertion) * (1 - deployment);
  return { ascent, insertion, deployment, total, remaining, score };
}

export function costBreakdown(scenarioId, contract, plan) {
  const choices = withChoices(plan);
  const vehicle = vehicleOf(contract);
  const base = contract.costUsd ?? vehicle.costUsd;
  const incident = incidentFor(scenarioId, contract, plan);
  const response = incident && plan.response ? incidentTypes[incident.type].responses[plan.response] : null;
  const expend = hasRecoveryChoice(contract) && choices.recovery === "expend";
  const items = [
    ["Launch", base],
    [contract.serviceCostLabel ?? "Mission services", contract.serviceCostUsd ?? 0],
    ["Booster not recovered", expend ? vehicle.expendExtraUsd : 0],
    ["Test campaign", base * testCampaigns[choices.testing].costShare],
    ["Avoidance burn", choices.burn && choices.burn !== "none" ? base * burnCostShare : 0],
    ["Parking coast", base * coastCostShare * choices.coastMinutes],
    ["Incident response", base * (response?.costShare ?? 0)],
  ].map(([label, amount]) => ({ label, amount: Math.round(amount) }));
  const premium = insurancePremium(contract, plan);
  if (premium) items.push({ label: "Insurance premium", amount: premium });
  return { items, premium, total: items.reduce((sum, item) => sum + item.amount, 0) };
}

// Underwriters charge more to insure a flight through a crowded shell. The multiplier comes from the measured
// density of the shell the contract's orbit sits in (congestion.js).
export function premiumRate(contract) {
  const base = vehicleOf(contract).unflown ? newVehiclePremiumRate : provenPremiumRate;
  return base * (1 + 0.5 * (complexity(contract).score - 1)) * congestionFor(contract.altitudeKm).premium;
}

export function insurancePremium(contract, plan) {
  const { coverage } = insuranceTiers[withChoices(plan).insurance];
  return Math.round(contract.award.amount * coverage * premiumRate(contract));
}

export function insurancePayout(contract, plan) {
  return Math.round(contract.award.amount * insuranceTiers[withChoices(plan).insurance].coverage);
}

const ascentCauses = [["engine", 0.6, "Engine failure"], ["guidance", 0.2, "Guidance failure"], ["separation", 0.12, "Stage separation failure"]];

// Failure events a flight can suffer, in time order. Each is decided by the scenario's seeded rolls.
// ascent and insertion/deployment are separate so the caller can pick the ones inside a flight stage.
export function failureEvents(scenarioId, contract, plan, flight, ascentMs, risks = riskBreakdown(scenarioId, contract, plan)) {
  const events = [];
  if (roll(`${scenarioId}:ascent`) < risks.ascent) {
    let pick = roll(`${scenarioId}:ascent-cause`);
    const cause = ascentCauses.find(([, share]) => (pick -= share) < 0)?.[2] ?? "Anomaly during ascent";
    events.push({ kind: "launch-failure", cause,
      time: flight.launch + 90_000 + roll(`${scenarioId}:ascent-time`) * (ascentMs - 120_000) });
  }
  if (roll(`${scenarioId}:insertion`) < risks.insertion) {
    events.push({ kind: "insertion-failure", cause: "Upper stage insertion burn failed", time: flight.transfer + 60_000 });
  }
  if (roll(`${scenarioId}:deployment`) < risks.deployment) {
    events.push({ kind: "deployment-failure", cause: "Payload separation failed", time: flight.arrival });
  }
  return events.sort((a, b) => a.time - b.time);
}

const typicalPlan = { coastMinutes: 12, burn: "none", ...defaultChoices };
const cheapestPlan = { coastMinutes: 0, burn: "none", testing: "minimal", insurance: "none", recovery: "reuse" };

// What the contract board shows before the player plans a flight.
export function boardSummary(contract) {
  const typical = costBreakdown("board", contract, typicalPlan);
  const risks = riskBreakdown("board", contract, typicalPlan);
  return {
    cost: typical.total,
    minimumCost: costBreakdown("board", contract, cheapestPlan).total,
    margin: (contract.award.amount - typical.total) / contract.award.amount,
    failureChance: risks.total,
    risks,
    incidentChance: incidentChance(contract, typicalPlan),
    complexity: complexity(contract),
    premiumRate: premiumRate(contract),
  };
}
