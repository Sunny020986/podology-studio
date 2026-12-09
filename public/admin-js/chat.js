// Вкладка «Чат»: діалоги з клієнтами, швидкі відповіді

import { $, api, esc, notify, state } from './core.js';
import { updateChatCount } from './videos.js';

// ----- Чат -----
// База зберігає час за UTC ("2026-11-18 10:05:00"); показуємо його за часом комп'ютера, тобто за Києвом
export const localTime = (s) => {
  const d = new Date(String(s).replace(' ', 'T') + 'Z');
  if (isNaN(d)) return s;
  const sameDay = d.toDateString() === new Date().toDateString();
  return d.toLocaleString('uk-UA', sameDay ? { hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};
export const bubbleHtml = (m) => `<div class="bubble ${m.sender === 'operator' ? 'mine' : 'theirs'}" data-msg="${m.id}"><div class="who"><span>${m.sender === 'operator' ? 'Ви' : 'Клієнт'} · ${esc(localTime(m.created_at))}</span><button class="bubble-del" type="button" data-del-msg="${m.id}" title="Видалити це повідомлення" aria-label="Видалити повідомлення">×</button></div>${esc(m.body)}${m.edited_at ? `<div class="bubble-edited" title="Клієнт змінив повідомлення ${esc(localTime(m.edited_at))}">змінено</div>` : ''}</div>`;
// Назва діалогу: ім'я й телефон клієнта з кабінету (старі діалоги без кабінету — за номером діалогу)
const convName = (c) => (c.client_name ? `${c.client_name}${c.client_phone ? ' · ' + c.client_phone : ''}${c.client_verified ? '' : ' (номер не підтверджено)'}` : 'Діалог ' + c.id.slice(0, 6));
let convCache = [];

export async function renderChat() {
  $('#view').innerHTML = `
      <div class="chat-admin">
        <div class="conv-list" id="convList"></div>
        <div class="thread">
          <div class="thread-head" id="threadHead" hidden>
            <b id="threadTitle"></b>
            <button class="btn btn-ghost small danger" type="button" id="deleteConv">Видалити діалог</button>
          </div>
          <div class="thread-body" id="threadBody"><div class="muted">Оберіть діалог у списку.</div></div>
          <form class="reply-form" id="replyForm" hidden>
            <div class="tpl-menu" id="tplMenu" role="menu" hidden></div>
            <button class="btn btn-ghost" type="button" id="tplBtn" aria-expanded="false" aria-controls="tplMenu">Шаблони</button>
            <input class="input" id="replyInput" maxlength="1000" placeholder="Відповідь клієнту" autocomplete="off">
            <button class="btn btn-primary" type="submit">Надіслати</button>
          </form>
        </div>
      </div>
      <details class="tpl-manage" id="tplManage">
        <summary>Шаблони відповідей</summary>
        <p class="muted">Можна вставити {адреса}, {телефон}, {назва}, {сайт} — підставиться з налаштувань кабінету.</p>
        <div id="tplList"></div>
        <form class="tpl-form" id="tplForm">
          <input class="input" name="title" maxlength="40" placeholder="Назва, наприклад «Як доїхати»" required>
          <textarea class="input" name="body" rows="3" maxlength="1000" placeholder="Текст відповіді" required></textarea>
          <div class="toolbar"><button class="btn btn-primary small" type="submit" id="tplSave">Додати шаблон</button>
          <button class="btn btn-ghost small" type="button" id="tplCancel" hidden>Скасувати</button></div>
        </form>
      </details>`;
  await loadTemplates();
  await refreshConvList();
  if (state.currentConv) await openConv(state.currentConv);
}

// Швидкі відповіді (шаблони) у чаті
export let chatTemplates = [];
export async function loadTemplates() {
  chatTemplates = await api('/api/admin/chat-templates');
  const list = $('#tplList');
  if (list) {
    list.innerHTML = chatTemplates.length ? '<ul class="list tpl-list">' + chatTemplates.map((t) => `<li>
          <div><strong>${esc(t.title)}</strong><div class="muted">${esc(t.text)}</div></div>
          <span class="toolbar" style="margin:0"><button class="btn btn-ghost small" type="button" data-tpl-edit="${t.id}">Змінити</button>
          <button class="btn btn-ghost small danger" type="button" data-tpl-del="${t.id}">Видалити</button></span></li>`).join('') + '</ul>'
      : '<p class="muted">Шаблонів поки немає.</p>';
  }
  const menu = $('#tplMenu');
  if (menu) {
    menu.innerHTML = chatTemplates.length
      ? chatTemplates.map((t) => `<button type="button" role="menuitem" class="tpl-item" data-tpl-use="${t.id}"><strong>${esc(t.title)}</strong><span>${esc(t.text.slice(0, 80))}${t.text.length > 80 ? '…' : ''}</span></button>`).join('')
      : '<div class="muted" style="padding:8px">Шаблонів немає — додайте їх нижче, у «Шаблони відповідей».</div>';
  }
}
export const tplMenuOpen = (open) => {
  const m = $('#tplMenu');
  if (!m) return;
  m.hidden = !open;
  $('#tplBtn')?.setAttribute('aria-expanded', String(open));
};
document.addEventListener('click', (e) => { if (!e.target.closest('#tplMenu, #tplBtn')) tplMenuOpen(false); });
$('#view').addEventListener('submit', async (e) => {
  if (e.target.id !== 'tplForm') return;
  e.preventDefault();
  const f = new FormData(e.target);
  const id = e.target.dataset.editing;
  try {
    await api('/api/admin/chat-templates' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: { title: f.get('title'), body: f.get('body') } });
    notify(id ? 'Шаблон змінено' : 'Шаблон додано');
    delete e.target.dataset.editing;
    e.target.reset();
    $('#tplSave').textContent = 'Додати шаблон';
    $('#tplCancel').hidden = true;
    await loadTemplates();
  } catch (err) { notify(err.message, true); }
});

export async function refreshConvList() {
  const convs = await api('/api/admin/conversations');
  convCache = convs;
  if (!$('#convList')) return;
  $('#convList').innerHTML = convs.length
    ? convs.map((c) => `<button class="conv ${c.id === state.currentConv ? 'active' : ''}" type="button" data-conv="${c.id}">
          <b>${esc(convName(c))}${c.unread && c.id !== state.currentConv ? ` <span class="count-badge pulse-alert" title="Непрочитані">${c.unread}</span>` : ''}</b><span>${esc(c.last_body || '')}</span></button>`).join('')
    : '<div class="muted" style="padding:12px">Звернень ще немає.</div>';
}

export async function openConv(id) {
  state.currentConv = id;
  const msgs = await api(`/api/admin/conversations/${id}/messages`);
  $('#threadBody').innerHTML = msgs.length ? msgs.map(bubbleHtml).join('') : '<div class="muted">Повідомлень ще немає.</div>';
  updateChatCount(); // сервер позначив діалог прочитаним
  refreshConvList().catch(() => {});
  $('#replyForm').hidden = false;
  $('#threadHead').hidden = false;
  $('#threadTitle').textContent = convName(convCache.find((c) => c.id === id) || { id });
  document.querySelectorAll('.conv').forEach((b) => b.classList.toggle('active', b.dataset.conv === id));
  $('#threadBody').scrollTop = 1e9;
}
