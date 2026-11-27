// Simulated players: they travel, quest, hunt, rest, die, level up, chat, and occasionally lend a hand.
import * as THREE from 'three';
import { initActor, updateActor, applyKnock, pressLight, releaseLight, pressHeavy, pressDodge, setBlock, staggered } from './combat.js';
import { SPAWNS, NPCS, XP_TABLE, MAX_LEVEL, GRAVEYARD, MOBS } from './data.js';
import { heightAt, collide, isWater, WATER_Y } from './terrain.js';
import {
  G, addUnit, removeUnit, dealDamage, projectile, dist2d, turnTo, pillarEffect, tickAuras, startEvade, strike, after, nearestPlayer, playerDist,
} from './game.js';
import { emit } from './events.js';
import { cityRoute, insideCity } from './city.js';
import { cp, cd } from './data.js';

const BOT_COUNT = 16;
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const NAMES = [
  'Thalen', 'Brixa', 'Morwyn', 'Kaelor', 'Elspeth', 'Garrik', 'Lunara', 'Dorrin', 'Fenwick', 'Isolde', 'Tobin', 'Wrenna',
  'Halvar', 'Sefa', 'Quillon', 'Ottoline', 'Rurik', 'Maelis', 'Jaspar', 'Vesna', 'Pyromaniak', 'Tankenstein', 'Frostbyte',
  'Snackrifice', 'Bramblefoot', 'Corvina', 'Aldous', 'Mirabel', 'Stabbington', 'Gundrel',
];
const GUILDS = ['Dawnwatch', 'Second Breakfast', 'Goldmeadow Irregulars', 'The Lantern Order', 'Casual Friday', null, null, null];
const HAIR = [0x2a1a0a, 0x5a3a1e, 0xd8c89a, 0x8a3a1a, 0x111111, 0x999999, 0xb06a2a];
const SKIN = [0xf0c8a0, 0xe0b08a, 0xc8946c, 0xb07a55, 0x8a5a3a];

// General-channel chatter: [question, optional answer]
const CHATTER = [
  ['anyone know where the quarry is?', 'west over Greyspine Pass, then south off the Valcrest road'],
  ['LFG Foreman Grizzik, need 1 more', null],
  ['these wolves drop pelts so rarely...', 'took me like 15 wolves lol'],
  ['WTS [Chipped Fang] x20, cheap', 'nobody wants your fangs'],
  ['where do I turn in Pelts for the Tanner?', 'Oda, by the drying racks on the west side of town'],
  ['is it just me or do the crabs hit hard', 'shorecrawlers are no joke at low level'],
  ['how do i get to Mirrormere', 'straight south from the well'],
  ['geomancers are brutal, kill them first', 'or just line of sight them behind the carts'],
  ['first character, any tips?', 'eat and drink between pulls, saves a ton of time'],
  ['who keeps killing all the thugs at the camp', 'guilty :)'],
  ['Bram\'s quest chain is worth it, good boots', null],
  ['anyone doing Vex?', 'he poisons, bring potions'],
  ['the view from the quarry ridge is great btw', null],
  ['brb dinner', null],
  ['is there a mailbox in Ashford?', 'no, this is a small village lol'],
  ['lf someone to duo crabs', 'sure, meet at the dock'],
  ['how do you get the grain sacks? they keep respawning thugs on me', 'pull the thugs first, then grab the sacks'],
  ['grats to whoever just got 10', null],
  ['anyone selling a better staff?', 'Harlan has an oak staff, decent until the quarry'],
  ['remember to sell your junk at Gerta', null],
];
const DING_REPLIES = ['gz', 'grats!', 'gratz', 'nice!', 'gz!', 'congrats'];

let nextGeneral = 0;
// draw from shuffled decks so lines don't repeat back-to-back
const decks = new Map();
function draw(list) {
  let d = decks.get(list);
  if (!d || !d.length) { d = list.slice().sort(() => Math.random() - 0.5); decks.set(list, d); }
  return d.pop();
}
const DEATH_LINES = ['that geomancer crit me for half my health wtf', 'died to a boar. a BOAR.', 'shorecrawlers 2, me 0', 'note to self: dont pull 3 at once', 'respawn timers on these wolves are crazy', 'who put a Redmask behind that tent'];
const later = (sec, fn) => after(sec, fn);

function near(b, r = 45) { return playerDist(b.pos) < r; } // near anyone playing
export function general(b, msg) { emit('chat', `[1. General] [${b.name}]: ${msg}`, 'general'); }
export function say(b, msg) { if (b.dead || !near(b)) return; emit('chat', `[${b.name}] says: ${msg}`, 'say'); emit('bubble', b, msg); }
export function emote(b, msg) { if (b.dead || !near(b)) return; emit('chat', `${b.name} ${msg}`, 'emote'); }

// ---------------- creation ----------------
const hubs = () => [
  ...['hendry', 'oda', 'gerta', 'harlan'].map(id => NPCS[id].pos), [-6, 10], [6, 20], [-3, -20],
  NPCS.bram.pos, NPCS.mira.pos, NPCS.dunstan.pos,
];
function hubPoint(b) {
  // prefer hubs near the bot's level range
  const all = hubs();
  let choices = all.slice(0, 7);
  if (b.level >= 3) choices.push(NPCS.bram.pos, NPCS.bram.pos);
  if (b.level >= 4) choices.push(NPCS.mira.pos, NPCS.mira.pos);
  if (b.level >= 5) choices.push(NPCS.dunstan.pos, NPCS.dunstan.pos, NPCS.dunstan.pos);
  if (Math.random() < 0.3) {
    // the capital: plaza, tavern patio, cathedral steps, training yard
    const [x, z] = pick([cd('plaza', rand(-10, 10), 25), cd('plaza', rand(-10, 10), -25), cd('tavern', 8, 25), cd('cathedral', 19, rand(-3, 3)), cd('yard', -13, 23.5), cd('plaza', 25, rand(-8, 8)), cp(-80, -26), cp(-70, 66)]);
    return { x, z, city: true };
  }
  const h = pick(choices);
  const a = Math.random() * Math.PI * 2, r = rand(2.5, 6);
  return { x: h[0] + Math.cos(a) * r, z: h[1] + Math.sin(a) * r };
}
function huntGroups(b) {
  const g = SPAWNS.filter(s => { const d = MOBS[s.type]; return !d.boss && d.lv[0] <= b.level + 1 && d.lv[1] >= b.level - 2; });
  return g.length ? g : [SPAWNS[0]];
}
function pointIn(sp) {
  for (let i = 0; i < 20; i++) {
    const a = Math.random() * Math.PI * 2, r = sp.shore ? rand(54, 62) : Math.sqrt(Math.random()) * sp.r;
    const x = sp.c[0] + Math.cos(a) * r, z = sp.c[1] + Math.sin(a) * r;
    if (!isWater(x, z)) return { x, z };
  }
  return { x: sp.c[0], z: sp.c[1] };
}

function botStats(b) {
  const L = b.level;
  b.maxHp = Math.round(b.cls === 'warrior' ? 110 + L * 28 : 85 + L * 21);
  b.armor = b.cls === 'warrior' ? 15 + L * 22 : 5 + L * 7;
  b.maxStam = 80 + 4 * L;
}

/** A random outfit that fits the bot's class and level (the view builds the model from it). */
function botLook(b) {
  const look = { skin: pick(SKIN), hair: pick(HAIR) };
  if (b.cls === 'warrior') {
    look.shirt = pick([0x8a8f96, 0x7a8c99, 0x6a5a4a, 0xb0b6c0, 0x7a4a2a, 0x5a6a7a]);
    look.pants = pick([0x4b4033, 0x3a3a3a, 0x4a6a7a, 0x5a4a3a]);
    look.weapon = pick(['sword', 'sword', 'axe']); look.shield = pick([0x6a4a2a, 0x5a3a22, 0x4a5a6a, 0x7a2a22]);
    if (b.level >= 4) look.shoulders = pick([0x9a9a9a, 0x8a7a5a, 0xb0b6c0]);
    if (b.level >= 5 && Math.random() < 0.6) look.helm = pick([0x888888, 0xd4a017, 0x8a1a1a]);
    if (b.level >= 7 && Math.random() < 0.5) look.cape = pick([0x2a4f8a, 0x8a2a0a, 0x2a6a3a]);
  } else {
    look.shirt = pick([0x4a3f8a, 0x2a5a8a, 0xa0301a, 0x6a3a8a, 0x3a6a4a, 0x8a6a2a]);
    look.robe = look.shirt; look.pants = 0x2a2a3a; look.weapon = 'staff';
    if (Math.random() < 0.45) look.hat = pick([0x553388, 0x2a2a6a, 0x8a2a2a, 0x3a5a3a]);
    if (b.level >= 7 && Math.random() < 0.4) look.cape = pick([0x2a2a6a, 0x8a2a0a]);
  }
  return look;
}

function createBot(level, start) {
  const used = new Set(G.bots.map(x => x.name));
  const name = pick(NAMES.filter(n => !used.has(n)));
  const b = {
    id: 'bot_' + name, kind: 'bot', name, cls: Math.random() < 0.5 ? 'warrior' : 'mage', guild: pick(GUILDS),
    level, xp: Math.floor(rand(0, XP_TABLE[level] * 0.8)), pos: new THREE.Vector3(), yaw: rand(0, 6.28), radius: 0.5, auras: [],
    state: 'town', goal: null, wait: 0, target: null, nextAttack: 0, cast: null, dead: false, attackStart: -10, kills: 0, killGoal: randi(4, 9),
    faction: 'friendly', lastGreet: -200, lastPos: new THREE.Vector3(), stuckCheck: 0, detourUntil: 0, detourSign: 1, nextScan: 0,
    helpCd: 0, helping: null, huntArea: null, idleUntil: 0, speed: 0, route: [], routeGoal: null,
  };
  botStats(b); b.hp = b.maxHp;
  b.skill = rand(0.2, 0.9); // how well it reads a telegraph: 0.2 mashes buttons, 0.9 parries on the beat
  initActor(b);
  b.pos.set(start.x, heightAt(start.x, start.z), start.z);
  b.lastPos.copy(b.pos);
  b.look = botLook(b);
  b.weapon = b.look.weapon;
  G.bots.push(b); addUnit(b);
  return b;
}

export function spawnBots() {
  for (let i = 0; i < BOT_COUNT; i++) {
    const lvl = Math.min(MAX_LEVEL, Math.max(1, Math.round(rand(0.5, 9.5))));
    const b = createBot(lvl, { x: 0, z: 0 });
    if (Math.random() < 0.35) {
      const p = hubPoint(b); b.pos.set(p.x, heightAt(p.x, p.z), p.z); b.state = 'town'; b.idleUntil = G.t + rand(2, 20);
    } else {
      b.huntArea = pick(huntGroups(b)); const p = pointIn(b.huntArea);
      b.pos.set(p.x, heightAt(p.x, p.z), p.z); b.state = 'hunt';
    }
    b.lastPos.copy(b.pos);
  }
  nextGeneral = G.t + rand(8, 20);
}

// ---------------- movement ----------------
function moveTo(b, gx, gz, dt, sp, stop = 1) {
  // follow city streets / go around the walls when needed
  if (!b.routeGoal || Math.hypot(b.routeGoal.x - gx, b.routeGoal.z - gz) > 3) { b.route = cityRoute(b.pos.x, b.pos.z, gx, gz); b.routeGoal = { x: gx, z: gz }; }
  while (b.route.length && Math.hypot(b.route[0].x - b.pos.x, b.route[0].z - b.pos.z) < 2) b.route.shift();
  if (b.route.length && Math.hypot(gx - b.pos.x, gz - b.pos.z) > 4) { stepToward(b, b.route[0].x, b.route[0].z, dt, sp, 0.5); return true; }
  return stepToward(b, gx, gz, dt, sp, stop);
}
function stepToward(b, gx, gz, dt, sp, stop) {
  const dx = gx - b.pos.x, dz = gz - b.pos.z, d = Math.hypot(dx, dz);
  if (d <= stop) return false;
  let ang = Math.atan2(dx, dz);
  if (b.detourUntil > G.t) ang += b.detourSign * 1.3;
  const s = Math.min(d - stop * 0.5, sp * dt);
  b.pos.x += Math.sin(ang) * s; b.pos.z += Math.cos(ang) * s;
  collide(b.pos, b.radius);
  b.yaw = turnTo(b.yaw, ang, dt * 8);
  b.speed = s / Math.max(dt, 1e-4); // what it actually covers, so the legs match the ground
  if (G.t > b.stuckCheck) {
    if (dist2d(b.pos, b.lastPos) < 1.2) { b.detourUntil = G.t + rand(1, 2); b.detourSign = Math.random() < 0.5 ? -1 : 1; }
    b.lastPos.copy(b.pos); b.stuckCheck = G.t + 1.5;
  }
  return true;
}

// ---------------- combat ----------------
/**
 * Send a bot to a world event (sim/worldevents.js). duty: { focus() -> {x, z}, foes() -> [mobs], done() -> bool }.
 * It goes there, fights the event's foes (even ones already in a fight), and stays until it's over.
 */
export function callBot(b, duty) {
  if (b.dead || b.state === 'fight' || b.event) return false;
  b.event = duty; b.state = 'event'; b.goal = null; b.evOff = [rand(-6, 6), rand(-6, 6)];
  return true;
}

function attackerOf(b) { return G.mobs.find(m => !m.dead && m.state === 'combat' && m.target === b); }

function startFight(b, m) {
  b.state = 'fight'; b.target = m; b.cast = null;
  // when rescuing the real player, the kill (and loot) stays theirs
  if (b.helping === m && !m.tapper && b.helpFor) { m.tapper = b.helpFor; m.tapped = true; }
  if (b.nextAttack < G.t) b.nextAttack = G.t + 0.3;
}

function endFight(b) {
  const m = b.target;
  b.target = null; b.cast = null;
  if (b.helping) {
    if (m && m.dead) later(rand(1, 2.5), () => say(b, pick(['np', 'there you go', 'close one!', 'np, good luck!'])));
    b.helping = null;
  }
  if (m && m.dead && m.tapper === b) { b.state = 'loot'; b.wait = G.t + rand(1.2, 2.5); }
  else b.state = b.event ? 'event' : 'hunt';
}

function fight(b, dt) {
  const m = b.target;
  if (!m || m.dead || m.state === 'evade') return endFight(b);
  // don't steal: drop mobs tagged by someone else unless they're attacking us or we're helping
  if (m.tapper && m.tapper !== b && m.target !== b && b.helping !== m && !m.temp) return endFight(b);
  const d = dist2d(b.pos, m.pos) - (m.radius || 0.6) - b.radius, toM = Math.atan2(m.pos.x - b.pos.x, m.pos.z - b.pos.z);
  const winding = m.ai && m.ai.phase === 'windup' && m.ai.target === b;
  if (b.act && b.act.kind === 'dodge') return;
  if (b.cls === 'warrior') {
    // close in, swing when it's in reach and not about to hit us (unless we're bold enough to trade)
    if (d > 1.6) { if (!b.blocking) moveTo(b, m.pos.x, m.pos.z, dt, 7, (m.radius || 0.6) + 1.4); return; }
    b.yaw = turnTo(b.yaw, toM, dt * 12);
    if (b.blocking) return;
    const aim = { yaw: toM };
    if (G.t >= b.nextAttack && (!winding || Math.random() > b.skill)) {
      b.nextAttack = G.t + rand(0.05, 0.35) + (1 - b.skill) * 0.4;
      if ((staggered(m) || m.guarding) && Math.random() < 0.6) pressHeavy(b, aim); else pressLight(b, aim);
    }
  } else {
    // keep 9-14 m away and cast; back off when it closes in
    const aimPt = m.pos.clone(); aimPt.y += 1.0;
    const lead = m.moveSpeed ? 0.25 : 0; aimPt.x += Math.sin(m.yaw) * m.moveSpeed * lead; aimPt.z += Math.cos(m.yaw) * m.moveSpeed * lead;
    const aim = { yaw: toM, point: aimPt };
    if (d > 16) { moveTo(b, m.pos.x, m.pos.z, dt, 7, 12); return; }
    if (d < 6 && !b.act) { stepAway(b, toM + Math.PI + (b.id.length % 2 ? 0.5 : -0.5), dt, 6); return; }
    b.yaw = turnTo(b.yaw, toM, dt * 12);
    const a = b.act;
    if (a && a.kind === 'cast') { if (G.t - a.t0 > (b.chargeFor || 0.35)) releaseLight(b, aim); return; }
    if (!a && G.t >= b.nextAttack) {
      b.nextAttack = G.t + rand(0.3, 0.8);
      if (Math.random() < 0.25) pressHeavy(b, aim);
      else { b.chargeFor = Math.random() < 0.4 ? rand(0.8, 1.3) : rand(0.3, 0.45); pressLight(b, aim); }
    }
  }
}
function stepAway(b, yaw, dt, sp) {
  b.pos.x += Math.sin(yaw) * sp * dt; b.pos.z += Math.cos(yaw) * sp * dt; collide(b.pos, b.radius); b.speed = sp; b.yaw = turnTo(b.yaw, yaw + Math.PI, dt * 8);
}
/** Read the telegraphs of anything about to hit this bot: parry, block or dodge, as well as it can. */
function react(b) {
  if (b.dead || staggered(b)) return;
  let threat = null;
  for (const m of G.mobs) if (!m.dead && m.ai && m.ai.phase === 'windup' && m.ai.target === b) { const left = (m.ai.wu ?? m.ai.move.windup) - (G.t - m.ai.t0); if (!threat || left < threat.left) threat = { m, left, mv: m.ai.move }; }
  if (!threat) { if (b.blocking && G.t > (b.blockUntil || 0)) setBlock(b, false); return; }
  const { m, left, mv } = threat;
  if (b.readMove === m.ai.t0) return; // decided already
  // a reaction time; then a decision, as good as its skill
  const reactAt = 0.12 + (1 - b.skill) * 0.25;
  if (left > reactAt + 0.25 && left > 0.2) return;
  b.readMove = m.ai.t0;
  if (Math.random() > b.skill * 0.9) return; // didn't see it coming
  const canBlock = mv.block !== false && !mv.guardBreak && (b.cls === 'warrior' || Math.random() < 0.4);
  if (canBlock && Math.random() < 0.75) {
    // raise the block late enough to parry, if it's good
    const late = Math.random() < b.skill ? Math.max(0, left - 0.15) : 0;
    after(late, () => { if (!b.dead) { setBlock(b, true); b.blockUntil = G.t + 0.5; } });
  } else {
    const side = Math.atan2(b.pos.x - m.pos.x, b.pos.z - m.pos.z) + (Math.random() < 0.5 ? 1.4 : -1.4);
    after(Math.max(0, left - 0.18), () => { if (!b.dead) pressDodge(b, side); });
  }
}

function findPrey(b) {
  const cands = [];
  for (const m of G.mobs) {
    if (m.dead || m.state !== 'idle' || m.tapper || m.def.boss) continue;
    if (m.level > b.level + 1 || m.level < b.level - 3) continue;
    const d = dist2d(m.pos, b.pos);
    if (d > 45) continue;
    if (G.players.some(p => p._ctx?.target === m || p === G.player && G.target === m) || playerDist(m.pos) < 14) continue; // leave the real players' mobs alone
    cands.push([d, m]);
  }
  cands.sort((a, c) => a[0] - c[0]);
  return cands.length ? cands[0][1] : null;
}

function gainXP(b, n) {
  if (b.level >= MAX_LEVEL) return;
  b.xp += n;
  while (b.level < MAX_LEVEL && b.xp >= XP_TABLE[b.level]) {
    b.xp -= XP_TABLE[b.level]; b.level++;
    botStats(b); b.hp = b.maxHp;
    pillarEffect(b.pos, 0xffd84a, b);
    if (Math.random() < 0.6) {
      general(b, pick(['ding!', `ding ${b.level}`, `DING ${b.level}!`, `finally ${b.level}`]));
      const others = G.bots.filter(o => o !== b && !o.dead);
      for (let i = 0; i < randi(0, 2); i++) { const o = pick(others); if (o) later(rand(1.5, 5), () => general(o, pick(DING_REPLIES))); }
    }
  }
}

export function botKill(b, m) {
  if (b.dead) return;
  b.kills++;
  const diff = m.level - b.level;
  gainXP(b, Math.round((40 + m.level * 9) * Math.max(0.2, 1 + diff * 0.1) * (m.def.elite ? 3 : 1) * 0.5));
}

export function botDied(b) {
  b.dead = true; b.hp = 0; b.cast = null; b.target = null; b.helping = null; b.state = 'dead';
  b.hideAt = G.t + 12; b.reviveAt = G.t + rand(25, 40);
  for (const m of G.mobs) if (m.target === b && m.state === 'combat') startEvade(m);
  const witness = G.bots.find(o => o !== b && !o.dead && dist2d(o.pos, b.pos) < 30);
  if (near(b, 40)) {
    if (witness) later(rand(1, 2.5), () => say(witness, pick(['rip', 'oof', `rip ${b.name}`, 'F'])));
  } else if (Math.random() < 0.15) later(rand(5, 15), () => general(b, draw(DEATH_LINES)));
}

// a max-level character logs off and a fresh one starts in Ashford
function retire(b) {
  G.bots.splice(G.bots.indexOf(b), 1);
  removeUnit(b);
  const nb = createBot(randi(1, 2), { x: 0, z: 0 });
  const p = hubPoint(nb); nb.pos.set(p.x, heightAt(p.x, p.z), p.z); nb.lastPos.copy(nb.pos); nb.idleUntil = G.t + rand(5, 20);
}

function revive(b) {
  b.dead = false; b.hp = Math.round(b.maxHp * 0.6); b.auras = []; b.event = null;
  const x = GRAVEYARD[0] + rand(-3, 3), z = GRAVEYARD[1] + rand(-2, 2);
  b.pos.set(x, heightAt(x, z), z); b.lastPos.copy(b.pos);
  b.hidden = false;
  b.state = 'rest'; b.goal = null; b.kills = 0;
}

// ---------------- per-bot update ----------------
function updateBot(b, dt) {
  const p = nearestPlayer(b.pos) || G.players[0];
  b.speed = 0;
  if (b.dead) {
    if (G.t > b.hideAt && !b.hidden) b.hidden = true;
    if (G.t > b.reviveAt) revive(b);
    return;
  }
  tickAuras(b);
  if (b.dead) return;
  updateActor(b, dt); applyKnock(b, dt); react(b);

  if (b.state !== 'fight') {
    const att = attackerOf(b);
    if (att) startFight(b, att);
  }
  // lend a hand to the real player when they're in trouble
  if (p && b.state !== 'fight' && G.t > b.helpCd && near(b, 35) && !p.dead && p.inCombat) {
    b.helpCd = G.t + 2;
    if (p.hp < p.maxHp * 0.4 && Math.random() < 0.4) {
      const att = G.mobs.find(m => !m.dead && m.state === 'combat' && m.target === p);
      if (att && att.level <= b.level + 3) {
        b.helping = att; b.helpFor = p; startFight(b, att);
        say(b, pick(['hang on!', 'I got you', 'incoming!', 'helping!', 'need a hand?']));
      }
    }
  }

  switch (b.state) {
    case 'town': {
      if (!b.goal) b.goal = hubPoint(b);
      if (!moveTo(b, b.goal.x, b.goal.z, dt, 6.5, 0.8)) {
        if (!b.idleUntil || b.idleUntil < G.t - 100) b.idleUntil = G.t + rand(4, 18);
        if (insideCity(b.pos.x, b.pos.z) && Math.random() < dt * 0.04 && near(b, 40)) {
          if (Math.random() < 0.3) emote(b, pick(['dances.', 'cheers!', 'sits down on the fountain edge.', 'waves at the guards.']));
          else say(b, pick(['wts linen, cheap', 'LF1M quarry, need healer... wait, no healers lol', 'anyone know where the Archmage is?', 'this city is huge', 'brb, buying bread', 'the bard only knows four songs', 'who wants to duel?', 'lfg Fennic?']));
        }
        if (G.t > b.idleUntil) {
          b.idleUntil = 0;
          if (b.level >= MAX_LEVEL && Math.random() < 0.3 && !near(b, 30)) { retire(b); return; }
          if (Math.random() < 0.3) b.goal = hubPoint(b);
          else { b.huntArea = pick(huntGroups(b)); b.goal = pointIn(b.huntArea); b.state = 'travel'; }
        }
      }
      break;
    }
    case 'travel':
      if (!moveTo(b, b.goal.x, b.goal.z, dt, 7, 2)) { b.state = 'hunt'; b.goal = null; b.huntStart = G.t; }
      break;
    case 'hunt': {
      if (b.hp < b.maxHp * 0.5) { b.state = 'rest'; break; }
      if (b.kills >= b.killGoal) { b.kills = 0; b.killGoal = randi(4, 9); b.state = 'town'; b.goal = hubPoint(b); break; }
      if (G.t > b.nextScan) {
        b.nextScan = G.t + rand(0.5, 1.2);
        const m = findPrey(b);
        if (m) { startFight(b, m); break; }
      }
      if (!b.huntArea) b.huntArea = pick(huntGroups(b));
      if (!b.goal || !moveTo(b, b.goal.x, b.goal.z, dt, 4, 1)) {
        if (!b.goal || Math.random() < dt * 0.5) b.goal = pointIn(b.huntArea);
      }
      break;
    }
    case 'event': {
      const ev = b.event;
      if (!ev || ev.done()) { b.event = null; b.state = 'town'; b.goal = hubPoint(b); break; }
      if (b.hp < b.maxHp * 0.6) b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.03 * dt); // bandage between fights
      if (G.t > b.nextScan) {
        b.nextScan = G.t + rand(0.4, 0.9);
        let best = null, bd = 45;
        for (const m of ev.foes()) if (!m.dead && m.state !== 'evade') { const d = dist2d(m.pos, b.pos); if (d < bd) { bd = d; best = m; } }
        if (best) { startFight(b, best); break; }
      }
      // keep to a place of their own around the focus; walking an escort along, match its pace
      const c = ev.focus(), pace = ev.pace ? ev.pace() : 0, h = ev.heading ? ev.heading() : null;
      let ox = b.evOff[0], oz = b.evOff[1];
      if (h != null) { const side = b.evOff[0] > 0 ? 2.6 : -2.6, back = -1.5 - Math.abs(b.evOff[1]) * 0.4; ox = Math.cos(h) * side + Math.sin(h) * back; oz = -Math.sin(h) * side + Math.cos(h) * back; }
      const gx = c.x + ox, gz = c.z + oz, d = Math.hypot(gx - b.pos.x, gz - b.pos.z);
      if (pace > 0) moveTo(b, gx, gz, dt, d > 6 ? 7 : d > 1.5 ? pace * 1.3 : pace, 0.4);
      else moveTo(b, gx, gz, dt, 7, 2.5);
      break;
    }
    case 'fight': fight(b, dt); break;
    case 'loot':
      if (G.t > b.wait) b.state = b.event ? 'event' : b.hp < b.maxHp * 0.5 ? 'rest' : 'hunt';
      break;
    case 'rest':
      b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.06 * dt);
      if (b.hp >= b.maxHp) b.state = b.huntArea && Math.random() < 0.7 ? 'hunt' : 'town';
      break;
  }
  b.hp = Math.min(b.maxHp, b.hp + (b.state !== 'fight' ? b.maxHp * 0.004 * dt : 0));

  // greet the player
  if (near(b, 7) && G.t - b.lastGreet > 120 && b.state !== 'fight' && Math.random() < dt * 0.3) {
    b.lastGreet = G.t;
    if (Math.random() < 0.5) emote(b, 'waves at you.'); else say(b, pick(['hi!', 'o/', 'hey', 'hello there', 'heya']));
  }

  // vertical / water
  const ground = heightAt(b.pos.x, b.pos.z);
  b.pos.y = isWater(b.pos.x, b.pos.z) && ground < WATER_Y - 1.4 ? WATER_Y - 1.35 : ground;
  b.moveSpeed = b.speed;
  b.sitting = b.state === 'rest' || b.state === 'loot';
}

export function updateBots(dt) {
  for (const b of G.bots.slice()) updateBot(b, dt);
  if (G.t > nextGeneral && G.bots.length) {
    nextGeneral = G.t + rand(25, 70);
    const [q, a] = draw(CHATTER);
    const asker = pick(G.bots);
    general(asker, q);
    if (a) { const ans = pick(G.bots.filter(o => o !== asker)); if (ans) later(rand(3, 9), () => general(ans, a)); }
  }
  // the occasional whisper
  if (G.t > (G.nextWhisper ?? 180) && G.bots.length) {
    G.nextWhisper = G.t + rand(240, 420);
    const b = pick(G.bots);
    emit('chat', `[${b.name}] whispers: ${pick(['hey, want to duo the quarry later?', 'nice gear :)', 'do you know where Mira is?', 'thanks for not stealing my wolves earlier lol'])}`, 'whisper');
  }
}

// ---------------- reactions to the real player ----------------
export function onPlayerLevel(level) {
  const nearby = G.bots.filter(b => !b.dead && near(b, 30));
  for (const b of nearby) if (Math.random() < 0.6) later(rand(0.8, 3), () => say(b, pick(DING_REPLIES)));
  if (level >= 5 && Math.random() < 0.3 && G.bots.length) later(rand(2, 6), () => general(pick(G.bots), pick(DING_REPLIES)));
}
export function onPlayerDeath() {
  const b = G.bots.find(o => !o.dead && near(o, 30));
  if (b) later(rand(1, 2.5), () => say(b, pick(['rip', 'oof', 'ouch', 'rip :(', 'that looked painful'])));
}

const EMOTES = { wave: 'wave', dance: 'burst into dance', cheer: 'cheer', bow: 'bow', laugh: 'laugh', thank: 'thank' };
export function onPlayerChat(text) {
  if (G.remote && !G.predicting) return G.remote('onPlayerChat', [...arguments]); // (multiplayer: the server does it)
  const p = G.player;
  const t = text.trim(); if (!t) return;
  if (t.startsWith('/')) {
    const [cmd, ...rest] = t.slice(1).split(' ');
    const c = cmd.toLowerCase();
    if (c === 'g' || c === '1' || c === 'general') {
      const msg = rest.join(' '); if (!msg) return;
      emit('chat', `[1. General] [${p.name}]: ${msg}`, 'general');
      const b = pick(G.bots.filter(o => !o.dead));
      if (b && Math.random() < 0.6) later(rand(3, 8), () => general(b, replyTo(msg) || pick(['lol', 'true', 'same', 'nice'])));
      return;
    }
    if (EMOTES[c]) {
      const tgt = G.target && G.target !== p ? G.target : null;
      emit('chat', `You ${EMOTES[c]}${tgt && c !== 'dance' ? (c === 'wave' || c === 'bow' || c === 'cheer' || c === 'laugh' ? ' at ' : ' ') + tgt.name : ''}.`, 'emote');
      const responders = G.bots.filter(b => !b.dead && near(b, 15));
      for (const b of responders) if (b === tgt || Math.random() < 0.3) later(rand(0.8, 2), () => emote(b, c === 'dance' ? 'joins the dance!' : c === 'thank' ? 'nods.' : `${EMOTES[c] === 'wave' ? 'waves' : EMOTES[c] + 's'} at you.`));
      return;
    }
    emit('chat', 'Try /wave, /dance, /cheer, /bow, /laugh, /thank, or /g <message> for General chat.', 'sys');
    return;
  }
  emit('chat', `[${p.name}] says: ${t}`, 'say');
  emit('bubble', p, t);
  const listeners = G.bots.filter(b => !b.dead && near(b, 25)).sort((a, c) => dist2d(a.pos, p.pos) - dist2d(c.pos, p.pos)).slice(0, 2);
  listeners.forEach((b, i) => {
    const r = replyTo(t, b);
    if (r && (i === 0 || Math.random() < 0.4)) later(rand(1, 3) + i, () => say(b, r));
  });
}
function replyTo(t, b) {
  const s = t.toLowerCase();
  if (/\b(hi|hello|hey|yo|sup|hiya|greetings)\b/.test(s)) return pick(['hey!', 'o/', 'hi :)', 'hello!', 'heya']);
  if (/\b(help|halp)\b/.test(s)) {
    if (b && G.player.inCombat) { const att = G.mobs.find(m => !m.dead && m.state === 'combat' && m.target === G.player); if (att) { b.helping = att; b.helpFor = G.player; startFight(b, att); } return 'omw!'; }
    return pick(['what do you need?', 'check your quest log (L), objectives are on the right too']);
  }
  if (/\b(where|how)\b/.test(s)) return pick(['open your map with M', 'quest givers have a yellow ! over their heads', 'ask the Marshal by the well']);
  if (/\b(lol|haha|lmao|rofl)\b/.test(s)) return pick(['lol', 'haha', ':D']);
  if (/\b(thanks|thank you|ty|thx)\b/.test(s)) return pick(['np!', 'anytime', 'yw']);
  if (/\b(group|party|inv|duo)\b/.test(s)) return pick(['sorry, soloing for now', 'maybe later!', 'sure, once I finish this quest']);
  if (/\b(bye|cya|later)\b/.test(s)) return pick(['cya!', 'bye o/', 'take care']);
  if (/\?$/.test(s)) return pick(['no idea, sorry', 'hmm not sure', 'good question']);
  return Math.random() < 0.35 ? pick(['nice', 'true', 'mhm', 'lol', ':)']) : null;
}

export function interactBot(b) {
  if (G.remote && !G.predicting) return G.remote('interactBot', [...arguments]); // (multiplayer: the server does it)
  const p = G.player;
  if (dist2d(b.pos, p.pos) > 12) return;
  emit('chat', `You wave at ${b.name}.`, 'emote');
  later(rand(0.6, 1.6), () => { if (Math.random() < 0.5) emote(b, 'waves at you.'); else say(b, pick(['hey!', 'o/', 'hi there', "what's up?"])); });
}
