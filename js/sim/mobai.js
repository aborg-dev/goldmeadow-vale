// How enemies fight (see docs/combat.md): each creature has a kit of moves and a way of keeping its
// distance. A move runs wind-up (the telegraph: the enemy tracks its target, then locks its aim for the
// last part, which is what makes dodging work), the strike (its shape is checked against everyone in
// it), and recovery (the enemy is open). Between moves, brutes close in, skirmishers circle, casters and
// archers back away, and a pack spreads out around its prey instead of queueing in front of it.
import * as THREE from 'three';
import { G, dist2d, turnTo, applyAura, spawnEventMob, engage } from './game.js';
import { landHit, inArc, foesOf, shot, staggered, stagger } from './combat.js';
import { emit } from './events.js';
import { heightAt, collide, isWater } from './terrain.js';

const rand = (a, b) => a + Math.random() * (b - a);
const D2R = Math.PI / 180;

// ---------------------------------------------------------------- the kits
// style: brute (closes in) | skirmish (circles at `pref`, darts in) | kite (keeps `pref` away) | tank
// moves: kind arc | lunge | charge | ring | ground | proj | howl | summon | vanish
//   range [min, max] (m, to the target's edge), windup, recover, cd (s), dmg (x the mob's hit), arc (deg),
//   reach / radius (m), dist + speed (lunges, charges), block / parry: false = can't be, heavy (staggers if
//   it connects), knock (m), next (a follow-up move: combos), proj { speed, grav, size, color, count, spread }
const A = (o) => ({ kind: 'arc', range: [0, (o.reach ?? 2) * 0.8], recover: 0.6, cd: 0.8, dmg: 1, arc: 80, reach: 2, weight: 1, ...o }); // starts well inside its reach
export const KITS = {
  wolf: { style: 'skirmish', pref: 4.2, speed: 7.2, poise: 0.8, moves: {
    bite: A({ windup: 0.34, recover: 0.5, reach: 1.9, arc: 70, dmg: 0.85, name: 'Bite', weight: 2 }),
    lunge: { kind: 'lunge', range: [3.4, 8], windup: 0.52, dist: 7, speed: 15, recover: 0.85, cd: 4, dmg: 1.1, knock: 1, name: 'Lunge' },
  } },
  wolf_old: { style: 'skirmish', pref: 4.2, speed: 7.2, poise: 1, moves: {
    bite: A({ windup: 0.34, recover: 0.45, reach: 1.9, arc: 70, name: 'Bite', weight: 2 }),
    lunge: { kind: 'lunge', range: [3.4, 8], windup: 0.5, dist: 7, speed: 15, recover: 0.8, cd: 4, dmg: 1.3, knock: 1, name: 'Lunge' },
    howl: { kind: 'howl', range: [0, 30], windup: 0.9, recover: 0.4, cd: 25, name: 'Howl', when: (m) => G.mobs.some(o => o !== m && !o.dead && o.def.beast && dist2d(o.pos, m.pos) < 15) },
  } },
  alpha: { style: 'skirmish', pref: 4.6, speed: 7.6, poise: 2.2, moves: {
    pounce: { kind: 'lunge', range: [3.5, 10], windup: 0.72, dist: 9, speed: 17, recover: 0.2, cd: 5, dmg: 1.4, knock: 1.5, name: 'Pounce', next: 'bite' },
    bite: A({ windup: 0.36, recover: 0.15, reach: 2.2, arc: 80, name: 'Bite', next: 'bite2', weight: 2 }),
    bite2: A({ windup: 0.3, recover: 0.8, reach: 2.2, arc: 80, name: 'Savage Bite', dmg: 1.3, weight: 0 }),
    howl: { kind: 'summon', range: [0, 40], windup: 1.0, recover: 0.5, cd: 999, name: 'Call the Pack', type: 'wolf', count: 2, when: (m) => m.hp < m.maxHp * 0.5 },
  } },
  boar: { style: 'brute', pref: 1.5, speed: 6.4, poise: 1.1, moves: {
    swipe: A({ windup: 0.55, recover: 0.6, reach: 2.2, arc: 100, knock: 1, name: 'Tusk Swipe', weight: 2 }),
    charge: { kind: 'charge', range: [5, 16], windup: 0.95, dist: 17, speed: 16, recover: 1.1, cd: 7, dmg: 1.6, heavy: true, knock: 3, name: 'Charge', anim: 'paw' },
  } },
  tusker: { style: 'brute', pref: 1.6, speed: 6.6, poise: 1.4, moves: {
    swipe: A({ windup: 0.5, recover: 0.55, reach: 2.4, arc: 110, knock: 1.5, name: 'Tusk Swipe', weight: 2, dmg: 1.1 }),
    charge: { kind: 'charge', range: [5, 18], windup: 0.9, dist: 19, speed: 17, recover: 1.0, cd: 5, dmg: 1.8, heavy: true, knock: 3.5, name: 'Charge', anim: 'paw' },
  } },
  thug: { style: 'brute', pref: 1.4, speed: 6.0, poise: 1, moves: {
    jab: A({ windup: 0.35, recover: 0.45, reach: 2.2, arc: 60, dmg: 0.7, cd: 0.6, name: 'Jab', weight: 2 }),
    slam: A({ windup: 0.85, recover: 1.0, reach: 2.6, arc: 70, dmg: 1.7, cd: 4, heavy: true, knock: 1.5, name: 'Club Slam' }),
  } },
  cutpurse: { style: 'skirmish', pref: 3.2, speed: 7.0, poise: 0.8, moves: {
    stab: A({ windup: 0.3, recover: 0.12, reach: 2.0, arc: 60, dmg: 0.6, cd: 1.2, name: 'Stab', next: 'stab2', weight: 2 }),
    stab2: A({ windup: 0.2, recover: 0.6, reach: 2.0, arc: 60, dmg: 0.6, name: 'Poisoned Stab', dot: { k: 0.5, name: 'Poisoned Blade' }, weight: 0 }),
    knife: { kind: 'proj', range: [5, 14], windup: 0.5, recover: 0.4, cd: 3, dmg: 0.8, name: 'Thrown Knife', proj: { speed: 26, size: 0.14, color: 0xc8ccd4 }, backstep: 3 },
  } },
  scavenger: { style: 'brute', pref: 1.6, speed: 6.0, poise: 1, moves: {
    sweep: A({ windup: 0.6, recover: 0.7, reach: 2.6, arc: 140, dmg: 1.1, name: 'Staff Sweep', weight: 2 }),
    rock: { kind: 'proj', range: [6, 18], windup: 0.8, recover: 0.5, cd: 4, dmg: 1.0, name: 'Thrown Rock', proj: { speed: 15, grav: 14, size: 0.3, color: 0x8a847a, splash: 1.5 } },
  } },
  crawler: { style: 'tank', pref: 1.4, speed: 4.6, turn: 1.8, poise: 1.3, shell: true, moves: {
    pinch: A({ windup: 0.45, recover: 0.6, reach: 2.0, arc: 60, name: 'Claw Pinch', weight: 2 }),
    bash: { kind: 'lunge', range: [2.4, 6], windup: 0.7, dist: 4, speed: 10, recover: 0.9, cd: 5, dmg: 1.3, knock: 2, name: 'Shell Bash' },
  } },
  rat: { style: 'swarm', pref: 1.0, speed: 7.5, poise: 0.6, moves: {
    nip: A({ windup: 0.28, recover: 0.55, reach: 1.4, arc: 70, dmg: 0.45, cd: 0.6, name: 'Nip' }),
  } },
  hollow_rat: { style: 'swarm', pref: 1.2, speed: 7.2, poise: 0.8, moves: {
    bite: A({ windup: 0.36, recover: 0.6, reach: 1.7, arc: 70, dmg: 0.5, name: 'Bite', dot: { k: 0.2, name: 'Festering Bite' }, weight: 2 }),
    spit: { kind: 'proj', range: [4, 12], windup: 0.6, recover: 0.5, cd: 4, dmg: 0.55, name: 'Spit', proj: { speed: 14, grav: 12, size: 0.22, color: 0x8ac04a }, dot: { k: 0.25, name: 'Bile' } },
  } },
  goblin: { style: 'brute', pref: 1.4, speed: 6.2, poise: 1, moves: {
    pick: A({ windup: 0.42, recover: 0.3, reach: 2.3, arc: 80, dmg: 0.9, name: 'Pick Swing', next: 'pick2', weight: 2 }),
    pick2: A({ windup: 0.6, recover: 0.8, reach: 2.4, arc: 80, dmg: 1.1, heavy: true, name: 'Pick Smash', weight: 0 }),
  } },
  geomancer: { style: 'kite', pref: 12, speed: 5.0, poise: 0.8, moves: {
    bolt: { kind: 'proj', range: [3, 22], windup: 0.9, recover: 0.5, cd: 1.8, dmg: 1.2, name: 'Cinder Bolt', school: 'fire', proj: { speed: 20, size: 0.3, color: 0xff7a2a }, weight: 2 },
    spikes: { kind: 'ground', range: [3, 18], windup: 1.3, recover: 0.5, cd: 6, dmg: 1.5, radius: 2.6, block: false, name: 'Earth Spikes' },
    shove: { kind: 'ring', range: [0, 2.6], windup: 0.5, recover: 0.4, cd: 6, dmg: 0.6, radius: 3, knock: 4, block: false, name: 'Stone Shove' },
  } },
  scout: { style: 'kite', pref: 13, speed: 6.2, poise: 0.8, moves: {
    arrow: { kind: 'proj', range: [4, 26], windup: 0.85, recover: 0.35, cd: 1.4, dmg: 1.0, name: 'Arrow', proj: { speed: 34, grav: 3, size: 0.12, color: 0xd8c8a0 }, weight: 2, anim: 'draw' },
    slash: A({ windup: 0.35, recover: 0.5, reach: 2.0, arc: 70, dmg: 0.8, name: 'Knife Slash' }),
  } },
  stalker: { style: 'skirmish', pref: 7, speed: 7.5, poise: 1, moves: {
    pounce: { kind: 'lunge', range: [5, 11], windup: 0.95, dist: 11, speed: 17, recover: 0.9, cd: 5, dmg: 1.4, knock: 2, name: 'Pounce', weight: 2 },
    bite: A({ windup: 0.4, recover: 0.55, reach: 2.0, arc: 70, name: 'Bite' }),
  } },
  prowler: { style: 'skirmish', pref: 4.5, speed: 7.8, poise: 1.2, moves: {
    double: A({ windup: 0.4, recover: 0.12, reach: 2.1, arc: 75, dmg: 0.65, name: 'Double Bite', next: 'double2', weight: 2 }),
    double2: A({ windup: 0.24, recover: 0.75, reach: 2.1, arc: 75, dmg: 0.7, name: 'Double Bite', weight: 0 }),
    pounce: { kind: 'lunge', range: [4, 9], windup: 0.75, dist: 8, speed: 16, recover: 0.85, cd: 5, dmg: 1.2, knock: 1.5, name: 'Pounce' },
  } },
  enforcer: { style: 'tank', pref: 1.5, speed: 5.2, turn: 3, poise: 1.6, guard: true, moves: {
    bash: A({ windup: 0.5, recover: 0.65, reach: 2.0, arc: 60, dmg: 0.7, knock: 3, cd: 2.5, name: 'Shield Bash', weight: 2 }),
    mace: A({ windup: 0.95, recover: 1.15, reach: 2.6, arc: 80, dmg: 1.5, heavy: true, cd: 3.5, name: 'Mace Slam', drop: true }),
  } },
  risen: { style: 'brute', pref: 1.6, speed: 4.8, poise: 1.2, reassemble: true, moves: {
    overhead: A({ windup: 0.95, recover: 1.0, reach: 2.6, arc: 50, dmg: 1.7, heavy: true, cd: 3, name: 'Overhead' }),
    cuts: A({ windup: 0.45, recover: 0.15, reach: 2.3, arc: 90, dmg: 0.8, name: 'Cut', next: 'cuts2', weight: 2 }),
    cuts2: A({ windup: 0.3, recover: 0.7, reach: 2.3, arc: 90, dmg: 0.9, name: 'Cut', weight: 0 }),
  } },
  firebrand: { style: 'brute', pref: 1.6, speed: 5.8, poise: 1.8, moves: {
    torch: A({ windup: 0.5, recover: 0.6, reach: 2.4, arc: 90, dmg: 1.0, school: 'fire', name: 'Torch Swing', weight: 2 }),
    burst: { kind: 'ring', range: [0, 5], windup: 1.1, recover: 0.8, cd: 9, dmg: 1.3, radius: 6, block: false, school: 'fire', name: 'Fire Burst' },
    bomb: { kind: 'ground', range: [5, 16], windup: 1.2, recover: 0.5, cd: 6, dmg: 1.2, radius: 2.6, block: false, school: 'fire', name: 'Firebomb' },
  } },
  fennic: { style: 'skirmish', pref: 6, speed: 8.6, poise: 1.4, moves: {
    dash: { kind: 'lunge', range: [4, 10], windup: 0.45, dist: 9, speed: 20, recover: 0.15, cd: 5, dmg: 1.2, name: 'Dash Strike', next: 'flurry' },
    flurry: A({ windup: 0.28, recover: 0.1, reach: 2.1, arc: 80, dmg: 0.6, name: 'Flurry', next: 'flurry2', weight: 2 }),
    flurry2: A({ windup: 0.16, recover: 0.1, reach: 2.1, arc: 80, dmg: 0.6, name: 'Flurry', next: 'flurry3', weight: 0 }),
    flurry3: A({ windup: 0.18, recover: 0.75, reach: 2.1, arc: 80, dmg: 0.8, name: 'Flurry', weight: 0 }),
  } },
  grizzik: { style: 'brute', pref: 1.8, speed: 5.5, poise: 2, moves: {
    sweep: A({ windup: 0.7, recover: 0.2, reach: 3.2, arc: 120, dmg: 0.9, name: 'Pick Sweep', next: 'sweep2', weight: 2 }),
    sweep2: A({ windup: 0.5, recover: 1.0, reach: 3.2, arc: 120, dmg: 1.0, name: 'Pick Backsweep', weight: 0 }),
    slam: { kind: 'ring', range: [0, 5.5], windup: 1.35, recover: 1.1, cd: 10, dmg: 1.7, radius: 6.5, block: false, name: 'Ground Slam' },
    charge: { kind: 'charge', range: [7, 18], windup: 0.9, dist: 18, speed: 15, recover: 1.0, cd: 9, dmg: 1.5, heavy: true, knock: 3, name: 'Charge', anim: 'paw' },
    call: { kind: 'summon', range: [0, 40], windup: 1.0, recover: 0.5, cd: 999, name: 'Diggers, to me!', type: 'goblin', count: 2, when: (m) => m.hp < m.maxHp * 0.5 },
  } },
  vex: { style: 'skirmish', pref: 3.2, speed: 7.5, poise: 2, moves: {
    flurry: A({ windup: 0.36, recover: 0.08, reach: 2.3, arc: 80, dmg: 0.7, name: 'Flurry', next: 'flurry2', weight: 2 }),
    flurry2: A({ windup: 0.3, recover: 0.08, reach: 2.3, arc: 80, dmg: 0.55, name: 'Flurry', next: 'flurry3', weight: 0 }),
    flurry3: A({ windup: 0.3, recover: 0.08, reach: 2.3, arc: 80, dmg: 0.55, name: 'Flurry', next: 'flurry4', weight: 0 }),
    flurry4: A({ windup: 0.4, recover: 1.0, reach: 2.4, arc: 80, dmg: 1.1, heavy: true, name: 'Flurry', weight: 0 }),
    knives: { kind: 'proj', range: [5, 16], windup: 0.6, recover: 0.5, cd: 5, dmg: 0.8, name: 'Fan of Knives', proj: { speed: 26, size: 0.14, color: 0xc8ccd4, count: 3, spread: 18 }, dot: { k: 0.4, name: 'Poisoned Blade' } },
    smoke: { kind: 'vanish', range: [2, 12], windup: 0.5, recover: 0, cd: 12, name: 'Smoke Bomb', then: 'backstab' },
    backstab: A({ windup: 0.55, recover: 0.8, reach: 2.4, arc: 80, dmg: 1.8, heavy: true, name: 'Backstab', weight: 0 }),
  } },
  barrow_king: { style: 'brute', pref: 2.0, speed: 4.8, poise: 2.4, moves: {
    cleave: A({ windup: 0.75, recover: 0.2, reach: 3.6, arc: 140, dmg: 1.2, name: 'Cleave', next: 'cleave2', weight: 2 }),
    cleave2: A({ windup: 0.55, recover: 1.0, reach: 3.6, arc: 140, dmg: 1.4, heavy: true, name: 'Cleave', weight: 0 }),
    graveslam: { kind: 'ring', range: [0, 7], windup: 1.4, recover: 1.0, cd: 10, dmg: 1.7, radius: 8, block: false, name: 'Grave Slam' },
    grasp: { kind: 'ground', range: [0, 25], windup: 1.3, recover: 0.6, cd: 8, dmg: 1.2, radius: 2.2, block: false, all: true, name: 'Grave Grasp' },
    raise: { kind: 'summon', range: [0, 40], windup: 1.2, recover: 0.5, cd: 30, name: 'Rise!', type: 'risen', count: 2, when: (m) => m.hp < m.maxHp * 0.6 },
  } },
};
// creatures not listed borrow a kit
KITS.fennic.moves.dash.anim = 'dash';
export function kitOf(m) { return KITS[m.type] || (m.def.beast ? KITS.wolf : KITS.thug); }
export function hasKit(type) { return !!KITS[type]; }

// ---------------------------------------------------------------- the engine
export function initAI(m) {
  const k = kitOf(m);
  m.ai = { phase: 'move', t0: G.t, cds: {}, orbit: Math.random() < 0.5 ? 1 : -1, next: G.t + rand(0.3, 0.9), flip: G.t + rand(2, 5) };
  m.maxPoise = Math.round((30 + 8 * m.level) * Math.min(1.6, k.poise || 1) * (m.def.elite ? 1.3 : 1)); // a boss staggers every ten seconds or so of steady hitting
  m.poise = 0;
  m.guarding = false;
}

/** One tick of a mob fighting `tgt`. Returns how fast it moved (for the animation). */
export function mobCombat(m, dt, tgt) {
  if (!m.ai) initAI(m);
  const ai = m.ai, k = kitOf(m), dp = dist2d(m.pos, tgt.pos) - (tgt.radius || 0.5) - (m.radius || 0.6);
  const haste = m.hasteUntil > G.t ? 0.75 : 1;
  const slow = m.auras.reduce((f, a) => (a.slow ? Math.min(f, a.slow) : f), 1);
  const rooted = m.auras.some(a => a.root || a.stun);
  m.guarding = !!k.guard && ai.phase === 'move' && !staggered(m);
  // staggered: helpless for a moment
  if (staggered(m)) { ai.phase = 'stagger'; return 0; }
  if (ai.phase === 'stagger') { ai.phase = 'move'; ai.next = G.t + rand(0.2, 0.5); }

  if (ai.phase === 'move') {
    // pick a move that fits
    if (G.t >= ai.next && !rooted) {
      const mv = choose(m, k, dp);
      if (mv) { begin(m, mv, tgt); return 0; }
    }
    return keepDistance(m, k, tgt, dp, dt, slow, rooted);
  }
  const mv = ai.move, t = (G.t - ai.t0) / haste;
  if (ai.phase === 'windup') {
    // track the target, then lock in (the last 30% of the wind-up), which is when you dodge
    const lockAt = mv.windup * (mv.lock ?? 0.7);
    if (t < lockAt) {
      ai.yaw = Math.atan2(tgt.pos.x - m.pos.x, tgt.pos.z - m.pos.z);
      m.yaw = turnTo(m.yaw, ai.yaw, dt * (k.turn ? k.turn * 2 : 9));
      if (mv.kind === 'ground' && !mv.all) ai.at.copy(tgt.pos);
      if (mv.backstep && t < 0.35) { stepMob(m, m.yaw + Math.PI, mv.backstep / 0.35 * dt); return 4; }
      // a melee swing keeps coming if its target backs off (stepping away isn't a dodge; rolling is)
      if (mv.kind === 'arc' && dp > mv.reach * 0.55) { const sp = k.speed * 0.6 * slow; stepMob(m, ai.yaw, sp * dt); return sp; }
    } else m.yaw = turnTo(m.yaw, ai.yaw, dt * 20); // locked in: it faces where it's about to go
    if (t >= mv.windup) strikeNow(m, mv, tgt);
    return 0;
  }
  if (ai.phase === 'active') {
    // lunges and charges travel; the first one they reach is hit
    const T = G.t - ai.t0, dur = mv.dist / mv.speed;
    const before = m.pos.clone();
    stepMob(m, ai.yaw, mv.speed * dt);
    if (!ai.hit) {
      const who = foesOf(m).find(u => dist2d(u.pos, m.pos) < (u.radius || 0.5) + (m.radius || 0.6) + 0.6 && Math.abs(u.pos.y - m.pos.y) < 2.5);
      if (who) { ai.hit = true; hit(m, mv, who); if (!m.ai || m.ai !== ai) return 0; if (mv.kind === 'lunge') return endActive(m); }
    }
    // a charger that runs into something solid is dazed
    if (mv.kind === 'charge' && T > 0.15 && dist2d(before, m.pos) < mv.speed * dt * 0.3) {
      stagger(m, 2.2); emit('float', m, 'Dazed', 'crit'); emit('sound', 'thud', { pos: m.pos }); return 0;
    }
    if (T >= dur) return endActive(m);
    return mv.speed;
  }
  if (ai.phase === 'recover') {
    if (t >= mv.recover) {
      if (mv.next) { begin(m, k.moves[mv.next], tgt); return 0; }
      ai.phase = 'move'; ai.next = G.t + rand(0.25, 0.8) * haste;
    }
    return 0;
  }
  return 0;
}

// attack tokens: only so many enemies swing at one target at once; the rest circle and wait their turn
const MAX_ATTACKERS = 2;
function attackers(tgt, except) { let n = 0; for (const o of G.mobs) if (o !== except && !o.dead && o.ai && o.ai.target === tgt && (o.ai.phase === 'windup' || o.ai.phase === 'active')) n++; return n; }
function choose(m, k, dp) {
  if (!m.def.boss && attackers(m.target, m) >= MAX_ATTACKERS) { m.ai.next = G.t + rand(0.2, 0.5); return null; }
  const opts = [];
  for (const id in k.moves) {
    const mv = k.moves[id];
    if (mv.weight === 0 && !mv.when) continue;
    if ((m.ai.cds[id] || 0) > G.t) continue;
    if (dp < mv.range[0] || dp > mv.range[1]) continue;
    if (mv.when && !mv.when(m)) continue;
    opts.push(mv);
  }
  if (!opts.length) return null;
  // the special moves (howl, summon) win when they're available
  const special = opts.find(o => o.when); if (special) return special;
  let w = opts.reduce((s, o) => s + (o.weight ?? 1), 0) * Math.random();
  for (const o of opts) { w -= o.weight ?? 1; if (w <= 0) return o; }
  return opts[opts.length - 1];
}
function begin(m, mv, tgt) {
  const ai = m.ai;
  ai.phase = 'windup'; ai.move = mv; ai.t0 = G.t; ai.hit = false;
  ai.yaw = Math.atan2(tgt.pos.x - m.pos.x, tgt.pos.z - m.pos.z);
  ai.at = tgt.pos.clone(); ai.target = tgt;
  // a circle under everyone: each marked where they stand now (step out of it)
  ai.spots = mv.all ? new Map(foesOf(m).filter(u => dist2d(u.pos, m.pos) < 25).map(u => [u, u.pos.clone()])) : null;
  for (const id in kitOf(m).moves) if (kitOf(m).moves[id] === mv) { ai.id = id; ai.cds[id] = G.t + (mv.cd || 0); }
  m.attackStart = -10;
  m.cast = { name: mv.name, start: G.t, end: G.t + mv.windup, telegraph: true }; // the nameplate shows what's coming
  emit('telegraph', m, mv, ai.at.clone(), ai.spots ? [...ai.spots.values()].map(v => v.clone()) : null);
}
function strikeNow(m, mv, tgt) {
  const ai = m.ai;
  m.attackStart = G.t; // the strike animation
  m.cast = null;
  switch (mv.kind) {
    case 'arc': for (const u of inArc(m, foesOf(m), mv.arc, mv.reach + (m.radius || 0.6), ai.yaw)) hit(m, mv, u); break; // reach from its edge, like the range it chose the move by
    case 'ring':
      emit('fx', 'ring', { pos: m.pos.clone(), color: mv.school === 'fire' ? 0xff7a2a : 0xc8b89a, radius: mv.radius, dur: 0.5 }); emit('sound', 'thunder', { pos: m.pos });
      for (const u of foesOf(m)) if (dist2d(u.pos, m.pos) <= mv.radius + (u.radius || 0.5)) hit(m, mv, u);
      break;
    case 'ground': {
      const spots = mv.all && ai.spots ? [...ai.spots.values()] : [ai.at];
      for (const at of spots) {
        emit('fx', 'erupt', { pos: at.clone(), radius: mv.radius, school: mv.school });
        for (const u of foesOf(m)) if (dist2d(u.pos, at) <= mv.radius + (u.radius || 0.5)) hit(m, mv, u);
      }
      emit('sound', 'thunder', { pos: ai.at });
      break;
    }
    case 'proj': {
      const pr = mv.proj, n = pr.count || 1;
      for (let i = 0; i < n; i++) {
        const off = n > 1 ? (i - (n - 1) / 2) * (pr.spread || 15) * D2R : 0;
        const aimPt = tgt.pos.clone(); aimPt.y += 1.1;
        if (off) { const d = dist2d(aimPt, m.pos), a = Math.atan2(aimPt.x - m.pos.x, aimPt.z - m.pos.z) + off; aimPt.x = m.pos.x + Math.sin(a) * d; aimPt.z = m.pos.z + Math.cos(a) * d; }
        shot(m, { aim: { point: aimPt }, speed: pr.speed, grav: pr.grav, size: pr.size, color: pr.color, school: mv.school, range: 40, hits: 'actors',
          onHit: (u, pos) => {
            if (u) hit(m, mv, u);
            if (pr.splash) { emit('fx', 'erupt', { pos, radius: pr.splash }); for (const o of foesOf(m)) if (o !== u && dist2d(o.pos, pos) < pr.splash) hit(m, { ...mv, block: false }, o); }
          } });
      }
      emit('sound', mv.school === 'fire' ? 'cast' : 'throw', { pos: m.pos, dur: 0.1, school: mv.school });
      break;
    }
    case 'lunge': case 'charge':
      ai.phase = 'active'; ai.t0 = G.t; emit('sound', 'lunge', { pos: m.pos, kind: m.def.model });
      return;
    case 'howl':
      emit('sound', 'howl', { pos: m.pos }); emit('fx', 'ring', { pos: m.pos.clone(), color: 0xc8c8d8, radius: 15, dur: 0.8 });
      for (const o of G.mobs) if (!o.dead && o.def.beast && dist2d(o.pos, m.pos) < 15) { o.hasteUntil = G.t + 8; if (o.state === 'idle' && tgt) engage(o, tgt); }
      break;
    case 'summon':
      emit('chat', `${m.name} yells: ${mv.name}`, 'yell');
      // one fewer when it's facing a lone fighter
      const fighting = foesOf(m).filter(u => dist2d(u.pos, m.pos) < 30).length;
      for (let i = 0; i < Math.max(1, (mv.count || 2) - (fighting < 2 ? 1 : 0)); i++) {
        const a = rand(0, Math.PI * 2), x = m.pos.x + Math.cos(a) * 6, z = m.pos.z + Math.sin(a) * 6;
        const add = spawnEventMob(mv.type, x, z, { level: Math.max(1, m.level - 3), hpMul: 0.6 });
        add.minion = true; // a summoned helper: weaker than the real thing
        if (m.ev) { add.ev = m.ev; m.ev.mobs.push(add); }
        emit('fx', 'pillar', { pos: add.pos.clone(), color: 0x9a9aff });
        engage(add, tgt);
      }
      break;
    case 'vanish': {
      // a smoke bomb: gone, then behind you
      emit('fx', 'smoke', { pos: m.pos.clone() }); emit('sound', 'smoke', { pos: m.pos });
      m.hidden = true;
      const behind = tgt.yaw + Math.PI, x = tgt.pos.x + Math.sin(behind) * 2.4, z = tgt.pos.z + Math.cos(behind) * 2.4;
      setTimeout0(1.1, () => { if (m.dead) return; m.pos.set(x, heightAt(x, z), z); m.yaw = Math.atan2(tgt.pos.x - x, tgt.pos.z - z); m.hidden = false; emit('fx', 'smoke', { pos: m.pos.clone() }); begin(m, kitOf(m).moves[mv.then], tgt); });
      ai.phase = 'hidden';
      return;
    }
  }
  if (m.ai !== ai) return; // the fight ended mid-move
  ai.phase = 'recover'; ai.t0 = G.t;
  if (mv.drop) m.guarding = false;
}
function endActive(m) { if (m.ai) { m.ai.phase = 'recover'; m.ai.t0 = G.t; } return 0; }
// enemies hit hard: each hit you take matters, and the ones you avoid are what make you good
export const MOB_DAMAGE = 3.0; // a same-level creature's hit takes a fifth of your health or so: dodge it
function hit(m, mv, u) {
  const dmg = rand(m.dmg[0], m.dmg[1]) * (mv.dmg ?? 1) * MOB_DAMAGE * (m.def.boss && m.def.elite ? 0.33 : 1) * (m.minion ? 0.6 : 1); // bosses: telegraphed, so less of a damage bonus
  if (u.kind === 'escort') { u.hp = Math.max(0, u.hp - dmg); emit('hit', u, { amount: Math.round(dmg), src: m }); return; }
  landHit(m, u, mv, dmg, { school: mv.school, dot: mv.dot });
}

function keepDistance(m, k, tgt, dp, dt, slow, rooted) {
  if (rooted) { m.yaw = turnTo(m.yaw, Math.atan2(tgt.pos.x - m.pos.x, tgt.pos.z - m.pos.z), dt * 6); return 0; }
  const ai = m.ai, want = k.pref, sp = k.speed * slow;
  const toT = Math.atan2(tgt.pos.x - m.pos.x, tgt.pos.z - m.pos.z);
  // a pack spreads out: each attacker takes its own side of the prey
  const pack = G.mobs.filter(o => !o.dead && o.state === 'combat' && o.target === tgt);
  const idx = pack.indexOf(m), spread = pack.length > 1 ? (idx - (pack.length - 1) / 2) * 0.9 : 0;
  if (G.t > ai.flip) { ai.flip = G.t + rand(2, 5); if (Math.random() < 0.5) ai.orbit *= -1; }
  let moveYaw = null, speed = 0;
  if (dp > want + 0.2) { moveYaw = toT + spread * Math.min(1, dp / 8); speed = sp; }
  else if (dp < want - 1.5 && (k.style === 'kite' || k.style === 'skirmish')) { moveYaw = toT + Math.PI + spread; speed = sp * 0.75; }
  else if (k.style === 'skirmish' || k.style === 'kite') { moveYaw = toT + ai.orbit * Math.PI / 2; speed = sp * 0.45; }
  const turnRate = k.turn ? k.turn : 10;
  m.yaw = turnTo(m.yaw, toT, dt * turnRate);
  if (moveYaw != null) stepMob(m, moveYaw, speed * dt);
  return speed;
}
function stepMob(m, yaw, d) {
  const nx = m.pos.x + Math.sin(yaw) * d, nz = m.pos.z + Math.cos(yaw) * d;
  if (isWater(nx, nz) && m.def.model !== 'crab') return;
  m.pos.x = nx; m.pos.z = nz;
  collide(m.pos, m.radius || 0.6);
}

// sim-time timers for the vanish trick
const timers = [];
function setTimeout0(sec, fn) { timers.push({ at: G.t + sec, fn }); }
export function runAITimers() { for (let i = timers.length - 1; i >= 0; i--) if (G.t >= timers[i].at) timers.splice(i, 1)[0].fn(); }
/** Where an enemy is in its move, 0..1 for the animation (wind-up 0-0.3, strike 0.3-0.6, recovery after). */
export function attackPhase(m) {
  const ai = m.ai; if (!ai || !ai.move) return -1;
  const mv = ai.move, t = G.t - ai.t0;
  if (ai.phase === 'windup') return 0.3 * Math.min(1, t / mv.windup);
  if (ai.phase === 'active') return 0.32;
  if (ai.phase === 'recover') { const r = Math.max(0.2, mv.recover); return t < 0.15 ? 0.3 + 0.3 * t / 0.15 : 0.6 + 0.4 * Math.min(1, (t - 0.15) / r); }
  return -1;
}
export { THREE };
