// The shops of Valcrest: every house planned as a shop (sim/cityplan.js) gets a shopkeeper behind its
// counter, selling what that kind of shop sells. They join NPCS like any other vendor, so trading,
// nameplates and voices work as usual.
import { NPCS, cp } from './data.js';
import { HOUSES, waterSD } from './cityplan.js';

const rngOf = (seed) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };

/** What each kind of shop sells, its sign colour, and how its keeper greets you. */
export const SHOP_KINDS = {
  baker: { title: 'Baker', sign: 0xd8a050, wares: ['bread', 'honey_cake', 'harbour_pie'], greet: 'Still warm from the oven! The honey cakes go fast, so don\'t dawdle.' },
  grocer: { title: 'Grocer', sign: 0x5a9a3a, wares: ['red_apple', 'valley_cheese', 'bread', 'water'], greet: 'Apples from the Sunmeadow orchards, cheese from the downs. Best in the city.' },
  butcher: { title: 'Butcher', sign: 0xa03a2a, wares: ['roast', 'harbour_pie', 'valley_cheese'], greet: 'A good roast keeps a traveller on their feet. What\'ll it be?' },
  fishmonger: { title: 'Fishmonger', sign: 0x4a7a9a, wares: ['smoked_herring', 'water', 'red_apple'], greet: 'Herring off the morning boats, smoked over oak. You won\'t find fresher.' },
  vintner: { title: 'Vintner', sign: 0x7a1a3a, wares: ['cider', 'mulled_wine', 'water', 'chamomile_tea'], greet: 'Cider for the road, wine for the evening. Something to warm you?' },
  apothecary: { title: 'Apothecary', sign: 0x3a8a7a, wares: ['potion', 'greater_potion', 'chamomile_tea', 'empty_vial'], greet: 'Draughts for wounds, tea for the nerves. Mind the jars on the top shelf.' },
  tailor: { title: 'Tailor', sign: 0x8a5ac8, wares: ['linen_gloves', 'felt_hat', 'padded_cap', 'coarse_thread'], greet: 'Every stitch by hand. Let me guess your size... no, don\'t tell me.' },
  cobbler: { title: 'Cobbler', sign: 0x7a5a3a, wares: ['leather_boots', 'travel_boots', 'leather_gloves'], greet: 'Good boots are the cheapest armour there is. Have a look.' },
  chandler: { title: 'General Goods', sign: 0x9aa4b0, wares: ['mining_pick', 'empty_vial', 'coarse_thread', 'water', 'bread'], greet: 'Picks, vials, thread, rope... if you need it, I\'ve probably got it somewhere.' },
  pawnbroker: { title: 'Pawnbroker', sign: 0xb08a3a, wares: ['iron_sword', 'oak_staff', 'padded_cap', 'leather_boots', 'mining_pick'], greet: 'Everything here has a story, and a fair price. Mostly fair.' },
};
const FIRST = { m: ['Aldous', 'Bertram', 'Corwin', 'Dorian', 'Edric', 'Florian', 'Godfrey', 'Hamish', 'Ivo', 'Jasper', 'Lionel', 'Osric', 'Piers', 'Rowan', 'Silas', 'Tobin', 'Ulric', 'Wendel'],
  f: ['Agnes', 'Beatrix', 'Cecily', 'Delia', 'Edith', 'Freya', 'Greta', 'Hilde', 'Isolde', 'Joan', 'Lettice', 'Maud', 'Nell', 'Odette', 'Rosalind', 'Sybil', 'Tamsin', 'Wynne'] };
const LAST = { baker: ['Flourby', 'Crustwell', 'Ovenden'], grocer: ['Greenacre', 'Applegarth', 'Hedgerow'], butcher: ['Cleaver', 'Marrowby', 'Brisket'],
  fishmonger: ['Netherby', 'Saltwhistle', 'Gullwick'], vintner: ['Vinecroft', 'Barrelby', 'Corkwell'], apothecary: ['Mortar', 'Sagewood', 'Thimbleroot'],
  tailor: ['Needleham', 'Thimble', 'Loomsby'], cobbler: ['Awlwright', 'Heelstone', 'Lastmaker'], chandler: ['Wickham', 'Tallow', 'Ropewell'], pawnbroker: ['Goldby', 'Ledger', 'Pennyworth'] };
const SKIN = [0xe0b08a, 0xf0c8a0, 0xc8946c, 0xa87050, 0x8a5a3a, 0xe8b890];
const HAIR = [0x1a1a1a, 0x5a3a1a, 0xaa5522, 0xd8c89a, 0x8a8a8a, 0x3a2a1a];

/** The shop houses and their kinds, in house order. */
export const SHOPS = [];
(function placeShops() {
  const R = rngOf(9001);
  const shops = HOUSES.filter(h => h.type === 'shop');
  // the harbour side gets the fishmonger; the poorer ones the pawnbroker; then the rest in turn
  const order = ['grocer', 'baker', 'butcher', 'apothecary', 'tailor', 'cobbler', 'vintner', 'chandler', 'baker', 'grocer', 'apothecary', 'chandler', 'butcher', 'tailor', 'vintner'];
  const used = new Set();
  const byWater = shops.slice().sort((a, b) => waterSD(a.x, a.z) - waterSD(b.x, b.z));
  const kindOf = new Map();
  kindOf.set(byWater[0], 'fishmonger'); if (byWater[1]) kindOf.set(byWater[1], 'fishmonger');
  const poor = shops.filter(h => h.wealth === 'poor' && !kindOf.has(h));
  if (poor[0]) kindOf.set(poor[0], 'pawnbroker');
  let k = 0;
  for (const h of shops) if (!kindOf.has(h)) kindOf.set(h, order[k++ % order.length]);
  for (const h of shops) {
    const kind = kindOf.get(h), K = SHOP_KINDS[kind], g = R() < 0.5 ? 'm' : 'f';
    const pick = (a) => a[Math.floor(R() * a.length)];
    let name; do { name = pick(FIRST[g]) + ' ' + pick(LAST[kind]); } while (used.has(name)); used.add(name);
    // behind the counter, between it and the shelves, facing the door
    const back = h.d / 2 - 0.3 - 1.25, lx = h.x - h.face[0] * back, lz = h.z - h.face[1] * back;
    const id = 'shop' + h.id;
    h.shop = kind; h.sign = K.sign; h.keeper = id;
    NPCS[id] = {
      voice: { gender: g === 'm' ? 'male' : 'female', pitch: 0.9 + R() * 0.25, rate: 0.95 + R() * 0.12 }, name, title: K.title,
      pos: cp(lx, lz), rot: Math.atan2(h.face[0], h.face[1]),
      colors: { shirt: [0x8a6a3a, 0x3a5a7a, 0x6a2a2a, 0x4a6a3a, 0x5a3a6a, 0x7a7a6a][Math.floor(R() * 6)], pants: 0x3a2a1a, skin: pick(SKIN), hair: pick(HAIR), ...(g === 'm' && R() < 0.4 ? { beard: pick(HAIR) } : {}), apron: 0xd8d0c0 },
      vendor: K.wares, greet: K.greet, shop: kind,
    };
    SHOPS.push({ house: h.id, kind, npc: id });
  }
})();
