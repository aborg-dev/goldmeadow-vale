// The shape of the world, without any graphics: terrain height, water, roads, regions, and the
// collision shapes of buildings, walls, trees and props. Shared by the simulation and the renderer.
//
// The collision shapes are registered by whoever builds the world (js/world.js calls addBox and
// addCircle as it places each building); a server can do the same with a headless build.
import { REGIONS, CITY, WORLD, DISTRICTS, zp } from './data.js';

// the world rectangle and its height grid (one sample every 2.5 yards)
export const X0 = WORLD.x0, Z0 = WORLD.z0, SIZE_X = WORLD.x1 - WORLD.x0, SIZE_Z = WORLD.z1 - WORLD.z0;
export const CX = X0 + SIZE_X / 2, CZ = Z0 + SIZE_Z / 2;
export const STEP = 2.5, NX = SIZE_X / STEP, NZ = SIZE_Z / STEP;
const [lx, lz] = zp('lake', 10, 175);
export const LAKE = { x: lx, z: lz, r: 50 };
const [qx, qz] = zp('quarry', 160, -160);
export const QUARRY = { x: qx, z: qz };
export const WATER_Y = 0;
/** How close to the world's edge anyone can walk (the edge itself is mountains). */
export const EDGE = 35;
/** Places with their own lie of the land. */
export const WILDS = {
  sunmeadow: [210, 220], fenwick: [-230, 190], thornwick: [205, -130], pinewatch: [-380, -330], watchtower: [-358, -372], eastreach: [590, -250], downs: [-590, -60], stones: [-605, -78],
};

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
  // west: Ashford, Greywood, the Barrow Downs
  [[0, 0], [-60, -5], [-150, -15], [-260, -20], [-380, -22], [-480, -38], [-610, -58]],
  // east: Ashford, Millbrook Farms, Brambleback Camp
  [[0, 0], [60, 10], [150, 30], [240, 52], [310, 60], [368, 62], [440, 45], [505, 30]],
  // south to the lake dock
  [[0, 0], [4, 60], [-6, 136]],
  // north-east to Dunstan's camp at Rustclaw Quarry
  [[150, 30], [250, -60], [330, -170], [376, -246]],
  [[0, 0], [-1, -27]],
  // north to Valcrest's south gate
  [[-4, -16], [-14, -30], [-12, -60], [-6, -100], [0, -130], [0, -150]],
  // south-west through Fenwick Hollow to the Redmask Hideout
  [[-60, -5], [-110, 60], [-190, 150], [-300, 190], [-425, 178]],
  // south-east into Sunmeadow
  [[4, 60], [90, 120], [190, 200]],
  // north-west up to Pinewatch Ridge
  [[-260, -20], [-300, -140], [-350, -270], [-368, -350]],
  // east into the Eastreach Hills
  [[440, 45], [520, -70], [580, -200]],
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

export const FIELDS = [[95, 48, 117, 76], [127, 48, 152, 76]].map(([a, b, c, d]) => [...zp('farms', a, b), ...zp('farms', c, d)]);
export function inField(x, z) { for (const f of FIELDS) if (x > f[0] && x < f[2] && z > f[1] && z < f[3]) return true; return false; }

function flatten(h, x, z, cx, cz, r0, r1, target) {
  const t = smooth(r1, r0, dist(x, z, cx, cz));
  return h + (target - h) * t;
}

const W = WILDS, F = (zone, x, z) => zp(zone, x, z);
const FARM = F('farms', 125, 45), CAMP = F('bandits', 190, 15), HIDE = F('hideout', -165, 165), DUNSTAN = F('quarry', 120, -112), WOOD = F('greywood', -150, -20);
const KEEP = [CITY.x + DISTRICTS.keep[0], CITY.z + DISTRICTS.keep[1]], UNDER = [CITY.x + DISTRICTS.undercroft[0], CITY.z + DISTRICTS.undercroft[1]];
function rawHeight(x, z) {
  let h = 4 + (fbm(x * 0.008 + 10, z * 0.008 + 3) - 0.5) * 16 + (fbm(x * 0.035, z * 0.035) - 0.5) * 2.5;
  // hillier forest
  const dg = dist(x, z, WOOD[0], WOOD[1]);
  if (dg < 120) h += (fbm(x * 0.02 + 5, z * 0.02) - 0.4) * 6 * smooth(120, 60, dg);
  // the new wilds: a pine ridge, rolling downs, the eastern hills, a damp hollow, a gentle meadow
  const dp = dist(x, z, W.pinewatch[0], W.pinewatch[1]);
  if (dp < 140) h += (9 + (fbm(x * 0.03 - 20, z * 0.03) - 0.5) * 12) * smooth(140, 55, dp);
  const dd = dist(x, z, W.downs[0], W.downs[1]);
  if (dd < 125) h += (fbm(x * 0.022 + 40, z * 0.022) - 0.42) * 11 * smooth(125, 60, dd);
  const de = dist(x, z, W.eastreach[0], W.eastreach[1]);
  if (de < 125) h += (5 + (fbm(x * 0.028, z * 0.028 - 30) - 0.45) * 14) * smooth(125, 55, de);
  const df = dist(x, z, W.fenwick[0], W.fenwick[1]);
  if (df < 95) h = Math.max(1, h - 2.8 * smooth(95, 40, df));
  const dm = dist(x, z, W.sunmeadow[0], W.sunmeadow[1]);
  if (dm < 110) h = h + (3.5 - h) * 0.45 * smooth(110, 55, dm);
  // mountains around the edge of the vale
  const e = Math.max(Math.abs(x - CX) - (SIZE_X / 2 - 80), Math.abs(z - CZ) - (SIZE_Z / 2 - 80));
  if (e > 0) h += Math.pow(e / 40, 2) * 28 + (fbm(x * 0.05, z * 0.05) - 0.5) * 6 * smooth(0, 30, e);
  h = flatten(h, x, z, 0, 0, 42, 68, 3.5);
  h = flatten(h, x, z, FARM[0], FARM[1], 48, 75, 4);
  h = flatten(h, x, z, CAMP[0], CAMP[1], 26, 42, 4.5);
  h = flatten(h, x, z, HIDE[0], HIDE[1], 28, 45, 5);
  h = flatten(h, x, z, LAKE.x, LAKE.z, 66, 92, 3.5);
  h = flatten(h, x, z, DUNSTAN[0], DUNSTAN[1], 10, 22, 6);
  h = flatten(h, x, z, W.thornwick[0], W.thornwick[1], 20, 32, 5);
  h = flatten(h, x, z, W.watchtower[0], W.watchtower[1], 9, 16, heightAtRidge());
  h = flatten(h, x, z, W.stones[0], W.stones[1], 11, 19, 6.5);
  // Valcrest: a plateau for the city, a mound for the keep, and the sunken Undercroft
  h = flatten(h, x, z, CITY.x, CITY.z, CITY.r + 4, CITY.r + 26, CITY.ground);
  h = flatten(h, x, z, KEEP[0], KEEP[1], 17, 26, CITY.ground + 3.5);
  h = flatten(h, x, z, UNDER[0], UNDER[1], 6, 10.5, CITY.ground - 3.8);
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
/** The old watchtower stands on the ridge's shoulder. */
function heightAtRidge() { return 15; }

// ---------- height grid ----------
/** Samples per row of the height grid. */
export const ROW = NX + 1;
export const heights = new Float32Array(ROW * (NZ + 1));
for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) heights[j * ROW + i] = rawHeight(X0 + i * STEP, Z0 + j * STEP);

export function heightAt(x, z) {
  const fx = (x - X0) / STEP, fz = (z - Z0) / STEP;
  let i = Math.floor(fx), j = Math.floor(fz);
  if (i < 0) i = 0; if (j < 0) j = 0; if (i > NX - 1) i = NX - 1; if (j > NZ - 1) j = NZ - 1;
  const u = Math.min(1, Math.max(0, fx - i)), v = Math.min(1, Math.max(0, fz - j));
  const a = heights[j * ROW + i], b = heights[j * ROW + i + 1], c = heights[(j + 1) * ROW + i], d = heights[(j + 1) * ROW + i + 1];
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
const CELL = 8, BCELL = 16;
const circleGrid = new Map(); // key -> [{x,z,r}]
const boxGrid = new Map(); // key -> boxes overlapping that 16-yard cell
export function addCircle(x, z, r) {
  const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
  if (!circleGrid.has(k)) circleGrid.set(k, []);
  circleGrid.get(k).push({ x, z, r });
}
export function addBox(cx, cz, w, d) {
  const b = { x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2 };
  boxes.push(b);
  // registered with a 2-yard margin, so a unit near a cell's edge still finds boxes just across it
  for (let i = Math.floor((b.x0 - 2) / BCELL); i <= Math.floor((b.x1 + 2) / BCELL); i++) for (let j = Math.floor((b.z0 - 2) / BCELL); j <= Math.floor((b.z1 + 2) / BCELL); j++) {
    const k = i + ',' + j; if (!boxGrid.has(k)) boxGrid.set(k, []); boxGrid.get(k).push(b);
  }
}
/** Boxes near a point (for quick overlap tests). */
export function boxesNear(x, z) { return boxGrid.get(Math.floor(x / BCELL) + ',' + Math.floor(z / BCELL)) || []; }

export function collide(p, r) {
  // boxes (only the few in this cell; r is always well under a cell)
  for (const b of boxesNear(p.x, p.z)) {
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
  p.x = Math.max(X0 + EDGE, Math.min(X0 + SIZE_X - EDGE, p.x));
  p.z = Math.max(Z0 + EDGE, Math.min(Z0 + SIZE_Z - EDGE, p.z));
}

