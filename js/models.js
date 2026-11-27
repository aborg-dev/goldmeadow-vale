// Procedural low-poly character models with jointed limbs (hips/knees, shoulders/elbows) and
// procedural animation: walk/run cycles, idle breathing, attack swings, casting, flinches, death falls.
import * as THREE from 'three';
import { texturize } from './pixtex.js';

const matCache = new Map();
function M(color, extra) {
  const key = color + (extra ? JSON.stringify(extra) : '');
  if (!matCache.has(key)) matCache.set(key, texturize(new THREE.MeshLambertMaterial({ color, flatShading: true, ...(extra || {}) }), 'fabric', 'local'));
  return matCache.get(key);
}
const BOX = new THREE.BoxGeometry(1, 1, 1);
function bx(sx, sy, sz, color, x = 0, y = 0, z = 0, extra) {
  const m = new THREE.Mesh(BOX, M(color, extra));
  m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.castShadow = true; return m;
}
function pivot(x, y, z) { const g = new THREE.Group(); g.position.set(x, y, z); return g; }
const shade = (c, k) => new THREE.Color(c).multiplyScalar(k).getHex();
const lerp = (a, b, k) => a + (b - a) * k;
const damp = (cur, target, rate, dt) => cur + (target - cur) * Math.min(1, rate * dt);
const ease = (x) => x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x);
function bounce(x) {
  if (x >= 1) return 1;
  const n = 7.5625, d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
  return n * (x -= 2.625 / d) * x + 0.984375;
}

// Hand-held weapons. Each is built in "grip space": the fist is at the origin and the forearm runs
// along -y, so the weapon must be held ACROSS that axis, never along it (or it pokes through the arm).
//  - Blades/hafts point forward-and-down at rest; an attack swings them up over the shoulder and down.
//  - A staff stands upright beside the caster, gripped a little below its middle.
const GRIP_BLADE = -1.15, GRIP_STAFF = 1.05;
function makeWeapon(type) {
  const w = new THREE.Group();
  if (type === 'sword') {
    w.add(bx(0.1, 1.15, 0.035, 0xd8dee4, 0, -0.78, 0, { emissive: 0x15181c }));
    w.add(bx(0.03, 1.0, 0.045, 0x9aa4ae, 0, -0.75, 0));
    w.add(bx(0.44, 0.07, 0.11, 0xb08a3a, 0, -0.16, 0));
    w.add(bx(0.07, 0.26, 0.07, 0x4a2a1a, 0, 0.02, 0));
    w.add(bx(0.11, 0.11, 0.11, 0xb08a3a, 0, 0.17, 0));
    w.rotation.x = GRIP_BLADE;
  } else if (type === 'staff') {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 2.2, 6), M(0x6a4a2a)); s.castShadow = true; s.position.y = 0.25;
    w.add(s);
    for (const a of [0, 2.1, 4.2]) { const p = bx(0.04, 0.32, 0.04, 0x8a6a3a, Math.cos(a) * 0.09, 1.3, Math.sin(a) * 0.09); p.rotation.z = Math.cos(a) * 0.4; p.rotation.x = -Math.sin(a) * 0.4; w.add(p); }
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9ad0ff).multiplyScalar(2.2) }));
    orb.position.y = 1.45; w.add(orb); w.userData.orb = orb;
    const halo = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 1), new THREE.MeshBasicMaterial({ color: 0x9ad0ff, transparent: true, opacity: 0.25, depthWrite: false }));
    orb.add(halo);
    w.rotation.x = GRIP_STAFF;
  } else if (type === 'club') {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.05, 1.0, 6), M(0x5a3a1a)); s.position.y = -0.45; s.castShadow = true; w.add(s);
    for (let i = 0; i < 3; i++) w.add(bx(0.05, 0.05, 0.12, 0x888888, Math.cos(i * 2) * 0.11, -0.7 - i * 0.08, Math.sin(i * 2) * 0.11));
    w.rotation.x = GRIP_BLADE;
  } else if (type === 'dagger') {
    w.add(bx(0.07, 0.55, 0.03, 0xc8d0d6, 0, -0.38, 0, { emissive: 0x111418 })); w.add(bx(0.24, 0.05, 0.08, 0x333333, 0, -0.1, 0));
    w.add(bx(0.06, 0.16, 0.06, 0x3a2a1a, 0, 0.03, 0));
    w.rotation.x = GRIP_BLADE;
  } else if (type === 'pick') {
    // head lies in the swing plane (along z), points on both sides of the haft
    w.add(bx(0.06, 1.0, 0.06, 0x6a4a2a, 0, -0.35, 0)); w.add(bx(0.08, 0.08, 0.75, 0x777777, 0, -0.82, 0));
    w.add(bx(0.12, 0.12, 0.12, 0x555555, 0, -0.82, 0));
    w.rotation.x = GRIP_BLADE;
  } else if (type === 'axe') {
    // the cutting edge faces -z, which is the direction of the downward chop
    w.add(bx(0.08, 1.3, 0.08, 0x5a3a1a, 0, -0.5, 0)); w.add(bx(0.06, 0.55, 0.6, 0x8a7a6a, 0, -1.0, -0.25)); w.add(bx(0.07, 0.6, 0.06, 0xc8c8c8, 0, -1.0, -0.56));
    w.rotation.x = GRIP_BLADE;
  } else if (type === 'hammer') {
    w.add(bx(0.07, 0.8, 0.07, 0x5a3a1a, 0, -0.3, 0)); w.add(bx(0.22, 0.22, 0.4, 0x555555, 0, -0.72, 0));
    w.rotation.x = GRIP_BLADE;
  }
  return w;
}

// Limb with two segments: returns { root, joint, end } where `end` sits at the tip of the lower segment.
function limb(x, y, z, upLen, loLen, w, d, upColor, loColor, endColor, endSize) {
  const root = pivot(x, y, z);
  root.add(bx(w, upLen + 0.04, d, upColor, 0, -upLen / 2, 0));
  const joint = pivot(0, -upLen, 0); root.add(joint);
  joint.add(bx(w * 0.92, loLen, d * 0.92, loColor, 0, -loLen / 2, 0));
  const end = pivot(0, -loLen, 0); joint.add(end);
  if (endColor !== undefined) end.add(bx(endSize[0], endSize[1], endSize[2], endColor, 0, endSize[3] || 0, endSize[4] || 0));
  return { root, joint, end };
}

export function makeHumanoid(o = {}) {
  const gob = !!o.goblin;
  const skin = o.skin ?? 0xe0b08a, shirt = o.shirt ?? 0x6a6a6a, pants = o.pants ?? 0x443322, boot = o.boots ?? 0x3a2a1a;
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const hipY = gob ? 0.7 : 1.0, legLen = hipY;
  const thigh = legLen * 0.5, shin = legLen * 0.42;
  // legs (hip -> knee -> foot)
  const legs = [];
  for (const s of [-1, 1]) {
    const L = limb(s * 0.2, hipY, 0, thigh, shin, 0.27, 0.28, pants, shade(pants, 0.9));
    L.end.add(bx(0.3, legLen - thigh - shin + 0.06, 0.4, boot, 0, -(legLen - thigh - shin) / 2 + 0.02, 0.06));
    L.joint.add(bx(0.29, 0.12, 0.3, boot, 0, -shin + 0.06, 0)); // boot cuff
    body.add(L.root); legs.push(L);
  }
  if (o.robe) {
    // robe skirt hangs from the hips; split in two so legs can move
    for (const L of legs) L.root.add(bx(0.4, legLen * 0.55, 0.5, o.robe, 0, -legLen * 0.25, 0));
  }
  // torso (spine pivot at the hips)
  const torsoH = gob ? 0.7 : 0.9, torsoW = gob ? 0.7 : 0.8;
  const torso = pivot(0, hipY, 0); body.add(torso);
  torso.add(bx(torsoW * 0.94, torsoH * 0.55, 0.43, shirt, 0, torsoH * 0.28, 0));            // waist
  torso.add(bx(torsoW, torsoH * 0.5, 0.47, shirt, 0, torsoH * 0.72, 0.01));                // chest
  torso.add(bx(torsoW + 0.05, 0.12, 0.5, 0x3a2a1a, 0, 0.08, 0));                           // belt
  torso.add(bx(0.13, 0.1, 0.05, 0xc0a040, 0, 0.08, 0.26));                                  // buckle
  if (o.robe) torso.add(bx(0.14, torsoH * 0.9, 0.04, shade(o.robe, 1.3), 0, torsoH * 0.5, 0.245));
  const shY = torsoH - 0.08;
  const armLen = gob ? 0.75 : 0.85, upArm = armLen * 0.5, foreArm = armLen * 0.42;
  const arms = [];
  for (const s of [-1, 1]) {
    const A = limb(s * (torsoW / 2 + 0.13), shY, 0, upArm, foreArm, 0.22, 0.24, shirt, shade(shirt, 0.92), skin, [0.19, 0.2, 0.2, -0.06, 0]);
    torso.add(A.root); arms.push(A);
    if (o.shoulders) A.root.add(bx(0.38, 0.22, 0.42, o.shoulders, 0, 0.04, 0));
    if (o.gloves) A.joint.add(bx(0.25, 0.16, 0.27, o.gloves, 0, -foreArm + 0.06, 0));
  }
  const head = pivot(0, shY + 0.13, 0); torso.add(head);
  const hs = gob ? 0.55 : 0.5;
  head.add(bx(0.2, 0.14, 0.2, skin, 0, 0.0, 0)); // neck
  const hc = hs / 2 + 0.1;
  head.add(bx(hs, hs, hs, skin, 0, hc, 0));
  // face: eyes, brows, nose
  head.add(bx(0.085, 0.085, 0.02, 0xffffff, -0.11, hc + 0.04, hs / 2 + 0.004));
  head.add(bx(0.085, 0.085, 0.02, 0xffffff, 0.11, hc + 0.04, hs / 2 + 0.004));
  const eyeL = bx(0.05, 0.06, 0.02, 0x1a120a, -0.11, hc + 0.035, hs / 2 + 0.012), eyeR = bx(0.05, 0.06, 0.02, 0x1a120a, 0.11, hc + 0.035, hs / 2 + 0.012);
  head.add(eyeL, eyeR);
  const brow = o.hair ?? shade(skin, 0.6);
  head.add(bx(0.12, 0.035, 0.03, brow, -0.11, hc + 0.11, hs / 2 + 0.01)); head.add(bx(0.12, 0.035, 0.03, brow, 0.11, hc + 0.11, hs / 2 + 0.01));
  head.add(bx(0.07, 0.1, 0.06, shade(skin, 0.92), 0, hc - 0.03, hs / 2 + 0.03));
  head.add(bx(0.14, 0.025, 0.02, shade(skin, 0.6), 0, hc - 0.13, hs / 2 + 0.005));
  if (gob) {
    for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.45, 4), M(skin)); e.rotation.z = -s * Math.PI / 2.4; e.position.set(s * 0.42, hc + 0.06, 0); head.add(e); }
    head.add(bx(0.12, 0.2, 0.2, skin, 0, hc - 0.04, hs / 2 + 0.08));
  }
  if (o.hair) { head.add(bx(hs + 0.06, 0.16, hs + 0.06, o.hair, 0, hc + hs / 2, -0.02)); head.add(bx(hs + 0.06, hs * 0.7, 0.12, o.hair, 0, hc + 0.05, -hs / 2 - 0.02)); for (const s of [-1, 1]) head.add(bx(0.06, hs * 0.5, hs * 0.8, o.hair, s * (hs / 2 + 0.02), hc + 0.08, -0.04)); }
  if (o.beard) { head.add(bx(hs * 0.9, 0.2, 0.12, o.beard, 0, hc - 0.17, hs / 2 + 0.03)); head.add(bx(hs * 0.5, 0.14, 0.1, o.beard, 0, hc - 0.3, hs / 2 + 0.02)); }
  if (o.mask) head.add(bx(hs + 0.04, 0.2, hs + 0.04, o.mask, 0, hc + 0.03, 0));
  if (o.helm) { head.add(bx(hs + 0.1, 0.24, hs + 0.1, o.helm, 0, hc + hs / 2 - 0.02, 0)); head.add(bx(0.08, 0.3, 0.08, o.helm, 0, hc + hs / 2 + 0.18, 0)); head.add(bx(0.06, 0.2, 0.06, o.helm, 0, hc + 0.02, hs / 2 + 0.05)); }
  if (o.hat) { const h = new THREE.Mesh(new THREE.ConeGeometry(gob ? 0.4 : 0.42, gob ? 0.7 : 0.55, 8), M(o.hat)); h.position.y = hc + hs / 2 + (gob ? 0.32 : 0.25); h.rotation.x = -0.12; h.castShadow = true; head.add(h); head.add(bx(0.95, 0.05, 0.95, o.hat, 0, hc + hs / 2 + 0.01, 0)); }
  let cape = null;
  if (o.cape) {
    cape = pivot(0, torsoH - 0.05, -0.26); torso.add(cape);
    const ch = torsoH + legLen * 0.7;
    cape.add(bx(torsoW - 0.05, ch, 0.05, o.cape, 0, -ch / 2, 0));
  }
  let weapon = null;
  const handR = arms[1].end, handL = arms[0].end;
  if (o.weapon) { weapon = makeWeapon(o.weapon); weapon.position.y -= 0.06; handR.add(weapon); }
  let shield = null;
  if (o.shield) {
    // a round wooden shield with a rim and a boss, strapped to the left forearm
    shield = new THREE.Group();
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 12), M(typeof o.shield === 'number' ? o.shield : 0x6a4a2a));
    face.rotation.x = Math.PI / 2; face.castShadow = true; shield.add(face);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.035, 5, 14), M(0x6a6a72)); shield.add(rim);
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), M(0x9a9aa2)); boss.rotation.x = Math.PI / 2; boss.position.z = 0.03; shield.add(boss);
    shield.position.set(-0.05, 0.12, 0.12); shield.rotation.y = 0; arms[0].joint.add(shield);
  }
  const s = o.scale ?? 1; g.scale.setScalar(s);
  return {
    kind: 'humanoid', group: g, body, torso, head, legs, arms, cape, weapon, shield, handL, handR, eyes: [eyeL, eyeR],
    legL: legs[0].root, legR: legs[1].root, armL: arms[0].root, armR: arms[1].root,
    height: (hipY + shY + 0.7) * s, hipY, phase: 0, deadT: 0, hurt: 0, blinkT: Math.random() * 4, look: 0, lookT: 0, caster: o.weapon === 'staff',
  };
}

export function makeQuadruped(type, color, scale = 1) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  if (type === 'rat') return makeRat(color, scale);
  const boar = type === 'boar';
  const legH = boar ? 0.5 : 0.7, bodyY = legH + (boar ? 0.45 : 0.3);
  const dark = shade(color, 0.7), light = shade(color, 1.25);
  const trunk = pivot(0, bodyY, 0); body.add(trunk);
  trunk.add(bx(boar ? 0.95 : 0.6, boar ? 0.85 : 0.55, boar ? 1.5 : 1.5, color, 0, 0, 0));
  trunk.add(bx(boar ? 0.8 : 0.5, 0.1, boar ? 1.2 : 1.2, shade(color, 0.85), 0, boar ? -0.43 : -0.28, 0));
  if (!boar) { trunk.add(bx(0.68, 0.64, 0.62, light, 0, 0.05, 0.45)); trunk.add(bx(0.4, 0.25, 0.5, light, 0, -0.32, 0.5)); } // ruff
  else { trunk.add(bx(0.2, 0.25, 1.2, dark, 0, 0.5, 0)); for (let i = 0; i < 4; i++) trunk.add(bx(0.08, 0.18, 0.08, dark, 0, 0.66, -0.45 + i * 0.3)); }
  const neck = pivot(0, boar ? 0.05 : 0.2, 0.8); trunk.add(neck);
  const head = pivot(0, 0, 0.05); neck.add(head);
  head.add(bx(boar ? 0.6 : 0.42, boar ? 0.55 : 0.42, 0.45, color, 0, 0, 0.15));
  const snout = bx(boar ? 0.38 : 0.22, boar ? 0.3 : 0.18, 0.38, boar ? 0xb07a6a : dark, 0, boar ? -0.1 : -0.04, 0.5); head.add(snout);
  head.add(bx(0.09, 0.07, 0.05, 0x111111, 0, boar ? -0.05 : 0.04, 0.69)); // nose
  const jaw = pivot(0, boar ? -0.22 : -0.13, 0.3); head.add(jaw);
  jaw.add(bx(boar ? 0.32 : 0.2, 0.08, 0.36, dark, 0, -0.02, 0.18));
  if (!boar) for (const s of [-1, 1]) jaw.add(bx(0.03, 0.07, 0.03, 0xffffff, s * 0.07, 0.04, 0.33));
  for (const s of [-1, 1]) {
    head.add(bx(0.08, 0.08, 0.02, 0xffd040, s * 0.14, 0.1, 0.376));
    head.add(bx(0.04, 0.07, 0.02, 0x111111, s * 0.14, 0.1, 0.388));
  }
  if (boar) { for (const s of [-1, 1]) { const t = bx(0.06, 0.24, 0.06, 0xeeeedd, s * 0.17, 0.05, 0.62); t.rotation.x = -0.4; head.add(t); } }
  const ears = [];
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.ConeGeometry(0.08, boar ? 0.18 : 0.26, 4), M(dark)); e.position.set(s * 0.14, boar ? 0.33 : 0.3, 0.05); e.castShadow = true; head.add(e); ears.push(e); }
  // legs: shoulder/hip -> knee/hock -> paw
  const legs = [];
  for (const [x, z, front] of [[-0.22, 0.55, true], [0.22, 0.55, true], [-0.22, -0.55, false], [0.22, -0.55, false]]) {
    const up = legH * 0.55, lo = legH * 0.45;
    const L = limb(x * (boar ? 1.4 : 1), legH + 0.05, z, up, lo, front ? 0.17 : 0.19, front ? 0.18 : 0.22, color, dark, shade(dark, 0.7), [0.18, 0.08, 0.22, 0.02, 0.03]);
    L.front = front; body.add(L.root); legs.push(L);
  }
  const tail = pivot(0, 0.15, -0.75); trunk.add(tail);
  tail.add(bx(0.12, 0.12, boar ? 0.2 : 0.35, boar ? dark : color, 0, 0, -0.15));
  const tail2 = pivot(0, 0, -0.32); tail.add(tail2); if (!boar) tail2.add(bx(0.14, 0.14, 0.4, light, 0, 0, -0.18));
  tail.rotation.x = boar ? 0 : 0.5;
  g.scale.setScalar(scale);
  return { kind: 'quad', group: g, body, trunk, neck, head, jaw, ears, legs, tail, tail2, boar, height: (bodyY + 0.6) * scale, bodyY, phase: 0, deadT: 0, hurt: 0, look: 0, lookT: 0 };
}

function makeRat(color, scale = 1) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const legH = 0.28, bodyY = legH + 0.18, dark = shade(color, 0.75), pink = 0xd89a9a;
  const trunk = pivot(0, bodyY, 0); body.add(trunk);
  trunk.add(bx(0.42, 0.36, 0.85, color, 0, 0, 0)); trunk.add(bx(0.36, 0.3, 0.3, color, 0, 0.02, -0.5));
  const neck = pivot(0, 0.04, 0.42); trunk.add(neck);
  const head = pivot(0, 0, 0); neck.add(head);
  head.add(bx(0.3, 0.26, 0.3, color, 0, 0, 0.12));
  head.add(bx(0.16, 0.14, 0.26, color, 0, -0.04, 0.36));
  head.add(bx(0.07, 0.06, 0.04, pink, 0, -0.03, 0.5));
  const jaw = pivot(0, -0.1, 0.25); head.add(jaw); jaw.add(bx(0.12, 0.05, 0.2, dark, 0, 0, 0.1));
  jaw.add(bx(0.06, 0.06, 0.03, 0xffffee, 0, 0.03, 0.2));
  for (const s of [-1, 1]) { head.add(bx(0.05, 0.05, 0.02, 0x111111, s * 0.09, 0.06, 0.27)); }
  const ears = [];
  for (const s of [-1, 1]) { const e = bx(0.14, 0.14, 0.04, pink, s * 0.12, 0.17, 0.06); head.add(e); ears.push(e); }
  const legs = [];
  for (const [x, z, front] of [[-0.15, 0.3, true], [0.15, 0.3, true], [-0.15, -0.3, false], [0.15, -0.3, false]]) {
    const L = limb(x, legH + 0.03, z, legH * 0.55, legH * 0.45, 0.09, 0.1, color, dark, pink, [0.1, 0.04, 0.14, 0.01, 0.03]);
    L.front = front; body.add(L.root); legs.push(L);
  }
  const tail = pivot(0, -0.05, -0.62); trunk.add(tail);
  tail.add(bx(0.06, 0.06, 0.5, pink, 0, 0, -0.25));
  const tail2 = pivot(0, 0, -0.5); tail.add(tail2); tail2.add(bx(0.05, 0.05, 0.5, pink, 0, 0, -0.25));
  tail.rotation.x = 0.15;
  g.scale.setScalar(scale);
  return { kind: 'quad', group: g, body, trunk, neck, head, jaw, ears, legs, tail, tail2, boar: false, rat: true, height: (bodyY + 0.4) * scale, bodyY, phase: 0, deadT: 0, hurt: 0, look: 0, lookT: 0 };
}

export function makeDummy() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const pole = pivot(0, 0, 0); body.add(pole);
  pole.add(bx(0.18, 1.0, 0.18, 0x5a3e26, 0, 0.5, 0));
  const sway = pivot(0, 0.9, 0); body.add(sway);
  const straw = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 1.0, 8), M(0xd8b860)); straw.position.y = 0.5; straw.castShadow = true; sway.add(straw);
  sway.add(bx(0.8, 0.08, 0.08, 0x5a3e26, 0, 0.8, 0));
  for (const s of [-1, 1]) sway.add(bx(0.22, 0.5, 0.22, 0xc8a850, s * 0.48, 0.62, 0));
  for (const y of [0.15, 0.85]) sway.add(bx(0.86, 0.06, 0.86, 0x8a6a3a, 0, y, 0));
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 0), M(0xc8b080)); head.position.y = 1.32; head.castShadow = true; sway.add(head);
  sway.add(bx(0.24, 0.24, 0.02, 0xa02a2a, 0, 0.55, 0.42)); // target patch
  body.add(bx(0.9, 0.1, 0.9, 0x5a3e26, 0, 0.05, 0));
  return { kind: 'dummy', group: g, body, sway, height: 2.4, phase: 0, deadT: 0, hurt: 0 };
}

export function makeCrab(color, scale = 1) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.8, 9, 6), M(color)); shell.scale.set(1.2, 0.5, 0.95); shell.position.y = 0.7; shell.castShadow = true; body.add(shell);
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.55, 7, 4), M(shade(color, 1.2))); top.scale.set(1.2, 0.45, 0.9); top.position.y = 0.88; body.add(top);
  const legs = [];
  for (let i = 0; i < 6; i++) {
    const s = i < 3 ? -1 : 1, k = i % 3;
    const L = pivot(s * 0.75, 0.6, -0.35 + k * 0.35);
    const a = bx(0.5, 0.1, 0.1, 0xd8a060, s * 0.22, 0.05, 0); a.rotation.z = s * 0.4; L.add(a);
    const kn = pivot(s * 0.45, 0.15, 0); L.add(kn);
    const b = bx(0.55, 0.08, 0.08, 0xc89050, s * 0.22, -0.2, 0); b.rotation.z = s * -0.9; kn.add(b);
    body.add(L); legs.push(L);
  }
  const claws = [];
  for (const s of [-1, 1]) {
    const C = pivot(s * 0.55, 0.75, 0.6);
    C.add(bx(0.18, 0.18, 0.6, color, 0, 0, 0.3)); C.add(bx(0.4, 0.3, 0.5, 0xd8703a, 0, 0, 0.75));
    const pin = pivot(0, 0.1, 0.95); pin.add(bx(0.36, 0.12, 0.4, 0xe08048, 0, 0, 0.18)); C.add(pin); C.userData.pin = pin;
    C.rotation.y = s * -0.4; body.add(C); claws.push(C);
  }
  for (const s of [-1, 1]) { body.add(bx(0.06, 0.3, 0.06, 0x222222, s * 0.25, 1.05, 0.5)); body.add(bx(0.12, 0.12, 0.12, 0x111111, s * 0.25, 1.22, 0.5)); }
  g.scale.setScalar(scale);
  return { kind: 'crab', group: g, body, legs, claws, height: 1.4 * scale, phase: 0, deadT: 0, hurt: 0 };
}

/** Call when a unit takes a hit so its model flinches. */
export function flinch(m, k = 1) { if (m) m.hurt = Math.min(1, (m.hurt || 0) + k); }

// state: { speed (signed), attack (0..1 or -1), cast (bool), dead (bool), sit (bool), air (bool), swim (bool) }
export function animateModel(m, dt, st, t) {
  if (st.dead) { m.deadT += dt; animateDeath(m, dt); return; }
  if (m.deadT) { m.deadT = 0; m.body.rotation.set(0, 0, 0); m.body.position.set(0, 0, 0); }
  m.body.rotation.z = damp(m.body.rotation.z, 0, 10, dt); m.body.rotation.x = damp(m.body.rotation.x, 0, 10, dt);
  m.hurt = Math.max(0, (m.hurt || 0) - dt * 4);
  const sp = Math.abs(st.speed || 0);
  const moving = sp > 0.1;
  if (moving) m.phase += dt * (2.6 + sp * 1.05) * Math.sign(st.speed || 1);
  else m.phase = damp(m.phase, Math.round(m.phase / Math.PI) * Math.PI, 6, dt);
  m.gait = damp(m.gait || 0, moving ? Math.min(1, sp / 6) : 0, 8, dt); // 0 idle .. 1 full run
  m.moveK = damp(m.moveK || 0, moving ? 1 : 0, 8, dt);
  if (m.kind === 'dummy') { m.sway.rotation.x = Math.sin(t * 16) * m.hurt * 0.3; m.sway.rotation.z = Math.cos(t * 13) * m.hurt * 0.15; return; }
  if (m.kind === 'humanoid') animHumanoid(m, dt, st, t, sp);
  else if (m.kind === 'quad') animQuad(m, dt, st, t, sp);
  else if (m.kind === 'crab') animCrab(m, dt, st, t, sp);
}

function animDeathPose(m, k) {
  if (m.kind === 'humanoid') {
    m.body.rotation.x = -Math.PI / 2 * bounce(k);
    m.body.position.y = lerp(0, 0.22, ease(k));
    m.torso.rotation.set(0.15 * k, 0, 0);
    m.head.rotation.set(0.35 * k, 0.4 * k, 0);
    m.arms[0].root.rotation.set(-2.6 * ease(k), 0, -0.4 * k); m.arms[1].root.rotation.set(-2.4 * ease(k), 0, 0.5 * k);
    m.arms[0].joint.rotation.x = -0.3 * k; m.arms[1].joint.rotation.x = -0.5 * k;
    m.legs[0].root.rotation.x = -0.15 * k; m.legs[1].root.rotation.x = 0.1 * k; m.legs[0].joint.rotation.x = 0.5 * k; m.legs[1].joint.rotation.x = 0.2 * k;
    for (const e of m.eyes) e.scale.y = 0.015;
  } else if (m.kind === 'quad') {
    m.body.rotation.z = Math.PI / 2 * bounce(k);
    m.body.position.y = lerp(0, 0.18, ease(k));
    m.legs.forEach((L, i) => { L.root.rotation.x = (L.front ? -0.4 : 0.4) * k; L.joint.rotation.x = (i % 2 ? 0.3 : 0.6) * k; });
    m.neck.rotation.x = 0.4 * k; m.jaw.rotation.x = 0.35 * k;
    m.tail.rotation.y = 0;
  } else {
    m.body.rotation.z = Math.PI * bounce(k);
    m.body.position.y = lerp(0, 1.25, ease(k));
    m.legs.forEach((L, i) => { L.rotation.z = Math.sin(m.deadT * 18 + i) * 0.3 * Math.max(0, 1 - m.deadT / 1.5); });
  }
}
function animateDeath(m, dt) {
  const k = Math.min(1, m.deadT / 0.75);
  animDeathPose(m, k);
}

function animHumanoid(m, dt, st, t, sp) {
  const ph = m.phase, run = m.gait, mk = m.moveK;
  const s = Math.sin(ph), c = Math.cos(ph);
  const [legL, legR] = m.legs, [armL, armR] = m.arms;
  let by = 0, torsoX = 0, torsoY = 0, torsoZ = 0, headX = 0, headY = 0;
  // ----- legs -----
  const A = (0.45 + run * 0.45) * mk;
  if (st.sit) {
    for (const L of m.legs) { L.root.rotation.x = damp(L.root.rotation.x, -1.45, 10, dt); L.joint.rotation.x = damp(L.joint.rotation.x, 1.9, 10, dt); }
    legL.root.rotation.y = 0.35; legR.root.rotation.y = -0.35;
    by = -m.hipY + 0.32;
  } else if (st.air && !st.swim) {
    legL.root.rotation.x = damp(legL.root.rotation.x, -0.75, 12, dt); legR.root.rotation.x = damp(legR.root.rotation.x, 0.1, 12, dt);
    legL.joint.rotation.x = damp(legL.joint.rotation.x, 1.1, 12, dt); legR.joint.rotation.x = damp(legR.joint.rotation.x, 0.7, 12, dt);
    legL.root.rotation.y = legR.root.rotation.y = 0;
  } else {
    // stepping sideways (or back on a diagonal): the legs swing toward where you're going while the body faces ahead
    const tw = Math.max(-1.1, Math.min(1.1, st.strafe || 0)) * mk;
    m.legTwist = damp(m.legTwist || 0, tw, 10, dt);
    legL.root.rotation.y = legR.root.rotation.y = m.legTwist;
    legL.root.rotation.x = s * A; legR.root.rotation.x = -s * A;
    // knee bends while the leg swings forward, plus a little on contact
    const kneeAmt = 0.25 + run * 0.9;
    legL.joint.rotation.x = (Math.max(0, -c) * kneeAmt + Math.max(0, s) * 0.25 * run) * mk + 0.04;
    legR.joint.rotation.x = (Math.max(0, c) * kneeAmt + Math.max(0, -s) * 0.25 * run) * mk + 0.04;
    by = (Math.abs(c) - 0.6) * (0.06 + run * 0.08) * mk;
    torsoX = (0.06 + run * 0.16) * mk;           // lean into the run
    torsoY = s * (0.08 + run * 0.1) * mk;        // counter-rotate shoulders
    torsoZ = c * 0.03 * mk;
    headX = -torsoX * 0.6;
  }
  // ----- arms -----
  const breathe = Math.sin(t * 2.1 + m.blinkT);
  let aLx = -s * A * 0.8, aRx = s * A * 0.8, aLz = -0.06 - run * 0.06, aRz = 0.06 + run * 0.06;
  let eL = -(0.15 + run * 0.9) * mk - 0.12, eR = -(0.15 + run * 0.9) * mk - 0.12;
  if (mk < 0.5) { aLz += breathe * 0.015 - 0.04; aRz -= breathe * 0.015 - 0.04; }
  if (m.caster && !st.cast) { aRx = Math.min(aRx, -0.25); eR = -0.55; } // hold the staff upright-ish
  if (st.sit) { aLx = aRx = -0.55; eL = eR = -0.7; aLz = -0.15; aRz = 0.15; torsoX = 0.15; }
  if (st.air && !st.swim) { aLx = -0.6; aRx = -0.9; aLz = -0.5; aRz = 0.5; eL = eR = -0.6; }
  if (st.swim) { aLx = -0.4 + s * 0.8; aRx = -0.4 - s * 0.8; aLz = -0.6; aRz = 0.6; eL = eR = -0.4; torsoX = 0.5; headX = -0.5; }
  if (st.cast) {
    const w = Math.sin(t * 7), w2 = Math.cos(t * 6);
    if (m.caster) {
      // staff held upright in front, the free hand reaches out and channels
      aRx = -0.85 + w2 * 0.05; eR = -0.35; aRz = 0.12;
      aLx = -1.35 + w * 0.08; eL = -0.45 + w2 * 0.1; aLz = 0.25;
    } else {
      aLx = -1.25 + w * 0.08; aRx = -1.25 + w2 * 0.08; aLz = 0.35; aRz = -0.35; eL = -0.55 + w2 * 0.1; eR = -0.55 + w * 0.1;
    }
    torsoX = -0.06; headX = 0.05;
  }
  if (st.block) {
    // the guard: shield (or the staff's ward) up in front, knees bent
    if (m.shield) { aLx = -1.35; aLz = 0.75; eL = -1.55; aRx = -0.55; eR = -0.9; aRz = 0.1; }
    else { aLx = -1.3; aRx = -1.3; aLz = 0.4; aRz = -0.4; eL = eR = -0.5; }
    torsoX = 0.14; headX = -0.08; by -= 0.08;
  }
  if (st.attack >= 0) {
    // wind-up, strike, recover
    const p = st.attack, kind = st.swing || 'overhead';
    const up = ease(p / 0.3), down = ease((p - 0.3) / 0.25), rec = ease((p - 0.6) / 0.4);
    if (kind === 'r2l' || kind === 'l2r' || kind === 'sweep') {
      // a flat slash: the blade swept across in front, the body turning with it
      const dir = kind === 'l2r' ? -1 : 1, wide = kind === 'sweep' ? 1.4 : 1;
      const z0 = 1.15 * dir, z1 = -0.7 * dir, y0 = -0.7 * dir * wide, y1 = 0.75 * dir * wide;
      if (p < 0.3) { aRx = lerp(aRx, -1.35, up); aRz = lerp(aRz, z0, up); eR = lerp(eR, -0.7, up); torsoY = lerp(torsoY, y0, up); }
      else if (p < 0.6) { aRx = -1.45; aRz = lerp(z0, z1, down); eR = lerp(-0.7, -0.1, down); torsoY = lerp(y0, y1, down); torsoX = 0.15; }
      else { aRx = lerp(-1.45, aRx, rec); aRz = lerp(z1, aRz, rec); eR = lerp(-0.1, eR, rec); torsoY = lerp(y1, torsoY, rec); }
    } else if (kind === 'thrust' || kind === 'execute' || kind === 'charge') {
      // draw back, then drive straight forward
      if (p < 0.3) { aRx = lerp(aRx, 0.35, up); eR = lerp(eR, -1.6, up); torsoY = lerp(torsoY, -0.5, up); }
      else if (p < 0.6) { aRx = lerp(0.35, -1.6, down); eR = lerp(-1.6, -0.02, down); torsoY = lerp(-0.5, 0.3, down); torsoX = lerp(0, 0.3, down); by -= 0.05; }
      else { aRx = lerp(-1.6, aRx, rec); eR = lerp(-0.02, eR, rec); torsoY = lerp(0.3, torsoY, rec); torsoX = lerp(0.3, torsoX, rec); }
      aRz = 0.05;
    } else if (kind === 'cast') {
      // the staff thrust forward as the spell leaves it
      const k = p < 0.3 ? up : p < 0.6 ? 1 : 1 - rec;
      aRx = lerp(aRx, -1.55, k); eR = lerp(eR, -0.05, k); aLx = lerp(aLx, -1.2, k); eL = lerp(eL, -0.4, k); aLz = 0.3; torsoX = 0.1 * k;
    } else {
      // blades are raised over the shoulder and chopped down; a staff is drawn back upright and its head swung forward
      const heavy = kind === 'overhead' && !m.caster;
      const raised = m.caster ? -1.3 : heavy ? -3.0 : -2.7, struck = m.caster ? 0.4 : 0.25;
      const bend = m.caster ? -0.5 : -1.0;
      if (p < 0.3) { aRx = lerp(aRx, raised, up); eR = lerp(eR, bend, up); torsoY = lerp(torsoY, -0.45, up); torsoX = lerp(torsoX, heavy ? -0.2 : -0.08, up); }
      else if (p < 0.6) { aRx = lerp(raised, struck, down); eR = lerp(bend, -0.15, down); torsoY = lerp(-0.45, 0.4, down); torsoX = lerp(-0.08, heavy ? 0.4 : 0.25, down); aLx = lerp(aLx, 0.4, down); }
      else { aRx = lerp(struck, aRx, rec); eR = lerp(-0.15, eR, rec); torsoY = lerp(0.4, torsoY, rec); torsoX = lerp(0.25, torsoX, rec); }
      aRz = 0.15;
      if (p > 0.3 && p < 0.65) by -= (heavy ? 0.14 : 0.06) * Math.sin((p - 0.3) / 0.35 * Math.PI);
    }
    if (m.shield && !st.block) { aLx = Math.min(aLx, -0.7); aLz = 0.35; eL = -1.2; } // the shield stays up, out of the way
  }
  if (st.roll >= 0) {
    // tucked into the roll (the view turns the whole body over)
    for (const L of m.legs) { L.root.rotation.x = damp(L.root.rotation.x, -1.3, 30, dt); L.joint.rotation.x = damp(L.joint.rotation.x, 2.0, 30, dt); }
    aLx = aRx = -1.6; eL = eR = -1.6; aLz = 0.3; aRz = -0.3; torsoX = 0.6; headX = 0.5;
  }
  if (st.stagger) { m.hurt = Math.max(m.hurt, 0.8); torsoZ += Math.sin(t * 9) * 0.12; headY += Math.sin(t * 7) * 0.3; }
  // flinch when hit
  const h = m.hurt;
  torsoX -= h * 0.35; headX -= h * 0.3; torsoZ += h * 0.12;
  // idle: breathe, glance around, blink
  if (mk < 0.3 && st.attack < 0 && !st.cast) {
    m.lookT -= dt;
    if (m.lookT <= 0) { m.lookT = 2 + Math.random() * 4; m.look = Math.random() < 0.4 ? 0 : (Math.random() - 0.5) * 1.1; }
    headY = m.look;
  }
  m.blinkT -= dt;
  const blink = m.blinkT < 0.12; if (m.blinkT < 0) m.blinkT = 2 + Math.random() * 4;
  for (const e of m.eyes) e.scale.y = blink ? 0.015 : 0.06;
  // apply with smoothing
  const r = 18;
  armL.root.rotation.x = damp(armL.root.rotation.x, aLx, r, dt); armR.root.rotation.x = damp(armR.root.rotation.x, aRx, st.attack >= 0 ? 40 : r, dt);
  armL.root.rotation.z = damp(armL.root.rotation.z, aLz, r, dt); armR.root.rotation.z = damp(armR.root.rotation.z, aRz, r, dt);
  armL.joint.rotation.x = damp(armL.joint.rotation.x, eL, r, dt); armR.joint.rotation.x = damp(armR.joint.rotation.x, eR, st.attack >= 0 ? 40 : r, dt);
  m.torso.rotation.x = damp(m.torso.rotation.x, torsoX, 14, dt);
  m.torso.rotation.y = damp(m.torso.rotation.y, torsoY, st.attack >= 0 ? 30 : 14, dt);
  m.torso.rotation.z = damp(m.torso.rotation.z, torsoZ, 14, dt);
  m.torso.scale.set(1 + breathe * 0.008, 1 + breathe * 0.012, 1 + breathe * 0.012);
  m.head.rotation.x = damp(m.head.rotation.x, headX, 10, dt);
  m.head.rotation.y = damp(m.head.rotation.y, headY - m.torso.rotation.y * 0.5, 4, dt);
  m.body.position.y = damp(m.body.position.y, by, 20, dt);
  if (m.cape) m.cape.rotation.x = damp(m.cape.rotation.x, 0.08 + run * 0.6 * mk + Math.sin(t * 3) * 0.03, 6, dt);
  if (m.weapon && m.weapon.userData.orb) m.weapon.userData.orb.scale.setScalar(1 + Math.sin(t * 4) * 0.12 + (st.cast ? 0.6 + Math.sin(t * 20) * 0.1 : 0));
}

function animQuad(m, dt, st, t, sp) {
  const ph = m.phase, run = m.gait, mk = m.moveK;
  const A = (0.35 + run * 0.4) * mk;
  // trot: diagonal pairs move together (FL+BR, FR+BL)
  m.legs.forEach((L, i) => {
    const off = (i === 0 || i === 3) ? 0 : Math.PI;
    const s = Math.sin(ph + off), c = Math.cos(ph + off);
    L.root.rotation.x = s * A;
    const lift = Math.max(0, L.front ? -c : c) * (0.5 + run * 0.6) * mk;
    L.joint.rotation.x = L.front ? lift : -lift;
  });
  const breathe = Math.sin(t * 2.4);
  let pitch = Math.sin(ph * 2) * 0.04 * mk, by = Math.abs(Math.cos(ph)) * (0.05 + run * 0.06) * mk;
  let neckX = -0.05 + Math.sin(ph * 2) * 0.06 * mk, jaw = 0, lunge = 0;
  if (st.attack >= 0) {
    const p = st.attack, k = Math.sin(Math.min(1, p / 0.6) * Math.PI);
    // the wind-up reads: head down, haunches low (a boar paws the ground)
    if (p < 0.3) { const c = ease(p / 0.3); by -= 0.12 * c; pitch += 0.14 * c * (m.boar ? -1 : 1); if (m.boar && st.paw) m.legs[0].root.rotation.x += Math.sin(t * 18) * 0.5 * c; }
    neckX = -0.35 * k + 0.25 * ease(p / 0.3) * (1 - ease((p - 0.3) / 0.2));
    jaw = 0.5 * Math.sin(Math.min(1, p / 0.5) * Math.PI);
    lunge = 0.35 * k; pitch -= 0.12 * k;
    m.legs[0].root.rotation.x -= 0.5 * k; m.legs[1].root.rotation.x -= 0.5 * k;
  } else if (mk < 0.3) {
    m.lookT -= dt;
    if (m.lookT <= 0) { m.lookT = 1.5 + Math.random() * 3.5; m.look = (Math.random() - 0.5) * 0.9; m.sniff = Math.random() < 0.3 ? 1.5 : 0; }
    if (m.sniff > 0) { m.sniff -= dt; neckX = 0.45; jaw = Math.max(0, Math.sin(t * 18)) * 0.05; }
  }
  pitch -= m.hurt * 0.15; neckX -= m.hurt * 0.3;
  m.trunk.rotation.x = damp(m.trunk.rotation.x, pitch, 12, dt);
  m.trunk.scale.set(1 + breathe * 0.012, 1 + breathe * 0.015, 1);
  m.body.position.y = damp(m.body.position.y, by, 20, dt);
  m.body.position.z = damp(m.body.position.z, lunge, 20, dt);
  m.neck.rotation.x = damp(m.neck.rotation.x, neckX, 14, dt);
  m.neck.rotation.y = damp(m.neck.rotation.y, mk < 0.3 && st.attack < 0 ? m.look : 0, 3, dt);
  m.jaw.rotation.x = damp(m.jaw.rotation.x, jaw, 25, dt);
  m.ears.forEach((e, i) => { e.rotation.x = Math.sin(t * 1.7 + i) * 0.08 - m.hurt * 0.5 - (st.attack >= 0 ? 0.5 : 0); });
  const wag = m.boar ? 6 : (mk > 0.5 ? 9 : 3);
  m.tail.rotation.y = Math.sin(t * wag) * (m.boar ? 0.4 : 0.35);
  m.tail.rotation.x = m.boar ? 0 : m.rat ? 0.1 + Math.sin(t * 2) * 0.1 : damp(m.tail.rotation.x, 0.5 - run * 0.5 + (st.attack >= 0 ? -0.3 : 0), 6, dt);
  m.tail2.rotation.y = Math.sin(t * wag - 0.8) * 0.4;
}

function animCrab(m, dt, st, t, sp) {
  const mk = m.moveK;
  m.legs.forEach((L, i) => {
    const s = Math.sin(m.phase * 2.2 + i * 1.3);
    L.rotation.y = s * 0.35 * mk;
    L.rotation.z = (i < 3 ? 1 : -1) * Math.max(0, Math.cos(m.phase * 2.2 + i * 1.3)) * 0.35 * mk;
  });
  const pinch = st.attack >= 0 ? Math.sin(st.attack * Math.PI) : 0;
  m.claws.forEach((C, i) => {
    C.rotation.x = -pinch * 0.8 + Math.sin(t * 2 + i) * 0.05;
    C.userData.pin.rotation.x = Math.max(0, Math.sin(t * (st.attack >= 0 ? 25 : 3) + i * 2)) * (st.attack >= 0 ? 0.6 : 0.15);
  });
  m.body.position.y = damp(m.body.position.y, Math.abs(Math.sin(m.phase * 2.2)) * 0.05 * mk, 15, dt);
  m.body.rotation.z = Math.sin(m.phase * 2.2) * 0.05 * mk - m.hurt * 0.1;
}

export function makeModelFor(def) {
  if (def.model === 'wolf' || def.model === 'boar' || def.model === 'rat') return makeQuadruped(def.model, def.color, def.scale ?? 1);
  if (def.model === 'dummy') return makeDummy();
  if (def.model === 'crab') return makeCrab(def.color, def.scale ?? 1);
  const c = def.colors || {};
  return makeHumanoid({ ...c, weapon: def.weapon, shield: def.shield, scale: def.scale ?? 1, goblin: def.model === 'goblin' });
}
