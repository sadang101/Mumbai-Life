# Engineering and design principles

Inspired by three standard references, applied to *this* codebase. These are rules for both sessions;
specs cite them by section number. (Ideas only. The books are worth reading in full.)

- **Engine:** Jason Gregory, *Game Engine Architecture*: subsystems, the frame, time, memory, physics.
- **Code:** Robert Nystrom, *Game Programming Patterns* (free to read at gameprogrammingpatterns.com).
- **Design:** Jesse Schell, *The Art of Game Design: A Book of Lenses*: questions that expose design flaws.

---

## A. Engine architecture (after Gregory)

### A1. The frame has a budget
60 fps = **16.6 ms**. Budget on a mid PC at High (phones get half the content, not double the time):

| Slice | Budget |
|---|---|
| Input, UI, network | 0.5 ms |
| Simulation (fixed steps: player, physics, vehicles) | 2.0 ms |
| World systems (crowd, traffic, trains, story, interactions) | 2.5 ms |
| Streaming (chunk build/upload, amortised) | 1.5 ms |
| Render submit (CPU) | 4.0 ms |
| GPU | ≤ 12 ms (overlaps CPU) |

A system that needs more must amortise (spread work across frames) or be cut. The **profiler overlay
(F3)** shows these slices live; every perf claim quotes it.

### A2. Time is layered
Three clocks, never mixed:
1. **Real time** (`performance.now()`): input, UI animation, network timing.
2. **Simulation time**: advances in **fixed 1/60 s steps** (see B1). Physics, player and vehicle
   motion, anything that collides. Pauses with the tab.
3. **World time** (`conn.gameMinutes()`, server-authoritative): day/night, schedules, shops, trains,
   market. Never derived from frame counts.

### A3. Memory and garbage
JavaScript's garbage collector is our memory manager, and its pauses are hitches. Rules:
- **No allocation in per-frame paths.** Reuse module-level temporaries (`const _v = new Vector3()`),
  pass `out` parameters, avoid `.clone()`, `.map()`, spreads and closures inside `frame()`/`update()`.
- Pools for things that come and go (ped capsules, near characters, vehicles, notifications).
- Big data stays in typed arrays (VAT crowd, road graph).

### A4. Streaming and levels of detail
- The city streams in 250 m chunks around the player. Chunk builds are the main source of hitches:
  build **one chunk per frame at most**, prefer idle time, and keep the build under the streaming
  budget (A1). Upload geometry once; never rebuild a loaded chunk.
- Detail by distance: props within `detailDistance`, crowd near/far (full character vs VAT),
  shadows within ~120 m.
- Startup data (roads, overview) loads by region as the map grows.

### A5. Physics is a subsystem with rules
- **Fixed timestep** (B1). Variable steps make the same jump go different heights, let fast objects
  tunnel through walls, and make the character controller jitter on kerbs.
- **Collision layers** (Rapier groups): `STATIC` (city), `PLAYER`, `PED` (kinematic capsules),
  `VEHICLE`, `TRIGGER` (sensors). Each query states which layers it hits; rays for ground ignore
  `PED` and `PLAYER`.
- Kinematic character controller for people (exists); vehicles are kinematic with raycast
  suspension (exists). Dynamic rigid bodies only for loose props, if ever.
- Fast movers (vehicles > 15 m/s) sweep (shape-cast) instead of teleporting, so they can't skip walls.
- **Render interpolation**: draw simulated bodies at `prev + (curr - prev) * alpha`, where alpha is
  the leftover fraction of a step, so 60 Hz simulation looks smooth at 144 Hz and at 45 Hz.

### A6. Subsystem order
Startup: physics → asset libraries → map data → world systems → player → UI → network wiring.
Shutdown/dispose in reverse. Every system has one owner (`Game` constructs it) and one `update()`.

---

## B. Game programming patterns (after Nystrom), mapped to our code

| Pattern | What it solves | Where we use it / should | Status |
|---|---|---|---|
| **B1 Game Loop** (fixed update, variable render) | stable simulation regardless of frame rate | `Game.frame()` → accumulator runs `simulate(1/60)` 0–4 times, then render with interpolation | **Added in this pass** |
| **B2 Update Method** | each object advances itself | `Crowd.update`, `Traffic.update`, `Trains.update`, `RemotePlayer.update` | Have |
| **B3 State** (finite state machine) | complex mode switching without flag soup | the player's mode: walk / drive / ride / train / carried / holding hands / dialogue / showcase / sleeping / jailed. Today it's booleans spread over `Game` (`traveling`, `showcase`, `emote`, `dialogueLock`) and `Transport.mode`. **Target:** one `PlayerMode` state machine with `enter/exit/update/handleInput` | Spec'd (C below), next |
| **B4 Observer / Event Queue** | systems react without knowing each other | server `GameEvent` bus (sync observer). Rule: events are facts in the past tense; listeners must not emit the same event kind (the bus caps depth) | Have |
| **B5 Component** | stop `Game.ts` becoming a god object | client systems live in `game/<System>.ts` with a host interface (`StoryDirector`, `Transport`, `CoupleLink`); `Game` only wires them | Partly; keep moving logic out of `Game.ts` |
| **B6 Object Pool** | no GC churn for things that come and go | ped physics capsules, near-crowd characters | Have; add for notifications and vehicle agents |
| **B7 Spatial Partition** | "what's near me" without O(n²) | crowd spatial hash, interactions grid, building index, segment index | Have |
| **B8 Dirty Flag** | don't recompute what hasn't changed | minimap redraws only when the player moved/rotated or 100 ms passed; `PlayerState` emits on change only; server `flushPlayer` only for dirty players | **Minimap added in this pass** |
| **B9 Flyweight** | thousands of similar objects, one copy of shared data | instanced trees/lamps, VAT crowd, shared textures/materials, one shop material for every shop | Have |
| **B10 Data Locality** | cache-friendly hot loops | crowd and traffic state in arrays of plain objects today; move crowd to typed arrays if it shows in the profiler | Watch |
| **B11 Command** | input decoupled from actions, replay, AI drives the same API | `Input` produces actions; `ActionReq` on the network is a command | Have |
| **B12 Double Buffer** | read last frame's state while writing this one | remote player snapshot buffer (interpolation) | Have |
| **B13 Service Locator** | avoid singletons | none: `Game` passes hosts explicitly. Keep it that way | Rule |

### C. Player mode state machine (spec)
`client/src/game/PlayerMode.ts`:
```ts
interface Mode { id: ModeId; enter(prev): void; exit(next): void; update(dt): void; input(a: Action): boolean;
                 allowsMove: boolean; allowsPhone: boolean; camera: 'follow' | 'focus' | 'showcase' | 'vehicle' | 'none' }
type ModeId = 'walk' | 'drive' | 'ride' | 'train' | 'dialogue' | 'showcase' | 'sleep' | 'emote' | 'hold' | 'carried' | 'carry' | 'jail';
```
One active mode; transitions only through `machine.go(next)` with a table of legal transitions
(e.g. `drive → walk` only when stopped; `carried → walk` only when put down). `refreshInput()` and the
scattered booleans disappear: input enablement, camera choice and the interaction prompt come from the
current mode. Acceptance: every existing flow (train, Uber, driving, dialogue, creator, emotes, sleep,
holding hands, carry) works through the machine, and no `this.traveling`/`this.showcase`/`dialogueLock`
checks remain in `Game.frame`.

---

## D. Design lenses (after Schell), applied

Each lens is a question; the answer is a finding and a decision.

| Lens | Question | Finding in our game | Decision |
|---|---|---|---|
| **Essential Experience** | What should the player *feel*? | "Making a life in Mumbai *together*, with danger under the surface." Solo grind dilutes it | Every system answers "what does the partner see / do / feel" (ARCHITECTURE §7). Co-op beats are the highlights; solo time is preparation |
| **The Toy** | Is it fun to touch with no goals? | Walking, trains and interactions are fine; the street is a bit static | Ambient life: vendors calling out, peds reacting to rain/you, honks, dogs, kids playing cricket (city events, MISSIONS §5) |
| **Curiosity** | What questions does the player have? | "What's in the black bag? Who is Uncle Thomas?" arrive only in Act 2 | Plant mysteries in Act 1: the Missing Package (ch. 12), a stranger watching the chawl, a locked room in Shanti Niwas Kaka won't talk about |
| **Flow** | Is challenge matched to skill? | Mini-games (stall, office, design) are flat difficulty | Each job's mini-game scales with job level; a perfect streak raises tips; failure is cheap |
| **Meaningful Choices** | Do choices change things the player cares about? | Story choices set flags that mostly don't show yet | NPC memory (NPC_MEMORY.md) must make at least one visible consequence per choice within 3 game days |
| **Economy** | Is money always worth earning? | Early game yes (rent); mid-game risk of hoarding | Sinks per stage (ECONOMY.md) and desirable things on display: shops look open now, a mall, flats to visit |
| **Cooperation** | Do the two players need and help each other? | Many systems are parallel, not interdependent | Asymmetric co-op (MISSIONS §3), the joint account, skills that complement (Sarang: mechanic/driving; Anna: design/cooking), bail, visits, gifts |
| **Indirect Control** | How do we steer without forcing? | Objective markers do all the steering | Use light, sound and people: a crowd gathered, a lit shop at night, a phone buzz, an NPC calling your name |
| **Surprise / Delight** | What makes them smile? | Few unscripted moments | Random city events, NPC small talk that remembers you, Chotu's jokes, finding your partner's gift at your door |
| **Feedback** | Does every action respond instantly? | Server-verified actions can feel laggy | Optimistic UI (show the change, roll back on fail), sounds (Phase 10), small animation on every purchase/interaction |
| **Pacing / Tension curve** | Peaks and valleys? | Story bible already alternates heavy/light | Enforce: two light chapters after each heavy one; quiet co-op scenes after big beats |
| **Simplicity / Complexity** | Too many systems for a new player? | Many apps on day 1 | Unlock apps through the story (Badhao at Dalal Street, Wedding at engagement); the first session teaches only walking, food, Mindicator and a job |

---

## E. Rules of thumb for both sessions
1. Measure before optimising; quote the F3 overlay numbers.
2. Simulate in fixed steps, render with interpolation.
3. No per-frame allocation in hot paths.
4. One owner per piece of state; the server owns anything that persists.
5. New behaviour goes in a system with a host interface, not in `Game.ts`.
6. Events are past-tense facts; systems subscribe, never call each other.
7. Every feature has acceptance criteria, including a two-player check where relevant.
8. Run every design change through at least the Essential Experience, Cooperation and Meaningful
   Choices lenses.
9. **Never trust a client-reported reward.** Any action that grants money, items, flags, trust or
   reputation is validated against data the server owns (the dialogue's declared choices via
   `dialogueEffects`, the shop's stock, the active city event...). Client-callable actions must not be
   repeatable sources of reward. (Found twice in review: dialogue effects and Qoder's `helped` action.)
