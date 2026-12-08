# Crime, police, court and jail (Phase 7)

Crime exists and it costs (tone rule). It's a real alternative path with higher pay and real
consequences, and it powers Act 3 (Sarang framed, Arthur Road, Anna's fight).

## Crimes (decision: petty, fist fights, shady side jobs, big crimes; no traffic offences)

| Crime | How | Pay | Severity | Wanted |
|---|---|---|---|---|
| Ticketless travel | existing (TC fine) | — | 0 | none |
| Shoplifting | hold E at a shop counter (timing bar) | item | 1 | ★ if seen |
| Pickpocketing | sneak behind a crowd ped, timing mini-game | ₹50–800 cash | 1 | ★ if seen |
| Fist fight | start one, or one is started with you (random event / story) | — | 1–2 | ★ if police near |
| Shady side job: smuggling run | Bhau's man gives a package: carry docks_pickup → drop, avoid patrols | ₹3–8k (dirty) | 2 | ★★ if caught |
| Shady side job: illegal betting | run a betting slip book (stall-game variant) | ₹2–5k/night (dirty) | 2 | ★★ on raid |
| Fencing | sell stolen goods at pawn_shop | 40% of value (dirty) | 1 | — |
| Money laundering | via a business you own, or hawala at dongri_contact (25% cut) | clean money | 3 | ★★★ if audited |
| Big jobs (story / faction) | the Dockyard heist, Project Raat data theft... | ₹1–25L (dirty) | 3 | ★★★ |
| Insider trading | acting on Rohan's tips (MARKET.md) | — | 2 | SEBI case |

## Dirty money
- `PlayerSave.crime.dirty`: a separate balance. It **can't** be spent in shops, rent, UPI or the
  joint account. It **can** pay criminals, bribes, the fence and hawala.
- Laundering turns dirty into bank money: a business you own launders up to 30% of its legit revenue
  per day at no cut, raising audit risk; hawala launders any amount at a 25% cut with a raid risk.
- On arrest, all **cash and dirty money on you are seized**. Bank money is safe unless convicted of
  laundering (then frozen up to the laundered amount).
- **The Byculla bag (₹25L) is dirty.** Its story choice: hand it to Kadam (police rep +, factions
  angry), keep and launder it (endings B/C path), or return it to its owners (dockyard +).

## Wanted level (0–5 ★)
- Rises when a crime is **witnessed** by police or reported by NPC witnesses (NPC_MEMORY.md):
  minor ★1, assault ★2, smuggling or a raid ★3, big jobs ★4–5. Low police rep in that neighbourhood
  makes it rise one level higher.
- Decays 1★ per 2 game hours out of police sight, faster indoors at home, and not at all at ★4+
  until a story or bribe resolves it.
- Effects: ★1 constables question you if close; ★2 patrols chase on foot; ★3 jeeps join (existing
  Traffic police vehicles get a chase AI); ★4 roadblocks near stations; ★5 Crime Branch raid on
  your home.
- **Bribe**: at ★1–2, a constable can be bribed (₹500 × ★) if police rep > −30. It emits a
  `crime` event (bribery, severity 1) that the crime_branch faction remembers.

## Police (client `client/src/game/Police.ts`, server authoritative on outcomes)
- Uses existing constable peds (Crowd) and police jeeps (Traffic). When wanted, the nearest 1–3
  constables switch to chase AI (run speed 5.2 vs player run 5.6, so you escape by breaking line of
  sight or using trains); jeeps path on the road graph.
- Caught = within 1.5 m for 2 s while not in a vehicle → **arrest** (cutscene: handcuffs pose,
  jeep ride fade) → nearest station from `places.policeStations` → booking.
- The client reports `police_contact` / `escaped_sight`; the server validates distance and state from
  snapshots and decides the arrest.

## Justice
- Booking: ★1–2 petty → fine (₹250–5,000) and released after 2 game hours in the lock-up. ★3+ or a story
  arrest → **court**.
- Court (`court` place, a short scripted hearing with dialogue choices + Advocate Nandini if hired):
  sentence in **game days** = severity × 1–3 (story arrest: until the story releases you).
  Bail: amount set by the hearing (₹5,000–₹2L); paid by **anyone** (the partner from her bank or the
  joint account) via the **Legal** section in the Bank app, or by the prisoner's own bank.
- Lawyer: hire Nandini (story) or a legal-aid lawyer (₹2,000) to cut the sentence by 30–50% and
  unlock better hearing choices.

## Jail: Arthur Road (playable, decision: "Playable stay")
- Interior at a remote origin like the chawl (`client/src/world/JailInterior.ts`): barrack, yard,
  mess, workshop, visiting room, phone booth.
- Daily routine on the game clock: 06:00 count, 07:00 breakfast, 09–13 work (workshop:
  stitching/carpentry mini-game, ₹50/day into a jail account paid out on release), 13:00 lunch,
  14–17 yard (talk, cricket, a fight you can avoid), 18:00 count, 21:00 lights out.
- Good behaviour: each day with no incident takes 1 extra day off the sentence (max 30%). Fights add days.
- Time passes at normal rate; sleeping at lights-out uses the sleep time-lapse (needs everyone online
  asleep, existing rule).
- Inmates are named NPCs with memory (Kabir first). Jail standing gates the yard fight and Kabir's arc.
- **Visiting room**: the partner can come to `jail_gate` during 10–12 and 15–17, buy a visitor pass
  (₹50), and both are teleported to the visiting room for a face-to-face scene. The Messages app is
  blocked inside; a 5-minute phone-booth call per day works.
- Leaving early: bail, sentence served, story release. No jailbreak in v1.

## Story hooks
- Quest rewards gain `crime?: { arrest?: CrimeKind; story?: true; release?: true; wanted?: number }`.
  `arrest` with `story: true` arrests regardless of position (the Raid chapter) and keeps the player
  in jail until a later quest reward `release: true` or bail is paid **and** the story allows it
  (flag `bail_allowed`).
- New step kinds: `{ k: 'in_jail' }`, `{ k: 'bail_paid'; who }`, `{ k: 'visit' }` (partner visited).
- Anna's bail in Act 3: a quest step `bail_paid` that completes when the Legal action succeeds; the
  amount comes from the hearing (₹1.5L story bail, so it's a real savings goal, joint account welcome).

## Fights (no punch clips in the library)
- Procedural poses, solved like the interaction poses (`POSES` in `AnimatedCharacter.ts`): `guard`,
  `jab`, `cross`, `block`, `hit_react` (spine back + head snap), `stagger`; knockdown uses the
  existing `crouch` clip, then `idle`.
- Mechanic: a timing mini-game (attack / block / dodge on a rhythm bar), 3 rounds, stamina from
  `needs.energy` and fitness skill. Win: the opponent leaves (trust/rep change). Lose: −health,
  maybe robbed of cash. No weapons, no blood.

## Persistence and protocol
```ts
// PlayerSave
crime: { dirty: number; wanted: number; wantedAt: number; record: { at: number; crime: CrimeKind; outcome: string }[];
         jail: null | { since: number; until: number | null; story: boolean; bail: number | null; goodDays: number; wages: number } };
// ActionReq
| { k: 'crime'; kind: CrimeKind; target?: string }   // attempt; server rolls detection and outcome
| { k: 'bribe'; amount: number } | { k: 'bail'; who: string; from: 'bank' | 'joint' }
| { k: 'launder'; amount: number; via: 'business' | 'hawala' } | { k: 'jail_task'; quality: number }
// ServerMsg
| { t: 'police'; wanted: number; state: 'clear' | 'search' | 'chase' | 'arrest' }
| { t: 'jail'; state: PlayerSave['crime']['jail'] }
```

## Two players
- The partner sees your stars over your head and police chasing you; can't be arrested for your crime
  unless they help (helping during a chase makes them ★1).
- Jail: the partner gets a call/notification, can pay bail, visit, hire the lawyer, and plays the
  Anna's Fight chapter on the outside.
- Offline: an offline player in jail serves no time unless `WORLD_ALWAYS_RUNNING` (stated rule).


## Trust rules (PRINCIPLES.md E9), as implemented

- **Attempts, not outcomes.** The client sends `{ k: 'crime', kind, quality }` (pickpocket/shoplift) and
  `{ k: 'fight', quality, started }` with the mini-game quality (0..1). The server rolls success from
  `attemptChance(kind, quality)` and the fight from `fightChance(quality, fitness, energy)`.
- **Detection has a server floor.** `DETECTION_MIN` per crime kind (+0.1 where the neighbourhood's police
  rep is below −20). The client may report `policeNear` / `witnesses`, but they only *raise* the chance
  (police in view → ≥ 0.9; each witness +0.08, up to 0.85). A failed attempt adds +0.4. Reporting zero
  witnesses never makes a crime risk-free.
- **Payouts come from server tables:** `PICKPOCKET_CASH` (₹50–800) with a 20% chance of a phone for the
  fence, shoplifting picks an item ≤ ₹300 from that shop's own stock, the fence pays `FENCE_RATE` (40%) of
  `STOLEN_VALUES`, smuggling pays `SMUGGLING_PAY` scaled by time left, hawala keeps `HAWALA_CUT`.
- **Arrest only ever hurts the reporter**, so `police: contact` from the client is accepted while wanted
  and on foot. `police: seen` refreshes the decay timer.
- Position checks use the server's saved position: hawala/drop at `dongri_contact` (25 m), pickup at
  `docks_pickup`, jobs at `bhau_office`, fence at `pawn_shop`, visits at `jail_gate` (20 m), roll call in
  the yard (14 m), shoplifting within 8 m of the shop.

## Implementation notes (Sonnet, 1 Nov)

- Server `server/src/crime.ts` (CrimeModule), shared tables in `shared/src/game/crime.ts`, client
  `client/src/game/CrimeClient.ts`, `client/src/world/JailInterior.ts`, UI in `client/src/ui/crimeUi.ts`.
- Arrest: ★1–2 with severity ≤ 2 → lock-up for 2 game hours with a fine from the bank; otherwise Arthur
  Road with a hearing (plead guilty: severity × 1 days, ×0.7 with a lawyer; not guilty: 20% / 50% with a
  lawyer to walk free, else severity × 3 days). Bail ₹5,000 × severity (×1.5 after a not-guilty verdict).
- Good behaviour: each game day with the roll call attended and no fight takes up to a day off, never more
  than 30% of the sentence in total (short sentences get hours). A fight in jail adds a day.
- Jail meals keep hunger ≥ 45 at breakfast, lunch and dinner. Collapsing in jail doesn't teleport you to
  hospital; prisoners can sleep without a home.
- Witnesses: story NPCs whose current spot is within 30 m are named in the `crime` event, so NPC memory
  gives them `crime_witnessed` (and police rep in the hood drops by 10).
- Police v1: 1–3 constables on foot chase at ★2+ (line-of-sight rays report `seen`; 2 s within 1.5 m =
  caught). A constable within 3 m at ★1–2 can be bribed (₹500 × ★, black money first). Jeeps (★3), roadblocks (★4) and the home
  raid (★5) are built in client/src/game/PoliceOps.ts. **Not yet:** illegal betting, laundering through a business
  (needs Phase 5 businesses), the Messages app being blocked inside, and a playable yard fight.
- Dev: `/wanted N`, `/dirty N`, `/arrest <crime>` (at that crime's stars; `framed` = story arrest),
  `/release`.

## Acceptance criteria
1. Pickpocket a ped in view of a constable → ★1; out of sight for 2 game hours → ★0.
2. Get caught at ★2 → arrest cutscene → nearest police station → fine, released; cash and dirty
   money gone, bank intact.
3. A story arrest puts Sarang in Arthur Road and keeps him there across logouts until bail + flag.
4. Anna pays bail from the joint account in the Bank app; Sarang is released to `jail_gate` and the
   quest step completes for both.
5. Jail routine follows the clock; a day without incident shortens the sentence; the workshop pays
   into the jail account, credited on release.
6. Dirty money can't be spent in shops (server rejects) and can be laundered via hawala at 25%.
7. A visit: Anna at `jail_gate` in visiting hours with a pass → both in the visiting room together.
8. Two-player check: Anna sees Sarang's wanted stars and the chase in her client.

## As built: police escalation at ★3–5 (Sonnet)
**Server** (`server/src/crime.ts`, `shared/src/game/crime.ts`): new crime kind `raid`; `RAID_WARNING_SECONDS` 20; `HIGH_STAR_DECAY_FACTOR` 2. Stars now fade at every level when you stay out of police sight (★4 and ★5 twice as slowly, faster at home), so hiding is always a way out. A ★5 player inside their own home (chawl room or flat) gets a `police` message with state `raid` and a notification; after 20 real seconds still wanted ★5 and still at home the server arrests with kind `raid` (jail hearing path) and seizes the black money in the save: `arrest` reads `crime.dirty` once, records `stats.raid_seized`, notifies the amount, and zeroes it; a repeat is impossible because the player is then jailed. Leaving the house or dropping below ★5 cancels the raid ("the constables give up"). `contact` (foot or vehicle) is validated as before.
**Client** (`client/src/game/PoliceOps.ts`, wired from `Systems.ts`; `CrimeClient.dropConstables`, `Transport.stopVehicle`): ★3: one police jeep (the traffic police model with a flashing roof bar) spawns on a road 110–150 m away and drives to you along `RoadNetwork.route` (rerouted every 4 s, waypoints behind it skipped, a jeep that has not got closer for 8 s respawns on another road, within 32 m it cuts straight across); within 12 m it parks and its constables step out and join the foot chase (at most three; extra ones are moved). Constables now also stop a car or scooter that slows beside them at ★3+ (contact range ×1.7, any transport mode). ★4: a second jeep, and a roadblock 85 m ahead of your direction of travel: two jeeps parked across the carriageway with a static collider each (removed when the block is cleared) and two constables standing by; driving a vehicle within 3.8 m of a block stops it (`stopVehicle`); on foot you can walk round. ★5 at home: a full-screen notice with a 20 s countdown and two constables knocking at the door inside the room. Per-frame work reuses vectors and arrays; routes are computed on a timer.
**Verified:** headless raid test (6/6): no raid outdoors; knock at home; arrest after 20 s; ₹25,000 seized exactly once; jailed with the `raid` record; no second seizure. Pictures: jeep_star3.jpg, roadblock_star4.jpg, raid_star5.jpg. **Not tested:** actually driving a vehicle into a roadblock (the stop is a proximity check); jeeps on real traffic with other cars (they drive through traffic, no avoidance); ★3 in the rain of Dadar station's roadless plaza (the jeep finishes the last stretch straight across).

### As built: story-arrest jail screens (Sonnet, G4)
Checked with Sarang on a story arrest (`/arrest framed`) and Anna in a second client. **(a) Jail HUD** (`CrimeClient.updateJailHud`): a story arrest now reads "Held until bail is paid (no release date). The court has not allowed bail yet." and, once `bail_allowed` is set, "Bail is open: <partner> can pay it."; the bail line keeps the amount. The HUD moved below the quest tracker (they overlapped at the top left). **(b) Bail** has one obvious place besides the Legal card: a "bail desk" interaction 3 m beside the jail gate (`crime_jail_bail`): "Pay <partner>'s bail (₹1,50,000, joint account)" when the court has granted it, or "<partner>'s bail: the court hasn't granted it yet (₹…)" when not (the server's refusal "The court hasn't granted bail yet." shows when used). It outranks the visit prompt only when you stand at the desk (priority function), so both the visit and bail prompts are findable. The Legal card in the Bank app is now the first card, pays from the joint account by default, and labels the buttons "not granted yet" when refused. Verified: joint ₹2,50,000 → ₹1,00,000 and Sarang freed. **(c) Visit:** at the gate in visiting hours the prompt "Visit Sarang (₹50 pass)" shows and works. In the visiting room (inmate at 22,10; visitor at 22,13.2, 3.2 m apart, glass between) the partner prompt "Interact with Sarang" appears (radius 3.5). The old "End the visit" spot sat at the glass between the two players (1.6 m from both) and always outranked the partner prompt, so the quest's partner-talk step could not be reached: there are now two end spots, one at the door side of each half (17.8, 7.4 and 17.8, 15.8), radius 2, and "End the visit" is found there.
