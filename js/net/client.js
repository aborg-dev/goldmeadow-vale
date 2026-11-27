// The browser's side of multiplayer (the server is server/server.mjs; the wire format is wire.js).
//
// The world here is a copy of the server's: units are created, changed and removed as its snapshots
// say, and the simulation events it sends are emitted here as if the simulation had emitted them, so
// the view, the UI and the sounds work exactly as in single-player. Everyone else is drawn a little in
// the past (INTERP), sliding between the two snapshots around that moment; your own player is moved
// here and now (the simulation's own movement and actions, with anything that would affect others
// switched off: G.predicting), and the server takes your word for where you are.
import * as THREE from 'three';
import { G, updatePlayer, personalLoot, setTarget, armorReduction } from '../sim/game.js';
import { judgeHit, blockCost } from '../sim/combat.js';
import { emit, emitLoud, silently } from '../sim/events.js';
import { setRemoteEvents } from '../sim/worldevents.js';
import { PROTOCOL, registerData, dec, enc } from './wire.js';

// how far in the past everyone else is drawn (s): a little more than a snapshot apart on a steady
// connection; more on one that delivers unevenly (it adapts to how late snapshots turn up)
const INTERP_MIN = 0.1, INTERP_MAX = 0.4;
const SEND_EVERY = 1 / 30;
// your own player's fields that this browser decides (it moves you); the server's copies are ignored
const MINE = new Set(['moveRel', 'winded', 'pos', 'yaw', 'vy', 'onGround', 'swimming', 'moving', 'moveSpeed', 'sprinting', 'act', 'blocking', 'blockStart',
  'iframeUntil', 'iframeFrom', 'combo', 'lastLightEnd', 'attackStart', 'attackKind', 'attackLen', 'knock', 'tpSeq', 'lastStam']);
const LISTS = { mob: 'mobs', npc: 'npcs', bot: 'bots', object: 'objects', node: 'nodes', citizen: 'citizens', player: 'players' };

export const NET = { on: false, ws: null, you: null, rtt: 0.1, status: 'offline', name: '', interp: 0.12, jitter: 0, starved: 0,
  stats: { bytes: 0, msgs: 0, frames: 0, ms: 0, maxMs: 0, welcome: 0, joinMs: 0, judged: {} } }; // (for tests: what the connection costs)
const ents = new Map(); // id -> entity
let blows = [], judged = 0, claims = [], claimed = new Map(), lastClaim = 0, lastBlock = false, snaps = [], newest = 0, offset = null, sendT = 0, edges = {}, serverPos = new THREE.Vector3(), lastPing = 0;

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
    const t0 = performance.now();
    ws.onmessage = (e) => {
      NET.stats.bytes += e.data.length; NET.stats.msgs++;
      const m = JSON.parse(e.data);
      if (m.s === 'welcome') { NET.stats.welcome = e.data.length; NET.stats.joinMs = performance.now() - t0; }
      if (m.s === 'welcome') { welcome(m); NET.status = 'online'; resolve(G.player); }
      else if (m.s === 'snap') { clock(m.t); track(m); now(m); snaps.push(m); newest = m.t; }
      else if (m.s === 'ev') { for (const ev of m.ev) { if (already(ev[0], ev.slice(1))) continue; try { emit(ev[0], ...ev.slice(1).map(a => dec(a, ents))); } catch (err) { console.warn('net event', ev[0], err); } } } // (about you: at once)
      else if (m.s === 'hitq') { const u = ents.get(m.m); if (u) blows.push({ id: m.id, t: m.t, m: u, move: dec(m.mv, ents) || {}, amount: m.a }); else send({ s: 'hitres', id: m.id, r: 'hit' }); }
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
  G.t = m.t - NET.interp; G.dayTime = m.d;
  for (const [id, f] of m.ents) create(id, f, false);
  G.player = ents.get(m.you);
  G.player.predicted = true;
  serverPos.copy(G.player.pos);
  for (const [, u] of ents) { u._announced = true; emit(isShot(u) ? 'projectile' : 'spawn', u); }
  if (m.w) setRemoteEvents(m.w);
  // what your own swings hit: yours to say (as in Valheim), at once here, and to the server with your input
  G.onClaim = (src, m, mv, amount, o, j) => {
    if (m.netId == null) return;
    const byId = { get: (v) => v && v.netId };
    claims.push({ e: m.netId, mv: enc(mv, byId, 1), a: Math.round(amount * 10) / 10, j: { dmg: Math.round(j.dmg * 10) / 10, outcome: j.outcome, crit: j.crit, shell: j.shell, blocked: j.blocked, breaks: j.breaks },
      o: enc({ school: o.school, ability: o.ability, quiet: o.quiet, stagMul: o.stagMul }, byId, 1) });
    const t = performance.now(); claimed.set(m.netId, t); lastClaim = t;
    // what it does, here and now: the sound, the pause, the flinch, and the number
    const school = o.school || 'physical', dmg = Math.max(1, Math.round(j.dmg * (school === 'physical' ? 1 - armorReduction(m, src.level) : 1)));
    if (j.shell) emitLoud('float', m, 'Shell', 'miss');
    if (j.breaks) emitLoud('float', m, 'Guard broken!', 'crit'); else if (j.blocked) emitLoud('float', m, 'Blocked', 'miss');
    emitLoud('float', m, String(dmg), (j.crit ? 'crit ' : '') + school);
    if (!o.quiet) emitLoud('strike', src, m, j.crit ? 'crit' : j.outcome, mv.swing || (mv.heavy ? 'heavy' : 'normal'));
    emitLoud('hitstop', mv.heavy ? 0.09 : 0.045);
    emitLoud('hit', m, { amount: dmg, school, src, dot: false, crit: j.crit });
  };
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
  if (u.pos) {
    u._s = [[G.t, u.pos.x, u.pos.y, u.pos.z, u.yaw || 0]];
    // snapshots already here (still to be played) say where it goes next
    for (const sn of snaps) for (const [eid, f] of sn.e) if (eid === id && (f.pos || 'yaw' in f)) { const l = u._s[u._s.length - 1], v = f.pos ? f.pos.$v : [l[1], l[2], l[3]]; u._s.push([sn.t, v[0], v[1], v[2], 'yaw' in f ? f.yaw : l[4]]); }
  }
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

/**
 * Where everyone is, as soon as a snapshot arrives (the rest of it plays when the render time reaches
 * it): smoothing needs the position after the one being drawn, so it can slide toward it.
 */
function track(m) {
  for (const [id, f] of m.e) {
    if (!('pos' in f) && !('yaw' in f)) continue;
    const u = ents.get(id); if (!u || u === G.player) continue;
    const s = (u._s ||= []), last = s[s.length - 1];
    const v = f.pos && f.pos.$v ? f.pos.$v : last ? [last[1], last[2], last[3]] : [u.pos.x, u.pos.y, u.pos.z];
    const yaw = 'yaw' in f ? f.yaw : last ? last[4] : u.yaw;
    s.push([m.t, v[0], v[1], v[2], yaw]);
    if (s.length > 12) s.splice(0, s.length - 12);
  }
}

// what's about you shows the moment it arrives, not after the smoothing delay: your damage numbers,
// messages, the hit you landed (its sound, the pause, the flinch), the blow that landed on you
const REDRAW = new Set(['quests', 'done', 'bag', 'money', 'equip', 'xp', 'level', 'prof', 'title']);
let later = [];
const PERSONAL = new Set(['float', 'chat', 'refresh', 'castbar', 'lootWindow', 'error', 'hitstop', 'toast', 'bigText', 'deathScreen', 'talk', 'openNpc', 'levelup']);
const ABOUT = new Set(['hit', 'strike', 'swing', 'impact', 'parry', 'stagger', 'skill']);
const mentions = (args, id) => args.some(a => a && a.$e === id || a && a.src && a.src.$e === id);
/**
 * Blows on you (as in Valheim, yours to judge): each waits until it lands on this screen (the render
 * time reaches the moment the server struck), then what you were doing decides it. You see and hear
 * the outcome at once; the server is told, and does the rest (the damage, the stamina).
 */
function judgeBlows() {
  const me = G.player; if (!me || !blows.length) return;
  for (let i = 0; i < blows.length; i++) {
    const b = blows[i];
    if (b.t > G.t && performance.now() - (b.got ||= performance.now()) < 600) continue;
    blows.splice(i--, 1);
    if (me.dead) { send({ s: 'hitres', id: b.id, r: 'hit' }); continue; }
    const j = judgeHit(b.m, me, b.move, b.amount);
    send({ s: 'hitres', id: b.id, r: j.r });
    NET.stats.judged[j.r] = (NET.stats.judged[j.r] || 0) + 1;
    judged = performance.now();
    const m = b.m, mv = b.move;
    if (j.r === 'dodge') { emitLoud('float', me, 'Dodged', 'miss'); emitLoud('strike', m, me, 'miss'); continue; }
    if (j.r === 'parry') { emitLoud('strike', me, m, 'parry', 'parry'); emitLoud('parry', me, m); emitLoud('float', m, 'Parry!', 'crit'); continue; }
    if (j.r === 'block') { emitLoud('strike', m, me, 'parry', 'block'); if (b.amount <= blockCost(me, mv, b.amount).absorbed + 0.5) emitLoud('float', me, 'Blocked', 'miss'); continue; }
    if (j.r === 'break') { emitLoud('float', me, 'Guard broken!', 'pdmg'); stagger(me, 0.9); }
    emitLoud('strike', m, me, mv.heavy ? 'crit' : 'hit', mv.heavy ? 'heavy' : 'normal');
    emitLoud('hit', me, { amount: b.amount, school: 'physical', src: m, dot: false });
    if (mv.knock) { const dx = me.pos.x - m.pos.x, dz = me.pos.z - m.pos.z, l = Math.hypot(dx, dz) || 1; me.knock = { x: dx / l * mv.knock * 4, z: dz / l * mv.knock * 4, until: G.t + 0.25 }; }
    if (mv.heavy) stagger(me, 0.6);
  }
}
/** Stagger your own player here (the server's copy follows). */
function stagger(me, dur) { me.act = null; me.blocking = false; me.staggerUntil = G.t + dur; emitLoud('stagger', me, dur); }

/** The server's word on a hit this browser already showed (its sound, pause, flinch): not twice. */
function already(type, args) {
  if (type === 'swing') return args[0] && args[0].$e === NET.you;
  const t = performance.now(), me = (a) => a && a.$e === NET.you;
  // a blow on you this browser has judged: its strike, parry, stagger, flinch and words came here first
  if (t - judged < 1500) {
    if (type === 'strike' && (me(args[1]) || me(args[0]) && args[3] === 'parry')) return true;
    if (type === 'parry' && me(args[0])) return true;
    if (type === 'stagger' && me(args[0])) return true;
    if (type === 'hit' && me(args[0]) && !(args[1] && args[1].dot)) return true;
    if (type === 'float' && (me(args[0]) && /^(Dodged|Blocked|Guard broken!)$/.test(args[1]) || args[1] === 'Parry!')) return true;
  }
  if (type === 'float' && args[0] && t - (claimed.get(args[0].$e) || 0) < 900 && !/dot/.test(args[2] || '') && !/^[-+]/.test(args[1])) return true; // (your hit's number: shown already)
  if (type === 'hitstop') return t - lastClaim < 900;
  if (type === 'strike') return args[0] && args[0].$e === NET.you && t - (claimed.get(args[1] && args[1].$e) || 0) < 900;
  if (type === 'hit') return args[1] && args[1].src && args[1].src.$e === NET.you && t - (claimed.get(args[0] && args[0].$e) || 0) < 900;
  return false;
}
function now(m) {
  const me = G.player; if (!me) return;
  // your own state first (it isn't smoothed), and the loot of any corpse you're opening
  const mine = m.e.find(([id]) => id === NET.you); if (mine) { applyFields(me, mine[1], m.t); mine.done = true; }
  // your quests, bags, money or gear just changed here: redraw what shows them (the server's "refresh"
  // may have come a moment before the change itself)
  if (mine && Object.keys(mine[1]).some(k => REDRAW.has(k))) later.push(() => { emit('refresh', 'all'); emit('refresh', 'tracker'); if ('xp' in mine[1] || 'level' in mine[1]) emit('refresh', 'xp'); });
  for (const ev of m.ev) {
    const [type, ...args] = ev;
    if (!(PERSONAL.has(type) || ABOUT.has(type) && mentions(args, NET.you))) continue;
    if (already(type, args)) { ev.done = true; continue; }
    if (type === 'lootWindow' && args[0] && args[0].$e != null) { const row = m.e.find(([id]) => id === args[0].$e); const u = ents.get(args[0].$e); if (row && u && row[1].loots !== undefined) u.loots = dec(row[1].loots, ents); }
    ev.done = true;
    try { emit(type, ...args.map(a => dec(a, ents))); } catch (e) { console.warn('net event', type, e); }
  }
  for (const f of later.splice(0)) { try { f(); } catch (e) { console.warn('net redraw', e); } }
}

/** Copy a snapshot's fields onto an entity (t: the snapshot's time, for smoothing positions). */
function applyFields(u, f, t, fresh = false) {
  const mine = u === G.player && !fresh;
  for (const k in f) {
    const raw = f[k];
    if (raw && raw.$x) { delete u[k]; continue; }
    if (mine && MINE.has(k)) { mineField(u, k, raw); continue; }
    if ((k === 'pos' || k === 'yaw') && !fresh) continue; // (already taken when the snapshot arrived: track())
    if (k === 'staggerUntil' && u === G.player && raw > G.t) { u.act = null; u.blocking = false; } // the server staggered you
    if (k === 'pos') { const v = raw.$v; u.pos.set(v[0], v[1], v[2]); continue; }
    u[k] = dec(raw, ents);
  }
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
  if (offset == null || sample > offset + 0.25 || sample < offset - 1.5) offset = sample;
  else offset += (sample - offset) * (sample > offset ? 0.2 : 0.01); // a late snapshot barely moves it; an early one, quickly
  // how late snapshots arrive (behind the earliest ones): the smoothing delay covers most of that
  const late = Math.max(0, offset - sample);
  NET.jitter = Math.max(late, NET.jitter * 0.985);
  const want = Math.min(INTERP_MAX, Math.max(INTERP_MIN, 0.075 + NET.jitter));
  NET.interp += (want - NET.interp) * (want > NET.interp ? 0.25 : 0.01); // widen fast, narrow slowly
}
const renderTime = () => performance.now() / 1000 + offset - NET.interp;

// ---------------------------------------------------------------- every frame
/** Instead of updateGame(): play the server's snapshots, smooth everyone, move your own player. */
export function netFrame(dt, input) {
  if (!NET.on && !snaps.length) return;
  const t0 = performance.now();
  try { frame(dt, input); } finally { const ms = performance.now() - t0; NET.stats.frames++; NET.stats.ms += ms; if (ms > NET.stats.maxMs) NET.stats.maxMs = ms; }
}
function frame(dt, input) {
  // the clock runs a little fast or slow to drift onto the render time, never jumping (or going back)
  const rt = renderTime(), err = rt - G.t;
  G.t += Math.abs(err) > 1 ? err : dt * Math.max(0.75, Math.min(1.3, 1 + err * 2));
  if (snaps.length === 0 && newest < G.t) NET.starved++;
  if (snaps.length > 30) while (snaps.length > 2) play(snaps.shift()); // fell behind (a hidden tab): skip ahead
  while (snaps.length && snaps[0].t <= G.t) play(snaps.shift());
  smooth(G.t);
  // your own player, here and now (nothing it does to others happens until the server says so)
  const p = G.player;
  G.predicting = true;
  try { silently(() => updatePlayer(dt, input)); } finally { G.predicting = false; }
  judgeBlows();
  for (const k of ['attack', 'attackUp', 'heavy', 'dodge', 'jump']) if (input[k]) edges[k] = true;
  if (input.skill) edges.skill = input.skill;
  sendT += dt;
  // a press (attack, roll, a block raised or lowered) goes at once; walking can wait for the next send
  const pressed = input.attack || input.attackUp || input.heavy || input.dodge || input.jump || input.skill || !!input.block !== lastBlock || claims.length;
  lastBlock = !!input.block;
  if (sendT >= SEND_EVERY || pressed) {
    sendT = 0;
    const i = { fwd: input.fwd, strafe: input.strafe, autorun: input.autorun, sprint: input.sprint, block: input.block, camYaw: input.camYaw, aimYaw: input.aimYaw, aimPitch: input.aimPitch,
      aimPoint: input.aimPoint ? [+input.aimPoint.x.toFixed(2), +input.aimPoint.y.toFixed(2), +input.aimPoint.z.toFixed(2)] : null, ...edges };
    edges = {};
    const c = claims.length ? claims : undefined; claims = [];
    send({ s: 'in', i, c, rtt: +NET.rtt.toFixed(3), lag: +(NET.rtt + NET.interp).toFixed(3), me: { x: +p.pos.x.toFixed(3), y: +p.pos.y.toFixed(3), z: +p.pos.z.toFixed(3), yaw: +p.yaw.toFixed(3), g: p.onGround ? 1 : 0, sw: p.swimming ? 1 : 0, sp: +(p.moveSpeed || 0).toFixed(2), mv: p.moving ? 1 : 0, spr: p.sprinting ? 1 : 0, rel: +(p.moveRel || 0).toFixed(2), tp: p.tpSeq | 0 } });
  }
  const now = performance.now() / 1000;
  if (now - lastPing > 2) { lastPing = now; send({ s: 'ping', c: now }); }
}

function play(s) {
  G.dayTime = s.d;
  // new arrivals first, so the changes and events below can refer to them
  for (const ev of s.ev) if ((ev[0] === 'spawn' || ev[0] === 'projectile') && ev[1] && ev[1].$new != null) create(ev[1].$new, ev[1].f, false);
  for (const row of s.e) { if (row.done) continue; const u = ents.get(row[0]); if (u) applyFields(u, row[1], s.t); }
  for (const ev of s.ev) {
    if (ev.done) continue;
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
    if (t >= b[0]) {
      // past the newest snapshot (it's late): keep going the way it was, briefly, rather than freeze
      const over = Math.min(t - b[0], 0.25), span = b[0] - a[0];
      if (over > 0 && span > 0.01 && span < 0.5 && Math.hypot(b[1] - a[1], b[3] - a[3]) < 6) { const k = over / span; u.pos.set(b[1] + (b[1] - a[1]) * k, b[2] + (b[2] - a[2]) * k, b[3] + (b[3] - a[3]) * k); u.yaw = b[4]; }
      else set(u, b);
      continue;
    }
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
