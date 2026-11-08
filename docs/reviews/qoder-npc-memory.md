# Review by the lead architect (Opus), 1 Nov 2026

Verdict: **accepted with fixes.** The module follows the architecture (event bus, ModuleHost,
per-player memory, persistence, cheap tick) and matches NPC_MEMORY.md in most respects. Problems found
and fixed:

1. **Client-supplied effects were trusted (critical).** The server applied whatever `mem` effects the
   client reported after a conversation, so a modified client could grant itself +100 trust or faction
   standing and unlock endings. The same hole existed for dialogue flags and money (pre-existing since
   Phase 2). **Fixed:** `dialogueEffects(id)` in `shared/src/story/dialogues.ts` lists what a dialogue's
   choices can grant; `Life.story` rejects money that isn't a possible total and drops flags/mem effects
   the dialogue doesn't declare.
2. **`helped` / `insult` were client-callable actions** with no limits, so anyone could farm trust and
   street rep. **Removed** from `MemoryAction`; those events come from server-run systems only.
3. **`pay_later` charged the tab but never gave the item**, and didn't check the shop sells it or is
   open. **Fixed:** same checks as a purchase, item added to the bag, and the 3-day clock starts at the
   first unpaid item (it used to reset with every new item, so a tab could be extended forever).
4. **The memory view leaked the partner's history.** A `fact` condition matched facts about either
   player. **Fixed:** the view only includes facts about the receiving player.

Still open (Qoder's list stands): street-rep discount, `romance_seen`, conditional small-talk pools,
the crime/jail module, and tests. The CHANGE LOG below is Qoder's original text.

---

QODER CHANGE LOG
================
Date: 2026-11-01
Branch: phases-1-4
Author: Qoder agent
For: Claude (Opus creative-director session) — read this before continuing work.

--------------------------------------------------------------------------------
WHAT WAS THE GAP, AND WHAT "FOUNDATION" MEANS HERE
--------------------------------------------------------------------------------
I audited the codebase (not just the docs) to separate what is actually built from
what is only specified. Finding:

  The NPC MEMORY + REPUTATION system ("the city remembers", docs/design/NPC_MEMORY.md)
  was fully SPECIFIED and fully SCAFFOLDED, but NOT IMPLEMENTED. Everything it depends
  on already existed and was waiting for it:

    - shared/src/game/memory.ts  -> all types (NpcMemory, ShopMemory, WorldNpcs, RepState,
                                    MemoryView, MemEffect, Cond, evalCond, constants)
    - shared/src/game/save.ts    -> normalizeSave() already seeds s.crime and s.rep
    - server/src/store.ts        -> WorldSave already has `npcs?: WorldNpcs`
    - server/src/events.ts       -> GameEvent union already emits bought / paid / talked(mem) /
                                    helped / insulted / crime / interaction
    - server/src/life.ts         -> already emits those events AND already calls
                                    host.shopRefuses() / host.priceFactor() on every purchase,
                                    and passes ev.mem through the `talked` event
    - server/src/systems.ts      -> shopRefuses()/priceFactor() were STUBS (return null / 1)
    - shared/src/story/types.ts  -> Line.when, Choice.when, Choice.mem already defined
    - client SystemsHost comment  -> literally says "and later NPC memory, crime, police, jail"

  In other words: buys, payments and dialogue choices were firing events into the bus
  that NOTHING consumed, and the two Life hooks that were meant to make shops react to
  you (regulars, bans, discounts) returned hardcoded no-ops.

  This is the foundation because the story bible's central promise ("the city remembers",
  trust per player, faction standing gating endings B/C/D), the CRIME system (witnesses
  remember, police rep), and all future dialogue `when` conditions sit on top of it.
  docs/HANDOFF.md also names it as the explicit next task. Crime/jail (Phase 7) is a much
  larger build that DEPENDS on this, so memory goes first.

  (Secondary gap noted, NOT done here: the CRIME/JAIL module. Its shared types exist in
  shared/src/game/crime.ts and s.crime is seeded, and Life.checkAuto already reads
  s.crime.jail for the `in_jail` story step — but there is no server CrimeModule. That is
  the next foundation layer after this one.)

--------------------------------------------------------------------------------
WHAT I IMPLEMENTED
--------------------------------------------------------------------------------
A complete, persisted, event-driven NPC memory & reputation module, plus the client
plumbing so authored dialogue conditions and memory effects actually work end to end.

SERVER
1. NEW FILE  server/src/memory.ts  — class MemoryModule implements ServerModule.
   - Lazily creates NpcMemory per named NPC (trust seeded from NpcDef.baseTrust, per player).
   - Consumes GameEvents (subscribed via the existing bus):
       bought     -> shop visits++; the 5th visit (REGULAR_VISITS) makes you a `regular`
                     (+3 trust and a `regular` fact if the shop is also a named NPC).
       paid       -> +2 trust to the NPC (+5 if tipped), `paid`/`tipped` fact.
       talked     -> applies the MemEffect[] the client sent with the dialogue choices
                     (trust deltas, facts, mood hit on insult, faction/street rep deltas).
       helped     -> +15 trust, `helped` fact at weight 15 (>=10 so it GOSSIPS), +5 street rep.
       insulted   -> -15 trust, mood -30, `insulted` fact.
       crime      -> named witnesses get `crime_witnessed` (-10 trust), -10 police rep in the hood.
   - Handles MemoryActions from the client:
       pay_later   -> regulars only, caps at PAY_LATER_MAX (Rs 200), records owes + owedAt.
       settle_debt -> pays the tab through host.pay(), clears owes/ban, +5 trust.
       helped/insult -> convenience actions that emit the corresponding events.
   - tick(dGame) each in-game second (no-op while the clock is paused, dGame==0):
       * mood drifts back toward 0 at 10 points per game hour;
       * GOSSIP: any fact with weight>=10 spreads, once, to the NPC's `knows` list at half
         weight after 1 game day (this is the "shopkeeper's son hides you later" mechanic);
       * SHOP DEBT: a tab unpaid for 3 game days -> banned; if the shop is a named keeper,
         -10 trust and a `didnt_pay` fact.
   - Per-player reputation stored on PlayerSave.rep: hoods {street, police} and factions.
   - view(pid) builds the MemoryView (that player's own trust, fact tags, mood, and
     regular/banned/owes shop standing) and pushes {t:'npcs', view} on join and on change.
   - shopRefuses(pid, shop) -> keeper's turn-away line when banned.
   - priceFactor(pid, shop) -> 5% off for regulars (REGULAR_DISCOUNT).
   - describeNpc()/describeRep() for the dev commands below.

2. EDIT  server/src/systems.ts
   - Instantiates MemoryModule and registers it (w.modules.add) so it receives handle/on/
     tick/joined like the market module.
   - save() now returns { market, npcs } so memory PERSISTS to server/data/world.json
     (store.ts already had the field).
   - shopRefuses()/priceFactor() now delegate to the memory module (were stubs).
   - New dev cheats: `/npc <id>` (show an NPC's trust/mood/facts) and `/rep` (show your
     hood + faction reputation). These join the existing dev() switch.

CLIENT
3. EDIT  client/src/game/PlayerState.ts
   - New field `memoryView: MemoryView | null`, kept in sync by a conn.on('npcs') handler.

4. EDIT  client/src/ui/Dialogue.ts
   - DialogueContext gains `conds?: CondContext`; DialogueResult gains `mem: MemEffect[]`.
   - Lines with a false `when` are skipped; choices with a false `when` are hidden.
   - A picked choice's `mem` effect is collected and returned to the caller.
   - Uses the shared evalCond(); falls back to an empty CondContext if none is supplied,
     so behaviour is unchanged for dialogues that use no conditions (all current content).

5. EDIT  client/src/game/StoryDirector.ts
   - runDialogue() builds a CondContext from live state (memoryView, save.flags,
     shared.stage, stageIndex, save.rep.factions) and passes it to Dialogue.play().
   - The `talk` StoryEvent now includes `mem: result.mem`, which server Life forwards on
     the `talked` event -> MemoryModule applies it. Loop closed.

--------------------------------------------------------------------------------
SAFETY / COMPATIBILITY NOTES
--------------------------------------------------------------------------------
- No current dialogue in shared/src/story/dialogues.ts uses `when` or `mem` (verified by
  grep), so the client gating changes nothing about existing play-throughs. It is
  scaffolding that makes future authored conditions work.
- Old saves load fine: normalizeSave() already seeds rep/crime, normalizeNpcs() seeds an
  empty world, and store WorldSave.npcs is optional.
- Tick cost is trivial (~13 named NPCs + only shops the players have used), well under the
  <1ms/second budget in the spec's acceptance criteria.
- `npm run typecheck` (shared + server + client) passes clean.

--------------------------------------------------------------------------------
HOW TO TEST IN GAME (dev mode)
--------------------------------------------------------------------------------
1. Buy from the same stall 5 times -> on the 5th you become a regular; the 6th purchase is
   5% cheaper (priceFactor). Fatima's stall id is `fatima` (also a named NPC, so +trust).
2. Chat: `/npc fatima` shows her trust for sarang and anna separately, mood, and facts.
3. `/rep` shows your neighbourhood street/police rep and faction standing.
4. Pick an insulting dialogue choice once content authors a `mem: {tag:'insulted',trust:-15}`
   on it -> `/npc <id>` trust drops for THAT player only; the partner's trust is unchanged.
5. Restart the server -> `npcs` reload from server/data/world.json (memory survives).

--------------------------------------------------------------------------------
DELIBERATE FOLLOW-UPS (not done, so you know they are open)
--------------------------------------------------------------------------------
- Street-rep price discount (vendors 5% off at street rep >= 40) needs a shop -> hood map;
  only the regular discount is implemented. priceFactor() has a comment marking this.
- `interaction` romance-in-public -> `romance_seen` on nearby named NPCs: skipped because
  the server has no live per-NPC positions to know who is "nearby". Needs an NPC location
  source before it can be done correctly.
- Small-talk pools keyed by condition (spec wants shared/src/story/smalltalk.ts with 6+
  lines per NPC and `when` gating). The client currently uses a static SMALL_TALK map in
  StoryDirector.ts; migrating it to conditional lines is a content task.
- CRIME/JAIL server module (Phase 7) — the next foundation layer; it will consume this
  module's police rep and witness memory.
- No automated tests were added (the repo has none); verification was typecheck + code audit.
