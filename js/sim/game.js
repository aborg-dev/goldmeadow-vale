// Core gameplay: units, player, combat, mob AI, abilities, quests, loot, inventory, saving.
// Pure simulation: no rendering, DOM or audio. Everything the player should see or hear goes out
// through emit() (see events.js) and is presented by js/view.js.
import * as THREE from 'three';
import {
  CLASSES, ABILITIES, ITEMS, MOBS, SPAWNS, OBJECT_SPAWNS, NPCS, QUESTS, QUEST_DROPS, GREEN_POOL,
  XP_TABLE, MAX_LEVEL, SLOTS, GRAVEYARD, START_POS, LANDMARKS, TRADE_DROPS,
} from './data.js';
import { moneyText } from './data.js';
import { spawnNodes, updateNodes, startGather, finishGather, canGather, finishCraft } from './crafting.js';
import { spawnCity, updateCity } from './city.js';
import './shops.js'; // adds the shopkeepers to NPCS
import { heightAt, surfaceAt, collide, isWater, WATER_Y, LAKE } from './terrain.js';
import { emit } from './events.js';
import { spawnBots, updateBots, botDied, botKill, onPlayerLevel, onPlayerDeath } from './bots.js';
import { updateWorldEvents } from './worldevents.js';
import { initActor, updateActor, pressLight, releaseLight, pressHeavy, setBlock, pressDodge, useSkill, SKILLS, applyKnock, updateShots, runCombatTimers, staggered } from './combat.js';
import { mobCombat, initAI, runAITimers } from './mobai.js';

export const SAVE_KEY = 'goldmeadow_save_v1';

/** Seconds in a full day (sunrise ~0.25, sunset ~0.75 of the day). */
export const DAY_LENGTH = 1200;
export const G = {
  t: 0, dayTime: 0.33, units: [], mobs: [], npcs: [], bots: [], objects: [], nodes: [], citizens: [], projectiles: [],
  players: [], // everyone playing: one in single-player; several on a server (G.player is then whoever is being handled)
  player: null, target: null, loot: null,
  server: false, // true in the multiplayer server (server/server.mjs)
  // a multiplayer client (js/net/client.js): remote(name, args) sends a player action to the server
  // instead of doing it here, and while predicting (moving its own player ahead of the server) nothing
  // that changes anyone else (damage, auras, loot) happens locally
  remote: null, predicting: false,
};
/** On a multiplayer client, true if this action should go to the server instead (and it's been sent). */
const viaServer = (name, args) => { if (!G.remote || G.predicting) return false; G.remote(name, [...args]); return true; };

// ---------------- several players (multiplayer) ----------------
// Most of the rules are written for "the player" (G.player): their bag, quests, target, open loot.
// With several players, the server handles each in turn by making them G.player for a while; a player's
// own view state (their target, open loot, waypoint...) is kept on them in between.
const PER_PLAYER = ['target', 'targetUntil', 'loot', 'hovered', 'npcOpen', 'waypoint'];
const NOBODY = {};
/** Run fn with p as "the player" (and their own target, open loot...), then put everything back. */
export function asPlayer(p, fn) {
  if (!p || G.player === p) return fn();
  const prev = G.player, held = prev ? (prev._ctx ||= {}) : NOBODY, mine = (p._ctx ||= {});
  for (const k of PER_PLAYER) { held[k] = G[k]; G[k] = mine[k] ?? null; }
  G.player = p;
  try { return fn(); } finally {
    for (const k of PER_PLAYER) { mine[k] = G[k]; G[k] = held[k] ?? null; }
    G.player = prev;
  }
}
/** The nearest living player to a point (within maxD), or null. */
export function nearestPlayer(pos, maxD = Infinity) {
  let best = null, bd = maxD;
  for (const p of G.players) { if (p.dead) continue; const d = dist2d(p.pos, pos); if (d < bd) { bd = d; best = p; } }
  return best;
}
/** Distance from a point to the nearest player (dead or alive). */
export function playerDist(pos) {
  let bd = Infinity;
  for (const p of G.players) { const d = dist2d(p.pos, pos); if (d < bd) bd = d; }
  return bd;
}
export const nextUid = () => uid++;

let uid = 1;
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
export const dist2d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function err(msg) { emit('error', msg); }

// ---------------- timers (simulation time, so they pause and run headless like everything else) ----------------
const timers = [];
/** Run fn after `sec` seconds of game time. */
export function after(sec, fn) { timers.push({ t: G.t + sec, fn }); }
function runTimers() {
  for (let i = timers.length - 1; i >= 0; i--) if (G.t >= timers[i].t) { const f = timers[i].fn; timers.splice(i, 1); f(); }
}

// ---------------- melee sound: what's swung, at what ----------------
const WEAPON_SOUND = { sword: 'blade', dagger: 'dagger', axe: 'axe', club: 'blunt', hammer: 'blunt', pick: 'blunt', staff: 'staff' };
/** The kind of weapon a unit strikes with, for picking its swing and impact sounds. */
export function weaponOf(u) {
  if (!u) return 'fist';
  if (u.kind === 'player') {
    const it = ITEMS[u.equip.weapon];
    return it ? (WEAPON_SOUND[it.icon.split(':')[0]] || 'blade') : 'fist';
  }
  if (u.kind === 'bot') return u.cls === 'mage' ? 'staff' : WEAPON_SOUND[u.weapon] || 'blade';
  const d = u.def || {};
  if (d.model === 'wolf' || d.model === 'rat') return 'bite';
  if (d.model === 'boar') return 'gore';
  if (d.model === 'crab') return 'pincer';
  return WEAPON_SOUND[d.weapon] || 'fist';
}
const HEAVY_ARMOR = ['vanguard_plate', 'iron_cuirass'];
/** What a unit's body sounds like when struck. */
export function materialOf(u) {
  if (!u) return 'flesh';
  if (u.kind === 'player') return u.cls === 'mage' ? 'cloth' : HEAVY_ARMOR.includes(u.equip.chest) ? 'plate' : 'mail';
  if (u.kind === 'bot') return u.cls === 'mage' ? 'cloth' : u.level >= 7 ? 'plate' : 'mail';
  const d = u.def || {};
  if (d.dummy || u.kind === 'escort') return 'straw'; // (the escort's cart: wood and sacks)
  if (d.model === 'crab') return 'shell';
  if (d.beast) return 'flesh';
  if (u.type === 'enforcer' || u.type === 'grizzik') return 'mail';
  return 'leather';
}
/**
 * A melee swing landed (or missed). outcome: hit | crit | miss | parry; style: normal | heavy |
 * rend | execute | charge. The view plays the matching weapon-on-armour sound.
 */
export function strike(src, tgt, outcome = 'hit', style = 'normal') { emit('strike', src, tgt, outcome, style); }

// ======================================================================
// Units
// ======================================================================
/** Put a unit (or world object) into the world and announce it, so the view can give it a model. */
export function addUnit(u) {
  G.units.push(u);
  emit('spawn', u);
  return u;
}
export function removeUnit(u) {
  const i = G.units.indexOf(u); if (i >= 0) G.units.splice(i, 1);
  if (G.target === u) setTarget(null);
  emit('despawn', u);
}

export function baseUnit(o) {
  return Object.assign({
    id: uid++, auras: [], dead: false, hidden: false, yaw: 0, radius: 0.6, attackStart: -10, cast: null,
    pos: new THREE.Vector3(), moveSpeed: 0,
  }, o);
}

export function hasAura(u, key) { return u.auras.some(a => a[key]); }
export function slowFactor(u) { let f = 1; for (const a of u.auras) if (a.slow) f = Math.min(f, a.slow); return f; }

export function applyAura(u, a) {
  if (G.predicting) return;
  const old = u.auras.findIndex(x => x.id === a.id && (!a.src || x.src === a.src));
  if (old >= 0) u.auras.splice(old, 1);
  a.end = G.t + a.dur; if (a.tick) a.nextTick = G.t + a.tick;
  u.auras.push(a);
  if (u.kind === 'player') recalcStats(u);
}
export function removeAura(u, pred) {
  const before = u.auras.length;
  u.auras = u.auras.filter(a => !pred(a));
  if (before !== u.auras.length && u.kind === 'player') recalcStats(u);
}

export function tickAuras(u) {
  let changed = false;
  for (const a of u.auras.slice()) {
    if (a.tick) {
      while (G.t >= a.nextTick && a.nextTick <= a.end + 0.01) {
        a.nextTick += a.tick;
        if (a.dmg && !u.dead) dealDamage(a.src, u, a.dmg, { school: a.school || 'physical', noArmor: true, tickName: a.name, dot: true });
        if (a.heal && !u.dead) heal(u, a.heal, a.food);
        if (a.mana && u.kind === 'player') { u.res = Math.min(u.maxRes, u.res + a.mana); }
        if (u.dead) break;
      }
    }
    if (G.t >= a.end) { u.auras.splice(u.auras.indexOf(a), 1); changed = true; if (u.kind === 'player' && a.buff) asPlayer(u, () => emit('chat', `${a.name} fades from you.`, 'sys')); }
  }
  if (changed && u.kind === 'player') recalcStats(u);
}

export function heal(u, amt, quiet) {
  if (G.predicting) return;
  if (u.kind === 'player' && u !== G.player) return asPlayer(u, () => heal(u, amt, quiet));
  const before = u.hp;
  u.hp = Math.min(u.maxHp, u.hp + amt);
  if (!quiet && u.hp > before) emit('float', u, '+' + Math.round(u.hp - before), 'heal');
}

// ======================================================================
// Player
// ======================================================================
export function createPlayer(save, o = {}) {
  const cls = save.cls, C = CLASSES[cls];
  const p = baseUnit({
    kind: 'player', name: save.name, cls, level: save.level || 1, xp: save.xp || 0, money: save.money ?? 0,
    bag: save.bag || new Array(20).fill(null), equip: save.equip || { ...C.start }, quests: save.quests || {}, done: save.done || [],
    radius: 0.5, vy: 0, onGround: true, nextSwing: 0, autoAttack: false, gcdEnd: 0, cds: {}, lastManaSpend: -10,
    lastCombat: -100, potionCd: 0, swimming: false, inCombat: false, faction: 'friendly', title: save.title || null, prof: save.prof || {},
  });
  if (!save.bag) { addItemTo(p, 'bread', 5); if (cls === 'mage') addItemTo(p, 'water', 5); addItemTo(p, 'potion', 1); }
  if (!save.money) p.money = save.money ?? 0;
  if (o.id) p.id = o.id;
  if (!o.keep) G.player = p; // a server adds players without making them "the" player
  G.players.push(p);
  recalcStats(p);
  initActor(p);
  p.hp = save.hp ?? p.maxHp; p.res = save.res ?? (cls === 'mage' ? p.maxRes : 0);
  const pos = save.pos || START_POS;
  p.pos.set(pos[0], heightAt(pos[0], pos[1]), pos[1]);
  p.yaw = save.yaw ?? Math.PI;
  p.look = playerLook(p);
  addUnit(p);
  return p;
}

/** How the player looks: class colours tinted by the equipped gear. */
function playerLook(p) {
  const C = CLASSES[p.cls];
  const e = p.equip, mc = { ...C.model };
  const look = {
    skin: mc.skin, hair: mc.hair, shirt: mc.shirt, pants: mc.pants, weapon: mc.weapon, shield: p.cls === 'warrior' ? 0x6a4a2a : undefined,
  };
  // equipment tints the model
  const it = (s) => e[s] && ITEMS[e[s]];
  if (it('chest')) look.shirt = itemTint(e.chest, mc.shirt);
  if (it('legs')) look.pants = itemTint(e.legs, mc.pants);
  if (it('head')) { if (p.cls === 'warrior') look.helm = itemTint(e.head, 0x888888); else look.hat = itemTint(e.head, 0x553388); }
  if (p.cls === 'mage') look.robe = look.shirt;
  if (p.cls === 'warrior' && ['ringmail_vest', 'vanguard_plate'].includes(e.chest)) look.shoulders = 0x9a9a9a;
  if (e.chest === 'vanguard_plate') look.cape = 0x2a4f8a;
  if (e.chest === 'ember_robe') look.cape = 0x8a2a0a;
  const wtype = { grizzik_cleaver: 'axe', militia_axe: 'axe' }[e.weapon];
  if (wtype) look.weapon = wtype;
  return look;
}
function gearChanged(p) {
  recalcStats(p);
  p.look = playerLook(p);
  emit('look', p);
}
function itemTint(id, fallback) {
  const map = {
    recruit_tunic: 0x7a8c99, recruit_pants: 0x4b4033, apprentice_robe: 0x4a3f8a, apprentice_pants: 0x3a326e,
    ringmail_vest: 0x8a8f96, ashford_robe: 0x2a5a8a, tidewalker_legs: 0x4a6a7a, pearlweave_legs: 0x6a8aa0,
    miners_helm: 0xd4a017, lantern_hood: 0x6a3a8a, vanguard_plate: 0xb0b6c0, ember_robe: 0xa0301a,
    reinforced_vest: 0x6a4a2a, patchwork_legs: 0x6a5a3a, brigand_hood: 0x8a1a1a, padded_cap: 0x8a7a5a, grizzik_goggles: 0x5a5a3a,
  };
  return map[id] ?? fallback;
}

export function recalcStats(p = G.player) {
  const C = CLASSES[p.cls], L = p.level;
  const s = { str: C.base.str + C.per.str * (L - 1), sta: C.base.sta + C.per.sta * (L - 1), int: C.base.int + C.per.int * (L - 1), armor: 0 };
  for (const slot of SLOTS) {
    const it = ITEMS[p.equip[slot]]; if (!it) continue;
    s.armor += it.armor || 0;
    for (const k in it.stats || {}) s[k] += it.stats[k];
  }
  for (const a of p.auras) for (const k in a.stats || {}) s[k] += a.stats[k];
  s.str = Math.floor(s.str); s.sta = Math.floor(s.sta); s.int = Math.floor(s.int);
  s.ap = s.str * 2 + p.auras.reduce((a, x) => a + (x.ap || 0), 0);
  s.sp = Math.floor(s.int * 0.6);
  const w = ITEMS[p.equip.weapon];
  s.wpn = w ? w.wpn : [1, 2, 2.0];
  s.crit = 0.05 + (p.cls === 'mage' ? s.int * 0.0006 : s.str * 0.0006);
  s.maxHp = Math.floor(30 + s.sta * 5 + L * 10);
  const oldMax = p.maxHp;
  p.stats = s; p.maxHp = s.maxHp;
  if (oldMax && p.hp > p.maxHp) p.hp = p.maxHp;
  p.maxRes = p.cls === 'mage' ? Math.floor(s.int * 10 + L * 12) : 80 + 4 * L; // the warrior's bar is stamina
  if (p.res > p.maxRes) p.res = p.maxRes;
  p.maxStam = 80 + 4 * p.level; if (p.stam == null || p.stam > p.maxStam) p.stam = p.maxStam;
}

export function weaponDamage(p) {
  const [mn, mx, sp] = p.stats.wpn;
  return rand(mn, mx) + p.stats.ap / 14 * sp;
}

export function costOf(id, p = G.player) {
  const ab = ABILITIES[id], L = p.level;
  if (ab.cost === 'fb') return Math.round(7 + 1.5 * L); // a quick bolt (a charged one costs up to twice as much)
  if (ab.cost === 'fs') return 10 + Math.round(2.5 * L);
  if (ab.cost === 'pyro') return 90 + L * 5;
  return ab.cost || 0;
}

export function inMeleeRange(a, b) { return dist2d(a.pos, b.pos) <= 2.6 + (b.radius || 0.5) + (a.radius || 0.5) * 0.3; }

function faceTarget(u, t) { u.yaw = Math.atan2(t.pos.x - u.pos.x, t.pos.z - u.pos.z); }
function facingDiff(u, t) {
  const a = Math.atan2(t.pos.x - u.pos.x, t.pos.z - u.pos.z);
  let d = a - u.yaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return Math.abs(d);
}

export function isHostile(u) { return u && u.kind === 'mob'; }

export function setTarget(u) {
  if (u) G.targetUntil = G.t + 6; // the target frame holds a while, then clears (see updatePlayer)
  if (G.target === u) return;
  G.target = u;
  if ((!u || u.kind !== 'mob' || u.dead) && G.player) G.player.autoAttack = false;
  emit('refresh', 'target');
}

export function startAutoAttack() {
  const p = G.player, t = G.target;
  if (!t || !isHostile(t) || t.dead) return;
  if (t.state === 'evade') return;
  p.autoAttack = true;
}

// ---------------- ability usage ----------------
export function useAbility(id) {
  if (viaServer('useAbility', arguments)) return;
  const p = G.player;
  if (!p || p.dead) return;
  const ab = ABILITIES[id];
  if (!ab) return;
  if (p.level < ab.level) return err(`Requires level ${ab.level}`);
  if (SKILLS[id]) return useSkill(p, id, p.aim); // action combat: aimed skills (sim/combat.js)
  if (p.cast) return err('Another action is in progress');
  if (G.t < p.gcdEnd) return err('Ability is not ready yet');
  if ((p.cds[id] || 0) > G.t) return err('Ability is not ready yet');
  const cost = costOf(id);
  if (p.res < cost) return err(p.cls === 'mage' ? 'Not enough mana' : 'Not enough rage');
  let t = null;
  if (!ab.selfCast && ab.range !== 0) {
    t = G.target;
    if (!t || !isHostile(t)) return err('You have no target');
    if (t.dead) return err('Your target is dead');
    if (t.state === 'evade') return err('Target is evading');
    const d = dist2d(p.pos, t.pos);
    if (ab.range === 'melee') { if (!inMeleeRange(p, t)) return err('Out of range'); }
    else if (d > ab.range) return err('Out of range');
    if (ab.minRange && d < ab.minRange) return err('Target too close');
    if (ab.noCombat && p.inCombat) return err("Can't do that while in combat");
    if (id === 'execute' && t.hp / t.maxHp > 0.2) return err('Target must be below 20% health');
    faceTarget(p, t);
  }
  if (ab.cast > 0) {
    if (p.moving) return err("Can't do that while moving");
    p.cast = { id, name: ab.name, start: G.t, end: G.t + ab.cast, target: t, pos: p.pos.clone() };
    p.gcdEnd = G.t + 1.5;
    emit('castbar', p.cast);
    emit('sound', 'cast', { dur: ab.cast, school: ab.school });
    return;
  }
  performAbility(id, t);
}

function spend(p, cost) {
  if (!cost) return;
  p.res = Math.max(0, p.res - cost);
  if (p.cls === 'mage') p.lastManaSpend = G.t;
}

function performAbility(id, t) {
  const p = G.player, ab = ABILITIES[id], L = p.level;
  const cost = costOf(id);
  if (p.res < cost) return err(p.cls === 'mage' ? 'Not enough mana' : 'Not enough rage');
  spend(p, cost);
  if (!ab.offGcd) p.gcdEnd = Math.max(p.gcdEnd, G.t + 1.5);
  if (ab.cd) p.cds[id] = G.t + ab.cd;
  const sp = p.stats.sp;
  const crit = () => Math.random() < p.stats.crit;
  switch (id) {
    case 'strike': meleeAbility(p, t, weaponDamage(p) + 12 + L * 3, 'Strike'); break;
    case 'rend': {
      engage(t, p);
      applyAura(t, { id: 'rend', name: 'Rend', icon: 'blood:#d22', debuff: true, dur: 12, tick: 3, dmg: (30 + L * 6) / 4, src: p, school: 'physical' });
      p.attackStart = G.t; strike(p, t, 'hit', 'rend'); startAutoAttack();
      break;
    }
    case 'charge': {
      p.charging = { target: t, until: G.t + 1.2 };
      p.res = Math.min(100, p.res + 15);
      startAutoAttack(); engage(t, p); emit('sound', 'charge');
      break;
    }
    case 'thunder_clap': {
      const dmg = 14 + L * 3; let n = 0;
      for (const m of G.mobs) if (!m.dead && m.state !== 'evade' && dist2d(m.pos, p.pos) <= ab.radius + m.radius) {
        dealDamage(p, m, dmg * rand(0.9, 1.1), { school: 'physical', crit: crit(), ability: 'Thunder Clap' });
        if (!m.dead) applyAura(m, { id: 'tc', name: 'Thunder Clap', icon: 'bolt:#ccf', debuff: true, dur: 10, slow: 0.6, src: p });
        n++;
      }
      ringEffect(p.pos, 0xbbbbff, ab.radius, 0.5); emit('sound', 'thunder');
      break;
    }
    case 'battle_shout':
      applyAura(p, { id: 'battle_shout', name: 'Battle Shout', icon: 'horn:#e93', buff: true, dur: 120, ap: 20 + L * 4 });
      ringEffect(p.pos, 0xffaa44, 6, 0.6); emit('sound', 'shout'); break;
    case 'second_wind':
      applyAura(p, { id: 'second_wind', name: 'Second Wind', icon: 'heart:#3c3', buff: true, dur: 6, tick: 1, heal: p.maxHp * 0.35 / 6 });
      ringEffect(p.pos, 0x44ff66, 3, 0.6); emit('sound', 'heal'); break;
    case 'execute': {
      const extra = Math.min(30, p.res); p.res -= extra;
      meleeAbility(p, t, 60 + L * 10 + extra * 3, 'Execute'); break;
    }
    case 'firebolt':
      projectile(p, t, ab.proj, 0.35, () => dealDamage(p, t, (18 + L * 6 + sp) * rand(0.9, 1.1), { school: 'fire', crit: crit(), ability: 'Firebolt' }));
      break;
    case 'frost_shard':
      projectile(p, t, ab.proj, 0.3, () => {
        dealDamage(p, t, (14 + L * 5 + sp * 0.8) * rand(0.9, 1.1), { school: 'frost', crit: crit(), ability: 'Frost Shard' });
        if (!t.dead) applyAura(t, { id: 'chill', name: 'Chilled', icon: 'snow:#9df', debuff: true, dur: 8, slow: 0.6, src: p });
      });
      break;
    case 'arcane_ward':
      applyAura(p, { id: 'ward', name: 'Arcane Ward', icon: 'shield:#a6e', buff: true, dur: 30, absorb: 30 + L * 12 });
      emit('sound', 'ward'); break;
    case 'flame_burst':
      dealDamage(p, t, (16 + L * 5 + sp * 0.6) * rand(0.9, 1.1), { school: 'fire', crit: crit(), ability: 'Flame Burst' });
      burstEffect(t.pos, 0xff6a1a); emit('sound', 'fire'); break;
    case 'mana_surge':
      applyAura(p, { id: 'mana_surge', name: 'Mana Surge', icon: 'sparkle:#6af', buff: true, dur: 6, tick: 1, mana: p.maxRes * 0.45 / 6 });
      ringEffect(p.pos, 0x4488ff, 3, 0.6); emit('sound', 'heal'); break;
    case 'frost_nova': {
      for (const m of G.mobs) if (!m.dead && m.state !== 'evade' && dist2d(m.pos, p.pos) <= ab.radius + m.radius) {
        dealDamage(p, m, (10 + L * 2) * rand(0.9, 1.1), { school: 'frost', crit: crit(), ability: 'Frost Nova' });
        if (!m.dead) applyAura(m, { id: 'nova', name: 'Frost Nova', icon: 'nova:#9df', debuff: true, dur: 6, root: true, src: p });
      }
      ringEffect(p.pos, 0x99ddff, ab.radius, 0.6); emit('sound', 'frost');
      break;
    }
    case 'pyroblast':
      projectile(p, t, ab.proj, 0.6, () => {
        dealDamage(p, t, (60 + L * 12 + sp * 1.5) * rand(0.9, 1.1), { school: 'fire', crit: crit(), ability: 'Pyroblast' });
        if (!t.dead) applyAura(t, { id: 'pyro', name: 'Pyroblast', icon: 'meteor:#f72', debuff: true, dur: 9, tick: 3, dmg: (20 + L * 3) / 3, school: 'fire', src: p });
        burstEffect(t.pos, 0xffaa22);
      });
      break;
  }
  emit('refresh', 'actionbar');
}

function meleeAbility(p, t, dmg, name) {
  p.attackStart = G.t;
  startAutoAttack();
  const style = name === 'Execute' ? 'execute' : 'heavy';
  if (Math.random() < 0.05) { emit('float', t, 'Miss', 'miss'); engage(t, p); strike(p, t, 'miss', style); return; }
  const c = Math.random() < p.stats.crit;
  dealDamage(p, t, dmg * (c ? 2 : 1), { school: 'physical', crit: c, ability: name });
  strike(p, t, c ? 'crit' : 'hit', style);
}

function finishCast() {
  if (G.predicting) return; // (the server finishes it)
  const p = G.player, c = p.cast; p.cast = null; emit('castbar', null);
  if (c.id === '_collect') { collectObject(c.obj); return; }
  if (c.id === '_gather') { finishGather(c.node); return; }
  if (c.id === '_craft') { finishCraft(c.recipe); return; }
  const ab = ABILITIES[c.id], t = c.target;
  if (t && (t.dead || t.state === 'evade')) return err('Invalid target');
  if (t && dist2d(p.pos, t.pos) > ab.range + 3) return err('Out of range');
  if (t) faceTarget(p, t);
  performAbility(c.id, t);
}

export function interruptCast(reason) {
  if (viaServer('interruptCast', arguments)) return;
  const p = G.player;
  if (!p.cast) return;
  p.cast = null; p.craftLeft = 0; emit('castbar', null, reason || 'Interrupted');
}

// ======================================================================
// Damage
// ======================================================================
export function armorReduction(t, attackerLevel) {
  const armor = t.kind === 'player' ? t.stats.armor : t.armor;
  return armor / (armor + 120 + 45 * attackerLevel);
}

export function dealDamage(src, tgt, amount, o = {}) {
  if (!tgt || tgt.dead || G.predicting) return 0;
  // whoever's hurt (or doing the hurting) sees the numbers and messages
  if (tgt.kind === 'player' && tgt !== G.player) return asPlayer(tgt, () => dealDamage(src, tgt, amount, o));
  if (src && src.kind === 'player' && src !== G.player && tgt.kind !== 'player') return asPlayer(src, () => dealDamage(src, tgt, amount, o));
  if (src && src.kind === 'player' && tgt.kind === 'mob') (tgt.hitBy ||= new Set()).add(src);
  if (tgt.def && tgt.def.dummy) {
    // training dummies soak everything, wobble, and count strikes for quests
    const amt = Math.max(1, Math.round(amount));
    if (src === G.player) { emit('float', tgt, String(amt), (o.crit ? 'crit ' : '') + (o.dot ? 'dot ' : '') + (o.school || 'physical')); if (!o.dot) questProgress('hit', 'dummy'); G.player.lastCombat = G.t; }
    tgt.hp = Math.max(1, tgt.hp - amt); tgt.lastHit = G.t;
    emit('hit', tgt, { amount: amt, crit: !!o.crit, school: o.school || 'physical', dot: !!o.dot, src });
    return amt;
  }
  if (tgt.kind === 'mob' && tgt.state === 'evade') { if (src === G.player) emit('float', tgt, 'Evade', 'miss'); return 0; }
  let amt = amount;
  if (o.school === 'physical' && !o.noArmor) amt *= 1 - armorReduction(tgt, src ? src.level : 1);
  amt = Math.max(1, Math.round(amt));
  // absorb shields
  const ward = tgt.auras.find(a => a.absorb > 0);
  let absorbed = 0;
  if (ward) {
    absorbed = Math.min(ward.absorb, amt); ward.absorb -= absorbed; amt -= absorbed;
    if (ward.absorb <= 0) removeAura(tgt, a => a === ward);
  }
  tgt.hp -= amt;
  const p = G.player;
  if (amt > 0) emit('hit', tgt, { amount: amt, crit: !!o.crit, school: o.school || 'physical', dot: !!o.dot, src });
  if (tgt === p) {
    const txt = amt > 0 ? '-' + amt : 'Absorb';
    emit('float', tgt, txt + (absorbed && amt > 0 ? ` (${absorbed} absorbed)` : ''), o.crit ? 'pdmg crit' : 'pdmg');
    if (p.cls === 'warrior') p.res = Math.min(100, p.res + amt / p.maxHp * 70);
    removeAura(p, a => a.food || a.drink);
    p.lastCombat = G.t;
    if (o.ability) emit('chat', `${src.name}'s ${o.ability} hits you for ${amt}${o.crit ? ' (critical)' : ''}.`, 'cmb-in');
  } else {
    if (src === p) emit('float', tgt, absorbed && !amt ? 'Absorb' : String(amt), (o.crit ? 'crit ' : '') + (o.dot ? 'dot ' : '') + (o.school || 'physical'));
    // the first attacker "tags" a mob and gets the kill credit
    if (tgt.kind === 'mob' && src && (src === p || src.kind === 'bot') && !tgt.tapper) tgt.tapper = src;
    if (src === p) {
      tgt.tapped = tgt.tapper === p; p.lastCombat = G.t;
      if (o.ability || o.tickName) emit('chat', `Your ${o.ability || o.tickName} ${o.crit ? 'crits' : 'hits'} ${tgt.name} for ${amt}.`, 'cmb-out');
    }
    if (tgt.kind === 'mob') {
      engage(tgt, src);
    }
  }
  if (tgt.hp <= 0) killUnit(tgt, src);
  return amt;
}

function killUnit(u, killer) {
  if (u.kind === 'mob' && u.type === 'risen' && !u.reassembled && Math.random() < 0.45) {
    // a Barrow Risen falls apart... and pulls itself back together
    u.reassembled = true; u.hp = Math.round(u.maxHp * 0.35);
    u.staggerUntil = G.t + 2.5; if (u.ai) { u.ai.phase = 'stagger'; }
    emit('float', u, 'Rises again!', 'crit'); emit('fx', 'pillar', { pos: u.pos.clone(), color: 0x9aff9a }); emit('stagger', u, 2.5);
    return;
  }
  u.hp = 0; u.dead = true; u.cast = null;
  emit('death', u, killer);
  if (u.kind === 'player') return asPlayer(u, playerDied);
  if (u.kind === 'bot') return botDied(u, killer);
  u.auras = [];
  u.state = 'dead';
  u.respawnAt = G.t + (u.def.respawn || rand(35, 50));
  u.corpseUntil = Math.min(u.respawnAt - 1, G.t + 50);
  for (const o of G.mobs) if (o.target === u && o.state === 'combat' && o !== u) o.target = null;
  if (u.tapper && u.tapper.kind === 'bot') botKill(u.tapper, u);
  u.loot = null;
  // every player who fought it (in co-op, the whole group) gets the kill: experience, quest credit and their own loot
  const credit = new Set();
  if (u.tapper && u.tapper.kind === 'player') credit.add(u.tapper);
  if (u.tapper && u.tapper.kind === 'player' || G.players.length > 1) for (const p of u.hitBy || []) if (G.players.includes(p)) credit.add(p);
  for (const p of credit) asPlayer(p, () => {
    emit('chat', `${u.name} dies.`, 'cmb-out');
    giveXP(mobXP(u), u);
    questKill(u.type);
    const l = rollLoot(u);
    u.loot = l.money || l.items.length ? l : null;
  });
  u.hitBy = null;
}

export function mobXP(u) {
  const p = G.player;
  if (p.level >= MAX_LEVEL) return 0;
  const diff = u.level - p.level;
  if (diff <= -5) return 0;
  const f = Math.max(0.2, Math.min(1.35, 1 + diff * 0.1));
  return Math.round((40 + u.level * 9) * f * (u.def.elite ? 3 : 1));
}

export function giveXP(n, from) {
  const p = G.player;
  if (!n || p.level >= MAX_LEVEL) return;
  p.xp += n;
  if (from) { emit('float', p, `+${n} XP`, 'xp'); emit('chat', `${from.name} dies, you gain ${n} experience.`, 'xp'); }
  else emit('chat', `You gain ${n} experience.`, 'xp');
  while (p.level < MAX_LEVEL && p.xp >= XP_TABLE[p.level]) {
    p.xp -= XP_TABLE[p.level];
    levelUp();
  }
  if (p.level >= MAX_LEVEL) p.xp = 0;
  emit('refresh', 'xp');
}

function levelUp() {
  const p = G.player;
  const old = { ...p.stats, maxHp: p.maxHp, maxRes: p.maxRes };
  p.level++;
  recalcStats(p);
  p.hp = p.maxHp; if (p.cls === 'mage') p.res = p.maxRes;
  emit('chat', `Congratulations, you have reached level ${p.level}!`, 'level');
  emit('chat', `You gain ${p.maxHp - old.maxHp} health, ${p.stats.str - old.str} Strength, ${p.stats.sta - old.sta} Stamina, ${p.stats.int - old.int} Intellect.`, 'level');
  for (const id of CLASSES[p.cls].abilities) if (ABILITIES[id].level === p.level) emit('chat', `You have learned a new ability: ${ABILITIES[id].name}.`, 'level');
  emit('levelup', p);
  onPlayerLevel(p.level);
  saveGame();
}

function playerDied() {
  const p = G.player;
  p.autoAttack = false; p.auras = []; recalcStats(p);
  for (const m of G.mobs) if (m.state === 'combat' && m.target === p) startEvade(m);
  emit('chat', 'You have died.', 'sys');
  onPlayerDeath();
  emit('deathScreen', true);
}

export function releaseSpirit() {
  if (viaServer('releaseSpirit', arguments)) return;
  const p = G.player;
  p.dead = false;
  p.hp = Math.floor(p.maxHp * 0.5); p.res = p.cls === 'mage' ? Math.floor(p.maxRes * 0.5) : 0;
  p.pos.set(GRAVEYARD[0], heightAt(GRAVEYARD[0], GRAVEYARD[1]), GRAVEYARD[1]);
  p.vy = 0; p.yaw = Math.PI; p.cast = null; p.charging = null; p.tpSeq = (p.tpSeq || 0) + 1; // (a remote player's client snaps to it)
  emit('deathScreen', false);
  setTarget(null);
  pillarEffect(p.pos, 0xaaddff);
  emit('chat', 'Your spirit returns to Ashford chapel.', 'sys');
}

// ======================================================================
// Mobs
// ======================================================================
function mobStats(m) {
  const L = m.level, d = m.def;
  const elite = d.elite ? 1 : 0;
  m.maxHp = Math.round((36 + L * 25) * 2.0 * (d.hpMul || 1) * (elite ? (d.boss ? 1.05 : 2.4) : 1)); // action combat: a fight is several exchanges, each of which can hurt
  m.hp = m.maxHp;
  const spd = d.atkSpeed || 2.0;
  const mul = (elite ? 1.5 : 1) * spd / 2;
  m.dmg = [(1.5 + L * 1.7) * mul, (3.5 + L * 2.4) * mul];
  m.atkSpeed = spd;
  m.armor = L * (d.beast ? 14 : 22) * (elite ? 1.5 : 1);
}

function findSpawnPoint(sp) {
  for (let i = 0; i < 40; i++) {
    let x, z;
    if (sp.shore) {
      const a = Math.random() * Math.PI * 2, r = rand(42, 56);
      x = LAKE.x + Math.cos(a) * r; z = LAKE.z + Math.sin(a) * r;
      if (Math.abs(x + 3) < 8 && z < LAKE.z - 33) continue; // keep the dock clear
    } else {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * sp.r;
      x = sp.c[0] + Math.cos(a) * r; z = sp.c[1] + Math.sin(a) * r;
    }
    const h = heightAt(x, z);
    if (!sp.shore && isWater(x, z)) continue;
    if (sp.shore && (h < -1.6 || h > 2.5)) continue;
    return [x, z];
  }
  return [sp.c[0], sp.c[1]];
}

function spawnMob(sp) {
  const def = MOBS[sp.type];
  const [x, z] = findSpawnPoint(sp);
  const m = baseUnit({
    kind: 'mob', type: sp.type, def, name: def.name, radius: def.radius || 0.6, spawn: sp,
    home: new THREE.Vector3(x, 0, z), state: 'idle', wanderAt: G.t + rand(1, 6), wanderTo: null, nextSwing: 0, specialAt: 0, faction: 'hostile',
  });
  m.level = randi(def.lv[0], def.lv[1]);
  mobStats(m);
  m.pos.set(x, heightAt(x, z), z); m.yaw = rand(0, Math.PI * 2);
  personalLoot(m);
  G.mobs.push(m); addUnit(m);
  return m;
}

/**
 * A mob for a world event (sim/worldevents.js): never respawns, and is cleared away once its corpse
 * fades. o: { level, hpMul, spread }.
 */
/**
 * A corpse's loot is each player's own: m.loot is the current player's (m.loots holds everyone's, by
 * player id). Setting it with no current player (a server tidying up) clears everyone's.
 */
export function personalLoot(m) {
  Object.defineProperty(m, 'loot', {
    enumerable: false, configurable: true,
    get() { return (this.loots && G.player && this.loots[G.player.id]) || null; },
    set(v) {
      if (!G.player) { if (v == null) this.loots = null; return; }
      if (v == null) { if (this.loots) { delete this.loots[G.player.id]; if (!Object.keys(this.loots).length) this.loots = null; } return; }
      (this.loots ||= {})[G.player.id] = v;
    },
  });
}
export function spawnEventMob(type, x, z, o = {}) {
  const m = spawnMob({ type, c: [x, z], r: o.spread ?? 0, n: 1 });
  m.temp = true;
  if (o.level) { m.level = o.level; mobStats(m); }
  if (o.hpMul) { m.maxHp = Math.round(m.maxHp * o.hpMul); m.hp = m.maxHp; }
  return m;
}

function respawnMob(m) {
  const [x, z] = findSpawnPoint(m.spawn);
  m.home.set(x, 0, z); m.pos.set(x, heightAt(x, z), z);
  m.level = randi(m.def.lv[0], m.def.lv[1]); mobStats(m);
  m.dead = false; m.hidden = false; m.state = 'idle'; m.tapped = false; m.tapper = null; m.loot = null; m.auras = []; m.cast = null; m.target = null; m.ai = null; m.staggerUntil = 0;
  if (G.target === m) setTarget(null);
}

export function aggroRange(m, lvl = G.player ? G.player.level : 1) {
  const diff = m.level - lvl;
  return Math.max(5, Math.min(22, (11 + diff * 1.6) * (m.def.aggro ?? 1)));
}

export function engage(m, src) {
  if (G.predicting) return;
  if (!m || m.dead || m.kind !== 'mob' || m.def.dummy) return;
  if (m.state === 'combat' || m.state === 'evade') return;
  const p = src && (src.kind === 'player' || src.kind === 'bot') ? src : G.player;
  if (!p || p.dead) return;
  emit('aggro', m);
  m.state = 'combat'; m.target = p; m.nextSwing = G.t + 0.6; m.specialAt = G.t + rand(4, 8); m.combatStart = G.t;
  m.wanderTo = null;
  // social aggro (at most one nearby friend joins)
  let joined = 0;
  for (const o of G.mobs) {
    if (joined >= 1) break;
    if (o !== m && !o.dead && o.state === 'idle' && o.type === m.type && dist2d(o.pos, m.pos) < 6) {
      joined++;
      o.state = 'combat'; o.target = p; o.nextSwing = G.t + 0.8; o.specialAt = G.t + rand(4, 8); o.combatStart = G.t;
    }
  }
}

export function startEvade(m) {
  m.state = 'evade'; m.cast = null; m.target = null; m.ai = null; m.guarding = false;
  m.auras = m.auras.filter(a => !a.debuff);
}

function updateMob(m, dt) {
  if (m.state === 'dead') {
    if (G.t > m.corpseUntil && !m.hidden) { m.hidden = true; if (G.target === m) setTarget(null); }
    if (m.temp) { if (m.hidden) m.gone = true; return; }
    if (G.t >= m.respawnAt) respawnMob(m);
    return;
  }
  if (m.def.dummy) {
    m.auras = m.auras.filter(a => a.end > G.t);
    if (G.t - (m.lastHit || 0) > 4) m.hp = m.maxHp;
    return;
  }
  tickAuras(m);
  if (m.dead) return;
  const stunned = hasAura(m, 'stun'), rooted = stunned || hasAura(m, 'root');
  const slow = slowFactor(m);
  let moveSpeed = 0;

  if (m.state === 'idle' && m.march) {
    moveSpeed = m.march(m, dt) || 0; // a world event steers it (marching on a farm, chasing a wagon...)
  } else if (m.state === 'idle') {
    let botAggro = null;
    if (G.t >= (m.nextBotScan || 0)) {
      m.nextBotScan = G.t + 0.4;
      for (const b of G.bots) if (!b.dead && dist2d(b.pos, m.pos) < aggroRange(m, b.level)) { botAggro = b; break; }
    }
    const p = G.players.find(p => !p.dead && dist2d(m.pos, p.pos) < aggroRange(m, p.level) && Math.abs(p.pos.y - m.pos.y) < 8);
    if (p) { engage(m, p); }
    else if (botAggro) engage(m, botAggro);
    else if (m.wanderTo) {
      const dx = m.wanderTo.x - m.pos.x, dz = m.wanderTo.z - m.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.4) { m.wanderTo = null; m.wanderAt = G.t + rand(3, 9); }
      else { const s = 1.8 * dt; m.pos.x += dx / d * s; m.pos.z += dz / d * s; m.yaw = turnTo(m.yaw, Math.atan2(dx, dz), dt * 5); moveSpeed = 1.8; }
    } else if (G.t > m.wanderAt && !m.def.boss) {
      const a = Math.random() * Math.PI * 2, r = rand(1.5, m.def.wander ?? 7);
      const tx = m.home.x + Math.cos(a) * r, tz = m.home.z + Math.sin(a) * r;
      if (!isWater(tx, tz) || m.def.model === 'crab') m.wanderTo = { x: tx, z: tz }; else m.wanderAt = G.t + 2;
    }
  } else if (m.state === 'combat') {
    const tgt = m.target;
    if (!tgt || tgt.dead || dist2d(m.pos, m.home) > 60) { startEvade(m); }
    else {
      const p = tgt, dp = dist2d(m.pos, tgt.pos);
      moveSpeed = mobCombat(m, dt, tgt); // sim/mobai.js: moves, telegraphs, keeping distance
      // separation between combat mobs
      for (const o of G.mobs) {
        if (o === m || o.dead || o.state !== 'combat') continue;
        const dx = m.pos.x - o.pos.x, dz = m.pos.z - o.pos.z, d = Math.hypot(dx, dz), min = m.radius + o.radius;
        if (d < min && d > 0.001) { m.pos.x += dx / d * (min - d) * 0.5; m.pos.z += dz / d * (min - d) * 0.5; }
      }
      // keep out of player body
      if (dp < m.radius + p.radius && dp > 0.001) {
        const dx = m.pos.x - p.pos.x, dz = m.pos.z - p.pos.z;
        m.pos.x += dx / dp * (m.radius + p.radius - dp); m.pos.z += dz / dp * (m.radius + p.radius - dp);
      }
    }
  } else if (m.state === 'evade') {
    const dx = m.home.x - m.pos.x, dz = m.home.z - m.pos.z, d = Math.hypot(dx, dz);
    m.hp = Math.min(m.maxHp, m.hp + m.maxHp * dt * 0.5);
    if (d < 0.6) { m.state = 'idle'; m.hp = m.maxHp; m.tapped = false; m.tapper = null; m.wanderAt = G.t + rand(2, 5); }
    else { const s = Math.min(d, 10 * dt); m.pos.x += dx / d * s; m.pos.z += dz / d * s; m.yaw = turnTo(m.yaw, Math.atan2(dx, dz), dt * 10); moveSpeed = 10; }
  }
  applyKnock(m, dt);
  // ground
  m.pos.y = heightAt(m.pos.x, m.pos.z);
  m.moveSpeed = moveSpeed;
}

export function turnTo(yaw, target, k) {
  let d = target - yaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
  return yaw + d * Math.min(1, k);
}
function faceTo(m, p, dt) { m.yaw = turnTo(m.yaw, Math.atan2(p.pos.x - m.pos.x, p.pos.z - m.pos.z), dt * 8); }

// ======================================================================
// Loot & inventory
// ======================================================================
function rollLoot(m) {
  const L = m.level, d = m.def, items = [];
  let money = 0;
  if (d.humanoid) money = randi(L * 4, L * 11) * (d.elite ? 6 : 1);
  if (d.junk && Math.random() < (d.beast ? 0.6 : 0.4)) items.push({ id: d.junk[randi(0, d.junk.length - 1)], count: 1 });
  for (const qd of QUEST_DROPS[m.type] || []) {
    const q = G.player.quests[qd.quest];
    if (q && !questComplete(qd.quest) && Math.random() < qd.chance) items.push({ id: qd.item, count: 1 });
  }
  if (L >= 3 && Math.random() < (d.elite ? 1 : 0.05)) items.push({ id: GREEN_POOL[randi(0, GREEN_POOL.length - 1)], count: 1 });
  if (d.drops) {
    const cls = G.player.cls;
    const pool = d.drops.filter(id => !ITEMS[id].cls || ITEMS[id].cls === cls);
    if (pool.length && Math.random() < 0.7) items.push({ id: pool[randi(0, pool.length - 1)], count: 1 });
  }
  for (const [id, chance, a, b] of TRADE_DROPS[m.type] || []) if (Math.random() < chance) items.push({ id, count: randi(a, b) });
  if (!d.beast && !d.humanoid) money = 0;
  if (Math.random() < 0.08 && d.humanoid) items.push({ id: L >= 5 ? 'roast' : 'bread', count: 1 });
  return { money, items };
}

export function openLoot(m) {
  if (viaServer('openLoot', arguments)) return;
  const p = G.player;
  if (!m.loot) return;
  if (dist2d(p.pos, m.pos) > 6) return err('You are too far away');
  G.loot = m;
  if (m.loot.money) {
    p.money += m.loot.money;
    emit('chat', `You loot ${moneyText(m.loot.money)}.`, 'loot');
    m.loot.money = 0; emit('sound', 'coin');
  }
  if (!m.loot.items.length) { m.loot = null; G.loot = null; emit('lootWindow', null); emit('refresh', 'all'); return; }
  emit('lootWindow', m);
}
export function takeLoot(i) {
  if (viaServer('takeLoot', arguments)) return;
  const m = G.loot; if (!m || !m.loot) return;
  const e = m.loot.items[i]; if (!e) return;
  if (!addItem(e.id, e.count)) return err('Inventory is full');
  m.loot.items.splice(i, 1);
  emit('sound', 'loot');
  if (!m.loot.items.length) { m.loot = null; G.loot = null; emit('lootWindow', null); }
  else emit('lootWindow', m);
}

/** Everything left on the corpse you're looting (as much as fits). */
export function takeAllLoot() {
  if (viaServer('takeAllLoot', arguments)) return;
  const m = G.loot; if (!m || !m.loot) return;
  while (m.loot && m.loot.items.length) { const n = m.loot.items.length; takeLoot(0); if (m.loot && m.loot.items.length === n) break; }
}

function addItemTo(p, id, n = 1) {
  const it = ITEMS[id]; const max = it.stack || 1;
  // check space first
  let free = 0;
  for (const s of p.bag) { if (!s) free += max; else if (s.id === id) free += max - s.count; }
  if (free < n) return false;
  for (const s of p.bag) { if (n && s && s.id === id && s.count < max) { const k = Math.min(n, max - s.count); s.count += k; n -= k; } }
  for (let i = 0; i < p.bag.length && n; i++) if (!p.bag[i]) { const k = Math.min(n, max); p.bag[i] = { id, count: k }; n -= k; }
  return true;
}
export function addItem(id, n = 1) {
  const p = G.player;
  if (!addItemTo(p, id, n)) return false;
  const it = ITEMS[id];
  emit('chat', `You receive item: [${it.name}]${n > 1 ? ' x' + n : ''}.`, 'loot', it.q);
  {
    for (const qid in p.quests) {
      const q = QUESTS[qid];
      q.obj.forEach(o => {
        if (o.type === 'collect' && o.item === id) {
          const c = Math.min(o.count, bagCount(id));
          emit('chat', `${o.label}: ${c}/${o.count}`, 'quest');
          emit('toast', `${o.label}: ${c}/${o.count}`);
          if (questComplete(qid)) questDoneNotify(qid);
        }
      });
    }
  }
  emit('refresh', 'all');
  return true;
}
export function bagCount(id) { return G.player.bag.reduce((a, s) => a + (s && s.id === id ? s.count : 0), 0); }
export function removeItem(id, n) {
  const p = G.player;
  for (let i = p.bag.length - 1; i >= 0 && n > 0; i--) {
    const s = p.bag[i]; if (!s || s.id !== id) continue;
    const k = Math.min(n, s.count); s.count -= k; n -= k; if (!s.count) p.bag[i] = null;
  }
}

export function canEquip(id) {
  const it = ITEMS[id];
  return it && it.slot && (!it.cls || it.cls === G.player.cls);
}

export function useBagItem(i) {
  if (viaServer('useBagItem', arguments)) return;
  const p = G.player, s = p.bag[i];
  if (!s || p.dead) return;
  const it = ITEMS[s.id];
  if (it.slot) {
    if (!canEquip(s.id)) return err('You cannot equip that item');
    const old = p.equip[it.slot];
    p.equip[it.slot] = s.id;
    p.bag[i] = old ? { id: old, count: 1 } : null;
    gearChanged(p); emit('sound', 'equip');
    emit('refresh', 'all');
    return;
  }
  if (it.use) {
    if (it.minLevel && p.level < it.minLevel) return err(`Requires level ${it.minLevel}`);
    if (it.use.potion) {
      if (G.t < p.potionCd) return err('Item is not ready yet');
      if (it.use.mana && p.cls !== 'mage') return err('You have no mana to restore');
      p.potionCd = G.t + 60; emit('sound', 'heal');
      if (it.use.heal) heal(p, it.use.heal);
      if (it.use.mana) { p.res = Math.min(p.maxRes, p.res + it.use.mana); emit('float', p, '+' + it.use.mana, 'xp'); }
    } else if (it.use.elixir) {
      applyAura(p, { id: 'elixir_' + Object.keys(it.use.elixir)[0], name: it.name, icon: it.icon, buff: true, dur: it.use.dur, stats: it.use.elixir });
      emit('sound', 'ward');
    } else {
      if (p.inCombat) return err("You can't do that while in combat");
      if (p.moving) return err("Can't do that while moving");
      if (it.use.food) applyAura(p, { id: 'food', name: 'Food', icon: 'bread:#c8913a', buff: true, food: true, dur: it.use.dur, tick: 1, heal: it.use.food / it.use.dur });
      if (it.use.drink) applyAura(p, { id: 'drink', name: 'Drink', icon: 'drop:#4af', buff: true, drink: true, dur: it.use.dur, tick: 1, mana: it.use.drink / it.use.dur });
      p.autoAttack = false;
    }
    s.count--; if (!s.count) p.bag[i] = null;
    emit('refresh', 'all');
  }
}

export function unequip(slot) {
  if (viaServer('unequip', arguments)) return;
  const p = G.player, id = p.equip[slot];
  if (!id) return;
  if (!addItemTo(p, id, 1)) return err('Inventory is full');
  p.equip[slot] = null;
  gearChanged(p); emit('sound', 'equip'); emit('refresh', 'all');
}

export function buyItem(id) {
  if (viaServer('buyItem', arguments)) return;
  const p = G.player, it = ITEMS[id];
  if (p.money < it.buy) return err("You don't have enough money");
  if (!addItemTo(p, id, 1)) return err('Inventory is full');
  p.money -= it.buy; emit('sound', 'coin');
  emit('chat', `You purchase [${it.name}].`, 'loot', it.q);
  emit('refresh', 'all');
}
export function sellItem(i) {
  if (viaServer('sellItem', arguments)) return;
  const p = G.player, s = p.bag[i];
  if (!s) return;
  const it = ITEMS[s.id];
  if (it.questItem || !it.sell) return err('The merchant is not interested');
  p.money += it.sell * s.count; p.bag[i] = null; emit('sound', 'coin');
  emit('chat', `You sell [${it.name}]${s.count > 1 ? ' x' + s.count : ''} for ${moneyText(it.sell * s.count)}.`, 'loot');
  emit('refresh', 'all');
}
export function sellJunk() {
  if (viaServer('sellJunk', arguments)) return;
  const p = G.player;
  let total = 0;
  p.bag.forEach((s, i) => { if (s && ITEMS[s.id].q === 'junk') { total += ITEMS[s.id].sell * s.count; p.bag[i] = null; } });
  if (total) { p.money += total; emit('sound', 'coin'); emit('chat', `Sold junk for ${moneyText(total)}.`, 'loot'); }
  emit('refresh', 'all');
}
export function destroyItem(i) { if (viaServer('destroyItem', arguments)) return; G.player.bag[i] = null; emit('refresh', 'all'); }

// ======================================================================
// Quests
// ======================================================================
export function questComplete(qid) {
  const q = QUESTS[qid], st = G.player.quests[qid];
  if (!st) return false;
  return q.obj.every((o, i) => o.type === 'collect' ? bagCount(o.item) >= o.count : st.prog[i] >= o.count);
}
export function questStatus(qid) {
  const p = G.player, q = QUESTS[qid];
  if (p.done.includes(qid)) return 'done';
  if (p.quests[qid]) return questComplete(qid) ? 'complete' : 'active';
  if (q.req.every(r => p.done.includes(r))) return p.level >= q.level ? 'available' : 'low';
  return 'locked';
}
export function objProgress(qid, i) {
  const o = QUESTS[qid].obj[i], st = G.player.quests[qid];
  return o.type === 'collect' ? Math.min(o.count, bagCount(o.item)) : Math.min(o.count, st.prog[i]);
}
export function acceptQuest(qid) {
  if (viaServer('acceptQuest', arguments)) return;
  const p = G.player, q = QUESTS[qid];
  if (questStatus(qid) !== 'available') return;
  p.quests[qid] = { prog: q.obj.map(() => 0) };
  emit('chat', `Quest accepted: ${q.name}`, 'quest');
  emit('sound', 'questAccept');
  emit('refresh', 'all'); updateMarkers(); saveGame();
}
export function abandonQuest(qid) {
  if (viaServer('abandonQuest', arguments)) return;
  const p = G.player;
  delete p.quests[qid];
  emit('chat', `${QUESTS[qid].name} abandoned.`, 'quest');
  emit('refresh', 'all'); updateMarkers(); saveGame();
}
export function turnInQuest(qid, choice) {
  if (viaServer('turnInQuest', arguments)) return;
  const p = G.player, q = QUESTS[qid];
  if (questStatus(qid) !== 'complete') return;
  const rewards = q.rewards ? q.rewards[p.cls] : null;
  if (rewards && rewards.length) {
    const id = rewards[choice ?? 0];
    if (!addItemTo(p, id, 1)) return err('Inventory is full');
    emit('chat', `You receive item: [${ITEMS[id].name}].`, 'loot', ITEMS[id].q);
  }
  for (const o of q.obj) if (o.type === 'collect') removeItem(o.item, o.count);
  delete p.quests[qid];
  p.done.push(qid);
  if (q.money) { p.money += q.money; emit('chat', `You receive ${moneyText(q.money)}.`, 'loot'); }
  emit('chat', `${q.name} completed.`, 'quest');
  if (q.title) {
    p.title = q.title;
    emit('chat', `You are now known as ${p.name}, ${q.title}!`, 'level');
    emit('celebrate', 30);
  }
  emit('bigText', 'Quest Complete', 'quest');
  emit('sound', 'questDone');
  giveXP(p.level >= MAX_LEVEL ? 0 : q.xp);
  emit('refresh', 'all'); updateMarkers(); saveGame();
}
function questKill(type) {
  const p = G.player;
  for (const qid in p.quests) {
    const q = QUESTS[qid], st = p.quests[qid];
    q.obj.forEach((o, i) => {
      if (o.type === 'kill' && o.mob.includes(type) && st.prog[i] < o.count) {
        st.prog[i]++;
        emit('chat', `${o.label}: ${st.prog[i]}/${o.count}`, 'quest');
        emit('toast', `${o.label}: ${st.prog[i]}/${o.count}`);
        if (questComplete(qid)) questDoneNotify(qid);
      }
    });
  }
  emit('refresh', 'tracker'); updateMarkers();
}
/** Advance 'hit' / 'explore' objectives. */
function questProgress(type, key) {
  const p = G.player;
  for (const qid in p.quests) {
    const q = QUESTS[qid], st = p.quests[qid];
    q.obj.forEach((o, i) => {
      if (o.type !== type || st.prog[i] >= o.count) return;
      if (type === 'hit' && !o.mob.includes(key)) return;
      if (type === 'explore' && o.spot !== key) return;
      st.prog[i]++;
      emit('chat', `${o.label}: ${st.prog[i]}/${o.count}`, 'quest');
      emit('toast', `${o.label}: ${st.prog[i]}/${o.count}`);
      if (type === 'explore') emit('sound', 'questObj');
      if (questComplete(qid)) questDoneNotify(qid);
    });
  }
  emit('refresh', 'tracker'); updateMarkers();
}
let exploreTick = 0;
function checkExplore() {
  const p = G.player;
  for (const qid in p.quests) for (const o of QUESTS[qid].obj) {
    if (o.type !== 'explore') continue;
    const L = LANDMARKS[o.spot]; if (!L) continue;
    if (Math.hypot(p.pos.x - L.pos[0], p.pos.z - L.pos[1]) < L.r) questProgress('explore', o.spot);
  }
  if (G.waypoint && Math.hypot(p.pos.x - G.waypoint.x, p.pos.z - G.waypoint.z) < 7) { emit('chat', `You have reached ${G.waypoint.name}.`, 'sys'); G.waypoint = null; }
}
function questDoneNotify(qid) {
  emit('chat', `${QUESTS[qid].name} (Complete)`, 'quest');
  emit('sound', 'questObj');
  updateMarkers();
}

// ======================================================================
// NPCs & world objects
// ======================================================================
export function spawnNPCs() {
  for (const id in NPCS) {
    const d = NPCS[id];
    const n = baseUnit({ kind: 'npc', npcId: id, name: d.name, title: d.title, level: 10, def: d, faction: 'friendly', radius: 0.6 });
    n.pos.set(d.pos[0], surfaceAt(d.pos[0], d.pos[1], heightAt(d.pos[0], d.pos[1]) + 2.6), d.pos[1]); n.yaw = d.rot; // on the floor, if indoors
    n.baseYaw = d.rot;
    n.look = { ...d.colors, weapon: d.weapon, scale: d.scale ?? 1 };
    G.npcs.push(n); addUnit(n);
  }
  updateMarkers();
}

export function npcQuests(npcId) {
  const out = [];
  for (const qid in QUESTS) {
    const q = QUESTS[qid], st = questStatus(qid);
    if (q.turnin === npcId && (st === 'complete' || st === 'active')) out.push({ qid, st });
    else if (q.giver === npcId && st === 'available') out.push({ qid, st });
  }
  // talk quests: active "deliver" quests are complete immediately at turnin
  return out;
}

/** Which quest marker each NPC shows: 'avail' (yellow !), 'done' (yellow ?), 'prog' (grey ?) or null. */
export function updateMarkers() {
  if (!G.player) return;
  for (const n of G.npcs) {
    let kind = null;
    for (const qid in QUESTS) {
      const q = QUESTS[qid], st = questStatus(qid);
      if (q.turnin === n.npcId && st === 'complete') { kind = 'done'; break; }
      if (q.giver === n.npcId && st === 'available') kind = 'avail';
      else if (q.turnin === n.npcId && st === 'active' && kind !== 'avail') kind = 'prog';
    }
    n.questMarker = kind;
  }
}

function updateNPC(n, dt) {
  const p = nearestPlayer(n.pos, 8);
  const target = p ? Math.atan2(p.pos.x - n.pos.x, p.pos.z - n.pos.z) : n.baseYaw;
  n.yaw = turnTo(n.yaw, target, dt * 4);
}

export function spawnObjects() {
  for (const def of OBJECT_SPAWNS) {
    for (const [x, z] of def.pts) {
      const o = { id: uid++, kind: 'object', def, name: def.name, pos: new THREE.Vector3(x, heightAt(x, z) + (def.model === 'cat' ? 0.05 : 0), z), active: true, respawnAt: 0 };
      G.objects.push(o);
      emit('spawn', o);
    }
  }
}
export function objectUsable(o) {
  if (o.kind === 'node') return canGather(o).ok;
  return o.active && G.player.quests[o.def.quest] && !questComplete(o.def.quest);
}
export function startCollect(o) {
  if (viaServer('startCollect', arguments)) return;
  if (o.kind === 'node') return startGather(o);
  const p = G.player;
  if (!objectUsable(o)) return;
  if (dist2d(p.pos, o.pos) > 5) return err('You are too far away');
  if (p.cast) return;
  p.cast = { id: '_collect', name: 'Collecting', start: G.t, end: G.t + 1.5, obj: o, pos: p.pos.clone() };
  emit('castbar', p.cast);
}
function collectObject(o) {
  if (!objectUsable(o)) return;
  if (!addItem(o.def.item, 1)) return err('Inventory is full');
  o.active = false; o.respawnAt = G.t + 30;
  emit('sound', 'loot');
}

// ======================================================================
// Projectiles & effects
// ======================================================================
/** Chest height of a unit, roughly, for where spells start and land. */
function chest(u) { return (u.def && u.def.scale ? u.def.scale : u.look && u.look.scale ? u.look.scale : 1) * (u.kind === 'mob' && u.def.beast ? 0.7 : 1.25); }
const PROJ_SPEED = 32;
export function projectile(src, tgt, color, size, onHit) {
  const hsl = new THREE.Color(color).getHSL({}), school = hsl.h > 0.45 && hsl.h < 0.75 ? 'frost' : hsl.h < 0.15 || hsl.h > 0.9 ? 'fire' : 'arcane';
  const pr = { id: uid++, src, tgt, onHit, color, size, school, pos: src.pos.clone() };
  pr.pos.y += chest(src) * 1.1;
  G.projectiles.push(pr);
  emit('projectile', pr);
}
const _tp = new THREE.Vector3();
function updateProjectiles(dt) {
  for (let i = G.projectiles.length - 1; i >= 0; i--) {
    const pr = G.projectiles[i];
    if (pr.kind === 'shot') continue; // sim/combat.js flies those
    _tp.copy(pr.tgt.pos); _tp.y += chest(pr.tgt);
    const d = pr.pos.distanceTo(_tp);
    if (d < 0.6 || pr.tgt.dead && d < 1.5) {
      G.projectiles.splice(i, 1);
      emit('impact', pr);
      if (!pr.tgt.dead || pr.tgt.kind === 'player') pr.onHit();
      continue;
    }
    pr.pos.add(_tp.sub(pr.pos).normalize().multiplyScalar(Math.min(d, PROJ_SPEED * dt)));
  }
}
// visual-only effects: the view draws them
function ringEffect(pos, color, radius, dur) { emit('fx', 'ring', { pos: pos.clone(), color, radius, dur }); }
function burstEffect(pos, color) { emit('fx', 'burst', { pos: pos.clone(), color }); }
export function pillarEffect(pos, color, follow = G.player) { emit('fx', 'pillar', { pos: pos.clone(), color, follow }); }

function updateObjects() {
  for (const o of G.objects) if (!o.active && G.t >= o.respawnAt) o.active = true;
}

// ======================================================================
// Player update
// ======================================================================
/** How fast you run (m/s; sprinting is 45% more). */
export const PLAYER_SPEED = 8.5;
export function updatePlayer(dt, input) {
  const p = G.player;
  p.inCombat = !p.dead && G.mobs.some(m => m.state === 'combat' && m.target === p);
  if (p.inCombat) p.lastCombat = G.t;
  tickAuras(p);
  if (p.dead) { p.moveSpeed = 0; return; }

  const prev = p.pos.clone();
  let speed = 0;
  // a networked player's own browser moves them (sim/net: it predicts its movement); take its word
  // for where they are, unless the server has just moved them somewhere (a respawn) it hasn't caught up with
  const me = p.remote && input.me;
  if (me && (me.tp | 0) === (p.tpSeq | 0) && !p.knock) { p.pos.set(me.x, me.y, me.z); prev.copy(p.pos); }
  // ---- actions: where you aim is where they go (sim/combat.js)
  const camYaw = input.aimYaw ?? input.camYaw ?? p.yaw;
  const aim = { yaw: camYaw, pitch: input.aimPitch || 0, point: input.aimPoint || null };
  p.aim = aim;
  let mx = input.strafe || 0, mz = input.fwd || 0;
  if (input.autorun && mz === 0) mz = 1;
  const moveYaw = (mx || mz) ? camYaw + Math.atan2(-mx, mz) : null; // camera-relative
  if (input.attack) pressLight(p, aim);
  if (input.attackUp) releaseLight(p, aim);
  if (input.heavy) pressHeavy(p, aim);
  if (input.dodge) pressDodge(p, moveYaw);
  setBlock(p, !!input.block);
  if (input.skill) useAbility(input.skill);
  const mult = updateActor(p, dt);
  applyKnock(p, dt);
  const acting = !!p.act && p.act.kind !== 'dodge' || p.blocking;
  if (p.remote) {
    if (me) { p.yaw = me.yaw; p.onGround = !!me.g; p.swimming = !!me.sw; speed = me.sp || 0; p.moving = !!me.mv; p.sprinting = !!me.spr && !acting && p.stam > 1; p.moveRel = +me.rel || 0; }
    if (p.sprinting) { p.stam = Math.max(0, p.stam - 9 * dt); p.lastStam = G.t; }
    if (p.moving) {
      if (p.cast && p.cast.id !== '_bolt') interruptCast();
      if (p.auras.some(a => a.food || a.drink)) removeAura(p, a => a.food || a.drink);
    }
  } else {
    const rooted = hasAura(p, 'root') || hasAura(p, 'stun') || staggered(p);
    // as in Valheim: you turn and run whichever way you go (toward the camera too); attacking, blocking
    // or casting, you face the crosshair, and then the keys sidestep and back up. Standing still, the
    // camera goes round you freely.
    if (acting) p.yaw = turnTo(p.yaw, camYaw, dt * 18);
    else if (moveYaw != null && !rooted && mult > 0) p.yaw = turnTo(p.yaw, moveYaw, dt * 12);
    // run out of breath and you can't sprint again until you've got some back (no stop-start stutter)
    if (p.stam < 1) p.winded = true; else if (p.stam >= p.maxStam * 0.3) p.winded = false;
    p.sprinting = !!input.sprint && moveYaw != null && !acting && !p.winded && !p.swimming;
    if (p.sprinting) { p.stam = Math.max(0, p.stam - 9 * dt); p.lastStam = G.t; }
    p.moveRel = 0;
    if (moveYaw != null && !rooted && mult > 0) {
      // which way you're going, against the way you face: sidesteps a little slower, backing up slower still
      let rel = moveYaw - p.yaw; while (rel > Math.PI) rel -= Math.PI * 2; while (rel < -Math.PI) rel += Math.PI * 2;
      // (only while you face the crosshair: running free, you turn to go that way at full speed)
      const fwd = acting ? Math.cos(rel) : 1, back = fwd < -0.35;
      let sp = PLAYER_SPEED * (p.sprinting ? 1.45 : fwd >= 0 ? 1 - 0.12 * (1 - fwd) : 0.88 + 0.2 * fwd) * mult;
      if (p.swimming) sp *= 0.65;
      sp *= slowFactor(p);
      const step = sp * dt;
      const nx = p.pos.x + Math.sin(moveYaw) * step, nz = p.pos.z + Math.cos(moveYaw) * step;
      const h0 = surfaceAt(p.pos.x, p.pos.z, p.pos.y), h1 = surfaceAt(nx, nz, p.pos.y);
      if ((h1 - h0) / step < 1.6 || p.swimming || h1 < h0) { p.pos.x = nx; p.pos.z = nz; }
      // the legs: forward, or backward when backing away; turned toward the way you're stepping
      speed = sp * (back ? -1 : 1);
      p.moveRel = !acting ? 0 : back ? (rel > 0 ? rel - Math.PI : rel + Math.PI) : rel;
    }
    collide(p.pos, p.radius);
  }
  if (!p.remote) {
  p.moving = dist2d(prev, p.pos) > 0.001;
  if (p.moving) {
    if (p.cast && p.cast.id !== '_bolt') interruptCast();
    if (p.auras.some(a => a.food || a.drink)) removeAura(p, a => a.food || a.drink);
  }

  // vertical
  const ground = surfaceAt(p.pos.x, p.pos.z, p.pos.y);
  p.swimming = isWater(p.pos.x, p.pos.z) && ground < WATER_Y - 1.4;
  if (p.swimming) {
    const ty = WATER_Y - 1.35;
    p.pos.y += (ty - p.pos.y) * Math.min(1, dt * 6); p.vy = 0; p.onGround = false;
  } else {
    if (input.jump && p.onGround && !input.block && !(p.act && p.act.kind === 'dodge')) { p.vy = 8.5; p.onGround = false; emit('sound', 'jump'); if (p.cast && p.cast.id !== '_bolt') interruptCast(); }
    p.vy -= 24 * dt;
    p.pos.y += p.vy * dt;
    if (p.pos.y <= ground) { p.pos.y = ground; p.vy = 0; p.onGround = true; }
    else if (p.onGround && p.pos.y - ground < 0.7 && p.vy <= 0) { p.pos.y = ground; p.vy = 0; }
    else p.onGround = false;
  }
  }

  // casting (gathering, crafting; the bolt's cast bar is the action's)
  if (p.cast && p.cast.id !== '_bolt' && G.t >= p.cast.end) finishCast();

  // the target frame follows whoever you last hit, for a while
  if (G.target && G.targetUntil && G.t > G.targetUntil && !G.hovered) setTarget(null);

  // regen
  const ooc = !p.inCombat && G.t - p.lastCombat > 4;
  if (ooc && !p.auras.some(a => a.food)) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.03 * dt); // fights hurt: catch your breath between them
  if (p.cls === 'mage') {
    const rate = G.t - p.lastManaSpend > 5 ? 0.022 : 0.004;
    p.res = Math.min(p.maxRes, p.res + p.maxRes * rate * dt);
  } else p.res = p.stam; // the warrior's bar is stamina

  p.moveSpeed = speed;
}

// ======================================================================
// Main tick
// ======================================================================
export function updateGame(dt, input) {
  G.t += dt;
  G.dayTime = (G.dayTime + dt / DAY_LENGTH) % 1;
  runTimers();
  if (G.player && !G.players.includes(G.player)) G.players.push(G.player);
  exploreTick -= dt; const explore = exploreTick <= 0; if (explore) exploreTick = 0.4;
  for (const p of G.players) asPlayer(p, () => {
    updatePlayer(dt, p.input || input);
    if (explore) checkExplore();
    if (G.loot && (dist2d(G.loot.pos, p.pos) > 7 || !G.loot.loot)) { G.loot = null; emit('lootWindow', null); }
    if (G.target && G.target.kind === 'mob' && G.target.dead && G.target.hidden) setTarget(null);
  });
  updateCity(dt);
  updateNodes();
  for (const m of G.mobs) {
    // cull far idle mobs from heavy updates
    if (m.state === 'idle' && !m.march && playerDist(m.pos) > 120) { if (G.t >= (m.farTick || 0)) m.farTick = G.t + 1; else continue; }
    updateMob(m, dt);
  }
  if (G.mobs.some(m => m.gone)) for (let i = G.mobs.length - 1; i >= 0; i--) if (G.mobs[i].gone) removeUnit(G.mobs.splice(i, 1)[0]);
  for (const n of G.npcs) updateNPC(n, dt);
  updateBots(dt);
  updateWorldEvents(dt);
  updateProjectiles(dt);
  updateShots(dt);
  runCombatTimers(); runAITimers();
  updateObjects();
}

export function spawnWorldUnits() {
  for (const sp of SPAWNS) for (let i = 0; i < sp.n; i++) spawnMob(sp);
  spawnNPCs();
  spawnObjects();
  spawnCity();
  spawnNodes();
  spawnBots();
}

export function cycleTarget() {
  const p = G.player;
  const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
  const cands = G.mobs.filter(m => !m.dead && !m.hidden && dist2d(m.pos, p.pos) < 40).filter(m => {
    const dx = m.pos.x - p.pos.x, dz = m.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1;
    return (dx * fx + dz * fz) / d > 0.2 || d < 6;
  }).sort((a, b) => dist2d(a.pos, p.pos) - dist2d(b.pos, p.pos));
  if (!cands.length) return;
  const i = cands.indexOf(G.target);
  setTarget(cands[(i + 1) % cands.length]);
}

// ======================================================================
// Save / load
// ======================================================================
// Saves go to the browser's localStorage when there is one; a server would plug in its own store.
const storage = { get: (k) => globalThis.localStorage?.getItem(k), set: (k, v) => globalThis.localStorage?.setItem(k, v), del: (k) => globalThis.localStorage?.removeItem(k) };
export function setStorage(s) { Object.assign(storage, s); }
export function saveGame() {
  const p = G.player; if (!p || G.server) return; // (on a server, each player's browser keeps their save)
  const data = {
    name: p.name, cls: p.cls, level: p.level, xp: p.xp, money: p.money, hp: Math.max(1, Math.round(p.hp)), res: Math.round(p.res),
    bag: p.bag, equip: p.equip, quests: p.quests, done: p.done, title: p.title || null, prof: p.prof || {},
    pos: p.dead ? GRAVEYARD : [p.pos.x, p.pos.z], yaw: p.yaw,
  };
  try { storage.set(SAVE_KEY, JSON.stringify(data)); } catch (e) { /* storage unavailable */ }
}
export function loadSave() {
  try { const s = storage.get(SAVE_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; }
}
export function deleteSave() { try { storage.del(SAVE_KEY); } catch (e) { /* ignore */ } }
