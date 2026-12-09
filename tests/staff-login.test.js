// Вхід в адмінку з інтернету: пароль (ключ власника) + код із Telegram; з мережі кабінету — як раніше.
// Основний сервер стоїть «за проксі» (TRUST_PROXY=1): адресу відвідувача задає X-Forwarded-For, тож кожен тест
// має свою «адресу з інтернету» й власний лічильник невдалих спроб. Запити без власних заголовків ідуть
// «з мережі кабінету» (X-Forwarded-For: 192.168.3.25): за проксі запит без адреси відвідувача вважається інтернетом.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const WebSocket = require('ws');
const { startServer, makeMaster } = require('./helpers');
const { makeNetworkCheck, createStaffLoginTables, setupStaffLogin } = require('../src/staff-login');

const TOKEN = '1234567890:' + 'D'.repeat(35);
const OWNER_CHAT = '5001';

// Фальшивий Telegram: getMe, getUpdates з черги, решта записується
function fakeTelegram() {
  const calls = [], queue = [];
  let wake = null, next = 1;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const method = req.url.split('/').pop();
      const data = body ? JSON.parse(body) : {};
      const reply = (result) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true, result })); };
      if (method === 'getMe') return reply({ username: 'test_bot' });
      if (method === 'getUpdates') {
        if (queue.length) return reply(queue.splice(0));
        const tm = setTimeout(() => { wake = null; reply([]); }, 300);
        wake = () => { clearTimeout(tm); wake = null; reply(queue.splice(0)); };
        return undefined;
      }
      calls.push({ method, data });
      return reply({ message_id: calls.length });
    });
  });
  return {
    calls,
    listen: () => new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server.address().port))),
    close: () => new Promise((ok) => server.close(ok)),
    push: (u) => { queue.push({ update_id: next++, ...u }); if (wake) wake(); },
  };
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function waitFor(fn, what, ms = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await sleep(30); }
  throw new Error('Не дочекались: ' + what);
}

let tg, srv, rawReq;
let ipN = 10;
const inet = () => ({ 'X-Forwarded-For': `203.0.113.${ipN++}` }); // нова адреса «з інтернету»
const LAN = { 'X-Forwarded-For': '192.168.3.25' };                 // пристрій у мережі кабінету за тим самим проксі
// Останній код входу, що бот надіслав у чат
const codeFor = (chat) => {
  const m = [...tg.calls].reverse().find((c) => c.method === 'sendMessage' && c.data.chat_id === String(chat) && /Код входу/.test(c.data.text));
  return m ? m.data.text.match(/(\d{6})/)[1] : null;
};
const sentTo = (chat) => tg.calls.filter((c) => c.method === 'sendMessage' && c.data.chat_id === String(chat));
const wrong = (code) => String((Number(code) + 1) % 1000000).padStart(6, '0');
// Канал адмінки: 'open' (пустив) або код закриття
function wsResult(token, headers) {
  return new Promise((ok) => {
    const ws = new WebSocket(srv.base.replace('http', 'ws') + '/ws?admin=' + encodeURIComponent(token), { headers });
    ws.on('message', (d) => { if (JSON.parse(String(d)).type === 'admin_ready') { ws.close(); ok('open'); } });
    ws.on('close', (code) => ok(code));
    ws.on('error', () => ok('error'));
  });
}
// Прив'язати Telegram персоналу: посилання з адмінки → /start у бота з чату chat
async function linkTelegram(token, chat) {
  const r = await srv.req('POST', '/api/admin/me/telegram', { token });
  assert.equal(r.status, 200, r.text);
  tg.push({ message: { message_id: 1, chat: { id: Number(chat), type: 'private' }, from: { id: Number(chat) }, text: '/start ' + r.body.link.split('?start=')[1] } });
  await waitFor(() => sentTo(chat).some((c) => /Готово/.test(c.data.text)), 'прив’язка Telegram');
}

before(async () => {
  tg = fakeTelegram();
  const port = await tg.listen();
  srv = await startServer({ TELEGRAM_API: `http://127.0.0.1:${port}`, TRUST_PROXY: '1' });
  rawReq = srv.req;
  srv.req = (method, url, opts = {}) => rawReq(method, url, { ...opts, headers: opts.headers || LAN }); // і в makeMaster
});
after(async () => { if (srv) await srv.stop(); if (tg) await tg.close(); });

test('мережа кабінету: локальні діапазони (зокрема ZeroTier), ADMIN_LOCAL_NETS, заголовки проксі без TRUST_PROXY', () => {
  const req = (ip, headers = {}) => ({ headers, socket: { remoteAddress: ip } });
  const d = makeNetworkCheck({ trustProxy: false });
  for (const ip of ['127.0.0.1', '::1', '192.168.3.25', '::ffff:192.168.3.25', '10.10.10.5', '172.27.27.13', 'fd12:3456::1', 'fe80::1%eth0']) {
    assert.equal(d.isLocalRequest(req(ip)), true, ip);
  }
  for (const ip of ['203.0.113.7', '8.8.8.8', '::ffff:8.8.8.8', '2a02:2378::1', '172.32.0.1', '100.64.0.1', '']) {
    assert.equal(d.isLocalRequest(req(ip)), false, ip || 'порожня адреса');
  }
  // За проксі без TRUST_PROXY справжньої адреси не видно (для сервера всі — 127.0.0.1): вважаємо інтернетом
  assert.equal(d.isLocalRequest(req('127.0.0.1', { 'x-forwarded-for': '192.168.3.25' })), false);
  assert.equal(d.isLocalRequest(req('127.0.0.1', { 'cf-connecting-ip': '192.168.3.25' })), false);
  // З TRUST_PROXY — остання адреса в X-Forwarded-For (її дописав наш проксі); підроблена перша не допомагає
  const p = makeNetworkCheck({ trustProxy: true });
  assert.equal(p.isLocalRequest(req('127.0.0.1', { 'x-forwarded-for': '203.0.113.9' })), false);
  assert.equal(p.isLocalRequest(req('127.0.0.1', { 'x-forwarded-for': '203.0.113.9, 192.168.3.25' })), true);
  assert.equal(p.isLocalRequest(req('127.0.0.1', { 'x-forwarded-for': '192.168.3.25, 203.0.113.9' })), false);
  // Напряму з інтернету (повз проксі) X-Forwarded-For не діє; проксі без адреси відвідувача — інтернет;
  // пристрій мережі кабінету напряму (без проксі) — свій
  assert.equal(p.isLocalRequest(req('198.51.100.20', { 'x-forwarded-for': '192.168.3.25' })), false);
  assert.equal(p.clientIp(req('198.51.100.20', { 'x-forwarded-for': '192.168.3.25' })), '198.51.100.20');
  assert.equal(p.isLocalRequest(req('127.0.0.1')), false);
  assert.equal(p.isLocalRequest(req('::ffff:127.0.0.1')), false);
  assert.equal(p.isLocalRequest(req('192.168.3.40')), true);
  // Свій список замінює стандартний; незрозумілі записи пропускаються
  const c = makeNetworkCheck({ trustProxy: false, nets: '192.168.3.0/24, 10.10.10.0/24, bad, 300.1.1.1/8' });
  assert.equal(c.isLocalRequest(req('192.168.3.9')), true);
  assert.equal(c.isLocalRequest(req('10.10.10.200')), true);
  assert.equal(c.isLocalRequest(req('192.168.4.9')), false);
  assert.equal(c.isLocalRequest(req('127.0.0.1')), false);
  assert.equal(makeNetworkCheck({ trustProxy: false, nets: 'none' }).isLocalRequest(req('127.0.0.1')), false, 'none — код потрібен усім');
});

test('зміна ключа власника (ADMIN_TOKEN) скасовує всі його сесії', () => {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE admin_sessions (token_hash TEXT PRIMARY KEY, admin_id INTEGER, expires_at INTEGER);
    CREATE TABLE master_sessions (token_hash TEXT PRIMARY KEY, master_id INTEGER, expires_at INTEGER)`);
  createStaffLoginTables(db);
  const routes = {};
  const app = { get: (p, h) => { routes['GET ' + p] = h; }, post: (p, h) => { routes['POST ' + p] = h; } };
  const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
  const make = (key) => setupStaffLogin({
    app, db, sha, crypto, adminKey: key, tokenOk: (t) => t === key, network: makeNetworkCheck({ trustProxy: false }),
    telegram: { status: () => ({}), sendToClient: async () => false },
    loginLimiter: { blocked: () => false, hit() {}, minutesLeft: () => 1 }, audit: { log() {} },
  });
  const a = make('key-AAAAAAAAAAAA');
  const res = { status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  routes['POST /api/owner-login']({ ip: '127.0.0.1', headers: {}, socket: { remoteAddress: '127.0.0.1' }, body: { key: 'key-AAAAAAAAAAAA' } }, res);
  assert.ok(res.body?.token, 'з мережі кабінету — одразу сесія');
  assert.ok(a.ownerBySession(res.body.token));
  assert.equal(make('key-BBBBBBBBBBBB').ownerBySession(res.body.token), null, 'новий ключ — стара сесія не діє');
  db.close();
});

test('з мережі кабінету — як раніше; з інтернету ключ напряму не діє й не рахується невдалою спробою', async () => {
  assert.equal((await srv.req('GET', '/api/login-info', { headers: LAN })).body.local, true, 'мережа кабінету за проксі');
  assert.equal((await rawReq('GET', '/api/login-info')).body.local, false, 'за проксі без адреси відвідувача — інтернет');
  const H = inet();
  assert.equal((await srv.req('GET', '/api/login-info', { headers: H })).body.local, false);
  assert.equal((await srv.req('GET', '/api/admin/me', { token: srv.ADMIN, headers: LAN })).status, 200);
  for (let i = 0; i < 12; i++) { // більше, ніж дозволено невдалих спроб (10)
    const r = await srv.req('GET', '/api/admin/me', { token: srv.ADMIN, headers: H });
    assert.equal(r.status, 401);
    assert.equal(r.body.relogin, true);
  }
  assert.equal(await wsResult(srv.ADMIN, H), 4003, 'канал адмінки з інтернету за ключем не відкривається');
  assert.equal(await wsResult(srv.ADMIN, LAN), 'open');
  assert.equal((await srv.req('POST', '/api/owner-login', { body: { key: srv.ADMIN }, headers: H })).status, 503, 'бот ще не налаштований');
});

test('власник: сесія з мережі кабінету не діє з інтернету; вихід її закриває', async () => {
  const r = await srv.req('POST', '/api/owner-login', { body: { key: srv.ADMIN }, headers: LAN });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.body.token && r.body.token !== srv.ADMIN, 'сесія, а не сам ключ');
  assert.equal((await srv.req('GET', '/api/admin/me', { token: r.body.token })).body.owner, true);
  const H = inet();
  const out = await srv.req('GET', '/api/admin/me', { token: r.body.token, headers: H });
  assert.equal(out.status, 401);
  assert.equal(out.body.relogin, true);
  assert.equal(await wsResult(r.body.token, H), 4003);
  assert.equal((await srv.req('POST', '/api/owner-login', { body: { key: 'wrong-key' }, headers: H })).status, 401);
  assert.equal((await srv.req('POST', '/api/admin/logout', { token: r.body.token })).status, 200);
  assert.equal((await srv.req('GET', '/api/admin/me', { token: r.body.token })).status, 401, 'після виходу сесія закрита');
});

test('власник з інтернету: код у чат кабінету (не в групу), невірний код, повторний запит, вхід з кодом діє з інтернету', async () => {
  const H = inet();
  // Чат кабінету — група: код туди не надсилаємо
  assert.equal((await srv.req('PUT', '/api/admin/telegram', { token: srv.ADMIN, body: { token: TOKEN, chatId: '-100500' } })).status, 200);
  const grp = await srv.req('POST', '/api/owner-login', { body: { key: srv.ADMIN }, headers: H });
  assert.equal(grp.status, 403);
  assert.match(grp.body.error, /груп/);
  assert.equal(sentTo('-100500').length, 0);

  assert.equal((await srv.req('PUT', '/api/admin/telegram', { token: srv.ADMIN, body: { token: '', chatId: OWNER_CHAT } })).status, 200);
  const r = await srv.req('POST', '/api/owner-login', { body: { key: srv.ADMIN }, headers: H });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.body.challenge);
  assert.equal(r.body.token, undefined, 'без коду сесії немає');
  const code = codeFor(OWNER_CHAT);
  assert.match(code, /^\d{6}$/);
  assert.match(sentTo(OWNER_CHAT).at(-1).data.text, /203\.0\.113\.\d+/, 'у повідомленні — адреса, з якої входять');
  assert.equal((await srv.req('POST', '/api/owner-login', { body: { key: srv.ADMIN }, headers: H })).status, 429, 'новий код — не частіше ніж раз на 30 с');

  const bad = await srv.req('POST', '/api/login-code', { body: { challenge: r.body.challenge, code: wrong(code) }, headers: H });
  assert.equal(bad.status, 401);
  assert.match(bad.body.error, /Залишилось спроб: 4/);
  const ok = await srv.req('POST', '/api/login-code', { body: { challenge: r.body.challenge, code }, headers: H });
  assert.equal(ok.status, 200, ok.text);
  const me = await srv.req('GET', '/api/admin/me', { token: ok.body.token, headers: H });
  assert.equal(me.status, 200);
  assert.equal(me.body.owner, true);
  assert.equal(await wsResult(ok.body.token, H), 'open');
  assert.equal((await srv.req('POST', '/api/login-code', { body: { challenge: r.body.challenge, code }, headers: H })).status, 401, 'код одноразовий');

  const log = (await srv.req('GET', '/api/admin/audit', { token: srv.ADMIN })).body.rows.map((x) => x.action);
  assert.ok(log.includes('Вхід в адмінку з інтернету (код із Telegram)'));
  assert.ok(log.includes('Вхід з інтернету: невірний код'));
});

test('5 невірних кодів або застарілий код — вхід спочатку', async () => {
  const H = inet();
  const r = await srv.req('POST', '/api/owner-login', { body: { key: srv.ADMIN }, headers: H });
  assert.equal(r.status, 200, r.text);
  const code = codeFor(OWNER_CHAT);
  let last;
  for (let i = 0; i < 5; i++) last = await srv.req('POST', '/api/login-code', { body: { challenge: r.body.challenge, code: wrong(code) }, headers: H });
  assert.equal(last.body.restart, true);
  assert.match(last.body.error, /Забагато/);
  const after5 = await srv.req('POST', '/api/login-code', { body: { challenge: r.body.challenge, code }, headers: H });
  assert.equal(after5.status, 401, 'правильний код після 5 помилок уже не діє');
  assert.equal(after5.body.restart, true);

  // Застарілий код (минуло 5 хвилин) — переводимо час коду в минуле прямо в базі
  const H2 = inet();
  const r2 = await srv.req('POST', '/api/owner-login', { body: { key: srv.ADMIN }, headers: H2 });
  assert.equal(r2.status, 200, r2.text);
  const db = new Database(path.join(srv.dir, 'studio.db'));
  db.prepare('UPDATE login_codes SET expires_at = 1').run();
  db.close();
  const old = await srv.req('POST', '/api/login-code', { body: { challenge: r2.body.challenge, code: codeFor(OWNER_CHAT) }, headers: H2 });
  assert.equal(old.status, 401);
  assert.match(old.body.error, /застарів/);
});

test('адміністратор: без Telegram з інтернету не увійти; сесія з мережі кабінету з інтернету не діє; з кодом — діє', async () => {
  assert.equal((await srv.req('POST', '/api/admin/admin-users', { token: srv.ADMIN, body: { name: 'Адмін Ніна', login: 'nina', password: 'admin-pass-1' } })).status, 201);
  const H = inet();
  const login = (headers) => srv.req('POST', '/api/admin-login', { body: { login: 'nina', password: 'admin-pass-1' }, headers });
  const noTg = await login(H);
  assert.equal(noTg.status, 403);
  assert.match(noTg.body.error, /Підключити Telegram/);

  const lan = await login(LAN);
  assert.equal(lan.status, 200, lan.text);
  assert.ok(lan.body.token);
  assert.equal((await srv.req('GET', '/api/admin/me', { token: lan.body.token, headers: H })).body.relogin, true);
  assert.equal(await wsResult(lan.body.token, H), 4003);

  await linkTelegram(lan.body.token, 6001);
  const toOwner = sentTo(OWNER_CHAT).length;
  const r = await login(H);
  assert.equal(r.status, 200, r.text);
  assert.ok(r.body.challenge);
  assert.equal(sentTo(OWNER_CHAT).length, toOwner, 'код адміністратора — лише в його чат, не в чат кабінету');
  const ok = await srv.req('POST', '/api/login-code', { body: { challenge: r.body.challenge, code: codeFor(6001) }, headers: H });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.name, 'Адмін Ніна');
  const me = await srv.req('GET', '/api/admin/me', { token: ok.body.token, headers: H });
  assert.equal(me.status, 200);
  assert.equal(me.body.admin.name, 'Адмін Ніна');
  assert.equal(await wsResult(ok.body.token, H), 'open');
});

test('майстер: код у його Telegram; заблокували, поки вводив код, — не увійде', async () => {
  const m = await makeMaster(srv, 'codem', 'Майстер Код');
  await linkTelegram(m.token, 7001);
  const H = inet();
  const r = await srv.req('POST', '/api/master-login', { body: { login: 'codem', password: 'pass-codem-123' }, headers: H });
  assert.equal(r.status, 200, r.text);
  const code = codeFor(7001);
  assert.match(code, /^\d{6}$/);
  assert.equal((await srv.req('POST', `/api/admin/masters/${m.id}/block`, { token: srv.ADMIN })).status, 200);
  const blocked = await srv.req('POST', '/api/login-code', { body: { challenge: r.body.challenge, code }, headers: H });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.restart, true);

  assert.equal((await srv.req('POST', `/api/admin/masters/${m.id}/unblock`, { token: srv.ADMIN })).status, 200);
  const r2 = await srv.req('POST', '/api/master-login', { body: { login: 'codem', password: 'pass-codem-123' }, headers: H });
  assert.equal(r2.status, 200, r2.text);
  const ok = await srv.req('POST', '/api/login-code', { body: { challenge: r2.body.challenge, code: codeFor(7001) }, headers: H });
  assert.equal(ok.status, 200, ok.text);
  const me = await srv.req('GET', '/api/admin/me', { token: ok.body.token, headers: H });
  assert.equal(me.body.role, 'master');
  assert.equal((await srv.req('GET', '/api/admin/services', { token: ok.body.token, headers: H })).status, 403, 'права майстра не змінились');
});

test('без TRUST_PROXY запит із заголовками проксі вважається запитом з інтернету', async () => {
  const s = await startServer();
  try {
    const H = { 'X-Forwarded-For': '192.168.3.25' };
    assert.equal((await s.req('GET', '/api/login-info', { headers: H })).body.local, false);
    const r = await s.req('GET', '/api/admin/me', { token: s.ADMIN, headers: H });
    assert.equal(r.status, 401);
    assert.equal(r.body.relogin, true);
    assert.equal((await s.req('GET', '/api/admin/me', { token: s.ADMIN })).status, 200, 'без заголовків — локальна адреса');
  } finally {
    await s.stop();
  }
});
