# Economy design

Goal: Mumbai-like prices, a clear rags-to-riches curve, and money that always has somewhere
meaningful to go. Scaled for play time (decision: "Scaled for the game").

## Time scale
- 1 game day = 48 real minutes. A 1.5-hour session is about **2 game days**.
- Two weeks of play (1–2 h/day) is about **25–30 game days**; the full story is about **100 game days**
  (6–8 weeks).

## Income curve (target net income per game day, per player)

| Stage | Story | Typical income/day | Sources |
|---|---|---|---|
| Struggle | Prologue–Act 1 (Days 1–14) | ₹1,500–3,500 | delivery, stall, freelance gigs, office clerk |
| Hustle | Act 2 (Days 15–35) | ₹3,500–8,000 | job levels, food cart / studio (business v1), side gigs |
| Fall | Act 3 (Days 36–55) | ₹0–2,000 (jail) / Anna ₹4,000–8,000 | jail jobs ₹50/day; Anna carries the household |
| Rise | Act 4 (Days 56–85) | ₹10,000–40,000 | business v2 (shop/restaurant), promotions, investments |
| Empire | Act 5+ | ₹40,000–2,00,000 | properties (rent), businesses, market |

Crime pays **2–4×** the legal income of the same stage, with arrest risk that wipes out cash and
weeks of progress (see CRIME_JAIL.md). The expected value of crime is roughly equal to honest work
for a careful player and worse for a careless one.

Existing jobs already fit "Struggle" (delivery ~₹1,700/day at max tasks, office ₹1,400, freelance
up to ~₹2,100). **Do not raise base pay**; growth comes from levels, businesses and investments.

## Money sinks (in the order players meet them)

| Sink | Price | Notes |
|---|---|---|
| Street food / meal | ₹10–250 | daily |
| Local ticket / monthly pass | ₹10 / ₹150 | |
| Chawl rent | ₹6,000 / 30 days | Act 1 goal |
| Clothes (mall/stores) | ₹900–9,500 per outfit | status and story (dates, office, wedding) |
| Scooter / hatch / sedan / SUV | ₹28k / ₹3.2L / ₹6.5L / ₹12L | fuel ₹105/L |
| Restaurants (sit-down) | ₹300–3,000 for two | dates raise bond (RELATIONSHIP.md) |
| Phone / gifts / ring | ₹500–₹1.5L | ring needed for engagement |
| 1BHK rent (Phase 5) | ₹12,000 / 30 days + 2-month deposit | first own place, about Day 25–30 |
| 1BHK buy | ₹25L (Dadar W), ₹18L (Kurla), ₹40L (Bandra) | Act 4; 20% down, home loan for the rest |
| 2BHK / sea-view | ₹60L–₹3Cr | Act 5 |
| Business setup | food cart ₹45k, studio ₹60k, shop ₹3–8L, restaurant ₹15–40L | income in BUSINESS spec (Phase 5) |
| Wedding | ₹1.5–6L (tiers) | Act 4, from the joint account |
| Bail / lawyer / fines | ₹250–₹2L | CRIME_JAIL.md |
| Pets | ₹0 indie adoption, ₹15k–60k breed dogs, ₹1–3k/month upkeep | Phase 8 |

## Accounts
- **Cash** (wallet): lost on arrest (seized) or robbery; needed at street stalls.
- **Bank**: UPI payments, salary credits, ATM.
- **Joint account**: both can add, take and spend (with the toggle). Wedding, joint business, shared
  flat deposit and bail draw from it naturally.
- **Loans (Phase 5)**: home loan 8.5%/year, max 80% of property price, EMI auto-debited monthly from
  bank. Missing 2 EMIs → warning, 3 → property repossessed. Personal loans from Bhau (story) at
  10%/week: a trap.

## Inflation and drift
No general inflation (it punishes saving in a 100-day game). Prices drift per item ±5% around base
with news events (onion prices spike in monsoon, fuel follows a market index). Property prices follow
the market's **REALTY** sector slowly (±10% over the game).

## Rules for implementers
- All prices in `shared/src/game/*` data, never hard-coded in UI.
- Every payment goes through `Life.pay()` (cash → bank, or joint first when toggled) and logs a txn.
- Every earning goes through `Life.earn()` (notification + txn).
- Payments to NPCs emit `GameEvent { k: 'paid' }`; this is how NPC memory learns who paid.
- Client-computed amounts (fares) are capped server-side; never trust a client price.

## Acceptance criteria
1. A new player who works one job well can pay the Day 10 rent with ~₹1,000 left, without crime.
2. By Day 30, a player with one job and the food cart/studio has ₹60–90k and can rent a 1BHK.
3. Buying a 1BHK (with loan) is possible around Day 60–70 on honest income.
4. Crime runs pay 2–4× and an arrest costs at least as much as a week of honest work.
5. No action yields unlimited money (per-day caps on jobs; market bounded by liquidity rules).
