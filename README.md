# Goldmeadow Vale

A small browser RPG in the style of classic MMO starter zones, single-player or co-op with friends ([Multiplayer](#multiplayer)). You get one
zone with a walled capital city, two classes, 24 quests, levels 1–10, and two elite bosses.

The vale is 1,400 by 900 yards: about three minutes' run from east to west. Ashford and the starter lands lie in the
east: Greywood, Millbrook Farms, Mirrormere Lake, Sunmeadow, Fenwick Hollow, Brambleback Camp and Thornwick Ruins. The
Greyspine, a mountain ridge, runs down the middle and is crossed at one guarded pass. Beyond it, in the west, are the
harder lands (Pinewatch Woods, the Barrow Downs, Rustclaw Quarry, the Ironreach Hills, the Redmask Hideout) and the
capital, Valcrest, on the shore of Westmere Sound in the north-west corner.

## Run locally

ES modules don't load over `file://`, so serve the folder over HTTP:

```sh
npm start              # python3 serve.py, port 8000
npm run dev            # same, plus live reload while you edit
# then open http://localhost:8000
```

With `npm run dev`, saving a file under `js/` or `index.html` reloads the game and drops you straight back into
the world with your character. CSS changes swap in without a reload.

The server listens on all network interfaces, so phones, laptops, and other computers on the same network can play
too. It prints the addresses to use, such as `http://192.168.1.20:8000`. To keep it to this machine only, run
`python3 serve.py 8000 127.0.0.1`.

Browsers only enable controllers on secure pages: `localhost` or HTTPS, like the GitHub Pages version. On another
device, a plain `http://<ip>` address gives you keyboard and mouse but no gamepad.

Three.js comes in the repo under `vendor/three/` (only the files the game uses), so nothing needs to be installed.
To upgrade it, run `npm install three@<version>` and then `npm run vendor`.
Progress saves automatically to `localStorage`.

## Multiplayer

Up to eight friends can play in one shared world. One of you runs the server (it needs Node 18 or newer):

```sh
npm install        # once
npm run server     # port 8080; or: npm run server -- 9000
```

To keep strangers out, give it a password: put it in `server/password.txt` (git ignores that file), or run
`npm run server -- --password <word>`, or set `GAME_PASSWORD`. The start screen then asks for it, and each browser
remembers it after the first time.

Everyone opens `http://<that machine's address>:8080/` (the server prints it). Over [Tailscale](https://tailscale.com),
share the machine with your friends and run `tailscale serve --bg 8080` to give it an HTTPS address
(`https://<machine>.<tailnet>.ts.net/`), which controllers need. The start screen then offers
**Play online**; with it ticked, *Enter World* and *Continue* join the server's world instead of starting your own.
Your character is the one saved in your browser, and it keeps saving there, so you can take it between
single-player and any server.

In the shared world:

- **You fight together.** Everyone who hits a creature gets the kill: the experience, the quest credit,
  and their own loot from the corpse. World events reward each player for their own part.
- **Each player has their own quests, bags and loot windows.** Gathering nodes and quest objects are shared.
- **Chat** (Enter) goes to everyone nearby, `/g` to everyone. Other players have green nameplates and show
  as green dots on the minimap.

The server runs the world itself (the same simulation as single-player) at 30 steps a second, and sends each
player what changed near them 15 times a second, compressed: about 3–7 KB/s per player (things further than 60 m update
less often). Events about you (your hits, your messages) are sent at once. A step takes under 10 ms of the 33 ms
budget with 16 players (`MAX_PLAYERS=16 npm run server` raises the default limit of 8). Your browser moves your character
immediately and draws everyone else a tenth of a second in the past, smoothly. As in Valheim, the fighting that
involves you is worked out in your browser. What your swings and skills hit, and for how much, is decided there, so
they land (sound, pause, number) the moment you see them; the server checks each claim is plausible and applies it. A
blow on you waits until it lands on your screen, and your browser judges it from what you were doing (rolling,
blocking, parrying), shows the outcome at once and tells the server. Fireballs and shards fly on the server. On an uneven connection (a relay, Wi-Fi) the smoothing delay grows to match, up to 0.4 s. The game files are served by
the same server, so friends need nothing else. GitHub Pages can only host the single-player game, because it
serves static files only.

To try it alone: `npm run server`, then open two browser windows (one in a private window, so they keep separate
saves). `node tools/net-test.mjs ws://localhost:8080/net Name warrior 60` joins a headless simulated player.

## Deploy to GitHub Pages

The repo includes a workflow (`.github/workflows/pages.yml`) that publishes the game on every push to `main`.

1. Create a GitHub repo, add it as a remote, and push: `git remote add origin <url>`, then `git push -u origin main`.
2. In the repo go to **Settings → Pages → Build and deployment**, and set **Source** to **GitHub Actions**.
3. The workflow runs on the next push. You can also re-run it from the **Actions** tab. The game is then live at
   `https://<user>.github.io/<repo>/`.

All paths are relative, so the game works under the `/<repo>/` subpath. Saves are kept per browser and site, so progress
from `localhost` doesn't carry over to the hosted version. Controllers work too, since Pages is served over HTTPS.

## Combat

Fights are aimed and physical, in the spirit of Valheim (the full design is in [docs/combat.md](docs/combat.md)).
Click the game to capture the mouse; the crosshair is where you attack. Enemies telegraph what they're about to
do: a wind-up you learn to read, a circle filling on the ground where something will land, a lane in front of
a charger, a red **!** over an attack you can't block. Every hit can be avoided by blocking, parrying or rolling,
and stamina pays for all of it. Wear an enemy's poise down (or parry it) and it's **staggered**: it reels for a
moment and takes double damage.

- **Warrior** (sword and shield): a three-hit combo, a heavy overhead chop that breaks shields and shells, a
  shield block (raise it just before a hit lands to parry), and a roll. Skills: Charge, Battle Shout, Rend, Second
  Wind, Thunder Clap, Execute.
- **Mage** (staff): firebolts that fly where you aim (hold to charge a fireball), a piercing Frost Shard, a ward
  that blocks and parries like a weaker shield, and a blink instead of a roll. Casting slows you, so keep moving.
  Skills: Arcane Ward, Flame Burst, Mana Surge, Frost Nova, Pyroblast (aim a meteor at the ground).

Every creature fights its own way: wolves circle and lunge, boars paw the ground and charge in a straight line
(and are dazed if they hit a tree), crabs shrug off hits from the front, enforcers hide behind shields,
geomancers mark the ground before stone erupts, archers draw before they loose. Simulated players fight by the
same rules, each with a skill level of their own. `node tools/balance.mjs` pits a simulated player of three
skill levels, both classes, against every creature at its level and reports how often it wins, how long it
takes and how much health it costs.

## Controls

| Key | Action |
|---|---|
| Mouse | Turns the camera and aims. A window or the menu (Esc) shows the cursor; closing it takes you back |
| W A S D | Move, relative to the camera: you turn and run that way. While blocking, attacking or casting you keep facing the crosshair, and A/D sidestep, S backs up |
| Shift / R | Sprint / autorun |
| Left click | Attack (combo), where the crosshair is. Mage: firebolt, hold to charge a fireball |
| Right click (hold) | Block / ward; just before a hit lands, it parries |
| Middle click / F | Heavy attack; mage: Frost Shard |
| Space while blocking, or Ctrl | Dodge roll toward where you're moving; mage: blink |
| Space | Jump |
| E | Use: talk, loot, collect (under the crosshair, or nearest) |
| 1–6 | Skills, aimed with the crosshair |
| 1–9 / E / Q in a window | Loot, conversations, vendors, the death screen: pick a choice / the main button (Take All, Accept, Complete Quest, Release Spirit) / back |
| Mouse wheel | Zoom |
| B C L M K H | Bags, Character, Quest log, Map, Professions, Help |
| O / Esc | Settings: graphics, volumes, interface, camera controls (Esc opens them when nothing else is open) |
| G | Toggle graphics quality (bloom, grass, shadow detail) |
| N | Toggle music (the speaker button mutes all sound) |
| V | Toggle quest voices |
| F3 | FPS counter (frame time, draw calls, triangles) |

## World events

Every few minutes, somewhere near you, something happens that anyone can join. An orange shield
marks it on the map and minimap, and a panel shows its objective while you're there. Its foes scale
with how many are taking part, and the simulated players come and help. Everyone who joins in is
rewarded by how much they did: gold for a big part, silver for some, bronze for being there.

- **The Greymane Pack** (level 1-3, west of Ashford): wolves come out of Greywood for the village,
  and then their alpha.
- **Supplies for the Pass** (level 2-5, the west road): escort Teamster Hobb's handcart from Ashford
  to the fort on Greyspine Pass. Wolves and Redmasks ambush it on the way.
- **Redmask Raid on Millbrook** (level 3-5): three waves of raiders try to burn the farmhouse, the
  barn and the fields. The last wave is led by the Firebrand.
- **The Barrow King Wakes** (level 7-10, the standing stones on the Barrow Downs): the dead rise,
  then the Barrow King.

## Valcrest, the capital

Take the west road out of Ashford, over Greyspine Pass (Marshal Hendry sends you there after *Wolves at the Gate*).
Valcrest wraps around a bay of the sound: a waterfront of quays, piers and slipways, a wharf on a peninsula, and an
island fort with a lighthouse at the end of a long bridge. Its walls run round the landward sides; inside, the city
climbs in three terraces from Lowtown and the harbour up to Crownhill and the keep, through a tangle of crooked
streets and about a hundred houses. Every house can be walked into (the roof and upper floor fade away
while you're inside), and they follow the city's fortunes: stone manors with gardens on Crownhill, merchants'
shops and workshops on the middle terrace and along the main streets, and cramped timber homes in Lowtown and
by the water. Each townsperson has a home: by day they work or walk the streets, some spend the evening at the
Copper Kettle, and at night everyone goes home and the windows light up. About twenty of the houses are shops,
each with a shopkeeper behind the counter: bakers, grocers, butchers, a fishmonger by the harbour, a vintner, an
apothecary, tailors, cobblers, chandlers and a Lowtown pawnbroker. The Regent's Keep and the Spire of Stars can be
climbed floor by floor, from the Keep's great hall to its battlements and up the Spire's spiral stair to the
observatory. Its districts are:

- the Crown Plaza, with its fountain and market stalls
- the Cathedral of the Dawn
- the Spire of Stars, a mage tower
- the Regent's Keep on the hill
- the Copper Kettle tavern, with a bard
- a training yard with dummies
- the Queen's Garden
- the rat-infested Undercroft in the Old Quarter

The city has 10 quests and new vendors. Its quests ask you to tour the landmarks, hit training dummies, clear the
Undercroft rats, find a lost cat, track down a thief, and finally become *Champion of Valcrest*.

Citizens run errands and chat, guards patrol, kids play tag, pigeons scatter, and the cathedral bells ring. Talk
to any guard (E) for directions, which marks the destination on your minimap and map.

## Voices

Every spoken line comes pre-recorded with [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS), an open neural
text-to-speech model, rendered offline into small Opus clips under `audio/voice/`. Each speaker is described in
words, for example *"an old Scottish quarry foreman: loud, gravelly and agitated"*. Qwen3-TTS's voice design model
makes a voice to match, once per character, and its cloning model then voices every one of their lines in that
voice, so each character sounds like themselves, the same in every line, and reads with expression.

- **Who speaks:** quest givers read their greeting and quest text, shopkeepers greet you, guards give directions,
  and citizens, kids, and the bard speak their small talk. The descriptions are in `DESIGN` in
  `tools/voice-lines.mjs` (shopkeepers' come from their trade, plus an age and accent of their own).
- **Loading:** clips load only when a line is first spoken. Music and ambience dip while someone talks.
- **Controls:** the speaker icon in a dialog replays or stops the line, **V** turns voices on or off, and mute
  silences them.
- **Fallback:** a line without a recording, or whose text changed since it was recorded, falls back to the browser's
  speech synthesis.

**Re-recording after editing dialogue:** run `npm run voices`. Only new or changed lines are rendered. It runs on
the GPU and needs `uv` and `ffmpeg`; set it up once with `npm run voices:setup` (PyTorch for AMD GPUs and
Qwen3-TTS in `tools/.tts/qwen-venv`; the models download on first use). On a Radeon RX 6800 XT designing the voices
takes about half a minute each (once; they're kept in `tools/.tts/qwen-refs/`), and voicing takes about 7-11
seconds per second of speech, so the whole game takes a couple of hours and a single changed line about a minute. `npm run voices:kokoro` still renders the older, much faster [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M)
voices (`tools/gen-voices.py`, on the CPU, in under a minute).

## Professions

There are two gathering professions and three crafting professions, each learned from a trainer:

| Profession | What it does | Apprentice trainer (skill cap 50) | Journeyman trainer in Valcrest (skill cap 100) |
|---|---|---|---|
| Herbalism | Pick Meadowsweet, Bramblethorn, Mirror Lily, Duskcap, and Emberroot | Oda (Ashford) | Ilsa |
| Mining | Mine copper, tin, and iron veins. Needs a Mining Pick from a blacksmith | Harlan (Ashford) | Gideon Hale |
| Alchemy | Brew healing and mana draughts, plus 30-minute stat elixirs | Gerta (Ashford) | Ilsa |
| Blacksmithing | Smelt bars and forge plate gear and weapons. Needs the Ashford smithy or the Valcrest forge | Harlan (Ashford) | Gideon Hale |
| Tailoring | Weave linen (dropped by bandits and goblins) into cloth gear | Oda (Ashford) | Sabine |

- **Skill-ups:** recipe and node names are colored by difficulty: orange, yellow, green, or gray (no more skill-ups).
- **Journeyman:** this rank needs skill 45 and level 5.
- **Tracking:** gathering nodes you can use show on the minimap. Open the professions window with **K** (or **LB + Y** on a controller).

## Look & atmosphere

The renderer aims for a moody Nordic-survival look:

- **Textures:** chunky pixel-art textures are generated in code (soil, rock, planks, stone blocks, shingles, bark,
  needles) and drawn with nearest-neighbour filtering.
- **Fog:** thick height fog that catches the sunlight, with god rays when you face the sun.
- **Forests and grass:** tall tiered pine forests and swaying grass.
- **Color:** a split-toned color grade.
- **Day and night:** a full cycle of 20 real minutes, with starry, moonlit nights and lamps that light up after dusk.
- **Weather:** it changes on its own (clear, overcast, rain, thunderstorms).

Try `/time 6` (sunrise), `/time 18`, `/time 23`, or `/weather storm` in chat. Press **G** for a lighter Low mode
if your GPU struggles.

## Other players

Sixteen simulated players share the vale. They pick hunting grounds that match their level,
quest at the hubs, rest after fights, die and run back from the graveyard, level up, and chat
in General. They leave alone mobs you've tagged (gray nameplates mean someone else tagged that mob).
If you're losing a fight, a nearby player may jump in to help, and the kill still counts for you.
Press **Enter** to talk to them; try `/wave`, `/dance`, `/cheer`, or `/g <message>` for General.
Press E at a player to wave. Max-level characters occasionally log off and are replaced by new low-level ones.

## Controller

Any controller the browser reports with the standard (Xbox-style) layout works.
**Steam Controller:** keep Steam running and give the browser the *Gamepad* Steam Input
template (for example, add the browser as a non-Steam game, or set the Desktop configuration
to Gamepad). With that template the right trackpad acts as the right stick. Without Steam
Input the controller falls back to mouse/keyboard emulation, which also works with the game.

If the controller doesn't respond, open Help (H). Its **Controller status** section shows every pad the browser
detects, its mapping, and live button and stick values. The character screen shows the same thing. Open the game at
`http://localhost:8000`, because browsers block controllers on non-secure addresses such as a LAN IP.

| Button | Action |
|---|---|
| Left stick / Right stick | Move / camera and aim |
| RT / LT / RB | Attack (hold to charge, mage) / block, parry / heavy attack |
| B | Dodge roll (mage: blink); in menus: back. LB + B opens settings |
| A / X | Jump / use: talk, loot, collect |
| D-pad ↑→↓←, Y, LB + A | Skills 1–6 |
| LB + D-pad | Character / Bags / Map / Quest log |
| Start / Back | Bags / Quest log (Back switches windows when menus are open) |
| L3 / LB + L3 / R3 | Sprint / autorun / reset camera |

When a window is open, the D-pad moves a highlight and A selects (for bag and gear slots, A means use or equip).

## Layout

The code is split in two. `js/sim/` is the game itself: the rules, the world's shape, and everything
that moves and thinks. It never touches the renderer, the page or audio. It reports what happens
through events (`js/sim/events.js`), and the browser side draws, plays and shows them. The same
simulation runs in Node with no browser (`npm run sim-check`), and as the multiplayer server
(`npm run server`), which runs it for several players at once: a player's own state (their target, open loot,
messages) is set aside while the server handles the others (`asPlayer` in `game.js`).

The simulation (`js/sim/`):

- `data.js` holds classes, abilities, items, mobs, spawns, NPCs, and quests. Tune balance here.
- `game.js` holds units, damage and auras, the player and mob updates, quests, loot, inventory, and save/load.
- `combat.js` is action combat: stamina, attacks and their hit shapes, blocks, parries, dodges, poise and stagger, aimed shots, and the class skills.
- `mobai.js` is how enemies fight: each creature's moves (wind-up, strike, recovery), and how it keeps its distance.
- `terrain.js` holds the terrain height, water, roads, regions, and the collision shapes.
- `bots.js` holds the simulated players: AI, chat, and reactions.
- `crafting.js` holds the professions: herb and ore nodes, gathering, skill-ups, trainers, and crafting.
- `cityplan.js` generates Valcrest's plan from a fixed seed: walls, bay, terraces, blocks, streets, piers, slipways, the bridge, and the houses (with the wealth of each part of town).
- `shops.js` puts a shopkeeper in every shop house, with wares to suit the shop.
- `worldevents.js` runs the world events: their timers, phases, foes, bots joining in, and rewards.
- `city.js` holds Valcrest's population (citizens, guards, kids, bard), their homes and daily round, and routing along the streets.
- `events.js` is how the simulation reports what happens.

Multiplayer: `server/server.mjs` runs the shared world and serves the game; `js/net/wire.js` is what goes over the
connection; `js/net/client.js` is the browser's side (playing the server's snapshots, smoothing, predicting your own player).

Tools: `tools/sim-check.mjs` plays ten simulated minutes headless; `tools/balance.mjs` measures fights; both play
through `tools/autoplay.mjs`, a simulated player that uses the same inputs as the keyboard and mouse.
`tools/models.html` (served by `npm run dev`) shows every character and creature model side by side, to turn and inspect.

The browser client (`js/`):

- `main.js` holds the renderer, input, camera, the main loop, and character creation.
- `view.js` gives units and objects their models, animates them, draws spell effects, and turns simulation events into sounds and UI.
- `view-combat.js` draws fights: telegraphs on the ground and over heads, staggers, parries, blasts, and camera shake.
- `view-city.js` holds Valcrest's decoration: the statue, pigeons, fountain spray, bells, and fireworks.
- `world.js` builds the terrain mesh, vegetation, buildings, and the map image, and registers their collision shapes.
- `halls.js` builds the buildings with several floors you can climb (the Keep and the Spire).
- `houses.js` builds enterable houses: walls with real openings, glazed windows, furniture to suit the owner, and an upper storey and roof that hide while you're inside.
- `models.js` holds procedural low-poly character models with jointed limbs, and their animation.
- `ui.js` holds the HUD, windows, nameplates, floating combat text, and minimap.
- `settings.js` holds the player's settings (saved per browser) and `settings-ui.js` the Settings window.
- `audio.js` holds the synthesized sound: effects, positional audio, reverb, ambience, and generative music.
- `voice.js` holds spoken dialogue: it plays the pre-recorded clips from `audio/voice/` and falls back to browser speech.
- `sky.js` holds the day/night cycle, weather, sky dome, clouds, rain, lightning, and night lights.
- `post.js` holds the height fog and god-ray pass, plus the color grade.
- `pixtex.js` holds the procedural pixel textures and their triplanar shader injection.
- `fx.js` holds the particle systems (spell trails, impacts, smoke, embers, dust, ambient motes).
- `icons.js` holds the inline, gradient-shaded SVG icons, so no emoji font is needed.
- `gamepad.js` holds controller input and menu navigation.
- `css/style.css` holds the UI skin (panels, frames, bars, buttons). Fonts come from Google Fonts and fall back to system serif and sans fonts offline.

Tools and vendored code:

- `tools/sim-check.mjs` (`npm run sim-check`) checks that `js/sim/` imports nothing from the client, then plays ten minutes of the game headless in Node and reports what happened.
- `tools/voice-lines.mjs` collects every spoken line and its speaker's voice; `tools/gen-voices-qwen.py` renders them with Qwen3-TTS (`tools/gen-voices.py` with Kokoro).
- `tools/model-viewer.html` is a dev page that shows every character model in every pose. Open `http://localhost:8000/tools/model-viewer.html?model=mage&view=side` to check animations and weapon grips. It isn't deployed.
- `vendor/three/` holds the vendored three.js build and post-processing add-ons (`tools/vendor-three.mjs` refreshes it).
