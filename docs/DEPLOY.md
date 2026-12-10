# Deploying Mumbai Life (Phase 11)

The game is one Node process: it serves the built client and the map (brotli/gzip), the WebSocket at
`/ws`, and `/health`, all on one port. In production it keeps the world in SQLite with a rolling backup
history, and the world clock keeps running while nobody is online.

## What is ready (host-independent)

| Piece | How |
|---|---|
| Production mode | `NODE_ENV=production`: refuses to start without real passcodes (`npm run passcode -- <sarang\|anna> <passcode>`), no dev quests, no dev-seed fallback |
| Always-on world | `WORLD_ALWAYS_RUNNING=1` (the clock, NPCs, market and rent run while you are both away) |
| Database | `STORE=sqlite` (the production default): `DATA_DIR/world.db`, WAL mode, `node:sqlite` (built into Node 22, nothing to compile). The first start imports an existing `world.json` |
| Backups inside the database | Every save keeps one snapshot an hour (last 48) and one a day (last 30). `npm run backup:list` shows them |
| Backup files | `npm run backup` writes a dated, consistent copy of the whole database to `DATA_DIR/backups/` (safe while the server runs) |
| Restore | Stop the server, `npm run restore -- <snapshot id>` or `npm run restore -- <file.json>`, start it again (it refuses while the server answers on its port). In Docker: `docker stop`, then a one-off `docker run --rm -v mumbai-data:/data mumbai-life npm run restore -- <id>`, then `docker start` (Dockerfile header). The world it replaces is kept as a `pre-restore` snapshot |
| Config outside the code | `CONFIG_DIR` holds `accounts.json` (hashed passcodes); put it on the data disk |
| Behind a proxy | `TRUST_PROXY=1` so login throttling (5 wrong passcodes = 1 minute lock) uses the real client address (the last `X-Forwarded-For` entry, the one the proxy added). Publish the game port on 127.0.0.1 only (`-p 127.0.0.1:2567:2567`), or anyone could skip the proxy and fake the header |
| Container | `Dockerfile` (+ `.dockerignore`): one image, data and config in the `/data` volume, health check |
| HTTPS | `deploy/Caddyfile`: Caddy gets and renews the certificate itself and passes WebSockets through |
| No Docker | `deploy/mumbai-life.service` (systemd) |

Checked on this PC (6 Dec 2026): store import, hourly/daily rotation and pruning over 40 simulated days,
reopen, backup copy, list and restore (and undoing a restore); a production boot with real (hashed)
passcodes from a scratch `CONFIG_DIR`, always-running clock, brotli map files, and a full browser login and
play from the single port. Not checked here: the Docker image and Caddy (neither is installed on this PC).

## Environment

| Variable | Production value | Meaning |
|---|---|---|
| `NODE_ENV` | `production` | |
| `PORT` | `2567` | |
| `WORLD_ALWAYS_RUNNING` | `1` | |
| `STORE` | `sqlite` (default in production) | `json` keeps `world.json` |
| `DATA_DIR` | `/data` or `/var/lib/mumbai-life` | world.db, backups/ |
| `CONFIG_DIR` | `$DATA_DIR/config` | accounts.json |
| `TRUST_PROXY` | `1` behind Caddy/nginx/Cloudflare | |
| `NODE_NO_WARNINGS` | `1` | hides Node's "SQLite is experimental" notice |

## Where to run it (Sarang decides)

1. **A small VPS (recommended).** Always on, independent of the home PC. Hetzner CX22 (2 vCPU, 4 GB,
   about €4–5/month) or DigitalOcean/Linode at about $6. Install Docker and Caddy, point a domain at it
   (about ₹800–1,000 a year for a `.in` or `.com`), `docker build` + `docker run` (see the Dockerfile
   header), `caddy run`. About an hour the first time.
2. **This PC + Cloudflare Tunnel.** Free, HTTPS by Cloudflare, no open ports or router changes. But the
   world only runs while the PC is on, and the game shares the PC with everything else (CS2).
3. **A platform (Fly.io, Railway, Render).** Push the repo, they build the Dockerfile. Needs a persistent
   volume for `/data` (SQLite); about $5/month. Least server work, least control.

Data use: a first visit downloads about 1.3 MB of code (brotli) plus the map around you as you move; the
browser caches it afterwards. The world save is about 240 KB; with the snapshot history the database is
about 8 MB.

## Go-live plan (8 Dec 2026)

Only Sarang can do the steps marked **S**: they involve payment, accounts or passcodes.
1. **S** Commit the current work (Andheri pilot, vehicles, leak fix) when he says so. The server pulls from
   GitHub.
2. **S** Choose the host. The recommendation is still the VPS: Hetzner CX22 with Ubuntu 24.04. When
   creating it, add the laptop's SSH public key. Buy a domain and point an A record at the VPS's IP.
3. **S** On GitHub, add a read-only deploy key for the VPS, so the server can clone the private repo.
4. Planner/Opus, over SSH from this PC:
   - install Docker and Caddy, clone the repo, run `docker build`
   - put the domain into `deploy/Caddyfile`
   - start the container with the run line in the Dockerfile header, then `caddy run`
5. **S** Set both passcodes on the server himself (the `npm run passcode` one-off containers in the
   Dockerfile header). They are never sent through chat.
6. Smoke test from both phones: login, the map loads, Andheri, a ride, night. Then set up a daily
   `npm run backup` plus an rclone copy to Google Drive (cron).

Quick test option, no purchase: Cloudflare quick tunnel (`cloudflared tunnel --url http://localhost:2567`)
from this PC, with a production build and real passcodes. It gives a temporary public https URL while the
PC is on. It needs Sarang's OK, because it puts the game on the internet.

## After it is up

- Set both passcodes before the first start (Dockerfile header: one-off containers on the volume), then
  log in from both phones/PCs.
- Off-site copy: once a day run `npm run backup` (in Docker: `docker exec mumbai-life npm run backup`)
  and copy `DATA_DIR/backups/` somewhere else (rclone to Google Drive, or scp home). Keep a week.
- Updating the game: pull, `docker build`, `docker rm -f` + `docker run` again (the volume keeps the
  world). The server saves on SIGTERM, so a normal stop loses nothing.
