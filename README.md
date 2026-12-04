# IPL 2027 Mock Mini Auction

A real-time, multi-participant IPL 2027 mock mini-auction application. It includes the retained squads and 282-player auction pool supplied in the two PDFs, a host console, team claiming, secure personal reconnect codes, live bidding, unsold nominations/re-auction, squad limits, purse reserve checks, and Playing XI + Impact Player submission.

## What's included

- `src/` — React application, routes, responsive dark-blue UI and reusable components.
- `server/` — Express + Socket.IO server, auction state machine, validation and SQLite persistence.
- `data/auction-players.json` — 282 auction players from the supplied six-page auction PDF; 39 sets, reserve prices in lakh and player profile fields.
- `data/retained-teams.json` — retained squads, salaries, overseas markers and remaining purses from the supplied retained-player PDF. PBKS is adjusted as requested: Marco Jansen removed, 18 players, 5 overseas, and ₹2,560 lakh remaining.
- `data/teams.json` — franchise names, theme colours and display metadata.
- `data/source-pdfs/` — the original PDFs for traceability.
- `scripts/validate-data.js` — data integrity check.
- `scripts/test-rules.js` and `scripts/test-storage.js` — test the bid thresholds, reserve rule, squad restrictions and real SQLite room/bidding/reconnect lifecycle.
- `server/rules.js` — shared server-side auction rule definitions.
- `Dockerfile` and `render.yaml` — deployment starting points.

Team emblems are original text/colour badges rather than copies of official IPL artwork. Player visuals are lightweight generated SVG avatar illustrations with subtle animation; they are not photographs or likenesses of the named cricketers. The data text is kept prominent, as requested.

## Requirements

- Node.js 22.13.0 or newer (`node:sqlite` is provided by Node itself from this version)
- npm 10 or newer

## Run locally

```bash
npm install
npm run check:data
npm test
npm run dev
```

Open `http://localhost:5173`. The Vite development server forwards API and Socket.IO traffic to the Node server on port `4000`.

1. Select **Host a room** and create an auction room.
2. Save the displayed **room code** and **host access key**. The host key is an administrator credential; do not share it with participants.
3. Participants open the same URL, enter the room code and their display name, and claim one of the available teams.
4. Each participant receives a unique 20-character personal access code. Use the **MY CODE** control in the top bar to copy it for another browser or device. Enter that code with the same 8-character room code to restore the participant identity and team. The code is also stored locally in that browser.
5. The host starts the auction from **Host controls**.

SQLite uses Node.js built-in `node:sqlite` (no `better-sqlite3` native addon or Visual Studio build tools required). Data is stored in `data/auction.sqlite` by default for local runs. Production deployments should mount a separate `storage/` volume so the volume does not hide the bundled `data/` JSON files. It is created automatically and survives application restarts on the same persistent filesystem.

## Production build

```bash
npm install
npm run build
npm start
```

The Express server serves the built website and Socket.IO from the same origin. Set `NODE_ENV=production`, `PORT` (provided by most platforms) and `DB_PATH` to a persistent disk location.

### Deploy so others can join online

This project is a complete deployable application, but it is not already hosted on a public domain. To make it available to other participants, deploy the folder to a Node hosting service:

- **Railway**: create a service from this folder/repository, use build command `npm install && npm run build`, start command `npm start`, add a persistent volume mounted at `/app/storage`, and set `DB_PATH=/app/storage/auction.sqlite`.
- **Render**: the included `render.yaml` is a starting blueprint. It declares a single web service and persistent disk. Review the selected plan and disk pricing in your Render account before deploying.
- **Docker**: `docker build -t ipl-auction .` then `docker run -p 4000:4000 -v ipl-auction-data:/app/storage ipl-auction`.

After deployment, share the public HTTPS URL and room code with participants. The host access key and personal access codes are separate from the room code.

**Important deployment constraint:** run one server instance with one shared persistent SQLite volume. Do not scale this SQLite version horizontally across multiple replicas. For a multi-replica deployment, migrate persistence and transactional auction actions to a shared database such as PostgreSQL before enabling horizontal scaling. A persistent volume is required; an ephemeral filesystem can lose room progress during redeploys.

## Auction rules implemented

All currency values are integer lakh values.

- Team size: maximum 25 players, including retained players.
- Overseas squad limit: 8 players.
- Mandatory purse reserve: ₹30 lakh for every unfilled squad slot. When bidding for a player, the bid is accepted only when the purse left after that purchase can still cover ₹30 lakh for every other remaining slot. Example: 3 slots and ₹100 lakh purse means the maximum bid is ₹40 lakh.
- Bid increments: below ₹200 lakh, ₹10 lakh; ₹200–999 lakh, ₹20 lakh; ₹1,000–1,999 lakh, ₹25 lakh; ₹2,000 lakh and above, ₹50 lakh.
- Each player gets a 10-second bidding timer; every valid bid resets it to 10 seconds. A SOLD or UNSOLD announcement is displayed for one second before the next player appears.
- The player list follows sets 1–39 in order; player order inside each set is randomized once per room and remains fixed for that room. Players within a set advance automatically after the one-second result announcement. At the end of each set, the auction pauses until the host clicks Start next set. The host can skip the current or a future set; skipped remaining players join the unsold pool.
- The host may start the auction before all teams have joined. The host can pause/resume, manually start each next set, skip a set, stop the auction, start unsold nominations, bid on behalf of a team, force a sale, correct purses and squads, assign/recover participant access codes, and submit a team lineup.
- After the main sets, each team still needing players can nominate up to five unsold players. The nominated players are randomized for an unsold round. Further rounds can be run until teams are full or the host makes a correction.
- Once every team has 25 players, Playing XI selection opens for 10 minutes. Each team submits 11 starters and 2 Impact Players, with at most 4 overseas selections in those 13. When all 10 teams submit early, results open immediately. At the deadline, submitted lineups become visible even if some teams did not submit.

## Host override notes

The host console is intentionally powerful for a live event: it can place the next valid bid on behalf of any team, skip the selected current or future set, force-award the current player at a manually entered price (bypassing ordinary purse/slot validation), adjust purse values, add host-created replacement players, remove players, transfer players, assign participant teams, regenerate a lost personal code and submit or update lineups on behalf of disconnected participants. Use overrides carefully; they may intentionally create a squad or purse state that ordinary bidding would reject.

## Security and backups

- Host and participant codes are generated using cryptographically secure random bytes. Only hashes are stored in SQLite.
- Personal codes act as credentials. A participant who has their code can resume that participant identity. Treat codes like passwords.
- The host can regenerate a participant's code if it is lost; the old code stops working.
- Back up the SQLite database file (and its `-wal`/`-shm` files when the server is live, or use SQLite's backup API) before making manual database changes.
- Do not expose the SQLite file, `.env`, host key or participant access codes publicly.

## Data notes

The auction master list is parsed from the PDF titled **TATA IPL 2027 - Auction List - 3.12.26**. Retained squads and salary cap values are from **TATA IPL 2027 - Retained Player List**. The retained PDF marks overseas players with `*`; country names are not listed there, so retained overseas players are labelled `Overseas` rather than being assigned an unsupported country. Auction-pool country, age, set, skills, caps, IPL history and reserve prices retain the values in the supplied auction PDF.

Run `npm run check:data` after changing the included JSON data to verify the expected 282 players, 39 sets, team counts and PBKS correction. Run `npm test` to exercise bidding increments, purse reserves, squad limits, the 10-second timer, SOLD / UNSOLD announcements, host-controlled set starts, early auction start and participant reconnects.


## Windows install note

This build uses Node's built-in SQLite module instead of `better-sqlite3`, so `npm install` no longer needs to download or compile a native SQLite addon. Use Node.js 22.13.0 or newer (your Node.js 22.17.0 is suitable). The built-in SQLite module may print an `ExperimentalWarning`; on Node 22 this is informational. The development command uses `scripts/dev.js` and does not require the `concurrently` package.


### Clean reinstall on Windows after the previous install error

Extract this updated ZIP into a **new folder** (recommended). If you are updating the existing folder instead, open Command Prompt in the project folder and remove the partial install first:

```bat
if exist node_modules rmdir /s /q node_modules
if exist package-lock.json del package-lock.json
npm install
npm run check:data
npm test
npm run dev
```

Your Node.js 22.17.0 is new enough. This version does not depend on `better-sqlite3`, does not compile a native SQLite addon, and starts the frontend and server without `concurrently`.
"# ipl-mockauction" 
