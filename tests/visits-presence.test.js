// Статистика відвідувань (без cookie й IP у базі) і «хто зараз онлайн» в адмінці. Обидва — лише власник і адміністратори.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const Database = require('better-sqlite3');
const WebSocket = require('ws');
const { startServer, makeMaster } = require('./helpers');

let srv, M;
before(async () => { srv = await startServer(); M = await makeMaster(srv, 'visitm', 'Майстер Статистика'); });
after(() => srv && srv.stop());

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';
const visit = (body, ua = UA) => srv.req('POST', '/api/visit', { body, headers: { 'User-Agent': ua } });
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

test('відвідування: перегляди й унікальні відвідувачі, джерела, роботи не рахуються; записи з сайту окремо від ручних', async () => {
  assert.equal((await visit({ path: '/', ref: 'https://www.google.com/search?q=подолог' })).status, 204);
  await visit({ path: '/', ref: '' });
  await visit({ path: '/privacy?x=1', ref: '' });
  await visit({ path: '/', ref: '' }, 'Googlebot/2.1 (+http://www.google.com/bot.html)');
  await visit({ path: '/', ref: 'https://instagram.com/podolog' }, UA + ' Other');
  await visit({ path: '<script>' });
  await sleep(100);

  // Запис із сайту й ручний запис адміністратора
  const svc = (await srv.req('GET', '/api/services')).body[0].id;
  const next = (await srv.req('GET', `/api/next-slot?serviceId=${svc}`)).body;
  assert.equal((await srv.req('POST', '/api/appointments', { body: { serviceId: svc, date: next.date, time: next.slots[0], name: 'З Сайту', phone: '+380671250001' } })).status, 201);
  const sl = (await srv.req('GET', `/api/admin/slots?serviceId=${svc}&date=${next.date}&masterId=${M.id}`, { token: srv.ADMIN })).body.slots;
  const man = await srv.req('POST', '/api/admin/appointments', { token: srv.ADMIN, body: { serviceId: svc, date: next.date, time: sl[sl.length - 1], name: 'Ручний Запис', phone: '+380671250002', masterId: M.id } });
  assert.equal(man.status, 201, man.text);

  assert.equal((await srv.req('GET', '/api/admin/visits', { token: M.token })).status, 403, 'майстрові — ні');
  const v = (await srv.req('GET', '/api/admin/visits', { token: srv.ADMIN })).body;
  assert.equal(v.series.length, 30);
  assert.deepEqual(v.today, { uniques: 2, views: 4, bookings: 1 }, 'два браузери, 4 перегляди, 1 запис із сайту (ручний не рахується)');
  // Запис із сайту без джерела — «напряму»; відвідувачі за джерелами
  assert.deepEqual(v.sources.map((s) => [s.source, s.n, s.bookings]).sort(), [['google', 1, 0], ['instagram', 1, 0], ['напряму', 0, 1]]);
  const pages = Object.fromEntries(v.pages.map((p) => [p.path, [p.uniques, p.views]]));
  assert.deepEqual(pages['/'], [2, 3]);
  assert.deepEqual(pages['/privacy'], [1, 1]);

  // У базі немає ні IP, ні браузера — лише відбиток дня
  const db = new Database(path.join(srv.dir, 'studio.db'));
  const dump = JSON.stringify(db.prepare('SELECT * FROM visit_seen').all());
  db.close();
  assert.ok(!dump.includes('127.0.0.1') && !dump.includes('Chrome'), 'IP і браузер не зберігаються');
});

test('онлайн: відвідувачі без входу — кількість, з кабінетом — ім’я й телефон; персонал — ім’я й роль; майстрові — 403', async () => {
  const reg = await srv.req('POST', '/api/account/register', { body: { name: 'Онлайн Клієнтка', phone: '+380671250003', password: 'cabinet-pass-1' } });
  const url = srv.base.replace('http', 'ws') + '/ws';
  const open = (u, opts) => new Promise((ok, fail) => { const w = new WebSocket(u, opts); w.once('open', () => ok(w)); w.once('error', fail); });
  const admin = await open(url + '?admin=' + encodeURIComponent(srv.ADMIN));
  const events = [];
  admin.on('message', (d) => { const m = JSON.parse(String(d)); if (m.type === 'presence') events.push(m); });
  const anon1 = await open(url), anon2 = await open(url);
  const acc = await open(url, { headers: { Cookie: (reg.headers.get('set-cookie') || '').split(';')[0] } });
  const master = await open(url + '?admin=' + encodeURIComponent(M.token));
  await sleep(1300);

  assert.equal((await srv.req('GET', '/api/admin/presence', { token: M.token })).status, 403);
  const p = (await srv.req('GET', '/api/admin/presence', { token: srv.ADMIN })).body;
  assert.equal(p.anonymous, 2);
  assert.deepEqual(p.clients.map((c) => [c.name, c.phone, c.verified]), [['Онлайн Клієнтка', '+380671250003', false]]);
  assert.deepEqual(p.staff.map((s) => [s.kind, s.name]).sort(), [['master', 'Майстер Статистика'], ['owner', 'Власник']]);
  assert.ok(events.length >= 1, 'адмінка отримує зміни наживо');
  assert.equal(events.at(-1).anonymous, 2);

  acc.close(); anon1.close(); master.close();
  await sleep(1300);
  const p2 = (await srv.req('GET', '/api/admin/presence', { token: srv.ADMIN })).body;
  assert.deepEqual({ a: p2.anonymous, c: p2.clients.length, s: p2.staff.length }, { a: 1, c: 0, s: 1 });
  assert.equal(events.at(-1).anonymous, 1);
  anon2.close(); admin.close();
});
