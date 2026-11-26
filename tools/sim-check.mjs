// Runs the game simulation in Node, with no browser, renderer or audio, to prove the split holds
// and to catch gameplay errors quickly:
//
//   npm run sim-check            # 10 simulated minutes
//   node tools/sim-check.mjs 30  # 30 simulated minutes
//
// 1. Checks that nothing under js/sim/ imports code outside js/sim/ (except three.js math).
// 2. Builds the world headlessly (for its collision shapes), creates a warrior and spawns everything.
// 3. Plays: walks to the nearest mob, fights with auto-attack and abilities, loots, takes and turns
//    in quests, drinks potions, and keeps going while bots, mobs and citizens live their lives around it.
// 4. Fails on any exception, and prints what happened (kills, levels, events by type).
import { registerHooks } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SIM = path.join(ROOT, 'js', 'sim');
const minutes = Number(process.argv[2] || 10);

// --- 1. the simulation must not reach into rendering, DOM, audio or UI code
let bad = 0;
for (const f of readdirSync(SIM).filter(f => f.endsWith('.js'))) {
  const src = readFileSync(path.join(SIM, f), 'utf8');
  for (const m of src.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s+['"]([^'"]+)['"]/gm)) {
    const spec = m[1];
    if (spec === 'three' || (spec.startsWith('./') && !spec.includes('/', 2))) continue;
    console.error(`js/sim/${f} imports ${spec}: the simulation may only import js/sim/* and three`); bad++;
  }
  for (const word of ['document', 'window', 'requestAnimationFrame', 'setTimeout', 'AudioContext']) {
    if (new RegExp(`\\b${word}\\b`).test(src.replace(/\/\/.*$/gm, ''))) { console.error(`js/sim/${f} uses ${word}`); bad++; }
  }
}
if (bad) process.exit(1);
console.log('imports: js/sim/ depends only on itself and three.js');

// --- 2. resolve the bare 'three' import the browser gets from its import map
const three = pathToFileURL(path.join(ROOT, 'vendor', 'three', 'three.module.min.js')).href;
registerHooks({
  resolve: (spec, ctx, next) => (spec === 'three' ? { url: three, shortCircuit: true } : next(spec, ctx)),
});

// The world builder registers every wall, house and tree as a collision shape as it places them.
// Headless, it skips textures, grass and the map image, so it runs in Node.
const t0 = performance.now();
const THREE = await import('three');
const { buildWorld } = await import('../js/world.js');
buildWorld(new THREE.Scene(), { headless: true });
const tWorld = performance.now() - t0;
const game = await import('../js/sim/game.js');
const { onAny } = await import('../js/sim/events.js');
const { G } = game;

const counts = {};
onAny((type) => { counts[type] = (counts[type] || 0) + 1; });

game.setStorage({ get: () => null, set: () => {}, del: () => {} });
game.createPlayer({ name: 'Tester', cls: 'warrior' });
game.spawnWorldUnits();
game.updateMarkers();
console.log(`world: colliders in ${tWorld.toFixed(0)} ms; ${G.mobs.length} mobs, ${G.npcs.length} NPCs, ${G.bots.length} bots, ${G.citizens.length} citizens, ${G.objects.length} quest objects, ${G.nodes.length} gathering nodes`);

// --- 3. a simple player brain
const p = G.player;
const { QUESTS } = await import('../js/sim/data.js');
let kills = 0, deaths = 0;
onAny((type, u) => { if (type === 'death' && u.kind === 'mob' && u.tapper === p) kills++; if (type === 'death' && u === p) deaths++; });
const input = { fwd: 0, strafe: 0, turn: 0, jump: false, camYaw: 0, autorun: false };
const { makeBrain } = await import('./autoplay.mjs');
const brain = makeBrain(game, { skill: 0.6 });
const dt = 1 / 30, steps = Math.round(minutes * 60 / dt);
const tSim = performance.now();
for (let i = 0; i < steps; i++) {
  if (!G.target || G.target.dead) Object.assign(input, { fwd: 0, strafe: 0, attack: false, heavy: false, block: false, dodge: false, attackUp: false, skill: null });
  input.jump = false;
  if (p.dead) { if (i % 90 === 0) game.releaseSpirit(); }
  else {
    for (const qid in QUESTS) { const st = game.questStatus(qid); if (st === 'available') game.acceptQuest(qid); else if (st === 'complete') game.turnInQuest(qid, 0); }
    if (p.hp < p.maxHp * 0.3 && G.t > p.potionCd) { const i2 = p.bag.findIndex(s => s && s.id === 'potion'); if (i2 >= 0) game.useBagItem(i2); }
    let t = G.target;
    if (!t || t.dead || t.hidden || t.state === 'evade') {
      if (t && t.dead && t.loot && game.dist2d(t.pos, p.pos) < 6) { game.openLoot(t); while (G.loot && G.loot.loot && G.loot.loot.items.length && game.addItem) { const n = G.loot.loot.items.length; game.takeLoot(0); if (G.loot && G.loot.loot && G.loot.loot.items.length === n) break; } }
      const prey = G.mobs.filter(m => !m.dead && !m.hidden && !m.def.boss && !m.def.dummy && m.state !== 'evade' && m.level <= p.level + 1)
        .sort((a, b) => game.dist2d(a.pos, p.pos) - game.dist2d(b.pos, p.pos))[0];
      game.setTarget(prey || null); t = prey;
    }
    if (t && !t.dead) {
      brain.step(input, t); // aims, closes in, attacks, reads telegraphs (tools/autoplay.mjs)
      if (i % 200 === 0 && !input.block) input.jump = true;
    }
  }
  game.updateGame(dt, input);
  if (process.env.TRACE && i % 90 === 0) { const t = G.target; console.log(`t=${G.t.toFixed(0)} at ${p.pos.x.toFixed(0)},${p.pos.z.toFixed(0)} target ${t ? `${t.name} ${game.dist2d(t.pos, p.pos).toFixed(1)} m, hp ${t.hp}` : '-'}; doing ${p.act?.kind || "-"}; hp ${Math.round(p.hp)}; kills ${kills}; target state ${t?.state}, tapper ${t?.tapper?.name}`); }
}
const simMs = performance.now() - tSim;

// --- 4. report
console.log(`played ${minutes} simulated minutes in ${(simMs / 1000).toFixed(1)} s (${(minutes * 60 * 1000 / simMs).toFixed(0)}x real time)`);
console.log(`player: level ${p.level}, ${kills} kills, ${deaths} deaths, ${p.done.length} quests done, ${Object.keys(p.quests).length} active, money ${p.money}`);
console.log(`bots: levels ${G.bots.map(b => b.level).join(' ')}, ${G.bots.reduce((a, b) => a + b.kills, 0)} kills on current hunts`);
console.log('events: ' + Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
if (!kills) { console.error('FAIL: the player never killed anything'); process.exit(1); }
console.log('OK');
