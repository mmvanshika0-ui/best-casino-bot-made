# Discord Casino Bot (Apirone Crypto + High-Res Visuals + Auto Rank Roles)

A modular TypeScript (`discord.js` v14) Discord casino bot featuring **Apirone API v2** fast crypto deposits & withdrawals, **live house liquidity dashboard (`/housebal`)**, **VIP wager progression line & automatic Discord role claiming (`/rank`)**, **provably fair HMAC-SHA256 verification**, and **high-resolution SVG-to-PNG rendered game visuals**.

## Features

- **Apirone Crypto Integration (`apirone.com`)**:
  - `/deposit` — Generates Apirone invoices & addresses (`ltc`, `trx`, `usdt@trx`, `usdt@bnb`, `usdt@ton`, `doge`, `btc`, `eth`) with automatic webhook crediting (`*ok*` callback protocol).
  - `/withdraw` — Playthrough check, address validation, daily per-user/global limits, live liquidity check, and instant payout via Apirone `transfer-key` (or admin queue above `AUTO_WITHDRAW_MAX_USD`).
  - `/housebal` — Queries live Apirone account balances and renders a custom PNG liquidity card in an embed.
  - Built-in **Sandbox Mode** (`APIRONE_SANDBOX=true`) for safe local testing before configuring live keys.
- **VIP Rank Line & Automatic Role Claiming (`/rank`)**:
  - Generates a glowing progress-line PNG image showing current rank, wagered total, and roadmap milestones (`Bronze` → `Obsidian`).
  - Whenever a wager threshold is crossed (shown directly after bets or in `/rank`), a **Claim Rank** button appears that credits bonus chips and automatically assigns the mapped Discord role.
- **15 Casino Games (with PNG Visuals & Interactive Buttons)**:
  - `/coinflip`, `/dice`, `/blackjack`, `/mines`, `/crash`, `/slots`, `/roulette`, `/hilo`, `/plinko`, `/limbo`, `/keno`, `/towers`, `/rps`, `/duel`, `/jackpot`
- **Economy, Fairness & Admin**:
  - `/balance`, `/profile`, `/vault`, `/tip`, `/convert`, `/daily`, `/weekly`, `/monthly`, `/rakeback`, `/promo`, `/referral`, `/rain`, `/leaderboard`, `/transactions`, `/withdrawals`, `/wager-req`, `/fairness`, `/verify`, `/self-exclude`, `/help`
  - `/admin` subcommands (`give`, `take`, `set-balance`, `freeze`, `unfreeze`, `wipe`, `credit-invoice`, `deposits`, `toggle-deposits`, `withdrawals`, `approve-withdraw`, `reject-withdraw`, `toggle-game`, `set-rank-role`, `create-promo`, `stats`, `audit-log`, `giveaway`)

## Setup

1. Copy `.env.example` to `.env` and fill in `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, and optionally `DISCORD_GUILD_ID` + `OWNER_IDS`.
2. Ensure your Discord bot has **Manage Roles** permission and its role sits **above** the rank roles you map via `/admin set-rank-role` or `.env`.
3. Install, build, deploy slash commands, and start:

```bash
npm install
npm run build
npm run deploy-commands
npm start
```

4. Run the test suite:

```bash
npm test
```
