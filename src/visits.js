// Статистика відвідувань сайту (для власника й адміністраторів, вкладка «Статистика»).
// Сторінка сайту після завантаження надсилає POST /api/visit (адреса сторінки й сайт, з якого прийшли).
// Без cookie й без IP у базі: унікального відвідувача рахуємо за відбитком «сіль дня + адреса + браузер»,
// сіль щодня нова й старі відбитки видаляються — наступного дня того самого відвідувача вже не впізнати.
const crypto = require('crypto');

const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|curl|wget|python|headless|lighthouse/i;
const MAX_VIEWS_PER_VISITOR = 200; // на добу: більше — не рахуємо (хтось оновлює сторінку в циклі)

function createVisitTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS visits_daily (
      date   TEXT NOT NULL,
      path   TEXT NOT NULL,
      views  INTEGER NOT NULL DEFAULT 0,
      uniques INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (date, path)
    );
    CREATE TABLE IF NOT EXISTS visits_ref (
      date   TEXT NOT NULL,
      source TEXT NOT NULL,
      n      INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (date, source)
    );
    CREATE TABLE IF NOT EXISTS funnel_daily (
      date TEXT NOT NULL,
      step TEXT NOT NULL,
      n    INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (date, step)
    );
    CREATE TABLE IF NOT EXISTS visit_seen (
      date  TEXT NOT NULL,
      hash  TEXT NOT NULL,
      path  TEXT NOT NULL,
      views INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (date, hash, path)
    );
  `);
  // Звідки запис: 'site' — сайт і кабінет, 'admin' — персонал (для частки записів серед відвідувачів)
  const cols = db.prepare('PRAGMA table_info(appointments)').all().map((c) => c.name);
  if (!cols.includes('source')) db.exec('ALTER TABLE appointments ADD COLUMN source TEXT');
  // З якого сайту прийшов відвідувач, що записався (google, instagram, напряму) — для «Джерело → запис»
  if (!cols.includes('visit_source')) db.exec('ALTER TABLE appointments ADD COLUMN visit_source TEXT');
}

// Адреса сторінки: лише шлях без параметрів; поради — однією групою, щоб не роздувати таблицю
function normPath(p) {
  let s = String(p || '/').split(/[?#]/)[0].slice(0, 80);
  if (!/^\/[a-zA-Z0-9\-_/.]*$/.test(s)) return null;
  if (s.startsWith('/tips/')) s = '/tips/*';
  if (s === '/index.html') s = '/';
  return s;
}
// Джерело: лише назва сайту, з якого прийшли (google.com, instagram.com), або «напряму»
function refSource(ref, ownHost) {
  try {
    const h = new URL(String(ref)).hostname.replace(/^www\.|^m\.|^l\./, '').toLowerCase();
    if (!h || h === ownHost) return null;
    if (/(^|\.)google\./.test(h)) return 'google';
    if (/instagram\.com$/.test(h)) return 'instagram';
    if (/facebook\.com$|fb\.com$/.test(h)) return 'facebook';
    if (/t\.me$|telegram\.org$/.test(h)) return 'telegram';
    return h.slice(0, 60);
  } catch { return 'напряму'; }
}

function setupVisits({ app, db, todayStr, sha }) {
  const daySalt = () => {
    const today = todayStr();
    const row = db.prepare("SELECT value FROM settings WHERE key = 'visit_salt'").get();
    const [d, salt] = String(row?.value || '').split(':');
    if (d === today && salt) return salt;
    const fresh = crypto.randomBytes(16).toString('hex');
    db.prepare("INSERT INTO settings (key, value) VALUES ('visit_salt', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(`${today}:${fresh}`);
    db.prepare('DELETE FROM visit_seen WHERE date < ?').run(today); // учорашні відбитки більше не потрібні
    return fresh;
  };

  // Лише справжні сторінки сайту: інакше будь-хто міг би засмітити статистику вигаданими адресами
  const knownPath = (p) => ['/', '/privacy', '/tips/*'].includes(p) ||
    (p.startsWith('/services/') && !!db.prepare('SELECT 1 FROM services WHERE slug = ?').get(p.slice(10)));
  const record = db.transaction((date, hash, p, source) => {
    const seenAny = db.prepare("SELECT views FROM visit_seen WHERE date = ? AND hash = ? AND path = '*'").get(date, hash);
    if (seenAny && seenAny.views >= MAX_VIEWS_PER_VISITOR) return;
    const seenPath = db.prepare('SELECT 1 FROM visit_seen WHERE date = ? AND hash = ? AND path = ?').get(date, hash, p);
    for (const key of ['*', p]) {
      db.prepare('INSERT INTO visit_seen (date, hash, path, views) VALUES (?, ?, ?, 1) ON CONFLICT(date, hash, path) DO UPDATE SET views = views + 1').run(date, hash, key);
    }
    const newVisitor = !seenAny;
    for (const [key, uniq] of [['*', newVisitor], [p, !seenPath]]) {
      db.prepare('INSERT INTO visits_daily (date, path, views, uniques) VALUES (?, ?, 1, ?) ON CONFLICT(date, path) DO UPDATE SET views = views + 1, uniques = uniques + excluded.uniques')
        .run(date, key, uniq ? 1 : 0);
    }
    if (newVisitor && source) {
      db.prepare('INSERT INTO visits_ref (date, source, n) VALUES (?, ?, 1) ON CONFLICT(date, source) DO UPDATE SET n = n + 1').run(date, source);
    }
  });

  // Кроки запису: відкрив форму → обрав послугу → обрав час → записався. Кожен крок — один раз на відвідувача за день
  const STEPS = ['form', 'service', 'time', 'booked'];
  const recordStep = db.transaction((date, hash, step) => {
    const key = 'step:' + step;
    if (db.prepare('SELECT 1 FROM visit_seen WHERE date = ? AND hash = ? AND path = ?').get(date, hash, key)) return;
    db.prepare('INSERT INTO visit_seen (date, hash, path, views) VALUES (?, ?, ?, 1)').run(date, hash, key);
    db.prepare('INSERT INTO funnel_daily (date, step, n) VALUES (?, ?, 1) ON CONFLICT(date, step) DO UPDATE SET n = n + 1').run(date, step);
  });

  app.post('/api/visit', (req, res) => {
    res.status(204).end(); // відповідь одразу: відвідувачеві нічого чекати
    const ua = String(req.headers['user-agent'] || '');
    if (!ua || BOT_RE.test(ua)) return;
    if (req.body?.step !== undefined) {
      const step = String(req.body.step);
      if (!STEPS.includes(step)) return;
      try { recordStep(todayStr(), sha(daySalt() + '|' + req.ip + '|' + ua), step); } catch (e) { console.error('Кроки запису:', e.message); }
      return;
    }
    const p = normPath(req.body?.path);
    if (!p || !knownPath(p)) return;
    const host = String(req.get('host') || '').split(':')[0].replace(/^www\./, '').toLowerCase();
    const source = req.body?.ref ? refSource(req.body.ref, host) : 'напряму';
    try { record(todayStr(), sha(daySalt() + '|' + req.ip + '|' + ua), p, source); } catch (e) { console.error('Відвідування:', e.message); }
  });

  // Джерело → запис: відвідувачі з кожного джерела й скільки з них записались
  function sourcesWithBookings(from) {
    const map = new Map();
    for (const r of db.prepare('SELECT source, SUM(n) AS n FROM visits_ref WHERE date >= ? GROUP BY source').all(from)) map.set(r.source, { source: r.source, n: r.n, bookings: 0 });
    for (const r of db.prepare("SELECT COALESCE(visit_source, 'невідомо') AS source, COUNT(*) AS n FROM appointments WHERE source = 'site' AND date(created_at) >= ? GROUP BY 1").all(from)) {
      const x = map.get(r.source) || { source: r.source, n: 0, bookings: 0 };
      x.bookings = r.n;
      map.set(r.source, x);
    }
    return [...map.values()].sort((a, b) => b.bookings - a.bookings || b.n - a.n).slice(0, 12);
  }

  // Лише власник і адміністратори. Реєструється після перевірки входу (registerAdmin)
  const registerAdmin = () => app.get('/api/admin/visits', (req, res) => {
    if (req.role !== 'super') return res.status(403).json({ error: 'Недостатньо прав' });
    const days = Math.min(90, Math.max(7, Number(req.query.days) || 30));
    const today = todayStr();
    const [y, m, d] = today.split('-').map(Number);
    const dates = [];
    for (let i = days - 1; i >= 0; i--) {
      const dt = new Date(Date.UTC(y, m - 1, d - i));
      dates.push(dt.toISOString().slice(0, 10));
    }
    const from = dates[0];
    const byDay = new Map(db.prepare("SELECT date, views, uniques FROM visits_daily WHERE path = '*' AND date >= ?").all(from).map((r) => [r.date, r]));
    // Записи з сайту за день створення (created_at — UTC; для денної статистики різниця в 2–3 години неважлива)
    const books = new Map(db.prepare("SELECT date(created_at) AS d, COUNT(*) AS n FROM appointments WHERE source = 'site' AND date(created_at) >= ? GROUP BY d").all(from).map((r) => [r.d, r.n]));
    const series = dates.map((date) => ({ date, views: byDay.get(date)?.views || 0, uniques: byDay.get(date)?.uniques || 0, bookings: books.get(date) || 0 }));
    const sum = (list, k) => list.reduce((s, x) => s + x[k], 0);
    const lastN = (n) => series.slice(-n);
    const period = (n) => ({ uniques: sum(lastN(n), 'uniques'), views: sum(lastN(n), 'views'), bookings: sum(lastN(n), 'bookings') });
    res.json({
      days,
      series,
      today: period(1),
      yesterday: { uniques: series.at(-2)?.uniques || 0, views: series.at(-2)?.views || 0, bookings: series.at(-2)?.bookings || 0 },
      week: period(7),
      total: period(days),
      pages: db.prepare("SELECT path, SUM(views) AS views, SUM(uniques) AS uniques FROM visits_daily WHERE path != '*' AND date >= ? GROUP BY path ORDER BY uniques DESC LIMIT 10").all(from),
      sources: sourcesWithBookings(from),
      funnel: STEPS.map((step) => ({ step, n: db.prepare('SELECT COALESCE(SUM(n), 0) AS n FROM funnel_daily WHERE step = ? AND date >= ?').get(step, from).n })),
    });
  });
  // Джерело для запису з сайту: адреса сайту, з якого відвідувач уперше прийшов у цій вкладці (sessionStorage на сайті)
  const sourceOf = (ref, req) => {
    const host = String(req.get('host') || '').split(':')[0].replace(/^www\./, '').toLowerCase();
    return ref ? (refSource(ref, host) || 'напряму') : 'напряму';
  };
  return { registerAdmin, sourceOf };
}

module.exports = { createVisitTables, setupVisits, normPath, refSource };
