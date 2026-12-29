import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

import { chooseSeam } from './choose-seam.ts';
import { Connection } from './connection/connection.ts';
import { appParts } from './page/app-parts.ts';
import { screenOf } from './page/screen-of.ts';
import './styles/theme.css';
import './styles/base.css';
import './styles/list.css';
import './styles/page.css';
import './styles/chat.css';
import './styles/phone.css';
import { App } from './ui/App.tsx';
import { PageGuard } from './ui/PageGuard.tsx';

const place = document.querySelector('#app');
const seam = await chooseSeam();

if (seam === undefined) {
  place?.append('Flux 3 is being built.');
} else if (place !== null) {
  const parts = appParts(new Connection(seam, { version: '3.0.0' }), screenOf(window));
  // Someone who comes back to the page does not wait for the next try.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') parts.connection.returned();
  });
  window.addEventListener('online', () => {
    parts.connection.returned({ hasNewNetwork: true });
  });
  const app = createElement(App, { parts });
  createRoot(place).render(createElement(PageGuard, null, app));
}
