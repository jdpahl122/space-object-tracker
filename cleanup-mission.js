// Planning, risk, cost and flight resolution for cleanup and inspection missions. Pure functions, no DOM.
//
// A mission is a chain of stages: launch, commissioning, then for each target a far approach, a close approach,
// and either a survey or a capture, with a debris-conjunction check on the target's shell. Removal missions end
// with the deorbit burn. Every stage has a failure probability, and each is decided by a roll seeded by the
// scenario, never by the player's choices. Changing a choice moves the probability a roll is compared with,
// not the roll itself, so replanning can't re-roll luck.
//
// What is sourced and what is assumed:
//   Sourced:    launch costs and failure rates (vehicles.js, SpaceX's rideshare price), orbital delta-v, award sizes,
//               and the fact that capturing an unprepared object has never been done (so it carries the most risk).
//   Assumption: every base risk, the effect of margins, tumble and approach style, the daily operations cost, and
//               the conjunction rate. The direction is realistic, the numbers are the game's.
//   Congestion: the conjunction rate and the insurance premium scale with the target shell's measured density
//               (congestion.js). A denser shell makes a longer stay riskier and costlier to insure.

import { vehicles } from "./mission-data/vehicles.js";
import { congestionFor } from "./congestion.js";
import { insuranceTiers, roll, testCampaigns } from "./mission-risk.js";
import {
  approachProfiles, captureLevelNeeded, deltaVNeeded, launchOptions, outfits, requirements, servicerSpec,
} from "./servicer.js";

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const margin = (have, need) => 0.8 ** Math.max(0, have - need);

export const defaultChoices = {
  launch: "rideshare", approach: "standard", outfit: { tank: false, grapple: false, sensors: false },
  testing: "standard", insurance: "none",
};
const withDefaults = choices => ({ ...defaultChoices, ...choices, outfit: { ...defaultChoices.outfit, ...choices?.outfit } });

const baseRisk = { commission: 0.025, far: 0.03, close: 0.06, survey: 0.02, capturePrepared: 0.08, captureUnprepared: 0.20, deorbit: 0.03 };
const incidentBase = 0.30;
const conjunctionPerDay = 0.0004; // chance per day at the reference density, before the shell's multiplier
const baseInsuranceRate = 0.12; // on-orbit servicing has little heritage, so it sits above a proven launch's 10%
// A flying servicer needs a ground team in proportion to how capable it is: $20k a day plus $8k for each level owned.
export const operationsUsdPerDay = spec => 20_000 + 8_000 * Object.values(spec.levels).reduce((sum, level) => sum + level, 0);

export const incidentTypes = {
  thruster: {
    title: "Thruster leak", stage: "commission",
    detail: "A thruster valve is leaking after commissioning. Maneuvering is at risk.",
    responses: {
      accept: { label: "Fly on", note: "Commissioning risk rises by 5 points, scaled by mission complexity.", costUsd: 0, add: 0.05 },
      fix: { label: "Isolate the thruster", note: "Spend propellant and ground time. $0.5M, and the risk rises by only 1 point.", costUsd: 500_000, add: 0.01 },
    },
  },
  sensor: {
    title: "Rendezvous sensor degradation", stage: "close:0",
    detail: "The relative-navigation camera is returning noisy images. The close approach is at risk.",
    responses: {
      accept: { label: "Approach anyway", note: "Close-approach risk rises by 6 points, scaled by mission complexity.", costUsd: 0, add: 0.06 },
      fix: { label: "Recalibrate from the ground", note: "A day of tests and a software patch. $0.4M, and the risk rises by only 1.5 points.", costUsd: 400_000, add: 0.015 },
    },
  },
  arm: {
    title: "Capture-arm joint fault", stage: "capture:0",
    detail: "A joint in the capture mechanism is drawing too much current. The capture is at risk.",
    responses: {
      accept: { label: "Capture as planned", note: "Capture risk rises by 8 points, scaled by mission complexity.", costUsd: 0, add: 0.08 },
      fix: { label: "Re-teach the arm", note: "Rework the joint's motion limits. $0.8M, and the risk rises by only 2 points.", costUsd: 800_000, add: 0.02 },
    },
  },
};

// How hard the mission is overall. Feeds the anomaly chance and the insurance premium.
export function complexity(contract, resolved) {
  const factors = [
    ["Rendezvous demand", 0.08 * (contract.rendezvous - 1)],
    ["Extra targets", 0.15 * (resolved.length - 1)],
    ["Tumbling targets", 0.3 * resolved.reduce((sum, target) => sum + target.tumble, 0) / resolved.length],
    ["Capture and removal", contract.mission === "remove" ? 0.15 : 0],
    ["Target mass", resolved.reduce((sum, target) => sum + (target.massKg ?? 0), 0) / 20_000],
  ].map(([label, value]) => ({ label, value }));
  return { score: 1 + factors.reduce((sum, factor) => sum + factor.value, 0), factors };
}

export function incidentChance(contract, resolved, choices) {
  return clamp(incidentBase * complexity(contract, resolved).score * testCampaigns[withDefaults(choices).testing].riskFactor, 0, 0.85);
}

export function incidentFor(scenarioId, contract, resolved, choices) {
  if (roll(`${scenarioId}:incident`) >= incidentChance(contract, resolved, choices)) return null;
  const pool = contract.mission === "remove"
    ? [["sensor", 0.4], ["thruster", 0.3], ["arm", 0.3]] : [["sensor", 0.55], ["thruster", 0.45]];
  let pick = roll(`${scenarioId}:incident-type`);
  for (const [type, weight] of pool) {
    pick -= weight;
    if (pick < 0) return { type, stage: incidentTypes[type].stage };
  }
  return { type: pool[0][0], stage: incidentTypes[pool[0][0]].stage };
}

// Where each target's shell sits in the congestion profile.
export const shellsFor = resolved => resolved.map(target => ({ target, ...congestionFor(target.orbit.meanKm) }));

export function premiumRate(contract, resolved) {
  const score = complexity(contract, resolved).score;
  const premium = Math.max(...shellsFor(resolved).map(shell => shell.premium));
  return baseInsuranceRate * (1 + 0.5 * (score - 1)) * premium;
}

const daysFor = (contract, choices) => {
  const factor = approachProfiles[choices.approach].dayFactor;
  const days = contract.opsDays;
  return {
    approach: Math.round(days.approach * factor), survey: Math.round((days.survey ?? 0) * factor),
    capture: Math.round((days.capture ?? 0) * factor), deorbit: Math.round((days.deorbit ?? 0) * factor),
  };
};

// Everything the planner shows, from the levels the company owns and the choices it has made.
export function planCleanup(contract, resolved, levels, rawChoices = {}) {
  const choices = withDefaults(rawChoices);
  const spec = servicerSpec(levels, choices.outfit);
  const option = launchOptions[choices.launch];
  const needs = requirements(contract, resolved);
  const remove = contract.mission === "remove";
  const dv = deltaVNeeded(contract, resolved, choices.launch);
  const captured = resolved.reduce((sum, target) => sum + (target.massKg ?? 0), 0);
  const stack = spec.massKg + captured;
  const altitude = Math.max(...resolved.map(target => target.orbit.meanKm));
  const capacity = option.capacityKg(resolved[0].orbit.meanKm);

  const checks = [
    { id: "rendezvous", label: "Rendezvous", ok: spec.levels.rendezvous >= contract.rendezvous,
      need: `Level ${contract.rendezvous}`, have: `Level ${spec.levels.rendezvous}`, track: "rendezvous", level: contract.rendezvous },
    { id: "deltaV", label: "Delta-v", ok: spec.deltaV >= dv.withMargin,
      need: `${Math.round(dv.withMargin)} m/s`, have: `${Math.round(spec.deltaV)} m/s`, track: "maneuvering",
      fix: option.dedicated ? null : "A dedicated launch needs far less delta-v than a rideshare." },
    { id: "launch", label: "Launch mass", ok: spec.massKg <= capacity,
      need: `${Math.round(spec.massKg)} kg servicer`, have: `${Math.round(capacity)} kg on ${option.short}`, fix: "Choose a bigger launch or a lighter servicer." },
  ];
  if (remove) {
    const captureNeed = Math.max(...resolved.map(captureLevelNeeded));
    checks.splice(1, 0, {
      id: "capture", label: "Capture", ok: spec.levels.capture >= captureNeed,
      need: `Level ${captureNeed}`, have: `Level ${spec.levels.capture}`, track: "capture", level: captureNeed,
    });
    checks.splice(3, 0, {
      id: "reentry", label: "Reentry", ok: spec.reentryCapacityKg >= stack && altitude <= spec.reentryMaxAltitudeKm,
      need: `${Math.round(stack)} kg stack${altitude > 700 ? " from " + Math.round(altitude) + " km" : ""}`,
      have: `${spec.reentryCapacityKg} kg capacity`, track: "reentry", level: needs.reentry,
    });
  }

  const days = daysFor(contract, choices);
  const count = resolved.length;
  const test = testCampaigns[choices.testing].riskFactor;
  const approach = approachProfiles[choices.approach].riskFactor;
  const sensors = spec.sensors ? 0.75 : 1;
  const rendezvousMargin = margin(spec.levels.rendezvous, contract.rendezvous);
  const dvUse = clamp(dv.withMargin / Math.max(spec.deltaV, 1), 0, 2);
  const shells = shellsFor(resolved);
  const stages = [];
  const push = (id, title, risk, extra = {}) => stages.push({ id, title, risk: clamp(risk, 0, 0.95), ...extra });

  push("launch", `Launch on ${option.short}`, vehicles[option.vehicleId].failureRate * test, { vehicle: vehicles[option.vehicleId].name });
  push("commission", "Commissioning and transfer",
    baseRisk.commission * test * (1 + 1.5 * Math.max(0, dvUse - 0.6)));
  resolved.forEach((target, index) => {
    const part = days[remove ? "capture" : "survey"] / count;
    const approachDays = days.approach / count;
    const tumbleStress = 1 + 1.2 * target.tumble;
    push(`far:${index}`, `Far approach to ${target.name}`, baseRisk.far * test * approach * sensors * rendezvousMargin, { targetIndex: index });
    push(`close:${index}`, `Close approach to ${target.name}`,
      baseRisk.close * tumbleStress * test * approach * sensors * rendezvousMargin, { targetIndex: index, milestone: "arrive" });
    if (!remove) {
      push(`survey:${index}`, `Survey ${target.name}`, baseRisk.survey * (1 + target.tumble) * test * approach, { targetIndex: index, milestone: "survey" });
    } else {
      const single = (target.prepared ? baseRisk.capturePrepared : baseRisk.captureUnprepared)
        * (1 + 0.8 * target.tumble) * (1 + (target.massKg ?? 0) / 12_000) * test * approach
        * margin(spec.levels.capture, captureLevelNeeded(target));
      push(`capture:${index}`, `Capture ${target.name}`, spec.spareGrapple ? single * single : single,
        { targetIndex: index, milestone: "capture", singleAttempt: single });
    }
    const exposed = approachDays + part + (index === count - 1 && remove ? days.deorbit : 0);
    const shell = shells[index];
    push(`conjunction:${index}`, `Conjunctions in the ${shell.label} shell`,
      1 - Math.exp(-conjunctionPerDay * exposed * shell.collision),
      { targetIndex: index, days: exposed, shell });
  });
  if (remove) {
    push("deorbit", "Deorbit burn",
      baseRisk.deorbit * (1 + stack / 20_000) * test * margin(spec.levels.reentry, needs.reentry), { milestone: "deorbit" });
  }

  const operationsDays = days.approach + days.survey + days.capture + days.deorbit;
  return {
    choices, spec, option, needs, dv, stack, capacity, checks, stages, days, operationsDays, shells,
    operationsUsd: operationsDays * operationsUsdPerDay(spec),
    feasible: checks.every(check => check.ok), complexity: complexity(contract, resolved),
    successChance: stages.reduce((chance, stage) => chance * (1 - stage.risk), 1),
  };
}

function stagesWithIncident(plan, incident, response) {
  if (!incident) return plan.stages;
  const effect = response ? incidentTypes[incident.type].responses[response] : null;
  return plan.stages.map(stage => stage.id === incident.stage
    ? { ...stage, risk: clamp(stage.risk + (effect?.add ?? 0) * plan.complexity.score, 0, 0.95), incident: incident.type }
    : stage);
}

export function costBreakdown(contract, resolved, plan, incident, response) {
  const choices = plan.choices;
  const launch = plan.option.costUsd(plan.spec.massKg);
  const effect = incident && response ? incidentTypes[incident.type].responses[response] : null;
  const items = [
    ["Servicer build", plan.spec.buildUsd],
    ["Launch", launch],
    ["Test campaign", (plan.spec.buildUsd + launch) * testCampaigns[choices.testing].costShare],
    [`Operations, ${plan.operationsDays} days`, plan.operationsUsd],
    ["Incident response", effect?.costUsd ?? 0],
  ].map(([label, amount]) => ({ label, amount: Math.round(amount) }));
  const premium = Math.round(contract.award.amount * insuranceTiers[choices.insurance].coverage * premiumRate(contract, resolved));
  if (premium) items.push({ label: "Insurance premium", amount: premium });
  return { items, premium, total: items.reduce((sum, item) => sum + item.amount, 0) };
}

// The plan with the scenario's anomaly and the money for it. This is what the planner shows.
export function flightPlan(scenarioId, contract, resolved, levels, choices, response) {
  const plan = planCleanup(contract, resolved, levels, choices);
  const incident = incidentFor(scenarioId, contract, resolved, plan.choices);
  const valid = !incident || !response || response in incidentTypes[incident.type].responses;
  const stages = stagesWithIncident(plan, incident, valid ? response : undefined);
  const costs = costBreakdown(contract, resolved, plan, incident, valid ? response : undefined);
  return {
    ...plan, incident, stages, costs, valid,
    successChance: stages.reduce((chance, stage) => chance * (1 - stage.risk), 1),
    profit: contract.award.amount - costs.total,
  };
}

const failureCauses = {
  launch: "The launch vehicle failed",
  commission: "The servicer lost control during commissioning",
  far: "The servicer lost the target during the far approach",
  close: "The servicer aborted the close approach and couldn't recover",
  survey: "The survey instruments failed before the target was characterised",
  capture: "The capture failed and the target tumbled free",
  conjunction: "The servicer struck another object and broke up, adding debris",
  deorbit: "The deorbit burn failed and the stack stayed in orbit",
};

function milestoneShares(contract, resolved) {
  const count = resolved.length;
  const shares = {};
  for (const milestone of contract.milestones) {
    if (milestone.id === "deorbit") shares.deorbit = milestone.share;
    else resolved.forEach((_, index) => { shares[`${milestone.id}:${index}`] = milestone.share / count; });
  }
  return shares;
}

// Fly the mission start to finish. `response` answers the anomaly, if there is one.
export function flyCleanup(scenarioId, contract, resolved, levels, choices, response) {
  const plan = flightPlan(scenarioId, contract, resolved, levels, choices, response);
  const shares = milestoneShares(contract, resolved);
  const log = [];
  let failedAt = null;
  const reached = [];
  for (const stage of plan.stages) {
    const draw = roll(`${scenarioId}:${stage.id}`);
    // A spare grapple gives a second, independent attempt at the same odds.
    const retry = stage.singleAttempt !== undefined && plan.spec.spareGrapple && draw < stage.singleAttempt
      ? roll(`${scenarioId}:${stage.id}:retry`) : null;
    const failed = stage.singleAttempt !== undefined && plan.spec.spareGrapple
      ? draw < stage.singleAttempt && retry < stage.singleAttempt : draw < stage.risk;
    log.push({ id: stage.id, title: stage.title, risk: stage.risk, ok: !failed, retried: retry !== null, incident: stage.incident ?? null,
      cause: failed ? failureCauses[stage.id.split(":")[0]] : null });
    if (failed) { failedAt = stage; break; }
    if (stage.milestone) {
      const key = stage.milestone === "deorbit" ? "deorbit" : `${stage.milestone}:${stage.targetIndex}`;
      if (shares[key] !== undefined) reached.push(key);
    }
  }
  const paidShare = reached.reduce((sum, key) => sum + shares[key], 0);
  const payment = Math.round(contract.award.amount * paidShare);
  const coverage = insuranceTiers[plan.choices.insurance].coverage;
  const payout = failedAt ? Math.round(contract.award.amount * coverage * (1 - paidShare)) : 0;
  const collision = failedAt?.id.startsWith("conjunction") ?? false;
  const outcome = !failedAt ? "delivered" : failedAt.id === "launch" ? "launch-failure" : collision ? "collision" : "mission-failure";
  const reputation = failedAt
    ? Math.round(contract.reputation.failed * (1 - paidShare)) - (collision ? 30 : 0)
    : contract.reputation.onTime;
  const removed = !failedAt && contract.mission === "remove"
    ? resolved.map(target => ({ id: target.id, name: target.name, massKg: target.massKg ?? 0 })) : [];
  return {
    plan, log, failedAt, outcome, reached, paidShare, payment, payout, reputation, removed, collision,
    cost: plan.costs.total, net: payment + payout - plan.costs.total,
    inspected: contract.mission === "inspect" && reached.some(key => key.startsWith("survey")) ? resolved.map(target => target.id) : [],
  };
}

// The cheapest launch that carries a servicer built to the contract's needs. Null if none can.
export function cheapestFeasible(contract, resolved, levels, choices = {}) {
  let best = null;
  for (const launch of Object.keys(launchOptions)) {
    const plan = planCleanup(contract, resolved, levels, { ...choices, launch });
    if (!plan.feasible) continue;
    const cost = plan.spec.buildUsd + plan.option.costUsd(plan.spec.massKg);
    if (!best || cost < best.cost) best = { launch, cost, plan };
  }
  return best;
}

const cheapestChoices = { testing: "minimal", insurance: "none", approach: "direct" };

// A better propulsion level can turn a dedicated launch into a rideshare. Returns the first level that saves at least
// a fifth of the build and launch cost, or null.
function cheaperWithPropulsion(contract, resolved, needs, baseline) {
  for (let level = needs.maneuvering + 1; level <= 4; level++) {
    for (const launch of Object.keys(launchOptions)) {
      const plan = planCleanup(contract, resolved, { ...needs, maneuvering: level }, { launch });
      if (!plan.feasible) continue;
      const cost = plan.spec.buildUsd + plan.option.costUsd(plan.spec.massKg);
      if (cost <= baseline * 0.8) return { track: "maneuvering", level, launch, cost, saves: baseline - cost };
    }
  }
  return null;
}

// What the board shows before the player plans anything: cost and odds for a servicer built to the contract's needs.
export function boardSummary(contract, resolved) {
  const needs = requirements(contract, resolved);
  const standard = { launch: "falcon9" };
  const found = cheapestFeasible(contract, resolved, needs, standard) ?? { launch: "falcon9" };
  const typical = flightPlan("board", contract, resolved, needs, { launch: found.launch });
  const cheapest = flightPlan("board", contract, resolved, needs, { ...cheapestChoices, launch: found.launch });
  return {
    needs, launch: found.launch, cost: typical.costs.total, minimumCost: cheapest.costs.total,
    margin: (contract.award.amount - typical.costs.total) / contract.award.amount,
    successChance: typical.successChance, complexity: typical.complexity,
    shells: typical.shells, incidentChance: incidentChance(contract, resolved, typical.choices),
    stack: typical.stack, spec: typical.spec,
    hint: found.cost ? cheaperWithPropulsion(contract, resolved, needs, found.cost) : null,
  };
}

export { outfits };
