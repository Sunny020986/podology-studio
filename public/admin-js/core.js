// Адмінка: спільне — пошук елементів, екранування, дати, статуси, стан, запити до сервера (api), повідомлення, друк

// Стан, який змінюють кілька модулів (вхід, вибраний майстер, відкритий клієнт тощо)
export const state = {};
// Що робити, коли сервер відповів 401: login.js підставляє сюди logout. core.js нічого не імпортує —
// інакше модулі, що користуються $ і api, виконались би раніше за нього
export const hooks = { unauthorized: () => {} };

export const $ = (s) => document.querySelector(s);
// Телефон: кожна таблиця адмінки стає картками. Підпис клітинки береться із заголовка колонки.
const cardifyTables = (root) => {
  root.querySelectorAll('table').forEach((t) => {
    if (t.querySelector('.hours-head') || (t.classList.contains('card-table') && !t.classList.contains('auto-cards'))) return;
    const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    if (!heads.length) return;
    t.classList.add('card-table', 'auto-cards');
    t.querySelectorAll('tbody tr').forEach((tr) => {
      [...tr.children].forEach((td, i) => {
        if (td.dataset.cv || td.colSpan > 1) return;
        td.dataset.cv = '1';
        if (!heads[i]) return;
        td.dataset.label = heads[i];
        // Вміст клітинки — в одну обгортку, щоб підпис і значення стояли поруч
        const box = document.createElement('div');
        box.className = 'cv';
        while (td.firstChild) box.appendChild(td.firstChild);
        td.appendChild(box);
      });
    });
  });
};
new MutationObserver(() => { const v = document.getElementById('view'); if (v) cardifyTables(v); })
  .observe(document.documentElement, { childList: true, subtree: true });
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const today = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};
export const STATUS = { new: 'Нова', confirmed: 'Підтверджено', done: 'Відбувся', no_show: 'Не прийшов', cancelled: 'Скасовано' };
const AFTER_START = ['done', 'no_show'];
// Чи почався запис: «Відбувся» і «Не прийшов» доступні лише після цього
const started = (a) => {
  const d = new Date();
  const now = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  return a.date < today() || (a.date === today() && a.start_time <= now);
};
export const statusOptions = (a) => Object.entries(STATUS)
  .filter(([k]) => started(a) || !AFTER_START.includes(k) || k === a.status)
  .map(([k, v]) => `<option value="${k}" ${k === a.status ? 'selected' : ''}>${v}</option>`).join('');
// Позначка, якщо клієнт не прийшов 2 і більше разів поспіль
// Ціна запису: до сплати й знижка (перший візит, за друга, від адміністратора)
const DISC_KIND = { first: 'перший візит', invited: 'запрошений друг', friend: 'за друга', manual: 'від адміна' };
export const priceCell = (r) => {
  if (!(r.price_uah > 0)) return esc(r.price_note || '—');
  return r.discount_pct ? `<b>${r.price_uah} грн</b> <span class="muted">(${r.price_full_uah} − ${r.discount_pct}%, ${DISC_KIND[r.discount_kind] || 'знижка'})</span>` : `${r.price_uah} грн`;
};
export const noShowBadge = (n) => (n >= 2 ? ` <span class="badge-warn" title="Клієнт не прийшов ${n} рази поспіль">⚠ неявок поспіль: ${n}</span>` : '');
// Відповідь клієнта кнопками під нагадуванням у Telegram
export const clientMarks = (a) => (a.client_declined_at
  ? ' <span class="badge-warn" title="Клієнт натиснув у Telegram, що не прийде. Запис не скасовано: скасуйте його, щоб звільнити час">⚠ попередив, що не прийде</span>'
  : a.client_confirmed_at ? ' <span class="badge-ok" title="Клієнт підтвердив візит кнопкою в Telegram">✓ підтвердив візит</span>' : '');
export const DAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
export const DAYS = ['Понеділок', 'Вівторок', 'Середа', 'Четвер', "П'ятниця", 'Субота', 'Неділя'];

state.token = sessionStorage.getItem('adminToken') || '';
state.ws = null;
state.currentConv = null;
state.blockDate = today();
state.clientQuery = '';
state.clientsArchived = false; // вкладка «Клієнти»: показувати архів замість активних
state.currentClient = null;
state.currentClientData = null; // картка відкритого клієнта (для «Записати» та інших дій)
// Хто увійшов: суперадмін (керує всім) або майстер (бачить лише своє)
state.me = { role: 'super' };
state.masters = [];          // для суперадміна: усі майстри для вибору у вкладках
state.apptMaster = '';       // «Записи»: фільтр за майстром ('' = усі)
state.schedMaster = null;    // «Розклад»: чий графік (години, перерви, блокування) редагуємо
state.statsMaster = '';      // «Статистика»: '' = увесь кабінет
export const MASTER_TABS = ['appointments', 'clients', 'videos', 'schedule'];
export const isSuper = () => state.me.role === 'super';

export const schedMasterId = () => (isSuper() ? (state.schedMaster || state.masters.find((m) => m.status === 'active')?.id || state.masters[0]?.id) : state.me.master.id);
export const schedQ = () => (isSuper() ? 'masterId=' + schedMasterId() : '');
export function masterSelect(id, value, allLabel) {
  if (!isSuper()) return '';
  return '<label>Майстер <select id="' + id + '">' + (allLabel ? '<option value="">' + allLabel + '</option>' : '') +
    state.masters.map((m) => '<option value="' + m.id + '"' + (String(m.id) === String(value) ? ' selected' : '') + '>' + esc(m.name) +
      (m.status === 'blocked' ? ' (заблоковано)' : '') + '</option>').join('') + '</select></label>';
}
export const fmtDate = (d) => (d ? d.split('-').reverse().join('.') : '—');

export async function api(path, opts = {}) {
  const r = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + state.token },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) {
    // relogin — сесія справжня, але відкрита в мережі кабінету, а зараз ви в інтернеті: потрібен вхід з кодом
    hooks.unauthorized(data.relogin ? data.error : '');
    throw new Error(data.error || 'Сесія завершилась. Увійдіть ще раз');
  }
  if (!r.ok) throw new Error(data.error || 'Помилка сервера');
  return data;
}

export function notify(text, isError) {
  const n = $('#notice');
  n.textContent = text;
  n.className = 'notice ' + (isError ? 'error' : 'ok');
  setTimeout(() => { if (n.textContent === text) n.textContent = ''; }, 4000);
}

export function printHtml(html) {
  const area = $('#printArea');
  area.innerHTML = html;
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); area.innerHTML = ''; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);
}
