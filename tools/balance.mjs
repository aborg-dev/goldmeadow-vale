// Combat balance: a simulated player (tools/autoplay.mjs) fights each creature at its own level,
// alone and in a pack, for each class and three skill levels, on an empty field.
//   node tools/balance.mjs [fights per matchup, default 10] [creature ...]
// Prints, per matchup: how often the player wins, how long it takes, and how much health it costs.
import { registerHooks } from 'node:module';
const ROOT = new URL('..', import.meta.url).pathname;
registerHooks({ resolve: (s, c, n) => s === 'three' ? { url: 'file://' + ROOT + 'vendor/three/three.module.min.js', shortCircuit: true } : n(s, c) });
const THREE = await import('three');
const W = await import(ROOT + 'js/world.js'); W.buildWorld(new THREE.Scene(), { headless: true });
const g = await import(ROOT + 'js/sim/game.js'), { makeBrain } = await import('./autoplay.mjs'), D = await import(ROOT + 'js/sim/data.js');
const N = +process.argv[2] || 10, only = process.argv.slice(3);
g.setStorage({ get: () => null, set: () => {}, del: () => {} });
g.createPlayer({ name: 'Tester', cls: 'warrior' }); g.spawnWorldUnits();
const { G } = g;
// an empty field: nothing else in the world
for (const m of G.mobs) g.removeUnit(m); G.mobs.length = 0;
for (const b of G.bots) g.removeUnit(b); G.bots.length = 0;
const FIELD = [60, 120]; // Sunmeadow's edge: open and flat
const GEAR = { warrior: [[1, 'worn_sword'], [4, 'iron_sword'], [7, 'steel_broadsword']], mage: [[1, 'worn_staff'], [4, 'oak_staff'], [7, 'runed_staff']] };
function setup(cls, level) {
  const p = G.player;
  p.cls = cls; p.level = level;
  p.equip = { ...D.CLASSES[cls].start }; for (const [l, w] of GEAR[cls]) if (level >= l) p.equip.weapon = w;
  p.auras = []; p.cds = {}; p.dead = false; p.act = null; p.blocking = false; p.staggerUntil = 0; p.knock = null;
  g.recalcStats(); p.hp = p.maxHp; p.res = cls === 'mage' ? p.maxRes : 0; p.stam = p.maxStam; p.stats.crit = p.stats.crit || 0.05;
  p.pos.set(FIELD[0], W.heightAt(FIELD[0], FIELD[1]), FIELD[1]); p.vy = 0; p.yaw = 0;
}
function fight(cls, skill, type, count) {
  const def = D.MOBS[type], level = Math.round((def.lv[0] + def.lv[1]) / 2);
  setup(cls, Math.max(1, Math.min(10, level) - +(process.env.GAP || 0))); // GAP=n: the player is n levels below the creature
  const p = G.player, foes = [];
  for (let i = 0; i < count; i++) {
    const a = i * 2.1, m = g.spawnEventMob(type, FIELD[0] + Math.sin(a) * 9, FIELD[1] + 9 + Math.cos(a) * 3, { level });
    m.home.copy(p.pos); g.engage(m, p); foes.push(m);
  }
  const brain = makeBrain(g, { skill }), input = {};
  let t = 0, taken = 0;
  const hp0 = p.hp;
  while (t < 120 && !p.dead && foes.some(m => !m.dead)) {
    const tgt = foes.filter(m => !m.dead).sort((a, b) => g.dist2d(a.pos, p.pos) - g.dist2d(b.pos, p.pos))[0];
    brain.step(input, tgt);
    g.updateGame(1 / 30, input); t += 1 / 30;
    if (process.env.TRACE && Math.round(t * 30) % 15 === 0) console.log(`  ${t.toFixed(1)}s ${cls} hp ${Math.round(p.hp)} | ${foes.map(m => `${m.name} ${Math.round(m.hp)} ${m.state}/${m.ai?.phase} d=${g.dist2d(m.pos, p.pos).toFixed(1)}`).join(' | ')}`);
    if (p.res < 0) p.res = 0;
  }
  taken = Math.max(0, hp0 - p.hp) / p.maxHp;
  const won = !p.dead && foes.every(m => m.dead);
  for (const m of foes) { m.gone = true; }
  g.updateGame(1 / 30, {}); // clears them away
  for (const m of G.mobs) g.removeUnit(m); G.mobs.length = 0; G.projectiles.length = 0;
  return { won, t, taken: p.dead ? 1 : taken };
}
const TYPES = only.length ? only : Object.keys(D.MOBS).filter(k => !D.MOBS[k].dummy && !['vex', 'grizzik', 'barrow_king', 'alpha', 'firebrand', 'fennic'].includes(k));
const SKILLS = [['masher', 0.15], ['average', 0.5], ['expert', 0.85]];
const pad = (s, n) => String(s).padEnd(n);
console.log(`${N} fights each; win% / median seconds / median health lost\n`);
console.log(pad('creature (level)', 26) + ['warrior', 'mage'].map(c => SKILLS.map(([n]) => pad(`${c[0]}-${n}`, 18)).join('')).join(''));
for (const type of TYPES) {
  for (const count of type === 'rat' || type === 'wolf' || type === 'hollow_rat' ? [1, +(process.env.PACK || 3)] : [1]) {
    const def = D.MOBS[type], level = Math.round((def.lv[0] + def.lv[1]) / 2);
    let row = pad(`${def.name}${count > 1 ? ' x' + count : ''} (${level})`, 26);
    for (const cls of ['warrior', 'mage']) for (const [, sk] of SKILLS) {
      const R = []; for (let i = 0; i < N; i++) R.push(fight(cls, sk, type, count));
      const med = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
      const win = R.filter(r => r.won).length / N;
      row += pad(`${Math.round(win * 100)}% ${med(R.filter(r => r.won).map(r => r.t)) ?.toFixed?.(0) ?? '-'}s ${Math.round(med(R.map(r => r.taken)) * 100)}%`, 18);
    }
    console.log(row);
  }
}
