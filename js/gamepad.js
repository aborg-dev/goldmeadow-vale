// Gamepad support (standard / Xbox-style mapping — what Steam Input presents for a Steam Controller).
//
// Left stick  move (camera-relative)                            Right stick  camera / aim
// RT          attack (hold to charge a mage's bolt)             LT           block / ward (a late block parries)
// RB          heavy attack                                      B            dodge (roll / blink) · in menus: back
// A           jump  · in menus: select                          X            use: talk, loot, collect
// D-pad       skills 1-4 · in menus: navigate                    Y / LB + A   skills 5 / 6
// LB + D-pad  Character / Bags / Map / Quest log                LB + B       settings
// Start       bags                                              Back         quest log · in menus: switch window
// L3          sprint (or autorun, held)                         R3           reset camera behind you
import { G, useAbility, setTarget, openLoot, startCollect, objectUsable, dist2d, err } from './sim/game.js';
import * as UI from './ui.js';
import { CLASSES } from './sim/data.js';

const B = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const ABILITY_BUTTONS = [B.UP, B.RIGHT, B.DOWN, B.LEFT, B.Y];
export const PAD_LABELS = ['↑', '→', '↓', '←', 'Y', 'LB+A'];
const DEADZONE = 0.2;
const WIN_ORDER = ['deathWin', 'lootWin', 'npcWin', 'optWin', 'bagWin', 'charWin', 'questWin', 'profWin', 'helpWin', 'mapWin'];
const FOCUSABLE = '.classCard, .btn, .npcOpt, .reward, .vItem, .lootItem, #bagGrid > .slot, .eqrow, .qlItem, .profHead, .recipe, .optTab, .optBtn, .optStep';

const $ = (id) => document.getElementById(id);
let hooks = null, prev = [], usingPad = false, winCycle = 0;
let focusEl = null, focusIdx = 0, focusContainer = null;
let queued = null;

export function initGamepad(h) {
  hooks = h;
  addEventListener('gamepadconnected', (e) => {
    const gp = e.gamepad;
    console.info('[gamepad] connected', gp.index, gp.id, gp.mapping);
    if (hooks.started()) {
      UI.chat(`Controller connected: ${gp.id}`, 'sys');
      if (gp.mapping !== 'standard') UI.chat('This controller is not using the standard layout. For a Steam Controller, run Steam and use the "Gamepad" Steam Input template.', 'sys');
    }
    setUsingPad(true);
  });
  addEventListener('gamepaddisconnected', () => { if (hooks.started()) UI.chat('Controller disconnected.', 'sys'); });
}

export function setUsingPad(on) {
  if (on === usingPad) return;
  usingPad = on;
  document.body.classList.toggle('pad', on);
  UI.setPadLabels(on ? PAD_LABELS : null);
  if (!on) clearFocus();
}
export function isUsingPad() { return usingPad; }

// Pick the controller the player is actually using. On Linux a Steam Controller can show up twice:
// as the raw HID device (non-standard mapping, mostly dead inputs while Steam owns it) and as Steam's
// virtual Xbox pad (standard mapping). Prefer a standard-mapped pad, and among those the one with
// the most recent input; stick with a pad once it has been used.
let activeIdx = -1;
function listPads() {
  try { return navigator.getGamepads ? [...navigator.getGamepads()].filter(p => p && p.connected) : []; } catch (e) { return []; }
}
function hasInput(p) {
  return p.buttons.some(b => b && (b.pressed || b.value > 0.5)) || p.axes.slice(0, 4).some(a => Math.abs(a) > 0.5);
}
function getPad() {
  const pads = listPads();
  if (!pads.length) { activeIdx = -1; return null; }
  const touched = pads.find(p => hasInput(p) && (p.mapping === 'standard' || !pads.some(q => q.mapping === 'standard')));
  if (touched) activeIdx = touched.index;
  const cur = pads.find(p => p.index === activeIdx);
  if (cur) return cur;
  return pads.find(p => p.mapping === 'standard') || pads[0];
}

// live info for the help window (what the browser actually sees)
export function padDiagnostics() {
  if (!window.isSecureContext) return 'The browser blocks controllers on this address. Open the game at http://localhost:8000 instead of an IP address or other hostname.';
  if (!navigator.getGamepads) return 'This browser does not support the Gamepad API.';
  const pads = listPads();
  if (!pads.length) return 'No controller detected. Press a button on the controller while this page is focused. With a Steam Controller, Steam must be running and the browser needs the "Gamepad" Steam Input template (see README); in plain desktop mode it only acts as a mouse and keyboard.';
  return pads.map(p => {
    const btns = p.buttons.map((b, i) => (b.pressed || b.value > 0.5) ? i : null).filter(x => x !== null);
    const ax = p.axes.slice(0, 4).map(a => a.toFixed(2)).join(' ');
    return `#${p.index}${p.index === activeIdx ? ' (in use)' : ''}: ${p.id} — mapping: ${p.mapping || 'non-standard'} — buttons held: ${btns.join(',') || 'none'} — sticks: ${ax}`;
  }).join('\n');
}
function axis(v) { if (!v || Math.abs(v) < DEADZONE) return 0; return (v - Math.sign(v) * DEADZONE) / (1 - DEADZONE); }

// ---------------- menu navigation ----------------
function menuContainer() {
  if (!hooks.started()) return $('createScreen');
  const open = WIN_ORDER.filter(id => $(id).style.display === 'block');
  if (!open.length) return null;
  // modal-ish windows always take priority
  if (open[0] === 'deathWin' || open[0] === 'lootWin') return $(open[0]);
  if (winCycle >= open.length) winCycle = 0;
  return $(open[winCycle]);
}
function focusables(c) {
  return [...c.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null && !(el.matches('#bagGrid > .slot') && !el.children.length));
}
function clearFocus() {
  if (focusEl) { focusEl.classList.remove('padfocus'); focusEl.dispatchEvent(new MouseEvent('mouseleave')); }
  focusEl = null;
}
function setFocus(el) {
  if (el === focusEl) { if (el && !el.classList.contains('padfocus')) el.classList.add('padfocus'); return; }
  clearFocus();
  focusEl = el;
  if (!el) return;
  el.classList.add('padfocus');
  el.scrollIntoView({ block: 'nearest' });
  const r = el.getBoundingClientRect();
  el.dispatchEvent(new MouseEvent('mouseenter', { clientX: r.right, clientY: r.top + r.height / 2 }));
}
function updateFocus(c) {
  if (!usingPad || !c) { clearFocus(); focusContainer = c; return []; }
  const list = focusables(c);
  if (c !== focusContainer) { focusContainer = c; focusIdx = 0; }
  const i = list.indexOf(focusEl);
  if (i >= 0) focusIdx = i; else focusIdx = Math.min(focusIdx, list.length - 1);
  setFocus(list.length ? list[Math.max(0, focusIdx)] : null);
  return list;
}
function navigate(list, dx, dy) {
  if (!list.length) return;
  if (!focusEl) { setFocus(list[0]); return; }
  const r0 = focusEl.getBoundingClientRect(), x0 = r0.left + r0.width / 2, y0 = r0.top + r0.height / 2;
  let best = null, bs = 1e9;
  for (const el of list) {
    if (el === focusEl) continue;
    const r = el.getBoundingClientRect(), vx = r.left + r.width / 2 - x0, vy = r.top + r.height / 2 - y0;
    const along = vx * dx + vy * dy;
    if (along <= 4) continue;
    const score = along + Math.abs(vx * dy - vy * dx) * 2.5;
    if (score < bs) { bs = score; best = el; }
  }
  if (!best) { const i = list.indexOf(focusEl); best = list[(i + (dx + dy > 0 ? 1 : -1) + list.length) % list.length]; }
  focusIdx = list.indexOf(best);
  setFocus(best);
}
function activate() {
  const el = focusEl; if (!el) return;
  if (el.matches('#bagGrid > .slot, .eqrow')) el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  else el.click();
}

// ---------------- world interaction ----------------
/** Use whatever's nearest: talk, loot, collect (the E key and the X button). */
export function interact() {
  const p = G.player; if (!p || p.dead) return;
  const t = G.target;
  if (t && t.kind === 'npc' && dist2d(p.pos, t.pos) <= 6) return UI.openNpc(t);
  if (t && t.kind === 'mob' && t.dead && t.loot && dist2d(p.pos, t.pos) <= 6) return openLoot(t);
  let best = null, bd = 1e9;
  const consider = (kind, o, range) => { const d = dist2d(p.pos, o.pos); if (d <= range && d < bd) { bd = d; best = { kind, o }; } };
  for (const n of G.npcs) consider('npc', n, 6);
  for (const c of G.citizens || []) if (c.role === 'guard') consider('guard', c, 5);
  for (const m of G.mobs) if (m.dead && m.loot && !m.hidden) consider('loot', m, 6);
  for (const o of G.objects) if (objectUsable(o)) consider('obj', o, 5);
  for (const n of G.nodes || []) if (objectUsable(n)) consider('obj', n, 5);
  if (best) {
    if (best.kind === 'npc') { setTarget(best.o); UI.openNpc(best.o); }
    else if (best.kind === 'guard') { setTarget(best.o); UI.openNpc(best.o); }
    else if (best.kind === 'loot') { setTarget(best.o); openLoot(best.o); }
    else startCollect(best.o);
    return;
  }
  err('Nothing to interact with');
}

function tryAbility(i) {
  const id = CLASSES[G.player.cls].abilities[i];
  if (id) useAbility(id);
}

// ---------------- per-frame poll ----------------
let diagTick = 0;
function updateDiag() {
  if (++diagTick % 12) return;
  for (const id of ['padDiag', 'padDiagCreate']) {
    const el = $(id); if (!el || el.offsetParent === null) continue;
    const txt = padDiagnostics();
    if (el.textContent !== txt) el.textContent = txt;
  }
}
export function pollGamepad() {
  updateDiag();
  const out = { fwd: 0, strafe: 0, lookX: 0, lookY: 0, jump: false, moving: false, active: false, attack: false, attackUp: false, heavy: false, block: false, dodge: false, sprint: false };
  const gp = getPad();
  if (!gp) { prev = []; return out; }
  const now = gp.buttons.map(b => !!b && (b.pressed || b.value > 0.5));
  const pressed = (i) => now[i] && !prev[i];
  const lx = axis(gp.axes[0]), ly = axis(gp.axes[1]), rx = axis(gp.axes[2]), ry = axis(gp.axes[3]);
  if (now.some(Boolean) || lx || ly || rx || ry) setUsingPad(true);
  out.active = usingPad;

  const c = usingPad ? menuContainer() : null;
  const list = updateFocus(c);
  const menu = !!c && list.length > 0;

  if (!hooks.started()) {
    if (menu) {
      if (pressed(B.UP)) navigate(list, 0, -1); if (pressed(B.DOWN)) navigate(list, 0, 1);
      if (pressed(B.LEFT)) navigate(list, -1, 0); if (pressed(B.RIGHT)) navigate(list, 1, 0);
      if (pressed(B.A) || pressed(B.START)) activate();
    }
    prev = now; return out;
  }

  const lb = now[B.LB];
  // movement & camera always work
  out.fwd = -ly; out.strafe = lx; out.lookX = rx; out.lookY = ry;
  out.moving = !!(lx || ly);

  if (menu) {
    if (pressed(B.UP)) navigate(list, 0, -1); if (pressed(B.DOWN)) navigate(list, 0, 1);
    if (pressed(B.LEFT)) navigate(list, -1, 0); if (pressed(B.RIGHT)) navigate(list, 1, 0);
    if (pressed(B.A)) activate();
    if (pressed(B.BACK)) { winCycle++; focusContainer = null; }
  } else {
    if (pressed(B.A) && !lb) out.jump = true;
    if (lb && pressed(B.A)) tryAbility(5);
    // combat
    if (pressed(B.RT)) out.attack = true;
    if (!now[B.RT] && prev[B.RT]) out.attackUp = true;
    out.block = !!now[B.LT];
    if (pressed(B.RB)) out.heavy = true;
    out.sprint = !!now[B.L3];
    if (lb) {
      if (pressed(B.UP)) UI.toggleWindow('charWin');
      if (pressed(B.RIGHT)) UI.toggleWindow('bagWin');
      if (pressed(B.DOWN)) UI.toggleWindow('mapWin');
      if (pressed(B.LEFT)) UI.toggleWindow('questWin');
    }
    if (pressed(B.BACK)) UI.toggleWindow(lb ? 'mapWin' : 'questWin');
  }
  // abilities: triggers & RB always; d-pad only outside menus and without LB
  ABILITY_BUTTONS.forEach((btn, i) => {
    const isDpad = btn >= B.UP;
    if (isDpad && (menu || lb)) return;
    if (btn === B.Y && lb) return;
    if (pressed(btn)) tryAbility(i);
  });
  if (pressed(B.B)) {
    if (c && c.id !== 'deathWin') UI.toggleWindow(c.id, false);
    else if (lb) hooks.escape();
    else out.dodge = true;
    winCycle = 0;
  }
  if (pressed(B.X)) interact();
  if (pressed(B.Y) && lb) UI.toggleWindow('profWin');
  if (pressed(B.START)) UI.toggleWindow(lb ? 'charWin' : 'bagWin');
  if (pressed(B.L3) && lb) hooks.toggleAutorun();
  if (pressed(B.R3)) hooks.resetCamera();
  prev = now;
  return out;
}
