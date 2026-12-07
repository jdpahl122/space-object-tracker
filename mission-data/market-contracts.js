// Real launch contracts for the contract board. Each figure carries a source and a basis.
// basis: "published" = the client or provider states the figure;
//        "estimate"  = a press estimate, not a contract price (shown with a label in the game).
// Orbits marked assumed = the game's choice, documented in `orbitNote`.
//
// Engine fields (the game's, not the contracts'):
//   siteIds / siteId   launch sites the real vehicle uses for this orbit. siteId anchors the orbital plane.
//   launchWindow       when the flight day opens (UTC hour), how long the day is scanned, and the plane-crossing tolerance
//   deadlineMinutes    on-time delivery cutoff, in minutes after the plane crossing. Late delivery earns less reputation.
//   payloadComplexity  0 (simple smallsat) to 0.5 (large multi-instrument flagship). Feeds the risk model.
//   costUsd            overrides the vehicle's launch cost when the player flies only a share of a vehicle
//   serviceCostUsd     other mission costs the award covers (NASA-specific assurance and services)
//   reputation         required: reputation needed to bid. onTime, late, failed: reputation change.
//   repeatable         true when the real deal covers several launches or a recurring service

const day = 1440;

export const contracts = {
  jpss4: {
    id: "jpss4",
    name: "JPSS-4 polar weather satellite",
    client: "NOAA with NASA",
    provider: "SpaceX Falcon 9",
    kind: "Government mission",
    summary: "Launch the fourth Joint Polar Satellite System weather satellite into sun-synchronous orbit from Vandenberg in 2027.",
    siteId: "vandenberg",
    siteIds: ["vandenberg"],
    vehicleId: "falcon9",
    payloadCount: 1,
    altitudeKm: 824,
    inclinationDegrees: 98.75,
    launchWindow: { opensHour: 20, minutes: day, halfWidthMinutes: 3 },
    deadlineMinutes: 66,
    payloadComplexity: 0.5,
    complexityNote: "A large multi-instrument weather satellite at the highest orbit on the board.",
    serviceCostUsd: 38_700_000,
    serviceCostLabel: "NASA mission assurance and services",
    serviceCostBasis: "Estimate: the $112.7M award is $38.7M above Falcon 9's $74M commercial list price. The game treats that gap as NASA-specific mission assurance and services, at cost. That leaves a 47% margin, close to the 50% gross margin Rocket Lab targets.",
    reputation: { required: 150, onTime: 150, late: 90, failed: -60 },
    repeatable: false,
    orbitNote: "NASA requires 824 ± 17 km for JPSS-4. CEOS lists 833 km at 98.75°.",
    award: { amount: 112_700_000, basis: "published", label: "Firm fixed price, about $112.7M" },
    awardNote: "Covers launch services and other mission-related costs, so it is not launch-only.",
    sources: [
      { label: "NASA: Launch services contract for NOAA's JPSS-4 (Jul 22, 2024)", url: "https://www.nasa.gov/news-release/nasa-awards-launch-services-contract-for-noaas-jpss-4-mission/" },
      { label: "NASA JPSS Level 1 Requirements, L1RD-1548 (orbit)", url: "https://www.nesdis.noaa.gov/s3/2022-03/L1RD.pdf" },
      { label: "Falcon 9 commercial list price, $74M (Next Spaceflight)", url: "https://www.nextspaceflight.com/rockets/3/" },
      { label: "CEOS mission summary (833 km, 98.75°)", url: "https://database.eohandbook.com/database/missionsummary.aspx?missionID=802" },
    ],
  },
  neutronIceye: {
    id: "neutronIceye",
    name: "ICEYE SAR constellation on Neutron",
    client: "ICEYE",
    provider: "Rocket Lab Neutron",
    kind: "Constellation deploy",
    summary: "One dedicated Neutron launch for an ICEYE SAR plane. Neutron's debut is scheduled for 2027.",
    siteId: "wallops",
    siteIds: ["wallops"],
    vehicleId: "neutron",
    payloadCount: 1,
    altitudeKm: 570,
    inclinationDegrees: 97.7,
    launchWindow: { opensHour: 16, minutes: day, halfWidthMinutes: 3 },
    deadlineMinutes: 68,
    payloadComplexity: 0.2,
    complexityNote: "A heavier SAR spacecraft on a rocket that has never flown.",
    reputation: { required: 300, onTime: 250, late: 150, failed: -100 },
    repeatable: false,
    orbitNote: "Assumed: ICEYE's published sun-synchronous shell (560–580 km at 97.7°). The contract orbit isn't published.",
    award: { amount: 70_000_000, basis: "published", label: "Base launch price, $70M per Neutron launch" },
    awardNote: "Rocket Lab's base price for a dedicated Neutron launch. The ICEYE contract value isn't disclosed.",
    sources: [
      { label: "Rocket Lab: Neutron launch contracts and $70M base price (Nov 9, 2026)", url: "https://rocketlabcorp.com/updates/rocket-lab-lands-over-515m-in-neutron-launch-deals-from-constellation-operators-in-q3/" },
      { label: "ICEYE constellation orbit parameters (ESA Earth Online)", url: "https://earth.esa.int/eogateway/missions/iceye" },
    ],
  },
  transporter50: {
    id: "transporter50",
    name: "50 kg smallsat, SpaceX Transporter rideshare",
    client: "Smallsat operator",
    provider: "SpaceX Transporter",
    kind: "Rideshare",
    summary: "A 50 kg smallsat on a shared sun-synchronous rideshare. You don't choose the exact deployment slot.",
    siteId: "vandenberg",
    siteIds: ["vandenberg"],
    vehicleId: "falcon9",
    payloadCount: 1,
    altitudeKm: 550,
    inclinationDegrees: 97.6,
    launchWindow: { opensHour: 12, minutes: day, halfWidthMinutes: 3 },
    deadlineMinutes: 72,
    payloadComplexity: 0,
    complexityNote: "A small, simple payload, but on a shared manifest with a fixed deployment schedule.",
    costUsd: 215_000,
    costBasis: "Estimate: Falcon 9's $21.5M cost shared over an assumed 5,000 kg rideshare manifest ($4,300/kg) for 50 kg. Transporter flights carry on the order of a hundred payloads.",
    reputation: { required: 0, onTime: 40, late: 25, failed: -20 },
    repeatable: true,
    orbitNote: "Assumed: SpaceX lists sun-synchronous service without a single altitude. ICEYE's Transporter flights flew 509–600 km.",
    award: { amount: 350_000, basis: "published", label: "2026 minimum, 50 kg to SSO ($7,000/kg beyond that)" },
    awardNote: "SpaceX's 2026 rate. The 2027 rate is $7,500/kg, and the rate depends on the payment year.",
    sources: [
      { label: "SpaceX rideshare: $350k for 50 kg to SSO, $7k/kg beyond", url: "https://new.spacex.com/rideshare" },
      { label: "SpaceX rate ladder, $5,500 (2023) to $7,500 (2027) per kg", url: "https://carrier-space.com/news/spacex-rideshare-price-per-kg-by-year" },
    ],
  },
  electronStriX: {
    id: "electronStriX",
    name: "Synspective StriX launch on Electron",
    client: "Synspective",
    provider: "Rocket Lab Electron",
    kind: "Constellation deploy",
    summary: "One Electron launch from Mahia for a Synspective StriX SAR satellite, one of 20 launches in the deal.",
    siteId: "mahia",
    siteIds: ["mahia", "wallops"],
    vehicleId: "electron",
    payloadCount: 1,
    altitudeKm: 561,
    inclinationDegrees: 97.7,
    launchWindow: { opensHour: 8, minutes: day, halfWidthMinutes: 3 },
    deadlineMinutes: 70,
    payloadComplexity: 0.1,
    complexityNote: "A radar imaging satellite on a small rocket.",
    reputation: { required: 0, onTime: 100, late: 65, failed: -35 },
    repeatable: true,
    orbitNote: "Synspective publishes its StriX orbit as 561 km at 97.7°.",
    award: { amount: 8_500_000, basis: "estimate", label: "Estimate: about $8.5M per Electron launch, from press reports" },
    awardNote: "Rocket Lab didn't disclose the value of its 20-launch Synspective deal. The per-launch figure is a press estimate.",
    sources: [
      { label: "NZ Herald: 20-mission Synspective deal, about $8.5M per launch (Oct 1, 2026)", url: "https://www.nzherald.co.nz/business/rocket-lab-inks-largest-ever-electron-launch-contract/premium/B6CDTUUNI5GCVL5HA6JVKZRBGI/" },
      { label: "Synspective StriX orbit (561 km, 97.7°)", url: "https://synspective.com/satellite/satellite-strix" },
      { label: "Rocket Lab Electron cost per launch, $4.9M (nine months 2026, via Orbit Alpha)", url: "https://www.orbitalpha.cloud/articles/is-rocket-lab-raising-electron-prices" },
    ],
  },
};

export const contractList = Object.values(contracts);
export const getContract = id => Object.hasOwn(contracts, id) ? contracts[id] : undefined;

export const notPriced = [
  { name: "INCUS (Firefly Alpha)", reason: "NASA doesn't publish VADR task-order values." },
  { name: "Aspera (Rocket Lab)", reason: "NASA doesn't publish VADR task-order values." },
  { name: "TSIS-2 and PolSIR (Rocket Lab)", reason: "NASA doesn't publish VADR task-order values." },
  { name: "StarBurst (SpaceX Bandwagon)", reason: "NASA doesn't publish VADR task-order values." },
  { name: "CRS-2 cargo (Northrop Grumman)", reason: "Task-order price is redacted." },
];
