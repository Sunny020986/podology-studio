// Захист: підроблений заголовок Host не змінює адресу сайту в посиланнях; WebSocket лише зі свого сайту;
// обмеження реєстрацій з однієї адреси; cookie кабінету HttpOnly + SameSite.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const WebSocket = require('ws');
const { startServer } = require('./helpers');

let srv;
before(async () => { srv = await startServer({ ACCOUNTS_PER_HOUR: '2' }); });
after(() => srv && srv.stop());

function rawGet(p, host) {
  const u = new URL(srv.base);
  return new Promise((ok, fail) => {
    http.get({ hostname: u.hostname, port: u.port, path: p, headers: { Host: host } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => ok({ status: res.statusCode, body: b }));
    }).on('error', fail);
  });
}

test('підроблений Host у запиті відвідувача не потрапляє в адресу сайту для посилань', async () => {
  await rawGet('/', 'evil.example');
  const sm = await srv.req('GET', '/sitemap.xml');
  assert.ok(!sm.text.includes('evil.example'), 'у sitemap немає чужої адреси');
});

test('WebSocket: чужий Origin закривається, свій — працює', async () => {
  const url = srv.base.replace('http', 'ws') + '/ws';
  const bad = new WebSocket(url, { headers: { Origin: 'https://evil.example' } });
  const code = await new Promise((ok) => { bad.on('close', (c) => ok(c)); bad.on('error', () => {}); });
  assert.equal(code, 4003);
  const good = new WebSocket(url, { headers: { Origin: srv.base } });
  await new Promise((ok, fail) => { good.once('open', ok); good.once('error', fail); });
  good.send(JSON.stringify({ type: 'hello' }));
  const msg = await new Promise((ok) => good.once('message', (d) => ok(JSON.parse(String(d)))));
  assert.equal(msg.type, 'hello');
  good.close();
});

test('реєстрація: не більше заданої кількості кабінетів на годину з однієї адреси; cookie HttpOnly і SameSite', async () => {
  const reg = (n) => srv.req('POST', '/api/account/register', { body: { name: 'Клієнт ' + n, phone: '+38067555000' + n, password: 'cabinet-pass-1' } });
  const r1 = await reg(1);
  assert.equal(r1.status, 201, r1.text);
  const c = r1.headers.get('set-cookie');
  assert.match(c, /HttpOnly/);
  assert.match(c, /SameSite=Lax/);
  assert.ok(!/Secure/.test(c), 'без HTTPS Secure не ставиться — інакше cookie не збережеться');
  assert.equal((await reg(2)).status, 201);
  const r3 = await reg(3);
  assert.equal(r3.status, 429);
});
