// Action combat (see docs/combat.md): attacks go where you aim, enemies telegraph theirs, and stamina
// decides how much you can attack, block and dodge. Everything here works on any "actor" (the player
// and the simulated players), so bots fight by exactly the rules you do.
//
// An actor's action (u.act) runs through its timeline: a wind-up, the moment its shape is checked
// against everyone in it, and a recovery. Dodges move the actor and make it untouchable for a while;
// blocks turn away hits from the front, and a block raised just before a hit parries it. Enemies have
// poise that hits wear down: when it breaks they're staggered, and staggered enemies take double damage.
// Shots (u -> shot()) fly straight or lobbed and can miss.
import * as THREE from 'three';
import {
  G, dealDamage, engage, applyAura, strike, dist2d, turnTo, hasAura, removeAura, heal, weaponDamage, err, setTarget, asPlayer,
} from './game.js';
import { emit, emitLoud } from './events.js';
import { heightAt, collide, surfaceAt } from './terrain.js';

const rand = (a, b) => a + Math.random() * (b - a);
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const D2R = Math.PI / 180;

// ---------------------------------------------------------------- the moves
// windup: until the hit; hit: when the shape is checked (s); total: how long the move lasts; combo: from
// when another press chains into the next move. dmg: x the actor's hit damage. arc (degrees), reach (m).
// stag: poise damage. stam: stamina. slow: movement while doing it. swing: the animation.
export const MOVES = {
  warrior: {
    light: [
      { name: 'Slash', hit: 0.2, total: 0.52, combo: 0.26, dmg: 1.0, arc: 110, reach: 2.7, stag: 12, stam: 12, slow: 0.35, swing: 'r2l' },
      { name: 'Back-slash', hit: 0.2, total: 0.52, combo: 0.26, dmg: 1.0, arc: 110, reach: 2.7, stag: 12, stam: 12, slow: 0.35, swing: 'l2r' },
      { name: 'Thrust', hit: 0.26, total: 0.7, combo: 99, dmg: 1.6, arc: 50, reach: 3.1, stag: 24, stam: 14, slow: 0.3, swing: 'thrust', lunge: 1.2 },
    ],
    heavy: { name: 'Overhead Chop', hit: 0.5, total: 1.05, dmg: 2.2, arc: 70, reach: 3.0, stag: 45, stam: 26, slow: 0.15, swing: 'overhead', knock: 3, heavy: true },
    block: { arc: 140, parry: 0.25, power: (L) => 11 + 4 * L, slow: 0.5, stamPer: 0.55 },
    dodge: { kind: 'roll', dur: 0.55, iframes: [0.04, 0.42], dist: 5.2, stam: 18 },
  },
  mage: {
    // firebolt: hold to charge (see castSpell)
    bolt: { name: 'Firebolt', minCast: 0.45, charge: 1.0, recover: 0.4, slow: 0.5, speed: 40, school: 'fire', color: 0xff6a1a },
    heavy: { name: 'Frost Shard', windup: 0.35, total: 0.6, slow: 0.4, speed: 55, school: 'frost', color: 0x88ccff, cd: 2.0 },
    block: { arc: 140, parry: 0.25, power: (L) => 4 + 1.5 * L, slow: 0.5, stamPer: 0.8 },
    dodge: { kind: 'blink', dur: 0.35, iframes: [0.0, 0.3], dist: 5.5, stam: 18 },
  },
};
export const STAMINA = { base: 80, perLevel: 4, regen: 30, delay: 0.8, sprint: 9 };

const isActor = (u) => u && (u.kind === 'player' || u.kind === 'bot');
const kitOf = (u) => MOVES[u.cls] || MOVES.warrior;
/** The damage one hit of this actor's weapon does (before the move's multiplier). */
export function hitDamage(u) {
  if (u.kind === 'player') return weaponDamage(u) * (u.cls === 'warrior' ? 0.85 : 0.75);
  return (8 + u.level * 5) * rand(0.85, 1.15) * 0.75; // bots: their old swing, spread over the combo
}
export function spellPower(u) { return u.kind === 'player' ? (u.stats.sp || 0) : u.level * 4; }

// ---------------------------------------------------------------- actors
export function initActor(u) {
  u.maxStam = STAMINA.base + STAMINA.perLevel * (u.level || 1);
  if (u.stam == null) u.stam = u.maxStam;
  u.act = null; u.blocking = false; u.blockStart = -10; u.iframeUntil = 0; u.lastStam = -10; u.combo = 0;
  u.cds = u.cds || {};
}
function spendStam(u, n) { u.stam = Math.max(0, u.stam - n); u.lastStam = G.t; }
export function hasStam(u, n) { return u.stam >= Math.min(n, u.maxStam * 0.25) || u.stam >= n; }
const busy = (u) => u.act && G.t < u.act.t0 + u.act.total;
export function staggered(u) { return u.staggerUntil && G.t < u.staggerUntil; }

/** Attack-button press. Returns true if something started (or was queued as the next combo hit). */
export function pressLight(u, aim) {
  if (u.dead || staggered(u)) return false;
  if (u.cls === 'mage') return startBolt(u, aim);
  const a = u.act;
  if (a && a.kind === 'light' && G.t - a.t0 >= a.move.combo * 0.6) { a.queued = true; a.queuedAim = aim; return true; }
  if (busy(u)) return false;
  // a press soon after a swing ends carries on the combo
  const i = u.lastLightEnd && G.t - u.lastLightEnd < 0.35 ? (u.combo + 1) % 3 : 0;
  return startMove(u, 'light', kitOf(u).light[i], aim, i);
}
export function pressHeavy(u, aim) {
  if (u.dead || staggered(u) || busy(u)) return false;
  if (u.cls === 'mage') {
    const mv = kitOf(u).heavy;
    if ((u.cds.frost_shard || 0) > G.t) return false;
    const cost = 10 + Math.round(2.5 * u.level);
    if (!spendMana(u, cost)) return false;
    u.cds.frost_shard = G.t + mv.cd;
    u.act = { kind: 'heavy', move: mv, t0: G.t, total: mv.total, aim, hitDone: false, slow: mv.slow };
    faceAim(u, aim); emit('sound', 'cast', { dur: mv.windup, school: 'frost', pos: u.kind === 'player' ? null : u.pos });
    return true;
  }
  return startMove(u, 'heavy', kitOf(u).heavy, aim, 0);
}
function startMove(u, kind, mv, aim, i) {
  if (!hasStam(u, mv.stam)) { if (u.kind === 'player') err('Not enough stamina'); return false; }
  spendStam(u, mv.stam);
  u.combo = i;
  u.blocking = false;
  u.act = { kind, move: mv, t0: G.t, total: mv.total, aim, hitDone: false, slow: mv.slow, combo: i };
  u.attackStart = G.t; u.attackKind = mv.swing; u.attackLen = mv.total;
  faceAim(u, aim);
  return true;
}
function faceAim(u, aim) { if (aim && aim.yaw != null) u.yaw = aim.yaw; }

export function setBlock(u, on) {
  const kit = kitOf(u);
  if (on && !u.blocking && !busy(u) && !staggered(u) && !u.dead) { u.blocking = true; u.blockStart = G.t; }
  else if (!on && u.blocking) u.blocking = false;
  if (u.blocking && busy(u)) u.blocking = false;
  return kit.block;
}

/** Dodge (a roll; a blink for mages) toward a direction (yaw), or backwards when null. */
export function pressDodge(u, dirYaw) {
  if (u.dead || staggered(u)) return false;
  if (busy(u) && !(u.act.kind === 'light' && G.t - u.act.t0 > u.act.move.hit + 0.05)) return false; // you can roll out of a swing once it's landed
  const mv = kitOf(u).dodge;
  if (!hasStam(u, mv.stam)) { if (u.kind === 'player') err('Not enough stamina'); return false; }
  spendStam(u, mv.stam);
  const yaw = dirYaw ?? u.yaw + Math.PI;
  u.blocking = false;
  u.act = { kind: 'dodge', move: mv, t0: G.t, total: mv.dur, yaw, from: u.pos.clone(), slow: 0 };
  u.iframeUntil = G.t + mv.iframes[1]; u.iframeFrom = G.t + mv.iframes[0];
  if (mv.kind === 'blink') {
    // a blink: gone now, there a moment later
    const to = blinkTarget(u, yaw, mv.dist);
    emit('fx', 'blink', { from: u.pos.clone(), to: to.clone() });
    emit('sound', 'blink', { pos: u.kind === 'player' ? null : u.pos });
    u.act.to = to;
  } else emit('sound', 'roll', { pos: u.kind === 'player' ? null : u.pos });
  return true;
}
function blinkTarget(u, yaw, dist) {
  const p = new THREE.Vector3(u.pos.x, u.pos.y, u.pos.z);
  for (let d = dist; d > 0.5; d -= 0.5) {
    const x = u.pos.x + Math.sin(yaw) * d, z = u.pos.z + Math.cos(yaw) * d, q = { x, z, y: u.pos.y };
    collide(q, u.radius || 0.5);
    if (Math.hypot(q.x - x, q.z - z) < 0.05 && Math.abs(heightAt(x, z) - u.pos.y) < 3) { p.set(x, surfaceAt(x, z, u.pos.y + 1), z); break; }
  }
  return p;
}

function spendMana(u, cost) {
  if (u.kind !== 'player') return true; // bots: no mana bookkeeping
  if (u.res < cost) { err('Not enough mana'); return false; }
  u.res -= cost; u.lastManaSpend = G.t; return true;
}

// ---------------------------------------------------------------- the mage's bolt: tap, or hold to charge
function startBolt(u, aim) {
  if (busy(u)) return false;
  const mv = kitOf(u).bolt;
  if (u.kind === 'player' && u.res < 7 + 1.5 * u.level) { err('Not enough mana'); return false; }
  u.blocking = false;
  u.act = { kind: 'cast', move: mv, t0: G.t, total: 99, aim, charging: true, slow: mv.slow };
  u.cast = { id: '_bolt', name: 'Firebolt', start: G.t, end: G.t + mv.minCast, charge: true };
  faceAim(u, aim);
  emit('sound', 'cast', { dur: 1.2, school: 'fire', pos: u.kind === 'player' ? null : u.pos });
  return true;
}
/** The attack button let go: a charging bolt is released. */
export function releaseLight(u, aim) {
  const a = u.act;
  if (!a || a.kind !== 'cast' || !a.charging) return;
  a.release = true; if (aim) a.aim = aim;
}
export function chargeOf(u) {
  const a = u.act; if (!a || a.kind !== 'cast') return 0;
  return Math.max(0, Math.min(1, (G.t - a.t0 - 0.25) / a.move.charge));
}
function fireBolt(u, a) {
  const mv = a.move, k = chargeOf(u), L = u.level, sp = spellPower(u);
  const cost = Math.round(7 + 1.5 * L + k * (6 + L));
  if (!spendMana(u, cost)) { u.act = null; u.cast = null; return; }
  const dmg = (3.5 + 1.3 * L + sp * 0.2) * (1 + 1.3 * k) * rand(0.9, 1.1);
  const radius = 1.0 + 2.2 * k;
  shot(u, { aim: a.aim, speed: mv.speed, size: 0.3 + 0.35 * k, color: mv.color, school: 'fire', range: 45,
    onHit: (tgt, pos) => explode(u, pos, radius, dmg, { school: 'fire', stag: 4 + 18 * k, direct: tgt, ability: k > 0.6 ? 'Fireball' : 'Firebolt', crit: Math.random() < (u.stats?.crit || 0.05) }) });
  u.attackStart = G.t; u.attackKind = 'cast';
  u.act = { kind: 'recover', t0: G.t, total: mv.recover, slow: mv.slow };
  u.cast = null;
}
function fireShard(u, a) {
  const L = u.level, sp = spellPower(u), dmg = (7 + 3 * L + sp * 0.35) * rand(0.9, 1.1);
  shot(u, { aim: a.aim, speed: a.move.speed, size: 0.22, color: a.move.color, school: 'frost', range: 40, pierce: true,
    onHit: (tgt) => { if (tgt) { hitMob(u, tgt, { stag: 6, ability: 'Frost Shard' }, dmg, { school: 'frost' }); if (!tgt.dead) applyAura(tgt, { id: 'chill', name: 'Frost Shard', icon: 'snow:#9df', debuff: true, dur: 5, slow: 0.55, src: u }); } } });
  u.attackStart = G.t; u.attackKind = 'cast';
}

// ---------------------------------------------------------------- per-tick
/** Advance an actor's action. Returns the movement multiplier (0 = can't walk; dodges move it themselves). */
export function updateActor(u, dt) {
  if (u.dead) { u.act = null; u.blocking = false; return 0; }
  // stamina comes back once you stop spending it (slower while blocking)
  const shout = hasAura(u, 'shout') ? 1.5 : 1;
  if (G.t - u.lastStam > STAMINA.delay && !u.sprinting) u.stam = Math.min(u.maxStam, u.stam + STAMINA.regen * shout * (u.blocking ? 0.5 : 1) * dt);
  if (staggered(u)) { u.blocking = false; return 0; }
  const a = u.act;
  if (!a) return u.blocking ? kitOf(u).block.slow : 1;
  const t = G.t - a.t0;
  if (a.kind === 'light' || a.kind === 'heavy') {
    const mv = a.move;
    if (u.cls === 'mage' && a.kind === 'heavy') { if (!a.hitDone && t >= mv.windup) { a.hitDone = true; fireShard(u, a); } }
    else {
      if (mv.lunge && t < mv.hit) step(u, u.yaw, mv.lunge / mv.hit * dt);
      if (!a.hitDone && t >= mv.hit) { a.hitDone = true; swingHits(u, mv); }
    }
    if (a.queued && t >= mv.combo && a.kind === 'light') {
      const next = (a.combo + 1) % 3; u.act = null;
      startMove(u, 'light', kitOf(u).light[next], a.queuedAim || a.aim, next);
      return u.act ? u.act.slow : 1;
    }
    if (t >= a.total) { if (a.kind === 'light') u.lastLightEnd = G.t; u.act = null; }
    return a.slow;
  }
  if (a.kind === 'cast') {
    if (a.release && t >= a.move.minCast) fireBolt(u, a);
    else if (u.cast) u.cast.end = G.t + Math.max(0, a.move.minCast - t);
    return a.move.slow;
  }
  if (a.kind === 'dodge') {
    const mv = a.move, k = Math.min(1, t / mv.dur);
    if (mv.kind === 'blink') { if (t >= 0.08 && a.to) { u.pos.copy(a.to); a.to = null; } }
    else step(u, a.yaw, mv.dist / mv.dur * dt * (1.25 - 0.5 * k)); // fast at first, easing out
    if (t >= a.total) u.act = null;
    return 0;
  }
  if (a.kind === 'skill') { a.update?.(t, dt); if (t >= a.total) u.act = null; return a.slow ?? 0.3; }
  if (a.kind === 'recover') { if (t >= a.total) u.act = null; return a.slow; }
  return 1;
}
function step(u, yaw, d) {
  const nx = u.pos.x + Math.sin(yaw) * d, nz = u.pos.z + Math.cos(yaw) * d;
  const h0 = surfaceAt(u.pos.x, u.pos.z, u.pos.y), h1 = surfaceAt(nx, nz, u.pos.y);
  if (h1 - h0 < 1.2) { u.pos.x = nx; u.pos.z = nz; }
  collide(u.pos, u.radius || 0.5);
}

// ---------------------------------------------------------------- hitting things
/** Hostile units an actor can hit. */
export function foesOf(u) {
  if (isActor(u)) return G.mobs.filter(m => !m.dead && !m.hidden && m.state !== 'evade' && !m.def.dummy || (m.def.dummy && !m.dead));
  return [...G.players, ...G.bots].filter(t => t && !t.dead && !t.hidden);
}
/** Everyone in front of an actor within an arc and reach. */
export function inArc(u, list, arcDeg, reach, yaw = u.yaw) {
  const out = [];
  for (const m of list) {
    const dx = m.pos.x - u.pos.x, dz = m.pos.z - u.pos.z, d = Math.hypot(dx, dz);
    if (d > reach + (m.radius || 0.5) || Math.abs(m.pos.y - u.pos.y) > 3) continue;
    if (d > 0.8 && Math.abs(angDiff(Math.atan2(dx, dz), yaw)) > arcDeg * D2R / 2) continue;
    out.push(m);
  }
  return out;
}
function swingHits(u, mv) {
  const hits = inArc(u, foesOf(u), mv.arc, mv.reach);
  const say = G.predicting && u === G.player ? emitLoud : emit; // (a client's own swing: its whoosh at once)
  if (!hits.length) { say('swing', u, mv.swing, false); return; }
  for (const m of hits) hitMob(u, m, mv, hitDamage(u) * mv.dmg * (mv.dmgMul || 1));
  say('swing', u, mv.swing, true);
}

/**
 * An actor's hit on an enemy: the enemy's defences (a crab's shell, a raised shield), double damage
 * while staggered, poise, knockback, and the damage itself.
 */
export function hitMob(src, m, mv, amount, o = {}) {
  if (m.dead) return;
  // multiplayer, as in Valheim: what your own swings and skills hit, and for how much, is your browser's
  // call (it sees them land at once); it tells the server (G.onClaim), which applies them (o.claimed).
  // Shots and blasts fly on the server, so those stay its own.
  if (G.predicting) { if (src === G.player && !G.inShot) G.onClaim?.(src, m, mv, amount, o, judgeStrike(src, m, mv, amount, o)); return; }
  if (src.remote && !o.claimed && !G.inShot) return;
  if (src.kind === 'player' && src !== G.player) return asPlayer(src, () => hitMob(src, m, mv, amount, o));
  const def = m.def || {};
  const j = o.claimed && o.j ? o.j : judgeStrike(src, m, mv, amount, o);
  if (j.shell && src.kind === 'player') emit('float', m, 'Shell', 'miss');
  if (j.breaks) { stagger(m, 1.6); m.guarding = false; emit('float', m, 'Guard broken!', 'crit'); }
  else if (j.blocked) { if (src.kind === 'player') emit('float', m, 'Blocked', 'miss'); if (m.ai) m.ai.countered = G.t; }
  // poise: enough hits in a short while stagger it
  if (!def.dummy && mv.stag) {
    const pm = m.maxPoise || 40;
    m.poise = (G.t - (m.poiseAt || 0) > 2.5 ? 0 : (m.poise || 0)) + mv.stag * (o.stagMul || 1);
    m.poiseAt = G.t;
    if (m.poise >= pm && !staggered(m)) { m.poise = 0; stagger(m, def.boss ? 1.4 : 2.0); }
  }
  if (mv.knock && !def.boss && !(def.scale > 1.3)) knock(m, src, mv.knock);
  if (m.state === 'idle' || m.state === 'evade') engage(m, src);
  dealDamage(src, m, j.dmg, { school: o.school || 'physical', crit: j.crit, ability: mv.ability || o.ability });
  if (!o.quiet) strike(src, m, j.crit ? 'crit' : j.outcome, mv.swing || (mv.heavy ? 'heavy' : 'normal'));
  if (src.kind === 'player') { emit('hitstop', mv.heavy ? 0.09 : 0.045); if (G.target !== m) setTarget(m); G.targetUntil = G.t + 6; }
}
/**
 * What a hit on a creature comes to (nothing changes): its defences (a crab's shell, a raised shield),
 * double damage while staggered, a critical. { dmg, outcome, crit, shell, blocked, breaks }.
 */
export function judgeStrike(src, m, mv, amount, o = {}) {
  const def = m.def || {};
  let dmg = amount, outcome = 'hit', shell = false, blocked = false, breaks = false;
  const fromYaw = Math.atan2(src.pos.x - m.pos.x, src.pos.z - m.pos.z), front = Math.abs(angDiff(fromYaw, m.yaw)) < 70 * D2R;
  if (def.shell && front && !mv.heavy && !staggered(m)) { dmg *= 0.3; outcome = 'parry'; shell = true; }
  if (m.guarding && front && !staggered(m)) {
    if (mv.heavy) breaks = true;
    else { dmg *= 0.3; outcome = 'parry'; blocked = true; }
  }
  const crit = o.crit ?? (src.kind === 'player' && Math.random() < (src.stats?.crit || 0.05));
  if (staggered(m) || breaks) dmg *= 2;
  if (crit) dmg *= 1.5;
  // out of your league: a creature above your level shrugs off part of each blow (5% a level, up to 40%)
  const gap = (m.level || 1) - (src.level || 1);
  if (gap > 0 && m.kind === 'mob') dmg *= 1 - Math.min(0.4, 0.05 * gap);
  return { dmg, outcome, crit, shell, blocked, breaks };
}
export function stagger(u, dur) {
  if (G.predicting) return;
  u.staggerUntil = G.t + dur;
  if (u.ai) { u.ai.phase = 'stagger'; u.ai.t0 = G.t; u.ai.until = G.t + dur; }
  if (u.cast) u.cast = null;
  u.act = null; u.blocking = false;
  emit('stagger', u, dur);
}
function knock(m, src, d) {
  const dx = m.pos.x - src.pos.x, dz = m.pos.z - src.pos.z, l = Math.hypot(dx, dz) || 1;
  m.knock = { x: dx / l * d * 4, z: dz / l * d * 4, until: G.t + 0.25 };
}
/** Area damage from an actor (a fireball's blast, a meteor, a thunder clap). */
export function explode(src, pos, radius, dmg, o = {}) {
  if (G.predicting) return;
  const was = G.inShot; G.inShot = true;
  try { explodeNow(src, pos, radius, dmg, o); } finally { G.inShot = was; }
}
function explodeNow(src, pos, radius, dmg, o) {
  if (o.fx !== false) emit('fx', 'blast', { pos: pos.clone(), radius, color: o.color ?? (o.school === 'frost' ? 0x9ad8ff : 0xff8a3a) });
  for (const m of foesOf(src)) {
    const d = Math.hypot(m.pos.x - pos.x, m.pos.z - pos.z);
    if (m !== o.direct && d > radius + (m.radius || 0.5)) continue;
    if (Math.abs(m.pos.y + 1 - pos.y) > radius + 2) continue;
    hitMob(src, m, { stag: o.stag || 10, ability: o.ability, swing: 'spell' }, m === o.direct ? dmg : dmg * 0.7, { school: o.school, crit: o.crit, quiet: true });
  }
}

/**
 * An enemy's hit landing on an actor (or anyone else): dodges, blocks and parries. move: the enemy's
 * move (block: false = unblockable, parry: false = can't be parried, heavy = staggers if it connects).
 * Returns 'dodge' | 'parry' | 'block' | 'hit'.
 */
export function landHit(m, tgt, move, amount, o = {}) {
  if (tgt.dead) return 'miss';
  if (tgt.kind === 'player' && tgt !== G.player) return asPlayer(tgt, () => landHit(m, tgt, move, amount, o));
  // multiplayer, as in Valheim: whether a blow on you is dodged, blocked or parried is your browser's call,
  // made when the blow lands on its screen (G.askHit sends it there; its answer comes back to settleHit)
  if (tgt.remote && !o.settled && G.askHit) { G.askHit(m, tgt, move, amount, o); return 'later'; }
  return settleHit(m, tgt, move, amount, o, judgeHit(m, tgt, move, amount));
}
/**
 * What becomes of a blow on someone, from where they stand and what they're doing (nothing changes):
 * { r: 'dodge' | 'parry' | 'block' | 'break' (the guard gives, and it lands) | 'hit' }.
 */
export function judgeHit(m, tgt, move, amount) {
  if (tgt.iframeUntil && G.t < tgt.iframeUntil && G.t >= (tgt.iframeFrom || 0)) return { r: 'dodge' };
  const kit = isActor(tgt) ? kitOf(tgt) : null;
  const fromYaw = Math.atan2(m.pos.x - tgt.pos.x, m.pos.z - tgt.pos.z), front = Math.abs(angDiff(fromYaw, tgt.yaw)) < (kit ? kit.block.arc : 140) * D2R / 2;
  if (kit && tgt.blocking && front && move.block !== false) {
    if (G.t - tgt.blockStart <= kit.block.parry && move.parry !== false) return { r: 'parry' };
    if (move.guardBreak) return { r: 'break' }; // a kick or a shove through the shield
    return tgt.stam >= blockCost(tgt, move, amount).cost ? { r: 'block' } : { r: 'break' };
  }
  return { r: 'hit' };
}
export function blockCost(tgt, move, amount) {
  const kit = kitOf(tgt), power = kit.block.power(tgt.level || 1) * (hasAura(tgt, 'shout') ? 1.2 : 1);
  const absorbed = Math.min(amount, power);
  return { absorbed, cost: absorbed * kit.block.stamPer * (move.heavy ? 1.6 : 1) };
}
/** Carry out a judged blow (j from judgeHit, here or in the player's browser). */
export function settleHit(m, tgt, move, amount, o, j) {
  if (tgt.dead) return 'miss';
  if (tgt.kind === 'player' && tgt !== G.player) return asPlayer(tgt, () => settleHit(m, tgt, move, amount, o, j));
  if (j.r === 'dodge') {
    if (tgt.kind === 'player') emit('float', tgt, 'Dodged', 'miss');
    strike(m, tgt, 'miss'); return 'dodge';
  }
  if (j.r === 'parry') {
    // a parry: nothing gets through, and the attacker reels
    spendStam(tgt, 4);
    stagger(m, m.def?.boss ? 1.5 : 2.2);
    strike(tgt, m, 'parry', 'parry');
    emit('parry', tgt, m);
    if (tgt.kind === 'player') emit('float', m, 'Parry!', 'crit');
    return 'parry';
  }
  if (j.r === 'block') {
    const { absorbed, cost } = blockCost(tgt, move, amount);
    spendStam(tgt, Math.min(cost, tgt.stam));
    strike(m, tgt, 'parry', 'block');
    if (amount - absorbed > 0.5) dealDamage(m, tgt, amount - absorbed, { school: o.school || 'physical', ability: move.name });
    else if (tgt.kind === 'player') emit('float', tgt, 'Blocked', 'miss');
    if (move.knock) push(tgt, m, move.knock * 0.4);
    return 'block';
  }
  if (j.r === 'break') {
    // out of stamina: the guard breaks
    spendStam(tgt, tgt.stam);
    stagger(tgt, 0.9);
    if (tgt.kind === 'player') emit('float', tgt, 'Guard broken!', 'pdmg');
  }
  dealDamage(m, tgt, amount, { school: o.school || 'physical', ability: move.name, noArmor: o.noArmor });
  strike(m, tgt, move.heavy ? 'crit' : 'hit', move.heavy ? 'heavy' : 'normal');
  if (move.knock) push(tgt, m, move.knock);
  if (move.heavy && isActor(tgt) && !tgt.dead) stagger(tgt, 0.6);
  if (o.root && !tgt.dead) applyAura(tgt, { id: 'pinned', name: 'Pinned', icon: 'blood:#c88', debuff: true, dur: o.root, root: true, src: m });
  if (o.dot && !tgt.dead) removeAura(tgt, a => a.id === (o.dot.id || 'poison')); // one poison at a time (a new bite refreshes it)
  if (o.dot && !tgt.dead) applyAura(tgt, { id: o.dot.id || 'poison', name: o.dot.name || 'Poison', icon: 'poison:#7c4', debuff: true, dur: 9, tick: 3, dmg: amount * o.dot.k / 3, school: 'nature', src: m });
  return 'hit';
}
function push(tgt, from, d) {
  const dx = tgt.pos.x - from.pos.x, dz = tgt.pos.z - from.pos.z, l = Math.hypot(dx, dz) || 1;
  tgt.knock = { x: dx / l * d * 4, z: dz / l * d * 4, until: G.t + 0.25 };
}
/** Knockback in flight: anyone with u.knock slides for a moment. */
export function applyKnock(u, dt) {
  if (!u.knock) return;
  if (G.t > u.knock.until) { u.knock = null; return; }
  const nx = u.pos.x + u.knock.x * dt, nz = u.pos.z + u.knock.z * dt;
  if (Math.abs(surfaceAt(nx, nz, u.pos.y) - u.pos.y) < 1.5) { u.pos.x = nx; u.pos.z = nz; }
  collide(u.pos, u.radius || 0.5);
}

// ---------------------------------------------------------------- shots
// Projectiles that fly where they were aimed: straight (spells) or lobbed (rocks, bombs), hitting the
// first foe in their way (or everyone, piercing), the ground, or nothing.
let sid = 1;
/**
 * o: { aim: {point} | {yaw, pitch}, from (Vector3), speed, grav, size, color, school, range, pierce,
 *      onHit(tgt | null, pos), hits: 'mobs' | 'actors' }
 */
export function shot(src, o) {
  if (G.predicting) return null; // (the server's shot comes in a moment)
  const from = o.from ? o.from.clone() : src.pos.clone().add(new THREE.Vector3(Math.sin(src.yaw) * 0.6, 1.45 * ((src.def?.scale) || 1), Math.cos(src.yaw) * 0.6));
  let dir;
  if (o.aim && o.aim.point) dir = o.aim.point.clone().sub(from).normalize();
  else { const yaw = o.aim?.yaw ?? src.yaw, pitch = o.aim?.pitch ?? 0; dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)); }
  if (o.grav && o.aim?.point) dir = lobDir(from, o.aim.point, o.speed, o.grav) || dir;
  const s = { id: sid++, src, pos: from, vel: dir.multiplyScalar(o.speed), grav: o.grav || 0, size: o.size || 0.3, color: o.color ?? 0xffaa55, school: o.school || 'physical',
    life: (o.range || 40) / o.speed, born: G.t, pierce: !!o.pierce, hit: new Set(), onHit: o.onHit, hits: o.hits || (isActor(src) ? 'mobs' : 'actors'), kind: 'shot' };
  G.projectiles.push(s);
  emit('projectile', s);
  return s;
}
function lobDir(from, to, v, g) {
  const dx = to.x - from.x, dz = to.z - from.z, dy = to.y - from.y, d = Math.hypot(dx, dz);
  const v2 = v * v, disc = v2 * v2 - g * (g * d * d + 2 * dy * v2);
  if (disc < 0) return null;
  const ang = Math.atan2(v2 - Math.sqrt(disc), g * d);
  return new THREE.Vector3(dx / d * Math.cos(ang), Math.sin(ang), dz / d * Math.cos(ang));
}
const _p = new THREE.Vector3();
export function updateShots(dt) {
  for (let i = G.projectiles.length - 1; i >= 0; i--) {
    const s = G.projectiles[i];
    if (s.kind !== 'shot') continue;
    const steps = Math.max(1, Math.ceil(s.vel.length() * dt / 0.5)), h = dt / steps;
    let done = false;
    for (let k = 0; k < steps && !done; k++) {
      s.vel.y -= s.grav * h;
      s.pos.addScaledVector(s.vel, h);
      const list = s.hits === 'mobs' ? G.mobs : [...G.players, ...G.bots];
      for (const u of list) {
        if (!u || u.dead || u.hidden || s.hit.has(u) || u === s.src) continue;
        if (u.kind === 'mob' && u.state === 'evade') continue;
        const r = (u.radius || 0.5) + s.size + 0.2, sc = u.def?.scale || 1;
        _p.set(u.pos.x, u.pos.y + 1.0 * sc, u.pos.z);
        const dx = s.pos.x - _p.x, dz = s.pos.z - _p.z, dy = s.pos.y - _p.y;
        if (dx * dx + dz * dz < r * r && Math.abs(dy) < 1.1 * sc + s.size) {
          s.hit.add(u);
          G.inShot = true; try { s.onHit?.(u, s.pos.clone(), s); } finally { G.inShot = false; }
          emit('impact', s, u);
          if (!s.pierce) { done = true; break; }
        }
      }
      if (!done && s.pos.y < heightAt(s.pos.x, s.pos.z) - 0.1) { G.inShot = true; try { s.onHit?.(null, s.pos.clone(), s); } finally { G.inShot = false; } emit('impact', s, null); done = true; }
    }
    if (done || G.t - s.born > s.life) { if (!done) { G.inShot = true; try { s.onHit?.(null, s.pos.clone(), s); } finally { G.inShot = false; } emit('impact', s, null); } G.projectiles.splice(i, 1); }
  }
}

// ---------------------------------------------------------------- skills (the action bar)
// Each is aimed like an attack. Costs are stamina (warrior) or mana (mage); every skill has a cooldown.
export const SKILLS = {
  // warrior
  charge: { stam: 20, cd: 12, run(u, aim) {
    const yaw = aim?.yaw ?? u.yaw; u.yaw = yaw; let hitOne = false;
    u.attackStart = G.t; u.attackKind = 'thrust';
    emit('sound', 'charge', { pos: u.kind === 'player' ? null : u.pos });
    return { total: 0.42, slow: 0, update: (t, dt) => {
      if (hitOne) return;
      step(u, yaw, 26 * dt);
      const m = inArc(u, foesOf(u), 70, 1.8, yaw)[0];
      if (m) { hitOne = true; hitMob(u, m, { stag: 999, swing: 'charge', knock: 2, ability: 'Charge' }, hitDamage(u) * 1.2); u.act.total = G.t - u.act.t0 + 0.2; }
    } };
  } },
  battle_shout: { stam: 10, cd: 30, run(u) {
    applyAura(u, { id: 'shout', name: 'Battle Shout', icon: 'horn:#fc6', buff: true, dur: 120, ap: 20 + 4 * u.level, src: u });
    emit('fx', 'ring', { pos: u.pos.clone(), color: 0xffcc55, radius: 6, dur: 0.6 }); emit('sound', 'shout', { pos: u.kind === 'player' ? null : u.pos });
    return { total: 0.5, slow: 0.6 };
  } },
  rend: { stam: 18, cd: 6, run(u, aim) {
    faceAim(u, aim); u.attackStart = G.t; u.attackKind = 'sweep';
    let done = false;
    return { total: 0.6, slow: 0.3, update: (t) => {
      if (done || t < 0.22) return; done = true;
      for (const m of inArc(u, foesOf(u), 200, 3.0)) {
        hitMob(u, m, { stag: 10, swing: 'rend', ability: 'Rend' }, hitDamage(u) * 0.8);
        if (!m.dead) applyAura(m, { id: 'rend', name: 'Rend', icon: 'blood:#c33', debuff: true, dur: 12, tick: 3, dmg: (30 + 6 * u.level) / 4, src: u, school: 'physical' });
      }
    } };
  } },
  second_wind: { stam: 0, cd: 60, run(u) {
    applyAura(u, { id: 'second_wind', name: 'Second Wind', icon: 'heart:#6f6', buff: true, dur: 6, tick: 1, heal: u.maxHp * 0.35 / 6, src: u });
    emit('sound', 'heal'); return { total: 0.3, slow: 1 };
  } },
  thunder_clap: { stam: 25, cd: 14, run(u) {
    u.attackStart = G.t; u.attackKind = 'overhead';
    let done = false;
    return { total: 0.7, slow: 0, update: (t) => {
      if (done || t < 0.35) return; done = true;
      emit('fx', 'ring', { pos: u.pos.clone(), color: 0xbbbbff, radius: 6.5, dur: 0.5 }); emit('sound', 'thunder');
      for (const m of foesOf(u)) if (dist2d(m.pos, u.pos) <= 6.5 + (m.radius || 0.5)) {
        hitMob(u, m, { stag: 45, swing: 'spell', ability: 'Thunder Clap' }, 14 + 3 * u.level, { quiet: true });
        if (!m.dead) applyAura(m, { id: 'tc', name: 'Thunder Clap', icon: 'bolt:#ccf', debuff: true, dur: 8, slow: 0.6, src: u });
      }
    } };
  } },
  execute: { stam: 30, cd: 8, run(u, aim) {
    faceAim(u, aim); u.attackStart = G.t; u.attackKind = 'thrust';
    let done = false;
    return { total: 0.85, slow: 0.1, update: (t, dt) => {
      if (t < 0.35) step(u, u.yaw, 2.4 * dt);
      if (done || t < 0.38) return; done = true;
      for (const m of inArc(u, foesOf(u), 45, 3.3)) {
        const open = staggered(m) || m.hp < m.maxHp * 0.25;
        hitMob(u, m, { stag: 30, swing: 'execute', ability: 'Execute', heavy: true }, hitDamage(u) * (open ? 4 : 1.6) / (staggered(m) ? 2 : 1));
      }
    } };
  } },
  // mage
  arcane_ward: { mana: 40, cd: 30, run(u) {
    applyAura(u, { id: 'ward', name: 'Arcane Ward', icon: 'shield:#a8f', buff: true, dur: 30, absorb: 30 + 12 * u.level, src: u });
    emit('sound', 'ward'); return { total: 0.3, slow: 1 };
  } },
  flame_burst: { mana: 35, cd: 8, run(u, aim) {
    faceAim(u, aim); u.attackStart = G.t; u.attackKind = 'cast';
    let done = false;
    return { total: 0.5, slow: 0.4, update: (t) => {
      if (done || t < 0.2) return; done = true;
      emit('fx', 'cone', { pos: u.pos.clone(), yaw: u.yaw, reach: 7, arc: 70, color: 0xff7a2a });
      for (const m of inArc(u, foesOf(u), 70, 7)) hitMob(u, m, { stag: 20, swing: 'spell', ability: 'Flame Burst' }, (16 + 5 * u.level + spellPower(u) * 0.6) * rand(0.9, 1.1), { school: 'fire', quiet: true });
    } };
  } },
  mana_surge: { mana: 0, cd: 90, run(u) {
    applyAura(u, { id: 'surge', name: 'Mana Surge', icon: 'drop:#48f', buff: true, dur: 6, tick: 1, mana: u.maxRes * 0.45 / 6, src: u });
    return { total: 0.3, slow: 1 };
  } },
  frost_nova: { mana: 45, cd: 20, run(u) {
    emit('fx', 'ring', { pos: u.pos.clone(), color: 0x99ddff, radius: 8, dur: 0.6 }); emit('sound', 'frost');
    for (const m of foesOf(u)) if (dist2d(m.pos, u.pos) <= 8 + (m.radius || 0.5)) {
      hitMob(u, m, { stag: 20, swing: 'spell', ability: 'Frost Nova' }, 10 + 2 * u.level, { school: 'frost', quiet: true });
      if (!m.dead) applyAura(m, { id: 'nova', name: 'Frost Nova', icon: 'nova:#9df', debuff: true, dur: 6, root: true, src: u });
    }
    return { total: 0.35, slow: 0 };
  } },
  pyroblast: { mana: 90, cd: 10, run(u, aim) {
    // mark a spot; a meteor falls there
    const at = aim?.point ? aim.point.clone() : u.pos.clone().add(new THREE.Vector3(Math.sin(u.yaw) * 12, 0, Math.cos(u.yaw) * 12));
    if (dist2d(at, u.pos) > 35) at.copy(u.pos).add(new THREE.Vector3(Math.sin(u.yaw) * 35, 0, Math.cos(u.yaw) * 35));
    at.y = heightAt(at.x, at.z);
    emit('fx', 'mark', { pos: at.clone(), radius: 3.5, dur: 1.0, color: 0xff6a1a });
    u.attackStart = G.t; u.attackKind = 'cast';
    const dmg = (60 + 12 * u.level + spellPower(u) * 1.5) * rand(0.9, 1.1);
    let done = false;
    return { total: 0.6, slow: 0.5, update: (t) => {
      if (done) return; done = true;
      setTimeoutSim(1.0, () => {
        explode(u, at, 3.5, dmg, { school: 'fire', stag: 60, ability: 'Pyroblast', color: 0xff6a1a });
        emit('sound', 'thunder');
        for (const m of foesOf(u)) if (!m.dead && dist2d(m.pos, at) < 3.5 + (m.radius || 0.5)) applyAura(m, { id: 'pyro', name: 'Pyroblast', icon: 'flame:#f80', debuff: true, dur: 9, tick: 3, dmg: (20 + 3 * u.level) / 3, src: u, school: 'fire' });
      });
    } };
  } },
};
const simTimers = [];
function setTimeoutSim(sec, fn) { if (G.predicting) return; simTimers.push({ at: G.t + sec, fn }); }
export function runCombatTimers() { for (let i = simTimers.length - 1; i >= 0; i--) if (G.t >= simTimers[i].at) simTimers.splice(i, 1)[0].fn(); }

/** Use a skill from the bar, aimed. Returns true if it started. */
export function useSkill(u, id, aim, ab) {
  const sk = SKILLS[id]; if (!sk) return false;
  if (u.dead || staggered(u)) return false;
  if (busy(u)) return false;
  if ((u.cds[id] || 0) > G.t) { if (u.kind === 'player') err('That isn\'t ready yet'); return false; }
  if (sk.stam && !hasStam(u, sk.stam)) { if (u.kind === 'player') err('Not enough stamina'); return false; }
  if (sk.mana && !spendMana(u, sk.mana)) return false;
  if (sk.stam) spendStam(u, sk.stam);
  u.cds[id] = G.t + sk.cd;
  u.blocking = false;
  const r = sk.run(u, aim) || {};
  u.act = { kind: 'skill', id, t0: G.t, total: r.total ?? 0.4, slow: r.slow ?? 0.5, update: r.update };
  emit('skill', u, id);
  if (u.kind === 'player') emit('refresh', 'actionbar');
  return true;
}
export { removeAura, heal };
