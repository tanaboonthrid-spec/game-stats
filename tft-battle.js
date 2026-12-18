import { renderNav } from './nav.js';
import { registerGuide } from './guide.js';
import { ROWS, COLS, simulate, monteCarlo, prepareData, autoPos, activeTraits, unitStats, sideOfRow, MAX_TIME } from './tft-sim-core.js';

const COST_COLOR = ['', '#9aa4b1', '#2fd3a6', '#3d9bff', '#c86bff', '#f5c542'];
const TEAM_MAX = 10, ITEM_MAX = 3, STORE = 'tft-battle';
const R = 34, W = Math.sqrt(3) * R, UR = 26;           // hex radius, hex width, unit circle radius
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n, d = 0) => (n ?? 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const SIDE_NAME = { A: 'ทีมเรา', B: 'ศัตรู' };

let data, roster = [];
const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } })();
const state = { side: 'A', cost: 0, q: '', A: saved.A || [], B: saved.B || [], sel: null, replay: null, itemSlot: null };

const champ = id => data.champions.find(c => c.id === id);
const save = () => localStorage.setItem(STORE, JSON.stringify({ A: state.A, B: state.B }));
const center = ([r, c]) => [W * (c + 0.5 * (r & 1)) + W / 2, R + 1.5 * R * r];
const allTaken = () => [...state.A, ...state.B].map(s => s.pos);

// ---------- unit list ----------
function renderControls() {
  $('#bt-side').innerHTML = ['A', 'B'].map(s => `<button class="chip ${s === state.side ? 'on' : ''} side-${s}" data-side="${s}">วางฝั่ง${SIDE_NAME[s]}</button>`).join('');
  $('#bt-costs').innerHTML = [0, 1, 2, 3, 4, 5].map(c => `<button class="chip ${c === state.cost ? 'on' : ''}" data-cost="${c}">${c ? c + ' ทอง' : 'ทั้งหมด'}</button>`).join('');
}

function renderUnits() {
  const q = state.q.trim().toLowerCase();
  const list = roster.filter(u => (!state.cost || u.cost === state.cost) && (!q || u.name.toLowerCase().includes(q) || u.traits.some(t => t.toLowerCase().includes(q))));
  $('#bt-units').innerHTML = list.map(u => `<button class="bt-unit" data-add="${esc(u.id)}" title="${esc(u.name)} · ${u.cost} ทอง · ${esc(u.traits.join(', '))}">
      <img src="${esc(u.icon)}" alt="" loading="lazy" style="border-color:${COST_COLOR[u.cost]}"><small>${esc(u.name)}</small></button>`).join('') || '<p class="hint">ไม่พบยูนิต</p>';
}

// ---------- board ----------
function hexPath(cx, cy) {
  const pts = [];
  for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 30); pts.push(`${(cx + R * 0.96 * Math.cos(a)).toFixed(1)},${(cy + R * 0.96 * Math.sin(a)).toFixed(1)}`); }
  return pts.join(' ');
}

function unitSvg(key, u, slot, pos, hp, maxHp, shield, mana, maxMana, alive, selected) {
  const [x, y] = center(pos);
  const side = key[0];
  const pct = Math.max(0, hp / maxHp), sh = Math.min(1 - pct, shield / maxHp);
  const items = (slot?.items || []).map(id => data.itemById[id]).filter(Boolean);
  return `<g class="bu side-${side} ${selected ? 'sel' : ''} ${alive ? '' : 'dead'}" data-k="${esc(key)}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})">
    <circle r="${UR + 3}" class="ring"/>
    <image href="${esc(u.icon)}" x="${-UR}" y="${-UR}" width="${UR * 2}" height="${UR * 2}" clip-path="url(#uclip)" preserveAspectRatio="xMidYMid slice"/>
    <circle r="${UR}" class="edge" style="stroke:${COST_COLOR[u.cost]}"/>
    <text y="${UR - 2}" class="stars">${'★'.repeat(slot?.star || 1)}</text>
    <rect x="-26" y="${-UR - 12}" width="52" height="5" class="hpbg"/><rect x="-26" y="${-UR - 12}" width="${(52 * pct).toFixed(1)}" height="5" class="hp"/>
    ${sh > 0 ? `<rect x="${(-26 + 52 * pct).toFixed(1)}" y="${-UR - 12}" width="${(52 * sh).toFixed(1)}" height="5" class="shield"/>` : ''}
    ${maxMana ? `<rect x="-26" y="${-UR - 6}" width="52" height="3" class="hpbg"/><rect x="-26" y="${-UR - 6}" width="${(52 * Math.min(1, mana / maxMana)).toFixed(1)}" height="3" class="mana"/>` : ''}
    ${items.map((it, i) => `<image href="${esc(it.icon)}" x="${-21 + i * 14}" y="${UR - 4}" width="13" height="13"/>`).join('')}
  </g>`;
}

function renderBoard(frame) {
  const svg = $('#bt-board');
  const vw = W * (COLS + 0.5), vh = 1.5 * R * (ROWS - 1) + 2 * R;
  svg.setAttribute('viewBox', `0 0 ${vw.toFixed(0)} ${vh.toFixed(0)}`);
  let hexes = '';
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const [cx, cy] = center([r, c]);
    hexes += `<polygon points="${hexPath(cx, cy)}" class="hex side-${sideOfRow(r)}" data-hex="${r},${c}"/>`;
  }
  const mid = 1.5 * R * (ROWS / 2 - 0.5) + R;
  let units = '';
  if (frame) { // replay
    const rp = state.replay;
    rp.order.forEach((u, i) => {
      const f = frame.u[i];
      units += unitSvg(u.key, champ(u.id), u.slot, [f[0], f[1]], f[2], u.maxHp, f[3], f[4], u.mana, !!f[5], false);
    });
  } else {
    for (const side of ['A', 'B']) state[side].forEach((s, i) => {
      const u = champ(s.id); if (!u) return;
      const st = unitStats(u, s.star, s.items.map(id => data.itemById[id]).filter(Boolean));
      units += unitSvg(side + i, u, s, s.pos, st.hp, st.hp, 0, st.startMana, st.mana, true, state.sel?.side === side && state.sel.idx === i);
    });
  }
  svg.innerHTML = `<defs><clipPath id="uclip"><circle r="${UR}"/></clipPath></defs>${hexes}
    <line x1="0" x2="${vw.toFixed(0)}" y1="${mid.toFixed(1)}" y2="${mid.toFixed(1)}" class="midline"/>
    <g class="fx"></g>${units}`;
  $('#count-A').textContent = `${state.A.length}/${TEAM_MAX} ตัว`;
  $('#count-B').textContent = `${state.B.length}/${TEAM_MAX} ตัว`;
}

// attack / cast lines during replay
function drawFx(t) {
  const rp = state.replay, g = $('#bt-board .fx');
  if (!g) return;
  const byKey = Object.fromEntries(rp.order.map((u, i) => [u.key, i]));
  const fi = Math.min(rp.frames.length - 1, Math.floor(t / 0.1));
  const pos = k => { const f = rp.frames[fi].u[byKey[k]]; return center([f[0], f[1]]); };
  g.innerHTML = rp.events.filter(e => e.to && e.t <= t && e.t > t - (e.type === 'cast' ? 0.35 : 0.12)).map(e => {
    const [x1, y1] = pos(e.u), [x2, y2] = pos(e.to);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="${e.type} side-${e.u[0]}"/>`;
  }).join('');
}

// ---------- side panel ----------
function renderPanel() {
  const el = $('#unit-panel');
  const s = state.sel && state[state.sel.side][state.sel.idx];
  if (!s) {
    el.innerHTML = `<h2>ตั้งค่ายูนิต</h2><p class="hint">กดยูนิตบนกระดานเพื่อเลือกดาว ★ และใส่ไอเทมได้ ${ITEM_MAX} ชิ้น · ลากยูนิตเพื่อย้ายช่อง</p>`;
  } else {
    const u = champ(s.id), items = s.items.map(id => data.itemById[id]).filter(Boolean), st = unitStats(u, s.star, items);
    el.innerHTML = `<div class="up-head"><img src="${esc(u.icon)}" alt="" style="border-color:${COST_COLOR[u.cost]}"><div><h2>${esc(u.name)}</h2>
        <small>${SIDE_NAME[state.sel.side]} · ${u.cost} ทอง · ${esc(u.traits.join(' · '))}</small></div></div>
      <div class="chips">${[1, 2, 3].map(n => `<button class="chip ${n === s.star ? 'on' : ''}" data-star="${n}">${'★'.repeat(n)}</button>`).join('')}</div>
      <div class="slots3">${[0, 1, 2].map(i => items[i]
        ? `<button class="islot full" data-unequip="${i}" title="กดเพื่อถอด: ${esc(items[i].name)}"><img src="${esc(items[i].icon)}" alt=""><small>${esc(items[i].name)}</small><i>✕</i></button>`
        : `<button class="islot" data-equip="${i}"><span>+</span><small>ใส่ไอเทม</small></button>`).join('')}</div>
      <table class="up-stats"><tbody>
        <tr><td>เลือด</td><td>${fmt(st.hp)}</td><td>ดาเมจตี</td><td>${fmt(st.ad)}</td></tr>
        <tr><td>ตีเร็ว</td><td>${fmt(st.as, 2)}</td><td>AP</td><td>${fmt(st.ap)}</td></tr>
        <tr><td>เกราะ</td><td>${fmt(st.armor)}</td><td>ต้านเวท</td><td>${fmt(st.mr)}</td></tr>
        <tr><td>คริ</td><td>${fmt(st.crit * 100)}%</td><td>มานา</td><td>${fmt(st.startMana)}/${fmt(st.mana)}</td></tr>
        <tr><td>ระยะ</td><td>${fmt(st.range)} ช่อง</td><td>บทบาท</td><td>${(u.stats.range || 1) <= 1 && u.stats.armor + u.stats.magicResist >= 80 ? 'แทงค์ (สกิล=โล่)' : 'โจมตี (สกิล=ดาเมจ)'}</td></tr>
      </tbody></table>
      <details class="up-ability"><summary>สกิลจริง: ${esc(u.ability?.name || '-')}</summary><p>${esc((u.ability?.desc || '').replace(/@[^@]+@/g, '?'))}</p>
        <p class="hint">ตัวจำลองใช้สกิลแบบประมาณการ เพราะข้อมูลเกมไม่มีตัวเลขสกิลครบทุกตัว</p></details>
      <button class="mini danger" id="remove-unit">เอายูนิตนี้ออก</button>`;
  }
  const box = $('#traits-box');
  box.innerHTML = ['A', 'B'].map(side => {
    const tr = activeTraits(state[side], data);
    return `<h3 class="tr-h side-${side}">เทรต${SIDE_NAME[side]}</h3>${tr.length ? `<div class="tr-list">${tr.map(t => `<span class="tr ${t.reached ? 'on' : ''}" title="${t.next ? 'ขาดอีก ' + (t.next - t.n) : 'ครบขั้นสูงสุด'}">
      ${t.icon ? `<img src="${esc(t.icon)}" alt="">` : ''}${esc(t.name)} <b>${t.n}</b></span>`).join('')}</div>` : '<p class="hint">ยังไม่มียูนิต</p>'}`;
  }).join('') + '<p class="hint">นับเทรตให้ดูเพื่อจัดทีม แต่ตัวจำลองยังไม่ใส่โบนัสเทรต</p>';
}

function openItems(slot) {
  state.itemSlot = slot;
  const dlg = $('#item-dlg');
  const list = (q = '') => {
    q = q.trim().toLowerCase();
    const f = arr => arr.filter(i => !q || i.name.toLowerCase().includes(q) || (i.from || []).some(x => x.toLowerCase().includes(q)));
    const card = i => `<button class="icard" data-pick-item="${esc(i.id)}" title="${esc((i.desc || '').replace(/@[^@]+@/g, '?'))}">
      <img src="${esc(i.icon)}" alt="" loading="lazy"><b>${esc(i.name)}</b><small>${esc(statLine(i))}</small></button>`;
    return `<h4>ไอเทมเต็ม</h4><div class="igrid">${f(data.items).map(card).join('')}</div>
      <h4>ชิ้นส่วน</h4><div class="igrid">${f(data.components).map(card).join('')}</div>`;
  };
  dlg.innerHTML = `<div class="idlg-head"><h3>เลือกไอเทม</h3><input type="search" id="item-q" placeholder="ค้นหาไอเทม…"><button class="mini" data-close-items>ปิด</button></div><div id="item-list">${list()}</div>`;
  dlg.querySelector('#item-q').addEventListener('input', e => { dlg.querySelector('#item-list').innerHTML = list(e.target.value); });
  dlg.showModal();
}

const STAT_TH = { AD: ['ดาเมจ', v => `+${Math.round(v * 100)}%`], AP: ['AP', v => `+${v}`], AS: ['ตีเร็ว', v => `+${v}%`], Health: ['เลือด', v => `+${v}`],
  Armor: ['เกราะ', v => `+${v}`], MagicResist: ['ต้านเวท', v => `+${v}`], CritChance: ['คริ', v => `+${v}%`], ManaRegen: ['มานา/วิ', v => `+${v}`] };
const statLine = i => Object.entries(i.effects || {}).filter(([k]) => STAT_TH[k]).map(([k, v]) => `${STAT_TH[k][0]} ${STAT_TH[k][1](Math.round(v * 100) / 100)}`).join(' · ');

// ---------- actions ----------
function addUnit(id, side = state.side) {
  if (state[side].length >= TEAM_MAX) return flash(`${SIDE_NAME[side]}เต็ม ${TEAM_MAX} ตัวแล้ว`);
  const pos = autoPos(champ(id), side, allTaken());
  if (!pos) return flash('กระดานฝั่งนี้เต็มแล้ว');
  state[side].push({ id, star: 1, items: [], pos });
  state.sel = { side, idx: state[side].length - 1 };
  changed();
}

function randomTeam(side) {
  const n = Math.max(5, Math.min(8, state[side === 'A' ? 'B' : 'A'].length || 6));
  const pool = [...roster].sort(() => Math.random() - 0.5);
  state[side] = [];
  for (const u of pool) {
    if (state[side].length >= n) break;
    if (u.cost === 5 && Math.random() < 0.6) continue;
    const pos = autoPos(u, side, allTaken());
    if (pos) state[side].push({ id: u.id, star: u.cost >= 4 ? 1 : 2, items: [], pos });
  }
  state.sel = null; changed();
}

const flip = ([r, c]) => [ROWS - 1 - r, COLS - 1 - c];

function moveUnit(side, idx, to) {
  const s = state[side][idx];
  const toSide = sideOfRow(to[0]);
  const other = ['A', 'B'].map(sd => [sd, state[sd].findIndex(x => x.pos[0] === to[0] && x.pos[1] === to[1])]).find(([, i]) => i >= 0);
  if (toSide !== side) return flash('ลากได้เฉพาะในฝั่งของตัวเอง');
  if (other) state[other[0]][other[1]].pos = [...s.pos];
  s.pos = to;
  changed();
}

let flashTimer;
function flash(msg) {
  const b = $('#bt-banner');
  b.hidden = false; b.className = 'bt-banner info'; b.innerHTML = esc(msg);
  clearTimeout(flashTimer); flashTimer = setTimeout(() => { if (!state.replay) b.hidden = true; }, 1800);
}

function changed() { save(); stopReplay(); renderBoard(); renderPanel(); }

function setup() {
  return { A: state.A.map(s => ({ ...s })), B: state.B.map(s => ({ ...s })) };
}

function needBoth() {
  if (!state.A.length || !state.B.length) { flash('วางยูนิตทั้งสองฝั่งก่อน (อย่างน้อยฝั่งละ 1 ตัว)'); return false; }
  return true;
}

// ---------- replay ----------
function stopReplay() {
  if (state.replay) cancelAnimationFrame(state.replay.raf);
  state.replay = null;
  $('#bt-banner').hidden = true;
  $('#clock').textContent = '0.0 วิ';
}

function fight() {
  if (!needBoth()) return;
  stopReplay();
  const su = setup();
  const r = simulate(su, data, { seed: (Math.random() * 1e9) | 0, record: true });
  const order = r.units.map(u => ({ ...u, slot: su[u.side][+u.key.slice(1)] }));
  state.replay = { ...r, order, t0: performance.now(), raf: 0 };
  state.sel = null; renderPanel();
  const speed = () => +$('#speed').value;
  let last = performance.now(), t = 0;
  const tick = now => {
    const rp = state.replay; if (!rp) return;
    t += (now - last) / 1000 * speed(); last = now;
    const fi = Math.min(rp.frames.length - 1, Math.floor(t / 0.1));
    renderBoard(rp.frames[fi]); drawFx(t);
    $('#clock').textContent = `${fmt(Math.min(t, rp.time), 1)} วิ`;
    if (fi >= rp.frames.length - 1) return endReplay(rp);
    rp.raf = requestAnimationFrame(tick);
  };
  state.replay.raf = requestAnimationFrame(tick);
}

function endReplay(rp) {
  const b = $('#bt-banner');
  const w = rp.winner;
  b.hidden = false;
  b.className = `bt-banner ${w === 'A' ? 'win' : w === 'B' ? 'lose' : 'draw'}`;
  const alive = rp.units.filter(u => u.alive && u.side === w).length;
  b.innerHTML = `<b>${w === 'A' ? '🏆 ทีมเราชนะ' : w === 'B' ? '💀 ศัตรูชนะ' : '⏱ เสมอ (หมดเวลา ' + MAX_TIME + ' วิ)'}</b>
    <span>${w === 'draw' ? '' : `เหลือ ${alive} ตัว · `}${fmt(rp.time, 1)} วินาที</span><button class="mini" id="back-setup">กลับไปจัดทีม</button>`;
  showResult({ single: rp });
}

// ---------- results ----------
function showResult({ single, mc }) {
  $('#result-card').hidden = false;
  let rows, a, bb, d, n;
  if (mc) {
    ({ A: a, B: bb, draw: d, n } = mc);
    rows = Object.entries(mc.per).map(([key, p]) => ({ key, ...p }));
    $('#result-sub').textContent = `${n} ไฟต์ · เฉลี่ย ${fmt(mc.time, 1)} วินาที · ทีมเรารอดเฉลี่ย ${fmt(mc.survA, 1)} ตัว · ศัตรูรอดเฉลี่ย ${fmt(mc.survB, 1)} ตัว`;
  } else {
    n = 1; a = single.winner === 'A' ? 1 : 0; bb = single.winner === 'B' ? 1 : 0; d = single.winner === 'draw' ? 1 : 0;
    rows = single.units.map(u => ({ ...u, alive: u.alive ? 1 : 0 }));
    $('#result-sub').textContent = `ไฟต์เดียว (รีเพลย์) · ${fmt(single.time, 1)} วินาที · กด "จำลอง 300 ไฟต์" เพื่อดูอัตราชนะที่แม่นกว่า`;
  }
  const pct = x => (x / n * 100);
  $('#winbar').innerHTML = `<div class="wb a" style="width:${pct(a)}%">${pct(a) >= 8 ? `ทีมเรา ${fmt(pct(a))}%` : ''}</div>
    <div class="wb d" style="width:${pct(d)}%">${pct(d) >= 8 ? `เสมอ ${fmt(pct(d))}%` : ''}</div>
    <div class="wb b" style="width:${pct(bb)}%">${pct(bb) >= 8 ? `ศัตรู ${fmt(pct(bb))}%` : ''}</div>`;
  const maxD = Math.max(1, ...rows.map(r => r.dealt));
  rows.sort((x, y) => y.dealt - x.dealt);
  $('#result-body').innerHTML = rows.map(r => {
    const u = champ(r.id);
    return `<tr class="side-${r.key[0]}"><td class="champ">${u ? `<img src="${esc(u.icon)}" alt="" style="border-color:${COST_COLOR[u.cost]}">` : ''}<b>${esc(r.name)}</b> <small>${'★'.repeat(r.star)}</small></td>
      <td>${SIDE_NAME[r.key[0]]}</td><td class="num"><div class="dbar"><i style="width:${(r.dealt / maxD * 100).toFixed(0)}%"></i><span>${fmt(r.dealt)}</span></div></td>
      <td class="num">${fmt(r.taken)}</td><td class="num">${fmt(r.casts, mc ? 1 : 0)}</td><td class="num">${mc ? fmt(r.alive * 100) + '%' : r.alive ? '✔' : '✕'}</td></tr>`;
  }).join('');
}

function monte() {
  if (!needBoth()) return;
  stopReplay();
  flash('กำลังจำลอง 300 ไฟต์…');
  setTimeout(() => {
    const mc = monteCarlo(setup(), data, 300, (Math.random() * 1e6) | 0);
    $('#bt-banner').hidden = true;
    showResult({ mc });
    $('#result-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 30);
}

// ---------- events ----------
document.addEventListener('click', e => {
  const t = e.target.closest('[data-side],[data-cost],[data-add],[data-star],[data-equip],[data-unequip],[data-pick-item],[data-close-items],#remove-unit,#random-A,#random-B,#clear-A,#clear-B,#mirror,#swap,#fight,#monte,#back-setup');
  if (!t) return;
  const sel = state.sel && state[state.sel.side][state.sel.idx];
  if (t.dataset.side) { state.side = t.dataset.side; renderControls(); }
  else if (t.dataset.cost) { state.cost = +t.dataset.cost; renderControls(); renderUnits(); }
  else if (t.dataset.add) addUnit(t.dataset.add);
  else if (t.dataset.star && sel) { sel.star = +t.dataset.star; changed(); }
  else if (t.dataset.equip && sel) openItems(+t.dataset.equip);
  else if (t.dataset.unequip && sel) { sel.items.splice(+t.dataset.unequip, 1); changed(); }
  else if (t.dataset.pickItem && sel) {
    if (sel.items.length < ITEM_MAX) sel.items.push(t.dataset.pickItem);
    $('#item-dlg').close(); changed();
  } else if (t.dataset.closeItems !== undefined) $('#item-dlg').close();
  else if (t.id === 'remove-unit' && sel) { state[state.sel.side].splice(state.sel.idx, 1); state.sel = null; changed(); }
  else if (t.id === 'random-A' || t.id === 'random-B') randomTeam(t.id.slice(-1));
  else if (t.id === 'clear-A' || t.id === 'clear-B') { state[t.id.slice(-1)] = []; state.sel = null; changed(); }
  else if (t.id === 'mirror') { state.B = state.A.map(s => ({ ...s, items: [...s.items], pos: flip(s.pos) })); state.sel = null; changed(); }
  else if (t.id === 'swap') {
    const a = state.A; state.A = state.B.map(s => ({ ...s, pos: flip(s.pos) })); state.B = a.map(s => ({ ...s, pos: flip(s.pos) })); state.sel = null; changed();
  } else if (t.id === 'fight') fight();
  else if (t.id === 'monte') monte();
  else if (t.id === 'back-setup') changed();
});

// board: tap a unit to select it, drag it to another hex to move
const board = $('#bt-board');
let drag = null;
const toSvg = (x, y) => { const pt = board.createSVGPoint(); pt.x = x; pt.y = y; return pt.matrixTransform(board.getScreenCTM().inverse()); };
// nearest hex centre to a screen point (works for any drop spot, also outside the visible part of the page)
const hexAt = (x, y) => {
  const p = toSvg(x, y);
  let best = null, bd = R * R;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const [cx, cy] = center([r, c]), d = (cx - p.x) ** 2 + (cy - p.y) ** 2;
    if (d < bd) { bd = d; best = [r, c]; }
  }
  return best;
};
board.addEventListener('pointerdown', e => {
  if (state.replay) return;
  const g = e.target.closest('.bu');
  if (!g) return;
  const k = g.dataset.k;
  drag = { side: k[0], idx: +k.slice(1), x: e.clientX, y: e.clientY, moved: false, g };
  try { board.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
});
board.addEventListener('pointermove', e => {
  if (!drag) return;
  if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) drag.moved = true;
  if (drag.moved) {
    const p = toSvg(e.clientX, e.clientY);
    drag.g.setAttribute('transform', `translate(${p.x.toFixed(1)},${p.y.toFixed(1)})`);
    drag.g.classList.add('dragging');
  }
});
board.addEventListener('pointerup', e => {
  if (!drag) {
    if (state.replay) return;
    if (e.target.closest('.hex')) { state.sel = null; renderBoard(); renderPanel(); }
    return;
  }
  const d = drag; drag = null;
  if (d.moved) {
    d.g.style.pointerEvents = 'none';
    const to = hexAt(e.clientX, e.clientY);
    if (to) moveUnit(d.side, d.idx, to); else renderBoard();
  } else {
    state.sel = { side: d.side, idx: d.idx }; renderBoard(); renderPanel();
  }
});

$('#bt-search').addEventListener('input', e => { state.q = e.target.value; renderUnits(); });

registerGuide('tft-battle', 'วิธีใช้ตัวจำลองการต่อสู้ TFT', [
  ['เลือกฝั่ง แล้วกดยูนิต', 'กด "วางฝั่งทีมเรา/ศัตรู" แล้วกดรูปยูนิตเพื่อเพิ่มลงกระดาน (ตัวประชิดไปแถวหน้า ตัวยิงไกลไปแถวหลังให้อัตโนมัติ)'],
  ['ย้ายตำแหน่ง', 'ลากยูนิตบนกระดานไปช่องอื่นในฝั่งเดียวกัน (ลากทับอีกตัว = สลับที่)'],
  ['ดาวและไอเทม', 'กดยูนิตบนกระดาน → เลือก ★ / ★★ / ★★★ และกดช่อง + เพื่อใส่ไอเทมได้ 3 ชิ้น'],
  ['ต่อสู้', '"ต่อสู้" = ดูรีเพลย์ 1 ไฟต์ · "จำลอง 300 ไฟต์" = อัตราชนะและดาเมจเฉลี่ยของแต่ละตัว'],
  ['ข้อจำกัด', 'สกิลเป็นแบบประมาณการ และยังไม่คิดโบนัสเทรต ใช้เทียบความแรงคร่าว ๆ'],
]);

renderNav();
fetch('data/tft-sim.json').then(r => r.json()).then(async d => {
  data = prepareData(d);
  roster = d.champions.filter(c => c.stats && c.traits.length && !/\(/.test(c.name)).sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name));
  const ok = s => champ(s.id) && s.items.every(id => data.itemById[id]);
  state.A = state.A.filter(ok); state.B = state.B.filter(ok);
  $('#ver').textContent = `เซ็ต ${d.set}`;
  try {
    const live = await fetch('data/tft.json').then(r => r.json());
    if (live.set > d.set) {
      $('#ver').textContent = `ใช้ข้อมูลเซ็ต ${d.set} ชั่วคราว`;
      $('#sim-notice').insertAdjacentHTML('afterbegin', `<p><b>เซ็ต ${live.set} ยังไม่มีค่าสถานะจากแหล่งข้อมูล</b> ตัวจำลองจึงใช้ยูนิตและไอเทมของเซ็ต ${d.set} ไปก่อน
        พอเซ็ต ${live.set} มีข้อมูลครบ ระบบจะสลับให้อัตโนมัติ</p>`);
    }
  } catch { /* live set check is optional */ }
  if (!state.A.length && !state.B.length) { randomTeam('A'); randomTeam('B'); }
  renderControls(); renderUnits(); renderBoard(); renderPanel();
}).catch(err => { $('#ver').textContent = 'โหลดข้อมูลไม่สำเร็จ: ' + err.message; });
