// Spoken dialogue via the browser's Web Speech API: quest givers read their quest text aloud,
// each with their own voice (a male/female/child voice where the system has one, plus pitch and pace).
import { duck } from './audio.js';
import { settings, setSetting, onSetting } from './settings.js';

const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
export let voiceOn = settings.voices;
let muted = false, voices = [], warned = false, current = null, lastLine = null;

// Name hints for common system voices, including espeak-ng variants exposed through speech-dispatcher
// on Linux ("English (Great Britain)+Alicia").
const FEMALE = /female|woman|zira|susan|hazel|samantha|victoria|karen|moira|tessa|fiona|serena|kate|libby|sonia|emma|aria|jenny|ava|allison|martha|catherine|amy|salli|joanna|kimberly|ivy|alicia|andrea|anika|annie|auntie|belinda|grandma|linda|shelby|steph|\+f\d/i;
const MALE = /\bmale|man\b|david|mark|george|daniel|alex|fred|ryan|guy|arthur|oliver|thomas|james|rishi|brian|matthew|joey|justin|adam|andy|antonio|benjamin|boris|caleb|denis|diogo|\+ed\b|edward|henrique|hugo|\+ian|jacky|john|\+lee|marcelo|marco|mario|\+max|michael|michel|miguel|mike|pablo|paul|pedro|quincy|reed|\+rob|robert|sandro|travis|victor|grandpa|gustave|\+m\d/i;
const OLD = /grandma|grandpa|auntie/i;
// novelty / robotic variants that would ruin a scene
const SILLY = /robot|robosoft|demonic|croak|whisper|klatt|fast_test|half-?life|tweaky|anxious|shavian|storm|\+zac|mr_serious|ricishay|universal|norbert|gene\d?$|\+gene|iven|kaukovalta|nguyen|boris/i;
const ACCENT = { rp: /received pronunciation|\(rp\)/i, scot: /scot/i, north: /lancaster|west midlands|north/i, gb: /great britain|\bGB\b|\bUK\b|british|ireland|en-IE/i };
// espeak's plain language voices (no +variant) are male
const isMale = (n) => MALE.test(n) && !FEMALE.test(n) || (/\(/.test(n) && !n.includes('+'));

function loadVoices() {
  if (!synth) return;
  voices = synth.getVoices().filter(v => /^en(-|_|$)/i.test(v.lang) && !SILLY.test(v.name));
}
if (synth) { loadVoices(); synth.onvoiceschanged = loadVoices; }

export function voiceAvailable() { return !!synth && voices.length > 0; }
export function setVoiceOn(on) { setSetting('voices', on); }
const voiceVolume = () => Math.min(1, settings.voice * settings.master);
onSetting((k) => {
  if (k === 'voices') { voiceOn = settings.voices; if (!voiceOn) stopVoice(); }
  if ((k === 'voice' || k === 'master') && clip) clip.volume = voiceVolume();
});
export function setVoiceMuted(m) { muted = m; if (m) stopVoice(); }

/** Pick a system voice for a profile; British English voices suit the setting best. */
function pickVoice(p) {
  if (!voices.length) return null;
  const gender = p.gender === 'child' ? 'female' : p.gender;
  let pool = voices.filter(v => gender === 'female' ? FEMALE.test(v.name) && !/\bmale\b/i.test(v.name.replace(/female/i, '')) : isMale(v.name));
  if (!pool.length) pool = voices;
  // elders get an old voice where there is one; everyone else avoids them
  const old = pool.filter(v => OLD.test(v.name));
  if (p.age === 'old' && old.length) pool = old; else if (pool.length > old.length) pool = pool.filter(v => !OLD.test(v.name));
  // regional flavour: the character's accent first, then any British/Irish voice
  const byAccent = (re) => pool.filter(v => re.test(v.name + ' ' + v.lang));
  let list = (p.accent && byAccent(ACCENT[p.accent]).length) ? byAccent(ACCENT[p.accent]) : byAccent(ACCENT.gb);
  if (!list.length) list = pool;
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
  u.volume = voiceVolume();
  u.onstart = () => duck(true);
  u.onend = u.onerror = () => { if (current === u) { current = null; duck(false); } };
  current = u;
  // Chrome sometimes swallows an utterance queued right after cancel(); a tick of delay avoids it
  setTimeout(() => { if (current === u) synth.speak(u); }, 30);
  return true;
}
export function stopVoice() {
  token++;
  if (clip) { clip.pause(); clip.removeAttribute('src'); clip = null; duck(false); }
  if (!synth) return;
  if (current) { current = null; duck(false); }
  if (synth.speaking || synth.pending) synth.cancel();
}
export function isSpeaking() { return !!current || !!(clip && !clip.paused && !clip.ended); }
export function replayLast() { if (lastLine) say(lastLine.id, lastLine.text, lastLine.profile, lastLine.opts); }

// ---------------- pre-recorded neural voice clips (tools/gen-voices.py) ----------------
// The manifest maps a clip id to its file and the exact text it was rendered from. Clips stream on
// first use; a line with no clip, or whose text changed since it was rendered, uses browser speech.
const VOICE_DIR = 'audio/voice/';
let manifest = null, manifestReq = null, clip = null, token = 0;
const norm = (t) => String(t).replace(/♪/g, '').replace(/\s+/g, ' ').trim();
function loadManifest() {
  if (!manifestReq) manifestReq = fetch(VOICE_DIR + 'manifest.json').then(r => (r.ok ? r.json() : {})).catch(() => ({})).then(m => (manifest = m));
  return manifestReq;
}
/** Speak a line: the pre-recorded clip when there is one, otherwise browser speech. */
export async function say(id, text, profile = {}, opts = {}) {
  lastLine = { id, text, profile, opts };
  if (!voiceOn || muted) return;
  stopVoice();
  const my = token;
  const m = manifest || await loadManifest();
  if (my !== token) return; // something else started talking (or the dialog closed) while we waited
  const entry = id && m[id];
  if (!entry || norm(entry.t) !== norm(text)) { speak(text, profile, opts); return; }
  const a = new Audio(VOICE_DIR + entry.f);
  a.preload = 'auto'; a.volume = voiceVolume();
  clip = a;
  a.onplaying = () => duck(true);
  a.onended = a.onerror = () => { if (clip === a) { clip = null; duck(false); } };
  a.play().catch(() => { if (clip === a) { clip = null; speak(text, profile, opts); } });
}
