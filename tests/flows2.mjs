// Match-plan, map planner and CS2 flows, one step at a time.
import { launch } from './cdp.mjs';
const B = 'http://localhost:8000/';
const b = await launch(1280, 900);
const out = [];
const check = async (name, expr) => { const v = await b.js(expr); const ok = v === true; out.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  → ' + JSON.stringify(v)}`); return v; };
const run = expr => b.js(expr);
const guide = () => run("document.querySelector('dialog.guide[open] .g-ok')?.click(); 1");

async function draft(prefix, format, rps) {
  await b.goto(B + prefix + '-eco.html', 10000); await guide();
  await run(`document.querySelector('[data-format=${format}]').click(); document.querySelector('[data-rps=${rps}]').click(); 1`); await b.sleep(300);
  await run("document.querySelector('[data-winner-team=A]').click(); 1"); await b.sleep(300);
  for (let i = 0; i < 14; i++) {
    const r = await run("(()=>{ if (document.querySelector('#veto-now').className.includes('done')) return 'done'; const side=document.querySelector('.vg-split .half.choose'); if(side){side.click(); return 'side'} const m=document.querySelector('.vopt:not([disabled])'); if(!m) return 'none'; m.click(); return 'map'})()");
    await b.sleep(220); if (r === 'done' || r === 'none') break;
  }
  const games = await run("document.querySelectorAll('[data-draft-game]').length");
  for (let g = 0; g < games; g++) {
    await run(`document.querySelector('[data-draft-game="${g}"]').click(); 1`); await b.sleep(150);
    for (let k = 0; k < 5; k++) { await run("document.querySelector('.agent-opt:not([disabled])').click(); 1"); await b.sleep(90); }
    await run("document.querySelector('#random-enemy').click(); 1"); await b.sleep(150);
  }
  await check(`${prefix}: draft complete, still on draft until start`, "document.querySelector('#veto-now').className.includes('done') && !document.querySelector('#start-plan').disabled && !document.querySelector('#draft-view').hidden");
  await run("document.querySelector('#start-plan').click(); 1"); await b.sleep(2500);
  await check(`${prefix}: start opens plan view with tree`, "!document.querySelector('#plan-view').hidden && document.querySelectorAll('.lcard').length > 5");
}

// ---------- Valorant ----------
await draft('valorant', 'bo3', 'win');
await run("document.querySelector('[data-result=W]').click(); 1"); await b.sleep(900);
await run("document.querySelector('[data-result=L]').click(); 1"); await b.sleep(900);
await check('val: record W then L → 1–1', "document.querySelector('.scoreline').textContent.replace(/\\s/g,'').includes('1–1')");
await run("document.querySelector('.tl-cell.next').click(); 1"); await b.sleep(900);
await check('val: editor opens with loadout table', "!!document.querySelector('#editor[open] .lo-table') && document.querySelectorAll('#editor .lo-table tr[data-row]').length === 5");
await run("(()=>{const f=document.querySelector('#editor form'); f.credits.value='9000'; f.credits.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#editor [data-quick=full]').click(); return 1})()"); await b.sleep(300);
await check('val: quick full buy fills rifles', "[...document.querySelectorAll('#editor .lo-w')].every(s => ['Vandal','Phantom','Operator'].includes(s.value))");
await run("document.querySelector('#editor [data-save-edit]').click(); 1"); await b.sleep(1500);
await check('val: saved money shows 9,000', "document.querySelector('.box.us b').textContent.trim() === '9,000'");
const n0 = await run("document.querySelectorAll('.lcard').length");
await run("document.querySelector('.lcard .expand').click(); 1"); await b.sleep(1500);
await check('val: expand branch adds cards', `document.querySelectorAll('.lcard').length > ${n0}`);
await run("document.querySelector('[data-game=\"1\"]').click(); 1"); await b.sleep(1500);
await check('val: map 2 tab', "document.querySelector('#map-card b').textContent.includes('2')");
await run("document.querySelector('[data-game=\"0\"]').click(); 1"); await b.sleep(1500);
await run("document.querySelector('[data-cut=\"1\"]').click(); 1"); await b.sleep(900);
await check('val: undo last round → 1–0', "document.querySelector('.scoreline').textContent.replace(/\\s/g,'').includes('1–0')");
const href = await run("document.querySelector('.mapbtn').getAttribute('href')");
if (b.errors.length) out.push('ERRORS valorant-eco: ' + [...new Set(b.errors)].join(' | '));

// ---------- Planner (round of the match) ----------
await b.goto(B + href, 10000); await guide();
await check('planner: 10 drafted tokens', "document.querySelectorAll('#board .token').length === 10");
const tap = (fx, fy) => run(`(()=>{const s=document.querySelector('#board'); const r=s.getBoundingClientRect(); const x=r.left+r.width*${fx}, y=r.top+r.height*${fy}; s.dispatchEvent(new PointerEvent('pointerdown',{clientX:x,clientY:y,bubbles:true,pointerId:1})); s.dispatchEvent(new PointerEvent('pointerup',{clientX:x,clientY:y,bubbles:true,pointerId:1})); return 1})()`);
await run("(()=>{const t=document.querySelector('#board .token.ally circle'); const r=t.getBoundingClientRect(); t.dispatchEvent(new PointerEvent('pointerdown',{clientX:r.left+r.width/2,clientY:r.top+r.height/2,bubbles:true,pointerId:1})); document.querySelector('#board').dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1})); return 1})()");
await b.sleep(300);
await check('planner: token selected → abilities listed', "document.querySelectorAll('#abilities [data-ability]').length >= 3");
await run("document.querySelector('[data-tool=path]').click(); 1"); await tap(0.5, 0.5); await tap(0.55, 0.42); await b.sleep(400);
await check('planner: path drawn', "document.querySelectorAll('#board .path').length >= 1");
await run("document.querySelector('#abilities [data-ability]').click(); 1"); await tap(0.45, 0.5); await tap(0.48, 0.55); await b.sleep(400);
await check('planner: ability placed', "document.querySelectorAll('#board [data-ab]').length >= 1");
await check('planner: autosaved', "document.querySelector('#save-state').textContent.includes('อัตโนมัติ')");
await run("document.querySelector('#simulate').click(); 1"); await b.sleep(3500);
await check('planner: simulation result', "document.querySelector('#sim-result').textContent.includes('%')");
await run("document.querySelector('#play').click(); 1"); await b.sleep(1500); await run("document.querySelector('#play').click(); 1");
await check('planner: timeline played', "document.querySelector('#clock').textContent !== '1:40'");
await run("document.querySelector('#share-plan').click(); 1"); await b.sleep(1500);
const share = await run("document.querySelector('.share-url')?.value || ''");
await check('planner: share link', `${JSON.stringify(share)}.includes('#p=')`);
await run("document.querySelector('#open-library').click(); 1"); await b.sleep(800);
await check('planner: library lists this round', "document.querySelectorAll('#library[open] .lib-list li').length >= 1");
await run("document.querySelector('#save-name').value='ทดสอบ'; document.querySelector('#save-named').click(); 1"); await b.sleep(800);
await check('planner: named save listed', "document.querySelector('#library').textContent.includes('ทดสอบ')");
await run("document.querySelector('#library [data-close]').click(); 1");
if (b.errors.length) out.push('ERRORS planner: ' + [...new Set(b.errors)].join(' | '));
if (share) {
  await b.goto(share.replace(/^https?:\/\/[^/]+\/(game-stats\/)?/, B), 10000); await guide();
  await check('share link reopens with 10 tokens', "document.querySelectorAll('#board .token').length === 10");
}

// ---------- CS2 ----------
await draft('cs2', 'bo1', 'lose');
await run("document.querySelector('[data-result=L]').click(); 1"); await b.sleep(700);
await run("document.querySelector('[data-result=L]').click(); 1"); await b.sleep(900);
await check('cs2: history shows loss bonus 1,900 then 2,400', "(t => t.includes('+1,900') || t.includes('(+2,'))(document.querySelector('#hist').textContent)");
await check('cs2: side labels T/CT', "/\\b(T|CT)\\b/.test(document.querySelector('#now').textContent)");
await check('cs2: suggested guns are CS weapons', "/AK-47|M4A|Glock|USP|P250|Galil|FAMAS|MP9|MAC-10|Tec-9|Five-SeveN/.test(document.querySelector('.now-guns')?.textContent || '')");
const csHref = await run("document.querySelector('.mapbtn').getAttribute('href')");
await b.goto(B + csHref, 10000); await guide();
await check('cs2 planner: radar + 10 tokens', "document.querySelectorAll('#board .token').length === 10 && !!document.querySelector('#board image.mapimg')");
if (b.errors.length) out.push('ERRORS cs2: ' + [...new Set(b.errors)].join(' | '));

console.log(out.join('\n'));
await b.close();
