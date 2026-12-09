// Активні попередження в адмінці: клієнт написав у чат (лічильник непрочитаних, ім'я клієнта в події)
// або надіслав фото/відео (подія client_media адміністраторам і майстрові, якому адресовано).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { startServer, makeMaster } = require('./helpers');

let srv, A, B, cookie;
before(async () => {
  srv = await startServer();
  A = await makeMaster(srv, 'alerta', 'Майстер Альфа');
  B = await makeMaster(srv, 'alertb', 'Майстер Бета');
  const reg = await srv.req('POST', '/api/account/register', { body: { name: 'Клієнтка Сигнал', phone: '+380671260001', password: 'cabinet-pass-1' } });
  assert.equal(reg.status, 201, reg.text);
  cookie = (reg.headers.get('set-cookie') || '').split(';')[0];
});
after(() => srv && srv.stop());

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const url = () => srv.base.replace('http', 'ws') + '/ws';
async function open(u, opts) {
  const w = new WebSocket(u, opts);
  const c = { w, msgs: [], send: (o) => w.send(JSON.stringify(o)) };
  w.on('message', (d) => c.msgs.push(JSON.parse(String(d))));
  await new Promise((ok, fail) => { w.once('open', ok); w.once('error', fail); });
  return c;
}
async function waitFor(fn, what) {
  for (let i = 0; i < 150; i++) { const v = await fn(); if (v) return v; await sleep(20); }
  throw new Error('Не дочекались: ' + what);
}
const unread = async () => (await srv.req('GET', '/api/admin/chat/unread', { token: srv.ADMIN })).body.count;

test('чат: подія з ім’ям клієнта, лічильник непрочитаних; відкрили діалог чи відповіли — прочитано; майстрові — 403', async () => {
  const admin = await open(url() + '?admin=' + encodeURIComponent(srv.ADMIN));
  const admin2 = await open(url() + '?admin=' + encodeURIComponent(srv.ADMIN));
  const client = await open(url(), { headers: { Cookie: cookie } });
  client.send({ type: 'hello' });
  await waitFor(() => client.msgs.find((m) => m.type === 'hello'), 'hello');
  client.send({ type: 'message', body: 'Чи можна сьогодні?' });
  const ev = await waitFor(() => admin.msgs.find((m) => m.type === 'message' && m.message.sender === 'client'), 'подія в адмінці');
  assert.equal(ev.client, 'Клієнтка Сигнал, +380671260001');
  assert.equal(await unread(), 1);
  const conv = ev.conversationId;
  assert.equal((await srv.req('GET', '/api/admin/conversations', { token: srv.ADMIN })).body.find((c) => c.id === conv).unread, 1);

  await srv.req('GET', `/api/admin/conversations/${conv}/messages`, { token: srv.ADMIN });
  assert.equal(await unread(), 0, 'діалог відкрили');

  client.send({ type: 'message', body: 'Ще питання' });
  await waitFor(async () => (await unread()) === 1, 'нове непрочитане');
  const seen = await srv.req('POST', `/api/admin/conversations/${conv}/seen`, { token: srv.ADMIN });
  assert.deepEqual(seen.body, { ok: true, count: 0 });
  await waitFor(() => admin2.msgs.find((m) => m.type === 'chat_seen' && m.conversationId === conv), 'інше вікно адмінки дізналось');

  client.send({ type: 'message', body: 'І ще одне' });
  await waitFor(async () => (await unread()) === 1, 'знову непрочитане');
  admin.send({ type: 'reply', conversationId: conv, body: 'Так, є час о 15:00' });
  await waitFor(async () => (await unread()) === 0, 'відповідь = прочитано');

  assert.equal((await srv.req('GET', '/api/admin/chat/unread', { token: A.token })).status, 403);
  const audit = (await srv.req('GET', '/api/admin/audit?limit=50', { token: srv.ADMIN })).body.rows;
  assert.ok(!audit.some((r) => /seen/.test(r.action)), '«прочитано» не засмічує журнал дій');
  admin.w.close(); admin2.w.close(); client.w.close();
});

test('фото й відео: подія адміністраторам і майстрові, якому адресовано; іншому майстрові — ні', async () => {
  const admin = await open(url() + '?admin=' + encodeURIComponent(srv.ADMIN));
  const ma = await open(url() + '?admin=' + encodeURIComponent(A.token));
  const mb = await open(url() + '?admin=' + encodeURIComponent(B.token));
  const jpg = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(1500)]);
  const h = Buffer.alloc(4); h.writeUInt32BE(jpg.length);
  const r = await fetch(`${srv.base}/api/account/photos?consent=1&masterId=${A.id}`, { method: 'POST', headers: { 'Content-Type': 'application/x-photo-pack', Cookie: cookie }, body: Buffer.concat([h, jpg]) });
  assert.equal(r.status, 201, await r.text());
  const ev = await waitFor(() => admin.msgs.find((m) => m.type === 'client_media'), 'адмінка');
  assert.deepEqual({ k: ev.kind, n: ev.count, c: ev.client }, { k: 'photo', n: 1, c: 'Клієнтка Сигнал, +380671260001' });
  await waitFor(() => ma.msgs.find((m) => m.type === 'client_media'), 'майстер, якому адресовано');
  await sleep(200);
  assert.ok(!mb.msgs.some((m) => m.type === 'client_media'), 'інший майстер не отримує');
  admin.w.close(); ma.w.close(); mb.w.close();
});
