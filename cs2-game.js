// Counter-Strike 2 game config. Pages load this BEFORE the shared app modules
// (valorant-eco.js / valorant.js), which then run in CS2 mode.
//
// Map radars + spawn/bombsite positions: github.com/MurkyYT/cs2-map-icons (auto-extracted from the
// game depot on every Valve update). Weapon images: github.com/ByMykel/CSGO-API.
// Prices and economy values below are not in any API — check them after big CS2 updates and edit here.
import { DEFAULT_RULES, DEFAULT_PLANS } from './valorant-eco-core.js';

const ICONS = 'https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main';
const BASE_WEAPONS = 'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/base_weapons.json';

// Buy menu prices (USD). side: 'atk' = T only, 'def' = CT only, missing = both.
export const CS2_WEAPONS = [
  ['Glock-18', 200, 'Pistols', 'atk'], ['USP-S', 200, 'Pistols', 'def'], ['P2000', 200, 'Pistols', 'def'],
  ['P250', 300, 'Pistols'], ['Dual Berettas', 300, 'Pistols'], ['Tec-9', 500, 'Pistols', 'atk'], ['Five-SeveN', 500, 'Pistols', 'def'],
  ['CZ75-Auto', 500, 'Pistols'], ['R8 Revolver', 600, 'Pistols'], ['Desert Eagle', 700, 'Pistols'],
  ['MAC-10', 1050, 'SMGs', 'atk'], ['MP9', 1250, 'SMGs', 'def'], ['UMP-45', 1200, 'SMGs'], ['PP-Bizon', 1400, 'SMGs'],
  ['MP7', 1500, 'SMGs'], ['MP5-SD', 1500, 'SMGs'], ['P90', 2350, 'SMGs'],
  ['Nova', 1050, 'Shotguns'], ['Sawed-Off', 1100, 'Shotguns', 'atk'], ['MAG-7', 1300, 'Shotguns', 'def'], ['XM1014', 2000, 'Shotguns'],
  ['Galil AR', 1800, 'Rifles', 'atk'], ['FAMAS', 2050, 'Rifles', 'def'], ['AK-47', 2700, 'Rifles', 'atk'],
  ['M4A1-S', 2900, 'Rifles', 'def'], ['M4A4', 3100, 'Rifles', 'def'], ['SG 553', 3000, 'Rifles', 'atk'], ['AUG', 3300, 'Rifles', 'def'],
  ['SSG 08', 1700, 'Sniper Rifles'], ['AWP', 4750, 'Sniper Rifles'], ['G3SG1', 5000, 'Sniper Rifles', 'atk'], ['SCAR-20', 5000, 'Sniper Rifles', 'def'],
  ['Negev', 1700, 'Heavy'], ['M249', 5200, 'Heavy'],
];
export const CS2_ARMOR = [['Kevlar Vest', 650], ['Kevlar + Helmet', 1000]];

// Economy (MR12). Loss bonus: counter 0..4 (starts at 1 each half): $1400 / 1900 / 2400 / 2900 / 3400,
// +1 after a loss, −1 after a win. Overtime MR3 with $12,500 at the start of each OT half.
export const CS2_RULES = {
  ...DEFAULT_RULES,
  pistolCredits: 800, winReward: 3250, lossRewards: [1400, 1900, 2400, 2900, 3400], lossMode: 'counter', lossStart: 1,
  killReward: 300, plantReward: 800, plantOnlyOnLoss: true, maxCredits: 16000,
  overtimeCredits: 12500, otMode: 'mr3', otHalfRounds: 3, roundsPerHalf: 12, winsNeeded: 13,
  killsWin: 1.0, killsLoss: 0.6, plantWinAtk: 0.6, plantLossAtk: 0.35, keepWin: 0.6, keepLoss: 0.2,
  rifle: 2900, heavyArmor: 1000, lightArmor: 650, smg: 1250, sidearm: 300, abilities: 700, // abilities = grenades (≈ smoke+flash+molly)
  kits: {
    pistolRound: {
      atk: [['Glock-18', 'Kevlar Vest'], ['Glock-18', 'Kevlar Vest'], ['Tec-9', ''], ['P250', ''], ['Glock-18', 'Kevlar Vest']],
      def: [['USP-S', 'Kevlar Vest'], ['USP-S', 'Kevlar Vest'], ['Five-SeveN', ''], ['P250', ''], ['USP-S', 'Kevlar Vest']],
    },
    rifle: { atk: ['AK-47'], def: ['M4A1-S', 'M4A4'] },
    sniper: 'AWP', sniperRoles: ['AWPer'],
    force: { atk: ['Galil AR', 'MAC-10'], def: ['FAMAS', 'MP9'] },
    bonus: { atk: ['MAC-10'], def: ['MP9'] },
    eco: { atk: ['Glock-18', 'P250'], def: ['USP-S', 'P250'] },
    armorFull: 'Kevlar + Helmet', armorLight: 'Kevlar Vest',
  },
};

// Map veto (Valve / ESL style). The decider side is decided by a knife round ('K').
export const CS2_VETO = {
  bo1: [['A', 'ban'], ['B', 'ban'], ['A', 'ban'], ['B', 'ban'], ['A', 'ban'], ['B', 'ban'], ['-', 'decider'], ['K', 'side']],
  bo3: [['A', 'ban'], ['B', 'ban'], ['A', 'pick'], ['B', 'side'], ['B', 'pick'], ['A', 'side'], ['A', 'ban'], ['B', 'ban'], ['-', 'decider'], ['K', 'side']],
  bo5: [['A', 'ban'], ['B', 'ban'], ['A', 'pick'], ['B', 'side'], ['B', 'pick'], ['A', 'side'], ['A', 'pick'], ['B', 'side'], ['B', 'pick'], ['A', 'side'], ['-', 'decider'], ['K', 'side']],
};

// Default tactic text per buy matchup (editable on the page)
export const CS2_PLANS = {
  ...DEFAULT_PLANS,
  'pistol|pistol': 'T: รวม 4-5 คนรัชไซต์เดียวพร้อมแฟลช · CT: เล่น 2-1-2 ยิงหัวด้วย USP-S ไม่ดวลเดี่ยว',
  'full|full': 'แผนหลัก: ใช้ยูทิลิตี้ครบ (สโมคตัดมุม + แฟลช + โมลลี่) เปิดไซต์พร้อมกัน เทรดกันให้ทัน',
  'full|force': 'ศัตรูถือปืนเบา (SMG/ช็อตกัน): เล่นระยะไกล อย่าให้โดนรุมระยะใกล้',
  'full|eco': 'ศัตรูเซฟ: ระวังรัช ไม่เดินเดี่ยว เคลียร์มุมใกล้ อย่าให้ศัตรูเก็บ AK/M4 ไปได้',
  'force|full': 'ฟอร์ซ: ตีเร็วรวมทีม ใช้ SMG/ช็อตกันระยะใกล้ หวังเก็บปืนศัตรู',
  'eco|full': 'เซฟเงิน: ซุ่มมุมใกล้หรือรัชรวมกลุ่มด้วย P250/Deagle ถ้าแพ้แน่ให้เซฟชีวิตเก็บปืน',
  'eco|force': 'ซุ่มมุมใกล้ รวมกลุ่ม ยิงหัวด้วยปืนพก',
  'eco|eco': 'ปืนพกทั้งคู่: รวมกลุ่ม แลกยิงทีละมุม',
};

// CS2 has no agents: the "draft" is your 5 player roles. Icons are small generated badges.
const ROLE_DEFS = [
  ['Entry', 'เปิดไซต์', '#ff6b4a', '⚡'], ['AWPer', 'สไนเปอร์', '#5ab0ff', '◎'], ['IGL', 'ผู้นำทีม', '#ffc94a', '★'],
  ['Support', 'ซัพพอร์ต', '#2fd3a6', '✚'], ['Lurker', 'ลอบหลัง', '#b38bff', '◐'], ['Rifler', 'ไรเฟิล', '#ff9f43', '▲'],
  ['Anchor', 'เฝ้าไซต์', '#6fd0d8', '■'], ['Second AWP', 'สไนเปอร์ 2', '#8fa6ff', '◉'],
];
const badge = (color, sym) => 'data:image/svg+xml;utf8,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#16232f"/>` +
  `<circle cx="32" cy="32" r="22" fill="${color}" opacity=".9"/><text x="32" y="41" font-size="26" text-anchor="middle" fill="#0f1923" font-family="sans-serif" font-weight="700">${sym}</text></svg>`);
export const CS2_ROLES = ROLE_DEFS.map(([id, th, color, sym]) => ({ id, name: id, th, role: th, icon: badge(color, sym) }));

// Grenades = "abilities" in the map planner. kind uses the planner's ability shapes.
export const CS2_GRENADES = [
  { slot: 'smoke', key: 'S', name: 'Smoke Grenade', kind: 'smoke', icon: badge('#b7c4d4', '☁'), desc: 'ควันบังสายตา ~18 วินาที' },
  { slot: 'flash', key: 'F', name: 'Flashbang', kind: 'flash', icon: badge('#fff3a3', '✸'), desc: 'ทำให้ตาบอดชั่วคราว' },
  { slot: 'molly', key: 'M', name: 'Molotov / Incendiary', kind: 'damage', icon: badge('#ff7b3a', '♨'), desc: 'ไฟลุกกันทาง ~7 วินาที' },
  { slot: 'he', key: 'H', name: 'HE Grenade', kind: 'damage', icon: badge('#ff4655', '✹'), desc: 'ระเบิดดาเมจ' },
  { slot: 'decoy', key: 'D', name: 'Decoy Grenade', kind: 'util', icon: badge('#8a9aa8', '◌'), desc: 'หลอกเสียงปืน' },
];

// Active Duty pool (since Premier Season 5, July 2026). Editable in the draft.
export const CS2_POOL = ['de_ancient', 'de_anubis', 'de_cache', 'de_dust2', 'de_inferno', 'de_mirage', 'de_nuke'];

export async function loadCs2Maps() {
  const data = await fetch(`${ICONS}/data/available.json`).then(r => r.json());
  return Object.entries(data.maps || data)
    .filter(([id, m]) => id.startsWith('de_') && !/_night$/.test(id) && m.radar_info && m.radar_paths?.length)
    .map(([id, m]) => {
      const r = m.radar_info;
      const radar = m.radar_paths.find(p => !/lower|upper/.test(p)) || m.radar_paths[0];
      return {
        uuid: id, displayName: m.display_name || id.replace('de_', ''), tacticalDescription: 'A/B Sites',
        displayIcon: radar, splash: m.thumb_paths?.[0] || m.path, listViewIcon: m.thumb_paths?.[0] || m.path,
        radar: { posX: r.pos_x, posY: r.pos_y, scale: r.scale }, infoUrl: r.path,
      };
    }).sort((a, b) => a.displayName.localeCompare(b.displayName));
}

// Spawns and bombsites (0..1 radar coordinates) from the game's overview file
export async function loadCs2Points(map) {
  const txt = await fetch(map.infoUrl).then(r => r.text()).catch(() => '');
  const num = k => { const m = new RegExp(`"${k}"\\s*"(-?[\\d.]+)"`).exec(txt); return m ? +m[1] : null; };
  const pts = [];
  const add = (name, region, kx, ky) => { const x = num(kx), y = num(ky); if (x !== null && y !== null) pts.push({ name, region, x: x * 1000, y: y * 1000 }); };
  add('Spawn', 'Attacker Side', 'TSpawn_x', 'TSpawn_y');
  add('Spawn', 'Defender Side', 'CTSpawn_x', 'CTSpawn_y');
  add('A Site', 'A', 'bombA_x', 'bombA_y');
  add('B Site', 'B', 'bombB_x', 'bombB_y');
  return pts;
}

export async function loadCs2Catalog() {
  const base = await fetch(BASE_WEAPONS).then(r => r.json()).catch(() => []);
  const img = n => base.find(b => b.name === n)?.image || '';
  return {
    weapons: CS2_WEAPONS.map(([name, cost, cat, side]) => ({ name, cost, cat, side, icon: img(name), kill: img(name) })).sort((a, b) => a.cost - b.cost),
    armor: CS2_ARMOR.map(([name, cost]) => ({ name, cost })),
  };
}

globalThis.GAME = {
  id: 'cs2', title: 'CS2', storageKey: 'cs2-eco', nodePrefix: 'cs2-eco-node-g', freePrefix: 'cs2-plan-', namedKey: 'cs2-named-plans',
  planner: 'cs2.html', ecoPage: 'cs2-eco.html',
  rules: CS2_RULES, veto: CS2_VETO, pool: CS2_POOL, plans: CS2_PLANS,
  sides: { atk: 'T (บุก)', def: 'CT (รับ)' },
  unit: 'ผู้เล่น', units: 'บทบาทผู้เล่น', roleFilter: null,
  runSpeed: 250, unitsPerMeter: 39.37, roundTime: 115, // units/s (knife ≈ 250), 1 unit ≈ 1 inch, round 1:55
  kinds: { smoke: 144, flash: 700, damage: 130, recon: 600, util: 80, wall: 0 }, // radius in game units
  durations: { smoke: 18, flash: 2, damage: 7, util: 15 },
  loadMaps: loadCs2Maps, loadPoints: loadCs2Points, loadCatalog: loadCs2Catalog,
  roles: CS2_ROLES, grenades: CS2_GRENADES,
};
