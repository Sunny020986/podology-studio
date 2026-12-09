// Новий запис і перенесення (форма у вкладці «Записи»): послуги, майстер, вільний час, пошук клієнта

import { $, api, esc, fmtDate, isSuper, notify, state, today } from './core.js';
import { renderAppointments } from './appointments.js';

// ----- Новий запис і перенесення (форма в «Записах») -----
state.apptView = 'table';   // 'table' | 'day' | 'week'
state.calDate = today();
state.apptForm = null;      // null | { mode: 'new', preset } | { mode: 'move', appt }
state.afTime = null;        // обраний час у формі
export let afData = null;        // послуги й майстри для форми
export const weekdayOf = (d) => (new Date(d + 'T12:00:00').getDay() + 6) % 7; // 0 = понеділок
export const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const toHHMM = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

async function loadFormData() {
  const [services, mastersPub] = await Promise.all([
    fetch('/api/services').then((r) => r.json()),
    fetch('/api/masters').then((r) => r.json()),
  ]);
  // Майстер бачить лише свої послуги
  const own = !isSuper() ? mastersPub.find((m) => m.id === state.me.master.id) : null;
  afData = { services: own ? services.filter((s) => own.services.includes(s.id)) : services, masters: mastersPub };
}

// Кілька послуг в одному візиті (новий запис): додаткові послуги, разом — тривалість і ціна
state.afExtra = [];
const afSvc = (id) => afData.services.find((x) => x.id === Number(id));
const afAll = () => [Number($('#afService')?.value), ...state.afExtra].map(afSvc).filter(Boolean);
const afExtraQ = () => (state.afExtra.length ? '&extra=' + state.afExtra.join(',') : '');
export function renderAfExtras() {
  const box = $('#afExtras');
  if (!box) return;
  const main = Number($('#afService').value);
  state.afExtra = state.afExtra.filter((id) => id !== main);
  box.innerHTML = state.afExtra.map((id) => { const x = afSvc(id); return x ? `<span class="extra-chip">+ ${esc(x.name)} <button type="button" data-af-del-extra="${x.id}" aria-label="Прибрати ${esc(x.name)}">×</button></span>` : ''; }).join('');
  const left = afData.services.filter((x) => x.id !== main && !state.afExtra.includes(x.id));
  $('#afAddSvc').hidden = !left.length || state.afExtra.length >= 4;
  $('#afAddSel').hidden = true;
  const all = afAll();
  const dur = all.reduce((t, x) => t + x.duration_min, 0);
  const sum = all.reduce((t, x) => t + (x.price_uah > 0 ? x.price_uah : 0), 0);
  const un = all.filter((x) => !(x.price_uah > 0)).map((x) => x.name + (x.price_note ? ' (' + x.price_note + ')' : ''));
  $('#afTotal').textContent = state.afExtra.length
    ? `Разом: ${Math.floor(dur / 60) ? Math.floor(dur / 60) + ' год ' : ''}${dur % 60 ? dur % 60 + ' хв' : ''} · ${sum ? sum + ' грн' : 'ціна уточнюється'}${un.length && sum ? ' + ' + un.join(', ') : ''}`
    : '';
}

export async function renderApptForm() {
  await loadFormData();
  state.afExtra = [];
  const move = state.apptForm.mode === 'move';
  const a = move ? state.apptForm.appt : null;
  const preset = state.apptForm.preset || {};
  const serviceId = move ? a.service_id : (preset.serviceId || afData.services[0]?.id);
  const masterId = move ? a.master_id : (preset.masterId || '');
  const date = move ? a.date : (preset.date && preset.date >= today() ? preset.date : today());
  state.afTime = preset.time || null;
  const svcOptions = afData.services.map((s) => '<option value="' + s.id + '"' + (s.id === serviceId ? ' selected' : '') + '>' + esc(s.name) + ' · ' + s.duration_min + ' хв</option>').join('');
  $('#view').innerHTML =
    '<button class="btn btn-ghost small" type="button" id="apptFormBack">← Назад</button>' +
    '<form class="appt-form" id="apptForm">' +
    '<h3>' + (move ? 'Перенести запис' : 'Новий запис') + '</h3>' +
    (move ? '<p class="muted">' + esc(a.client_name) + ', ' + esc(a.client_phone) + ' · ' + esc(a.service) + ' · зараз: ' + fmtDate(a.date) + ' о ' + a.start_time + (a.master ? ', майстер ' + esc(a.master) : '') + '</p>' : '') +
    (move ? '<input type="hidden" id="afService" value="' + serviceId + '">'
      : '<label class="step-label" for="afService">Послуга</label><select class="input" id="afService">' + svcOptions + '</select>' +
        '<div class="extra-svcs" id="afExtras"></div>' +
        '<div class="extra-add"><button type="button" class="btn btn-ghost small" id="afAddSvc">+ Додати ще послугу</button>' +
        '<select class="input" id="afAddSel" hidden aria-label="Додати послугу до цього візиту"></select></div>' +
        '<div class="muted" id="afTotal"></div>') +
    (isSuper() ? '<label class="step-label" for="afMaster">Майстер</label><select class="input" id="afMaster"></select>' : '') +
    '<label class="step-label" for="afDate">Дата</label><input class="input" type="date" id="afDate" min="' + today() + '" value="' + date + '">' +
    '<div class="step-label">Вільний час</div><div class="slots-grid" id="afSlots"></div>' +
    (move ? '' :
      '<div class="step-label">Клієнт</div>' +
      '<div class="combo" id="afCombo"><input class="input" id="afFind" type="search" autocomplete="off" placeholder="Знайти в базі: ім\'я або телефон"' +
      ' role="combobox" aria-expanded="false" aria-controls="afFindList" aria-autocomplete="list" aria-label="Знайти клієнта в базі">' +
      '<ul class="suggest" id="afFindList" role="listbox" hidden></ul></div>' +
      '<div class="af-picked" id="afPicked" hidden></div>' +
      '<input class="input" id="afName" maxlength="60" placeholder="Ім\'я" aria-label="Ім\'я клієнта" required value="' + esc(preset.name || '') + '">' +
      '<input class="input" id="afPhone" type="tel" maxlength="30" placeholder="Телефон" aria-label="Телефон клієнта" required value="' + esc(preset.phone || '') + '">' +
      '<small class="muted af-hint">Новий клієнт — просто впишіть ім\'я й телефон.</small>' +
      '<textarea class="input" id="afComment" rows="2" maxlength="500" placeholder="Коментар (необов\'язково)"></textarea>') +
    '<div class="toolbar"><button class="btn btn-primary" type="submit">' + (move ? 'Перенести' : 'Записати') + '</button></div>' +
    '</form>';
  fillMasterOptions(masterId);
  if (!move) { setupClientFind(); renderAfExtras(); }
  await loadFormSlots();
}

// Пошук клієнта з бази у формі запису: ім'я або телефон; вибір підставляє ім'я й телефон
function showPicked(c) {
  const box = $('#afPicked');
  if (!box) return;
  box.hidden = false;
  box.innerHTML = `<span>✓ З бази: <strong>${esc(c.name)}</strong>, ${esc(c.phone)}` +
    (c.visits ? ` · візитів: ${c.visits}` : '') + '</span>' +
    (c.next_visit ? `<span class="af-note">Уже записаний на ${fmtDate(c.next_visit)}.</span>` : '') +
    (c.noshow_streak >= 2 ? `<span class="badge-warn">⚠ не прийшов ${c.noshow_streak} рази поспіль</span>` : '') +
    '<button type="button" class="btn btn-ghost small" id="afUnpick">Інший клієнт</button>';
}
function setupClientFind() {
  const input = $('#afFind');
  const list = $('#afFindList');
  if (!input) return;
  let items = [];
  let active = -1;
  let timer = null;
  let seq = 0;
  const meta = (c) => [c.visits ? 'візитів: ' + c.visits : 'ще не був на прийомі', c.last_visit ? 'останній ' + fmtDate(c.last_visit) : '',
    c.next_visit ? 'записаний на ' + fmtDate(c.next_visit) : ''].filter(Boolean).join(' · ');
  const close = () => { list.hidden = true; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const render = () => {
    list.innerHTML = items.length
      ? items.map((c, i) => `<li role="option" id="afOpt${i}" aria-selected="${i === active}"><button type="button" tabindex="-1" class="suggest-item${i === active ? ' is-active' : ''}" data-pick="${i}">` +
        `<strong>${esc(c.name)}</strong> <span class="muted">${esc(c.phone)}</span>` +
        (c.archived ? ' <span class="cert-st cert-void">в архіві</span>' : '') +
        (c.noshow_streak >= 2 ? ` <span class="badge-warn">⚠ неявок поспіль: ${c.noshow_streak}</span>` : '') +
        `<br><small class="muted">${esc(meta(c))}</small></button></li>`).join('')
      : '<li class="suggest-empty muted">Не знайдено. Новий клієнт — впишіть ім\'я й телефон нижче.</li>';
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (active >= 0) input.setAttribute('aria-activedescendant', 'afOpt' + active); else input.removeAttribute('aria-activedescendant');
    list.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  };
  const search = async () => {
    const q = input.value.trim();
    if (q.length < 2) { items = []; close(); return; }
    const my = ++seq;
    try {
      const r = await api('/api/admin/client-search?q=' + encodeURIComponent(q));
      if (my !== seq || document.activeElement !== input) return; // прийшла застаріла відповідь або поле вже покинули
      items = r;
      active = r.length ? 0 : -1;
      render();
    } catch (err) { notify(err.message, true); }
  };
  const pick = (c) => {
    $('#afName').value = c.name;
    $('#afPhone').value = c.phone;
    input.value = '';
    close();
    showPicked(c);
  };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 200); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') e.preventDefault(); // Enter у пошуку не відправляє форму
    if (e.key === 'Escape') return close();
    if (list.hidden || !items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % items.length; render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + items.length) % items.length; render(); }
    else if (e.key === 'Enter' && active >= 0) pick(items[active]);
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
  list.addEventListener('mousedown', (e) => e.preventDefault()); // поле не втрачає фокус до вибору
  list.addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (b) pick(items[Number(b.dataset.pick)]); });
  $('#afPicked').addEventListener('click', (e) => {
    if (e.target.id !== 'afUnpick') return;
    $('#afName').value = '';
    $('#afPhone').value = '';
    $('#afPicked').hidden = true;
    input.focus();
  });
  // Вписали повний телефон знайомого клієнта, а ім'я порожнє — підставляємо ім'я з бази
  let phoneTimer = null;
  $('#afPhone').addEventListener('input', () => {
    $('#afPicked').hidden = true;
    clearTimeout(phoneTimer);
    phoneTimer = setTimeout(async () => {
      if (!$('#afPhone')) return; // форму вже закрили (запис зроблено)
      const d = $('#afPhone').value.replace(/\D/g, '');
      if (d.length < 9 || $('#afName').value.trim()) return;
      const r = await api('/api/admin/client-search?q=' + encodeURIComponent(d)).catch(() => []);
      const exact = r.filter((c) => c.key === d.slice(-9));
      if (exact.length === 1 && $('#afName') && !$('#afName').value.trim()) { $('#afName').value = exact[0].name; showPicked(exact[0]); }
    }, 300);
  });
  $('#afName').addEventListener('input', () => { $('#afPicked').hidden = true; });
}

export function fillMasterOptions(selected) {
  const sel = $('#afMaster');
  if (!sel) return;
  const sid = Number($('#afService').value);
  const want = state.apptForm.mode === 'move' ? [sid] : [sid, ...state.afExtra];
  const list = afData.masters.filter((m) => want.every((id) => m.services.includes(id)));
  const move = state.apptForm.mode === 'move';
  sel.innerHTML = (move ? '' : '<option value="">Будь-який вільний</option>') +
    list.map((m) => '<option value="' + m.id + '"' + (String(m.id) === String(selected) ? ' selected' : '') + '>' + esc(m.name) + '</option>').join('');
}

export async function loadFormSlots() {
  const box = $('#afSlots');
  if (!box) return;
  const sid = $('#afService').value;
  const date = $('#afDate').value;
  const mid = $('#afMaster') ? $('#afMaster').value : '';
  const ex = state.apptForm.mode === 'move' ? '&excludeId=' + state.apptForm.appt.id : '';
  box.innerHTML = '<span class="muted">Завантажую…</span>';
  try {
    const r = await api('/api/admin/slots?serviceId=' + sid + '&date=' + date + (mid ? '&masterId=' + mid : '') + ex + (state.apptForm.mode === 'move' ? '' : afExtraQ()));
    if (state.afTime && !r.slots.includes(state.afTime)) state.afTime = null;
    box.innerHTML = r.slots.length
      ? r.slots.map((t) => '<button type="button" class="slot' + (t === state.afTime ? ' selected' : '') + '" data-af-time="' + t + '">' + t + '</button>').join('')
      : '<span class="muted slots-empty">На цю дату вільного часу немає.</span>';
  } catch (err) {
    box.innerHTML = '<span class="muted">' + esc(err.message) + '</span>';
  }
}

// Подання форми запису: окремий обробник, щоб не потрапити в загальну обробку форм нижче
$('#view').addEventListener('submit', async (e) => {
  if (e.target.id !== 'apptForm') return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (!state.afTime) return notify('Оберіть вільний час', true);
  const mid = $('#afMaster') ? $('#afMaster').value : '';
  try {
    if (state.apptForm.mode === 'move') {
      const r = await api('/api/admin/appointments/' + state.apptForm.appt.id + '/move', { method: 'PATCH', body: { date: $('#afDate').value, time: state.afTime, masterId: mid ? Number(mid) : undefined } });
      notify('Запис перенесено: ' + fmtDate(r.date) + ' о ' + r.time + (isSuper() ? ', майстер ' + r.master : ''));
    } else {
      const r = await api('/api/admin/appointments', { method: 'POST', body: {
        serviceId: Number($('#afService').value), masterId: mid ? Number(mid) : undefined, date: $('#afDate').value, time: state.afTime,
        name: $('#afName').value, phone: $('#afPhone').value, comment: $('#afComment').value,
        extraServiceIds: state.afExtra.length ? state.afExtra : undefined,
      } });
      notify('Запис додано' + (state.afExtra.length ? ': ' + r.service : '') + (isSuper() ? ', майстер ' + r.master : '') + (r.price && r.price.final ? ` · ${r.price.final} грн` : ''));
    }
    state.apptForm = null;
    await renderAppointments();
  } catch (err) {
    notify(err.message, true);
    if (/зайнят/.test(err.message)) loadFormSlots();
  }
});
