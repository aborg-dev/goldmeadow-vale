// The shape of the world, without any graphics: terrain height, water, roads, regions, and the
// collision shapes of buildings, walls, trees and props. Shared by the simulation and the renderer.
//
// The collision shapes are registered by whoever builds the world (js/world.js calls addBox and
// addCircle as it places each building); a server can do the same with a headless build.
import { REGIONS, CITY, WORLD, DISTRICTS, WILDS, zp } from './data.js';
import { wallSD, waterSD as cityWaterLocal, seaSD, cityGround, LEVEL, DECKS } from './cityplan.js';
export { WILDS };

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
/** Westmere Sound and Valcrest's harbour: signed distance to the water in world coordinates. */
export const cityWaterSD = (x, z) => cityWaterLocal(x - CITY.x, z - CITY.z);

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
  // around Ashford: east to Millbrook Farms, north-east to Brambleback Camp, south to the lake, north to Thornwick
  [[0, 0], [60, 10], [120, 30], [168, 34]],
  [[60, 10], [100, -70], [128, -150]],
  [[0, 0], [4, 60], [-6, 116]],
  [[0, 0], [-1, -27]],
  [[-4, -16], [-14, -30], [-12, -60], [10, -130], [34, -205]],
  [[4, 60], [70, 120], [118, 170]], // into Sunmeadow
  [[-60, -5], [-110, 60], [-175, 145]], // into Fenwick Hollow
  // the long west road: Greywood, over Greyspine Pass, to Valcrest's South Gate
  [[0, 0], [-60, -5], [-150, -15], [-250, -28], [-350, -40], [-425, -42], [-475, -40], [-530, -42], [-610, -55], [-700, -78], [-786, -100]],
  // west of the pass: south to the Pinewatch woods, the quarry camp and the Redmask Hideout
  [[-610, -55], [-660, 40], [-760, 120], [-860, 150]],
  [[-860, 150], [-830, 222]],
  [[-860, 150], [-945, 178]],
  [[-760, 120], [-650, 205]], // the Ironreach Hills
  [[-700, -78], [-850, -55], [-950, -30]], // the Barrow Downs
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
const KEEP = [CITY.x + DISTRICTS.keep[0], CITY.z + DISTRICTS.keep[1] + 2], UNDER = [CITY.x + DISTRICTS.undercroft[0], CITY.z + DISTRICTS.undercroft[1]];
function rawHeight(x, z) {
  let h = 4 + (fbm(x * 0.008 + 10, z * 0.008 + 3) - 0.5) * 16 + (fbm(x * 0.035, z * 0.035) - 0.5) * 2.5;
  // hillier forest
  const dg = dist(x, z, WOOD[0], WOOD[1]);
  if (dg < 120) h += (fbm(x * 0.02 + 5, z * 0.02) - 0.4) * 6 * smooth(120, 60, dg);
  // the new wilds: a pine ridge, rolling downs, the eastern hills, a damp hollow, a gentle meadow
  const dp = dist(x, z, W.pinewatch[0], W.pinewatch[1]);
  if (dp < 115) h += (5 + (fbm(x * 0.03 - 20, z * 0.03) - 0.5) * 10) * smooth(115, 50, dp);
  const dd = dist(x, z, W.downs[0], W.downs[1]);
  if (dd < 110) h += (fbm(x * 0.022 + 40, z * 0.022) - 0.42) * 11 * smooth(110, 55, dd);
  const de = dist(x, z, W.ironreach[0], W.ironreach[1]);
  if (de < 95) h += (4 + (fbm(x * 0.028, z * 0.028 - 30) - 0.45) * 12) * smooth(95, 45, de);
  // the Greyspine: a mountain ridge down the middle of the vale, crossed at a single saddle
  {
    const rx = W.ridgeX[0] + (fbm(z * 0.006, 3.1) - 0.5) * 70, d = Math.abs(x - rx);
    if (d < 95) {
      const ridge = (34 + (fbm(x * 0.03, z * 0.03 + 17) - 0.5) * 22) * smooth(95, 22, d);
      const pass = smooth(48, 16, Math.abs(z - W.pass[1])); // the saddle: low and wide enough for the road
      h += ridge * (1 - pass * 0.88);
    }
  }
  const df = dist(x, z, W.fenwick[0], W.fenwick[1]);
  if (df < 95) h = Math.max(1, h - 2.8 * smooth(95, 40, df));
  const dm = dist(x, z, W.sunmeadow[0], W.sunmeadow[1]);
  if (dm < 110) h = h + (3.5 - h) * 0.45 * smooth(110, 55, dm);
  // mountains around the edge of the vale
  const e = Math.max(Math.abs(x - CX) - (SIZE_X / 2 - 80), Math.abs(z - CZ) - (SIZE_Z / 2 - 80));
  // (except along the sea in the north-west, which stays open to the horizon)
  if (e > 0) h += (Math.pow(e / 40, 2) * 28 + (fbm(x * 0.05, z * 0.05) - 0.5) * 6 * smooth(0, 30, e)) * smooth(15, 90, seaSD(x, z));
  h = flatten(h, x, z, 0, 0, 42, 68, 3.5);
  h = flatten(h, x, z, FARM[0], FARM[1], 48, 75, 4);
  h = flatten(h, x, z, CAMP[0], CAMP[1], 26, 42, 4.5);
  h = flatten(h, x, z, HIDE[0], HIDE[1], 28, 45, 5);
  h = flatten(h, x, z, LAKE.x, LAKE.z, 66, 92, 3.5);
  h = flatten(h, x, z, DUNSTAN[0], DUNSTAN[1], 10, 22, 6);
  h = flatten(h, x, z, W.thornwick[0], W.thornwick[1], 20, 32, 5);
  h = flatten(h, x, z, W.watchtower[0], W.watchtower[1], 9, 16, heightAtRidge());
  h = flatten(h, x, z, W.stones[0], W.stones[1], 11, 19, 6.5);
  // Valcrest: three terraces inside the walls (cityplan.js), a mound for the keep, the sunken Undercroft
  const lx = x - CITY.x, lz = z - CITY.z;
  if (Math.abs(lx) < 240 && Math.abs(lz) < 240) {
    const wsd = wallSD(lx, lz);
    if (wsd < 28) h += (cityGround(lx, lz) - h) * smooth(28, 5, wsd);
    h = flatten(h, x, z, KEEP[0], KEEP[1], 13, 20, LEVEL.up + 3);
    h = flatten(h, x, z, UNDER[0], UNDER[1], 6, 10.5, LEVEL.low - 3.8);
  }
  const rd = roadDist(x, z);
  if (rd < 6) h = h * 0.7 + (h * 0.7 + 1.2) * 0.3 * smooth(6, 1, rd) + h * 0.3 * (1 - smooth(6, 1, rd));
  // lake basin
  const dl = dist(x, z, LAKE.x, LAKE.z);
  if (dl < 62) { const t = smooth(62, 28, dl); h = h * (1 - t) + (-4.5) * t; }
  // the sea and the harbour: quays drop straight into deep water inside the city; outside, beaches
  // shelve into the sound, which gets deep further out
  const ws = cityWaterSD(x, z);
  if (ws < 18) {
    const inCity = wallSD(lx, lz) < 6;
    if (!inCity && ws > 0) h += (0.8 - h) * smooth(18, 0, ws) * 0.85;
    if (ws < 0) h += (-4.6 - h) * smooth(0, inCity ? -2.5 : -20, ws);
    if (ws < -20) h += (-9 - h) * smooth(-20, -90, ws);
  }
  // quarry pit
  const dq = dist(x, z, QUARRY.x, QUARRY.z);
  if (dq < 46) { const t = smooth(46, 27, dq); h = h * (1 - t) + (-3) * t; }
  return h;
}
/** The old watchtower stands on the ridge's shoulder. */
function heightAtRidge() { return 9; }

// ---------- height grid ----------
/** Samples per row of the height grid. */
export const ROW = NX + 1;
export const heights = new Float32Array(ROW * (NZ + 1));
for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) heights[j * ROW + i] = rawHeight(X0 + i * STEP, Z0 + j * STEP);

// decks (the harbour bridge and the piers) you can stand on above the water
let DX0 = 1e9, DX1 = -1e9, DZ0 = 1e9, DZ1 = -1e9;
for (const d of DECKS) { DX0 = Math.min(DX0, d[0]); DZ0 = Math.min(DZ0, d[1]); DX1 = Math.max(DX1, d[2]); DZ1 = Math.max(DZ1, d[3]); }
export function heightAt(x, z) {
  const g = groundHeight(x, z);
  if (x < DX0 || x > DX1 || z < DZ0 || z > DZ1) return g;
  let h = g;
  for (const d of DECKS) if (x >= d[0] && x <= d[2] && z >= d[1] && z <= d[3]) h = Math.max(h, d[4](x, z));
  return h;
}
/** The bare terrain, ignoring decks (what the terrain mesh is built from). */
export function groundHeight(x, z) {
  const fx = (x - X0) / STEP, fz = (z - Z0) / STEP;
  let i = Math.floor(fx), j = Math.floor(fz);
  if (i < 0) i = 0; if (j < 0) j = 0; if (i > NX - 1) i = NX - 1; if (j > NZ - 1) j = NZ - 1;
  const u = Math.min(1, Math.max(0, fx - i)), v = Math.min(1, Math.max(0, fz - j));
  const a = heights[j * ROW + i], b = heights[j * ROW + i + 1], c = heights[(j + 1) * ROW + i], d = heights[(j + 1) * ROW + i + 1];
  // match the triangle split used by PlaneGeometry (a-c-b / c-d-b)
  if (u + v <= 1) return a + (b - a) * u + (c - a) * v;
  return d + (c - d) * (1 - u) + (b - d) * (1 - v);
}
export function isWater(x, z) { return (dist(x, z, LAKE.x, LAKE.z) < LAKE.r + 2 || cityWaterSD(x, z) < 2) && heightAt(x, z) < WATER_Y - 0.1; }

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
/**
 * A box at any angle (walls and furniture inside houses): centre, half-sizes, and rotation (the same
 * frame as js/world.js: local x runs along (cos r, -sin r), local z along (sin r, cos r)).
 */
const obbGrid = new Map();
export function addOBB(cx, cz, hw, hd, rot, y0 = null, y1 = null) {
  const o = { cx, cz, hw, hd, c: Math.cos(rot), s: Math.sin(rot), y0, y1 }, R = Math.hypot(hw, hd) + 2;
  for (let i = Math.floor((cx - R) / BCELL); i <= Math.floor((cx + R) / BCELL); i++) for (let j = Math.floor((cz - R) / BCELL); j <= Math.floor((cz + R) / BCELL); j++) {
    const k = i + ',' + j; if (!obbGrid.has(k)) obbGrid.set(k, []); obbGrid.get(k).push(o);
  }
}
function collideOBB(p, r) {
  const list = obbGrid.get(Math.floor(p.x / BCELL) + ',' + Math.floor(p.z / BCELL)); if (!list) return;
  for (const o of list) {
    // a collider limited to a height band (a railing upstairs, the underside of a stair) only stops feet inside the band
    if (o.y0 != null && p.y != null && (p.y < o.y0 || p.y > o.y1)) continue;
    const dx = p.x - o.cx, dz = p.z - o.cz, lx = dx * o.c - dz * o.s, lz = dx * o.s + dz * o.c;
    if (Math.abs(lx) > o.hw + r || Math.abs(lz) > o.hd + r) continue;
    const qx = Math.max(-o.hw, Math.min(o.hw, lx)), qz = Math.max(-o.hd, Math.min(o.hd, lz));
    let px = lx - qx, pz = lz - qz, d = Math.hypot(px, pz);
    if (d > 1e-4) { if (d >= r) continue; px = px / d * (r - d); pz = pz / d * (r - d); }
    else { // inside: out through the nearest side
      const ex = o.hw + r - Math.abs(lx), ez = o.hd + r - Math.abs(lz);
      if (ex < ez) { px = Math.sign(lx || 1) * ex; pz = 0; } else { px = 0; pz = Math.sign(lz || 1) * ez; }
    }
    p.x += px * o.c + pz * o.s; p.z += -px * o.s + pz * o.c;
  }
}

// ---------- floors above the ground: upper storeys, stairs and ramps inside buildings ----------
// Each is a rotated rectangle (with an optional slope along its local x, for a ramp) or a disc, at its
// own height. Several can stack at one spot; surfaceAt() picks the one under your feet.
const floorGrid = new Map();
const FCELL = 8;
function addFloorShape(f, R) {
  for (let i = Math.floor((f.cx - R) / FCELL); i <= Math.floor((f.cx + R) / FCELL); i++) for (let j = Math.floor((f.cz - R) / FCELL); j <= Math.floor((f.cz + R) / FCELL); j++) {
    const k = i + ',' + j; if (!floorGrid.has(k)) floorGrid.set(k, []); floorGrid.get(k).push(f);
  }
}
/** A flat (k = 0) or sloped floor: rectangle centred (cx, cz), half-sizes hw x hd, rotated rot; height y + k * localX. */
export function addFloor(cx, cz, hw, hd, rot, y, k = 0) { addFloorShape({ cx, cz, hw, hd, c: Math.cos(rot), s: Math.sin(rot), y, k }, Math.hypot(hw, hd)); }
/** A round floor of radius r at height y. */
export function addFloorDisc(cx, cz, r, y) { addFloorShape({ cx, cz, r, y }, r); }
const STEP_UP = 0.75;
/**
 * The surface under someone at (x, y, z): the ground, or the highest floor no more than a step above
 * their feet (so you can walk under an upper storey, and climb a stair a step at a time).
 */
export function surfaceAt(x, z, y) {
  let h = heightAt(x, z);
  if (y == null) return h;
  const list = floorGrid.get(Math.floor(x / FCELL) + ',' + Math.floor(z / FCELL)); if (!list) return h;
  for (const f of list) {
    const dx = x - f.cx, dz = z - f.cz;
    let fy;
    if (f.r != null) { if (dx * dx + dz * dz > f.r * f.r) continue; fy = f.y; }
    else {
      const lx = dx * f.c - dz * f.s, lz = dx * f.s + dz * f.c;
      if (Math.abs(lx) > f.hw || Math.abs(lz) > f.hd) continue;
      fy = f.y + f.k * lx;
    }
    if (fy <= y + STEP_UP && fy > h) h = fy;
  }
  return h;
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
  collideOBB(p, r);
  p.x = Math.max(X0 + EDGE, Math.min(X0 + SIZE_X - EDGE, p.x));
  p.z = Math.max(Z0 + EDGE, Math.min(Z0 + SIZE_Z - EDGE, p.z));
}

