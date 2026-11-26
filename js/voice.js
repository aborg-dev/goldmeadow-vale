// Spoken dialogue via the browser's Web Speech API: quest givers read their quest text aloud,
// each with their own voice (a male/female/child voice where the system has one, plus pitch and pace).
import { duck } from './audio.js';

const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
export let voiceOn = true;
try { voiceOn = localStorage.getItem('goldmeadow_voice') !== 'off'; } catch (e) { /* storage blocked */ }
let muted = false, voices = [], warned = false, current = null, lastLine = null;

const FEMALE = /female|woman|zira|susan|hazel|samantha|victoria|karen|moira|tessa|fiona|serena|kate|libby|sonia|emma|aria|jenny|ava|allison|martha|catherine|amy|salli|joanna|kimberly|ivy|\+f\d|f\d$/i;
const MALE = /male|man\b|david|mark|george|daniel|alex|fred|ryan|guy|arthur|oliver|thomas|james|rishi|brian|matthew|joey|justin|\+m\d|m\d$/i;

function loadVoices() {
  if (!synth) return;
  voices = synth.getVoices().filter(v => /^en(-|_|$)/i.test(v.lang));
}
if (synth) { loadVoices(); synth.onvoiceschanged = loadVoices; }

export function voiceAvailable() { return !!synth && voices.length > 0; }
export function setVoiceOn(on) {
  voiceOn = on;
  try { localStorage.setItem('goldmeadow_voice', on ? 'on' : 'off'); } catch (e) { /* ignore */ }
  if (!on) stopVoice();
}
export function setVoiceMuted(m) { muted = m; if (m) stopVoice(); }

/** Pick a system voice for a profile; British English voices suit the setting best. */
function pickVoice(p) {
  if (!voices.length) return null;
  const gender = p.gender === 'child' ? 'female' : p.gender;
  const want = voices.filter(v => gender === 'female' ? FEMALE.test(v.name) && !/\bmale\b/i.test(v.name.replace(/female/i, '')) : MALE.test(v.name) && !FEMALE.test(v.name));
  const pool = want.length ? want : voices;
  const gb = pool.filter(v => /GB|UK|IE|scot/i.test(v.lang + v.name));
  const list = gb.length ? gb : pool;
  // a stable choice per character, so the same NPC always sounds the same
  let h = 0; for (const c of p.id || '') h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return list[h % list.length];
}
function clean(text) {
  return String(text).replace(/\n+/g, ' ').replace(/[<>[\]*_♪]/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Speak a line. profile: { id, gender: 'male'|'female'|'child', pitch, rate }.
 * Interrupts whatever is being said.
 */
export function speak(text, profile = {}, opts = {}) {
  lastLine = { text, profile };
  if (!synth || !voiceOn || muted) return false;
  if (!voices.length) loadVoices();
  if (!voices.length) {
    if (!warned && opts.onMissing) { warned = true; opts.onMissing(); }
    return false;
  }
  stopVoice();
  const u = new SpeechSynthesisUtterance(clean(text));
  const v = pickVoice(profile);
  if (v) { u.voice = v; u.lang = v.lang; }
  // voices that match the gender need less pitch shifting; fallbacks get more
  const matched = v && (profile.gender === 'female' || profile.gender === 'child' ? FEMALE.test(v.name) : MALE.test(v.name));
  const basePitch = profile.gender === 'child' ? 1.6 : profile.gender === 'female' ? (matched ? 1.05 : 1.35) : (matched ? 0.95 : 0.75);
  u.pitch = Math.max(0, Math.min(2, basePitch * (profile.pitch ?? 1)));
  u.rate = Math.max(0.5, Math.min(1.6, (profile.rate ?? 1) * (opts.rate ?? 1)));
  u.volume = 1;
  u.onstart = () => duck(true);
  u.onend = u.onerror = () => { if (current === u) { current = null; duck(false); } };
  current = u;
  // Chrome sometimes swallows an utterance queued right after cancel(); a tick of delay avoids it
  setTimeout(() => { if (current === u) synth.speak(u); }, 30);
  return true;
}
export function stopVoice() {
  if (!synth) return;
  if (current) { current = null; duck(false); }
  if (synth.speaking || synth.pending) synth.cancel();
}
export function isSpeaking() { return !!current; }
export function replayLast() { if (lastLine) speak(lastLine.text, lastLine.profile); }
