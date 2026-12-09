// Вхід (ключ власника, логін і пароль, код із Telegram з інтернету), вихід і старт адмінки

import { $, api, hooks, isSuper, MASTER_TABS, state } from './core.js';
import { updateChatCount, updateVideoCount } from './videos.js';
import { show } from './tabs.js';
import { updateWaitCount } from './appointments.js';
import { renderMasterCal, renderMasterTg } from './staff-links.js';
import { connectWs, renderPresence } from './live.js';

// ----- Вхід -----
// «Власник» — ключ доступу (ADMIN_TOKEN); «Адміністратор» і «Майстер» — логін і пароль. Обраний варіант браузер пам'ятає.
// З мережі кабінету сервер одразу відкриває сесію; з інтернету надсилає код у Telegram і повертає challenge —
// тоді показуємо крок «Код із Telegram» (src/staff-login.js).
let challenge = '';
function loginNote(text) {
  $('#loginNote').textContent = text || '';
  $('#loginNote').hidden = !text;
}
// Звідки зайшли: з мережі кабінету — вхід без коду, з інтернету — після пароля прийде код
export function showLoginNet() {
  fetch('/api/login-info').then((r) => r.json()).then((d) => {
    $('#loginNet').textContent = d.local ? '🏠 Ви в мережі кабінету: вхід без коду.' : '🌐 Ви зайшли з інтернету: після пароля прийде код у Telegram.';
    $('#loginNet').hidden = false;
  }).catch(() => {});
}
function showCodeStep(data) {
  challenge = data.challenge;
  $('#loginTabs').hidden = true;
  $('#loginForm').hidden = true;
  $('#masterLoginForm').hidden = true;
  $('#codeForm').hidden = false;
  $('#codeNote').textContent = data.message || 'Код надіслано в Telegram.';
  $('#codeInput').value = '';
  $('#codeMsg').textContent = '';
  $('#codeInput').focus();
}
function hideCodeStep() {
  challenge = '';
  $('#codeForm').hidden = true;
  $('#loginTabs').hidden = false;
  setLoginMode(loginMode);
}
// Запит входу: сесія — заходимо; challenge — чекаємо код. Помилка з restart — код більше не діє, вхід спочатку
let loginBusy = false;
async function loginRequest(url, body) {
  if (loginBusy) return;
  loginBusy = true;
  loginNote(''); // пояснення «чому довелося увійти знову» вже прочитане
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || 'Не вдалося увійти'), { restart: !!data.restart });
    if (data.challenge) return showCodeStep(data);
    state.token = data.token;
    sessionStorage.setItem('adminToken', state.token);
    if (challenge) hideCodeStep();
    start();
  } finally {
    loginBusy = false;
  }
}
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#loginMsg').textContent = '';
  try {
    await loginRequest('/api/owner-login', { key: $('#tokenInput').value.trim() });
    $('#tokenInput').value = '';
  } catch (err) {
    $('#loginMsg').textContent = err.message;
  }
});
$('#codeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await loginRequest('/api/login-code', { challenge, code: $('#codeInput').value.trim() });
  } catch (err) {
    if (!err.restart) { $('#codeMsg').textContent = err.message; return; }
    hideCodeStep();
    (loginMode === 'owner' ? $('#loginMsg') : $('#mLoginMsg')).textContent = err.message;
  }
});
// Лише цифри; 6 цифр — входимо одразу (код зручно вставити з Telegram)
$('#codeInput').addEventListener('input', (e) => {
  const v = e.target.value.replace(/\D/g, '').slice(0, 6);
  if (v !== e.target.value) e.target.value = v;
  if (v.length === 6 && $('#codeForm').requestSubmit) $('#codeForm').requestSubmit();
});
$('#codeBack').addEventListener('click', hideCodeStep);

let loginMode = 'owner';
try { loginMode = localStorage.getItem('adminLoginMode') || 'owner'; } catch { /* немає сховища */ }
function setLoginMode(mode) {
  loginMode = ['owner', 'admin', 'master'].includes(mode) ? mode : 'owner';
  document.querySelectorAll('[data-login-mode]').forEach((x) => x.classList.toggle('active', x.dataset.loginMode === loginMode));
  $('#loginForm').hidden = loginMode !== 'owner';
  $('#masterLoginForm').hidden = loginMode === 'owner';
  $('#mLoginMsg').textContent = '';
  try { localStorage.setItem('adminLoginMode', loginMode); } catch { /* не збережеться */ }
}
document.querySelectorAll('[data-login-mode]').forEach((b) => b.addEventListener('click', () => setLoginMode(b.dataset.loginMode)));
setLoginMode(loginMode);
$('#masterLoginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#mLoginMsg').textContent = '';
  try {
    await loginRequest(loginMode === 'admin' ? '/api/admin-login' : '/api/master-login', { login: $('#mLogin').value, password: $('#mPass').value });
    $('#mPass').value = '';
  } catch (err) {
    $('#mLoginMsg').textContent = err.message;
  }
});

$('#logoutBtn').addEventListener('click', () => {
  // Сесію закриваємо на сервері (ключ власника, введений напряму, постійний — для нього нічого не зміниться)
  fetch('/api/admin/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + state.token } }).catch(() => {});
  logout();
});

// note — чому довелося вийти (наприклад, сесія з мережі кабінету, а відкрили з інтернету)
function logout(note) {
  state.token = '';
  sessionStorage.removeItem('adminToken');
  if (state.ws) state.ws.close();
  state.ws = null;
  $('#app').hidden = true;
  $('#login').hidden = false;
  loginNote(note || '');
  showLoginNet();
}

export async function start() {
  try {
    state.me = await api('/api/admin/me');
    state.masters = isSuper() ? await api('/api/admin/masters') : [];
  } catch (err) {
    return;
  }
  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#adminTitle').textContent = 'Адмінка';
  // Хто увійшов — плашка з ім'ям і роллю, як ім'я клієнта в шапці сайту
  $('#whoPill').textContent = !isSuper() ? `${state.me.master.name} · майстер` : state.me.admin ? `${state.me.admin.name} · адміністратор` : 'Власник';
  $('#onlineBtn').hidden = !isSuper(); // хто онлайн — лише власник і адміністратори
  if (isSuper()) api('/api/admin/presence').then(renderPresence).catch(() => {});
  // Майстрові показуємо лише його вкладки; чат лише для адміністратора; «Доступ» — лише власникові
  document.querySelectorAll('[data-tab]').forEach((b) => {
    b.hidden = b.dataset.tab === 'access' ? !state.me.owner : !(isSuper() || MASTER_TABS.includes(b.dataset.tab));
  });
  connectWs(); // адміністратор: чат і записи наживо; майстер — лише події своїх записів
  renderMasterTg();
  renderMasterCal().catch(() => {});
  updateVideoCount();
  updateChatCount();
  updateWaitCount();
  show('appointments');
}

// api() у core.js на відповідь 401 виходить з адмінки й показує причину
hooks.unauthorized = logout;
