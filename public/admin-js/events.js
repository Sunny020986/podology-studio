// Кліки, зміни й надсилання форм у вкладках (одна обробка на всі вкладки, порядок перевірок важливий)

import { $, api, esc, isSuper, notify, printHtml, schedMasterId, state, today } from './core.js';
import { show } from './tabs.js';
import { lastApptRows, lastFriendInvites, loadAbsencePlan, printSchedule, renderAbsence, renderAppointments, renderCloseDay, renderFriendInvites, renderWaitlist, shiftDay } from './appointments.js';
import { afData, fillMasterOptions, loadFormSlots, renderAfExtras, toHHMM } from './appt-form.js';
import { PPM } from './calendar.js';
import { calLinkHtml } from './staff-links.js';
import { currentCourses, downloadClientsCsv, eraseClient, loadClientPhotos, loadClients, openCompare, renderClient, renderClients } from './clients.js';
import { chatTemplates, loadTemplates, openConv, renderChat, tplMenuOpen } from './chat.js';
import { renderBlocks, renderBreaks, renderHolidays, renderSchedule } from './schedule.js';
import { readServiceRow, renderServices } from './services.js';
import { matService, renderMaterials } from './materials.js';
import { certList, printCertificate, renderCertificates } from './certificates.js';
import { renderMasters } from './masters.js';
import { renderTips } from './tips.js';
import { renderStats } from './stats.js';
import { downloadCsv } from './access.js';
import { renderReviews } from './reviews.js';
import { renderStudio, renderTelegram } from './studio.js';

// ----- Делегування подій для вкладок -----
const view = $('#view');

view.addEventListener('change', async (e) => {
  try {
    if (e.target.id === 'apptMaster') { state.apptMaster = e.target.value; return await renderAppointments(); }
    if (e.target.id === 'afService') { renderAfExtras(); fillMasterOptions($('#afMaster')?.value || ''); state.afTime = null; return await loadFormSlots(); }
    if (e.target.id === 'afAddSel') {
      const id = Number(e.target.value);
      if (id) state.afExtra.push(id);
      renderAfExtras(); fillMasterOptions($('#afMaster')?.value || ''); state.afTime = null;
      return await loadFormSlots();
    }
    if (e.target.id === 'afMaster' || e.target.id === 'afDate') { return await loadFormSlots(); }
    if (e.target.id === 'calDate') { if (e.target.value) state.calDate = e.target.value; return await renderAppointments(); }
    if (e.target.id === 'schedMaster') { state.schedMaster = Number(e.target.value); return await renderSchedule(); }
    if (e.target.id === 'statsMaster') { state.statsMaster = e.target.value; return await renderStats(); }
    if (e.target.id === 'archiveMonths') {
      await api('/api/admin/archive-months', { method: 'PUT', body: { months: Number(e.target.value) } });
      notify('Збережено');
      return await loadClients();
    }
    if (e.target.id === 'statsMonth') {
      if (e.target.value) state.statsMonth = e.target.value;
      return await renderStats();
    }
    if (e.target.dataset.reviewStatus) {
      await api('/api/admin/reviews/' + e.target.dataset.reviewStatus, { method: 'PATCH', body: { status: e.target.value } });
      return notify('Статус відгуку змінено');
    }
    if (e.target.id === 'blockDate') {
      state.blockDate = e.target.value;
      await renderBlocks();
    } else if (e.target.dataset.appt) {
      try {
        await api(`/api/admin/appointments/${e.target.dataset.appt}`, { method: 'PATCH', body: { status: e.target.value } });
      } catch (err) {
        await renderAppointments(); // повертаємо у списку справжній статус
        throw err;
      }
      notify('Статус збережено');
    }
  } catch (err) {
    notify(err.message, true);
  }
});

view.addEventListener('click', async (e) => {
  try {
    if (e.target.id === 'calPrint') return await printSchedule();
    if (e.target.dataset.csv) {
      const kind = e.target.dataset.csv;
      const q = 'month=' + state.statsMonth + (kind === 'appointments' && state.statsMaster ? '&masterId=' + state.statsMaster : '');
      await downloadCsv(`/api/admin/reports/${kind}.csv?${q}`, `${kind === 'masters' ? 'zvit-maystry' : 'zapysy'}-${state.statsMonth}.csv`);
      return notify('Файл завантажено');
    }
    if (e.target.id === 'tplBtn') return tplMenuOpen($('#tplMenu').hidden);
    if (e.target.closest('[data-tpl-use]')) {
      const t = chatTemplates.find((x) => x.id === Number(e.target.closest('[data-tpl-use]').dataset.tplUse));
      const input = $('#replyInput');
      if (t && input) {
        input.value = input.value.trim() ? input.value.trim() + ' ' + t.text : t.text;
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
      return tplMenuOpen(false);
    }
    if (e.target.dataset.tplEdit) {
      const t = chatTemplates.find((x) => x.id === Number(e.target.dataset.tplEdit));
      const f = $('#tplForm');
      if (!t || !f) return;
      f.title.value = t.title;
      f.body.value = t.body;
      f.dataset.editing = t.id;
      $('#tplSave').textContent = 'Зберегти зміни';
      $('#tplCancel').hidden = false;
      return f.title.focus();
    }
    if (e.target.id === 'tplCancel') {
      const f = $('#tplForm');
      delete f.dataset.editing;
      f.reset();
      $('#tplSave').textContent = 'Додати шаблон';
      e.target.hidden = true;
      return;
    }
    if (e.target.dataset.tplDel) {
      if (!confirm('Видалити шаблон?')) return;
      await api('/api/admin/chat-templates/' + e.target.dataset.tplDel, { method: 'DELETE' });
      notify('Шаблон видалено');
      return await loadTemplates();
    }
    if (e.target.dataset.holDel) {
      if (!confirm('Відкрити цей день знову? Клієнти зможуть записатися.')) return;
      await api('/api/admin/holidays/' + e.target.dataset.holDel, { method: 'DELETE' });
      notify('День відкрито');
      return await renderHolidays();
    }
    if (e.target.dataset.holFix) {
      // записи майстра на свято — у «Майстер не вийде» на цю дату (закривати не треба: свято вже закрите)
      const [mid, date] = e.target.dataset.holFix.split('|');
      state.closeDay = null;
      state.apptForm = null;
      state.absence = { step: 'form', masterId: Number(mid), from: date, to: date, block: false, note: '' };
      show('appointments');
      return await loadAbsencePlan();
    }
    if (e.target.closest('#apptCloseDay')) { state.closeDay = {}; return await renderCloseDay(); }
    if (e.target.id === 'cdBack') { state.closeDay = null; return await renderAppointments(); }
    if (e.target.dataset.cdAll) {
      document.querySelectorAll('.cd-status').forEach((s) => { s.value = e.target.dataset.cdAll; });
      return;
    }
    if (e.target.id === 'cdSave') {
      const items = [...document.querySelectorAll('[data-cd-row]')]
        .map((row) => ({ id: Number(row.dataset.cdRow), status: row.querySelector('.cd-status').value }))
        .filter((x) => x.status !== 'keep');
      if (!items.length) return notify('Нічого не обрано');
      e.target.disabled = true;
      try {
        const r = await api('/api/admin/close-day', { method: 'POST', body: { items } });
        const c = r.counts;
        notify(`Збережено: відбулось ${c.done}, не прийшли ${c.no_show}, скасовано ${c.cancelled}` + (c.failed ? `, не вдалося ${c.failed}` : ''), c.failed > 0);
        return await renderCloseDay();
      } finally { e.target.disabled = false; }
    }

    if (e.target.id === 'apptAbsence') {
      const first = state.masters.find((m) => m.status === 'active') || state.masters[0];
      state.absence = { step: 'form', masterId: first ? first.id : null, from: today(), to: today(), block: true, note: '' };
      return await renderAbsence();
    }
    if (e.target.id === 'absBack' || e.target.id === 'absDone') { state.absence = null; return await renderAppointments(); }
    if (e.target.id === 'absEdit') { state.absence.step = 'form'; return await renderAbsence(); }
    if (e.target.id === 'absApply') {
      const a = state.absence;
      const actions = [...document.querySelectorAll('[data-abs-row]')].map((row) => {
        const v = row.querySelector('.abs-action').value;
        const id = Number(row.dataset.absRow);
        if (v.startsWith('master:')) return { id, type: 'master', master_id: Number(v.slice(7)) };
        if (v.startsWith('time:')) { const [date, time, mid] = v.slice(5).split('|'); return { id, type: 'time', date, time, master_id: Number(mid) }; }
        return { id, type: v };
      });
      const n = (t) => actions.filter((x) => x.type === t).length;
      if (actions.length && !confirm(`Застосувати? Передати іншим майстрам: ${n('master')}, перенести: ${n('time')}, скасувати: ${n('cancel')}, лишити: ${n('keep')}.` +
        (a.block ? ' Запис до майстра на ці дні буде закрито.' : '') + ' Клієнтам із Telegram бот напише сам.')) return;
      e.target.disabled = true;
      try {
        a.result = await api('/api/admin/reassign', { method: 'POST', body: { masterId: a.masterId, from: a.from, to: a.to, block: a.block, note: a.note, actions } });
        a.step = 'done';
        notify('Готово');
        return await renderAbsence();
      } finally { e.target.disabled = false; }
    }

    if (e.target.id === 'apptNew') {
      state.apptForm = { mode: 'new', preset: { date: state.apptView === 'table' ? today() : state.calDate, masterId: isSuper() ? state.apptMaster : '' } };
      return await renderAppointments();
    }
    if (e.target.id === 'apptFormBack') { state.apptForm = null; return await renderAppointments(); }
    if (['viewTable', 'viewDay', 'viewWeek'].includes(e.target.id)) {
      state.apptView = { viewTable: 'table', viewDay: 'day', viewWeek: 'week' }[e.target.id];
      state.apptForm = null;
      return await renderAppointments();
    }
    const shiftBtn = e.target.closest('[data-cal-shift]');
    if (shiftBtn) {
      const n = Number(shiftBtn.dataset.calShift);
      state.calDate = n === 0 ? today() : shiftDay(state.calDate, n * (state.apptView === 'week' ? 7 : 1));
      return await renderAppointments();
    }
    const calAppt = e.target.closest('[data-cal-appt]');
    if (calAppt) {
      const a = (window.__calAppts || []).find((x) => String(x.id) === calAppt.dataset.calAppt);
      if (!a) return;
      if (a.date < today()) return notify('Минулий запис перенести не можна', true);
      state.apptForm = { mode: 'move', appt: { ...a, master: (window.__calMasters || []).find((m) => m.id === a.master_id)?.name || '' } };
      return await renderAppointments();
    }
    if (e.target.classList && e.target.classList.contains('cal-body')) {
      const body = e.target;
      const minute = Number(body.dataset.calStart) + Math.floor(e.offsetY / PPM / 30) * 30;
      if (body.dataset.calDate < today()) return;
      state.apptForm = { mode: 'new', preset: { date: body.dataset.calDate, masterId: isSuper() ? body.dataset.calMaster : '', time: toHHMM(minute) } };
      return await renderAppointments();
    }
    if (e.target.dataset.moveAppt) {
      const a = lastApptRows.find((x) => String(x.id) === e.target.dataset.moveAppt);
      if (a) { state.apptForm = { mode: 'move', appt: a }; return await renderAppointments(); }
      return;
    }
    if (e.target.id === 'afAddSvc') {
      const main = Number($('#afService').value);
      const left = afData.services.filter((x) => x.id !== main && !state.afExtra.includes(x.id));
      const sel = $('#afAddSel');
      sel.innerHTML = '<option value="">Оберіть послугу…</option>' + left.map((x) => `<option value="${x.id}">${esc(x.name)} · ${x.duration_min} хв${x.price_uah > 0 ? ' · ' + x.price_uah + ' грн' : x.price_note ? ' · ' + esc(x.price_note) : ''}</option>`).join('');
      sel.hidden = false;
      e.target.hidden = true;
      sel.focus();
      return;
    }
    if (e.target.dataset.afDelExtra) {
      state.afExtra = state.afExtra.filter((id) => id !== Number(e.target.dataset.afDelExtra));
      renderAfExtras(); fillMasterOptions($('#afMaster')?.value || ''); state.afTime = null;
      return await loadFormSlots();
    }
    if (e.target.dataset.afTime) {
      state.afTime = e.target.dataset.afTime;
      document.querySelectorAll('[data-af-time]').forEach((b) => b.classList.toggle('selected', b === e.target));
      return;
    }
    if (e.target.id === 'apptUpcoming' || e.target.id === 'apptArchiveBtn' || e.target.id === 'apptWaitBtn' || e.target.id === 'apptFriendsBtn') {
      state.apptWaitlist = e.target.id === 'apptWaitBtn';
      state.apptFriends = e.target.id === 'apptFriendsBtn';
      state.apptArchive = e.target.id === 'apptArchiveBtn';
      return await renderAppointments();
    }
    if (e.target.dataset.discAppt) {
      const r = lastApptRows.find((x) => String(x.id) === e.target.dataset.discAppt);
      const cur = r?.discount_pct || 0;
      const v = prompt(`Знижка для запису «${r ? r.client_name + ', ' + r.service : ''}», % (від 0 до 90; 0 — без знижки).${r?.discount_kind === 'friend' ? ' Зараз тут знижка за друга: якщо змінити, вона повернеться клієнтові на наступний запис.' : ''}`, String(cur));
      if (v === null) return;
      const res = await api(`/api/admin/appointments/${e.target.dataset.discAppt}/discount`, { method: 'PATCH', body: { pct: Number(String(v).replace(/[%\s]/g, '')) } });
      notify(res.pct ? `Знижка ${res.pct}%: до сплати ${res.final} грн замість ${res.full}` : `Знижку прибрано: ${res.final} грн`);
      return await renderAppointments();
    }
    if (e.target.dataset.frDel) {
      if (!confirm('Прибрати це запрошення? Клієнт зможе запросити іншого друга, знижки за цього не буде.')) return;
      await api('/api/admin/friend-invites/' + e.target.dataset.frDel, { method: 'DELETE' });
      notify('Запрошення прибрано');
      return await renderFriendInvites();
    }
    if (e.target.dataset.frBook) {
      const f = lastFriendInvites.find((x) => String(x.id) === e.target.dataset.frBook);
      if (!f) return;
      state.apptFriends = false;
      state.apptView = 'table';
      state.apptForm = { mode: 'new', preset: { name: f.friend, phone: f.phone, date: today() } };
      return await renderAppointments();
    }
    if (e.target.dataset.delWait) {
      await api('/api/admin/waitlist/' + e.target.dataset.delWait, { method: 'DELETE' });
      return await renderWaitlist();
    }
    const conv = e.target.closest('[data-conv]');
    if (conv) return await openConv(conv.dataset.conv);

    if (e.target.dataset.client) return await renderClient(e.target.dataset.client);

    if (e.target.id === 'clientBack') {
      state.currentClient = null;
      return await renderClients();
    }

    if (e.target.id === 'clientsCsv') return await downloadClientsCsv();
    if (e.target.id === 'masterNew') { state.editingMaster = 'new'; return await renderMasters(); }
    if (e.target.id === 'masterBack') { state.editingMaster = null; return await renderMasters(); }
    if (e.target.id === 'mfCalNew') {
      if (!confirm('Створити нове посилання на календар майстра? Попереднє перестане працювати.')) return;
      const r = await api('/api/admin/masters/' + state.editingMaster + '/calendar', { method: 'POST' });
      $('#mfCal').innerHTML = calLinkHtml(r);
      return;
    }

    if (e.target.id === 'mfPhotoDel') {
      await api('/api/admin/masters/' + state.editingMaster + '/photo', { method: 'DELETE' });
      notify('Фото прибрано');
      return await renderMasters();
    }
    if (e.target.id === 'svcAll' || e.target.id === 'svcNone') {
      document.querySelectorAll('#masterForm input[name="svc"]').forEach((x) => { x.checked = e.target.id === 'svcAll'; });
      return;
    }
    if (e.target.dataset.editMaster) { state.editingMaster = Number(e.target.dataset.editMaster); return await renderMasters(); }
    if (e.target.dataset.schedMaster) { state.schedMaster = Number(e.target.dataset.schedMaster); return show('schedule'); }
    if (e.target.dataset.blockMaster) {
      if (!confirm('Заблокувати майстра? Він не зможе входити в адмінку, а клієнти не бачитимуть його вільний час. Наявні записи лишаться.')) return;
      const r = await api('/api/admin/masters/' + e.target.dataset.blockMaster + '/block', { method: 'POST' });
      notify(r.future ? 'Заблоковано. У майстра лишаються майбутні записи: ' + r.future + '. Перевірте їх у «Записах».' : 'Майстра заблоковано', !!r.future);
      return await renderMasters();
    }
    if (e.target.dataset.unblockMaster) {
      await api('/api/admin/masters/' + e.target.dataset.unblockMaster + '/unblock', { method: 'POST' });
      notify('Майстра розблоковано');
      return await renderMasters();
    }
    if (e.target.dataset.delMaster) {
      if (!confirm('Видалити майстра? Він зникне з сайту й адмінки, а історія його записів збережеться.')) return;
      await api('/api/admin/masters/' + e.target.dataset.delMaster, { method: 'DELETE' });
      notify('Майстра видалено, історію збережено');
      return await renderMasters();
    }
    if (e.target.id === 'tipNew') { state.editingTip = 'new'; return await renderTips(); }
    if (e.target.id === 'tipBack') { state.editingTip = null; return await renderTips(); }
    if (e.target.dataset.editTip) { state.editingTip = Number(e.target.dataset.editTip); return await renderTips(); }
    if (e.target.dataset.delTip) {
      if (!confirm('Видалити пораду назавжди?')) return;
      await api('/api/admin/tips/' + e.target.dataset.delTip, { method: 'DELETE' });
      return await renderTips();
    }
    if (e.target.dataset.delReview) {
      if (!confirm('Видалити відгук назавжди?')) return;
      await api('/api/admin/reviews/' + e.target.dataset.delReview, { method: 'DELETE' });
      return await renderReviews();
    }
    if (e.target.dataset.reviewLink) {
      const { link } = await api('/api/admin/appointments/' + e.target.dataset.reviewLink + '/review-link');
      try {
        await navigator.clipboard.writeText(link);
        return notify('Посилання на відгук скопійовано');
      } catch (err) {
        return prompt('Скопіюйте посилання на відгук:', link);
      }
    }
    if (e.target.id === 'clientsActiveBtn' || e.target.id === 'clientsArchiveBtn') {
      state.clientsArchived = e.target.id === 'clientsArchiveBtn';
      return await renderClients();
    }
    if (e.target.dataset.archiveClient) {
      await api('/api/admin/clients/' + e.target.dataset.archiveClient + '/archive', { method: 'POST' });
      notify('Клієнта перенесено в архів');
      return await loadClients();
    }
    if (e.target.dataset.eraseClient) {
      if (await eraseClient(e.target.dataset.eraseClient)) await loadClients();
      return;
    }
    if (e.target.dataset.restore) {
      await api('/api/admin/clients/' + e.target.dataset.restore + '/restore', { method: 'POST' });
      notify('Клієнта повернуто з архіву');
      return await loadClients();
    }

    if (e.target.id === 'cmpOpen') return openCompare('slider');

    if (e.target.id === 'cpConsentPrint') {
      const [st, c] = await Promise.all([api('/api/settings'), api('/api/admin/clients/' + state.currentClient)]);
      const s = st.studio;
      const who = s.owner_legal ? esc(s.owner_legal) + ' (кабінет «' + esc(s.name) + '»)' : 'кабінету «' + esc(s.name) + '»';
      const place = [s.city, s.address].filter(Boolean).map(esc).join(', ');
      printHtml(`<div class="consent-print">
          <h1>Згода на фотографування стоп<br>і зберігання фото</h1>
          <p>Я, <span class="fill">${esc(c.name)}</span>, телефон <span class="fill">${esc(c.phone)}</span>,</p>
          <p>даю згоду ${who} на фотографування стану моїх стоп і зберігання цих фото, щоб вести історію лікування й бачити його результат.</p>
          <p>Мене повідомлено, що:</p>
          <ul>
            <li>фото бачать лише адміністратор кабінету і майстер, який мене веде;</li>
            <li>фото не публікуються і не передаються іншим особам без моєї окремої згоди;</li>
            <li>фото зберігаються на сервері кабінету з резервною копією;</li>
            <li>я можу відкликати згоду будь-коли: тоді нові фото не робитимуть, а наявні видалять на мою вимогу;</li>
            <li>обробка відбувається відповідно до Закону України «Про захист персональних даних».</li>
          </ul>
          <div class="consent-sign">
            <div>Дата: «____» ______________ 20___ р.</div>
            <div>Підпис: ______________ / ______________________</div>
          </div>
          ${place || s.phone ? `<p class="consent-foot">${place}${place && s.phone ? ' · ' : ''}${esc(s.phone || '')}</p>` : ''}
        </div>`);
      return;
    }

    if (e.target.dataset.certPrint) {
      const c = certList.find((x) => x.id === Number(e.target.dataset.certPrint));
      if (c) await printCertificate(c);
      return;
    }
    if (e.target.dataset.certUse) {
      const note = prompt('Позначити сертифікат використаним. Примітка (необов\'язково), наприклад «медичний педикюр, Олена»:');
      if (note === null) return;
      await api('/api/admin/certificates/' + e.target.dataset.certUse + '/use', { method: 'POST', body: { note } });
      notify('Сертифікат позначено використаним');
      return await renderCertificates();
    }
    if (e.target.dataset.certVoid) {
      if (!confirm('Скасувати сертифікат? Код перестане діяти.')) return;
      await api('/api/admin/certificates/' + e.target.dataset.certVoid + '/void', { method: 'POST' });
      notify('Сертифікат скасовано');
      return await renderCertificates();
    }

    if (e.target.dataset.matIn || e.target.dataset.matOut) {
      const id = e.target.dataset.matIn || e.target.dataset.matOut;
      const isIn = !!e.target.dataset.matIn;
      const v = prompt(isIn ? 'Скільки надійшло?' : 'Скільки списати (брак, термін придатності, інше)?');
      if (v === null) return;
      const n = Number(String(v).replace(',', '.'));
      if (!Number.isFinite(n) || n <= 0) return notify('Вкажіть додатне число', true);
      const note = isIn ? '' : (prompt('Причина списання (необов\'язково)') || '');
      await api('/api/admin/materials/' + id + '/move', { method: 'POST', body: { delta: isIn ? n : -n, note } });
      notify(isIn ? 'Прихід записано' : 'Списано');
      return await renderMaterials();
    }
    if (e.target.dataset.matSave) {
      const row = e.target.closest('tr');
      await api('/api/admin/materials/' + e.target.dataset.matSave, { method: 'PUT', body: {
        name: row.querySelector('.m-name').value, unit: row.querySelector('.m-unit').value,
        min_qty: row.querySelector('.m-min').value || 0, active: row.querySelector('.m-active').checked,
      } });
      notify('Збережено');
      return await renderMaterials();
    }
    if (e.target.id === 'matSvcSave') {
      const items = [...document.querySelectorAll('.sm-amount')].map((i) => ({ material_id: Number(i.dataset.material), amount: i.value || 0 }));
      await api('/api/admin/services/' + matService + '/materials', { method: 'PUT', body: { items } });
      return notify('Витрату збережено');
    }

    if (e.target.id === 'clientPwReset' && state.currentClient) {
      if (!confirm('Скинути пароль кабінету цього клієнта?\n\nРобіть це лише на прохання самого клієнта: переконайтеся, що говорите з власником номера (наприклад, подзвоніть на цей номер).\n\nСтарий пароль перестане діяти, клієнта буде виведено з кабінету на всіх пристроях.')) return;
      const r = await api('/api/admin/clients/' + state.currentClient + '/reset-password', { method: 'POST' });
      $('#pwResetBox').innerHTML = `<div class="pw-reset-box">
          <p>Тимчасовий пароль (показується лише зараз):</p>
          <p class="pw-temp"><code id="pwTemp">${esc(r.password)}</code> <button class="btn btn-ghost small" type="button" id="pwCopy">Копіювати</button></p>
          <p class="muted">Продиктуйте його клієнту або надішліть особисто. Діє ${r.hours} годин. Клієнт входить на сайті зі своїм номером і цим паролем, після чого одразу задає свій.</p></div>`;
      notify('Тимчасовий пароль видано');
      return;
    }
    if (e.target.id === 'pwCopy') {
      // navigator.clipboard працює лише на https; на http://192.168… — копіюємо через виділення тексту
      const text = $('#pwTemp').textContent;
      let ok = false;
      try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); ok = true; } } catch { /* далі запасний */ }
      if (!ok) {
        try {
          const range = document.createRange(); range.selectNodeContents($('#pwTemp'));
          const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
          ok = document.execCommand('copy');
        } catch { ok = false; }
      }
      notify(ok ? 'Скопійовано' : 'Не вдалося скопіювати — виділіть пароль вручну', !ok);
      return;
    }
    if (e.target.id === 'clientVerify' && state.currentClient) {
      if (!confirm('Ви подзвонили на цей номер і переконалися, що кабінет зареєструвала саме ця людина?')) return;
      await api('/api/admin/clients/' + state.currentClient + '/verify-phone', { method: 'POST' });
      notify('Номер кабінету підтверджено');
      return await renderClient(state.currentClient);
    }
    if (e.target.id === 'clientErase' && state.currentClient) {
      if (!(await eraseClient(state.currentClient))) return;
      state.currentClient = null;
      state.currentClientData = null;
      return show('clients');
    }

    if (e.target.id === 'clientBook' && state.currentClientData) {
      const c = state.currentClientData;
      // суперадміну підставляємо майстра з останнього запису клієнта; майстер записує до себе
      state.apptForm = { mode: 'new', preset: { name: c.name, phone: c.phone, masterId: isSuper() ? (c.appointments[0]?.master_id || '') : '' } };
      return show('appointments');
    }

    if (e.target.dataset.courseBook) {
      const [pi, si] = e.target.dataset.courseBook.split(':').map(Number);
      const p = currentCourses[pi], st = p && p.steps[si];
      if (!st) return;
      state.apptForm = { mode: 'new', preset: {
        serviceId: p.next_service_id, date: st.planned >= today() ? st.planned : today(),
        masterId: isSuper() ? p.start.master_id : '', name: p.client.name, phone: p.client.phone,
      } };
      return show('appointments');
    }

    if (e.target.dataset.delPhoto) {
      if (!confirm('Видалити фото? Його не можна буде відновити.')) return;
      await api('/api/admin/client-photos/' + e.target.dataset.delPhoto, { method: 'DELETE' });
      notify('Фото видалено');
      return await loadClientPhotos(state.currentClient);
    }

    if (e.target.closest('[data-open-photo]')) {
      const img = e.target.closest('[data-open-photo]').querySelector('img');
      if (img && img.src.startsWith('blob:')) window.open(img.src, '_blank', 'noopener');
      return;
    }

    if (e.target.id === 'saveClientNote') {
      await api(`/api/admin/clients/${state.currentClient}/note`, { method: 'PUT', body: { note: $('#clientNote').value } });
      return notify('Нотатку збережено');
    }

    if (e.target.dataset.saveVisitNote) {
      const input = e.target.closest('tr').querySelector('.visit-note');
      await api(`/api/admin/appointments/${e.target.dataset.saveVisitNote}/note`, { method: 'PUT', body: { note: input.value } });
      return notify('Нотатку до візиту збережено');
    }

    if (e.target.id === 'tgDetect') {
      e.target.disabled = true;
      try {
        const { chats } = await api('/api/admin/telegram/detect', { method: 'POST', body: { token: $('#tgForm [name=token]').value } });
        if (!chats.length) return notify('За останню добу бот не отримав від вас повідомлень. Напишіть йому в Telegram будь-що й натисніть ще раз', true);
        const last = chats[chats.length - 1];
        $('#tgForm [name=chatId]').value = last.id;
        $('#tgFound').textContent = `Знайдено чат: ${last.name}. Тепер натисніть «Зберегти».`;
        return;
      } finally {
        e.target.disabled = false;
      }
    }

    if (e.target.id === 'tgTest') {
      e.target.disabled = true;
      try {
        await api('/api/admin/telegram/test', { method: 'POST' });
        notify('Тест надіслано. Перевірте Telegram');
        return await renderTelegram(); // прибрати попередження про помилку
      } catch (err) {
        notify(err.message, true);
        return await renderTelegram().catch(() => {}); // показати помилку в розділі
      } finally {
        if (e.target.isConnected) e.target.disabled = false;
      }
    }

    if (e.target.id === 'tgOff') {
      if (!confirm('Вимкнути сповіщення й видалити збережений токен бота?')) return;
      await api('/api/admin/telegram', { method: 'DELETE' });
      notify('Сповіщення вимкнено');
      return await renderTelegram();
    }

    if (e.target.dataset.delMsg) {
      if (!state.currentConv) return;
      if (!confirm('Видалити це повідомлення? Воно зникне і в клієнта. Відновити його буде неможливо.')) return;
      await api(`/api/admin/conversations/${state.currentConv}/messages/${e.target.dataset.delMsg}`, { method: 'DELETE' });
      notify('Повідомлення видалено');
      return;
    }

    if (e.target.id === 'deleteConv') {
      if (!state.currentConv) return;
      if (!confirm('Видалити цей діалог і всі його повідомлення? Відновити їх буде неможливо.')) return;
      const id = state.currentConv;
      state.currentConv = null;
      await api(`/api/admin/conversations/${id}`, { method: 'DELETE' });
      notify('Діалог видалено');
      return await renderChat();
    }

    if (e.target.dataset.delBlock) {
      await api(`/api/admin/blocks/${e.target.dataset.delBlock}`, { method: 'DELETE' });
      notify('Блок видалено');
      return await renderBlocks();
    }

    if (e.target.dataset.delBreak) {
      for (const id of e.target.dataset.delBreak.split(',')) {
        await api(`/api/admin/breaks/${id}`, { method: 'DELETE' });
      }
      notify('Перерву видалено');
      return await renderBreaks();
    }

    if (e.target.dataset.saveService) {
      const row = e.target.closest('tr');
      await api(`/api/admin/services/${e.target.dataset.saveService}`, { method: 'PATCH', body: readServiceRow(row) });
      notify('Послугу збережено');
    }
  } catch (err) {
    notify(err.message, true);
  }
});

view.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form));
  try {
    if (form.id === 'breakForm') {
      const weekdays = [...form.querySelectorAll('input[name="wd"]:checked')].map((x) => Number(x.value));
      const r = await api('/api/admin/breaks', {
        method: 'POST',
        body: { weekdays, start_time: data.start_time, end_time: data.end_time, note: data.note, master_id: isSuper() ? schedMasterId() : undefined },
      });
      await renderBreaks();
      if (!r.added) return notify('Така перерва вже є');
      if (r.clashes > 0) {
        return notify(`Перерву додано. Увага: на цей час уже є записів: ${r.clashes}. Вони залишаються чинними, перевірте їх у вкладці «Записи».`, true);
      }
      return notify('Перерву додано');
    }

    if (form.id === 'blockForm') {
      await api('/api/admin/blocks', {
        method: 'POST',
        body: { date: state.blockDate, start_time: data.start_time, end_time: data.end_time, note: data.note, master_id: isSuper() ? schedMasterId() : undefined },
      });
      notify('Блок додано');
      return await renderBlocks();
    }

    if (form.id === 'serviceForm') {
      await api('/api/admin/services', {
        method: 'POST',
        body: {
          name: data.name,
          description: data.description,
          duration_min: Number(data.duration_min),
          price_uah: Number(data.price_uah),
          price_note: data.price_note || '',
          repeat_weeks: Number(data.repeat_weeks || 0),
        },
      });
      notify('Послугу додано');
      return await renderServices();
    }

    if (form.id === 'studioForm') {
      await api('/api/admin/studio', { method: 'PUT', body: data });
      notify('Збережено. На сайті зміни видно після оновлення сторінки');
      return await renderStudio();
    }

    if (form.id === 'tgForm') {
      await api('/api/admin/telegram', { method: 'PUT', body: data });
      notify('Збережено. Натисніть «Надіслати тест», щоб перевірити');
      return await renderTelegram();
    }

    if (form.id === 'replyForm') {
      const input = $('#replyInput');
      const body = input.value.trim();
      if (!body || !state.currentConv || !state.ws || state.ws.readyState !== 1) return;
      state.ws.send(JSON.stringify({ type: 'reply', conversationId: state.currentConv, body }));
      input.value = '';
    }
  } catch (err) {
    notify(err.message, true);
  }
});
