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
// ---- Qwen3-TTS voice design (tools/gen-voices-qwen.py): every speaker described in words ----
export const DESIGN = {
  hendry: 'A middle-aged English militia marshal: deep, steady and weary, speaking with grave authority.',
  oda: 'An old countrywoman from the north of England, the village tanner: warm, gravelly and motherly, unhurried.',
  gerta: 'A cheerful village provisioner woman in her fifties: friendly, brisk and generous, with a rural English accent.',
  harlan: 'A burly Scottish blacksmith in his forties: low, gruff and terse, a voice roughened by forge smoke.',
  bram: 'A gruff, tired farmer with a rural West Country English accent: grumbling and plain-spoken.',
  mira: 'A young fisherwoman in her twenties: soft, a little anxious, gentle and earnest, with a rural English accent.',
  dunstan: 'An old Scottish quarry foreman: loud, gravelly and agitated, a hard man who has worked stone all his life.',
  ironvale: 'A city watch captain, a woman in her forties: firm, clipped and confident, a commanding British voice.',
  elowen: 'A serene high priestess in her fifties: calm, warm and measured, a gentle, clear, refined English voice.',
  quill: 'An elderly, absent-minded English wizard: a thin, slightly reedy voice, distracted, with dry humour.',
  regent: 'A proud aristocratic English lord in his fifties: a deep, resonant voice, slow, formal and imperious.',
  brannock: 'A Scottish drill sergeant: loud, barking and hearty, quick to shout and quick to laugh.',
  marta: 'A warm, bustling innkeeper woman in her forties: cheerful and quick, with a smile and a little laugh in her voice.',
  pip: 'A cheeky street urchin boy, about ten years old: a high voice, quick and cocky, a London accent.',
  hale: 'A city weaponsmith in his fifties: proud, deliberate and gravelly, a craftsman who knows his worth.',
  sabine: 'A sharp-witted city clothier woman in her thirties: crisp and amused, a little teasing, with a knowing smile in her voice.',
  ilsa: 'A young city alchemist woman: bright, quick and slightly scatterbrained, enthusiastic, with a playful lilt.',
  guard: 'A young city guard: a friendly, confident, clear male voice, a little bored.',
  kid: 'A playful little girl about eight years old: a high, giggly, excited voice.',
  bard: 'A jaunty travelling bard: theatrical, warm and musical, a showman\'s voice with a wink.',
  cit_any_m: 'An ordinary townsman in his thirties: friendly, casual and chatty, with a plain English accent.',
  cit_any_f: 'An ordinary townswoman in her thirties: friendly, lively and a bit gossipy, with a plain English accent.',
  cit_trader_m: 'A loud market trader: hearty, persuasive and fast-talking, with a London accent, calling out his wares.',
  cit_trader_f: 'A market stallholder woman: brisk, cheerful and sing-song, calling out her wares.',
  cit_noble_m: 'A haughty young nobleman: languid, drawling and superior, with a posh upper-class English accent.',
  cit_noble_f: 'An elegant noblewoman: cool, refined and a little disdainful, with a posh upper-class English accent.',
};
// shopkeepers: a voice from their trade, their gender, and an age and accent of their own
const TRADE = {
  baker: 'warm and cheerful, proud of the bread', grocer: 'chatty and homely', butcher: 'big, booming and jolly', fishmonger: 'salty and loud, a harbour voice',
  vintner: 'smooth and genial', apothecary: 'precise, quiet and a little fussy', tailor: 'dapper and precise, with a flattering manner', cobbler: 'dry and practical',
  chandler: 'busy and practical, rattling off lists', pawnbroker: 'sly, oily and charming',
};
const AGES = ['in their twenties', 'in their thirties', 'in their forties', 'in their fifties', 'in their sixties'];
const ACCENTS = ['a plain English accent', 'a Northern English accent', 'a West Country accent', 'a Scottish accent', 'a London accent'];
for (const id in NPCS) if (NPCS[id].shop && !DESIGN[id]) {
  const n = parseInt(id.slice(4), 10), f = NPCS[id].voice.gender === 'female', who = f ? 'woman' : 'man';
  const title = NPCS[id].title.toLowerCase(), age = AGES[(n * 7) % 5].replace('their', f ? 'her' : 'his');
  DESIGN[id] = `A city ${title === 'general goods' ? 'shopkeeper' : title} ${who} ${age}: ${TRADE[NPCS[id].shop]}, with ${ACCENTS[(n * 3) % 5]}.`;
}
const lines = [];
const add = (id, text, who, extra = {}) => { if (text && text.trim()) lines.push({ id, text: text.trim(), ...CAST[who], design: DESIGN[who], speaker: who, ...extra }); };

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
    else { add(`cit:${kind}:${i}:m`, clean, 'citizen_m', { design: DESIGN[`cit_${kind}_m`], speaker: `cit_${kind}_m` }); add(`cit:${kind}:${i}:f`, clean, 'citizen_f', { design: DESIGN[`cit_${kind}_f`], speaker: `cit_${kind}_f` }); }
  });
}
process.stdout.write(JSON.stringify(lines, null, 1));
