// Pass 2: click through the main flows of each page and report PASS / FAIL.
import { launch } from './cdp.mjs';
const B = 'http://localhost:8000/';
const b = await launch(1280, 900);
const results = [];
const check = async (name, expr) => {
  const v = await b.js(expr);
  const ok = v && !v.__error;
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  → ' + JSON.stringify(v)}`);
  return v;
};
const closeGuide = "document.querySelector('dialog.guide[open] .g-ok')?.click(); true";
const click = sel => `(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return 'missing ${sel.replace(/'/g, '')}'; e.click(); return true})()`;
const errs = label => { if (b.errors.length) results.push(`ERRORS in ${label}: ` + [...new Set(b.errors)].join(' | ')); };

// ---------- LoL ranking ----------
await b.goto(B + 'index.html', 9000); await b.js(closeGuide);
await check('LoL: click champion opens detail', `(${click('#champ-body tr')}) , await new Promise(r=>setTimeout(r,4000)), !document.querySelector('#detail').hidden && document.querySelectorAll('.spike-col').length === 6`);
await check('LoL: switch to 2-item stage', `(${click('[data-stage="2"]')}), await new Promise(r=>setTimeout(r,2500)), document.querySelector('[data-stage="2"]').classList.contains('on')`);
await check('LoL: DPS metric + Marksman filter', `(${click('[data-metric="dps"]')}), await new Promise(r=>setTimeout(r,2500)), (${click('[data-cls="Marksman"]')}), await new Promise(r=>setTimeout(r,800)), document.querySelectorAll('#champ-body tr').length > 10 && document.querySelectorAll('#champ-body tr').length < 60`);
await check('LoL: search Jinx', `(()=>{const i=document.querySelector('#search'); i.value='jinx'; i.dispatchEvent(new Event('input')); return true})(), await new Promise(r=>setTimeout(r,800)), document.querySelectorAll('#champ-body tr').length === 1`);
errs('index');

// ---------- LoL team ----------
await b.goto(B + 'team.html', 9000); await b.js(closeGuide);
await check('Team: change ally top to Darius', `(()=>{const i=document.querySelector('.slot[data-side="ally"][data-i="0"] [data-f="name"]'); i.value='Darius'; i.dispatchEvent(new Event('change',{bubbles:true})); return true})(), await new Promise(r=>setTimeout(r,3000)), document.querySelector('.slot[data-side="ally"][data-i="0"] [data-f="name"]').value === 'Darius'`);
await check('Team: random enemy + results rows', `(${click('[data-random="enemy"]')}), await new Promise(r=>setTimeout(r,3000)), document.querySelectorAll('#result-body tr').length === 6`);
await check('Team: open custom items', `(${click('.slot [data-f="open"]')}), await new Promise(r=>setTimeout(r,500)), document.querySelectorAll('.custom select').length === 5`);
await check('Team: click stage row shows unit detail', `(${click('#result-body tr[data-stage="3"]')}), await new Promise(r=>setTimeout(r,500)), document.querySelector('#stage-detail h2')?.textContent.includes('3')`);
errs('team');

// ---------- TFT ----------
await b.goto(B + 'tft.html', 7000);
await check('TFT: add 3 units to team', `(async()=>{for(let i=0;i<3;i++){document.querySelectorAll('[data-add]')[i].click(); await new Promise(r=>setTimeout(r,200));} return document.querySelectorAll('#team .tunit').length === 3})()`);
await check('TFT: cost filter 5', `(${click('[data-cost="5"]')}), await new Promise(r=>setTimeout(r,500)), [...document.querySelectorAll('#unit-body small')].every(s=>s.textContent.startsWith('5'))`);
await check('TFT: unit detail', `(${click('#unit-body tr')}), await new Promise(r=>setTimeout(r,500)), !document.querySelector('#detail').hidden`);
await check('TFT: clear team', `(${click('#team-clear')}), await new Promise(r=>setTimeout(r,300)), document.querySelectorAll('#team .tunit').length === 0`);
errs('tft');

// ---------- Dota ----------
await b.goto(B + 'dota.html', 6000);
await check('Dota: bracket Archon filter', `(${click('[data-bracket="3"]')}), await new Promise(r=>setTimeout(r,500)), document.querySelector('#count').textContent.includes('Archon')`);
await check('Dota: search player by name', `(${click('[data-tab="player"]')}), (()=>{document.querySelector('#player-q').value='Miracle-'; document.querySelector('#player-form').requestSubmit(); return true})(), await new Promise(r=>setTimeout(r,5000)), document.querySelectorAll('.presult').length > 0`);
await check('Dota: open player from results', `(${click('.presult')}), await new Promise(r=>setTimeout(r,7000)), !!document.querySelector('.pcard h2')`);
await check('Dota: counters for Pudge', `(${click('[data-tab="counter"]')}), await new Promise(r=>setTimeout(r,1500)), (()=>{const i=document.querySelector('#counter-q'); i.value='pudge'; i.dispatchEvent(new Event('input')); return true})(), (${click('.hpick')}), await new Promise(r=>setTimeout(r,5000)), document.querySelectorAll('#counter-out tbody tr').length >= 10`);
errs('dota');

// Valorant / CS2 flows live in flows2.mjs.

console.log(results.join('\n'));
await b.close();
