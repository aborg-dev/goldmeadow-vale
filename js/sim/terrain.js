// The shape of the world, without any graphics: terrain height, water, roads, regions, and the
// collision shapes of buildings, walls, trees and props. Shared by the simulation and the renderer.
//
// The collision shapes are registered by whoever builds the world (js/world.js calls addBox and
// addCircle as it places each building); a server can do the same with a headless build.
import { REGIONS, CITY } from './data.js';

export const SIZE = 640, HALF = SIZE / 2, SEG = 256;
export const STEP = SIZE / SEG;
export const LAKE = { x: 10, z: 175, r: 50 };
export const QUARRY = { x: 160, z: -160 };
export const WATER_Y = 0;
export const BOUND = 285;

// ---------- noise ----------
export function hash(x, z) { const h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return h - Math.floor(h); }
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
export const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
export const dist = (x, z, cx, cz) => Math.hypot(x - cx, z - cz);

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

export const FIELDS = [[95, 48, 117, 76], [127, 48, 152, 76]];
export function inField(x, z) { for (const f of FIELDS) if (x > f[0] && x < f[2] && z > f[1] && z < f[3]) return true; return false; }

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
export const N = SEG + 1;
export const heights = new Float32Array(N * N);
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

// ---------- collision ----------
export const boxes = []; // {x0,x1,z0,z1}
const CELL = 8;
const circleGrid = new Map(); // key -> [{x,z,r}]
export function addCircle(x, z, r) {
  const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
  if (!circleGrid.has(k)) circleGrid.set(k, []);
  circleGrid.get(k).push({ x, z, r });
}
export function addBox(cx, cz, w, d) { boxes.push({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2 }); }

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

