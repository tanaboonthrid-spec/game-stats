// "How to use" guide: opens once on the first visit of a page, then from the ❔ button.
// usage: import { registerGuide } from './guide.js'; registerGuide('page-id', 'title', [['step title', 'text'], ...]);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function registerGuide(id, title, steps) {
  const key = 'guide-seen-' + id;
  const dlg = document.createElement('dialog');
  dlg.className = 'guide';
  dlg.innerHTML = `<div class="g-body"><h3>❔ ${esc(title)}</h3>
    <ol>${steps.map(([h, t]) => `<li><b>${esc(h)}</b><span>${esc(t)}</span></li>`).join('')}</ol>
    <div class="g-foot"><label><input type="checkbox" checked> ไม่ต้องแสดงอัตโนมัติอีก</label><button type="button" class="g-ok">เข้าใจแล้ว เริ่มใช้งาน</button></div></div>`;
  document.body.append(dlg);
  const btn = document.createElement('button');
  btn.className = 'guide-fab';
  btn.type = 'button';
  btn.title = 'วิธีใช้หน้านี้';
  btn.textContent = '❔ วิธีใช้';
  document.body.append(btn);
  const close = () => { if (dlg.querySelector('input').checked) localStorage.setItem(key, '1'); dlg.close(); };
  btn.onclick = () => dlg.showModal();
  dlg.querySelector('.g-ok').onclick = close;
  dlg.addEventListener('click', e => { if (e.target === dlg) close(); });
  if (!localStorage.getItem(key)) setTimeout(() => dlg.showModal(), 600);
}
