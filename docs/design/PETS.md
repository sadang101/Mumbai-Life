# Pets (Phase 8)

Decision (ROADMAP.md): **indie dog, cat, and breed dogs from a pet shop.** Implementer: Sonnet.
Lenses: **Toy** (a dog that runs to you is joy on its own), **Cooperation** (a pet you both care for),
**Surprise** (it greets you at the door, steals a vada pav), **Economy** (a monthly cost that matters).

## Animals and models
| Pet | How you get it | Cost | Model |
|---|---|---|---|
| **Indie dog** ("Bhidu" by default) | Befriend a stray near Shanti Niwas: feed it on 3 different game days, then "Adopt" | free (food ₹) | Rocketbox `dog_beagle`, recoloured to a tan/brown indie coat and scaled 1.1× |
| **Cat** | Adopt from the Bandra animal shelter (a new place; or the Homes app "Adopt" for now) | ₹1,500 fee | **CC0 model required** (see below) |
| **Labrador** | Pet shop at Phoenix Pallazo (a new 37th store, "Paws & Claws") | ₹35,000 | `dog_beagle` scaled 1.25×, golden recolour |
| **Beagle** | Pet shop | ₹25,000 | `dog_beagle` |
| **German Shepherd** | Pet shop | ₹45,000 | `dog_shepherd` |
| **Pug** | Pet shop | ₹30,000 | `dog_beagle` scaled 0.8× with a squashed snout (bone scale), fawn recolour |

- **Models:** check whether the Rocketbox animals include animations (walk, idle, sit). If they don't,
  procedural ones are acceptable for v1: leg swing from the bone rig, tail wag, head bob. A cat is
  needed; download a **CC0** animated cat (e.g. the Quaternius animal packs, CC0 1.0), convert it with
  the existing tools/models pipeline, record the source and licence in README credits, and keep raw
  downloads in tools/models/raw/ (git-ignored). Nothing non-CC0 or "free for personal use".
- Name your pet when you get it (text input, 12 characters, profanity not filtered: it's your game).

## Behaviour (client, server owns state)
- **Follow:** when you're outdoors on foot, the pet follows 1.5–3 m behind (it's slower than you when
  you run, so it catches up in bursts). Indoors (flat, chawl) it wanders, naps on its pet bed (5C
  furniture), and greets you at the door when you come in.
- **Stay:** "Stay" leaves it at home. Pets never ride trains or vehicles in v1; they wait at home.
- **Interactions** (E near the pet): Pet, Play fetch (dogs: throws a ball, it runs and brings it back),
  Feed, Bath (at home), Walk (dogs: a 10-game-minute walk outdoors counts).
- Crowd reacts: some peds pause to look; kids wave. Traffic treats the pet as an obstacle.

## Needs (server, `PlayerSave.pets` or `SharedState.pets` for a shared pet)
```ts
interface Pet { id: string; kind: 'indie'|'cat'|'labrador'|'beagle'|'shepherd'|'pug'; name: string;
  owner: string | 'both'; home: string /* home id or 'chawl' */; hunger: number; happiness: number;
  hygiene: number; health: number; bond: number; adopted: number /* game day */; lastWalk?: number }
```
- Hunger −20/game day, happiness −15/day (dogs −25 without a walk), hygiene −10/day.
- Pet food (kirana: ₹120/day-portion; pet shop premium ₹300) restores hunger; play, walks and petting
  restore happiness; a bath restores hygiene.
- Upkeep: a vet visit (hospital place) every 30 days, ₹1,500, or health drifts down.
- Neglect: all three needs below 20 for 2 game days → health falls → a warning → at health 0 the pet
  goes to the shelter (gone; Fatima or Kaka tells you off: NPC memory fact `neglected_pet`).
- Benefits: +mood each game hour you're at home with a happy pet (+3 max); a daily walk gives you +5
  fitness XP and +mood. A shared pet counts toward bond when both of you walk it together
  (`{ k: 'pet_walk_together', diners }` GameEvent; the dates module decides any bond).

## Story hooks
- The indie dog appears near Shanti Niwas from Act 1 (an NPC-like spawn), so it's there long before
  you can adopt: a seed you notice.
- RELATIONSHIP.md ch. 37 "A New Member": adopt together → `owner: 'both'`, moves into the shared home.
- A city event variant: your dog steals a vada pav from a stall (pay ₹15 or the vendor's trust drops).

## Server actions (validated, E9)
`pet_befriend` (feed a stray: needs food item, once per game day), `pet_adopt` (fee from the server
table; at the shelter or pet shop place), `pet_name`, `pet_feed` (consumes a pet-food item),
`pet_play`, `pet_bath` (at home), `pet_walk_start`/`pet_walk_end` (server checks elapsed game time
and that the player stayed outdoors), `pet_stay`/`pet_follow`, `pet_vet` (at the hospital).

## Acceptance
1. Feed the stray near the chawl on 3 different game days → Adopt → name it → it follows you outdoors
   and waits at home when you take a train.
2. Buy a Beagle at the pet shop (₹25,000 from the server table) → it appears at your set home.
3. Needs fall over game days; feeding/playing/bathing restore them; neglect for 2 days → warning →
   shelter, with the NPC memory fact.
4. A shared pet: both see it, both can care for it, and walking it together emits the GameEvent.
5. Fetch: throw → run → return in the browser at 60 fps; the pet never clips through walls indoors.
6. A CC0 cat is in the game with its licence recorded in README credits.

---

## As built (Sonnet)

**Server** (`server/src/pets.ts`, `shared/src/game/pets.ts`): all of the action list (`pet_befriend`, `pet_adopt`, `pet_name`, `pet_feed`, `pet_play`, `pet_pet`, `pet_bath`, `pet_walk` start/end, `pet_follow` on/off, `pet_vet`). Prices come from `PET_SPECS`; money moves through `host.pay` or the joint account; every action checks position (stray ≤25 m of the chawl gate +(7,5), shelter ≤40 m, Paws & Claws ≤14 m, bath inside a flat or the chawl room, vet ≤60 m of the hospital place), cooldowns (play 10, pet 4 game minutes), and that the pet is reachable. Needs decay per game day (hunger −20, happiness −15, dogs −25 with no walk, hygiene −10); neglect (all three <20 for 2 game days) drains health 25/day and at 0 the pet goes to the shelter, emitting `pet_lost`, which the memory module turns into the `neglected_pet` fact for Kaka (−10 trust) and Fatima (−6). A vet visit every 30 days or health drifts toward 15. A walk needs ≥10 game minutes, ≥30 m moved outdoors (sampled each tick; teleports don't count). A shared pet walked with the partner within 12 m emits `pet_walk_together {diners, pet}` and gives both +mood; no bond is added by this module. A happy pet at home gives +1 mood per game hour (max +3). Pets stored in `PlayerSave.pets` or `SharedState.pets` (owner `'both'`); max 3 per household.
**Client** (`client/src/game/Pets.ts`, `client/src/world/PetModel.ts`): pets follow 1.5–3 m behind on foot, ground height from `groundAt` (verified on the 0.9 m Dadar platform), appear beside you after a door or teleport, wait at home when you ride (client sends `pet_follow off`), greet you at the door inside the chawl room or your flat, wander and nap on their own, fetch (throw, run, carry, return; the server rate-limits the reward). Care panel (E on the pet): needs bars, Pet, Play fetch / string, Feed, Bath, Take with me / Leave at home, Walk, Vet, Rename. Stray dog near the chawl gate; Bandra animal shelter with two cats (nearest street shop to Bandra station, not the rail corridor); Paws & Claws as the 37th mall store (level 2) with a breed panel. `outdoorPositions()` feeds traffic obstacles.
**Models:** dogs are the Rocketbox `dog_beagle` (indie dog tan, beagle, labrador 1.25× golden, pug 0.8× fawn) and `dog_shepherd` (German shepherd); they ship without clips, so `PetModel` probes the rig once to find each leg/tail/neck swing axis and animates gait, sit and lie procedurally. The cat is the CC0 Quaternius cat (`tools/models/convert-pets.mjs`, 3 draw calls, its own Idle and Walking clips), credited in README.
**Not built:** crowd reactions (peds pausing, kids waving); the "dog steals a vada pav" city event variant; pet bed use (the 5C furniture has no pet bed, so napping uses a fixed spot by the bed); pets inside the mall pet shop; partner's own (non-shared) pet is not visible to the other player; the story chapter 37 "adopt together" hook (the shared adoption is there: tick "Share with Anna" when adopting); labrador/pug differ from the beagle only by scale and tint (no snout bone work).

**As built: the partner sees your pet.** `PartnerView.pets` (the partner message, already sent whenever your save changes) lists your own pets that are out with you (`at: 'with_you'`, id/kind/name only). The partner's `Pets` client builds the same follow actor against the remote player's position (client-side follow, no extra traffic); it disappears as soon as the pet goes home (leave at home, or you board a train or vehicle). Shared pets were already visible to both. The partner can't open the care panel for your pet. Spawn also now picks a spot (behind, left, right, ahead) whose ground is level with the leader, so an animal doesn't appear inside a wall.
