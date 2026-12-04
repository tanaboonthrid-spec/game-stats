import { registerGuide } from './guide.js';
import { KINDS, ROUND_TIME, abilityKind, positionAt, pathDuration, isActive, monteCarlo, rng, configureGame } from './valorant-sim.js';
import { vetoState, roundInfo, DEFAULT_RULES, VETO } from './valorant-eco-core.js';

// Game config: Valorant by default; other games (e.g. CS2, see cs2-game.js) set globalThis.GAME before this module runs
const G = globalThis.GAME || null;
if (G) configureGame({ runSpeed: G.runSpeed, unitsPerMeter: G.unitsPerMeter, roundTime: G.roundTime, kinds: G.kinds, durations: G.durations });
const STORE = G?.storageKey || 'vp-eco', NODE_PREFIX = G?.nodePrefix || 'vp-eco-node-g', FREE_PREFIX = G?.freePrefix || 'vp-plan-';
const PLANNER = G?.planner || 'valorant.html', ECO = G?.ecoPage || 'valorant-eco.html';
const GVETO = G?.veto || VETO, GRULES = G?.rules || DEFAULT_RULES;

const API = 'https://valorant-api.com/v1';
const SLOT_KEY = { Ability1: 'Q', Ability2: 'E', Grenade: 'C', Ultimate: 'X' };
const MAX_PER_TEAM = 5;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const uid = () => Math.random().toString(36).slice(2, 9);
const svg = $('#board');

let maps = [], agents = [], agentById = new Map();
let map, k = 0.07, callouts = [];
let plan = { mapId: null, tokens: [], abilities: [] };
// ---------- match mode: opened from a round box in the match tree (valorant-eco.html) ----------
const params = new URLSearchParams(location.search);
const matchNode = params.has('node') ? params.get('node') : null;            // e.g. "WWL" = results path to this round
const matchGame = +params.get('game') || 0;
// The draft of this map: { mapId, ally: [agentIds], enemy: [agentIds] } from valorant-eco.html
const match = (() => {
  if (matchNode === null) return null;
  const saved = JSON.parse(localStorage.getItem(STORE) || '{}');
  const s = saved.series;
  if (!s) return null;
  const weAre = s.rps === 'lose' ? (s.winnerTeam === 'A' ? 'B' : 'A') : s.winnerTeam;
  const g = vetoState(s.format, s.pool || [], s.choices || [], weAre, GVETO).games[matchGame];
  const t = (s.teams || [])[matchGame];
  return g && t ? { mapId: g.mapId, ally: t.ally, enemy: t.enemy } : null;
})();
const matchSide = params.get('side') === 'def' ? 'def' : 'atk';            // our side in this round
const matchRound = +params.get('round') || 1;
const nodeStore = node => `${NODE_PREFIX}${matchGame}-${node}`;
// The drafted series (if any): maps, teams and recorded rounds, used for links and the saved-plans list
function seriesInfo() {
  const saved = JSON.parse(localStorage.getItem(STORE) || '{}');
  const s = saved.series;
  if (!s || !s.rps) return null;
  const weAre = s.rps === 'lose' ? (s.winnerTeam === 'A' ? 'B' : 'A') : s.winnerTeam;
  const v = vetoState(s.format, s.pool || [], s.choices || [], weAre, GVETO);
  if (!v.done || !v.games.length) return null; // draft not finished yet
  return { games: v.games, saved, teams: s.teams || [] };
}
// Round number + our side for a results path like "WWL" on game gi
function roundOf(si, gi, key) {
  const score = { us: [...key].filter(c => c === 'W').length, them: [...key].filter(c => c === 'L').length };
  const info = roundInfo({ ...GRULES, ...(si.saved.rules || {}) }, key.length + 1, score, si.games[gi].startSide);
  return { n: info.n, side: info.side };
}
const plannerLink = (gi, key, si) => { const r = roundOf(si, gi, key); return `${PLANNER}?game=${gi}&node=${encodeURIComponent(key)}&round=${r.n}&side=${r.side}`; };
const storeKey = () => (match ? nodeStore(matchNode) : FREE_PREFIX + map.uuid);
// Plans can come from files or share links made by other people: keep only known fields,
// numbers as numbers, short strings, and images only from https / inline SVG.
function sanitizePlan(raw) {
  const num = (v, d = 0) => (Number.isFinite(+v) ? Math.max(-5000, Math.min(5000, +v)) : d);
  const str = (v, max = 60) => String(v ?? '').slice(0, max);
  const id = v => str(v, 40).replace(/[^\w-]/g, '');
  const pt = q => ({ x: num(q?.x), y: num(q?.y) });
  const img = v => (/^https:\/\/[\w.-]+\/[^\s"'<>()`]*$/.test(v) || /^data:image\/svg\+xml[;,][^"'<>`]*$/.test(v) ? str(v, 4000) : '');
  const team = v => (v === 'enemy' ? 'enemy' : 'ally');
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    mapId: id(r.mapId),
    tokens: (Array.isArray(r.tokens) ? r.tokens : []).slice(0, 10).map(t => ({
      id: id(t.id) || uid(), team: team(t.team), agentId: id(t.agentId), start: pt(t.start),
      path: (Array.isArray(t.path) ? t.path : []).slice(0, 60).map(pt), startTime: num(t.startTime), walk: !!t.walk,
    })),
    abilities: (Array.isArray(r.abilities) ? r.abilities : []).slice(0, 80).map(a => ({
      id: id(a.id) || uid(), team: team(a.team), ownerId: id(a.ownerId), agentId: id(a.agentId), slot: id(a.slot),
      name: str(a.name), icon: img(a.icon), kind: KINDS[a.kind] ? a.kind : 'util',
      x: num(a.x), y: num(a.y), ...(a.x2 !== undefined ? { x2: num(a.x2), y2: num(a.y2) } : {}),
      time: num(a.time), duration: Math.max(0.5, Math.min(60, num(a.duration, 10))),
    })),
  };
}
const hashSeed = str => [...String(str)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

const ui = { tool: 'select', team: 'ally', selected: null, placeAgent: null, pendingAbility: null, wallStart: null,
  time: 0, playing: false, drag: null, sim: null, history: [] };

// ---------- data ----------
async function load() {
  if (G) return loadGame();
  const [m, a, v] = await Promise.all([
    fetch(`${API}/maps`).then(r => r.json()),
    fetch(`${API}/agents?isPlayableCharacter=true`).then(r => r.json()),
    fetch(`${API}/version`).then(r => r.json()),
  ]);
  maps = m.data.filter(x => /Sites/.test(x.tacticalDescription || '') && x.displayIcon && x.callouts?.length)
    .sort((x, y) => x.displayName.localeCompare(y.displayName));
  agents = a.data.map(ag => ({
    id: ag.uuid, name: ag.displayName, icon: ag.displayIcon, role: ag.role?.displayName || '',
    abilities: ag.abilities.filter(x => SLOT_KEY[x.slot]).map(x => ({
      slot: x.slot, key: SLOT_KEY[x.slot], name: x.displayName, icon: x.displayIcon,
      kind: abilityKind(x.description, x.displayName), desc: x.description.replace(/<[^>]*>/g, ''),
    })).sort((x, y) => 'CQEX'.indexOf(x.key) - 'CQEX'.indexOf(y.key)),
  })).sort((x, y) => x.name.localeCompare(y.name));
  agentById = new Map(agents.map(x => [x.id, x]));
  $('#ver').textContent = `เวอร์ชัน ${v.data.version.split('.').slice(0, 2).join('.')}`;
  return afterLoad();
}

// Other game (CS2): maps from its config, the roster roles act as agents and grenades as abilities
async function loadGame() {
  maps = await G.loadMaps();
  agents = G.roles.map(r => ({ id: r.id, name: r.name, icon: r.icon, role: r.th,
    abilities: G.grenades.map(g => ({ slot: g.slot, key: g.key, name: g.name, icon: g.icon, kind: g.kind, desc: g.desc || '' })) }));
  agentById = new Map(agents.map(x => [x.id, x]));
  $('#ver').textContent = `${G.title} · ${maps.length} แมพ`;
  return afterLoad();
}

async function afterLoad() {
  $('#time').max = ROUND_TIME;
  setTime(0);
  $('#map').innerHTML = maps.map((x, i) => `<option value="${esc(i)}">${esc(x.displayName)} (${esc(x.tacticalDescription)})</option>`).join('');
  renderAgents();
  renderFreeBar();
  if (match) {
    const i = Math.max(0, maps.findIndex(m => m.uuid === match.mapId));
    $('#map').value = i;
    $('#map').disabled = true;
    renderMatchBar();
    await selectMap(i);
  } else {
    const want = maps.findIndex(m => m.uuid === params.get('map'));
    await selectMap(want >= 0 ? want : 0);
    if (want >= 0) $('#map').value = want;
  }
}

async function selectMap(i) {
  map = maps[i];
  document.querySelector('.vhero')?.style.setProperty('--hero', `url('${map.splash}')`);
  const ht = $('#hero-title');
  if (ht) ht.innerHTML = `${esc(map.displayName)} <small>${esc(map.tacticalDescription || '')}</small>`;
  if (map.radar) {
    // CS2 radar: 1024 px image, 'scale' game units per radar pixel
    k = 1000 / (1024 * map.radar.scale);
    callouts = [];
    callouts = await G.loadPoints(map);
  } else {
    k = Math.abs(map.xMultiplier) * 1000;
    callouts = map.callouts.map(c => ({
      name: c.regionName, region: c.superRegionName,
      x: (c.location.y * map.xMultiplier + map.xScalarToAdd) * 1000,
      y: (c.location.x * map.yMultiplier + map.yScalarToAdd) * 1000,
    }));
  }
  const saved = localStorage.getItem(storeKey());
  plan = saved ? JSON.parse(saved) : { mapId: map.uuid, tokens: [], abilities: [] };
  if (match && !plan.tokens?.length) plan.tokens = autoTokens(); // new or empty plan: put the drafted agents on the map
  ui.dirty = false;
  const st = $('#save-state');
  if (st) st.textContent = plan.savedAt ? `บันทึกล่าสุด ${new Date(plan.savedAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })}` : 'ยังไม่ได้บันทึก';
  ui.selected = null; ui.sim = null; ui.history = []; setTime(0);
  renderAll();
}

// ---------- helpers ----------
const tokenById = id => plan.tokens.find(t => t.id === id);
const abilityById = id => plan.abilities.find(a => a.id === id);
const nearestCallout = p => callouts.reduce((b, c) => (Math.hypot(c.x - p.x, c.y - p.y) < Math.hypot(b.x - p.x, b.y - p.y) ? c : b), callouts[0]);
const clock = t => { const r = Math.max(0, ROUND_TIME - t); return `${Math.floor(r / 60)}:${String(Math.floor(r % 60)).padStart(2, '0')}`; };
function snapshot() { ui.dirty = true; ui.history.push(JSON.stringify(plan)); if (ui.history.length > 50) ui.history.shift(); ui.sim = null; }
function boardPoint(evt) {
  const pt = svg.createSVGPoint();
  pt.x = evt.clientX; pt.y = evt.clientY;
  const p = pt.matrixTransform(svg.getScreenCTM().inverse());
  return { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 };
}
function hint(text) { $('#hint').textContent = text; }

// Tokens that died in the sample simulation before time t
function deadAt(t) {
  const dead = new Map();
  if (!ui.sim) return dead;
  for (const ev of ui.sim.sample.events) if (ev.t <= t) dead.set(ev.loser.id, ev);
  return dead;
}

// ---------- rendering ----------
function renderAgents() {
  const q = $('#agent-search').value.trim().toLowerCase();
  const pool = match ? agents.filter(a => (match[ui.team] || []).includes(a.id)) : agents;
  $('#agents').innerHTML = pool.filter(a => !q || a.name.toLowerCase().includes(q) || a.role.toLowerCase().includes(q))
    .map(a => `<button data-agent="${esc(a.id)}" title="${esc(a.name)} · ${esc(a.role)}" class="${esc(ui.placeAgent === a.id ? 'on' : '')}"><img src="${esc(a.icon)}" alt="${esc(a.name)}"></button>`).join('');
}

function renderBoard() {
  const t = ui.time;
  // Markers keep a usable on-screen size (~24px+) when the board is shown small, e.g. on phones
  const z = Math.max(1, 640 / (svg.clientWidth || 640));
  const dead = deadAt(t);
  const parts = [`<defs><clipPath id="circ" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath></defs>`,
    `<image class="mapimg" href="${esc(map.displayIcon)}" x="0" y="0" width="1000" height="1000"/>`];
  if ($('#show-callouts').checked) for (const c of callouts) parts.push(`<text class="callout" x="${esc(c.x)}" y="${esc(c.y)}">${esc(c.name)}</text>`);

  // abilities
  for (const ab of plan.abilities) {
    const kind = KINDS[ab.kind] || KINDS.util;
    const active = isActive(ab, t);
    if (ui.playing && !active) continue;
    const cls = `ab ${active ? '' : 'inactive'} ${ui.selected?.id === ab.id ? 'sel' : ''}`;
    let shape;
    if (ab.kind === 'wall' && ab.x2 !== undefined) {
      shape = `<line class="shape" x1="${esc(ab.x)}" y1="${esc(ab.y)}" x2="${esc(ab.x2)}" y2="${esc(ab.y2)}" stroke="${esc(kind.color)}" stroke-width="${esc(9 * z)}" stroke-linecap="round" opacity=".85"/>`;
    } else {
      const r = kind.radius * k;
      const dash = ab.kind === 'flash' || ab.kind === 'recon' ? 'stroke-dasharray="6 5"' : '';
      const fillOp = ab.kind === 'smoke' ? 0.75 : 0.25;
      shape = `<circle class="shape" cx="${esc(ab.x)}" cy="${esc(ab.y)}" r="${esc(r)}" fill="${esc(kind.color)}" fill-opacity="${esc(fillOp)}" stroke="${esc(kind.color)}" stroke-width="2" ${dash}/>`;
    }
    parts.push(`<g class="${esc(cls)}" data-ab="${esc(ab.id)}">${shape}<image href="${esc(ab.icon)}" x="${esc(ab.x - 11 * z)}" y="${esc(ab.y - 11 * z)}" width="${esc(22 * z)}" height="${esc(22 * z)}"/></g>`);
  }

  // paths
  for (const tk of plan.tokens) {
    if (!tk.path?.length) continue;
    const pts = [tk.start, ...tk.path].map(p => `${p.x},${p.y}`).join(' ');
    parts.push(`<polyline class="path ${tk.team}" data-path="${esc(tk.id)}" points="${esc(pts)}"/>`);
    const end = tk.path[tk.path.length - 1];
    parts.push(`<circle cx="${esc(end.x)}" cy="${esc(end.y)}" r="${esc(5 * z)}" fill="${esc(tk.team === 'ally' ? '#2fd3a6' : '#ff4655')}"/>`);
  }

  // kill markers from the sample simulation
  if (ui.sim) for (const ev of dead.values()) {
    parts.push(`<line class="fight" x1="${esc(ev.at.x - 9)}" y1="${esc(ev.at.y - 9)}" x2="${esc(ev.at.x + 9)}" y2="${esc(ev.at.y + 9)}"/><line class="fight" x1="${esc(ev.at.x + 9)}" y1="${esc(ev.at.y - 9)}" x2="${esc(ev.at.x - 9)}" y2="${esc(ev.at.y + 9)}"/>`);
  }

  // tokens at time t
  for (const tk of plan.tokens) {
    if (dead.has(tk.id)) continue;
    const p = positionAt(tk, t, k);
    const ag = agentById.get(tk.agentId);
    const sel = ui.selected?.id === tk.id ? 'sel' : '';
    parts.push(`<g class="token ${tk.team} ${sel}" data-token="${esc(tk.id)}">
      <circle class="ring" cx="${esc(p.x)}" cy="${esc(p.y)}" r="${esc(17 * z)}" fill="#0b1020" stroke-width="${esc(3 * z)}"/>
      <image href="${esc(ag?.icon)}" x="${esc(p.x - 15 * z)}" y="${esc(p.y - 15 * z)}" width="${esc(30 * z)}" height="${esc(30 * z)}" clip-path="url(#circ)"/></g>`);
  }
  if (ui.wallStart) parts.push(`<circle cx="${esc(ui.wallStart.x)}" cy="${esc(ui.wallStart.y)}" r="${esc(6 * z)}" fill="#7fd1ff"/>`);
  svg.innerHTML = parts.join('');
}

function renderAbilities() {
  const tk = ui.selected?.type === 'token' ? tokenById(ui.selected.id) : null;
  const ag = tk && agentById.get(tk.agentId);
  if (!ag) { $('#abilities').innerHTML = '<p class="hint">เลือกเอเจนต์บนแมพก่อน</p>'; return; }
  $('#abilities').innerHTML = `<p class="hint">${esc(ag.name)} · ${esc(ag.role)} — กดสกิลแล้วคลิกบนแมพ (วางที่เวลา ${clock(ui.time)})</p>` +
    ag.abilities.map(a => `<button data-ability="${esc(a.slot)}" class="${esc(ui.pendingAbility === a.slot ? 'on' : '')}" title="${esc(a.desc)}">
      <img src="${esc(a.icon || '')}" alt=""><span><b>${a.key}</b> ${esc(a.name)}<small>${KINDS[a.kind].label}</small></span></button>`).join('');
}

function renderProps() {
  const el = $('#props');
  const sel = ui.selected;
  if (!sel) { el.innerHTML = '<p class="hint">คลิกตัวละครหรือสกิลบนแมพเพื่อตั้งเวลา</p>'; return; }
  if (sel.type === 'token') {
    const tk = tokenById(sel.id); if (!tk) return;
    const ag = agentById.get(tk.agentId);
    const dur = pathDuration(tk, k);
    const death = ui.sim?.deathRate.get(tk.id);
    el.innerHTML = `<p><b>${esc(ag?.name)}</b> · ${tk.team === 'ally' ? 'ทีมเรา' : 'ศัตรู'}</p>
      <label>เริ่มเดินที่วินาที <input type="number" data-prop="startTime" value="${esc(tk.startTime || 0)}" min="0" max="100" step="0.5"></label>
      <label class="inline"><input type="checkbox" data-prop="walk" ${tk.walk ? 'checked' : ''}> เดินเงียบ (Shift)</label>
      <p class="hint">เส้นทาง ${tk.path?.length || 0} จุด · ใช้เวลา ${dur.toFixed(1)} วิ · ถึงที่หมาย ${clock((tk.startTime || 0) + dur)}
        · จุดปัจจุบัน: ${esc(nearestCallout(positionAt(tk, ui.time, k))?.name)}</p>
      ${death !== undefined ? `<p class="hint">ตายใน ${(death * 100).toFixed(0)}% ของรอบจำลอง</p>` : ''}
      <button data-act="clear-path">ลบเส้นทาง</button> <button data-act="delete">ลบตัวนี้</button>`;
  } else {
    const ab = abilityById(sel.id); if (!ab) return;
    el.innerHTML = `<p><b>${esc(ab.name)}</b> · ${esc(agentById.get(ab.agentId)?.name)}</p>
      <label>ประเภท <select data-prop="kind">${Object.entries(KINDS).map(([kk, v]) => `<option value="${esc(kk)}" ${kk === ab.kind ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
      <label>ใช้ที่วินาที <input type="number" data-prop="time" value="${esc(ab.time)}" min="0" max="100" step="0.5"></label>
      <label>อยู่นาน (วิ) <input type="number" data-prop="duration" value="${esc(ab.duration)}" min="0.5" max="60" step="0.5"></label>
      <p class="hint">ใช้ตอนเวลาเหลือ ${clock(ab.time)} หมดตอน ${clock(ab.time + ab.duration)}</p>
      <button data-act="delete">ลบสกิลนี้</button>`;
  }
}

function renderSim() {
  const s = ui.sim;
  if (!s) { $('#sim-result').innerHTML = '<p class="hint">กด "จำลองการปะทะ" เพื่อทดสอบแผน</p>'; $('#sim-log').innerHTML = ''; return; }
  $('#sim-result').innerHTML = `<div class="result-big">ชนะ ${(s.winRate * 100).toFixed(0)}%</div>
    <p class="hint">จาก ${s.runs} รอบ · เหลือรอดเฉลี่ย ทีมเรา ${s.avgAllyLeft.toFixed(1)} / ศัตรู ${s.avgEnemyLeft.toFixed(1)}
    ${s.firstFightTime !== null ? `· ปะทะแรกบ่อยสุดตอน ${clock(s.firstFightTime)}` : '· ไม่มีการปะทะ (หมดเวลา = ฝั่งรับชนะ)'}</p>
    <p class="hint">กด ▶ เพื่อดูรอบตัวอย่าง (กากบาท = จุดที่มีคนตาย)</p>`;
  const name = tk => esc(agentById.get(tk.agentId)?.name);
  $('#sim-log').innerHTML = s.sample.events.map(ev => `<div class="${esc(ev.winner.team === 'ally' ? 'win' : 'loss')}">
    ${clock(ev.t)} ${name(ev.winner)} ฆ่า ${name(ev.loser)} ที่ ${esc(nearestCallout(ev.at)?.name)}
    (โอกาสฝั่งเรา ${(ev.p * 100).toFixed(0)}%${ev.reasons.length ? ' · ' + ev.reasons.join(', ') : ''})</div>`).join('') +
    `<div>${s.sample.winner === 'ally' ? 'รอบตัวอย่าง: ทีมเราชนะ' : 'รอบตัวอย่าง: ศัตรูชนะ'}</div>`;
}

let lastSaved = null;
function persist(force = false) {
  if (!map || (!force && !ui.dirty)) return;
  localStorage.setItem(storeKey(), JSON.stringify({ ...plan, savedAt: Date.now() }));
  lastSaved = new Date();
  const el = $('#save-state');
  if (el) el.textContent = `บันทึกอัตโนมัติแล้ว ✓ ${lastSaved.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
}
function renderAll() {
  persist();
  document.querySelectorAll('#tools [data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === ui.tool));
  document.querySelectorAll('.team-switch button').forEach(b => b.classList.toggle('on', b.dataset.team === ui.team));
  renderAgents(); renderBoard(); renderAbilities(); renderProps(); renderSim();
  const tips = {
    select: ui.placeAgent ? 'คลิกบนแมพเพื่อวางเอเจนต์' : 'กดรูปเอเจนต์ทางซ้ายเพื่อวาง · ลากตัวละคร/สกิลเพื่อย้าย · คลิกเพื่อเลือก',
    path: 'เลือกตัวละคร แล้วคลิกบนแมพทีละจุดเพื่อวาดเส้นทางเดิน',
    ability: ui.wallStart ? 'คลิกจุดปลายกำแพง' : 'เลือกตัวละคร > เลือกสกิลทางขวา > คลิกบนแมพ',
    erase: 'คลิกตัวละคร สกิล หรือเส้นทางเพื่อลบ',
  };
  hint(tips[ui.tool]);
}

function setTime(t) {
  ui.time = Math.max(0, Math.min(ROUND_TIME, t));
  $('#time').value = ui.time;
  $('#clock').textContent = clock(ui.time);
}

// ---------- interaction ----------
function placeToken(p) {
  if (plan.tokens.filter(t => t.team === ui.team).length >= MAX_PER_TEAM) { hint('ทีมละไม่เกิน 5 คน'); return; }
  snapshot();
  const tk = { id: uid(), team: ui.team, agentId: ui.placeAgent, start: p, path: [], startTime: 0, walk: false };
  plan.tokens.push(tk);
  ui.selected = { type: 'token', id: tk.id };
  ui.placeAgent = null;
}

function placeAbility(p) {
  const tk = tokenById(ui.selected?.id);
  const ab = agentById.get(tk?.agentId)?.abilities.find(a => a.slot === ui.pendingAbility);
  if (!ab) return;
  if (ab.kind === 'wall' && !ui.wallStart) { ui.wallStart = p; return; }
  snapshot();
  const item = { id: uid(), team: tk.team, ownerId: tk.id, agentId: tk.agentId, slot: ab.slot, name: ab.name, icon: ab.icon,
    kind: ab.kind, time: ui.time, duration: KINDS[ab.kind].duration, ...(ui.wallStart ? { ...ui.wallStart, x2: p.x, y2: p.y } : p) };
  plan.abilities.push(item);
  ui.wallStart = null;
}

svg.addEventListener('pointerdown', e => {
  const p = boardPoint(e);
  const tokEl = e.target.closest('[data-token]'), abEl = e.target.closest('[data-ab]'), pathEl = e.target.closest('[data-path]');
  if (ui.tool === 'erase') {
    snapshot();
    if (tokEl) { const id = tokEl.dataset.token; plan.tokens = plan.tokens.filter(t => t.id !== id); plan.abilities = plan.abilities.filter(a => a.ownerId !== id); }
    else if (abEl) plan.abilities = plan.abilities.filter(a => a.id !== abEl.dataset.ab);
    else if (pathEl) tokenById(pathEl.dataset.path).path = [];
    else ui.history.pop();
    ui.selected = null; renderAll(); return;
  }
  if (ui.tool === 'select' && ui.placeAgent) { placeToken(p); renderAll(); return; }
  if (tokEl && !(ui.tool === 'ability' && ui.pendingAbility)) {
    ui.selected = { type: 'token', id: tokEl.dataset.token };
    if (ui.tool === 'select') { snapshot(); ui.drag = { kind: 'token', id: ui.selected.id, from: p }; svg.setPointerCapture(e.pointerId); }
    renderAll(); return;
  }
  if (ui.tool === 'path') {
    const tk = tokenById(ui.selected?.id);
    if (!tk) { hint('เลือกตัวละครก่อนวาดเส้นทาง'); return; }
    snapshot(); tk.path.push(p); renderAll(); return;
  }
  if (ui.tool === 'ability' && ui.pendingAbility) { placeAbility(p); renderAll(); return; }
  if (abEl) {
    ui.selected = { type: 'ability', id: abEl.dataset.ab };
    if (ui.tool === 'select') { snapshot(); ui.drag = { kind: 'ability', id: ui.selected.id, from: p }; svg.setPointerCapture(e.pointerId); }
    renderAll(); return;
  }
  ui.selected = null; renderAll();
});

svg.addEventListener('pointermove', e => {
  if (!ui.drag) return;
  const p = boardPoint(e);
  const dx = p.x - ui.drag.from.x, dy = p.y - ui.drag.from.y;
  ui.drag.from = p;
  if (ui.drag.kind === 'token') {
    const tk = tokenById(ui.drag.id);
    tk.start = { x: tk.start.x + dx, y: tk.start.y + dy };
  } else {
    const ab = abilityById(ui.drag.id);
    ab.x += dx; ab.y += dy;
    if (ab.x2 !== undefined) { ab.x2 += dx; ab.y2 += dy; }
  }
  renderBoard();
});
svg.addEventListener('pointerup', () => { if (ui.drag) { ui.drag = null; renderAll(); } });

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tool) { ui.tool = b.dataset.tool; ui.wallStart = null; if (b.dataset.tool !== 'ability') ui.pendingAbility = null; }
  else if (b.dataset.team) ui.team = b.dataset.team;
  else if (b.dataset.agent) { ui.placeAgent = ui.placeAgent === b.dataset.agent ? null : b.dataset.agent; ui.tool = 'select'; }
  else if (b.dataset.ability) { ui.pendingAbility = b.dataset.ability; ui.tool = 'ability'; ui.wallStart = null; }
  else if (b.dataset.act === 'delete') {
    snapshot();
    const id = ui.selected?.id;
    plan.tokens = plan.tokens.filter(t => t.id !== id);
    plan.abilities = plan.abilities.filter(a => a.id !== id && a.ownerId !== id);
    ui.selected = null;
  } else if (b.dataset.act === 'clear-path') { snapshot(); tokenById(ui.selected.id).path = []; }
  else return;
  renderAll();
});

$('#props').addEventListener('change', e => {
  const prop = e.target.dataset.prop;
  if (!prop || !ui.selected) return;
  snapshot();
  const obj = ui.selected.type === 'token' ? tokenById(ui.selected.id) : abilityById(ui.selected.id);
  obj[prop] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'number' ? parseFloat(e.target.value) || 0 : e.target.value;
  renderAll();
});

$('#map').addEventListener('change', e => selectMap(+e.target.value));
$('#show-callouts').addEventListener('change', renderBoard);
$('#agent-search').addEventListener('input', renderAgents);
$('#time').addEventListener('input', e => { setTime(+e.target.value); renderBoard(); renderProps(); });

$('#undo').onclick = () => { const s = ui.history.pop(); if (s) { plan = JSON.parse(s); ui.selected = null; renderAll(); } };
$('#clear').onclick = () => { snapshot(); plan.tokens = []; plan.abilities = []; ui.selected = null; renderAll(); };
function saveNow() {
  persist(true);
  hint(match ? `บันทึกแผนของแมพ ${matchGame + 1} ตา ${matchRound} แล้ว — เปิดดูได้จาก "📂 แผนที่บันทึกไว้" หรือปุ่ม 🗺 ในแผนผังแมตช์` : `บันทึกแผนของแมพ ${map.displayName} แล้ว — เปิดดูได้จาก "📂 แผนที่บันทึกไว้"`);
  const b = $('#save-main'); b.textContent = '✓ บันทึกแล้ว'; setTimeout(() => (b.textContent = '💾 บันทึก'), 1500);
}
$('#save').onclick = saveNow;
$('#save-main').onclick = saveNow;
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveNow(); } });
$('#board-full').onclick = () => {
  const el = document.querySelector('.board-wrap');
  if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen?.();
};
document.addEventListener('fullscreenchange', () => { $('#board-full').textContent = document.fullscreenElement ? '✕ ออกเต็มจอ' : '⛶ แมพเต็มจอ'; setTimeout(renderBoard, 50); });

// ---------- saved plans library ----------
const NAMED = G?.namedKey || 'vp-named-plans';
const named = () => JSON.parse(localStorage.getItem(NAMED) || '[]');
function openLibrary() {
  const si = seriesInfo();
  const mapName = id => maps.find(m => m.uuid === id)?.displayName || '?';
  const when = p => (p?.savedAt ? new Date(p.savedAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : '');
  const pathTxt = key => (key ? [...key].map(c => (c === 'W' ? 'ชนะ' : 'แพ้')).join('→') : 'เริ่มแมพ');
  let matchHtml = '<p class="hint">ยังไม่ได้ดราฟแมตช์ — <a href="${esc(ECO)}">ไปดราฟ</a> แล้วกดปุ่ม 🗺 ในแผนผังเพื่อวางแผนแต่ละตา</p>';
  if (si) {
    matchHtml = si.games.map((g, gi) => {
      const prefix = `${NODE_PREFIX}${gi}-`;
      const keys = Object.keys(localStorage).filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length))
        .sort((a, b) => a.length - b.length || a.localeCompare(b));
      const rounds = si.saved.games?.[gi]?.rounds || [];
      const nextKey = rounds.map(r => r.result).join('');
      const items = keys.map(k => {
        const p = JSON.parse(localStorage.getItem(prefix + k) || '{}');
        const r = roundOf(si, gi, k);
        const cur = match && gi === matchGame && k === matchNode;
        return `<li class="${esc(cur ? 'cur' : '')}"><a href="${esc(plannerLink(gi, k, si))}"><b>ตา ${r.n}</b> · ${r.side === 'atk' ? 'บุก' : 'รับ'} · ${pathTxt(k)}</a>
          <small>${p.abilities?.length || 0} สกิล · ${p.tokens?.filter(t => t.path?.length).length || 0} เส้นทาง · ${when(p)}</small>
          <button class="mini" data-del="${esc(prefix + k)}" title="ลบแผนนี้">ลบ</button></li>`;
      }).join('');
      return `<div class="lib-game"><h4>แมพ ${gi + 1}: ${esc(mapName(g.mapId))}
          <a class="mini" href="${esc(plannerLink(gi, nextKey, si))}">เปิดแผนรอบถัดไป (ตา ${roundOf(si, gi, nextKey).n})</a></h4>
        ${items ? `<ul class="lib-list">${items}</ul>` : '<p class="hint">ยังไม่มีแผนของแมพนี้</p>'}</div>`;
    }).join('');
  }
  const nm = named();
  const free = maps.filter(m => localStorage.getItem(FREE_PREFIX + m.uuid)).map(m => {
    const p = JSON.parse(localStorage.getItem(FREE_PREFIX + m.uuid));
    return `<li><a href="${PLANNER}?map=${m.uuid}"><b>${esc(m.displayName)}</b></a><small>${p.tokens?.length || 0} ตัว · ${p.abilities?.length || 0} สกิล · ${when(p)}</small>
      <button class="mini" data-del="${FREE_PREFIX}${m.uuid}">ลบ</button></li>`;
  }).join('');
  $('#library').innerHTML = `<div class="lib">
    <div class="lib-head"><h3>📂 แผนที่บันทึกไว้</h3><button class="mini" data-close>✕ ปิด</button></div>
    <section><h3>บันทึกแผนนี้เป็นชื่อ</h3>
      <div class="lib-save"><input id="save-name" placeholder="เช่น ${esc(map?.displayName || '')} A split เร็ว"><button class="savebtn" id="save-named">💾 บันทึกเป็นชื่อนี้</button></div></section>
    <section><h3>แผนของแมตช์ (แยกตามตา)</h3>${matchHtml}</section>
    <section><h3>แผนที่ตั้งชื่อไว้</h3>${nm.length ? `<ul class="lib-list">${nm.map((p, i) => `<li><button class="linkbtn" data-load-named="${esc(i)}"><b>${esc(p.name)}</b> · ${esc(mapName(p.mapId))}</button>
      <small>${p.plan.abilities?.length || 0} สกิล · ${when(p)}</small><button class="mini" data-del-named="${esc(i)}">ลบ</button></li>`).join('')}</ul>` : '<p class="hint">ยังไม่มี</p>'}</section>
    <section><h3>แผนโหมดอิสระ (แยกตามแมพ)</h3>${free ? `<ul class="lib-list">${free}</ul>` : '<p class="hint">ยังไม่มี</p>'}</section>
  </div>`;
  $('#library').showModal();
}
$('#open-library').onclick = openLibrary;
$('#library').addEventListener('click', async e => {
  if (e.target === $('#library')) { $('#library').close(); return; }
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.close !== undefined) $('#library').close();
  else if (b.dataset.del) { localStorage.removeItem(b.dataset.del); openLibrary(); }
  else if (b.dataset.delNamed !== undefined) { const l = named(); l.splice(+b.dataset.delNamed, 1); localStorage.setItem(NAMED, JSON.stringify(l)); openLibrary(); }
  else if (b.id === 'save-named') {
    const name = $('#save-name').value.trim() || `${map.displayName} ${new Date().toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })}`;
    const l = named(); l.unshift({ name, mapId: map.uuid, plan, savedAt: Date.now() });
    localStorage.setItem(NAMED, JSON.stringify(l)); openLibrary();
  } else if (b.dataset.loadNamed !== undefined) {
    const p = named()[+b.dataset.loadNamed];
    if (p.mapId !== map.uuid) {
      if (match) { hint('แผนนี้เป็นของแมพอื่น — ใช้ได้เฉพาะแผนของแมพเดียวกันในโหมดแมตช์'); $('#library').close(); return; }
      const i = maps.findIndex(m => m.uuid === p.mapId); $('#map').value = i; await selectMap(i);
    }
    snapshot(); plan = JSON.parse(JSON.stringify(p.plan)); ui.selected = null; renderAll();
    $('#library').close(); hint(`โหลดแผน "${p.name}" แล้ว`);
  }
});
$('#export').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(plan, null, 1)], { type: 'application/json' }));
  a.download = `plan-${map.displayName}.json`;
  a.click();
};
$('#import').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const p = sanitizePlan(JSON.parse(await f.text()));
    const i = maps.findIndex(m => m.uuid === p.mapId);
    if (i >= 0) { $('#map').value = i; await selectMap(i); }
    snapshot(); plan = p; renderAll();
  } catch { hint('ไฟล์แผนไม่ถูกต้อง'); }
  e.target.value = '';
});

// Bot: place 5 defenders on site callouts with random agents
const newToken = (team, agentId, start) => ({ id: uid(), team, agentId, start, path: [], startTime: 0, walk: false });

// Attackers start grouped at the attacker spawn
function attackerSpots(n) {
  const sp = callouts.find(c => c.name === 'Spawn' && c.region === 'Attacker Side') || callouts[0];
  return Array.from({ length: n }, (_, i) => ({ x: sp.x + Math.cos(i / n * 2 * Math.PI) * 28, y: sp.y + Math.sin(i / n * 2 * Math.PI) * 28 }));
}

// Defenders spread over the sites (+ mid)
function defenderSpots(n, r) {
  const sites = [...new Set(callouts.map(c => c.region))].filter(x => /^[ABC]$/.test(x));
  const hasMid = callouts.some(c => c.region === 'Mid');
  const order = sites.length >= 3 ? [...sites, hasMid ? 'Mid' : sites[0], sites[0]] : [sites[0], sites[0], hasMid ? 'Mid' : sites[1], sites[1], sites[1]];
  return order.slice(0, n).map(region => {
    const spots = callouts.filter(c => c.region === region && c.name !== 'Spawn');
    const spot = (spots.length ? spots : callouts)[Math.floor(r() * (spots.length || callouts.length))];
    return { x: spot.x + (r() - 0.5) * 20, y: spot.y + (r() - 0.5) * 20 };
  });
}

function placeTeam(team, agentIds, side, r) {
  const spots = side === 'atk' ? attackerSpots(agentIds.length) : defenderSpots(agentIds.length, r);
  return agentIds.map((id, i) => newToken(team, id, spots[i]));
}

// Starting positions for a match round, taken from the draft
function autoTokens() {
  const r = rng(hashSeed(matchNode + map.uuid));
  const enemySide = matchSide === 'atk' ? 'def' : 'atk';
  return [...placeTeam('ally', match.ally || [], matchSide, r), ...placeTeam('enemy', match.enemy || [], enemySide, r)];
}

$('#bot-place').onclick = () => {
  snapshot();
  const r = rng(Date.now());
  plan.tokens = plan.tokens.filter(t => t.team !== 'enemy');
  plan.abilities = plan.abilities.filter(a => a.team !== 'enemy');
  let ids;
  if (match) ids = match.enemy || [];
  else {
    const used = new Set(plan.tokens.map(t => t.agentId));
    const pool = agents.filter(a => !used.has(a.id));
    ids = Array.from({ length: MAX_PER_TEAM }, () => pool.splice(Math.floor(r() * pool.length), 1)[0].id);
  }
  const enemySide = match && matchSide === 'def' ? 'atk' : 'def';
  plan.tokens.push(...placeTeam('enemy', ids, enemySide, r));
  renderAll();
  hint(enemySide === 'def' ? 'บอทวางฝั่งรับตามไซต์แล้ว (ถือมุมอยู่กับที่) ลากย้ายได้' : 'บอทวางฝั่งบุกที่จุดเกิดแล้ว วาดเส้นทางให้บอทได้');
};

$('#reset-draft')?.addEventListener('click', () => { snapshot(); plan = { mapId: map.uuid, tokens: autoTokens(), abilities: [] }; ui.selected = null; renderAll(); });
$('#copy-prev')?.addEventListener('click', () => {
  const prev = localStorage.getItem(nodeStore(matchNode.slice(0, -1)));
  if (!prev) { hint('ตาก่อนหน้ายังไม่มีแผน'); return; }
  snapshot(); plan = JSON.parse(prev); ui.selected = null; renderAll(); hint('คัดลอกแผนจากตาก่อนหน้าแล้ว');
});

// Bar text when the planner is opened on its own (not from a round of the match)
function renderFreeBar() {
  if (match) return;
  const si = seriesInfo();
  const info = $('#match-bar .info');
  if (matchNode !== null) {
    info.innerHTML = '<b class="bad">ไม่พบข้อมูลดราฟของแมพนี้</b> — กลับไปดราฟให้ครบ แล้วกดปุ่ม 🗺 ในแผนผังอีกครั้ง';
    return;
  }
  if (!si) { info.innerHTML = '<b>โหมดอิสระ</b> · ยังไม่ได้ดราฟ — <a href="${esc(ECO)}">ไปดราฟทีม</a> เพื่อให้ใส่ตัวละครจากดราฟอัตโนมัติ'; return; }
  const g = Math.min(si.saved.gameIdx || 0, si.games.length - 1);
  const key = (si.saved.games?.[g]?.rounds || []).map(r => r.result).join('');
  info.innerHTML = `<b>โหมดอิสระ</b> (ไม่ผูกกับรอบ) · <a href="${esc(plannerLink(g, key, si))}">เปิดแผนรอบถัดไปของแมตช์ (แมพ ${g + 1} ตา ${roundOf(si, g, key).n}) →</a>`;
}

function renderMatchBar() {
  const bar = $('#match-bar');
  if (!bar) return;
  bar.querySelector('.back').href = `${ECO}?game=${matchGame}`;
  $('#reset-draft').hidden = false;
  const pills = matchNode ? [...matchNode].map(c => `<i class="pill ${c}">${c === 'W' ? 'ชนะ' : 'แพ้'}</i>`).join('') : '<i class="pill s">เริ่มแมพ</i>';
  bar.querySelector('.info').innerHTML = `<span class="chipx">แมพ ${matchGame + 1}</span><span class="chipx big">ตาที่ ${matchRound}</span>
    <span class="chipx side ${matchSide}">${matchSide === 'atk' ? '⚔ ฝั่งบุก' : '🛡 ฝั่งรับ'}</span><span class="path">${pills}</span>`;
  $('#copy-prev').hidden = !matchNode;
  document.querySelector('.team-switch [data-team=ally]').textContent = `ทีมเรา (${matchSide === 'atk' ? 'บุก' : 'รับ'})`;
  document.querySelector('.team-switch [data-team=enemy]').textContent = `ศัตรู (${matchSide === 'atk' ? 'รับ' : 'บุก'})`;
}

$('#simulate').onclick = () => {
  const allies = plan.tokens.filter(t => t.team === 'ally').length, enemies = plan.tokens.filter(t => t.team === 'enemy').length;
  if (!allies || !enemies) { hint('ต้องมีทั้งทีมเราและศัตรูอย่างน้อยฝั่งละ 1 คน'); return; }
  ui.sim = monteCarlo(plan, { k, sight: +$('#sight').value || 20, defender: match && matchSide === 'def' ? 'ally' : 'enemy' }, 200);
  setTime(0); renderAll();
};

// ---------- playback ----------
let last = 0;
function tick(ts) {
  if (!ui.playing) return;
  const dt = last ? (ts - last) / 1000 : 0;
  last = ts;
  setTime(ui.time + dt * +$('#speed').value);
  renderBoard();
  if (ui.time >= ROUND_TIME) { togglePlay(false); return; }
  requestAnimationFrame(tick);
}
function togglePlay(on = !ui.playing) {
  ui.playing = on;
  $('#play').textContent = on ? '⏸' : '▶';
  if (on) { if (ui.time >= ROUND_TIME) setTime(0); last = 0; requestAnimationFrame(tick); } else renderAll();
}
$('#play').onclick = () => togglePlay();

document.addEventListener('keydown', e => {
  if (e.target.matches('input, select')) return;
  if (e.ctrlKey && e.key.toLowerCase() === 'z') { $('#undo').click(); e.preventDefault(); return; }
  const tools = { v: 'select', p: 'path', a: 'ability', e: 'erase' };
  if (tools[e.key.toLowerCase()]) { ui.tool = tools[e.key.toLowerCase()]; renderAll(); }
  else if (e.key === ' ') { togglePlay(); e.preventDefault(); }
  else if (e.key === 'Delete' && ui.selected) { const b = document.createElement('button'); b.dataset.act = 'delete'; document.body.append(b); b.click(); b.remove(); }
  else if (e.key === 'Escape') { ui.placeAgent = null; ui.pendingAbility = null; ui.wallStart = null; renderAll(); }
});

let resizeTimer;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => map && renderBoard(), 150); });

// ?library opens the saved-plans list right away (link from other pages)
const openLibOnLoad = params.has('library');
// ---------- share a plan as a link ----------
// The plan is compressed into the part after '#', which browsers never send to the server.
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function pack(obj) {
  const stream = new Blob([JSON.stringify(obj)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return b64url(new Uint8Array(await new Response(stream).arrayBuffer()));
}
async function unpack(str) {
  const stream = new Blob([unb64url(str)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return JSON.parse(await new Response(stream).text());
}
$('#share-plan').onclick = async () => {
  try {
    const data = await pack({ v: 1, game: G?.id || 'val', mapId: map.uuid, plan: { tokens: plan.tokens, abilities: plan.abilities } });
    const url = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}${PLANNER}?map=${encodeURIComponent(map.uuid)}#p=${data}`;
    const copied = await navigator.clipboard.writeText(url).then(() => true, () => false);
    $('#hint').innerHTML = `${copied ? '✓ คัดลอกลิงก์แชร์แล้ว ส่งให้เพื่อนร่วมทีมได้เลย' : 'คัดลอกลิงก์นี้ส่งให้ทีม'}:
      <input class="share-url" readonly value="${esc(url)}" onfocus="this.select()">`;
  } catch (e) { hint('สร้างลิงก์ไม่สำเร็จ: ' + e.message); }
};
async function openSharedPlan() {
  const m = /#p=([\w-]+)/.exec(location.hash);
  if (!m) return;
  try {
    const data = await unpack(m[1]);
    if ((data.game || 'val') !== (G?.id || 'val')) { hint('ลิงก์นี้เป็นแผนของเกมอื่น'); return; }
    const p = sanitizePlan({ ...data.plan, mapId: data.mapId });
    const i = maps.findIndex(x => x.uuid === p.mapId);
    if (i < 0) { hint('ไม่พบแมพของแผนนี้'); return; }
    if (!match) { $('#map').value = i; await selectMap(i); }
    snapshot(); plan = { ...p, mapId: map.uuid }; ui.dirty = false; ui.selected = null; renderAll();
    hint('เปิดแผนจากลิงก์แชร์แล้ว — แก้ไขแล้วระบบจะบันทึกให้ หรือกด "บันทึก" / "📂 บันทึกเป็นชื่อ" เพื่อเก็บไว้');
  } catch { hint('ลิงก์แชร์ไม่ถูกต้องหรือไม่สมบูรณ์'); }
}

load().then(async () => { await openSharedPlan(); if (openLibOnLoad) openLibrary(); }).catch(err => hint('โหลดข้อมูลไม่สำเร็จ: ' + err.message));

// ---------- first-visit guide ----------
registerGuide(G ? G.id + '-planner' : 'val-planner', 'วิธีใช้หน้าวางแผนแมพ', [
  ['วางตัวละคร', 'เลือกฝั่ง (ทีมเรา/ศัตรู) แล้วกดรูปทางซ้าย จากนั้นคลิกบนแมพ ลากเพื่อย้ายได้ (ถ้าเปิดจากแผนแมตช์ ระบบวางให้อัตโนมัติ)'],
  ['วาดเส้นทาง', 'เลือกตัวละคร → เครื่องมือ "เส้นทาง" → คลิกบนแมพทีละจุด ตั้งเวลาเริ่มเดินได้ทางขวา'],
  ['วางสกิล/ระเบิด', 'เลือกตัวละคร → กดสกิลทางขวา → คลิกบนแมพ (กำแพงคลิก 2 จุด) ระบบจะใช้เวลาปัจจุบันบนไทม์ไลน์'],
  ['ดูแผนเคลื่อนที่', 'กด ▶ เพื่อเล่นตามเวลาจริง หรือ "จำลองการปะทะ 200 รอบ" เพื่อดู % ชนะ'],
  ['บันทึกและแชร์', 'บันทึกอัตโนมัติทุกครั้งที่แก้ · กด 🔗 แชร์แผน เพื่อได้ลิงก์ส่งให้ทีม · 📂 เปิดแผนที่บันทึกไว้'],
]);
