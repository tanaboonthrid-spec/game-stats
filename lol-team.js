// 5v5 team-fight model — pure functions, no DOM.
// Every champion is evaluated against every enemy (their real HP/armor/MR), then a
// time-stepped fight is run many times with random execution to get a win rate.
import { evaluate } from './calc.js';
import { spellsAt } from './lol-core.js';

// side: [{ champ, level, items }]  -> per-champion snapshot
export function snapshot(side) {
  return side.map(u => {
    const self = evaluate(u.champ, u.level, u.items, { hp: 1, armor: 0, mr: 0 }, spellsAt(u.champ, u.level));
    return { ...u, stats: self.stats, ehp: self.ehp };
  });
}

// Damage of each attacker against each defender: { burst, dps, phys, magic, trueDmg }
export function damageMatrix(att, def) {
  return att.map(a => def.map(d => {
    const r = evaluate(a.champ, a.level, a.items, { hp: d.stats.hp, armor: d.stats.armor, mr: d.stats.mr }, spellsAt(a.champ, a.level));
    let phys = 0, magic = 0, trueDmg = 0;
    for (const p of r.parts) (p.type === 'physical' ? (phys += p.dmg) : p.type === 'magic' ? (magic += p.dmg) : (trueDmg += p.dmg));
    phys += r.burst - r.parts.reduce((s, p) => s + p.dmg, 0); // the auto attack in the combo
    return { burst: r.burst, dps: r.dps, phys, magic, trueDmg };
  }));
}

const avg = a => a.reduce((s, x) => s + x, 0) / (a.length || 1);

// Team totals vs the enemy team (no randomness)
export function teamSummary(us, them, mat) {
  const enemyHp = them.reduce((s, d) => s + d.stats.hp, 0);
  const dps = us.reduce((s, _, i) => s + avg(mat[i].map(x => x.dps)), 0);
  const burst = us.reduce((s, _, i) => s + avg(mat[i].map(x => x.burst)), 0);
  let phys = 0, magic = 0, tru = 0;
  mat.forEach(row => { phys += avg(row.map(x => x.phys)); magic += avg(row.map(x => x.magic)); tru += avg(row.map(x => x.trueDmg)); });
  const tot = phys + magic + tru || 1;
  const hp = us.reduce((s, u) => s + u.stats.hp, 0);
  const ehp = us.reduce((s, u) => s + u.ehp, 0);
  // Time to deal the enemy team's total HP: opening combos first, then sustained damage
  const killAll = Math.max(0, enemyHp - burst) / (dps || 1);
  return { dps, burst, hp, ehp, power: Math.sqrt(dps * ehp), killAll,
    physPct: phys / tot, magicPct: magic / tot, truePct: tru / tot };
}

function pickTarget(u, enemies, focus) {
  const alive = enemies.filter(e => e.hp > 0);
  if (!alive.length) return null;
  const mode = focus === 'smart' ? (u.champ.tags.includes('Assassin') ? 'back' : 'front') : focus;
  const by = {
    front: (a, b) => a.range - b.range || b.maxHp - a.maxHp,
    back: (a, b) => b.range - a.range || a.hp - b.hp,
    lowest: (a, b) => a.hp - b.hp,
  }[mode];
  return alive.sort(by)[0];
}

// One fight. opts: { focus, variance (0..1), reaction (s), maxTime (s), dt }
export function fight(A, B, matAB, matBA, opts, random) {
  const { focus = 'smart', variance = 0.25, reaction = 1, maxTime = 20, dt = 0.05 } = opts;
  const mk = (side, team, mat) => side.map((u, i) => ({
    team, i, champ: u.champ, hp: u.stats.hp, maxHp: u.stats.hp, range: u.champ.stats.attackrange,
    row: mat[i], mult: 1 + (random() * 2 - 1) * variance, opener: random() * reaction, burstDone: false, dealt: 0, target: null,
  }));
  const a = mk(A, 'a', matAB), b = mk(B, 'b', matBA);
  let t = 0;
  for (; t < maxTime; t += dt) {
    for (const u of [...a, ...b]) {
      if (u.hp <= 0 || t < u.opener) continue;
      const foes = u.team === 'a' ? b : a;
      if (!u.target || u.target.hp <= 0) u.target = pickTarget(u, foes, focus);
      if (!u.target) continue;
      const d = u.row[u.target.i];
      let dmg = 0;
      if (!u.burstDone) { dmg = d.burst * u.mult; u.burstDone = true; }
      else if (t >= u.opener + 1) dmg = d.dps * u.mult * dt; // sustained damage once the combo is out
      const real = Math.min(dmg, Math.max(0, u.target.hp));
      u.target.hp -= dmg; u.dealt += real;
    }
    if (!a.some(u => u.hp > 0) || !b.some(u => u.hp > 0)) break;
  }
  const rem = s => s.reduce((x, u) => x + Math.max(0, u.hp), 0) / s.reduce((x, u) => x + u.maxHp, 0);
  const ra = rem(a), rb = rem(b);
  return { winner: ra > rb ? 'a' : 'b', time: t, ra, rb, a, b };
}

export function monteCarlo(A, B, opts, runs, random) {
  const matAB = damageMatrix(A, B), matBA = damageMatrix(B, A);
  let wins = 0, adv = 0, time = 0;
  const dealtA = A.map(() => 0), dealtB = B.map(() => 0), deathA = A.map(() => 0), deathB = B.map(() => 0);
  for (let r = 0; r < runs; r++) {
    const f = fight(A, B, matAB, matBA, opts, random);
    if (f.winner === 'a') wins++;
    adv += f.ra - f.rb; time += f.time;
    f.a.forEach((u, i) => { dealtA[i] += u.dealt; if (u.hp <= 0) deathA[i]++; });
    f.b.forEach((u, i) => { dealtB[i] += u.dealt; if (u.hp <= 0) deathB[i]++; });
  }
  return {
    winRate: wins / runs, advantage: adv / runs, time: time / runs,
    dealtA: dealtA.map(x => x / runs), dealtB: dealtB.map(x => x / runs),
    deathA: deathA.map(x => x / runs), deathB: deathB.map(x => x / runs),
    sumA: teamSummary(A, B, matAB), sumB: teamSummary(B, A, matBA),
  };
}
