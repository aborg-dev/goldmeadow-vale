// Core gameplay: units, player, combat, mob AI, abilities, quests, loot, inventory, saving.
import * as THREE from 'three';
import {
  CLASSES, ABILITIES, ITEMS, MOBS, SPAWNS, OBJECT_SPAWNS, NPCS, QUESTS, QUEST_DROPS, GREEN_POOL,
  XP_TABLE, MAX_LEVEL, SLOTS, GRAVEYARD, START_POS, LANDMARKS, TRADE_DROPS,
} from './data.js';
import { spawnNodes, updateNodes, startGather, finishGather, canGather, finishCraft } from './crafting.js';
import { spawnCity, updateCity, celebrate } from './city.js';
import { heightAt, collide, isWater, WATER_Y, LAKE, roadDist, groundRing } from './world.js';
import { makeHumanoid, makeModelFor, animateModel, flinch } from './models.js';
import * as FX from './fx.js';
import * as UI from './ui.js';
import { sfx, stopCast } from './audio.js';
import { spawnBots, updateBots, botDied, botKill, onPlayerLevel, onPlayerDeath } from './bots.js';

export const SAVE_KEY = 'goldmeadow_save_v1';

export const G = {
  scene: null, t: 0, units: [], mobs: [], npcs: [], bots: [], objects: [], projectiles: [], effects: [],
  player: null, target: null, pickables: [], loot: null,
};

let uid = 1;
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
export const dist2d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const HITMAT = new THREE.MeshBasicMaterial({ visible: false });

export function err(msg) { UI.errorText(msg); sfx('error'); }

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
  if (d.dummy) return 'straw';
  if (d.model === 'crab') return 'shell';
  if (d.beast) return 'flesh';
  if (u.type === 'enforcer' || u.type === 'grizzik') return 'mail';
  return 'leather';
}
/**
 * Play a melee strike between two units. outcome: hit | crit | miss | parry; style: normal | heavy |
 * rend | execute | charge. Sounds near the player are positional; the player's own fights are not.
 */
export function strikeSound(src, tgt, outcome = 'hit', style = 'normal') {
  const p = G.player, mine = src === p || tgt === p;
  if (!mine && (!tgt || dist2d(tgt.pos, p.pos) > 45)) return;
  sfx('strike', { weapon: weaponOf(src), target: materialOf(tgt), outcome, style, pos: mine ? null : tgt.pos, vol: mine ? 1 : 0.7, contact: src && src.kind === 'mob' ? 0.2 : 0.15 });
}

// ======================================================================
// Units
// ======================================================================
export function attachModel(u, model) {
  u.model = model; u.mesh = model.group;
  u.mesh.position.copy(u.pos); u.mesh.rotation.y = u.yaw;
  G.scene.add(u.mesh);
  const r = (u.radius || 0.6) + 0.35, h = Math.max(1.2, model.height);
  const s = u.mesh.scale.x;
  const hb = new THREE.Mesh(new THREE.CylinderGeometry(r / s, r / s, h / s, 8), HITMAT);
  hb.position.y = h / s / 2; hb.userData.unit = u;
  u.mesh.add(hb); u.hitbox = hb;
  G.pickables.push(hb);
}

function baseUnit(o) {
  return Object.assign({
    id: uid++, auras: [], dead: false, yaw: 0, radius: 0.6, attackStart: -10, cast: null,
    pos: new THREE.Vector3(), moveSpeed: 0,
  }, o);
}

export function hasAura(u, key) { return u.auras.some(a => a[key]); }
function slowFactor(u) { let f = 1; for (const a of u.auras) if (a.slow) f = Math.min(f, a.slow); return f; }

export function applyAura(u, a) {
  const old = u.auras.findIndex(x => x.id === a.id && (!a.src || x.src === a.src));
  if (old >= 0) u.auras.splice(old, 1);
  a.end = G.t + a.dur; if (a.tick) a.nextTick = G.t + a.tick;
  u.auras.push(a);
  if (u === G.player) recalcStats();
}
function removeAura(u, pred) {
  const before = u.auras.length;
  u.auras = u.auras.filter(a => !pred(a));
  if (before !== u.auras.length && u === G.player) recalcStats();
}

export function tickAuras(u) {
  let changed = false;
  for (const a of u.auras.slice()) {
    if (a.tick) {
      while (G.t >= a.nextTick && a.nextTick <= a.end + 0.01) {
        a.nextTick += a.tick;
        if (a.dmg && !u.dead) dealDamage(a.src, u, a.dmg, { school: a.school || 'physical', noArmor: true, tickName: a.name, dot: true });
        if (a.heal && !u.dead) heal(u, a.heal, a.food);
        if (a.mana && u === G.player) { u.res = Math.min(u.maxRes, u.res + a.mana); }
        if (u.dead) break;
      }
    }
    if (G.t >= a.end) { u.auras.splice(u.auras.indexOf(a), 1); changed = true; if (u === G.player && a.buff) UI.chat(`${a.name} fades from you.`, 'sys'); }
  }
  if (changed && u === G.player) recalcStats();
}

function heal(u, amt, quiet) {
  const before = u.hp;
  u.hp = Math.min(u.maxHp, u.hp + amt);
  if (!quiet && u.hp > before) UI.floatText(u, '+' + Math.round(u.hp - before), 'heal');
}

// ======================================================================
// Player
// ======================================================================
export function createPlayer(save) {
  const cls = save.cls, C = CLASSES[cls];
  const p = baseUnit({
    kind: 'player', name: save.name, cls, level: save.level || 1, xp: save.xp || 0, money: save.money ?? 0,
    bag: save.bag || new Array(20).fill(null), equip: save.equip || { ...C.start }, quests: save.quests || {}, done: save.done || [],
    radius: 0.5, vy: 0, onGround: true, nextSwing: 0, autoAttack: false, gcdEnd: 0, cds: {}, lastManaSpend: -10,
    lastCombat: -100, potionCd: 0, swimming: false, inCombat: false, faction: 'friendly', title: save.title || null, prof: save.prof || {},
  });
  if (!save.bag) { addItemTo(p, 'bread', 5); if (cls === 'mage') addItemTo(p, 'water', 5); addItemTo(p, 'potion', 1); }
  if (!save.money) p.money = save.money ?? 0;
  G.player = p;
  recalcStats();
  p.hp = save.hp ?? p.maxHp; p.res = save.res ?? (cls === 'mage' ? p.maxRes : 0);
  const pos = save.pos || START_POS;
  p.pos.set(pos[0], heightAt(pos[0], pos[1]), pos[1]);
  p.yaw = save.yaw ?? Math.PI;
  rebuildPlayerModel();
  return p;
}

export function rebuildPlayerModel() {
  const p = G.player, C = CLASSES[p.cls];
  if (p.mesh) { G.scene.remove(p.mesh); G.pickables = G.pickables.filter(h => h !== p.hitbox); }
  const e = p.equip, mc = { ...C.model };
  const look = {
    skin: mc.skin, hair: mc.hair, shirt: mc.shirt, pants: mc.pants, weapon: mc.weapon,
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
  const m = makeHumanoid(look);
  attachModel(p, m);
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

export function recalcStats() {
  const p = G.player, C = CLASSES[p.cls], L = p.level;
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
  p.maxRes = p.cls === 'mage' ? Math.floor(s.int * 10 + L * 12) : 100;
  if (p.res > p.maxRes) p.res = p.maxRes;
}

function weaponDamage(p) {
  const [mn, mx, sp] = p.stats.wpn;
  return rand(mn, mx) + p.stats.ap / 14 * sp;
}

export function costOf(id, p = G.player) {
  const ab = ABILITIES[id], L = p.level;
  if (ab.cost === 'fb') return 22 + L * 3;
  if (ab.cost === 'fs') return 20 + L * 3;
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
  if (G.target === u) return;
  G.target = u;
  if (!u || u.kind !== 'mob' || u.dead) G.player.autoAttack = false;
  UI.updateTargetFrame(true);
}

export function startAutoAttack() {
  const p = G.player, t = G.target;
  if (!t || !isHostile(t) || t.dead) return;
  if (t.state === 'evade') return;
  p.autoAttack = true;
}

// ---------------- ability usage ----------------
export function useAbility(id) {
  const p = G.player;
  if (!p || p.dead) return;
  const ab = ABILITIES[id];
  if (!ab) return;
  if (p.level < ab.level) return err(`Requires level ${ab.level}`);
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
    UI.castBar(p.cast);
    sfx('cast', { dur: ab.cast, school: ab.school });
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
      p.attackStart = G.t; strikeSound(p, t, 'hit', 'rend'); startAutoAttack();
      break;
    }
    case 'charge': {
      p.charging = { target: t, until: G.t + 1.2 };
      p.res = Math.min(100, p.res + 15);
      startAutoAttack(); engage(t, p); sfx('charge');
      break;
    }
    case 'thunder_clap': {
      const dmg = 14 + L * 3; let n = 0;
      for (const m of G.mobs) if (!m.dead && m.state !== 'evade' && dist2d(m.pos, p.pos) <= ab.radius + m.radius) {
        dealDamage(p, m, dmg * rand(0.9, 1.1), { school: 'physical', crit: crit(), ability: 'Thunder Clap' });
        if (!m.dead) applyAura(m, { id: 'tc', name: 'Thunder Clap', icon: 'bolt:#ccf', debuff: true, dur: 10, slow: 0.6, src: p });
        n++;
      }
      ringEffect(p.pos, 0xbbbbff, ab.radius, 0.5); sfx('thunder');
      break;
    }
    case 'battle_shout':
      applyAura(p, { id: 'battle_shout', name: 'Battle Shout', icon: 'horn:#e93', buff: true, dur: 120, ap: 20 + L * 4 });
      ringEffect(p.pos, 0xffaa44, 6, 0.6); sfx('shout'); break;
    case 'second_wind':
      applyAura(p, { id: 'second_wind', name: 'Second Wind', icon: 'heart:#3c3', buff: true, dur: 6, tick: 1, heal: p.maxHp * 0.35 / 6 });
      ringEffect(p.pos, 0x44ff66, 3, 0.6); sfx('heal'); break;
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
      sfx('ward'); break;
    case 'flame_burst':
      dealDamage(p, t, (16 + L * 5 + sp * 0.6) * rand(0.9, 1.1), { school: 'fire', crit: crit(), ability: 'Flame Burst' });
      burstEffect(t.pos, 0xff6a1a); sfx('fire'); break;
    case 'mana_surge':
      applyAura(p, { id: 'mana_surge', name: 'Mana Surge', icon: 'sparkle:#6af', buff: true, dur: 6, tick: 1, mana: p.maxRes * 0.45 / 6 });
      ringEffect(p.pos, 0x4488ff, 3, 0.6); sfx('heal'); break;
    case 'frost_nova': {
      for (const m of G.mobs) if (!m.dead && m.state !== 'evade' && dist2d(m.pos, p.pos) <= ab.radius + m.radius) {
        dealDamage(p, m, (10 + L * 2) * rand(0.9, 1.1), { school: 'frost', crit: crit(), ability: 'Frost Nova' });
        if (!m.dead) applyAura(m, { id: 'nova', name: 'Frost Nova', icon: 'nova:#9df', debuff: true, dur: 6, root: true, src: p });
      }
      ringEffect(p.pos, 0x99ddff, ab.radius, 0.6); sfx('frost');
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
  UI.refreshActionBar();
}

function meleeAbility(p, t, dmg, name) {
  p.attackStart = G.t;
  startAutoAttack();
  const style = name === 'Execute' ? 'execute' : 'heavy';
  if (Math.random() < 0.05) { UI.floatText(t, 'Miss', 'miss'); engage(t, p); strikeSound(p, t, 'miss', style); return; }
  const c = Math.random() < p.stats.crit;
  dealDamage(p, t, dmg * (c ? 2 : 1), { school: 'physical', crit: c, ability: name });
  strikeSound(p, t, c ? 'crit' : 'hit', style);
}

function finishCast() {
  const p = G.player, c = p.cast; p.cast = null; UI.castBar(null); stopCast();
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
  const p = G.player;
  if (!p.cast) return;
  p.cast = null; p.craftLeft = 0; UI.castBar(null, reason || 'Interrupted'); stopCast();
}

// ======================================================================
// Damage
// ======================================================================
function armorReduction(t, attackerLevel) {
  const armor = t.kind === 'player' ? t.stats.armor : t.armor;
  return armor / (armor + 120 + 45 * attackerLevel);
}

export function dealDamage(src, tgt, amount, o = {}) {
  if (!tgt || tgt.dead) return 0;
  if (tgt.def && tgt.def.dummy) {
    // training dummies soak everything, wobble, and count strikes for quests
    const amt = Math.max(1, Math.round(amount));
    if (src === G.player) { UI.floatText(tgt, String(amt), (o.crit ? 'crit ' : '') + (o.dot ? 'dot ' : '') + (o.school || 'physical')); if (!o.dot) questProgress('hit', 'dummy'); G.player.lastCombat = G.t; }
    tgt.hp = Math.max(1, tgt.hp - amt); tgt.lastHit = G.t;
    if (tgt.model) flinch(tgt.model, 1);
    if ((o.school || 'physical') === 'physical' && !o.dot) FX.burst(tgt.pos, 0xe8d8a0, 6, { y: 1.3, size: 0.15, speed: 3, life: 0.4, flash: false, gravity: 9 });
    return amt;
  }
  if (tgt.kind === 'mob' && tgt.state === 'evade') { if (src === G.player) UI.floatText(tgt, 'Evade', 'miss'); return 0; }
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
  if (amt > 0 && tgt.model && !o.dot) {
    flinch(tgt.model, o.crit ? 1 : 0.6);
    if ((o.school || 'physical') === 'physical' && dist2d(tgt.pos, p.pos) < 60)
      FX.burst(tgt.pos, o.crit ? 0xffd070 : 0xfff0d0, o.crit ? 14 : 7, { y: tgt.model.height * 0.6, size: 0.16, speed: 4, life: 0.35, flash: false, gravity: 9 });
  }
  if (tgt === p) {
    const txt = amt > 0 ? '-' + amt : 'Absorb';
    UI.floatText(tgt, txt + (absorbed && amt > 0 ? ` (${absorbed} absorbed)` : ''), o.crit ? 'pdmg crit' : 'pdmg');
    if (p.cls === 'warrior') p.res = Math.min(100, p.res + amt / p.maxHp * 70);
    removeAura(p, a => a.food || a.drink);
    p.lastCombat = G.t;
    if (o.ability) UI.chat(`${src.name}'s ${o.ability} hits you for ${amt}${o.crit ? ' (critical)' : ''}.`, 'cmb-in');
  } else {
    if (src === p) UI.floatText(tgt, absorbed && !amt ? 'Absorb' : String(amt), (o.crit ? 'crit ' : '') + (o.dot ? 'dot ' : '') + (o.school || 'physical'));
    // the first attacker "tags" a mob and gets the kill credit
    if (tgt.kind === 'mob' && src && (src === p || src.kind === 'bot') && !tgt.tapper) tgt.tapper = src;
    if (src === p) {
      tgt.tapped = tgt.tapper === p; p.lastCombat = G.t;
      if (o.ability || o.tickName) UI.chat(`Your ${o.ability || o.tickName} ${o.crit ? 'crits' : 'hits'} ${tgt.name} for ${amt}.`, 'cmb-out');
    }
    if (tgt.kind === 'mob') {
      engage(tgt, src);
      if (tgt.cast && o.school !== 'physical' && Math.random() < 0.15) tgt.cast.end += 0.3; // pushback
    }
  }
  if (tgt.hp <= 0) killUnit(tgt, src);
  return amt;
}

function killUnit(u, killer) {
  u.hp = 0; u.dead = true; u.cast = null;
  if (dist2d(u.pos, G.player.pos) < 70) { const at = u.pos.clone(); setTimeout(() => FX.dust(at, 10, 1.0), 380); }
  if (u.kind === 'player') return playerDied();
  if (u.kind === 'bot') return botDied(u, killer);
  u.auras = [];
  u.state = 'dead';
  u.respawnAt = G.t + (u.def.respawn || rand(35, 50));
  u.corpseUntil = Math.min(u.respawnAt - 1, G.t + 50);
  const p = G.player;
  if (G.target === u) p.autoAttack = false;
  for (const o of G.mobs) if (o.target === u && o.state === 'combat' && o !== u) o.target = null;
  if (u.tapper && u.tapper.kind === 'bot') botKill(u.tapper, u);
  if (u.tapper === p) {
    UI.chat(`${u.name} dies.`, 'cmb-out');
    giveXP(mobXP(u), u);
    questKill(u.type);
    u.loot = rollLoot(u);
    if (!u.loot.money && !u.loot.items.length) u.loot = null;
  } else u.loot = null;
  // only for your own kills (or ones right next to you), not every bot kill across the map
  if (u.tapper === p || dist2d(u.pos, p.pos) < 20) {
    sfx('kill', { pos: u.pos });
    if (u.def.beast && u.def.model !== 'crab') sfx('yelp', { pos: u.pos, vol: 0.8 });
  }
}

export function mobXP(u) {
  const p = G.player;
  if (p.level >= MAX_LEVEL) return 0;
  const diff = u.level - p.level;
  if (diff <= -5) return 0;
  const f = Math.max(0.2, Math.min(1.35, 1 + diff * 0.1));
  return Math.round((40 + u.level * 9) * f * (u.def.elite ? 3 : 1));
}

function giveXP(n, from) {
  const p = G.player;
  if (!n || p.level >= MAX_LEVEL) return;
  p.xp += n;
  if (from) { UI.floatText(p, `+${n} XP`, 'xp'); UI.chat(`${from.name} dies, you gain ${n} experience.`, 'xp'); }
  else UI.chat(`You gain ${n} experience.`, 'xp');
  while (p.level < MAX_LEVEL && p.xp >= XP_TABLE[p.level]) {
    p.xp -= XP_TABLE[p.level];
    levelUp();
  }
  if (p.level >= MAX_LEVEL) p.xp = 0;
  UI.updateXP();
}

function levelUp() {
  const p = G.player;
  const old = { ...p.stats, maxHp: p.maxHp, maxRes: p.maxRes };
  p.level++;
  recalcStats();
  p.hp = p.maxHp; if (p.cls === 'mage') p.res = p.maxRes;
  UI.chat(`Congratulations, you have reached level ${p.level}!`, 'level');
  UI.chat(`You gain ${p.maxHp - old.maxHp} health, ${p.stats.str - old.str} Strength, ${p.stats.sta - old.sta} Stamina, ${p.stats.int - old.int} Intellect.`, 'level');
  for (const id of CLASSES[p.cls].abilities) if (ABILITIES[id].level === p.level) UI.chat(`You have learned a new ability: ${ABILITIES[id].name}.`, 'level');
  UI.bigText(`Level ${p.level}!`, 'level');
  pillarEffect(p.pos, 0xffd84a);
  sfx('levelup');
  onPlayerLevel(p.level);
  UI.refreshActionBar(true);
  UI.refreshAll();
  saveGame();
}

function playerDied() {
  const p = G.player;
  p.autoAttack = false; p.auras = []; recalcStats();
  for (const m of G.mobs) if (m.state === 'combat' && m.target === p) startEvade(m);
  UI.chat('You have died.', 'sys');
  onPlayerDeath();
  UI.showDeath(true);
  sfx('death');
}

export function releaseSpirit() {
  const p = G.player;
  p.dead = false;
  p.hp = Math.floor(p.maxHp * 0.5); p.res = p.cls === 'mage' ? Math.floor(p.maxRes * 0.5) : 0;
  p.pos.set(GRAVEYARD[0], heightAt(GRAVEYARD[0], GRAVEYARD[1]), GRAVEYARD[1]);
  p.vy = 0; p.yaw = Math.PI; p.cast = null; p.charging = null;
  p.model.body.rotation.set(0, 0, 0); p.model.body.position.y = 0;
  UI.showDeath(false);
  setTarget(null);
  pillarEffect(p.pos, 0xaaddff);
  UI.chat('Your spirit returns to Ashford chapel.', 'sys');
}

// ======================================================================
// Mobs
// ======================================================================
function mobStats(m) {
  const L = m.level, d = m.def;
  const elite = d.elite ? 1 : 0;
  m.maxHp = Math.round((36 + L * 25) * (elite ? 3.2 : 1));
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
      if (Math.abs(x + 3) < 8 && z < 142) continue;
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
  attachModel(m, makeModelFor(def));
  G.mobs.push(m); G.units.push(m);
  UI.createNameplate(m);
  return m;
}

function respawnMob(m) {
  const [x, z] = findSpawnPoint(m.spawn);
  m.home.set(x, 0, z); m.pos.set(x, heightAt(x, z), z);
  m.level = randi(m.def.lv[0], m.def.lv[1]); mobStats(m);
  m.dead = false; m.state = 'idle'; m.tapped = false; m.tapper = null; m.loot = null; m.auras = []; m.cast = null; m.target = null;
  m.mesh.visible = true; m.model.body.rotation.set(0, 0, 0); m.model.body.position.set(0, 0, 0);
  if (G.target === m) setTarget(null);
}

export function aggroRange(m, lvl = G.player.level) {
  const diff = m.level - lvl;
  return Math.max(5, Math.min(22, (11 + diff * 1.6) * (m.def.aggro ?? 1)));
}

export function engage(m, src) {
  if (!m || m.dead || m.kind !== 'mob' || m.def.dummy) return;
  if (m.state === 'combat' || m.state === 'evade') return;
  const p = src && (src.kind === 'player' || src.kind === 'bot') ? src : G.player;
  if (p.dead) return;
  if (dist2d(m.pos, G.player.pos) < 40) sfx('aggro', { kind: m.def.model === 'human' || m.def.model === 'goblin' ? 'humanoid' : m.def.model, pos: m.pos, vol: 0.9 });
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
  m.state = 'evade'; m.cast = null; m.target = null;
  m.auras = m.auras.filter(a => !a.debuff);
}

function updateMob(m, dt) {
  const p = G.player;
  if (m.state === 'dead') {
    if (G.t > m.corpseUntil && m.mesh.visible) { m.mesh.visible = false; if (G.target === m) setTarget(null); }
    if (G.t >= m.respawnAt) respawnMob(m);
    animateModel(m.model, dt, { dead: true }, G.t);
    m.mesh.position.copy(m.pos);
    return;
  }
  if (m.def.dummy) {
    m.auras = m.auras.filter(a => a.end > G.t);
    if (G.t - (m.lastHit || 0) > 4) m.hp = m.maxHp;
    m.mesh.position.copy(m.pos); m.mesh.rotation.y = m.yaw;
    animateModel(m.model, dt, { speed: 0, attack: -1 }, G.t);
    return;
  }
  tickAuras(m);
  if (m.dead) return;
  const stunned = hasAura(m, 'stun'), rooted = stunned || hasAura(m, 'root');
  const slow = slowFactor(m);
  let moveSpeed = 0;
  const dp = dist2d(m.pos, p.pos);

  if (m.state === 'idle') {
    let botAggro = null;
    if (G.t >= (m.nextBotScan || 0)) {
      m.nextBotScan = G.t + 0.4;
      for (const b of G.bots) if (!b.dead && dist2d(b.pos, m.pos) < aggroRange(m, b.level)) { botAggro = b; break; }
    }
    if (!p.dead && dp < aggroRange(m) && Math.abs(p.pos.y - m.pos.y) < 8) { engage(m, p); }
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
      const p = tgt, isPlayer = tgt === G.player, dp = dist2d(m.pos, tgt.pos);
      const caster = m.def.caster;
      const inMelee = dp <= 1.4 + m.radius + p.radius + 0.6;
      if (m.cast) {
        if (stunned) m.cast = null;
        else if (G.t >= m.cast.end) {
          const c = m.cast; m.cast = null;
          projectile(m, p, caster.color, 0.3, () => dealDamage(m, p, rand(m.dmg[0], m.dmg[1]) * caster.dmg, { school: 'fire', ability: caster.name }));
        }
        faceTo(m, p, dt);
      } else if (stunned) {
        // nothing
      } else if (caster && dp <= caster.range && !inMelee && (m.nextCast || 0) <= G.t) {
        m.cast = { name: caster.name, start: G.t, end: G.t + caster.cast };
        m.nextCast = G.t + caster.cast + rand(0.8, 1.6);
      } else if (!inMelee && !(caster && dp <= caster.range - 2)) {
        if (!rooted) {
          const dx = p.pos.x - m.pos.x, dz = p.pos.z - m.pos.z, d = Math.hypot(dx, dz) || 1;
          const s = 6.6 * slow * dt;
          m.pos.x += dx / d * s; m.pos.z += dz / d * s; moveSpeed = 6.6 * slow;
          m.yaw = turnTo(m.yaw, Math.atan2(dx, dz), dt * 10);
        }
      } else {
        faceTo(m, p, dt);
        if (inMelee && G.t >= m.nextSwing) {
          m.nextSwing = G.t + m.atkSpeed;
          m.attackStart = G.t;
          if (Math.random() < 0.06) { if (isPlayer) UI.floatText(p, 'Miss', 'miss'); strikeSound(m, p, 'miss'); }
          else if (p.cls === 'warrior' && Math.random() < 0.05) { if (isPlayer) UI.floatText(p, 'Parry', 'miss'); strikeSound(m, p, m.def.beast ? 'hit' : 'parry'); }
          else { const big = m.def.elite && Math.random() < 0.25; dealDamage(m, p, rand(m.dmg[0], m.dmg[1]), { school: 'physical' }); strikeSound(m, p, big ? 'crit' : 'hit'); }
        }
      }
      // special abilities
      const sp = m.def.special;
      if (sp && !stunned && G.t >= m.specialAt && dp < 10) {
        m.specialAt = G.t + sp.cd;
        if (sp.radius) {
          if (dp <= sp.radius) dealDamage(m, p, rand(m.dmg[0], m.dmg[1]) * sp.dmg, { school: 'physical', ability: sp.name });
          ringEffect(m.pos, 0xcc9944, sp.radius, 0.6);
          if (isPlayer || dist2d(m.pos, G.player.pos) < 40) { if (isPlayer || dist2d(m.pos, G.player.pos) < 18) sfx('thunder'); UI.chat(`${m.name} uses ${sp.name}!`, 'cmb-in'); }
        } else if (sp.dot && inMelee) {
          applyAura(p, { id: 'poison', name: sp.name, icon: 'poison:#6c3', debuff: true, dur: 9, tick: 3, dmg: rand(m.dmg[0], m.dmg[1]) * sp.dot / 3 * 1.0, src: m, school: 'nature' });
          if (isPlayer) UI.chat(`${m.name} uses ${sp.name}!`, 'cmb-in');
        }
      }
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
  // ground
  m.pos.y = heightAt(m.pos.x, m.pos.z);
  m.moveSpeed = moveSpeed;
  m.mesh.position.copy(m.pos);
  m.mesh.rotation.y = m.yaw;
  const atk = G.t - m.attackStart < 0.5 ? (G.t - m.attackStart) / 0.5 : -1;
  animateModel(m.model, dt, { speed: moveSpeed, attack: atk, cast: !!m.cast }, G.t);
  castFx(m);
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
  const p = G.player;
  if (!m.loot) return;
  if (dist2d(p.pos, m.pos) > 6) return err('You are too far away');
  G.loot = m;
  if (m.loot.money) {
    p.money += m.loot.money;
    UI.chat(`You loot ${UI.moneyStr(m.loot.money, true)}.`, 'loot');
    m.loot.money = 0; sfx('coin');
  }
  if (!m.loot.items.length) { m.loot = null; G.loot = null; UI.closeLoot(); UI.refreshAll(); return; }
  UI.openLoot(m);
}
export function takeLoot(i) {
  const m = G.loot; if (!m || !m.loot) return;
  const e = m.loot.items[i]; if (!e) return;
  if (!addItem(e.id, e.count)) return err('Inventory is full');
  m.loot.items.splice(i, 1);
  sfx('loot');
  if (!m.loot.items.length) { m.loot = null; G.loot = null; UI.closeLoot(); }
  else UI.openLoot(m);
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
  UI.chat(`You receive item: [${it.name}]${n > 1 ? ' x' + n : ''}.`, 'loot', it.q);
  {
    for (const qid in p.quests) {
      const q = QUESTS[qid];
      q.obj.forEach(o => {
        if (o.type === 'collect' && o.item === id) {
          const c = Math.min(o.count, bagCount(id));
          UI.chat(`${o.label}: ${c}/${o.count}`, 'quest');
          UI.questToast(`${o.label}: ${c}/${o.count}`);
          if (questComplete(qid)) questDoneNotify(qid);
        }
      });
    }
  }
  UI.refreshAll();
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
  const p = G.player, s = p.bag[i];
  if (!s || p.dead) return;
  const it = ITEMS[s.id];
  if (UI.vendorOpen()) return sellItem(i);
  if (it.slot) {
    if (!canEquip(s.id)) return err('You cannot equip that item');
    const old = p.equip[it.slot];
    p.equip[it.slot] = s.id;
    p.bag[i] = old ? { id: old, count: 1 } : null;
    recalcStats(); rebuildPlayerModel(); sfx('equip');
    UI.refreshAll();
    return;
  }
  if (it.use) {
    if (it.minLevel && p.level < it.minLevel) return err(`Requires level ${it.minLevel}`);
    if (it.use.potion) {
      if (G.t < p.potionCd) return err('Item is not ready yet');
      if (it.use.mana && p.cls !== 'mage') return err('You have no mana to restore');
      p.potionCd = G.t + 60; sfx('heal');
      if (it.use.heal) heal(p, it.use.heal);
      if (it.use.mana) { p.res = Math.min(p.maxRes, p.res + it.use.mana); UI.floatText(p, '+' + it.use.mana, 'xp'); }
    } else if (it.use.elixir) {
      applyAura(p, { id: 'elixir_' + Object.keys(it.use.elixir)[0], name: it.name, icon: it.icon, buff: true, dur: it.use.dur, stats: it.use.elixir });
      sfx('ward');
    } else {
      if (p.inCombat) return err("You can't do that while in combat");
      if (p.moving) return err("Can't do that while moving");
      if (it.use.food) applyAura(p, { id: 'food', name: 'Food', icon: 'bread:#c8913a', buff: true, food: true, dur: it.use.dur, tick: 1, heal: it.use.food / it.use.dur });
      if (it.use.drink) applyAura(p, { id: 'drink', name: 'Drink', icon: 'drop:#4af', buff: true, drink: true, dur: it.use.dur, tick: 1, mana: it.use.drink / it.use.dur });
      p.autoAttack = false;
    }
    s.count--; if (!s.count) p.bag[i] = null;
    UI.refreshAll();
  }
}

export function unequip(slot) {
  const p = G.player, id = p.equip[slot];
  if (!id) return;
  if (!addItemTo(p, id, 1)) return err('Inventory is full');
  p.equip[slot] = null;
  recalcStats(); rebuildPlayerModel(); sfx('equip'); UI.refreshAll();
}

export function buyItem(id) {
  const p = G.player, it = ITEMS[id];
  if (p.money < it.buy) return err("You don't have enough money");
  if (!addItemTo(p, id, 1)) return err('Inventory is full');
  p.money -= it.buy; sfx('coin');
  UI.chat(`You purchase [${it.name}].`, 'loot', it.q);
  UI.refreshAll();
}
export function sellItem(i) {
  const p = G.player, s = p.bag[i];
  if (!s) return;
  const it = ITEMS[s.id];
  if (it.questItem || !it.sell) return err('The merchant is not interested');
  p.money += it.sell * s.count; p.bag[i] = null; sfx('coin');
  UI.chat(`You sell [${it.name}]${s.count > 1 ? ' x' + s.count : ''} for ${UI.moneyStr(it.sell * s.count, true)}.`, 'loot');
  UI.refreshAll();
}
export function sellJunk() {
  const p = G.player;
  let total = 0;
  p.bag.forEach((s, i) => { if (s && ITEMS[s.id].q === 'junk') { total += ITEMS[s.id].sell * s.count; p.bag[i] = null; } });
  if (total) { p.money += total; sfx('coin'); UI.chat(`Sold junk for ${UI.moneyStr(total, true)}.`, 'loot'); }
  UI.refreshAll();
}
export function destroyItem(i) { G.player.bag[i] = null; UI.refreshAll(); }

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
  const p = G.player, q = QUESTS[qid];
  if (questStatus(qid) !== 'available') return;
  p.quests[qid] = { prog: q.obj.map(() => 0) };
  UI.chat(`Quest accepted: ${q.name}`, 'quest');
  sfx('questAccept');
  UI.refreshAll(); updateMarkers(); saveGame();
}
export function abandonQuest(qid) {
  const p = G.player;
  delete p.quests[qid];
  UI.chat(`${QUESTS[qid].name} abandoned.`, 'quest');
  UI.refreshAll(); updateMarkers(); saveGame();
}
export function turnInQuest(qid, choice) {
  const p = G.player, q = QUESTS[qid];
  if (questStatus(qid) !== 'complete') return;
  const rewards = q.rewards ? q.rewards[p.cls] : null;
  if (rewards && rewards.length) {
    const id = rewards[choice ?? 0];
    if (!addItemTo(p, id, 1)) return err('Inventory is full');
    UI.chat(`You receive item: [${ITEMS[id].name}].`, 'loot', ITEMS[id].q);
  }
  for (const o of q.obj) if (o.type === 'collect') removeItem(o.item, o.count);
  delete p.quests[qid];
  p.done.push(qid);
  if (q.money) { p.money += q.money; UI.chat(`You receive ${UI.moneyStr(q.money, true)}.`, 'loot'); }
  UI.chat(`${q.name} completed.`, 'quest');
  if (q.title) {
    p.title = q.title;
    UI.chat(`You are now known as ${p.name}, ${q.title}!`, 'level');
    celebrate(30);
  }
  UI.bigText('Quest Complete', 'quest');
  sfx('questDone');
  giveXP(p.level >= MAX_LEVEL ? 0 : q.xp);
  UI.refreshAll(); updateMarkers(); saveGame();
}
function questKill(type) {
  const p = G.player;
  for (const qid in p.quests) {
    const q = QUESTS[qid], st = p.quests[qid];
    q.obj.forEach((o, i) => {
      if (o.type === 'kill' && o.mob.includes(type) && st.prog[i] < o.count) {
        st.prog[i]++;
        UI.chat(`${o.label}: ${st.prog[i]}/${o.count}`, 'quest');
        UI.questToast(`${o.label}: ${st.prog[i]}/${o.count}`);
        if (questComplete(qid)) questDoneNotify(qid);
      }
    });
  }
  UI.refreshTracker(); updateMarkers();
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
      UI.chat(`${o.label}: ${st.prog[i]}/${o.count}`, 'quest');
      UI.questToast(`${o.label}: ${st.prog[i]}/${o.count}`);
      if (type === 'explore') sfx('questObj');
      if (questComplete(qid)) questDoneNotify(qid);
    });
  }
  UI.refreshTracker(); updateMarkers();
}
let exploreTick = 0;
function checkExplore() {
  const p = G.player;
  for (const qid in p.quests) for (const o of QUESTS[qid].obj) {
    if (o.type !== 'explore') continue;
    const L = LANDMARKS[o.spot]; if (!L) continue;
    if (Math.hypot(p.pos.x - L.pos[0], p.pos.z - L.pos[1]) < L.r) questProgress('explore', o.spot);
  }
  if (G.waypoint && Math.hypot(p.pos.x - G.waypoint.x, p.pos.z - G.waypoint.z) < 7) { UI.chat(`You have reached ${G.waypoint.name}.`, 'sys'); G.waypoint = null; }
}
function questDoneNotify(qid) {
  UI.chat(`${QUESTS[qid].name} (Complete)`, 'quest');
  sfx('questObj');
  updateMarkers();
}

// ======================================================================
// NPCs & world objects
// ======================================================================
// Quest markers: solid extruded "!" and "?" glyphs with a dark outline, spinning slowly above the NPC.
const MARKER_GEO = {};
function glyphGeometry(ch) {
  if (MARKER_GEO[ch]) return MARKER_GEO[ch];
  const shapes = [];
  if (ch === '!') {
    // slim tapered stroke with a rounded top
    const stem = new THREE.Shape();
    stem.moveTo(-0.045, 0.34); stem.lineTo(0.045, 0.34); stem.lineTo(0.085, 0.86);
    stem.absarc(0, 0.86, 0.085, 0, Math.PI, false);
    stem.lineTo(-0.045, 0.34);
    shapes.push(stem);
  } else {
    // a slender hook from the left, over the top, curling down to a short stem
    const cy = 0.7, R = 0.24, r = 0.155, a0 = Math.PI * 1.05, a1 = -Math.PI * 0.5;
    const hook = new THREE.Shape();
    hook.moveTo(Math.cos(a0) * R, cy + Math.sin(a0) * R);
    hook.absarc(0, cy, R, a0, a1, true);
    hook.lineTo(0.045, 0.36); hook.lineTo(-0.045, 0.36); hook.lineTo(-0.045, cy - r);
    hook.absarc(0, cy, r, a1, a0, false);
    hook.absarc(Math.cos(a0) * (R + r) / 2, cy + Math.sin(a0) * (R + r) / 2, (R - r) / 2, a0 + Math.PI, a0, false); // round the tail
    shapes.push(hook);
  }
  const dot = new THREE.Shape(); dot.absarc(0, 0.14, 0.075, 0, Math.PI * 2, false); shapes.push(dot);
  const g = new THREE.ExtrudeGeometry(shapes, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.018, bevelSegments: 3, curveSegments: 20 });
  g.translate(0, -0.5, -0.03); g.computeVertexNormals();
  return (MARKER_GEO[ch] = g);
}
const MARKER_MAT = {
  gold: new THREE.MeshLambertMaterial({ color: 0xffd44a, emissive: 0xd89400, emissiveIntensity: 1.1 }),
  grey: new THREE.MeshLambertMaterial({ color: 0xc8c8c8, emissive: 0x5a5a5a }),
};
const MARKER_KIND = { avail: ['!', 'gold'], done: ['?', 'gold'], prog: ['?', 'grey'], low: ['!', 'grey'] };
function makeMarker() {
  const g = new THREE.Group();
  g.userData.glyphs = {};
  for (const ch of ['!', '?']) {
    const sub = new THREE.Group();
    const body = new THREE.Mesh(glyphGeometry(ch), MARKER_MAT.gold);
    sub.add(body); sub.userData.body = body;
    g.add(sub); g.userData.glyphs[ch] = sub;
  }
  g.scale.setScalar(1.3);
  return g;
}
function setMarker(m, kind) {
  const [ch, mat] = MARKER_KIND[kind];
  for (const c in m.userData.glyphs) m.userData.glyphs[c].visible = c === ch;
  m.userData.glyphs[ch].userData.body.material = MARKER_MAT[mat];
}

export function spawnNPCs() {
  for (const id in NPCS) {
    const d = NPCS[id];
    const n = baseUnit({ kind: 'npc', npcId: id, name: d.name, title: d.title, level: 10, def: d, faction: 'friendly', radius: 0.6 });
    n.pos.set(d.pos[0], heightAt(d.pos[0], d.pos[1]), d.pos[1]); n.yaw = d.rot;
    n.baseYaw = d.rot;
    attachModel(n, makeHumanoid({ ...d.colors, weapon: d.weapon, scale: d.scale ?? 1 }));
    const mk = makeMarker();
    mk.scale.multiplyScalar(1 / n.mesh.scale.x); // same size above small NPCs (Pip) as above everyone else
    n.mesh.add(mk); n.marker = mk;
    G.npcs.push(n); G.units.push(n);
    UI.createNameplate(n);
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
    n.marker.visible = !!kind;
    n.questMarker = kind;
    if (kind) setMarker(n.marker, kind);
  }
}

function updateNPC(n, dt) {
  const p = G.player;
  const d = dist2d(n.pos, p.pos);
  const target = d < 8 ? Math.atan2(p.pos.x - n.pos.x, p.pos.z - n.pos.z) : n.baseYaw;
  n.yaw = turnTo(n.yaw, target, dt * 4);
  n.mesh.rotation.y = n.yaw;
  animateModel(n.model, dt, { speed: 0, attack: -1 }, G.t);
  if (n.marker.visible) {
    const s = n.mesh.scale.x;
    n.marker.position.y = (n.model.height + 1.0 + Math.sin(G.t * 2.5) * 0.1) / s;
    n.marker.rotation.y = G.t * 0.9 - n.mesh.rotation.y; // spin in world space, independent of where the NPC faces
  }
}

export function spawnObjects() {
  for (const def of OBJECT_SPAWNS) {
    for (const [x, z] of def.pts) {
      const g = new THREE.Group();
      if (def.model === 'cat') {
        const fur = new THREE.MeshLambertMaterial({ color: 0xd8904a, flatShading: true });
        const add = (geo, x, y, z, m = fur) => { const k = new THREE.Mesh(geo, m); k.position.set(x, y, z); k.castShadow = true; g.add(k); return k; };
        add(new THREE.BoxGeometry(0.3, 0.28, 0.6), 0, 0.62, 0);
        add(new THREE.BoxGeometry(0.28, 0.26, 0.26), 0, 0.82, 0.32);
        for (const s of [-1, 1]) { const e = add(new THREE.ConeGeometry(0.06, 0.14, 4), s * 0.09, 1.0, 0.32); e.rotation.y = Math.PI / 4; }
        const tail = add(new THREE.BoxGeometry(0.07, 0.07, 0.5), 0, 0.85, -0.42); tail.rotation.x = -0.9;
        for (const [x, z] of [[-0.1, 0.2], [0.1, 0.2], [-0.1, -0.2], [0.1, -0.2]]) add(new THREE.BoxGeometry(0.07, 0.22, 0.07), x, 0.45, z);
        for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.05, 0.02), s * 0.07, 0.86, 0.455, new THREE.MeshBasicMaterial({ color: 0x40ff60 }));
        g.rotation.y = 2.2;
      } else if (def.item === 'grain_sack') {
        const s = new THREE.Mesh(new THREE.SphereGeometry(0.55, 7, 5), new THREE.MeshLambertMaterial({ color: 0xc8b080, flatShading: true }));
        s.scale.set(1, 1.2, 0.85); s.position.y = 0.6; g.add(s);
        const tie = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.25, 0.3, 6), new THREE.MeshLambertMaterial({ color: 0x8a6a40 }));
        tie.position.y = 1.3; g.add(tie);
      } else {
        const h = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.2), new THREE.MeshLambertMaterial({ color: 0x6a4a2a }));
        h.position.y = 0.12; h.rotation.y = 0.5; g.add(h);
        const hd = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.1, 0.1), new THREE.MeshLambertMaterial({ color: 0x888888 }));
        hd.position.set(Math.sin(0.5) * 0.6, 0.12, Math.cos(0.5) * 0.6); hd.rotation.y = 0.5; g.add(hd);
      }
      const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), new THREE.MeshBasicMaterial({ color: 0xffe066 }));
      spark.position.y = 1.9; g.add(spark);
      const hb = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 1.8, 8), HITMAT); hb.position.y = 0.9; g.add(hb);
      g.position.set(x, heightAt(x, z) + (def.model === 'cat' ? 0.05 : 0), z);
      G.scene.add(g);
      const o = { kind: 'object', def, name: def.name, pos: g.position, mesh: g, spark, active: true, respawnAt: 0 };
      hb.userData.object = o; G.pickables.push(hb);
      G.objects.push(o);
    }
  }
}
export function objectUsable(o) {
  if (o.kind === 'node') return canGather(o).ok;
  return o.active && G.player.quests[o.def.quest] && !questComplete(o.def.quest);
}
export function startCollect(o) {
  if (o.kind === 'node') return startGather(o);
  const p = G.player;
  if (!objectUsable(o)) return;
  if (dist2d(p.pos, o.pos) > 5) return err('You are too far away');
  if (p.cast) return;
  p.cast = { id: '_collect', name: 'Collecting', start: G.t, end: G.t + 1.5, obj: o, pos: p.pos.clone() };
  UI.castBar(p.cast);
}
function collectObject(o) {
  if (!objectUsable(o)) return;
  if (!addItem(o.def.item, 1)) return err('Inventory is full');
  o.active = false; o.mesh.visible = false; o.respawnAt = G.t + 30;
  sfx('loot');
}

// ======================================================================
// Effects & projectiles
// ======================================================================
export function projectile(src, tgt, color, size, onHit) {
  const hot = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.35).multiplyScalar(2.6);
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(size * 0.75, 1), new THREE.MeshBasicMaterial({ color: hot }));
  const glow = new THREE.Mesh(new THREE.IcosahedronGeometry(size * 1.7, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.6), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.add(glow);
  m.position.copy(src.pos); m.position.y += (src.model ? src.model.height * 0.7 : 1.5);
  if (src.model && src.model.handR) { src.model.handR.getWorldPosition(m.position); }
  G.scene.add(m);
  const hsl = new THREE.Color(color).getHSL({}), school = hsl.h > 0.45 && hsl.h < 0.75 ? 'frost' : hsl.h < 0.15 || hsl.h > 0.9 ? 'fire' : 'arcane';
  sfx('launch', { school, pos: src === G.player ? null : src.pos, vol: src === G.player ? 1 : 0.7 });
  G.projectiles.push({ mesh: m, tgt, onHit, speed: 32, color: new THREE.Color(color), size, school, near: dist2d(src.pos, G.player.pos) < 90 });
}
/** Sparkles around a casting unit's hands. */
const _hp = new THREE.Vector3();
export function castFx(u) {
  if (!u.cast || !u.model || !u.model.handR || u.cast.id === '_collect' || u.cast.id === '_gather' || u.cast.id === '_craft') return;
  if (dist2d(u.pos, G.player.pos) > 60) return;
  const id = u.cast.id || '', nm = (u.cast.name || '').toLowerCase();
  const color = /frost|shard|nova/.test(id + nm) ? 0x8fd8ff : /bolt|fire|pyro|flame/.test(id + nm) ? 0xff7a2a : 0xd9a0ff;
  for (const h of [u.model.handL, u.model.handR]) { h.getWorldPosition(_hp); FX.channel(_hp, color, 1); }
}
function ringEffect(pos, color, radius, dur) {
  const m = groundRing(0.85, 1, color, 0.8), cx = pos.x, cz = pos.z;
  m.userData.update(cx, cz, 0.5, 0.15);
  G.scene.add(m);
  G.effects.push({ mesh: m, t0: G.t, dur, update: (k) => { m.userData.update(cx, cz, 0.5 + k * radius, 0.15); m.material.opacity = 0.8 * (1 - k); } });
  if (radius >= 5) FX.ring(pos, color, radius); else FX.spiral(pos, color, 30, 3);
}
function burstEffect(pos, color) {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }));
  m.position.copy(pos); m.position.y += 1.2; G.scene.add(m);
  G.effects.push({ mesh: m, t0: G.t, dur: 0.4, update: (k) => { m.scale.setScalar(0.3 + k * 2); m.material.opacity = 0.8 * (1 - k); } });
  FX.burst(pos, color, 40, { size: 0.45, speed: 8 });
}
export function pillarEffect(pos, color, follow = G.player) {
  FX.spiral(pos, color, 90, 6);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 14, 16, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
  m.position.copy(pos); m.position.y += 7; G.scene.add(m);
  G.effects.push({ mesh: m, t0: G.t, dur: 1.8, follow: true, update: (k) => { m.material.opacity = 0.5 * (1 - k); m.scale.set(1 + k, 1, 1 + k); m.position.x = follow.pos.x; m.position.z = follow.pos.z; } });
}

let wardMesh = null, targetRing = null, lootSparkles = [];
function updateEffects(dt) {
  for (let i = G.projectiles.length - 1; i >= 0; i--) {
    const pr = G.projectiles[i];
    const tp = pr.tgt.pos.clone(); tp.y += (pr.tgt.model ? pr.tgt.model.height * 0.6 : 1);
    const d = pr.mesh.position.distanceTo(tp);
    if (d < 0.6 || pr.tgt.dead && d < 1.5) {
      G.scene.remove(pr.mesh); G.projectiles.splice(i, 1);
      if (pr.near) sfx('impact', { school: pr.school, pos: pr.tgt === G.player ? null : pr.tgt.pos });
      if (pr.near) FX.burst(pr.tgt.pos, pr.color, Math.round(14 + pr.size * 30), { y: pr.tgt.model ? pr.tgt.model.height * 0.6 : 1, size: 0.25 + pr.size * 0.4, speed: 5 });
      if (!pr.tgt.dead || pr.tgt === G.player) pr.onHit();
      continue;
    }
    pr.mesh.position.add(tp.sub(pr.mesh.position).normalize().multiplyScalar(Math.min(d, pr.speed * dt)));
    pr.mesh.rotation.x += dt * 8; pr.mesh.rotation.y += dt * 6;
    if (pr.near) FX.trail(pr.mesh.position, pr.color, pr.size * 1.1);
  }
  for (let i = G.effects.length - 1; i >= 0; i--) {
    const e = G.effects[i], k = (G.t - e.t0) / e.dur;
    if (k >= 1) { G.scene.remove(e.mesh); G.effects.splice(i, 1); continue; }
    e.update(k);
  }
  // ward bubble
  const p = G.player;
  const ward = p.auras.find(a => a.absorb);
  if (!wardMesh) {
    wardMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4, 1), new THREE.MeshBasicMaterial({ color: 0xbb77ff, transparent: true, opacity: 0.18, depthWrite: false }));
    G.scene.add(wardMesh);
  }
  wardMesh.visible = !!ward && !p.dead;
  if (ward) { wardMesh.position.copy(p.pos); wardMesh.position.y += 1.1; wardMesh.rotation.y += dt; }
  // target ring
  if (!targetRing) {
    targetRing = groundRing(0.9, 1.05, 0xff3333, 0.85); G.scene.add(targetRing);
  }
  const t = G.target;
  targetRing.visible = !!t && t.mesh && t.mesh.visible;
  if (targetRing.visible) {
    const r = (t.radius || 0.6) + 0.5;
    if (t.pos.y < heightAt(t.pos.x, t.pos.z) - 1) { targetRing.position.set(t.pos.x, t.pos.y + 0.12, t.pos.z); } // swimming: stay at the unit
    else targetRing.userData.update(t.pos.x, t.pos.z, r);
    targetRing.material.color.setHex(t.kind === 'mob' ? (t.dead ? 0x888888 : 0xff3333) : 0x33ff55);
  }
  // loot sparkles
  const lootables = G.mobs.filter(m => m.dead && m.loot && m.mesh.visible);
  while (lootSparkles.length < lootables.length) {
    const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), new THREE.MeshBasicMaterial({ color: 0xffdd55 }));
    G.scene.add(s); lootSparkles.push(s);
  }
  lootSparkles.forEach((s, i) => {
    const m = lootables[i];
    s.visible = !!m;
    if (m) { s.position.set(m.pos.x, m.pos.y + 1.4 + Math.sin(G.t * 3 + i) * 0.15, m.pos.z); s.rotation.y += dt * 3; }
  });
  // objects
  for (const o of G.objects) {
    if (!o.active && G.t >= o.respawnAt) { o.active = true; o.mesh.visible = true; }
    o.spark.visible = objectUsable(o);
    o.spark.rotation.y += dt * 2; o.spark.position.y = 1.9 + Math.sin(G.t * 3) * 0.12;
  }
}

// ======================================================================
// Player update
// ======================================================================
export function updatePlayer(dt, input) {
  const p = G.player;
  p.inCombat = !p.dead && G.mobs.some(m => m.state === 'combat' && m.target === p);
  if (p.inCombat) p.lastCombat = G.t;
  tickAuras(p);
  if (p.dead) { animateModel(p.model, dt, { dead: true }, G.t); p.mesh.position.copy(p.pos); return; }

  const prev = p.pos.clone();
  let speed = 0;
  // charge movement
  if (p.charging) {
    const t = p.charging.target;
    const d = dist2d(p.pos, t.pos);
    if (t.dead || G.t > p.charging.until || d <= 1.2 + t.radius + p.radius) {
      if (!t.dead && d <= 3 + t.radius) {
        applyAura(t, { id: 'charge_stun', name: 'Charge Stun', icon: 'stun:#ff4', debuff: true, dur: 1.5, stun: true, src: p });
        strikeSound(p, t, 'hit', 'charge');
        engage(t, p);
      }
      p.charging = null;
    } else {
      const dx = t.pos.x - p.pos.x, dz = t.pos.z - p.pos.z;
      const s = Math.min(d, 32 * dt);
      p.pos.x += dx / d * s; p.pos.z += dz / d * s; faceTarget(p, t); speed = 12;
    }
  } else {
    const rooted = hasAura(p, 'root') || hasAura(p, 'stun');
    if (input.steer) p.yaw = input.camYaw;
    else p.yaw += input.turn * dt * 2.8;
    let mx = input.strafe, mz = input.fwd;
    if (input.autorun && mz === 0) mz = 1;
    if ((mx || mz) && !rooted) {
      const len = Math.hypot(mx, mz); mx /= len; mz /= len;
      let sp = mz < 0 ? 4.5 : 7.5;
      if (p.swimming) sp *= 0.65;
      sp *= slowFactor(p);
      const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), rx = -Math.cos(p.yaw), rz = Math.sin(p.yaw);
      const step = sp * dt;
      const nx = p.pos.x + (fx * mz + rx * mx) * step, nz = p.pos.z + (fz * mz + rz * mx) * step;
      const h0 = heightAt(p.pos.x, p.pos.z), h1 = heightAt(nx, nz);
      if ((h1 - h0) / step < 1.6 || p.swimming || h1 < h0) { p.pos.x = nx; p.pos.z = nz; }
      speed = sp * (mz < 0 ? -1 : 1);
    }
    collide(p.pos, p.radius);
  }
  p.moving = dist2d(prev, p.pos) > 0.001;
  if (p.moving) {
    if (p.cast) interruptCast();
    if (p.auras.some(a => a.food || a.drink)) removeAura(p, a => a.food || a.drink);
  }

  // vertical
  const ground = heightAt(p.pos.x, p.pos.z);
  p.swimming = isWater(p.pos.x, p.pos.z) && ground < WATER_Y - 1.4;
  if (p.swimming) {
    const ty = WATER_Y - 1.35;
    p.pos.y += (ty - p.pos.y) * Math.min(1, dt * 6); p.vy = 0; p.onGround = false;
  } else {
    if (input.jump && p.onGround) { p.vy = 8.5; p.onGround = false; sfx('jump'); if (p.cast) interruptCast(); }
    p.vy -= 24 * dt;
    p.pos.y += p.vy * dt;
    if (p.pos.y <= ground) { p.pos.y = ground; p.vy = 0; p.onGround = true; }
    else if (p.onGround && p.pos.y - ground < 0.7 && p.vy <= 0) { p.pos.y = ground; p.vy = 0; }
    else p.onGround = false;
  }

  // casting
  if (p.cast && G.t >= p.cast.end) finishCast();

  // auto attack
  const t = G.target;
  if (p.autoAttack && t && !t.dead && isHostile(t) && !p.charging) {
    if (inMeleeRange(p, t)) {
      if (!p.moving && !input.steer) p.yaw = turnTo(p.yaw, Math.atan2(t.pos.x - p.pos.x, t.pos.z - p.pos.z), dt * 10);
      if (G.t >= p.nextSwing && !p.cast) {
        if (facingDiff(p, t) > 1.6) { if (G.t - (p.lastFaceErr || 0) > 2) { err('You are facing the wrong way!'); p.lastFaceErr = G.t; } }
        else {
          p.nextSwing = G.t + p.stats.wpn[2];
          p.attackStart = G.t;
          if (Math.random() < 0.06) { UI.floatText(t, 'Miss', 'miss'); engage(t, p); strikeSound(p, t, 'miss'); }
          else {
            const c = Math.random() < p.stats.crit;
            dealDamage(p, t, weaponDamage(p) * (c ? 2 : 1), { school: 'physical', crit: c });
            if (p.cls === 'warrior') p.res = Math.min(100, p.res + (9 + p.level * 0.6) * (c ? 2 : 1));
            strikeSound(p, t, c ? 'crit' : 'hit');
          }
        }
      }
    }
  } else if (p.autoAttack && (!t || t.dead)) p.autoAttack = false;

  // regen
  const ooc = !p.inCombat && G.t - p.lastCombat > 4;
  if (ooc && !p.auras.some(a => a.food)) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.012 * dt);
  if (p.cls === 'mage') {
    const rate = G.t - p.lastManaSpend > 5 ? 0.022 : 0.004;
    p.res = Math.min(p.maxRes, p.res + p.maxRes * rate * dt);
  } else if (ooc) p.res = Math.max(0, p.res - 2.5 * dt);

  p.mesh.position.copy(p.pos);
  p.mesh.rotation.y = p.yaw;
  const atk = G.t - p.attackStart < 0.45 ? (G.t - p.attackStart) / 0.45 : -1;
  animateModel(p.model, dt, {
    speed: speed, attack: atk, cast: !!p.cast && p.cast.id !== '_collect' && p.cast.id !== '_gather' && !(p.cast.id === '_craft' && p.cast.recipe[0] !== 'a'), air: !p.onGround && !p.swimming, swim: p.swimming,
    sit: p.auras.some(a => a.food || a.drink),
  }, G.t);
  if (p.swimming) p.model.body.position.y = 0;
  castFx(p);
  // footstep dust / landing puffs
  const step = Math.floor(p.model.phase / Math.PI);
  if (step !== p.lastStep && Math.abs(speed) > 0.5 && (p.onGround || p.swimming)) {
    if (p.swimming) sfx('step', { surface: 'water', vol: 0.8 });
    else { sfx('step', { surface: roadDist(p.pos.x, p.pos.z) < 4 ? 'dirt' : 'grass' }); if (Math.abs(speed) > 4) FX.dust(p.pos, 2, 0.45); }
  }
  p.lastStep = step;
  if (p.onGround && p.wasAir && !p.swimming) { FX.dust(p.pos, 7, 0.6); sfx('land'); }
  if (p.swimming && !p.wasSwim) sfx('splash');
  p.wasAir = !p.onGround; p.wasSwim = p.swimming;
}

// ======================================================================
// Main tick
// ======================================================================
export function updateGame(dt, input) {
  G.t += dt;
  updatePlayer(dt, input);
  exploreTick -= dt; if (exploreTick <= 0) { exploreTick = 0.4; checkExplore(); }
  updateCity(dt);
  updateNodes();
  for (const m of G.mobs) {
    // cull far idle mobs from heavy updates
    if (m.state === 'idle' && dist2d(m.pos, G.player.pos) > 120) { if (G.t >= (m.farTick || 0)) m.farTick = G.t + 1; else continue; }
    updateMob(m, dt);
  }
  for (const n of G.npcs) updateNPC(n, dt);
  updateBots(dt);
  updateEffects(dt);
  if (G.target && G.target.kind === 'mob' && G.target.dead && !G.target.mesh.visible) setTarget(null);
  if (G.loot && (dist2d(G.loot.pos, G.player.pos) > 7 || !G.loot.loot)) { G.loot = null; UI.closeLoot(); }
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
  const cands = G.mobs.filter(m => !m.dead && m.mesh.visible && dist2d(m.pos, p.pos) < 40).filter(m => {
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
export function saveGame() {
  const p = G.player; if (!p) return;
  const data = {
    name: p.name, cls: p.cls, level: p.level, xp: p.xp, money: p.money, hp: Math.max(1, Math.round(p.hp)), res: Math.round(p.res),
    bag: p.bag, equip: p.equip, quests: p.quests, done: p.done, title: p.title || null, prof: p.prof || {},
    pos: p.dead ? GRAVEYARD : [p.pos.x, p.pos.z], yaw: p.yaw,
  };
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch (e) { /* storage unavailable */ }
}
export function loadSave() {
  try { const s = localStorage.getItem(SAVE_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; }
}
export function deleteSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ } }
