// Valcrest's population: citizens on errands, patrolling guards, children at play, a bard,
// plus the street graph that citizens and bots use to find their way around the walls.
// (The purely decorative life of the city, pigeons, fountain, bells and fireworks, is in js/view-city.js.)
import * as THREE from 'three';
import { CITY, cp, cd, DISTRICTS, LANDMARKS, CITY_LINES as LINES, GUARD_GREET } from './data.js';
import { STREETS, wallSD, HOUSES } from './cityplan.js';
import { heightAt, surfaceAt } from './terrain.js';
import { G, addUnit, dist2d, turnTo, nearestPlayer, playerDist } from './game.js';
import { emit } from './events.js';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// ---------------- street graph (city-local coordinates) ----------------
const { N, E } = STREETS;
const adj = {};
for (const k in N) adj[k] = [];
for (const [a, b] of E) { adj[a].push(b); adj[b].push(a); }
const W = {}; for (const k in N) { const [x, z] = cp(N[k][0], N[k][1]); W[k] = { x, z }; }

export const insideCity = (x, z, pad = 0) => wallSD(x - CITY.x, z - CITY.z) < -2 + pad;
function nearestNode(x, z, allowOutside = false) {
  if (!insideCity(x, z) && !allowOutside) return 'GO';
  let best = null, bd = 1e9;
  for (const k in W) { if (k === 'GO' && insideCity(x, z)) continue; const d = Math.hypot(W[k].x - x, W[k].z - z); if (d < bd) { bd = d; best = k; } }
  return best;
}
function path(a, b) {
  // Dijkstra over the street graph (a few hundred corners)
  const dist = {}, prev = {}, todo = new Set(Object.keys(N));
  for (const k in N) dist[k] = Infinity;
  dist[a] = 0;
  while (todo.size) {
    let u = null; for (const k of todo) if (u === null || dist[k] < dist[u]) u = k;
    todo.delete(u); if (u === b) break;
    for (const v of adj[u]) { const d = dist[u] + Math.hypot(W[u].x - W[v].x, W[u].z - W[v].z); if (d < dist[v]) { dist[v] = d; prev[v] = u; } }
  }
  const out = []; let u = b; while (u && u !== a) { out.unshift(u); u = prev[u]; } out.unshift(a);
  return out;
}
/**
 * Route between two world points that respects the city walls: returns a list of world waypoints
 * (possibly empty for a straight walk). Used by bots and citizens.
 */
export function cityRoute(fx, fz, tx, tz) {
  const fin = insideCity(fx, fz, 3), tin = insideCity(tx, tz, 3);
  if (!fin && !tin) {
    // detour around the walls if the straight line would cut through the city
    const dx = tx - fx, dz = tz - fz, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((CITY.x - fx) * dx + (CITY.z - fz) * dz) / L2));
    const px = fx + dx * t, pz = fz + dz * t, d = Math.hypot(px - CITY.x, pz - CITY.z);
    if (d < CITY.r + 6) { const a = Math.atan2(pz - CITY.z, px - CITY.x); return [{ x: CITY.x + Math.cos(a) * (CITY.r + 16), z: CITY.z + Math.sin(a) * (CITY.r + 16) }]; }
    return [];
  }
  const a = nearestNode(fx, fz), b = nearestNode(tx, tz);
  if (a === b) return [];
  return path(a, b).map(k => ({ x: W[k].x, z: W[k].z }));
}

// ---------------- people ----------------
const FIRST = ['Alda', 'Bertram', 'Corin', 'Della', 'Edric', 'Fenna', 'Garrick', 'Hester', 'Ivo', 'Jessa', 'Kell', 'Linnea', 'Matthias', 'Nell', 'Osric', 'Perrin', 'Quenby', 'Rowan', 'Sela', 'Tamsin', 'Ulric', 'Vera', 'Wendell', 'Yara'];
const ROLES = [
  ['Citizen', null], ['Citizen', null], ['Citizen', null], ['Merchant', 'trader'], ['Dockhand', null], ['Scribe', null], ['Baker', 'trader'], ['Noble', 'noble'], ['Pilgrim', null], ['Laborer', null],
];
const SHIRTS = [0x8a3a2a, 0x2a5a8a, 0x6a8a3a, 0xc8a060, 0x6a3a8a, 0x3a6a6a, 0xa86a3a, 0xd8d0c0, 0x5a4a3a, 0x8a2a4a];
const PANTS = [0x3a2a1a, 0x2a2a3a, 0x4a3a2a, 0x3a3a3a, 0x5a4a3a];
const SKIN = [0xf0c8a0, 0xe0b08a, 0xc8946c, 0xb07a55, 0x8a5a3a];
const HAIR = [0x2a1a0a, 0x5a3a1e, 0xd8c89a, 0x8a3a1a, 0x111111, 0x999999, 0xb06a2a, 0xdddddd];


let citizens = [], initialized = false;

function makeLook(kind) {
  if (kind === 'guard') return { shirt: 0x2a4f8a, pants: 0x2a2a2a, skin: pick(SKIN), helm: 0xb8c0c8, shoulders: 0xb8c0c8, cape: 0x23407a, weapon: 'sword' };
  const l = { shirt: pick(SHIRTS), pants: pick(PANTS), skin: pick(SKIN), hair: pick(HAIR) };
  if (Math.random() < 0.25) l.hat = pick([0x6a4a2a, 0x2a2a2a, 0x8a2a2a, 0x3a5a3a]);
  if (Math.random() < 0.2 && kind !== 'kid') l.beard = l.hair;
  if (kind === 'noble') { l.cape = pick([0x6a1a2a, 0x23407a, 0x2a5a3a]); l.shirt = pick([0x8a2a4a, 0x2a3a6a, 0xd8b44a]); }
  if (kind === 'bard') { l.shirt = 0x8a3a8a; l.hat = 0x2a6a3a; l.cape = 0xc8a030; }
  return l;
}
function addPerson(kind, at, o = {}) {
  const role = kind === 'citizen' ? pick(ROLES) : null;
  const name = kind === 'guard' ? 'Valcrest Guard' : kind === 'kid' ? pick(['Tobin', 'Lark', 'Wren', 'Milo', 'Poppy']) : kind === 'bard' ? 'Lyric Finchley' : pick(FIRST) + ' ' + pick(['Ashby', 'Brook', 'Cole', 'Dunn', 'Fairweather', 'Hale', 'Marsh', 'Penn', 'Reed', 'Thatcher', 'Wells']);
  const title = kind === 'guard' ? 'City Watch' : kind === 'kid' ? 'Child' : kind === 'bard' ? 'Bard' : role[0];
  const sub = kind === 'citizen' ? (role[1] || 'any') : kind;
  const look = makeLook(role && role[1] === 'noble' ? 'noble' : kind);
  const vg = kind === 'kid' ? 'child' : kind === 'guard' ? 'male' : Math.random() < 0.5 ? 'female' : 'male';
  const c = {
    voice: { gender: vg, pitch: 0.85 + Math.random() * 0.3, rate: 0.92 + Math.random() * 0.2 },
    kind: 'citizen', role: kind, sub, name, title, level: kind === 'guard' ? 30 : 1, dead: false, auras: [], hp: 1, maxHp: 1, radius: 0.5,
    pos: new THREE.Vector3(), yaw: rand(0, 6.28), def: kind === 'guard' ? { guard: true, greet: GUARD_GREET } : { greet: pick(LINES[sub] || LINES.any) },
    node: o.node || null, prevNode: null, goal: null, wait: rand(0, 4), speed: 0, sayAt: 0, loop: o.loop || null, loopI: 0, home: o.home, anchor: o.anchor,
  };
  c.pos.set(at.x, heightAt(at.x, at.z), at.z);
  c.look = { ...look, scale: kind === 'kid' ? 0.62 : 1 };
  citizens.push(c);
  addUnit(c);
  return c;
}
const nodeKeys = Object.keys(N).filter(k => !STREETS.noWander.includes(k));

// ---------------- homes and the daily round ----------------
// Every townsperson has a home that suits their station (nobles on Crownhill, traders over their own
// shop or workshop, everyone else in Lowtown). By day they work or walk the streets, in the evening
// some go to the Copper Kettle, and at night everyone goes home.
const HW = HOUSES.map(h => ({ ...h, wdoor: cp(...h.door), wentry: cp(...h.entry), wspots: [h.centre, ...h.spots].map(q => cp(...q)), wstreet: cp(h.street.x, h.street.z), residents: 0 }));
const CAP = { rich: 2, middle: 3, poor: 4 };
function assignHome(c) {
  const ok = (h, ws) => ws.includes(h.wealth) && h.type !== 'warehouse' && h.residents < CAP[h.wealth];
  let cands;
  if (c.sub === 'noble') cands = HW.filter(h => ok(h, ['rich']));
  else if (c.sub === 'trader') cands = HW.filter(h => ok(h, ['middle']) && (h.type === 'shop' || h.type === 'workshop') && !h.residents);
  if (!cands || !cands.length) cands = HW.filter(h => ok(h, c.role === 'kid' ? ['poor', 'middle'] : ['poor', 'middle']));
  if (!cands.length) return;
  const h = pick(cands); h.residents++;
  c.house = h.id;
  if (h.type === 'shop' || h.type === 'workshop') c.workHouse = h.id; // they live over their work
}
const isNight = (t) => t >= 0.875 || t < 0.265, isEvening = (t) => t >= 0.76 && t < 0.875;
function wantedMode(c) {
  if (c.house == null) return 'street';
  const t = G.dayTime;
  if (isNight(t)) return 'home';
  if (isEvening(t) && c.tavernGoer) return 'tavern';
  if (c.workHouse != null && G.t > (c.breakUntil || 0)) return 'work';
  return 'street';
}
const nearerNode = (h, x, z) => [h.street.a, h.street.b].filter(k => W[k]).sort((a, b) => Math.hypot(W[a].x - x, W[a].z - z) - Math.hypot(W[b].x - x, W[b].z - z))[0] || nearestNode(h.wstreet[0], h.wstreet[1]);
function tripTo(c, mode) {
  const pts = [];
  let start;
  if (c.inHouse != null) { const h = HW[c.inHouse]; pts.push(h.wentry, h.wdoor, h.wstreet); start = nearerNode(h, h.wstreet[0], h.wstreet[1]); }
  else start = nearestNode(c.pos.x, c.pos.z);
  let end, tail = [];
  if (mode === 'home' || mode === 'work') {
    const h = HW[mode === 'home' ? c.house : c.workHouse];
    end = nearerNode(h, W[start].x, W[start].z);
    tail = [h.wstreet, h.wdoor, h.wentry, pick(h.wspots)];
    c.target = h.id;
  } else if (mode === 'tavern') { end = 'TAV'; tail = [[W.TAV.x + rand(-2.5, 2.5), W.TAV.z + rand(-2.5, 2.5)]]; }
  else if (mode === 'bard') { end = 'TAV'; tail = [[c.anchor.x, c.anchor.z]]; }
  else end = pick(nodeKeys);
  const route = (start && end ? path(start, end) : []).map(k => [W[k].x, W[k].z]);
  c.plan = pts.concat(route, tail); c.mode = mode; c.inHouse = null; c.goal = null; c.node = end; c.sitting = false; c.wait = 0;
}
function arrive(c) {
  if (c.mode === 'home' || c.mode === 'work') { c.inHouse = c.target; c.sitting = c.mode === 'home' && Math.random() < 0.7; c.idleUntil = G.t + rand(20, 50); }
  if (c.mode === 'work') c.workUntil = G.t + rand(90, 220);
}

export function spawnCity() {
  if (initialized) return;
  initialized = true;
  G.citizens = citizens;
  // citizens wandering the streets
  for (let i = 0; i < 60; i++) { const k = pick(nodeKeys); const c = addPerson('citizen', { x: W[k].x + rand(-2, 2), z: W[k].z + rand(-2, 2) }, { node: k }); assignHome(c); c.tavernGoer = Math.random() < 0.3; c.mode = 'street'; }
  // guards: two at the gate, two at the keep, one on the avenue, patrols on the plaza, the avenue and the ring road
  for (const [d, lx, lz, yaw] of [['gate', -3.6, 56, 0], ['gate', 3.6, 56, 0], ['keep', -4.5, -30, 0], ['keep', 4.5, -30, 0], ['avenue', 4, 30, -Math.PI / 2], ['cathedral', 24, -5, -Math.PI / 2], ['spire', -27, -5, Math.PI / 2]]) {
    const [x, z] = cd(d, lx, lz); const g = addPerson('guard', { x, z }, { anchor: { x, z, yaw } }); g.yaw = yaw;
  }
  // patrols walk out and back along routes between the gate, the plaza, the keep, the harbour and the quarters
  const there = (a, b) => { const p = path(a, b); return p.concat(p.slice(1, -1).reverse()); };
  const near = (x, z) => nearestNode(CITY.x + x, CITY.z + z);
  const plaza = near(DISTRICTS.plaza[0], DISTRICTS.plaza[1] + 32);
  for (const [a, b] of [['G0', plaza], [plaza, 'KEEP'], [plaza, 'BN'], ['BS', 'TAV'], [plaza, 'SPI'], ['YARD', 'OQ1'], ['CAT', 'PARK'], [near(-120, 140), near(150, 120)]]) {
    const r = there(a, b); if (r.length > 1) addPerson('guard', W[r[0]], { loop: r, node: r[0] });
  }
  // children chasing each other around the fountain
  const [px, pz] = cd('plaza', 0, 0);
  for (let i = 0; i < 4; i++) { const a = i * 1.6; const c = addPerson('kid', { x: px + Math.cos(a) * 7, z: pz + Math.sin(a) * 7 }); c.tagAng = a; c.tagSp = rand(0.5, 0.8) * (i % 2 ? 1 : -1); c.tagR = rand(6.2, 8); c.tagC = [px, pz]; assignHome(c); c.mode = 'street'; c.node = nearestNode(c.pos.x, c.pos.z); }
  // a bard playing on the tavern patio
  { const [x, z] = cd('tavern', 12.5, 22.5); const b = addPerson('bard', { x, z }, { anchor: { x, z, yaw: -Math.PI / 2 } }); b.yaw = -Math.PI / 2; G.bard = b; assignHome(b); b.mode = 'bard'; }
}

function say(c, text) {
  emit('bubble', c, text);
  if (playerDist(c.pos) < 25) emit('chat', `[${c.name}] says: ${text}`, 'say');
}
export function interactCitizen(c) {
  if (G.remote && !G.predicting) return G.remote('interactCitizen', [...arguments]); // (multiplayer: the server does it)
  if (c.role === 'guard') { emit('openNpc', c); return; }
  c.talkUntil = G.t + 6; c.talkTo = G.player; c.yaw = Math.atan2(G.player.pos.x - c.pos.x, G.player.pos.z - c.pos.z);
  const list = LINES[c.sub] ? c.sub : 'any', i = Math.floor(Math.random() * LINES[list].length), line = LINES[list][i];
  say(c, line);
  const g = c.role === 'guard' || c.role === 'bard' ? 'm' : c.role === 'kid' ? 'f' : (c.voice.gender === 'female' ? 'f' : 'm');
  emit('talk', c, null, line, `cit:${list}:${i}:${g}`);
}
export function landmarkList() { return Object.entries(LANDMARKS).map(([id, l]) => ({ id, ...l })); }

function walkTo(c, x, z, dt, sp) {
  const dx = x - c.pos.x, dz = z - c.pos.z, d = Math.hypot(dx, dz);
  if (d < 0.4) return true;
  const s = Math.min(d, sp * dt);
  c.pos.x += dx / d * s; c.pos.z += dz / d * s; c.speed = sp;
  c.yaw = turnTo(c.yaw, Math.atan2(dx, dz), dt * 7);
  return false;
}

function updatePerson(c, dt, near) {
  c.speed = 0;
  const p = (c.talkUntil > G.t && c.talkTo) || nearestPlayer(c.pos) || G.players[0];
  // the daily round: every few seconds, check whether it's time to be somewhere else
  if (c.role !== 'guard' && c.house != null && G.t > (c.nextCheck || 0)) {
    c.nextCheck = G.t + rand(3, 8);
    let want = wantedMode(c);
    if (c.role === 'bard' && want === 'street') want = 'bard';
    if (want === 'work' && c.mode === 'work' && c.inHouse != null && G.t > c.workUntil) { c.breakUntil = G.t + rand(40, 90); want = 'street'; } // a break from work
    if (want !== c.mode && !(c.plan && c.plan.length)) tripTo(c, want);
  }
  if (c.talkUntil > G.t || (G.npcOpen === c) || c.talkTo && c.talkTo._ctx?.npcOpen === c) {
    c.yaw = turnTo(c.yaw, Math.atan2(p.pos.x - c.pos.x, p.pos.z - c.pos.z), dt * 5);
  } else if (c.plan && c.plan.length) {
    const [x, z] = c.plan[0];
    if (walkTo(c, x, z, dt, c.role === 'kid' ? 4.5 : 2.5)) { c.plan.shift(); if (!c.plan.length) arrive(c); }
  } else if (c.inHouse != null) {
    // at home or at work: now and then get up and stand somewhere else in the room
    if (G.t > (c.idleUntil || 0)) { c.idleUntil = G.t + rand(25, 60); const h = HW[c.inHouse]; c.plan = [pick(h.wspots)]; c.sitting = false; }
  } else if (c.role === 'kid') {
    c.tagAng += c.tagSp * dt * (1 + 0.3 * Math.sin(G.t * 0.7 + c.tagR));
    const tx = c.tagC[0] + Math.cos(c.tagAng) * c.tagR, tz = c.tagC[1] + Math.sin(c.tagAng) * c.tagR;
    const dx = tx - c.pos.x, dz = tz - c.pos.z, d = Math.hypot(dx, dz);
    if (d > 0.05) { c.pos.x += dx / d * Math.min(d, 6 * dt); c.pos.z += dz / d * Math.min(d, 6 * dt); c.yaw = turnTo(c.yaw, Math.atan2(dx, dz), dt * 10); c.speed = d / dt > 1 ? 5.5 : 0; }
    if (Math.random() < dt * 0.05) c.tagSp *= -1;
  } else if (c.anchor && c.mode !== 'home') {
    walkTo(c, c.anchor.x, c.anchor.z, dt, 2.2) && (c.yaw = turnTo(c.yaw, c.anchor.yaw, dt * 3));
  } else if (c.wait > 0) {
    c.wait -= dt;
  } else {
    if (!c.goal) {
      if (!adj[c.node]) c.node = nearestNode(c.pos.x, c.pos.z);
      const opts = c.loop ? null : adj[c.node].filter(k => !STREETS.noWander.includes(k) && (k !== c.prevNode || adj[c.node].length === 1));
      const next = c.loop ? c.loop[(++c.loopI) % c.loop.length] : pick(opts.length ? opts : adj[c.node]);
      c.prevNode = c.node; c.node = next;
      const off = c.role === 'guard' ? 0.6 : 2.2;
      c.goal = { x: W[next].x + rand(-off, off), z: W[next].z + rand(-off, off) };
    }
    if (walkTo(c, c.goal.x, c.goal.z, dt, c.role === 'guard' ? 2.6 : rand(2.2, 2.6))) {
      c.goal = null;
      if (c.role !== 'guard' && Math.random() < 0.45) c.wait = rand(2, 9);
      else if (c.role === 'guard' && Math.random() < 0.25) c.wait = rand(2, 5);
    }
  }
  c.pos.y = surfaceAt(c.pos.x, c.pos.z, c.pos.y); // house floors too
  c.moveSpeed = c.speed;
  c.sat = c.sitting && !c.speed;
  if (near) {
    // chatter
    if (G.t > c.sayAt) {
      c.sayAt = G.t + rand(c.sub === 'trader' ? 14 : 30, c.sub === 'trader' ? 30 : 80);
      if (playerDist(c.pos) < 22 && Math.random() < (c.role === 'kid' ? 0.4 : 0.5)) say(c, pick(LINES[c.sub] || LINES.any));
    }
  }
}

export function updateCity(dt) {
  if (!initialized) return;
  // the city only comes alive when someone is near it
  const active = G.players.some(p => Math.hypot(p.pos.x - CITY.x, p.pos.z - CITY.z) < CITY.r + 70);
  for (const c of citizens) {
    c.hidden = !active;
    if (active) updatePerson(c, dt, playerDist(c.pos) < 90);
  }
}
