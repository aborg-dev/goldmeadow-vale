// The browser's view of the simulation: gives units and objects their 3D models and keeps them in
// sync, animates them, draws spell effects, and turns simulation events into sounds and UI.
// Nothing in js/sim/ depends on this file; the simulation runs the same without it (tools/sim-check.mjs).
import * as THREE from 'three';
import { G, weaponOf, materialOf, dist2d, objectUsable } from './sim/game.js';
import { on } from './sim/events.js';
import { heightAt, roadDist } from './sim/terrain.js';
import { groundRing } from './world.js';
import { makeHumanoid, makeModelFor, animateModel, flinch } from './models.js';
import { initCombatView, updateCombatView, COMBAT_FX } from './view-combat.js';
import { attackPhase } from './sim/mobai.js';
import * as FX from './fx.js';
import * as UI from './ui.js';
import { sfx, stopCast } from './audio.js';
import { texturize } from './pixtex.js';
import { initCityView, updateCityView, celebrate } from './view-city.js';

/** The scene, and the invisible hit-cylinders that mouse clicks are tested against. */
export const V = { scene: null, pickables: [] };
const HITMAT = new THREE.MeshBasicMaterial({ visible: false });
const near = (pos, r) => dist2d(pos, G.player.pos) < r;

// ======================================================================
// Models for units and world objects
// ======================================================================
function hitbox(u, parent, r, h, s = 1) {
  const hb = new THREE.Mesh(new THREE.CylinderGeometry(r / s, r / s, h / s, 8), HITMAT);
  hb.position.y = h / s / 2;
  if (u.kind === 'object' || u.kind === 'node') hb.userData.object = u; else hb.userData.unit = u;
  parent.add(hb); V.pickables.push(hb);
  return hb;
}
function attachModel(u, model) {
  u.model = model; u.mesh = model.group;
  u.mesh.position.copy(u.pos); u.mesh.rotation.y = u.yaw;
  V.scene.add(u.mesh);
  const s = u.mesh.scale.x;
  u.hitbox = hitbox(u, u.mesh, (u.radius || 0.6) + 0.35, Math.max(1.2, model.height), s);
}
function detach(u) {
  if (!u.mesh) return;
  V.scene.remove(u.mesh);
  V.pickables = V.pickables.filter(h => h !== u.hitbox);
  u.mesh = null; u.model = null; u.hitbox = null;
}

// Quest markers: solid extruded "!" and "?" glyphs with a dark outline, spinning slowly above the NPC.
const MARKER_GEO = {};
function glyphGeometry(ch) {
  if (MARKER_GEO[ch]) return MARKER_GEO[ch];
  const shapes = [];
  if (ch === '!') {
    // slim tapered stroke with a rounded top
    const stem = new THREE.Shape();
    stem.moveTo(-0.045, 0.34); stem.lineTo(0.045, 0.34); stem.lineTo(0.085, 0.86);
    stem.absarc(0, 0.86, 0.085, 0, Math.PI, false);
    stem.lineTo(-0.045, 0.34);
    shapes.push(stem);
  } else {
    // a slender hook from the left, over the top, curling down to a short stem
    const cy = 0.7, R = 0.24, r = 0.155, a0 = Math.PI * 1.05, a1 = -Math.PI * 0.5;
    const hook = new THREE.Shape();
    hook.moveTo(Math.cos(a0) * R, cy + Math.sin(a0) * R);
    hook.absarc(0, cy, R, a0, a1, true);
    hook.lineTo(0.045, 0.36); hook.lineTo(-0.045, 0.36); hook.lineTo(-0.045, cy - r);
    hook.absarc(0, cy, r, a1, a0, false);
    hook.absarc(Math.cos(a0) * (R + r) / 2, cy + Math.sin(a0) * (R + r) / 2, (R - r) / 2, a0 + Math.PI, a0, false); // round the tail
    shapes.push(hook);
  }
  const dot = new THREE.Shape(); dot.absarc(0, 0.14, 0.075, 0, Math.PI * 2, false); shapes.push(dot);
  const g = new THREE.ExtrudeGeometry(shapes, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.018, bevelSegments: 3, curveSegments: 20 });
  g.translate(0, -0.5, -0.03); g.computeVertexNormals();
  return (MARKER_GEO[ch] = g);
}
const MARKER_MAT = {
  gold: new THREE.MeshLambertMaterial({ color: 0xffd44a, emissive: 0xd89400, emissiveIntensity: 1.1 }),
  grey: new THREE.MeshLambertMaterial({ color: 0xc8c8c8, emissive: 0x5a5a5a }),
};
const MARKER_KIND = { avail: ['!', 'gold'], done: ['?', 'gold'], prog: ['?', 'grey'], low: ['!', 'grey'] };
function makeMarker() {
  const g = new THREE.Group();
  g.userData.glyphs = {};
  for (const ch of ['!', '?']) {
    const sub = new THREE.Group();
    const body = new THREE.Mesh(glyphGeometry(ch), MARKER_MAT.gold);
    sub.add(body); sub.userData.body = body;
    g.add(sub); g.userData.glyphs[ch] = sub;
  }
  g.scale.setScalar(1.3);
  return g;
}
function setMarker(m, kind) {
  const [ch, mat] = MARKER_KIND[kind];
  for (const c in m.userData.glyphs) m.userData.glyphs[c].visible = c === ch;
  m.userData.glyphs[ch].userData.body.material = MARKER_MAT[mat];
}


// ---------------- gathering nodes ----------------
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


// ---------------- quest objects (grain sacks, the lost pick, Whiskers the cat) ----------------
function buildObject(def) {
  const g = new THREE.Group();
  if (def.model === 'cat') {
    const fur = new THREE.MeshLambertMaterial({ color: 0xd8904a, flatShading: true });
    const add = (geo, x, y, z, m = fur) => { const k = new THREE.Mesh(geo, m); k.position.set(x, y, z); k.castShadow = true; g.add(k); return k; };
    add(new THREE.BoxGeometry(0.3, 0.28, 0.6), 0, 0.62, 0);
    add(new THREE.BoxGeometry(0.28, 0.26, 0.26), 0, 0.82, 0.32);
    for (const s of [-1, 1]) { const e = add(new THREE.ConeGeometry(0.06, 0.14, 4), s * 0.09, 1.0, 0.32); e.rotation.y = Math.PI / 4; }
    const tail = add(new THREE.BoxGeometry(0.07, 0.07, 0.5), 0, 0.85, -0.42); tail.rotation.x = -0.9;
    for (const [x, z] of [[-0.1, 0.2], [0.1, 0.2], [-0.1, -0.2], [0.1, -0.2]]) add(new THREE.BoxGeometry(0.07, 0.22, 0.07), x, 0.45, z);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.05, 0.02), s * 0.07, 0.86, 0.455, new THREE.MeshBasicMaterial({ color: 0x40ff60 }));
    g.rotation.y = 2.2;
  } else if (def.item === 'grain_sack') {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.55, 7, 5), new THREE.MeshLambertMaterial({ color: 0xc8b080, flatShading: true }));
    s.scale.set(1, 1.2, 0.85); s.position.y = 0.6; g.add(s);
    const tie = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.25, 0.3, 6), new THREE.MeshLambertMaterial({ color: 0x8a6a40 }));
    tie.position.y = 1.3; g.add(tie);
  } else {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.2), new THREE.MeshLambertMaterial({ color: 0x6a4a2a }));
    h.position.y = 0.12; h.rotation.y = 0.5; g.add(h);
    const hd = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.1, 0.1), new THREE.MeshLambertMaterial({ color: 0x888888 }));
    hd.position.set(Math.sin(0.5) * 0.6, 0.12, Math.cos(0.5) * 0.6); hd.rotation.y = 0.5; g.add(hd);
  }
  return g;
}

/** A teamster's handcart, pushed in front of him (world events' escort). */
function buildCart() {
  const g = new THREE.Group(), L = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
  const box = (x, y, z, sx, sy, sz, c, ry = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), L(c)); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; g.add(m); return m; };
  box(0, 0.75, 1.9, 1.5, 0.12, 1.9, 0x6a4a2e);                                   // bed
  for (const s of [-1, 1]) { box(s * 0.75, 0.98, 1.9, 0.08, 0.38, 1.9, 0x5a3a22); box(s * 0.35, 0.82, 0.55, 0.08, 0.08, 1.0, 0x4a3222); } // sides, shafts
  box(0, 0.98, 2.85, 1.5, 0.38, 0.08, 0x5a3a22);
  g.userData.wheels = [];
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.12, 10), L(0x3a2a1a)); w.rotation.z = Math.PI / 2; w.position.set(s * 0.85, 0.5, 2.0); w.castShadow = true; g.add(w);
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 0.08), L(0x6a4a2e)); spoke.position.y = 0.0; w.add(spoke); // so you can see it turn
    g.userData.wheels.push(w);
  }
  // the load: barrels, sacks and a crate under a tarp
  for (const [x, z] of [[-0.38, 1.5], [0.38, 1.5]]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.62, 8), L(0x7a5232)); b.position.set(x, 1.12, z); b.castShadow = true; g.add(b); }
  box(0, 1.1, 2.35, 1.2, 0.55, 0.7, 0xc8b890); box(0.1, 1.45, 2.3, 0.9, 0.2, 0.5, 0x8a7a5a);
  return g;
}

function onSpawn(u) {
  if (u.kind === 'object') {
    const g = buildObject(u.def);
    const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), new THREE.MeshBasicMaterial({ color: 0xffe066 }));
    spark.position.y = 1.9; g.add(spark);
    hitbox(u, g, 0.9, 1.8);
    g.position.copy(u.pos);
    V.scene.add(g);
    u.mesh = g; u.spark = spark;
    return;
  }
  if (u.kind === 'node') {
    const g = buildNode(u.def);
    if (u.def.prof === 'herbalism') g.scale.setScalar(1.45);
    const hb = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 1.6, 8), HITMAT); hb.position.y = 0.8; hb.userData.object = u; g.add(hb); V.pickables.push(hb);
    V.scene.add(g); u.mesh = g;
    return;
  }
  attachModel(u, u.kind === 'mob' ? makeModelFor(u.def) : makeHumanoid(u.look));
  if (u.cart) { u.cartMesh = buildCart(); u.mesh.add(u.cartMesh); }
  if (u.kind === 'npc') {
    const mk = makeMarker();
    mk.scale.multiplyScalar(1 / u.mesh.scale.x); // same size above small NPCs (Pip) as above everyone else
    u.mesh.add(mk); u.marker = mk; mk.visible = false;
  }
  if (u !== G.player) UI.createNameplate(u); // (other real players get one too)
}

// ======================================================================
// Per-frame sync and animation
// ======================================================================
const _hp = new THREE.Vector3();
/** Sparkles around a casting unit's hands. */
function castFx(u) {
  if (!u.cast || !u.model || !u.model.handR || u.cast.id === '_collect' || u.cast.id === '_gather' || u.cast.id === '_craft') return;
  if (!near(u.pos, 60)) return;
  const id = u.cast.id || '', nm = (u.cast.name || '').toLowerCase();
  const color = /frost|shard|nova/.test(id + nm) ? 0x8fd8ff : /bolt|fire|pyro|flame/.test(id + nm) ? 0xff7a2a : 0xd9a0ff;
  for (const h of [u.model.handL, u.model.handR]) { h.getWorldPosition(_hp); FX.channel(_hp, color, 1); }
}
const swing = (u, len) => G.t - u.attackStart < len ? (G.t - u.attackStart) / len : -1;
// an actor's swing (sim/combat.js): its length is the move's; the strike lands 30-60% of the way through
const actSwing = (u) => (u.attackLen ? swing(u, u.attackLen) : swing(u, 0.45));
const rollOf = (u) => (u.act && u.act.kind === 'dodge' && u.act.move.kind === 'roll' ? Math.min(1, (G.t - u.act.t0) / u.act.move.dur) : -1);
const staggerOf = (u) => !!u.staggerUntil && G.t < u.staggerUntil;

function animState(u) {
  if (u.dead) return { dead: true };
  switch (u.kind) {
    case 'player': {
      const c = u.cast;
      return {
        speed: u.moveSpeed, strafe: u.moveRel || 0, attack: actSwing(u), swing: u.attackKind, block: u.blocking, roll: rollOf(u), stagger: staggerOf(u),
        air: !u.onGround && !u.swimming, swim: u.swimming,
        cast: !!c && c.id !== '_collect' && c.id !== '_gather' && !(c.id === '_craft' && c.recipe[0] !== 'a'),
        sit: u.auras.some(a => a.food || a.drink),
      };
    }
    case 'mob': {
      if (u.def.dummy) return { speed: 0, attack: -1 };
      const mv = u.ai && u.ai.move;
      const swingKind = !mv ? null : mv.heavy ? 'overhead' : mv.arc >= 120 ? 'sweep' : mv.kind === 'lunge' || mv.kind === 'charge' ? 'thrust' : mv.kind === 'proj' ? 'cast' : (u.ai.t0 * 10 | 0) % 2 ? 'r2l' : 'overhead';
      return { speed: u.moveSpeed, attack: attackPhase(u), swing: swingKind, cast: false, stagger: staggerOf(u), block: !!u.guarding, paw: mv && mv.anim === 'paw' };
    }
    case 'bot': return { speed: u.moveSpeed, attack: actSwing(u), swing: u.attackKind, block: u.blocking, roll: rollOf(u), stagger: staggerOf(u), cast: !!u.cast, sit: u.sitting };
    case 'escort': return { speed: u.moveSpeed, attack: -1 };
    case 'citizen': return { speed: u.moveSpeed, attack: -1, sit: !!u.sat, cast: u.role === 'bard' && u.mode === 'bard' && !u.moveSpeed && Math.sin(G.t * 0.3) > -0.6 };
    default: return { speed: 0, attack: -1 };
  }
}
// how far away each kind of unit is still animated
const ANIM_RANGE = { player: 1e9, mob: 120, bot: 130, npc: 150, citizen: 90, escort: 150 };

const ease01 = (k) => k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k);
function updateUnit(u, dt) {
  const m = u.mesh; if (!m) return;
  m.visible = !u.hidden;
  if (u.hidden) return;
  m.position.copy(u.pos); m.rotation.y = u.yaw;
  const roll = (u.kind === 'player' || u.kind === 'bot') ? rollOf(u) : -1;
  if (roll >= 0) {
    // a forward roll, about the hips (whichever way it's going, the body turns to face it)
    const th = ease01(roll) * Math.PI * 2, c = 0.75;
    m.rotation.order = 'YXZ'; m.rotation.y = u.act.yaw; m.rotation.x = th;
    m.position.y += c - c * Math.cos(th); m.position.x += Math.sin(u.act.yaw) * -c * Math.sin(th) * 0.2; m.position.z += Math.cos(u.act.yaw) * -c * Math.sin(th) * 0.2;
  } else if (m.rotation.x) m.rotation.x = 0;
  if (u.kind === 'npc' && u.marker) {
    const kind = u.questMarker;
    u.marker.visible = !!kind;
    if (kind) {
      setMarker(u.marker, kind);
      const s = m.scale.x;
      u.marker.position.y = (u.model.height + 1.0 + Math.sin(G.t * 2.5) * 0.1) / s;
      u.marker.rotation.y = G.t * 0.9 - m.rotation.y; // spin in world space, independent of where the NPC faces
    }
  }
  if (!near(u.pos, ANIM_RANGE[u.kind] ?? 120)) return;
  animateModel(u.model, dt, animState(u), G.t);
  if (u.cartMesh) {
    for (const w of u.cartMesh.userData.wheels) w.rotation.x += (u.moveSpeed || 0) * dt / 0.5; // roll, wheel radius 0.5
    if (u.hp < u.maxHp * 0.5 && Math.random() < dt * (u.hp < u.maxHp * 0.25 ? 6 : 2.5)) FX.dust(u.pos.clone().add(new THREE.Vector3(Math.sin(u.yaw) * 1.9, 1.0, Math.cos(u.yaw) * 1.9)), 2, 0.5, 0x8a7a62); // splintered and spilling
  }
  castFx(u);
}

/** Footstep sounds and dust, landing puffs and splashes, timed to the walk cycle. */
function playerFeet(p) {
  if (p.dead) return;
  if (p.swimming) p.model.body.position.y = 0;
  const speed = p.moveSpeed;
  const step = Math.floor(p.model.phase / Math.PI);
  if (step !== p.lastStep && Math.abs(speed) > 0.5 && (p.onGround || p.swimming)) {
    if (p.swimming) sfx('step', { surface: 'water', vol: 0.8 });
    else { sfx('step', { surface: roadDist(p.pos.x, p.pos.z) < 4 ? 'dirt' : 'grass' }); if (Math.abs(speed) > 4) FX.dust(p.pos, 2, 0.45); }
  }
  p.lastStep = step;
  if (p.onGround && p.wasAir && !p.swimming) { FX.dust(p.pos, 7, 0.6); sfx('land'); }
  if (p.swimming && !p.wasSwim) sfx('splash');
  p.wasAir = !p.onGround; p.wasSwim = p.swimming;
}

// ---------------- projectiles ----------------
const projMeshes = new Map(); // projectile -> { mesh, off, color, near }
function onProjectile(pr) {
  const { src, color, size } = pr;
  const hot = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.35).multiplyScalar(2.6);
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(size * 0.75, 1), new THREE.MeshBasicMaterial({ color: hot }));
  const glow = new THREE.Mesh(new THREE.IcosahedronGeometry(size * 1.7, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.6), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.add(glow);
  // the bolt leaves the caster's hand; the simulation tracks it from chest height, so start offset and ease in
  const off = new THREE.Vector3();
  if (src.model && src.model.handR) { src.model.handR.getWorldPosition(m.position); off.subVectors(m.position, pr.pos); }
  else m.position.copy(pr.pos);
  V.scene.add(m);
  sfx('launch', { school: pr.school, pos: src === G.player ? null : src.pos, vol: src === G.player ? 1 : 0.7 });
  projMeshes.set(pr, { mesh: m, off, t0: G.t, color: new THREE.Color(color), near: near(src.pos, 90) });
}
function onImpact(pr, hitUnit) {
  const v = projMeshes.get(pr); if (!v) return;
  if (pr.kind === 'shot' && pr.pierce && hitUnit) { if (v.near) FX.burst(pr.pos, v.color, 10, { y: 0, size: 0.2, speed: 4 }); return; } // a piercing shard flies on
  V.scene.remove(v.mesh); projMeshes.delete(pr);
  if (!v.near) return;
  // a shot that hit something, or the ground, or nothing (a homing bolt always hits its target)
  const tgt = pr.kind === 'shot' ? hitUnit : pr.tgt;
  const at = tgt ? tgt.pos : pr.pos, h = tgt ? (tgt.model ? tgt.model.height * 0.6 : 1) : 0;
  sfx('impact', { school: pr.school, pos: tgt === G.player ? null : at });
  FX.burst(at, v.color, Math.round(14 + pr.size * 30), { y: h, size: 0.25 + pr.size * 0.4, speed: 5 });
}
function updateProjectiles(dt) {
  for (const [pr, v] of projMeshes) {
    const k = Math.max(0, 1 - (G.t - v.t0) / 0.25);
    v.mesh.position.copy(pr.pos).addScaledVector(v.off, k);
    v.mesh.rotation.x += dt * 8; v.mesh.rotation.y += dt * 6;
    if (v.near) FX.trail(v.mesh.position, v.color, pr.size * 1.1);
  }
}

// ---------------- spell effects ----------------
const effects = [];
function ringEffect({ pos, color, radius, dur }) {
  const m = groundRing(0.85, 1, color, 0.8), cx = pos.x, cz = pos.z;
  m.userData.update(cx, cz, 0.5, 0.15);
  V.scene.add(m);
  effects.push({ mesh: m, t0: G.t, dur, update: (k) => { m.userData.update(cx, cz, 0.5 + k * radius, 0.15); m.material.opacity = 0.8 * (1 - k); } });
  if (radius >= 5) FX.ring(pos, color, radius); else FX.spiral(pos, color, 30, 3);
}
function burstEffect({ pos, color }) {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }));
  m.position.copy(pos); m.position.y += 1.2; V.scene.add(m);
  effects.push({ mesh: m, t0: G.t, dur: 0.4, update: (k) => { m.scale.setScalar(0.3 + k * 2); m.material.opacity = 0.8 * (1 - k); } });
  FX.burst(pos, color, 40, { size: 0.45, speed: 8 });
}
function pillarEffect({ pos, color, follow }) {
  if (!near(pos, 80)) return;
  FX.spiral(pos, color, 90, 6);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 14, 16, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
  m.position.copy(pos); m.position.y += 7; V.scene.add(m);
  effects.push({ mesh: m, t0: G.t, dur: 1.8, update: (k) => { m.material.opacity = 0.5 * (1 - k); m.scale.set(1 + k, 1, 1 + k); m.position.x = follow.pos.x; m.position.z = follow.pos.z; } });
}
const FX_KINDS = {
  ring: ringEffect,
  burst: burstEffect,
  pillar: pillarEffect,
  chips: ({ pos }) => FX.burst(pos, 0xffd890, 6, { y: 0.6, size: 0.12, speed: 3, life: 0.35, flash: false, gravity: 9 }),
  gathered: ({ pos, color, mining }) => {
    FX.burst(pos, mining ? 0xd8c8a0 : color, 10, { y: 0.4, size: 0.16, speed: 3, life: 0.5, flash: false, gravity: 6 });
    if (!mining) FX.spiral(pos, color, 14, 1.5);
  },
  crafted: ({ unit, prof }) => FX.burst(unit.pos, prof === 'alchemy' ? 0x9a6aff : prof === 'blacksmithing' ? 0xffb050 : 0xf0e0b0, 12, { y: 1.1, size: 0.15, speed: 3, life: 0.5, flash: false }),
};

let wardMesh = null, targetRing = null;
const lootSparkles = [];
function updateEffects(dt) {
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i], k = (G.t - e.t0) / e.dur;
    if (k >= 1) { V.scene.remove(e.mesh); effects.splice(i, 1); continue; }
    e.update(k);
  }
  // ward bubble
  const p = G.player;
  const ward = p.auras.find(a => a.absorb);
  if (!wardMesh) {
    wardMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4, 1), new THREE.MeshBasicMaterial({ color: 0xbb77ff, transparent: true, opacity: 0.18, depthWrite: false }));
    V.scene.add(wardMesh);
  }
  wardMesh.visible = !!ward && !p.dead;
  if (ward) { wardMesh.position.copy(p.pos); wardMesh.position.y += 1.1; wardMesh.rotation.y += dt; }
  // target ring
  if (!targetRing) { targetRing = groundRing(0.9, 1.05, 0xff3333, 0.85); V.scene.add(targetRing); }
  const t = G.target;
  targetRing.visible = !!t && !!t.mesh && t.mesh.visible;
  if (targetRing.visible) {
    const r = (t.radius || 0.6) + 0.5;
    if (t.pos.y < heightAt(t.pos.x, t.pos.z) - 1) { targetRing.position.set(t.pos.x, t.pos.y + 0.12, t.pos.z); } // swimming: stay at the unit
    else targetRing.userData.update(t.pos.x, t.pos.z, r);
    targetRing.material.color.setHex(t.kind === 'mob' ? (t.dead ? 0x888888 : 0xff3333) : 0x33ff55);
  }
  // loot sparkles over lootable corpses
  const lootables = G.mobs.filter(m => m.dead && m.loot && !m.hidden);
  while (lootSparkles.length < lootables.length) {
    const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), new THREE.MeshBasicMaterial({ color: 0xffdd55 }));
    V.scene.add(s); lootSparkles.push(s);
  }
  lootSparkles.forEach((s, i) => {
    const m = lootables[i];
    s.visible = !!m;
    if (m) { s.position.set(m.pos.x, m.pos.y + 1.4 + Math.sin(G.t * 3 + i) * 0.15, m.pos.z); s.rotation.y += dt * 3; }
  });
  // quest objects and gathering nodes
  for (const o of G.objects) {
    if (!o.mesh) continue;
    o.mesh.visible = o.active;
    o.spark.visible = objectUsable(o);
    o.spark.rotation.y += dt * 2; o.spark.position.y = 1.9 + Math.sin(G.t * 3) * 0.12;
  }
  for (const n of G.nodes) {
    if (!n.mesh) continue;
    n.mesh.visible = n.active;
    if (n.active && !n.mesh.position.equals(n.pos)) { n.mesh.position.copy(n.pos); n.mesh.rotation.y = n.yaw; }
  }
}

/** Called once per frame after the simulation has ticked. */
export function updateView(dt) {
  for (const u of G.units) updateUnit(u, dt);
  if (G.player.model) playerFeet(G.player);
  updateProjectiles(dt);
  updateEffects(dt);
  updateCombatView();
  updateCityView(dt);
}

// ======================================================================
// Simulation events -> sounds, effects, UI
// ======================================================================
const REFRESH = {
  all: () => UI.refreshAll(), tracker: () => UI.refreshTracker(), actionbar: () => UI.refreshActionBar(),
  xp: () => UI.updateXP(), target: () => UI.updateTargetFrame(true), professions: () => UI.refreshProfessions(),
};

function strikeSound(src, tgt, outcome, style) {
  const p = G.player, mine = src === p || tgt === p;
  if (!mine && (!tgt || !near(tgt.pos, 45))) return;
  sfx('strike', { weapon: weaponOf(src), target: materialOf(tgt), outcome, style, pos: mine ? null : tgt.pos, vol: mine ? 1 : 0.7, contact: src && src.kind === 'mob' ? 0.2 : 0.15 });
}

function onHit(tgt, o) {
  if (tgt.def && tgt.def.dummy) {
    // training dummies wobble and shed straw
    if (tgt.model) flinch(tgt.model, 1);
    if (o.school === 'physical' && !o.dot) FX.burst(tgt.pos, 0xe8d8a0, 6, { y: 1.3, size: 0.15, speed: 3, life: 0.4, flash: false, gravity: 9 });
    return;
  }
  if (!tgt.model || o.dot) return;
  flinch(tgt.model, o.crit ? 1 : 0.6);
  if (o.school === 'physical' && near(tgt.pos, 60))
    FX.burst(tgt.pos, o.crit ? 0xffd070 : 0xfff0d0, o.crit ? 14 : 7, { y: tgt.model.height * 0.6, size: 0.16, speed: 4, life: 0.35, flash: false, gravity: 9 });
}

function onDeath(u) {
  if (near(u.pos, 70)) { const at = u.pos.clone(); setTimeout(() => FX.dust(at, 10, 1.0), 380); }
  // only for your own kills (or ones right next to you), not every bot kill across the map
  if (u.kind === 'mob' && (u.tapper === G.player || near(u.pos, 20))) {
    sfx('kill', { pos: u.pos });
    if (u.def.beast && u.def.model !== 'crab') sfx('yelp', { pos: u.pos, vol: 0.8 });
  }
}

/** Hook the view up to the simulation. Call before any unit is spawned. */
export function initView(scene) {
  V.scene = scene;
  on('spawn', onSpawn);
  on('despawn', (u) => { detach(u); UI.removeNameplate(u); });
  on('look', (u) => { detach(u); onSpawn(u); });
  on('hit', onHit);
  on('strike', strikeSound);
  on('death', onDeath);
  on('aggro', (m) => { if (near(m.pos, 40)) sfx('aggro', { kind: m.def.model === 'human' || m.def.model === 'goblin' ? 'humanoid' : m.def.model, pos: m.pos, vol: 0.9 }); });
  on('projectile', onProjectile);
  on('impact', onImpact);
  on('fx', (kind, o) => (FX_KINDS[kind] || COMBAT_FX[kind])?.(o));
  initCombatView(scene);
  on('swing', (u, kind, hitSomething) => { if (!hitSomething && near(u.pos, 40)) sfx('strike', { weapon: kind === 'spell' ? 'staff' : 'sword', target: 'flesh', outcome: 'miss', style: kind === 'overhead' ? 'heavy' : 'normal', pos: u === G.player ? null : u.pos, vol: u === G.player ? 0.9 : 0.6, contact: 0.15 }); });
  on('levelup', (u) => {
    if (u !== G.player) { if (near(u.pos, 80)) pillarEffect({ pos: u.pos, color: 0xffd84a, follow: u }); return; } // another player's
    UI.bigText(`Level ${u.level}!`, 'level');
    pillarEffect({ pos: u.pos, color: 0xffd84a, follow: u });
    sfx('levelup');
    UI.refreshActionBar(); UI.refreshAll();
  });
  on('celebrate', (sec) => celebrate(sec));
  on('sound', (name, opts) => sfx(name, opts));
  on('error', (msg) => { UI.errorText(msg); sfx('error'); });
  on('chat', (text, cls, q) => UI.chat(text, cls, q));
  on('float', (u, text, cls) => UI.floatText(u, text, cls));
  on('refresh', (what) => REFRESH[what]());
  on('castbar', (cast, reason) => { UI.castBar(cast, reason); if (!cast) stopCast(); });
  on('toast', (text) => UI.questToast(text));
  on('bigText', (text, cls) => UI.bigText(text, cls));
  on('deathScreen', (show) => { UI.showDeath(show); if (show) sfx('death'); });
  on('lootWindow', (m) => { if (m) UI.openLoot(m); else UI.closeLoot(); });
  on('bubble', (u, text) => UI.bubble(u, text));
  on('talk', (u, key, text, clip) => UI.talk(u, key, text, clip));
  on('openNpc', (u) => UI.openNpc(u));
  initCityView(scene);
}
