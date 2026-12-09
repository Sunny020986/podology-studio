// Вкладка «Поради»: поради з догляду (чернетки й опубліковані)

import { $, api, esc, fmtDate, notify, state } from './core.js';
import { applyHints } from './hints.js';

// ----- Поради з догляду -----
state.editingTip = null; // null — список, 'new' — нова порада, число — редагування
export async function renderTips() {
  const list = await api('/api/admin/tips');
  if (state.editingTip !== null) {
    const t = state.editingTip === 'new' ? { title: '', summary: '', body: '', published: 0 } : list.find((x) => x.id === state.editingTip);
    if (!t) { state.editingTip = null; return renderTips(); }
    $('#view').innerHTML =
      '<button class="btn btn-ghost small" type="button" id="tipBack">← До списку порад</button>' +
      '<form class="tips-editor" id="tipForm">' +
      '<label class="step-label" for="tipTitle">Заголовок</label><input class="input" id="tipTitle" maxlength="120" required value="' + esc(t.title) + '">' +
      '<label class="step-label" for="tipSummary">Короткий опис (для картки на сайті й пошуку Google)</label><input class="input" id="tipSummary" maxlength="300" value="' + esc(t.summary) + '">' +
      '<label class="step-label" for="tipBody">Текст. Абзаци розділяйте порожнім рядком</label><textarea class="input" id="tipBody" rows="14" maxlength="20000">' + esc(t.body) + '</textarea>' +
      '<label><input type="checkbox" id="tipPublished"' + (t.published ? ' checked' : '') + '> Опублікувати на сайті</label>' +
      '<div class="toolbar"><button class="btn btn-primary" type="submit">Зберегти</button>' +
      (t.slug && t.published ? '<a class="btn btn-ghost small" href="/tips/' + encodeURIComponent(t.slug) + '" target="_blank" rel="noopener">Відкрити на сайті</a>' : '') + '</div>' +
      '</form>';
    applyHints($('#tipForm'));
    return;
  }
  $('#view').innerHTML =
    '<div class="toolbar"><button class="btn btn-primary small" type="button" id="tipNew">+ Нова порада</button>' +
    '<span class="muted">На сайті видно лише опубліковані. Кожна має окрему сторінку, яку бачить Google.</span></div>' +
    '<table><thead><tr><th>Заголовок</th><th>Статус</th><th>Оновлено</th><th></th></tr></thead><tbody>' +
    (list.length ? list.map((t) => '<tr><td>' + esc(t.title) + '</td><td>' + (t.published ? 'Опубліковано' : '<span class="muted">Чернетка</span>') + '</td>' +
      '<td>' + fmtDate(t.updated) + '</td><td><button class="btn btn-ghost small" type="button" data-edit-tip="' + t.id + '">Редагувати</button> ' +
      '<button class="btn btn-ghost small danger" type="button" data-del-tip="' + t.id + '">Видалити</button></td></tr>').join('')
      : '<tr><td colspan="4" class="muted">Порад поки немає.</td></tr>') + '</tbody></table>';
}
// Обробник форми порад: #view уже є в розмітці, тож вішаємо його напряму (змінну view оголошено нижче)
$('#view').addEventListener('submit', async (e) => {
  if (e.target.id !== 'tipForm') return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const body = { title: $('#tipTitle').value, summary: $('#tipSummary').value, body: $('#tipBody').value, published: $('#tipPublished').checked };
  try {
    if (state.editingTip === 'new') await api('/api/admin/tips', { method: 'POST', body });
    else await api('/api/admin/tips/' + state.editingTip, { method: 'PUT', body });
    notify('Пораду збережено');
    state.editingTip = null;
    await renderTips();
  } catch (err) {
    notify(err.message, true);
  }
});
