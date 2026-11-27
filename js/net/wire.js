// What goes over the wire between the multiplayer server (server/server.mjs) and a browser
// (js/net/client.js). Both ends run the same simulation code, so the world's units, and the events
// the simulation emits, can be sent as plain JSON: vectors as {$v}, references to other units and
// projectiles as {$e: id}, and references to the game's own data (a creature's definition, a move from
// its kit) as {$d: key}, since both ends already have those.
import * as THREE from 'three';
import { MOBS, NPCS, OBJECT_SPAWNS, NODES, SPAWNS, CLASSES, ABILITIES, ITEMS, QUESTS, RECIPES, LANDMARKS } from '../sim/data.js';
import { KITS } from '../sim/mobai.js';
import { MOVES, SKILLS } from '../sim/combat.js';
import { EVENT_DEFS } from '../sim/worldevents.js';

export const PROTOCOL = 1;
export const TICK = 1 / 30;      // the server's simulation step
export const SNAP_EVERY = 2;     // a snapshot every other step: 15 a second

// ---------------------------------------------------------------- the game's data, by name
const keyOf = new Map(), byKey = new Map();
function reg(key, o, depth) {
  if (!o || typeof o !== 'object' || keyOf.has(o) || o.isVector3) return;
  keyOf.set(o, key); byKey.set(key, o);
  if (depth <= 0) return;
  if (Array.isArray(o)) o.forEach((v, i) => reg(key + '.' + i, v, depth - 1));
  else for (const k of Object.keys(o)) reg(key + '.' + k, o[k], depth - 1);
}
let registered = false;
/** Index the shared data (call once both ends have loaded it: shops add NPCs at import). */
export function registerData() {
  if (registered) return; registered = true;
  const all = { MOBS, NPCS, OBJECT_SPAWNS, NODES, SPAWNS, CLASSES, ABILITIES, ITEMS, QUESTS, RECIPES, LANDMARKS, KITS, MOVES, SKILLS, EVENT_DEFS };
  for (const k in all) reg(k, all[k], 4);
}

// ---------------------------------------------------------------- fields that stay at home
// a unit's own fields that aren't sent: the view's (meshes, models), the server's bookkeeping, and
// things only the simulation itself needs (paths, plans, closures)
export const SKIP = new Set([
  'model', 'mesh', 'hitbox', 'marker', 'cartMesh', 'spark', 'lastStep', 'wasAir', 'wasSwim',
  '_ctx', 'input', 'hitBy', 'march', 'onHit', 'hit', 'netLag', 'remote', 'aim', 'conn', '_s',
  'plan', 'route', 'path', 'goal', 'prevNode', 'evOff', 'loop', 'nextBotScan', 'farTick', 'wanderAt', 'wanderTo',
  'nextCheck', 'sayAt', 'questMarker',
  // a world event's own state (big, and different every step), and the bots' and townsfolk's working notes
  'ev', 'event', 'speed', 'wait', 'lastPos', 'stuckCheck', 'readMove', 'routeGoal', 'nextAttack', 'helpCd', 'tagAng', 'tagSp', 'loopI',
  'node', 'poiseAt', 'specialAt', 'nextSwing', 'combatStart', 'lastCombat', 'lastManaSpend', 'lastStam',
]);
/** Of these objects, only the parts the browser uses (a creature's AI: what it's doing, for its animation and telegraphs). */
export const PICK = { ai: ['phase', 't0', 'until', 'move', 'at', 'target', 'spots', 'yaw', 'wu', 'missed'] };
/** A player's own business: sent to them, not to everyone else. */
export const OWNER_ONLY = new Set(['bag', 'quests', 'done', 'money', 'xp', 'prof', 'cds', 'potionCd', 'stats', 'res', 'maxRes', 'stam', 'maxStam',
  'equip', 'inCombat', 'gcdEnd', 'charging', 'autoAttack', 'combo', 'lastLightEnd', 'winded', 'tpSeq', 'knock', 'iframeUntil', 'iframeFrom', 'blockStart', 'vy']);
/** What everyone sees of a player far away (the minimap's dot, their name): a couple of times a second. */
export const FAR_PLAYER = new Set(['pos', 'yaw', 'dead', 'hp', 'maxHp', 'level', 'name', 'cls', 'title', 'hidden']);
/** Numbers are sent to 1/100 (and positions to the centimetre): finer changes aren't worth a message. */

// ---------------------------------------------------------------- encode / decode
const R = (x) => Math.round(x * 1000) / 1000, R2 = (x) => Math.round(x * 100) / 100; // (positions to the centimetre)
/** A value for the wire. ids: entity -> id (units, objects, projectiles). */
export function enc(v, ids, depth = 0) {
  if (v == null) return v;
  const t = typeof v;
  if (t === 'number') return Number.isFinite(v) ? (Number.isInteger(v) ? v : R2(v)) : null;
  if (t === 'string' || t === 'boolean') return v;
  if (t !== 'object') return undefined; // functions
  if (v.isVector3) return { $v: [R2(v.x), R2(v.y), R2(v.z)] };
  if (v.isColor) return v.getHex();
  const id = ids.get(v); if (id != null && depth > 0) return { $e: id };
  const k = keyOf.get(v); if (k) return { $d: k };
  if (v instanceof Set || v instanceof Map || depth > 5) return undefined;
  if (Array.isArray(v)) return v.map(x => { const e = enc(x, ids, depth + 1); return e === undefined ? null : e; });
  const o = {};
  for (const key of Object.keys(v)) {
    if (depth === 0 && SKIP.has(key)) continue;
    const e = enc(v[key], ids, depth + 1);
    if (e !== undefined) o[key] = e;
  }
  return o;
}
/** Back from the wire. ents: id -> entity. */
export function dec(v, ents) {
  if (v == null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(x => dec(x, ents));
  if (v.$v) return new THREE.Vector3(v.$v[0], v.$v[1], v.$v[2]);
  if (v.$e != null) return ents.get(v.$e) || null;
  if (v.$d) return byKey.get(v.$d) ?? null;
  const o = {};
  for (const k in v) o[k] = dec(v[k], ents);
  return o;
}

// ---------------------------------------------------------------- events
// which simulation events go to everyone near, and which only to the player they're about
export const WORLD_EVENTS = new Set([
  'spawn', 'despawn', 'look', 'hit', 'strike', 'swing', 'impact', 'projectile', 'death', 'stagger', 'parry',
  'telegraph', 'fx', 'bubble', 'aggro', 'skill', 'levelup', 'celebrate',
]);
/** Who should get an event: 'all', or 'owner' (the player it was emitted for). */
export function audienceOf(type, args, owner) {
  if (WORLD_EVENTS.has(type)) return 'all';
  if (type === 'sound') return args[1] && args[1].pos ? 'all' : owner ? 'owner' : 'all';
  if (type === 'chat') { const cls = args[1]; if (cls === 'say' || cls === 'general' || cls === 'yell') return 'all'; }
  if (type === 'hitstop' || type === 'refresh' || type === 'castbar' || type === 'lootWindow' || type === 'error' || type === 'openNpc' || type === 'talk' || type === 'deathScreen') return owner ? 'owner' : 'none';
  return owner ? 'owner' : 'all'; // float, toast, bigText, chat...: the owner's, or an announcement for all
}
/** Where an event happens, if anywhere (for sending it only to players close enough to care). */
export function placeOf(args) {
  for (const a of args) {
    if (!a || typeof a !== 'object') continue;
    if (a.isVector3) return a;
    if (a.pos && a.pos.isVector3) return a.pos;
  }
  return null;
}
