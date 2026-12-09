// Вкладка «Доступ» (лише власник): адміністратори й журнал дій

import { $, api, esc, fmtDate, notify, state, today } from './core.js';
import { shiftDay } from './appointments.js';

// ----- Доступ: окремі входи адміністраторів і журнал дій (лише власник) -----
const KIND_UA = { owner: 'Власник', admin: 'Адміністратор', master: 'Майстер', unknown: 'невідомий' };
const fmtStamp = (s) => (s ? fmtDate(s.slice(0, 10)) + ' ' + s.slice(11, 16) : '—');
const audit = { from: '', to: '', actor: '', rows: [] };
const auditQuery = () => new URLSearchParams({ from: audit.from, to: audit.to, actor: audit.actor });
export async function renderAccess() {
  const [users, actors] = await Promise.all([api('/api/admin/admin-users'), api('/api/admin/audit/actors')]);
  if (!audit.from) { audit.from = shiftDay(today(), -6); audit.to = today(); }
  $('#view').innerHTML = `
      <h3>Адміністратори</h3>
      <p class="muted">У кожного адміністратора свій логін і пароль, а його дії підписані в журналі нижче. Права — як у вас, крім цієї вкладки: керувати доступом і дивитися журнал можна лише з ключем доступу власника.</p>
      <table><thead><tr><th>Ім'я</th><th>Логін</th><th>Статус</th><th>Останній вхід</th><th></th></tr></thead><tbody>
      ${users.length ? users.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.login)}</td><td>${u.status === 'active' ? 'Активний' : 'Заблоковано'}</td><td>${fmtStamp(u.last_login_at)}</td>
        <td><div class="client-actions"><button class="btn btn-ghost small" type="button" data-au-pass="${u.id}" data-name="${esc(u.name)}">Новий пароль</button>
        <button class="btn btn-ghost small" type="button" data-au-status="${u.id}" data-to="${u.status === 'active' ? 'blocked' : 'active'}" data-name="${esc(u.name)}">${u.status === 'active' ? 'Заблокувати' : 'Розблокувати'}</button>
        <button class="btn btn-ghost small danger" type="button" data-au-del="${u.id}" data-name="${esc(u.name)}">Видалити</button></div></td></tr>`).join('')
        : '<tr><td colspan="5" class="muted">Окремих адміністраторів ще немає. Додайте першого нижче.</td></tr>'}
      </tbody></table>
      <form id="auForm" class="au-form">
        <input class="input" id="auName" placeholder="Ім'я" required minlength="2" maxlength="60">
        <input class="input" id="auLogin" placeholder="Логін латиницею" required minlength="3" maxlength="30" autocomplete="off" autocapitalize="none">
        <input class="input" id="auPass" type="password" placeholder="Пароль, від 8 символів" required minlength="8" maxlength="100" autocomplete="new-password">
        <button class="btn btn-primary" type="submit">Додати адміністратора</button>
      </form>
      <h3 style="margin-top:28px">Журнал дій</h3>
      <p class="muted">Хто й коли що змінював в адмінці: записи, клієнти, розклад, налаштування, входи, відповіді в чаті (без тексту). Зберігається 365 днів.</p>
      <div class="toolbar au-filter">
        <label>Від <input type="date" id="auFrom" value="${audit.from}"></label>
        <label>До <input type="date" id="auTo" value="${audit.to}"></label>
        <select id="auActor" aria-label="Хто"><option value="">Усі</option>${actors.map((a) => {
          const v = a.kind + (a.id != null ? ':' + a.id : '');
          return `<option value="${v}" ${v === audit.actor ? 'selected' : ''}>${esc(a.name)}${a.kind === 'owner' ? '' : ' · ' + (KIND_UA[a.kind] || a.kind)}</option>`;
        }).join('')}</select>
        <button class="btn btn-primary small" type="button" id="auShow">Показати</button>
        <button class="btn btn-ghost small" type="button" id="auCsv">Вивантажити CSV</button>
      </div>
      <div id="auLog"></div>`;

  $('#auForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/admin-users', { method: 'POST', body: { name: $('#auName').value, login: $('#auLogin').value, password: $('#auPass').value } });
      notify('Адміністратора додано. Передайте йому логін і пароль: вхід — вкладка «Адміністратор» на сторінці входу');
      await renderAccess();
    } catch (err) { notify(err.message, true); }
  });
  $('#view').querySelectorAll('[data-au-pass]').forEach((b) => b.addEventListener('click', async () => {
    const password = prompt(`Новий пароль для «${b.dataset.name}» (від 8 символів). Старі входи цього адміністратора закриються.`);
    if (password === null) return;
    try {
      await api('/api/admin/admin-users/' + b.dataset.auPass, { method: 'PUT', body: { password } });
      notify('Пароль змінено');
    } catch (err) { notify(err.message, true); }
  }));
  $('#view').querySelectorAll('[data-au-status]').forEach((b) => b.addEventListener('click', async () => {
    const block = b.dataset.to === 'blocked';
    if (block && !confirm(`Заблокувати «${b.dataset.name}»? Доступ до адмінки закриється одразу.`)) return;
    try {
      await api('/api/admin/admin-users/' + b.dataset.auStatus, { method: 'PUT', body: { status: b.dataset.to } });
      notify(block ? 'Заблоковано' : 'Розблоковано');
      await renderAccess();
    } catch (err) { notify(err.message, true); }
  }));
  $('#view').querySelectorAll('[data-au-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm(`Видалити «${b.dataset.name}»? Доступ закриється одразу, а дії лишаться в журналі.`)) return;
    try {
      await api('/api/admin/admin-users/' + b.dataset.auDel, { method: 'DELETE' });
      notify('Адміністратора видалено');
      await renderAccess();
    } catch (err) { notify(err.message, true); }
  }));
  const readFilter = () => { audit.from = $('#auFrom').value; audit.to = $('#auTo').value; audit.actor = $('#auActor').value; };
  $('#auShow').addEventListener('click', () => { readFilter(); loadAudit(false).catch((err) => notify(err.message, true)); });
  $('#auCsv').addEventListener('click', () => {
    readFilter();
    downloadCsv('/api/admin/audit.csv?' + auditQuery(), `zhurnal-${audit.from || 'all'}-${audit.to || today()}.csv`).catch((err) => notify(err.message, true));
  });
  await loadAudit(false);
}
async function loadAudit(more) {
  const q = auditQuery();
  if (more && audit.rows.length) q.set('before', audit.rows[audit.rows.length - 1].id);
  const r = await api('/api/admin/audit?' + q);
  audit.rows = more ? audit.rows.concat(r.rows) : r.rows;
  $('#auLog').innerHTML = `<table><thead><tr><th>Коли</th><th>Хто</th><th>Дія</th><th>Об'єкт</th></tr></thead><tbody>` +
    (audit.rows.length ? audit.rows.map((x) => `<tr><td>${fmtStamp(x.at)}</td><td>${esc(x.actor_name)}${x.actor_kind === 'owner' ? '' : ` <span class="muted">· ${KIND_UA[x.actor_kind] || ''}</span>`}</td>
        <td>${esc(x.action)}</td><td>${esc(x.target || '—')}</td></tr>`).join('')
      : '<tr><td colspan="4" class="muted">За ці дні дій немає.</td></tr>') +
    '</tbody></table>' + (r.more ? '<button class="btn btn-ghost small" type="button" id="auMore">Показати ще 100</button>' : '');
  if (r.more) $('#auMore').addEventListener('click', () => loadAudit(true).catch((err) => notify(err.message, true)));
}

export async function downloadCsv(url, filename) {
  const r = await fetch(url, { headers: { Authorization: 'Bearer ' + state.token } });
  if (!r.ok) throw new Error('Не вдалося вивантажити файл');
  const href = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
}
