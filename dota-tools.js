// Dota 2 page tabs: player lookup and counter picks (data from the OpenDota API, called from the browser).
const API = 'https://api.opendota.com/api';
const MEDALS = ['', 'Herald', 'Guardian', 'Crusader', 'Archon', 'Legend', 'Ancient', 'Divine', 'Immortal'];
const RECENT_KEY = 'dota-recent-players';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n, d = 0) => (n ?? 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (w, g) => (g ? (w / g) * 100 : 0);
const img = u => (/^https:\/\/[\w.-]+\/[^\s"'<>]*$/.test(u || '') ? u : '');

let heroes = [], heroById = new Map();
const heroesReady = fetch('data/dota.json').then(r => r.json()).then(d => {
  heroes = d.heroes.slice().sort((a, b) => a.name.localeCompare(b.name));
  heroById = new Map(heroes.map(h => [h.id, h]));
});

async function api(path) {
  const r = await fetch(API + path);
  if (r.status === 429) throw new Error('OpenDota จำกัดจำนวนครั้ง (60 ครั้ง/นาที) ลองใหม่อีกครู่');
  if (!r.ok) throw new Error(`OpenDota ตอบกลับ ${r.status}`);
  return r.json();
}

// ---------- tabs ----------
$('#dtabs').addEventListener('click', e => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  document.querySelectorAll('#dtabs .tab').forEach(t => t.classList.toggle('on', t === b));
  for (const t of ['tier', 'player', 'counter']) $('#tab-' + t).hidden = t !== b.dataset.tab;
  if (b.dataset.tab === 'counter') heroesReady.then(renderHeroPick);
  history.replaceState(null, '', b.dataset.tab === 'tier' ? location.pathname : '#' + b.dataset.tab);
});
// deep links: #player, #player=<steam32>, #counter, #counter=<heroId>
{
  const m = /^#(player|counter)(?:=(\d+))?$/.exec(location.hash);
  if (m) {
    $(`[data-tab="${m[1]}"]`).click();
    if (m[2] && m[1] === 'player') loadPlayer(m[2]);
    if (m[2] && m[1] === 'counter') heroesReady.then(() => document.querySelector(`[data-counter="${m[2]}"]`)?.click());
  }
}

// ---------- player lookup ----------
const medal = rt => {
  if (!rt) return 'ยังไม่มีแรงก์';
  const tier = Math.floor(rt / 10), stars = rt % 10;
  return `${MEDALS[tier] || '?'}${tier < 8 && stars ? ' ' + '★'.repeat(stars) : ''}`;
};
const ago = sec => {
  const d = Date.now() / 1000 - sec;
  return d < 3600 ? `${Math.round(d / 60)} นาทีก่อน` : d < 86400 ? `${Math.round(d / 3600)} ชม.ก่อน` : `${Math.round(d / 86400)} วันก่อน`;
};
// Steam32 id from a number, a Steam64 id or a Dotabuff / OpenDota / STRATZ link
function parseId(q) {
  const m = /(?:dotabuff\.com|opendota\.com|stratz\.com)\/players\/(\d+)/i.exec(q) || /^\s*(\d{5,20})\s*$/.exec(q);
  if (!m) return null;
  const n = BigInt(m[1]);
  return String(n > 76561197960265728n ? n - 76561197960265728n : n);
}
const recent = () => JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
function remember(id, name) {
  const list = [{ id, name }, ...recent().filter(x => x.id !== id)].slice(0, 6);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  renderRecent();
}
function renderRecent() {
  const list = recent();
  $('#player-recent').innerHTML = list.length ? '<span class="lbl">ล่าสุด:</span>' +
    list.map(x => `<button class="chip" data-player="${esc(x.id)}">${esc(x.name)}</button>`).join('') : '';
}

$('#player-form').addEventListener('submit', async e => {
  e.preventDefault();
  const q = $('#player-q').value.trim();
  if (!q) return;
  const id = parseId(q);
  if (id) return loadPlayer(id);
  const out = $('#player-out');
  out.innerHTML = '<p class="status">กำลังค้นหา…</p>';
  try {
    const res = (await api('/search?q=' + encodeURIComponent(q))).slice(0, 12);
    out.innerHTML = res.length ? `<div class="card"><h2>ผลการค้นหา <small>${res.length} คน (เรียงตามความใกล้เคียงของชื่อ)</small></h2>
      <div class="presults">${res.map(p => `<button class="presult" data-player="${esc(p.account_id)}">
        <img src="${esc(img(p.avatarfull))}" alt=""><b>${esc(p.personaname)}</b>
        <small>${p.last_match_time ? 'เล่นล่าสุด ' + esc(new Date(p.last_match_time).toLocaleDateString('th-TH')) : ''} · ID ${esc(p.account_id)}</small></button>`).join('')}</div></div>`
      : '<p class="hint">ไม่พบผู้เล่นชื่อนี้ ลองใช้ Steam32 ID หรือลิงก์ Dotabuff</p>';
  } catch (err) { out.innerHTML = `<p class="bad">${esc(err.message)}</p>`; }
});

document.addEventListener('click', e => {
  const b = e.target.closest('[data-player]');
  if (b) loadPlayer(b.dataset.player);
});

async function loadPlayer(id) {
  const out = $('#player-out');
  out.innerHTML = '<p class="status">กำลังโหลดข้อมูลผู้เล่น…</p>';
  try {
    await heroesReady;
    const [p, wl, matches, played] = await Promise.all([
      api(`/players/${id}`), api(`/players/${id}/wl`), api(`/players/${id}/recentMatches`), api(`/players/${id}/heroes`),
    ]);
    if (!p.profile) { out.innerHTML = '<p class="hint">ไม่พบข้อมูลผู้เล่นนี้ หรือโปรไฟล์ยังไม่เปิดสาธารณะ</p>'; return; }
    const name = p.profile.personaname || id;
    remember(String(id), name);
    history.replaceState(null, '', '#player=' + id);
    const total = wl.win + wl.lose;
    const recentWins = matches.filter(m => (m.player_slot < 128) === m.radiant_win).length;
    const top = played.filter(h => h.games > 0).sort((a, b) => b.games - a.games).slice(0, 10);
    const heroCell = hid => { const h = heroById.get(hid); return h ? `<img class="hico" src="${esc(img(h.img))}" alt=""><span>${esc(h.name)}</span>` : `#${esc(hid)}`; };
    out.innerHTML = `
      <div class="card pcard">
        <img class="pav" src="${esc(img(p.profile.avatarfull))}" alt="">
        <div><h2>${esc(name)}</h2>
          <div class="pstats"><span class="medal">${esc(medal(p.rank_tier))}${p.leaderboard_rank ? ` · อันดับ ${fmt(p.leaderboard_rank)}` : ''}</span>
            <span>ชนะ <b class="good">${fmt(wl.win)}</b> · แพ้ <b class="bad">${fmt(wl.lose)}</b> · อัตราชนะ <b>${fmt(pct(wl.win, total), 1)}%</b></span>
            <span>20 เกมล่าสุด: ชนะ ${recentWins} แพ้ ${matches.length - recentWins}</span></div>
          <small class="hint">Steam32 ID ${esc(id)} · <a href="https://www.opendota.com/players/${encodeURIComponent(id)}" rel="noopener">ดูเพิ่มใน OpenDota</a></small></div>
      </div>
      <div class="grid">
        <section class="card"><h2>แมตช์ล่าสุด</h2><div class="scroll"><table>
          <thead><tr><th>ผล</th><th>ฮีโร่</th><th>K / D / A</th><th>GPM</th><th>เวลา</th><th>เมื่อ</th></tr></thead><tbody>
          ${matches.map(m => { const won = (m.player_slot < 128) === m.radiant_win; return `<tr>
            <td><b class="${won ? 'good' : 'bad'}">${won ? 'ชนะ' : 'แพ้'}</b><small class="hint"> ${m.game_mode === 23 ? 'เทอร์โบ' : m.lobby_type === 7 ? 'แรงก์' : ''}</small></td>
            <td class="champ">${heroCell(m.hero_id)}</td><td>${m.kills} / ${m.deaths} / ${m.assists}</td><td>${fmt(m.gold_per_min)}</td>
            <td>${Math.floor(m.duration / 60)}:${String(m.duration % 60).padStart(2, '0')}</td><td>${ago(m.start_time)}</td></tr>`; }).join('')
            || '<tr><td colspan="6" class="hint">ไม่มีแมตช์ (อาจยังไม่เปิด Expose Public Match Data)</td></tr>'}
          </tbody></table></div></section>
        <section class="card"><h2>ฮีโร่ที่เล่นบ่อย</h2><table>
          <thead><tr><th>ฮีโร่</th><th>เกม</th><th>อัตราชนะ</th></tr></thead><tbody>
          ${top.map(h => `<tr><td class="champ">${heroCell(h.hero_id)}</td><td>${fmt(h.games)}</td>
            <td><b class="${pct(h.win, h.games) >= 50 ? 'good' : 'bad'}">${fmt(pct(h.win, h.games), 1)}%</b></td></tr>`).join('') || '<tr><td colspan="3" class="hint">ไม่มีข้อมูล</td></tr>'}
          </tbody></table></section>
      </div>`;
  } catch (err) { out.innerHTML = `<p class="bad">${esc(err.message)}</p>`; }
}
renderRecent();

// ---------- counter picks ----------
const matchupCache = new Map();
function renderHeroPick() {
  const q = $('#counter-q').value.trim().toLowerCase();
  $('#counter-pick').innerHTML = heroes.filter(h => !q || h.name.toLowerCase().includes(q))
    .map(h => `<button class="hpick" data-counter="${esc(h.id)}" title="${esc(h.name)}"><img src="${esc(img(h.img))}" alt=""><small>${esc(h.name)}</small></button>`).join('');
}
$('#counter-q').addEventListener('input', renderHeroPick);

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-counter]');
  if (!b) return;
  const id = +b.dataset.counter, enemy = heroById.get(id);
  history.replaceState(null, '', '#counter=' + id);
  const out = $('#counter-out');
  out.innerHTML = '<p class="status">กำลังโหลดข้อมูลการเจอกัน…</p>';
  out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  try {
    if (!matchupCache.has(id)) matchupCache.set(id, await api(`/heroes/${id}/matchups`));
    const rows = matchupCache.get(id).filter(r => heroById.has(r.hero_id));
    const avg = rows.reduce((s, r) => s + r.games_played, 0) / (rows.length || 1);
    const minGames = Math.max(15, Math.round(avg * 0.3));
    // r.wins = games the ENEMY hero won against r.hero_id → good picks are where the enemy loses
    const list = rows.filter(r => r.games_played >= minGames)
      .map(r => ({ h: heroById.get(r.hero_id), games: r.games_played, ourWr: 100 - pct(r.wins, r.games_played) }));
    const best = list.slice().sort((a, b) => b.ourWr - a.ourWr).slice(0, 12);
    const worst = list.slice().sort((a, b) => a.ourWr - b.ourWr).slice(0, 12);
    const table = (arr, cls) => `<table><thead><tr><th>#</th><th>ฮีโร่ที่เราเลือก</th><th>อัตราชนะเมื่อเจอ ${esc(enemy.name)}</th><th>เกม</th></tr></thead><tbody>
      ${arr.map((x, i) => `<tr><td class="rank">${i + 1}</td><td class="champ"><img class="hico" src="${esc(img(x.h.img))}" alt=""><span>${esc(x.h.name)}</span></td>
        <td><div class="wrbar ${cls}"><div style="width:${Math.min(100, x.ourWr)}%"></div><b>${fmt(x.ourWr, 1)}%</b></div></td><td>${fmt(x.games)}</td></tr>`).join('')}</tbody></table>`;
    out.innerHTML = `<div class="card ctitle"><img src="${esc(img(enemy.img))}" alt=""><div><h2>เจอ ${esc(enemy.name)} ควรเลือกอะไร</h2>
        <p class="hint">จากแมตช์ตัวอย่างของ OpenDota (ส่วนใหญ่เป็นเกมระดับสูง) · นับเฉพาะคู่ที่มีอย่างน้อย ${minGames} เกม · ใช้ประกอบการตัดสินใจ เกมน้อยยังคลาดเคลื่อนได้</p></div></div>
      <div class="grid2">
        <section class="card"><h2 class="good">ชนะทาง ${esc(enemy.name)} (แนะนำ)</h2>${table(best, 'good')}</section>
        <section class="card"><h2 class="bad">แพ้ทาง ${esc(enemy.name)} (เลี่ยง)</h2>${table(worst, 'bad')}</section>
      </div>`;
  } catch (err) { out.innerHTML = `<p class="bad">${esc(err.message)}</p>`; }
});
