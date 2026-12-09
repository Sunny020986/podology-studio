// Окрема сторінка для кожної послуги (/services/<адреса>): опис, тривалість, ціна, майстри, кнопка запису.
// Google краще показує окрему сторінку під конкретний запит («лікування врослого нігтя»), ніж одну спільну.
// Адреса сторінки (slug) створюється з назви латиницею один раз і далі не змінюється, щоб посилання не ламались.

// Українська транслітерація (за постановою КМУ № 55, спрощено): «Обробка врослого нігтя» → obrobka-vroslogo-nigtia
const MAP = {
  а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i', й: 'i',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch',
  ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia', ы: 'y', э: 'e', ё: 'io', ъ: '', "'": '', '’': '', 'ʼ': '',
};
function slugify(name) {
  const s = String(name || '').toLowerCase().replace(/зг/g, 'zgh').split('').map((c) => (c in MAP ? MAP[c] : c)).join('');
  return s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70).replace(/-+$/, '') || 'posluga';
}

function createServiceSlugs(db) {
  const cols = db.prepare('PRAGMA table_info(services)').all().map((c) => c.name);
  if (!cols.includes('slug')) db.exec('ALTER TABLE services ADD COLUMN slug TEXT');
  // Детальний текст сторінки послуги (короткий опис — для картки на головній і опису в Google)
  if (!cols.includes('details')) db.exec("ALTER TABLE services ADD COLUMN details TEXT NOT NULL DEFAULT ''");
  ensureSlugs(db);
}
// Послугам без адреси сторінки (нові) — даємо унікальну
function ensureSlugs(db) {
  const missing = db.prepare("SELECT id, name FROM services WHERE slug IS NULL OR slug = ''").all();
  if (!missing.length) return;
  const taken = new Set(db.prepare("SELECT slug FROM services WHERE slug IS NOT NULL AND slug != ''").all().map((r) => r.slug));
  const set = db.prepare('UPDATE services SET slug = ? WHERE id = ?');
  for (const s of missing) {
    const base = slugify(s.name);
    let slug = base;
    for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
    taken.add(slug);
    set.run(slug, s.id);
  }
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const durText = (m) => { const h = Math.floor(m / 60), r = m % 60; return [h ? `${h} год` : '', r ? `${r} хв` : ''].filter(Boolean).join(' '); };
// Те саме правило, що й на сайті: текст ціни з адмінки важливіший за число; 0 — «ціна уточнюється»
const priceText = (s) => (s.price_note ? s.price_note : s.price_uah > 0 ? `${s.price_uah} грн` : 'ціна уточнюється');

// Послуги, які зараз можна замовити: активні й їх робить хоч один активний майстер
const VISIBLE = `active = 1 AND EXISTS (SELECT 1 FROM master_services ms JOIN masters m ON m.id = ms.master_id WHERE ms.service_id = s.id AND m.status = 'active')`;

function setupServicePages({ app, db, siteUrl, readStudio }) {
  app.get('/services/:slug', (req, res, next) => {
    ensureSlugs(db);
    const s = db.prepare(`SELECT * FROM services s WHERE slug = ? AND ${VISIBLE}`).get(String(req.params.slug));
    if (!s) return next();
    const st = readStudio();
    const base = (siteUrl() || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    const url = `${base}/services/${s.slug}`;
    const masters = db.prepare(`SELECT m.name FROM masters m JOIN master_services ms ON ms.master_id = m.id
      WHERE ms.service_id = ? AND m.status = 'active' ORDER BY m.id`).all(s.id).map((m) => m.name);
    const others = db.prepare(`SELECT name, slug FROM services s WHERE id != ? AND ${VISIBLE} ORDER BY id LIMIT 12`).all(s.id);
    const place = [st.city, st.address].filter(Boolean).join(', ');
    const desc = (s.description || `${s.name} у подолога${st.city ? ' — ' + st.city : ''}. Запис онлайн на вільний час.`).replace(/\s+/g, ' ').slice(0, 160);
    // Короткий опис — перший абзац (виділений), далі детальний текст з адмінки, абзаци через порожній рядок
    const paragraphs = (s.description ? `<p class="tip-lead">${esc(s.description)}</p>\n` : '') +
      String(s.details || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
        .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n');
    // Службова розмітка для Google: послуга, хто надає, ціна (лише якщо вказана числом) і шлях «Головна → Послуга»
    const ld = [{
      '@context': 'https://schema.org', '@type': 'Service', name: s.name, description: desc, url,
      serviceType: 'Подологія',
      provider: { '@type': 'MedicalBusiness', name: st.name, url: base + '/', ...(st.phone ? { telephone: st.phone } : {}),
        ...(place ? { address: { '@type': 'PostalAddress', streetAddress: st.address || undefined, addressLocality: st.city || undefined, addressCountry: 'UA' } } : {}) },
      ...(st.city ? { areaServed: st.city } : {}),
      ...(s.price_uah > 0 && !s.price_note ? { offers: { '@type': 'Offer', price: String(s.price_uah), priceCurrency: 'UAH', url } } : {}),
    }, {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: st.name || 'Головна', item: base + '/' },
        { '@type': 'ListItem', position: 2, name: s.name, item: url },
      ],
    }].map((x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, '\\u003c')}</script>`).join('\n');
    const title = `${s.name}${st.city ? ' — ' + st.city : ''} | ${st.name}`;
    res.type('html').send(`<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:locale" content="uk_UA">
<meta property="og:site_name" content="${esc(st.name)}">
<meta property="og:title" content="${esc(s.name)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(base + '/img/og.jpg')}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap">
<link rel="stylesheet" href="/styles.css">
${ld}
</head>
<body>
<main class="tip-page service-page">
  <nav class="crumbs" aria-label="Шлях"><a href="/">${esc(st.name || 'Головна')}</a> <span aria-hidden="true">›</span> <a href="/#services">Послуги</a></nav>
  <article class="card tip-article">
    <h1>${esc(s.name)}</h1>
    <p class="service-facts"><span>⏱ ${esc(durText(s.duration_min))}</span><span>💳 ${esc(priceText(s))}</span>${s.first_discount ? '<span>🎁 знижка на перший візит після реєстрації</span>' : ''}</p>
    ${paragraphs || '<p class="muted">Детальніше про процедуру розповість майстер на консультації.</p>'}
    ${masters.length ? `<p class="muted">Виконує: ${masters.map(esc).join(', ')}.</p>` : ''}
    ${place || st.phone ? `<p class="muted">${esc([place, st.phone].filter(Boolean).join(' · '))}</p>` : ''}
  </article>
  <div class="tip-cta"><a class="btn btn-primary" href="/?service=${s.id}#booking">Записатися на «${esc(s.name)}»</a></div>
  ${others.length ? `<section class="service-others"><h2>Інші послуги</h2><ul>${others.map((o) => `<li><a href="/services/${esc(o.slug)}">${esc(o.name)}</a></li>`).join('')}</ul></section>` : ''}
</main>
<script src="/page-visit.js"></script>
</body>
</html>`);
  });
}

// Для карти сайту: адреси сторінок послуг, які зараз можна замовити
function serviceSlugs(db) {
  ensureSlugs(db);
  return db.prepare(`SELECT slug FROM services s WHERE ${VISIBLE} ORDER BY id`).all().map((r) => r.slug);
}

module.exports = { createServiceSlugs, ensureSlugs, setupServicePages, serviceSlugs, slugify };
