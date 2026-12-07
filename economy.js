// The player's company: cash, reputation and flight history. Saved in this browser only.
//
// The economy is deliberately small. Costs are paid on every flight, the award is paid on delivery,
// and insurance pays out on a failure. Reputation unlocks harder contracts. Capabilities are bought with cash
// and unlock harder cleanup contracts; the company keeps a list of the objects it has removed.

import { maxLevel, nextUpgrade, startingLevels, trackNames } from "./servicer.js";

const storageKey = "orbital-atlas-company-v1";
const historyLimit = 40;

export const startingConditions = {
  career: { cash: 30_000_000, reputation: 0, label: "Career: $30M and no reputation" },
  sandbox: { cash: 250_000_000, reputation: 500, label: "Sandbox: $250M, every contract unlocked" },
};

export function newCompany(mode = "career") {
  const start = startingConditions[mode] ?? startingConditions.career;
  const known = Boolean(startingConditions[mode]);
  const levels = known && mode === "sandbox"
    ? Object.fromEntries(trackNames.map(track => [track, maxLevel])) : { ...startingLevels };
  return {
    mode: known ? mode : "career", cash: start.cash, reputation: start.reputation, completed: {}, history: [],
    capabilities: levels, removed: [], inspected: [],
  };
}

// Older saves predate capabilities. Give them the starting levels rather than discarding the company.
function normalize(company) {
  const capabilities = Object.fromEntries(trackNames.map(track => {
    const level = Number(company.capabilities?.[track]);
    return [track, Number.isInteger(level) && level >= 0 && level <= maxLevel ? level : startingLevels[track]];
  }));
  return {
    ...company, capabilities,
    removed: Array.isArray(company.removed) ? company.removed : [],
    inspected: Array.isArray(company.inspected) ? company.inspected : [],
  };
}

function valid(company) {
  return company && Object.hasOwn(startingConditions, company.mode)
    && Number.isFinite(company.cash) && Number.isFinite(company.reputation)
    && company.completed && typeof company.completed === "object" && Array.isArray(company.history);
}

export function loadCompany() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (valid(stored)) return normalize(stored);
  } catch { /* A company can run with browser storage disabled. */ }
  return newCompany();
}

export function saveCompany(company) {
  try { localStorage.setItem(storageKey, JSON.stringify(company)); }
  catch { /* Continue the current session. */ }
}

// Settle one flight. Returns the same company if this flight was already recorded, so a reload cannot pay twice.
export function settleFlight(company, entry) {
  if (company.history.some(record => record.scenarioId === entry.scenarioId)) return company;
  const delivered = entry.outcome === "delivered";
  const removed = (entry.removed ?? []).filter(item => !company.removed?.some(known => known.id === item.id));
  return {
    ...company,
    cash: company.cash + entry.net,
    reputation: Math.max(0, company.reputation + entry.reputation),
    completed: { ...company.completed, [entry.contractId]: (company.completed[entry.contractId] ?? 0) + (delivered ? 1 : 0) },
    history: [entry, ...company.history].slice(0, historyLimit),
    removed: [...(company.removed ?? []), ...removed],
    inspected: [...new Set([...(company.inspected ?? []), ...(entry.inspected ?? [])])],
  };
}

// Buy the next level of one capability. Returns the company unchanged, with the reason, if it can't be bought.
export function buyUpgrade(company, track) {
  const next = nextUpgrade(company.capabilities, track);
  if (!next) return { company, error: "This capability is at its top level." };
  if (company.reputation < next.reputation) return { company, error: `Needs ${next.reputation} reputation.` };
  if (company.cash < next.researchUsd) return { company, error: "Not enough cash." };
  return {
    company: { ...company, cash: company.cash - next.researchUsd, capabilities: { ...company.capabilities, [track]: next.level } },
    bought: next,
  };
}

export function hasSettled(company, scenarioId) {
  return company.history.some(record => record.scenarioId === scenarioId);
}

// Why a contract can or can't be flown right now.
export function availability(contract, company, minimumCost) {
  if (!contract.repeatable && (company.completed[contract.id] ?? 0) > 0) return { state: "done", reasons: ["Delivered"] };
  const reasons = [];
  if (company.reputation < contract.reputation.required) reasons.push({ kind: "reputation", need: contract.reputation.required });
  if (company.cash < minimumCost) reasons.push({ kind: "cash", need: minimumCost - company.cash });
  return { state: reasons.length ? "locked" : "open", reasons };
}

// Why a cleanup contract can or can't be flown right now. `needs` are the capability levels it demands.
export function cleanupAvailability(contract, company, needs, minimumCost) {
  const targetsGone = contract.mission === "remove" && contract.targetIds.every(id => company.removed?.some(item => item.id === id));
  if ((company.completed[contract.id] ?? 0) > 0 || targetsGone) return { state: "done", reasons: ["Completed"] };
  const reasons = [];
  if (company.reputation < contract.reputation.required) reasons.push({ kind: "reputation", need: contract.reputation.required });
  for (const track of trackNames) {
    const have = company.capabilities?.[track] ?? 0;
    if (have < needs[track]) reasons.push({ kind: "capability", track, need: needs[track], have });
  }
  if (company.cash < minimumCost) reasons.push({ kind: "cash", need: minimumCost - company.cash });
  return { state: reasons.length ? "locked" : "open", reasons };
}
