# Action combat

Goldmeadow Vale's combat is aimed, physical and readable, in the spirit of Valheim: you swing where you
look, enemies telegraph what they're about to do, and stamina decides how much you can attack, block and
dodge. Levels, gear, quests and the two classes stay; what changes is how a fight plays.

## Principles

1. **Every hit is earned and every hit is avoidable.** Nothing lands without a shape (an arc, a line, a
   circle, a projectile) and a wind-up you can see. A player who reads the enemy can take no damage.
2. **Stamina is the clock.** Attacking, blocking, dodging and sprinting all draw from it, and it only
   refills when you stop spending. Overcommitting leaves you open.
3. **Openings, not DPS races.** Enemies recover after their big moves; parries and staggers open them up
   for double damage. Good play is waiting for the opening, then taking it.
4. **Every creature is a small puzzle.** Wolves flank, boars charge in straight lines, crabs shrug off
   hits from the front, geomancers mark the ground before stone falls. Learning them is the fun.
5. **Melee and ranged are both full games.** The warrior lives inside the enemy's reach and wins with
   blocks, parries and timing; the mage lives outside it and wins with aim, spacing and blinks.

## Controls

| Action | Mouse and keyboard | Controller |
| --- | --- | --- |
| Move (camera-relative) | W A S D | left stick |
| Look and aim | mouse (the cursor is captured; Alt frees it, Esc releases it) | right stick |
| Light attack / cast | left click (hold to charge as a mage) | RT |
| Heavy attack | middle click or F | RB |
| Block / ward | hold right click | LT |
| Dodge (roll; blink as a mage) | Space while blocking, or Left Ctrl | B |
| Jump | Space | A |
| Sprint | hold Shift | left stick click |
| Skills | 1 to 6 | D-pad, and LB + D-pad |
| Use / talk / loot | E | X |

The character turns toward where you're moving, and snaps to face the crosshair whenever it attacks,
blocks or casts, so attacks always go where you aim.

## The player

**Stamina.** 70 + 3 per level. Refills at 24 per second once you've not spent any for 1 second (half as
fast while blocking). Running out doesn't stop you swinging the attack you started, but you can't start
another, and a block with no stamina breaks (you're staggered for a moment).

**Stagger and double damage.** Every enemy has *poise* that hits wear down. When it breaks, the enemy is
staggered for about 2 seconds: it drops what it was doing and takes **double damage**. Poise recovers if
it isn't hit for a couple of seconds. A perfect parry staggers outright.

**Blocking and parrying.** Holding block turns away hits from the front (a 140° arc). The block absorbs
damage up to its *block power* (the warrior's shield: 12 + 4 per level; the mage's ward: 6 + 2 per
level), and what it absorbs costs stamina. Raise the block in the last 0.25 seconds before a hit lands
and it's a **parry**: no damage, little stamina, and the attacker is staggered. Some attacks can't be
blocked (they're marked with a red flash on the attacker): those you dodge.

**Dodging.** A roll of about 5 metres in the direction you're moving (backwards if you're standing
still). For most of it you can't be hit. Costs 18 stamina. The mage blinks instead: a short teleport with
the same timing and cost.

### Warrior: sword and shield

- **Light combo** (left click, 12 stamina each): slash, back-slash, thrust. 110° arc, about 2.6 metres
  of reach. The third hit does 1.6× damage and more stagger. Press again during a swing to chain.
- **Heavy attack** (middle click or F, 26 stamina): an overhead chop with a long wind-up. 2.2× damage,
  heavy stagger, knocks small enemies back. Breaks shields and shells.
- **Block** with the shield; perfect timing parries.
- **Skills** (cooldowns, stamina):
  - *Charge* (level 2): dash along your aim, stagger the first enemy you hit.
  - *Battle Shout* (level 3): +attack power and faster stamina regeneration for two minutes.
  - *Rend* (level 4): a wide slash that bleeds everything it cuts.
  - *Second Wind* (level 5): heal over time.
  - *Thunder Clap* (level 6): a shockwave around you that damages, slows and staggers.
  - *Execute* (level 8): a huge thrust; four times the damage against a staggered or badly hurt enemy.

### Mage: staff

- **Firebolt** (left click, mana): a bolt that flies where you aim. Tap for a quick bolt; hold to
  charge for up to a second into a Fireball (2.2× damage, a 3-metre blast). Bolts can miss, and they
  hit the first thing in their way.
- **Frost Shard** (middle click or F, mana): a fast shard that pierces through every enemy in a line
  and slows them.
- **Ward** (hold right click): a weaker block and parry, on stamina like the shield.
- **Blink** (dodge): teleport about 5 metres.
- **Skills**:
  - *Arcane Ward* (level 3): a shield that absorbs damage.
  - *Flame Burst* (level 4): a cone of fire in front of you.
  - *Mana Surge* (level 5): restore mana over time.
  - *Frost Nova* (level 6): freeze everything near you in place.
  - *Pyroblast* (level 8): mark a spot with the crosshair; a meteor falls there after a moment.

Casting slows you to half speed, so a mage who stands and casts gets caught; a mage who moves, casts and
blinks doesn't.

## Enemies

Every enemy fights with *moves*. A move has a **wind-up** (the telegraph: a pose, a sound, and for
area attacks a mark on the ground that fills as it comes), an **active** moment when the shape is checked
against everyone in it, and a **recovery** when the enemy is open. During the wind-up the enemy tracks
its target, then locks its aim for the last part, which is what makes dodging work. Moves have ranges
they're used at, cooldowns and weights, so each creature picks what fits the moment.

Shapes: **arc** (a swing in front), **lunge** (a leap forward that hits the first thing in its path),
**charge** (a long straight run), **ring** (everything around it), **cone**, **projectile** (straight or
lobbed, dodgeable), **ground** (a circle placed under the target that erupts after a delay).

Between moves, enemies keep their preferred distance: brawlers close in, skirmishers circle, casters and
archers back away. A pack spreads around you instead of queueing in front.

Enemies hit hard: a same-level creature's hit takes about a fifth of your health, so what you avoid is
what keeps you alive. Each one is a small puzzle with a way in, built from a few tricks:

- **An uneven wind-up** (`var`): some hold a swing a little longer or shorter each time. Watch the
  release, not a rhythm.
- **Guard breakers** (`guardBreak`): a kick or a shield bash knocks your raised shield aside. Roll it, or
  parry it (the red mark over its head says a shield won't do).
- **Missing has a price** (`missRecover`): a lunge or charge that finds no one leaves it open for longer.
- **Enrage** (`enrage`): badly hurt, some fight faster and harder. Finish them, or get out.
- **Fleeing** (`flee`): nearly beaten, some run for a few seconds. Chase, or let them go.
- **Counters** (`counter`): a shield-bearer answers a hit on its shield at once.
- **Leading shots** (`lead`): archers aim where you're going. Walking sideways isn't enough; roll.
- **Pins** (`root`): a pounce that lands holds you for a moment, for the bite that follows.
- **Flanks** (`when`): some answer you standing behind them.

| Creature | Level | Role | Moves | How to beat it |
| --- | --- | --- | --- | --- |
| Greymane Wolf | 1-2 | skirmisher | quick, uneven **bite**; **lunge** from 4-8 m after a crouch | wait for the crouch, roll the lunge: it lands open |
| Old Greymane | 2-3 | pack leader | as the wolf, plus a **howl** that hurries nearby wolves; enrages when hurt | kill it first |
| Greymane Alpha (event) | 3 | boss | **pounce** into a two-bite combo; **calls the pack** at half health; enrages | parry the bites, roll the pounce |
| Thicket Boar | 2-4 | charger | **tusk swipe**; **charge** after pawing the ground; enrages | roll the charge: it skids past, open (into a tree: dazed) |
| Sunmeadow Tusker | 3-5 | charger | **tusk swipe**; **charges, wheels round and charges again** | survive the first, punish the second |
| Redmask Thug | 3-5 | brute | **jab**; **club slam** held for an uneven moment; **kicks** a raised shield aside | parry the jab, roll the slam; don't just turtle |
| Redmask Cutpurse | 4-6 | duelist | **stab** into a poisoned stab; **knives** thrown where you're going; flees when nearly beaten | close in; roll the knives; finish it before it runs |
| Thornwick Scavenger | 4-6 | brute | wide **staff sweep**; **lobbed rock** that splashes | back off the sweep; sidestep the rocks |
| Shorecrawler | 4-6 | tank | **claw pinch** combo; **shell bash**; a shell in front; a **tail sweep** at anyone behind | heavy blows crack the shell; hit its back, then roll out |
| Undercroft Rat | 3-4 | swarm | erratic **nip** | wide swings |
| Hollow Rat | 3-5 | swarm | festering **bite**; **bile spit** | don't let them surround you |
| Rustclaw Digger | 6-8 | brawler | **pick combo**; a **blasting charge** with a long fuse; flees when nearly beaten | parry the first swing; get out of the circle |
| Rustclaw Geomancer | 6-8 | caster | **cinder bolt**; **earth spikes** where you stood; **stone shove** up close | keep moving; close in, it backs away |
| Rustclaw Scout | 6-8 | archer | **arrows** that lead you; a three-arrow **volley**; a knife up close | roll, don't stroll; corner it |
| Pinewatch Stalker | 5-7 | ambusher | **pounce** that pins you, then **mauls**; bite | roll the pounce, then it's open |
| Barrow Prowler | 7-9 | hunter | **double bite** that bleeds; **pounce**; enrages | parry the first bite |
| Redmask Enforcer | 7-9 | knight | **shield** up between swings; **ripostes** a blocked hit; **shield bash** breaks your guard; **mace slam** | heavy blows break the shield; roll the bash; punish the slam |
| Barrow Risen | 7-8 | soldier | **overhead** held for an uneven moment; **two-cut combo**; some get back up once | watch the overhead's fall, not a count |
| Redmask Firebrand (event) | 5 | leader | **torch swing**; **fire burst** around itself; **firebomb** | get out of the ring, then punish |
| Fennic the Quick (rare) | 6 | rogue | **dash strike**; **flurry**; flees when nearly beaten | roll the dash: it's open after |
| Foreman Grizzik (boss) | 8 | boss | **pick sweep** combo; **ground slam** ring; **charge**; calls diggers at half health; enrages | roll out of the slam, kill the diggers first |
| Vex the Redmask (boss) | 9 | boss | four-cut **flurry** (the last cut is slow: parry it); **fan of knives**; **smoke bomb**, then a **backstab** | parry the last cut; turn when the smoke goes up |
| The Barrow King (event boss) | 10 | boss | **cleave** combo; **grave slam** ring; **grave grasp** circles under everyone; raises risen; enrages | keep moving, punish the slam |

## Simulated players

Bots fight by the same rules as you: they aim, they're hit by the same shapes, and they dodge, block and
parry with a skill level of their own (a reaction time, and odds of reading each telegraph). The
balance tests use the same brains with skill dialled from "button masher" to "expert", for both
classes against every creature at its level, and look at three numbers: how long the fight takes, how
much damage is taken, and how often the player dies. Targets: an average player beats a single enemy of
their own level losing a quarter to a half of their health; an expert loses little; a masher can win
against one but dies to a pack.
