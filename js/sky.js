// Day/night cycle, weather (overcast, rain, thunderstorms), sky dome with sun/moon/stars, drifting
// clouds, rain streaks, lightning, and the night-time light pool. Produces an "env" that drives the
// lights, the post-processing fog and god rays, the water, and the audio.
import * as THREE from 'three';
import { world } from './world.js';
import { sfx } from './audio.js';

import { G, DAY_LENGTH } from './sim/game.js';
export { DAY_LENGTH };
const C = (h) => new THREE.Color(h);
// palettes keyed by sun elevation
const KEYS = [
  { e: -0.35, zen: C(0x050b1c), hor: C(0x1a2640), fog: C(0x1e2c44), sun: C(0x9ab0e8), sunI: 0.95, hemS: C(0x4a5e8a), hemG: C(0x141c26), hemI: 1.35, cloud: C(0x22283a), exp: 1.65 },
  { e: -0.12, zen: C(0x0c1834), hor: C(0x40405e), fog: C(0x363a52), sun: C(0x9ab0e8), sunI: 0.6, hemS: C(0x4a5480), hemG: C(0x141820), hemI: 1.2, cloud: C(0x40405a), exp: 1.45 },
  { e: 0.0, zen: C(0x2a3e6a), hor: C(0xd88a5a), fog: C(0x9a7a6a), sun: C(0xff8a4a), sunI: 1.2, hemS: C(0x8a8aa0), hemG: C(0x3a3020), hemI: 1.0, cloud: C(0xe8a080), exp: 1.05 },
  { e: 0.12, zen: C(0x3a64a0), hor: C(0xe8b890), fog: C(0xb0a090), sun: C(0xffb070), sunI: 2.4, hemS: C(0xa8b8d0), hemG: C(0x4a4a2a), hemI: 1.35, cloud: C(0xf8d8c0), exp: 0.98 },
  { e: 0.35, zen: C(0x3c6eb0), hor: C(0xa8c0d4), fog: C(0x9fb2bf), sun: C(0xfff0d8), sunI: 3.1, hemS: C(0xbcd0e8), hemG: C(0x4c5a30), hemI: 1.6, cloud: C(0xffffff), exp: 0.94 },
  { e: 1.0, zen: C(0x3a6cb0), hor: C(0xa4bed4), fog: C(0x9ab0c0), sun: C(0xfff4e4), sunI: 3.2, hemS: C(0xc0d4ec), hemG: C(0x4c5a30), hemI: 1.65, cloud: C(0xffffff), exp: 0.94 },
];
const GREY = { zen: C(0x5a6470), hor: C(0x8a9298), fog: C(0x7c868c), cloud: C(0x8a9098) };

export const env = {
  time: 0.3, sunDir: new THREE.Vector3(), moonDir: new THREE.Vector3(), lightDir: new THREE.Vector3(), sunColor: new THREE.Color(), fogColor: new THREE.Color(),
  zenith: new THREE.Color(), horizon: new THREE.Color(), night: 0, cloud: 0, rain: 0, exposure: 1, fogDensity: 0.012, fogFalloff: 0.045, sunUp: 1,
};
let skyMesh, skyMat, clouds, cloudMat, rain, rainGeo, sunLight, hemiLight, rendererRef, flash = 0, nextBolt = 0;
const weather = { cloud: 0, rain: 0, tCloud: 0, tRain: 0, next: 240 };
const lightPool = [];

export function initSky(scene, renderer, sun, hemi) {
  sunLight = sun; hemiLight = hemi; rendererRef = renderer;
  try { const t = parseFloat(sessionStorage.getItem('goldmeadow_time')); if (t >= 0 && t < 1) G.dayTime = t; } catch (e) { /* ignore */ }
  skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uSun: { value: env.sunDir }, uMoon: { value: env.moonDir }, uZen: { value: env.zenith }, uHor: { value: env.horizon }, uSunCol: { value: env.sunColor },
      uNight: { value: 0 }, uCloud: { value: 0 }, uTime: { value: 0 },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 uSun, uMoon, uZen, uHor, uSunCol; uniform float uNight, uCloud, uTime; varying vec3 vP;
      float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main(){
        vec3 d = normalize(vP);
        float h = d.y;
        vec3 c = mix(uHor, uZen, smoothstep(-0.05, 0.55, h));
        c = mix(c, uHor * 0.55, smoothstep(0.0, -0.3, h));                       // below the horizon
        float sd = max(dot(d, uSun), 0.0);
        c += uSunCol * (pow(sd, 6.0) * 0.28 + pow(sd, 64.0) * 0.6) * (1.0 - uCloud * 0.7);
        c += uSunCol * 6.0 * smoothstep(0.99955, 0.9998, sd) * (1.0 - uCloud);    // sun disc
        float md = max(dot(d, uMoon), 0.0);
        c += vec3(0.85, 0.9, 1.0) * (smoothstep(0.99935, 0.9996, md) * 2.4 + pow(md, 40.0) * 0.12) * uNight * (1.0 - uCloud * 0.8);
        // stars
        vec3 sp = d * 160.0, cell = floor(sp);
        float r = h31(cell);
        if (r > 0.985 && h > 0.0) {
          vec3 f = fract(sp) - 0.5; float tw = 0.6 + 0.4 * sin(uTime * (2.0 + r * 5.0) + r * 40.0);
          c += vec3(0.9, 0.95, 1.0) * smoothstep(0.12, 0.0, length(f)) * uNight * tw * (1.0 - uCloud) * smoothstep(0.0, 0.2, h) * 1.6;
        }
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  skyMesh = new THREE.Mesh(new THREE.SphereGeometry(700, 32, 16), skyMat); skyMesh.renderOrder = -1; skyMesh.frustumCulled = false;
  scene.add(skyMesh);
  // clouds: lumpy flat-shaded puffs, lit by the sun's colour
  cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x404850, transparent: true, opacity: 0.92, fog: false, flatShading: true, depthWrite: false });
  clouds = new THREE.Group();
  for (let i = 0; i < 34; i++) {
    const c = new THREE.Group();
    const n = 4 + Math.floor(Math.random() * 4);
    for (let k = 0; k < n; k++) {
      const s = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), cloudMat);
      s.scale.set(12 + Math.random() * 12, 4 + Math.random() * 3, 9 + Math.random() * 7);
      s.position.set(k * 10 - n * 5, Math.random() * 4, (Math.random() - 0.5) * 12);
      c.add(s);
    }
    const a = Math.random() * Math.PI * 2, r = 80 + Math.random() * 380;
    c.position.set(Math.cos(a) * r, 120 + Math.random() * 50, Math.sin(a) * r);
    c.userData.overcast = i >= 18; // these only show when the sky closes in
    clouds.add(c);
  }
  scene.add(clouds);
  // rain streaks around the camera
  const N = 2200, pos = new Float32Array(N * 6);
  rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  rainGeo.userData.drops = Array.from({ length: N }, () => ({ x: (Math.random() - 0.5) * 60, y: Math.random() * 30, z: (Math.random() - 0.5) * 60, v: 26 + Math.random() * 8 }));
  rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xa8b8c8, transparent: true, opacity: 0, depthWrite: false }));
  rain.frustumCulled = false; scene.add(rain);
  // night light pool: a handful of point lights that hop to the lamps/braziers nearest the player
  for (let i = 0; i < 5; i++) { const L = new THREE.PointLight(0xffb060, 0, 16, 1.7); scene.add(L); lightPool.push(L); }
}

export function setTimeOfDay(t) { G.dayTime = ((t % 1) + 1) % 1; env.time = G.dayTime; }
export function setWeather(cloud, rainAmt) { weather.tCloud = cloud; weather.tRain = rainAmt; weather.next = 300; }
export function timeLabel() {
  const mins = Math.floor(env.time * 24 * 60), hh = Math.floor(mins / 60), mm = mins % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function palette(e, out) {
  let i = 0; while (i < KEYS.length - 2 && e > KEYS[i + 1].e) i++;
  const a = KEYS[i], b = KEYS[i + 1], k = Math.max(0, Math.min(1, (e - a.e) / (b.e - a.e)));
  const s = k * k * (3 - 2 * k);
  for (const key of ['zen', 'hor', 'fog', 'sun', 'hemS', 'hemG', 'cloud']) out[key] = (out[key] || new THREE.Color()).copy(a[key]).lerp(b[key], s);
  for (const key of ['sunI', 'hemI', 'exp']) out[key] = a[key] + (b[key] - a[key]) * s;
  return out;
}
const P = {};
let lightTimer = 0;

export function updateSky(dt, camera, focus, t) {
  env.time = G.dayTime; // the simulation keeps the clock (townsfolk follow it); the sky just shows it
  try { if (Math.random() < 0.01) sessionStorage.setItem('goldmeadow_time', String(env.time)); } catch (e) { /* ignore */ }
  // sun crosses from east (+x) to west, tilted south
  const th = (env.time - 0.25) * Math.PI * 2;
  env.sunDir.set(Math.cos(th) * 0.85, Math.sin(th), 0.38).normalize();
  env.moonDir.set(-Math.cos(th) * 0.8, -Math.sin(th) * 0.9 + 0.15, -0.3).normalize();
  const e = env.sunDir.y;
  palette(e, P);
  // weather: drift toward a target, pick new targets every few minutes
  weather.next -= dt;
  if (weather.next <= 0) {
    const r = Math.random();
    if (r < 0.5) { weather.tCloud = Math.random() * 0.25; weather.tRain = 0; }
    else if (r < 0.75) { weather.tCloud = 0.55 + Math.random() * 0.3; weather.tRain = 0; }
    else { weather.tCloud = 0.85 + Math.random() * 0.15; weather.tRain = 0.5 + Math.random() * 0.5; }
    weather.next = 180 + Math.random() * 300;
  }
  weather.cloud += (weather.tCloud - weather.cloud) * Math.min(1, dt * 0.05);
  weather.rain += (Math.min(weather.tRain, weather.cloud) - weather.rain) * Math.min(1, dt * 0.08);
  env.cloud = weather.cloud; env.rain = weather.rain;
  const oc = env.cloud * 0.85;
  const dayK = Math.max(0, Math.min(1, (e + 0.1) / 0.3));
  env.zenith.copy(P.zen).lerp(GREY.zen.clone().multiplyScalar(0.2 + 0.8 * dayK), oc);
  env.horizon.copy(P.hor).lerp(GREY.hor.clone().multiplyScalar(0.2 + 0.8 * dayK), oc);
  env.fogColor.copy(P.fog).lerp(GREY.fog.clone().multiplyScalar(0.2 + 0.8 * dayK), oc);
  env.sunColor.copy(P.sun);
  env.night = 1 - Math.max(0, Math.min(1, (e + 0.18) / 0.22));
  env.sunUp = e > -0.05 ? 1 : 0;
  env.exposure = P.exp;
  // fog: thicker at dawn, in overcast and rain
  const dawn = Math.exp(-Math.pow((env.time - 0.27) / 0.05, 2));
  env.fogDensity = 0.0055 + dawn * 0.012 + env.cloud * 0.005 + env.rain * 0.012 + env.night * 0.002;
  env.fogFalloff = 0.05 - dawn * 0.015;
  // lights: the sun by day, the moon by night
  env.lightDir.copy(e > -0.06 ? env.sunDir : env.moonDir);
  if (env.lightDir.y < 0.12) env.lightDir.y = 0.12;
  env.lightDir.normalize();
  const sunFade = e > -0.06 ? Math.max(0, Math.min(1, (e + 0.06) / 0.1)) : Math.max(0, Math.min(1, (env.moonDir.y) / 0.15));
  sunLight.color.copy(e > -0.06 ? P.sun : KEYS[0].sun);
  sunLight.intensity = (e > -0.06 ? P.sunI : KEYS[0].sunI) * sunFade * (1 - env.cloud * 0.72);
  hemiLight.color.copy(P.hemS); hemiLight.groundColor.copy(P.hemG);
  hemiLight.intensity = P.hemI * (1 - env.cloud * 0.15) + flash * 6;
  if (focus) { sunLight.position.copy(focus).addScaledVector(env.lightDir, 150); sunLight.target.position.copy(focus); }
  rendererRef.toneMappingExposure = env.exposure * (1 + env.cloud * 0.12);
  // sky + clouds
  skyMesh.position.copy(camera.position);
  skyMat.uniforms.uNight.value = env.night; skyMat.uniforms.uCloud.value = env.cloud; skyMat.uniforms.uTime.value = t;
  cloudMat.color.copy(P.cloud).lerp(GREY.cloud.clone().multiplyScalar(0.25 + 0.75 * dayK), oc);
  cloudMat.emissive.copy(env.horizon).multiplyScalar(0.35);
  cloudMat.opacity = 0.75 + env.cloud * 0.22;
  clouds.rotation.y += dt * (0.003 + env.cloud * 0.006);
  for (const c of clouds.children) c.visible = !c.userData.overcast || env.cloud > 0.4;
  clouds.position.set(camera.position.x * 0.6, 0, camera.position.z * 0.6);
  // rain
  const ra = env.rain;
  rain.visible = ra > 0.03;
  if (rain.visible) {
    rain.material.opacity = Math.min(0.55, ra * 0.7);
    const a = rainGeo.attributes.position.array, drops = rainGeo.userData.drops, n = Math.floor(drops.length * Math.min(1, ra * 1.2));
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      if (i >= n) { a.fill(0, i * 6, i * 6 + 6); continue; }
      d.y -= d.v * dt; if (d.y < -8) { d.y = 22 + Math.random() * 6; d.x = (Math.random() - 0.5) * 60; d.z = (Math.random() - 0.5) * 60; }
      const x = cx + d.x, y = cy + d.y - 6, z = cz + d.z;
      a[i * 6] = x; a[i * 6 + 1] = y; a[i * 6 + 2] = z; a[i * 6 + 3] = x + 0.25; a[i * 6 + 4] = y + 0.9; a[i * 6 + 5] = z + 0.1;
    }
    rainGeo.attributes.position.needsUpdate = true;
    // thunderstorms
    if (ra > 0.7 && t > nextBolt) { nextBolt = t + 14 + Math.random() * 30; flash = 1; setTimeout(() => sfx('thunderfar'), 400 + Math.random() * 1800); }
  }
  flash = Math.max(0, flash - dt * 4);
  // emissive windows/lamps glow brighter at night
  if (world.glass) { const n = env.night * env.night; world.glass.color.setRGB(0.1 + n * 2.1, 0.12 + n * 1.35, 0.16 + n * 0.45); }
  if (world.emissive) { const k = 1 + env.night * 1.4 + env.cloud * 0.3; world.emissive.color.setRGB(1.7 * k * 0.8, 1.55 * k * 0.8, 1.3 * k * 0.8); }
  // night light pool
  lightTimer -= dt;
  if (lightTimer <= 0 && focus && world.lightSpots) {
    lightTimer = 0.5;
    const near = world.lightSpots.map(s => ({ s, d: Math.hypot(s.x - focus.x, s.z - focus.z) })).filter(o => o.d < 60).sort((a, b) => a.d - b.d).slice(0, lightPool.length);
    lightPool.forEach((L, i) => { const o = near[i]; L.userData.on = !!o; if (o) L.position.set(o.s.x, o.s.y, o.s.z); });
  }
  const lk = Math.max(env.night, env.cloud * 0.5);
  for (const L of lightPool) L.intensity = L.userData.on ? lk * (14 + Math.sin(t * 9 + L.position.x) * 1.5) : 0;
  return env;
}
