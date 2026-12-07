// The player's company: cash, reputation and flight history. Saved in this browser only.
//
// The economy is deliberately small. Costs are paid on every flight, the award is paid on delivery,
// and insurance pays out on a launch failure. Reputation unlocks harder contracts.

const storageKey = "orbital-atlas-company-v1";
const historyLimit = 40;

export const startingConditions = {
  career: { cash: 30_000_000, reputation: 0, label: "Career: $30M and no reputation" },
  sandbox: { cash: 250_000_000, reputation: 500, label: "Sandbox: $250M, every contract unlocked" },
};

export function newCompany(mode = "career") {
  const start = startingConditions[mode] ?? startingConditions.career;
  return { mode: startingConditions[mode] ? mode : "career", cash: start.cash, reputation: start.reputation, completed: {}, history: [] };
}

function valid(company) {
  return company && Object.hasOwn(startingConditions, company.mode)
    && Number.isFinite(company.cash) && Number.isFinite(company.reputation)
    && company.completed && typeof company.completed === "object" && Array.isArray(company.history);
}

export function loadCompany() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (valid(stored)) return stored;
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
  return {
    ...company,
    cash: company.cash + entry.net,
    reputation: Math.max(0, company.reputation + entry.reputation),
    completed: { ...company.completed, [entry.contractId]: (company.completed[entry.contractId] ?? 0) + (delivered ? 1 : 0) },
    history: [entry, ...company.history].slice(0, historyLimit),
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
