// Synthesized audio (no sound files): layered sound effects through a shared reverb, positional
// panning/attenuation for things happening around you, an ambient soundscape (wind, birds, water,
// campfires) and soft generative music that picks up a drum pulse in combat.
import { settings, setSetting, onSetting } from './settings.js';
let ctx = null, master = null, sfxBus = null, ambBus = null, musBus = null, verbIn = null;
export let muted = false;
export let musicOn = settings.music > 0;

// bus levels: the settings scale the game's normal mix (1 = as designed)
const masterLevel = () => (muted ? 0 : 0.55 * settings.master);
const musicLevel = () => 0.5 * settings.music * (ducked ? 0.3 : 1);
const ambLevel = () => 0.55 * settings.ambience * (ducked ? 0.55 : 1);
function applyLevels(fade = 0.1) {
  if (!ctx) return;
  const t = ctx.currentTime;
  if (master) master.gain.setTargetAtTime(masterLevel(), t, fade);
  if (sfxBus) sfxBus.gain.setTargetAtTime(settings.effects, t, fade);
  if (ambBus) ambBus.gain.setTargetAtTime(ambLevel(), t, fade);
  if (musBus) musBus.gain.setTargetAtTime(musicLevel(), t, fade);
}
onSetting((k) => { if (k === 'music') musicOn = settings.music > 0; if (['master', 'effects', 'ambience', 'music'].includes(k)) applyLevels(); });

export function setMuted(m) { muted = m; applyLevels(0.05); }
let ducked = false;
/** Lower music and ambience while someone is talking. */
export function duck(on) { ducked = on; applyLevels(0.25); }
let lastMusic = 1;
/** The N key: music off, or back to the volume it had. */
export function setMusic(on) {
  if (!on && settings.music > 0) lastMusic = settings.music;
  setSetting('music', on ? lastMusic || 1 : 0);
}

function makeIR(c, secs = 2.4, decay = 3) {
  const len = Math.floor(c.sampleRate * secs), b = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay) * (i < 200 ? i / 200 : 1);
  }
  return b;
}
let noiseBuf = null, brownBuf = null;
function ac() {
  if (!ctx) {
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
      master = ctx.createGain(); master.gain.value = masterLevel();
      master.connect(comp); comp.connect(ctx.destination);
      const verb = ctx.createConvolver(); verb.buffer = makeIR(ctx);
      const verbOut = ctx.createGain(); verbOut.gain.value = 0.5; verb.connect(verbOut); verbOut.connect(master);
      verbIn = ctx.createGain(); verbIn.gain.value = 1; verbIn.connect(verb);
      const bus = (vol, wet) => { const g = ctx.createGain(); g.gain.value = vol; g.connect(master); if (wet) { const s = ctx.createGain(); s.gain.value = wet; g.connect(s); s.connect(verbIn); } return g; };
      sfxBus = bus(settings.effects, 0.16); ambBus = bus(ambLevel(), 0.25); musBus = bus(musicLevel(), 0.7);
      const n = ctx.sampleRate * 2;
      noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      brownBuf = ctx.createBuffer(1, n, ctx.sampleRate); const e = brownBuf.getChannelData(0); let last = 0;
      for (let i = 0; i < n; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; e[i] = last * 3.5; }
    } catch (e) { ctx = null; return null; }
  }
  if (ctx.state === 'suspended' && !(window.OfflineAudioContext && ctx instanceof OfflineAudioContext)) ctx.resume();
  return ctx;
}

// ---------- building blocks ----------
const rnd = (a, b) => a + Math.random() * (b - a);
/** Output node for one sound: gain + stereo pan into a bus. */
function out(bus, vol = 1, pan = 0) {
  const g = ctx.createGain(); g.gain.value = vol;
  if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); p.connect(bus); }
  else g.connect(bus);
  return g;
}
function env(g, t, a, peak, dur, curve = 'exp') {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
  else g.gain.linearRampToValueAtTime(0.0001, t + a + dur);
}
function osc(dst, t, { type = 'sine', f = 440, f1 = 0, dur = 0.3, a = 0.005, vol = 0.3, detune = 0, slide = 'exp' } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = detune;
  if (f1) { if (slide === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + a + dur); else o.frequency.linearRampToValueAtTime(f1, t + a + dur); }
  env(g, t, a, vol, dur);
  o.connect(g); g.connect(dst); o.start(t); o.stop(t + a + dur + 0.05);
  return o;
}
function noise(dst, t, { dur = 0.2, a = 0.003, vol = 0.3, type = 'bandpass', f = 1000, f1 = 0, q = 1, brown = false, curve = 'exp' } = {}) {
  const s = ctx.createBufferSource(); s.buffer = brown ? brownBuf : noiseBuf;
  s.playbackRate.value = rnd(0.9, 1.1);
  const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
  if (f1) fl.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + a + dur);
  const g = ctx.createGain(); env(g, t, a, vol, dur, curve);
  s.connect(fl); fl.connect(g); g.connect(dst);
  s.start(t, Math.random() * 1.5); s.stop(t + a + dur + 0.05);
}
/** Inharmonic metallic partials (swords, coins, armour). */
function metal(dst, t, base, dur, vol, ratios = [1, 1.47, 2.09, 2.56, 3.37, 4.53]) {
  ratios.forEach((r, i) => osc(dst, t, { f: base * r * rnd(0.99, 1.01), dur: dur * (1 - i * 0.1), vol: vol / (1 + i * 0.6), a: 0.001 }));
}
/** Bell / chime: harmonic-ish partials with long decay. */
function bell(dst, t, f, dur, vol) {
  [[1, 1], [2, 0.5], [2.76, 0.3], [5.4, 0.12], [8.9, 0.05]].forEach(([r, k]) => osc(dst, t, { f: f * r, dur: dur * (r > 3 ? 0.4 : 1), vol: vol * k, a: 0.002 }));
}
/** Plucked string (harp/lute-ish). */
function pluck(dst, t, f, dur, vol) {
  const o = ctx.createOscillator(), o2 = ctx.createOscillator(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
  o.type = 'triangle'; o2.type = 'sawtooth'; o.frequency.value = f; o2.frequency.value = f * 1.002;
  const g2 = ctx.createGain(); g2.gain.value = 0.25;
  fl.type = 'lowpass'; fl.frequency.setValueAtTime(f * 8, t); fl.frequency.exponentialRampToValueAtTime(f * 1.5, t + dur * 0.6); fl.Q.value = 2;
  env(g, t, 0.004, vol, dur);
  o.connect(fl); o2.connect(g2); g2.connect(fl); fl.connect(g); g.connect(dst);
  o.start(t); o2.start(t); o.stop(t + dur + 0.1); o2.stop(t + dur + 0.1);
}
/** Soft harp-like note for the background music: rounded sine body, gentle attack, long tail. */
function harp(dst, t, f, dur, vol) {
  const o = ctx.createOscillator(), o2 = ctx.createOscillator(), fl = ctx.createBiquadFilter(), g = ctx.createGain(), g2 = ctx.createGain();
  o.type = 'sine'; o2.type = 'triangle'; o.frequency.value = f; o2.frequency.value = f * 2.001; g2.gain.value = 0.12;
  fl.type = 'lowpass'; fl.frequency.setValueAtTime(f * 3, t); fl.frequency.exponentialRampToValueAtTime(f * 1.2, t + dur * 0.7);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(fl); o2.connect(g2); g2.connect(fl); fl.connect(g); g.connect(dst);
  o.start(t); o2.start(t); o.stop(t + dur + 0.1); o2.stop(t + dur + 0.1);
}
function thump(dst, t, f0, f1, dur, vol) { osc(dst, t, { f: f0, f1, dur, vol, a: 0.002 }); }

/**
 * Dev/test helper: render one sound effect offline (silently, sample-exact) and return its samples.
 * Used to check levels and timing of new sounds without playing anything.
 */
export async function renderSfx(name, opts = {}, secs = 1.2) {
  ac();
  const saved = { ctx, sfxBus, noiseBuf, brownBuf, muted };
  const off = new OfflineAudioContext(1, Math.ceil(48000 * secs), 48000);
  const bus = off.createGain(); bus.connect(off.destination);
  const copy = (b) => { const c = off.createBuffer(1, b.length, b.sampleRate); c.copyToChannel(b.getChannelData(0), 0); return c; };
  ctx = off; sfxBus = bus; noiseBuf = copy(saved.noiseBuf); brownBuf = copy(saved.brownBuf); muted = false;
  try { sfx(name, opts); } finally { ({ ctx, sfxBus, noiseBuf, brownBuf, muted } = saved); }
  return (await off.startRendering()).getChannelData(0);
}

// ---------- melee combat ----------
// A strike is built from layers: the weapon's whoosh, then (on contact) an impact that depends on
// what kind of weapon hit what kind of surface, plus extras for criticals and special moves.
//   weapon: blade | axe | dagger | blunt | staff | fist | bite | claw | gore | pincer
//   target: flesh | leather | cloth | mail | plate | shell | straw
//   outcome: hit | crit | miss | parry      style: normal | heavy | rend | execute | charge
const EDGE = { blade: 1, axe: 1, dagger: 1 }, BEAST = { bite: 1, claw: 1, gore: 1, pincer: 1 };
function whoosh(o, t, weapon, p, k = 1) {
  const W = {
    blade: [3600, 900, 0.17, 0.28, 1.6], dagger: [4800, 1600, 0.09, 0.2, 1.8], axe: [1900, 380, 0.26, 0.36, 1.2],
    blunt: [1500, 320, 0.26, 0.36, 1.1], staff: [1300, 420, 0.22, 0.3, 1.2], fist: [1100, 500, 0.1, 0.14, 1],
  }[weapon];
  if (!W) { // beasts: a sharp intake / snarl instead of a weapon whoosh
    noise(o, t, { dur: 0.13, a: 0.03, vol: 0.12 * k, f: 700 * p, f1: 1300, q: 1.5 });
    return;
  }
  noise(o, t, { dur: W[2], a: W[2] * 0.35, vol: W[3] * k, f: W[0] * p, f1: W[1], q: W[4] });
  if (weapon === 'axe' || weapon === 'blunt') noise(o, t, { dur: W[2] * 1.1, a: W[2] * 0.4, vol: 0.12 * k, type: 'lowpass', f: 300, brown: true });
}
function body(o, t, target, heavy, p, thud = 1) {
  // what the hit sounds like on the surface itself
  if (target === 'mail') { // rings of chain jingle
    for (let i = 0; i < 7; i++) osc(o, t + i * 0.008 + Math.random() * 0.01, { f: rnd(3000, 6500), dur: 0.05 + Math.random() * 0.05, vol: 0.035, a: 0.001 });
    noise(o, t, { dur: 0.06, vol: 0.25, f: 4500, q: 1.5 });
  } else if (target === 'plate') {
    metal(o, t, 640 * p, 0.55, 0.11, [1, 1.52, 2.37, 3.11, 4.2]);
    noise(o, t, { dur: 0.04, vol: 0.3, f: 3500, q: 1 });
  } else if (target === 'shell') { // chitin: a sharp crack over a hollow body
    noise(o, t, { dur: 0.025, vol: 0.55, type: 'highpass', f: 2800 });
    noise(o, t, { dur: 0.16, vol: 0.3, f: 850 * p, q: 8 });
  } else if (target === 'straw') { // training dummy: a soft thwack and rustling straw
    noise(o, t, { dur: 0.09, vol: 0.4, type: 'lowpass', f: 900 });
    noise(o, t + 0.01, { dur: 0.3, a: 0.02, vol: 0.12, type: 'highpass', f: 3200 });
  } else { // flesh / leather / cloth: a slap whose brightness depends on what's on top
    const f = target === 'leather' ? 1300 : target === 'cloth' ? 900 : 1100;
    noise(o, t, { dur: 0.09, vol: 0.34, type: 'lowpass', f: f * p, q: 0.8 });
  }
  osc(o, t, { f: (heavy ? 95 : 125) * p, f1: heavy ? 35 : 50, dur: heavy ? 0.26 : 0.16, vol: (heavy ? 0.6 : 0.42) * thud, a: 0.002 }); // the thud
}
function impact(o, t, weapon, target, heavy, p) {
  const armor = target === 'mail' || target === 'plate';
  if (EDGE[weapon]) {
    if (armor) metal(o, t, (target === 'plate' ? 1500 : 2100) * p, 0.3, 0.07, [1, 1.33, 2.08, 2.9]); // edge skidding on metal
    else if (target !== 'shell' && target !== 'straw') {
      // the cut: a bright tearing hiss plus the faint ring of the edge
      noise(o, t, { dur: weapon === 'dagger' ? 0.06 : 0.1, vol: 0.5, f: 3600 * p, f1: 1900, q: 1.1 });
      noise(o, t + 0.01, { dur: 0.05, vol: 0.22, type: 'highpass', f: 5000 });
      osc(o, t, { f: (weapon === 'dagger' ? 5200 : 4300) * p, dur: 0.12, vol: 0.025, a: 0.001 });
    }
    if (weapon === 'axe') heavy = true;
  } else if (weapon === 'blunt' || weapon === 'fist') {
    if (armor) metal(o, t, 330 * p, 0.25, 0.08, [1, 1.7, 2.6]); // dull clank
    noise(o, t, { dur: 0.18, vol: 0.32, type: 'lowpass', f: 420, brown: true }); // weight
    heavy = weapon === 'blunt';
  } else if (weapon === 'staff') { // knock of hardwood
    for (const [f, d, a] of [[520, 0.12, 0.16], [1290, 0.08, 0.08], [2150, 0.05, 0.04]]) osc(o, t, { f: f * p, dur: d, vol: a, a: 0.001 });
  } else if (weapon === 'bite') { // teeth snapping shut and tearing
    noise(o, t - 0.03, { dur: 0.03, vol: 0.4, f: 3200, q: 2 });
    noise(o, t + 0.02, { dur: 0.16, a: 0.02, vol: 0.28, f: 1300 * p, f1: 650, q: 1.4 });
  } else if (weapon === 'claw') {
    for (let i = 0; i < 3; i++) noise(o, t + i * 0.035, { dur: 0.05, vol: 0.26, f: 2600 * p, f1: 1700, q: 2 });
  } else if (weapon === 'gore') { // tusk: heavy shove and a ripping tear
    heavy = true;
    noise(o, t + 0.03, { dur: 0.2, a: 0.03, vol: 0.25, f: 900 * p, f1: 500, q: 1.2 });
  } else if (weapon === 'pincer') {
    noise(o, t - 0.04, { dur: 0.02, vol: 0.45, f: 3600, q: 4 }); noise(o, t, { dur: 0.02, vol: 0.5, f: 3200, q: 4 });
  }
  // edges cut rather than pound: a lighter thud keeps blades sounding sharp next to clubs and hammers
  body(o, t, target, heavy, p, EDGE[weapon] && weapon !== 'axe' ? 0.55 : 1);
}
function strike(o, t, opts, p) {
  const weapon = opts.weapon || 'blade', target = opts.target || 'flesh', outcome = opts.outcome || 'hit', style = opts.style || 'normal';
  const swingAt = BEAST[weapon] ? 0.02 : 0, hitAt = opts.contact ?? 0.15;
  if (style !== 'charge') whoosh(o, t + swingAt, weapon, p, outcome === 'crit' || style === 'execute' ? 1.25 : 1);
  const th = t + hitAt;
  if (outcome === 'miss') return;
  if (outcome === 'parry') { // steel meets steel
    metal(o, th, 1350 * p, 0.6, 0.12, [1, 1.47, 2.09, 2.73, 3.6]);
    noise(o, th, { dur: 0.05, vol: 0.4, type: 'highpass', f: 4000 });
    return;
  }
  const heavy = outcome === 'crit' || style === 'heavy' || style === 'execute' || style === 'charge';
  if (style === 'charge') { // shoulder slam at the end of a charge
    osc(o, th, { f: 80, f1: 30, dur: 0.35, vol: 0.45, a: 0.002 });
    noise(o, th, { dur: 0.25, vol: 0.3, type: 'lowpass', f: 600, brown: true });
    body(o, th, target, true, p);
    return;
  }
  impact(o, th, weapon, target, heavy, p);
  if (style === 'rend') { // a long tearing pull through the wound
    noise(o, th + 0.03, { dur: 0.32, a: 0.04, vol: 0.28, f: 2200 * p, f1: 800, q: 1.5 });
    noise(o, th + 0.05, { dur: 0.2, vol: 0.18, type: 'lowpass', f: 700 });
  }
  if (outcome === 'crit' || style === 'execute') {
    osc(o, th, { f: 72, f1: 28, dur: 0.45, vol: 0.42, a: 0.003 }); // deep boom under the hit
    if (EDGE[weapon] && target !== 'mail' && target !== 'plate') noise(o, th + 0.04, { dur: 0.1, vol: 0.25, f: 3400 * p, f1: 2000, q: 2 }); // second bite of the edge
    else noise(o, th + 0.02, { dur: 0.22, vol: 0.28, type: 'lowpass', f: 320, brown: true }); // crunch
    if (target !== 'straw') for (let i = 0; i < 4; i++) noise(o, th + 0.02 + Math.random() * 0.09, { dur: 0.015, vol: 0.18, type: 'highpass', f: 2500 }); // cracks
  }
}

// ---------- listener & positional sounds ----------
const L = { x: 0, z: 0, yaw: 0 };
export function setListener(x, z, yaw) { L.x = x; L.z = z; L.yaw = yaw; }
function spatial(pos, range = 45) {
  range = range || 45;
  if (!pos) return { vol: 1, pan: 0 };
  const dx = pos.x - L.x, dz = pos.z - L.z, d = Math.hypot(dx, dz);
  if (d > range) return null;
  const fx = Math.sin(L.yaw), fz = Math.cos(L.yaw); // camera forward on the ground
  const pan = d > 0.5 ? (dx * -fz + dz * fx) / d : 0; // dot with the camera's right vector
  const fall = range > 60 ? 1 / (1 + (d / 40) * (d / 40)) : 1 / (1 + (d / 9) * (d / 9));
  return { vol: fall, pan: pan * Math.min(1, d / 6) * 0.8 };
}

// ---------- the sound library ----------
let castVoice = null;
export function stopCast() {
  if (castVoice && ctx) { castVoice.gain.cancelScheduledValues(ctx.currentTime); castVoice.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05); }
  castVoice = null;
}

/**
 * Play a named sound. opts: { pos } for positional sounds, { vol } to scale, { dur } for casts,
 * { school } for spell sounds, { kind } for creature sounds, { surface } for footsteps.
 */
export function sfx(name, opts = {}) {
  if (muted || !ac()) return;
  const sp = spatial(opts.pos, opts.range); if (!sp) return;
  const t = ctx.currentTime + 0.005 + (opts.delay || 0), v = (opts.vol ?? 1) * sp.vol, o = out(sfxBus, v, sp.pan);
  const p = rnd(0.93, 1.07); // per-play pitch variation keeps repeats from sounding robotic
  switch (name) {
    case 'strike': strike(o, t, opts, p); break;
    case 'swing':
      noise(o, t, { dur: 0.2, a: 0.03, vol: 0.35, f: 2600 * p, f1: 500, q: 1.4 });
      break;
    case 'hit': // blade on flesh/leather: thud + slap + faint ring
      thump(o, t, 160 * p, 55, 0.16, 0.5);
      noise(o, t, { dur: 0.09, vol: 0.45, f: 1400 * p, q: 0.8 });
      noise(o, t, { dur: 0.22, vol: 0.18, type: 'lowpass', f: 600, brown: true });
      metal(o, t + 0.005, 1150 * p, 0.25, 0.05);
      break;
    case 'crit':
      thump(o, t, 140 * p, 40, 0.3, 0.7);
      noise(o, t, { dur: 0.14, vol: 0.6, f: 1100 * p, q: 0.7 });
      noise(o, t, { dur: 0.4, vol: 0.3, type: 'lowpass', f: 500, brown: true });
      metal(o, t, 900 * p, 0.5, 0.09);
      break;
    case 'hurt': // something hits you
      thump(o, t, 110 * p, 45, 0.18, 0.45);
      noise(o, t, { dur: 0.12, vol: 0.32, type: 'lowpass', f: 900 * p, q: 1 });
      break;
    case 'bite':
      noise(o, t, { dur: 0.08, vol: 0.4, f: 2200 * p, q: 2 });
      noise(o, t + 0.05, { dur: 0.1, vol: 0.35, f: 900 * p, q: 1.5 });
      thump(o, t + 0.04, 130, 50, 0.14, 0.35);
      break;
    case 'block':
      metal(o, t, 700 * p, 0.35, 0.12);
      noise(o, t, { dur: 0.06, vol: 0.25, f: 3000, q: 1 });
      break;
    case 'cast': { // a shimmering swell that lasts as long as the cast
      const dur = opts.dur || 1.5, fire = opts.school === 'fire', fr = fire ? 220 : 330;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.22, t + dur * 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.15);
      g.connect(o);
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 7; lg.gain.value = 14; lfo.connect(lg);
      for (const [r, ty] of [[1, 'sine'], [1.5, 'triangle'], [2.01, 'sine'], [3, 'sine']]) {
        const s = ctx.createOscillator(); s.type = ty; s.frequency.setValueAtTime(fr * r, t); s.frequency.linearRampToValueAtTime(fr * r * 1.5, t + dur);
        lg.connect(s.detune); const sg = ctx.createGain(); sg.gain.value = 0.25 / r; s.connect(sg); sg.connect(g); s.start(t); s.stop(t + dur + 0.3);
      }
      noise(g, t, { dur: dur, a: dur * 0.6, vol: fire ? 0.5 : 0.3, type: fire ? 'lowpass' : 'highpass', f: fire ? 700 : 5000, curve: 'lin' });
      lfo.start(t); lfo.stop(t + dur + 0.3);
      if (!opts.pos) { stopCast(); castVoice = g; }
      break;
    }
    case 'launch': { // spell leaves the hand
      const fire = opts.school === 'fire';
      noise(o, t, { dur: 0.35, a: 0.01, vol: 0.45, f: fire ? 900 : 3000, f1: fire ? 300 : 1200, q: 0.9 });
      if (fire) noise(o, t, { dur: 0.3, vol: 0.3, type: 'lowpass', f: 400, brown: true });
      else osc(o, t, { f: 1800 * p, f1: 900, dur: 0.25, vol: 0.08, type: 'triangle' });
      break;
    }
    case 'impact': {
      const s = opts.school;
      if (s === 'frost') {
        for (let i = 0; i < 5; i++) osc(o, t + i * 0.018, { f: rnd(1800, 4200), dur: 0.25, vol: 0.06, type: 'triangle', a: 0.001 });
        noise(o, t, { dur: 0.25, vol: 0.4, type: 'highpass', f: 3500 });
        thump(o, t, 180, 70, 0.15, 0.25);
      } else if (s === 'fire') {
        thump(o, t, 120 * p, 35, 0.35, 0.6);
        noise(o, t, { dur: 0.45, vol: 0.5, type: 'lowpass', f: 1400, f1: 200 });
        for (let i = 0; i < 6; i++) noise(o, t + 0.05 + Math.random() * 0.3, { dur: 0.02, vol: 0.12, type: 'highpass', f: 3000 });
      } else {
        osc(o, t, { f: 600 * p, f1: 150, dur: 0.3, vol: 0.2, type: 'sawtooth' });
        noise(o, t, { dur: 0.25, vol: 0.3, f: 1500, q: 0.8 });
      }
      break;
    }
    case 'fire': // flame burst
      thump(o, t, 90, 30, 0.5, 0.7);
      noise(o, t, { dur: 0.7, a: 0.02, vol: 0.65, type: 'lowpass', f: 2000, f1: 250 });
      for (let i = 0; i < 10; i++) noise(o, t + Math.random() * 0.5, { dur: 0.02, vol: 0.12, type: 'highpass', f: 2500 });
      break;
    case 'frost': // frost nova
      noise(o, t, { dur: 0.9, a: 0.01, vol: 0.45, type: 'highpass', f: 6000, f1: 2000 });
      for (let i = 0; i < 10; i++) osc(o, t + i * 0.03, { f: rnd(1500, 5000), dur: 0.5, vol: 0.05, type: 'sine', a: 0.001 });
      thump(o, t, 200, 60, 0.3, 0.35);
      break;
    case 'thunderfar': // rolling thunder from a storm
      noise(o, t, { dur: 3.5, a: 0.15, vol: 0.55, type: 'lowpass', f: 380, f1: 60, brown: true });
      noise(o, t + 0.05, { dur: 0.4, a: 0.01, vol: 0.35, type: 'lowpass', f: 1500, f1: 300 });
      thump(o, t + 0.1, 55, 28, 1.8, 0.6);
      noise(o, t + 1.2, { dur: 2.5, a: 0.4, vol: 0.3, type: 'lowpass', f: 250, brown: true });
      break;
    case 'thunder': // thunder clap / ground slam
      thump(o, t, 75, 28, 0.7, 0.9);
      noise(o, t, { dur: 1.0, a: 0.005, vol: 0.6, type: 'lowpass', f: 600, f1: 90, brown: true });
      noise(o, t, { dur: 0.12, vol: 0.4, f: 1800, q: 0.6 });
      break;
    case 'shout': { // war horn-ish: buzzy saws through a vocal formant
      const fl = ctx.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = 900; fl.Q.value = 2; fl.connect(o);
      for (const [f, d] of [[147, 0], [220, 6], [294, -5]]) osc(fl, t, { type: 'sawtooth', f: f * 0.9, f1: f, dur: 0.75, a: 0.08, vol: 0.4, detune: d, slide: 'lin' });
      noise(o, t, { dur: 0.6, a: 0.1, vol: 0.12, f: 1200, q: 1 });
      break;
    }
    case 'charge':
      for (let i = 0; i < 5; i++) thump(o, t + i * 0.09, 90, 45, 0.08, 0.3);
      noise(o, t, { dur: 0.5, a: 0.05, vol: 0.4, f: 400, f1: 1800, q: 1.2 });
      break;
    case 'heal':
      [523, 659, 784, 1046].forEach((f, i) => bell(o, t + i * 0.07, f, 1.0, 0.07));
      noise(o, t, { dur: 0.8, a: 0.2, vol: 0.1, type: 'highpass', f: 6000 });
      break;
    case 'ward':
      for (const [f, d] of [[220, 0], [330, 4], [440, -4]]) osc(o, t, { f, dur: 0.9, a: 0.15, vol: 0.12, detune: d, type: 'triangle' });
      bell(o, t + 0.1, 880, 1.0, 0.06);
      break;
    case 'death': // the player dies
      osc(o, t, { type: 'sawtooth', f: 220, f1: 70, dur: 1.2, vol: 0.12 });
      [294, 349, 440].forEach((f, i) => bell(o, t + 0.15 + i * 0.18, f / 2, 1.8, 0.08));
      break;
    case 'kill': // a mob falls over
      thump(o, t + 0.35, 90 * p, 40, 0.25, 0.45);
      noise(o, t + 0.35, { dur: 0.3, vol: 0.25, type: 'lowpass', f: 500, brown: true });
      break;
    case 'coin':
      metal(o, t, 2400 * p, 0.25, 0.09, [1, 1.34, 1.87, 2.4]);
      metal(o, t + 0.07, 2900 * p, 0.3, 0.08, [1, 1.34, 1.87, 2.4]);
      metal(o, t + 0.15, 2600 * p, 0.35, 0.06, [1, 1.34, 1.87, 2.4]);
      break;
    case 'loot':
      noise(o, t, { dur: 0.12, vol: 0.25, f: 2500 * p, q: 0.7 });
      noise(o, t + 0.05, { dur: 0.1, vol: 0.18, f: 1800 * p, q: 0.7 });
      bell(o, t + 0.04, 1318, 0.4, 0.05);
      break;
    case 'equip':
      noise(o, t, { dur: 0.15, vol: 0.35, f: 1200, q: 0.6 });
      metal(o, t + 0.06, 600 * p, 0.3, 0.06);
      noise(o, t + 0.1, { dur: 0.1, vol: 0.2, f: 2200, q: 0.8 });
      break;
    case 'jump':
      noise(o, t, { dur: 0.15, vol: 0.18, f: 700, f1: 1600, q: 0.8 });
      break;
    case 'land':
      thump(o, t, 100, 50, 0.12, 0.3);
      noise(o, t, { dur: 0.12, vol: 0.25, type: 'lowpass', f: 900 });
      break;
    case 'step': {
      const s = opts.surface || 'grass';
      if (s === 'water') noise(o, t, { dur: 0.25, vol: 0.25, f: 900 * p, f1: 400, q: 1.2 });
      else if (s === 'dirt') { noise(o, t, { dur: 0.07, vol: 0.16, f: 1700 * p, q: 0.9 }); thump(o, t, 90, 50, 0.05, 0.12); }
      else { noise(o, t, { dur: 0.1, a: 0.01, vol: 0.12, f: 3200 * p, q: 0.6 }); thump(o, t, 80, 45, 0.05, 0.08); }
      break;
    }
    case 'splash':
      noise(o, t, { dur: 0.5, vol: 0.5, f: 1200, f1: 300, q: 0.8 });
      for (let i = 0; i < 4; i++) osc(o, t + 0.05 + i * 0.05, { f: rnd(500, 1100), f1: rnd(1200, 2000), dur: 0.06, vol: 0.05 });
      break;
    case 'error':
      osc(o, t, { type: 'triangle', f: 220, dur: 0.09, vol: 0.12 }); osc(o, t + 0.1, { type: 'triangle', f: 185, dur: 0.12, vol: 0.12 });
      break;
    case 'herb': // rustling leaves
      for (let i = 0; i < 6; i++) noise(o, t + i * 0.07 + Math.random() * 0.04, { dur: 0.09, a: 0.02, vol: 0.18, f: rnd(2500, 5000), q: 0.8 });
      break;
    case 'mine': // pick on rock
      metal(o, t, 1700 * p, 0.25, 0.08, [1, 1.38, 2.2]);
      noise(o, t, { dur: 0.07, vol: 0.5, f: 2400, q: 1.2 });
      thump(o, t, 160, 70, 0.1, 0.35);
      for (let i = 0; i < 3; i++) noise(o, t + 0.05 + Math.random() * 0.15, { dur: 0.03, vol: 0.12, type: 'highpass', f: 3000 });
      break;
    case 'smith': // hammer on anvil, three strikes
      for (let i = 0; i < 3; i++) { metal(o, t + i * 0.45, 1250 * p, 0.6, 0.1, [1, 1.52, 2.33, 3.9]); thump(o, t + i * 0.45, 200, 80, 0.08, 0.25); }
      noise(o, t + 1.2, { dur: 0.6, a: 0.05, vol: 0.18, type: 'highpass', f: 4000 }); // quench hiss
      break;
    case 'brew': // bubbling
      for (let i = 0; i < 10; i++) osc(o, t + i * 0.12 + Math.random() * 0.05, { f: rnd(300, 600), f1: rnd(700, 1100), dur: 0.06, vol: 0.08 });
      noise(o, t, { dur: 1.2, a: 0.2, vol: 0.06, type: 'lowpass', f: 600 });
      break;
    case 'sew': // snips and cloth
      for (let i = 0; i < 3; i++) { noise(o, t + i * 0.5, { dur: 0.04, vol: 0.25, f: 5000, q: 3 }); noise(o, t + i * 0.5 + 0.08, { dur: 0.2, a: 0.03, vol: 0.12, f: 1500, q: 0.6 }); }
      break;
    case 'craftdone':
      bell(o, t, 784, 0.4, 0.05); bell(o, t + 0.06, 1175, 0.5, 0.04);
      break;
    case 'skillup':
      bell(o, t, 988, 0.6, 0.06); bell(o, t + 0.1, 1319, 0.8, 0.06);
      break;
    case 'click': // soft wooden tick
      noise(o, t, { dur: 0.03, vol: 0.18, f: 2400, q: 3 }); osc(o, t, { f: 700, dur: 0.04, vol: 0.05 });
      break;
    case 'open': // book / pack opening
      noise(o, t, { dur: 0.16, a: 0.03, vol: 0.2, f: 900, f1: 2400, q: 0.7 });
      thump(o, t + 0.12, 140, 80, 0.06, 0.12);
      break;
    case 'close':
      noise(o, t, { dur: 0.1, a: 0.01, vol: 0.18, f: 1800, f1: 700, q: 0.7 });
      thump(o, t + 0.06, 120, 70, 0.06, 0.14);
      break;
    case 'questAccept':
      bell(o, t, 587, 0.9, 0.12); bell(o, t + 0.13, 880, 1.2, 0.12);
      break;
    case 'questObj':
      bell(o, t, 784, 0.5, 0.09); bell(o, t + 0.09, 1175, 0.8, 0.09);
      break;
    case 'questDone':
      [523, 659, 784, 1046].forEach((f, i) => { bell(o, t + i * 0.11, f, 1.4, 0.1); pluck(o, t + i * 0.11, f / 2, 1.2, 0.12); });
      for (const f of [262, 330, 392]) osc(o, t + 0.45, { type: 'triangle', f, dur: 1.4, a: 0.05, vol: 0.06 });
      break;
    case 'levelup':
      [392, 523, 659, 784, 1046, 1318].forEach((f, i) => { bell(o, t + i * 0.08, f, 1.6, 0.09); pluck(o, t + i * 0.08, f / 2, 1.4, 0.08); });
      for (const f of [196, 262, 330, 392, 523]) osc(o, t + 0.5, { type: 'sawtooth', f, dur: 1.8, a: 0.1, vol: 0.025, detune: rnd(-6, 6) });
      noise(o, t + 0.3, { dur: 1.6, a: 0.4, vol: 0.12, type: 'highpass', f: 7000 });
      break;
    case 'aggro': {
      const k = opts.kind;
      if (k === 'wolf') { // growl: low buzzy sawtooth, amplitude-wobbled
        const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 700; fl.connect(o);
        const s = ctx.createOscillator(); s.type = 'sawtooth'; s.frequency.setValueAtTime(95 * p, t); s.frequency.linearRampToValueAtTime(80, t + 0.7);
        const g = ctx.createGain(); env(g, t, 0.08, 0.35, 0.65);
        const am = ctx.createOscillator(), ag = ctx.createGain(); am.frequency.value = 28; ag.gain.value = 0.15; am.connect(ag); ag.connect(g.gain);
        s.connect(g); g.connect(fl); s.start(t); am.start(t); s.stop(t + 0.8); am.stop(t + 0.8);
        noise(o, t, { dur: 0.6, a: 0.08, vol: 0.12, f: 500, q: 2 });
      } else if (k === 'boar') { // squeal + snort
        osc(o, t, { type: 'sawtooth', f: 700 * p, f1: 1100, dur: 0.25, a: 0.02, vol: 0.08, slide: 'lin' });
        noise(o, t + 0.25, { dur: 0.18, vol: 0.3, f: 400, q: 1.5 });
      } else if (k === 'crab') {
        for (let i = 0; i < 6; i++) noise(o, t + i * 0.05, { dur: 0.015, vol: 0.25, f: 3500, q: 4 });
      } else { // humanoid: a gruff "hah!"
        const fl = ctx.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = 700; fl.Q.value = 3; fl.connect(o);
        osc(fl, t, { type: 'sawtooth', f: 130 * p, f1: 105, dur: 0.22, a: 0.02, vol: 0.5 });
        noise(o, t, { dur: 0.12, vol: 0.1, f: 1800, q: 1 });
      }
      break;
    }
    case 'bells': // three slow tolls of a big bronze bell
      for (let i = 0; i < 3; i++) { const tt = t + i * 1.6; [[1, 0.5], [2, 0.3], [2.4, 0.22], [3, 0.12], [4.2, 0.1], [5.4, 0.06]].forEach(([r, k]) => osc(o, tt, { f: 196 * r, dur: 3.5 / Math.sqrt(r), vol: 0.22 * k, a: 0.003 })); noise(o, tt, { dur: 0.06, vol: 0.12, f: 2500, q: 1 }); }
      break;
    case 'firework':
      osc(o, t, { f: 400, f1: 1600, dur: 0.5, vol: 0.05, type: 'sine', slide: 'lin' });
      thump(o, t + 0.55, 70, 30, 0.6, 0.6);
      noise(o, t + 0.55, { dur: 0.5, vol: 0.4, type: 'lowpass', f: 1500, f1: 200 });
      for (let i = 0; i < 14; i++) noise(o, t + 0.7 + Math.random() * 0.9, { dur: 0.015, vol: 0.18, type: 'highpass', f: 3000 + Math.random() * 3000 });
      break;
    case 'flutter':
      for (let i = 0; i < 8; i++) noise(o, t + i * 0.045, { dur: 0.03, vol: 0.2, f: 1400 + Math.random() * 600, q: 1.2 });
      break;
    case 'yelp':
      osc(o, t, { type: 'triangle', f: 900 * p, f1: 450, dur: 0.25, vol: 0.12 });
      break;
  }
}

// ---------- ambience & music ----------
let amb = null;
function startAmbience() {
  if (amb || !ac()) return;
  amb = {};
  // wind: looping brown noise through a slowly wandering low-pass
  const src = ctx.createBufferSource(); src.buffer = brownBuf; src.loop = true;
  const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 500; fl.Q.value = 0.6;
  const g = ctx.createGain(); g.gain.value = 0.0;
  src.connect(fl); fl.connect(g); g.connect(ambBus); src.start();
  amb.wind = { fl, g };
  // lake: band-passed white noise "lapping"
  const ws = ctx.createBufferSource(); ws.buffer = noiseBuf; ws.loop = true;
  const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 650; wf.Q.value = 0.7;
  const wg = ctx.createGain(); wg.gain.value = 0;
  ws.connect(wf); wf.connect(wg); wg.connect(ambBus); ws.start();
  amb.water = { f: wf, g: wg };
  // fire: low roar bed
  const fs = ctx.createBufferSource(); fs.buffer = brownBuf; fs.loop = true;
  const ff = ctx.createBiquadFilter(); ff.type = 'lowpass'; ff.frequency.value = 300;
  const fg = ctx.createGain(); fg.gain.value = 0;
  fs.connect(ff); ff.connect(fg); fg.connect(ambBus); fs.start();
  amb.fire = { g: fg };
  // city crowd: a bed of band-passed noise with chattering formant filters
  const cs = ctx.createBufferSource(); cs.buffer = noiseBuf; cs.loop = true;
  const cg = ctx.createGain(); cg.gain.value = 0;
  amb.crowd = { g: cg, f: [] };
  for (const fq of [380, 750, 1250]) { const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = fq; f.Q.value = 7; cs.connect(f); f.connect(cg); amb.crowd.f.push({ f, base: fq }); }
  cg.connect(ambBus); cs.start();
  // rain: two noise layers (hiss + patter)
  const rs = ctx.createBufferSource(); rs.buffer = noiseBuf; rs.loop = true;
  const rf = ctx.createBiquadFilter(); rf.type = 'highpass'; rf.frequency.value = 900;
  const rf2 = ctx.createBiquadFilter(); rf2.type = 'lowpass'; rf2.frequency.value = 7000;
  const rg = ctx.createGain(); rg.gain.value = 0;
  rs.connect(rf); rf.connect(rf2); rf2.connect(rg); rg.connect(ambBus); rs.start();
  amb.rain = { g: rg };
  amb.nextCricket = 0; amb.nextOwl = ctx.currentTime + 20; amb.nextDrip = 0;
  amb.nextBird = ctx.currentTime + 1; amb.nextCrackle = 0; amb.nextPlop = 0; amb.nextVoice = 0; amb.bardStep = 0; amb.bardNext = 0;
}

function birdCall(t, pan, vol) {
  const o = out(ambBus, vol, pan);
  const type = Math.floor(Math.random() * 4), base = rnd(2400, 4200);
  if (type === 0) { for (let i = 0; i < 3; i++) osc(o, t + i * 0.13, { f: base, f1: base * 1.35, dur: 0.07, vol: 0.12 }); }
  else if (type === 1) { osc(o, t, { f: base * 1.2, f1: base * 0.7, dur: 0.22, vol: 0.12 }); osc(o, t + 0.28, { f: base * 0.9, f1: base * 1.3, dur: 0.12, vol: 0.1 }); }
  else if (type === 2) { const n = 5 + Math.floor(Math.random() * 5); for (let i = 0; i < n; i++) osc(o, t + i * 0.055, { f: base * (1 + (i % 2) * 0.15), dur: 0.035, vol: 0.08 }); }
  else { osc(o, t, { f: base * 0.6, f1: base * 0.85, dur: 0.18, vol: 0.12 }); osc(o, t + 0.22, { f: base * 0.85, f1: base * 0.6, dur: 0.25, vol: 0.12 }); }
}

// Generative music in D dorian: slow pad chords, a bass note and a sparse harp melody, always at the
// same unhurried tempo. In combat a separate layer fades in on top (deep war drums and a low pulsing
// string drone) and fades back out a few seconds after the fight, so nothing speeds up or beeps.
const CHORDS = [[146.8, 220, 293.7, 349.2], [130.8, 196, 261.6, 329.6], [116.5, 174.6, 233.1, 293.7], [130.8, 196, 261.6, 392], [174.6, 220, 261.6, 349.2], [146.8, 220, 293.7, 440]];
const PROG = [0, 1, 2, 3, 0, 4, 2, 1];
const SCALE = [293.7, 329.6, 349.2, 392, 440, 493.9, 523.3, 587.3, 659.3];
const BAR = 4.8;
let mus = null, combatBus = null;
function warDrum(dst, t, vol, deep = true) {
  osc(dst, t, { f: deep ? 82 : 120, f1: deep ? 38 : 60, dur: deep ? 0.9 : 0.45, vol, a: 0.004 });
  noise(dst, t, { dur: deep ? 0.35 : 0.2, a: 0.003, vol: vol * 0.45, type: 'lowpass', f: deep ? 260 : 420, brown: true });
}
function musicTick(combat) {
  if (!musBus) return;
  const now = ctx.currentTime;
  if (!mus) {
    mus = { next: now + 0.5, step: 0, lastCombat: -100 };
    combatBus = ctx.createGain(); combatBus.gain.value = 0; combatBus.connect(musBus);
  }
  if (combat) mus.lastCombat = now;
  // fade the combat layer in over ~2 s, out over ~6 s once the fight has been over for a moment
  const fighting = now - mus.lastCombat < 4;
  combatBus.gain.setTargetAtTime(fighting ? 1 : 0, now, fighting ? 0.8 : 2.5);
  while (mus.next < now + 0.3) {
    const t = mus.next, ch = CHORDS[PROG[mus.step % PROG.length]];
    if (musicOn) {
      // pad
      for (const f of ch) for (const d of [-7, 7]) {
        const s = ctx.createOscillator(); s.type = 'sawtooth'; s.frequency.value = f; s.detune.value = d;
        const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.setValueAtTime(500, t); fl.frequency.linearRampToValueAtTime(1100, t + BAR * 0.5); fl.frequency.linearRampToValueAtTime(600, t + BAR);
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.035, t + 1.2); g.gain.setValueAtTime(0.035, t + BAR - 0.4); g.gain.linearRampToValueAtTime(0.0001, t + BAR + 1.6);
        s.connect(fl); fl.connect(g); g.connect(musBus); s.start(t); s.stop(t + BAR + 1.8);
      }
      // bass
      osc(musBus, t, { type: 'triangle', f: ch[0] / 2, dur: BAR * 0.9, a: 0.3, vol: 0.12 });
      // melody: a few soft harp notes (thinner while fighting, so the drums carry the mood)
      const notes = fighting ? 1 + Math.floor(Math.random() * 2) : 2 + Math.floor(Math.random() * 3), slot = BAR / 8;
      let idx = Math.floor(Math.random() * SCALE.length);
      for (let i = 0; i < 8; i++) {
        if (Math.random() > notes / 8) continue;
        idx = Math.max(0, Math.min(SCALE.length - 1, idx + Math.floor(rnd(-2, 3))));
        harp(musBus, t + i * slot + rnd(0, 0.04), SCALE[idx], 2.4, 0.11);
      }
      // combat layer: scheduled only around fights, always at the same tempo
      if (fighting || now - mus.lastCombat < 12) {
        const beat = BAR / 4;
        warDrum(combatBus, t, 0.55); warDrum(combatBus, t + beat * 2, 0.45);
        warDrum(combatBus, t + beat * 1.5, 0.18, false); warDrum(combatBus, t + beat * 3.5, 0.22, false);
        // low strings: root and fifth swelling twice per bar
        for (const [f, k] of [[ch[0] / 2, 1], [ch[0] * 0.75, 0.6]]) for (let h = 0; h < 2; h++) {
          const tt = t + h * BAR / 2;
          const s = ctx.createOscillator(); s.type = 'sawtooth'; s.frequency.value = f;
          const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 380; fl.Q.value = 0.7;
          const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, tt); g.gain.linearRampToValueAtTime(0.06 * k, tt + 0.5); g.gain.linearRampToValueAtTime(0.0001, tt + BAR / 2 + 0.2);
          s.connect(fl); fl.connect(g); g.connect(combatBus); s.start(tt); s.stop(tt + BAR / 2 + 0.3);
        }
      }
    }
    mus.next += BAR; mus.step++;
  }
}

/**
 * Per-frame update. env: { x, z, y, yaw, inCombat, waterDist, fireDist, forest, started }
 */
export function updateAudio(env) {
  if (!ctx || muted) return;
  if (env.started) startAmbience();
  setListener(env.x, env.z, env.yaw);
  musicTick(!!env.inCombat);
  if (!amb) return;
  const t = ctx.currentTime;
  // wind: stronger on high ground, gusting
  const gust = 0.5 + 0.5 * Math.sin(t * 0.13) * Math.sin(t * 0.31 + 1);
  const hi = Math.min(1, Math.max(0, (env.y - 6) / 20));
  amb.wind.g.gain.setTargetAtTime(0.1 + gust * 0.12 + hi * 0.25, t, 0.5);
  amb.wind.fl.frequency.setTargetAtTime(300 + gust * 500 + hi * 400, t, 0.5);
  // water
  const wv = env.waterDist < 40 ? Math.pow(1 - env.waterDist / 40, 1.5) : 0;
  amb.water.g.gain.setTargetAtTime(wv * (0.12 + 0.06 * Math.sin(t * 0.9)), t, 0.3);
  amb.water.f.frequency.setTargetAtTime(500 + 250 * Math.sin(t * 0.7), t, 0.3);
  if (wv > 0.2 && t > amb.nextPlop) { amb.nextPlop = t + rnd(1.5, 5); const o = out(ambBus, wv * 0.6, rnd(-0.7, 0.7)); osc(o, t, { f: rnd(500, 900), f1: rnd(1200, 2000), dur: 0.07, vol: 0.12 }); }
  // campfire
  const fv = env.fireDist < 20 ? Math.pow(1 - env.fireDist / 20, 1.6) : 0;
  amb.fire.g.gain.setTargetAtTime(fv * 0.35, t, 0.3);
  if (fv > 0.05 && t > amb.nextCrackle) {
    amb.nextCrackle = t + rnd(0.04, 0.25);
    const o = out(ambBus, fv, rnd(-0.3, 0.3));
    noise(o, t, { dur: rnd(0.006, 0.02), vol: rnd(0.2, 0.6), type: 'highpass', f: rnd(1500, 4000) });
  }
  // city: crowd murmur, distant voices, and the tavern bard
  const cv = env.cityDist < 70 ? Math.min(1, (70 - env.cityDist) / 25) : 0;
  amb.crowd.g.gain.setTargetAtTime(cv * 0.2 * (1 - 0.6 * (env.indoors || 0)), t, 0.5); // a murmur, not a hiss (and muffled indoors)
  if (cv > 0) for (const c of amb.crowd.f) c.f.frequency.setTargetAtTime(c.base * (0.8 + Math.random() * 0.5), t, 0.08);
  if (cv > 0.3 && t > amb.nextVoice) {
    amb.nextVoice = t + rnd(0.6, 2.5);
    const o = out(ambBus, cv * rnd(0.15, 0.4), rnd(-0.8, 0.8)), fl = ctx.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = rnd(600, 1300); fl.Q.value = 4; fl.connect(o);
    const f0 = rnd(110, 260), n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) osc(fl, t + i * 0.14, { type: 'sawtooth', f: f0 * rnd(0.9, 1.2), f1: f0 * rnd(0.85, 1.15), dur: 0.11, a: 0.02, vol: 0.4, slide: 'lin' });
  }
  if (env.bardDist < 30 && t > amb.bardNext) {
    const v = Math.pow(1 - env.bardDist / 30, 1.3), o = out(ambBus, v * 0.8, 0);
    const TUNE = [0, 2, 4, 5, 4, 2, 0, -1, 0, 4, 7, 5, 4, 2, 0, 0], step = amb.bardStep++ % TUNE.length;
    const semis = TUNE[step], base = 293.7;
    pluck(o, t, base * Math.pow(2, semis / 12), 0.8, 0.22);
    if (step % 4 === 0) pluck(o, t, base / 2 * Math.pow(2, [0, 5, 7, 0][(step / 4) % 4] / 12), 1.2, 0.18);
    amb.bardNext = t + (step % 4 === 3 ? 0.56 : 0.28);
  }
  // rain + drips
  const rv = env.rain || 0;
  amb.rain.g.gain.setTargetAtTime(rv * 0.45, t, 0.8);
  if (rv > 0.2 && t > amb.nextDrip) { amb.nextDrip = t + rnd(0.02, 0.12) / rv; const o = out(ambBus, rv * rnd(0.1, 0.3), rnd(-0.9, 0.9)); noise(o, t, { dur: 0.015, vol: 0.5, f: rnd(2000, 5000), q: 3 }); }
  // night: crickets and the odd owl
  const nv = env.night || 0;
  if (nv > 0.4 && rv < 0.4 && t > amb.nextCricket) {
    amb.nextCricket = t + rnd(0.2, 0.9);
    const o = out(ambBus, nv * rnd(0.04, 0.1), rnd(-0.9, 0.9)), f = rnd(4200, 5200);
    for (let i = 0; i < 3 + Math.floor(Math.random() * 3); i++) osc(o, t + i * 0.06, { f, dur: 0.035, vol: 0.3, a: 0.004 });
  }
  if (nv > 0.6 && t > amb.nextOwl) {
    amb.nextOwl = t + rnd(25, 70);
    const o = out(ambBus, nv * 0.35, rnd(-0.8, 0.8));
    osc(o, t, { f: 410, f1: 380, dur: 0.35, a: 0.05, vol: 0.18 }); osc(o, t + 0.6, { f: 400, f1: 360, dur: 0.25, a: 0.04, vol: 0.14 }); osc(o, t + 0.95, { f: 400, f1: 340, dur: 0.55, a: 0.06, vol: 0.18 });
  }
  // birds (fewer over water and in the quarry dust, more in the woods); none at night or in heavy rain
  if (t > amb.nextBird && nv < 0.5 && rv < 0.5) {
    const rate = env.forest ? 1.8 : 3.5;
    amb.nextBird = t + rnd(rate * 0.5, rate * 2);
    if (!env.inCombat || Math.random() < 0.3) birdCall(t, rnd(-0.9, 0.9), rnd(0.25, 0.6) * (env.y > 20 ? 0.3 : 1));
  }
}
