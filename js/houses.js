// Houses you can walk into: hollow walls with a door and real window openings, a furnished ground
// floor that suits the house (a poor family's pallets and stool, a merchant's counter, a manor's
// canopy bed and long table), and an upper storey and roof that hide while you are inside so the
// camera can look down into the room.
//
// world.js passes in its low-level builders (instanced boxes, glowing boxes, collision) so houses
// share the same batching as everything else; only each house's upper storey and roof are separate
// meshes, because they have to disappear on their own.
import * as THREE from 'three';

let K = null; // { box, glass, glow, addOBB, addCircle, heightAt, frame, scene, staticMesh, smoke, lights, footprints, OFF, boxMat }
export function initHouses(kit) { K = kit; }
/** The building kit (box, glow, colliders, floors...), for halls.js. */
export const kit = () => K;
/** Instanced boxes ([x, y, z, sx, sy, sz, colour, ry, rx, rz]) as one mesh, for a group the view can hide. */
export function boxMesh(list, mat = K.boxMat) {
  const im = new THREE.InstancedMesh(K.boxGeo, mat, list.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  list.forEach((b, i) => { e.set(b[8] || 0, b[7] || 0, b[9] || 0, 'YXZ'); q.setFromEuler(e); p.set(b[0], b[1], b[2]); s.set(b[3], b[4], b[5]); m.compose(p, q, s); im.setMatrixAt(i, m); im.setColorAt(i, c.setHex(b[6])); });
  im.castShadow = mat === K.boxMat; im.receiveShadow = mat === K.boxMat; im.computeBoundingSphere();
  return im;
}

/** Every enterable building: world position, rotation, half-sizes, and its upper-storey group. */
export const HOUSE_RECS = [];
let insideRec = null;
/** The house a point is inside (null if none). */
export function houseAt(x, z) {
  for (const r of HOUSE_RECS) {
    const dx = x - r.x, dz = z - r.z;
    if (r.r != null) { if (dx * dx + dz * dz < (r.r - 0.15) ** 2) return r; continue; }
    const lx = dx * r.c - dz * r.s, lz = dx * r.s + dz * r.c;
    if (Math.abs(lx) < r.hw - 0.15 && Math.abs(lz) < r.hd - 0.15) return r;
  }
  return null;
}
/**
 * Hide the upper storey and roof of the house the player is in (and show the last one again). In a
 * building with several floors (halls.js), only the floors above the player's feet hide. Returns
 * whether anything is hidden (so the camera can look down into the room).
 */
export function setInside(rec, y = -Infinity) {
  if (rec !== insideRec) {
    if (insideRec) { insideRec.group.visible = true; for (const l of insideRec.levels || []) l.group.visible = true; }
    insideRec = rec;
  }
  if (!rec) return false;
  if (!rec.levels) { rec.group.visible = false; return true; }
  let hid = false;
  for (const l of rec.levels) { const v = l.y <= y + 1.2; l.group.visible = v; hid ||= !v; }
  rec.group.visible = !hid;
  return hid;
}

const rngOf = (seed) => { let s = Math.max(1, Math.floor(seed) % 2147483646); return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };
const WOOD = 0x4a3222, WOOD2 = 0x6a4a2e, WOOD3 = 0x8a6a48, STONE = 0xb4ad9c, STONE_D = 0x8f897b;
const PAL = {
  rich: { low: [0xb8b2a4, 0xc4bcac, 0xaaa496], up: [0xd8d0c0, 0xc8c0b0, 0xb8b2a4], roof: [0x2e3e60, 0x3e4f72, 0x2a3a4a, 0x4a3a5a], H1: 3.8 },
  middle: { low: [0xe8dcc0, 0xd8c8a8, 0xe0d0b8, 0xd8b890, 0xc8d0c0, 0xe0c8b0], up: [0xe8dcc0, 0xd8c8a8, 0xe0d0b8, 0xc8d0c0, 0xb8c4d0], roof: [0x9a4a2a, 0x7a3a22, 0x6a4a32, 0x3e4f72, 0x8a5a2a], H1: 3.4 },
  poor: { low: [0x7a5a3a, 0x8a6a48, 0x6a4e34, 0xc8b898], up: [0x8a6a48, 0x7a5a3a, 0xc0ae8c], roof: [0x9a8048, 0x8a7040, 0x6a4a32, 0x5a4a3a], H1: 3.1 },
};
/** The colours of each kind of shop's goods (loaves, apples, cheeses, bottles, bolts of cloth...). */
const GOODS = {
  baker: [0xc8913a, 0xd8a85a, 0xe8c070, 0xa8702a], grocer: [0xc0302a, 0x6a9a3a, 0xe8c860, 0xd87a2a, 0x8a5a9a],
  butcher: [0xa03a3a, 0xc8645a, 0x8a2a2a, 0xe8d0b0], fishmonger: [0x9ab0c0, 0xb08850, 0x7a8a9a, 0xd8d0c0],
  vintner: [0x5a1a2a, 0x2a4a2a, 0x8a1a3a, 0xc8a050], apothecary: [0xe03030, 0x3a7aff, 0x6ac060, 0xd8d0c0, 0x9a5ab0],
  tailor: [0x8a2a2a, 0x2a4a7a, 0x3a6a3a, 0xb08a3a, 0x6a3a6a, 0xe8dcc0], cobbler: [0x6a4a2a, 0x4a3222, 0x8a6a42, 0x2a2a2a],
  chandler: [0xe8e0c8, 0xc8a060, 0x8a5a2a, 0x6a7a8a, 0x9a968a], pawnbroker: [0xb8c0c8, 0xd4a017, 0x8a5a2a, 0x7a2a2a, 0x5a6a7a],
};
const SHUTTERS = [0x2a5a3a, 0x2a4a6a, 0x7a2a22, 0x5a4a2a, 0x3a5a5a];
const FABRIC = [0x8a2a2a, 0x2a4a7a, 0x3a6a3a, 0xb08a3a, 0x6a3a6a, 0x7a5a3a];
const roofMats = new Map();
const roofMat = (color) => { if (!roofMats.has(color)) roofMats.set(color, new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide })); return roofMats.get(color); };
function gableGeo(w, d, h) {
  const W = w / 2, D = d / 2;
  const v = [-W, 0, -D, -W, 0, D, 0, h, D, -W, 0, -D, 0, h, D, 0, h, -D, W, 0, D, W, 0, -D, 0, h, -D, W, 0, D, 0, h, -D, 0, h, D, -W, 0, D, W, 0, D, 0, h, D, W, 0, -D, -W, 0, -D, 0, h, -D];
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); return g;
}

/**
 * Build one house. (x, z) world centre, w along the street, d deep, h to the eaves, rot so the
 * door (local +z) faces the street. o: { wealth, type, seed, roof, wall, chimney, smoke, roofH, ridgeX, sign, solid }.
 * Returns the floor height.
 */
export function house(x, z, w, d, h, rot, o = {}) {
  const rnd = rngOf(o.seed ?? Math.abs(x * 71.3 + z * 33.7) + 7), pick = (a) => a[Math.floor(rnd() * a.length)];
  const wealth = o.wealth || 'middle', type = o.type || 'home', P = PAL[wealth];
  const f = K.frame(x, z, rot), hAt = K.heightAt;
  // the floor sits just above the highest corner of the plot (the foundation fills in below)
  const hs = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].map(([sx, sz]) => hAt(...f(sx * w / 2, sz * d / 2)));
  const y0 = Math.min(...hs), T = 0.3, yF = Math.max(y0 + 0.3, Math.max(...hs) + 0.08);
  let H1 = Math.min(h, P.H1); const twoStorey = h - H1 > 1.6; if (!twoStorey) H1 = h;
  const lowCol = o.wall ?? pick(P.low), upCol = o.upWall ?? pick(P.up), roofCol = o.roof ?? pick(P.roof);
  const UP = []; // boxes of the upper storey (hidden while you're inside)
  // local-space helpers: lb() = static box, ub() = upper box, gb() = glowing pane; (lx, ly, lz) centre, ly from the floor
  const put = (list, lx, ly, lz, sx, sy, sz, color, ry = 0, rx = 0, rz = 0) => { const [px, pz] = f(lx, lz); list(px, yF + ly, pz, sx, sy, sz, color, rot + ry, rx, rz); };
  const lb = (...a) => put(K.box, ...a), ub = (...a) => put((px, py, pz, sx, sy, sz, color, ry, rx, rz) => UP.push([px, py, pz, sx, sy, sz, color, ry, rx, rz]), ...a);
  const solidL = (lx, lz, hw, hd, ry = 0) => { const [px, pz] = f(lx, lz); K.addOBB(px, pz, hw, hd, rot + ry); };
  const gl = (lx, ly, lz, sx, sy, sz, color) => { const [px, pz] = f(lx, lz); K.glow(px, yF + ly, pz, sx, sy, sz, color, rot); };
  const light = (lx, ly, lz) => { const [px, pz] = f(lx, lz); K.lights.push({ x: px, y: yF + ly, z: pz }); };
  K.footprints.push([x + K.OFF.x, z + K.OFF.z, w, d, rot]);

  // foundation and floor
  { const fh = yF - y0 + 0.45; lb(0, 0.03 - fh / 2, 0, w + 0.3, fh, d + 0.3, wealth === 'poor' ? 0x6a645a : STONE_D); }
  K.addFloor(...f(0, 0), w / 2 - 0.02, d / 2 + 0.02, rot, yF);
  { // a ramp from the street up to the door, for feet (the step is drawn with the front wall)
    const sy = hAt(...f(0, d / 2 + 1.3));
    if (yF - sy > 0.15) K.addFloor(...f(0, d / 2 + 0.65), 0.65, 0.9, rot - Math.PI / 2, (yF + sy) / 2, -(yF - sy) / 1.3);
  }
  lb(0, -0.04, 0, w - 2 * T, 0.08, d - 2 * T, wealth === 'poor' ? 0x6a5640 : wealth === 'rich' ? 0x9a7a58 : WOOD3);

  // ---- ground-floor walls, with a door in the front and windows all round ----
  const WY0 = 1.05, WY1 = 2.2, WW = wealth === 'rich' ? 1.3 : 1.1, DW = 1.6, DH = Math.min(2.9, H1 - 0.3);
  const sides = [
    { ax: -w / 2, az: d / 2 - T / 2, ux: 1, uz: 0, L: w, out: [0, 1] }, // front
    { ax: w / 2, az: -d / 2 + T / 2, ux: -1, uz: 0, L: w, out: [0, -1] }, // back
    { ax: -w / 2 + T / 2, az: -d / 2, ux: 0, uz: 1, L: d, out: [-1, 0] }, // left (the hearth wall)
    { ax: w / 2 - T / 2, az: d / 2, ux: 0, uz: -1, L: d, out: [1, 0] }, // right
  ];
  const hearthZ = -d * 0.2;
  sides.forEach((sd, si) => {
    const open = [];
    if (si === 0) { open.push({ c: w / 2, w: DW, y0: 0, y1: DH, door: true }); const off = Math.max(2.2, w / 4 + 0.4); if (w >= 6.5) for (const s of [-1, 1]) open.push({ c: w / 2 + s * off, w: WW, y0: WY0, y1: WY1 }); }
    else if (si === 1) { if (w >= 6) for (const s of [-1, 1]) open.push({ c: w / 2 + s * w / 4, w: WW, y0: WY0, y1: WY1 }); }
    else if (si === 2) { if (d >= 6) open.push({ c: d / 2 + d * 0.2, w: WW, y0: WY0, y1: WY1 }); }
    else if (d >= 7) for (const s of [-1, 1]) open.push({ c: d / 2 + s * d * 0.2, w: WW, y0: WY0, y1: WY1 }); else open.push({ c: d / 2, w: WW, y0: WY0, y1: WY1 });
    open.sort((a, b) => a.c - b.c);
    const ang = Math.atan2(sd.ux, sd.uz) + Math.PI / 2; // the wall runs along local (ux, uz)
    const piece = (t0, t1, yA, yB) => { if (t1 - t0 < 0.02 || yB - yA < 0.02) return; const m = (t0 + t1) / 2; lb(sd.ax + sd.ux * m, (yA + yB) / 2, sd.az + sd.uz * m, t1 - t0, yB - yA, T, lowCol, ang); };
    let cur = 0;
    for (const op of open) {
      piece(cur, op.c - op.w / 2, 0, H1); piece(op.c - op.w / 2, op.c + op.w / 2, 0, op.y0); piece(op.c - op.w / 2, op.c + op.w / 2, op.y1, H1);
      cur = op.c + op.w / 2;
      // frame, sill, pane and shutters (flat against the wall, nothing jutting)
      const cx = sd.ax + sd.ux * op.c, cz = sd.az + sd.uz * op.c, ox = sd.out[0], oz = sd.out[1], hh = op.y1 - op.y0, ym = (op.y0 + op.y1) / 2;
      for (const s of [-1, 1]) lb(cx + sd.ux * s * (op.w / 2 + 0.06), ym, cz + sd.uz * s * (op.w / 2 + 0.06), 0.14, hh + 0.16, T + 0.08, WOOD, ang);
      lb(cx, op.y1 + 0.08, cz, op.w + 0.26, 0.16, T + 0.08, WOOD, ang);
      if (op.door) {
        lb(cx + ox * (T / 2 + 0.35), -0.18, cz + oz * (T / 2 + 0.35), DW + 0.4, 0.28, 0.8, STONE_D, ang); // the step
        // the door, swung open flat against the inside of the wall
        lb(cx - sd.ux * (DW / 2 + 0.72) - ox * (T / 2 + 0.06), DH / 2 - 0.05, cz - sd.uz * (DW / 2 + 0.72) - oz * (T / 2 + 0.06), 1.4, DH - 0.1, 0.08, pick([0x5a3a22, 0x4a3a2a, 0x6a2a1a, 0x2a3a4a]), ang);
        continue;
      }
      lb(cx, op.y0 - 0.06, cz, op.w + 0.3, 0.12, T + 0.26, wealth === 'rich' ? STONE : WOOD2, ang); // sill
      K.glass(...(() => { const [px, pz] = f(cx, cz); return [px, yF + ym, pz, op.w - 0.02, hh - 0.02, 0.06]; })(), rot + ang);
      if (wealth !== 'poor' && rnd() < 0.75) {
        const sc = pick(SHUTTERS);
        for (const s of [-1, 1]) lb(cx + sd.ux * s * (op.w * 0.75 + 0.14) + ox * (T / 2 + 0.04), ym, cz + sd.uz * s * (op.w * 0.75 + 0.14) + oz * (T / 2 + 0.04), op.w / 2, hh, 0.06, sc, ang);
      }
      if (wealth === 'middle' && si === 0 && rnd() < 0.5) { // a flower box under the sill
        lb(cx + ox * (T / 2 + 0.16), op.y0 - 0.25, cz + oz * (T / 2 + 0.16), op.w, 0.22, 0.3, WOOD2, ang);
        for (let k = -1; k <= 1; k++) lb(cx + sd.ux * k * op.w * 0.3 + ox * (T / 2 + 0.16), op.y0 - 0.08, cz + sd.uz * k * op.w * 0.3 + oz * (T / 2 + 0.16), 0.22, 0.18, 0.22, pick([0xd84a6a, 0xe8c040, 0xb06ad8, 0xf0f0e8]), ang + k);
      }
    }
    piece(cur, sd.L, 0, H1);
    // collision: the whole side, except the doorway
    const cut = open.find(op => op.door);
    const spans = cut ? [[0, cut.c - cut.w / 2], [cut.c + cut.w / 2, sd.L]] : [[0, sd.L]];
    for (const [t0, t1] of spans) if (t1 - t0 > 0.05) { const m = (t0 + t1) / 2; solidL(sd.ax + sd.ux * m, sd.az + sd.uz * m, (t1 - t0) / 2 + 0.05, T / 2 + 0.05, ang); }
    // outside: a stone plinth for the merchants, quoins and a cornice for the rich
    if (wealth === 'middle') lb(sd.ax + sd.ux * sd.L / 2 + sd.out[0] * 0.03, 0.35, sd.az + sd.uz * sd.L / 2 + sd.out[1] * 0.03, sd.L, 0.7, T + 0.06, STONE_D, ang);
  });
  if (wealth === 'rich') {
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) for (let k = 0; k < (twoStorey ? 6 : 4); k++) lb(sx * (w / 2 - 0.15), 0.35 + k * 0.62, sz * (d / 2 - 0.15), k % 2 ? 0.75 : 0.5, 0.5, k % 2 ? 0.5 : 0.75, 0xd0c8b8);
    // the cornice: a band round the top of the walls (not a slab, which would roof the room over)
    for (const s of [-1, 1]) { lb(0, H1 - 0.1, s * (d / 2 - 0.02), w + 0.24, 0.24, 0.3, 0xc8c0b0); lb(s * (w / 2 - 0.02), H1 - 0.1, 0, 0.3, 0.24, d + 0.24, 0xc8c0b0); }
  }
  // timber framing on the ground floor of poorer houses: corner posts
  if (wealth === 'poor') for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) lb(sx * (w / 2 - 0.1), H1 / 2, sz * (d / 2 - 0.1), 0.32, H1, 0.32, WOOD);

  // ---- the upper storey (hidden from inside), then the roof ----
  const jet = twoStorey && wealth !== 'rich' ? 0.35 : 0;
  const top = h; // eaves, from the floor
  if (twoStorey) {
    const uh = top - H1;
    ub(0, H1 + uh / 2, 0, w, uh, d + 2 * jet, upCol);
    ub(0, H1 + 0.12, 0, w + 0.1, 0.24, d + 2 * jet + 0.1, WOOD); // floor beam line
    if (wealth !== 'rich') {
      // half-timbering: posts, a top beam and diagonal braces on the long sides
      for (const s of [-1, 1]) {
        const zf = s * (d / 2 + jet + 0.04);
        ub(0, top - 0.1, zf, w + 0.1, 0.2, 0.12, WOOD);
        for (const px of [-w / 2 + 0.12, -w / 4, w / 4, w / 2 - 0.12]) ub(px, H1 + uh / 2, zf, 0.2, uh, 0.12, WOOD);
        const bl = Math.hypot(w / 4, uh) * 0.92, a = Math.atan2(uh, w / 4);
        ub(-w * 3 / 8, H1 + uh / 2, zf, bl, 0.16, 0.12, WOOD, 0, 0, a); ub(w * 3 / 8, H1 + uh / 2, zf, bl, 0.16, 0.12, WOOD, 0, 0, -a);
      }
    }
    // upper windows (shuttered) front and back
    for (const s of [-1, 1]) for (const px of (w > 8 ? [-w / 4, w / 4] : [0])) {
      const zf = s * (d / 2 + jet + 0.05), ym = H1 + (top - H1) * 0.55;
      ub(px, ym, zf, 1.0, 1.0, 0.08, 0x2a3442);
      ub(px, ym - 0.58, zf + s * 0.06, 1.2, 0.12, 0.2, WOOD2);
      if (wealth !== 'poor') { const sc = pick(SHUTTERS); for (const q of [-1, 1]) ub(px + q * 0.78, ym, zf + s * 0.02, 0.5, 1.0, 0.06, sc); }
    }
  } else {
    ub(0, H1 + 0.08, 0, w + 0.1, 0.16, d + 0.1, WOOD); // the wall plate under the roof
  }
  const rh = o.roofH ?? Math.min(w, d) * (wealth === 'rich' ? 0.5 : wealth === 'poor' ? 0.62 : 0.55);
  const ridgeX = o.ridgeX ?? false;
  const rw = (ridgeX ? d + 2 * jet : w) + 1.2, rd = (ridgeX ? w : d + 2 * jet) + 1.0;
  const roof = new THREE.Mesh(gableGeo(rw, rd, rh), roofMat(roofCol));
  { const [px, pz] = f(0, 0); roof.position.set(px, yF + top, pz); roof.rotation.y = rot + (ridgeX ? Math.PI / 2 : 0); }
  roof.castShadow = true; roof.receiveShadow = true;
  // chimney: up the outside of the left wall, from the hearth inside
  if (o.chimney ?? (type !== 'warehouse' && type !== 'barn')) {
    const cx2 = -w / 2 - 0.42, ch = top + rh * 0.75;
    lb(cx2, ch / 2 - 0.3, hearthZ, 0.85, ch + 0.6, 1.3, wealth === 'poor' ? 0x6a625a : STONE_D);
    const [sx, sz] = f(cx2, hearthZ);
    if (o.smoke ?? rnd() < 0.3) K.smoke.push({ x: sx, y: yF + ch + 0.1, z: sz, chimney: true });
  }
  if (o.sign) { lb(w / 2 - 0.5, 2.9, d / 2 + 0.8, 0.08, 0.08, 1.3, 0x333333); lb(w / 2 - 0.5, 2.4, d / 2 + 1.25, 0.9, 0.8, 0.08, o.sign); }
  // a shop's front: a striped awning over the door and windows, in the shop's colour
  if (type === 'shop' && o.sign != null) {
    const aw = Math.min(w - 1, 7.5), n = Math.round(aw / 0.75), ay = Math.min(H1 - 0.45, 3.0), tilt = 0.38;
    for (let i = 0; i < n; i++) ub(-aw / 2 + (i + 0.5) * aw / n, ay, d / 2 + 0.72, aw / n + 0.01, 0.06, 1.5, i % 2 ? 0xe8e0d0 : o.sign, 0, tilt);
    for (let i = 0; i < n; i++) ub(-aw / 2 + (i + 0.5) * aw / n, ay - 0.42, d / 2 + 1.43, aw / n + 0.01, 0.3, 0.05, i % 2 ? 0xe8e0d0 : o.sign); // the scalloped edge
    for (const s of [-1, 1]) ub(s * (aw / 2), ay - 0.1, d / 2 + 0.72, 0.06, 0.06, 1.5, WOOD, 0, tilt);
  }

  // ---- inside ----
  if (!o.solid) furnish({ w, d, T, wealth, type, rnd, pick, lb, solidL, hearthZ, gl, light, o });

  // the upper storey and roof as one group the view can hide
  const group = new THREE.Group();
  if (UP.length) {
    const im = new THREE.InstancedMesh(K.boxGeo, K.boxMat, UP.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    UP.forEach((b, i) => { e.set(b[8], b[7], b[9], 'YXZ'); q.setFromEuler(e); p.set(b[0], b[1], b[2]); s.set(b[3], b[4], b[5]); m.compose(p, q, s); im.setMatrixAt(i, m); im.setColorAt(i, c.setHex(b[6])); });
    im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); group.add(im);
  }
  group.add(roof); K.scene.add(group);
  HOUSE_RECS.push({ x: x + K.OFF.x, z: z + K.OFF.z, c: Math.cos(rot), s: Math.sin(rot), hw: w / 2, hd: d / 2, group, type, wealth, y: yF, top: yF + h, wallTop: yF + H1 });
  return yF;
}

// ---------------- furniture ----------------
function furnish({ w, d, T, wealth, type, rnd, pick, lb, solidL, hearthZ, gl, light, o }) {
  const W2 = w / 2 - T, D2 = d / 2 - T, rich = wealth === 'rich', poor = wealth === 'poor';
  // piece(lx, lz, sx, sy, sz, colour, ry): sits on the floor and blocks movement
  const occ = []; // what's on the floor already (local rects), so the clutter pass doesn't pile things up
  const piece = (lx, lz, sx, sy, sz, color, ry = 0, ly = 0, solid = true) => {
    lb(lx, ly + sy / 2, lz, sx, sy, sz, color, ry); if (solid) solidL(lx, lz, sx / 2, sz / 2, ry);
    const c = Math.abs(Math.cos(ry)), sn = Math.abs(Math.sin(ry)); occ.push([lx, lz, (sx * c + sz * sn) / 2, (sx * sn + sz * c) / 2]);
  };
  const deco = (lx, ly, lz, sx, sy, sz, color, ry = 0) => lb(lx, ly, lz, sx, sy, sz, color, ry);
  const hearth = () => {
    if (type === 'warehouse' || type === 'barn') return;
    const hx = -W2 + 0.5;
    piece(hx, hearthZ, 0.9, 1.0, 1.9, poor ? 0x6a625a : STONE_D);
    deco(hx + 0.05, 1.05, hearthZ, 1.0, 0.18, 2.1, rich ? 0x9a7a58 : WOOD2); // mantel
    gl(hx + 0.46, 0.3, hearthZ, 0.06, 0.38, 1.1, 0xff7a2a); // the fire, glowing in the hearth's mouth
    light(hx + 1.2, 1.2, hearthZ);
  };
  const bed = (lx, lz, fancy) => {
    if (poor) { piece(lx, lz, 1.1, 0.3, 2.0, 0xc8b070); deco(lx, 0.33, lz + 0.3, 1.0, 0.08, 1.3, pick([0x7a5a3a, 0x6a6a5a, 0x8a6a4a])); return; }
    piece(lx, lz, 1.4, 0.45, 2.15, WOOD2);
    deco(lx, 0.55, lz, 1.25, 0.2, 2.0, 0xe8e0d0);
    deco(lx, 0.68, lz + 0.25, 1.3, 0.1, 1.4, pick(FABRIC));
    deco(lx, 0.7, lz - 0.75, 0.9, 0.16, 0.4, 0xf0f0e8);
    deco(lx, 0.55, lz - 1.1, 1.45, 1.1, 0.12, WOOD2); // headboard
    if (fancy) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) deco(lx + sx * 0.66, 1.1, lz + sz * 1.02, 0.12, 2.2, 0.12, WOOD);
      deco(lx, 2.2, lz, 1.5, 0.12, 2.2, pick(FABRIC));
    }
  };
  const table = (lx, lz, sx, sz, seats) => {
    piece(lx, lz, sx, 0.78, sz, rich ? 0x6a3a22 : WOOD2);
    const chair = (cx, cz, ry) => { piece(cx, cz, 0.45, 0.45, 0.45, WOOD, ry); if (rich) deco(cx + Math.sin(ry) * -0.2, 0.9, cz + Math.cos(ry) * -0.2, 0.45, 0.9, 0.08, WOOD, ry); };
    const along = sx >= sz, n = Math.max(1, Math.round((along ? sx : sz) / 0.9) - 1);
    for (let i = 0; i < Math.min(seats, n * 2); i++) {
      const k = Math.floor(i / 2), s = i % 2 ? 1 : -1, t = (k + 0.5) / n - 0.5;
      if (along) chair(lx + t * sx, lz + s * (sz / 2 + 0.45), s > 0 ? Math.PI : 0); else chair(lx + s * (sx / 2 + 0.45), lz + t * sz, s > 0 ? -Math.PI / 2 : Math.PI / 2);
    }
    // things on the table
    for (let i = 0; i < 3; i++) deco(lx + (rnd() - 0.5) * sx * 0.6, 0.85, lz + (rnd() - 0.5) * sz * 0.6, 0.2, 0.16, 0.2, pick([0xd8d0c0, 0x8a5a2a, 0xc8a060, 0x6a7a8a]));
  };
  const shelf = (lx, lz, len, ry, goods) => {
    piece(lx, lz, len, 1.9, 0.45, WOOD2, ry);
    for (let r = 0; r < 3; r++) for (let i = 0; i < Math.floor(len / 0.35); i++) {
      if (rnd() < 0.3) continue;
      const t = (i + 0.5) * 0.35 - len / 2, [ox, oz] = [Math.cos(ry) * t, -Math.sin(ry) * t];
      deco(lx + ox, 0.45 + r * 0.6, lz + oz, 0.22, 0.28, 0.25, pick(goods || (type === 'manor' ? [0x7a2a2a, 0x2a3a6a, 0x3a5a3a, 0x6a5a2a] : [0xd8d0c0, 0x8a5a2a, 0xc8a060, 0x6a7a8a, 0x5a8a5a])), ry);
    }
  };
  const barrel = (lx, lz) => piece(lx, lz, 0.75, 1.0, 0.75, 0x6a4a2a);
  const crate = (lx, lz, s = 0.9) => piece(lx, lz, s, s, s, 0x8a6a40, rnd() * 0.4);
  const rug = (lx, lz, sx, sz) => deco(lx, 0.02, lz, sx, 0.03, sz, pick(FABRIC));

  hearth();
  switch (type) {
    case 'manor': {
      rug(0, 0, w * 0.5, d * 0.45);
      bed(W2 - 1.0, -D2 + 1.3, true);
      table(-W2 * 0.15, -D2 * 0.45, Math.min(3.4, w * 0.3), 1.1, 6);
      shelf(W2 - 0.3, D2 * 0.3, Math.min(3, d * 0.3), Math.PI / 2);
      piece(W2 - 1.0, -D2 + 3.0, 1.1, 0.6, 0.6, 0x7a4a2a); // chest at the foot of the bed
      for (const s of [-1, 1]) piece(s * (W2 - 0.5), D2 - 0.5, 0.5, 0.9, 0.5, 0x6a5a4a); // potted plants
      for (const s of [-1, 1]) deco(s * (W2 - 0.5), 1.15, D2 - 0.5, 0.7, 0.6, 0.7, 0x3a6a2a);
      deco(0, 2.2, -D2 + 0.02, 1.8, 1.1, 0.06, pick(FABRIC)); deco(0, 2.2, -D2 + 0.05, 2.0, 1.3, 0.04, 0x8a6a2a); // a painting
      break;
    }
    case 'shop': {
      // a counter across the room (gaps at both ends), shelves of goods behind
      const cl = w - 2 * T - 2.6, cz = -D2 + 2.2; // the shopkeeper works between the counter and the shelves
      piece(0, cz, cl, 1.0, 0.8, WOOD2);
      // the goods, by the kind of shop: on the counter, and baskets or racks out front
      const G = GOODS[o.shop] || GOODS.chandler;
      for (let i = 0; i < 5; i++) deco((i / 4 - 0.5) * cl * 0.8, 1.12, cz + (rnd() - 0.5) * 0.3, 0.32, 0.22, 0.32, pick(G));
      shelf(0, -D2 + 0.3, w - 2 * T - 2.5, 0, G);
      for (const s of [-1, 1]) { piece(s * (W2 - 0.8), 0.2, 1.1, 0.7, 1.1, 0xa8844a); for (let i = 0; i < 3; i++) deco(s * (W2 - 0.8) + (i - 1) * 0.3, 0.78, 0.2 + (rnd() - 0.5) * 0.4, 0.28, 0.2, 0.28, pick(G)); }
      if (o.shop === 'tailor' || o.shop === 'cobbler') for (let i = 0; i < 3; i++) deco(W2 - 0.08, 1.6, -0.5 + i * 0.9, 0.05, 1.0, 0.7, pick(FABRIC));
      if (o.shop === 'vintner' || o.shop === 'fishmonger') { barrel(W2 - 0.5, D2 - 0.6); barrel(-W2 + 0.5, D2 - 0.6); } else crate(W2 - 0.6, D2 - 0.8);
      break;
    }
    case 'workshop': {
      const trade = pick(['smith', 'carpenter', 'weaver', 'potter']);
      piece(W2 - 0.45, -D2 * 0.3, 0.8, 0.9, Math.min(3, d * 0.4), WOOD2); // workbench along the right wall
      for (let i = 0; i < 4; i++) deco(W2 - 0.45, 0.98, -D2 * 0.3 + (i - 1.5) * 0.6, 0.25, 0.1, 0.35, pick([0x6a6a6a, 0x8a5a2a, 0xc8a060]));
      if (trade === 'smith') { piece(0.5, -D2 + 1.2, 0.5, 0.75, 0.9, 0x333333); deco(0.5, 0.85, -D2 + 1.2, 0.35, 0.15, 1.1, 0x444444); }
      else if (trade === 'carpenter') { for (let i = 0; i < 4; i++) deco(0, 0.1 + i * 0.12, -D2 + 1.0, 3, 0.1, 0.4, WOOD3); solidL(0, -D2 + 1.0, 1.5, 0.3); }
      else if (trade === 'weaver') { piece(0, -D2 + 1.0, 1.8, 1.6, 0.9, WOOD2); deco(0, 1.0, -D2 + 1.0, 1.5, 0.9, 0.06, pick(FABRIC)); }
      else { piece(0, -D2 + 1.0, 0.8, 0.6, 0.8, WOOD2); shelf(0, -D2 + 0.3, 2.4, 0); }
      bed(-W2 + 1.0, D2 - 1.4, false);
      break;
    }
    case 'warehouse': {
      for (let i = 0; i < Math.floor((w - 2) / 1.2); i++) for (const s of [-1, 1]) {
        if (rnd() < 0.25) continue;
        const lx = -W2 + 0.8 + i * 1.2, lz = s * (D2 - 0.8);
        if (Math.abs(lx) < 1.3 && s > 0) continue; // keep the door clear
        rnd() < 0.6 ? crate(lx, lz, 0.9 + rnd() * 0.3) : barrel(lx, lz);
        if (rnd() < 0.4) deco(lx, 1.3, lz, 0.8, 0.8, 0.8, 0x8a6a40, rnd());
      }
      for (let i = 0; i < 4; i++) piece(-W2 + 1 + i * 0.7, -0.5, 0.6, 0.45, 0.9, 0xc8b890, rnd()); // sacks
      break;
    }
    case 'inn': {
      piece(W2 - 1.0, -D2 * 0.2, 0.8, 1.05, Math.min(4, d * 0.5), WOOD2); // the bar
      for (let i = 0; i < 3; i++) barrel(W2 - 0.4, -D2 * 0.2 + (i - 1) * 0.9);
      table(-W2 * 0.35, -D2 * 0.4, 1.4, 1.0, 4); table(-W2 * 0.35, D2 * 0.35, 1.4, 1.0, 4);
      break;
    }
    case 'smithy': {
      piece(0.6, -D2 + 1.2, 0.5, 0.75, 0.9, 0x333333); deco(0.6, 0.85, -D2 + 1.2, 0.35, 0.15, 1.1, 0x444444);
      piece(W2 - 0.45, 0, 0.8, 0.9, Math.min(3, d * 0.5), WOOD2); shelf(-W2 * 0.3, -D2 + 0.3, 2.2, 0);
      break;
    }
    case 'chapel': {
      deco(0, 0.02, 0, 1.2, 0.03, d - 1.5, 0x8a2a2a); // the aisle carpet
      for (let z = D2 - 2.4; z > -D2 + 3.2; z -= 1.6) for (const s of [-1, 1]) piece(s * (W2 / 2 + 0.6), z, W2 - 1.6, 0.5, 0.45, WOOD2);
      piece(0, -D2 + 1.0, 2.0, 1.0, 0.9, 0xd8d0c0);
      for (const s of [-1, 1]) gl(s * 0.7, 1.2, -D2 + 1.0, 0.08, 0.25, 0.08, 0xffe0a0);
      break;
    }
    case 'barracks': {
      for (let i = 0; i < Math.floor((w - 2) / 1.6); i++) { const lx = -W2 + 1 + i * 1.6; if (Math.abs(lx) < 1.2) continue; piece(lx, -D2 + 1.1, 0.95, 0.4, 2.0, WOOD2); deco(lx, 1.4, -D2 + 1.1, 0.95, 0.12, 2.0, WOOD2); deco(lx, 0.45, -D2 + 1.1, 0.9, 0.1, 1.6, 0x5a6a4a); }
      table(0, D2 * 0.2, 1.6, 0.9, 4);
      break;
    }
    case 'barn': case 'mill': {
      for (let i = 0; i < 5; i++) piece(-W2 + 1 + i * 1.3, -D2 + 0.8, 1.1, 0.9, 1.4, type === 'barn' ? 0xd8b85a : 0xc8b890, rnd() * 0.3);
      break;
    }
    default: { // a home (falls through to the clutter below)
      if (poor) {
        bed(W2 - 0.8, -D2 + 1.2, false); if (rnd() < 0.6) bed(W2 - 2.2, -D2 + 1.2, false);
        piece(-W2 * 0.2, -D2 * 0.35, 0.9, 0.7, 0.9, WOOD2); piece(-W2 * 0.2 + 0.8, -D2 * 0.35, 0.4, 0.42, 0.4, WOOD);
        barrel(W2 - 0.5, D2 - 0.6); crate(-W2 + 0.6, D2 - 0.7);
      } else {
        rug(0, -D2 * 0.1, w * 0.35, d * 0.3);
        bed(W2 - 0.9, -D2 + 1.2, false);
        if (rnd() < 0.5) bed(W2 - 2.5, -D2 + 1.2, false);
        table(-W2 * 0.15, -D2 * 0.4, 1.6, 0.9, 4);
        piece(W2 - 0.4, D2 * 0.4, 0.6, 1.9, 1.2, WOOD2); // cupboard
        piece(W2 - 0.9, -D2 + 2.7, 1.0, 0.55, 0.55, 0x7a4a2a); // chest
        shelf(0, -D2 + 0.25, 1.6, 0);
      }
    }
  }
  // a clutter pass: dress the walls with the small things people own, keeping the doorway lane, the
  // middle of the room (where people stand) and the hearth clear
  const free = (x, z, r) => !occ.some(([ox, oz, hx, hz]) => Math.abs(x - ox) < hx + r + 0.15 && Math.abs(z - oz) < hz + r + 0.15)
    && !(Math.abs(x) < 1.3 && z > 0) && Math.hypot(x, z * 1.4) > Math.min(W2, D2) * 0.5 && !(x < -W2 + 1.6 && Math.abs(z - hearthZ) < 1.4);
  const ITEMS = poor ? ['basket', 'sack', 'pot', 'bucket', 'hay', 'crate'] : rich ? ['pot', 'chair', 'vase', 'bench', 'chest'] : ['basket', 'pot', 'bucket', 'bench', 'barrel', 'sack'];
  const n = Math.round((w * d) / (rich ? 9 : 7));
  for (let k = 0, tries = 0; k < n && tries < 60; tries++) {
    const side = Math.floor(rnd() * 4), t = rnd() * 2 - 1;
    const x = side < 2 ? t * (W2 - 0.6) : (side === 2 ? -1 : 1) * (W2 - 0.45), z = side < 2 ? (side ? 1 : -1) * (D2 - 0.45) : t * (D2 - 0.6);
    const it = pick(ITEMS), ry = side < 2 ? 0 : Math.PI / 2;
    const size = { basket: 0.35, sack: 0.35, pot: 0.25, bucket: 0.25, hay: 0.7, crate: 0.45, chair: 0.3, vase: 0.2, bench: 0.6, chest: 0.5, barrel: 0.4 }[it];
    if (!free(x, z, size)) continue;
    k++;
    if (it === 'basket') { piece(x, z, 0.6, 0.4, 0.6, 0xa8844a); deco(x, 0.45, z, 0.5, 0.1, 0.5, pick([0xc04a3a, 0xd8c070, 0x6a8a4a])); }
    else if (it === 'sack') piece(x, z, 0.6, 0.55, 0.5, 0xc8b890, rnd());
    else if (it === 'pot') { piece(x, z, 0.45, 0.5, 0.45, pick([0x9a5a3a, 0x7a6a5a, 0xa87a4a])); }
    else if (it === 'bucket') piece(x, z, 0.4, 0.45, 0.4, 0x6a5a4a);
    else if (it === 'hay') piece(x, z, 1.3, 0.35, 1.0, 0xc8b070, ry);
    else if (it === 'crate') crate(x, z, 0.8);
    else if (it === 'barrel') barrel(x, z);
    else if (it === 'bench') piece(x, z, 1.4, 0.45, 0.45, WOOD2, ry);
    else if (it === 'chair') { piece(x, z, 0.5, 0.5, 0.5, 0x5a3a22, ry); deco(x, 0.95, z, 0.5, 0.9, 0.08, 0x5a3a22, ry); }
    else if (it === 'vase') { piece(x, z, 0.35, 0.7, 0.35, pick([0x2a4a7a, 0xd8d0c0, 0x8a2a2a])); deco(x, 0.85, z, 0.4, 0.3, 0.4, 0x3a6a2a); }
    else if (it === 'chest') piece(x, z, 1.0, 0.55, 0.55, 0x7a4a2a, ry);
  }
  // hangings: a tapestry or a shelf of pots on the back wall, now and then
  if (!poor && rnd() < 0.6) deco(rnd() * W2 - W2 / 2, 2.0, -D2 + 0.04, 1.6, 1.2, 0.05, pick(FABRIC));
}
