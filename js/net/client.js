// The browser's side of multiplayer (the server is server/server.mjs; the wire format is wire.js).
//
// The world here is a copy of the server's: units are created, changed and removed as its snapshots
// say, and the simulation events it sends are emitted here as if the simulation had emitted them, so
// the view, the UI and the sounds work exactly as in single-player. Everyone else is drawn a little in
// the past (INTERP), sliding between the two snapshots around that moment; your own player is moved
// here and now (the simulation's own movement and actions, with anything that would affect others
// switched off: G.predicting), and the server takes your word for where you are.
import * as THREE from 'three';
import { G, updatePlayer, personalLoot, setTarget } from '../sim/game.js';
import { emit, silently } from '../sim/events.js';
import { setRemoteEvents } from '../sim/worldevents.js';
import { PROTOCOL, registerData, dec } from './wire.js';

const INTERP = 0.12;     // how far in the past everyone else is drawn (s): a little more than a snapshot apart
const SEND_EVERY = 1 / 30;
// your own player's fields that this browser decides (it moves you); the server's copies are ignored
const MINE = new Set(['pos', 'yaw', 'vy', 'onGround', 'swimming', 'moving', 'moveSpeed', 'sprinting', 'act', 'blocking', 'blockStart',
  'iframeUntil', 'iframeFrom', 'combo', 'lastLightEnd', 'attackStart', 'attackKind', 'attackLen', 'knock', 'tpSeq', 'lastStam']);
const LISTS = { mob: 'mobs', npc: 'npcs', bot: 'bots', object: 'objects', node: 'nodes', citizen: 'citizens', player: 'players' };

export const NET = { on: false, ws: null, you: null, rtt: 0.1, status: 'offline', name: '' };
const ents = new Map(); // id -> entity
let snaps = [], offset = null, sendT = 0, edges = {}, serverPos = new THREE.Vector3(), lastPing = 0;

/** The address of the game server this page came from, if it came from one. */
export async function findServer() {
  try {
    const r = await fetch('net-info', { cache: 'no-store' });
    if (!r.ok) return null;
    const info = await r.json();
    return info.protocol === PROTOCOL ? info : null;
  } catch (e) { return null; }
}

/** Connect and join with this character. Resolves when the world has arrived. */
export function connect(save, url = defaultUrl(), password = '') {
  registerData();
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    NET.ws = ws; NET.status = 'connecting';
    ws.onopen = () => ws.send(JSON.stringify({ s: 'join', v: PROTOCOL, save, password }));
    ws.onerror = () => reject(new Error('Could not reach the server'));
    ws.onclose = () => { NET.status = 'offline'; if (NET.on) { emit('chat', 'Disconnected from the server.', 'sys'); emit('bigText', 'Disconnected', 'fail'); } NET.on = false; };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.s === 'welcome') { welcome(m); NET.status = 'online'; resolve(G.player); }
      else if (m.s === 'snap') { clock(m.t); snaps.push(m); }
      else if (m.s === 'pong') { const r = performance.now() / 1000 - m.c; NET.rtt = NET.rtt * 0.7 + r * 0.3; }
      else if (m.s === 'full') reject(new Error('The server is full'));
      else if (m.s === 'error') { reject(new Error(m.text)); ws.close(); }
    };
  });
}
function defaultUrl() { return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + location.pathname.replace(/[^/]*$/, '') + 'net'; }
const send = (o) => { if (NET.ws && NET.ws.readyState === 1) NET.ws.send(JSON.stringify(o)); };

// ---------------------------------------------------------------- the world arrives
function welcome(m) {
  NET.on = true; NET.you = m.you;
  G.t = m.t - INTERP; G.dayTime = m.d;
  for (const [id, f] of m.ents) create(id, f, false);
  G.player = ents.get(m.you);
  G.player.predicted = true;
  serverPos.copy(G.player.pos);
  for (const [, u] of ents) { u._announced = true; emit(isShot(u) ? 'projectile' : 'spawn', u); }
  if (m.w) setRemoteEvents(m.w);
  // actions the UI asks for go to the server
  G.remote = (name, args) => {
    if (name === 'useAbility') { edges.skill = args[0]; return; } // a skill goes with your input, so it's predicted too
    send({ s: 'rpc', n: name, a: args.map(a => (a && typeof a === 'object' ? (a.netId != null ? { $e: a.netId } : null) : a)) });
  };
}

function create(id, f, announce = true) {
  if (ents.has(id)) { applyFields(ents.get(id), f, 0); return ents.get(id); }
  const u = { pos: new THREE.Vector3(), yaw: 0, auras: [] };
  if (f.kind === 'mob') personalLoot(u);
  ents.set(id, u); u.netId = id;
  applyFields(u, f, 0, true);
  if (u.pos) u._s = [[G.t, u.pos.x, u.pos.y, u.pos.z, u.yaw || 0]];
  const list = LISTS[u.kind];
  if (list) { (G[list] ||= []).push(u); }
  if (u.kind !== 'object' && u.kind !== 'node' && !isShot(u)) G.units.push(u);
  if (isShot(u)) G.projectiles.push(u);
  if (u.kind === 'citizen' && u.role === 'bard') G.bard = u;
  if (announce) emit(isShot(u) ? 'projectile' : 'spawn', u);
  return u;
}
const isShot = (u) => u.kind === 'shot' || (u.src !== undefined && u.color !== undefined && u.size !== undefined && !u.kind);
function remove(id) {
  const u = ents.get(id); if (!u) return null;
  ents.delete(id);
  const list = LISTS[u.kind];
  if (list && G[list]) { const i = G[list].indexOf(u); if (i >= 0) G[list].splice(i, 1); }
  for (const l of [G.units, G.projectiles]) { const i = l.indexOf(u); if (i >= 0) l.splice(i, 1); }
  if (G.target === u) setTarget(null);
  return u;
}

/** Copy a snapshot's fields onto an entity (t: the snapshot's time, for smoothing positions). */
function applyFields(u, f, t, fresh = false) {
  const mine = u === G.player && !fresh;
  for (const k in f) {
    const raw = f[k];
    if (raw && raw.$x) { delete u[k]; continue; }
    if (mine && MINE.has(k)) { mineField(u, k, raw); continue; }
    if (k === 'pos' && !fresh) { const v = raw.$v; (u._s ||= []).push([t, v[0], v[1], v[2], u._yaw ?? u.yaw]); continue; }
    if (k === 'yaw' && !fresh) { u._yaw = raw; const s = u._s && u._s[u._s.length - 1]; if (s && s[0] === t) s[4] = raw; else (u._s ||= []).push(s ? [t, s[1], s[2], s[3], raw] : [t, u.pos.x, u.pos.y, u.pos.z, raw]); continue; }
    if (k === 'staggerUntil' && u === G.player && raw > G.t) { u.act = null; u.blocking = false; } // the server staggered you
    if (k === 'pos') { const v = raw.$v; u.pos.set(v[0], v[1], v[2]); continue; }
    u[k] = dec(raw, ents);
  }
  if (u._s && u._s.length > 8) u._s.splice(0, u._s.length - 8);
}
/** The server's view of something this browser decides for its own player. */
function mineField(p, k, raw) {
  if (k === 'pos') serverPos.set(raw.$v[0], raw.$v[1], raw.$v[2]);
  if (k === 'tpSeq' && raw !== p.tpSeq) { p.tpSeq = raw; p.pos.copy(serverPos); p.vy = 0; p.act = null; } // moved by the server (a respawn)
  if (k === 'knock' && raw && (!p.knock || p.knock.until !== raw.until)) p.knock = dec(raw, ents); // knocked back
}

// ---------------------------------------------------------------- time
function clock(serverT) {
  const sample = serverT - performance.now() / 1000;
  if (offset == null || sample > offset + 0.25 || sample < offset - 1) offset = sample;
  else offset += (sample - offset) * (sample > offset ? 0.2 : 0.02); // a late snapshot barely moves it; an early one, quickly
}
const renderTime = () => performance.now() / 1000 + offset - INTERP;

// ---------------------------------------------------------------- every frame
/** Instead of updateGame(): play the server's snapshots, smooth everyone, move your own player. */
export function netFrame(dt, input) {
  if (!NET.on && !snaps.length) return;
  const rt = renderTime();
  G.t = Math.max(G.t, Math.min(rt, G.t + dt * 1.5)); // never backwards; catch up gently
  if (snaps.length > 30) while (snaps.length > 2) play(snaps.shift()); // fell behind (a hidden tab): skip ahead
  while (snaps.length && snaps[0].t <= G.t) play(snaps.shift());
  smooth(G.t);
  // your own player, here and now (nothing it does to others happens until the server says so)
  const p = G.player;
  G.predicting = true;
  try { silently(() => updatePlayer(dt, input)); } finally { G.predicting = false; }
  for (const k of ['attack', 'attackUp', 'heavy', 'dodge', 'jump']) if (input[k]) edges[k] = true;
  if (input.skill) edges.skill = input.skill;
  sendT += dt;
  if (sendT >= SEND_EVERY) {
    sendT = 0;
    const i = { fwd: input.fwd, strafe: input.strafe, autorun: input.autorun, sprint: input.sprint, block: input.block, camYaw: input.camYaw, aimYaw: input.aimYaw, aimPitch: input.aimPitch,
      aimPoint: input.aimPoint ? [+input.aimPoint.x.toFixed(2), +input.aimPoint.y.toFixed(2), +input.aimPoint.z.toFixed(2)] : null, ...edges };
    edges = {};
    send({ s: 'in', i, rtt: +NET.rtt.toFixed(3), me: { x: +p.pos.x.toFixed(3), y: +p.pos.y.toFixed(3), z: +p.pos.z.toFixed(3), yaw: +p.yaw.toFixed(3), g: p.onGround ? 1 : 0, sw: p.swimming ? 1 : 0, sp: +(p.moveSpeed || 0).toFixed(2), mv: p.moving ? 1 : 0, spr: p.sprinting ? 1 : 0, tp: p.tpSeq | 0 } });
  }
  const now = performance.now() / 1000;
  if (now - lastPing > 2) { lastPing = now; send({ s: 'ping', c: now }); }
}

function play(s) {
  G.dayTime = s.d;
  // new arrivals first, so the changes and events below can refer to them
  for (const ev of s.ev) if ((ev[0] === 'spawn' || ev[0] === 'projectile') && ev[1] && ev[1].$new != null) create(ev[1].$new, ev[1].f, false);
  for (const [id, f] of s.e) { const u = ents.get(id); if (u) applyFields(u, f, s.t); }
  for (const ev of s.ev) {
    const [type, ...args] = ev;
    try {
      if (type === 'spawn' || type === 'projectile') { const u = ents.get(args[0].$new); if (u && !u._announced) { u._announced = true; emit(type, u); } continue; }
      if (type === 'despawn') { const u = remove(args[0].$e); if (u) emit('despawn', u); continue; }
      emit(type, ...args.map(a => dec(a, ents)));
    } catch (e) { console.warn('net event', type, e); }
  }
  for (const id of s.g) { const u = ents.get(id); if (u && isShot(u)) remove(id); }
  if (s.w) setRemoteEvents(s.w);
}

/** Slide everyone else between the snapshots around time t. */
function smooth(t) {
  for (const u of ents.values()) {
    const s = u._s; if (!s || u === G.player) continue;
    if (s.length === 1 || t <= s[0][0]) { set(u, s[0]); continue; }
    let i = s.length - 1;
    while (i > 0 && s[i - 1][0] > t) i--;
    if (i === 0) { set(u, s[0]); continue; }
    const a = s[i - 1], b = s[i];
    if (t >= b[0]) { set(u, b); continue; }
    const k = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
    if (Math.hypot(b[1] - a[1], b[3] - a[3]) > 15) { set(u, k < 0.5 ? a : b); continue; } // a jump (respawn, blink): no sliding
    u.pos.set(a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k);
    let dy = b[4] - a[4]; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    u.yaw = a[4] + dy * k;
  }
}
function set(u, s) { u.pos.set(s[1], s[2], s[3]); u.yaw = s[4]; }

/** For the UI: who's on the server. */
export function netPlayers() { return G.players.filter(p => p !== G.player); }
export function disconnect() { NET.on = false; NET.ws?.close(); }
