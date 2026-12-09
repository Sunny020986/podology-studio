// SEO: окрема сторінка кожної послуги, карта сайту, «Питання й відповіді» для Google, посилання на відгук у Google.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const Database = require('better-sqlite3');
const { startServer } = require('./helpers');
const { slugify } = require('../src/service-pages');

let srv;
before(async () => { srv = await startServer(); });
after(() => srv && srv.stop());

const ldOf = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

test('адреса сторінки латиницею з назви', () => {
  assert.equal(slugify('Обробка врослого нігтя'), 'obrobka-vrosloho-nihtia'); // офіційна транслітерація: г → h
  assert.equal(slugify('Педикюр для людей з діабетом (делікатний)'), 'pedykiur-dlia-liudei-z-diabetom-delikatnyi');
  assert.equal(slugify('Зграя'), 'zghraia');
  assert.equal(slugify('!!!'), 'posluga');
});

test('сторінка послуги: назва, опис, тривалість, ціна, розмітка для Google; прихована послуга — 404', async () => {
  const c = await srv.req('POST', '/api/admin/services', { token: srv.ADMIN, body: { name: 'Лікування оніхолізису', duration_min: 60, price_uah: 900, description: 'Безболісна обробка.', details: 'Як проходить процедура.\n\nПовторний огляд за 2 тижні.' } });
  assert.equal(c.status, 201, c.text);
  const dup = await srv.req('POST', '/api/admin/services', { token: srv.ADMIN, body: { name: 'Лікування оніхолізису', duration_min: 30, price_uah: 0, price_note: 'від 500 грн' } });
  const list = (await srv.req('GET', '/api/services')).body;
  const s = list.find((x) => x.id === c.body.id), d = list.find((x) => x.id === dup.body.id);
  assert.equal(s.slug, 'likuvannia-onikholizysu');
  assert.equal(d.slug, 'likuvannia-onikholizysu-2', 'однакова назва — інша адреса');

  const r = await srv.req('GET', '/services/' + s.slug);
  assert.equal(r.status, 200);
  assert.match(r.text, /<h1>Лікування оніхолізису<\/h1>/);
  assert.match(r.text, /<p class="tip-lead">Безболісна обробка.<\/p>\s*<p>Як проходить процедура.<\/p>\s*<p>Повторний огляд за 2 тижні.<\/p>/);
  // Детальний текст зберігається й редагується з адмінки
  assert.equal((await srv.req('GET', '/api/admin/services', { token: srv.ADMIN })).body.find((x) => x.id === c.body.id).details, 'Як проходить процедура.\n\nПовторний огляд за 2 тижні.');
  await srv.req('PATCH', `/api/admin/services/${c.body.id}`, { token: srv.ADMIN, body: { details: 'Новий текст.' } });
  assert.match((await srv.req('GET', '/services/' + s.slug)).text, /<p>Новий текст.<\/p>/);
  assert.match(r.text, /⏱ 1 год/);
  assert.match(r.text, /900 грн/);
  assert.match(r.text, new RegExp(`href="/\\?service=${s.id}#booking"`));
  assert.match(r.text, /rel="canonical" href="[^"]*\/services\/likuvannia-onikholizysu"/);
  const [svc, crumbs] = ldOf(r.text);
  assert.equal(svc['@type'], 'Service');
  assert.deepEqual(svc.offers && [svc.offers.price, svc.offers.priceCurrency], ['900', 'UAH']);
  assert.equal(crumbs['@type'], 'BreadcrumbList');

  // Ціна текстом («від 500 грн») — показуємо текст, числової ціни в розмітці немає
  const r2 = await srv.req('GET', '/services/' + d.slug);
  assert.match(r2.text, /від 500 грн/);
  assert.equal(ldOf(r2.text)[0].offers, undefined);

  assert.equal((await srv.req('GET', '/services/nema-takoi')).status, 404);
  await srv.req('PATCH', `/api/admin/services/${d.id}`, { token: srv.ADMIN, body: { active: 0 } });
  assert.equal((await srv.req('GET', '/services/' + d.slug)).status, 404, 'вимкнена послуга не показується');

  const sm = (await srv.req('GET', '/sitemap.xml')).text;
  assert.match(sm, /\/services\/likuvannia-onikholizysu<\/loc>/);
  assert.ok(!sm.includes('likuvannia-onikholizysu-2'), 'вимкненої послуги немає в карті сайту');
});

test('головна: розмітка «Питань і відповідей» (FAQPage) з налаштувань', async () => {
  const html = (await srv.req('GET', '/')).text;
  const faq = ldOf(html).find((x) => x['@type'] === 'FAQPage');
  assert.ok(faq, 'є FAQPage');
  assert.ok(faq.mainEntity.length >= 1);
  assert.equal(faq.mainEntity[0]['@type'], 'Question');
  assert.ok(faq.mainEntity[0].acceptedAnswer.text.length > 10);
});

test('статистика: відвідування сторінки послуги рахується, вигадані адреси — ні', async () => {
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0';
  const v = (p) => srv.req('POST', '/api/visit', { body: { path: p, ref: '' }, headers: { 'User-Agent': UA } });
  await v('/services/likuvannia-onikholizysu');
  await v('/services/vyhadana');
  await v('/random-page');
  const pages = (await srv.req('GET', '/api/admin/visits', { token: srv.ADMIN })).body.pages.map((p) => p.path);
  assert.ok(pages.includes('/services/likuvannia-onikholizysu'));
  assert.ok(!pages.includes('/services/vyhadana') && !pages.includes('/random-page'));
});

test('форма відгуку отримує посилання на відгук у Google з налаштувань', async () => {
  const url = 'https://g.page/r/test-review';
  const cur = (await srv.req('GET', '/api/admin/studio', { token: srv.ADMIN })).body;
  const put = await srv.req('PUT', '/api/admin/studio', { token: srv.ADMIN, body: { ...cur, review_url: url } });
  assert.equal(put.status, 200, put.text);
  const db = new Database(path.join(srv.dir, 'studio.db'));
  const svc = db.prepare('SELECT id FROM services LIMIT 1').get().id;
  db.prepare("INSERT INTO appointments (service_id, date, start_time, end_time, client_name, client_phone, status, review_code) VALUES (?, '2026-01-10', '10:00', '10:30', 'Відгук Тест', '+380671280001', 'done', 'rvTestCode123')").run(svc);
  db.close();
  const r = await srv.req('GET', '/api/review/rvTestCode123');
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.google, url);
});

test('канонічна адреса й карта сайту — з «Адреси сайту», а не з адреси, з якої заходив адміністратор', async () => {
  // Адміністратор працює через іншу адресу (як http://192.168…), «Адреса сайту» не вказана
  const u = new URL(srv.base);
  await new Promise((ok, fail) => require('http').get({ hostname: u.hostname, port: u.port, path: '/api/admin/me',
    headers: { Host: '192.168.3.70:3000', Authorization: 'Bearer ' + srv.ADMIN } }, (res) => { res.resume(); res.on('end', ok); }).on('error', fail));
  const local = srv.base; // http://127.0.0.1:<порт>
  let html = (await srv.req('GET', '/')).text;
  assert.ok(html.includes(`rel="canonical" href="${local}/"`), 'без налаштування — адреса самого запиту');
  assert.ok(!html.includes('192.168.3.70'), 'адреса адміністратора не потрапляє до Google');
  const cur = (await srv.req('GET', '/api/admin/studio', { token: srv.ADMIN })).body;
  await srv.req('PUT', '/api/admin/studio', { token: srv.ADMIN, body: { ...cur, site_url: 'https://podology.example.ua' } });
  html = (await srv.req('GET', '/')).text;
  assert.match(html, /rel="canonical" href="https:\/\/podology.example.ua\/"/);
  assert.match((await srv.req('GET', '/sitemap.xml')).text, /<loc>https:\/\/podology.example.ua\/services\//);
});
