# Goldmeadow Vale

A small single-player browser RPG in the style of classic MMO starter zones. You get one
zone with a walled capital city, two classes, 24 quests, levels 1–10, and two elite bosses.

## Run locally

ES modules don't load over `file://`, so serve the folder over HTTP:

```sh
npm start              # python3 serve.py, port 8000
# then open http://localhost:8000
```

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
| G | Toggle graphics quality (bloom, grass, shadow detail) |
| N | Toggle music (the speaker button mutes all sound) |
| V | Toggle quest voices |
| F3 | FPS counter (frame time, draw calls, triangles) |

## Valcrest, the capital

Take the north road out of Ashford (Marshal Hendry sends you there after *Wolves at the Gate*). The walled
city has these places:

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

Quest givers read their greeting and quest text aloud when you talk to them, each in their own voice. Guards
speak their directions, and citizens speak their small talk. Music and ambience dip while someone is talking.

- **Controls:** the speaker icon in the dialog title replays or stops a line, **V** turns voices on or off, and the
  mute button silences them too.
- **Where the voices come from:** the browser's built-in speech synthesis. Windows, macOS, Android, and Chrome ship
  with voices. On Linux, Firefox and Chromium need `speech-dispatcher` installed (with `espeak-ng` or another
  synthesizer). Without any voices the game stays silent and says so once in chat.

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

- `js/data.js` holds classes, abilities, items, mobs, spawns, NPCs, and quests. Tune balance here.
- `js/world.js` holds terrain, vegetation, buildings, collision, and the map image.
- `js/models.js` holds procedural low-poly character models with jointed limbs, and their animation.
- `js/voice.js` holds spoken dialogue: quest givers, guards, and citizens read their lines through the browser's speech synthesis.
- `js/audio.js` holds the synthesized sound: effects, positional audio, reverb, ambience, and generative music.
- `js/sky.js` holds the day/night cycle, weather, sky dome, clouds, rain, lightning, and night lights.
- `js/post.js` holds the height fog and god-ray pass, plus the color grade.
- `js/pixtex.js` holds the procedural pixel textures and their triplanar shader injection.
- `js/fx.js` holds the particle systems (spell trails, impacts, smoke, embers, dust, ambient motes).
- `js/game.js` holds combat, mob AI, abilities, quests, loot, inventory, and save/load.
- `js/ui.js` holds the HUD, windows, nameplates, floating combat text, and minimap.
- `css/style.css` holds the UI skin (panels, frames, bars, buttons). Fonts come from Google Fonts and fall back to system serif and sans fonts offline.
- `js/icons.js` holds the inline, gradient-shaded SVG icons, so no emoji font is needed.
- `js/bots.js` holds the simulated players: AI, chat, and reactions.
- `js/crafting.js` holds the professions: herb and ore nodes, gathering, skill-ups, trainers, and crafting.
- `js/city.js` holds Valcrest's population (citizens, guards, kids, bard, pigeons), its street graph and routing, bells, and fireworks.
- `js/gamepad.js` holds controller input and menu navigation.
- `tools/model-viewer.html` is a dev page that shows every character model in every pose. Open `http://localhost:8000/tools/model-viewer.html?model=mage&view=side` to check animations and weapon grips. It isn't deployed.
- `vendor/three/` holds the vendored three.js build and post-processing add-ons (`tools/vendor-three.mjs` refreshes it).
- `js/main.js` holds the renderer, input, camera, the main loop, and character creation.
