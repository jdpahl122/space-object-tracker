// The servicer: the spacecraft that inspects, captures and brings down debris. Pure functions, no DOM.
//
// The company owns four capabilities, each bought in levels: maneuvering (how far the servicer can go), rendezvous
// (how close it can safely fly to something that doesn't cooperate), capture (what it can grab) and reentry (what it
// can bring down). A servicer is built from the levels the company owns, so a company that buys more builds a bigger,
// costlier craft that can do more.
//
// What is sourced and what is assumed:
//   Sourced:    the pecking order of difficulty. Inspection came first (ADRAS-J, SSPICY), docking with a prepared
//               satellite is next (ELSA-M), capture of an unprepared object comes last and has never flown
//               (ClearSpace-1, ADRAS-J2). The orbital mechanics below are textbook formulas.
//   Assumption: the masses, delta-v budgets, build costs and research prices. They are the game's estimates, sized
//               so ADRAS-J (150 kg) and ADRAS-J2 (a robotic-arm servicer) land in the right classes.

export const trackNames = ["maneuvering", "rendezvous", "capture", "reentry"];
export const maxLevel = 4;
export const startingLevels = { maneuvering: 1, rendezvous: 1, capture: 0, reentry: 0 };

// level 0 means "not owned" and exists only for capture and reentry.
export const tracks = {
  maneuvering: {
    label: "Maneuvering",
    question: "How far can it go?",
    levels: [
      null,
      { name: "Monopropellant bus", detail: "Small thrusters for a few hundred meters per second of maneuvering.", deltaV: 600, massKg: 40, buildUsd: 500_000, researchUsd: 0, reputation: 0 },
      { name: "Bipropellant bus", detail: "A bigger engine that can change altitude and reach a high orbit.", deltaV: 1_000, massKg: 80, buildUsd: 1_000_000, researchUsd: 6_000_000, reputation: 50 },
      { name: "Hybrid electric-chemical tug", detail: "Electric thrusters stretch the propellant across several orbit changes.", deltaV: 2_200, massKg: 120, buildUsd: 2_000_000, researchUsd: 16_000_000, reputation: 150 },
      { name: "High-power electric tug", detail: "Enough delta-v to change orbital planes between targets.", deltaV: 3_600, massKg: 160, buildUsd: 3_500_000, researchUsd: 34_000_000, reputation: 300 },
    ],
  },
  rendezvous: {
    label: "Rendezvous",
    question: "How close can it fly?",
    levels: [
      null,
      { name: "Far-range approach", detail: "Angles-only tracking to a few hundred meters. SSPICY flies this far.", massKg: 30, buildUsd: 500_000, researchUsd: 0, reputation: 0 },
      { name: "Proximity operations", detail: "Fly around an uncooperative object at 50 m, as ADRAS-J did in 2024.", massKg: 50, buildUsd: 1_000_000, researchUsd: 8_000_000, reputation: 50 },
      { name: "Capture-range operations", detail: "Hold within 15 m of a target and match its tumble.", massKg: 70, buildUsd: 2_000_000, researchUsd: 20_000_000, reputation: 150 },
      { name: "Autonomous work on fast tumblers", detail: "Catch objects that spin fast, such as Envisat.", massKg: 90, buildUsd: 3_500_000, researchUsd: 40_000_000, reputation: 300 },
    ],
  },
  capture: {
    label: "Capture",
    question: "What can it grab?",
    levels: [
      { name: "None", detail: "The servicer can look but not touch.", massKg: 0, buildUsd: 0, maxMassKg: 0 },
      { name: "Docking interface", detail: "Latches onto a satellite built with a docking plate. ELSA-d did this in 2021.", massKg: 30, buildUsd: 1_000_000, researchUsd: 4_000_000, reputation: 25, maxMassKg: 500, preparedOnly: true },
      { name: "Robotic arms and net", detail: "Grabs small unprepared objects up to 500 kg, like ClearSpace-1's PROBA-1.", massKg: 90, buildUsd: 2_500_000, researchUsd: 15_000_000, reputation: 100, maxMassKg: 500 },
      { name: "Heavy-capture arm", detail: "Grabs an unprepared stage up to 4.5 tonnes, like ADRAS-J2's H-IIA.", massKg: 220, buildUsd: 5_500_000, researchUsd: 35_000_000, reputation: 200, maxMassKg: 4_500 },
      { name: "Ten-tonne capture", detail: "Takes hold of the heaviest derelicts, up to 10 tonnes.", massKg: 400, buildUsd: 9_000_000, researchUsd: 70_000_000, reputation: 350, maxMassKg: 10_000 },
    ],
  },
  reentry: {
    label: "Reentry",
    question: "What can it bring down?",
    levels: [
      { name: "None", detail: "The target stays where it is.", massKg: 0, buildUsd: 0, capacityKg: 0 },
      { name: "Drag sail", detail: "A passive sail brings a light stack down. Works only below 700 km.", massKg: 15, buildUsd: 300_000, researchUsd: 2_000_000, reputation: 0, capacityKg: 300, maxAltitudeKm: 700 },
      { name: "Propulsive deorbit", detail: "A burn lowers the stack's perigee. Stacks up to 1 tonne, from any altitude.", massKg: 70, buildUsd: 1_200_000, researchUsd: 8_000_000, reputation: 75, capacityKg: 1_000 },
      { name: "Heavy deorbit", detail: "Brings down stacks up to 5 tonnes.", massKg: 200, buildUsd: 3_500_000, researchUsd: 25_000_000, reputation: 200, capacityKg: 5_000 },
      { name: "Tug-class deorbit", detail: "Brings down stacks up to 15 tonnes.", massKg: 420, buildUsd: 7_000_000, researchUsd: 55_000_000, reputation: 350, capacityKg: 15_000 },
    ],
  },
};

export const busMassKg = 60;
export const busBuildUsd = 800_000;

// Extra gear fitted for one flight.
export const outfits = {
  tank: { label: "Extra propellant tank", detail: "+40% delta-v.", massKg: 35, buildUsd: 300_000 },
  grapple: { label: "Spare capture gear", detail: "A second capture attempt if the first fails.", massKg: 30, buildUsd: 1_200_000, needs: "capture" },
  sensors: { label: "Long-range cameras", detail: "Rendezvous risk is 25% lower.", massKg: 15, buildUsd: 500_000 },
};

export const launchOptions = {
  rideshare: {
    label: "Falcon 9 rideshare", short: "Rideshare",
    vehicleId: "falcon9", dedicated: false,
    drop: { altitudeKm: 550, inclinationDegrees: 97.6 },
    capacityKg: () => 831,
    costUsd: massKg => 350_000 + 7_000 * Math.max(0, massKg - 50),
    note: "SpaceX's published price: $350k for 50 kg to sun-synchronous orbit and $7,000 for each extra kilogram. It drops you near 550 km at 97.6°, and you spend your own propellant on the rest.",
    sources: [{ label: "SpaceX rideshare: $350k for 50 kg, $7k/kg beyond", url: "https://new.spacex.com/rideshare" }],
  },
  electron: {
    label: "Electron dedicated", short: "Electron",
    vehicleId: "electron", dedicated: true,
    capacityKg: altitudeKm => Math.max(0, 300 - 0.3 * Math.max(0, altitudeKm - 600)),
    costUsd: () => 4_900_000,
    note: "Rocket Lab's cost per Electron launch is $4.9M. It flies to the target's orbit, but carries about 300 kg at 600 km and less higher up (the game's estimate).",
    sources: [],
  },
  falcon9: {
    label: "Falcon 9 dedicated", short: "Falcon 9",
    vehicleId: "falcon9", dedicated: true,
    capacityKg: () => 5_000,
    costUsd: () => 21_500_000,
    note: "A dedicated Falcon 9 costs about $21.5M and flies to the target's orbit. The game caps the servicer at 5 tonnes.",
    sources: [],
  },
};

export const approachProfiles = {
  direct: { label: "Direct", riskFactor: 1.5, dayFactor: 0.55, note: "Skip the long holds. Risk is 50% higher and the mission takes about half the days." },
  standard: { label: "Standard", riskFactor: 1, dayFactor: 1, note: "Hold at each standoff point long enough to check the target's motion." },
  cautious: { label: "Cautious", riskFactor: 0.65, dayFactor: 1.8, note: "Hold longer and take extra images at every step. Risk is 35% lower and the mission takes 80% more days." },
};

export const clampLevel = level => Math.max(0, Math.min(maxLevel, Math.floor(level) || 0));
export const levelOf = (levels, track) => clampLevel(levels?.[track] ?? startingLevels[track]);
export const definition = (track, level) => tracks[track].levels[clampLevel(level)];

export function nextUpgrade(levels, track) {
  const next = levelOf(levels, track) + 1;
  return next > maxLevel ? null : { level: next, ...tracks[track].levels[next] };
}

// What a servicer built from these levels and outfit looks like.
export function servicerSpec(levels, outfit = {}) {
  const owned = Object.fromEntries(trackNames.map(track => [track, definition(track, levelOf(levels, track))]));
  const chosen = Object.entries(outfits).filter(([key]) => outfit[key] && !(outfits[key].needs && levelOf(levels, outfits[key].needs) === 0));
  const dryMassKg = busMassKg + trackNames.reduce((sum, track) => sum + (owned[track]?.massKg ?? 0), 0)
    + chosen.reduce((sum, [, item]) => sum + item.massKg, 0);
  const buildUsd = busBuildUsd + trackNames.reduce((sum, track) => sum + (owned[track]?.buildUsd ?? 0), 0)
    + chosen.reduce((sum, [, item]) => sum + item.buildUsd, 0);
  const tank = Boolean(outfit.tank);
  return {
    massKg: dryMassKg,
    buildUsd,
    deltaV: owned.maneuvering.deltaV * (tank ? 1.4 : 1),
    maxCaptureMassKg: owned.capture.maxMassKg,
    capturePreparedOnly: Boolean(owned.capture.preparedOnly),
    reentryCapacityKg: owned.reentry.capacityKg,
    reentryMaxAltitudeKm: owned.reentry.maxAltitudeKm ?? Infinity,
    spareGrapple: Boolean(outfit.grapple) && levelOf(levels, "capture") > 0,
    sensors: Boolean(outfit.sensors),
    levels: Object.fromEntries(trackNames.map(track => [track, levelOf(levels, track)])),
  };
}

// ---- Orbital mechanics. Circular orbits, mean altitudes. ----

const mu = 398600.4418;
const earthRadius = 6371;
const speedAt = altitudeKm => Math.sqrt(mu / (earthRadius + altitudeKm));

// Delta-v in m/s to move between circular orbits, combining the plane change with the burn at the higher orbit.
export function transferDeltaV(from, to) {
  const r1 = earthRadius + from.altitudeKm;
  const r2 = earthRadius + to.altitudeKm;
  const planeChange = Math.abs(to.inclinationDegrees - from.inclinationDegrees) * Math.PI / 180;
  const [low, high] = r1 <= r2 ? [r1, r2] : [r2, r1];
  const transfer = Math.sqrt(mu * (2 / low - 2 / (low + high)));
  const transferApo = Math.sqrt(mu * (2 / high - 2 / (low + high)));
  const circular = Math.sqrt(mu / high);
  const lowBurn = Math.abs(transfer - Math.sqrt(mu / low));
  const highBurn = Math.sqrt(transferApo ** 2 + circular ** 2 - 2 * transferApo * circular * Math.cos(planeChange));
  return (lowBurn + highBurn) * 1000;
}

// Delta-v in m/s to lower a circular orbit's perigee to 250 km, which brings a stack down within days.
export function deorbitDeltaV(altitudeKm, perigeeKm = 250) {
  const r = earthRadius + altitudeKm;
  const rp = earthRadius + perigeeKm;
  return speedAt(altitudeKm) * (1 - Math.sqrt(2 * rp / (r + rp))) * 1000;
}

export const phasingDeltaV = 100; // m/s to line up with a target in the same orbit after a dedicated launch
export const proximityDeltaV = 40; // m/s per target for standoff and approach
export const deltaVMargin = 1.15;

const orbitOf = target => ({ altitudeKm: target.orbit.meanKm, inclinationDegrees: target.orbit.inclinationDegrees });

// A target the engine can plan with: the fixed facts plus an orbit from the live catalog or the fallback.
export function resolveTargets(contract, targets, live = {}) {
  return contract.targetIds.map(id => {
    const fact = targets[id];
    const orbit = live[id] ?? fact.fallback;
    return { ...fact, orbit, source: live[id] ? "live" : "fallback" };
  });
}

// Delta-v the mission needs from separation to the end, in m/s, with the margin applied.
export function deltaVNeeded(contract, resolved, launch) {
  const option = launchOptions[launch];
  const first = orbitOf(resolved[0]);
  const reach = option.dedicated ? phasingDeltaV : transferDeltaV({ ...option.drop }, first) + phasingDeltaV;
  let total = reach + proximityDeltaV;
  for (let index = 1; index < resolved.length; index++) {
    total += transferDeltaV(orbitOf(resolved[index - 1]), orbitOf(resolved[index])) + proximityDeltaV;
  }
  if (contract.mission === "remove") total += deorbitDeltaV(resolved[resolved.length - 1].orbit.meanKm);
  return { raw: total, withMargin: total * deltaVMargin };
}

export const captureLevelNeeded = target => {
  const mass = target.massKg ?? 0;
  if (target.prepared && mass <= 500) return 1;
  return mass <= 500 ? 2 : mass <= 4_500 ? 3 : 4;
};

export function minimumLevel(track, enough) {
  for (let level = 0; level <= maxLevel; level++) if (tracks[track].levels[level] && enough(tracks[track].levels[level])) return level;
  return null;
}

// What the board shows as the contract's needs. Reach is judged with a dedicated launch, the cheapest case for delta-v.
export function requirements(contract, resolved) {
  const needs = { maneuvering: 1, rendezvous: contract.rendezvous, capture: 0, reentry: 0 };
  const delta = deltaVNeeded(contract, resolved, "electron").withMargin;
  needs.maneuvering = minimumLevel("maneuvering", item => item.deltaV >= delta) ?? maxLevel;
  if (contract.mission !== "remove") return needs;
  needs.capture = Math.max(...resolved.map(captureLevelNeeded));
  const captured = resolved.reduce((sum, target) => sum + (target.massKg ?? 0), 0);
  const altitude = Math.max(...resolved.map(target => target.orbit.meanKm));
  // The servicer's own mass depends on the levels it's built with, so try each reentry level in turn.
  needs.reentry = maxLevel;
  for (let level = 1; level <= maxLevel; level++) {
    const spec = servicerSpec({ ...needs, reentry: level });
    if (spec.reentryCapacityKg >= spec.massKg + captured && altitude <= spec.reentryMaxAltitudeKm) {
      needs.reentry = level;
      break;
    }
  }
  return needs;
}

export function capabilityGaps(needs, levels) {
  return trackNames.filter(track => levelOf(levels, track) < needs[track])
    .map(track => ({ track, need: needs[track], have: levelOf(levels, track) }));
}
