// Вкладка «Відгуки»

import { $, api, esc, fmtDate } from './core.js';

// ----- Відгуки -----
const REVIEW_STATUS = { pending: 'Чекає схвалення', approved: 'На сайті', hidden: 'Приховано' };
export async function renderReviews() {
  const list = await api('/api/admin/reviews');
  const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
  $('#view').innerHTML =
    '<p class="muted">Наступного дня після візиту бот надсилає клієнту посилання на відгук (якщо клієнт підключив Telegram). ' +
    'На сайті видно лише відгуки зі статусом «На сайті». Посилання можна взяти й самому: «Записи» → «Архів» → «Відгук».</p>' +
    '<table><thead><tr><th>Дата</th><th>Клієнт</th><th>Послуга</th><th>Оцінка</th><th style="width:38%">Текст</th><th>Статус</th><th></th></tr></thead><tbody>' +
    (list.length ? list.map((r) => '<tr>' +
      '<td>' + fmtDate(r.date) + '</td><td>' + esc(r.name) + '</td><td>' + esc(r.service) + '</td>' +
      '<td class="review-stars" aria-label="' + r.rating + ' з 5">' + stars(r.rating) + '</td>' +
      '<td>' + (esc(r.text) || '<span class="muted">без тексту</span>') + '</td>' +
      '<td><select data-review-status="' + r.id + '">' + Object.entries(REVIEW_STATUS).map(([k, v]) => '<option value="' + k + '"' + (k === r.status ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></td>' +
      '<td><button class="btn btn-ghost small danger" type="button" data-del-review="' + r.id + '">Видалити</button></td></tr>').join('')
      : '<tr><td colspan="7" class="muted">Відгуків поки немає.</td></tr>') +
    '</tbody></table>';
}
