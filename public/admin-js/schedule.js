// Вкладка «Розклад»: години роботи, перерви, свята, блокування часу

import { $, api, DAYS, DAYS_SHORT, esc, fmtDate, isSuper, masterSelect, notify, schedMasterId, schedQ, state, today } from './core.js';

// ----- Розклад -----
export async function renderSchedule() {
  const rows = await api('/api/admin/schedule?' + schedQ());
  const lim = await api('/api/admin/booking-limits?' + schedQ());
  const leadLabel = (h) => (h === 1 ? '1 год (як зараз)' : h === 24 ? '1 день (24 год)' : h + ' год');
  const { minutes: bufferMin } = isSuper() ? await api('/api/admin/buffer') : { minutes: 0 };
  const { hours: changeHours, options: changeOptions } = isSuper() ? await api('/api/admin/change-hours') : { hours: 0, options: [] };
  const changeOpts = changeOptions.map((h) => `<option value="${h}" ${h === changeHours ? 'selected' : ''}>${h} год</option>`).join('');
  $('#view').innerHTML = `
      ${isSuper() ? `<div class="toolbar">${masterSelect('schedMaster', schedMasterId())}</div>` : ''}
      <h3 style="margin-bottom:12px">Робочі години${isSuper() ? '' : ': ' + esc(state.me.master.name)}</h3>
      <table>
        <thead class="hours-head"><tr><th>День</th><th>Початок</th><th>Кінець</th><th>Вихідний</th></tr></thead>
        <tbody>${rows.map((r) => `<tr data-wd="${r.weekday}">
          <td>${DAYS[r.weekday]}</td>
          <td><input type="time" class="st" value="${r.start_time || '09:00'}"></td>
          <td><input type="time" class="et" value="${r.end_time || '18:00'}"></td>
          <td><input type="checkbox" class="off" ${r.start_time ? '' : 'checked'}></td>
        </tr>`).join('')}</tbody>
      </table>
      <button class="btn btn-primary" id="saveSchedule" type="button">Зберегти розклад</button>

      <h3 style="margin:32px 0 6px">Запис клієнтів онлайн</h3>
      <div class="muted">Щоб не чекати в кабінеті: клієнт може записатися з сайту чи кабінету лише на час, до якого лишилось щонайменше стільки годин. Наприклад, при 3 год о 15:00 вже не можна записатися на 17:00. Записати вручну в адмінці можна будь-коли.</div>
      <div class="inline-form lead-form">
        <label>Щонайменше за <select id="leadHours">${lim.options.map((h) => `<option value="${h}" ${h === lim.lead_hours ? 'selected' : ''}>${leadLabel(h)}</option>`).join('')}</select></label>
        <label class="lead-close"><input type="checkbox" id="closedToday" ${lim.closed_today ? 'checked' : ''}> Закрити онлайн-запис до кінця сьогодні</label>
      </div>
      <div class="muted" id="leadNote">${lim.closed_today ? 'Сьогодні клієнти вже не можуть записатися онлайн. Завтра запис відкриється сам.' : ''}</div>
${isSuper() ? `
      <h3 style="margin:32px 0 6px">Прибирання між клієнтами</h3>
      <div class="muted">Цей час резервується після кожного візиту, щоб лишився час прибрати робоче місце. Клієнти на нього не запишуться.</div>
      <form class="inline-form" id="bufferForm">
        <label>Після кожного візиту <select name="minutes" id="bufferMinutes">${[0, 15, 30, 45, 60].map((m) => `<option value="${m}" ${m === bufferMin ? 'selected' : ''}>${m ? m + ' хв' : 'не резервувати'}</option>`).join('')}</select></label>
        <button class="btn btn-primary small" type="submit">Зберегти прибирання</button>
      </form>

      <h3 style="margin:32px 0 6px">Скасування і перенесення клієнтом</h3>
      <div class="muted">За скільки годин до візиту клієнт може сам скасувати чи перенести запис у своєму кабінеті. Пізніше він має писати оператору в чат.</div>
      <form class="inline-form" id="changeHoursForm">
        <label>Не пізніше ніж за <select name="hours" id="changeHoursSelect">${changeOpts}</select></label>
        <button class="btn btn-primary small" type="submit">Зберегти</button>
      </form>
` : ''}

      <h3 style="margin:32px 0 6px">Перерви</h3>
      <div class="muted">Перерва повторюється щотижня у позначені дні. На цей час клієнти записатися не зможуть.</div>
      <form class="inline-form" id="breakForm">
        <span class="day-checks">${rows.map((r) => `<label><input type="checkbox" name="wd" value="${r.weekday}" ${r.start_time ? 'checked' : ''}> ${DAYS_SHORT[r.weekday]}</label>`).join('')}</span>
        <label>з <input type="time" name="start_time" value="13:00" required></label>
        <label>до <input type="time" name="end_time" value="14:00" required></label>
        <input name="note" value="Обід" placeholder="Назва" maxlength="60">
        <button class="btn btn-primary small" type="submit">Додати перерву</button>
      </form>
      <ul class="list" id="breakList"></ul>

      <h3 style="margin:32px 0 6px">Разові блокування</h3>
      <div class="muted">Закриває час на конкретну дату: лікар, особиста справа, відпустка. Щоб закрити цілий день, вкажіть увесь робочий час. Записи, що вже стоять у цей час, не скасовуються: перенесіть їх у «Записах».</div>
      <div class="toolbar" style="margin-top:10px"><label>Дата <input type="date" id="blockDate" value="${state.blockDate}"></label></div>
      <form class="inline-form" id="blockForm">
        <label>з <input type="time" name="start_time" required></label>
        <label>до <input type="time" name="end_time" required></label>
        <input name="note" placeholder="Причина (необов'язково)" maxlength="100">
        <button class="btn btn-primary small" type="submit">Заблокувати час</button>
      </form>
      <ul class="list" id="blockList"></ul>
      ${isSuper() ? `<h3 style="margin:32px 0 6px">Свята й вихідні кабінету</h3>
      <div class="muted">День закривається для всіх майстрів: клієнти не зможуть записатися, а перенесення його не пропонують.</div>
      <form class="inline-form" id="holForm" style="margin-top:10px">
        <label>Дата <input type="date" name="date" min="${today()}" required></label>
        <input name="note" maxlength="80" placeholder="Назва, наприклад «Новий рік»">
        <button class="btn btn-primary small" type="submit">Закрити день для всіх</button>
      </form>
      <div id="holList"></div>` : ''}`;
  await renderBreaks();
  await renderBlocks();
  if (isSuper()) await renderHolidays();
  $('#changeHoursForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/change-hours', { method: 'PUT', body: { hours: Number($('#changeHoursSelect').value) } });
      notify('Збережено');
    } catch (err) {
      notify(err.message, true);
    }
  });
  $('#bufferForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/buffer', { method: 'PUT', body: { minutes: Number($('#bufferMinutes').value) } });
      notify('Прибирання збережено');
    } catch (err) {
      notify(err.message, true);
    }
  });
  $('#saveSchedule').addEventListener('click', async () => {
    try {
      for (const tr of document.querySelectorAll('[data-wd]')) {
        const off = tr.querySelector('.off').checked;
        await api(`/api/admin/schedule/${tr.dataset.wd}?` + schedQ(), {
          method: 'PUT',
          body: { start_time: off ? null : tr.querySelector('.st').value, end_time: off ? null : tr.querySelector('.et').value },
        });
      }
      notify('Розклад збережено');
    } catch (err) {
      notify(err.message, true);
    }
  });
}

// Список перерв. Однакові перерви в різні дні показуються одним рядком.
export async function renderBreaks() {
  const list = await api('/api/admin/breaks?' + schedQ());
  const groups = new Map();
  for (const b of list) {
    const key = `${b.start_time}|${b.end_time}|${b.note}`;
    if (!groups.has(key)) groups.set(key, { ...b, days: [], ids: [] });
    groups.get(key).days.push(b.weekday);
    groups.get(key).ids.push(b.id);
  }
  $('#breakList').innerHTML = groups.size
    ? [...groups.values()].map((g) => `<li>
          <span><b>${g.start_time}–${g.end_time}</b> ${esc(g.note)} <span class="muted">· ${g.days.sort().map((d) => DAYS_SHORT[d]).join(', ')}</span></span>
          <button class="btn btn-ghost small" type="button" data-del-break="${g.ids.join(',')}">Видалити</button></li>`).join('')
    : '<li class="muted">Перерв ще немає.</li>';
}

// Свята кабінету (розділ у «Розкладі», лише суперадмін)
export async function renderHolidays() {
  const box = $('#holList');
  if (!box) return;
  const list = await api('/api/admin/holidays');
  box.innerHTML = list.length ? '<ul class="list hol-list">' + list.map((h) => `<li>
        <div><strong>${DAYS[(new Date(h.date + 'T12:00:00').getDay() + 6) % 7]}, ${fmtDate(h.date)}</strong>${h.note ? ' — ' + esc(h.note) : ''}</div>
        ${h.affected.length ? `<div class="warn-box hol-warn">⚠ На цей день є записи: ${h.affected.map((a) => `${esc(a.master || 'без майстра')} — ${a.count}`).join(', ')}.
          Їх треба перенести або скасувати:
          <div class="toolbar" style="margin:6px 0 0;flex-wrap:wrap">${h.affected.filter((a) => a.master_id).map((a) => `<button class="btn btn-ghost small" type="button" data-hol-fix="${a.master_id}|${h.date}">Опрацювати записи: ${esc(a.master)}</button>`).join('')}</div></div>` : ''}
        <button class="btn btn-ghost small" type="button" data-hol-del="${h.date}">Відкрити день знову</button>
      </li>`).join('') + '</ul>' : '<p class="muted">Свят і вихідних кабінету не заплановано.</p>';
}
$('#view').addEventListener('submit', async (e) => {
  if (e.target.id !== 'holForm') return;
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    const r = await api('/api/admin/holidays', { method: 'POST', body: { date: f.get('date'), note: f.get('note') } });
    const n = r.affected.reduce((s, a) => s + a.count, 0);
    notify(n ? `День закрито. Увага: на цей день уже є записи (${n}) — їх треба перенести або скасувати` : 'День закрито для всіх майстрів', n > 0);
    e.target.reset();
    await renderHolidays();
  } catch (err) { notify(err.message, true); }
});

// Разові блокування на обрану дату (розділ у вкладці «Розклад»)
export async function renderBlocks() {
  if (!$('#blockList')) return;
  const list = await api(`/api/admin/blocks?date=${state.blockDate}&` + schedQ());
  $('#blockList').innerHTML = list.length
    ? list.map((b) => `<li><span>${b.start_time}–${b.end_time} ${esc(b.note)}</span>
          <button class="btn btn-ghost small" type="button" data-del-block="${b.id}">Видалити</button></li>`).join('')
    : '<li class="muted">Блоків на цю дату немає.</li>';
}
