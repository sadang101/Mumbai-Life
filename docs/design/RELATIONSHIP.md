# Relationship: bond, trust, stages, dates, proposal, wedding (Phase 8)

Sarang and Anna are two real people. The system never forces feelings; it **reflects what you do
together** and gives you things to do together.

## What exists (verified in code)
- `SharedState.bond` (0–100) and `stage` (strangers → friends → close → dating → engaged → married),
  server-side in `world.ts` (`emote`, `playEmote`, `pushShared`).
- Interactions (`shared/src/game/couple.ts`): wave, namaste, high five, dance, joke, hug, hold hands,
  kiss, ask out, gated by stage; bond +2..6 per interaction, once per game hour per kind.
- Bond 10 → friends, 40 → close; asking out (close, bond ≥ 60) → dating. Quest rewards can raise the
  stage (`reward.stage`); the terrace chapter gives friends.

## Additions

### Trust (new, `SharedState.trust: Record<PlayerId, number>`, 0–100, starts 50)
How much each player trusts the other in the story. Moves with **story choices**, not with hugs:
- Dialogue choices may carry `trust?: number` (applied to the speaker's trust in their partner).
- Going alone on a co-op-tagged decision (a choice marked `big: true` taken while the partner is
  offline or not in the scene) costs −10 and queues an **argument scene**.
- Lying in a choice (`lie: true`) is −8 if the partner later learns it (a flag check in a later
  chapter).
- Keeping a promise (`promise` flags fulfilled) is +5.
Trust gates: ≥ 70 unlocks "shared information" in the Final Decision; ≤ 30 triggers the
"Something's wrong" side arc (a talk-it-out chapter that restores +20).

### Dates (dating stage)
**v1 built (Opus):** `server/src/dates.ts` (`DatesModule`). A shared restaurant meal (`meal_finished`
with both of you at one table) and cooking together at home (`cooked_together`) are dates: +10 bond, +8 mood each, once per game day
(`SharedState.lastDateDay`), and a 💞 notification. The other date types below plug into the same
module as their events arrive (cinema, Marine Drive sunset, cooking together).

A **date** is a planned activity with both players present. Starting one: the interaction menu gets
"Plan a date" → pick a type → the partner accepts → a 2-game-hour window where activities count.

| Date | Where | Counts when | Bond |
|---|---|---|---|
| Street food walk | any stall street | eat 2 items together within 30 m | +6 |
| Marine Drive sunset | Marine Drive | `together` there 17:30–19:30 | +8 |
| Restaurant dinner | sit-down restaurant (Phase 5) | both seated, order, pay (one pays or split) | +10 |
| Movie | cinema landmark | buy 2 tickets, sit 1 game hour | +8 |
| Juhu / Bandstand walk | Bandstand | walk 1 km together | +7 |
| Cook together | chawl / flat kitchen | cook one recipe each within 30 game min | +6 |

Wearing a new outfit on a date: +2. A gift (flower stall rose, mall items): +3–15.
A date ends with a short scene (a line each, chosen from bond/trust tiers).

### Proposal (dating → engaged)
- Requires: dating, bond ≥ 85, trust ≥ 60, a **ring** item (mall jeweller, ₹40k–₹1.5L).
- Interaction "Propose" (only shows with a ring in inventory). The partner gets a full-screen
  question (not a small card), and a yes plays the proposal scene at the current place (sunset at
  Marine Drive is the intended spot). Story chapter 35 points there but anyone can do it earlier.
- "Not yet" costs nothing and can't be retried for 1 game day.

### Wedding (engaged → married; story chapter 37 "Shaadi")
Decision: both traditions.
- Planning in a **Wedding** phone app: budget tier (₹1.5L simple / ₹3.5L classic / ₹6L grand) from
  the joint account, guest list (named NPCs with trust ≥ 20 attend, betrayers if forgiven),
  outfits (sherwani/nauvari/kasavu saree/suit as special outfits), venues (chawl terrace haldi,
  sangeet hall, mandap, church in Bandra, reception hall).
- Five scenes over 2–3 game days: haldi, sangeet (dance mini-game together), Maharashtrian mandap
  (pheras, mangalsutra), Kerala church ceremony (vows), reception (guests react based on memory).
- After: stage married, a shared flat (if owned) becomes "Home" for both, joint business unlocked.

### Married life
- Shared home: both beds are one bed; sleeping together boosts mood for both.
- Anniversaries and birthdays (game-day based) create reminder events; forgetting costs bond.
- Arguments (from trust drops) are short dialogue scenes that must be resolved to clear a mood debuff.
- Pets (Phase 8): adopted by one, cared for by both; neglect affects both moods.

### What decays
Bond decays 1/game day after 3 days without any interaction (floor: the stage minimum: friends 10,
close 40, dating 60, married 70). Stages never go down.

## Two players
- Every mechanic needs both online, except gifts (left at the partner's door, delivered on login),
  messages and calls.
- Never punish one player for the other's absence (no bond decay while one is offline > 1 day).

## Acceptance criteria
1. Trust changes from a choice with `trust: -10` and is visible in a dev command.
2. Plan a Marine Drive sunset date, both stand there in the window: +8 bond and the date-end scene plays.
3. With a ring, bond 85 and trust 60, Propose → the partner sees a full-screen question → yes → engaged.
4. The Wedding app spends from the joint account, guests are chosen by NPC trust, and the five scenes
   play in order for both players.
5. After 4 days with no interaction, bond drops by 1/day but never below the stage floor; no decay
   while one player has been offline.
