// Debris cleanup and inspection contracts. Real awards are converted to dollars at the 4 Dec 2026 ECB reference
// rates, so the board shows one currency. Contracts the market hasn't priced carry a labelled estimate.
//
//   mission      "inspect": reach the target and survey it. "remove": capture it and bring it down.
//   targetIds    keys of mission-data/cleanup-targets.js. Two targets means the servicer visits both in one flight.
//   rendezvous   the rendezvous level the real mission demands. Everything else the engine derives from the
//                targets: the capture level from mass and docking plate, the reentry level from mass and altitude,
//                and the propulsion level from the delta-v the orbits require.
//   milestones   how the award is paid. Real government contracts pay on milestones, so a flight that
//                reaches the target and then fails still earns the early share.
//   basis        "published": the client or provider states the figure. "estimate": the game's own number.

import { targets } from "./cleanup-targets.js";

export const rates = {
  EUR: { perUsd: 1.0801, label: "€1 = $1.0801" },
  GBP: { perUsd: 1.29488, label: "£1 = $1.2949" },
  JPY: { perUsd: 1 / 161.05, label: "$1 = ¥161.05" },
  USD: { perUsd: 1, label: "" },
};
export const ratesNote = "Converted at the ECB reference rates of 4 Dec 2026: €1 = $1.0801, £1 = $1.2949, $1 = ¥161.05.";

const toUsd = (amount, currency) => Math.round(amount * rates[currency].perUsd);
const published = (amount, currency, label) => ({
  amount: toUsd(amount, currency), basis: "published", currency, original: amount, label,
});

const inspectMilestones = [
  { id: "arrive", label: "Reach the target", share: 0.4 },
  { id: "survey", label: "Complete the survey", share: 0.6 },
];
const removeMilestones = [
  { id: "arrive", label: "Reach the target", share: 0.2 },
  { id: "capture", label: "Capture the target", share: 0.35 },
  { id: "deorbit", label: "Bring it down", share: 0.45 },
];

const adrasJ2 = published(12_000_000_000, "JPY", "¥12.0 billion before tax (¥13.2 billion with tax), Aug 2024");
// No contract exists for the heaviest derelicts. The game scales the one real heavy-capture price by the square root
// of the mass ratio: most of the cost is the rendezvous, which doesn't grow with the target.
const scaledFromAdrasJ2 = massKg => ({
  amount: Math.round(adrasJ2.amount * Math.sqrt(massKg / targets[33500].massKg) / 1000) * 1000,
  basis: "estimate",
  label: "Game estimate: the ADRAS-J2 award scaled by the square root of the mass ratio",
});

export const cleanupContracts = {
  sspicy: {
    id: "sspicy",
    name: "SSPICY inspection of two defunct U.S. rocket stages",
    client: "NASA",
    provider: "Starfish Space (Otter)",
    kind: "Inspection",
    mission: "inspect",
    summary: "Approach two defunct U.S. rocket stages to within hundreds of meters and survey their spin, orientation and surface. Starfish's Otter launched on this contract on 1 Oct 2026 and will inspect up to four.",
    targetIds: ["6127", "1433"],
    rendezvous: 1,
    milestones: inspectMilestones,
    opsDays: { approach: 14, survey: 8 },
    reputation: { required: 0, onTime: 60, failed: -15 },
    award: {
      amount: 7_500_000, basis: "estimate", label: "Estimate: the $15M award covers up to four objects, so two is $7.5M",
      published: 15_000_000,
    },
    awardNote: "NASA's $15M SBIR Phase III award funds Starfish's whole mission, which inspects up to four defunct U.S. objects. The game's contract covers two of them, so it pays half.",
    sources: [
      { label: "NASA: Getting SSPICY, $15M over three years (Sep 2024)", url: "https://www.nasa.gov/centers-and-facilities/ames/getting-sspicy-nasa-funds-orbital-debris-inspection-mission/" },
      { label: "USAspending: NASA contract 80NSSC24CA187, $14,999,999 obligated", url: "https://www.usaspending.gov/award/CONT_AWD_80NSSC24CA187_8000_-NONE-_-NONE-" },
      { label: "NASA: SSPICY launched 1 Oct 2026", url: "https://www.nasa.gov/centers-and-facilities/ames/nasas-sspicy-mission-to-demonstrate-in-space-inspection-technologies/" },
    ],
  },
  adrasJ: {
    id: "adrasJ",
    name: "ADRAS-J close inspection of an H-IIA stage",
    client: "JAXA",
    provider: "Astroscale Japan",
    kind: "Inspection",
    mission: "inspect",
    summary: "Fly around a dead 3-tonne rocket stage at 50 meters and image it, with no help from the stage. Astroscale flew this in 2024 and JAXA closed the contract in 2025.",
    targetIds: ["33500"],
    rendezvous: 2,
    milestones: inspectMilestones,
    opsDays: { approach: 40, survey: 15 },
    reputation: { required: 0, onTime: 70, failed: -25 },
    award: published(1_940_000_000, "JPY", "¥1.94 billion before tax, for CRD2 Phase I (Mar 2020 to Mar 2025)"),
    awardNote: "The real contract is finished. The board replays it as a training mission.",
    sources: [
      { label: "Astroscale: CRD2 Phase I completed, ¥1,940 million (Feb 2025)", url: "https://www.daiwair.co.jp/td_download.cgi?c=186A&i=2943665" },
      { label: "JAXA CRD2: project and target", url: "https://www.ard.jaxa.jp/eng/crd2/project/" },
      { label: "KeepTrack: Active debris removal missions in 2026", url: "https://keeptrack.space/deep-dive/active-debris-removal-scorecard" },
    ],
  },
  elsaM: {
    id: "elsaM",
    name: "ELSA-M removal of a prepared OneWeb satellite",
    client: "Eutelsat OneWeb, UK Space Agency, ESA",
    provider: "Astroscale UK",
    kind: "Capture and deorbit",
    mission: "remove",
    summary: "Dock with a OneWeb satellite that carries a docking plate and bring it down from 1,205 km. ELSA-M launches on Isar Aerospace's Spectrum in the fiscal year ending April 2028.",
    targetIds: ["44057"],
    rendezvous: 2,
    milestones: removeMilestones,
    opsDays: { approach: 30, capture: 14, deorbit: 20 },
    reputation: { required: 100, onTime: 110, failed: -40 },
    award: published(13_950_000, "EUR", "€13.95 million, the ELSA-M Phase 4 contract amount"),
    awardNote: "Most of the mission is privately funded, with the rest co-funded by the UK Space Agency through ESA and Eutelsat.",
    sources: [
      { label: "Astroscale: ELSA-M launch agreement with Isar Aerospace, Phase 4 €13.95M (Mar 2026)", url: "https://fs2.magicalir.net/tdnet/2026/186A/20260312580944.pdf" },
    ],
  },
  clearspace1: {
    id: "clearspace1",
    name: "ClearSpace-1 capture of PROBA-1",
    client: "ESA",
    provider: "ClearSpace and OHB",
    kind: "Capture and deorbit",
    mission: "remove",
    summary: "Capture ESA's own 94 kg PROBA-1 with robotic arms and bring it down. The mission was redesigned after debris hit its first target, and launch is now scheduled for 2030.",
    targetIds: ["26958"],
    rendezvous: 3,
    milestones: removeMilestones,
    opsDays: { approach: 45, capture: 20, deorbit: 25 },
    reputation: { required: 200, onTime: 160, failed: -60 },
    award: published(86_000_000, "EUR", "€86 million, ESA's 2020 service contract"),
    awardNote: "ESA signed this in Dec 2020 for the Vega adapter target. The mission later switched to PROBA-1.",
    sources: [
      { label: "ESA: ESA buys the world's first debris removal mission (Dec 2020)", url: "https://www.esa.int/fr/articles/about-us/who-we-are/member-states/switzerland-francais/l-esa-achete-a-une-start-up-la-premiere-mission-au-monde-d-enlevement-d-un-debris" },
      { label: "ESA: ClearSpace-1 ready to be built", url: "https://www.esa.int/ga/articles/about-us/directorates/operations/space-safety/clean-space/clearspace-1-ready-to-be-built" },
    ],
  },
  adrasJ2: {
    id: "adrasJ2",
    name: "ADRAS-J2 capture of the H-IIA stage",
    client: "JAXA",
    provider: "Astroscale Japan",
    kind: "Capture and deorbit",
    mission: "remove",
    summary: "Return to the 3-tonne H-IIA stage that ADRAS-J inspected, grab it with a robotic arm and bring it down. Nothing like it has flown. Launch is targeted for April 2027 to March 2028.",
    targetIds: ["33500"],
    rendezvous: 3,
    milestones: removeMilestones,
    opsDays: { approach: 50, capture: 25, deorbit: 30 },
    reputation: { required: 300, onTime: 250, failed: -90 },
    award: adrasJ2,
    awardNote: "Astroscale reported ¥12.0 billion before tax. JAXA's price including tax is ¥13.2 billion.",
    sources: [
      { label: "Astroscale: CRD2 Phase II, about ¥13.2 billion with tax (Aug 2024)", url: "https://www.astroscale.com/en/news/astroscale-japan-secures-contract-for-phase-ii-of-jaxas-commercial-removal" },
      { label: "Astroscale filing: ¥12,000 million before tax, through Mar 2029", url: "https://www2.jpx.co.jp/disc/186A0/140120240819573350.pdf" },
      { label: "Astroscale: Isar Aerospace to launch ADRAS-J2 (Sep 2026)", url: "https://www.astroscale.com/en/news/astroscale-japan-selects-isar-aerospace-to-launch-adras-j2" },
    ],
  },
  ukAdr: {
    id: "ukAdr",
    name: "UK ADR: two defunct satellites in one flight",
    client: "UK Space Agency",
    provider: "ClearSpace Today",
    kind: "Multi-target removal",
    mission: "remove",
    summary: "Capture and bring down two defunct UK-licensed satellites in congested low orbit with one servicer. The agency signed this on 26 Oct 2026.",
    targetIds: ["28060", "5917"],
    rendezvous: 3,
    milestones: removeMilestones,
    opsDays: { approach: 40, capture: 22, deorbit: 25 },
    reputation: { required: 400, onTime: 260, failed: -95 },
    award: published(61_341_564, "GBP", "£61,341,564 before VAT, signed 26 Oct 2026"),
    awardNote: "The agency hasn't named the two satellites. The game uses SERVIS-1 and Meteor 1-11 from the catalog as stand-ins.",
    sources: [
      { label: "UK Find a Tender: ADR Phase 3 contract to ClearSpace Today", url: "https://www.find-tender.service.gov.uk/Notice/110631-2026/PDF" },
    ],
  },
  cz2c: {
    id: "cz2c",
    name: "Remove a Long March 2C stage (Top 50 list)",
    client: "No client yet",
    provider: "Any servicer",
    kind: "Capture and deorbit",
    mission: "remove",
    summary: "A 4-tonne stage on the 2025 Top 50 list, in the same band as Envisat. No agency has bought its removal, so the price is the game's.",
    targetIds: ["39203"],
    rendezvous: 3,
    milestones: removeMilestones,
    opsDays: { approach: 50, capture: 25, deorbit: 30 },
    reputation: { required: 350, onTime: 280, failed: -100 },
    award: scaledFromAdrasJ2(4000),
    awardNote: "No contract exists. The game prices it from the real ADRAS-J2 award.",
    sources: [{ label: "McKnight et al., 2025 Top 50 removal list", url: "https://conference.sdo.esoc.esa.int/proceedings/sdc9/paper/4/SDC9-paper4.pdf" }],
  },
  envisat: {
    id: "envisat",
    name: "Remove Envisat",
    client: "No client yet",
    provider: "Any servicer",
    kind: "Capture and deorbit",
    mission: "remove",
    summary: "The 8.2-tonne Envisat is number two on the 2025 Top 50 list and tumbles near 770 km. Nobody has bought its removal, so the price is the game's.",
    targetIds: ["27386"],
    rendezvous: 4,
    milestones: removeMilestones,
    opsDays: { approach: 60, capture: 30, deorbit: 35 },
    reputation: { required: 450, onTime: 320, failed: -110 },
    award: scaledFromAdrasJ2(8211),
    awardNote: "No contract exists. The game prices it from the real ADRAS-J2 award.",
    sources: [{ label: "McKnight et al., 2025 Top 50 removal list", url: "https://conference.sdo.esoc.esa.int/proceedings/sdc9/paper/4/SDC9-paper4.pdf" }],
  },
  sl16: {
    id: "sl16",
    name: "Remove the top-ranked SL-16 stage",
    client: "No client yet",
    provider: "Any servicer",
    kind: "Capture and deorbit",
    mission: "remove",
    summary: "A 9-tonne Zenit-2 stage that tops the 2025 Top 50 list at 851 km. Removing it is the biggest single cut to collision risk on the list. The price is the game's.",
    targetIds: ["28353"],
    rendezvous: 4,
    milestones: removeMilestones,
    opsDays: { approach: 60, capture: 30, deorbit: 40 },
    reputation: { required: 500, onTime: 350, failed: -120 },
    award: scaledFromAdrasJ2(9000),
    awardNote: "No contract exists. The game prices it from the real ADRAS-J2 award.",
    sources: [{ label: "McKnight et al., 2025 Top 50 removal list", url: "https://conference.sdo.esoc.esa.int/proceedings/sdc9/paper/4/SDC9-paper4.pdf" }],
  },
};

export const cleanupList = Object.values(cleanupContracts);
export const getCleanupContract = id => cleanupContracts[id] ?? null;
