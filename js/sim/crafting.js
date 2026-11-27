// Professions: herb & ore nodes in the world, gathering, skill-ups, trainers, and crafting.
// (Node models are drawn by js/view.js.)
import * as THREE from 'three';
import { NODES, RECIPES, PROFESSIONS, PROF_RANKS, ITEMS, CITY, cd } from './data.js';
import { heightAt, isWater, roadDist, collide, X0, Z0, SIZE_X, SIZE_Z } from './terrain.js';
import { G, addItem, bagCount, removeItem, err, dist2d, after } from './game.js';
import { emit } from './events.js';

const rand = (a, b) => a + Math.random() * (b - a);
/** Places with a forge/anvil for blacksmithing. */
export const STATIONS = [{ x: 21.5, z: -7, name: 'Ashford smithy' }, { x: cd('avenue', -7.4, 36.5)[0], z: cd('avenue', -7.4, 36.5)[1], name: 'Valcrest forge' }];

// ---------------- spawning ----------------
let nodeId = 1;
function validSpot(def, x, z) {
  if (Math.hypot(x - CITY.x, z - CITY.z) < CITY.r + 8 || isWater(x, z) && def.model !== 'lily') return false;
  if (x < X0 + 80 || x > X0 + SIZE_X - 80 || z < Z0 + 80 || z > Z0 + SIZE_Z - 80) return false; // not up in the edge mountains
  const h = heightAt(x, z);
  if (def.model === 'lily') { if (h > 1.2 || h < -1.4) return false; }
  else if (isWater(x, z) || h < 0.3) return false;
  if (roadDist(x, z) < 3) return false;
  const p = { x, z }; collide(p, 1.0); if (Math.abs(p.x - x) > 0.01 || Math.abs(p.z - z) > 0.01) return false;
  for (const n of G.nodes) if (n.active && Math.hypot(n.pos.x - x, n.pos.z - z) < 6) return false;
  return true;
}
function placeNode(n) {
  const def = n.def;
  for (let tries = 0; tries < 60; tries++) {
    const [cx, cz, r0, r1] = def.areas[Math.floor(Math.random() * def.areas.length)];
    const a = Math.random() * Math.PI * 2, r = r0 + Math.sqrt(Math.random()) * (r1 - r0);
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    if (!validSpot(def, x, z)) continue;
    n.pos.set(x, heightAt(x, z), z);
    n.yaw = Math.random() * 6.28;
    n.active = true;
    return true;
  }
  return false;
}
export function spawnNodes() {
  G.nodes = [];
  for (const type in NODES) {
    const def = NODES[type];
    for (let i = 0; i < def.n; i++) {
      const n = { id: 'node' + nodeId++, kind: 'node', type, def, name: def.name, pos: new THREE.Vector3(), yaw: 0, active: false, respawnAt: 0 };
      G.nodes.push(n);
      if (!placeNode(n)) n.respawnAt = G.t + 30;
      emit('spawn', n);
    }
  }
}
export function updateNodes() {
  for (const n of G.nodes) if (!n.active && n.respawnAt && G.t > n.respawnAt) { n.respawnAt = 0; if (!placeNode(n)) n.respawnAt = G.t + 20; }
}

// ---------------- skills ----------------
export function profOf(id) { return G.player.prof && G.player.prof[id]; }
/** orange / yellow / green / grey by how far the player's skill is above the requirement, or 'red' if too low. */
export function difficulty(skill, req) {
  if (skill < req) return 'red';
  const d = skill - req;
  return d < 10 ? 'orange' : d < 20 ? 'yellow' : d < 30 ? 'green' : 'gray';
}
export const DIFF_COLOR = { red: '#ff3a3a', orange: '#ff8a2a', yellow: '#ffe040', green: '#40d040', gray: '#9a9a9a' };
function skillUp(id, req) {
  const pr = profOf(id); if (!pr || pr.skill >= pr.max) return;
  const c = { orange: 1, yellow: 0.6, green: 0.25 }[difficulty(pr.skill, req)] || 0;
  if (Math.random() < c) {
    pr.skill++;
    emit('chat', `Your skill in ${PROFESSIONS[id].name} has increased to ${pr.skill}.`, 'skill');
    emit('sound', 'skillup');
    if (pr.skill === pr.max && pr.max < 100) emit('chat', `You've reached the ${PROF_RANKS[0].name} cap. Visit a trainer in Valcrest to learn more.`, 'sys');
  }
}

// ---------------- gathering ----------------
export function canGather(n) {
  const pr = profOf(n.def.prof);
  if (!n.active) return { ok: false };
  if (!pr) return { ok: false, why: `Requires ${PROFESSIONS[n.def.prof].name}` };
  if (pr.skill < n.def.skill) return { ok: false, why: `Requires ${PROFESSIONS[n.def.prof].name} (${n.def.skill})` };
  if (n.def.prof === 'mining' && !bagCount('mining_pick')) return { ok: false, why: 'Requires a Mining Pick' };
  return { ok: true };
}
export function startGather(n) {
  const p = G.player;
  const c = canGather(n); if (!c.ok) { if (c.why) err(c.why); return; }
  if (dist2d(p.pos, n.pos) > 5) return err('You are too far away');
  if (p.cast || p.inCombat) return err(p.inCombat ? "You can't do that while in combat" : 'You are busy');
  const mining = n.def.prof === 'mining';
  p.yaw = Math.atan2(n.pos.x - p.pos.x, n.pos.z - p.pos.z);
  p.cast = { id: '_gather', name: mining ? 'Mining' : 'Herb Gathering', start: G.t, end: G.t + (mining ? 2.6 : 1.8), node: n, pos: p.pos.clone() };
  emit('castbar', p.cast);
  emit('sound', mining ? 'mine' : 'herb');
  // each swing of the pick
  if (mining) { p.attackStart = G.t; for (const d of [0.9, 1.8]) after(d, () => { if (p.cast && p.cast.node === n) { p.attackStart = G.t; emit('sound', 'mine'); emit('fx', 'chips', { pos: n.pos }); } }); }
}
export function finishGather(n) {
  if (!n.active) return;
  const def = n.def, mining = def.prof === 'mining';
  const count = mining ? 1 + (Math.random() < 0.6 ? 1 : 0) + (Math.random() < 0.15 ? 1 : 0) : 1 + (Math.random() < 0.35 ? 1 : 0);
  if (!addItem(def.item, count)) return err('Inventory is full');
  if (mining && Math.random() < 0.35) addItem('rough_stone', 1 + (Math.random() < 0.5 ? 1 : 0));
  skillUp(def.prof, def.skill);
  n.active = false; n.respawnAt = G.t + rand(60, 110);
  emit('sound', mining ? 'mine' : 'loot');
  emit('fx', 'gathered', { pos: n.pos.clone(), color: def.color, mining });
}

// ---------------- crafting ----------------
export function nearStation() { const p = G.player; return STATIONS.some(s => Math.hypot(s.x - p.pos.x, s.z - p.pos.z) < 8); }
/** How many times the recipe can be made from what's in the bags. */
export function craftableCount(rid) {
  const r = RECIPES[rid]; let n = Infinity;
  for (const id in r.mats) n = Math.min(n, Math.floor(bagCount(id) / r.mats[id]));
  return n === Infinity ? 0 : n;
}
export function craftProblem(rid) {
  const r = RECIPES[rid], pr = profOf(r.prof);
  if (!pr) return `Requires ${PROFESSIONS[r.prof].name}`;
  if (pr.skill < r.req) return `Requires ${PROFESSIONS[r.prof].name} (${r.req})`;
  if (r.station === 'forge' && !nearStation()) return 'Requires a forge and anvil (Ashford smithy or the Valcrest forge)';
  if (craftableCount(rid) < 1) return 'Missing reagents';
  return null;
}
export function startCraft(rid, count = 1) {
  if (G.remote && !G.predicting) return G.remote('startCraft', [...arguments]); // (multiplayer: the server does it)
  const p = G.player, r = RECIPES[rid];
  const why = craftProblem(rid); if (why) return err(why);
  if (p.cast) return err('You are busy');
  if (p.inCombat) return err("You can't do that while in combat");
  if (p.moving) return err("Can't do that while moving");
  p.craftLeft = Math.max(1, Math.min(count, craftableCount(rid)));
  p.cast = { id: '_craft', name: r.name, start: G.t, end: G.t + r.time, recipe: rid, pos: p.pos.clone() };
  emit('castbar', p.cast);
  emit('sound', r.prof === 'blacksmithing' ? 'smith' : r.prof === 'alchemy' ? 'brew' : 'sew');
}
export function finishCraft(rid) {
  const p = G.player, r = RECIPES[rid];
  if (craftProblem(rid)) { p.craftLeft = 0; return err(craftProblem(rid)); }
  for (const id in r.mats) removeItem(id, r.mats[id]);
  if (!addItem(r.out, r.n)) { for (const id in r.mats) addItem(id, r.mats[id]); p.craftLeft = 0; return err('Inventory is full'); }
  skillUp(r.prof, r.req);
  emit('fx', 'crafted', { unit: p, prof: r.prof });
  emit('sound', 'craftdone');
  emit('refresh', 'professions');
  p.craftLeft = (p.craftLeft || 1) - 1;
  if (p.craftLeft > 0 && !craftProblem(rid)) after(0.25, () => { if (!p.cast && !p.dead && p.craftLeft > 0) { const left = p.craftLeft; startCraft(rid, left); } });
  else p.craftLeft = 0;
}

// ---------------- trainers ----------------
export function trainOptions(trainer) {
  const p = G.player, out = [];
  for (const id of trainer.profs) {
    const pr = profOf(id), rank = PROF_RANKS[trainer.rank];
    if (!pr && trainer.rank === 0) out.push({ id, rank: 0, label: `Train me in ${PROFESSIONS[id].name}`, cost: rank.cost, ok: true });
    else if (!pr && trainer.rank === 1) out.push({ id, rank: 0, label: `Train me in ${PROFESSIONS[id].name}`, cost: PROF_RANKS[0].cost, ok: true });
    else if (pr && trainer.rank === 1 && pr.max < rank.max) {
      const ok = pr.skill >= rank.minSkill && p.level >= rank.level;
      out.push({ id, rank: 1, label: `${rank.name} ${PROFESSIONS[id].name}`, cost: rank.cost, ok, why: ok ? '' : `needs skill ${rank.minSkill} and level ${rank.level}` });
    }
  }
  return out;
}
export function train(id, rank) {
  if (G.remote && !G.predicting) return G.remote('train', [...arguments]); // (multiplayer: the server does it)
  const p = G.player, R = PROF_RANKS[rank];
  if (p.money < R.cost) return err('You do not have enough money');
  const pr = profOf(id);
  if (rank === 1 && (!pr || pr.skill < R.minSkill || p.level < R.level)) return err(`Requires skill ${R.minSkill} and level ${R.level}`);
  p.money -= R.cost;
  p.prof = p.prof || {};
  if (!pr) p.prof[id] = { skill: 1, max: R.max };
  else pr.max = R.max;
  emit('chat', `You have learned ${R.name} ${PROFESSIONS[id].name}.`, 'skill');
  if (id === 'mining' && !bagCount('mining_pick')) emit('chat', 'Tip: buy a Mining Pick from a blacksmith before heading out.', 'sys');
  if (!pr && PROFESSIONS[id].kind === 'gather') emit('chat', `${PROFESSIONS[id].name} nodes now show on your minimap.`, 'sys');
  emit('sound', 'questAccept');
  emit('refresh', 'all'); emit('refresh', 'professions');
}
export function knownRecipes(prof) { return Object.keys(RECIPES).filter(k => RECIPES[k].prof === prof).sort((a, b) => RECIPES[a].req - RECIPES[b].req); }
export { ITEMS };
