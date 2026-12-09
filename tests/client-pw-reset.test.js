// Скидання пароля кабінету адміністратором: паролі не зберігаються відкритим текстом, тож замість «показати пароль» —
// тимчасовий пароль (24 год), після входу клієнт одразу задає свій; до того кабінет недоступний.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const Database = require('better-sqlite3');
const WebSocket = require('ws');
const { startServer, makeMaster } = require('./helpers');

let srv;
before(async () => { srv = await startServer(); });
after(() => srv && srv.stop());

const PHONE = '+380671300001', KEY = '671300001';
const cookieOf = (r) => (r.headers.get('set-cookie') || '').split(';')[0];
const login = (password) => srv.req('POST', '/api/account/login', { body: { phone: PHONE, password } });

test('паролі в базі лише відбитком; скинути може лише суперадмін; старий пароль і входи перестають діяти', async () => {
  const reg = await srv.req('POST', '/api/account/register', { body: { name: 'Забула Пароль', phone: PHONE, password: 'old-password-1' } });
  assert.equal(reg.status, 201, reg.text);
  await srv.verify(PHONE);
  const oldCookie = cookieOf(reg);
  const db = new Database(path.join(srv.dir, 'studio.db'));
  assert.ok(!db.prepare('SELECT pass_hash FROM accounts WHERE phone_key = ?').get(KEY).pass_hash.includes('old-password-1'), 'пароль не зберігається відкрито');
  db.close();

  const M = await makeMaster(srv, 'pwm', 'Майстер Пароль');
  assert.equal((await srv.req('POST', `/api/admin/clients/${KEY}/reset-password`, { token: M.token })).status, 403, 'майстрові — ні');
  assert.equal((await srv.req('POST', '/api/admin/clients/671399999/reset-password', { token: srv.ADMIN })).status, 404, 'без кабінету');

  const r = await srv.req('POST', `/api/admin/clients/${KEY}/reset-password`, { token: srv.ADMIN });
  assert.equal(r.status, 200, r.text);
  assert.match(r.body.password, /^[a-hjkmnp-z2-9]{5}-[a-hjkmnp-z2-9]{5}$/, 'легко продиктувати: без 0/o, 1/l/i');
  assert.equal(r.body.hours, 24);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  srv.temp = r.body.password;

  assert.equal((await srv.req('GET', '/api/account/me', { headers: { Cookie: oldCookie } })).status, 401, 'старий вхід скасовано');
  assert.equal((await login('old-password-1')).status, 401, 'старий пароль не діє');

  const audit = (await srv.req('GET', '/api/admin/audit?limit=20', { token: srv.ADMIN })).body.rows;
  assert.ok(audit.some((x) => /скинуто пароль/.test(x.action)), 'у журналі дій');
  assert.ok(!JSON.stringify(audit).includes(srv.temp), 'тимчасового пароля в журналі немає');
});

test('вхід тимчасовим паролем: лише задати свій; записи, чат і фото недоступні; після — усе працює', async () => {
  const l = await login(srv.temp);
  assert.equal(l.status, 200, l.text);
  assert.equal(l.body.mustChange, true);
  const Cookie = cookieOf(l);
  assert.deepEqual((await srv.req('GET', '/api/account/me', { headers: { Cookie } })).body, { name: 'Забула Пароль', phone: PHONE, mustChange: true });
  assert.equal((await srv.req('GET', '/api/account/appointments', { headers: { Cookie } })).status, 401, 'кабінет закритий');
  assert.equal((await srv.req('GET', '/api/account/videos', { headers: { Cookie } })).status, 401);
  // Чат теж закритий
  const ws = new WebSocket(srv.base.replace('http', 'ws') + '/ws', { headers: { Cookie } });
  const hello = await new Promise((ok, fail) => { ws.once('open', () => ws.send(JSON.stringify({ type: 'hello' }))); ws.once('message', (d) => ok(JSON.parse(String(d)))); ws.once('error', fail); });
  assert.equal(hello.auth, false);
  ws.close();

  assert.equal((await srv.req('POST', '/api/account/password', { headers: { Cookie }, body: { password: srv.temp } })).status, 400, 'не можна лишити тимчасовий');
  assert.equal((await srv.req('POST', '/api/account/password', { headers: { Cookie }, body: { password: 'short' } })).status, 400);
  const set = await srv.req('POST', '/api/account/password', { headers: { Cookie }, body: { password: 'my-new-password-2' } });
  assert.equal(set.status, 200, set.text);
  const me = (await srv.req('GET', '/api/account/me', { headers: { Cookie } })).body;
  assert.equal(me.mustChange, undefined);
  assert.equal(me.verified, true, 'підтвердження номера лишилось');
  assert.equal((await srv.req('GET', '/api/account/appointments', { headers: { Cookie } })).status, 200);
  assert.equal((await login(srv.temp)).status, 401, 'тимчасовий більше не діє');
  assert.equal((await login('my-new-password-2')).status, 200);
});

test('тимчасовий пароль діє 24 години; звичайна зміна пароля в кабінеті потребує поточного', async () => {
  const r = await srv.req('POST', `/api/admin/clients/${KEY}/reset-password`, { token: srv.ADMIN });
  const db = new Database(path.join(srv.dir, 'studio.db'));
  db.prepare('UPDATE accounts SET temp_pw_expires_at = ? WHERE phone_key = ?').run(Date.now() - 1000, KEY);
  db.close();
  const late = await login(r.body.password);
  assert.equal(late.status, 401);
  assert.match(late.body.error, /застарів/);

  // Знову видали — задали свій — змінюють звичайним способом
  const r2 = await srv.req('POST', `/api/admin/clients/${KEY}/reset-password`, { token: srv.ADMIN });
  const c = cookieOf(await login(r2.body.password));
  await srv.req('POST', '/api/account/password', { headers: { Cookie: c }, body: { password: 'third-password-3' } });
  assert.equal((await srv.req('POST', '/api/account/password', { headers: { Cookie: c }, body: { current: 'wrong-one', password: 'fourth-password-4' } })).status, 400);
  assert.equal((await srv.req('POST', '/api/account/password', { headers: { Cookie: c }, body: { current: 'third-password-3', password: 'fourth-password-4' } })).status, 200);
  assert.equal((await login('fourth-password-4')).status, 200);
});
