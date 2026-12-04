import { registerGuide } from './guide.js';
import { loadData, publicPatch } from './data.js';
import { rng } from './valorant-sim.js';
import { STAGES, autoMode, buildPath } from './lol-core.js';
import { snapshot, monteCarlo } from './lol-team.js';

const ROLES = ['Top', 'Jungle', 'Mid', 'ADC', 'Support'];
const MODE_LABEL = { auto: 'อัตโนมัติ', ad: 'AD', ap: 'AP', tank: 'แทงค์' };
const DEFAULT = {
  ally: ['Garen', 'LeeSin', 'Ahri', 'Jinx', 'Lux'],
  enemy: ['Malphite', 'Vi', 'Zed', 'Caitlyn', 'Leona'],
};

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n, d = 0) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = n => `${fmt(n * 100)}%`;

let data, byId, byName;
const pathCache = new Map();
const state = JSON.parse(localStorage.getItem('lol-team') || 'null') || {
  ally: DEFAULT.ally.map(id => ({ id, mode: 'auto', lvl: 0, itm: 0, custom: [], open: false })),
  enemy: DEFAULT.enemy.map(id => ({ id, mode: 'auto', lvl: 0, itm: 0, custom: [], open: false })),
};
let results = null, selStage = 5;

function save() { localStorage.setItem('lol-team', JSON.stringify(state)); }

function profileOf(slot) {
  const champ = byId.get(slot.id);
  const mode = slot.mode === 'auto' ? autoMode(champ) : slot.mode;
  return { champ, mode, prof: data[mode] };
}

// Item order for a slot: custom picks first, then the auto build fills the rest
function itemPath(slot) {
  const { champ, mode, prof } = profileOf(slot);
  const key = champ.id + '|' + mode;
  if (!pathCache.has(key)) pathCache.set(key, buildPath(champ, prof, mode));
  const auto = pathCache.get(key);
  const custom = slot.custom.filter(Boolean).map(id => data.items.find(i => i.id === id)).filter(Boolean);
  const rest = auto.filter(i => !custom.some(c => c.id === i.id || (c.group && c.group === i.group)));
  return [...custom, ...rest].slice(0, 5);
}

function unitAt(slot, stage) {
  const { champ, prof } = profileOf(slot);
  const level = Math.max(1, Math.min(18, stage.level + slot.lvl));
  const n = Math.max(0, Math.min(5, stage.items + slot.itm));
  const items = n === 0 ? [prof.starter] : [prof.boots, ...itemPath(slot).slice(0, n)];
  return { champ, level, items };
}

// ---------- team editor ----------
function itemOptions(pool, sel) {
  return `<option value="">(อัตโนมัติ)</option>` + pool.map(i => `<option value="${esc(i.id)}" ${i.id === sel ? 'selected' : ''}>${esc(i.name)}</option>`).join('');
}

function renderTeam(side) {
  $('#team-' + side).innerHTML = state[side].map((s, i) => {
    const c = byId.get(s.id);
    const { mode, prof } = c ? profileOf(s) : {};
    const lv = [-3, -2, -1, 0, 1, 2, 3].map(v => `<option value="${esc(v)}" ${v === s.lvl ? 'selected' : ''}>เลเวล ${v > 0 ? '+' : ''}${v}</option>`).join('');
    const it = [-2, -1, 0, 1, 2].map(v => `<option value="${esc(v)}" ${v === s.itm ? 'selected' : ''}>ของ ${v > 0 ? '+' : ''}${v}</option>`).join('');
    const path = c ? itemPath(s) : [];
    return `<div class="slot" data-side="${esc(side)}" data-i="${esc(i)}">
      <img class="pic" src="${esc(c?.icon || '')}" alt="">
      <span class="role">${ROLES[i]}</span>
      <input list="champ-list" data-f="name" value="${esc(c?.name || '')}" placeholder="ชื่อแชมเปี้ยน">
      <select data-f="mode" title="สายบิลด์">${Object.entries(MODE_LABEL).map(([k, l]) => `<option value="${esc(k)}" ${k === s.mode ? 'selected' : ''}>${k === 'auto' && c ? `อัตโนมัติ (${MODE_LABEL[mode]})` : l}</option>`).join('')}</select>
      <select data-f="lvl" title="เลเวลนำ/ตามจากค่าปกติ">${lv}</select>
      <select data-f="itm" title="ไอเทมนำ/ตามจากค่าปกติ">${it}</select>
      <button data-f="open" class="${esc(s.open ? 'on' : '')}" title="เลือกไอเทมเอง">⚙</button>
      <div class="auto">ลำดับของ: ${path.map(x => `<img src="${esc(x.icon)}" title="${esc(x.name)}" alt="">`).join(' → ')}</div>
      ${s.open && prof ? `<div class="custom">${[0, 1, 2, 3, 4].map(k => `<select data-f="custom" data-k="${esc(k)}" title="ชิ้นที่ ${k + 1}">${itemOptions(prof.pool, s.custom[k])}</select>`).join('')}</div>` : ''}
    </div>`;
  }).join('');
}

document.addEventListener('change', e => {
  const row = e.target.closest('.slot');
  if (!row) { if (e.target.closest('.settings')) run(); return; }
  const s = state[row.dataset.side][+row.dataset.i];
  const f = e.target.dataset.f;
  if (f === 'name') {
    const c = byName.get(e.target.value.trim().toLowerCase());
    if (!c) { e.target.value = byId.get(s.id)?.name || ''; return; }
    s.id = c.id; s.custom = [];
  } else if (f === 'mode') { s.mode = e.target.value; s.custom = []; }
  else if (f === 'lvl' || f === 'itm') s[f] = +e.target.value;
  else if (f === 'custom') s.custom[+e.target.dataset.k] = e.target.value;
  save(); renderTeam(row.dataset.side); run();
});

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b?.dataset.f === 'open') {
    const row = b.closest('.slot');
    const s = state[row.dataset.side][+row.dataset.i];
    s.open = !s.open; save(); renderTeam(row.dataset.side); return;
  }
  if (b?.dataset.random) {
    const side = b.dataset.random;
    const r = rng(Date.now());
    const taken = new Set([...state.ally, ...state.enemy].map(s => s.id));
    // pick a champion that fits each role by class
    const fits = [['Fighter', 'Tank'], ['Fighter', 'Assassin', 'Tank'], ['Mage', 'Assassin'], ['Marksman'], ['Support']];
    state[side] = fits.map(tags => {
      const pool = data.champions.filter(c => tags.includes(c.tags[0]) && !taken.has(c.id));
      const c = pool[Math.floor(r() * pool.length)];
      taken.add(c.id);
      return { id: c.id, mode: 'auto', lvl: 0, itm: 0, custom: [], open: false };
    });
    save(); renderTeam(side); run(); return;
  }
  const tr = e.target.closest('tr[data-stage]');
  if (tr) { selStage = +tr.dataset.stage; renderResults(); }
});

// ---------- simulation ----------
function run() {
  $('#status').textContent = 'กำลังจำลองไฟต์ทีม…';
  setTimeout(() => {
    const opts = { focus: $('#focus').value, variance: (+$('#variance').value || 0) / 100, reaction: +$('#reaction').value || 0 };
    const runs = Math.max(50, Math.min(2000, +$('#runs').value || 300));
    results = STAGES.map((st, i) => {
      const A = snapshot(state.ally.map(s => unitAt(s, st)));
      const B = snapshot(state.enemy.map(s => unitAt(s, st)));
      return { st, A, B, ...monteCarlo(A, B, opts, runs, rng(1000 + i)) };
    });
    renderResults();
    $('#status').textContent = '';
  }, 10);
}

function vs(a, b, d = 0, lowerIsBetter = false) {
  const better = lowerIsBetter ? a < b : a > b;
  return `<span class="vs"><span class="${esc(better ? 'good' : 'bad')}">${fmt(a, d)}</span> / ${fmt(b, d)}</span>`;
}

function renderResults() {
  if (!results) return;
  $('#result-body').innerHTML = results.map((r, i) => {
    const a = r.sumA, b = r.sumB;
    const faster = a.killAll < b.killAll ? `<span class="good">ทีมเรา เร็วกว่า ${fmt(b.killAll - a.killAll, 1)} วิ</span>` : `<span class="bad">ศัตรู เร็วกว่า ${fmt(a.killAll - b.killAll, 1)} วิ</span>`;
    const advTxt = r.advantage >= 0 ? `<span class="good">เรา +${pct(r.advantage)}</span>` : `<span class="bad">ศัตรู +${pct(-r.advantage)}</span>`;
    return `<tr data-stage="${esc(i)}" class="${esc(i === selStage ? 'sel' : '')}">
      <td><b>${r.st.label}</b><br><small class="hint">${r.st.desc}</small></td>
      <td><div class="wr"><b class="${esc(r.winRate >= 0.5 ? 'good' : 'bad')}">${pct(r.winRate)}</b><div class="bar"><div style="width:${r.winRate * 100}%"></div></div></div></td>
      <td>${advTxt}<br><small class="hint">เลือดเหลือหลังไฟต์</small></td>
      <td>${vs(a.power, b.power)}</td><td>${vs(a.dps, b.dps)}</td><td>${vs(a.burst, b.burst)}</td>
      <td>${vs(a.killAll, b.killAll, 1, true)} วิ</td><td>${faster}</td>
      <td>${pct(a.physPct)} / ${pct(a.magicPct)} / ${pct(a.truePct)}</td></tr>`;
  }).join('');
  renderStage();
}

function renderStage() {
  const r = results[selStage];
  const side = (units, dealt, death, title, cls) => {
    const total = dealt.reduce((s, x) => s + x, 0) || 1;
    return `<div><h3 class="${esc(cls)}">${title}</h3>${units.map((u, i) => `<div class="unit">
      <img class="pic" src="${esc(u.champ.icon)}" alt=""><div>
        <b>${esc(u.champ.name)}</b> <small style="display:inline">เลเวล ${u.level}</small>
        <div class="items">${u.items.map(x => `<img src="${esc(x.icon)}" title="${esc(x.name)}" alt="">`).join('')}</div>
        <small>HP ${fmt(u.stats.hp)} · เกราะ ${fmt(u.stats.armor)} · ต้านเวท ${fmt(u.stats.mr)} · AD ${fmt(u.stats.ad)} · AP ${fmt(u.stats.ap)}</small>
        <small>ทำดาเมจเฉลี่ย ${fmt(dealt[i])} (${pct(dealt[i] / total)} ของทีม) · ตาย ${pct(death[i])} ของไฟต์</small>
        <div class="share"><div style="width:${dealt[i] / total * 100}%"></div></div>
      </div></div>`).join('')}</div>`;
  };
  $('#stage-detail').innerHTML = `<h2>${r.st.label} — รายตัว <small>ไฟต์ยาวเฉลี่ย ${fmt(r.time, 1)} วิ · ชนะ ${pct(r.winRate)}</small></h2>
    <div class="unit-grid">${side(r.A, r.dealtA, r.deathA, 'ทีมเรา', 'good')}${side(r.B, r.dealtB, r.deathB, 'ทีมศัตรู', 'bad')}</div>`;
}

loadData().then(d => {
  data = d;
  byId = new Map(d.champions.map(c => [c.id, c]));
  byName = new Map(d.champions.map(c => [c.name.toLowerCase(), c]));
  $('#patch').textContent = `แพตช์ ${publicPatch(d.version)}`;
  $('#champ-list').innerHTML = d.champions.map(c => `<option value="${esc(c.name)}">`).join('');
  for (const side of ['ally', 'enemy']) state[side] = state[side].filter(s => byId.has(s.id));
  $('#status').textContent = 'กำลังคำนวณบิลด์…';
  setTimeout(() => { renderTeam('ally'); renderTeam('enemy'); run(); }, 10);
}).catch(err => { $('#status').textContent = 'โหลดข้อมูลไม่สำเร็จ: ' + err.message; });

// ---------- first-visit guide ----------
registerGuide('lol-team', 'วิธีใช้หน้าจัดทีม 5v5', [
  ['เลือกแชมเปี้ยน', 'พิมพ์ชื่อในช่องของแต่ละเลน ทั้งทีมเราและศัตรู (หรือกด "สุ่ม")'],
  ['ปรับละเอียด', 'แต่ละคนเลือกสายบิลด์ AD/AP/แทงค์ เลเวลนำ/ตาม ของนำ/ตาม และกด ⚙ เพื่อเลือกไอเทมเอง'],
  ['อ่านผล', 'ตารางบอกโอกาสชนะไฟต์ทีม ได้เปรียบ ค่าพลังรวม และใครออกดาเมจเร็วกว่า ตอนมีของ 0–5 ชิ้น กดแถวเพื่อดูรายตัว'],
]);
