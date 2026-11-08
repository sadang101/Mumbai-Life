# Missions: quest engine extensions, branching and city events

The quest engine in `server/src/life.ts` (QUESTS, step kinds, `questEvent`, `checkAuto`, `advance`,
`storyOpen`) is the backbone. **Extend it; don't replace it.** Everything below is additive.

## What exists (verified in code)
- Quests unlock by `requires` (quests, day, hour, flag) and start automatically.
- `who`: 'sarang' | 'anna' | 'each' (separate progress) | 'both' (shared progress).
- Steps: goto, talk, call, buy, consume, app, take_job, job, money, cook, sleep, wait, together,
  ride_train, flag. Rewards: money, mood, flags, skill, stage.
- Dialogue choices set flags and move money; `@anna`/`@sarang` overrides per player.
- `solo: true` quests advance alone; all others need both players online.

## Additions

### 1. Branching
- `QuestDef.branches?: { when: Cond; next: string }[]`: after completion, the first matching branch's
  quest becomes available (others are marked `skipped`). `Cond` is the shared condition type from
  NPC_MEMORY.md (flags, trust, stage, faction rep).
- `requires.notFlag` and `requires.any` (any of a list of quests) for re-joining branches.
- Endings are quests behind branch conditions (Act 5 Final Decision).

### 2. New step kinds
| Step | Completes when |
|---|---|
| `{ k: 'choose'; dialogue; text }` | a dialogue ends with a choice that sets `ending`/`branch` flags (same as talk, explicit name) |
| `{ k: 'agree'; key; text }` | **both** players picked the same value for flag `key` in their own dialogue (Final Decision, big co-op calls). Disagreement plays an argument dialogue and asks again |
| `{ k: 'escort' / 'follow'; npc; place; text }` | an NPC walks a route and the player stays within 15 m (tail the stranger, walk Aaji home) |
| `{ k: 'chase'; target; text }` | catch a fleeing NPC (Byculla, Vicky) within a time limit |
| `{ k: 'deliver'; item; place; text }` | carry an item to a place (packages, smuggling) |
| `{ k: 'timed'; seconds; inner: StepDef }` | inner step completes within a real-time limit |
| `{ k: 'stage'; stage; text }` | relationship reaches a stage |
| `{ k: 'rep'; faction; min; text }` | faction standing reaches a level |
| `{ k: 'in_jail' }`, `{ k: 'bail_paid' }`, `{ k: 'visit' }` | see CRIME_JAIL.md |
| `{ k: 'own'; what: 'flat' \| 'business' \| 'vehicle'; text }` | property/business owned (Phase 5) |

### 3. Asymmetric co-op chapters
`who: 'both'` with `roles?: { sarang: StepDef[]; anna: StepDef[] }`: each player runs their own
steps in parallel and the quest completes when both finish (e.g. **Missing**: Sarang investigates the
city, Anna escapes the godown). Progress is per-role; either player's client shows both roles' status.

### 4. Cutscenes
`{ k: 'scene'; id; text }` step: plays a scripted sequence on the client (camera path, actors placed
at places, lines and animations from a `SceneDef` in `shared/src/story/scenes.ts`) and completes
when it ends for every participating player. Uses the existing dialogue camera and NPC spawner.
Needed for: the Byculla incident, the raid, Kaka's funeral, the proposal, the wedding, the endings.

### 5. City events (random, outside the story)
**v1 built (Opus, 1 Nov):** 5 events (directions, shopkeeper needs a hand, auto-fare argument, street
musician, and the man following you once `dockyard_noticed` is set). Server `CityEventsModule` spawns
one near an outdoor player every 18–40 game minutes, validates the chosen outcome against the
definition, and emits `helped` with the neighbourhood (nearest station). Remaining from the starter
set below: lost child, road accident, missing-person poster, baraat, festival pandal, sudden rain,
traffic jam.

`shared/src/story/events.ts`: small self-contained encounters the server spawns near a player every
10–25 game minutes outdoors (not during a story step or in a vehicle). Each event:
`{ id, where: 'street'|'station'|'market', hours?, weight, actors: NPC templates, dialogue, outcomes }`.
Starter set (12): asks for directions, lost child, road accident (help → hospital), street argument
(defuse or ignore), missing-person poster, shopkeeper needs a hand, baraat procession, festival
pandal, sudden rain, traffic jam, street performer (tip), someone following you (stalker → story
seed). Outcomes emit `helped` / `insulted` / `crime` events into NPC memory and reputation.

### 6. Phone-driven story
Story NPCs can text and call through the Messages app (a new `DirectMessage.from` = NPC id thread)
and unknown numbers ("You have something that belongs to us."). Players can ignore, reply with
choices, or act. Ignoring has consequences after a timeout (a branch).

## Rules
- Story text lives in `shared/src/story/*`, never in client or server code.
- Every story chapter lists which systems it touches; the chapter is only built after those systems
  pass their acceptance criteria.
- Story-critical NPCs can't be harmed, robbed or arrested by players.
- Any step that can fail (chase, timed) must be retryable without losing the chapter.

## Acceptance criteria
1. A quest with two branches unlocks the right next quest from a flag set in dialogue; the other
   branch is marked skipped and never starts.
2. An `agree` step only completes when both players chose the same option; disagreeing plays the
   argument dialogue and loops.
3. An asymmetric `roles` quest shows each player their own objective and completes when both finish.
4. A `scene` step plays for both players at once when both are within range, and completes for both.
5. City events spawn around an outdoor player at the configured rate, never during a story step,
   and their outcomes change NPC memory/rep.
6. An NPC text thread appears in Messages; answering with a choice advances a story step.
