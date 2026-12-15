/**
 * Cartload's icon, drawn once: a list with the first row checked, on tomato.
 * Writes assets/icon.svg and renders every PNG size from it.
 *
 *   node tools/icon/make-icons.cjs
 *
 * Needs Playwright (not a dependency of the app, which has none):
 *   npm i -g playwright && npx playwright install chromium
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const RED = '#D4401C';

/** The art on a 180 unit square. `inset` shrinks it for the maskable safe zone. */
function art(inset = 0) {
  const s = (180 - inset * 2) / 180;
  return `<g transform="translate(${inset} ${inset}) scale(${s})">
    <circle cx="58" cy="62" r="16" fill="#fff"/>
    <path d="M50 62l6 6 11-12" stroke="${RED}" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="86" y="56" width="52" height="12" rx="6" fill="#fff"/>
    <circle cx="58" cy="104" r="14" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="5"/>
    <rect x="86" y="98" width="52" height="12" rx="6" fill="#fff" fill-opacity=".7"/>
    <circle cx="58" cy="140" r="14" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="5"/>
    <rect x="86" y="134" width="38" height="12" rx="6" fill="#fff" fill-opacity=".45"/>
  </g>`;
}

const svg = ({ rounded = true, inset = 0 } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180" role="img" aria-label="Cartload">
  <!-- Cartload: a list with the first row checked. No letters, so it survives a rename. -->
  <rect width="180" height="180" ${rounded ? 'rx="40" ' : ''}fill="${RED}"/>
  ${art(inset)}
</svg>
`;

async function main() {
  fs.writeFileSync(path.join(ROOT, 'assets/icon.svg'), svg());
  let chromium;
  try {
    ({ chromium } = require('playwright'));
  } catch {
    console.log('Wrote assets/icon.svg. Install Playwright to render the PNGs (see the top of this file).');
    return;
  }
  const browser = await chromium.launch();
  const page = await browser.newPage();
  // apple-touch: square (iOS rounds it). 192/512: rounded. Maskable: full bleed, art in the safe zone.
  const outputs = [
    ['assets/icon-180.png', 180, svg({ rounded: false })],
    ['assets/icon-192.png', 192, svg()],
    ['assets/icon-512.png', 512, svg()],
    ['assets/icon-maskable.png', 512, svg({ rounded: false, inset: 22 })],
  ];
  for (const [file, size, markup] of outputs) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{width:${size}px;height:${size}px;display:block}</style>${markup}`,
    );
    await page.screenshot({ path: path.join(ROOT, file), omitBackground: true });
    console.log('Wrote', file);
  }
  await browser.close();
}

main();
