// Procedural low-poly character models with jointed limbs (hips/knees, shoulders/elbows) and
// procedural animation: walk/run cycles, idle breathing, attack swings, casting, flinches, death falls.
import * as THREE from 'three';
import { texturize } from './pixtex.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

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

// ---- faceted low-poly parts. Each joint's pieces (rounded, tapered, many-sided) are merged into one
// mesh with the colours painted on its vertices, so a detailed figure is still a handful of draws.
const VMAT = texturize(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 'fabric', 'local');
const METAL = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0x16191d });
const SKIN = new THREE.MeshLambertMaterial({ vertexColors: true }); // (faces and hands: smooth, and no cloth weave)
const geoCache = new Map();
const geo = (key, make) => { if (!geoCache.has(key)) geoCache.set(key, make()); return geoCache.get(key); };
const SPH = (w = 10, h = 7) => geo('s' + w + h, () => new THREE.SphereGeometry(0.5, w, h));
const HEMI = (w = 10, h = 4) => geo('h' + w + h, () => new THREE.SphereGeometry(0.5, w, h, 0, Math.PI * 2, 0, Math.PI / 2));
const CYL = (rt, rb, ht, seg = 8, open = false) => geo(`c${rt},${rb},${ht},${seg},${open}`, () => new THREE.CylinderGeometry(rt, rb, ht, seg, 1, open));
const CONE = (r, ht, seg = 6) => geo(`k${r},${ht},${seg}`, () => new THREE.ConeGeometry(r, ht, seg));
const TOR = (r, t, seg = 12) => geo(`t${r},${t},${seg}`, () => new THREE.TorusGeometry(r, t, 4, seg));
const CUBE = () => geo('b', () => new THREE.BoxGeometry(1, 1, 1));
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _sv = new THREE.Vector3(), _c = new THREE.Color();
function piece(g0, color, p = [0, 0, 0], sc = 1, r = [0, 0, 0]) {
  const g = g0.index ? g0.toNonIndexed() : g0.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  _m4.compose(_p.set(p[0], p[1], p[2]), _q.setFromEuler(_e.set(r[0], r[1], r[2])), typeof sc === 'number' ? _sv.setScalar(sc) : _sv.set(sc[0], sc[1], sc[2]));
  g.applyMatrix4(_m4);
  if (color == null && g0.attributes.color) { g.setAttribute('color', (g0.index ? g0.toNonIndexed() : g0).attributes.color.clone()); return g; } // (it brings its own colours)
  const n = g.attributes.position.count, col = new Float32Array(n * 3); _c.set(color);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
/** Pieces for one joint: add(geometry, colour, position, scale, rotation), then bake(onto) merges them. */
class Parts {
  constructor() { this.list = []; }
  add(g, color, p, sc, r) { this.list.push(piece(g, color, p, sc, r)); return this; }
  bake(onto, mat = VMAT) {
    if (!this.list.length) return null;
    const m = new THREE.Mesh(mergeGeometries(this.list), mat); m.castShadow = true; onto.add(m);
    for (const g of this.list) g.dispose();
    this.list = []; return m;
  }
}
/**
 * A body swept along z through elliptical cross-sections [{ z, y, rx, ry }] (back to front), with its ends
 * capped: one continuous shape (a chest, a waist, haunches). paint(angle, i) colours each ring's vertices
 * (angle 0 at the side, -PI/2 underneath), so a belly can be lighter than a back.
 */
function loftGeo(key, sections, paint, seg = 12) {
  return geo('loft' + key, () => {
    const pos = [], col = [], idx = [], c = new THREE.Color();
    sections.forEach((s, i) => {
      for (let j = 0; j < seg; j++) {
        const a = j / seg * Math.PI * 2;
        pos.push(Math.cos(a) * s.rx, s.y + Math.sin(a) * s.ry, s.z);
        c.set(paint(Math.atan2(Math.sin(a), Math.cos(a)), i)); col.push(c.r, c.g, c.b);
      }
    });
    for (let i = 0; i < sections.length - 1; i++) for (let j = 0; j < seg; j++) {
      const a = i * seg + j, b = i * seg + (j + 1) % seg, cc = a + seg, d = b + seg;
      idx.push(a, b, cc, b, d, cc); // (wound so the outside faces out)
    }
    // caps: a point just beyond each end
    for (const [end, dir] of [[0, -1], [sections.length - 1, 1]]) {
      const s = sections[end], ci = pos.length / 3;
      pos.push(0, s.y, s.z + dir * Math.min(s.rx, s.ry) * 0.6); c.set(paint(Math.PI / 2, end)); col.push(c.r, c.g, c.b);
      for (let j = 0; j < seg; j++) { const a = end * seg + j, b = end * seg + (j + 1) % seg; if (dir > 0) idx.push(b, a, ci); else idx.push(a, b, ci); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals(); return g;
  });
}
/** A flat blade (sword, dagger, axe edge) as a bevelled extruded outline, pointing along -y. */
function bladeGeo(len, w, tip, thick) {
  return geo(`bl${len},${w},${tip},${thick}`, () => {
    const sh = new THREE.Shape();
    sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(w / 2 * 0.85, -(len - tip)); sh.lineTo(0, -len); sh.lineTo(-w / 2 * 0.85, -(len - tip)); sh.lineTo(-w / 2, 0);
    const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.6, bevelSize: w * 0.18, bevelSegments: 1 });
    g.translate(0, 0, -thick / 2); return g;
  });
}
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
  const w = new THREE.Group(), P = new Parts(), steel = new Parts();
  const wood = 0x5a3a1e, leather = 0x3a2416, brass = 0xb08a3a, iron = 0x8a8f96;
  if (type === 'sword') {
    steel.add(bladeGeo(1.12, 0.11, 0.2, 0.02), 0xdfe5ea, [0, -0.2, 0]);
    steel.add(CUBE(), 0x9aa4ae, [0, -0.66, 0], [0.022, 0.8, 0.05]);                 // the fuller
    P.add(CUBE(), brass, [0, -0.17, 0], [0.42, 0.06, 0.09]);                          // crossguard
    for (const x of [-0.22, 0.22]) P.add(SPH(6, 4), brass, [x, -0.17, 0], 0.09);
    P.add(CYL(0.04, 0.045, 0.26, 6), leather, [0, 0.0, 0]);                           // grip
    for (const y of [-0.06, 0.02, 0.1]) P.add(TOR(0.045, 0.01, 6), 0x2a1a10, [0, y, 0], 1, [Math.PI / 2, 0, 0]);
    P.add(SPH(7, 5), brass, [0, 0.17, 0], 0.11);                                      // pommel
    w.rotation.x = GRIP_BLADE;
  } else if (type === 'staff') {
    P.add(CYL(0.035, 0.05, 2.2, 7), 0x6a4a2a, [0, 0.25, 0]);
    for (const y of [-0.55, 0.15, 0.95]) P.add(TOR(0.05, 0.016, 7), brass, [0, y, 0], 1, [Math.PI / 2, 0, 0]);
    P.add(SPH(7, 5), 0x7a5a32, [0, -0.86, 0], [0.09, 0.09, 0.09]);                    // foot knob
    for (const a of [0, 2.1, 4.2]) P.add(CONE(0.03, 0.36, 5), 0x8a6a3a, [Math.cos(a) * 0.08, 1.3, Math.sin(a) * 0.08], 1, [-Math.sin(a) * 0.45, 0, Math.cos(a) * 0.45]); // claws round the orb
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9ad0ff).multiplyScalar(2.2) }));
    orb.position.y = 1.45; w.add(orb); w.userData.orb = orb;
    const halo = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 1), new THREE.MeshBasicMaterial({ color: 0x9ad0ff, transparent: true, opacity: 0.25, depthWrite: false }));
    orb.add(halo);
    w.rotation.x = GRIP_STAFF;
  } else if (type === 'club') {
    P.add(CYL(0.13, 0.05, 1.0, 7), wood, [0, -0.45, 0]);
    P.add(SPH(7, 5), shade(wood, 1.15), [0, -0.92, 0], [0.27, 0.2, 0.27]);
    for (let i = 0; i < 5; i++) P.add(CONE(0.035, 0.12, 4), 0x888888, [Math.cos(i * 1.3) * 0.13, -0.62 - (i % 3) * 0.12, Math.sin(i * 1.3) * 0.13], 1, [Math.sin(i * 1.3) * 1.5, 0, -Math.cos(i * 1.3) * 1.5]);
    P.add(CYL(0.055, 0.055, 0.2, 6), leather, [0, -0.02, 0]);
    w.rotation.x = GRIP_BLADE;
  } else if (type === 'dagger') {
    steel.add(bladeGeo(0.55, 0.08, 0.14, 0.018), 0xc8d0d6, [0, -0.12, 0]);
    P.add(CUBE(), 0x333333, [0, -0.1, 0], [0.22, 0.04, 0.07]);
    P.add(CYL(0.032, 0.036, 0.16, 6), leather, [0, 0.0, 0]); P.add(SPH(6, 4), 0x555555, [0, 0.1, 0], 0.07);
    w.rotation.x = GRIP_BLADE;
  } else if (type === 'pick') {
    // head lies in the swing plane (along z), points on both sides of the haft
    P.add(CYL(0.035, 0.04, 1.0, 6), wood, [0, -0.35, 0]);
    P.add(CUBE(), 0x6a6a6a, [0, -0.82, 0], [0.12, 0.14, 0.18]);
    for (const sgn of [-1, 1]) P.add(CONE(0.05, 0.36, 5), 0x7a7a7a, [0, -0.84, sgn * 0.27], 1, [sgn * Math.PI / 2 + sgn * 0.15, 0, 0]);
    w.rotation.x = GRIP_BLADE;
  } else if (type === 'axe') {
    // the cutting edge faces -z, which is the direction of the downward chop
    P.add(CYL(0.04, 0.045, 1.3, 6), wood, [0, -0.5, 0]);
    steel.add(bladeGeo(0.5, 0.5, 0.06, 0.04), 0xb8bcc0, [0, -1.0, -0.1], 1, [Math.PI / 2, 0, Math.PI / 2]);
    P.add(CUBE(), iron, [0, -1.0, 0], [0.1, 0.18, 0.14]);
    w.rotation.x = GRIP_BLADE;
  } else if (type === 'hammer') {
    P.add(CYL(0.035, 0.04, 0.8, 6), wood, [0, -0.3, 0]);
    P.add(CYL(0.12, 0.12, 0.42, 8), 0x5a5a5a, [0, -0.72, 0], 1, [Math.PI / 2, 0, 0]);
    for (const sgn of [-1, 1]) P.add(CYL(0.13, 0.13, 0.04, 8), 0x8a8a8a, [0, -0.72, sgn * 0.21], 1, [Math.PI / 2, 0, 0]);
    w.rotation.x = GRIP_BLADE;
  }
  P.bake(w); steel.bake(w, METAL);
  return w;
}

// Limb with two segments: returns { root, joint, end } where `end` sits at the tip of the lower segment.
// The pieces on each are added by the caller (rounded, tapered), then baked onto them.
function limb(x, y, z, upLen, loLen) {
  const root = pivot(x, y, z);
  const joint = pivot(0, -upLen, 0); root.add(joint);
  const end = pivot(0, -loLen, 0); joint.add(end);
  return { root, joint, end };
}

export function makeHumanoid(o = {}) {
  const gob = !!o.goblin;
  const skin = o.skin ?? 0xe0b08a, shirt = o.shirt ?? 0x6a6a6a, pants = o.pants ?? 0x443322, boot = o.boots ?? 0x3a2a1a;
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const hipY = gob ? 0.7 : 1.0, legLen = hipY;
  const thigh = legLen * 0.5, shin = legLen * 0.42, foot = legLen - thigh - shin;
  const sk = shade(skin, 0.9), darkSkin = shade(skin, 0.72);
  // ---- legs (hip -> knee -> foot): tapered thighs and shins, round knees, boots with a toe and a sole
  const legs = [];
  for (const s of [-1, 1]) {
    const L = limb(s * 0.19, hipY, 0, thigh, shin);
    const up = new Parts(), lo = new Parts(), ft = new Parts();
    up.add(SPH(), pants, [0, -0.02, 0], [0.3, 0.26, 0.3]);
    up.add(CYL(0.15, 0.12, thigh, 8), pants, [0, -thigh / 2, 0]);
    if (o.robe) up.add(CYL(0.2, 0.27, legLen * 0.62, 8), o.robe, [s * 0.02, -legLen * 0.29, 0]);
    lo.add(SPH(8, 6), shade(pants, 0.92), [0, 0, 0.01], [0.24, 0.22, 0.24]);
    lo.add(CYL(0.115, 0.1, shin, 8), shade(pants, 0.92), [0, -shin / 2, 0]);
    lo.add(CYL(0.135, 0.125, 0.2, 8), boot, [0, -shin + 0.08, 0]);                         // boot shaft
    lo.add(TOR(0.13, 0.03, 10), shade(boot, 1.25), [0, -shin + 0.18, 0], 1, [Math.PI / 2, 0, 0]); // its cuff
    ft.add(SPH(9, 6), boot, [0, -foot / 2 + 0.03, 0.06], [0.26, foot + 0.1, 0.44]);
    ft.add(SPH(8, 5), shade(boot, 0.9), [0, -foot / 2 + 0.01, 0.2], [0.22, foot, 0.22]); // toe
    ft.add(CUBE(), 0x1e140c, [0, -foot + 0.02, 0.07], [0.25, 0.05, 0.46]);                 // sole
    up.bake(L.root); lo.bake(L.joint); ft.bake(L.end);
    body.add(L.root); legs.push(L);
  }
  // ---- torso (spine pivot at the hips): pelvis, waist, chest, a belt, a tunic's flared hem, a collar
  const torsoH = gob ? 0.7 : 0.9, torsoW = gob ? 0.7 : 0.8;
  const torso = pivot(0, hipY, 0); body.add(torso);
  const T = new Parts(), dz = 0.62; // (bodies are oval, deeper than they're wide... a little)
  T.add(SPH(10, 6), pants, [0, 0.06, 0], [torsoW * 0.92, 0.34, 0.44]);
  T.add(CYL(torsoW * 0.42, torsoW * 0.44, torsoH * 0.42, 10, true), shirt, [0, torsoH * 0.28, 0], [1, 1, dz + 0.1]); // (open: its rim would show)
  T.add(SPH(10, 7), shirt, [0, torsoH * 0.64, 0.01], [torsoW * 1.04, torsoH * 0.72, 0.5]);
  T.add(SPH(8, 6), shade(shirt, 1.06), [0, torsoH * 0.7, 0.12], [torsoW * 0.7, torsoH * 0.4, 0.3]);  // the chest's front
  T.add(CYL(torsoW * 0.5, torsoW * 0.58, 0.3, 12, true), o.robe ?? shirt, [0, -0.04, 0], [1, 1, dz + 0.12]); // the hem
  T.add(TOR(torsoW * 0.48, 0.05, 14), 0x3a2414, [0, 0.12, 0], [1, dz + 0.16, 1], [Math.PI / 2, 0, 0]);       // belt
  T.add(CUBE(), 0xc8a040, [0, 0.12, 0.25], [0.13, 0.1, 0.05]); T.add(CUBE(), 0x3a2414, [0, 0.12, 0.27], [0.06, 0.05, 0.03]);
  T.add(SPH(6, 4), 0x5a3a20, [torsoW * 0.34, 0.06, 0.12], [0.14, 0.16, 0.08]);                               // a pouch
  if (o.robe) T.add(CUBE(), shade(o.robe, 1.3), [0, torsoH * 0.45, 0.26], [0.14, torsoH * 0.85, 0.04]);
  else for (const s of [-1, 1]) T.add(CUBE(), shade(shirt, 0.8), [s * 0.06, torsoH * 0.78, 0.25], [0.025, torsoH * 0.3, 0.02]); // lacing
  const shY = torsoH - 0.08;
  T.add(TOR(0.15, 0.04, 10), shade(shirt, 0.85), [0, shY + 0.03, 0], [1, 1, 1], [Math.PI / 2, 0, 0]);       // collar
  T.add(CYL(0.09, 0.105, 0.2, 7), sk, [0, shY + 0.1, 0]);                                                  // neck
  T.bake(torso);
  // ---- arms: round shoulders, tapered upper arm and forearm, elbows, cuffs, hands with a thumb
  const armLen = gob ? 0.75 : 0.85, upArm = armLen * 0.5, foreArm = armLen * 0.42;
  const arms = [];
  for (const s of [-1, 1]) {
    const A = limb(s * (torsoW / 2 + 0.07), shY, 0, upArm, foreArm);
    const up = new Parts(), lo = new Parts(), hd = new Parts();
    up.add(SPH(9, 6), shirt, [0, -0.03, 0], [0.22, 0.24, 0.23]);
    up.add(CYL(0.1, 0.085, upArm, 8), shirt, [0, -upArm / 2, 0]);
    if (o.shoulders) { up.add(HEMI(10, 4), o.shoulders, [s * 0.02, 0.03, 0], [0.42, 0.3, 0.42], [0, 0, -s * 0.3]); up.add(TOR(0.19, 0.025, 10), shade(o.shoulders, 0.7), [s * 0.02, 0.02, 0], 1, [Math.PI / 2, 0, 0]); }
    lo.add(SPH(8, 5), shade(shirt, 0.95), [0, 0, 0], [0.18, 0.18, 0.18]);
    lo.add(CYL(0.085, 0.07, foreArm, 8), o.gloves ? o.gloves : shade(shirt, 0.92), [0, -foreArm / 2, 0]);
    lo.add(TOR(0.075, 0.022, 8), o.gloves ? shade(o.gloves, 1.2) : shade(shirt, 0.75), [0, -foreArm + 0.06, 0], 1, [Math.PI / 2, 0, 0]);
    hd.add(SPH(8, 6), o.gloves ?? skin, [0, -0.07, 0.01], [0.13, 0.17, 0.1]);
    hd.add(SPH(6, 4), o.gloves ?? sk, [s * -0.05, -0.05, 0.05], [0.05, 0.1, 0.05], [0.3, 0, s * 0.4]);       // thumb
    up.bake(A.root); lo.bake(A.joint); hd.bake(A.end, o.gloves ? VMAT : SKIN);
    torso.add(A.root); arms.push(A);
  }
  // ---- head: one smooth egg of a skull narrowing into the jaw; eyes, brows, nose and mouth set onto its
  // surface (so nothing floats or sinks); ears; hair over the top and back; eyes that blink
  const head = pivot(0, shY + 0.13, 0); torso.add(head);
  const hs = gob ? 0.55 : 0.5, hc = hs / 2 + 0.1;
  const RX = hs * 0.5, RY = hs * 0.54, RZ = hs * 0.52;              // the skull's radii
  /** A point on the face: x across, y up (from the skull's middle); z is where its surface is, plus `out`. */
  const onFace = (x, y, out = 0) => { const k = Math.max(0.05, 1 - (x / (RX * taper(y))) ** 2 - (y / RY) ** 2); return [x, hc + y, RZ * Math.sqrt(k) * taper(y) + out]; };
  function taper(y) { return y < 0 ? 1 - 0.16 * Math.min(1, -y / RY) ** 1.5 : 1; } // the jaw narrows below the cheeks
  const skull = geo('skull' + hs, () => { const g = new THREE.SphereGeometry(1, 18, 14), pos = g.attributes.position; for (let i = 0; i < pos.count; i++) { const y = pos.getY(i), t = taper(y * RY); pos.setXYZ(i, pos.getX(i) * RX * t, y * RY, pos.getZ(i) * RZ * t); } g.computeVertexNormals(); return g; });
  const H = new Parts();
  H.add(skull, skin, [0, hc, 0]);
  for (const s of [-1, 1]) H.add(SPH(8, 6), sk, [s * RX * 0.98, hc - 0.01, -0.01], gob ? [0.06, 0.1, 0.08] : [0.06, 0.12, 0.09], [0, s * 0.3, 0]); // ears
  if (gob) for (const s of [-1, 1]) H.add(CONE(0.11, 0.5, 6), skin, [s * (RX + 0.18), hc + 0.07, 0], 1, [0, 0, -s * Math.PI / 2.3]);
  // the nose: a soft wedge down the middle of the face, its tip just below the eyes
  const nb = onFace(0, -0.03, -0.01);
  H.add(SPH(8, 6), sk, [0, nb[1], nb[2] + 0.01], gob ? [0.08, 0.09, 0.1] : [0.05, 0.075, 0.06], [0.25, 0, 0]);
  if (gob) H.add(CONE(0.045, 0.24, 6), sk, [0, nb[1] - 0.03, nb[2] + 0.12], 1, [Math.PI / 2 + 0.35, 0, 0]); // a long, drooping goblin nose
  else H.add(SPH(7, 5), sk, [0, nb[1] - 0.03, nb[2] + 0.03], [0.055, 0.045, 0.045]);
  // brows, just above the eyes, a little angled
  const brow = o.hair ?? darkSkin;
  for (const s of [-1, 1]) { const b = onFace(s * 0.1, 0.085, 0.005); H.add(SPH(6, 4), brow, b, [0.11, 0.028, 0.04], [0, s * 0.35, s * -0.12]); }
  // the mouth: a slight smile (lips a shade darker), and a hint of a chin
  { const m = onFace(0, -0.115, -0.006), smile = geo('smile', () => new THREE.TorusGeometry(0.055, 0.012, 4, 10, Math.PI * 0.6)); H.add(smile, shade(skin, 0.6), m, [1, 0.6, 1], [0, 0, -Math.PI * 0.8]); }
  if (o.hair) {
    // over the top and down the back, the hairline above the brows; sideburns; a few locks at the front
    const cap = geo('haircap', () => new THREE.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.42));
    H.add(cap, o.hair, [0, hc - 0.005, -0.015], [RX * 2.2, RY * 2.12, RZ * 2.2], [-0.42, 0, 0]);        // over the top, the hairline on the forehead
    H.add(SPH(12, 8), o.hair, [0, hc - 0.04, -RZ * 0.5], [RX * 2.12, RY * 1.6, RZ * 1.2]);              // the back, wider than the skull (no flicker)
    for (const s of [-1, 1]) H.add(SPH(6, 5), o.hair, [s * RX * 0.92, hc - 0.02, RZ * 0.25], [0.07, 0.2, 0.12]);
    for (let i = -2; i <= 2; i++) { const l = onFace(i * 0.07, RY * 0.72, -0.02); H.add(SPH(6, 4), shade(o.hair, 1.06 - Math.abs(i) * 0.03), l, [0.12, 0.08, 0.12], [0.5, 0, i * 0.2]); }
  }
  if (o.beard) { const c = onFace(0, -0.16, -0.03); H.add(SPH(12, 8), o.beard, c, [RX * 1.75, 0.3, 0.26]); H.add(CONE(0.11, 0.18, 8), o.beard, [0, c[1] - 0.17, c[2] - 0.02], 1, [Math.PI, 0, 0]);
    H.add(SPH(8, 5), o.beard, onFace(0, -0.085, 0.01), [0.2, 0.05, 0.06]); } // and a moustache
  if (o.mask) H.add(SPH(16, 6), o.mask, [0, hc - 0.09, 0.005], [RX * 2.12, RY * 0.6, RZ * 2.14]); // a cloth over the mouth and nose
  if (o.helm) {
    // a dome above the brows, a rim, cheek plates, a crest spike
    H.add(HEMI(16, 6), o.helm, [0, hc + 0.1, -0.01], [RX * 2.28, RY * 1.9, RZ * 2.3]);
    H.add(TOR(RX * 1.14, 0.03, 18), shade(o.helm, 0.75), [0, hc + 0.1, -0.01], [1, RZ / RX, 1], [Math.PI / 2, 0, 0]);
    for (const s of [-1, 1]) H.add(CUBE(), shade(o.helm, 0.9), [s * RX * 1.02, hc - 0.02, 0.02], [0.03, 0.2, 0.16]);
    H.add(CYL(0.025, 0.04, 0.22, 6), shade(o.helm, 1.2), [0, hc + RY + 0.14, 0]);
  }
  if (o.hat) {
    const top = hc + RY * 0.72;
    H.add(CYL(gob ? 0.5 : 0.55, gob ? 0.5 : 0.55, 0.04, 16), o.hat, [0, top, 0]);                              // brim
    H.add(CYL(0.08, gob ? 0.36 : 0.32, gob ? 0.4 : 0.32, 12), o.hat, [0, top + (gob ? 0.2 : 0.16), -0.02], 1, [-0.06, 0, 0]);
    H.add(CONE(0.1, gob ? 0.36 : 0.3, 8), o.hat, [0.03, top + (gob ? 0.52 : 0.42), -0.1], 1, [-0.5, 0, 0.15]);  // the bent tip
    H.add(TOR(gob ? 0.33 : 0.3, 0.025, 14), shade(o.hat, 0.6), [0, top + 0.05, -0.01], 1, [Math.PI / 2, 0, 0]);  // band
  }
  H.bake(head, SKIN);
  // eyes: whites, a coloured iris and a glint, on the face's surface; their own mesh, so they blink
  const ey = onFace(0.1, 0.025, 0);
  const eyes = pivot(0, ey[1], ey[2] - 0.012); head.add(eyes);
  const E = new Parts(), iris = gob ? 0xd8b020 : o.eyes ?? 0x3a5a7a;
  for (const s of [-1, 1]) {
    const z = onFace(s * 0.1, 0.025, 0)[2] - ey[2] + 0.012;
    E.add(SPH(10, 8), 0xf4f0e8, [s * 0.1, 0, z - 0.008], [0.075, 0.06, 0.035]);
    E.add(SPH(8, 6), iris, [s * 0.098, -0.002, z + 0.006], [0.042, 0.048, 0.02]);
    E.add(SPH(6, 4), 0x0a0806, [s * 0.098, -0.002, z + 0.012], [0.022, 0.026, 0.012]);
    E.add(SPH(4, 3), 0xffffff, [s * 0.098 + 0.009, 0.01, z + 0.018], [0.01, 0.01, 0.006]);
  }
  E.bake(eyes, new THREE.MeshLambertMaterial({ vertexColors: true }));
  let cape = null;
  if (o.cape) {
    cape = pivot(0, torsoH - 0.05, -0.26); torso.add(cape);
    const ch = torsoH + legLen * 0.7, C = new Parts();
    const cg = geo('cape' + ch, () => { const b = new THREE.BoxGeometry(1, 1, 1, 3, 5, 1), pos = b.attributes.position; for (let i = 0; i < pos.count; i++) { const y = pos.getY(i), k = 0.5 - y; pos.setX(i, pos.getX(i) * (0.82 + k * 0.45)); pos.setZ(i, pos.getZ(i) - Math.cos(pos.getX(i) * 3) * 0.04 * k); } b.computeVertexNormals(); return b; });
    C.add(cg, o.cape, [0, -ch / 2, 0], [torsoW - 0.05, ch, 0.05]);
    C.add(TOR(0.06, 0.02, 8), 0xc8a040, [s3(torsoW), 0.02, 0.04]); C.add(TOR(0.06, 0.02, 8), 0xc8a040, [-s3(torsoW), 0.02, 0.04]);
    C.bake(cape);
  }
  let weapon = null;
  const handR = arms[1].end, handL = arms[0].end;
  if (o.weapon) { weapon = makeWeapon(o.weapon); weapon.position.y -= 0.06; handR.add(weapon); }
  let shield = null;
  if (o.shield) {
    // a round wooden shield of planks, an iron rim and boss, rivets, strapped to the left forearm
    shield = new THREE.Group();
    const face = typeof o.shield === 'number' ? o.shield : 0x6a4a2a, S = new Parts();
    S.add(CYL(0.42, 0.42, 0.06, 16), face, [0, 0, 0], 1, [Math.PI / 2, 0, 0]);
    for (const x of [-0.2, 0, 0.2]) S.add(CUBE(), shade(face, 0.78), [x, 0, 0.032], [0.015, 0.8 - Math.abs(x) * 1.3, 0.01]);   // plank seams
    S.add(TOR(0.42, 0.035, 18), 0x6a6a72, [0, 0, 0]);
    S.add(HEMI(10, 4), 0x9a9aa2, [0, 0, 0.03], [0.22, 0.2, 0.22], [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; S.add(SPH(4, 3), 0xa0a0a8, [Math.cos(a) * 0.34, Math.sin(a) * 0.34, 0.035], 0.04); }
    S.bake(shield);
    shield.position.set(-0.05, 0.12, 0.12); shield.rotation.y = 0; arms[0].joint.add(shield);
  }
  const sc = o.scale ?? 1; g.scale.setScalar(sc);
  return {
    kind: 'humanoid', group: g, body, torso, head, legs, arms, cape, weapon, shield, handL, handR, eyes: [eyes],
    legL: legs[0].root, legR: legs[1].root, armL: arms[0].root, armR: arms[1].root,
    height: (hipY + shY + 0.7) * sc, hipY, phase: 0, deadT: 0, hurt: 0, blinkT: Math.random() * 4, look: 0, lookT: 0, caster: o.weapon === 'staff',
  };
}
const s3 = (w) => (w - 0.05) * 0.42;

export function makeQuadruped(type, color, scale = 1) {
  if (type === 'rat') return makeRat(color, scale);
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const boar = type === 'boar';
  const legH = boar ? 0.5 : 0.7, bodyY = legH + (boar ? 0.45 : 0.3);
  const dark = shade(color, 0.7), light = shade(color, 1.25), belly = shade(color, boar ? 0.85 : 1.35);
  const trunk = pivot(0, bodyY, 0); body.add(trunk);
  const Tr = new Parts();
  if (boar) {
    // a heavy barrel of a body, a hump of shoulders, a ridge of bristles down the spine
    Tr.add(SPH(12, 8), color, [0, 0, -0.05], [1.0, 0.88, 1.6]);
    Tr.add(SPH(10, 7), shade(color, 1.08), [0, 0.12, 0.42], [0.95, 0.9, 0.85]);
    Tr.add(SPH(8, 5), belly, [0, -0.3, 0], [0.75, 0.3, 1.2]);
    for (let i = 0; i < 9; i++) Tr.add(CONE(0.07, 0.26 - Math.abs(i - 3) * 0.02, 4), dark, [0, 0.46 + Math.sin(i / 8 * Math.PI) * 0.06, 0.62 - i * 0.16], 1, [-0.5, 0, 0]);
  } else {
    // one lean body: haunches, a tucked waist, a deep chest; darker along the back, pale underneath;
    // then a collar of thicker fur round the shoulders and neck
    const back = shade(color, 0.82), paint = (a) => (a < -0.9 ? belly : a > 0.9 ? back : color);
    Tr.add(loftGeo('wolf' + color, [
      { z: -0.82, y: 0.06, rx: 0.13, ry: 0.13 }, { z: -0.68, y: 0.07, rx: 0.25, ry: 0.26 }, { z: -0.45, y: 0.06, rx: 0.27, ry: 0.27 },
      { z: -0.2, y: 0.09, rx: 0.22, ry: 0.21 }, { z: 0.08, y: 0.04, rx: 0.26, ry: 0.3 }, { z: 0.36, y: 0.03, rx: 0.29, ry: 0.35 },
      { z: 0.58, y: 0.1, rx: 0.25, ry: 0.3 }, { z: 0.74, y: 0.18, rx: 0.17, ry: 0.2 },
    ], paint), null);
    const rpaint = (a) => (a < -0.9 ? shade(light, 1.05) : light);
    Tr.add(loftGeo('ruff' + color, [
      { z: 0.22, y: 0.04, rx: 0.27, ry: 0.32 }, { z: 0.42, y: 0.06, rx: 0.34, ry: 0.4 }, { z: 0.64, y: 0.13, rx: 0.32, ry: 0.36 }, { z: 0.82, y: 0.2, rx: 0.22, ry: 0.25 },
    ], rpaint, 14), null);
  }
  Tr.bake(trunk);
  const neck = pivot(0, boar ? 0.05 : 0.2, 0.8); trunk.add(neck);
  const Nk = new Parts();
  Nk.add(CYL(boar ? 0.3 : 0.17, boar ? 0.38 : 0.22, 0.45, 10), color, [0, -0.02, -0.12], 1, [Math.PI / 2 - 0.5, 0, 0]);
  Nk.bake(neck);
  const head = pivot(0, 0, 0.05); neck.add(head);
  const Hd = new Parts();
  if (boar) {
    Hd.add(SPH(10, 7), color, [0, 0, 0.12], [0.62, 0.56, 0.58]);
    Hd.add(CYL(0.15, 0.22, 0.36, 8), 0xb07a6a, [0, -0.1, 0.45], [1, 1, 0.8], [Math.PI / 2, 0, 0]);         // the snout
    Hd.add(CYL(0.16, 0.16, 0.05, 8), 0x9a5e52, [0, -0.1, 0.64], [1, 1, 0.75], [Math.PI / 2, 0, 0]);         // its disc
    for (const sx of [-1, 1]) Hd.add(SPH(4, 3), 0x3a1a1a, [sx * 0.06, -0.1, 0.67], 0.05);                 // nostrils
    for (const sx of [-1, 1]) Hd.add(CONE(0.04, 0.3, 5), 0xeeeedd, [sx * 0.17, -0.02, 0.56], 1, [-0.6, 0, sx * -0.35]); // tusks, curving up
  } else {
    // a broad skull, pale cheek fur, and a long muzzle tapering to the nose
    Hd.add(SPH(12, 9), color, [0, 0.03, 0.08], [0.4, 0.36, 0.42]);
    for (const sx of [-1, 1]) Hd.add(SPH(7, 5), light, [sx * 0.14, -0.07, 0.12], [0.16, 0.2, 0.24], [0, sx * 0.3, 0]);
    Hd.add(loftGeo('muzzle' + color, [{ z: 0.15, y: -0.02, rx: 0.13, ry: 0.12 }, { z: 0.35, y: -0.04, rx: 0.1, ry: 0.09 }, { z: 0.55, y: -0.05, rx: 0.065, ry: 0.065 }],
      (a) => (a < -0.6 ? light : a > 0.8 ? shade(color, 0.85) : color), 10), null);
    Hd.add(SPH(7, 5), 0x141414, [0, -0.03, 0.58], [0.075, 0.06, 0.06]);                                   // nose
    Hd.add(CUBE(), 0x2a2020, [0, -0.1, 0.42], [0.1, 0.012, 0.26]);                                       // the line of the mouth
  }
  for (const sx of [-1, 1]) { Hd.add(SPH(6, 4), boar ? 0x2a1a10 : 0xffd040, [sx * (boar ? 0.2 : 0.13), boar ? 0.1 : 0.08, boar ? 0.36 : 0.32], boar ? 0.06 : 0.07); if (!boar) Hd.add(SPH(4, 3), 0x111111, [sx * 0.135, 0.08, 0.35], 0.035); }
  Hd.bake(head);
  const jaw = pivot(0, boar ? -0.22 : -0.13, 0.3); head.add(jaw);
  const Jw = new Parts();
  Jw.add(CYL(boar ? 0.06 : 0.04, boar ? 0.13 : 0.08, boar ? 0.34 : 0.3, 7), boar ? dark : light, [0, boar ? -0.02 : 0.0, boar ? 0.17 : 0.18], [1, 0.55, 1], [Math.PI / 2, 0, 0]);
  if (!boar) for (const sx of [-1, 1]) Jw.add(CONE(0.02, 0.06, 4), 0xf4f0e0, [sx * 0.05, 0.035, 0.26], 1, [Math.PI, 0, 0]); // (fangs, inside the mouth)
  Jw.bake(jaw);
  const ears = [];
  for (const sx of [-1, 1]) {
    const e = pivot(sx * (boar ? 0.22 : 0.14), boar ? 0.25 : 0.24, boar ? 0.02 : 0.04); head.add(e);
    const Er = new Parts(); Er.add(CONE(boar ? 0.1 : 0.085, boar ? 0.22 : 0.28, 4), dark, [0, boar ? 0.08 : 0.12, 0], [1, 1, 0.55], [0, 0, sx * (boar ? -0.7 : -0.15)]);
    if (!boar) Er.add(CONE(0.05, 0.18, 4), 0xd8a8a0, [0, 0.1, 0.02], [1, 1, 0.4], [0, 0, sx * -0.15]);
    Er.bake(e); ears.push(e);
  }
  // legs: shoulder/hip -> knee/hock -> paw
  const legs = [];
  for (const [x, z, front] of boar ? [[-0.22, 0.55, true], [0.22, 0.55, true], [-0.22, -0.55, false], [0.22, -0.55, false]] : [[-0.16, 0.42, true], [0.16, 0.42, true], [-0.17, -0.56, false], [0.17, -0.56, false]]) {
    const up = legH * 0.55, lo = legH * 0.45;
    const L = limb(x * (boar ? 1.4 : 1), legH + 0.05, z, up, lo);
    const U = new Parts(), Lo = new Parts(), F = new Parts();
    if (boar) U.add(CYL(front ? 0.12 : 0.15, 0.07, up * 1.15, 7), color, [0, -up * 0.45, front ? 0.01 : -0.03], [1, 1, front ? 1.1 : 1.35]); // a muscled upper leg
    else {
      // the muscle where the leg meets the body (half inside it), then a slim leg
      U.add(SPH(9, 7), color, [0, up * 0.12, front ? 0.02 : -0.04], [0.17, up * 1.15, front ? 0.22 : 0.3]);
      U.add(CYL(0.065, 0.05, up * 0.9, 7), color, [0, -up * 0.55, 0]);
    }
    Lo.add(CYL(boar ? 0.065 : 0.045, boar ? 0.05 : 0.038, lo, 6), dark, [0, -lo / 2, 0]);
    F.add(SPH(8, 5), shade(dark, 0.8), [0, 0.02, 0.05], boar ? [0.15, 0.09, 0.2] : [0.13, 0.08, 0.2]);
    if (!boar) for (const tx of [-0.035, 0, 0.035]) F.add(SPH(4, 3), shade(dark, 0.6), [tx, 0.0, 0.14], [0.035, 0.03, 0.04]); // toes
    if (boar) F.add(CONE(0.05, 0.08, 4), 0x2a1a10, [0, -0.01, 0.12], 1, [Math.PI / 2, 0, 0]);                // a hoof
    U.bake(L.root); Lo.bake(L.joint); F.bake(L.end);
    L.front = front; body.add(L.root); legs.push(L);
  }
  const tail = pivot(0, 0.15, -0.75); trunk.add(tail);
  const Tl = new Parts(); Tl.add(CYL(boar ? 0.04 : 0.09, boar ? 0.05 : 0.11, boar ? 0.25 : 0.4, 6), boar ? dark : color, [0, 0, boar ? -0.12 : -0.18], 1, [Math.PI / 2, 0, 0]);
  Tl.bake(tail);
  const tail2 = pivot(0, 0, boar ? -0.24 : -0.36); tail.add(tail2);
  const T2 = new Parts();
  if (boar) T2.add(CONE(0.06, 0.12, 4), 0x2a1a10, [0, 0, -0.04], 1, [-Math.PI / 2, 0, 0]);                 // a tuft
  else { T2.add(SPH(8, 6), light, [0, -0.02, -0.2], [0.2, 0.2, 0.46]); T2.add(CONE(0.08, 0.2, 5), shade(light, 1.1), [0, -0.03, -0.46], 1, [-Math.PI / 2, 0, 0]); }
  T2.bake(tail2);
  tail.rotation.x = boar ? 0 : 0.5;
  g.scale.setScalar(scale);
  return { kind: 'quad', group: g, body, trunk, neck, head, jaw, ears, legs, tail, tail2, boar, height: (bodyY + 0.6) * scale, bodyY, phase: 0, deadT: 0, hurt: 0, look: 0, lookT: 0 };
}

function makeRat(color, scale = 1) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const legH = 0.28, bodyY = legH + 0.18, dark = shade(color, 0.75), pink = 0xd89a9a;
  const trunk = pivot(0, bodyY, 0); body.add(trunk);
  const Tr = new Parts();
  Tr.add(SPH(10, 7), color, [0, 0.02, -0.05], [0.44, 0.38, 0.9]);
  Tr.add(SPH(8, 6), color, [0, 0.04, -0.42], [0.42, 0.38, 0.45]);
  Tr.add(SPH(7, 4), shade(color, 1.25), [0, -0.12, 0], [0.3, 0.14, 0.6]);
  for (let i = 0; i < 4; i++) Tr.add(CONE(0.05, 0.12, 4), dark, [0, 0.2, 0.2 - i * 0.16], 1, [-1.2, 0, 0]);   // bristly back
  Tr.bake(trunk);
  const neck = pivot(0, 0.04, 0.42); trunk.add(neck);
  const head = pivot(0, 0, 0); neck.add(head);
  const Hd = new Parts();
  Hd.add(SPH(9, 6), color, [0, 0, 0.1], [0.3, 0.26, 0.32]);
  Hd.add(CONE(0.11, 0.3, 7), color, [0, -0.03, 0.34], [1, 0.85, 1], [Math.PI / 2, 0, 0]);
  Hd.add(SPH(5, 4), pink, [0, -0.03, 0.5], 0.06);
  for (const sx of [-1, 1]) { Hd.add(SPH(5, 4), 0x111111, [sx * 0.09, 0.06, 0.25], 0.05); for (const k of [-1, 1]) Hd.add(CUBE(), 0x2a2a2a, [sx * 0.1, -0.02 + k * 0.01, 0.42], [0.18, 0.006, 0.006], [0, sx * -0.3, k * 0.15]); } // eyes, whiskers
  Hd.bake(head);
  const jaw = pivot(0, -0.1, 0.25); head.add(jaw);
  const Jw = new Parts(); Jw.add(CONE(0.05, 0.2, 5), dark, [0, 0, 0.1], [1, 0.5, 1], [Math.PI / 2, 0, 0]); Jw.add(CUBE(), 0xffffee, [0, 0.03, 0.18], [0.05, 0.05, 0.02]); Jw.bake(jaw);
  const ears = [];
  for (const sx of [-1, 1]) { const e = pivot(sx * 0.12, 0.14, 0.06); head.add(e); const Er = new Parts(); Er.add(CYL(0.08, 0.08, 0.02, 9), pink, [0, 0.05, 0], 1, [Math.PI / 2, 0, 0]); Er.bake(e); ears.push(e); }
  const legs = [];
  for (const [x, z, front] of [[-0.15, 0.3, true], [0.15, 0.3, true], [-0.15, -0.3, false], [0.15, -0.3, false]]) {
    const L = limb(x, legH + 0.03, z, legH * 0.55, legH * 0.45);
    const U = new Parts(), Lo = new Parts(), F = new Parts();
    U.add(CYL(0.05, 0.04, legH * 0.55, 5), color, [0, -legH * 0.27, 0]); Lo.add(CYL(0.04, 0.03, legH * 0.45, 5), dark, [0, -legH * 0.22, 0]);
    F.add(SPH(5, 3), pink, [0, 0.01, 0.03], [0.1, 0.05, 0.14]);
    U.bake(L.root); Lo.bake(L.joint); F.bake(L.end);
    L.front = front; body.add(L.root); legs.push(L);
  }
  const tail = pivot(0, -0.05, -0.62); trunk.add(tail);
  const Tl = new Parts(); Tl.add(CYL(0.025, 0.04, 0.5, 5), pink, [0, 0, -0.25], 1, [Math.PI / 2, 0, 0]); Tl.bake(tail);
  const tail2 = pivot(0, 0, -0.5); tail.add(tail2);
  const T2 = new Parts(); T2.add(CYL(0.012, 0.025, 0.5, 5), pink, [0, 0, -0.25], 1, [Math.PI / 2, 0, 0]); T2.bake(tail2);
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
  const B = new Parts(), shell2 = shade(color, 1.2), under = 0xd8a060;
  B.add(SPH(14, 8), color, [0, 0.7, 0], [1.95, 0.8, 1.55]);
  B.add(SPH(12, 6), shell2, [0, 0.86, -0.02], [1.35, 0.5, 1.0]);
  for (let i = -2; i <= 2; i++) B.add(CONE(0.07, 0.18, 4), shade(color, 0.8), [i * 0.3, 0.98 - Math.abs(i) * 0.06, 0.1 - Math.abs(i) * 0.05], 1, [-0.3, 0, -i * 0.25]);  // knobs along the shell
  B.add(SPH(10, 5), under, [0, 0.56, 0], [1.7, 0.36, 1.35]);
  for (const sx of [-1, 1]) { B.add(CYL(0.035, 0.045, 0.3, 5), 0x2a2a2a, [sx * 0.25, 1.03, 0.52]); B.add(SPH(6, 5), 0x111111, [sx * 0.25, 1.22, 0.52], 0.13); }  // eyes on stalks
  B.bake(body);
  const legs = [];
  for (let i = 0; i < 6; i++) {
    const s = i < 3 ? -1 : 1, k = i % 3;
    const L = pivot(s * 0.75, 0.6, -0.35 + k * 0.35);
    const P = new Parts();
    // out and up to the knee, then out and down to a point
    P.add(CYL(0.05, 0.075, 0.55, 6), shade(color, 0.75), [s * 0.25, 0.1, 0], 1, [0, 0, -s * (Math.PI / 2 - 0.4)]);
    P.add(SPH(6, 4), shade(color, 0.65), [s * 0.47, 0.2, 0], 0.11);
    P.bake(L);
    const kn = pivot(s * 0.47, 0.2, 0); L.add(kn);
    const Q = new Parts(); Q.add(CONE(0.055, 0.62, 6), shade(color, 0.85), [s * 0.14, -0.28, 0], 1, [0, 0, -s * (Math.PI / 2 + 1.1)]); Q.bake(kn);
    body.add(L); legs.push(L);
  }
  const claws = [];
  for (const sx of [-1, 1]) {
    const C = pivot(sx * 0.55, 0.75, 0.6);
    const P = new Parts();
    P.add(CYL(0.09, 0.11, 0.6, 6), color, [0, 0, 0.3], 1, [Math.PI / 2, 0, 0]);
    P.add(SPH(9, 6), 0xd8703a, [0, 0, 0.78], [0.44, 0.34, 0.56]);
    for (let i = 0; i < 3; i++) P.add(CONE(0.03, 0.08, 4), 0xf0a060, [sx * 0.12, 0.1, 0.65 + i * 0.1], 1, [0, 0, -sx * 0.5]);
    P.bake(C);
    const pin = pivot(0, 0.1, 0.95);
    const Q = new Parts(); Q.add(CONE(0.12, 0.45, 5), 0xe08048, [0, 0, 0.2], [1.3, 0.6, 1], [Math.PI / 2, 0, 0]); Q.bake(pin);
    C.add(pin); C.userData.pin = pin;
    C.rotation.y = sx * -0.4; body.add(C); claws.push(C);
  }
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
    for (const e of m.eyes) e.scale.y = 0.2;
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
  for (const e of m.eyes) e.scale.y = blink ? 0.2 : 1;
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
