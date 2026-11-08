# Architecture

Owner: Creative Director / Lead Architect (Opus session). Implementation: Sonnet session, from the
specs in this folder. Change this file before changing the architecture.

## 1. Shape of the game

```
client (browser)                         server (Node, authoritative)                 shared (both)
──────────────────────                   ─────────────────────────────                ─────────────────
Game.ts  frame loop                      index.ts  HTTP + ws, auth, 15 Hz tick         protocol.ts  messages
  world/   city, trains, traffic, crowd  world.ts  sessions, clock, persistence,       game/*       static data + pure rules
  characters/  avatars, animation                  shared state, relays                story/*      quests, dialogues, NPCs
  player/  local + remote players        life.ts   money, needs, jobs, quests
  game/    story director, transport,    (new) server modules: market, crime,
           interactions, jobs                    memory, events  (see §4)
  ui/      HUD, phone apps, panels
```

**The server decides; the client asks and renders.** Anything that moves money, items, flags,
quests, relationship, reputation, crime or time is decided on the server. Clients send intent
(`act` requests, story events) and render what comes back. Client-side simulation is allowed only for
things that don't persist (crowd, traffic, train positions from the shared timetable, animation).

## 2. Where state lives

| State | Lives in | Persisted | Sent to clients as |
|---|---|---|---|
| World clock | `World.clock` | `world.json` gameMinutes | `clock` |
| Player save (money, needs, inventory, job, quests, flags, vehicles, look, wardrobe) | `World.players[id]` (`PlayerSave`) | yes | `welcome.save`, `me` (diffs) |
| Partner's public bits | derived | — | `partner` (`PartnerView`) |
| Shared couple state (joint account, messages, bond, stage) | `World.shared` (`SharedState`) | yes (`world.json` shared) | `welcome.shared`, `shared`, `dm` |
| NPC memory and reputation | **new** `World.npcs` (see NPC_MEMORY.md) | yes | `npcs` (only what the client needs) |
| Market (prices, history, holdings) | **new** `World.market` + `PlayerSave.portfolio` | yes | `market` ticks, `me` |
| Crime (wanted, record, jail term) | **new** `PlayerSave.crime` | yes | `me` |
| Static data (items, jobs, recipes, outfits, quests, dialogues, NPC defs) | `shared/src/game`, `shared/src/story` | code | imported on both sides |
| Map and places | `client/public/map/*` (built by `tools/osm/build.mjs`) | files | fetched; server reads `places.json` |

Rules:
- **One owner per piece of state.** Never mirror server state in client logic and act on the copy.
- New persisted fields get a default in `normalizeSave` (players) or `normalizeShared` (shared) so
  old saves load. A new top-level world field gets a `normalizeX()` in its module and is optional in
  `WorldSave`.
- The client never trusts its own clock for gameplay; `conn.gameMinutes()` is the shared clock.

## 3. The tick

`index.ts` calls `world.tick(realMs)` at 15 Hz. Inside:
1. Clock advances (rate ×20 while everyone online sleeps; paused when nobody is online unless
   `WORLD_ALWAYS_RUNNING`).
2. Movement snapshots go out every tick.
3. **Once per real second** with `dGame` minutes: `life.tick(id, dGame)` for each online player, then
   every server module's `tick(dGame)` (market prices, wanted-level decay, jail time, NPC schedules
   and moods). Modules must be cheap: O(players + active NPCs), no per-tick allocation spikes.
4. Dirty players are flushed (`me` + `partner`), autosave every N seconds.

Offline players don't tick (no needs decay, no jail time served) unless `WORLD_ALWAYS_RUNNING`.
Modules that run on world time (market, NPC schedules) tick whenever the clock runs.

## 4. Server modules and the event bus

`life.ts` is already large. New systems go in **separate server modules** with one shape:

```ts
// server/src/modules.ts (new)
export interface ServerModule {
  /** Handles the ActionReq kinds this module owns; return undefined for kinds it doesn't own. */
  handle?(s: PlayerSave, a: ActionReq): Result | undefined;
  /** Once per real second with game minutes elapsed. */
  tick?(dGame: number): void;
  /** Reacts to world events (see GameEvent). */
  on?(e: GameEvent): void;
}
```

`Life.handle` asks each registered module before its own switch. Modules get a `ModuleHost`
(players, shared, places, clock, notify, dirty, teleport, **emit**) instead of reaching into `World`.

### GameEvent bus (new, `server/src/events.ts`)
Systems must react to each other without importing each other. Every meaningful thing that happens
is emitted once, on the server, as a `GameEvent`:

```ts
type GameEvent =
  | { k: 'bought'; who: string; item: string; shop?: string; price: number }
  | { k: 'paid'; who: string; to: string; amount: number }             // incl. hafta, bribes, rent
  | { k: 'talked'; who: string; npc: string; dialogue: string; choices: Record<string, FlagValue> }
  | { k: 'helped'; who: string; npc: string; how: string }             // random-event help
  | { k: 'insulted'; who: string; npc: string }
  | { k: 'crime'; who: string; crime: CrimeKind; place: { x: number; z: number }; witnesses: string[] }
  | { k: 'arrested' | 'released'; who: string }
  | { k: 'job_task'; who: string; job: string; quality: number }
  | { k: 'interaction'; who: string; partner: string; kind: string }   // hug, date...
  | { k: 'story'; who: string; quest: string; step: number }
  | { k: 'market_trade'; who: string; symbol: string; side: 'buy' | 'sell'; value: number };
```

- `life.ts` keeps `questEvent()` for quest steps but also emits the matching `GameEvent`.
- **NPC memory**, **reputation**, **crime** and **missions** subscribe; none of them calls another
  directly.
- Events are synchronous and in-process. No persistence of the event stream.

## 5. Client structure

- `Game.ts` is the composition root. It wires systems together and must not grow new gameplay logic;
  new client systems go in `client/src/game/<System>.ts` with a small host interface (like
  `StoryDirector` and `Transport` already have) and are constructed in `Game.init`.
- Phone apps register through `phone.register(id, renderer)` and an entry in Phone's `APPS` list.
- UI modules never send `act` directly for anything another system owns; they call through
  `PlayerState.act()` (which returns the server verdict) or a system method.
- Per-frame work must be O(visible), and nothing allocates per frame in hot paths (reuse vectors).

## 6. Messages

All messages are typed in `shared/src/protocol.ts`. Additive changes only: new message kinds, new
optional fields. A new server module adds its own `ServerMsg` kinds (`{ t: 'market', ... }`) rather
than overloading `me`, except for per-player persisted fields, which ride on `me`.

Bandwidth budget per client: snapshots ~2 KB/s, everything else under 1 KB/s on average. Market
ticks are batched (one message per game minute, only changed symbols).

## 7. Two players, always

Every system answers three questions in its spec:
1. **What does the other player see?** (e.g. the partner in jail is visible in the visiting room)
2. **What can they do about it?** (bail from the joint account, visit, call)
3. **What happens if they're offline?** (time, consequences and story wait, per the solo-play rule:
   the main story advances only with both online; life systems work solo)

## 8. Collaboration rules (two sessions, one folder)

- New systems live in **new files**. Shared files (`protocol.ts`, `save.ts`, `index.ts`, `life.ts`,
  `world.ts`, `Game.ts`, `Phone.ts`, `styles.css`, `quests.ts`, `dialogues.ts`, `npcs.ts`) get small
  exact-match Edit insertions only, never whole-file rewrites.
- Test servers: Opus session 2567/5173, Sonnet session 2667/5273.
- `npx tsc -p server --noEmit`, `npx tsc -p client --noEmit` and `npx vite build` (from `client/`)
  must pass before a module is reported done.
- Every feature is verified in the browser against its acceptance criteria, including a two-player
  check where the spec asks for one.
- Commits are Sarang's call.

## 9. Spec index

| Spec | System | Phase | Implementer |
|---|---|---|---|
| [ECONOMY.md](ECONOMY.md) | Money flows, prices, income curve | all | both |
| [NPC_MEMORY.md](NPC_MEMORY.md) | NPC memory, mood, schedules, reputation | 4–9 | Sonnet |
| [MARKET.md](MARKET.md) | Stocks, news, options | 6 | Sonnet |
| [CRIME_JAIL.md](CRIME_JAIL.md) | Crimes, wanted level, police, court, jail | 7 | Sonnet |
| [MISSIONS.md](MISSIONS.md) | Quest engine extensions, branching, co-op asymmetric chapters | 9 | Sonnet |
| [PHASE5.md](PHASE5.md) | Restaurants, Zappy ordering, the mall, homes, loans, furniture | 5 | Sonnet |
| [RELATIONSHIP.md](RELATIONSHIP.md) | Bond, trust, stages, dates, proposal, wedding | 8 | Opus spec / Sonnet |
| [PRINCIPLES.md](PRINCIPLES.md) | Engine, patterns and design-lens rules for both sessions | all | both |
| ../STORY.md | Story bible | 9 | Opus |
