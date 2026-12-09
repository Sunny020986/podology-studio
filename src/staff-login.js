// Вхід в адмінку з мережі кабінету й з інтернету.
// З локальної мережі (192.168.x.x, 10.x.x.x, 172.16–31.x.x — сюди ж потрапляє ZeroTier, сам сервер) усе як раніше:
// ключ власника або логін і пароль. З інтернету після пароля (ключа) потрібен 6-значний код, який бот надсилає
// в Telegram: власникові — у чат кабінету (лише особистий, не в групу), адміністраторові й майстрові — у їхній
// підключений Telegram. Немає Telegram — з інтернету не увійти (підключити його можна з мережі кабінету).
// Сесія після входу з кодом (mfa = 1) діє 7 днів з будь-якої мережі; сесія, відкрита без коду (mfa = 0), — лише
// в локальній мережі: з інтернету адмінка попросить увійти ще раз. Ключ ADMIN_TOKEN напряму (Bearer) — лише з
// локальної мережі. Зміна ADMIN_TOKEN скасовує всі сесії власника.
// Свої локальні мережі можна задати змінною ADMIN_LOCAL_NETS (через кому, напр. 192.168.3.0/24,10.10.10.0/24;
// none — локальних немає, код потрібен усім).

const net = require('net');

const CODE_TTL_MS = 5 * 60 * 1000;   // код діє 5 хвилин
const CODE_MAX_ATTEMPTS = 5;         // невірних спроб на один код
const CODE_RESEND_MS = 30 * 1000;    // новий код — не частіше ніж раз на 30 секунд
const MFA_SESSION_DAYS = 7;          // сесія після входу з кодом
const LAN_SESSION_DAYS = 30;         // сесія з локальної мережі
const DEFAULT_LOCAL_NETS = ['127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16', '::1/128', 'fc00::/7', 'fe80::/10'];
// Заголовки, які додає проксі (Caddy, Nginx, Cloudflare). Якщо вони є, а TRUST_PROXY вимкнено, справжньої адреси
// відвідувача сервер не знає (для нього всі — це проксі на 127.0.0.1), тому вважаємо такий запит запитом з інтернету.
const PROXY_HEADERS = ['x-forwarded-for', 'x-real-ip', 'forwarded', 'cf-connecting-ip', 'true-client-ip'];

// Список підмереж (BlockList) із записів «адреса/довжина префікса»; незрозумілі записи пропускаються
function subnets(entries, what) {
  const list = new net.BlockList();
  for (const raw of entries) {
    const [addr, bits] = raw.trim().split('/');
    const v = net.isIP(addr);
    const max = v === 6 ? 128 : 32;
    const prefix = bits === undefined ? max : Number(bits);
    if (!v || !Number.isInteger(prefix) || prefix < 0 || prefix > max) {
      console.warn(`${what}: незрозумілий запис «${raw.trim()}» пропущено`);
      continue;
    }
    list.addSubnet(addr, prefix, v === 6 ? 'ipv6' : 'ipv4');
  }
  return (ip) => {
    const a = String(ip || '').split('%')[0]; // fe80::1%eth0 → fe80::1
    const v = net.isIP(a);
    return v ? list.check(a, v === 6 ? 'ipv6' : 'ipv4') : false;
  };
}
const isPrivate = subnets(DEFAULT_LOCAL_NETS, 'приватні мережі');
const isLoopback = subnets(['127.0.0.0/8', '::1/128'], 'localhost');

function makeNetworkCheck({ trustProxy, nets }) {
  const spec = String(nets ?? '').trim();
  const isLocalAddress = subnets(!spec ? DEFAULT_LOCAL_NETS : spec.toLowerCase() === 'none' ? [] : spec.split(','), 'ADMIN_LOCAL_NETS');
  // Адреса відвідувача: за проксі (TRUST_PROXY) — остання в X-Forwarded-For (її дописав наш проксі), інакше адреса
  // з'єднання. X-Forwarded-For віримо, лише якщо з'єднання прийшло з приватної адреси (там стоїть наш проксі):
  // хто підключився напряму з інтернету, міг би вписати туди «192.168…»
  const clientIp = (req) => {
    const peer = req.socket?.remoteAddress || '';
    const xff = trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() : '';
    return xff && isPrivate(peer) ? xff : peer;
  };
  const isLocalRequest = (req) => {
    if (!trustProxy && PROXY_HEADERS.some((h) => req.headers[h] !== undefined)) return false;
    // TRUST_PROXY, а проксі не передав адресу відвідувача: справжньої адреси не знаємо — вважаємо інтернетом
    if (trustProxy && !req.headers['x-forwarded-for'] && isLoopback(req.socket?.remoteAddress)) return false;
    return isLocalAddress(clientIp(req));
  };
  return { isLocalRequest, isLocalAddress, clientIp };
}

function createStaffLoginTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS owner_sessions (
    token_hash TEXT PRIMARY KEY,
    key_ver    TEXT NOT NULL,
    mfa        INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS login_codes (
    challenge_hash TEXT PRIMARY KEY,
    kind       TEXT NOT NULL,
    user_id    INTEGER,
    code_hash  TEXT NOT NULL,
    attempts   INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  )`);
  // Сесії адміністраторів і майстрів: mfa = 1 — вхід з кодом із Telegram (діє з будь-якої мережі)
  for (const t of ['admin_sessions', 'master_sessions']) {
    if (!db.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === 'mfa')) db.exec(`ALTER TABLE ${t} ADD COLUMN mfa INTEGER NOT NULL DEFAULT 0`);
  }
  // Коди, що лишились із минулого запуску, не діють (ключ власника міг змінитися)
  db.prepare('DELETE FROM login_codes').run();
}

function setupStaffLogin({ app, db, sha, crypto, telegram, loginLimiter, audit, tokenOk, adminKey, network }) {
  const keyVer = sha('owner-key:' + adminKey).slice(0, 16);
  const OWNER = { id: null, name: 'Власник' };
  const actorOf = (kind, user) => ({ kind, id: user.id ?? null, name: user.name });

  const ownerBySession = (token) => (token && db.prepare('SELECT mfa FROM owner_sessions WHERE token_hash = ? AND key_ver = ? AND expires_at > ?')
    .get(sha(token), keyVer, Date.now())) || null;

  // Хто входить — ще активний (за 5 хвилин коду його могли заблокувати)
  const userOf = (kind, id) => {
    if (kind === 'owner') return OWNER;
    if (kind === 'admin') return db.prepare("SELECT id, name FROM admin_users WHERE id = ? AND status = 'active'").get(id) || null;
    return db.prepare("SELECT id, name FROM masters WHERE id = ? AND status = 'active'").get(id) || null;
  };
  const chatOf = (kind, id) => String((kind === 'owner' ? telegram.status().chatId
    : db.prepare(`SELECT tg_chat_id FROM ${kind === 'admin' ? 'admin_users' : 'masters'} WHERE id = ?`).get(id)?.tg_chat_id) || '');

  const blocked = (req, res) => {
    if (!loginLimiter.blocked(req.ip)) return false;
    res.status(429).json({ error: `Забагато невдалих спроб входу. Спробуйте через ${loginLimiter.minutesLeft(req.ip)} хв` });
    return true;
  };

  // Нова сесія: з кодом — 7 днів і з будь-якої мережі, без коду — 30 днів і лише з локальної мережі
  function issueSession(kind, userId, mfa) {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    const exp = now + (mfa ? MFA_SESSION_DAYS : LAN_SESSION_DAYS) * 86400 * 1000;
    const m = mfa ? 1 : 0;
    if (kind === 'owner') {
      db.prepare('INSERT INTO owner_sessions (token_hash, key_ver, mfa, expires_at) VALUES (?, ?, ?, ?)').run(sha(token), keyVer, m, exp);
    } else if (kind === 'admin') {
      db.prepare('INSERT INTO admin_sessions (token_hash, admin_id, mfa, expires_at) VALUES (?, ?, ?, ?)').run(sha(token), userId, m, exp);
      db.prepare("UPDATE admin_users SET last_login_at = datetime('now') WHERE id = ?").run(userId);
    } else {
      db.prepare('INSERT INTO master_sessions (token_hash, master_id, mfa, expires_at) VALUES (?, ?, ?, ?)').run(sha(token), userId, m, exp);
    }
    for (const t of ['owner_sessions', 'admin_sessions', 'master_sessions', 'login_codes']) db.prepare(`DELETE FROM ${t} WHERE expires_at < ?`).run(now);
    return token;
  }

  const ownerChatHelp = 'Код для власника приходить у чат кабінету: вкладка «Кабінет» → «Сповіщення в Telegram» (налаштуйте з мережі кабінету)';
  // Після правильного пароля (ключа): з локальної мережі — одразу сесія, з інтернету — код у Telegram
  async function finish(kind, user, req, res) {
    const actor = actorOf(kind, user);
    if (network.isLocalRequest(req)) {
      const token = issueSession(kind, user.id, false);
      audit.log(actor, 'Вхід в адмінку', { ip: req.ip });
      return res.json({ token, name: user.name });
    }
    if (!telegram.status().hasToken) {
      return res.status(503).json({ error: 'З інтернету вхід лише з кодом із Telegram, а бот ще не налаштований. Увійдіть з мережі кабінету' });
    }
    const chat = chatOf(kind, user.id);
    if (!chat) {
      return res.status(403).json({ error: kind === 'owner' ? `З інтернету вхід лише з кодом із Telegram. ${ownerChatHelp}`
        : 'З інтернету вхід лише з кодом із Telegram, а ваш Telegram не підключено. Увійдіть з мережі кабінету й натисніть «Підключити Telegram» під вкладками' });
    }
    if (chat.startsWith('-')) {
      // Від'ємний номер — група чи канал: код побачили б усі учасники
      return res.status(403).json({ error: `Код входу не надсилаємо в групу Telegram. ${kind === 'owner' ? ownerChatHelp + ' — особистий чат, не групу' : 'Підключіть свій особистий Telegram з мережі кабінету'}` });
    }
    const now = Date.now();
    const last = db.prepare('SELECT MAX(created_at) AS t FROM login_codes WHERE kind = ? AND user_id IS ?').get(kind, user.id ?? null).t;
    if (last && now - last < CODE_RESEND_MS) {
      return res.status(429).json({ error: `Код уже надіслано в Telegram. Новий можна попросити через ${Math.ceil((CODE_RESEND_MS - (now - last)) / 1000)} с` });
    }
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    const challenge = crypto.randomBytes(24).toString('base64url');
    const ch = sha(challenge);
    db.transaction(() => {
      db.prepare('DELETE FROM login_codes WHERE kind = ? AND user_id IS ?').run(kind, user.id ?? null); // діє лише останній код
      db.prepare('INSERT INTO login_codes (challenge_hash, kind, user_id, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(ch, kind, user.id ?? null, sha(challenge + ':' + code), now + CODE_TTL_MS, now);
    })();
    const minutes = CODE_TTL_MS / 60000;
    const ip = network.clientIp(req).replace(/^::ffff:/, '');
    const notMe = kind === 'owner' ? 'нікому не кажіть код: хтось знає ваш ключ доступу, змініть його' : 'нікому не кажіть код і попросіть власника змінити вам пароль';
    const sent = await telegram.sendToClient(chat, `🔐 Код входу в адмінку: ${code}\nДіє ${minutes} хвилин. Вхід з адреси ${ip}.\nЯкщо це не ви — ${notMe}.`);
    if (!sent) {
      db.prepare('DELETE FROM login_codes WHERE challenge_hash = ?').run(ch);
      return res.status(502).json({ error: 'Не вдалося надіслати код у Telegram. Спробуйте ще раз за хвилину або увійдіть з мережі кабінету' });
    }
    audit.log(actor, 'Вхід з інтернету: код надіслано в Telegram', { ip: req.ip });
    res.json({ challenge, minutes, message: `Код надіслано в Telegram${kind === 'owner' ? ' (чат кабінету)' : ''}. Він діє ${minutes} хвилин.` });
  }
  const finishSafe = (kind, user, req, res) => finish(kind, user, req, res).catch((e) => {
    console.error(e);
    if (!res.headersSent) res.status(500).json({ error: 'Помилка сервера' });
  });

  // Чи вважає сервер цей пристрій пристроєм з мережі кабінету: сторінка входу пише, чи прийде код
  app.get('/api/login-info', (req, res) => res.json({ local: network.isLocalRequest(req) }));

  // Вхід власника ключем: завжди через сесію (сам ключ у браузері більше не зберігається)
  app.post('/api/owner-login', (req, res) => {
    if (blocked(req, res)) return;
    if (!tokenOk(String(req.body?.key ?? '').trim())) {
      loginLimiter.hit(req.ip);
      audit.log({ kind: 'unknown', name: '—' }, 'Вхід: невдала спроба (власник)', { ip: req.ip });
      return res.status(401).json({ error: 'Невірний ключ доступу' });
    }
    finishSafe('owner', OWNER, req, res);
  });

  // Другий крок входу з інтернету: код із Telegram
  app.post('/api/login-code', (req, res) => {
    if (blocked(req, res)) return;
    const challenge = String(req.body?.challenge ?? '');
    const code = String(req.body?.code ?? '').replace(/\s/g, '');
    const row = challenge ? db.prepare('SELECT * FROM login_codes WHERE challenge_hash = ?').get(sha(challenge)) : null;
    if (!row || row.expires_at < Date.now()) {
      loginLimiter.hit(req.ip);
      if (row) db.prepare('DELETE FROM login_codes WHERE challenge_hash = ?').run(row.challenge_hash);
      return res.status(401).json({ error: 'Код застарів. Увійдіть ще раз — прийде новий', restart: true });
    }
    const expected = Buffer.from(row.code_hash);
    const got = Buffer.from(sha(challenge + ':' + code));
    if (!/^\d{6}$/.test(code) || got.length !== expected.length || !crypto.timingSafeEqual(got, expected)) {
      loginLimiter.hit(req.ip);
      const attempts = row.attempts + 1;
      const who = userOf(row.kind, row.user_id);
      if (who) audit.log(actorOf(row.kind, who), 'Вхід з інтернету: невірний код', { ip: req.ip });
      if (attempts >= CODE_MAX_ATTEMPTS) {
        db.prepare('DELETE FROM login_codes WHERE challenge_hash = ?').run(row.challenge_hash);
        return res.status(401).json({ error: 'Забагато невірних спроб. Увійдіть ще раз — прийде новий код', restart: true });
      }
      db.prepare('UPDATE login_codes SET attempts = ? WHERE challenge_hash = ?').run(attempts, row.challenge_hash);
      return res.status(401).json({ error: `Невірний код. Залишилось спроб: ${CODE_MAX_ATTEMPTS - attempts}` });
    }
    db.prepare('DELETE FROM login_codes WHERE challenge_hash = ?').run(row.challenge_hash);
    const user = userOf(row.kind, row.user_id);
    if (!user) return res.status(403).json({ error: 'Доступ заблоковано. Зверніться до власника', restart: true });
    const token = issueSession(row.kind, row.user_id, true);
    audit.log(actorOf(row.kind, user), 'Вхід в адмінку з інтернету (код із Telegram)', { ip: req.ip });
    res.json({ token, name: user.name });
  });

  return { ownerBySession, finish: finishSafe };
}

module.exports = { makeNetworkCheck, createStaffLoginTables, setupStaffLogin, MFA_SESSION_DAYS, LAN_SESSION_DAYS };
