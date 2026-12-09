// Календар дня й тижня у «Записах» і перетягування записів (мишка або утримання пальцем)

import { $, api, esc, fmtDate, isSuper, notify, state, today } from './core.js';
import { apptToolbar, renderAppointments, shiftDay, updateCloseDayCount } from './appointments.js';
import { toHHMM, toMin, weekdayOf } from './appt-form.js';

// ----- Календар дня й тижня -----
export const PPM = 1.4; // пікселів на хвилину: година = 84 px
const mondayOf = (d) => shiftDay(d, -weekdayOf(d));

export async function renderCalendar() {
  const week = state.apptView === 'week';
  const from = week ? mondayOf(state.calDate) : state.calDate;
  const to = week ? shiftDay(from, 6) : state.calDate;
  // Тиждень показуємо для одного майстра; день — для обраного або всіх
  const mid = !isSuper() ? '' : (week ? (state.apptMaster || state.masters.find((m) => m.status === 'active')?.id || '') : state.apptMaster);
  const data = await api('/api/admin/calendar?from=' + from + '&to=' + to + (mid ? '&masterId=' + mid : ''));
  const cols = week
    ? Array.from({ length: 7 }, (_, i) => ({ date: shiftDay(from, i), master: data.masters[0] }))
    : data.masters.map((m) => ({ date: state.calDate, master: m }));
  const hoursOf = (c) => c.master && data.hours.find((h) => h.master_id === c.master.id && h.weekday === weekdayOf(c.date));
  // Межі сітки: від найранішого початку до найпізнішого кінця (з урахуванням записів), округлено до годин
  let start = 24 * 60, end = 0;
  for (const c of cols) {
    const h = hoursOf(c);
    if (h && h.start_time) { start = Math.min(start, toMin(h.start_time)); end = Math.max(end, toMin(h.end_time)); }
  }
  for (const a of data.appointments) { start = Math.min(start, toMin(a.start_time)); end = Math.max(end, toMin(a.end_time)); }
  if (start >= end) { start = 9 * 60; end = 18 * 60; }
  start = Math.floor(start / 60) * 60;
  end = Math.ceil(end / 60) * 60;
  const height = (end - start) * PPM;
  const y = (t) => (toMin(t) - start) * PPM;
  const DAY_NAMES = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];

  const axis = '<div class="cal-axis" style="height:' + height + 'px">' +
    Array.from({ length: (end - start) / 60 + 1 }, (_, i) => '<span style="top:' + (i * 60 * PPM) + 'px">' + toHHMM(start + i * 60) + '</span>').join('') + '</div>';
  const colHtml = cols.map((c) => {
    if (!c.master) return '';
    const h = hoursOf(c);
    const wd = weekdayOf(c.date);
    let inner = '';
    const hol = (data.holidays || []).find((x) => x.date === c.date);
    if (hol) {
      inner += '<div class="cal-off cal-holiday" style="top:0;height:' + height + 'px"><span>Свято' + (hol.note ? ': ' + esc(hol.note) : '') + '</span></div>';
    } else if (!h || !h.start_time) {
      inner += '<div class="cal-off" style="top:0;height:' + height + 'px"><span>Вихідний</span></div>';
    } else {
      if (toMin(h.start_time) > start) inner += '<div class="cal-off" style="top:0;height:' + y(h.start_time) + 'px"></div>';
      if (toMin(h.end_time) < end) inner += '<div class="cal-off" style="top:' + y(h.end_time) + 'px;height:' + (height - y(h.end_time)) + 'px"></div>';
    }
    for (const b of data.breaks.filter((x) => x.master_id === c.master.id && x.weekday === wd)) {
      inner += '<div class="cal-break" style="top:' + y(b.start_time) + 'px;height:' + (y(b.end_time) - y(b.start_time)) + 'px"><span>' + esc(b.note || 'Перерва') + '</span></div>';
    }
    for (const b of data.blocks.filter((x) => x.master_id === c.master.id && x.date === c.date)) {
      inner += '<div class="cal-block" style="top:' + y(b.start_time) + 'px;height:' + (y(b.end_time) - y(b.start_time)) + 'px"><span>' + esc(b.note || 'Заблоковано') + '</span></div>';
    }
    for (const a of data.appointments.filter((x) => x.master_id === c.master.id && x.date === c.date)) {
      const hgt = Math.max(22, y(a.end_time) - y(a.start_time));
      const active = a.status === 'new' || a.status === 'confirmed';
      const mark = !active ? '' : a.client_declined_at ? 'declined' : a.client_confirmed_at ? 'sure' : '';
      inner += '<button type="button" class="cal-appt st-' + a.status + (mark ? ' ' + mark : '') + '" data-cal-appt="' + a.id + '" style="top:' + y(a.start_time) + 'px;height:' + hgt + 'px" title="' +
        esc(a.start_time + '–' + a.end_time + ' ' + a.client_name + ', ' + a.client_phone + ' · ' + a.service +
          (mark === 'declined' ? ' · клієнт попередив, що не прийде' : mark === 'sure' ? ' · клієнт підтвердив візит у Telegram' : '')) + '">' +
        '<b>' + a.start_time + '</b> ' + (mark === 'declined' ? '⚠ ' : mark === 'sure' ? '✓ ' : '') + esc(a.client_name) + '<span>' + esc(a.service) + '</span></button>';
    }
    const head = week
      ? DAY_NAMES[wd] + ' ' + c.date.slice(8, 10) + '.' + c.date.slice(5, 7)
      : esc(c.master.name);
    return '<div class="cal-col"><div class="cal-head' + (c.date === today() ? ' is-today' : '') + '">' + head + '</div>' +
      '<div class="cal-body" style="height:' + height + 'px" data-cal-date="' + c.date + '" data-cal-master="' + c.master.id + '" data-cal-start="' + start + '">' + inner + '</div></div>';
  }).join('');

  const title = week
    ? 'Тиждень ' + fmtDate(from) + ' – ' + fmtDate(to) + (data.masters[0] ? ' · ' + esc(data.masters[0].name) : '')
    : DAY_NAMES[weekdayOf(state.calDate)] + ', ' + fmtDate(state.calDate);
  $('#view').innerHTML = apptToolbar() +
    '<div class="toolbar cal-nav">' +
      '<button class="btn btn-ghost small" type="button" data-cal-shift="-1" aria-label="Назад">‹</button>' +
      '<button class="btn btn-ghost small" type="button" data-cal-shift="0">Сьогодні</button>' +
      '<button class="btn btn-ghost small" type="button" data-cal-shift="1" aria-label="Вперед">›</button>' +
      '<input type="date" id="calDate" value="' + state.calDate + '"><b class="cal-title">' + title + '</b>' +
      '<button class="btn btn-ghost small" type="button" id="calPrint">Друк</button>' +
      '<span class="muted cal-hint">Клік по вільному місцю — новий запис, по запису — перенесення. Запис можна перетягнути: мишкою або утримавши пальцем.</span>' +
    '</div>' +
    (cols.length && cols[0].master
      ? '<div class="cal-wrap"><div class="cal-grid" style="grid-template-columns: 56px repeat(' + cols.length + ', minmax(150px, 1fr))">' +
        '<div class="cal-col cal-axis-col"><div class="cal-head"></div>' + axis + '</div>' + colHtml + '</div></div>'
      : '<p class="muted">Немає активних майстрів для показу.</p>');
  window.__calAppts = data.appointments; // для відкриття форми перенесення
  window.__calMasters = data.masters;
  state.calPrintData = { week, from, to, masters: data.masters, appointments: data.appointments };
  updateCloseDayCount();
}

// ----- Перетягування записів у календарі (день і тиждень) -----
// Мишка: затиснути й тягнути. Телефон: утримати палець пів секунди, потім тягнути (поки тягнеш, сторінка не прокручується).
// Час прив'язується до 15 хв, в іншій колонці — інший майстер (день) або інший день (тиждень).
// Перед збереженням — підтвердження; що час вільний, остаточно перевіряє сервер.
const DRAG_SNAP = 15;
const LONG_PRESS_MS = 450;
export let calDrag = null;
let calClickBlock = false; // після перетягування клік не має відкривати форму

const nowMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest && e.target.closest('#view .cal-appt');
  if (!el || e.button > 0 || calDrag) return;
  const a = (window.__calAppts || []).find((x) => String(x.id) === el.dataset.calAppt);
  if (!a || !['new', 'confirmed'].includes(a.status) || a.date < today()) return;
  calDrag = {
    el, a, pointerId: e.pointerId, touch: e.pointerType !== 'mouse', active: false, timer: null, raf: 0,
    x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, body: el.parentElement,
    dur: toMin(a.end_time) - toMin(a.start_time),
  };
  if (calDrag.touch) calDrag.timer = setTimeout(() => { if (calDrag && !calDrag.active) dragStart(); }, LONG_PRESS_MS);
  window.addEventListener('pointermove', dragMove);
  window.addEventListener('pointerup', dragEnd);
  window.addEventListener('pointercancel', dragCancel);
});
// Поки запис тягнуть пальцем, браузер не прокручує сторінку і не показує меню
document.addEventListener('touchmove', (e) => { if (calDrag && calDrag.active) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', (e) => { if (calDrag) e.preventDefault(); });
document.addEventListener('click', (e) => {
  if (!calClickBlock) return;
  calClickBlock = false;
  e.stopPropagation();
  e.preventDefault();
}, true);

function dragMove(e) {
  const d = calDrag;
  if (!d || e.pointerId !== d.pointerId) return;
  d.x = e.clientX;
  d.y = e.clientY;
  if (!d.active) {
    const moved = Math.hypot(d.x - d.x0, d.y - d.y0);
    if (d.touch) { if (moved > 10) dragCancel(); return; } // палець рушив до утримання — це прокрутка
    if (moved < 5) return;
    dragStart();
  }
  dragPlace();
}
function dragStart() {
  const d = calDrag;
  clearTimeout(d.timer);
  d.active = true;
  d.grab = d.y - d.el.getBoundingClientRect().top; // за яке місце тримають запис
  d.el.classList.add('dragging');
  d.label = document.createElement('div');
  d.label.className = 'drag-time';
  d.el.appendChild(d.label);
  document.body.classList.add('cal-dragging');
  if (d.touch && navigator.vibrate) navigator.vibrate(30);
  dragPlace();
  d.raf = requestAnimationFrame(dragAutoScroll);
}
function dragPlace() {
  const d = calDrag;
  const bodies = [...document.querySelectorAll('#view .cal-body')];
  const body = bodies.find((b) => { const r = b.getBoundingClientRect(); return d.x >= r.left && d.x < r.right; }) || d.body;
  const rect = body.getBoundingClientRect();
  const bStart = Number(body.dataset.calStart);
  const bEnd = bStart + Math.round(body.offsetHeight / PPM);
  let m = Math.round((bStart + (d.y - d.grab - rect.top) / PPM) / DRAG_SNAP) * DRAG_SNAP;
  m = Math.max(bStart, Math.min(bEnd - d.dur, m));
  if (body !== d.body) { body.appendChild(d.el); d.body = body; }
  d.el.style.top = (m - bStart) * PPM + 'px';
  d.date = body.dataset.calDate;
  d.master = Number(body.dataset.calMaster);
  d.time = toHHMM(m);
  d.label.textContent = d.time + '–' + toHHMM(m + d.dur);
  // Червона рамка: перетин з іншим записом цього майстра або минулий час (остаточно вирішує сервер)
  const clash = (window.__calAppts || []).some((x) => x.id !== d.a.id && x.master_id === d.master && x.date === d.date &&
    x.status !== 'cancelled' && toMin(x.start_time) < m + d.dur && toMin(x.end_time) > m);
  d.past = d.date < today() || (d.date === today() && m < nowMinutes());
  d.el.classList.toggle('conflict', clash || d.past);
}
// Біля краю екрана сторінка (і календар убік) прокручуються самі
function dragAutoScroll() {
  const d = calDrag;
  if (!d || !d.active) return;
  const edge = 50;
  const step = 10;
  const dy = d.y < edge ? -step : d.y > window.innerHeight - edge ? step : 0;
  if (dy) window.scrollBy(0, dy);
  let dx = 0;
  const wrap = $('#view .cal-wrap');
  if (wrap && wrap.scrollWidth > wrap.clientWidth) {
    const r = wrap.getBoundingClientRect();
    dx = d.x < r.left + 40 ? -step : d.x > r.right - 40 ? step : 0;
    if (dx) wrap.scrollLeft += dx;
  }
  if (dy || dx) dragPlace();
  d.raf = requestAnimationFrame(dragAutoScroll);
}
function dragCleanup() {
  const d = calDrag;
  if (!d) return null;
  clearTimeout(d.timer);
  cancelAnimationFrame(d.raf);
  window.removeEventListener('pointermove', dragMove);
  window.removeEventListener('pointerup', dragEnd);
  window.removeEventListener('pointercancel', dragCancel);
  document.body.classList.remove('cal-dragging');
  if (d.label) d.label.remove();
  d.el.classList.remove('dragging', 'conflict');
  calDrag = null;
  return d;
}
function dragCancel(e) {
  if (e && calDrag && e.pointerId !== calDrag.pointerId) return;
  const d = dragCleanup();
  if (d && d.active) renderAppointments().catch(() => {}); // повернути запис на місце
}
async function dragEnd(e) {
  if (!calDrag || e.pointerId !== calDrag.pointerId) return;
  const d = dragCleanup();
  if (!d.active) return; // звичайний клік — відкриється форма перенесення
  calClickBlock = true;
  setTimeout(() => { calClickBlock = false; }, 400);
  const a = d.a;
  if (d.date === a.date && d.time === a.start_time && d.master === a.master_id) return renderAppointments();
  if (d.past) { notify('Цей час уже минув', true); return renderAppointments(); }
  const mName = (id) => (window.__calMasters || []).find((m) => m.id === id)?.name || '';
  const msg = 'Перенести запис?\n' + a.client_name + ' · ' + a.service + '\n' +
    fmtDate(a.date) + ' ' + a.start_time + ' → ' + fmtDate(d.date) + ' ' + d.time +
    (d.master !== a.master_id ? '\nМайстер: ' + mName(a.master_id) + ' → ' + mName(d.master) : '');
  if (!confirm(msg)) return renderAppointments();
  try {
    await api('/api/admin/appointments/' + a.id + '/move', { method: 'PATCH', body: { date: d.date, time: d.time, masterId: isSuper() ? d.master : undefined } });
    notify('Запис перенесено: ' + fmtDate(d.date) + ' о ' + d.time);
  } catch (err) {
    notify(err.message, true);
  }
  renderAppointments().catch((err) => notify(err.message, true));
}
