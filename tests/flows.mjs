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

// ---------- Valorant match plan: full flow ----------
await b.goto(B + 'valorant-eco.html', 9000); await b.js(closeGuide);
await b.js("localStorage.removeItem('vp-eco'); location.reload(); true"); await b.sleep(9000); await b.js(closeGuide);
await check('Eco: choose Bo3 + RPS win + team A', `(${click('[data-format="bo3"]')}), (${click('[data-rps="win"]')}), await new Promise(r=>setTimeout(r,300)), (${click('[data-winner-team="A"]')}), await new Promise(r=>setTimeout(r,300)), document.querySelector('#rps-hint').textContent.includes('A')`);
await check('Eco: complete veto by clicks', `(async()=>{for(let i=0;i<12;i++){const side=document.querySelector('.vg-split .half.choose'); if(side){side.click(); await new Promise(r=>setTimeout(r,200)); continue;} const m=document.querySelector('.vopt:not([disabled])'); if(!m) break; m.click(); await new Promise(r=>setTimeout(r,200));} return document.querySelector('#veto-now').className.includes('done')})()`);
await check('Eco: draft agents for 3 maps', `(async()=>{for(let g=0;g<3;g++){document.querySelector('[data-draft-game="'+g+'"]').click(); await new Promise(r=>setTimeout(r,150)); for(let k=0;k<5;k++){document.querySelector('.agent-opt:not([disabled])').click(); await new Promise(r=>setTimeout(r,100));} document.querySelector('#random-enemy').click(); await new Promise(r=>setTimeout(r,150));} return !document.querySelector('#start-plan').disabled})()`);
await check('Eco: start plan view', `await new Promise(r=>setTimeout(r,800)), (${click('#start-plan')}), await new Promise(r=>setTimeout(r,2500)), !document.querySelector('#plan-view').hidden && document.querySelectorAll('.lcard').length > 10`);
await check('Eco: record win then loss', `(${click('[data-result="W"]')}), await new Promise(r=>setTimeout(r,800)), (${click('[data-result="L"]')}), await new Promise(r=>setTimeout(r,800)), document.querySelector('.scoreline').textContent.replace(/\\s/g,'').includes('1–1')`);
await check('Eco: open editor from timeline', `(${click('.tl-cell.next')}), await new Promise(r=>setTimeout(r,800)), !!document.querySelector('#editor[open] .lo-table')`);
await check('Eco: set money 9000 + full buy + save', `(()=>{const f=document.querySelector('#editor form'); f.credits.value='9000'; document.querySelector('#editor [data-quick="full"]').click(); return true})(), await new Promise(r=>setTimeout(r,300)), (${click('#editor [data-save-edit]')}), await new Promise(r=>setTimeout(r,1200)), document.querySelector('.box.us b').textContent.replace(/,/g,'') === '9000'`);
await check('Eco: expand a tree branch', `(()=>{const n=document.querySelectorAll('.lcard').length; document.querySelector('.lcard .expand').click(); return new Promise(r=>setTimeout(()=>r(document.querySelectorAll('.lcard').length > n),1500))})()`);
await check('Eco: zoom in / fit', `(()=>{const v0=document.querySelector('#zoom-val').textContent; document.querySelector('#zoom-in').click(); const v1=document.querySelector('#zoom-val').textContent; document.querySelector('#zoom-fit').click(); return v0!==v1})()`);
await check('Eco: switch to map 2 tab', `(${click('[data-game="1"]')}), await new Promise(r=>setTimeout(r,1500)), document.querySelector('#map-card b').textContent.includes('2')`);
await check('Eco: history undo (ย้อน)', `(${click('[data-game="0"]')}), await new Promise(r=>setTimeout(r,1200)), (${click('[data-cut="1"]')}), await new Promise(r=>setTimeout(r,800)), document.querySelector('.scoreline').textContent.replace(/\\s/g,'').includes('1–0')`);
const plannerHref = await b.js("document.querySelector('.mapbtn')?.getAttribute('href')");
errs('valorant-eco');

// ---------- Valorant planner from a round ----------
await b.goto(B + plannerHref, 9000); await b.js(closeGuide);
await check('Planner: drafted 10 tokens placed', "document.querySelectorAll('#board .token').length === 10");
const boardClick = (fx, fy) => `(()=>{const s=document.querySelector('#board'); const r=s.getBoundingClientRect(); const x=r.left+r.width*${fx}, y=r.top+r.height*${fy}; for (const t of ['pointerdown','pointerup']) s.dispatchEvent(new PointerEvent(t,{clientX:x,clientY:y,bubbles:true,pointerId:1})); return true})()`;
await check('Planner: select token + draw path', `(()=>{const t=document.querySelector('#board .token.ally'); const r=t.getBoundingClientRect(); for (const ty of ['pointerdown','pointerup']) t.dispatchEvent(new PointerEvent(ty,{clientX:r.left+r.width/2,clientY:r.top+r.height/2,bubbles:true,pointerId:1})); return true})(), (${click('[data-tool="path"]')}), ${boardClick(0.5, 0.5)}, ${boardClick(0.55, 0.45)}, await new Promise(r=>setTimeout(r,500)), document.querySelectorAll('#board .path').length >= 1`);
await check('Planner: place an ability', `(${click('#abilities [data-ability]')}), ${boardClick(0.45, 0.5)}, ${boardClick(0.47, 0.52)}, await new Promise(r=>setTimeout(r,500)), document.querySelectorAll('#board [data-ab]').length >= 1`);
await check('Planner: autosave state shown', "document.querySelector('#save-state').textContent.includes('บันทึก')");
await check('Planner: simulate 200 rounds', `(${click('#simulate')}), await new Promise(r=>setTimeout(r,3000)), document.querySelector('#sim-result').textContent.includes('%')`);
await check('Planner: play timeline', `(${click('#play')}), await new Promise(r=>setTimeout(r,1500)), (${click('#play')}), document.querySelector('#clock').textContent !== '1:40'`);
await check('Planner: share link created', `(${click('#share-plan')}), await new Promise(r=>setTimeout(r,1500)), (document.querySelector('.share-url')?.value || '').includes('#p=')`);
const shareUrl = await b.js("document.querySelector('.share-url')?.value");
await check('Planner: library opens and lists round', `(${click('#open-library')}), await new Promise(r=>setTimeout(r,800)), document.querySelectorAll('#library[open] .lib-list li').length >= 1`);
await check('Planner: save as named plan', `(()=>{document.querySelector('#save-name').value='ทดสอบ'; document.querySelector('#save-named').click(); return new Promise(r=>setTimeout(()=>r(document.querySelector('#library').textContent.includes('ทดสอบ')),800))})()`);
errs('planner');
if (shareUrl) {
  await b.goto(shareUrl.replace('https://tanaboonthrid-spec.github.io/game-stats/', B), 9000); await b.js(closeGuide);
  await check('Share link reopens plan', "document.querySelectorAll('#board .token').length === 10 && document.querySelector('#hint').textContent.includes('ลิงก์')");
  errs('share open');
}

// ---------- CS2 quick flow ----------
await b.goto(B + 'cs2-eco.html', 10000); await b.js(closeGuide);
await check('CS2: bo1 + rps lose + bot veto', `(${click('[data-format="bo1"]')}), (${click('[data-rps="lose"]')}), await new Promise(r=>setTimeout(r,300)), (async()=>{for(let i=0;i<10;i++){ if(document.querySelector('#veto-now').className.includes('done')) break; const bot=document.querySelector('#veto-bot'); const us=document.querySelector('#veto-now .vn-team.us'); if(!us){bot.click();} else {const s=document.querySelector('.vg-split .half.choose'); if(s) s.click(); else document.querySelector('.vopt:not([disabled])').click();} await new Promise(r=>setTimeout(r,250));} return document.querySelector('#veto-now').className.includes('done')})()`);
await check('CS2: roles + start plan', `(async()=>{for(let k=0;k<5;k++){document.querySelector('.agent-opt:not([disabled])').click(); await new Promise(r=>setTimeout(r,100));} document.querySelector('#random-enemy').click(); await new Promise(r=>setTimeout(r,200)); document.querySelector('#start-plan').click(); await new Promise(r=>setTimeout(r,1500)); return !document.querySelector('#plan-view').hidden && document.querySelector('#now').textContent.includes('CT') || document.querySelector('#now').textContent.includes('T')})()`);
await check('CS2: loss bonus after 2 losses', `(${click('[data-result="L"]')}), await new Promise(r=>setTimeout(r,600)), (${click('[data-result="L"]')}), await new Promise(r=>setTimeout(r,800)), document.querySelector('#hist').textContent.includes('1,900') || document.querySelector('#hist').textContent.includes('2,400')`);
errs('cs2-eco');

console.log(results.join('\n'));
await b.close();
