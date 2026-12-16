# uiComponents.md — Required UI Components

> A checklist of every UI component the game needs, taken from
> `SPEC.md` and the `/state` schema in `openapi.yaml`. Build to the Figma designs
> (`AGENTS.md` §2). If this list and `SPEC.md` disagree, `SPEC.md` wins.

## 1. Central display (host screen)

| Component | Shows / does | Data source | Spec ref |
| --- | --- | --- | --- |
| Match timer | Countdown to match end | `matchEndsAt`, `serverTime` | §1.1, §7 |
| Round timer + round number | 15-second countdown and "Round N / total" | `roundEndsAt`, `currentRound` | §1.1, §7 |
| Item card (one per open item) | Points value, rounds left as a boxed big number with a small "rounds left" caption (warning colours on the last round), current bid + holder nickname ("No bids" at 0; a newly spawned item shows the New tag there instead), highlight when newly spawned | `openItems[]` | AC-6, AC-7 |
| Winner reveal | Winner nickname + winning total, or "No winner", when an item closes | `closedItems[]` | AC-8 |
| Live standings | Players ranked by score (no coins: `/state` doesn't expose them) | `players[]` | AC-10 |
| End match button | Ends the match early, with a confirm step | `POST /api/matches/{matchId}/end` | AC-15 |

Notes:

- Items have a lifetime in **rounds**, not seconds. An item's real time left is
  (`roundsLeft` − 1) full rounds plus the current round countdown, so the item
  "timer" shows rounds left, or combines the two.
- Never show sealed bids or other players' running totals (AC-4).

## 2. Player screen

| Component | Shows / does | Data source | Spec ref |
| --- | --- | --- | --- |
| Coin count | Current coins, pinned in the top-right corner of a sticky top bar (AC-22); spend animation on an accepted bid; +income animation at each round end | `me.coins`, `PlaceBidResponse.coins`, `settings.roundCoinIncome` | US-7, AC-8b, AC-12 |
| Score tally | Current score; points-won animation | `me.score` | US-5, AC-9 |
| Round + match timers | Time left to bid this round, and in the match | `roundEndsAt`, `matchEndsAt` | §7 |
| Item list with bid control (bid cards, mobile-first) | Each item: points (largest text), boxed rounds left, current bid + holder and **my running total** as large numbers, and a quick-bid control: − / + stepper prefilled with the smallest bid that takes the lead (`currentBid − myTotal + 1`), +1 / +5 / Max chips, typing still allowed, full-width "Bid N" button. No separate "min to lead" figure. One column on phones, a grid on wider screens | `openItems[]` (`myTotal`, `myBidThisRound`) | AC-1, AC-1b, AC-22 |
| Bid control rules | Bid button off when the amount is more than my coins, when it wouldn't beat the current bid, or when I've already bid on that item this round | `me.coins`, `myTotal`, `myBidThisRound` | AC-2, AC-3, AC-8c |
| My current bids | Items with `myTotal > 0`, each tagged *Leading* / *Outbid* / *Pending this round* | `openItems[]` | AC-4 |
| Bid rejected message | Toast for `409` / `422`: "not charged" | bid response | AC-2 |
| Item won/lost alert | "You won X for N pts" or "Lost to <nickname>" | `closedItems[]` | US-4, AC-8 |

## 3. Before the match

| Component | Shows / does | Endpoint | Spec ref |
| --- | --- | --- | --- |
| Player join form | Join code + nickname; separate errors for duplicate name, unknown code, match full, already started | `POST /api/matches/join` | AC-11 |
| Player waiting room | "Waiting for host…" + players who have joined so far | `GET /api/matches/{matchId}/state` | US-6 |
| Staff login form | Login for hosts and admins; error for disabled accounts | `POST /api/auth/login` | AC-17 |
| Create-match form | Round count (with "N rounds = m:ss" subtext showing the match length), starting coins, coin income, max players | `POST /api/matches` | AC-13, AC-13b |
| Host lobby | Large join code, player list, "N / max" count, Start button off until 2+ players | `/state` (`joinCode`, `players[]`), `POST /api/matches/{matchId}/start` | AC-13 |
| Join QR code | QR code of the join link (`index.html?code=…`) with the link as text under it; a warning when the host page is on `localhost` | `/state` (`joinCode`) | AC-13c |

## 4. After the match (everyone)

| Component | Shows / does | Endpoint | Spec ref |
| --- | --- | --- | --- |
| Final scoreboard | Players ranked; winner(s) marked (ties allowed); points behind winner; items won; coins spent | `GET /api/matches/{matchId}/results` | AC-18 |
| Score-over-time graph | Line graph of score per round, one labelled line per player, drawn in plain SVG or canvas (no chart library) | same | AC-19, AC-20 |
| All-time leaderboard | One row per player per match: nickname, score, date | `GET /api/leaderboard` | AC-14 |

## 5. Admin

| Component | Shows / does | Endpoint | Spec ref |
| --- | --- | --- | --- |
| Host list | Every host: username + Active / Disabled badge, ordered by username | `GET /api/admin/hosts` | AC-21 |
| Create host form | Username + password, no role field; new host appears in the list | `POST /api/admin/hosts` | AC-21 |
| Disable host control | Disable button on each active row in the host list, with a confirm step | `POST /api/admin/hosts/{hostId}/disable` | AC-21 |

## 6. Shared parts (no visible design)

- **Polling client:** requests `GET /api/matches/{matchId}/state` every 300–500 ms
  and works out countdowns from `serverTime` so timers don't drift (§7).
- **Session token storage:** separate tokens for player and staff.
- **Screen router:** switches screens on `status` (`lobby` → `running` →
  `finished`), so everyone moves to results when the match ends.
- **Connection-lost banner and error toasts.**

The animations are presentation only and aren't in `SPEC.md`. They should still be
in the Figma designs.
