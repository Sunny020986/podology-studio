// Додаткова статистика: кроки запису, джерело → запис, повторні клієнти, пікові години, знижки; тижневий звіт у Telegram.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { startServer, makeMaster, insertAppt } = require('./helpers');

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ago = (n) => ymd(new Date(Date.now() - n * 86400000));
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Фальшивий Telegram для тижневого звіту
const calls = [];
const tgServer = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => { b += c; });
  req.on('end', () => {
    const m = req.url.split('/').pop();
    res.setHeader('Content-Type', 'application/json');
    if (m === 'getUpdates') return setTimeout(() => res.end('{"ok":true,"result":[]}'), 300);
    if (m === 'getMe') return res.end('{"ok":true,"result":{"username":"t_bot"}}');
    calls.push({ m, data: b ? JSON.parse(b) : {} });
    res.end('{"ok":true,"result":{}}');
  });
});

let srv, M;
const todayWeekday = (new Date().getDay() + 6) % 7;
before(async () => {
  await new Promise((ok) => tgServer.listen(0, '127.0.0.1', ok));
  srv = await startServer({ TELEGRAM_API: `http://127.0.0.1:${tgServer.address().port}`, WEEKLY_REPORT_AT: '00:00', WEEKLY_REPORT_WEEKDAY: String(todayWeekday), REMINDER_INTERVAL_MS: '300' });
  M = await makeMaster(srv, 'statm', 'Майстер Звіт');
  const t = await srv.req('PUT', '/api/admin/telegram', { token: srv.ADMIN, body: { token: '1234567890:' + 'D'.repeat(35), chatId: '-100900' } });
  assert.equal(t.status, 200, t.text);
});
after(async () => { if (srv) await srv.stop(); await new Promise((ok) => tgServer.close(ok)); });

test('кроки запису й джерело запису: форма → послуга → час → записався, кожен крок раз на відвідувача', async () => {
  const v = (body, ua = UA) => srv.req('POST', '/api/visit', { body, headers: { 'User-Agent': ua } });
  await v({ path: '/', ref: 'https://www.instagram.com/' });
  for (const st of ['form', 'form', 'service', 'time']) await v({ step: st });
  await v({ step: 'form' }, UA + ' Other');
  await v({ step: 'хакер' });
  const svc = (await srv.req('GET', '/api/services')).body[0].id;
  const next = (await srv.req('GET', `/api/next-slot?serviceId=${svc}`)).body;
  const b = await srv.req('POST', '/api/appointments', { body: { serviceId: svc, date: next.date, time: next.slots[0], name: 'З Інсти', phone: '+380671270001', visitRef: 'https://l.instagram.com/?u=x' } });
  assert.equal(b.status, 201, b.text);
  await v({ step: 'booked' });
  await sleep(100);
  const r = (await srv.req('GET', '/api/admin/visits', { token: srv.ADMIN })).body;
  assert.deepEqual(r.funnel.map((f) => [f.step, f.n]), [['form', 2], ['service', 1], ['time', 1], ['booked', 1]]);
  const ig = r.sources.find((s) => s.source === 'instagram');
  assert.deepEqual({ n: ig.n, b: ig.bookings }, { n: 1, b: 1 });
});

test('повторні клієнти, пікові години, знижки; лише суперадмін', async () => {
  const svc = (await srv.req('GET', '/api/services')).body[0].id;
  // Клієнт 1: візити 120 і 80 днів тому (повернувся за 40 днів); клієнт 2: один візит 100 днів тому
  insertAppt(srv, { date: ago(120), start: '10:00', end: '10:45', phone: '+380671270101', masterId: M.id, serviceId: svc, status: 'done' });
  insertAppt(srv, { date: ago(80), start: '10:00', end: '10:45', phone: '+380671270101', masterId: M.id, serviceId: svc, status: 'done' });
  insertAppt(srv, { date: ago(100), start: '15:00', end: '15:45', phone: '+380671270102', masterId: M.id, serviceId: svc, status: 'done' });
  insertAppt(srv, { date: ago(10), start: '15:00', end: '15:45', phone: '+380671270103', masterId: M.id, serviceId: svc, status: 'cancelled' });
  assert.equal((await srv.req('GET', '/api/admin/stats/extra', { token: M.token })).status, 403);
  const x = (await srv.req('GET', '/api/admin/stats/extra', { token: srv.ADMIN })).body;
  assert.deepEqual(x.repeat.back60, { pct: 50, of: 2 });
  assert.deepEqual(x.repeat.back90, { pct: 50, of: 2 });
  assert.equal(x.repeat.avgGapDays, 40);
  const h10 = x.heatmap.hours.indexOf(10), wd = (d) => (new Date(Date.now() - d * 86400000).getDay() + 6) % 7;
  assert.equal(x.heatmap.grid[wd(80)][h10], 1, 'запис 80 днів тому о 10:00 — у теплову таблицю');
  assert.equal(x.heatmap.grid.flat().reduce((s, n) => s + n, 0) >= 1, true);
  assert.equal(typeof x.promo.totalUah, 'number');
});

test('тижневий звіт у Telegram: раз на тиждень, з відвідувачами, записами, візитами й неявками', async () => {
  const msg = await (async () => { for (let i = 0; i < 100; i++) { const c = calls.find((x) => /Підсумок тижня/.test(x.data.text || '')); if (c) return c; await sleep(50); } return null; })();
  assert.ok(msg, 'звіт надіслано');
  for (const re of [/Відвідувачів сайту:/, /Нових записів:/, /Відбулось візитів:/, /Не прийшли:/, /Нових клієнтів:/]) assert.match(msg.data.text, re);
  await sleep(900);
  assert.equal(calls.filter((x) => /Підсумок тижня/.test(x.data.text || '')).length, 1, 'лише раз');
});
