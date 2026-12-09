// Додаткова статистика для власника й адміністраторів (вкладка «Статистика»):
// повторні клієнти, пікові дні й години, знижки й акції. І тижневий звіт у Telegram щопонеділка.
const last9 = (p) => String(p || '').replace(/\D/g, '').slice(-9);
const DAY_MS = 86400000;
const toDate = (s) => new Date(s + 'T00:00:00Z');
const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / DAY_MS);

function setupStatsExtra({ app, db, todayStr, addDays, weekdayOf, nowMin, telegram }) {
  // Відбуті візити кожного клієнта по порядку (клієнт — за останніми 9 цифрами телефону)
  function visitsByClient() {
    const map = new Map();
    for (const r of db.prepare("SELECT client_phone, date FROM appointments WHERE status = 'done' ORDER BY date").all()) {
      const k = last9(r.client_phone);
      if (!map.has(k)) map.set(k, []);
      const list = map.get(k);
      if (list[list.length - 1] !== r.date) list.push(r.date); // кілька послуг одного дня — один візит
    }
    return map;
  }

  // Повторні клієнти: частка тих, хто повернувся за 60 і за 90 днів після першого візиту
  // (рахуємо лише тих, у кого від першого візиту минуло вже 60 / 90 днів), і середній проміжок між візитами
  function repeatStats(month) {
    const today = todayStr();
    const byClient = visitsByClient();
    const ret = { 60: { base: 0, back: 0 }, 90: { base: 0, back: 0 } };
    const gaps = [];
    for (const list of byClient.values()) {
      for (let i = 1; i < list.length; i++) gaps.push(daysBetween(list[i - 1], list[i]));
      for (const d of [60, 90]) {
        if (daysBetween(list[0], today) < d) continue;
        ret[d].base++;
        if (list[1] && daysBetween(list[0], list[1]) <= d) ret[d].back++;
      }
    }
    // Серед клієнтів, які були цього місяця, — скільки вже бували раніше
    let monthClients = 0, monthReturning = 0;
    for (const list of byClient.values()) {
      const idx = list.findIndex((d) => d.startsWith(month));
      if (idx < 0) continue;
      monthClients++;
      if (idx > 0) monthReturning++;
    }
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
    return {
      back60: { pct: pct(ret[60].back, ret[60].base), of: ret[60].base },
      back90: { pct: pct(ret[90].back, ret[90].base), of: ret[90].base },
      avgGapDays: gaps.length ? Math.round(gaps.reduce((s, x) => s + x, 0) / gaps.length) : null,
      monthClients, monthReturning, monthReturningPct: pct(monthReturning, monthClients),
    };
  }

  // Пікові дні й години: записи (крім скасованих) за останні 90 днів — день тижня × година початку
  function heatmap() {
    const from = addDays(todayStr(), -90);
    const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
    for (const r of db.prepare("SELECT date, start_time FROM appointments WHERE status != 'cancelled' AND date >= ? AND date <= ?").all(from, todayStr())) {
      grid[weekdayOf(r.date)][Number(r.start_time.slice(0, 2))]++;
    }
    const hours = [];
    for (let h = 0; h < 24; h++) if (grid.some((row) => row[h])) hours.push(h);
    const from2 = hours.length ? hours[0] : 9, to2 = hours.length ? hours[hours.length - 1] : 18;
    const range = [];
    for (let h = from2; h <= to2; h++) range.push(h);
    return { from, hours: range, grid: grid.map((row) => range.map((h) => row[h])) };
  }

  // Знижки й акції за місяць (записи цього місяця, крім скасованих)
  function promoStats(month) {
    const rows = db.prepare(`SELECT discount_kind AS kind, COUNT(*) AS n,
        SUM(CASE WHEN price_full_uah IS NOT NULL AND price_uah IS NOT NULL THEN price_full_uah - price_uah ELSE 0 END) AS uah
      FROM appointments WHERE date LIKE ? AND status != 'cancelled' AND discount_kind IS NOT NULL AND discount_pct > 0 GROUP BY discount_kind`).all(month + '-%');
    const by = Object.fromEntries(rows.map((r) => [r.kind, { n: r.n, uah: r.uah || 0 }]));
    const z = { n: 0, uah: 0 };
    const hasInv = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'friend_invites'").get();
    const invites = hasInv ? db.prepare('SELECT COUNT(*) AS n FROM friend_invites WHERE created_at LIKE ?').get(month + '-%').n : 0;
    return {
      first: by.first || z, invited: by.invited || z, friend: by.friend || z, manual: by.manual || z,
      totalUah: rows.reduce((s, r) => s + (r.uah || 0), 0),
      invitesCreated: invites,
      invitedCame: db.prepare("SELECT COUNT(*) AS n FROM appointments WHERE date LIKE ? AND status = 'done' AND discount_kind = 'invited'").get(month + '-%').n,
      verifiedAccounts: db.prepare('SELECT COUNT(*) AS n FROM accounts WHERE phone_verified_at LIKE ?').get(month + '-%').n,
    };
  }

  const registerAdmin = () => app.get('/api/admin/stats/extra', (req, res) => {
    if (req.role !== 'super') return res.status(403).json({ error: 'Недостатньо прав' });
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month)) ? String(req.query.month) : todayStr().slice(0, 7);
    res.json({ month, repeat: repeatStats(month), heatmap: heatmap(), promo: promoStats(month) });
  });

  // ----- Тижневий звіт у Telegram -----
  // Щопонеділка о WEEKLY_REPORT_AT (09:00): підсумок минулого тижня (понеділок–неділя) у чат кабінету й адміністраторам
  const AT = (() => { const m = String(process.env.WEEKLY_REPORT_AT || '09:00').match(/^(\d{1,2}):(\d{2})$/); return m ? Number(m[1]) * 60 + Number(m[2]) : 540; })();
  const WEEKDAY = Number.isInteger(Number(process.env.WEEKLY_REPORT_WEEKDAY)) && process.env.WEEKLY_REPORT_WEEKDAY !== undefined ? Number(process.env.WEEKLY_REPORT_WEEKDAY) : 0; // 0 = понеділок
  const fmt = (d) => d.split('-').reverse().slice(0, 2).join('.');
  const money = (n) => `${Number(n || 0).toLocaleString('uk-UA').replace(/ /g, ' ')} грн`;
  function weeklyText(today) {
    const to = addDays(today, -1), from = addDays(today, -7);
    const one = (sql, ...p) => db.prepare(sql).get(...p);
    const v = one("SELECT COALESCE(SUM(uniques), 0) AS u, COALESCE(SUM(views), 0) AS v FROM visits_daily WHERE path = '*' AND date BETWEEN ? AND ?", from, to);
    const created = one("SELECT COUNT(*) AS n, SUM(source = 'site') AS site FROM appointments WHERE date(created_at) BETWEEN ? AND ?", from, to);
    const done = one("SELECT COUNT(*) AS n, COALESCE(SUM(price_uah), 0) AS uah FROM appointments WHERE status = 'done' AND date BETWEEN ? AND ?", from, to);
    const noShow = one("SELECT COUNT(*) AS n FROM appointments WHERE status = 'no_show' AND date BETWEEN ? AND ?", from, to).n;
    const cancelled = one("SELECT COUNT(*) AS n FROM appointments WHERE status = 'cancelled' AND date BETWEEN ? AND ?", from, to).n;
    const unmarked = one("SELECT COUNT(*) AS n FROM appointments WHERE status IN ('new', 'confirmed') AND date BETWEEN ? AND ?", from, to).n;
    // Нові клієнти — перший запис номера за весь час припав на цей тиждень
    const firsts = db.prepare("SELECT client_phone, MIN(date) AS first FROM appointments WHERE status != 'cancelled' GROUP BY substr(replace(replace(replace(client_phone, '+', ''), ' ', ''), '-', ''), -9)").all();
    const newClients = firsts.filter((r) => r.first >= from && r.first <= to).length;
    const conv = v.u ? ` (${Math.round(((created.site || 0) / v.u) * 1000) / 10}% відвідувачів)` : '';
    return [
      `📊 Підсумок тижня ${fmt(from)}–${fmt(to)}`,
      `👀 Відвідувачів сайту: ${v.u} (переглядів: ${v.v})`,
      `📝 Нових записів: ${created.n}, з них із сайту: ${created.site || 0}${conv}`,
      `✅ Відбулось візитів: ${done.n}, дохід: ${money(done.uah)}`,
      `🙋 Нових клієнтів: ${newClients}`,
      `❌ Не прийшли: ${noShow} · скасовано: ${cancelled}`,
      unmarked ? `⚠️ Не позначено, чи прийшли: ${unmarked} — адмінка → «Записи» → «Закрити день»` : '',
    ].filter(Boolean).join('\n');
  }
  function weeklyReport() {
    const today = todayStr();
    if (weekdayOf(today) !== WEEKDAY || nowMin() < AT) return;
    if (!telegram.status().configured) return; // бот ще не налаштований — спробуємо пізніше цього ж дня
    if (db.prepare("SELECT value FROM settings WHERE key = 'weekly_report_sent'").get()?.value === today) return;
    db.prepare("INSERT INTO settings (key, value) VALUES ('weekly_report_sent', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(today);
    telegram.notifyMaster(weeklyText(today));
  }
  setInterval(() => { try { weeklyReport(); } catch (e) { console.error('Тижневий звіт:', e.message); } }, Number(process.env.REMINDER_INTERVAL_MS) || 5 * 60 * 1000).unref();

  return { registerAdmin, weeklyText };
}

module.exports = { setupStatsExtra };
