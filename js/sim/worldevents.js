// World events: things that happen in the vale on their own, every few minutes, that anyone nearby
// can join. A pack of wolves comes out of Greywood for Ashford, a teamster needs his supply cart
// taken over Greyspine Pass, Redmask raiders try to burn Millbrook Farms, and something stirs under
// the standing stones on the Barrow Downs.
//
// Each event is a small state machine: idle (waiting for its next turn) -> warmup (announced, about to
// begin) -> active (its phases) -> success or failure -> idle again after a cooldown. Its foes scale
// with how many are taking part (the player and the simulated players), the bots come and help, and
// everyone who took part is rewarded by how much they did. Like the rest of js/sim/ it only talks to
// the outside world through emit(); G.worldEvents holds the state the UI reads.
import { G, spawnEventMob, engage, strike, giveXP, dist2d, turnTo, addUnit, removeUnit, baseUnit, asPlayer, playerDist } from './game.js';
import { callBot, general } from './bots.js';
import { emit, on } from './events.js';
import { heightAt, isWater } from './terrain.js';
import { XP_TABLE, MAX_LEVEL, moneyText } from './data.js';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const SECS = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------------------------------------------------------------- helpers
/** Everyone taking part: the player and bots near the event, alive. */
function participants(ev) {
  const c = ev.focus(), r = ev.def.r + 15, out = [];
  for (const p of G.players) if (!p.dead && dist2d(p.pos, c) < r) out.push(p);
  for (const b of G.bots) if (!b.dead && !b.hidden && dist2d(b.pos, c) < r) out.push(b);
  return out;
}
const scale = (ev) => Math.max(1, Math.min(6, participants(ev).length));
const nearestFoe = (m, r) => {
  let best = null, bd = r;
  for (const p of G.players) if (!p.dead && Math.abs(p.pos.y - m.pos.y) < 8) { const d = dist2d(p.pos, m.pos); if (d < bd) { bd = d; best = p; } }
  for (const b of G.bots) if (!b.dead && !b.hidden) { const d = dist2d(b.pos, m.pos); if (d < bd) { bd = d; best = b; } }
  return best;
};
/** Walk a mob toward a point; true when there. */
function step(m, x, z, dt, sp, stop = 0.8) {
  const dx = x - m.pos.x, dz = z - m.pos.z, d = Math.hypot(dx, dz);
  if (d < stop) return true;
  const s = Math.min(d, sp * dt), nx = m.pos.x + dx / d * s, nz = m.pos.z + dz / d * s;
  if (isWater(nx, nz)) return true;
  m.pos.x = nx; m.pos.z = nz; m.yaw = turnTo(m.yaw, Math.atan2(dx, dz), dt * 6);
  return false;
}
/**
 * Spawn one of an event's foes. It marches on `to()` (a point, or a moving unit's position), picks a
 * fight with anyone who comes near on the way, and when it arrives does `arrive(m, dt)` (torch the
 * barn, hit the wagon) or, by default, goes for the nearest fighter.
 */
function foe(ev, type, x, z, to, o = {}) {
  const m = spawnEventMob(type, x, z, { hpMul: o.hpMul, level: o.level });
  m.ev = ev; ev.mobs.push(m);
  const sp = o.speed ?? (m.def.beast ? 5.2 : 4.2), aggroR = o.aggro ?? 9;
  m.march = (m, dt) => {
    const t = to(m);
    m.home.set(t.x, 0, t.z); // if it's pulled away and gives up, it comes back here
    const f = nearestFoe(m, aggroR);
    if (f) { engage(m, f); return 0; }
    if (!step(m, t.x, t.z, dt, sp, o.stop)) return sp;
    if (o.arrive) return o.arrive(m, dt) || 0;
    const g = nearestFoe(m, 40); if (g) engage(m, g);
    return 0;
  };
  return m;
}
const alive = (ev, types) => ev.mobs.filter(m => !m.dead && (!types || types.includes(m.type)));
function npcSay(id, text) {
  const n = G.npcs.find(n => n.npcId === id);
  if (n) { emit('bubble', n, text); emit('chat', `[${n.name}] says: ${text}`, 'say'); }
}
function unitSay(u, text) { emit('bubble', u, text); emit('chat', `[${u.name}] says: ${text}`, 'say'); }
const near = (c, r) => playerDist(c) < r; // anyone playing
/** Points along a polyline, by distance. */
function along(route, d) {
  for (let i = 0; i < route.length - 1; i++) {
    const [ax, az] = route[i], [bx, bz] = route[i + 1], L = Math.hypot(bx - ax, bz - az);
    if (d <= L) { const t = d / L; return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dir: Math.atan2(bx - ax, bz - az), nx: (bz - az) / L, nz: -(bx - ax) / L }; }
    d -= L;
  }
  const [x, z] = route[route.length - 1], [px, pz] = route[route.length - 2];
  return { x, z, dir: Math.atan2(x - px, z - pz), nx: 0, nz: 0, end: true };
}
const routeLength = (r) => r.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - r[i][0], p[1] - r[i][1]), 0);

// ---------------------------------------------------------------- the events
export const EVENT_DEFS = [
  // ------------------------------------------------------------ a wolf pack at Ashford
  {
    id: 'pack', name: 'The Greymane Pack', level: [1, 3], c: [-38, 8], r: 45, limit: 240, cooldown: [300, 480], first: [45, 90],
    place: 'west of Ashford', xp: 0.3, money: 60,
    intro: 'A pack of Greymane wolves is coming out of Greywood, straight for Ashford!',
    start(ev) {
      const n = scale(ev);
      ev.total = 4 + 2 * (n - 1);
      for (let i = 0; i < ev.total; i++) {
        const x = -105 + rand(-8, 8), z = rand(-30, 40), tx = -34 + rand(-10, 10), tz = 8 + rand(-12, 12);
        foe(ev, i % 3 === 2 ? 'wolf_old' : 'wolf', x, z, () => ({ x: tx, z: tz }));
      }
      npcSay('oda', 'Wolves! Out of the trees, the whole pack of them. Keep them out of the village!');
    },
    tick(ev) {
      if (ev.phase === 0) {
        if (!alive(ev).length) {
          ev.phase = 1;
          ev.alpha = foe(ev, 'alpha', -100, 5, () => ({ x: -36, z: 6 }), { hpMul: 1 + 0.5 * (scale(ev) - 1), aggro: 12 });
          emit('chat', 'A great howl comes from the trees: the Greymane Alpha is coming.', 'quest');
        }
      } else if (ev.alpha.dead) return 'success';
    },
    objective(ev) {
      if (ev.phase === 0) { const k = ev.total - alive(ev).length; return { text: `Drive off the Greymane pack: ${k}/${ev.total}`, frac: k / ev.total }; }
      return { text: 'Slay the Greymane Alpha', frac: 1 - ev.alpha.hp / ev.alpha.maxHp, bar: 'hp' };
    },
    won: () => npcSay('oda', 'Well, that\'s a fine stack of pelts for my racks. Thank you, all of you!'),
  },

  // ------------------------------------------------------------ escort the supply cart over the pass
  {
    id: 'wagon', name: 'Supplies for the Pass', level: [2, 5], c: [-14, -3], r: 40, limit: 480, cooldown: [360, 540], first: [90, 160],
    place: 'the west road', xp: 0.45, money: 110,
    intro: 'Teamster Hobb is taking supplies to the fort on Greyspine Pass. The road isn\'t safe: escort his cart!',
    route: [[-14, -3], [-60, -5], [-150, -15], [-250, -28], [-350, -40], [-425, -42], [-458, -40]],
    warmup(ev) {
      const [x, z] = this.route[0];
      ev.cart = baseUnit({
        kind: 'escort', name: 'Teamster Hobb', title: 'Supply Cart', level: 5, faction: 'friendly', radius: 1.1, cart: true,
        look: { shirt: 0x6a5a3a, pants: 0x3a3226, skin: 0xd8a67c, hair: 0x5a3a1a, beard: 0x5a3a1a, hat: 0x5a4a2a },
      });
      ev.cart.pos.set(x, heightAt(x, z), z); ev.cart.yaw = -Math.PI / 2;
      ev.cart.maxHp = ev.cart.hp = 600;
      addUnit(ev.cart);
      unitSay(ev.cart, 'Anyone heading west? The fort needs this lot before nightfall, and the road\'s crawling with trouble.');
    },
    start(ev) {
      const n = scale(ev), c = ev.cart;
      c.maxHp = c.hp = 600 + 180 * (n - 1);
      ev.dist = 0; ev.L = routeLength(this.route); ev.ambush = 0; ev.haltUntil = 0; ev.halted = false; ev.warned = 0;
      ev.ambushAt = [ev.L * 0.24, ev.L * 0.52, ev.L * 0.8];
      unitSay(c, 'Right then. Stay close, and mind the trees.');
    },
    focus(ev) { return ev.cart ? ev.cart.pos : { x: this.c[0], z: this.c[1] }; },
    tick(ev, dt) {
      const c = ev.cart;
      if (c.hp <= 0) { c.dead = true; return 'fail'; }
      // ambushes, at three places along the road
      if (ev.ambush < 3 && ev.dist >= ev.ambushAt[ev.ambush]) {
        const n = scale(ev), k = 2 + n, kinds = [['wolf', 'wolf_old'], ['thug'], ['thug', 'cutpurse']][ev.ambush];
        const a = along(this.route, ev.dist + 8);
        for (let i = 0; i < k; i++) {
          // out of the trees on both sides, a little ahead, and straight for the cart
          const side = i % 2 ? 1 : -1, x = a.x + a.nx * side * rand(16, 22) + rand(-5, 5), z = a.z + a.nz * side * rand(16, 22) + rand(-5, 5);
          foe(ev, pick(kinds), x, z, () => c.pos, { speed: 5.5, aggro: 2.5, stop: 2.2, arrive: (m) => {
            // at the cart: hit it
            m.yaw = turnTo(m.yaw, Math.atan2(c.pos.x - m.pos.x, c.pos.z - m.pos.z), 0.3);
            if (G.t >= (m.nextSwing || 0)) { m.nextSwing = G.t + m.atkSpeed; m.attackStart = G.t; const dmg = rand(m.dmg[0], m.dmg[1]); c.hp = Math.max(0, c.hp - dmg); strike(m, c, 'hit'); emit('hit', c, { amount: Math.round(dmg), school: 'physical', src: m }); }
            return 0;
          } });
        }
        ev.ambush++; ev.halted = true;
        unitSay(c, ['Whoa! Wolves, out of the trees! Keep them off the cart!', 'Redmasks! Protect the supplies!', 'Another lot of them! Nearly there, hold on!'][ev.ambush - 1]);
      }
      // at an ambush the cart stops, and only moves on once every attacker is down
      if (ev.halted && !alive(ev).length) {
        ev.halted = false; ev.haltUntil = G.t + 2.5;
        unitSay(c, pick(['That\'s the last of them. Moving on!', 'Clear! Let\'s get going before more turn up.', 'Right, on we go. Stay close.']));
      }
      for (const [k, txt] of [[0.5, 'They\'re smashing the barrels! Help!'], [0.25, 'The cart won\'t take much more of this!']]) if (c.hp / c.maxHp < k && ev.warned < (k === 0.5 ? 1 : 2)) { ev.warned = k === 0.5 ? 1 : 2; unitSay(c, txt); }
      c.moveSpeed = 0;
      if (!ev.halted && G.t >= ev.haltUntil) {
        const sp = 3.4;
        ev.dist += sp * dt;
        const a = along(this.route, ev.dist);
        c.pos.set(a.x, heightAt(a.x, a.z), a.z); c.yaw = turnTo(c.yaw, a.dir, dt * 3); c.moveSpeed = sp;
        if (a.end) return 'success';
      }
    },
    objective(ev) {
      if (!ev.cart) return { text: '' };
      return { text: ev.halted ? `Ambush! Defend the cart (${alive(ev).length} left)` : `Escort the cart to Greyspine Pass (${Math.round(100 * Math.min(1, (ev.dist || 0) / (ev.L || 1)))}%)`, frac: (ev.dist || 0) / (ev.L || 1), sub: { text: 'Cart', frac: ev.cart.hp / ev.cart.maxHp, bar: 'hp' } };
    },
    won: (ev) => unitSay(ev.cart, 'Made it, and the barrels all in one piece. The sergeant\'ll stand you a drink for this.'),
    lost: () => emit('chat', 'The supply cart is wrecked, its barrels smashed across the road.', 'quest'),
    end(ev) { const c = ev.cart; ev.cart = null; if (c) setTimeout0(20, () => removeUnit(c)); },
  },

  // ------------------------------------------------------------ the Redmasks raid Millbrook Farms
  {
    id: 'raid', name: 'Redmask Raid on Millbrook', level: [3, 5], c: [125, 40], r: 65, limit: 420, cooldown: [420, 600], first: [120, 200],
    place: 'Millbrook Farms', xp: 0.5, money: 140,
    intro: 'Redmask raiders are coming for Millbrook Farms with torches. Stop them before the farm burns!',
    targets: [[106, 12, 'the farmhouse'], [142, 12, 'the barn'], [106, 62, 'the west field'], [140, 62, 'the east field']],
    waves: [[['thug', 3]], [['thug', 2], ['cutpurse', 2]], [['firebrand', 1], ['thug', 2], ['cutpurse', 1]]],
    start(ev) { ev.burn = 0; ev.wave = 0; ev.nextWave = G.t + 3; ev.fireAt = 0; npcSay('bram', 'Redmasks on the north road, torches and all! Help me save the farm!'); },
    tick(ev, dt) {
      if (ev.burn >= 100) return 'fail';
      if (ev.nextWave && G.t >= ev.nextWave) {
        ev.nextWave = 0;
        const n = scale(ev), W = this.waves[ev.wave];
        const aim = this.targets.slice().sort(() => Math.random() - 0.5).slice(0, 2); // each wave goes for two of the four
        let i = 0;
        for (const [type, k] of W) for (let j = 0; j < k + (type === 'firebrand' ? 0 : Math.floor((n - 1) * 0.7)); j++, i++) {
          const from = i % 2 ? [128 + rand(-10, 10), -45 + rand(-6, 6)] : [205 + rand(-6, 6), 25 + rand(-12, 12)];
          const [tx, tz, name] = aim[i % 2], ox = rand(-3, 3), oz = rand(-3, 3);
          foe(ev, type, from[0], from[1], () => ({ x: tx + ox, z: tz + oz }), {
            hpMul: type === 'firebrand' ? 2.2 + 0.5 * (n - 1) : 1, aggro: 13,
            arrive: (m, dt) => { // torching it
              m.torching = name; ev.burn = Math.min(100, ev.burn + 0.3 * dt);
              if (G.t > (m.fxAt || 0)) { m.fxAt = G.t + rand(0.6, 1.2); emit('fx', 'burst', { pos: m.pos.clone(), color: 0xff7a2a }); }
              return 0;
            },
          });
        }
        emit('chat', ev.wave === 2 ? 'The Redmask Firebrand leads the last of the raiders in!' : `Raiders, wave ${ev.wave + 1} of 3!`, 'quest');
      }
      if (!ev.nextWave && !alive(ev).length) {
        if (ev.wave >= 2) return 'success';
        ev.wave++; ev.nextWave = G.t + 8;
        npcSay('bram', ['That\'s the first lot. More on the road!', 'Here they come again, the bold devils!'][ev.wave - 1]);
      }
      for (const m of alive(ev)) if (m.state !== 'idle') m.torching = null;
      // the fires die down slowly if nobody's feeding them
      if (!alive(ev).some(m => m.torching)) ev.burn = Math.max(0, ev.burn - 0.25 * dt);
    },
    objective(ev) {
      const k = alive(ev).length;
      return { text: ev.nextWave ? `Raiders coming: wave ${ev.wave + 1} of 3` : `Defeat the raiders, wave ${ev.wave + 1} of 3 (${k} left)`, frac: (ev.wave + (ev.nextWave ? 0 : 0.5)) / 3,
        sub: { text: 'Farm burned', frac: ev.burn / 100, bar: 'burn' } };
    },
    won: () => npcSay('bram', 'They\'re running! The farm stands, thanks to you lot.'),
    lost: () => { emit('chat', 'Smoke pours from Millbrook Farms: the raiders got away with what they came for.', 'quest'); npcSay('bram', 'My barn... they\'ve burned my barn.'); },
  },

  // ------------------------------------------------------------ the dead rise on the Barrow Downs
  {
    id: 'barrow', name: 'The Barrow King Wakes', level: [7, 10], c: [-980, -38], r: 42, limit: 420, cooldown: [480, 720], first: [60, 150],
    place: 'the standing stones on the Barrow Downs', xp: 0.6, money: 320,
    intro: 'The standing stones are glowing. Something is clawing its way up out of the barrows!',
    start(ev) {
      const n = scale(ev);
      ev.total = 5 + 2 * (n - 1); ev.spawned = 0; ev.nextRise = G.t + 1;
    },
    tick(ev) {
      const [cx, cz] = this.c;
      if (ev.phase === 0) {
        if (ev.spawned < ev.total && G.t >= ev.nextRise) {
          const k = Math.min(3, ev.total - ev.spawned);
          for (let i = 0; i < k; i++) {
            const a = rand(0, Math.PI * 2), x = cx + Math.cos(a) * 10, z = cz + Math.sin(a) * 10;
            const m = foe(ev, 'risen', x, z, () => ({ x: cx + rand(-4, 4), z: cz + rand(-4, 4) }), { aggro: 30, speed: 3.4 });
            emit('fx', 'pillar', { pos: m.pos.clone(), color: 0x9aff9a });
          }
          ev.spawned += k; ev.nextRise = G.t + 10;
        }
        if (ev.spawned >= ev.total && !alive(ev).length) {
          ev.phase = 1;
          ev.king = foe(ev, 'barrow_king', cx, cz, () => ({ x: cx, z: cz }), { hpMul: 1.5 + 0.7 * (scale(ev) - 1), aggro: 30, speed: 3 });
          emit('fx', 'pillar', { pos: ev.king.pos.clone(), color: 0xb89aff }); emit('sound', 'thunder');
          emit('chat', 'The ground splits beneath the stones. THE BARROW KING rises!', 'quest');
          emit('bigText', 'The Barrow King rises', 'quest');
        }
      } else if (ev.king.dead) return 'success';
    },
    objective(ev) {
      if (ev.phase === 0) { const k = Math.max(0, ev.spawned - alive(ev).length); return { text: `Put the risen dead to rest: ${k}/${ev.total}`, frac: k / ev.total }; }
      return { text: 'Defeat the Barrow King', frac: 1 - ev.king.hp / ev.king.maxHp, bar: 'hp' };
    },
    won: () => emit('chat', 'The Barrow King falls, and the light in the stones goes out.', 'quest'),
    lost: () => emit('chat', 'The dead sink back under the downs, for now. The stones still hum.', 'quest'),
  },
];

// sim time timers (no setTimeout in the simulation)
const timers = [];
function setTimeout0(sec, fn) { timers.push({ at: G.t + sec, fn }); }

// ---------------------------------------------------------------- the machinery
/** Runtime state of every event (the UI reads this). */
export const EVENTS = [];
function init() {
  G.worldEvents = EVENTS; // (set here, not at load: game.js and this module import each other)
  for (const def of EVENT_DEFS) {
    const ev = { def, id: def.id, state: 'idle', nextAt: G.t + rand(...def.first), mobs: [], phase: 0, contrib: new Map(), presence: new Map() };
    ev.focus = () => (def.focus ? def.focus(ev) : { x: def.c[0], z: def.c[1] });
    EVENTS.push(ev);
  }
}
// contribution: damage dealt to an event's foes
on('hit', (tgt, info) => {
  const ev = tgt && tgt.ev, src = info && info.src;
  if (!ev || ev.state !== 'active' || !src || (src.kind !== 'player' && src.kind !== 'bot')) return;
  ev.contrib.set(src, (ev.contrib.get(src) || 0) + (info.amount || 0));
});

function announce(ev, text, cls = 'quest') { if (near(ev.focus(), 320)) emit('chat', `[Event] ${text}`, cls); }

function begin(ev) {
  ev.state = 'active'; ev.t0 = G.t; ev.phase = 0; ev.mobs = []; ev.contrib.clear(); ev.presence.clear();
  ev.def.start.call(ev.def, ev);
  announce(ev, `${ev.def.name}: ${ev.def.intro}`);
  if (near(ev.focus(), 150)) { emit('toast', `Event: ${ev.def.name}`); emit('sound', 'questObj'); }
  callBots(ev);
}
function callBots(ev) {
  const c = ev.focus(), [lo, hi] = ev.def.level;
  let have = G.bots.filter(b => b.event && b.event.ev === ev).length;
  const want = 2 + (ev.id.charCodeAt(0) % 3);
  for (const b of G.bots) {
    if (have >= want) break;
    if (b.dead || b.level < lo - 1 || b.level > hi + 4 || dist2d(b.pos, c) > 260) continue;
    if (callBot(b, { ev, focus: () => ev.focus(), foes: () => ev.mobs, done: () => ev.state !== 'active',
      pace: () => (ev.cart ? ev.cart.moveSpeed : 0), heading: ev.cart ? () => ev.cart.yaw : null })) {
      have++;
      if (Math.random() < 0.5) general(b, pick(['omw', 'event up, coming', 'on my way!', 'inc, hold on', 'need help? coming']));
    }
  }
}
function finish(ev, ok) {
  const def = ev.def;
  ev.state = 'idle'; ev.nextAt = G.t + rand(...def.cooldown); ev.result = { ok, at: G.t };
  (ok ? def.won : def.lost)?.call(def, ev);
  // rewards, by contribution: gold for a big part, silver for some, bronze for being there (each player their own)
  for (const p of G.players) asPlayer(p, () => reward(ev, p, ok));
  // bots celebrate, and go back to their business
  for (const b of G.bots) if (b.event && b.event.ev === ev && Math.random() < 0.4) general(b, pick(ok ? ['gg', 'nice!', 'ty all', 'ez', 'gj everyone'] : ['rip', 'wp anyway', 'so close', 'next time']));
  // what's left of its foes slips away
  for (const m of ev.mobs) if (!m.dead) { m.hidden = true; m.dead = true; m.state = 'dead'; m.gone = true; m.loot = null; }
  def.end?.call(def, ev);
}
function reward(ev, p, ok) {
  const def = ev.def, mine = ev.contrib.get(p) || 0, top = Math.max(1, ...ev.contrib.values()), there = ev.presence.get(p) || 0;
  const tier = mine >= top * 0.3 && mine > 0 ? 'gold' : mine > 0 ? 'silver' : there >= 20 ? 'bronze' : null;
  if (tier) {
    const mult = { gold: 1, silver: 0.65, bronze: 0.35 }[tier] * (ok ? 1 : 0.25);
    const xp = p.level >= MAX_LEVEL ? 0 : Math.round(XP_TABLE[p.level] * def.xp * mult * (p.level > def.level[1] + 2 ? 0.3 : 1));
    const money = Math.round(def.money * mult);
    emit('bigText', ok ? 'Event Complete' : 'Event Failed', ok ? 'quest' : 'fail');
    emit('chat', `[Event] ${def.name} ${ok ? 'complete' : 'failed'}! Your part: ${tier}. You receive ${moneyText(money)}.`, 'quest');
    if (xp) giveXP(xp);
    p.money += money; emit('refresh', 'all');
    emit('sound', ok ? 'questDone' : 'questObj');
    (ev.result.tiers ||= {})[p.id] = tier;
  } else if (dist2d(p.pos, ev.focus()) < 320) emit('chat', `[Event] ${def.name} ${ok ? 'was completed' : 'failed'}.`, 'quest');
}

/** A multiplayer client: the server's events, as the server last described them (server/server.mjs). */
export function setRemoteEvents(list) {
  EVENTS.length = 0;
  for (const e of list) {
    const def = EVENT_DEFS.find(d => d.id === e.id); if (!def) continue;
    EVENTS.push({ remote: true, def, id: e.id, state: e.state, st: e.st, focus: () => ({ x: e.x, z: e.z }), result: e.st && e.st.done ? { ok: e.st.ok, at: G.t } : null, mobs: [] });
  }
}

/** Start an event now (tests, debugging). */
export function startWorldEvent(id) {
  if (!EVENTS.length) init();
  const ev = EVENTS.find(e => e.id === id); if (!ev || ev.state === 'active') return null;
  if (ev.state !== 'warmup') ev.def.warmup?.call(ev.def, ev);
  begin(ev); return ev;
}
/** The event the player is in (or the nearest one about to start), for the UI. */
export function eventNear(x, z) {
  let best = null, bd = 1e9;
  for (const ev of EVENTS) {
    if (ev.state === 'idle' && !(ev.result && G.t - ev.result.at < 8)) continue;
    const c = ev.focus(), d = Math.hypot(c.x - x, c.z - z);
    if (d < ev.def.r + 40 && d < bd) { bd = d; best = ev; }
  }
  return best;
}
/** What the event tracker shows. */
export function eventStatus(ev) {
  if (ev.remote) { const st = ev.st; return st && { ...st, tier: st.tiers && G.player ? st.tiers[G.player.id] : st.tier }; } // (a multiplayer client's copy)
  const def = ev.def;
  if (ev.state === 'warmup') return { name: def.name, text: `Starts in ${SECS(Math.max(0, ev.startAt - G.t))}`, frac: 0, place: def.place, warm: true };
  if (ev.state === 'active') { const o = def.objective.call(def, ev); return { name: def.name, ...o, time: def.limit - (G.t - ev.t0), place: def.place }; }
  if (ev.result) return { name: def.name, text: ev.result.ok ? 'Complete!' : 'Failed', frac: ev.result.ok ? 1 : 0, done: true, ok: ev.result.ok, tier: ev.result.tiers && G.player ? ev.result.tiers[G.player.id] : ev.result.tier };
  return null;
}

let nextPresence = 0, nextBotCall = 0;
export function updateWorldEvents(dt) {
  if (!EVENTS.length) init();
  for (let i = timers.length - 1; i >= 0; i--) if (G.t >= timers[i].at) { const t = timers.splice(i, 1)[0]; t.fn(); }
  const tickPresence = G.t >= nextPresence, tickBots = G.t >= nextBotCall;
  if (tickPresence) nextPresence = G.t + 1;
  if (tickBots) nextBotCall = G.t + 4;
  for (const ev of EVENTS) {
    const def = ev.def;
    if (ev.state === 'idle') {
      if (G.t < ev.nextAt) continue;
      // events only run while someone's in the region to see them
      if (!near(ev.focus(), 350)) { ev.nextAt = G.t + 20; continue; }
      ev.state = 'warmup'; ev.startAt = G.t + 30;
      def.warmup?.call(def, ev);
      announce(ev, `${def.name} will begin soon at ${def.place}.`);
    } else if (ev.state === 'warmup') {
      if (G.t >= ev.startAt) begin(ev);
    } else if (ev.state === 'active') {
      if (tickPresence) for (const u of participants(ev)) ev.presence.set(u, (ev.presence.get(u) || 0) + 1);
      if (tickBots) callBots(ev);
      let r = def.tick.call(def, ev, dt);
      if (!r && G.t - ev.t0 > def.limit) r = 'fail';
      if (r) finish(ev, r === 'success');
    }
  }
}
