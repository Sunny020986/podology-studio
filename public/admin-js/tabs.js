// Вкладки: яка функція малює яку вкладку, перемикання

import { notify, state } from './core.js';
import { renderVideos } from './videos.js';
import { renderAppointments } from './appointments.js';
import { renderClients } from './clients.js';
import { renderChat } from './chat.js';
import { renderSchedule } from './schedule.js';
import { renderServices } from './services.js';
import { renderMaterials } from './materials.js';
import { renderCertificates } from './certificates.js';
import { renderMasters } from './masters.js';
import { renderTips } from './tips.js';
import { renderStats } from './stats.js';
import { renderAccess } from './access.js';
import { renderReviews } from './reviews.js';
import { renderStudio } from './studio.js';

// ----- Вкладки -----
const views = {
  appointments: renderAppointments,
  clients: renderClients,
  chat: renderChat,
  schedule: renderSchedule,
  videos: renderVideos,
  services: renderServices,
  materials: renderMaterials,
  certificates: renderCertificates,
  studio: renderStudio,
  reviews: renderReviews,
  stats: renderStats,
  tips: renderTips,
  masters: renderMasters,
  access: renderAccess,
};

export function show(name) {
  document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  const activeTab = document.querySelector('.tabs .active');
  if (activeTab && activeTab.parentElement.scrollWidth > activeTab.parentElement.clientWidth) activeTab.scrollIntoView({ block: 'nearest', inline: 'center' });
  if (name === 'clients') state.currentClient = null; // вкладка завжди відкривається зі списку
  return views[name]().catch((e) => notify(e.message, true));
}
document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
