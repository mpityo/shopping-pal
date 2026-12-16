/**
 * Spec 22, the Market look: each aisle has its own color and a small
 * drawing, so a glance down the List finds Produce, Dairy or Bakery.
 * DOM-free (tested in Node). The colors themselves are CSS tokens
 * (`.tone-<name>` in app.css), light and dark, so this only names them.
 */

/** Every tone app.css defines. An aisle not listed below gets one by its id. */
export const TONES = [
  'green',
  'wheat',
  'coral',
  'red',
  'blue',
  'ice',
  'honey',
  'olive',
  'clay',
  'mustard',
  'rust',
  'plum',
  'teal',
  'slate',
  'pink',
  'gray',
];

/** The built-in departments (data/departments.js): [tone, icon]. */
const LOOKS = {
  produce: ['green', 'leaf'],
  bakery: ['wheat', 'bread'],
  deli: ['coral', 'deli'],
  meat: ['red', 'meat'],
  dairy: ['blue', 'milk'],
  frozen: ['ice', 'snow'],
  breakfast: ['honey', 'bowl'],
  canned: ['olive', 'can'],
  pasta: ['clay', 'pasta'],
  condiments: ['mustard', 'jar'],
  spices: ['rust', 'jar'],
  snacks: ['plum', 'snack'],
  drinks: ['teal', 'cup'],
  paper: ['slate', 'box'],
  cleaning: ['slate', 'spray'],
  laundry: ['slate', 'spray'],
  kitchen: ['slate', 'box'],
  personalcare: ['pink', 'drop'],
  other: ['gray', 'basket'],
};

/** 24×24 stroked drawings, each a set of SVG elements. */
export const ICONS = {
  leaf: '<path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z"/><path d="M5 19l7-7"/>',
  bread: '<path d="M5 11a4 4 0 0 1 3-6h8a4 4 0 0 1 3 6v8H5z"/><path d="M9 11v8M15 11v8"/>',
  deli: '<path d="M4 10h16l-1.5 9h-13z"/><path d="M7 10a5 5 0 0 1 10 0"/>',
  meat: '<path d="M14.5 4.5a5 5 0 0 1 2.8 8.5l-4.3 4.3a3.5 3.5 0 0 1-5-5l4.3-4.3a5 5 0 0 1 2.2-3.5z"/><path d="M7.5 16.5L4 20"/>',
  milk: '<path d="M8 3h8v3l2 3v12H6V9l2-3z"/><path d="M6 12h12"/>',
  snow: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/>',
  bowl: '<path d="M3 11h18a9 9 0 0 1-18 0z"/><path d="M8 7c0-2 2-2 2-4M13 7c0-2 2-2 2-4"/>',
  can: '<ellipse cx="12" cy="5.5" rx="6" ry="2.5"/><path d="M6 5.5v13c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-13M6 10h12"/>',
  pasta: '<path d="M4 20L20 4M7 20L20 7M4 17L17 4"/>',
  jar: '<path d="M8 3h8v3H8z"/><path d="M7 6h10l1 3v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V9z"/>',
  snack: '<path d="M7 3h10l-1 4 1 4-1 4 1 4-1 2H7l-1-2 1-4-1-4 1-4-1-4z"/>',
  cup: '<path d="M6 7h12l-1.5 14h-9z"/><path d="M12 7l2-4h3"/>',
  box: '<path d="M3 8l9-4 9 4v9l-9 4-9-4z"/><path d="M3 8l9 4 9-4M12 12v9"/>',
  spray: '<path d="M9 9h6v12H9z"/><path d="M10 9V6h4v3M14 6h4M18 3v6"/>',
  drop: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>',
  basket: '<path d="M3 10h18l-2 10H5z"/><path d="M8 10l3-6M16 10l-3-6"/>',
};

/** A department's tone and drawing. Unknown ids (a store's own aisle) get a steady tone. */
export function aisleLook(deptId) {
  const look = LOOKS[deptId];
  if (look) return { tone: look[0], icon: look[1] };
  return { tone: TONES[hash(String(deptId ?? 'other')) % TONES.length], icon: 'basket' };
}

/** The SVG for an aisle's drawing, ready for innerHTML. */
export function aisleIconSvg(deptId, size = 18) {
  const { icon } = aisleLook(deptId);
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[icon] ?? ICONS.basket}</svg>`;
}

function hash(text) {
  let n = 0;
  for (const ch of text) n = (n * 31 + ch.codePointAt(0)) >>> 0;
  return n;
}
