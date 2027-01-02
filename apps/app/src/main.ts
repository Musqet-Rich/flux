import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

import { chooseSeam } from './choose-seam.ts';
import { startPage } from './start/start-page.ts';
import './styles/theme.css';
import './styles/base.css';
import './styles/first.css';
import './styles/list.css';
import './styles/page.css';
import './styles/chat.css';
import './styles/steps.css';
import './styles/files.css';
import './styles/markdown.css';
import './styles/maths.css';
import './styles/new.css';
import './styles/settings.css';
import './styles/search.css';
import './styles/details.css';
import './styles/terminal.css';
import './styles/phone.css';
import { PageGuard } from './ui/PageGuard.tsx';
import { Tip } from './ui/Tip.tsx';

const place = document.querySelector('#app');
const shown = await startPage(window, chooseSeam);

if (place !== null)
  createRoot(place).render(createElement(PageGuard, null, shown, createElement(Tip)));
