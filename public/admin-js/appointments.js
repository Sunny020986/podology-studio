// Вкладка «Записи»: список, архів, черга очікування, друзі клієнтів, друк розкладу, «Закрити день», «Майстер не вийде»

import { $, api, clientMarks, esc, fmtDate, isSuper, masterSelect, noShowBadge, notify, priceCell, printHtml, state, statusOptions, today } from './core.js';
import { renderApptForm, weekdayOf } from './appt-form.js';
import { renderCalendar } from './calendar.js';

// ----- Записи -----
// Вкладка показує поточні й майбутні записи. Минулі не видаляються: вони в архіві
state.apptArchive = false;
state.apptWaitlist = false; // показати список очікування замість записів
state.apptFriends = false;  // показати «Друзі клієнтів» (лише суперадмін)
export const shiftDay = (s, n) => {
  const d = new Date(s + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};

const WAIT_STATUS = { waiting: 'Чекає', notified: 'Повідомлено' };
// Червоний сигнал (1 см, пульсує раз на 5 с): нові клієнти в черзі очікування, яких ще ніхто не переглянув
let waitNew = 0;
export async function updateWaitCount() {
  try {
    const { count } = await api('/api/admin/waitlist/new-count');
    waitNew = count;
    const sig = $('#waitSignal');
    if (sig) { sig.textContent = count; sig.hidden = !count; }
    const btn = $('#apptWaitBtn');
    if (btn) {
      const old = btn.querySelector('.wait-signal');
      if (count && !old) btn.insertAdjacentHTML('beforeend', ` <span class="wait-signal" title="Нові клієнти в черзі">${count}</span>`);
      else if (count && old) old.textContent = count;
      else if (!count && old) old.remove();
    }
  } catch { /* не критично */ }
}
setInterval(() => { if (state.token && !document.hidden) updateWaitCount(); }, 60000);
export async function renderWaitlist() {
  const list = await api('/api/admin/waitlist'); // відкрили список — нові заявки стають переглянутими
  $('#view').innerHTML = apptToolbar() +
    '<p class="muted">Клієнти, яким не вистачило вільного часу. Коли час звільняється, бот повідомляє першого в черзі. Якщо в клієнта немає Telegram, повідомлення приходить вам, щоб зателефонувати.</p>' +
    '<table><thead><tr><th>Дата</th><th>Послуга</th><th>Майстер</th><th>Клієнт</th><th>Телефон</th><th>Telegram</th><th>Статус</th><th></th></tr></thead><tbody>' +
    (list.length ? list.map((w) => '<tr' + (w.is_new ? ' class="wait-new"' : '') + '><td>' + (w.is_new ? '<span class="badge-new">нова</span> ' : '') + fmtDate(w.date) + '</td><td>' + esc(w.service) + '</td><td>' + esc(w.master || 'будь-хто') + '</td><td>' + esc(w.name) + '</td><td>' + esc(w.phone) + '</td>' +
      '<td>' + (w.telegram ? 'так' : '—') + '</td><td>' + (WAIT_STATUS[w.status] || esc(w.status)) + '</td>' +
      '<td><button class="btn btn-ghost small danger" type="button" data-del-wait="' + w.id + '">Прибрати</button></td></tr>').join('')
      : '<tr><td colspan="8" class="muted">У черзі нікого немає.</td></tr>') + '</tbody></table>';
  updateCloseDayCount();
  updateWaitCount();
}
// «Друзі клієнтів»: кого привели клієнти, кому передзвонити, чи прийшов друг і чи нараховано знижку тому, хто привів
const FR_REWARD = { none: '—', available: 'є, ще не використана', used: 'використана' };
export async function renderFriendInvites() {
  const list = await api('/api/admin/friend-invites');
  const how = (f) => (f.kind === 'lead' ? '<b>Передзвонити й записати</b>' : f.appt_date ? `Записано на ${fmtDate(f.appt_date)} ${esc(f.appt_time || '')}` + (f.appt_status === 'cancelled' ? ' (скасовано)' : f.appt_status === 'no_show' ? ' (не прийшов)' : '') : 'Запис видалено');
  const status = (f) => (f.removed ? 'Прибрано' : f.came ? '✓ Прийшов' : 'Ще не прийшов');
  $('#view').innerHTML = apptToolbar() +
    '<p class="muted">Друзі, яких клієнти додали під час запису чи в кабінеті. Поки друг не прийшов (візит «Відбувся»), клієнт не може запросити нового на його місце. Коли друг прийшов, клієнт, який його привів, отримує знижку на наступний запис (відсоток — як на перший візит). «Прибрати» — якщо друг відмовився: місце звільняється, без знижки.</p>' +
    '<table><thead><tr><th>Коли</th><th>Хто привів</th><th>Друг</th><th>Телефон</th><th>Запис</th><th>Статус</th><th>Знижка тому, хто привів</th><th></th></tr></thead><tbody>' +
    (list.length ? list.map((f) => '<tr><td>' + esc(new Date(String(f.created_at).replace(' ', 'T') + 'Z').toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' })) + '</td><td>' + esc(f.referrer) + '</td><td>' + esc(f.friend) + '</td>' +
      '<td><a href="tel:' + esc(f.phone.replace(/[^\d+]/g, '')) + '">' + esc(f.phone) + '</a></td><td>' + how(f) + '</td><td>' + status(f) + '</td>' +
      '<td>' + (FR_REWARD[f.reward] || '—') + (f.reward === 'used' && f.reward_date ? ' (' + fmtDate(f.reward_date) + ')' : '') + '</td><td>' +
      (!f.removed && !f.came && f.kind === 'lead' ? '<button class="btn btn-primary small" type="button" data-fr-book="' + f.id + '">Записати</button> ' : '') +
      (!f.removed && !f.came ? '<button class="btn btn-ghost small danger" type="button" data-fr-del="' + f.id + '">Прибрати</button>' : '') +
      '</td></tr>').join('')
      : '<tr><td colspan="8" class="muted">Клієнти ще нікого не запрошували.</td></tr>') + '</tbody></table>';
  lastFriendInvites = list;
  updateCloseDayCount();
}
export let lastFriendInvites = [];
export const apptToolbar = () => `
      <div class="toolbar">
        <button class="btn btn-primary small" type="button" id="apptNew">+ Новий запис</button>
        <button class="btn btn-ghost small" type="button" id="apptCloseDay">Закрити день <span class="count-badge" id="closeDayCount" hidden></span></button>
        ${isSuper() ? '<button class="btn btn-ghost small" type="button" id="apptAbsence">Майстер не вийде</button>' : ''}
        <span class="seg" role="group" aria-label="Вигляд">
          <button class="btn ${state.apptView === 'table' ? 'btn-primary' : 'btn-ghost'} small" type="button" id="viewTable">Таблиця</button>
          <button class="btn ${state.apptView === 'day' ? 'btn-primary' : 'btn-ghost'} small" type="button" id="viewDay">День</button>
          <button class="btn ${state.apptView === 'week' ? 'btn-primary' : 'btn-ghost'} small" type="button" id="viewWeek">Тиждень</button>
        </span>
        ${state.apptView !== 'table' ? masterSelect('apptMaster', state.apptMaster, state.apptView === 'week' ? '' : 'Усі майстри') : ''}
      </div>
      ${state.apptView !== 'table' ? '' : `<div class="toolbar">
        <button class="btn ${!state.apptArchive && !state.apptWaitlist && !state.apptFriends ? 'btn-primary' : 'btn-ghost'} small" type="button" id="apptUpcoming">Поточні і майбутні</button>
        <button class="btn ${state.apptArchive && !state.apptWaitlist && !state.apptFriends ? 'btn-primary' : 'btn-ghost'} small" type="button" id="apptArchiveBtn">Архів</button>
        <button class="btn ${state.apptWaitlist ? 'btn-primary' : 'btn-ghost'} small" type="button" id="apptWaitBtn">Черга очікування${waitNew ? ` <span class="wait-signal" title="Нові клієнти в черзі">${waitNew}</span>` : ''}</button>
        ${isSuper() ? `<button class="btn ${state.apptFriends ? 'btn-primary' : 'btn-ghost'} small" type="button" id="apptFriendsBtn">Друзі клієнтів</button>` : ''}
        ${state.apptWaitlist || state.apptFriends ? '' : masterSelect('apptMaster', state.apptMaster, 'Усі майстри')}
      </div>`}`;

export let lastApptRows = [];
export async function renderAppointments() {
  if (state.closeDay) return renderCloseDay();
  if (state.absence) return renderAbsence();
  if (state.apptForm) return renderApptForm();
  if (state.apptView !== 'table') return renderCalendar();
  if (state.apptWaitlist) return renderWaitlist();
  if (state.apptFriends) return renderFriendInvites();
  const [from, to] = state.apptArchive ? ['2000-01-01', shiftDay(today(), -1)] : [today(), '2999-12-31'];
  $('#view').innerHTML = `${apptToolbar()}
      <table>
        <thead><tr><th>Дата</th><th>Час</th><th>Послуга</th>${isSuper() ? '<th>Майстер</th>' : ''}<th>Клієнт</th><th>Телефон</th><th>Коментар клієнта</th><th>Ціна</th><th>Статус</th></tr></thead>
        <tbody id="apptRows"></tbody>
      </table>`;
  let rows = await api(`/api/admin/appointments?from=${from}&to=${to}` + (isSuper() && state.apptMaster ? '&masterId=' + state.apptMaster : ''));
  if (state.apptArchive) rows = rows.slice().reverse(); // в архіві найновіші зверху
  lastApptRows = rows;
  updateCloseDayCount();
  $('#apptRows').innerHTML = rows.length
    ? rows.map((r) => `<tr>
          <td>${fmtDate(r.date)}</td>
          <td>${r.start_time}–${r.end_time}</td>
          <td>${esc(r.service)}</td>
          ${isSuper() ? `<td>${esc(r.master || '—')}</td>` : ''}
          <td>${esc(r.client_name)}${noShowBadge(r.noshow_streak)}${r.status === 'new' || r.status === 'confirmed' ? clientMarks(r) : ''}</td>
          <td>${esc(r.client_phone)}</td>
          <td>${esc(r.client_comment || '—')}</td>
          <td>${priceCell(r)}${isSuper() && r.status !== 'cancelled' ? ` <button class="btn btn-ghost small" type="button" data-disc-appt="${r.id}" title="Змінити знижку для цього запису">Знижка</button>` : ''}</td>
          <td><select data-appt="${r.id}">${statusOptions(r)}</select>${state.apptArchive && r.status !== 'cancelled' ? ` <button class="btn btn-ghost small" type="button" data-review-link="${r.id}" title="Скопіювати посилання на форму відгуку">Відгук</button>` : ''}${!state.apptArchive && r.status !== 'cancelled' ? ` <button class="btn btn-ghost small" type="button" data-move-appt="${r.id}">Перенести</button>` : ''}</td>
        </tr>`).join('')
    : `<tr><td colspan="9" class="muted">${state.apptArchive ? 'В архіві поки немає записів.' : 'Поточних і майбутніх записів немає.'}</td></tr>`;
}

// Кількість незакритих минулих записів на кнопці «Закрити день»
export async function updateCloseDayCount() {
  try {
    const { count } = await api('/api/admin/close-day/count' + (isSuper() && state.apptMaster ? '?masterId=' + state.apptMaster : ''));
    const b = $('#closeDayCount');
    if (b) { b.textContent = count; b.hidden = !count; }
  } catch { /* лічильник необов'язковий */ }
}

// ----- Друк розкладу: день (кожен майстер — окрема сторінка) або тиждень одного майстра -----
state.calPrintData = null;
export async function printSchedule() {
  const d = state.calPrintData;
  if (!d) return;
  const DAY_NAMES = ['Понеділок', 'Вівторок', 'Середа', 'Четвер', 'П\'ятниця', 'Субота', 'Неділя'];
  const studio = (await api('/api/settings')).studio;
  const days = [];
  for (let x = d.from; x <= d.to; x = shiftDay(x, 1)) days.push(x);
  const pages = d.masters.map((m) => {
    const list = d.appointments.filter((a) => a.master_id === m.id);
    const byDay = days.map((day) => ({ day, rows: list.filter((a) => a.date === day) })).filter((g) => !d.week || g.rows.length);
    const period = d.week ? fmtDate(d.from) + ' – ' + fmtDate(d.to) : DAY_NAMES[weekdayOf(d.from)] + ', ' + fmtDate(d.from);
    return `<section class="sched-print">
        <div class="sched-head"><div><strong>${esc(m.name)}</strong> · ${esc(period)}</div><div>${esc(studio.name)}</div></div>
        ${byDay.length ? byDay.map((g) => `${d.week ? `<h4>${DAY_NAMES[weekdayOf(g.day)]}, ${fmtDate(g.day)}</h4>` : ''}
          ${g.rows.length ? `<table><thead><tr><th>Час</th><th>Послуга</th><th>Клієнт</th><th>Телефон</th><th>Коментар</th><th>Позначка</th></tr></thead>
            <tbody>${g.rows.map((a) => `<tr><td>${a.start_time}–${a.end_time}</td><td>${esc(a.service)}</td><td>${esc(a.client_name)}</td>
              <td>${esc(a.client_phone)}</td><td>${esc(a.client_comment || '')}</td><td>${a.status === 'new' ? 'не підтв.' : ''}</td></tr>`).join('')}</tbody></table>`
            : '<p>Записів немає.</p>'}`).join('') : '<p>Записів на цей тиждень немає.</p>'}
        <div class="sched-foot">Надруковано ${new Date().toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' })}</div>
      </section>`;
  });
  printHtml(pages.join('') || '<p>Немає майстрів для друку.</p>');
}

// ----- «Закрити день»: позначити минулі записи «Відбувся» / «Не прийшов» / «Скасовано» за раз -----
state.closeDay = null; // null | { rows }
const CLOSE_OPTS = [['done', 'Відбувся'], ['no_show', 'Не прийшов'], ['cancelled', 'Скасовано'], ['keep', 'Лишити як є']];
export async function renderCloseDay() {
  state.closeDay.rows = await api('/api/admin/close-day' + (isSuper() && state.apptMaster ? '?masterId=' + state.apptMaster : ''));
  const rows = state.closeDay.rows;
  $('#view').innerHTML = `<button class="btn btn-ghost small" type="button" id="cdBack">← До записів</button>
      <h3 style="margin:14px 0 4px">Закрити день</h3>
      <p class="muted" style="margin:0 0 10px">Записи, які вже минули, але не позначені (за останні 60 днів). «Відбувся» списує матеріали й рахується у статистиці, «Не прийшов» — неявка. Клієнтам нічого не надсилається.</p>
      ${rows.length ? `<div class="toolbar"><span class="muted">Позначити всі:</span>
          <button class="btn btn-ghost small" type="button" data-cd-all="done">Відбувся</button>
          <button class="btn btn-ghost small" type="button" data-cd-all="no_show">Не прийшов</button></div>
        <table class="cd-table">
          <thead><tr><th>Коли</th><th>Послуга</th>${isSuper() ? '<th>Майстер</th>' : ''}<th>Клієнт</th><th>Статус</th></tr></thead>
          <tbody>${rows.map((r) => `<tr data-cd-row="${r.id}">
            <td>${fmtDate(r.date)}, ${r.start_time}–${r.end_time}</td>
            <td>${esc(r.service)}</td>
            ${isSuper() ? `<td>${esc(r.master || '—')}</td>` : ''}
            <td>${esc(r.client_name)}<br><small class="muted">${esc(r.client_phone)}</small></td>
            <td><select class="input cd-status" aria-label="Статус запису ${esc(r.client_name)}">${CLOSE_OPTS.map(([v, l]) => `<option value="${v}" ${v === 'done' ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
          </tr>`).join('')}</tbody>
        </table>
        <div class="toolbar" style="margin-top:12px"><button class="btn btn-primary" type="button" id="cdSave">Зберегти</button></div>`
      : '<p>Усі минулі записи вже позначені.</p>'}`;
}

// ----- «Майстер не вийде»: передати, перенести або скасувати його записи за раз (лише суперадмін) -----
state.absence = null; // null | { step: 'form' | 'plan' | 'done', masterId, from, to, block, note, plan, result }
const ABS_WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const absDay = (d) => ABS_WD[(new Date(d + 'T12:00:00').getDay() + 6) % 7] + ' ' + fmtDate(d);
const absPeriod = (a) => (a.from === a.to ? absDay(a.from) : absDay(a.from) + ' – ' + absDay(a.to));
const absValue = (d) => (d.type === 'master' ? 'master:' + d.master_id : d.type === 'time' ? `time:${d.date}|${d.time}|${d.master_id}` : d.type);
function absOptions(r) {
  const sel = absValue(r.default);
  const opt = (v, label) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(label)}</option>`;
  return (r.same_time.length ? `<optgroup label="Той самий час, інший майстер">${r.same_time.map((m) => opt('master:' + m.id, 'Передати: ' + m.name)).join('')}</optgroup>` : '') +
    (r.slots.length ? `<optgroup label="Перенести на інший час">${r.slots.map((s) => opt(`time:${s.date}|${s.time}|${s.master_id}`, s.label)).join('')}</optgroup>` : '') +
    opt('cancel', 'Скасувати й повідомити клієнта') + opt('keep', 'Лишити як є (вирішу пізніше)');
}
export async function renderAbsence() {
  const a = state.absence;
  const back = '<button class="btn btn-ghost small" type="button" id="absBack">← До записів</button>';
  if (a.step === 'form') {
    const list = state.masters.filter((m) => m.status !== 'deleted');
    $('#view').innerHTML = back + `
        <form class="abs-form" id="absForm">
          <h3>Майстер не вийде на роботу</h3>
          <p class="muted">Покажемо записи майстра на ці дні й запропонуємо, кому їх передати на той самий час або на який час перенести. Клієнтам із Telegram бот напише сам, решті — дамо список, кому подзвонити.</p>
          <label class="step-label" for="absMaster">Майстер</label>
          <select class="input" id="absMaster" required>${list.map((m) => `<option value="${m.id}" ${m.id === a.masterId ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
          <div class="abs-dates">
            <label class="step-label">З <input class="input" type="date" id="absFrom" min="${today()}" value="${a.from}" required></label>
            <label class="step-label">По <input class="input" type="date" id="absTo" min="${today()}" value="${a.to}" required></label>
          </div>
          <label class="consent-check"><input type="checkbox" id="absBlock" ${a.block ? 'checked' : ''}> Закрити запис до майстра на ці дні</label>
          <small class="muted">У «Розкладі» з'являться разові блокування на його робочі години, і клієнти не зможуть до нього записатися.</small>
          <input class="input" id="absNote" maxlength="80" value="${esc(a.note)}" placeholder="Примітка в розкладі (необов'язково), наприклад «лікарняний»">
          <div class="toolbar"><button class="btn btn-primary" type="submit">Показати записи</button></div>
        </form>`;
    return;
  }
  if (a.step === 'plan') {
    const p = a.plan;
    const withMaster = p.appointments.filter((r) => r.same_time.length).length;
    const noTg = p.appointments.filter((r) => !r.telegram).length;
    $('#view').innerHTML = `<button class="btn btn-ghost small" type="button" id="absEdit">← Змінити майстра чи дні</button>
        <h3 style="margin:14px 0 4px">${esc(p.master.name)}: ${absPeriod(p)}</h3>
        <p class="muted" style="margin:0 0 6px">${p.appointments.length ? `Записів: ${p.appointments.length}. Вільного майстра на той самий час знайдено для ${withMaster}. Без Telegram (треба подзвонити): ${noTg}.` : 'Активних записів на ці дні немає.'}</p>
        ${a.block ? `<p class="muted" style="margin:0 0 12px">${p.work_days.length === 0 ? 'Робочих днів у майстра в цей період немає — закривати нічого.'
          : p.work_days.length === 1 ? `Запис до майстра буде закрито: ${absDay(p.work_days[0].date)}, ${p.work_days[0].start_time}–${p.work_days[0].end_time}.`
            : `Запис до майстра буде закрито на ${p.work_days.length} робочих днів: з ${absDay(p.work_days[0].date)} по ${absDay(p.work_days[p.work_days.length - 1].date)}.`}</p>` : ''}
        ${p.appointments.length ? `<table class="abs-table">
          <thead><tr><th>Коли</th><th>Послуга</th><th>Клієнт</th><th>Що зробити</th></tr></thead>
          <tbody>${p.appointments.map((r) => `<tr data-abs-row="${r.id}">
            <td>${absDay(r.date)}, ${r.start_time}–${r.end_time}${r.started ? ' <span class="badge-warn">уже почався</span>' : ''}</td>
            <td>${esc(r.service)}</td>
            <td>${esc(r.client_name)}<br><a href="tel:${esc(r.client_phone.replace(/[^\d+]/g, ''))}">${esc(r.client_phone)}</a><br><small class="${r.telegram ? 'abs-tg' : 'abs-call'}">${r.telegram ? 'Telegram є — бот напише сам' : 'Telegram немає — треба подзвонити'}</small></td>
            <td><select class="input abs-action" aria-label="Що зробити із записом ${esc(r.client_name)}">${absOptions(r)}</select>${!r.same_time.length && !r.started ? '<small class="muted">Вільних майстрів на цей час немає.</small>' : ''}</td>
          </tr>`).join('')}</tbody>
        </table>` : ''}
        <div class="toolbar" style="margin-top:14px"><button class="btn btn-primary" type="button" id="absApply">${p.appointments.length ? 'Застосувати' : (a.block ? 'Закрити запис на ці дні' : 'Готово')}</button></div>`;
    return;
  }
  // step === 'done'
  const r = a.result;
  const c = r.counts;
  const failed = r.results.filter((x) => !x.ok);
  const what = (x) => (x.type === 'master' ? `тепер майстер ${x.new.master}, ${absDay(x.date)} о ${x.time} (час той самий)`
    : x.type === 'time' ? `перенесено на ${absDay(x.new.date)} о ${x.new.time}, майстер ${x.new.master} (було ${absDay(x.date)} о ${x.time})`
      : `скасовано запис ${absDay(x.date)} о ${x.time}`);
  $('#view').innerHTML = `
      <h3 style="margin:0 0 8px">Готово</h3>
      <p>Передано іншим майстрам: <strong>${c.master}</strong> · перенесено: <strong>${c.time}</strong> · скасовано: <strong>${c.cancel}</strong> · без змін: <strong>${c.keep}</strong>${c.failed ? ` · не вдалося: <strong>${c.failed}</strong>` : ''}</p>
      ${r.blocks_created ? `<p class="muted">Запис до майстра закрито на днів: ${r.blocks_created}.</p>` : ''}
      ${failed.length ? `<div class="warn-box"><strong>Не вдалося:</strong><ul class="abs-list">${failed.map((x) => `<li>${x.date ? absDay(x.date) + ' ' + x.time + ', ' : ''}${esc(x.client_name || '')}: ${esc(x.error)}</li>`).join('')}</ul>Ці записи лишились як були — змініть їх вручну.</div>` : ''}
      ${r.call_list.length ? `<h3 style="margin:18px 0 4px">Подзвоніть цим клієнтам</h3>
        <p class="muted" style="margin:0 0 8px">У них немає Telegram, тож про зміну вони ще не знають.</p>
        <ul class="abs-list call-list">${r.call_list.map((x) => `<li><a href="tel:${esc(x.client_phone.replace(/[^\d+]/g, ''))}">${esc(x.client_phone)}</a> ${esc(x.client_name)} — ${esc(x.service)}: ${esc(what(x))}</li>`).join('')}</ul>`
        : (c.master + c.time + c.cancel ? '<p>Усім клієнтам, яких це стосується, бот написав у Telegram.</p>' : '')}
      <div class="toolbar" style="margin-top:14px"><button class="btn btn-primary" type="button" id="absDone">До записів</button></div>`;
}
export async function loadAbsencePlan() {
  const a = state.absence;
  a.plan = await api(`/api/admin/reassign?masterId=${a.masterId}&from=${a.from}&to=${a.to}`);
  a.step = 'plan';
  await renderAbsence();
}
$('#view').addEventListener('submit', async (e) => {
  if (e.target.id !== 'absForm') return;
  e.preventDefault();
  Object.assign(state.absence, {
    masterId: Number($('#absMaster').value), from: $('#absFrom').value, to: $('#absTo').value,
    block: $('#absBlock').checked, note: $('#absNote').value.trim(),
  });
  if (state.absence.to < state.absence.from) return notify('Кінець має бути не раніше початку', true);
  try { await loadAbsencePlan(); } catch (err) { notify(err.message, true); }
});
