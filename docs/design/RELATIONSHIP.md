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

**As built (Fable, 14 Nov 2026):** `server/src/trust.ts` (`TrustModule`), `shared/src/story/relationship.ts`
(conversations, the chapter, and the trust marks on existing choices), constants and `trustOf()` in
`shared/src/game/couple.ts`, `dialogueTrust()` in `shared/src/story/dialogues.ts`.
- **What the number means:** `shared.trust[id]` is how far `id` can be trusted *by their partner*.
  Your own choices move your own score. Missing = 50. `shared.trustLog` keeps the last 12 reasons.
- **Choices:** `Choice.trust` and `Choice.big` in `shared/src/story/types.ts`. The server reads them
  from the dialogue table and recognises the picked choice by its `set` flags (rule E9: the client
  never reports trust), so **a choice with `trust` or `big` must set a flag**. Each counts once
  (player flag `tr_<dialogue>_<flags>`).
- **Marked so far:** the terrace pact (+5 / +2), the Marine Drive promise (+4 / +3 / +1); `big`:
  calling in Vicky during the hafta, and lending Vicky your delivery ID. Later acts add more.
- **Deciding alone:** a `big` choice made with the partner offline or more than 30 m away costs 10,
  takes 6 mood from both, and sets `argument_due = <who decided>` on both. The choice button says
  "A decision for two · Anna isn't here" before you click.
- **Talking it out:** the partner prompt becomes "Talk it out with Anna ★" and the menu gets a
  "Talk it out" entry. The one who decided plays `argument_talk` (sorry +6, explain +3, defiant −4);
  the other plays `argument_hear` (kind +3, cold −3). Either conversation clears the flag for both.
- **Something's Wrong:** at trust ≤ 30 both get flag `trust_low`, which opens the side chapter
  `rel_something_wrong` (meet at Marine Drive, then `heart_to_heart`). Finishing gives both +20.
  It runs once; after that, arguments are the only cost.
- **Proposal gate:** your partner's trust in you must be ≥ 40 (`PROPOSE_TRUST`), not the 60 written
  below. Trust starts at 50 and the story has few ways to raise it yet, so 60 would block every
  proposal; 40 blocks only someone who has broken trust and not repaired it.
- **Dev:** `/trust` shows both, `/trust 25` sets yours, `/trust 25 anna` sets Anna's.
- **Not built:** lies (`lie`) and promises kept (+5), and the ≥ 70 gate (it belongs to the Final
  Decision, Act 5).
- **Verified:** 23 checks with two scripted players on a fresh save (choice once, forged choice
  ignored, alone vs together, argument both ways, the chapter, the proposal gate), and in the game
  client (prompt, menu, both conversations, the decision-for-two tag).

### Dates (dating stage)
**Built:** `server/src/dates.ts` (`DatesModule`). One date counts per game day
(`SharedState.lastDateDay`), gives +8 mood each and a 💞 notification. Bond per the table below:
restaurant dinner +10 (`meal_finished` with both of you at one table), film +8 (`movie_finished`),
cooking together +6 (`cooked_together`), and **sunset at Marine Drive +8**: both of you within 90 m
of the `marine_drive` place between 17:30 and 19:30 for 5 game minutes (`SPOT_DATES`, a table, so
more spots are one line each). There is no "Plan a date" step: doing the thing together is the date.
Added 7 Dec 2026: **Bandstand walk** +6 (16:00–22:00, 160 m, 8 game minutes), **sunset on Juhu Beach**
+8 (17:00–20:00, 220 m), **an evening at the Gateway of India** +6 (17:00–23:00, 140 m) as `SPOT_DATES`
rows (places `bandstand`, `juhu_beach`, `gateway`); **street food together** +6: both buy from a chai,
vada pav, chaat or Fatima stall within 30 game minutes, standing within 25 m; a **rose** handed to the
partner gives +3 bond once a game day (`SharedState.lastGiftDay`), apart from the date. Checked with two
scripted players. Not built: outfit bonuses, the closing scene.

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
**Built (Opus):** the "Propose 💍" interaction (dating stage) needs a ring from the mall jeweller and
bond ≥ 85, and your partner's trust in you ≥ 40 (see Trust, as built). The partner sees a full-screen question; "Not yet" makes the
proposer wait a game day; "Yes!" moves you to engaged, the ring changes hands, and both get the news.
The proposer kneels (`crouch`). Verified with two players headless. Cinema dates are built too
(`movie_finished`).

- Requires: dating, bond ≥ 85, trust ≥ 60, a **ring** item (mall jeweller, ₹40k–₹1.5L).
- Interaction "Propose" (only shows with a ring in inventory). The partner gets a full-screen
  question (not a small card), and a yes plays the proposal scene at the current place (sunset at
  Marine Drive is the intended spot). Story chapter 35 points there but anyone can do it earlier.
- "Not yet" costs nothing and can't be retried for 1 game day.

### Wedding (engaged → married; story chapter 37 "Shaadi")
**Chapters built (Opus, `shared/src/story/wedding.ts`):** `w1_plan` (a talk, then waits for
`wedding_booked`) → `w2_haldi` (chawl terrace, morning; a garland on Kaka's photo) → `w3_sangeet`
(Kohinoor Hall, evening) → `w4_mandap` (Shivaji Park lawns, morning) → `w5_church` (Mount Mary,
Bandra, afternoon) → `w6_reception` (the Dome, Worli, evening) → stage **married**, flag `married`.
Verified end to end with two players headless. **Still to build (Sonnet):** the Wedding app below,
which sets `wedding_booked` when paid.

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

**As built (Fable, 14 Nov 2026), in `DatesModule.fade()`:** checked once per game day. Anything you do together
(an interaction the other accepts, a date, a shared pet walk, handing over an item, a Zappy delivery
to your partner) sets `shared.lastTogetherDay`. After more than 3 quiet game days bond drops by 1 a
day down to the stage floor (`STAGE_BOND_FLOOR`, engaged 60). Nothing fades while either of you has
not been online for more than a game day (`shared.seenDay`). Verified with two scripted players:
5 quiet days −1, no fade at the floor, no fade with the partner away.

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

### As built: the Wedding app (Sonnet)
`shared/src/game/weddingPlan.ts` (tiers: simple ₹1,50,000, classic ₹3,50,000, grand ₹6,00,000, `GUEST_TRUST` 20), `server/src/wedding.ts`, `client/src/game/Wedding.ts`, the phone app "Shaadi Planner" 💒 (shown once the stage is engaged or the wedding is booked). `wedding_book {tier}` is refused unless the shared stage is `engaged` and both players have the `engaged` flag, when the wedding is already booked, when the joint account is short, or when the tier key is not an own property of the table (so `"constructor"` is refused). On success it deducts exactly the tier price from the joint account, records a joint transaction, and sets `wedding_booked` and `wedding_tier` for both players; the quest engine's flag step then completes `w1_plan` after the talk step. The guest list (`{t:'wedding_guests'}` message → `{t:'wedding_guests', guests}`) lists NPCs with a title and trust ≥ 20 for either player, read through the new `ModuleHost.trustOf` (read-only). Wedding outfits: the Rocketbox set has no sherwani, nauvari or kasavu saree, so the app lists them as coming later; The Suit Room and Ethnic Edit already stock suits, kurtas and salwars. Headless (2 sockets, engaged, joint ₹2L): not engaged, grand and forged tiers refused; simple accepted once; second booking refused; joint ₹2,00,000 → ₹50,000; flags set for both.
