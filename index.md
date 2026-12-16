# index.md — Repository Resource Directory

> Lists what exists and what the layout expects. Update this file
> whenever a file is created, moved or deleted (`AGENTS.md` §1). Check it here before
> creating a new file.

Legend: ✅ exists · 📝 stub, needs content · ⬜ not yet created

## Root

| Status | Path | Purpose |
| --- | --- | --- |
| ✅ | `readme.md` | Setup instructions & agentic toolstack |
| ✅ | `architecture.png` | Architecture diagram shown in the README (exported from FigJam) |
| ✅ | `SPEC.md` | Source of truth: scope, stories, acceptance criteria |
| ✅ | `AGENTS.md` | Agent rules, guardrails, coding conventions |
| ✅ | `CLAUDE.md` | Pointer to `AGENTS.md` (keep the two in sync) |
| ✅ | `index.md` | This directory |
| ✅ | `openapi.yaml` | Authoritative REST contract |
| ✅ | `package.json` | Dependencies & npm scripts |
| ✅ | `.env.example` | Required environment variables |
| ✅ | `.gitignore` | Ignore rules (`.env` ignored, `.env.example` kept) |
| ✅ | `eslint.config.js` | ESLint rules for all JavaScript (`npm run lint`) |
| ✅ | `.github/workflows/ci.yml` | CI: `test` job (syntax check, lint, Jest) and `e2e` job (real SQL Server + Redis) |

## `db/`

| Status | Path | Purpose |
| --- | --- | --- |
| ✅ | `db/migrations/0001_createStaffAccount.sql` | `staffAccount` table (hosts and admins) |
| ✅ | `db/migrations/0002_createMatch.sql` | `[match]` table, open-join-code filtered index |
| ✅ | `db/migrations/0003_createMatchRound.sql` | `matchRound` table (round windows, resolution claim) |
| ✅ | `db/migrations/0004_createMatchPlayer.sql` | `matchPlayer` table (per-match nickname, coins, score) |
| ✅ | `db/migrations/0005_createItem.sql` | `item` table (one spawn per round) |
| ✅ | `db/migrations/0006_createBid.sql` | `bid` table (accepted bids only) |
| ✅ | `db/migrations/0007_createLeaderboardEntry.sql` | `leaderboardEntry` table (finished-match scores) |

Scripts are strictly ordered, never edited after they ship; add a new numbered file instead.

| Status | Path | Purpose |
| --- | --- | --- |
| ✅ | `db/seeds/seedAdmin.js` | Developer-run admin seed (`npm run seed:admin -- <username>`); the only way to create an admin |

## `workers/`

| Status | Path | Purpose |
| --- | --- | --- |
| ✅ | `workers/roundResolutionWorker.js` | BullMQ worker for the `roundResolution` queue — resolves rounds, scores items, pays income, ends matches |

## `scripts/`

| Status | Path | Purpose |
| --- | --- | --- |
| ✅ | `scripts/shareGame.js` | `npm run share`: starts the server, the worker and a Cloudflare tunnel (a named tunnel on your own domain when `TUNNEL_NAME` / `PUBLIC_URL` are set, otherwise a quick tunnel), then prints the public link for players |

## `js/`

| Status | Path | Purpose |
| --- | --- | --- |
| ✅ | `js/server.js` | Fastify bootstrap; `app.db` / `app.queue` wired, closed on shutdown; registers the `auth`, `admin`, `leaderboard` and `matches` route plugins; serves the `qrcode-generator` browser script at `/vendor/qrcodeGenerator.js` for the lobby QR code (AC-13c) |
| ✅ | `js/config/db.js` | Shared `mssql` connection pool (`getPool`, `closePool`) |
| ✅ | `js/config/queue.js` | Redis connections and the `roundResolution` BullMQ queue |
| ✅ | `js/api/auth.js` | Staff login route |
| ✅ | `js/api/authHooks.js` | `authenticate` / `requireRole` RBAC preHandlers |
| ✅ | `js/api/authTokens.js` | Session token signing and password hashing helpers |
| ✅ | `js/api/admin.js` | Admin routes: `listHosts`, `createHost`, `disableHost` |
| ✅ | `js/api/leaderboard.js` | All-time leaderboard route |
| ✅ | `js/api/matches.js` | Match routes (create, join, start, state, bid, end, results) |
| ✅ | `js/TestingScripts/` | Jest route, RBAC, worker and OpenAPI contract tests — `admin`, `auth`, `authHooks`, `components` (frontend helpers), `e2e`, `healthz`, `leaderboard`, `matches`, `openapi`, `roundResolutionWorker`, `shareGame` (`*.test.js`); `e2e.test.js` needs a running server and is skipped unless `E2E_BASE_URL` is set (`npm run test:e2e`); `openapi.test.js` checks every documented response against `openapi.yaml` (`npm run test:contract`) |

## `UI_Elements/`

| Status | Path | Purpose |
| --- | --- | --- |
| ✅ | `UI_Elements/` | Vanilla HTML/CSS/JS views + polling client, served by Fastify at `/` |
| ✅ | `UI_Elements/index.html` | Player join form (AC-11); `?code=` pre-fills the join code (the lobby QR code links here, AC-13c) |
| ✅ | `UI_Elements/play.html` | Player screen: waiting room → bidding → results (`scripts/playPage.js`) |
| ✅ | `UI_Elements/staffLogin.html` | Staff sign-in for hosts and admins (AC-17) |
| ✅ | `UI_Elements/createMatch.html` | Create-match form (AC-13) |
| ✅ | `UI_Elements/host.html` | Host lobby (join code + join QR code, AC-13c) → central display → results (`scripts/hostPage.js`) |
| ✅ | `UI_Elements/results.html` | Final scoreboard + score graph (AC-18 to AC-20) |
| ✅ | `UI_Elements/leaderboard.html` | All-time leaderboard (AC-14) |
| ✅ | `UI_Elements/admin.html` | Host list, create and disable (AC-21) |
| ✅ | `UI_Elements/scripts/api.js` | REST client, per-tab player/staff sessions, `/state` poller with server-clock offset |
| ✅ | `UI_Elements/scripts/staffHeader.js` | Shared staff header (role badge, links, sign out) |
| ✅ | `UI_Elements/styles/screens.css` | Page layouts for the screens |
| ✅ | `UI_Elements/uiComponents.md` | Checklist of required UI components per screen, mapped to spec ACs |
| ✅ | `UI_Elements/styles/tokens.css` | Design tokens copied from the Figma file (colours, spacing, radius, effects, text-style classes) |
| ✅ | `UI_Elements/styles/components.css` | Styles for every Figma component and its variants |
| ✅ | `UI_Elements/scripts/components.js` | DOM builders for each component (`window.bidwarsUi`); pure bid/timer helpers are also `module.exports` for Jest |
| ✅ | `UI_Elements/componentGallery.html` | Dev page rendering every component with sample data (served by the `uiGallery` entry in `.claude/launch.json`, or at `/componentGallery.html` on the app server) |

## `prompts/`

| Status | Path | Purpose |
| --- | --- | --- |
| ✅ | `prompts/system_prompt.md` | Orientation & persona for AI sessions |

## Conventions

- Plain CommonJS (`require` / `module.exports`); no TypeScript, no ORM.
- `camelCase` for variables, functions, JSON properties and file names — the sole
  exceptions are the standard root docs (`SPEC.md`, `CLAUDE.md`, `AGENTS.md`,
  `README.md`).
- Note: `AGENTS.md`'s map spells this file `index.md` and the setup doc `readme.md`;
  on case-insensitive Windows they resolve to the same file. Keep lowercase.
