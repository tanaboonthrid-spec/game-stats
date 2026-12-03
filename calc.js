// Calculation engine — pure functions, no DOM. Usable in browser and Node.
// LoL mechanics (patch 14+): lethality is flat (no level scaling), % pen is applied
// before flat pen, base crit damage = 175%, cooldown = base × 100 / (100 + ability haste).

export const MAX_AS = 2.5;
export const BASE_CRIT_DMG = 1.75;
export const DEFAULT_CD = 10;   // used when the game files hold no cooldown for a spell
export const MIN_SPELL_CD = 1.5; // shorter "cooldowns" are toggles/auto-attack modifiers (Jinx Q)

// Stat growth formula used by Riot: base + growth * (n-1) * (0.7025 + 0.0175 * (n-1))
export function growth(level) {
  const n = level - 1;
  return n * (0.7025 + 0.0175 * n);
}

export function emptyBonus() {
  return { ad: 0, as: 0, crit: 0, critDmg: 0, lethality: 0, armorPen: 0, ap: 0, hp: 0, armor: 0, mr: 0,
    magicPen: 0, magicPenPct: 0, haste: 0 };
}

export function addBonus(a, b) {
  const r = { ...a };
  for (const k in b) r[k] = (r[k] || 0) + b[k];
  return r;
}

// Parse the <stats> block of a Data Dragon item description.
// e.g. "<attention>18</attention> Lethality<br><attention>35%</attention> Armor Penetration"
const STAT_MAP = {
  'attack damage': 'ad',
  'attack speed': 'as',
  'critical strike chance': 'crit',
  'critical strike damage': 'critDmg',
  'lethality': 'lethality',
  'armor penetration': 'armorPen',
  'ability power': 'ap',
  'health': 'hp',
  'armor': 'armor',
  'magic resist': 'mr',
  'ability haste': 'haste',
  'magic penetration': 'magicPen', // becomes magicPenPct when written with %
};

export function parseItemStats(description) {
  const out = emptyBonus();
  const m = /<stats>(.*?)<\/stats>/s.exec(description || '');
  if (!m) return out;
  const re = /<attention>\s*([\d.]+)(%?)\s*<\/attention>\s*([^<]+)/g;
  let x;
  while ((x = re.exec(m[1]))) {
    let key = STAT_MAP[x[3].trim().toLowerCase()];
    if (!key) continue;
    let v = parseFloat(x[1]);
    if (x[2] === '%') {
      v /= 100;
      if (key === 'magicPen') key = 'magicPenPct';
    }
    out[key] += v;
  }
  return out;
}

export function championStats(champ, level, bonus) {
  const s = champ.stats;
  const g = growth(level);
  const baseAD = s.attackdamage + s.attackdamageperlevel * g;
  const baseHP = s.hp + s.hpperlevel * g;
  const baseArmor = s.armor + s.armorperlevel * g;
  const baseMR = s.spellblock + s.spellblockperlevel * g;
  // attackspeedperlevel is a percentage; attack-speed ratio approximated by base AS
  const asBonusPct = (s.attackspeedperlevel / 100) * g + bonus.as;
  return {
    ad: baseAD + bonus.ad, baseAD, bonusAd: bonus.ad,
    ap: bonus.ap,
    as: Math.min(MAX_AS, s.attackspeed * (1 + asBonusPct)),
    crit: Math.min(1, bonus.crit), critDmg: BASE_CRIT_DMG + bonus.critDmg,
    hp: baseHP + bonus.hp, bonusHp: bonus.hp,
    armor: baseArmor + bonus.armor, bonusArmor: bonus.armor,
    mr: baseMR + bonus.mr, bonusMr: bonus.mr,
    lethality: bonus.lethality, armorPen: Math.min(1, bonus.armorPen),
    magicPen: bonus.magicPen, magicPenPct: Math.min(1, bonus.magicPenPct),
    haste: bonus.haste,
  };
}

export function resistMultiplier(resist, pct, flat) {
  const eff = Math.max(0, resist * (1 - pct) - flat);
  return 100 / (100 + eff);
}

function mitigation(type, st, target) {
  if (type === 'physical') return resistMultiplier(target.armor, st.armorPen, st.lethality);
  if (type === 'magic') return resistMultiplier(target.mr, st.magicPenPct, st.magicPen);
  return 1; // true damage
}

// Auto-attack damage per hit (crit averaged) and per second, after armor
export function autoAttack(st, target) {
  const hit = st.ad * (1 + st.crit * (st.critDmg - 1)) * mitigation('physical', st, target);
  return { hit, dps: hit * st.as };
}

// Raw spell damage from its linear formula {c, ad, bonusAd, ap, hp, ...}
export function spellRaw(f, st) {
  let v = 0;
  for (const k in f) v += k === 'c' ? f.c : f[k] * (st[k] || 0);
  return v;
}

export function evaluate(champ, level, items, target, spells = []) {
  let bonus = emptyBonus();
  for (const it of items) bonus = addBonus(bonus, it.bonus);
  const st = championStats(champ, level, bonus);
  const aa = autoAttack(st, target);
  const cdMult = 100 / (100 + st.haste);
  let burst = aa.hit, spellDps = 0;
  const parts = [];
  for (const sp of spells) {
    if (sp.cd !== null && sp.cd < MIN_SPELL_CD) continue;
    const dmg = spellRaw(sp.f, st) * mitigation(sp.type, st, target);
    burst += dmg;
    spellDps += dmg / ((sp.cd ?? DEFAULT_CD) * cdMult);
    parts.push({ slot: sp.slot, type: sp.type, dmg });
  }
  const dps = aa.dps + spellDps;
  const ehp = st.hp * (2 + st.armor / 100 + st.mr / 100) / 2; // effective HP vs 50/50 mixed damage
  return { stats: st, autoDps: aa.dps, spellDps, dps, ttk: target.hp / dps, burst, burstPct: burst / target.hp, parts, ehp };
}

// Items that cannot be combined (same "unique" group in-game)
function conflicts(build, item) {
  if (build.some(b => b.name === item.name)) return true;
  if (item.group && build.some(b => b.group === item.group)) return true;
  return false;
}

// Beam search for the builds that maximise `metric` ('dps' or 'burst').
// fixed: items always included (boots, starter). slots: number of items to choose.
export function bestBuilds(champ, level, fixed, pool, slots, target, spells, metric = 'dps', beamWidth = 10, keep = 5) {
  const sc = typeof metric === 'function' ? metric : r => r[metric];
  let beams = [{ items: [...fixed], score: 0 }];
  for (let step = 0; step < slots; step++) {
    const next = new Map();
    for (const b of beams) {
      for (const it of pool) {
        if (conflicts(b.items, it)) continue;
        const items = [...b.items, it];
        const key = items.map(i => i.id).sort().join(',');
        if (next.has(key)) continue;
        next.set(key, { items, score: sc(evaluate(champ, level, items, target, spells)) });
      }
    }
    beams = [...next.values()].sort((a, b) => b.score - a.score).slice(0, beamWidth);
  }
  return beams.slice(0, keep).map(b => ({ items: b.items, ...evaluate(champ, level, b.items, target, spells) }));
}

// Does the champion's kit scale mostly with AP? Decides which item pool to search.
export function isApChampion(spells) {
  let ap = 0, ad = 0;
  for (const s of spells || []) {
    if (s.cd !== null && s.cd < MIN_SPELL_CD) continue;
    ap += (s.f.ap || 0) * 100;
    ad += ((s.f.ad || 0) + (s.f.bonusAd || 0)) * 100;
  }
  return ap > ad;
}
