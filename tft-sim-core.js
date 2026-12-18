// TFT battle simulator core: hex board, units with stars and items, a fixed-step fight loop.
// Pure module (no DOM) so it can be tested in Node.
//
// What is modelled: base stats by star, item stats and the common item effects, movement on the hex board,
// targeting (nearest enemy), attacks with crit, armor / magic resist, mana from attacking and from taking damage,
// and one generic ability per unit (real abilities differ per unit and are not in the data as numbers).
// Traits are counted but their bonuses are not applied.

export const ROWS = 8, COLS = 7;          // rows 0-3 = enemy (B), rows 4-7 = us (A)
export const STAR_MULT = [1, 1.8, 3.24];  // hp and attack damage by star
export const ABILITY_STAR = [1, 1.5, 2.25];
export const MAX_TIME = 30;               // seconds; after that the fight counts as a draw
const OVERTIME = 15, DT = 0.05, MOVE_TIME = 0.45, CAST_TIME = 0.5, MANA_PER_ATTACK = 10;
const ABILITY_BASE = [0, 220, 300, 380, 500, 700];   // magic damage at 100 AP, by cost
const SHIELD_BASE = [0, 260, 340, 420, 540, 720];    // tank ability shield at 100 AP, by cost
const PRECISION = /Infinity Edge|Jeweled Gauntlet/;  // abilities can critically strike

// ---------- hex grid (odd rows shifted right) ----------
const cube = (r, c) => { const x = c - (r - (r & 1)) / 2; return [x, r, -x - r]; };
export const hexDist = (a, b) => {
  const [x1, y1, z1] = cube(a[0], a[1]), [x2, y2, z2] = cube(b[0], b[1]);
  return Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2), Math.abs(z1 - z2));
};
export const neighbors = ([r, c]) => {
  const d = r & 1 ? [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, 0], [1, 1]] : [[0, -1], [0, 1], [-1, -1], [-1, 0], [1, -1], [1, 0]];
  return d.map(([dr, dc]) => [r + dr, c + dc]).filter(([y, x]) => y >= 0 && y < ROWS && x >= 0 && x < COLS);
};
export const sideOfRow = r => (r >= ROWS / 2 ? 'A' : 'B');

export function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- unit setup ----------
export function itemTotals(items) {
  const t = {};
  for (const it of items) for (const [k, v] of Object.entries(it.effects || {})) t[k] = (t[k] || 0) + v;
  return t;
}

export const isTank = champ => (champ.stats.range || 1) <= 1 && champ.stats.armor + champ.stats.magicResist >= 80;

/** Stats of a unit as it enters combat (no fight-time effects). */
export function unitStats(champ, star, items) {
  const s = champ.stats, e = itemTotals(items), m = STAR_MULT[star - 1];
  const hpPct = (e.PercentMaxHP || 0) + (e.BonusPercentHP || 0);
  const hp = (s.hp * m + (e.Health || 0)) * (1 + hpPct);
  return {
    hp,
    ad: s.damage * m * (1 + (e.AD || 0)) * (1 + (e.ModifiedADAP || 0)),
    ap: (100 + (e.AP || 0)) * (1 + (e.ModifiedADAP || 0)),
    as: Math.min(5, s.attackSpeed * (1 + (e.AS || 0) / 100)),
    armor: s.armor + (e.Armor || 0),
    mr: s.magicResist + (e.MagicResist || 0),
    crit: Math.min(1, (s.critChance || 0.25) + (e.CritChance || 0) / 100),
    critMult: s.critMultiplier || 1.4,
    mana: s.mana || 0,
    startMana: Math.min(s.mana || 0, (s.initialMana || 0) + (e.CombatStartMana || 0)),
    range: s.range || 1,
    manaRegen: e.ManaRegen || 0,
    omnivamp: (e.StatOmnivamp || 0) + (e.LifeSteal ? 0 : 0),
    amp: (e.BonusDamage || 0) + (e.DamageAmp || 0) * 0.5, // Giant Slayer amp only vs tanks: counted at half
    precision: items.some(i => PRECISION.test(i.name)),
    e,
  };
}

function makeFighter(slot, data, side, idx) {
  const champ = data.champions.find(c => c.id === slot.id);
  const items = (slot.items || []).map(id => data.itemById[id]).filter(Boolean);
  const st = unitStats(champ, slot.star || 1, items);
  const e = st.e;
  return {
    key: `${side}${idx}`, side, id: champ.id, name: champ.name, cost: champ.cost, star: slot.star || 1,
    tank: isTank(champ), pos: [...slot.pos], st, e,
    hp: st.hp, maxHp: st.hp, mana: st.startMana, shield: (e.ShieldSize || 0) / 100 * st.hp, shieldT: e.ShieldDuration || 8,
    ad: st.ad, ap: st.ap, as: st.as, alive: true, target: null,
    atkCd: 0.15, moveCd: 0, castT: 0, manaLock: 0, stackT: 1, apT: e.IntervalSeconds || 5, burnT: 1, regenT: 1,
    sunder: 0, shred: 0, burn: null, thresholdUsed: false, stealth: 0, attacks: 0,
    dealt: 0, taken: 0, healed: 0, casts: 0, diedAt: null,
  };
}

/** setup = { A: [{id, star, items:[itemId], pos:[row,col]}], B: [...] } */
export function simulate(setup, data, { seed = 1, record = false } = {}) {
  const rand = rng(seed);
  const units = [...setup.A.map((s, i) => makeFighter(s, data, 'A', i)), ...setup.B.map((s, i) => makeFighter(s, data, 'B', i))];
  const frames = [], events = [];
  const occupied = (r, c, self) => units.some(u => u !== self && u.alive && u.pos[0] === r && u.pos[1] === c);
  const enemiesOf = u => units.filter(o => o.alive && o.side !== u.side && o.stealth <= 0);
  let t = 0;

  const heal = (u, amount) => { const h = Math.min(amount, u.maxHp - u.hp); if (h > 0) { u.hp += h; u.healed += h; } };

  function hit(src, tgt, raw, type, canCrit) {
    if (!tgt.alive) return 0;
    let dmg = raw;
    if (canCrit && rand() < src.st.crit) dmg *= src.st.critMult;
    dmg *= 1 + src.st.amp;
    if (t > OVERTIME) dmg *= 1 + (t - OVERTIME) * 0.15; // overtime ramp, like the game's late-combat damage boost
    const res = type === 'physical' ? tgt.st.armor * (1 - tgt.sunder) : type === 'magic' ? tgt.st.mr * (1 - tgt.shred) : 0;
    let post = dmg * 100 / (100 + Math.max(0, res));
    if (type === 'physical' && tgt.e.AutoDamageReduction) post *= 1 - tgt.e.AutoDamageReduction;
    if (tgt.e.BaseDurability) post *= 1 - (tgt.hp / tgt.maxHp > (tgt.e.ThresholdForEmpower || 0.5) ? tgt.e.EmpoweredDurability || 0.15 : tgt.e.BaseDurability);
    const pre = dmg;
    let left = post;
    if (tgt.shield > 0) { const a = Math.min(tgt.shield, left); tgt.shield -= a; left -= a; }
    tgt.hp -= left; tgt.taken += post; src.dealt += post;
    if (tgt.manaLock <= 0 && tgt.st.mana) tgt.mana = Math.min(tgt.st.mana, tgt.mana + Math.min(42.5, 0.01 * pre + 0.03 * post));
    if (src.st.omnivamp) heal(src, post * src.st.omnivamp);
    if (src.e.ArmorReductionPercent) tgt.sunder = Math.max(tgt.sunder, src.e.ArmorReductionPercent / 100);
    if (src.e.MRShred) tgt.shred = Math.max(tgt.shred, src.e.MRShred / 100);
    if (src.e.ARReductionAmount) tgt.sunder = Math.max(tgt.sunder, src.e.ARReductionAmount / 100);
    if (src.e.BurnPercent && type !== 'true') tgt.burn = { src, until: t + (src.e.BurnDuration || 5), pct: src.e.BurnPercent / 100 };
    // once-per-combat low-health effects
    if (!tgt.thresholdUsed && tgt.hp > 0) {
      const th = tgt.e.HealthThreshold > 1 ? tgt.e.HealthThreshold / 100 : tgt.e.HealthThreshold;
      if (th && tgt.hp / tgt.maxHp <= th) {
        tgt.thresholdUsed = true;
        const pct = (tgt.e.PercentHealthShield || 0) + (tgt.e.ShieldHealthPercent || 0) / 100;
        if (pct) { tgt.shield += pct * tgt.maxHp; tgt.shieldT = tgt.e.ShieldDuration || 5; }
        if (tgt.e.MissingHealthRestore) { heal(tgt, (tgt.maxHp - tgt.hp) * tgt.e.MissingHealthRestore); tgt.stealth = tgt.e.StealthDuration || 1; }
        if (tgt.e.TriggerMana && tgt.st.mana) tgt.mana = Math.min(tgt.st.mana, tgt.mana + tgt.e.TriggerMana);
      }
    }
    if (tgt.hp <= 0) { tgt.alive = false; tgt.hp = 0; tgt.diedAt = t; if (record) events.push({ t, type: 'die', u: tgt.key }); }
    return post;
  }

  function cast(u) {
    u.casts++; u.mana = 0; u.manaLock = 1; u.castT = CAST_TIME;
    const k = ABILITY_STAR[u.star - 1] * u.ap / 100;
    if (u.tank) {
      u.shield += SHIELD_BASE[u.cost] * k; u.shieldT = 4;
      if (u.target?.alive) hit(u, u.target, ABILITY_BASE[u.cost] * 0.4 * k, 'magic', u.st.precision);
    } else if (u.target?.alive) {
      hit(u, u.target, ABILITY_BASE[u.cost] * k, 'magic', u.st.precision);
    }
    if (record) events.push({ t, type: 'cast', u: u.key, to: u.target?.key });
  }

  function pickTarget(u) {
    const en = enemiesOf(u);
    if (!en.length) return null;
    let best = null, bd = 1e9;
    for (const o of en) { const d = hexDist(u.pos, o.pos) + rand() * 0.01; if (d < bd) { bd = d; best = o; } }
    return best;
  }

  function step(u) {
    if (u.castT > 0) { u.castT -= DT; return; }
    if (!u.target || !u.target.alive || u.target.stealth > 0) u.target = pickTarget(u);
    if (!u.target) return;
    const d = hexDist(u.pos, u.target.pos);
    if (d <= u.st.range) {
      u.atkCd -= DT;
      if (u.atkCd <= 0) {
        u.atkCd += 1 / u.as;
        u.attacks++;
        hit(u, u.target, u.ad, 'physical', true);
        if (u.manaLock <= 0 && u.st.mana) u.mana = Math.min(u.st.mana, u.mana + MANA_PER_ATTACK + (u.e.FlatManaRestore || 0) + (u.e.BaseManaOnHit || 0));
        if (u.e.ADOnAttack && u.attacks <= (u.e.MaxStacks || 15)) u.ad += u.st.ad * u.e.ADOnAttack / (1 + (u.e.AD || 0));
        if (u.e.StackingAD && u.attacks <= (u.e.StackCap || 25)) { u.ad += u.st.ad * u.e.StackingAD; u.ap += u.e.StackingSP || 0; }
        if (record) events.push({ t, type: 'atk', u: u.key, to: u.target.key });
        if (u.st.mana && u.mana >= u.st.mana) cast(u);
      }
    } else {
      u.atkCd = Math.min(u.atkCd, 0.1);
      u.moveCd -= DT;
      if (u.moveCd <= 0) {
        const plan = route(u);
        if (plan) { u.target = plan.target; if (plan.next) { u.pos = plan.next; u.moveCd = MOVE_TIME; } }
        else u.moveCd = 0.25; // fully boxed in: wait
      }
    }
  }

  // Breadth-first search over free hexes: walk around blockers toward the current target,
  // or switch to the nearest enemy that can actually be reached.
  function route(u) {
    const en = enemiesOf(u);
    if (!en.length) return null;
    const key = p => p[0] * COLS + p[1];
    const prev = new Map([[key(u.pos), null]]);
    const queue = [u.pos];
    let found = null, foundDepth = Infinity;
    const depth = new Map([[key(u.pos), 0]]);
    for (let qi = 0; qi < queue.length; qi++) {
      const p = queue[qi], dp = depth.get(key(p));
      if (dp > foundDepth + 1) break;
      const inRange = en.filter(o => hexDist(p, o.pos) <= u.st.range);
      if (inRange.length && qi > 0) {
        const keep = inRange.includes(u.target);
        if (!found || (keep && found.target !== u.target && dp <= foundDepth + 1)) {
          found = { hex: p, target: keep ? u.target : inRange[(rand() * inRange.length) | 0] };
          foundDepth = Math.min(foundDepth, dp);
          if (keep) break;
        }
      }
      for (const n of neighbors(p)) {
        const k = key(n);
        if (prev.has(k) || occupied(n[0], n[1], u)) continue;
        prev.set(k, p); depth.set(k, dp + 1); queue.push(n);
      }
    }
    if (!found) return null;
    let step = found.hex;
    while (prev.get(key(step)) && key(prev.get(key(step))) !== key(u.pos)) step = prev.get(key(step));
    return { target: found.target, next: step };
  }

  function tickEffects(u) {
    if (u.manaLock > 0) u.manaLock -= DT;
    if (u.stealth > 0) u.stealth -= DT;
    if (u.shield > 0) { u.shieldT -= DT; if (u.shieldT <= 0) u.shield = 0; }
    u.regenT -= DT;
    if (u.regenT <= 0) {
      u.regenT += 1;
      if (u.manaRegen && u.manaLock <= 0 && u.st.mana) u.mana = Math.min(u.st.mana, u.mana + u.manaRegen);
      if (u.e.AttackSpeedPerStack) u.as = Math.min(5, u.as + u.st.as / (1 + (u.e.AS || 0) / 100) * u.e.AttackSpeedPerStack / 100);
      if (u.e.MissingHealthHeal) heal(u, Math.min(u.e.MaxHeal || 250, (u.maxHp - u.hp) * u.e.MissingHealthHeal));
      if (u.burn && t < u.burn.until) hit(u.burn.src, u, u.maxHp * u.burn.pct, 'true', false);
    }
    if (u.e.PercentHealthDamage && u.e.HealthRegenInterval) {
      u.dcT = (u.dcT ?? u.e.HealthRegenInterval) - DT;
      if (u.dcT <= 0) { u.dcT += u.e.HealthRegenInterval; heal(u, u.maxHp * u.e.PercentHealthDamage / 100); }
    }
    if (u.e.APPerInterval) { u.apT -= DT; if (u.apT <= 0) { u.apT += u.e.IntervalSeconds || 5; u.ap += u.e.APPerInterval; } }
  }

  const snap = () => frames.push({ t: +t.toFixed(2), u: units.map(u => [u.pos[0], u.pos[1], Math.round(u.hp), Math.round(u.shield), Math.round(u.mana), u.alive ? 1 : 0]) });
  if (record) snap();
  let winner = null;
  while (t < MAX_TIME) {
    t += DT;
    const order = units.filter(u => u.alive).sort(() => rand() - 0.5);
    for (const u of order) if (u.alive) { tickEffects(u); if (u.alive) step(u); }
    if (record && Math.round(t / DT) % 2 === 0) snap();
    const a = units.some(u => u.side === 'A' && u.alive), b = units.some(u => u.side === 'B' && u.alive);
    if (!a || !b) { winner = a ? 'A' : b ? 'B' : 'draw'; break; }
  }
  if (record) snap();
  return {
    winner: winner || 'draw', time: +t.toFixed(2),
    units: units.map(u => ({ key: u.key, side: u.side, id: u.id, name: u.name, star: u.star, maxHp: Math.round(u.maxHp), hp: Math.round(u.hp),
      alive: u.alive, dealt: u.dealt, taken: u.taken, healed: u.healed, casts: u.casts, diedAt: u.diedAt, mana: u.st.mana })),
    frames, events,
  };
}

/** Run many fights with different random seeds. */
export function monteCarlo(setup, data, n = 300, seed0 = 1) {
  const res = { n, A: 0, B: 0, draw: 0, time: 0, survA: 0, survB: 0, per: {} };
  for (let i = 0; i < n; i++) {
    const r = simulate(setup, data, { seed: seed0 + i * 7919 });
    res[r.winner]++;
    res.time += r.time;
    for (const u of r.units) {
      const p = res.per[u.key] || (res.per[u.key] = { id: u.id, name: u.name, side: u.side, star: u.star, dealt: 0, taken: 0, alive: 0, casts: 0 });
      p.dealt += u.dealt; p.taken += u.taken; p.alive += u.alive ? 1 : 0; p.casts += u.casts;
      if (u.alive) res[u.side === 'A' ? 'survA' : 'survB']++;
    }
  }
  res.time /= n; res.survA /= n; res.survB /= n;
  for (const p of Object.values(res.per)) { p.dealt /= n; p.taken /= n; p.alive /= n; p.casts /= n; }
  return res;
}

/** Index items/components by id, once per data load. */
export function prepareData(data) {
  data.itemById = Object.fromEntries([...(data.components || []), ...(data.items || [])].map(i => [i.id, i]));
  return data;
}

/** Default hex for a new unit: melee in the front row, ranged in the back, first free column from the middle. */
export function autoPos(champ, side, taken) {
  const melee = (champ.stats?.range || 1) <= 1;
  const rows = side === 'A' ? (melee ? [4, 5, 6, 7] : [7, 6, 5, 4]) : (melee ? [3, 2, 1, 0] : [0, 1, 2, 3]);
  const cols = [3, 2, 4, 1, 5, 0, 6];
  for (const r of rows) for (const c of cols) if (!taken.some(p => p[0] === r && p[1] === c)) return [r, c];
  return null;
}

export function activeTraits(slots, data) {
  const seen = new Set(), count = {};
  for (const s of slots) {
    if (seen.has(s.id)) continue; seen.add(s.id);
    const c = data.champions.find(x => x.id === s.id);
    for (const t of c?.traits || []) count[t] = (count[t] || 0) + 1;
  }
  return Object.entries(count).map(([name, n]) => {
    const tr = data.traits.find(x => x.name === name);
    const bp = tr?.breakpoints || [];
    const reached = bp.filter(b => n >= b).pop() || 0;
    const next = bp.find(b => b > n) || null;
    return { name, n, reached, next, icon: tr?.icon || '' };
  }).sort((a, b) => (b.reached > 0) - (a.reached > 0) || b.n - a.n);
}
