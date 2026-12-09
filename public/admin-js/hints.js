// Підказки: наведіть мишку й потримайте 1 секунду (або фокус з клавіатури; на телефоні — значок «?»)

// ----- Підказки: наведіть мишку й потримайте 1 секунду (або фокус з клавіатури; на телефоні — значок «?») -----
// Елемент із data-hint="текст" показує підказку; data-seo="1" додає позначку «🔍 Корисно для SEO».
export const HINT = {
  svcName: 'Назва — це заголовок окремої сторінки послуги й рядок у результатах Google. Пишіть так, як шукають клієнти: «Видалення врослого нігтя», а не скорочення чи внутрішні назви.',
  svcDesc: 'Короткий опис (до 300 символів) видно на картці послуги на головній, а Google часто показує його під заголовком у пошуку. Найкраще 1–2 речення: що робимо і кому це потрібно.',
  svcDetails: 'Основний текст окремої сторінки послуги. Google краще показує сторінки, де справді пояснено: як проходить процедура, скільки триває, кому потрібна, що робити після. Пишіть своїми словами, абзаци розділяйте порожнім рядком.',
  svcPage: 'Відкрити сторінку цієї послуги так, як її бачать клієнти й Google.',
};
const HINT_FIELDS = {
  name: { seo: 1, text: 'Назва кабінету входить у заголовок головної сторінки в Google («Назва: онлайн-запис до подолога») і в службову розмітку для Google Карт.' },
  tagline: { text: 'Короткий рядок над великим заголовком на головній, наприклад «Подологія · запис онлайн».' },
  owner_legal: { text: 'Обов\'язково для сторінки «Обробка персональних даних»: хто відповідає за дані клієнтів.' },
  city: { seo: 1, text: 'Місто потрапляє в опис сайту в Google, у розмітку для Google Карт і в заголовки сторінок послуг («Послуга — Місто»). Без нього Google гірше розуміє, де ви працюєте.' },
  address: { seo: 1, text: 'Адреса є в описі сайту й у розмітці для Google Карт. Радять писати її так само, як у профілі компанії в Google, щоб Google не плутав, що це той самий кабінет.' },
  phone: { seo: 1, text: 'Телефон є в описі сайту й у розмітці для Google Карт. Варто вказати той самий номер, що й у профілі компанії в Google.' },
  site_url: { seo: 1, text: 'Публічна адреса сайту з https://. З неї будуються канонічна адреса (яку Google вважає головною), карта сайту й посилання в Telegram. Поки її немає, береться адреса, з якої відкрили сторінку.' },
  review_url: { seo: 1, text: 'Відгуки в Google Картах впливають на те, як високо кабінет показується в місцевому пошуку. Посилання буде на кнопці на сайті, у повідомленні бота після візиту й після відгуку на сайті.' },
  master_name: { text: 'Ім\'я в блоці «Про майстра» на головній.' },
  master_about: { seo: 1, text: 'Для медичних послуг Google зважає, чи видно, хто їх надає і яка в нього кваліфікація. Досвід, навчання й сертифікати своїми словами можуть допомогти.' },
  faq: { seo: 1, text: 'Питання видно на головній, а для Google додається спеціальна розмітка «питання — відповідь». Пишіть так, як питають клієнти: «Чи боляче видаляти врослий ніготь?»' },
  stat_years: { text: 'Число в лічильнику на головній. Лише правдиві дані: вигадані цифри шкодять довірі.' },
  stat_clients: { text: 'Число в лічильнику на головній. Лише правдиві дані: вигадані цифри шкодять довірі.' },
};
const TAB_HINTS = {
  appointments: 'Записи: таблиця, день або тиждень; новий запис, «Закрити день», черга очікування, друзі клієнтів.',
  clients: 'Клієнти: історія візитів, нотатки, фото стоп, кабінет на сайті, архів.',
  chat: 'Повідомлення клієнтів із сайту. Червоне число — непрочитані діалоги.',
  videos: 'Фото й відео стоп, які клієнти надіслали з кабінету. Видаляються самі через 90 днів.',
  schedule: 'Робочі години, перерви, блокування й правила запису для кожного майстра.',
  services: 'Послуги: назви, ціни, тривалість і тексти окремих сторінок послуг для Google.',
  materials: 'Залишки матеріалів і списання після візиту.',
  certificates: 'Подарункові сертифікати: випуск, використання, скасування, друк.',
  stats: 'Записи, дохід, неявки, відвідування сайту, повторні клієнти, пікові години.',
  reviews: 'Відгуки клієнтів: на сайті з\'являються лише схвалені.',
  tips: 'Поради з догляду за стопами. Кожна опублікована порада — окрема сторінка, яку може знайти Google.',
  masters: 'Майстри: входи, блокування, фото й опис на сайті.',
  studio: 'Назва, контакти, тексти сайту, знижки, Telegram-бот.',
  access: 'Адміністратори та журнал дій персоналу. Бачить лише власник.',
};
const TIP_FIELDS = {
  tipTitle: { seo: 1, text: 'Заголовок поради — це заголовок сторінки в Google. Пишіть як питання чи запит клієнта: «Як доглядати за стопами при діабеті».' },
  tipSummary: { seo: 1, text: 'Короткий опис видно на картці поради на сайті, а Google часто показує його під заголовком у пошуку. 1–2 речення.' },
  tipBody: { seo: 1, text: 'Основний текст сторінки. Корисні, перевірені поради своїми словами — те, що Google цінує найбільше. Абзаци розділяйте порожнім рядком.' },
  tipPublished: { seo: 1, text: 'Лише опубліковані поради видно на сайті й у карті сайту для Google. Чернетки бачите тільки ви.' },
};
// Розставити data-hint полям за назвами (форма «Кабінет») і за id (форма поради)
export function applyHints(root = document) {
  for (const [name, h] of Object.entries(HINT_FIELDS)) {
    const label = root.querySelector(`[name="${name}"]`)?.closest('label');
    if (label) { label.dataset.hint = h.text; if (h.seo) label.dataset.seo = '1'; }
  }
  for (const [id, h] of Object.entries(TIP_FIELDS)) {
    const el = root.querySelector('#' + id);
    const label = el && (root.querySelector(`label[for="${id}"]`) || el.closest('label'));
    if (label) { label.dataset.hint = h.text; if (h.seo) label.dataset.seo = '1'; }
  }
  // Значок «?» біля підписів з підказкою: на телефоні наведення немає, тож підказку відкриває дотик до значка
  root.querySelectorAll('label[data-hint], summary[data-hint]').forEach((l) => {
    if (l.querySelector(':scope > .hint-q')) return;
    const q = document.createElement('button');
    q.type = 'button';
    q.className = 'hint-q' + (l.dataset.seo ? ' seo' : '');
    q.textContent = l.dataset.seo ? '🔍' : '?';
    q.setAttribute('aria-label', (l.dataset.seo ? 'Корисно для SEO. ' : 'Підказка. ') + l.dataset.hint);
    const head = l.querySelector(':scope > span');
    (head || l).appendChild(q);
  });
}
const hintBox = document.createElement('div');
hintBox.className = 'hint-tip';
hintBox.id = 'hintTip';
hintBox.setAttribute('role', 'tooltip');
hintBox.hidden = true;
document.body.appendChild(hintBox);
let hintTimer = null, hintPending = null, hintFor = null;
function showHint(el) {
  const text = el.dataset.hint || el.closest('[data-hint]')?.dataset.hint;
  if (!text) return;
  const seo = (el.dataset.seo || el.closest('[data-hint]')?.dataset.seo) === '1';
  hintBox.innerHTML = (seo ? '<b class="hint-seo">🔍 Корисно для SEO</b>' : '') + '<span></span>';
  hintBox.querySelector('span').textContent = text;
  hintBox.hidden = false;
  const r = el.getBoundingClientRect(), W = document.documentElement.clientWidth, H = window.innerHeight;
  const bw = Math.min(320, W - 24);
  hintBox.style.maxWidth = bw + 'px';
  const bh = hintBox.offsetHeight;
  const left = Math.max(12, Math.min(r.left, W - hintBox.offsetWidth - 12));
  const below = r.bottom + 8 + bh < H;
  hintBox.style.left = left + 'px';
  hintBox.style.top = (below ? r.bottom + 8 : Math.max(8, r.top - bh - 8)) + 'px';
  hintBox.classList.toggle('above', !below);
  hintFor = el;
  el.setAttribute('aria-describedby', 'hintTip');
}
function hideHint() {
  clearTimeout(hintTimer); hintTimer = null; hintPending = null;
  hintBox.hidden = true;
  if (hintFor) hintFor.removeAttribute('aria-describedby');
  hintFor = null;
}
const HINT_DELAY = 1000;
document.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return;
  const el = e.target.closest('[data-hint]');
  if (!el || el === hintFor || el === hintPending) return;
  hideHint();
  hintPending = el;
  hintTimer = setTimeout(() => { hintPending = null; showHint(el); }, HINT_DELAY);
});
document.addEventListener('pointerout', (e) => {
  if (e.pointerType !== 'mouse') return;
  const el = e.target.closest('[data-hint]');
  if (el && !el.contains(e.relatedTarget)) hideHint();
});
document.addEventListener('focusin', (e) => {
  const el = e.target.closest('[data-hint]');
  if (!el || e.target.classList.contains('hint-q')) return;
  hideHint();
  hintPending = el;
  hintTimer = setTimeout(() => { hintPending = null; showHint(el); }, HINT_DELAY);
});
document.addEventListener('focusout', (e) => { if (e.target.closest('[data-hint]')) hideHint(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideHint(); });
window.addEventListener('scroll', hideHint, { passive: true, capture: true });
// Дотик / клік по значку «?» — показати одразу (і сховати повторним дотиком)
document.addEventListener('click', (e) => {
  const q = e.target.closest('.hint-q');
  if (!q) { if (!hintBox.hidden && !e.target.closest('.hint-tip')) hideHint(); return; }
  e.preventDefault(); e.stopPropagation();
  const host = q.closest('[data-hint]');
  if (hintFor === host && !hintBox.hidden) return hideHint();
  hideHint();
  showHint(host);
}, true);
// Підказки до вкладок і кнопок шапки
document.querySelectorAll('.tabs [data-tab]').forEach((b) => { if (TAB_HINTS[b.dataset.tab]) b.dataset.hint = TAB_HINTS[b.dataset.tab]; });
if (document.getElementById('onlineBtn')) document.getElementById('onlineBtn').dataset.hint = 'Хто зараз на сайті (клієнти з кабінетом — з іменем) і хто з персоналу в адмінці. Нічого не зберігається.';
if (document.getElementById('soundBtn')) document.getElementById('soundBtn').dataset.hint = 'Звук нових записів, повідомлень і фото від клієнтів у цьому браузері.';
document.querySelector('.tabs [data-tab="tips"]')?.setAttribute('data-seo', '1');
