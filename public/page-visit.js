// Відвідування окремих сторінок (поради, послуги) для статистики: адреса сторінки й сайт, з якого прийшли.
// Без cookie: див. /privacy. На головній сторінці те саме робить app.js.
(() => {
  try {
    const body = JSON.stringify({ path: location.pathname, ref: document.referrer || '' });
    if (!navigator.sendBeacon || !navigator.sendBeacon('/api/visit', new Blob([body], { type: 'application/json' }))) {
      fetch('/api/visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
    }
    // Запам'ятати, звідки прийшли, — піде разом із записом, якщо людина перейде до форми
    if (sessionStorage.getItem('visitRef') === null) sessionStorage.setItem('visitRef', document.referrer || '');
  } catch { /* статистика не важливіша за сторінку */ }
})();
