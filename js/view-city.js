// The decorative life of Valcrest, drawn only by the browser: the founder's statue, pigeons that
// scatter when you walk through them, the fountain's spray, cathedral bells and fireworks.
import * as THREE from 'three';
import { CITY, cp, cd } from './sim/data.js';
import { heightAt } from './sim/terrain.js';
import { G } from './sim/game.js';
import { makeHumanoid } from './models.js';
import * as FX from './fx.js';
import { sfx } from './audio.js';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const pigeons = [];
let scene, bellAt = 0;
const citizens = () => G.citizens;

export function initCityView(sc) {
  scene = sc;
  // the founder's statue atop the fountain: a stone hero raising a sword
  {
    const st = makeHumanoid({ skin: 0xb8b2a4, shirt: 0xa8a294, pants: 0x9a9486, hair: 0xa8a294, boots: 0x9a9486, cape: 0xa09a8c, shoulders: 0xb0aa9c, beard: 0xa8a294, weapon: 'sword', scale: 1.75 });
    const [fx, fz] = cd('plaza', 0, 0);
    st.group.position.set(fx, heightAt(fx, fz) + 3.8, fz); st.group.rotation.y = 0;
    st.arms[1].root.rotation.set(-2.9, 0, 0.15); st.arms[1].joint.rotation.x = -0.2;
    st.arms[0].root.rotation.set(-0.3, 0, -0.25); st.arms[0].joint.rotation.x = -0.9;
    st.legs[0].root.rotation.x = -0.25; st.legs[1].root.rotation.x = 0.15; st.legs[0].joint.rotation.x = 0.3;
    st.head.rotation.x = -0.15; if (st.cape) st.cape.rotation.x = 0.25;
    scene.add(st.group);
  }
  // pigeons pecking around the plaza
  const geo = new THREE.BoxGeometry(0.26, 0.2, 0.36), mat = new THREE.MeshLambertMaterial({ color: 0x8a8a98 }), head = new THREE.BoxGeometry(0.14, 0.14, 0.14), hm = new THREE.MeshLambertMaterial({ color: 0x5a6a7a });
  for (let i = 0; i < 14; i++) {
    const g = new THREE.Group(); const b = new THREE.Mesh(geo, mat); b.position.y = 0.15; g.add(b);
    const h = new THREE.Mesh(head, hm); h.position.set(0, 0.3, 0.18); g.add(h);
    const wings = [-1, 1].map(s => { const w = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.04, 0.22), mat); w.position.set(s * 0.18, 0.2, 0); g.add(w); return w; });
    const a = Math.random() * 6.28, r = rand(6, 9.5);
    const [px, pz] = cd('plaza', 0, 0), home = { x: px + Math.cos(a) * r, z: pz + Math.sin(a) * r };
    g.position.set(home.x, heightAt(home.x, home.z), home.z); scene.add(g);
    pigeons.push({ g, head: h, wings, home, state: 'peck', t: rand(0, 3), vel: new THREE.Vector3(), alt: 0 });
  }
}

function updatePigeons(dt) {
  const p = G.player;
  for (const b of pigeons) {
    const d = Math.hypot(p.pos.x - b.g.position.x, p.pos.z - b.g.position.z);
    const kidNear = citizens().some(c => c.role === 'kid' && Math.hypot(c.pos.x - b.g.position.x, c.pos.z - b.g.position.z) < 1.6);
    if (b.state === 'peck') {
      b.t -= dt;
      b.head.position.y = 0.3 - Math.max(0, Math.sin(G.t * 9 + b.home.x)) * 0.12;
      if (b.t < 0) { b.t = rand(1, 4); b.g.rotation.y = rand(0, 6.28); }
      if ((d < 3.5 && Math.abs(p.pos.y - b.g.position.y) < 3) || kidNear) {
        b.state = 'fly'; b.t = rand(6, 12); const a = Math.atan2(b.g.position.x - p.pos.x, b.g.position.z - p.pos.z) + rand(-0.6, 0.6);
        b.vel.set(Math.sin(a) * rand(6, 9), rand(4, 6), Math.cos(a) * rand(6, 9)); b.g.rotation.y = a;
        if (Math.random() < 0.3) sfx('flutter', { pos: b.g.position });
      }
    } else if (b.state === 'fly') {
      b.t -= dt;
      b.g.position.addScaledVector(b.vel, dt); b.vel.y = Math.max(-1, b.vel.y - dt * 1.5);
      b.wings.forEach((w, i) => { w.rotation.z = Math.sin(G.t * 30) * 0.9 * (i ? -1 : 1); });
      if (b.t < 0) b.state = 'return';
    } else {
      const ty = heightAt(b.home.x, b.home.z);
      const dx = b.home.x - b.g.position.x, dz = b.home.z - b.g.position.z, dy = ty - b.g.position.y, dd = Math.hypot(dx, dy, dz);
      b.wings.forEach((w, i) => { w.rotation.z = Math.sin(G.t * 26) * 0.8 * (i ? -1 : 1); });
      if (dd < 0.3) { b.state = 'peck'; b.g.position.y = ty; b.wings.forEach(w => w.rotation.z = 0); continue; }
      const s = Math.min(dd, 8 * dt); b.g.position.x += dx / dd * s; b.g.position.y += dy / dd * s; b.g.position.z += dz / dd * s;
      b.g.rotation.y = Math.atan2(dx, dz);
    }
  }
}

let fwUntil = 0, fwNext = 0;
/** A short fireworks show over the keep (Champion of Valcrest). */
export function celebrate(sec = 25) { fwUntil = G.t + sec; fwNext = G.t + 0.5; }

export function updateCityView(dt) {
  const p = G.player;
  const dCity = Math.hypot(p.pos.x - CITY.x, p.pos.z - CITY.z);
  const active = dCity < CITY.r + 70;
  for (const b of pigeons) b.g.visible = active;
  if (active) updatePigeons(dt);
  // cathedral bells every couple of minutes
  if (G.t > bellAt) { bellAt = G.t + rand(110, 160); if (dCity < 320) { const [bx, bz] = cd('cathedral', 30, 0); sfx('bells', { pos: { x: bx, z: bz }, range: 360, vol: 1.2 }); } }
  // fountain spray
  if (active && dCity < 80) {
    const [fx, fz] = cd('plaza', 0, 0), y = heightAt(fx, fz) + 3.9;
    for (let i = 0; i < 3; i++) { const a = Math.random() * 6.28; FX.droplet(fx, y, fz, Math.cos(a) * rand(1.2, 1.8), rand(2.2, 3.2), Math.sin(a) * rand(1.2, 1.8)); }
  }
  // fireworks
  if (G.t < fwUntil && G.t > fwNext) {
    fwNext = G.t + rand(0.35, 1.0);
    const [kx, kz] = cd('keep', rand(-30, 30), rand(-60, -10)); // over the keep
    const pos = new THREE.Vector3(kx, heightAt(kx, kz) + rand(20, 32), kz);
    const col = pick([0xff4a4a, 0x4aa8ff, 0xffd84a, 0x8aff6a, 0xff6ad8, 0xffffff]);
    FX.burst(pos, col, 70, { y: 0, speed: 11, size: 0.5, life: 1.4, gravity: 3, up: 0 });
    sfx('firework', { pos, range: 250, vol: dCity < 120 ? 1 : 0.5 });
  }
}
