// Вкладка «Послуги»

import { $, api, esc } from './core.js';
import { applyHints, HINT } from './hints.js';

// ----- Послуги -----
const serviceRow = (s, all = []) => `<tr>
    <td data-label="Назва" class="c-wide"><input type="text" class="f-name" value="${esc(s.name)}" data-hint="${esc(HINT.svcName)}" data-seo="1">
      ${s.slug && s.active ? `<a class="svc-page-link" href="/services/${encodeURIComponent(s.slug)}" target="_blank" rel="noopener" data-hint="${esc(HINT.svcPage)}">Сторінка послуги ↗</a>` : ''}</td>
    <td data-label="Опис" class="c-wide"><input type="text" class="f-desc" maxlength="300" value="${esc(s.description)}" data-hint="${esc(HINT.svcDesc)}" data-seo="1">
      <details class="svc-details"><summary data-hint="${esc(HINT.svcDetails)}" data-seo="1">Текст сторінки послуги${s.details ? ` · ${s.details.length} симв.` : ' · порожньо'}</summary>
        <textarea class="f-details" rows="7" maxlength="4000" placeholder="Як проходить процедура, скільки триває, кому потрібна, що робити після. Абзаци розділяйте порожнім рядком.">${esc(s.details || '')}</textarea>
      </details></td>
    <td data-label="Тривалість, хв"><input type="number" class="f-dur" min="5" max="480" step="5" value="${s.duration_min}"></td>
    <td data-label="Ціна, грн"><input type="number" class="f-price" min="0" step="10" value="${s.price_uah}"></td>
    <td data-label="Орієнтовна ціна (текст)" class="c-wide"><input type="text" class="f-note" maxlength="60" value="${esc(s.price_note)}" placeholder="напр. від 1380 грн"></td>
    <td data-label="Повтор, тижнів"><input type="number" class="f-repeat" min="0" max="52" step="1" value="${s.repeat_weeks || 0}" aria-label="Нагадати про повторний візит через, тижнів" title="0 — не нагадувати"></td>
    <td data-label="Курс лікування" class="c-wide c-course">
      <div class="course-fields">
        <label>повторних візитів <input type="number" class="f-course-visits" min="0" max="20" step="1" value="${s.course_visits || 0}"></label>
        <label>кожні, днів <input type="number" class="f-course-interval" min="0" max="180" step="1" value="${s.course_interval_days || 0}"></label>
        <label>послуга для повторних <select class="f-course-next"><option value="">та сама</option>${all.filter((x) => x.id !== s.id).map((x) => `<option value="${x.id}" ${x.id === s.course_next_service_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      </div>
    </td>
    <td data-label="Знижка на перший візит" class="c-check"><label><input type="checkbox" class="f-first" ${s.first_discount ? 'checked' : ''}> <span class="m-only">Знижка для нових клієнтів</span></label></td>
    <td data-label="Активна" class="c-check"><label><input type="checkbox" class="f-active" ${s.active ? 'checked' : ''}> <span class="m-only">Показувати на сайті</span></label></td>
    <td class="c-wide"><button class="btn btn-ghost small" type="button" data-save-service="${s.id}">Зберегти</button></td>
  </tr>`;

export const readServiceRow = (row) => ({
  name: row.querySelector('.f-name').value,
  description: row.querySelector('.f-desc').value,
  details: row.querySelector('.f-details') ? row.querySelector('.f-details').value : undefined,
  duration_min: Number(row.querySelector('.f-dur').value),
  price_uah: Number(row.querySelector('.f-price').value),
  price_note: row.querySelector('.f-note').value,
  repeat_weeks: Number(row.querySelector('.f-repeat').value || 0),
  course_visits: Number(row.querySelector('.f-course-visits').value || 0),
  course_interval_days: Number(row.querySelector('.f-course-interval').value || 0),
  course_next_service_id: row.querySelector('.f-course-next').value || null,
  active: row.querySelector('.f-active').checked ? 1 : 0,
  first_discount: row.querySelector('.f-first').checked ? 1 : 0,
});

export async function renderServices() {
  const list = await api('/api/admin/services');
  $('#view').innerHTML = `
      <p class="seo-legend">🔍 Назва, короткий опис і «Текст сторінки послуги» впливають на те, як послугу знаходять у Google: у кожної активної послуги є окрема сторінка. Наведіть мишку на поле й потримайте секунду (на телефоні — торкніться значка 🔍), щоб побачити підказку.</p>
      <table class="card-table svc-table">
        <thead><tr><th>Назва</th><th>Опис</th><th>Хв</th><th>Ціна, грн</th><th>Орієнтовна ціна (текст)</th><th title="Через скільки тижнів бот нагадає про повторний візит. 0 — не нагадувати">Повтор, тижнів</th><th title="Наприклад: встановлення скоби, потім 4 корекції кожні 21 день. 0 — без курсу">Курс лікування</th><th title="Знижка для клієнта, який ще не мав у нас записів. Відсоток задається у вкладці «Кабінет»">Знижка на перший візит</th><th>Активна</th><th></th></tr></thead>
        <tbody>${list.map((x) => serviceRow(x, list)).join('')}</tbody>
      </table>
      <h3 style="margin-bottom:8px">Нова послуга</h3>
      <form class="inline-form" id="serviceForm">
        <input name="name" placeholder="Назва" required maxlength="80" data-hint="${esc(HINT.svcName)}" data-seo="1">
        <input name="description" placeholder="Короткий опис" maxlength="300" data-hint="${esc(HINT.svcDesc)}" data-seo="1">
        <input name="duration_min" type="number" min="5" max="480" step="5" placeholder="Хв" required>
        <input name="price_uah" type="number" min="0" step="10" placeholder="Ціна, грн" required>
        <input name="price_note" maxlength="60" placeholder="Орієнтовна ціна (необов'язково)">
        <input name="repeat_weeks" type="number" min="0" max="52" placeholder="Повтор, тижнів" title="0 або порожньо — не нагадувати">
        <button class="btn btn-primary small" type="submit">Додати</button>
      </form>
      <p class="muted small-note">Детальний текст сторінки нової послуги можна дописати після додавання: «Текст сторінки послуги» в її рядку.</p>`;
  applyHints($('#view'));
}
