// Вкладка «Клієнти»: список, архів, картка клієнта, курс лікування, фото стоп (згода, порівняння), CSV

import { $, api, esc, fmtDate, isSuper, noShowBadge, notify, schedQ, state, STATUS, today } from './core.js';
import { shrinkPhoto } from './masters.js';

// ----- Клієнти -----
// Дата з бази (UTC, «YYYY-MM-DD HH:MM:SS») у місцевому вигляді ДД.ММ.РРРР
const fmtUtcDate = (s) => (s ? new Date(String(s).replace(' ', 'T') + 'Z').toLocaleDateString('uk-UA') : '—');
export async function renderClients() {
  const arch = isSuper() ? await api('/api/admin/archive-months') : { options: [], months: 0 };
  const archiveOpts = arch.options.map((m) => '<option value="' + m + '"' + (m === arch.months ? ' selected' : '') + '>' + m + ' міс.</option>').join('');
  $('#view').innerHTML = `
      <div class="toolbar">
        <input type="search" id="clientSearch" placeholder="Пошук: імʼя або телефон" value="${esc(state.clientQuery)}" style="flex:1;max-width:340px">
        ${isSuper() ? '<button class="btn btn-ghost small" type="button" id="clientsCsv">Вивантажити в CSV</button>' : ''}
      </div>
      <div class="toolbar">
        <button class="btn ${state.clientsArchived ? 'btn-ghost' : 'btn-primary'} small" type="button" id="clientsActiveBtn">Активні</button>
        <button class="btn ${state.clientsArchived ? 'btn-primary' : 'btn-ghost'} small" type="button" id="clientsArchiveBtn">Архів</button>
        ${isSuper() ? `<label class="muted" style="margin-left:auto">В архів, якщо без змін понад <select id="archiveMonths">${archiveOpts}</select></label>` : ''}
      </div>
      <table>
        <thead><tr><th>Імʼя</th><th>Телефон</th><th>Кабінет</th><th>Візитів</th><th>Останній візит</th><th>Наступний запис</th><th>Нотатка</th><th></th></tr></thead>
        <tbody id="clientRows"></tbody>
      </table>`;
  let timer = null;
  $('#clientSearch').addEventListener('input', (e) => {
    state.clientQuery = e.target.value;
    clearTimeout(timer);
    timer = setTimeout(() => loadClients().catch((err) => notify(err.message, true)), 250);
  });
  await loadClients();
}

// Повне видалення клієнта (картка клієнта або «Видалити» в архіві): що буде видалено + підтвердження 4 цифрами.
// Лише власник і адміністратори (сервер теж перевіряє). Повертає true, якщо видалено.
export async function eraseClient(key) {
  const p = await api('/api/admin/clients/' + key + '/erase-preview');
  const parts = [`записів — ${p.appointments}` + (p.future ? ` (з них майбутніх — ${p.future})` : ''), `фото стоп — ${p.photos}`, p.videos ? `відео — ${p.videos}` : '',
    `відгуків — ${p.reviews}`, `заявок у черзі — ${p.waitlist}`, p.account ? 'кабінет клієнта' : '', p.chats ? 'чат з оператором' : '', p.note ? 'нотатка' : ''].filter(Boolean);
  const typed = prompt(`Видалити всі дані клієнта «${p.name}»?\n\nБуде видалено: ${parts.join(', ')}.\n` +
    'Скасувати це неможливо. У резервних копіях дані зникнуть, коли старі копії видаляться (зазвичай через 30 днів). ' +
    'Анонімний чат на сайті й імена в сертифікатах видаляються окремо.\n\nЩоб підтвердити, введіть останні 4 цифри телефону клієнта:');
  if (typed === null) return false;
  if (typed.trim() !== key.slice(-4)) { notify('Цифри не збігаються — клієнта не видалено', true); return false; }
  await api('/api/admin/clients/' + key, { method: 'DELETE', body: { confirm: typed.trim() } });
  notify('Дані клієнта видалено');
  return true;
}

export async function loadClients() {
  const q = state.clientQuery;
  const list = await api('/api/admin/clients?q=' + encodeURIComponent(q) + (state.clientsArchived ? '&archived=1' : ''));
  if (q !== state.clientQuery || !$('#clientRows')) return; // запит застарів або вкладку вже змінено
  $('#clientRows').innerHTML = list.length
    ? list.map((c) => `<tr>
          <td><button class="link" type="button" data-client="${c.key}">${esc(c.name)}</button>${noShowBadge(c.noshow_streak)}</td>
          <td>${esc(c.phone)}</td>
          <td>${c.account ? `<span class="badge-acc" title="Зареєстрований ${esc(fmtUtcDate(c.account.since))}${c.account.telegram ? ', Telegram підключено' : ''}">кабінет${c.account.telegram ? ' · TG' : ''}${c.account.verified ? '' : ' · номер не підтверджено'}</span>` : '—'}${c.account && !c.visits && !c.next_visit && !c.cancelled && !c.no_shows ? ' <span class="muted">ще не записувався</span>' : ''}</td>
          <td>${c.visits}${c.no_shows ? ` <span class="muted">(не прийшов: ${c.no_shows})</span>` : ''}</td>
          <td>${fmtDate(c.last_visit)}</td>
          <td>${fmtDate(c.next_visit)}</td>
          <td>${c.has_note ? 'є' : '—'}</td>
          <td>${!isSuper() ? '' : c.archived
            ? '<span class="row-actions"><button class="btn btn-ghost small" type="button" data-restore="' + c.key + '">Повернути</button>' +
              '<button class="btn btn-ghost small danger" type="button" data-erase-client="' + c.key + '">Видалити</button></span>'
            : '<button class="btn btn-ghost small" type="button" data-archive-client="' + c.key + '">В архів</button>'}</td>
        </tr>`).join('')
    : `<tr><td colspan="8" class="muted">${q ? 'Нікого не знайдено.' : state.clientsArchived ? 'В архіві нікого немає.' : 'Активних клієнтів немає. Нові зʼявляться після запису чи реєстрації в кабінеті, решта може бути в архіві.'}</td></tr>`;
}

export async function renderClient(key) {
  const c = await api('/api/admin/clients/' + key);
  state.currentClient = key;
  state.currentClientData = c;
  const done = c.appointments.filter((a) => !['cancelled', 'no_show'].includes(a.status) && a.date < today()).length;
  const noShows = c.appointments.filter((a) => a.status === 'no_show').length;
  // неявки поспіль: від найновішого минулого запису назад, до першого візиту
  let streak = 0;
  for (const a of c.appointments) { // відсортовано від нових до старих
    if (a.status === 'cancelled' || (a.date >= today() && a.status !== 'no_show')) continue;
    if (a.status === 'no_show') streak++; else break;
  }
  $('#view').innerHTML = `
      <button class="btn btn-ghost small" type="button" id="clientBack">← До списку клієнтів</button>
      <h3 style="margin:16px 0 4px">${esc(c.name)}</h3>
      <div class="muted">${esc(c.phone)} · візитів: ${done}${noShows ? ` · не прийшов: ${noShows}` : ''} · усього записів: ${c.appointments.length}</div>
      <div class="muted">${c.account ? `Кабінет: зареєстрований ${esc(fmtUtcDate(c.account.since))}, Telegram ${c.account.telegram ? 'підключено' : 'не підключено'}, номер ${c.account.verified ? `підтверджено${c.account.verified_by && c.account.verified_by !== 'telegram' ? ` (${esc(c.account.verified_by)}, після дзвінка)` : ' через Telegram'}` : '<b>не підтверджено</b>'}${c.appointments.length ? '' : '. Ще жодного разу не записувався'}` : 'Кабінету на сайті немає'}</div>
      ${c.account && !c.account.verified && isSuper() ? `<p class="verify-note">Поки номер не підтверджено, клієнт не бачить своїх записів у кабінеті й не отримує знижку на перший візит. Клієнт може підтвердити номер сам через Telegram. Якщо Telegram немає — подзвоніть на ${esc(c.phone)} і, якщо відповіла та сама людина, натисніть кнопку. <button class="btn btn-ghost small" type="button" id="clientVerify">Номер підтверджено дзвінком</button></p>` : ''}
      ${c.account && isSuper() ? `<div class="pw-reset"><button class="btn btn-ghost small" type="button" id="clientPwReset" data-hint="Паролі клієнтів сайт не зберігає (лише незворотний відбиток), тож побачити їх неможливо. Замість цього можна видати тимчасовий пароль: він діє 24 години, а після входу клієнт одразу задає свій.">Скинути пароль кабінету</button><div id="pwResetBox" aria-live="polite"></div></div>` : ''}
      <div class="toolbar client-actions">
        <button class="btn btn-primary small" type="button" id="clientBook">+ Записати</button>
        ${isSuper() ? '<button class="btn btn-ghost small danger" type="button" id="clientErase">Видалити клієнта</button>' : ''}
      </div>
      ${streak >= 2 ? `<div class="warn-box">⚠ Клієнт не прийшов ${streak} рази поспіль. Варто підтвердити наступний запис дзвінком.</div>` : ''}

      <label class="step-label" for="clientNote" style="margin-top:20px">Загальна нотатка про клієнта</label>
      <textarea id="clientNote" class="input" rows="4" maxlength="5000" placeholder="Особливості, рекомендації, домовленості">${esc(c.note)}</textarea>
      <button class="btn btn-primary small" type="button" id="saveClientNote">Зберегти нотатку</button>

      <div id="courseBox"></div>

      <h3 style="margin:28px 0 4px">Фото стану стоп</h3>
      <p class="muted" style="margin:0 0 10px">Бачать лише адміністратор і майстер, який веде клієнта. Фото стискається в браузері, а разом із ним прибираються метадані, зокрема місце зйомки.</p>
      <div class="consent-box">
        <label class="consent-check"><input type="checkbox" id="cpConsentBox" disabled> Клієнт дав згоду на фото стоп</label>
        <div class="muted" id="cpConsentInfo">Перевіряю…</div>
        <div class="consent-print-row"><button class="btn btn-ghost small" type="button" id="cpConsentPrint">Надрукувати згоду для підпису</button>
        <small class="muted">Текст — шаблон, варто перевірити з юристом.</small></div>
      </div>
      <div class="toolbar" id="cpTools">
        <input type="date" id="cpDate" value="${today()}" aria-label="Дата фото" style="max-width:170px">
        <input type="text" id="cpNote" maxlength="300" placeholder="Примітка, наприклад: після 2-ї процедури" aria-label="Примітка до фото" style="flex:1;min-width:200px">
        <label class="btn btn-primary small" id="cpAddBtn">Додати фото<input type="file" id="cpFile" accept="image/jpeg,image/png,image/webp,image/*" hidden disabled></label>
      </div>
      <div id="cmpBar" class="cmp-bar" hidden><span id="cmpHint">Позначте 2 фото, щоб порівняти «до і після».</span><button class="btn btn-primary small" type="button" id="cmpOpen" disabled>Порівняти</button></div>
      <div id="cpList" class="photo-grid"><span class="muted">Завантажую…</span></div>

      <h3 style="margin:28px 0 8px">Історія записів</h3>
      <table>
        <thead><tr><th>Дата</th><th>Час</th><th>Послуга</th><th>Статус</th><th style="width:38%">Нотатка до візиту</th><th></th></tr></thead>
        <tbody>${c.appointments.map((a) => `<tr>
          <td>${fmtDate(a.date)}</td>
          <td>${a.start_time}–${a.end_time}</td>
          <td>${esc(a.service)}</td>
          <td>${STATUS[a.status] || esc(a.status)}</td>
          <td><textarea class="visit-note" rows="1" maxlength="5000" placeholder="Що робили" aria-label="Нотатка до візиту ${fmtDate(a.date)}">${esc(a.note)}</textarea></td>
          <td><button class="btn btn-ghost small" type="button" data-save-visit-note="${a.id}">Зберегти</button></td>
        </tr>`).join('')}</tbody>
      </table>`;
  // наступний кадр: на телефоні таблиця вже стала картками, ширина поля остаточна
  requestAnimationFrame(() => document.querySelectorAll('.visit-note').forEach(fitNote));
  loadClientPhotos(key).catch((err) => { $('#cpList').innerHTML = '<span class="muted">' + esc(err.message) + '</span>'; });
  loadCourse(key).catch(() => {});
}

// Курс лікування: план дат від запису, з якого курс почався
export let currentCourses = [];
const COURSE_STATE = { done: 'відбувся', booked: 'записано', missed: 'пропущено', todo: 'ще не записано' };
async function loadCourse(key) {
  const plans = await api('/api/admin/clients/' + key + '/course');
  currentCourses = plans;
  const box = $('#courseBox');
  if (!box || state.currentClient !== key) return;
  if (!plans.length) { box.innerHTML = ''; return; }
  box.innerHTML = '<h3 style="margin:28px 0 8px">Курс лікування</h3>' + plans.map((p, pi) => `
      <div class="course-card">
        <div class="course-title">«${esc(p.start.service)}» від ${fmtDate(p.start.date)}</div>
        <div class="muted course-sub">Далі ${p.steps.length} × «${esc(p.next_service)}», кожні ${p.interval_days} дн.</div>
        <ol class="course-steps">${p.steps.map((st, si) => `
          <li class="cs-${st.state}">
            <span class="cs-date">≈ ${fmtDate(st.planned)}</span>
            <span class="cs-state">${COURSE_STATE[st.state]}${st.appt ? ': ' + fmtDate(st.appt.date) + ' о ' + st.appt.time : ''}</span>
            ${st.state === 'todo' || st.state === 'missed' ? `<button class="btn btn-ghost small" type="button" data-course-book="${pi}:${si}">Записати</button>` : ''}
          </li>`).join('')}
        </ol>
      </div>`).join('');
}

// Нотатка до візиту розтягується під весь текст, щоб її можна було прочитати повністю
function fitNote(el) {
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 2 + 'px';
}
$('#view').addEventListener('input', (e) => { if (e.target.classList.contains('visit-note')) fitNote(e.target); });
window.addEventListener('resize', () => document.querySelectorAll('.visit-note').forEach(fitNote));

// ----- Порівняння фото «до і після» -----
let currentPhotos = [];
let cmpPicked = [];
// «Запис клієнтів онлайн» у «Розкладі»: зберігається одразу при зміні
$('#view').addEventListener('change', async (e) => {
  if (e.target.id !== 'leadHours' && e.target.id !== 'closedToday') return;
  const body = e.target.id === 'leadHours' ? { lead_hours: Number(e.target.value) } : { closed_today: e.target.checked };
  try {
    const r = await api('/api/admin/booking-limits?' + schedQ(), { method: 'PUT', body });
    if (e.target.id === 'leadHours') notify(`Збережено: клієнти записуються щонайменше за ${r.lead_hours === 24 ? '1 день' : r.lead_hours + ' год'}`);
    else {
      notify(r.closed_today ? 'Онлайн-запис на сьогодні закрито' : 'Онлайн-запис на сьогодні знову відкрито');
      const n = $('#leadNote');
      if (n) n.textContent = r.closed_today ? 'Сьогодні клієнти вже не можуть записатися онлайн. Завтра запис відкриється сам.' : '';
    }
  } catch (err) { notify(err.message, true); }
});
$('#view').addEventListener('change', (e) => {
  if (!e.target.dataset || !e.target.dataset.cmp) return;
  const id = Number(e.target.dataset.cmp);
  if (e.target.checked) {
    cmpPicked.push(id);
    if (cmpPicked.length > 2) { // лишаємо 2 останні позначені
      const drop = cmpPicked.shift();
      const cb = document.querySelector('[data-cmp="' + drop + '"]');
      if (cb) cb.checked = false;
    }
  } else cmpPicked = cmpPicked.filter((x) => x !== id);
  $('#cmpOpen').disabled = cmpPicked.length !== 2;
  $('#cmpHint').textContent = cmpPicked.length === 2 ? 'Обрано 2 фото.' : 'Позначте 2 фото, щоб порівняти «до і після».';
});
export function openCompare(mode = 'slider') {
  const pics = cmpPicked.map((id) => currentPhotos.find((p) => p.id === id)).filter(Boolean)
    .sort((a, b) => (a.taken_on < b.taken_on ? -1 : a.taken_on > b.taken_on ? 1 : a.id - b.id)); // раніше — «до»
  if (pics.length !== 2) return;
  const src = (p) => document.querySelector('[data-photo-img="' + p.id + '"]')?.src || '';
  const [before, after] = pics;
  const cap = (p, label) => label + ' · ' + fmtDate(p.taken_on) + (p.note ? ' · ' + esc(p.note) : '');
  document.querySelector('.cmp-overlay')?.remove();
  const el = document.createElement('div');
  el.className = 'cmp-overlay';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Порівняння фото до і після');
  el.innerHTML = `<div class="cmp-panel">
      <div class="cmp-head">
        <div class="cmp-modes">
          <button type="button" class="btn small ${mode === 'slider' ? 'btn-primary' : 'btn-ghost'}" data-cmp-mode="slider">Повзунок</button>
          <button type="button" class="btn small ${mode === 'side' ? 'btn-primary' : 'btn-ghost'}" data-cmp-mode="side">Поруч</button>
        </div>
        <button type="button" class="btn btn-ghost small" data-cmp-close aria-label="Закрити">✕ Закрити</button>
      </div>
      ${mode === 'side' ? `<div class="cmp-side">
          <figure><img src="${src(before)}" alt="До"><figcaption>${cap(before, 'До')}</figcaption></figure>
          <figure><img src="${src(after)}" alt="Після"><figcaption>${cap(after, 'Після')}</figcaption></figure>
        </div>`
      : `<div class="cmp-slider" style="--pos:50%">
          <img src="${src(before)}" alt="До">
          <img class="cmp-top" src="${src(after)}" alt="Після">
          <div class="cmp-line" aria-hidden="true"></div>
          <span class="cmp-tag cmp-tag-l">До</span><span class="cmp-tag cmp-tag-r">Після</span>
        </div>
        <input type="range" class="cmp-range" min="0" max="100" value="50" aria-label="Межа між фото до і після">
        <div class="cmp-caps"><span>${cap(before, 'До')}</span><span>${cap(after, 'Після')}</span></div>`}
    </div>`;
  document.body.appendChild(el);
  const range = el.querySelector('.cmp-range');
  if (range) range.addEventListener('input', () => el.querySelector('.cmp-slider').style.setProperty('--pos', range.value + '%'));
  el.addEventListener('click', (e) => {
    if (e.target === el || e.target.closest('[data-cmp-close]')) return el.remove();
    const m = e.target.closest('[data-cmp-mode]');
    if (m) openCompare(m.dataset.cmpMode);
  });
  el.querySelector('[data-cmp-close]').focus();
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelector('.cmp-overlay')?.remove(); });

// Згода на фото: без неї додати фото не можна (сервер теж перевіряє)
function applyConsent(c) {
  const box = $('#cpConsentBox');
  if (!box) return;
  box.disabled = false;
  box.checked = c.granted;
  $('#cpFile').disabled = !c.granted;
  $('#cpAddBtn').classList.toggle('is-disabled', !c.granted);
  $('#cpAddBtn').title = c.granted ? '' : 'Спершу позначте згоду клієнта';
  // changed_at у базі — UTC; показуємо дату за Києвом
  const when = c.changed_at ? new Date(c.changed_at.replace(' ', 'T') + 'Z').toLocaleDateString('uk-UA', { timeZone: 'Europe/Kyiv' }) : '';
  $('#cpConsentInfo').textContent = c.granted
    ? `Позначено ${when}, ${c.changed_by}.`
    : c.changed_at
      ? `Згоду відкликано ${when}, ${c.changed_by}. Нові фото додати не можна; наявні видаліть, якщо клієнт просить.`
      : 'Без згоди фото додати не можна. Спершу отримайте згоду клієнта, потім поставте позначку.';
}

// Фото стану стоп: список і самі зображення (з токеном, тому через fetch, а не просте посилання)
export async function loadClientPhotos(key) {
  api('/api/admin/clients/' + key + '/photo-consent').then(applyConsent)
    .catch((err) => { const i = $('#cpConsentInfo'); if (i) i.textContent = err.message; });
  const box = $('#cpList');
  const list = await api('/api/admin/clients/' + key + '/photos');
  currentPhotos = list;
  cmpPicked = [];
  if ($('#cmpBar')) $('#cmpBar').hidden = list.length < 2;
  if (!list.length) { box.innerHTML = '<span class="muted">Фото ще немає. Додайте перше, щоб бачити динаміку лікування.</span>'; return; }
  box.innerHTML = list.map((p) => `<figure class="photo-card">
        <button type="button" class="photo-open" data-open-photo="${p.id}" aria-label="Відкрити фото ${fmtDate(p.taken_on)}"><img data-photo-img="${p.id}" alt="Фото стопи ${fmtDate(p.taken_on)}" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></button>
        <figcaption><strong>${fmtDate(p.taken_on)}</strong>${p.note ? '<br>' + esc(p.note) : ''}<br><span class="muted">${esc(p.master || 'Суперадмін')}</span></figcaption>
        <label class="cmp-pick"><input type="checkbox" data-cmp="${p.id}"> порівняти</label>
        ${p.can_delete ? `<button class="btn btn-ghost small danger" type="button" data-del-photo="${p.id}">Видалити</button>` : ''}
      </figure>`).join('');
  const bar = $('#cmpBar');
  if (bar) bar.hidden = list.length < 2;
  await Promise.all(list.map(async (p) => {
    try {
      const r = await fetch('/api/admin/client-photos/' + p.id + '/file', { headers: { Authorization: 'Bearer ' + state.token } });
      if (!r.ok) throw new Error();
      const img = box.querySelector('[data-photo-img="' + p.id + '"]');
      if (img) img.src = URL.createObjectURL(await r.blob());
    } catch { /* картка лишиться з порожнім місцем, список працює */ }
  }));
}

// Позначка або відкликання згоди
$('#view').addEventListener('change', async (e) => {
  if (e.target.id !== 'cpConsentBox' || !state.currentClient) return;
  const box = e.target;
  const granted = box.checked;
  if (!granted && !confirm('Відкликати згоду? Нові фото додати буде не можна. Наявні фото лишаться — видаліть їх, якщо клієнт просить.')) {
    box.checked = true;
    return;
  }
  box.disabled = true;
  try {
    applyConsent(await api('/api/admin/clients/' + state.currentClient + '/photo-consent', { method: 'PUT', body: { granted } }));
    notify(granted ? 'Згоду позначено' : 'Згоду відкликано');
  } catch (err) {
    box.checked = !granted;
    box.disabled = false;
    notify(err.message, true);
  }
});

// Завантаження: фото стискається в JPEG 1600 пікселів (це прибирає метадані), далі йде на сервер
$('#view').addEventListener('change', async (e) => {
  if (e.target.id !== 'cpFile' || !e.target.files[0] || !state.currentClient) return;
  const input = e.target;
  const date = $('#cpDate').value;
  const note = $('#cpNote').value.trim();
  try {
    if (!date) throw new Error('Вкажіть дату фото');
    notify('Завантажую фото…');
    const blob = await shrinkPhoto(input.files[0], 1600);
    if (!blob) throw new Error('Не вдалося обробити фото. Спробуйте JPEG або PNG');
    const r = await fetch('/api/admin/clients/' + state.currentClient + '/photos?date=' + encodeURIComponent(date) + '&note=' + encodeURIComponent(note), {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg', Authorization: 'Bearer ' + state.token },
      body: blob,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Не вдалося зберегти фото');
    $('#cpNote').value = '';
    notify('Фото збережено');
    await loadClientPhotos(state.currentClient);
  } catch (err) {
    notify(err.message, true);
  } finally {
    input.value = '';
  }
});

export async function downloadClientsCsv() {
  const r = await fetch('/api/admin/clients.csv', { headers: { Authorization: 'Bearer ' + state.token } });
  if (!r.ok) throw new Error('Не вдалося вивантажити файл');
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `clients-${today()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
