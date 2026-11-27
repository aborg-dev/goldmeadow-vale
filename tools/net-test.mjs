// A headless multiplayer client: joins a server (npm run server) as a simulated player that hunts
// whatever's near, through the same network client the browser uses, and reports how it went.
//   node tools/net-test.mjs ws://localhost:8080/net Name warrior|mage seconds [x z]
import { G, dist2d } from '../js/sim/game.js';
import * as game from '../js/sim/game.js';
import { on } from '../js/sim/events.js';
import { NET, connect, netFrame } from '../js/net/client.js';
import { makeBrain } from './autoplay.mjs';
import { inArc, foesOf } from '../js/sim/combat.js';

const TARGET = process.env.TARGET; let lastRead = null, reads = 0, windups = 0, windupsMine = 0, blockFrames = 0; let dbgAct = null, dbgN = 0, claimsN = 0;
let bossSeen = 0, bossDead = 0; const lastPos = new Map(), sm = { boss: { moving: 0, frozen: 0, jumps: 0 }, mate: { moving: 0, frozen: 0, jumps: 0 } };
const [url = 'ws://localhost:8080/net', name = 'Tester', cls = 'warrior', secs = '60', sx, sz] = process.argv.slice(2);
const counts = {};
on('hit', (t, o) => { if (o.src === G.player) counts.dealt = (counts.dealt || 0) + o.amount; if (t === G.player) counts.taken = (counts.taken || 0) + o.amount; });
for (const t of ['spawn', 'despawn', 'telegraph', 'float', 'chat', 'deathScreen', 'lootWindow', 'levelup', 'parry', 'swing', 'strike']) on(t, () => { counts[t] = (counts[t] || 0) + 1; });
on('float', (u, text) => { if (/^(Dodged|Blocked|Parry!|Guard broken!)$/.test(text)) counts[text] = (counts[text] || 0) + 1; });
let lootM = null, lootAt = 0; on('lootWindow', (m) => { lootM = m; });
// how long after your swing connects (here, predicted) the server's word on it arrives
let lastAct = null, swingHitAt = 0; const lat = [];
on('hitstop', () => { if (swingHitAt) { lat.push(performance.now() - swingHitAt); swingHitAt = 0; } });
const chats = []; on('chat', (text, cls) => { if (cls === 'sys' || cls === 'say' || cls === 'quest' || cls === 'xp') chats.push(text); });
on('deathScreen', (show) => { if (show) setTimeout(() => game.releaseSpirit(), 2000); });

const save = { name, cls, level: +(process.env.LEVEL || 4) };
{ // the weapon a player of that level would have by now (as tools/balance.mjs gives them)
  const { CLASSES } = await import('../js/sim/data.js');
  const GEAR = { warrior: [[1, 'worn_sword'], [4, 'iron_sword'], [7, 'steel_broadsword']], mage: [[1, 'worn_staff'], [4, 'oak_staff'], [7, 'runed_staff']] };
  save.equip = { ...CLASSES[cls].start }; for (const [l, w] of GEAR[cls]) if (save.level >= l) save.equip.weapon = w;
}
if (sx) save.pos = [+sx, +sz];
const p = await connect(save, url, process.env.PASS || '');
console.log(`${name}: joined as id ${NET.you}; ${G.units.length} units, ${G.mobs.length} mobs, ${G.players.length} players, ${G.nodes.length} nodes`);
setTimeout(() => { const f = G.onClaim; G.onClaim = (...a) => { claimsN++; return f(...a); }; }, 100);
const brain = makeBrain(game, { skill: +(process.env.SKILL ?? 0.6) });
const input = {};
let last = performance.now(), maxErr = 0, frames = 0;
const t0 = performance.now();
if (process.env.EVENT) setTimeout(() => G.remote('debugEvent', [process.env.EVENT]), 3000);
if (process.env.DIE) setTimeout(() => { console.log(name + ': dying at', p.pos.x.toFixed(1), p.pos.z.toFixed(1)); G.remote('debugDie', []); }, +process.env.DIE * 1000);
on('deathScreen', (show) => console.log(name + ': death screen', show, 'dead', p.dead, 'at', p.pos.x.toFixed(1), p.pos.z.toFixed(1)));
await new Promise((done) => {
  const iv = setInterval(() => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    // pick a fight with the nearest living creature, as a player would
    const boss = TARGET && G.mobs.find(m => m.type === TARGET && !m.dead && dist2d(m.pos, p.pos) < 80);
    const t = boss && !(boss.minionsUp && Math.random() < 0) ? (G.mobs.filter(m => m.minion && !m.dead && dist2d(m.pos, p.pos) < 4)[0] || boss) : TARGET ? G.mobs.filter(m => !m.dead && !m.hidden && dist2d(m.pos, p.pos) < 25).sort((a, b) => dist2d(a.pos, p.pos) - dist2d(b.pos, p.pos))[0] : G.mobs.filter(m => !m.dead && !m.hidden && (!m.tapper || m.tapper === p) && m.level <= p.level + 1 && dist2d(m.pos, p.pos) < 60).sort((a, b) => dist2d(a.pos, p.pos) - dist2d(b.pos, p.pos))[0];
    if (boss && !bossSeen) { bossSeen = performance.now(); console.log(`${name}: engaging ${boss.name} (hp ${boss.hp}/${boss.maxHp})`); }
    if (bossSeen && !bossDead && TARGET && !G.mobs.some(m => m.type === TARGET && !m.dead)) { bossDead = performance.now(); console.log(`${name}: ${TARGET} down after ${((bossDead - bossSeen) / 1000).toFixed(0)} s`); }
    // how smoothly others move here: per frame, anyone moving who didn't (frozen) or leapt (a jump)
    for (const u of [boss, ...G.players.filter(o => o !== p)]) {
      if (!u || u.dead) continue;
      const l = lastPos.get(u), d = l ? Math.hypot(u.pos.x - l[0], u.pos.z - l[1]) : 0, sp = u.moveSpeed || 0;
      const key = u.kind === 'player' ? 'mate' : 'boss';
      if (l && sp > 1) { sm[key].moving++; if (d < 1e-4) sm[key].frozen++; if (d > Math.max(1.0, sp * dt * 3)) sm[key].jumps++; }
      lastPos.set(u, [u.pos.x, u.pos.z]);
    }
    brain.step(input, t);
    if (brain.st.read !== lastRead) { lastRead = brain.st.read; reads++; }
    if (t && t.ai && t.ai.phase === 'windup') { windups++; if (t.ai.target === p) windupsMine++; }
    if (input.block) blockFrames++;
    if (process.env.DEBUG_SWING && dbgAct && !dbgAct.checked && dbgAct.hitDone) { dbgAct.checked = true; const f = foesOf(p); const h = inArc(p, f, dbgAct.move.arc, dbgAct.move.reach); if (dbgN < 30) console.log(`  at the hit: foes ${f.length}, in arc ${h.map(m => m.name).join(',') || 'none'}; claims so far ${claimsN}`); }
    if (process.env.DEBUG_SWING && t && p.act && p.act !== dbgAct && (p.act.kind === 'light' || p.act.kind === 'heavy')) { dbgAct = p.act; const d = Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z); const ang = Math.atan2(t.pos.x - p.pos.x, t.pos.z - p.pos.z); if (dbgN++ < 25) console.log(`swing at ${t.name}: dist ${d.toFixed(2)} (radius ${t.radius}) yaw ${p.yaw.toFixed(2)} vs ${ang.toFixed(2)} dy ${(t.pos.y - p.pos.y).toFixed(2)} reach ${p.act.move.reach} hidden ${t.hidden} dead ${t.dead}`); }
    const c = G.mobs.find(m => m.dead && m.loot && dist2d(m.pos, p.pos) < 5);
    if (c && !c._tried) { c._tried = true; game.openLoot(c); counts.lootTries = (counts.lootTries || 0) + 1; }
    if (lootM && lootM.loot && lootM.loot.items.length && performance.now() > lootAt) { lootAt = performance.now() + 300; game.takeLoot(0); }
    netFrame(dt, input);
    if (p.act && p.act !== lastAct && (p.act.kind === 'light' || p.act.kind === 'heavy') && p.act.move.hit) swingHitAt = performance.now() + p.act.move.hit * 1000;
    lastAct = p.act;
    frames++;
    if ((now - t0) / 1000 > +secs || !NET.on) { clearInterval(iv); done(); }
  }, 1000 / 60);
});
const others = G.players.filter(o => o !== p).map(o => `${o.name}@${o.pos.x.toFixed(0)},${o.pos.z.toFixed(0)}`);
console.log(`${name}: ${frames} frames; level ${p.level} xp ${p.xp} hp ${Math.round(p.hp)}/${p.maxHp} money ${p.money}; bag ${p.bag.filter(Boolean).map(s => s.id + 'x' + s.count).join(' ')}`);
console.log(`${name}: dealt ${Math.round(counts.dealt || 0)}, taken ${Math.round(counts.taken || 0)}; events ${JSON.stringify(counts)}`);
console.log(`${name}: sees ${others.join(' ') || 'no one'}; rtt ${(NET.rtt * 1000).toFixed(0)} ms; quests ${Object.keys(p.quests).join(',')}`);
if (lat.length) { lat.sort((a, b) => a - b); console.log(`${name}: hit confirmed ${lat.length}x after median ${lat[lat.length >> 1].toFixed(0)} ms (p90 ${lat[Math.floor(lat.length * 0.9)].toFixed(0)} ms)`); }
console.log(`${name}: brain read ${reads} wind-ups; saw target in windup ${windups} frames (${windupsMine} aimed at me); block held ${blockFrames} frames`);
console.log(`${name}: smoothness: boss ${JSON.stringify(sm.boss)}, other player ${JSON.stringify(sm.mate)}; deaths ${counts.deathScreen ? counts.deathScreen / 2 : 0}`);
const st = NET.stats; console.log(`${name}: blows judged here ${JSON.stringify(st.judged)}`); console.log(`${name}: NET welcome ${(st.welcome / 1024).toFixed(0)} KB in ${st.joinMs.toFixed(0)} ms; got ${(st.bytes / 1024 / ((performance.now() - t0) / 1000)).toFixed(1)} KB/s in ${st.msgs} msgs; netFrame avg ${(st.ms / st.frames).toFixed(2)} ms max ${st.maxMs.toFixed(1)} ms; interp ${NET.interp.toFixed(2)} starved ${NET.starved}`);
console.log(`${name}: chat: ${chats.slice(-8).join(' | ')}`);
process.exit(0);
