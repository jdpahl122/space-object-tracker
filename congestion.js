// Orbital congestion: how many tracked objects share each altitude shell. Pure functions, no DOM.
//
// Method. Each object's orbit is sampled at 32 evenly spaced moments (equal steps of mean anomaly, so the
// samples are equal in time). Each sample adds 1/32 of an object to the shell its altitude falls in. An object
// on an eccentric orbit therefore counts in every shell it passes through, in proportion to the time it spends
// there. Spatial density is that count divided by the shell's volume.
//
// Game scaling. The game compares a shell's density with `referenceDensity`, the median of the populated
// shells in the 6 Dec 2026 snapshot. The ratio is the congestion factor. The collision multiplier grows with
// the log of the factor: a shell 8 times denser than the reference has odds 1.9 times higher, capped at 3.
// The multipliers are the game's, the densities are measured.

import { fallbackShells } from "./mission-data/shells-fallback.js";

export const shellHeightKm = 50;
export const lowestShellKm = 200;
export const highestShellKm = 2000;
export const shellCount = (highestShellKm - lowestShellKm) / shellHeightKm;
export const referenceDensity = 3.0e-9; // objects per km³
export const maxCollisionMultiplier = 3;

const earthRadius = 6371;
const gravity = 398600.4418;
const samples = 32;
const typeNames = ["Satellite", "Debris", "Rocket body", "Unknown"];

// A 10 m² object meeting objects at about 10 km/s, for one year: density x 1e-5 km² x 10 km/s x seconds per year.
const yearlyOdds = 1e-5 * 10 * 31_557_600;
export const collisionOddsPerYear = density => Math.min(1, density * yearlyOdds);

export function orbitSummary(elements) {
  const period = 86_400 / elements.MEAN_MOTION;
  const axis = Math.cbrt(gravity * (period / (2 * Math.PI)) ** 2);
  const eccentricity = elements.ECCENTRICITY;
  return {
    axis, eccentricity,
    perigeeKm: axis * (1 - eccentricity) - earthRadius,
    apogeeKm: axis * (1 + eccentricity) - earthRadius,
    meanKm: axis - earthRadius,
    inclinationDegrees: elements.INCLINATION,
    periodMinutes: period / 60,
  };
}

export function shellVolume(index) {
  const inner = earthRadius + lowestShellKm + index * shellHeightKm;
  const outer = inner + shellHeightKm;
  return 4 / 3 * Math.PI * (outer ** 3 - inner ** 3);
}

export const shellIndex = altitudeKm => {
  const index = Math.floor((altitudeKm - lowestShellKm) / shellHeightKm);
  return index >= 0 && index < shellCount ? index : -1;
};

// Time-weighted shell presence for one object. Calls `add(shellIndex, weight)` for each sample inside the range.
export function visitShells(elements, add) {
  const { axis, eccentricity } = orbitSummary(elements);
  if (axis * (1 - eccentricity) - earthRadius > highestShellKm) return;
  for (let step = 0; step < samples; step++) {
    const mean = 2 * Math.PI * (step + .5) / samples;
    let anomaly = mean;
    for (let pass = 0; pass < 6; pass++) {
      anomaly -= (anomaly - eccentricity * Math.sin(anomaly) - mean) / (1 - eccentricity * Math.cos(anomaly));
    }
    const index = shellIndex(axis * (1 - eccentricity * Math.cos(anomaly)) - earthRadius);
    if (index >= 0) add(index, 1 / samples);
  }
}

export function computeShells(objects) {
  const shells = Array.from({ length: shellCount }, (_, index) => ({
    minKm: lowestShellKm + index * shellHeightKm,
    maxKm: lowestShellKm + (index + 1) * shellHeightKm,
    count: 0, density: 0, byType: Object.fromEntries(typeNames.map(name => [name, 0])),
  }));
  for (const object of objects) {
    const type = typeNames.includes(object.type) ? object.type : "Unknown";
    visitShells(object.elements, (index, weight) => {
      shells[index].count += weight;
      shells[index].byType[type] += weight;
    });
  }
  shells.forEach((shell, index) => {
    shell.count = Math.round(shell.count * 10) / 10;
    for (const name of typeNames) shell.byType[name] = Math.round(shell.byType[name] * 10) / 10;
    shell.density = shell.count / shellVolume(index);
  });
  return shells;
}

export const congestionFactor = density => density / referenceDensity;
export const collisionMultiplier = factor =>
  Math.min(maxCollisionMultiplier, Math.max(1, 1 + .3 * Math.log2(Math.max(factor, 1e-9))));
export const premiumMultiplier = factor => 1 + .5 * (collisionMultiplier(factor) - 1);

export function congestionAt(shells, altitudeKm) {
  const index = shellIndex(altitudeKm);
  const shell = index >= 0 ? shells[index] : null;
  const density = shell?.density ?? 0;
  const factor = congestionFactor(density);
  return {
    shell, index, density, factor,
    collision: collisionMultiplier(factor),
    premium: premiumMultiplier(factor),
    yearlyOdds: collisionOddsPerYear(density),
    label: shell ? `${shell.minKm}–${shell.maxKm} km` : "Outside the tracked shells",
  };
}

// Shells ranked by density, busiest first. Used for the atlas highlight and the "busiest" readout.
export const busiest = (shells, limit = 3) =>
  shells.map((shell, index) => ({ shell, index })).sort((a, b) => b.shell.density - a.shell.density).slice(0, limit);

// The profile the game uses. Pages replace it once the live catalog loads, so every function that takes a
// contract sees the same sky the player sees. The default is the committed snapshot, so tests and offline use work.
let active = null;
export const setProfile = shells => { active = shells; };
export const profile = () => active ?? fallbackShells;
export const congestionFor = altitudeKm => congestionAt(profile(), altitudeKm);
