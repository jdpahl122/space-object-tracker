export const contracts = {
  stormwatch: {
    name: "Stormwatch",
    summary: "Deliver two weather CubeSats through a moving deployment gate in the crowded 550 km shell.",
    siteId: "capeCanaveral",
    vehicleId: "kestrel1",
    payloadCount: 2,
    altitudeKm: 550,
    inclinationDegrees: 53,
    launchWindow: { opensHour: 20, minutes: 240, halfWidthMinutes: 3 },
    deadlineMinutes: 280,
    priorityDeadlineMinutes: 265,
    baseAward: 5000,
    onTimeBonus: 500,
    priorityBonus: 1200,
    launchCost: 2500,
    reputationXp: { onTime: 100, late: 65, failed: -35 },
    brief: {
      inspiration: "Stormwatch is a fictional contract inspired by NASA’s award for launching storm-monitoring CubeSats.",
      sourceLabel: "Read the NASA TROPICS award ↗",
      sourceUrl: "https://www.nasa.gov/news-release/nasa-awards-launch-services-task-order-for-tropics-cubesats-mission/",
    },
  },
};
