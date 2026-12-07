// Real objects the cleanup contracts point at. Keyed by NORAD catalog number.
//
//   massKg        published mass, or null when no public figure exists
//   prepared      true when the object carries a docking plate or similar interface for servicing
//   tumble        0 (stable) to 1 (fast spin). A game rating: tumble rates of most derelicts aren't public.
//   fallback      mean altitude, perigee, apogee and inclination from CelesTrak on 6 Dec 2026. The game uses the live
//                 catalog's orbit when it can load it and falls back to these numbers otherwise.
//   priority      rank on the 2025 "Top 50" removal list (McKnight et al., LeoLabs), after the 700 kg / 700 km filter
//   standIn       the real contract doesn't name its target, so the game picks a real catalog object to stand in
//
// Every id here is added to the pipeline's feeds so it reaches the catalog even if the object isn't in a CelesTrak
// group the pipeline already pulls.

const mcknight = { label: "McKnight et al., 2025 Top 50 list for active debris removal (ESA Space Debris Conference)", url: "https://conference.sdo.esoc.esa.int/proceedings/sdc9/paper/4/SDC9-paper4.pdf" };

export const targets = {
  33500: {
    id: "33500", name: "H-2A R/B", longName: "H-IIA upper stage from the 2009 GOSAT launch",
    massKg: 3000, prepared: false, tumble: 0.35, sizeNote: "About 11 m long and 4 m across.",
    fallback: { meanKm: 564, perigeeKm: 544, apogeeKm: 584, inclinationDegrees: 98.21 },
    note: "JAXA picked it because it is Japanese, has stayed in low orbit for a long time, and sits near 600 km.",
    sources: [{ label: "JAXA CRD2: target space debris", url: "https://www.ard.jaxa.jp/eng/crd2/project/" }],
  },
  26958: {
    id: "26958", name: "PROBA-1", longName: "ESA's PROBA-1 technology satellite (2001)",
    massKg: 94, prepared: false, tumble: 0.3, sizeNote: "Under 1 m³ with no appendages.",
    fallback: { meanKm: 549, perigeeKm: 513, apogeeKm: 586, inclinationDegrees: 97.96 },
    note: "ClearSpace-1 switched to this satellite after debris hit its original target, a Vega adapter, in 2023.",
    sources: [{ label: "ESA: ClearSpace-1 ready to be built", url: "https://www.esa.int/ga/articles/about-us/directorates/operations/space-safety/clean-space/clearspace-1-ready-to-be-built" }],
  },
  44057: {
    id: "44057", name: "ONEWEB-0012", longName: "A first-generation OneWeb satellite",
    massKg: 150, prepared: true, tumble: 0.05, sizeNote: "Carries a docking plate for end-of-life removal.",
    fallback: { meanKm: 1205, perigeeKm: 1204, apogeeKm: 1206, inclinationDegrees: 87.92 },
    standIn: true,
    note: "ELSA-M will remove OneWeb satellites that carry a docking plate. The game picks this one.",
    sources: [{ label: "Astroscale: ELSA-M launch contract with Isar Aerospace (Mar 2026)", url: "https://fs2.magicalir.net/tdnet/2026/186A/20260312580944.pdf" }],
  },
  6127: {
    id: "6127", name: "DELTA 1 R/B", longName: "Delta stage from the 1972 Landsat 1 launch",
    massKg: null, prepared: false, tumble: 0.2,
    fallback: { meanKm: 612, perigeeKm: 553, apogeeKm: 671, inclinationDegrees: 98.44 },
    standIn: true,
    note: "NASA hasn't named the SSPICY targets. The game picks a U.S. rocket stage in a sun-synchronous orbit. Its mass isn't published, and inspection doesn't need it.",
    sources: [{ label: "NASA: SSPICY mission to demonstrate in-space inspection", url: "https://www.nasa.gov/centers-and-facilities/ames/nasas-sspicy-mission-to-demonstrate-in-space-inspection-technologies/" }],
  },
  1433: {
    id: "1433", name: "DELTA 1 R/B", longName: "Delta stage launched on 2 Jul 1965",
    massKg: null, prepared: false, tumble: 0.2,
    fallback: { meanKm: 691, perigeeKm: 663, apogeeKm: 719, inclinationDegrees: 98.59 },
    standIn: true,
    note: "NASA hasn't named the SSPICY targets. The game picks a second U.S. rocket stage in a nearby orbit.",
    sources: [{ label: "NASA: SSPICY mission to demonstrate in-space inspection", url: "https://www.nasa.gov/centers-and-facilities/ames/nasas-sspicy-mission-to-demonstrate-in-space-inspection-technologies/" }],
  },
  27386: {
    id: "27386", name: "ENVISAT", longName: "ESA's Envisat Earth-observation satellite (2002)",
    massKg: 8211, prepared: false, tumble: 0.7, priority: 2,
    fallback: { meanKm: 769, perigeeKm: 768, apogeeKm: 769, inclinationDegrees: 98.41 },
    note: "The biggest derelict in low orbit, sitting in one of the busiest bands.",
    sources: [mcknight],
  },
  28353: {
    id: "28353", name: "SL-16 R/B", longName: "Zenit-2 upper stage (2004)",
    massKg: 9000, prepared: false, tumble: 0.4, priority: 1,
    fallback: { meanKm: 851, perigeeKm: 846, apogeeKm: 855, inclinationDegrees: 71.0 },
    note: "Number one on the 2025 Top 50 list. SL-16 stages dominate it.",
    sources: [mcknight],
  },
  39203: {
    id: "39203", name: "CZ-2C R/B", longName: "Long March 2C upper stage (2013)",
    massKg: 4000, prepared: false, tumble: 0.4, priority: 6,
    fallback: { meanKm: 710, perigeeKm: 675, apogeeKm: 745, inclinationDegrees: 98.28 },
    note: "A sun-synchronous stage, in the same band as Envisat.",
    sources: [mcknight],
  },
  28060: {
    id: "28060", name: "SERVIS 1", longName: "Japanese SERVIS-1 satellite (2003)",
    massKg: 840, prepared: false, tumble: 0.3, priority: 10,
    fallback: { meanKm: 999, perigeeKm: 983, apogeeKm: 1015, inclinationDegrees: 99.51 },
    standIn: true,
    note: "The UK hasn't named its two defunct satellites. The game uses this one as a stand-in.",
    sources: [mcknight],
  },
  5917: {
    id: "5917", name: "METEOR 1-11", longName: "Soviet Meteor 1-11 weather satellite (1972)",
    massKg: 1200, prepared: false, tumble: 0.45, priority: 8,
    fallback: { meanKm: 869, perigeeKm: 829, apogeeKm: 909, inclinationDegrees: 81.23 },
    standIn: true,
    note: "The UK hasn't named its two defunct satellites. The game uses this one as a stand-in.",
    sources: [mcknight],
  },
  7727: { id: "7727", name: "COSMOS 724", massKg: 3769, prepared: false, tumble: 0.4, priority: 3,
    fallback: { meanKm: 904, perigeeKm: 867, apogeeKm: 941, inclinationDegrees: 65.59 }, sources: [mcknight] },
  19120: { id: "19120", name: "SL-16 R/B", massKg: 9000, prepared: false, tumble: 0.4, priority: 4,
    fallback: { meanKm: 834, perigeeKm: 816, apogeeKm: 851, inclinationDegrees: 71.01 }, sources: [mcknight] },
  24279: { id: "24279", name: "H-2 R/B", massKg: 2700, prepared: false, tumble: 0.4, priority: 5,
    fallback: { meanKm: 1089, perigeeKm: 865, apogeeKm: 1312, inclinationDegrees: 98.77 }, sources: [mcknight] },
  22565: { id: "22565", name: "COSMOS 2237", massKg: 3200, prepared: false, tumble: 0.4, priority: 7,
    fallback: { meanKm: 858, perigeeKm: 855, apogeeKm: 862, inclinationDegrees: 70.77 }, sources: [mcknight] },
  16292: { id: "16292", name: "SL-8 R/B", massKg: 1435, prepared: false, tumble: 0.4, priority: 9,
    fallback: { meanKm: 981, perigeeKm: 958, apogeeKm: 1004, inclinationDegrees: 82.93 }, sources: [mcknight] },
};

export const targetIds = Object.keys(targets);
