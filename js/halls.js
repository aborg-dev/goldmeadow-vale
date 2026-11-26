// Buildings with several floors you can climb: the Regent's Keep (a great hall, the Regent's solar,
// the council chamber and armoury, and battlements on the roof) and the Spire of Stars (a spiral
// stair winding up the inside of the tower past a library and an alchemy lab to the observatory).
// Each floor is a group the view hides while you're below it, so you can always see the room you're
// in; the floors, stairs and ramps are registered with the simulation (sim/terrain.js addFloor) so
// you walk on them, and their walls and furniture only block you on their own floor.
import * as THREE from 'three';
import { kit, boxMesh, HOUSE_RECS } from './houses.js';

const STONE = 0xb4ad9c, STONE_D = 0x8f897b, FLAG = 0x8a8478, WOOD = 0x4a3222, WOOD2 = 0x6a4a2e, FLOOR = 0x7a5a3a, RED = 0x8a1a2a, GOLD = 0xd4a017;
const TOP = 1e4; // "no upper limit" for colliders that stop you on every floor above a height
let glowMat = null;

/** Collects boxes, glows and window panes per floor, then turns each floor into a hideable group. */
class Hall {
  constructor(levelYs) { this.L = levelYs.map(y => ({ y, boxes: [], glows: [], panes: [], meshes: [] })); }
  b(k, x, y, z, sx, sy, sz, col, ry = 0, rx = 0, rz = 0) { this.L[k].boxes.push([x, y, z, sx, sy, sz, col, ry, rx, rz]); }
  g(k, x, y, z, sx, sy, sz, col, ry = 0) { this.L[k].glows.push([x, y, z, sx, sy, sz, col, ry]); }
  w(k, x, y, z, sx, sy, sz, ry = 0) { this.L[k].panes.push([x, y, z, sx, sy, sz, 0xffffff, ry]); }
  m(k, mesh) { this.L[k].meshes.push(mesh); }
  /** An extra hideable part that shows once your feet are near height y (a stretch of stair). */
  lvl(y) { this.L.push({ y, boxes: [], glows: [], panes: [], meshes: [] }); return this.L.length - 1; }
  finish(rec) {
    const K = kit();
    glowMat ||= new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.6, 1.6) });
    rec.levels = this.L.map((l, i) => {
      const g = new THREE.Group();
      if (l.boxes.length) g.add(boxMesh(l.boxes));
      if (l.glows.length) g.add(boxMesh(l.glows, glowMat));
      if (l.panes.length) g.add(boxMesh(l.panes, K.glassMat));
      for (const m of l.meshes) g.add(m);
      K.scene.add(g);
      return { y: i === 0 ? -Infinity : l.y, group: g }; // the ground floor never hides
    });
    rec.group = new THREE.Group();
    rec.x += K.OFF.x; rec.z += K.OFF.z;
    HOUSE_RECS.push(rec);
  }
}
const lambert = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });

// =====================================================================================
// The Regent's Keep: 20 x 14, three floors and a roof, stairs alternating east and west
// =====================================================================================
export function buildKeep(kx, kz) {
  const K = kit(), hAt = K.heightAt;
  let y0 = hAt(kx, kz); for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) y0 = Math.max(y0, hAt(kx + sx * 10, kz + sz * 7));
  const yF = y0 + 0.3, LV = [yF, yF + 5, yF + 10, yF + 15];
  const H = new Hall(LV);
  const B = (k, lx, y, lz, ...a) => H.b(k, kx + lx, y, kz + lz, ...a);
  const G = (k, lx, y, lz, ...a) => H.g(k, kx + lx, y, kz + lz, ...a);
  const solid = (k, lx, lz, hw, hd, ry = 0, h = 4) => K.addOBB(kx + lx, kz + lz, hw, hd, ry, LV[k] - (k ? 0.5 : 1.5), LV[k] + h);
  const piece = (k, lx, lz, sx, sy, sz, col, ry = 0, ly = 0, blocks = true) => { B(k, lx, LV[k] + ly + sy / 2, lz, sx, sy, sz, col, ry); if (blocks) solid(k, lx, lz, sx / 2, sz / 2, ry); };
  const light = (k, lx, ly, lz) => K.lights.push({ x: kx + lx, y: LV[k] + ly, z: kz + lz });

  // ---- the ground floor, and the steps up to the door ----
  B(0, 0, yF - 1.0, 0, 18.2, 2.0, 12.2, STONE_D);
  B(0, 0, yF - 0.04, 0, 18, 0.08, 12, FLAG);
  K.addFloor(kx, kz + 0.5, 9.6, 7.0, 0, yF);
  const gy = hAt(kx, kz + 9);
  if (yF - gy > 0.2) {
    const L = Math.max(1.6, (yF - gy) / 0.55), n = Math.ceil((yF - gy) / 0.3);
    K.addFloor(kx, kz + 7 + L / 2, L / 2, 1.9, -Math.PI / 2, (yF + gy) / 2, -(yF - gy) / L);
    for (let i = 0; i < n; i++) { const top = yF - i * (yF - gy) / n; B(0, 0, (top + gy - 0.6) / 2, 7 + (i + 0.5) * L / n, 3.8, top - gy + 0.6, L / n + 0.02, STONE_D); }
  }

  // ---- outer walls, a band per floor, with windows ----
  const bands = [[yF - 1.4, LV[1]], [LV[1], LV[2]], [LV[2], LV[3]]];
  bands.forEach(([b0, b1], k) => {
    const h = b1 - b0, m = (b0 + b1) / 2;
    B(k, 0, m, -6.5, 20, h, 1, STONE);
    B(k, -9.5, m, 0, 1, h, 12, STONE); B(k, 9.5, m, 0, 1, h, 12, STONE);
    if (k === 0) {
      B(0, -5.8, m, 6.5, 8.4, h, 1, STONE); B(0, 5.8, m, 6.5, 8.4, h, 1, STONE);
      B(0, 0, (yF + 4 + b1) / 2, 6.5, 3.2, b1 - yF - 4, 1, STONE);
      B(0, 0, yF + 4.1, 7.05, 3.8, 0.35, 0.2, STONE_D);
      for (const s of [-1, 1]) { B(0, s * 1.75, yF + 2, 7.05, 0.3, 4.2, 0.2, STONE_D); B(0, s * 2.45, yF + 2, 5.9, 1.6, 4.0, 0.15, 0x3a2414); } // door frame, and the doors standing open
    } else B(k, 0, m, 6.5, 20, h, 1, STONE);
    B(k, 0, b1 - 0.15, 6.95, 20.2, 0.3, 0.12, STONE_D); B(k, 0, b1 - 0.15, -6.95, 20.2, 0.3, 0.12, STONE_D);
    const wy = (k ? b0 : yF) + 2.7;
    for (const x of [-6.5, -3.5, 3.5, 6.5]) { H.w(k, kx + x, wy, kz - 6.5, 0.9, 2.0, 1.08); H.w(k, kx + x, wy, kz + 6.5, 0.9, 2.0, 1.08); }
    for (const z of [-2.5, 2.5]) { H.w(k, kx - 9.5, wy, kz + z, 1.08, 2.0, 0.9); H.w(k, kx + 9.5, wy, kz + z, 1.08, 2.0, 0.9); }
  });
  K.addOBB(kx, kz - 6.5, 10, 0.5, 0); K.addOBB(kx - 9.5, kz, 0.5, 7, 0); K.addOBB(kx + 9.5, kz, 0.5, 7, 0);
  K.addOBB(kx - 5.8, kz + 6.5, 4.2, 0.5, 0); K.addOBB(kx + 5.8, kz + 6.5, 4.2, 0.5, 0); K.addOBB(kx, kz + 6.5, 1.6, 0.5, 0, yF + 3.4, TOP);
  K.footprints.push([kx + K.OFF.x, kz + K.OFF.z, 20, 14, 0]);

  // ---- floors (with stairwells) and stairs ----
  const slab = (k, rects, col) => rects.forEach(([cx, cz, hw, hd]) => { B(k, cx, LV[k] - 0.25, cz, hw * 2, 0.5, hd * 2, col); K.addFloor(kx + cx, kz + cz, hw, hd, 0, LV[k]); });
  slab(1, [[-1, 0, 8, 6], [8, -4.7, 1, 1.3], [8, 4.8, 1, 1.2]], FLOOR);
  slab(2, [[1, 0, 8, 6], [-8, 4.7, 1, 1.3], [-8, -4.8, 1, 1.2]], FLOOR);
  slab(3, [[-1, 0, 8, 6], [8, -4.7, 1, 1.3], [8, 4.8, 1, 1.2]], 0x9a958a);
  const stair = (k, x0, x1, zBot, zTop, yb, yt, railX) => {
    const n = 14, len = Math.abs(zTop - zBot), dir = Math.sign(zTop - zBot), rise = (yt - yb) / n, run = len / n, cx = (x0 + x1) / 2, hw = (x1 - x0) / 2;
    for (let i = 0; i < n; i++) {
      const zc = zBot + dir * (i + 0.5) * run, top = yb + (i + 1) * rise;
      B(k, cx, (yb + top) / 2, zc, x1 - x0, top - yb, run + 0.02, STONE);
      B(k, cx, top + 0.02, zc + dir * run * 0.4, x1 - x0 + 0.04, 0.06, 0.12, STONE_D); // the nosing
      K.addOBB(kx + cx, kz + zc, hw, run / 2, 0, yb - 1, top - 0.8);           // its side, from below
      K.addOBB(kx + railX, kz + zc, 0.08, run / 2 + 0.02, 0, top - 0.5, top + 1.2); // the handrail
      if (i % 3 === 1) B(k, railX, top + 0.5, zc, 0.1, 1.0, 0.1, WOOD);
    }
    K.addFloor(kx + cx, kz + (zBot + zTop) / 2, len / 2, hw, dir < 0 ? Math.PI / 2 : -Math.PI / 2, (yb + yt) / 2, (yt - yb) / len);
    const ang = Math.atan2(yt - yb, len);
    B(k, railX, (yb + yt) / 2 + 1.0, (zBot + zTop) / 2, 0.12, 0.1, Math.hypot(len, yt - yb), WOOD2, 0, dir * ang);
  };
  stair(0, 7.2, 9.0, 3.4, -3.4, LV[0], LV[1], 7.12);
  stair(1, -9.0, -7.2, -3.4, 3.4, LV[1], LV[2], -7.12);
  stair(2, 7.2, 9.0, 3.4, -3.4, LV[2], LV[3], 7.12);
  // balustrades round the stairwells
  const balustrade = (k, x0, z0, x1, z1) => {
    const L = Math.hypot(x1 - x0, z1 - z0), ry = Math.atan2(x1 - x0, z1 - z0) + Math.PI / 2;
    B(k, (x0 + x1) / 2, LV[k] + 0.95, (z0 + z1) / 2, L, 0.12, 0.14, WOOD2, ry);
    for (let t = 0; t <= L; t += 0.7) B(k, x0 + (x1 - x0) * t / L, LV[k] + 0.45, z0 + (z1 - z0) * t / L, 0.08, 0.9, 0.08, WOOD);
    K.addOBB(kx + (x0 + x1) / 2, kz + (z0 + z1) / 2, L / 2, 0.08, ry, LV[k] - 0.3, LV[k] + 2);
  };
  for (const k of [1, 3]) { balustrade(k, 7.0, -3.0, 7.0, 3.6); balustrade(k, 7.0, 3.6, 9.0, 3.6); }
  balustrade(2, -7.0, -3.6, -7.0, 3.0); balustrade(2, -9.0, -3.6, -7.0, -3.6);

  // ---- the great hall: the Regent's throne, two long tables, a hearth ----
  B(0, 0, yF + 0.02, 1, 2.2, 0.04, 10, RED);
  B(0, 0, yF + 0.2, -5, 6.4, 0.4, 2.0, STONE_D); K.addFloor(kx, kz - 5, 3.2, 1.0, 0, yF + 0.4);
  piece(0, 0, -5.4, 1.5, 0.6, 1.0, 0x5a2a1a, 0, 0.4); B(0, 0, yF + 1.95, -5.85, 1.5, 2.4, 0.25, 0x5a2a1a); B(0, 0, yF + 3.2, -5.85, 1.7, 0.3, 0.3, GOLD); B(0, 0, yF + 1.05, -5.35, 1.2, 0.1, 0.8, RED);
  for (const s of [-1, 1]) {
    B(0, s * 2.6, yF + 3.4, -5.94, 1.3, 3.4, 0.06, RED); B(0, s * 2.6, yF + 4.6, -5.92, 1.3, 0.25, 0.06, GOLD);
    piece(0, s * 2.2, -4.5, 0.3, 1.1, 0.3, 0x333333, 0, 0.4); B(0, s * 2.2, yF + 1.6, -4.5, 0.7, 0.25, 0.7, 0x333333); G(0, s * 2.2, yF + 1.85, -4.5, 0.45, 0.3, 0.45, 0xff9a3a); light(0, s * 2.2, 2.2, -4.5);
    for (const z of [-1.5, 3.0]) piece(0, s * 2.4, z, 0.9, 5, 0.9, STONE_D);
    // long tables and benches, with dinner on them
    piece(0, s * 4.5, 0.3, 1.2, 0.85, 5.0, WOOD2);
    for (const b of [-1, 1]) piece(0, s * 4.5 + b * 1.0, 0.3, 0.4, 0.45, 4.8, WOOD);
    for (let i = 0; i < 5; i++) B(0, s * 4.5 + (i % 2 ? 0.25 : -0.25), yF + 0.92, -1.7 + i * 1.0, 0.3, 0.1, 0.3, [0xd8d0c0, 0xa0522d, 0xc8913a, 0xc8a060][i % 4]);
    piece(0, s * 3.2, 5.3, 0.8, 2.0, 0.6, 0x8a8a92); B(0, s * 3.2, yF + 2.25, 5.3, 0.5, 0.5, 0.5, 0x9a9aa2); // suits of armour by the door
  }
  // the hearth on the west wall
  piece(0, -8.55, 0, 0.9, 2.8, 3.2, STONE_D); B(0, -8.1, yF + 0.6, 0, 0.12, 1.2, 1.8, 0x1a1a1a); G(0, -8.05, yF + 0.45, 0, 0.1, 0.5, 1.4, 0xff7a2a); B(0, -8.3, yF + 2.9, 0, 1.4, 0.2, 3.6, STONE);
  light(0, -7.4, 1.5, 0);

  // ---- the solar: the Regent's own rooms ----
  B(1, 0, LV[1] + 0.02, 0.5, 5, 0.04, 4, 0x2a4a7a);
  const bx = -3.6;
  piece(1, bx, -4.6, 2.2, 0.6, 2.8, 0x5a3a22); B(1, bx, LV[1] + 0.68, -4.4, 2.0, 0.12, 2.4, 0xe8e0d0); B(1, bx, LV[1] + 0.75, -3.5, 2.0, 0.08, 0.6, RED);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B(1, bx + sx * 1.05, LV[1] + 1.4, -4.6 + sz * 1.35, 0.12, 2.8, 0.12, WOOD);
  B(1, bx, LV[1] + 2.85, -4.6, 2.3, 0.1, 2.9, RED);
  piece(1, 0.1, -5.55, 1.6, 2.2, 0.7, WOOD);
  piece(1, 2.5, -5.55, 2.4, 2.4, 0.8, STONE_D); B(1, 2.5, LV[1] + 0.5, -5.12, 1.6, 0.9, 0.06, 0x1a1a1a); G(1, 2.5, LV[1] + 0.35, -5.08, 1.2, 0.4, 0.06, 0xff7a2a); light(1, 2.5, 1.2, -4.4);
  for (const x of [1.4, 3.6]) { piece(1, x, -3.6, 0.8, 0.5, 0.8, RED); B(1, x, LV[1] + 0.9, -3.95, 0.8, 0.8, 0.15, RED); }
  piece(1, 4.6, 1.5, 1.8, 0.8, 1.0, WOOD2); B(1, 4.6, LV[1] + 0.82, 1.5, 1.2, 0.02, 0.8, 0xe8dcb0); piece(1, 4.6, 2.5, 0.5, 0.5, 0.5, WOOD); G(1, 5.2, LV[1] + 0.95, 1.2, 0.08, 0.15, 0.08, 0xffd27a);
  piece(1, -2, 5.6, 6, 2.0, 0.5, WOOD2);
  for (let i = 0; i < 14; i++) B(1, -4.7 + i * 0.4, LV[1] + 0.5 + (i % 3) * 0.6, 5.42, 0.22, 0.3, 0.2, [0x7a2a2a, 0x2a3a6a, 0x3a5a3a, 0x6a5a2a][i % 4]);

  // ---- the council chamber and armoury ----
  { const t = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.12, 16), lambert(WOOD2)); t.position.set(kx + 0.5, LV[2] + 0.85, kz - 0.5); t.castShadow = t.receiveShadow = true; H.m(2, t); }
  piece(2, 0.5, -0.5, 0.5, 0.8, 0.5, WOOD); solid(2, 0.5, -0.5, 1.4, 1.4);
  B(2, 0.5, LV[2] + 0.92, -0.5, 2.2, 0.02, 1.6, 0xe8dcb0); G(2, 0.9, LV[2] + 0.94, -0.7, 0.3, 0.02, 0.3, 0xd84a3a);
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; piece(2, 0.5 + Math.cos(a) * 2.6, -0.5 + Math.sin(a) * 2.6, 0.55, 0.5, 0.55, 0x5a3a22, -a); }
  for (let i = 0; i < 4; i++) { const x = -4.5 + i * 2.6; piece(2, x, -5.6, 2.0, 0.2, 0.5, WOOD); for (let j = 0; j < 3; j++) B(2, x - 0.6 + j * 0.6, LV[2] + 1.2, -5.7, 0.1, 1.9, 0.04, 0x9aa0a8); B(2, x, LV[2] + 1.9, -5.65, 2.0, 0.1, 0.3, WOOD); }
  for (const x of [-3, 0, 3]) { piece(2, x, 5.3, 0.8, 2.0, 0.6, 0x8a8a92); B(2, x, LV[2] + 2.25, 5.3, 0.5, 0.5, 0.5, 0x9a9aa2); }
  for (const s of [-1, 1]) B(2, s * 9.0 - s * 0.06, LV[2] + 2.6, 4.2, 0.06, 2.6, 1.2, RED);
  light(2, 0.5, 2.6, -0.5);

  // ---- the roof: battlements, braziers, and the great tower ----
  const pr = LV[3];
  for (const s of [-1, 1]) { B(3, 0, pr + 0.6, s * 6.6, 20.4, 1.2, 0.8, STONE); B(3, s * 9.6, pr + 0.6, 0, 0.8, 1.2, 14.4, STONE); }
  for (let i = 0; i < 12; i++) for (const s of [-1, 1]) B(3, -9.4 + i * 1.71, pr + 1.65, s * 6.6, 0.85, 0.9, 0.85, STONE);
  for (let i = 0; i < 8; i++) for (const s of [-1, 1]) B(3, s * 9.6, pr + 1.65, -6.1 + i * 1.74, 0.85, 0.9, 0.85, STONE);
  B(3, 0, pr + 5.5, -1, 8, 11, 8, 0xc0b8a6); B(3, 0, pr + 1.4, 3.02, 1.6, 2.6, 0.1, 0x3a2414);
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) { B(3, -3 + i * 2, pr + 11.5, -1 + s * 4, 0.8, 0.9, 0.8, 0xc0b8a6); B(3, s * 4, pr + 11.5, -4 + i * 2, 0.8, 0.9, 0.8, 0xc0b8a6); }
  K.addOBB(kx, kz - 1, 4, 4, 0, pr - 0.6, TOP);
  { const r = new THREE.Mesh(new THREE.ConeGeometry(5.2, 8, 4), lambert(0x3a4a5a)); r.position.set(kx, pr + 15, kz - 1); r.rotation.y = Math.PI / 4; r.castShadow = true; H.m(3, r); }
  B(3, 0, pr + 21, -1, 0.15, 4, 0.15, 0x333333); B(3, 0.8, pr + 22.3, -1, 1.5, 1.0, 0.05, RED);
  for (const [x, z] of [[-7.5, 4.8], [-7.5, -4.8], [5.6, 5.5]]) { piece(3, x, z, 0.35, 1.0, 0.35, 0x333333); B(3, x, pr + 1.1, z, 0.8, 0.25, 0.8, 0x333333); G(3, x, pr + 1.35, z, 0.5, 0.35, 0.5, 0xff9a3a); light(3, x, 1.8, z); }
  for (const s of [-1, 1]) solid(3, s * 9.6, 0, 0.4, 7.2, 0, 3);
  H.finish({ x: kx, z: kz, c: 1, s: 0, hw: 9.5, hd: 6.5, type: 'keep', wealth: 'rich', y: yF, top: pr + 12 });
  return yF;
}

// =====================================================================================
// The Spire of Stars: a round tower with a spiral stair up the inside of its wall
// =====================================================================================
export function buildSpire(tx, tz) {
  const K = kit(), hAt = K.heightAt;
  const R = 6.5, T = 0.7, RI = 5.8, RC = 6.15, RD = 3.9, RM = (RD + RI) / 2;
  let y0 = hAt(tx, tz); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; y0 = Math.max(y0, hAt(tx + Math.cos(a) * R, tz + Math.sin(a) * R)); }
  const yF = y0 + 0.3, RISE = 7, LV = [yF, yF + RISE, yF + 2 * RISE, yF + 3 * RISE], top = yF + 29;
  const H = new Hall([...LV, top - 2]);
  const at = (r, a) => [tx + Math.cos(a) * r, tz + Math.sin(a) * r];
  const tang = (a) => -a - Math.PI / 2; // rotation that lays a box's local x along the circle
  const WALL = 0x9a94b0, TRIM = 0x7a7494, ROOF = 0x2a2a6a, ARC = 0xb89aff;
  const light = (k, x, ly, z) => K.lights.push({ x, y: LV[k] + ly, z });
  const solid = (k, x, z, hw, hd, ry = 0) => K.addOBB(x, z, hw, hd, ry, LV[k] - (k ? 0.5 : 1.5), LV[k] + 4);

  // ---- the wall: a ring of stones per floor, with the door to the east ----
  const NS = 28, da = Math.PI * 2 / NS, segW = 2 * RC * Math.sin(da / 2) * 1.08;
  const bands = [[yF - 1.4, LV[1]], [LV[1], LV[2]], [LV[2], LV[3]], [LV[3], top]];
  for (let i = 0; i < NS; i++) {
    const a = i * da, [x, z] = at(RC, a), ry = tang(a);
    bands.forEach(([b0, b1], k) => {
      if (k === 0 && i === 0) { const [fx, fz] = at(RC + 0.38, a); H.b(0, x, (yF + 3.2 + b1) / 2, z, segW, b1 - yF - 3.2, T, WALL, ry); H.b(0, fx, yF + 3.3, fz, 0.3, 0.25, segW + 0.3, TRIM, 0); return; }
      H.b(k, x, (b0 + b1) / 2, z, segW, b1 - b0, T, WALL, ry);
      H.b(k, x, b1 - 0.2, z, segW, 0.4, T + 0.3, TRIM, ry); // a string course
      if ((i + k * 2) % 5 === 2) { const wy = (k ? b0 : yF) + 2.8, [ox, oz] = at(R + 0.02, a); H.w(k, x, wy, z, 0.85, 1.9, T + 0.08, ry); H.g(k, ox, wy + 1.15, oz, 0.4, 0.4, 0.15, ARC, ry); }
    });
    if (i === 0) K.addOBB(x, z, segW / 2, T / 2 + 0.05, ry, yF + 3.0, TOP);
    else K.addOBB(x, z, segW / 2, T / 2 + 0.05, ry);
  }
  // crenels and the roof
  for (let i = 0; i < NS; i += 2) { const a = (i + 0.5) * da, [x, z] = at(RC, a); H.b(4, x, top + 0.45, z, segW * 0.9, 0.9, T + 0.1, WALL, tang(a)); }
  { const c = new THREE.Mesh(new THREE.ConeGeometry(R + 0.9, 12, 14), lambert(ROOF)); c.position.set(tx, top + 6.9, tz); c.castShadow = true; H.m(4, c); }
  H.b(4, tx, top + 13.6, tz, 0.15, 1.6, 0.15, 0x333333);
  // the doorstep (and steps down to the street, if the tower stands high)
  const gy = hAt(tx + R + 1.4, tz);
  K.addFloorDisc(tx, tz, RI + 0.6, yF);
  { const g = new THREE.Mesh(new THREE.CylinderGeometry(RI + 0.05, RI + 0.05, 0.3, 28), lambert(FLAG)); g.position.set(tx, yF - 0.15, tz); g.receiveShadow = true; H.m(0, g); }
  if (yF - gy > 0.2) {
    const L = Math.max(1.6, (yF - gy) / 0.55), n = Math.ceil((yF - gy) / 0.3);
    K.addFloor(tx + R + L / 2, tz, L / 2, 1.0, 0, (yF + gy) / 2, -(yF - gy) / L);
    for (let i = 0; i < n; i++) { const t2 = yF - i * (yF - gy) / n; H.b(0, tx + R + (i + 0.5) * L / n, (t2 + gy - 0.6) / 2, tz, L / n + 0.02, t2 - gy + 0.6, 2.0, TRIM); }
  }

  // ---- the spiral stair: one turn per floor, from the door round to the observatory ----
  const a0 = 0.45, N = 40, Lp = 2 * Math.PI * RM / N, kSlope = RISE / (2 * Math.PI * RM);
  // drawn a quarter turn at a time, each appearing as you climb near it, so the flight above a floor
  // doesn't hide the room
  const quarter = []; for (let q = 0; q < 12; q++) quarter.push(H.lvl(yF + q * RISE / 4 - 1.0));
  for (let j = 0; j < N * 3; j++) {
    const lev = quarter[Math.floor(j / (N / 4))], ac = a0 + (j + 0.5) / N * Math.PI * 2, yc = yF + (j + 0.5) / N * RISE, ry = tang(ac), [x, z] = at(RM, ac);
    K.addFloor(x, z, Lp / 2 + 0.08, (RI - RD) / 2, ry, yc, kSlope);
    H.b(lev, x, yc - 0.12, z, Lp + 0.05, 0.35, RI - RD, j % 2 ? TRIM : WALL, ry);
    K.addOBB(x, z, Lp / 2 + 0.05, (RI - RD) / 2, ry, yc - 2.4, yc - 0.55);             // don't walk into its underside
    const up = yc - LV[Math.floor(j / N)];
    if (up > 1.2 && up < RISE - 1.2) {                                                 // a low wall on the inner edge
      const [rx, rz] = at(RD + 0.08, ac);
      H.b(lev, rx, yc + 0.5, rz, Lp * RD / RM + 0.06, 0.9, 0.16, TRIM, ry);
      K.addOBB(...at(RD - 0.05, ac), Lp * RD / RM / 2 + 0.05, 0.1, ry, yc - 0.4, yc + 1.4);
    }
  }
  // the floors: discs in the middle (railed, except where the stair comes and goes), and the top floor right across
  const disc = (k, r) => { const d = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.4, 24), lambert(FLOOR)); d.position.set(tx, LV[k] - 0.2, tz); d.castShadow = d.receiveShadow = true; H.m(k, d); K.addFloorDisc(tx, tz, r, LV[k]); };
  for (const k of [1, 2, 3]) disc(k, RD);
  for (const k of [1, 2]) for (let i = 0; i < 30; i++) {
    const a = (i + 0.5) / 30 * Math.PI * 2, off = Math.abs(Math.atan2(Math.sin(a - a0), Math.cos(a - a0)));
    if (off < 0.5) continue;
    const [x, z] = at(RD - 0.05, a), ry = tang(a), L = 2 * Math.PI * RD / 30;
    H.b(k, x, LV[k] + 0.95, z, L + 0.04, 0.12, 0.16, WOOD2, ry); H.b(k, x, LV[k] + 0.45, z, 0.08, 0.9, 0.08, WOOD, ry);
    K.addOBB(x, z, L / 2 + 0.05, 0.1, ry, LV[k] - 0.3, LV[k] + 1.5);
  }
  for (let i = 0; i < N; i++) {
    const ac = a0 + (i + 0.5) / N * Math.PI * 2, [x, z] = at(RM, ac), ry = tang(ac);
    if (i >= N - 11) { // the stairhead: railed on the inside
      const [rx, rz] = at(RD - 0.05, ac);
      H.b(3, rx, LV[3] + 0.95, rz, Lp * RD / RM + 0.05, 0.12, 0.16, WOOD2, ry); if (i % 2) H.b(3, rx, LV[3] + 0.45, rz, 0.08, 0.9, 0.08, WOOD, ry);
      K.addOBB(rx, rz, Lp * RD / RM / 2 + 0.05, 0.1, ry, LV[3] - 0.3, LV[3] + 1.5);
      continue;
    }
    H.b(3, x, LV[3] - 0.2, z, Lp + 0.12, 0.4, RI - RD, FLOOR, ry);
    K.addFloor(x, z, Lp / 2 + 0.08, (RI - RD) / 2, ry, LV[3]);
  }

  // ---- the hall: a circle of runes and a crystal on its plinth (Archmage Quill stands here) ----
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, [x, z] = at(2.1, a); H.g(0, x, yF + 0.02, z, 0.6, 0.02, 0.12, ARC, tang(a)); }
  H.b(0, tx, yF + 0.5, tz, 0.7, 1.0, 0.7, TRIM); solid(0, tx, tz, 0.4, 0.4); H.g(0, tx, yF + 1.6, tz, 0.4, 0.6, 0.4, 0x9a7aff, 0.7);
  light(0, tx, 2.2, tz);
  { const [x, z] = at(3.0, Math.PI * 0.85); H.b(0, x, yF + 0.6, z, 0.5, 1.2, 0.5, WOOD2, 0.3); H.b(0, x, yF + 1.25, z, 0.8, 0.1, 0.6, WOOD2, 0.3); solid(0, x, z, 0.35, 0.35); }
  // ---- the library ----
  for (let i = 0; i < 5; i++) {
    const a = a0 + 1.25 + i * 0.95, [x, z] = at(RD - 0.55, a), ry = tang(a);
    H.b(1, x, LV[1] + 1.0, z, 1.6, 2.0, 0.45, WOOD2, ry); solid(1, x, z, 0.8, 0.25, ry);
    for (let r = 0; r < 3; r++) for (let b = 0; b < 4; b++) { const [bx, bz] = at(RD - 0.78, a + (b - 1.5) * 0.09); H.b(1, bx, LV[1] + 0.45 + r * 0.6, bz, 0.22, 0.3, 0.1, [0x7a2a2a, 0x2a3a6a, 0x3a5a3a, 0x6a5a2a, 0x4a2a6a][(i + r + b) % 5], ry); }
  }
  H.b(1, tx, LV[1] + 0.8, tz, 1.6, 0.1, 0.9, WOOD2); H.b(1, tx, LV[1] + 0.4, tz, 0.3, 0.8, 0.3, WOOD); solid(1, tx, tz, 0.8, 0.45);
  H.b(1, tx + 0.3, LV[1] + 0.87, tz, 0.6, 0.04, 0.45, 0xe8dcb0); H.g(1, tx - 0.55, LV[1] + 0.95, tz + 0.2, 0.07, 0.15, 0.07, 0xffd27a); light(1, tx, 2, tz);
  // ---- the alchemy lab ----
  { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.45, 0.8, 10), lambert(0x2a2a2a)); c.position.set(tx + 1.2, LV[2] + 0.4, tz + 1.0); c.castShadow = true; H.m(2, c); solid(2, tx + 1.2, tz + 1.0, 0.6, 0.6); }
  H.g(2, tx + 1.2, LV[2] + 0.81, tz + 1.0, 0.8, 0.02, 0.8, 0x5aff7a); light(2, tx + 1.2, 1.4, tz + 1.0);
  for (const a of [a0 + 2.6, a0 + 4.0]) {
    const [x, z] = at(RD - 0.7, a), ry = tang(a);
    H.b(2, x, LV[2] + 0.45, z, 2.0, 0.9, 0.7, WOOD2, ry); solid(2, x, z, 1.0, 0.35, ry);
    for (let i = 0; i < 5; i++) { const [vx, vz] = at(RD - 0.7, a + (i - 2) * 0.1); H.g(2, vx, LV[2] + 1.05, vz, 0.12, 0.25, 0.12, [0xe03030, 0x3a7aff, 0x6ac060, 0xd8b44a, 0xb89aff][i], ry); }
  }
  // ---- the observatory ----
  { const [x, z] = at(2.2, a0 + 3.4); H.b(3, x, LV[3] + 0.6, z, 0.2, 1.2, 0.2, WOOD); H.b(3, x, LV[3] + 1.5, z, 0.35, 0.35, 2.6, 0xb08a3a, 0.6, 0.55); solid(3, x, z, 0.5, 0.5); }
  H.b(3, tx - 1.4, LV[3] + 0.5, tz - 0.8, 0.5, 1.0, 0.5, TRIM); solid(3, tx - 1.4, tz - 0.8, 0.35, 0.35); H.g(3, tx - 1.4, LV[3] + 1.35, tz - 0.8, 0.55, 0.55, 0.55, 0x6ab0ff, 0.6);
  for (let i = 0; i < 24; i++) { const a = i * 2.39996, r = 0.3 + Math.sqrt(i / 24) * 1.5; H.g(3, tx + 0.8 + Math.cos(a) * r, LV[3] + 0.02, tz + 0.8 + Math.sin(a) * r, 0.1, 0.02, 0.1, i % 5 ? 0xe8e8ff : 0xffd27a); }
  light(3, tx, 2.5, tz);

  K.footprints.push([tx + K.OFF.x, tz + K.OFF.z, R * 2, R * 2, 0]);
  H.finish({ x: tx, z: tz, r: RI, type: 'spire', wealth: 'rich', y: yF, top: top + 12 });
  return yF;
}
