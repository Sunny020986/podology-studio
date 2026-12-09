// Вкладка «Статистика»: плитки місяця, повторні клієнти, пікові години, відвідування сайту, звіт по майстрах

import { $, api, esc, isSuper, masterSelect, state, today } from './core.js';

// ----- Статистика -----
state.statsMonth = today().slice(0, 7);
export async function renderStats() {
  const s = await api('/api/admin/stats?month=' + state.statsMonth + (state.statsMaster ? '&masterId=' + state.statsMaster : ''));
  // Той самий місяць минулого періоду — для стрілок «▲ 12%» біля плиток
  const [py, pm] = s.month.split('-').map(Number);
  const prevMonth = pm === 1 ? `${py - 1}-12` : `${py}-${String(pm - 1).padStart(2, '0')}`;
  const p = await api('/api/admin/stats?month=' + prevMonth + (state.statsMaster ? '&masterId=' + state.statsMaster : '')).catch(() => null);
  // good: чи зростання — добре (для скасувань і неявок — ні)
  const delta = (cur, prev, good = true) => {
    if (!p || prev === null || prev === undefined || cur === null || cur === undefined) return '';
    if (!prev) return cur ? `<div class="stat-delta ${good ? 'up' : 'down'}" title="Минулого місяця: 0">▲ нове</div>` : '';
    const d = Math.round(((cur - prev) / prev) * 100);
    if (!d) return '<div class="stat-delta flat" title="Як минулого місяця">= як минулого місяця</div>';
    const better = (d > 0) === good;
    return `<div class="stat-delta ${better ? 'up' : 'down'}" title="Минулого місяця: ${prev}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}%</div>`;
  };
  const tile = (value, label, hint, dl = '') => '<div class="stat-tile"><div class="stat-tile-num">' + value + '</div><div class="stat-tile-label">' + label + '</div>' + (hint ? '<div class="muted stat-tile-hint">' + hint + '</div>' : '') + dl + '</div>';
  const maxTop = Math.max(1, ...s.topServices.map((t) => t.count));
  $('#view').innerHTML =
    '<div class="toolbar"><label>Місяць <input type="month" id="statsMonth" value="' + s.month + '"></label>' + masterSelect('statsMaster', state.statsMaster, 'Увесь кабінет') + '</div>' +
    '<div class="stat-tiles">' +
      tile(s.active, 'записів', 'з них відбулось: ' + s.done, delta(s.active, p?.active)) +
      tile(s.cancelled, 'скасовано', s.total ? Math.round((s.cancelled / s.total) * 100) + '% від усіх' : '', delta(s.cancelled, p?.cancelled, false)) +
      tile(s.noShows, 'не прийшли', s.noShows ? s.noShowPercent + '% від минулих записів' : 'неявок немає', delta(s.noShows, p?.noShows, false)) +
      tile(s.newClients, 'нових клієнтів', 'усього клієнтів: ' + s.uniqueClients, delta(s.newClients, p?.newClients)) +
      tile(s.loadPercent + '%', 'заповненість розкладу', s.bookedHours.toLocaleString('uk-UA') + ' з ' + s.availableHours.toLocaleString('uk-UA') + ' год', delta(s.loadPercent, p?.loadPercent)) +
      tile(s.revenue ? s.revenue.toLocaleString('uk-UA') + ' грн' : '—', 'орієнтовний дохід', s.revenue ? 'за ' + s.revenueCount + ' візитами з вказаною ціною' : 'ціни послуг не вказані', s.revenue ? delta(s.revenue, p?.revenue) : '') +
      tile(s.avgRating ? '★ ' + s.avgRating.toLocaleString('uk-UA') : '—', 'середня оцінка', 'відгуків: ' + s.reviews) +
      tile(s.waitlist, 'у черзі очікування', '') +
    '</div>' +
    (p ? '<p class="muted small-note" style="margin:6px 0 0">Стрілки — порівняння з тим самим показником за попередній місяць. Зелена — краще, червона — гірше.</p>' : '') +
    '<h3 style="margin:24px 0 10px">Найпопулярніші послуги</h3>' +
    (s.topServices.length ? '<div class="top-services">' + s.topServices.map((t) =>
      '<div class="top-row"><span class="top-name">' + esc(t.name) + '</span><span class="top-bar"><span style="width:' + Math.round((t.count / maxTop) * 100) + '%"></span></span><span class="top-count">' + t.count + '</span></div>').join('') + '</div>'
      : '<p class="muted">У цьому місяці записів немає.</p>');
  await renderMastersReport(s.month);
  if (isSuper()) { await renderStatsExtra(s.month); await renderVisits(); }
}

// Повторні клієнти, пікові дні й години, знижки й акції (лише власник і адміністратори)
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
async function renderStatsExtra(month) {
  const x = await api('/api/admin/stats/extra?month=' + month);
  const tile = (value, label, hint) => '<div class="stat-tile"><div class="stat-tile-num">' + value + '</div><div class="stat-tile-label">' + label + '</div>' + (hint ? '<div class="muted stat-tile-hint">' + hint + '</div>' : '') + '</div>';
  const r = x.repeat, pr = x.promo, h = x.heatmap;
  const money = (n) => (n ? n.toLocaleString('uk-UA') + ' грн' : '0 грн');
  const max = Math.max(1, ...h.grid.flat());
  $('#view').insertAdjacentHTML('beforeend', `
      <h3 style="margin:28px 0 4px">Повторні клієнти</h3>
      <p class="muted" style="margin:0 0 10px">Візит — запис «Відбувся». Частку повернень рахуємо серед клієнтів, у яких від першого візиту минуло вже 60 (90) днів.</p>
      <div class="stat-tiles">
        ${tile(r.back60.pct === null ? '—' : r.back60.pct + '%', 'повернулись за 60 днів', r.back60.of ? 'з ' + r.back60.of + ' клієнтів' : 'ще мало даних')}
        ${tile(r.back90.pct === null ? '—' : r.back90.pct + '%', 'повернулись за 90 днів', r.back90.of ? 'з ' + r.back90.of + ' клієнтів' : 'ще мало даних')}
        ${tile(r.avgGapDays === null ? '—' : r.avgGapDays + ' дн', 'середній проміжок між візитами', '')}
        ${tile(r.monthReturningPct === null ? '—' : r.monthReturningPct + '%', 'постійних цього місяця', r.monthClients ? r.monthReturning + ' з ' + r.monthClients + ' клієнтів уже бували раніше' : 'візитів цього місяця немає')}
      </div>
      <h3 style="margin:28px 0 4px">Пікові дні й години</h3>
      <p class="muted" style="margin:0 0 10px">Записи (крім скасованих) за останні 90 днів за часом початку. Темніше — більше записів.</p>
      ${h.grid.flat().some(Boolean) ? `<div class="heat-wrap"><div class="heat" style="--cols:${h.hours.length}" role="img" aria-label="Кількість записів за днями тижня й годинами">
        <span></span>${h.hours.map((hr) => `<span class="heat-h">${hr}</span>`).join('')}
        ${h.grid.map((row, d) => `<span class="heat-d">${WEEKDAYS[d]}</span>${row.map((n, i) => `<span class="heat-c" style="--a:${(n / max).toFixed(2)}" title="${WEEKDAYS[d]}, ${h.hours[i]}:00 — записів: ${n}">${n || ''}</span>`).join('')}`).join('')}
      </div></div>` : '<p class="muted">За останні 90 днів записів немає.</p>'}
      <h3 style="margin:28px 0 4px">Знижки й акції</h3>
      <p class="muted" style="margin:0 0 10px">Записи цього місяця, крім скасованих. Сума — різниця між повною ціною й ціною зі знижкою (лише де ціна вказана).</p>
      <div class="stat-tiles">
        ${tile(money(pr.totalUah), 'віддали знижками', 'усього записів зі знижкою: ' + (pr.first.n + pr.invited.n + pr.friend.n + pr.manual.n))}
        ${tile(pr.first.n, 'знижка на перший візит', money(pr.first.uah) + ' · підтвердили номер у кабінеті: ' + pr.verifiedAccounts)}
        ${tile(pr.invitesCreated, 'запрошено друзів', 'прийшли за запрошенням: ' + pr.invitedCame + ' · ' + money(pr.invited.uah))}
        ${tile(pr.friend.n, 'знижок за друга використано', money(pr.friend.uah))}
        ${tile(pr.manual.n, 'знижок від адміністратора', money(pr.manual.uah))}
      </div>`);
}

// Відвідування сайту за 30 днів (лише власник і адміністратори)
async function renderVisits() {
  const v = await api('/api/admin/visits?days=30');
  const tile = (value, label, hint) => '<div class="stat-tile"><div class="stat-tile-num">' + value + '</div><div class="stat-tile-label">' + label + '</div>' + (hint ? '<div class="muted stat-tile-hint">' + hint + '</div>' : '') + '</div>';
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  const max = Math.max(1, ...v.series.map((d) => d.uniques));
  const PAGE = { '/': 'Головна', '/privacy': 'Обробка даних', '/tips/*': 'Поради' };
  const svcList = await api('/api/services').catch(() => []);
  for (const sv of svcList) if (sv.slug) PAGE['/services/' + sv.slug] = 'Послуга: ' + sv.name;
  $('#view').insertAdjacentHTML('beforeend', `
      <h3 style="margin:28px 0 4px">Відвідування сайту</h3>
      <p class="muted" style="margin:0 0 10px">Відвідувач — одна людина (один браузер) за день; перегляди — усі відкриття сторінок. Пошукові роботи не рахуються. Ваші власні відкриття сайту теж рахуються.</p>
      <div class="stat-tiles">
        ${tile(v.today.uniques, 'відвідувачів сьогодні', 'переглядів: ' + v.today.views)}
        ${tile(v.yesterday.uniques, 'учора', 'переглядів: ' + v.yesterday.views)}
        ${tile(v.week.uniques, 'за 7 днів', 'переглядів: ' + v.week.views)}
        ${tile(v.total.uniques, 'за 30 днів', 'переглядів: ' + v.total.views)}
        ${tile(v.total.bookings, 'записів із сайту за 30 днів', v.total.uniques ? pct(v.total.bookings, v.total.uniques) + '% від відвідувачів' : '')}
      </div>
      <div class="visit-chart" role="img" aria-label="Відвідувачі за кожен із 30 днів">
        ${v.series.map((d) => `<div class="visit-bar" title="${d.date.split('-').reverse().join('.')}: відвідувачів ${d.uniques}, переглядів ${d.views}, записів із сайту ${d.bookings}"><span style="height:${Math.round((d.uniques / max) * 100)}%"></span><i>${Number(d.date.slice(8))}</i></div>`).join('')}
      </div>
      <h4 style="margin:18px 0 6px">Де клієнти кидають запис (30 днів)</h4>
      <div class="funnel">${v.funnel.map((f, i) => {
        const first = v.funnel[0].n || 0, prev = i ? v.funnel[i - 1].n : 0;
        const LBL = { form: 'Побачили форму запису', service: 'Обрали послугу', time: 'Обрали час', booked: 'Записались' };
        return `<div class="funnel-row"><span class="funnel-name">${LBL[f.step]}</span><span class="funnel-bar"><span style="width:${first ? Math.round((f.n / first) * 100) : 0}%"></span></span><span class="funnel-num">${f.n}${i && prev ? ` <span class="muted">(${pct(f.n, prev)}% від попереднього)</span>` : ''}</span></div>`;
      }).join('')}</div>
      <div class="visit-tables">
        <div><h4>Звідки приходять і записуються</h4>${v.sources.length ? `<table class="table"><thead><tr><th>Джерело</th><th>Відвідувачів</th><th>Записів</th><th>Частка</th></tr></thead><tbody>${v.sources.map((s) => `<tr><td>${esc(s.source)}</td><td>${s.n}</td><td>${s.bookings}</td><td>${s.n ? pct(s.bookings, s.n) + '%' : '—'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Ще немає даних.</p>'}</div>
        <div><h4>Сторінки</h4>${v.pages.length ? `<table class="table"><thead><tr><th>Сторінка</th><th>Відвідувачів</th><th>Переглядів</th></tr></thead><tbody>${v.pages.map((p) => `<tr><td>${esc(PAGE[p.path] || p.path)}</td><td>${p.uniques}</td><td>${p.views}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Ще немає даних.</p>'}</div>
      </div>`);
}

// Звіт по майстрах за місяць (у «Статистиці»): для розрахунку з майстрами, з вивантаженням у CSV
async function renderMastersReport(month) {
  const r = await api('/api/admin/reports/masters?month=' + month);
  const money = (n) => n ? n.toLocaleString('uk-UA') + ' грн' : '—';
  const row = (x, bold) => `<tr${bold ? ' class="rep-total"' : ''}><td>${esc(x.master)}</td><td>${x.visits}</td><td>${money(x.revenue)}</td><td>${money(x.avg)}</td><td>${x.no_shows}</td><td>${x.cancelled}</td><td>${x.unmarked}</td></tr>`;
  $('#view').insertAdjacentHTML('beforeend', `
      <h3 style="margin:28px 0 4px">Звіт по майстрах</h3>
      <p class="muted" style="margin:0 0 8px">Візит — запис «Відбувся» або минулий, ще не позначений. Сума — за ціною на момент запису.</p>
      ${r.total.unmarked ? `<div class="warn-box" style="margin:0 0 10px">Не позначено записів: ${r.total.unmarked}. Позначте їх у «Записи» → «Закрити день», щоб звіт був точним.</div>` : ''}
      ${r.rows.length ? `<table class="rep-table">
        <thead><tr><th>Майстер</th><th>Візитів</th><th>Сума</th><th>Середній чек</th><th>Не прийшли</th><th>Скасовано</th><th>Не позначено</th></tr></thead>
        <tbody>${r.rows.map((x) => row(x)).join('')}${r.rows.length > 1 ? row({ master: 'Усього', ...r.total }, true) : ''}</tbody>
      </table>` : '<p class="muted">У цьому місяці записів немає.</p>'}
      ${r.total.price_now ? `<p class="muted">За поточною ціною послуги пораховано візитів: ${r.total.price_now} (записи, створені до того, як сайт почав запам'ятовувати ціну).</p>` : ''}
      <div class="toolbar" style="margin-top:10px;flex-wrap:wrap">
        <button class="btn btn-ghost small" type="button" data-csv="masters">Вивантажити звіт (CSV)</button>
        <button class="btn btn-ghost small" type="button" data-csv="appointments">Вивантажити всі записи місяця (CSV)</button>
      </div>`);
}
