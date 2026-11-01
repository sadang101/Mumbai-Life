# NPC memory, mood and reputation

"The city remembers you." Story NPCs and a sample of street NPCs remember what each player did,
and the world reacts. Written dialogue only (decision: no LLM); memory picks **which** lines play.

## Scope
- **Named NPCs** (`shared/src/story/npcs.ts`): full memory, trust per player, moods, relationships.
- **Shopkeepers** (every entry in `places.shops`): lightweight memory per player (regular, owes, banned).
- **Street crowd** (client-side, `Crowd.ts`): no individual memory. They react to **neighbourhood
  reputation** and the player's **wanted level** (glances, stepping aside, calling police).

## Data (server, persisted in `world.json` as `npcs`)

```ts
// shared/src/game/memory.ts
export type Neighbourhood = string;            // nearest rail station name, e.g. 'Dadar', 'Byculla'
export interface NpcMemory {
  /** -100..100 per player. Starts at NpcDef.baseTrust ?? 0. */
  trust: Record<string, number>;
  /** Short-term mood, -100..100, drifts back to 0 at 10/game-hour. */
  mood: number;
  /** Notable facts, newest first, max 12. */
  facts: { at: number; who: string; tag: MemoryTag; weight: number }[];
  /** Flags this NPC holds about players, e.g. { 'sarang:owes': 120, 'anna:banned': true }. */
  notes: Record<string, FlagValue>;
}
export type MemoryTag =
  | 'paid' | 'didnt_pay' | 'tipped' | 'helped' | 'insulted' | 'lied' | 'betrayed' | 'saved'
  | 'regular' | 'gift' | 'crime_witnessed' | 'snitched' | 'kept_secret' | 'romance_seen';
export interface ShopMemory { visits: Record<string, number>; owes: Record<string, number>; banned: Record<string, boolean> }
export interface WorldNpcs {
  npcs: Record<string, NpcMemory>;         // by NpcDef id
  shops: Record<string, ShopMemory>;       // by shop id (only shops a player has used)
}
// PlayerSave additions
rep: { hoods: Record<Neighbourhood, { street: number; police: number }>; factions: Record<FactionId, number> };
```

`FactionId = 'syndicate' | 'red_circle' | 'dockyard' | 'black_file' | 'crime_branch'`, each -100..100.

## Rules (server module `server/src/memory.ts`, subscribes to GameEvents)

| Event | Effect |
|---|---|
| `talked` with choices | each choice may carry `mem: { tag, trust, npc? }` (new optional field on `Choice`); applied to the speaker NPC (or `npc`) |
| `paid` to an NPC | `paid` fact, trust +2 (+5 if tip) |
| `bought` at a shop | visits++; at 5 visits → `regular` (5% discount, greeting line) |
| shop "pay later" (new option at a regular shop, max ₹200) | owes += amount; not paid in 3 game days → `didnt_pay`, trust −10, banned at −30 |
| `helped` (random events) | `helped` fact, trust +15, street rep +5 in that neighbourhood; the NPC's `knows` list also gains +5 |
| `insulted` / rude choice | trust −15, mood −30 |
| `crime` with witnesses | witnesses get `crime_witnessed`; police rep −10 (minor) to −40 (major) in the neighbourhood; may report (CRIME_JAIL.md) |
| `interaction` romance in public | nearby named NPCs get `romance_seen` (Fatima teases you, Papa hears rumours if Meera saw) |

- `NpcDef` gains `knows?: string[]` (NPCs who share gossip). A fact with weight ≥ 10 spreads to
  `knows` NPCs at half weight after 1 game day. That's how "the shopkeeper's son hides you".
- Trust is per player: Fatima can love Anna and be wary of Sarang.

## Dialogue integration
Additive fields in `shared/src/story/types.ts`:
```ts
// Line
when?: Cond;                 // line shown only if true (else skipped)
// Choice
when?: Cond;                 // choice visible only if true
mem?: { tag: MemoryTag; trust?: number; npc?: string; rep?: { faction?: FactionId; hood?: string; delta: number } };
type Cond = { trust?: [string /*npc*/, number /*min*/]; trustBelow?: [string, number]; fact?: [string, MemoryTag];
              flag?: string; notFlag?: string; stage?: RelStage; rep?: [FactionId, number] };
```
- The client evaluates `when` using a **memory view** the server sends: `{ t: 'npcs', view }` with,
  for the receiving player only, trust and fact tags for named NPCs (not other players' notes).
- **Small talk** (pressing E on a named NPC with no quest step) picks from a pool by condition:
  `shared/src/story/smalltalk.ts`: `Record<npcId, { when?: Cond; t: string; anim?: string }[]>`.
  At least 6 lines per main NPC: 2 neutral, 2 high-trust, 1 low-trust, 1 reacting to a fact.

## Schedules and moods
- `NpcDef.where` already gives schedules. Add `mood` effects: a low mood picks curt lines; a mood
  below −60 makes the NPC refuse to talk ("Not now.").
- Shops honour `hours` (already) and refuse banned players with a line from their keeper.

## Reputation effects
- **Street rep** (per neighbourhood): ≥ 40 means vendors give 5% off and random-event NPCs ask you for
  help more often; ≤ −40 means vendors refuse, crowd peds step away, and a police patrol stops you once a day.
- **Police rep**: modifies how fast the wanted level rises and whether a constable lets a minor thing slide.
- **Faction standing**: gates faction missions and story branches (endings B/C need syndicate or
  black_file ≥ 50; D needs crime_branch ≥ 30).

## Two players
- Each player has their own trust, facts and rep. Gossip about one can reach the other through NPCs
  ("Your friend Sarang was in a fight at Byculla, beta.") via facts with `who` = the other player.
- Offline: memory persists; mood drift only runs while the clock runs.

## Acceptance criteria
1. Buy from the same chai stall 5 times: the 6th visit shows a regular's greeting and a 5% discount.
2. Pick an insulting choice with Fatima: her next small talk is curt; trust shown in a dev command
   (`/npc fatima`) drops by the choice's amount; Anna's trust with Fatima is unchanged.
3. Help an NPC in a random event in Dadar: Dadar street rep rises, and an NPC on that NPC's `knows`
   list has a fact about it the next game day.
4. Commit a witnessed crime in Byculla: Byculla police rep drops and witnesses remember it.
5. A dialogue line with `when: { trust: ['kaka', 30] }` is skipped below 30 and shown above.
6. Memory survives a server restart; old saves without `npcs`/`rep` load with defaults.
7. Memory tick costs < 1 ms per second with all named NPCs.
