import { contracts } from "./mission-data/contracts.js";

export const contract = contracts.stormwatch;
export const minute = 60_000;
export const earthRadius = 6371;
export const screenStep = 30_000;
export const gateToleranceSeconds = 75;
export const maxCoastMinutes = 36;
export const initialPlan = { launchMinute: 16, coastMinutes: 12, burn: "none" };
export const freshPlan = { launchMinute: 0, coastMinutes: 0, burn: "none" };
export const burns = {
  none: { label: "None", deltaV: 0, cost: 0, offsetKm: 0 },
  raise: { label: "Raise arc", deltaV: 18, cost: 420, offsetKm: 24 },
  lower: { label: "Lower arc", deltaV: 18, cost: 420, offsetKm: -24 },
};

const gravity = 398600.4418;
const tau = 2 * Math.PI;
const day = 24 * 60 * minute;
const timeBetweenFlights = 4 * 60 * minute;
const ascentMinutes = 8;
const transferMinutes = 29;
const parkingRadius = earthRadius + 270;
const targetRadius = earthRadius + contract.altitudeKm;
const meanMotion = radius => Math.sqrt(gravity / radius ** 3);
const parkingMotion = meanMotion(parkingRadius);
const targetMotion = meanMotion(targetRadius);
const transferMotion = meanMotion((parkingRadius + targetRadius) / 2);
const rotationRate = tau / 86164;
const inclination = contract.inclinationDegrees * Math.PI / 180;
const node = 1.28;
const planeX = [Math.cos(node), Math.sin(node), 0];
const planeY = [-Math.sin(node) * Math.cos(inclination), Math.cos(node) * Math.cos(inclination), Math.sin(inclination)];
const initialPhase = 0.7;

function gateReferencePlan(attempt) {
  if (!attempt) return initialPlan;
  return {
    launchMinute: 28 + attempt * 17 % 40,
    coastMinutes: 9 + attempt * 7 % 13,
    burn: "none",
  };
}

export function validAttempt(attempt) {
  return Number.isSafeInteger(attempt) && attempt >= 0 && attempt * timeBetweenFlights < 8e15;
}

export function makeScenario(id, epoch, attempt = 0) {
  const reference = gateReferencePlan(attempt);
  const gatePhase = arrivalPhase(reference)
    - 60 * targetMotion * (reference.launchMinute + ascentMinutes + reference.coastMinutes + transferMinutes);
  return {
    id: attempt ? `${id}:${attempt}` : id,
    attempt,
    start: Math.floor(epoch / day) * day + contract.launchWindow.opensHour * 60 * minute + attempt * timeBetweenFlights,
    gatePhase,
  };
}

export function validPlan(plan) {
  return plan && Number.isInteger(plan.launchMinute)
    && plan.launchMinute >= 0 && plan.launchMinute <= contract.launchWindow.minutes
    && Number.isInteger(plan.coastMinutes) && plan.coastMinutes >= 0 && plan.coastMinutes <= maxCoastMinutes
    && typeof plan.burn === "string" && Object.hasOwn(burns, plan.burn);
}

function inPlane(x, y, phase, radius) {
  const along = radius * Math.cos(phase);
  const across = radius * Math.sin(phase);
  return x.map((value, index) => value * along + y[index] * across);
}

function arrivalPhase(plan) {
  return initialPhase + rotationRate * plan.launchMinute * 60
    + 60 * (parkingMotion * (ascentMinutes + plan.coastMinutes) + transferMotion * transferMinutes);
}

export function flightPlan(scenario, plan) {
  const launch = scenario.start + plan.launchMinute * minute;
  const parking = launch + ascentMinutes * minute;
  const transfer = parking + plan.coastMinutes * minute;
  const arrival = transfer + transferMinutes * minute;
  const offset = arrivalPhase(plan) - scenario.gatePhase - targetMotion * (arrival - scenario.start) / 1000;
  const gateOffsetSeconds = Math.round(Math.atan2(Math.sin(offset), Math.cos(offset)) / targetMotion);
  const onTime = arrival <= scenario.start + contract.deadlineMinutes * minute;
  const bonus = arrival <= scenario.start + contract.priorityDeadlineMinutes * minute
    ? contract.priorityBonus : onTime ? contract.onTimeBonus : 0;
  const cost = contract.launchCost + burns[plan.burn].cost + 12 * plan.coastMinutes;
  return { launch, parking, transfer, arrival, gateOffsetSeconds, onTime, bonus, cost, profit: contract.baseAward + bonus - cost };
}

export function gatePosition(scenario, time) {
  const phase = scenario.gatePhase + targetMotion * (time - scenario.start) / 1000;
  return inPlane(planeX, planeY, phase, targetRadius);
}

export function vehiclePosition(plan, flight, time) {
  const elapsed = Math.max(0, (time - flight.launch) / 1000);
  const transferElapsed = Math.max(0, (time - flight.transfer) / 1000);
  const fraction = Math.min(1, transferElapsed / (transferMinutes * 60));
  const parkingPhase = parkingMotion * (elapsed - transferElapsed);
  const phase = initialPhase + rotationRate * plan.launchMinute * 60 + parkingPhase + transferMotion * transferElapsed;
  const ascent = Math.min(1, elapsed / (ascentMinutes * 60));
  const radius = earthRadius + (parkingRadius - earthRadius) * ascent
    + (targetRadius - parkingRadius) * (0.5 - 0.5 * Math.cos(Math.PI * fraction))
    + burns[plan.burn].offsetKm * Math.sin(Math.PI * fraction) ** 2;
  return inPlane(planeX, planeY, phase, radius);
}

export function suggestedLaunch(scenario, plan) {
  let closest;
  let distance = Infinity;
  for (let launchMinute = 0; launchMinute <= contract.launchWindow.minutes; launchMinute++) {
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

export function collisionRisk(distanceKm) {
  if (distanceKm <= 1) return 1;
  return 0.6 * Math.max(0, (18 - distanceKm) / 17) ** 2;
}

export function chanceOfImpact(contacts) {
  return 1 - contacts.reduce((survival, contact) => survival * (1 - collisionRisk(contact.distanceKm)), 1);
}

function roll(key) {
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
  return ((hash ^ (hash >>> 13)) >>> 0) / 2 ** 32;
}

export function firstImpact(scenario, plan, contacts, from, until) {
  return contacts.filter(contact => contact.time >= from && contact.time <= until
    && roll(`${scenario.id}:${plan.launchMinute}:${contact.id}`) < collisionRisk(contact.distanceKm))
    .sort((a, b) => a.time - b.time)[0];
}

export function circularPosition(object, time) {
  const phase = meanMotion(object.radius) * (time - object.epoch) / 1000;
  return inPlane(object.x, object.y, phase, object.radius);
}

export function exerciseTraffic(scenario) {
  // Each training contact crosses a particular route. Its orbit stays fixed when the player replans.
  const aligned = gateReferencePlan(scenario.attempt);
  return [
    ["EX-01", "Exercise fragment 01", aligned, 36, 1.5],
    ["EX-02", "Exercise upper stage 02", { ...aligned, coastMinutes: aligned.coastMinutes + 3 }, 44, -1.3],
    ["EX-03", "Exercise fragment 03", { ...aligned, launchMinute: aligned.launchMinute + 3, coastMinutes: aligned.coastMinutes + 7 }, 48, 2.1],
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
