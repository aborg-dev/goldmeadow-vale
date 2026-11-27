// Bootstrap: renderer, scene, camera, input, main loop, character creation.
import * as THREE from 'three';
import { buildWorld, animateWorld, heightAt, setGrassEnabled, world, LAKE, regionAt, cameraBlock, houseAt, setInside } from './world.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { initFx, updateFx, setFxScale } from './fx.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { initSky, updateSky, setTimeOfDay, setWeather, timeLabel } from './sky.js';
import { FogPass, GradeShader } from './post.js';
import {
  G, createPlayer, spawnWorldUnits, updateGame, setTarget, openLoot, startCollect, useAbility,
  interruptCast, saveGame, loadSave, deleteSave, err, objectUsable, dist2d, updateMarkers,
} from './sim/game.js';
import { initView, updateView, V } from './view.js';
import { shakeOffset } from './view-combat.js';
import * as UI from './ui.js';
import { CLASSES, ZONE_NAME, CITY } from './sim/data.js';
import { interactCitizen } from './sim/city.js';
import { setVoiceOn, voiceOn, setVoiceMuted } from './voice.js';
import { cityWaterSD } from './sim/terrain.js';
import { setMuted, muted, sfx, updateAudio, setMusic, musicOn } from './audio.js';
import { svgIcon } from './icons.js';
import { settings, setSetting, onSetting, applyPreset } from './settings.js';
import { onPlayerChat, interactBot } from './sim/bots.js';
import { initGamepad, pollGamepad, setUsingPad, isUsingPad, interact } from './gamepad.js';
import { NET, findServer, connect, netFrame } from './net/client.js';

const $ = (id) => document.getElementById(id);

// ---------------- renderer & scene ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.94;
$('game').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 900);

const hemi = new THREE.HemisphereLight(0xd4e6ff, 0x5a6a3a, 1.75);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffeccc, 3.1);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
const sc = sun.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 320;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
sun.shadow.radius = 2.5;
scene.add(sun); scene.add(sun.target);

buildWorld(scene);
initFx(scene);
initView(scene);
initSky(scene, renderer, sun, hemi);
const lowFog = new THREE.Fog(0x9ab0c0, 60, 280);

// ---------------- post-processing ----------------
const sceneRT = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType });
sceneRT.depthTexture = new THREE.DepthTexture(innerWidth, innerHeight); sceneRT.depthTexture.type = THREE.UnsignedIntType;
const composer = new EffectComposer(renderer, sceneRT);
// clones share the GPU texture of their source, so give the second buffer its own depth texture
composer.renderTarget2.depthTexture = new THREE.DepthTexture(innerWidth, innerHeight); composer.renderTarget2.depthTexture.type = THREE.UnsignedIntType;
composer.addPass(new RenderPass(scene, camera));
const fogPass = new FogPass(camera);
composer.addPass(fogPass);
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.6, 1.0);
composer.addPass(bloom);
const grade = new ShaderPass(GradeShader);
composer.addPass(grade);
composer.addPass(new OutputPass());
const fxaa = new ShaderPass(FXAAShader);
composer.addPass(fxaa);
let hiQuality = settings.quality === 'high';
/** Apply the graphics settings (quality, resolution, shadows, grass, field of view). */
function applyQuality() {
  hiQuality = settings.quality === 'high';
  bloom.enabled = grade.enabled = fogPass.enabled = fxaa.enabled = hiQuality;
  scene.fog = hiQuality ? null : lowFog;
  setGrassEnabled(settings.grass);
  renderer.setPixelRatio(Math.min(devicePixelRatio, hiQuality ? 1.5 : 1) * settings.resolution);
  sun.castShadow = settings.shadows !== 'off';
  const sm = settings.shadows === 'high' ? 4096 : 1024;
  if (sun.shadow.mapSize.x !== sm) { sun.shadow.mapSize.set(sm, sm); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  camera.fov = settings.fov;
  onResize();
}
onSetting((k) => {
  if (['quality', 'resolution', 'shadows', 'grass', 'fov'].includes(k)) applyQuality();
  if (k === 'fps') { fpsEl.style.display = settings.fps ? 'block' : 'none'; fpsFrames = 0; fpsTime = 0; fpsWorst = 0; }
});
let skyEnv = null;
function render(t) {
  if (hiQuality) { fogPass.update(skyEnv, t); grade.uniforms.uTime.value = t % 10; grade.uniforms.uNight.value = skyEnv.night; composer.render(); }
  else { lowFog.color.copy(skyEnv.fogColor); lowFog.far = 300 - skyEnv.fogDensity * 6000; renderer.render(scene, camera); }
}

// ---------------- input ----------------
// Action combat (sim/combat.js), keyboard and mouse in the manner of Valheim. There's no separate "free
// mouse" mode: while you play, the mouse is captured and turns the camera (the crosshair is where you
// attack); a window or the menu (Esc) brings the cursor out, and closing the last one captures it again.
// W A S D move relative to the camera and you turn to run that way, except while blocking or attacking
// (then you face the crosshair and sidestep).
const keys = new Set();
const mouse = { left: false, right: false, lastX: 0, lastY: 0 };
const cam = { yaw: Math.PI, pitch: 0.28, dist: 7.5, targetDist: 7.5 };
const press = { attack: false, attackUp: false, heavy: false, dodge: false, skill: null }; // one-frame presses
let autorun = false, jumpQueued = false, started = false;

function typing() { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA'); }
const canvas = renderer.domElement;
const locked = () => document.pointerLockElement === canvas;
/** Something on screen wants the cursor: a window, the menu, the death screen, the chat box. */
const needsCursor = () => UI.anyWindowOpen() || $('deathWin').style.display === 'block' || typing();
let lockAsked = 0, ownUnlock = false;
function lockMouse() {
  if (locked() || needsCursor() || !started || performance.now() - lockAsked < 600) return;
  lockAsked = performance.now();
  const quiet = (r) => { if (r && r.catch) r.catch(() => { /* not now (no click or key yet): the next one */ }); };
  try {
    const r = canvas.requestPointerLock({ unadjustedMovement: true });
    if (r && r.catch) r.catch((e) => { if (e && e.name === 'NotSupportedError') { try { quiet(canvas.requestPointerLock()); } catch (err) { /* no pointer lock here */ } } });
  } catch (e) { /* no pointer lock here */ }
}
function unlockMouse() { if (locked()) { ownUnlock = true; document.exitPointerLock(); } }
document.addEventListener('pointerlockchange', () => {
  if (!locked()) {
    mouse.left = mouse.right = false;
    // the browser let go of the mouse (Esc, switching away): that's the menu, as in any game
    if (started && !ownUnlock && !needsCursor()) { UI.toggleWindow('optWin', true); }
    ownUnlock = false;
  }
  document.body.classList.toggle('aiming', locked());
});

addEventListener('keydown', (e) => {
  if (typing() || !started) return;
  const k = e.key.toLowerCase();
  if (k === 'enter' || k === '/') {
    e.preventDefault(); keys.clear(); unlockMouse();
    const ci = $('chatInput'); ci.style.display = 'block'; ci.value = k === '/' ? '/' : ''; ci.focus();
    return;
  }
  if (k === 'tab') { e.preventDefault(); return; }
  if (k === 'alt') { e.preventDefault(); return; } // (the browser's menu key: nothing)
  // an open dialogue (loot, a conversation, the death screen) takes its keys first: 1-9, E, Q
  if (!e.repeat && UI.dialogueKey(k)) { e.preventDefault(); return; }
  if (e.repeat && !'wasd '.includes(k)) return;
  keys.add(k);
  // Space jumps; with the shield (or ward) up it rolls, as in Valheim
  if (k === ' ') { e.preventDefault(); if (mouse.right) press.dodge = true; else jumpQueued = true; }
  if (k === 'control') press.dodge = true;
  if (k >= '1' && k <= '9') { const id = CLASSES[G.player.cls].abilities[+k - 1]; if (id) press.skill = id; }
  if (k === 'f') press.heavy = true;
  if (k === 'e') interactAhead();
  if (k === 'w' || k === 's') autorun = false;
  if (k === 'r' || k === 'numlock') autorun = !autorun;
  if (k === 'b') UI.toggleWindow('bagWin');
  if (k === 'c') UI.toggleWindow('charWin');
  if (k === 'l') UI.toggleWindow('questWin');
  if (k === 'm') UI.toggleWindow('mapWin');
  if (k === 'k') UI.toggleWindow('profWin');
  if (k === 'h' || k === 'f1') { e.preventDefault(); UI.toggleWindow('helpWin'); }
  if (k === 'escape') escapeAction();
  if (k === 'v') { setVoiceOn(!voiceOn); UI.chat(`Quest voices: ${voiceOn ? 'On' : 'Off'}`, 'sys'); }
  if (k === 'n') { setMusic(!musicOn); UI.chat(`Music: ${musicOn ? 'On' : 'Off'}`, 'sys'); }
  if (k === 'g') { applyPreset(hiQuality ? 'low' : 'high'); UI.chat(`Graphics quality: ${hiQuality ? 'High' : 'Low'}`, 'sys'); }
  if (k === 'o') UI.toggleWindow('optWin');
  if (UI.anyWindowOpen()) unlockMouse();
});
addEventListener('keydown', () => setUsingPad(false), true);
function escapeAction() {
  if (UI.closeAll()) return;
  if (G.player.cast && G.player.cast.id !== '_bolt') { interruptCast('Cancelled'); return; }
  UI.toggleWindow('optWin', true); // nothing left to close or cancel: open the settings
  unlockMouse();
}
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => { keys.clear(); mouse.left = mouse.right = false; });

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => {
  if (!started) return;
  if (document.activeElement) document.activeElement.blur?.();
  if (e.button === 1) e.preventDefault();
  if (!locked()) {
    // the first click takes the mouse (with a window open, it closes them first)
    if (UI.anyWindowOpen()) { if (!UI.closeAll()) return; }
    lockMouse();
    if (!fakeLock) return;
  }
  if (e.button === 0) { mouse.left = true; press.attack = true; }
  if (e.button === 1) press.heavy = true;
  if (e.button === 2) mouse.right = true;
});
addEventListener('mouseup', (e) => {
  if (!started) return;
  if (e.button === 0 && mouse.left) { mouse.left = false; press.attackUp = true; }
  if (e.button === 2) mouse.right = false;
});
addEventListener('mousemove', (e) => {
  if (!started) return;
  if (locked() || fakeLock) {
    const sp = settings.mouseSpeed, inv = settings.invertY ? -1 : 1;
    cam.yaw -= e.movementX * 0.0024 * sp;
    cam.pitch = Math.max(-0.55, Math.min(1.25, cam.pitch + e.movementY * 0.0019 * sp * inv));
  } else hoverPick(e);
});
canvas.addEventListener('wheel', (e) => { cam.targetDist = Math.max(2.5, Math.min(24, cam.targetDist * (e.deltaY > 0 ? 1.12 : 0.89))); }, { passive: true });
// tests and machines without pointer lock: window.__fakeLock = true makes the mouse act captured
let fakeLock = false;
Object.defineProperty(window, '__fakeLock', { set(v) { fakeLock = !!v; document.body.classList.toggle('aiming', fakeLock); }, get() { return fakeLock; } });

const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pickAt(x, y) {
  ndc.set(x, y);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(V.pickables.filter(h => h.parent && isVisible(h.parent)), false);
  for (const h of hits) {
    const u = h.object.userData.unit; if (u && u !== G.player) return { unit: u, dist: h.distance, point: h.point };
    const o = h.object.userData.object; if (o) return { object: o, dist: h.distance, point: h.point };
  }
  return null;
}
const pick = (e) => pickAt(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
function isVisible(o) { while (o) { if (!o.visible) return false; o = o.parent; } return true; }
let hoverT = 0, nodeTipShown = false;
function hoverPick(e) {
  const now = performance.now(); if (now - hoverT < 80) return; hoverT = now;
  const h = pick(e);
  canvas.style.cursor = '';
  if (h && h.object && h.object.kind === 'node') { UI.showTip(UI.nodeTip(h.object), e); nodeTipShown = true; }
  else if (nodeTipShown) { UI.hideTip(); nodeTipShown = false; }
}
/** E: use what's under the crosshair if it's close, otherwise whatever's nearest. */
function interactAhead() {
  const p = G.player; if (!p || p.dead) return;
  const h = pickAt(0, 0);
  if (h && h.unit) {
    const u = h.unit, d = dist2d(p.pos, u.pos);
    if (u.kind === 'npc' && d <= 6) { setTarget(u); return UI.openNpc(u); }
    if (u.kind === 'bot' && d <= 8) return interactBot(u);
    if (u.kind === 'citizen' && d <= 7) { setTarget(u); return interactCitizen(u); }
    if (u.kind === 'mob' && u.dead && u.loot && d <= 6) return openLoot(u);
  }
  if (h && h.object && objectUsable(h.object) && dist2d(p.pos, h.object.pos) <= 5) return startCollect(h.object);
  // nearest citizen to chat to, if no one more important is around
  const c = (G.citizens || []).filter(c => c.role !== 'guard' && dist2d(c.pos, p.pos) < 3.5).sort((a, b) => dist2d(a.pos, p.pos) - dist2d(b.pos, p.pos))[0];
  const npcNear = G.npcs.some(n => dist2d(n.pos, p.pos) < 6) || G.mobs.some(m => m.dead && m.loot && dist2d(m.pos, p.pos) < 6);
  if (c && !npcNear) return interactCitizen(c);
  interact();
}
/** The crosshair: what it's on (a creature, the ground) and where that is. */
const _aimO = new THREE.Vector3(), _aimD = new THREE.Vector3(), _aimC = new THREE.Vector3(), _aimS = new THREE.Vector3();
function aimPoint() {
  ndc.set(0, 0); ray.setFromCamera(ndc, camera);
  _aimO.copy(ray.ray.origin); _aimD.copy(ray.ray.direction);
  const skip = cam.dist + 0.5;
  const mobs = V.pickables.filter(h => h.parent && h.userData.unit && h.userData.unit.kind === 'mob' && !h.userData.unit.dead && isVisible(h.parent));
  const hit = ray.intersectObjects(mobs, false).find(h => h.distance > skip * 0.6 && h.distance < 90);
  if (hit) { G.hovered = hit.object.userData.unit; return hit.point.clone(); }
  // aim assist: a creature whose middle is close to the crosshair counts as aimed at (more so for spells)
  const p = G.player, near = (p.cls === 'mage' ? 140 : 55) * innerHeight / 1080;
  let best = null, bd = near;
  for (const h of mobs) {
    const u = h.userData.unit, d = Math.hypot(u.pos.x - p.pos.x, u.pos.z - p.pos.z);
    if (d > (p.cls === 'mage' ? 45 : 8) || d < 1) continue;
    _aimC.set(u.pos.x, u.pos.y + (u.model ? u.model.height * 0.55 : 1), u.pos.z);
    _aimS.copy(_aimC).project(camera);
    if (_aimS.z > 1) continue;
    const px = Math.hypot(_aimS.x * innerWidth / 2, _aimS.y * innerHeight / 2) * (1 + d / 200); // nearer ones win a tie
    if (px < bd) { bd = px; best = u; }
  }
  if (best) { G.hovered = best; return new THREE.Vector3(best.pos.x, best.pos.y + (best.model ? best.model.height * 0.55 : 1), best.pos.z); }
  G.hovered = null;
  for (let t = skip; t < 90; t += 0.8) {
    const x = _aimO.x + _aimD.x * t, y = _aimO.y + _aimD.y * t, z = _aimO.z + _aimD.z * t;
    if (y < heightAt(x, z)) return new THREE.Vector3(x, heightAt(x, z), z);
  }
  return _aimO.clone().addScaledVector(_aimD, 90);
}

/** /time <hour> and /weather clear|cloudy|rain|storm: handy for admiring the sky. */
function worldCommand(t) {
  const [cmd, arg] = t.toLowerCase().split(/\s+/);
  if (cmd === '/time') { const h = parseFloat(arg); if (h >= 0 && h < 24) { setTimeOfDay(h / 24); UI.chat(`Time set to ${timeLabel()}.`, 'sys'); } else UI.chat('Usage: /time <hour 0-23>', 'sys'); return true; }
  if (cmd === '/weather') {
    const w = { clear: [0, 0], cloudy: [0.7, 0], rain: [0.95, 0.6], storm: [1, 1] }[arg];
    if (w) { setWeather(w[0], w[1]); UI.chat(`The weather turns ${arg}.`, 'sys'); } else UI.chat('Usage: /weather clear|cloudy|rain|storm', 'sys');
    return true;
  }
  return false;
}
$('chatInput').addEventListener('keydown', (e) => {
  e.stopPropagation();
  const ci = $('chatInput');
  if (e.key === 'Enter') { const t = ci.value; ci.value = ''; ci.style.display = 'none'; ci.blur(); if (t.trim() && !worldCommand(t.trim())) onPlayerChat(t); }
  else if (e.key === 'Escape') { ci.value = ''; ci.style.display = 'none'; ci.blur(); }
});

// ---------------- camera ----------------
const camTarget = new THREE.Vector3(), _camWant = new THREE.Vector3();
const SHOULDER = 0.85; // the camera sits a little to the right, so the crosshair isn't on your back
function updateCamera(dt) {
  const p = G.player;
  cam.dist += (cam.targetDist - cam.dist) * Math.min(1, dt * 10);
  // drawing a charged spell (as drawing a bow in Valheim): the camera closes in over the shoulder and
  // the view narrows a little, then eases back out when you let go
  const drawing = p.act && p.act.kind === 'cast' && !p.dead;
  const drawK = drawing ? Math.min(1, (G.t - p.act.t0) / 0.6) : 0;
  cam.aimK = (cam.aimK || 0) + (drawK - (cam.aimK || 0)) * Math.min(1, dt * (drawing ? 7 : 4));
  const fov = settings.fov - 9 * cam.aimK;
  if (Math.abs(camera.fov - fov) > 0.02) { camera.fov = fov; camera.updateProjectionMatrix(); }
  const shoulder = SHOULDER * (1 + 0.6 * cam.aimK);
  camTarget.set(p.pos.x - Math.cos(cam.yaw) * shoulder, p.pos.y + 1.75, p.pos.z + Math.sin(cam.yaw) * shoulder);
  // indoors: the house's upper floor and roof hide, and the camera closes in and looks down into the room
  const indoors = setInside(houseAt(p.pos.x, p.pos.z), p.pos.y);
  cam.inK = (cam.inK || 0) + ((indoors ? 1 : 0) - (cam.inK || 0)) * Math.min(1, dt * 5);
  const pitch = cam.pitch, wantDist = cam.dist * (1 - 0.28 * cam.aimK); // indoors the camera stays free; the room's walls stop it (cameraBlock)
  const cp = Math.cos(pitch);
  const dirX = -Math.sin(cam.yaw) * cp, dirZ = -Math.cos(cam.yaw) * cp, dirY = Math.sin(pitch);
  // pull the camera in front of walls and hills between it and the player (snap in, ease back out)
  _camWant.set(camTarget.x + dirX * wantDist, camTarget.y + dirY * wantDist, camTarget.z + dirZ * wantDist);
  const free = Math.max(1.2, cameraBlock(camTarget, _camWant) * wantDist - 0.35);
  cam.clip = free < (cam.clip ?? wantDist) ? free : (cam.clip ?? wantDist) + (free - (cam.clip ?? wantDist)) * Math.min(1, dt * 4);
  const dist = Math.min(wantDist, cam.clip);
  let x = camTarget.x + dirX * dist;
  let z = camTarget.z + dirZ * dist;
  let y = camTarget.y + dirY * dist;
  const gh = heightAt(x, z) + 0.6;
  if (y < gh) y = gh;
  camera.position.set(x, y, z);
  camera.lookAt(camTarget);
  // look up a little from your character, so the crosshair sits out toward the horizon (where you'd aim)
  // and you stand lower in the frame, over the shoulder; looking down from high up, less so
  camera.rotateX(Math.min(0.22, Math.max(0, cam.pitch) * 0.75) * (1 - Math.max(0, cam.pitch - 0.6) / 0.65));
  camera.position.add(shakeOffset(dt)); // hits and parries jolt it a little (view-combat.js)
}

// ---------------- character creation ----------------
let chosenClass = 'warrior';
function setupCreate() {
  const save = loadSave();
  const cards = $('classCards');
  cards.innerHTML = '';
  for (const id in CLASSES) {
    const c = CLASSES[id];
    const d = document.createElement('div');
    d.className = 'classCard' + (id === chosenClass ? ' sel' : '');
    d.innerHTML = `<div class="ccIcon">${svgIcon(id === 'warrior' ? 'swords' : 'staff', c.color, 56)}</div><div class="ccName" style="color:${c.color}">${c.name}</div><div class="ccDesc">${c.desc}</div><div class="ccRes">Resource: ${c.resource === 'mana' ? '<span style="color:#4af">Mana</span>' : '<span style="color:#e8c24a">Stamina</span>'}</div>`;
    d.onclick = () => { chosenClass = id; setupCreate(); };
    cards.appendChild(d);
  }
  const cont = $('continueBox');
  if (save) {
    cont.style.display = 'block';
    $('continueText').textContent = `${save.name} — Level ${save.level} ${CLASSES[save.cls].name}`;
  } else cont.style.display = 'none';
}
$('btnCreate').onclick = () => {
  let name = $('charName').value.trim().replace(/[^A-Za-z]/g, '');
  if (name.length < 2) name = chosenClass === 'warrior' ? 'Aldric' : 'Selwyn';
  name = name[0].toUpperCase() + name.slice(1).toLowerCase();
  if (loadSave() && !confirm('This will overwrite your existing character. Continue?')) return;
  deleteSave();
  startGame({ name, cls: chosenClass }, true);
};
$('btnContinue').onclick = () => { const s = loadSave(); if (s) startGame(s, false); };
setupCreate();
// served by the multiplayer server (npm run server)? then offer to play in its shared world
let serverInfo = null;
findServer().then((info) => {
  serverInfo = info; if (!info) return;
  $('onlineBox').style.display = 'block';
  $('onlineText').textContent = `Play online: join this server's world (${info.count ? info.count + ' playing' + (info.players.length ? ': ' + info.players.join(', ') : '') : 'nobody else there yet'})`;
  if (info.password) {
    const pw = $('serverPass'); pw.style.display = 'block';
    try { pw.value = localStorage.getItem('goldmeadow_server_pass') || ''; } catch (e) { /* storage blocked */ }
    $('onlineToggle').onchange = () => { pw.style.display = $('onlineToggle').checked ? 'block' : 'none'; };
    pw.addEventListener('keydown', (e) => e.stopPropagation()); // (typing it doesn't move you)
  }
  document.querySelector('#createScreen .credits').textContent = 'Multiplayer server • Your character saves in your browser';
});
const online = () => !!serverInfo && $('onlineToggle').checked;
// dev live reload (npm run dev): after an automatic reload, drop straight back into the game
try {
  if (sessionStorage.getItem('goldmeadow_dev_resume')) {
    sessionStorage.removeItem('goldmeadow_dev_resume');
    const s = loadSave(); if (s) setTimeout(() => startGame(s, false), 0);
  }
} catch (e) { /* storage blocked */ }

async function startGame(save, fresh) {
  if (online()) {
    // the server's world: your character joins it (it keeps your save as it is, and you keep saving it here)
    $('btnCreate').disabled = $('btnContinue').disabled = true;
    const pass = serverInfo.password ? $('serverPass').value : '';
    try { await connect(save, undefined, pass); if (pass) try { localStorage.setItem('goldmeadow_server_pass', pass); } catch (e) { /* storage blocked */ } }
    catch (e) { $('btnCreate').disabled = $('btnContinue').disabled = false; alert(e.message); if (serverInfo.password) $('serverPass').focus(); return; }
  }
  $('createScreen').style.display = 'none';
  $('hud').style.display = 'block';
  if (!NET.on) { createPlayer(save); spawnWorldUnits(); }
  UI.initUI();
  updateMarkers();
  started = true;
  lockMouse(); // (the Enter World click lets the page take the mouse straight away)
  cam.yaw = G.player.yaw;
  UI.zoneText(ZONE_NAME, 'Ashford');
  UI.chat(`Welcome to ${ZONE_NAME}, ${G.player.name}!`, 'sys');
  if (NET.on) { const o = G.players.filter(q => q !== G.player).map(q => q.name); UI.chat(o.length ? `Also playing: ${o.join(', ')}.` : 'You are the first one here. Others can join at this address.', 'sys'); }
  UI.chat('Press H for controls. Speak with NPCs marked with a yellow ! to find quests.', 'sys');
  if (fresh) UI.chat('Marshal Hendry stands near the village well. He looks like he could use some help.', 'quest');
  sfx('questAccept');
  saveGame();
  if (fresh) setTimeout(() => UI.toggleWindow('helpWin', true), 600);
}

$('btnSound').onclick = () => { setMuted(!muted); setVoiceMuted(muted); $('btnSound').innerHTML = svgIcon(muted ? 'mute' : 'speaker', '#e8d8b0'); };

// ---------------- loop ----------------
initGamepad({
  started: () => started,
  escape: () => escapeAction(),
  toggleAutorun: () => { autorun = !autorun; },
  resetCamera: () => { cam.yaw = G.player.yaw; cam.pitch = 0.28; },
});

let last = performance.now(), saveTimer = 0, previewT = 0, markerT = 0;
// ---------------- FPS counter (F3) ----------------
const fpsEl = $('fps');
let fpsFrames = 0, fpsTime = 0, fpsWorst = 0;
fpsEl.style.display = settings.fps ? 'block' : 'none';
renderer.info.autoReset = false; // the post-processing chain renders several times per frame; count them all
addEventListener('keydown', (e) => {
  if (e.key !== 'F3' || typing()) return;
  e.preventDefault();
  setSetting('fps', !settings.fps);
});
function updateFps(rawDt) {
  if (!settings.fps) return;
  fpsFrames++; fpsTime += rawDt; fpsWorst = Math.max(fpsWorst, rawDt);
  if (fpsTime < 0.5) return;
  const fps = fpsFrames / fpsTime, ms = fpsTime / fpsFrames * 1000, r = renderer.info.render;
  fpsEl.innerHTML = `<b style="color:${fps >= 50 ? '#7cf06a' : fps >= 30 ? '#ffd84a' : '#ff5a4a'}">${fps.toFixed(0)} FPS</b> · ${ms.toFixed(1)} ms (worst ${(fpsWorst * 1000).toFixed(0)})<br>`
    + `${Math.round(r.calls / fpsFrames)} draws · ${(r.triangles / fpsFrames / 1000).toFixed(0)}k tris · ${hiQuality ? 'High' : 'Low'} · ${renderer.getPixelRatio().toFixed(2)}x`;
  if (NET.on) { // online: the connection (ping, how far behind others are drawn, what's coming in)
    const kb = (NET.stats.bytes - (fpsEl._b || 0)) / 1024 / fpsTime; fpsEl._b = NET.stats.bytes;
    fpsEl.innerHTML += `<br>ping ${(NET.rtt * 1000).toFixed(0)} ms · others drawn ${(NET.interp * 1000).toFixed(0)} ms behind · jitter ${(NET.jitter * 1000).toFixed(0)} ms · ${kb.toFixed(1)} KB/s · late ${NET.starved}`;
  }
  fpsFrames = 0; fpsTime = 0; fpsWorst = 0; renderer.info.reset();
}

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000; last = now;
  updateFps(dt);
  if (!settings.fps) renderer.info.reset();
  if (dt > 0.1) dt = 0.1;
  const pad = pollGamepad();
  skyEnv = updateSky(dt, camera, started ? G.player.pos : new THREE.Vector3(0, 0, 0), now / 1000);
  animateWorld(now / 1000, started ? G.player.pos : camera.position, skyEnv);
  updateFx(dt, now / 1000, camera.position);
  if (!started) {
    G.dayTime = (G.dayTime + dt / 1200) % 1; // the title screen's sky keeps turning
    previewT += dt * 0.05;
    camera.position.set(Math.cos(previewT) * 60, 32, Math.sin(previewT) * 60 + 5);
    camera.lookAt(0, 4, 0);
    render(now / 1000);
    return;
  }
  const p = G.player;
  let fwd = 0, strafe = 0;
  if (keys.has('w') || keys.has('arrowup')) fwd += 1;
  if (keys.has('s') || keys.has('arrowdown')) fwd -= 1;
  if (keys.has('a') || keys.has('arrowleft')) strafe -= 1;
  if (keys.has('d') || keys.has('arrowright')) strafe += 1;
  if (pad.lookX || pad.lookY) {
    const sp = settings.padSpeed, inv = settings.invertY ? -1 : 1;
    cam.yaw -= pad.lookX * dt * 2.8 * sp;
    cam.pitch = Math.max(-0.55, Math.min(1.25, cam.pitch + pad.lookY * dt * 1.7 * sp * inv));
  }
  if (pad.moving) { fwd = pad.fwd; strafe = pad.strafe; }
  if (pad.jump) jumpQueued = true;
  if (fwd < 0 || (fwd > 0 && !pad.moving)) autorun = false;
  // where the crosshair is: melee swings toward it, spells fly to it
  const at = aimPoint();
  const far = Math.hypot(at.x - p.pos.x, at.z - p.pos.z) > 3;
  const input = {
    fwd, strafe, jump: jumpQueued, autorun, sprint: keys.has('shift') || pad.sprint,
    camYaw: cam.yaw, aimYaw: far ? Math.atan2(at.x - p.pos.x, at.z - p.pos.z) : cam.yaw, aimPoint: at,
    attack: press.attack || pad.attack, attackUp: press.attackUp || pad.attackUp, heavy: press.heavy || pad.heavy,
    dodge: press.dodge || pad.dodge, block: mouse.right || pad.block, skill: press.skill,
  };
  Object.assign(press, { attack: false, attackUp: false, heavy: false, dodge: false, skill: null });
  jumpQueued = false;
  if (UI.anyWindowOpen() && document.activeElement && document.activeElement.tagName === 'INPUT') { input.fwd = input.strafe = 0; }
  // the cursor is out exactly while something on screen needs it: closing the last window (a key or a
  // click, which lets the page take the mouse back) captures it again
  if (needsCursor()) { if (locked()) unlockMouse(); }
  else if (!locked() && !fakeLock && (navigator.userActivation ? navigator.userActivation.isActive : false)) lockMouse();
  if (G.hovered && !G.hovered.dead) { if (G.target !== G.hovered) setTarget(G.hovered); G.targetUntil = G.t + 4; }
  if (NET.on || NET.ws) { // online (or was: once disconnected, the world just stands still)
    netFrame(dt, input);
    markerT -= dt; if (markerT <= 0) { markerT = 0.5; updateMarkers(); }
    if (G.waypoint && Math.hypot(p.pos.x - G.waypoint.x, p.pos.z - G.waypoint.z) < 7) { UI.chat(`You have reached ${G.waypoint.name}.`, 'sys'); G.waypoint = null; }
  } else updateGame(dt, input);
  updateView(dt);
  updateCamera(dt);
  UI.updateUI(camera, dt);
  // close NPC window when walking away
  if (G.npcOpen && dist2d(G.npcOpen.pos, p.pos) > 8) UI.toggleWindow('npcWin', false);
  saveTimer += dt;
  if (saveTimer > 10) { saveTimer = 0; saveGame(); }
  audioEnv(dt);
  render(now / 1000);
}
requestAnimationFrame(frame);

let audioT = 0, fireD = 999, regionName = '';
function audioEnv(dt) {
  const p = G.player;
  audioT -= dt;
  if (audioT <= 0) { // the expensive lookups only a few times a second
    audioT = 0.25;
    fireD = 999;
    for (const s of world.smokeSources) if (s.fire) fireD = Math.min(fireD, Math.hypot(s.x - p.pos.x, s.z - p.pos.z));
    regionName = regionAt(p.pos.x, p.pos.z) || '';
  }
  updateAudio({
    started: true, x: p.pos.x, z: p.pos.z, y: p.pos.y, yaw: cam.yaw, inCombat: p.inCombat && !p.dead,
    waterDist: Math.max(0, Math.min(Math.hypot(p.pos.x - LAKE.x, p.pos.z - LAKE.z) - LAKE.r, cityWaterSD(p.pos.x, p.pos.z))), fireDist: fireD, forest: /wood|hollow/i.test(regionName),
    rain: skyEnv ? skyEnv.rain : 0, night: skyEnv ? skyEnv.night : 0,
    indoors: cam.inK || 0, cityDist: Math.max(0, Math.hypot(p.pos.x - CITY.x, p.pos.z - CITY.z) - (CITY.r - 60)), bardDist: G.bard ? Math.hypot(p.pos.x - G.bard.pos.x, p.pos.z - G.bard.pos.z) : 999,
  });
}
function onResize() {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(innerWidth, innerHeight);
  const pr = renderer.getPixelRatio();
  fxaa.material.uniforms.resolution.value.set(1 / (innerWidth * pr), 1 / (innerHeight * pr));
  setFxScale(innerHeight * renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))));
}
addEventListener('resize', onResize);
applyQuality();
addEventListener('beforeunload', () => { if (started) saveGame(); });
window.__G = G; window.__cam = cam; // debugging aids
window.__post = { composer, fogPass, bloom, grade, fxaa };
