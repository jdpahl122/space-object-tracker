// Launch vehicles. Cost and reliability inputs are estimates built from public figures, each with a source.
//
//   costUsd         what one launch costs the operator (the game's cost of flying this vehicle)
//   failureRate     chance the vehicle fails to deliver its payload to orbit on one launch
//   expendExtraUsd  added cost when the booster is not recovered (reusable vehicles only)
//
// The player always flies the real vehicle named in the contract. Neutron has not flown yet. The game flies it
// as an early-flight vehicle, using the historical failure rate for launches 2 to 5 of a new rocket family.

export const vehicles = {
  falcon9: {
    name: "Falcon 9",
    provider: "SpaceX",
    reusable: true,
    costUsd: 21_500_000,
    costBasis: "Midpoint of the $15M to $28M range. Musk put the best-case marginal cost at $15M, and a SpaceX director said it costs $28M to launch with everything.",
    expendExtraUsd: 37_000_000,
    expendBasis: "A new booster, about 60% of a new Falcon 9's cost (CNBC reported about $37M).",
    failureRate: 4 / 708,
    shortRecord: "704 of 708 launches succeeded",
    recordNote: "704 of 708 launches succeeded, with 3 failures and 1 partial failure (0.56% loss rate), as of Dec 2026.",
    sources: [
      { label: "Musk and SpaceX on Falcon 9 cost: $15M marginal, $28M with everything (Inverse)", url: "https://www.inverse.com/innovation/spacex-elon-musk-falcon-9-economics" },
      { label: "Falcon 9 launch record, 704 of 708 (Space Launch Hub)", url: "https://spacelaunchhub.com/rockets/families/falcon-9" },
    ],
  },
  electron: {
    name: "Electron",
    provider: "Rocket Lab",
    reusable: false,
    costUsd: 4_900_000,
    costBasis: "Rocket Lab's reported cost per Electron launch over the first nine months of 2026 (10-Q).",
    failureRate: 4 / 100,
    shortRecord: "96 of 100 launches succeeded",
    recordNote: "96 of 100 launches succeeded as of Nov 2026.",
    sources: [
      { label: "Electron cost per launch, $4.9M (via Orbit Alpha)", url: "https://www.orbitalpha.cloud/articles/is-rocket-lab-raising-electron-prices" },
    ],
  },
  neutron: {
    name: "Neutron",
    provider: "Rocket Lab",
    reusable: true,
    unflown: true,
    costUsd: 35_000_000,
    costBasis: "Rocket Lab targets a 50% gross margin, which implies about $35M of direct cost at the $70M base price.",
    expendExtraUsd: 24_500_000,
    expendBasis: "Peter Beck says about 70% of Neutron's cost is in the reusable first stage. Expending it costs 70% of $35M.",
    failureRate: 0.28,
    recordNote: "No flights yet. New rocket families fail 28% of the time on launches 2 to 5, and 48% on the first launch.",
    sources: [
      { label: "Peter Beck: $70M price, 50% gross margin, 70% of cost in the first stage (Nov 2026)", url: "https://ceointerviews.ai/interview/3330736/" },
      { label: "Failure rate by launch number for new rockets (GCAT study, Zenodo)", url: "https://doi.org/10.5281/zenodo.24376472" },
    ],
  },
};
