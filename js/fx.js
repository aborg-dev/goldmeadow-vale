// Lightweight CPU particle systems (one additive "glow" system, one alpha-blended "smoke" system)
// plus ambient motes around the camera. Everything renders as soft round point sprites.
import * as THREE from 'three';

const VERT = `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
varying float vAlpha; varying vec3 vColor;
uniform float uScale;
#include <fog_pars_vertex>
void main() {
  vAlpha = aAlpha; vColor = aColor;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(0.1, -mvPosition.z);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = `
varying float vAlpha; varying vec3 vColor;
uniform float uSoft;
#include <fog_pars_fragment>
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a = smoothstep(1.0, uSoft, d) * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor, a);
  #include <fog_fragment>
}`;

class System {
  constructor(scene, max, additive) {
    this.max = max; this.n = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3); this.size = new Float32Array(max); this.alpha = new Float32Array(max);
    this.life = new Float32Array(max); this.age = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.posAttr); g.setAttribute('aColor', this.colAttr);
    g.setAttribute('aSize', this.sizeAttr); g.setAttribute('aAlpha', this.alphaAttr);
    g.setDrawRange(0, 0);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 400 }, uSoft: { value: additive ? 0.0 : 0.2 } }]),
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 5 : 4;
    this.geo = g;
    scene.add(this.points);
  }
  spawn(x, y, z, vx, vy, vz, color, size, life, o = {}) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.col[i * 3] = color.r; this.col[i * 3 + 1] = color.g; this.col[i * 3 + 2] = color.b;
    this.s0[i] = size; this.s1[i] = o.endSize ?? size * 0.2; this.a0[i] = o.alpha ?? 1;
    this.life[i] = life; this.age[i] = 0; this.grav[i] = o.gravity ?? 0; this.drag[i] = o.drag ?? 1.5;
    this.size[i] = size; this.alpha[i] = this.a0[i];
  }
  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) { this.kill(i); continue; }
      const k = this.age[i] / this.life[i], dr = Math.max(0, 1 - this.drag[i] * dt);
      this.v[i * 3] *= dr; this.v[i * 3 + 1] = this.v[i * 3 + 1] * dr - this.grav[i] * dt; this.v[i * 3 + 2] *= dr;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * k;
      this.alpha[i] = this.a0[i] * (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85);
      i++;
    }
    this.geo.setDrawRange(0, this.n);
    this.posAttr.needsUpdate = this.colAttr.needsUpdate = this.sizeAttr.needsUpdate = this.alphaAttr.needsUpdate = true;
  }
  kill(i) {
    const j = --this.n;
    if (i === j) return;
    for (const [arr, w] of [[this.p, 3], [this.v, 3], [this.col, 3]]) for (let k = 0; k < w; k++) arr[i * w + k] = arr[j * w + k];
    for (const arr of [this.size, this.alpha, this.life, this.age, this.s0, this.s1, this.a0, this.grav, this.drag]) arr[i] = arr[j];
  }
}

let glow = null, smoke = null, motes = null, moteData = null;
const _c = new THREE.Color(), _c2 = new THREE.Color();
const R = (a = 1) => (Math.random() * 2 - 1) * a;

export function initFx(scene) {
  glow = new System(scene, 4000, true);
  smoke = new System(scene, 1200, false);
  // ambient floating motes (pollen / dust in sunlight) that wrap around the camera
  const N = 260, g = new THREE.BufferGeometry(), pos = new Float32Array(N * 3);
  moteData = [];
  for (let i = 0; i < N; i++) { moteData.push({ x: R(40), y: Math.random() * 14, z: R(40), ph: Math.random() * 100 }); }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  const sizes = new Float32Array(N).map(() => 0.05 + Math.random() * 0.07), alphas = new Float32Array(N).map(() => 0.35 + Math.random() * 0.5);
  const cols = new Float32Array(N * 3); for (let i = 0; i < N; i++) { _c.setHSL(0.13 + Math.random() * 0.05, 0.6, 0.85); cols.set([_c.r, _c.g, _c.b], i * 3); }
  g.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1)); g.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1)); g.setAttribute('aColor', new THREE.BufferAttribute(cols, 3));
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: true, blending: THREE.AdditiveBlending,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 400 }, uSoft: { value: 0.0 } }]) });
  motes = new THREE.Points(g, mat); motes.frustumCulled = false; scene.add(motes);
}

export function setFxScale(pxPerUnit) { for (const s of [glow, smoke]) if (s) s.mat.uniforms.uScale.value = pxPerUnit; if (motes) motes.material.uniforms.uScale.value = pxPerUnit; }

export function updateFx(dt, t, camPos) {
  if (!glow) return;
  glow.update(dt); smoke.update(dt);
  const a = motes.geometry.attributes.position.array;
  for (let i = 0; i < moteData.length; i++) {
    const m = moteData[i];
    m.x += Math.sin(t * 0.3 + m.ph) * dt * 0.6 + dt * 0.25; m.z += Math.cos(t * 0.23 + m.ph * 1.3) * dt * 0.6; m.y += Math.sin(t * 0.5 + m.ph) * dt * 0.25;
    // wrap into a box around the camera
    let dx = m.x - camPos.x, dz = m.z - camPos.z;
    if (dx > 40) m.x -= 80; else if (dx < -40) m.x += 80;
    if (dz > 40) m.z -= 80; else if (dz < -40) m.z += 80;
    if (m.y < camPos.y - 12) m.y += 22; else if (m.y > camPos.y + 10) m.y -= 22;
    a[i * 3] = m.x; a[i * 3 + 1] = m.y; a[i * 3 + 2] = m.z;
  }
  motes.geometry.attributes.position.needsUpdate = true;
}

// ---------- emitters ----------
const col = (c) => (c && c.isColor ? c : _c.set(c));

/** Explosion of sparks. */
export function burst(pos, color, n = 24, o = {}) {
  if (!glow) return;
  const c = col(color).clone(), hot = _c2.copy(c).lerp(new THREE.Color(1, 1, 0.9), 0.5).clone();
  const sp = o.speed ?? 6, y = pos.y + (o.y ?? 1.2);
  for (let i = 0; i < n; i++) {
    const th = Math.random() * Math.PI * 2, ph = Math.acos(R(1)), s = sp * (0.4 + Math.random() * 0.8);
    glow.spawn(pos.x, y, pos.z, Math.sin(ph) * Math.cos(th) * s, Math.cos(ph) * s * 0.7 + (o.up ?? 1.5), Math.sin(ph) * Math.sin(th) * s,
      i % 3 ? c : hot, (o.size ?? 0.35) * (0.6 + Math.random() * 0.8), (o.life ?? 0.6) * (0.6 + Math.random() * 0.7), { gravity: o.gravity ?? 6, drag: 2.5 });
  }
  if (o.flash !== false) glow.spawn(pos.x, y, pos.z, 0, 0, 0, hot, (o.size ?? 0.35) * 7, 0.18, { endSize: (o.size ?? 0.35) * 10, alpha: 0.6 });
}

/** Particle trail behind a projectile, call every frame. */
export function trail(pos, color, size = 0.3) {
  if (!glow) return;
  const c = col(color);
  for (let i = 0; i < 2; i++) glow.spawn(pos.x + R(0.12), pos.y + R(0.12), pos.z + R(0.12), R(0.4), R(0.4) + 0.3, R(0.4), c, size * (0.8 + Math.random() * 0.6), 0.35 + Math.random() * 0.2, { drag: 3 });
}

/** Expanding ring of particles on the ground (nova, thunderclap). */
export function ring(pos, color, radius, n = 70) {
  if (!glow) return;
  const c = col(color).clone();
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2 + R(0.05), s = radius * 2.2 * (0.8 + Math.random() * 0.4);
    glow.spawn(pos.x + Math.cos(a) * 0.6, pos.y + 0.4 + Math.random() * 0.4, pos.z + Math.sin(a) * 0.6, Math.cos(a) * s, 0.5 + Math.random() * 1.2, Math.sin(a) * s, c, 0.5 + Math.random() * 0.3, 0.55, { drag: 3.2 });
  }
}

/** Rising spiral of sparkles (level up, heals). */
export function spiral(pos, color, n = 80, height = 6) {
  if (!glow) return;
  const c = col(color).clone(), w = new THREE.Color(1, 1, 0.92);
  for (let i = 0; i < n; i++) {
    const a = i * 0.45, r = 0.9 + Math.random() * 0.4;
    glow.spawn(pos.x + Math.cos(a) * r, pos.y + (i / n) * 1.5, pos.z + Math.sin(a) * r, -Math.sin(a) * 1.4, height * (0.5 + Math.random() * 0.5), Math.cos(a) * 1.4,
      i % 4 ? c : w, 0.3 + Math.random() * 0.25, 1.1 + Math.random() * 0.6, { drag: 1.2 });
  }
}

/** Swirl of energy around a point (spell casting hands). */
export function channel(pos, color, n = 2) {
  if (!glow) return;
  const c = col(color);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, r = 0.35;
    glow.spawn(pos.x + Math.cos(a) * r, pos.y + R(0.2), pos.z + Math.sin(a) * r, -Math.cos(a) * 0.9, 0.6 + Math.random() * 0.6, -Math.sin(a) * 0.9, c, 0.2 + Math.random() * 0.15, 0.4, { drag: 2 });
  }
}

/** Soft dust puff at the feet (footsteps, landing, corpses hitting the ground). */
export function dust(pos, n = 4, size = 0.6, color = 0xb8a888) {
  if (!smoke) return;
  const c = col(color).clone();
  for (let i = 0; i < n; i++) smoke.spawn(pos.x + R(0.3), pos.y + 0.1, pos.z + R(0.3), R(0.8), 0.4 + Math.random() * 0.5, R(0.8), c, size * (0.7 + Math.random() * 0.6), 0.7 + Math.random() * 0.4, { endSize: size * 2.2, alpha: 0.2, drag: 2.5 });
}

/** One puff of rising smoke (chimneys, campfires). */
export function smokePuff(x, y, z, size = 1.2, color = 0x9a9590, alpha = 0.28) {
  if (!smoke) return;
  smoke.spawn(x + R(0.2), y, z + R(0.2), R(0.25) + 0.25, 1.1 + Math.random() * 0.5, R(0.25), col(color), size, 4 + Math.random() * 2, { endSize: size * 3.5, alpha, drag: 0.3 });
}

/** Embers rising from a fire. */
export function ember(x, y, z) {
  if (!glow) return;
  glow.spawn(x + R(0.35), y, z + R(0.35), R(0.4), 1.6 + Math.random() * 1.5, R(0.4), _c.setRGB(1.6, 0.6, 0.15), 0.12 + Math.random() * 0.1, 1 + Math.random() * 0.8, { drag: 0.8 });
}

/** Fountain water droplet (alpha-blended, falls under gravity). */
const _water = new THREE.Color(0.75, 0.88, 1.0);
export function droplet(x, y, z, vx, vy, vz) {
  if (!smoke) return;
  smoke.spawn(x, y, z, vx, vy, vz, _water, 0.16, 1.1, { endSize: 0.1, alpha: 0.65, gravity: 6, drag: 0.2 });
}
