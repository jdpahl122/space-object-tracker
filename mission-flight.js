import { getContract } from "./mission-data/market-contracts.js";
import { launchSites } from "./mission-data/sites.js";
import { congestionFor } from "./congestion.js";
import {
  costBreakdown, failureEvents, hasRecoveryChoice, incidentDrift, incidentFor, incidentTypes,
  insurancePayout, insuranceTiers, recoveryOptions, riskBreakdown, roll, testCampaigns, defaultChoices,
} from "./mission-risk.js";

export { defaultChoices, getContract };
export const minute = 60_000;
export const earthRadius = 6371;
export const screenStep = 30_000;
export const gateToleranceSeconds = 75;
export const maxCoastMinutes = 36;
export const burns = {
  none: { label: "None", deltaV: 0, offsetKm: 0 },
  raise: { label: "Raise arc", deltaV: 18, offsetKm: 24 },
  lower: { label: "Lower arc", deltaV: 18, offsetKm: -24 },
};

const gravity = 398600.4418;
const tau = 2 * Math.PI;
const day = 24 * 60 * minute;
const timeBetweenFlights = 6 * 60 * minute;
const ascentMinutes = 8;
const transferMinutes = 29;
const parkingRadius = earthRadius + 270;
const meanMotion = radius => Math.sqrt(gravity / radius ** 3);
const parkingMotion = meanMotion(parkingRadius);
const rotationRate = tau / 86164;
const rad = degrees => degrees * Math.PI / 180;
const wrap = angle => ((angle % tau) + tau) % tau;
const signedAngle = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const siderealAngle = time => satellite.gstime(new Date(time));

const geometries = new Map();
function geometry(contract) {
  if (!geometries.has(contract.id)) {
    const targetRadius = earthRadius + contract.altitudeKm;
    geometries.set(contract.id, {
      targetRadius, targetMotion: meanMotion(targetRadius),
      transferMotion: meanMotion((parkingRadius + targetRadius) / 2), inclination: rad(contract.inclinationDegrees),
    });
  }
  return geometries.get(contract.id);
}

export function directInclination(site, degrees) {
  return Math.abs(site.latitudeDegrees) <= Math.min(degrees, 180 - degrees);
}

function northboundLongitude(site, inclination) {
  const argument = Math.asin(Math.sin(rad(site.latitudeDegrees)) / Math.sin(inclination));
  return Math.atan2(Math.sin(argument) * Math.cos(inclination), Math.cos(argument));
}

function northboundWindow(contract, start, raan, site) {
  if (!directInclination(site, contract.inclinationDegrees)) return null;
  const requiredAngle = wrap(raan + northboundLongitude(site, geometry(contract).inclination) - rad(site.longitudeDegrees));
  const delta = wrap(requiredAngle - siderealAngle(start));
  let center = start + delta / rotationRate * 1000;
  for (let i = 0; i < 3; i++) {
    center += signedAngle(requiredAngle - siderealAngle(center)) / rotationRate * 1000;
  }
  // The exact crossing centers the game's small insertion tolerance.
  const relativeMinute = (center - start) / minute;
  const halfWidth = contract.launchWindow.halfWidthMinutes;
  const opens = Math.max(0, Math.ceil(relativeMinute - halfWidth - 1e-4));
  const closes = Math.min(contract.launchWindow.minutes, Math.floor(relativeMinute + halfWidth + 1e-4));
  return opens <= closes ? { opens, closes, center, centerMinute: Math.round(relativeMinute) } : null;
}

export function validAttempt(attempt) {
  return Number.isSafeInteger(attempt) && attempt >= 0 && attempt * timeBetweenFlights < 8e15;
}

export function makeScenario(contract, id, epoch, attempt = 0) {
  const { inclination, targetMotion } = geometry(contract);
  const start = Math.floor(epoch / day) * day + contract.launchWindow.opensHour * 60 * minute + attempt * timeBetweenFlights;
  // Anchor the plane so the contract's primary site has a northbound pass shortly after the flight day opens.
  const anchor = launchSites[contract.siteId];
  const crossing = start + (22 + attempt * 7 % 13) * minute;
  const raan = wrap(siderealAngle(crossing) + rad(anchor.longitudeDegrees) - northboundLongitude(anchor, inclination));
  const plane = {
    x: [Math.cos(raan), Math.sin(raan), 0],
    y: [-Math.sin(raan) * Math.cos(inclination), Math.cos(raan) * Math.cos(inclination), Math.sin(inclination)],
  };
  const scenarioId = `${contract.id}:${id}`;
  const scenario = { id: attempt ? `${scenarioId}:${attempt}` : scenarioId, contractId: contract.id, attempt, start, raan, plane, windows: {} };
  for (const siteId of contract.siteIds) {
    const window = northboundWindow(contract, start, raan, launchSites[siteId]);
    if (!window) continue;
    const tutorial = attempt === 0 && siteId === contract.siteId;
    const reference = {
      siteId,
      launchMinute: tutorial ? window.centerMinute : window.closes,
      coastMinutes: tutorial ? 12 : 13 + attempt * 7 % 12,
      burn: "none",
    };
    const { argument } = launchGeometry(scenario, reference);
    window.gatePhase = arrivalArgument(reference, argument, geometry(contract).transferMotion) - targetMotion * 60
      * (reference.launchMinute + ascentMinutes + reference.coastMinutes + transferMinutes);
    window.reference = reference;
    scenario.windows[siteId] = window;
  }
  return scenario;
}

export function initialPlan(scenario, siteId = getContract(scenario.contractId).siteId) {
  const contract = getContract(scenario.contractId);
  const window = scenario.windows[siteId];
  if (!scenario.attempt && siteId === contract.siteId) return { ...window.reference, ...defaultChoices };
  return { siteId, launchMinute: window.opens, coastMinutes: 0, burn: "none", ...defaultChoices };
}

const responseNames = new Set(Object.values(incidentTypes).flatMap(type => Object.keys(type.responses)));

export function validPlan(plan, scenario) {
  if (typeof plan?.siteId !== "string" || !Object.hasOwn(scenario.windows, plan.siteId)) return false;
  const contract = getContract(scenario.contractId);
  const window = scenario.windows[plan.siteId];
  return Number.isInteger(plan.launchMinute) && plan.launchMinute >= window.opens && plan.launchMinute <= window.closes
    && Number.isInteger(plan.coastMinutes) && plan.coastMinutes >= 0 && plan.coastMinutes <= maxCoastMinutes
    && typeof plan.burn === "string" && Object.hasOwn(burns, plan.burn)
    && typeof plan.testing === "string" && Object.hasOwn(testCampaigns, plan.testing)
    && typeof plan.insurance === "string" && Object.hasOwn(insuranceTiers, plan.insurance)
    && typeof plan.recovery === "string" && Object.hasOwn(recoveryOptions, plan.recovery)
    && (plan.recovery === "reuse" || hasRecoveryChoice(contract))
    && (plan.response === undefined || responseNames.has(plan.response));
}

function inPlane(x, y, phase, radius) {
  const along = radius * Math.cos(phase);
  const across = radius * Math.sin(phase);
  return x.map((value, index) => value * along + y[index] * across);
}

export function launchSitePosition(siteId, time) {
  const site = launchSites[siteId];
  const latitude = rad(site.latitudeDegrees);
  const longitude = siderealAngle(time) + rad(site.longitudeDegrees);
  const horizontal = earthRadius * Math.cos(latitude);
  return [horizontal * Math.cos(longitude), horizontal * Math.sin(longitude), earthRadius * Math.sin(latitude)];
}

function launchGeometry(scenario, plan) {
  const launch = scenario.start + plan.launchMinute * minute;
  const { x, y } = scenario.plane;
  const pad = launchSitePosition(plan.siteId, launch);
  const argument = Math.atan2(dot(pad, y), dot(pad, x));
  // A launch within the allowed window steers from the pad onto the modeled orbital plane.
  const projected = inPlane(x, y, argument, earthRadius);
  return { launch, argument, padOffset: pad.map((coordinate, i) => coordinate - projected[i]) };
}

function arrivalArgument(plan, argument, transferMotion) {
  return argument + 60 * (parkingMotion * (ascentMinutes + plan.coastMinutes) + transferMotion * transferMinutes);
}

export function flightPlan(scenario, plan) {
  const contract = getContract(scenario.contractId);
  const { targetRadius, targetMotion, transferMotion } = geometry(contract);
  const { launch, argument, padOffset } = launchGeometry(scenario, plan);
  const parking = launch + ascentMinutes * minute;
  const transfer = parking + plan.coastMinutes * minute;
  const arrival = transfer + transferMinutes * minute;
  const window = scenario.windows[plan.siteId];
  const offset = arrivalArgument(plan, argument, transferMotion) - window.gatePhase - targetMotion * (arrival - scenario.start) / 1000;
  const incident = incidentFor(scenario.id, contract, plan);
  const driftSeconds = incidentDrift(incident, plan.response);
  const gateOffsetSeconds = Math.round(signedAngle(offset) / targetMotion) + driftSeconds;
  const onTime = arrival <= window.center + contract.deadlineMinutes * minute;
  const costs = costBreakdown(scenario.id, contract, plan);
  const award = contract.award.amount;
  return { launch, parking, transfer, arrival, argument, padOffset, plane: scenario.plane,
    targetRadius, targetMotion, transferMotion, driftSeconds, gateOffsetSeconds, onTime,
    award, cost: costs.total, costs: costs.items, premium: costs.premium, payout: insurancePayout(contract, plan),
    profit: award - costs.total, risks: riskBreakdown(scenario.id, contract, plan), incident };
}

export function gatePosition(scenario, siteId, time) {
  const { targetRadius, targetMotion } = geometry(getContract(scenario.contractId));
  const phase = scenario.windows[siteId].gatePhase + targetMotion * (time - scenario.start) / 1000;
  return inPlane(scenario.plane.x, scenario.plane.y, phase, targetRadius);
}

export function vehiclePosition(plan, flight, time) {
  const elapsed = Math.max(0, (time - flight.launch) / 1000);
  const transferElapsed = Math.max(0, (time - flight.transfer) / 1000);
  const fraction = Math.min(1, transferElapsed / (transferMinutes * 60));
  const parkingPhase = parkingMotion * (elapsed - transferElapsed);
  const { targetRadius, targetMotion, transferMotion } = flight;
  // A guidance incident shifts the vehicle along its orbit during the transfer.
  const phase = flight.argument + parkingPhase + transferMotion * transferElapsed + flight.driftSeconds * targetMotion * fraction;
  const ascent = Math.min(1, elapsed / (ascentMinutes * 60));
  const radius = earthRadius + (parkingRadius - earthRadius) * ascent
    + (targetRadius - parkingRadius) * (0.5 - 0.5 * Math.cos(Math.PI * fraction))
    + burns[plan.burn].offsetKm * Math.sin(Math.PI * fraction) ** 2;
  const position = inPlane(flight.plane.x, flight.plane.y, phase, radius);
  return ascent === 1 ? position : position.map((coordinate, i) => coordinate + (1 - ascent) * flight.padOffset[i]);
}

export function suggestedLaunch(scenario, plan) {
  const { opens, closes } = scenario.windows[plan.siteId];
  let closest;
  let distance = Infinity;
  for (let launchMinute = opens; launchMinute <= closes; launchMinute++) {
    const flight = flightPlan(scenario, { ...plan, launchMinute });
    if (Math.abs(flight.gateOffsetSeconds) > gateToleranceSeconds) continue;
    const change = Math.abs(launchMinute - plan.launchMinute);
    if (change < distance) {
      closest = launchMinute;
      distance = change;
    }
  }
  return closest;
}

// Chance a pass at this distance becomes a collision. `multiplier` is the congestion of the shell the flight
// crosses (congestion.js): the same pass is riskier where more objects share the shell.
export function collisionRisk(distanceKm, multiplier = 1) {
  if (distanceKm <= 1) return 1;
  return Math.min(1, 0.6 * Math.max(0, (18 - distanceKm) / 17) ** 2 * multiplier);
}

export function chanceOfImpact(contacts, multiplier = 1) {
  return 1 - contacts.reduce((survival, contact) => survival * (1 - collisionRisk(contact.distanceKm, multiplier)), 1);
}

export const shellMultiplier = contract => congestionFor(contract.altitudeKm).collision;

// The first thing that goes wrong between two moments, or undefined. Collisions come from screened contacts.
// Vehicle failures come from the scenario's seeded rolls, so replanning never re-rolls luck.
export function firstEvent(scenario, plan, contacts, from, until) {
  const contract = getContract(scenario.contractId);
  const flight = flightPlan(scenario, plan);
  const multiplier = shellMultiplier(contract);
  const collisions = contacts.filter(contact => contact.time >= from && contact.time <= until
    && roll(`${scenario.id}:${plan.siteId}:${plan.launchMinute}:${contact.id}`) < collisionRisk(contact.distanceKm, multiplier))
    .map(contact => ({ kind: "collision", time: contact.time, contact }));
  const failures = failureEvents(scenario.id, contract, plan, flight, ascentMinutes * minute, flight.risks)
    .filter(event => event.time >= from && event.time <= until);
  return [...collisions, ...failures].sort((a, b) => a.time - b.time)[0];
}

export function circularPosition(object, time) {
  const phase = meanMotion(object.radius) * (time - object.epoch) / 1000;
  return inPlane(object.x, object.y, phase, object.radius);
}

export function exerciseTraffic(scenario) {
  // Each training contact crosses a particular route. Its orbit stays fixed when the player replans.
  const windows = Object.values(scenario.windows);
  const first = windows[0];
  const second = windows[1] ?? first;
  return [
    ["EX-01", "Exercise fragment 01", first.reference, 36, 1.5],
    ["EX-02", "Exercise upper stage 02", { ...second.reference, coastMinutes: second.reference.coastMinutes + 3 }, 44, -1.3],
    ["EX-03", "Exercise fragment 03", { ...first.reference, launchMinute: first.opens, coastMinutes: first.reference.coastMinutes + 7 }, 48, 2.1],
  ].map(([id, name, plan, minutes, turn]) => {
    const flight = flightPlan(scenario, plan);
    const epoch = flight.launch + minutes * minute;
    const position = vehiclePosition(plan, flight, epoch);
    const radius = Math.hypot(...position);
    const x = position.map(value => value / radius);
    const planar = [-x[1], x[0], 0];
    const planarLength = Math.hypot(...planar);
    const tangent = planar.map(value => value / planarLength);
    const normal = [x[1] * tangent[2] - x[2] * tangent[1], x[2] * tangent[0] - x[0] * tangent[2], x[0] * tangent[1] - x[1] * tangent[0]];
    const y = tangent.map((value, i) => value * Math.cos(turn) + normal[i] * Math.sin(turn));
    return { id, name, type: "Exercise", epoch, radius, x, y };
  });
}

export function trainingTraffic(scenario, count = 880) {
  let seed = 57183;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  return Array.from({ length: count }, (_, i) => {
    const tilt = [53, 70, 97.5, 42][i % 4] * Math.PI / 180;
    const node = random() * tau;
    const radius = earthRadius + (i % 4 === 0 ? 300 : 485) + random() * (i % 6 === 0 ? 660 : 145);
    return {
      id: `SIM-${i + 1}`, name: `Training track ${i + 1}`,
      type: i % 6 === 0 ? "Debris" : i % 13 === 0 ? "Rocket body" : "Satellite",
      epoch: scenario.start + random() * 94 * minute, radius,
      x: [Math.cos(node), Math.sin(node), 0],
      y: [-Math.sin(node) * Math.cos(tilt), Math.cos(node) * Math.cos(tilt), Math.sin(tilt)],
    };
  });
}
