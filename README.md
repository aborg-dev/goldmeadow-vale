# Goldmeadow Vale

A small single-player browser RPG in the style of classic MMO starter zones. You get one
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

## Deploy to GitHub Pages

The repo includes a workflow (`.github/workflows/pages.yml`) that publishes the game on every push to `main`.

1. Create a GitHub repo, add it as a remote, and push: `git remote add origin <url>`, then `git push -u origin main`.
2. In the repo go to **Settings → Pages → Build and deployment**, and set **Source** to **GitHub Actions**.
3. The workflow runs on the next push. You can also re-run it from the **Actions** tab. The game is then live at
   `https://<user>.github.io/<repo>/`.

All paths are relative, so the game works under the `/<repo>/` subpath. Saves are kept per browser and site, so progress
from `localhost` doesn't carry over to the hosted version. Controllers work too, since Pages is served over HTTPS.

## Controls

| Key | Action |
|---|---|
| W/S, A/D, Q/E | Move, turn, strafe (A/D strafe while holding right mouse) |
| Space / R | Jump / autorun |
| Left-drag / Right-drag | Orbit camera / steer character (both buttons = run) |
| Left-click / Right-click | Select / attack, talk, loot, collect |
| Tab, F | Next enemy, start auto-attack |
| 1–7 | Abilities |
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
to any guard (right-click) for directions, which marks the destination on your minimap and map.

## Voices

Every spoken line comes pre-recorded with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), an open neural
text-to-speech model, rendered offline into small Opus clips under `audio/voice/` (about 2.6 MB for all 144 lines).

- **Who speaks:** quest givers read their greeting and quest text, guards give directions, and citizens, kids, and
  the bard speak their small talk. Each character has their own voice (the cast is in `tools/voice-lines.mjs`).
- **Loading:** clips load only when a line is first spoken. Music and ambience dip while someone talks.
- **Controls:** the speaker icon in a dialog replays or stops the line, **V** turns voices on or off, and mute
  silences them.
- **Fallback:** a line without a recording, or whose text changed since it was recorded, falls back to the browser's
  speech synthesis.

**Re-recording after editing dialogue:** run `npm run voices`. It needs `uv` and `ffmpeg`, plus the model files in
`tools/.tts/` (`kokoro-v1.0.onnx` and `voices-v1.0.bin` from the
[kokoro-onnx releases](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0)). Only new or
changed lines are rendered, and the whole set takes under a minute on a desktop CPU.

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
Right-click a player to wave. Max-level characters occasionally log off and are replaced by new low-level ones.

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
| Left stick / Right stick | Move (you face where the camera looks) / camera |
| A / B | Jump / back, close, cancel, clear target |
| X / Y | Interact (talk, loot, collect, or attack) / target next enemy |
| RT, LT, D-pad ↑→↓←, RB | Abilities 1–7 |
| LB + D-pad | Character / Bags / Map / Quest log |
| Start / Back | Bags / Quest log (Back switches windows when menus are open) |
| L3 / R3 | Autorun / reset camera |

When a window is open, the D-pad moves a highlight and A selects (for bag and gear slots, A means use or equip).

## Layout

The code is split in two. `js/sim/` is the game itself: the rules, the world's shape, and everything
that moves and thinks. It never touches the renderer, the page or audio. It reports what happens
through events (`js/sim/events.js`), and the browser side draws, plays and shows them. The same
simulation runs in Node with no browser (`npm run sim-check`), which is the groundwork for a
multiplayer server.

The simulation (`js/sim/`):

- `data.js` holds classes, abilities, items, mobs, spawns, NPCs, and quests. Tune balance here.
- `game.js` holds units, combat, mob AI, abilities, quests, loot, inventory, projectiles, and save/load.
- `terrain.js` holds the terrain height, water, roads, regions, and the collision shapes.
- `bots.js` holds the simulated players: AI, chat, and reactions.
- `crafting.js` holds the professions: herb and ore nodes, gathering, skill-ups, trainers, and crafting.
- `cityplan.js` generates Valcrest's plan from a fixed seed: walls, bay, terraces, blocks, streets, piers, slipways, the bridge, and the houses (with the wealth of each part of town).
- `shops.js` puts a shopkeeper in every shop house, with wares to suit the shop.
- `worldevents.js` runs the world events: their timers, phases, foes, bots joining in, and rewards.
- `city.js` holds Valcrest's population (citizens, guards, kids, bard), their homes and daily round, and routing along the streets.
- `events.js` is how the simulation reports what happens.

The browser client (`js/`):

- `main.js` holds the renderer, input, camera, the main loop, and character creation.
- `view.js` gives units and objects their models, animates them, draws spell effects, and turns simulation events into sounds and UI.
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
- `tools/voice-lines.mjs` and `tools/gen-voices.py` collect every spoken line and render them with Kokoro TTS.
- `tools/model-viewer.html` is a dev page that shows every character model in every pose. Open `http://localhost:8000/tools/model-viewer.html?model=mage&view=side` to check animations and weapon grips. It isn't deployed.
- `vendor/three/` holds the vendored three.js build and post-processing add-ons (`tools/vendor-three.mjs` refreshes it).
