// HTML/CSS user interface: unit frames, action bar, windows, nameplates, floating text, minimap.
import * as THREE from 'three';
import { ABILITIES, CLASSES, ITEMS, QUALITY, QUESTS, NPCS, SLOTS, SLOT_NAMES, XP_TABLE, MAX_LEVEL, REGIONS, ZONE_NAME, LANDMARKS, CITY, CITY_AREAS, SPAWNS, OBJECT_SPAWNS, QUEST_DROPS } from './sim/data.js';
import {
  G, useAbility, costOf, useBagItem, sellItem, unequip, canEquip, buyItem, sellJunk, takeLoot, takeAllLoot, acceptQuest, turnInQuest, abandonQuest,
  questStatus, objProgress, questComplete, npcQuests, releaseSpirit, bagCount, destroyItem, mobXP,
} from './sim/game.js';
import { world } from './world.js';
import { settings } from './settings.js';
import { renderSettings } from './settings-ui.js';
import { sfx } from './audio.js';
import { svgIcon, shade } from './icons.js';
import { timeLabel } from './sky.js';
import { say, stopVoice, isSpeaking, replayLast, voiceOn } from './voice.js';
import { PROFESSIONS, RECIPES, TRAINERS, PROF_RANKS, directionsLine, moneyText } from './sim/data.js';
import { knownRecipes, craftableCount, craftProblem, startCraft, difficulty, DIFF_COLOR, trainOptions, train, profOf, canGather } from './sim/crafting.js';
import { eventNear, eventStatus } from './sim/worldevents.js';
import { on } from './sim/events.js';
export function iconSpec(spec, fallbackColor = '#ddd') { const [g, c] = String(spec || 'question').split(':'); return svgIcon(g, c || fallbackColor); }

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function moneyStr(c, plain) {
  if (plain) return moneyText(c);
  const g = Math.floor(c / 10000), s = Math.floor(c / 100) % 100, cc = c % 100;
  let out = '';
  if (g) out += `<span class="gold">${g}</span> `;
  if (g || s) out += `<span class="silver">${s}</span> `;
  out += `<span class="copper">${cc}</span>`;
  return out;
}

// ---------------- chat & messages ----------------
export function chat(text, cls = 'sys', quality) {
  const el = $('chatLog'); if (!el) return;
  const d = document.createElement('div');
  d.className = 'msg ' + cls;
  let html = esc(text);
  if (quality) html = html.replace(/\[(.+?)\]/g, (m, n) => `<span style="color:${QUALITY[quality]}">[${n}]</span>`);
  d.innerHTML = html;
  el.appendChild(d);
  while (el.children.length > 120) el.removeChild(el.firstChild);
  el.scrollTop = el.scrollHeight;
}
let errTimer = 0;
export function errorText(msg) {
  const e = $('errorText'); e.textContent = msg; e.style.opacity = 1;
  clearTimeout(errTimer); errTimer = setTimeout(() => { e.style.opacity = 0; }, 1600);
}
let bigTimer = 0;
export function bigText(msg, cls = '') {
  const e = $('bigText'); e.textContent = msg; e.className = 'show ' + cls;
  clearTimeout(bigTimer); bigTimer = setTimeout(() => { e.className = cls; }, 2200);
}
let zoneTimer = 0;
export function zoneText(main, sub) {
  const e = $('zoneText'); e.innerHTML = `<div class="z1">${esc(main)}</div>${sub ? `<div class="z2">${esc(sub)}</div>` : ''}`; e.style.opacity = 1;
  clearTimeout(zoneTimer); zoneTimer = setTimeout(() => { e.style.opacity = 0; }, 3000);
}
let toastTimer = 0;
export function questToast(msg) {
  const e = $('toast'); e.textContent = msg; e.style.opacity = 1;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { e.style.opacity = 0; }, 2000);
}

// ---------------- tooltips ----------------
const tip = () => $('tooltip');
export function showTip(html, ev) {
  const t = tip(); t.innerHTML = html; t.style.display = 'block';
  moveTip(ev);
}
function moveTip(ev) {
  const t = tip(); if (t.style.display !== 'block') return;
  const w = t.offsetWidth, h = t.offsetHeight;
  let x = ev.clientX + 16, y = ev.clientY - h - 8;
  if (x + w > innerWidth - 4) x = ev.clientX - w - 16;
  if (y < 4) y = ev.clientY + 20;
  t.style.left = x + 'px'; t.style.top = y + 'px';
}
export function hideTip() { tip().style.display = 'none'; }
function bindTip(el, fn) {
  el.addEventListener('mouseenter', (e) => { const h = fn(); if (h) showTip(h, e); });
  el.addEventListener('mousemove', moveTip);
  el.addEventListener('mouseleave', hideTip);
}

export function itemTip(id, extra = '') {
  const it = ITEMS[id]; if (!it) return '';
  const p = G.player;
  let h = `<div class="tt-title" style="color:${QUALITY[it.q]}">${esc(it.name)}</div>`;
  if (it.questItem) h += `<div class="tt-gold">Quest Item</div>`;
  if (it.trade) { const uses = Object.values(RECIPES).filter(r => r.mats[id]).map(r => PROFESSIONS[r.prof].name); if (uses.length) h += `<div style="color:#6ab8ff">Crafting Reagent · ${[...new Set(uses)].join(', ')}</div>`; }
  if (it.slot) h += `<div class="tt-row"><span>${SLOT_NAMES[it.slot]}</span><span>${it.slot === 'weapon' ? (it.cls === 'mage' ? 'Staff' : 'Weapon') : (it.cls === 'warrior' ? 'Mail' : it.cls === 'mage' ? 'Cloth' : '')}</span></div>`;
  if (it.wpn) {
    const [a, b, s] = it.wpn;
    h += `<div class="tt-row"><span>${a} - ${b} Damage</span><span>Speed ${s.toFixed(2)}</span></div><div>(${((a + b) / 2 / s).toFixed(1)} damage per second)</div>`;
  }
  if (it.armor) h += `<div>${it.armor} Armor</div>`;
  const names = { str: 'Strength', sta: 'Stamina', int: 'Intellect' };
  for (const k in it.stats || {}) h += `<div>+${it.stats[k]} ${names[k]}</div>`;
  if (it.cls) h += `<div style="color:${it.cls === p.cls ? '#fff' : '#f33'}">Classes: ${CLASSES[it.cls].name}</div>`;
  if (it.minLevel) h += `<div style="color:${p.level >= it.minLevel ? '#fff' : '#f33'}">Requires Level ${it.minLevel}</div>`;
  if (it.desc) h += `<div class="tt-green">Use: ${esc(it.desc)}</div>`;
  if (it.slot && p.equip[it.slot] && p.equip[it.slot] !== id && !extra.includes('equipped')) {
    const cur = ITEMS[p.equip[it.slot]];
    h += `<div class="tt-dim">Currently equipped: <span style="color:${QUALITY[cur.q]}">${esc(cur.name)}</span></div>`;
  }
  if (it.sell) h += `<div class="tt-dim">Sell Price: ${moneyStr(it.sell)}</div>`;
  if (extra) h += `<div class="tt-dim">${extra}</div>`;
  return h;
}

function abilityTip(id) {
  const ab = ABILITIES[id], p = G.player;
  const cost = costOf(id);
  let h = `<div class="tt-title">${ab.name}</div>`;
  h += `<div class="tt-row"><span>${cost ? cost + (p.cls === 'mage' ? ' Mana' : ' Rage') : (ab.gain ? 'Generates ' + ab.gain + ' Rage' : '')}</span><span>${ab.range === 'melee' ? 'Melee Range' : ab.range ? ab.range + ' yd range' : ''}</span></div>`;
  h += `<div class="tt-row"><span>${ab.cast ? ab.cast.toFixed(1) + ' sec cast' : 'Instant'}</span><span>${ab.cd ? ab.cd + ' sec cooldown' : ''}</span></div>`;
  h += `<div class="tt-gold">${esc(ab.desc(p.level))}</div>`;
  if (p.level < ab.level) h += `<div style="color:#f33">Learned at level ${ab.level}</div>`;
  return h;
}

// ---------------- action bar ----------------
let abButtons = [], padLabels = null;
export function setPadLabels(labels) {
  padLabels = labels;
  abButtons.forEach((b, i) => { b.el.querySelector('.ab-key').textContent = labels ? labels[i] || '' : i + 1; });
}
export function buildActionBar() {
  const bar = $('actionBar'); bar.innerHTML = '';
  abButtons = [];
  const list = CLASSES[G.player.cls].abilities;
  list.forEach((id, i) => {
    const ab = ABILITIES[id];
    const b = document.createElement('div');
    b.className = 'ab';
    b.innerHTML = `<div class="ab-icon" style="background:radial-gradient(circle at 50% 38%, ${shade(ab.color, 0.25)} 0%, ${ab.color} 35%, ${shade(ab.color, -0.7)} 100%)">${svgIcon(ab.icon, shade(ab.color, 0.72))}</div><div class="ab-cd"></div><div class="ab-cdtext"></div><div class="ab-key">${padLabels ? padLabels[i] || '' : i + 1}</div><div class="ab-lock">${ab.level}</div>`;
    b.addEventListener('mousedown', (e) => { e.stopPropagation(); useAbility(id); b.classList.add('pressed'); setTimeout(() => b.classList.remove('pressed'), 120); });
    bindTip(b, () => abilityTip(id));
    bar.appendChild(b);
    abButtons.push({ el: b, id, cd: b.querySelector('.ab-cd'), cdt: b.querySelector('.ab-cdtext') });
  });
  refreshActionBar();
}
export function refreshActionBar() {
  const p = G.player; if (!p) return;
  for (const b of abButtons) {
    const ab = ABILITIES[b.id];
    b.el.classList.toggle('locked', p.level < ab.level);
  }
}
function updateActionBar() {
  const p = G.player;
  for (const b of abButtons) {
    const ab = ABILITIES[b.id];
    const cdEnd = p.cds[b.id] || 0, total = ab.cd || 1;
    const rem = cdEnd - G.t;
    if (rem > 0 && p.level >= ab.level) {
      const k = Math.min(1, rem / total);
      b.cd.style.display = 'block';
      b.cd.style.background = `conic-gradient(rgba(0,0,0,0.7) ${k * 360}deg, transparent 0)`;
      b.cdt.textContent = rem > 1.6 ? Math.ceil(rem) : '';
    } else { b.cd.style.display = 'none'; b.cdt.textContent = ''; }
    // skills cost stamina (warrior) or mana (mage); they're aimed, so there's no "no target"
    const noRes = (p.cls === 'mage' ? p.res : p.stam) < costOf(b.id);
    b.el.classList.toggle('nores', noRes);
    b.el.classList.toggle('unusable', noRes);
  }
}

// ---------------- unit frames ----------------
function auraHtml(u) {
  return u.auras.filter(a => a.icon).map(a => {
    const rem = Math.max(0, a.end - G.t);
    return `<div class="aura ${a.debuff ? 'debuff' : 'buff'}" title="${esc(a.name)}">${iconSpec(a.icon)}<span>${rem >= 60 ? Math.ceil(rem / 60) + 'm' : Math.ceil(rem)}</span></div>`;
  }).join('');
}
export function portraitFor(u) {
  if (u.kind === 'player' || u.kind === 'bot') return u.cls === 'mage' ? ['staff', '#69ccf0'] : ['swords', '#d8dce8'];
  if (u.kind === 'npc') return u.def && u.def.vendor ? ['bag', '#c8a060'] : ['person', '#e2c172'];
  if (u.kind === 'citizen') return u.role === 'guard' ? ['shield', '#5a8ad8'] : ['person', '#c8b898'];
  const m = u.def && u.def.model;
  if (m === 'wolf') return ['wolf', '#9a9ca4'];
  if (m === 'boar') return ['boar', '#8a6040'];
  if (m === 'crab') return ['crab', '#3a9a9a'];
  if (m === 'goblin') return ['goblin', '#6b9a3a'];
  if (m === 'human') return ['mask', u.type === 'fennic' ? '#8a3ab0' : '#c02020'];
  if (m === 'rat') return ['rat', '#8a7a6a'];
  if (m === 'dummy') return ['dummy', '#d8b860'];
  return ['skull', '#ddd'];
}
let tIconKey = '';
function diffColor(lvl) {
  const d = lvl - G.player.level;
  if (d >= 5) return '#ff2020'; if (d >= 3) return '#ff8040'; if (d >= -2) return '#ffff00'; if (d >= -4) return '#40c040'; return '#909090';
}
let lastAuraUpdate = 0;
function updateFrames() {
  const p = G.player;
  $('pName').textContent = p.name;
  if ($('pLvl').textContent != p.level) $('pLvl').textContent = p.level;
  $('pHp').style.width = (p.hp / p.maxHp * 100) + '%';
  $('pHpText').textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;
  $('pRes').style.width = (p.res / p.maxRes * 100) + '%';
  $('pResText').textContent = `${Math.floor(p.res)} / ${p.maxRes}`;
  $('pFrame').classList.toggle('combat', p.inCombat);
  const refreshAuras = G.t - lastAuraUpdate > 0.25;
  if (refreshAuras) { $('pAuras').innerHTML = auraHtml(p); }
  const t = G.target;
  const tf = $('tFrame');
  if (!t) { tf.style.display = 'none'; }
  else {
    tf.style.display = 'block';
    $('tName').textContent = t.name;
    const [tg, tc0] = portraitFor(t), key = tg + tc0 + (t.dead ? 'd' : '');
    if (key !== tIconKey) { tIconKey = key; $('tIcon').innerHTML = svgIcon(tg, tc0); $('tIcon').style.filter = t.dead ? 'grayscale(1) brightness(.6)' : ''; }
    tf.classList.toggle('elite', !!(t.def && t.def.elite));
    $('tName').style.color = t.kind === 'mob' ? (t.def.dummy ? '#ffd84a' : t.dead || (t.tapper && t.tapper !== G.player) ? '#999' : '#ff5050') : t.kind === 'bot' ? '#6ab0ff' : '#50ff50';
    $('tLvl').textContent = t.kind === 'npc' || t.kind === 'citizen' ? '' : (t.def && t.def.elite ? t.level + '+' : t.level);
    $('tLvl').style.color = t.kind === 'mob' ? diffColor(t.level) : '#fff';
    $('tElite').style.display = t.def && t.def.elite ? 'block' : 'none';
    const hpPct = t.maxHp ? t.hp / t.maxHp : 1;
    $('tHp').style.width = (hpPct * 100) + '%';
    $('tHp').style.background = t.kind === 'mob' ? (t.dead ? '#555' : 'linear-gradient(#e33,#911)') : 'linear-gradient(#3d3,#191)';
    $('tHpText').textContent = t.kind === 'mob' || t.kind === 'bot' ? (t.dead ? 'Dead' : `${Math.ceil(t.hp)} / ${t.maxHp}`) : (t.title ? `<${t.title}>` : '');
    if (t.kind === 'citizen') $('tHp').style.width = '100%';
    if (t.kind === 'bot') $('tName').textContent = `${t.name} (${t.cls === 'mage' ? 'Mage' : 'Warrior'})`;
    if (refreshAuras) $('tAuras').innerHTML = t.kind === 'mob' ? auraHtml(t) : '';
    const tc = $('tCast');
    if (t.cast) { tc.style.display = 'block'; tc.querySelector('.fill').style.width = Math.min(100, (G.t - t.cast.start) / (t.cast.end - t.cast.start) * 100) + '%'; tc.querySelector('span').textContent = t.cast.name; }
    else tc.style.display = 'none';
  }
  if (refreshAuras) lastAuraUpdate = G.t;
}
export function updateTargetFrame() { lastAuraUpdate = -1; }

export function updateXP() {
  const p = G.player;
  const need = XP_TABLE[p.level];
  if (p.level >= MAX_LEVEL) { $('xpFill').style.width = '100%'; $('xpText').textContent = `Level ${MAX_LEVEL} (max)`; return; }
  $('xpFill').style.width = (p.xp / need * 100) + '%';
  $('xpText').textContent = `XP ${p.xp} / ${need}`;
}

// ---------------- cast bar ----------------
let castState = null, castFail = null;
export function castBar(c, failText) {
  castState = c;
  const el = $('castBar');
  if (c) { el.style.display = 'block'; el.classList.remove('fail'); castFail = null; }
  else if (failText) { el.classList.add('fail'); $('castText').textContent = failText; castFail = performance.now(); }
  else el.style.display = 'none';
}
function updateCastBar() {
  const el = $('castBar');
  if (castState) {
    const k = Math.min(1, (G.t - castState.start) / (castState.end - castState.start));
    $('castFill').style.width = (k * 100) + '%';
    $('castText').textContent = `${castState.name}  ${Math.max(0, castState.end - G.t).toFixed(1)}`;
  } else if (castFail && performance.now() - castFail > 700) { el.style.display = 'none'; castFail = null; }
}

// ---------------- nameplates & floaters ----------------
const plates = new Map();
export function createNameplate(u) {
  if (plates.has(u)) return;
  const el = document.createElement('div');
  el.className = 'plate ' + u.kind;
  const bubble = '<div class="bubble"></div>';
  if (u.kind === 'npc' || u.kind === 'citizen') el.innerHTML = `${bubble}<div class="pn">${esc(u.name)}</div>${u.title ? `<div class="pt">&lt;${esc(u.title)}&gt;</div>` : ''}`;
  else if (u.kind === 'bot') el.innerHTML = `${bubble}<div class="pn"><span class="pl"></span> ${esc(u.name)}</div>${u.guild ? `<div class="pt">&lt;${esc(u.guild)}&gt;</div>` : ''}<div class="pbar"><div class="pfill"></div></div>`;
  else if (u.kind === 'escort') el.innerHTML = `${bubble}<div class="pn">${esc(u.name)}</div>${u.title ? `<div class="pt">&lt;${esc(u.title)}&gt;</div>` : ''}<div class="pbar"><div class="pfill"></div></div>`;
  else if (u.kind === 'player' && u !== G.player) { el.className = 'plate bot friend'; el.innerHTML = `${bubble}<div class="pn"><span class="pl"></span> ${esc(u.name)}</div>${u.title ? `<div class="pt">&lt;${esc(u.title)}&gt;</div>` : ''}<div class="pbar"><div class="pfill"></div></div>`; } // another real player
  else if (u.kind === 'player') el.innerHTML = bubble;
  else el.innerHTML = `<div class="pn"><span class="pl"></span> ${esc(u.name)}</div><div class="pbar"><div class="pfill"></div></div><div class="pcast"><div class="pcfill"></div></div>`;
  $('plates').appendChild(el);
  plates.set(u, { el, lvl: el.querySelector('.pl'), fill: el.querySelector('.pfill'), cast: el.querySelector('.pcast'), cfill: el.querySelector('.pcfill'), bubble: el.querySelector('.bubble'), bubbleUntil: 0 });
}
export function removeNameplate(u) { const pl = plates.get(u); if (pl) { pl.el.remove(); plates.delete(u); } }
export function bubble(u, text) {
  if (!settings.bubbles) return;
  if (u.kind === 'player' && !plates.has(u)) createNameplate(u);
  const pl = plates.get(u); if (!pl || !pl.bubble) return;
  pl.bubble.textContent = text; pl.bubbleUntil = performance.now() + 4500;
}
const _v = new THREE.Vector3();
function project(pos, yOff, camera) {
  _v.set(pos.x, pos.y + yOff, pos.z).project(camera);
  if (_v.z > 1) return null;
  return [(_v.x * 0.5 + 0.5) * innerWidth, (-_v.y * 0.5 + 0.5) * innerHeight];
}
function updatePlates(camera) {
  const p = G.player;
  for (const [u, pl] of plates) {
    const d = Math.hypot(u.pos.x - p.pos.x, u.pos.z - p.pos.z);
    const maxD = u.kind === 'npc' ? 35 : u.kind === 'citizen' ? (u.role === 'guard' ? 16 : 10) : 45;
    const talking = pl.bubble && performance.now() < pl.bubbleUntil;
    if (pl.bubble) pl.bubble.style.display = talking ? 'block' : 'none';
    // someone on another floor of the same building (below you, or hidden above) gets no nameplate
    const near = (settings.nameplates ? d < maxD : G.npcOpen === u) && Math.abs(u.pos.y - G.player.pos.y) < 3.5;
    const show = u.mesh && u.mesh.visible && (near || talking || G.target === u) && !((u.kind === 'mob' || u.kind === 'bot') && u.dead && G.target !== u) && (u.kind !== 'player' || u !== G.player || talking);
    let sp = show ? project(u.pos, u.model.height + 0.55 + (u.kind === 'npc' && u.marker && u.marker.visible ? 1.3 : 0), camera) : null;
    if (!sp) { if (pl.el.style.display !== 'none') pl.el.style.display = 'none'; continue; }
    pl.el.style.display = 'block';
    pl.el.style.transform = `translate(${sp[0]}px, ${sp[1]}px) translate(-50%, -100%)`;
    pl.el.style.opacity = d > maxD - 8 ? Math.max(talking || G.target === u ? 1 : 0, (maxD - d) / 8) : 1;
    pl.el.classList.toggle('targeted', G.target === u);
    if (u.kind === 'bot' || u.kind === 'player' && pl.lvl) {
      if (pl.lvl.textContent != u.level) pl.lvl.textContent = u.level;
      pl.fill.style.width = (u.hp / u.maxHp * 100) + '%';
    }
    if (u.kind === 'mob') {
      pl.el.classList.toggle('tapped', !!u.tapper && u.tapper !== G.player);
      if (pl.lvl.textContent != u.level + (u.def.elite ? '+' : '')) pl.lvl.textContent = u.level + (u.def.elite ? '+' : '');
      pl.lvl.style.color = diffColor(u.level);
      pl.fill.style.width = (u.hp / u.maxHp * 100) + '%';
      pl.el.classList.toggle('dead', u.dead);
      if (u.cast) { pl.cast.style.display = 'block'; pl.cfill.style.width = Math.min(100, (G.t - u.cast.start) / (u.cast.end - u.cast.start) * 100) + '%'; }
      else pl.cast.style.display = 'none';
    }
  }
}

const floaters = [];
export function floatText(u, text, cls) {
  if (!settings.floatText) return;
  const el = document.createElement('div');
  el.className = 'floater ' + cls;
  el.textContent = text;
  $('floaters').appendChild(el);
  floaters.push({ el, u, t0: performance.now(), x: (Math.random() - 0.5) * 40, base: u.pos.clone(), h: u.model ? u.model.height : 2 });
}
function updateFloaters(camera) {
  const now = performance.now();
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i], k = (now - f.t0) / 1300;
    if (k >= 1) { f.el.remove(); floaters.splice(i, 1); continue; }
    const pos = f.u.dead ? f.base : f.u.pos;
    const sp = project(pos, f.h + 0.4, camera);
    if (!sp) { f.el.style.display = 'none'; continue; }
    f.el.style.display = 'block';
    f.el.style.transform = `translate(${sp[0] + f.x}px, ${sp[1] - k * 70}px) translate(-50%, -50%) scale(${f.el.classList.contains('crit') ? 1.5 - Math.min(0.4, k * 2) : 1})`;
    f.el.style.opacity = k > 0.7 ? (1 - k) / 0.3 : 1;
  }
}

// ---------------- minimap & world map ----------------
let currentRegion = undefined;
function updateMinimap() {
  const cv = $('minimap'), ctx = cv.getContext('2d'), S = 180, p = G.player;
  ctx.setTransform(cv.width / S, 0, 0, cv.width / S, 0, 0);
  const mc = world.mapCanvas, scale = mc.width / world.SIZE_X;
  const R = 75; // world units radius
  ctx.save();
  ctx.clearRect(0, 0, S, S);
  ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = '#1a2a12'; ctx.fillRect(0, 0, S, S);
  const sx = (p.pos.x - R - world.X0) * scale, sz = (p.pos.z - R - world.Z0) * scale;
  ctx.drawImage(mc, sx, sz, 2 * R * scale, 2 * R * scale, 0, 0, S, S);
  const toMap = (x, z) => [S / 2 + (x - p.pos.x) / R * S / 2, S / 2 + (z - p.pos.z) / R * S / 2];
  for (const m of G.mobs) {
    if (m.dead || !m.mesh.visible) continue;
    const [x, y] = toMap(m.pos.x, m.pos.z);
    if (x < 0 || y < 0 || x > S || y > S) continue;
    ctx.fillStyle = m.state === 'combat' ? '#ff3030' : (m.def.elite ? '#ff9020' : '#d04040');
    ctx.beginPath(); ctx.arc(x, y, m.def.elite ? 3.5 : 2.2, 0, 7); ctx.fill();
  }
  for (const b of G.bots) {
    if (b.dead) continue;
    const [x, y] = toMap(b.pos.x, b.pos.z);
    if (x < 0 || y < 0 || x > S || y > S) continue;
    ctx.fillStyle = '#5aa8ff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 7); ctx.fill(); ctx.stroke();
  }
  for (const o of G.players) { // the other real players, brighter (and kept at the edge when far)
    if (o === p) continue;
    let [x, y] = toMap(o.pos.x, o.pos.z);
    const k = Math.max(Math.abs(x - S / 2), Math.abs(y - S / 2)) / (S / 2 - 6); if (k > 1) { x = S / 2 + (x - S / 2) / k; y = S / 2 + (y - S / 2) / k; }
    ctx.fillStyle = o.dead ? '#888' : '#5aff8a'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, 3.6, 0, 7); ctx.fill(); ctx.stroke();
  }
  for (const n of G.nodes || []) {
    if (!n.active || !profOf(n.def.prof)) continue;
    const [x, y] = toMap(n.pos.x, n.pos.z);
    if (x < 0 || y < 0 || x > S || y > S) continue;
    const ok = canGather(n).ok;
    ctx.fillStyle = n.def.prof === 'herbalism' ? (ok ? '#7cf06a' : '#5a7a50') : (ok ? '#ffb050' : '#8a6a50'); ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
    ctx.beginPath(); if (n.def.prof === 'herbalism') ctx.arc(x, y, 2.6, 0, 7); else { ctx.moveTo(x, y - 3.2); ctx.lineTo(x + 3, y); ctx.lineTo(x, y + 3.2); ctx.lineTo(x - 3, y); ctx.closePath(); }
    ctx.fill(); ctx.stroke();
  }
  for (const o of G.objects) {
    if (!o.spark.visible) continue;
    const [x, y] = toMap(o.pos.x, o.pos.z);
    ctx.fillStyle = '#ffe066'; ctx.fillRect(x - 2, y - 2, 4, 4);
  }
  ctx.font = 'bold 13px Georgia'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const n of G.npcs) {
    let [x, y] = toMap(n.pos.x, n.pos.z);
    const out = Math.hypot(x - S / 2, y - S / 2) > S / 2 - 8;
    if (out) { if (!n.questMarker || n.questMarker === 'prog' || n.questMarker === 'low') continue; const a = Math.atan2(y - S / 2, x - S / 2); x = S / 2 + Math.cos(a) * (S / 2 - 9); y = S / 2 + Math.sin(a) * (S / 2 - 9); }
    if (n.questMarker === 'avail' || n.questMarker === 'done') {
      ctx.lineWidth = 3; ctx.strokeStyle = '#000'; const ch = n.questMarker === 'avail' ? '!' : '?';
      ctx.strokeText(ch, x, y); ctx.fillStyle = '#ffd200'; ctx.fillText(ch, x, y);
    } else { ctx.fillStyle = '#ffe080'; ctx.beginPath(); ctx.arc(x, y, 2.5, 0, 7); ctx.fill(); }
  }
  for (const ev of liveEvents()) {
    const f = ev.focus(); let [x, y] = toMap(f.x, f.z);
    if (Math.hypot(f.x - p.pos.x, f.z - p.pos.z) > 600) continue;
    const a = Math.atan2(y - S / 2, x - S / 2), out = Math.hypot(x - S / 2, y - S / 2) > S / 2 - 12;
    if (out) {
      x = S / 2 + Math.cos(a) * (S / 2 - 9); y = S / 2 + Math.sin(a) * (S / 2 - 9);
      ctx.save(); ctx.translate(x, y); ctx.rotate(a + Math.PI / 2); ctx.fillStyle = '#ff9a3a'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(5, 4); ctx.lineTo(-5, 4); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    } else {
      ctx.strokeStyle = 'rgba(255,150,60,0.6)'; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x, y, ev.def.r / R * S / 2, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      drawEventIcon(ctx, x, y, 0.9, ev.state === 'active');
    }
  }
  if (G.waypoint) {
    let [x, y] = toMap(G.waypoint.x, G.waypoint.z);
    const a = Math.atan2(y - S / 2, x - S / 2), out = Math.hypot(x - S / 2, y - S / 2) > S / 2 - 10;
    if (out) { x = S / 2 + Math.cos(a) * (S / 2 - 10); y = S / 2 + Math.sin(a) * (S / 2 - 10); }
    ctx.save(); ctx.translate(x, y); if (out) ctx.rotate(a + Math.PI / 2);
    ctx.fillStyle = '#7fe0ff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.beginPath();
    if (out) { ctx.moveTo(0, -6); ctx.lineTo(5, 4); ctx.lineTo(-5, 4); } else { for (let i = 0; i < 10; i++) { const r = i % 2 ? 2.6 : 6, b = i / 10 * Math.PI * 2 - Math.PI / 2; ctx.lineTo(Math.cos(b) * r, Math.sin(b) * r); } }
    ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  }
  ctx.restore();
  // player arrow
  ctx.save(); ctx.translate(S / 2, S / 2); ctx.rotate(Math.atan2(Math.cos(p.yaw), Math.sin(p.yaw)));
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-5, 5); ctx.lineTo(-2, 0); ctx.lineTo(-5, -5); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  // inner rim
  ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 1, 0, 7); ctx.stroke();
  // region name
  const reg = regionAtCached(p.pos.x, p.pos.z);
  if (reg !== currentRegion) {
    if (currentRegion !== undefined) zoneText(reg || ZONE_NAME, reg ? ZONE_NAME : '');
    currentRegion = reg;
    $('zoneName').textContent = reg || ZONE_NAME;
  }
  $('coords').textContent = `${Math.round((p.pos.x - world.X0) / world.SIZE_X * 100)}, ${Math.round((p.pos.z - world.Z0) / world.SIZE_Z * 100)}  ·  ${timeLabel()}`;
}
function regionAtCached(x, z) {
  let best = null, bd = 1e9;
  for (const r of REGIONS) { const d = Math.hypot(x - r.c[0], z - r.c[1]); if (d < r.r && d / r.r < bd) { bd = d / r.r; best = r.name; } }
  return best;
}

// ---------------- world map: zoom, pan, quest areas and hover details ----------------
const mapView = { zoom: 1, cx: null, cz: null, hover: null, mx: -1, my: -1, drag: null, sized: 0 };
const MAP_MAX_ZOOM = 6;
/** Where each active quest sends you: circles in world space, from the spawn and object data. */
function questAreas() {
  const out = [], p = G.player;
  const spawnsOf = (types) => SPAWNS.filter(sp => types.includes(sp.type)).map(sp => ({ x: sp.shore ? sp.c[0] : sp.c[0], z: sp.c[1], r: sp.shore ? sp.r + 8 : Math.max(9, sp.r + 4) }));
  for (const qid in p.quests) {
    const q = QUESTS[qid];
    if (questComplete(qid)) continue;
    q.obj.forEach((o, i) => {
      if (objProgress(qid, i) >= o.count) return;
      let areas = [];
      if (o.type === 'kill' || o.type === 'hit') areas = spawnsOf(o.mob);
      else if (o.type === 'explore' && LANDMARKS[o.spot]) { const L = LANDMARKS[o.spot]; areas = [{ x: L.pos[0], z: L.pos[1], r: Math.max(7, L.r) }]; }
      else if (o.type === 'collect') {
        const objs = OBJECT_SPAWNS.filter(d => d.item === o.item);
        for (const d of objs) {
          const xs = d.pts.map(v => v[0]), zs = d.pts.map(v => v[1]);
          const x = (Math.min(...xs) + Math.max(...xs)) / 2, z = (Math.min(...zs) + Math.max(...zs)) / 2;
          areas.push({ x, z, r: Math.max(8, ...d.pts.map(v => Math.hypot(v[0] - x, v[1] - z) + 5)) });
        }
        const droppers = Object.keys(QUEST_DROPS).filter(t => QUEST_DROPS[t].some(d => d.item === o.item));
        areas.push(...spawnsOf(droppers));
      }
      for (const a of areas) out.push({ ...a, qid });
    });
  }
  return out;
}
function questLine(qid) {
  const q = QUESTS[qid], st = questStatus(qid);
  let h = `<div class="tt-gold" style="margin-top:6px;font-weight:700">${esc(q.name)} <span class="tt-dim">[${q.level}]</span></div>`;
  if (st === 'available') h += `<div class="tt-dim">Available: talk to ${esc(NPCS[q.giver].name)}</div>`;
  else if (st === 'complete') h += `<div class="tt-green">Ready to turn in to ${esc(NPCS[q.turnin].name)}</div>`;
  else if (st === 'active') {
    if (!q.obj.length) h += `<div class="tt-dim">Speak with ${esc(NPCS[q.turnin].name)}</div>`;
    q.obj.forEach((o, i) => { const n = objProgress(qid, i), done = n >= o.count; h += `<div style="color:${done ? '#8a8a8a' : '#fff'}">- ${esc(o.label)}: ${n}/${o.count}</div>`; });
  }
  return h;
}
function mapHoverHtml(h) {
  if (h.kind === 'npc') {
    const n = h.npc, list = npcQuests(n.npcId);
    return `<div class="tt-title">${esc(n.name)}</div>${n.title ? `<div class="tt-dim">&lt;${esc(n.title)}&gt;</div>` : ''}` + list.map(e => questLine(e.qid)).join('');
  }
  if (h.kind === 'area') return [...new Set(h.qids)].map(questLine).join('').replace('margin-top:6px;', '');
  if (h.kind === 'event') {
    const st = eventStatus(h.ev), d = h.ev.def;
    return `<div class="tt-title" style="color:#ffb050">${esc(d.name)}</div><div class="tt-dim">Event · ${esc(d.place)} · level ${d.level[0]}-${d.level[1]}</div><div style="margin-top:4px">${esc(st ? st.text : '')}</div>`;
  }
  if (h.kind === 'landmark') return `<div class="tt-title">${esc(h.L.name)}</div>${h.L.desc ? `<div class="tt-dim">${esc(h.L.desc[0].toUpperCase() + h.L.desc.slice(1))}.</div>` : ''}`;
  return '';
}
/** World yards shown across the map's width (the height follows the vale's 14:9 shape). */
function mapSpan() { return world.SIZE_X / mapView.zoom; }
function mapSpanZ() { return world.SIZE_Z / mapView.zoom; }
function mapHome() { mapView.zoom = 1; mapView.cx = world.X0 + world.SIZE_X / 2; mapView.cz = world.Z0 + world.SIZE_Z / 2; }
function clampMapView() {
  const hx = mapSpan() / 2, hz = mapSpanZ() / 2;
  mapView.cx = Math.max(world.X0 + hx, Math.min(world.X0 + world.SIZE_X - hx, mapView.cx));
  mapView.cz = Math.max(world.Z0 + hz, Math.min(world.Z0 + world.SIZE_Z - hz, mapView.cz));
}
function setupWorldMap() {
  const cv = $('worldMap');
  const local = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left), (e.clientY - r.top), r.width, r.height]; };
  const toWorld = (mx, my, W, H) => [mapView.cx + (mx / W - 0.5) * mapSpan(), mapView.cz + (my / H - 0.5) * mapSpanZ()];
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [mx, my, W, H] = local(e), [wx, wz] = toWorld(mx, my, W, H);
    mapView.zoom = Math.max(1, Math.min(MAP_MAX_ZOOM, mapView.zoom * Math.pow(1.0015, -e.deltaY)));
    // keep the point under the cursor in place
    mapView.cx = wx - (mx / W - 0.5) * mapSpan(); mapView.cz = wz - (my / H - 0.5) * mapSpanZ();
    clampMapView(); drawWorldMap();
  }, { passive: false });
  cv.addEventListener('mousedown', (e) => { if (e.button === 0) { mapView.drag = { x: e.clientX, y: e.clientY, cx: mapView.cx, cz: mapView.cz }; cv.style.cursor = 'grabbing'; } });
  addEventListener('mouseup', () => { if (mapView.drag) { mapView.drag = null; cv.style.cursor = ''; } });
  addEventListener('mousemove', (e) => {
    if (!mapView.drag) return;
    const W = cv.getBoundingClientRect().width, k = mapSpan() / W; // same yards per pixel both ways
    mapView.cx = mapView.drag.cx - (e.clientX - mapView.drag.x) * k; mapView.cz = mapView.drag.cz - (e.clientY - mapView.drag.y) * k;
    clampMapView(); drawWorldMap();
  });
  cv.addEventListener('mousemove', (e) => { const [mx, my] = local(e); mapView.mx = mx; mapView.my = my; mapView.ev = e; drawWorldMap(); });
  cv.addEventListener('mouseleave', () => { mapView.mx = mapView.my = -1; mapView.hover = null; hideTip(); drawWorldMap(); });
  cv.addEventListener('dblclick', () => { mapHome(); drawWorldMap(); });
}

export function drawWorldMap() {
  const cv = $('worldMap');
  // draw at the screen's real pixel density so text and lines stay sharp
  // the map keeps the vale's shape: as wide as fits, 9/14 as tall
  const W = Math.round(Math.min(1050, innerWidth * 0.9, innerHeight * 0.78 * world.SIZE_X / world.SIZE_Z)), H = Math.round(W * world.SIZE_Z / world.SIZE_X);
  if (cv.style.width !== W + 'px') { cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
  const dpr = Math.min(3, devicePixelRatio || 1);
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  if (!mapView.sized) { mapView.sized = 1; mapHome(); setupWorldMap(); }
  const ctx = cv.getContext('2d'), S = W;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const span = mapSpan(), spanZ = mapSpanZ(), z = mapView.zoom, mc = world.mapCanvas, k = mc.width / world.SIZE_X;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#1a2a12'; ctx.fillRect(0, 0, W, H);
  ctx.drawImage(mc, (mapView.cx - span / 2 - world.X0) * k, (mapView.cz - spanZ / 2 - world.Z0) * k, span * k, spanZ * k, 0, 0, W, H);
  const toMap = (x, zz) => [((x - mapView.cx) / span + 0.5) * W, ((zz - mapView.cz) / spanZ + 0.5) * H];
  const ui = Math.min(1.6, 0.85 + z * 0.12); // labels grow a little as you zoom in
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const label = (text, x, y, font, fill, w = 4) => { ctx.font = font; ctx.lineWidth = w; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(text, x, y); ctx.fillStyle = fill; ctx.fillText(text, x, y); };
  // hover detection (cursor in CSS pixels)
  const { mx, my } = mapView;
  let hover = null;
  // quest areas
  const areas = questAreas(), hovered = [];
  for (const a of areas) { const [x, y] = toMap(a.x, a.z); if (Math.hypot(mx - x, my - y) < a.r / span * S) hovered.push(a.qid); }
  for (const a of areas) {
    const [x, y] = toMap(a.x, a.z), r = a.r / span * S, hot = hovered.includes(a.qid);
    ctx.fillStyle = hot ? 'rgba(255,210,0,0.28)' : 'rgba(255,210,0,0.13)'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.setLineDash([5, 4]); ctx.strokeStyle = hot ? 'rgba(255,225,90,0.95)' : 'rgba(255,210,0,0.55)'; ctx.lineWidth = hot ? 2 : 1.4; ctx.stroke(); ctx.setLineDash([]);
  }
  // region names (fade out when zoomed in close, where landmarks take over)
  ctx.globalAlpha = Math.max(0.35, 1.15 - z * 0.15);
  for (const r of REGIONS) { const [x, y] = toMap(r.c[0], r.c[1]); label(r.name, x, y, `italic 700 ${Math.round(15 * ui)}px Georgia`, '#ffe9a8'); }
  ctx.globalAlpha = 1;
  // Valcrest's quarters, once you zoom in
  if (z > 1.5) { ctx.globalAlpha = Math.min(1, (z - 1.5) * 1.5); for (const A of CITY_AREAS) { const [x, y] = toMap(CITY.x + A.pos[0], CITY.z + A.pos[1]); label(A.name, x, y, `italic 700 ${Math.round(13 * ui)}px Georgia`, '#e8dcc0', 3.5); } ctx.globalAlpha = 1; }
  for (const id in LANDMARKS) {
    if ((id === 'plaza' || id === 'gate') && z < 2.5) continue;
    const L = LANDMARKS[id], [x, y] = toMap(L.pos[0], L.pos[1]);
    if (z < 1.8 && id !== 'keep' && id !== 'plaza' && Math.hypot(L.pos[0] - CITY.x, L.pos[1] - CITY.z) < CITY.r) continue; // the city is crowded at full view
    ctx.fillStyle = '#ffe9a8'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 7); ctx.fill(); ctx.stroke();
    label(L.name, x, y + 10, `${Math.round(10.5 * ui)}px Georgia`, '#ffe9a8', 3);
    if (!hover && Math.hypot(mx - x, my - y) < 9) hover = { kind: 'landmark', L };
  }
  // quest givers
  for (const n of G.npcs) {
    if (!n.questMarker || n.questMarker === 'low') continue;
    const [x, y] = toMap(n.pos.x, n.pos.z), ch = n.questMarker === 'avail' ? '!' : '?';
    const hot = Math.hypot(mx - x, my - (y - 12)) < 13;
    if (hot) hover = { kind: 'npc', npc: n };
    label(ch, x, y - 12, `bold ${Math.round((hot ? 27 : 22) * ui)}px Georgia`, n.questMarker === 'prog' ? '#b8b8b8' : '#ffd200', 4.5);
  }
  // world events, running or about to
  for (const ev of liveEvents()) {
    const f = ev.focus(), [x, y] = toMap(f.x, f.z), r = ev.def.r / span * S;
    ctx.fillStyle = 'rgba(255,130,40,0.16)'; ctx.strokeStyle = 'rgba(255,150,60,0.8)'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.arc(x, y, Math.max(r, 8), 0, 7); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
    drawEventIcon(ctx, x, y, 1.3 * ui, ev.state === 'active');
    if (!hover && Math.hypot(mx - x, my - y) < 14 * ui) hover = { kind: 'event', ev };
  }
  if (!hover && hovered.length) hover = { kind: 'area', qids: hovered };
  if (G.waypoint) { const [x, y] = toMap(G.waypoint.x, G.waypoint.z); ctx.fillStyle = '#7fe0ff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill(); ctx.stroke(); }
  // the player
  const p = G.player, [px2, py2] = toMap(p.pos.x, p.pos.z);
  ctx.save(); ctx.translate(px2, py2); ctx.rotate(Math.atan2(Math.cos(p.yaw), Math.sin(p.yaw)));
  ctx.fillStyle = '#ffeb3b'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(11, 0); ctx.lineTo(-7, 7); ctx.lineTo(-3, 0); ctx.lineTo(-7, -7); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  if (z < 1.3) label(ZONE_NAME, S / 2, 20, 'bold 18px Georgia', '#fff');
  // tooltip
  if (hover && mapView.ev) { cv.style.cursor = mapView.drag ? 'grabbing' : 'help'; showTip(mapHoverHtml(hover), mapView.ev); }
  else if (mapView.hover) { hideTip(); cv.style.cursor = mapView.drag ? 'grabbing' : ''; }
  mapView.hover = hover;
}

// ---------------- windows ----------------
const WINDOWS = ['bagWin', 'charWin', 'questWin', 'npcWin', 'lootWin', 'mapWin', 'helpWin', 'profWin', 'optWin'];
export function toggleWindow(id, force) {
  const el = $(id);
  const was = el.style.display === 'block';
  const show = force ?? !was;
  el.style.display = show ? 'block' : 'none';
  if (show !== was) sfx(show ? 'open' : 'close');
  if (show) { if (id === 'bagWin') renderBags(); if (id === 'charWin') renderChar(); if (id === 'questWin') renderQuestLog(); if (id === 'mapWin') drawWorldMap(); if (id === 'profWin') renderProfessions(); if (id === 'optWin') renderSettings(); }
  if (!show && id === 'npcWin') { G.npcOpen = null; stopVoice(); spokenKey = null; }
  hideTip();
}
export function closeAll() {
  let any = false;
  for (const w of WINDOWS) if ($(w).style.display === 'block') { toggleWindow(w, false); any = true; }
  return any;
}
export function anyWindowOpen() { return WINDOWS.some(w => $(w).style.display === 'block'); }

export function refreshAll() {
  if ($('bagWin').style.display === 'block') renderBags();
  if ($('charWin').style.display === 'block') renderChar();
  if ($('questWin').style.display === 'block') renderQuestLog();
  if ($('npcWin').style.display === 'block' && npcView !== 'quest') renderNpc(); // (the conversation's quest list too: online, a change can come just after)
  if ($('profWin').style.display === 'block') renderProfessions();
  refreshTracker();
  $('moneyBar').innerHTML = moneyStr(G.player.money);
}

function slotHtml(id, count) {
  if (!id) return '';
  const it = ITEMS[id];
  const q = it.q === 'common' ? '#6d6352' : it.q === 'junk' ? '#4a4640' : QUALITY[it.q];
  const glow = it.q === 'uncommon' || it.q === 'rare' || it.q === 'quest' ? QUALITY[it.q] + '66' : 'transparent';
  return `<div class="ic" style="--q:${q};--qg:${glow}">${iconSpec(it.icon)}</div>${count > 1 ? `<span class="cnt">${count}</span>` : ''}`;
}

function renderBags() {
  const p = G.player, grid = $('bagGrid');
  grid.innerHTML = '';
  p.bag.forEach((s, i) => {
    const d = document.createElement('div');
    d.className = 'slot' + (s && ITEMS[s.id].slot && !canEquip(s.id) ? ' unusable' : '');
    d.innerHTML = s ? slotHtml(s.id, s.count) : '';
    if (s) {
      bindTip(d, () => p.bag[i] ? itemTip(p.bag[i].id, vendorOpen() ? 'Right-click to sell' : (ITEMS[p.bag[i].id].slot ? 'Right-click to equip' : ITEMS[p.bag[i].id].use ? 'Right-click to use' : '') + '<br>Shift+Right-click to destroy') : '');
      d.addEventListener('contextmenu', (e) => {
        e.preventDefault(); hideTip();
        if (e.shiftKey) { if (!ITEMS[s.id].questItem || confirmDestroy()) destroyItem(i); }
        else useOrSell(i);
      });
      d.addEventListener('dblclick', () => { hideTip(); useOrSell(i); });
    }
    grid.appendChild(d);
  });
  $('bagMoney').innerHTML = moneyStr(p.money);
}
function confirmDestroy() { return true; }

function renderChar() {
  const p = G.player, s = p.stats;
  $('charTitle').textContent = `${p.name}${p.title ? ', ' + p.title : ''} — Level ${p.level} ${CLASSES[p.cls].name}`;
  const eq = $('charSlots'); eq.innerHTML = '';
  for (const slot of SLOTS) {
    const id = p.equip[slot];
    const d = document.createElement('div');
    d.className = 'eqrow';
    d.innerHTML = `<div class="slot">${id ? slotHtml(id, 1) : `<div class="ic empty"></div>`}</div><div><div class="eqslot">${SLOT_NAMES[slot]}</div><div style="color:${id ? QUALITY[ITEMS[id].q] : '#666'}">${id ? esc(ITEMS[id].name) : 'Empty'}</div></div>`;
    if (id) {
      bindTip(d, () => p.equip[slot] ? itemTip(p.equip[slot], 'equipped — Right-click to unequip') : '');
      d.addEventListener('contextmenu', (e) => { e.preventDefault(); hideTip(); unequip(slot); });
    }
    eq.appendChild(d);
  }
  const [a, b, sp] = s.wpn, bonus = s.ap / 14 * sp;
  $('charStats').innerHTML = `
    <div><span>Health</span><b>${p.maxHp}</b></div>
    <div><span>${p.cls === 'mage' ? 'Mana' : 'Rage'}</span><b>${p.maxRes}</b></div>
    <div><span>Strength</span><b>${s.str}</b></div>
    <div><span>Stamina</span><b>${s.sta}</b></div>
    <div><span>Intellect</span><b>${s.int}</b></div>
    <div><span>Armor</span><b>${s.armor}</b></div>
    <div><span>Attack Power</span><b>${s.ap}</b></div>
    <div><span>Weapon Damage</span><b>${Math.round(a + bonus)} - ${Math.round(b + bonus)}</b></div>
    <div><span>Spell Power</span><b>${s.sp}</b></div>
    <div><span>Crit Chance</span><b>${(s.crit * 100).toFixed(1)}%</b></div>`;
}

let qlSel = null;
function renderQuestLog() {
  const p = G.player, list = $('qlList');
  const ids = Object.keys(p.quests);
  if (!ids.includes(qlSel)) qlSel = ids[0] || null;
  list.innerHTML = ids.length ? '' : '<div class="tt-dim" style="padding:8px">No active quests.</div>';
  for (const qid of ids) {
    const q = QUESTS[qid];
    const d = document.createElement('div');
    d.className = 'qlItem' + (qid === qlSel ? ' sel' : '');
    d.innerHTML = `<span style="color:${diffColor(q.level)}">[${q.level}]</span> ${esc(q.name)}${questComplete(qid) ? ' <span class="tt-gold">(Complete)</span>' : ''}`;
    d.onclick = () => { qlSel = qid; renderQuestLog(); };
    list.appendChild(d);
  }
  const det = $('qlDetail');
  if (!qlSel) { det.innerHTML = ''; return; }
  const q = QUESTS[qlSel];
  det.innerHTML = `<h3>${esc(q.name)}</h3><div class="qtext">${esc(q.text).replace(/\n/g, '<br>')}</div>
    <h4>Objectives</h4>${objectivesHtml(qlSel)}${!q.obj.length ? `<div>Speak with ${esc(NPCS[q.turnin].name)}.</div>` : ''}
    ${rewardsHtml(q, false)}
    <button class="btn" id="qlAbandon">Abandon Quest</button>`;
  $('qlAbandon').onclick = () => { abandonQuest(qlSel); qlSel = null; };
  bindRewardTips(det);
}
function objectivesHtml(qid) {
  const q = QUESTS[qid];
  return q.obj.map((o, i) => { const n = objProgress(qid, i); return `<div class="${n >= o.count ? 'odone' : ''}">• ${esc(o.label)}: ${n}/${o.count}</div>`; }).join('');
}
function rewardsHtml(q, selectable) {
  const p = G.player;
  const items = q.rewards ? q.rewards[p.cls] : [];
  let h = '<h4>Rewards</h4>';
  if (items && items.length) {
    h += `<div class="tt-dim">${items.length > 1 ? 'Choose one:' : 'You will receive:'}</div><div class="rewards">`;
    items.forEach((id, i) => { h += `<div class="reward ${selectable && i === rewardChoice ? 'sel' : ''}" data-item="${id}" data-idx="${i}"><div class="slot">${slotHtml(id, 1)}</div><span style="color:${QUALITY[ITEMS[id].q]}">${esc(ITEMS[id].name)}</span></div>`; });
    h += '</div>';
  }
  h += `<div>Experience: <b>${p.level >= MAX_LEVEL ? 0 : q.xp}</b>${q.money ? ' &nbsp; Money: ' + moneyStr(q.money) : ''}</div>`;
  return h;
}
function bindRewardTips(root) {
  root.querySelectorAll('.reward').forEach(el => bindTip(el, () => itemTip(el.dataset.item)));
}

export function refreshTracker() {
  const p = G.player, el = $('tracker');
  const ids = Object.keys(p.quests);
  if (!ids.length) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="trTitle">${svgIcon('scroll', '#e8d8b0')}Quests</div>` + ids.map(qid => {
    const q = QUESTS[qid];
    const done = questComplete(qid);
    let h = `<div class="trQ"><div class="trName ${done ? 'done' : ''}">${esc(q.name)}</div>`;
    if (done) h += `<div class="trObj odone">- Return to ${esc(NPCS[q.turnin].name)}</div>`;
    else h += q.obj.map((o, i) => `<div class="trObj">- ${esc(o.label)}: ${objProgress(qid, i)}/${o.count}</div>`).join('');
    return h + '</div>';
  }).join('');
}

// ---------------- NPC dialog ----------------
let npcView = 'main', npcQuest = null, rewardChoice = 0;
// ---------------- spoken dialogue ----------------
let spokenKey = null, greeted = false;
const GUARD_VOICE = { gender: 'male', pitch: 0.85, rate: 1.0 };
export function voiceOf(u) { return (u.def && u.def.voice) || u.voice || (u.role === 'guard' ? { ...GUARD_VOICE, id: 'guard' } : { gender: 'male' }); }
function noVoices() { chat('No speech voices are available in this browser, so quest givers stay silent. On Linux, install speech-dispatcher; most Windows, macOS and Chrome setups have voices built in.', 'sys'); }
/**
 * Read a line aloud in the NPC's voice, once per distinct dialogue page. `clip` is the id of the
 * pre-recorded line (see tools/voice-lines.mjs); without one, browser speech reads `text`.
 */
export function talk(u, key, text, clip = key) {
  if (key && key === spokenKey) return;
  if (key && key.startsWith('greet:') && greeted) return; // don't greet again after a quest conversation
  spokenKey = key; greeted = true;
  say(clip, text, { id: u.npcId || u.name, ...voiceOf(u) }, { onMissing: noVoices });
}

export function openNpc(n) {
  G.npcOpen = n; npcView = 'main'; npcQuest = null; spokenKey = null; greeted = false;
  const list = npcQuests(n.npcId);
  // jump straight into the only relevant quest if there's exactly one and no vendor
  if (list.length === 1 && !n.def.vendor && !TRAINERS[n.npcId] && list[0].st !== 'active') { npcView = 'quest'; npcQuest = list[0].qid; rewardChoice = 0; }
  toggleWindow('npcWin', true);
  renderNpc();
}
/** Right-clicking a bag item sells it while a vendor is open, and uses or equips it otherwise. */
function useOrSell(i) { if (vendorOpen()) sellItem(i); else useBagItem(i); }
export function vendorOpen() { return $('npcWin').style.display === 'block' && npcView === 'vendor'; }
function renderNpc() {
  const n = G.npcOpen; if (!n) return;
  const el = $('npcBody');
  $('npcTitle').innerHTML = `${esc(n.name)} <span class="voiceBtn" id="npcVoice" title="Read aloud (V toggles voices)">${svgIcon(voiceOn ? 'speaker' : 'mute', '#e8d8b0', 18)}</span>`;
  $('npcVoice').onclick = () => { if (isSpeaking()) stopVoice(); else replayLast(); };
  if (npcView === 'main') {
    const list = npcQuests(n.npcId);
    let h = `<div class="qtext">${esc(n.def.greet)}</div>`;
    talk(n, 'greet:' + n.name, n.def.greet, n.def.guard ? 'guard:greet' : 'greet:' + n.npcId);
    if (list.length) {
      h += '<h4>Quests</h4>';
      for (const { qid, st } of list) {
        const icon = st === 'available' ? '<span class="qi y">!</span>' : st === 'complete' ? '<span class="qi y">?</span>' : '<span class="qi g">?</span>';
        h += `<div class="npcOpt" data-q="${qid}">${icon} ${esc(QUESTS[qid].name)}</div>`;
      }
    }
    if (n.def.vendor) h += `<div class="npcOpt" data-v="1"><span class="qi">${svgIcon('cart', '#ffd870', 16)}</span> Let me browse your goods.</div>`;
    const tr = TRAINERS[n.npcId];
    if (tr) {
      const opts = trainOptions(tr);
      if (opts.length) {
        h += '<h4>Professions</h4>';
        for (const o of opts) h += `<div class="npcOpt" data-train="${o.id}" data-rank="${o.rank}" style="${o.ok ? '' : 'opacity:.55'}"><span class="qi">${iconSpec(PROFESSIONS[o.id].icon)}</span> ${esc(o.label)} <span style="margin-left:auto">${moneyStr(o.cost)}</span></div>${o.ok ? '' : `<div class="tt-dim" style="padding-left:32px">(${esc(o.why)})</div>`}`;
      } else h += `<div class="tt-dim" style="margin-top:8px">${tr.profs.map(id => PROFESSIONS[id].name).join(' & ')}: there's nothing more I can teach you${tr.rank === 0 ? ' here. The masters in Valcrest teach the Journeyman rank' : ''}.</div>`;
    }
    if (n.def.guard) {
      h += '<h4>Directions</h4>';
      for (const id in LANDMARKS) h += `<div class="npcOpt" data-dir="${id}"><span class="qi">${svgIcon('map', '#e8d8b0', 16)}</span> Where is ${esc(LANDMARKS[id].name)}?</div>`;
    }
    el.innerHTML = h;
    el.querySelectorAll('[data-dir]').forEach(o => o.onclick = () => {
      const L = LANDMARKS[o.dataset.dir];
      G.waypoint = { x: L.pos[0], z: L.pos[1], name: L.name };
      chat(`[${n.name}] says: ${directionsLine(L)}`, 'say');

      bubble(n, `${L.name}? That way, ${L.desc}.`);
      sfx('questObj'); toggleWindow('npcWin', false);
      talk(n, null, directionsLine(L), 'guard:dir:' + o.dataset.dir); // after closing, which stops speech
    });
    el.querySelectorAll('[data-train]').forEach(o => o.onclick = () => { train(o.dataset.train, +o.dataset.rank); renderNpc(); });
    el.querySelectorAll('.npcOpt:not([data-dir]):not([data-train])').forEach(o => o.onclick = () => {
      sfx('click');
      if (o.dataset.v) npcView = 'vendor'; else { npcView = 'quest'; npcQuest = o.dataset.q; rewardChoice = 0; }
      renderNpc();
    });
    keyHints($('npcWin'));
  } else if (npcView === 'quest') {
    const qid = npcQuest, q = QUESTS[qid], st = questStatus(qid);
    let h = `<h3>${esc(q.name)}</h3>`;
    if (st === 'available') talk(n, qid + ':offer', q.text);
    else if (st === 'active' && q.prog) talk(n, qid + ':prog', q.prog);
    else if (st === 'complete') talk(n, qid + ':done', q.done);
    if (st === 'available') {
      h += `<div class="qtext">${esc(q.text).replace(/\n/g, '<br>')}</div>`;
      if (q.obj.length) h += '<h4>Objectives</h4>' + q.obj.map(o => `<div>• ${esc(o.label)}: 0/${o.count}</div>`).join('');
      h += rewardsHtml(q, false);
      h += `<div class="btns"><button class="btn" id="npcAccept">Accept</button><button class="btn" id="npcBack">Decline</button></div>`;
    } else if (st === 'active') {
      h += `<div class="qtext">${esc(q.prog)}</div>${objectivesHtml(qid)}<div class="btns"><button class="btn" id="npcBack">Goodbye</button></div>`;
    } else if (st === 'complete') {
      h += `<div class="qtext">${esc(q.done)}</div>`;
      h += rewardsHtml(q, true);
      h += `<div class="btns"><button class="btn" id="npcComplete">Complete Quest</button><button class="btn" id="npcBack">Back</button></div>`;
    } else { npcView = 'main'; return renderNpc(); }
    el.innerHTML = h;
    bindRewardTips(el);
    el.querySelectorAll('.reward').forEach(r => r.onclick = () => { rewardChoice = +r.dataset.idx; sfx('click'); renderNpc(); });
    const acc = $('npcAccept'); if (acc) acc.onclick = () => { acceptQuest(qid); afterQuestAction(qid); };
    const cmp = $('npcComplete'); if (cmp) cmp.onclick = () => { turnInQuest(qid, rewardChoice); afterQuestAction(qid); };
    const back = $('npcBack'); if (back) back.onclick = () => { npcView = 'main'; renderNpc(); };
    keyHints($('npcWin'));
  } else if (npcView === 'vendor') {
    let h = `<div class="tt-dim">Right-click items in your bags to sell them.</div><div class="vendor">`;
    for (const id of n.def.vendor) {
      const it = ITEMS[id];
      h += `<div class="vItem" data-item="${id}"><div class="slot">${slotHtml(id, 1)}</div><div><div style="color:${QUALITY[it.q]}">${esc(it.name)}</div><div>${moneyStr(it.buy)}</div></div></div>`;
    }
    h += `</div><div class="btns"><button class="btn" id="vJunk">Sell All Junk</button><button class="btn" id="npcBack">Back</button></div><div class="tt-dim">Your money: ${moneyStr(G.player.money)}</div>`;
    el.innerHTML = h;
    el.querySelectorAll('.vItem').forEach(v => { bindTip(v, () => itemTip(v.dataset.item, 'Click to buy')); v.onclick = () => buyItem(v.dataset.item); v.oncontextmenu = (e) => { e.preventDefault(); buyItem(v.dataset.item); }; });
    $('vJunk').onclick = () => sellJunk();
    $('npcBack').onclick = () => { npcView = 'main'; renderNpc(); };
    if ($('bagWin').style.display !== 'block') toggleWindow('bagWin', true);
    keyHints($('npcWin'));
  }
}
function afterQuestAction(qid) {
  const n = G.npcOpen;
  const list = npcQuests(n.npcId).filter(x => x.st !== 'active' && x.qid !== qid); // (online, this one's change is still on its way)
  if (list.length) { npcView = 'main'; renderNpc(); } else toggleWindow('npcWin', false);
}

// ---------------- professions ----------------
let profSel = null, recipeSel = null;
export function refreshProfessions() { if ($('profWin').style.display === 'block') renderProfessions(); }
export function nodeTip(n) {
  const c = canGather(n), pr = profOf(n.def.prof);
  return `<div class="tt-title">${esc(n.name)}</div><div style="color:${pr && pr.skill >= n.def.skill ? DIFF_COLOR[difficulty(pr.skill, n.def.skill)] : '#ff3a3a'}">Requires ${PROFESSIONS[n.def.prof].name} (${n.def.skill})</div>${c.ok ? '<div class="tt-green">Right-click to gather</div>' : c.why ? `<div class="tt-dim">${esc(c.why)}</div>` : ''}`;
}
function renderProfessions() {
  const p = G.player, list = $('profList'), det = $('profDetail');
  const known = Object.keys(PROFESSIONS).filter(id => profOf(id));
  if (!known.length) {
    list.innerHTML = '<div class="profEmpty">You have not learned any professions yet.</div>';
    det.innerHTML = `<div class="profEmpty">Professions are taught by trainers:<br>
      • <b>Oda Fernwhistle</b> (Ashford tanner): Herbalism, Tailoring<br>
      • <b>Harlan Steelbrow</b> (Ashford blacksmith): Mining, Blacksmithing<br>
      • <b>Gerta Hollowell</b> (Ashford provisioner): Alchemy<br>
      The masters in Valcrest teach the Journeyman rank once you reach skill 45.<br><br>
      Gather herbs and ore out in the world, then craft potions, elixirs and gear from them.</div>`;
    return;
  }
  if (!profSel || !known.includes(profSel)) { profSel = known.find(id => PROFESSIONS[id].kind === 'craft') || known[0]; recipeSel = null; }
  let h = '';
  for (const id of known) {
    const P = PROFESSIONS[id], pr = profOf(id);
    h += `<div class="profHead ${id === profSel ? 'sel' : ''}" data-prof="${id}">${iconSpec(P.icon)} ${P.name}</div><div class="skillbar"><div class="fill" style="width:${pr.skill / pr.max * 100}%"></div><span>${pr.skill} / ${pr.max}</span></div>`;
    if (id === profSel && P.kind === 'craft') {
      for (const rid of knownRecipes(id)) {
        const r = RECIPES[rid], d = difficulty(pr.skill, r.req), n = craftableCount(rid);
        h += `<div class="recipe ${rid === recipeSel ? 'sel' : ''}" data-recipe="${rid}"><span style="color:${DIFF_COLOR[d]}">${esc(r.name)}</span><span class="cnt">${n ? '[' + n + ']' : ''}</span></div>`;
      }
    }
  }
  list.innerHTML = h;
  list.querySelectorAll('.profHead').forEach(el => el.onclick = () => { profSel = el.dataset.prof; recipeSel = null; sfx('click'); renderProfessions(); });
  list.querySelectorAll('.recipe').forEach(el => el.onclick = () => { recipeSel = el.dataset.recipe; sfx('click'); renderProfessions(); });
  const P = PROFESSIONS[profSel], pr = profOf(profSel);
  if (P.kind === 'gather') {
    const nodes = Object.values(NODES_DEFS()).filter(n => n.prof === profSel).sort((a, b) => a.skill - b.skill);
    det.innerHTML = `<h3>${P.name}</h3><div class="qtext">${esc(P.desc)} Nodes you can gather show on your minimap; right-click them in the world (or press X on a controller).</div>
      <h4>What you can find</h4>${nodes.map(n => `<div style="color:${pr.skill >= n.skill ? DIFF_COLOR[difficulty(pr.skill, n.skill)] : '#ff3a3a'}">• ${esc(n.name)} (skill ${n.skill})</div>`).join('')}
      ${pr.max < 100 ? `<div class="tt-dim" style="margin-top:10px">${PROF_RANKS[0].name} cap is ${pr.max}. A trainer in Valcrest teaches ${PROF_RANKS[1].name} rank (needs skill ${PROF_RANKS[1].minSkill}).</div>` : ''}`;
    return;
  }
  if (!recipeSel) recipeSel = knownRecipes(profSel).find(r => craftableCount(r) > 0 && pr.skill >= RECIPES[r].req) || knownRecipes(profSel)[0];
  const r = RECIPES[recipeSel], why = craftProblem(recipeSel), n = craftableCount(recipeSel);
  let d = `<h3 style="color:${DIFF_COLOR[difficulty(pr.skill, r.req)]}">${esc(r.name)}</h3>`;
  d += `<div class="lootItem" data-item="${r.out}" style="cursor:default"><div class="slot">${slotHtml(r.out, r.n)}</div><span style="color:${QUALITY[ITEMS[r.out].q]}">${esc(ITEMS[r.out].name)}</span></div>`;
  d += `<div class="tt-dim">Requires ${P.name} (${r.req})${r.station === 'forge' ? ' · near a forge and anvil' : ''} · ${r.time}s</div>`;
  d += '<h4>Reagents</h4><div class="mats">';
  for (const id in r.mats) { const have = bagCount(id), need = r.mats[id]; d += `<div class="mat" data-item="${id}"><div class="slot">${slotHtml(id, 1)}</div><div><div style="color:${QUALITY[ITEMS[id].q]}">${esc(ITEMS[id].name)}</div><span class="have ${have < need ? 'short' : ''}">${have}</span> / ${need}</div></div>`; }
  d += '</div>';
  d += `<div class="craftRow"><button class="btn" id="craftOne" ${why ? 'style="filter:grayscale(1) brightness(.7)"' : ''}>Create</button><input id="craftN" type="number" min="1" value="${Math.max(1, n)}"><button class="btn" id="craftAll" ${why ? 'style="filter:grayscale(1) brightness(.7)"' : ''}>Create All</button></div>`;
  if (why) d += `<div style="color:#ff6a5a;margin-top:8px">${esc(why)}</div>`;
  det.innerHTML = d;
  det.querySelectorAll('[data-item]').forEach(el => bindTip(el, () => itemTip(el.dataset.item)));
  $('craftOne').onclick = () => startCraft(recipeSel, 1);
  $('craftAll').onclick = () => startCraft(recipeSel, Math.max(1, parseInt($('craftN').value, 10) || 1));
  $('craftN').onkeydown = (e) => e.stopPropagation();
}

// ---------------- loot ----------------
export function openLoot(m) {
  const el = $('lootList'); el.innerHTML = '';
  $('lootTitle').textContent = m.name;
  m.loot.items.forEach((e, i) => {
    const it = ITEMS[e.id];
    const d = document.createElement('div'); d.className = 'lootItem';
    d.innerHTML = `<div class="slot">${slotHtml(e.id, e.count)}</div><span style="color:${QUALITY[it.q]}">${esc(it.name)}</span>`;
    bindTip(d, () => itemTip(e.id));
    d.onclick = () => { hideTip(); takeLoot(i); };
    el.appendChild(d);
  });
  toggleWindow('lootWin', true);
  keyHints($('lootWin'));
}
export function closeLoot() { $('lootWin').style.display = 'none'; hideTip(); }

export function showDeath(show) { $('deathWin').style.display = show ? 'block' : 'none'; if (show) keyHints($('deathWin')); }

// ---------------- keyboard: the open dialogue's choices and buttons ----------------
// 1-9 pick the choices (loot, a conversation's options, quest rewards, a vendor's goods); E, Enter or
// Space presses the main button (Take All, Accept, Complete, Release Spirit); Q or Backspace goes back.
const shown = (id) => $(id) && $(id).style.display === 'block';
function dialogue() { return shown('deathWin') ? $('deathWin') : shown('lootWin') ? $('lootWin') : shown('npcWin') ? $('npcWin') : null; }
const CHOICES = '.lootItem, .npcOpt, .reward, .vItem';
const MAIN = '#lootAll, #npcAccept, #npcComplete, #btnRelease';
const BACK = '#npcBack';
/** Put the key badges on a dialogue's choices and buttons. */
export function keyHints(w) {
  if (!w) return;
  w.querySelectorAll('.kbd').forEach(k => k.remove());
  const badge = (el, key) => { const k = document.createElement('span'); k.className = 'kbd'; k.textContent = key; el.prepend(k); };
  [...w.querySelectorAll(CHOICES)].slice(0, 9).forEach((el, i) => badge(el, String(i + 1)));
  w.querySelectorAll(MAIN).forEach(el => badge(el, 'E'));
  const back = w.querySelector(BACK); if (back) badge(back, 'Q');
}
/** A key while a dialogue is open: true if it did something there. */
export function dialogueKey(k) {
  const w = dialogue(); if (!w) return false;
  if (k >= '1' && k <= '9') { const el = [...w.querySelectorAll(CHOICES)][+k - 1]; if (el) { el.click(); return true; } return false; }
  if (k === 'e' || k === 'enter' || k === ' ') { const b = w.querySelector(MAIN); if (b) { b.click(); return true; } return false; }
  if (k === 'q' || k === 'backspace') { const b = w.querySelector(BACK); if (b) { b.click(); return true; } return false; }
  return false;
}

// ---------------- per-frame ----------------
let mmTimer = 0;
// ---------------- world events (sim/worldevents.js) ----------------
const EVENT_ICON = '<svg class="evIcon" viewBox="0 0 24 24"><path d="M12 2 L20 5 V11 C20 16.5 16.5 20.5 12 22 C7.5 20.5 4 16.5 4 11 V5 Z" fill="#d8701a" stroke="#2a1204" stroke-width="1.5"/><path d="M12 6.5 V13.5 M12 16.2 V17.4" stroke="#fff3d0" stroke-width="2.4" stroke-linecap="round"/></svg>';
let evTimer = 0, evShown = '';
function updateEventPanel(dt) {
  evTimer -= dt; if (evTimer > 0) return; evTimer = 0.25;
  const el = $('eventPanel'), p = G.player, ev = eventNear(p.pos.x, p.pos.z), st = ev && eventStatus(ev);
  if (!st) { if (evShown) { el.style.display = 'none'; evShown = ''; $('tracker').style.top = ''; } return; }
  const bar = (frac, cls = '') => `<div class="evBar ${cls}"><div style="width:${Math.round(100 * Math.max(0, Math.min(1, frac)))}%"></div></div>`;
  const html = `<div class="evHead">${EVENT_ICON}<div><div class="evName">${esc(st.name)}</div>${st.place ? `<div class="evPlace">Event · ${esc(st.place)}</div>` : ''}</div></div>`
    + (st.time != null ? `<div class="evTime">${Math.floor(Math.max(0, st.time) / 60)}:${String(Math.floor(Math.max(0, st.time) % 60)).padStart(2, '0')}</div>` : '')
    + `<div class="evText">${esc(st.text)}${st.tier ? ` <span style="color:#e8d8b0;font-weight:400">(${st.tier})</span>` : ''}</div>`
    + (st.warm || st.done ? '' : bar(st.frac, st.bar))
    + (st.sub ? `<div class="evSub">${esc(st.sub.text)}</div>${bar(st.sub.frac, st.sub.bar)}` : '');
  el.className = st.done ? (st.ok ? 'done' : 'failed') : '';
  if (html !== evShown) { el.innerHTML = html; evShown = html; }
  el.style.display = 'block';
  $('tracker').style.top = (262 + el.offsetHeight + 10) + 'px';
}
/** Events worth showing on the maps: about to start, or running. */
const liveEvents = () => (G.worldEvents || []).filter(e => e.state === 'warmup' || e.state === 'active');
function drawEventIcon(ctx, x, y, s, pulse) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  if (pulse) { ctx.globalAlpha = 0.35 + 0.25 * Math.sin(performance.now() / 250); ctx.fillStyle = '#ff9a3a'; ctx.beginPath(); ctx.arc(0, 0, 11, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
  ctx.fillStyle = '#d8701a'; ctx.strokeStyle = '#2a1204'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(6.5, -5.5); ctx.lineTo(6.5, 0); ctx.quadraticCurveTo(6, 6, 0, 8.5); ctx.quadraticCurveTo(-6, 6, -6.5, 0); ctx.lineTo(-6.5, -5.5); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = '#fff3d0'; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(0, -4.5); ctx.lineTo(0, 1.5); ctx.moveTo(0, 4); ctx.lineTo(0, 4.6); ctx.stroke();
  ctx.restore();
}

// ---------------- the crosshair, stamina and charge (action combat) ----------------
let lastHp = 0;
function updateCrosshair() {
  const p = G.player, ch = $('crosshair'); if (!ch || !p) return;
  ch.classList.toggle('foe', !!(G.hovered && !G.hovered.dead));
  // stamina: a bar under the crosshair that shows while it isn't full
  const st = $('stamBar'), k = p.maxStam ? p.stam / p.maxStam : 1;
  st.style.opacity = k < 0.995 ? 1 : 0;
  st.firstElementChild.style.width = (k * 100).toFixed(1) + '%';
  st.classList.toggle('low', k < 0.25);
  st.classList.toggle('winded', !!p.winded); // out of breath: no sprinting until it's back to 30%
  // a mage's charging bolt fills a ring
  const a = p.act, ring = $('chargeRing');
  if (a && a.kind === 'cast') { const c = Math.max(0, Math.min(1, (G.t - a.t0 - 0.25) / a.move.charge)); ring.style.opacity = 1; ring.style.background = `conic-gradient(${c >= 1 ? '#ffd27a' : '#ff8a3a'} ${c * 360}deg, rgba(0,0,0,0.25) 0)`; }
  else ring.style.opacity = 0;
  // the hint to click in, when the mouse isn't captured
  $('clickHint').style.display = !document.body.classList.contains('aiming') && !anyWindowOpen() && !p.dead ? 'block' : 'none';
  if (p.hp < lastHp - 0.5) { ch.classList.remove('hurt'); void ch.offsetWidth; ch.classList.add('hurt'); }
  lastHp = p.hp;
}
on('hit', (tgt, o) => { if (o && o.src === G.player && tgt !== G.player) { const ch = $('crosshair'); if (ch) { ch.classList.remove('hitmark'); void ch.offsetWidth; ch.classList.add('hitmark'); } } });

export function updateUI(camera, dt) {
  updateEventPanel(dt);
  updateCrosshair();
  updateFrames();
  updateActionBar();
  updateCastBar();
  updatePlates(camera);
  updateFloaters(camera);
  mmTimer -= dt;
  if (mmTimer <= 0) { mmTimer = 0.1; updateMinimap(); if ($('mapWin').style.display === 'block') drawWorldMap(); }
}

export function initUI() {
  document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = svgIcon(el.dataset.icon, '#e8d8b0'); });
  $('btnRelease').onclick = () => releaseSpirit();
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => toggleWindow(b.dataset.close, false));
  document.querySelectorAll('[data-toggle]').forEach(b => b.onclick = () => toggleWindow(b.dataset.toggle));
  $('lootAll').onclick = () => { hideTip(); takeAllLoot(); };
  $('pRes').className = 'fill ' + (G.player.cls === 'mage' ? 'res-mana' : 'res-stam');
  const [pg, pc] = portraitFor(G.player); $('pIcon').innerHTML = svgIcon(pg, pc);
  buildActionBar();
  updateXP();
  refreshAll();
}

export function xpForMob(m) { return mobXP(m); }
export { bagCount };
import { NODES as _NODES } from './sim/data.js';
const NODES_DEFS = () => _NODES;
