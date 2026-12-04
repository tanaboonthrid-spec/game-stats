import { renderNav } from './nav.js';

const STAR_MULT = [1, 1.8, 3.24];
const SORTS = { power: 'ค่าพลังรวม', dps: 'DPS', ehp: 'เลือดจริง (ทน)', cast: 'ร่ายสกิลเร็ว' };
const COST_COLOR = ['', '#9aa4b1', '#2fd3a6', '#3d9bff', '#c86bff', '#f5c542'];
const TEAM_MAX = 10;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n, d = 0) => (n ?? 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

const state = { star: 2, cost: 0, sort: 'power', search: '', selected: null, team: JSON.parse(localStorage.getItem('tft-team') || '[]'), itemQ: '' };
let data;

function calc(u, star) {
  if (!u.stats) return { hp: 0, dmg: 0, dps: 0, ehp: 0, power: 0, cast: null, pending: true }; // new set: stats not published yet
  const s = u.stats, m = STAR_MULT[star - 1];
  const hp = s.hp * m, dmg = s.damage * m;
  const dps = dmg * s.attackSpeed * (1 + (s.critChance || 0) * ((s.critMultiplier || 1) - 1));
  const ehp = hp * (1 + (s.armor + s.magicResist) / 200);
  const missing = Math.max(0, s.mana - s.initialMana);
  const cast = s.mana ? missing / (10 * s.attackSpeed) : null;
  return { hp, dmg, dps, ehp, power: Math.sqrt(dps * ehp), cast };
}

function rows() {
  const q = state.search.trim().toLowerCase();
  const list = data.champions
    .filter(u => (!state.cost || u.cost === state.cost) && (!q || u.name.toLowerCase().includes(q) || u.traits.some(t => t.toLowerCase().includes(q))))
    .map(u => ({ u, c: calc(u, state.star) }));
  const key = state.sort;
  if (data.partial) return list.sort((a, b) => a.u.cost - b.u.cost || a.u.name.localeCompare(b.u.name));
  return list.sort((a, b) => key === 'cast' ? (a.c.cast ?? 99) - (b.c.cast ?? 99) : b.c[key] - a.c[key]);
}

function renderControls() {
  $('#stars').innerHTML = [1, 2, 3].map(s => `<button class="chip ${s === state.star ? 'on' : ''}" data-star="${esc(s)}">${'★'.repeat(s)}</button>`).join('');
  $('#costs').innerHTML = [0, 1, 2, 3, 4, 5].map(c => `<button class="chip ${c === state.cost ? 'on' : ''}" data-cost="${esc(c)}">${c ? c + ' ทอง' : 'ทั้งหมด'}</button>`).join('');
  $('#sorts').innerHTML = Object.entries(SORTS).map(([k, l]) => `<button class="chip ${k === state.sort ? 'on' : ''}" data-sort="${esc(k)}">${l}</button>`).join('');
}

function unitCell(u) {
  return `<td class="champ"><img src="${esc(u.icon)}" alt="" style="border:2px solid ${COST_COLOR[u.cost]}"><div><b>${esc(u.name)}</b>
    <small>${u.cost} ทอง${u.traits.length ? ' · ' + u.traits.map(esc).join(' · ') : ''}</small></div></td>`;
}

function renderTable() {
  const list = rows();
  $('#count').textContent = `${list.length} ตัว · ${'★'.repeat(state.star)}`;
  $('#unit-body').innerHTML = list.map(({ u, c }, i) => `<tr data-id="${esc(u.id)}" class="${esc(state.selected === u.id ? 'sel' : '')}">
    <td class="rank">${i + 1}</td>${unitCell(u)}
    ${c.pending ? '<td colspan="4" class="hint">รอข้อมูลสถิติเซ็ตใหม่</td>' : `<td class="num">${fmt(c.dps)}</td><td class="num">${fmt(c.ehp)}</td><td class="num"><b>${fmt(c.power)}</b></td>
    <td>${c.cast === null ? '-' : fmt(c.cast, 1) + ' วิ'}</td>`}
    <td><button class="mini" data-add="${esc(u.id)}" title="เพิ่มเข้าทีม">+</button></td></tr>`).join('');
}

function renderDetail() {
  const el = $('#detail');
  const u = data.champions.find(x => x.id === state.selected);
  if (!u) { el.hidden = true; return; }
  el.hidden = false;
  if (!u.stats) {
    el.innerHTML = `<div class="detail-head"><img src="${esc(u.icon)}" alt=""><div><h3>${esc(u.name)} <small>${u.cost} ทอง</small></h3>
      <p>สถิติ สกิล และเทรตของยูนิตเซ็ตใหม่ยังไม่ออกจากแหล่งข้อมูล ระบบตรวจทุกวันและจะแสดงให้อัตโนมัติ</p></div><button class="close">✕</button></div>`;
    el.querySelector('.close').onclick = () => { state.selected = null; render(); };
    return;
  }
  const s = u.stats;
  el.innerHTML = `<div class="detail-head"><img src="${esc(u.icon)}" alt=""><div><h3>${esc(u.name)} <small>${u.cost} ทอง · ${u.traits.map(esc).join(' · ')}</small></h3>
      <p>เลือด ${fmt(s.hp)} · ดาเมจ ${fmt(s.damage)} · ตีเร็ว ${fmt(s.attackSpeed, 2)} · เกราะ ${fmt(s.armor)} · ต้านเวท ${fmt(s.magicResist)} · มานา ${fmt(s.initialMana)}/${fmt(s.mana)} · ระยะ ${fmt(s.range)}</p></div>
      <button class="close">✕</button></div>
    <h4>${esc(u.ability.name)}</h4><p class="desc">${esc(u.ability.desc)}</p>
    ${u.ability.vars.length ? `<table class="builds"><thead><tr><th>ตัวแปรสกิล</th><th>★</th><th>★★</th><th>★★★</th></tr></thead><tbody>
      ${u.ability.vars.map(v => `<tr><td>${esc(v.name)}</td>${v.stars.map(x => `<td>${fmt(x, x % 1 ? 2 : 0)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : ''}
    <table class="builds"><thead><tr><th></th><th>★</th><th>★★</th><th>★★★</th></tr></thead><tbody>
      ${[['เลือด', 'hp'], ['ดาเมจ', 'dmg'], ['DPS', 'dps'], ['เลือดจริง', 'ehp'], ['ค่าพลัง', 'power']].map(([l, k]) =>
        `<tr><td>${l}</td>${[1, 2, 3].map(st => `<td>${fmt(calc(u, st)[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  el.querySelector('.close').onclick = () => { state.selected = null; render(); };
}

function renderTeam() {
  const units = state.team.map(id => data.champions.find(u => u.id === id)).filter(Boolean);
  $('#team-count').textContent = `${units.length}/${TEAM_MAX} ตัว · ${units.reduce((s, u) => s + u.cost, 0)} ทอง`;
  const tot = units.reduce((a, u) => { const c = calc(u, state.star); a.dps += c.dps; a.ehp += c.ehp; return a; }, { dps: 0, ehp: 0 });
  $('#team').innerHTML = units.length ? `<div class="team-icons">${units.map((u, i) => `<button class="tunit" data-remove="${esc(i)}" title="กดเพื่อเอาออก: ${esc(u.name)}">
      <img src="${esc(u.icon)}" alt="" style="border-color:${COST_COLOR[u.cost]}"><small>${esc(u.name)}</small></button>`).join('')}</div>
      <p class="statline">ทีม ${'★'.repeat(state.star)}: DPS รวม ${fmt(tot.dps)} · เลือดจริงรวม ${fmt(tot.ehp)} · ค่าพลังรวม ${fmt(Math.sqrt(tot.dps * tot.ehp))}</p>`
    : '<p class="hint">กดปุ่ม + ในตารางเพื่อเพิ่มยูนิต</p>';
  // count unique units per trait
  const counts = new Map();
  for (const u of new Map(units.map(u => [u.id, u])).values()) for (const t of u.traits) counts.set(t, (counts.get(t) || 0) + 1);
  const traits = [...counts].map(([name, n]) => {
    const t = data.traits.find(x => x.name === name) || { breakpoints: [] };
    const reached = t.breakpoints.filter(b => n >= b).pop();
    const next = t.breakpoints.find(b => b > n);
    return { name, n, t, reached, next };
  }).sort((a, b) => (b.reached ? 1 : 0) - (a.reached ? 1 : 0) || b.n - a.n);
  $('#traits').innerHTML = traits.map(x => `<div class="trait ${x.reached ? 'active' : ''}" title="${esc(x.t.desc)}">
      ${x.t.icon ? `<img src="${esc(x.t.icon)}" alt="">` : ''}<b>${esc(x.name)}</b> <span>${x.n}</span>
      <small>${x.t.breakpoints.map(b => `<span class="${esc(x.n >= b ? 'hit' : '')}">${b}</span>`).join(' / ')}${x.next ? ` · ขาดอีก ${x.next - x.n}` : ''}</small></div>`).join('')
    || `<p class="hint">${data.partial ? 'รอข้อมูลเทรตของเซ็ตใหม่' : 'ยังไม่มีเทรต'}</p>`;
}

function renderItems() {
  const q = state.itemQ.trim().toLowerCase();
  $('#item-body').innerHTML = data.items.filter(i => !q || i.name.toLowerCase().includes(q) || i.from.some(f => f.toLowerCase().includes(q)))
    .map(i => `<tr><td class="champ"><img src="${esc(i.icon)}" alt=""><b>${esc(i.name)}</b></td><td>${i.from.map(esc).join(' + ')}</td>
      <td><small class="desc">${esc(i.desc.replace(/@[^@]+@/g, '?'))}</small><br><small class="hint">${Object.entries(i.effects).map(([k, v]) => `${esc(k)} ${fmt(v, v % 1 ? 2 : 0)}`).join(' · ')}</small></td></tr>`).join('');
}

function render() { renderControls(); renderTable(); renderDetail(); renderTeam(); }

document.addEventListener('click', e => {
  const b = e.target.closest('[data-star],[data-cost],[data-sort],[data-add],[data-remove],#team-clear,tr[data-id]');
  if (!b) return;
  if (b.dataset.add) {
    if (state.team.length < TEAM_MAX) state.team.push(b.dataset.add);
  } else if (b.dataset.remove) state.team.splice(+b.dataset.remove, 1);
  else if (b.id === 'team-clear') state.team = [];
  else if (b.dataset.star) state.star = +b.dataset.star;
  else if (b.dataset.cost) state.cost = +b.dataset.cost;
  else if (b.dataset.sort) state.sort = b.dataset.sort;
  else if (b.dataset.id) state.selected = b.dataset.id;
  localStorage.setItem('tft-team', JSON.stringify(state.team));
  render();
});
$('#search').addEventListener('input', e => { state.search = e.target.value; renderTable(); });
$('#item-search').addEventListener('input', e => { state.itemQ = e.target.value; renderItems(); });

renderNav('tft');
fetch('data/tft.json').then(r => r.json()).then(d => {
  data = d;
  // drop units saved from an older set (they would fill the 10 slots invisibly)
  state.team = state.team.filter(id => d.champions.some(u => u.id === id));
  localStorage.setItem('tft-team', JSON.stringify(state.team));
  $('#ver').textContent = d.partial ? `เซ็ต ${d.set} · รายชื่อยูนิตล่าสุด` : `เซ็ต ${d.set}`;
  if (d.partial) {
    const n = document.querySelector('.notice');
    if (n) n.innerHTML = `<b>เซ็ต ${d.set} เพิ่งเปิด:</b> ตอนนี้แสดงรายชื่อยูนิต ราคา และรูป จาก Riot Data Dragon ได้แล้ว
      ส่วนสถิติ สกิล เทรตของแต่ละตัว และสูตรไอเทมจะขึ้นอัตโนมัติเมื่อแหล่งข้อมูล (CommunityDragon) อัปเดต — ระบบตรวจทุกวัน`;
    document.querySelectorAll('#sorts, #stars').forEach(e => { e.style.display = 'none'; if (e.previousElementSibling) e.previousElementSibling.style.display = 'none'; });
  }
  render(); renderItems();
}).catch(err => { $('#ver').textContent = 'โหลดข้อมูลไม่สำเร็จ: ' + err.message; });
