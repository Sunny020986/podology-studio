// Точка входу адмінки: підключає всі модулі й заходить, якщо вхід уже був у цій вкладці

import { state } from './core.js';
import './hints.js';
import { showLoginNet, start } from './login.js';
import './videos.js';
import './tabs.js';
import './appointments.js';
import './appt-form.js';
import './calendar.js';
import './staff-links.js';
import './clients.js';
import './chat.js';
import './live.js';
import './schedule.js';
import './services.js';
import './materials.js';
import './certificates.js';
import './masters.js';
import './tips.js';
import './stats.js';
import './access.js';
import './reviews.js';
import './studio.js';
import './events.js';

// Початковий стан: якщо токен уже є в сесії, одразу заходимо
if (state.token) {
  start();
} else {
  showLoginNet();
}
