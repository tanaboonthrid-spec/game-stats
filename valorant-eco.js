import { registerGuide } from './guide.js';
import { DEFAULT_RULES, DEFAULT_PLANS, BUY, replay, tree, lineTree, planKey, fullCost, VETO, SERIES_WINS, vetoState,
  suggestLoadout, affordable, itemCost, loadoutSummary, NO_ARMOR } from './valorant-eco-core.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = n => Math.round(n).toLocaleString('en-US');
// Game config: Valorant by default; other games (e.g. CS2) set globalThis.GAME before this module runs
const G = globalThis.GAME || null;
const GRULES = G?.rules || DEFAULT_RULES, GVETO = G?.veto || VETO, GPLANS = G?.plans || DEFAULT_PLANS;
const STORE = G?.storageKey || 'vp-eco', NODE_PREFIX = G?.nodePrefix || 'vp-eco-node-g', PLANNER = G?.planner || 'valorant.html';
const SIDE = G?.sides ? { atk: G.sides.atk.split(' ')[0] === 'T' ? 'T' : 'บุก', def: G.sides.def.split(' ')[0] === 'CT' ? 'CT' : 'รับ' } : { atk: 'บุก', def: 'รับ' };
const PLAN_LABEL = { pistol: 'ปืนพก', full: 'ฟูลบาย', force: 'ฟอร์ซ', eco: 'อีโค' };
const ROLE_TH = { all: 'ทั้งหมด', Duelist: 'ดูเอลลิสต์', Initiator: 'อินิชิเอเตอร์', Controller: 'คอนโทรลเลอร์', Sentinel: 'เซนทิเนล' };
const FORMAT_TH = { bo1: 'Bo1 (1 แมพ)', bo3: 'Bo3 (ชนะ 2 ใน 3)', bo5: 'Bo5 (ชนะ 3 ใน 5)' };
const ACTION_TH = { ban: 'แบนแมพ', pick: 'เลือกแมพ', side: 'เลือกฝั่ง', decider: 'แมพตัดสิน' };
// Competitive / VCT map pool, patch 13.08 (V26 Act 6). Editable in the draft.
const DEFAULT_POOL = G?.pool || ['Abyss', 'Bind', 'Corrode', 'Haven', 'Lotus', 'Summit', 'Sunset'];
const TEAM_SIZE = 5;

// ---------- state ----------
const saved = JSON.parse(localStorage.getItem(STORE) || 'null') || {};
const state = {
  rules: { ...GRULES, ...(saved.rules || {}) },
  plans: { ...GPLANS, ...(saved.plans || {}) },
  depth: 'full',                    // 'full' = whole match (default on open), or a number of rounds ahead
  series: saved.series || { format: 'bo3', rps: null, winnerTeam: 'A', pool: null, choices: [], teams: [] },
  games: saved.games || [],          // per map: { rounds, edits, scenario }
  gameIdx: new URLSearchParams(location.search).has('game') ? +new URLSearchParams(location.search).get('game') : saved.gameIdx || 0,
  editing: false,
  form: { buy: 'auto', enemyBuy: 'auto', kills: '', plant: null, note: '' },
  pickTeam: 'ally', role: 'all', draftGame: 0,
  treeRoot: null,                   // key of the round the tree starts from (null = next round)
};
let livePrices = null;
let catalog = null; // { weapons: [{ name, cost, cat, icon, kill }], armor: [{ name, cost, icon }] }
let maps = [], agents = [], agentById = new Map();

function save() {
  const { rules, plans, depth, series, games, gameIdx } = state;
  localStorage.setItem(STORE, JSON.stringify({ rules, plans, depth, series, games, gameIdx }));
}
const rules = () => ({ ...state.rules, ...(livePrices || {}), catalog });
const chip = t => `<span class="buy" style="--c:${BUY[t].color}">${BUY[t].short}</span>`;
const planFor = (a, b) => state.plans[planKey(a, b)] || '';
const mapById = id => maps.find(m => m.uuid === id);
const mapName = id => mapById(id)?.displayName || '?';
const agentImg = id => { const a = agentById.get(id); return a ? `<img src="${esc(a.icon)}" alt="${esc(a.name)}" title="${esc(a.name)} · ${esc(a.role)}">` : ''; };

// ---------- series helpers ----------
const S = () => state.series;
const weAre = () => (S().rps === 'lose' ? (S().winnerTeam === 'A' ? 'B' : 'A') : S().winnerTeam);
const veto = () => vetoState(S().format, S().pool || [], S().choices, weAre(), GVETO);
const team = i => (S().teams[i] ||= { ally: [], enemy: [] });
const game = i => { const g = (state.games[i] ||= { rounds: [], edits: {}, scenario: {} }); g.expanded ||= []; return g; };
const draftDone = () => {
  const v = veto();
  return S().rps && v.done && v.games.every((_, i) => team(i).ally.length === TEAM_SIZE && team(i).enemy.length === TEAM_SIZE);
};
const nodePlanKey = key => `${NODE_PREFIX}${state.gameIdx}-${key}`;
const nodePlan = key => JSON.parse(localStorage.getItem(nodePlanKey(key)) || 'null');
const plannerUrl = (key, n, side) => `${PLANNER}?game=${state.gameIdx}&node=${encodeURIComponent(key)}&round=${n}&side=${side}`;

function gameResult(i) {
  const g = veto().games[i];
  if (!g) return null;
  const r = replay(rules(), game(i).rounds, g.startSide, { edits: game(i).edits });
  return r.over ? (r.score.us > r.score.them ? 'W' : 'L') : null;
}
function seriesScore() {
  let us = 0, them = 0;
  veto().games.forEach((_, i) => { const r = gameResult(i); if (r === 'W') us++; if (r === 'L') them++; });
  return { us, them, over: Math.max(us, them) >= SERIES_WINS[S().format] };
}

// ---------- render switch ----------
function render() {
  // stay on the draft until the user presses "start" (older saves that were already planning count as started)
  if (S().started === undefined) S().started = draftDone();
  const showDraft = !draftDone() || state.editing || !S().started;
  $('#draft-view').hidden = !showDraft;
  $('#plan-view').hidden = showDraft;
  if (showDraft) { renderDraft(); return; }
  state.gameIdx = Math.min(state.gameIdx, veto().games.length - 1);
  renderSeries(); renderHead();
  const g = game(state.gameIdx), side = veto().games[state.gameIdx].startSide;
  const opts = { edits: g.edits, scenario: g.scenario };
  const now = replay(rules(), g.rounds, side, opts);
  const full = replay(rules(), g.rounds, side, { ...opts, project: true });
  renderNow(now); renderTimeline(full, now); renderTree(full, now); renderHistory(now);
}

// ---------- step 1: draft ----------
function renderDraft() {
  const s = S();
  $('#go-plan').hidden = !draftDone();
  $('#format').innerHTML = Object.entries(FORMAT_TH).map(([k, l]) => `<button class="chip ${k === s.format ? 'on' : ''}" data-format="${esc(k)}">${l}</button>`).join('');
  $('#format-hint').textContent = s.format === 'bo1' ? 'แบนสลับกันจนเหลือแมพเดียว ทีม A เลือกฝั่ง'
    : s.format === 'bo3' ? 'แบน 2 → พิก 2 (อีกทีมเลือกฝั่ง) → แบน 2 → แมพที่เหลือเป็นแมพตัดสิน ทีม A เลือกฝั่ง'
    : 'แบน 2 → พิก 4 สลับกัน (อีกทีมเลือกฝั่ง) → แมพที่เหลือเป็นแมพตัดสิน ทีม B เลือกฝั่ง';

  $('#rps').innerHTML = `<button class="chip ${s.rps === 'win' ? 'on' : ''}" data-rps="win">✊ เราชนะ</button>
    <button class="chip ${s.rps === 'lose' ? 'on' : ''}" data-rps="lose">✋ เราแพ้</button>
    <button class="chip" data-rps="random">🎲 สุ่ม</button>`;
  $('#team-ab').innerHTML = s.rps ? `<span class="lbl">${s.rps === 'win' ? 'เรา' : 'ศัตรู'}เลือกเป็น:</span>
    <button class="chip ${s.winnerTeam === 'A' ? 'on' : ''}" data-winner-team="A">ทีม A (แบน/พิกก่อน)</button>
    <button class="chip ${s.winnerTeam === 'B' ? 'on' : ''}" data-winner-team="B">ทีม B</button>` : '';
  $('#rps-hint').innerHTML = s.rps ? `เราเป็น <b>ทีม ${weAre()}</b>` : 'บันทึกผลเป่ายิ้งฉุบก่อน (ในงานแข่งจริงใช้ทีมที่อันดับดีกว่าหรือสุ่ม)';

  // map pool (7 maps)
  if (!s.pool && maps.length) s.pool = maps.filter(m => DEFAULT_POOL.includes(m.displayName) || DEFAULT_POOL.includes(m.uuid)).map(m => m.uuid);
  const pool = s.pool || [];
  const locked = s.choices.length > 0;
  $('#pool-hint').textContent = `${pool.length}/7 แมพ ${locked ? '· ล็อกแล้วเพราะเริ่มแบน/พิก (ย้อนจนหมดเพื่อแก้)' : '· กดเพื่อเพิ่ม/เอาออก (ค่าเริ่มต้น = แมพพูลแข่งปัจจุบัน)'}`;
  $('#pool').innerHTML = maps.map(m => `<button class="map-opt ${pool.includes(m.uuid) ? 'on' : 'off'}" data-pool="${esc(m.uuid)}" ${locked ? 'disabled' : ''}>
      <img src="${esc(m.listViewIcon || m.splash)}" alt=""><span>${esc(m.displayName)}</span></button>`).join('') || '<p class="hint">กำลังโหลดแมพ…</p>';

  // veto
  const v = veto();
  const steps = GVETO[s.format];
  const ready = s.rps && pool.length === 7;
  const who = t => (t === 'K' ? 'ผู้ชนะรอบมีด' : t === weAre() ? 'เรา' : 'ศัตรู');
  const whoCls = t => (t === weAre() ? 'us' : 'them');
  $('#veto-card').classList.toggle('disabled', !ready);

  // current step banner
  if (!ready) $('#veto-now').innerHTML = `<p class="hint">ต้องบันทึกเป่ายิ้งฉุบ และมีแมพพูล 7 แมพก่อน</p>`;
  else if (v.step) {
    const a = v.step.action, t = v.step.team;
    const g = v.games[v.games.length - 1];
    const what = a === 'ban' ? 'แบนแมพ 1 แมพ' : a === 'pick' ? `เลือกแมพ ${v.games.length + 1}` : `เลือกฝั่งเริ่มของ ${mapName(g.mapId)} (กดครึ่งบุก/รับบนการ์ดแมพ)`;
    $('#veto-now').className = `veto-now act-${a} ${whoCls(t)}`;
    $('#veto-now').innerHTML = `<span class="vn-step">ขั้น ${v.step.index + 1}/${steps.length}</span>
      <span class="vn-team ${whoCls(t)}">${t === 'K' ? 'รอบมีด' : `ทีม ${t} · ${who(t)}`}</span><span class="vn-what">${t === 'K' ? `แมพตัดสิน: ฝั่งที่เราได้หลังรอบมีด (กดครึ่งบนการ์ดแมพ)` : what}</span>`;
  } else {
    $('#veto-now').className = 'veto-now done';
    $('#veto-now').innerHTML = `<span class="vn-what">✔ แบน/พิกครบแล้ว — ไปดราฟตัวละครด้านล่าง</span>`;
  }

  // maps to play: big cards with a diagonal attack / defense split
  const total = { bo1: 1, bo3: 3, bo5: 5 }[s.format];
  const sideStepFor = gi => (v.step && v.step.action === 'side' && gi === v.games.length - 1);
  $('#veto-games').innerHTML = Array.from({ length: total }, (_, gi) => {
    const g = v.games[gi];
    const isDecider = gi === total - 1;
    if (!g) {
      const pickStep = steps.findIndex(([, a], i) => a === 'pick' && steps.slice(0, i).filter(x => x[1] === 'pick').length === gi);
      const by = isDecider ? 'แมพที่เหลือหลังแบนครบ' : pickStep >= 0 ? `รอทีม ${steps[pickStep][0]} (${who(steps[pickStep][0])}) เลือก` : '';
      return `<div class="vgame empty"><div class="vg-head"><b>แมพ ${gi + 1}</b>${isDecider ? '<em>ตัดสิน</em>' : ''}</div><div class="vg-wait">${by}</div></div>`;
    }
    const mp = mapById(g.mapId);
    const by = g.pickedBy === '-' ? 'แมพตัดสิน' : `ทีม ${g.pickedBy} (${who(g.pickedBy)}) เลือก`;
    let split;
    if (g.startSide) {
      const ours = g.startSide, theirs = ours === 'atk' ? 'def' : 'atk';
      const half = side => `<div class="half ${side} ${side === ours ? 'us' : 'them'}"><span class="h-ico">${side === 'atk' ? '⚔' : '🛡'}</span>
        <b>${side === 'atk' ? 'บุก' : 'รับ'}</b><small>${side === ours ? 'เรา' : 'ศัตรู'}</small></div>`;
      split = `<div class="vg-split">${half('atk')}${half('def')}<i class="slash"></i></div>
        <div class="vg-foot">เลือกฝั่งโดยทีม ${g.sideBy} (${who(g.sideBy)})</div>`;
    } else if (sideStepFor(gi)) {
      const t = v.step.team;
      const half = side => `<button class="half ${side} choose" data-side="${esc(side)}"><span class="h-ico">${side === 'atk' ? '⚔' : '🛡'}</span>
        <b>${side === 'atk' ? 'บุก' : 'รับ'}</b><small>${who(t)}เริ่ม${side === 'atk' ? 'บุก' : 'รับ'}</small></button>`;
      split = `<div class="vg-split">${half('atk')}${half('def')}<i class="slash"></i></div>
        <div class="vg-foot pulse">ทีม ${t} (${who(t)}) เลือกฝั่ง — กดครึ่งที่ต้องการ</div>`;
    } else split = `<div class="vg-split pending"><i class="slash"></i></div><div class="vg-foot">รอเลือกฝั่ง</div>`;
    return `<div class="vgame ${isDecider ? 'decider' : ''}" style="--bg:url('${mp?.splash || mp?.listViewIcon || ''}')">
      <div class="vg-head"><b>แมพ ${gi + 1}</b> ${esc(mapName(g.mapId))}${isDecider ? '<em>ตัดสิน</em>' : ''}<small>${by}</small></div>${split}</div>`;
  }).join('');

  // bans
  const bans = steps.map(([t, a], i) => (a === 'ban' && s.choices[i] ? { t, id: s.choices[i] } : null)).filter(Boolean);
  $('#veto-bans').innerHTML = bans.length ? bans.map(b => `<div class="vban ${whoCls(b.t)}" style="--bg:url('${mapById(b.id)?.listViewIcon || ''}')">
      <span class="x">✕</span><b>${esc(mapName(b.id))}</b><small>แบนโดยทีม ${b.t} (${who(b.t)})</small></div>`).join('')
    : '<span class="hint">ยังไม่มีแมพที่ถูกแบน</span>';

  // maps still available for the current ban / pick
  const canPickMap = ready && v.step && v.step.action !== 'side';
  const act = v.step?.action;
  $('#veto-maps').innerHTML = v.left.length ? v.left.map(id => `<button class="vopt ${canPickMap ? 'can-' + act : ''}" data-veto="${esc(id)}" ${canPickMap ? '' : 'disabled'}
      style="--bg:url('${mapById(id)?.listViewIcon || ''}')"><b>${esc(mapName(id))}</b>${canPickMap ? `<span class="vo-act">${act === 'ban' ? '✕ แบน' : '✔ เลือก'}</span>` : ''}</button>`).join('')
    : '<span class="hint">ไม่มีแมพเหลือ</span>';
  $('#veto-left-title').hidden = !v.left.length;

  // stepper
  const ICON = { ban: '✕', pick: '✔', side: '⇄', decider: '★' };
  $('#veto-log').innerHTML = steps.map(([t, a], i) => {
    const cur = v.step?.index === i, done = v.step ? i < v.step.index : true;
    const l = v.log[i];
    const what = a === 'decider' ? (l ? mapName(l.mapId) : '') : a === 'side' ? (s.choices[i] ? `${who(t)}เริ่ม${SIDE[s.choices[i]]}` : '') : (s.choices[i] ? mapName(s.choices[i]) : '');
    return `<li class="st ${a} ${t === '-' ? 'auto' : whoCls(t)} ${done ? 'done' : ''} ${cur ? 'cur' : ''}">
      <span class="st-ico">${ICON[a]}</span><span class="st-txt"><b>${t === '-' ? 'อัตโนมัติ' : t === 'K' ? 'รอบมีด' : `ทีม ${t} · ${who(t)}`}</b>
      <small>${ACTION_TH[a]}${what ? ` · ${esc(what)}` : ''}</small></span></li>`;
  }).join('');

  // agent draft per map
  const games = v.games;
  $('#teams-card').classList.toggle('disabled', !v.done);
  state.draftGame = Math.min(state.draftGame, Math.max(0, games.length - 1));
  $('#draft-games').innerHTML = games.map((g, i) => {
    const t = team(i), ok = t.ally.length === TEAM_SIZE && t.enemy.length === TEAM_SIZE;
    return `<button class="chip ${i === state.draftGame ? 'on' : ''}" data-draft-game="${esc(i)}">แมพ ${i + 1}: ${esc(mapName(g.mapId))} ${ok ? '✓' : `(${t.ally.length}/5 · ${t.enemy.length}/5)`}</button>`;
  }).join('') || '<span class="hint">แบน/พิกให้ครบก่อน</span>';
  if (games.length) {
    const t = team(state.draftGame);
    for (const side of ['ally', 'enemy']) {
      const ids = t[side];
      document.querySelector(`[data-pick=${side}]`).classList.toggle('active', state.pickTeam === side);
      $(`#${side}-count`).textContent = `${ids.length}/${TEAM_SIZE}`;
      $(`#slots-${side}`).innerHTML = Array.from({ length: TEAM_SIZE }, (_, i) => {
        const a = agentById.get(ids[i]);
        return a ? `<button class="slot full" data-unpick="${side}:${i}" title="กดเพื่อเอาออก">${agentImg(a.id)}<small>${esc(a.name)}</small></button>`
          : `<button class="slot empty" data-team-pick="${esc(side)}"><span>+</span><small>ว่าง</small></button>`;
      }).join('');
    }
    $('#pick-hint').textContent = `แมพ ${state.draftGame + 1} · กำลังเลือกให้: ${state.pickTeam === 'ally' ? 'ทีมเรา' : 'ฝั่งตรงข้าม'} (กดที่กล่องทีมเพื่อสลับ)`;
    $('#role-filter').hidden = !!G?.roles;
    if (!G?.roles) $('#role-filter').innerHTML = Object.entries(ROLE_TH).map(([k, l]) => `<button class="chip ${k === state.role ? 'on' : ''}" data-role="${esc(k)}">${l}</button>`).join('');
    const mine = t[state.pickTeam];
    $('#agent-pick').innerHTML = agents.filter(a => state.role === 'all' || a.role === state.role).map(a =>
      `<button class="agent-opt ${mine.includes(a.id) ? 'picked' : ''}" data-agent="${esc(a.id)}" ${mine.includes(a.id) ? 'disabled' : ''}>
        ${agentImg(a.id)}<small>${esc(a.name)}</small>${t.ally.includes(a.id) ? '<i class="dot ally"></i>' : ''}${t.enemy.includes(a.id) ? '<i class="dot enemy"></i>' : ''}</button>`).join('');
    $('#copy-team').hidden = state.draftGame === 0;
  }
  $('#start-plan').disabled = !draftDone();
  $('#start-plan').textContent = draftDone() ? 'เริ่มวางแผนแมตช์ →'
    : !S().rps ? 'บันทึกผลเป่ายิ้งฉุบก่อน' : !v.done ? 'แบน/พิกแมพให้ครบก่อน' : 'ดราฟตัวละครให้ครบทุกแมพ (ทีมละ 5)';
}

function vetoChoose(value) {
  const v = veto();
  if (!v.step) return;
  const c = S().choices.slice(0, v.step.index);
  c[v.step.index] = value;
  S().choices = c;
  save(); render();
}
function vetoBot() {
  const v = veto();
  if (!v.step || v.step.us) return;
  if (v.step.action === 'side') vetoChoose(Math.random() < 0.5 ? 'atk' : 'def');
  else vetoChoose(v.left[Math.floor(Math.random() * v.left.length)]);
}

// ---------- step 2: plan view ----------
function renderSeries() {
  const v = veto(), ss = seriesScore();
  $('#game-tabs').innerHTML = v.games.map((g, i) => {
    const r = gameResult(i);
    const skip = ss.over && r === null;
    return `<button class="chip ${i === state.gameIdx ? 'on' : ''} ${skip ? 'skip' : ''}" data-game="${esc(i)}">แมพ ${i + 1}: ${esc(mapName(g.mapId))}
      ${r ? `<b class="${esc(r === 'W' ? 'good' : 'bad')}">${r === 'W' ? 'ชนะ' : 'แพ้'}</b>` : skip ? '<small>ไม่ต้องเล่น</small>' : ''}</button>`;
  }).join('');
  $('#series-score').innerHTML = `${S().format.toUpperCase()} · <span class="good">เรา ${ss.us}</span> – <span class="bad">${ss.them} ศัตรู</span>${ss.over ? ` · <b class="${esc(ss.us > ss.them ? 'good' : 'bad')}">${ss.us > ss.them ? 'ชนะซีรีส์!' : 'แพ้ซีรีส์'}</b>` : ''}`;
}

function renderHead() {
  const g = veto().games[state.gameIdx], t = team(state.gameIdx), mp = mapById(g.mapId);
  const row = ids => ids.map(id => `<div class="ha">${agentImg(id)}<small>${esc(agentById.get(id)?.name || '')}</small></div>`).join('');
  $('#head-ally').innerHTML = row(t.ally);
  $('#head-enemy').innerHTML = row(t.enemy);
  const by = g.pickedBy === '-' ? 'แมพตัดสิน' : `ทีม ${g.pickedBy} (${g.pickedBy === weAre() ? 'เรา' : 'ศัตรู'}) เลือก`;
  $('#map-card').innerHTML = mp ? `<img src="${esc(mp.listViewIcon || mp.splash)}" alt=""><b>แมพ ${state.gameIdx + 1}: ${esc(mp.displayName)}</b>
    <small>${by} · รอบแรกเราเป็นฝั่ง${SIDE[g.startSide]}</small>` : '';
}

function renderNow(res) {
  const el = $('#now');
  const s = res.score;
  if (res.over) {
    const win = s.us > s.them;
    const ss = seriesScore();
    const nextGame = !ss.over && state.gameIdx + 1 < veto().games.length;
    el.innerHTML = `<div class="scoreline"><span class="good">เรา ${s.us}</span> – <span class="bad">${s.them} ศัตรู</span></div>
      <h2 class="${esc(win ? 'good' : 'bad')}">${win ? 'ชนะแมพนี้!' : 'แพ้แมพนี้'}</h2>
      ${nextGame ? `<button class="primary" data-game="${esc(state.gameIdx + 1)}">ไปแมพ ${state.gameIdx + 2}: ${esc(mapName(veto().games[state.gameIdx + 1].mapId))} →</button>` : ''}
      <p class="hint">กด "ย้อน" ในประวัติรอบเพื่อแก้ผล</p>`;
    return;
  }
  const row = res.rows[res.rows.length - 1];
  const { info, buyUs, buyThem } = row;
  const tags = [info.pistol && 'รอบปืนพก', info.lastOfHalf && 'รอบสุดท้ายของครึ่ง (เงินรีเซ็ตตาหน้า)', info.matchPoint && 'แมตช์พอยต์', info.overtime && 'โอเวอร์ไทม์']
    .filter(Boolean).map(t => `<span class="tag">${t}</span>`).join('');
  const d = state.form;
  const opt = sel => ['auto', ...Object.keys(BUY)].map(k => `<option value="${esc(k)}" ${k === sel ? 'selected' : ''}>${k === 'auto' ? 'ตามคำแนะนำ' : BUY[k].label}</option>`).join('');
  const pk = planKey(buyUs.type, buyThem.type).split('|');
  el.innerHTML = `
    <div class="now-head">
      <div class="scoreline"><span class="good">เรา ${s.us}</span> – <span class="bad">${s.them} ศัตรู</span></div>
      <div><b>รอบที่ ${info.n}</b> · ฝั่ง${SIDE[info.side]} · ครึ่ง${info.half === 3 ? 'โอเวอร์ไทม์' : 'ที่ ' + info.half} ${tags}
        <button class="mini" data-edit="${esc(row.key)}">✎ แก้เงิน/การซื้อ</button></div>
    </div>
    <div class="now-grid">
      <div class="box us"><small>เงินเรา (ต่อคน)</small><b>${fmt(row.us.credits)}</b>
        <div>${chip(buyUs.type)} ${BUY[buyUs.type].label}</div><small>ใช้ ${fmt(buyUs.spend)} · เหลือ ${fmt(row.us.credits - buyUs.spend)}${row.us.streak ? ` · แพ้ติด ${row.us.streak} ตา` : ''}</small></div>
      <div class="box them"><small>ศัตรู (คาดการณ์)</small><b>${fmt(row.them.credits)}</b>
        <div>${chip(buyThem.type)} ${BUY[buyThem.type].label}</div><small>${row.them.streak ? `แพ้ติด ${row.them.streak} ตา` : 'ชนะตาที่แล้ว'}</small></div>
      <div class="box plan"><small>แผนแนะนำ (${PLAN_LABEL[pk[0]]} vs ${PLAN_LABEL[pk[1]]})</small>
        <p>${esc(d.note || row.note || planFor(buyUs.type, buyThem.type))}</p></div>
    </div>
    ${(() => { const lo = loadoutFor(row.key, buyUs, row.us.credits, info.side); return lo.list.length ? `<div class="now-guns"><small>อาวุธที่ถือ${lo.custom ? ' (จัดเอง)' : ' (ชุดแนะนำ)'}</small>${gunStrip(lo.list, true)}
      <button class="mini" data-edit="${esc(row.key)}">🔫 จัดอาวุธ / ดูว่าเงินพอซื้ออะไร</button></div>` : ''; })()}
    <div class="now-form">
      <label>เราซื้อจริง <select data-d="buy">${opt(d.buy)}</select></label>
      <label>ศัตรูซื้อจริง <select data-d="enemyBuy">${opt(d.enemyBuy)}</select></label>
      <label>ฆ่าเฉลี่ยต่อคน <input data-d="kills" type="number" step="0.2" min="0" max="5" value="${esc(d.kills)}" placeholder="อัตโนมัติ"></label>
      <label>สไปค์ถูกวาง (ฝั่ง${info.side === 'atk' ? 'เรา' : 'ศัตรู'}บุก) <select data-d="plant"><option value="">อัตโนมัติ</option><option value="1" ${d.plant === true ? 'selected' : ''}>วาง</option><option value="0" ${d.plant === false ? 'selected' : ''}>ไม่วาง</option></select></label>
      <label class="wide">แผน/บันทึกรอบนี้ <input data-d="note" value="${esc(d.note)}" placeholder="ถ้าว่างใช้แผนจากคลัง"></label>
    </div>
    <div class="result-btns"><button class="win" data-result="W">ชนะรอบนี้</button>
      <a class="mapbtn" href="${esc(plannerUrl(row.key, info.n, info.side))}">🗺 แผนแมพรอบนี้${nodePlan(row.key) ? ' ✓' : ''}</a>
      <button class="lose" data-result="L">แพ้รอบนี้</button></div>`;
}

// ---------- full-match timeline ----------
function renderTimeline(full, now) {
  const rows = full.rows;
  $('#timeline').innerHTML = rows.map((r, i) => {
    const sep = r.info.n === state.rules.roundsPerHalf + 1 ? '<div class="tl-sep">สลับฝั่ง<br>เงินรีเซ็ต</div>'
      : r.info.overtime && !rows[i - 1]?.info.overtime ? '<div class="tl-sep">โอเวอร์ไทม์</div>' : '';
    const isNext = i === now.next && !now.over;
    const res = r.result;
    const scoreAfter = `${r.score.us + (res === 'W' ? 1 : 0)}-${r.score.them + (res === 'L' ? 1 : 0)}`;
    const edited = state.games[state.gameIdx]?.edits?.[r.key];
    return `${sep}<button class="tl-cell ${r.kind} ${isNext ? 'next' : ''} ${state.treeRoot === r.key ? 'root' : ''}" data-edit="${esc(r.key)}">
      <span class="tl-n">ตา ${r.info.n} <small>${SIDE[r.info.side]}</small>${edited ? ' ✎' : ''}${nodePlan(r.key) ? ' 🗺' : ''}</span>
      <span class="tl-money">${chip(r.buyUs.type)} ${fmt(r.us.credits)}</span>
      <span class="tl-enemy">ศัตรู ${chip(r.buyThem.type)}</span>
      <span class="tl-res ${res}">${res === 'W' ? 'ชนะ' : 'แพ้'}</span>
      <span class="tl-score">${scoreAfter}</span></button>`;
  }).join('') + `<div class="tl-end ${full.score.us > full.score.them ? 'good' : 'bad'}">${full.over ? `จบ ${full.score.us}-${full.score.them}<br>${full.score.us > full.score.them ? 'ชนะ' : 'แพ้'}` : ''}</div>`;
}

// ---------- decision tree (zoom / pan / fullscreen) ----------
const view = { x: 0, y: 0, s: 1, fitted: false };
function applyView() {
  $('#tree').style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.s})`;
  $('#zoom-val').textContent = `${Math.round(view.s * 100)}%`;
}
function fitTree() {
  const vp = $('#tree-viewport'), c = $('#tree');
  const w = c.scrollWidth, h = c.scrollHeight;
  if (!w || !h) return;
  view.s = Math.max(0.15, Math.min(1.2, (vp.clientWidth - 20) / w, (vp.clientHeight - 20) / h));
  view.x = (vp.clientWidth - w * view.s) / 2;
  view.y = 10;
  applyView();
}
function zoomAt(factor, cx, cy) {
  const s2 = Math.max(0.15, Math.min(3, view.s * factor));
  view.x = cx - (cx - view.x) * (s2 / view.s);
  view.y = cy - (cy - view.y) * (s2 / view.s);
  view.s = s2;
  applyView();
}

function nodeHtml(node, label, branchFromNext) {
  if (!node) return '';
  const { info, buyUs, buyThem, key } = node;
  const mp = nodePlan(key);
  const plan = node.edit?.note || planFor(buyUs.type, buyThem.type);
  const kids = ['W', 'L'].map(k => {
    const c = node.children[k];
    if (c.over) return `<li><div class="node end ${k === 'W' ? 'w' : 'l'}">
        <span class="edge ${k}">${k === 'W' ? 'ชนะ' : 'แพ้'}</span><b>${c.score.us > c.score.them ? 'ชนะแมพ 🏆' : 'แพ้แมพ'}</b><small>${c.score.us}-${c.score.them}</small></div></li>`;
    if (!c.next) return `<li><div class="node leaf ${k === 'W' ? 'w' : 'l'}"><span class="edge ${k}">${k === 'W' ? 'ชนะ' : 'แพ้'}</span>
        <small>${c.score.us}-${c.score.them} · เงิน ${fmt(c.after.credits)}</small></div></li>`;
    return nodeHtml(c.next, k, branchFromNext);
  }).join('');
  const canRecord = branchFromNext(key);
  return `<li><div class="node ${label === 'W' ? 'w' : label === 'L' ? 'l' : 'root'} ${node.edit ? 'edited' : ''}" data-edit="${esc(key)}" title="${esc(plan)}">
      ${label ? `<span class="edge ${label}">${label === 'W' ? 'ชนะ' : 'แพ้'}</span>` : '<span class="edge now">เริ่มที่นี่</span>'}
      ${canRecord ? `<button class="rec" data-path="${esc(canRecord)}" title="บันทึกผลตามเส้นทางนี้">✓</button>` : ''}
      <div class="nhead">ตา ${info.n} · ${SIDE[info.side]} · ${node.score.us}-${node.score.them}${node.edit ? ' ✎' : ''}</div>
      <div class="nbuy">${chip(buyUs.type)} <b>${fmt(node.us.credits)}</b></div>
      <div class="nvs">ศัตรู ${chip(buyThem.type)} ${fmt(node.them.credits)}</div>
      <div class="nplan">${esc(plan)}</div>
      <a class="detail" href="${esc(plannerUrl(key, info.n, info.side))}">${mp ? `🗺 แผนแมพ (${mp.abilities?.length || 0} สกิล)` : 'รายละเอียด / วางแผนแมพ'}</a>
    </div><ul>${kids}</ul></li>`;
}

// ---------- whole-match tree: round 1 → last round ----------
function stubHtml(c, k) {
  return `<li><div class="node stub ${k === 'W' ? 'w' : 'l'}"><span class="edge ${k}">${k === 'W' ? 'ชนะ' : 'แพ้'}</span>
    <small>${c.score.us}-${c.score.them} · เงิน ${fmt(c.after.credits)}</small>
    <button class="expand" data-expand="${esc(c.key)}">+ ดูต่อ</button></div></li>`;
}
function lineNodeHtml(node, label, onMain, branchFromNext, closable) {
  const { info, buyUs, buyThem, key } = node;
  const mp = nodePlan(key);
  const plan = node.edit?.note || planFor(buyUs.type, buyThem.type);
  const kids = ['W', 'L'].map(k => {
    const c = node.children[k];
    if (c.over) return `<li><div class="node end ${k === 'W' ? 'w' : 'l'} ${onMain && c.main ? 'mainline' : ''}">
        <span class="edge ${k}">${k === 'W' ? 'ชนะ' : 'แพ้'}</span><b>${c.score.us > c.score.them ? 'ชนะแมพ 🏆' : 'แพ้แมพ'}</b><small>${c.score.us}-${c.score.them}</small></div></li>`;
    if (!c.open || !c.next) return stubHtml(c, k);
    return lineNodeHtml(c.next, k, onMain && c.main, branchFromNext, !c.main);
  }).join('');
  const canRecord = branchFromNext(key);
  const cls = [label === 'W' ? 'w' : label === 'L' ? 'l' : 'root', node.kind, onMain ? 'mainline' : '', node.isNext ? 'is-next' : '', node.edit ? 'edited' : ''].join(' ');
  return `<li><div class="node ${cls}" data-edit="${esc(key)}" title="${esc(plan)}">
      ${label ? `<span class="edge ${label}">${label === 'W' ? 'ชนะ' : 'แพ้'}</span>` : '<span class="edge now">ตาแรก</span>'}
      ${node.isNext ? '<span class="edge now">รอบถัดไป</span>' : ''}
      ${closable ? `<button class="collapse" data-collapse="${esc(key)}" title="ย่อกิ่งนี้">−</button>` : canRecord ? `<button class="rec" data-path="${esc(canRecord)}" title="บันทึกผลตามเส้นทางนี้">✓</button>` : ''}
      <div class="nhead">ตา ${info.n} · ${SIDE[info.side]} · ${node.score.us}-${node.score.them}${node.edit ? ' ✎' : ''}${node.kind === 'played' ? ' · เล่นแล้ว' : ''}</div>
      <div class="nbuy">${chip(buyUs.type)} <b>${fmt(node.us.credits)}</b></div>
      <div class="nvs">ศัตรู ${chip(buyThem.type)} ${fmt(node.them.credits)}</div>
      <div class="nplan">${esc(plan)}</div>
      <a class="detail" href="${esc(plannerUrl(key, info.n, info.side))}">${mp ? `🗺 แผนแมพ (${mp.abilities?.length || 0} สกิล)` : 'รายละเอียด / วางแผนแมพ'}</a>
    </div><ul>${kids}</ul></li>`;
}

// ---------- lane layout: rounds are rows (top → bottom), branches are columns ----------
const LANE = { w: 236, cardW: 214, rowH: 202, cardH: 182, left: 96, top: 16 };
function laneTreeHtml(root, branchFromNext) {
  const cards = [], links = [], rowInfo = new Map();
  let lanes = 0, maxN = 1;
  const pos = (lane, n) => ({ x: LANE.left + lane * LANE.w, y: LANE.top + (n - 1) * LANE.rowH });
  const W = k => (k === 'W' ? 'ชนะ' : 'แพ้');

  function place(node, lane, from, k, branchRoot) {
    const n = node.info.n, p = pos(lane, n);
    maxN = Math.max(maxN, n);
    if (!rowInfo.has(n)) rowInfo.set(n, node.info);
    if (from) links.push({ a: from, b: p, k });
    const main = node.main, alt = main === 'W' ? 'L' : 'W';
    const cm = node.children[main], ca = node.children[alt];
    cards.push({ node, p, k, branchRoot, alt: ca, altK: alt });
    if (cm.over) { const e = pos(lane, n + 1); maxN = Math.max(maxN, n + 1); cards.push({ end: cm, p: e, k: main }); links.push({ a: p, b: e, k: main }); }
    else if (cm.next) place(cm.next, lane, p, main, false);
    if (ca.open) {
      const nl = ++lanes;
      if (ca.over) { const e = pos(nl, n + 1); maxN = Math.max(maxN, n + 1); cards.push({ end: ca, p: e, k: alt, branchKey: ca.key }); links.push({ a: p, b: e, k: alt }); }
      else if (ca.next) place(ca.next, nl, p, alt, true);
    }
  }
  place(root, 0, null, null, false);

  const width = LANE.left + (lanes + 1) * LANE.w + 20, height = LANE.top + maxN * LANE.rowH + 10;
  // row labels + half-time / overtime separators
  let rows = '';
  for (let n = 1; n <= maxN; n++) {
    const info = rowInfo.get(n), y = LANE.top + (n - 1) * LANE.rowH;
    const sep = n === state.rules.roundsPerHalf + 1 ? 'ครึ่งหลัง · สลับฝั่ง · เงินรีเซ็ต' : info?.overtime && !rowInfo.get(n - 1)?.overtime ? 'โอเวอร์ไทม์' : '';
    if (sep) rows += `<div class="lsep" style="top:${y - 12}px;width:${width}px"><span>${sep}</span></div>`;
    rows += `<div class="lrow ${n % 2 ? 'odd' : ''}" style="top:${y - 6}px;width:${width}px;height:${LANE.rowH}px"></div>
      <div class="lrow-label" style="top:${y}px"><b>ตา ${n}</b>${info ? `<span class="side ${info.side}">${SIDE[info.side]}</span>` : ''}</div>`;
  }
  // connectors: card bottom → next card top, green = win, red = loss
  const paths = links.map(({ a, b, k }) => {
    const x1 = a.x + LANE.cardW / 2, y1 = a.y + LANE.cardH, x2 = b.x + LANE.cardW / 2, y2 = b.y;
    const d = x1 === x2 ? `M${x1},${y1} L${x2},${y2}` : `M${x1},${y1} C${x1},${y1 + 18} ${x2},${y2 - 26} ${x2},${y2}`;
    return `<path class="lk ${k}" d="${esc(d)}"/><text class="lk-t ${k}" x="${esc((x1 + x2) / 2 + 6)}" y="${esc((y1 + y2) / 2 + 4)}">${W(k)}</text>`;
  }).join('');

  const html = cards.map(c => {
    const st = `left:${c.p.x}px;top:${c.p.y}px;width:${LANE.cardW}px`;
    if (c.end) {
      const win = c.end.score.us > c.end.score.them;
      return `<div class="lcard lend ${win ? 'w' : 'l'}" style="${esc(st)}">${c.branchKey ? `<button class="collapse" data-collapse="${esc(c.branchKey)}" title="ย่อกิ่ง">−</button>` : ''}
        <b>${win ? 'ชนะแมพ 🏆' : 'แพ้แมพ'}</b><span>${c.end.score.us} - ${c.end.score.them}</span></div>`;
    }
    const { node } = c, { info, buyUs, buyThem, key } = node;
    const mp = nodePlan(key);
    const plan = node.edit?.note || planFor(buyUs.type, buyThem.type);
    const rec = branchFromNext(key);
    const a = c.alt;
    const altTxt = a.over ? `ถ้า${W(c.altK)}: ${a.score.us > a.score.them ? 'ชนะแมพ' : 'แพ้แมพ'}`
      : `ถ้า${W(c.altK)}: ${a.score.us}-${a.score.them} · ${fmt(a.after.credits)}`;
    return `<div class="lcard ${node.kind} ${node.isNext ? 'is-next' : ''} ${node.edit ? 'edited' : ''} ${c.k ? 'from-' + c.k : ''}" style="${esc(st)}" data-edit="${esc(key)}" title="${esc(plan)}">
      <div class="lc-top"><span class="lc-score">${node.score.us}<i>-</i>${node.score.them}</span>
        ${node.isNext ? '<span class="lc-tag next">รอบถัดไป</span>' : node.kind === 'played' ? '<span class="lc-tag">เล่นแล้ว</span>' : node.kind === 'set' ? '<span class="lc-tag set">วางแผน</span>' : ''}
        ${node.edit ? '<span class="lc-tag ed">✎</span>' : ''}
        ${c.branchRoot ? `<button class="collapse" data-collapse="${esc(key)}" title="ย่อกิ่งนี้">−</button>` : rec ? `<button class="rec" data-path="${esc(rec)}" title="บันทึกผลตามเส้นทางนี้">✓</button>` : ''}</div>
      <div class="lc-buy"><span>เรา</span>${chip(buyUs.type)}<b>${fmt(node.us.credits)}</b></div>
      <div class="lc-buy them"><span>ศัตรู</span>${chip(buyThem.type)}<b>${fmt(node.them.credits)}</b></div>
      ${gunStrip(loadoutFor(key, buyUs, node.us.credits, info.side).list)}
      <div class="lc-plan">${esc(plan)}</div>
      <div class="lc-foot">
        <a class="lc-map" href="${esc(plannerUrl(key, info.n, info.side))}">${mp ? `🗺 ${mp.abilities?.length || 0} สกิล` : '🗺 แผนแมพ'}</a>
        ${a.open ? `<span class="lc-alt open ${c.altK}">${altTxt}</span>` : `<span class="lc-alt ${c.altK}">${altTxt}</span>${a.over ? '' : `<button class="expand" data-expand="${esc(a.key)}">แตกกิ่ง</button>`}`}
      </div></div>`;
  }).join('');
  return `<div class="lanes" style="width:${width}px;height:${height}px">${rows}
    <svg class="lk-svg" width="${esc(width)}" height="${esc(height)}">${paths}</svg>${html}</div>`;
}

// Center the view on the next round (or the root) at a readable zoom
function focusNext() {
  const vp = $('#tree-viewport'), target = $('#tree .is-next') || $('#tree .lcard') || $('#tree .node');
  if (!target) return;
  view.s = innerWidth < 640 ? 0.6 : 0.85;
  applyView();
  const vr = vp.getBoundingClientRect(), tr = target.getBoundingClientRect();
  view.x += vr.left + vr.width / 2 - (tr.left + tr.width / 2);
  view.y += vr.top + 80 - tr.top;
  applyView();
}

function renderTree(full, now) {
  if (state.depth === 'full') {
    const g = game(state.gameIdx);
    const history = now.rows.filter(r => r.kind === 'played').map(r => r.result).join('');
    const root = lineTree(rules(), veto().games[state.gameIdx].startSide,
      { edits: g.edits, scenario: g.scenario, played: history, playedRounds: g.rounds, expanded: new Set(g.expanded) });
    const branchFromNext = key => (key.startsWith(history) && key.length > history.length ? key.slice(history.length) : '');
    $('#tree-root-reset').hidden = true;
    $('#tree-from').textContent = 'ตาแรก → ตาสุดท้าย';
    $('#tree').innerHTML = root ? laneTreeHtml(root, branchFromNext) : '';
    if (!view.fitted) { view.fitted = true; requestAnimationFrame(focusNext); } else applyView();
    return;
  }
  if (now.over) { $('#tree').innerHTML = '<p class="hint">แมพนี้จบแล้ว ดูทั้งแมพได้ในโหมด "ทั้งแมตช์"</p>'; return; }
  let idx = state.treeRoot !== null ? full.rows.findIndex(r => r.key === state.treeRoot) : -1;
  if (idx < 0) { idx = now.next; state.treeRoot = null; }
  const row = full.rows[idx];
  if (!row) { $('#tree').innerHTML = ''; return; }
  $('#tree-root-reset').hidden = state.treeRoot === null;
  $('#tree-from').textContent = `เริ่มจากตา ${row.info.n}${state.treeRoot !== null ? ' (เลือกจากไทม์ไลน์)' : ' (รอบถัดไป)'}`;
  const history = now.rows.filter(r => r.kind === 'played').map(r => r.result).join('');
  // A node can be recorded if its path starts from the current next round
  const branchFromNext = key => (key.startsWith(history) && key.length > history.length ? key.slice(history.length) : '');
  // the tree re-applies edits itself, so start it from the state before this round's edit
  const prev = idx > 0 ? full.rows[idx - 1] : null;
  const start = prev ? { us: prev.usAfter, them: prev.themAfter } : { us: row.us, them: row.them };
  const root = tree(rules(), { ...start, score: row.score, n: row.info.n },
    veto().games[state.gameIdx].startSide, state.depth, game(state.gameIdx).edits, row.key);
  $('#tree').innerHTML = `<ul>${nodeHtml(root, '', branchFromNext)}</ul>`;
  if (!view.fitted) { view.fitted = true; requestAnimationFrame(fitTree); } else applyView();
}

// pan / zoom handlers
(() => {
  const vp = $('#tree-viewport');
  const pts = new Map();
  let drag = null, pinch = null, moved = 0;
  vp.addEventListener('wheel', e => {
    e.preventDefault();
    const r = vp.getBoundingClientRect();
    zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  vp.addEventListener('pointerdown', e => {
    if (e.target.closest('button, a, input, select')) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    vp.setPointerCapture(e.pointerId);
    moved = 0;
    if (pts.size === 1) drag = { x: e.clientX, y: e.clientY };
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) };
      drag = null;
    }
  });
  vp.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const r = vp.getBoundingClientRect();
      zoomAt(d / pinch.d, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      pinch.d = d; moved += 10;
    } else if (drag) {
      view.x += e.clientX - drag.x; view.y += e.clientY - drag.y;
      moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
      drag = { x: e.clientX, y: e.clientY };
      applyView();
      if (moved > 5) vp.classList.add('dragging');
    }
  });
  const end = e => {
    const wasDrag = drag;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (!pts.size) {
      vp.classList.remove('dragging');
      // a click without dragging on a node opens its editor
      if (moved < 6 && wasDrag) {
        vp.releasePointerCapture?.(e.pointerId);
        const n = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-edit]');
        if (n) openEditor(n.dataset.edit);
      }
      drag = null;
    }
  };
  vp.addEventListener('pointerup', end);
  vp.addEventListener('pointercancel', end);
  $('#zoom-in').onclick = () => zoomAt(1.25, vp.clientWidth / 2, vp.clientHeight / 2);
  $('#zoom-out').onclick = () => zoomAt(0.8, vp.clientWidth / 2, vp.clientHeight / 2);
  $('#zoom-fit').onclick = fitTree;
  $('#fullscreen').onclick = () => {
    const card = $('#tree-card');
    if (document.fullscreenElement) document.exitFullscreen();
    else if (card.requestFullscreen) card.requestFullscreen().catch(() => { card.classList.toggle('pseudo-full'); setTimeout(fitTree, 50); });
    else { card.classList.toggle('pseudo-full'); setTimeout(fitTree, 50); }
  };
  document.addEventListener('fullscreenchange', () => {
    $('#fullscreen').textContent = document.fullscreenElement ? '✕ ออกเต็มจอ' : '⛶ เต็มจอ';
    setTimeout(fitTree, 50);
  });
})();

// ---------- loadouts ----------
const ARMOR_SHORT = { 'Heavy Armor': 'หนัก', 'Light Armor': 'เบา', 'Regen Shield': 'รีเจน', 'Kevlar + Helmet': 'หมวก', 'Kevlar Vest': 'เกราะ' };
const allyNames = () => team(state.gameIdx).ally.map(id => agentById.get(id)?.name || '?');
function loadoutFor(key, buy, credits, side = 'atk') {
  const custom = game(state.gameIdx).edits[key]?.loadout;
  if (custom?.length) return { list: custom, custom: true };
  if (!catalog) return { list: [], custom: false };
  return { list: suggestLoadout(buy.type, credits, allyNames(), catalog, rules(), side), custom: false };
}
const gunIcon = name => catalog?.weapons.find(w => w.name === name);
function gunStrip(list, big = false) {
  if (!list.length) return '';
  const ids = team(state.gameIdx).ally;
  return `<div class="${esc(big ? 'guns big' : 'lc-guns')}">${list.map((p, i) => {
    const w = gunIcon(p.weapon), a = agentById.get(ids[i]);
    return `<span class="gun" title="${esc(a?.name || p.agent)}: ${esc(p.weapon)}${p.armor !== NO_ARMOR ? ' + ' + esc(p.armor) : ''}${p.kept ? ' (ถือมาจากตาก่อน)' : ''}">
      ${big && a ? `<img class="ag" src="${esc(a.icon)}" alt="">` : ''}<img class="gi" src="${esc(w?.kill || w?.icon || '')}" alt="${esc(p.weapon)}">
      ${big ? `<small>${esc(p.weapon)}</small>` : ''}<i class="ar ${p.armor === 'Heavy Armor' || p.armor === 'Kevlar + Helmet' ? 'h' : p.armor === NO_ARMOR ? 'n' : 'l'}">${ARMOR_SHORT[p.armor] || ''}</i>${p.kept ? '<i class="kp">ถือ</i>' : ''}</span>`;
  }).join('')}</div>`;
}
function weaponOptions(sel) {
  const groups = {};
  for (const w of catalog.weapons) (groups[w.cat] ||= []).push(w);
  return Object.entries(groups).map(([cat, ws]) => `<optgroup label="${esc(cat)}">${ws.map(w =>
    `<option value="${esc(w.name)}" ${w.name === sel ? 'selected' : ''}>${esc(w.name)} · ${fmt(w.cost)}</option>`).join('')}</optgroup>`).join('');
}
function armorOptions(sel) {
  return [{ name: NO_ARMOR, cost: 0 }, ...catalog.armor].map(a => `<option value="${esc(a.name)}" ${a.name === sel ? 'selected' : ''}>${esc(a.name)} · ${fmt(a.cost)}</option>`).join('');
}
function loadoutTable(list, money) {
  const ids = team(state.gameIdx).ally;
  return `<table class="lo-table"><thead><tr><th>ผู้เล่น</th><th>เงิน</th><th>ปืน</th><th>เกราะ</th><th title="ปืนที่รอดมาจากตาก่อน ไม่ต้องซื้อ">ถือมา</th><th>จ่าย</th><th>เหลือ</th></tr></thead><tbody>
    ${list.map((p, i) => { const a = agentById.get(ids[i]); return `<tr data-row="${esc(i)}">
      <td class="lo-ag">${a ? `<img src="${esc(a.icon)}" alt="">` : ''}<span>${esc(a?.name || p.agent)}</span></td>
      <td><input type="number" class="lo-money" step="50" min="0" max="9000" value="${esc(Math.round(p.money ?? money))}"></td>
      <td><select class="lo-w">${weaponOptions(p.weapon)}</select></td>
      <td><select class="lo-a">${armorOptions(p.armor)}</select></td>
      <td class="c"><input type="checkbox" class="lo-k" ${p.kept ? 'checked' : ''}></td>
      <td class="lo-cost"></td><td class="lo-left"></td></tr>`; }).join('')}
    </tbody></table><div class="lo-sum" id="lo-sum"></div>`;
}
function readLoadout() {
  return [...document.querySelectorAll('#editor .lo-table tr[data-row]')].map(tr => ({
    agent: tr.querySelector('.lo-ag span').textContent, weapon: tr.querySelector('.lo-w').value, armor: tr.querySelector('.lo-a').value,
    kept: tr.querySelector('.lo-k').checked, money: +tr.querySelector('.lo-money').value || 0,
  }));
}
function updateLoadoutCosts() {
  const R = rules();
  const list = readLoadout();
  let over = 0;
  document.querySelectorAll('#editor .lo-table tr[data-row]').forEach((tr, i) => {
    const cost = itemCost(list[i], catalog) + R.abilities;
    const left = list[i].money - cost;
    if (left < 0) over++;
    tr.querySelector('.lo-cost').textContent = fmt(cost);
    tr.querySelector('.lo-left').innerHTML = `<b class="${esc(left < 0 ? 'bad' : 'good')}">${fmt(left)}</b>`;
  });
  const sum = loadoutSummary(list, catalog, R);
  const avgMoney = list.reduce((s, p) => s + p.money, 0) / (list.length || 1);
  $('#lo-sum').innerHTML = `เฉลี่ยต่อคน: จ่าย <b>${fmt(sum.spend)}</b> (รวมสกิล ${fmt(R.abilities)}) · เหลือ <b>${fmt(avgMoney - sum.spend)}</b> · ชุดนี้นับเป็น ${chip(sum.type)}
    ${over ? `<span class="bad"> · เงินไม่พอ ${over} คน</span>` : ''}`;
  const money = Math.min(...list.map(p => p.money));
  $('#lo-afford').innerHTML = `<span class="lbl">เงิน ${fmt(money)} ซื้อได้ (กดเพื่อใช้กับทุกคน):</span>` +
    affordable(money, catalog, R, 8).map(o => `<button type="button" class="chip" data-afford="${esc(o.weapon)}|${esc(o.armor)}">${esc(o.weapon)}${o.armor !== NO_ARMOR ? ' + ' + (ARMOR_SHORT[o.armor] || o.armor) : ''} <small>${fmt(o.cost)}</small></button>`).join('');
}

// ---------- round editor ----------
function openEditor(key) {
  const g = game(state.gameIdx);
  const e = g.edits[key] || {};
  // rebuild the round from its results path (works for timeline rounds and any tree branch)
  const side = veto().games[state.gameIdx].startSide;
  const path = [...key].map((r, i) => ({ ...(g.rounds[i] && key.startsWith(g.rounds.slice(0, i + 1).map(x => x.result).join('')) ? g.rounds[i] : {}), result: r }));
  const sim = replay(rules(), path, side, { edits: g.edits });
  const row = sim.rows[sim.rows.length - 1];
  if (!row || row.result || sim.over) return;
  const future = key.length >= g.rounds.length;
  const n = row.info.n;
  const opt = sel => ['', ...Object.keys(BUY)].map(k => `<option value="${esc(k)}" ${k === (sel || '') ? 'selected' : ''}>${k ? BUY[k].label : 'ตามคำแนะนำ'}</option>`).join('');
  const sc = g.scenario[n] || '';
  const lo = loadoutFor(key, row.buyUs, row.us.credits, row.info.side);
  $('#editor').innerHTML = `<form method="dialog" class="ed" data-auto-buy="${esc(row.buyUs.type)}" data-side="${esc(row.info.side)}">
    <h3>ตา ${n} · ฝั่ง${SIDE[row.info.side]} · สกอร์ ${row.score.us}-${row.score.them}</h3>
    <p class="hint">เส้นทางผลก่อนหน้า: ${key ? [...key].map(c => c === 'W' ? 'ชนะ' : 'แพ้').join(' → ') : 'เริ่มแมพ'}</p>
    <div class="ed-grid">
      <label>เงินเราต่อคน <input name="credits" type="number" step="50" min="0" max="9000" value="${esc(e.credits ?? '')}" placeholder="${fmt(row.us.credits)} (อัตโนมัติ)"></label>
      <label>เราซื้อ <select name="buy">${opt(e.buy)}</select></label>
      <label>เงินศัตรูต่อคน <input name="enemyCredits" type="number" step="50" min="0" max="9000" value="${esc(e.enemyCredits ?? '')}" placeholder="${fmt(row.them.credits)} (อัตโนมัติ)"></label>
      <label>ศัตรูซื้อ <select name="enemyBuy">${opt(e.enemyBuy)}</select></label>
      ${future ? `<label class="wide">ผลที่วางแผนไว้ในไทม์ไลน์ (ตา ${n})
        <select name="scenario"><option value="">ให้ระบบคาดการณ์</option><option value="W" ${sc === 'W' ? 'selected' : ''}>ชนะ</option><option value="L" ${sc === 'L' ? 'selected' : ''}>แพ้</option></select></label>` : ''}
      <label class="wide">แผนของตานี้ <textarea name="note" rows="3" placeholder="${esc(planFor(row.buyUs.type, row.buyThem.type))}">${esc(e.note || '')}</textarea></label>
    </div>
    <div class="ed-quick">ปุ่มลัด (จัดอาวุธให้ด้วย): <button type="button" class="chip" data-quick="full">ฟูลบาย</button><button type="button" class="chip" data-quick="force">ฟอร์ซ</button>
      <button type="button" class="chip" data-quick="eco">อีโค</button><button type="button" class="chip" data-quick="max">เงินเต็ม 9,000</button></div>
    ${catalog ? `<h4 class="lo-title">อาวุธ & เกราะที่ถือในตานี้ ${lo.custom ? '<span class="lc-tag ed">จัดเอง</span>' : '<span class="lc-tag">ชุดแนะนำ</span>'}
      <button type="button" class="mini" data-lo-reset>ใช้ชุดแนะนำ</button></h4>
      ${loadoutTable(lo.list, row.us.credits)}<div class="lo-afford" id="lo-afford"></div>` : '<p class="hint">กำลังโหลดราคาปืน…</p>'}
    <div class="ed-btns">
      <a class="mini" href="${esc(plannerUrl(key, n, row.info.side))}">🗺 วางแผนแมพตานี้</a>
      <button type="button" class="mini" data-tree-root="${esc(key)}">ดูต้นไม้จากตานี้</button>
      <span class="sp"></span>
      <button type="button" class="mini" data-clear-edit="${esc(key)}">ล้างการแก้</button>
      <button value="cancel" class="mini">ยกเลิก</button>
      <button value="save" class="primary small" data-save-edit="${esc(key)}">บันทึก</button>
    </div></form>`;
  $('#editor').showModal();
  if (catalog) updateLoadoutCosts();
}

$('#editor').addEventListener('input', e => {
  // changing the team money sets every player's money to it
  if (e.target.name === 'credits' && catalog) {
    const v = e.target.value || e.target.placeholder.replace(/[^\d]/g, '');
    document.querySelectorAll('#editor .lo-money').forEach(i => (i.value = v));
  }
  if (e.target.closest('.lo-table') || e.target.name === 'credits') updateLoadoutCosts();
});
$('#editor').addEventListener('change', e => { if (e.target.closest('.lo-table')) updateLoadoutCosts(); });
$('#editor').addEventListener('click', e => {
  if (e.target === $('#editor')) { $('#editor').close(); return; } // click on the backdrop
  const b = e.target.closest('button');
  if (!b) return;
  const f = $('#editor form');
  if (b.dataset.quick) {
    if (b.dataset.quick === 'max') {
      f.credits.value = rules().maxCredits;
      document.querySelectorAll('#editor .lo-money').forEach(i => (i.value = rules().maxCredits));
    } else {
      f.buy.value = b.dataset.quick;
      if (catalog) {
        const money = +(f.credits.value || f.credits.placeholder.replace(/[^\d]/g, ''));
        suggestLoadout(b.dataset.quick, money, allyNames(), catalog, rules(), f.dataset.side).forEach((p, i) => {
          const tr = document.querySelector(`#editor tr[data-row="${esc(i)}"]`);
          if (tr) { tr.querySelector('.lo-w').value = p.weapon; tr.querySelector('.lo-a').value = p.armor; tr.querySelector('.lo-k').checked = false; }
        });
      }
    }
    if (catalog) updateLoadoutCosts();
  } else if (b.dataset.afford) {
    const [wpn, arm] = b.dataset.afford.split('|');
    document.querySelectorAll('#editor tr[data-row]').forEach(tr => { tr.querySelector('.lo-w').value = wpn; tr.querySelector('.lo-a').value = arm; });
    updateLoadoutCosts();
  } else if (b.dataset.loReset !== undefined) {
    const key = f.querySelector('[data-save-edit]').dataset.saveEdit, g = game(state.gameIdx);
    if (g.edits[key]) { delete g.edits[key].loadout; save(); }
    $('#editor').close(); render(); openEditor(key);
  } else if (b.dataset.saveEdit !== undefined) {
    const key = b.dataset.saveEdit, g = game(state.gameIdx);
    const v = { credits: f.credits.value, buy: f.buy.value, enemyCredits: f.enemyCredits.value, enemyBuy: f.enemyBuy.value, note: f.note.value.trim() };
    if (catalog && document.querySelector('#editor .lo-table')) {
      const list = readLoadout();
      const base = +(f.credits.value || f.credits.placeholder.replace(/[^\d]/g, ''));
      const avg = list.reduce((s, p) => s + p.money, 0) / list.length;
      // per-player money changes the team average money of the round
      if (Math.round(avg) !== Math.round(base)) v.credits = Math.round(avg);
      const sugg = loadoutFor('__none__', { type: f.buy.value || f.dataset.autoBuy }, avg, f.dataset.side).list;
      const same = list.every((p, i) => sugg[i] && p.weapon === sugg[i].weapon && p.armor === sugg[i].armor && !p.kept);
      const keepMoney = list.some(p => Math.round(p.money) !== Math.round(avg));
      if (!same || keepMoney || g.edits[key]?.loadout) v.loadout = list.map(p => ({ ...p, money: keepMoney ? p.money : undefined }));
    }
    Object.keys(v).forEach(k => { if (v[k] === '' || v[k] == null) delete v[k]; });
    if (Object.keys(v).length) g.edits[key] = v; else delete g.edits[key];
    if (f.scenario) {
      const n = key.length + 1;
      if (f.scenario.value) g.scenario[n] = f.scenario.value; else delete g.scenario[n];
    }
    save(); render();
  } else if (b.dataset.clearEdit !== undefined) {
    delete game(state.gameIdx).edits[b.dataset.clearEdit];
    save(); $('#editor').close(); render();
  } else if (b.dataset.treeRoot !== undefined) {
    state.treeRoot = b.dataset.treeRoot; view.fitted = false;
    if (state.depth === 'full') { state.depth = 4; $('#depth').value = 4; }
    $('#editor').close(); render(); $('#tree-card').scrollIntoView({ behavior: 'smooth' });
  }
});

// ---------- history ----------
function renderHistory(res) {
  const played = res.rows.filter(r => r.kind === 'played');
  $('#hist-info').textContent = `${played.length} รอบ`;
  $('#hist').innerHTML = played.map((r, i) => `<tr>
    <td>${r.info.n}${r.info.pistol ? ' 🔫' : ''}</td><td>${SIDE[r.info.side]}</td><td>${r.score.us}-${r.score.them}</td>
    <td>${fmt(r.us.credits)}</td><td>${chip(r.buyUs.type)} <small>-${fmt(r.buyUs.spend)}</small></td>
    <td>${chip(r.buyThem.type)} <small>${fmt(r.them.credits)}</small></td>
    <td><button class="res ${r.result}" data-flip="${esc(i)}" title="กดเพื่อสลับผล">${r.result === 'W' ? 'ชนะ' : 'แพ้'}</button></td>
    <td>${fmt(r.usAfter.credits)} <small class="${esc(r.usAfter.income ? 'good' : '')}">(+${fmt(r.usAfter.income)})</small></td>
    <td class="note">${esc(r.note)}</td>
    <td><button class="mini" data-cut="${esc(i)}" title="ลบรอบนี้และรอบหลังจากนี้">ย้อน</button></td></tr>`).reverse().join('')
    || '<tr><td colspan="10" class="empty">ยังไม่มีรอบที่บันทึก</td></tr>';
}

// ---------- plans + settings ----------
function renderPlans() {
  $('#plans').innerHTML = Object.keys(GPLANS).map(k => {
    const [a, b] = k.split('|');
    return `<label class="plan-row"><span>เรา <b>${PLAN_LABEL[a]}</b> vs ศัตรู <b>${PLAN_LABEL[b]}</b></span>
      <textarea data-plan="${esc(k)}" rows="2">${esc(state.plans[k])}</textarea></label>`;
  }).join('');
}

const FIELDS = [
  ['winReward', 'เงินเมื่อชนะ'], ['lossRewards', 'เงินเมื่อแพ้ (ตาที่ 1/2/3+)', 'list'], ['killReward', 'เงินต่อการฆ่า'],
  ['plantReward', 'เงินวางสไปค์'], ['maxCredits', 'เงินสูงสุด'], ['pistolCredits', 'เงินรอบปืนพก'], ['overtimeCredits', 'เงินรอบโอเวอร์ไทม์'],
  ['killsWin', 'ฆ่าเฉลี่ยต่อคน ตาที่ชนะ', 'dec'], ['killsLoss', 'ฆ่าเฉลี่ยต่อคน ตาที่แพ้', 'dec'],
  ['keepWin', 'สัดส่วนคนรอด (เก็บปืน) ตาที่ชนะ', 'dec'], ['keepLoss', 'สัดส่วนคนรอด ตาที่แพ้', 'dec'],
  ['plantWinAtk', 'โอกาสวางสไปค์ ตาบุกที่ชนะ', 'dec'], ['plantLossAtk', 'โอกาสวางสไปค์ ตาบุกที่แพ้', 'dec'],
  ['abilities', 'ค่าสกิลต่อรอบ (ประมาณ)'],
];
function renderSettings() {
  const r = state.rules;
  $('#settings').innerHTML = `<div class="set-grid">${FIELDS.map(([k, label, type]) => {
    if (type === 'list') return `<label>${label}<input data-rule="${esc(k)}" value="${esc(r[k].join('/'))}"></label>`;
    return `<label>${label}<input data-rule="${esc(k)}" type="number" step="${esc(type === 'dec' ? 0.05 : 50)}" value="${esc(r[k])}"></label>`;
  }).join('')}</div>
  <p class="hint">ราคาเต็มชุด (ปืนไรเฟิล + เกราะหนัก + สกิล) = ${fmt(fullCost(rules()))} ${livePrices ? '· ราคาปืน/เกราะจากเกมจริง' : ''}</p>`;
}

// ---------- events ----------
function record(result) {
  const d = state.form, g = game(state.gameIdx);
  const res = replay(rules(), g.rounds, veto().games[state.gameIdx].startSide, { edits: g.edits });
  const i = res.rows.length - 1;
  g.rounds = g.rounds.slice(0, i);
  g.rounds[i] = { result, buy: d.buy, enemyBuy: d.enemyBuy, kills: d.kills === '' ? null : +d.kills, plant: d.plant, note: d.note };
  delete g.scenario[i + 1]; // a real result replaces the planned one
  state.form = { buy: 'auto', enemyBuy: 'auto', kills: '', plant: null, note: '' };
  state.treeRoot = null;
  save(); render();
}

function pickAgent(id) {
  const list = team(state.draftGame)[state.pickTeam];
  if (list.includes(id) || list.length >= TEAM_SIZE) return;
  list.push(id);
  if (list.length === TEAM_SIZE && state.pickTeam === 'ally' && team(state.draftGame).enemy.length < TEAM_SIZE) state.pickTeam = 'enemy';
  save(); render();
}

function resetSeries() { S().choices = []; S().teams = []; S().started = false; state.games = []; state.gameIdx = 0; }

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || b.closest('#editor')) return;
  const g = game(state.gameIdx);
  if (b.dataset.format) { if (b.dataset.format !== S().format) { S().format = b.dataset.format; resetSeries(); } save(); render(); }
  else if (b.dataset.rps) { S().rps = b.dataset.rps === 'random' ? (Math.random() < 0.5 ? 'win' : 'lose') : b.dataset.rps; S().choices = []; save(); render(); }
  else if (b.dataset.winnerTeam) { S().winnerTeam = b.dataset.winnerTeam; S().choices = []; save(); render(); }
  else if (b.dataset.pool) {
    const p = S().pool, id = b.dataset.pool;
    if (p.includes(id)) p.splice(p.indexOf(id), 1); else if (p.length < 7) p.push(id);
    save(); render();
  }
  else if (b.dataset.veto) vetoChoose(b.dataset.veto);
  else if (b.dataset.side) vetoChoose(b.dataset.side);
  else if (b.id === 'veto-undo') {
    const steps = GVETO[S().format];
    let i = (veto().step ? veto().step.index : steps.length) - 1;
    while (i >= 0 && steps[i][1] === 'decider') i--;   // the decider is automatic
    S().choices = S().choices.slice(0, Math.max(0, i));
    save(); render();
  }
  else if (b.id === 'veto-bot') vetoBot();
  else if (b.dataset.draftGame) { state.draftGame = +b.dataset.draftGame; state.pickTeam = 'ally'; render(); }
  else if (b.dataset.agent) pickAgent(b.dataset.agent);
  else if (b.dataset.unpick) { const [t, i] = b.dataset.unpick.split(':'); team(state.draftGame)[t].splice(+i, 1); state.pickTeam = t; save(); render(); }
  else if (b.dataset.teamPick) { state.pickTeam = b.dataset.teamPick; render(); }
  else if (b.dataset.role) { state.role = b.dataset.role; render(); }
  else if (b.id === 'random-enemy') {
    const list = team(state.draftGame).enemy;
    const pool = agents.filter(a => !list.includes(a.id));
    while (list.length < TEAM_SIZE && pool.length) list.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0].id);
    save(); render();
  }
  else if (b.id === 'copy-team') { const prev = team(state.draftGame - 1); S().teams[state.draftGame] = { ally: [...prev.ally], enemy: [...prev.enemy] }; save(); render(); }
  else if (b.id === 'start-plan' || b.id === 'go-plan') { S().started = true; state.editing = false; view.fitted = false; save(); render(); scrollTo({ top: 0 }); }
  else if (b.id === 'edit-draft') { state.editing = true; render(); }
  else if (b.dataset.game) { state.gameIdx = +b.dataset.game; state.treeRoot = null; view.fitted = false; save(); render(); }
  else if (b.dataset.edit !== undefined) openEditor(b.dataset.edit);
  else if (b.dataset.result) record(b.dataset.result);
  else if (b.dataset.flip !== undefined) { const r = g.rounds[+b.dataset.flip]; r.result = r.result === 'W' ? 'L' : 'W'; save(); render(); }
  else if (b.dataset.cut !== undefined) { g.rounds = g.rounds.slice(0, +b.dataset.cut); save(); render(); }
  else if (b.id === 'reset') { g.rounds = []; g.scenario = {}; state.treeRoot = null; save(); render(); }
  else if (b.id === 'rules-reset') { state.rules = { ...GRULES }; state.plans = { ...GPLANS }; save(); renderSettings(); renderPlans(); render(); }
  else if (b.dataset.expand) { if (!g.expanded.includes(b.dataset.expand)) g.expanded.push(b.dataset.expand); save(); render(); }
  else if (b.dataset.collapse) { g.expanded = g.expanded.filter(k => !k.startsWith(b.dataset.collapse)); save(); render(); }
  else if (b.id === 'focus-next') focusNext();
  else if (b.id === 'tree-root-reset') { state.treeRoot = null; view.fitted = false; render(); }
  else if (b.dataset.path) {
    for (const r of b.dataset.path) g.rounds.push({ result: r });
    state.treeRoot = null; view.fitted = false;
    save(); render();
    $('#now').scrollIntoView({ behavior: 'smooth' });
  }
});

document.querySelectorAll('[data-pick]').forEach(el => el.addEventListener('click', e => {
  if (!e.target.closest('button')) { state.pickTeam = el.dataset.pick; render(); }
}));

document.addEventListener('input', e => {
  const t = e.target;
  if (t.closest('#editor')) return;
  if (t.dataset.d) {
    state.form[t.dataset.d] = t.dataset.d === 'plant' ? (t.value === '' ? null : t.value === '1') : t.value;
    if (t.tagName === 'SELECT') render();
  } else if (t.dataset.plan) { state.plans[t.dataset.plan] = t.value; save(); }
  else if (t.dataset.rule) {
    const k = t.dataset.rule;
    if (k === 'lossRewards') { const l = t.value.split('/').map(Number).filter(n => n > 0); if (l.length) state.rules.lossRewards = l; }
    else if (t.value !== '') state.rules[k] = +t.value;
    save();
  }
});
document.addEventListener('change', e => {
  if (e.target.closest('#editor')) return;
  if (e.target.dataset.rule || e.target.dataset.plan) { renderSettings(); render(); }
  else if (e.target.dataset.d === 'note' || e.target.dataset.d === 'kills') render();
});
$('#depth').value = state.depth;
$('#depth').addEventListener('change', e => { state.depth = e.target.value === 'full' ? 'full' : +e.target.value; view.fitted = false; save(); render(); });

// ---------- data ----------
if (G) {
  // other game: maps, roster roles and weapon catalog come from its config
  Promise.all([G.loadMaps(), G.loadCatalog()]).then(([m, cat]) => {
    maps = m;
    catalog = cat;
    agents = G.roles.map(r => ({ id: r.id, name: r.name, icon: r.icon, role: r.th }));
    agentById = new Map(agents.map(x => [x.id, x]));
    $('#ver').textContent = `${G.title} · ปืนไรเฟิล ${fmt(GRULES.rifle)} · เงินสูงสุด ${fmt(GRULES.maxCredits)}`;
    renderSettings(); render();
    const edit = new URLSearchParams(location.search).get('edit');
    if (edit !== null && draftDone()) setTimeout(() => openEditor(edit), 300);
  }).catch(err => { $('#pool').innerHTML = `<p class="hint">โหลดข้อมูลแมพไม่สำเร็จ: ${esc(err.message)}</p>`; });
} else {
  Promise.all([fetch('https://valorant-api.com/v1/weapons').then(r => r.json()), fetch('https://valorant-api.com/v1/gear').then(r => r.json())])
    .then(([w, g]) => {
      const cost = name => w.data.find(x => x.displayName === name)?.shopData?.cost;
      const gear = name => g.data.find(x => x.displayName === name)?.shopData?.cost;
      const p = { rifle: cost('Vandal'), smg: cost('Spectre'), sidearm: cost('Ghost'), heavyArmor: gear('Heavy Armor'), lightArmor: gear('Light Armor') };
      catalog = {
        weapons: w.data.filter(x => x.shopData || x.displayName === 'Classic')
          .map(x => ({ name: x.displayName, cost: x.shopData?.cost || 0, cat: x.shopData?.category || 'Pistols', icon: x.displayIcon, kill: x.killStreamIcon }))
          .sort((a, b) => a.cost - b.cost),
        armor: g.data.map(x => ({ name: x.displayName, cost: x.shopData?.cost || 0, icon: x.displayIcon })).sort((a, b) => a.cost - b.cost),
      };
      if (Object.values(p).every(Boolean)) livePrices = p;
      $('#ver').textContent = livePrices ? `Vandal ${fmt(p.rifle)} · เกราะหนัก ${fmt(p.heavyArmor)}` : 'ราคาค่าเริ่มต้น';
      renderSettings(); if (maps.length) render();
    })
    .catch(() => { $('#ver').textContent = 'ราคาค่าเริ่มต้น (ออฟไลน์)'; });

  Promise.all([fetch('https://valorant-api.com/v1/maps').then(r => r.json()), fetch('https://valorant-api.com/v1/agents?isPlayableCharacter=true').then(r => r.json())])
    .then(([m, a]) => {
      maps = m.data.filter(x => /Sites/.test(x.tacticalDescription || '') && x.displayIcon && x.callouts?.length)
        .sort((x, y) => x.displayName.localeCompare(y.displayName));
      agents = a.data.map(x => ({ id: x.uuid, name: x.displayName, icon: x.displayIcon, role: x.role?.displayName || '' }))
        .sort((x, y) => x.name.localeCompare(y.name));
      agentById = new Map(agents.map(x => [x.id, x]));
      render();
      // deep link: valorant-eco.html?edit=WWL opens the editor of that round (after prices load)
      const edit = new URLSearchParams(location.search).get('edit');
      if (edit !== null && draftDone()) setTimeout(() => openEditor(edit), 600);
    })
    .catch(err => { $('#pool').innerHTML = `<p class="hint">โหลดข้อมูลแมพ/เอเจนต์ไม่สำเร็จ: ${esc(err.message)}</p>`; });
}

renderPlans(); renderSettings();

// ---------- first-visit guide ----------
registerGuide(G ? G.id + '-eco' : 'val-eco', G ? 'วิธีใช้แผนแมตช์ CS2' : 'วิธีใช้แผนแมตช์ Valorant', [
  ['1. ดราฟ', 'เลือก Bo1/Bo3/Bo5 → บันทึกผลเป่ายิ้งฉุบ → แบน/พิกแมพตามลำดับ (ขั้นของศัตรูกดแทนได้ หรือให้บอทเลือก)'],
  ['2. เลือกทีม', G ? 'เลือก 5 บทบาทของทีมเราและศัตรูในแต่ละแมพ แล้วกด "เริ่มวางแผนแมตช์"' : 'เลือกเอเจนต์ 5 ตัวของทีมเราและศัตรูในแต่ละแมพ แล้วกด "เริ่มวางแผนแมตช์"'],
  ['3. บันทึกผลทีละรอบ', 'ระบบบอกเงิน ควรซื้ออะไร ศัตรูน่าจะซื้ออะไร กด "ชนะรอบนี้ / แพ้รอบนี้" หลังจบแต่ละรอบ'],
  ['4. ดูอนาคต', 'ไทม์ไลน์คาดการณ์ถึงจบแมพ แผนผังด้านล่างแสดงทางเลือกชนะ/แพ้ทุกตา ซูมด้วยลูกกลิ้ง ลากเพื่อเลื่อน'],
  ['5. แก้และวางแผน', 'กดการ์ดหรือรอบใดก็ได้เพื่อแก้เงิน ปืนรายคน แผนของตานั้น และกด 🗺 เพื่อวางแผนบนแมพ'],
]);
