// Вкладка «Майстри»: додати, змінити, заблокувати, фото

import { $, api, esc, notify, state } from './core.js';

// ----- Майстри (лише суперадмін) -----
const M_STATUS = { active: 'Працює', blocked: 'Заблоковано' };
state.editingMaster = null; // null — список, 'new' — новий майстер, число — редагування
export async function renderMasters() {
  state.masters = await api('/api/admin/masters');
  if (state.editingMaster !== null) {
    const services = await api('/api/admin/services');
    const m = state.editingMaster === 'new'
      ? { name: '', login: '', bio: '', photo: '', services: services.filter((s) => s.active).map((s) => s.id), has_password: false }
      : state.masters.find((x) => x.id === state.editingMaster);
    if (!m) { state.editingMaster = null; return renderMasters(); }
    const isNew = state.editingMaster === 'new';
    $('#view').innerHTML =
      '<button class="btn btn-ghost small" type="button" id="masterBack">← До списку майстрів</button>' +
      '<form class="master-form" id="masterForm">' +
      '<h3>' + (isNew ? 'Новий майстер' : esc(m.name)) + '</h3>' +
      '<label class="step-label" for="mfName">Ім\'я (так його бачать клієнти)</label>' +
      '<input class="input" id="mfName" maxlength="60" required value="' + esc(m.name) + '">' +
      '<label class="step-label" for="mfLogin">Логін для входу в адмінку</label>' +
      '<input class="input" id="mfLogin" maxlength="30" required autocomplete="off" placeholder="напр. olena" value="' + esc(m.login) + '">' +
      '<label class="step-label" for="mfPass">' + (isNew ? 'Пароль (не менше 8 символів)' : 'Новий пароль' + (m.has_password ? ' (порожньо — не змінювати)' : ' — ще не задано, майстер не може увійти')) + '</label>' +
      '<input class="input" id="mfPass" type="text" minlength="8" maxlength="100" autocomplete="new-password"' + (isNew ? ' required' : '') + '>' +
      '<label class="step-label" for="mfBio">Про майстра (для блоку «Наші майстри» на сайті)</label>' +
      '<textarea class="input" id="mfBio" rows="3" maxlength="600" placeholder="Досвід, спеціалізація, чим допомагає">' + esc(m.bio || '') + '</textarea>' +
      (isNew ? '<p class="muted">Фото можна додати після збереження майстра.</p>'
        : '<div class="step-label">Фото</div><div class="mf-photo">' +
          (m.photo ? '<img src="/media/masters/' + esc(m.photo) + '" alt="Фото: ' + esc(m.name) + '" id="mfPhotoImg">' : '<div class="mf-photo-empty" id="mfPhotoImg">' + esc(m.name.slice(0, 1)) + '</div>') +
          '<label class="btn btn-ghost small">Завантажити фото<input type="file" id="mfPhoto" accept="image/*" hidden></label>' +
          (m.photo ? '<button class="btn btn-ghost small danger" type="button" id="mfPhotoDel">Прибрати фото</button>' : '') + '</div>') +
      (isNew ? '' : '<div class="step-label">Календар у телефоні</div><div id="mfCal"><button class="btn btn-ghost small" type="button" id="mfCalNew">Створити посилання для майстра</button> <small class="muted">Нове посилання скасовує попереднє.</small></div>') +
      '<fieldset class="svc-field"><legend class="step-label">Послуги, які робить майстер</legend>' +
      '<div class="toolbar"><button class="btn btn-ghost small" type="button" id="svcAll">Позначити всі</button><button class="btn btn-ghost small" type="button" id="svcNone">Зняти всі</button></div>' +
      '<div class="svc-grid">' + services.map((s) => '<label class="svc-check"><input type="checkbox" name="svc" value="' + s.id + '"' +
        (m.services.includes(s.id) ? ' checked' : '') + '> ' + esc(s.name) + (s.active ? '' : ' <span class="muted">(вимкнена)</span>') + '</label>').join('') + '</div></fieldset>' +
      '<p class="muted">Передайте майстрові логін і пароль: він входить в адмінку через «Майстер» і бачить лише свої записи, клієнтів, графік і блокування.</p>' +
      '<div class="toolbar"><button class="btn btn-primary" type="submit">' + (isNew ? 'Додати майстра' : 'Зберегти') + '</button></div>' +
      '</form>';
    return;
  }
  $('#view').innerHTML =
    '<div class="toolbar"><button class="btn btn-primary small" type="button" id="masterNew">+ Новий майстер</button>' +
    '<span class="muted">Графік кожного майстра (години, перерви, разові блокування) налаштовується у вкладці «Розклад».</span></div>' +
    '<table><thead><tr><th>Ім\'я</th><th>Логін</th><th>Статус</th><th>Telegram</th><th>Послуг</th><th>Майбутніх записів</th><th></th></tr></thead><tbody>' +
    state.masters.map((m) => '<tr>' +
      '<td>' + esc(m.name) + (m.has_password ? '' : '<div class="muted small-note">пароль не задано: увійти не може</div>') + '</td>' +
      '<td>' + esc(m.login) + '</td>' +
      '<td><span class="m-status m-' + m.status + '">' + (M_STATUS[m.status] || esc(m.status)) + '</span></td>' +
      '<td>' + (m.telegram ? 'підключено' : '<span class="muted">—</span>') + '</td>' +
      '<td>' + m.services.length + '</td><td>' + m.future + '</td>' +
      '<td class="m-actions">' +
        '<button class="btn btn-ghost small" type="button" data-edit-master="' + m.id + '">Редагувати</button>' +
        '<button class="btn btn-ghost small" type="button" data-sched-master="' + m.id + '">Графік</button>' +
        (m.status === 'active'
          ? '<button class="btn btn-ghost small" type="button" data-block-master="' + m.id + '">Заблокувати</button>'
          : '<button class="btn btn-ghost small" type="button" data-unblock-master="' + m.id + '">Розблокувати</button>') +
        '<button class="btn btn-ghost small danger" type="button" data-del-master="' + m.id + '">Видалити</button>' +
      '</td></tr>').join('') +
    '</tbody></table>';
}
// Фото майстра: стискаємо в браузері до 600 px (JPEG), щоб не завантажувати важкі файли з телефона
export async function shrinkPhoto(file, max = 600) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
  } finally {
    URL.revokeObjectURL(url);
  }
}
$('#view').addEventListener('change', async (e) => {
  if (e.target.id !== 'mfPhoto' || !e.target.files[0]) return;
  try {
    const blob = await shrinkPhoto(e.target.files[0]);
    const r = await fetch('/api/admin/masters/' + state.editingMaster + '/photo', { method: 'PUT', headers: { Authorization: 'Bearer ' + state.token, 'Content-Type': 'image/jpeg' }, body: blob });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Не вдалося завантажити фото');
    notify('Фото оновлено');
    await renderMasters();
  } catch (err) {
    notify(err.message || 'Не вдалося прочитати фото', true);
  }
});

// Форма майстра: окремий обробник, щоб не потрапити в загальну обробку форм нижче
$('#view').addEventListener('submit', async (e) => {
  if (e.target.id !== 'masterForm') return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const body = {
    name: $('#mfName').value,
    login: $('#mfLogin').value,
    password: $('#mfPass').value,
    services: [...document.querySelectorAll('#masterForm input[name="svc"]:checked')].map((x) => Number(x.value)),
    bio: $('#mfBio').value,
  };
  try {
    if (state.editingMaster === 'new') await api('/api/admin/masters', { method: 'POST', body });
    else await api('/api/admin/masters/' + state.editingMaster, { method: 'PUT', body });
    notify(state.editingMaster === 'new' ? 'Майстра додано' : 'Збережено');
    state.editingMaster = null;
    await renderMasters();
  } catch (err) {
    notify(err.message, true);
  }
});
