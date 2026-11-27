// Static game data: classes, abilities, items, mobs, NPCs, quests, spawns.

export const MAX_LEVEL = 10;

// ---------- the world's extent ----------
/**
 * The vale is a 1400 x 900 yard rectangle (about three minutes' run east to west). Ashford and the
 * starter lands are in the east; the Greyspine ridge runs down the middle, crossed at one pass; the
 * capital and the harder lands are in the west.
 */
export const WORLD = { x0: -1100, x1: 300, z0: -560, z1: 340 };
/**
 * Where each area sits. Content inside an area is written in the area's original coordinates and
 * placed with zp(area, x, z), so moving an area is a one-line change.
 */
export const ZONES = {
  ashford: [0, 0], greywood: [0, 0], farms: [0, 0], lake: [0, 0], bandits: [-40, -185], quarry: [-920, 350], hideout: [-820, 50],
};
/** The wilds and other places with their own lie of the land (world coordinates). */
export const WILDS = {
  // the east
  sunmeadow: [145, 195], fenwick: [-210, 180], thornwick: [40, -235],
  // the Greyspine ridge and its pass
  ridgeX: [-470], pass: [-475, -40],
  // the west
  pinewatch: [-700, 85], watchtower: [-708, 38], ironreach: [-625, 215], downs: [-965, -20], stones: [-980, -38],
};
export const zp = (zone, x, z) => [x + ZONES[zone][0], z + ZONES[zone][1]];

// ---------- Valcrest, the capital (north of Ashford) ----------
export const CITY = { x: -790, z: -300, r: 195, name: 'Valcrest' }; // r: the walls' bounding radius (the walls themselves are in cityplan.js)
/** city-local (east, south) offsets -> world [x, z] */
export const cp = (x, z) => [CITY.x + x, CITY.z + z];
/**
 * The city's districts. Each landmark's surroundings are written in the coordinates of the old,
 * compact city (OLD) and moved as a block to the district's place in the big city (DISTRICTS) by
 * cd(district, x, z).
 */
const OLD = { plaza: [0, 0], cathedral: [42, 0], spire: [-40, 0], keep: [0, -42], tavern: [22, 26], yard: [-18, 24], avenue: [0, 35], gate: [0, 52], undercroft: [-26, -28], garden: [26, -26] };
export const DISTRICTS = { plaza: [20, 0], cathedral: [-20, -110], spire: [150, -20], keep: [45, -150], tavern: [-60, 95], yard: [90, 130], avenue: [60, 40], gate: [0, 180], undercroft: [150, 90], garden: [95, -150] };
/** The city's quarters, for the map. */
export const CITY_AREAS = [
  { name: 'Crownhill', pos: [45, -105] }, { name: 'Market Terrace', pos: [75, 10] }, { name: 'Lowtown', pos: [30, 125] },
  { name: 'Harbourside', pos: [-100, 85] }, { name: 'Old Quarter', pos: [135, 55] }, { name: 'Wharf Row', pos: [-85, -62] },
];
export const cd = (d, x, z) => cp(DISTRICTS[d][0] + x - OLD[d][0], DISTRICTS[d][1] + z - OLD[d][1]);
export const cdl = (d, x, z) => [DISTRICTS[d][0] + x - OLD[d][0], DISTRICTS[d][1] + z - OLD[d][1]]; // city-local
// Valcrest's walls, water, terraces and streets are generated in cityplan.js.
/** Notable places: used by guards for directions, the city tour quest, and the map. */
export const LANDMARKS = {
  plaza: { name: 'Crown Plaza', desc: 'the fountain square on the market terrace', pos: cd('plaza', 0, 0), r: 24 },
  harbor: { name: 'Westmere Harbour', desc: 'the harbour in the west, where the ships come in from the sea', pos: cp(-78, -35.5), r: 14 },
  cathedral: { name: 'Cathedral of the Dawn', desc: 'the great cathedral up on Crownhill', pos: cd('cathedral', 26, 0), r: 10 },
  spire: { name: 'Spire of Stars', desc: 'the mage tower in the eastern district', pos: cd('spire', -30, 0), r: 10 },
  keep: { name: 'Regent\'s Keep', desc: 'the keep atop the northern hill', pos: cd('keep', 0, -27), r: 10 },
  tavern: { name: 'The Copper Kettle', desc: 'the tavern down by the harbour, southwest of the plaza', pos: cd('tavern', 12, 24), r: 9 },
  yard: { name: 'Training Yard', desc: 'the barracks yard in the southeast', pos: cd('yard', -17, 24), r: 10 },
  undercroft: { name: 'The Undercroft', desc: 'the sunken cellars of the Old Quarter, in the east', pos: cd('undercroft', -26, -28), r: 10 },
  park: { name: 'Queen\'s Garden', desc: 'the gardens up on Crownhill, in the northeast', pos: cd('garden', 26, -26), r: 12 },
  gate: { name: 'South Gate', desc: 'the main gate, where the road to Ashford begins', pos: cd('gate', 0, 52), r: 10 },
};
// XP needed to go from level i to i+1 (index = current level)
export const XP_TABLE = [0, 250, 550, 900, 1300, 1750, 2250, 2800, 3400, 4000, 0];

export const CLASSES = {
  warrior: {
    name: 'Warrior', resource: 'stamina', color: '#c79c6e',
    desc: 'Sword and shield, in the thick of it. Chain slashes, block and parry with your shield, and roll out of what you can\'t block. Stamina pays for everything, so pick your moments.',
    base: { str: 22, sta: 22, int: 6 }, per: { str: 2.5, sta: 2.3, int: 0.3 },
    // the skill bar (1-6); the light attack, heavy attack, block and roll are always yours
    abilities: ['charge', 'battle_shout', 'rend', 'second_wind', 'thunder_clap', 'execute'],
    start: { weapon: 'worn_sword', chest: 'recruit_tunic', legs: 'recruit_pants' },
    model: { skin: 0xe0b08a, shirt: 0x7a8c99, pants: 0x4b4033, hair: 0x5a3a1e, weapon: 'sword' },
  },
  mage: {
    name: 'Mage', resource: 'mana', color: '#69ccf0',
    desc: 'Fire and frost from a distance. Aim your firebolts (hold to charge a fireball), pierce lines of enemies with frost, and blink out of trouble. Fragile up close: keep moving.',
    base: { str: 10, sta: 15, int: 24 }, per: { str: 0.5, sta: 1.6, int: 2.6 },
    abilities: ['arcane_ward', 'flame_burst', 'mana_surge', 'frost_nova', 'pyroblast'],
    start: { weapon: 'worn_staff', chest: 'apprentice_robe', legs: 'apprentice_pants' },
    model: { skin: 0xf0c8a0, shirt: 0x4a3f8a, pants: 0x3a326e, hair: 0xd8c89a, weapon: 'staff' },
  },
};

// Ability definitions: the skill bar (sim/combat.js SKILLS does them) and the always-on attacks, for tooltips.
// cost: stamina (warrior) or mana (mage). Aimed with the crosshair.
export const ABILITIES = {
  // ---- Warrior ----
  strike: { name: 'Sword Combo', icon: 'slash', color: '#a33', level: 1, cost: 12, cd: 0, cast: 0, attack: true,
    desc: () => 'Left click: slash, back-slash and thrust. Hits everything in front of you; the thrust hits hardest.' },
  heavy: { name: 'Overhead Chop', icon: 'axe', color: '#844', level: 1, cost: 26, cd: 0, cast: 0, attack: true,
    desc: () => 'Middle click or F: a slow, crushing chop. Staggers, knocks back, and breaks shields and shells.' },
  charge: { name: 'Charge', icon: 'arrow', color: '#a63', level: 2, cost: 20, cd: 12, cast: 0,
    desc: () => 'Dash where you aim. The first enemy you hit is staggered.' },
  battle_shout: { name: 'Battle Shout', icon: 'horn', color: '#c83', level: 3, cost: 10, cd: 30, cast: 0, selfCast: true,
    desc: l => `Attack power +${20 + l * 4} and stamina comes back 50% faster for 2 min.` },
  rend: { name: 'Rend', icon: 'blood', color: '#811', level: 4, cost: 18, cd: 6, cast: 0,
    desc: l => `A wide slash all around in front of you. Everything it cuts bleeds for ${30 + l * 6} over 12 sec.` },
  second_wind: { name: 'Second Wind', icon: 'heart', color: '#3a3', level: 5, cost: 0, cd: 60, cast: 0, selfCast: true,
    desc: () => 'Regain 35% of your maximum health over 6 sec.' },
  thunder_clap: { name: 'Thunder Clap', icon: 'bolt', color: '#668', level: 6, cost: 25, cd: 14, cast: 0, radius: 6.5,
    desc: l => `Slam the ground: ${14 + l * 3} damage to everything around you, a heavy stagger, and they're slowed for 8 sec.` },
  execute: { name: 'Execute', icon: 'skull', color: '#622', level: 8, cost: 30, cd: 8, cast: 0,
    desc: () => 'A lunging thrust. Four times the damage against a staggered enemy or one below 25% health.' },

  // ---- Mage ----
  firebolt: { name: 'Firebolt', icon: 'flame', color: '#d52', level: 1, cost: 'fb', cd: 0, cast: 0, school: 'fire', attack: true,
    desc: () => 'Left click: a bolt of fire where you aim. Hold to charge it into a Fireball (more damage, a wider blast).' },
  frost_shard: { name: 'Frost Shard', icon: 'snow', color: '#38c', level: 1, cost: 'fs', cd: 1, cast: 0, school: 'frost', attack: true,
    desc: () => 'Middle click or F: a fast shard that pierces every enemy in a line and slows them.' },
  arcane_ward: { name: 'Arcane Ward', icon: 'shield', color: '#a5d', level: 3, cost: 40, cd: 30, cast: 0, selfCast: true,
    desc: l => `A ward that absorbs ${30 + l * 12} damage. Lasts 30 sec.` },
  flame_burst: { name: 'Flame Burst', icon: 'burst', color: '#e72', level: 4, cost: 35, cd: 8, cast: 0, school: 'fire',
    desc: l => `A cone of fire in front of you: ${16 + l * 5} Fire damage to everything in it.` },
  mana_surge: { name: 'Mana Surge', icon: 'sparkle', color: '#36d', level: 5, cost: 0, cd: 90, cast: 0, selfCast: true,
    desc: () => 'Restores 45% of your maximum mana over 6 sec.' },
  frost_nova: { name: 'Frost Nova', icon: 'nova', color: '#7cf', level: 6, cost: 45, radius: 8, cd: 20, cast: 0, school: 'frost',
    desc: l => `Freezes everything near you in place for 6 sec and deals ${10 + l * 2} Frost damage.` },
  pyroblast: { name: 'Pyroblast', icon: 'meteor', color: '#f40', level: 8, cost: 90, cd: 10, cast: 0, school: 'fire',
    desc: l => `Mark a spot with the crosshair: a meteor falls there a moment later for ${60 + l * 12} Fire damage, and burns.` },
};

// Item qualities
export const QUALITY = { junk: '#9d9d9d', common: '#ffffff', uncommon: '#1eff00', rare: '#0070dd', quest: '#ffd100' };

export const SLOTS = ['head', 'chest', 'hands', 'legs', 'feet', 'weapon'];
export const SLOT_NAMES = { head: 'Head', chest: 'Chest', hands: 'Hands', legs: 'Legs', feet: 'Feet', weapon: 'Weapon' };

export const ITEMS = {
  // junk
  wolf_fang: { name: 'Chipped Fang', q: 'junk', sell: 8, stack: 20, icon: 'fang:#e8e0c8' },
  boar_tusk: { name: 'Cracked Tusk', q: 'junk', sell: 12, stack: 20, icon: 'bone:#e8dcc0' },
  torn_cloth: { name: 'Torn Red Cloth', q: 'junk', sell: 14, stack: 20, icon: 'cloth:#a22' },
  crab_shell: { name: 'Brittle Shell', q: 'junk', sell: 18, stack: 20, icon: 'shell:#4a9a9a' },
  rusty_gear: { name: 'Rusty Cog', q: 'junk', sell: 26, stack: 20, icon: 'gear:#a0603a' },
  dull_coin: { name: 'Bent Copper Ring', q: 'junk', sell: 35, stack: 20, icon: 'ring:#b87333' },

  // quest items
  wolf_pelt: { name: 'Greymane Pelt', q: 'quest', stack: 20, icon: 'pelt:#8a8a90', questItem: true },
  grain_sack: { name: 'Sack of Grain', q: 'quest', stack: 20, icon: 'sack:#c8b080', questItem: true },
  lake_pearl: { name: 'Lake Pearl', q: 'quest', stack: 20, icon: 'pearl:#eef', questItem: true },
  lost_pick: { name: "Dunstan's Pick", q: 'quest', stack: 20, icon: 'pick:#999', questItem: true },
  sealed_letter: { name: 'Sealed Letter', q: 'quest', stack: 1, icon: 'letter:#e8dcb0', questItem: true },

  // consumables
  bread: { name: 'Loaf of Rye Bread', q: 'common', stack: 20, icon: 'bread:#c8913a', buy: 25, sell: 6, use: { food: 150, dur: 18 }, desc: 'Restores 150 health over 18 sec. Must remain seated while eating.' },
  roast: { name: 'Honey-Glazed Roast', q: 'common', stack: 20, icon: 'meat:#a0522d', buy: 90, sell: 22, use: { food: 380, dur: 18 }, minLevel: 5, desc: 'Restores 380 health over 18 sec. Must remain seated while eating.' },
  water: { name: 'Spring Water', q: 'common', stack: 20, icon: 'drop:#4aa8ff', buy: 25, sell: 6, use: { drink: 180, dur: 18 }, desc: 'Restores 180 mana over 18 sec. Must remain seated while drinking.' },
  cider: { name: 'Sweet Meadow Cider', q: 'common', stack: 20, icon: 'flask:#e0b040', buy: 90, sell: 22, use: { drink: 420, dur: 18 }, minLevel: 5, desc: 'Restores 420 mana over 18 sec. Must remain seated while drinking.' },
  potion: { name: 'Minor Healing Draught', q: 'common', stack: 10, icon: 'flask:#e03030', buy: 120, sell: 30, use: { heal: 120, potion: true }, desc: 'Instantly restores 120 health. (1 min cooldown)' },

  // starting gear
  worn_sword: { name: 'Worn Shortsword', q: 'common', slot: 'weapon', cls: 'warrior', wpn: [4, 8, 2.5], sell: 5, icon: 'sword:#aab' },
  recruit_tunic: { name: "Recruit's Tunic", q: 'common', slot: 'chest', armor: 14, stats: { sta: 1 }, sell: 4, icon: 'chest:#7a8c99' },
  recruit_pants: { name: "Recruit's Trousers", q: 'common', slot: 'legs', armor: 10, sell: 4, icon: 'pants:#6b5a43' },
  worn_staff: { name: 'Worn Walking Staff', q: 'common', slot: 'weapon', cls: 'mage', wpn: [3, 6, 2.9], stats: { int: 1 }, sell: 5, icon: 'staff:#7ab' },
  apprentice_robe: { name: "Apprentice's Robe", q: 'common', slot: 'chest', cls: 'mage', armor: 5, stats: { int: 2 }, sell: 4, icon: 'robe:#4a3f8a' },
  apprentice_pants: { name: "Apprentice's Leggings", q: 'common', slot: 'legs', armor: 4, stats: { int: 1 }, sell: 4, icon: 'pants:#3a326e' },

  // vendor gear
  iron_sword: { name: 'Militia Longsword', q: 'common', slot: 'weapon', cls: 'warrior', wpn: [8, 14, 2.6], buy: 450, sell: 90, icon: 'sword:#cdd' },
  oak_staff: { name: 'Polished Oak Staff', q: 'common', slot: 'weapon', cls: 'mage', wpn: [6, 11, 3.0], stats: { int: 3 }, buy: 450, sell: 90, icon: 'staff:#9cf' },
  padded_cap: { name: 'Padded Cap', q: 'common', slot: 'head', armor: 12, stats: { sta: 1 }, buy: 300, sell: 60, icon: 'hat:#8a7a5a' },
  leather_boots: { name: 'Plain Leather Boots', q: 'common', slot: 'feet', armor: 10, buy: 220, sell: 45, icon: 'boots:#7a5a3a' },

  // quest rewards
  tanner_gauntlets: { name: "Tanner's Gauntlets", q: 'uncommon', slot: 'hands', cls: 'warrior', armor: 20, stats: { str: 2, sta: 1 }, sell: 70, icon: 'gloves:#8a7a6a' },
  tanner_gloves: { name: 'Soft Hide Gloves', q: 'uncommon', slot: 'hands', cls: 'mage', armor: 7, stats: { int: 3 }, sell: 70, icon: 'gloves:#a08060' },
  farmhand_boots: { name: 'Sturdy Farmhand Boots', q: 'uncommon', slot: 'feet', cls: 'warrior', armor: 26, stats: { sta: 3 }, sell: 90, icon: 'boots:#6a4a2a' },
  soft_slippers: { name: 'Woolen Slippers', q: 'uncommon', slot: 'feet', cls: 'mage', armor: 8, stats: { int: 2, sta: 2 }, sell: 90, icon: 'boots:#8a7aa0' },
  ringmail_vest: { name: 'Ashford Ringmail', q: 'uncommon', slot: 'chest', cls: 'warrior', armor: 55, stats: { str: 3, sta: 4 }, sell: 140, icon: 'chest:#9aa0a8' },
  ashford_robe: { name: 'Robe of the Ashford Scribe', q: 'uncommon', slot: 'chest', cls: 'mage', armor: 16, stats: { int: 5, sta: 2 }, sell: 140, icon: 'robe:#2a5a8a' },
  tidewalker_legs: { name: 'Tidewalker Leggings', q: 'uncommon', slot: 'legs', cls: 'warrior', armor: 44, stats: { str: 3, sta: 3 }, sell: 160, icon: 'pants:#4a6a7a' },
  pearlweave_legs: { name: 'Pearlweave Trousers', q: 'uncommon', slot: 'legs', cls: 'mage', armor: 13, stats: { int: 5, sta: 2 }, sell: 160, icon: 'pants:#8aaac0' },
  miners_helm: { name: "Foreman's Hardhat", q: 'uncommon', slot: 'head', cls: 'warrior', armor: 38, stats: { str: 2, sta: 5 }, sell: 190, icon: 'helm:#d4a017' },
  lantern_hood: { name: 'Lanternlight Hood', q: 'uncommon', slot: 'head', cls: 'mage', armor: 12, stats: { int: 6, sta: 2 }, sell: 190, icon: 'hood:#6a3a8a' },
  grizzik_cleaver: { name: "Grizzik's Rusted Cleaver", q: 'rare', slot: 'weapon', cls: 'warrior', wpn: [17, 28, 2.9], stats: { str: 5, sta: 3 }, sell: 420, icon: 'axe:#bbb' },
  ember_rod: { name: 'Quarry-Fire Rod', q: 'rare', slot: 'weapon', cls: 'mage', wpn: [9, 16, 3.0], stats: { int: 8, sta: 3 }, sell: 420, icon: 'staff:#f73' },
  vanguard_plate: { name: 'Breastplate of the Vale Guard', q: 'rare', slot: 'chest', cls: 'warrior', armor: 95, stats: { str: 6, sta: 7 }, sell: 600, icon: 'chest:#c0c8d8' },
  ember_robe: { name: 'Robe of Smoldering Embers', q: 'rare', slot: 'chest', cls: 'mage', armor: 26, stats: { int: 9, sta: 5 }, sell: 600, icon: 'robe:#b0301a' },

  // world drops (uncommon)
  brigand_hood: { name: 'Brigand Hood', q: 'uncommon', slot: 'head', armor: 22, stats: { str: 2, sta: 2 }, sell: 110, icon: 'hood:#8a1a1a' },
  meadow_sandals: { name: 'Meadow Sandals', q: 'uncommon', slot: 'feet', armor: 8, stats: { int: 3, sta: 1 }, sell: 95, icon: 'boots:#9a8a50' },
  gnarled_staff: { name: 'Gnarled Greywood Staff', q: 'uncommon', slot: 'weapon', cls: 'mage', wpn: [8, 14, 3.0], stats: { int: 5, sta: 1 }, sell: 210, icon: 'staff:#8f8' },
  militia_axe: { name: 'Notched Militia Axe', q: 'uncommon', slot: 'weapon', cls: 'warrior', wpn: [11, 19, 2.7], stats: { str: 3, sta: 2 }, sell: 210, icon: 'axe:#aaa' },
  wolfhide_grips: { name: 'Wolfhide Grips', q: 'uncommon', slot: 'hands', armor: 14, stats: { str: 2, sta: 2 }, sell: 85, icon: 'gloves:#777' },
  scholar_gloves: { name: "Scholar's Gloves", q: 'uncommon', slot: 'hands', armor: 6, stats: { int: 3, sta: 1 }, sell: 85, icon: 'gloves:#5a5aa0' },
  patchwork_legs: { name: 'Patchwork Leggings', q: 'uncommon', slot: 'legs', armor: 18, stats: { sta: 3, int: 2 }, sell: 120, icon: 'pants:#7a6a4a' },
  reinforced_vest: { name: 'Reinforced Leather Vest', q: 'uncommon', slot: 'chest', armor: 40, stats: { str: 2, sta: 3 }, sell: 150, icon: 'chest:#7a5a3a' },
  // boss drops
  vex_blade: { name: "Vex's Whispering Blade", q: 'rare', slot: 'weapon', cls: 'warrior', wpn: [20, 32, 2.8], stats: { str: 6, sta: 4 }, sell: 700, icon: 'dagger:#d33' },
  vex_wand: { name: 'Scepter of the Redmask', q: 'rare', slot: 'weapon', cls: 'mage', wpn: [11, 19, 2.8], stats: { int: 10, sta: 4 }, sell: 700, icon: 'staff:#e33' },
  grizzik_goggles: { name: 'Soot-Stained Goggles', q: 'rare', slot: 'head', armor: 24, stats: { sta: 5, int: 4, str: 3 }, sell: 400, icon: 'goggles:#b8860b' },
  // ---- Valcrest ----
  silver_reliquary: { name: 'Silver Reliquary', q: 'quest', stack: 1, icon: 'relic:#d8dce8', questItem: true },
  ember_shard: { name: 'Ember Shard', q: 'quest', stack: 20, icon: 'gem:#ff7a2a', questItem: true },
  whiskers: { name: 'Whiskers', q: 'quest', stack: 1, icon: 'cat:#c8925a', questItem: true },
  steel_broadsword: { name: 'Valcrest Steel Broadsword', q: 'common', slot: 'weapon', cls: 'warrior', wpn: [12, 20, 2.7], minLevel: 5, buy: 1400, sell: 280, icon: 'sword:#e0e8f0' },
  runed_staff: { name: 'Runed Apprentice Staff', q: 'common', slot: 'weapon', cls: 'mage', wpn: [8, 14, 3.0], stats: { int: 4 }, minLevel: 5, buy: 1400, sell: 280, icon: 'staff:#c9f' },
  mail_leggings: { name: 'City Guard Legplates', q: 'common', slot: 'legs', cls: 'warrior', armor: 40, stats: { sta: 2 }, minLevel: 5, buy: 1100, sell: 220, icon: 'pants:#8a96a8' },
  silk_trousers: { name: 'Embroidered Silk Trousers', q: 'common', slot: 'legs', cls: 'mage', armor: 10, stats: { int: 3, sta: 2 }, minLevel: 5, buy: 1100, sell: 220, icon: 'pants:#5a3a8a' },
  greater_potion: { name: 'Healing Draught', q: 'common', stack: 10, icon: 'flask:#ff4a6a', buy: 400, sell: 80, minLevel: 6, use: { heal: 320, potion: true }, desc: 'Instantly restores 320 health. (1 min cooldown)' },
  honey_cake: { name: 'Valcrest Honey Cake', q: 'common', stack: 20, icon: 'bread:#e8b048', buy: 180, sell: 40, minLevel: 6, use: { food: 600, dur: 18 }, desc: 'Restores 600 health over 18 sec. Must remain seated while eating.' },
  // ---- the shops of Valcrest ----
  red_apple: { name: 'Crisp Red Apple', q: 'common', stack: 20, icon: 'pearl:#d03a2a', buy: 8, sell: 2, use: { food: 70, dur: 12 }, desc: 'Restores 70 health over 12 sec. Must remain seated while eating.' },
  valley_cheese: { name: 'Wedge of Valley Cheese', q: 'common', stack: 20, icon: 'bread:#e8c860', buy: 45, sell: 10, use: { food: 240, dur: 18 }, desc: 'Restores 240 health over 18 sec. Must remain seated while eating.' },
  smoked_herring: { name: 'Smoked Herring', q: 'common', stack: 20, icon: 'meat:#b08850', buy: 50, sell: 12, use: { food: 280, dur: 18 }, desc: 'Restores 280 health over 18 sec. Must remain seated while eating.' },
  harbour_pie: { name: 'Harbour Meat Pie', q: 'common', stack: 20, icon: 'bread:#a8622a', buy: 120, sell: 28, minLevel: 5, use: { food: 450, dur: 18 }, desc: 'Restores 450 health over 18 sec. Must remain seated while eating.' },
  chamomile_tea: { name: 'Chamomile Tea', q: 'common', stack: 20, icon: 'drop:#d8c060', buy: 50, sell: 12, use: { drink: 300, dur: 18 }, desc: 'Restores 300 mana over 18 sec. Must remain seated while drinking.' },
  mulled_wine: { name: 'Mulled Wine', q: 'common', stack: 20, icon: 'flask:#8a1a3a', buy: 170, sell: 40, minLevel: 6, use: { drink: 600, dur: 18 }, desc: 'Restores 600 mana over 18 sec. Must remain seated while drinking.' },
  travel_boots: { name: "Wayfarer's Boots", q: 'common', slot: 'feet', armor: 15, stats: { sta: 1 }, minLevel: 3, buy: 380, sell: 75, icon: 'boots:#6a5038' },
  leather_gloves: { name: 'Stitched Leather Gloves', q: 'common', slot: 'hands', armor: 12, stats: { str: 1 }, minLevel: 2, buy: 260, sell: 52, icon: 'gloves:#8a6a42' },
  linen_gloves: { name: 'Linen Gloves', q: 'common', slot: 'hands', armor: 5, stats: { int: 1 }, minLevel: 2, buy: 260, sell: 52, icon: 'gloves:#d8ccb0' },
  felt_hat: { name: "Scholar's Felt Hat", q: 'common', slot: 'head', armor: 7, stats: { int: 2 }, minLevel: 4, buy: 520, sell: 104, icon: 'hat:#4a3a6a' },
  drill_sword: { name: "Sergeant's Drill Sword", q: 'uncommon', slot: 'weapon', cls: 'warrior', wpn: [8, 14, 2.5], stats: { str: 2, sta: 1 }, sell: 120, icon: 'sword:#b8c4d0' },
  drill_staff: { name: 'Quarterstaff of Discipline', q: 'uncommon', slot: 'weapon', cls: 'mage', wpn: [6, 11, 3.0], stats: { int: 4, sta: 1 }, sell: 120, icon: 'staff:#d8c070' },
  faithful_gauntlets: { name: 'Gauntlets of the Faithful', q: 'uncommon', slot: 'hands', cls: 'warrior', armor: 26, stats: { str: 2, sta: 3 }, sell: 150, icon: 'gloves:#d8d0b0' },
  faithful_wraps: { name: 'Handwraps of the Faithful', q: 'uncommon', slot: 'hands', cls: 'mage', armor: 9, stats: { int: 4, sta: 2 }, sell: 150, icon: 'gloves:#f0e8d0' },
  dawnguard_helm: { name: 'Dawnguard Helm', q: 'rare', slot: 'head', cls: 'warrior', armor: 48, stats: { str: 4, sta: 6 }, sell: 380, icon: 'helm:#f0d890' },
  dawn_cowl: { name: 'Cowl of the Rising Dawn', q: 'rare', slot: 'head', cls: 'mage', armor: 16, stats: { int: 7, sta: 4 }, sell: 380, icon: 'hood:#f0d890' },
  emberforged_boots: { name: 'Emberforged Sabatons', q: 'uncommon', slot: 'feet', cls: 'warrior', armor: 34, stats: { str: 3, sta: 3 }, sell: 210, icon: 'boots:#a0583a' },
  starweave_slippers: { name: 'Starweave Slippers', q: 'uncommon', slot: 'feet', cls: 'mage', armor: 11, stats: { int: 5, sta: 2 }, sell: 210, icon: 'boots:#5a6ad8' },
  watch_blade: { name: 'Blade of the City Watch', q: 'rare', slot: 'weapon', cls: 'warrior', wpn: [15, 25, 2.6], stats: { str: 4, sta: 3 }, sell: 520, icon: 'sword:#9ab8ff' },
  spire_staff: { name: 'Staff of the Starry Spire', q: 'rare', slot: 'weapon', cls: 'mage', wpn: [9, 16, 3.0], stats: { int: 7, sta: 3 }, sell: 520, icon: 'staff:#9ab8ff' },
  // ---- professions: gathered materials ----
  meadowsweet: { name: 'Meadowsweet', q: 'common', stack: 20, sell: 8, icon: 'herb:#f0e8a0', trade: true },
  bramblethorn: { name: 'Bramblethorn', q: 'common', stack: 20, sell: 12, icon: 'herb:#b04a6a', trade: true },
  mirror_lily: { name: 'Mirror Lily', q: 'common', stack: 20, sell: 18, icon: 'herb:#9ad8ff', trade: true },
  duskcap: { name: 'Duskcap', q: 'common', stack: 20, sell: 22, icon: 'mushroom:#7a5ab0', trade: true },
  emberroot: { name: 'Emberroot', q: 'common', stack: 20, sell: 30, icon: 'herb:#ff7a2a', trade: true },
  copper_ore: { name: 'Copper Ore', q: 'common', stack: 20, sell: 10, icon: 'ore:#d07a3a', trade: true },
  tin_ore: { name: 'Tin Ore', q: 'common', stack: 20, sell: 16, icon: 'ore:#c8ccd4', trade: true },
  iron_ore: { name: 'Iron Ore', q: 'common', stack: 20, sell: 26, icon: 'ore:#8a6a5a', trade: true },
  rough_stone: { name: 'Rough Stone', q: 'common', stack: 20, sell: 3, icon: 'ore:#9a968a', trade: true },
  linen_scrap: { name: 'Linen Scrap', q: 'common', stack: 20, sell: 6, icon: 'cloth:#e8dcc0', trade: true },
  // ---- professions: refined materials & supplies ----
  copper_bar: { name: 'Copper Bar', q: 'common', stack: 20, sell: 20, icon: 'ingot:#d07a3a', trade: true },
  bronze_bar: { name: 'Bronze Bar', q: 'common', stack: 20, sell: 40, icon: 'ingot:#c8a050', trade: true },
  iron_bar: { name: 'Iron Bar', q: 'common', stack: 20, sell: 60, icon: 'ingot:#9aa0a8', trade: true },
  linen_bolt: { name: 'Bolt of Linen', q: 'common', stack: 20, sell: 16, icon: 'bolt_cloth:#e8dcc0', trade: true },
  empty_vial: { name: 'Empty Vial', q: 'common', stack: 20, buy: 10, sell: 2, icon: 'flask:#cde', trade: true },
  coarse_thread: { name: 'Coarse Thread', q: 'common', stack: 20, buy: 20, sell: 5, icon: 'spool:#d8c8a0', trade: true },
  mining_pick: { name: 'Mining Pick', q: 'common', stack: 1, buy: 120, sell: 25, icon: 'pick:#999', desc: 'Lets you mine ore veins (keep it in your bags).' },
  // ---- alchemy products ----
  elixir_str: { name: 'Elixir of Ox Strength', q: 'common', stack: 10, sell: 40, icon: 'flask:#e05a2a', use: { elixir: { str: 8 }, dur: 1800 }, desc: 'Increases Strength by 8 for 30 min.' },
  elixir_int: { name: 'Elixir of Clear Thought', q: 'common', stack: 10, sell: 40, icon: 'flask:#5a8aff', use: { elixir: { int: 8 }, dur: 1800 }, desc: 'Increases Intellect by 8 for 30 min.' },
  elixir_sta: { name: 'Elixir of Fortitude', q: 'uncommon', stack: 10, sell: 70, minLevel: 6, icon: 'flask:#d8b44a', use: { elixir: { sta: 12 }, dur: 1800 }, desc: 'Increases Stamina by 12 for 30 min.' },
  mana_draught: { name: 'Mana Draught', q: 'common', stack: 10, sell: 45, minLevel: 4, icon: 'flask:#3a7aff', use: { mana: 260, potion: true }, desc: 'Instantly restores 260 mana. (1 min cooldown, shared with healing draughts)' },
  // ---- blacksmithing products ----
  copper_gauntlets: { name: 'Hammered Copper Gauntlets', q: 'common', slot: 'hands', cls: 'warrior', armor: 18, stats: { str: 1, sta: 1 }, minLevel: 3, sell: 60, icon: 'gloves:#d07a3a' },
  copper_blade: { name: 'Copper Shortblade', q: 'common', slot: 'weapon', cls: 'warrior', wpn: [7, 12, 2.5], stats: { str: 1 }, minLevel: 3, sell: 80, icon: 'sword:#e0904a' },
  bronze_helm: { name: 'Bronze Barbute', q: 'uncommon', slot: 'head', cls: 'warrior', armor: 34, stats: { str: 2, sta: 3 }, minLevel: 5, sell: 150, icon: 'helm:#c8a050' },
  bronze_staff: { name: 'Bronze-Shod Staff', q: 'uncommon', slot: 'weapon', cls: 'mage', wpn: [7, 12, 3.0], stats: { int: 4, sta: 1 }, minLevel: 5, sell: 160, icon: 'staff:#e0b050' },
  bronze_greaves: { name: 'Bronze Greaves', q: 'uncommon', slot: 'feet', cls: 'warrior', armor: 30, stats: { str: 2, sta: 2 }, minLevel: 6, sell: 170, icon: 'boots:#c8a050' },
  iron_cuirass: { name: 'Ironbound Cuirass', q: 'uncommon', slot: 'chest', cls: 'warrior', armor: 80, stats: { str: 5, sta: 6 }, minLevel: 8, sell: 420, icon: 'chest:#9aa0a8' },
  iron_warblade: { name: 'Tempered Iron Warblade', q: 'rare', slot: 'weapon', cls: 'warrior', wpn: [18, 30, 2.7], stats: { str: 6, sta: 4 }, minLevel: 9, sell: 650, icon: 'sword:#c8d8f0' },
  // ---- tailoring products ----
  linen_gloves: { name: 'Linen Handwraps', q: 'common', slot: 'hands', cls: 'mage', armor: 5, stats: { int: 2 }, minLevel: 2, sell: 40, icon: 'gloves:#e8dcc0' },
  linen_hood: { name: 'Linen Cowl', q: 'common', slot: 'head', cls: 'mage', armor: 8, stats: { int: 3, sta: 1 }, minLevel: 4, sell: 70, icon: 'hood:#d8ccb0' },
  linen_robe: { name: 'Stitched Linen Robe', q: 'uncommon', slot: 'chest', cls: 'mage', armor: 14, stats: { int: 5, sta: 2 }, minLevel: 5, sell: 140, icon: 'robe:#b8a888' },
  dyed_trousers: { name: 'Bramble-Dyed Trousers', q: 'uncommon', slot: 'legs', cls: 'mage', armor: 12, stats: { int: 5, sta: 3 }, minLevel: 6, sell: 160, icon: 'pants:#8a3a5a' },
  dusk_slippers: { name: 'Duskwoven Slippers', q: 'uncommon', slot: 'feet', cls: 'mage', armor: 10, stats: { int: 5, sta: 3 }, minLevel: 7, sell: 190, icon: 'boots:#5a3a8a' },
  ember_vestments: { name: 'Emberstitched Vestments', q: 'rare', slot: 'chest', cls: 'mage', armor: 24, stats: { int: 10, sta: 6 }, minLevel: 9, sell: 620, icon: 'robe:#c8401a' },
  padded_jerkin: { name: 'Padded Linen Jerkin', q: 'common', slot: 'chest', armor: 22, stats: { sta: 3 }, minLevel: 3, sell: 70, icon: 'chest:#c8b898' },
};

export const GREEN_POOL = ['brigand_hood', 'meadow_sandals', 'gnarled_staff', 'militia_axe', 'wolfhide_grips', 'scholar_gloves', 'patchwork_legs', 'reinforced_vest'];

// Mob templates
export const MOBS = {
  wolf: { name: 'Greymane Wolf', lv: [1, 2], model: 'wolf', color: 0x777a80, scale: 1, radius: 0.9, junk: ['wolf_fang'], beast: true, aggro: 1 },
  wolf_old: { name: 'Old Greymane', lv: [2, 3], model: 'wolf', color: 0x55585e, scale: 1.15, radius: 1.0, junk: ['wolf_fang'], beast: true, aggro: 1 },
  boar: { name: 'Thicket Boar', lv: [2, 4], model: 'boar', color: 0x6b4a33, scale: 1, radius: 1.0, junk: ['boar_tusk'], beast: true, aggro: 0.7 },
  thug: { name: 'Redmask Thug', lv: [3, 5], model: 'human', colors: { shirt: 0x6b2222, pants: 0x3a2f28, mask: 0xaa1111, skin: 0xd9a77f }, weapon: 'club', radius: 0.6, junk: ['torn_cloth', 'dull_coin'], humanoid: true, aggro: 1 },
  cutpurse: { name: 'Redmask Cutpurse', lv: [4, 6], model: 'human', colors: { shirt: 0x3d2a2a, pants: 0x2a2420, mask: 0xaa1111, skin: 0xc8946c }, weapon: 'dagger', radius: 0.6, junk: ['torn_cloth', 'dull_coin'], humanoid: true, aggro: 1, atkSpeed: 1.5 },
  crawler: { name: 'Shorecrawler', lv: [4, 6], model: 'crab', color: 0x2f7a7a, scale: 1, radius: 1.0, junk: ['crab_shell'], beast: true, aggro: 0.8 },
  goblin: { name: 'Rustclaw Digger', lv: [6, 8], model: 'goblin', colors: { skin: 0x6b9a3a, shirt: 0x6b5233, pants: 0x4a3a26 }, weapon: 'pick', radius: 0.55, junk: ['rusty_gear'], humanoid: true, aggro: 1 },
  geomancer: { name: 'Rustclaw Geomancer', lv: [6, 8], model: 'goblin', colors: { skin: 0x5f8f34, shirt: 0x8a3a1a, pants: 0x4a2a1a, hat: 0x8a3a1a }, weapon: 'staff', radius: 0.55, junk: ['rusty_gear'], humanoid: true, aggro: 1, caster: { name: 'Cinder Bolt', dmg: 1.35, cast: 2.2, color: 0xff7722, range: 24 } },
  grizzik: { name: 'Foreman Grizzik', lv: [8, 8], elite: true, boss: true, model: 'goblin', colors: { skin: 0x58852f, shirt: 0x444444, pants: 0x332211, hat: 0xd4a017 }, weapon: 'axe', scale: 1.5, radius: 1.0, junk: ['rusty_gear'], humanoid: true, aggro: 1, special: { name: 'Ground Slam', cd: 12, radius: 8, dmg: 1.8 }, drops: ['grizzik_goggles'], respawn: 120 },
  enforcer: { name: 'Redmask Enforcer', lv: [7, 9], model: 'human', colors: { shirt: 0x551515, pants: 0x221a16, mask: 0xaa1111, skin: 0xc8946c, helm: 0x555555 }, shield: 0x5a2a22, weapon: 'sword', radius: 0.65, scale: 1.08, junk: ['torn_cloth', 'dull_coin'], humanoid: true, aggro: 1 },
  vex: { name: 'Vex the Redmask', lv: [9, 9], elite: true, boss: true, model: 'human', colors: { shirt: 0x220a0a, pants: 0x151010, mask: 0xdd1111, skin: 0xd9a77f, cape: 0x8a0a0a }, weapon: 'dagger', scale: 1.2, radius: 0.8, junk: ['dull_coin'], humanoid: true, aggro: 1, atkSpeed: 1.6, special: { name: 'Poisoned Blade', cd: 10, dot: 1.2 }, drops: ['vex_blade', 'vex_wand'], respawn: 120 },
  rat: { name: 'Undercroft Rat', lv: [3, 4], hpMul: 0.7, model: 'rat', color: 0x6a5e52, scale: 1, radius: 0.5, wander: 2.5, junk: ['torn_cloth'], beast: true, aggro: 0.6, atkSpeed: 1.6 },
  fennic: { name: 'Fennic the Quick', lv: [6, 6], boss: true, rareMob: true, model: 'human', colors: { shirt: 0x3a2a4a, pants: 0x221a2a, mask: 0x6a2a8a, skin: 0xd9a77f, cape: 0x4a2a5a }, weapon: 'dagger', radius: 0.6, junk: ['dull_coin'], humanoid: true, aggro: 1, atkSpeed: 1.5, special: { name: 'Dirty Trick', cd: 9, dot: 1.0 }, respawn: 60 },
  // the new wilds: familiar creatures, local breeds
  tusker: { name: 'Sunmeadow Tusker', lv: [3, 5], model: 'boar', color: 0x8a6a3a, scale: 1.1, radius: 1.05, junk: ['boar_tusk'], beast: true, aggro: 0.7 },
  hollow_rat: { name: 'Hollow Rat', lv: [3, 5], hpMul: 0.7, model: 'rat', color: 0x4a5a3a, scale: 1.5, radius: 0.7, junk: ['torn_cloth'], beast: true, aggro: 0.8, atkSpeed: 1.7 },
  scavenger: { name: 'Thornwick Scavenger', lv: [4, 6], model: 'human', colors: { shirt: 0x5a4a32, pants: 0x3a3226, skin: 0xc8946c, hat: 0x4a3a26 }, weapon: 'club', radius: 0.6, junk: ['torn_cloth', 'dull_coin'], humanoid: true, aggro: 1 },
  stalker: { name: 'Pinewatch Stalker', lv: [5, 7], model: 'wolf', color: 0x8a8478, scale: 1.12, radius: 1.0, junk: ['wolf_fang'], beast: true, aggro: 1.1 },
  scout: { name: 'Rustclaw Scout', lv: [6, 8], model: 'goblin', colors: { skin: 0x7aa04a, shirt: 0x4a5a2a, pants: 0x3a3022 }, weapon: 'dagger', radius: 0.55, junk: ['rusty_gear'], humanoid: true, aggro: 1 },
  prowler: { name: 'Barrow Prowler', lv: [7, 9], model: 'wolf', color: 0x3a3a46, scale: 1.25, radius: 1.1, hpMul: 1.2, junk: ['wolf_fang'], beast: true, aggro: 1.1 },
  // ---- world events (sim/worldevents.js) ----
  alpha: { name: 'Greymane Alpha', lv: [3, 3], model: 'wolf', color: 0x45474e, scale: 1.45, radius: 1.2, junk: ['wolf_fang'], beast: true, aggro: 1.2, atkSpeed: 1.8 },
  firebrand: { name: 'Redmask Firebrand', lv: [5, 5], model: 'human', colors: { shirt: 0x8a1a1a, pants: 0x2a1a14, mask: 0xdd2211, skin: 0xc8946c, cape: 0x5a1010 }, weapon: 'club', scale: 1.15, radius: 0.7, junk: ['torn_cloth', 'dull_coin'], humanoid: true, aggro: 1, special: { name: 'Fire Burst', cd: 10, radius: 6, dmg: 1.3 } },
  risen: { name: 'Barrow Risen', lv: [7, 8], model: 'human', colors: { shirt: 0x4a4a46, pants: 0x34342f, skin: 0x9aa392, helm: 0x6a6a5a }, weapon: 'sword', radius: 0.6, junk: ['torn_cloth', 'dull_coin'], humanoid: true, aggro: 1 },
  barrow_king: { name: 'The Barrow King', lv: [10, 10], elite: true, boss: true, model: 'human', colors: { shirt: 0x2a2a34, pants: 0x1e1e24, skin: 0x8a9488, helm: 0xb8a050, cape: 0x3a2a5a, shoulders: 0x8a8a6a }, weapon: 'sword', scale: 1.55, radius: 1.0, junk: ['dull_coin'], humanoid: true, aggro: 1, special: { name: 'Grave Slam', cd: 11, radius: 8, dmg: 1.6 } },
  dummy: { name: 'Training Dummy', lv: [5, 5], model: 'dummy', dummy: true, boss: true, radius: 0.6, aggro: 0 },
};

// Spawn groups: type, center, radius, count
export const SPAWNS = [
  { type: 'wolf', c: zp('greywood', -95, -40), r: 32, n: 6 },
  { type: 'wolf', c: zp('greywood', -140, 10), r: 38, n: 7 },
  { type: 'wolf', c: [-250, -60], r: 34, n: 5 }, // strays along the west road
  { type: 'wolf_old', c: zp('greywood', -185, -45), r: 30, n: 6 },
  { type: 'boar', c: zp('farms', 85, 85), r: 30, n: 7 },
  { type: 'boar', c: zp('farms', 160, 95), r: 30, n: 6 },
  { type: 'boar', c: [70, 110], r: 26, n: 5 }, // between Ashford and the meadow
  { type: 'thug', c: zp('bandits', 190, 20), r: 20, n: 7 },
  { type: 'cutpurse', c: zp('bandits', 185, -25), r: 20, n: 6 },
  { type: 'crawler', c: zp('lake', 10, 175), r: 55, n: 12, shore: true },
  { type: 'goblin', c: zp('quarry', 160, -160), r: 28, n: 9 },
  { type: 'geomancer', c: zp('quarry', 165, -170), r: 22, n: 5 },
  { type: 'grizzik', c: zp('quarry', 168, -178), r: 0, n: 1 },
  { type: 'enforcer', c: zp('hideout', -160, 160), r: 22, n: 8 },
  { type: 'vex', c: zp('hideout', -172, 175), r: 0, n: 1 },
  // the new wilds
  { type: 'tusker', c: WILDS.sunmeadow, r: 50, n: 9 },
  { type: 'hollow_rat', c: WILDS.fenwick, r: 45, n: 9 },
  { type: 'scavenger', c: WILDS.thornwick, r: 26, n: 7 },
  { type: 'stalker', c: [-720, 110], r: 62, n: 9 },
  { type: 'scout', c: WILDS.ironreach, r: 50, n: 8 },
  { type: 'prowler', c: WILDS.downs, r: 60, n: 9 },
  // the city
  { type: 'rat', c: cd('undercroft', -26, -28), r: 5, n: 8 },
  { type: 'fennic', c: cd('undercroft', -30, -34), r: 0, n: 1 },
  { type: 'dummy', c: cd('yard', -24, 20), r: 0, n: 1 },
  { type: 'dummy', c: cd('yard', -19, 20), r: 0, n: 1 },
  { type: 'dummy', c: cd('yard', -14, 20), r: 0, n: 1 },
  { type: 'dummy', c: cd('yard', -24, 26), r: 0, n: 1 },
];

// Ground objects (clickable quest items)
export const OBJECT_SPAWNS = [
  { item: 'grain_sack', quest: 'q_grain', name: 'Sack of Grain', pts: [zp('bandits', 184, 12), zp('bandits', 196, 26), zp('bandits', 178, 30), zp('bandits', 200, 10), zp('bandits', 190, 38), zp('bandits', 172, 16), zp('bandits', 205, 30), zp('bandits', 183, 2)] },
  { item: 'lost_pick', quest: 'q_picks', name: "Dunstan's Pick", pts: [zp('quarry', 150, -150), zp('quarry', 172, -150), zp('quarry', 148, -172), zp('quarry', 160, -185), zp('quarry', 178, -165), zp('quarry', 142, -160), zp('quarry', 168, -140), zp('quarry', 180, -182)] },
  { item: 'whiskers', quest: 'q_whiskers', name: 'Whiskers the cat', model: 'cat', pts: [cd('garden', 33, -31)] },
];

export const NPCS = {
  hendry: { voice: { gender: 'male', pitch: 0.85, rate: 0.95 }, name: 'Marshal Hendry', title: 'Ashford Watch', pos: [2, -6], rot: 0, colors: { shirt: 0x2a4f8a, pants: 0x333333, skin: 0xd9a77f, helm: 0x9a9a9a, cape: 0x2a4f8a }, weapon: 'sword',
    greet: 'Ashford stands, but only just. The wolves grow bold, the Redmask gang raids our farms, and the quarry has gone silent. We need every able hand.' },
  oda: { voice: { gender: 'female', pitch: 0.9, rate: 0.92, age: 'old', accent: 'north' }, name: 'Oda Fernwhistle', title: 'Tanner', pos: [-21, 4], rot: Math.PI / 2, colors: { shirt: 0x7a5a30, pants: 0x4a3a26, skin: 0xc8946c, hair: 0x222222 },
    greet: 'Mind the drying racks, dear. Good hides are hard to come by these days.' },
  gerta: { voice: { gender: 'female', pitch: 1.05, rate: 1.05 }, name: 'Gerta Hollowell', title: 'Provisioner', pos: [9, 9], rot: Math.PI, colors: { shirt: 0x8a6a3a, pants: 0x5a3a26, skin: 0xe0b08a, hair: 0xaa5522 }, vendor: ['bread', 'water', 'roast', 'cider', 'potion', 'empty_vial', 'coarse_thread'],
    greet: 'Fresh bread, cool water, and a draught or two for the brave. What can I get you?' },
  harlan: { voice: { gender: 'male', pitch: 0.75, rate: 0.9, accent: 'scot' }, name: 'Harlan Steelbrow', title: 'Blacksmith', pos: [16, -4], rot: 0, colors: { shirt: 0x3a3a3a, pants: 0x2a2a2a, skin: 0xb07a55, hair: 0x111111 }, weapon: 'hammer', vendor: ['iron_sword', 'oak_staff', 'padded_cap', 'leather_boots', 'mining_pick'],
    greet: "Steel's honest. Can't say the same for most folk. Looking to buy?" },
  bram: { voice: { gender: 'male', pitch: 1.0, rate: 1.0, accent: 'north' }, name: 'Farmer Bram', title: '', pos: zp('farms', 122, 38), rot: Math.PI / 2, colors: { shirt: 0x9a8a5a, pants: 0x4a5a7a, skin: 0xd9a77f, hair: 0x8a6a3a, hat: 0xc8b070 },
    greet: "Them Redmasks took near everything that wasn't nailed down. And the boars got the rest." },
  mira: { voice: { gender: 'female', pitch: 1.1, rate: 1.0 }, name: 'Mira Lakewood', title: 'Fisher', pos: zp('lake', -12, 120), rot: Math.PI, colors: { shirt: 0x3a6a6a, pants: 0x3a3a2a, skin: 0xe0b08a, hair: 0x332211 },
    greet: 'The lake used to be so peaceful. Now the shorecrawlers snap at anything that moves.' },
  dunstan: { voice: { gender: 'male', pitch: 0.85, rate: 1.08, age: 'old', accent: 'scot' }, name: 'Foreman Dunstan', title: 'Ashford Quarry', pos: zp('quarry', 118, -112), rot: -Math.PI / 4, colors: { shirt: 0x6a5a4a, pants: 0x3a3a3a, skin: 0xc8946c, hair: 0x999999, hat: 0xd4a017 }, weapon: 'pick',
    greet: 'Goblins! Rustclaw goblins, crawled up out of the deep tunnels and took my quarry right from under me.' },
  // ---- Valcrest ----
  ironvale: { voice: { gender: 'female', pitch: 0.92, rate: 1.0 }, name: 'Captain Rhosa Ironvale', title: 'Valcrest City Watch', pos: cd('gate', 3.5, 48), rot: 0, colors: { shirt: 0x2a4f8a, pants: 0x2a2a2a, skin: 0xc8946c, hair: 0x3a1a0a, helm: 0xb8c0c8, cape: 0x2a4f8a, shoulders: 0xb8c0c8 }, weapon: 'sword',
    greet: 'Welcome to Valcrest, traveler. Keep the peace, mind the cutpurses, and you will find the capital a fine place.' },
  elowen: { voice: { gender: 'female', pitch: 1.12, rate: 0.88, accent: 'rp' }, name: 'High Priestess Elowen', title: 'Cathedral of the Dawn', pos: cd('cathedral', 24, 3), rot: -Math.PI / 2, colors: { shirt: 0xf0ead8, pants: 0xe0d8c0, skin: 0xf0c8a0, hair: 0xe8d8a0, robe: 0xf0ead8 }, weapon: 'staff',
    greet: 'May the dawn find you well. The Cathedral\'s doors are open to all who need comfort.' },
  quill: { voice: { gender: 'male', pitch: 1.12, rate: 0.9, age: 'old', accent: 'rp' }, name: 'Archmage Tobias Quill', title: 'Spire of Stars', pos: cd('spire', -41.9, 0.4), rot: Math.PI / 2, colors: { shirt: 0x3a2a8a, pants: 0x2a1a5a, skin: 0xe0b08a, hair: 0xcccccc, hat: 0x3a2a8a, beard: 0xdddddd, robe: 0x3a2a8a }, weapon: 'staff',
    greet: 'Hm? Oh, a visitor. Do mind the floating crystals, they are rather temperamental this week.' },
  regent: { voice: { gender: 'male', pitch: 0.7, rate: 0.85, accent: 'rp' }, name: 'Lord Regent Cedric Ashworth', title: 'Regent of Valcrest', pos: cd('keep', 0, -45.85), rot: 0, colors: { shirt: 0x6a1a2a, pants: 0x2a1a1a, skin: 0xe0b08a, hair: 0x5a3a1a, beard: 0x5a3a1a, cape: 0x8a1a2a, shoulders: 0xd4a017 }, weapon: 'sword',
    greet: 'The realm is wide and its troubles many. Speak, and be brief. Or do not be brief, if your news is good.' },
  brannock: { voice: { gender: 'male', pitch: 0.8, rate: 1.15, accent: 'scot' }, name: 'Sergeant Brannock', title: 'Training Yard', pos: cd('yard', -11, 25), rot: Math.PI / 2, colors: { shirt: 0x6a2a1a, pants: 0x3a2a1a, skin: 0xb07a55, hair: 0x222222, beard: 0x222222, shoulders: 0x888888 }, weapon: 'sword',
    greet: 'Shoulders back! Feet apart! Oh, you are not a recruit. Still, you could stand to work on that stance.' },
  marta: { voice: { gender: 'female', pitch: 1.12, rate: 1.1, accent: 'north' }, name: 'Marta Copperkettle', title: 'Innkeeper', pos: cd('tavern', 10, 27), rot: Math.PI / 2, colors: { shirt: 0x8a3a2a, pants: 0x4a3a2a, skin: 0xe8b890, hair: 0xb04a1a }, vendor: ['bread', 'water', 'roast', 'cider', 'honey_cake'],
    greet: 'Welcome to the Copper Kettle! Sit, eat, and do not mind the bard, he only knows four songs.' },
  pip: { voice: { gender: 'child', pitch: 1.0, rate: 1.15, accent: 'north' }, name: 'Pip', title: 'Street Urchin', pos: cp(-3, 15.5), rot: Math.PI, scale: 0.62, colors: { shirt: 0x7a6a4a, pants: 0x4a3a2a, skin: 0xe8b890, hair: 0x8a5a2a },
    greet: 'You got a copper? No? Then maybe you got two minutes to help a fella out.' },
  hale: { voice: { gender: 'male', pitch: 0.82, rate: 0.95 }, name: 'Gideon Hale', title: 'Weaponsmith', pos: cd('avenue', -6, 34), rot: Math.PI / 2, colors: { shirt: 0x3a3a3a, pants: 0x2a2a2a, skin: 0xc8946c, hair: 0x555555, beard: 0x555555 }, weapon: 'hammer', vendor: ['iron_sword', 'oak_staff', 'steel_broadsword', 'runed_staff', 'mining_pick'],
    greet: 'Valcrest steel, folded and tempered. Better than anything you will find out in the farmlands.' },
  sabine: { voice: { gender: 'female', pitch: 1.0, rate: 1.02 }, name: 'Sabine Loomwright', title: 'Clothier & Armorer', pos: cd('avenue', 6, 36), rot: -Math.PI / 2, colors: { shirt: 0x5a3a8a, pants: 0x3a2a4a, skin: 0xf0c8a0, hair: 0x1a1a1a }, vendor: ['padded_cap', 'leather_boots', 'mail_leggings', 'silk_trousers', 'coarse_thread'],
    greet: 'Silk, wool, and good honest mail. Let me guess, you would like something that is not covered in wolf hair?' },
  ilsa: { voice: { gender: 'female', pitch: 1.08, rate: 1.05 }, name: 'Ilsa Brightwater', title: 'Alchemist', pos: cp(8.0, -4.3), rot: 2.06, colors: { shirt: 0x2a6a5a, pants: 0x2a3a3a, skin: 0xe0b08a, hair: 0xd8c89a }, vendor: ['potion', 'greater_potion', 'water', 'cider', 'empty_vial'],
    greet: 'Draughts and tonics, brewed fresh this morning. Mostly fresh. Do not drink the green one.' },
};

export const QUESTS = {
  q_wolves: { name: 'Wolves at the Gate', giver: 'hendry', turnin: 'hendry', level: 1, req: [],
    text: 'The Greymane wolves of Greywood have grown bold, stalking right up to our fences at night. West of the village, along the road, you will find them.\n\nThin their numbers. Slay 8 Greymane Wolves and return to me.',
    obj: [{ type: 'kill', mob: ['wolf', 'wolf_old'], count: 8, label: 'Greymane Wolves slain' }],
    prog: 'Have you dealt with the wolves?', done: 'Good work. The night watch will sleep a little easier.', xp: 350, money: 60 },
  q_pelts: { name: 'Pelts for the Tanner', giver: 'oda', turnin: 'oda', level: 1, req: [],
    text: "Winter will come whether we're ready or not, and the village needs warm cloaks. Greymane wolves have the thickest pelts in the vale.\n\nBring me 6 Greymane Pelts and I'll stitch you something nice for your trouble.",
    obj: [{ type: 'collect', item: 'wolf_pelt', count: 6, label: 'Greymane Pelt' }],
    prog: 'Any luck with those pelts?', done: "Oh, these are lovely! Here, I made these from last season's hides.", xp: 350, money: 50,
    rewards: { warrior: ['tanner_gauntlets'], mage: ['tanner_gloves'] } },
  q_to_bram: { name: 'Word to Millbrook', giver: 'hendry', turnin: 'bram', level: 2, req: ['q_wolves'],
    text: 'Farmer Bram sent a runner yesterday — something about bandits in his fields. Head east along the road to Millbrook Farms and see what he needs.',
    obj: [], prog: '', done: "The Marshal sent you? Thank goodness. I've been waiting for help for days.", xp: 150, money: 0 },
  q_boars: { name: 'Thicket Boars', giver: 'bram', turnin: 'bram', level: 2, req: ['q_to_bram'],
    text: "The thicket boars root up whatever the bandits leave behind. If I'm to have any harvest at all, they've got to go.\n\nKill 8 Thicket Boars around the farms.",
    obj: [{ type: 'kill', mob: ['boar'], count: 8, label: 'Thicket Boars slain' }],
    prog: 'Still hear them squealing out there...', done: 'Ha! That ought to keep them away for a season.', xp: 450, money: 80 },
  q_grain: { name: 'Stolen Harvest', giver: 'bram', turnin: 'bram', level: 3, req: ['q_boars'],
    text: "The Redmask gang hauled my grain to their camp north of the fields. Those sacks are all that stands between my family and a hungry winter.\n\nRecover 8 Sacks of Grain from the bandit camp. Watch yourself — they won't give it up quietly.",
    obj: [{ type: 'collect', item: 'grain_sack', count: 8, label: 'Sack of Grain' }],
    prog: 'Did you find my grain?', done: "Every sack! I don't know how to repay you... take these, they're my son's, but he'd want you to have them.", xp: 550, money: 120,
    rewards: { warrior: ['farmhand_boots'], mage: ['soft_slippers'] } },
  q_redmask: { name: 'The Redmask Gang', giver: 'hendry', turnin: 'hendry', level: 3, req: ['q_wolves'],
    text: 'The Redmask gang has set up camp north of Millbrook Farms. Thugs, cutpurses, the lot of them.\n\nStrike at them. Kill 6 Redmask Thugs and 4 Redmask Cutpurses and show them Ashford is not easy prey.',
    obj: [{ type: 'kill', mob: ['thug'], count: 6, label: 'Redmask Thugs slain' }, { type: 'kill', mob: ['cutpurse'], count: 4, label: 'Redmask Cutpurses slain' }],
    prog: 'The Redmasks still roam free.', done: "Well fought. Take this — the armory can spare it, and you've earned it.", xp: 650, money: 150,
    rewards: { warrior: ['ringmail_vest'], mage: ['ashford_robe'] } },
  q_to_mira: { name: 'Down by the Lake', giver: 'bram', turnin: 'mira', level: 4, req: ['q_grain'],
    text: "My cousin Mira fishes down at Mirrormere Lake, south of Ashford. She's been having trouble with the shorecrawlers. Would you look in on her?",
    obj: [], prog: '', done: "Bram sent you? He always did worry. But I'm glad you're here.", xp: 200, money: 0 },
  q_crawlers: { name: 'Snapping Shores', giver: 'mira', turnin: 'mira', level: 4, req: ['q_to_mira'],
    text: "The shorecrawlers came up out of the deep water this spring and haven't left. I can't even get to my boat.\n\nKill 8 Shorecrawlers along the shore.",
    obj: [{ type: 'kill', mob: ['crawler'], count: 8, label: 'Shorecrawlers slain' }],
    prog: 'Watch those claws.', done: 'The shore is quiet for the first time in weeks. Thank you.', xp: 700, money: 160 },
  q_pearls: { name: 'Pearls of Mirrormere', giver: 'mira', turnin: 'mira', level: 4, req: ['q_to_mira'],
    text: "The crawlers swallow lake pearls — they like the shine. I sell them in town to make ends meet.\n\nBring me 6 Lake Pearls from the shorecrawlers and I'll give you something woven with the leftover thread.",
    obj: [{ type: 'collect', item: 'lake_pearl', count: 6, label: 'Lake Pearl' }],
    prog: 'Any pearls?', done: 'Beautiful! These will fetch a fair price. Here, as promised.', xp: 700, money: 140,
    rewards: { warrior: ['tidewalker_legs'], mage: ['pearlweave_legs'] } },
  q_to_dunstan: { name: 'Silence at the Quarry', giver: 'hendry', turnin: 'dunstan', level: 5, req: ['q_redmask'],
    text: "No stone shipment from the quarry in a week, and no word from Foreman Dunstan. Take the west road over Greyspine Pass, then the track south, and find out what's happened.",
    obj: [], prog: '', done: "Finally, someone from the village! Keep your voice down — they're right over that ridge.", xp: 250, money: 0 },
  q_quarry: { name: 'Rustclaw Infestation', giver: 'dunstan', turnin: 'dunstan', level: 5, req: ['q_to_dunstan'],
    text: 'Rustclaw goblins swarmed my quarry. Diggers with picks, and those fire-flinging geomancers.\n\nDrive them out. Slay 8 Rustclaw Diggers and 4 Rustclaw Geomancers.',
    obj: [{ type: 'kill', mob: ['goblin'], count: 8, label: 'Rustclaw Diggers slain' }, { type: 'kill', mob: ['geomancer'], count: 4, label: 'Rustclaw Geomancers slain' }],
    prog: 'Are they still down there?', done: "That'll shake them. But they've got a leader...", xp: 900, money: 200 },
  q_picks: { name: 'Tools of the Trade', giver: 'dunstan', turnin: 'dunstan', level: 5, req: ['q_to_dunstan'],
    text: "My crew dropped their picks when we fled. Good steel, every one. The goblins left them lying all over the pit.\n\nRecover 6 of my picks from the quarry floor.",
    obj: [{ type: 'collect', item: 'lost_pick', count: 6, label: "Dunstan's Pick" }],
    prog: 'Found any of my tools?', done: "These'll get us digging again. Here — my old hardhat. It's saved my skull more than once.", xp: 900, money: 200,
    rewards: { warrior: ['miners_helm'], mage: ['lantern_hood'] } },
  q_grizzik: { name: 'Foreman of the Pit', giver: 'dunstan', turnin: 'dunstan', level: 6, req: ['q_quarry'],
    text: "Their boss calls himself 'Foreman Grizzik'. Took my title AND my quarry! He's at the bottom of the pit, big as an ogre and twice as mean.\n\nThis one's tough. Be ready. Bring me proof he's done for.",
    obj: [{ type: 'kill', mob: ['grizzik'], count: 1, label: 'Foreman Grizzik slain' }],
    prog: "He's still down there, isn't he?", done: 'Ha! The quarry is ours again! Take this — pulled it out of his pile of loot myself.', xp: 1300, money: 400,
    rewards: { warrior: ['grizzik_cleaver'], mage: ['ember_rod'] } },
  q_hideout: { name: 'The Redmask Hideout', giver: 'hendry', turnin: 'hendry', level: 7, req: ['q_redmask', 'q_to_dunstan'],
    text: "Our scouts found where the Redmasks really nest — a fortified hideout in the far southwest of the vale. Their leader, Vex, is there with his best.\n\nEnd this. Kill 6 Redmask Enforcers and Vex the Redmask himself.",
    obj: [{ type: 'kill', mob: ['enforcer'], count: 6, label: 'Redmask Enforcers slain' }, { type: 'kill', mob: ['vex'], count: 1, label: 'Vex the Redmask slain' }],
    prog: 'Vex still lives?', done: 'Vex is dead and the Redmask gang is broken. Goldmeadow Vale owes you a great debt, hero.', xp: 1600, money: 800,
    rewards: { warrior: ['vanguard_plate'], mage: ['ember_robe'] } },
  // ---- Valcrest ----
  q_to_city: { name: 'The Road to Valcrest', giver: 'hendry', turnin: 'ironvale', level: 3, req: ['q_wolves'],
    text: "You have done well by Ashford. It is time the capital heard of it, and of the trouble brewing in the vale.\n\nTake the west road through Greyspine Pass to Valcrest and report to Captain Ironvale at the South Gate. Take a look around while you're there. There's nothing like it.",
    obj: [], prog: '', done: "Hendry's report? About time someone noticed the vale. Welcome to Valcrest.", xp: 250, money: 50 },
  q_tour: { name: 'Know Your Capital', giver: 'ironvale', turnin: 'ironvale', level: 3, req: ['q_to_city'],
    text: "First time in the capital? Then do yourself a favor and see it properly before you get lost.\n\nVisit the Cathedral of the Dawn, the Spire of Stars, the Regent's Keep and the Copper Kettle. Any guard will point you the right way.",
    obj: [{ type: 'explore', spot: 'cathedral', count: 1, label: 'Cathedral of the Dawn visited' }, { type: 'explore', spot: 'spire', count: 1, label: 'Spire of Stars visited' },
      { type: 'explore', spot: 'keep', count: 1, label: "Regent's Keep visited" }, { type: 'explore', spot: 'tavern', count: 1, label: 'Copper Kettle visited' }],
    prog: 'Seen the sights yet?', done: "Now you know your way around. Here, the Watch pays for a good pair of eyes.", xp: 400, money: 120 },
  q_mettle: { name: 'Prove Your Mettle', giver: 'brannock', turnin: 'brannock', level: 3, req: [],
    text: "You there! You've got the look of someone who swings first and thinks later. Good. Now learn to swing properly.\n\nStrike the training dummies 12 times. Abilities count. Show me some form!",
    obj: [{ type: 'hit', mob: ['dummy'], count: 12, label: 'Training dummy strikes' }],
    prog: 'Those dummies will not beat themselves.', done: "Not bad. Not good either, but not bad. Take this, it'll serve you better than that toothpick.", xp: 350, money: 40,
    rewards: { warrior: ['drill_sword'], mage: ['drill_staff'] } },
  q_rats: { name: 'Cellar Dwellers', giver: 'marta', turnin: 'marta', level: 3, req: [],
    text: "Rats! Big as cats, bold as Redmasks. They come up from the Undercroft, the old cellars in the northwest Old Quarter, and they've been at my flour.\n\nThin them out for me, 8 should do it, and supper's on the house.",
    obj: [{ type: 'kill', mob: ['rat'], count: 8, label: 'Undercroft Rats slain' }],
    prog: 'Still hearing scratching in the walls...', done: "Bless you! The flour's safe. Here, something warm for the road.", xp: 450, money: 90,
    rewards: { warrior: ['roast'], mage: ['cider'] } },
  q_whiskers: { name: "Where's Whiskers?", giver: 'pip', turnin: 'pip', level: 3, req: [],
    text: "My cat Whiskers ran off when the bells rang. She's ginger, she bites, and she likes high places and flowers.\n\nI looked everywhere near the plaza. Maybe the Queen's Garden? That's the park up on Crownhill, east of the keep. Please find her!",
    obj: [{ type: 'collect', item: 'whiskers', count: 1, label: 'Whiskers found' }],
    prog: 'Did you find her? Did she bite you?', done: "WHISKERS! You found her! She bit you, didn't she. Here, it's all I've got... it's a lot, actually, I've been saving.", xp: 300, money: 150 },
  q_alms: { name: 'Bread for the Needy', giver: 'elowen', turnin: 'elowen', level: 4, req: [],
    text: "The winter refugees from the vale sleep on the Cathedral steps. We feed who we can, but our stores run thin.\n\nBring me 5 Loaves of Rye Bread. Any innkeeper or provisioner sells them.",
    obj: [{ type: 'collect', item: 'bread', count: 5, label: 'Loaf of Rye Bread' }],
    prog: 'The hungry are patient, but not endlessly so.', done: 'Your kindness will be remembered at dawn prayers. Please, take these, blessed by the sisters.', xp: 500, money: 60,
    rewards: { warrior: ['faithful_gauntlets'], mage: ['faithful_wraps'] } },
  q_relic: { name: 'The Stolen Reliquary', giver: 'elowen', turnin: 'elowen', level: 5, req: ['q_alms'],
    text: "A silver reliquary was stolen from our altar. The guards say the thief sold it to the Redmask gang, the bandits north of Millbrook Farms.\n\nPlease, recover it. It holds the ashes of the Cathedral's founder.",
    obj: [{ type: 'collect', item: 'silver_reliquary', count: 1, label: 'Silver Reliquary' }],
    prog: 'Any word of the reliquary?', done: 'You found it! Untouched, the dawn be praised. Wear this in the light, champion.', xp: 900, money: 250,
    rewards: { warrior: ['dawnguard_helm'], mage: ['dawn_cowl'] } },
  q_shards: { name: 'Volatile Shards', giver: 'quill', turnin: 'quill', level: 6, req: [],
    text: "The Rustclaw geomancers at the quarry carry ember shards: crystallised fire, terribly unstable, terribly interesting.\n\nBring me 6 Ember Shards. Carry them gently. Very gently.",
    obj: [{ type: 'collect', item: 'ember_shard', count: 6, label: 'Ember Shard' }],
    prog: 'Not dropped any, I hope?', done: 'Marvellous! Still warm. Here, enchanted by my own hand. Mostly by my own hand.', xp: 1000, money: 220,
    rewards: { warrior: ['emberforged_boots'], mage: ['starweave_slippers'] } },
  q_fennic: { name: 'A Thief in Valcrest', giver: 'ironvale', turnin: 'ironvale', level: 5, req: ['q_tour'],
    text: "Purses vanish, stalls get robbed, and the Cathedral was hit too. It all leads back to one man: Fennic the Quick.\n\nHe hides in the deepest corner of the Undercroft in the Old Quarter. Bring him to justice.",
    obj: [{ type: 'kill', mob: ['fennic'], count: 1, label: 'Fennic the Quick defeated' }],
    prog: 'Fennic is still loose in my city.', done: 'Quick, was he? Not quick enough. The Watch is in your debt, take this blade with our thanks.', xp: 1100, money: 300,
    rewards: { warrior: ['watch_blade'], mage: ['spire_staff'] } },
  q_audience: { name: 'An Audience with the Regent', giver: 'ironvale', turnin: 'regent', level: 7, req: ['q_fennic'],
    text: "The Lord Regent wants to meet the one who caught Fennic. That doesn't happen often.\n\nClimb the hill to the Regent's Keep in the north. Stand up straight.",
    obj: [], prog: '', done: 'So you are the one Ironvale keeps praising. Good. I have need of capable people.', xp: 400, money: 0 },
  q_champion: { name: 'Champion of Valcrest', giver: 'regent', turnin: 'regent', level: 8, req: ['q_audience', 'q_hideout'],
    text: "Vex the Redmask is dead, by your hand I am told. The vale is safe and the capital rests easier.\n\nKneel... figuratively. Return to me when you are ready, and Valcrest will honour you as its Champion.",
    obj: [], prog: '', done: 'By the authority of the throne, I name you Champion of Valcrest. Look up. The city celebrates you tonight.', xp: 1500, money: 1500, title: 'Champion of Valcrest' },
};

// Item drops tied to quests
export const QUEST_DROPS = {
  wolf: [{ item: 'wolf_pelt', quest: 'q_pelts', chance: 0.6 }],
  wolf_old: [{ item: 'wolf_pelt', quest: 'q_pelts', chance: 0.7 }],
  crawler: [{ item: 'lake_pearl', quest: 'q_pearls', chance: 0.5 }],
  thug: [{ item: 'silver_reliquary', quest: 'q_relic', chance: 0.2 }],
  cutpurse: [{ item: 'silver_reliquary', quest: 'q_relic', chance: 0.3 }],
  geomancer: [{ item: 'ember_shard', quest: 'q_shards', chance: 0.65 }],
};

export const REGIONS = [
  { name: 'Ashford', c: [0, 0], r: 60 },
  { name: 'Greywood', c: zp('greywood', -140, -20), r: 100 },
  { name: 'Millbrook Farms', c: zp('farms', 120, 55), r: 75 },
  { name: 'Brambleback Camp', c: zp('bandits', 190, 5), r: 45 },
  { name: 'Mirrormere Lake', c: zp('lake', 10, 175), r: 75 },
  { name: 'Rustclaw Quarry', c: zp('quarry', 160, -160), r: 65 },
  { name: 'Redmask Hideout', c: zp('hideout', -165, 165), r: 50 },
  { name: 'Valcrest', c: [CITY.x, CITY.z], r: CITY.r },
  { name: 'Westmere Sound', c: [-1080, -540], r: 260 },
  { name: 'Sunmeadow', c: WILDS.sunmeadow, r: 75 },
  { name: 'Fenwick Hollow', c: WILDS.fenwick, r: 80 },
  { name: 'Thornwick Ruins', c: WILDS.thornwick, r: 45 },
  { name: 'Greyspine Pass', c: WILDS.pass, r: 55 },
  { name: 'Pinewatch Woods', c: WILDS.pinewatch, r: 105 },
  { name: 'Ironreach Hills', c: WILDS.ironreach, r: 85 },
  { name: 'Barrow Downs', c: WILDS.downs, r: 100 },
];
export const ZONE_NAME = 'Goldmeadow Vale';
/** Money as plain text, e.g. "1g 20s 5c" (prices are in copper). */
export function moneyText(c) {
  const g = Math.floor(c / 10000), s = Math.floor(c / 100) % 100, cc = c % 100;
  return [g && g + 'g', s && s + 's', (cc || (!g && !s)) && cc + 'c'].filter(Boolean).join(' ');
}
export const GRAVEYARD = [14, -24];
export const START_POS = [0, 14];

// ---------------- professions ----------------
export const PROFESSIONS = {
  herbalism: { name: 'Herbalism', kind: 'gather', icon: 'herb:#7cd84a', desc: 'Gather herbs from meadows, forests and shores.' },
  mining: { name: 'Mining', kind: 'gather', icon: 'pick:#c8c8c8', desc: 'Mine ore veins. Requires a Mining Pick in your bags.' },
  alchemy: { name: 'Alchemy', kind: 'craft', icon: 'flask:#9a6aff', desc: 'Brew potions and elixirs from herbs.' },
  blacksmithing: { name: 'Blacksmithing', kind: 'craft', icon: 'anvil:#b8b8c0', desc: 'Smelt ore and forge plate armor and weapons. Requires a forge or anvil nearby.' },
  tailoring: { name: 'Tailoring', kind: 'craft', icon: 'spool:#e8c890', desc: 'Weave linen scraps into cloth and sew it into armor.' },
};
/** Ranks: who teaches them, the cost, and the skill cap they unlock. */
export const PROF_RANKS = [
  { name: 'Apprentice', max: 50, cost: 100, level: 1 },
  { name: 'Journeyman', max: 100, cost: 1000, level: 5, minSkill: 45 },
];
export const TRAINERS = {
  oda: { profs: ['herbalism', 'tailoring'], rank: 0 },
  harlan: { profs: ['mining', 'blacksmithing'], rank: 0 },
  gerta: { profs: ['alchemy'], rank: 0 },
  ilsa: { profs: ['herbalism', 'alchemy'], rank: 1 },
  hale: { profs: ['mining', 'blacksmithing'], rank: 1 },
  sabine: { profs: ['tailoring'], rank: 1 },
};
/** Gatherable nodes and where they grow. skill = required skill; colour thresholds follow at +10/+20/+30. */
export const NODES = {
  meadowsweet: { name: 'Meadowsweet', prof: 'herbalism', skill: 1, item: 'meadowsweet', model: 'herb', color: 0xf0e8a0, n: 34, areas: [[0, 0, 30, 110], [...WILDS.sunmeadow, 0, 60]] },
  bramblethorn: { name: 'Bramblethorn', prof: 'herbalism', skill: 15, item: 'bramblethorn', model: 'bramble', color: 0xb04a6a, n: 26, areas: [[...zp('farms', 110, 60), 0, 70], [...zp('greywood', -90, -20), 20, 50], [...WILDS.fenwick, 0, 60]] },
  mirror_lily: { name: 'Mirror Lily', prof: 'herbalism', skill: 35, item: 'mirror_lily', model: 'lily', color: 0x9ad8ff, n: 12, areas: [[...zp('lake', 10, 175), 38, 60]] },
  duskcap: { name: 'Duskcap', prof: 'herbalism', skill: 45, item: 'duskcap', model: 'mushroom', color: 0x7a5ab0, n: 26, areas: [[...zp('greywood', -150, -20), 0, 85], [...zp('hideout', -165, 165), 20, 55], [...WILDS.pinewatch, 0, 90]] },
  emberroot: { name: 'Emberroot', prof: 'herbalism', skill: 65, item: 'emberroot', model: 'ember', color: 0xff7a2a, n: 16, areas: [[...zp('quarry', 160, -160), 40, 62], [...WILDS.downs, 0, 80]] },
  copper_vein: { name: 'Copper Vein', prof: 'mining', skill: 1, item: 'copper_ore', model: 'ore', color: 0xd07a3a, n: 28, areas: [[-40, 60, 20, 70], [60, -60, 10, 50], [-60, -60, 10, 40], [-200, 60, 0, 60], [-600, -10, 20, 80]] },
  tin_vein: { name: 'Tin Vein', prof: 'mining', skill: 30, item: 'tin_ore', model: 'ore', color: 0xc8ccd4, n: 20, areas: [[...zp('farms', 160, 110), 0, 50], [...zp('quarry', 120, -110), 0, 30], [...zp('bandits', 190, 15), 35, 55], [...WILDS.thornwick, 20, 50]] },
  iron_deposit: { name: 'Iron Deposit', prof: 'mining', skill: 60, item: 'iron_ore', model: 'ore', color: 0x8a5a4a, n: 20, areas: [[...zp('quarry', 160, -160), 0, 44], [...zp('hideout', -165, 165), 30, 60], [...WILDS.ironreach, 0, 70]] },
};
/**
 * Recipes. req = skill needed; colours (orange/yellow/green/grey) at req, +10, +20, +30.
 * station: 'forge' (near an anvil/forge) or null.
 */
export const RECIPES = {
  // alchemy
  a_heal: { prof: 'alchemy', name: 'Minor Healing Draught', req: 1, out: 'potion', n: 1, mats: { meadowsweet: 1, empty_vial: 1 }, time: 2 },
  a_str: { prof: 'alchemy', name: 'Elixir of Ox Strength', req: 15, out: 'elixir_str', n: 1, mats: { bramblethorn: 2, empty_vial: 1 }, time: 2 },
  a_int: { prof: 'alchemy', name: 'Elixir of Clear Thought', req: 25, out: 'elixir_int', n: 1, mats: { meadowsweet: 1, bramblethorn: 1, empty_vial: 1 }, time: 2 },
  a_mana: { prof: 'alchemy', name: 'Mana Draught', req: 40, out: 'mana_draught', n: 1, mats: { mirror_lily: 2, empty_vial: 1 }, time: 2 },
  a_greater: { prof: 'alchemy', name: 'Healing Draught', req: 50, out: 'greater_potion', n: 1, mats: { duskcap: 1, bramblethorn: 1, empty_vial: 1 }, time: 2.5 },
  a_sta: { prof: 'alchemy', name: 'Elixir of Fortitude', req: 70, out: 'elixir_sta', n: 1, mats: { duskcap: 2, emberroot: 1, empty_vial: 1 }, time: 2.5 },
  // blacksmithing
  b_copper: { prof: 'blacksmithing', name: 'Smelt Copper', req: 1, out: 'copper_bar', n: 1, mats: { copper_ore: 1 }, time: 1.5, station: 'forge' },
  b_gaunt: { prof: 'blacksmithing', name: 'Hammered Copper Gauntlets', req: 5, out: 'copper_gauntlets', n: 1, mats: { copper_bar: 4 }, time: 3, station: 'forge' },
  b_blade: { prof: 'blacksmithing', name: 'Copper Shortblade', req: 15, out: 'copper_blade', n: 1, mats: { copper_bar: 6, rough_stone: 2 }, time: 3, station: 'forge' },
  b_bronze: { prof: 'blacksmithing', name: 'Smelt Bronze', req: 30, out: 'bronze_bar', n: 2, mats: { copper_bar: 1, tin_ore: 1 }, time: 1.5, station: 'forge' },
  b_helm: { prof: 'blacksmithing', name: 'Bronze Barbute', req: 35, out: 'bronze_helm', n: 1, mats: { bronze_bar: 6 }, time: 3, station: 'forge' },
  b_staff: { prof: 'blacksmithing', name: 'Bronze-Shod Staff', req: 40, out: 'bronze_staff', n: 1, mats: { bronze_bar: 4, linen_bolt: 1 }, time: 3, station: 'forge' },
  b_greaves: { prof: 'blacksmithing', name: 'Bronze Greaves', req: 45, out: 'bronze_greaves', n: 1, mats: { bronze_bar: 5, linen_bolt: 1 }, time: 3, station: 'forge' },
  b_iron: { prof: 'blacksmithing', name: 'Smelt Iron', req: 60, out: 'iron_bar', n: 1, mats: { iron_ore: 2 }, time: 1.5, station: 'forge' },
  b_cuirass: { prof: 'blacksmithing', name: 'Ironbound Cuirass', req: 70, out: 'iron_cuirass', n: 1, mats: { iron_bar: 8, linen_bolt: 2 }, time: 4, station: 'forge' },
  b_warblade: { prof: 'blacksmithing', name: 'Tempered Iron Warblade', req: 85, out: 'iron_warblade', n: 1, mats: { iron_bar: 10, emberroot: 2, rough_stone: 4 }, time: 4, station: 'forge' },
  // tailoring
  t_bolt: { prof: 'tailoring', name: 'Bolt of Linen', req: 1, out: 'linen_bolt', n: 1, mats: { linen_scrap: 2 }, time: 1.5 },
  t_gloves: { prof: 'tailoring', name: 'Linen Handwraps', req: 5, out: 'linen_gloves', n: 1, mats: { linen_bolt: 2, coarse_thread: 1 }, time: 2.5 },
  t_jerkin: { prof: 'tailoring', name: 'Padded Linen Jerkin', req: 15, out: 'padded_jerkin', n: 1, mats: { linen_bolt: 3, coarse_thread: 2 }, time: 3 },
  t_hood: { prof: 'tailoring', name: 'Linen Cowl', req: 20, out: 'linen_hood', n: 1, mats: { linen_bolt: 3, coarse_thread: 1 }, time: 2.5 },
  t_robe: { prof: 'tailoring', name: 'Stitched Linen Robe', req: 35, out: 'linen_robe', n: 1, mats: { linen_bolt: 4, coarse_thread: 2 }, time: 3 },
  t_trousers: { prof: 'tailoring', name: 'Bramble-Dyed Trousers', req: 45, out: 'dyed_trousers', n: 1, mats: { linen_bolt: 4, coarse_thread: 2, bramblethorn: 1 }, time: 3 },
  t_slippers: { prof: 'tailoring', name: 'Duskwoven Slippers', req: 60, out: 'dusk_slippers', n: 1, mats: { linen_bolt: 3, coarse_thread: 2, duskcap: 2 }, time: 3 },
  t_vest: { prof: 'tailoring', name: 'Emberstitched Vestments', req: 80, out: 'ember_vestments', n: 1, mats: { linen_bolt: 6, coarse_thread: 3, emberroot: 2 }, time: 4 },
};
/** Humanoids drop linen; some mobs carry rough stone. */
export const TRADE_DROPS = {
  thug: [['linen_scrap', 0.55, 1, 2]], cutpurse: [['linen_scrap', 0.55, 1, 2]], enforcer: [['linen_scrap', 0.6, 1, 3]], vex: [['linen_scrap', 1, 3, 5]], fennic: [['linen_scrap', 1, 2, 4]],
  scavenger: [['linen_scrap', 0.5, 1, 2]], scout: [['linen_scrap', 0.35, 1, 1], ['rough_stone', 0.35, 1, 2]],
  goblin: [['linen_scrap', 0.35, 1, 1], ['rough_stone', 0.4, 1, 2]], geomancer: [['linen_scrap', 0.45, 1, 2]], grizzik: [['linen_scrap', 1, 2, 4]],
};

// ---------------- city small talk (spoken by citizens, guards, kids and the bard) ----------------
export const GUARD_GREET = 'Need directions? I know every street in Valcrest.';
export const CITY_LINES = {
  any: ['Lovely day for it.', 'Did you hear? The Regent is raising taxes again.', 'Mind your purse near the market.', 'My cousin swears she saw a goblin on the north road.',
    'They say the Archmage blew the roof off the Spire last spring.', 'Fresh bread at the Copper Kettle, best in the city.', 'Ashford folk always look so windswept.',
    'The bells are early today.', 'Watch your step, the cobbles are slick by the fountain.', 'Have you seen a ginger cat? Little Pip has been crying all morning.'],
  trader: ['Apples! Crisp red apples!', 'Silks from the south, finest weave!', 'Fresh loaves, still warm!', 'Spices, herbs, cures for what ails you!', 'Two for a copper, today only!'],
  noble: ['Hmph. Commoners, everywhere.', 'The Regent\'s ball is next week, you know.', 'Do mind my boots.'],
  guard: ['Move along.', 'Keep the peace, citizen.', 'All quiet on the south wall.', 'Lost? Ask any of the Watch for directions.', 'Stay out of the Undercroft unless you like rats.'],
  kid: ['Tag! You\'re it!', 'Can\'t catch me!', 'Ha ha!', 'No fair!'],
  bard: ['♪ Oh the Vale is green and the ale is brown... ♪', '♪ ...and the Redmask fled from the Ashford town! ♪', 'Requests? I know four songs.'],
};
/** What a guard says when asked about a landmark (also used to pre-record the line). */
export const directionsLine = (L) => `${L.name}? That's ${L.desc}. I've marked it on your map.`;
