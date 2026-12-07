# Orbital Atlas: Mission Control — Game Design

Status: draft for review. A contract board offers four real launch deals. Each one flies its own orbit, site and vehicle through catalog-based traffic screening and a timed deployment. Players choose testing, booster recovery and insurance, then respond to in-flight anomalies. A small economy tracks cash and reputation in the browser.

## 1. Pitch

You run a small launch-services company in a sky that is already crowded. About 21,000 tracked objects are in Earth orbit, including roughly 11,000 Starlinks near 550 km. Every launch you fly makes that sky a little more dangerous, and so does every launch other players fly. You choose where to build, which contracts to take, and how much risk and debris you are willing to leave behind to win them.

Three pillars:

1. **The real sky is the opponent.** Clearance, conjunctions and shell crowding come from the actual catalog, propagated with SGP4 in the browser.
2. **Real-world economics.** Prices, costs, insurance and regulation follow real-world magnitudes, so margins are tight and choices cost something.
3. **Shared consequences.** Players share one orbital environment. Debris you create appears in other players' skies, and removing debris helps everyone.

## 2. Player fantasy and loop

**Session loop (about 10 minutes):**

1. **Hub:** review cash, bases, fleet, reputation and the sky's health.
2. **Contract board:** choose among offered contracts, or bid for them.
3. **Plan:** pick a base, vehicle, orbit, launch window and disposal plan. The game shows a real conjunction screen.
4. **Launch and fly:** T-minus, weather and range holds, ascent, deployment.
5. **Events:** conjunction alerts, anomalies, maneuver decisions. Each decision costs fuel, time or money.
6. **Debrief:** profit and loss, reputation, debris created, leaderboard movement.

**Campaign loop (many sessions):** grow from one base and a small vehicle to a multi-site operator. Each chapter unlocks bigger markets and brings tougher rules.

## 3. Homebases

Players start with one base and can add more as they earn money. They choose from real launch sites.

| Site | Latitude | Strength | Trade-off |
| --- | --- | --- | --- |
| Cape Canaveral, US | 28.5°N | Mid-inclination LEO, GTO, ISS | Busy range, weather scrubs |
| Vandenberg, US | 34.7°N | Polar and sun-synchronous orbits | Limited eastward launches |
| Wallops, US | 37.9°N | Cheap, small vehicles | Few orbits reachable |
| Kourou, FR | 5.2°N | Equatorial, GEO | Remote, supply cost |
| Sriharikota, IN | 13.7°N | Low-cost customers | Range schedule limits |
| Mahia, NZ | 39.3°S | Small-launch cadence | Small vehicles only |
| Andøya, NO | 69°N | High-latitude polar | Winter weather |
| Taiyuan / Baikonur | 38.8°N / 45.9°N | Specific markets | Political and market access limits |

Rules the code can compute honestly:

- A direct launch can reach inclinations from the site's absolute latitude to 180° minus that latitude. Orbits outside that range require a plane change.
- Eastward launches get Earth-rotation help, which saves fuel. Equatorial sites benefit most.
- The launch window opens when the site rotates under the target orbital plane. Compute it from the target RAAN and `satellite.gstime`, so windows are real and different for each site.
- Each base has pads (limited launches per period), upkeep, a weather model and a range-congestion model.

Every contract uses northbound plane crossings and a three-minute game tolerance on either side of each crossing. The plane is anchored to the contract's primary site, and any other site the real vehicle uses gets its own UTC window, which can fall on the next day. Approximate site coordinates come from the launch-site listings. [NASA's Cape Canaveral listing](https://nssdc.gsfc.nasa.gov/spacewarn/spx613.html) · [ESA's Kourou listing](https://nebula.esa.int/sites/default/files/neb_study/123/C11183ExS.pdf) · [Andøya Space](https://andoyaspace.no/spaceport/)

**Choosing several bases** is a portfolio decision. More bases means more reachable orbits and more cadence, but more fixed cost.

## 4. Contracts

A contract board offers three to five options per cycle. Players can't take them all, because pads, vehicles and cash are limited.

| Type | Example | Notes |
| --- | --- | --- |
| Constellation deploy | ICEYE on Neutron, Synspective on Electron | Real orbit, real vehicle |
| Rideshare | Small payload on a shared launch | Cheap, you don't choose the orbit |
| Debris inspection / removal | Real objects such as Fengyun-1C debris | Pays well and improves the shared sky |
| Station resupply | ISS / CSS docking | Hard deadline, high reliability needed |
| GEO delivery | Comms satellite | High payout, needs the right base and vehicle |
| Conjunction consulting | Screen a customer's orbit | Low risk, builds reputation |
| Replacement launch | A competitor failed | Rush job, premium pay |

Each contract has: client, payout, bonus structure, deadline, target orbit, risk level, crowding level and required capabilities.

**Bidding and competition:** high-value contracts can be contested. Players submit a bid (price and promised date). The client chooses by a weighted score of price, schedule and past reliability. Ties break by reputation.

## 5. The crowded sky

### 5.1 Conjunction screening
At plan time, propagate the ascent trajectory and deployed orbit against the catalog snapshot. Prefilter by altitude shell and inclination, so the browser doesn't check 21,000 objects at every step. Run it in a web worker. The alert names a real object, for example "STARLINK-xxxx, miss distance 1.2 km at T+18 min."

### 5.2 Shell density view
Show object counts by altitude band, so players can look for gaps. Define a crowding index per shell as objects per unit volume, weighted by relative velocity.

### 5.3 Decisions during a mission
- **Avoidance burn:** costs fuel (money and lifespan), keeps the schedule.
- **Hold deployment:** costs delay and bonus, widens clearance.
- **Accept the risk:** saves money, may cause a collision.

### 5.4 Consequences
- Near miss: reputation loss with the affected owner.
- Collision: payload loss, insurance claim, and new debris in the shared environment (see section 7).
- A very crowded shell raises insurance premiums for everyone who flies there.

## 6. Real-world economics

All figures below are order-of-magnitude placeholders. **Verify them against current public sources before shipping**, and keep them in a single config file so they are easy to tune.

| Area | Model |
| --- | --- |
| Launch price | Dollars per kilogram to LEO by vehicle class: small launchers cost several times more per kg than rideshare on large vehicles |
| Contract pricing | Anchored to real award sizes, such as NASA TROPICS (already linked in the prototype), CLPS and commercial resupply |
| Insurance | Premium as a percentage of insured value, rising with shell crowding, vehicle record and your reputation |
| Operating cost | Base upkeep, staff, range fees, propellant |
| Capital | Optional loans with interest, so growth carries financial risk |
| Market events | Demand shifts, such as constellation ramp-ups, new competitors and customer budget cuts |
| Regulation | End-of-life disposal rules (for example the FCC five-year deorbit rule). Non-compliance means fines and higher premiums |
| Disposal trade-off | Deorbiting a stage costs fuel and payload margin. Leaving it in orbit saves money and creates debris |

Design intent: a player who ignores disposal makes more money in the short term and pays for it through higher premiums and a worse shared sky.

## 7. Shared debris from player actions

This is the system that makes the world shared.

**Sources of new debris:**
- Spent upper stages left in orbit.
- Payloads that fail to deploy or die early.
- Collisions between objects, with fragment count scaled to mass and relative velocity (a simplified breakup model).
- Abandoned satellites at end of life.

**How it appears in the sky:**
- Each debris source becomes a synthetic orbital-element record (OMM-compatible fields: epoch, mean motion, eccentricity, inclination, and so on).
- Records are published as a separate "player objects" layer next to the real snapshot, so real data and game data are never mixed up. The UI labels them clearly.
- A simple altitude-based lifetime model gives each object a decay date, after which it is removed. Low orbits clean themselves up faster than high ones.

**Why it matters:** other players' conjunction screens include your debris. A player who dumps stages into the 550 km shell makes everyone's contracts there riskier.

**Cooperative and competitive layers:**
- **Sustainability score** per player (debris created versus removed), shown on the leaderboard.
- **Removal bounties:** a share of fines and insurance premiums funds public debris-removal contracts that any player can take.
- **Shell health:** a shared meter per altitude band. A badly degraded shell raises costs for everyone.

## 8. Campaign

A story arc in chapters. Each one introduces a mechanic and a new market:

1. **First flights:** a rideshare and an Electron launch, with no reputation required.
2. **Second base:** choose between a polar and an equatorial site.
3. **Rideshare and risk:** insurance and the first conjunction decisions.
4. **Disposal rules:** regulation arrives and the sky gets crowded.
5. **Cleanup:** debris removal contracts and the sustainability score.
6. **Open market:** competitive bidding against other players.

## 9. Leaderboards and competition

- **Boards:** net worth, reputation, on-time delivery rate, sustainability score, and a combined season rank.
- **Seasons:** a fixed length (for example 30 days), with a reset of rankings but not of the campaign.
- **Contested contracts:** head-to-head bids (section 4).
- **Daily challenge:** one shared contract per UTC day, with the same snapshot for everyone and a ranking by profit.
- **Fairness:** every mission resolves against a pinned snapshot ID, so results are reproducible and comparable.

## 10. Architecture

The current app is read-only: Hosting serves the globe and Functions publish a catalog snapshot. Browser access to Firestore and Storage is denied by the rules. A shared game needs more.

| Piece | Approach |
| --- | --- |
| Identity | Firebase Authentication (anonymous first, upgrade to a real account for leaderboards) |
| Player state | Firestore: player, bases, fleet, cash, reputation |
| Authoritative resolution | A callable Cloud Function recomputes each mission from the submitted plan, the pinned snapshot and a deterministic seed. The client simulation is advisory only. This prevents cheating on leaderboards |
| Shared world | Firestore `world/` documents: player objects, shell health, bounty pool. A scheduled function merges new debris and expires decayed objects |
| Snapshot pinning | Each mission records the `catalog/current` snapshot ID it was screened against |
| Leaderboards | Aggregated by a scheduled function, not written by clients |
| Security rules | Clients read only their own state and public leaderboards, and write nothing directly |
| Local development | Everything runs in the emulator, as the catalog does today |
| Performance | Conjunction screening in a web worker with shell prefiltering |

Constraints to plan around:
- The catalog refreshes about every two hours, so contracts need a stable sky version.
- Player-created debris needs its own moderation and size limits, so a few players can't flood the sky.
- Cloud Functions need a Blaze project (already required for deployment).

## 11. Immersion

- Game time is the real UTC clock, and objects come from real element epochs.
- Short mission-control radio lines, a T-minus countdown, and weather and range holds.
- Real SATCAT names and owners in alerts.
- Clients with names, personalities and trust that grows or falls.
- A before-and-after globe view showing your deployment and nearby traffic.
- Reduced-motion and keyboard support, matching the existing prototype.

## 12. Milestones

1. **Data-driven refactor (complete):** contracts, launch sites and vehicles load from data files.
2. **Base picker (complete):** choose a site, see its plane access and UTC window, and screen a route from the selected pad.
3. **Conjunction screening (complete):** a worker screens a simplified flight path against propagated catalog orbits. The exercise adds three simulated encounters and uses a generated training catalog when no snapshot is available. Impact odds and the moving deployment gate are game mechanics.
4. **Contract board (complete):** four real contracts, single player, with economy v1 (see section 12a).
5. **Accounts and server resolution:** auth, callable mission resolution, pinned snapshots.
6. **Shared world:** player debris layer, shell health, sustainability score.
7. **Competition:** bidding, leaderboards, seasons, daily challenge.

### 12a. Contract board, economy and risk model

**Contracts** are real deals. Each carries its sources and a basis label: *published* (the client or provider states the figure) or *estimate* (a press report, not a contract price). The board lists contracts that have a public price. Contracts without one are listed separately as not priced.

| Contract | Award | Vehicle | Site |
| --- | --- | --- | --- |
| Transporter rideshare, 50 kg | $350k (published, 2026 rate) | Falcon 9 | Vandenberg |
| Synspective StriX | $8.5M (press estimate) | Electron | Mahia or Wallops |
| JPSS-4 | $112.7M (published, firm fixed price) | Falcon 9 | Vandenberg |
| ICEYE on Neutron | $70M (Rocket Lab's published base price) | Neutron | Wallops |

**Costs** are estimates with sources: Falcon 9 about $21.5M (the midpoint of the $15M to $28M range), Electron $4.9M (Rocket Lab's reported cost per launch), Neutron about $35M (a 50% gross margin at a $70M price), and a rideshare share of $215k. JPSS-4 adds $38.7M of NASA-specific mission assurance and services, the gap between the award and Falcon 9's $74M list price.

**Economy:** costs are paid on every flight, the award is paid on delivery, and cash and reputation persist in the browser. A career starts with $30M. Reputation gates the harder contracts. A sandbox start unlocks everything.

**Player decisions** (locked at liftoff): launch site and time, test campaign (minimal, standard, extended), booster recovery or expend (reusable vehicles only), and insurance (none, half, full). In flight: parking coast, avoidance burn, and a response to any anomaly.

**Risk model:**
- *Vehicle record (sourced):* Falcon 9 0.56% (704 of 708), Electron 4% (96 of 100), Neutron 28%. Neutron has never flown, and new rocket families fail 28% of the time on launches 2 to 5.
- *Complexity (game assumption):* a multiplier from orbit energy, the sun-synchronous plane, extra payloads, a shared manifest and spacecraft complexity. It scales the vehicle rate, the insertion risk and the deployment risk. JPSS-4 is the most complex.
- *Testing, recovery and coast (game assumption):* minimal testing raises every failure rate by 50%, extended testing cuts it by 30%, expending the booster cuts insertion risk by 30%, and each parking minute adds 1.5% to the insertion risk.
- *Anomalies (game assumption):* about 30% of flights times the complexity and testing factors. Each anomaly (guidance drift, thrust deficit, payload fault) offers a cheap-and-risky or costly-and-safer response.
- *Insurance (sourced):* premiums run about 10% of contract value for a proven vehicle and 18% for a new one, scaled up for complexity. It pays on a launch failure and never on a missed gate.
- *Luck:* every roll is seeded by the flight, never by the player's choices. Changing a choice moves the probability a roll is compared with, so replanning can't re-roll luck.

### 12b. Congestion and debris cleanup

**Congestion (measured from the live catalog).** The sky is cut into 36 shells, each 50 km tall, from 200 to 2,000 km. Each object is sampled at 32 equal-time points around its orbit and each sample counts 1/32 in the shell it falls in, so an elliptical orbit counts in every shell it crosses. Density is the count divided by the shell's volume. The atlas has a *Congestion* view: a panel of shells, the points colored by shell density, and a selected shell isolated on the globe. On 6 Dec 2026 the 450–500 km shell holds about 9,800 objects and the three busiest shells hold 62% of everything below 2,000 km.

**Congestion in the game (assumption).** A reference density of 3.0e-9 objects per km³ (the median populated shell) is the break-even point. A shell's collision multiplier is `1 + 0.3 · log2(density / reference)`, clamped to 1 through 3, and the insurance premium multiplier is `1 + 0.5 · (collision − 1)`. Launch contracts apply the multiplier to close-pass odds and premiums. Cleanup missions apply it to the daily conjunction chance and the premium. Nothing else changes with congestion.

**Cleanup contracts.** Nine contracts, from real awards where they exist: SSPICY ($15M for up to four objects, so the game pays $7.5M for two), ADRAS-J (¥1.94B), ELSA-M (€13.95M), ClearSpace-1 (€86M), ADRAS-J2 (¥12.0B), the UK ADR missions (£61.34M for two objects) and three with no public price (a Long March 2C stage, Envisat and the top-ranked SL-16), which carry a *game estimate* labeled as such: the ADRAS-J2 award scaled by the square root of the mass ratio. Foreign currencies convert at the ECB rates of 4 Dec 2026. Targets are real catalog objects. Where a contract doesn't name its target (SSPICY, ELSA-M, the UK ADR pair) the game picks a real object and marks it *stand-in*. Orbits come from the live catalog snapshot, with the 6 Dec 2026 values built in as a fallback. The pipeline pulls each target by NORAD id so it is always in the snapshot.

**Capabilities (assumption, with sourced difficulty order).** A company owns four capabilities, each bought in levels with cash and reputation: *maneuvering* (delta-v), *rendezvous* (how close it can fly), *capture* (what it can grab) and *reentry* (what it can bring down). It starts able to fly out and look: maneuvering 1 and rendezvous 1, with no capture or reentry. Research costs run from $2M to $70M per level. The order follows what has actually flown: inspection first (ADRAS-J, SSPICY), docking with a prepared satellite next (ELSA-d), unprepared capture last (ClearSpace-1 and ADRAS-J2, not yet flown).

**The servicer.** Each flight builds a servicer from the levels owned: a 60 kg bus plus the mass and build cost of every level, so a better-equipped company flies a heavier, costlier craft and pays operations costs that grow with its capabilities. Extra gear (a propellant tank, spare capture gear, long-range cameras) is fitted per flight. Launch is a Falcon 9 rideshare ($350k for 50 kg plus $7k per kilogram, SpaceX's published price), an Electron ($4.9M) or a dedicated Falcon 9 ($21.5M). Delta-v is computed with Hohmann transfers and plane changes, plus a 15% margin. Needs are derived: capture level from the target's mass and docking plate, reentry level from the stack mass and altitude, maneuvering level from the delta-v.

**Mission risk.** A mission is a chain of stages (launch, commissioning, a far and close approach for each target, a survey or capture, a conjunction check in the target's shell, and for removal a deorbit burn). Base risks are assumptions: 2.5% commissioning, 3% far approach, 6% close approach, 2% survey, 8% prepared or 20% unprepared capture, 3% deorbit. Tumble, target mass, approach style (direct, standard, cautious), test campaign, extra gear and any capability margin over the need move them. An anomaly (thruster, sensor, arm) strikes about 30% of missions times the complexity, and asks for a response. Rolls are seeded by the mission, so changing a choice never re-rolls luck. Awards pay in milestones (reach 20–40%, capture 35%, bring down 45%), so a mission that fails late still earns what it reached. Insurance pays its coverage times the unpaid share. A removed object is recorded in the company, and a collision costs 30 extra reputation.

## 13. Open questions

- Should a player's debris persist across seasons, or reset with the season?
- How much of the economy should be tuned for fun versus kept faithful to real numbers?
- How should the game treat real-world operators' objects (for example Starlink) in collision events? A collision with a real object is fiction, so it needs a clear in-game framing.
- Should there be a moderation or reporting path for abusive play, such as deliberate debris dumping?
- Do we want asynchronous competition only, or live head-to-head sessions later?
