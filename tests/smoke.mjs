// Pass 1: open every page, report JS errors and whether main content rendered.
import { launch } from './cdp.mjs';
const B = 'http://localhost:8000/';
const pages = {
  'index.html': "document.querySelectorAll('#champ-body tr').length",
  'team.html': "document.querySelectorAll('#result-body tr').length",
  'tft.html': "document.querySelectorAll('#unit-body tr').length",
  'tft-battle.html': "document.querySelectorAll('#bt-board .bu').length",
  'dota.html': "document.querySelectorAll('#hero-body tr').length",
  'valorant.html': "document.querySelectorAll('#board image').length",
  'valorant-eco.html': "document.querySelectorAll('#pool .map-opt').length",
  'cs2.html': "document.querySelectorAll('#board image').length",
  'cs2-eco.html': "document.querySelectorAll('#pool .map-opt').length",
  'about.html': "document.querySelectorAll('.card.link').length",
  'privacy.html': "document.querySelectorAll('h2').length",
};
const b = await launch();
for (const [p, probe] of Object.entries(pages)) {
  await b.goto(B + p, 9000);
  const n = await b.js(probe);
  const guide = await b.js("!!document.querySelector('dialog.guide[open]')");
  console.log(`${p.padEnd(20)} content=${JSON.stringify(n)} guideOpen=${guide} errors=${b.errors.length}`);
  for (const e of [...new Set(b.errors)].slice(0, 6)) console.log('    ' + e);
}
await b.close();
