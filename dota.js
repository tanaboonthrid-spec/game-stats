import './nav.js';

const ATTR = { all: 'ทั้งหมด', str: 'พลัง (STR)', agi: 'ว่องไว (AGI)', int: 'ปัญญา (INT)', all_: 'ยูนิเวอร์ซัล' };
const SORTS = { win: 'อัตราชนะ', pick: 'ความนิยม', pro: 'แข่งโปร', dps: 'DPS เลเวล 25' };
const MIN_GAMES = 1000;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n, d = 0) => (n ?? 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const state = { bracket: -1, attr: 'all', role: 'all', sort: 'win', search: '' };
let data;

// Hero power from attributes at a level (no items/skills/talents)
function power(h, level) {
  const s = h.stats, n = level - 1;
  const str = s.base_str + s.str_gain * n, agi = s.base_agi + s.agi_gain * n, int = s.base_int + s.int_gain * n;
  const primary = h.attr === 'str' ? str : h.attr === 'agi' ? agi : h.attr === 'int' ? int : 0.45 * (str + agi + int);
  const dmg = (s.base_attack_min + s.base_attack_max) / 2 + primary;
  const attacksPerSec = ((s.base_attack_time || 100) + agi) / (100 * (s.attack_rate || 1.7));
  return { dps: dmg * attacksPerSec, hp: s.base_health + 22 * str, armor: s.base_armor + agi / 6 };
}

function games(h) {
  if (state.bracket < 0) return h.ranks.reduce((a, r) => ({ pick: a.pick + r.pick, win: a.win + r.win }), { pick: 0, win: 0 });
  return h.ranks[state.bracket];
}

function tier(wr, picks) {
  if (picks < MIN_GAMES) return '-';
  return wr >= 0.53 ? 'S' : wr >= 0.515 ? 'A' : wr >= 0.495 ? 'B' : wr >= 0.475 ? 'C' : 'D';
}

function render() {
  $('#brackets').innerHTML = [-1, ...data.brackets.keys()].map(i => `<button class="chip ${i === state.bracket ? 'on' : ''}" data-bracket="${esc(i)}">${i < 0 ? 'ทุกแรงก์' : data.brackets[i]}</button>`).join('');
  $('#attrs').innerHTML = Object.entries(ATTR).map(([k, l]) => `<button class="chip ${k === state.attr ? 'on' : ''}" data-attr="${esc(k)}">${l}</button>`).join('');
  const roles = [...new Set(data.heroes.flatMap(h => h.roles))].sort();
  $('#roles').innerHTML = ['all', ...roles].map(r => `<button class="chip ${r === state.role ? 'on' : ''}" data-role="${esc(r)}">${r === 'all' ? 'ทั้งหมด' : esc(r)}</button>`).join('');
  $('#sorts').innerHTML = Object.entries(SORTS).map(([k, l]) => `<button class="chip ${k === state.sort ? 'on' : ''}" data-sort="${esc(k)}">${l}</button>`).join('');

  const total = data.heroes.reduce((s, h) => s + games(h).pick, 0) / 10 || 1; // 10 heroes per match
  const q = state.search.trim().toLowerCase();
  const list = data.heroes
    .filter(h => (state.attr === 'all' || h.attr === (state.attr === 'all_' ? 'all' : state.attr)) &&
      (state.role === 'all' || h.roles.includes(state.role)) && (!q || h.name.toLowerCase().includes(q)))
    .map(h => {
      const g = games(h);
      const wr = g.pick ? g.win / g.pick : 0;
      return { h, g, wr, pickRate: g.pick / total, pro: h.pro.pick ? h.pro.win / h.pro.pick : 0, p1: power(h, 1), p25: power(h, 25) };
    })
    .sort((a, b) => ({
      win: () => (b.g.pick >= MIN_GAMES) - (a.g.pick >= MIN_GAMES) || b.wr - a.wr,
      pick: () => b.g.pick - a.g.pick,
      pro: () => (b.h.pro.pick + b.h.pro.ban) - (a.h.pro.pick + a.h.pro.ban),
      dps: () => b.p25.dps - a.p25.dps,
    })[state.sort]());
  $('#count').textContent = `${list.length} ฮีโร่ · ${state.bracket < 0 ? 'ทุกแรงก์' : data.brackets[state.bracket]}`;
  $('#hero-body').innerHTML = list.map((x, i) => {
    const t = tier(x.wr, x.g.pick);
    return `<tr><td class="rank">${i + 1}</td><td><span class="tier t${t}">${t}</span></td>
      <td class="champ"><img src="${esc(x.h.img)}" alt="" class="wide-img"><div><b>${esc(x.h.name)}</b><small>${esc(x.h.attack)} · ${x.h.roles.map(esc).join(', ')}</small></div></td>
      <td class="num"><b class="${esc(x.wr >= 0.5 ? 'good' : 'bad')}">${fmt(x.wr * 100, 1)}%</b></td><td>${fmt(x.g.pick)}</td><td>${fmt(x.pickRate * 100, 1)}%</td>
      <td>${x.h.pro.pick ? fmt(x.pro * 100) + '%' : '-'} / ${fmt(x.h.pro.pick + x.h.pro.ban)}</td>
      <td>${fmt(x.p1.dps)} / <b>${fmt(x.p25.dps)}</b></td><td>${fmt(x.p1.hp)} / ${fmt(x.p25.hp)}</td></tr>`;
  }).join('');
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-bracket],[data-attr],[data-role],[data-sort]');
  if (!b) return;
  if (b.dataset.bracket !== undefined) state.bracket = +b.dataset.bracket;
  else if (b.dataset.attr) state.attr = b.dataset.attr;
  else if (b.dataset.role) state.role = b.dataset.role;
  else if (b.dataset.sort) state.sort = b.dataset.sort;
  render();
});
$('#search').addEventListener('input', e => { state.search = e.target.value; render(); });

fetch('data/dota.json').then(r => r.json()).then(d => {
  data = d;
  $('#ver').textContent = `แพตช์ ${d.patch} · อัปเดต ${d.updated}`;
  render();
}).catch(err => { $('#ver').textContent = 'โหลดข้อมูลไม่สำเร็จ: ' + err.message; });
