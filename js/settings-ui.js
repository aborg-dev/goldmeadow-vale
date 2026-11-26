// The Settings window (O, Esc, or the gear button): tabs of options built from one table, so each
// option is a single line here. Every control is a button (sliders also get − and +), so the window
// works with a mouse and with a controller's D-pad and A button alike.
import { settings, setSetting, resetSettings, applyPreset } from './settings.js';

const pct = (v) => Math.round(v * 100) + '%';
const PAGES = {
  Graphics: [
    { k: 'quality', label: 'Quality', type: 'choice', opts: [['high', 'High'], ['low', 'Low']], set: applyPreset,
      hint: 'Bloom, light shafts, colour grade and anti-aliasing. Also sets shadows and grass. (G)' },
    { k: 'resolution', label: 'Resolution', type: 'choice', opts: [[0.5, '50%'], [0.75, '75%'], [1, '100%']], hint: 'Lower renders fewer pixels: faster, but softer.' },
    { k: 'shadows', label: 'Shadows', type: 'choice', opts: [['high', 'High'], ['low', 'Low'], ['off', 'Off']] },
    { k: 'grass', label: 'Grass', type: 'toggle' },
    { k: 'fov', label: 'Field of view', type: 'range', min: 50, max: 90, step: 5, fmt: (v) => v + '°' },
    { k: 'fps', label: 'FPS counter', type: 'toggle', hint: 'Frames per second, frame time and draw calls at the top of the screen. (F3)' },
  ],
  Sound: [
    { k: 'master', label: 'Master volume', type: 'range', min: 0, max: 1, step: 0.05, fmt: pct },
    { k: 'effects', label: 'Effects', type: 'range', min: 0, max: 1, step: 0.05, fmt: pct },
    { k: 'ambience', label: 'Ambience', type: 'range', min: 0, max: 1, step: 0.05, fmt: pct, hint: 'Wind, birds, water, campfires, the city crowd.' },
    { k: 'music', label: 'Music', type: 'range', min: 0, max: 1, step: 0.05, fmt: pct, hint: 'N turns the music off and on.' },
    { k: 'voice', label: 'Voices', type: 'range', min: 0, max: 1, step: 0.05, fmt: pct },
    { k: 'voices', label: 'Read quests aloud', type: 'toggle', hint: 'Quest givers and townsfolk speak their lines. (V)' },
  ],
  Interface: [
    { k: 'floatText', label: 'Damage numbers', type: 'toggle', hint: 'Floating damage, healing and experience numbers.' },
    { k: 'nameplates', label: 'Nameplates', type: 'toggle', hint: 'Names over everyone nearby. Off: only your target and whoever you are talking to.' },
    { k: 'bubbles', label: 'Speech bubbles', type: 'toggle', hint: 'Lines people say also appear above their heads (they are always in the chat).' },
  ],
  Controls: [
    { k: 'mouseSpeed', label: 'Mouse camera speed', type: 'range', min: 0.3, max: 2, step: 0.1, fmt: (v) => v.toFixed(1) + '×' },
    { k: 'padSpeed', label: 'Controller camera speed', type: 'range', min: 0.3, max: 2, step: 0.1, fmt: (v) => v.toFixed(1) + '×' },
    { k: 'invertY', label: 'Invert camera up/down', type: 'toggle' },
  ],
};
let page = 'Graphics';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const round = (v, step) => +(Math.round(v / step) * step).toFixed(3);

function control(o) {
  const v = settings[o.k];
  if (o.type === 'toggle') return `<div class="optSeg">${[[true, 'On'], [false, 'Off']].map(([val, t]) => `<button class="optBtn${v === val ? ' sel' : ''}" data-k="${o.k}" data-v="${val}">${t}</button>`).join('')}</div>`;
  if (o.type === 'choice') return `<div class="optSeg">${o.opts.map(([val, t]) => `<button class="optBtn${v === val ? ' sel' : ''}" data-k="${o.k}" data-v="${val}">${t}</button>`).join('')}</div>`;
  return `<div class="optRange"><button class="optStep" data-k="${o.k}" data-d="-1" aria-label="Less">−</button>`
    + `<input type="range" data-k="${o.k}" min="${o.min}" max="${o.max}" step="${o.step}" value="${v}" aria-label="${esc(o.label)}">`
    + `<button class="optStep" data-k="${o.k}" data-d="1" aria-label="More">+</button><span class="optVal">${o.fmt(v)}</span></div>`;
}

export function renderSettings() {
  const win = $('optWin');
  $('optTabs').innerHTML = Object.keys(PAGES).map(p => `<button class="optTab${p === page ? ' sel' : ''}" data-page="${p}">${p}</button>`).join('');
  $('optBody').innerHTML = PAGES[page].map(o => `<div class="optRow"><div class="optLabel">${esc(o.label)}${o.hint ? `<div class="optHint">${esc(o.hint)}</div>` : ''}</div>${control(o)}</div>`).join('');
  if (win.dataset.wired) return;
  win.dataset.wired = '1';
  const find = (k) => PAGES[page].find(o => o.k === k);
  const parse = (o, s) => (o.type === 'toggle' ? s === 'true' : typeof o.opts[0][0] === 'number' ? Number(s) : s);
  win.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.page) { page = b.dataset.page; renderSettings(); return; }
    if (b.id === 'optReset') { resetSettings(); renderSettings(); return; }
    if (b.id === 'optDone') { win.querySelector('[data-close]').click(); return; }
    const o = find(b.dataset.k); if (!o) return;
    if (b.classList.contains('optBtn')) { const v = parse(o, b.dataset.v); (o.set || ((x) => setSetting(o.k, x)))(v); }
    else if (b.classList.contains('optStep')) setSetting(o.k, round(Math.min(o.max, Math.max(o.min, settings[o.k] + o.step * Number(b.dataset.d))), o.step));
    renderSettings();
  });
  // sliders apply while dragging; only the number next to them needs updating
  win.addEventListener('input', (e) => {
    const o = e.target.dataset && find(e.target.dataset.k); if (!o) return;
    setSetting(o.k, round(Number(e.target.value), o.step));
    e.target.parentElement.querySelector('.optVal').textContent = o.fmt(settings[o.k]);
  });
}
