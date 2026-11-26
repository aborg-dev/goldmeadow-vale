// Professions: herb & ore nodes in the world, gathering, skill-ups, trainers, and crafting.
import * as THREE from 'three';
import { NODES, RECIPES, PROFESSIONS, PROF_RANKS, ITEMS, CITY, cp } from './data.js';
import { heightAt, isWater, roadDist, collide } from './world.js';
import { G, addItem, bagCount, removeItem, err, dist2d } from './game.js';
import * as UI from './ui.js';
import * as FX from './fx.js';
import { sfx } from './audio.js';
import { texturize } from './pixtex.js';

const rand = (a, b) => a + Math.random() * (b - a);
/** Places with a forge/anvil for blacksmithing. */
export const STATIONS = [{ x: 21.5, z: -7, name: 'Ashford smithy' }, { x: cp(-7.4, 36.5)[0], z: cp(-7.4, 36.5)[1], name: 'Valcrest forge' }];

// ---------------- node models ----------------
const mats = new Map();
function mat(color, o = {}) {
  const k = color + JSON.stringify(o);
  if (!mats.has(k)) mats.set(k, o.basic ? new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(o.glow || 1) }) : texturize(new THREE.MeshLambertMaterial({ color, flatShading: true }), o.tex || 'leaves'));
  return mats.get(k);
}
function part(g, geo, m, x, y, z, rx = 0, ry = 0, rz = 0, s = [1, 1, 1]) {
  const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.scale.set(...s); o.castShadow = true; g.add(o); return o;
}
const GEO = { stem: new THREE.CylinderGeometry(0.03, 0.04, 1, 4), leaf: new THREE.OctahedronGeometry(0.18, 0), bloom: new THREE.IcosahedronGeometry(0.1, 0), rock: new THREE.DodecahedronGeometry(0.8, 0), nug: new THREE.OctahedronGeometry(0.2, 0), cap: new THREE.SphereGeometry(0.22, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2) };
function buildNode(def) {
  const g = new THREE.Group(), c = def.color;
  if (def.model === 'ore') {
    part(g, GEO.rock, mat(0x6a665e, { tex: 'rock' }), 0, 0.35, 0, 0.3, 0.5, 0, [1.1, 0.75, 0.95]);
    part(g, GEO.rock, mat(0x5e5a52, { tex: 'rock' }), 0.6, 0.2, 0.3, 0.6, 1.2, 0.2, [0.6, 0.5, 0.6]);
    for (let i = 0; i < 7; i++) { const a = i * 2.1; part(g, GEO.nug, mat(c, { tex: 'rock' }), Math.cos(a) * 0.6, 0.35 + (i % 3) * 0.2, Math.sin(a) * 0.55, a, a, 0, [1, 0.8, 1]); }
    part(g, GEO.nug, mat(c, { basic: true, glow: 1.3 }), 0.2, 0.95, 0.1, 0.5, 0.2, 0, [0.6, 0.6, 0.6]);
  } else if (def.model === 'mushroom') {
    for (let i = 0; i < 5; i++) {
      const a = i * 1.3, r = i ? 0.3 : 0, h = 0.25 + (i % 3) * 0.12, x = Math.cos(a) * r, z = Math.sin(a) * r;
      part(g, GEO.stem, mat(0xe8dcc8), x, h / 2, z, 0, 0, 0, [1.5, h, 1.5]);
      part(g, GEO.cap, mat(c, { basic: i === 0, glow: 1.2 }), x, h, z, 0, 0, 0, [1.1 - i * 0.12, 0.9, 1.1 - i * 0.12]);
    }
  } else if (def.model === 'lily') {
    const pad = new THREE.Mesh(new THREE.CircleGeometry(0.45, 9), mat(0x3a7a3a)); pad.rotation.x = -Math.PI / 2; pad.position.y = 0.05; g.add(pad);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; part(g, GEO.leaf, mat(c, { basic: true, glow: 1.4 }), Math.cos(a) * 0.12, 0.18, Math.sin(a) * 0.12, 0.6, a, 0, [0.7, 1.3, 0.5]); }
    part(g, GEO.bloom, mat(0xfff0a0, { basic: true, glow: 1.5 }), 0, 0.2, 0);
  } else {
    // herb-like plants: a tuft of stems with leaves and coloured blossoms
    const n = def.model === 'bramble' ? 7 : 5;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2 + 0.3, lean = 0.25, h = 0.5 + (i % 3) * 0.15;
      const s = part(g, GEO.stem, mat(def.model === 'ember' ? 0x6a2a1a : 0x4a7a2a), Math.cos(a) * 0.1, h / 2, Math.sin(a) * 0.1, Math.sin(a) * lean, 0, -Math.cos(a) * lean, [1, h, 1]);
      part(g, GEO.leaf, mat(def.model === 'ember' ? 0x8a3a1a : 0x4a8a2a), Math.cos(a) * 0.22, h * 0.45, Math.sin(a) * 0.22, 0, a, 0.9, [1, 0.4, 0.6]);
      part(g, GEO.bloom, mat(c, { basic: def.model === 'ember', glow: 1.8 }), Math.cos(a) * (0.1 + h * 0.25), h, Math.sin(a) * (0.1 + h * 0.25), a, a, 0, def.model === 'bramble' ? [0.8, 0.8, 0.8] : [1.2, 0.8, 1.2]);
      void s;
    }
  }
  return g;
}

// ---------------- spawning ----------------
const HITMAT = new THREE.MeshBasicMaterial({ visible: false });
function validSpot(def, x, z) {
  if (Math.hypot(x - CITY.x, z - CITY.z) < CITY.r + 8) return false;
  if (Math.max(Math.abs(x), Math.abs(z)) > 240) return false;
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
    n.mesh.position.copy(n.pos); n.mesh.rotation.y = Math.random() * 6.28;
    n.active = true; n.mesh.visible = true;
    return true;
  }
  return false;
}
export function spawnNodes() {
  G.nodes = [];
  for (const type in NODES) {
    const def = NODES[type];
    for (let i = 0; i < def.n; i++) {
      const mesh = buildNode(def); if (def.prof === 'herbalism') mesh.scale.setScalar(1.45); G.scene.add(mesh);
      const n = { kind: 'node', type, def, name: def.name, pos: new THREE.Vector3(), mesh, active: false, respawnAt: 0 };
      const hb = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 1.6, 8), HITMAT); hb.position.y = 0.8; hb.userData.object = n; mesh.add(hb);
      G.pickables.push(hb);
      G.nodes.push(n);
      if (!placeNode(n)) { mesh.visible = false; n.respawnAt = G.t + 30; }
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
    UI.chat(`Your skill in ${PROFESSIONS[id].name} has increased to ${pr.skill}.`, 'skill');
    sfx('skillup');
    if (pr.skill === pr.max && pr.max < 100) UI.chat(`You've reached the ${PROF_RANKS[0].name} cap. Visit a trainer in Valcrest to learn more.`, 'sys');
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
  UI.castBar(p.cast);
  sfx(mining ? 'mine' : 'herb');
  if (mining) { p.attackStart = G.t; for (const d of [0.9, 1.8]) setTimeout(() => { if (p.cast && p.cast.node === n) { p.attackStart = G.t; sfx('mine'); FX.burst(n.pos, 0xffd890, 6, { y: 0.6, size: 0.12, speed: 3, life: 0.35, flash: false, gravity: 9 }); } }, d * 1000); }
}
export function finishGather(n) {
  if (!n.active) return;
  const def = n.def, mining = def.prof === 'mining';
  const count = mining ? 1 + (Math.random() < 0.6 ? 1 : 0) + (Math.random() < 0.15 ? 1 : 0) : 1 + (Math.random() < 0.35 ? 1 : 0);
  if (!addItem(def.item, count)) return err('Inventory is full');
  if (mining && Math.random() < 0.35) addItem('rough_stone', 1 + (Math.random() < 0.5 ? 1 : 0));
  skillUp(def.prof, def.skill);
  n.active = false; n.mesh.visible = false; n.respawnAt = G.t + rand(60, 110);
  sfx(mining ? 'mine' : 'loot');
  FX.burst(n.pos, mining ? 0xd8c8a0 : def.color, 10, { y: 0.4, size: 0.16, speed: 3, life: 0.5, flash: false, gravity: 6 });
  if (!mining) FX.spiral(n.pos, def.color, 14, 1.5);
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
  const p = G.player, r = RECIPES[rid];
  const why = craftProblem(rid); if (why) return err(why);
  if (p.cast) return err('You are busy');
  if (p.inCombat) return err("You can't do that while in combat");
  if (p.moving) return err("Can't do that while moving");
  p.craftLeft = Math.max(1, Math.min(count, craftableCount(rid)));
  p.cast = { id: '_craft', name: r.name, start: G.t, end: G.t + r.time, recipe: rid, pos: p.pos.clone() };
  UI.castBar(p.cast);
  sfx(r.prof === 'blacksmithing' ? 'smith' : r.prof === 'alchemy' ? 'brew' : 'sew');
}
export function finishCraft(rid) {
  const p = G.player, r = RECIPES[rid];
  if (craftProblem(rid)) { p.craftLeft = 0; return err(craftProblem(rid)); }
  for (const id in r.mats) removeItem(id, r.mats[id]);
  if (!addItem(r.out, r.n)) { for (const id in r.mats) addItem(id, r.mats[id]); p.craftLeft = 0; return err('Inventory is full'); }
  skillUp(r.prof, r.req);
  FX.burst(p.pos, r.prof === 'alchemy' ? 0x9a6aff : r.prof === 'blacksmithing' ? 0xffb050 : 0xf0e0b0, 12, { y: 1.1, size: 0.15, speed: 3, life: 0.5, flash: false });
  sfx('craftdone');
  UI.refreshProfessions();
  p.craftLeft = (p.craftLeft || 1) - 1;
  if (p.craftLeft > 0 && !craftProblem(rid)) setTimeout(() => { if (!p.cast && !p.dead && p.craftLeft > 0) { const left = p.craftLeft; startCraft(rid, left); } }, 250);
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
  const p = G.player, R = PROF_RANKS[rank];
  if (p.money < R.cost) return err('You do not have enough money');
  const pr = profOf(id);
  if (rank === 1 && (!pr || pr.skill < R.minSkill || p.level < R.level)) return err(`Requires skill ${R.minSkill} and level ${R.level}`);
  p.money -= R.cost;
  p.prof = p.prof || {};
  if (!pr) p.prof[id] = { skill: 1, max: R.max };
  else pr.max = R.max;
  UI.chat(`You have learned ${R.name} ${PROFESSIONS[id].name}.`, 'skill');
  if (id === 'mining' && !bagCount('mining_pick')) UI.chat('Tip: buy a Mining Pick from a blacksmith before heading out.', 'sys');
  if (!pr && PROFESSIONS[id].kind === 'gather') UI.chat(`${PROFESSIONS[id].name} nodes now show on your minimap.`, 'sys');
  sfx('questAccept');
  UI.refreshAll(); UI.refreshProfessions();
}
export function knownRecipes(prof) { return Object.keys(RECIPES).filter(k => RECIPES[k].prof === prof).sort((a, b) => RECIPES[a].req - RECIPES[b].req); }
export { ITEMS };
