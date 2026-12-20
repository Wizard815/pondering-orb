# Pondering Orb

[![License: PolyForm Shield 1.0.0](https://img.shields.io/badge/license-PolyForm%20Shield%201.0.0-blue)](LICENSE)

A self-hosted homelab command center, styled as a wizard's tower. One page to
see what you're working on, what's due, how the lab is doing and what the day
holds, with the Golem, an assistant that can read all of it.

One Orb is one person. For someone else, run a second container with its own
folder, `.env` and port.

## What's in it

Every page is a grid of panels you can move, resize, hide and add in **Edit
layout**. Drag a tab onto another to show two pages side by side.

| Tab | What it shows |
| --- | --- |
| **Links** | A grid of icons for every app with a web page: the Unraid server's containers (with Unraid's WebUI address and icon), the apps list, and links you add. Hide, rename, give another address (a container port or any URL), sort into categories and drag into place |
| **Main** | The Golem, favorite projects, open and top-priority tasks, today's family calendar, the log, chores, uptime, UpstreamManager, system, and a panel per app (with live views for Plex, SABnzbd, Firefly III and Omi) |
| **Daily** | The morning brief, written by the Golem from the weather, news, your watchlist, tasks, chores, bills and every calendar; weather for your places, news from your feeds (with Ground News coverage links), markets you can edit and click for rated news; plus Today and This week |
| **Journal** | One page per day: Orb's log of the day (money spent and earned, tasks and chores done, commits, UpstreamManager requests, Hermes Studio agent work, Omi's recap, alerts), your notes, and handwritten pages (BOOX exports or photos of paper) read by your vision model; each day can go to the wiki |
| **Projects** | Kanban board (next, active, blocked, paused, shipped) and the log; each project has a page with its tasks, log, wiki note, repository and linked chats |
| **Agents** | Hermes Studio chats working on your plans: watch them, or send a project or task to a new one (Ekko, Hermes or a coding agent) |
| **Ideas** | Milaclone (Miladash) in place: boards, mind maps and drawings (`MILACLONE_URL`) |
| **To-do** | CalDAV task lists with priorities, plus dayGLANCE's tasks |
| **Wiki** | The LLMWIKI vault: tree, notes, search, section edits, related links |
| **Calendar** | Month and next two weeks: your events, the family calendar, CalDAV calendars, task due dates and chores |
| **Picks** | Daily stock research, a verdict per stock from your self-hosted decision model, your call with an amount, an order on Robinhood when you confirm it, and what every pick did afterwards, decision ideas for what you hold (from Coinpile) and your watchlist at times you set |
| **Money**, **Coinpile**, **Omi** | Optional full pages for Firefly III (this month, bills, budgets, accounts, piggy banks, transactions), Coinpile (savings, goals, alerts, maturities, forecast) and Omi (`page: true` in the apps YAML) |
| **Upkeep** | UpstreamManager's repos, approval requests and daily check, and your chores |
| **Uptime** | Monitors from an Uptime Kuma status page |
| **System** | btop-style cores, memory, disks and containers (with CPU and memory), or real btop |
| **Settings** | Connections, Golem, scripts (built-in jobs run by hand or on a cron schedule), appearance and themes, which pages show, Daily page, stock picks, Robinhood, apps YAML, what's waiting to sync |

Pages that need an app you haven't set up stay out of the tabs: Agents (Hermes
Studio), Wiki (the vault mount or its REST key), Upkeep (UpstreamManager, or
any chores), Uptime (Uptime Kuma), Picks (stock picks turned on) and Ideas (Milaclone). Settings →
Pages can always show or hide any page except Main and Settings.

### The Golem

The assistant on Main. It runs on any OpenAI-compatible endpoint: a local
model (Argos, llama-server, Ollama) or a frontier API such as OpenRouter. It
streams its replies. With tools it reads projects, logs, tasks, chores, the
wiki, linked chats, ALLGlance, Firefly III and Omi. When writing is allowed,
it adds logs and tasks and completes them. Settings → Golem picks the model
and whether it may write.

## Integrations

Each one is optional; leave its address empty and its panels say so.

| App | What Orb does | Doc |
| --- | --- | --- |
| **ALLGlance** gateway | Tasks over vikunja's CalDAV at the gateway's `/dav` (read and write, priorities kept), the family calendar (dayGLANCE: read, and add events), lastGLANCE chores, lifeGLANCE milestones | [docs/allglance.md](docs/allglance.md) |
| Any **CalDAV** server | Task lists, chores (as recurring to-dos) and calendars; changes that fail wait in a retry queue | [docs/backend.md](docs/backend.md) |
| **LLMWIKI** (Obsidian Local REST API) | Reads the vault (mounted read only); writes only through the REST API, following the vault's rules; a daily digest line if you want one | [docs/backend.md](docs/backend.md) |
| **UpstreamManager** | Repos, approval requests (approve part of one), daily check, fetch, new commits logged per project | [docs/backend.md](docs/backend.md) |
| **Hermes Studio** | Chats linked to projects; work sent to Studio on the Agents tab, with its status reported back | |
| **Unraid Management Agent** | Read only: every container, its state, port mappings and updates, for the Links page; suggests addresses for Orb's other connections from what's running | [docs/links.md](docs/links.md) |
| **Uptime Kuma** | Monitors from a public status page | |
| **Cloudflare tunnel and Access** | Read only: the Tunnel page lists every public hostname, where it goes, the Access app and policies guarding it, sign-ins, and which system of the C.E.N.T.E.R stack it is; links open the Cloudflare dashboard | [docs/tunnel.md](docs/tunnel.md) |
| **Firefly III** | Read only: this month (net worth, spent, earned, left to spend), bills due and paid, budgets, piggy banks, accounts, transactions and search; bills also show in Today and This week, and in the brief. Bank data reaches Firefly through [plaid-firefly-connector](https://github.com/Wizard815/plaid-firefly-connector) | [docs/companions.md](docs/companions.md) |
| **Coinpile** | Read only: what you share with the Orb: savings (free vs set aside), goals, alerts (a bank to sign in again, CDs maturing), the spending forecast, Robinhood value; joint accounts count your share only in savings and net worth; never a linked person's numbers | [docs/companions.md](docs/companions.md) |
| **Omi** (omi-local) | Read only: daily recaps, conversations, memory search; its action items come through CalDAV, once | [docs/companions.md](docs/companions.md) |
| **Robinhood** | Its Trading MCP (OAuth): the agentic account, and orders for picks you approve, within caps you set | [docs/picks.md](docs/picks.md) |
| **Plex**, **SABnzbd** | Live panels | |
| Agents (MCP) | `POST /mcp` with a token: projects, logs, tasks, chores. An agent token can also read the money panels (Coinpile, Firefly III) and ask Golem, so give one only to agents you trust with that | [docs/backend.md](docs/backend.md) |

Every key stays on the server. Settings and the apps YAML only name the
environment variable that holds it.

## Apps for Windows, Linux and Android

Orb in its own window or on your phone, at your tunnel's address
(`https://orb.thefellashub.com`) or the LAN: notifications without ntfy, a tray
icon, `Ctrl+Alt+O` from anywhere, a small always-on-top glance, home-screen
widgets (services, today, tasks with a tick, media), a Quick Settings tile and
Share → Orb. Download them from Releases (**apps-latest**); see
[docs/apps.md](docs/apps.md).

## Run it with Docker

```bash
git clone https://github.com/Wizard815/pondering-orb && cd pondering-orb
cp docker-compose.example.yml docker-compose.yml
cp .env.example .env                        # time zone, password, addresses, keys
cp config/orb.example.yaml config/orb.yaml  # optional: more settings
mkdir -p data && sudo chown 1000:1000 data  # Orb runs as uid 1000 and keeps orb.db here
docker compose pull                         # the published image (or skip this and add --build below)
docker compose up -d
```

Open `http://<host>:8095` and sign in with `ORB_PASSWORD`. Then go to
Settings → Connections and press **Test** on each app you use.

`docker compose pull` fetches `ghcr.io/wizard815/pondering-orb:latest`, which
GitHub Actions tests, builds and publishes from `main` (and `:<version>` from
a `v*` tag). A new GitHub package is private: make it public once (GitHub →
your profile → Packages → pondering-orb → Package settings → Change
visibility), or `docker login ghcr.io` first. To build it yourself instead,
skip the pull and run `docker compose up -d --build`. The image is multi-arch
(amd64, arm64), runs as a non-root user and has a health check.

What the compose file starts: one container, Orb. Inside it a read-only Docker
gate opens the socket for the System tab (it can list containers and nothing
else); Orb itself runs as `node` and can't open the socket. Everything else you
already run stays where it is; Orb reaches it by address. Optional extras:

```bash
docker compose --profile uptime up -d   # a bundled Uptime Kuma (then UPTIME_URL=http://uptime-kuma:3001)
docker compose --profile btop up -d     # real btop as a web terminal for the System tab
```

### `.env`

Start from [`.env.example`](.env.example). Values here never reach the browser.

| Variable | What it is |
| --- | --- |
| `TZ` | Your time zone, e.g. `America/Chicago`. It decides what "today" is for logs, chores, bills and the brief. Use the same one in your other apps. |
| `ORB_PASSWORD` | Sign-in for the web app (required) |
| `ORB_AUTHENTIK_GATE_SECRET` | Optional: behind Authentik, the shared secret the proxy sends as `X-Authentik-Gate`. With it set, Wizard's Authentik login opens the Orb with no password (group `ORB_AUTHENTIK_GROUP`, default `admin`; only `ORB_AUTHENTIK_USERS` if set) |
| `ORB_API_TOKENS` | `name:token` pairs for agents and `/mcp`, e.g. `hermes:abc,claude:def`; the name is recorded on what each one writes |
| `ORB_PORT`, `ORB_HOSTNAME` | The host port (default 8095) and the name the System tab shows |
| `MILACLONE_URL` | Milaclone's address as your browser reaches it, for the Ideas tab |
| `UNRAID_URL`, `UNRAID_TOKEN`, `UNRAID_LINK_HOST` | The Unraid Management Agent (`http://tower:8043`), its API token, and optionally the address app links use |
| `ALLGLANCE_URL`, `UPSTREAM_URL`, `UPTIME_URL`, `HERMES_URL`, `HERMES_PUBLIC_URL`, `ARGOS_URL`, `WIKI_URL` | Addresses of your apps. Empty means not used. Use a container name if Orb shares the app's network, else `http://<host>:<port>`. |
| `UPTIME_KUMA_USER`, `UPTIME_KUMA_PASSWORD`, `UPTIME_PORT` | An Uptime Kuma admin login, used only by Settings → Scripts → *Watch sites and apps in Uptime Kuma*, and the bundled Uptime Kuma's host port (default 3001) |
| `LLMWIKI_VAULT` | The vault folder on this host, mounted read only |
| `CALDAV_USER`, `CALDAV_PASSWORD` | Your CalDAV login; with ALLGlance, your vikunja login |
| `ALLGLANCE_TOKEN` | The gateway's `GATEWAY_TOKEN` |
| `WIKI_API_KEY` | Obsidian Local REST API key, or for a family vault (`WIKI_URL` ending in `/family`) your own person token |
| `HERMES_USER`, `HERMES_PASSWORD` | A Hermes Studio user for Orb |
| `OPENROUTER_API_KEY` (or any name) | A frontier model key, named in Settings → Golem |
| `DECIDER_KEY` (or any name) | Key for your self-hosted decision model, if it needs one |
| `TIINGO_API_KEY` | Free key for stock prices (else Yahoo, then Stooq) |
| `FIREFLY_TOKEN`, `COINPILE_TOKEN`, `OMI_DEV_KEY` | A Firefly III Personal Access Token, a Coinpile token with the `orb` scope, and a read-only Omi key |
| `PLEX_TOKEN`, `SABNZBD_API_KEY` (or any name) | Keys for live app panels, named in the apps YAML |
| `BTOP_AUTH` | Optional `user:password` for the btop terminal |

Where settings live: addresses and keys in `.env`; anything else you'd rather
keep in a file in `config/orb.yaml` (a value there wins over the same one in
`.env`); everything else in Settings, saved in `data/orb.db`.

### Reaching your other apps

Orb's container is on its own network. To use container names such as
`http://hermes-studio:6060`, join the networks those apps are on: in
`docker-compose.yml`, add them to the `orb` service's `networks:` and declare
them as `external: true` at the bottom (the file has an example). Apps in
another compose project or on another machine just need
`http://<host>:<port>`.

### Updating, backups

```bash
docker compose pull && docker compose up -d   # or: git pull && docker compose up -d --build
```

Everything Orb keeps is in `data/orb.db` (SQLite). Back up the `data` folder
and `.env`. Stopping the container cleanly is enough for a consistent copy.

### If something's wrong

- **"can't write to its data folder"** on start: run `sudo chown 1000:1000 data`.
- **A tab says an app isn't set up**: its address is empty; set it in `.env`
  or Settings → Connections, then **Test**.
- **The System tab shows no containers**: `/var/run/docker.sock` isn't mounted
  (the log says "docker gate listening" when it is).
- **Days roll over at the wrong hour**: set `TZ` in `.env`. Settings → Logs
  shows the zone in use.

## Security

- Sign in with `ORB_PASSWORD`. Agents use tokens from `ORB_API_TOKENS`, and
  they can't change settings, decide stock picks or place orders.
- Orb's apps sign in once with the password and keep their own key; remove a
  lost device in Settings → Devices.
- Ten wrong passwords from one address lock that address out for ten minutes.
  Behind a reverse proxy every browser shares the proxy's address, so the wait
  is shared too.
- With neither set, Orb is open to anyone who can reach the port. That's only
  for a private LAN, and the server warns about it on start.
- Requests from other websites are refused, and the Docker socket is only
  reachable read-only through the proxy.
- Firefly III, Coinpile and Omi are read only. Robinhood orders need your confirmation
  each time, stay within your caps, and are off until you turn them on.
- Never put keys in `orb.yaml`, the apps YAML or Settings. Those only name the
  environment variable that holds the key.

## Develop

Node 22.13 or newer.

```bash
npm install
npm run dev     # server on :8095 (restarts on change), web on :5173 with the API proxied
npm test        # server tests and the web type check
npm run build   # server/dist and web/dist
```

- `server/`: Node + TypeScript + Fastify, with Node's built-in SQLite. It
  keeps Orb's records, talks to the other apps, runs the Golem, schedules the
  brief, research and syncs, and serves the API, `/mcp` and the web app.
- `web/`: React + Vite + TypeScript.
- `desktop/`: the Windows and Linux app (Electron), its own npm package.
- `android/`: the Android app (Kotlin, widgets, tile).
- `docker/btop/`: the optional btop terminal.
- `demo/index.html`: the original single-page demo, kept for history.

## Docs

- [docs/nginx-and-docker.md](docs/nginx-and-docker.md): which nginx folder to mount and how the paths line up, `docker-compose.override.yml`, and the Uptime Kuma script (sites, Orb's apps, containers).
- [docs/backend.md](docs/backend.md): what Orb owns and what it reads, the
  REST API, MCP tools, CalDAV, the wiki rules
- [docs/allglance.md](docs/allglance.md): the ALLGlance stack, priorities,
  the family calendar
- [docs/companions.md](docs/companions.md): Firefly III, Coinpile and Omi
- [docs/tunnel.md](docs/tunnel.md): the Tunnel page (Cloudflare tunnel and
  Access, read only)
- [docs/links.md](docs/links.md): the Links page and the Unraid Management
  Agent
- [docs/journal.md](docs/journal.md): the Journal, its day log and notes
- [docs/picks.md](docs/picks.md): the Daily page, stock picks, the decision
  model and Robinhood
- [docs/miladash.md](docs/miladash.md): the ideas board and Miladash
- [docs/apps.md](docs/apps.md): the Windows, Linux and Android apps,
  Cloudflare Access, notifications and widgets

Not in Orb, by choice: several users in one Orb (run one per person), and
mail (an early version is kept on the `mail` branch).

## License

Pondering Orb is source-available under the
[PolyForm Shield License 1.0.0](LICENSE). You can read, run, change and share
it for free, including at work. You can't sell it or offer it as a competing
product or hosted service without permission: open an issue titled
"License request" to ask. [docs/LICENSING.md](docs/LICENSING.md) explains it
in plain English. Versions published before the switch stay under MIT.
