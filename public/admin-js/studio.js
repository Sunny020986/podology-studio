// Вкладка «Кабінет»: дані для сайту й Telegram-бот

import { $, api, esc } from './core.js';
import { applyHints } from './hints.js';
import { localTime } from './chat.js';

// ----- Кабінет: назва, адреса, телефон для сайту -----
export async function renderStudio() {
  const s = await api('/api/admin/studio');
  const field = (name, label, max, hint = '') => `
      <label class="studio-field">
        <span>${label}</span>
        <input name="${name}" value="${esc(s[name])}" maxlength="${max}" ${name === 'name' ? 'required' : ''}>
        ${hint ? `<small class="muted">${hint}</small>` : ''}
      </label>`;
  const area = (name, label, max, rows, hint = '') => `
      <label class="studio-field">
        <span>${label}</span>
        <textarea name="${name}" maxlength="${max}" rows="${rows}">${esc(s[name])}</textarea>
        ${hint ? `<small class="muted">${hint}</small>` : ''}
      </label>`;
  const PROMO_HINT = 'Перший рядок це заголовок, далі опис. Порожнє поле вимикає цей текст на сайті.';
  $('#view').innerHTML = `
      <form id="studioForm" class="studio-form">
        <p class="seo-legend">🔍 — поля, від яких залежить, як кабінет знаходять у Google. Наведіть мишку на поле й потримайте секунду (на телефоні — торкніться значка), щоб побачити підказку.</p>
        <h3 class="studio-group">Основне</h3>
        ${field('name', 'Назва кабінету', 80)}
        ${field('tagline', 'Підзаголовок над головним заголовком', 120)}
        ${field('owner_legal', 'Хто обробляє дані, наприклад «ФОП Іваненко Олена Петрівна»', 120, 'Показується на сторінці <a href="/privacy" target="_blank" rel="noopener">«Обробка персональних даних»</a>. Текст цієї сторінки — шаблон, варто перевірити його з юристом.')}
        <h3 class="studio-group">Контакти й карта</h3>
        ${field('city', 'Місто', 80, 'Потрібне, щоб карта знайшла правильну вулицю')}
        ${field('address', 'Адреса', 200)}
        ${field('phone', 'Телефон', 40, 'На сайті стає посиланням: з телефона по ньому можна одразу подзвонити')}
        ${field('site_url', 'Адреса сайту, наприклад https://podology.example.ua', 200, 'Потрібна для посилань у Telegram: відгуки, повторний візит, список очікування')}
        ${field('review_url', 'Посилання «Залишити відгук у Google»', 300, 'Google Профіль компанії → «Попросити відгуки» → скопіювати посилання. Порожнє поле ховає кнопку.')}
        <h3 class="studio-group">Акції</h3>
        <p class="muted">Блок «Акції» і плашку зі знижкою з головної сторінки прибрано. Знижку клієнт бачить лише під час запису, у розрахунку ціни. Текст «Приведи друга» показується у формі запису й у кабінеті клієнта. Тексти «Знижка на перший візит», «Подарункові сертифікати» і «Для лікарів і салонів» на сайті зараз не показуються.</p>
        <label class="studio-field">
          <span>Відсоток знижки на перший візит (0 — без знижки)</span>
          <input name="first_discount_pct" type="number" min="0" max="90" step="1" value="${esc(s.first_discount_pct)}" style="max-width:120px">
          <small class="muted">Рахується сама: клієнт бачить ціну, знижку й суму до сплати, але лише якщо в нього ще не було записів, і лише на послуги з позначкою «Знижка на перший візит» у вкладці «Послуги». Запрошений друг отримує цю знижку на будь-яку послугу, разом зі знижкою «Приведи друга» нижче.</small>
        </label>
        ${area('promo_first', 'Знижка на перший візит', 400, 3, 'Зараз цей текст на сайті не показується: знижку клієнт бачить у розрахунку ціни під час запису. Відсоток задається полем вище.')}
        ${area('promo_friend', '«Приведи друга»', 400, 3, PROMO_HINT)}
        <label class="studio-field">
          <span>Знижка «Приведи друга», % (0 — без неї)</span>
          <input name="friend_discount_pct" type="number" min="0" max="90" step="1" value="${esc(s.friend_discount_pct)}" style="max-width:120px">
          <small class="muted">Запрошений друг отримує її разом зі знижкою на перший візит: наприклад, 10% + 20% = 30%. Той, хто привів, отримує цей самий відсоток на один наступний запис, коли друг прийде.</small>
        </label>
        <label class="studio-field">
          <span>Скільки друзів клієнт може записати одночасно</span>
          <input name="friend_max_open" type="number" min="1" max="5" step="1" value="${esc(s.friend_max_open || '5')}" style="max-width:120px">
          <small class="muted">За замовчуванням 5: за один запис клієнт може додати до 5 друзів. Поки друг не прийшов (навіть якщо його запис скасували чи він не прийшов), його місце зайняте; кожен друг, який прийшов, звільняє одне місце. Порожній текст акції вище вимикає «Приведи друга» на сайті.</small>
        </label>
        ${area('promo_gift', 'Подарункові сертифікати', 400, 3, PROMO_HINT)}
        ${area('partners', 'Для лікарів і салонів (співпраця)', 600, 3, PROMO_HINT)}
        <h3 class="studio-group">Про майстра</h3>
        ${field('master_name', "Ім'я майстра", 80, 'Порожнє поле разом з порожнім описом ховає блок')}
        ${area('master_about', 'Про майстра: досвід, навчання, сертифікати', 2000, 5)}
        ${field('stat_years', 'Років досвіду (лише число)', 6, 'Порожнє поле ховає лічильник на сайті')}
        ${field('stat_clients', 'Задоволених клієнтів (лише число)', 6, 'Порожнє поле ховає лічильник на сайті')}
        <h3 class="studio-group">Питання й відповіді</h3>
        ${area('faq', 'Питання й відповіді', 6000, 14, 'Кожне питання окремим блоком через порожній рядок. Перший рядок блоку це питання, далі відповідь.')}
        <button class="btn btn-primary small" type="submit">Зберегти</button>
      </form>
      <h3 class="tg-title">Сповіщення в Telegram</h3>
      <div id="tgBox"></div>`;
  applyHints($('#studioForm'));
  await renderTelegram();
}

export async function renderTelegram() {
  const t = await api('/api/admin/telegram');
  $('#tgBox').innerHTML = `
      <p class="tg-state ${t.configured && !t.lastError ? 'ok' : ''}">${t.configured
        ? (t.lastError ? 'Увімкнено, але є проблема:' : 'Увімкнено: бот пише вам про кожен новий запис і нове питання в чаті.')
        : 'Вимкнено. Налаштування займає близько 3 хвилин.'}</p>
      <p class="muted">У цей чат приходить і код входу власника, коли адмінку відкривають з інтернету, тому вкажіть свій особистий чат, а не групу.${/^-/.test(t.chatId || '') ? ' <b>Зараз вказано групу: код входу туди не надсилається.</b>' : ''}</p>
      ${t.lastError ? `<p class="tg-error" role="alert">⚠️ Сповіщення зараз не доходять: ${esc(t.lastError.text)}. Остання помилка: ${esc(localTime(t.lastError.at.replace('T', ' ').slice(0, 19)))}. Після виправлення натисніть «Надіслати тест».</p>` : ''}
      <ol class="tg-steps">
        <li>У Telegram відкрийте <b>@BotFather</b>, надішліть <code>/newbot</code>, придумайте боту назву й ім'я, що закінчується на <code>bot</code>. BotFather надішле токен: довгий рядок на зразок <code>1234567890:AAH…</code></li>
        <li>Вставте токен нижче.</li>
        <li>Знайдіть свого нового бота в Telegram і натисніть «Start» (або напишіть йому будь-що).</li>
        <li>Натисніть «Знайти мій чат», потім «Зберегти» і «Надіслати тест».</li>
      </ol>
      <form id="tgForm" class="studio-form">
        <label class="studio-field"><span>Токен бота</span>
          <input name="token" autocomplete="off" spellcheck="false" placeholder="${t.hasToken ? 'Збережено: ' + esc(t.tokenHint) + ' (залиште порожнім, щоб не змінювати)' : '1234567890:AAH…'}">
        </label>
        <label class="studio-field"><span>Номер чату</span>
          <input name="chatId" value="${esc(t.chatId)}" inputmode="numeric" placeholder="Заповниться кнопкою «Знайти мій чат»">
          <small class="muted" id="tgFound"></small>
        </label>
        <div class="tg-actions">
          <button class="btn btn-ghost small" type="button" id="tgDetect">Знайти мій чат</button>
          <button class="btn btn-primary small" type="submit">Зберегти</button>
          <button class="btn btn-ghost small" type="button" id="tgTest" ${t.configured ? '' : 'disabled'}>Надіслати тест</button>
          ${t.hasToken ? '<button class="btn btn-ghost small danger" type="button" id="tgOff">Вимкнути</button>' : ''}
        </div>
      </form>`;
}
