// World generation: terrain mesh, water, vegetation, buildings, props, map image. The terrain's
// shape and the collision registry live in js/sim/terrain.js; building the world registers every
// wall, house and tree there as a collision shape (buildWorld(scene, { headless: true }) does only
// that and skips textures, grass and the map image, for running the simulation outside a browser).
import * as THREE from 'three';
import { CITY, cp, cd, cdl, ZONES, zp, DISTRICTS } from './sim/data.js';
import {
  WALL, GATE, wallSD, waterSD as harbourSD, seaSD, toWater, BAY, BRIDGE, RAMPS, STREETS, LEVEL, UPPER, MIDDLE, levelOf, RESERVED, STREET_SEGS, BLOCKS, PIERS, DECKS, streetEdgeDist, cityGround, segDist,
} from './sim/cityplan.js';
import {
  X0, Z0, SIZE_X, SIZE_Z, CX, CZ, NX, NZ, ROW, STEP, heights, LAKE, QUARRY, WATER_Y, WILDS, hash, fbm, smooth, dist, inField, FIELDS, ROADS, isWater, boxes, boxesNear, roadDist,
  heightAt as groundAt, groundHeight, cityWaterSD, addBox as tAddBox, addCircle as tAddCircle, collide,
} from './sim/terrain.js';
import * as FX from './fx.js';
import { texturize } from './pixtex.js';
export { heightAt, isWater, regionAt, roadDist, collide, LAKE, QUARRY, WATER_Y, ROADS, fbm } from './sim/terrain.js';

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

// ---------- building areas in their own coordinates ----------
// Farms, camps, the lake and so on were laid out around fixed points; withZone() builds one at its
// place in the vale (ZONES in data.js) by shifting everything it creates: meshes, instanced boxes,
// collision shapes, lights and smoke.
const OFF = { x: 0, z: 0 };
const heightAt = (x, z) => groundAt(x + OFF.x, z + OFF.z);
const addBox = (x, z, w, d) => tAddBox(x + OFF.x, z + OFF.z, w, d);
const addCircle = (x, z, r) => tAddCircle(x + OFF.x, z + OFF.z, r);
function withZone(zone, fn) {
  const [dx, dz] = ZONES[zone];
  const n = { b: BOXLIST.length, e: EMISSIVE.length, s: STATIC.length, sm: smokeSources.length, l: lightSpots.length };
  const g = new THREE.Group(); g.position.set(dx, 0, dz); scene.add(g);
  const prev = scene; scene = g; OFF.x = dx; OFF.z = dz;
  try { fn(); } finally { scene = prev; OFF.x = OFF.z = 0; }
  for (let i = n.b; i < BOXLIST.length; i++) { BOXLIST[i][0] += dx; BOXLIST[i][2] += dz; }
  for (let i = n.e; i < EMISSIVE.length; i++) { EMISSIVE[i][0] += dx; EMISSIVE[i][2] += dz; }
  for (let i = n.s; i < STATIC.length; i++) { STATIC[i].x += dx; STATIC[i].z += dz; }
  for (let i = n.sm; i < smokeSources.length; i++) { smokeSources[i].x += dx; smokeSources[i].z += dz; }
  for (let i = n.l; i < lightSpots.length; i++) { lightSpots[i].x += dx; lightSpots[i].z += dz; }
}

// ---------- static meshes merged by colour ----------
// Roofs, towers and other one-off solids are collected here and merged into one mesh per colour,
// so a city of hundreds of houses costs a handful of draw calls instead of hundreds.
const STATIC = [];
function staticMesh(geo, color, x, y, z, ry = 0, o = {}) { STATIC.push({ geo, color, x, y, z, ry, double: !!o.double, shadow: o.shadow !== false }); }
function flushStatic() {
  const groups = new Map(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  for (const st of STATIC) {
    const key = st.color + (st.double ? 'd' : '') + (st.shadow ? 's' : '');
    if (!groups.has(key)) groups.set(key, { color: st.color, double: st.double, shadow: st.shadow, parts: [], n: 0 });
    const g = groups.get(key), geo = st.geo.index ? st.geo.toNonIndexed() : st.geo;
    e.set(0, st.ry, 0); q.setFromEuler(e); p.set(st.x, st.y, st.z); m.compose(p, q, one);
    const pos = geo.attributes.position.clone(); pos.applyMatrix4(m);
    g.parts.push(pos.array); g.n += pos.array.length;
  }
  for (const g of groups.values()) {
    const arr = new Float32Array(g.n); let o = 0;
    for (const a of g.parts) { arr.set(a, o); o += a.length; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(arr, 3)); geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, lambert(g.color, { flatShading: true, side: g.double ? THREE.DoubleSide : THREE.FrontSide }));
    mesh.castShadow = g.shadow; mesh.receiveShadow = true; scene.add(mesh);
  }
  STATIC.length = 0;
}

// ---------- terrain colors ----------
const C = (hex) => new THREE.Color(hex);
const COL = {
  grass1: C(0x6a9a3c), grass2: C(0x4f8432), forest: C(0x3d6a2a), dirt: C(0x9a7d55), sand: C(0xc9b27c),
  mud: C(0x6e6045), rock: C(0x7d7a70), quarry: C(0x9a7350), field: C(0x7a5a38), meadow: C(0x8aaa44),
  sunmeadow: C(0xa8b848), moss: C(0x4a6a3a), heath: C(0x7a7a4a), heather: C(0x7a5a6a), dry: C(0x9a9a5a), pine: C(0x35552a),
};
const WOOD = zp('greywood', -150, -20), HIDE = zp('hideout', -165, 165), CAMP = zp('bandits', 190, 15);
function terrainColor(x, z, h, out) {
  const n = fbm(x * 0.05 + 30, z * 0.05);
  out.copy(COL.grass1).lerp(COL.grass2, n);
  const dg = dist(x, z, WOOD[0], WOOD[1]);
  if (dg < 125) out.lerp(COL.forest, smooth(125, 70, dg) * 0.85);
  const dh = dist(x, z, HIDE[0], HIDE[1]);
  if (dh < 90) out.lerp(COL.forest, smooth(90, 50, dh) * 0.6);
  // the new wilds
  const W = WILDS;
  const dp = dist(x, z, W.pinewatch[0], W.pinewatch[1]);
  if (dp < 140) out.lerp(COL.pine, smooth(140, 70, dp) * 0.8);
  const dd = dist(x, z, W.downs[0], W.downs[1]);
  if (dd < 125) { out.lerp(COL.heath, smooth(125, 60, dd) * 0.75); if (fbm(x * 0.04 + 9, z * 0.04) > 0.55) out.lerp(COL.heather, smooth(125, 60, dd) * 0.5); }
  const de = dist(x, z, W.ironreach[0], W.ironreach[1]);
  if (de < 125) out.lerp(COL.dry, smooth(125, 60, de) * 0.6);
  const df = dist(x, z, W.fenwick[0], W.fenwick[1]);
  if (df < 95) out.lerp(COL.moss, smooth(95, 40, df) * 0.8);
  const dm = dist(x, z, W.sunmeadow[0], W.sunmeadow[1]);
  if (dm < 110) out.lerp(COL.sunmeadow, smooth(110, 50, dm) * (0.55 + 0.25 * fbm(x * 0.03, z * 0.03 + 5)));
  if (fbm(x * 0.02 - 40, z * 0.02 + 70) > 0.62) out.lerp(COL.meadow, 0.5);
  if (inField(x, z)) out.lerp(COL.field, 0.9);
  const dc = dist(x, z, CAMP[0], CAMP[1]);
  if (dc < 30) out.lerp(COL.dirt, smooth(30, 15, dc) * 0.6);
  const dhc = dist(x, z, HIDE[0], HIDE[1]);
  if (dhc < 30) out.lerp(COL.dirt, smooth(30, 15, dhc) * 0.5);
  for (const k of ['thornwick', 'stones', 'watchtower']) { const d = dist(x, z, W[k][0], W[k][1]); if (d < 22) out.lerp(COL.dirt, smooth(22, 8, d) * 0.45); }
  const rd = roadDist(x, z);
  if (rd < 4.5) out.lerp(COL.dirt, smooth(4.5, 2.2, rd));
  const dv = dist(x, z, 0, 0);
  if (dv < 18) out.lerp(COL.dirt, smooth(18, 10, dv) * 0.7);
  if (h > 16) out.lerp(COL.rock, smooth(16, 26, h));
  const dl = dist(x, z, LAKE.x, LAKE.z);
  if (dl < 64) { if (h < 1.4) out.lerp(COL.sand, smooth(1.4, 0.3, h)); if (h < -0.8) out.lerp(COL.mud, smooth(-0.8, -3, h)); }
  const dq = dist(x, z, QUARRY.x, QUARRY.z);
  if (dq < 50) out.lerp(COL.quarry, smooth(50, 30, dq));
  if (Math.abs(x - CITY.x) < 210 && Math.abs(z - CITY.z) < 210) cityColor(x - CITY.x, z - CITY.z, out);
  out.multiplyScalar(0.92 + hash(Math.floor(x * 0.5), Math.floor(z * 0.5)) * 0.12);
  return out;
}

const CC = { cobble: C(0x55504a), cobble2: C(0x4a4640), earth: C(0x54493a), garden: C(0x46652e), upper: C(0x66625a), plaza: C(0x9a9284), under: C(0x45423c) };
/** Ground colour inside Valcrest (the streets themselves are paved strips drawn on top). */
function cityColor(lx, lz, out) {
  const k = smooth(8, -3, wallSD(lx, lz));
  if (k <= 0) return;
  const c = new THREE.Color();
  c.copy(((Math.floor(lx / 2.6) + Math.floor(lz / 2.6)) & 1) ? CC.cobble : CC.cobble2);
  const lvl = levelOf(lx, lz);
  if (lvl === 'up') c.lerp(CC.upper, 0.3);
  // the middles of blocks are yards and little gardens
  const sd = streetEdgeDist(lx, lz);
  if (sd > 6) c.lerp(fbm(lx * 0.2, lz * 0.2) > 0.5 ? CC.garden : CC.earth, smooth(6, 9, sd) * 0.8);
  const [px, pz] = DISTRICTS.plaza;
  if (Math.hypot(lx - px, lz - pz) < 31) c.copy(CC.plaza);
  const [ux, uz] = DISTRICTS.undercroft; if (Math.hypot(lx - ux, lz - uz) < 10.5) c.copy(CC.under);
  const [gx, gz] = DISTRICTS.garden; if (Math.hypot(lx - gx, lz - gz) < 13) c.copy(CC.garden);
  out.lerp(c, k);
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

/** Every building's footprint [x, z, w, d, rotation], for drawing the map. */
const FOOTPRINTS = [];
function building(x, z, w, d, h, rot, o = {}) {
  const wall = o.wall ?? 0xd8c9a8, roof = o.roof ?? 0x8a3a2a, beam = o.beam ?? 0x4a3222;
  const y0 = Math.min(heightAt(x - w / 2, z - d / 2), heightAt(x + w / 2, z - d / 2), heightAt(x - w / 2, z + d / 2), heightAt(x + w / 2, z + d / 2), heightAt(x, z));
  const f = frame(x, z, rot);
  const by = y0 - 2;
  let [cx, cz] = f(0, 0);
  box(cx, by + (h + 2) / 2, cz, w, h + 2, d, wall, rot);
  // stone foundation
  box(cx, y0 + 0.3, cz, w + 0.3, 0.6, d + 0.3, 0x777068, rot);
  // corner posts and beams (timber framing; stone manors and warehouses are plain)
  if (!o.plain) {
    for (const [lx, lz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) {
      const [px, pz] = f(lx, lz); box(px, y0 + h / 2, pz, 0.45, h, 0.45, beam, rot);
    }
    for (const s of [-1, 1]) {
      let [px, pz] = f(0, s * d / 2); box(px, y0 + h * 0.55, pz, w, 0.3, 0.5, beam, rot);
      [px, pz] = f(s * w / 2, 0); box(px, y0 + h * 0.55, pz, 0.5, 0.3, d, beam, rot);
      [px, pz] = f(0, s * d / 2); box(px, y0 + h - 0.1, pz, w, 0.3, 0.5, beam, rot);
    }
  }
  // door
  [cx, cz] = f(0, d / 2 + 0.05); box(cx, y0 + 1.2, cz, 1.6, 2.4, 0.25, 0x3a2414, rot);
  // windows
  for (const lx of [-w / 4, w / 4]) { const [px, pz] = f(lx, d / 2 + 0.05); glow(px, y0 + h * 0.72, pz, 1.0, 0.9, 0.2, 0xffd27a); }
  for (const s of [-1, 1]) { const [px, pz] = f(s * (w / 2 + 0.05), 0); glow(px, y0 + h * 0.72, pz, 0.2, 0.9, 1.0, 0xffd27a); }
  // roof
  const rh = o.roofH ?? Math.min(w, d) * 0.55;
  staticMesh(o.ridgeX ? gableGeo(d + 1.2, w + 1.4, rh) : gableGeo(w + 1.4, d + 1.2, rh), roof, x, y0 + h, z, rot + (o.ridgeX ? Math.PI / 2 : 0), { double: true });
  // chimney
  if (o.chimney) { const [px, pz] = f(w / 4, -d / 4); box(px, y0 + h + rh * 0.6, pz, 0.9, rh * 1.2, 0.9, 0x6a625a, rot); if (o.smoke !== false) smokeSources.push({ x: px, y: y0 + h + rh * 1.2 + 0.1, z: pz, chimney: true }); }
  FOOTPRINTS.push([x + OFF.x, z + OFF.z, w, d, rot]);
  const q = rot / (Math.PI / 2);
  if (Math.abs(q - Math.round(q)) < 0.02) {
    const odd = Math.abs(Math.round(q)) % 2 === 1;
    addBox(x, z, odd ? d : w, odd ? w : d);
  } else {
    // turned at an angle: cover the footprint with a row of circles instead of a box
    const long = Math.max(w, d), short = Math.min(w, d), alongW = w >= d, n = Math.max(2, Math.ceil(long / (short * 0.6)));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n - 0.5, [px, pz] = alongW ? f(t * (long - short * 0.5), 0) : f(0, t * (long - short * 0.5));
      addCircle(px, pz, short / 2 + 0.15);
    }
  }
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
const vegTiles = [];
const SUNMILL = [WILDS.sunmeadow[0] + 18, WILDS.sunmeadow[1] + 16], SCOUTCAMP = [WILDS.ironreach[0] + 12, WILDS.ironreach[1] - 10];
function placeVegetation() {
  const pines = [], oaks = [], rocks = [], bushes = [];
  const rnd = (() => { let s = 1337; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
  const W = WILDS, at = (k) => W[k];
  const keepClear = [
    [0, 0, 58], [...zp('farms', 125, 40), 62], [...CAMP, 30], [LAKE.x, LAKE.z, 64], [QUARRY.x, QUARRY.z, 52], [...HIDE, 34], [...zp('quarry', 118, -112), 16],
    [...zp('lake', -15, 115), 14], [...at('thornwick'), 30], [...at('pass'), 26], [...at('stones'), 18], [...at('watchtower'), 14], [...SUNMILL, 16], [...SCOUTCAMP, 18],
  ];
  const blocked = (x, z) => roadDist(x, z) < 6 || keepClear.some(([cx, cz, r]) => dist(x, z, cx, cz) < r) || wallSD(x - CITY.x, z - CITY.z) < 22 || cityWaterSD(x, z) < 4;
  for (let gx = X0 + 6; gx <= X0 + SIZE_X - 6; gx += 4.5) for (let gz = Z0 + 6; gz <= Z0 + SIZE_Z - 6; gz += 4.5) {
    const x = gx + (rnd() - 0.5) * 4, z = gz + (rnd() - 0.5) * 4;
    if (blocked(x, z)) continue;
    const dg = dist(x, z, WOOD[0], WOOD[1]), dh = dist(x, z, HIDE[0], HIDE[1]);
    const dp = dist(x, z, at('pinewatch')[0], at('pinewatch')[1]), dd = dist(x, z, at('downs')[0], at('downs')[1]);
    const de = dist(x, z, at('ironreach')[0], at('ironreach')[1]), df = dist(x, z, at('fenwick')[0], at('fenwick')[1]), dm = dist(x, z, at('sunmeadow')[0], at('sunmeadow')[1]);
    let dens = 0.035 + (fbm(x * 0.015 + 100, z * 0.015) > 0.58 ? 0.25 : 0);
    let pineChance = 0.3, rockK = 0.02, bushK = 0.04;
    if (dg < 115) { dens = Math.max(dens, 0.3 * smooth(115, 70, dg) + 0.04); pineChance = 0.65; }
    if (dh < 85) dens = Math.max(dens, 0.32 * smooth(85, 45, dh));
    if (dp < 135) { dens = Math.max(dens, 0.34 * smooth(135, 60, dp) + 0.03); pineChance = 0.92; }
    if (df < 90) { dens = Math.max(dens * 0.6, 0.12); pineChance = 0.1; bushK = 0.12; }
    if (dd < 115) { dens = dens * (1 - smooth(115, 60, dd)) + 0.012; rockK = 0.05; bushK = 0.09; pineChance = 0.5; }
    if (de < 115) { dens = dens * 0.5 + 0.05; rockK = 0.06; pineChance = 0.6; }
    if (dm < 105) { dens *= 1 - 0.85 * smooth(105, 55, dm); bushK = 0.03; }
    const e = Math.max(Math.abs(x - CX) - (SIZE_X / 2 - 80), Math.abs(z - CZ) - (SIZE_Z / 2 - 80));
    if (e > 10) { dens = 0.3; pineChance = 0.8; }
    const h = heightAt(x, z);
    if (h > 30) continue;
    const r = rnd();
    if (r < dens) {
      const sc = 0.8 + rnd() * 0.7;
      (rnd() < pineChance ? pines : oaks).push([x, h, z, sc, rnd()]);
      if (e < 15) addCircle(x, z, 0.55 * sc);
    } else if (r < dens + rockK) rocks.push([x, h, z, 0.5 + rnd() * 1.4, rnd()]);
    else if (r < dens + rockK + bushK) bushes.push([x, h, z, 0.5 + rnd() * 0.6, rnd()]);
  }
  const col = new THREE.Color();
  // Each kind of plant is drawn as instanced meshes, one per 160-yard tile, so tiles out of view
  // (or beyond the fog) are skipped entirely instead of drawing every tree in the vale every frame.
  const TILE = 160;
  const make = (geo, mat, list, fn) => {
    const tiles = new Map();
    list.forEach((t) => { const k = Math.floor((t[0] - X0) / TILE) + ',' + Math.floor((t[2] - Z0) / TILE); if (!tiles.has(k)) tiles.set(k, []); tiles.get(k).push(t); });
    for (const [k, items] of tiles) {
      const m = new THREE.InstancedMesh(geo, mat, items.length);
      items.forEach((t, i) => { fn(t, i, m); });
      m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m);
      const [ti, tj] = k.split(',').map(Number);
      vegTiles.push({ mesh: m, x: X0 + (ti + 0.5) * TILE, z: Z0 + (tj + 0.5) * TILE });
    }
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

const FIELDS_LOCAL = [[95, 48, 117, 76], [127, 48, 152, 76]];
function buildFarm() {
  building(106, 12, 10, 8, 4, 0, { wall: 0xe8dcc0, roof: 0x7a4a2a, chimney: true });
  building(142, 12, 11, 13, 5.5, 0, { wall: 0x9a3a2a, roof: 0x4a3a32, beam: 0xe0d0b0 });
  for (const f of FIELDS_LOCAL) {
    const [x0, z0, x1, z1] = f;
    fence(x0 - 1, z0 - 1, x1 + 1, z0 - 1); fence(x0 - 1, z1 + 1, x1 + 1, z1 + 1);
    fence(x0 - 1, z0 - 1, x0 - 1, z1 + 1); fence(x1 + 1, z0 - 1, x1 + 1, z0 + (z1 - z0) / 2 - 3); fence(x1 + 1, z0 + (z1 - z0) / 2 + 3, x1 + 1, z1 + 1);
    const golden = f === FIELDS_LOCAL[1];
    for (let z = z0 + 1.5; z < z1 - 0.5; z += 2.2) {
      for (let x = x0 + 1; x < x1 - 1; x += 3) {
        const y = heightAt(x + 1.3, z);
        box(x + 1.3, y + 0.35, z, 2.6, 0.7, 0.8, golden ? 0xc8a84a : 0x5a9a3a);
      }
    }
  }
  // haystacks
  for (const [x, z] of [[125, 22], [128, 25], [156, 21], [120, 84]]) { // (clear of the road)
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
    const x = 10 + Math.cos(a) * r, z = 175 + Math.sin(a) * r; // (the lake's centre in this area's own coordinates)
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
  const tx = 174, tz = -186, ty = heightAt(tx, tz), ta = Math.atan2(160 - tx, -160 - tz); // towards the pit's centre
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
/**
 * The map image used by the minimap and the world map: 2048 px for the 640-yard valley (3.2 px per
 * yard). Terrain colour is smooth, so it is computed at 512 and scaled up; hill shading, contour
 * lines and the shoreline are computed at 1024 from the height grid (cheap); roads, buildings,
 * trees and the city walls are drawn as crisp shapes at full size.
 */
const MAP_K = 2.4; // map pixels per yard
function buildMapCanvas(pines, oaks) {
  const W = Math.round(SIZE_X * MAP_K), H = Math.round(SIZE_Z * MAP_K);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const k = MAP_K, X = (x) => (x - X0) * k, Z = (z) => (z - Z0) * k;
  // 1. terrain colour (low resolution, smoothly scaled)
  {
    const rw = Math.round(W / 4), rh = Math.round(H / 4), lo = document.createElement('canvas'); lo.width = rw; lo.height = rh;
    const lctx = lo.getContext('2d'), img = lctx.createImageData(rw, rh), c = new THREE.Color();
    for (let j = 0; j < rh; j++) for (let i = 0; i < rw; i++) {
      const x = X0 + (i + 0.5) / rw * SIZE_X, z = Z0 + (j + 0.5) / rh * SIZE_Z;
      terrainColor(x, z, heightAt(x, z), c);
      const o = (j * rw + i) * 4;
      img.data[o] = c.r * 255; img.data[o + 1] = c.g * 255; img.data[o + 2] = c.b * 255; img.data[o + 3] = 255;
    }
    lctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(lo, 0, 0, W, H);
  }
  // 2. relief: hill shading lit from the north-west, contour lines every 2.5 yards, and the lake
  {
    const rw = Math.round(W / 2), rh = Math.round(H / 2), hi = document.createElement('canvas'); hi.width = rw; hi.height = rh;
    const hctx = hi.getContext('2d'), img = hctx.createImageData(rw, rh), st = SIZE_X / rw;
    const water = (x, z, h) => h < WATER_Y - 0.05 && (dist(x, z, LAKE.x, LAKE.z) < LAKE.r + 8 || cityWaterSD(x, z) < 6);
    for (let j = 0; j < rh; j++) for (let i = 0; i < rw; i++) {
      const x = X0 + (i + 0.5) * st, z = Z0 + (j + 0.5) * st;
      const h = heightAt(x, z), hx = heightAt(x + st, z), hz = heightAt(x, z + st);
      const o = (j * rw + i) * 4, d = img.data;
      if (water(x, z, h)) {
        // deeper water is darker; a pale rim marks the shore
        const shore = !water(x + st, z, hx) || !water(x, z + st, hz) || !water(x - st, z, heightAt(x - st, z)) || !water(x, z - st, heightAt(x, z - st));
        const deep = Math.min(1, -h / 4.5);
        if (shore) { d[o] = 200; d[o + 1] = 225; d[o + 2] = 235; d[o + 3] = 230; }
        else { d[o] = 50 - deep * 22; d[o + 1] = 104 - deep * 34; d[o + 2] = 150 - deep * 30; d[o + 3] = 255; }
        continue;
      }
      // slope towards the light (north-west) brightens, away darkens; saturates gently on cliffs
      const slope = (h - heightAt(x - st, z - st)) / (st * 1.414);
      const lit = Math.tanh(slope * 0.8);
      const grad = Math.hypot(hx - h, hz - h) / st;
      // contour lines every 2.5 yards on gentle ground, only every 10 on steeper slopes, none on cliffs
      const band = Math.floor(h / 2.5), major = Math.floor(h / 10);
      const minorLine = grad < 0.9 && (band !== Math.floor(hx / 2.5) || band !== Math.floor(hz / 2.5));
      const majorLine = grad < 2.2 && (major !== Math.floor(hx / 10) || major !== Math.floor(hz / 10));
      if ((minorLine || majorLine) && h > 1) { d[o] = 40; d[o + 1] = 30; d[o + 2] = 15; d[o + 3] = majorLine ? 60 : 30; }
      else if (lit > 0) { d[o] = 255; d[o + 1] = 248; d[o + 2] = 220; d[o + 3] = lit * 75; }
      else { d[o] = 10; d[o + 1] = 18; d[o + 2] = 8; d[o + 3] = -lit * 95; }
    }
    hctx.putImageData(img, 0, 0);
    ctx.drawImage(hi, 0, 0, W, H);
  }
  // 3. fields (furrows)
  ctx.strokeStyle = 'rgba(70,45,20,0.35)'; ctx.lineWidth = 1.2;
  for (const f of FIELDS) for (let z = f[1] + 1.5; z < f[3]; z += 2.2) { ctx.beginPath(); ctx.moveTo(X(f[0]), Z(z)); ctx.lineTo(X(f[2]), Z(z)); ctx.stroke(); }
  // 4. roads: a dark edge under a packed-dirt centre
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const [w, col] of [[4.6, 'rgba(60,40,20,0.55)'], [3.2, '#b89a68']]) {
    ctx.strokeStyle = col; ctx.lineWidth = w * k;
    for (const r of ROADS) { ctx.beginPath(); r.forEach(([x, z], n) => (n ? ctx.lineTo(X(x), Z(z)) : ctx.moveTo(X(x), Z(z)))); ctx.stroke(); }
  }
  // 5. trees: dark pine dots and rounder, lighter oak crowns, each with a soft shadow
  const tree = (t, r, col, hl) => {
    const x = X(t[0]), y = Z(t[2]), R = r * t[3] * k;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.arc(x + R * 0.35, y + R * 0.35, R, 0, 7); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.fill();
    ctx.fillStyle = hl; ctx.beginPath(); ctx.arc(x - R * 0.3, y - R * 0.3, R * 0.45, 0, 7); ctx.fill();
  };
  for (const t of pines) tree(t, 1.1, '#24461f', '#2e5628');
  for (const t of oaks) tree(t, 1.5, '#3a6a2a', '#5a8a3a');
  // 6. the city, then buildings and walls as solid blocks with a lit edge
  drawCityOnMap(ctx, k, X, Z);
  // walls, towers and other solid blocks, then every building at its real angle
  const block = (x, y, w, h) => {
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x + 2, y + 2, w, h);
    ctx.fillStyle = '#6e4a34'; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(255,230,190,0.35)'; ctx.lineWidth = 1.5; ctx.strokeRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5);
    ctx.strokeStyle = 'rgba(20,10,5,0.85)'; ctx.lineWidth = 1; ctx.strokeRect(x, y, w, h);
  };
  for (const b of boxes) block(X(b.x0), Z(b.z0), (b.x1 - b.x0) * k, (b.z1 - b.z0) * k);
  for (const [x, z, w, d, rot] of FOOTPRINTS) {
    ctx.save(); ctx.translate(X(x), Z(z)); ctx.rotate(-rot);
    block(-w / 2 * k, -d / 2 * k, w * k, d * k);
    ctx.restore();
  }
  return cv;
}

// ---------- Valcrest ----------
export const cityFx = { crystals: [], fountain: null, banners: [], pigeonsSpot: null };
const STONE = 0xb4ad9c, STONE_D = 0x8f897b, SLATE = 0x3e4f72, ROYAL = 0x23407a;
let bannerTex = null;
function makeBannerTexture() {
  if (typeof document === 'undefined') return null; // headless build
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
  staticMesh(new THREE.CylinderGeometry(r, r * 1.08, h + 1, 12), o.color ?? STONE, x, y + (h + 1) / 2, z);
  staticMesh(new THREE.CylinderGeometry(r + 0.35, r + 0.35, 0.7, 12), STONE_D, x, y + h * 0.62, z);
  staticMesh(new THREE.CylinderGeometry(r + 0.45, r + 0.2, 1.2, 12), STONE_D, x, y + h + 0.6, z);
  if (o.roof !== false) staticMesh(new THREE.ConeGeometry(r + 0.9, o.roofH ?? r * 2.2, 12), roofColor, x, y + h + 1.2 + (o.roofH ?? r * 2.2) / 2, z);
  if (o.roof !== false) box(x, y + h + 1.2 + (o.roofH ?? r * 2.2) + 0.6, z, 0.12, 1.4, 0.12, 0x333333);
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
  const [x, z] = o.world ? [lx, lz] : cp(lx, lz);
  const walls = [0xe8dcc0, 0xd8c8a8, 0xc8b898, 0xe0d0b8, 0xd0c4b0, 0xb8a890];
  const roofs = [SLATE, 0x6a3a2a, 0x4a5a6a, 0x7a4a2a, 0x3a4a5a];
  const i = Math.abs(Math.round(lx * 7 + lz * 3));
  const y0 = building(x, z, w, d, h, rot, { wall: o.wall ?? walls[i % walls.length], roof: o.roof ?? roofs[i % roofs.length], chimney: o.chimney ?? (i % 3 !== 0), roofH: o.roofH, ridgeX: o.ridgeX, smoke: o.smoke });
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

// ======================================================================
// Valcrest: walls, terraces, streets, blocks, harbour (the plan itself is in sim/cityplan.js)
// ======================================================================
function buildCity() {
  buildCityWall();
  buildStreets();
  // the plaza: fountain, two rings of stalls, trees and benches
  // fountain with statue
  {
    const [fx, fz] = cd('plaza', 0, 0), y = heightAt(fx, fz);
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
  {
    const [px, pz] = DISTRICTS.plaza;
    const AWN = [0xb03a2a, 0x2a5a9a, 0xd8a030, 0x3a7a3a, 0x8a3a8a, 0xd86a2a, 0x2a7a7a, 0xa02a4a];
    [28, 62, 118, 152, 208, 242, 298, 332].forEach((deg, i) => { const a = deg * Math.PI / 180; stall(px + Math.cos(a) * 10.5, pz + Math.sin(a) * 10.5, Math.atan2(Math.cos(a), Math.sin(a)), AWN[i]); });
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + 0.2; stall(px + Math.cos(a) * 18, pz + Math.sin(a) * 18, Math.atan2(Math.cos(a), Math.sin(a)), AWN[(i + 3) % 8]); }
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) / 8 * Math.PI * 2 + 0.2, [x, z] = cp(px + Math.cos(a) * 24.5, pz + Math.sin(a) * 24.5);
      parkTree(x, z, 0.7); const [bx2, bz2] = cp(px + Math.cos(a + 0.14) * 22.5, pz + Math.sin(a + 0.14) * 22.5); bench(bx2, bz2, -a);
      const [lx, lz] = cp(px + Math.cos(a - 0.2) * 27, pz + Math.sin(a - 0.2) * 27); lampPost(lx, lz);
    }
    cityFx.pigeonsSpot = cd('plaza', 0, 0);
  }
  // ---- Cathedral of the Dawn (east) ----
  {
    const [hx, hz] = cd('cathedral', 42, 0);
    const y0 = building(hx, hz, 15, 22, 12, -Math.PI / 2, { wall: 0xece6d4, roof: SLATE, roofH: 8 });
    // buttresses + stained glass along both long sides
    for (let k = -2; k <= 2; k++) for (const s of [-1, 1]) {
      const [bx2, bz2] = cd('cathedral', 42 + k * 4.4, s * 7.9); box(bx2, y0 + 5, bz2, 1.0, 10, 1.4, 0xd8d0bc);
      if (k < 2) { const [gx, gz] = cd('cathedral', 44.2 + k * 4.4, s * 7.56); glow(gx, y0 + 6.5, gz, 1.4, 4.2, 0.15, [0x5a8aff, 0xff6a5a, 0xffd860, 0x8aff9a][(k + 2) % 4]); }
    }
    // west tower with spire
    const [tx, tz] = cd('cathedral', 30, 0);
    box(tx, y0 + 12, tz, 6.4, 24, 6.4, 0xe4ddc8); addBox(tx, tz, 6.4, 6.4);
    box(tx, y0 + 24.3, tz, 7.2, 0.7, 7.2, 0xd8d0bc);
    for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) { const p = new THREE.Mesh(new THREE.ConeGeometry(0.7, 3, 4), lambert(SLATE, { flatShading: true })); p.position.set(tx + dx, y0 + 26.2, tz + dz); p.castShadow = true; scene.add(p); }
    const sp = new THREE.Mesh(new THREE.ConeGeometry(4.2, 16, 8), lambert(SLATE, { flatShading: true })); sp.position.set(tx, y0 + 32.6, tz); sp.castShadow = true; scene.add(sp);
    meshAdd(new THREE.OctahedronGeometry(0.7, 0), 0xd8b44a, tx, y0 + 41.4, tz);
    glow(tx - 3.22, y0 + 15, tz, 0.15, 3.2, 3.2, 0xffb84a);   // rose window
    glow(tx - 3.22, y0 + 15, tz, 0.2, 1.2, 1.2, 0x6a9aff);
    box(tx - 3.25, y0 + 2.2, tz, 0.3, 4.4, 2.8, 0x3a2414);     // great door
    glow(tx - 3.3, y0 + 4.6, tz, 0.1, 0.6, 2.4, 0xffe0a0);
    for (let k = 0; k < 3; k++) { const [sx, sz] = cd('cathedral', 26 - k * 0.8, 0); box(sx, y0 + 0.15 + k * 0.2 - 0.4, sz, 1, 0.4 + k * 0.4, 7, 0xd8d0bc); }
    for (const s of [-1, 1]) { const [bx2, bz2] = cd('cathedral', 25, s * 4); bannerPole(bx2, bz2, -Math.PI / 2); }
    cityFx.bell = { x: tx, z: tz };
  }
  // ---- Spire of Stars (west) ----
  {
    const [tx, tz] = cd('spire', -40, 0), y = heightAt(tx, tz);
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
    const [kx, kz] = cd('keep', 0, -42), y = heightAt(kx, kz);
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
    for (let k = 0; k < 8; k++) { const [sx, sz] = cd('keep', 0, -27 + k); box(sx, heightAt(sx, sz) - 0.05, sz, 8, 0.5, 1.1, 0xcac2b0); }
  }
  // ---- The Copper Kettle (tavern, southeast) ----
  {
    const [tx, tz] = cd('tavern', 22, 26);
    const y0 = cityHouse(...cdl('tavern', 22, 26), 9, 12, 7, -Math.PI / 2, { wall: 0xe0c898, roof: 0x7a3a1a, chimney: true, sign: 0xc87a3a });
    for (const [lx, lz] of [[10, 22], [13, 26.5], [10, 29]]) {
      const [x, z] = cd('tavern', lx, lz), y = heightAt(x, z);
      box(x, y + 0.75, z, 1.6, 0.12, 1.6, 0x7a5a3a); box(x, y + 0.37, z, 0.25, 0.75, 0.25, 0x4a3222);
      for (const s of [-1, 1]) box(x + s * 1.3, y + 0.45, z, 0.4, 0.1, 1.5, 0x6a4a2a);
      box(x + 0.3, y + 0.9, z + 0.2, 0.18, 0.25, 0.18, 0xc8a060); box(x - 0.4, y + 0.9, z - 0.3, 0.18, 0.25, 0.18, 0xc8a060);
      addCircle(x, z, 1.1);
    }
    const [bx2, bz2] = cd('tavern', 16.8, 22); crate(bx2, bz2, 0.9, 0x6a4a2a);
    meshAdd(new THREE.CylinderGeometry(0.5, 0.5, 1.1, 8), 0x6a4a2a, ...(() => { const [x, z] = cd('tavern', 16.8, 30); return [x, heightAt(x, z) + 0.55, z]; })());
    cityFx.tavern = { x: tx, z: tz };
  }
  // ---- Barracks & training yard (southwest) ----
  {
    cityHouse(...cdl('yard', -24, 36), 14, 7, 5, Math.PI, { wall: 0xb8b0a0, roof: SLATE, chimney: true });
    const c = (lx, lz) => cd('yard', lx, lz);
    const [ax, az] = c(-28, 17), [bx2, bz2] = c(-8, 17), [cx2, cz2] = c(-8, 30), [dx, dz] = c(-28, 30);
    fence(ax, az, bx2, bz2, 0x6a4a2a); fence(dx, dz, cx2, cz2, 0x6a4a2a); fence(ax, az, dx, dz, 0x6a4a2a);
    fence(bx2, bz2, ...c(-8, 21), 0x6a4a2a); fence(...c(-8, 27), cx2, cz2, 0x6a4a2a);
    for (const [lx, lz] of [[-27, 22], [-27, 27]]) { const [x, z] = c(lx, lz), y = heightAt(x, z); box(x, y + 1, z, 0.5, 2, 2.4, 0x5a3e26); for (let k = 0; k < 4; k++) box(x + 0.3, y + 1.4, z - 0.9 + k * 0.6, 0.06, 1.8, 0.08, 0xb8c0c8, 0, 0.2); }
    const [ex, ez] = c(-12, 29); meshAdd(new THREE.CylinderGeometry(0.9, 0.9, 0.2, 16), 0xe8dcc0, ex, heightAt(ex, ez) + 1.4, ez).rotation.x = Math.PI / 2;
    for (const s of [-1, 1]) { const [px, pz] = c(-8.4, 24 + s * 3.4); bannerPole(px, pz, Math.PI / 2); }
  }
  // ---- shops on the main avenue ----
  cityHouse(...cdl('avenue', -11, 34), 7, 6, 4.6, Math.PI / 2, { sign: 0x9aa4b0, chimney: true });   // weaponsmith (door east)
  cityHouse(...cdl('avenue', 12, 36), 7, 6, 4.6, -Math.PI / 2, { sign: 0x8a5ac8 });                  // clothier (door west)
  { const [ax, az] = cd('avenue', -7.4, 36.5), y = heightAt(ax, az); box(ax, y + 0.45, az, 1.2, 0.9, 0.6, 0x333333); }
  // ---- The Undercroft: old cellar arches, crates, a lantern ----
  {
    const [ux, uz] = cd('undercroft', -26, -28);
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * Math.PI * 2; if (Math.abs(a - 0.6) < 0.45) continue; // opening toward the plaza (southeast)
      const x = ux + Math.cos(a) * 10.3, z = uz + Math.sin(a) * 10.3, y = heightAt(x, z);
      box(x, y + 0.9, z, 4.2, 1.8, 1.1, 0x7a746a, -a + Math.PI / 2);
      if (i % 2 === 0) { box(x, y + 2.6, z, 0.9, 3.4, 0.9, 0x6a645a); }
      addCircle(x, z, 1.2);
    }
    for (const [lx, lz, s] of [[-30, -24, 1], [-29, -25, 0.8], [-21, -33, 1.1], [-24, -35, 0.9], [-32, -31, 1], [-31, -33, 0.8]]) { const [x, z] = cd('undercroft', lx, lz); crate(x, z, s, 0x5a4a32, lx); addCircle(x, z, 0.6 * s); }
    for (const [lx, lz] of [[-31, -27], [-22, -31]]) { const [x, z] = cd('undercroft', lx, lz); meshAdd(new THREE.CylinderGeometry(0.5, 0.55, 1.2, 8), 0x5a3e26, x, heightAt(x, z) + 0.6, z); addCircle(x, z, 0.6); }
    const [lx, lz] = cd('undercroft', -26, -36); glow(lx, heightAt(lx, lz) + 2.2, lz, 0.3, 0.45, 0.3, 0xffb050);
  }
  // ---- Queen's Garden (northeast) ----
  {
    for (const [lx, lz, s] of [[20, -33, 1], [34, -20, 1.1], [31, -34, 0.9], [18, -20, 0.8], [36, -28, 0.85]]) { const [x, z] = cd('garden', lx, lz); parkTree(x, z, s); }
    for (const [lx, lz, ry] of [[24, -20, Math.PI], [33, -31, -Math.PI / 4], [21, -30, Math.PI / 2]]) { const [x, z] = cd('garden', lx, lz); bench(x, z, ry); }
    const cols = [0xd84a6a, 0xe8c040, 0xb06ad8, 0xffffff, 0xff8a3a];
    for (let i = 0; i < 70; i++) { const a = i * 2.4, r = 3 + (i % 9) * 0.9; const [x, z] = cd('garden', 26 + Math.cos(a) * r, -26 + Math.sin(a) * r); box(x, heightAt(x, z) + 0.18, z, 0.25, 0.3, 0.25, cols[i % cols.length], a); }
    const [px, pz] = cd('garden', 26, -26), y = heightAt(px, pz);
    const pond = new THREE.Mesh(new THREE.CircleGeometry(2.6, 24), new THREE.MeshLambertMaterial({ color: 0x3a7aa0, emissive: 0x0a2030 }));
    pond.rotation.x = -Math.PI / 2; pond.position.set(px, y + 0.05, pz); scene.add(pond);
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; box(px + Math.cos(a) * 2.8, y + 0.2, pz + Math.sin(a) * 2.8, 1.5, 0.4, 0.6, STONE, -a + Math.PI / 2); }
    addCircle(px, pz, 3);
  }
  buildTerraceWalls();
  buildHarbour();
  buildBlocks();
  // lamps along the main streets
  let side = 1;
  for (const sg of STREET_SEGS) {
    if (sg.hw < 3.3 || sg.bridge) continue;
    const L = Math.hypot(sg.bx - sg.ax, sg.bz - sg.az), ux = (sg.bx - sg.ax) / L, uz = (sg.bz - sg.az) / L;
    for (let t = 6; t < L - 4; t += 17) { side = -side; const [x, z] = cp(sg.ax + ux * t - uz * side * (sg.hw - 0.4), sg.az + uz * t + ux * side * (sg.hw - 0.4)); lampPost(x, z); }
  }
}

// ---------------- the city wall, its towers and the South Gate ----------------
function buildCityWall() {
  const WH = 13, orient = Math.sign(WALL.reduce((a, [x, z], i) => { const [x2, z2] = WALL[(i + 1) % WALL.length]; return a + (x * z2 - x2 * z); }, 0));
  for (let i = 0; i < WALL.length; i++) {
    const [ax, az] = WALL[i], [bx, bz] = WALL[(i + 1) % WALL.length], L = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / L, uz = (bz - az) / L, nx = uz * orient, nz = -ux * orient; // outward
    const n = Math.ceil(L / 6), ang = Math.atan2(ux, uz);
    for (let k = 0; k < n; k++) {
      const t0 = k / n * L, t1 = (k + 1) / n * L, mx = ax + ux * (t0 + t1) / 2, mz = az + uz * (t0 + t1) / 2;
      if (harbourSD(mx, mz) < 4) continue; // the water gate
      if (Math.abs(mx - GATE[0]) < 7 && Math.abs(mz - GATE[1]) < 5) continue; // the gatehouse
      const [wx, wz] = cp(mx, mz);
      const base = Math.min(...[[ax + ux * t0, az + uz * t0], [ax + ux * t1, az + uz * t1], [mx, mz]].map(([x, z]) => groundHeight(...cp(x, z)))) - 1.5;
      const len = t1 - t0 + 0.3;
      box(wx, base + WH / 2, wz, 3, WH, len, STONE, ang);
      box(wx + nx * 1.2, base + 1.4, wz + nz * 1.2, 1.4, 2.8, len, STONE_D, ang); // plinth
      for (let m = 0; m < 3; m++) { const t = t0 + (m + 0.5) / 3 * (t1 - t0); const [qx, qz] = cp(ax + ux * t + nx * 1.15, az + uz * t + nz * 1.15); box(qx, base + WH + 0.5, qz, 0.7, 1.0, 1.0, STONE, ang); }
      for (let c = 0; c <= 3; c++) { const t = t0 + c / 3 * (t1 - t0); const [cx, cz] = cp(ax + ux * t, az + uz * t); addCircle(cx, cz, 1.7); }
    }
    // towers at the corners and every ~55 yards
    const nt = Math.max(1, Math.round(L / 55));
    for (let k = 0; k < nt; k++) {
      const t = k / nt * L, tx = ax + ux * t, tz = az + uz * t;
      if (harbourSD(tx, tz) < 6 || (Math.abs(tx - GATE[0]) < 16 && Math.abs(tz - GATE[1]) < 6)) continue;
      const [px, pz] = cp(tx, tz); roundTower(px, pz, 4.2, 17, SLATE, { y: groundHeight(px, pz) });
    }
  }
  // big towers wherever the wall meets the water (the water gate, and where the walls reach the sea)
  for (let i = 0; i < WALL.length; i++) {
    const [ax, az] = WALL[i], [bx, bz] = WALL[(i + 1) % WALL.length], L = Math.hypot(bx - ax, bz - az);
    let prev = harbourSD(ax, az) < 4;
    for (let t = 2; t <= L; t += 2) {
      const x = ax + (bx - ax) * t / L, z = az + (bz - az) * t / L, wet = harbourSD(x, z) < 4;
      if (wet !== prev) { const bt = wet ? t - 4 : t + 2, [px, pz] = cp(ax + (bx - ax) * bt / L, az + (bz - az) * bt / L); roundTower(px, pz, 5.5, 21, SLATE, { y: Math.max(1, groundHeight(px, pz)) }); }
      prev = wet;
    }
  }
  // the gatehouse
  const [gx0, gz0] = cp(GATE[0], GATE[1]), wy = groundHeight(gx0, gz0) - 1;
  for (const s of [-1, 1]) {
    const [tx, tz] = cp(GATE[0] + s * 7.6, GATE[1]);
    box(tx, wy + 8.5, tz, 6, 17, 6, STONE);
    box(tx, wy + 17.4, tz, 6.6, 0.8, 6.6, STONE_D);
    crenellate(tx - 3, tz + 3.1, tx + 3, tz + 3.1, wy + 18.2, 4); crenellate(tx - 3, tz - 3.1, tx + 3, tz - 3.1, wy + 18.2, 4);
    crenellate(tx - 3.1, tz - 3, tx - 3.1, tz + 3, wy + 18.2, 4); crenellate(tx + 3.1, tz - 3, tx + 3.1, tz + 3, wy + 18.2, 4);
    staticMesh(new THREE.ConeGeometry(4.2, 6, 4), SLATE, tx, wy + 21.5, tz, Math.PI / 4);
    glow(tx, wy + 12, tz + 3.02, 0.6, 1.4, 0.1, 0xffd890);
    addBox(tx, tz, 6, 6);
    banner(tx, wy + 15.5, tz + 3.1, 0, 2.2, 6);
    brazier(tx - s * 3.6, tz + 5);
  }
  box(gx0, wy + 14.2, gz0, 9.4, 5.6, 5.4, STONE);
  box(gx0, wy + 11.2, gz0, 9.4, 0.5, 5.6, STONE_D);
  crenellate(gx0 - 4.6, gz0 + 2.8, gx0 + 4.6, gz0 + 2.8, wy + 17.5, 5);
  for (let k = -3; k <= 3; k++) box(gx0 + k * 1.2, wy + 10.4, gz0, 0.14, 1.6, 0.14, 0x2a2a2a);
  box(gx0, wy + 11.2, gz0 + 2.75, 3, 1.2, 0.1, 0xd8b44a);
}

// ---------------- paved streets: real strips on the ground, so they read clearly ----------------
function buildStreets() {
  const pos = [], col = [], c = new THREE.Color();
  const tone = (hw) => (hw >= 3.3 ? 0xd0bf9c : hw >= 2.9 ? 0xbcb4a2 : 0xb4a68c);
  const vtx = (lx, lz, lift = 0.08) => { const [x, z] = cp(lx, lz); return [x, heightAt(x, z) + lift, z]; };
  const tri = (a, b, d, hex, j) => {
    // always face up: if the winding points down, swap two corners
    const ny = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]);
    if (ny < 0) [b, d] = [d, b];
    for (const v of [a, b, d]) { pos.push(...v); c.setHex(hex).multiplyScalar(0.9 + hash(Math.floor(v[0] * 0.7) + j, Math.floor(v[2] * 0.7)) * 0.2); col.push(c.r, c.g, c.b); } };
  for (const sg of STREET_SEGS) {
    if (sg.bridge) continue;
    const L = Math.hypot(sg.bx - sg.ax, sg.bz - sg.az), ux = (sg.bx - sg.ax) / L, uz = (sg.bz - sg.az) / L, nx = -uz, nz = ux, n = Math.max(1, Math.ceil(L / 2));
    const hex = tone(sg.hw);
    for (let k = 0; k < n; k++) {
      const t0 = k / n * L, t1 = (k + 1) / n * L;
      const p = (t, s) => vtx(sg.ax + ux * t + nx * s * sg.hw, sg.az + uz * t + nz * s * sg.hw);
      const a = p(t0, -1), b = p(t0, 1), d = p(t1, -1), e = p(t1, 1);
      tri(a, d, b, hex, k); tri(b, d, e, hex, k);
      // darker gutter stones along both edges
      const g = (t, s, w) => vtx(sg.ax + ux * t + nx * s * w, sg.az + uz * t + nz * s * w, 0.09);
      for (const s of [-1, 1]) { const a2 = g(t0, s, sg.hw - 0.35), b2 = g(t0, s, sg.hw), d2 = g(t1, s, sg.hw - 0.35), e2 = g(t1, s, sg.hw); tri(a2, d2, b2, 0x5a544a, 1); tri(b2, d2, e2, 0x5a544a, 1); }
    }
  }
  // round junctions where streets meet, and the plaza's paving
  const junction = new Map();
  for (const sg of STREET_SEGS) for (const [k, x, z] of [[sg.a, sg.ax, sg.az], [sg.b, sg.bx, sg.bz]]) junction.set(k, { x, z, r: Math.max(junction.get(k)?.r || 0, sg.hw) });
  const disc = (x, z, r, hex, seg, lift) => { const ctr = vtx(x, z, lift); for (let i = 0; i < seg; i++) { const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2; tri(ctr, vtx(x + Math.cos(a1) * r, z + Math.sin(a1) * r, lift), vtx(x + Math.cos(a0) * r, z + Math.sin(a0) * r, lift), hex, i); } };
  for (const [, j] of junction) disc(j.x, j.z, j.r, tone(j.r), 10, 0.085);
  const [px, pz] = DISTRICTS.plaza;
  for (let r = 30; r > 2; r -= 4) disc(px, pz, r, r % 8 === 2 ? 0xb8ac94 : 0xa89c86, 40, 0.07 + (30 - r) * 0.001);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals();
  const mat = texturize(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 'rock');
  const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; scene.add(mesh);
}

// ---------------- retaining walls between the terraces ----------------
function buildTerraceWalls() {
  for (const [T, top, bot] of [[UPPER, LEVEL.up, LEVEL.mid], [MIDDLE, LEVEL.mid, LEVEL.low]]) {
    const n = Math.ceil(T.r * Math.PI * 2 / 1.7);
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2, lx = T.x + Math.cos(a) * T.r, lz = T.z + Math.sin(a) * T.r;
      if (wallSD(lx, lz) > -3 || harbourSD(lx, lz) < 3 || streetEdgeDist(lx, lz) < 2.2) continue;
      if (RESERVED.some(o => Math.hypot(lx - o.x, lz - o.z) < o.r + 1)) continue;
      // only where there really is a step here
      const hin = cityGround(T.x + Math.cos(a) * (T.r - 3), T.z + Math.sin(a) * (T.r - 3)), hout = cityGround(T.x + Math.cos(a) * (T.r + 3), T.z + Math.sin(a) * (T.r + 3));
      if (hin - hout < 2) continue;
      const [x, z] = cp(lx, lz), y0 = hout - 0.8, y1 = hin + 0.8;
      box(x, (y0 + y1) / 2, z, 1.3, y1 - y0, 1.85, k % 3 ? STONE : STONE_D, -a);
      if (k % 2 === 0) box(x + Math.cos(a) * 0.1, y1 + 0.25, z + Math.sin(a) * 0.1, 0.9, 0.5, 0.9, STONE_D, -a);
      addCircle(x, z, 0.8);
    }
  }
}

// ---------------- the harbour: quays, piers, the bridge, ships, the lighthouse ----------------
function ship(lx, lz, ang, s = 1) {
  const [x, z] = cp(lx, lz), f = frame(x, z, ang), y = 0;
  const at = (a, b) => f(a * s, b * s);
  let [px, pz] = at(0, 0); box(px, y + 0.4, pz, 4.4 * s, 2.6 * s, 11 * s, 0x5a3a22, ang);
  [px, pz] = at(0, 6.6); box(px, y + 0.7, pz, 3.0 * s, 2.2 * s, 3.2 * s, 0x5a3a22, ang); // bow
  [px, pz] = at(0, 8.4); box(px, y + 1.3, pz, 0.3 * s, 0.3 * s, 3.4 * s, 0x6a4a2a, ang, -0.25); // bowsprit
  [px, pz] = at(0, -5.4); box(px, y + 1.6, pz, 4.2 * s, 3.4 * s, 3.2 * s, 0x4e3220, ang); // stern castle
  [px, pz] = at(0, 0.5); box(px, y + 1.75, pz, 3.9 * s, 0.2, 10.6 * s, 0x8a6a48, ang); // deck
  [px, pz] = at(0, 0.8); box(px, y + 8.6, pz, 0.4 * s, 13.8 * s, 0.4 * s, 0x4a3222, ang); // mast
  [px, pz] = at(0, 0.8); box(px, y + 13.7, pz, 7 * s, 0.25, 0.25, 0x4a3222, ang); // yard
  [px, pz] = at(0, 1.1); box(px, y + 10.6, pz, 6.2 * s, 5.8 * s, 0.16, 0xe8e0c8, ang); // sail
  [px, pz] = at(0, 0.8); box(px, y + 16, pz, 0.05, 0.7, 1.4, 0x23407a, ang); // pennant
  for (let k = -2; k <= 2; k++) { const [cx, cz] = at(0, k * 3); addCircle(cx, cz, 2.4 * s); }
}
function buildHarbour() {
  // quay walls all along the waterfront inside the walls
  for (let lx = -275; lx <= 45; lx += 1.6) for (let lz = -225; lz <= 150; lz += 1.6) {
    const w = harbourSD(lx, lz);
    if (w < -0.8 || w > 0.8 || wallSD(lx, lz) > -1.5) continue;
    if (RAMPS.some(r => segDist(lx, lz, r.tx, r.tz, r.bx, r.bz) < 2.6)) continue; // the slipways cut through the quay
    const [dx, dz] = toWater(lx, lz), ang = Math.atan2(dx, dz), [x, z] = cp(lx, lz);
    box(x, (LEVEL.quay - 4.6) / 2, z, 1.9, LEVEL.quay + 4.6, 1.7, STONE_D, ang);
    box(x, LEVEL.quay + 0.08, z, 2.1, 0.2, 1.75, STONE, ang);
  }
  // piers
  const pier = (ax, az, bx2, bz2) => {
    const L2 = Math.hypot(bx2 - ax, bz2 - az), a = Math.atan2(bx2 - ax, bz2 - az), [mx, mz] = cp((ax + bx2) / 2, (az + bz2) / 2);
    box(mx, 1.95, mz, 3.4, 0.4, L2, 0x8a6a48, a);
    for (let t = 2; t < L2; t += 3.2) for (const s of [-1, 1]) {
      const [px, pz] = cp(ax + (bx2 - ax) * t / L2 + Math.cos(a) * s * 1.5, az + (bz2 - az) * t / L2 - Math.sin(a) * s * 1.5);
      box(px, -1.3, pz, 0.35, 6.6, 0.35, 0x4a3222);
    }
    const [ex, ez] = cp(bx2, bz2); box(ex, 2.6, ez, 0.5, 0.9, 0.5, 0x3a2a1a); // bollard at the end
  };
  const rnd = (() => { let sd = 99; return () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; }; })();
  PIERS.forEach((p, i) => {
    const ex = p.x - Math.cos(p.a) * p.len, ez = p.z - Math.sin(p.a) * p.len;
    pier(p.x, p.z, ex, ez);
    // a ship alongside every third pier, a crane and cargo at the foot of some
    const dx = -Math.cos(p.a), dz = -Math.sin(p.a);
    if (i % 3 === 0 && p.len > 15) for (const side of [1, -1]) {
      const sx = p.x + dx * p.len * 0.6 - dz * side * 5.2, sz = p.z + dz * p.len * 0.6 + dx * side * 5.2;
      if (harbourSD(sx, sz) > -4 || RAMPS.some(r => segDist(sx, sz, r.tx, r.tz, r.bx, r.bz) < 9)) continue; // keep the slipways clear
      ship(sx, sz, Math.atan2(dx, dz) + (i % 2 ? Math.PI : 0), 0.75 + rnd() * 0.2); break;
    }
    if (i % 4 === 1) {
      const [x, z] = cp(p.x - dx * 3, p.z - dz * 3), y = heightAt(x, z);
      if (harbourSD(p.x - dx * 3, p.z - dz * 3) > 1 && streetEdgeDist(p.x - dx * 3, p.z - dz * 3) > 3) {
        box(x, y + 3.5, z, 0.5, 7, 0.5, 0x5a3e26); box(x + dx * 1.8, y + 6.8, z + dz * 1.8, 0.35, 0.35, 4.2, 0x5a3e26, Math.atan2(dx, dz), 0.15);
        crate(x - dz * 2, z + dx * 2, 1.1); crate(x + dz * 2.2, z - dx * 2.2, 0.9, 0x7a5a30, 0.4);
        addCircle(x, z, 0.6);
      }
    }
  });
  // slipways: sloping stone ramps down into the water, with kerbs either side
  const DECK_AT = (x, z) => { let h = -99; for (const d of DECKS) if (x >= d[0] && x <= d[2] && z >= d[1] && z <= d[3]) h = Math.max(h, d[4](x, z)); return h; };
  for (const r of RAMPS) {
    const L2 = Math.hypot(r.bx - r.tx, r.bz - r.tz), ux = (r.bx - r.tx) / L2, uz = (r.bz - r.tz) / L2, ang = Math.atan2(ux, uz);
    for (let t = 0; t < L2; t += 1.5) {
      const [x, z] = cp(r.tx + ux * (t + 0.75), r.tz + uz * (t + 0.75)), y = DECK_AT(x, z), y2 = DECK_AT(x + ux * 0.75, z + uz * 0.75), y1 = DECK_AT(x - ux * 0.75, z - uz * 0.75);
      const slope = Math.atan2(y1 - y2, 1.5);
      box(x, y - 0.3, z, 4, 0.6, 1.6, STONE, ang, slope);
      for (const sd of [-1, 1]) box(x + uz * sd * 2.15, y + 0.15, z - ux * sd * 2.15, 0.4, 0.7, 1.6, STONE_D, ang, slope);
    }
  }
  // the bridge out to the island: an arch of stone with parapets and two piers in the water
  {
    const [ax, az] = BRIDGE.a, [bx2, bz2] = BRIDGE.b, L = Math.hypot(bx2 - ax, bz2 - az), ux = (bx2 - ax) / L, uz = (bz2 - az) / L;
    const deck = DECKS[0][4], ang = Math.atan2(ux, uz);
    for (let t = 0; t < L; t += 2) {
      const [x0, z0] = cp(ax + ux * t, az + uz * t), [x1, z1] = cp(ax + ux * (t + 2), az + uz * (t + 2));
      const y0 = deck(x0, z0), y1 = deck(x1, z1), xm = (x0 + x1) / 2, zm = (z0 + z1) / 2, ym = (y0 + y1) / 2, slope = Math.atan2(y1 - y0, 2);
      box(xm, ym - 0.35, zm, 7.4, 0.7, 2.15, STONE, ang, -slope);
      for (const sd of [-1, 1]) box(xm + uz * sd * 3.45, ym + 0.55, zm - ux * sd * 3.45, 0.5, 1.1, 2.15, STONE_D, ang, -slope);
      if (groundHeight(xm, zm) < 0) for (const sd of [-1, 1]) addCircle(xm + uz * sd * 3.9, zm - ux * sd * 3.9, 0.55);
    }
    for (const f of [0.3, 0.5, 0.7]) { const [x, z] = cp(ax + ux * L * f, az + uz * L * f), y = deck(x, z); box(x, (y - 5) / 2 - 0.5, z, 5, y + 4, 3.5, STONE_D, ang); }
  }
  // Wharf Row: warehouses along both sides of the wharf's spine
  {
    const [wa, wb, wc, wd] = BAY.wharf, L = Math.hypot(wc - wa, wd - wb), ux = (wc - wa) / L, uz = (wd - wb) / L;
    for (let t = 9; t < L - 10; t += 12.5) for (const sd of [-1, 1]) {
      const d = 6, nx = -uz * sd, nz = ux * sd, lx = wa + ux * t + nx * (3.5 + d / 2), lz = wb + uz * t + nz * (3.5 + d / 2);
      if (harbourSD(lx, lz) < 3) continue;
      const [x, z] = cp(lx, lz);
      building(x, z, 10.5, d, 5 + (t % 3), Math.atan2(-nx, -nz), { wall: [0x8a6a48, 0x7a5a3a, 0x9a7a58][Math.floor(t) % 3], roof: [0x5a4a3a, 0x6a4a32, 0x4a4a4a][Math.floor(t) % 3], plain: true, roofH: 1.9 });
    }
  }
  // the island fort: a ring of wall with towers, and the lighthouse in the middle
  {
    const [ix, iz, ir] = BAY.island, [cx, cz] = cp(ix, iz), y = groundHeight(cx, cz);
    const gate = Math.atan2(BRIDGE.b[1] - iz, BRIDGE.b[0] - ix);
    for (let k = 0; k < 28; k++) {
      const a = k / 28 * Math.PI * 2; if (Math.abs(Math.atan2(Math.sin(a - gate), Math.cos(a - gate))) < 0.3) continue;
      const x = cx + Math.cos(a) * (ir - 2), z = cz + Math.sin(a) * (ir - 2);
      box(x, y + 2.5, z, 3.4, 6, 1.6, STONE, -a + Math.PI / 2); if (k % 2) box(x, y + 6, z, 0.9, 1, 0.9, STONE, -a + Math.PI / 2);
      addCircle(x, z, 1.2);
    }
    for (const a of [gate + 0.45, gate - 0.45, gate + Math.PI]) roundTower(cx + Math.cos(a) * (ir - 2), cz + Math.sin(a) * (ir - 2), 2.6, 10, SLATE, { y });
    roundTower(cx - 2, cz + 2, 3.4, 26, 0x8a2a2a, { y, color: 0xd8d0c0 });
    glow(cx - 2, y + 27.6, cz + 2, 2.4, 2.2, 2.4, 0xfff0b0); lightSpots.push({ x: cx - 2, y: y + 28, z: cz + 2 });
    banner(cx + Math.cos(gate) * (ir - 1), y + 6, cz + Math.sin(gate) * (ir - 1), -gate + Math.PI / 2, 1.6, 3.6);
  }
  // ships out in the bay and the sound
  ship(-150, -80, 2.2, 1.1); ship(-95, 60, 0.4, 0.8); ship(-205, 80, 1.3, 1.05); ship(-300, -140, 2.6, 1.2); ship(-330, -40, 1.9, 1.1); ship(-240, -270, -2.2, 1.2);
}

// ---------------- the blocks: houses shoulder to shoulder around little yards ----------------
const PLASTER = [0xe8dcc0, 0xd8c8a8, 0xc8b898, 0xe0d0b8, 0xd8b890, 0xc8d0c0, 0xb8c4d0, 0xe0c8b0];
const ROOFS_LOW = [0x9a4a2a, 0x7a3a22, 0x6a4a32, 0x3e4f72, 0x4a5a6a, 0x5a6a4a, 0x8a5a2a];
const ROOFS_UP = [0x2e3e60, 0x3e4f72, 0x2a3a4a, 0x4a3a5a, 0x5a2a2a];
function rectCorners(x, z, w, d, rot) {
  const c = Math.cos(rot), s = Math.sin(rot), out = [];
  for (const [a, b] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) out.push([x + a * c + b * s, z - a * s + b * c]);
  return out;
}
function rectsOverlap(A, B) {
  for (const P of [A, B]) for (let i = 0; i < 4; i++) {
    const [x1, z1] = P[i], [x2, z2] = P[(i + 1) % 4], nx = z2 - z1, nz = x1 - x2;
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (const [x, z] of A) { const v = x * nx + z * nz; a0 = Math.min(a0, v); a1 = Math.max(a1, v); }
    for (const [x, z] of B) { const v = x * nx + z * nz; b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
    if (a1 <= b0 || b1 <= a0) return false;
  }
  return true;
}
function townBuilding(lx, lz, w, d, h, rot, style, rnd, o = {}) {
  const [x, z] = cp(lx, lz), up = levelOf(lx, lz) === 'up';
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  if (style === 'manor') {
    building(x, z, w, d, h, rot, { wall: pick([0xc8c0b0, 0xb8b0a0, 0xd0c8b8, 0xa8a090]), roof: pick(ROOFS_UP), chimney: true, smoke: rnd() < 0.25, plain: true, roofH: Math.min(w, d) * 0.45 });
    return;
  }
  if (style === 'warehouse') {
    building(x, z, w, d, h, rot, { wall: pick([0x8a6a48, 0x7a5a3a, 0x9a7a58]), roof: pick([0x5a4a3a, 0x6a4a32, 0x4a4a4a]), plain: true, roofH: 1.9, ridgeX: rnd() < 0.5 });
    return;
  }
  const y0 = cityHouse(x, z, w, d, h, rot, { wall: pick(PLASTER), roof: pick(up ? ROOFS_UP : ROOFS_LOW), chimney: rnd() < 0.6, smoke: rnd() < 0.2, sign: o.sign, world: true, ridgeX: rnd() < 0.3 });
  // jettied upper storey: the top floor overhangs the street a little
  if (rnd() < 0.7) {
    const f = frame(x, z, rot), [cx, cz] = f(0, 0.2);
    box(cx, y0 + h * 0.76, cz, w + 0.5, h * 0.48, d + 0.4, pick(PLASTER), rot);
    box(cx, y0 + h * 0.52, cz, w + 0.7, 0.28, d + 0.6, 0x4a3222, rot);
  }
}
function buildBlocks() {
  const rnd = (() => { let sd = 4242; return () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; }; })();
  const placed = [], grid = new Map(), cell = (x, z) => Math.floor(x / 20) + ',' + Math.floor(z / 20);
  const near = (x, z) => { const out = []; const gi = Math.floor(x / 20), gj = Math.floor(z / 20); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const r of grid.get((gi + i) + ',' + (gj + j)) || []) out.push(r); return out; };
  const resv = (x, z, pad) => RESERVED.some(o => Math.hypot(x - o.x, z - o.z) < o.r + pad);
  const why = world.houseRejects = { wall: 0, water: 0, reserved: 0, street: 0, slope: 0, overlap: 0 };
  const tryPlace = (cx, cz, w, d, rot) => {
    const C4 = rectCorners(cx, cz, w, d, rot), pts = C4.concat([[cx, cz]]);
    for (const [x, z] of pts) {
      if (wallSD(x, z) > -4.5) { why.wall++; return false; }
      if (harbourSD(x, z) < 2) { why.water++; return false; }
      if (resv(x, z, 0.8)) { why.reserved++; return false; }
      if (streetEdgeDist(x, z) < 0.25) { why.street++; return false; }
    }
    const hs = C4.map(([x, z]) => cityGround(x, z)); if (Math.max(...hs) - Math.min(...hs) > 1.1) { why.slope++; return false; }
    for (const q of near(cx, cz)) if (rectsOverlap(C4, q)) { why.overlap++; return false; }
    placed.push(C4); const k = cell(cx, cz); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(C4);
    return true;
  };
  const edgeHW = (p, q) => { const st = STREET_SEGS.find(sg => segDist((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, sg.ax, sg.az, sg.bx, sg.bz) < 0.8); return st ? st.hw : 2.3; };
  // smallest distance t along an edge (direction U from corner V, block inward normal n) at which a
  // house spanning depths s0..s1 from the edge stays clear of the neighbouring street (direction Vadj)
  const cornerT = (U, Vadj, nx, nz, hwAdj, s0, s1) => {
    const a = U[0] * Vadj[1] - U[1] * Vadj[0], b = nx * Vadj[1] - nz * Vadj[0];
    if (Math.abs(a) < 0.15) return 0.5;
    const sg = Math.sign(a), need = hwAdj + 0.6;
    return Math.max(0.5, (need - s0 * b * sg) / Math.abs(a), (need - s1 * b * sg) / Math.abs(a));
  };
  let houses = 0;
  for (const b of BLOCKS) {
    // merge very short edges (Voronoi cells have slivers) so the block shrinks cleanly
    let P = b.poly.slice();
    for (let guard = 0; guard < 20 && P.length > 3; guard++) {
      let k = -1; for (let i = 0; i < P.length; i++) { const A = P[i], B = P[(i + 1) % P.length]; if (Math.hypot(B[0] - A[0], B[1] - A[1]) < 4.5) { k = i; break; } }
      if (k < 0) break;
      const A = P[k], B = P[(k + 1) % P.length]; P.splice(k, 1, [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]); P.splice((k + 1) % (P.length), 1);
    }
    let n = P.length; if (n < 3) continue;
    // the buildable area: the block shrunk by each bordering street's width (plus a kerb)
    let lines = P.map((A, i) => {
      const B = P[(i + 1) % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]), ux = (B[0] - A[0]) / L, uz = (B[1] - A[1]) / L;
      let nx = -uz, nz = ux; if ((b.x - A[0]) * nx + (b.z - A[1]) * nz < 0) { nx = -nx; nz = -nz; }
      const off = edgeHW(A, B) + 0.45;
      return { px: A[0] + nx * off, pz: A[1] + nz * off, ux, uz, nx, nz, src: i };
    });
    const meet = (l1, l2) => { const den = l1.ux * l2.uz - l1.uz * l2.ux; if (Math.abs(den) < 1e-6) return null; const t = ((l2.px - l1.px) * l2.uz - (l2.pz - l1.pz) * l2.ux) / den; return [l1.px + l1.ux * t, l1.pz + l1.uz * t]; };
    // shrink; an edge that collapses (its two neighbours meet before it) simply drops out
    let Q = null;
    for (let guard = 0; guard < 8 && lines.length >= 3; guard++) {
      Q = lines.map((l, i) => meet(lines[(i - 1 + lines.length) % lines.length], l));
      if (Q.some(v => !v)) { Q = null; break; }
      const bad = lines.findIndex((l, i) => { const A = Q[i], B = Q[(i + 1) % lines.length]; return (B[0] - A[0]) * l.ux + (B[1] - A[1]) * l.uz < 1; });
      if (bad < 0) break;
      lines = lines.filter((_, i) => i !== bad); Q = null;
    }
    if (!Q || lines.length < 3) { why.inverted = (why.inverted || 0) + 1; continue; }
    n = lines.length;
    why.blocks = (why.blocks || 0) + 1; why.edges = (why.edges || 0) + n;
    const inr = Math.min(...lines.map((l, i) => (b.x - Q[i][0]) * l.nx + (b.z - Q[i][1]) * l.nz));
    const pickStyle = (tx, tz) => {
      const r = rnd(), water = harbourSD(tx, tz) < 26;
      if (b.level === 'up' && r < 0.45) return { style: 'manor', w: 8 + rnd() * 4, d: 7.5 + rnd() * 2.5, h: 6 + rnd() * 2 };
      if (b.level === 'low' && water && r < 0.5) return { style: 'warehouse', w: 9 + rnd() * 4, d: 7 + rnd() * 2, h: 5 + rnd() * 1.2 };
      if (r > 0.6) return { style: 'town', w: 4.4 + rnd() * 1.6, d: 6.5 + rnd() * 2, h: 8 + rnd() * 3.4 }; // tall and narrow
      return { style: 'town', w: 5.2 + rnd() * 2.4, d: 6 + rnd() * 2.2, h: 5 + rnd() * 1.8 };
    };
    const sign = (hw) => (hw >= 3.3 && rnd() < 0.3 ? [0xc87a3a, 0x8a5ac8, 0x9aa4b0, 0x3a8a5a][Math.floor(rnd() * 4)] : undefined);
    // each corner gets one house, aligned with the street that leaves that corner
    const cornerQ = Q.map(() => 6 + rnd() * 1.5);
    for (let i = 0; i < n; i++) {
      const l = lines[i], A = Q[i], B = Q[(i + 1) % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      // how much of this street's end the next corner's house takes up
      const ln = lines[(i + 1) % n], qn = Math.min(cornerQ[(i + 1) % n], Math.max(0, inr - 1.8));
      let reserve = 0;
      for (const [a, bb] of [[0, 0], [qn, 0], [0, qn], [qn, qn]]) reserve = Math.max(reserve, -((ln.ux * a + ln.nx * bb) * l.ux + (ln.uz * a + ln.nz * bb) * l.uz));
      reserve += 0.3;
      const rot = Math.atan2(-l.nx, -l.nz), hw = edgeHW(P[l.src], P[(l.src + 1) % P.length]); // doors face the street
      const dmax = Math.max(0, inr - 1.8);
      // a corner house first, tucked into the corner, then a terrace of houses along the street
      let t = 0;
      {
        const q = Math.min(cornerQ[i], dmax), cx = A[0] + l.ux * q / 2 + l.nx * q / 2, cz = A[1] + l.uz * q / 2 + l.nz * q / 2;
        if (q >= 4.6 && tryPlace(cx, cz, q, q, rot)) { townBuilding(cx, cz, q, q, 5.5 + rnd() * 3, rot, b.level === 'up' && rnd() < 0.4 ? 'manor' : 'town', rnd, { sign: sign(hw) }); houses++; t = q + 0.1; }
        else t = 1;
      }
      while (t < L - reserve - 4.2) {
        const o = pickStyle(A[0] + l.ux * t, A[1] + l.uz * t);
        let w = Math.min(o.w, L - reserve - t); const d = Math.min(o.d, dmax);
        if (w < 4.2 || d < 4.6) { why.small = (why.small || 0) + 1; break; }
        let ok = false;
        for (let tries = 0; tries < 2 && !ok; tries++, w *= 0.75) {
          if (w < 4.2) break;
          const cx = A[0] + l.ux * (t + w / 2) + l.nx * d / 2, cz = A[1] + l.uz * (t + w / 2) + l.nz * d / 2;
          if (tryPlace(cx, cz, w, d, rot)) { townBuilding(cx, cz, w, d, o.h, rot, o.style, rnd, { sign: sign(hw) }); houses++; ok = true; }
        }
        t += (ok ? w / 0.75 : 1.5) + (rnd() < 0.12 ? 1.6 : 0.05);
      }
    }
    // a tree in the yard, when there's room
    if (streetEdgeDist(b.x, b.z) > 6 && !near(b.x, b.z).some(q => q.some(([x, z]) => Math.hypot(x - b.x, z - b.z) < 3.2)) && !resv(b.x, b.z, 3) && harbourSD(b.x, b.z) > 4) {
      const [x, z] = cp(b.x, b.z); parkTree(x, z, 0.65 + rnd() * 0.45);
    }
    // now and then a slim tower at a block corner
    if (rnd() < 0.07) {
      const [vx, vz] = P[Math.floor(rnd() * n)], tx = vx + (b.x - vx) * 0.22, tz = vz + (b.z - vz) * 0.22;
      if (tryPlace(tx, tz, 5.4, 5.4, 0)) { const [x, z] = cp(tx, tz); roundTower(x, z, 2.6, 11 + rnd() * 5, rnd() < 0.5 ? SLATE : 0x8a3a22, { y: heightAt(x, z) }); }
    }
  }
  // washing lines across narrow alleys with houses on both sides
  let lines = 0;
  for (const sg of STREET_SEGS) {
    if (sg.hw > 2.5 || lines > 60 || rnd() > 0.35) continue;
    const mx = (sg.ax + sg.bx) / 2, mz = (sg.az + sg.bz) / 2, L = Math.hypot(sg.bx - sg.ax, sg.bz - sg.az), ux = (sg.bx - sg.ax) / L, uz = (sg.bz - sg.az) / L;
    const hasHouse = (s) => near(mx - uz * s * (sg.hw + 3), mz + ux * s * (sg.hw + 3)).some(q => Math.hypot(q[0][0] - mx, q[0][1] - mz) < sg.hw + 9);
    if (!hasHouse(1) || !hasHouse(-1)) continue;
    const [x, z] = cp(mx, mz), y = heightAt(x, z) + 5.2, ang = Math.atan2(-uz, ux);
    box(x, y, z, 0.06, 0.06, sg.hw * 2 + 1.5, 0xd8d0c0, Math.atan2(ux, uz) + Math.PI / 2);
    for (let k = -1; k <= 1; k++) { const [cx, cz] = cp(mx - uz * k * 1.1, mz + ux * k * 1.1); box(cx, y - 0.45, cz, 0.7, 0.85, 0.05, [0xd84a4a, 0xf0f0e8, 0x4a7ad8, 0xe8c040][(k + lines + 4) % 4], ang); }
    lines++;
  }
  world.cityHouses = houses;
}
function drawCityOnMap(ctx, s, X, Z) {
  const L = (lx, lz) => [X(CITY.x + lx), Z(CITY.z + lz)];
  // streets
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const [col, extra] of [['rgba(30,26,20,0.65)', 0.9], ['#b8ac94', 0]]) {
    ctx.strokeStyle = col;
    for (const sg of STREET_SEGS) { ctx.lineWidth = (sg.hw + extra) * 2 * s; ctx.beginPath(); ctx.moveTo(...L(sg.ax, sg.az)); ctx.lineTo(...L(sg.bx, sg.bz)); ctx.stroke(); }
  }
  const [px, pz] = L(...DISTRICTS.plaza); ctx.fillStyle = '#b8ac94'; ctx.beginPath(); ctx.arc(px, pz, 30 * s, 0, 7); ctx.fill();
  // piers
  ctx.strokeStyle = '#7a5a3a'; ctx.lineWidth = 3.4 * s; ctx.lineCap = 'butt';
  for (const p of PIERS) { ctx.beginPath(); ctx.moveTo(...L(p.x, p.z)); ctx.lineTo(...L(p.x - Math.cos(p.a) * p.len, p.z - Math.sin(p.a) * p.len)); ctx.stroke(); }
  // the wall and its towers
  ctx.strokeStyle = '#4a4438'; ctx.lineWidth = 3.2 * s; ctx.beginPath();
  WALL.forEach(([x, z], i) => (i ? ctx.lineTo(...L(x, z)) : ctx.moveTo(...L(x, z)))); ctx.closePath(); ctx.stroke();
  ctx.fillStyle = '#3a342a';
  for (const [x, z] of WALL) { const [a, b] = L(x, z); ctx.beginPath(); ctx.arc(a, b, 4.2 * s, 0, 7); ctx.fill(); }
  ctx.fillStyle = '#5a8ab0'; const [fx, fz] = L(...DISTRICTS.plaza); ctx.beginPath(); ctx.arc(fx, fz, 4.5 * s, 0, 7); ctx.fill();
  const [sx, sz] = L(...DISTRICTS.spire); ctx.fillStyle = '#6a6a8a'; ctx.beginPath(); ctx.arc(sx, sz, 6 * s, 0, 7); ctx.fill();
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
export const world = { flames: [], mapCanvas: null, water: null, X0, Z0, SIZE_X, SIZE_Z, smokeSources, lightSpots, emissive: null };

// ---------- the new wilds: ruins, stones, a windmill, a goblin lookout ----------
function buildWilds() {
  const W = WILDS;
  // Barrow Downs: a ring of standing stones with two lintels, and cairns scattered over the downs
  {
    const [cx, cz] = W.stones;
    for (let i = 0; i < 11; i++) {
      const a = i / 11 * Math.PI * 2, x = cx + Math.cos(a) * 9, z = cz + Math.sin(a) * 9, y = heightAt(x, z), hh = 4 + (i % 3) * 0.8;
      if (i === 7) { box(x, y + 0.4, z, 1.2, 0.8, 3.6, 0x8a8a82, a); continue; } // one has fallen
      box(x, y + hh / 2 - 0.3, z, 1.5, hh, 0.9, 0x8f8d84, -a + Math.PI / 2, 0, (i % 2 - 0.5) * 0.08);
      addCircle(x, z, 0.9);
      if (i === 2 || i === 9) { const b = a + 0.29, x2 = cx + Math.cos(b) * 9, z2 = cz + Math.sin(b) * 9; box(x2, y + hh - 0.1, z2, 3.6, 0.7, 1.0, 0x8a887e, -b + Math.PI / 2); }
    }
    box(cx, heightAt(cx, cz) + 0.5, cz, 2.2, 1, 1.4, 0x7a786e); addCircle(cx, cz, 1.2); // the altar stone
    for (const [dx, dz] of [[-40, 30], [35, 45], [-20, -50], [60, -20], [10, 70], [-70, -10]]) {
      const x = cx + dx, z = cz + dz, y = heightAt(x, z);
      for (let k = 0; k < 5; k++) box(x + Math.cos(k * 2.4) * 0.8, y + 0.3 + (k > 2 ? 0.5 : 0), z + Math.sin(k * 2.4) * 0.8, 0.9, 0.7, 0.8, 0x7a766c, k);
      addCircle(x, z, 1.3);
    }
  }
  // Pinewatch Ridge: the stump of an old watchtower, its top fallen around it
  {
    const [x, z] = W.watchtower, y = heightAt(x, z);
    roundTower(x, z, 4, 9, SLATE, { y, roof: false, color: 0x8a8678, slitRot: 0.9 });
    for (let k = 0; k < 9; k++) { const a = k * 0.7 + 0.3, r = 5.5 + (k % 3) * 1.4; box(x + Math.cos(a) * r, heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r) + 0.4, z + Math.sin(a) * r, 1.4, 0.8, 1, 0x7f7b6e, a, 0.2); }
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; if (k % 3 === 1) continue; box(x + Math.cos(a) * 3.6, y + 9.6, z + Math.sin(a) * 3.6, 1.3, 1.2 + (k % 2) * 0.6, 0.8, 0x8a8678, -a + Math.PI / 2); }
    campfire(x + 9, z + 4, false);
  }
  // Thornwick Ruins: the broken walls of a manor, with the scavengers' camp inside
  {
    const [cx, cz] = W.thornwick, y0 = heightAt(cx, cz);
    const wall = (x0, z0, x1, z1, gaps) => {
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 2), ang = Math.atan2(x1 - x0, z1 - z0);
      for (let k = 0; k < n; k++) {
        if (gaps.some(([a, b]) => k >= a && k <= b)) continue;
        const t = (k + 0.5) / n, x = cx + x0 + (x1 - x0) * t, z = cz + z0 + (z1 - z0) * t, hh = 1.5 + Math.abs(Math.sin(k * 1.7)) * 3.2;
        box(x, y0 + hh / 2 - 0.2, z, 0.9, hh, 2.1, 0x8a8274, ang); addCircle(x, z, 1.0);
      }
    };
    wall(-13, -13, 13, -13, [[5, 6]]); wall(13, -13, 13, 13, [[9, 13]]); wall(13, 13, -13, 13, [[5, 7]]); wall(-13, 13, -13, -13, [[2, 3], [9, 10]]);
    roundTower(cx - 13, cz - 13, 3, 7, SLATE, { y: y0, roof: false, color: 0x8a8274 });
    for (const [dx, dz, r] of [[6, 18, 0.4], [-18, 4, 1.4], [3, -19, 2.1]]) box(cx + dx, heightAt(cx + dx, cz + dz) + 0.45, cz + dz, 0.9, 0.9, 4.2, 0xa8a090, r, 0, Math.PI / 2); // fallen columns
    tent(cx + 4, cz + 3, 2.4, 3, 0x6a5a3a, 0.3); tent(cx - 5, cz + 6, 2.2, 2.8, 0x5a4a32, 1.2);
    campfire(cx - 1, cz - 4);
    for (const [dx, dz] of [[7, -7], [-8, -6]]) { crate(cx + dx, cz + dz, 1); crate(cx + dx + 1.1, cz + dz + 0.3, 0.8, 0x6a4a2a, 0.4); }
  }
  // Sunmeadow: a windmill on a rise, haystacks and a cart
  {
    const [x, z] = SUNMILL, y = building(x, z, 7, 7, 7, 0.3, { wall: 0xe8dcc0, roof: 0x7a4a2a, roofH: 5 });
    const f = frame(x, z, 0.3), [hx, hz] = f(0, 3.9);
    for (let k = 0; k < 4; k++) box(hx, y + 9, hz, 0.5, 11, 0.12, 0xd8ccb0, 0.3, 0, k * Math.PI / 4 + 0.3);
    box(hx, y + 9, hz, 0.9, 0.9, 0.6, 0x5a3e26, 0.3);
    for (const [dx, dz] of [[-14, 9], [-17, 4], [12, 14]]) {
      const px = x + dx, pz = z + dz, py = heightAt(px, pz);
      staticMesh(new THREE.CylinderGeometry(1.4, 1.7, 2.2, 8), 0xd8b85a, px, py + 1.1, pz); staticMesh(new THREE.ConeGeometry(1.5, 1.2, 8), 0xd8b85a, px, py + 2.8, pz);
      addCircle(px, pz, 1.6);
    }
    cart(x + 9, z - 8, 0.8);
  }
  // Fenwick Hollow: dead trees standing in the damp
  {
    const [cx, cz] = W.fenwick, rnd = (() => { let sd = 91; return () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; }; })();
    for (let k = 0; k < 26; k++) {
      const a = rnd() * Math.PI * 2, r = 8 + rnd() * 70, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (roadDist(x, z) < 6) continue;
      const y = heightAt(x, z), hh = 3 + rnd() * 3;
      box(x, y + hh / 2, z, 0.45, hh, 0.45, 0x4a4236, rnd() * 3, (rnd() - 0.5) * 0.15);
      box(x + 0.6, y + hh * 0.7, z, 1.4, 0.2, 0.2, 0x4a4236, rnd() * 3, 0, 0.6);
      addCircle(x, z, 0.4);
    }
  }
  // Greyspine Pass: a small fort across the road, its walls climbing the slopes either side
  {
    const [px, pz] = W.pass;
    for (const sd of [-1, 1]) {
      const tz = pz + sd * 8.5;
      roundTower(px, tz, 3.4, 13, SLATE, { y: groundHeight(px, tz) });
      for (let k = 1; k <= 10; k++) {
        const z = pz + sd * (10.5 + k * 3), y = groundHeight(px, z);
        box(px, y + 3, z, 2.4, 8, 3.3, k % 3 ? STONE : STONE_D); addCircle(px, z, 1.7);
        if (k % 2) box(px, y + 7.5, z, 0.9, 1, 1, STONE);
      }
    }
    const y = groundHeight(px, pz);
    box(px, y + 9.3, pz, 2.8, 2.4, 14.5, STONE); box(px, y + 10.8, pz, 3.2, 0.6, 15, STONE_D);
    for (const sd of [-1, 1]) banner(px + 1.5, y + 7.6, pz + sd * 4.6, Math.PI / 2, 1.5, 3.6);
    campfire(px - 10, pz + 7);
    for (const [dx, dz] of [[-12, -6], [8, 9]]) { crate(px + dx, pz + dz, 1); crate(px + dx + 1.1, pz + dz + 0.2, 0.8, 0x6a4a2a, 0.4); }
  }
  // Ironreach Hills: a goblin scouts' lookout
  {
    const [x, z] = SCOUTCAMP, y = heightAt(x, z);
    for (const dx of [-1.8, 1.8]) for (const dz of [-1.8, 1.8]) box(x + dx, y + 3, z + dz, 0.3, 6, 0.3, 0x6a4a2a);
    box(x, y + 6, z, 4.4, 0.3, 4.4, 0x8a6a40); for (const s of [-1, 1]) { box(x + s * 2.1, y + 6.6, z, 0.15, 1, 4.4, 0x6a4a2a); box(x, y + 6.6, z + s * 2.1, 4.4, 1, 0.15, 0x6a4a2a); }
    addCircle(x, z, 2.6);
    for (const [dx, dz, c] of [[9, 4, 0x5a6a2a], [-7, 8, 0x6a5a2a], [3, -9, 0x4a5a2a]]) tent(x + dx, z + dz, 2.3, 2.8, c, dx);
    campfire(x + 1, z + 7);
  }
}

export function buildWorld(sc, { headless = false } = {}) {
  scene = sc;
  // terrain
  const geo = new THREE.PlaneGeometry(SIZE_X, SIZE_Z, NX, NZ);
  geo.rotateX(-Math.PI / 2); geo.translate(CX, 0, CZ);
  const pos = geo.attributes.position, colors = new Float32Array(pos.count * 3), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const ii = Math.round((x - X0) / STEP), jj = Math.round((z - Z0) / STEP);
    const h = heights[jj * ROW + ii];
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
  // the harbour and Westmere Sound: flat sheets the shader fades out over land; the open sea runs on past
  // the map's edge so the horizon is water
  for (const [x0, z0, x1, z1, st] of [[CITY.x - 360, CITY.z - 250, CITY.x + 20, CITY.z + 140, 2.5], [X0 - 900, Z0 - 900, -560, -40, 10]]) {
    const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.round((x1 - x0) / st), Math.round((z1 - z0) / st));
    geo.rotateX(-Math.PI / 2); geo.translate((x0 + x1) / 2, WATER_Y - (st > 5 ? 0.04 : 0), (z0 + z1) / 2);
    const pos = geo.attributes.position, depth = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), off = x < X0 || z < Z0;
      depth[i] = off ? 9 : WATER_Y - groundHeight(x, z);
      if (st > 5 && x > CITY.x - 350 && x < CITY.x + 10 && z > CITY.z - 240 && z < CITY.z + 130) depth[i] = Math.min(depth[i], -1); // the fine sheet covers near the city
    }
    geo.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));
    const m2 = new THREE.Mesh(geo, water.material); scene.add(m2);
  }

  buildVillage();
  withZone('farms', buildFarm);
  withZone('bandits', buildBanditCamp);
  withZone('lake', buildLake);
  withZone('quarry', buildQuarry);
  withZone('hideout', buildHideout);
  buildCity();
  buildWilds();
  signpost(-7, -19);
  for (const [x, z] of [[66, 2], [-66, -2], [-604, -46], [-868, 146], [-784, -116], [10, 66], [-108, 66], [-12, -66], [-752, 126]]) signpost(x, z); // forks in the roads
  const veg = placeVegetation();
  flushStatic();

  // flush the instanced boxes, one instanced mesh per 128-yard tile so whole tiles out of view are skipped
  const col = new THREE.Color(), BOXGEO = new THREE.BoxGeometry(1, 1, 1);
  const tiled = (list) => { const t = new Map(); for (const b of list) { const k = Math.floor(b[0] / 128) + ',' + Math.floor(b[2] / 128); if (!t.has(k)) t.set(k, []); t.get(k).push(b); } return t.values(); };
  const boxMat = texturize(new THREE.MeshLambertMaterial({ color: 0xffffff }), 'atlas', 'local');
  for (const part of tiled(BOXLIST)) {
    const bm = new THREE.InstancedMesh(BOXGEO, boxMat, part.length);
    part.forEach((b, i) => {
      _e.set(b[8], b[7], b[9], 'YXZ'); _q.setFromEuler(_e); _p.set(b[0], b[1], b[2]); _s.set(b[3], b[4], b[5]);
      _m.compose(_p, _q, _s); bm.setMatrixAt(i, _m); bm.setColorAt(i, col.setHex(b[6]));
    });
    bm.computeBoundingSphere(); bm.castShadow = true; bm.receiveShadow = true; scene.add(bm);
  }
  // emissive props (windows, lamps) are drawn brighter than white so the bloom pass makes them glow
  const emMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 1.55, 1.3) });
  for (const part of tiled(EMISSIVE)) {
    const em = new THREE.InstancedMesh(BOXGEO, emMat, part.length);
    part.forEach((b, i) => {
      _q.identity(); _p.set(b[0], b[1], b[2]); _s.set(b[3], b[4], b[5]);
      _m.compose(_p, _q, _s); em.setMatrixAt(i, _m); em.setColorAt(i, col.setHex(b[6]));
    });
    em.computeBoundingSphere(); scene.add(em);
  }
  world.emissive = emMat;
  buildOccluders();
  world.flames = flames;
  if (headless) return;
  texturizeScene();
  buildGrass(); // the kit only: chunks grow near the player
  world.mapCanvas = buildMapCanvas(veg.pines, veg.oaks);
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
  if (focus) {
    // trees beyond the fog are not drawn at all
    for (const v of vegTiles) v.mesh.visible = Math.hypot(v.x - focus.x, v.z - focus.z) < 420;
    if (grassOn) {
      for (const c of grassChunks) c.visible = Math.hypot(c.userData.cx - focus.x, c.userData.cz - focus.z) < 125;
      growGrass(focus);
    }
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
  grassKit = { geo, mat, fgeo, fmat, FLOWERS };
}
// Grass is grown a chunk at a time as the player comes near (a couple of chunks per frame), so the
// big vale doesn't pay for every blade at load time.
let grassKit = null;
const GRASS_CH = 32, grassDone = new Set();
function growGrass(focus) {
  if (!grassKit) return;
  let budget = 2;
  const ci = Math.floor((focus.x - X0) / GRASS_CH), cj = Math.floor((focus.z - Z0) / GRASS_CH);
  for (let r = 0; r <= 5 && budget > 0; r++) for (let i = ci - r; i <= ci + r && budget > 0; i++) for (let j = cj - r; j <= cj + r && budget > 0; j++) {
    if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
    const k = i + ',' + j; if (grassDone.has(k)) continue;
    const cx = X0 + i * GRASS_CH, cz = Z0 + j * GRASS_CH;
    if (cx < X0 + 40 || cz < Z0 + 40 || cx > X0 + SIZE_X - 72 || cz > Z0 + SIZE_Z - 72) { grassDone.add(k); continue; }
    grassDone.add(k); buildGrassChunk(cx, cz, i * 7919 + j * 104729); budget--;
  }
}
function buildGrassChunk(cx, cz, seed) {
  const { geo, mat, fgeo, fmat, FLOWERS } = grassKit, CH = GRASS_CH;
  const rnd = (() => { let s = 4242 + Math.abs(seed) % 100000; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
  const c = new THREE.Color();
  const inBox = (x, z) => boxesNear(x, z).some(b => x > b.x0 - 0.5 && x < b.x1 + 0.5 && z > b.z0 - 0.5 && z < b.z1 + 0.5);
  const [gx, gz] = cd('garden', 26, -26), meadow = (x, z) => dist(x, z, WILDS.sunmeadow[0], WILDS.sunmeadow[1]) < 100;
  {
    const list = [], flowers = [];
    for (let i = 0; i < 1500; i++) {
      const x = cx + rnd() * CH, z = cz + rnd() * CH;
      const clump = fbm(x * 0.08 + 7, z * 0.08 - 3);
      if (rnd() > clump * 1.6 - 0.05) continue;
      const h = heightAt(x, z);
      if (h < WATER_Y + 0.4 || h > 18) continue;
      if (roadDist(x, z) < 3.5 || inField(x, z) || dist(x, z, 0, 0) < 12) continue;
      const lx = x - CITY.x, lz = z - CITY.z;
      if (Math.abs(lx) < 205 && Math.abs(lz) < 205 && wallSD(lx, lz) < 6 && !(dist(x, z, gx, gz) < 13) && streetEdgeDist(lx, lz) < 6) continue; // in town, only yards and the garden are grassy
      terrainColor(x, z, h, c);
      if (c.g < c.r * 1.12 || c.g < c.b * 1.3) continue; // only on grassy ground
      if (inBox(x, z)) continue;
      list.push([x, h, z, 0.6 + rnd() * 0.55, rnd() * 6.28, c.clone()]);
      if (rnd() < (meadow(x, z) ? 0.22 : 0.06)) flowers.push([x + 0.1, h, z, 0.8 + rnd() * 0.5, FLOWERS[Math.floor(rnd() * FLOWERS.length)]]);
    }
    if (!list.length) return;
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
    grp.visible = grassOn;
    scene.add(grp); grassChunks.push(grp);
  }
}
