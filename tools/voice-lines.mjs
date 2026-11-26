// Collects every line the game speaks and assigns each a Kokoro voice. Prints JSON for gen-voices.py.
// Clip ids must match what js/ui.js and js/sim/city.js ask for:
//   greet:<npc>   <quest>:offer|prog|done   guard:greet   guard:dir:<landmark>   cit:<kind>:<index>:<m|f>
import { NPCS, QUESTS, LANDMARKS, CITY_LINES, GUARD_GREET, directionsLine } from '../js/sim/data.js';
import '../js/sim/shops.js'; // adds Valcrest's shopkeepers to NPCS

// voice: Kokoro voice id (bf_/bm_ = British, af_/am_ = American); speed: 1 = normal; pitch: >1 raises it (children)
export const CAST = {
  hendry: { voice: 'bm_george', speed: 0.95 },
  oda: { voice: 'bf_alice', speed: 0.9 },
  gerta: { voice: 'bf_lily', speed: 1.02 },
  harlan: { voice: 'am_onyx', speed: 0.92 },
  bram: { voice: 'am_adam', speed: 1.0 },
  mira: { voice: 'bf_emma', speed: 1.0 },
  dunstan: { voice: 'bm_lewis', speed: 1.05 },
  ironvale: { voice: 'bf_isabella', speed: 1.0 },
  elowen: { voice: 'af_heart', speed: 0.92 },
  quill: { voice: 'bm_fable', speed: 0.95 },
  regent: { voice: 'bm_daniel', speed: 0.88 },
  brannock: { voice: 'am_fenrir', speed: 1.08 },
  marta: { voice: 'af_sarah', speed: 1.05 },
  pip: { voice: 'af_sky', speed: 1.08, pitch: 1.22 },
  hale: { voice: 'am_michael', speed: 0.95 },
  sabine: { voice: 'af_nicole', speed: 1.0 },
  ilsa: { voice: 'af_bella', speed: 1.03 },
  guard: { voice: 'am_liam', speed: 1.0 },
  citizen_m: { voice: 'am_eric', speed: 1.0 },
  citizen_f: { voice: 'bf_lily', speed: 1.0 },
  kid: { voice: 'af_sky', speed: 1.05, pitch: 1.16 },
  bard: { voice: 'am_puck', speed: 1.0 },
};

// shopkeepers (sim/shops.js) get a voice by gender, varied from shop to shop
const SHOP_M = ['bm_george', 'bm_lewis', 'am_adam', 'am_eric', 'am_michael', 'bm_daniel', 'am_onyx'], SHOP_F = ['bf_alice', 'bf_emma', 'bf_isabella', 'af_sarah', 'af_nicole', 'bf_lily', 'af_bella'];
for (const id in NPCS) if (!CAST[id] && NPCS[id].shop) { const n = parseInt(id.slice(4), 10), L = NPCS[id].voice.gender === 'female' ? SHOP_F : SHOP_M; CAST[id] = { voice: L[n % L.length], speed: 0.95 + (n % 4) * 0.03 }; }
const lines = [];
const add = (id, text, who, extra = {}) => { if (text && text.trim()) lines.push({ id, text: text.trim(), ...CAST[who], ...extra }); };

for (const id in NPCS) add(`greet:${id}`, NPCS[id].greet, id);
for (const qid in QUESTS) {
  const q = QUESTS[qid];
  // the title is read as its own phrase, followed by a pause before the quest text
  add(`${qid}:offer`, `${q.name}. ${q.text}`, q.giver, { title: q.name, body: q.text });
  add(`${qid}:prog`, q.prog, q.turnin);
  add(`${qid}:done`, q.done, q.turnin);
}
add('guard:greet', GUARD_GREET, 'guard');
for (const id in LANDMARKS) add(`guard:dir:${id}`, directionsLine(LANDMARKS[id]), 'guard');
for (const kind in CITY_LINES) {
  CITY_LINES[kind].forEach((text, i) => {
    const clean = text.replace(/♪/g, '').trim();
    if (kind === 'guard') add(`cit:guard:${i}:m`, clean, 'guard');
    else if (kind === 'kid') add(`cit:kid:${i}:f`, clean, 'kid');
    else if (kind === 'bard') add(`cit:bard:${i}:m`, clean, 'bard');
    else { add(`cit:${kind}:${i}:m`, clean, 'citizen_m'); add(`cit:${kind}:${i}:f`, clean, 'citizen_f'); }
  });
}
process.stdout.write(JSON.stringify(lines, null, 1));
