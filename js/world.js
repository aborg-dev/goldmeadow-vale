// World generation: terrain, water, vegetation, buildings, props, collision, map image.
import * as THREE from 'three';
import { REGIONS, CITY, cp } from './data.js';
import * as FX from './fx.js';
import { texturize } from './pixtex.js';

// ---------- wind ----------
export const windU = { value: 0 };
/** Make an (instanced) material sway in the wind. Vertices above `base` (local y) bend by `amp` per unit of height. */
function applyWind(mat, amp, base = 0) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = windU;
    sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 wip = vec3(0.0);
      #ifdef USE_INSTANCING
        wip = instanceMatrix[3].xyz;
      #endif
      float wh = max(0.0, position.y - (${base.toFixed(3)})) * ${amp.toFixed(4)};
      float wph = uWind * 1.7 + wip.x * 0.09 + wip.z * 0.07;
      float gust = 0.65 + 0.35 * sin(uWind * 0.35 + wip.x * 0.013);
      transformed.x += (sin(wph) + 0.35 * sin(wph * 2.7)) * wh * gust;
      transformed.z += (cos(wph * 0.8) * 0.6) * wh * gust;`);
  };
  mat.customProgramCacheKey = () => 'wind' + amp + '_' + base;
  return mat;
}
const smokeSources = [];

const SIZE = 640, HALF = SIZE / 2, SEG = 256;
const STEP = SIZE / SEG;
export const LAKE = { x: 10, z: 175, r: 50 };
export const QUARRY = { x: 160, z: -160 };
export const WATER_Y = 0;
export const BOUND = 285;

// ---------- noise ----------
function hash(x, z) { const h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, z) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < 4; i++) { s += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; }
  return s / 0.9375;
}
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const dist = (x, z, cx, cz) => Math.hypot(x - cx, z - cz);

// ---------- roads ----------
export const ROADS = [
  [[0, 0], [-60, -5], [-120, -15], [-210, -25]],
  [[0, 0], [60, 10], [120, 30], [178, 32]],
  [[0, 0], [4, 60], [-6, 116]],
  [[60, 10], [95, -55], [116, -106]],
  [[0, 0], [-1, -27]],
  [[-4, -16], [-14, -30], [-12, -55], [0, -85], [10, -100]], // north road to Valcrest
];
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
export function roadDist(x, z) {
  let m = 1e9;
  for (const r of ROADS) for (let i = 0; i < r.length - 1; i++) m = Math.min(m, segDist(x, z, r[i][0], r[i][1], r[i + 1][0], r[i + 1][1]));
  return m;
}

const FIELDS = [[95, 48, 117, 76], [127, 48, 152, 76]];
function inField(x, z) { for (const f of FIELDS) if (x > f[0] && x < f[2] && z > f[1] && z < f[3]) return true; return false; }

function flatten(h, x, z, cx, cz, r0, r1, target) {
  const t = smooth(r1, r0, dist(x, z, cx, cz));
  return h + (target - h) * t;
}

function rawHeight(x, z) {
  let h = 4 + (fbm(x * 0.008 + 10, z * 0.008 + 3) - 0.5) * 16 + (fbm(x * 0.035, z * 0.035) - 0.5) * 2.5;
  // hillier forest
  const dg = dist(x, z, -150, -20);
  if (dg < 120) h += (fbm(x * 0.02 + 5, z * 0.02) - 0.4) * 6 * smooth(120, 60, dg);
  const e = Math.max(Math.abs(x), Math.abs(z));
  if (e > 230) h += Math.pow((e - 230) / 40, 2) * 28 + (fbm(x * 0.05, z * 0.05) - 0.5) * 6 * smooth(230, 260, e);
  h = flatten(h, x, z, 0, 0, 42, 68, 3.5);
  h = flatten(h, x, z, 125, 45, 48, 75, 4);
  h = flatten(h, x, z, 190, 15, 26, 42, 4.5);
  h = flatten(h, x, z, -165, 165, 28, 45, 5);
  h = flatten(h, x, z, LAKE.x, LAKE.z, 66, 92, 3.5);
  h = flatten(h, x, z, 120, -112, 10, 22, 6);
  // Valcrest: a plateau for the city, a mound for the keep, and the sunken Undercroft
  h = flatten(h, x, z, CITY.x, CITY.z, 64, 86, CITY.ground);
  h = flatten(h, x, z, CITY.x, CITY.z - 42, 15, 23, CITY.ground + 3.5);
  h = flatten(h, x, z, CITY.x - 26, CITY.z - 28, 6, 10.5, CITY.ground - 3.8);
  const rd = roadDist(x, z);
  if (rd < 6) h = h * 0.7 + (h * 0.7 + 1.2) * 0.3 * smooth(6, 1, rd) + h * 0.3 * (1 - smooth(6, 1, rd));
  // lake basin
  const dl = dist(x, z, LAKE.x, LAKE.z);
  if (dl < 62) { const t = smooth(62, 28, dl); h = h * (1 - t) + (-4.5) * t; }
  // quarry pit
  const dq = dist(x, z, QUARRY.x, QUARRY.z);
  if (dq < 46) { const t = smooth(46, 27, dq); h = h * (1 - t) + (-3) * t; }
  return h;
}

// ---------- height grid ----------
const N = SEG + 1;
const heights = new Float32Array(N * N);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) heights[j * N + i] = rawHeight(-HALF + i * STEP, -HALF + j * STEP);

export function heightAt(x, z) {
  const fx = (x + HALF) / STEP, fz = (z + HALF) / STEP;
  let i = Math.floor(fx), j = Math.floor(fz);
  if (i < 0) i = 0; if (j < 0) j = 0; if (i > SEG - 1) i = SEG - 1; if (j > SEG - 1) j = SEG - 1;
  const u = Math.min(1, Math.max(0, fx - i)), v = Math.min(1, Math.max(0, fz - j));
  const a = heights[j * N + i], b = heights[j * N + i + 1], c = heights[(j + 1) * N + i], d = heights[(j + 1) * N + i + 1];
  // match the triangle split used by PlaneGeometry (a-c-b / c-d-b)
  if (u + v <= 1) return a + (b - a) * u + (c - a) * v;
  return d + (c - d) * (1 - u) + (b - d) * (1 - v);
}
export function isWater(x, z) { return dist(x, z, LAKE.x, LAKE.z) < LAKE.r + 2 && heightAt(x, z) < WATER_Y - 0.1; }

export function regionAt(x, z) {
  let best = null, bd = 1e9;
  for (const r of REGIONS) { const d = dist(x, z, r.c[0], r.c[1]); if (d < r.r && d / r.r < bd) { bd = d / r.r; best = r.name; } }
  return best;
}

// ---------- terrain colors ----------
const C = (hex) => new THREE.Color(hex);
const COL = {
  grass1: C(0x6a9a3c), grass2: C(0x4f8432), forest: C(0x3d6a2a), dirt: C(0x9a7d55), sand: C(0xc9b27c),
  mud: C(0x6e6045), rock: C(0x7d7a70), quarry: C(0x9a7350), field: C(0x7a5a38), meadow: C(0x8aaa44),
};
function terrainColor(x, z, h, out) {
  const n = fbm(x * 0.05 + 30, z * 0.05);
  out.copy(COL.grass1).lerp(COL.grass2, n);
  const dg = dist(x, z, -150, -20);
  if (dg < 125) out.lerp(COL.forest, smooth(125, 70, dg) * 0.85);
  const dh = dist(x, z, -165, 165);
  if (dh < 90) out.lerp(COL.forest, smooth(90, 50, dh) * 0.6);
  if (fbm(x * 0.02 - 40, z * 0.02 + 70) > 0.62) out.lerp(COL.meadow, 0.5);
  if (inField(x, z)) out.lerp(COL.field, 0.9);
  const dc = dist(x, z, 190, 15);
  if (dc < 30) out.lerp(COL.dirt, smooth(30, 15, dc) * 0.6);
  const dhc = dist(x, z, -165, 165);
  if (dhc < 30) out.lerp(COL.dirt, smooth(30, 15, dhc) * 0.5);
  const rd = roadDist(x, z);
  if (rd < 4.5) out.lerp(COL.dirt, smooth(4.5, 2.2, rd));
  const dv = dist(x, z, 0, 0);
  if (dv < 18) out.lerp(COL.dirt, smooth(18, 10, dv) * 0.7);
  if (h > 16) out.lerp(COL.rock, smooth(16, 26, h));
  const dl = dist(x, z, LAKE.x, LAKE.z);
  if (dl < 64) { if (h < 1.4) out.lerp(COL.sand, smooth(1.4, 0.3, h)); if (h < -0.8) out.lerp(COL.mud, smooth(-0.8, -3, h)); }
  const dq = dist(x, z, QUARRY.x, QUARRY.z);
  if (dq < 50) out.lerp(COL.quarry, smooth(50, 30, dq));
  const dcity = dist(x, z, CITY.x, CITY.z);
  if (dcity < 70) cityColor(x - CITY.x, z - CITY.z, dcity, out);
  out.multiplyScalar(0.92 + hash(Math.floor(x * 0.5), Math.floor(z * 0.5)) * 0.12);
  return out;
}

const CC = { cobble: C(0x6e695f), cobble2: C(0x5f5b53), plaza: C(0x8a8274), avenue: C(0x7c7568), park: C(0x5a8f36), yard: C(0x7d6a4c), under: C(0x45423c), keep: C(0x777268) };
function cityColor(lx, lz, d, out) {
  const k = smooth(66, 58, d);
  if (k <= 0) return;
  const c = new THREE.Color();
  // cobbles with a coarse checker so the stone reads as paving
  c.copy(((Math.floor(lx / 2.6) + Math.floor(lz / 2.6)) & 1) ? CC.cobble : CC.cobble2);
  const avenue = (Math.abs(lx) < 5 && (lz > 15 || (lz < -15 && lz > -30))) || (Math.abs(lz) < 5 && Math.abs(lx) > 15 && Math.abs(lx) < 30);
  if (avenue) c.copy(CC.avenue);
  const dp = Math.hypot(lx, lz);
  if (dp < 18) c.copy(CC.plaza).multiplyScalar(dp > 16 || (dp > 5.5 && dp < 6.5) ? 0.82 : 1);
  if (Math.hypot(lx - 26, lz + 26) < 12.5) c.copy(CC.park);
  if (lx > -28 && lx < -8 && lz > 17 && lz < 30) c.copy(CC.yard);
  if (Math.hypot(lx + 26, lz + 28) < 10.5) c.copy(CC.under);
  if (Math.hypot(lx, lz + 42) < 16) c.copy(CC.keep);
  out.lerp(c, k);
}

// ---------- collision ----------
const boxes = []; // {x0,x1,z0,z1}
const CELL = 8;
const circleGrid = new Map(); // key -> [{x,z,r}]
function addCircle(x, z, r) {
  const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
  if (!circleGrid.has(k)) circleGrid.set(k, []);
  circleGrid.get(k).push({ x, z, r });
}
function addBox(cx, cz, w, d) { boxes.push({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2 }); }

export function collide(p, r) {
  // boxes
  for (const b of boxes) {
    if (p.x + r < b.x0 || p.x - r > b.x1 || p.z + r < b.z0 || p.z - r > b.z1) continue;
    const cx = Math.max(b.x0, Math.min(p.x, b.x1)), cz = Math.max(b.z0, Math.min(p.z, b.z1));
    const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
    if (d2 > 0.0001) {
      const d = Math.sqrt(d2);
      if (d < r) { p.x += dx / d * (r - d); p.z += dz / d * (r - d); }
    } else {
      // inside: push out on shortest axis
      const opts = [[b.x0 - r - p.x, 0], [b.x1 + r - p.x, 0], [0, b.z0 - r - p.z], [0, b.z1 + r - p.z]];
      opts.sort((a, c) => Math.abs(a[0] + a[1]) - Math.abs(c[0] + c[1]));
      p.x += opts[0][0]; p.z += opts[0][1];
    }
  }
  const gx = Math.floor(p.x / CELL), gz = Math.floor(p.z / CELL);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const arr = circleGrid.get((gx + i) + ',' + (gz + j));
    if (!arr) continue;
    for (const c of arr) {
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), m = c.r + r;
      if (d < m && d > 0.0001) { p.x += dx / d * (m - d); p.z += dz / d * (m - d); }
    }
  }
  p.x = Math.max(-BOUND, Math.min(BOUND, p.x));
  p.z = Math.max(-BOUND, Math.min(BOUND, p.z));
}

// ---------- instanced box collector ----------
const BOXLIST = [];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();
function box(x, y, z, sx, sy, sz, color, ry = 0, rx = 0, rz = 0) { BOXLIST.push([x, y, z, sx, sy, sz, color, ry, rx, rz]); }
// local->world helper for a rotated frame
function frame(ox, oz, rot) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return (lx, lz) => [ox + lx * c + lz * s, oz - lx * s + lz * c];
}

const EMISSIVE = [];
function glow(x, y, z, sx, sy, sz, color) { EMISSIVE.push([x, y, z, sx, sy, sz, color]); }

// ---------- builders ----------
let scene;
const lambert = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, ...extra });

function gableGeo(w, d, h) {
  const W = w / 2, D = d / 2;
  const v = [
    -W, 0, -D, -W, 0, D, 0, h, D, -W, 0, -D, 0, h, D, 0, h, -D, // left slope
    W, 0, D, W, 0, -D, 0, h, -D, W, 0, D, 0, h, -D, 0, h, D, // right slope
    -W, 0, D, W, 0, D, 0, h, D, // front gable
    W, 0, -D, -W, 0, -D, 0, h, -D, // back gable
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

function building(x, z, w, d, h, rot, o = {}) {
  const wall = o.wall ?? 0xd8c9a8, roof = o.roof ?? 0x8a3a2a, beam = o.beam ?? 0x4a3222;
  const y0 = Math.min(heightAt(x - w / 2, z - d / 2), heightAt(x + w / 2, z - d / 2), heightAt(x - w / 2, z + d / 2), heightAt(x + w / 2, z + d / 2), heightAt(x, z));
  const f = frame(x, z, rot);
  const by = y0 - 2;
  let [cx, cz] = f(0, 0);
  box(cx, by + (h + 2) / 2, cz, w, h + 2, d, wall, rot);
  // stone foundation
  box(cx, y0 + 0.3, cz, w + 0.3, 0.6, d + 0.3, 0x777068, rot);
  // corner posts and beams
  for (const [lx, lz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) {
    const [px, pz] = f(lx, lz); box(px, y0 + h / 2, pz, 0.45, h, 0.45, beam, rot);
  }
  for (const s of [-1, 1]) {
    let [px, pz] = f(0, s * d / 2); box(px, y0 + h * 0.55, pz, w, 0.3, 0.5, beam, rot);
    [px, pz] = f(s * w / 2, 0); box(px, y0 + h * 0.55, pz, 0.5, 0.3, d, beam, rot);
    [px, pz] = f(0, s * d / 2); box(px, y0 + h - 0.1, pz, w, 0.3, 0.5, beam, rot);
  }
  // door
  [cx, cz] = f(0, d / 2 + 0.05); box(cx, y0 + 1.2, cz, 1.6, 2.4, 0.25, 0x3a2414, rot);
  // windows
  for (const lx of [-w / 4, w / 4]) { const [px, pz] = f(lx, d / 2 + 0.05); glow(px, y0 + h * 0.72, pz, 1.0, 0.9, 0.2, 0xffd27a); }
  for (const s of [-1, 1]) { const [px, pz] = f(s * (w / 2 + 0.05), 0); glow(px, y0 + h * 0.72, pz, 0.2, 0.9, 1.0, 0xffd27a); }
  // roof
  const rh = o.roofH ?? Math.min(w, d) * 0.55;
  const roofMesh = new THREE.Mesh(gableGeo(w + 1.4, d + 1.2, rh), lambert(roof, { side: THREE.DoubleSide, flatShading: true }));
  roofMesh.position.set(x, y0 + h, z); roofMesh.rotation.y = rot + (o.ridgeX ? Math.PI / 2 : 0);
  if (o.ridgeX) roofMesh.geometry = gableGeo(d + 1.2, w + 1.4, rh);
  roofMesh.castShadow = true; roofMesh.receiveShadow = true;
  scene.add(roofMesh);
  // chimney
  if (o.chimney) { const [px, pz] = f(w / 4, -d / 4); box(px, y0 + h + rh * 0.6, pz, 0.9, rh * 1.2, 0.9, 0x6a625a, rot); smokeSources.push({ x: px, y: y0 + h + rh * 1.2 + 0.1, z: pz, chimney: true }); }
  const odd = Math.abs(Math.round(rot / (Math.PI / 2))) % 2 === 1;
  addBox(x, z, odd ? d : w, odd ? w : d);
  return y0;
}

function fence(x1, z1, x2, z2, color = 0x7a5a3a) {
  const len = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.round(len / 2.5));
  const ang = Math.atan2(x2 - x1, z2 - z1);
  for (let i = 0; i <= n; i++) {
    const x = x1 + (x2 - x1) * i / n, z = z1 + (z2 - z1) * i / n;
    box(x, heightAt(x, z) + 0.6, z, 0.25, 1.3, 0.25, color);
  }
  for (let i = 0; i < n; i++) {
    const xa = x1 + (x2 - x1) * (i + 0.5) / n, za = z1 + (z2 - z1) * (i + 0.5) / n;
    const y = heightAt(xa, za);
    box(xa, y + 0.95, za, 0.12, 0.14, len / n, color, ang);
    box(xa, y + 0.5, za, 0.12, 0.14, len / n, color, ang);
  }
}

function tent(x, z, r, h, color, rot = 0) {
  const y = heightAt(x, z);
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 4), lambert(color, { flatShading: true }));
  m.position.set(x, y + h / 2 - 0.1, z); m.rotation.y = rot + Math.PI / 4;
  m.castShadow = true; m.receiveShadow = true; scene.add(m);
  addCircle(x, z, r * 0.75);
}

const flames = [];
function campfire(x, z, light = true) {
  const y = heightAt(x, z);
  for (let i = 0; i < 4; i++) box(x, y + 0.2, z, 0.25, 0.25, 1.6, 0x4a3020, i * Math.PI / 4);
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; box(x + Math.cos(a) * 1.1, y + 0.15, z + Math.sin(a) * 1.1, 0.45, 0.35, 0.45, 0x777777, a); }
  const fl = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.4, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff8a2a).multiplyScalar(1.8), transparent: true, opacity: 0.92 }));
  fl.position.set(x, y + 0.9, z); scene.add(fl);
  const fl2 = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.9, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe07a).multiplyScalar(2.4) }));
  fl2.position.set(x, y + 0.75, z); scene.add(fl2);
  flames.push(fl, fl2);
  smokeSources.push({ x, y: y + 1.6, z, fire: true });
  if (light) { const L = new THREE.PointLight(0xff9a40, 30, 18, 1.6); L.position.set(x, y + 2, z); scene.add(L); flames.push(L); }
}

const lightSpots = [];
function lampPost(x, z) {
  const y = heightAt(x, z);
  lightSpots.push({ x: x + 0.8, y: y + 2.9, z });
  box(x, y + 1.8, z, 0.22, 3.6, 0.22, 0x2a2a2a);
  box(x + 0.4, y + 3.5, z, 0.9, 0.12, 0.12, 0x2a2a2a);
  glow(x + 0.8, y + 3.15, z, 0.4, 0.5, 0.4, 0xffd27a);
}

function crate(x, z, s = 1, color = 0x8a6a40, ry = 0, stackY = 0) {
  // sit on the lowest corner so the crate never floats on a slope (the uphill side sinks in a little)
  const h = s / 2, y = Math.min(heightAt(x - h, z - h), heightAt(x + h, z - h), heightAt(x - h, z + h), heightAt(x + h, z + h));
  box(x, y + s / 2 + stackY, z, s, s, s, color, ry);
}

function cart(x, z, rot) {
  const y = heightAt(x, z), f = frame(x, z, rot);
  let [cx, cz] = f(0, 0);
  box(cx, y + 1.0, cz, 1.8, 0.7, 2.6, 0x6a4a2a, rot);
  for (const [lx, lz] of [[-1, -0.8], [1, -0.8], [-1, 0.8], [1, 0.8]]) {
    const [px, pz] = f(lx, lz); box(px, y + 0.5, pz, 0.2, 1.0, 1.0, 0x3a2a1a, rot);
  }
  [cx, cz] = f(0, 0); box(cx, y + 1.45, cz, 1.5, 0.3, 2.2, 0x6a6a6a, rot);
}

// ---------- vegetation ----------
function placeVegetation() {
  const pines = [], oaks = [], rocks = [], bushes = [];
  const rnd = (() => { let s = 1337; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
  const blocked = (x, z) => {
    if (roadDist(x, z) < 6) return true;
    if (dist(x, z, 0, 0) < 58) return true;
    if (dist(x, z, 125, 40) < 62) return true;
    if (dist(x, z, 190, 15) < 30) return true;
    if (dist(x, z, LAKE.x, LAKE.z) < 64) return true;
    if (dist(x, z, QUARRY.x, QUARRY.z) < 52) return true;
    if (dist(x, z, -165, 165) < 34) return true;
    if (dist(x, z, 118, -112) < 16) return true;
    if (dist(x, z, -15, 115) < 14) return true;
    if (dist(x, z, CITY.x, CITY.z) < 82) return true;
    return false;
  };
  for (let gx = -280; gx <= 280; gx += 4.5) for (let gz = -280; gz <= 280; gz += 4.5) {
    const x = gx + (rnd() - 0.5) * 4, z = gz + (rnd() - 0.5) * 4;
    if (blocked(x, z)) continue;
    const dg = dist(x, z, -150, -20), dh = dist(x, z, -165, 165);
    let dens = 0.035 + (fbm(x * 0.015 + 100, z * 0.015) > 0.58 ? 0.25 : 0);
    if (dg < 115) dens = Math.max(dens, 0.3 * smooth(115, 70, dg) + 0.04);
    if (dh < 85) dens = Math.max(dens, 0.32 * smooth(85, 45, dh));
    const e = Math.max(Math.abs(x), Math.abs(z));
    if (e > 240) dens = 0.3;
    const h = heightAt(x, z);
    if (h > 30) continue;
    const r = rnd();
    if (r < dens) {
      const s = 0.8 + rnd() * 0.7;
      const pineChance = dg < 120 ? 0.65 : (e > 240 ? 0.8 : 0.3);
      (rnd() < pineChance ? pines : oaks).push([x, h, z, s, rnd()]);
      if (e < 245) addCircle(x, z, 0.55 * s);
    } else if (r < dens + 0.02) rocks.push([x, h, z, 0.5 + rnd() * 1.4, rnd()]);
    else if (r < dens + 0.06) bushes.push([x, h, z, 0.5 + rnd() * 0.6, rnd()]);
  }
  const col = new THREE.Color();
  const make = (geo, mat, list, fn) => {
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((t, i) => { fn(t, i, m); });
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.castShadow = true; m.receiveShadow = true; scene.add(m); return m;
  };
  const setM = (m, i, x, y, z, sx, sy, sz, ry = 0) => {
    _e.set(0, ry, 0); _q.setFromEuler(_e); _p.set(x, y, z); _s.set(sx, sy, sz);
    _m.compose(_p, _q, _s); m.setMatrixAt(i, _m);
  };
  const trunks = pines.concat(oaks);
  // trunks: tall and dark, like old northern forest
  make(new THREE.CylinderGeometry(0.2, 0.38, 1, 7), texturize(lambert(0x4a3524), 'bark'), trunks, (t, i, m) => setM(m, i, t[0], t[1] + 2.4 * t[3], t[2], t[3], 5 * t[3], t[3]));
  // pines: four stacked tiers of needles, each a touch lighter toward the top
  const pineGeo = new THREE.ConeGeometry(1.9, 3.6, 8);
  [[3.0, 1.15, 1.0, 0.035], [4.8, 0.92, 0.9, 0.045], [6.5, 0.7, 0.8, 0.055], [8.0, 0.46, 0.7, 0.065]].forEach(([y, sc, sy, amp], tier) => {
    make(pineGeo, texturize(applyWind(lambert(0xffffff, { flatShading: true }), amp, -1.8), 'leaves'), pines, (t, i, m) => {
      setM(m, i, t[0], t[1] + y * t[3], t[2], t[3] * sc, t[3] * sy, t[3] * sc, t[4] * 6 + tier);
      m.setColorAt(i, col.setHSL(0.31 + t[4] * 0.04, 0.32 + tier * 0.03, 0.14 + t[4] * 0.06 + tier * 0.018));
    });
  });
  // broadleaf trees: a big main canopy plus a smaller offset crown
  const leafGeo = new THREE.IcosahedronGeometry(2.3, 1);
  make(leafGeo, texturize(applyWind(lambert(0xffffff, { flatShading: true }), 0.04, -2.3), 'leaves'), oaks, (t, i, m) => {
    setM(m, i, t[0], t[1] + 5.6 * t[3], t[2], t[3] * 1.25, t[3] * 1.0, t[3] * 1.25, t[4] * 6);
    m.setColorAt(i, col.setHSL(0.2 + t[4] * 0.07, 0.42, 0.22 + t[4] * 0.08));
  });
  make(leafGeo, texturize(applyWind(lambert(0xffffff, { flatShading: true }), 0.05, -2.3), 'leaves'), oaks, (t, i, m) => {
    const a = t[4] * 20;
    setM(m, i, t[0] + Math.cos(a) * 1.2 * t[3], t[1] + 7.2 * t[3], t[2] + Math.sin(a) * 1.2 * t[3], t[3] * 0.8, t[3] * 0.7, t[3] * 0.8, t[4] * 4);
    m.setColorAt(i, col.setHSL(0.21 + t[4] * 0.07, 0.45, 0.26 + t[4] * 0.08));
  });
  make(new THREE.DodecahedronGeometry(1, 0), texturize(lambert(0xffffff, { flatShading: true }), 'rock'), rocks, (t, i, m) => {
    setM(m, i, t[0], t[1] + 0.2 * t[3], t[2], t[3], t[3] * 0.7, t[3] * 1.2, t[4] * 6);
    m.setColorAt(i, col.setHSL(0.1, 0.06, 0.4 + t[4] * 0.12));
  });
  make(new THREE.IcosahedronGeometry(1, 1), texturize(applyWind(lambert(0xffffff, { flatShading: true }), 0.06, -1), 'leaves'), bushes, (t, i, m) => {
    setM(m, i, t[0], t[1] + 0.4 * t[3], t[2], t[3] * 1.3, t[3], t[3] * 1.3, t[4] * 6);
    m.setColorAt(i, col.setHSL(0.24 + t[4] * 0.06, 0.4, 0.2 + t[4] * 0.08));
  });
  return { pines, oaks };
}

// ---------- locations ----------
function buildVillage() {
  building(-15, -13, 14, 10, 5, 0, { wall: 0xe0d2b0, roof: 0x6a3a2a, chimney: true }); // inn
  building(18, -14, 10, 8, 4.2, 0, { wall: 0xb8ab90, roof: 0x4a4a52, chimney: true }); // smithy
  building(-29, 17, 7, 7, 3.6, Math.PI / 2, { roof: 0x8a5a2a });
  building(28, 18, 7, 7, 3.6, -Math.PI / 2, { roof: 0x7a3a3a });
  building(-15, 31, 7, 8, 3.6, Math.PI, { roof: 0x6a4a2a });
  building(31, -1, 7, 7, 3.6, -Math.PI / 2, { roof: 0x8a5a2a });
  building(14, 34, 8, 7, 3.6, Math.PI, { roof: 0x7a3a3a });
  // chapel
  const cy = building(-2, -38, 9, 15, 5.5, 0, { wall: 0xd8d2c4, roof: 0x4a4a5a });
  box(-2, cy + 7, -44.5, 3.6, 14, 3.6, 0xd0cabb);
  const sp = new THREE.Mesh(new THREE.ConeGeometry(2.8, 5, 4), lambert(0x4a4a5a, { flatShading: true }));
  sp.position.set(-2, cy + 16.5, -44.5); sp.rotation.y = Math.PI / 4; sp.castShadow = true; scene.add(sp);
  glow(-2, cy + 12, -42.6, 1.0, 1.4, 0.2, 0xfff0c0);
  // graveyard
  fence(9, -36, 22, -36); fence(22, -36, 22, -22); fence(9, -36, 9, -28);
  for (let i = 0; i < 9; i++) { const x = 11.5 + (i % 3) * 4, z = -33.5 + Math.floor(i / 3) * 3.2; box(x, heightAt(x, z) + 0.5, z, 0.9, 1.1, 0.25, 0x8a8a8a); }
  // smithy anvil + forge
  box(20, heightAt(20, -6) + 0.45, -6, 1.2, 0.9, 0.6, 0x333333);
  box(23, heightAt(23, -8) + 0.6, -8, 2, 1.2, 2, 0x6a5a50); glow(23, heightAt(23, -8) + 1.25, -8, 1.4, 0.1, 1.4, 0xff6a20);
  // well
  const wy = heightAt(-3, 4);
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; box(-3 + Math.cos(a) * 1.3, wy + 0.5, 4 + Math.sin(a) * 1.3, 0.9, 1.0, 0.5, 0x8a8478, -a); }
  box(-4.3, wy + 1.6, 4, 0.2, 3.2, 0.2, 0x5a3e26); box(-1.7, wy + 1.6, 4, 0.2, 3.2, 0.2, 0x5a3e26);
  const wr = new THREE.Mesh(gableGeo(3.4, 2.6, 1.1), lambert(0x6a3a2a, { side: THREE.DoubleSide }));
  wr.position.set(-3, wy + 3.1, 4); wr.rotation.y = Math.PI / 2; scene.add(wr);
  addCircle(-3, 4, 1.6);
  // market stall for Gerta
  const sy = heightAt(9, 11);
  box(9, sy + 0.5, 10.5, 4, 1, 1.2, 0x7a5a3a);
  for (const dx of [-2, 2]) for (const dz of [9.5, 12]) box(9 + dx, sy + 1.4, dz, 0.18, 2.8, 0.18, 0x5a3e26);
  box(9, sy + 2.9, 10.8, 4.6, 0.12, 3.2, 0xb03a2a, 0, 0.15);
  crate(12.5, 12, 0.9); crate(12.5, 12, 0.7, 0x9a7a4a, 0.4, 0.9); crate(5.5, 12, 0.8);
  addBox(9, 10.8, 4.4, 2);
  // tanner racks
  for (const [x, z] of [[-24, 0], [-24, 8]]) {
    const y = heightAt(x, z);
    box(x, y + 1.2, z - 1.5, 0.2, 2.4, 0.2, 0x5a3e26); box(x, y + 1.2, z + 1.5, 0.2, 2.4, 0.2, 0x5a3e26);
    box(x, y + 2.3, z, 0.15, 0.15, 3.2, 0x5a3e26);
    box(x, y + 1.5, z, 0.08, 1.5, 2.6, 0x8a6a4a);
  }
  // lamps and crates around
  for (const [x, z] of [[6, -2], [-7, 8], [7, 18], [-8, -22], [5, -22], [-40, -4], [40, 8]]) lampPost(x, z);
  crate(-7, -6.5, 1); crate(-6, -6.2, 0.8, 0x7a5a30, 0.5); crate(-22, -6, 1); crate(-20.8, -6.4, 0.9, 0x8a6a40, 0.3);
  // fence along edge of village (partial)
  fence(-42, 24, -30, 40); fence(30, 40, 44, 24);
  // signpost
  signpost(38, 6); signpost(-40, -6); signpost(6, 46);
}

function signpost(x, z) {
  const y = heightAt(x, z);
  box(x, y + 1.4, z, 0.2, 2.8, 0.2, 0x5a3e26);
  box(x + 0.6, y + 2.4, z, 1.3, 0.35, 0.08, 0x8a6a40, 0.2);
  box(x - 0.5, y + 1.9, z, 1.2, 0.35, 0.08, 0x8a6a40, -0.3);
}

function buildFarm() {
  building(106, 12, 10, 8, 4, 0, { wall: 0xe8dcc0, roof: 0x7a4a2a, chimney: true });
  building(142, 12, 11, 13, 5.5, 0, { wall: 0x9a3a2a, roof: 0x4a3a32, beam: 0xe0d0b0 });
  for (const f of FIELDS) {
    const [x0, z0, x1, z1] = f;
    fence(x0 - 1, z0 - 1, x1 + 1, z0 - 1); fence(x0 - 1, z1 + 1, x1 + 1, z1 + 1);
    fence(x0 - 1, z0 - 1, x0 - 1, z1 + 1); fence(x1 + 1, z0 - 1, x1 + 1, z0 + (z1 - z0) / 2 - 3); fence(x1 + 1, z0 + (z1 - z0) / 2 + 3, x1 + 1, z1 + 1);
    const golden = f === FIELDS[1];
    for (let z = z0 + 1.5; z < z1 - 0.5; z += 2.2) {
      for (let x = x0 + 1; x < x1 - 1; x += 3) {
        const y = heightAt(x + 1.3, z);
        box(x + 1.3, y + 0.35, z, 2.6, 0.7, 0.8, golden ? 0xc8a84a : 0x5a9a3a);
      }
    }
  }
  // haystacks
  for (const [x, z] of [[125, 22], [128, 25], [156, 30], [120, 84]]) {
    const y = heightAt(x, z);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.7, 2.2, 8), lambert(0xd8b85a, { flatShading: true }));
    m.position.set(x, y + 1.1, z); m.castShadow = true; scene.add(m); addCircle(x, z, 1.6);
    const c = new THREE.Mesh(new THREE.ConeGeometry(1.5, 1.2, 8), lambert(0xd8b85a, { flatShading: true }));
    c.position.set(x, y + 2.8, z); scene.add(c);
  }
  // scarecrow
  const y = heightAt(140, 62);
  box(140, y + 1.5, 62, 0.2, 3, 0.2, 0x5a3e26); box(140, y + 2.4, 62, 2.4, 0.2, 0.2, 0x5a3e26);
  box(140, y + 2.0, 62, 0.8, 1.0, 0.4, 0x6a5a8a); box(140, y + 2.95, 62, 0.5, 0.5, 0.5, 0xd8c070);
  cart(116, 20, 0.4);
  crate(118, 34, 1); crate(119.1, 34.2, 0.8, 0x7a5a30, 0.3);
}

function buildBanditCamp() {
  for (const [x, z, c] of [[182, 8, 0x8a2a2a], [198, 18, 0x6a2a2a], [186, 32, 0x7a5a3a], [202, 2, 0x8a2a2a], [174, 24, 0x6a4a3a]]) tent(x, z, 2.8, 3.4, c, x);
  campfire(190, 18);
  for (const [x, z] of [[195, 30], [180, 0], [205, 22]]) { crate(x, z, 1.1); crate(x + 1.2, z + 0.2, 0.9, 0x6a4a2a, 0.5); }
  cart(170, 6, 1.2);
  // cutpurse lookout
  for (const [x, z] of [[180, -30], [192, -22]]) tent(x, z, 2.4, 3, 0x5a3a2a, z);
  campfire(186, -26, false);
}

function buildLake() {
  // dock
  for (let i = 0; i < 9; i++) { const z = 124 + i * 1.6; box(-3, 0.45, z, 3, 0.18, 1.4, 0x8a6a48); }
  for (const z of [124, 130, 136]) for (const dx of [-1.4, 1.4]) box(-3 + dx, -0.6, z, 0.3, 2.4, 0.3, 0x5a3e26);
  building(-22, 110, 6, 6, 3.2, Math.PI / 2, { roof: 0x5a6a4a, wall: 0xc8b898 });
  box(-14, heightAt(-14, 117) + 0.4, 117, 1.6, 0.8, 1, 0x7a5a3a); // bench
  for (const [x, z] of [[-8, 112], [-6, 113]]) crate(x, z, 0.8, 0x6a5a40);
  // fishing nets rack
  const y = heightAt(-18, 121);
  box(-19.5, y + 1, 121, 0.15, 2, 0.15, 0x5a3e26); box(-16.5, y + 1, 121, 0.15, 2, 0.15, 0x5a3e26);
  box(-18, y + 1.3, 121, 3, 1.3, 0.05, 0x9a9a7a);
  // reeds
  for (let i = 0; i < 70; i++) {
    const a = i / 70 * Math.PI * 2 + Math.sin(i * 7) * 0.2, r = LAKE.r - 1 + Math.sin(i * 13) * 2;
    const x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r;
    if (Math.abs(x + 3) < 4 && z < 140) continue;
    box(x, heightAt(x, z) + 0.6, z, 0.12, 1.4 + (i % 3) * 0.3, 0.12, 0x6a8a3a, 0, (i % 5 - 2) * 0.1);
  }
}

function buildQuarry() {
  // scaffolds & carts
  for (const [x, z, r] of [[140, -138, 0.7], [185, -142, -0.6], [182, -185, 2.4], [136, -178, -2.2]]) {
    const y = heightAt(x, z);
    for (const dx of [-1.5, 1.5]) for (const dz of [-1.5, 1.5]) box(x + dx, y + 2, z + dz, 0.3, 4, 0.3, 0x6a4a2a);
    box(x, y + 4, z, 3.6, 0.25, 3.6, 0x8a6a40);
  }
  cart(152, -150, 0.3); cart(170, -175, 1.8); cart(158, -182, -0.4); cart(125, -118, 1);
  // ore piles
  for (const [x, z] of [[165, -150], [150, -168], [175, -158]]) {
    const y = heightAt(x, z);
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(1.6, 0), lambert(0x6a5a4a, { flatShading: true }));
    m.position.set(x, y + 0.4, z); m.scale.y = 0.6; m.castShadow = true; scene.add(m); addCircle(x, z, 1.4);
  }
  // tunnel mouth
  const tx = 174, tz = -186, ty = heightAt(tx, tz), ta = Math.atan2(QUARRY.x - tx, QUARRY.z - tz);
  const tf = frame(tx, tz, ta);
  for (const sx of [-2, 2]) { const [px, pz] = tf(sx, 0); box(px, ty + 1.2, pz, 0.6, 5, 0.6, 0x6a4a2a, ta); }
  { const [px, pz] = tf(0, 0); box(px, ty + 3.6, pz, 5.2, 0.6, 0.7, 0x6a4a2a, ta); }
  { const [px, pz] = tf(0, -0.6); box(px, ty + 1.2, pz, 3.6, 4.6, 0.4, 0x0a0806, ta); }
  { const [px, pz] = tf(0, -2); box(px, ty + 1, pz, 7, 7, 3, 0x7a6a58, ta); }
  // lanterns
  for (const [x, z] of [[150, -160], [170, -165], [162, -178], [175, -150]]) lampPost(x, z);
  campfire(166, -176, true);
  // Dunstan's camp
  tent(124, -106, 2.6, 3.2, 0x7a6a4a, 0.4);
  crate(114, -108, 1); crate(115, -109, 0.8, 0x7a5a30, 0.5, 0); crate(113, -116, 1);
  campfire(118, -118, false);
  signpost(110, -100);
}

function buildHideout() {
  const cx = -165, cz = 165, R = 30;
  for (let i = 0; i < 64; i++) {
    const a = i / 64 * Math.PI * 2;
    if (a > 5.2 && a < 5.75) continue; // gate facing NE
    const x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R;
    box(x, heightAt(x, z) + 2, z, 1.2, 4 + (i % 2) * 0.6, 1.2, 0x6a4a2a, -a);
    addCircle(x, z, 1.4);
  }
  for (const [x, z, c] of [[-155, 152, 0x6a2a2a], [-180, 155, 0x7a3a2a], [-150, 175, 0x5a2a2a], [-165, 182, 0x6a4a3a]]) tent(x, z, 3, 3.6, c, x);
  tent(-176, 180, 4.5, 5, 0x8a0a0a, 0.3);
  campfire(-163, 165);
  for (const [x, z] of [[-170, 150], [-145, 160], [-158, 185]]) { crate(x, z, 1.2); crate(x + 1.1, z + 0.4, 0.9, 0x6a4a2a, 0.4); }
}

// ---------- map image ----------
function buildMapCanvas(trees) {
  const res = 512, cv = document.createElement('canvas'); cv.width = cv.height = res;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(res, res);
  const c = new THREE.Color();
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    const x = -HALF + (i + 0.5) / res * SIZE, z = -HALF + (j + 0.5) / res * SIZE;
    const h = heightAt(x, z);
    terrainColor(x, z, h, c);
    if (isWater(x, z) || (dist(x, z, LAKE.x, LAKE.z) < LAKE.r && h < 0)) c.setRGB(0.22, 0.42, 0.62);
    const shade = 0.85 + Math.min(0.3, Math.max(-0.3, (heightAt(x + 2, z - 2) - h) * -0.12));
    const k = (j * res + i) * 4;
    img.data[k] = Math.min(255, c.r * 255 * shade); img.data[k + 1] = Math.min(255, c.g * 255 * shade); img.data[k + 2] = Math.min(255, c.b * 255 * shade); img.data[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  ctx.fillStyle = 'rgba(20,50,15,0.55)';
  for (const t of trees) { const px = (t[0] + HALF) / SIZE * res, pz = (t[2] + HALF) / SIZE * res; ctx.beginPath(); ctx.arc(px, pz, 1.4, 0, 7); ctx.fill(); }
  drawCityOnMap(ctx, res);
  ctx.fillStyle = '#3a2a1a';
  for (const b of boxes) {
    ctx.fillRect((b.x0 + HALF) / SIZE * res, (b.z0 + HALF) / SIZE * res, (b.x1 - b.x0) / SIZE * res, (b.z1 - b.z0) / SIZE * res);
  }
  return cv;
}

// ---------- Valcrest ----------
export const cityFx = { crystals: [], fountain: null, banners: [], pigeonsSpot: null };
const STONE = 0xb4ad9c, STONE_D = 0x8f897b, SLATE = 0x3e4f72, ROYAL = 0x23407a;
let bannerTex = null;
function makeBannerTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 160;
  const x = c.getContext('2d');
  x.fillStyle = '#23407a'; x.fillRect(0, 0, 64, 160);
  x.fillStyle = '#d8b44a'; x.fillRect(0, 0, 64, 8); x.fillRect(0, 0, 5, 160); x.fillRect(59, 0, 5, 160);
  // swallowtail bottom
  x.fillStyle = 'rgba(0,0,0,1)'; x.globalCompositeOperation = 'destination-out';
  x.beginPath(); x.moveTo(0, 160); x.lineTo(32, 132); x.lineTo(64, 160); x.fill();
  x.globalCompositeOperation = 'source-over';
  // emblem: a golden crown over a rising sun
  x.fillStyle = '#e8c45a'; x.strokeStyle = '#8a6a1a'; x.lineWidth = 2;
  x.beginPath(); x.arc(32, 78, 16, Math.PI, 0); x.fill(); x.stroke();
  for (let i = 0; i < 7; i++) { const a = Math.PI + i * Math.PI / 6; x.beginPath(); x.moveTo(32 + Math.cos(a) * 18, 78 + Math.sin(a) * 18); x.lineTo(32 + Math.cos(a) * 26, 78 + Math.sin(a) * 26); x.stroke(); }
  x.beginPath(); x.moveTo(16, 50); x.lineTo(20, 36); x.lineTo(26, 46); x.lineTo(32, 32); x.lineTo(38, 46); x.lineTo(44, 36); x.lineTo(48, 50); x.closePath(); x.fill(); x.stroke();
  x.fillRect(16, 50, 32, 5);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
let bannerMat = null;
function banner(x, y, z, ry, w = 1.6, h = 4) {
  if (!bannerMat) {
    bannerTex = makeBannerTexture();
    bannerMat = new THREE.MeshLambertMaterial({ map: bannerTex, side: THREE.DoubleSide, transparent: true, alphaTest: 0.5 });
    bannerMat.onBeforeCompile = (sh) => {
      sh.uniforms.uWind = windU;
      sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float hang = 0.5 - uv.y;
        transformed.z += sin(uWind * 2.2 + position.y * 1.3 + modelMatrix[3].x * 0.3) * hang * 0.35 + sin(uWind * 3.7 + position.x * 2.0) * hang * 0.08;`);
    };
    bannerMat.customProgramCacheKey = () => 'banner';
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h, 3, 8), bannerMat);
  m.position.set(x, y - h / 2, z); m.rotation.y = ry; m.castShadow = true;
  scene.add(m);
  box(x, y + 0.05, z, w + 0.3, 0.12, 0.12, 0x5a3e26, ry);
  return m;
}
function bannerPole(x, z, ry = 0) {
  const y = heightAt(x, z);
  box(x, y + 3.2, z, 0.2, 6.4, 0.2, 0x4a3a2a);
  box(x, y + 6.5, z, 0.32, 0.32, 0.32, 0xd8b44a);
  banner(x + Math.cos(ry) * 0.0, y + 6.1, z + 0.12, ry, 1.3, 3.4);
}
const meshAdd = (geo, color, x, y, z, o = {}) => {
  const m = new THREE.Mesh(geo, lambert(color, { flatShading: true }));
  m.position.set(x, y, z); if (o.ry) m.rotation.y = o.ry; m.castShadow = o.shadow !== false; m.receiveShadow = true;
  scene.add(m); return m;
};
function roundTower(x, z, r, h, roofColor = SLATE, o = {}) {
  const y = (o.y ?? heightAt(x, z)) - 1;
  meshAdd(new THREE.CylinderGeometry(r, r * 1.08, h + 1, 12), o.color ?? STONE, x, y + (h + 1) / 2, z);
  meshAdd(new THREE.CylinderGeometry(r + 0.35, r + 0.35, 0.7, 12), STONE_D, x, y + h * 0.62, z);
  meshAdd(new THREE.CylinderGeometry(r + 0.45, r + 0.2, 1.2, 12), STONE_D, x, y + h + 0.6, z);
  meshAdd(new THREE.ConeGeometry(r + 0.9, o.roofH ?? r * 2.2, 12), roofColor, x, y + h + 1.2 + (o.roofH ?? r * 2.2) / 2, z);
  box(x, y + h + 1.2 + (o.roofH ?? r * 2.2) + 0.6, z, 0.12, 1.4, 0.12, 0x333333);
  // arrow-slit windows
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + (o.slitRot ?? 0.4); glow(x + Math.cos(a) * (r + 0.02), y + h * 0.8, z + Math.sin(a) * (r + 0.02), 0.35, 1.0, 0.35, 0xffd890); }
  if (o.collide !== false) addCircle(x, z, r + 0.3);
}
function crenellate(x0, z0, x1, z1, y, n, color = STONE) {
  const ang = Math.atan2(x1 - x0, z1 - z0);
  for (let i = 0; i < n; i++) {
    const k = (i + 0.5) / n;
    box(x0 + (x1 - x0) * k, y, z0 + (z1 - z0) * k, 0.7, 1.0, 0.9, color, ang);
  }
}
function stall(lx, lz, ang, awning) {
  const [x, z] = cp(lx, lz), y = heightAt(x, z);
  const f = frame(x, z, ang);
  let [cx, cz] = f(0, 0.4); box(cx, y + 0.5, cz, 3.2, 1.0, 1.1, 0x7a5a3a, ang);
  for (const [px, pz] of [[-1.5, -0.6], [1.5, -0.6], [-1.5, 1.0], [1.5, 1.0]]) { const [qx, qz] = f(px, pz); box(qx, y + 1.35, qz, 0.15, 2.7, 0.15, 0x5a3e26, ang); }
  [cx, cz] = f(0, 0.2); box(cx, y + 2.75, cz, 3.7, 0.1, 2.4, awning, ang, -0.18);
  [cx, cz] = f(0, 1.45); box(cx, y + 2.5, cz, 3.7, 0.45, 0.05, awning, ang);
  const goods = [0xd83a2a, 0xe8c040, 0x6ab040, 0xe88a2a, 0x8a4ab0, 0xf0e8d0];
  for (let i = 0; i < 5; i++) { const [gx, gz] = f(-1.2 + i * 0.6, 0.45); box(gx, y + 1.1, gz, 0.4, 0.22, 0.4, goods[((i + Math.floor(lx * 3)) % goods.length + goods.length) % goods.length], ang + i); }
  [cx, cz] = f(1.9, -0.2); crate(cx, cz, 0.7, 0x8a6a40, ang);
  addCircle(x, z, 1.7);
}
function cityHouse(lx, lz, w, d, h, rot, o = {}) {
  const [x, z] = cp(lx, lz);
  const walls = [0xe8dcc0, 0xd8c8a8, 0xc8b898, 0xe0d0b8, 0xd0c4b0, 0xb8a890];
  const roofs = [SLATE, 0x6a3a2a, 0x4a5a6a, 0x7a4a2a, 0x3a4a5a];
  const i = Math.abs(Math.round(lx * 7 + lz * 3));
  const y0 = building(x, z, w, d, h, rot, { wall: o.wall ?? walls[i % walls.length], roof: o.roof ?? roofs[i % roofs.length], chimney: o.chimney ?? (i % 3 !== 0), roofH: o.roofH });
  // upper storey window row and flower boxes for the two-storey look
  const f = frame(x, z, rot);
  for (const wx of [-w / 4, w / 4]) {
    const [px, pz] = f(wx, d / 2 + 0.05); glow(px, y0 + h * 0.38, pz, 0.9, 0.8, 0.2, 0xffd27a);
    const [bx2, bz2] = f(wx, d / 2 + 0.3); box(bx2, y0 + h * 0.38 - 0.55, bz2, 1.1, 0.25, 0.35, 0x6a4a2a, rot);
    const [fx, fz] = f(wx, d / 2 + 0.32); box(fx, y0 + h * 0.38 - 0.35, fz, 0.9, 0.2, 0.25, [0xd84a6a, 0xe8c040, 0xb06ad8][i % 3], rot);
  }
  if (o.sign) { const [sx, sz] = f(w / 2 - 0.4, d / 2 + 0.9); box(sx, y0 + 2.9, sz, 0.08, 0.08, 1.2, 0x333333, rot); const [tx, tz] = f(w / 2 - 0.4, d / 2 + 1.2); box(tx, y0 + 2.4, tz, 0.9, 0.8, 0.08, o.sign, rot); }
  return y0;
}
function parkTree(x, z, s = 1) {
  const y = heightAt(x, z);
  meshAdd(new THREE.CylinderGeometry(0.22 * s, 0.35 * s, 3 * s, 6), 0x5a3e26, x, y + 1.5 * s, z);
  const top = new THREE.Mesh(new THREE.IcosahedronGeometry(2.1 * s, 0), applyWind(lambert(0x5a9a3a, { flatShading: true }), 0.04, -2));
  top.position.set(x, y + 4.2 * s, z); top.castShadow = true; scene.add(top);
  addCircle(x, z, 0.45 * s);
}
function bench(x, z, ry) {
  const y = heightAt(x, z), f = frame(x, z, ry);
  let [cx, cz] = f(0, 0); box(cx, y + 0.45, cz, 1.8, 0.12, 0.55, 0x7a5a3a, ry);
  [cx, cz] = f(0, -0.25); box(cx, y + 0.8, cz, 1.8, 0.55, 0.1, 0x7a5a3a, ry);
  for (const s of [-0.75, 0.75]) { const [lx, lz] = f(s, 0); box(lx, y + 0.22, lz, 0.12, 0.45, 0.5, 0x3a2a1a, ry); }
}
function brazier(x, z) {
  const y = heightAt(x, z);
  box(x, y + 0.6, z, 0.5, 1.2, 0.5, 0x3a3a3a);
  box(x, y + 1.3, z, 1.0, 0.3, 1.0, 0x2a2a2a);
  const fl = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1.0, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff8a2a).multiplyScalar(1.8), transparent: true, opacity: 0.92 }));
  fl.position.set(x, y + 1.9, z); scene.add(fl);
  const fl2 = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe07a).multiplyScalar(2.4) }));
  fl2.position.set(x, y + 1.75, z); scene.add(fl2);
  flames.push(fl, fl2);
  smokeSources.push({ x, y: y + 2.4, z, fire: true, small: true });
  lightSpots.push({ x, y: y + 2.6, z });
  addCircle(x, z, 0.6);
}

function buildCity() {
  const G0 = CITY.ground, R = CITY.r;
  const wy = G0 - 1, WH = 11;
  const gateHalf = 4.6, gateA = Math.PI / 2; // gate faces south (+z)
  // ---- curtain wall ----
  const SEG = 48;
  for (let i = 0; i < SEG; i++) {
    const a0 = i / SEG * Math.PI * 2, a1 = (i + 1) / SEG * Math.PI * 2, am = (a0 + a1) / 2;
    const x0 = Math.cos(a0) * R, z0 = Math.sin(a0) * R, x1 = Math.cos(a1) * R, z1 = Math.sin(a1) * R;
    const mx = Math.cos(am) * R, mz = Math.sin(am) * R;
    if (Math.abs(mx) < gateHalf + 3.5 && mz > 0) continue; // the gatehouse fills this gap
    const len = Math.hypot(x1 - x0, z1 - z0) + 0.4, ang = Math.atan2(x1 - x0, z1 - z0);
    const [wx, wz] = cp(mx, mz);
    box(wx, wy + WH / 2, wz, 2.8, WH, len, STONE, ang);
    // walkway ledge + merlons on the outer edge
    const [ox, oz] = cp(Math.cos(am) * (R + 1.0), Math.sin(am) * (R + 1.0));
    for (let k = 0; k < 4; k++) {
      const t = (k + 0.5) / 4, px = x0 + (x1 - x0) * t + Math.cos(am) * 1.1, pz = z0 + (z1 - z0) * t + Math.sin(am) * 1.1;
      const [qx, qz] = cp(px, pz); box(qx, wy + WH + 0.5, qz, 0.6, 1.0, 1.0, STONE, ang);
    }
    box(ox, wy + 1, oz, 1.4, 2, len, STONE_D, ang); // plinth
    // collision every ~1.8 units
    const n = Math.ceil(len / 1.8);
    for (let k = 0; k <= n; k++) { const t = k / n; const [cx, cz] = cp(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t); addCircle(cx, cz, 1.6); }
    if (i % 4 === 0) {
      const ta = a0, tx = Math.cos(ta) * R, tz = Math.sin(ta) * R;
      if (!(Math.abs(tx) < 16 && tz > 0)) { const [px, pz] = cp(tx, tz); roundTower(px, pz, 3.3, 15, SLATE, { y: G0 }); }
    }
  }
  // ---- gatehouse ----
  for (const s of [-1, 1]) {
    const [tx, tz] = cp(s * 7.6, R);
    box(tx, wy + 8.5, tz, 6, 17, 6, STONE);
    box(tx, wy + 17.4, tz, 6.6, 0.8, 6.6, STONE_D);
    crenellate(tx - 3, tz + 3.1, tx + 3, tz + 3.1, wy + 18.2, 4); crenellate(tx - 3, tz - 3.1, tx + 3, tz - 3.1, wy + 18.2, 4);
    crenellate(tx - 3.1, tz - 3, tx - 3.1, tz + 3, wy + 18.2, 4); crenellate(tx + 3.1, tz - 3, tx + 3.1, tz + 3, wy + 18.2, 4);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(4.2, 6, 4), lambert(SLATE, { flatShading: true })); roof.position.set(tx, wy + 21.5, tz); roof.rotation.y = Math.PI / 4; roof.castShadow = true; scene.add(roof);
    glow(tx, wy + 12, tz + 3.02, 0.6, 1.4, 0.1, 0xffd890);
    addBox(tx, tz, 6, 6);
    banner(tx, wy + 15.5, tz + 3.1, 0, 2.2, 6);
    brazier(tx - s * 3.6, tz + 5);
  }
  {
    const [gx, gz] = cp(0, R);
    box(gx, wy + 14.2, gz, 9.4, 5.6, 5.4, STONE);          // lintel over the arch
    box(gx, wy + 11.2, gz, 9.4, 0.5, 5.6, STONE_D);
    crenellate(gx - 4.6, gz + 2.8, gx + 4.6, gz + 2.8, wy + 17.5, 5);
    for (let k = -3; k <= 3; k++) box(gx + k * 1.2, wy + 10.4, gz, 0.14, 1.6, 0.14, 0x2a2a2a); // raised portcullis teeth
    box(gx, wy + 11.2, gz + 2.75, 3, 1.2, 0.1, 0xd8b44a); // crest plaque
  }
  // ---- road + plaza decorations ----
  for (let lz = 46; lz >= 22; lz -= 8) for (const s of [-1, 1]) { const [x, z] = cp(s * 5.6, lz); lampPost(x, z); }
  for (const [lx, lz] of [[23, 5.5], [23, -5.5], [-24, 5.5], [-24, -5.5], [5.5, -22], [-5.5, -22]]) { const [x, z] = cp(lx, lz); lampPost(x, z); }
  for (const lz of [42, 30]) for (const s of [-1, 1]) { const [x, z] = cp(s * 5.8, lz + 4); bannerPole(x, z, 0); }
  // fountain with statue
  {
    const [fx, fz] = cp(0, 0), y = heightAt(fx, fz);
    for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2; box(fx + Math.cos(a) * 4.6, y + 0.45, fz + Math.sin(a) * 4.6, 1.7, 0.9, 0.7, STONE, -a + Math.PI / 2); }
    const water = new THREE.Mesh(new THREE.CircleGeometry(4.3, 32), new THREE.MeshLambertMaterial({ color: 0x3a8ab0, emissive: 0x0a2a3a, transparent: true, opacity: 0.85 }));
    water.rotation.x = -Math.PI / 2; water.position.set(fx, y + 0.65, fz); scene.add(water);
    meshAdd(new THREE.CylinderGeometry(1.4, 1.8, 2.2, 8), STONE_D, fx, y + 1.1, fz);
    meshAdd(new THREE.CylinderGeometry(2.4, 2.0, 0.4, 10), STONE, fx, y + 2.3, fz);
    meshAdd(new THREE.CylinderGeometry(1.0, 1.2, 1.4, 8), STONE_D, fx, y + 3.1, fz);
    cityFx.fountain = { x: fx, y: y + 2.5, z: fz, base: y + 0.7 };
    addCircle(fx, fz, 5.1);
    cityFx.statueAt = { x: fx, y: y + 3.8, z: fz };
  }
  // market stalls ring the fountain
  const AWN = [0xb03a2a, 0x2a5a9a, 0xd8a030, 0x3a7a3a, 0x8a3a8a, 0xd86a2a, 0x2a7a7a, 0xa02a4a];
  [28, 62, 118, 152, 208, 242, 298, 332].forEach((deg, i) => {
    const a = deg * Math.PI / 180, r = 10.5;
    stall(Math.cos(a) * r, Math.sin(a) * r, Math.atan2(Math.cos(a), Math.sin(a)), AWN[i]);
  });
  cityFx.pigeonsSpot = cp(0, 0);
  // ---- Cathedral of the Dawn (east) ----
  {
    const [hx, hz] = cp(42, 0);
    const y0 = building(hx, hz, 15, 22, 12, -Math.PI / 2, { wall: 0xece6d4, roof: SLATE, roofH: 8 });
    // buttresses + stained glass along both long sides
    for (let k = -2; k <= 2; k++) for (const s of [-1, 1]) {
      const [bx2, bz2] = cp(42 + k * 4.4, s * 7.9); box(bx2, y0 + 5, bz2, 1.0, 10, 1.4, 0xd8d0bc);
      if (k < 2) { const [gx, gz] = cp(44.2 + k * 4.4, s * 7.56); glow(gx, y0 + 6.5, gz, 1.4, 4.2, 0.15, [0x5a8aff, 0xff6a5a, 0xffd860, 0x8aff9a][(k + 2) % 4]); }
    }
    // west tower with spire
    const [tx, tz] = cp(30, 0);
    box(tx, y0 + 12, tz, 6.4, 24, 6.4, 0xe4ddc8); addBox(tx, tz, 6.4, 6.4);
    box(tx, y0 + 24.3, tz, 7.2, 0.7, 7.2, 0xd8d0bc);
    for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) { const p = new THREE.Mesh(new THREE.ConeGeometry(0.7, 3, 4), lambert(SLATE, { flatShading: true })); p.position.set(tx + dx, y0 + 26.2, tz + dz); p.castShadow = true; scene.add(p); }
    const sp = new THREE.Mesh(new THREE.ConeGeometry(4.2, 16, 8), lambert(SLATE, { flatShading: true })); sp.position.set(tx, y0 + 32.6, tz); sp.castShadow = true; scene.add(sp);
    meshAdd(new THREE.OctahedronGeometry(0.7, 0), 0xd8b44a, tx, y0 + 41.4, tz);
    glow(tx - 3.22, y0 + 15, tz, 0.15, 3.2, 3.2, 0xffb84a);   // rose window
    glow(tx - 3.22, y0 + 15, tz, 0.2, 1.2, 1.2, 0x6a9aff);
    box(tx - 3.25, y0 + 2.2, tz, 0.3, 4.4, 2.8, 0x3a2414);     // great door
    glow(tx - 3.3, y0 + 4.6, tz, 0.1, 0.6, 2.4, 0xffe0a0);
    for (let k = 0; k < 3; k++) { const [sx, sz] = cp(26 - k * 0.8, 0); box(sx, y0 + 0.15 + k * 0.2 - 0.4, sz, 1, 0.4 + k * 0.4, 7, 0xd8d0bc); }
    for (const s of [-1, 1]) { const [bx2, bz2] = cp(25, s * 4); bannerPole(bx2, bz2, -Math.PI / 2); }
    cityFx.bell = { x: tx, z: tz };
  }
  // ---- Spire of Stars (west) ----
  {
    const [tx, tz] = cp(-40, 0), y = heightAt(tx, tz);
    roundTower(tx, tz, 6, 30, 0x2a2a6a, { color: 0x9a94b0, roofH: 12, y });
    for (let k = 1; k <= 3; k++) for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + k; glow(tx + Math.cos(a) * 6.02, y + k * 7, tz + Math.sin(a) * 6.02, 0.5, 1.4, 0.5, 0xb89aff); }
    box(tx + 6, y + 1.6, tz, 0.4, 3.2, 2.2, 0x2a1a3a); glow(tx + 6.1, y + 3.4, tz, 0.1, 0.4, 1.8, 0xb89aff);
    for (let i = 0; i < 5; i++) {
      const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.8, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color([0x9a7aff, 0x6ab0ff, 0xff8ad8][i % 3]).multiplyScalar(2.2) }));
      c.position.set(tx, y + 36, tz); scene.add(c);
      cityFx.crystals.push({ mesh: c, cx: tx, cz: tz, y: y + 33 + (i % 2) * 4, r: 9 + (i % 3), ph: i / 5 * Math.PI * 2, sp: 0.35 + i * 0.06 });
    }
    // low hedge ring with an opening to the east
    for (let i = 0; i < 22; i++) { const a = i / 22 * Math.PI * 2; if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.5) continue; box(tx + Math.cos(a) * 9.5, y + 0.5, tz + Math.sin(a) * 9.5, 2.6, 1.0, 0.9, 0x3a6a2a, -a + Math.PI / 2); addCircle(tx + Math.cos(a) * 9.5, tz + Math.sin(a) * 9.5, 1.2); }
  }
  // ---- Regent's Keep (north, on the hill) ----
  {
    const [kx, kz] = cp(0, -42), y = heightAt(kx, kz);
    box(kx, y + 7, kz, 20, 16, 14, STONE); addBox(kx, kz, 20, 14);
    box(kx, y + 15.3, kz, 20.8, 0.7, 14.8, STONE_D);
    crenellate(kx - 10, kz + 7.2, kx + 10, kz + 7.2, y + 16.1, 10); crenellate(kx - 10, kz - 7.2, kx + 10, kz - 7.2, y + 16.1, 10);
    crenellate(kx - 10.2, kz - 7, kx - 10.2, kz + 7, y + 16.1, 7); crenellate(kx + 10.2, kz - 7, kx + 10.2, kz + 7, y + 16.1, 7);
    box(kx, y + 14, kz - 1, 8, 22, 8, 0xc0b8a6);   // great tower
    crenellate(kx - 4, kz + 3.1, kx + 4, kz + 3.1, y + 25.5, 4); crenellate(kx - 4, kz - 5.1, kx + 4, kz - 5.1, y + 25.5, 4);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(5.2, 8, 4), lambert(SLATE, { flatShading: true })); roof.position.set(kx, y + 29.5, kz - 1); roof.rotation.y = Math.PI / 4; roof.castShadow = true; scene.add(roof);
    for (const [dx, dz] of [[-10, -7], [10, -7], [-10, 7], [10, 7]]) roundTower(kx + dx, kz + dz, 3, 20, SLATE, { y });
    box(kx, y + 2.6, kz + 7.1, 3.6, 5.2, 0.3, 0x3a2414);   // doors
    glow(kx, y + 5.6, kz + 7.15, 3, 0.6, 0.1, 0xffe0a0);
    for (let i = -1; i <= 1; i++) glow(kx + i * 6, y + 10, kz + 7.05, 1.2, 2.2, 0.1, 0xffd27a);
    for (const s of [-1, 1]) banner(kx + s * 4.5, y + 13.5, kz + 7.2, 0, 2.2, 7);
    for (const s of [-1, 1]) brazier(kx + s * 4.5, kz + 10.5);
    // steps down the hill
    for (let k = 0; k < 8; k++) { const [sx, sz] = cp(0, -27 + k); box(sx, heightAt(sx, sz) - 0.05, sz, 8, 0.5, 1.1, 0xcac2b0); }
  }
  // ---- The Copper Kettle (tavern, southeast) ----
  {
    const [tx, tz] = cp(22, 26);
    const y0 = cityHouse(22, 26, 9, 12, 7, -Math.PI / 2, { wall: 0xe0c898, roof: 0x7a3a1a, chimney: true, sign: 0xc87a3a });
    for (const [lx, lz] of [[10, 22], [13, 26.5], [10, 29]]) {
      const [x, z] = cp(lx, lz), y = heightAt(x, z);
      box(x, y + 0.75, z, 1.6, 0.12, 1.6, 0x7a5a3a); box(x, y + 0.37, z, 0.25, 0.75, 0.25, 0x4a3222);
      for (const s of [-1, 1]) box(x + s * 1.3, y + 0.45, z, 0.4, 0.1, 1.5, 0x6a4a2a);
      box(x + 0.3, y + 0.9, z + 0.2, 0.18, 0.25, 0.18, 0xc8a060); box(x - 0.4, y + 0.9, z - 0.3, 0.18, 0.25, 0.18, 0xc8a060);
      addCircle(x, z, 1.1);
    }
    const [bx2, bz2] = cp(16.8, 22); crate(bx2, bz2, 0.9, 0x6a4a2a);
    meshAdd(new THREE.CylinderGeometry(0.5, 0.5, 1.1, 8), 0x6a4a2a, ...(() => { const [x, z] = cp(16.8, 30); return [x, heightAt(x, z) + 0.55, z]; })());
    cityFx.tavern = { x: tx, z: tz };
  }
  // ---- Barracks & training yard (southwest) ----
  {
    cityHouse(-24, 36, 14, 7, 5, Math.PI, { wall: 0xb8b0a0, roof: SLATE, chimney: true });
    const c = (lx, lz) => cp(lx, lz);
    const [ax, az] = c(-28, 17), [bx2, bz2] = c(-8, 17), [cx2, cz2] = c(-8, 30), [dx, dz] = c(-28, 30);
    fence(ax, az, bx2, bz2, 0x6a4a2a); fence(dx, dz, cx2, cz2, 0x6a4a2a); fence(ax, az, dx, dz, 0x6a4a2a);
    fence(bx2, bz2, ...c(-8, 21), 0x6a4a2a); fence(...c(-8, 27), cx2, cz2, 0x6a4a2a);
    for (const [lx, lz] of [[-27, 22], [-27, 27]]) { const [x, z] = c(lx, lz), y = heightAt(x, z); box(x, y + 1, z, 0.5, 2, 2.4, 0x5a3e26); for (let k = 0; k < 4; k++) box(x + 0.3, y + 1.4, z - 0.9 + k * 0.6, 0.06, 1.8, 0.08, 0xb8c0c8, 0, 0.2); }
    const [ex, ez] = c(-12, 29); meshAdd(new THREE.CylinderGeometry(0.9, 0.9, 0.2, 16), 0xe8dcc0, ex, heightAt(ex, ez) + 1.4, ez).rotation.x = Math.PI / 2;
    for (const s of [-1, 1]) { const [px, pz] = c(-8.4, 24 + s * 3.4); bannerPole(px, pz, Math.PI / 2); }
  }
  // ---- shops on the main avenue ----
  cityHouse(-11, 34, 7, 6, 4.6, Math.PI / 2, { sign: 0x9aa4b0, chimney: true });   // weaponsmith (door east)
  cityHouse(12, 36, 7, 6, 4.6, -Math.PI / 2, { sign: 0x8a5ac8 });                  // clothier (door west)
  { const [ax, az] = cp(-7.4, 36.5), y = heightAt(ax, az); box(ax, y + 0.45, az, 1.2, 0.9, 0.6, 0x333333); }
  // ---- houses ----
  for (const [lx, lz, w, d, h, rot] of [
    [40, 20, 7, 6, 5, -Math.PI / 2], [33, 38, 7, 6, 5.5, Math.PI], [20, 46, 7, 6, 5, Math.PI], [10, 47, 7, 6, 4.6, -Math.PI / 2],
    [-40, 22, 7, 6, 5, Math.PI / 2], [-14, 47, 7, 6, 5, Math.PI], [-42, -22, 7, 6, 4.8, Math.PI / 2], [-22, -46, 7, 6, 5.2, 0],
    [44, -18, 7, 6, 5, -Math.PI / 2], [22, -46, 7, 6, 5, 0], [9, -24, 6, 6, 5.5, -Math.PI / 2], [-9, -24, 6, 6, 5.5, Math.PI / 2],
  ]) cityHouse(lx, lz, w, d, h, rot);
  // ---- The Undercroft: old cellar arches, crates, a lantern ----
  {
    const [ux, uz] = cp(-26, -28);
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * Math.PI * 2; if (Math.abs(a - 0.6) < 0.45) continue; // opening toward the plaza (southeast)
      const x = ux + Math.cos(a) * 10.3, z = uz + Math.sin(a) * 10.3, y = heightAt(x, z);
      box(x, y + 0.9, z, 4.2, 1.8, 1.1, 0x7a746a, -a + Math.PI / 2);
      if (i % 2 === 0) { box(x, y + 2.6, z, 0.9, 3.4, 0.9, 0x6a645a); }
      addCircle(x, z, 1.2);
    }
    for (const [lx, lz, s] of [[-30, -24, 1], [-29, -25, 0.8], [-21, -33, 1.1], [-24, -35, 0.9], [-32, -31, 1], [-20, -24, 0.8]]) { const [x, z] = cp(lx, lz); crate(x, z, s, 0x5a4a32, lx); addCircle(x, z, 0.6 * s); }
    for (const [lx, lz] of [[-31, -27], [-22, -31]]) { const [x, z] = cp(lx, lz); meshAdd(new THREE.CylinderGeometry(0.5, 0.55, 1.2, 8), 0x5a3e26, x, heightAt(x, z) + 0.6, z); addCircle(x, z, 0.6); }
    const [lx, lz] = cp(-26, -36); glow(lx, heightAt(lx, lz) + 2.2, lz, 0.3, 0.45, 0.3, 0xffb050);
  }
  // ---- Queen's Garden (northeast) ----
  {
    for (const [lx, lz, s] of [[20, -33, 1], [34, -20, 1.1], [31, -34, 0.9], [18, -20, 0.8], [36, -28, 0.85]]) { const [x, z] = cp(lx, lz); parkTree(x, z, s); }
    for (const [lx, lz, ry] of [[24, -20, Math.PI], [33, -31, -Math.PI / 4], [21, -30, Math.PI / 2]]) { const [x, z] = cp(lx, lz); bench(x, z, ry); }
    const cols = [0xd84a6a, 0xe8c040, 0xb06ad8, 0xffffff, 0xff8a3a];
    for (let i = 0; i < 70; i++) { const a = i * 2.4, r = 3 + (i % 9) * 0.9; const [x, z] = cp(26 + Math.cos(a) * r, -26 + Math.sin(a) * r); box(x, heightAt(x, z) + 0.18, z, 0.25, 0.3, 0.25, cols[i % cols.length], a); }
    const [px, pz] = cp(26, -26), y = heightAt(px, pz);
    const pond = new THREE.Mesh(new THREE.CircleGeometry(2.6, 24), new THREE.MeshLambertMaterial({ color: 0x3a7aa0, emissive: 0x0a2030 }));
    pond.rotation.x = -Math.PI / 2; pond.position.set(px, y + 0.05, pz); scene.add(pond);
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; box(px + Math.cos(a) * 2.8, y + 0.2, pz + Math.sin(a) * 2.8, 1.5, 0.4, 0.6, STONE, -a + Math.PI / 2); }
    addCircle(px, pz, 3);
  }
}
function drawCityOnMap(ctx, res) {
  const s = res / SIZE, cx = (CITY.x + HALF) * s, cz = (CITY.z + HALF) * s;
  ctx.strokeStyle = '#6a6458'; ctx.lineWidth = 2.6 * s;
  ctx.beginPath(); ctx.arc(cx, cz, CITY.r * s, Math.PI / 2 + 0.2, Math.PI / 2 - 0.2 + Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#4a4438';
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; if (Math.sin(a) > 0.95) continue; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * CITY.r * s, cz + Math.sin(a) * CITY.r * s, 3.3 * s, 0, 7); ctx.fill(); }
  ctx.fillStyle = '#5a8ab0'; ctx.beginPath(); ctx.arc(cx, cz, 4.5 * s, 0, 7); ctx.fill();
  ctx.fillStyle = '#6a6a8a'; ctx.beginPath(); ctx.arc(cx - 40 * s, cz, 6 * s, 0, 7); ctx.fill();
}

/** Give every untextured Lambert prop a pixel texture that suits its shape and colour. */
function texturizeScene() {
  const hsl = {};
  scene.traverse((o) => {
    if (!o.isMesh || !o.material || !o.material.isMeshLambertMaterial || o.material.userData.pix || o.material.transparent) return;
    const m = o.material, g = o.geometry.type;
    if (m.vertexColors) return;
    m.color.getHSL(hsl);
    let kind = 'plaster';
    if (g === 'ConeGeometry' || (g === 'BufferGeometry' && !o.isInstancedMesh)) kind = 'shingle';
    else if (g === 'CylinderGeometry') kind = hsl.s > 0.25 && hsl.h < 0.12 ? 'bark' : 'bricks';
    else if (g === 'IcosahedronGeometry' || g === 'DodecahedronGeometry' || g === 'OctahedronGeometry') kind = hsl.s < 0.15 || m.color.r > 0.9 ? 'rock' : 'leaves';
    else if (g === 'SphereGeometry') kind = 'rock';
    texturize(m, kind, o.isInstancedMesh ? 'world' : 'world');
  });
}

// ---------- camera occlusion ----------
// Big solid boxes (walls, houses, towers' blocks) as world-space AABBs in a coarse grid, so the
// camera can be pulled in front of anything that would come between it and the player.
const OCC_CELL = 16, occGrid = new Map();
function buildOccluders() {
  for (const b of BOXLIST) {
    const [x, y, z, sx, sy, sz, , ry] = b;
    if (sy < 1.6 || Math.min(sx, sz) < 0.5 || Math.max(sx, sz) < 1.2) continue; // posts, rails, crates: let the camera pass
    const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
    const hx = (sx * c + sz * s) / 2, hz = (sx * s + sz * c) / 2;
    // rotated boxes get a slimmer AABB so long diagonal walls don't block a huge square
    const shrink = (c > 0.2 && s > 0.2) ? 0.7 : 1;
    const a = { x0: x - hx * shrink, x1: x + hx * shrink, y0: y - sy / 2, y1: y + sy / 2, z0: z - hz * shrink, z1: z + hz * shrink };
    for (let i = Math.floor(a.x0 / OCC_CELL); i <= Math.floor(a.x1 / OCC_CELL); i++) for (let j = Math.floor(a.z0 / OCC_CELL); j <= Math.floor(a.z1 / OCC_CELL); j++) {
      const k = i + ',' + j; if (!occGrid.has(k)) occGrid.set(k, []); occGrid.get(k).push(a);
    }
  }
}
/** Fraction (0..1) along the segment from -> to where it first hits terrain or a large solid box. */
export function cameraBlock(from, to) {
  let best = 1;
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const seen = new Set();
  const i0 = Math.floor(Math.min(from.x, to.x) / OCC_CELL), i1 = Math.floor(Math.max(from.x, to.x) / OCC_CELL);
  const j0 = Math.floor(Math.min(from.z, to.z) / OCC_CELL), j1 = Math.floor(Math.max(from.z, to.z) / OCC_CELL);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    for (const a of occGrid.get(i + ',' + j) || []) {
      if (seen.has(a)) continue; seen.add(a);
      // slab test
      let t0 = 0, t1 = best;
      for (const [o, d, lo, hi] of [[from.x, dx, a.x0, a.x1], [from.y, dy, a.y0, a.y1], [from.z, dz, a.z0, a.z1]]) {
        if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { t0 = 2; break; } continue; }
        let ta = (lo - o) / d, tb = (hi - o) / d; if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) break;
      }
      if (t0 <= t1 && t0 < best && t0 > 0.02) best = t0;
    }
  }
  // terrain: march the segment
  for (let k = 1; k <= 12; k++) {
    const t = k / 12 * best;
    if (from.y + dy * t < heightAt(from.x + dx * t, from.z + dz * t) + 0.3) { best = Math.max(0, t - 1 / 12); break; }
  }
  return best;
}

/** A flat ring that hugs the ground (target circle, spell rings). Call update(x, z, radius) to move it. */
export function groundRing(inner, outer, color, opacity = 0.8) {
  const geo = new THREE.RingGeometry(inner, outer, 48, 1); geo.rotateX(-Math.PI / 2);
  const base = Float32Array.from(geo.attributes.position.array);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  m.renderOrder = 3;
  m.userData.update = (x, z, r, lift = 0.06) => {
    const a = geo.attributes.position.array;
    m.position.set(x, 0, z); m.scale.set(r, 1, r);
    for (let i = 0; i < a.length; i += 3) a[i + 1] = heightAt(x + base[i] * r, z + base[i + 2] * r) + lift;
    geo.attributes.position.needsUpdate = true; geo.computeBoundingSphere();
  };
  return m;
}

// ---------- main build ----------
export const world = { flames: [], mapCanvas: null, water: null, SIZE, HALF, smokeSources, lightSpots, emissive: null };

export function buildWorld(sc) {
  scene = sc;
  // terrain
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, colors = new Float32Array(pos.count * 3), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const ii = Math.round((x + HALF) / STEP), jj = Math.round((z + HALF) / STEP);
    const h = heights[jj * N + ii];
    pos.setY(i, h);
    terrainColor(x, z, h, c);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const terrain = new THREE.Mesh(geo, texturize(new THREE.MeshLambertMaterial({ vertexColors: true }), 'ground'));
  terrain.receiveShadow = true;
  terrain.name = 'terrain';
  scene.add(terrain);
  world.terrain = terrain;

  // water
  const water = buildWater();
  scene.add(water); world.water = water;

  buildVillage();
  buildFarm();
  buildBanditCamp();
  buildLake();
  buildQuarry();
  buildHideout();
  buildCity();
  signpost(-7, -19);
  const veg = placeVegetation();

  // flush instanced boxes
  const bm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), BOXLIST.length);
  const col = new THREE.Color();
  BOXLIST.forEach((b, i) => {
    _e.set(b[8], b[7], b[9], 'YXZ'); _q.setFromEuler(_e); _p.set(b[0], b[1], b[2]); _s.set(b[3], b[4], b[5]);
    _m.compose(_p, _q, _s); bm.setMatrixAt(i, _m); bm.setColorAt(i, col.setHex(b[6]));
  });
  texturize(bm.material, 'atlas', 'local');
  bm.castShadow = true; bm.receiveShadow = true; scene.add(bm);
  // emissive props (windows, lamps) are drawn brighter than white so the bloom pass makes them glow
  const em = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 1.55, 1.3) }), EMISSIVE.length);
  EMISSIVE.forEach((b, i) => {
    _q.identity(); _p.set(b[0], b[1], b[2]); _s.set(b[3], b[4], b[5]);
    _m.compose(_p, _q, _s); em.setMatrixAt(i, _m); em.setColorAt(i, col.setHex(b[6]));
  });
  scene.add(em); world.emissive = em.material;
  buildOccluders();
  texturizeScene();

  world.flames = flames;
  buildGrass();
  world.mapCanvas = buildMapCanvas(veg.pines.concat(veg.oaks));
}

let lastT = 0, smokeAcc = 0;
export function animateWorld(t, focus, env) {
  const dt = Math.min(0.1, Math.max(0, t - lastT)); lastT = t;
  windU.value = t;
  for (let i = 0; i < world.flames.length; i++) {
    const f = world.flames[i];
    if (f.isLight) f.intensity = 26 + Math.sin(t * 13 + i) * 5 + Math.sin(t * 7.3 + i * 2) * 4;
    else { f.scale.y = 1 + Math.sin(t * 12 + i * 1.7) * 0.15 + Math.sin(t * 23 + i) * 0.06; f.scale.x = f.scale.z = 1 + Math.sin(t * 17 + i * 3) * 0.06; f.rotation.y += dt * 2; }
  }
  if (world.water) {
    const u = world.water.material.uniforms; u.uTime.value = t;
    if (env) {
      u.uSunDir.value.copy(env.sunUp ? env.sunDir : env.moonDir);
      u.uSky.value.copy(env.horizon).lerp(env.zenith, 0.3);
      const dk = 1 - env.night * 0.75 - env.cloud * 0.25;
      u.uDeep.value.setHex(0x123c54).multiplyScalar(dk); u.uShallow.value.setHex(0x2f7a80).multiplyScalar(dk);
      u.uSpec.value = (env.sunUp ? 1 : 0.35) * (1 - env.cloud * 0.8);
    }
  }
  // chimney smoke & campfire embers near the focus point
  smokeAcc += dt;
  if (focus && smokeAcc > 0.12) {
    smokeAcc = 0;
    for (const s of smokeSources) {
      const d = Math.hypot(s.x - focus.x, s.z - focus.z); if (d > 140) continue;
      if (s.chimney) { if (Math.random() < 0.6) FX.smokePuff(s.x, s.y, s.z, 0.9, 0x8f8a86, 0.24); }
      else {
        if (Math.random() < 0.5) FX.smokePuff(s.x, s.y + 0.6, s.z, 0.8, 0x5a5450, 0.18);
        if (d < 70) for (let k = 0; k < 2; k++) FX.ember(s.x, s.y - 0.6, s.z);
      }
    }
  }
  for (const c of cityFx.crystals) {
    const a = c.ph + t * c.sp;
    c.mesh.position.set(c.cx + Math.cos(a) * c.r, c.y + Math.sin(t * 1.3 + c.ph) * 1.2, c.cz + Math.sin(a) * c.r);
    c.mesh.rotation.y = t * 1.5 + c.ph; c.mesh.rotation.x = t * 0.7;
  }
  if (grassChunks.length && focus && grassOn) {
    for (const c of grassChunks) c.visible = Math.hypot(c.userData.cx - focus.x, c.userData.cz - focus.z) < 125;
  }
}

// ---------- water ----------
function buildWater() {
  const R = LAKE.r + 6;
  const geo = new THREE.RingGeometry(0.01, R, 96, 48); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, depth = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) depth[i] = WATER_Y - heightAt(LAKE.x + pos.getX(i), LAKE.z + pos.getZ(i));
  geo.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, fog: true, depthWrite: false,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0.5, 0.8, 0.3).normalize() },
      uDeep: { value: new THREE.Color(0x123c54) }, uShallow: { value: new THREE.Color(0x2f7a80) }, uSky: { value: new THREE.Color(0xb8d4ec) }, uSpec: { value: 1 },
    }]),
    vertexShader: `
      attribute float aDepth; varying float vDepth; varying vec3 vW;
      uniform float uTime;
      #include <fog_pars_vertex>
      void main() {
        vDepth = aDepth;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        wp.y += (sin(wp.x * 0.35 + uTime * 1.3) * 0.05 + cos(wp.z * 0.28 + uTime * 1.1) * 0.05) * smoothstep(0.0, 1.5, aDepth);
        vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying float vDepth; varying vec3 vW;
      uniform float uTime, uSpec; uniform vec3 uSunDir, uDeep, uShallow, uSky;
      #include <fog_pars_fragment>
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec2 p = vW.xz;
        // analytic-ish ripple normal from a few moving sine waves + noise
        float t = uTime;
        vec2 g = vec2(0.0);
        g += vec2(0.35, 0.0) * cos(p.x * 0.35 + t * 1.3) * 0.25;
        g += vec2(0.0, 0.28) * -sin(p.y * 0.28 + t * 1.1) * 0.25;
        g += vec2(0.9, 0.6) * cos(dot(p, vec2(0.9, 0.6)) + t * 2.1) * 0.06;
        g += vec2(-0.5, 1.1) * cos(dot(p, vec2(-0.5, 1.1)) + t * 2.6) * 0.05;
        float n1 = vn(p * 0.6 + vec2(t * 0.4, t * 0.25)), n2 = vn(p * 0.6 + vec2(0.3, 0.0) + vec2(t * 0.4, t * 0.25));
        float n3 = vn(p * 0.6 + vec2(0.0, 0.3) + vec2(t * 0.4, t * 0.25));
        g += vec2(n2 - n1, n3 - n1) * 0.9;
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 v = normalize(cameraPosition - vW);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        vec3 base = mix(uShallow, uDeep, smoothstep(0.2, 3.5, vDepth));
        vec3 col = mix(base, uSky, 0.15 + fres * 0.65);
        vec3 r = reflect(-uSunDir, n);
        float spec = pow(max(dot(r, v), 0.0), 180.0) * 2.2 + pow(max(dot(r, v), 0.0), 24.0) * 0.12;
        col += vec3(1.0, 0.95, 0.85) * spec * uSpec;
        // shoreline foam
        float foam = (1.0 - smoothstep(0.0, 0.55, vDepth)) * (0.55 + 0.45 * sin(vDepth * 18.0 - t * 2.5 + vn(p * 1.5) * 4.0));
        foam *= step(0.0, vDepth + 0.15);
        col = mix(col, vec3(0.92, 0.96, 1.0), clamp(foam, 0.0, 1.0) * 0.7);
        float a = mix(0.55, 0.9, smoothstep(0.0, 2.5, vDepth)) + fres * 0.1;
        a *= smoothstep(-0.25, 0.05, vDepth);
        gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
        #include <fog_fragment>
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.set(LAKE.x, WATER_Y, LAKE.z);
  m.renderOrder = 2;
  return m;
}

// ---------- grass ----------
const grassChunks = [];
let grassOn = true;
export function setGrassEnabled(on) { grassOn = on; if (!on) for (const c of grassChunks) c.visible = false; }
function buildGrass() {
  // one tuft = 5 thin blades fanned around the centre; tips lighter than roots via vertex colours
  const pos = [], cols = [], nrm = [];
  for (let b = 0; b < 5; b++) {
    const a = b / 5 * Math.PI * 2 + 0.3, lean = 0.12 + (b % 2) * 0.1;
    const ox = Math.cos(a) * 0.12, oz = Math.sin(a) * 0.12;
    const px = -Math.sin(a) * 0.045, pz = Math.cos(a) * 0.045;
    const h = 0.5 + (b % 3) * 0.14;
    const tx = ox + Math.cos(a) * lean, tz = oz + Math.sin(a) * lean;
    // both windings with upward normals, so neither side renders dark
    pos.push(ox - px, 0, oz - pz, ox + px, 0, oz + pz, tx, h, tz, ox + px, 0, oz + pz, ox - px, 0, oz - pz, tx, h, tz);
    for (let k = 0; k < 2; k++) cols.push(0.8, 0.86, 0.74, 0.8, 0.86, 0.74, 1.18, 1.16, 1.0);
    for (let k = 0; k < 6; k++) nrm.push(0, 1, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  const mat = applyWind(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.28, 0);
  // flowers: tiny bright heads on short stems
  const fgeo = new THREE.OctahedronGeometry(0.09, 0); fgeo.translate(0, 0.45, 0);
  const fmat = applyWind(new THREE.MeshLambertMaterial({ color: 0xffffff }), 0.28, 0);
  const FLOWERS = [0xfff2a0, 0xffffff, 0xd890ff, 0xff9ab0, 0x9ad0ff, 0xffd040];
  const rnd = (() => { let s = 4242; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
  const c = new THREE.Color(), CH = 32, EXT = 250;
  const inBox = (x, z) => boxes.some(b => x > b.x0 - 0.5 && x < b.x1 + 0.5 && z > b.z0 - 0.5 && z < b.z1 + 0.5);
  for (let cx = -EXT; cx < EXT; cx += CH) for (let cz = -EXT; cz < EXT; cz += CH) {
    const list = [], flowers = [];
    for (let i = 0; i < 1500; i++) {
      const x = cx + rnd() * CH, z = cz + rnd() * CH;
      const clump = fbm(x * 0.08 + 7, z * 0.08 - 3);
      if (rnd() > clump * 1.6 - 0.05) continue;
      const h = heightAt(x, z);
      if (h < WATER_Y + 0.4 || h > 18) continue;
      if (roadDist(x, z) < 3.5 || inField(x, z) || dist(x, z, 0, 0) < 12) continue;
      const dcy = dist(x, z, CITY.x, CITY.z);
      if (dcy < 66 && !(dist(x, z, CITY.x + 26, CITY.z - 26) < 11.5)) continue; // only the park has grass inside the walls
      terrainColor(x, z, h, c);
      if (c.g < c.r * 1.12 || c.g < c.b * 1.3) continue; // only on grassy ground
      if (inBox(x, z)) continue;
      list.push([x, h, z, 0.6 + rnd() * 0.55, rnd() * 6.28, c.clone()]);
      if (rnd() < 0.06) flowers.push([x + 0.1, h, z, 0.8 + rnd() * 0.5, FLOWERS[Math.floor(rnd() * FLOWERS.length)]]);
    }
    if (!list.length) continue;
    const grp = new THREE.Group(); grp.userData.cx = cx + CH / 2; grp.userData.cz = cz + CH / 2;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((t, i) => {
      _e.set(0, t[4], 0); _q.setFromEuler(_e); _p.set(t[0], t[1] - 0.05, t[2]); _s.set(t[3], t[3] * (0.8 + (i % 5) * 0.1), t[3]);
      _m.compose(_p, _q, _s); im.setMatrixAt(i, _m);
      im.setColorAt(i, t[5].multiplyScalar(1.05));
    });
    im.receiveShadow = true; im.computeBoundingSphere(); grp.add(im);
    if (flowers.length) {
      const fm = new THREE.InstancedMesh(fgeo, fmat, flowers.length);
      flowers.forEach((f, i) => { _q.identity(); _p.set(f[0], f[1], f[2]); _s.setScalar(f[3]); _m.compose(_p, _q, _s); fm.setMatrixAt(i, _m); fm.setColorAt(i, c.setHex(f[4])); });
      fm.computeBoundingSphere(); grp.add(fm);
    }
    scene.add(grp); grassChunks.push(grp);
  }
}
