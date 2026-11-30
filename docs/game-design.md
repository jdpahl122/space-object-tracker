# Orbital Atlas: Mission Control — Game Design

Status: draft for review. Stormwatch has a launch-site picker, catalog-based traffic screening, and a timed deployment. Players can choose a site, change their parking-orbit coast and avoidance burn, and fly the resulting route.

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

Stormwatch uses northbound plane crossings and a three-minute game tolerance on either side of each crossing. Cape Canaveral and Kourou get distinct UTC windows and separate deployment slots in the same 53° plane. Andøya's latitude puts that plane out of direct reach. Approximate site coordinates come from the launch-site listings. [NASA's Cape Canaveral listing](https://nssdc.gsfc.nasa.gov/spacewarn/spx613.html) · [ESA's Kourou listing](https://nebula.esa.int/sites/default/files/neb_study/123/C11183ExS.pdf) · [Andøya Space](https://andoyaspace.no/spaceport/)

**Choosing several bases** is a portfolio decision. More bases means more reachable orbits and more cadence, but more fixed cost.

## 4. Contracts

A contract board offers three to five options per cycle. Players can't take them all, because pads, vehicles and cash are limited.

| Type | Example | Notes |
| --- | --- | --- |
| Constellation deploy | Stormwatch weather CubeSats | Bonus for early delivery |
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

1. **Stormwatch** (tutorial): one base, one vehicle, one contract, the 550 km shell.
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

1. **Data-driven refactor (complete):** Stormwatch loads its contract, launch site, and vehicle from data files.
2. **Base picker (complete):** choose a site for Stormwatch, see its plane access and UTC window, and screen a route from the selected pad.
3. **Conjunction screening (Stormwatch prototype):** a worker screens a simplified flight path against propagated catalog orbits. The exercise adds three simulated encounters and uses a generated training catalog when no snapshot is available. Impact odds and the moving deployment gate are game mechanics.
4. **Contract board:** four to five contract types, single player, with economy v1.
5. **Accounts and server resolution:** auth, callable mission resolution, pinned snapshots.
6. **Shared world:** player debris layer, shell health, sustainability score.
7. **Competition:** bidding, leaderboards, seasons, daily challenge.

## 13. Open questions

- Should a player's debris persist across seasons, or reset with the season?
- How much of the economy should be tuned for fun versus kept faithful to real numbers?
- How should the game treat real-world operators' objects (for example Starlink) in collision events? A collision with a real object is fiction, so it needs a clear in-game framing.
- Should there be a moderation or reporting path for abusive play, such as deliberate debris dumping?
- Do we want asynchronous competition only, or live head-to-head sessions later?
