import type { ReactElement } from 'react';
import { createElement } from 'react';

import type { Seam } from '../connection/seam.ts';
import { indexedShelf } from '../line/indexed-shelf.ts';
import { indexedTrial } from '../line/indexed-trial.ts';
import { deviceName } from '../pair/device-name.ts';
import { takeLink } from '../pair/take-link.ts';
import { App } from '../ui/App.tsx';
import { Start } from '../ui/Start.tsx';
import { AppStart } from './app-start.ts';
import { openApp } from './open-app.ts';

// Someone who comes back to the page does not wait for the next try.
const onReturn = (page: Window, returned: (hasNewNetwork: boolean) => void): void => {
  page.document.addEventListener('visibilitychange', () => {
    if (page.document.visibilityState === 'visible') returned(false);
  });
  page.addEventListener('online', () => {
    returned(true);
  });
};

// All that is on the page. `choose` gives the pretend way to a box, in a build that has one.
export const startPage = async (
  page: Window,
  choose: () => Promise<Seam | undefined>,
): Promise<ReactElement> => {
  // Before anything is waited for: the address may hold the secret of a pairing.
  const link = takeLink(page);
  const open = openApp(page);
  const pretend = await choose();
  if (pretend !== undefined) {
    const parts = open(pretend);
    onReturn(page, (hasNewNetwork) => {
      parts.connection.returned({ hasNewNetwork });
    });
    return createElement(App, { parts });
  }
  const start = new AppStart({
    page,
    link,
    shelf: indexedShelf(page.indexedDB),
    trial: indexedTrial(page.indexedDB),
    name: deviceName(page.navigator.userAgent),
    open,
  });
  onReturn(page, (hasNewNetwork) => {
    start.returned(hasNewNetwork);
  });
  return createElement(Start, { start });
};
