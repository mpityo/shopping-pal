/**
 * Deal matching (spec 08): which of this week's deals are the things you buy,
 * and why.
 *
 * The old matcher counted any shared word of five letters or more, so smoked
 * paprika matched Eckrich smoked sausage and sour cream matched Ben & Jerry's.
 * This one works the way you'd read the ad:
 *
 *  1. Find what the deal is selling: its head noun ("Kraft Shredded Cheese"
 *     sells cheese; "Sanders Chocolate Sea Salt Caramels" sells caramels).
 *     A deal that offers two things ("Lunch Meats Or Fully Cooked Bacon") is
 *     read as two.
 *  2. Find what your item is: its head noun, plus the words that narrow it.
 *     "Shredded cheese" is cheese, narrowed by "shredded". Some heads are two
 *     words that mean one thing: "sour cream", "cream cheese", "olive oil".
 *  3. A deal is for your item when the heads agree. Then the narrowing words
 *     decide how sure it is:
 *       - a kind word on your item ("turkey" in "Turkey sausage", "wheat" in
 *         "Wheat tortillas") must be in the deal, or it is not your thing;
 *       - a kind word on the deal that your item doesn't have ("salami" in
 *         "Salami Nuggets", "gouda" in "Gouda Cheese") also rules it out;
 *       - a brand or describing word on your item that the deal doesn't have
 *         ("Publix" in "Publix fresh bread", "light vanilla" on a yogurt)
 *         makes it a close match, shown with the difference, never added by
 *         Add All.
 *  4. Items you name by brand ("La Croix", "Lime Away") match a deal that
 *     names the same thing, whatever it is selling.
 *
 * Things you've bought before rank first, and the reason says so.
 * The ad comes in English and Spanish; a Spanish line is read in English, and
 * dropped when the same brand's English line is there.
 *
 * DOM-free, so it is tested in Node.
 */
import { normalize } from './util.js';

// ── Words ────────────────────────────────────────────────────────────────

/** Words that say nothing about the product. */
const STOP = new Set([
  'the', 'and', 'or', 'of', 'with', 'for', 'in', 'a', 'an', 'to', 'free', 'buy', 'one', 'get', 'bogo',
  'sale', 'save', 'off', 'oz', 'ct', 'lb', 'lbs', 'pack', 'size', 'family', 'value', 'assorted',
  'varieties', 'variety', 'selected', 'select', 'each', 'any', 'all', 'various', 'premium', 'style',
  'item', 'items', 'new', 'count', 'ready', 'bake', 'co', 'inc', 'brand',
]);

/** Packaging: dropped from an item name when there's anything else in it. */
const PACKAGING = new Set(['cup', 'tub', 'jar', 'can', 'canned', 'bottle', 'box', 'carton', 'container']);

/**
 * Words that describe without changing what the thing is. Missing from the
 * deal, they make a close match, not a wrong one.
 */
const DESCRIBING = new Set([
  'light', 'lite', 'vanilla', 'sliced', 'slice', 'whole', 'fresh', 'frozen', 'organic', 'natural',
  'low', 'sodium', 'reduced', 'fat', 'free', 'sugar', 'diet', 'zero', 'mini', 'large', 'medium', 'small',
  'baby', 'shredded', 'grated', 'minced', 'ground', 'smoked', 'grilled', 'cooked', 'pre', 'fully',
  'instant', 'plain', 'unsweetened', 'sweet', 'mild', 'hot', 'spicy', 'thin', 'thick', 'boneless',
  'skinless', 'mixed', 'classic', 'honey', 'imported', 'pure', 'raw', 'roasted', 'salted', 'unsalted',
  'crunchy', 'crispy', 'soft', 'marinated', 'seedless', 'tender', 'young', 'extra', 'virgin', 'greek',
  'italian', 'french', 'polish', 'baked', 'pitted', 'dried', 'flavored', 'strip', 'bite', 'piece',
  'chunk', 'stick', 'kid', 'specialty', 'original', 'cane', 'chopped', 'sparkling', 'red', 'white',
  'green', 'blue', 'black', 'yellow', 'quick', 'golden',
]);

/**
 * Kind words: they say what the thing is made of or is. On your item they
 * must be in the deal; on the deal they must be on your item.
 */
const KIND = new Set([
  'chicken', 'turkey', 'beef', 'pork', 'ham', 'salami', 'pepperoni', 'bacon', 'sausage', 'salmon',
  'tuna', 'shrimp', 'fish', 'steak', 'egg', 'wheat', 'corn', 'oat', 'rice', 'almond', 'cow', 'soy',
  'coconut', 'potato', 'tortilla', 'apple', 'cheese', 'cheddar', 'mozzarella', 'gouda', 'parmesan',
  'feta', 'provolone', 'swiss', 'chocolate', 'caramel', 'peanut', 'strawberry', 'blueberry',
  'cranberry', 'garlic', 'onion', 'tomato', 'pasta', 'plantain', 'fruit', 'veggie', 'vegetable',
  'cream', 'butter', 'milk', 'yogurt', 'cookie', 'cracker', 'pretzel', 'bean', 'pea', 'carrot',
  'spinach', 'mushroom', 'pepper', 'lemon', 'lime', 'orange', 'grape', 'banana', 'berry', 'cherry',
  'pear', 'peach', 'mango', 'pineapple', 'nut', 'pecan', 'walnut', 'cashew', 'pistachio', 'kielbasa',
  'cannellini', 'pinto', 'kidney', 'garbanzo', 'chickpea', 'mignon',
  'meatball', 'lunch', 'deli', 'pizza', 'taco', 'gravy', 'toast', 'salt',
]);

/**
 * Things a deal can be selling. The deal's head is the last of these in it.
 * Kept to grocery nouns so that brand words ("Newman's Own", "General Mills
 * Chex") never read as the product.
 */
const NOUNS = new Set([
  ...KIND,
  'bread', 'bagel', 'bun', 'roll', 'muffin', 'donut', 'tortilla', 'wrap', 'cereal', 'oats', 'granola',
  'yogurt', 'skyr', 'creamer', 'juice', 'water', 'soda', 'beer', 'wine', 'coffee', 'tea', 'drink',
  'sauce', 'salsa', 'dip', 'hummus', 'dressing', 'vinaigrette', 'mayo', 'ketchup', 'mustard', 'syrup',
  'jelly', 'jam', 'oil', 'vinegar', 'spice', 'seasoning', 'flour', 'sugar', 'dough', 'mix', 'soup',
  'broth', 'meal', 'entree', 'dinner', 'platter', 'tray', 'kit', 'salad', 'chip', 'crisp', 'snack',
  'candy', 'candies', 'bar', 'wafer', 'pudding', 'jello', 'ice', 'crouton', 'breadstick', 'stromboli',
  'apple', 'pear', 'cucumber', 'vegetable', 'meat', 'breast', 'thigh', 'wing', 'tender', 'nugget',
  'loin', 'tenderloin', 'filet', 'fillet', 'strip', 'bite', 'piece', 'chunk', 'stick', 'slice',
  'paprika', 'tissue', 'paper', 'towel', 'bag', 'foil', 'detergent', 'softener', 'soap', 'wash',
  'toothpaste', 'deodorant', 'conditioner', 'shampoo', 'bandage', 'relief', 'spaghetti', 'spaghettio',
  'penne', 'orzo', 'macaroni', 'mac', 'peanut', 'trail', 'cherry', 'avocado', 'potato', 'whiting',
  'pod', 'glove', 'bleach', 'remover', 'feta', 'tzatziki', 'sprout', 'broccoli', 'celery', 'dill',
  'parsley', 'cilantro', 'chive', 'thyme', 'seed', 'flake', 'peppercorn', 'date', 'applesauce',
  'bit', 'spray', 'powder', 'leaf', 'remover', 'gratin', 'sub',
]);

/**
 * How a thing is cut or made. A deal in one form is not your item in
 * another: ground turkey is not sliced turkey, cooked bacon is not raw.
 */
const FORMS = new Set(['sliced', 'slice', 'ground', 'shredded', 'grated', 'minced', 'chopped', 'diced', 'crushed', 'cooked', 'smoked']);

/** Item names too broad to claim a deal for: "Snacks" is every snack in the ad. */
const BROAD = new Set(['snack', 'mix', 'meal', 'entree', 'food']);

/** Two words that name one thing. Read as one head. */
const COMPOUNDS = new Set([
  'ice cream', 'sour cream', 'cream cheese', 'cottage cheese', 'string cheese', 'olive oil',
  'sea salt', 'peanut butter', 'chicken breast', 'turkey breast', 'lunch meat', 'tortilla chip',
  'potato chip', 'plantain chip', 'pasta sauce', 'tomato sauce', 'soy sauce', 'hot sauce',
  'chile sauce', 'alfredo sauce', 'almond milk', 'oat milk', 'coconut milk', 'cow milk',
  'orange juice', 'lime juice', 'lemon juice', 'green onion', 'bell pepper', 'sweet potato',
  'hot dog', 'toilet paper', 'paper towel', 'trash bag', 'parchment paper', 'aluminum foil',
  'cookie dough', 'trail mix', 'nut mix', 'snack mix', 'salad mix', 'gravy mix', 'fruit snack',
  'black pepper', 'pepper flake', 'garlic powder', 'french toast', 'body wash', 'face wash',
  'fabric softener', 'laundry detergent', 'coffee creamer', 'mac cheese', 'wine vinegar',
  'italian ice', 'taco seasoning', 'pork loin', 'chicken bite', 'chicken salad', 'french onion',
  'filet mignon', 'rice mix', 'bacon bit',
]);

/** A few names written two ways. */
const SAME = new Map([
  ['mayonnaise', 'mayo'],
  ['jell', 'jello'],
  ['veggies', 'vegetable'],
  ['veggie', 'vegetable'],
  ['vegetables', 'vegetable'],
  ['oatmeal', 'oats'],
  ['oat', 'oats'],
  ['spaghettios', 'spaghettio'],
  ['entrees', 'entree'],
  ['crisps', 'crisp'],
  ['candies', 'candy'],
  ['tenders', 'tender'],
  ['filets', 'filet'],
]);

/**
 * The ad's Spanish lines, read in English. Phrases first, in the order an
 * English speaker would say them; then single words.
 */
const SPANISH_PHRASES = [
  ['caramelos de chocolate con sal de mar', 'sea salt chocolate caramels'],
  ['pechuga de pollo deshuesada y sin piel', 'boneless skinless chicken breast'],
  ['pechuga de pollo', 'chicken breast'],
  ['pechuga de pavo tierno', 'young turkey breast'],
  ['pechuga de pavo', 'turkey breast'],
  ['carne molida de pavo', 'ground turkey'],
  ['carne molida de res', 'ground beef'],
  ['carne molida', 'ground meat'],
  ['carnes frias', 'lunch meats'],
  ['leche de almendra', 'almond milk'],
  ['leche de avena', 'oat milk'],
  ['aceite de oliva importado', 'imported olive oil'],
  ['aceite de oliva', 'olive oil'],
  ['salsa de tomate', 'tomato sauce'],
  ['salsa para pasta', 'pasta sauce'],
  ['mezcla para salsa gravy', 'gravy mix'],
  ['crema para cafe', 'coffee creamer'],
  ['crema de sopa', 'cream soup'],
  ['queso mozzarella fresco', 'fresh mozzarella cheese'],
  ['queso rallado', 'shredded cheese'],
  ['macarrones con queso', 'mac cheese'],
  ['tortillas de huevo', 'egg tortillas'],
  ['tostaditas de tortilla', 'tortilla chips'],
  ['papitas fritas', 'potato chips'],
  ['platanitos fritos', 'plantain chips'],
  ['platanitos', 'plantain chips'],
  ['condimento para tacos', 'taco seasoning'],
  ['azucar de cana pura', 'pure cane sugar'],
  ['azucar de cana', 'cane sugar'],
  ['palitos de tostadas francesas', 'french toast sticks'],
  ['palitos de pan italiano', 'italian breadsticks'],
  ['palitos de pan', 'breadsticks'],
  ['jalea de fresa', 'strawberry jelly'],
  ['meriendas de fruta', 'fruit snacks'],
  ['mezcla de merienda', 'snack mix'],
  ['kit de ensalada picada', 'chopped salad kit'],
  ['bocaditos de pollo', 'chicken bites'],
  ['bistec de palomilla', 'steak'],
  ['lomo de cerdo marinado', 'marinated pork loin'],
  ['salchicha polaca o ahumada', 'polish sausage or smoked sausage'],
  ['bandeja mediana de variedad de dips', 'dips platter'],
  ['bandeja mediana de camarones', 'medium shrimp platter'],
  ['comidas de camaron', 'shrimp entrees'],
  ['comidas para preparar en sarten', 'skillet meals'],
  ['yogur estilo griego', 'greek style yogurt'],
  ['yogur organico para ninos', 'organic kids yogurt'],
  ['helado italiano', 'italian ice'],
  ['pudin instantaneo', 'instant pudding'],
  ['trozos de salami', 'salami chunks'],
  ['pepinos tiernos sin semillas', 'seedless cucumbers'],
  ['avena instantanea', 'instant oatmeal'],
  ['barra de chocolate', 'chocolate bar'],
  ['masa para galletas', 'cookie dough'],
  ['pan de trigo con miel', 'honey wheat bread'],
  ['galletas especiales saladas', 'specialty crackers'],
  ['galletas saladas organicas', 'organic crackers'],
  ['galletas saladas horneadas', 'baked crackers'],
  ['galletas saladas', 'crackers'],
  ['dip de hummus', 'hummus'],
  ['peras organicas', 'organic pears'],
  ['tamano familiar', ''],
  ['tamano', ''],
  ['paquete de', ''],
];

const SPANISH_WORDS = new Map([
  ['queso', 'cheese'], ['arroz', 'rice'], ['harina', 'flour'], ['cerveza', 'beer'],
  ['refrescos', 'soda'], ['atun', 'tuna'], ['manzanas', 'apples'], ['sopa', 'soup'],
  ['donas', 'donuts'], ['frijoles', 'beans'], ['albondigas', 'meatballs'], ['especias', 'spices'],
  ['mayonesa', 'mayo'], ['vegetales', 'vegetables'], ['peras', 'pears'], ['helado', 'ice cream'],
  ['tocino', 'bacon'], ['caramelos', 'caramels'], ['crutones', 'croutons'], ['caldo', 'broth'],
  ['comidas', 'entrees'], ['galletas', 'cookies'], ['merenditas', 'snacks'], ['chocolates', 'chocolates'],
  ['organico', 'organic'], ['organicos', 'organic'], ['organica', 'organic'], ['organicas', 'organic'],
  ['yogur', 'yogurt'], ['pudin', 'pudding'], ['instantaneo', 'instant'], ['o', 'or'], ['y', 'and'],
  ['familiar', ''], ['de', ''], ['para', ''], ['con', ''], ['sin', ''], ['en', ''],
]);

/** Marks a line as Spanish. */
const SPANISH_MARK =
  /\b(de|para|con|sin|queso|yogur|leche|carnes?|pollo|pavo|cerdo|helado|tocino|galletas|caramelos|platanitos|sopa|caldo|arroz|harina|cerveza|refrescos|atun|manzanas|donas|frijoles|albondigas|especias|mayonesa|vegetales|peras|crutones|comidas|merenditas|avena|papitas|pepinos|pechuga|salchicha|bistec|bandeja|bocaditos|trozos|palitos|tostaditas|azucar|jalea|meriendas|masa|aceite|crema|condimento|mezcla|pudin|chocolates|lomo|tamano)\b/;

function translate(text) {
  let t = ` ${normalize(text)} `;
  if (!SPANISH_MARK.test(t)) return { text: t.trim(), spanish: false };
  for (const [es, en] of SPANISH_PHRASES) t = t.replace(` ${es} `, ` ${en} `);
  t = t
    .trim()
    .split(' ')
    .map((w) => (SPANISH_WORDS.has(w) ? SPANISH_WORDS.get(w) : w))
    .join(' ');
  return { text: t.replace(/\s+/g, ' ').trim(), spanish: true };
}

/** Plural to singular, near enough to compare two names. */
export function stem(word) {
  if (SAME.has(word)) return SAME.get(word);
  let w = word;
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && /(oes|ches|shes|sses|xes)$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  return SAME.get(w) ?? w;
}

function tokens(text) {
  return tokenPairs(text).map((t) => t.stem);
}

/** Words with how they were written, for reasons in the item's own words. */
function tokenPairs(text) {
  return normalize(text)
    .replace(/\bjell o\b/g, 'jello')
    .replace(/\bpre cooked\b/g, 'cooked')
    .replace(/\bmac (and|n) cheese\b/g, 'mac cheese')
    .replace(/\bbathroom tissue\b/g, 'toilet paper')
    .replace(/\bben jerry s\b/g, 'ben jerry')
    // A boxed side, not a bag of rice.
    .replace(/\brice a roni( rice)?\b/g, 'riceroni rice mix')
    .replace(/\barroz riceroni rice mix\b/g, 'riceroni rice mix')
    .split(' ')
    .filter((w) => w && w !== 's' && !STOP.has(w))
    .map((raw) => ({ raw, stem: stem(raw) }));
}

/** The head of a run of words: the last noun, or the compound it ends. */
function headOf(words, { fallback = false } = {}) {
  let at = -1;
  for (let i = words.length - 1; i >= 0; i--) {
    if (NOUNS.has(words[i])) {
      at = i;
      break;
    }
  }
  if (at < 0) {
    if (!fallback || !words.length) return null;
    at = words.length - 1;
  }
  if (at > 0 && COMPOUNDS.has(`${words[at - 1]} ${words[at]}`)) {
    return { phrase: `${words[at - 1]} ${words[at]}`, start: at - 1, end: at };
  }
  return { phrase: words[at], start: at, end: at };
}

// ── Items and deals, read once ───────────────────────────────────────────

/** An item name, read: "Jello / pudding" is two names for one item. */
export function readItem(item) {
  const names = String(item.name).split('/').map((n) => n.trim()).filter(Boolean);
  return {
    item,
    names: names.map((name) => {
      let pairs = tokenPairs(name);
      const unpacked = pairs.filter((p) => !PACKAGING.has(p.stem));
      if (unpacked.length) pairs = unpacked;
      const words = pairs.map((p) => p.stem);
      const raw = pairs.map((p) => p.raw);
      const head = headOf(words, { fallback: true });
      const mods = words.filter((_, i) => !head || i < head.start || i > head.end);
      return { name, words, raw, head, mods, brandLike: head && !NOUNS.has(words[head.end]) };
    }),
  };
}

/** A deal, read: each thing it offers, in English. */
export function readDeal(deal) {
  const { text, spanish } = translate(`${deal.title} ${deal.brand ?? ''}`);
  const parts = text
    .split(/\bor\b|;|,/)
    .map((p) => tokens(p))
    .filter((w) => w.length);
  // "Lunch Meats Or Fully Cooked Bacon": the brand at the front belongs to both.
  const offers = parts.map((words) => ({ words, head: headOf(words) }));
  return { deal, spanish, words: tokens(text), offers };
}

/** Words on a name that are not the head, sorted by what they do. */
function classify(word) {
  if (KIND.has(word)) return 'kind';
  if (DESCRIBING.has(word) || NOUNS.has(word)) return 'describing';
  return 'brand';
}

/**
 * One item name against one thing a deal offers. Returns null, or
 * { strength: 'strong' | 'close', on, missing }.
 */
function compare(name, offer, dealWords) {
  if (!name.head) return null;
  const has = (w) => offer.words.includes(w) || dealWords.includes(w);

  // Items named by brand or by a name the ad will use as is.
  if (name.brandLike) {
    const phrase = name.words.join(' ');
    if (` ${dealWords.join(' ')} `.includes(` ${phrase} `)) {
      return { strength: 'strong', on: 'name', missing: [] };
    }
    return null;
  }

  if (!offer.head || BROAD.has(name.head.phrase)) return null;
  let sameHead = offer.head.phrase === name.head.phrase;

  // "Mozzarella" is the cheese in "Fresh Mozzarella Cheese".
  const generic = new Set(['cheese', 'meat', 'fish', 'vegetable', 'fruit']);
  if (!sameHead && !name.mods.length && name.head.start === name.head.end && generic.has(offer.head.phrase)) {
    sameHead = offer.words[offer.head.start - 1] === name.head.phrase;
  }
  if (!sameHead) return null;

  // The deal's own kind words must be on your item, or it's another thing.
  const dealMods = offer.words.slice(0, offer.head.start).filter((w) => w !== name.head.phrase);
  const itemWords = new Set(name.words);
  for (const w of dealMods) {
    if ((KIND.has(w) || FORMS.has(w)) && !itemWords.has(w)) return null;
  }

  const missing = [];
  for (const w of name.mods) {
    if (has(w)) continue;
    const kind = classify(w);
    if (kind === 'kind') return null;
    missing.push({ word: w, kind });
  }
  // The item's own words that the deal shares, for the reason line.
  const what = name.raw.filter((_, i) => (i >= name.head.start && i <= name.head.end) || (has(name.words[i]) && i < name.head.start));
  // What the deal says that yours doesn't ("honey" on a honey wheat bread).
  const extra = dealMods.filter((w) => classify(w) !== 'brand' && !itemWords.has(w));
  return {
    strength: missing.length ? 'close' : 'strong',
    on: 'kind',
    missing,
    what: what.join(' '),
    yours: name.raw.slice(0, name.head.start).join(' '),
    theirs: extra.length ? dealMods.filter((w) => classify(w) !== 'brand').join(' ') : '',
  };
}

// ── Reasons, in plain words ──────────────────────────────────────────────

function boughtLine(stat) {
  if (!stat) return null;
  return stat.count === 1 ? 'bought once' : `bought ${stat.count} times`;
}

/**
 * Why a deal is on your list of matches, in a line:
 * "Both are shredded cheese · bought 6 times",
 * "Close: yours is light vanilla", "Same name: La Croix".
 */
export function reasonFor(match) {
  const bought = boughtLine(match.stat);
  let line;
  if (match.strength === 'strong') {
    line = match.on === 'name' ? `Same name: ${match.item.name}` : `Both are ${match.what || 'the same thing'}`;
  } else {
    const brand = match.missing.filter((m) => m.kind === 'brand').map((m) => m.word);
    const desc = match.missing.filter((m) => m.kind !== 'brand').map((m) => m.word);
    if (brand.length && !desc.length) line = `Close: yours is ${titleWords(brand)}, this is another brand`;
    else if (match.theirs) line = `Close: yours is ${match.yours}, this is ${match.theirs}`;
    else line = `Close: yours is ${desc.join(' ')}`;
  }
  return bought ? `${line} · ${bought}` : line;
}

function titleWords(words) {
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

// ── Matching ─────────────────────────────────────────────────────────────

/** How a "Not This" is remembered: per item, by the deal's wording. */
export function declineKey(deal) {
  return normalize(deal.title);
}

/**
 * Drop Spanish lines whose English twin is in the ad: same brand word and
 * the same thing on offer.
 */
export function dropTwins(readDeals) {
  const english = readDeals.filter((d) => !d.spanish);
  return readDeals.filter((d) => {
    if (!d.spanish) return true;
    const brands = d.words.filter((w) => classify(w) === 'brand' && w.length > 2);
    const heads = new Set(d.offers.map((o) => o.head?.phrase).filter(Boolean));
    return !english.some(
      (e) =>
        brands.some((b) => e.words.includes(b)) &&
        (!heads.size || e.offers.some((o) => o.head && heads.has(o.head.phrase))),
    );
  });
}

/**
 * Link deals to the things you buy.
 *
 * `stats`: Map of item id -> { count, last } from trips (insights.itemStats).
 * Returns one match per item, its best: strong before close, things you've
 * bought before first. Each match has { item, deal, strength, reason, stat }.
 * Matches you turned down (item.dealsDeclined) are left out.
 */
export function matchDeals(deals, catalog, { stats = new Map() } = {}) {
  if (!deals.length || !catalog.length) return [];
  const items = catalog.map(readItem);
  const read = dropTwins(deals.map(readDeal));

  const best = new Map();
  for (const d of read) {
    for (const { item, names } of items) {
      const declined = item.dealsDeclined ?? [];
      if (declined.includes(declineKey(d.deal))) continue;
      let found = null;
      for (const name of names) {
        for (const offer of d.offers) {
          const r = compare(name, offer, d.words);
          if (r && (!found || (r.strength === 'strong' && found.strength !== 'strong'))) found = r;
        }
      }
      if (!found) continue;
      const stat = stats.get(item.id) ?? null;
      const match = { item, deal: d.deal, ...found, stat };
      match.reason = reasonFor(match);
      match.score = (found.strength === 'strong' ? 1000 : 0) + (stat ? 100 + Math.min(stat.count, 50) : 0) - found.missing.length;
      const prev = best.get(item.id);
      if (!prev || match.score > prev.score) best.set(item.id, match);
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
}
