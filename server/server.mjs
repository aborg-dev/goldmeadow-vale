// The multiplayer server: runs the one world (the same simulation as single-player, js/sim/), serves the
// game's files, and keeps every connected browser in step over a WebSocket.
//
//   npm run server                        # port 8080, reachable from other machines on the network
//   npm run server -- 9000                # another port
//   npm run server -- --password <word>   # players need the word to join (or put it in
//                                         # server/password.txt, or set GAME_PASSWORD)
//
// Players open http://<this machine>:8080/ and pick "Join server" on the start screen. Each player's
// character is the one saved in their own browser; the server only holds the shared world.
//
// Each step (30 a second) the server applies every player's latest input, runs the world, and collects
// what the simulation emitted. Every other step it sends each player a snapshot: what changed on every
// unit since their last one, and the events meant for them (their own damage numbers and messages, and
// everything that happened near them). Browsers predict their own movement and draw everyone else a
// little in the past, smoothly (js/net/client.js).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  G, createPlayer, spawnWorldUnits, updateGame, removeUnit, startEvade, asPlayer, setTarget, dealDamage,
  useAbility, useBagItem, sellItem, unequip, buyItem, sellJunk, takeLoot, takeAllLoot, acceptQuest, turnInQuest, abandonQuest,
  releaseSpirit, destroyItem, openLoot, startCollect, interruptCast,
} from '../js/sim/game.js';
import { startCraft, train } from '../js/sim/crafting.js';
import { interactCitizen } from '../js/sim/city.js';
import { onPlayerChat, interactBot } from '../js/sim/bots.js';
import { onAny } from '../js/sim/events.js';
import { EVENTS, eventStatus, startWorldEvent } from '../js/sim/worldevents.js';
import { CLASSES } from '../js/sim/data.js';
import { hitMob, settleHit, judgeHit } from '../js/sim/combat.js';
import { PROTOCOL, TICK, SNAP_EVERY, registerData, enc, dec, SKIP, PICK, OWNER_ONLY, FAR_PLAYER, audienceOf, placeOf } from '../js/net/wire.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv.splice(i, 2)[1] : undefined; };
const PASSWORD = opt('--password') ?? process.env.GAME_PASSWORD ?? (() => { try { return fs.readFileSync(path.join(ROOT, 'server', 'password.txt'), 'utf8').trim(); } catch (e) { return ''; } })();
const PORT = +(argv[0] || process.env.PORT || 8080);
const MAX_PLAYERS = +(process.env.MAX_PLAYERS || 8);
const NEAR = 220; // events further than this from a player aren't sent to them
const SEE = 180;  // nor changes to things further than this (they catch up when the player comes near)
const SEE_TOWNSFOLK = 90; // (the city's people are many, and only matter close up)
const NEAR_LOD = 60;      // beyond this, things are updated a third as often (5 a second)
const PROF = process.env.NETPROF ? {} : null; // NETPROF=1: which fields cost the most bandwidth
if (PROF) process.on('SIGTERM', () => { console.log(Object.entries(PROF).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => k + ' ' + (v / 1024).toFixed(0) + 'K').join('\n')); process.exit(0); });
process.on('SIGINT', () => { log('stopping'); process.exit(0); }); // (Ctrl+C: a clean exit)
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---------------------------------------------------------------- the world
registerData();
G.server = true;
const ids = new Map(), ents = new Map(); // entity <-> id: everything the simulation spawned
let nextId = 1;
function track(u) { if (!ids.has(u)) { const id = nextId++; ids.set(u, id); ents.set(id, u); } return ids.get(u); }
const gone = []; // ids removed since the last snapshot
const shots = new Set(); // ids of projectiles in flight

/** All of an entity's fields, for the wire: { field: JSON }. */
function fieldsOf(u) {
  const out = {};
  for (const k of Object.keys(u)) {
    if (SKIP.has(k)) continue;
    let v = u[k];
    if (PICK[k] && v && typeof v === 'object') { const o = {}; for (const pk of PICK[k]) if (v[pk] !== undefined) o[pk] = v[pk]; v = o; }
    const e = enc(v, ids, 1);
    if (e === undefined) continue;
    const j = JSON.stringify(e);
    if (j.length > 4000) { if (!tooBig.has(k)) { tooBig.add(k); log(`not sending ${u.kind}.${k}: ${j.length} bytes (add it to SKIP in js/net/wire.js if the browser doesn't need it)`); } continue; }
    out[k] = j;
  }
  return out;
}
const tooBig = new Set();
const parseFields = (f) => { const o = {}; for (const k in f) o[k] = JSON.parse(f[k]); return o; };

// what the simulation says, as it says it: [encoded event, audience, owner, place]
let pending = [];
onAny((type, ...args) => {
  if (type === 'spawn' || type === 'projectile') {
    const u = args[0], id = track(u);
    if (type === 'projectile') shots.add(id);
    pending.push({ type, id, u, aud: 'all', place: u.pos });
    return;
  }
  if (type === 'despawn') { const id = ids.get(args[0]); if (id != null) { gone.push(id); ids.delete(args[0]); ents.delete(id); } pending.push({ type, ref: id, aud: 'all' }); return; }
  const aud = audienceOf(type, args, G.player);
  if (aud === 'none') return;
  pending.push({ type, data: JSON.stringify([type, ...args.map(a => { const e = enc(a, ids, 1); return e === undefined ? null : e; })]), aud, owner: G.player, place: placeOf(args) });
});
spawnWorldUnits();
log(`world ready: ${G.mobs.length} creatures, ${G.npcs.length} NPCs, ${G.bots.length} simulated players, ${G.citizens.length} townsfolk`);

// ---------------------------------------------------------------- players
const clients = new Set();
const BLANK = { fwd: 0, strafe: 0 };
const EDGES = ['attack', 'attackUp', 'heavy', 'dodge', 'jump'];

const RPC = {
  useAbility, useBagItem, sellItem, unequip, buyItem, sellJunk, takeLoot, takeAllLoot, acceptQuest, turnInQuest, abandonQuest,
  releaseSpirit, destroyItem, openLoot, startCollect, interruptCast, startCraft, train, interactCitizen, onPlayerChat, interactBot,
  setTarget,
};
if (process.env.NET_DEBUG) { RPC.debugDie = () => dealDamage(null, G.player, 1e6); RPC.debugEvent = (id) => startWorldEvent(id); } // (tests only)

function join(ws, msg) {
  if (PASSWORD && msg.password !== PASSWORD) {
    // a wrong guess: answer slowly, and hang up after a few
    ws.tries = (ws.tries || 0) + 1;
    setTimeout(() => { send(ws, { s: 'error', text: 'Wrong password', password: true }); if (ws.tries >= 3) ws.close(); }, 1000);
    return;
  }
  if (clients.size >= MAX_PLAYERS) return send(ws, { s: 'full' });
  const sv = msg.save || {};
  if (!CLASSES[sv.cls]) return send(ws, { s: 'error', text: 'Bad character' });
  const save = { ...sv, name: String(sv.name || 'Stranger').replace(/[^A-Za-z]/g, '').slice(0, 14) || 'Stranger' };
  const taken = new Set(G.players.map(p => p.name));
  while (taken.has(save.name)) save.name += 'a';
  const p = createPlayer(save, { keep: true });
  p.remote = true; p.input = { ...BLANK }; p.netLag = 0.15;
  const c = { ws, p, cache: new Map(), joined: G.t, rpcBudget: 20, pending: [], gone: [], hits: new Map() };
  ws.client = c; clients.add(c);
  // everything there is, as it is now
  const all = [];
  for (const [id, u] of ents) { if (u.dead && u.hidden && u.kind === 'mob') { /* still send: it respawns */ } const f = fieldsOf(u); c.cache.set(id, f); all.push([id, parseFields(f)]); }
  send(ws, { s: 'welcome', v: PROTOCOL, you: ids.get(p), t: G.t, d: G.dayTime, ents: all, w: worldStatus() });
  log(`${p.name} (level ${p.level} ${p.cls}) joined: ${clients.size} playing`);
  for (const o of clients) if (o !== c) sendChat(o, `${p.name} has joined the game.`);
}
function leave(c) {
  if (!clients.has(c)) return;
  clients.delete(c);
  const p = c.p;
  for (const m of G.mobs) if (m.state === 'combat' && m.target === p) startEvade(m);
  G.players.splice(G.players.indexOf(p), 1);
  removeUnit(p);
  log(`${p.name} left: ${clients.size} playing${c.claimed || c.refused ? `; hits claimed ${c.claimed || 0}, refused ${JSON.stringify(c.refused || {})}` : ''}`);
  for (const o of clients) sendChat(o, `${p.name} has left the game.`);
}
const sendChat = (c, text) => c.pending.push(JSON.stringify(['chat', text, 'sys']));

function onMessage(ws, raw) {
  let msg; try { msg = JSON.parse(raw); } catch (e) { return; }
  const c = ws.client;
  if (msg.s === 'join') return c ? null : join(ws, msg);
  if (msg.s === 'ping') return LAG ? setTimeout(() => send(ws, { s: 'pong', c: msg.c, t: G.t }), LAG * 1000) : send(ws, { s: 'pong', c: msg.c, t: G.t });
  if (!c) return;
  const p = c.p;
  if (msg.s === 'in') {
    const i = msg.i || {}, cur = p.input;
    for (const k of EDGES) if (i[k]) cur[k] = true;
    if (i.skill) cur.skill = i.skill;
    for (const k of ['fwd', 'strafe', 'autorun', 'sprint', 'block', 'camYaw', 'aimYaw', 'aimPitch']) cur[k] = i[k];
    cur.aimPoint = i.aimPoint ? new (p.pos.constructor)(i.aimPoint[0], i.aimPoint[1], i.aimPoint[2]) : null;
    if (msg.me && validMove(p, msg.me)) cur.me = msg.me;
    if (Array.isArray(msg.c)) for (const cl of msg.c.slice(0, 8)) claim(c, cl);
    if (msg.lag != null || msg.rtt != null) p.netLag = Math.max(0.05, Math.min(0.5, msg.lag ?? msg.rtt + 0.1)); // (how late they see things: hits on them wait that long)
  } else if (msg.s === 'hitres') {
    hitAnswer(c, msg);
  } else if (msg.s === 'rpc') {
    const fn = RPC[msg.n];
    if (!fn || c.rpcBudget <= 0) return;
    c.rpcBudget--;
    const args = (msg.a || []).map(a => (a && typeof a === 'object' && a.$e != null ? ents.get(a.$e) : a));
    if (args.some(a => a === undefined)) return;
    try { asPlayer(p, () => fn(...args)); } catch (e) { log('rpc', msg.n, 'failed:', e.message); }
  }
}
/**
 * A client says its swing or skill hit something (it decides, as in Valheim: it saw it land). Believe it
 * if it's plausible: the creature is there, near enough, not too often, and the damage is sane.
 */
function claim(c, cl) {
  const p = c.p, m = ents.get(cl && cl.e);
  c.claimBudget = Math.min(24, (c.claimBudget ?? 24));
  const no = (why) => { (c.refused ||= {})[why] = (c.refused[why] || 0) + 1; };
  if (!m || m.kind !== 'mob') return no('gone');
  if (m.dead || m.state === 'evade') return no(m.dead ? 'dead' : 'evading');
  if (p.dead) return no('you dead');
  if (c.claimBudget < 1) return no('too often');
  if (Math.hypot(m.pos.x - p.pos.x, m.pos.z - p.pos.z) > 9 + (m.radius || 0.6) + p.netLag * 8) return no('too far');
  c.claimed = (c.claimed || 0) + 1;
  c.claimBudget--;
  const cap = 60 + p.level * 30, amount = Math.max(0, Math.min(+cl.a || 0, cap));
  const mv = dec(cl.mv, ents) || {}, o = dec(cl.o, ents) || {};
  // the browser's own sum (its crit, the shell, the stagger bonus), within reason
  const j = cl.j && typeof cl.j === 'object' ? { dmg: Math.max(0, Math.min(+cl.j.dmg || 0, cap * 3)), outcome: cl.j.outcome === 'parry' ? 'parry' : 'hit', crit: !!cl.j.crit, shell: !!cl.j.shell, blocked: !!cl.j.blocked, breaks: !!cl.j.breaks && !!mv.heavy } : null;
  try { asPlayer(p, () => hitMob(p, m, mv, amount, { ...o, claimed: true, crit: j ? j.crit : o.crit, j })); } catch (e) { log('claim failed:', e.message); }
}
/**
 * Blows on a player are theirs to judge (G.askHit): their browser waits until the blow lands on its
 * screen, decides (dodged, parried, blocked, hit) from what they were doing, and answers (hitres). No
 * answer in 1.5 s (a dropped connection), and the server judges it itself.
 */
let hitSeq = 0;
G.askHit = (m, p, move, amount, o) => {
  const c = [...clients].find(c => c.p === p);
  if (!c) return settleHit(m, p, move, amount, { ...o, settled: true }, judgeHit(m, p, move, amount));
  const id = ++hitSeq;
  c.hits.set(id, { m, move, amount, o, at: G.t });
  sendLater(c, JSON.stringify({ s: 'hitq', id, t: G.t, m: ids.get(m), mv: enc(move, ids, 1), a: amount }));
};
function hitAnswer(c, msg) {
  const h = c.hits.get(msg.id); if (!h) return;
  c.hits.delete(msg.id);
  const r = ['dodge', 'parry', 'block', 'break', 'hit'].includes(msg.r) ? msg.r : 'hit';
  try { settleHit(h.m, c.p, h.move, h.amount, { ...h.o, settled: true }, { r }); } catch (e) { log('hit failed:', e.message); }
}
function overdueHits() {
  for (const c of clients) for (const [id, h] of c.hits) if (G.t - h.at > 1.5) { c.hits.delete(id); try { settleHit(h.m, c.p, h.move, h.amount, { ...h.o, settled: true }, judgeHit(h.m, c.p, h.move, h.amount)); } catch (e) { log('hit failed:', e.message); } }
}
/** A client says where it is: believe it, unless it's moved impossibly far since the last step. */
function validMove(p, me) {
  if (![me.x, me.y, me.z, me.yaw].every(Number.isFinite)) return false;
  const d = Math.hypot(me.x - p.pos.x, me.z - p.pos.z);
  if ((me.tp | 0) !== (p.tpSeq | 0)) return true; // (it's ignored until the client catches up with a respawn)
  return d < 25; // a blink, a charge, a lagging client: all well under this
}
// tests: NET_LAG=<ms> delays every message each way (a distant connection); NET_JITTER=<ms> delivers each
// one up to that much later again, in order (an uneven, relayed one)
const JITTER = +(process.env.NET_JITTER || 0) / 1000, LAG = +(process.env.NET_LAG || 0) / 1000;
function sendLater(c, msg) {
  if (!JITTER && !LAG) return c.ws.send(msg);
  const at = Math.max(c.nextAt || 0, performance.now() / 1000 + LAG + Math.random() ** 2 * JITTER);
  c.nextAt = at; setTimeout(() => { if (c.ws.readyState === 1) c.ws.send(msg); }, (at - performance.now() / 1000) * 1000);
}
const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };

// ---------------------------------------------------------------- the loop
let tick = 0, acc = 0, lastT = performance.now(), lastWorld = 0, stepMs = 0, steps = 0, simMs = 0;
function worldStatus() {
  return EVENTS.map(ev => {
    const c = ev.focus();
    return { id: ev.def.id, state: ev.state, x: c.x, z: c.z, r: ev.def.r, st: ev.state === 'idle' && !(ev.result && G.t - ev.result.at < 8) ? null : withTiers(ev) };
  });
}
function withTiers(ev) { const st = eventStatus(ev); return st && { ...st, tiers: ev.result && ev.result.tiers }; }

function step() {
  for (const c of clients) c.pending ||= [];
  for (const p of G.players) p.input ||= { ...BLANK };
  const ts = performance.now();
  try { updateGame(TICK, BLANK); overdueHits(); } catch (e) { log('tick failed:', e.stack); }
  simMs += performance.now() - ts;
  for (const p of G.players) { for (const k of EDGES) p.input[k] = false; p.input.skill = null; }
  for (const c of clients) { c.rpcBudget = Math.min(20, c.rpcBudget + 0.5); c.claimBudget = Math.min(24, (c.claimBudget ?? 24) + 0.6); }
  // route this step's events
  for (const ev of pending) {
    for (const c of clients) {
      if (ev.aud === 'owner' && ev.owner !== c.p) continue;
      if (ev.aud === 'all' && ev.place && Math.hypot(ev.place.x - c.p.pos.x, ev.place.z - c.p.pos.z) > NEAR && ev.type !== 'spawn' && ev.type !== 'projectile') continue;
      if (ev.type === 'spawn' || ev.type === 'projectile') {
        if (!ids.has(ev.u)) continue; // came and went within the step
        const f = fieldsOf(ev.u); c.cache.set(ev.id, f);
        c.pending.push(JSON.stringify([ev.type, { $new: ev.id, f: parseFields(f) }]));
      } else if (ev.type === 'despawn') { if (ev.ref != null) { c.cache.delete(ev.ref); c.pending.push(JSON.stringify(['despawn', { $e: ev.ref }])); } }
      else { c.pending.push(ev.data); if (PROF) { const key = 'EVENT ' + ev.type; PROF[key] = (PROF[key] || 0) + ev.data.length; } }
    }
  }
  pending = [];
  // between snapshots, what's about a player (their hits, their messages) goes to them right away
  if ((tick + 1) % SNAP_EVERY) for (const c of clients) {
    if (!c.pending.length || c.ws.bufferedAmount > 96 * 1024) continue;
    const me = `{"$e":${ids.get(c.p)}}`, now = [], later = [];
    for (const e of c.pending) (e.startsWith('["float"') || e.startsWith('["chat"') || e.startsWith('["hitstop"') || e.startsWith('["error"') || e.startsWith('["refresh"') || e.startsWith('["castbar"') || e.includes(me) && !e.startsWith('["spawn"') && !e.startsWith('["projectile"') && !e.startsWith('["despawn"') && !e.startsWith('["death"') ? now : later).push(e);
    if (!now.length) continue;
    c.pending = later;
    sendLater(c, `{"s":"ev","t":${G.t},"ev":[${now.join(',')}]}`);
  }
  // projectiles that have landed
  for (const id of shots) { const u = ents.get(id); if (!u || !G.projectiles.includes(u)) { shots.delete(id); if (u) { ids.delete(u); ents.delete(id); gone.push(id); } } }
  if (++tick % SNAP_EVERY) return;
  // snapshots
  const cur = new Map(); // an entity's fields, worked out only if some player is near enough to need them
  const fields = (id, u) => { let f = cur.get(id); if (!f) { f = fieldsOf(u); cur.set(id, f); } return f; };
  for (const c of clients) for (const id of gone) (c.gone ||= []).push(id);
  const w = G.t - lastWorld > 0.5 ? (lastWorld = G.t, worldStatus()) : null;
  for (const c of clients) {
    // a connection that can't keep up (a slow or congested link): hold its snapshots back until it has
    // drained, rather than piling more behind it; it gets everything that changed in the meantime
    if (c.ws.bufferedAmount > 96 * 1024) { c.held = (c.held || 0) + 1; continue; }
    const e = [];
    const px = c.p.pos.x, pz = c.p.pos.z;
    const snapNo = tick / SNAP_EVERY;
    for (const [id, u] of ents) {
      const see = u.kind === 'citizen' ? SEE_TOWNSFOLK : SEE, other = u.kind === 'player' && u !== c.p;
      const dist = u.pos ? Math.hypot(u.pos.x - px, u.pos.z - pz) : 0;
      let only = null;
      if (other) { if (dist > SEE) { if (snapNo % 8) continue; only = FAR_PLAYER; } }   // a far player: their dot on the map
      else if (u.kind !== 'player' && u.pos && dist > see) continue;                    // too far to matter
      if (dist > NEAR_LOD && u.kind !== 'player' && (snapNo + id) % 3) continue;      // far-ish: a third as often
      const f = fields(id, u);
      let have = c.cache.get(id); if (!have) { have = {}; c.cache.set(id, have); }
      let d = null;
      for (const k in f) {
        if (other && (OWNER_ONLY.has(k) || only && !only.has(k))) continue;
        if (have[k] !== f[k]) { (d ||= {})[k] = f[k]; have[k] = f[k]; }
      }
      for (const k in have) if (!(k in f)) { (d ||= {})[k] = '{"$x":1}'; delete have[k]; }
      if (d && PROF) for (const k in d) if (d[k].length > 800 && !PROF['BIG ' + k]) { PROF['BIG ' + k] = d[k].length; log('big field', ents.get(id)?.kind, k, d[k].length, d[k].slice(0, 120)); }
      if (d && PROF) for (const k in d) { const u = ents.get(id); const key = (u && u.kind || '?') + '.' + k; PROF[key] = (PROF[key] || 0) + d[k].length + k.length + 4; }
      if (d) e.push(`[${id},{${Object.entries(d).map(([k, v]) => JSON.stringify(k) + ':' + v).join(',')}}]`);
    }
    for (const id of c.gone) c.cache.delete(id);
    const msg = `{"s":"snap","t":${G.t},"d":${G.dayTime},"e":[${e.join(',')}],"ev":[${c.pending.join(',')}],"g":${JSON.stringify(c.gone)}${w || c.held ? ',"w":' + JSON.stringify(w || worldStatus()) : ''}}`;
    c.pending = []; c.gone = []; c.held = 0;
    if (c.ws.readyState === 1) { sendLater(c, msg); c.bytes = (c.bytes || 0) + msg.length; }
  }
  gone.length = 0;
}
setInterval(() => {
  const now = performance.now();
  acc += Math.min(0.25, (now - lastT) / 1000); lastT = now;
  while (acc >= TICK) { acc -= TICK; const t0 = performance.now(); step(); stepMs += performance.now() - t0; steps++; }
}, 1000 * TICK / 2);
setInterval(() => {
  if (!clients.size) { stepMs = steps = 0; return; }
  // what goes over the wire (compressed), and in brackets before compression
  const wire = (c) => { const w = c.ws._socket ? c.ws._socket.bytesWritten : 0, d = w - (c.wire || 0); c.wire = w; return d; };
  log(`${clients.size} playing; a step takes ${(stepMs / Math.max(1, steps)).toFixed(1)} ms (world ${(simMs / Math.max(1, steps)).toFixed(1)}); sending ${[...clients].map(c => `${c.p.name} ${(wire(c) / 10240).toFixed(1)} KB/s (${((c.bytes || 0) / 10240).toFixed(0)})`).join(', ')}`);
  for (const c of clients) c.bytes = 0; stepMs = steps = simMs = 0;
}, 10000);

// ---------------------------------------------------------------- files and the socket
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (url === '/net-info') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ protocol: PROTOCOL, password: !!PASSWORD, players: PASSWORD ? [] : [...clients].map(c => c.p.name), count: clients.size, max: MAX_PLAYERS })); return; }
  let file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!file.startsWith(ROOT + path.sep) || /(^|[\\/])\.|^node_modules[\\/](?!three)|^server[\\/]|^tools[\\/]\.tts/.test(path.relative(ROOT, file))) { res.writeHead(404); res.end(); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
});
// messages are compressed (the browser agrees to it on its own): JSON shrinks to a fraction
const wss = new WebSocketServer({ server, path: '/net', maxPayload: 64 * 1024, perMessageDeflate: { threshold: 256, zlibDeflateOptions: { level: 3 }, serverNoContextTakeover: false, clientNoContextTakeover: true } });
wss.on('connection', (ws) => {
  ws.on('message', (raw) => (LAG ? setTimeout(() => onMessage(ws, raw), LAG * 1000) : onMessage(ws, raw)));
  ws.on('close', () => { if (ws.client) leave(ws.client); });
});
server.listen(PORT, () => {
  const lan = Object.values(os.networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal).map(a => a.address);
  log(PASSWORD ? 'players need the password to join' : 'no password: anyone who can reach this port can join');
  log(`Goldmeadow Vale server on port ${PORT}: open http://localhost:${PORT}/${lan.length ? ' (or http://' + lan[0] + ':' + PORT + '/ from another machine)' : ''}`);
});
