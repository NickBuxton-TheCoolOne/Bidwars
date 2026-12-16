# 3810Final

**Bidwars** is a multi-tenant live bidding competition game: players compete in timed 15-second
rounds to build the highest score before the match ends.

- What the game does: [`SPEC.md`](SPEC.md)
- REST contract: [`openapi.yaml`](openapi.yaml)
- Engineering rules and locked stack: [`AGENTS.md`](AGENTS.md)
- Where every file lives: [`index.md`](index.md)

## Architecture

![Bidwars architecture: browsers reach the Fastify API server through a Cloudflare quick tunnel; the server and the round-resolution worker share SQL Server and a BullMQ queue on Redis](architecture.png)

- **Browsers** load the vanilla pages in `UI_Elements/` and poll the API every
  400 ms; there are no WebSockets.
- **Fastify API server** (`js/server.js`) serves those pages and the `/api` routes,
  and reads and writes SQL Server.
- **Round-resolution worker** (`workers/roundResolutionWorker.js`) is a separate
  process. When a match starts, the server queues a job for round 1 that comes
  due 15 seconds later. The worker scores the round, spawns the next item and
  queues the next round's job, until the match ends and the leaderboard is written.
- **Cloudflare tunnel** is only used by `npm run share`, to give players a
  public link: a named tunnel on your own domain if one is set up, otherwise a
  quick tunnel. Locally, browsers reach the server on `http://localhost:3000`.

## Requirements

- **Node.js 24.9 or newer** (`package.json` `engines`)
- **Microsoft SQL Server** reachable from your machine (see [SQL Server](#sql-server) below)
- **Redis 7** with the eviction policy set to `noeviction`, or BullMQ jobs can
  silently disappear (see [Redis](#redis) below)
- **`sqlcmd`** to run the migrations (`winget install sqlcmd` on Windows, `brew install sqlcmd` on macOS), or SSMS
- **`cloudflared`**, only for `npm run share` (see [Sharing the game](#sharing-the-game))

The commands below are for PowerShell on Windows. On macOS or Linux, use
[the commands for macOS and Linux](#macos-and-linux) instead.

### SQL Server

Any SQL Server 2019 or newer works. The quickest way to get one locally is Docker:

```powershell
docker run -d --name bidwars-sql -e "ACCEPT_EULA=Y" -e "MSSQL_SA_PASSWORD=<strong password>" -p 1433:1433 mcr.microsoft.com/mssql/server:2022-latest
```

The SA password must be at least 8 characters and use three of: upper case,
lower case, digits, symbols, or the container stops on startup. On Apple
Silicon Macs the image runs under emulation; turn on "Use Rosetta" in Docker
Desktop's settings.

You can put `sa` and its password in `DB_USER` / `DB_PASSWORD`, or create a
login just for the app (run this after step 4 below, with `-d <database>`):

```sql
CREATE LOGIN bidwars WITH PASSWORD = '<strong password>';
CREATE USER bidwars FOR LOGIN bidwars;
ALTER ROLE db_owner ADD MEMBER bidwars;
```

### Redis

Run Redis 7 in Docker with the required eviction policy:

```powershell
docker run -d --name bidwars-redis -p 6379:6379 redis:7 redis-server --maxmemory-policy noeviction
```

On a hosted Redis, set the eviction policy to `noeviction` in its settings.
To check the Docker container (should print `noeviction`):

```powershell
docker exec bidwars-redis redis-cli CONFIG GET maxmemory-policy
```

## Setup

1. Install dependencies:

   ```powershell
   npm install
   ```

2. Copy the environment template and fill in every `TODO` value:

   ```powershell
   Copy-Item .env.example .env
   ```

   `.env` is git-ignored. Never commit it. For `SESSION_SECRET`, generate a
   random 64-character hex string with:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

   Leave `DB_ENCRYPT=false` and `DB_TRUST_SERVER_CERTIFICATE=false` for a local
   or Docker SQL Server. If you set `DB_ENCRYPT=true`, also set
   `DB_TRUST_SERVER_CERTIFICATE=true`: a local SQL Server uses a self-signed
   certificate, and the connection fails with "self-signed certificate" otherwise.

3. Check that Redis answers (should print `PONG`):

   ```powershell
   node --env-file=.env -e "const R=require('ioredis'); const r=new R({host:process.env.REDIS_HOST,port:+process.env.REDIS_PORT,password:process.env.REDIS_PASSWORD}); r.ping().then(p=>{console.log(p); return r.quit();}).catch(e=>{console.error(e.message); process.exit(1);})"
   ```

4. Create the database (use the name you put in `DB_NAME`):

   ```powershell
   sqlcmd -S localhost -U <user> -P <password> -C -b -Q "CREATE DATABASE <database>"
   ```

5. Run the database migrations in `db/migrations/` in numeric order
   (0001–0007) with `sqlcmd` or SSMS — the scripts use `GO` batch separators.
   With `sqlcmd`, pass `-I`: it turns `QUOTED_IDENTIFIER` on, which the filtered
   index in `0002` requires (SSMS has it on already). Without it, 0002 fails with
   "CREATE INDEX failed because the following SET options have incorrect settings".

   This runs all of them in order and stops at the first one that fails:

   ```powershell
   Get-ChildItem db/migrations/*.sql | Sort-Object Name | ForEach-Object { sqlcmd -S localhost -d <database> -U <user> -P <password> -C -b -I -i $_.FullName; if ($LASTEXITCODE) { throw "Migration failed: $($_.Name)" } }
   ```

6. Create an admin account (admins are never created through the API or UI):

   ```powershell
   npm run seed:admin -- <username>
   ```

   It prompts for the password (12 characters or more) without echoing it (or
   reads `ADMIN_PASSWORD` if set) and refuses to touch a username that already exists.

7. Start the game:

   ```powershell
   npm run share
   ```

   This starts the server, the round-resolution worker and a Cloudflare
   tunnel, then prints the public link players open: your own domain if you
   set one up (see [Sharing on your own domain](#sharing-on-your-own-domain)),
   otherwise a random `https://….trycloudflare.com` address. Ctrl+C stops all three. To play only on your own machine without
   `cloudflared`, run `npm start` and `npm run worker` in two terminals and open
   `http://localhost:3000`. Both are needed: without the worker, rounds never end.

Load environment variables with Node's built-in `--env-file=.env`;
the project does not use `dotenv`.

## Sharing the game

`npm run share` needs `cloudflared` installed:

- Windows: `winget install --id Cloudflare.cloudflared`. If a terminal was
  opened before the install, it may not have the updated `PATH` yet; the script
  also looks in `C:\Program Files (x86)\cloudflared\`.
- macOS: `brew install cloudflared`
- Linux: install the package for your distribution from
  [cloudflare/cloudflared releases](https://github.com/cloudflare/cloudflared/releases).

The quick-tunnel address changes every run and works only while the script is running.
Chrome may show a red "Dangerous site" warning on the staff login page of a
quick-tunnel address, because throwaway `trycloudflare.com` addresses with a
password form look like phishing. Sharing on your own domain avoids this.

### Sharing on your own domain

A named tunnel gives the game a fixed address such as `https://play.example.com`
that stays the same every run. The domain must use Cloudflare for its DNS (add it
to a free Cloudflare account and switch its nameservers to the ones Cloudflare
gives you). Then, once:

1. Sign `cloudflared` in to your Cloudflare account (opens a browser; pick the domain):

   ```powershell
   cloudflared tunnel login
   ```

2. Create the tunnel. This saves its credentials in your user folder
   (`.cloudflared\`), outside the repo:

   ```powershell
   cloudflared tunnel create bidwars
   ```

3. Point a hostname on your domain at the tunnel:

   ```powershell
   cloudflared tunnel route dns bidwars play.example.com
   ```

4. Add both to `.env`:

   ```
   TUNNEL_NAME=bidwars
   PUBLIC_URL=https://play.example.com
   ```

From then on `npm run share` runs `cloudflared tunnel run --url http://localhost:<PORT> bidwars`
and prints `https://play.example.com`. The address only answers while the script
is running. Remove the two lines from `.env` to go back to a quick tunnel.

## macOS and Linux

The same steps in a bash or zsh terminal:

- Copy the environment template: `cp .env.example .env`
- Generate `SESSION_SECRET`: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
- Check Redis: the `node --env-file=.env -e "…"` command in step 3 works unchanged.
- Create the database: `sqlcmd -S localhost -U <user> -P <password> -C -b -Q "CREATE DATABASE <database>"`
- Run all migrations in order, stopping at the first failure:
  `for f in db/migrations/*.sql; do sqlcmd -S localhost -d <database> -U <user> -P <password> -C -b -I -i "$f" || break; done`
- Install `sqlcmd` on macOS: `brew install sqlcmd`. On Linux, follow Microsoft's
  instructions for your distribution, or run it inside the SQL Server container:
  `docker exec -it bidwars-sql /opt/mssql-tools18/bin/sqlcmd …` (copy the
  migration files in first with `docker cp db/migrations bidwars-sql:/tmp/migrations`).
- Install `cloudflared`: see [Sharing the game](#sharing-the-game).
- Seed the admin, start the game and run tests with the same `npm` commands as above.

## Scripts

| Command | What it does |
| --- | --- |
| `npm start` | Start the Fastify server (`js/server.js`) |
| `npm run dev` | Start the server and restart on file changes |
| `npm run worker` | Start the round-resolution BullMQ worker (needs SQL Server and Redis) |
| `npm run share` | Start the server, the worker and a Cloudflare quick tunnel, then print the public `https://….trycloudflare.com` link players open (needs SQL Server, Redis and `cloudflared`; Ctrl+C stops all three) |
| `npm run seed:admin -- <username>` | Create an admin account (prompts for the password) |
| `npm test` | Run all Jest tests |
| `npm run test:contract` | Run only the OpenAPI contract tests |
| `npm run test:e2e` | Run the end-to-end test against a running server and worker (skipped unless `E2E_BASE_URL` is set; see the file header) |
| `npm run lint` | Lint every JavaScript file with ESLint |

CI (`.github/workflows/ci.yml`) runs on every push and pull request to `main`. The `test` job syntax-checks and lints all JavaScript and runs the Jest tests. The `e2e` job starts SQL Server and Redis containers, applies the migrations, seeds an admin, starts the server and worker, and runs `npm run test:e2e`.

## Agentic toolstack

This project is built with AI coding assistants (Claude Code and others). Rules
every assistant follows are in [`AGENTS.md`](AGENTS.md); `CLAUDE.md` points
there. Commits largely written by an AI carry a `Co-Authored-By:` trailer
(`AGENTS.md` §4).
