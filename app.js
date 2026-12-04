import { registerGuide } from './guide.js';
import { loadData, publicPatch } from './data.js';
import { evaluate, isApChampion } from './calc.js';
import { STAGES, spellsAt, stageBuilds, fixedItems } from './lol-core.js';

const METRICS = {
  burst: { label: 'เบิร์ส (1 คอมโบ)', desc: 'สกิลทุกสกิล 1 ครั้ง + ตี 1 ที' },
  dps: { label: 'ดาเมจต่อเนื่อง (DPS)', desc: 'ตีธรรมดา + สกิลตามคูลดาวน์' },
};
const TARGET_LABEL = { squishy: 'ตัวบาง (ADC/เมจ)', bruiser: 'กึ่งแทงค์ (บรูเซอร์)', tank: 'แทงค์เต็มตัว' };
const CLASS_LABEL = { all: 'ทั้งหมด', Marksman: 'ยิงไกล', Fighter: 'นักสู้', Assassin: 'นักฆ่า', Tank: 'แทงค์', Mage: 'เมจ', Support: 'ซัพพอร์ต' };
const DMG_LABEL = { physical: 'กายภาพ', magic: 'เวท', true: 'จริง' };

const state = { stage: 5, target: 'squishy', metric: 'burst', cls: 'all', search: '', selected: null };
let data;
const cache = new Map();

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n, d = 0) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const itemIcons = items => items.map(i => `<img class="item" src="${esc(i.icon)}" title="${esc(i.name)} (${i.gold}g)" alt="${esc(i.name)}">`).join('');
const score = b => b[state.metric];

// The ranking page ranks damage, so tanks are ranked with a damage build too.
const damageMode = c => (isApChampion(spellsAt(c, 18)) ? 'ap' : 'ad');

function compute(stageIdx, targetKey, metric) {
  const key = [stageIdx, targetKey, metric].join('|');
  if (cache.has(key)) return cache.get(key);
  const st = STAGES[stageIdx];
  const target = st.targets[targetKey];
  const rows = data.champions.map(c => {
    const mode = damageMode(c);
    const prof = data[mode];
    const builds = stageBuilds(c, st, prof, mode, target, metric);
    return { champ: c, builds, best: builds[0], mode, noSpells: !spellsAt(c, st.level).length };
  }).sort((a, b) => b.best[metric] - a.best[metric]);
  rows.forEach((r, i) => (r.overallRank = i + 1));
  cache.set(key, rows);
  return rows;
}

function itemRanking(stageIdx, targetKey, rows) {
  const st = STAGES[stageIdx];
  const target = st.targets[targetKey];
  const gains = new Map();
  for (const r of rows) {
    const prof = data[r.mode];
    const spells = spellsAt(r.champ, st.level);
    const fixed = fixedItems(prof, st);
    const base = score(evaluate(r.champ, st.level, fixed, target, spells));
    for (const it of prof.pool) {
      const g = score(evaluate(r.champ, st.level, [...fixed, it], target, spells)) - base;
      const e = gains.get(it) || { item: it, sum: 0, n: 0 };
      e.sum += g; e.n++;
      gains.set(it, e);
    }
  }
  return [...gains.values()].map(e => ({ item: e.item, gain: e.sum / e.n, users: e.n, perK: e.sum / e.n / e.item.gold * 1000 }))
    .sort((a, b) => b.gain - a.gain);
}

function filtered(rows) {
  const q = state.search.trim().toLowerCase();
  return rows.filter(r =>
    (state.cls === 'all' || r.champ.tags.includes(state.cls)) &&
    (!q || r.champ.name.toLowerCase().includes(q)));
}

function renderControls() {
  $('#phases').innerHTML = STAGES.map((s, i) =>
    `<button class="tab ${i === state.stage ? 'on' : ''}" data-stage="${esc(i)}">${s.label}<small>${s.desc}</small></button>`).join('');
  $('#metrics').innerHTML = Object.entries(METRICS).map(([k, m]) =>
    `<button class="chip ${k === state.metric ? 'on' : ''}" data-metric="${esc(k)}">${m.label}<small>${m.desc}</small></button>`).join('');
  const t = STAGES[state.stage].targets;
  $('#targets').innerHTML = Object.keys(TARGET_LABEL).map(k =>
    `<button class="chip ${k === state.target ? 'on' : ''}" data-target="${esc(k)}">${TARGET_LABEL[k]}<small>HP ${fmt(t[k].hp)} · เกราะ ${t[k].armor} · ต้านเวท ${t[k].mr}</small></button>`).join('');
  $('#classes').innerHTML = Object.entries(CLASS_LABEL).map(([k, l]) =>
    `<button class="chip ${k === state.cls ? 'on' : ''}" data-cls="${esc(k)}">${l}</button>`).join('');
  $('#col-score').textContent = state.metric === 'burst' ? 'ดาเมจคอมโบ' : 'DPS';
  $('#col-result').textContent = state.metric === 'burst' ? '% เลือดเป้า' : 'ฆ่าใน';
}

function resultCell(b) {
  return state.metric === 'burst'
    ? `<span class="${esc(b.burstPct >= 1 ? 'kill' : '')}">${fmt(b.burstPct * 100)}%${b.burstPct >= 1 ? ' ☠' : ''}</span>`
    : `${fmt(b.ttk, 2)} วิ`;
}

function renderTable(rows) {
  const list = filtered(rows);
  $('#count').textContent = `${list.length} ตัว`;
  $('#champ-body').innerHTML = list.map((r, i) => {
    const b = r.best;
    return `<tr data-id="${esc(r.champ.id)}" class="${esc(state.selected === r.champ.id ? 'sel' : '')}">
      <td class="rank">${i + 1}</td>
      <td class="champ"><img src="${esc(r.champ.icon)}" alt=""><div><b>${esc(r.champ.name)}</b>
        <small>${r.champ.tags.map(t => CLASS_LABEL[t] || t).join(' · ')} · ${r.mode.toUpperCase()}${r.noSpells ? ' · <span class="warn">ไม่มีข้อมูลสกิล</span>' : ''}</small></div></td>
      <td class="num"><b>${fmt(score(b))}</b></td><td class="num">${resultCell(b)}</td>
      <td class="build">${itemIcons(b.items)}</td></tr>`;
  }).join('') || `<tr><td colspan="5" class="empty">ไม่พบแชมเปี้ยน</td></tr>`;
}

// Power across every item stage for one champion (rank among all champions at each stage)
function spikeChart(champId) {
  const pts = STAGES.map((s, i) => {
    const rows = compute(i, state.target, state.metric);
    const r = rows.find(x => x.champ.id === champId);
    return { s, v: score(r.best), rank: r.overallRank, total: rows.length, items: r.best.items };
  });
  const max = Math.max(...pts.map(p => p.v)) || 1;
  return `<div class="spike">${pts.map((p, i) => `<div class="spike-col ${i === state.stage ? 'on' : ''}" data-stage="${esc(i)}">
      <div class="spike-rank">#${p.rank}</div>
      <div class="spike-bar"><div style="height:${(p.v / max * 100).toFixed(1)}%"></div></div>
      <b>${fmt(p.v)}</b><small>${p.s.label}</small></div>`).join('')}</div>
    <p class="hint">#อันดับ = อันดับเทียบกับแชมเปี้ยนทุกตัวในช่วงนั้น · ตัวที่อันดับดีขึ้นเรื่อยๆ = สเกลท้ายเกม, อันดับตกลง = แรงต้นเกม</p>`;
}

function renderDetail(rows) {
  const el = $('#detail');
  const r = rows.find(x => x.champ.id === state.selected);
  if (!r) { el.hidden = true; return; }
  el.hidden = false;
  const st = STAGES[state.stage];
  const b = r.best, s = b.stats;
  el.innerHTML = `<div class="detail-head"><img src="${esc(r.champ.icon)}" alt=""><div>
      <h3>${esc(r.champ.name)} <small>${esc(r.champ.title)}</small></h3>
      <p>อันดับ ${r.overallRank} จาก ${rows.length} ตัว · ${st.label} · ${METRICS[state.metric].label} · เป้า: ${TARGET_LABEL[state.target]}</p></div>
      <button class="close" aria-label="ปิด">✕</button></div>
    <h4>ความแรงตามจำนวนไอเทม (กดเพื่อเปลี่ยนช่วง)</h4>
    ${spikeChart(r.champ.id)}
    <div class="statline">AD ${fmt(s.ad)} · AP ${fmt(s.ap)} · ตีเร็ว ${fmt(s.as, 2)} · คริ ${fmt(s.crit * 100)}% · Haste ${fmt(s.haste)}
      · HP ${fmt(s.hp)} · ตีธรรมดา ${fmt(b.autoDps)} DPS · สกิล ${fmt(b.spellDps)} DPS</div>
    <div class="spells">${b.parts.map(x => `<span class="sp ${x.type}"><b>${x.slot}</b> ${fmt(x.dmg)} <small>${DMG_LABEL[x.type]}</small></span>`).join('') || '<span class="warn">ไม่มีข้อมูลสกิลของตัวนี้ คำนวณเฉพาะตีธรรมดา</span>'}</div>
    <table class="builds"><thead><tr><th>#</th><th>บิลด์</th><th>ราคา</th><th>${state.metric === 'burst' ? 'คอมโบ' : 'DPS'}</th><th>${state.metric === 'burst' ? '% เลือด' : 'ฆ่าใน'}</th></tr></thead><tbody>
    ${r.builds.map((x, i) => `<tr><td>${i + 1}</td><td class="build">${itemIcons(x.items)}<small>${x.items.map(y => esc(y.name)).join(', ')}</small></td>
      <td>${fmt(x.items.reduce((a, y) => a + y.gold, 0))}g</td><td><b>${fmt(score(x))}</b></td><td>${resultCell(x)}</td></tr>`).join('')}
    </tbody></table>`;
  el.querySelector('.close').onclick = () => { state.selected = null; render(); };
}

function renderItems(rows) {
  const list = itemRanking(state.stage, state.target, filtered(rows)).slice(0, 15);
  $('#item-scope').textContent = `เพิ่ม${state.metric === 'burst' ? 'ดาเมจคอมโบ' : ' DPS'} เฉลี่ยเมื่อใส่ไอเทมนี้ 1 ชิ้น · ${STAGES[state.stage].label}`;
  $('#item-body').innerHTML = list.map((x, i) => `<tr><td class="rank">${i + 1}</td>
    <td class="champ"><img src="${esc(x.item.icon)}" alt=""><div><b>${esc(x.item.name)}</b><small>ใช้ได้กับ ${x.users} ตัว</small></div></td>
    <td>${fmt(x.item.gold)}g</td><td class="num"><b>+${fmt(x.gain)}</b></td><td class="num">+${fmt(x.perK, 1)}</td></tr>`).join('');
}

function render() {
  renderControls();
  $('#status').textContent = 'กำลังคำนวณ…';
  // let the browser paint the status before the heavy work
  setTimeout(() => {
    const rows = compute(state.stage, state.target, state.metric);
    renderTable(rows);
    renderDetail(rows);
    renderItems(rows);
    $('#status').textContent = '';
  }, 10);
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-stage],[data-target],[data-cls],[data-metric],tr[data-id]');
  if (!b) return;
  if (b.dataset.stage) state.stage = +b.dataset.stage;
  else if (b.dataset.target) state.target = b.dataset.target;
  else if (b.dataset.cls) state.cls = b.dataset.cls;
  else if (b.dataset.metric) state.metric = b.dataset.metric;
  else if (b.dataset.id) state.selected = b.dataset.id;
  render();
  if (b.dataset.id) $('#detail').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});
$('#search').addEventListener('input', e => { state.search = e.target.value; render(); });

loadData().then(d => {
  data = d;
  $('#patch').textContent = `แพตช์ ${publicPatch(d.version)}`;
  if (d.spellsVersion && d.spellsVersion !== d.version) {
    $('#spell-warn').hidden = false;
    $('#spell-warn').textContent = `ข้อมูลสกิลเป็นของแพตช์ ${publicPatch(d.spellsVersion)} (ยังไม่ได้รัน scripts/build_spells.py สำหรับแพตช์ใหม่)`;
  }
  render();
}).catch(err => {
  $('#status').textContent = 'โหลดข้อมูลจาก Riot ไม่สำเร็จ: ' + err.message;
});

// ---------- first-visit guide ----------
registerGuide('lol-rank', 'วิธีใช้หน้าจัดอันดับดาเมจ', [
  ['เลือกช่วงเกม', 'แท็บต้นเกม / มีของ 1–5 ชิ้น (เลเวลปรับตามช่วงให้อัตโนมัติ)'],
  ['เลือกวิธีวัด', 'เบิร์ส = สกิลทุกสกิล 1 ครั้ง + ตี 1 ที · DPS = ดาเมจต่อเนื่อง · เลือกเป้าตัวบาง/กึ่งแทงค์/แทงค์'],
  ['ดูรายละเอียด', 'กดชื่อแชมเปี้ยนเพื่อดูกราฟความแรงตามจำนวนไอเทม และ 5 บิลด์ที่แรงที่สุด'],
]);
