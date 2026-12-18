// Shared top navigation — every page includes <nav class="topnav"></nav> and this module.
const LINKS = [
  ['index.html', 'LoL จัดอันดับดาเมจ'],
  ['team.html', 'LoL จัดทีม 5v5'],
  ['tft.html', 'TFT'],
  ['tft-battle.html', 'TFT จำลองต่อสู้'],
  ['dota.html', 'Dota 2'],
  ['valorant.html', 'Valorant วางแผนแมพ'],
  ['valorant-eco.html', 'Valorant ดราฟ/แผนแมตช์'],
  ['cs2.html', 'CS2 วางแผนแมพ'],
  ['cs2-eco.html', 'CS2 แบน/พิก/แผนแมตช์'],
  ['about.html', 'เกี่ยวกับ'],
];

export function renderNav() {
  const nav = document.querySelector('nav.topnav');
  if (!nav) return;
  const page = location.pathname.split('/').pop() || 'index.html';
  nav.innerHTML = LINKS.map(([href, label]) => `<a href="${href}" class="${href === page ? 'on' : ''}">${label}</a>`).join('');
}

renderNav();
