# Ashen Duel server

Colyseus 0.18, TypeScript, SQLite (`node:sqlite`, built into Node 24 and later, so nothing to compile).

```
npm install
npm start          # http://127.0.0.1:2567, this computer only
npm test           # uses its own port and a database in memory
npm run typecheck
```

Settings are in `.env.example`. The database is `.ashen-duel/ashen-duel.db` in your user folder, on purpose not in OneDrive.

| Where | What |
| --- | --- |
| `src/rooms/ArenaRoom.ts` | One 1v1 match: codes, host settings, reconnects, score. Relays the packets of `js/net-p2p.js` |
| `src/rooms/BrawlRoom.ts` | Lobbies of up to 4: 2v2 and free for all, best of 5. Teams, clock, rounds, score. The game's side is `../js/brawl.js` |
| `src/rooms/SwitchboardRoom.ts` | Story co-op and invasions: does the job of PeerJS for `js/net-world.js`, and passes the packets on unread |
| `lobby` in `src/app.config.ts` | Colyseus' own `LobbyRoom`: the live list of public rooms |
| `src/db/store.ts` | Accounts, characters, stats, inventory, worn gear |
| `src/game/rules.ts` | Rosters and level costs, copied from the game. A test fails when the two drift apart |
| `src/http/routes.ts` | `/account`, `/characters`, `/characters/:slot/equip`, `/characters/:slot/level` |
| `../js/net-colyseus.js` | The game's side |

## Online from this PC, for the staging site

```
node go-online.mjs
```

Starts the server, opens a Cloudflare tunnel and posts its address on staging. `Start-AshenDuel-Server.bat` on the Desktop does this with a double-click. Closing the window takes it offline.

## What is safe and what is not yet

- Saves: no request carries a save. Gear must be owned, levels must be paid for, and only server code can call `addCinder()` and `grantItem()`. Nothing calls them yet.
- Fights: each game still judges its own hits, and the score comes from what players report about themselves. Treat results as unranked until combat runs here.
- Browser saves (`ashen_duel_saves_v1`) are never imported, because they can be edited.

## Before hosting it for others

- Put it behind HTTPS, set `HOST=0.0.0.0`, then set `ONLINE_LIVE` in `js/net-colyseus.js`.
- Limit requests per address at the proxy, above all `POST /account`: the server has no limit of its own.
- Back up the database file.
- A guest account is a secret in the browser. Clearing site data loses it, so add a real sign-in first if characters are to last.
