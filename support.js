// Support / donation box (about.html#support).
// Fill in the channels you want to show; empty ones stay hidden.
//   promptpayQr: link to an image of your PromptPay QR (e.g. upload it to the repo as images/promptpay.png)
//   kofi / buymeacoffee: your page link
export const SUPPORT = {
  promptpayQr: '',
  kofi: '',
  buymeacoffee: '',
};

const box = document.querySelector('#support-box');
if (box) {
  const safe = u => (/^(https:\/\/|images\/)[\w./?=&%-]+$/.test(u) ? u : '');
  const items = [];
  if (safe(SUPPORT.promptpayQr)) items.push(`<figure><img src="${safe(SUPPORT.promptpayQr)}" alt="PromptPay QR" width="200"><figcaption>สแกนโอนผ่าน PromptPay</figcaption></figure>`);
  if (safe(SUPPORT.kofi)) items.push(`<a class="btn" href="${safe(SUPPORT.kofi)}" rel="noopener">☕ Ko-fi</a>`);
  if (safe(SUPPORT.buymeacoffee)) items.push(`<a class="btn" href="${safe(SUPPORT.buymeacoffee)}" rel="noopener">☕ Buy Me a Coffee</a>`);
  box.innerHTML = items.length
    ? `<p>เว็บนี้ใช้ฟรี ถ้าชอบและอยากให้มีฟีเจอร์ใหม่ๆ สนับสนุนได้ที่นี่ ขอบคุณมากครับ 🙏</p><div class="support-items">${items.join('')}</div>`
    : `<p>ช่องทางสนับสนุนจะเปิดเร็วๆ นี้ ระหว่างนี้ช่วยได้ด้วยการแชร์เว็บให้เพื่อน หรือกด ⭐ ที่
       <a href="https://github.com/tanaboonthrid-spec/game-stats" rel="noopener">GitHub ของโปรเจกต์</a></p>`;
}
