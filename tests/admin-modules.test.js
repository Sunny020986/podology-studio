// Адмінка складається з ES-модулів (public/admin-js/). Помилку в імпорті браузер покаже лише під час відкриття
// адмінки, тому перевіряємо тут: синтаксис модулів, кожне імпортоване ім'я справді експортується, core.js нічого
// не імпортує, main.js підключає всі модулі, а admin.html завантажує main.js як модуль.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = path.join(__dirname, '..', 'public', 'admin-js');
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.js')).sort();
const src = Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(DIR, f), 'utf8')]));
// import { a, b } from './x.js'; та import './x.js';
const importsOf = (code) => [...code.matchAll(/^import\s+(?:\{([^}]*)\}\s+from\s+)?'\.\/([\w-]+\.js)';/gm)]
  .map((m) => ({ names: (m[1] || '').split(',').map((s) => s.trim()).filter(Boolean), file: m[2] }));
const exportsOf = (code) => new Set([...code.matchAll(/^export\s+(?:async\s+)?(?:function\s*\*?\s*|const\s+|let\s+|var\s+|class\s+)([\w$]+)/gm)].map((m) => m[1]));

test('модулі адмінки: синтаксис ES-модуля (перевірка Node)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-js-'));
  try {
    for (const f of files) {
      const p = path.join(tmp, f.replace(/\.js$/, '.mjs'));
      fs.writeFileSync(p, src[f]);
      execFileSync(process.execPath, ['--check', p], { stdio: 'pipe' });
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('модулі адмінки: кожне імпортоване ім’я експортується, core.js нічого не імпортує', () => {
  const problems = [];
  for (const f of files) {
    for (const { names, file } of importsOf(src[f])) {
      if (!src[file]) { problems.push(`${f}: немає файлу ${file}`); continue; }
      const exp = exportsOf(src[file]);
      for (const n of names) if (!exp.has(n)) problems.push(`${f}: ${n} не експортується з ${file}`);
    }
  }
  assert.deepEqual(problems, []);
  assert.equal(importsOf(src['core.js']).length, 0, 'core.js має бути без імпортів (інакше інші модулі виконаються раніше за нього)');
  // Імпорт не з відносного шляху цей тест не розпізнав би — таких не має бути
  for (const f of files) assert.doesNotMatch(src[f], /^import\s.*from\s+['"](?!\.\/)/m, f);
});

test('main.js підключає всі модулі; admin.html завантажує main.js як модуль', () => {
  const used = new Set(importsOf(src['main.js']).map((i) => i.file));
  for (const f of files) if (f !== 'main.js') assert.ok(used.has(f), `main.js не підключає ${f}`);
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'admin.html'), 'utf8');
  assert.match(html, /<script type="module" src="admin-js\/main\.js"><\/script>/);
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'public', 'admin.js')), false, 'старий admin.js не має лишитися поруч');
});
