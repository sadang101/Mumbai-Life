# Mumbai Life

A private two-player life simulation set in a 3D Mumbai built from OpenStreetMap data.
See [ROADMAP.md](ROADMAP.md) for the plan, [docs/STORY.md](docs/STORY.md) for the story bible and
[docs/HANDOFF.md](docs/HANDOFF.md) for what's been built so far and what to test.

## Requirements

- Node.js 22+
- A modern browser (Chrome or Edge recommended; Safari 17+ and Firefox work)

## Play

```bash
npm install
npm run dev
```

Open http://localhost:5173. For Anna to join from another device on the same Wi-Fi, open
`http://<your-PC-IP>:5173` on her device.

The map (`client/public/map/`) and the character models (`client/public/models/`) are already built and
included, so nothing else needs downloading to play.

## Passcodes

Only two accounts exist: `sarang` and `anna`. Set a real passcode for each:

```bash
npm run passcode -- sarang <your-passcode>
```

```bash
npm run passcode -- anna <her-passcode>
```

They are stored hashed in `server/config/accounts.json` (git-ignored). Until you set them, development mode
uses the test passcodes in `server/config/dev-seed.json`. Production mode refuses to start without real ones.

## Controls

| Action | PC | Phone |
|---|---|---|
| Move | WASD / arrows | Left-side joystick |
| Look | Click once, then mouse | Drag on the right side |
| Run | Shift | RUN toggle |
| Jump | Space | JUMP |
| Interact (talk, buy, enter, board, drive) | E | USE / tap the prompt |
| Bag (eat and drink) | I | BAG |
| Skip ride (train / Uber) | J | — |
| First/third person | V | VIEW |
| Phone | P | 📱 |
| Mindicator map | M | Phone → Mindicator |
| Chat | Enter | — |
| Driving | W/S throttle and brake, A/D steer, Space handbrake, E get out | joystick |

## Developer cheats (development mode only)

Type these in chat (Enter): `/time 18:30`, `/day 5`, `/money 5000`, `/need hunger 10`, `/flag met_fatima`,
`/quest done p1_platform`, `/reset` (fresh save for you), `/tp Bandra` or `/tp fatima_stall` or `/tp 120 -340`.

## Production (one port)

```bash
npm run build
```

```bash
NODE_ENV=production npm start
```

This serves the game and the websocket on port 2567. Set `WORLD_ALWAYS_RUNNING=1` to keep the world clock
ticking while nobody is online (for an always-on host).

## Rebuilding assets (only if you change them)

```bash
npm run map:fetch     # re-download OpenStreetMap data for tools/osm/areas.json (20–40 min, resumable)
```

```bash
npm run map:build     # chunks, places, rail lines, road graph -> client/public/map/
```

```bash
node tools/models/fetch.mjs     # download Rocketbox avatars/animations (~1.2 GB, kept out of git)
```

```bash
node tools/models/convert.mjs   # convert to web GLB/JPG + binary animations -> client/public/models/
```

## Project layout

```
client/    Vite + TypeScript + Three.js + Rapier physics
  characters/  avatar loading, animation, VAT crowd baking
  game/        game loop, story director, jobs, transport, interactions
  world/       city chunks, sky, trains, traffic, crowd, interiors, vehicles
  ui/          HUD, phone + apps, dialogue, panels
server/    Node.js WebSocket server: login, world clock, life simulation, quests, saves
shared/    Protocol, game data (items, jobs, recipes, vehicles, rail timetable), story (quests, dialogues, NPCs)
tools/osm      OpenStreetMap download + map builder
tools/models   Rocketbox download + converter
docs/      Story bible, handoff notes
```

## Credits

- Map data © OpenStreetMap contributors (ODbL)
- Characters and animations: Microsoft Rocketbox avatar library (MIT License)
- Cat: "Animal Pack Vol.2" by Quaternius (@Quaternius), CC0 1.0 Universal (public domain), from https://opengameart.org/content/animated-animales-low-poly . Converted with tools/models/convert-pets.mjs; see client/public/models/pets/cat/LICENSE.txt. (The dogs are Rocketbox models, driven procedurally.)
- Engine: three.js (MIT), Rapier (Apache 2.0)
