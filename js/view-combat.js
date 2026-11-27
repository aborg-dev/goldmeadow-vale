// What a fight looks like (the simulation's side is sim/combat.js and sim/mobai.js): enemy
// telegraphs (a circle that fills on the ground where something is about to land, a lane in front of a
// charger, a mark over the head of an attack you can't block), staggers, parries, blasts and blinks,
// and a little camera shake when you hit something.
import * as THREE from 'three';
import { G, dist2d } from './sim/game.js';
import { heightAt } from './sim/terrain.js';
import { on } from './sim/events.js';
import * as FX from './fx.js';
import { sfx } from './audio.js';

let scene = null;
const live = []; // { mesh, t0, dur, update(k), done }
const near = (pos, r) => G.player && dist2d(pos, G.player.pos) < r;
const flat = (geo, color, opacity = 0.5) => {
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 5; return m;
};
const groundY = (x, z, r = 0) => Math.max(heightAt(x, z), heightAt(x + r * 0.7, z), heightAt(x - r * 0.7, z), heightAt(x, z + r * 0.7), heightAt(x, z - r * 0.7)) + 0.07;
function add(mesh, dur, update) { scene.add(mesh); const e = { mesh, t0: G.t, dur, update }; live.push(e); return e; }

/** A circle on the ground that fills from the middle as the wind-up runs out. */
function fillCircle(getPos, radius, dur, color = 0xff3a1a) {
  const g = new THREE.Group();
  const edge = flat(new THREE.RingGeometry(radius * 0.93, radius, 48), color, 0.75), fill = flat(new THREE.CircleGeometry(radius, 48), color, 0.22);
  g.add(edge, fill);
  return add(g, dur, (k) => {
    const p = getPos(); g.position.set(p.x, groundY(p.x, p.z, radius), p.z);
    fill.scale.setScalar(Math.max(0.02, k)); fill.material.opacity = 0.16 + 0.22 * k;
    edge.material.opacity = 0.5 + 0.4 * Math.abs(Math.sin(k * Math.PI * (2 + k * 6)));
  });
}
/** A lane on the ground ahead of something about to charge or pounce. */
function lane(m, length, width, dur, color = 0xff6a1a, mv = null) {
  const geo = new THREE.PlaneGeometry(width, length); geo.translate(0, length / 2, 0);
  const mesh = flat(geo, color, 0.25);
  return add(mesh, dur, (k) => {
    mesh.position.set(m.pos.x, groundY(m.pos.x, m.pos.z) + 0.02, m.pos.z);
    const yaw = m.ai && m.ai.yaw != null && m.ai.move === mv ? m.ai.yaw : m.yaw; // along its aim (where it'll actually go)
    mesh.rotation.set(-Math.PI / 2, 0, yaw + Math.PI); // (lying flat, the plane's z-turn maps onto the world's yaw directly)
    mesh.material.opacity = 0.12 + 0.3 * k; mesh.scale.y = 0.3 + 0.7 * k;
  });
}
/** A mark over the head: red for an attack you can't block, amber for a heavy one. */
let markTex = null;
function headMark(m, dur, color) {
  if (!markTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    x.font = 'bold 54px Georgia'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 7; x.strokeStyle = '#000'; x.strokeText('!', 32, 34); x.fillStyle = '#fff'; x.fillText('!', 32, 34);
    markTex = new THREE.CanvasTexture(c);
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: markTex, color, depthTest: false, transparent: true }));
  s.renderOrder = 10;
  const h = (m.model?.height || 1.6) + 0.6;
  return add(s, dur, (k) => { s.position.set(m.pos.x, m.pos.y + h, m.pos.z); const z = 0.7 + 0.25 * Math.sin(k * 20); s.scale.set(z, z, 1); s.visible = !m.hidden && !m.dead; });
}

function onTelegraph(m, mv, at, spots, wu) {
  if (!scene || !near(m.pos, 70)) return;
  const dur = wu ?? mv.windup;
  if (mv.kind === 'ring') fillCircle(() => m.pos, mv.radius, dur, mv.school === 'fire' ? 0xff5a1a : 0xff3a1a);
  else if (mv.kind === 'ground') {
    if (spots) for (const p of spots) fillCircle(() => p, mv.radius, dur, 0xb84aff);
    else fillCircle(() => (m.ai && m.ai.phase === 'windup' ? m.ai.at : at), mv.radius, dur, mv.school === 'fire' ? 0xff5a1a : 0xc89a3a);
  } else if (mv.kind === 'charge' || mv.kind === 'lunge') lane(m, mv.dist, (m.radius || 0.6) * 2 + 0.6, dur, undefined, mv);
  if (mv.block === false || mv.guardBreak) headMark(m, dur, 0xff3a2a); // red: a shield won't stop it
  else if (mv.heavy) headMark(m, dur, 0xffb03a);
  if (mv.block === false || mv.heavy || mv.kind === 'charge') sfx('telegraph', { pos: m.pos, heavy: mv.heavy || mv.block === false, kind: m.def.model });
}

function onStagger(u, dur) {
  if (!scene || !near(u.pos, 60)) return;
  const g = new THREE.Group(), stars = [];
  for (let i = 0; i < 3; i++) { const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.0, 0.6) })); g.add(s); stars.push(s); }
  const h = (u.model?.height || 1.6) + 0.25;
  add(g, dur, (k) => {
    g.position.set(u.pos.x, u.pos.y + h, u.pos.z); g.visible = !u.dead && !u.hidden;
    stars.forEach((s, i) => { const a = G.t * 5 + i * 2.1; s.position.set(Math.cos(a) * 0.45, Math.sin(G.t * 7 + i) * 0.06, Math.sin(a) * 0.45); });
    if (u.dead) g.visible = false;
  });
  if (u === G.player) shake(0.25);
}
function onParry(tgt, m) {
  if (!scene || !near(tgt.pos, 60)) return;
  const at = tgt.pos.clone().lerp(m.pos, 0.5); at.y += 1.2;
  FX.burst(at, 0xfff0b0, 26, { y: 0, size: 0.22, speed: 9, life: 0.35, gravity: 6 });
  const flash = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.6, 1.6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  flash.position.copy(at);
  add(flash, 0.22, (k) => { flash.scale.setScalar(0.4 + k * 2.4); flash.material.opacity = 1 - k; });
  if (tgt === G.player) { shake(0.35); sfx('parry'); }
}

// ---- effects the simulation asks for (emit('fx', kind, o))
export const COMBAT_FX = {
  blink: ({ from, to }) => {
    for (const p of [from, to]) FX.burst(p.clone().setY(p.y + 1), 0xb89aff, 22, { y: 0, size: 0.2, speed: 4, life: 0.45, gravity: -1 });
  },
  blast: ({ pos, radius, color }) => {
    if (!near(pos, 90)) return;
    FX.burst(pos, color, Math.round(20 + radius * 10), { y: 0.3, size: 0.25 + radius * 0.06, speed: 4 + radius * 2.5, life: 0.5 });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    ball.position.copy(pos);
    add(ball, 0.35, (k) => { ball.scale.setScalar(0.3 + radius * k); ball.material.opacity = 0.7 * (1 - k); });
    sfx('impact', { school: 'fire', pos, big: radius > 2 });
    if (dist2d(pos, G.player.pos) < radius + 6) shake(0.15 + radius * 0.04);
  },
  erupt: ({ pos, radius, school }) => {
    if (!near(pos, 80)) return;
    const col = school === 'fire' ? 0xff6a1a : 0x9a8a6a;
    FX.burst(pos, col, Math.round(18 + radius * 12), { y: 0.2, size: 0.3, speed: 6, life: 0.6, gravity: 12 });
    // stone spikes (or flames) thrust up out of the ground
    const g = new THREE.Group(), n = Math.round(4 + radius * 2.5);
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2 + Math.random(), r = Math.sqrt(Math.random()) * radius * 0.9;
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.18 + Math.random() * 0.15, 1 + Math.random() * 0.9, 5), new THREE.MeshLambertMaterial({ color: school === 'fire' ? 0xff8a3a : 0x8a8070, emissive: school === 'fire' ? 0xaa3300 : 0x000000, flatShading: true }));
      sp.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); sp.rotation.set((Math.random() - 0.5) * 0.4, 0, (Math.random() - 0.5) * 0.4); g.add(sp);
    }
    g.position.set(pos.x, groundY(pos.x, pos.z) - 1, pos.z);
    add(g, 0.9, (k) => { g.position.y = groundY(pos.x, pos.z) - 1 + Math.min(1, k * 6) * 1.1 - Math.max(0, k - 0.6) * 3; });
    if (dist2d(pos, G.player.pos) < radius + 8) shake(0.2);
  },
  mark: ({ pos, radius, dur, color }) => { if (near(pos, 90)) fillCircle(() => pos, radius, dur, color); },
  cone: ({ pos, yaw, reach, arc, color }) => {
    const n = 40;
    for (let i = 0; i < n; i++) {
      const a = yaw + (Math.random() - 0.5) * arc * Math.PI / 180, d = Math.random() * reach;
      FX.burst(new THREE.Vector3(pos.x + Math.sin(a) * d, pos.y + 1, pos.z + Math.cos(a) * d), color, 2, { y: 0, size: 0.35, speed: 2, life: 0.5, gravity: -2 });
    }
  },
  smoke: ({ pos }) => { for (let i = 0; i < 8; i++) FX.smokePuff(pos.x + (Math.random() - 0.5) * 2, pos.y + 0.5 + Math.random(), pos.z + (Math.random() - 0.5) * 2, 2.2, 0x6a6470, 0.55); },
};

// ---- camera shake (main.js adds it to the camera)
let shakeK = 0;
export function shake(k) { shakeK = Math.min(0.6, Math.max(shakeK, k)); }
const _s = new THREE.Vector3();
export function shakeOffset(dt) {
  shakeK = Math.max(0, shakeK - dt * 2.2);
  if (shakeK <= 0) return _s.set(0, 0, 0);
  const a = shakeK * shakeK * 0.35;
  return _s.set((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, (Math.random() - 0.5) * a);
}

export function initCombatView(sc) {
  scene = sc;
  on('telegraph', onTelegraph);
  on('stagger', onStagger);
  on('parry', onParry);
  on('hitstop', (k) => shake(k * 3));
  on('hit', (tgt, o) => { if (tgt === G.player && o.amount > tgt.maxHp * 0.08) shake(Math.min(0.4, o.amount / tgt.maxHp * 2)); });
}
export function updateCombatView() {
  for (let i = live.length - 1; i >= 0; i--) {
    const e = live[i], k = Math.min(1, (G.t - e.t0) / e.dur);
    e.update?.(k);
    if (k >= 1) { scene.remove(e.mesh); e.mesh.traverse?.((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); live.splice(i, 1); }
  }
}
