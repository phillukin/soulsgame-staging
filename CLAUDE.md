# Ashen Duel — Claude Rules

## Repos & Deployment (staging first)
- Remote `staging` = testing: `https://github.com/phillukin/soulsgame-staging.git`
- Remote `origin` = PRODUCTION, the live game: `https://github.com/phillukin/soulsgame.git`
- PULL FIRST on the user's computer (user's rule): changes made from his phone or the web are pushed to staging and do NOT reach his local folder. In a desktop or local session, before changing ANY file, download the latest staging `main` into the local folder (`git fetch` the staging remote, then `git pull --ff-only`; check its name with `git remote -v`). If local edits or commits get in the way, stop and ask him; never discard or overwrite them. A phone or web session, after pushing, tells him that his local copy is now behind.
- WARN ON A MISMATCH (user's rule): in a desktop or local session, after that fetch and before ANY change, compare the local folder with `staging/main` (commits both ways, uncommitted edits, `BUILD_VERSION`). If they differ, tell him FIRST, in plain words: both versions, which one is newer, and what differs. STAGING matters more than local: it is the true version. If local is only behind, warn, bring it up to staging, then go on. If local has anything staging lacks, warn, stop and ask; suggest keeping staging's version, but never throw local work away without his yes, and never push older local files over staging.
- Start all work from `staging/main`. When a change is finished, commit and push ONLY to `staging` `main`: `git push staging main`.
- NEVER push to production (any branch) unless the user explicitly says "Merge staging to live" or "Push to production". That covers one deployment, not later ones.
- A fresh clone of the staging repo names it `origin`. Fix that before any push, then check with `git remote -v`:
  `git remote rename origin staging && git remote add origin https://github.com/phillukin/soulsgame.git && git config remote.pushDefault staging`
- The two repos began with separate git histories. Before going live, show the user the file differences between them; never force-push.

## Stack & Hosting
- Static HTML/CSS/JS only (no bundler, no build step).
- Preserve exact `<script>` load order, DOM IDs, asset paths (`sfx/`, `background/`, `character/`, `effects/`, `creatures/`), and `#dungeon-design-rules`.

## File Map & Load Order
1. `index.html` (markup, `#dungeon-design-rules`, PeerJS, ordered scripts)
2. `css/styles.css`, `css/menus.css`, `css/frame-viewer.css`
3. `data/dialogue.json`, `data/sprite-packs.json` (generated)
4. `js/audio.js` -> `js/assets.js` -> `js/combat-ik.js` -> `js/no-blood.js` -> `js/weapons.js` -> `js/vfx-special.js` -> `js/greatsword-arts.js` -> `js/mace-arts.js` -> `js/bow-arts.js` -> `js/lighting.js` -> `js/blade-aura.js` -> `js/fires.js` -> `js/creatures.js` -> `js/dragon.js` -> `js/crimson.js` -> `js/beasts.js` -> `js/mob-arms.js` -> `js/voices.js` -> `js/npc-ai.js` -> `js/cutscene.js` -> `js/net-p2p.js` -> `js/net-colyseus.js` -> `js/input.js` -> `js/net-world.js` -> `js/net-areas.js` -> `js/brawl.js` -> `js/couch.js` -> `js/stats.js` -> `js/regions.js` -> `js/regions/*.js` (one per region, then `threshold.js`, which joins two) -> `js/forest.js` -> `js/passages.js` -> `js/depths.js` -> `js/ways.js` -> `js/ledge-scene.js` -> `js/collision.js` -> `js/hunt.js` -> `js/world-story.js` -> `js/vanguard.js` -> `js/ui-modals.js` -> `js/frame-viewer.js` -> `js/piece-editor.js` -> `js/relief.js` -> `js/lux.js` -> `js/main.js`

## Contracts (Do Not Break)
- `BUILD_VERSION`: `v4.79-DUEL`. Raise it on EVERY push so the user can tell which build they are testing. Update it together in: `js/main.js`, `index.html` (`<title>`, `#versionTag`, `#buildTag`, and `?v=` on every local script and stylesheet), and here.
- `SAVE_STORAGE_KEY`: `ashen_duel_saves_v1` (keep `migrateSaveX`, `worldV`, and `introEscaped` compatible)
- Region `roomId`, and boss/loot/bonfire/enemy ids: saves store them. Never rename or reuse one. Saves keep `bosses: [ids]`, plus the old `bossDefeated` for older builds.
- Staging and live share one origin, so they share the same browser saves: a save written by staging must still load in the live build.
- P2P packet shapes and PeerJS reconnect/heartbeat behavior

## Regions
- One region = one file in `js/regions/`, with its own coordinates from x = 0. Fields are described in `js/regions.js`; copy `undead-caves.js` for shapes. Add its `<script>` after the other regions.
- `activeRegion` is where the player is; change it only through `enterDungeonRoom(roomId, x, respawn, y)`. Never assume the caves: tunnel, cave-in and pit code must check `activeRegion.tunnel`.
- Each boss needs a unique `id` and an `arena`. NPCs and cutscenes take an optional `region`.
- Boss gates: an optional `gate: { x }` on a boss (all fields in `js/regions.js`) locks the player in for the fight. Its state lives only on the boss instance (`sealed -> open -> entering -> fight -> fading`), never in a save. Put `x` about 40 outside the arena edge, so the boss can reach every spot inside.
- A gated boss's art is NOT in `regionPacks()`: `updateGates()` fetches `bossPacks()` on approach and keeps retrying. The boss must stay undrawn and asleep while its gate is `sealed`.
- Anything new that moves the player by position must call `holdAtGate(fromX)`; anything new that picks targets must skip `gateShields(e)`.
- `gate.next: 'region_id'` starts loading that region once the fight begins (`preloadRegion()`). The Gravewarden's gate loads the Violet Grave this way.

- Options > Teleport to Shrine (`teleportToShrine()` in `js/ui-modals.js`) lists every region's `bonfires` by itself, named after their zone. It sets the checkpoint, and `introEscaped` to fit the side of the cave-in. Not while online.

- Options > Give All Items (`everything()` in `js/ui-modals.js`), for testing alone in story mode: fills the bag from the rosters, so new gear is in it by itself. The save keeps it. New kinds of item must be added there.

## World Map & Story Plan (the user's)
- Tutorial -> Hub. Hub -> Jungle Pass, Caves, and Swamp (diagonally down left). Caves -> Undead Castle and Secret Ruins -> Secret Sanctum. Undead Castle gives a key item for Jungle Pass. Jungle Pass -> Mountain Tops (locked, needs that key item) -> Skytop.
- LATER, do not forget: the cave-in's rubble is destroyed by a key item, an explosive found in the Undead Castle. From the castle the player drops down somewhere and lands back on the platform the Gravewarden kicked him off. Until then the tunnel stays shut both ways once `introEscaped` is true.

## The Hub (region `hub`, The Emberwood)
- `js/regions/hub.js` says what stands where, `js/forest.js` paints it. New games start at its far left (`newGameRegion()`); `START_REGION` is still the caves, where old saves belong.
- User's rules: the camp in the middle is safe, bandits outside it wear armor sets 1 to 3, tree houses hold loot, one secret cave with a mini-boss guarding rare loot.
- The ground line `TRAIL` makes the platforms and slopes. Jumps: a standing double jump reaches about 240 up; put boughs of one climb on the same side of the trunk, across it is too far. After moving any, test every jump both ways.
- `signs`: something to read. `loot` may have `chest: true` and `after: '<boss id>'`.
- Bandits are rig enemies with `head`, `helmet`, `sword`, `speed`. One with a `title` is a champion (`brawl()`, `champSlam()` in `js/world-story.js`): size, power, cuts in a row, a ground slam, and he fights once.
- Forest art: Gemini sheets on flat blue -> `python3 tools/key-blue.py in.jpg background/forest/<sheet>.webp`, boxes in `FOREST` in `tools/cut-sprites.py`, then `python3 tools/cut-sprites.py forest`. Pictures are named `f_<name>`. These packs are WebP at quality 90, not lossless.
- The Dragon Form is drawn in front of the houses (`overHouses()`, user's choice), and the houses, their bridges and ladder are drawn `HOUSE_DROP` lower, so that people stand well in on the boards (user's wish).
- Tree houses (`treeHouse()` in `hub.js`, kind `tree`): the user's painting of tree, boughs and room in one, plus a front wall that fades while you are inside. Cut by `cut_treehouse()`. No rope bridges or separate boughs on them.
- The hideout (`shack()`, kind `shack`): the user's broken house on stilts, two layers like the tree house, with three steps up to its door. It was painted with thick black outlines (the user noticed): `tools/thin-lines.py` thins them (`ruinhouse-thin.webp`, `ruinhouse_front-thin.webp`), and those are cut. House art should have fine, dark brown lines like the tree house.
- Every house (user's rule): the ONLY way in or out is its doorway, over its own steps, boards or boughs. Outside, everybody is drawn in FRONT of all of it (`houseBehind()`); the floor inside is a platform with `room`, there only for who is in (`ch.indoors`, `houseStep()` in `js/collision.js`). Platforms with `step` are walked up (towards the door, once on them by a jump or [W]) and down without a jump (`onStairs()`, `mobFloor()`). Enemies keep to the same rule in the web of `js/hunt.js`. A new house: `house()` in `hub.js`.
- The tree house was painted as pixel art and looked blurry (the user noticed): `tools/smooth-house.py` redraws it with clean lines (`treehouse-smooth.webp`, `treehouse_front-smooth.webp`), and those are cut. Check new sheets for blocks. Phones get the `small` set.
- `tools/clean-edges.py` smooths the ragged outline of the tree house's boughs and trunk in `treehouse-smooth.webp` (the user noticed). Run it ONCE on a freshly redrawn sheet, then `cut-sprites.py forest`.
- The trees (oak, maple, bare_tree) were shown bigger than their art and looked blurry at 1440p (the user noticed): `trees-sharp.webp` is `trees.webp` 1.5 times as big, redrawn with Real-ESRGAN (x4plus-anime, the ready-made ncnn-vulkan program; then down to 1.5), and that is cut. Phones get the `small` set, the old cut. Each set has its own light map, the big one enlarged from the small: the game reads a map pixel for pixel, so its size must fit the cut.
- Walking through a house's doorway, its near side passes in FRONT of you (user's wish): `door` outlines in `HOUSES` (`drawDoorway()` in `js/forest.js`), in the picture's pixels. Move them when the art changes.
- Bridges (`f_bridge`, made by `cut_bridges()` in `tools/cut-sprites.py`): posts at the edges of what they join, end planks lying ON those floors, drawn over the houses. Never cut a rope off in mid-air: the broken half has snapped, hanging ends (the user noticed all of this).
- Things standing on the ground must fit the strip of ground there is (about 50 px deep, 15 px of it in front of the walking line); the camp fire is drawn flat enough for it. Tufts fade at the foot (`rooted()`).
- Sheets of warm art go through `warm_up()`, which takes out the violet the blue background leaves behind.
- Cave entrances have NO doors in the forest (user's rule): `mouths` in the region, the open end of a bank with turf and rock breaking off over it, like the way into the secret cave. The forest shows into the opening and fades to dark over `LIP_SOFT`: never a straight black line, above or below the road (the user noticed).
- The bank over a mouth is closed underneath by `drawLipRock()` (`js/ways.js`), so nothing there fades (see Cave & Art Rules).
- A new cave: `cavern({ walk, roof, ... })`, one entry in `MOUTHS` per entrance, a bank 310 high in `TRAIL` (two points 4 apart, 325 flat on top), a ramp behind it (rules above `cavern()` in `hub.js`), `cover` along the bank's surface. The stump beside it is the step up onto the bank. Ramps start gently, or you get stuck at the top on the way out.
- The user wants caves deep and long, not one flat floor. `isles` in `cavern()` are floors above one another, `columns` the rock that carries them (no floor hangs in the air). Every shaft needs shelves 175 or less apart. After any change, test that every surface can be reached from the door AND left again. Dressing and braziers take the floor's y; without it they stand on the lowest one.
- Passages are painted in tiles of 700 x 700 (`preparePassage()` gives `bake(i, j)`), so depth costs phones nothing extra. Ask `passageFloor(P, x, y)` for a floor in there, never `P.walk` alone. Slopes are solid: only ledges can be dropped through.
- The hub's song is "Wind Through Broken Stone" (`song: 'autumn'`), with wind and the camp fire soft behind it. Camp people have one placeholder line each in `data/dialogue.json`; the merchant sells nothing yet.

- At a mouth the roof line jumps over 4 px. Never read it inside that step: `roofOf()` takes it whole. A jump on just that spot once pressed the player down through the floor (the user fell through). `holdInRock()` keeps the ends of a closed passage and the rock under a mouth solid.
- Masks painted in strips must use whole pixels of the canvas they are painted on (identity transform). Strips at fractions left black vertical lines all over the forest (the user noticed).

## The Undead Caves' Way (`js/regions/undead-caves.js`)
- User's rule: ONE jumping puzzle in the caves, the Weeping Chasm right before the Vine-Woven Gallery. No others (the pits of the cave-in chase and the climb out of the Broodmother's Hollow are no puzzles). After changing a ledge, test every jump both ways.
- The Horned Hall behind the gallery holds the mini boss `horned_vanguard` (`js/vanguard.js`, numbers in `VANGUARD`): the Lich Champion set with bone greaves (legs 19) and the Lich Bone Greatsword (user's choice), bigger, with the Orcish Cleaver's red lightning and the Impaling Charge (user's design). `then`, `rest` and `slam` in his line of the region are his cuts in a row, pause and share of ground slams. A missed or blocked charge leaves him open (`vg_skid`). He drops the cleaver (`loot_sword_2`); the Brass Broadsword (`loot_sword_5`) lies in the chasm.
- Rocks fall while he fights (user's wish): fourth entry of a `rockfalls` line = only while that enemy fights. They cost a champion 5 health and do not stagger him.
- `brain` on a rig enemy hands him to a function of his own before the ordinary code; `shield` gives him one.
- The gallery's shrine moved from x 12860 to 14300; loading sends old saves there (`js/ui-modals.js`).

## Levels, Cinder, Mana, Weights (`js/stats.js`)
- Its header holds the user's rules and how it hooks in; every number to tune is in `TUNE` and the tables below it. Story mode only: the arena and sandbox stay even, but uniques cost mana there too.
- Cinder comes from kills and is spent at shrines, once Old Maren (`camp_elder`) has explained it (flag `learned_cinder`). Saves already past the cave-in cannot walk back to her: she speaks out of the fire at their next rest. Death drops all of it, with one chance back (user's choice).
- Starter areas pay less cinder, later ones more, and every level costs clearly more than the last (user's rules): `cinder` / `cinderDeep` in each region file, `TUNE.cost`. Give every new region its `cinder`, higher than the one before it.
- Pace (user's choice): slow, a game of 30 to 40 hours. Everything built so far, cleared once, gives about level 18. New bosses and enemies pay by their health (`payFor()`); check that this stays true.
- Every unique, on any weapon, goes through `payArt(id)`; held ones drain with `drainArt()`. Mana returns VERY slowly and is capped, so uniques can never be spammed (user's rule).
- Every enemy attack passes its kind to `softened()` (`BLOW`), else it counts as an even mix of blunt, piercing and slashing. New enemies get their armor split in `foeSplit`.
- New weapons and armor need their numbers in `js/stats.js`: later in the list asks for more and gives more; high base damage has low scaling.
- A weapon you are not fit for still swings, but badly: half damage, no scaling, slow, no unique (user's choice).
- Saved in the field `prog`, which the live build ignores. Old saves start at level 1 with all their gear.
- Options > Add Levels (Test) opens the level menu without cost.
- The health, stamina and mana bars grow with their maximum (user's rule): `barLengths()`, `--w` and `--grow` in the CSS. Never set a bar's width directly.

## No Blood (`js/no-blood.js`)
- Options > No Blood, kept per device: all blood becomes black fog and smoke. Bodies still burst apart, and the Bleeding Dark keeps its flesh walls (user's choices). New blood must be a particle `isBloodBit()` knows, a decal through `drawFogDecal()`, or a picture listed in `syncBloodArt()`; ask `noBlood` for anything else.

## Hidden Passages
- A region's optional `passage` is an area underneath its ordinary ground (the Broodmother's Hollow under the Rim). Code: `js/passages.js`; fields: `js/regions.js`.
- A region may have several: `passages: [...]`, `closed: true` for one that is entered by `mouths` or doors (`js/ways.js`). `activeRegion.passage` is then the one nearest the player; for anybody else ask `passageAt(x)`.
- Both levels share x positions, so anything that looks things up by x must also ask `inPassage()` / `deep`: slopes, walls, enemies, targets, falling rocks, lights.
- A creature with a `title` is fought once: its id goes in the save's `bosses`, and its `drop` straight into the bag. It gets the boss health bar.

## Ways between Places (`js/ways.js`)
- User's rule: no teleport, fade or loading screen anywhere. You walk, the floor goes on, the camera follows. Light, song, wind and camera change by how far in you are (`passageDeep`, `caveShare()`, `AUDIO.setShare()`).
- The Undead Caves' entrance is the user's art in two layers (`w_mouth`, `w_mouth_front`), and the hub holds a moved copy of the first stretch of their tunnel (`js/regions/threshold.js`); the region changes at a `seam` inside it. After the cave-in rubble stands there (`cave_in_rubble`).
- Doors: a barrier with `kind: 'door', flag, dir`. Anybody opens it, from either side, for good; the host's world remembers it. None is placed yet: the user's door art (`w_door_0` to `_3`, `w_door_front`) waits for a place that wants doors.
- Through an open mouth or door you hit and are hit: ask `sameLevel(e)`, never compare `deep` with `inPassage()` alone.
- Seams: `surface: true` for one in the open. A seam only counts inside its own passage. A partner close behind the host crosses where he stands (`followHost()`).
- Art on magenta: `python3 tools/key-magenta.py in.jpg background/forest/<sheet>.webp`, then `python3 tools/cut-sprites.py ways`. Both layers of one thing are cut at the same corner and size.

## Hunting: No Free Kills (`js/hunt.js`)
- User's rule: there must be no terrain an enemy or mini boss will not go to. `minX`/`maxX` in a region file are only where one LIVES; after you it leaves them, follows along the floor and jumps between floors (`WEB`, `findWay()`), and walks home later. Its header explains the design, numbers are in `HUNT`.
- User's rule: led too far off its ground (`roam` for `tired` seconds) a mob gives up, runs back to the exact spot it was placed at and is reset there (`likeNew()`: full health, asleep). Struck on the way it turns on you again. Whoever loses you goes back to that spot too, fliers included.
- User's rule, stronger than the first one here: BIG ones (`isBig()`: mini bosses, bears, size over 1.2) jump small gaps only (`HUNT.big`). At a wide, high or deep one they look across (`balk`), go back to their spot, heal, and wait (`going: 'gap'`) until there is a way to you without such a jump.
- A jump cut short over a bank left an enemy inside it: `rockTop()` in `mobFloor()` (`js/lighting.js`) puts him back on top.
- User's rule: shrines are safe. `HUNT.ward` px on both sides nobody follows, unless you strike from in there; the camp never. No enemy lives within about 750 of a shrine, and a rise in the ground lies between. Keep both for every new shrine.
- Who is hurt from where he can never get to backs off and heals.
- New ground, walls, barriers and gates are in the web by themselves. After adding any, check that an enemy gets to a player standing on every surface near it. Enemies change `deep` when they follow into a cave.

## Body Collision
- `js/collision.js`. Story mode: `holdAtBodies()` stops the player at living enemies (swept, like `holdAtGate()`); `spreadBodies()` lets enemies make room. Rolling passes through everybody; jumping goes over. Bats, corpses, cutscenes and the cave-in chase are exempt; the dragon has his own stop.
- A new ground creature needs a `girth` in `CREATURES`, or it has no width. Keep every enemy's attack distance well above its `girth`.
- PvP: `holdAtRival()`. Each client moves only its own fighter, softly, with no packets of its own; never move `pvp.remote`. Rolls, the dead, an invisible opponent and a dropped link are exempt. Test changes with two clients and 40 to 300 ms of lag.

- Nobody ever walks through a wall (user's rule). House walls and railings are `walls` in a region (`treeHouse()` and `shack()` in `js/regions/hub.js`), kept by `holdAtWalls()`; nothing of a body or weapon shows on the wall's other side (`renderCharacter()`); a solid wall must not have an open doorway painted in it (`close_doorway()` in `tools/cut-sprites.py`); blows and shots stop there too. Give every new building its walls, keep enemies' `minX`/`maxX` inside one room, and check that every room can still be reached.

## The Fall & the Hollow Wyrm
- The Gravewarden's gate has `ambush: true`: no fight. `startLedgeFall()` (`js/ledge-scene.js`) plays the kick, then swaps to region `violet_grave` mid-fall. With flag `fell_to_grave` set it goes straight to the end of the fall.
- `gravewarden` stays in `bosses` only for the gate and that scene, even on saves that beat him. The user will build his rematch later: give it a NEW id.
- No checkpoint is ever set in `violet_grave`, so no save starts there and the live build can still load every save. The user chose this: dying sends you to the bonfire above. Its door opens once the Wyrm is dead and leads on foot into the Bleeding Dark. Everything there is measured from `grave.ox` (2200): the mountain's inside lies left of it.
- Films (`startFilm({ update, skip })`) are cutscenes moved by code: `player.puppet` stops the normal player code, and `skip()` must leave the same end state as watching.
- The fall (user's rule): he is thrown off folded over the boot, falls and lands flat on his BACK, then gets up. Poses `knocked`, `plummet`, `floored`, `getup` in `js/ledge-scene.js`; add new film poses to `FILM_STATES`. The sword stays square to the fist in every pose: in line with the forearm it looks as if it were not in his hand (the user noticed).
- `floorSeat` in `violet_grave` holds the floor near the bottom of the screen (the user wants hardly any black below it); the camera does not follow jumps there.
- Every arcane gate reaches from the ground to the roof (`tall`) with see-through fog behind it (`drawGateFog()`).
- The dragon (`js/dragon.js`, boss `kind: 'dragon'`) is a puppet of loose bones, not frames: attacks are pose keys in `WYRM_MOVES`, in art pixels. His art goes through the creature cutter (`CREATURES.dragon`, `cutBy` sets the size per part). Every attack needs a long tell and its own answer (roll, parry, stand under the chin, jump).
- His sounds are `sfx/sfx_wyrm_*.mp3`, played with `AUDIO.playWyrm(name)` and fetched by `AUDIO.loadWyrm()` at the gate, not at startup. Balance loudness inside the files (iPhones ignore `volume`), start impacts at 0, and call `AUDIO.hushWyrm()` when an attack is broken off.

## The Bleeding Dark (region `crimson_hollow`)
- `js/regions/crimson-hollow.js` is the layout, `js/crimson.js` everything that lives and bleeds there.
- User's rule: NO mist over the flesh floor or anything standing on it (they looked see-through): no ground fog on flesh, and `drawCrimsonMist()` stays above `mistFloor` and inside the open cave: the rock round it is plain black.
- User's rule: nothing that stands there, and no floor, may look see-through. The flesh floor sinks into plain black (`blackUnder()`, `js/passages.js`), never into the wall's rock. The throne has a skin of dark flesh behind its ribs (`THRONE_BACK`, in the picture's pixels: redo it if the art changes), the knight hard edges (`solidFlesh()`, `js/assets.js`); every prop throws a dark edge onto the cave behind it, and the far pillars lie in haze (`DEPTHS.haze`). To test a new prop, paint a checkerboard in place of `drawDepths()`.
- User's rule: NO TELEPORTS between maps, they are joined and walked through (interconnected, metroidvania). `DARK` is one cave from the Violet Grave's door to the mouth of the Bandit King's cave, written once; the Violet Grave and the hub hold a moved copy of it (`of`, `dx`, `dy`; last block of the file). At a `seam` `crossSeam()` swaps the region unseen. Keep 1200 px on both sides of a seam free of enemies, loot, shrines and shelves. Change the Bandit King's cave there, not in `hub.js`.
- User's rule: the way is linear, with one path off it, and leads LEFT all the way, back towards the Emberwood: down from the Wyrm to Sangrath, on behind him, through the Root Tunnel UNDER the Bandit King's hall, up behind the rubble and out into the Hidden Hollow, back where it all began. Off it: the Quiet Vein with a greatsword.
- Its view (`js/depths.js`, the user's three paintings `cavern`, `pillars`, `fangs` in `background/flesh/`): far and middle layer show through holes torn in the back wall (`tearWall()`, only inside `depths: [from, to]`), the fangs pass in front of everybody at the screen's top and bottom, and give way to players and shelves there. `growths` are not drawn inside `depths`: hung in a hole they looked pasted on. After `flesh` is cut the layers come out as `background/parts/blood_*.webp`. The pillars are thin, and storeys of trunk are stacked to make them tall (`stack_pillars()`, `DEPTHS.mid`): never draw them wider, they were blurry (user's wish).
- `turn` on a passage: flesh melts into ordinary rock there. `fleshRight`: the flesh is on the right of it. `flesh(P, x)` says which it is; `roots` hang from the roof beyond.
- DOORS, everywhere from now on (user's rule): his six pictures in `background/forest/door-art.webp`, each with its own rock and frame: `d_blood`, `d_gothic`, `d_bars`, `d_tomb`, `d_maw`, `d_moss`, a pack each (`way_art_<name>`, cut by `python3 tools/cut-sprites.py ways`). A barrier names one with `art`; the first use of one needs its line in `ROCK_DOORS` (`js/crimson.js`: size, sill, outlines of both leaves), and its pack in the region's `art.packs`. `drawSlab()` melts the cut edges into the rock and swings the leaves in. In use: `d_blood` out of the Violet Grave, `d_maw` behind Sangrath. No painted bricks, no turned or squeezed doors: he rejected three of those. In the Violet Grave the mountain's end cap is painted by `paintGrave()` and steps back behind the door's own rock.
- A door's near side passes in FRONT of whoever walks through (user's rule): `drawSlabsFront()`, the picture up to the middle of the doorway (`D.mid`). It fades only once he is out from behind it.
- Both boss doors open by themselves once their boss is dead. The rubble behind the Bandit King only comes down from the dragons' side (flag `crimson_door`) and stays down.
- User's rules: red mist instead of the cave's, dark with few lights, blood everywhere, a living flesh cave with full gore in his own art (a few forest ruins are left, swallowed by it). The way to the forest opens only from the inside (flag `crimson_door`), so no new player reaches the dragons early.
- It is one closed passage, everything `deep: true`. Fields only it uses: `stone` (rock tint), `dark`, `gore` (seed of the painted blood), `passage_rock` platforms (solid rock nobody sees, where the roof line alone would let you walk into the wall).
- Its art: Gemini sheets on flat blue in `background/flesh/`, boxes in `FLESH` in `tools/cut-sprites.py`, then `python3 tools/cut-sprites.py flesh`. Pictures are named `c_<name>`, packs `flesh_*`. `flesh: true` on the passage builds walls, floors, floor ends and ceiling of it (`preparePassage()`); `growths` grow out of the back wall, `flesh_ledge` is the shelf, `drawSlab()` the doors. `c_seal_open` (the floor door, open) is cut but waits for the key item.
- Red dragons on a red wall vanish: `emberGlow()` and `embered()` light them, and `c_throne` is darkened. Check that he still stands out after any change to the hall.
- `barriers` (any region): doors and rubble in the way, with `boss` or `flag` and `side`. Solid until open for bodies and shots. In co-op the host's world decides (`party.bars`), and only the host can break one.
- Blood whelps breathe fire ONLY standing on the ground (user's rule): `WHELP_FIRE`, he lands first. Corpses: `layOut()` finds a place where the whole body has ground under it, along the slope.
- Whelps are stopped by rock, floors and slabs like everybody (user's rule): `airless()`, `whelpMoves()`; they only notice you with no rock between (`whelpSees()`).
- Sangrath's lying pose `drd_dead` is the dragonling's, enlarged and folded flat by `tools/dragon-sharp.py` (`effects/dread-dead.webp`): belly, hips and chin must lie on the ground (the user noticed); the Wyrm's bones lie on rubble (`WYRM_BED`) because his ribs end above the floor.
- Blood whelps (`redwhelp`) and Sangrath (`dread`) reuse the dragonling and Dragon Form art in red: `python3 tools/cut-sprites.py crimson` after either sheet changes. `drakeSkin` switches `drakePic()` to his pictures.
- Sangrath is a creature standing in `bosses`: moves in `CREATURE_MOVES.dread`, pictures in `DREAD_PLAY`, sounds in `cueList`. Tail and ground waves: jump; bite, wing: parry; fire: get behind him; `wildfire` (flames along the floor up to the gate): roll through; he leaps to your other side. Nobody may be safe at the ends of his hall (the user found such a spot): `stuck` in his brain, and `inArenaBox()` reaches to where the gate stops you. Angry at half health.
- Key items: loot with `slot: 'key'`, drawn and described in `KEY_ITEMS`, kept in `owned.keys`, own page in the bag. The Dragon Heart lies where he fell (`after: 'sangrath'`).
- LATER, do not forget: the door in his floor (`seal`) is cemented shut until a key item opens it; the user has not decided which one, nor what is below. The Dragon Heart is for later too.

## Enemies with Other Weapons (`js/mob-arms.js`)
- User's rule: bandits also carry bows, undead also maces, both also greatswords. Give a rig enemy `sword: <weapon number>`; numbers to tune are in `MOB_ARMS` and `MOB_DMG`.
- Their arrows fly in `acidShots` with `arrow` set, so co-op, shields, parries and the dragonling work as with acid.

## Music
- `Siege_of_the_Iron_Saint.mp3` is for the title, loading, save and character screens and the sandbox (user's rule). Story mode plays "The Falling Cathedral", cut into `sfx/cave_dread.mp3`, `cave_collapse.mp3` and `cave_wonder.mp3`.
- `musicScene()` (`js/main.js`) decides every frame what plays; `AUDIO.setScene()` does the switching. Dread before the cave-in, collapse during the chase, wonder the instant `introEscaped` turns true. It must start on its drum hit there, never fade in.
- The dragon's song is "Iron Breath and Bone": `sfx/dragon_portal.mp3` starts the frame the portal is entered (user's rule), its boom timed to the kick 10.2 s in (retime it if `startLedgeFall()` changes); `dragon_wyrm` as he breaks out, `dragon_rage` at half health, `dragon_end` once as he dies, then wonder. Dying brings wonder back at the respawn.
- The Bleeding Dark plays "Sovereign of the Pale Path" (`pale`), and the dragon's song for Sangrath (`crimsonMusic()`). It and the hub's `autumn` are the user's whole files, untouched: loudness is `level`, loop points `a` and `b` in `CAVE_SONG`. A region's own song is its field `song`.
- Regions without a tunnel keep the wonder loop until they get a song of their own.

## Voices, Footsteps & World Sounds
- World and menu sounds: `sfx/sfx_w_<name>_<n>.mp3`, counted in `WORLD_SFX` (`js/audio.js`), played with `AUDIO.playWorld(name)`; loudness is balanced inside the file (steps, clicks and rungs soft). Footsteps are in `js/voices.js`; `groundKind()` picks wood, grass, flesh or stone. The dragons get no `boss_felled` gong: their song has its own ending.
- `js/voices.js` (its header explains it): bandits, undead and players cry out, grunt and die, judged from health and state alone, so nothing is sent. Files `sfx/sfx_vo_<who>_<what>_<n>.mp3`, counted in `VOICE_SFX` (`js/audio.js`); raise the count to add a take. Cut to start at 0, all equally loud.
- Every sound of a blow must start at 0 in its file (`hit_light` and `hit_heavy` used to start 0.3 s late).
- All 132 sounds the user made in ElevenLabs are in. What a blow sounds like: `hitFeel()` in `js/voices.js` says whom and with what, `playHit()` in `js/audio.js` picks (cut, stab, crush, bones, shell). A new weapon move that stabs or kicks goes into `STABS` or `BLUNT`. Still wanted: a longer warhammer swing.
- Swings are heard when the blade comes round, not when the button is pressed: `SWING_AT` in `js/audio.js`. A blow that is already moving uses `playAttack('whoosh')`.
- Sounds that last while something is held (tornado, fire, ice, holy beam, drinking blood) or lies in the world (lava, boulder: `ART_HUMS`): `HUMS` in `js/greatsword-arts.js`. Takes overlap, so the files fade in and out; never loop an mp3, it leaves a gap.

## Guard & Parry
- Shield art only exists from the back: the shield always stays in the back hand, behind the body, and the sword keeps its resting hold. Change block and parry through the stance (user's rule). The ward in front of a held block (`drawWard()`) and the gold burst of a parry that lands (`drawParryBursts()`) are the user's art: `effects/guard.webp`, cut with `python3 tools/cut-sprites.py guard`. Anything blocked calls `wardHit(ch)`. Every parry attempt shows an ash swipe from the same sheet, tinted yellow (`drawParrySwipe()`, `SWIPE_TINT`); the big gold burst only when it lands. The user does not want the plain white crescent: it is only a stand-in while the art loads.
- Block costs live in `BLOCK_COST` (`js/combat-ik.js`); use `spendGuard(heavy)` for anything that can be blocked.
- Anything that can be parried: test `isParrying(player)`, then call `parryStun(attacker, player)` (the dragon: `stunWyrm()`). The stunned one glows blue (`stunGlow()`) and stays stunned through hits. The parry itself deals no damage: a hit would interrupt the very swing it should turn aside.
- One light attack per jump (`player.airCut`).
- A dive slam (`jump_heavy`) holds its pose until `finishLanding()` runs: anything new that puts the player on the ground must go through it, slopes included.

## Greatswords, Bows, Maces, Spears (`js/weapons.js`)
- Its header lists every move (the user's list) and how to add one: `ANIMS`, a line in `MOVES`, and where it starts. Swords (ids 0 to 15) stay exactly as they are (user's rule) and never enter that file. One change he asked for: the High-Elf Blade (3) looses the Emerald Edge's blast in gold (`goldblast` in `js/greatsword-arts.js`) instead of a beam.
- A weapon is a number in `gear.sword`, like a sword: 16-30 greatswords, 31-45 bows, 46-60 maces, 61-75 spears, each in the order of `WEAPON_THEMES`. Bag (`swords`), loot (`slot: 'sword'`), packs (`sword_<id>`) and online gear are the same as for swords. Never renumber: saves hold these.
- `gear.alt` is the second weapon (user's choice: two carried, swapped with C, R3 or the touch button). An altar in reach keeps R3 for the multiplayer menu.
- The bag shows one kind of weapon at a time (`bagShelf`), so the new ones are not buried under the swords. The sandbox has everything (`ownedInventory` is null there).
- Spears have no Q skill yet (user's choice); the greatswords, maces and bows do (below). Each kind has its own sprint light and sprint heavy (`run: true` in `MOVES`).
- Two-handed ones (greatsword, bow) hide the shield. The greatsword blocks and parries with the blade; the bow can do neither. Arrows are unlimited; every shot and throw is expensive in stamina (user's rule); one that costs more than there is still works and drains the bar to 0 (user's rule, `staminaFor()`: it takes a bar three quarters full to start), a full charge takes about two seconds (user's rule). The bow's kick only leaps back if it lands (user's rule).
- The greatsword must never cut through his arm or shoulder (the user noticed): he carries it on the NEAR shoulder (user's choice), hilt close to the chest, elbows bent back, blade steep; a big sword may cover part of the face (user's rule). `onShoulder()` places the hands, `swordCarried` draws it in front of chest, head and shoulder (user's choice), under the forearms only. The far arm shows too (user's choice): its upper arm BEHIND the chest in idle, walk, run and crouch (user's rule, `calm` in `drawFigure()`), elbow out in front, forearm down onto the end of the grip (`reach` in `drawFigure`). Look at new poses up close, with a slim and a heavy armor.
- Carried on the shoulder in idle, walk, run and crouch, ONLY there, the far forearm is the near one's picture mirrored, on the same joints (user's choice). Attacks, block and jump keep the palm picture; he rejected changing those.
- The far hand on the grip: thumb towards the blade, on top (user's rule); `drawFigure()` turns the picture over where the arm comes down from in front.
- The running heavy (`gs_leap`): blade held far back for the whole fall, then one fast cut into the ground without a stop, whatever the height (user's rule): `LEAP_SWING`, and `whip` on the first key of `gs_crash`.
- The low sweep (`gs_low`) knocks down once in 4 s (`SWEEP_REST`), in between it only cuts (user's rule).
- Holding a button charges: `keys.KeyJ` / `keys.KeyK` stay true while keyboard, mouse, touch or pad hold it. The charge is read from `stateTime`, so others see it without extra packets.
- What becomes of a body: `suffer(e, fate, by)` with `skewer`, `bounce`, `bowl`, `trip`, `daze`, `drag`. Only what passes `canToss()` (his size or smaller, no boss, no `title`) is lifted or thrown; bigger ones take the damage and a push. Stuns have a rest (`dazeRest`), so nobody is held in one for ever (user was promised this). `tossStep()` owns a body on a blade, in the air or on the floor; no other code may move it then.
- Shots (`arrow`, `spear`, `gsword`) go through `castShot()` and `stepMissile()`, which moves in 16 px steps and tests `hurtboxes()`, so range and frame rate do not matter.
- Art: `python3 tools/key-blue.py in.jpg character/<sheet>.webp`, then `python3 tools/cut-sprites.py weapons`. One weapon of each kind lies in the hub (`loot_hub_mace_1`, `_bow_1`, `_greatsword_1`, `_spear_1`); the user places the other 56.

## Greatsword Q Moves (`js/greatsword-arts.js`)
- One unique move per greatsword (the user's list, in `ART_LIST`, by weapon number 16-30 in sheet order). Numbers to tune are in `ART`. The header explains the design.
- User's rules: mana and a little stamina (`payArt()`), no cooldowns, except the holy ward (10 s) and the green blade (15 s), counted from when the effect ends. The ice works on everything but bosses (`canFreeze()`); giants take the damage of the skeleton hand, charge and bite but are not squeezed or carried.
- What is left in the world is an entry in `ART_KINDS`: only its owner's game does damage, everybody else just draws it (`tellFx('art', ...)`). What is on a fighter is in `buffs` (`ward`, `green`, `roar`, `drake`), sent in the state packets.
- `dot: true` on a blow (bleeding, lava) hurts without staggering and leaves ice whole. Every wound of the player's goes through `softened()` (the war shout): new enemy attacks must too.
- Dragon Form (weapon 17; it replaced the allosaurus, which did not fit the theme): while `drakeOn(player)` he keeps his ordinary states; drawing, width, hurtboxes and attacks change. No blocking, healing, ladders or weapon swap.
- Its buttons (user's choice): light = bite, then wing slash; heavy = grab, shake and throw; heavy HELD = fire breath; crouch + light = tail; crouch + heavy = wing slam; jump held in the air = glide (`drakeGlides()`), attack in the air = dive. Same body size as the allosaurus was (user's choice). Always full size: where he does not fit, the transformation is refused (`drakeFits()`). Shrinking him to fit was tried in v4.00 and the user rejected it.
- Sharpness: `tools/dragon-sharp.py` redraws the sheet at twice the size (`effects/dragon-form-2x.webp`, not loaded by the game), and `drake` and `dread` are cut from that, `dread` at 1.4 because Sangrath is shown bigger than his art (the user found him blurry). Phones get the `small` set of a pack instead (`loadGameArt()`). After changing the sheet run that tool, then `arts` and `crimson`.
- Attacks are the user's frames (`DRAKE_PLAY`: when each frame shows, and how it leans and shifts). Walk, run, crouch and roll are a body picture on jointed legs (`drakeWalks()`), because the run sheet had cut-off tails and half its frames were repeats. Boxes and ground points are in `DRAKE_ART`, which `tools/cut-sprites.py` reads: keep that line valid JSON.
- Never two of him at once (the user noticed a second head): no afterimages, and blended frames dissolve, the old one out as the new one comes in (`drawDrake()`).
- Its fire is live (user's choice over his own drawn fire sheet): `drakeFlames()`. A `dot` blow colored `FIRE_RED` also sets alight.
- A sword left in somebody goes THROUGH him (user's rule): `stuckBlade()` draws it behind his body, only the handle in front, in up to the guard, with blood where it enters and leaves (`woundWash()`: dark stains at the edges of the body, never round holes).
- The impaling throws him far back (`ART.bleed.push`), and the player gives ground from whoever does not fly: the new sword must never overlap the old one (user's rule). It is made of light by `drawForging()` / `drawForged()`, on every screen by itself, without packets.
- Sounds of every greatsword move: `sfx/sfx_gs_*.mp3`, played with `AUDIO.playGs(name)`. Swings are cues in `GS_CUES`, timed by the state, so nothing has to be sent; blasts sound from `ART_KINDS`. Impacts start at 0 in the file and loudness is balanced inside it.
- Fire is never a picture (the user noticed a painted blast does not move): blasts, meteor and lava burn live through `setBlaze()` / `stoke()` / `jet()` in `js/blade-aura.js`. Use them for any new fire.
- Holding: Q is held for the tornado (`keys.KeyQ`), on keys, touch and pad alike.
- Art: `effects/greatsword-arts.webp` (5 x 4 cells, transparent), `effects/dragon-form.webp`; `python3 tools/cut-sprites.py arts`. Packs `arts` and `drake` load with the weapon (`artPacksOf()`).

## Mace Q Moves (`js/mace-arts.js`)
- One unique move per mace (the user's list, weapons 46-60 in sheet order), on the greatswords' engine: same `ART_LIST`, `ART_KINDS`, `castArt()`. Numbers to tune are in `MACE`; the header explains the design.
- User's rules: mana and a little stamina, no cooldowns, except the mirror shield (10 s, then rests 30 s). Harpoon: ANYBODY hit is pulled in and stunned (bosses only stumble closer). The dome drains like the shield (`BLOCK_COST`), covers all sides and throws attackers back. The ice freezes solid after 3 s on the same enemy.
- Blood Harvest: all blood in sight flies to the mace (`drinkBlood()`), which glows redder; full, the next attack of any kind is the blood smash (`goreSmash()`).
- Earth Pillar: solid for everybody, blows, shots and enemy swings included (`inColumn()`, `columnBetween()`, `keepOut()`). Whoever raised it topples it with his FIRST heavy blow; everybody else, enemies included, needs `MACE.pillar.knocks` (light 1, heavy 2, bosses double), and it shows cracks (`knockStone()`). What it falls on is stunned; toppled by an enemy it falls on the player. Enemies it blocks hack at it (`hackAt()`). Any blade or missile that strikes it bursts rock out of that side and makes it shudder (`columnBlows()`, `rockBurst()`; the user asked for it).
- The holy beam is thin and at head height (`BEAM`), so crouching goes under it (user's rule); keep crouching hurtboxes below 160. Cursed Skull: one at a time, and rolling through it shakes it off (user's rules).
- Mirror shield: EVERY flying special of a rival goes back to him (user's rule). A new flying art goes into `BOLTS`, a new stream passes `bolt: 'ray'`; `sendBack()` does the rest.
- Versus: after any death both fighters are put on opposite sides again, `takeCorners()` (user's rule).
- Dragonling: one at a time, can be killed, leaves when the weapon is changed (user's rules). `player.pet`, moved by its owner's game, sent in the state packets. Ordinary enemies go for it when it is nearer than its owner (`petPrey()` in `aimAt()`); a new enemy attack must be able to hurt it (`petDanger()`).
- On a victim: `muck` (acid), `lame` (broken leg), `frost`. `hobble(e)` is the slower walk they give: every new way of walking must multiply its speed by it. The broken leg (`drawBrokenShin()`) splits the shin of ANY armor and lays the user's wound over it.
- Hauled in or rolled up (`e.reel`, `e.rolled`): `maceHeld()` owns the body then, like `tossStep()`.
- Fire and the holy beam are live, never pictures. The other effects are the user's art: `effects/mace-arts.webp` (5 x 4 cells), `effects/dragonling.webp` (4 x 4); `python3 tools/cut-sprites.py maces`. Packs `maces` and `whelp` load with the weapon (`artPacksOf()`).
- Own sounds (`sfx_gs_*`, in `GS_SFX`): all but the earth shift and the dragonling, which still borrow.

## Bow Q Moves (`js/bow-arts.js`)
- One unique move per bow (the user's list, weapons 31-45 in sheet order), on the greatswords' engine. Numbers to tune are in `BOW`; the header explains the design.
- User's rules: mana and a little stamina, no cooldowns. Summons (1 lion, the user found 2 too strong; 2 mirror images) last 20 s or until they die; the dragon ride and the blue quiver 20 s. Only your own lava and ice hurt or trip you; your bomb and trap spare you. Lions have less health than the dragonling. Mirrors have half your health, do 2/3 damage and can fall to their death.
- The trap's broken leg is drawn with the maces' wound: `artPacksOf()` loads `maces` for bow 36 too. Anything drawn straight onto the world beside a forest house (the lion) asks `houseBehind()`.
- Roots and cage never hold bosses or champions; players are rooted for `ART.held` at most and break a cage with 4 swings.
- Allies are in `player.allies`, moved by their owner's game, sent as `mn` in the state packets. A new enemy attack reaches them through `petDanger()`.
- The mount is `buffs.ride`: he keeps his ordinary states (`mounted()`), no roll or ladders. Its fire is live (never a picture).
- Art: the user's Gemini sheets on magenta, ground removed by `python3 tools/bow-sheets.py <folder>` into `effects/bows/`, then `python3 tools/cut-sprites.py bows` (one pack a bow, `bowfx_<n>`). New ground effects must come without ground under them: they lie on any terrain.
- Sounds are borrowed from the other weapons and the Wyrm; the bows have none of their own yet.

## Lighting Overlay (`js/lux.js`, Options > Graphics)
- Mood grading, dynamic lights with a bounce, bloom, contact shadows, contrast and vignette (user's wish). PHONES: all of it is OFF until the player switches it on in Options > Graphics (user's rule), and then it all works there, held upright too. Off, a phone runs none of it. Its header explains the design; all numbers are in `LUX`, per region in `LUX.biomes`. F8 opens sliders for the area he stands in, and "Copy" gives him a line to send you: paste it into `LUX.biomes`.
- It lights the finished picture on a second canvas (`#lux`) and touches no art or drawing code. Without WebGL 2, or switched off, the original picture shows. Never draw gameplay things on `#lux`.
- It must never wash out dark details, and adds to `js/lighting.js` (darkness, flame light, cast shadows), never replaces it.
- A new region needs a line in `LUX.biomes`. New lights in `allLights()`, shots and bright effects light their surroundings by themselves.
- A computer that gets slow drops the overlay before its resolution (`luxJudge()`, in `watchSpeed()`).

## Light Maps (PBR) for Big Scenery
- User's rule (Jan 2027): ALWAYS ask him for these maps, and give him the Gemini prompts with the files to show, whenever new large scenery is made: floors, walls, rock and ground tiles, cliffs, ruins, trees and houses, parallax layers, backdrops. Do not wait for him to bring it up. Only for such scenery (Tier 1): never for props, creatures, armor, weapons, effects or UI unless he asks.
- Gemini paints HEIGHT (white near, black far), ROUGHNESS (white dry, black wet or polished) and METALLIC (white metal). NORMAL and AO are worked out from the height in code, so that they line up: never ask him for those two.
- STATUS: all 20 files listed below are in the game since v4.55 (the caves since v4.53 and v4.54). `forest_treehouse` and `forest_trees` have a second map for the phones' small set.
- How: `python3 tools/light-maps.py add <name> height.jpg rough.jpg`, then `build <name>` (no name: all), commit `background/light/` and `data/light-maps.json`. A single big painting needs a line in `LAYERS` there; a far view goes into `FAR` (no relief, only its distance: lamps near you hardly reach it). `GAIN` is the strength of each. Smoke and soft edges carry no relief.
- The map's blue says what a spot is: 0 to 70 wet, 86 to 150 far view, 166 to 255 dry. Keep open dry ground (166) next to the far views: a soft edge over one is half of each, and read as a black outline around smoke and portals when it was not.
- `js/relief.js` (its header explains it): while `Surface Detail` is on, every `drawImage()` is followed, so a map goes through all tiles and caches to the screen by itself. Anything that keeps painted scenery in a NEW cache must be emptied in `repaintScenery()`. Strength, cracks, shine and the player's lantern: `LUX.relief`.
- Scenery drawn by `fill()` with a pattern instead of `drawImage()` carries no map.
- A map belongs to the PACKED file the game loads (`background/parts/...`), not to the source sheet: same size, same places. A pack that is cut again needs its maps again.
- To show Gemini: the packed file unscaled in the middle of a flat #0000FF canvas, widened to the nearest shape Gemini can answer in (1:1, 3:2, 2:3, 4:3, 3:4, 5:4, 4:5, 16:9, 9:16, 21:9). What comes back is scaled to that canvas, cut back to the middle, and masked with the picture's own alpha (`light-maps.py show` and `add` do both). Check it over the original: edges that have moved mean do it again.
- Glowing things (crystals, flames, lit windows) have no relief of their own.
- Height and roughness: `background/parts/` `cave_1`, `cave_5`, `cave_4`, `flesh_wall`, `flesh_floors`, `forest_ground`, `cave_6`, `cave_2`, `way_mouth`, `forest_ruins`, `blood_pillars`, and `background/1-0.webp` (metallic too).
- Height only: `background/parts/` `forest_treehouse`, `forest_shack`, `forest_trees`, `blood_far`, `forest_line`, and `background/` `2-0.jpeg`, `1-1.webp`, `forest/backdrop.webp`.

## Standing Fires
- `js/fires.js`: every brazier, campfire, candle and lantern, and the fires inside the big paintings, burn live (user's rule: no still fire anywhere). All share a few small heat fields, so more of them cost next to nothing.
- The painted flame is taken out in code (`coldBrazier()`, `coldShrine()`, `unpaint()`); the sheets keep it. `prop_brazier`, `braziers`, shrines and `lantern` decor burn by themselves. New art with a fire in it: take its flame out and call `standingFire()`, `candleFlame()` or `lampFlame()`; for a new painting, a list like `CAVE_PAINTED`.

## Weapon Buffs
- `js/blade-aura.js` draws the fire and red lightning buffs. The user rejected the old ones (flat sprites laid over the blade): the steel must stay visible, flames rise in the world and trail the swing, lightning is struck anew all the time. A new weapon buff belongs there, not in a sprite glued to the sword.
- Burning (same file, `BURN`): a cut with the fire buff sets the victim alight, 16 damage over 4 s, half on players. The user wants it NOT too powerful: it never stacks, never staggers. The host burns enemies, every player burns himself; `burnTimer` goes along in the enemy packets only to show the flames.
- An enemy's death, by blow or by fire, goes through `mobFalls()` (`js/main.js`).

## Multiplayer in the Story World
- `js/net-world.js` (its header explains the design). Opened with [X] at a shrine. The 1v1 arena in `js/net-p2p.js` is separate: keep its packets as they are. Both travel over our server first (see Online Server).
- The user's rules: 1 partner; 1 invader, or 2 only while a partner is there; a dead invader goes home, and the host's death sends invaders home; loot is personal and never shown or sent to others; boss kills count for host and partner; invaders are ignored by enemies; whoever is behind when the cave-in starts lands beside the player who set it off.
- Death in co-op (user's rule): nobody leaves. The fallen one watches his partner (`fallenStep()`: `player` follows him unseen, `party.watch`) until that one RESTS at a shrine. When both are down, both return at the last shrine (`bothRise()`). `party.rise` counts these returns in every world packet, so a dropped line loses none.
- Both can rest, and it saves for both (`doRest()`, `markRest()`): the guest's own save gets the shrine and the spawn point (user's choice). A new shrine must work from both sides. Violet Grave has none, so whoever falls to the dragon stays down until both do.
- Co-op is clearly harder than alone, online and local (user's choice): `HARD` in `js/net-world.js`. 1.6 x health, 1.25 x damage, bosses ready 1.4 x as fast and turning on the other player, one more enemy for every three (`extraEnemies()`, ids end in `_co`, the same in every game). Damage goes through `softened()`, boss pauses through `bossPace()`: new bosses must use both.
- `btnDisconnect` stands next to Options while others are here (user's rule). The first press asks, the second goes.
- NO shared altar and NO Host (user's rules, Jan 2027). `JOIN NEARBY`: someone in your area; the one further along travels to the other. `JOIN ANYWHERE`: a random player from any area you have been to, and you appear beside them; it always travels to a Nearby one. `ROOM CODE`: the same code, co-op only, anywhere; it does not stop invasions. `pairTravels()` decides.
- AREAS are three: the forest, the Undead Caves, the Bleeding Dark (the dragon's floor too). `js/net-areas.js`; a new region needs a line in `AREA_OF`. Characters save `areas`; walking in counts.
- Invasions (user's rules): from the first step of a new character while they are on; only into areas the invader has been to (its shrines need not be). He arrives at the next shrine AHEAD of the host, else the last one the host was at. While invaded, nobody leaves the area until the invaders are dead or gone (`holdInArea()`). The Violet Grave has no shrine, so nobody can invade there.
- BROWSE ROOMS: story worlds only, co-op seekers and invasion worlds, with place, type and Join / Invade; places you have not been are not listed. Server only.
- Never fall back to P2P during a running game (user's rule): only at the next new connection.
- Invaders burn red (user's rule): `foeGlow()`, on their own screen too.
- Invasions are on by default, and ticked again for every new character (user's rule).
- `invasionsOn()` is the switch. The menu promises more experience per kill while it is on: hook the experience system up to it when that is built.
- The host's game alone moves enemies and bosses. Enemy brains aim at `quarry` (set by `aimAt(e)`), never at `player`; code that decides whether a blow HITS uses `player`, because every game judges that for its own player.
- `visiting()`: in somebody else's world. `invading()`: as an invader. `hosting()`: others are in yours. Alone all three are false, and the game must behave exactly as without this file.
- A new enemy attack must also work through `puppetEnemy()` (guests): put its hit in `moveHits()`/a function of its own, and anything random or thrown must be sent with `tellAll()`. A new boss attack that uses chance, the same.
- A felled boss goes through `bossFell(id)`, never straight into `defeatedBosses`. As a guest that set is the host's, and `saveVisit()` saves only what is the guest's own.
- Menus do not pause the world while others are in it. Films start together (`tellAll({ k: 'gate' | 'wyrm' })`) and invaders are sent home before a boss.
- A host who answers but cannot be reached is `blocked`: the menu says the networks are in the way, never "no host". Only a TURN relay in `PEER_CONFIG` gets round that.
- Players on different builds cannot join each other: the menu tells them to reload.
- Test with 2 to 4 browser windows and 150 ms of lag, and once alone.

## Online Server (`server/`, `js/net-colyseus.js`)
- Colyseus 0.18 (read the `colyseus` skill first). EVERYTHING online goes over the server: arena, co-op, invasions. P2P is used ONLY when the server cannot be found (user's rule): `onlineReach()` is the one place that decides. A server that says no (unknown code, full room) never leads to P2P.
- `js/net-colyseus.js` dresses a room up as a PeerJS connection for `adoptLink()`. The server relays P2P packets unchanged: a new packet `type` must be added to `Relay` in `server/src/rooms/ArenaRoom.ts`.
- Co-op and invasions run over `SwitchboardRoom` (names, dialling, wires; the text is passed on unread). `OnlinePeer` and `OnlineWire` copy the part of PeerJS that `js/net-world.js` uses; `raisePeer()` picks one. New peers there go through `raisePeer()`, never `new Peer()`.
- The game keeps one line to the server open (`openNetLine()`, `keepLine()`). The Network Console shows its state (`setNetWay()`). Whoever still waits for somebody moves to P2P when the server goes, and back when it returns; running P2P sessions stay.
- All scripts share one namespace: a second top-level `const` of the same name stops the whole file.
- `ONLINE_LIVE` is empty until the server is hosted: production is P2P only. STAGING alone also reads `data/server.json`, the address of the server on the user's PC. He starts it himself with `Start-AshenDuel-Server.bat` on his Desktop (`server/go-online.mjs`: server, tunnel, and one commit on staging's `main` with the new address). So fetch and merge `staging/main` before every push, and never carry that file's address anywhere else. On localhost the game looks for it at port 2567.
- Never let a client send stats, cinder, loot or a whole save. `addCinder()` and `grantItem()` are for server code only.
- New heads, shields, armor sets, weapons or level costs: change `server/src/game/rules.ts` too. Run `npm test` and `npm run typecheck` in `server/`.

## Lobbies: 2v2 and Free for All (`js/brawl.js`, `server/src/rooms/BrawlRoom.ts`)
- Sandbox Arena only, up to 4 players, over our server only (no P2P). Opened from Options > Network, Online Rooms. The 1v1 duel stays separate, packets included.
- User's rules: best of 5, so the first to 3 rounds wins. 30 seconds to pick gear at the start of the match ONLY, then it is locked. 2v2: the round ends when both of a team are down. The host may start without four players, and then it is always a free for all; or he waits.
- Nobody left standing is a draw and is played again. No friendly fire (the server drops such blows too).
- The server owns lobby, teams, clock, rounds and score. Each game still judges its own hits, so results are unranked.
- The client's object is `bout` (`brawl()` is the bandit champion's). While `bout.on`, `partyHere()` and `rivalsHere()` give the fighters, and `partyLive()` stays false. New code that picks targets in the arena must ask `rivalsHere()`, not only `pvp.remote` or `enemy`.
- Whoever is struck in a lobby is moved by the server's word, never by streamed positions ("Held, thrown and knocked about" in `js/brawl.js`). The victim's game still judges the hit (dodge, parry), then: `grab` -> the server sets `grabbedBy`, and every game hangs him on the attacker; `release` -> it clears that and sends one `launch` with the velocity from `server/src/game/throws.ts`; `knock` -> the push of any other blow, as a `launch` too. Every game flies the same curve.
- A new move that holds somebody: its fate into `BRAWL_GRABS` and `GRABS`, its way out into `WAY_OUT` and `THROWS`. The numbers in `throwOff()` / `maceHeld()` and `THROWS` must be equal (a test compares them). Ordinary knockback needs nothing extra.
- New gear buttons go into `BRAWL_LOCKS`. Changing `BrawlRoom` needs a restart of the server on the user's PC.

## Local Co-op & Controllers
- `js/couch.js` (its header explains the design). Never together with online play. Story mode: co-op. Sandbox Arena (user's wish): a duel (`duel()`), player 2 joins from Options > Controls, no saves; blows go to `takeRivalBlow()` through `duelBlow()`. New code that picks targets must allow for `duel()` wherever it asks `bout.on`. `player`, `keys` and the skill shots are lent to one player at a time: `asHero(i, f)`, `eachHero(f)`.
- Anything new that hurts, holds or moves `player` must go through `eachHero()`; an enemy's melee swing through `swingAtHeroes(e, f)`; a wave, rock or boss blow through `hitHeroesOnce(o, f)`. Alone these just run `f`.
- User's rules: whoever dies waits until the other rests at an altar, or is dead too: then both respawn. Any death refills the flasks and brings back every monster, alone as well.
- Player 2 is a new character or one from any save except player 1's (user's rule), picked in `couchPickModal`. `couch.slot` is his slot. No guests, ever (user's rule): two players are always two save files. `p2` in old saves is a leftover; ignore it.
- World, checkpoint and story belong to player 1. An altar rested at together is lit in both saves (user's rule; `couch.altars`), without moving player 2's own checkpoint. Gear, bag, loot and boss kills are each one's own and go into each one's save. Loot is personal, as online (user's rule): each picks up his own copy. Check `lootGone(id)` for `player`, `lootGoneForAll(id)` for drawing, never `collectedLootIds`. `ownedInventory` is lent like `player`: the save must use `bodyOf(i)` and `bagOf(i)`.
- `js/input.js`: the first key or button pressed decides player 1's device (user's rule). A gamepad calls `pressKey(code)` like the keyboard does: put new actions there, and new menus in `PAD_MENUS`. Prompts use `cap('KeyG')`.
- Test with fake pads (`navigator.getGamepads`) and two players: cave-in, passage, gate, film, dragon, and the sandbox duel.

## Input & Canvas Invariants
- Gate movement/combat through `gameFlowMode` (`gameplay | dialogue | cutscene | menu`) and `isModalBlockingInput()`, clearing held keys on mode changes.
- Esc opens the options and must not end fullscreen (user's rule): `escapeToOptions()`, `lockGameKeys()`. Browser shortcuts are blocked while playing, never in menus or text boxes; F11 and F12 always work.
- The user plays with the phone upright (portrait lock), the page turned by `force-landscape-rotate`: there `vh` and `vw` are swapped. Size new windows in %, or add them to that block in `css/styles.css`, and test at 375 x 812 as well as 812 x 375.
- Keep `ctx` swaps inside `renderCharacter()` strictly inside `try/finally`.
- Reuse `bodyCv`, `castCv`, `rimCv`, and `darkCv` (resize on `resize()`, never per frame).
- Springs and other physics must stay stable at 20 fps (`rawDt` is capped at 0.05); split long steps as `updateKick()` does.
- Resolution steps down by itself while play stays slow (`watchSpeed()` in `js/main.js`), on phones and, since a friend's 1440p PC lagged, on desktop: full monitor resolution, then 1080, 900, 720 lines. It must stay at full resolution on any computer that keeps up.
- Keep `renderLighting()` toggleable and watch mobile fill-rate/particle counts.
- Phones hitch on anything started or built in mid-fight. Sound effects go through `playMp3()`, which on phones plays decoded buffers, never a fresh `<audio>`. Effects drawn many times a frame use `stamp()` pictures there, not gradients, and art a first hit needs is made ahead in `warmHitArt()`.

## Cave & Art Rules
- Game art ships as lossless WebP at the same pixel size. Convert new PNG sheets (`head.png` -> `head.webp`) and commit only the WebP. `#dungeon-design-rules` still says `2-1.png` etc.; those are now `2-1.webp`.
- The game does NOT load the big sheets. It loads small ready-cut packs from `character/parts/`, `background/parts/`, `effects/parts/`, listed in `data/sprite-packs.json`. After changing any sheet run `python3 tools/cut-sprites.py` and commit the results; never edit `parts/` by hand. The sheets stay as originals and as the fallback.
- Gate entry to gameplay with `whenArtReady(packs, layers, go)`. Gear art loads itself through `wantGear()`. A new enemy, boss or loot item must be covered by `regionPacks()` (or `bossPacks()` for a boss with a gate).
- Load single pictures through `assetUrl()`. Never add timestamps to asset URLs: that makes every play download everything again.
- Respect `#dungeon-design-rules`: native aspect ratios, no stretched/squished sprites, no floating cages/rocks, bridges only between solid cliffs.

- User's rule, for EVERY map, new ones above all: nothing above the characters fades out or shows see-through (under the stage they walk on, fading is fine). Any ledge, bank, cliff end or overhang above them needs a solid underside, drawn with rock, roots or another sprite, never a soft fade into the background. Look under every one in screenshots before pushing.
- Never fade a floor or ledge out towards the play space (user's rule, said again Jan 2027): every ledge end over open air gets a solid broken end. Rock isles get `cap_cliff_l` / `cap_cliff_r` (`js/passages.js`), flesh ones `c_cap_l` / `r`.
- No stalactite floats (user's rule): `seatHang()` pushes each one up until its whole top is inside the rock. Hang new ones through it.
- At the end of the chase the rocks fall into place and fill the tunnel (`startFill()`, `js/world-story.js`), then become ONE picture (`settledHeap()`), so they cost nothing afterwards.

## Armor Sets (`ARMOR_SETS`, 42 of them)
- A set number is what saves and online gear hold: never renumber. Sets 31 to 42 come from the user's sheets `arms6`, `arms7`, `legs6`, `legs7` (his printed numbers), `chest4` (in order) and `helmets2` (put with the set each one looks like, `ARMOR` in `tools/cut-sprites.py`). Pieces that look unlike the rest of their number have their own name (`parts`) and make (`PIECE_MAKE` in `js/stats.js`).
- Forearms (`arms4` to `arms7`): hanging down, the thumb is on the RIGHT of the picture, and the arm leans about 10.5 degrees, hand to the right. Then the thumb lies by the crossguard in the game (the user noticed 22 sets with it at the pommel end; they were mirrored in the sheets in v4.40). Check every new arms sheet for this, and mirror a wrong forearm about its own line, not about the picture's middle.
- New ones: `python3 tools/key-white.py in.jpg character/<sheet>.webp`, a line in `ARMOR`, `python3 tools/cut-sprites.py armor`, then `ARMOR_SETS`, `SET_MAKE`, `setWeight()` and the counts on the bag's tabs. They are not in `SHEET_FILES`.
- Chests have NO shoulder pads or sleeves (user's choice: the arms already have them), all 42 since v4.49: `chest1.webp` is 1 to 30, `chest4.webp` 31 to 42. Each sits in the frame its padded one had (`CHEST_FRAME` in `tools/cut-sprites.py`), so its torso stays the same size. For new art: `tools/key-white.py ... solid`, then `python3 tools/cut-sprites.py armor chest` (`armor helmet` for helmets alone).
- The near shoulder settles into the armhole as the arm comes up (`ARM_SINK`, `js/combat-ik.js`); hanging down it stays where it was, and the hand never moves for it.
- User's rule: the far forearm NEVER sticks out behind his back with its upper arm hidden: `tuckFarArm()` turns the arm forward, for everyone, in every move. `HEAD_FORWARD` is the user's choice too.
- Necks of sets 31 to 42 (`drawNeckedHead()`, `js/combat-ik.js`; heads seemed to float, the user noticed): a bare neck stands IN the collar, a dark hood fills it under a helmet. `COLLARS` holds the front edge of each collar in parts of the chest's picture: redo a line when its chest art or `CHEST_FRAME` changes. `HELMET_SEAT` sizes and seats single helmets. Chests 1 to 30 get the same neck from `HELMET_COLLARS`, under a helmet only (open chins floated over 30 and 26, the user noticed). `faceOf()` keeps beards and long hair in front of the collar: a new head with either needs a line in `BEARDED` or `LONG_HAIR`. Bare heads on sets 1 to 30 have no line and are drawn as before.
- His own head under open helmets (user's wish): `HELMET_FACE` (`js/combat-ik.js`), for 35, 36, 37 and 41: face behind the opening (`open`, cut out of the painted dark), bare neck below (`below`) instead of the hood. A new open helmet gets a line there, a new head with eyes elsewhere one in `EYES`. Check all heads on chest 30, the lowest collar. The black samurai helmet (32) has a cloth painted round its neck and keeps it.
- The far forearms (`forearm_block_palm`) of sets 29, 31, 32, 33, 35, 36, 37, 39 and 41 come from the user's sheet `arms8` (3 x 3, `PALMS` in `tools/cut-sprites.py`, v4.52): same design as the near arm and a full glove, like set 38 (user's wish). The other sets' far hands are right as they are, bare fingers included (he checked them). New ones: `tools/key-white.py ... solid`, a line in `PALMS`, `python3 tools/cut-sprites.py armor arms`.
- NO side-view chests (user's rule, v4.49): the sprites, `chest2.webp` and their code are gone. Never ask for, make or use them: every chest keeps its one 3/4 picture in every move (`drawTorso()`).
- None of sets 31 to 42 lies in the world yet: the user places them; the sandbox and Give All Items have them.

## New Creatures (do this whenever the user sends a creature sheet, without being asked)
- A creature is a whole-picture enemy (bat, spider), not a skeletal-rig one. All of it lives in `js/creatures.js`; the steps are at the top of that file.
- ALWAYS slice the sheet and ship it as WebP: save the full sheet as lossless `creatures/<kind>.webp`, or one per pose set in `creatures/<kind>/` listed under `sheets` (never commit the PNG or JPEG; cut out a white background first, holes between legs and teeth included), list a tight box and anchor for every pose in `CREATURES`, then run `python3 tools/cut-sprites.py creatures`. That writes `creatures/parts/creature_<kind>.webp` and `data/sprite-packs.json`, and leaves every other pack alone.
- Ask for 4 big poses per image: poses around 1100 px wide look right next to the knight, 300 px ones look soft. `cutTo` keeps the pack the game loads small.
- The spider's walk and run are built from one still pose by `tools/spider-gait.py`; its feet follow the ground it covers. The Broodmother uses the same art, so check her too.
- Use every row of the sheet (idle, move, each attack, hit, death). Keep row labels, divider lines and neighbouring poses out of the boxes. Sheets face right; the game flips them.
- Give it attacks in `CREATURE_MOVES` (each with a readable wind-up; roll, block and parry must all work) and a brain in `CREATURE_AI`. A new creature that needs another one's art (shared acid) must list both in `creaturePacks()`.
- EVERY mob needs a way to roll, dart or jump to the player's other side (user's rule): "Slipping past you" in `js/creatures.js`. Skeletons roll and the spider darts; a new ground creature leaps automatically, tune it with `slip` in `CREATURES`. A flier needs an attack that crosses over (the bat's dive); a boss needs its own.
- Place it in a region's `enemies` with a `kind` and a new unique id. Retired ids, never reuse: `sk2`, `sk4`, `sk5`, `sk9`.
- Mix enemies and pace them: quiet stretches, then the odd big group. Swap out skeletons where it gets crowded. Keep them away from bonfires, jumping platforms and boss arenas.
- Hits go through the shared impact code in `js/combat-ik.js`, for rig figures and creatures alike: `holdHit(sec)` (hitstop: about 0.07 light, 0.13 heavy, 0.05 to 0.09 on a block, shorter when blows come in quick succession; never set it for a miss) and `hitFx(tgt, c, heavy)` (flash, shudder, impact star, pumping wound). Knockback shows when the hold ends.
- ANY move that smashes the ground (slam, dive slam, heavy blade into the floor, heavy landing; creatures, bosses, players) must show the Earthquake Slam effect (Q8) at the point of impact. `groundStrike(x, y, dir, size)` does it together with dust, chips and shake; `groundSmash()` is the crater alone. Scale it to the attacker.
- Every foot must reach the floor, rear legs included: the floor strip is thin, so feet drawn higher up for depth look like floating. Lengthen the legs in the sheet and set the anchor slightly above the lowest foot. Check it on the Broodmother, where a gap is biggest.
- A heavy or skill blow that kills a bat or blood whelp blows it to pieces, like skeletons (user's rule): outlines in `CREATURE_CHUNKS`. A new small creature gets its own entry.
- A corpse must rest on the ground line, not stand above it: put its anchor just under the heap, with the front bones over the floor's edge.
- Before pushing, look at every animation in the running game and check fights at 60 and 20 fps.

## Beasts of the Emberwood (`js/beasts.js`)
- Bear, hound and crow, the user's art, 4 poses per sheet in `creatures/<kind>/`. The bears took the spiders' places in the hub's caves, crows the bats'; hounds and crows live in the open forest beside all 17 bandits (user's choices). The Undead Caves keep their spiders and bats.
- User's design for the bear: standing he takes 35% (`BEAR.hide`) and hardly bleeds. He makes his charging leap every few seconds, by a clock of his own (`leapAt`), so nobody waits for it. If it misses, is blocked or is parried he goes `down` for 2.5 s: red glow (`openGlow()`), double damage, blood in fountains. If it strikes, he stays up. All numbers are in `BEAR`.
- Hooks a creature can use now: `pose(e)` picks the frame, `form(e)` leans and squashes it, `toll(e)` scales damage (in the attacker's game only, never in `hurtMob()`), `gore(e)` scales blood, `lossy` packs art that came as JPEG small.
- Co-op: only a guest knows that the leap struck him, so he tells the host `mauled`; a block or parry goes as `stun`.
- Low bodies need tall hit areas: at 20 fps a blade never reaches below about 115 above the ground.
- The hound dodges a LOT and is fast (user's rule): `HOUND`, `houndDodge()` weighs every swing and shot once, springs back or over your head, and again after a wound; open while it bites, and for a moment after each spring (`rest`; the user found it slightly too strong, and wanted no more than a slight nerf).
- The hound's death is laid flat by `tools/hound-lie.py` from the user's art (`death-poses.webp`), because its legs held the belly up and the corpse seemed to float. `liesDown` turns a corpse along the slope.
- Brains must keep a decision for a moment (`want`, `roam` in the hound's): one that flips at a distance every frame looks like shaking (the user noticed).
- The walks are built by `tools/beast-gait.py` from the first idle pose, because the bear's walking sheet has hind legs that stand still (`walk-poses.webp`, unused).
- The three have no voices of their own yet: `BORROWED`. New files `sfx_vo_<bear|hound|crow>_<cry|attack|hurt|hurt_heavy|death>_<n>.mp3`, counted in `VOICE_SFX`, take over by themselves.
- `python3 tools/cut-sprites.py creatures bear hound` cuts only those named.

## Frame Viewer (`js/frame-viewer.js`, main menu)
- The user's tool for smoothing animations: any model, any move with its effects, one frame (1/60 s) forward or back. He may name a move and a frame ("bear, Charging Leap, frame 45"): count from 1, `viewer.at` is one less.
- It runs the game's own code on an empty stage; its header explains it. New creatures, bosses, bandits, weapons and armor appear by themselves. A new kind of player move needs a line in `HERO_MOVES`, a boss with code of its own one in `foeMoves()` and `stepFoe()`.
- Going back replays from frame 0, so every frame must come out the same each time: use `Math.random()` and `performance.now()` only, and empty new effect lists in `clearStage()`. After changing it, compare a frame reached forwards with the same one reached backwards.

## Select Piece (`js/piece-editor.js`, in the Frame Viewer)
- The user's tool: he takes a piece of a character, moves, turns or flips it, and pastes the prompt it writes to you. Its header explains the design. Changes count for the ONE frame named, never for the rest of the move (user's choice).
- Reading such a prompt: `piece "..."` is the id in an `onPiece()` / `partPiece()` call (`drawFigure()` in `js/combat-ik.js`, `drawWyrmBones()` in `js/dragon.js`; `body` is a whole creature). `dx`, `dy`, `rot` are in the space of that call: x forward for figures, y DOWN, radians; for a creature's `body` x is to the right of the screen. `flip` mirrors the picture about a point given from the joint, along the picture.
- Loose: lay it over the picture as `layPiece()` does. Joined: put it into the pose as `desk.pose()` and `desk.limb()` do, so that the limb follows. Use the same sums, then the spot is exact; compare joint and angle with `Joint ends at`.
- `state ... at ... s` names the moment: the frame is 1/60 s long and lies around it. Attacks run through it at any frame rate, so hold the change for that 1/60 s.
- In the game such a frame is a line in `placed` of the move's `hand` (`ANIMS` in `js/combat-ik.js`; `light2` has three), laid over the curve by `placeHand()`. The numbers add to the curve: after changing its keys, check those frames again.
- Many frames of one move placed by hand show the shape he wants, not single frames to hold: when he asks for it smooth, fit curves through them. All three Lights are made so: `hand` in `ANIMS.light1` to `light3` (`js/combat-ik.js`), the players' sword arm as `[time, arm, reach, blade]` on a spline (`easeThrough()`), laid over the move by `handOver()`. Bandits and bosses keep the old arm and its timing in Light 1 and 2 (`isMob()`). `grip`, `far` and `dip` in there are the shield hand: it must never hang over the crossguard on its way to the grip (the user noticed). Few keys, or it gets choppy again; `cut` must last as long as the blade comes down.
- The Heavy is made so too: `hand` in `ANIMS.heavy`, where `sink`, `push` and `nod` add the drop on one knee, its small step forward and the raised head to the body's own curves.
- User's rule: a weapon sits in the fist as it does in idle, coming out on the thumb's side, in every move. Never mend a wrong grip by flipping or swapping the hand's picture (he rejected that): the ARM is wrong. Measure it: blade angle minus forearm angle is about -1.4 in idle and -0.5 to -1.5 in the sword's swings; above 0 is a reverse grip.
- Level swings (`level: true`): the bat swing's arm is `batArm()`, the running whirl's `whirlArm()` (`js/weapons.js`), shared by Acid Swing, Leg Breaker and Rolling Boulder, and by mace enemies. Their smear is `drawLevelSmear()`, its far half under the body. In the whirl he turns with the mace: `turn` -1 in the pose, mirrored by `turnedBody()`; `round: true` lets it hit behind him too.
- User's rule: EVERY grounded overhead smash, on every weapon and unique move, swings like the Heavy, for enemies and bosses too (`hand.all`). Jumping attacks never: they are different. A new one copies `ANIMS.heavy` and keeps its own `dur`, or calls `heavyArm()` with its own times. One-handed ones (`one: true`: `mc_smash`, `sp_light3`) get the same arm and weapon, and the shield hand stays as it is. Change the Heavy's keys and all of them change; effects in the ground wait for `ground`.
- User's rule: EVERY uppercut, on every weapon, for enemies and bosses too, swings like Light 2 with `riseArm()` (`js/combat-ik.js`): weapon level at the hip pointing forward, ripped up, laid back over the head; never a reverse grip. In use: `crouch_heavy`, `special`, `gs_light2`, `gs_rise`, `gs_drag` (its point now ploughs along in FRONT of him), `mc_upper`. `hold` says what the other hand does. Change Light 2's keys and all of them change. The bow's uppercut keeps its own arms: its grip was right. A greatsword stays on his near side all the way (`near: true`, user's wish: it must not change sides at the end) and its last key is exactly the pose it is carried in (`TO_SHOULDER`), or it jumps when the move is over. The sword's Crouch Heavy starts from the crouch, goes lower and reaches far out (`out`, user's wish); the greatsword's Rising Cut keeps the higher body (`RISING_BODY`).
- User's rule: EVERY thrust, on every weapon, for enemies and bosses too, goes in like Light 3 with `thrustArm()` (`js/combat-ik.js`): level at the hip, straight in from there, low, lifted into guard; never a reverse grip. Each keeps its own start, body, speed and moment of the hit (user's choice: from the hip on, not the swing over the top). ONE hand on the weapon while it goes in, greatswords too (user's choice); `two` gives the second hand back, `freeHand()` swings it. In use: `crouch_light`, `sprint_attack`, `q_thrust`, `q_laser`, `gs_light1`, `gs_heavy`, every `thrustMove()`, `ga_impale`, `ga_charge`, `sp_light1`, `sp_light2`, `sp_charge`, `sp_dash`, `sp_poke`, `sp_airpoke` and `sp_slide` (the last two turned downward with `aim`), `vg_ready`, `vg_fling`. Enemies' own Light 3 is `hand.mobs`. Change Light 3's keys from 0.23 on and most of them change; the two dashes and the Vanguard have keys of their own. The blade is about 84 above the ground at full reach: effects on it belong there.
- A new piece of a figure must be drawn through `partPiece()` or `onPiece()`, or it cannot be taken. `pieceDesk` is null in the game and must stay so.

## Working Style
- Touch ONLY the files named for the current task.
- List planned edits before changing files; keep responses short.
