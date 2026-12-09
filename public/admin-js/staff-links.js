// Рядки під вкладками для майстра й адміністратора: свій Telegram і календар у телефоні

import { $, api, esc, isSuper, notify, state } from './core.js';


// Рядок Telegram для майстра під вкладками
// Рядок Telegram під вкладками: майстрові — його записи; адміністраторові — ті самі сповіщення, що й у чат кабінету.
// Власник налаштовує чат кабінету у вкладці «Кабінет», тому йому цей рядок не потрібен.
export function renderMasterTg() {
  const box = $('#masterTg');
  const adminUser = isSuper() && state.me.admin;
  if (isSuper() && !adminUser) { box.hidden = true; return; }
  box.hidden = false;
  const what = adminUser ? 'нові записи, питання в чаті та інші сповіщення кабінету' : 'ваші нові записи, скасування й перенесення';
  box.innerHTML = state.me.telegram
    ? `<span>✅ Telegram підключено: ${what} надходять у бот.</span><button class="btn btn-ghost small" type="button" id="mtgOff">Відключити</button>`
    : `<span>Підключіть свій Telegram, щоб отримувати ${what} і входити в адмінку з інтернету (код входу приходить у бот).</span><button class="btn btn-primary small" type="button" id="mtgOn">Підключити Telegram</button>`;
}
// Посилання на календар: показується один раз, тому одразу пропонуємо скопіювати
export function calLinkHtml(r) {
  return '<div class="cal-link">' +
    '<input class="input" readonly value="' + esc(r.url) + '" aria-label="Посилання на календар">' +
    '<div class="toolbar"><button class="btn btn-primary small" type="button" data-cal-copy="' + esc(r.url) + '">Скопіювати</button>' +
    '<a class="btn btn-ghost small" href="' + esc(r.webcal) + '">Додати в календар iPhone</a></div>' +
    '<small class="muted">Посилання показується лише зараз — збережіть його. ' +
    (r.public ? 'У Google Календарі: «Інші календарі» → «+» → «З URL-адреси».'
      : 'Google Календар не зможе його відкрити, поки сайт працює лише в локальній мережі; iPhone у тій самій Wi-Fi мережі — зможе.') +
    ' У календар потрапляє лише послуга й ім\'я клієнта, без телефону.</small></div>';
}
export async function renderMasterCal(fresh) {
  const box = $('#masterCal');
  if (isSuper()) { box.hidden = true; return; }
  box.hidden = false;
  const st = fresh || await api('/api/admin/me/calendar');
  box.innerHTML = fresh
    ? '<span>📅 Нове посилання на ваш календар:</span>' + calLinkHtml(fresh)
    : st.enabled
      ? '<span>📅 Календар у телефоні підключено. Загубили посилання — створіть нове, старе перестане працювати.</span><span class="toolbar"><button class="btn btn-ghost small" type="button" id="mcalNew" data-replace="1">Нове посилання</button><button class="btn btn-ghost small" type="button" id="mcalOff">Вимкнути</button></span>'
      : '<span>📅 Додайте свої записи в календар телефона: він сам оновлюватиметься.</span><button class="btn btn-primary small" type="button" id="mcalNew">Отримати посилання</button>';
}
$('#masterCal').addEventListener('click', async (e) => {
  try {
    if (e.target.id === 'mcalNew') {
      if (e.target.dataset.replace && !confirm('Старе посилання перестане працювати. Створити нове?')) return;
      return await renderMasterCal(await api('/api/admin/me/calendar', { method: 'POST' }));
    }
    if (e.target.id === 'mcalOff') {
      if (!confirm('Вимкнути календар? Посилання перестане працювати.')) return;
      await api('/api/admin/me/calendar', { method: 'DELETE' });
      notify('Календар вимкнено');
      return await renderMasterCal();
    }
  } catch (err) { notify(err.message, true); }
});
// Кнопка «Скопіювати» (і для майстра, і в картці майстра у суперадміна)
document.addEventListener('click', async (e) => {
  const url = e.target.dataset && e.target.dataset.calCopy;
  if (!url) return;
  try { await navigator.clipboard.writeText(url); notify('Посилання скопійовано'); }
  catch { e.target.closest('.cal-link').querySelector('input').select(); notify('Виділіть і скопіюйте посилання вручну'); }
});

$('#masterTg').addEventListener('click', async (e) => {
  try {
    if (e.target.id === 'mtgOn') {
      const r = await api('/api/admin/me/telegram', { method: 'POST' });
      window.open(r.link, '_blank', 'noopener');
      notify('Відкрийте бота і натисніть «Старт». Посилання діє ' + r.minutes + ' хв. Потім оновіть сторінку.');
    }
    if (e.target.id === 'mtgOff') {
      if (!confirm('Відключити Telegram? Без нього увійти в адмінку з інтернету не вийде (лише з мережі кабінету).')) return;
      await api('/api/admin/me/telegram', { method: 'DELETE' });
      state.me.telegram = false;
      renderMasterTg();
      notify('Telegram відключено');
    }
  } catch (err) {
    notify(err.message, true);
  }
});
