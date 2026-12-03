// Valorant round economy model — pure functions, no DOM.
// Credits are tracked as the average per player of a team.

// Economy rules (editable in the page settings; not available from any API).
export const DEFAULT_RULES = {
  pistolCredits: 800,         // rounds 1 and 13
  winReward: 3000,
  lossRewards: [1900, 2400, 2900], // 1st, 2nd, 3rd+ consecutive loss
  killReward: 200,
  plantReward: 300,           // every attacker, when the spike is planted
  maxCredits: 9000,
  overtimeCredits: 5000,      // fixed credits every overtime round
  roundsPerHalf: 12,
  winsNeeded: 13,
  // play assumptions used for predictions
  killsWin: 1.0,              // avg kills per player in a won round
  killsLoss: 0.6,             // avg kills per player in a lost round
  plantWinAtk: 0.8,           // chance attackers plant in a round they win
  plantLossAtk: 0.4,          // ... in a round they lose
  keepWin: 0.6,               // share of the team that survives a won round (keeps its gun)
  keepLoss: 0.2,              // ... a lost round
  // shop (overwritten with live prices from valorant-api.com when available)
  rifle: 2900, heavyArmor: 1000, lightArmor: 400, smg: 1600, sidearm: 500, abilities: 400,
};

export const BUY = {
  pistol: { label: 'รอบปืนพก', short: 'Pistol', color: '#9aa6c7' },
  full:   { label: 'ฟูลบาย', short: 'Full', color: '#2fd3a6' },
  bonus:  { label: 'โบนัส (เก็บปืนพก)', short: 'Bonus', color: '#7fd1ff' },
  force:  { label: 'ฟอร์ซบาย', short: 'Force', color: '#f5c542' },
  allin:  { label: 'ทุ่มหมดหน้าตัก', short: 'All-in', color: '#ff9f43' },
  eco:    { label: 'อีโค (เซฟเงิน)', short: 'Eco', color: '#ff4655' },
  ot:     { label: 'โอเวอร์ไทม์ ฟูลบาย', short: 'OT', color: '#c38bff' },
};

// Buy groups used to pick the matching tactic text
export const BUY_GROUP = { pistol: 'pistol', full: 'full', ot: 'full', bonus: 'force', force: 'force', allin: 'force', eco: 'eco' };

export const DEFAULT_PLANS = {
  'pistol|pistol': 'รวมกลุ่ม 3-4 คนเข้าไซต์เดียว ใช้สกิลถูกๆ ให้คุ้ม เล็งหัวด้วย Classic/Ghost',
  'full|full': 'แผนหลักของแมพ: ใช้สกิลครบ (ควัน+แฟลช) เปิดไซต์พร้อมกัน',
  'full|force': 'ศัตรูมีปืนเบา: เล่นระยะกลาง-ไกล อย่าให้โดนรุมระยะใกล้',
  'full|eco': 'ศัตรูเซฟ: เล่นระวัง ไม่เดินเดี่ยว ระวังรัชระยะใกล้ อย่าให้ศัตรูเก็บปืนเราได้',
  'force|full': 'ตีเร็วรวมทีม ใช้สกิลให้หมด เน้นระยะใกล้-กลาง หวังเก็บปืนศัตรู',
  'force|force': 'สู้กันสูสี: ใช้แผนเร็ว เปิดไซต์ที่ศัตรูไม่คาดคิด',
  'force|eco': 'ได้เปรียบเรื่องปืน: ตีมั่นคง ไม่ต้องเสี่ยง',
  'eco|full': 'เซฟเงิน: ซุ่มมุมใกล้/รัชรวมกลุ่มด้วย Sheriff/Shorty ถ้าแพ้แน่อย่าตายฟรี เก็บเงินไว้ฟูลบายตาหน้า',
  'eco|force': 'ซุ่มมุมใกล้ รวมกลุ่ม ยิงหัวด้วยปืนพก',
  'eco|eco': 'ปืนพกทั้งคู่: รวมกลุ่ม แลกยิงทีละมุม',
};

// Money for losing the next round.
// 'streak' (Valorant): 1st/2nd/3rd+ consecutive loss. team.streak = losses in a row.
// 'counter' (CS2): team.streak is the loss-bonus counter (0..4, starts at 1 each half);
//   a loss pays lossRewards[counter] then counter+1, a win does counter-1.
export function nextLossPay(rules, team) {
  const L = rules.lossRewards;
  if (rules.lossMode === 'counter') return L[Math.min(team.streak, L.length - 1)];
  return L[Math.min(team.streak + 1, L.length) - 1] ?? L[0];
}
export function lossReward(rules, streak) { return nextLossPay(rules, { streak: streak - 1 }); }

export const fullCost = r => r.rifle + r.heavyArmor + r.abilities;

// Round info: half, side, special rounds. startSide: 'atk' | 'def' for round 1.
export function roundInfo(rules, n, score, startSide) {
  const regulation = rules.roundsPerHalf * 2;
  const overtime = n > regulation;
  const half = overtime ? 3 : n <= rules.roundsPerHalf ? 1 : 2;
  // Valorant OT: sides swap every round. CS2 OT (MR3): first OT half on the match-start side, swap every 3 rounds.
  const otHalf = overtime ? Math.floor((n - regulation - 1) / (rules.otHalfRounds || 1)) : 0;
  const swap = half === 2 || (overtime && (rules.otHalfRounds ? otHalf % 2 === 1 : (n - regulation) % 2 === 1));
  const side = swap ? (startSide === 'atk' ? 'def' : 'atk') : startSide;
  const pistol = n === 1 || n === rules.roundsPerHalf + 1;
  const lastOfHalf = n === rules.roundsPerHalf || n === regulation;
  const matchPoint = !overtime && (score.us === rules.winsNeeded - 1 || score.them === rules.winsNeeded - 1);
  const otStart = overtime && (n - regulation - 1) % (rules.otHalfRounds || 1) === 0;
  return { n, half, side, overtime, otStart, pistol, lastOfHalf, matchPoint };
}

export function matchOver(rules, score) {
  const w = rules.winsNeeded;
  if (score.us < w - 1 || score.them < w - 1) return score.us >= w || score.them >= w;
  if (rules.otMode === 'mr3') {
    const base = w - 1, h = rules.otHalfRounds || 3;
    const k = Math.floor((Math.min(score.us, score.them) - base) / h); // overtime block number
    return Math.max(score.us, score.them) >= base + h * k + h + 1;
  }
  return Math.abs(score.us - score.them) >= 2; // overtime: win by two
}

// Team economy state at the start of a round (before buying)
export const newTeam = rules => ({ credits: rules.pistolCredits, kept: 0, streak: rules.lossStart || 0, wonPistol: false, lastWon: null });

// Recommend a buy. Returns { type, spend, weapon } (weapon = credit value of the gun used).
export function decide(rules, team, info, override) {
  const C = team.credits;
  const full = fullCost(rules);
  const keptGun = Math.min(team.kept, rules.rifle);
  const costFull = Math.max(rules.heavyArmor + rules.abilities, full - keptGun);
  const make = (type, spend, weapon) => ({ type, spend: Math.max(0, Math.min(C, Math.round(spend))), weapon });

  let type = override && override !== 'auto' ? override : null;
  if (!type) {
    if (info.overtime) type = 'ot';
    else if (info.pistol) type = 'pistol';
    else if (C >= costFull) type = 'full';
    else if (info.lastOfHalf || info.matchPoint) type = 'allin'; // money won't matter next round
    else if (team.wonPistol && team.lastWon && (info.n === 2 || info.n === rules.roundsPerHalf + 2)) type = 'bonus';
    else {
      // Save if saving now guarantees a full buy next round even after a loss
      const ecoSpend = Math.min(C, rules.abilities);
      const nextIfLose = C - ecoSpend + nextLossPay(rules, team) + rules.killsLoss * rules.killReward;
      if (nextIfLose >= full) type = 'eco';
      else if (C >= rules.smg + rules.lightArmor + 200) type = 'force';
      else type = 'eco';
    }
  }
  switch (type) {
    case 'ot': return make('ot', costFull, rules.rifle);
    case 'pistol': return make('pistol', C, Math.min(rules.sidearm, Math.max(0, C - rules.lightArmor)));
    case 'full': return make('full', costFull, rules.rifle);
    case 'bonus': return make('bonus', Math.min(C, rules.lightArmor + rules.smg), rules.smg);
    case 'allin': {
      if (C >= costFull) return make('allin', costFull, rules.rifle);
      return make('allin', C, Math.max(0, C - rules.lightArmor - rules.abilities / 2));
    }
    case 'force': {
      const spend = Math.min(C, full - rules.heavyArmor + rules.lightArmor); // best gun + light armor
      return make('force', spend, Math.max(rules.sidearm, Math.min(rules.rifle, spend - rules.lightArmor - rules.abilities / 2)));
    }
    default: return make('eco', Math.min(C, rules.abilities), Math.min(C, rules.sidearm) * 0.5);
  }
}

// Apply a round result to one team. won: boolean, plant: boolean|null (null = use expected rate)
export function afterRound(rules, team, info, buy, won, { kills = null, plant = null } = {}) {
  const k = kills ?? (won ? rules.killsWin : rules.killsLoss);
  let income = won ? rules.winReward : nextLossPay(rules, team);
  income += k * rules.killReward;
  if (info.side === 'atk' && !(rules.plantOnlyOnLoss && won)) {
    const planted = plant ?? (won ? rules.plantWinAtk : rules.plantLossAtk); // boolean or expected value
    income += Number(planted) * rules.plantReward;
  }
  const keep = won ? rules.keepWin : rules.keepLoss;
  return {
    credits: Math.min(rules.maxCredits, team.credits - buy.spend + income),
    kept: buy.weapon * keep,
    streak: rules.lossMode === 'counter'
      ? Math.max(0, Math.min(rules.lossRewards.length - 1, team.streak + (won ? -1 : 1)))
      : won ? 0 : team.streak + 1,
    wonPistol: info.pistol ? won : team.wonPistol,
    lastWon: won,
    income,
  };
}

// Reset at half time and in overtime
export function prepareRound(rules, team, info) {
  // Valorant: fixed money every OT round. CS2: money set at the start of each OT half.
  if (info.overtime && (!rules.otHalfRounds || info.otStart)) return { ...team, credits: rules.overtimeCredits, kept: 0, streak: rules.lossStart || 0 };
  if (info.overtime) return team;
  if (info.pistol && info.n > 1) return { ...newTeam(rules) };
  return team;
}

// Manual edits for one round (keyed by the results before it, e.g. "WWL"):
// { credits, buy, enemyCredits, enemyBuy, note }
function applyEdit(us, them, e) {
  if (!e) return [us, them];
  return [e.credits != null && e.credits !== '' ? { ...us, credits: +e.credits } : us,
          e.enemyCredits != null && e.enemyCredits !== '' ? { ...them, credits: +e.enemyCredits } : them];
}

const STRENGTH = { full: 3, ot: 3, allin: 2.4, force: 2, bonus: 2, pistol: 1.5, eco: 1 };
// Expected winner when the user has not set a result: the better buy wins;
// equal buys are a coin flip, shown as alternating results so the projection stays realistic
export function predict(buyUs, buyThem, n) {
  const a = STRENGTH[buyUs.type], b = STRENGTH[buyThem.type];
  if (a !== b) return a > b ? 'W' : 'L';
  return n % 2 ? 'W' : 'L';
}

// Play the match round by round: recorded results first, then the user's planned results
// (scenario[roundNumber]) and finally predicted results, until the match is over.
// rounds[i] = { result, buy, enemyBuy, kills, plant, note } for rounds already played.
export function replay(rules, rounds, startSide, { edits = {}, scenario = {}, project = false } = {}) {
  let us = newTeam(rules), them = newTeam(rules);
  const score = { us: 0, them: 0 };
  const rows = [];
  let key = '', next = null;
  for (let i = 0; i < 60; i++) {
    if (matchOver(rules, score)) break;
    const r = rounds[i] || {};
    const info = roundInfo(rules, i + 1, score, startSide);
    us = prepareRound(rules, us, info);
    them = prepareRound(rules, them, info);
    const e = edits[key];
    [us, them] = applyEdit(us, them, e);
    const enemyInfo = { ...info, side: info.side === 'atk' ? 'def' : 'atk' };
    const buyUs = applyLoadout(decide(rules, us, info, e?.buy || r.buy), e, us.credits, rules);
    const buyThem = decide(rules, them, enemyInfo, e?.enemyBuy || r.enemyBuy);
    let result = r.result || null, kind = 'played';
    if (!result) {
      if (next === null) next = rows.length;
      if (!project) { rows.push({ key, info, score: { ...score }, us: { ...us }, them: { ...them }, buyUs, buyThem, result: null, kind: 'next', note: e?.note || '' }); break; }
      result = scenario[info.n] || predict(buyUs, buyThem, info.n);
      kind = scenario[info.n] ? 'set' : 'predicted';
    }
    const row = { key, info, score: { ...score }, us: { ...us }, them: { ...them }, buyUs, buyThem, result, kind, note: e?.note || r.note || '' };
    rows.push(row);
    const won = result === 'W';
    const plantUs = info.side === 'atk' ? (r.plant ?? null) : null;
    const plantThem = info.side === 'def' ? (r.plant ?? null) : null;
    us = afterRound(rules, us, info, buyUs, won, { kills: r.kills ?? null, plant: plantUs });
    them = afterRound(rules, them, enemyInfo, buyThem, !won, { plant: plantThem });
    row.usAfter = us; row.themAfter = them;
    won ? score.us++ : score.them++;
    key += result;
  }
  const played = rows.filter(r => r.kind === 'played').length;
  return { rows, score, over: matchOver(rules, score), us, them, next: next ?? rows.length, played };
}

// Decision tree from a round state: each node branches into win / loss.
// key = results before this round (edits/plans are stored under it)
export function tree(rules, state, startSide, depth, edits = {}, key = '') {
  const { score, n } = state;
  if (depth <= 0 || matchOver(rules, score)) return null;
  const info = roundInfo(rules, n, score, startSide);
  let u = prepareRound(rules, state.us, info), t = prepareRound(rules, state.them, info);
  const e = edits[key];
  [u, t] = applyEdit(u, t, e);
  const enemyInfo = { ...info, side: info.side === 'atk' ? 'def' : 'atk' };
  const buyUs = applyLoadout(decide(rules, u, info, e?.buy), e, u.credits, rules), buyThem = decide(rules, t, enemyInfo, e?.enemyBuy);
  const node = { key, info, score, us: u, them: t, buyUs, buyThem, edit: e, children: {} };
  for (const won of [true, false]) {
    const nu = afterRound(rules, u, info, buyUs, won);
    const nt = afterRound(rules, t, enemyInfo, buyThem, !won);
    const ns = { us: score.us + (won ? 1 : 0), them: score.them + (won ? 0 : 1) };
    const k = won ? 'W' : 'L';
    node.children[k] = {
      key: key + k, after: nu, score: ns, over: matchOver(rules, ns),
      next: tree(rules, { us: nu, them: nt, score: ns, n: n + 1 }, startSide, depth - 1, edits, key + k),
    };
  }
  return node;
}

// ---------- series (Bo1 / Bo3 / Bo5) map veto, VCT ruleset 10.10 ----------
// Each step: who acts ('A' | 'B') and what ('ban' | 'pick' | 'side' | 'decider')
export const VETO = {
  bo1: [['A', 'ban'], ['B', 'ban'], ['A', 'ban'], ['B', 'ban'], ['A', 'ban'], ['B', 'ban'], ['-', 'decider'], ['A', 'side']],
  bo3: [['A', 'ban'], ['B', 'ban'], ['A', 'pick'], ['B', 'side'], ['B', 'pick'], ['A', 'side'], ['A', 'ban'], ['B', 'ban'], ['-', 'decider'], ['A', 'side']],
  bo5: [['A', 'ban'], ['B', 'ban'], ['A', 'pick'], ['B', 'side'], ['B', 'pick'], ['A', 'side'], ['A', 'pick'], ['B', 'side'], ['B', 'pick'], ['A', 'side'], ['-', 'decider'], ['B', 'side']],
};
export const SERIES_WINS = { bo1: 1, bo3: 2, bo5: 3 };

// Apply the veto choices made so far. choices[i] = mapId (ban/pick) or 'atk'|'def' (side, from the chooser's view)
// Returns the games (maps to play), the current step and which maps are still available.
export function vetoState(format, pool, choices, weAre, vetoTable = VETO) {
  const steps = vetoTable[format];
  const left = [...pool];
  const games = [];
  const log = [];
  let i = 0;
  for (; i < steps.length; i++) {
    const [team, action] = steps[i];
    if (action === 'decider') {
      if (left.length) { games.push({ mapId: left[0], pickedBy: '-' }); log.push({ team, action, mapId: left[0] }); left.splice(0, 1); }
      continue;
    }
    const c = choices[i];
    if (c == null) break;
    if (action === 'ban' || action === 'pick') {
      left.splice(left.indexOf(c), 1);
      if (action === 'pick') games.push({ mapId: c, pickedBy: team });
    } else if (action === 'side') {
      const g = games[games.length - 1];
      // store our starting side: the chooser picked c for themselves
      g.sideBy = team;
      g.startSide = team === 'K' || team === weAre ? c : (c === 'atk' ? 'def' : 'atk');
    }
    log.push({ team, action, choice: c });
  }
  const step = i < steps.length ? { index: i, team: steps[i][0], action: steps[i][1], us: steps[i][0] === weAre || steps[i][0] === 'K' } : null;
  return { games, left, step, done: !step, log };
}

export const planKey = (a, b) => `${BUY_GROUP[a]}|${BUY_GROUP[b]}`;

// Whole-match tree from round 1 to the end. Each round follows one "main" outcome
// (played result → planned scenario → prediction) all the way to the end of the match;
// the other outcome is a stub that the user can expand (expanded = Set of keys).
export function lineTree(rules, startSide, { edits = {}, scenario = {}, played = '', expanded = new Set(), playedRounds = [] } = {}) {
  let count = 0;
  const build = (us, them, score, n, key, onMain) => {
    if (matchOver(rules, score) || ++count > 600) return null;
    const info = roundInfo(rules, n, score, startSide);
    let u = prepareRound(rules, us, info), t = prepareRound(rules, them, info);
    const e = edits[key];
    [u, t] = applyEdit(u, t, e);
    const rec = key.length < played.length && played.startsWith(key) ? playedRounds[key.length] || {} : {};
    const enemyInfo = { ...info, side: info.side === 'atk' ? 'def' : 'atk' };
    const buyUs = applyLoadout(decide(rules, u, info, e?.buy || rec.buy), e, u.credits, rules), buyThem = decide(rules, t, enemyInfo, e?.enemyBuy || rec.enemyBuy);
    const isPlayed = key.length < played.length && played.startsWith(key);
    const main = isPlayed ? played[key.length] : (onMain && scenario[n]) || predict(buyUs, buyThem, n);
    const kind = isPlayed ? 'played' : onMain && scenario[n] ? 'set' : 'predicted';
    const node = { key, info, score, us: u, them: t, buyUs, buyThem, edit: e, main, kind, isNext: key === played, children: {} };
    for (const k of ['W', 'L']) {
      const won = k === 'W';
      const nu = afterRound(rules, u, info, buyUs, won, isPlayed && k === main ? { kills: rec.kills ?? null } : {});
      const nt = afterRound(rules, t, enemyInfo, buyThem, !won);
      const ns = { us: score.us + (won ? 1 : 0), them: score.them + (won ? 0 : 1) };
      const ck = key + k;
      const open = k === main || expanded.has(ck);
      node.children[k] = {
        key: ck, after: nu, afterThem: nt, score: ns, over: matchOver(rules, ns), main: k === main, open,
        next: open ? build(nu, nt, ns, n + 1, ck, onMain && k === main) : null,
      };
    }
    return node;
  };
  return build(newTeam(rules), newTeam(rules), { us: 0, them: 0 }, 1, '', true);
}

// ---------- per-player loadouts (gun + armor) ----------
// catalog: { weapons: [{ name, cost, cat, icon }], armor: [{ name, cost }] } — live prices from valorant-api.com
export const NO_ARMOR = 'ไม่ใส่เกราะ';
const priceOf = (list, name) => list.find(x => x.name === name)?.cost ?? 0;

// Cost of one player loadout (a gun kept from last round is free)
export function itemCost(p, catalog) {
  return (p.kept ? 0 : priceOf(catalog.weapons, p.weapon)) + priceOf(catalog.armor, p.armor);
}

// Team average spend / gun value for the economy, and a buy type that matches the loadout
export function loadoutSummary(loadout, catalog, rules) {
  const n = loadout.length || 1;
  const spend = loadout.reduce((s, p) => s + itemCost(p, catalog), 0) / n + rules.abilities;
  const weapon = loadout.reduce((s, p) => s + priceOf(catalog.weapons, p.weapon), 0) / n;
  // buy type by how many players hold a rifle-class gun (Bulldog price or more) vs an SMG-class gun
  const gun = p => priceOf(catalog.weapons, p.weapon);
  const rifles = loadout.filter(p => gun(p) >= 2000).length, smgs = loadout.filter(p => gun(p) >= 1000).length;
  const type = rifles >= 3 ? 'full' : smgs >= 3 ? 'force' : 'eco';
  return { spend, weapon, type };
}

// Agents that usually take the Operator when the team can afford it
const OP_AGENTS = ['Jett', 'Chamber', 'Sova', 'Cypher', 'Killjoy', 'Deadlock', 'Vyse', 'Yoru', 'Iso'];

// Suggested loadout for a buy type at a given money per player
export function suggestLoadout(type, credits, agentNames, catalog, rules, side = 'atk') {
  if (rules.kits) return suggestKit(type, credits, agentNames, catalog, rules, side);
  const w = name => catalog.weapons.find(x => x.name === name);
  const budget = credits - (type === 'pistol' ? 0 : rules.abilities);
  const best = (max, cats) => catalog.weapons.filter(x => x.cost <= max && (!cats || cats.includes(x.cat)))
    .sort((a, b) => b.cost - a.cost)[0] || w('Classic') || { name: 'Classic' };
  const heavy = priceOf(catalog.armor, 'Heavy Armor'), light = priceOf(catalog.armor, 'Light Armor');
  const pickArmor = left => (left >= heavy ? 'Heavy Armor' : left >= light ? 'Light Armor' : NO_ARMOR);
  let opGiven = false;
  return agentNames.map((agent, i) => {
    let weapon, arm;
    if (type === 'pistol') {
      [weapon, arm] = [['Classic', 'Light Armor'], ['Classic', 'Light Armor'], ['Ghost', NO_ARMOR], ['Ghost', NO_ARMOR], ['Sheriff', NO_ARMOR]][i % 5];
      if (priceOf(catalog.weapons, weapon) + priceOf(catalog.armor, arm) > credits) { weapon = 'Classic'; arm = credits >= light ? 'Light Armor' : NO_ARMOR; }
    } else if (type === 'full' || type === 'ot' || (type === 'allin' && budget >= rules.rifle + light)) {
      const op = w('Operator');
      if (!opGiven && op && OP_AGENTS.includes(agent) && budget >= op.cost + heavy) { weapon = 'Operator'; opGiven = true; }
      else weapon = i % 2 ? 'Phantom' : 'Vandal';
      arm = pickArmor(budget - priceOf(catalog.weapons, weapon));
    } else if (type === 'bonus') { // won the pistol round: keep pistols, add a cheap SMG / shotgun
      weapon = best(Math.min(budget - light, rules.smg), ['SMGs', 'Shotguns']).name;
      arm = pickArmor(budget - priceOf(catalog.weapons, weapon));
      if (arm === 'Heavy Armor') arm = 'Light Armor';
    } else if (type === 'force' || type === 'allin') {
      weapon = best(budget - light, ['Rifles', 'SMGs', 'Shotguns', 'Sniper Rifles']).name;
      arm = pickArmor(budget - priceOf(catalog.weapons, weapon));
      if (arm === 'Heavy Armor' && type !== 'allin') arm = 'Light Armor';
    } else { // eco: spend almost nothing
      weapon = i === 0 && budget >= 1600 ? 'Sheriff' : i === 1 && budget >= 1000 ? 'Ghost' : 'Classic';
      arm = NO_ARMOR;
    }
    return { agent, weapon, armor: arm, kept: false };
  });
}

// What can one player afford with this money? Best gun + armor combos, most expensive first.
export function affordable(credits, catalog, rules, limit = 8) {
  const out = [];
  for (const wp of catalog.weapons) {
    for (const ar of [{ name: NO_ARMOR, cost: 0 }, ...catalog.armor]) {
      const cost = wp.cost + ar.cost;
      if (cost + rules.abilities * 0.5 <= credits) out.push({ weapon: wp.name, armor: ar.name, cost, left: credits - cost });
    }
  }
  const byGun = new Map(); // best armor per gun
  for (const o of out.sort((a, b) => b.cost - a.cost)) if (!byGun.has(o.weapon)) byGun.set(o.weapon, o);
  return [...byGun.values()].sort((a, b) => b.cost - a.cost).slice(0, limit);
}

// Use a custom loadout (edit.loadout) in place of the automatic buy
export function applyLoadout(buy, e, credits, rules) {
  if (!e?.loadout?.length || !rules.catalog) return buy;
  const s = loadoutSummary(e.loadout, rules.catalog, rules);
  const type = e.buy || (buy.type === 'pistol' || buy.type === 'ot' ? buy.type : s.type);
  return { ...buy, type, spend: Math.min(credits, Math.round(s.spend)), weapon: s.weapon, custom: true };
}

// Loadout suggestion driven by a per-game kit table (used by CS2; see cs2-game.js)
// kits: { pistolRound: {atk:[[gun, armor]...], def:[...]}, rifle: {atk:[...], def:[...]}, sniper, sniperRoles,
//         force: {atk, def}, bonus: {atk, def}, eco: {atk, def}, armorFull, armorLight }
function suggestKit(type, credits, names, catalog, rules, side) {
  const K = rules.kits, S = side === 'def' ? 'def' : 'atk';
  const price = n => catalog.weapons.find(x => x.name === n)?.cost ?? 0;
  const armorCost = n => catalog.armor.find(x => x.name === n)?.cost ?? 0;
  const full = armorCost(K.armorFull), light = armorCost(K.armorLight);
  const budget = credits - (type === 'pistol' ? 0 : rules.abilities);
  const armorFor = left => (left >= full ? K.armorFull : left >= light ? K.armorLight : NO_ARMOR);
  let sniperGiven = false;
  return names.map((name, i) => {
    let weapon, armor;
    if (type === 'pistol') {
      [weapon, armor] = K.pistolRound[S][i % K.pistolRound[S].length]; armor = armor || NO_ARMOR;
      if (price(weapon) + armorCost(armor) > credits) { weapon = K.eco[S][0]; armor = credits >= light ? K.armorLight : NO_ARMOR; }
    } else if (type === 'full' || type === 'ot' || (type === 'allin' && budget >= price(K.rifle[S][0]) + light)) {
      if (!sniperGiven && K.sniperRoles.includes(name) && budget >= price(K.sniper) + full) { weapon = K.sniper; sniperGiven = true; }
      else weapon = K.rifle[S][i % K.rifle[S].length];
      if (price(weapon) > budget) weapon = K.force[S][0];
      armor = armorFor(budget - price(weapon));
    } else if (type === 'force' || type === 'allin') {
      weapon = [...K.rifle[S], ...K.force[S]].filter(n => price(n) <= budget - light).sort((a, b) => price(b) - price(a))[0] || K.eco[S][0];
      armor = armorFor(budget - price(weapon));
      if (armor === K.armorFull && type === 'force') armor = K.armorLight;
    } else if (type === 'bonus') {
      weapon = K.bonus[S][i % K.bonus[S].length];
      if (price(weapon) + light > budget) weapon = K.eco[S][0];
      armor = budget - price(weapon) >= light ? K.armorLight : NO_ARMOR;
    } else { // eco
      weapon = i < 2 && budget >= 1500 ? K.eco[S][1] || K.eco[S][0] : K.eco[S][0];
      armor = NO_ARMOR;
    }
    return { agent: name, weapon, armor, kept: false };
  });
}
