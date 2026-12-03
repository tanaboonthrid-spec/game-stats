// Shared LoL game-stage definitions and build helpers (used by ranking + team pages).
import { evaluate, bestBuilds, isApChampion } from './calc.js';

// Item stages: level reached around the time a player completes N items (boots not counted).
// Target dummies grow with the stage so results stay meaningful.
export const STAGES = [
  { key: 's0', label: 'ต้นเกม', short: '0', items: 0, level: 6, desc: 'เลเวล 6 + ไอเทมเริ่มต้น',
    targets: { squishy: { hp: 950, armor: 35, mr: 32 }, bruiser: { hp: 1300, armor: 55, mr: 40 }, tank: { hp: 1550, armor: 75, mr: 50 } } },
  { key: 's1', label: 'มีของ 1 ชิ้น', short: '1', items: 1, level: 9, desc: 'เลเวล 9 + รองเท้า + 1 ชิ้น',
    targets: { squishy: { hp: 1350, armor: 48, mr: 36 }, bruiser: { hp: 1900, armor: 75, mr: 48 }, tank: { hp: 2400, armor: 105, mr: 65 } } },
  { key: 's2', label: 'มีของ 2 ชิ้น', short: '2', items: 2, level: 11, desc: 'เลเวล 11 + รองเท้า + 2 ชิ้น',
    targets: { squishy: { hp: 1700, armor: 60, mr: 40 }, bruiser: { hp: 2500, armor: 95, mr: 55 }, tank: { hp: 3200, armor: 140, mr: 80 } } },
  { key: 's3', label: 'มีของ 3 ชิ้น', short: '3', items: 3, level: 13, desc: 'เลเวล 13 + รองเท้า + 3 ชิ้น',
    targets: { squishy: { hp: 2000, armor: 70, mr: 44 }, bruiser: { hp: 2900, armor: 115, mr: 62 }, tank: { hp: 3800, armor: 170, mr: 100 } } },
  { key: 's4', label: 'มีของ 4 ชิ้น', short: '4', items: 4, level: 15, desc: 'เลเวล 15 + รองเท้า + 4 ชิ้น',
    targets: { squishy: { hp: 2250, armor: 80, mr: 47 }, bruiser: { hp: 3300, armor: 130, mr: 70 }, tank: { hp: 4400, armor: 200, mr: 125 } } },
  { key: 's5', label: 'มีของ 5 ชิ้น', short: '5', items: 5, level: 18, desc: 'เลเวล 18 + รองเท้า + 5 ชิ้น',
    targets: { squishy: { hp: 2500, armor: 90, mr: 50 }, bruiser: { hp: 3800, armor: 150, mr: 80 }, tank: { hp: 5000, armor: 230, mr: 150 } } },
];

export const spellsAt = (champ, level) => champ.spells?.[String(Math.max(1, Math.min(18, level)))] || [];

// 'ad' | 'ap' | 'tank'. auto: tanks build tank, otherwise AD/AP from the kit.
export function autoMode(champ) {
  if (champ.tags[0] === 'Tank') return 'tank';
  return isApChampion(spellsAt(champ, 18)) ? 'ap' : 'ad';
}

export const fixedItems = (prof, stage) => (stage.items === 0 ? [prof.starter] : [prof.boots]);

// Effective HP vs mixed damage for tank builds, plain damage for others.
export const tankScore = r => r.ehp;

// Best build for exactly this stage's item count (used by the ranking page).
export function stageBuilds(champ, stage, prof, mode, target, metric) {
  const level = stage.level;
  const spells = spellsAt(champ, level);
  const fixed = fixedItems(prof, stage);
  if (!stage.items) return [{ items: fixed, ...evaluate(champ, level, fixed, target, spells) }];
  return bestBuilds(champ, level, fixed, prof.pool, stage.items, target, spells, mode === 'tank' ? tankScore : metric);
}

// A full 5-item build, ordered so every prefix is as strong as possible
// (the order a player would buy it). Used by the team page so builds grow naturally.
export function buildPath(champ, prof, mode) {
  const late = STAGES[STAGES.length - 1];
  const target = late.targets.bruiser;
  // Fighters need to survive in a team fight, so they value damage × durability
  const metric = mode === 'tank' ? tankScore
    : champ.tags[0] === 'Fighter' ? r => (r.burst + r.dps * 3) * r.ehp
    : r => r.burst + r.dps * 3;
  const best = bestBuilds(champ, late.level, [prof.boots], prof.pool, 5, target, spellsAt(champ, late.level), metric, 8, 1)[0];
  const chosen = best.items.slice(1);
  const order = [];
  const rest = [...chosen];
  while (rest.length) {
    const level = STAGES[order.length + 1].level;
    let bi = 0, bs = -Infinity;
    rest.forEach((it, i) => {
      const s = metric(evaluate(champ, level, [prof.boots, ...order, it], STAGES[order.length + 1].targets.bruiser, spellsAt(champ, level)));
      if (s > bs) { bs = s; bi = i; }
    });
    order.push(rest.splice(bi, 1)[0]);
  }
  return order;
}
