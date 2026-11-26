// Player settings: one place that knows every option, its default, and how to save it.
// Other modules read `settings.x` and subscribe with onSetting() to react when something changes.
const KEY = 'goldmeadow_settings';

export const DEFAULTS = {
  // graphics
  quality: 'high', // post effects: bloom, fog light shafts, colour grade, anti-aliasing
  resolution: 1, // fraction of the screen's pixel density to render at
  shadows: 'high', // high | low | off
  grass: true,
  fov: 60,
  fps: false,
  // sound (0..1)
  master: 1, effects: 1, ambience: 1, music: 1, voice: 1, // 1 = the game's normal mix
  voices: true, // quest givers read their text aloud
  // interface
  floatText: true, // floating damage and healing numbers
  nameplates: true, // names over everyone nearby (off: only your target and who you talk to)
  bubbles: true, // speech bubbles over people who talk
  // controls
  mouseSpeed: 1, padSpeed: 1, invertY: false,
};

const load = () => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s) return { ...DEFAULTS, ...s };
    // first run with settings: carry over the separate switches older versions saved
    const old = (k) => localStorage.getItem(k);
    const o = { ...DEFAULTS };
    if (old('goldmeadow_gfx') === 'low') Object.assign(o, { quality: 'low', grass: false, shadows: 'low' });
    if (old('goldmeadow_fps') === 'on') o.fps = true;
    if (old('goldmeadow_music') === 'off') o.music = 0;
    if (old('goldmeadow_voice') === 'off') o.voices = false;
    return o;
  } catch (e) { return { ...DEFAULTS }; }
};

export const settings = load();
const listeners = [];

/** Call fn(key, value) whenever a setting changes. */
export function onSetting(fn) { listeners.push(fn); }

export function setSetting(key, value) {
  if (settings[key] === value) return;
  settings[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* storage blocked */ }
  for (const fn of listeners) fn(key, value);
}

export function resetSettings() { for (const k in DEFAULTS) setSetting(k, DEFAULTS[k]); }

/** The graphics presets: the quality switch also sets the heavier individual options. */
export function applyPreset(q) {
  setSetting('quality', q);
  setSetting('grass', q === 'high');
  setSetting('shadows', q === 'high' ? 'high' : 'low');
}
