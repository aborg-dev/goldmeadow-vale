// Valcrest's plan: its walls, its harbour, its three terraces, and the tangle of blocks and streets
// between them. Generated once from a fixed seed, so the simulation (terrain heights, where citizens
// walk) and the renderer (paving, houses) always agree.
//
// How the streets come about: seed points are scattered over the city (in pairs along the main
// roads, so those come out straight-ish, then freely elsewhere). Each seed's Voronoi cell becomes a
// block of houses, and the borders between cells become the streets. "Ghost" seeds inside the
// water, the landmark squares and just outside the walls shape the cells so that quays, squares and
// a street along the wall appear by themselves; their own cells are never built on.
//
// All coordinates here are city-local (x east, z south of CITY); world = CITY + local.
import { CITY, DISTRICTS } from './data.js';

const rngOf = (seed) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };
export const smoothstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
export function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2)) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

// ---------------- the walls ----------------
// An irregular outline: long straight curtains between bastions, flattened along the sea in the north-west.
// The western side lies out in the bay: wall there is simply not built (it would stand in water), so the
// walls run round the landward sides and end at the shore.
export const WALL = [[-232, 140], [-120, 192], [60, 195], [175, 160], [215, 40], [200, -95], [120, -185], [-10, -215], [-120, -212], [-240, -192], [-262, -60], [-258, 70]];
export const GATE = [0, 190];
/** Signed distance to the city wall: negative inside. */
export function wallSD(lx, lz) {
  let d = 1e9, inside = false;
  for (let i = 0, j = WALL.length - 1; i < WALL.length; j = i++) {
    const [ax, az] = WALL[j], [bx, bz] = WALL[i];
    d = Math.min(d, segDist(lx, lz, ax, az, bx, bz));
    if ((az > lz) !== (bz > lz) && lx < (bx - ax) * (lz - az) / (bz - az) + ax) inside = !inside;
  }
  return inside ? -d : d;
}

// ---------------- the water: the open sea in the north-west, and the harbour reaching in from it ----------------
/**
 * Westmere Sound: the vale's north-west corner is open sea. Its coasts run just west and north of
 * the city, then bend away off the map. Signed distance (negative at sea), world coordinates.
 */
export function seaSD(x, z) {
  const xc = (z < -200 ? -1000 : -1000 - (z + 200) * 0.9) + Math.sin(z * 0.021) * 9 + Math.sin(z * 0.057 + 1) * 4;
  const zc = (x < -700 ? -522 : -522 - (x + 700) * 0.9) + Math.sin(x * 0.019 + 2) * 8 + Math.sin(x * 0.061) * 4;
  return Math.min(x - xc, z - zc);
}
/**
 * The bay: a broad sweep of water inside the city, open to the sound in the west, with a smaller
 * inner harbour reaching into Lowtown. Two pieces of land stand in it: the wharf peninsula and the
 * island fort.
 */
export const BAY = { main: [-128, -10, 88, 115], inner: [-45, 52, 40, 27], wharf: [-30, -40, -122, -30, 12], island: [-172, 40, 14] };
/** The bridge from the wharf's tip to the island fort (city-local end points). */
export const BRIDGE = { a: [BAY.wharf[2] - 4, BAY.wharf[3] - 1], b: [BAY.island[0] + 6, BAY.island[1] - 8] };
const ell = (x, z, [cx, cz, rx, rz]) => (Math.hypot((x - cx) / rx, (z - cz) / rz) - 1) * Math.min(rx, rz);
/** Signed distance to the water (negative on the water), city-local coordinates. */
export function waterSD(lx, lz) {
  const { main, inner, wharf, island } = BAY;
  const bay = Math.min(ell(lx, lz, main), ell(lx, lz, inner));
  const pen = segDist(lx, lz, wharf[0], wharf[1], wharf[2], wharf[3]) - wharf[4], isl = Math.hypot(lx - island[0], lz - island[1]) - island[2];
  return Math.min(Math.max(bay, -pen, -isl), Math.max(seaSD(lx + CITY.x, lz + CITY.z), -isl));
}
/** The water's edge nearby: unit vector pointing out over the water (from the gradient of waterSD). */
export function toWater(lx, lz) {
  const e = 0.7, gx = waterSD(lx + e, lz) - waterSD(lx - e, lz), gz = waterSD(lx, lz + e) - waterSD(lx, lz - e), L = Math.hypot(gx, gz) || 1;
  return [-gx / L, -gz / L];
}

// ---------------- terraces ----------------
// Crownhill (the upper city) sits on a hill; the market terrace below it; Lowtown and the harbour at the bottom.
export const LEVEL = { low: 3.4, quay: 2.25, mid: 9, up: 15 };
export const UPPER = { x: 35, z: -115, r: 82 }, MIDDLE = { x: 80, z: -50, r: 125 };
export function levelOf(lx, lz) {
  if (Math.hypot(lx - UPPER.x, lz - UPPER.z) < UPPER.r) return 'up';
  if (Math.hypot(lx - MIDDLE.x, lz - MIDDLE.z) < MIDDLE.r) return 'mid';
  return 'low';
}

// ---------------- landmarks: squares kept clear of houses ----------------
const D = (k, dx = 0, dz = 0) => [DISTRICTS[k][0] + dx, DISTRICTS[k][1] + dz];
export const RESERVED = [
  { k: 'plaza', c: D('plaza'), r: 30, ring: true },
  { k: 'cathedral', c: D('cathedral', -2, 0), r: 17 },
  { k: 'spire', c: D('spire'), r: 12.5 },
  { k: 'keep', c: D('keep', 0, 6), r: 18 },
  { k: 'garden', c: D('garden'), r: 13 },
  { k: 'undercroft', c: D('undercroft'), r: 13 },
  { k: 'tavern', c: D('tavern', -4, 0), r: 13 },
  { k: 'yard', c: D('yard', -1, 4), r: 16 },
  { k: 'gate', c: D('gate'), r: 9 },
  { k: 'shopW', c: D('avenue', -11, -1), r: 6 },
  { k: 'shopE', c: D('avenue', 12, 1), r: 6 },
  { k: 'island', c: [-172, 40], r: 14 },
].map(o => ({ ...o, x: o.c[0], z: o.c[1] }));
const inReserved = (x, z, pad = 0) => RESERVED.some(o => Math.hypot(x - o.x, z - o.z) < o.r + pad);

// ---------------- main roads (the seeds line up along these) ----------------
export const MAIN = [
  [[0, 182], [3, 140], [12, 95], [20, 56], [20, 31]], // from the gate up to the plaza
  [[25, -30], [33, -62], [40, -95], [45, -123]], // up Crownhill to the keep
  [[-11, -4], [-32, -34], [-75, -36], [-118, -30]], // down onto the wharf
  [[-125, 125], [-80, 104], [-30, 92], [12, 95]], // along the Lowtown waterfront to the gate road
  [[50, -4], [95, -14], [130, -38], [164, -36]], // east, round to the Spire of Stars' door
  [[40, 18], [60, 32], [60, 52], [68, 82], [108, 112]], // Market Street, down to the training yard
  [[40, -95], [-5, -90], [-38, -100]], // round to the cathedral's west doors
  [[40, -95], [75, -125], [83, -140]], // to the Queen's Garden
  [[62, 60], [105, 78], [140, 110]], // into the Old Quarter
];

// ---------------- Delaunay / Voronoi ----------------
function delaunay(P) {
  const big = 1e5;
  const pts = P.concat([[-big, -big], [big, -big], [0, big]]);
  const n = P.length;
  const circ = (a, b, c) => {
    const [ax, az] = pts[a], [bx, bz] = pts[b], [cx, cz] = pts[c];
    const d = 2 * (ax * (bz - cz) + bx * (cz - az) + cx * (az - bz));
    const ux = ((ax * ax + az * az) * (bz - cz) + (bx * bx + bz * bz) * (cz - az) + (cx * cx + cz * cz) * (az - bz)) / d;
    const uz = ((ax * ax + az * az) * (cx - bx) + (bx * bx + bz * bz) * (ax - cx) + (cx * cx + cz * cz) * (bx - ax)) / d;
    return { a, b, c, x: ux, z: uz, r2: (ax - ux) ** 2 + (az - uz) ** 2 };
  };
  let tris = [circ(n, n + 1, n + 2)];
  for (let i = 0; i < n; i++) {
    const [px, pz] = pts[i], bad = [], keep = [];
    for (const t of tris) ((px - t.x) ** 2 + (pz - t.z) ** 2 < t.r2 ? bad : keep).push(t);
    const edges = new Map();
    for (const t of bad) for (const [u, v] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) { const k = u < v ? u + ',' + v : v + ',' + u; edges.set(k, edges.has(k) ? null : [u, v]); }
    tris = keep;
    for (const e of edges.values()) if (e) tris.push(circ(e[0], e[1], i));
  }
  return tris.filter(t => t.a < n && t.b < n && t.c < n);
}

// ---------------- generate ----------------
function generate() {
  const rnd = rngOf(1879);
  const seeds = [], ghosts = [];
  const [wa, wb, wc, wd] = BAY.wharf;
  const okSeed = (x, z) => wallSD(x, z) < -16 && waterSD(x, z) > 9 && !inReserved(x, z, 8) && segDist(x, z, wa, wb, wc, wd) > 20;
  const farFrom = (x, z, d) => seeds.every(([sx, sz]) => Math.hypot(sx - x, sz - z) >= d);
  // seeds in pairs along the main roads
  for (const line of MAIN) for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i], [bx, bz] = line[i + 1], L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
    for (let t = 14; t < L; t += 32) for (const s of [-1, 1]) {
      const x = ax + ux * t - uz * s * 17, z = az + uz * t + ux * s * 17;
      if (okSeed(x, z) && farFrom(x, z, 22)) seeds.push([x, z]);
    }
  }
  // then everywhere else, at least ~20 yards apart
  for (let k = 0; k < 9000; k++) {
    const x = (rnd() * 2 - 1) * 195, z = (rnd() * 2 - 1) * 195;
    if (okSeed(x, z) && farFrom(x, z, 37)) seeds.push([x, z]);
  }
  // ghosts: just outside the walls (a street forms along the inside of the wall) ...
  for (let i = 0, j = WALL.length - 1; i < WALL.length; j = i++) {
    const [ax, az] = WALL[j], [bx, bz] = WALL[i], L = Math.hypot(bx - ax, bz - az);
    let nx = (bz - az) / L, nz = -(bx - ax) / L;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2; if (wallSD(mx + nx * 3, mz + nz * 3) < 0) { nx = -nx; nz = -nz; } // point outwards
    for (let t = 0; t < L; t += 20) ghosts.push([ax + (bx - ax) * t / L + nx * 4, az + (bz - az) * t / L + nz * 4]);
  }
  // ... on the water (quays) ...
  for (let x = -330; x <= 60; x += 17) for (let z = -330; z <= 150; z += 17) if (waterSD(x, z) < -5 && wallSD(x, z) < 40) ghosts.push([x + (rnd() - 0.5) * 3, z + (rnd() - 0.5) * 3]);
  // ... and inside the landmark squares (streets go round them)
  for (const o of RESERVED) {
    if (o.r < 10) { ghosts.push([o.x, o.z]); continue; }
    const n = Math.max(6, Math.round(o.r / 3.5));
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; ghosts.push([o.x + Math.cos(a) * (o.r - 6), o.z + Math.sin(a) * (o.r - 6)]); }
    ghosts.push([o.x, o.z]);
  }
  // ... and along the wharf, which has its own single street
  for (let t = 0; t <= 1; t += 0.1) ghosts.push([wa + (wc - wa) * t, wb + (wd - wb) * t]);
  // and an outer ring of far ghosts so every cell is closed
  for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; ghosts.push([Math.cos(a) * 330, Math.sin(a) * 330]); }
  const P = seeds.concat(ghosts), nReal = seeds.length;
  const tris = delaunay(P);

  // Voronoi edges: between the circumcentres of the two triangles sharing each Delaunay edge
  const byEdge = new Map();
  tris.forEach((t, ti) => { for (const [u, v] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) { const k = u < v ? u + ',' + v : v + ',' + u; if (!byEdge.has(k)) byEdge.set(k, []); byEdge.get(k).push(ti); } });
  const N = {}, E = [], hw = new Map(), nodeOf = (ti) => { const k = 'v' + ti; if (!N[k]) N[k] = [+tris[ti].x.toFixed(2), +tris[ti].z.toFixed(2)]; return k; };
  const mainNear = (x, z) => MAIN.some(l => l.some((p, i) => i < l.length - 1 && segDist(x, z, p[0], p[1], l[i + 1][0], l[i + 1][1]) < 6));
  const streetOK = (ax, az, bx, bz) => {
    const L = Math.hypot(bx - ax, bz - az); if (L < 2) return false;
    for (let t = 0; t <= L; t += 2) { const x = ax + (bx - ax) * t / L, z = az + (bz - az) * t / L; if (waterSD(x, z) < 2.5 || wallSD(x, z) > -3.5 || inReserved(x, z, -0.5) || segDist(x, z, wa, wb, wc, wd) < BAY.wharf[4] + 1) return false; }
    return true;
  };
  for (const [k, ts] of byEdge) {
    if (ts.length !== 2) continue;
    const [u, v] = k.split(',').map(Number);
    if (u >= nReal && v >= nReal) continue; // between two ghosts: not a street
    const A = tris[ts[0]], B = tris[ts[1]];
    if (!streetOK(A.x, A.z, B.x, B.z)) continue;
    const a = nodeOf(ts[0]), b = nodeOf(ts[1]), e = [a, b];
    const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
    hw.set(e, mainNear(mx, mz) ? 3.4 : waterSD(mx, mz) < 9 ? 3.0 : 2.3);
    E.push(e);
  }
  // the bridge from the wharf's tip out to the island fort
  N.BN = BRIDGE.a.slice(); N.BS = BRIDGE.b.slice();
  // landmark doors, the gate, and the plaza
  Object.assign(N, {
    GO: [0, 205], G0: [0, 178], KEEP: D('keep', 0, 25), CAT: D('cathedral', -21, 0), SPI: D('spire', 14, -0.5), TAV: D('tavern', -16, -3), YARD: D('yard', 16, -1), YI: D('yard', 5, -0.5),
    OQ1: D('undercroft', 11, 9), OQ2: D('undercroft', 7, 6), UC: D('undercroft', 1, 1), PARK: D('garden', 0, 15),
  });
  // link each special node to the nearest street corner it can reach in a straight line
  const vnodes = () => Object.keys(N).filter(k => k[0] === 'v' && E.some(e => e[0] === k || e[1] === k));
  const link = (name, w = 2.6, pad = 0) => {
    const [x, z] = N[name];
    let best = null, bd = 1e9;
    for (const k of vnodes()) {
      const [vx, vz] = N[k], d = Math.hypot(vx - x, vz - z);
      if (d >= bd || d > 60) continue;
      let ok = true; const L = d;
      for (let t = 2 + pad; t < L - 1; t += 1.5) { const px = x + (vx - x) * t / L, pz = z + (vz - z) * t / L; if (waterSD(px, pz) < 1.5 || (wallSD(px, pz) > -2 && name !== 'GO')) { ok = false; break; } }
      if (ok) { best = k; bd = d; }
    }
    if (best) { const e = [name, best]; E.push(e); hw.set(e, w); }
  };
  E.push(['GO', 'G0']); hw.set(E[E.length - 1], 3.4);
  link('G0', 3.4);
  for (const k of ['KEEP', 'CAT', 'SPI', 'TAV', 'YARD', 'OQ1', 'PARK']) link(k, 2.6);
  for (const [a, b] of [['YARD', 'YI'], ['OQ1', 'OQ2'], ['OQ2', 'UC'], ['BN', 'BS']]) { const e = [a, b]; E.push(e); hw.set(e, b === 'BS' ? 3.0 : 2.2); }
  // the wharf: one paved spine from its root on the shore out to the bridge
  {
    const L = Math.hypot(wc - wa, wd - wb), names = ['W0', 'W1', 'W2', 'W3'];
    names.forEach((k, i) => { N[k] = [wa + (wc - wa) * i / 4, wb + (wd - wb) * i / 4]; });
    const chain = names.concat(['BN']);
    for (let i = 0; i < chain.length - 1; i++) { const e = [chain[i], chain[i + 1]]; E.push(e); hw.set(e, 3.0); }
    link('W0', 3.0, 0);
    void L;
  }

  // keep only the largest connected network (stray bits behind landmarks are dropped)
  const adj = {}; for (const [a, b] of E) { (adj[a] = adj[a] || []).push(b); (adj[b] = adj[b] || []).push(a); }
  const comp = new Map(); let best = null, bestN = 0;
  for (const k in adj) {
    if (comp.has(k)) continue;
    const q = [k], id = k; comp.set(k, id); let n = 0;
    while (q.length) { const u = q.pop(); n++; for (const v of adj[u]) if (!comp.has(v)) { comp.set(v, id); q.push(v); } }
    if (n > bestN) { bestN = n; best = id; }
  }
  const E2 = E.filter(([a]) => comp.get(a) === best);
  const used = new Set(E2.flat());
  for (const k of Object.keys(N)) if (!used.has(k)) delete N[k];

  // blocks: the Voronoi cell of each real seed
  const around = Array.from({ length: nReal }, () => []);
  tris.forEach((t) => { for (const v of [t.a, t.b, t.c]) if (v < nReal) around[v].push(t); });
  const blocks = seeds.map(([x, z], i) => {
    const poly = around[i].map(t => [t.x, t.z]).sort((p, q) => Math.atan2(p[1] - z, p[0] - x) - Math.atan2(q[1] - z, q[0] - x));
    return { x, z, poly, level: levelOf(x, z) };
  });

  // timber piers along the quays (also walkable: see DECKS)
  // piers: along every stretch of waterfront, pointing straight out over the water
  const piers = [], shore = [];
  for (let x = -270; x <= 40; x += 2.5) for (let z = -220; z <= 150; z += 2.5) {
    const w = waterSD(x, z);
    if (w > 0.3 && w < 2.4 && wallSD(x, z) < -6 && !inReserved(x, z, 4)) shore.push([x, z]);
  }
  for (let k = shore.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [shore[k], shore[j]] = [shore[j], shore[k]]; }
  const streetGap = (x, z) => Math.min(...E2.map(e => segDist(x, z, N[e[0]][0], N[e[0]][1], N[e[1]][0], N[e[1]][1]) - (hw.get(e) ?? 2.3)));
  for (const [x, z] of shore) {
    if (piers.some(p => Math.hypot(p.x - x, p.z - z) < 19)) continue;
    if (streetGap(x, z) < 1.2) continue; // keep the pier's foot off the streets
    if (segDist(x, z, BRIDGE.a[0], BRIDGE.a[1], BRIDGE.b[0], BRIDGE.b[1]) < 12) continue;
    const [dx, dz] = toWater(x, z), len = 13 + rnd() * 9;
    let ok = true;
    for (let t = 4; t <= len + 4; t += 2) if (waterSD(x + dx * t, z + dz * t) > -1.5) { ok = false; break; }
    if (!ok) continue;
    if (piers.some(p => segDist(x + dx * len, z + dz * len, p.x, p.z, p.x - Math.cos(p.a) * p.len, p.z - Math.sin(p.a) * p.len) < 7)) continue;
    piers.push({ x: x - dx * 1.5, z: z - dz * 1.5, a: Math.atan2(-dz, -dx), len: len + 1.5 });
  }
  // slipways beside every other pier: stone ramps from the quay down under the water, to climb out on
  const ramps = [];
  piers.forEach((p, i) => {
    if (i % 2) return;
    const dx = -Math.cos(p.a), dz = -Math.sin(p.a);
    for (const side of [1, -1]) {
      const sx = -dz * side, sz = dx * side, tx = p.x + dx * 0.5 + sx * 6.5, tz = p.z + dz * 0.5 + sz * 6.5, bx = tx + dx * 11, bz = tz + dz * 11;
      if (waterSD(bx, bz) > -2.5 || waterSD(tx, tz) < -1 || waterSD(tx, tz) > 3.5 || streetGap(tx - dx * 2, tz - dz * 2) < 0.5) continue;
      if (piers.some(q => q !== p && segDist(bx, bz, q.x, q.z, q.x - Math.cos(q.a) * q.len, q.z - Math.sin(q.a) * q.len) < 5)) continue;
      ramps.push({ tx, tz, bx, bz }); break;
    }
  });
  return { N, E: E2, hw, blocks, piers, ramps };
}

const PLAN = generate();
/** The street network: nodes (city-local), streets between them, and each street's half-width. */
export const STREETS = {
  N: PLAN.N, E: PLAN.E,
  width: (e) => PLAN.hw.get(e) ?? 2.3,
  noWander: ['GO', 'UC', 'OQ2', 'YI', 'BS'],
};
export const BLOCKS = PLAN.blocks;
export const PIERS = PLAN.piers;
/** Slipways: { tx, tz } at the quay, { bx, bz } under the water (city-local). */
export const RAMPS = PLAN.ramps;

// ---------------- streets: fast distance queries ----------------
const SEG_CELL = 16, segGrid = new Map();
export const STREET_SEGS = STREETS.E.map((e) => {
  const [a, b] = e, A = STREETS.N[a], B = STREETS.N[b];
  return { a, b, ax: A[0], az: A[1], bx: B[0], bz: B[1], hw: STREETS.width(e), bridge: a === 'BN' && b === 'BS' };
});
for (const s of STREET_SEGS) {
  for (let i = Math.floor((Math.min(s.ax, s.bx) - 10) / SEG_CELL); i <= Math.floor((Math.max(s.ax, s.bx) + 10) / SEG_CELL); i++)
    for (let j = Math.floor((Math.min(s.az, s.bz) - 10) / SEG_CELL); j <= Math.floor((Math.max(s.az, s.bz) + 10) / SEG_CELL); j++) {
      const k = i + ',' + j; if (!segGrid.has(k)) segGrid.set(k, []); segGrid.get(k).push(s);
    }
}
/** Distance from a city-local point to the nearest street's edge (negative = on the street); max 10. */
export function streetEdgeDist(lx, lz) {
  const list = segGrid.get(Math.floor(lx / SEG_CELL) + ',' + Math.floor(lz / SEG_CELL));
  let d = 10;
  if (list) for (const s of list) d = Math.min(d, segDist(lx, lz, s.ax, s.az, s.bx, s.bz) - s.hw);
  return d;
}

// ---------------- the ground ----------------
/**
 * Ground height inside the walls: three terraces. Between them a steep step (faced with a retaining
 * wall), except where a street crosses, where the step widens into a ramp you can walk up.
 */
export function cityGround(lx, lz) {
  const sd = streetEdgeDist(lx, lz);
  const w = 1.3 + 11 * smoothstep(9, 1, sd); // where a street crosses, a long easy ramp
  // where Crownhill's edge stands outside the middle terrace, its step drops both levels at once: twice as long a ramp
  const dM = Math.hypot(lx - MIDDLE.x, lz - MIDDLE.z) - MIDDLE.r, wU = w * (1 + smoothstep(-w, w, dM));
  const tU = smoothstep(wU, -wU, Math.hypot(lx - UPPER.x, lz - UPPER.z) - UPPER.r);
  const tM = Math.max(tU, smoothstep(w, -w, dM));
  let h = LEVEL.low + (LEVEL.mid - LEVEL.low) * tM + (LEVEL.up - LEVEL.mid) * tU;
  const ws = waterSD(lx, lz);
  if (ws < 16) h += (LEVEL.quay - h) * smoothstep(16, 4, ws) * (1 - tM);
  return h;
}

// ---------------- walkable decks: the bridge and the piers ----------------
/** World-space decks [x0, z0, x1, z1, heightFn(x, z)]; terrain.js lets you stand on them. */
export const DECKS = (() => {
  const out = [];
  const [cx, cz] = [CITY.x, CITY.z];
  // the bridge: an arch over the inlet, meeting the quays at their own level
  {
    const [ax, az] = BRIDGE.a, [bx, bz] = BRIDGE.b, L = Math.hypot(bx - ax, bz - az);
    const A = [cx + ax, cz + az], B = [cx + bx, cz + bz];
    out.push([Math.min(A[0], B[0]) - 4, Math.min(A[1], B[1]) - 4, Math.max(A[0], B[0]) + 4, Math.max(A[1], B[1]) + 4, (x, z) => {
      if (segDist(x, z, A[0], A[1], B[0], B[1]) > 3.4) return -99;
      const t = Math.max(0, Math.min(1, ((x - A[0]) * (B[0] - A[0]) + (z - A[1]) * (B[1] - A[1])) / (L * L)));
      return 2.05 + 3.9 * Math.sin(Math.PI * t);
    }]);
  }
  // slipways: from quay height at the top down to below the water at the far end
  for (const r of RAMPS) {
    const A = [cx + r.tx, cz + r.tz], B = [cx + r.bx, cz + r.bz];
    out.push([Math.min(A[0], B[0]) - 2.5, Math.min(A[1], B[1]) - 2.5, Math.max(A[0], B[0]) + 2.5, Math.max(A[1], B[1]) + 2.5, (x, z) => {
      if (segDist(x, z, A[0], A[1], B[0], B[1]) > 2) return -99;
      // level with the quay up to the water's edge, then down at an easy slope
      return LEVEL.quay - 0.02 - Math.min(3.9, 0.5 * Math.max(0, -waterSD(x - cx, z - cz)));
    }]);
  }
  for (const p of PIERS) {
    {
      const x0 = Math.min(p.x, p.x - Math.cos(p.a) * p.len) - 1.7, x1 = Math.max(p.x, p.x - Math.cos(p.a) * p.len) + 1.7;
      const z0 = Math.min(p.z, p.z - Math.sin(p.a) * p.len) - 1.7, z1 = Math.max(p.z, p.z - Math.sin(p.a) * p.len) + 1.7;
      const ax = cx + p.x, az = cz + p.z, bx = cx + p.x - Math.cos(p.a) * p.len, bz = cz + p.z - Math.sin(p.a) * p.len;
      out.push([cx + x0, cz + z0, cx + x1, cz + z1, (x, z) => (segDist(x, z, ax, az, bx, bz) < 1.7 ? 2.15 : -99)]);
    }
  }
  return out;
})();

// ---------------- houses ----------------
/**
 * Who lives where: Crownhill is rich, the market terrace and the main streets are for merchants and
 * craftsfolk, Lowtown, the harbour and the Old Quarter are poor.
 */
export function wealthAt(lx, lz) {
  const lvl = levelOf(lx, lz);
  if (lvl === 'up') return 'rich';
  if (lvl === 'mid') return 'middle';
  const onMain = STREET_SEGS.some(s => s.hw >= 3.3 && segDist(lx, lz, s.ax, s.az, s.bx, s.bz) < 16);
  return onMain && waterSD(lx, lz) > 30 ? 'middle' : 'poor';
}
export function rectCorners(x, z, w, d, rot) {
  const c = Math.cos(rot), s = Math.sin(rot), out = [];
  for (const [a, b] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) out.push([x + a * c + b * s, z - a * s + b * c]);
  return out;
}
export function rectsOverlap(A, B) {
  for (const P of [A, B]) for (let i = 0; i < 4; i++) {
    const [x1, z1] = P[i], [x2, z2] = P[(i + 1) % 4], nx = z2 - z1, nz = x1 - x2;
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (const [x, z] of A) { const v = x * nx + z * nz; a0 = Math.min(a0, v); a1 = Math.max(a1, v); }
    for (const [x, z] of B) { const v = x * nx + z * nz; b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
    if (a1 <= b0 || b1 <= a0) return false;
  }
  return true;
}
const SIZES = {
  rich: () => ({ w: 13 + R() * 3, d: 11 + R() * 2, h: 7.6 + R() * 1, gap: 4 + R() * 3 }),
  middle: () => ({ w: 11 + R() * 2, d: 9.5 + R() * 1.5, h: 6.9 + R() * 0.8, gap: 0.8 + R() * 1.4 }),
  poor: () => ({ w: 9 + R() * 1.6, d: 8 + R() * 1.2, h: 5.9 + R() * 0.6, gap: 1.6 + R() * 2.6 }),
};
let R = rngOf(4242);
/**
 * Every house in Valcrest: around the edges of each block, facing the street, sized by the wealth of
 * the quarter. Each one records its door, the street spot in front of it (and that street's two
 * corners), so townsfolk can walk home.
 */
function genHouses() {
  R = rngOf(4242);
  const out = [], grid = new Map();
  const near = (x, z) => { const o = []; const gi = Math.floor(x / 20), gj = Math.floor(z / 20); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const r of grid.get((gi + i) + ',' + (gj + j)) || []) o.push(r); return o; };
  const resv = (x, z, pad) => RESERVED.some(o => Math.hypot(x - o.x, z - o.z) < o.r + pad);
  const fits = (cx, cz, w, d, rot) => {
    const C4 = rectCorners(cx, cz, w, d, rot);
    for (const [x, z] of C4.concat([[cx, cz]])) if (wallSD(x, z) > -4.5 || waterSD(x, z) < 2 || resv(x, z, 0.8) || streetEdgeDist(x, z) < 0.25) return null;
    const hs = C4.map(([x, z]) => cityGround(x, z)); if (Math.max(...hs) - Math.min(...hs) > 1.1) return null;
    for (const q of near(cx, cz)) if (rectsOverlap(C4, q)) return null;
    return C4;
  };
  const keep = (C4, cx, cz) => { const k = Math.floor(cx / 20) + ',' + Math.floor(cz / 20); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(C4); };
  const edgeHW = (p, q) => { const st = STREET_SEGS.find(sg => segDist((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, sg.ax, sg.az, sg.bx, sg.bz) < 0.8); return st ? st.hw : 2.3; };
  const typeOf = (wealth, lx, lz, hwe) => {
    const r = R(), water = waterSD(lx, lz) < 30;
    if (wealth === 'rich') return 'manor';
    if (wealth === 'middle') return r < (hwe >= 3.3 ? 0.55 : 0.3) ? 'shop' : r < 0.78 ? 'home' : 'workshop';
    return water && r < 0.4 ? 'warehouse' : r < 0.85 ? 'home' : 'workshop';
  };
  const add = (cx, cz, w, d, h, rot, wealth, type, hwe, nx, nz) => {
    // the door is in the middle of the front wall (facing -n, the street); outside it, the street
    const ox = -nx, oz = -nz, sp = [cx + ox * (d / 2 + 0.45 + hwe), cz + oz * (d / 2 + 0.45 + hwe)];
    const seg = STREET_SEGS.slice().sort((a, b) => segDist(sp[0], sp[1], a.ax, a.az, a.bx, a.bz) - segDist(sp[0], sp[1], b.ax, b.az, b.bx, b.bz))[0];
    out.push({
      id: out.length, x: cx, z: cz, w, d, h, rot, wealth, type, face: [ox, oz],
      door: [cx + ox * (d / 2 + 1.1), cz + oz * (d / 2 + 1.1)], entry: [cx + ox * (d / 2 - 1.4), cz + oz * (d / 2 - 1.4)], centre: [cx, cz],
      spots: [[cx + Math.cos(rot) * w * 0.15, cz - Math.sin(rot) * w * 0.15], [cx - Math.cos(rot) * w * 0.15, cz + Math.sin(rot) * w * 0.15]],
      street: { x: sp[0], z: sp[1], a: seg && seg.a, b: seg && seg.b },
    });
  };
  for (const b of BLOCKS) {
    // merge very short edges (Voronoi cells have slivers) so the block shrinks cleanly
    let P = b.poly.slice();
    for (let guard = 0; guard < 20 && P.length > 3; guard++) {
      let k = -1; for (let i = 0; i < P.length; i++) { const A = P[i], B = P[(i + 1) % P.length]; if (Math.hypot(B[0] - A[0], B[1] - A[1]) < 4.5) { k = i; break; } }
      if (k < 0) break;
      const A = P[k], B = P[(k + 1) % P.length]; P.splice(k, 1, [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]); P.splice((k + 1) % (P.length), 1);
    }
    if (P.length < 3) continue;
    // the buildable area: the block shrunk by each bordering street's width (plus a kerb)
    let lines = P.map((A, i) => {
      const B = P[(i + 1) % P.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]), ux = (B[0] - A[0]) / L, uz = (B[1] - A[1]) / L;
      let nx = -uz, nz = ux; if ((b.x - A[0]) * nx + (b.z - A[1]) * nz < 0) { nx = -nx; nz = -nz; }
      const hwe = edgeHW(A, B), off = hwe + 0.45;
      return { px: A[0] + nx * off, pz: A[1] + nz * off, ux, uz, nx, nz, hwe };
    });
    const meet = (l1, l2) => { const den = l1.ux * l2.uz - l1.uz * l2.ux; if (Math.abs(den) < 1e-6) return null; const t = ((l2.px - l1.px) * l2.uz - (l2.pz - l1.pz) * l2.ux) / den; return [l1.px + l1.ux * t, l1.pz + l1.uz * t]; };
    let Q = null;
    for (let guard = 0; guard < 8 && lines.length >= 3; guard++) {
      Q = lines.map((l, i) => meet(lines[(i - 1 + lines.length) % lines.length], l));
      if (Q.some(v => !v)) { Q = null; break; }
      const bad = lines.findIndex((l, i) => { const A = Q[i], B = Q[(i + 1) % lines.length]; return (B[0] - A[0]) * l.ux + (B[1] - A[1]) * l.uz < 1; });
      if (bad < 0) break;
      lines = lines.filter((_, i) => i !== bad); Q = null;
    }
    if (!Q || lines.length < 3) continue;
    const n = lines.length, inr = Math.min(...lines.map((l, i) => (b.x - Q[i][0]) * l.nx + (b.z - Q[i][1]) * l.nz));
    for (let i = 0; i < n; i++) {
      const l = lines[i], A = Q[i], B = Q[(i + 1) % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      const rot = Math.atan2(-l.nx, -l.nz), dmax = inr - 2.2;
      // leave room at this edge's end for the next edge's houses (their depth cuts across the corner)
      const ln = lines[(i + 1) % n], wealth0 = wealthAt(B[0], B[1]), dn = Math.min(SIZES[wealth0]().d, dmax);
      const reserve = Math.max(0, -((ln.nx * dn) * l.ux + (ln.nz * dn) * l.uz)) + 0.4;
      let t = 0.4 + R() * 1.5;
      while (t < L - reserve - 8) {
        const wealth = wealthAt(A[0] + l.ux * t, A[1] + l.uz * t), sz = SIZES[wealth]();
        const water = waterSD(A[0] + l.ux * t, A[1] + l.uz * t) < 30;
        let w = sz.w, d = Math.min(sz.d, dmax);
        const type = typeOf(wealth, A[0] + l.ux * t, A[1] + l.uz * t, l.hwe);
        if (type === 'warehouse') { w = 12 + R() * 2.5; d = Math.min(8.5 + R() * 1.5, dmax); }
        w = Math.min(w, L - reserve - t);
        if (w < (wealth === 'poor' ? 8.5 : 10) || d < (wealth === 'poor' ? 7.5 : 8.5)) { t += 2; continue; }
        const cx = A[0] + l.ux * (t + w / 2) + l.nx * d / 2, cz = A[1] + l.uz * (t + w / 2) + l.nz * d / 2;
        const stx = cx - l.nx * (d / 2 + 0.45 + l.hwe), stz = cz - l.nz * (d / 2 + 0.45 + l.hwe); // the street outside its door
        const C4 = waterSD(stx, stz) > 2.5 && streetEdgeDist(stx, stz) < 0.5 ? fits(cx, cz, w, d, rot) : null;
        if (C4) { keep(C4, cx, cz); add(cx, cz, w, d, wealth === 'rich' ? sz.h : type === 'warehouse' ? 5.6 : sz.h, rot, wealth, type, l.hwe, l.nx, l.nz); t += w + sz.gap; }
        else t += 2;
        void water;
      }
    }
  }
  // Lowtown has its corner shops too: a few homes on the busier streets sell from the front room
  let n = 0;
  for (const h of out) if (h.wealth === 'poor' && h.type === 'home' && h.id % 6 === 2 && n < 6) { h.type = 'shop'; n++; }
  return out;
}
/** Valcrest's houses (city-local): position, size, rotation, wealth, type, door and street. */
export const HOUSES = genHouses();
