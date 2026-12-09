// Наживо: хто онлайн, канал адмінки (WebSocket), звук, сповіщення про нові записи й повідомлення

import { $, api, esc, fmtDate, isSuper, notify, state } from './core.js';
import { renderVideos, updateChatCount, updateVideoCount } from './videos.js';
import { show } from './tabs.js';
import { renderAppointments, updateCloseDayCount, updateWaitCount } from './appointments.js';
import { calDrag } from './calendar.js';
import { bubbleHtml, openConv, refreshConvList, renderChat } from './chat.js';

// ----- Хто зараз онлайн: клієнти на сайті й персонал в адмінці -----
let presence = null;
const sinceText = (iso) => {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return min < 1 ? 'щойно' : min < 60 ? `${min} хв` : `${Math.floor(min / 60)} год ${min % 60} хв`;
};
const STAFF_KIND = { owner: 'власник', admin: 'адміністратор', master: 'майстер' };
export function renderPresence(p) {
  if (p) presence = p;
  if (!presence) return;
  const n = presence.clients.length + presence.anonymous;
  $('#onlineCount').textContent = `${n} · персонал ${presence.staff.length}`;
  const box = $('#onlinePanel');
  if (box.hidden) return;
  const tabs = (t) => (t > 1 ? ` · вкладок: ${t}` : '');
  box.innerHTML = `
      <div class="online-cols">
        <div><h3>На сайті зараз: ${n}</h3>
          ${presence.clients.length ? `<ul class="online-list">${presence.clients.map((c) => `<li><span class="dot"></span><b>${esc(c.name)}</b> <a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a>${c.verified ? '' : ' <span class="muted">(номер не підтверджено)</span>'}<span class="muted"> — ${sinceText(c.since)}${tabs(c.tabs)}</span></li>`).join('')}</ul>` : ''}
          <p class="muted">${presence.anonymous ? `Без входу в кабінет: ${presence.anonymous} ${presence.anonymous === 1 ? 'вкладка' : 'вкладок'} (імен не видно).` : presence.clients.length ? '' : 'Зараз на сайті нікого немає.'}</p>
        </div>
        <div><h3>Персонал в адмінці: ${presence.staff.length}</h3>
          <ul class="online-list">${presence.staff.map((s) => `<li><span class="dot"></span><b>${esc(s.name)}</b> <span class="muted">${STAFF_KIND[s.kind] || ''} — ${sinceText(s.since)}${tabs(s.tabs)}</span></li>`).join('')}</ul>
        </div>
      </div>
      <p class="muted small-note">Видно лише тих, у кого сайт чи адмінка відкриті зараз. Нічого не зберігається.</p>`;
}
$('#onlineBtn').addEventListener('click', () => {
  const box = $('#onlinePanel');
  box.hidden = !box.hidden;
  $('#onlineBtn').setAttribute('aria-expanded', String(!box.hidden));
  if (!box.hidden) api('/api/admin/presence').then(renderPresence).catch((e) => notify(e.message, true));
});
setInterval(() => { if (!$('#onlinePanel').hidden) renderPresence(); }, 30000); // оновити «скільки хвилин»

let wsWasOpen = false;
export function connectWs() {
  if (!state.token || (state.ws && state.ws.readyState <= 1)) return; // уже підключено або підключається
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  state.ws = new WebSocket(`${proto}://${location.host}/ws?admin=${encodeURIComponent(state.token)}`);
  state.ws.onopen = () => {
    // Після обриву зв'язку могли пропустити зміни — тихо оновлюємо розклад
    if (wsWasOpen) liveRefresh();
    wsWasOpen = true;
  };
  state.ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === 'appt') liveAppt(m);
    if (m.type === 'presence') renderPresence(m);
    if (m.type === 'chat_seen') { updateChatCount(); if ($('#convList')) refreshConvList().catch(() => {}); }
    if (m.type === 'client_media') {
      attentionToast(`${m.kind === 'photo' ? `📷 ${m.client} надіслав(-ла) фото: ${m.count}` : `🎥 ${m.client} надіслав(-ла) відео`}`, () => show('videos'));
      updateVideoCount();
      if (document.querySelector('.tabs [data-tab="videos"].active')) renderVideos().catch(() => {});
    }
    if (m.type === 'waitlist') { updateWaitCount(); beep(false); notify('Новий клієнт у черзі очікування'); }
    if (m.type === 'message') {
      const viewing = m.conversationId === state.currentConv && $('#threadBody') && $('#replyForm') && !$('#replyForm').hidden;
      if (viewing) {
        const empty = $('#threadBody .muted');
        if (empty) empty.remove();
        $('#threadBody').insertAdjacentHTML('beforeend', bubbleHtml(m.message));
        $('#threadBody').scrollTop = 1e9;
      }
      if (m.message.sender === 'client') {
        if (viewing && !document.hidden) {
          api(`/api/admin/conversations/${m.conversationId}/seen`, { method: 'POST' }).then(() => updateChatCount()).catch(() => {});
        } else {
          const text = m.message.body.length > 90 ? m.message.body.slice(0, 90) + '…' : m.message.body;
          attentionToast(`💬 ${m.client || 'Клієнт'} пише: «${text}»`, async () => { await show('chat'); await openConv(m.conversationId); updateChatCount(); });
          updateChatCount();
        }
      }
      // Новий діалог або нове повідомлення: оновлюємо список зліва, якщо вкладка чату відкрита
      if ($('#convList')) refreshConvList().catch(() => {});
    }
    if (m.type === 'message_edited') {
      const d = m.conversationId === state.currentConv && document.querySelector(`#threadBody [data-msg="${m.message.id}"]`);
      if (d) d.outerHTML = bubbleHtml(m.message);
      if ($('#convList')) refreshConvList().catch(() => {});
    }
    if (m.type === 'message_deleted') {
      if (m.conversationId === state.currentConv) {
        document.querySelector(`#threadBody [data-msg="${m.messageId}"]`)?.remove();
        if ($('#threadBody') && !$('#threadBody .bubble')) $('#threadBody').innerHTML = '<div class="muted">Повідомлень ще немає.</div>';
      }
      if ($('#convList')) refreshConvList().catch(() => {});
    }
    if (m.type === 'conversation_deleted') {
      // Діалог видалено (можливо, з іншого вікна адмінки): оновлюємо список, якщо вкладка чату відкрита
      if (m.conversationId === state.currentConv) state.currentConv = null;
      if ($('#convList')) renderChat().catch((e) => notify(e.message, true));
    }
    if (m.type === 'error') notify(m.error, true);
  };
  state.ws.onclose = (ev) => {
    if (!state.token) return;
    if (ev.code === 4003) {
      // Канал не пустив: сесія закінчилась (api виведе на сторінку входу) або забагато невдалих спроб — пробуємо пізніше
      api('/api/admin/me').then(() => setTimeout(connectWs, 60000)).catch(() => {});
      return;
    }
    setTimeout(connectWs, 3000);
  };
}

// ----- Записи наживо: новий запис із сайту, скасування чи перенесення клієнтом -----
// Повідомлення внизу екрана + звук (вимикається кнопкою вгорі, вибір пам'ятає браузер).
// Зміни, зроблені персоналом в іншому вікні ('changed'), лише тихо оновлюють розклад.
let soundOn = true;
try { soundOn = localStorage.getItem('adminSound') !== '0'; } catch { /* немає доступу до сховища — звук увімкнено */ }
let audioCtx = null;
let unseen = 0;
const baseTitle = document.title;
const LIVE_TEXT = {
  new: (m) => `🗓 Новий запис: ${m.client_name}, ${fmtDate(m.date)} о ${m.start_time} · ${m.service}${isSuper() && m.master ? ' · ' + m.master : ''}`,
  cancelled: (m) => `❌ Клієнт скасував запис: ${m.client_name}, ${fmtDate(m.date)} о ${m.start_time}`,
  moved: (m) => `🔁 Клієнт переніс запис: ${m.client_name}, тепер ${fmtDate(m.date)} о ${m.start_time}`,
  confirmed: (m) => `✅ Клієнт підтвердив візит: ${m.client_name}, ${fmtDate(m.date)} о ${m.start_time}`,
  declined: (m) => `⚠️ Клієнт попередив, що не прийде: ${m.client_name}, ${fmtDate(m.date)} о ${m.start_time}. Запис не скасовано`,
};
const LIVE_SAD = ['cancelled', 'declined'];

function audio() {
  audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}
// Браузер дає грати звук лише після першого натискання на сторінці — готуємо його заздалегідь
document.addEventListener('pointerdown', () => { if (soundOn) try { audio(); } catch { /* без звуку */ } }, { passive: true });
function beep(cancel) {
  if (!soundOn) return;
  try {
    const ctx = audio();
    const t = ctx.currentTime;
    // Новий запис — два тони вгору, скасування — вниз
    (cancel ? [[880, 0], [587, 0.2]] : [[660, 0], [990, 0.2]]).forEach(([f, d]) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(0.3, t + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.18);
      o.connect(g).connect(ctx.destination);
      o.start(t + d);
      o.stop(t + d + 0.2);
    });
  } catch { /* браузер не дав звук — лишається повідомлення */ }
}
function renderSoundBtn() {
  const b = $('#soundBtn');
  b.textContent = soundOn ? '🔔 Звук' : '🔕 Без звуку';
  b.setAttribute('aria-pressed', String(soundOn));
  b.title = soundOn ? 'Звук нових записів увімкнено' : 'Звук нових записів вимкнено';
}
$('#soundBtn').addEventListener('click', () => {
  soundOn = !soundOn;
  try { localStorage.setItem('adminSound', soundOn ? '1' : '0'); } catch { /* вибір не збережеться після закриття */ }
  renderSoundBtn();
  if (soundOn) beep(); // одразу чути, як звучить
});
renderSoundBtn();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && unseen) { unseen = 0; document.title = baseTitle; }
});

// Активне попередження: клієнт написав у чат або надіслав фото/відео. Тримається, доки його не відкриють чи не закриють;
// звук (якщо увімкнено) і лічильник у назві вкладки браузера
function attentionToast(text, onOpen) {
  const box = $('#liveToasts');
  const el = document.createElement('div');
  el.className = 'live-toast attention';
  el.setAttribute('role', 'alert');
  el.innerHTML = `<span class="live-text">${esc(text)}</span>
      <span class="live-actions"><button class="btn btn-primary small" type="button" data-live-open>Відкрити</button>
      <button class="btn btn-ghost small" type="button" data-live-close aria-label="Закрити">✕</button></span>`;
  el.querySelector('[data-live-open]').addEventListener('click', () => { el.remove(); Promise.resolve(onOpen()).catch((e) => notify(e.message, true)); });
  el.querySelector('[data-live-close]').addEventListener('click', () => el.remove());
  box.prepend(el);
  while (box.children.length > 4) box.lastElementChild.remove();
  chime();
  if (document.hidden) { unseen += 1; document.title = `(${unseen}) ${baseTitle}`; }
}
// Окремий звук для повідомлень і фото: три короткі тони
function chime() {
  if (!soundOn) return;
  try {
    const ctx = audio();
    const t = ctx.currentTime;
    [[784, 0], [988, 0.15], [1175, 0.3]].forEach(([f, d]) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(0.25, t + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.14);
      o.connect(g).connect(ctx.destination);
      o.start(t + d);
      o.stop(t + d + 0.16);
    });
  } catch { /* без звуку */ }
}

function liveToast(m) {
  const box = $('#liveToasts');
  const el = document.createElement('div');
  el.className = 'live-toast' + (LIVE_SAD.includes(m.kind) ? ' cancel' : '');
  el.innerHTML = `<span class="live-text">${esc(LIVE_TEXT[m.kind](m))}</span>
      <span class="live-actions"><button class="btn btn-primary small" type="button" data-live-open>Відкрити</button>
      <button class="btn btn-ghost small" type="button" data-live-close aria-label="Закрити">✕</button></span>`;
  el.querySelector('[data-live-open]').addEventListener('click', () => {
    el.remove();
    state.closeDay = null; state.absence = null; state.apptForm = null; state.apptWaitlist = false; state.apptFriends = false; state.apptArchive = false;
    if (state.apptView !== 'table') state.calDate = m.date;
    show('appointments');
  });
  el.querySelector('[data-live-close]').addEventListener('click', () => el.remove());
  box.prepend(el);
  while (box.children.length > 3) box.lastElementChild.remove(); // не більше 3 одночасно
  setTimeout(() => el.remove(), 20000);
}

function liveAppt(m) {
  if (LIVE_TEXT[m.kind]) {
    liveToast(m);
    if (m.kind !== 'confirmed') beep(LIVE_SAD.includes(m.kind));
    if (document.hidden) { unseen += 1; document.title = `(${unseen}) ${baseTitle}`; }
  }
  liveRefresh();
}

// Оновити «Записи», якщо вкладка відкрита і людина зараз нічого не заповнює
let liveTimer = null;
function liveRefresh() {
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => {
    const tab = document.querySelector('[data-tab].active')?.dataset.tab;
    const el = document.activeElement;
    const typing = el && $('#view').contains(el) && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
    if (tab !== 'appointments' || state.apptForm || state.absence || state.closeDay || typing || calDrag) return updateCloseDayCount();
    const wrap = $('.cal-wrap');
    const pos = { x: window.scrollX, y: window.scrollY, l: wrap ? wrap.scrollLeft : 0, t: wrap ? wrap.scrollTop : 0 };
    renderAppointments().then(() => {
      const w = $('.cal-wrap');
      if (w) { w.scrollLeft = pos.l; w.scrollTop = pos.t; }
      window.scrollTo(pos.x, pos.y);
    }).catch(() => {});
  }, 400);
}
